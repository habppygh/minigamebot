'use strict';

/**
 * Phase 2B.2.3 — Accessibility screenshot 可行性审计公共工具（只读测试辅助）。
 * - 仅使用 Bot.js Node.js 官方模块（accessibility/image/fs/path/crypto）；
 * - 不调用 MediaProjection / requestScreenCapture，不创建 VirtualDisplay；
 * - 不写死屏幕分辨率；所有结果 JSON 写入 audit/out/（PNG 不提交）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const AUDIT_ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(AUDIT_ROOT, 'out');

function monoMs() {
  try {
    const ns = process.hrtime.bigint();
    return Number(ns / 1000000n) + Number(ns % 1000000n) / 1e6;
  } catch (_) {
    return Date.now();
  }
}

function round(v, digits) {
  const d = digits === undefined ? 3 : digits;
  if (typeof v !== 'number' || !isFinite(v)) return null;
  const p = Math.pow(10, d);
  return Math.round(v * p) / p;
}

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
    details: e && e.details !== undefined ? e.details : null
  };
  if (e && typeof e.stack === 'string') out.stack = e.stack.slice(0, 1600);
  return out;
}

function safeClone(v) {
  if (v === undefined) return null;
  try { return JSON.parse(JSON.stringify(v)); } catch (_) { return String(v); }
}

function stats(values) {
  const arr = (values || []).filter(function (v) { return typeof v === 'number' && isFinite(v); });
  if (!arr.length) {
    return { count: 0, min: null, max: null, avg: null, p50: null, p95: null };
  }
  const sorted = arr.slice().sort(function (a, b) { return a - b; });
  const sum = sorted.reduce(function (a, b) { return a + b; }, 0);
  function percentile(p) {
    if (sorted.length === 1) return sorted[0];
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }
  return {
    count: sorted.length,
    min: round(sorted[0]),
    max: round(sorted[sorted.length - 1]),
    avg: round(sum / sorted.length),
    p50: round(percentile(0.50)),
    p95: round(percentile(0.95))
  };
}

function parseProcStatus(text) {
  const out = {};
  const re = /^(VmPeak|VmSize|VmHWM|VmRSS|Threads):\s+(\d+)(?:\s+kB)?/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    const key = m[1] === 'VmRSS' ? 'vmRssKb' : (m[1] === 'VmHWM' ? 'vmHwmKb' : (m[1] === 'VmPeak' ? 'vmPeakKb' : (m[1] === 'VmSize' ? 'vmSizeKb' : m[1].toLowerCase())));
    out[key] = Number(m[2]);
  }
  return out;
}

function memSample() {
  const m = process.memoryUsage();
  let proc = null;
  let procError = null;
  try {
    proc = parseProcStatus(fs.readFileSync('/proc/self/status', 'utf8'));
  } catch (e) {
    procError = errorSummary(e);
  }
  return {
    at: new Date().toISOString(),
    pid: process.pid,
    rss: m.rss,
    heapTotal: m.heapTotal,
    heapUsed: m.heapUsed,
    external: m.external,
    arrayBuffers: m.arrayBuffers,
    proc: proc,
    procError: procError
  };
}

function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function createRecorder(name) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const resultFile = path.join(OUT_DIR, name + '.result.json');
  const progressFile = path.join(OUT_DIR, name + '.progress.log');
  const startedMs = Date.now();
  try { fs.writeFileSync(progressFile, ''); } catch (_) {}
  const result = {
    test: name,
    startedAt: new Date(startedMs).toISOString(),
    finishedAt: null,
    durationMs: null,
    pid: process.pid,
    steps: [],
    summary: null,
    finalMemory: null
  };
  function flush() {
    try { writeJsonAtomic(resultFile, result); } catch (_) {}
  }
  function log(step, data) {
    const rec = { t: new Date().toISOString(), ms: Date.now() - startedMs, step: step };
    if (data !== undefined) rec.data = safeClone(data);
    result.steps.push(rec);
    flush();
    try { fs.appendFileSync(progressFile, JSON.stringify(rec) + '\n'); } catch (_) {}
    return rec;
  }
  function finish(summary) {
    result.finishedAt = new Date().toISOString();
    result.durationMs = Date.now() - startedMs;
    result.finalMemory = memSample();
    result.summary = safeClone(summary || null);
    flush();
    console.log('[' + name + '] ' + JSON.stringify({ resultFile: resultFile, summary: result.summary }));
  }
  return {
    result: result,
    resultFile: resultFile,
    progressFile: progressFile,
    log: log,
    flush: flush,
    finish: finish
  };
}

/** 只读检查 accessibility 模块与无障碍服务状态，不切换服务、不改设置。 */
function checkAccessibilityReadOnly() {
  const out = {
    checkedAt: new Date().toISOString(),
    moduleLoaded: false,
    takeScreenshotType: null,
    enabled: null,
    servicePresent: false,
    serviceClassName: null,
    requiresServiceCallable: false,
    error: null
  };
  try {
    const acc = require('accessibility');
    out.moduleLoaded = true;
    out.takeScreenshotType = typeof acc.takeScreenshot;
    try { out.enabled = acc.enabled === true; } catch (e) { out.enabled = null; out.error = errorSummary(e); }
    try {
      const svc = acc.service;
      out.servicePresent = svc !== null && svc !== undefined;
      if (out.servicePresent) out.serviceClassName = Object.prototype.toString.call(svc);
    } catch (e) { out.servicePresent = false; out.error = errorSummary(e); }
    try {
      const internal = acc.accessibility;
      out.requiresServiceCallable = !!(internal && typeof internal.requiresService === 'function');
    } catch (_) {}
    return out;
  } catch (e) {
    out.error = errorSummary(e);
    return out;
  }
}

