'use strict';

/*
 * Phase 2B.3.8 — build machine-readable results JSON from the raw device result,
 * host summary, read-only probes, preparation summary and post-run identity.
 * No device interaction. Node.js 16 compatible.
 */

const fs = require('fs');
const path = require('path');

const phaseDir = __dirname;
const repoRoot = path.resolve(phaseDir, '..', '..', '..', '..');
const rawPath = path.join(phaseDir, 'evidence', 'run1', 'device_official_vs_actions_raw.result.json');
const hostPath = path.join(phaseDir, 'evidence', 'run1', 'host_summary.json');
const identityPath = path.join(phaseDir, 'evidence', 'run1', 'post_run_identity.json');
const probeBeforePath = path.join(phaseDir, 'evidence', 'probe', 'preflight_probe_raw.before_fixture_reset.result.json');
const probeAfterPath = path.join(phaseDir, 'evidence', 'probe', 'preflight_probe_raw.result.json');
const prepPath = path.join(phaseDir, 'evidence', 'preparation', 'preparation_summary.json');
const reportPath = path.join(repoRoot, 'reports', 'phase-2b-3-8-results.json');

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function stripVolatile(value) {
    if (value === undefined) return null;
    return JSON.parse(JSON.stringify(value));
}
function summarizeStatus(s) {
    if (!s) return null;
    return {
        backendName: s.backendName,
        backendState: s.backendState,
        idle: s.idle,
        inFlight: s.inFlight === null ? null : { actionId: s.inFlight.actionId, kind: s.inFlight.kind, callerTimedOut: s.inFlight.callerTimedOut, underlyingSettled: s.inFlight.underlyingSettled },
        queueLength: s.queueLength,
        blockedByPending: s.blockedByPending,
        underlyingSettled: s.underlyingSettled,
        counters: s.counters,
        lastAction: s.lastAction ? {
            actionId: s.lastAction.actionId, kind: s.lastAction.kind, outcome: s.lastAction.outcome,
            backendCompletionStatus: s.lastAction.backendCompletionStatus,
            targetEffectStatus: s.lastAction.targetEffectStatus,
            code: s.lastAction.code, error: s.lastAction.error
        } : null
    };
}
function summarizeCallAction(id, action, mode, coordinate) {
    const obs = action.observation;
    const snaps = obs ? obs.snapshots : [];
    const last = snaps.length ? snaps[snaps.length - 1] : null;
    const call = action.call || {};
    const raw = call.value;
    const isObject = raw && typeof raw === 'object' && !Array.isArray(raw);
    return {
        id: id,
        mode: mode,
        coordinate: coordinate,
        requested: action.requested || null,
        promise: {
            finalStatus: call.status === 'resolved' ? 'RESOLVED' : (call.status === 'rejected' ? 'REJECTED' : (call.status === 'watchdog_timeout' ? 'PENDING_AT_WATCHDOG' : call.status)),
            rawResultType: call.valueType === undefined ? null : call.valueType,
            rawResult: raw === undefined ? null : raw,
            rawResultOk: isObject && Object.prototype.hasOwnProperty.call(raw, 'ok') ? raw.ok : null,
            rawResultValue: isObject && Object.prototype.hasOwnProperty.call(raw, 'result') ? raw.result : (isObject ? null : raw),
            exception: call.error || null,
            durationMs: call.durationMs === undefined ? null : call.durationMs,
            startedAt: call.startedAt || null,
            returnedAt: call.returnedAt || null,
            watchdogMs: call.watchdogMs === undefined ? null : call.watchdogMs,
            settledAtWatchdog: call.settled === undefined ? null : call.settled
        },
        classification: {
            apiCall: action.callClassification,
            backendLayer: action.backendLayer ? action.backendLayer.backendCompletionStatus : null,
            backendLayerSource: action.backendLayer ? action.backendLayer.source : null,
            apiResultTargetEffectStatus: isObject && raw.targetEffectStatus ? raw.targetEffectStatus : null,
            observedTargetEffectStatus: action.targetEffectStatus,
            observedTargetEffectSummary: action.targetEffectSummary
        },
        targetObservation: {
            preClickCount: action.preSnapshot ? action.preSnapshot.state.clickCount : null,
            preLastEvent: action.preSnapshot ? action.preSnapshot.state.lastEventText : null,
            postClickCount: last ? last.state.clickCount : null,
            postLastEvent: last ? last.state.lastEventText : null,
            clickCountChange: action.preSnapshot && last ? last.state.clickCount - action.preSnapshot.state.clickCount : null,
            allOtherStatsZeroAtPre: action.preSnapshot ? action.preSnapshot.state.allOtherStatsZero : null,
            allOtherStatsZeroAtPost: last ? last.state.allOtherStatsZero : null,
            observationSnapshots: obs ? obs.snapshotCount : 0,
            observationDurationMs: obs ? obs.durationMs : null,
            observationWindowMs: obs ? obs.windowMs : null,
            observationIntervalMs: obs ? obs.intervalMs : null,
            firstSnapshotOffsetMs: obs && snaps.length ? snaps[0].actualOffsetMs : null,
            lastSnapshotOffsetMs: obs && snaps.length ? snaps[snaps.length - 1].actualOffsetMs : null,
            allSnapshotsOk: obs ? obs.allSnapshotsOk : null,
            diffSnapshotCount: obs && obs.effectEvaluation ? obs.effectEvaluation.diffSnapshotCount : null,
            everChanged: obs && obs.effectEvaluation ? obs.effectEvaluation.everChanged : null,
            everExpectedButtonEffect: obs && obs.effectEvaluation ? obs.effectEvaluation.everExpectedButtonEffect : null
        },
        actionsStatus: {
            before: summarizeStatus(action.actionsStatusBefore),
            afterCall: summarizeStatus(action.actionsStatusAfterCall),
            beforeCallCheckPassed: null,
            afterCallCheck: action.statusAfterCallCheck ? { passed: action.statusAfterCallCheck.passed, checks: action.statusAfterCallCheck.checks } : null,
            afterObservation: summarizeStatus(action.observation && action.observation.afterObservationMeta ? action.observation.afterObservationMeta.actionsStatus : null),
            afterCallForegroundProxy: action.observation && action.observation.afterCallMeta ? action.observation.afterCallMeta.foregroundAccessibilityProxy : null
        }
    };
}

