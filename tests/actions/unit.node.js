'use strict';

/**
 * Phase 2B.3.2 Actions 本地逻辑单测（注入替身，无设备输入）。
 *
 * 重点验证：
 *   - 单队列串行执行与 FIFO；
 *   - 调用方超时（in-flight）后队列仍锁定，底层 Promise 未 settle 前绝不下发下一条动作；
 *   - 排队期间超时可以安全移除，不调用后端；
 *   - 底层迟到 resolve/false/reject 后队列释放，且无 unhandledRejection；
 *   - 参数/屏幕边界校验、屏幕方向刷新、后端错误分类、accessibility 后端映射、日志/历史上限；
 *   - Phase 2B.3.2.1：生命周期状态字段、timedOutAt 固定、BACKEND_BUSY/BACKEND_STUCK
 *     诊断（阈值只诊断不释放队列）、无障碍权限/服务不可用错误分类；
 *   - Phase 2B.3.2.2：getStatus() 顶层 underlyingSettled 在空闲/进行中/超时/恢复空闲各状态一致。
 *   - Phase 2B.3.6.2：Actions 结果语义显式区分后端调用完成（Layer A/B）与目标 UI 效果确认
 *     （Layer C，当前始终 UNVERIFIED）；诊断检查器 inFlight/lastAction 的 null/undefined/对象
 *     三态展示修复（actual 与 PASS 结果一致）。
 *
 * 本单测只使用 fake backend / fake screen，不加载真实 accessibility/device，不执行任何输入动作。
 * 目标运行时：Node.js 16.14.0（也兼容更新 Node 版本）。
 */

const fs = require('fs');
const path = require('path');
const {
  createActions,
  createAccessibilityBackend,
  ActionsError,
  ERROR_CODES,
  BACKEND_STATES,
  BACKEND_COMPLETION_STATUSES,
  TARGET_EFFECT_STATUSES,
  DEFAULT_OPTIONS
} = require('../../platform/actions');
const diagHelpers = require('./status_diagnostic_helpers.node');

const OUT_DIR = path.join(__dirname, 'out');
const RESULT_FILE = path.join(OUT_DIR, 'phase2b3_6_2_unit.result.json');
const T0 = Date.now();
const checks = [];
const unhandled = [];

process.on('unhandledRejection', function (reason) {
  unhandled.push(String(reason && reason.stack ? reason.stack : reason));
});

function check(label, cond, detail) {
  checks.push({ label: label, pass: !!cond, detail: detail === undefined ? null : detail });
  return !!cond;
}

function errInfo(e) {
  return e ? {
    name: e.name,
    code: e.code || null,
    message: e.message,
    underlyingName: e.underlyingName || null,
    underlyingMessage: e.underlyingMessage || null,
    details: e.details || null
  } : null;
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise(function (res, rej) { resolve = res; reject = rej; });
  return { promise: promise, resolve: resolve, reject: reject };
}

async function expectReject(promise) {
  try { await promise; return { rejected: false, error: null }; }
  catch (e) { return { rejected: true, error: e }; }
}

async function waitUntil(fn, timeoutMs, intervalMs) {
  const deadline = Date.now() + (timeoutMs || 1000);
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(intervalMs || 5);
  }
  return !!fn();
}

function fakeScreen(width, height, orientation) {
  return {
    ok: true,
    screen: {
      width: width || 720,
      height: height || 1280,
      orientation: orientation || 'portrait'
    }
  };
}

function makeFakeLogger() {
  const events = [];
  function push(level, message, data) {
    events.push({ level: level, message: message, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) });
  }
  return {
    events: events,
    debug: function (m, d) { push('debug', m, d); },
    info: function (m, d) { push('info', m, d); },
    warn: function (m, d) { push('warn', m, d); },
    error: function (m, d) { push('error', m, d); }
  };
}

async function runCase(name, fn) {
  try {
    await fn();
  } catch (e) {
    check(name + ' completed without exception', false, errInfo(e));
  }
}

