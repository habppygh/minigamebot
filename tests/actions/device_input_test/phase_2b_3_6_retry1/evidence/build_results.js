'use strict';

/*
 * Local-only result assembler for Phase 2B.3.6 retry1.
 * Reads the immutable raw device result + host summary from evidence/run1
 * and writes the phase-level deliverable JSON files.
 * It does not modify any raw evidence and never talks to the device.
 */

const fs = require('fs');
const path = require('path');

const phaseRoot = path.resolve(__dirname, '..');
const run1 = path.join(phaseRoot, 'evidence', 'run1');
const raw = JSON.parse(fs.readFileSync(path.join(run1, 'device_single_tap_raw.result.json'), 'utf8'));
const host = JSON.parse(fs.readFileSync(path.join(run1, 'host_summary.json'), 'utf8'));
const generatedAt = new Date().toISOString();

function writeJson(name, value) {
    const p = path.join(phaseRoot, name);
    fs.writeFileSync(p, JSON.stringify(value, null, 2) + '\n', 'utf8');
    console.log('wrote ' + p);
}

const preflightPassed = !!(host.preflight && host.preflight.passed && raw.preflight && raw.preflight.passed);
const apiPassed = !!(raw.actionCall && raw.actionCall.aPassed === true);
const observationPassed = !!(raw.observation && raw.observation.observationPassed === true);
const overallStatus = raw.overallStatus === 'PASS' && host.overallStatus === 'PASS' && preflightPassed && apiPassed && observationPassed
    ? 'PASS' : (raw.overallStatus === 'BLOCKED' ? 'BLOCKED' : 'FAIL');

const snapshots = raw.observation.snapshots || [];
const firstOffset = snapshots.length ? snapshots[0].actualOffsetMs : null;
const lastOffset = snapshots.length ? snapshots[snapshots.length - 1].actualOffsetMs : null;
const allClickZero = snapshots.length > 0 && snapshots.every(function (s) {
    return s.ok === true && s.parsed && s.parsed.clickCount === 0 && s.parsed.lastEventText === 'NONE' && s.parsed.lastEventDesc === 'NONE';
});

writeJson('preflight_result.json', {
    test: 'phase_2b_3_6_retry1_preflight',
    phase: raw.phase,
    baselineCommit: raw.baselineCommit,
    generatedAt: generatedAt,
    overallPreflightStatus: preflightPassed ? 'PASS' : 'BLOCKED',
    passed: preflightPassed,
    hostPreflight: host.preflight,
    hostPreRunGuard: {
        foregroundIsTestActivity: host.preflight.checks.preRunForegroundStillOk,
        screenIs720x1280_320_rotation0: host.preflight.checks.preRunScreenStillOk
    },
    devicePreflight: {
        passed: raw.preflight.passed,
        failures: raw.preflight.failures,
        modules: raw.preflight.modules,
        factory: raw.preflight.factory,
        deviceInfo: raw.preflight.deviceInfo,
        actionsStatusBeforeCheck: raw.preflight.actionsStatusBeforeCheck,
        foregroundProxy: raw.preflight.foregroundProxy,
        target: raw.preflight.target,
        initialChecks: raw.preflight.initialChecks,
        initialUiTree: raw.preflight.uiTree
    }
});

writeJson('action_status_before.json', raw.actionStatusBefore);

writeJson('action_result.json', {
    test: 'phase_2b_3_6_retry1_single_tap_action',
    phase: raw.phase,
    baselineCommit: raw.baselineCommit,
    generatedAt: generatedAt,
    called: raw.actionCall.called,
    callCount: raw.actionCall.callCount,
    requested: raw.actionCall.requested,
    callStartedAt: raw.actionCall.callStartedAt,
    callReturnedAt: raw.actionCall.callReturnedAt,
    callDurationMs: raw.actionCall.callDurationMs,
    promiseResolved: raw.actionCall.promiseResolved,
    promiseRejected: raw.actionCall.promiseRejected,
    apiResult: raw.actionCall.apiResult,
    error: raw.actionCall.error,
    actionsApiAChecks: raw.actionCall.aChecks,
    actionsApiAPassed: raw.actionCall.aPassed,
    uiObservationPassed: observationPassed,
    overallStatus: overallStatus,
    stopConditions: raw.stopConditions,
    errors: raw.errors,
    actionCall: raw.actionCall,
    observationSummary: raw.observation.summary
});

writeJson('action_status_after.json', raw.actionStatusFinal);

writeJson('post_action_ui_tree.json', {
    test: 'phase_2b_3_6_retry1_post_action_ui_tree',
    phase: raw.phase,
    baselineCommit: raw.baselineCommit,
    generatedAt: generatedAt,
    capturedAt: raw.finalUiTree ? raw.finalUiTree.capturedAt : null,
    finalUiTreeOk: !!(raw.finalUiTree && raw.finalUiTree.ok),
    finalChecks: raw.finalUiTree ? raw.finalUiTree.checks : null,
    finalParsed: raw.finalUiTree ? raw.finalUiTree.parsed : null,
    finalSnapshot: raw.finalUiTree
});

