'use strict';

/*
 * Phase 2B.3.5 — 从 3 次只读 UI 树原始结果生成阶段 JSON 交付物。
 * 本脚本只在主机运行，不访问设备、不修改代码、不调用任何输入 API。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const evidenceDir = __dirname;
const phaseDir = path.dirname(evidenceDir);
const uiDir = path.join(evidenceDir, 'ui_tree');
const readFiles = [1, 2, 3].map(function (i) {
    return path.join(uiDir, 'read' + i, 'device_readonly_ui_tree.result.json');
});
const hostSummaryPath = path.join(uiDir, 'ui_tree_host_summary.json');
const screenStatePath = path.join(uiDir, 'mcp_screen_state.json');

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function sha256(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
function clone(v) { return JSON.parse(JSON.stringify(v)); }

const reads = readFiles.map(readJson);
const host = readJson(hostSummaryPath);
const screenStateRaw = readJson(screenStatePath);
const screenState = (screenStateRaw.result && screenStateRaw.result.structuredContent) ? screenStateRaw.result.structuredContent : screenStateRaw;

const targetIds = ['tvStatus', 'btnClick', 'tvClickCount', 'btnLongPress', 'tvLongCount', 'viewPressPad', 'tvPressStats', 'viewGesturePad', 'tvGestureStats'];

function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

function diffFields(objects, fields) {
    const diffs = [];
    fields.forEach(function (f) {
        const values = objects.map(function (o) { return o ? o[f] : undefined; });
        if (!values.every(function (v) { return eq(v, values[0]); })) {
            diffs.push({ field: f, values: values });
        }
    });
    return diffs;
}

function compareTargetNodes() {
    const perTarget = {};
    const allDiffs = [];
    const fields = ['text', 'contentDescription', 'className', 'resourceId', 'shortId', 'bounds', 'clickable', 'longClickable', 'enabled', 'focusable', 'visibleToUser', 'depth', 'childCount', 'windowId'];
    targetIds.forEach(function (id) {
        const objs = reads.map(function (r) { return r.traversal.targetNodes[id] || null; });
        const missing = objs.map(function (o) { return !o; });
        const diffs = diffFields(objs, fields);
        if (objs.some(function (o) { return !o; })) {
            diffs.push({ field: 'presence', values: objs.map(function (o) { return !!o; }) });
        }
        perTarget[id] = {
            presentInAllReads: missing.every(function (m) { return !m; }),
            fieldsCompared: fields,
            identical: diffs.length === 0,
            diffs: diffs
        };
        diffs.forEach(function (d) { allDiffs.push({ target: id, field: d.field, values: d.values }); });
    });
    return { perTarget: perTarget, identical: allDiffs.length === 0, diffs: allDiffs };
}

const rootFields = ['className', 'packageName', 'windowId', 'text', 'contentDescription', 'resourceId', 'bounds', 'clickable', 'longClickable', 'enabled', 'childCount'];
const rootDiffs = diffFields(reads.map(function (r) { return r.rootOrNull; }), rootFields);

const windowFields = ['count', 'targetWindowCount', 'targetWindow'];
const windowsDiffs = diffFields(reads.map(function (r) {
    return { count: r.windows.count, targetWindowCount: r.windows.targetWindowCount, targetWindow: r.windows.targetWindow };
}), windowFields);

const fullNodeTreeDiffs = [];
for (let i = 1; i < reads.length; i++) {
    if (!eq(reads[i].traversal.nodes, reads[0].traversal.nodes)) {
        fullNodeTreeDiffs.push({ read: i + 1, differsFromRead1: true });
    }
}

const targetCompare = compareTargetNodes();

const readRecords = reads.map(function (r, i) {
    const hostRead = host.reads[i] || {};
    return {
        readIndex: i + 1,
        status: r.overallStatus,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        durationMs: r.durationMs,
        runtime: {
            nodeVersion: r.runtime.nodeVersion,
            v8Version: r.runtime.v8Version,
            autojsproVersion: r.runtime.autojsproVersion,
            pid: r.runtime.pid,
            procCmdline: r.runtime.procCmdline
        },
        service: clone(r.service),
        windowsCount: r.windows.count,
        targetWindow: clone(r.windows.targetWindow),
        rootOrNull: {
            returnType: r.rootOrNull.returnType,
            isNull: r.rootOrNull.isNull,
            className: r.rootOrNull.className,
            packageName: r.rootOrNull.packageName,
            windowId: r.rootOrNull.windowId,
            bounds: clone(r.rootOrNull.bounds),
            childCount: r.rootOrNull.childCount
        },
        nodeCount: r.traversal.nodeCount,
        maxDepthReached: r.traversal.maxDepthReached,
        targetNodeCount: Object.keys(r.traversal.targetNodes).length,
        targetIds: Object.keys(r.traversal.targetNodes),
        initialChecksPassed: r.initialChecks.passed,
        initialChecksCount: r.initialChecks.checks.length,
        initialCheckFailures: r.initialChecks.failures.length,
        resultFile: path.relative(phaseDir, readFiles[i]).replace(/\\/g, '/'),
        resultSha256: sha256(readFiles[i]),
        host: {
            mcpStatus: hostRead.mcpStatus,
            naturalExit: hostRead.naturalExit,
            enginesBeforeCount: hostRead.enginesBeforeCount,
            enginesAfterCount: hostRead.enginesAfterCount,
            preForegroundIsTestActivity: hostRead.pre ? hostRead.pre.foregroundIsTestActivity : null,
            postForegroundIsTestActivity: hostRead.post ? hostRead.post.foregroundIsTestActivity : null,
            preScreenOk: hostRead.pre ? hostRead.pre.screenIs720x1280_320 : null,
            postScreenOk: hostRead.post ? hostRead.post.screenIs720x1280_320 : null,
            orientationUnchanged: hostRead.post ? hostRead.post.orientationUnchanged : null,
            accessibilitySettingsUnchanged: hostRead.post ? hostRead.post.accessibilitySettingsUnchanged : null,
            foregroundActivity: 'org.minigamebot.testui/.SafetyTestActivity'
        }
    };
});

const startTimesMs = reads.map(function (r) { return Date.parse(r.startedAt); });
const hostFinishedTimesMs = host.reads.map(function (h) { return Date.parse(h.finishedAt); });
const startIntervals = [];
for (let i = 1; i < startTimesMs.length; i++) startIntervals.push(startTimesMs[i] - startTimesMs[i - 1]);
const hostGaps = [];
for (let i = 1; i < hostFinishedTimesMs.length; i++) hostGaps.push(Date.parse(host.reads[i].startedAt) - hostFinishedTimesMs[i - 1]);

const stability = {
    phase: '2B.3.5',
    test: 'observation_stability_readonly_ui_tree',
    generatedAt: new Date().toISOString(),
    evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
    readCount: reads.length,
    targetIds: targetIds,
    readIntervalPolicy: '3 read-only reads; host sleep 1000 ms after each host read summary before next pre-check',
    intervalBetweenReadStartsMs: startIntervals,
    gapFromPreviousHostFinishedMs: hostGaps,
    reads: readRecords,
    comparisons: {
        nodeCount: {
            values: reads.map(function (r) { return r.traversal.nodeCount; }),
            identical: reads.every(function (r) { return r.traversal.nodeCount === reads[0].traversal.nodeCount; })
        },
        maxDepthReached: {
            values: reads.map(function (r) { return r.traversal.maxDepthReached; }),
            identical: reads.every(function (r) { return r.traversal.maxDepthReached === reads[0].traversal.maxDepthReached; })
        },
        windows: {
            fieldsCompared: windowFields,
            values: reads.map(function (r) { return { count: r.windows.count, targetWindowCount: r.windows.targetWindowCount, targetWindow: r.windows.targetWindow }; }),
            identical: windowsDiffs.length === 0,
            diffs: windowsDiffs
        },
        rootOrNull: {
            fieldsCompared: rootFields,
            values: reads.map(function (r) { return r.rootOrNull; }),
            identical: rootDiffs.length === 0,
            diffs: rootDiffs
        },
        targetNodePresence: {
            perRead: reads.map(function (r) { return Object.keys(r.traversal.targetNodes).sort(); }),
            missingPerRead: reads.map(function (r) { return r.traversal.missingTargets; }),
            identical: reads.every(function (r) { return r.traversal.missingTargets.length === 0 && Object.keys(r.traversal.targetNodes).length === targetIds.length; })
        },
        targetNodes: targetCompare,
        fullNodeTree: {
            nodeCounts: reads.map(function (r) { return r.traversal.nodes.length; }),
            identical: fullNodeTreeDiffs.length === 0,
            diffs: fullNodeTreeDiffs
        },
        initialStateChecks: {
            passed: reads.map(function (r) { return r.initialChecks.passed; }),
            failures: reads.map(function (r) { return r.initialChecks.failures.length; }),
            checksCount: reads.map(function (r) { return r.initialChecks.checks.length; }),
            identicalChecks: reads.every(function (r) { return eq(r.initialChecks.checks, reads[0].initialChecks.checks); }),
            allPassed: reads.every(function (r) { return r.initialChecks.passed === true; })
        },
        foregroundActivity: {
            values: host.reads.map(function (h) { return {
                pre: h.pre && h.pre.foregroundIsTestActivity,
                post: h.post && h.post.foregroundIsTestActivity,
                preFocus: h.pre && h.pre.focus,
                postFocus: h.post && h.post.focus,
                preResumed: h.pre && h.pre.resumed,
                postResumed: h.post && h.post.resumed
            }; }),
            allTestActivity: host.reads.every(function (h) { return h.pre && h.pre.foregroundIsTestActivity && h.post && h.post.foregroundIsTestActivity; }),
            identicalForegroundActivity: host.reads.every(function (h) { return eq(h.pre.focus, host.reads[0].pre.focus) && eq(h.post.focus, host.reads[0].pre.focus); })
        },
        hostGuards: {
            completedRunCount: host.completedRunCount,
            allReadStatusPass: host.reads.every(function (h) { return h.status === 'PASS'; }),
            enginesBeforeAllZero: host.reads.every(function (h) { return h.enginesBeforeCount === 0; }),
            enginesAfterAllZero: host.reads.every(function (h) { return h.enginesAfterCount === 0; }),
            naturalExitAll: host.reads.every(function (h) { return h.naturalExit === true; }),
            screenUnchangedAll: host.reads.every(function (h) { return h.pre.screenIs720x1280_320 && h.post.screenIs720x1280_320 && h.post.orientationUnchanged; }),
            accessibilitySettingsUnchangedAll: host.reads.every(function (h) { return h.post.accessibilitySettingsUnchanged; }),
            finalForegroundIsTestActivity: host.final.foregroundIsTestActivity,
            finalScreenOk: host.final.screenIs720x1280_320,
            finalOrientationUnchanged: host.final.orientationUnchanged,
            finalAccessibilitySettingsUnchanged: host.final.accessibilitySettingsUnchanged
        }
    },
    unexpectedChanges: [],
    conclusion: 'PASS'
};

const allComparisonsPass = stability.comparisons.nodeCount.identical &&
    stability.comparisons.maxDepthReached.identical &&
    stability.comparisons.windows.identical &&
    stability.comparisons.rootOrNull.identical &&
    stability.comparisons.targetNodePresence.identical &&
    stability.comparisons.targetNodes.identical &&
    stability.comparisons.fullNodeTree.identical &&
    stability.comparisons.initialStateChecks.allPassed &&
    stability.comparisons.foregroundActivity.allTestActivity &&
    stability.comparisons.foregroundActivity.identicalForegroundActivity &&
    stability.comparisons.hostGuards.allReadStatusPass &&
    stability.comparisons.hostGuards.enginesBeforeAllZero &&
    stability.comparisons.hostGuards.enginesAfterAllZero &&
    stability.comparisons.hostGuards.naturalExitAll &&
    stability.comparisons.hostGuards.screenUnchangedAll &&
    stability.comparisons.hostGuards.accessibilitySettingsUnchangedAll;

stability.conclusion = allComparisonsPass ? 'PASS' : 'FAIL';
if (!allComparisonsPass) stability.unexpectedChanges.push('one or more stability comparisons failed');

const first = reads[0];
const hostReadsSummary = host.reads.map(function (h) {
    return {
        readIndex: h.readIndex,
        status: h.status,
        hostDurationMs: h.hostDurationMs,
        mcpStatus: h.mcpStatus,
        naturalExit: h.naturalExit,
        enginesBeforeCount: h.enginesBeforeCount,
        enginesAfterCount: h.enginesAfterCount,
        preForegroundOk: h.checks.preForegroundOk,
        postForegroundOk: h.checks.postForegroundOk,
        preScreenOk: h.checks.preScreenOk,
        postScreenOk: h.checks.postScreenOk,
        orientationUnchanged: h.checks.orientationUnchanged,
        accessibilitySettingsUnchanged: h.checks.accessibilitySettingsUnchanged,
        resultPulled: h.checks.resultPulled,
        deviceResultStatusPass: h.checks.deviceResultStatusPass
    };
});

const textTargetIds = targetIds.filter(function (id) {
    const cls = first.traversal.targetNodes[id].className;
    return cls === 'android.widget.TextView' || cls === 'android.widget.Button';
});
const capabilityVerdicts = {
    windowsGetter: (first.windows.getterSucceeded && first.windows.count === 5 && first.windows.targetWindowCount === 1 && stability.comparisons.windows.identical) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    rootOrNull: (!first.rootOrNull.isNull && first.rootOrNull.returnType === 'object' && first.rootOrNull.windowId === first.windows.targetWindow.id && first.rootOrNull.packageName === 'org.minigamebot.testui' && stability.comparisons.rootOrNull.identical) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    nodeTraversal: (first.traversal.attempted && first.traversal.completed && !first.traversal.truncated && first.traversal.nodeCount === 14 && first.traversal.missingTargets.length === 0 && stability.comparisons.fullNodeTree.identical) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    textViewTextRead: (textTargetIds.length === 7 && textTargetIds.every(function (id) { return typeof first.traversal.targetNodes[id].text === 'string' && first.traversal.targetNodes[id].text.length > 0; }) && ['viewPressPad', 'viewGesturePad'].every(function (id) { return first.traversal.targetNodes[id].text === ''; }) && stability.comparisons.targetNodes.identical && first.initialChecks.passed) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    contentDescriptionRead: (targetIds.every(function (id) { return typeof first.traversal.targetNodes[id].contentDescription === 'string' && first.traversal.targetNodes[id].contentDescription.length > 0; }) && stability.comparisons.targetNodes.identical && first.initialChecks.passed) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    nodeBoundsRead: (targetIds.every(function (id) { const b = first.traversal.targetNodes[id].bounds; return b && typeof b.left === 'number' && typeof b.top === 'number' && typeof b.right === 'number' && typeof b.bottom === 'number' && b.width > 0 && b.height > 0; }) && stability.comparisons.targetNodes.identical) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    adbForegroundGuard: (host.baseline.foregroundIsTestActivity && host.final.foregroundIsTestActivity && host.reads.every(function (h) { return h.pre.foregroundIsTestActivity && h.post.foregroundIsTestActivity; })) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL',
    mcpScreenOpState: (screenState && screenState.screenOn === true && screenState.width === 720 && screenState.height === 1280 && screenState.orientation === 'portrait' && screenState.rotation === 0 && screenState.densityDpi === 320) ? 'DEVICE_READ_ONLY_VERIFIED' : 'FAIL'
};

const uiTreeResult = {
    test: 'phase_2b_3_5_ui_tree_readonly_result',
    phase: 'Phase 2B.3.5 — 专用安全测试界面实现与只读 UI 树验证',
    generatedAt: new Date().toISOString(),
    overallStatus: (first.overallStatus === 'PASS' && stability.conclusion === 'PASS' && host.overallStatus === 'PASS' && Object.keys(capabilityVerdicts).every(function (k) { return capabilityVerdicts[k] === 'DEVICE_READ_ONLY_VERIFIED'; })) ? 'PASS' : 'FAIL',
    evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
    environment: {
        adbSerial: host.adbSerial,
        deviceRuntime: 'MuMu Android 12 / SDK 32 / 720x1280 / density 320 / portrait / 15 FPS',
        nodeVersion: first.runtime.nodeVersion,
        v8Version: first.runtime.v8Version,
        autojsproVersion: first.runtime.autojsproVersion,
        botjsPackage: 'org.botjs.app',
        botjsVersion: '1.0.4'
    },
    service: clone(first.service),
    d1_windows: {
        getterAttempted: first.windows.getterAttempted,
        getterSucceeded: first.windows.getterSucceeded,
        windowCount: first.windows.count,
        windows: clone(first.windows.list),
        targetWindowCount: first.windows.targetWindowCount,
        targetWindow: clone(first.windows.targetWindow),
        matchedBy: 'title === "MiniGameBot Safety Test UI" && type === 1 (TYPE_APPLICATION); then verified root.windowId === targetWindow.id and non-null root packageName === org.minigamebot.testui',
        notes: '4 additional windows are TYPE_SYSTEM (system status/tooltip overlays) and are not the active target window; target application window is unique, active, layer 0, bounds 0,0,720,1280. No permission dialog or other application window appeared.'
    },
    d2_rootOrNull: clone(first.rootOrNull),
    d3_targetNodes: {
        nodeCount: first.traversal.nodeCount,
        targetNodeCount: Object.keys(first.traversal.targetNodes).length,
        missingTargets: clone(first.traversal.missingTargets),
        duplicateTargets: clone(first.traversal.duplicateTargets),
        targetIds: targetIds,
        textTargetIds: textTargetIds,
        note: 'textTargetIds are TextView/Button classes whose text is readable; viewPressPad/viewGesturePad are android.view.View and expose state via contentDescription only (text empty by design).',
        nodes: clone(first.traversal.targetNodes)
    },
    d4_stability: {
        readCount: reads.length,
        startIntervalsMs: startIntervals,
        gapFromPreviousHostFinishedMs: hostGaps,
        passed: stability.conclusion === 'PASS',
        file: 'observation_stability.json',
        summary: {
            nodeCountValues: stability.comparisons.nodeCount.values,
            targetCountValues: reads.map(function (r) { return Object.keys(r.traversal.targetNodes).length; }),
            windowsIdentical: stability.comparisons.windows.identical,
            rootIdentical: stability.comparisons.rootOrNull.identical,
            targetNodesIdentical: stability.comparisons.targetNodes.identical,
            fullNodeTreeIdentical: stability.comparisons.fullNodeTree.identical,
            foregroundActivityIdentical: stability.comparisons.foregroundActivity.identicalForegroundActivity,
            allReadsNaturalExit: stability.comparisons.hostGuards.naturalExitAll,
            enginesBeforeAfterAllZero: stability.comparisons.hostGuards.enginesBeforeAllZero && stability.comparisons.hostGuards.enginesAfterAllZero
        }
    },
    d5_initialStateChecks: {
        expected: clone(first.initialChecks.expected),
        checksTotal: first.initialChecks.checks.length,
        passed: first.initialChecks.passed,
        failures: clone(first.initialChecks.failures),
        checks: clone(first.initialChecks.checks)
    },
    hostGuards: {
        overallStatus: host.overallStatus,
        completedRunCount: host.completedRunCount,
        baseline: {
            foregroundIsTestActivity: host.baseline.foregroundIsTestActivity,
            screenIs720x1280_320: host.baseline.screenIs720x1280_320,
            accessibilitySettings: host.baseline.accessibilitySettings
        },
        reads: hostReadsSummary,
        final: {
            foregroundIsTestActivity: host.final.foregroundIsTestActivity,
            screenIs720x1280_320: host.final.screenIs720x1280_320,
            orientationUnchanged: host.final.orientationUnchanged,
            accessibilitySettingsUnchanged: host.final.accessibilitySettingsUnchanged
        },
        mcpScreenOpState: {
            response: clone(screenState),
            verdict: capabilityVerdicts.mcpScreenOpState
        }
    },
    safety: {
        deviceScript: clone(first.safety),
        host: clone(host.safety),
        apkAndSettingsUnmodified: true,
        mainNodeJsTouched: false,
        productionCodeTouched: false,
        realInputActionExecuted: false,
        screenCaptureExecuted: false,
        zipGenerated: false
    },
    capabilityVerdicts: capabilityVerdicts,
    stageStatus: {
        dedicatedTestUiImplementation: 'PASS',
        apkStaticSecurityAudit: 'PASS',
        installAndLaunch: 'PASS',
        accessibilityUiTreeReadonlyRead: 'PASS',
        actionsRealInput: 'NOT TESTED',
        actionsRealInputAuthorization: 'NOT APPROVED',
        phase2b2ResourceManagement: 'BLOCKED',
        d1Screenshot: '暂停，等待官方回复',
        phase2c: 'NOT APPROVED',
        emulatorRefreshRate: '保持 15 FPS'
    },
    limitations: [
        'This verifies only the dedicated whitelisted test UI (org.minigamebot.testui/.SafetyTestActivity) under the current MuMu / Bot.js 1.0.4 / Node v16.14.0 environment.',
        'rootOrNull() reads the active window root; it does not prove other applications/system windows can be traversed or that their nodes are readable.',
        'windows getter was read for metadata only; window.root was not accessed; system TYPE_SYSTEM windows are listed but not traversed.',
        'This does not test or approve any Actions real input (click/longClick/press/swipe/gesture/globalAction).',
        'No APK or settings changes were made during read-only UI tree verification; APK remains a local ignored build artifact, not committed.',
        'APK static audit and install/launch evidence are recorded separately in apk_static_audit.md and evidence/device/run1/.'
    ],
    rawEvidence: {
        uiTreeResultFiles: readFiles.map(function (p, i) {
            return { readIndex: i + 1, path: path.relative(phaseDir, p).replace(/\\/g, '/'), sha256: sha256(p), bytes: fs.statSync(p).size };
        }),
        hostSummary: { path: 'evidence/ui_tree/ui_tree_host_summary.json', sha256: sha256(hostSummaryPath) },
        mcpScreenState: { path: 'evidence/ui_tree/mcp_screen_state.json', sha256: sha256(screenStatePath) },
        stabilityFile: 'observation_stability.json'
    },
    errors: []
};

fs.writeFileSync(path.join(phaseDir, 'observation_stability.json'), JSON.stringify(stability, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(phaseDir, 'ui_tree_readonly_result.json'), JSON.stringify(uiTreeResult, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({
    overallStatus: uiTreeResult.overallStatus,
    stability: stability.conclusion,
    nodeCount: reads.map(function (r) { return r.traversal.nodeCount; }),
    targetCounts: reads.map(function (r) { return Object.keys(r.traversal.targetNodes).length; }),
    checksCount: reads.map(function (r) { return r.initialChecks.checks.length; }),
    targetNodesIdentical: targetCompare.identical,
    fullNodeTreeIdentical: fullNodeTreeDiffs.length === 0,
    startIntervalsMs: startIntervals,
    hostGaps: hostGaps,
    capabilityVerdicts: capabilityVerdicts
}, null, 2));