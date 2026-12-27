/**
 * MiniGameBot Phase 2A.1 - 测试 B：用户拒绝授权路径
 *
 * 目的：单次发起 requestScreenCapture，严格识别真实授权弹窗后，
 * 仅在测试模式下点击“取消”（button2/取消），验证：
 *  - 请求 Promise reject（错误类型/信息）
 *  - 未获得 ScreenCapturer
 *  - 没有误点“立即开始”
 *  - 轮询任务停止、脚本正常结束、引擎不挂起
 *
 * 本脚本只点击取消按钮，与正式自动允许逻辑相互独立。
 * 输出：results/deny-capture.result.json / .progress.log
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RESULTS_DIR = path.join(__dirname, 'results');
const PROGRESS_FILE = path.join(RESULTS_DIR, 'deny-capture.progress.log');
const OUT_FILE = path.join(RESULTS_DIR, 'deny-capture.result.json');
const T0 = Date.now();
try { fs.mkdirSync(RESULTS_DIR, { recursive: true }); } catch (e) {}

const R = {
  test: 'phase2a1_deny_capture',
  time: new Date().toISOString(),
  note: '测试 B：用户拒绝授权路径；只点击系统弹窗“取消”(button2)，绝不点击“立即开始”',
  steps: [],
  clicks: [],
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
function snap(o) {
  if (!o) return null;
  const out = {};
  ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled'].forEach(function (k) { try { out[k] = o[k]; } catch (e) { out[k] = 'ERR:' + errStr(e); } });
  try { const b = o.boundsInScreen; out.bounds = [b.left, b.top, b.right, b.bottom]; out.center = [b.centerX, b.centerY]; } catch (e) {}
  return out;
}

(async function main() {
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (e) {}
  log('script_start', { pid: process.pid, node: process.version, dirname: __dirname });
  let mp, acc, dev, dm;
  try {
    mp = require('media_projection');
    acc = require('accessibility');
    dev = require('device').device;
    dm = dev.displayMetrics || {};
    R.device = { screenWidth: Number(dm.widthPixels || dev.screenWidth), screenHeight: Number(dm.heightPixels || dev.screenHeight) };
    log('modules_loaded', { accessibilityEnabled: acc.enabled, device: R.device });
  } catch (e) { log('module_load_failed', { error: errStr(e) }); R.finishedAt = new Date().toISOString(); return; }
  const screenW = R.device.screenWidth; const screenH = R.device.screenHeight;

  const SYSTEM_UI = 'com.android.systemui';
  const TITLE_RE = /要开始使用.*(录制|投射)内容吗|start recording or casting|开始录制或投射/i;
  const OK_RE = /^(立即开始|开始录制|开始|Start now)$/i;
  const CANCEL_RE = /^(取消|Cancel)$/i;

  async function findDialogForDeny() {
    let pkg = ''; let act = '';
    try { pkg = acc.currentPackage(); } catch (e) {}
    try { act = acc.currentActivity(); } catch (e) {}
    if (pkg !== SYSTEM_UI || !/MediaProjectionPermissionActivity/i.test(String(act || ''))) return { found: false, pkg: pkg, act: act };
    let title = null;
    try { title = await acc.select({ text: TITLE_RE }).firstOrNull(); } catch (e) { return { error: errStr(e), pkg: pkg, act: act }; }
    if (!title) return { found: false, pkg: pkg, act: act };
    const ts = snap(title);
    if (!(ts.packageName === SYSTEM_UI && ts.id === 'dialog_title' && ts.className === 'android.widget.TextView')) return { found: false, pkg: pkg, act: act, rejected: 'title_identity', title: ts };

    let allow = null; let cancel = null;
    try { allow = await acc.select({ text: OK_RE, clickable: true }).firstOrNull(); } catch (e) {}
    try { cancel = await acc.select({ text: CANCEL_RE, clickable: true }).firstOrNull(); } catch (e) {}
    const as = snap(allow); const cs = snap(cancel);
    const boundsOkFor = function (s) { return !!(s && s.bounds && s.bounds[0] >= 0 && s.bounds[1] >= 0 && s.bounds[2] <= screenW && s.bounds[3] <= screenH && s.bounds[2] > s.bounds[0] && s.bounds[3] > s.bounds[1]); };
    const allowOk = !!(as && as.packageName === SYSTEM_UI && as.id === 'button1' && as.className === 'android.widget.Button' && as.clickable === true && as.enabled !== false && OK_RE.test(String(as.text || '').trim()) && boundsOkFor(as));
    const cancelOk = !!(cs && cs.packageName === SYSTEM_UI && cs.id === 'button2' && cs.className === 'android.widget.Button' && cs.clickable === true && cs.enabled !== false && CANCEL_RE.test(String(cs.text || '').trim()) && boundsOkFor(cs));
    const sameRow = !!(as && cs && as.bounds && cs.bounds && as.bounds[1] === cs.bounds[1]);
    const ok = allowOk && cancelOk && sameRow;
    return { found: true, ok: ok, reasons: { activityOk: true, titleIdentityOk: true, allowOk: allowOk, cancelOk: cancelOk, sameRow: sameRow }, pkg: pkg, act: act, title: ts, allow: as, cancel: cs, cancelObj: cancel };
  }

  let stopPoll = false; let handled = false;
  const pollStats = { iterations: 0, foundCount: 0, errors: 0 };
  const clickInfo = { attempted: false, target: null, result: null, allowClicked: false };
  let cancelClickedAt = null; let dialogClosedAfterCancel = null;

  let pollPromise = (async function pollLoop() {
    while (!stopPoll) {
      pollStats.iterations++;
      try {
        const res = await findDialogForDeny();
        if (res.error) { pollStats.errors++; if (pollStats.errors <= 3) log('dialog_probe_error', { error: res.error }); }
        else if (res.found) {
          pollStats.foundCount++;
          if (!handled) {
            handled = true;
            R.dialog = { ok: res.ok, reasons: res.reasons, pkg: res.pkg, act: res.act, title: res.title, allowButtonSnapshot: res.allow, cancelButtonSnapshot: res.cancel };
            log('dialog_detected', R.dialog);
            if (res.ok && res.cancelObj && typeof res.cancelObj.click === 'function') {
              clickInfo.attempted = true; clickInfo.target = 'button2/取消';
              R.clicks.push({ phase: 'before_cancel_click', target: 'button2/取消', cancelSnapshot: res.cancel, allowSnapshotUntouched: res.allow });
              log('before_cancel_click', { target: clickInfo.target });
              try {
                const ret = await withTimeout(Promise.resolve(res.cancelObj.click()), 4000, 'cancel.click');
                clickInfo.result = ret; cancelClickedAt = Date.now();
                log('after_cancel_click', { target: clickInfo.target, ret: ret });
              } catch (e) { clickInfo.result = 'ERR:' + errStr(e); log('cancel_click_error', { error: errStr(e) }); }
            } else {
              clickInfo.result = 'SKIPPED_BLOCKED';
              log('deny_blocked', { reason: 'dialog constraints not fully satisfied; not clicking cancel or allow', reasons: res.reasons });
            }
          }
        }
      } catch (e) { pollStats.errors++; if (pollStats.errors <= 3) log('poll_exception', { error: errStr(e) }); }
      await sleep(250);
    }
  })();

  // 单次发起授权；立即挂观察器记录 Promise 最终状态
  const reqObs = { called: false, returnedPromise: false, state: 'not_called', settledAtMs: null, resolvedValueType: null, errorName: null, errorMessage: null, errorStack: null };
  R.request = reqObs;
  log('before_requestScreenCapture');
  let req = null;
  try {
    reqObs.called = true;
    req = mp.requestScreenCapture({ orientation: mp.Orientation && mp.Orientation.AUTO });
    reqObs.returnedPromise = !!(req && typeof req.then === 'function');
    log('after_requestScreenCapture', { isPromise: reqObs.returnedPromise });
  } catch (e) { reqObs.state = 'threw_sync'; reqObs.errorMessage = errStr(e); log('requestScreenCapture_threw', { error: errStr(e) }); }

  if (req && typeof req.then === 'function') {
    req.then(
      function (val) {
        reqObs.state = 'resolved'; reqObs.settledAtMs = Date.now() - T0;
        reqObs.resolvedValueType = val && val.constructor && val.constructor.name || typeof val;
        log('request_resolved_unexpected', { valueType: reqObs.resolvedValueType });
      },
      function (e) {
        reqObs.state = 'rejected'; reqObs.settledAtMs = Date.now() - T0;
        reqObs.errorName = e && e.name; reqObs.errorMessage = e && e.message; reqObs.errorStack = e && e.stack;
        reqObs.errorCtor = e && e.constructor && e.constructor.name;
        log('request_rejected', { name: reqObs.errorName, ctor: reqObs.errorCtor, message: reqObs.errorMessage, settledAtMs: reqObs.settledAtMs });
      }
    );
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline && reqObs.state !== 'resolved' && reqObs.state !== 'rejected') await sleep(100);
  }

  // 等待弹窗关闭并确认轮询收尾
  stopPoll = true;
  try { await withTimeout(pollPromise, 1500, 'pollLoop'); } catch (e) { log('poll_stop_timeout', { error: errStr(e) }); }
  await sleep(500);
  try {
    const pkgNow = acc.currentPackage(); const actNow = acc.currentActivity();
    R.after = { currentPackage: pkgNow, currentActivity: actNow };
    const still = await withTimeout((async function () { try { return !!(await acc.select({ text: TITLE_RE }).firstOrNull()); } catch (e) { return 'ERR:' + errStr(e); } })(), 1500, 'stillDialogCheck');
    dialogClosedAfterCancel = (still === false);
    R.after.dialogTitleStillVisible = still;
    log('after_cancel_state', R.after);
  } catch (e) { log('after_cancel_state_error', { error: errStr(e) }); }

  const rejected = reqObs.state === 'rejected';
  const errorLooksRight = rejected && reqObs.errorName === 'ScreenCaptureRequestError' && /code\s*=\s*0/.test(String(reqObs.errorMessage || ''));
  const noCapturer = reqObs.state !== 'resolved';
  const cancelClicked = clickInfo.attempted && clickInfo.result === true && clickInfo.target === 'button2/取消';
  const allowNotClicked = clickInfo.allowClicked === false && R.clicks.every(function (c) { return c.target !== 'button1/立即开始'; });
  const pollStopped = stopPoll === true;
  R.summary = {
    requestRejected: rejected,
    errorName: reqObs.errorName,
    errorCtor: reqObs.errorCtor,
    errorMessage: reqObs.errorMessage,
    errorLooksLikeScreenCaptureRequestErrorCanceled: errorLooksRight,
    capturerObtained: !noCapturer,
    cancelClicked: cancelClicked,
    clickResult: clickInfo.result,
    clickTarget: clickInfo.target,
    allowButtonClicked: !allowNotClicked,
    pollStopped: pollStopped,
    pollIterations: pollStats.iterations,
    pollFoundCount: pollStats.foundCount,
    pollErrors: pollStats.errors,
    dialogClosedAfterCancel: dialogClosedAfterCancel,
    scriptEndedNormally: true,
    pass: !!(rejected && errorLooksRight && noCapturer && cancelClicked && allowNotClicked && pollStopped),
  };
  R.finishedAt = new Date().toISOString();
  R.durationMs = Date.now() - T0;
  log('script_finished', R.summary);
  try { const t = setTimeout(function () { try { process.exit(0); } catch (e) {} }, 2500); if (t && t.unref) t.unref(); } catch (e) {}
})().catch(function (e) { log('fatal_main', { error: errStr(e) }); try { process.exitCode = 1; } catch (_) {} });