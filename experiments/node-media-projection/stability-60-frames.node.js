/**
 * MiniGameBot Phase 2A.1 - 测试 D：60 帧连续截图稳定性
 *
 * 目的：同一个授权会话，不重复申请 MediaProjection 权限，连续获取 >=60 帧；
 * 记录每帧获取耗时、保存耗时、复读耗时、文件大小、尺寸；不长期持有 Image 引用；
 * 最终调用 ScreenCapturer.stop() 并记录内存采样与异常。
 *
 * 画面变化方式：无障碍全局动作 openQuickSettings / back（不使用 root）。
 * 每帧写入同一个临时 PNG（results/stability-temp-frame.png），用 image.readImageSync 复读校验尺寸后
 * 在下一帧覆盖；不保留 60 张 PNG；仓库只保存结构化统计 JSON。
 *
 * 输出：results/stability-60-frames.result.json / .progress.log
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULTS_DIR = path.join(__dirname, 'results');
const PROGRESS_FILE = path.join(RESULTS_DIR, 'stability-60-frames.progress.log');
const OUT_FILE = path.join(RESULTS_DIR, 'stability-60-frames.result.json');
const TEMP_PNG = path.join(RESULTS_DIR, 'stability-temp-frame.png');
const TARGET_FRAMES = 60;
const T0 = Date.now();
try { fs.mkdirSync(RESULTS_DIR, { recursive: true }); } catch (e) {}

const R = {
  test: 'phase2a1_stability_60_frames',
  time: new Date().toISOString(),
  note: '测试 D：单次授权会话连续 60 帧；每帧写临时 PNG 并 readImageSync 复读；不保留 60 张截图',
  targetFrames: TARGET_FRAMES,
  steps: [],
  frames: [],
  memorySamples: [],
};
function flush() { try { fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8'); } catch (e) {} }
function log(step, data, quiet) {
  const rec = { t: new Date().toISOString(), ms: Date.now() - T0, step: step };
  if (data !== undefined) rec.data = data;
  R.steps.push(rec);
  if (!quiet) flush();
  try { fs.appendFileSync(PROGRESS_FILE, JSON.stringify(rec) + '\n'); } catch (e) {}
}
function errStr(e) { try { return String((e && (e.stack || e.message)) || e); } catch (_) { return 'unprintable'; } }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function withTimeout(p, ms, label) {
  let timer = null;
  const timeout = new Promise(function (_, rej) { timer = setTimeout(function () { rej(new Error(label + ' timeout after ' + ms + 'ms')); }, ms); });
  return Promise.race([Promise.resolve(p), timeout]).then(
    function (v) { clearTimeout(timer); return v; },
    function (e) { clearTimeout(timer); throw e; }
  );
}
function sha256File(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function snap(o) {
  if (!o) return null;
  const out = {};
  ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled'].forEach(function (k) { try { out[k] = o[k]; } catch (e) { out[k] = 'ERR:' + errStr(e); } });
  try { const b = o.boundsInScreen; out.bounds = [b.left, b.top, b.right, b.bottom]; out.center = [b.centerX, b.centerY]; } catch (e) {}
  return out;
}
function memSample() {
  try { const m = process.memoryUsage(); return { rss: m.rss, heapTotal: m.heapTotal, heapUsed: m.heapUsed, external: m.external, arrayBuffers: m.arrayBuffers }; }
  catch (e) { return { error: errStr(e) }; }
}

(async function main() {
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (e) {}
  log('script_start', { pid: process.pid, node: process.version, targetFrames: TARGET_FRAMES });

  let mp, acc, image, dev, dm;
  try {
    mp = require('media_projection');
    acc = require('accessibility');
    image = require('image');
    dev = require('device').device;
    dm = dev.displayMetrics || {};
    R.device = { screenWidth: Number(dm.widthPixels || dev.screenWidth), screenHeight: Number(dm.heightPixels || dev.screenHeight), densityDpi: dm.densityDpi };
    log('modules_loaded', { accessibilityEnabled: acc.enabled, device: R.device });
  } catch (e) { log('module_load_failed', { error: errStr(e) }); R.finishedAt = new Date().toISOString(); return; }
  const screenW = R.device.screenWidth; const screenH = R.device.screenHeight;

  const SYSTEM_UI = 'com.android.systemui';
  const TITLE_RE = /要开始使用.*(录制|投射)内容吗|start recording or casting|开始录制或投射/i;
  const OK_RE = /^(立即开始|开始录制|开始|Start now)$/i;
  const CANCEL_RE = /^(取消|Cancel)$/i;

  async function findAuthDialog() {
    let pkg = ''; let act = '';
    try { pkg = acc.currentPackage(); } catch (e) {}
    try { act = acc.currentActivity(); } catch (e) {}
    if (pkg !== SYSTEM_UI || !/MediaProjectionPermissionActivity/i.test(String(act || ''))) return { found: false, pkg: pkg, act: act };
    let title = null;
    try { title = await acc.select({ text: TITLE_RE }).firstOrNull(); } catch (e) { return { error: errStr(e), pkg: pkg, act: act }; }
    if (!title) return { found: false, pkg: pkg, act: act };
    const ts = snap(title);
    if (!(ts.packageName === SYSTEM_UI && ts.id === 'dialog_title' && ts.className === 'android.widget.TextView')) return { found: false, pkg: pkg, act: act };
    let btn = null;
    try { btn = await acc.select({ text: OK_RE, clickable: true }).firstOrNull(); } catch (e) { return { found: true, title: ts, buttonError: errStr(e) }; }
    if (!btn) return { found: true, title: ts, rejected: 'button_not_found' };
    const bs = snap(btn);
    let cancel = null; try { cancel = await acc.select({ text: CANCEL_RE }).firstOrNull(); } catch (e) {}
    const cs = snap(cancel);
    const boundsOk = !!(bs.bounds && bs.bounds[0] >= 0 && bs.bounds[1] >= 0 && bs.bounds[2] <= screenW && bs.bounds[3] <= screenH && bs.bounds[2] > bs.bounds[0] && bs.bounds[3] > bs.bounds[1]);
    const cancelOk = !!(cs && cs.packageName === SYSTEM_UI && cs.id === 'button2' && CANCEL_RE.test(String(cs.text || '').trim()) && cs.bounds && bs.bounds && cs.bounds[1] === bs.bounds[1]);
    const reasons = {
      activityOk: true, titleIdentityOk: true, textOk: OK_RE.test(String(bs.text || '').trim()), classOk: bs.className === 'android.widget.Button',
      pkgOk: bs.packageName === SYSTEM_UI, shortIdOk: bs.id === 'button1', clickableOk: bs.clickable === true && bs.enabled !== false, boundsOk: boundsOk, cancelOk: cancelOk,
    };
    return { found: true, ok: Object.keys(reasons).every(function (k) { return reasons[k] === true; }), reasons: reasons, pkg: pkg, act: act, title: ts, button: bs, cancel: cs, buttonObj: btn };
  }

  let stopPoll = false; let handled = false;
  const pollStats = { iterations: 0, foundCount: 0, errors: 0 };
  const clickInfo = { attempted: false, result: null, target: 'button1/立即开始' };
  let pollPromise = (async function pollLoop() {
    while (!stopPoll) {
      pollStats.iterations++;
      try {
        const res = await findAuthDialog();
        if (res.error) { pollStats.errors++; if (pollStats.errors <= 3) log('dialog_probe_error', { error: res.error }); }
        else if (res.found) {
          pollStats.foundCount++;
          if (!handled) {
            handled = true;
            R.dialog = { ok: res.ok, reasons: res.reasons, pkg: res.pkg, act: res.act, title: res.title, button: res.button, cancel: res.cancel };
            log('dialog_detected', R.dialog);
            if (res.ok && res.buttonObj && typeof res.buttonObj.click === 'function') {
              clickInfo.attempted = true;
              try { const ret = await withTimeout(Promise.resolve(res.buttonObj.click()), 5000, 'click'); clickInfo.result = ret; log('after_click', { target: clickInfo.target, ret: ret }); }
              catch (e) { clickInfo.result = 'ERR:' + errStr(e); log('click_error', { error: errStr(e) }); }
            } else { clickInfo.result = 'SKIPPED'; log('click_skipped', { ok: res.ok }); }
          }
        }
      } catch (e) { pollStats.errors++; if (pollStats.errors <= 3) log('poll_exception', { error: errStr(e) }); }
      await sleep(250);
    }
  })();

  // 单次授权
  let capturer = null; let authError = null;
  log('before_requestScreenCapture');
  let req = null;
  try { req = mp.requestScreenCapture({ orientation: mp.Orientation && mp.Orientation.AUTO }); log('after_requestScreenCapture', { isPromise: !!(req && typeof req.then === 'function') }); }
  catch (e) { authError = e; log('requestScreenCapture_threw', { error: errStr(e) }); }
  if (req && typeof req.then === 'function') {
    try { capturer = await withTimeout(req, 20000, 'requestScreenCapture'); log('auth_success', { capturerCtor: capturer && capturer.constructor && capturer.constructor.name }); }
    catch (e) { authError = e; log('auth_failed', { name: e && e.name, message: e && e.message, stack: e && e.stack }); }
  }
  stopPoll = true;
  try { await withTimeout(pollPromise, 1000, 'pollLoop'); } catch (e) {}

  const frames = [];
  let captureError = null;
  let triggerCounts = { openQuickSettings: 0, back: 0, triggerErrors: 0, triggerReturnsTrue: 0 };
  let timeoutCount = 0; let fallbackCount = 0;
  let stopOk = null;

  if (capturer) {
    try {
      log('awaiting_first_image');
      await withTimeout(Promise.resolve(capturer.awaitForImageAvailable()), 10000, 'awaitForImageAvailable');
      log('first_image_available');
      R.memorySamples.push({ atFrame: 0, phase: 'before_first_frame', memory: memSample() });

      for (let i = 1; i <= TARGET_FRAMES; i++) {
        const fT0 = Date.now();
        let triggerInfo = { action: 'none', triggerMs: 0, ret: null };
        if (i > 1) {
          const action = (i % 2 === 0) ? 'openQuickSettings' : 'back';
          const tT = Date.now();
          try {
            const ret = await withTimeout(Promise.resolve(acc[action]()), 3000, 'acc.' + action);
            triggerInfo = { action: 'accessibility.' + action, triggerMs: Date.now() - tT, ret: ret };
            triggerCounts[action] = (triggerCounts[action] || 0) + 1;
            if (ret === true) triggerCounts.triggerReturnsTrue++;
          } catch (e) {
            triggerInfo = { action: 'accessibility.' + action, triggerMs: Date.now() - tT, error: errStr(e) };
            triggerCounts.triggerErrors++;
          }
          await sleep(150);
        }

        const waitT0 = Date.now();
        let img = null; let waitTimeout = false;
        if (i === 1) img = capturer.latestImageOrNull();
        else {
          try { img = await withTimeout(capturer.nextImage(), 4000, 'nextImage#' + i); }
          catch (e) {
            waitTimeout = true; timeoutCount++;
            img = capturer.latestImageOrNull();
            fallbackCount++;
          }
        }
        const waitMs = Date.now() - waitT0;
        if (!img) { captureError = 'frame#' + i + ' image null'; log('frame_failed', { index: i, error: captureError }); break; }

        const w = img.width; const h = img.height;
        const saveT0 = Date.now();
        image.writeImageSync(img, TEMP_PNG, 100);
        const st = fs.statSync(TEMP_PNG);
        const bytes = st.size;
        const sha = sha256File(TEMP_PNG);
        const saveMs = Date.now() - saveT0;

        const readT0 = Date.now();
        let rereadOk = false; let readErr = null; let rw = null; let rh = null;
        try {
          const img2 = image.readImageSync(TEMP_PNG);
          rw = img2.width; rh = img2.height; rereadOk = (rw === w && rh === h);
          try { if (typeof img2.recycle === 'function') img2.recycle(); } catch (e) {}
        } catch (e) { readErr = errStr(e); }
        const readMs = Date.now() - readT0;

        const frameRec = {
          index: i, trigger: triggerInfo, waitMs: waitMs, waitTimeout: waitTimeout,
          saveMs: saveMs, readMs: readMs, totalMs: Date.now() - fT0,
          width: w, height: h, bytes: bytes, sha8: sha.slice(0, 8),
          rereadOk: rereadOk, readError: readErr,
          pass: !!(w === screenW && h === screenH && bytes > 1000 && rereadOk),
        };
        frames.push(frameRec);
        R.frames = frames;
        img = null; // 丢弃引用，ScreenCapturer 会在新帧时回收上一帧
        log('frame_done', { index: i, waitMs: waitMs, saveMs: saveMs, readMs: readMs, totalMs: frameRec.totalMs, bytes: bytes, sha8: frameRec.sha8, waitTimeout: waitTimeout, pass: frameRec.pass });
        if (i % 10 === 0 || i === TARGET_FRAMES) R.memorySamples.push({ atFrame: i, phase: 'after_frame', memory: memSample() });
        await sleep(40);
      }

      // 恢复前台（如快捷设置残留则 back；若不在 Bot.js 则尝试非 root 启动回 Bot.js）
      try {
        const pkgNow = acc.currentPackage();
        if (pkgNow === SYSTEM_UI) { await acc.back(); log('cleanup_back', { pkgNow: pkgNow }); await sleep(400); }
        const pkgAfter = acc.currentPackage();
        if (pkgAfter !== 'org.botjs.app') {
          try {
            const app = require('app');
            await app.launchApp('org.botjs.app');
            await sleep(800);
            log('restore_botjs_foreground', { pkgBefore: pkgAfter, pkgAfter: acc.currentPackage() });
          } catch (e2) { log('restore_botjs_foreground_error', { error: errStr(e2) }); }
        }
      } catch (e) { log('cleanup_error', { error: errStr(e) }); }

      // 停止 ScreenCapturer
      if (typeof capturer.stop === 'function') {
        try { capturer.stop(); stopOk = true; log('capturer_stopped'); }
        catch (e) { stopOk = false; log('capturer_stop_error', { error: errStr(e) }); }
      }
      // 清理临时 PNG
      try { if (fs.existsSync(TEMP_PNG)) { fs.unlinkSync(TEMP_PNG); R.tempPngDeleted = true; } } catch (e) { R.tempPngDeleteError = errStr(e); }
    } catch (e) { captureError = errStr(e); log('capture_exception', { error: captureError }); if (capturer && typeof capturer.stop === 'function') { try { capturer.stop(); stopOk = true; } catch (e2) { stopOk = false; } } }
  } else if (capturer === null) {
    // 没有拿到 capturer 时也确保清理临时文件（如果存在）
    try { if (fs.existsSync(TEMP_PNG)) fs.unlinkSync(TEMP_PNG); } catch (e) {}
  }

  const passed = frames.filter(function (f) { return f.pass; }).length;
  const failed = frames.filter(function (f) { return !f.pass; }).length;
  const shaList = frames.map(function (f) { return f.sha8; });
  const uniqueSha8 = shaList.filter(function (v, i) { return shaList.indexOf(v) === i; }).length;
  function statsOf(key) {
    const arr = frames.map(function (f) { return f[key]; }).filter(function (v) { return typeof v === 'number' && isFinite(v); });
    if (!arr.length) return null;
    const sum = arr.reduce(function (a, b) { return a + b; }, 0);
    const sorted = arr.slice().sort(function (a, b) { return a - b; });
    return {
      min: Math.round(sorted[0] * 10) / 10,
      avg: Math.round((sum / arr.length) * 10) / 10,
      max: Math.round(sorted[sorted.length - 1] * 10) / 10,
      p95: Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] * 10) / 10,
      samples: arr.length,
    };
  }
  R.frameStats = {
    waitMs: statsOf('waitMs'), saveMs: statsOf('saveMs'), readMs: statsOf('readMs'), totalMs: statsOf('totalMs'),
    bytesMin: frames.length ? Math.min.apply(null, frames.map(function (f) { return f.bytes; })) : null,
    bytesMax: frames.length ? Math.max.apply(null, frames.map(function (f) { return f.bytes; })) : null,
    waitTimeouts: timeoutCount, fallbackLatestImageCount: fallbackCount,
    uniqueSha8Count: uniqueSha8,
  };
  R.summary = {
    authorizationSuccess: !!capturer,
    authorizationSessionsUsed: req ? 1 : 0,
    targetFrames: TARGET_FRAMES,
    framesCaptured: frames.length,
    framesPassed: passed,
    framesFailed: failed,
    allFramesPass: passed === TARGET_FRAMES && frames.length === TARGET_FRAMES,
    waitTimeoutCount: timeoutCount,
    fallbackLatestImageCount: fallbackCount,
    uniqueSha8Count: uniqueSha8,
    triggerCounts: triggerCounts,
    capturerStopped: stopOk,
    tempPngDeleted: !!R.tempPngDeleted,
    retainedImageRefs: 0,
    authError: authError ? errStr(authError) : null,
    captureError: captureError,
    durationMs: Date.now() - T0,
    memoryFirst: R.memorySamples.length ? R.memorySamples[0].memory : null,
    memoryLast: R.memorySamples.length ? R.memorySamples[R.memorySamples.length - 1].memory : null,
    pass: !!(passed === TARGET_FRAMES && frames.length === TARGET_FRAMES && stopOk === true && !captureError && !authError),
  };
  R.finishedAt = new Date().toISOString();
  R.durationMs = Date.now() - T0;
  log('script_finished', R.summary);
  try { const t = setTimeout(function () { try { process.exit(0); } catch (e) {} }, 3000); if (t && t.unref) t.unref(); } catch (e) {}
})().catch(function (e) { log('fatal_main', { error: errStr(e) }); try { process.exitCode = 1; } catch (_) {} });