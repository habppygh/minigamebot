/**
 * MiniGameBot Phase 2A.1 - 测试 C：授权超时与资源清理
 *
 * 目的：设置短超时（默认 2500ms），发起一次 requestScreenCapture 但【不点击任何按钮】，
 * 超时后检查：
 *  - pollLoop 是否停止；
 *  - 请求 Promise 是否仍处于 pending；
 *  - 是否存在残留的脚本定时器；
 *  - 系统授权窗口是否仍显示；
 *  - 当前实验脚本能否自行结束（不使用 engines.stopAll，不误停其他脚本）。
 *
 * 本脚本不调用任何点击 API；残留 Android 系统弹窗由测试人员后续人工处理并记录。
 * 输出：results/timeout-cleanup.result.json / .progress.log
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RESULTS_DIR = path.join(__dirname, 'results');
const PROGRESS_FILE = path.join(RESULTS_DIR, 'timeout-cleanup.progress.log');
const OUT_FILE = path.join(RESULTS_DIR, 'timeout-cleanup.result.json');
const AUTH_TIMEOUT_MS = 2500;
const T0 = Date.now();
try { fs.mkdirSync(RESULTS_DIR, { recursive: true }); } catch (e) {}

const R = {
  test: 'phase2a1_timeout_cleanup',
  time: new Date().toISOString(),
  note: '测试 C：短超时、不点击任何按钮；检查 pollLoop / Promise / 定时器 / 残留系统弹窗 / 脚本自然退出',
  timeoutMs: AUTH_TIMEOUT_MS,
  steps: [],
  clickAttempted: false,
  stopAllCalled: false,
};

const pendingDelayResolvers = new Set();
let delayTimerCount = 0;
let delayTimerCreated = 0;

function flush() { try { fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8'); } catch (e) {} }
function log(step, data) {
  const rec = { t: new Date().toISOString(), ms: Date.now() - T0, step: step };
  if (data !== undefined) rec.data = data;
  R.steps.push(rec); flush();
  try { fs.appendFileSync(PROGRESS_FILE, JSON.stringify(rec) + '\n'); } catch (e) {}
}
function errStr(e) { try { return String((e && (e.stack || e.message)) || e); } catch (_) { return 'unprintable'; } }

function sleep(ms) {
  delayTimerCreated++;
  return new Promise(function (resolve) {
    const entry = { timer: null, reject: null };
    entry.timer = setTimeout(function () {
      pendingDelayResolvers.delete(entry);
      delayTimerCount = Math.max(0, delayTimerCount - 1);
      resolve();
    }, ms);
    pendingDelayResolvers.add(entry);
    delayTimerCount++;
  });
}

function withTimeout(promise, ms, label) {
  return new Promise(function (resolve, reject) {
    let done = false;
    setTimeout(function () { if (!done) { done = true; reject(new Error(label + ' timeout after ' + ms + 'ms')); } }, ms);
    Promise.resolve(promise).then(function (v) { if (!done) { done = true; resolve(v); } }, function (e) { if (!done) { done = true; reject(e); } });
  });
}

function activeHandlesSummary() {
  try {
    const handles = process._getActiveHandles ? process._getActiveHandles() : [];
    const types = {};
    handles.forEach(function (h) { const n = (h && h.constructor && h.constructor.name) || typeof h; types[n] = (types[n] || 0) + 1; });
    return { total: handles.length, types: types };
  } catch (e) { return { error: errStr(e) }; }
}

(async function main() {
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (e) {}
  log('script_start', { pid: process.pid, node: process.version, timeoutMs: AUTH_TIMEOUT_MS, note: '不点击任何按钮' });

  let mp, acc;
  try {
    mp = require('media_projection');
    acc = require('accessibility');
    log('modules_loaded', { mediaProjectionKeys: Object.keys(mp), accessibilityEnabled: acc.enabled });
  } catch (e) { log('module_load_failed', { error: errStr(e) }); R.finishedAt = new Date().toISOString(); return; }

  let pkg0 = ''; let act0 = '';
  try { pkg0 = acc.currentPackage(); } catch (e) {}
  try { act0 = acc.currentActivity(); } catch (e) {}
  log('baseline_ui', { currentPackage: pkg0, currentActivity: act0 });

  const SYSTEM_UI = 'com.android.systemui';
  const TITLE_RE = /要开始使用.*(录制|投射)内容吗|start recording or casting|开始录制或投射/i;
  async function readDialogState() {
    let pkg = ''; let act = '';
    try { pkg = acc.currentPackage(); } catch (e) {}
    try { act = acc.currentActivity(); } catch (e) {}
    if (pkg !== SYSTEM_UI || !/MediaProjectionPermissionActivity/i.test(String(act || ''))) return { visible: false, pkg: pkg, act: act };
    let title = null;
    try { title = await acc.select({ text: TITLE_RE }).firstOrNull(); } catch (e) { return { error: errStr(e), pkg: pkg, act: act }; }
    if (!title) return { visible: false, pkg: pkg, act: act };
    let titleText = ''; let titleId = ''; let titlePkg = '';
    try { titleText = title.text; titleId = title.id; titlePkg = title.packageName; } catch (e) {}
    return { visible: titlePkg === SYSTEM_UI && titleId === 'dialog_title', pkg: pkg, act: act, title: { text: titleText, id: titleId, packageName: titlePkg } };
  }

  // 异步轮询：仅观察，不点击（本测试固定 click=false）
  let stopPoll = false;
  let observedDialog = false;
  const pollStats = { iterations: 0, foundCount: 0, errors: 0, startedAtMs: Date.now() - T0 };
  const CLICK_ALLOWED = false;
  let pollSettled = false;
  let pollPromise = (async function pollLoop() {
    while (!stopPoll) {
      pollStats.iterations++;
      try {
        const st = await readDialogState();
        if (st.error) { pollStats.errors++; if (pollStats.errors <= 3) log('dialog_probe_error', { error: st.error }); }
        else if (st.visible) {
          pollStats.foundCount++;
          if (!observedDialog) {
            observedDialog = true;
            log('dialog_detected_no_click', { clickAllowed: CLICK_ALLOWED, pkg: st.pkg, act: st.act, title: st.title });
          }
        }
      } catch (e) { pollStats.errors++; if (pollStats.errors <= 3) log('poll_exception', { error: errStr(e) }); }
      await sleep(220);
    }
  })().then(function () { pollSettled = true; });

  // 单次发起请求，不设置 JS 层 Promise 超时（验证超时后原始 Promise 是否仍 pending）
  const reqObs = { called: false, returnedPromise: false, state: 'not_called', settled: false, settledAtMs: null, errorName: null, errorMessage: null };
  R.request = reqObs;
  log('before_requestScreenCapture');
  let req = null;
  try {
    reqObs.called = true;
    req = mp.requestScreenCapture({ orientation: mp.Orientation && mp.Orientation.AUTO });
    reqObs.returnedPromise = !!(req && typeof req.then === 'function');
    log('after_requestScreenCapture', { isPromise: reqObs.returnedPromise, jsTimeoutAppliedToPromise: false });
  } catch (e) { reqObs.state = 'threw_sync'; reqObs.settled = true; reqObs.errorMessage = errStr(e); log('requestScreenCapture_threw', { error: errStr(e) }); }

  if (req && typeof req.then === 'function') {
    reqObs.state = 'pending';
    req.then(
      function (val) { reqObs.state = 'resolved'; reqObs.settled = true; reqObs.settledAtMs = Date.now() - T0; reqObs.resolvedValueType = val && val.constructor && val.constructor.name; log('request_resolved_unexpected', { settledAtMs: reqObs.settledAtMs }); },
      function (e) { reqObs.state = 'rejected'; reqObs.settled = true; reqObs.settledAtMs = Date.now() - T0; reqObs.errorName = e && e.name; reqObs.errorMessage = e && e.message; log('request_rejected_unexpected', { name: reqObs.errorName, message: reqObs.errorMessage }); }
    );
  }

  // 等待短超时（期间轮询只读观察，不点击）
  await sleep(AUTH_TIMEOUT_MS);
  log('timeout_reached', {
    requestState: reqObs.state, settled: reqObs.settled,
    pollIterations: pollStats.iterations, pollFoundCount: pollStats.foundCount,
    clickAttempted: false, stopAllCalled: false,
  });

  // 超时后停止轮询并观察
  stopPoll = true;
  try { await withTimeout(pollPromise, 1500, 'pollLoopStop'); } catch (e) { log('poll_stop_timeout', { error: errStr(e) }); }
  const iterationsAtStop = pollStats.iterations;
  const handlesAfterStop = activeHandlesSummary();
  log('poll_stopped', { pollSettled: pollSettled, iterationsAtStop: iterationsAtStop, pendingDelayTimers: delayTimerCount, activeHandles: handlesAfterStop });

  // 静置 700ms，确认轮询不再增长、无新增定时器、Promise 仍 pending
  await sleep(700);
  const iterationsAfterWait = pollStats.iterations;
  let dialogResidual = null;
  try { dialogResidual = await withTimeout(readDialogState(), 1500, 'residualDialogCheck'); } catch (e) { dialogResidual = { error: errStr(e) }; }
  try { if (dialogResidual && typeof dialogResidual.then === 'function') dialogResidual = await dialogResidual; } catch (e) {}
  const pendingTimersBeforeFinish = delayTimerCount;
  const handlesBeforeFinish = activeHandlesSummary();
  log('post_timeout_observation', {
    iterationsAfterWait: iterationsAfterWait,
    iterationsStable: iterationsAfterWait === iterationsAtStop,
    requestState: reqObs.state,
    requestStillPending: reqObs.state === 'pending' && reqObs.settled === false,
    pendingDelayTimers: pendingTimersBeforeFinish,
    activeHandles: handlesBeforeFinish,
    residualDialogState: dialogResidual,
  });

  const residualVisible = !!(dialogResidual && dialogResidual.visible === true);
  R.timeoutObservation = {
    timeoutMs: AUTH_TIMEOUT_MS,
    pollStartedAtMs: pollStats.startedAtMs,
    pollIterationsAtTimeout: iterationsAtStop,
    pollIterationsAfterWait: iterationsAfterWait,
    pollStopped: pollSettled === true && iterationsAfterWait === iterationsAtStop,
    pollFoundDialogCount: pollStats.foundCount,
    pollErrors: pollStats.errors,
    requestStateAtTimeout: reqObs.state,
    requestStillPending: reqObs.state === 'pending' && reqObs.settled === false,
    requestSettledAtMs: reqObs.settledAtMs,
    pendingDelayTimersBeforeFinish: pendingTimersBeforeFinish,
    delayTimerCreatedTotal: delayTimerCreated,
    activeHandlesAfterStop: handlesAfterStop,
    activeHandlesBeforeFinish: handlesBeforeFinish,
    residualDialogStillVisible: residualVisible,
    residualDialogState: dialogResidual,
    clickAttempted: false,
    stopAllCalled: false,
    note: '本脚本故意不点击任何按钮，也不通过 engines.stopAll 清理；残留系统弹窗需人工关闭（见报告）',
  };
  R.summary = {
    requestIssued: reqObs.called && reqObs.returnedPromise,
    pollLoopStopped: R.timeoutObservation.pollStopped,
    requestPromiseStillPending: R.timeoutObservation.requestStillPending,
    pendingScriptTimersZero: pendingTimersBeforeFinish === 0,
    residualSystemDialogVisible: residualVisible,
    clickAttempted: false,
    stopAllCalled: false,
    scriptReachedEnd: true,
    note: '脚本自然结束情况与 MCP engines.run_file 返回状态由宿主机侧记录（见报告 §12）',
  };
  R.finishedAt = new Date().toISOString();
  R.durationMs = Date.now() - T0;
  log('script_finished', R.summary);
  // 不调用 process.exit，不调用 engines.stopAll；观察 Node/Bot.js 是否自然结束
})().catch(function (e) { log('fatal_main', { error: errStr(e) }); try { process.exitCode = 1; } catch (_) {} });