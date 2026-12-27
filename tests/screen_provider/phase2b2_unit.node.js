'use strict';

/**
 * Phase 2B.2 ScreenProvider 本地逻辑单测（注入替身）。
 * 覆盖：consumeNextFrame 新帧统计/同步 handler 约束/单消费者 BUSY/stop 单飞并发/stop 与 pending nextImage/
 *       getFrame 并发与 stop 期间拒绝读取旧 capturer/late-resolve 与外部 stop 共用单飞操作。
 * 真实设备 MediaProjection 与真实 ScreenCapturer 行为由 T1-T9 设备测试验证。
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
const RESULT_FILE = path.join(OUT_DIR, 'phase2b2_unit.result.json');
const PROGRESS_FILE = path.join(OUT_DIR, 'phase2b2_unit.progress.log');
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
function deferred() {
  let resolve; let reject;
  const promise = new Promise(function (res, rej) { resolve = res; reject = rej; });
  return { promise: promise, resolve: resolve, reject: reject };
}

class ScreenCaptureRequestError extends Error {
  constructor(message) { super(message); this.name = 'ScreenCaptureRequestError'; }
}

function makeFakeEnv(options) {
  const o = options || {};
  const state = {
    requests: 0,
    pending: false,
    dialogClosed: false,
    dialogAppearAt: 0,
    nextImageCalls: 0,
    latestImageCalls: 0,
    awaitCalls: 0,
    stopCalls: 0,
    stopCallTimes: [],
    released: false,
    stopFailuresRemaining: o.stopFailures || 0,
    nextImageImpl: o.nextImageImpl || null,
    stopImpl: o.stopImpl || null,
    awaitForImageAvailableImpl: o.awaitForImageAvailableImpl || null,
    latestImageOrNullImpl: o.latestImageOrNullImpl || null,
    nextImageDelayMs: o.nextImageDelayMs === undefined ? 0 : o.nextImageDelayMs,
    imageCounter: 0,
    makeCapturer: null
  };
  let pendingResolve = null;
  let pendingReject = null;
  let currentCapturer = null;

  function isDialogVisible() {
    return !!(state.pending && !state.dialogClosed && Date.now() >= state.dialogAppearAt);
  }
  function makeImage() {
    state.imageCounter++;
    return { width: 720, height: 1280, _seq: state.imageCounter, _tag: 'fake-image-' + state.imageCounter };
  }
  function makeCapturer() {
    return {
      constructorName: 'FakeScreenCapturer',
      latestImageOrNull: function () {
        state.latestImageCalls++;
        if (state.latestImageOrNullImpl) return state.latestImageOrNullImpl(state);
        return state.released ? null : (currentCapturer._img || (currentCapturer._img = makeImage()));
      },
      awaitForImageAvailable: function () {
        state.awaitCalls++;
        if (state.awaitForImageAvailableImpl) return state.awaitForImageAvailableImpl(state);
        return Promise.resolve(true);
      },
      nextImage: function () {
        state.nextImageCalls++;
        if (state.nextImageImpl) return state.nextImageImpl(state);
        if (state.nextImageDelayMs > 0) {
          return sleep(state.nextImageDelayMs).then(function () { return makeImage(); });
        }
        return Promise.resolve(makeImage());
      },
      stop: function () {
        state.stopCalls++;
        state.stopCallTimes.push(Date.now());
        if (state.stopImpl) return state.stopImpl(state);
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
  state.makeCapturer = makeCapturer;
  function finishResolve(capturer) {
    const fn = pendingResolve; pendingResolve = null; pendingReject = null;
    currentCapturer = capturer;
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
      finishResolve(makeCapturer());
      return true;
    }
  };
  const cancel = {
    className: 'android.widget.Button', packageName: 'com.android.systemui', id: 'button2',
    text: '取消', clickable: true, enabled: true,
    boundsInScreen: { left: 358, top: 783, right: 486, bottom: 879, centerX: 422, centerY: 831 },
    click: async function () {
      if (!isDialogVisible()) return false;
      finishReject(new ScreenCaptureRequestError('code = 0'));
      return true;
    }
  };

  const mp = {
    Orientation: { CURRENT: 0, AUTO: 1, LANDSCAPE: 2, PORTRAIT: 3 },
    ScreenCaptureRequestError: ScreenCaptureRequestError,
    requestScreenCapture: function (reqOpts) {
      state.requests++;
      state.pending = true;
      state.dialogClosed = false;
      state.dialogAppearAt = 0;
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
    debug: function () {}, info: function () {}, warn: function () {}, error: function () {}
  };
  return {
    state: state,
    modules: { media_projection: mp, accessibility: acc, device: device },
    logger: logger,
    isDialogVisible: isDialogVisible,
    resolveCapturer: finishResolve,
    reject: finishReject,
    getCurrentCapturer: function () { return currentCapturer; }
  };
}

async function authorize(env, providerOptions) {
  const opts = Object.assign({ modules: env.modules, logger: env.logger, pollIntervalMs: 5 }, providerOptions || {});
  const p = createScreenProvider(opts);
  const res = await p.requestPermission({ timeoutMs: 1500, autoClick: true });
  return { p: p, res: res };
}

async function run() {
  try { fs.mkdirSync(OUT_DIR, { recursive: true }); } catch (_) {}
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (_) {}

  // ---------- 2B.2-1 consumeNextFrame 正常新帧、统计字段、冻结、帧序号递增 ----------
  {
    const env = makeFakeEnv({});
    const { p, res } = await authorize(env);
    let handlerCalls = 0;
    const seenImages = [];
    const f1 = await p.consumeNextFrame(function (img) {
      handlerCalls++;
      seenImages.push(img);
      check('handler 收到 720x1280 借用 Image', img && img.width === 720 && img.height === 1280, { width: img && img.width, height: img && img.height });
      return 'ok1';
    });
    const f2 = await p.consumeNextFrame(function (img) { handlerCalls++; seenImages.push(img); return 2; });
    check('consumeNextFrame 成功返回冻结统计对象', Object.isFrozen(f1) === true && f1.ok === true, f1);
    check('frameSequence 仅对真实新帧递增（第1帧=1，第2帧=2）', f1.frameSequence === 1 && f2.frameSequence === 2, { f1: f1.frameSequence, f2: f2.frameSequence });
    check('每次消费调用一次 nextImage，未读取 latestImageOrNull', env.state.nextImageCalls === 2 && env.state.latestImageCalls === 0, { nextImageCalls: env.state.nextImageCalls, latestImageCalls: env.state.latestImageCalls });
    check('统计含 sessionId/时间/等待/分辨率/handlerDuration/droppedCount=null/errorCount/clockSource',
      f1.sessionId === res.sessionId && typeof f1.frameArrivalTime === 'string' && typeof f1.getFrameWaitMs === 'number' && f1.getFrameWaitMs >= 0 &&
      f1.imageWidth === 720 && f1.imageHeight === 1280 && typeof f1.handlerDurationMs === 'number' && f1.handlerDurationMs >= 0 &&
      f1.droppedFrameCount === null && f1.droppedFrameCountKnown === false && typeof f1.errorCount === 'number' &&
      f1.clockSource === 'process.hrtime.bigint' && f2.frameIntervalMs !== null && f2.frameIntervalMs >= 0, { f1: f1, f2: f2 });
    const diag = p.getDiagnostics();
    check('诊断 frameStream 计数：presented=2 / delivered=2 / consumeSuccess=2 / capture 旧计数未被污染',
      diag.frameStream.presentedFrameCount === 2 && diag.frameStream.deliveredFrameCount === 2 && diag.frameStream.consumeSuccessCount === 2 &&
      diag.captureRequestCount === 0 && diag.captureSuccessCount === 0, diag.frameStream);
    check('getDiagnostics 仍为冻结对象且无无界数组字段',
      Object.isFrozen(diag) === true && Object.keys(diag).every(function (k) { return !Array.isArray(diag[k]); }) && Object.isFrozen(diag.frameStream),
      { keys: Object.keys(diag) });
    check('handler 被调用两次', handlerCalls === 2, { handlerCalls: handlerCalls });
    await p.stop();
    log('case1_done', p.getDiagnostics());
  }

  // ---------- 2B.2-2 handler 返回 thenable -> SCREEN_HANDLER_ASYNC，不记成功，不 unhandled ----------
  {
    const env = makeFakeEnv({});
    const { p } = await authorize(env);
    const asyncReturn = p.consumeNextFrame(function () { return Promise.resolve('async'); });
    const r = await expectReject(asyncReturn);
    check('handler 返回 Promise 被拒绝为 SCREEN_HANDLER_ASYNC', r.rejected && r.error instanceof ScreenProviderError && r.error.code === ERROR_CODES.HANDLER_ASYNC && r.error.details && r.error.details.contractViolation === true, errInfo(r.error));
    await sleep(20);
    const diag = p.getDiagnostics();
    check('异步 handler 不计入 delivered/consumeSuccess，handlerAsyncRejectCount=1，frameSequence 已推进',
      diag.frameStream.deliveredFrameCount === 0 && diag.frameStream.consumeSuccessCount === 0 &&
      diag.frameStream.handlerAsyncRejectCount === 1 && diag.frameStream.presentedFrameCount === 1 && diag.frameStream.consumeFailureCount === 1, diag.frameStream);
    // thenable 对象（非 Promise）同样拒绝
    const thenable = { then: function (resolve) { resolve('late'); } };
    const r2 = await expectReject(p.consumeNextFrame(function () { return thenable; }));
    check('handler 返回 thenable 对象同样 SCREEN_HANDLER_ASYNC', r2.rejected && r2.error.code === ERROR_CODES.HANDLER_ASYNC, errInfo(r2.error));
    const r3 = await expectReject(p.consumeNextFrame(function () { throw new Error('boom'); }));
    check('handler 同步抛错包装 SCREEN_HANDLER_ERROR', r3.rejected && r3.error.code === ERROR_CODES.HANDLER_ERROR && r3.error.details && r3.error.details.frameSequence === 3, errInfo(r3.error));
    const diag2 = p.getDiagnostics();
    check('handlerErrorCount=1，失败后仍可继续消费下一帧',
      diag2.frameStream.handlerErrorCount === 1 && diag2.frameStream.handlerAsyncRejectCount === 2, diag2.frameStream);
    const f4 = await p.consumeNextFrame(function () { return 'sync'; });
    check('handler 错误后下一次 consume 正常成功且 frameSequence=4', f4.ok === true && f4.frameSequence === 4, f4);
    await p.stop();
    log('case2_done', p.getDiagnostics());
  }

  // ---------- 2B.2-3 单消费者 BUSY：并发 consume、consume+getFrame、getFrame+consume ----------
  {
    let nextDeferred = null;
    const env = makeFakeEnv({
      nextImageImpl: function () { nextDeferred = deferred(); return nextDeferred.promise; }
    });
    const { p } = await authorize(env);
    let handlerCount = 0;
    const first = p.consumeNextFrame(function () { handlerCount++; return 1; });
    const second = await expectReject(p.consumeNextFrame(function () { handlerCount++; return 2; }));
    check('同一 Provider 并发第二个 consume 被拒绝 SCREEN_CONSUMER_BUSY', second.rejected && second.error.code === ERROR_CODES.CONSUMER_BUSY && second.error.details && second.error.details.busyKind === 'consumeNextFrame', errInfo(second.error));
    const gfBusy = await expectReject(p.getFrame({ timeoutMs: 100 }));
    check('consume 期间并发 getFrame 同样 SCREEN_CONSUMER_BUSY 且不读取 capturer', gfBusy.rejected && gfBusy.error.code === ERROR_CODES.CONSUMER_BUSY && env.state.latestImageCalls === 0, { err: errInfo(gfBusy.error), latestImageCalls: env.state.latestImageCalls });
    check('并发 BUSY 被拒期间只启动一次 nextImage、handler 只执行一次', env.state.nextImageCalls === 1 && handlerCount === 0, { nextImageCalls: env.state.nextImageCalls, handlerCount: handlerCount });
    check('getStatus 暴露 frameBusy/frameBusyKind', p.getStatus().frameBusy === true && p.getStatus().frameBusyKind === 'consumeNextFrame', p.getStatus());
    nextDeferred.resolve({ width: 720, height: 1280, _tag: 'first' });
    const f1 = await first;
    check('唯一等待中的 consume 成功交付一次', f1.ok === true && f1.frameSequence === 1 && handlerCount === 1, { f1: f1, handlerCount: handlerCount });
    const diag = p.getDiagnostics();
    check('consumerBusyRejectCount=1（consume BUSY）、getFrame BUSY 计入 captureFailureCount=1，diagnostics 冻结',
      diag.frameStream.consumerBusyRejectCount === 1 && diag.captureFailureCount === 1 && diag.frameStream.consumeRequestCount === 2 && diag.frameStream.consumeSuccessCount === 1 && Object.isFrozen(diag.frameStream), { frameStream: diag.frameStream, captureFailureCount: diag.captureFailureCount });
    await p.stop();
    log('case3_done', p.getDiagnostics());
  }

  // ---------- 2B.2-4 getFrame 等待期间并发 getFrame BUSY + stop -> 不读旧 capturer ----------
  {
    let awaitDeferred = null;
    let latestAfterStop = 0;
    const env = makeFakeEnv({
      latestImageOrNullImpl: function (st) { if (st.released) latestAfterStop++; return null; },
      awaitForImageAvailableImpl: function () { awaitDeferred = deferred(); return awaitDeferred.promise; }
    });
    const { p } = await authorize(env);
    const firstGet = p.getFrame({ timeoutMs: 500 });
    await sleep(10);
    const secondGet = await expectReject(p.getFrame({ timeoutMs: 100 }));
    check('getFrame 等待期间并发 getFrame 返回 SCREEN_CONSUMER_BUSY', secondGet.rejected && secondGet.error.code === ERROR_CODES.CONSUMER_BUSY, errInfo(secondGet.error));
    const stopPromise = p.stop();
    const stopped = await stopPromise;
    check('stop 在 getFrame 等待期间成功完成', stopped.ok === true && p.getStatus().state === STATES.IDLE, stopped);
    awaitDeferred.resolve(true);
    const firstRes = await expectReject(firstGet);
    check('被 stop 的 getFrame 返回 SCREEN_SESSION_CHANGED 而不是读取旧 capturer 返回 Image',
      firstRes.rejected && firstRes.error.code === ERROR_CODES.SESSION_CHANGED && latestAfterStop === 0, { err: errInfo(firstRes.error), latestAfterStop: latestAfterStop });
    check('stop 后状态 IDLE、无 capturer、frameBusy 已释放',
      p.getStatus().state === STATES.IDLE && p.getStatus().hasCapturer === false && p.getStatus().frameBusy === false, p.getStatus());
    log('case4_done', p.getDiagnostics());
  }

  // ---------- 2B.2-5 并发 stop 单飞：仅一次真实 capturer.stop，调用者结果一致 ----------
  {
    const stopDef = deferred();
    const env = makeFakeEnv({
      stopImpl: function (st) {
        if (st.stopFailuresRemaining > 0) { st.stopFailuresRemaining--; throw new Error('forced stop failure'); }
        return stopDef.promise;
      }
    });
    const { p, res } = await authorize(env);
    const s1 = p.stop();
    const s2 = p.stop();
    const s3 = p.stop();
    await sleep(20);
    check('并发 stop 期间 stopOperation 暴露 stopInProgress=true 且仅调用一次 capturer.stop',
      p.getStatus().stopInProgress === true && env.state.stopCalls === 1, { status: p.getStatus(), stopCalls: env.state.stopCalls });
    const duringStopGet = await expectReject(p.getFrame({ timeoutMs: 100 }));
    const duringStopConsume = await expectReject(p.consumeNextFrame(function () { return 'should-not-run'; }, { timeoutMs: 100 }));
    check('并发 stop 进行中 getFrame/consume 被拒 SESSION_CHANGED(stopInProgress) 且不读 capturer',
      duringStopGet.rejected && duringStopGet.error.code === ERROR_CODES.SESSION_CHANGED && duringStopGet.error.details.stopInProgress === true &&
      duringStopConsume.rejected && duringStopConsume.error.code === ERROR_CODES.SESSION_CHANGED && duringStopConsume.error.details.stopInProgress === true &&
      env.state.latestImageCalls === 0 && env.state.nextImageCalls === 0,
      { get: errInfo(duringStopGet.error), consume: errInfo(duringStopConsume.error), latest: env.state.latestImageCalls, next: env.state.nextImageCalls });
    stopDef.resolve();
    const results = await Promise.all([s1, s2, s3]);
    check('三个并发 stop 全部成功并返回同一 stoppedSessionId/IDLE',
      results.every(function (r) { return r.ok === true && r.state === STATES.IDLE && r.stoppedSessionId === res.sessionId; }), results);
    check('并发 stop 返回对象为冻结对象', results.every(function (r) { return Object.isFrozen(r) === true; }), null);
    const diag = p.getDiagnostics();
    check('并发 stop 诊断：底层调用1次，stopAttempt+3，stopSuccess+3，join+2，当前会话0',
      env.state.stopCalls === 1 && diag.stopUnderlyingCallCount === 1 && diag.stopAttemptCount === 3 && diag.stopSuccessCount === 3 &&
      diag.stopConcurrentJoinCount === 2 && diag.stopFailureCount === 0 && diag.activeCapturerSessionCount === 0,
      { stopCalls: env.state.stopCalls, diag: diag });
    // 成功后重新授权新会话不受旧 stop 影响
    const res2 = await p.requestPermission({ timeoutMs: 1500, autoClick: true });
    const fNew = await p.getFrame({ timeoutMs: 100 });
    const stop2 = await p.stop();
    check('并发 stop 成功后重新授权新会话可正常读取并 stop',
      res2.ok === true && res2.sessionId !== res.sessionId && fNew && fNew.width === 720 && stop2.ok === true && env.state.stopCalls === 2,
      { res2: res2, stopCalls: env.state.stopCalls });
    log('case5_done', p.getDiagnostics());
  }

  // ---------- 2B.2-6 并发 stop 失败：所有调用者失败一致、保留引用 ERROR；重试成功 ----------
  {
    const stopDef = deferred();
    const env = makeFakeEnv({
      stopImpl: function (st) {
        if (st.stopCalls === 1) return stopDef.promise;
        st.released = true; st.pending = false; return undefined;
      }
    });
    const { p, res } = await authorize(env);
    const s1 = p.stop();
    const s2 = p.stop();
    await sleep(10);
    stopDef.reject(new Error('simulated underlying stop failure'));
    const [r1, r2] = await Promise.all([expectReject(s1), expectReject(s2)]);
    check('并发 stop 底层失败：两个调用者都拒绝 SCREEN_STOP_FAILED',
      r1.rejected && r1.error.code === ERROR_CODES.STOP_FAILED && r2.rejected && r2.error.code === ERROR_CODES.STOP_FAILED && env.state.stopCalls === 1,
      { r1: errInfo(r1.error), r2: errInfo(r2.error), stopCalls: env.state.stopCalls });
    const st = p.getStatus();
    check('失败后状态 ERROR、保留 capturer 引用、stopInProgress=false',
      st.state === STATES.ERROR && st.hasCapturer === true && st.stopInProgress === false && st.sessionId === res.sessionId, st);
    const diag1 = p.getDiagnostics();
    check('失败计数一致：stopAttempt=2/stopFailure=2/stopSuccess=0/underlying=1',
      diag1.stopAttemptCount === 2 && diag1.stopFailureCount === 2 && diag1.stopSuccessCount === 0 && diag1.stopUnderlyingCallCount === 1, diag1);
    const retry = await p.stop();
    check('ERROR 后重试 stop 成功清理旧 capturer 回 IDLE', retry.ok === true && retry.stoppedSessionId === res.sessionId && p.getStatus().state === STATES.IDLE && env.state.stopCalls === 2, retry);
    await p.requestPermission({ timeoutMs: 1500, autoClick: true });
    await p.stop();
    log('case6_done', p.getDiagnostics());
  }

  // ---------- 2B.2-7 stop 在 nextImage pending 期间发生 ----------
  {
    let nextDef = deferred();
    let nextCallsLocal = 0;
    const env = makeFakeEnv({
      nextImageImpl: function () {
        nextCallsLocal++;
        if (nextCallsLocal === 1) { nextDef = deferred(); return nextDef.promise; }
        return Promise.resolve({ width: 720, height: 1280, _tag: 'new-session-frame-' + nextCallsLocal });
      }
    });
    const { p, res } = await authorize(env);
    let handlerCalls = 0;
    const consumePromise = p.consumeNextFrame(function () { handlerCalls++; return 1; }, { timeoutMs: 120 });
    await sleep(10);
    const stopRes = await p.stop();
    check('nextImage pending 时 stop 成功回 IDLE', stopRes.ok === true && stopRes.state === STATES.IDLE && p.getStatus().hasCapturer === false, stopRes);
    // 底层 nextImage 在 stop 后仍保持 pending 直到超时；consume 应返回 SESSION_CHANGED
    const consumeRes = await expectReject(consumePromise);
    const diagAfterTimeout = p.getDiagnostics();
    check('stop 后 pending nextImage 的 consume 被拒 SESSION_CHANGED/pending 标记，不调用 handler',
      consumeRes.rejected && consumeRes.error.code === ERROR_CODES.SESSION_CHANGED && consumeRes.error.details.underlyingNextImagePending === true && handlerCalls === 0,
      { err: errInfo(consumeRes.error), handlerCalls: handlerCalls });
    check('底层 nextImage 仍 pending 时诊断如实反映（frameBusy 已释放，无假装取消）',
      diagAfterTimeout.frameStream.nextImageErrorCount === 0 && diagAfterTimeout.frameStream.consumeFailureCount === 1 && p.getStatus().frameBusy === false,
      diagAfterTimeout.frameStream);
    // 之后底层 nextImage 才 resolve：不得交付，且记录 settledAfterStop
    const lateImg = { width: 720, height: 1280, _tag: 'late-after-stop' };
    nextDef.resolve(lateImg);
    await sleep(20);
    const diagLate = p.getDiagnostics();
    check('stop 后晚到的 nextImage Image 被丢弃不调用 handler，nextImageSettledAfterStopCount=1',
      handlerCalls === 0 && diagLate.frameStream.nextImageSettledAfterStopCount === 1 && diagLate.frameStream.deliveredFrameCount === 0,
      { handlerCalls: handlerCalls, diag: diagLate.frameStream });
    // 旧 consume 已结束，重新授权新会话后 consume 不受旧帧/旧 busy 影响
    const res2 = await p.requestPermission({ timeoutMs: 1500, autoClick: true });
    const fNew = await p.consumeNextFrame(function () { return 'new-session'; }, { timeoutMs: 1500 });
    check('旧 nextImage 晚到后新会话可正常消费（frameSequence 继续但 sessionId 为新会话）',
      res2.ok === true && fNew.ok === true && fNew.sessionId === res2.sessionId && fNew.sessionId !== res.sessionId, fNew);
    await p.stop();
    log('case7_done', p.getDiagnostics());
  }

  // ---------- 2B.2-8 迟到 resolve 首帧等待 + 外部 stop：共用 stop 单飞 ----------
  {
    let awaitDef = null;
    const stopDef = deferred();
    const env = makeFakeEnv({
      awaitForImageAvailableImpl: function () { awaitDef = deferred(); return awaitDef.promise; },
      stopImpl: function () { return stopDef.promise; }
    });
    const p = createScreenProvider({ modules: env.modules, logger: env.logger, pollIntervalMs: 5, autoClick: false });
    const timedOut = await expectReject(p.requestPermission({ timeoutMs: 20, autoClick: false }));
    check('迟到 resolve 用例：调用方先超时 AUTH_PENDING', timedOut.rejected && timedOut.error.code === ERROR_CODES.PERMISSION_TIMEOUT && p.getStatus().state === STATES.AUTH_PENDING, errInfo(timedOut.error));
    const cap = env.state.makeCapturer();
    env.resolveCapturer(cap);
    await waitUntil(function () { return p.getStatus().state === STATES.ACTIVE && env.state.awaitCalls === 1; }, 500);
    check('迟到 resolve：Provider 进入 ACTIVE 并等待首帧', p.getStatus().state === STATES.ACTIVE && env.state.awaitCalls === 1, p.getStatus());
    const externalStopPromise = p.stop();
    await sleep(10);
    check('迟到首帧等待期间外部 stop 启动并调用 capturer.stop（当前 1 次）', env.state.stopCalls === 1 && p.getStatus().stopInProgress === true, { stopCalls: env.state.stopCalls, status: p.getStatus() });
    awaitDef.resolve(true);
    await sleep(20);
    check('首帧等待结束后迟到清理加入外部 stop，不重复调用 capturer.stop',
      env.state.stopCalls === 1, { stopCalls: env.state.stopCalls });
    stopDef.resolve();
    const externalResult = await externalStopPromise;
    await waitUntil(function () { return p.getDiagnostics().lastLateResolve !== null; }, 500);
    const diag = p.getDiagnostics();
    check('外部 stop 成功回 IDLE，迟到标记 externalStopJoined=true 且 late stop 尝试计数=0',
      externalResult.ok === true && p.getStatus().state === STATES.IDLE && diag.stopUnderlyingCallCount === 1 && env.state.stopCalls === 1 &&
      diag.lastLateResolve && diag.lastLateResolve.externalStopJoined === true && diag.lateCapturerStopAttemptCount === 0,
      { externalResult: externalResult, stopCalls: env.state.stopCalls, late: diag.lastLateResolve });
    log('case8_done', p.getDiagnostics());
  }

  await sleep(40);
  check('全程没有 unhandledRejection', unhandled.length === 0, unhandled);
  const passed = checks.filter(function (c) { return c.pass; }).length;
  const failed = checks.length - passed;
  const out = {
    phase: '2B.2',
    kind: 'local-unit-fake-env',
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - T0,
    passed: passed,
    failed: failed,
    total: checks.length,
    unhandledRejections: unhandled,
    checks: checks
  };
  fs.writeFileSync(RESULT_FILE, JSON.stringify(out, null, 2));
  console.log('phase2b2 unit passed=' + passed + ' failed=' + failed + ' total=' + checks.length + ' -> ' + RESULT_FILE);
  process.exitCode = failed === 0 ? 0 : 1;
}

run().catch(function (e) {
  const out = {
    phase: '2B.2', kind: 'local-unit-fake-env', generatedAt: new Date().toISOString(), durationMs: Date.now() - T0,
    passed: checks.filter(function (c) { return c.pass; }).length, failed: checks.filter(function (c) { return !c.pass; }).length + 1,
    total: checks.length + 1, fatalError: String(e && e.stack ? e.stack : e), checks: checks, unhandledRejections: unhandled
  };
  try { fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(RESULT_FILE, JSON.stringify(out, null, 2)); } catch (_) {}
  console.error('phase2b2 unit FATAL: ' + (e && e.stack ? e.stack : e));
  process.exitCode = 1;
});