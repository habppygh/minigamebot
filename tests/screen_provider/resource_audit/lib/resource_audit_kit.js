'use strict';

/**
 * Phase 2B.2.1 资源生命周期审计辅助（不改动 Provider）。
 * - 记录 Node 进程 memoryUsage + /proc/self/status；
 * - 提供设备端 phase/ack 握手，让宿主 ADB 在“会话 ACTIVE / stop 后 / 退出前”精确抓取 dumpsys display 与进程 RSS；
 * - 结果写入 resource_audit/out/，由宿主拉回 evidence/。
 */

const fs = require('fs');
const path = require('path');

const OUT_DIR = path.join(__dirname, '..', 'out');
const DEFAULT_CHECKPOINT_TIMEOUT_MS = 15000;

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function errMessage(e) {
  try {
    if (e && e.message !== undefined && e.message !== null) return String(e.message);
    return String(e);
  } catch (_) { return 'unprintable'; }
}

function errorSummary(e) {
  if (e === null || e === undefined) return null;
  const out = {
    name: (e && e.name) ? String(e.name) : typeof e,
    code: (e && typeof e.code === 'string') ? e.code : null,
    message: errMessage(e),
    details: e && e.details !== undefined ? e.details : null,
    underlyingName: e && e.underlyingName ? String(e.underlyingName) : null,
    underlyingMessage: e && e.underlyingMessage ? String(e.underlyingMessage) : null
  };
  if (e && typeof e.stack === 'string') out.stack = e.stack.slice(0, 1200);
  return out;
}

function safeClone(v) {
  if (v === undefined) return null;
  try { return JSON.parse(JSON.stringify(v)); } catch (_) { return String(v); }
}

function parseProcStatus(text) {
  const out = {};
  const re = /^(VmPeak|VmSize|VmHWM|VmRSS|RssAnon|RssFile|RssShmem|Threads):\s+(\d+)(?:\s+kB)?/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    const key = m[1];
    const val = Number(m[2]);
    out[key === 'VmRSS' ? 'vmRssKb' : (key === 'VmHWM' ? 'vmHwmKb' : (key === 'VmPeak' ? 'vmPeakKb' : (key === 'VmSize' ? 'vmSizeKb' : key.toLowerCase())))] = val;
  }
  return out;
}

function readProcStatus() {
  const out = { ok: false, rawPath: '/proc/self/status', parsed: null, error: null };
  try {
    const text = fs.readFileSync('/proc/self/status', 'utf8');
    out.ok = true;
    out.parsed = parseProcStatus(text);
    out.text = text;
  } catch (e) {
    out.error = errorSummary(e);
  }
  return out;
}

function memSnapshot() {
  const m = process.memoryUsage();
  const ps = readProcStatus();
  return {
    at: new Date().toISOString(),
    pid: process.pid,
    uptimeSec: Math.round(process.uptime() * 1000) / 1000,
    node: {
      rss: m.rss,
      heapTotal: m.heapTotal,
      heapUsed: m.heapUsed,
      external: m.external,
      arrayBuffers: m.arrayBuffers
    },
    proc: ps.parsed,
    procStatusOk: ps.ok,
    procStatusError: ps.error
  };
}

