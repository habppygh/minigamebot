'use strict';

/**
 * MiniGameBot — Phase 2A 实验 2：无障碍事件 / 授权窗口观察（只读，不点击）
 *
 * 目的：
 *  - 验证 Node.js 事件监听（accessibility 实例 EventEmitter、nextEventOrNull）在实际运行中的行为
 *  - 验证 UiSelector 能否在当前界面（预期无 MediaProjection 弹窗）正确判定“不是授权窗口”（不误报）
 *  - 记录当前窗口列表特征（package / title / type / bounds），为授权弹窗识别条件提供基线
 *
 * 关键实测结论（已写入结果）：
 *  - UiSelector.firstOrNull() 返回 Promise（必须 await；Promise 对象本身永远 truthy，不 await 会误判为“命中”）
 *
 * 不调用 requestScreenCapture，不点击任何控件，不触发授权弹窗。
 * 结果写入 experiments/node-media-projection/results/accessibility-monitor.result.json
 */

const fs = require('fs');
const path = require('path');

const RESULT_PATH = path.join(__dirname, 'results', 'accessibility-monitor.result.json');
const DURATION_MS = 6000;

function errText(e) {
  return (e && (e.stack || e.message)) || String(e);
}

function safeGet(obj, key) {
  try {
    const v = obj[key];
    if (v && typeof v.then === 'function') {
      return { error: 'Promise (needs await)' };
    }
    return v;
  } catch (e) {
    return { error: errText(e) };
  }
}

function nodeSnapshot(node) {
  if (!node) return null;
  const b = safeGet(node, 'boundsInScreen') || safeGet(node, 'bounds');
  let bounds = null;
  if (b && typeof b === 'object') {
    bounds = {
      left: safeGet(b, 'left'),
      top: safeGet(b, 'top'),
      right: safeGet(b, 'right'),
      bottom: safeGet(b, 'bottom'),
      centerX: safeGet(b, 'centerX'),
      centerY: safeGet(b, 'centerY')
    };
  }
  return {
    className: safeGet(node, 'className'),
    packageName: safeGet(node, 'packageName'),
    id: safeGet(node, 'id'),
    text: safeGet(node, 'text'),
    desc: safeGet(node, 'desc'),
    clickable: safeGet(node, 'clickable'),
    enabled: safeGet(node, 'enabled'),
    bounds: bounds
  };
}

function windowSnapshot(w) {
  const b = safeGet(w, 'bounds');
  return {
    title: safeGet(w, 'title'),
    type: safeGet(w, 'type'),
    active: safeGet(w, 'active'),
    focused: safeGet(w, 'focused'),
    bounds: b && typeof b === 'object' ? [safeGet(b, 'left'), safeGet(b, 'top'), safeGet(b, 'right'), safeGet(b, 'bottom')] : null
  };
}

