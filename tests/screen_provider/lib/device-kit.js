'use strict';

/**
 * Phase 2B.1 设备测试公共工具：结果/进度落盘、严格授权弹窗取消点击、PNG 复读校验、设备信息。
 * 所有路径基于 __dirname；不写入仓库外位置；临时 PNG 在每个测试结束时删除且被 .gitignore 排除。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OUT_DIR = path.join(__dirname, '..', 'out');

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
    underlyingName: e && e.underlyingName ? String(e.underlyingName) : null,
    underlyingMessage: e && e.underlyingMessage ? String(e.underlyingMessage) : null,
    details: e && e.details !== undefined ? e.details : null,
    causeName: e && e.cause && e.cause.name ? String(e.cause.name) : null,
    causeMessage: e && e.cause ? errMessage(e.cause) : null
  };
  if (e && typeof e.stack === 'string') out.stack = e.stack.slice(0, 1200);
  return out;
}

function safeClone(v) {
  if (v === undefined) return null;
  try { return JSON.parse(JSON.stringify(v)); } catch (_) { return String(v); }
}

function memSample() {
  const m = process.memoryUsage();
  return { rss: m.rss, heapTotal: m.heapTotal, heapUsed: m.heapUsed, external: m.external, arrayBuffers: m.arrayBuffers };
}

function createRecorder(name) {
  const resultFile = path.join(OUT_DIR, name + '.result.json');
  const progressFile = path.join(OUT_DIR, name + '.progress.log');
  const startedMs = Date.now();
  try { fs.mkdirSync(OUT_DIR, { recursive: true }); } catch (_) {}
  try { fs.writeFileSync(progressFile, ''); } catch (_) {}

  const result = {
    test: name,
    startedAt: new Date(startedMs).toISOString(),
    finishedAt: null,
    durationMs: null,
    steps: [],
    deviceInfo: null,
    providerOptions: null,
    statuses: {},
    diagnostics: {},
    errors: [],
    summary: null
  };

  function flush() {
    try { fs.writeFileSync(resultFile, JSON.stringify(result, null, 2), 'utf8'); } catch (_) {}
  }
  function log(step, data) {
    const rec = { t: new Date().toISOString(), ms: Date.now() - startedMs, step: step };
    if (data !== undefined) rec.data = safeClone(data);
    result.steps.push(rec);
    flush();
    try { fs.appendFileSync(progressFile, JSON.stringify(rec) + '\n'); } catch (_) {}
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
  function finish(summary) {
    result.finishedAt = new Date().toISOString();
    result.durationMs = Date.now() - startedMs;
    result.summary = safeClone(summary || null);
    result.finalMemory = memSample();
    flush();
    log('test_finished_summary', result.summary);
    console.log('[' + name + '] ' + JSON.stringify({ resultFile: resultFile, summary: result.summary, errors: result.errors.length }));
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
  function cleanupTemp(tempFile) {
    try { if (tempFile && fs.existsSync(tempFile)) { fs.unlinkSync(tempFile); return true; } } catch (_) {}
    return false;
  }

  return {
    name: name, result: result, resultFile: resultFile, progressFile: progressFile,
    log: log, noteError: noteError, captureStatus: captureStatus, captureDiagnostics: captureDiagnostics,
    finish: finish, flush: flush, providerLogger: providerLogger, cleanupTemp: cleanupTemp
  };
}

/** 动态读取当前设备/屏幕信息（不写死 720×1280） */
function readDeviceInfo() {
  try {
    // eslint-disable-next-line global-require
    const deviceModule = require('../../../platform/device');
    const info = deviceModule.readDeviceInfo();
    return { ok: !!info.ok, screen: info.screen, device: info.device, missing: info.missing, errors: info.errors };
  } catch (e) {
    return { ok: false, error: errorSummary(e), screen: null, device: null };
  }
}

