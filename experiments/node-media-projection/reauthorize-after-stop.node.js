/**
 * MiniGameBot Phase 2A.1 - 测试 E：停止后重新申请授权
 *
 * 目的：
 *  1) 第一次授权成功，获取数帧；
 *  2) 调用 ScreenCapturer.stop()，确认第一会话结束；
 *  3) 第二次发起 requestScreenCapture；
 *  4) 如果系统再次弹出授权框，按严格条件自动点击；如果未弹窗则按实际结果记录（不预设）；
 *  5) 验证第二个 ScreenCapturer 能正常读图，且两次会话对象/生命周期没有混淆。
 *
 * 输出：results/reauthorize-after-stop.result.json / .progress.log
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULTS_DIR = path.join(__dirname, 'results');
const PROGRESS_FILE = path.join(RESULTS_DIR, 'reauthorize-after-stop.progress.log');
const OUT_FILE = path.join(RESULTS_DIR, 'reauthorize-after-stop.result.json');
const TEMP_PNG = path.join(RESULTS_DIR, 'reauthorize-temp.png');
const T0 = Date.now();
try { fs.mkdirSync(RESULTS_DIR, { recursive: true }); } catch (e) {}

const R = {
  test: 'phase2a1_reauthorize_after_stop',
  time: new Date().toISOString(),
  note: '测试 E：停止后重新申请授权的双会话生命周期验证',
  steps: [],
  sessions: [],
};
function flush() { try { fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8'); } catch (e) {} }
function log(step, data) {
  const rec = { t: new Date().toISOString(), ms: Date.now() - T0, step: step };
  if (data !== undefined) rec.data = data;
  R.steps.push(rec); flush();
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

(async function main() {
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (e) {}
  log('script_start', { pid: process.pid, node: process.version });

  let app, mp, acc, image, dev, dm;
  try {
    app = require('app');
    mp = require('media_projection');
    acc = require('accessibility');
    image = require('image');
    dev = require('device').device;
    dm = dev.displayMetrics || {};
    R.device = { screenWidth: Number(dm.widthPixels || dev.screenWidth), screenHeight: Number(dm.heightPixels || dev.screenHeight) };
    log('modules_loaded', { accessibilityEnabled: acc.enabled, device: R.device });
  } catch (e) { log('module_load_failed', { error: errStr(e) }); R.finishedAt = new Date().toISOString(); return; }
  const screenW = R.device.screenWidth; const screenH = R.device.screenHeight;

  // 确保 Bot.js 在前台（Android 10+ 要求；非 root）
  try {
    const p0 = acc.currentPackage();
    if (p0 !== 'org.botjs.app') {
      R.foregroundRestore = { before: p0 };
      await app.launchApp('org.botjs.app');
      await sleep(900);
      R.foregroundRestore.after = acc.currentPackage();
      log('foreground_restore', R.foregroundRestore);
    } else { R.foregroundRestore = { before: p0, after: p0, skipped: true }; }
  } catch (e) { log('foreground_restore_error', { error: errStr(e) }); }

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

  // 单个授权会话：发起一次请求 + 独立轮询 + 严格点击
  async function authorizeSession(label) {
    const s = {
      label: label, requestCalled: false, returnedPromise: false,
      dialogDetected: false, dialogFoundCount: 0, dialog: null, pollIterations: 0, pollErrors: 0,
      clickAttempted: false, clickResult: null, clickTarget: 'button1/立即开始',
      requestedAt: new Date().toISOString(), requestAtMs: Date.now() - T0,
      resolvedAt: null, resolvedAtMs: null, rejectedAt: null, rejectedAtMs: null,
      errorName: null, errorMessage: null, capturerCtor: null, stopAtMs: null, stopped: false,
    };
    let stopPoll = false; let handled = false;
    let resolvePoll;
    const pollDone = new Promise(function (r) { resolvePoll = r; });
    const pollPromise = (async function pollLoop() {
      while (!stopPoll) {
        s.pollIterations++;
        try {
          const res = await findAuthDialog();
          if (res.error) { s.pollErrors++; if (s.pollErrors <= 3) log(label + '_dialog_probe_error', { error: res.error }); }
          else if (res.found) {
            s.dialogFoundCount++;
            if (!handled) {
              handled = true; s.dialogDetected = true;
              s.dialog = { ok: res.ok, reasons: res.reasons, pkg: res.pkg, act: res.act, title: res.title, button: res.button, cancel: res.cancel };
              log(label + '_dialog_detected', s.dialog);
              if (res.ok && res.buttonObj && typeof res.buttonObj.click === 'function') {
                s.clickAttempted = true;
                try { const ret = await withTimeout(Promise.resolve(res.buttonObj.click()), 5000, 'click'); s.clickResult = ret; log(label + '_after_click', { target: s.clickTarget, ret: ret }); }
                catch (e) { s.clickResult = 'ERR:' + errStr(e); log(label + '_click_error', { error: errStr(e) }); }
              } else { s.clickResult = 'SKIPPED'; log(label + '_click_skipped', { ok: res.ok }); }
            }
          }
        } catch (e) { s.pollErrors++; if (s.pollErrors <= 3) log(label + '_poll_exception', { error: errStr(e) }); }
        await sleep(250);
      }
      resolvePoll();
    })();

    let req = null;
    log(label + '_before_requestScreenCapture', { requestAtMs: s.requestAtMs });
    try {
      s.requestCalled = true;
      req = mp.requestScreenCapture({ orientation: mp.Orientation && mp.Orientation.AUTO });
      s.returnedPromise = !!(req && typeof req.then === 'function');
      log(label + '_after_requestScreenCapture', { isPromise: s.returnedPromise });
    } catch (e) {
      s.errorName = e && e.name; s.errorMessage = errStr(e); log(label + '_request_threw', { error: errStr(e) });
    }

    let capturer = null;
    if (req && typeof req.then === 'function') {
      const observed = req.then(
        function (c) { s.resolvedAt = new Date().toISOString(); s.resolvedAtMs = Date.now() - T0; s.capturerCtor = c && c.constructor && c.constructor.name; log(label + '_request_resolved', { resolvedAtMs: s.resolvedAtMs, capturerCtor: s.capturerCtor }); return c; },
        function (e) { s.rejectedAt = new Date().toISOString(); s.rejectedAtMs = Date.now() - T0; s.errorName = e && e.name; s.errorMessage = e && e.message; log(label + '_request_rejected', { name: s.errorName, message: s.errorMessage }); throw e; }
      );
      try { capturer = await withTimeout(observed, 20000, label + '_requestScreenCapture'); }
      catch (e) { if (!s.errorName) { s.errorName = e && e.name; s.errorMessage = errStr(e); } log(label + '_auth_failed', { error: errStr(e) }); }
    }

    stopPoll = true;
    try { await withTimeout(pollDone, 1500, label + '_pollLoopStop'); } catch (e) { log(label + '_poll_stop_timeout', { error: errStr(e) }); }
    return { session: s, capturer: capturer };
  }

  // 采集若干帧（写临时 PNG + readImageSync 复读）
  async function captureFrames(label, capturer, count) {
    const results = [];
    if (!capturer) return { results: results, error: 'no capturer' };
    let err = null;
    try {
      await withTimeout(Promise.resolve(capturer.awaitForImageAvailable()), 10000, label + '_awaitFirstImage');
      for (let i = 1; i <= count; i++) {
        let trigger = null;
        if (i > 1) {
          const action = (i % 2 === 0) ? 'openQuickSettings' : 'back';
          const tT = Date.now();
          try { const ret = await withTimeout(Promise.resolve(acc[action]()), 3000, label + '_acc_' + action); trigger = { action: action, ret: ret, ok: true, ms: Date.now() - tT }; }
          catch (e) { trigger = { action: action, ok: false, error: errStr(e), ms: Date.now() - tT }; }
          log(label + '_screen_change', { index: i, trigger: trigger });
          await sleep(150);
        }
        let img = null; let waitTimeout = false;
        if (i === 1) img = capturer.latestImageOrNull();
        else {
          try { img = await withTimeout(capturer.nextImage(), 4000, label + '_nextImage#' + i); }
          catch (e) { waitTimeout = true; img = capturer.latestImageOrNull(); }
        }
        if (!img) { err = label + ' frame#' + i + ' null'; break; }
        const w = img.width; const h = img.height;
        try { if (fs.existsSync(TEMP_PNG)) fs.unlinkSync(TEMP_PNG); } catch (e) {}
        image.writeImageSync(img, TEMP_PNG, 100);
        const st = fs.statSync(TEMP_PNG);
        const sha = sha256File(TEMP_PNG);
        let rereadOk = false; let rw = null; let rh = null; let readErr = null;
        try { const img2 = image.readImageSync(TEMP_PNG); rw = img2.width; rh = img2.height; rereadOk = (rw === w && rh === h); try { if (img2.recycle) img2.recycle(); } catch (e) {} }
        catch (e) { readErr = errStr(e); }
        const rec = {
          session: label, index: i, trigger: trigger, width: w, height: h, bytes: st.size, sha8: sha.slice(0, 8),
          waitTimeout: waitTimeout, rereadOk: rereadOk, readError: readErr,
          pass: !!(w === screenW && h === screenH && st.size > 1000 && rereadOk),
        };
        results.push(rec);
        img = null;
        log(label + '_frame_saved', rec);
        await sleep(60);
      }
      // 若画面停留在快捷设置，back 恢复
      try { if (acc.currentPackage() === SYSTEM_UI) { await acc.back(); log(label + '_cleanup_back', { ret: true }); await sleep(400); } } catch (e) {}
    } catch (e) { err = errStr(e); log(label + '_capture_exception', { error: err }); }
    return { results: results, error: err };
  }

  // ---------- Session 1 ----------
  const auth1 = await authorizeSession('session1');
  R.sessions.push(auth1.session);
  const cap1 = await captureFrames('session1', auth1.capturer, 3);
  auth1.session.frames = cap1.results;
  auth1.session.captureError = cap1.error;
  auth1.session.framesPassed = cap1.results.filter(function (f) { return f.pass; }).length;

  // 停止第一会话
  if (auth1.capturer && typeof auth1.capturer.stop === 'function') {
    try {
      auth1.capturer.stop();
      auth1.session.stopped = true; auth1.session.stopAtMs = Date.now() - T0; auth1.session.stopAt = new Date().toISOString();
      log('session1_stopped', { stopAtMs: auth1.session.stopAtMs });
    } catch (e) { auth1.session.stopError = errStr(e); log('session1_stop_error', { error: errStr(e) }); }
  }
  // 确认第一会话对象停止后的当前图状态（只读检查，不触发新帧）
  let postStopImageProbe = null;
  if (auth1.capturer) {
    try { const v = auth1.capturer.latestImageOrNull(); postStopImageProbe = { returnedNull: v === null, returnedType: v === null ? 'null' : typeof v }; }
    catch (e) { postStopImageProbe = { threw: true, error: errStr(e) }; }
  }
  auth1.session.postStopLatestImageProbe = postStopImageProbe;
  log('session1_post_stop_probe', postStopImageProbe);
  await sleep(600);
  let pkgBetween = ''; try { pkgBetween = acc.currentPackage(); } catch (e) {}
  R.betweenSessions = { currentPackage: pkgBetween, gapMs: 600, session1Stopped: auth1.session.stopped, session1StopAtMs: auth1.session.stopAtMs };
  log('between_sessions', R.betweenSessions);

  // ---------- Session 2 ----------
  const auth2 = await authorizeSession('session2');
  R.sessions.push(auth2.session);
  const cap2 = await captureFrames('session2', auth2.capturer, 2);
  auth2.session.frames = cap2.results;
  auth2.session.captureError = cap2.error;
  auth2.session.framesPassed = cap2.results.filter(function (f) { return f.pass; }).length;
  if (auth2.capturer && typeof auth2.capturer.stop === 'function') {
    try { auth2.capturer.stop(); auth2.session.stopped = true; auth2.session.stopAtMs = Date.now() - T0; auth2.session.stopAt = new Date().toISOString(); log('session2_stopped', { stopAtMs: auth2.session.stopAtMs }); }
    catch (e) { auth2.session.stopError = errStr(e); log('session2_stop_error', { error: errStr(e) }); }
  }
  try { if (fs.existsSync(TEMP_PNG)) { fs.unlinkSync(TEMP_PNG); R.tempPngDeleted = true; } } catch (e) { R.tempPngDeleteError = errStr(e); }

  const s1 = auth1.session; const s2 = auth2.session;
  const distinctObjects = !!(auth1.capturer && auth2.capturer && auth1.capturer !== auth2.capturer);
  const s1FramesOk = s1.framesPassed === 3;
  const s2FramesOk = s2.framesPassed === 2;
  const orderOk = !!(s1.stopAtMs && s2.requestAtMs && s1.stopAtMs < s2.requestAtMs);
  R.summary = {
    session1Authorized: !!auth1.capturer,
    session1FramesPassed: s1.framesPassed || 0,
    session1Stopped: s1.stopped === true,
    session1PostStopProbe: postStopImageProbe,
    session2Requested: s2.requestCalled === true,
    session2DialogDetected: s2.dialogDetected === true,
    session2DialogFoundCount: s2.dialogFoundCount,
    session2ClickAttempted: s2.clickAttempted === true,
    session2ClickResult: s2.clickResult,
    session2Authorized: !!auth2.capturer,
    session2FramesPassed: s2.framesPassed || 0,
    session2Stopped: s2.stopped === true,
    distinctCapturerObjects: distinctObjects,
    stopBeforeSecondRequest: orderOk,
    error1: s1.errorMessage || s1.captureError || null,
    error2: s2.errorMessage || s2.captureError || null,
    pass: !!(auth1.capturer && s1.stopped && s1FramesOk && auth2.capturer && s2FramesOk && s2.stopped && distinctObjects && orderOk),
  };
  R.finishedAt = new Date().toISOString();
  R.durationMs = Date.now() - T0;
  log('script_finished', R.summary);
  try { const t = setTimeout(function () { try { process.exit(0); } catch (e) {} }, 3000); if (t && t.unref) t.unref(); } catch (e) {}
})().catch(function (e) { log('fatal_main', { error: errStr(e) }); try { process.exitCode = 1; } catch (_) {} });