/**
 * MiniGameBot Phase 2A.1 - 测试 A：无 root 截图链路
 *
 * 目的：不调用任何 root 提权命令、不执行 root 身份检查或 root shell 命令，
 * 仅使用 Node.js MediaProjection + accessibility + image，完成：
 *   发起授权 -> 严格识别并点击授权弹窗 -> 获取 ScreenCapturer -> 连续获取 5 帧
 *   -> 每帧保存 PNG 并用 image.readImageSync 复读。
 *
 * 画面变化方式：使用无障碍全局动作 openQuickSettings / back（通知栏快捷设置开关），
 * 不使用 shell，不使用 root；允许静止画面，不要求帧哈希不同。
 *
 * 输出：
 *  - results/no-root-capture.result.json
 *  - results/no-root-capture.progress.log
 *  - results/no-root-capture-1..5.png（仅本地验证，.gitignore 排除，不入库）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULTS_DIR = path.join(__dirname, 'results');
const PROGRESS_FILE = path.join(RESULTS_DIR, 'no-root-capture.progress.log');
const OUT_FILE = path.join(RESULTS_DIR, 'no-root-capture.result.json');
const T0 = Date.now();

try { fs.mkdirSync(RESULTS_DIR, { recursive: true }); } catch (e) {}

const R = {
  test: 'phase2a1_no_root_capture',
  time: new Date().toISOString(),
  note: '测试 A：无 root 截图链路；不调用 shell 与任何 root 能力；画面变化使用无障碍快捷设置开关',
  steps: [],
  frameResults: [],
  accessibilityActions: [],
  shellApiCalls: [],
  rootApiCalls: [],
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
function sha256File(file) { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch (e) { return 'ERR:' + errStr(e); } }
function snap(o) {
  if (!o) return null;
  const out = {};
  ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled'].forEach(function (k) { try { out[k] = o[k]; } catch (e) { out[k] = 'ERR:' + errStr(e); } });
  try { const b = o.boundsInScreen; out.bounds = [b.left, b.top, b.right, b.bottom]; out.center = [b.centerX, b.centerY]; } catch (e) {}
  return out;
}

// 静态审计：确认本脚本源码里没有 root 提权选项 / root 身份检查调用
function staticRootAudit() {
  const src = fs.readFileSync(__filename, 'utf8');
  const patterns = {
    rootTrueOption: /root\s*:\s*true/g,
    checkAccessCall: /checkAccess\s*\(/g,
    isRootAvailableCall: /isRootAvailable\s*\(/g,
    requireShell: /require\s*\(\s*['"]shell['"]\s*\)/g,
  };
  const counts = {};
  Object.keys(patterns).forEach(function (k) { counts[k] = (src.match(patterns[k]) || []).length; });
  return counts;
}

(async function main() {
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (e) {}
  R.staticRootAudit = staticRootAudit();
  flush();
  log('script_start', { pid: process.pid, node: process.version, cwd: process.cwd(), dirname: __dirname, staticRootAudit: R.staticRootAudit });

  let mp, acc, image, dev, dm;
  try {
    mp = require('media_projection');
    acc = require('accessibility');
    image = require('image');
    dev = require('device').device;
    dm = dev.displayMetrics || {};
    R.device = { screenWidth: Number(dm.widthPixels || dev.screenWidth), screenHeight: Number(dm.heightPixels || dev.screenHeight), densityDpi: dm.densityDpi };
    log('modules_loaded', { mediaProjectionKeys: Object.keys(mp), accessibilityEnabled: acc.enabled, imageReadImageSync: typeof image.readImageSync === 'function', device: R.device });
  } catch (e) {
    log('module_load_failed', { error: errStr(e) });
    R.finishedAt = new Date().toISOString();
    return;
  }

  const screenW = R.device.screenWidth;
  const screenH = R.device.screenHeight;
  let baselinePkg = ''; let baselineAct = '';
  try { baselinePkg = acc.currentPackage(); } catch (e) {}
  try { baselineAct = acc.currentActivity(); } catch (e) {}
  log('baseline_ui', { currentPackage: baselinePkg, currentActivity: baselineAct });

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
    if (!(ts.packageName === SYSTEM_UI && ts.id === 'dialog_title' && ts.className === 'android.widget.TextView')) return { found: false, pkg: pkg, act: act, rejected: 'title_identity', title: ts };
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
    const ok = Object.keys(reasons).every(function (k) { return reasons[k] === true; });
    return { found: true, ok: ok, reasons: reasons, pkg: pkg, act: act, title: ts, button: bs, cancel: cs, buttonObj: btn };
  }

  let stopPoll = false;
  let handled = false;
  const pollStats = { iterations: 0, foundCount: 0, errors: 0 };
  const clickInfo = { attempted: false, result: null, target: null };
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
              clickInfo.attempted = true; clickInfo.target = 'button1/立即开始';
              try { const ret = await withTimeout(Promise.resolve(res.buttonObj.click()), 5000, 'click'); clickInfo.result = ret; log('after_click', { target: clickInfo.target, ret: ret }); }
              catch (e) { clickInfo.result = 'ERR:' + errStr(e); log('click_error', { error: errStr(e) }); }
            } else { clickInfo.result = 'SKIPPED'; log('click_skipped', { ok: res.ok }); }
          }
        }
      } catch (e) { pollStats.errors++; if (pollStats.errors <= 3) log('poll_exception', { error: errStr(e) }); }
      await sleep(250);
    }
  })();

  // 单次发起授权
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

  // 无 root 画面变化：无障碍全局动作（快捷设置开/关）
  async function triggerNonRootScreenChange(nextFrameIndex) {
    const action = (nextFrameIndex % 2 === 0) ? 'openQuickSettings' : 'back';
    const rec = { forFrame: nextFrameIndex, action: action, time: new Date().toISOString() };
    try {
      const ret = await withTimeout(Promise.resolve(acc[action]()), 3000, 'acc.' + action);
      rec.ret = ret; rec.ok = true;
    } catch (e) { rec.ok = false; rec.error = errStr(e); }
    R.accessibilityActions.push(rec);
    log('non_root_screen_change', rec);
    return rec;
  }

  const frameResults = [];
  let captureError = null;
  if (capturer) {
    try {
      log('awaiting_first_image');
      await withTimeout(Promise.resolve(capturer.awaitForImageAvailable()), 10000, 'awaitForImageAvailable');
      log('first_image_available');
      for (let i = 1; i <= 5; i++) {
        const fT0 = Date.now();
        let trigger = null;
        if (i > 1) {
          trigger = await triggerNonRootScreenChange(i);
          await sleep(120);
        }
        let img = null;
        let waitErr = null;
        if (i === 1) img = capturer.latestImageOrNull();
        else {
          try { img = await withTimeout(capturer.nextImage(), 4000, 'nextImage#' + i); }
          catch (e) { waitErr = errStr(e); log('nextImage_timeout', { index: i, error: waitErr }); img = capturer.latestImageOrNull(); }
        }
        if (!img) { captureError = 'frame#' + i + ' image null'; log('frame_failed', { index: i, error: captureError }); break; }
        const file = path.join(RESULTS_DIR, 'no-root-capture-' + i + '.png');
        try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (e) {}
        const saveT0 = Date.now();
        image.writeImageSync(img, file, 100);
        const st = fs.statSync(file);
        const sha = sha256File(file);
        const saveMs = Date.now() - saveT0;
        const w = img.width; const h = img.height;
        const readT0 = Date.now();
        let reread = { ok: false };
        try {
          const img2 = image.readImageSync(file);
          reread = { ok: true, width: img2.width, height: img2.height };
          try { if (typeof img2.recycle === 'function') img2.recycle(); } catch (e) {}
        } catch (e) { reread = { ok: false, error: errStr(e) }; }
        const readMs = Date.now() - readT0;
        const rec = {
          index: i, trigger: trigger ? { api: 'accessibility.' + trigger.action, ok: trigger.ok, ret: trigger.ret } : 'authorized-first-frame',
          srcWidth: w, srcHeight: h, bytes: st.size, sha256: sha, sha8: sha.slice(0, 8),
          reread: reread, nextImageTimeout: !!waitErr, totalMs: Date.now() - fT0, saveMs: saveMs, readMs: readMs,
          pass: !!(w === screenW && h === screenH && st.size > 1000 && reread.ok && reread.width === w && reread.height === h),
        };
        frameResults.push(rec); R.frameResults = frameResults;
        log('frame_saved', rec);
        img = null; // 不长期持有 ScreenCapturer 的 Image 引用
        await sleep(80);
      }
      // 恢复前台：如果当前在快捷设置/系统 UI，退回 Bot.js
      try {
        const pkgNow = acc.currentPackage();
        if (pkgNow === SYSTEM_UI) { const bk = await acc.back(); R.accessibilityActions.push({ action: 'back(cleanup)', ok: true, ret: bk }); log('cleanup_back', { ret: bk }); }
      } catch (e) { log('cleanup_back_error', { error: errStr(e) }); }
    } catch (e) { captureError = errStr(e); log('capture_exception', { error: captureError }); }
  }

  if (capturer && typeof capturer.stop === 'function') {
    try { capturer.stop(); log('capturer_stopped'); } catch (e) { log('capturer_stop_error', { error: errStr(e) }); }
  }

  const passed = frameResults.filter(function (f) { return f.pass; }).length;
  const allPass = passed === 5;
  const staticAuditClean = Object.keys(R.staticRootAudit).every(function (k) { return R.staticRootAudit[k] === 0; });
  R.summary = {
    authorizationSuccess: !!capturer,
    framesRequested: 5,
    framesPassed: passed,
    distinctFrameHashes: (function () { const seen = []; frameResults.forEach(function (f) { if (seen.indexOf(f.sha256) < 0) seen.push(f.sha256); }); return seen.length; })(),
    allFramesPass: allPass,
    shellApiCalls: R.shellApiCalls.length,
    rootApiCalls: R.rootApiCalls.length,
    staticRootAudit: R.staticRootAudit,
    staticAuditClean: staticAuditClean,
    screenChangeMethod: 'accessibility.openQuickSettings / accessibility.back',
    authorizationSessionsUsed: req ? 1 : 0,
    clickTarget: clickInfo.target,
    clickResult: clickInfo.result,
    authError: authError ? errStr(authError) : null,
    captureError: captureError,
    pass: !!(allPass && staticAuditClean && R.shellApiCalls.length === 0 && R.rootApiCalls.length === 0),
  };
  R.finishedAt = new Date().toISOString();
  R.durationMs = Date.now() - T0;
  log('script_finished', R.summary);
  try { const t = setTimeout(function () { try { process.exit(0); } catch (e) {} }, 3000); if (t && t.unref) t.unref(); } catch (e) {}
})().catch(function (e) { log('fatal_main', { error: errStr(e) }); try { process.exitCode = 1; } catch (_) {} });