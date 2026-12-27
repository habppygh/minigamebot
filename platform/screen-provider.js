'use strict';

/**
 * MiniGameBot - platform/screen-provider.js  (Phase 2B.1: Formal Screen Provider)
 *
 * 基于 Phase 2A / 2A.1 已验证的 Node.js 第二代 API：
 *   - media_projection.requestScreenCapture() 发起系统授权
 *   - accessibility 读取系统授权弹窗并按严格约束点击“立即开始”
 *   - ScreenCapturer.latestImageOrNull() / awaitForImageAvailable() 读取图像
 *   - ScreenCapturer.stop() 结束会话
 *
 * 对外工厂：createScreenProvider(options) -> Provider 实例
 * 实例方法：requestPermission(options) / getFrame(options) / stop() / getStatus() / getDiagnostics()
 *
 * 重要设计：
 * 1) 状态机：IDLE -> REQUESTING -> AUTH_PENDING -> ACTIVE / DENIED / ERROR（见 STATES）
 * 2) 调用方超时 != 底层请求结束：
 *    - requestPermission({ timeoutMs }) 超时只拒绝调用方等待，状态保持 AUTH_PENDING，底层 Promise 继续观察；
 *    - 底层仍 pending 时重复请求返回 SCREEN_REQUEST_PENDING（BUSY）；
 *    - 底层迟到 resolve：进入 ACTIVE 短暂接管 capturer；先等待一次首帧可用（有 frameTimeoutMs 上限，
 *      用于规避 Bot.js 在刚 resolve 时立刻 stop 导致引擎不退出的运行时问题），再调用真实 capturer.stop()，
 *      成功清理后回 IDLE；
 *    - 底层迟到 reject：记录真实原因，清理后进入 DENIED；
 *    - 不假设存在底层取消 API，不使用 stopAll / 杀引擎 / process.exit()。
 * 3) Image 所有权：getFrame() 返回的是 ScreenCapturer 管理的真实 Image 借用引用（不是副本）：
 *    - Provider 不拥有返回给调用方的图像所有权；真实所有权在 ScreenCapturer / 原生层；
 *    - 借用引用只保证在“同一帧未被下一帧替换且会话未 stop”期间可用；
 *    - 下一个新帧到来、或 stop() 之后，旧 Image 可能被 recycle / 失效，禁止继续读取；
 *    - 调用方不得跨异步任务长期持有 Image；如需保留画面，立即用已验证的 image.writeImageSync() 落盘。
 *    - 本轮不提供内存中的独立 Image 副本（未验证可靠复制 API）。
 * 4) 与帧率无关：本模块没有任何 15/30/60 FPS 的固定等待或定时假设；
 *    pollIntervalMs 只是“授权弹窗探测间隔”，frameTimeoutMs 只是“等待首帧可用的调用方超时”。
 */

const STATES = Object.freeze({
  IDLE: 'IDLE',
  REQUESTING: 'REQUESTING',
  AUTH_PENDING: 'AUTH_PENDING',
  ACTIVE: 'ACTIVE',
  DENIED: 'DENIED',
  ERROR: 'ERROR'
});

const ERROR_CODES = Object.freeze({
  INVALID_ARGUMENT: 'SCREEN_INVALID_ARGUMENT',
  MODULE_UNAVAILABLE: 'SCREEN_MODULE_UNAVAILABLE',
  REQUEST_PENDING: 'SCREEN_REQUEST_PENDING',
  ALREADY_AUTHORIZED: 'SCREEN_ALREADY_AUTHORIZED',
  NOT_AUTHORIZED: 'SCREEN_NOT_AUTHORIZED',
  AUTH_PENDING: 'SCREEN_AUTH_PENDING',
  ERROR_STATE: 'SCREEN_ERROR_STATE',
  PERMISSION_DENIED: 'SCREEN_PERMISSION_DENIED',
  PERMISSION_TIMEOUT: 'SCREEN_PERMISSION_TIMEOUT',
  INVALID_CAPTURER: 'SCREEN_INVALID_CAPTURER',
  STOP_FAILED: 'SCREEN_STOP_FAILED',
  STOP_BLOCKED_PENDING_AUTH: 'SCREEN_STOP_BLOCKED_PENDING_AUTH',
  FRAME_TIMEOUT: 'SCREEN_FRAME_TIMEOUT',
  FRAME_UNAVAILABLE: 'SCREEN_FRAME_UNAVAILABLE',
  FRAME_INVALID: 'SCREEN_FRAME_INVALID',
  SESSION_CHANGED: 'SCREEN_SESSION_CHANGED',
  INTERNAL_ERROR: 'SCREEN_INTERNAL_ERROR'
});

const DEFAULT_OPTIONS = Object.freeze({
  defaultTimeoutMs: 45000,
  frameTimeoutMs: 5000,
  pollIntervalMs: 250,
  clickTimeoutMs: 5000,
  autoClick: true
});

/** 允许的状态迁移（严格按任务书状态机；迟到 resolve 按 AUTH_PENDING -> ACTIVE -> IDLE/ERROR 真实生命周期走） */
const ALLOWED_TRANSITIONS = Object.freeze({
  IDLE: ['REQUESTING'],
  REQUESTING: ['AUTH_PENDING', 'DENIED', 'ERROR'],
  AUTH_PENDING: ['ACTIVE', 'DENIED', 'ERROR'],
  ACTIVE: ['IDLE', 'ERROR'],
  DENIED: ['IDLE'],
  ERROR: ['IDLE']
});

const SYSTEM_UI_PKG = 'com.android.systemui';
const MEDIA_PROJECTION_ACTIVITY_RE = /MediaProjectionPermissionActivity/i;
const TITLE_TEXT_RE = /要开始使用.*(录制|投射)内容吗|start recording or casting/i;
const ALLOW_TEXT_RE = /^(立即开始|开始录制|开始|Start now)$/i;
const CANCEL_TEXT_RE = /^(取消|Cancel)$/i;

function errMessage(e) {
  try {
    if (e && e.message !== undefined && e.message !== null) return String(e.message);
    return String(e);
  } catch (_) {
    return 'unprintable-error';
  }
}

function errName(e) {
  try {
    if (e && e.name) return String(e.name);
    if (e && e.constructor && e.constructor.name) return String(e.constructor.name);
    return typeof e;
  } catch (_) {
    return 'unknown';
  }
}

function isoNow() {
  return new Date().toISOString();
}

function cloneSafe(value) {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    try { return String(value); } catch (__) { return null; }
  }
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  Object.keys(value).forEach(function (k) {
    const v = value[k];
    if (v !== null && typeof v === 'object') deepFreeze(v);
  });
  return Object.freeze(value);
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validatePositiveNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ScreenProviderError(ERROR_CODES.INVALID_ARGUMENT, name + ' must be a positive finite number (got ' + String(value) + ')', {
      details: { option: name }
    });
  }
  return value;
}

function positiveIntOrNull(v) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