(function main() {
    const raw = readJson(rawPath);
    const host = readJson(hostPath);
    const identity = readJson(identityPath);
    const probeBefore = readJson(probeBeforePath);
    const probeAfter = readJson(probeAfterPath);
    const prep = readJson(prepPath);

    const t1 = summarizeCallAction('T1', raw.t1, 'official_accessibility_click', { x: 360, y: 240 });
    const t2 = summarizeCallAction('T2', raw.t2, 'actions_click_same_coordinate', { x: 360, y: 240 });
    const t3 = summarizeCallAction('T3', raw.t3, 'actions_click_second_point', { x: 497, y: 954 });
    t2.actionsStatus.afterCallCheck = raw.t2.statusAfterCallCheck ? { passed: raw.t2.statusAfterCallCheck.passed, checks: raw.t2.statusAfterCallCheck.checks } : null;
    t3.actionsStatus.afterCallCheck = raw.t3.statusAfterCallCheck ? { passed: raw.t3.statusAfterCallCheck.passed, checks: raw.t3.statusAfterCallCheck.checks } : null;
    t2.actionsStatus.beforeCallCheckPassed = raw.preflight.actionsStatusCheck ? raw.preflight.actionsStatusCheck.passed : null;
    t3.actionsStatus.beforeCallCheckPassed = raw.t3.statusAfterCallCheck ? raw.t2.statusAfterCallCheck.passed : null;

    const t1Value = t1.promise.rawResultValue;
    const t2Value = t2.promise.rawResultValue;
    const sameReturnValue = t1Value === true && t2Value === true;
    const sameTargetEffect = t1.classification.observedTargetEffectStatus === t2.classification.observedTargetEffectStatus;
    const bothNoTargetEffect = t1.classification.observedTargetEffectStatus === 'TARGET_EFFECT_NOT_OBSERVED' && t2.classification.observedTargetEffectStatus === 'TARGET_EFFECT_NOT_OBSERVED';

    const result = {
        phase: 'Phase 2B.3.8 — Official API vs Actions Click Controlled Comparison',
        generatedAt: new Date().toISOString(),
        baselineCommit: raw.baselineCommit,
        branch: 'main',
        testExecutedOnDevice: true,
        authorizedRealClickLimit: 3,
        actualRealClickCount: raw.safety.totalRealClickInvocationCount,
        identity: {
            device: identity
        },
        runtime: raw.runtime,
        preparation: prep,
        readOnlyProbes: {
            beforeFixtureReset: {
                executionStatus: probeBefore.executionStatus,
                preflightPassed: probeBefore.preflight.passed,
                failures: probeBefore.preflight.failures,
                initialStatus: probeBefore.preflight.uiTree && probeBefore.preflight.uiTree.state ? probeBefore.preflight.uiTree.state.raw.tvStatusText : null,
                realClickCount: probeBefore.safety.totalRealClickInvocationCount
            },
            afterFixtureReset: {
                executionStatus: probeAfter.executionStatus,
                preflightPassed: probeAfter.preflight.passed,
                failures: probeAfter.preflight.failures,
                initialStatus: probeAfter.preflight.uiTree ? probeAfter.preflight.uiTree.state.raw.tvStatusText : null,
                initialChecksPassed: probeAfter.preflight.initialChecks ? probeAfter.preflight.initialChecks.passed : null,
                initialTokenChecksPassed: probeAfter.preflight.initialTokenChecks ? probeAfter.preflight.initialTokenChecks.passed : null,
                t3Hit: probeAfter.preflight.pointT3Hit,
                realClickCount: probeAfter.safety.totalRealClickInvocationCount
            }
        },
        preflight: {
            passed: raw.preflight.passed,
            failures: raw.preflight.failures,
            initialStatusText: raw.preflight.uiTree ? raw.preflight.uiTree.state.raw.tvStatusText : null,
            initialChecks: raw.preflight.initialChecks,
            initialTokenChecks: {
                checkCount: raw.preflight.initialTokenChecks.checkCount,
                passCount: raw.preflight.initialTokenChecks.passCount,
                passed: raw.preflight.initialTokenChecks.passed,
                failures: raw.preflight.initialTokenChecks.failures
            },
            target: raw.preflight.target,
            pointT3Hit: raw.preflight.pointT3Hit,
            actionsStatusBefore: summarizeStatus(raw.preflight.actionsStatusBefore),
            actionsStatusCheck: raw.preflight.actionsStatusCheck ? { passed: raw.preflight.actionsStatusCheck.passed, total: raw.preflight.actionsStatusCheck.total, passCount: raw.preflight.actionsStatusCheck.passCount, failures: raw.preflight.actionsStatusCheck.failures } : null,
            modules: raw.preflight.modules,
            factory: raw.preflight.factory,
            deviceInfo: raw.preflight.deviceInfo
        },
        calls: {
            T1: t1,
            T2: t2,
            T3: t3
        },
        sameCoordinateComparison: {
            coordinate: { x: 360, y: 240 },
            target: 'btnClick',
            targetExpectedEffect: 'CLICK_COUNT +1, lastEvent=CLICK',
            t1PromiseStatus: t1.promise.finalStatus,
            t1RawResult: t1.promise.rawResultValue,
            t1DurationMs: t1.promise.durationMs,
            t1ObservedTargetEffect: t1.classification.observedTargetEffectStatus,
            t1ActionsCounters: t1.actionsStatus.afterCall ? t1.actionsStatus.afterCall.counters : null,
            t2PromiseStatus: t2.promise.finalStatus,
            t2RawResult: t2.promise.rawResultValue,
            t2RawResultOk: t2.promise.rawResultOk,
            t2DurationMs: t2.promise.durationMs,
            t2BackendDurationMs: t2.promise.rawResult ? t2.promise.rawResult.backendDurationMs : null,
            t2BackendCompletionStatus: t2.classification.backendLayer,
            t2ObservedTargetEffect: t2.classification.observedTargetEffectStatus,
            t2ActionsCounters: t2.actionsStatus.afterCall ? t2.actionsStatus.afterCall.counters : null,
            sameRawReturnValue: sameReturnValue,
            sameObservedTargetEffect: sameTargetEffect,
            bothObservedNoTargetEffect: bothNoTargetEffect,
            uiStateAfterT1EqualsPreT2: raw.t2.preStateMatchesT1FinalState
        },
        t3HitAnalysis: raw.t3.hitAnalysis,
        t3PreGate: raw.t3.preGate,
        finalState: {
            uiTreeOk: raw.finalUiTree ? raw.finalUiTree.ok : null,
            statusText: raw.finalUiTree ? raw.finalUiTree.state.raw.tvStatusText : null,
            clickCount: raw.finalUiTree ? raw.finalUiTree.state.clickCount : null,
            lastEvent: raw.finalUiTree ? raw.finalUiTree.state.lastEventText : null,
            allOtherStatsZero: raw.finalUiTree ? raw.finalUiTree.state.allOtherStatsZero : null,
            actionsStatus: summarizeStatus(raw.finalMeta ? raw.finalMeta.actionsStatus : null),
            foregroundProxy: raw.finalMeta ? raw.finalMeta.foregroundAccessibilityProxy : null,
            deviceInfo: raw.finalMeta ? raw.finalMeta.deviceInfo : null
        },
        host: {
            overallStatus: host.overallStatus,
            stopReason: host.stopReason,
            invokedDeviceScript: host.invokedDeviceScript,
            deviceScriptRunCount: host.deviceScriptRunCount,
            mcpStatus: host.execution.mcpStatus,
            naturalExit: host.execution.naturalExit,
            resultPulled: host.execution.resultPulled,
            hostDurationMs: host.execution.hostDurationMs,
            checks: host.checks,
            post: {
                foregroundIsTestActivity: host.post.foregroundIsTestActivity,
                screenIs720x1280_320_rotation0: host.post.screenIs720x1280_320_rotation0,
                accessibilitySettingsUnchanged: host.post.accessibilitySettingsUnchanged,
                orientationUnchanged: host.post.orientationUnchanged,
                focus: host.post.focus
            }
        },
        safety: {
            deviceScriptSafety: raw.safety,
            hostSafety: host.safety,
            preparationSafety: prep.safety,
            stopConditions: raw.stopConditions,
            errors: raw.errors
        },
        layeredConclusions: {
            T1: {
                promiseLayer: 'API_CALL_RESOLVED (Promise resolved with boolean true after 201ms; watchdog 5000ms not fired)',
                backendLayer: 'Not exposed by official accessibility.click(x,y); according to Phase 2B.3.7 static audit its boolean true comes from GestureResultCallback.onCompleted, not from target UI click execution.',
                targetEffectLayer: 'TARGET_EFFECT_NOT_OBSERVED — CLICK_COUNT stayed 0, lastEvent stayed NONE, all other input stats stayed zero across 13 snapshots over >=3s (0 diff snapshots).'
            },
            T2: {
                promiseLayer: 'API_CALL_RESOLVED (Promise resolved with Actions result object: ok=true, result=true, totalDurationMs=181.56, backendDurationMs=179.98)',
                backendLayer: 'BACKEND_COMPLETED (result.backendCompletionStatus=BACKEND_COMPLETED; Actions status after call: BACKEND_IDLE, idle=true, inFlight=null, queueLength=0, blockedByPending=false, counters.enqueued/started/succeeded=1, failed=0, targetEffectConfirmed=0; lastAction.outcome=resolved_true).',
                targetEffectLayer: 'TARGET_EFFECT_NOT_OBSERVED — CLICK_COUNT stayed 0, lastEvent stayed NONE, all other input stats stayed zero across 13 snapshots over >=3s (0 diff snapshots). API result.targetEffectStatus is TARGET_EFFECT_UNVERIFIED by design and is not claimed as target success.'
            },
            T3: {
                promiseLayer: 'API_CALL_RESOLVED (Promise resolved with Actions result object: ok=true, result=true, totalDurationMs=170.62, backendDurationMs=169.99)',
                backendLayer: 'BACKEND_COMPLETED (result.backendCompletionStatus=BACKEND_COMPLETED; Actions status after call: BACKEND_IDLE, idle=true, inFlight=null, queueLength=0, blockedByPending=false, counters.enqueued/started/succeeded=2, failed=0, targetEffectConfirmed=0; lastAction.outcome=resolved_true).',
                targetEffectLayer: 'TARGET_EFFECT_NOT_OBSERVED — expected for hit region NON_CLICKABLE_NODE (deepest tvGestureStats, clickable=false, inDedicatedInputPad=false); no tracked UI state change over 13 snapshots over >=3s. No UI change here does NOT mean backend failure.'
            }
        },
        keyJudgment: {
            matrixRow: 'T1 normal return + T2 normal return; both return true with no UI change',
            sameCoordinateBehavior: 'SAME: official accessibility.click(360,240) and Actions actions.click(360,240,{timeoutMs:5000}) both resolved true; both produced TARGET_EFFECT_NOT_OBSERVED at (360,240).',
            actionsWrapperAttribution: 'NOT_SUPPORTED by this experiment: if the issue were specific to Actions wrapper/queue/Promise conversion, official API and Actions would differ; they did not.',
            rootCauseStatus: 'UNKNOWN. This test narrows the investigation from Actions wrapper toward the underlying system gesture dispatch / target UI delivery path, but does not identify the exact system/framework cause.',
            t3Interpretation: 'Actions backend completed normally at (497,954) as well. The coordinate lies inside the target app window and inside non-clickable tvGestureStats (bounds 48,952-672,1052), not the gesture pad (bottom=952) and not a system/other-app window. UI unchanged is consistent with non-clickable hit region and does not indicate backend failure.'
        },
        nextStageInputs: {
            deviceTestApprovedByThisReport: false,
            notes: [
                'Do not implement root_automator2 or change production code based on this report alone.',
                'If architect authorizes further investigation, focus on why dispatchGesture onCompleted completes without target UI receiving click at (360,240): e.g. compare system gesture/window target dispatch and target UI input trace with a separately authorized experiment.'
            ]
        }
    };

    fs.writeFileSync(reportPath, JSON.stringify(stripVolatile(result), null, 2) + '\n', 'utf8');
    console.log('[2B.3.8] wrote ' + reportPath);
})();