async function ensureBotjsForeground(rec) {
  try {
    // eslint-disable-next-line global-require
    const acc = require('accessibility');
    // eslint-disable-next-line global-require
    const app = require('app');
    const beforePkg = await Promise.resolve(acc.currentPackage());
    const beforeAct = await Promise.resolve(acc.currentActivity());
    if (beforePkg === 'org.botjs.app') {
      return { needed: false, beforePkg: beforePkg, beforeAct: beforeAct, afterPkg: beforePkg };
    }
    rec.log('foreground_restore_begin', { beforePkg: beforePkg, beforeAct: beforeAct });
    await Promise.resolve(app.launchApp('org.botjs.app'));
    await sleep(900);
    const afterPkg = await Promise.resolve(acc.currentPackage());
    const afterAct = await Promise.resolve(acc.currentActivity());
    rec.log('foreground_restore_end', { afterPkg: afterPkg, afterAct: afterAct });
    return { needed: true, beforePkg: beforePkg, beforeAct: beforeAct, afterPkg: afterPkg, afterAct: afterAct };
  } catch (e) {
    rec.log('foreground_restore_error', errorSummary(e));
    return { needed: false, error: errorSummary(e) };
  }
}

/** 安全清理：若测试失败时 Provider 仍卡在 AUTH_PENDING，用无障碍 back 关闭系统弹窗让底层 Promise 结束（仅测试兜底） */
async function emergencyDismissAuthDialog(provider, rec, waitMs) {
  if (!provider) return { attempted: false };
  const st = provider.getStatus();
  if (st.state !== 'AUTH_PENDING' && !st.requestPending) return { attempted: false, state: st.state };
  rec.log('emergency_dismiss_begin', { state: st.state, requestPending: st.requestPending });
  try {
    // eslint-disable-next-line global-require
    const acc = require('accessibility');
    let pkg = '';
    let act = '';
    try { pkg = await Promise.resolve(acc.currentPackage()); } catch (_) {}
    try { act = await Promise.resolve(acc.currentActivity()); } catch (_) {}
    if (pkg === 'com.android.systemui' && /MediaProjectionPermissionActivity/i.test(String(act || ''))) {
      const ret = await Promise.resolve(acc.back());
      rec.log('emergency_dismiss_back_ret', { ret: ret });
    } else {
      rec.log('emergency_dismiss_not_dialog', { pkg: pkg, act: act });
    }
    const deadline = Date.now() + (waitMs || 5000);
    while (Date.now() < deadline) {
      const now = provider.getStatus();
      if (now.state !== 'AUTH_PENDING' && !now.requestPending) {
        rec.log('emergency_dismiss_done', now);
        return { attempted: true, finalState: now.state, status: now };
      }
      await sleep(100);
    }
    rec.log('emergency_dismiss_timeout', provider.getStatus());
    return { attempted: true, timedOut: true, status: provider.getStatus() };
  } catch (e) {
    rec.log('emergency_dismiss_error', errorSummary(e));
    return { attempted: true, error: errorSummary(e) };
  }
}

/** 写同一临时 PNG -> stat/hash -> image.readImageSync 复读 -> 立即释放复读 Image；不删除文件（由调用方统一覆盖或删除） */
function validateImageToTemp(imageModule, img, tempFile) {
  const out = {
    width: null, height: null, bytes: null, sha256: null, sha8: null,
    rereadOk: false, rereadWidth: null, rereadHeight: null, error: null, pass: false
  };
  try {
    out.width = img.width;
    out.height = img.height;
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    imageModule.writeImageSync(img, tempFile, 100);
    const st = fs.statSync(tempFile);
    out.bytes = st.size;
    const sha = crypto.createHash('sha256').update(fs.readFileSync(tempFile)).digest('hex');
    out.sha256 = sha;
    out.sha8 = sha.slice(0, 8);
    const img2 = imageModule.readImageSync(tempFile);
    out.rereadWidth = img2.width;
    out.rereadHeight = img2.height;
    out.rereadOk = (out.rereadWidth === out.width && out.rereadHeight === out.height);
    try { if (typeof img2.recycle === 'function') img2.recycle(); } catch (_) {}
    out.pass = !!(out.width > 0 && out.height > 0 && out.bytes > 1000 && out.rereadOk);
  } catch (e) {
    out.error = errorSummary(e);
  }
  return out;
}