class ScreenProviderError extends Error {
  /**
   * @param {string} code 稳定错误码（见 ERROR_CODES）
   * @param {string} message 人类可读说明
   * @param {object} [options] { cause, details }
   */
  constructor(code, message, options) {
    super(message);
    const opts = options || {};
    this.name = 'ScreenProviderError';
    this.code = code || ERROR_CODES.INTERNAL_ERROR;
    this.details = opts.details === undefined ? null : cloneSafe(opts.details);
    if (opts.cause !== undefined && opts.cause !== null) {
      this.cause = opts.cause;
      this.underlyingName = errName(opts.cause);
      this.underlyingMessage = errMessage(opts.cause);
    } else {
      this.cause = null;
      this.underlyingName = null;
      this.underlyingMessage = null;
    }
    if (Error.captureStackTrace) Error.captureStackTrace(this, ScreenProviderError);
  }
}

/** 把 Error 或原始对象整理成有界的可序列化摘要（不保留无限增长历史） */
function summarizeError(e) {
  if (e === null || e === undefined) return null;
  if (e instanceof ScreenProviderError) {
    return {
      name: e.name,
      code: e.code,
      message: e.message,
      underlyingName: e.underlyingName || null,
      underlyingMessage: e.underlyingMessage || null,
      details: e.details === null ? null : cloneSafe(e.details)
    };
  }
  const out = {
    name: errName(e),
    code: (e && typeof e.code === 'string') ? e.code : null,
    message: errMessage(e),
    underlyingName: null,
    underlyingMessage: null,
    details: null
  };
  try {
    if (e && typeof e.stack === 'string') out.stack = e.stack.slice(0, 1000);
  } catch (_) {}
  return out;
}

function snapUiObject(obj) {
  if (!obj) return null;
  const out = {};
  ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled'].forEach(function (k) {
    try { out[k] = obj[k]; } catch (e) { out[k] = 'ERR:' + errMessage(e); }
  });
  try {
    const b = obj.boundsInScreen;
    out.bounds = [b.left, b.top, b.right, b.bottom];
    out.center = [b.centerX, b.centerY];
  } catch (e) {
    out.bounds = null;
    out.center = null;
  }
  return out;
}

function makeSleep(durationMs) {
  return new Promise(function (resolve) {
    setTimeout(function () { resolve({ timedOut: true }); }, durationMs);
  });
}

function awaitWithTimeout(promise, ms) {
  let timer = null;
  const timeout = new Promise(function (resolve) {
    timer = setTimeout(function () { resolve({ timedOut: true }); }, ms);
  });
  return Promise.race([
    Promise.resolve(promise).then(function (value) { return { timedOut: false, value: value }; }),
    timeout
  ]).then(function (r) {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    return r;
  }, function (e) {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    throw e;
  });
}

class ScreenProvider {
  /**
   * 建议通过 createScreenProvider(options) 创建。
   * @param {object} [options]
   * @param {object} [options.logger] 可选 logger（debug/info/warn/error）
   * @param {object} [options.modules] 测试/注入用：{ media_projection, accessibility, device }
   * @param {number} [options.defaultTimeoutMs=45000] requestPermission 的默认调用方等待超时
   * @param {number} [options.frameTimeoutMs=5000] getFrame 等待首帧可用的默认超时
   * @param {number} [options.pollIntervalMs=250] 授权弹窗探测间隔（不是帧率）
   * @param {number} [options.clickTimeoutMs=5000] 单次 UiObject.click() 等待超时
   * @param {boolean} [options.autoClick=true] 是否允许在严格约束满足时自动点击“立即开始”
   */
  constructor(options) {
    const opts = options || {};
    this._logger = opts.logger || null;
    this._moduleOverrides = isPlainObject(opts.modules) ? opts.modules : null;
    this._defaultTimeoutMs = validatePositiveNumber(
      opts.defaultTimeoutMs === undefined ? DEFAULT_OPTIONS.defaultTimeoutMs : opts.defaultTimeoutMs, 'defaultTimeoutMs');
    this._frameTimeoutMs = validatePositiveNumber(
      opts.frameTimeoutMs === undefined ? DEFAULT_OPTIONS.frameTimeoutMs : opts.frameTimeoutMs, 'frameTimeoutMs');
    this._pollIntervalMs = validatePositiveNumber(
      opts.pollIntervalMs === undefined ? DEFAULT_OPTIONS.pollIntervalMs : opts.pollIntervalMs, 'pollIntervalMs');
    this._clickTimeoutMs = validatePositiveNumber(
      opts.clickTimeoutMs === undefined ? DEFAULT_OPTIONS.clickTimeoutMs : opts.clickTimeoutMs, 'clickTimeoutMs');
    if (opts.autoClick !== undefined && typeof opts.autoClick !== 'boolean') {
      throw new ScreenProviderError(ERROR_CODES.INVALID_ARGUMENT, 'autoClick must be a boolean', { details: { option: 'autoClick' } });
    }
    this._autoClick = opts.autoClick === undefined ? DEFAULT_OPTIONS.autoClick : opts.autoClick;

    this._state = STATES.IDLE;
    this._lastStateChangeTime = isoNow();
    this._lastError = null;
    this._session = null;       // 当前授权/会话对象；DENIED 后为 null
    this._capturer = null;      // 当前真实 ScreenCapturer；仅 ACTIVE 或 ERROR(待重试 stop) 时非空
    this._sessionId = null;
    this._nextSessionNumber = 1;

    // 固定字段计数器：只增计数与最近一条摘要，不保存无界数组
    this._diag = {
      permissionRequestCount: 0,
      permissionSuccessCount: 0,
      permissionDeniedCount: 0,
      permissionTimeoutCount: 0,
      duplicateRequestRejectCount: 0,
      lateResolveCount: 0,
      lateRejectCount: 0,
      lateCapturerStopAttemptCount: 0,
      lateCapturerStopSuccessCount: 0,
      dialogObservedCount: 0,
      dialogAcceptedCount: 0,
      dialogRejectedCount: 0,
      dialogClickAttemptCount: 0,
      dialogClickSuccessCount: 0,
      stopAttemptCount: 0,
      stopSuccessCount: 0,
      stopFailureCount: 0,
      captureRequestCount: 0,
      captureSuccessCount: 0,
      captureFailureCount: 0,
      pollErrorCount: 0,
      internalErrorCount: 0
    };
    this._lastDialog = null;
    this._lastClick = null;
    this._lastLateResolve = null;
  }

  // ------------------------------------------------------------------
  // 对外接口
  // ------------------------------------------------------------------

