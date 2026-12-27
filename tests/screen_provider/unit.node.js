'use strict';

/**
 * Phase 2B.1 ScreenProvider 本地逻辑单测（使用注入替身，仅用于补充验证状态机/并发/超时/迟到清理逻辑）。
 * 注意：本测试不能替代真实设备 MediaProjection 测试；真实系统授权生命周期由 T1-T8 设备测试验证。
 */

const fs = require('fs');
const path = require('path');
const {
  createScreenProvider,
  ScreenProviderError,
  STATES,
  ERROR_CODES
} = require('../../platform/screen-provider');

const OUT_DIR = path.join(__dirname, 'out');
const RESULT_FILE = path.join(OUT_DIR, 'unit.result.json');
const PROGRESS_FILE = path.join(OUT_DIR, 'unit.progress.log');
const T0 = Date.now();
const checks = [];
const unhandled = [];
const logs = [];

process.on('unhandledRejection', function (reason) {
  unhandled.push(String(reason && reason.stack ? reason.stack : reason));
});

function check(label, cond, detail) {
  checks.push({ label: label, pass: !!cond, detail: detail === undefined ? null : detail });
  return !!cond;
}
function log(step, data) {
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.appendFileSync(PROGRESS_FILE, JSON.stringify({ t: new Date().toISOString(), ms: Date.now() - T0, step: step, data: data === undefined ? null : data }) + '\n');
  } catch (_) {}
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function errInfo(e) {
  return e ? {
    name: e.name, code: e.code || null, message: e.message,
    underlyingName: e.underlyingName || null, underlyingMessage: e.underlyingMessage || null,
    details: e.details || null
  } : null;
}
async function expectReject(promise) {
  try { await promise; return { rejected: false, error: null }; }
  catch (e) { return { rejected: true, error: e }; }
}
async function waitUntil(fn, timeoutMs, intervalMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(intervalMs || 5);
  }
  return fn();
}

class ScreenCaptureRequestError extends Error {
  constructor(message) { super(message); this.name = 'ScreenCaptureRequestError'; }
}

