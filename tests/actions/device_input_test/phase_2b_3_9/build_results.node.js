'use strict';

/*
 * Phase 2B.3.9 — build reports/phase-2b-3-9-results.json from read-only preflight evidence.
 * Deterministic with respect to inputs except generatedAt timestamp.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const phaseDir = __dirname;
const repoRoot = path.resolve(phaseDir, '..', '..', '..', '..');
const probePath = path.join(phaseDir, 'evidence', 'preflight', 'device_readonly_probe_raw.result.json');
const hostPath = path.join(phaseDir, 'evidence', 'preflight', 'host_preflight_summary.json');
const outPath = path.join(repoRoot, 'reports', 'phase-2b-3-9-results.json');

const probe = JSON.parse(fs.readFileSync(probePath, 'utf8'));
const host = JSON.parse(fs.readFileSync(hostPath, 'utf8'));

function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function pick(obj, keys) {
    const out = {};
    keys.forEach(function (k) { out[k] = obj && Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : null; });
    return out;
}

const result = {
    phase: 'Phase 2B.3.9',
    test: 'root_automator2_minimal_controlled_device_validation',
    baselineCommit: '267dbf775967beda97c361c49e497deb64d4b6ed',
    generatedAt: new Date().toISOString(),
    finalVerdict: 'BLOCKED',
    finalVerdictReason: 'INITIAL_FOREGROUND_GATE_FAILED_NO_INPUT',
    summary: {
        authorizedRealInputLimit: 1,
        actualRealInputCount: 0,
        createRootAutomator2CallCount: 0,
        rootAutomatorSessionCreated: false,
        pressCallCount: 0,
        tapCallCount: 0,
        exitCallCount: 0,
        safetyTestActivityForeground: false,
        currentForeground: 'app.lawnchair/.LawnchairLauncher',
        rootAvailability: probe.root.availability,
        rootAutomator2CreateFunctionPresent: probe.rootAutomatorApi.createRootAutomator2IsFunction,
        pressMethodFoundInDeviceModuleSource: !!(probe.rootAutomatorApi.sourceChecks && probe.rootAutomatorApi.sourceChecks.press_method && probe.rootAutomatorApi.sourceChecks.press_method.found),
        exitMethodFoundInDeviceModuleSource: !!(probe.rootAutomatorApi.sourceChecks && probe.rootAutomatorApi.sourceChecks.exit_method && probe.rootAutomatorApi.sourceChecks.exit_method.found),
        targetEffect: 'TARGET_EFFECT_UNVERIFIED',
        sessionCleanup: 'NOT_APPLICABLE_NO_SESSION_CREATED',
        residualRootAutomatorServerProcess: false,
        residualSuProcessesObserved: [1881, 4669],
        residualProcessNote: 'su pid 1881 existed before the read-only probe (ppid 1863 sh); su pid 4669 (ppid 2203 org.botjs.app:script) was observed after the read-only root id check. No cleanup/kill was attempted, per task rules.'
    },
    identity: {
        repoRoot: repoRoot,
        gitHead: host.git.head,
        baselineMatch: host.git.baselineMatch,
        remoteMainAtStart: '267dbf775967beda97c361c49e497deb64d4b6ed',
        botjs: host.preflight.botjs,
        deviceOs: host.preflight.deviceOs,
        deviceNodeRuntime: probe.runtime,
        hostChecks: host.checks,
        adbSerial: '127.0.0.1:7555'
    },
    preflightGate: {
        hostAllGatesPassed: host.preflight.passedAllHostGates,
        failures: host.failures,
        foreground: host.preflight.foreground,
        screen: host.preflight.screen,
        accessibilityHostCheck: {
            checksPassed: host.checks.accessibilityEnabledAndBotjsBound,
            settingsFile: 'evidence/preflight/pre_accessibility_settings.txt'
        },
        deviceAccessibilityProbe: {
            moduleLoaded: probe.accessibility.moduleLoaded,
            enabled: probe.accessibility.enabled,
            servicePresent: probe.accessibility.servicePresent,
            windowsCount: probe.accessibility.windowsCount,
            activeWindowTitle: (probe.accessibility.windows || []).filter(function (w) { return w.active === true; }).map(function (w) { return w.title; }),
            rootPackageName: probe.accessibility.rootPackageName,
            rootClassName: probe.accessibility.rootClassName,
            rootWindowId: probe.accessibility.rootWindowId,
            targetWindowPresent: probe.accessibility.targetWindowPresent,
            targetWindowCount: probe.accessibility.targetWindowCount,
            targetNodesFound: probe.accessibility.targetNodesFound
        },
        processes: host.preflight.processes,
        mcpEnginesBefore: host.preflight.mcpEnginesBefore,
        probeGateEvaluation: probe.gateEvaluation
    },
    rootPermission: pick(probe.root, ['checked', 'checkAccess', 'isRootAvailable', 'accessGrantedFlag', 'idRoot', 'idRootHasUidZero', 'availability', 'notes', 'shellExportsKeys', 'checkAccessType', 'isRootAvailableType', 'execType']),
    rootAutomator2ApiCheck: probe.rootAutomatorApi,
    session: {
        attempted: false,
        status: 'NOT_ATTEMPTED',
        reason: 'BLOCKED_PREFLIGHT_FOREGROUND_GATE_BEFORE_SESSION_CREATION',
        createRootAutomator2CallCount: 0,
        created: false,
        rawResult: null,
        durationMs: null
    },
    press: {
        attempted: false,
        status: 'NOT_ATTEMPTED',
        authorizedCallShape: 'await ra.press(360, 240, 50);',
        requested: { x: 360, y: 240, durationMs: 50 },
        pressCallCount: 0,
        tapCallCount: 0,
        rawResult: null,
        durationMs: null
    },
    targetUiObservation: {
        observed: false,
        status: 'TARGET_EFFECT_UNVERIFIED',
        note: 'SafetyTestActivity is not in foreground (Lawnchair launcher is active); test UI Activity is absent from dumpsys activity activities; no btnClick node exists in the current accessibility tree; no press was executed, so no target UI effect was attempted or observed.',
        preForegroundFocus: host.preflight.foreground.focus,
        postForegroundFocus: host.post.focus,
        testUiProcessPresent: (host.post.processes || []).join('\n').indexOf('org.minigamebot.testui') !== -1,
        testUiActivityInResumedTask: false,
        clickCountBefore: null,
        clickCountAfter: null,
        lastEventBefore: null,
        lastEventAfter: null,
        snapshotsCount: 0
    },
    sessionCleanup: {
        attempted: false,
        status: 'NOT_APPLICABLE_NO_SESSION_CREATED',
        exitCallCount: 0,
        rootAutomatorServerProcessResidual: false,
        residualRootShellProcNote: 'Two sleeping su processes observed in supplemental read-only process snapshot: pid 1881 (pre-existing before probe; ppid 1863 sh) and pid 4669 (observed after probe; ppid 2203 org.botjs.app:script). Neither is an app_process/RootAutomator2 server; no kill/cleanup attempted.',
        postProcessListUnchanged: host.post.processListRelevantUnchanged,
        postStateUnchangedComposite: host.checks.postStateUnchanged,
        whyCompositeFalse: 'Process list string changed due to a new sleeping su process (pid 4669) and RSS/VSZ fields of existing Bot.js processes after the probe; foreground, screen, accessibility settings are unchanged.'
    },
    probeRun: {
        invoked: host.probeRun.invoked,
        invocationCount: host.probeRun.invocationCount,
        readOnly: true,
        mcpStatus: host.probeRun.mcpStatus,
        hostDurationMs: host.probeRun.hostDurationMs,
        naturalExit: host.probeRun.naturalExit,
        resultPulled: host.probeRun.resultPulled,
        probeResultSha256: host.probeRun.resultSha256,
        probeResultBytes: host.probeRun.resultBytes,
        deviceExecutionStatus: host.probeRun.deviceExecutionStatus
    },
    safety: {
        authorizedRealInputLimit: 1,
        actualRealInputCount: 0,
        officialAccessibilityClickInvocationCount: 0,
        actionsClickInvocationCount: 0,
        rootAutomatorPressInvocationCount: 0,
        rootAutomatorTapInvocationCount: 0,
        rootAutomatorCreateSessionInvocationCount: 0,
        rootAutomatorExitInvocationCount: 0,
        shizukuInvoked: false,
        shellInputCommandCount: 0,
        adbInputCommandUsed: false,
        screenshotOrMediaProjectionUsed: false,
        appLaunchedSwitchedOrRecreated: false,
        accessibilitySettingsModified: false,
        androidSettingsModified: false,
        apkModified: false,
        mcpConfigModified: false,
        engineStopKillOrForceStopUsed: false,
        productionCodeModified: false,
        probeReadOnlySafety: probe.safety,
        hostSafety: host.safety
    },
    git: host.git,
    evidence: {
        hostSummaryPath: 'tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/host_preflight_summary.json',
        hostSummarySha256: sha256(hostPath),
        probeResultPath: 'tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/device_readonly_probe_raw.result.json',
        probeResultSha256: sha256(probePath),
        probeScriptSha256: sha256(path.join(phaseDir, 'device_readonly_probe.node.js')),
        hostScriptSha256: sha256(path.join(phaseDir, 'run_readonly_preflight.ps1')),
        supplementalProcessDetailPath: 'tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/post_probe_process_detail.txt'
    },
    stopConditionsHit: [
        'SAFETY_TEST_ACTIVITY_NOT_FOREGROUND_BEFORE_SESSION',
        'TASK_RULE_BLOCKED_WITHOUT_ACTIVITY_LAUNCH_OR_RESET'
    ],
    nextStageInputs: [
        'Architect decision required: whether to authorize preparing SafetyTestActivity to foreground (and any clean-state handling) before a fresh Phase 2B.3.9 attempt.',
        'Residual sleeping su processes pid 1881 and pid 4669 observed; task forbids kill/cleanup here. Architect should decide whether to leave as-is or address in a separate authorized step.',
        'Root is currently confirmed AVAILABLE via read-only shell checkAccess/isRootAvailable/id; root_automator module exports createRootAutomator2 and local device source contains press(x,y,duration) and exit(forced).',
        'No RootAutomator2 session was created and no press was executed in this run.'
    ]
};

fs.writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log('[2B.3.9] wrote ' + outPath + ' verdict=' + result.finalVerdict + ' actualRealInputCount=' + result.summary.actualRealInputCount);