  /**
   * 申请 MediaProjection 授权并建立 capturer 会话。
   * 成功返回冻结的 { ok:true, state:'ACTIVE', sessionId, callerTimedOut:false, obtainedAt }。
   * 失败 reject ScreenProviderError（保留底层错误类型/原因）。
   * 调用方超时：reject { code:'SCREEN_PERMISSION_TIMEOUT' }；Provider 保持 AUTH_PENDING 并继续观察底层 Promise。
   *
   * @param {object} [callOptions]
   * @param {number} [callOptions.timeoutMs] 调用方等待超时（毫秒）；默认 options.defaultTimeoutMs
   * @param {boolean} [callOptions.autoClick] 本次是否允许自动点击“立即开始”；默认 options.autoClick
   */
  async requestPermission(callOptions) {
    const opts = isPlainObject(callOptions) ? callOptions : {};
    let timeoutMs;
    let autoClick;
    try {
      timeoutMs = opts.timeoutMs === undefined ? this._defaultTimeoutMs : validatePositiveNumber(opts.timeoutMs, 'timeoutMs');
      if (opts.autoClick !== undefined && typeof opts.autoClick !== 'boolean') {
        throw new ScreenProviderError(ERROR_CODES.INVALID_ARGUMENT, 'autoClick must be a boolean', { details: { option: 'autoClick' } });
      }
      autoClick = opts.autoClick === undefined ? this._autoClick : opts.autoClick;
    } catch (e) {
      if (e instanceof ScreenProviderError) {
        this._lastError = summarizeError(e);
        throw e;
      }
      const we = new ScreenProviderError(ERROR_CODES.INVALID_ARGUMENT, 'Invalid requestPermission options: ' + errMessage(e), { cause: e });
      this._lastError = summarizeError(we);
      throw we;
    }

    // ---- 并发/重复保护（同步完成，在任何 await 之前锁定状态） ----
    if (this._state === STATES.REQUESTING || this._state === STATES.AUTH_PENDING ||
        (this._session && this._session.requestPending === true)) {
      this._diag.duplicateRequestRejectCount++;
      const pendingErr = new ScreenProviderError(
        ERROR_CODES.REQUEST_PENDING,
        'A MediaProjection authorization request is already pending (state=' + this._state + '); refusing concurrent request',
        { details: { state: this._state, sessionId: this._session ? this._session.id : null, requestPending: true, busy: true } }
      );
      throw pendingErr;
    }
    if (this._state === STATES.ACTIVE) {
      this._diag.duplicateRequestRejectCount++;
      throw new ScreenProviderError(
        ERROR_CODES.ALREADY_AUTHORIZED,
        'ScreenProvider is already ACTIVE; stop() the current session before requesting a new one',
        { details: { state: this._state, sessionId: this._sessionId, hasCapturer: !!this._capturer } }
      );
    }
    if (this._state === STATES.ERROR) {
      throw new ScreenProviderError(
        ERROR_CODES.ERROR_STATE,
        'ScreenProvider is in ERROR state; stop() must complete actual cleanup before requesting again',
        { details: { state: this._state, sessionId: this._sessionId, hasCapturer: !!this._capturer } }
      );
    }
    if (this._state === STATES.DENIED) {
      // 拒绝/失败时的清理已经在 observer 中完成；显式走 DENIED -> IDLE 再开始新请求
      this._transition(STATES.IDLE, 'recover_after_denied');
      this._session = null;
      this._capturer = null;
      this._sessionId = null;
    }

    // 开始新请求时清除上一次错误摘要（历史错误不保留在 status.lastError）
    this._lastError = null;

    // ---- 解析真实模块（失败不改变状态） ----
    let mp;
    let acc;
    let deviceMod = null;
    try {
      mp = this._resolveModule('media_projection');
      acc = this._resolveModule('accessibility');
      deviceMod = this._tryResolveModule('device');
      if (!mp || typeof mp.requestScreenCapture !== 'function') {
        throw new Error('media_projection.requestScreenCapture is not a function');
      }
      if (!acc || typeof acc.select !== 'function' || typeof acc.currentPackage !== 'function' || typeof acc.currentActivity !== 'function') {
        throw new Error('accessibility module lacks select/currentPackage/currentActivity');
      }
    } catch (e) {
      const me = new ScreenProviderError(ERROR_CODES.MODULE_UNAVAILABLE, 'Required Bot.js module unavailable: ' + errMessage(e), { cause: e });
      this._lastError = summarizeError(me);
      throw me;
    }

    const screenSize = this._readScreenSize(deviceMod);
    const session = this._createSession(timeoutMs, autoClick, screenSize);
    this._session = session;
    this._capturer = null;
    this._sessionId = session.id;
    this._diag.permissionRequestCount++;
    session.requestedAt = isoNow();
    this._transition(STATES.REQUESTING, 'requestPermission');

    // ---- 调用真实 Node.js MediaProjection API（只调用一次） ----
    let requestResult = null;
    try {
      const requestOptions = {};
      if (mp.Orientation && mp.Orientation.AUTO !== undefined) requestOptions.orientation = mp.Orientation.AUTO;
      this._log('info', 'requestScreenCapture_call', { sessionId: session.id, timeoutMs: timeoutMs, autoClick: autoClick, requestOptions: requestOptions });
      requestResult = mp.requestScreenCapture(requestOptions);
    } catch (syncErr) {
      session.requestPending = false;
      this._diag.permissionDeniedCount++;
      this._session = null;
      this._capturer = null;
      this._sessionId = null;
      const wrapped = this._makeUnderlyingFailure(syncErr, 'requestScreenCapture threw synchronously', session);
      this._lastError = summarizeError(wrapped);
      this._transition(STATES.DENIED, 'request_threw_sync');
      throw wrapped;
    }

    if (!requestResult || typeof requestResult.then !== 'function') {
      // API 契约被破坏：不可恢复的 Provider 内部错误，等待 stop() 完成清理
      session.requestPending = false;
      const contractErr = new ScreenProviderError(
        ERROR_CODES.INTERNAL_ERROR,
        'media_projection.requestScreenCapture did not return a Promise (returned ' + typeof requestResult + ')',
        { details: { sessionId: session.id, returnedType: typeof requestResult } }
      );
      this._lastError = summarizeError(contractErr);
      this._transition(STATES.ERROR, 'request_not_promise');
      throw contractErr;
    }

    session.requestPending = true;
    session.pendingSince = Date.now();
    this._transition(STATES.AUTH_PENDING, 'request_promise_created');

    // 立即挂载 then(onFulfilled, onRejected)：观察底层 Promise 并彻底避免 unhandled rejection
    session.underlyingOutcome = Promise.resolve(requestResult).then(
      function (value) { return { resolved: true, value: value }; },
      function (error) { return { resolved: false, error: error }; }
    );

    // 异步观察底层结果（即使调用方稍后超时也持续观察）
    this._observeUnderlying(session).catch((observerErr) => {
      this._handleObserverFailure(session, observerErr);
    });

    // 异步轮询授权弹窗（可在调用方超时后继续，以便迟到 resolve 也能被接管/清理）
    this._startPolling(session, acc);

    // ---- 调用方超时与底层 Promise 分离 ----
    const callerPromise = new Promise(function (resolve, reject) {
      session.callerResolve = resolve;
      session.callerReject = reject;
    });
    session.callerPromise = callerPromise;

    let callerTimer = null;
    try {
      const timeoutPromise = new Promise((resolve, reject) => {
        callerTimer = setTimeout(() => {
          callerTimer = null;
          if (session.callerOutcome !== 'active') return;
          session.callerOutcome = 'timed_out';
          session.callerTimedOut = true;
          session.timedOutAt = isoNow();
          this._diag.permissionTimeoutCount++;
          // 关键：这里不停止轮询、不清空 session、不改状态，仍保持 AUTH_PENDING
          const timeoutErr = new ScreenProviderError(
            ERROR_CODES.PERMISSION_TIMEOUT,
            'requestPermission caller timed out after ' + timeoutMs + 'ms; underlying MediaProjection request is still pending (state=' + this._state + ')',
            {
              details: {
                timeoutMs: timeoutMs,
                timeoutAt: session.timedOutAt,
                sessionId: session.id,
                state: this._state,
                underlyingPending: session.requestPending === true,
                callerTimedOut: true,
                note: 'Caller timeout only stops waiting; it does not cancel the underlying Android MediaProjection request.'
              }
            }
          );
          this._lastError = summarizeError(timeoutErr);
          this._log('warn', 'caller_timeout', { sessionId: session.id, timeoutMs: timeoutMs, state: this._state, requestPending: session.requestPending });
          reject(timeoutErr);
        }, timeoutMs);
      });

      const result = await Promise.race([callerPromise, timeoutPromise]);
      return deepFreeze(result);
    } finally {
      if (callerTimer !== null) {
        clearTimeout(callerTimer);
        callerTimer = null;
      }
    }
  }

