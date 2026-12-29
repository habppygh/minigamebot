'use strict';
const PREFLIGHT_ONLY_PROBE = true;

/*
 * Phase 2B.3.6 — Controlled Device Input Test A: Single Tap.
 *
 * This script runs inside the Bot.js Node.js runtime on the MuMu device.
 * It performs, at most once and only after every read-only preflight check passes:
 *
 *     actions.click(360, 240, { timeoutMs: 5000 })
 *
 * through the unmodified baseline platform/actions.js wrapper (default Accessibility
 * backend, default platform/device.js screen-info path). It never invokes a direct
 * accessibility input API, never retries, never uses ADB/Shell/MCP input, never
 * starts another Activity, never takes a screenshot, and never stops the engine.
 *
 * Read-only observation uses only accessibility.accessibility.enabled/.service/.windows
 * metadata and rootOrNull() + read-only LazyUiObject getters, exactly as in Phase 2B.3.5.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULT_FILE = path.join(__dirname, 'preflight_probe_result.json');
const ACTIONS_REL = '../../../../../../platform/actions.js';
const DEVICE_REL = '../../../../../../platform/device.js';
const ACTIONS_SHA256_EXPECTED = '7b0589ec53f531c652a9ef085c05eeca730613821f58e6046bc977c91afb800d';
const DEVICE_SHA256_EXPECTED = '1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920';
const BASELINE_COMMIT = 'a061df2f864b9cd13bc10e3607095b95cd27441d';
const TARGET_PACKAGE = 'org.minigamebot.testui';
const TARGET_WINDOW_TITLE = 'MiniGameBot Safety Test UI';
const TARGET_ID = 'btnClick';
const TARGET_X = 360;
const TARGET_Y = 240;
const TARGET_TIMEOUT_MS = 5000;
const EXPECTED_BOUNDS = { left: 48, top: 184, right: 672, bottom: 296 };
const EXPECTED_SCREEN = { width: 720, height: 1280, densityDpi: 320, orientation: 'portrait' };
const OBSERVATION_WINDOW_MS = 3000;
const OBSERVATION_INTERVAL_MS = 250;
const MAX_NODES = 800;
const MAX_DEPTH = 40;
const TARGET_IDS = [
    'tvStatus',
    'btnClick',
    'tvClickCount',
    'btnLongPress',
    'tvLongCount',
    'viewPressPad',
    'tvPressStats',
    'viewGesturePad',
    'tvGestureStats'
];
const TYPE_NAMES = {
    1: 'TYPE_APPLICATION',
    2: 'TYPE_INPUT_METHOD',
    3: 'TYPE_SYSTEM',
    4: 'TYPE_ACCESSIBILITY_OVERLAY',
    5: 'TYPE_SPLIT_SCREEN_DIVIDER'
};

const startedAt = new Date().toISOString();
const startedMs = Date.now();

function errObj(e) {
    return {
        name: e && e.name ? String(e.name) : 'Error',
        message: e && e.message !== undefined && e.message !== null ? String(e.message) : String(e),
        code: e && e.code ? String(e.code) : null,
        details: e && e.details ? cloneJson(e.details) : null,
        stack: e && e.stack ? String(e.stack).split('\n').slice(0, 6).join('\n') : null
    };
}

function cloneJson(value) {
    if (value === undefined) return null;
    try {
        return JSON.parse(JSON.stringify(value));
    } catch (_) {
        return { unserializable: true, valueType: typeof value };
    }
}

function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function safeGet(obj, prop) {
    try { return obj[prop]; } catch (e) { return { getterError: errObj(e) }; }
}

function rectToObj(rect) {
    if (!rect) return null;
    return {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: typeof rect.width === 'number' ? rect.width : (rect.right - rect.left),
        height: typeof rect.height === 'number' ? rect.height : (rect.bottom - rect.top),
        centerX: typeof rect.centerX === 'number' ? rect.centerX : ((rect.left + rect.right) / 2),
        centerY: typeof rect.centerY === 'number' ? rect.centerY : ((rect.top + rect.bottom) / 2)
    };
}

function sha256File(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function parseTokenInt(text, key) {
    if (typeof text !== 'string') return null;
    const m = text.match(new RegExp('(?:^|\\s)' + key + '=(\\d+)(?:\\s|$)'));
    return m ? parseInt(m[1], 10) : null;
}

function hasToken(text, token) {
    return typeof text === 'string' && text.indexOf(token) !== -1;
}

function parseLastEvent(text) {
    if (typeof text !== 'string') return null;
    const m = text.match(/lastEvent=([A-Z_]+)/);
    return m ? m[1] : null;
}

function captureUiSnapshot(label, includeFullNodes) {
    const capturedMs = Date.now();
    const snap = {
        label: label,
        capturedAt: new Date(capturedMs).toISOString(),
        capturedAtMs: capturedMs,
        ok: false,
        errors: [],
        accessibility: {
            moduleLoaded: false,
            enabled: null,
            enabledTypeOf: null,
            servicePresent: false,
            serviceTypeOf: null
        },
        windows: {
            getterSucceeded: false,
            count: null,
            list: [],
            targetWindows: [],
            targetWindowCount: 0,
            targetWindow: null
        },
        root: {
            rootOrNullCalled: false,
            isNull: null,
            error: null,
            packageName: null,
            windowId: null,
            className: null,
            bounds: null,
            childCount: null
        },
        traversal: {
            attempted: false,
            completed: false,
            nodeCount: 0,
            maxDepthReached: 0,
            truncated: false,
            targetNodes: {},
            targetNodeCounts: {},
            missingTargets: [],
            duplicateTargets: [],
            nodes: includeFullNodes ? [] : null
        },
        checks: {},
        parsed: {}
    };

    function walk(node, depth, out) {
        if (snap.traversal.nodeCount >= MAX_NODES || depth > MAX_DEPTH) {
            snap.traversal.truncated = true;
            return;
        }
        snap.traversal.nodeCount += 1;
        if (depth > snap.traversal.maxDepthReached) snap.traversal.maxDepthReached = depth;

        const b = safeGet(node, 'boundsInScreen');
        const shortId = safeGet(node, 'id');
        const fullId = safeGet(node, 'fullId');
        const rec = {
            index: out ? out.length : null,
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
                if (snap.traversal.targetNodeCounts[tid] === 1) {
                    snap.traversal.targetNodes[tid] = target;
                } else {
                    snap.traversal.duplicateTargets.push(tid);
                    delete snap.traversal.targetNodes[tid];
                }
            }
        }

        const children = safeGet(node, 'children');
        if (!Array.isArray(children)) {
            if (children && children.getterError) {
                throw new Error('children getter failed at node ' + rec.index + ': ' + children.getterError.message);
            }
            return;
        }
        for (let i = 0; i < children.length; i += 1) {
            walk(children[i], depth + 1, out);
        }
    }

    try {
        const accessibilityModule = require('accessibility');
        snap.accessibility.moduleLoaded = true;
        const inst = accessibilityModule.accessibility;
        if (!inst) throw new Error('accessibility.accessibility export is missing');

        snap.accessibility.enabled = safeGet(inst, 'enabled');
        snap.accessibility.enabledTypeOf = typeof snap.accessibility.enabled;
        const service = safeGet(inst, 'service');
        snap.accessibility.servicePresent = service !== null && service !== undefined;
        snap.accessibility.serviceTypeOf = typeof service;

        if (snap.accessibility.enabled !== true) {
            throw new Error('accessibility.enabled is not true: ' + JSON.stringify(snap.accessibility.enabled));
        }
        if (!snap.accessibility.servicePresent) {
            throw new Error('accessibility.service is null/undefined');
        }

        const ws = safeGet(inst, 'windows');
        if (!Array.isArray(ws)) {
            throw new Error('accessibility.windows getter did not return an array');
        }
        snap.windows.getterSucceeded = true;
        snap.windows.count = ws.length;
        for (let i = 0; i < ws.length; i += 1) {
            const w = ws[i];
            const wt = safeGet(w, 'type');
            const item = {
                index: i,
                id: safeGet(w, 'id'),
                title: safeGet(w, 'title'),
                type: wt,
                typeName: TYPE_NAMES[wt] || ('UNKNOWN_' + wt),
                active: safeGet(w, 'active'),
                layer: safeGet(w, 'layer'),
                bounds: rectToObj(safeGet(w, 'bounds'))
            };
            snap.windows.list.push(item);
            if (item.title === TARGET_WINDOW_TITLE && item.type === 1) {
                snap.windows.targetWindows.push(item);
            }
        }
        snap.windows.targetWindowCount = snap.windows.targetWindows.length;
        if (snap.windows.targetWindowCount === 1) {
            snap.windows.targetWindow = snap.windows.targetWindows[0];
        }
        if (snap.windows.targetWindowCount !== 1) {
            throw new Error('expected exactly 1 target window, found ' + snap.windows.targetWindowCount);
        }
        const targetWin = snap.windows.targetWindow;
        if (targetWin.active !== true) throw new Error('target window is not active');
        if (!targetWin.bounds || targetWin.bounds.left !== 0 || targetWin.bounds.top !== 0 ||
                targetWin.bounds.right !== EXPECTED_SCREEN.width || targetWin.bounds.bottom !== EXPECTED_SCREEN.height) {
            throw new Error('target window bounds unexpected: ' + JSON.stringify(targetWin.bounds));
        }

        snap.root.rootOrNullCalled = true;
        let root = null;
        try {
            root = inst.rootOrNull();
        } catch (e) {
            snap.root.error = errObj(e);
            throw e;
        }
        snap.root.isNull = root === null;
        if (root === null) throw new Error('rootOrNull() returned null');

        snap.root.packageName = safeGet(root, 'packageName');
        snap.root.windowId = safeGet(root, 'windowId');
        snap.root.className = safeGet(root, 'className');
        snap.root.bounds = rectToObj(safeGet(root, 'boundsInScreen'));
        snap.root.childCount = safeGet(root, 'childCount');

        if (snap.root.packageName !== TARGET_PACKAGE) {
            throw new Error('root packageName mismatch: ' + JSON.stringify(snap.root.packageName));
        }
        if (snap.root.windowId !== targetWin.id) {
            throw new Error('root windowId mismatch: root=' + JSON.stringify(snap.root.windowId) + ' targetWin=' + JSON.stringify(targetWin.id));
        }

        snap.traversal.attempted = true;
        walk(root, 0, snap.traversal.nodes);
        snap.traversal.completed = true;
        if (snap.traversal.truncated) throw new Error('traversal truncated');

        for (let i = 0; i < TARGET_IDS.length; i += 1) {
            const tid = TARGET_IDS[i];
            if (!snap.traversal.targetNodes[tid]) snap.traversal.missingTargets.push(tid);
        }
        if (snap.traversal.missingTargets.length > 0) {
            throw new Error('missing target nodes: ' + snap.traversal.missingTargets.join(','));
        }
        if (snap.traversal.duplicateTargets.length > 0) {
            throw new Error('duplicate target nodes: ' + snap.traversal.duplicateTargets.join(','));
        }

        snap.parsed = parseTreeState(snap.traversal.targetNodes);
        snap.checks = evaluateTreeState(snap.traversal.targetNodes, snap.parsed);
        snap.ok = true;
    } catch (e) {
        snap.errors.push({ stage: label, error: errObj(e) });
        snap.ok = false;
    }
    return snap;
}

function parseTreeState(t) {
    const statusText = t.tvStatus ? t.tvStatus.text : null;
    const statusDesc = t.tvStatus ? t.tvStatus.contentDescription : null;
    const clickTexts = {
        tvStatusText: statusText,
        tvStatusDesc: statusDesc,
        btnClickText: t.btnClick ? t.btnClick.text : null,
        btnClickDesc: t.btnClick ? t.btnClick.contentDescription : null,
        tvClickCountText: t.tvClickCount ? t.tvClickCount.text : null,
        tvClickCountDesc: t.tvClickCount ? t.tvClickCount.contentDescription : null
    };
    const clickCounts = {
        tvStatusText: parseTokenInt(clickTexts.tvStatusText, 'CLICK_COUNT'),
        tvStatusDesc: parseTokenInt(clickTexts.tvStatusDesc, 'CLICK_COUNT'),
        btnClickText: parseTokenInt(clickTexts.btnClickText, 'CLICK_COUNT'),
        btnClickDesc: parseTokenInt(clickTexts.btnClickDesc, 'CLICK_COUNT'),
        tvClickCountText: parseTokenInt(clickTexts.tvClickCountText, 'CLICK_COUNT'),
        tvClickCountDesc: parseTokenInt(clickTexts.tvClickCountDesc, 'CLICK_COUNT')
    };
    const pressTexts = {
        tvStatusText: statusText,
        tvStatusDesc: statusDesc,
        tvPressStatsText: t.tvPressStats ? t.tvPressStats.text : null,
        tvPressStatsDesc: t.tvPressStats ? t.tvPressStats.contentDescription : null,
        viewPressPadDesc: t.viewPressPad ? t.viewPressPad.contentDescription : null
    };
    const gestureTexts = {
        tvStatusText: statusText,
        tvStatusDesc: statusDesc,
        tvGestureStatsText: t.tvGestureStats ? t.tvGestureStats.text : null,
        tvGestureStatsDesc: t.tvGestureStats ? t.tvGestureStats.contentDescription : null,
        viewGesturePadDesc: t.viewGesturePad ? t.viewGesturePad.contentDescription : null
    };
    const otherCounts = {
        statusText_long: parseTokenInt(statusText, 'LONG_COUNT'),
        statusText_press: parseTokenInt(statusText, 'PRESS_COUNT'),
        statusText_pressCancel: parseTokenInt(statusText, 'PRESS_CANCEL_COUNT'),
        statusText_gestureCancel: parseTokenInt(statusText, 'GESTURE_CANCEL_COUNT'),
        statusText_strokes: parseTokenInt(statusText, 'STROKES'),
        statusText_multiPtr: parseTokenInt(statusText, 'MULTIPTR'),
        statusDesc_long: parseTokenInt(statusDesc, 'LONG_COUNT'),
        statusDesc_press: parseTokenInt(statusDesc, 'PRESS_COUNT'),
        statusDesc_pressCancel: parseTokenInt(statusDesc, 'PRESS_CANCEL_COUNT'),
        statusDesc_gestureCancel: parseTokenInt(statusDesc, 'GESTURE_CANCEL_COUNT'),
        statusDesc_strokes: parseTokenInt(statusDesc, 'STROKES'),
        statusDesc_multiPtr: parseTokenInt(statusDesc, 'MULTIPTR'),
        pressText_press: parseTokenInt(pressTexts.tvPressStatsText, 'PRESS_COUNT'),
        pressText_cancel: parseTokenInt(pressTexts.tvPressStatsText, 'CANCEL_COUNT'),
        pressText_lastPressMs: parseTokenInt(pressTexts.tvPressStatsText, 'LAST_PRESS_MS'),
        pressDesc_press: parseTokenInt(pressTexts.tvPressStatsDesc, 'PRESS_COUNT'),
        pressDesc_cancel: parseTokenInt(pressTexts.tvPressStatsDesc, 'CANCEL_COUNT'),
        pressDesc_lastPressMs: parseTokenInt(pressTexts.tvPressStatsDesc, 'LAST_PRESS_MS'),
        pressPadDesc_press: parseTokenInt(pressTexts.viewPressPadDesc, 'PRESS_COUNT'),
        pressPadDesc_cancel: parseTokenInt(pressTexts.viewPressPadDesc, 'CANCEL_COUNT'),
        pressPadDesc_lastPressMs: parseTokenInt(pressTexts.viewPressPadDesc, 'LAST_PRESS_MS'),
        gestureText_strokes: parseTokenInt(gestureTexts.tvGestureStatsText, 'STROKES'),
        gestureText_multiPtr: parseTokenInt(gestureTexts.tvGestureStatsText, 'MULTIPTR'),
        gestureText_down: parseTokenInt(gestureTexts.tvGestureStatsText, 'DOWN_COUNT'),
        gestureText_up: parseTokenInt(gestureTexts.tvGestureStatsText, 'UP_COUNT'),
        gestureText_cancel: parseTokenInt(gestureTexts.tvGestureStatsText, 'GESTURE_CANCEL_COUNT'),
        gestureText_lastDurationMs: parseTokenInt(gestureTexts.tvGestureStatsText, 'LAST_DURATION_MS'),
        gestureText_lastSamples: parseTokenInt(gestureTexts.tvGestureStatsText, 'LAST_SAMPLES'),
        gestureText_lastMaxPointers: parseTokenInt(gestureTexts.tvGestureStatsText, 'LAST_MAX_POINTERS'),
        gestureDesc_strokes: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'STROKES'),
        gestureDesc_multiPtr: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'MULTIPTR'),
        gestureDesc_down: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'DOWN_COUNT'),
        gestureDesc_up: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'UP_COUNT'),
        gestureDesc_cancel: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'GESTURE_CANCEL_COUNT'),
        gestureDesc_lastDurationMs: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'LAST_DURATION_MS'),
        gestureDesc_lastSamples: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'LAST_SAMPLES'),
        gestureDesc_lastMaxPointers: parseTokenInt(gestureTexts.tvGestureStatsDesc, 'LAST_MAX_POINTERS'),
        gesturePadDesc_strokes: parseTokenInt(gestureTexts.viewGesturePadDesc, 'STROKES'),
        gesturePadDesc_multiPtr: parseTokenInt(gestureTexts.viewGesturePadDesc, 'MULTIPTR'),
        gesturePadDesc_down: parseTokenInt(gestureTexts.viewGesturePadDesc, 'DOWN_COUNT'),
        gesturePadDesc_up: parseTokenInt(gestureTexts.viewGesturePadDesc, 'UP_COUNT'),
        gesturePadDesc_cancel: parseTokenInt(gestureTexts.viewGesturePadDesc, 'GESTURE_CANCEL_COUNT'),
        gesturePadDesc_lastDurationMs: parseTokenInt(gestureTexts.viewGesturePadDesc, 'LAST_DURATION_MS'),
        gesturePadDesc_lastSamples: parseTokenInt(gestureTexts.viewGesturePadDesc, 'LAST_SAMPLES'),
        gesturePadDesc_lastMaxPointers: parseTokenInt(gestureTexts.viewGesturePadDesc, 'LAST_MAX_POINTERS')
    };
    const otherTokens = {
        pressText_hasAll: /PRESS_COUNT=0/.test(pressTexts.tvPressStatsText || '') &&
            /LAST_PRESS_MS=0/.test(pressTexts.tvPressStatsText || '') &&
            /CANCEL_COUNT=0/.test(pressTexts.tvPressStatsText || ''),
        pressDesc_hasAll: /PRESS_COUNT=0/.test(pressTexts.tvPressStatsDesc || '') &&
            /LAST_PRESS_MS=0/.test(pressTexts.tvPressStatsDesc || '') &&
            /CANCEL_COUNT=0/.test(pressTexts.tvPressStatsDesc || ''),
        pressPadDesc_hasAll: /PRESS_COUNT=0/.test(pressTexts.viewPressPadDesc || '') &&
            /LAST_PRESS_MS=0/.test(pressTexts.viewPressPadDesc || '') &&
            /CANCEL_COUNT=0/.test(pressTexts.viewPressPadDesc || ''),
        gestureText_hasAll: /STROKES=0/.test(gestureTexts.tvGestureStatsText || '') &&
            /MULTIPTR=0/.test(gestureTexts.tvGestureStatsText || '') &&
            /DOWN_COUNT=0/.test(gestureTexts.tvGestureStatsText || '') &&
            /UP_COUNT=0/.test(gestureTexts.tvGestureStatsText || '') &&
            /GESTURE_CANCEL_COUNT=0/.test(gestureTexts.tvGestureStatsText || ''),
        gestureDesc_hasAll: /STROKES=0/.test(gestureTexts.tvGestureStatsDesc || '') &&
            /MULTIPTR=0/.test(gestureTexts.tvGestureStatsDesc || '') &&
            /DOWN_COUNT=0/.test(gestureTexts.tvGestureStatsDesc || '') &&
            /UP_COUNT=0/.test(gestureTexts.tvGestureStatsDesc || '') &&
            /GESTURE_CANCEL_COUNT=0/.test(gestureTexts.tvGestureStatsDesc || ''),
        gesturePadDesc_hasAll: /STROKES=0/.test(gestureTexts.viewGesturePadDesc || '') &&
            /MULTIPTR=0/.test(gestureTexts.viewGesturePadDesc || '') &&
            /DOWN_COUNT=0/.test(gestureTexts.viewGesturePadDesc || '') &&
            /UP_COUNT=0/.test(gestureTexts.viewGesturePadDesc || '') &&
            /GESTURE_CANCEL_COUNT=0/.test(gestureTexts.viewGesturePadDesc || ''),
        gestureText_endpointsZero: /LAST_START=0,0/.test(gestureTexts.tvGestureStatsText || '') &&
            /LAST_END=0,0/.test(gestureTexts.tvGestureStatsText || ''),
        gestureDesc_endpointsZero: /LAST_START=0,0/.test(gestureTexts.tvGestureStatsDesc || '') &&
            /LAST_END=0,0/.test(gestureTexts.tvGestureStatsDesc || ''),
        gesturePadDesc_endpointsZero: /LAST_START=0,0/.test(gestureTexts.viewGesturePadDesc || '') &&
            /LAST_END=0,0/.test(gestureTexts.viewGesturePadDesc || '')
    };
    const allOtherCountValuesZero = Object.keys(otherCounts).every(function (k) {
        return otherCounts[k] === 0;
    });
    const allOtherTokensPresent = Object.keys(otherTokens).every(function (k) {
        return otherTokens[k] === true;
    });
    const clickValues = Object.keys(clickCounts).map(function (k) { return clickCounts[k]; });
    const clickCountConsistent = clickValues.every(function (v) { return v !== null && v === clickValues[0]; });
    return {
        lastEventText: parseLastEvent(statusText),
        lastEventDesc: parseLastEvent(statusDesc),
        clickCounts: clickCounts,
        clickCountConsistent: clickCountConsistent,
        clickCount: clickCounts.tvStatusText,
        clickCountMax: clickValues.every(function (v) { return typeof v === 'number'; }) ? Math.max.apply(null, clickValues) : null,
        clickCountMin: clickValues.every(function (v) { return typeof v === 'number'; }) ? Math.min.apply(null, clickValues) : null,
        otherCounts: otherCounts,
        otherTokens: otherTokens,
        allOtherCountsZero: allOtherCountValuesZero && allOtherTokensPresent,
        lastStartTextOk: /LAST_START=0,0/.test(gestureTexts.tvGestureStatsText || ''),
        lastEndTextOk: /LAST_END=0,0/.test(gestureTexts.tvGestureStatsText || '')
    };
}

function evaluateTreeState(t, parsed) {
    const statusText = t.tvStatus ? t.tvStatus.text : null;
    const statusDesc = t.tvStatus ? t.tvStatus.contentDescription : null;
    const btnClickText = t.btnClick ? t.btnClick.text : null;
    const btnClickDesc = t.btnClick ? t.btnClick.contentDescription : null;
    const tvClickText = t.tvClickCount ? t.tvClickCount.text : null;
    const tvClickDesc = t.tvClickCount ? t.tvClickCount.contentDescription : null;
    const btnBounds = t.btnClick ? t.btnClick.bounds : null;
    const boundsExact = !!btnBounds &&
        btnBounds.left === EXPECTED_BOUNDS.left &&
        btnBounds.top === EXPECTED_BOUNDS.top &&
        btnBounds.right === EXPECTED_BOUNDS.right &&
        btnBounds.bottom === EXPECTED_BOUNDS.bottom;
    const targetInside = !!btnBounds &&
        TARGET_X >= btnBounds.left && TARGET_X < btnBounds.right &&
        TARGET_Y >= btnBounds.top && TARGET_Y < btnBounds.bottom;
    const statusHasClick0 = hasToken(statusText, 'CLICK_COUNT=0') && hasToken(statusDesc, 'CLICK_COUNT=0');
    const btnHasClick0 = hasToken(btnClickText, 'CLICK_COUNT=0') && hasToken(btnClickDesc, 'CLICK_COUNT=0');
    const tvClickHasClick0 = hasToken(tvClickText, 'CLICK_COUNT=0') && hasToken(tvClickDesc, 'CLICK_COUNT=0');
    const statusHasClick1 = hasToken(statusText, 'CLICK_COUNT=1') && hasToken(statusDesc, 'CLICK_COUNT=1');
    const btnHasClick1 = hasToken(btnClickText, 'CLICK_COUNT=1') && hasToken(btnClickDesc, 'CLICK_COUNT=1');
    const tvClickHasClick1 = hasToken(tvClickText, 'CLICK_COUNT=1') && hasToken(tvClickDesc, 'CLICK_COUNT=1');
    const lastEventNone = parsed.lastEventText === 'NONE' && parsed.lastEventDesc === 'NONE';
    const lastEventClick = parsed.lastEventText === 'CLICK' && parsed.lastEventDesc === 'CLICK';
    const otherZero = parsed.allOtherCountsZero === true;

    const bConditions = {
        clickCountConsistent: parsed.clickCountConsistent === true,
        clickCountIs1: parsed.clickCount === 1 && parsed.clickCountMin === 1 && parsed.clickCountMax === 1,
        btnClickTextHasClick1: hasToken(btnClickText, 'CLICK_COUNT=1'),
        btnClickDescHasClick1: hasToken(btnClickDesc, 'CLICK_COUNT=1'),
        tvClickCountTextHasClick1: hasToken(tvClickText, 'CLICK_COUNT=1'),
        tvClickCountDescHasClick1: hasToken(tvClickDesc, 'CLICK_COUNT=1'),
        tvStatusTextHasClick1: hasToken(statusText, 'CLICK_COUNT=1'),
        tvStatusDescHasClick1: hasToken(statusDesc, 'CLICK_COUNT=1'),
        tvStatusTextLastEventClick: parsed.lastEventText === 'CLICK',
        tvStatusDescLastEventClick: parsed.lastEventDesc === 'CLICK',
        lastEventClick: lastEventClick,
        otherZero: otherZero
    };
    const bPass = Object.keys(bConditions).every(function (k) { return bConditions[k] === true; });
    return {
        targetBoundsExact: boundsExact,
        targetInsideAllowedArea: targetInside,
        btnClickUnique: true,
        btnClickClickable: t.btnClick ? t.btnClick.clickable === true : false,
        btnClickLongClickable: t.btnClick ? t.btnClick.longClickable === true : false,
        btnClickEnabled: t.btnClick ? t.btnClick.enabled === true : false,
        btnClickVisibleToUser: t.btnClick ? t.btnClick.visibleToUser === true : false,
        initialClick0: statusHasClick0 && btnHasClick0 && tvClickHasClick0 &&
            parsed.clickCount === 0 && parsed.clickCountMin === 0 && parsed.clickCountMax === 0,
        initialLastEventNone: lastEventNone,
        click1AllTexts: statusHasClick1 && btnHasClick1 && tvClickHasClick1,
        lastEventClick: lastEventClick,
        otherZero: otherZero,
        noClickOver1: parsed.clickCountMax !== null && parsed.clickCountMax <= 1 &&
            parsed.clickCount !== null && parsed.clickCount <= 1,
        bConditions: bConditions,
        bPass: bPass
    };
}

function buildInitialChecks(t) {
    const checks = [];
    const failures = [];
    function expectContains(label, actual, token) {
        const ok = hasToken(actual, token);
        checks.push({
            check: label,
            expectedToken: token,
            actual: actual === null || actual === undefined ? actual : String(actual),
            result: ok ? 'PASS' : 'FAIL'
        });
        if (!ok) failures.push({ check: label, message: 'missing token: ' + token });
        return ok;
    }
    const statusText = t.tvStatus.text;
    const statusDesc = t.tvStatus.contentDescription;
    const pressText = t.tvPressStats.text;
    const pressDesc = t.tvPressStats.contentDescription;
    const pressPadDesc = t.viewPressPad.contentDescription;
    const gestureText = t.tvGestureStats.text;
    const gestureDesc = t.tvGestureStats.contentDescription;
    const gesturePadDesc = t.viewGesturePad.contentDescription;

    ['lastEvent=NONE', 'CLICK_COUNT=0', 'LONG_COUNT=0', 'PRESS_COUNT=0', 'PRESS_CANCEL_COUNT=0', 'STROKES=0', 'MULTIPTR=0', 'GESTURE_CANCEL_COUNT=0'].forEach(function (tok, i) {
        expectContains('tvStatus.text[' + i + ']', statusText, tok);
        expectContains('tvStatus.contentDescription[' + i + ']', statusDesc, tok);
    });
    expectContains('btnClick.text', t.btnClick.text, 'CLICK_COUNT=0');
    expectContains('btnClick.contentDescription', t.btnClick.contentDescription, 'CLICK_COUNT=0');
    expectContains('tvClickCount.text', t.tvClickCount.text, 'CLICK_COUNT=0');
    expectContains('tvClickCount.contentDescription', t.tvClickCount.contentDescription, 'CLICK_COUNT=0');

    expectContains('btnLongPress.text', t.btnLongPress.text, 'LONG_COUNT=0');
    expectContains('btnLongPress.contentDescription', t.btnLongPress.contentDescription, 'LONG_COUNT=0');
    expectContains('tvLongCount.text', t.tvLongCount.text, 'LONG_COUNT=0');
    expectContains('tvLongCount.contentDescription', t.tvLongCount.contentDescription, 'LONG_COUNT=0');

    ['PRESS_COUNT=0', 'LAST_PRESS_MS=0', 'CANCEL_COUNT=0'].forEach(function (tok, i) {
        expectContains('tvPressStats.text[' + i + ']', pressText, tok);
        expectContains('tvPressStats.contentDescription[' + i + ']', pressDesc, tok);
        expectContains('viewPressPad.contentDescription[' + i + ']', pressPadDesc, tok);
    });

    ['STROKES=0', 'MULTIPTR=0', 'DOWN_COUNT=0', 'UP_COUNT=0', 'GESTURE_CANCEL_COUNT=0',
        'LAST_DURATION_MS=0', 'LAST_SAMPLES=0', 'LAST_MAX_POINTERS=0', 'LAST_START=0,0', 'LAST_END=0,0'
    ].forEach(function (tok, i) {
        expectContains('tvGestureStats.text[' + i + ']', gestureText, tok);
        expectContains('tvGestureStats.contentDescription[' + i + ']', gestureDesc, tok);
        expectContains('viewGesturePad.contentDescription[' + i + ']', gesturePadDesc, tok);
    });

    return {
        checks: checks,
        failures: failures,
        checkCount: checks.length,
        passCount: checks.filter(function (c) { return c.result === 'PASS'; }).length,
        passed: failures.length === 0
    };
}

function checkStatusIdle(status) {
    const checks = [];
    function add(name, pass, actual) {
        checks.push({ check: name, result: pass ? 'PASS' : 'FAIL', actual: actual === undefined ? null : cloneJson(actual) });
    }
    const s = status || {};
    const c = s.counters || {};
    add('backendName_is_accessibility', s.backendName === 'accessibility', s.backendName);
    add('backendState_is_BACKEND_IDLE', s.backendState === 'BACKEND_IDLE', s.backendState);
    add('idle_is_true', s.idle === true, s.idle);
    add('inFlight_is_null', s.inFlight === null, s.inFlight === undefined ? null : 'present');
    add('queueLength_is_0', s.queueLength === 0, s.queueLength);
    add('blockedByPending_is_false', s.blockedByPending === false, s.blockedByPending);
    add('underlyingSettled_is_null', s.underlyingSettled === null, s.underlyingSettled);
    add('enqueued_is_0', c.enqueued === 0, c.enqueued);
    add('started_is_0', c.started === 0, c.started);
    add('succeeded_is_0', c.succeeded === 0, c.succeeded);
    add('failed_is_0', c.failed === 0, c.failed);
    add('timedOutQueued_is_0', c.timedOutQueued === 0, c.timedOutQueued);
    add('timedOutInFlight_is_0', c.timedOutInFlight === 0, c.timedOutInFlight);
    add('lateSettled_is_0', c.lateSettled === 0, c.lateSettled);
    add('lastAction_is_null', s.lastAction === null, s.lastAction === undefined ? null : 'present');
    return {
        checks: checks,
        failures: checks.filter(function (x) { return x.result !== 'PASS'; }),
        passed: checks.every(function (x) { return x.result === 'PASS'; })
    };
}

const result = {
    test: 'phase_2b_3_6_controlled_single_tap',
    phase: 'Phase 2B.3.6 — Controlled Device Input Test A: Single Tap',
    baselineCommit: BASELINE_COMMIT,
    startedAt: startedAt,
    finishedAt: null,
    durationMs: null,
    overallStatus: 'BLOCKED',
    runtime: {
        nodeVersion: process.version,
        v8Version: process.versions ? process.versions.v8 : null,
        autojsproVersion: process.versions && process.versions.autojspro ? process.versions.autojspro : null,
        platform: process.platform,
        arch: process.arch,
        pid: process.pid,
        ppid: process.ppid,
        cwd: process.cwd(),
        argv: process.argv.slice(),
        filename: typeof __filename === 'string' ? __filename : null,
        __dirname: typeof __dirname === 'string' ? __dirname : null
    },
    safety: {
        actionsWrapperRequired: true,
        actionsFactoryCallStyle: 'createActions() with no arguments',
        backendInjected: false,
        fakeBackendUsed: false,
        actionsClickInvocationCount: 0,
        directAccessibilityActionInvoked: false,
        accessibilityClickInvokedDirectly: false,
        accessibilityLongClickInvokedDirectly: false,
        accessibilityPressInvokedDirectly: false,
        accessibilitySwipeInvokedDirectly: false,
        accessibilityPerformGestureInvokedDirectly: false,
        accessibilityPerformGesturesInvokedDirectly: false,
        accessibilityPerformGlobalActionInvokedDirectly: false,
        adbOrShellInputInvoked: false,
        mcpInputInvoked: false,
        screenshotTaken: false,
        retryAttempted: false,
        enginesStopInvoked: false,
        appStartedOrSwitched: false,
        settingsModified: false,
        accessibilityRootMethodInvoked: false,
        accessibilityCurrentPackageInvoked: false,
        accessibilityCurrentActivityInvoked: false,
        accessibilityEnableServiceInvoked: false,
        accessibilityClearCacheInvoked: false,
        accessibilityGetServiceAsyncInvoked: false,
        nodeActionMethodsInvoked: false,
        readOnlyUiGettersOnly: true
    },
    preflight: {
        attempted: true,
        passed: false,
        failures: [],
        checks: [],
        modules: {},
        factory: {},
        deviceInfo: null,
        actionsStatusBefore: null,
        actionsStatusBeforeCheck: null,
        uiTree: null,
        initialChecks: null,
        target: null,
        foregroundProxy: null
    },
    actionStatusBefore: null,
    actionCall: {
        called: false,
        callCount: 0,
        requested: { kind: 'tap', x: TARGET_X, y: TARGET_Y, timeoutMs: TARGET_TIMEOUT_MS },
        callStartedAt: null,
        callReturnedAt: null,
        callDurationMs: null,
        promiseResolved: false,
        promiseRejected: false,
        apiResult: null,
        error: null,
        aChecks: null,
        aPassed: false
    },
    actionStatusAfterCall: null,
    observation: {
        attempted: false,
        windowMs: OBSERVATION_WINDOW_MS,
        intervalMs: OBSERVATION_INTERVAL_MS,
        startedAt: null,
        finishedAt: null,
        startedAtMs: null,
        actionReturnedAtMs: null,
        snapshots: null,
        stopReason: null,
        firstSuccessOffsetMs: null,
        summary: null,
        bPassed: false,
        cPassed: false,
        observationPassed: false
    },
    actionStatusFinal: null,
    finalUiTree: null,
    stopConditions: [],
    errors: []
};

function preflightFail(message) {
    result.preflight.failures.push(message);
    result.preflight.passed = false;
}

function actionFunctionChecks(apiResult, status) {
    const r = apiResult || {};
    const s = status || {};
    const c = s.counters || {};
    const checks = [];
    function add(name, pass, actual) {
        checks.push({ check: name, result: pass ? 'PASS' : 'FAIL', actual: actual === undefined ? null : cloneJson(actual) });
    }
    add('promise_resolved', result.actionCall.promiseResolved === true, result.actionCall.promiseResolved);
    add('promise_not_rejected', result.actionCall.promiseRejected === false, result.actionCall.promiseRejected);
    add('api_ok_true', r.ok === true, r.ok);
    add('api_kind_tap', r.kind === 'tap', r.kind);
    add('api_result_true', r.result === true, r.result);
    add('api_actionId_1', r.actionId === 1, r.actionId);
    add('api_request_360_240', !!r.request && r.request.x === TARGET_X && r.request.y === TARGET_Y, r.request);
    add('api_screen_720_1280_portrait', !!r.screen && r.screen.width === EXPECTED_SCREEN.width &&
        r.screen.height === EXPECTED_SCREEN.height && r.screen.orientation === 'portrait', r.screen);
    add('status_backendState_BACKEND_IDLE', s.backendState === 'BACKEND_IDLE', s.backendState);
    add('status_idle_true', s.idle === true, s.idle);
    add('status_inFlight_null', s.inFlight === null, s.inFlight === undefined ? null : 'present');
    add('status_queueLength_0', s.queueLength === 0, s.queueLength);
    add('status_blockedByPending_false', s.blockedByPending === false, s.blockedByPending);
    add('status_underlyingSettled_null', s.underlyingSettled === null, s.underlyingSettled);
    add('status_counters_enqueued_1', c.enqueued === 1, c.enqueued);
    add('status_counters_started_1', c.started === 1, c.started);
    add('status_counters_succeeded_1', c.succeeded === 1, c.succeeded);
    add('status_counters_failed_0', c.failed === 0, c.failed);
    add('status_counters_timedOutQueued_0', c.timedOutQueued === 0, c.timedOutQueued);
    add('status_counters_timedOutInFlight_0', c.timedOutInFlight === 0, c.timedOutInFlight);
    add('status_counters_lateSettled_0', c.lateSettled === 0, c.lateSettled);
    add('status_lastAction_outcome_resolved_true', !!s.lastAction && s.lastAction.outcome === 'resolved_true',
        s.lastAction ? s.lastAction.outcome : null);
    add('status_lastAction_code_null', !!s.lastAction && s.lastAction.code === null,
        s.lastAction ? s.lastAction.code : null);
    add('status_lastAction_error_null', !!s.lastAction && s.lastAction.error === null,
        s.lastAction ? s.lastAction.error : null);
    return {
        checks: checks,
        failures: checks.filter(function (x) { return x.result !== 'PASS'; }),
        passed: checks.every(function (x) { return x.result === 'PASS'; })
    };
}

(async function main() {
    let actions = null;
    let clickFn = null;
    let preflightPassed = false;
    let actionReturnedAtMs = null;

    try {
        // ---- Preflight: modules, formal wrapper factory, read-only device info ----
        let actionsPath = null;
        let devicePath = null;
        try {
            actionsPath = require.resolve(ACTIONS_REL);
            devicePath = require.resolve(DEVICE_REL);
            const actionsSha = sha256File(actionsPath);
            const deviceSha = sha256File(devicePath);
            result.preflight.modules = {
                actionsExpectedSha256: ACTIONS_SHA256_EXPECTED,
                actionsActualSha256: actionsSha,
                actionsHashMatches: actionsSha === ACTIONS_SHA256_EXPECTED,
                actionsPath: actionsPath,
                deviceExpectedSha256: DEVICE_SHA256_EXPECTED,
                deviceActualSha256: deviceSha,
                deviceHashMatches: deviceSha === DEVICE_SHA256_EXPECTED,
                devicePath: devicePath
            };
            if (actionsSha !== ACTIONS_SHA256_EXPECTED) preflightFail('platform/actions.js SHA-256 mismatch');
            if (deviceSha !== DEVICE_SHA256_EXPECTED) preflightFail('platform/device.js SHA-256 mismatch');
        } catch (e) {
            result.preflight.modules = { resolveError: errObj(e) };
            preflightFail('failed to resolve/verify formal platform modules: ' + errObj(e).message);
        }

        if (result.preflight.failures.length === 0) {
            try {
                const actionsModule = require(ACTIONS_REL);
                result.preflight.factory = {
                    createActionsType: typeof actionsModule.createActions,
                    exports: Object.keys(actionsModule).sort(),
                    callStyle: 'createActions()',
                    argumentCount: 0,
                    backendInjected: false
                };
                if (typeof actionsModule.createActions !== 'function') {
                    throw new Error('createActions export is not a function');
                }
                actions = actionsModule.createActions();
                result.preflight.factory.created = true;
                result.preflight.factory.backendName = actions.backendName;
                if (actions.backendName !== 'accessibility') {
                    preflightFail('actions.backendName is not accessibility');
                }
                if (typeof actions.click !== 'function') {
                    preflightFail('actions.click is not a function');
                }
                clickFn = actions.click;
            } catch (e) {
                result.preflight.factory = { created: false, error: errObj(e) };
                preflightFail('createActions() failed: ' + errObj(e).message);
            }
        }

        if (result.preflight.failures.length === 0) {
            try {
                const deviceModule = require(DEVICE_REL);
                const info = deviceModule.readDeviceInfo();
                result.preflight.deviceInfo = cloneJson(info);
                const scr = info && info.screen ? info.screen : {};
                if (!info || info.ok !== true) preflightFail('readDeviceInfo() did not return ok=true');
                if (scr.width !== EXPECTED_SCREEN.width || scr.height !== EXPECTED_SCREEN.height) {
                    preflightFail('screen dimensions unexpected: ' + JSON.stringify({ width: scr.width, height: scr.height }));
                }
                if (scr.orientation !== EXPECTED_SCREEN.orientation) {
                    preflightFail('screen orientation unexpected: ' + JSON.stringify(scr.orientation));
                }
                if (scr.densityDpi !== EXPECTED_SCREEN.densityDpi) {
                    preflightFail('screen densityDpi unexpected: ' + JSON.stringify(scr.densityDpi));
                }
            } catch (e) {
                result.preflight.deviceInfo = { readError: errObj(e) };
                preflightFail('readDeviceInfo() failed: ' + errObj(e).message);
            }
        }

        if (result.preflight.failures.length === 0 && actions) {
            const statusBefore = actions.getStatus();
            result.actionStatusBefore = cloneJson(statusBefore);
            result.preflight.actionsStatusBefore = cloneJson(statusBefore);
            const idleCheck = checkStatusIdle(statusBefore);
            result.preflight.actionsStatusBeforeCheck = idleCheck;
            if (!idleCheck.passed) {
                preflightFail('Actions status before call is not fresh idle: ' + JSON.stringify(idleCheck.failures));
            }
        }

        if (result.preflight.failures.length === 0) {
            const preflightTree = captureUiSnapshot('preflight', true);
            result.preflight.uiTree = preflightTree;
            if (!preflightTree.ok) {
                preflightFail('preflight read-only UI tree capture failed: ' + JSON.stringify(preflightTree.errors));
            } else {
                const targetWin = preflightTree.windows.targetWindow;
                result.preflight.foregroundProxy = {
                    packageName: preflightTree.root.packageName,
                    windowId: preflightTree.root.windowId,
                    targetWindowId: targetWin.id,
                    targetWindowTitle: targetWin.title,
                    targetWindowActive: targetWin.active,
                    targetWindowType: targetWin.typeName,
                    targetWindowBounds: targetWin.bounds,
                    rootBounds: preflightTree.root.bounds,
                    windowsCount: preflightTree.windows.count
                };
                if (preflightTree.root.packageName !== TARGET_PACKAGE) preflightFail('root package mismatch');
                if (targetWin.title !== TARGET_WINDOW_TITLE || targetWin.active !== true) preflightFail('target window not active/expected');
                if (!targetWin.bounds || targetWin.bounds.left !== 0 || targetWin.bounds.top !== 0 ||
                        targetWin.bounds.right !== EXPECTED_SCREEN.width || targetWin.bounds.bottom !== EXPECTED_SCREEN.height) {
                    preflightFail('target window bounds not full screen');
                }
                const counts = preflightTree.traversal.targetNodeCounts;
                const target = preflightTree.traversal.targetNodes[TARGET_ID];
                const checks = preflightTree.checks;
                result.preflight.target = {
                    targetId: TARGET_ID,
                    targetCount: counts[TARGET_ID] || 0,
                    missingTargets: preflightTree.traversal.missingTargets,
                    duplicateTargets: preflightTree.traversal.duplicateTargets,
                    targetBounds: target ? target.bounds : null,
                    boundsExact: checks.targetBoundsExact,
                    point: { x: TARGET_X, y: TARGET_Y },
                    pointInsideAllowedBounds: checks.targetInsideAllowedArea,
                    clickable: checks.btnClickClickable,
                    longClickable: checks.btnClickLongClickable,
                    enabled: checks.btnClickEnabled,
                    visibleToUser: checks.btnClickVisibleToUser,
                    initialClick0: checks.initialClick0,
                    initialLastEventNone: checks.initialLastEventNone,
                    otherCountsZero: checks.otherZero
                };
                const initialChecks = buildInitialChecks(preflightTree.traversal.targetNodes);
                result.preflight.initialChecks = initialChecks;
                if (counts[TARGET_ID] !== 1) preflightFail('btnClick target is not unique (count=' + counts[TARGET_ID] + ')');
                if (preflightTree.traversal.missingTargets.length > 0) preflightFail('missing target nodes: ' + preflightTree.traversal.missingTargets.join(','));
                if (preflightTree.traversal.duplicateTargets.length > 0) preflightFail('duplicate target nodes: ' + preflightTree.traversal.duplicateTargets.join(','));
                if (!checks.targetBoundsExact) preflightFail('btnClick bounds are not exactly 48,184,672,296');
                if (!checks.targetInsideAllowedArea) preflightFail('target point 360,240 is outside btnClick bounds');
                if (!checks.btnClickClickable || !checks.btnClickEnabled || !checks.btnClickVisibleToUser) {
                    preflightFail('btnClick not clickable/enabled/visibleToUser');
                }
                if (!checks.initialClick0) preflightFail('initial CLICK_COUNT is not 0 across tvStatus/btnClick/tvClickCount');
                if (!checks.initialLastEventNone) preflightFail('initial lastEvent is not NONE');
                if (!checks.otherZero) preflightFail('initial non-click counts/stats are not all zero');
                if (!initialChecks.passed) preflightFail('initial UI token checks failed: ' + initialChecks.failures.length);
            }
        }

        result.preflight.passed = result.preflight.failures.length === 0;
        preflightPassed = result.preflight.passed;

        if (!preflightPassed) {
            result.overallStatus = 'BLOCKED';
            result.stopConditions.push('PREFLIGHT_FAILED_CLICK_NOT_CALLED');
            return;
        }

        if (PREFLIGHT_ONLY_PROBE) { result.overallStatus = 'PREFLIGHT_ONLY_PROBE'; result.stopConditions.push('PROBE_ONLY_NO_ACTION'); return; }

        // ---- The single authorized action ----
        const callStartedAt = new Date().toISOString();
        const callStartedMs = Date.now();
        result.actionCall.called = true;
        result.actionCall.callCount = 1;
        result.actionCall.callStartedAt = callStartedAt;
        result.safety.actionsClickInvocationCount = 1;

        let apiResult = null;
        let apiError = null;
        let resolved = false;
        let rejected = false;
        try {
            apiResult = await clickFn(TARGET_X, TARGET_Y, { timeoutMs: TARGET_TIMEOUT_MS });
            resolved = true;
        } catch (e) {
            apiError = errObj(e);
            rejected = true;
        }
        actionReturnedAtMs = Date.now();
        result.actionCall.callReturnedAt = new Date(actionReturnedAtMs).toISOString();
        result.actionCall.callDurationMs = actionReturnedAtMs - callStartedMs;
        result.actionCall.promiseResolved = resolved;
        result.actionCall.promiseRejected = rejected;
        result.actionCall.apiResult = cloneJson(apiResult);
        result.actionCall.error = apiError;

        const statusAfterCall = actions.getStatus();
        result.actionStatusAfterCall = cloneJson(statusAfterCall);

        if (resolved && !rejected && apiResult && apiResult.ok === true && apiResult.result === true) {
            const aChecks = actionFunctionChecks(apiResult, statusAfterCall);
            result.actionCall.aChecks = aChecks;
            result.actionCall.aPassed = aChecks.passed;
        } else {
            result.actionCall.aChecks = actionFunctionChecks(apiResult, statusAfterCall);
            result.actionCall.aPassed = false;
            result.stopConditions.push('ACTION_API_FAILED_OR_TIMEOUT');
        }

        // ---- Read-only post-action observation: <=3000 ms, one read every 250 ms ----
        const observation = result.observation;
        observation.attempted = true;
        observation.startedAt = new Date().toISOString();
        observation.startedAtMs = Date.now();
        observation.actionReturnedAtMs = actionReturnedAtMs;
        observation.snapshots = [];
        let firstSuccessOffsetMs = null;
        let stopReason = null;
        let bEverPassed = false;
        let bFailedAfterPass = false;
        let otherZeroAll = true;
        let noOver1All = true;
        let okAll = true;

        for (let i = 0; i < 13; i += 1) {
            const targetOffset = i * OBSERVATION_INTERVAL_MS;
            const waitMs = (actionReturnedAtMs + targetOffset) - Date.now();
            if (waitMs > 0) await sleep(waitMs);
            const readStartMs = Date.now();
            const offsetMs = readStartMs - actionReturnedAtMs;
            if (i > 0 && offsetMs > OBSERVATION_WINDOW_MS) break;

            const snap = captureUiSnapshot('observation_' + i, false);
            snap.observationIndex = i;
            snap.scheduledOffsetMs = targetOffset;
            snap.actualOffsetMs = offsetMs;
            snap.elapsedMs = Date.now() - actionReturnedAtMs;
            observation.snapshots.push(snap);

            if (!snap.ok) {
                okAll = false;
                stopReason = 'UI_TREE_READ_FAILED';
                break;
            }
            const checks = snap.checks;
            const parsed = snap.parsed;
            if (checks.bPass) {
                bEverPassed = true;
                if (firstSuccessOffsetMs === null) firstSuccessOffsetMs = offsetMs;
            } else if (bEverPassed) {
                bFailedAfterPass = true;
            }
            if (!checks.otherZero) {
                otherZeroAll = false;
                stopReason = 'UNEXPECTED_NON_CLICK_STATE_CHANGE';
                break;
            }
            if (!checks.noClickOver1 || parsed.clickCount === null || parsed.clickCount > 1) {
                noOver1All = false;
                stopReason = 'CLICK_COUNT_GT_1';
                break;
            }
        }

        observation.finishedAt = new Date().toISOString();
        observation.stopReason = stopReason;
        observation.firstSuccessOffsetMs = firstSuccessOffsetMs;
        observation.bPassed = bEverPassed && !bFailedAfterPass;
        observation.cPassed = otherZeroAll;
        observation.observationPassed = observation.attempted === true && !!observation.snapshots &&
            observation.snapshots.length > 0 && okAll && noOver1All && otherZeroAll &&
            bEverPassed && !bFailedAfterPass;

        const lastSnap = observation.snapshots && observation.snapshots.length > 0
            ? observation.snapshots[observation.snapshots.length - 1] : null;
        const finalSnapB = !!(lastSnap && lastSnap.ok && lastSnap.checks && lastSnap.checks.bPass);
        observation.summary = {
            snapshotCount: observation.snapshots ? observation.snapshots.length : 0,
            okAll: okAll,
            noClickOver1All: noOver1All,
            otherZeroAll: otherZeroAll,
            bEverPassed: bEverPassed,
            bFailedAfterPass: bFailedAfterPass,
            bFinalSnapshotPassed: finalSnapB,
            firstSuccessOffsetMs: firstSuccessOffsetMs,
            stopReason: stopReason
        };

        if (stopReason) result.stopConditions.push(stopReason);

        // ---- Final read-only UI tree and final Actions status ----
        result.finalUiTree = captureUiSnapshot('post_action_final', true);
        result.actionStatusFinal = cloneJson(actions.getStatus());

        const finalA = actionFunctionChecks(result.actionCall.apiResult, result.actionStatusFinal);
        // Keep action call A result from immediately after return, but also require final idle state.
        const finalIdleChecks = checkStatusIdle(result.actionStatusFinal);
        // After one successful action, checkStatusIdle expects succeeded=0/lastAction null, so evaluate final explicitly.
        const finalCounters = result.actionStatusFinal && result.actionStatusFinal.counters ? result.actionStatusFinal.counters : {};
        const finalAOk = result.actionCall.aPassed === true &&
            result.actionStatusFinal &&
            result.actionStatusFinal.backendState === 'BACKEND_IDLE' &&
            result.actionStatusFinal.idle === true &&
            result.actionStatusFinal.inFlight === null &&
            result.actionStatusFinal.queueLength === 0 &&
            result.actionStatusFinal.blockedByPending === false &&
            result.actionStatusFinal.underlyingSettled === null &&
            finalCounters.enqueued === 1 &&
            finalCounters.started === 1 &&
            finalCounters.succeeded === 1 &&
            finalCounters.failed === 0 &&
            finalCounters.timedOutQueued === 0 &&
            finalCounters.timedOutInFlight === 0 &&
            finalCounters.lateSettled === 0;

        const finalUiOk = !!(result.finalUiTree && result.finalUiTree.ok);
        const finalUiB = !!(finalUiOk && result.finalUiTree.checks.bPass);
        const finalUiOtherZero = !!(finalUiOk && result.finalUiTree.checks.otherZero);
        const finalUiNoOver1 = !!(finalUiOk && result.finalUiTree.checks.noClickOver1);

        observation.summary.finalUiTreeOk = finalUiOk;
        observation.summary.finalUiTreeBPass = finalUiB;
        observation.summary.finalUiTreeOtherZero = finalUiOtherZero;
        observation.summary.finalUiTreeNoClickOver1 = finalUiNoOver1;
        observation.observationPassed = observation.observationPassed && finalUiB && finalUiOtherZero && finalUiNoOver1;

        const allPassed = preflightPassed &&
            result.actionCall.callCount === 1 &&
            result.safety.actionsClickInvocationCount === 1 &&
            result.actionCall.aPassed === true &&
            finalAOk &&
            observation.observationPassed === true;

        result.overallStatus = allPassed ? 'PASS' : 'FAIL';
    } catch (e) {
        result.errors.push({ stage: 'main', error: errObj(e) });
        result.overallStatus = result.actionCall.called ? 'FAIL' : 'BLOCKED';
        if (!result.actionCall.called) {
            result.preflight.failures.push('unexpected preflight/main error before action: ' + errObj(e).message);
            result.preflight.passed = false;
        }
        result.stopConditions.push('UNEXPECTED_SCRIPT_ERROR');
    } finally {
        result.finishedAt = new Date().toISOString();
        result.durationMs = Date.now() - startedMs;
        const output = cloneJson(result);
        try {
            fs.writeFileSync(RESULT_FILE, JSON.stringify(output, null, 2) + '\n', 'utf8');
            console.log('[2B.3.6] status=' + result.overallStatus +
                ' preflight=' + (result.preflight.passed ? 'PASS' : 'BLOCKED') +
                ' clickCalls=' + result.actionCall.callCount +
                ' api=' + (result.actionCall.aPassed ? 'PASS' : 'FAIL') +
                ' obs=' + (result.observation.observationPassed ? 'PASS' : 'FAIL') +
                ' stop=' + JSON.stringify(result.stopConditions) +
                ' errors=' + result.errors.length);
            console.log('[2B.3.6] result written: ' + RESULT_FILE);
        } catch (writeErr) {
            console.log('[2B.3.6] failed to write result: ' + errObj(writeErr).message);
        }
    }
})();