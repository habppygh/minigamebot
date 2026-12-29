'use strict';

/*
 * Phase 2B.3.5 — 只读 Accessibility UI 树验证脚本（在 Bot.js Node.js 运行时中执行）。
 *
 * 严格只读边界：
 * - 只 require('accessibility') 访问模块/实例的只读属性；
 * - 读取 accessibility.accessibility.enabled / .service / .windows；
 * - 只调用 accessibility.accessibility.rootOrNull()；
 * - 只遍历 LazyUiObject 的子节点并读取只读属性（text/desc/className/id/fullId/boundsInScreen/clickable/longClickable/enabled）；
 * - 不调用 root()/select()/setText()/click()/longClick()/press()/swipe()/performGesture(s)/performGlobalAction()；
 * - 不调用任何节点动作方法（click/longClick/select/setText/scroll/focus/performAction 等）；
 * - 不调用 window.root、不调用 enableService/clearCache/getServiceAsync；
 * - 不调用 currentPackage/currentActivity/takeScreenshot；
 * - 不修改任何 UI/设置/活动状态，只写一个结果 JSON 到脚本同目录，然后自然退出。
 */

const fs = require('fs');
const path = require('path');

const startedAt = new Date().toISOString();
const startedMs = Date.now();
const errors = [];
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
const TARGET_WINDOW_TITLE = 'MiniGameBot Safety Test UI';
const TARGET_PACKAGE = 'org.minigamebot.testui';

function errObj(e) {
    return {
        name: e && e.name ? String(e.name) : 'Error',
        message: e && e.message ? String(e.message) : String(e),
        stack: e && e.stack ? String(e.stack).split('\n').slice(0, 6).join('\n') : null
    };
}

function readProcCmdline() {
    try {
        return fs.readFileSync('/proc/self/cmdline', 'utf8').replace(/\0/g, ' ').trim();
    } catch (e) {
        errors.push({ label: 'proc_cmdline', error: errObj(e) });
        return null;
    }
}

function safeGet(obj, prop) {
    try { return obj[prop]; } catch (e) { return { error: errObj(e) }; }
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

const TYPE_NAMES = {
    1: 'TYPE_APPLICATION',
    2: 'TYPE_INPUT_METHOD',
    3: 'TYPE_SYSTEM',
    4: 'TYPE_ACCESSIBILITY_OVERLAY',
    5: 'TYPE_SPLIT_SCREEN_DIVIDER'
};

const result = {
    test: 'phase_2b_3_5_readonly_ui_tree',
    phase: 'Phase 2B.3.5 — 专用安全测试界面实现与只读 UI 树验证',
    startedAt: startedAt,
    finishedAt: null,
    durationMs: null,
    overallStatus: 'FAIL',
    evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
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
        procCmdline: readProcCmdline()
    },
    service: {
        moduleLoaded: false,
        enabled: null,
        enabledTypeOf: null,
        servicePresent: false,
        serviceTypeOf: null,
        serviceError: null
    },
    windows: {
        getterAttempted: false,
        getterSucceeded: false,
        getterError: null,
        count: null,
        list: [],
        targetWindows: [],
        targetWindowCount: 0,
        targetWindow: null
    },
    rootOrNull: {
        called: false,
        returnType: null,
        isNull: null,
        error: null,
        className: null,
        packageName: null,
        windowId: null,
        text: null,
        contentDescription: null,
        resourceId: null,
        bounds: null,
        clickable: null,
        longClickable: null,
        enabled: null,
        childCount: null
    },
    traversal: {
        attempted: false,
        completed: false,
        error: null,
        nodeCount: 0,
        maxDepthReached: 0,
        truncated: false,
        nodes: [],
        targetNodes: {},
        missingTargets: [],
        duplicateTargets: []
    },
    initialChecks: {
        expected: {
            lastEvent: 'NONE',
            CLICK_COUNT: 0,
            LONG_COUNT: 0,
            PRESS_COUNT: 0,
            CANCEL_COUNT: 0,
            STROKES: 0,
            MULTIPTR: 0
        },
        checks: [],
        failures: [],
        passed: false
    },
    safety: {
        rootOrNullCalled: true,
        rootCalled: false,
        windowsGetterInvoked: true,
        windowsRootGetterInvoked: false,
        inputApisInvoked: false,
        clickInvoked: false,
        longClickInvoked: false,
        pressInvoked: false,
        swipeInvoked: false,
        performGestureInvoked: false,
        performGesturesInvoked: false,
        performGlobalActionInvoked: false,
        backInvoked: false,
        homeInvoked: false,
        selectInvoked: false,
        setTextInvoked: false,
        scrollInvoked: false,
        nodeActionMethodsInvoked: false,
        currentPackageInvoked: false,
        currentActivityInvoked: false,
        takeScreenshotInvoked: false,
        enableServiceInvoked: false,
        clearCacheInvoked: false,
        getServiceAsyncInvoked: false,
        settingsModified: false,
        activityStarted: false,
        engineStopped: false,
        readOnlyNodeGettersOnly: true
    },
    errors: errors
};