  /**
   * 从当前有效 capturer 读取单帧。
   * 返回真实 Bot.js Image 对象的【借用引用】；不是副本，Provider 不转移所有权。
   * 下一帧到来或 stop() 后旧 Image 可能失效/被 recycle；不要跨异步任务持有。
   * @param {object} [callOptions]
   * @param {number} [callOptions.timeoutMs] 等待首帧可用的调用方超时（毫秒）
   * @returns {Promise<object>} Bot.js Image
   */
  async getFrame(callOptions) {
    const opts = isPlainObject(callOptions) ? callOptions : {};
    let timeoutMs;
    try {
      timeoutMs = opts.timeoutMs === undefined ? this._frameTimeoutMs : validatePositiveNumber(opts.timeoutMs, 'timeoutMs');
    } catch (e) {
      this._diag.captureFailureCount++;
      this._lastError = summarizeError(e);
      throw e;
    }

    this._diag.captureRequestCount++;

    if (this._state !== STATES.ACTIVE) {
      const code = (this._state === STATES.REQUESTING || this._state === STATES.AUTH_PENDING)
        ? ERROR_CODES.AUTH_PENDING
        : (this._state === STATES.ERROR ? ERROR_CODES.ERROR_STATE : ERROR_CODES.NOT_AUTHORIZED);
      this._failFrame(code, 'getFrame requires an ACTIVE session (current state=' + this._state + ')', {
        state: this._state,
        isAuthorized: false,
        hasCapturer: !!this._capturer,
        sessionId: this._sessionId
      });
    }

    const session = this._session;
    const capturer = this._capturer;
    if (!session || !capturer || session.id !== this._sessionId) {
      this._transition(STATES.ERROR, 'active_session_invariant_broken');
      this._failFrame(ERROR_CODES.INTERNAL_ERROR, 'ACTIVE state is missing a consistent capturer/session reference', {
        state: this._state,
        sessionId: this._sessionId,
        hasCapturer: !!this._capturer
      });
    }
    if (typeof capturer.latestImageOrNull !== 'function') {
      this._transition(STATES.ERROR, 'capturer_missing_latestImageOrNull');
      this._failFrame(ERROR_CODES.INVALID_CAPTURER, 'Active ScreenCapturer has no latestImageOrNull() method', {
        sessionId: session.id
      });
    }

    let img = null;
    try {
      img = capturer.latestImageOrNull();
    } catch (e) {
      this._transition(STATES.ERROR, 'latestImageOrNull_threw');
      this._failFrame(ERROR_CODES.FRAME_UNAVAILABLE, 'ScreenCapturer.latestImageOrNull() threw: ' + errMessage(e), {
        sessionId: session.id
      }, e);
    }

    if (!img) {
      if (typeof capturer.awaitForImageAvailable !== 'function') {
        this._failFrame(ERROR_CODES.FRAME_UNAVAILABLE, 'No image available and capturer has no awaitForImageAvailable()', {
          sessionId: session.id
        });
      }
      let waitResult = null;
      try {
        waitResult = await awaitWithTimeout(capturer.awaitForImageAvailable(), timeoutMs);
      } catch (e) {
        this._failFrame(ERROR_CODES.FRAME_UNAVAILABLE, 'awaitForImageAvailable() threw: ' + errMessage(e), {
          sessionId: session.id
        }, e);
      }
      // await 期间可能发生 stop() / 会话切换：必须重新校验，绝不读取旧 capturer
      if (this._state !== STATES.ACTIVE || this._session !== session || this._capturer !== capturer) {
        this._failFrame(ERROR_CODES.SESSION_CHANGED, 'Screen session changed while waiting for an image; refusing to use stale capturer', {
          state: this._state,
          sessionId: this._sessionId,
          waitedMs: timeoutMs
        });
      }
      if (waitResult && waitResult.timedOut) {
        this._failFrame(ERROR_CODES.FRAME_TIMEOUT, 'getFrame timed out after ' + timeoutMs + 'ms waiting for image availability', {
          timeoutMs: timeoutMs,
          sessionId: session.id
        });
      }
      try {
        img = capturer.latestImageOrNull();
      } catch (e) {
        this._transition(STATES.ERROR, 'latestImageOrNull_threw_after_wait');
        this._failFrame(ERROR_CODES.FRAME_UNAVAILABLE, 'ScreenCapturer.latestImageOrNull() threw after wait: ' + errMessage(e), {
          sessionId: session.id
        }, e);
      }
      if (!img) {
        this._failFrame(ERROR_CODES.FRAME_UNAVAILABLE, 'No image available from active capturer after awaitForImageAvailable()', {
          sessionId: session.id
        });
      }
    }

    // 返回前再次核对会话未变（防止等待/读取期间 stop()）
    if (this._state !== STATES.ACTIVE || this._session !== session || this._capturer !== capturer) {
      this._failFrame(ERROR_CODES.SESSION_CHANGED, 'Screen session stopped or changed before image could be returned', {
        state: this._state,
        sessionId: this._sessionId
      });
    }

    let w;
    let h;
    try {
      w = img.width;
      h = img.height;
    } catch (e) {
      this._failFrame(ERROR_CODES.FRAME_INVALID, 'Image width/height are unreadable: ' + errMessage(e), { sessionId: session.id }, e);
    }
    if (typeof w !== 'number' || typeof h !== 'number' || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      this._failFrame(ERROR_CODES.FRAME_INVALID, 'Image has invalid dimensions: ' + String(w) + 'x' + String(h), {
        sessionId: session.id,
        width: w === undefined ? null : w,
        height: h === undefined ? null : h
      });
    }

    this._diag.captureSuccessCount++;
    return img;
  }

