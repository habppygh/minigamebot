'use strict';

/*
 * Phase 2B.3.9 — read-only preflight probe.
 *
 * This script NEVER creates a RootAutomator2 session and NEVER calls any input API.
 * It only reads runtime/module/API/root/accessibility/current-UI state and writes a raw JSON report.
 * In particular it does NOT call createRootAutomator2(), press(), tap(), touchUp(), or root_automator exits.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULT_FILE = path.join(__dirname, 'device_readonly_probe_raw.result.json');
const TARGET_PACKAGE = 'org.minigamebot.testui';
const EXPECTED_SCREEN = { width: 720, height: 1280, densityDpi: 320, orientation: 'portrait' };
const MAX_NODES = 180;
const MAX_DEPTH = 30;
const WATCHDOG_MS = 5000;

function errObj(e) {
    if (e === null || e === undefined) return null;
    return {
        name: e && e.name ? String(e.name) : 'Error',
        message: e && e.message !== undefined && e.message !== null ? String(e.message) : String(e),
        code: e && e.code ? String(e.code) : null,
        stack: e && e.stack ? String(e.stack).split('\n').slice(0, 8).join('\n') : null
    };
}
function cloneJson(v) {
    if (v === undefined) return null;
    try { return JSON.parse(JSON.stringify(v)); } catch (_) { return { unserializable: true, type: typeof v }; }
}
function safeGet(obj, prop) { try { return obj[prop]; } catch (e) { return { getterError: errObj(e) }; } }
function sha256Buf(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function rectToObj(rect) {
    if (!rect) return null;
    return {
        left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
        width: typeof rect.width === 'number' ? rect.width : (rect.right - rect.left),
        height: typeof rect.height === 'number' ? rect.height : (rect.bottom - rect.top),
        centerX: typeof rect.centerX === 'number' ? rect.centerX : ((rect.left + rect.right) / 2),
        centerY: typeof rect.centerY === 'number' ? rect.centerY : ((rect.top + rect.bottom) / 2)
    };
}
function pointInBounds(b, x, y) { return !!b && x >= b.left && x < b.right && y >= b.top && y < b.bottom; }
function accessFlag(result) {
    if (result === true) return true;
    if (result && typeof result === 'object') {
        if (typeof result.root === 'boolean') return result.root;
        if (typeof result.granted === 'boolean') return result.granted;
    }
    return false;
}
function normalizeExecResult(result) {
    if (result === null || result === undefined) return { code: null, stdout: '', stderr: '', rawType: typeof result };
    if (typeof result === 'string') return { code: 0, stdout: result, stderr: '', rawType: 'string' };
    if (typeof result === 'object') {
        const code = typeof result.code === 'number' ? result.code : (typeof result.exitCode === 'number' ? result.exitCode : null);
        const stdout = typeof result.stdout === 'string' ? result.stdout : (typeof result.result === 'string' ? result.result : '');
        const stderr = typeof result.stderr === 'string' ? result.stderr : (typeof result.error === 'string' ? result.error : '');
        return { code: code, stdout: String(stdout).trim(), stderr: String(stderr).trim(), rawType: 'object' };
    }
    return { code: null, stdout: '', stderr: '', rawType: typeof result };
}
function withWatchdog(label, fn) {
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString();
    return Promise.race([
        Promise.resolve().then(fn).then(function (value) {
            const endedMs = Date.now();
            return { label: label, settled: true, timedOut: false, resolved: true, startedAt: startedAt, endedAt: new Date(endedMs).toISOString(), durationMs: endedMs - startedMs, value: cloneJson(value), rawType: typeof value, rawValueIsBoolean: typeof value === 'boolean' ? value : null, error: null };
        }, function (e) {
            const endedMs = Date.now();
            return { label: label, settled: true, timedOut: false, resolved: false, startedAt: startedAt, endedAt: new Date(endedMs).toISOString(), durationMs: endedMs - startedMs, value: null, rawType: null, rawValueIsBoolean: null, error: errObj(e) };
        }),
        new Promise(function (resolve) {
            setTimeout(function () {
                const endedMs = Date.now();
                resolve({ label: label, settled: false, timedOut: true, resolved: null, startedAt: startedAt, endedAt: new Date(endedMs).toISOString(), durationMs: endedMs - startedMs, value: null, rawType: null, rawValueIsBoolean: null, error: { name: 'WatchdogTimeout', message: 'caller watchdog ' + WATCHDOG_MS + 'ms expired; underlying Promise is not cancelled' } });
            }, WATCHDOG_MS);
        })
    ]);
}

const startedAt = new Date().toISOString();
const startedMs = Date.now();
const result = {
    test: 'phase_2b_3_9_root_automator2_readonly_preflight_probe',
    phase: 'Phase 2B.3.9 — RootAutomator2 Minimal Controlled Device Validation (read-only preflight)',
    startedAt: startedAt,
    finishedAt: null,
    durationMs: null,
    executionStatus: 'UNKNOWN',
    safety: {
        readOnlyProbe: true,
        createRootAutomator2CallCount: 0,
        rootAutomatorSessionCreated: false,
        pressCallCount: 0,
        tapCallCount: 0,
        touchDownCallCount: 0,
        touchMoveCallCount: 0,
        touchUpCallCount: 0,
        exitCallCount: 0,
        accessibilityClickCallCount: 0,
        actionsClickCallCount: 0,
        shellInputCommandCount: 0,
        screenshotTaken: false,
        appSwitchedByScript: false,
        settingsModified: false
    },
    runtime: {
        nodeVersion: process.version,
        v8Version: process.versions ? process.versions.v8 : null,
        autojsproVersion: process.versions && process.versions.autojspro ? process.versions.autojspro : null,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
        cwd: process.cwd(),
        filename: typeof __filename === 'string' ? __filename : null,
        dirname: typeof __dirname === 'string' ? __dirname : null
    },
    device: null,
    root: { checked: false, checkAccess: null, isRootAvailable: null, accessGrantedFlag: null, idRoot: null, idRootError: null, availability: 'UNKNOWN', notes: [] },
    rootAutomatorApi: {
        moduleLoadAttempted: false, moduleLoaded: false, loadError: null,
        exportsKeys: [], createRootAutomator2Type: 'undefined', createRootAutomator2IsFunction: false,
        sessionCreated: false, pressCallCount: 0, tapCallCount: 0, exitCallCount: 0,
        resolvedModulePath: null, sourceFileReadable: false, sourceSha256: null, sourceBytes: null,
        sourceChecks: {}, staticAuditReference: 'reports/phase-2b-3-7-alternative-input-backend-audit.md §3.3 (frozen historical audit)'
    },
    accessibility: { moduleLoaded: false, enabled: null, servicePresent: false, windowsCount: null, windows: [], rootPackageName: null, rootClassName: null, rootWindowId: null, rootBounds: null, targetWindowCount: 0, targetWindowPresent: false, targetNodesFound: {}, traversal: null },
    foregroundAssessment: { currentAccessibilityRootPackage: null, targetPackage: TARGET_PACKAGE, isTargetAppForegroundByProbe: false, point360_240: null, note: 'Authoritative foreground also checked by host ADB dumpsys; see host summary' }
};

function traverse(root) {
    const out = { nodeCount: 0, truncated: false, maxDepthReached: 0, packageNames: {}, nodes: [], targetNodesFound: {}, targetNodeCounts: {} };
    function walk(node, depth) {
        if (out.nodeCount >= MAX_NODES || depth > MAX_DEPTH) { out.truncated = true; return; }
        out.nodeCount += 1;
        if (depth > out.maxDepthReached) out.maxDepthReached = depth;
        const pkg = safeGet(node, 'packageName');
        if (typeof pkg === 'string') out.packageNames[pkg] = (out.packageNames[pkg] || 0) + 1;
        const sid = safeGet(node, 'id');
        const fullId = safeGet(node, 'fullId');
        const rec = {
            depth: depth, text: safeGet(node, 'text'), className: safeGet(node, 'className'), packageName: pkg,
            shortId: sid, resourceId: fullId, bounds: rectToObj(safeGet(node, 'boundsInScreen')),
            clickable: safeGet(node, 'clickable'), enabled: safeGet(node, 'enabled'), visibleToUser: safeGet(node, 'visibleToUser'),
            windowId: safeGet(node, 'windowId')
        };
        out.nodes.push(rec);
        ['tvStatus', 'btnClick', 'tvClickCount', 'btnLongPress', 'tvLongCount', 'viewPressPad', 'tvPressStats', 'viewGesturePad', 'tvGestureStats'].forEach(function (tid) {
            if (sid === tid || (typeof fullId === 'string' && fullId.endsWith(':id/' + tid))) {
                out.targetNodeCounts[tid] = (out.targetNodeCounts[tid] || 0) + 1;
                out.targetNodesFound[tid] = rec;
            }
        });
        const children = safeGet(node, 'children');
        if (!Array.isArray(children)) return;
        for (let i = 0; i < children.length; i += 1) walk(children[i], depth + 1);
    }
    walk(root, 0);
    return out;
}

(async function main() {
    try {
        // Device identity via official device module.
        try {
            const deviceModule = require('device');
            let readDeviceInfo = null;
            if (typeof deviceModule.readDeviceInfo === 'function') readDeviceInfo = deviceModule.readDeviceInfo();
            result.device = {
                moduleKeys: Object.keys(deviceModule),
                readDeviceInfoType: typeof deviceModule.readDeviceInfo,
                readDeviceInfo: cloneJson(readDeviceInfo),
                deviceWidth: cloneJson(safeGet(deviceModule, 'width')),
                deviceHeight: cloneJson(safeGet(deviceModule, 'height'))
            };
        } catch (e) {
            result.device = { error: errObj(e) };
        }

        // Root permission read-only checks through Bot.js shell module.
        try {
            const shellModule = require('shell');
            result.root.checked = true;
            result.root.shellExportsKeys = Object.keys(shellModule);
            result.root.checkAccessType = typeof shellModule.checkAccess;
            result.root.isRootAvailableType = typeof shellModule.isRootAvailable;
            result.root.execType = typeof shellModule.exec;
            if (typeof shellModule.checkAccess === 'function') {
                result.root.checkAccess = await withWatchdog('shell.checkAccess("root")', function () { return shellModule.checkAccess('root'); });
            }
            if (typeof shellModule.isRootAvailable === 'function') {
                result.root.isRootAvailable = await withWatchdog('shell.isRootAvailable()', function () { return shellModule.isRootAvailable(); });
            }
            const checkVal = result.root.checkAccess ? result.root.checkAccess.value : null;
            const availVal = result.root.isRootAvailable ? result.root.isRootAvailable.value : null;
            result.root.accessGrantedFlag = accessFlag(checkVal);
            const availTrue = availVal === true;
            if (result.root.accessGrantedFlag && typeof shellModule.exec === 'function') {
                try {
                    const idRes = normalizeExecResult(await shellModule.exec('id', { root: true }));
                    result.root.idRoot = idRes;
                    result.root.idRootHasUidZero = /uid=0\(root\)/.test(idRes.stdout || '');
                } catch (e) {
                    result.root.idRootError = errObj(e);
                }
            } else {
                result.root.notes.push('checkAccess("root") not true; skipped root id check to avoid permission prompt');
            }
            if (result.root.idRootHasUidZero === true) result.root.availability = 'AVAILABLE';
            else if (result.root.accessGrantedFlag === true || availTrue) result.root.availability = 'UNKNOWN';
            else result.root.availability = 'UNAVAILABLE';
        } catch (e) {
            result.root.error = errObj(e);
            result.root.notes.push('root probe failed: ' + errObj(e).message);
        }

        // RootAutomator2 API existence only; NO session creation.
        try {
            const rootAutomatorModule = require('root_automator');
            result.rootAutomatorApi.moduleLoadAttempted = true;
            result.rootAutomatorApi.moduleLoaded = true;
            result.rootAutomatorApi.exportsKeys = Object.keys(rootAutomatorModule);
            result.rootAutomatorApi.createRootAutomator2Type = typeof rootAutomatorModule.createRootAutomator2;
            result.rootAutomatorApi.createRootAutomator2IsFunction = typeof rootAutomatorModule.createRootAutomator2 === 'function';
            try {
                const modulePath = require.resolve('root_automator');
                result.rootAutomatorApi.resolvedModulePath = modulePath;
                if (modulePath && fs.existsSync(modulePath)) {
                    const buf = fs.readFileSync(modulePath);
                    const src = buf.toString('utf8');
                    result.rootAutomatorApi.sourceFileReadable = true;
                    result.rootAutomatorApi.sourceSha256 = sha256Buf(buf);
                    result.rootAutomatorApi.sourceBytes = buf.length;
                    const needles = {
                        createRootAutomator2_function: 'function createRootAutomator2(options)',
                        createRootAutomator2_export: 'exports.createRootAutomator2 = createRootAutomator2;',
                        press_method: 'press(x, y, duration) {',
                        exit_method: 'exit(forced) {',
                        tap_calls_press: 'return this.press(x, y, TAP_TIMEOUT);',
                        tap_timeout_5: 'const TAP_TIMEOUT = 5;'
                    };
                    Object.keys(needles).forEach(function (k) {
                        const idx = src.indexOf(needles[k]);
                        result.rootAutomatorApi.sourceChecks[k] = { needle: needles[k], found: idx !== -1, charIndex: idx };
                    });
                }
            } catch (e) {
                result.rootAutomatorApi.resolveOrReadError = errObj(e);
            }
        } catch (e) {
            result.rootAutomatorApi.moduleLoadAttempted = true;
            result.rootAutomatorApi.moduleLoaded = false;
            result.rootAutomatorApi.loadError = errObj(e);
        }

        // Accessibility read-only: windows and current root tree.
        try {
            const accessibilityModule = require('accessibility');
            const inst = accessibilityModule.accessibility || accessibilityModule;
            result.accessibility.moduleLoaded = true;
            result.accessibility.enabled = safeGet(inst, 'enabled');
            const service = safeGet(inst, 'service');
            result.accessibility.servicePresent = service !== null && service !== undefined;
            const ws = safeGet(inst, 'windows');
            if (Array.isArray(ws)) {
                result.accessibility.windowsCount = ws.length;
                for (let i = 0; i < ws.length; i += 1) {
                    const w = ws[i];
                    result.accessibility.windows.push({
                        index: i, id: safeGet(w, 'id'), title: safeGet(w, 'title'), type: safeGet(w, 'type'),
                        active: safeGet(w, 'active'), layer: safeGet(w, 'layer'), bounds: rectToObj(safeGet(w, 'bounds'))
                    });
                }
            } else {
                result.accessibility.windowsError = ws;
            }
            const root = typeof inst.rootOrNull === 'function' ? inst.rootOrNull() : null;
            if (root) {
                result.accessibility.rootPackageName = safeGet(root, 'packageName');
                result.accessibility.rootClassName = safeGet(root, 'className');
                result.accessibility.rootWindowId = safeGet(root, 'windowId');
                result.accessibility.rootBounds = rectToObj(safeGet(root, 'boundsInScreen'));
                result.accessibility.traversal = traverse(root);
                result.accessibility.targetNodesFound = result.accessibility.traversal.targetNodesFound;
                result.accessibility.targetWindowPresent = result.accessibility.rootPackageName === TARGET_PACKAGE;
                result.accessibility.targetWindowCount = result.accessibility.targetWindowPresent ? 1 : 0;
                const btn = result.accessibility.traversal.targetNodesFound.btnClick || null;
                result.foregroundAssessment.point360_240 = {
                    targetPoint: { x: 360, y: 240 },
                    btnClickFound: !!btn,
                    btnClickBounds: btn ? btn.bounds : null,
                    pointInsideBtnClick: btn ? pointInBounds(btn.bounds, 360, 240) : false,
                    clickable: btn ? btn.clickable : null,
                    enabled: btn ? btn.enabled : null,
                    visibleToUser: btn ? btn.visibleToUser : null,
                    initialUiStateVerified: false,
                    reason: btn ? 'target node present in non-test package context' : 'btnClick not present; current root is not the SafetyTestActivity UI'
                };
            } else {
                result.accessibility.rootIsNull = true;
            }
            result.foregroundAssessment.currentAccessibilityRootPackage = result.accessibility.rootPackageName;
            result.foregroundAssessment.isTargetAppForegroundByProbe = result.accessibility.rootPackageName === TARGET_PACKAGE;
        } catch (e) {
            result.accessibility.error = errObj(e);
        }

        // Gate evaluation inside probe: read-only only; never proceeds past this point.
        const rootAvail = result.root.availability === 'AVAILABLE';
        const apiOk = result.rootAutomatorApi.createRootAutomator2IsFunction === true;
        const targetForeground = result.foregroundAssessment.isTargetAppForegroundByProbe === true;
        result.gateEvaluation = {
            rootAvailable: rootAvail,
            rootAvailability: result.root.availability,
            rootAutomatorApiCreateFunctionPresent: apiOk,
            targetForegroundByAccessibilityRoot: targetForeground,
            initialUiStateVerified: false,
            allGatesPassed: false,
            failures: []
        };
        if (!rootAvail) result.gateEvaluation.failures.push('ROOT_NOT_CONFIRMED_AVAILABLE');
        if (!apiOk) result.gateEvaluation.failures.push('ROOT_AUTOMATOR2_CREATE_FUNCTION_MISSING');
        if (!targetForeground) result.gateEvaluation.failures.push('SAFETY_TEST_UI_NOT_FOREGROUND');
        result.gateEvaluation.failures.push('INITIAL_UI_STATE_NOT_VERIFIED_TARGET_UI_ABSENT');
        result.executionStatus = 'READONLY_PREFLIGHT_BLOCKED';
    } catch (e) {
        result.errors = [errObj(e)];
        result.executionStatus = 'PROBE_ERROR';
    } finally {
        result.finishedAt = new Date().toISOString();
        result.durationMs = Date.now() - startedMs;
        fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2) + '\n', 'utf8');
        console.log('[2B.3.9 probe] status=' + result.executionStatus + ' root=' + result.root.availability + ' currentRootPkg=' + result.accessibility.rootPackageName + ' apiCreate=' + result.rootAutomatorApi.createRootAutomator2IsFunction + ' pressCalls=' + result.safety.pressCallCount + ' sessionCreated=' + result.safety.rootAutomatorSessionCreated);
    }
})();