function addFailure(label, message) {
    result.initialChecks.failures.push({ check: label, message: message });
}

function expectContains(label, actual, token) {
    const ok = typeof actual === 'string' && actual.indexOf(token) !== -1;
    result.initialChecks.checks.push({
        check: label,
        expectedToken: token,
        actual: actual === null || actual === undefined ? actual : String(actual),
        result: ok ? 'PASS' : 'FAIL'
    });
    if (!ok) addFailure(label, 'missing token: ' + token);
    return ok;
}

function getTarget(id, node) {
    const nodeId = safeGet(node, 'id');
    const fullId = safeGet(node, 'fullId');
    const matchShort = nodeId === id;
    const matchFull = typeof fullId === 'string' && fullId.endsWith(':id/' + id);
    if (matchShort || matchFull) {
        const b = safeGet(node, 'boundsInScreen');
        return {
            text: safeGet(node, 'text'),
            contentDescription: safeGet(node, 'desc'),
            className: safeGet(node, 'className'),
            resourceId: fullId,
            shortId: nodeId,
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
    }
    return null;
}

function traverse(node, depth, out) {
    if (result.traversal.nodeCount >= MAX_NODES) {
        result.traversal.truncated = true;
        return;
    }
    if (depth > MAX_DEPTH) {
        result.traversal.truncated = true;
        return;
    }
    result.traversal.nodeCount += 1;
    if (depth > result.traversal.maxDepthReached) result.traversal.maxDepthReached = depth;

    const b = safeGet(node, 'boundsInScreen');
    const nodeId = safeGet(node, 'id');
    const fullId = safeGet(node, 'fullId');
    const rec = {
        index: result.traversal.nodeCount - 1,
        depth: depth,
        text: safeGet(node, 'text'),
        contentDescription: safeGet(node, 'desc'),
        className: safeGet(node, 'className'),
        packageName: safeGet(node, 'packageName'),
        resourceId: fullId,
        shortId: nodeId,
        bounds: rectToObj(b),
        clickable: safeGet(node, 'clickable'),
        longClickable: safeGet(node, 'longClickable'),
        enabled: safeGet(node, 'enabled'),
        focusable: safeGet(node, 'focusable'),
        visibleToUser: safeGet(node, 'visibleToUser'),
        childCount: safeGet(node, 'childCount'),
        windowId: safeGet(node, 'windowId')
    };
    out.push(rec);

    for (let i = 0; i < TARGET_IDS.length; i += 1) {
        const tid = TARGET_IDS[i];
        if (nodeId === tid || (typeof fullId === 'string' && fullId.endsWith(':id/' + tid))) {
            const target = getTarget(tid, node);
            if (result.traversal.targetNodes[tid]) {
                result.traversal.duplicateTargets.push(tid);
            } else {
                result.traversal.targetNodes[tid] = target;
            }
        }
    }

    const children = safeGet(node, 'children');
    if (!Array.isArray(children)) {
        if (children && children.error) {
            throw new Error('children getter failed at node ' + rec.index + ': ' + children.error.message);
        }
        return;
    }
    for (let i = 0; i < children.length; i += 1) {
        traverse(children[i], depth + 1, out);
    }
}

try {
    const accessibilityModule = require('accessibility');
    result.service.moduleLoaded = true;
    const inst = accessibilityModule.accessibility;
    if (!inst) throw new Error('accessibility.accessibility export is missing');

    result.service.enabled = safeGet(inst, 'enabled');
    result.service.enabledTypeOf = typeof result.service.enabled;
    const service = safeGet(inst, 'service');
    result.service.servicePresent = service !== null && service !== undefined;
    result.service.serviceTypeOf = typeof service;

    if (result.service.enabled !== true) {
        throw new Error('accessibility.enabled is not true: ' + JSON.stringify(result.service.enabled));
    }
    if (!result.service.servicePresent) {
        throw new Error('accessibility.service is null/undefined');
    }

    // D1: read windows getter (metadata only; do not touch window.root).
    result.windows.getterAttempted = true;
    const ws = safeGet(inst, 'windows');
    if (!Array.isArray(ws)) {
        throw new Error('accessibility.windows getter did not return an array');
    }
    result.windows.getterSucceeded = true;
    result.windows.count = ws.length;
    for (let i = 0; i < ws.length; i += 1) {
        const w = ws[i];
        const wb = safeGet(w, 'bounds');
        const wt = safeGet(w, 'type');
        const item = {
            index: i,
            id: safeGet(w, 'id'),
            title: safeGet(w, 'title'),
            type: wt,
            typeName: TYPE_NAMES[wt] || ('UNKNOWN_' + wt),
            active: safeGet(w, 'active'),
            layer: safeGet(w, 'layer'),
            bounds: rectToObj(wb)
        };
        result.windows.list.push(item);
        if (item.title === TARGET_WINDOW_TITLE && item.type === 1) {
            result.windows.targetWindows.push(item);
        }
    }
    result.windows.targetWindowCount = result.windows.targetWindows.length;
    if (result.windows.targetWindowCount === 1) {
        result.windows.targetWindow = result.windows.targetWindows[0];
    }
    if (result.windows.targetWindowCount !== 1) {
        throw new Error('expected exactly 1 target window titled "' + TARGET_WINDOW_TITLE + '" type TYPE_APPLICATION, found ' + result.windows.targetWindowCount);
    }
    const targetWin = result.windows.targetWindow;
    if (targetWin.active !== true) {
        throw new Error('target window is not active');
    }
    if (!targetWin.bounds || targetWin.bounds.left !== 0 || targetWin.bounds.top !== 0 ||
            targetWin.bounds.right !== 720 || targetWin.bounds.bottom !== 1280) {
        throw new Error('target window bounds unexpected: ' + JSON.stringify(targetWin.bounds));
    }

    // D2: only rootOrNull(); do not call root() or window.root.
    result.rootOrNull.called = true;
    let root = null;
    try {
        root = inst.rootOrNull();
    } catch (e) {
        result.rootOrNull.error = errObj(e);
        throw e;
    }
    result.rootOrNull.returnType = root === null ? 'null' : typeof root;
    result.rootOrNull.isNull = root === null;
    if (root === null) {
        throw new Error('rootOrNull() returned null');
    }

    const rootBounds = rectToObj(safeGet(root, 'boundsInScreen'));
    result.rootOrNull.className = safeGet(root, 'className');
    result.rootOrNull.packageName = safeGet(root, 'packageName');
    result.rootOrNull.windowId = safeGet(root, 'windowId');
    result.rootOrNull.text = safeGet(root, 'text');
    result.rootOrNull.contentDescription = safeGet(root, 'desc');
    result.rootOrNull.resourceId = safeGet(root, 'fullId');
    result.rootOrNull.bounds = rootBounds;
    result.rootOrNull.clickable = safeGet(root, 'clickable');
    result.rootOrNull.longClickable = safeGet(root, 'longClickable');
    result.rootOrNull.enabled = safeGet(root, 'enabled');
    result.rootOrNull.childCount = safeGet(root, 'childCount');

    if (result.rootOrNull.packageName !== TARGET_PACKAGE) {
        throw new Error('root packageName mismatch: ' + JSON.stringify(result.rootOrNull.packageName));
    }
    if (result.rootOrNull.windowId !== targetWin.id) {
        throw new Error('root windowId mismatch: root=' + JSON.stringify(result.rootOrNull.windowId) + ' targetWin=' + JSON.stringify(targetWin.id));
    }

    // D3: traverse read-only nodes.
    result.traversal.attempted = true;
    traverse(root, 0, result.traversal.nodes);
    result.traversal.completed = true;
    if (result.traversal.truncated) {
        throw new Error('traversal truncated at MAX_NODES/MAX_DEPTH; not safe to claim full traversal');
    }
    for (let i = 0; i < TARGET_IDS.length; i += 1) {
        if (!result.traversal.targetNodes[TARGET_IDS[i]]) result.traversal.missingTargets.push(TARGET_IDS[i]);
    }
    if (result.traversal.missingTargets.length > 0) {
        throw new Error('missing target nodes: ' + result.traversal.missingTargets.join(','));
    }
    if (result.traversal.duplicateTargets.length > 0) {
        throw new Error('duplicate target nodes found: ' + result.traversal.duplicateTargets.join(','));
    }

    // D5: initial state checks on both TextView text and contentDescription pairs.
    const t = result.traversal.targetNodes;
    const statusText = t.tvStatus.text;
    const statusDesc = t.tvStatus.contentDescription;
    const clickText = t.btnClick.text;
    const clickDesc = t.btnClick.contentDescription;
    const tvClickText = t.tvClickCount.text;
    const tvClickDesc = t.tvClickCount.contentDescription;
    const longText = t.btnLongPress.text;
    const longDesc = t.btnLongPress.contentDescription;
    const tvLongText = t.tvLongCount.text;
    const tvLongDesc = t.tvLongCount.contentDescription;
    const pressText = t.tvPressStats.text;
    const pressDesc = t.tvPressStats.contentDescription;
    const pressPadDesc = t.viewPressPad.contentDescription;
    const gestureText = t.tvGestureStats.text;
    const gestureDesc = t.tvGestureStats.contentDescription;
    const gesturePadDesc = t.viewGesturePad.contentDescription;

    ['lastEvent=NONE', 'CLICK_COUNT=0', 'LONG_COUNT=0', 'PRESS_COUNT=0', 'STROKES=0', 'MULTIPTR=0'].forEach(function (tok, i) {
        expectContains('tvStatus.text[' + i + ']', statusText, tok);
        expectContains('tvStatus.contentDescription[' + i + ']', statusDesc, tok);
    });
    expectContains('btnClick.text', clickText, 'CLICK_COUNT=0');
    expectContains('btnClick.contentDescription', clickDesc, 'CLICK_COUNT=0');
    expectContains('tvClickCount.text', tvClickText, 'CLICK_COUNT=0');
    expectContains('tvClickCount.contentDescription', tvClickDesc, 'CLICK_COUNT=0');

    expectContains('btnLongPress.text', longText, 'LONG_COUNT=0');
    expectContains('btnLongPress.contentDescription', longDesc, 'LONG_COUNT=0');
    expectContains('tvLongCount.text', tvLongText, 'LONG_COUNT=0');
    expectContains('tvLongCount.contentDescription', tvLongDesc, 'LONG_COUNT=0');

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

    result.initialChecks.passed = result.initialChecks.failures.length === 0;
    result.overallStatus = result.initialChecks.passed ? 'PASS' : 'FAIL';
} catch (e) {
    errors.push({ label: 'readonly_ui_tree', error: errObj(e) });
    result.overallStatus = 'FAIL';
} finally {
    result.finishedAt = new Date().toISOString();
    result.durationMs = Date.now() - startedMs;
    result.errors = errors;

    const outFile = path.join(__dirname, 'device_readonly_ui_tree.result.json');
    try {
        fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
        console.log('[2B.3.5] status=' + result.overallStatus + ' windowCount=' + JSON.stringify(result.windows.count) +
            ' rootNull=' + JSON.stringify(result.rootOrNull.isNull) + ' nodeCount=' + result.traversal.nodeCount +
            ' missing=' + result.traversal.missingTargets.length + ' failures=' + result.initialChecks.failures.length +
            ' errors=' + errors.length);
        console.log('[2B.3.5] result written: ' + outFile);
    } catch (writeErr) {
        console.log('[2B.3.5] failed to write result: ' + String(writeErr && writeErr.message ? writeErr.message : writeErr));
    }
}