function withTimeout(promise, timeoutMs, label) {
  let timer = null;
  const timeoutPromise = new Promise(function (_resolve, reject) {
    timer = setTimeout(function () {
      const e = new Error((label || 'operation') + ' timeout after ' + timeoutMs + ' ms');
      e.name = 'AuditTimeoutError';
      e.code = 'AUDIT_TIMEOUT';
      reject(e);
    }, timeoutMs);
  });
  return Promise.race([Promise.resolve(promise), timeoutPromise]).finally(function () {
    if (timer !== null) clearTimeout(timer);
  });
}

function validateImage(img) {
  const out = {
    notNull: img !== null && img !== undefined,
    width: null,
    height: null,
    dimensionsValid: false,
    reasonableSize: false,
    error: null
  };
  if (!out.notNull) return out;
  try {
    out.width = Number(img.width);
    out.height = Number(img.height);
    out.dimensionsValid = isFinite(out.width) && isFinite(out.height) && out.width > 0 && out.height > 0;
    out.reasonableSize = out.dimensionsValid && out.width <= 16384 && out.height <= 16384;
  } catch (e) {
    out.error = errorSummary(e);
  }
  return out;
}

function safeRecycle(img) {
  const out = { applicable: !!(img && typeof img.recycle === 'function'), ok: false, error: null };
  if (!img) return out;
  try {
    if (out.applicable) {
      img.recycle();
      out.ok = true;
    } else {
      out.error = { name: 'TypeError', message: 'image has no recycle()' };
    }
  } catch (e) {
    out.error = errorSummary(e);
  }
  return out;
}

function writePngAndReread(imageModule, img, pngPath) {
  const out = {
    pngPath: pngPath,
    saved: false,
    bytes: null,
    sha256: null,
    sha8: null,
    rereadOk: false,
    rereadWidth: null,
    rereadHeight: null,
    rereadRecycled: false,
    pngDeleted: false,
    error: null,
    pass: false
  };
  let img2 = null;
  try {
    if (fs.existsSync(pngPath)) fs.unlinkSync(pngPath);
    imageModule.writeImageSync(img, pngPath, 100);
    const st = fs.statSync(pngPath);
    out.saved = true;
    out.bytes = st.size;
    const sha = crypto.createHash('sha256').update(fs.readFileSync(pngPath)).digest('hex');
    out.sha256 = sha;
    out.sha8 = sha.slice(0, 8);
    img2 = imageModule.readImageSync(pngPath);
    const reread = validateImage(img2);
    out.rereadWidth = reread.width;
    out.rereadHeight = reread.height;
    out.rereadOk = reread.dimensionsValid === true && reread.width === img.width && reread.height === img.height;
    const rec = safeRecycle(img2);
    out.rereadRecycled = rec.ok;
    img2 = null;
    out.pass = !!(out.saved && out.bytes > 1000 && out.rereadOk && out.rereadRecycled);
  } catch (e) {
    out.error = errorSummary(e);
  } finally {
    if (img2) {
      const rec2 = safeRecycle(img2);
      out.rereadRecycled = rec2.ok;
    }
    try {
      if (fs.existsSync(pngPath)) { fs.unlinkSync(pngPath); out.pngDeleted = true; }
      else { out.pngDeleted = true; }
    } catch (_) {}
  }
  return out;
}

module.exports = {
  AUDIT_ROOT: AUDIT_ROOT,
  OUT_DIR: OUT_DIR,
  monoMs: monoMs,
  round: round,
  sleep: sleep,
  errorSummary: errorSummary,
  safeClone: safeClone,
  stats: stats,
  memSample: memSample,
  createRecorder: createRecorder,
  checkAccessibilityReadOnly: checkAccessibilityReadOnly,
  withTimeout: withTimeout,
  validateImage: validateImage,
  safeRecycle: safeRecycle,
  writePngAndReread: writePngAndReread
};