function makeFakeEnv(options) {
  const o = options || {};
  const state = {
    requested: false,
    pending: false,
    dialogClosed: false,
    dialogAppearAt: 0,
    dialogAppearAfterMs: o.dialogAppearAfterMs || 0,
    resolveOnAllowClick: o.resolveOnAllowClick !== false,
    requests: 0,
    clickAllowCount: 0,
    clickCancelCount: 0,
    stopCalls: 0,
    released: false,
    stopFailuresRemaining: o.stopFailures || 0,
    onAllowClick: null,
    onCancelClick: null
  };
  let pendingResolve = null;
  let pendingReject = null;
  const fakeImage = { width: 720, height: 1280, _tag: 'fake-image-' + Math.random() };

  function isDialogVisible() {
    return !!(state.pending && !state.dialogClosed && Date.now() >= state.dialogAppearAt);
  }
  function makeCapturer() {
    return {
      constructorName: 'FakeScreenCapturer',
      latestImageOrNull: function () { return state.released ? null : fakeImage; },
      awaitForImageAvailable: function () { return Promise.resolve(true); },
      nextImage: function () { return Promise.resolve(state.released ? null : fakeImage); },
      stop: function () {
        state.stopCalls++;
        if (state.stopFailuresRemaining > 0) {
          state.stopFailuresRemaining--;
          throw new Error('simulated capturer.stop failure #' + state.stopCalls);
        }
        state.released = true;
        state.pending = false;
        return undefined;
      }
    };
  }
  function finishResolve(capturer) {
    const fn = pendingResolve; pendingResolve = null; pendingReject = null;
    state.pending = false; state.dialogClosed = true;
    if (fn) fn(capturer);
  }
  function finishReject(err) {
    const fn = pendingReject; pendingResolve = null; pendingReject = null;
    state.pending = false; state.dialogClosed = true;
    if (fn) fn(err);
  }

  const title = {
    className: 'android.widget.TextView', packageName: 'com.android.systemui', id: 'dialog_title',
    text: '要开始使用Bot.js录制或投射内容吗？', clickable: false, enabled: true,
    boundsInScreen: { left: 98, top: 501, right: 622, bottom: 602, centerX: 360, centerY: 551 }
  };
  const allow = {
    className: 'android.widget.Button', packageName: 'com.android.systemui', id: 'button1',
    text: '立即开始', clickable: true, enabled: true,
    boundsInScreen: { left: 486, top: 783, right: 646, bottom: 879, centerX: 566, centerY: 831 },
    click: async function () {
      if (!isDialogVisible()) return false;
      state.clickAllowCount++;
      state.clicked = 'allow';
      if (typeof state.onAllowClick === 'function') state.onAllowClick();
      if (state.resolveOnAllowClick) finishResolve(makeCapturer());
      return true;
    }
  };
  const cancel = {
    className: 'android.widget.Button', packageName: 'com.android.systemui', id: 'button2',
    text: '取消', clickable: true, enabled: true,
    boundsInScreen: { left: 358, top: 783, right: 486, bottom: 879, centerX: 422, centerY: 831 },
    click: async function () {
      if (!isDialogVisible()) return false;
      state.clickCancelCount++;
      state.clicked = 'cancel';
      if (typeof state.onCancelClick === 'function') state.onCancelClick();
      finishReject(new ScreenCaptureRequestError('code = 0'));
      return true;
    }
  };

  const mp = {
    Orientation: { CURRENT: 0, AUTO: 1, LANDSCAPE: 2, PORTRAIT: 3 },
    ScreenCaptureRequestError: ScreenCaptureRequestError,
    requestScreenCapture: function (reqOpts) {
      state.requests++;
      state.requested = true;
      state.pending = true;
      state.dialogClosed = false;
      state.dialogAppearAt = Date.now() + state.dialogAppearAfterMs;
      state.lastRequestOptions = reqOpts || null;
      return new Promise(function (resolve, reject) {
        pendingResolve = resolve;
        pendingReject = reject;
      });
    }
  };
  const acc = {
    currentPackage: function () { return isDialogVisible() ? 'com.android.systemui' : 'org.botjs.app'; },
    currentActivity: function () { return isDialogVisible() ? 'com.android.systemui.media.MediaProjectionPermissionActivity' : 'org.botjs.app.feature.workspace.MainActivity'; },
    select: function (selector) {
      return {
        firstOrNull: async function () {
          if (!isDialogVisible()) return null;
          if (selector && selector.clickable === true) return allow;
          if (selector && selector.text instanceof RegExp) {
            if (selector.text.test('取消')) return cancel;
            if (selector.text.test(title.text)) return title;
          }
          return null;
        }
      };
    }
  };
  const device = { device: { displayMetrics: { widthPixels: 720, heightPixels: 1280 } } };
  const logger = {
    debug: function (m, e) { logs.push({ level: 'debug', m: m, e: e || null }); },
    info: function (m, e) { logs.push({ level: 'info', m: m, e: e || null }); },
    warn: function (m, e) { logs.push({ level: 'warn', m: m, e: e || null }); },
    error: function (m, e) { logs.push({ level: 'error', m: m, e: e || null }); }
  };
  return {
    state: state, fakeImage: fakeImage, modules: { media_projection: mp, accessibility: acc, device: device },
    logger: logger, isDialogVisible: isDialogVisible, makeCapturer: makeCapturer,
    resolveCapturer: finishResolve, reject: finishReject
  };
}