/** 等待并只点击取消按钮（用于 T2 真实拒绝授权测试）。严格校验弹窗身份，不点击允许按钮。 */
async function denyByClickingCancel(acc, options) {
  const opts = options || {};
  const timeoutMs = opts.timeoutMs || 8000;
  const pollMs = opts.pollMs || 150;
  const screenW = opts.screenWidth;
  const screenH = opts.screenHeight;
  const deadline = Date.now() + timeoutMs;
  const TITLE_RE = /要开始使用.*(录制|投射)内容吗|start recording or casting/i;
  const OK_RE = /^(立即开始|开始录制|开始|Start now)$/i;
  const CANCEL_RE = /^(取消|Cancel)$/i;
  function snap(o) {
    if (!o) return null;
    const r = {};
    ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled'].forEach(function (k) { try { r[k] = o[k]; } catch (e) { r[k] = 'ERR:' + errMessage(e); } });
    try {
      const b = o.boundsInScreen;
      r.bounds = [b.left, b.top, b.right, b.bottom];
      r.center = [b.centerX, b.centerY];
    } catch (_) { r.bounds = null; }
    return r;
  }
  const steps = [];
  while (Date.now() < deadline) {
    let pkg = ''; let act = '';
    try { pkg = await Promise.resolve(acc.currentPackage()); } catch (_) {}
    try { act = await Promise.resolve(acc.currentActivity()); } catch (_) {}
    if (pkg === 'com.android.systemui' && /MediaProjectionPermissionActivity/i.test(String(act || ''))) {
      let title = null; let allow = null; let cancel = null;
      try { title = await acc.select({ text: TITLE_RE }).firstOrNull(); } catch (_) {}
      try { allow = await acc.select({ text: OK_RE, clickable: true }).firstOrNull(); } catch (_) {}
      try { cancel = await acc.select({ text: CANCEL_RE }).firstOrNull(); } catch (_) {}
      const ts = snap(title); const as = snap(allow); const cs = snap(cancel);
      const reasons = {
        titleOk: !!(ts && ts.packageName === 'com.android.systemui' && ts.id === 'dialog_title' && ts.className === 'android.widget.TextView' && TITLE_RE.test(String(ts.text || '').trim())),
        allowOk: !!(as && as.packageName === 'com.android.systemui' && as.id === 'button1' && as.className === 'android.widget.Button' && OK_RE.test(String(as.text || '').trim()) && as.clickable === true && as.bounds),
        cancelOk: !!(cs && cs.packageName === 'com.android.systemui' && cs.id === 'button2' && cs.className === 'android.widget.Button' && CANCEL_RE.test(String(cs.text || '').trim()) && cs.clickable === true && cs.enabled !== false && cs.bounds),
        sameRow: !!(as && cs && as.bounds && cs.bounds && as.bounds[1] === cs.bounds[1]),
        boundsInScreen: !!(cs && cs.bounds && screenW && screenH && cs.bounds[0] >= 0 && cs.bounds[1] >= 0 && cs.bounds[2] <= screenW && cs.bounds[3] <= screenH && cs.bounds[2] > cs.bounds[0] && cs.bounds[3] > cs.bounds[1])
      };
      const ok = Object.keys(reasons).every(function (k) { return reasons[k] === true; });
      if (ok && cancel && typeof cancel.click === 'function') {
        const before = { pkg: pkg, act: act, reasons: reasons, title: ts, allow: as, cancel: cs };
        const ret = await cancel.click();
        steps.push({ phase: 'cancel_clicked', before: before, ret: ret });
        return { clicked: ret === true, target: 'button2/取消', dialog: before, steps: steps };
      }
      steps.push({ phase: 'dialog_not_safe', reasons: reasons, title: ts, allow: as, cancel: cs });
      if (steps.length >= 3) return { clicked: false, dialogRejected: true, reasons: reasons, steps: steps };
    }
    await sleep(pollMs);
  }
  return { clicked: false, timedOut: true, steps: steps };
}

async function waitUntil(fn, timeoutMs, intervalMs) {
  const deadline = Date.now() + timeoutMs;
  const interval = intervalMs || 25;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(interval);
  }
  return !!(await fn());
}

module.exports = {
  OUT_DIR,
  sleep,
  errorSummary,
  safeClone,
  memSample,
  createRecorder,
  readDeviceInfo,
  ensureBotjsForeground,
  emergencyDismissAuthDialog,
  validateImageToTemp,
  denyByClickingCancel,
  waitUntil
};