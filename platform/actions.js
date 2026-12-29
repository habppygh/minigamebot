'use strict';

/**
 * MiniGameBot - platform/actions.js
 * Phase 2B.3.2: Serialized Actions module (design + local implementation).
 * Phase 2B.3.2.1: Add lifecycle state fields (underlyingSettled/cancelRequested/cancelConfirmed),
 *   BACKEND_IDLE/BUSY/STUCK diagnostics (threshold diagnosis only, never auto-release queue),
 *   accessibility permission/service error classification, and fixed timedOutAt.
 * Phase 2B.3.2.2: Add top-level getStatus().underlyingSettled (false while inFlight, null when idle).
 * Phase 2B.3.6.2: Add explicit result semantics separating (A/B) Actions backend call completion
 *   from (C) target UI effect confirmation. Existing ok/result/succeeded fields are retained for
 *   compatibility, but documented as backend-layer only; targetEffectStatus is always
 *   TARGET_EFFECT_UNVERIFIED until a real target-UI verification mechanism exists.
 *
 * 设计依据（Phase 2B.3.1 静态审计）：
 *   - 首选后端为 Bot.js Node.js 公开 `accessibility` 模块；
 *   - `accessibility` 手势 Promise 只有 resolve(true/false)，没有 reject/timeout/cancel；
 *   - 调用方超时 != 底层手势结束：本模块在调用方超时后不释放执行队列，底层 Promise 未 settle 前
 *     绝不下发下一条动作，避免两条手势重叠执行。
 *
 * 边界：
 *   - 本模块不接入 main.node.js，不自动执行任何设备输入；
 *   - 本阶段仅通过注入替身做本地逻辑单测，未做设备输入实测；
 *   - 坐标按当前屏幕像素直接传递，不做 dp/density 转换；执行前按最新屏幕尺寸做边界校验。
 */

const DEFAULT_OPTIONS = Object.freeze({
  defaultTimeoutMs: 15000,
  maxQueueSize: 32,
  maxHistory: 50,
  stuckThresholdMs: 30000
});

const BACKEND_STATES = Object.freeze({
  IDLE: 'BACKEND_IDLE',
  BUSY: 'BACKEND_BUSY',
  STUCK: 'BACKEND_STUCK'
});

const ERROR_CODES = Object.freeze({
  INVALID_ARGUMENT: 'ACTIONS_INVALID_ARGUMENT',
  SCREEN_UNAVAILABLE: 'ACTIONS_SCREEN_UNAVAILABLE',
  OUT_OF_BOUNDS: 'ACTIONS_OUT_OF_BOUNDS',
  QUEUE_FULL: 'ACTIONS_QUEUE_FULL',
  MODULE_UNAVAILABLE: 'ACTIONS_MODULE_UNAVAILABLE',
  BACKEND_UNAVAILABLE: 'ACTIONS_BACKEND_UNAVAILABLE',
  BACKEND_ERROR: 'ACTIONS_BACKEND_ERROR',
  PERMISSION_DENIED: 'ACTIONS_PERMISSION_DENIED',
  REJECTED: 'ACTIONS_REJECTED',
  PROTOCOL_ERROR: 'ACTIONS_PROTOCOL_ERROR',
  TIMEOUT_QUEUED: 'ACTIONS_TIMEOUT_QUEUED',
  TIMEOUT_IN_FLIGHT: 'ACTIONS_TIMEOUT_IN_FLIGHT',
  INTERNAL_ERROR: 'ACTIONS_INTERNAL_ERROR'
});

const ACTION_KINDS = Object.freeze([
  'tap', 'longPress', 'press', 'swipe', 'gesture', 'gestures', 'globalAction'
]);

// Layer A/B: whether the Actions backend received and completed the underlying API call.
// This is NOT evidence of Layer C (target UI effect).
const BACKEND_COMPLETION_STATUSES = Object.freeze({
  NOT_DISPATCHED: 'BACKEND_NOT_DISPATCHED',
  PENDING: 'BACKEND_PENDING',
  COMPLETED: 'BACKEND_COMPLETED',
  FAILED: 'BACKEND_FAILED'
});

// Layer C: target UI effect confirmation. No current backend has a reliable mechanism to
// confirm that the target View received/handled the input, so current actions always report
// UNVERIFIED. CONFIRMED/NOT_OBSERVED are reserved and must not be emitted without evidence.
const TARGET_EFFECT_STATUSES = Object.freeze({
  UNVERIFIED: 'TARGET_EFFECT_UNVERIFIED',
  CONFIRMED: 'TARGET_EFFECT_CONFIRMED',
  NOT_OBSERVED: 'TARGET_EFFECT_NOT_OBSERVED'
});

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