function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function createRecorder(name, options) {
  const opts = options || {};
  const timeoutMs = opts.checkpointTimeoutMs || DEFAULT_CHECKPOINT_TIMEOUT_MS;
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const resultFile = path.join(OUT_DIR, name + '.result.json');
  const phaseFile = path.join(OUT_DIR, name + '.phase.json');
  const startedMs = Date.now();
  const result = {
    test: name,
    startedAt: new Date(startedMs).toISOString(),
    finishedAt: null,
    durationMs: null,
    pid: process.pid,
    steps: [],
    statuses: {},
    diagnostics: {},
    errors: [],
    summary: null,
    finalMemory: null,
    finalProcStatus: null
  };

  function flush() {
    try { writeJsonAtomic(resultFile, result); } catch (_) {}
  }

  function log(step, data) {
    const rec = { t: new Date().toISOString(), ms: Date.now() - startedMs, step: step };
    if (data !== undefined) rec.data = safeClone(data);
    result.steps.push(rec);
    flush();
    return rec;
  }

  function noteError(stage, e) {
    const s = errorSummary(e);
    if (s) s.stage = stage;
    result.errors.push(s);
    log('error_' + stage, s);
    return s;
  }

  function captureStatus(provider, label) {
    const s = provider.getStatus();
    result.statuses[label || String(Object.keys(result.statuses).length)] = safeClone(s);
    return s;
  }

  function captureDiagnostics(provider, label) {
    const d = provider.getDiagnostics();
    result.diagnostics[label || String(Object.keys(result.diagnostics).length)] = safeClone(d);
    return d;
  }

  function providerLogger() {
    const levels = ['debug', 'info', 'warn', 'error'];
    const logger = {};
    levels.forEach(function (level) {
      logger[level] = function (message, extra) {
        log('provider_' + level, { message: message, extra: extra === undefined ? null : extra });
      };
    });
    return logger;
  }

  async function hostCheckpoint(phase, extra) {
    const safePhase = String(phase).replace(/[^A-Za-z0-9_.-]/g, '_');
    const ackPath = path.join(OUT_DIR, name + '.ack.' + safePhase + '.flag');
    try { if (fs.existsSync(ackPath)) fs.unlinkSync(ackPath); } catch (_) {}
    const payload = {
      name: name,
      phase: safePhase,
      at: new Date().toISOString(),
      pid: process.pid,
      resultFile: resultFile,
      ackPath: ackPath,
      extra: extra === undefined ? null : safeClone(extra)
    };
    writeJsonAtomic(phaseFile, payload);
    log('host_checkpoint_begin', { phase: safePhase, ackPath: ackPath });
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      if (fs.existsSync(ackPath)) {
        const waitedMs = Date.now() - t0;
        log('host_checkpoint_ack', { phase: safePhase, waitedMs: waitedMs });
        return { acked: true, waitedMs: waitedMs, timedOut: false };
      }
      await sleep(25);
    }
    const waitedMs = Date.now() - t0;
    log('host_checkpoint_timeout', { phase: safePhase, waitedMs: waitedMs });
    return { acked: false, waitedMs: waitedMs, timedOut: true };
  }

  function finish(summary) {
    result.finishedAt = new Date().toISOString();
    result.durationMs = Date.now() - startedMs;
    result.finalMemory = memSnapshot();
    result.finalProcStatus = result.finalMemory.proc;
    result.summary = safeClone(summary || null);
    flush();
    // 写最后一个 phase 文件，便于宿主在 run_file 返回前确认结果已落盘（不要求 ack）
    try {
      writeJsonAtomic(phaseFile, {
        name: name, phase: 'finished', at: result.finishedAt, pid: process.pid,
        resultFile: resultFile, ackPath: null, summary: result.summary
      });
    } catch (_) {}
    console.log('[' + name + '] ' + JSON.stringify({ resultFile: resultFile, summary: result.summary, errors: result.errors.length }));
  }

  return {
    name: name,
    result: result,
    resultFile: resultFile,
    phaseFile: phaseFile,
    log: log,
    noteError: noteError,
    captureStatus: captureStatus,
    captureDiagnostics: captureDiagnostics,
    hostCheckpoint: hostCheckpoint,
    providerLogger: providerLogger,
    finish: finish,
    flush: flush
  };
}

/** 只返回 Provider 内部引用是否清空的布尔快照，绝不把 session/capturer/Image 对象序列化或长期返回。 */
function inspectProviderReferences(provider) {
  const s = provider._session;
  return {
    state: provider._state,
    sessionId: provider._sessionId,
    hasSessionRef: !!s,
    hasCapturerRef: !!provider._capturer,
    hasStopOperationRef: !!provider._stopOperation,
    hasFrameBusyRef: !!provider._frameBusy,
    session_nextImageInFlightPresent: !!(s && s.nextImageInFlight),
    session_requestPending: !!(s && s.requestPending),
    session_hasCapturerField: !!(s && s.capturer),
    frameBusyKind: provider._frameBusy ? provider._frameBusy.kind : null
  };
}

function frameDigest(frame) {
  if (!frame) return null;
  return {
    ok: frame.ok,
    frameSequence: frame.frameSequence,
    sessionId: frame.sessionId,
    frameArrivalTime: frame.frameArrivalTime,
    frameIntervalMs: frame.frameIntervalMs,
    getFrameWaitMs: frame.getFrameWaitMs,
    imageWidth: frame.imageWidth,
    imageHeight: frame.imageHeight,
    handlerDurationMs: frame.handlerDurationMs,
    droppedFrameCount: frame.droppedFrameCount,
    droppedFrameCountKnown: frame.droppedFrameCountKnown,
    clockSource: frame.clockSource
  };
}

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
}

module.exports = {
  OUT_DIR: OUT_DIR,
  sleep: sleep,
  errorSummary: errorSummary,
  safeClone: safeClone,
  memSnapshot: memSnapshot,
  readProcStatus: readProcStatus,
  parseProcStatus: parseProcStatus,
  createRecorder: createRecorder,
  inspectProviderReferences: inspectProviderReferences,
  frameDigest: frameDigest,
  ensureDir: ensureDir,
  writeJsonAtomic: writeJsonAtomic
};