(async () => {
  const result = {
    test: 'phase2a_accessibility_monitor',
    time: new Date().toISOString(),
    durationMs: DURATION_MS,
    note: '只读观察：未调用 requestScreenCapture，未点击任何控件',
    state: {},
    windows: [],
    events: {},
    nextEventProbe: {},
    selectorProbe: {},
    poll: { iterations: 0, dialogMatches: 0, samples: [] },
    errors: []
  };

  const acc = require('accessibility');
  const inst = acc.accessibility || acc;

  result.state.initial = {
    enabled: safeGet(inst, 'enabled'),
    currentPackage: (function () { try { return acc.currentPackage(); } catch (e) { return 'ERR ' + errText(e); } })(),
    currentActivity: (function () { try { return acc.currentActivity(); } catch (e) { return 'ERR ' + errText(e); } })()
  };

  try {
    const ws = inst.windows || [];
    result.windows = ws.slice(0, 6).map(windowSnapshot);
  } catch (e) {
    result.errors.push('windows: ' + errText(e));
  }

  // 0) selector 行为探针（不点击）：确认 firstOrNull 是 Promise、miss 返回 null、未 await 的假阳性
  try {
    const selMiss = acc.select({ id: 'com.android.systemui:id/dialog_title', text: /(要开始使用.*(录制|投射)内容吗|开始录制或投射|Start now|start recording or casting)/i });
    const rawRet = selMiss.firstOrNull();
    result.selectorProbe.rawFirstOrNullIsPromise = !!(rawRet && typeof rawRet.then === 'function');
    const awaitedMiss = await rawRet;
    result.selectorProbe.missAwaitedIsNull = awaitedMiss === null;
    result.selectorProbe.missAwaitedValue = awaitedMiss === null ? null : Object.prototype.toString.call(awaitedMiss);

    const realNodes = await acc.select({ text: /Bot\.js|MiniGameBot|设置|机器人/i }).all();
    result.selectorProbe.realNodesCount = realNodes ? realNodes.length : 0;
    result.selectorProbe.realNodeSample = realNodes && realNodes.length ? nodeSnapshot(realNodes[0]) : null;
  } catch (e) {
    result.selectorProbe.error = errText(e);
  }

  // 1) 事件监听：accessibility 实例是 EventEmitter，事件名为 TYPE_* 去掉前缀后的小写（如 window_state_changed）
  const eventNames = ['window_state_changed', 'window_content_changed', 'windows_changed', 'view_clicked', 'view_focused'];
  const counts = {};
  const recent = [];
  const listeners = [];
  for (const name of eventNames) {
    counts[name] = 0;
    const listener = function (ev) {
      counts[name] += 1;
      if (recent.length < 20) {
        let pkg = null;
        let cls = null;
        try { pkg = ev.getPackageName ? ev.getPackageName() : null; } catch (e) {}
        try { cls = ev.getClassName ? ev.getClassName() : null; } catch (e) {}
        recent.push({ name: name, packageName: pkg, className: cls, at: Date.now() });
      }
    };
    try {
      inst.on(name, listener);
      listeners.push({ name: name, listener: listener });
    } catch (e) {
      result.errors.push('on(' + name + '): ' + errText(e));
    }
  }

  // 2) nextEventOrNull 行为：有效事件名超时返回 null；无效事件名应报错
  try {
    const t0 = Date.now();
    const ev = await acc.nextEventOrNull('window_state_changed', { timeout: 1200 });
    result.nextEventProbe = {
      event: 'window_state_changed',
      result: ev === null ? null : Object.prototype.toString.call(ev),
      elapsedMs: Date.now() - t0,
      timeoutReturnsNull: ev === null
    };
  } catch (e) {
    result.nextEventProbe = { event: 'window_state_changed', error: errText(e) };
  }
  try {
    await acc.nextEventOrNull('__not_a_real_event__', { timeout: 300 });
    result.nextEventProbe.invalidEvent = 'did not throw';
  } catch (e) {
    result.nextEventProbe.invalidEventError = errText(e).split('\n')[0];
  }

  // 3) 轮询：使用与正式识别一致的“授权窗口特征”查询（必须 await），验证在普通界面不会误报
  const pollDeadline = Date.now() + Math.max(1500, DURATION_MS - 2200);
  while (Date.now() < pollDeadline) {
    result.poll.iterations += 1;
    try {
      const currPkg = acc.currentPackage ? acc.currentPackage() : null;
      const titleNode = await acc.select({
        id: 'com.android.systemui:id/dialog_title',
        text: /(要开始使用.*(录制|投射)内容吗|开始录制或投射|Start now|start recording or casting)/i
      }).firstOrNull();
      if (titleNode) {
        result.poll.dialogMatches += 1;
        if (result.poll.samples.length < 3) {
          result.poll.samples.push({
            at: Date.now(),
            currentPackage: currPkg,
            title: nodeSnapshot(titleNode),
            isSystemUi: currPkg === 'com.android.systemui'
          });
        }
      }
    } catch (e) {
      result.errors.push('poll: ' + errText(e));
    }
    await new Promise(function (resolve) { setTimeout(resolve, 500); });
  }

  for (const item of listeners) {
    try { inst.removeListener(item.name, item.listener); } catch (e) {}
  }

  result.events = { counts: counts, recent: recent };
  result.state.final = {
    enabled: safeGet(inst, 'enabled'),
    currentPackage: (function () { try { return acc.currentPackage(); } catch (e) { return 'ERR ' + errText(e); } })(),
    currentActivity: (function () { try { return acc.currentActivity(); } catch (e) { return 'ERR ' + errText(e); } })()
  };

  fs.mkdirSync(path.dirname(RESULT_PATH), { recursive: true });
  fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2), 'utf8');
  console.log('[phase2a_monitor] written: ' + RESULT_PATH);
  console.log('[phase2a_monitor] poll iterations=' + result.poll.iterations + ' dialogMatches=' + result.poll.dialogMatches + ' eventCounts=' + JSON.stringify(counts));
  console.log('[phase2a_monitor] currentPackage=' + result.state.initial.currentPackage + ' selectorMissNull=' + result.selectorProbe.missAwaitedIsNull);
})();