  /**
   * 结束当前 capturer 会话。重复调用安全。
   * 成功返回冻结的 { ok:true, alreadyStopped:boolean, stoppedSessionId:string|null, state:'IDLE' }。
   * AUTH_PENDING 时无法取消底层请求：reject SCREEN_STOP_BLOCKED_PENDING_AUTH，状态不变。
   * capturer.stop() 失败：reject SCREEN_STOP_FAILED，保留引用并进入 ERROR，等待重试 stop() 实际清理后再恢复。
   */
  async stop() {
    const prev = this._state;

    if (prev === STATES.REQUESTING || prev === STATES.AUTH_PENDING ||
        (this._session && this._session.requestPending === true)) {
      this._diag.stopAttemptCount++;
      this._diag.stopFailureCount++;
      const blocked = new ScreenProviderError(
        ERROR_CODES.STOP_BLOCKED_PENDING_AUTH,
        'stop() cannot cancel a pending MediaProjection authorization request; wait for the user/system dialog to resolve',
        { details: { state: prev, sessionId: this._sessionId, requestPending: true, underlyingCancelApiAvailable: false } }
      );
      this._lastError = summarizeError(blocked);
      this._log('warn', 'stop_blocked_pending_auth', { state: prev, sessionId: this._sessionId });
      throw blocked;
    }

    if (prev === STATES.IDLE && !this._capturer) {
      this._diag.stopAttemptCount++;
      this._diag.stopSuccessCount++;
      return deepFreeze({ ok: true, alreadyStopped: true, stoppedSessionId: null, state: STATES.IDLE });
    }

    if (prev === STATES.DENIED && !this._capturer) {
      this._diag.stopAttemptCount++;
      this._diag.stopSuccessCount++;
      this._transition(STATES.IDLE, 'stop_after_denied_cleanup');
      this._session = null;
      this._sessionId = null;
      return deepFreeze({ ok: true, alreadyStopped: true, cleanedState: STATES.DENIED, stoppedSessionId: null, state: STATES.IDLE });
    }

    if (prev === STATES.ACTIVE || prev === STATES.ERROR) {
      const capturer = this._capturer;
      const sessionId = this._sessionId;

      if (!capturer) {
        if (prev === STATES.ERROR) {
          // ERROR 且无 capturer/无 pending 请求：清理会话引用后恢复
          this._diag.stopAttemptCount++;
          this._diag.stopSuccessCount++;
          if (this._session) this._stopPolling(this._session);
          this._session = null;
          this._sessionId = null;
          this._transition(STATES.IDLE, 'stop_error_state_cleaned');
          return deepFreeze({ ok: true, alreadyStopped: true, cleanedState: STATES.ERROR, stoppedSessionId: null, state: STATES.IDLE });
        }
        // ACTIVE 却没有 capturer：不变量破坏，进入 ERROR
        this._diag.stopAttemptCount++;
        this._diag.stopFailureCount++;
        this._transition(STATES.ERROR, 'active_without_capturer');
        const broken = new ScreenProviderError(ERROR_CODES.INTERNAL_ERROR, 'ACTIVE state has no capturer reference to stop', {
          details: { previousState: prev, sessionId: sessionId }
        });
        this._lastError = summarizeError(broken);
        throw broken;
      }

      this._diag.stopAttemptCount++;
      try {
        if (typeof capturer.stop !== 'function') {
          throw new TypeError('capturer.stop is not a function');
        }
        // 真实调用 ScreenCapturer.stop()（同步实现也用 Promise.resolve 兼容）
        await Promise.resolve(capturer.stop());
        if (this._session) this._stopPolling(this._session);
        this._capturer = null;
        this._session = null;
        this._sessionId = null;
        this._diag.stopSuccessCount++;
        this._transition(STATES.IDLE, 'stop_succeeded');
        this._log('info', 'capturer_stopped', { stoppedSessionId: sessionId, previousState: prev });
        return deepFreeze({ ok: true, alreadyStopped: false, stoppedSessionId: sessionId, state: STATES.IDLE });
      } catch (e) {
        this._diag.stopFailureCount++;
        const stopErr = new ScreenProviderError(
          ERROR_CODES.STOP_FAILED,
          'ScreenCapturer.stop() failed: ' + errMessage(e),
          { cause: e, details: { sessionId: sessionId, previousState: prev, referenceRetained: true } }
        );
        this._lastError = summarizeError(stopErr);
        if (this._state !== STATES.ERROR) {
          this._transition(STATES.ERROR, 'capturer_stop_failed');
        }
        this._log('error', 'capturer_stop_failed', { sessionId: sessionId, error: summarizeError(stopErr) });
        throw stopErr;
      }
    }

    this._diag.stopAttemptCount++;
    this._diag.stopFailureCount++;
    const unexpected = new ScreenProviderError(ERROR_CODES.INTERNAL_ERROR, 'stop() reached unexpected state: ' + prev, {
      details: { state: prev }
    });
    this._lastError = summarizeError(unexpected);
    throw unexpected;
  }

  /** 返回当前状态快照（深冻结，外部修改不会影响 Provider 内部） */
  getStatus() {
    return deepFreeze({
      state: this._state,
      isAuthorized: this._state === STATES.ACTIVE && !!this._capturer,
      hasCapturer: !!this._capturer,
      requestPending: this._isRequestPending(),
      sessionId: this._sessionId || null,
      lastError: this._lastError ? cloneSafe(this._lastError) : null,
      lastStateChangeTime: this._lastStateChangeTime,
      callerTimedOut: !!(this._session && this._session.callerTimedOut === true)
    });
  }

  /** 返回只读诊断快照；字段数量固定，不保存无界历史 */
  getDiagnostics() {
    const d = this._diag;
    return deepFreeze({
      state: this._state,
      lastError: this._lastError ? cloneSafe(this._lastError) : null,
      permissionRequestCount: d.permissionRequestCount,
      permissionSuccessCount: d.permissionSuccessCount,
      permissionDeniedCount: d.permissionDeniedCount,
      permissionTimeoutCount: d.permissionTimeoutCount,
      duplicateRequestRejectCount: d.duplicateRequestRejectCount,
      lateResolveCount: d.lateResolveCount,
      lateRejectCount: d.lateRejectCount,
      lateCapturerStopAttemptCount: d.lateCapturerStopAttemptCount,
      lateCapturerStopSuccessCount: d.lateCapturerStopSuccessCount,
      activeCapturerSessionCount: this._capturer ? 1 : 0,
      stopAttemptCount: d.stopAttemptCount,
      stopSuccessCount: d.stopSuccessCount,
      stopFailureCount: d.stopFailureCount,
      captureRequestCount: d.captureRequestCount,
      captureSuccessCount: d.captureSuccessCount,
      captureFailureCount: d.captureFailureCount,
      dialogObservedCount: d.dialogObservedCount,
      dialogAcceptedCount: d.dialogAcceptedCount,
      dialogRejectedCount: d.dialogRejectedCount,
      dialogClickAttemptCount: d.dialogClickAttemptCount,
      dialogClickSuccessCount: d.dialogClickSuccessCount,
      pollErrorCount: d.pollErrorCount,
      internalErrorCount: d.internalErrorCount,
      lastDialog: this._lastDialog ? cloneSafe(this._lastDialog) : null,
      lastClick: this._lastClick ? cloneSafe(this._lastClick) : null,
      lastLateResolve: this._lastLateResolve ? cloneSafe(this._lastLateResolve) : null
    });
  }

  // ------------------------------------------------------------------
  // 内部：模块 / 会话 / 状态 / 日志
  // ------------------------------------------------------------------

