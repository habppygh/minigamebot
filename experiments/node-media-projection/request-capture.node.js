/**
 * MiniGameBot Phase 2A - 单次可控 MediaProjection 自动授权实验
 *
 * 目的：在 Bot.js 1.0.4 的 Node.js 第二代引擎中，只发起【一次】
 * media_projection.requestScreenCapture()，同时用无障碍异步轮询识别系统授权窗口、
 * 自动点击“立即开始”，授权成功后获取 ScreenCapturer、读取 5 帧、保存 PNG 并复读校验。
 *
 * 安全约束：
 *  - 不修改正式 main.node.js / core / platform；
 *  - 不引入 Rhino；不使用 third-party npm；
 *  - 不循环重试 requestScreenCapture（这是 Phase 0 曾触发 V8 FatalError 的调用）；
 *  - 每一步同步写入 results/request-capture.progress.log，若进程崩溃可定位最后一步；
 *  - 仅点击经过多重约束确认的系统 MediaProjection 授权按钮；不点游戏、不点支付。
 *
 * 输出：
 *  - results/request-capture.result.json
 *  - results/request-capture.progress.log
 *  - results/capture-1.png ... capture-5.png（本地验证用，不上传仓库）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const RESULTS_DIR = path.join(__dirname, 'results');
const PROGRESS_FILE = path.join(RESULTS_DIR, 'request-capture.progress.log');
const OUT_FILE = path.join(RESULTS_DIR, 'request-capture.result.json');
const T0 = Date.now();

try { fs.mkdirSync(RESULTS_DIR, { recursive: true }); } catch (e) {}

const R = {
  test: 'phase2a_request_capture',
  time: new Date().toISOString(),
  note: '单次可控实验：仅调用 1 次 requestScreenCapture；授权弹窗需通过多重约束后才点击；不循环重试',
  cwd: process.cwd(),
  dirname: __dirname,
  steps: [],
  errors: [],
  captures: [],
  authDialog: null,
  click: { attempted: false, result: null },
};

function flushResult() {
  try { fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8'); } catch (e) {}
}

function log(step, data) {
  const rec = { t: new Date().toISOString(), ms: Date.now() - T0, step: step };
  if (data !== undefined) rec.data = data;
  R.steps.push(rec);
  flushResult();
  try { fs.appendFileSync(PROGRESS_FILE, JSON.stringify(rec) + '\n'); } catch (e) {}
  try { console.log('[2a] ' + step + (data !== undefined ? ' ' + JSON.stringify(data) : '')); } catch (e) {}
}

function errStr(e) {
  try { return String((e && (e.stack || e.message)) || e); } catch (_) { return 'unprintable error'; }
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

function withTimeout(promise, ms, label) {
  let timer = null;
  const timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () { reject(new Error(label + ' timeout after ' + ms + 'ms')); }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).then(
    function (v) { clearTimeout(timer); return v; },
    function (e) { clearTimeout(timer); throw e; }
  );
}

function sha256File(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch (e) { return 'ERR:' + errStr(e); }
}

function snapshotNode(o) {
  if (!o) return null;
  const out = {};
  const scalar = ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled'];
  for (let i = 0; i < scalar.length; i++) {
    const k = scalar[i];
    try { out[k] = o[k]; } catch (e) { out[k] = 'ERR:' + errStr(e); }
  }
  try {
    const b = o.boundsInScreen;
    out.bounds = [b.left, b.top, b.right, b.bottom];
    out.center = [b.centerX, b.centerY];
  } catch (e) { out.boundsError = errStr(e); }
  return out;
}

(async function main() {
  try { fs.writeFileSync(PROGRESS_FILE, ''); } catch (e) {}
  flushResult();
  log('script_start', { pid: process.pid, node: process.version, cwd: process.cwd(), dirname: __dirname });

  // ---------- 0. 依赖与基础环境 ----------
  let mp, acc, image, deviceMod, shell, dev, dm, screenW, screenH;
  try {
    mp = require('media_projection');
    acc = require('accessibility');
    image = require('image');
    deviceMod = require('device');
    dev = deviceMod.device;
    dm = dev.displayMetrics || {};
    screenW = Number(dm.widthPixels || dev.screenWidth);
    screenH = Number(dm.heightPixels || dev.screenHeight);
    shell = require('shell');
    log('modules_loaded', {
      mediaProjectionKeys: Object.keys(mp),
      accessibilityEnabled: acc.enabled,
      imageHasReadImageSync: typeof image.readImageSync === 'function',
      device: { screenWidth: screenW, screenHeight: screenH, densityDpi: dm.densityDpi, density: dm.density },
    });
  } catch (e) {
    log('module_load_failed', { error: errStr(e) });
    R.errors.push('module_load_failed: ' + errStr(e));
    return;
  }
  let baselinePkg = '';
  let baselineAct = '';
  try { baselinePkg = acc.currentPackage(); } catch (e) {}
  try { baselineAct = acc.currentActivity(); } catch (e) {}
  log('baseline_ui', { enabled: acc.enabled, currentPackage: baselinePkg, currentActivity: baselineAct });

  // ---------- 1. 授权弹窗识别（多重约束） ----------
  // 注意（实测发现）：Bot.js 1.0.4 Node 侧 UiObject.id 返回的是短 id（如 "dialog_title"、"button1"），
  // 不是 uiautomator XML 里的完整 resource-id（"com.android.systemui:id/dialog_title"）。
  // 因此这里先按文本定位，再用 packageName + 短 id + className 等多重字段校验。
  const TITLE_SHORT_ID = 'dialog_title';
  const TITLE_TEXT_RE = /要开始使用.*(录制|投射)内容吗|start recording or casting|开始录制或投射/i;
  const OK_BUTTON_SHORT_ID = 'button1';
  const CANCEL_BUTTON_SHORT_ID = 'button2';
  const OK_TEXT_RE = /^(立即开始|开始录制|开始|Start now)$/i;
  const CANCEL_TEXT_RE = /^(取消|Cancel)$/i;
  const SYSTEM_UI_PKG = 'com.android.systemui';
  const AUTH_ACTIVITY_RE = /MediaProjectionPermissionActivity/i;

  async function findAuthDialog() {
    let pkg = '';
    let act = '';
    try { pkg = acc.currentPackage(); } catch (e) {}
    try { act = acc.currentActivity(); } catch (e) {}

    // 约束 1：当前前台必须正在显示系统 MediaProjection 授权 Activity
    const activityOk = pkg === SYSTEM_UI_PKG && AUTH_ACTIVITY_RE.test(String(act || ''));
    if (!activityOk) return { found: false, pkg: pkg, act: act };

    // 约束 2：标题节点文本必须是授权问句
    let title = null;
    try {
      title = await acc.select({ text: TITLE_TEXT_RE }).firstOrNull();
    } catch (e) {
      return { error: 'title_select: ' + errStr(e), pkg: pkg, act: act };
    }
    if (!title) return { found: false, pkg: pkg, act: act };

    const titleSnap = snapshotNode(title);
    // 约束 3：标题节点必须来自 systemui、短 id=dialog_title、TextView
    const titleOk = titleSnap.packageName === SYSTEM_UI_PKG &&
      titleSnap.id === TITLE_SHORT_ID &&
      titleSnap.className === 'android.widget.TextView';
    if (!titleOk) {
      return { found: false, pkg: pkg, act: act, rejected: 'title_identity_mismatch', title: titleSnap };
    }

    // 约束 4：确认按钮必须文本匹配且 clickable
    let button = null;
    try {
      button = await acc.select({ text: OK_TEXT_RE, clickable: true }).firstOrNull();
    } catch (e) {
      return { found: true, title: titleSnap, pkg: pkg, act: act, buttonError: errStr(e) };
    }
    if (!button) return { found: true, title: titleSnap, pkg: pkg, act: act, rejected: 'button_not_found' };

    const buttonSnap = snapshotNode(button);

    let cancel = null;
    try { cancel = await acc.select({ text: CANCEL_TEXT_RE }).firstOrNull(); } catch (e) {}
    const cancelSnap = snapshotNode(cancel);

    // 约束 5：按钮包名 / 短 id / 类名 / 可点击状态
    const textOk = OK_TEXT_RE.test(String(buttonSnap.text || '').trim());
    const classOk = buttonSnap.className === 'android.widget.Button';
    const pkgOk = buttonSnap.packageName === SYSTEM_UI_PKG;
    const shortIdOk = buttonSnap.id === OK_BUTTON_SHORT_ID;
    const clickableOk = buttonSnap.clickable === true && buttonSnap.enabled !== false;

    // 约束 6：按钮 bounds 必须在当前屏幕范围内且非空
    let boundsOk = false;
    if (buttonSnap.bounds && buttonSnap.bounds.length === 4) {
      const b = buttonSnap.bounds;
      boundsOk = b[0] >= 0 && b[1] >= 0 && b[2] <= screenW && b[3] <= screenH && b[2] > b[0] && b[3] > b[1];
    }

    // 约束 7：取消按钮必须是 systemui、短 id=button2、文本=取消、与确认按钮同一水平行
    const cancelOk = cancelSnap ? (
      cancelSnap.packageName === SYSTEM_UI_PKG &&
      cancelSnap.id === CANCEL_BUTTON_SHORT_ID &&
      CANCEL_TEXT_RE.test(String(cancelSnap.text || '').trim()) &&
      cancelSnap.bounds && buttonSnap.bounds && cancelSnap.bounds[1] === buttonSnap.bounds[1]
    ) : false;

    const reasons = {
      activityOk: activityOk,
      titleTextOk: true,
      titleIdentityOk: titleOk,
      textOk: textOk,
      classOk: classOk,
      pkgOk: pkgOk,
      shortIdOk: shortIdOk,
      clickableOk: clickableOk,
      boundsOk: boundsOk,
      cancelOk: cancelOk,
    };
    const ok = activityOk && titleOk && textOk && classOk && pkgOk && shortIdOk && clickableOk && boundsOk && cancelOk;

    return {
      found: true,
      ok: ok,
      reasons: reasons,
      title: titleSnap,
      button: buttonSnap,
      cancel: cancelSnap,
      pkg: pkg,
      act: act,
      buttonObj: button,
    };
  }

  // ---------- 2. 无障碍异步轮询（在发起授权前启动） ----------
  let stopPoll = false;
  let dialogHandled = false;
  const pollStats = { iterations: 0, foundCount: 0, errors: 0 };
  let pollPromise = null;

  async function pollLoop() {
    while (!stopPoll) {
      pollStats.iterations++;
      try {
        const res = await findAuthDialog();
        if (res.error) {
          pollStats.errors++;
          if (pollStats.errors <= 5) log('dialog_probe_error', { error: res.error });
        } else if (res.found) {
          pollStats.foundCount++;
          if (!dialogHandled) {
            dialogHandled = true;
            R.authDialog = {
              ok: res.ok,
              reasons: res.reasons,
              pkg: res.pkg,
              act: res.act,
              title: res.title,
              button: res.button,
              cancel: res.cancel,
            };
            log('dialog_detected', R.authDialog);
            if (res.ok && res.buttonObj && typeof res.buttonObj.click === 'function') {
              R.click.attempted = true;
              log('before_click');
              try {
                const ret = await withTimeout(Promise.resolve(res.buttonObj.click()), 5000, 'button.click');
                R.click.result = ret;
                log('after_click', { ret: ret });
              } catch (e) {
                R.click.result = 'ERR:' + errStr(e);
                log('click_error', { error: errStr(e) });
              }
            } else {
              R.click.result = 'SKIPPED_CONSTRAINT_NOT_MET';
              log('click_skipped', { ok: res.ok, hasButtonObj: !!res.buttonObj, reasons: res.reasons });
            }
          }
        }
      } catch (e) {
        pollStats.errors++;
        if (pollStats.errors <= 5) log('poll_exception', { error: errStr(e) });
      }
      await sleep(300);
    }
  }

  pollPromise = pollLoop();

  // ---------- 3. 单次调用 requestScreenCapture ----------
  let capturer = null;
  let authError = null;
  let requestCalled = false;
  let requestReturnedPromise = false;

  // 安全网：把异常的 JS 错误写入进度文件（V8 FatalError 无法被捕获，只能依赖逐行 progress log）
  process.on('uncaughtException', function (e) { log('uncaughtException', { error: errStr(e) }); });
  process.on('unhandledRejection', function (e) { log('unhandledRejection', { error: errStr(e) }); });

  log('before_requestScreenCapture_call', { options: { orientation: mp.Orientation && mp.Orientation.AUTO } });
  let ret = null;
  try {
    requestCalled = true;
    ret = mp.requestScreenCapture({ orientation: mp.Orientation && mp.Orientation.AUTO });
    requestReturnedPromise = !!(ret && typeof ret.then === 'function');
    log('after_requestScreenCapture_call', { returnedPromise: requestReturnedPromise });
  } catch (e) {
    authError = e;
    log('requestScreenCapture_threw', { error: errStr(e) });
  }

  if (requestReturnedPromise) {
    const observed = ret.then(
      function (c) {
        log('requestScreenCapture_resolved', {
          capturerCtor: c && c.constructor && c.constructor.name,
          hasLatestImageOrNull: !!(c && typeof c.latestImageOrNull === 'function'),
          hasNextImage: !!(c && typeof c.nextImage === 'function'),
          hasStop: !!(c && typeof c.stop === 'function'),
        });
        return c;
      },
      function (e) {
        authError = e;
        log('requestScreenCapture_rejected', {
          name: e && e.name,
          message: e && e.message,
          stack: e && e.stack,
        });
        throw e;
      }
    );

    try {
      capturer = await withTimeout(observed, 45000, 'requestScreenCapture');
      log('auth_success', { durationMs: Date.now() - T0 });
    } catch (e) {
      authError = e;
      log('auth_failed', { error: errStr(e) });
    }
  }

  // ---------- 4. 捕获 5 帧（同一授权会话复用，不重新授权） ----------
  const captureRecords = [];
  let captureError = null;
  try {
    if (capturer) {
      log('awaiting_first_image');
      await withTimeout(Promise.resolve(capturer.awaitForImageAvailable()), 15000, 'awaitForImageAvailable');
      log('first_image_available');

      for (let i = 1; i <= 5; i++) {
        let img = null;
        let trigger = 'none (authorized first frame)';
        if (i > 1) {
          // 触发一次无害的屏幕变化：媒体音量键（25=音量减 / 24=音量加，先 2 次减再 2 次加，音量净值不变）
          const key = i <= 3 ? 25 : 24;
          trigger = 'input keyevent ' + key;
          try {
            const sr = await shell.exec('input keyevent ' + key, { root: true });
            log('screen_change_triggered', { captureIndex: i, key: key, code: sr && sr.code });
          } catch (e) {
            log('screen_change_trigger_error', { captureIndex: i, key: key, error: errStr(e) });
          }
          await sleep(500);
        }

        if (i === 1) {
          img = capturer.latestImageOrNull();
        } else {
          try {
            img = await withTimeout(capturer.nextImage(), 8000, 'nextImage#' + i);
          } catch (e) {
            // 事件可能已把 _imageOutdated 置 true，nextImage 超时后再兜底读取一次最新帧
            log('nextImage_timeout', { captureIndex: i, error: errStr(e) });
            img = capturer.latestImageOrNull();
          }
        }
        if (!img) {
          captureError = 'capture#' + i + ': image is null';
          log('capture_failed', { captureIndex: i, error: captureError });
          break;
        }

        const file = path.join(RESULTS_DIR, 'capture-' + i + '.png');
        try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (e) {}
        const w = img.width;
        const h = img.height;
        image.writeImageSync(img, file, 100);
        const st = fs.statSync(file);
        const sha = sha256File(file);

        // 立即用 Bot.js image 模块重新读取校验（同一引擎内二次校验）
        let reread = { ok: false };
        try {
          const img2 = image.readImageSync(file);
          reread = { ok: true, width: img2.width, height: img2.height, ctor: img2.constructor && img2.constructor.name };
          try { if (typeof img2.recycle === 'function') img2.recycle(); } catch (e) {}
        } catch (e) {
          reread = { ok: false, error: errStr(e) };
        }

        const rec = {
          index: i,
          trigger: trigger,
          file: 'results/capture-' + i + '.png',
          srcWidth: w,
          srcHeight: h,
          bytes: st.size,
          sha256: sha,
          reread: reread,
          pass: !!(w > 0 && h > 0 && st.size > 1000 && reread.ok && reread.width === w && reread.height === h),
        };
        captureRecords.push(rec);
        R.captures = captureRecords;
        log('capture_saved', rec);
        await sleep(250);
      }
    }
  } catch (e) {
    captureError = errStr(e);
    log('capture_exception', { error: captureError });
  }

  // ---------- 5. 收尾 ----------
  stopPoll = true;
  try { await withTimeout(pollPromise, 3000, 'pollLoop'); } catch (e) { log('poll_stop_timeout', { error: errStr(e) }); }

  if (capturer && typeof capturer.stop === 'function') {
    try { capturer.stop(); log('capturer_stopped'); } catch (e) { log('capturer_stop_error', { error: errStr(e) }); }
  }

  // ---------- 6. 汇总与失败分类（严格区分 A-G，不混成“截图失败”） ----------
  const hasCapturer = !!capturer;
  const capturesSucceeded = captureRecords.filter(function (c) { return c.pass; }).length;
  const capsOk = captureRecords.length === 5 && capturesSucceeded === 5;
  const dialogDetected = pollStats.foundCount > 0;
  const clickFailed = R.click.attempted && (
    R.click.result === 'SKIPPED_CONSTRAINT_NOT_MET' ||
    R.click.result === false ||
    /^ERR:/.test(String(R.click.result))
  );
  const distinctHashes = [];
  captureRecords.forEach(function (c) { if (distinctHashes.indexOf(c.sha256) < 0) distinctHashes.push(c.sha256); });

  let failureCategory = null;
  if (capsOk) {
    failureCategory = null;
  } else if (!requestCalled || !requestReturnedPromise) {
    failureCategory = 'A_node_cannot_initiate_request';
  } else if (!dialogDetected) {
    failureCategory = 'B_request_initiated_but_dialog_not_detected';
  } else if (!R.click.attempted || clickFailed) {
    failureCategory = 'C_dialog_detected_but_click_failed';
  } else if (!hasCapturer && !authError) {
    failureCategory = 'E_capturer_object_missing_after_authorization';
  } else if (!hasCapturer && authError) {
    failureCategory = 'D_clicked_but_request_did_not_return';
  } else if (capturesSucceeded === 0) {
    failureCategory = 'F_capturer_obtained_but_image_read_or_save_failed';
  } else {
    failureCategory = 'G_single_success_but_continuous_capture_unstable';
  }

  R.summary = {
    requestCalled: requestCalled,
    requestReturnedPromise: requestReturnedPromise,
    authSuccess: !authError && hasCapturer,
    dialogPoll: pollStats,
    clickAttempted: R.click.attempted,
    clickResult: R.click.result,
    capturerObtained: hasCapturer,
    capturesRequested: 5,
    capturesSucceeded: captureRecords.filter(function (c) { return c.pass; }).length,
    distinctFrameHashes: distinctHashes.length,
    allCapturesPass: capsOk,
    authorizationSessionsUsed: requestCalled ? 1 : 0,
    reauthorizationCount: 0,
    failureCategory: failureCategory,
    authError: authError ? errStr(authError) : null,
    captureError: captureError,
  };
  R.finishedAt = new Date().toISOString();
  R.durationMs = Date.now() - T0;
  log('script_finished', R.summary);

  // 若其它句柄导致事件循环不退出，4s 后自行退出（已 unref，不影响自然退出）
  try {
    const t = setTimeout(function () {
      try { console.log('[2a] force_exit_after_finish'); } catch (e) {}
      try { process.exit(0); } catch (e) {}
    }, 4000);
    if (t && typeof t.unref === 'function') t.unref();
  } catch (e) {}
})().catch(function (e) {
  log('fatal_main', { error: errStr(e) });
  try { process.exitCode = 1; } catch (_) {}
});