async function run() {
  try { fs.mkdirSync(OUT_DIR, { recursive: true }); } catch (_) {}
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (_) {}

  // ---------- 1. 正常授权、借用 Image、stop、重复 stop ----------
  {
    const env = makeFakeEnv({});
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5 });
    const res = await p.requestPermission({ timeoutMs: 1000 });
    check('正常授权返回 ok/ACTIVE/sessionId', res.ok === true && res.state === STATES.ACTIVE && typeof res.sessionId === 'string', res);
    const st = p.getStatus();
    check('正常授权状态 ACTIVE / isAuthorized / hasCapturer / !requestPending',
      st.state === STATES.ACTIVE && st.isAuthorized === true && st.hasCapturer === true && st.requestPending === false && st.sessionId === res.sessionId, st);
    check('request 传给 media_projection 的 orientation=AUTO 且未写死屏幕尺寸', env.state.lastRequestOptions && env.state.lastRequestOptions.orientation === 1, env.state.lastRequestOptions);
    const img = await p.getFrame({ timeoutMs: 200 });
    check('getFrame 返回真实借用 Image（同一对象引用）', img === env.fakeImage && img.width === 720 && img.height === 1280, { width: img && img.width, height: img && img.height });
    check('getStatus 快照已冻结且嵌套 lastError 不存在', Object.isFrozen(st) === true && st.lastError === null, { frozen: Object.isFrozen(st) });
    let mutationBlocked = false;
    try { 'use strict'; st.state = 'HACK'; } catch (_) { mutationBlocked = true; }
    check('外部修改状态快照不影响 Provider', p.getStatus().state === STATES.ACTIVE && (mutationBlocked || st.state === STATES.ACTIVE), { mutationBlocked: mutationBlocked, stateNow: p.getStatus().state });
    const stopRes = await p.stop();
    check('stop 成功返回 stoppedSessionId 并回到 IDLE',
      stopRes.ok === true && stopRes.alreadyStopped === false && stopRes.stoppedSessionId === res.sessionId && stopRes.state === STATES.IDLE && p.getStatus().state === STATES.IDLE && p.getStatus().hasCapturer === false && p.getStatus().sessionId === null, stopRes);
    const stopAgain = await p.stop();
    check('重复 stop 安全（alreadyStopped=true）', stopAgain.ok === true && stopAgain.alreadyStopped === true && p.getStatus().state === STATES.IDLE, stopAgain);
    const diag = p.getDiagnostics();
    check('诊断计数：请求1/成功1/当前会话0/stopAttempt2/stopSuccess2',
      diag.permissionRequestCount === 1 && diag.permissionSuccessCount === 1 && diag.activeCapturerSessionCount === 0 && diag.stopAttemptCount === 2 && diag.stopSuccessCount === 2, diag);
    log('case1_done', diag);
  }

  // ---------- 2. 用户拒绝 -> DENIED -> stop 恢复 -> 再授权 ----------
  {
    const env = makeFakeEnv({});
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5 });
    const reqPromise = p.requestPermission({ timeoutMs: 500, autoClick: false });
    await waitUntil(function () { return env.isDialogVisible(); }, 200);
    env.onCancelClick = function () { /* 通过 env.reject 模拟系统拒绝 */ };
    const r = await expectReject((async function () { await sleep(10); env.reject(new ScreenCaptureRequestError('code = 0')); return reqPromise; })());
    const e = r.error;
    check('拒绝请求 reject 为 ScreenProviderError/SCREEN_PERMISSION_DENIED', r.rejected && e instanceof ScreenProviderError && e.code === ERROR_CODES.PERMISSION_DENIED, errInfo(e));
    check('拒绝错误保留底层类型与原因（ScreenCaptureRequestError / code = 0 / cause）',
      e && e.underlyingName === 'ScreenCaptureRequestError' && e.underlyingMessage === 'code = 0' && e.cause && e.cause.name === 'ScreenCaptureRequestError', errInfo(e));
    const st = p.getStatus();
    check('拒绝后 DENIED、无 capturer、无挂起请求、lastError 保留底层名称',
      st.state === STATES.DENIED && st.hasCapturer === false && st.isAuthorized === false && st.requestPending === false && st.lastError && st.lastError.underlyingName === 'ScreenCaptureRequestError', st);
    check('测试环境未误点允许按钮', env.state.clickAllowCount === 0, { clickAllowCount: env.state.clickAllowCount });
    const stopRes = await p.stop();
    check('DENIED 状态 stop() 完成清理回 IDLE', stopRes.ok === true && stopRes.alreadyStopped === true && stopRes.cleanedState === STATES.DENIED && p.getStatus().state === STATES.IDLE, stopRes);
    env.state.resolveOnAllowClick = true;
    const res2 = await p.requestPermission({ timeoutMs: 1000, autoClick: true });
    check('DENIED 清理后可再次请求授权成功', res2.ok === true && p.getStatus().state === STATES.ACTIVE && env.state.requests === 2, { res2: res2, requests: env.state.requests });
    await p.stop();
    log('case2_done', p.getDiagnostics());
  }

  // ---------- 3. 并发/重复请求保护 ----------
  {
    const env = makeFakeEnv({ dialogAppearAfterMs: 15 });
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5 });
    const p1 = p.requestPermission({ timeoutMs: 1000 });
    const p2 = expectReject(p.requestPermission({ timeoutMs: 1000 }));
    const r2 = await p2;
    check('并发第二次 requestPermission 返回 SCREEN_REQUEST_PENDING',
      r2.rejected && r2.error.code === ERROR_CODES.REQUEST_PENDING && r2.error.details && r2.error.details.busy === true, errInfo(r2.error));
    const res1 = await p1;
    check('并发时仅一次底层 requestScreenCapture 调用，首次成功 ACTIVE', env.state.requests === 1 && res1.ok === true && p.getStatus().state === STATES.ACTIVE, { requests: env.state.requests, res1: res1 });
    const r3 = await expectReject(p.requestPermission({ timeoutMs: 1000 }));
    check('ACTIVE 时再次 requestPermission 返回 SCREEN_ALREADY_AUTHORIZED 且不新增底层请求',
      r3.rejected && r3.error.code === ERROR_CODES.ALREADY_AUTHORIZED && env.state.requests === 1, errInfo(r3.error));
    const diag = p.getDiagnostics();
    check('诊断 duplicateRequestRejectCount=2 / permissionRequestCount=1',
      diag.duplicateRequestRejectCount === 2 && diag.permissionRequestCount === 1 && diag.activeCapturerSessionCount === 1, diag);
    await p.stop();
    log('case3_done', p.getDiagnostics());
  }

  // ---------- 4. 调用方超时后底层仍 pending ----------
  {
    const env = makeFakeEnv({ dialogAppearAfterMs: 0 });
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5, autoClick: false });
    const r = await expectReject(p.requestPermission({ timeoutMs: 35, autoClick: false }));
    const e = r.error;
    check('调用方超时返回 SCREEN_PERMISSION_TIMEOUT 且说明底层仍 pending',
      r.rejected && e && e.code === ERROR_CODES.PERMISSION_TIMEOUT && e.details && e.details.underlyingPending === true, errInfo(e));
    const st = p.getStatus();
    check('超时后 Provider 仍为 AUTH_PENDING / requestPending=true / callerTimedOut=true / 无 capturer',
      st.state === STATES.AUTH_PENDING && st.requestPending === true && st.callerTimedOut === true && st.hasCapturer === false && st.isAuthorized === false, st);
    await sleep(20);
    check('autoClick=false 时弹窗已观测但未点击允许按钮', env.state.clickAllowCount === 0 && p.getDiagnostics().dialogObservedCount >= 1, p.getDiagnostics());
    const dup = await expectReject(p.requestPermission({ timeoutMs: 1000 }));
    check('超时后再次 requestPermission 被拒绝为 SCREEN_REQUEST_PENDING',
      dup.rejected && dup.error.code === ERROR_CODES.REQUEST_PENDING && env.state.requests === 1, errInfo(dup.error));
    const stopDuringPending = await expectReject(p.stop());
    check('AUTH_PENDING 时 stop() 被拒绝为 SCREEN_STOP_BLOCKED_PENDING_AUTH，状态不变',
      stopDuringPending.rejected && stopDuringPending.error.code === ERROR_CODES.STOP_BLOCKED_PENDING_AUTH && p.getStatus().state === STATES.AUTH_PENDING, errInfo(stopDuringPending.error));
    env.reject(new ScreenCaptureRequestError('code = 0'));
    await waitUntil(function () { return p.getStatus().state === STATES.DENIED; }, 300);
    const diag = p.getDiagnostics();
    check('超时后人工关闭弹窗（底层 reject）-> DENIED，lateRejectCount=1，无 capturer',
      p.getStatus().state === STATES.DENIED && diag.lateRejectCount === 1 && diag.permissionDeniedCount === 1 && p.getStatus().hasCapturer === false && p.getStatus().requestPending === false, { status: p.getStatus(), diag: diag });
    env.state.resolveOnAllowClick = true;
    env.state.dialogAppearAfterMs = 0;
    const res2 = await p.requestPermission({ timeoutMs: 1000, autoClick: true });
    check('超时残留清理后可重新授权成功', res2.ok === true && p.getStatus().state === STATES.ACTIVE, res2);
    await p.stop();
    log('case4_done', p.getDiagnostics());
  }

  // ---------- 5. 超时后迟到 resolve -> 立即 stop() 并恢复 IDLE ----------
  {
    const env = makeFakeEnv({ dialogAppearAfterMs: 45, resolveOnAllowClick: false });
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 8, autoClick: true });
    let allowClickedAt = null;
    let lateResolvedAt = null;
    env.state.onAllowClick = function () {
      allowClickedAt = Date.now();
      setTimeout(function () {
        lateResolvedAt = Date.now();
        env.resolveCapturer(env.makeCapturer());
      }, 10);
    };
    const r = await expectReject(p.requestPermission({ timeoutMs: 20, autoClick: true }));
    check('迟到场景：调用方在底层完成前已超时', r.rejected && r.error.code === ERROR_CODES.PERMISSION_TIMEOUT, errInfo(r.error));
    check('迟到场景：超时瞬间状态仍为 AUTH_PENDING', p.getStatus().state === STATES.AUTH_PENDING && p.getStatus().requestPending === true, p.getStatus());
    const settled = await waitUntil(function () {
      const s = p.getStatus();
      return s.state === STATES.IDLE || s.state === STATES.ERROR || s.state === STATES.DENIED;
    }, 1500, 5);
    check('迟到 resolve 被处理并最终回到 IDLE', settled && p.getStatus().state === STATES.IDLE, p.getStatus());
    check('迟到场景确实发生了点击允许与迟到 resolve', allowClickedAt !== null && lateResolvedAt !== null && lateResolvedAt > allowClickedAt, { allowClickedAt: allowClickedAt, lateResolvedAt: lateResolvedAt });
    const diag = p.getDiagnostics();
    check('迟到 capturer 被实际 stop：lateResolveCount=1 / stopAttempt=1 / stopSuccess=1 / stopCalls=1',
      diag.lateResolveCount === 1 && diag.lateCapturerStopAttemptCount === 1 && diag.lateCapturerStopSuccessCount === 1 &&
      env.state.stopCalls === 1 && diag.activeCapturerSessionCount === 0 && diag.permissionSuccessCount === 0,
      { diag: diag, stopCalls: env.state.stopCalls });
    check('迟到清理后 status: IDLE / 无 capturer / 无 pending / lastLateResolve.stopSucceeded=true',
      p.getStatus().hasCapturer === false && p.getStatus().requestPending === false && p.getStatus().isAuthorized === false &&
      diag.lastLateResolve && diag.lastLateResolve.stopAttempted === true && diag.lastLateResolve.stopSucceeded === true, { status: p.getStatus(), lastLateResolve: diag.lastLateResolve });
    const gf = await expectReject(p.getFrame());
    check('迟到清理后 getFrame 明确拒绝 SCREEN_NOT_AUTHORIZED', gf.rejected && gf.error.code === ERROR_CODES.NOT_AUTHORIZED, errInfo(gf.error));
    // 验证清理后可恢复
    env.state.onAllowClick = null;
    env.state.resolveOnAllowClick = true;
    env.state.dialogAppearAfterMs = 0;
    const again = await p.requestPermission({ timeoutMs: 1000 });
    check('迟到清理后 Provider 可重新授权成功', again.ok === true && p.getStatus().state === STATES.ACTIVE, again);
    await p.stop();
    log('case5_done', p.getDiagnostics());
  }

  // ---------- 6. stop 失败 -> ERROR 保留引用 -> 重试 stop 成功恢复 ----------
  {
    const env = makeFakeEnv({ stopFailures: 1 });
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5 });
    await p.requestPermission({ timeoutMs: 1000 });
    const firstStop = await expectReject(p.stop());
    check('首次 stop 失败 reject SCREEN_STOP_FAILED 并进入 ERROR',
      firstStop.rejected && firstStop.error.code === ERROR_CODES.STOP_FAILED && firstStop.error.cause && /simulated capturer\.stop failure/.test(firstStop.error.cause.message) &&
      p.getStatus().state === STATES.ERROR && p.getStatus().hasCapturer === true, { err: errInfo(firstStop.error), status: p.getStatus() });
    const reqInError = await expectReject(p.requestPermission({ timeoutMs: 500 }));
    check('ERROR 状态未清理前 requestPermission 被拒绝为 SCREEN_ERROR_STATE',
      reqInError.rejected && reqInError.error.code === ERROR_CODES.ERROR_STATE, errInfo(reqInError.error));
    const secondStop = await p.stop();
    check('错误状态重试 stop 成功后 ERROR -> IDLE 且释放 capturer 引用',
      secondStop.ok === true && secondStop.alreadyStopped === false && p.getStatus().state === STATES.IDLE && p.getStatus().hasCapturer === false && env.state.stopCalls === 2, { res: secondStop, status: p.getStatus() });
    const diag = p.getDiagnostics();
    check('stop 诊断：attempt=2 / success=1 / failure=1', diag.stopAttemptCount === 2 && diag.stopSuccessCount === 1 && diag.stopFailureCount === 1, diag);
    log('case6_done', diag);
  }

  // ---------- 7. getFrame 错误路径、快照隔离、参数校验 ----------
  {
    const env = makeFakeEnv({});
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5 });
    const g1 = await expectReject(p.getFrame());
    check('未授权 getFrame 明确拒绝 SCREEN_NOT_AUTHORIZED', g1.rejected && g1.error.code === ERROR_CODES.NOT_AUTHORIZED, errInfo(g1.error));
    const s1 = await p.stop();
    const s2 = await p.stop();
    check('IDLE 重复 stop 安全且不抛错', s1.ok === true && s1.alreadyStopped === true && s2.ok === true && s2.alreadyStopped === true && p.getStatus().state === STATES.IDLE, { s1: s1, s2: s2 });
    await p.requestPermission({ timeoutMs: 1000 });
    await p.stop();
    const g2 = await expectReject(p.getFrame());
    check('stop 后 getFrame 明确拒绝 SCREEN_NOT_AUTHORIZED 且不读取旧 capturer', g2.rejected && g2.error.code === ERROR_CODES.NOT_AUTHORIZED && p.getStatus().hasCapturer === false, errInfo(g2.error));
    const d = p.getDiagnostics();
    check('诊断无增长数组字段（全部为标量或有界对象）', Object.keys(d).every(function (k) { return !Array.isArray(d[k]); }) && Object.isFrozen(d) && Object.isFrozen(d.lastError || {}), { keys: Object.keys(d) });
    check('诊断 captureRequestCount=2 / captureFailureCount=2', d.captureRequestCount === 2 && d.captureFailureCount === 2 && d.captureSuccessCount === 0, d);
    let badOpt = null;
    try { createScreenProvider({ pollIntervalMs: 0 }); } catch (e) { badOpt = e; }
    check('createScreenProvider 非法 pollIntervalMs 抛 SCREEN_INVALID_ARGUMENT', badOpt && badOpt.code === ERROR_CODES.INVALID_ARGUMENT, errInfo(badOpt));
    const badReq = await expectReject(p.requestPermission({ timeoutMs: -5 }));
    check('requestPermission 非法 timeoutMs 拒绝 SCREEN_INVALID_ARGUMENT 且状态仍 IDLE', badReq.rejected && badReq.error.code === ERROR_CODES.INVALID_ARGUMENT && p.getStatus().state === STATES.IDLE, errInfo(badReq.error));
    log('case7_done', d);
  }

  await sleep(80);
  check('全程无 unhandledRejection', unhandled.length === 0, unhandled);

  const passed = checks.filter(function (c) { return c.pass; }).length;
  const failed = checks.length - passed;
  const result = {
    test: 'phase2b1_screen_provider_unit',
    note: '本地注入替身逻辑单测，不能替代真实设备 T1-T8',
    time: new Date().toISOString(),
    durationMs: Date.now() - T0,
    passed: passed,
    failed: failed,
    total: checks.length,
    unhandledRejections: unhandled,
    checks: checks,
    providerLogCount: logs.length
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8');
  console.log('unit passed=' + passed + ' failed=' + failed + ' total=' + checks.length + ' -> ' + RESULT_FILE);
  checks.filter(function (c) { return !c.pass; }).forEach(function (c) {
    console.log('  FAIL: ' + c.label + ' | ' + JSON.stringify(c.detail));
  });
  process.exitCode = failed ? 1 : 0;
}

run().catch(function (e) {
  console.error('unit test fatal: ' + (e && e.stack ? e.stack : e));
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(RESULT_FILE, JSON.stringify({
      test: 'phase2b1_screen_provider_unit', fatalError: String(e && e.stack ? e.stack : e),
      passed: checks.filter(function (c) { return c.pass; }).length, failed: checks.filter(function (c) { return !c.pass; }).length + 1,
      total: checks.length + 1, checks: checks
    }, null, 2), 'utf8');
  } catch (_) {}
  process.exitCode = 1;
});