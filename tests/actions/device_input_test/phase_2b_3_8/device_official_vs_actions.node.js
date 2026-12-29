'use strict';

/*
 * Phase 2B.3.8 — Official API vs Actions Click Controlled Comparison.
 *
 * Device-side script. It performs EXACTLY these three authorized real inputs, in order,
 * only if all read-only preflight gates pass:
 *   T1: accessibilityModule.click(360, 240)                      (official API only)
 *   T2: actions.click(360, 240, { timeoutMs: 5000 })             (Actions wrapper)
 *   T3: actions.click(497, 954, { timeoutMs: 5000 })             (Actions wrapper, second point)
 *
 * No retry, no extra point, no other input API, no screenshot, no app switching, no shell input,
 * no engine stop. Read-only observation uses accessibility.enabled/.service/.windows metadata,
 * rootOrNull() and LazyUiObject getters only; reads device info via platform/device.js.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const statusHelpers = require('../../status_diagnostic_helpers.node.js');

const PREFLIGHT_ONLY_PROBE = false;

const RESULT_FILE = path.join(__dirname, 'device_official_vs_actions_raw.result.json');
const PROBE_RESULT_FILE = path.join(__dirname, 'preflight_probe_raw.result.json');
const ACTIONS_REL = '../../../../platform/actions.js';
const DEVICE_REL = '../../../../platform/device.js';
const ACTIONS_SHA256_EXPECTED = 'b28201ab6ac51bc3895a9d3bcd7ca5f259de7709536bb0ae7d1f5433bca5ffea';
const DEVICE_SHA256_EXPECTED = '1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920';
const BASELINE_COMMIT = 'e806a77d23325973847c02055c5188b9192fcb1e';
const TARGET_PACKAGE = 'org.minigamebot.testui';
const TARGET_ACTIVITY = 'org.minigamebot.testui/.SafetyTestActivity';
const TARGET_WINDOW_TITLE = 'MiniGameBot Safety Test UI';
const TARGET_IDS = [
    'tvStatus', 'btnClick', 'tvClickCount', 'btnLongPress', 'tvLongCount',
    'viewPressPad', 'tvPressStats', 'viewGesturePad', 'tvGestureStats'
];
const EXPECTED_BOUNDS_360_240 = { left: 48, top: 184, right: 672, bottom: 296 };
const EXPECTED_SCREEN = { width: 720, height: 1280, densityDpi: 320, orientation: 'portrait' };
const POINT_T1_T2 = { x: 360, y: 240 };
const POINT_T3 = { x: 497, y: 954 };
const ACTIONS_TIMEOUT_MS = 5000;
const T1_WATCHDOG_MS = 5000;
const ACTIONS_OUTER_WATCHDOG_MS = 8000;
const OBSERVATION_WINDOW_MS = 3000;
const OBSERVATION_INTERVAL_MS = 250;
const MAX_OBSERVATION_SNAPSHOTS = 40;
const MAX_NODES = 800;
const MAX_DEPTH = 40;
const TYPE_NAMES = {
    1: 'TYPE_APPLICATION', 2: 'TYPE_INPUT_METHOD', 3: 'TYPE_SYSTEM',
    4: 'TYPE_ACCESSIBILITY_OVERLAY', 5: 'TYPE_SPLIT_SCREEN_DIVIDER'
};
const EXPECTED_ZERO_TOKENS_STATUS = [
    'LONG_COUNT=0', 'PRESS_COUNT=0', 'PRESS_CANCEL_COUNT=0', 'GESTURE_CANCEL_COUNT=0',
    'STROKES=0', 'MULTIPTR=0'
];
const EXPECTED_ZERO_TOKENS_PRESS = ['PRESS_COUNT=0', 'LAST_PRESS_MS=0', 'CANCEL_COUNT=0'];
const EXPECTED_ZERO_TOKENS_GESTURE = [
    'STROKES=0', 'MULTIPTR=0', 'DOWN_COUNT=0', 'UP_COUNT=0', 'GESTURE_CANCEL_COUNT=0',
    'LAST_DURATION_MS=0', 'LAST_SAMPLES=0', 'LAST_MAX_POINTERS=0', 'LAST_START=0,0', 'LAST_END=0,0'
];

const startedAt = new Date().toISOString();
const startedMs = Date.now();

function errObj(e) {
    if (e === null || e === undefined) return null;
    const out = {
        name: e && e.name ? String(e.name) : 'Error',
        message: e && e.message !== undefined && e.message !== null ? String(e.message) : String(e),
        code: e && e.code ? String(e.code) : null,
        details: e && e.details ? cloneJson(e.details) : null,
        stack: e && e.stack ? String(e.stack).split('\n').slice(0, 8).join('\n') : null
    };
    return out;
}

function cloneJson(value) {
    if (value === undefined) return null;
    try { return JSON.parse(JSON.stringify(value)); } catch (_) { return { unserializable: true, valueType: typeof value }; }
}

function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
function safeGet(obj, prop) { try { return obj[prop]; } catch (e) { return { getterError: errObj(e) }; } }
function sha256File(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }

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

function pointInBounds(bounds, x, y) {
    return !!bounds && x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
}

function hasToken(text, token) { return typeof text === 'string' && text.indexOf(token) !== -1; }

function parseTokenMap(text) {
    const out = {};
    if (typeof text !== 'string') return out;
    const re = /(?:^|\|\s*|\s)([A-Za-z][A-Za-z0-9_]*)=([A-Za-z0-9_,.-]+)/g;
    let m;
    while ((m = re.exec(text)) !== null) out[m[1]] = m[2];
    return out;
}

function parseIntToken(text, key) {
    const map = parseTokenMap(text);
    if (!Object.prototype.hasOwnProperty.call(map, key)) return null;
    const n = parseInt(map[key], 10);
    return Number.isFinite(n) ? n : null;
}

function parseLastEvent(text) { return parseTokenMap(text).lastEvent || null; }

function captureUiSnapshot(label, includeAllNodes) {
    const capturedMs = Date.now();
    const snap = {
        label: label,
        capturedAt: new Date(capturedMs).toISOString(),
        capturedAtMs: capturedMs,
        ok: false,
        errors: [],
        accessibility: { moduleLoaded: false, enabled: null, enabledTypeOf: null, servicePresent: false, serviceTypeOf: null },
        windows: { getterSucceeded: false, count: null, list: [], targetWindows: [], targetWindowCount: 0, targetWindow: null },
        root: { rootOrNullCalled: false, isNull: null, error: null, packageName: null, windowId: null, className: null, bounds: null, childCount: null },
        traversal: { attempted: false, completed: false, nodeCount: 0, maxDepthReached: 0, truncated: false, targetNodes: {}, targetNodeCounts: {}, missingTargets: [], duplicateTargets: [], nodes: includeAllNodes ? [] : null },
        state: null,
        checks: {}
    };

    function walk(node, depth, out) {
        if (snap.traversal.nodeCount >= MAX_NODES || depth > MAX_DEPTH) { snap.traversal.truncated = true; return; }
        snap.traversal.nodeCount += 1;
        if (depth > snap.traversal.maxDepthReached) snap.traversal.maxDepthReached = depth;
        const b = safeGet(node, 'boundsInScreen');
        const shortId = safeGet(node, 'id');
        const fullId = safeGet(node, 'fullId');
        const rec = {
            index: out ? out.length : snap.traversal.nodeCount - 1,
            depth: depth,
            text: safeGet(node, 'text'),
            contentDescription: safeGet(node, 'desc'),
            className: safeGet(node, 'className'),
            packageName: safeGet(node, 'packageName'),
            resourceId: fullId,
            shortId: shortId,
            bounds: rectToObj(b),
            clickable: safeGet(node, 'clickable'),
            longClickable: safeGet(node, 'longClickable'),
            enabled: safeGet(node, 'enabled'),
            focusable: safeGet(node, 'focusable'),
            visibleToUser: safeGet(node, 'visibleToUser'),
            childCount: safeGet(node, 'childCount'),
            windowId: safeGet(node, 'windowId')
        };
        if (out) out.push(rec);
        for (let i = 0; i < TARGET_IDS.length; i += 1) {
            const tid = TARGET_IDS[i];
            if (shortId === tid || (typeof fullId === 'string' && fullId.endsWith(':id/' + tid))) {
                const target = {
                    text: safeGet(node, 'text'),
                    contentDescription: safeGet(node, 'desc'),
                    className: safeGet(node, 'className'),
                    resourceId: fullId,
                    shortId: shortId,
                    bounds: rectToObj(b),
                    clickable: safeGet(node, 'clickable'),
                    longClickable: safeGet(node, 'longClickable'),
                    enabled: safeGet(node, 'enabled'),
                    focusable: safeGet(node, 'focusable'),
                    visibleToUser: safeGet(node, 'visibleToUser'),
                    depth: safeGet(node, 'depth'),
                    childCount: safeGet(node, 'childCount'),
                    windowId: safeGet(node, 'windowId')
                };
                snap.traversal.targetNodeCounts[tid] = (snap.traversal.targetNodeCounts[tid] || 0) + 1;
                if (snap.traversal.targetNodeCounts[tid] === 1) snap.traversal.targetNodes[tid] = target;
                else { snap.traversal.duplicateTargets.push(tid); delete snap.traversal.targetNodes[tid]; }
            }
        }
        const children = safeGet(node, 'children');
        if (!Array.isArray(children)) {
            if (children && children.getterError) throw new Error('children getter failed at node ' + rec.index + ': ' + children.getterError.message);
            return;
        }
        for (let i = 0; i < children.length; i += 1) walk(children[i], depth + 1, out);
    }

    try {
        const inst = accessibilityModule.accessibility;
        if (!inst) throw new Error('accessibility.accessibility export is missing');
        snap.accessibility.moduleLoaded = true;
        snap.accessibility.enabled = safeGet(inst, 'enabled');
        snap.accessibility.enabledTypeOf = typeof snap.accessibility.enabled;
        const service = safeGet(inst, 'service');
        snap.accessibility.servicePresent = service !== null && service !== undefined;
        snap.accessibility.serviceTypeOf = typeof service;
        if (snap.accessibility.enabled !== true) throw new Error('accessibility.enabled is not true: ' + JSON.stringify(snap.accessibility.enabled));
        if (!snap.accessibility.servicePresent) throw new Error('accessibility.service is null/undefined');

        const ws = safeGet(inst, 'windows');
        if (!Array.isArray(ws)) throw new Error('accessibility.windows getter did not return an array');
        snap.windows.getterSucceeded = true;
        snap.windows.count = ws.length;
        for (let i = 0; i < ws.length; i += 1) {
            const w = ws[i];
            const wt = safeGet(w, 'type');
            const item = {
                index: i, id: safeGet(w, 'id'), title: safeGet(w, 'title'), type: wt,
                typeName: TYPE_NAMES[wt] || ('UNKNOWN_' + wt), active: safeGet(w, 'active'),
                layer: safeGet(w, 'layer'), bounds: rectToObj(safeGet(w, 'bounds'))
            };
            snap.windows.list.push(item);
            if (item.title === TARGET_WINDOW_TITLE && item.type === 1) snap.windows.targetWindows.push(item);
        }
        snap.windows.targetWindowCount = snap.windows.targetWindows.length;
        if (snap.windows.targetWindowCount === 1) snap.windows.targetWindow = snap.windows.targetWindows[0];
        if (snap.windows.targetWindowCount !== 1) throw new Error('expected exactly 1 target window, found ' + snap.windows.targetWindowCount);
        const targetWin = snap.windows.targetWindow;
        if (targetWin.active !== true) throw new Error('target window is not active');
        if (!targetWin.bounds || targetWin.bounds.left !== 0 || targetWin.bounds.top !== 0 || targetWin.bounds.right !== EXPECTED_SCREEN.width || targetWin.bounds.bottom !== EXPECTED_SCREEN.height) {
            throw new Error('target window bounds unexpected: ' + JSON.stringify(targetWin.bounds));
        }

        snap.root.rootOrNullCalled = true;
        let root = null;
        try { root = inst.rootOrNull(); } catch (e) { snap.root.error = errObj(e); throw e; }
        snap.root.isNull = root === null;
        if (root === null) throw new Error('rootOrNull() returned null');
        snap.root.packageName = safeGet(root, 'packageName');
        snap.root.windowId = safeGet(root, 'windowId');
        snap.root.className = safeGet(root, 'className');
        snap.root.bounds = rectToObj(safeGet(root, 'boundsInScreen'));
        snap.root.childCount = safeGet(root, 'childCount');
        if (snap.root.packageName !== TARGET_PACKAGE) throw new Error('root packageName mismatch: ' + JSON.stringify(snap.root.packageName));
        if (snap.root.windowId !== targetWin.id) throw new Error('root windowId mismatch: root=' + JSON.stringify(snap.root.windowId) + ' targetWin=' + JSON.stringify(targetWin.id));

        snap.traversal.attempted = true;
        walk(root, 0, snap.traversal.nodes);
        snap.traversal.completed = true;
        if (snap.traversal.truncated) throw new Error('traversal truncated');
        for (let i = 0; i < TARGET_IDS.length; i += 1) {
            const tid = TARGET_IDS[i];
            if (!snap.traversal.targetNodes[tid]) snap.traversal.missingTargets.push(tid);
        }
        if (snap.traversal.missingTargets.length > 0) throw new Error('missing target nodes: ' + snap.traversal.missingTargets.join(','));
        if (snap.traversal.duplicateTargets.length > 0) throw new Error('duplicate target nodes: ' + snap.traversal.duplicateTargets.join(','));
        snap.state = parseTreeState(snap.traversal.targetNodes);
        snap.ok = true;
    } catch (e) {
        snap.errors.push({ stage: label, error: errObj(e) });
        snap.ok = false;
    }
    return snap;
}

function parseTreeState(t) {
    const getText = function (id) { return t[id] ? t[id].text : null; };
    const getDesc = function (id) { return t[id] ? t[id].contentDescription : null; };
    const raw = {
        tvStatusText: getText('tvStatus'), tvStatusDesc: getDesc('tvStatus'),
        btnClickText: getText('btnClick'), btnClickDesc: getDesc('btnClick'),
        tvClickCountText: getText('tvClickCount'), tvClickCountDesc: getDesc('tvClickCount'),
        btnLongPressText: getText('btnLongPress'), btnLongPressDesc: getDesc('btnLongPress'),
        tvLongCountText: getText('tvLongCount'), tvLongCountDesc: getDesc('tvLongCount'),
        tvPressStatsText: getText('tvPressStats'), tvPressStatsDesc: getDesc('tvPressStats'),
        viewPressPadDesc: getDesc('viewPressPad'),
        tvGestureStatsText: getText('tvGestureStats'), tvGestureStatsDesc: getDesc('tvGestureStats'),
        viewGesturePadDesc: getDesc('viewGesturePad')
    };
    const statusText = raw.tvStatusText;
    const statusDesc = raw.tvStatusDesc;
    const statusTokens = parseTokenMap(statusText || '');
    const statusDescTokens = parseTokenMap(statusDesc || '');
    const clickValues = {
        tvStatusText: parseIntToken(raw.tvStatusText, 'CLICK_COUNT'),
        tvStatusDesc: parseIntToken(raw.tvStatusDesc, 'CLICK_COUNT'),
        btnClickText: parseIntToken(raw.btnClickText, 'CLICK_COUNT'),
        btnClickDesc: parseIntToken(raw.btnClickDesc, 'CLICK_COUNT'),
        tvClickCountText: parseIntToken(raw.tvClickCountText, 'CLICK_COUNT'),
        tvClickCountDesc: parseIntToken(raw.tvClickCountDesc, 'CLICK_COUNT')
    };
    const cv = Object.keys(clickValues).map(function (k) { return clickValues[k]; });
    const clickConsistent = cv.every(function (v) { return v !== null && v === cv[0]; });
    const pressTokens = {
        tvPressStatsText: parseTokenMap(raw.tvPressStatsText || ''),
        tvPressStatsDesc: parseTokenMap(raw.tvPressStatsDesc || ''),
        viewPressPadDesc: parseTokenMap(raw.viewPressPadDesc || '')
    };
    const gestureTokens = {
        tvGestureStatsText: parseTokenMap(raw.tvGestureStatsText || ''),
        tvGestureStatsDesc: parseTokenMap(raw.tvGestureStatsDesc || ''),
        viewGesturePadDesc: parseTokenMap(raw.viewGesturePadDesc || '')
    };
    const longCountValues = [
        parseIntToken(raw.tvStatusText, 'LONG_COUNT'), parseIntToken(raw.tvStatusDesc, 'LONG_COUNT'),
        parseIntToken(raw.btnLongPressText, 'LONG_COUNT'), parseIntToken(raw.btnLongPressDesc, 'LONG_COUNT'),
        parseIntToken(raw.tvLongCountText, 'LONG_COUNT'), parseIntToken(raw.tvLongCountDesc, 'LONG_COUNT')
    ];
    const otherCounts = {
        longCountStatusText: parseIntToken(raw.tvStatusText, 'LONG_COUNT'),
        longCountStatusDesc: parseIntToken(raw.tvStatusDesc, 'LONG_COUNT'),
        pressCountStatusText: parseIntToken(raw.tvStatusText, 'PRESS_COUNT'),
        pressCountStatusDesc: parseIntToken(raw.tvStatusDesc, 'PRESS_COUNT'),
        pressCancelStatusText: parseIntToken(raw.tvStatusText, 'PRESS_CANCEL_COUNT'),
        pressCancelStatusDesc: parseIntToken(raw.tvStatusDesc, 'PRESS_CANCEL_COUNT'),
        gestureCancelStatusText: parseIntToken(raw.tvStatusText, 'GESTURE_CANCEL_COUNT'),
        gestureCancelStatusDesc: parseIntToken(raw.tvStatusDesc, 'GESTURE_CANCEL_COUNT'),
        strokesStatusText: parseIntToken(raw.tvStatusText, 'STROKES'),
        strokesStatusDesc: parseIntToken(raw.tvStatusDesc, 'STROKES'),
        multiPtrStatusText: parseIntToken(raw.tvStatusText, 'MULTIPTR'),
        multiPtrStatusDesc: parseIntToken(raw.tvStatusDesc, 'MULTIPTR'),
        pressStatsText_press: parseIntToken(raw.tvPressStatsText, 'PRESS_COUNT'),
        pressStatsText_cancel: parseIntToken(raw.tvPressStatsText, 'CANCEL_COUNT'),
        pressStatsText_lastPressMs: parseIntToken(raw.tvPressStatsText, 'LAST_PRESS_MS'),
        pressStatsDesc_press: parseIntToken(raw.tvPressStatsDesc, 'PRESS_COUNT'),
        pressStatsDesc_cancel: parseIntToken(raw.tvPressStatsDesc, 'CANCEL_COUNT'),
        pressStatsDesc_lastPressMs: parseIntToken(raw.tvPressStatsDesc, 'LAST_PRESS_MS'),
        pressPadDesc_press: parseIntToken(raw.viewPressPadDesc, 'PRESS_COUNT'),
        pressPadDesc_cancel: parseIntToken(raw.viewPressPadDesc, 'CANCEL_COUNT'),
        pressPadDesc_lastPressMs: parseIntToken(raw.viewPressPadDesc, 'LAST_PRESS_MS'),
        gestureText_strokes: parseIntToken(raw.tvGestureStatsText, 'STROKES'),
        gestureText_multiPtr: parseIntToken(raw.tvGestureStatsText, 'MULTIPTR'),
        gestureText_down: parseIntToken(raw.tvGestureStatsText, 'DOWN_COUNT'),
        gestureText_up: parseIntToken(raw.tvGestureStatsText, 'UP_COUNT'),
        gestureText_cancel: parseIntToken(raw.tvGestureStatsText, 'GESTURE_CANCEL_COUNT'),
        gestureText_lastDurationMs: parseIntToken(raw.tvGestureStatsText, 'LAST_DURATION_MS'),
        gestureText_lastSamples: parseIntToken(raw.tvGestureStatsText, 'LAST_SAMPLES'),
        gestureText_lastMaxPointers: parseIntToken(raw.tvGestureStatsText, 'LAST_MAX_POINTERS'),
        gestureDesc_strokes: parseIntToken(raw.tvGestureStatsDesc, 'STROKES'),
        gestureDesc_multiPtr: parseIntToken(raw.tvGestureStatsDesc, 'MULTIPTR'),
        gestureDesc_down: parseIntToken(raw.tvGestureStatsDesc, 'DOWN_COUNT'),
        gestureDesc_up: parseIntToken(raw.tvGestureStatsDesc, 'UP_COUNT'),
        gestureDesc_cancel: parseIntToken(raw.tvGestureStatsDesc, 'GESTURE_CANCEL_COUNT'),
        gestureDesc_lastDurationMs: parseIntToken(raw.tvGestureStatsDesc, 'LAST_DURATION_MS'),
        gestureDesc_lastSamples: parseIntToken(raw.tvGestureStatsDesc, 'LAST_SAMPLES'),
        gestureDesc_lastMaxPointers: parseIntToken(raw.tvGestureStatsDesc, 'LAST_MAX_POINTERS'),
        gesturePadDesc_strokes: parseIntToken(raw.viewGesturePadDesc, 'STROKES'),
        gesturePadDesc_multiPtr: parseIntToken(raw.viewGesturePadDesc, 'MULTIPTR'),
        gesturePadDesc_down: parseIntToken(raw.viewGesturePadDesc, 'DOWN_COUNT'),
        gesturePadDesc_up: parseIntToken(raw.viewGesturePadDesc, 'UP_COUNT'),
        gesturePadDesc_cancel: parseIntToken(raw.viewGesturePadDesc, 'GESTURE_CANCEL_COUNT'),
        gesturePadDesc_lastDurationMs: parseIntToken(raw.viewGesturePadDesc, 'LAST_DURATION_MS'),
        gesturePadDesc_lastSamples: parseIntToken(raw.viewGesturePadDesc, 'LAST_SAMPLES'),
        gesturePadDesc_lastMaxPointers: parseIntToken(raw.viewGesturePadDesc, 'LAST_MAX_POINTERS')
    };
    const allOtherCountsZero = Object.keys(otherCounts).every(function (k) { return otherCounts[k] === 0; });
    const endpointsZero = /LAST_START=0,0/.test(raw.tvGestureStatsText || '') && /LAST_END=0,0/.test(raw.tvGestureStatsText || '') &&
        /LAST_START=0,0/.test(raw.tvGestureStatsDesc || '') && /LAST_END=0,0/.test(raw.tvGestureStatsDesc || '') &&
        /LAST_START=0,0/.test(raw.viewGesturePadDesc || '') && /LAST_END=0,0/.test(raw.viewGesturePadDesc || '');
    return {
        raw: raw,
        statusTokens: statusTokens,
        statusDescTokens: statusDescTokens,
        pressTokens: pressTokens,
        gestureTokens: gestureTokens,
        clickValues: clickValues,
        clickCountConsistent: clickConsistent,
        clickCount: clickValues.tvStatusText,
        clickCountMin: cv.every(function (v) { return typeof v === 'number'; }) ? Math.min.apply(null, cv) : null,
        clickCountMax: cv.every(function (v) { return typeof v === 'number'; }) ? Math.max.apply(null, cv) : null,
        lastEventText: parseLastEvent(raw.tvStatusText),
        lastEventDesc: parseLastEvent(raw.tvStatusDesc),
        longCountValues: longCountValues,
        otherCounts: otherCounts,
        allOtherCountsZero: allOtherCountsZero,
        endpointsZero: endpointsZero,
        allOtherStatsZero: allOtherCountsZero && endpointsZero
    };
}

function buildInitialTokenChecks(t) {
    const checks = [];
    const failures = [];
    function expectContains(label, actual, token) {
        const ok = hasToken(actual, token);
        checks.push({ check: label, expectedToken: token, actual: actual === null || actual === undefined ? actual : String(actual), result: ok ? 'PASS' : 'FAIL' });
        if (!ok) failures.push({ check: label, message: 'missing token: ' + token });
    }
    const statusText = t.tvStatus.text, statusDesc = t.tvStatus.contentDescription;
    ['lastEvent=NONE', 'CLICK_COUNT=0'].forEach(function (tok, i) {
        expectContains('tvStatus.text[' + i + ']', statusText, tok);
        expectContains('tvStatus.contentDescription[' + i + ']', statusDesc, tok);
    });
    EXPECTED_ZERO_TOKENS_STATUS.forEach(function (tok, i) {
        expectContains('tvStatus.text.zero[' + i + ']', statusText, tok);
        expectContains('tvStatus.contentDescription.zero[' + i + ']', statusDesc, tok);
    });
    ['btnClick.text', 'btnClick.contentDescription', 'tvClickCount.text', 'tvClickCount.contentDescription'].forEach(function (name, i) {
        const node = i < 2 ? t.btnClick : t.tvClickCount;
        expectContains(name, i % 2 === 0 ? node.text : node.contentDescription, 'CLICK_COUNT=0');
    });
    ['btnLongPress.text', 'btnLongPress.contentDescription', 'tvLongCount.text', 'tvLongCount.contentDescription'].forEach(function (name, i) {
        const node = i < 2 ? t.btnLongPress : t.tvLongCount;
        expectContains(name, i % 2 === 0 ? node.text : node.contentDescription, 'LONG_COUNT=0');
    });
    EXPECTED_ZERO_TOKENS_PRESS.forEach(function (tok, i) {
        expectContains('tvPressStats.text[' + i + ']', t.tvPressStats.text, tok);
        expectContains('tvPressStats.contentDescription[' + i + ']', t.tvPressStats.contentDescription, tok);
        expectContains('viewPressPad.contentDescription[' + i + ']', t.viewPressPad.contentDescription, tok);
    });
    EXPECTED_ZERO_TOKENS_GESTURE.forEach(function (tok, i) {
        expectContains('tvGestureStats.text[' + i + ']', t.tvGestureStats.text, tok);
        expectContains('tvGestureStats.contentDescription[' + i + ']', t.tvGestureStats.contentDescription, tok);
        expectContains('viewGesturePad.contentDescription[' + i + ']', t.viewGesturePad.contentDescription, tok);
    });
    return { checks: checks, failures: failures, checkCount: checks.length, passCount: checks.filter(function (c) { return c.result === 'PASS'; }).length, passed: failures.length === 0 };
}

function evaluateInitialChecks(snap) {
    const t = snap.traversal.targetNodes;
    const s = snap.state;
    const btn = t.btnClick;
    const b = btn ? btn.bounds : null;
    const checks = {
        targetBoundsExact: !!b && b.left === EXPECTED_BOUNDS_360_240.left && b.top === EXPECTED_BOUNDS_360_240.top && b.right === EXPECTED_BOUNDS_360_240.right && b.bottom === EXPECTED_BOUNDS_360_240.bottom,
        point360_240InsideBtnClick: pointInBounds(b, POINT_T1_T2.x, POINT_T1_T2.y),
        btnClickUnique: snap.traversal.targetNodeCounts.btnClick === 1,
        btnClickClickable: !!btn && btn.clickable === true,
        btnClickEnabled: !!btn && btn.enabled === true,
        btnClickVisibleToUser: !!btn && btn.visibleToUser === true,
        clickCountZeroConsistent: s.clickCount === 0 && s.clickCountConsistent === true && s.clickCountMin === 0 && s.clickCountMax === 0,
        lastEventNone: s.lastEventText === 'NONE' && s.lastEventDesc === 'NONE',
        otherStatsAllZero: s.allOtherStatsZero === true,
        allTargetIdsPresent: snap.traversal.missingTargets.length === 0 && snap.traversal.duplicateTargets.length === 0
    };
    const failed = Object.keys(checks).filter(function (k) { return checks[k] !== true; });
    return { checks: checks, failed: failed, passed: failed.length === 0 };
}

function analyzePoint(snapshot, x, y) {
    const targetWin = snapshot.windows.targetWindow;
    const rootBounds = snapshot.root.bounds;
    const insideTargetWindow = pointInBounds(targetWin ? targetWin.bounds : null, x, y);
    const insideRootBounds = pointInBounds(rootBounds, x, y);
    const coveringWindows = snapshot.windows.list.filter(function (w) { return pointInBounds(w.bounds, x, y); });
    const nonTargetWindowCovers = coveringWindows.filter(function (w) { return !(w.id === targetWin.id && w.title === targetWin.title); });
    const nodes = snapshot.traversal.nodes || [];
    const coveringNodes = nodes.filter(function (n) { return pointInBounds(n.bounds, x, y) && n.visibleToUser !== false; });
    const sorted = coveringNodes.slice().sort(function (a, b) {
        const areaA = a.bounds ? a.bounds.width * a.bounds.height : Number.MAX_SAFE_INTEGER;
        const areaB = b.bounds ? b.bounds.width * b.bounds.height : Number.MAX_SAFE_INTEGER;
        if (areaA !== areaB) return areaA - areaB;
        return (b.depth || 0) - (a.depth || 0);
    });
    const deepest = sorted.length ? sorted[0] : null;
    const clickableCovering = coveringNodes.filter(function (n) { return n.clickable === true; });
    const padIds = ['viewPressPad', 'viewGesturePad'];
    const inDedicatedInputPad = padIds.some(function (id) {
        const n = snapshot.traversal.targetNodes[id];
        return !!n && pointInBounds(n.bounds, x, y);
    });
    let classification;
    if (!insideTargetWindow || !insideRootBounds || nonTargetWindowCovers.length > 0) classification = 'OUTSIDE_OR_OCCLUDED';
    else if (clickableCovering.length > 0) classification = 'CLICKABLE_NODE';
    else if (deepest) classification = 'NON_CLICKABLE_NODE';
    else classification = 'BLANK_IN_APP_WINDOW';
    return {
        x: x, y: y,
        targetWindowId: targetWin ? targetWin.id : null,
        targetWindowTitle: targetWin ? targetWin.title : null,
        targetWindowBounds: targetWin ? targetWin.bounds : null,
        targetWindowLayer: targetWin ? targetWin.layer : null,
        rootPackageName: snapshot.root.packageName,
        rootWindowId: snapshot.root.windowId,
        rootBounds: rootBounds,
        insideTargetWindow: insideTargetWindow,
        insideRootBounds: insideRootBounds,
        coveringWindows: coveringWindows,
        nonTargetWindowCovers: nonTargetWindowCovers,
        hasNonTargetWindowOverlayCoveringPoint: nonTargetWindowCovers.length > 0,
        coveringNodeCount: coveringNodes.length,
        coveringNodes: coveringNodes.map(function (n) {
            return { shortId: n.shortId, className: n.className, bounds: n.bounds, clickable: n.clickable, enabled: n.enabled, visibleToUser: n.visibleToUser, depth: n.depth };
        }),
        deepestNode: deepest ? { shortId: deepest.shortId, className: deepest.className, text: deepest.text, bounds: deepest.bounds, clickable: deepest.clickable, enabled: deepest.enabled, visibleToUser: deepest.visibleToUser, depth: deepest.depth } : null,
        clickableCoveringNodes: clickableCovering.map(function (n) { return { shortId: n.shortId, bounds: n.bounds, depth: n.depth }; }),
        anyClickableCoveringPoint: clickableCovering.length > 0,
        inDedicatedInputPad: inDedicatedInputPad,
        hitRegionClassification: classification
    };
}

function stateDiff(before, after) {
    if (!before || !after) return { changed: null, fields: [], summary: 'missing state' };
    const fields = [];
    const keys = Object.keys(after.raw);
    keys.forEach(function (k) {
        const a = before.raw[k] === undefined ? null : before.raw[k];
        const b = after.raw[k] === undefined ? null : after.raw[k];
        if (a !== b) fields.push({ field: 'raw.' + k, before: a, after: b });
    });
    ['clickCount', 'lastEventText', 'lastEventDesc', 'allOtherStatsZero', 'allOtherCountsZero', 'endpointsZero'].forEach(function (k) {
        if (before[k] !== after[k]) fields.push({ field: k, before: before[k], after: after[k] });
    });
    return { changed: fields.length > 0, fields: fields, fieldCount: fields.length, summary: fields.length === 0 ? 'identical tracked state' : (fields.length + ' field(s) changed') };
}

function callWithWatchdog(factory, timeoutMs) {
    return new Promise(function (resolve) {
        const callStartedMs = Date.now();
        const callStartedAt = new Date(callStartedMs).toISOString();
        let finished = false;
        let returned;
        try { returned = factory(); } catch (e) {
            resolve({ status: 'sync_throw', startedAt: callStartedAt, startedMs: callStartedMs, returnedAt: new Date().toISOString(), durationMs: Date.now() - callStartedMs, watchdogMs: timeoutMs, settled: false, value: null, valueType: null, error: errObj(e) });
            return;
        }
        let promise;
        try { promise = Promise.resolve(returned); } catch (e) {
            resolve({ status: 'sync_throw', startedAt: callStartedAt, startedMs: callStartedMs, returnedAt: new Date().toISOString(), durationMs: Date.now() - callStartedMs, watchdogMs: timeoutMs, settled: false, value: null, valueType: null, error: errObj(e) });
            return;
        }
        const timer = setTimeout(function () {
            if (finished) return;
            finished = true;
            resolve({ status: 'watchdog_timeout', startedAt: callStartedAt, startedMs: callStartedMs, returnedAt: new Date().toISOString(), durationMs: Date.now() - callStartedMs, watchdogMs: timeoutMs, settled: false, value: null, valueType: null, error: null });
        }, timeoutMs);
        promise.then(function (v) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            resolve({ status: 'resolved', startedAt: callStartedAt, startedMs: callStartedMs, returnedAt: new Date().toISOString(), durationMs: Date.now() - callStartedMs, watchdogMs: timeoutMs, settled: true, value: cloneJson(v), valueType: typeof v, error: null });
        }, function (e) {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            resolve({ status: 'rejected', startedAt: callStartedAt, startedMs: callStartedMs, returnedAt: new Date().toISOString(), durationMs: Date.now() - callStartedMs, watchdogMs: timeoutMs, settled: true, value: null, valueType: null, error: errObj(e) });
        });
    });
}

function classifyT1Call(call) {
    if (call.status === 'resolved') return 'API_CALL_RESOLVED';
    if (call.status === 'watchdog_timeout') return 'API_CALL_PENDING';
    return 'API_CALL_FAILED';
}

function classifyActionsCall(call, statusAfter) {
    if (call.status === 'resolved') return 'API_CALL_RESOLVED';
    if (call.status === 'watchdog_timeout') return 'ACTIONS_CALLER_TIMEOUT_BACKEND_PENDING';
    if (call.status === 'rejected' && call.error && call.error.code === 'ACTIONS_TIMEOUT_IN_FLIGHT') return 'ACTIONS_CALLER_TIMEOUT_BACKEND_PENDING';
    return 'API_CALL_FAILED';
}

function deriveActionsBackendLayer(call, statusAfter) {
    if (call.status === 'resolved' && call.value && call.value.backendCompletionStatus) {
        return { backendCompletionStatus: call.value.backendCompletionStatus, source: 'result.backendCompletionStatus' };
    }
    if (call.status === 'rejected' && call.error && call.error.details && call.error.details.backendCompletionStatus) {
        return { backendCompletionStatus: call.error.details.backendCompletionStatus, source: 'error.details.backendCompletionStatus' };
    }
    if (statusAfter && statusAfter.inFlight && statusAfter.inFlight.backendCompletionStatus) {
        return { backendCompletionStatus: statusAfter.inFlight.backendCompletionStatus, source: 'status.inFlight.backendCompletionStatus' };
    }
    if (statusAfter && statusAfter.lastAction && statusAfter.lastAction.backendCompletionStatus) {
        return { backendCompletionStatus: statusAfter.lastAction.backendCompletionStatus, source: 'status.lastAction.backendCompletionStatus' };
    }
    return { backendCompletionStatus: null, source: 'not available' };
}

function summarizeStatus(status) {
    if (!status) return null;
    return {
        backendName: status.backendName,
        backendState: status.backendState,
        idle: status.idle,
        inFlight: status.inFlight === undefined ? 'undefined' : (status.inFlight === null ? null : { actionId: status.inFlight.actionId, kind: status.inFlight.kind, callerTimedOut: status.inFlight.callerTimedOut, underlyingPending: status.inFlight.underlyingPending, underlyingSettled: status.inFlight.underlyingSettled, backendCompletionStatus: status.inFlight.backendCompletionStatus }),
        queueLength: status.queueLength,
        blockedByPending: status.blockedByPending,
        underlyingSettled: status.underlyingSettled === undefined ? 'undefined' : status.underlyingSettled,
        counters: status.counters || null,
        lastAction: status.lastAction ? {
            actionId: status.lastAction.actionId, kind: status.lastAction.kind, outcome: status.lastAction.outcome,
            backendCompletionStatus: status.lastAction.backendCompletionStatus, targetEffectStatus: status.lastAction.targetEffectStatus,
            code: status.lastAction.code, error: status.lastAction.error
        } : null
    };
}

function checkFreshIdle(status) {
    const checks = [];
    function add(name, pass, actual) { checks.push({ check: name, result: pass ? 'PASS' : 'FAIL', actual: actual === undefined ? 'undefined' : cloneJson(actual) }); }
    const s = status || {};
    const c = s.counters || {};
    add('backendName_accessibility', s.backendName === 'accessibility', s.backendName);
    add('backendState_BACKEND_IDLE', s.backendState === 'BACKEND_IDLE', s.backendState);
    add('idle_true', s.idle === true, s.idle);
    const inFlightCheck = statusHelpers.checkStatusInFlightNull(s);
    checks.push(inFlightCheck);
    add('queueLength_0', s.queueLength === 0, s.queueLength);
    add('blockedByPending_false', s.blockedByPending === false, s.blockedByPending);
    add('underlyingSettled_null', s.underlyingSettled === null, s.underlyingSettled);
    ['enqueued', 'started', 'succeeded', 'failed', 'timedOutQueued', 'timedOutInFlight', 'lateSettled', 'targetEffectConfirmed'].forEach(function (k) { add('counters_' + k + '_0', c[k] === 0, c[k]); });
    const lastCheck = statusHelpers.checkStatusLastActionNull(s);
    checks.push(lastCheck);
    const failures = checks.filter(function (x) { return x.result !== 'PASS'; });
    return { checks: checks, failures: failures, passCount: checks.length - failures.length, total: checks.length, passed: failures.length === 0 };
}

function checkStatusAfterCall(status, expected) {
    const checks = [];
    function add(name, pass, actual) { checks.push({ check: name, result: pass ? 'PASS' : 'FAIL', actual: actual === undefined ? 'undefined' : cloneJson(actual) }); }
    const s = status || {};
    const c = s.counters || {};
    add('backendState_BACKEND_IDLE', s.backendState === 'BACKEND_IDLE', s.backendState);
    add('idle_true', s.idle === true, s.idle);
    checks.push(statusHelpers.checkStatusInFlightNull(s));
    add('queueLength_0', s.queueLength === 0, s.queueLength);
    add('blockedByPending_false', s.blockedByPending === false, s.blockedByPending);
    add('underlyingSettled_null', s.underlyingSettled === null, s.underlyingSettled);
    add('enqueued_matches', c.enqueued === expected.enqueued, c.enqueued);
    add('started_matches', c.started === expected.started, c.started);
    add('succeeded_matches', c.succeeded === expected.succeeded, c.succeeded);
    add('failed_0', c.failed === 0, c.failed);
    add('timedOutQueued_0', c.timedOutQueued === 0, c.timedOutQueued);
    add('timedOutInFlight_0', c.timedOutInFlight === 0, c.timedOutInFlight);
    add('lateSettled_0', c.lateSettled === 0, c.lateSettled);
    add('targetEffectConfirmed_0', c.targetEffectConfirmed === 0, c.targetEffectConfirmed);
    add('lastAction_resolved_true', !!s.lastAction && s.lastAction.outcome === 'resolved_true', s.lastAction ? s.lastAction.outcome : null);
    add('lastAction_backendCompleted', !!s.lastAction && s.lastAction.backendCompletionStatus === 'BACKEND_COMPLETED', s.lastAction ? s.lastAction.backendCompletionStatus : null);
    add('lastAction_targetEffectUnverified', !!s.lastAction && s.lastAction.targetEffectStatus === 'TARGET_EFFECT_UNVERIFIED', s.lastAction ? s.lastAction.targetEffectStatus : null);
    const failures = checks.filter(function (x) { return x.result !== 'PASS'; });
    return { checks: checks, failures: failures, passCount: checks.length - failures.length, total: checks.length, passed: failures.length === 0 };
}

function envMeta(label) {
    let dev = null;
    let fg = null;
    let fgError = null;
    let status = null;
    let statusError = null;
    try { dev = deviceModule.readDeviceInfo(); } catch (e) { dev = { readError: errObj(e) }; }
    try {
        const inst = accessibilityModule.accessibility;
        const root = inst && inst.rootOrNull ? inst.rootOrNull() : null;
        fg = root ? { packageName: safeGet(root, 'packageName'), windowId: safeGet(root, 'windowId'), className: safeGet(root, 'className'), bounds: rectToObj(safeGet(root, 'boundsInScreen')) } : null;
    } catch (e) { fgError = errObj(e); }
    try { status = actions ? actions.getStatus() : null; } catch (e) { statusError = errObj(e); }
    return {
        label: label,
        capturedAt: new Date().toISOString(),
        deviceInfo: cloneJson(dev),
        foregroundAccessibilityProxy: fg,
        foregroundProxyError: fgError,
        actionsStatus: cloneJson(status),
        actionsStatusError: statusError,
        accessibilityEnabled: (function () { try { return accessibilityModule.accessibility.enabled; } catch (e) { return { getterError: errObj(e) }; } })()
    };
}

async function observeAndEvaluate(actionRecord, preSnapshot, mode) {
    const obs = {
        attempted: true, windowMs: OBSERVATION_WINDOW_MS, intervalMs: OBSERVATION_INTERVAL_MS,
        startedAt: null, returnedAt: actionRecord.call.returnedAt, returnedAtMs: null,
        finishedAt: null, durationMs: null, snapshots: [], stopReason: null,
        allSnapshotsOk: true, minElapsedMsAtLastSnapshot: null, snapshotCount: 0
    };
    actionRecord.observation = obs;
    const returnedAtMs = Date.parse(actionRecord.call.returnedAt);
    obs.returnedAtMs = returnedAtMs;
    obs.startedAt = new Date().toISOString();
    obs.afterCallMeta = envMeta(actionRecord.id + '_after_call');
    let idx = 0;
    while (idx < MAX_OBSERVATION_SNAPSHOTS) {
        const targetOffset = idx * OBSERVATION_INTERVAL_MS;
        const waitMs = (returnedAtMs + targetOffset) - Date.now();
        if (waitMs > 0) await sleep(waitMs);
        const readStartMs = Date.now();
        const snap = captureUiSnapshot(actionRecord.id + '_obs_' + idx, false);
        snap.observationIndex = idx;
        snap.scheduledOffsetMs = targetOffset;
        snap.actualOffsetMs = readStartMs - returnedAtMs;
        snap.elapsedMs = Date.now() - returnedAtMs;
        obs.snapshots.push(snap);
        idx += 1;
        if (!snap.ok) { obs.allSnapshotsOk = false; obs.stopReason = 'UI_TREE_READ_FAILED_OR_TARGET_CHANGED'; break; }
        if (Date.now() - returnedAtMs >= OBSERVATION_WINDOW_MS) break;
    }
    obs.finishedAt = new Date().toISOString();
    obs.durationMs = Date.now() - returnedAtMs;
    obs.snapshotCount = obs.snapshots.length;
    obs.afterObservationMeta = envMeta(actionRecord.id + '_after_observation');

    const preState = preSnapshot.state;
    const diffs = [];
    let everExpected = false;
    let everChanged = false;
    let firstExpectedOffsetMs = null;
    let firstChangedOffsetMs = null;
    let finalObservedExpected = null;
    for (let i = 0; i < obs.snapshots.length; i += 1) {
        const snap = obs.snapshots[i];
        if (!snap.ok) continue;
        const s = snap.state;
        const diff = stateDiff(preState, s);
        diffs.push({ index: i, actualOffsetMs: snap.actualOffsetMs, diff: diff });
        if (diff.changed) { everChanged = true; if (firstChangedOffsetMs === null) firstChangedOffsetMs = snap.actualOffsetMs; }
        let expected = false;
        if (mode === 'button_point') {
            const clickOk = s.clickCount === preState.clickCount + 1 && s.lastEventText === 'CLICK' && s.lastEventDesc === 'CLICK' && s.clickCountConsistent === true;
            const otherStatsStillZero = s.allOtherStatsZero === true;
            expected = clickOk && otherStatsStillZero;
            if (expected) { everExpected = true; if (firstExpectedOffsetMs === null) firstExpectedOffsetMs = snap.actualOffsetMs; }
            finalObservedExpected = expected;
        }
    }
    let targetEffectStatus;
    let effectSummary;
    if (!obs.allSnapshotsOk || obs.snapshots.filter(function (x) { return x.ok; }).length === 0) {
        targetEffectStatus = 'TARGET_EFFECT_UNVERIFIED';
        effectSummary = 'observation incomplete or UI tree reads failed';
    } else if (mode === 'button_point') {
        if (everExpected && finalObservedExpected === true) {
            targetEffectStatus = 'TARGET_EFFECT_OBSERVED';
            effectSummary = 'CLICK_COUNT increased by 1 and lastEvent=CLICK; other input stats remained zero';
        } else if (!everChanged) {
            targetEffectStatus = 'TARGET_EFFECT_NOT_OBSERVED';
            effectSummary = 'All tracked UI state fields remained identical to pre-call state across the observation window (no CLICK_COUNT increase, lastEvent unchanged)';
        } else if (everExpected) {
            targetEffectStatus = 'TARGET_EFFECT_UNVERIFIED';
            effectSummary = 'Expected click state was observed at least once but was not stable at the final snapshot';
        } else {
            targetEffectStatus = 'TARGET_EFFECT_UNVERIFIED';
            effectSummary = 'Tracked UI state changed but not in the expected CLICK_COUNT+1/lastEvent=CLICK form';
        }
    } else {
        if (everChanged) {
            targetEffectStatus = 'TARGET_EFFECT_OBSERVED';
            effectSummary = 'Tracked UI state changed relative to pre-call state; see changedFields';
        } else {
            targetEffectStatus = 'TARGET_EFFECT_NOT_OBSERVED';
            effectSummary = 'No tracked UI state change observed; expected for non-clickable hit region';
        }
    }
    obs.effectEvaluation = {
        mode: mode,
        expectedBehavior: mode === 'button_point' ? 'CLICK_COUNT increases by 1 and lastEvent=CLICK; other input stats remain zero' : 'No UI change expected for non-clickable hit region',
        preClickCount: preState.clickCount,
        preLastEvent: preState.lastEventText,
        everExpectedButtonEffect: everExpected,
        firstExpectedOffsetMs: firstExpectedOffsetMs,
        everChanged: everChanged,
        firstChangedOffsetMs: firstChangedOffsetMs,
        finalObservedExpected: finalObservedExpected,
        diffSnapshotCount: diffs.filter(function (d) { return d.diff.changed; }).length,
        diffs: diffs,
        targetEffectStatus: targetEffectStatus,
        summary: effectSummary
    };
    actionRecord.targetEffectStatus = targetEffectStatus;
    actionRecord.targetEffectSummary = effectSummary;
    return obs;
}

const accessibilityModule = require('accessibility');
const deviceModule = require(DEVICE_REL);
let actions = null;
let accessibilityClickInvocationCount = 0;
let actionsClickInvocationCount = 0;

const result = {
    test: 'phase_2b_3_8_official_vs_actions_click_comparison',
    phase: 'Phase 2B.3.8 — Official API vs Actions Click Controlled Comparison',
    baselineCommit: BASELINE_COMMIT,
    preflightOnlyProbe: PREFLIGHT_ONLY_PROBE === true,
    startedAt: startedAt,
    finishedAt: null,
    durationMs: null,
    executionStatus: 'BLOCKED_PREFLIGHT',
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
    safety: {
        authorizedClickLimit: 3,
        officialAccessibilityClickInvocationCount: 0,
        actionsClickInvocationCount: 0,
        totalRealClickInvocationCount: 0,
        retryAttempted: false,
        otherInputApisInvoked: false,
        shellInputInvoked: false,
        adbInputInvoked: false,
        screenshotTaken: false,
        mediaProjectionUsed: false,
        appSwitchedByScript: false,
        settingsModified: false,
        engineStopInvoked: false,
        productionCodeModifiedByScript: false
    },
    preflight: {
        attempted: true, passed: false, failures: [], checks: {},
        modules: {}, factory: {}, deviceInfo: null,
        accessibility: null, actionsStatusBefore: null, actionsStatusCheck: null,
        uiTree: null, initialChecks: null, initialTokenChecks: null,
        target: null, pointT3Hit: null
    },
    actionsStatusBefore: null,
    t1: null,
    t2: null,
    t3: null,
    t3PreGate: null,
    finalUiTree: null,
    finalMeta: null,
    stopConditions: [],
    errors: []
};

function addFailure(msg) { result.preflight.failures.push(msg); }
function preflightFail(msg) { addFailure(msg); result.preflight.passed = false; }

(async function main() {
    try {
        // ---- 1. Runtime, module, and factory checks ----
        result.preflight.checks.nodeVersionIs16_14_0 = (process.version === 'v16.14.0');
        if (process.version !== 'v16.14.0') preflightFail('Node version is not v16.14.0: ' + process.version);
        try {
            const actionsPath = require.resolve(ACTIONS_REL);
            const devicePath = require.resolve(DEVICE_REL);
            const actionsSha = sha256File(actionsPath);
            const deviceSha = sha256File(devicePath);
            result.preflight.modules = {
                actionsExpectedSha256: ACTIONS_SHA256_EXPECTED, actionsActualSha256: actionsSha, actionsHashMatches: actionsSha === ACTIONS_SHA256_EXPECTED, actionsPath: actionsPath,
                deviceExpectedSha256: DEVICE_SHA256_EXPECTED, deviceActualSha256: deviceSha, deviceHashMatches: deviceSha === DEVICE_SHA256_EXPECTED, devicePath: devicePath
            };
            if (actionsSha !== ACTIONS_SHA256_EXPECTED) preflightFail('platform/actions.js SHA-256 mismatch');
            if (deviceSha !== DEVICE_SHA256_EXPECTED) preflightFail('platform/device.js SHA-256 mismatch');
        } catch (e) {
            result.preflight.modules = { resolveError: errObj(e) };
            preflightFail('failed to resolve/verify platform modules: ' + errObj(e).message);
        }
        if (result.preflight.failures.length === 0) {
            try {
                const actionsModule = require(ACTIONS_REL);
                actions = actionsModule.createActions();
                result.preflight.factory = { createActionsType: typeof actionsModule.createActions, callStyle: 'createActions()', argumentCount: 0, backendInjected: false, created: true, backendName: actions.backendName, clickType: typeof actions.click };
                if (actions.backendName !== 'accessibility') preflightFail('actions.backendName is not accessibility');
                if (typeof actions.click !== 'function') preflightFail('actions.click is not a function');
            } catch (e) {
                result.preflight.factory = { created: false, error: errObj(e) };
                preflightFail('createActions() failed: ' + errObj(e).message);
            }
        }
        try {
            const info = deviceModule.readDeviceInfo();
            result.preflight.deviceInfo = cloneJson(info);
            const scr = info && info.screen ? info.screen : {};
            if (!info || info.ok !== true) preflightFail('readDeviceInfo() did not return ok=true');
            if (scr.width !== 720 || scr.height !== 1280) preflightFail('screen dimensions unexpected: ' + JSON.stringify({ width: scr.width, height: scr.height }));
            if (scr.orientation !== 'portrait') preflightFail('screen orientation unexpected: ' + JSON.stringify(scr.orientation));
            if (scr.densityDpi !== 320) preflightFail('screen densityDpi unexpected: ' + JSON.stringify(scr.densityDpi));
        } catch (e) {
            result.preflight.deviceInfo = { readError: errObj(e) };
            preflightFail('readDeviceInfo() failed: ' + errObj(e).message);
        }
        if (actions) {
            const st = actions.getStatus();
            result.actionsStatusBefore = cloneJson(st);
            result.preflight.actionsStatusBefore = cloneJson(st);
            const check = checkFreshIdle(st);
            result.preflight.actionsStatusCheck = check;
            if (!check.passed) preflightFail('Actions status is not fresh idle: ' + JSON.stringify(check.failures));
        }

        // ---- 2. Read-only UI tree + initial state + point analysis ----
        const preSnap = captureUiSnapshot('preflight', true);
        result.preflight.uiTree = preSnap;
        if (!preSnap.ok) {
            preflightFail('preflight read-only UI tree capture failed: ' + JSON.stringify(preSnap.errors));
        } else {
            const checks = evaluateInitialChecks(preSnap);
            result.preflight.initialChecks = checks;
            const tokenChecks = buildInitialTokenChecks(preSnap.traversal.targetNodes);
            result.preflight.initialTokenChecks = tokenChecks;
            const target = preSnap.traversal.targetNodes.btnClick;
            result.preflight.target = {
                targetId: 'btnClick', targetCount: preSnap.traversal.targetNodeCounts.btnClick || 0,
                missingTargets: preSnap.traversal.missingTargets, duplicateTargets: preSnap.traversal.duplicateTargets,
                bounds: target ? target.bounds : null, point: POINT_T1_T2, boundsExact: checks.targetBoundsExact,
                pointInsideBtnClick: checks.point360_240InsideBtnClick,
                clickable: target ? target.clickable : null, enabled: target ? target.enabled : null, visibleToUser: target ? target.visibleToUser : null
            };
            const hit3 = analyzePoint(preSnap, POINT_T3.x, POINT_T3.y);
            result.preflight.pointT3Hit = hit3;
            if (!checks.passed) preflightFail('initial UI state checks failed: ' + checks.failed.join(','));
            if (!tokenChecks.passed) preflightFail('initial UI token checks failed: ' + tokenChecks.failures.length);
            if (!hit3.insideTargetWindow || !hit3.insideRootBounds || hit3.hasNonTargetWindowOverlayCoveringPoint) {
                preflightFail('T3 point 497,954 is outside target/root window or covered by non-target window');
            }
        }
        result.preflight.accessibility = preSnap.accessibility;
        result.preflight.passed = result.preflight.failures.length === 0;

        if (!result.preflight.passed) {
            result.executionStatus = 'BLOCKED_PREFLIGHT';
            result.stopConditions.push('PREFLIGHT_FAILED_NO_INPUT');
            return;
        }

        if (PREFLIGHT_ONLY_PROBE) {
            result.executionStatus = 'PREFLIGHT_ONLY_PASS';
            result.preflight.passed = true;
            return;
        }

        // ---- T1: official accessibility.click(360, 240) exactly once ----
        const t1PreSnap = captureUiSnapshot('T1_pre', true);
        const t1 = {
            id: 'T1', mode: 'official_accessibility_click', requested: { x: POINT_T1_T2.x, y: POINT_T1_T2.y, argumentsPassed: 2, timeoutMsPassedToOfficialApi: false },
            targetPointInsideBtnClick: pointInBounds(t1PreSnap.ok ? t1PreSnap.traversal.targetNodes.btnClick.bounds : null, POINT_T1_T2.x, POINT_T1_T2.y),
            preSnapshot: t1PreSnap,
            actionsStatusBefore: cloneJson(actions.getStatus()),
            actionsStatusBeforeSummary: summarizeStatus(actions.getStatus()),
            beforeCallMeta: envMeta('T1_before_call'),
            call: null, callClassification: null, backendLayer: null,
            actionsStatusAfterCall: null, actionsStatusAfterCallSummary: null,
            observation: null, observationMeta: null,
            targetEffectStatus: 'TARGET_EFFECT_UNVERIFIED', targetEffectSummary: null
        };
        result.t1 = t1;
        if (!t1PreSnap.ok) {
            t1.call = { status: 'not_called_pre_gate_failed', startedAt: null, returnedAt: null, durationMs: null, value: null, valueType: null, error: null };
            t1.callClassification = 'NOT_CALLED';
            result.stopConditions.push('T1_PRE_GATE_FAILED_UI_TREE');
            result.executionStatus = 'STOPPED_BEFORE_T1';
            return;
        }
        result.safety.officialAccessibilityClickInvocationCount = 1;
        accessibilityClickInvocationCount += 1;
        t1.call = await callWithWatchdog(function () { return accessibilityModule.click(360, 240); }, T1_WATCHDOG_MS);
        t1.callClassification = classifyT1Call(t1.call);
        t1.backendLayer = { backendCompletionStatus: null, notProvidedByOfficialApi: true, source: 'Bot.js official accessibility.click(x,y) returns only the Promise boolean; no backendCompletionStatus field exists' };
        result.safety.totalRealClickInvocationCount = accessibilityClickInvocationCount + actionsClickInvocationCount;
        t1.actionsStatusAfterCall = cloneJson(actions.getStatus());
        t1.actionsStatusAfterCallSummary = summarizeStatus(t1.actionsStatusAfterCall);
        if (t1.call.status !== 'resolved') {
            if (t1.call.status === 'watchdog_timeout') result.stopConditions.push('T1_WATCHDOG_5S_PENDING_NO_RETRY_NO_T2_T3');
            else result.stopConditions.push('T1_API_CALL_FAILED_NO_RETRY_NO_T2_T3');
            t1.targetEffectStatus = 'TARGET_EFFECT_UNVERIFIED';
            t1.targetEffectSummary = 'T1 did not resolve normally; target UI observation after call was not started';
            result.executionStatus = 'STOPPED_AFTER_T1';
            return;
        }
        await observeAndEvaluate(t1, t1PreSnap, 'button_point');
        if (!t1.observation.allSnapshotsOk) {
            result.stopConditions.push('T1_OBSERVATION_UI_TREE_FAILED_NO_T2_T3');
            result.executionStatus = 'STOPPED_AFTER_T1';
            return;
        }

        // ---- T2: actions.click(360, 240, { timeoutMs: 5000 }) exactly once ----
        const t2PreSnap = captureUiSnapshot('T2_pre', true);
        const t2 = {
            id: 'T2', mode: 'actions_click_same_coordinate', requested: { x: POINT_T1_T2.x, y: POINT_T1_T2.y, timeoutMs: ACTIONS_TIMEOUT_MS },
            targetPointInsideBtnClick: pointInBounds(t2PreSnap.ok ? t2PreSnap.traversal.targetNodes.btnClick.bounds : null, POINT_T1_T2.x, POINT_T1_T2.y),
            preSnapshot: t2PreSnap,
            preStateMatchesT1FinalState: false,
            actionsStatusBefore: cloneJson(actions.getStatus()),
            actionsStatusBeforeSummary: summarizeStatus(actions.getStatus()),
            beforeCallMeta: envMeta('T2_before_call'),
            call: null, callClassification: null, backendLayer: null,
            actionsStatusAfterCall: null, actionsStatusAfterCallSummary: null,
            observation: null, observationMeta: null,
            targetEffectStatus: 'TARGET_EFFECT_UNVERIFIED', targetEffectSummary: null
        };
        result.t2 = t2;
        const lastT1Snap = t1.observation.snapshots[t1.observation.snapshots.length - 1];
        t2.preStateMatchesT1FinalState = !!(t2PreSnap.ok && lastT1Snap && lastT1Snap.ok && stateDiff(lastT1Snap.state, t2PreSnap.state).changed === false);
        if (!t2PreSnap.ok || !t2.preStateMatchesT1FinalState) {
            t2.call = { status: 'not_called_pre_gate_failed', startedAt: null, returnedAt: null, durationMs: null, value: null, valueType: null, error: null };
            t2.callClassification = 'NOT_CALLED';
            result.stopConditions.push('T2_PRE_GATE_FAILED_UI_TREE_OR_STATE_DRIFT');
            result.executionStatus = 'STOPPED_BEFORE_T2';
            return;
        }
        result.safety.actionsClickInvocationCount += 1;
        actionsClickInvocationCount += 1;
        t2.call = await callWithWatchdog(function () { return actions.click(360, 240, { timeoutMs: 5000 }); }, ACTIONS_OUTER_WATCHDOG_MS);
        t2.callClassification = classifyActionsCall(t2.call, null);
        result.safety.totalRealClickInvocationCount = accessibilityClickInvocationCount + actionsClickInvocationCount;
        t2.actionsStatusAfterCall = cloneJson(actions.getStatus());
        t2.actionsStatusAfterCallSummary = summarizeStatus(t2.actionsStatusAfterCall);
        t2.backendLayer = deriveActionsBackendLayer(t2.call, t2.actionsStatusAfterCall);
        if (t2.call.status !== 'resolved') {
            if (t2.callClassification === 'ACTIONS_CALLER_TIMEOUT_BACKEND_PENDING') result.stopConditions.push('T2_ACTIONS_CALLER_TIMEOUT_BACKEND_PENDING_NO_RETRY_NO_T3');
            else result.stopConditions.push('T2_API_CALL_FAILED_NO_RETRY_NO_T3');
            result.executionStatus = 'STOPPED_AFTER_T2';
            return;
        }
        await observeAndEvaluate(t2, t2PreSnap, 'button_point');
        const t2StatusCheck = checkStatusAfterCall(t2.actionsStatusAfterCall, { enqueued: 1, started: 1, succeeded: 1 });
        t2.statusAfterCallCheck = t2StatusCheck;
        if (!t2StatusCheck.passed || !t2.observation.allSnapshotsOk) {
            result.stopConditions.push(!t2StatusCheck.passed ? 'T2_ACTIONS_STATUS_NOT_CLEAN_IDLE_AFTER_CALL_NO_T3' : 'T2_OBSERVATION_UI_TREE_FAILED_NO_T3');
            result.executionStatus = 'STOPPED_AFTER_T2';
            return;
        }

        // ---- T3 pre-call read-only gate + hit analysis ----
        const t3PreSnap = captureUiSnapshot('T3_pre', true);
        const hit3 = t3PreSnap.ok ? analyzePoint(t3PreSnap, POINT_T3.x, POINT_T3.y) : null;
        const screenBeforeT3 = deviceModule.readDeviceInfo();
        const t3Gate = {
            attempted: true, passed: false, failures: [],
            snapshotOk: t3PreSnap.ok,
            snapshotErrors: t3PreSnap.errors,
            screenInfo: cloneJson(screenBeforeT3),
            foregroundAccessibilityProxy: t3PreSnap.ok ? { packageName: t3PreSnap.root.packageName, windowId: t3PreSnap.root.windowId, className: t3PreSnap.root.className } : null,
            targetWindow: t3PreSnap.ok ? { id: t3PreSnap.windows.targetWindow.id, title: t3PreSnap.windows.targetWindow.title, active: t3PreSnap.windows.targetWindow.active, bounds: t3PreSnap.windows.targetWindow.bounds } : null,
            hit: hit3,
            actionsStatusBefore: cloneJson(actions.getStatus()),
            actionsStatusBeforeSummary: summarizeStatus(actions.getStatus())
        };
        result.t3PreGate = t3Gate;
        function gateAdd(name, pass, actual) { t3Gate.failures.push(pass ? { check: name, result: 'PASS', actual: cloneJson(actual) } : { check: name, result: 'FAIL', actual: cloneJson(actual) }); }
        gateAdd('snapshot_ok', t3PreSnap.ok, t3PreSnap.errors);
        if (t3PreSnap.ok) {
            gateAdd('root_package_testui', t3PreSnap.root.packageName === TARGET_PACKAGE, t3PreSnap.root.packageName);
            gateAdd('target_window_unique_active', t3PreSnap.windows.targetWindowCount === 1 && t3PreSnap.windows.targetWindow.active === true, t3PreSnap.windows.targetWindow);
            gateAdd('screen_720_1280_portrait_320', screenBeforeT3.ok === true && screenBeforeT3.screen.width === 720 && screenBeforeT3.screen.height === 1280 && screenBeforeT3.screen.orientation === 'portrait' && screenBeforeT3.screen.densityDpi === 320, screenBeforeT3.screen);
            gateAdd('point_inside_target_window', hit3.insideTargetWindow === true, hit3.targetWindowBounds);
            gateAdd('point_inside_root_bounds', hit3.insideRootBounds === true, hit3.rootBounds);
            gateAdd('no_non_target_window_covering_point', hit3.hasNonTargetWindowOverlayCoveringPoint === false, hit3.coveringWindows);
            gateAdd('point_not_in_system_status_bar', hit3.y >= 48, { y: hit3.y, status_bar_bottom: 48 });
        }
        t3Gate.failedChecks = t3Gate.failures.filter(function (x) { return x.result !== 'PASS'; });
        t3Gate.passed = t3Gate.failedChecks.length === 0;
        const t3 = {
            id: 'T3', mode: 'actions_click_second_point', requested: { x: POINT_T3.x, y: POINT_T3.y, timeoutMs: ACTIONS_TIMEOUT_MS },
            preGate: t3Gate,
            hitAnalysis: hit3,
            preSnapshot: t3PreSnap,
            actionsStatusBefore: cloneJson(actions.getStatus()),
            actionsStatusBeforeSummary: summarizeStatus(actions.getStatus()),
            beforeCallMeta: envMeta('T3_before_call'),
            call: null, callClassification: null, backendLayer: null,
            actionsStatusAfterCall: null, actionsStatusAfterCallSummary: null,
            statusAfterCallCheck: null,
            observation: null, observationMeta: null,
            targetEffectStatus: 'TARGET_EFFECT_UNVERIFIED', targetEffectSummary: null
        };
        result.t3 = t3;
        if (!t3Gate.passed) {
            t3.call = { status: 'not_called_t3_gate_failed', startedAt: null, returnedAt: null, durationMs: null, value: null, valueType: null, error: null };
            t3.callClassification = 'NOT_CALLED_BLOCKED';
            t3.targetEffectStatus = 'TARGET_EFFECT_UNVERIFIED';
            t3.targetEffectSummary = 'T3 pre-call gate failed; no click executed';
            result.stopConditions.push('T3_PRE_GATE_BLOCKED_NO_CLICK');
            result.executionStatus = 'BLOCKED_AT_T3_PRE_GATE';
            return;
        }
        // T3: actions.click(497, 954, { timeoutMs: 5000 }) exactly once
        result.safety.actionsClickInvocationCount += 1;
        actionsClickInvocationCount += 1;
        t3.call = await callWithWatchdog(function () { return actions.click(497, 954, { timeoutMs: 5000 }); }, ACTIONS_OUTER_WATCHDOG_MS);
        t3.callClassification = classifyActionsCall(t3.call, null);
        result.safety.totalRealClickInvocationCount = accessibilityClickInvocationCount + actionsClickInvocationCount;
        t3.actionsStatusAfterCall = cloneJson(actions.getStatus());
        t3.actionsStatusAfterCallSummary = summarizeStatus(t3.actionsStatusAfterCall);
        t3.backendLayer = deriveActionsBackendLayer(t3.call, t3.actionsStatusAfterCall);
        if (t3.call.status !== 'resolved') {
            if (t3.callClassification === 'ACTIONS_CALLER_TIMEOUT_BACKEND_PENDING') result.stopConditions.push('T3_ACTIONS_CALLER_TIMEOUT_BACKEND_PENDING');
            else result.stopConditions.push('T3_API_CALL_FAILED');
            result.executionStatus = 'STOPPED_AFTER_T3';
            // still capture final read-only tree/status below
        } else {
            await observeAndEvaluate(t3, t3PreSnap, 'non_clickable_expected');
            const stCheck = checkStatusAfterCall(t3.actionsStatusAfterCall, { enqueued: 2, started: 2, succeeded: 2 });
            t3.statusAfterCallCheck = stCheck;
            if (!stCheck.passed) result.stopConditions.push('T3_ACTIONS_STATUS_NOT_CLEAN_IDLE_AFTER_CALL');
            if (!t3.observation.allSnapshotsOk) result.stopConditions.push('T3_OBSERVATION_UI_TREE_FAILED');
            result.executionStatus = 'ALL_THREE_AUTHORIZED_CALLS_COMPLETED';
        }
    } catch (e) {
        result.errors.push({ stage: 'main', error: errObj(e) });
        result.stopConditions.push('UNEXPECTED_SCRIPT_ERROR');
        if (!result.t1 || !result.t1.call) result.executionStatus = 'BLOCKED_PREFLIGHT';
        else result.executionStatus = 'STOPPED_AFTER_ERROR';
    } finally {
        try {
            result.finalUiTree = captureUiSnapshot('final', true);
            result.finalMeta = envMeta('final');
        } catch (e) {
            result.errors.push({ stage: 'finally', error: errObj(e) });
        }
        result.finishedAt = new Date().toISOString();
        result.durationMs = Date.now() - startedMs;
        result.safety.totalRealClickInvocationCount = accessibilityClickInvocationCount + actionsClickInvocationCount;
        result.safety.officialAccessibilityClickInvocationCount = accessibilityClickInvocationCount;
        result.safety.actionsClickInvocationCount = actionsClickInvocationCount;
        const outFile = PREFLIGHT_ONLY_PROBE ? PROBE_RESULT_FILE : RESULT_FILE;
        try {
            fs.writeFileSync(outFile, JSON.stringify(cloneJson(result), null, 2) + '\n', 'utf8');
            console.log('[2B.3.8] executionStatus=' + result.executionStatus +
                ' preflight=' + (result.preflight.passed ? 'PASS' : 'BLOCKED') +
                ' officialCalls=' + accessibilityClickInvocationCount +
                ' actionsCalls=' + actionsClickInvocationCount +
                ' totalRealClicks=' + result.safety.totalRealClickInvocationCount +
                ' t1=' + (result.t1 ? result.t1.targetEffectStatus : 'NOT_RUN') +
                ' t2=' + (result.t2 ? result.t2.targetEffectStatus : 'NOT_RUN') +
                ' t3=' + (result.t3 ? result.t3.targetEffectStatus : 'NOT_RUN') +
                ' stop=' + JSON.stringify(result.stopConditions));
            console.log('[2B.3.8] result written: ' + outFile);
        } catch (writeErr) {
            console.log('[2B.3.8] failed to write result: ' + errObj(writeErr).message);
        }
    }
})();