  _resolveModule(name) {
    if (this._moduleOverrides && Object.prototype.hasOwnProperty.call(this._moduleOverrides, name)) {
      const injected = this._moduleOverrides[name];
      if (injected === null || injected === undefined) {
        throw new Error('injected module "' + name + '" is null/undefined');
      }
      return injected;
    }
    // eslint-disable-next-line global-require
    return require(name);
  }

  _tryResolveModule(name) {
    try { return this._resolveModule(name); } catch (_) { return null; }
  }

  _readScreenSize(deviceMod) {
    let width = null;
    let height = null;
    try {
      const dev = deviceMod && deviceMod.device ? deviceMod.device : null;
      const dm = dev && dev.displayMetrics ? dev.displayMetrics : null;
      width = dm ? positiveIntOrNull(dm.widthPixels) : null;
      height = dm ? positiveIntOrNull(dm.heightPixels) : null;
    } catch (_) {
      width = null;
      height = null;
    }
    return { width: width, height: height, known: !!(width && height) };
  }

  _createSession(timeoutMs, autoClick, screenSize) {
    const id = 'screen-session-' + (this._nextSessionNumber++);
    return {
      id: id,
      createdAt: isoNow(),
      requestedAt: null,
      pendingSince: null,
      activeSince: null,
      callerTimedOut: false,
      timedOutAt: null,
      requestPending: false,
      callerOutcome: 'active', // active | timed_out | settled_success | settled_denied | settled_error
      callerResolve: null,
      callerReject: null,
      callerPromise: null,
      underlyingOutcome: null,
      capturer: null,
      timeoutMs: timeoutMs,
      autoClick: autoClick,
      screenWidth: screenSize.width,
      screenHeight: screenSize.height,
      screenKnown: screenSize.known,
      pollActive: false,
      pollTimer: null,
      pollWake: null,
      pollErrors: 0,
      dialogObserved: false,
      dialogAcceptedCounted: false,
      dialogRejectedCounted: false,
      autoClickDisabledNoted: false,
      clickAttempted: false,
      clickResult: null
    };
  }

  _isRequestPending() {
    if (this._state === STATES.REQUESTING || this._state === STATES.AUTH_PENDING) return true;
    return !!(this._session && this._session.requestPending === true);
  }

  _transition(nextState, reason) {
    const prev = this._state;
    if (prev === nextState) return;
    const allowed = ALLOWED_TRANSITIONS[prev] || [];
    if (allowed.indexOf(nextState) < 0) {
      const err = new ScreenProviderError(
        ERROR_CODES.INTERNAL_ERROR,
        'Invalid ScreenProvider state transition: ' + prev + ' -> ' + nextState + ' (' + reason + ')',
        { details: { from: prev, to: nextState, reason: reason || null } }
      );
      this._lastError = summarizeError(err);
      this._log('error', 'invalid_state_transition', summarizeError(err));
      throw err;
    }
    this._state = nextState;
    this._lastStateChangeTime = isoNow();
    this._log('info', 'state_change', {
      from: prev,
      to: nextState,
      reason: reason || null,
      sessionId: this._sessionId || null,
      hasCapturer: !!this._capturer
    });
  }

  _log(level, message, extra) {
    try {
      const logger = this._logger;
      if (!logger || typeof logger[level] !== 'function') return;
      logger[level]('[screen-provider] ' + message, extra);
    } catch (_) {
      // 日志适配器异常不能影响 Provider 状态机
    }
  }

  _makeUnderlyingFailure(cause, prefix, session) {
    const underlyingName = errName(cause);
    const underlyingMessage = errMessage(cause);
    return new ScreenProviderError(
      ERROR_CODES.PERMISSION_DENIED,
      'MediaProjection authorization failed or was denied' + (prefix ? ' (' + prefix + ')' : '') + ': ' + underlyingName + ': ' + underlyingMessage,
      {
        cause: cause,
        details: {
          sessionId: session ? session.id : null,
          stateAtFailure: this._state,
          underlyingName: underlyingName,
          underlyingMessage: underlyingMessage
        }
      }
    );
  }

  _failFrame(code, message, details, cause) {
    this._diag.captureFailureCount++;
    const e = new ScreenProviderError(code, message, { cause: cause || null, details: details || null });
    this._lastError = summarizeError(e);
    this._log('warn', 'getFrame_failed', summarizeError(e));
    throw e;
  }

  // ------------------------------------------------------------------
  // 内部：底层授权结果观察
  // ------------------------------------------------------------------