async function run() {
  // ---------- Case 1: 正常调用映射 + 参数/边界校验 ----------
  await runCase('basic mapping and validation', async () => {
    const requests = [];
    const backend = {
      name: 'fake',
      dispatch: function (req) {
        requests.push(JSON.parse(JSON.stringify(req)));
        return Promise.resolve(true);
      }
    };
    let screenReads = 0;
    const actions = createActions({
      backend: backend,
      getScreenInfo: function () { screenReads++; return fakeScreen(); },
      defaultTimeoutMs: 1000
    });

    const r1 = await actions.click(10, 20);
    check('click 返回成功结果', r1.ok === true && r1.kind === 'tap' && r1.actionId === 1 && r1.result === true && r1.screen.width === 720, r1);
    await actions.longClick(11, 21);
    await actions.press(12, 22, 350);
    await actions.swipe(1, 2, 3, 4, 250);
    await actions.gesture([{ x: 5, y: 6 }, { x: 7, y: 8 }], 120, { delayMs: 30 });
    await actions.gestures([
      { points: [{ x: 1, y: 2 }], durationMs: 40 },
      { points: [{ x: 3, y: 4 }, { x: 5, y: 6 }], durationMs: 50, delayMs: 10 }
    ]);
    await actions.globalAction('BACK');
    await actions.back();
    await actions.home();

    check('9 个动作全部到达 backend 且顺序正确', requests.length === 9, requests.map(function (r) { return r.kind; }));
    check('tap 参数映射正确', requests[0].kind === 'tap' && requests[0].x === 10 && requests[0].y === 20, requests[0]);
    check('longPress 参数映射正确', requests[1].kind === 'longPress' && requests[1].x === 11 && requests[1].y === 21, requests[1]);
    check('press 参数映射正确', requests[2].kind === 'press' && requests[2].durationMs === 350, requests[2]);
    check('swipe 参数映射正确', requests[3].kind === 'swipe' && requests[3].x1 === 1 && requests[3].y2 === 4 && requests[3].durationMs === 250, requests[3]);
    check('gesture 参数映射正确', requests[4].kind === 'gesture' && requests[4].points.length === 2 && requests[4].durationMs === 120 && requests[4].delayMs === 30, requests[4]);
    check('gestures 参数映射正确', requests[5].kind === 'gestures' && requests[5].strokes.length === 2 && requests[5].strokes[0].delayMs === 0 && requests[5].strokes[1].delayMs === 10, requests[5]);
    check('globalAction 字符串保留并 trim', requests[6].kind === 'globalAction' && requests[6].action === 'BACK' && requests[7].action === 'back' && requests[8].action === 'home', [requests[6], requests[7], requests[8]]);
    check('每个动作执行前都重新读取屏幕信息', screenReads === 9, { screenReads: screenReads });
    check('所有成功动作后队列 idle', actions.getStatus().idle === true, actions.getStatus());
    const idleStatus = actions.getStatus();
    check('空闲状态 getStatus() 顶层 underlyingSettled=null', idleStatus.idle === true && idleStatus.underlyingSettled === null, idleStatus);

    const beforeInvalid = requests.length;
    const invalidCases = [
      ['click 负坐标 OUT_OF_BOUNDS', actions.click(-1, 0), ERROR_CODES.OUT_OF_BOUNDS],
      ['click x==width OUT_OF_BOUNDS', actions.click(720, 0), ERROR_CODES.OUT_OF_BOUNDS],
      ['click y==height OUT_OF_BOUNDS', actions.click(0, 1280), ERROR_CODES.OUT_OF_BOUNDS],
      ['click 非数字 x INVALID', actions.click('100', 0), ERROR_CODES.INVALID_ARGUMENT],
      ['press duration<=0 INVALID', actions.press(1, 1, 0), ERROR_CODES.INVALID_ARGUMENT],
      ['gesture 空 points INVALID', actions.gesture([], 100), ERROR_CODES.INVALID_ARGUMENT],
      ['gesture delayMs<0 INVALID', actions.gesture([{ x: 1, y: 1 }], 100, { delayMs: -1 }), ERROR_CODES.INVALID_ARGUMENT],
      ['gestures 空 strokes INVALID', actions.gestures([]), ERROR_CODES.INVALID_ARGUMENT],
      ['swipe NaN INVALID', actions.swipe(1, 2, 3, 4, NaN), ERROR_CODES.INVALID_ARGUMENT],
      ['globalAction 空字符串 INVALID', actions.globalAction(''), ERROR_CODES.INVALID_ARGUMENT],
      ['timeoutMs<=0 INVALID', actions.click(1, 2, { timeoutMs: 0 }), ERROR_CODES.INVALID_ARGUMENT],
      ['options 非对象 INVALID', actions.click(1, 2, 'bad'), ERROR_CODES.INVALID_ARGUMENT]
    ];
    for (const item of invalidCases) {
      const r = await expectReject(item[1]);
      check(item[0], r.rejected && r.error && r.error.code === item[2], errInfo(r.error));
    }
    check('校验失败的动作均未到达 backend', requests.length === beforeInvalid, { before: beforeInvalid, after: requests.length });

    const noScreenBackend = { name: 'fake', dispatch: function () { throw new Error('must not be called'); } };
    const noScreen = createActions({
      backend: noScreenBackend,
      getScreenInfo: function () { return { ok: false, errors: ['device failed'], missing: ['screen.width'] }; },
      defaultTimeoutMs: 500
    });
    const rNoScreen = await expectReject(noScreen.click(1, 1));
    check('屏幕信息不可用返回 ACTIONS_SCREEN_UNAVAILABLE', rNoScreen.rejected && rNoScreen.error.code === ERROR_CODES.SCREEN_UNAVAILABLE, errInfo(rNoScreen.error));
  });

  // ---------- Case 2: FIFO 串行化，前一条未完成绝不启动下一条 ----------
  await runCase('serial fifo queue', async () => {
    const pending = [];
    const startedIds = [];
    let active = 0;
    let maxActive = 0;
    const backend = {
      name: 'fake',
      dispatch: function (req, ctx) {
        startedIds.push(ctx.actionId);
        active += 1;
        if (active > maxActive) maxActive = active;
        const d = deferred();
        pending.push(d);
        return d.promise.then(
          function (v) { active -= 1; return v; },
          function (e) { active -= 1; throw e; }
        );
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 1000 });
    const p1 = actions.click(1, 1);
    const p2 = actions.click(2, 2);
    const p3 = actions.click(3, 3);
    await waitUntil(function () { return startedIds.length === 1; }, 300);
    check('只启动第一个动作，后两条排队', startedIds.length === 1 && startedIds[0] === 1 && actions.getStatus().queueLength === 2 && actions.getStatus().inFlight.actionId === 1, actions.getStatus());
    let serialStatus = actions.getStatus();
    check('进行中暴露完整生命周期字段（underlyingSettled=false, cancelRequested/Confirmed=false）', serialStatus.backendState === BACKEND_STATES.BUSY && serialStatus.inFlight && serialStatus.inFlight.underlyingPending === true && serialStatus.inFlight.underlyingSettled === false && serialStatus.inFlight.cancelRequested === false && serialStatus.inFlight.cancelConfirmed === false && serialStatus.inFlight.callerTimedOut === false && serialStatus.inFlight.timedOutAt === null && serialStatus.cancelRequested === false && serialStatus.cancelConfirmed === false, serialStatus);
    check('进行中状态 getStatus() 顶层 underlyingSettled=false', serialStatus.underlyingSettled === false, serialStatus);
    pending[0].resolve(true);
    await waitUntil(function () { return startedIds.length === 2; }, 300);
    check('第一条完成后才启动第二条', startedIds.length === 2 && startedIds[1] === 2, startedIds);
    pending[1].resolve(true);
    await waitUntil(function () { return startedIds.length === 3; }, 300);
    check('第二条完成后才启动第三条', startedIds.length === 3 && startedIds[2] === 3, startedIds);
    pending[2].resolve(true);
    const results = await Promise.all([p1, p2, p3]);
    check('三条全部成功且顺序/ID 正确', results.every(function (r) { return r.ok === true; }) && results[0].actionId === 1 && results[1].actionId === 2 && results[2].actionId === 3, results.map(function (r) { return r.actionId; }));
    check('任意时刻 backend 最大并发为 1', maxActive === 1, { maxActive: maxActive });
    check('全部完成后 idle', actions.getStatus().idle === true && actions.getStatus().queueLength === 0, actions.getStatus());
  });

  // ---------- Case 3: 核心验收：in-flight 超时后队列保持锁定 ----------
  await runCase('timeout in flight keeps queue locked', async () => {
    const calls = [];
    let resolveA = null;
    const backend = {
      name: 'fake',
      dispatch: function (req, ctx) {
        calls.push(ctx.actionId);
        if (calls.length === 1) {
          const d = deferred();
          resolveA = d.resolve;
          return d.promise;
        }
        return Promise.resolve(true);
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    const pA = actions.click(10, 10, { timeoutMs: 40 });
    await waitUntil(function () { return calls.length === 1; }, 300);
    const rA = await expectReject(pA);
    check('A 调用方超时返回 ACTIONS_TIMEOUT_IN_FLIGHT', rA.rejected && rA.error.code === ERROR_CODES.TIMEOUT_IN_FLIGHT, errInfo(rA.error));
    check('A 超时错误明确未释放队列且底层仍 pending', rA.error && rA.error.details && rA.error.details.phase === 'in_flight' && rA.error.details.backendDispatched === true && rA.error.details.underlyingPending === true && rA.error.details.underlyingSettled === false && rA.error.details.cancelRequested === false && rA.error.details.cancelConfirmed === false && rA.error.details.queueLocked === true && rA.error.details.queueReleased === false, errInfo(rA.error));

    let st = actions.getStatus();
    check('A 超时后 inFlight 仍占用且 blockedByPending=true', calls.length === 1 && st.blockedByPending === true && st.inFlight && st.inFlight.actionId === 1 && st.inFlight.callerTimedOut === true && st.inFlight.underlyingPending === true && st.inFlight.underlyingSettled === false && st.inFlight.cancelRequested === false && st.inFlight.cancelConfirmed === false && st.queueLength === 0, st);
    check('A 超时占用期间 getStatus() 顶层 underlyingSettled=false', st.underlyingSettled === false, st);
    const timedOutAt1 = st.inFlight ? st.inFlight.timedOutAt : null;
    const timedOutAt1Ms = Date.parse(timedOutAt1);
    await sleep(35);
    const stAfterWait = actions.getStatus();
    const timedOutAt2 = stAfterWait.inFlight ? stAfterWait.inFlight.timedOutAt : null;
    check('timedOutAt 固定为实际超时时刻（两次读取不变、可解析且不晚于当前时间）', typeof timedOutAt1 === 'string' && timedOutAt1 === timedOutAt2 && Number.isFinite(timedOutAt1Ms) && timedOutAt1Ms <= Date.now(), { timedOutAt1: timedOutAt1, timedOutAt2: timedOutAt2, now: new Date().toISOString() });
    check('尚未达到 stuckThresholdMs 时诊断状态为 BACKEND_BUSY 而非 STUCK', stAfterWait.backendState === BACKEND_STATES.BUSY && stAfterWait.stuckDiagnosed === false && typeof stAfterWait.stuckThresholdMs === 'number' && stAfterWait.stuckThresholdMs > 0, { backendState: stAfterWait.backendState, stuckThresholdMs: stAfterWait.stuckThresholdMs, backendElapsedMs: stAfterWait.backendElapsedMs });

    let bSettled = false;
    const pB = actions.click(20, 20, { timeoutMs: 300 }).then(
      function (v) { bSettled = true; return v; },
      function (e) { bSettled = true; throw e; }
    );
    await sleep(35);
    check('A 未 settle 期间 B 只排队、绝不调用 backend', calls.length === 1 && bSettled === false && actions.getStatus().queueLength === 1, { calls: calls, bSettled: bSettled, status: actions.getStatus() });

    resolveA(true);
    const rB = await pB;
    check('A 迟到 resolve 后队列释放，B 才启动并成功', rB.ok === true && rB.actionId === 2 && calls.length === 2 && calls[1] === 2, { rB: rB, calls: calls });
    await actions.whenIdle();
    st = actions.getStatus();
    check('迟到 settle 被记录为 lateSettled，队列恢复空闲', st.idle === true && st.backendState === BACKEND_STATES.IDLE && st.blockedByPending === false && st.counters.timedOutInFlight === 1 && st.counters.lateSettled === 1 && st.lastLateSettle && st.lastLateSettle.lateOutcome === 'resolved_true', st);
    check('底层 settle 并空闲后 getStatus() 顶层 underlyingSettled=null', st.underlyingSettled === null, st);
    check('lastLateSettle 记录 underlyingSettled=true 且 cancel 状态为 false', st.lastLateSettle && st.lastLateSettle.underlyingPending === false && st.lastLateSettle.underlyingSettled === true && st.lastLateSettle.cancelRequested === false && st.lastLateSettle.cancelConfirmed === false && st.lastLateSettle.timedOutAt === timedOutAt1, st.lastLateSettle);
    const historyA = actions.getDiagnostics().history.filter(function (h) { return h.actionId === 1 && h.outcome === 'resolved_true'; })[0];
    check('迟到完成的历史记录生命周期字段完整且 timedOutAt 一致', historyA && historyA.underlyingPending === false && historyA.underlyingSettled === true && historyA.cancelRequested === false && historyA.cancelConfirmed === false && historyA.timedOutAt === timedOutAt1, historyA);
  });

  // ---------- Case 4: queued 期间超时可安全移除 ----------
  await runCase('timeout while queued removes entry safely', async () => {
    const calls = [];
    let resolveA = null;
    const backend = {
      name: 'fake',
      dispatch: function (req, ctx) {
        calls.push(ctx.actionId);
        if (calls.length === 1) {
          const d = deferred();
          resolveA = d.resolve;
          return d.promise;
        }
        return Promise.resolve(true);
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    const pA = actions.click(1, 1, { timeoutMs: 500 });
    await waitUntil(function () { return calls.length === 1; }, 300);
    const pB = actions.click(2, 2, { timeoutMs: 25 });
    const rB = await expectReject(pB);
    check('排队超时返回 ACTIONS_TIMEOUT_QUEUED', rB.rejected && rB.error.code === ERROR_CODES.TIMEOUT_QUEUED, errInfo(rB.error));
    check('排队超时标记未下发 backend', rB.error && rB.error.details && rB.error.details.phase === 'queued' && rB.error.details.backendDispatched === false && rB.error.details.underlyingPending === false && rB.error.details.underlyingSettled === null && rB.error.details.cancelRequested === false && rB.error.details.cancelConfirmed === false && rB.error.details.queueLocked === false && rB.error.details.queueReleased === true, errInfo(rB.error));
    check('排队超时后已从队列移除且 backend 仍只调用 1 次', calls.length === 1 && actions.getStatus().queueLength === 0, actions.getStatus());

    const pC = actions.click(3, 3, { timeoutMs: 500 });
    await sleep(10);
    check('B 已移除，A 未完成时 C 仍不启动', calls.length === 1, { calls: calls, status: actions.getStatus() });
    resolveA(true);
    await pA;
    const rC = await pC;
    check('A 完成后只有 C 被启动，超时的 B 从未下发', rC.ok === true && rC.actionId === 3 && calls.length === 2 && calls[1] === 3, { rC: rC, calls: calls });
  });

  // ---------- Case 5: 迟到 reject / false 均不产生 unhandledRejection，且释放队列 ----------
  await runCase('late rejection and late false release queue', async () => {
    for (const lateValue of ['reject', 'false']) {
      const calls = [];
      let defA = null;
      const backend = {
        name: 'fake',
        dispatch: function (req, ctx) {
          calls.push(ctx.actionId);
          if (calls.length === 1) {
            defA = deferred();
            return defA.promise;
          }
          return Promise.resolve(true);
        }
      };
      const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
      const pA = expectReject(actions.click(1, 1, { timeoutMs: 30 }));
      await waitUntil(function () { return calls.length === 1; }, 300);
      await pA;
      const pB = actions.click(2, 2, { timeoutMs: 500 });
      await sleep(15);
      check('迟到 ' + lateValue + '：A 未 settle 前 B 未下发', calls.length === 1, calls);
      if (lateValue === 'reject') defA.reject(new Error('late boom'));
      else defA.resolve(false);
      const rB = await pB;
      await sleep(20);
      const st = actions.getStatus();
      const expectedOutcome = lateValue === 'reject' ? 'backend_rejected' : 'resolved_false';
      check('迟到 ' + lateValue + '：后 B 成功且队列释放', rB.ok === true && calls.length === 2 && st.idle === true && st.blockedByPending === false, { st: st, calls: calls });
      check('迟到 ' + lateValue + '：记录 lateOutcome=' + expectedOutcome, st.lastLateSettle && st.lastLateSettle.lateOutcome === expectedOutcome, st.lastLateSettle);
    }
  });

  // ---------- Case 6: 后端同步抛错 / false / Promise reject / 非 boolean 的分类与队列继续 ----------
  await runCase('backend error classification and queue continuation', async () => {
    let n = 0;
    const backend = {
      name: 'fake',
      dispatch: function () {
        n += 1;
        if (n === 1) throw new Error('sync boom');
        if (n === 2) return false;
        if (n === 3) return Promise.reject(new Error('async boom'));
        if (n === 4) return 'not-boolean';
        return true;
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    const e1 = await expectReject(actions.click(1, 1));
    check('同步抛错 -> ACTIONS_BACKEND_ERROR 且保留 cause', e1.rejected && e1.error.code === ERROR_CODES.BACKEND_ERROR && /sync boom/.test(e1.error.underlyingMessage || ''), errInfo(e1.error));
    const e2 = await expectReject(actions.click(1, 1));
    check('resolve(false) -> ACTIONS_REJECTED', e2.rejected && e2.error.code === ERROR_CODES.REJECTED, errInfo(e2.error));
    const e3 = await expectReject(actions.click(1, 1));
    check('Promise reject -> ACTIONS_BACKEND_ERROR', e3.rejected && e3.error.code === ERROR_CODES.BACKEND_ERROR && /async boom/.test(e3.error.underlyingMessage || ''), errInfo(e3.error));
    const e4 = await expectReject(actions.click(1, 1));
    check('非 boolean 返回 -> ACTIONS_PROTOCOL_ERROR', e4.rejected && e4.error.code === ERROR_CODES.PROTOCOL_ERROR, errInfo(e4.error));
    const ok5 = await actions.click(1, 1);
    check('前面失败不阻塞队列，后续动作成功', ok5.ok === true && n === 5 && actions.getStatus().idle === true, { n: n, ok5: ok5 });
  });

  // ---------- Case 7: 队列上限 ----------
  await runCase('queue full rejection', async () => {
    const pending = [];
    const backend = {
      name: 'fake',
      dispatch: function () {
        const d = deferred();
        pending.push(d);
        return d.promise;
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, maxQueueSize: 2, defaultTimeoutMs: 1000 });
    const p1 = actions.click(1, 1);
    const p2 = actions.click(2, 2);
    const p3 = actions.click(3, 3);
    await waitUntil(function () { return pending.length === 1; }, 300);
    const e4 = await expectReject(actions.click(4, 4, { timeoutMs: 100 }));
    check('第 3 条等待项超过 maxQueueSize=2 时返回 ACTIONS_QUEUE_FULL', e4.rejected && e4.error.code === ERROR_CODES.QUEUE_FULL && actions.getStatus().queueLength === 2, errInfo(e4.error));
    pending[0].resolve(true);
    await waitUntil(function () { return pending.length === 2; }, 300);
    pending[1].resolve(true);
    await waitUntil(function () { return pending.length === 3; }, 300);
    pending[2].resolve(true);
    const rs = await Promise.all([p1, p2, p3]);
    check('队列内三条最终全部成功', rs.every(function (r) { return r.ok === true; }), rs.map(function (r) { return r.ok; }));
  });

  // ---------- Case 8: 每次执行重新读取屏幕，方向/边界按最新值 ----------
  await runCase('fresh screen read and orientation bounds', async () => {
    let screen = fakeScreen(720, 1280, 'portrait').screen;
    let reads = 0;
    const calls = [];
    const backend = { name: 'fake', dispatch: function (req, ctx) { calls.push({ req: req, screen: ctx.screen }); return true; } };
    const actions = createActions({ backend: backend, getScreenInfo: function () { reads += 1; return { ok: true, screen: screen }; }, defaultTimeoutMs: 500 });
    const r1 = await actions.click(700, 1200);
    check('竖屏 720x1280 内坐标成功且 screen 快照正确', r1.ok === true && r1.screen.width === 720 && r1.screen.height === 1280 && r1.screen.orientation === 'portrait' && reads === 1, { r1: r1, reads: reads });
    screen = fakeScreen(1280, 720, 'landscape').screen;
    const r2 = await actions.click(900, 100);
    check('旋转后按新屏幕 1280x720 校验并通过', r2.ok === true && r2.screen.width === 1280 && r2.screen.height === 720 && r2.screen.orientation === 'landscape' && reads === 2, { r2: r2, reads: reads });
    const e3 = await expectReject(actions.click(1280, 100));
    check('横屏下 x==1280 越界返回 OUT_OF_BOUNDS 并带当前屏幕', e3.rejected && e3.error.code === ERROR_CODES.OUT_OF_BOUNDS && e3.error.details.screen.width === 1280 && reads === 3, { e: errInfo(e3.error), reads: reads });
    check('越界动作未到达 backend', calls.length === 2, calls.length);
  });

  // ---------- Case 9: accessibility 默认后端映射（不加载真实模块） ----------
  await runCase('accessibility backend mapping', async () => {
    const calls = [];
    class FakeStroke {
      constructor(points, durationMs, delayMs) {
        this.points = points; this.durationMs = durationMs; this.delayMs = delayMs;
      }
    }
    const fakeModule = {
      StrokeDescription: FakeStroke,
      click: function (x, y) { calls.push(['click', x, y]); return Promise.resolve(true); },
      longClick: function (x, y) { calls.push(['longClick', x, y]); return Promise.resolve(true); },
      press: function (x, y, d) { calls.push(['press', x, y, d]); return Promise.resolve(true); },
      swipe: function (x1, y1, x2, y2, d) { calls.push(['swipe', x1, y1, x2, y2, d]); return Promise.resolve(true); },
      performGesture: function (points, d, delay) { calls.push(['performGesture', points, d, delay]); return Promise.resolve(true); },
      performGestures: function (strokes) { calls.push(['performGestures', strokes]); return Promise.resolve(true); },
      performGlobalAction: function (action) { calls.push(['performGlobalAction', action]); return action === 'home'; }
    };
    let loads = 0;
    const backend = createAccessibilityBackend({ loadModule: function () { loads += 1; return fakeModule; } });
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    check('构造默认 accessibility 后端时不加载模块、不执行输入', loads === 0, { loads: loads });

    await actions.click(1, 2);
    await actions.longClick(3, 4);
    await actions.press(5, 6, 70);
    await actions.swipe(1, 2, 3, 4, 80);
    await actions.gesture([{ x: 1, y: 1 }, { x: 2, y: 2 }], 90, { delayMs: 5 });
    await actions.gestures([{ points: [{ x: 1, y: 1 }], durationMs: 30, delayMs: 7 }]);
    const rHome = await actions.home();
    const eBackFalse = await expectReject(actions.back());

    check('accessibility.click/longClick/press 映射正确', calls[0][0] === 'click' && calls[0][1] === 1 && calls[0][2] === 2 && calls[1][0] === 'longClick' && calls[1][1] === 3 && calls[1][2] === 4 && calls[2][0] === 'press' && calls[2][3] === 70, calls.slice(0, 3));
    check('accessibility.swipe 映射正确', calls[3][0] === 'swipe' && calls[3][5] === 80, calls[3]);
    check('accessibility.performGesture 映射正确', calls[4][0] === 'performGesture' && calls[4][1].length === 2 && calls[4][2] === 90 && calls[4][3] === 5, calls[4]);
    check('accessibility.performGestures 使用 StrokeDescription 构造并传递', calls[5][0] === 'performGestures' && calls[5][1].length === 1 && calls[5][1][0] instanceof FakeStroke && calls[5][1][0].durationMs === 30 && calls[5][1][0].delayMs === 7, calls[5][1][0]);
    check('globalAction 映射到 performGlobalAction；home=true 成功，back=false 被拒', calls[6][0] === 'performGlobalAction' && calls[6][1] === 'home' && rHome.ok === true && eBackFalse.rejected && eBackFalse.error.code === ERROR_CODES.REJECTED && calls[7][1] === 'back', { calls: calls.slice(6), e: errInfo(eBackFalse.error) });
    check('每次 dispatch 延迟加载一次模块', loads === 8, { loads: loads });

    const noModuleActions = createActions({
      backend: createAccessibilityBackend({ loadModule: function () { throw new Error('Cannot find module accessibility'); } }),
      getScreenInfo: function () { return fakeScreen(); },
      defaultTimeoutMs: 500
    });
    const eNoMod = await expectReject(noModuleActions.click(1, 1));
    check('模块加载失败 -> ACTIONS_MODULE_UNAVAILABLE', eNoMod.rejected && eNoMod.error.code === ERROR_CODES.MODULE_UNAVAILABLE, errInfo(eNoMod.error));

    const missingFnActions = createActions({
      backend: createAccessibilityBackend({ loadModule: function () { return { click: function () { return true; } }; } }),
      getScreenInfo: function () { return fakeScreen(); },
      defaultTimeoutMs: 500
    });
    const eNoFn = await expectReject(missingFnActions.swipe(1, 1, 2, 2, 10));
    check('缺少导出函数 -> ACTIONS_BACKEND_UNAVAILABLE', eNoFn.rejected && eNoFn.error.code === ERROR_CODES.BACKEND_UNAVAILABLE, errInfo(eNoFn.error));

    const missingStrokeActions = createActions({
      backend: createAccessibilityBackend({ loadModule: function () { return { performGestures: function () { return true; } }; } }),
      getScreenInfo: function () { return fakeScreen(); },
      defaultTimeoutMs: 500
    });
    const eNoStroke = await expectReject(missingStrokeActions.gestures([{ points: [{ x: 1, y: 1 }], durationMs: 20 }]));
    check('缺少 StrokeDescription 构造器 -> ACTIONS_BACKEND_UNAVAILABLE', eNoStroke.rejected && eNoStroke.error.code === ERROR_CODES.BACKEND_UNAVAILABLE, errInfo(eNoStroke.error));
  });

  // ---------- Case 10: 日志、历史上限、whenIdle ----------
  await runCase('logger history and whenIdle', async () => {
    const logger = makeFakeLogger();
    let pendingDef = null;
    let callCount = 0;
    const backend = {
      name: 'fake',
      dispatch: function () {
        callCount += 1;
        if (callCount === 1) {
          pendingDef = deferred();
          return pendingDef.promise;
        }
        return Promise.resolve(true);
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, logger: logger, maxHistory: 3, defaultTimeoutMs: 500 });
    const p1 = actions.click(1, 1, { timeoutMs: 30 });
    await waitUntil(function () { return callCount === 1; }, 300);
    const e1 = await expectReject(p1);
    check('带 logger 时超时错误仍正确返回', e1.rejected && e1.error.code === ERROR_CODES.TIMEOUT_IN_FLIGHT, errInfo(e1.error));
    pendingDef.resolve(true);
    await actions.whenIdle();
    for (let i = 0; i < 4; i++) await actions.click(2, 2);
    await actions.whenIdle();
    const diag = actions.getDiagnostics();
    check('历史记录有界为 maxHistory=3 且 lastAction 是最后一条', diag.history.length === 3 && diag.status.lastAction && diag.status.lastAction.actionId === 5, diag.history.map(function (h) { return h.actionId; }));
    const messages = logger.events.map(function (e) { return e.level + ':' + e.message; });
    check('logger 收到 enqueue/start/success/timeout_in_flight/late_settle 事件', messages.some(function (m) { return m.indexOf('action_enqueued') >= 0; }) && messages.some(function (m) { return m.indexOf('action_started') >= 0; }) && messages.some(function (m) { return m.indexOf('action_succeeded') >= 0; }) && messages.some(function (m) { return m.indexOf('timeout_in_flight') >= 0; }) && messages.some(function (m) { return m.indexOf('late_settle') >= 0; }), messages);

    let idleResolved = false;
    let idleDef = null;
    const pendingActions = createActions({
      backend: { name: 'fake', dispatch: function () { idleDef = deferred(); return idleDef.promise; } },
      getScreenInfo: function () { return fakeScreen(); },
      defaultTimeoutMs: 500
    });
    const p = pendingActions.click(1, 1);
    const idleP = pendingActions.whenIdle().then(function () { idleResolved = true; });
    await sleep(10);
    check('whenIdle 在有进行中动作时不提前 resolve', idleResolved === false, { idleResolved: idleResolved });
    idleDef.resolve(true);
    await p;
    await idleP;
    check('whenIdle 在队列清空后 resolve', idleResolved === true, { idleResolved: idleResolved });
  });

  // ---------- Case 11: 无障碍权限/服务不可用错误分类，保留原始错误且不误分类 ----------
  await runCase('accessibility permission and service unavailable classification', async () => {
    const samples = [
      {
        label: 'Bot.js requiresService() 精确错误',
        error: new Error('accessibility service is not enabled'),
        expectedCode: ERROR_CODES.PERMISSION_DENIED,
        isPermission: true
      },
      {
        label: 'accessibility service not connected',
        error: new Error('Accessibility service not connected'),
        expectedCode: ERROR_CODES.PERMISSION_DENIED,
        isPermission: true
      },
      {
        label: 'SecurityException BIND_ACCESSIBILITY_SERVICE',
        error: new Error('java.lang.SecurityException: Permission Denial: requires android.permission.BIND_ACCESSIBILITY_SERVICE'),
        expectedCode: ERROR_CODES.PERMISSION_DENIED,
        isPermission: true
      },
      {
        label: '泛化 Permission denied（无无障碍上下文，不得误分类）',
        error: new Error('Permission denied'),
        expectedCode: ERROR_CODES.BACKEND_ERROR,
        isPermission: false
      },
      {
        label: '无关后端错误（不得误分类）',
        error: new Error('unexpected I/O failure'),
        expectedCode: ERROR_CODES.BACKEND_ERROR,
        isPermission: false
      }
    ];
    let idx = 0;
    const backend = {
      name: 'fake',
      dispatch: function () {
        if (idx < samples.length) {
          const err = samples[idx].error;
          idx += 1;
          throw err;
        }
        return true;
      }
    };
    const actions = createActions({ backend: backend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    for (let i = 0; i < samples.length; i += 1) {
      const sample = samples[i];
      const r = await expectReject(actions.click(1, 1));
      const info = errInfo(r.error);
      check(
        sample.label + ' -> ' + sample.expectedCode + ' 且保留 cause/原始消息',
        r.rejected && r.error && r.error.code === sample.expectedCode && r.error.cause === sample.error && (r.error.underlyingMessage || '').indexOf(sample.error.message) >= 0,
        info
      );
      if (sample.isPermission) {
        check(
          sample.label + ' 分类详情明确记录原始信息',
          r.error && r.error.details && r.error.details.classification === 'accessibility_permission_or_service_unavailable' && typeof r.error.details.matchedRule === 'string' && r.error.details.originalMessage === sample.error.message,
          r.error ? r.error.details : null
        );
      } else {
        check(sample.label + ' 不附带权限分类详情', r.error && r.error.details === null, r.error ? r.error.details : null);
      }
    }
    const ok = await actions.click(1, 1);
    check('权限/后端错误后队列继续可用并最终空闲', ok.ok === true && actions.getStatus().idle === true && actions.getStatus().backendState === BACKEND_STATES.IDLE, { ok: ok, status: actions.getStatus() });
  });

  // ---------- Case 12: BACKEND_BUSY / BACKEND_STUCK 诊断阈值只诊断、不自动释放队列 ----------
  await runCase('backend busy stuck diagnostics and stuckThresholdMs validation', async () => {
    const invalidValues = [0, -1, NaN, Infinity, '100'];
    for (let i = 0; i < invalidValues.length; i += 1) {
      let threw = false;
      let message = '';
      try {
        createActions({
          backend: { name: 'fake', dispatch: function () { return true; } },
          getScreenInfo: function () { return fakeScreen(); },
          stuckThresholdMs: invalidValues[i]
        });
      } catch (e) {
        threw = e instanceof TypeError && /stuckThresholdMs/.test(e.message);
        message = e && e.message ? e.message : String(e);
      }
      check('stuckThresholdMs 非法值 ' + String(invalidValues[i]) + ' 被拒绝', threw, message);
    }

    const defaultActions = createActions({
      backend: { name: 'fake', dispatch: function () { return true; } },
      getScreenInfo: function () { return fakeScreen(); }
    });
    const defaultStatus = defaultActions.getStatus();
    check('默认 stuckThresholdMs=30000 且初始为 BACKEND_IDLE', defaultStatus.stuckThresholdMs === DEFAULT_OPTIONS.stuckThresholdMs && defaultStatus.stuckThresholdMs === 30000 && defaultStatus.backendState === BACKEND_STATES.IDLE && defaultStatus.stuckDiagnosed === false && defaultActions.getDiagnostics().config.stuckThresholdMs === 30000, defaultStatus);

    let calls = 0;
    let resolveA = null;
    const backend = {
      name: 'fake',
      dispatch: function (req, ctx) {
        calls += 1;
        if (calls === 1) {
          const d = deferred();
          resolveA = d.resolve;
          return d.promise;
        }
        return Promise.resolve(true);
      }
    };
    const actions = createActions({
      backend: backend,
      getScreenInfo: function () { return fakeScreen(); },
      defaultTimeoutMs: 500,
      stuckThresholdMs: 200
    });
    const pA = actions.click(10, 10, { timeoutMs: 30 });
    await waitUntil(function () { return calls === 1; }, 300);
    const rA = await expectReject(pA);
    check('A 超时返回 TIMEOUT_IN_FLIGHT（用于后续 STUCK 诊断测试）', rA.rejected && rA.error.code === ERROR_CODES.TIMEOUT_IN_FLIGHT, errInfo(rA.error));
    const stInitial = actions.getStatus();
    check('超时后尚未达到 stuckThresholdMs 时为 BACKEND_BUSY', stInitial.backendState === BACKEND_STATES.BUSY && stInitial.stuckDiagnosed === false && stInitial.blockedByPending === true && stInitial.inFlight && stInitial.inFlight.actionId === 1, stInitial);

    let bSettled = false;
    const pB = actions.click(20, 20, { timeoutMs: 500 }).then(
      function (v) { bSettled = true; return v; },
      function (e) { bSettled = true; throw e; }
    );
    const reachedStuck = await waitUntil(function () { return actions.getStatus().backendState === BACKEND_STATES.STUCK; }, 1000, 10);
    const stStuck = actions.getStatus();
    check('调用方已超时且后端执行达到 stuckThresholdMs 后诊断 BACKEND_STUCK', reachedStuck && stStuck.backendState === BACKEND_STATES.STUCK && stStuck.stuckDiagnosed === true && stStuck.inFlight && stStuck.inFlight.underlyingSettled === false && stStuck.inFlight.callerTimedOut === true && stStuck.backendElapsedMs >= stStuck.stuckThresholdMs, stStuck);
    check('BACKEND_STUCK 仅诊断：队列仍锁定、B 未下发、不伪造取消', calls === 1 && bSettled === false && stStuck.queueLength === 1 && stStuck.blockedByPending === true && stStuck.inFlight.cancelRequested === false && stStuck.inFlight.cancelConfirmed === false && stStuck.inFlight.underlyingPending === true, { stStuck: stStuck, calls: calls, bSettled: bSettled });
    await sleep(30);
    check('达到阈值后等待仍不自动释放队列', calls === 1 && bSettled === false && actions.getStatus().backendState === BACKEND_STATES.STUCK, { calls: calls, bSettled: bSettled, status: actions.getStatus() });

    resolveA(true);
    const rB = await pB;
    await actions.whenIdle();
    const stFinal = actions.getStatus();
    check('底层 settle 后才释放队列并恢复 BACKEND_IDLE', rB.ok === true && calls === 2 && stFinal.idle === true && stFinal.backendState === BACKEND_STATES.IDLE && stFinal.stuckDiagnosed === false && stFinal.counters.lateSettled === 1, { rB: rB, calls: calls, stFinal: stFinal });
  });

  // ---------- Case 13: Phase 2B.3.6.2 结果语义：后端完成 != 目标 UI 效果确认 ----------
  await runCase('phase 2B.3.6.2 result semantics', async () => {
    const allKinds = [];
    const trueBackend = {
      name: 'fake',
      dispatch: function (req) { allKinds.push(req.kind); return Promise.resolve(true); }
    };
    const allActions = createActions({ backend: trueBackend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    const results = [
      await allActions.click(1, 1),
      await allActions.longClick(1, 1),
      await allActions.press(1, 1, 50),
      await allActions.swipe(1, 1, 2, 2, 50),
      await allActions.gesture([{ x: 1, y: 1 }, { x: 2, y: 2 }], 50),
      await allActions.gestures([{ points: [{ x: 1, y: 1 }], durationMs: 50 }]),
      await allActions.globalAction('home'),
      await allActions.back(),
      await allActions.home()
    ];
    check('全部 9 种动作成功结果均显式标记 backendCompleted + targetEffect UNVERIFIED',
      results.length === 9 && results.every(function (r) {
        return r.ok === true && r.result === true &&
          r.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.COMPLETED &&
          r.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
          r.targetEffectStatus !== TARGET_EFFECT_STATUSES.CONFIRMED &&
          r.targetEffectConfirmed === undefined;
      }), results.map(function (r) { return { kind: r.kind, ok: r.ok, result: r.result, b: r.backendCompletionStatus, t: r.targetEffectStatus }; }));
    const allSt = allActions.getStatus();
    check('成功计数只统计后端 resolved_true，targetEffectConfirmed 始终为 0',
      allSt.counters.enqueued === 9 && allSt.counters.started === 9 && allSt.counters.succeeded === 9 &&
        allSt.counters.failed === 0 && allSt.counters.targetEffectConfirmed === 0 &&
        allSt.lastAction && allSt.lastAction.outcome === 'resolved_true' &&
        allSt.lastAction.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.COMPLETED &&
        allSt.lastAction.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      allSt.counters);

    // true / false / reject / sync throw / protocol error / preflight error 的语义矩阵
    let n = 0;
    let screenEnabled = true;
    const matrixBackend = {
      name: 'fake',
      dispatch: function () {
        n += 1;
        if (n === 1) return Promise.resolve(true);
        if (n === 2) return Promise.resolve(false);
        if (n === 3) return Promise.reject(new Error('matrix reject'));
        if (n === 4) throw new Error('matrix sync');
        return 'not-boolean';
      }
    };
    const matrixActions = createActions({
      backend: matrixBackend,
      getScreenInfo: function () { return screenEnabled ? fakeScreen() : { ok: false, errors: ['screen unavailable'] }; },
      defaultTimeoutMs: 500
    });
    const rTrue = await matrixActions.click(1, 1);
    check('矩阵 resolved_true：ok/result 兼容且显式语义无矛盾',
      rTrue.ok === true && rTrue.result === true &&
        rTrue.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.COMPLETED &&
        rTrue.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      rTrue);
    const eFalse = await expectReject(matrixActions.click(1, 1));
    let hist = matrixActions.getDiagnostics().history;
    let rec = hist[hist.length - 1];
    check('矩阵 resolved_false：REJECTED 且后端 COMPLETED / 目标 UNVERIFIED',
      eFalse.rejected && eFalse.error.code === ERROR_CODES.REJECTED &&
        rec.outcome === 'resolved_false' && rec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.COMPLETED &&
        rec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      rec);
    const eReject = await expectReject(matrixActions.click(1, 1));
    hist = matrixActions.getDiagnostics().history; rec = hist[hist.length - 1];
    check('矩阵 Promise reject：BACKEND_ERROR 且后端 FAILED / 目标 UNVERIFIED',
      eReject.rejected && eReject.error.code === ERROR_CODES.BACKEND_ERROR &&
        rec.outcome === 'backend_rejected' && rec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.FAILED &&
        rec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      rec);
    const eSync = await expectReject(matrixActions.click(1, 1));
    hist = matrixActions.getDiagnostics().history; rec = hist[hist.length - 1];
    check('矩阵同步抛错：BACKEND_ERROR 且后端 FAILED / 目标 UNVERIFIED',
      eSync.rejected && eSync.error.code === ERROR_CODES.BACKEND_ERROR &&
        rec.outcome === 'backend_sync_error' && rec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.FAILED &&
        rec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      rec);
    const eProto = await expectReject(matrixActions.click(1, 1));
    hist = matrixActions.getDiagnostics().history; rec = hist[hist.length - 1];
    check('矩阵非 boolean：PROTOCOL_ERROR 且后端 FAILED / 目标 UNVERIFIED',
      eProto.rejected && eProto.error.code === ERROR_CODES.PROTOCOL_ERROR &&
        rec.outcome === 'protocol_error' && rec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.FAILED &&
        rec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      rec);
    screenEnabled = false;
    const ePreflight = await expectReject(matrixActions.click(1, 1));
    hist = matrixActions.getDiagnostics().history; rec = hist[hist.length - 1];
    check('矩阵 preflight 失败：未下发后端的 NOT_DISPATCHED / 目标 UNVERIFIED',
      ePreflight.rejected && ePreflight.error.code === ERROR_CODES.SCREEN_UNAVAILABLE &&
        rec.outcome === 'preflight_error' && rec.backendDispatched === false &&
        rec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.NOT_DISPATCHED &&
        rec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      rec);
    const matrixSt = matrixActions.getStatus();
    check('矩阵结束后 succeeded=1/failed=5/targetEffectConfirmed=0，无目标效果被伪造成成功',
      matrixSt.counters.succeeded === 1 && matrixSt.counters.failed === 5 && matrixSt.counters.targetEffectConfirmed === 0,
      matrixSt.counters);

    // 超时语义：queued NOT_DISPATCHED；in-flight PENDING；迟到 settle 后 COMPLETED/FAILED + UNVERIFIED
    const timeoutCalls = [];
    let resolveSlow = null;
    const timeoutBackend = {
      name: 'fake',
      dispatch: function (req, ctx) {
        timeoutCalls.push(ctx.actionId);
        if (timeoutCalls.length === 1) {
          const d = deferred();
          resolveSlow = d.resolve;
          return d.promise;
        }
        return Promise.resolve(true);
      }
    };
    const timeoutActions = createActions({ backend: timeoutBackend, getScreenInfo: function () { return fakeScreen(); }, defaultTimeoutMs: 500 });
    const pSlow = expectReject(timeoutActions.click(5, 5, { timeoutMs: 30 }));
    await waitUntil(function () { return timeoutCalls.length === 1; }, 300);
    const pQueued = expectReject(timeoutActions.click(6, 6, { timeoutMs: 15 }));
    const queuedErr = await pQueued;
    let timeoutHist = timeoutActions.getDiagnostics().history;
    let queuedRec = timeoutHist.filter(function (h) { return h.actionId === 2 && h.outcome === 'timeout_queued'; })[0];
    check('queued 超时语义：NOT_DISPATCHED + UNVERIFIED，错误 details 一致',
      queuedErr.rejected && queuedErr.error.code === ERROR_CODES.TIMEOUT_QUEUED &&
        queuedErr.error.details.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.NOT_DISPATCHED &&
        queuedErr.error.details.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
        queuedRec && queuedRec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.NOT_DISPATCHED &&
        queuedRec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED,
      { err: errInfo(queuedErr.error), rec: queuedRec });
    const slowErr = await pSlow;
    const timeoutStatus = timeoutActions.getStatus();
    const slowErrorRec = timeoutActions.getDiagnostics().history.filter(function (h) { return h.actionId === 1 && h.outcome === 'timeout_in_flight'; })[0];
    check('in-flight 超时语义：状态/历史/错误 details 均为 PENDING + UNVERIFIED，队列仍锁定',
      slowErr.rejected && slowErr.error.code === ERROR_CODES.TIMEOUT_IN_FLIGHT &&
        slowErr.error.details.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.PENDING &&
        slowErr.error.details.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
        timeoutStatus.inFlight && timeoutStatus.inFlight.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.PENDING &&
        timeoutStatus.inFlight.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
        slowErrorRec && slowErrorRec.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.PENDING &&
        slowErrorRec.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
        timeoutStatus.blockedByPending === true && timeoutStatus.inFlight.underlyingSettled === false,
      { status: timeoutStatus.inFlight, rec: slowErrorRec });
    resolveSlow(true);
    await timeoutActions.whenIdle();
    const settledStatus = timeoutActions.getStatus();
    check('迟到 settle 后语义：lateSettle/history 为 COMPLETED + UNVERIFIED，targetEffectConfirmed 仍 0',
      settledStatus.lastLateSettle && settledStatus.lastLateSettle.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.COMPLETED &&
        settledStatus.lastLateSettle.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
        settledStatus.lastAction && settledStatus.lastAction.actionId === 1 && settledStatus.lastAction.outcome === 'resolved_true' &&
        settledStatus.lastAction.backendCompletionStatus === BACKEND_COMPLETION_STATUSES.COMPLETED &&
        settledStatus.lastAction.targetEffectStatus === TARGET_EFFECT_STATUSES.UNVERIFIED &&
        settledStatus.counters.targetEffectConfirmed === 0,
      { lastLateSettle: settledStatus.lastLateSettle, lastAction: settledStatus.lastAction, counters: settledStatus.counters });
  });

  // ---------- Case 14: Phase 2B.3.6.2 诊断检查器 null/undefined/对象三态展示修复 ----------
  await runCase('phase 2B.3.6.2 status diagnostic helper', async () => {
    const nullCheck = diagHelpers.buildNullCheck('inFlight_is_null', null);
    check('诊断 null：PASS 且 actual 必须是 null（不是 "present"）',
      nullCheck.result === 'PASS' && nullCheck.actual === null && nullCheck.actualType === 'null',
      nullCheck);
    const undefinedCheck = diagHelpers.buildNullCheck('inFlight_is_null', undefined);
    check('诊断 undefined：FAIL 且 actual 与 null 可区分',
      undefinedCheck.result === 'FAIL' && undefinedCheck.actual === 'undefined' &&
        undefinedCheck.actualType === 'undefined' && undefinedCheck.actual !== null,
      undefinedCheck);
    const objectCheck = diagHelpers.buildNullCheck('inFlight_is_null', { actionId: 7, kind: 'tap' });
    check('诊断对象：FAIL 且 actual 显示对象存在及关键字段',
      objectCheck.result === 'FAIL' && objectCheck.actual && objectCheck.actual.present === true &&
        objectCheck.actual.type === 'object' && objectCheck.actual.actionId === 7 && objectCheck.actual.kind === 'tap' &&
        objectCheck.actualType === 'object',
      objectCheck);
    const matrix = [null, undefined, {}, { actionId: 1, kind: 'tap' }];
    const consistent = matrix.every(function (v) {
      const c = diagHelpers.buildNullCheck('x', v);
      return (c.result === 'PASS') === (v === null) &&
        (c.result === 'PASS') === (c.actualType === 'null' && c.actual === null);
    });
    check('诊断 PASS 与 actual 在所有三态下严格一致', consistent, matrix.map(function (v) { return diagHelpers.buildNullCheck('x', v); }));

    const sIdle = { inFlight: null, lastAction: null };
    const idleInFlight = diagHelpers.checkStatusInFlightNull(sIdle);
    const idleLastAction = diagHelpers.checkStatusLastActionNull(sIdle);
    check('status.inFlight=null / lastAction=null 时 PASS 且 actual 均为 null',
      idleInFlight.result === 'PASS' && idleInFlight.actual === null &&
        idleLastAction.result === 'PASS' && idleLastAction.actual === null,
      { inFlight: idleInFlight, lastAction: idleLastAction });
    const sMissing = {};
    const missingInFlight = diagHelpers.checkStatusInFlightNull(sMissing);
    const missingLastAction = diagHelpers.checkStatusLastActionNull(sMissing);
    check('status 字段缺失（undefined）时 FAIL 且 actual="undefined"，不与 null 混淆',
      missingInFlight.result === 'FAIL' && missingInFlight.actual === 'undefined' &&
        missingLastAction.result === 'FAIL' && missingLastAction.actual === 'undefined',
      { inFlight: missingInFlight, lastAction: missingLastAction });
    const sBusy = { inFlight: { actionId: 3, kind: 'tap' }, lastAction: { actionId: 2, outcome: 'resolved_true' } };
    const busyInFlight = diagHelpers.checkStatusInFlightNull(sBusy);
    const busyLastAction = diagHelpers.checkStatusLastActionNull(sBusy);
    check('status.inFlight/lastAction 为对象时 FAIL 且 actual 显示对象存在',
      busyInFlight.result === 'FAIL' && busyInFlight.actual && busyInFlight.actual.present === true &&
        busyInFlight.actual.actionId === 3 && busyInFlight.actual.kind === 'tap' &&
        busyLastAction.result === 'FAIL' && busyLastAction.actual && busyLastAction.actual.present === true,
      { inFlight: busyInFlight, lastAction: busyLastAction });

    const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'main.node.js'), 'utf8');
    check('main.node.js 未接入 Actions（无 platform/actions 或 createActions 引用）',
      !/platform\/actions|createActions/.test(mainSrc),
      { containsPlatformActions: /platform\/actions/.test(mainSrc), containsCreateActions: /createActions/.test(mainSrc) });
  });

  await sleep(60);
  check('全程没有 unhandledRejection', unhandled.length === 0, unhandled);

  const passed = checks.filter(function (c) { return c.pass; }).length;
  const failed = checks.length - passed;
  const out = {
    phase: '2B.3.6.2',
    phaseBase: '2B.3.2.2',
    kind: 'local-unit-fake-backend',
    generatedAt: new Date().toISOString(),
    runtime: {
      node: process.version,
      v8: process.versions.v8,
      platform: process.platform,
      arch: process.arch
    },
    durationMs: Date.now() - T0,
    passed: passed,
    failed: failed,
    total: checks.length,
    unhandledRejections: unhandled,
    checks: checks
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(RESULT_FILE, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log('phase2b3_6_2 unit passed=' + passed + ' failed=' + failed + ' total=' + checks.length + ' node=' + process.version + ' -> ' + RESULT_FILE);
  process.exitCode = failed === 0 ? 0 : 1;
}

run().catch(function (e) {
  const passed = checks.filter(function (c) { return c.pass; }).length;
  const failed = checks.filter(function (c) { return !c.pass; }).length + 1;
  const out = {
    phase: '2B.3.6.2',
    phaseBase: '2B.3.2.2',
    kind: 'local-unit-fake-backend',
    generatedAt: new Date().toISOString(),
    runtime: {
      node: process.version,
      v8: process.versions.v8,
      platform: process.platform,
      arch: process.arch
    },
    durationMs: Date.now() - T0,
    passed: passed,
    failed: failed,
    total: checks.length + 1,
    fatalError: String(e && e.stack ? e.stack : e),
    checks: checks,
    unhandledRejections: unhandled
  };
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(RESULT_FILE, JSON.stringify(out, null, 2) + '\n', 'utf8');
  } catch (_) {}
  console.error('phase2b3_6_2 unit FATAL: ' + (e && e.stack ? e.stack : e));
  process.exitCode = 1;
});