const CLOCK_SOURCE = (typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function')
  ? 'process.hrtime.bigint'
  : ((typeof process !== 'undefined' && typeof process.hrtime === 'function') ? 'process.hrtime' : 'Date.now(fallback-nonstrict)');

function monotonicNowMs() {
  try {
    if (typeof process.hrtime.bigint === 'function') {
      const ns = process.hrtime.bigint();
      return Number(ns / 1000000n) + Number(ns % 1000000n) / 1e6;
    }
  } catch (_) {}
  try {
    if (typeof process.hrtime === 'function') {
      const t = process.hrtime();
      return t[0] * 1000 + t[1] / 1e6;
    }
  } catch (_) {}
  return Date.now();
}

function cloneSafe(value) {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch (_) {
    try { return String(value); } catch (__) { return null; }
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

class ActionsError extends Error {
  /**
   * @param {string} code 稳定错误码（见 ERROR_CODES）
   * @param {string} message 人类可读说明
   * @param {object} [options] { cause, details }
   */
  constructor(code, message, options) {
    super(message);
    const opts = options || {};
    this.name = 'ActionsError';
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
    if (Error.captureStackTrace) Error.captureStackTrace(this, ActionsError);
  }
}

function summarizeError(e) {
  if (e === null || e === undefined) return null;
  if (e instanceof ActionsError) {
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

function invalid(message, details) {
  return new ActionsError(ERROR_CODES.INVALID_ARGUMENT, message, { details: details || null });
}

function finiteNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw invalid(name + ' must be a finite number (got ' + String(value) + ')', { field: name });
  }
  return value;
}

function positiveNumber(value, name) {
  finiteNumber(value, name);
  if (value <= 0) {
    throw invalid(name + ' must be a positive finite number (got ' + String(value) + ')', { field: name });
  }
  return value;
}

function nonNegativeNumber(value, name) {
  finiteNumber(value, name);
  if (value < 0) {
    throw invalid(name + ' must be a non-negative finite number (got ' + String(value) + ')', { field: name });
  }
  return value;
}

function normalizePoint(point, label) {
  if (!isPlainObject(point)) {
    throw invalid(label + ' must be an object with numeric x and y', { field: label });
  }
  return {
    x: finiteNumber(point.x, label + '.x'),
    y: finiteNumber(point.y, label + '.y')
  };
}

function normalizePoints(points, label) {
  if (!Array.isArray(points) || points.length === 0) {
    throw invalid(label + ' must be a non-empty array of points', { field: label });
  }
  return points.map(function (p, i) { return normalizePoint(p, label + '[' + i + ']'); });
}

function normalizeCallOptions(callOptions) {
  if (callOptions === undefined || callOptions === null) return {};
  if (!isPlainObject(callOptions)) {
    throw invalid('options must be an object', { field: 'options' });
  }
  const out = {};
  if (callOptions.timeoutMs !== undefined) out.timeoutMs = positiveNumber(callOptions.timeoutMs, 'options.timeoutMs');
  if (callOptions.delayMs !== undefined) out.delayMs = nonNegativeNumber(callOptions.delayMs, 'options.delayMs');
  return out;
}

function normalizeRequest(kind, fields, callOptions) {
  const f = fields || {};
  const o = callOptions || {};
  switch (kind) {
    case 'tap':
    case 'longPress':
      return { kind: kind, x: finiteNumber(f.x, 'x'), y: finiteNumber(f.y, 'y') };
    case 'press':
      return {
        kind: 'press',
        x: finiteNumber(f.x, 'x'),
        y: finiteNumber(f.y, 'y'),
        durationMs: positiveNumber(f.durationMs, 'durationMs')
      };
    case 'swipe':
      return {
        kind: 'swipe',
        x1: finiteNumber(f.x1, 'x1'),
        y1: finiteNumber(f.y1, 'y1'),
        x2: finiteNumber(f.x2, 'x2'),
        y2: finiteNumber(f.y2, 'y2'),
        durationMs: positiveNumber(f.durationMs, 'durationMs')
      };
    case 'gesture':
      return {
        kind: 'gesture',
        points: normalizePoints(f.points, 'points'),
        durationMs: positiveNumber(f.durationMs, 'durationMs'),
        delayMs: o.delayMs === undefined ? 0 : nonNegativeNumber(o.delayMs, 'options.delayMs')
      };
    case 'gestures': {
      if (!Array.isArray(f.strokes) || f.strokes.length === 0) {
        throw invalid('strokes must be a non-empty array', { field: 'strokes' });
      }
      const strokes = f.strokes.map(function (s, i) {
        if (!isPlainObject(s)) throw invalid('strokes[' + i + '] must be an object', { field: 'strokes[' + i + ']' });
        return {
          points: normalizePoints(s.points, 'strokes[' + i + '].points'),
          durationMs: positiveNumber(s.durationMs, 'strokes[' + i + '].durationMs'),
          delayMs: s.delayMs === undefined ? 0 : nonNegativeNumber(s.delayMs, 'strokes[' + i + '].delayMs')
        };
      });
      return { kind: 'gestures', strokes: strokes };
    }
    case 'globalAction': {
      const a = f.action;
      const validString = typeof a === 'string' && a.trim().length > 0;
      const validNumber = typeof a === 'number' && Number.isInteger(a) && a >= 0;
      if (!validString && !validNumber) {
        throw invalid('action must be a non-empty string or non-negative integer', { field: 'action' });
      }
      return { kind: 'globalAction', action: typeof a === 'string' ? a.trim() : a };
    }
    default:
      throw invalid('unknown action kind: ' + String(kind), { field: 'kind' });
  }
}

function summarizeRequest(request) {
  switch (request.kind) {
    case 'tap':
    case 'longPress':
      return { kind: request.kind, x: request.x, y: request.y };
    case 'press':
      return { kind: 'press', x: request.x, y: request.y, durationMs: request.durationMs };
    case 'swipe':
      return { kind: 'swipe', x1: request.x1, y1: request.y1, x2: request.x2, y2: request.y2, durationMs: request.durationMs };
    case 'gesture':
      return {
        kind: 'gesture',
        pointCount: request.points.length,
        durationMs: request.durationMs,
        delayMs: request.delayMs,
        firstPoint: request.points[0],
        lastPoint: request.points[request.points.length - 1]
      };
    case 'gestures':
      return {
        kind: 'gestures',
        strokeCount: request.strokes.length,
        pointCounts: request.strokes.map(function (s) { return s.points.length; }),
        durationsMs: request.strokes.map(function (s) { return s.durationMs; }),
        delaysMs: request.strokes.map(function (s) { return s.delayMs; })
      };
    case 'globalAction':
      return { kind: 'globalAction', action: request.action };
    default:
      return { kind: request.kind };
  }
}

function validateBounds(request, screen) {
  function checkPoint(p, label) {
    if (p.x < 0 || p.x >= screen.width || p.y < 0 || p.y >= screen.height) {
      throw new ActionsError(
        ERROR_CODES.OUT_OF_BOUNDS,
        label + ' (' + p.x + ',' + p.y + ') is outside current screen ' + screen.width + 'x' + screen.height,
        { details: { point: label, x: p.x, y: p.y, screen: cloneSafe(screen) } }
      );
    }
  }
  switch (request.kind) {
    case 'tap':
    case 'longPress':
    case 'press':
      checkPoint({ x: request.x, y: request.y }, 'point');
      break;
    case 'swipe':
      checkPoint({ x: request.x1, y: request.y1 }, 'start');
      checkPoint({ x: request.x2, y: request.y2 }, 'end');
      break;
    case 'gesture':
      request.points.forEach(function (p, i) { checkPoint(p, 'points[' + i + ']'); });
      break;
    case 'gestures':
      request.strokes.forEach(function (s, i) {
        s.points.forEach(function (p, j) { checkPoint(p, 'strokes[' + i + '].points[' + j + ']'); });
      });
      break;
    case 'globalAction':
      break;
    default:
      throw new ActionsError(ERROR_CODES.INTERNAL_ERROR, 'unhandled action kind: ' + String(request.kind));
  }
}

function readScreenSnapshot(getScreenInfo) {
  let info;
  try {
    info = getScreenInfo();
  } catch (e) {
    throw new ActionsError(ERROR_CODES.SCREEN_UNAVAILABLE, 'screen info unavailable: ' + errMessage(e), { cause: e });
  }
  if (info && info.ok === false) {
    throw new ActionsError(ERROR_CODES.SCREEN_UNAVAILABLE, 'screen info unavailable: device.readDeviceInfo() returned ok=false', {
      details: { errors: cloneSafe(info.errors || null), missing: cloneSafe(info.missing || null) }
    });
  }
  const src = info && info.screen ? info.screen : info;
  const width = src && src.width;
  const height = src && src.height;
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0 ||
      typeof height !== 'number' || !Number.isFinite(height) || height <= 0) {
    throw new ActionsError(ERROR_CODES.SCREEN_UNAVAILABLE, 'screen info invalid: width/height must be positive finite numbers', {
      details: { received: cloneSafe(src) }
    });
  }
  let orientation = src && typeof src.orientation === 'string' ? src.orientation : null;
  if (!orientation) orientation = width > height ? 'landscape' : (height > width ? 'portrait' : 'unknown');
  return { width: width, height: height, orientation: orientation };
}

/**
 * 默认后端：调用 Bot.js 公开的 accessibility 模块。
 * 模块延迟加载；构造本后端本身不调用 require('accessibility')，也不会执行任何输入。
 * @param {object} [options]
 * @param {Function} [options.loadModule] 测试注入：返回 accessibility 模块替身
 */
function createAccessibilityBackend(options) {
  const opts = options || {};
  const loadModule = typeof opts.loadModule === 'function'
    ? opts.loadModule
    : function () { return require('accessibility'); };

  function load() {
    let mod;
    try {
      mod = loadModule();
    } catch (e) {
      throw new ActionsError(ERROR_CODES.MODULE_UNAVAILABLE, 'require("accessibility") failed: ' + errMessage(e), { cause: e });
    }
    if (!mod) {
      throw new ActionsError(ERROR_CODES.MODULE_UNAVAILABLE, 'accessibility module is unavailable');
    }
    return mod;
  }

  function invoke(mod, method, args) {
    if (typeof mod[method] !== 'function') {
      throw new ActionsError(ERROR_CODES.BACKEND_UNAVAILABLE, 'accessibility.' + method + ' is not a function', {
        details: { method: method }
      });
    }
    return mod[method].apply(mod, args);
  }

  return {
    name: 'accessibility',
    dispatch: function (request) {
      const mod = load();
      switch (request.kind) {
        case 'tap':
          return invoke(mod, 'click', [request.x, request.y]);
        case 'longPress':
          return invoke(mod, 'longClick', [request.x, request.y]);
        case 'press':
          return invoke(mod, 'press', [request.x, request.y, request.durationMs]);
        case 'swipe':
          return invoke(mod, 'swipe', [request.x1, request.y1, request.x2, request.y2, request.durationMs]);
        case 'gesture':
          return invoke(mod, 'performGesture', [request.points, request.durationMs, request.delayMs]);
        case 'gestures': {
          if (typeof mod.StrokeDescription !== 'function') {
            throw new ActionsError(ERROR_CODES.BACKEND_UNAVAILABLE, 'accessibility.StrokeDescription is not a constructor', {
              details: { method: 'StrokeDescription' }
            });
          }
          const strokes = request.strokes.map(function (s) {
            return new mod.StrokeDescription(s.points, s.durationMs, s.delayMs);
          });
          return invoke(mod, 'performGestures', [strokes]);
        }
        case 'globalAction':
          return invoke(mod, 'performGlobalAction', [request.action]);
        default:
          throw new ActionsError(ERROR_CODES.INVALID_ARGUMENT, 'unsupported action kind: ' + String(request.kind));
      }
    }
  };
}

function validateFactoryOptions(options) {
  const opts = options || {};
  if (!isPlainObject(opts)) throw new TypeError('createActions(options): options must be an object');
  const defaultTimeoutMs = opts.defaultTimeoutMs === undefined ? DEFAULT_OPTIONS.defaultTimeoutMs : opts.defaultTimeoutMs;
  const maxQueueSize = opts.maxQueueSize === undefined ? DEFAULT_OPTIONS.maxQueueSize : opts.maxQueueSize;
  const maxHistory = opts.maxHistory === undefined ? DEFAULT_OPTIONS.maxHistory : opts.maxHistory;
  const stuckThresholdMs = opts.stuckThresholdMs === undefined ? DEFAULT_OPTIONS.stuckThresholdMs : opts.stuckThresholdMs;
  if (typeof defaultTimeoutMs !== 'number' || !Number.isFinite(defaultTimeoutMs) || defaultTimeoutMs <= 0) {
    throw new TypeError('createActions: defaultTimeoutMs must be a positive finite number');
  }
  if (typeof maxQueueSize !== 'number' || !Number.isInteger(maxQueueSize) || maxQueueSize <= 0) {
    throw new TypeError('createActions: maxQueueSize must be a positive integer');
  }
  if (typeof maxHistory !== 'number' || !Number.isInteger(maxHistory) || maxHistory <= 0) {
    throw new TypeError('createActions: maxHistory must be a positive integer');
  }
  if (typeof stuckThresholdMs !== 'number' || !Number.isFinite(stuckThresholdMs) || stuckThresholdMs <= 0) {
    throw new TypeError('createActions: stuckThresholdMs must be a positive finite number');
  }
  return {
    defaultTimeoutMs: defaultTimeoutMs,
    maxQueueSize: maxQueueSize,
    maxHistory: maxHistory,
    stuckThresholdMs: stuckThresholdMs
  };
}

/**
 * 创建 Actions 实例。
 * @param {object} [options]
 * @param {object} [options.backend] 后端对象，必须提供 dispatch(request)
 * @param {Function} [options.loadModule] 默认 accessibility 后端的模块加载器（测试注入用）
 * @param {Function} [options.getScreenInfo] 返回设备信息的函数，默认 platform/device.readDeviceInfo
 * @param {object} [options.logger] 可选 logger
 * @param {number} [options.defaultTimeoutMs=15000]
 * @param {number} [options.maxQueueSize=32]
 * @param {number} [options.maxHistory=50]
 * @param {number} [options.stuckThresholdMs=30000] 诊断阈值：inFlight 且 callerTimedOut 超过该时长才标记 BACKEND_STUCK；不会自动释放队列
 */
function createActions(options) {
  const opts = options || {};
  const cfg = validateFactoryOptions(opts);
  const logger = opts.logger || null;
  const getScreenInfo = typeof opts.getScreenInfo === 'function'
    ? opts.getScreenInfo
    : function () { return require('./device').readDeviceInfo(); };
  const backend = opts.backend || createAccessibilityBackend({ loadModule: opts.loadModule });
  if (!backend || typeof backend.dispatch !== 'function') {
    throw new TypeError('createActions: backend.dispatch must be a function');
  }
  const backendName = typeof backend.name === 'string' && backend.name ? backend.name : 'custom';

  const queue = [];
  const history = [];
  let inFlight = null;
  let blockedByPending = false;
  let blockedSinceMs = null;
  let nextActionId = 1;
  let lastAction = null;
  let lastLateSettle = null;
  const idleWaiters = [];
  const counters = {
    enqueued: 0,
    started: 0,
    // Legacy compatibility name: counts Layer B backend completions whose underlying API
    // returned true (resolved_true). Does NOT count confirmed target UI effects.
    succeeded: 0,
    failed: 0,
    timedOutQueued: 0,
    timedOutInFlight: 0,
    lateSettled: 0,
    // Layer C counter: intentionally never incremented without a real target-UI check.
    targetEffectConfirmed: 0
  };

  function emit(level, event, data) {
    if (!logger || typeof logger[level] !== 'function') return;
    try {
      logger[level]('[actions] ' + event, data);
    } catch (_) {}
  }

  function pushHistory(record) {
    history.push(record);
    while (history.length > cfg.maxHistory) history.shift();
    lastAction = record;
  }

  function resolveIdleWaiters() {
    if (inFlight || queue.length > 0) return;
    while (idleWaiters.length > 0) {
      const resolve = idleWaiters.shift();
      try { resolve(); } catch (_) {}
    }
  }

  function clearEntryTimer(entry) {
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
  }

  function rejectEntry(entry, error) {
    if (entry.settled) return;
    entry.settled = true;
    clearEntryTimer(entry);
    entry.reject(error);
  }

  function resolveEntry(entry, value) {
    if (entry.settled) return;
    entry.settled = true;
    clearEntryTimer(entry);
    entry.resolve(value);
  }

  function requestFingerprint(entry) {
    return summarizeRequest(entry.request);
  }

  function timeoutError(entry, phase) {
    const inFlight = phase === 'in_flight';
    const base = {
      actionId: entry.actionId,
      kind: entry.request.kind,
      phase: phase,
      timeoutMs: entry.timeoutMs,
      backendDispatched: inFlight,
      underlyingPending: inFlight,
      underlyingSettled: inFlight ? false : null,
      cancelRequested: false,
      cancelConfirmed: false,
      queueLocked: inFlight,
      queueReleased: !inFlight,
      backendCompletionStatus: inFlight ? BACKEND_COMPLETION_STATUSES.PENDING : BACKEND_COMPLETION_STATUSES.NOT_DISPATCHED,
      targetEffectStatus: TARGET_EFFECT_STATUSES.UNVERIFIED
    };
    if (phase === 'queued') {
      return new ActionsError(ERROR_CODES.TIMEOUT_QUEUED, 'action ' + entry.actionId + ' timed out while waiting in queue; removed before dispatch', { details: base });
    }
    return new ActionsError(ERROR_CODES.TIMEOUT_IN_FLIGHT, 'action ' + entry.actionId + ' caller timed out after dispatch; underlying operation is still pending and the action queue remains locked', { details: base });
  }

  function onTimeout(entry) {
    if (entry.settled) return;
    if (entry.status === 'queued') {
      entry.status = 'timeout_queued';
      const idx = queue.indexOf(entry);
      if (idx >= 0) queue.splice(idx, 1);
      counters.timedOutQueued += 1;
      emit('warn', 'timeout_queued', {
        actionId: entry.actionId,
        kind: entry.request.kind,
        timeoutMs: entry.timeoutMs,
        queueWaitMs: monotonicNowMs() - entry.enqueuedAtMs,
        underlyingSettled: null,
        cancelRequested: false,
        cancelConfirmed: false
      });
      rejectEntry(entry, timeoutError(entry, 'queued'));
      pushHistory({
        actionId: entry.actionId,
        kind: entry.request.kind,
        outcome: 'timeout_queued',
        code: ERROR_CODES.TIMEOUT_QUEUED,
        enqueuedAt: entry.enqueuedAtIso,
        startedAt: null,
        finishedAt: isoNow(),
        queueWaitMs: monotonicNowMs() - entry.enqueuedAtMs,
        backendDurationMs: null,
        totalDurationMs: monotonicNowMs() - entry.enqueuedAtMs,
        backendDispatched: false,
        underlyingPending: false,
        underlyingSettled: null,
        callerTimedOut: true,
        cancelRequested: false,
        cancelConfirmed: false,
        backendCompletionStatus: BACKEND_COMPLETION_STATUSES.NOT_DISPATCHED,
        targetEffectStatus: TARGET_EFFECT_STATUSES.UNVERIFIED,
        screen: null,
        request: requestFingerprint(entry)
      });
      pump();
      return;
    }
    if (entry.status === 'in_flight') {
      const timeoutMonoMs = monotonicNowMs();
      entry.callerTimedOut = true;
      // timedOutAtMs 是实际超时发生时的 epoch 毫秒（用于 getStatus().inFlight.timedOutAt 转换）；
      // blockedSinceMs 仍用单调时钟计算 blockedForMs，两者不要混用。
      entry.timedOutAtMs = Date.now();
      entry.timedOutAtIso = new Date(entry.timedOutAtMs).toISOString();
      blockedByPending = true;
      if (blockedSinceMs === null) blockedSinceMs = timeoutMonoMs;
      counters.timedOutInFlight += 1;
      emit('warn', 'timeout_in_flight', {
        actionId: entry.actionId,
        kind: entry.request.kind,
        timeoutMs: entry.timeoutMs,
        timedOutAt: entry.timedOutAtIso,
        underlyingPending: true,
        underlyingSettled: false,
        cancelRequested: false,
        cancelConfirmed: false,
        queueLocked: true,
        queueReleased: false,
        queueLength: queue.length
      });
      rejectEntry(entry, timeoutError(entry, 'in_flight'));
      pushHistory({
        actionId: entry.actionId,
        kind: entry.request.kind,
        outcome: 'timeout_in_flight',
        code: ERROR_CODES.TIMEOUT_IN_FLIGHT,
        enqueuedAt: entry.enqueuedAtIso,
        startedAt: entry.startedAtIso,
        finishedAt: isoNow(),
        timedOutAt: entry.timedOutAtIso,
        queueWaitMs: entry.queueWaitMs,
        backendDurationMs: null,
        totalDurationMs: monotonicNowMs() - entry.enqueuedAtMs,
        backendDispatched: true,
        underlyingPending: true,
        underlyingSettled: false,
        callerTimedOut: true,
        cancelRequested: false,
        cancelConfirmed: false,
        backendCompletionStatus: BACKEND_COMPLETION_STATUSES.PENDING,
        targetEffectStatus: TARGET_EFFECT_STATUSES.UNVERIFIED,
        queueLocked: true,
        queueReleased: false,
        screen: cloneSafe(entry.screen),
        request: requestFingerprint(entry)
      });
      // 关键：不清空 inFlight，不调用 pump；必须等底层 Promise settle。
    }
  }

  const ACCESSIBILITY_PERMISSION_ERROR_PATTERNS = [
  /accessibility service is not enabled/i,
  /accessibility service (?:is )?(?:disabled|not connected|unavailable|not running)/i,
  /accessibility permission (?:is )?(?:denied|not granted|missing)/i,
  /(?:no|missing) accessibility (?:service|permission)/i,
  /bind_accessibility_service/i
];

function matchAccessibilityPermissionError(e) {
  let text;
  try {
    text = errName(e) + ': ' + errMessage(e);
  } catch (_) {
    return null;
  }
  for (let i = 0; i < ACCESSIBILITY_PERMISSION_ERROR_PATTERNS.length; i += 1) {
    if (ACCESSIBILITY_PERMISSION_ERROR_PATTERNS[i].test(text)) return ACCESSIBILITY_PERMISSION_ERROR_PATTERNS[i].source;
  }
  return null;
}

function mapBackendError(e) {
  if (e instanceof ActionsError) return e;
  const originalMessage = errMessage(e);
  const matchedRule = matchAccessibilityPermissionError(e);
  if (matchedRule) {
    return new ActionsError(
      ERROR_CODES.PERMISSION_DENIED,
      'accessibility permission/service unavailable: ' + originalMessage,
      {
        cause: e,
        details: {
          classification: 'accessibility_permission_or_service_unavailable',
          matchedRule: matchedRule,
          originalName: errName(e),
          originalMessage: originalMessage
        }
      }
    );
  }
  return new ActionsError(ERROR_CODES.BACKEND_ERROR, 'backend error: ' + originalMessage, { cause: e });
}

  function finish(entry, outcome) {
    if (entry.finished) return;
    entry.finished = true;
    const finishedAtMs = monotonicNowMs();
    const backendDurationMs = finishedAtMs - entry.startedAtMs;
    const totalDurationMs = finishedAtMs - entry.enqueuedAtMs;
    clearEntryTimer(entry);

    if (inFlight === entry) inFlight = null;
    if (entry.callerTimedOut) {
      blockedByPending = false;
      blockedSinceMs = null;
    }

    let outcomeName;
    let error = null;
    let resultValue = null;
    let backendCompletionStatus;
    const targetEffectStatus = TARGET_EFFECT_STATUSES.UNVERIFIED;
    if (outcome.type === 'preflight_error') {
      outcomeName = 'preflight_error';
      error = outcome.error;
      backendCompletionStatus = BACKEND_COMPLETION_STATUSES.NOT_DISPATCHED;
    } else if (outcome.type === 'sync_error') {
      outcomeName = 'backend_sync_error';
      error = mapBackendError(outcome.error);
      backendCompletionStatus = BACKEND_COMPLETION_STATUSES.FAILED;
    } else if (outcome.type === 'rejected') {
      outcomeName = 'backend_rejected';
      error = mapBackendError(outcome.error);
      backendCompletionStatus = BACKEND_COMPLETION_STATUSES.FAILED;
    } else if (outcome.value === true) {
      outcomeName = 'resolved_true';
      resultValue = true;
      backendCompletionStatus = BACKEND_COMPLETION_STATUSES.COMPLETED;
    } else if (outcome.value === false) {
      outcomeName = 'resolved_false';
      backendCompletionStatus = BACKEND_COMPLETION_STATUSES.COMPLETED;
      error = new ActionsError(ERROR_CODES.REJECTED, 'backend returned false (gesture cancelled or dispatch rejected)', {
        details: {
          actionId: entry.actionId,
          kind: entry.request.kind,
          backendCompletionStatus: backendCompletionStatus,
          targetEffectStatus: targetEffectStatus
        }
      });
    } else {
      outcomeName = 'protocol_error';
      backendCompletionStatus = BACKEND_COMPLETION_STATUSES.FAILED;
      error = new ActionsError(ERROR_CODES.PROTOCOL_ERROR, 'backend must return boolean or Promise<boolean>; got ' + typeof outcome.value, {
        details: { actionId: entry.actionId, kind: entry.request.kind, receivedType: typeof outcome.value, backendCompletionStatus: backendCompletionStatus, targetEffectStatus: targetEffectStatus }
      });
    }

    const record = {
      actionId: entry.actionId,
      kind: entry.request.kind,
      outcome: outcomeName,
      backendCompletionStatus: backendCompletionStatus,
      targetEffectStatus: targetEffectStatus,
      code: error ? error.code : null,
      error: error ? summarizeError(error) : null,
      enqueuedAt: entry.enqueuedAtIso,
      startedAt: entry.startedAtIso,
      finishedAt: isoNow(),
      timedOutAt: entry.timedOutAtIso || null,
      queueWaitMs: entry.queueWaitMs,
      backendDurationMs: backendDurationMs,
      totalDurationMs: totalDurationMs,
      backendDispatched: outcome.type !== 'preflight_error',
      underlyingPending: false,
      underlyingSettled: outcome.type === 'preflight_error' ? null : true,
      callerTimedOut: !!entry.callerTimedOut,
      cancelRequested: false,
      cancelConfirmed: false,
      screen: cloneSafe(entry.screen),
      request: requestFingerprint(entry)
    };

    if (entry.callerTimedOut) {
      counters.lateSettled += 1;
      lastLateSettle = {
        actionId: entry.actionId,
        kind: entry.request.kind,
        lateOutcome: outcomeName,
        lateCode: error ? error.code : null,
        backendCompletionStatus: backendCompletionStatus,
        targetEffectStatus: targetEffectStatus,
        finishedAt: record.finishedAt,
        timedOutAt: entry.timedOutAtIso || null,
        backendDurationMs: backendDurationMs,
        totalDurationMs: totalDurationMs,
        underlyingPending: false,
        underlyingSettled: true,
        cancelRequested: false,
        cancelConfirmed: false,
        underlyingMessage: error ? (error.underlyingMessage || error.message) : null
      };
      emit('warn', 'late_settle', {
        actionId: entry.actionId,
        kind: entry.request.kind,
        lateOutcome: outcomeName,
        lateCode: error ? error.code : null,
        backendDurationMs: backendDurationMs,
        underlyingPending: false,
        underlyingSettled: true,
        cancelRequested: false,
        cancelConfirmed: false,
        queueReleased: true,
        pendingQueueLength: queue.length
      });
      pushHistory(record);
    } else if (error) {
      counters.failed += 1;
      emit('warn', 'action_failed', {
        actionId: entry.actionId,
        kind: entry.request.kind,
        code: error.code,
        outcome: outcomeName,
        backendDurationMs: backendDurationMs
      });
      pushHistory(record);
      rejectEntry(entry, error);
    } else {
      counters.succeeded += 1;
      const result = {
        ok: true,
        actionId: entry.actionId,
        kind: entry.request.kind,
        result: resultValue,
        backendCompletionStatus: backendCompletionStatus,
        targetEffectStatus: targetEffectStatus,
        startedAt: entry.startedAtIso,
        completedAt: record.finishedAt,
        queueWaitMs: entry.queueWaitMs,
        backendDurationMs: backendDurationMs,
        totalDurationMs: totalDurationMs,
        screen: cloneSafe(entry.screen),
        request: requestFingerprint(entry)
      };
      emit('debug', 'action_succeeded', {
        actionId: entry.actionId,
        kind: entry.request.kind,
        backendCompletionStatus: backendCompletionStatus,
        targetEffectStatus: targetEffectStatus,
        backendDurationMs: backendDurationMs,
        totalDurationMs: totalDurationMs
      });
      pushHistory(record);
      resolveEntry(entry, result);
    }

    // 只有底层 Promise/Sync 返回已经结束后才释放队列并启动下一条。
    pump();
  }

  function execute(entry) {
    let screen;
    try {
      screen = readScreenSnapshot(getScreenInfo);
      validateBounds(entry.request, screen);
    } catch (e) {
      const err = e instanceof ActionsError
        ? e
        : new ActionsError(ERROR_CODES.SCREEN_UNAVAILABLE, 'screen validation failed: ' + errMessage(e), { cause: e });
      finish(entry, { type: 'preflight_error', error: err });
      return;
    }
    entry.screen = screen;

    let returned;
    try {
      returned = backend.dispatch(entry.request, {
        actionId: entry.actionId,
        screen: cloneSafe(screen),
        backendName: backendName
      });
    } catch (e) {
      finish(entry, { type: 'sync_error', error: e });
      return;
    }

    let promise;
    try {
      promise = Promise.resolve(returned);
    } catch (e) {
      finish(entry, { type: 'sync_error', error: e });
      return;
    }
    promise.then(
      function (value) { finish(entry, { type: 'value', value: value }); },
      function (reason) { finish(entry, { type: 'rejected', error: reason }); }
    );
  }

  function pump() {
    if (inFlight) return;
    while (queue.length > 0) {
      const entry = queue.shift();
      if (entry.status !== 'queued') continue;
      entry.status = 'in_flight';
      entry.startedAtMs = monotonicNowMs();
      entry.startedAtIso = isoNow();
      entry.queueWaitMs = entry.startedAtMs - entry.enqueuedAtMs;
      inFlight = entry;
      counters.started += 1;
      emit('debug', 'action_started', {
        actionId: entry.actionId,
        kind: entry.request.kind,
        queueWaitMs: entry.queueWaitMs,
        queueLength: queue.length
      });
      execute(entry);
      return;
    }
    blockedByPending = false;
    blockedSinceMs = null;
    resolveIdleWaiters();
  }

  function submit(kind, fields, callOptions) {
    let callOpts;
    let request;
    let timeoutMs;
    try {
      callOpts = normalizeCallOptions(callOptions);
      request = normalizeRequest(kind, fields, callOpts);
      timeoutMs = callOpts.timeoutMs === undefined ? cfg.defaultTimeoutMs : callOpts.timeoutMs;
    } catch (e) {
      return Promise.reject(e instanceof ActionsError ? e : invalid('invalid action arguments: ' + errMessage(e)));
    }
    if (queue.length >= cfg.maxQueueSize) {
      return Promise.reject(new ActionsError(
        ERROR_CODES.QUEUE_FULL,
        'action queue is full (maxQueueSize=' + cfg.maxQueueSize + ')',
        { details: { maxQueueSize: cfg.maxQueueSize, queueLength: queue.length, inFlight: inFlight ? inFlight.actionId : null } }
      ));
    }

    const actionId = nextActionId++;
    const enqueuedAtMs = monotonicNowMs();
    const enqueuedAtIso = isoNow();
    return new Promise(function (resolve, reject) {
      const entry = {
        actionId: actionId,
        request: request,
        timeoutMs: timeoutMs,
        enqueuedAtMs: enqueuedAtMs,
        enqueuedAtIso: enqueuedAtIso,
        status: 'queued',
        resolve: resolve,
        reject: reject,
        settled: false,
        finished: false,
        callerTimedOut: false,
        startedAtMs: null,
        startedAtIso: null,
        queueWaitMs: null,
        timedOutAtMs: null,
        timedOutAtIso: null,
        screen: null,
        timer: null
      };
      entry.timer = setTimeout(function () { onTimeout(entry); }, timeoutMs);
      queue.push(entry);
      counters.enqueued += 1;
      emit('debug', 'action_enqueued', {
        actionId: actionId,
        kind: request.kind,
        timeoutMs: timeoutMs,
        queueLength: queue.length,
        inFlight: inFlight ? inFlight.actionId : null
      });
      pump();
    });
  }

  function click(x, y, callOptions) {
    return submit('tap', { x: x, y: y }, callOptions);
  }

  function longClick(x, y, callOptions) {
    return submit('longPress', { x: x, y: y }, callOptions);
  }

  function press(x, y, durationMs, callOptions) {
    return submit('press', { x: x, y: y, durationMs: durationMs }, callOptions);
  }

  function swipe(x1, y1, x2, y2, durationMs, callOptions) {
    return submit('swipe', { x1: x1, y1: y1, x2: x2, y2: y2, durationMs: durationMs }, callOptions);
  }

  function gesture(points, durationMs, callOptions) {
    return submit('gesture', { points: points, durationMs: durationMs }, callOptions);
  }

  function gestures(strokes, callOptions) {
    return submit('gestures', { strokes: strokes }, callOptions);
  }

  function globalAction(action, callOptions) {
    return submit('globalAction', { action: action }, callOptions);
  }

  function back(callOptions) {
    return globalAction('back', callOptions);
  }

  function home(callOptions) {
    return globalAction('home', callOptions);
  }

  function diagnoseBackendState(now) {
    if (!inFlight) {
      return { state: BACKEND_STATES.IDLE, elapsedMs: null, stuck: false, callerTimedOut: false };
    }
    const elapsedMs = now - inFlight.startedAtMs;
    const callerTimedOut = !!inFlight.callerTimedOut;
    const stuck = callerTimedOut && elapsedMs >= cfg.stuckThresholdMs;
    return {
      state: stuck ? BACKEND_STATES.STUCK : BACKEND_STATES.BUSY,
      elapsedMs: elapsedMs,
      stuck: stuck,
      callerTimedOut: callerTimedOut
    };
  }

  function getStatus() {
    const now = monotonicNowMs();
    const backendDiagnostics = diagnoseBackendState(now);
    return cloneSafe({
      backendName: backendName,
      clockSource: CLOCK_SOURCE,
      backendState: backendDiagnostics.state,
      backendElapsedMs: backendDiagnostics.elapsedMs,
      stuckThresholdMs: cfg.stuckThresholdMs,
      stuckDiagnosed: backendDiagnostics.stuck,
      idle: !inFlight && queue.length === 0,
      inFlight: inFlight ? {
        actionId: inFlight.actionId,
        kind: inFlight.request.kind,
        startedAt: inFlight.startedAtIso,
        elapsedMs: now - inFlight.startedAtMs,
        timeoutMs: inFlight.timeoutMs,
        callerTimedOut: !!inFlight.callerTimedOut,
        timedOutAt: (inFlight.callerTimedOut && inFlight.timedOutAtMs !== null)
          ? new Date(inFlight.timedOutAtMs).toISOString()
          : null,
        underlyingPending: true,
        underlyingSettled: false,
        backendCompletionStatus: BACKEND_COMPLETION_STATUSES.PENDING,
        targetEffectStatus: TARGET_EFFECT_STATUSES.UNVERIFIED,
        cancelRequested: false,
        cancelConfirmed: false,
        screen: cloneSafe(inFlight.screen)
      } : null,
      queueLength: queue.length,
      blockedByPending: !!blockedByPending,
      blockedForMs: blockedByPending ? (blockedSinceMs === null ? null : Math.round((now - blockedSinceMs) * 1000) / 1000) : null,
      underlyingSettled: inFlight ? false : null,
      cancelRequested: false,
      cancelConfirmed: false,
      counters: cloneSafe(counters),
      lastAction: lastAction ? cloneSafe(lastAction) : null,
      lastLateSettle: lastLateSettle ? cloneSafe(lastLateSettle) : null
    });
  }

  function getDiagnostics() {
    return cloneSafe({
      status: getStatus(),
      config: {
        defaultTimeoutMs: cfg.defaultTimeoutMs,
        maxQueueSize: cfg.maxQueueSize,
        maxHistory: cfg.maxHistory,
        stuckThresholdMs: cfg.stuckThresholdMs
      },
      history: history
    });
  }

  function whenIdle() {
    if (!inFlight && queue.length === 0) return Promise.resolve();
    return new Promise(function (resolve) { idleWaiters.push(resolve); });
  }

  return {
    backendName: backendName,
    click: click,
    longClick: longClick,
    press: press,
    swipe: swipe,
    gesture: gesture,
    gestures: gestures,
    globalAction: globalAction,
    back: back,
    home: home,
    getStatus: getStatus,
    getDiagnostics: getDiagnostics,
    whenIdle: whenIdle
  };
}

module.exports = {
  DEFAULT_OPTIONS: DEFAULT_OPTIONS,
  BACKEND_STATES: BACKEND_STATES,
  ERROR_CODES: ERROR_CODES,
  ACTION_KINDS: ACTION_KINDS,
  BACKEND_COMPLETION_STATUSES: BACKEND_COMPLETION_STATUSES,
  TARGET_EFFECT_STATUSES: TARGET_EFFECT_STATUSES,
  ActionsError: ActionsError,
  createActions: createActions,
  createAccessibilityBackend: createAccessibilityBackend
};