  async _observeUnderlying(session) {
    let outcome;
    try {
      outcome = await session.underlyingOutcome;
    } catch (e) {
      // underlyingOutcome 已通过 then 双回调转换，不应 reject；防御性处理
      outcome = { resolved: false, error: e };
    }
    if (this._session !== session) return;

    // 先停止弹窗轮询，保证不会遗留定时器
    this._stopPolling(session);
    session.requestPending = false;
    session.pendingSince = null;

    if (outcome.resolved) {
      const capturer = outcome.value;
      const capturerCtor = (capturer && capturer.constructor && capturer.constructor.name) ? String(capturer.constructor.name) : typeof capturer;
      const valid = !!(capturer && (typeof capturer === 'object' || typeof capturer === 'function') &&
        typeof capturer.stop === 'function' &&
        typeof capturer.latestImageOrNull === 'function');

      if (!valid) {
        let stopAttempted = false;
        let stopError = null;
        if (capturer && typeof capturer.stop === 'function') {
          stopAttempted = true;
          try { await Promise.resolve(capturer.stop()); } catch (e) { stopError = e; }
        }
        const invalidErr = new ScreenProviderError(
          ERROR_CODES.INVALID_CAPTURER,
          'MediaProjection resolved with an invalid ScreenCapturer object (ctor=' + capturerCtor + ')',
          {
            cause: stopError,
            details: { sessionId: session.id, capturerCtor: capturerCtor, stopAttempted: stopAttempted, stopSucceeded: stopAttempted && !stopError }
          }
        );
        this._lastError = summarizeError(invalidErr);
        session.callerOutcome = session.callerOutcome === 'timed_out' ? 'timed_out' : 'settled_error';
        if (session.callerOutcome === 'settled_error' && typeof session.callerReject === 'function') {
          session.callerReject(invalidErr);
        }
        // 无效 capturer 不接入为有效会话；进入 ERROR，stop() 清空会话后可恢复
        this._capturer = null;
        this._sessionId = session.id;
        this._transition(STATES.ERROR, 'invalid_capturer');
        return;
      }

      if (session.callerOutcome === 'active') {
        // 正常授权成功
        session.callerOutcome = 'settled_success';
        session.capturer = capturer;
        session.activeSince = isoNow();
        this._capturer = capturer;
        this._sessionId = session.id;
        this._diag.permissionSuccessCount++;
        this._transition(STATES.ACTIVE, 'request_resolved');
        this._log('info', 'request_resolved', { sessionId: session.id, capturerCtor: capturerCtor });
        if (typeof session.callerResolve === 'function') {
          session.callerResolve({
            ok: true,
            state: STATES.ACTIVE,
            sessionId: session.id,
            callerTimedOut: false,
            obtainedAt: isoNow()
          });
        }
        return;
      }

      if (session.callerOutcome === 'timed_out') {
        // 迟到 resolve：调用方已经超时，没有新的有效接管者。
        // 不悄悄遗留下来 capturer：按真实生命周期短暂取得所有权，立即清理并调用 stop()，确认后恢复 IDLE。
        //
        // 真实设备实测（Phase 2B.1 T5）：若在底层 Promise resolve 的同一微任务里立刻调用 capturer.stop()，
        // Provider 状态可正常回 IDLE，但 Bot.js 的 Node 引擎进程不会退出（脚本主流程结束后仍为 running；
        // 裸 media_projection 复现同样现象，process._getActiveHandles() 为空）。
        // 先等待一次“首帧可用”（awaitForImageAvailable，带 frameTimeoutMs 上限）再 stop，
        // 实测约 80ms 后 stop 成功且引擎正常退出。这里是等待真实 capturer 就绪，不是固定 FPS 等待。
        this._diag.lateResolveCount++;
        const late = {
          at: isoNow(),
          sessionId: session.id,
          capturerCtor: capturerCtor,
          firstFrameWait: { attempted: false, timedOut: false, error: null, elapsedMs: 0 },
          stopAttempted: false,
          stopSucceeded: false,
          error: null
        };
        session.capturer = capturer;
        this._capturer = capturer;
        this._sessionId = session.id;
        this._transition(STATES.ACTIVE, 'late_resolve_take_ownership');
        if (typeof capturer.awaitForImageAvailable === 'function') {
          late.firstFrameWait.attempted = true;
          const fwT0 = Date.now();
          try {
            const fw = await awaitWithTimeout(capturer.awaitForImageAvailable(), this._frameTimeoutMs);
            late.firstFrameWait.timedOut = !!(fw && fw.timedOut);
          } catch (fwErr) {
            late.firstFrameWait.error = summarizeError(fwErr);
          }
          late.firstFrameWait.elapsedMs = Date.now() - fwT0;
          this._log('info', 'late_resolve_first_frame_wait', { sessionId: session.id, firstFrameWait: late.firstFrameWait });
        }
        // 等待期间外部若已通过 stop() 完成清理，则不再重复 stop
        if (this._state !== STATES.ACTIVE || this._session !== session || this._capturer !== capturer) {
          late.note = 'external_cleanup_during_late_first_frame_wait';
          this._lastLateResolve = late;
          this._log('warn', 'late_resolve_cleanup_completed_externally', late);
          return;
        }
        this._diag.lateCapturerStopAttemptCount++;
        late.stopAttempted = true;
        this._log('warn', 'late_resolve_detected_stopping_capturer', { sessionId: session.id, capturerCtor: capturerCtor });
        try {
          await Promise.resolve(capturer.stop());
          late.stopSucceeded = true;
          this._diag.lateCapturerStopSuccessCount++;
          this._capturer = null;
          session.capturer = null;
          this._session = null;
          this._sessionId = null;
          this._lastLateResolve = late;
          this._transition(STATES.IDLE, 'late_resolve_capturer_stopped');
          this._log('info', 'late_resolve_cleaned', late);
        } catch (stopErr) {
          late.error = summarizeError(stopErr);
          this._lastLateResolve = late;
          const stopErrWrapped = new ScreenProviderError(
            ERROR_CODES.STOP_FAILED,
            'Failed to stop late-resolved ScreenCapturer: ' + errMessage(stopErr),
            { cause: stopErr, details: { sessionId: session.id, lateResolve: true, referenceRetained: true } }
          );
          this._lastError = summarizeError(stopErrWrapped);
          // 保留 _capturer 引用以便调用者通过 stop() 重试真实清理；ERROR -> IDLE 必须经过成功 stop
          this._transition(STATES.ERROR, 'late_resolve_stop_failed');
          this._log('error', 'late_resolve_stop_failed', summarizeError(stopErrWrapped));
        }
        return;
      }

      // 理论上不可达（callerOutcome 已 settle）：保守进入 ERROR，避免默默丢 capturer
      const unexpectedState = new ScreenProviderError(
        ERROR_CODES.INTERNAL_ERROR,
        'Authorization resolved with unexpected caller outcome: ' + String(session.callerOutcome),
        { details: { sessionId: session.id, callerOutcome: session.callerOutcome } }
      );
      this._lastError = summarizeError(unexpectedState);
      this._capturer = capturer;
      this._sessionId = session.id;
      this._transition(STATES.ERROR, 'resolved_unexpected_caller_outcome');
      return;
    }

    // ---- 底层请求 reject：用户拒绝 / 取消 / 系统失败 ----
    const cause = outcome.error;
    const wasTimedOut = session.callerOutcome === 'timed_out';
    if (wasTimedOut) this._diag.lateRejectCount++;
    const wrapped = this._makeUnderlyingFailure(cause, wasTimedOut ? 'rejected after caller timeout' : 'request rejected', session);
    this._lastError = summarizeError(wrapped);
    this._diag.permissionDeniedCount++;
    this._capturer = null;
    session.capturer = null;
    session.callerOutcome = wasTimedOut ? 'timed_out' : 'settled_denied';
    this._session = null;
    this._sessionId = null;
    this._transition(STATES.DENIED, wasTimedOut ? 'late_reject_after_timeout' : 'underlying_rejected');
    this._log('warn', 'request_rejected', summarizeError(wrapped));
    if (!wasTimedOut && typeof session.callerReject === 'function') {
      session.callerReject(wrapped);
    }
  }

  _handleObserverFailure(session, observerErr) {
    try {
      this._diag.internalErrorCount++;
      if (session) this._stopPolling(session);
      const wrapped = new ScreenProviderError(
        ERROR_CODES.INTERNAL_ERROR,
        'Unexpected ScreenProvider error while observing authorization result: ' + errMessage(observerErr),
        { cause: observerErr, details: { sessionId: session ? session.id : null, previousState: this._state } }
      );
      this._lastError = summarizeError(wrapped);
      if (session) {
        session.requestPending = false;
        if (session.callerOutcome === 'active') {
          session.callerOutcome = 'settled_error';
          if (typeof session.callerReject === 'function') session.callerReject(wrapped);
        }
      }
      if (this._state !== STATES.ERROR) {
        this._transition(STATES.ERROR, 'observer_exception');
      }
    } catch (e) {
      this._log('error', 'observer_failure_handler_error', { error: summarizeError(e) });
    }
  }

  // ------------------------------------------------------------------
  // 内部：授权弹窗轮询与严格约束点击
  // ------------------------------------------------------------------