const compactSnapshots = snapshots.map(function (s) {
    return {
        observationIndex: s.observationIndex,
        scheduledOffsetMs: s.scheduledOffsetMs,
        actualOffsetMs: s.actualOffsetMs,
        elapsedMs: s.elapsedMs,
        capturedAt: s.capturedAt,
        ok: s.ok,
        errors: s.errors,
        parsed: s.parsed,
        checks: s.checks,
        targetNodes: s.traversal ? s.traversal.targetNodes : null
    };
});

writeJson('observation_result.json', {
    test: 'phase_2b_3_6_retry1_post_action_observation',
    phase: raw.phase,
    baselineCommit: raw.baselineCommit,
    generatedAt: generatedAt,
    attempted: raw.observation.attempted,
    windowMs: raw.observation.windowMs,
    intervalMs: raw.observation.intervalMs,
    startedAt: raw.observation.startedAt,
    finishedAt: raw.observation.finishedAt,
    actionReturnedAtMs: raw.observation.actionReturnedAtMs,
    firstSuccessOffsetMs: raw.observation.firstSuccessOffsetMs,
    stopReason: raw.observation.stopReason,
    summary: raw.observation.summary,
    actionsApiAPassed: apiPassed,
    uiBPassed: raw.observation.bPassed,
    otherStateCPassed: raw.observation.cPassed,
    observationPassed: observationPassed,
    overallStatus: overallStatus,
    requiredSuccessCriteria: {
        actionsApi: {
            required: 'click resolves; ok===true; result===true; queue idle; inFlight null; no timeout/backend error',
            passed: apiPassed
        },
        uiChange: {
            required: 'CLICK_COUNT 0 -> 1; btnClick/tvClickCount/tvStatus pair contain CLICK_COUNT=1; lastEvent=CLICK',
            passed: !!(raw.observation.bPassed && raw.observation.summary && raw.observation.summary.finalUiTreeBPass)
        },
        otherStatesZero: {
            required: 'LONG_COUNT, PRESS_COUNT, PRESS_CANCEL_COUNT, STROKES, MULTIPTR, GESTURE_CANCEL_COUNT remain 0',
            passed: !!(raw.observation.cPassed && raw.observation.summary && raw.observation.summary.finalUiTreeOtherZero)
        },
        noClickOver1: {
            required: 'CLICK_COUNT never exceeds 1',
            passed: !!(raw.observation.summary && raw.observation.summary.noClickOver1All && raw.observation.summary.finalUiTreeNoClickOver1)
        }
    },
    hostExecution: {
        mcpStatus: host.execution.mcpStatus,
        naturalExit: host.execution.naturalExit,
        hang: host.execution.hang,
        resultPulled: host.execution.resultPulled,
        deviceResultStatus: host.execution.deviceResultStatus,
        postForegroundOk: host.post.foregroundIsTestActivity,
        postScreenOk: host.post.screenIs720x1280_320_rotation0,
        postAccessibilitySettingsUnchanged: host.post.accessibilitySettingsUnchanged
    },
    snapshots: compactSnapshots
});

writeJson('result_summary.json', {
    test: 'phase_2b_3_6_retry1_result_summary',
    phase: raw.phase,
    baselineCommit: raw.baselineCommit,
    generatedAt: generatedAt,
    overallStatus: overallStatus,
    preflightPassed: preflightPassed,
    actionCalled: raw.actionCall.called,
    actionCallCount: raw.actionCall.callCount,
    actionsApiPassed: apiPassed,
    uiObservationPassed: observationPassed,
    deviceResultStatus: raw.overallStatus,
    hostStatus: host.overallStatus,
    failureSummary: overallStatus === 'PASS' ? [] : [
        'Retry reproduced the original Phase 2B.3.6 failure: Actions API click resolved true and status returned idle, but post-action read-only UI observation (' +
            firstOffset + '-' + lastOffset + ' ms across ' + snapshots.length +
            ' snapshots plus final tree) showed CLICK_COUNT=0 and lastEvent=NONE.',
        allClickZero ? 'All observation snapshots were ok=true with CLICK_COUNT=0 and lastEvent=NONE.' :
            'Not all observation snapshots matched the zero-click/zero-event condition; inspect observation_result.json.',
        'No second click, additional input, engines.stop, accessibility restart, or ADB/Shell/MCP input fallback was attempted after the single device script run.'
    ],
    safety: raw.safety,
    hostSafety: host.safety,
    hostChecks: host.checks
});