  _startPolling(session, acc) {
    session.pollActive = true;
    session.pollDone = (async () => {
      while (session.pollActive && this._state === STATES.AUTH_PENDING && this._session === session) {
        session.pollIterations = (session.pollIterations || 0) + 1;
        try {
          const res = await this._inspectAuthDialog(session, acc);
          if (!session.pollActive || this._state !== STATES.AUTH_PENDING || this._session !== session) break;
          if (res && res.found) {
            if (!session.dialogObserved) {
              session.dialogObserved = true;
              this._diag.dialogObservedCount++;
              this._lastDialog = {
                at: isoNow(),
                ok: !!res.ok,
                reasons: res.reasons || null,
                pkg: res.pkg || null,
                act: res.act || null,
                titleText: res.title && res.title.text ? res.title.text : null,
                buttonText: res.button && res.button.text ? res.button.text : null,
                buttonBounds: res.button && res.button.bounds ? res.button.bounds : null
              };
              this._log('info', 'auth_dialog_detected', this._lastDialog);
            }
            if (!res.ok) {
              if (!session.dialogRejectedCounted) {
                session.dialogRejectedCounted = true;
                this._diag.dialogRejectedCount++;
                this._log('warn', 'auth_dialog_rejected_unsafe', { reasons: res.reasons, pkg: res.pkg, act: res.act });
              }
            } else {
              if (!session.dialogAcceptedCounted) {
                session.dialogAcceptedCounted = true;
                this._diag.dialogAcceptedCount++;
              }
              if (!session.autoClick) {
                if (!session.autoClickDisabledNoted) {
                  session.autoClickDisabledNoted = true;
                  this._log('info', 'auth_dialog_auto_click_disabled', { sessionId: session.id });
                }
              } else if (!session.clickAttempted) {
                // 每次授权尝试最多点击一次；点击前已通过 7 重约束
                session.clickAttempted = true;
                this._diag.dialogClickAttemptCount++;
                const clickAt = isoNow();
                let ret = false;
                let clickErr = null;
                try {
                  const clickRes = await awaitWithTimeout(res.buttonObj.click(), this._clickTimeoutMs);
                  if (clickRes && clickRes.timedOut) {
                    clickErr = new Error('UiObject.click() timed out after ' + this._clickTimeoutMs + 'ms');
                  } else {
                    ret = clickRes ? clickRes.value : false;
                  }
                } catch (e) {
                  clickErr = e;
                }
                session.clickResult = clickErr ? ('ERR:' + errMessage(clickErr)) : ret;
                this._lastClick = {
                  at: clickAt,
                  sessionId: session.id,
                  target: 'button1/立即开始',
                  attempted: true,
                  result: ret === true,
                  error: clickErr ? errMessage(clickErr) : null
                };
                if (ret === true && !clickErr) this._diag.dialogClickSuccessCount++;
                this._log('info', 'auth_dialog_click_result', this._lastClick);
              }
            }
          }
        } catch (e) {
          session.pollErrors++;
          this._diag.pollErrorCount++;
          if (session.pollErrors <= 3) {
            this._log('warn', 'auth_dialog_poll_error', { sessionId: session.id, error: summarizeError(e) });
          }
        }
        if (!session.pollActive) break;
        await this._pollSleep(session);
      }
    })().catch((e) => {
      this._diag.pollErrorCount++;
      this._log('error', 'poll_loop_fatal', { sessionId: session.id, error: summarizeError(e) });
    });
  }

  _pollSleep(session) {
    return new Promise(function (resolve) {
      if (!session.pollActive) { resolve(); return; }
      let settled = false;
      const wake = function () {
        if (settled) return;
        settled = true;
        if (session.pollTimer !== null) { clearTimeout(session.pollTimer); session.pollTimer = null; }
        session.pollWake = null;
        resolve();
      };
      session.pollWake = wake;
      session.pollTimer = setTimeout(wake, this._pollIntervalMs);
    }.bind(this));
  }

  _stopPolling(session) {
    if (!session) return;
    session.pollActive = false;
    if (session.pollWake) {
      const wake = session.pollWake;
      session.pollWake = null;
      wake();
    }
    if (session.pollTimer !== null) {
      clearTimeout(session.pollTimer);
      session.pollTimer = null;
    }
  }

  async _inspectAuthDialog(session, acc) {
    let pkg = '';
    let act = '';
    try { pkg = await Promise.resolve(acc.currentPackage()); } catch (_) { pkg = ''; }
    try { act = await Promise.resolve(acc.currentActivity()); } catch (_) { act = ''; }
    pkg = pkg === null || pkg === undefined ? '' : String(pkg);
    act = act === null || act === undefined ? '' : String(act);
    if (pkg !== SYSTEM_UI_PKG || !MEDIA_PROJECTION_ACTIVITY_RE.test(act)) {
      return { found: false, pkg: pkg, act: act };
    }

    let title = null;
    try { title = await acc.select({ text: TITLE_TEXT_RE }).firstOrNull(); } catch (e) {
      return { found: false, pkg: pkg, act: act, error: errMessage(e) };
    }
    if (!title) return { found: false, pkg: pkg, act: act };
    const ts = snapUiObject(title);
    if (!(ts.packageName === SYSTEM_UI_PKG && ts.id === 'dialog_title' && ts.className === 'android.widget.TextView' && TITLE_TEXT_RE.test(String(ts.text || '').trim()))) {
      return { found: false, pkg: pkg, act: act, rejected: 'title_identity', title: ts };
    }

    let button = null;
    try { button = await acc.select({ text: ALLOW_TEXT_RE, clickable: true }).firstOrNull(); } catch (e) {
      return { found: true, ok: false, pkg: pkg, act: act, title: ts, reasons: { buttonLookupError: errMessage(e) } };
    }
    if (!button) {
      return { found: true, ok: false, pkg: pkg, act: act, title: ts, reasons: { buttonFound: false } };
    }
    const bs = snapUiObject(button);
    let cancel = null;
    try { cancel = await acc.select({ text: CANCEL_TEXT_RE }).firstOrNull(); } catch (_) { cancel = null; }
    const cs = snapUiObject(cancel);

    const bounds = bs.bounds;
    const screenKnown = session.screenKnown === true;
    const screenW = session.screenWidth;
    const screenH = session.screenHeight;
    const boundsOk = !!(screenKnown && bounds && Array.isArray(bounds) &&
      bounds[0] >= 0 && bounds[1] >= 0 && bounds[2] <= screenW && bounds[3] <= screenH &&
      bounds[2] > bounds[0] && bounds[3] > bounds[1]);
    const cancelOk = !!(cs && cs.packageName === SYSTEM_UI_PKG && cs.id === 'button2' &&
      CANCEL_TEXT_RE.test(String(cs.text || '').trim()) && cs.bounds && bounds && cs.bounds[1] === bounds[1]);
    const reasons = {
      activityOk: true,
      titleIdentityOk: true,
      textOk: ALLOW_TEXT_RE.test(String(bs.text || '').trim()),
      classOk: bs.className === 'android.widget.Button',
      pkgOk: bs.packageName === SYSTEM_UI_PKG,
      shortIdOk: bs.id === 'button1',
      clickableOk: bs.clickable === true && bs.enabled !== false,
      boundsOk: boundsOk,
      screenKnown: screenKnown,
      cancelOk: cancelOk
    };
    const ok = Object.keys(reasons).every(function (k) { return reasons[k] === true; });
    return { found: true, ok: ok, reasons: reasons, pkg: pkg, act: act, title: ts, button: bs, cancel: cs, buttonObj: button };
  }
}

/**
 * 工厂函数
 * @param {object} [options] 见 ScreenProvider 构造函数
 * @returns {ScreenProvider}
 */
function createScreenProvider(options) {
  return new ScreenProvider(options);
}

module.exports = {
  createScreenProvider,
  ScreenProvider,
  ScreenProviderError,
  STATES,
  ERROR_CODES,
  DEFAULT_OPTIONS
};