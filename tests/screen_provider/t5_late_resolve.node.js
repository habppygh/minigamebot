'use strict';

/**
 * Phase 2B.1 T5：调用方超时后，底层 MediaProjection 请求迟到 resolve。
 *
 * 方式（真实设备，不用模拟 Promise 代替）：
 *  - Provider 默认自动点击允许（autoClick=true），授权弹窗探测间隔 250ms；
 *  - requestPermission 的调用方超时设得很短（120ms），确保调用方在弹窗被点击前先超时；
 *  - 调用方超时后 Provider 保持 AUTH_PENDING 并继续观察，随后自动点击“立即开始”；
 *  - 底层 Promise 迟到 resolve -> Provider 必须识别迟到 capturer、实际调用 stop()、清理后恢复 IDLE；
 *  - 最后再次授权验证 Provider 未被卡死。
 */

const path = require('path');
const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t5_late_resolve');
const TEMP_PNG = path.join(kit.OUT_DIR, 't5-temp-frame.png');

async function expectReject(promise) {
  try { return { rejected: false, result: await promise, error: null }; }
  catch (e) { return { rejected: true, result: null, error: e }; }
}

(async function main() {
  rec.log('script_start', { note: 'T5 调用方超时后底层迟到 resolve；真实 MediaProjection 实测' });
  let provider = null;
  let summary = { pass: false };
  try {
    // eslint-disable-next-line global-require
    const acc = require('accessibility');
    // eslint-disable-next-line global-require
    const image = require('image');
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    const callerTimeoutMs = 120;
    rec.result.providerOptions = { autoClick: true, pollIntervalMs: 250, defaultTimeoutMs: 45000, callerTimeoutForT5: callerTimeoutMs, frameTimeoutMs: 5000 };
    rec.log('foreground', await kit.ensureBotjsForeground(rec));

    provider = createScreenProvider({ logger: rec.providerLogger(), autoClick: true });
    rec.captureStatus(provider, 'initial');

    const reqT0 = Date.now();
    const first = await expectReject(provider.requestPermission({ timeoutMs: callerTimeoutMs, autoClick: true }));
    const timeoutElapsedMs = Date.now() - reqT0;
    const timeoutErr = first.error;
    rec.result.firstCall = { rejected: first.rejected, result: first.result, error: kit.errorSummary(timeoutErr), elapsedMs: timeoutElapsedMs };
    rec.log('caller_timeout_returned', rec.result.firstCall);

    const statusRightAfterTimeout = rec.captureStatus(provider, 'rightAfterTimeout');
    const diagRightAfterTimeout = rec.captureDiagnostics(provider, 'rightAfterTimeout');
    rec.log('status_right_after_timeout', { status: statusRightAfterTimeout, diagnostics: diagRightAfterTimeout });

    // 等待迟到 resolve 被处理：观察状态变化、dialog click、lateResolve 计数
    const timeline = [];
    let clickedRecorded = false;
    let lateResolveRecorded = false;
    let settled = false;
    const waitT0 = Date.now();
    const deadline = waitT0 + 15000;
    while (Date.now() < deadline) {
      const s = provider.getStatus();
      const d = provider.getDiagnostics();
      if (!clickedRecorded && d.dialogClickAttemptCount >= 1) {
        clickedRecorded = true;
        timeline.push({ at: new Date().toISOString(), offsetMs: Date.now() - reqT0, event: 'dialog_click_observed', status: kit.safeClone(s), diag: { dialogClickAttemptCount: d.dialogClickAttemptCount, dialogClickSuccessCount: d.dialogClickSuccessCount } });
        rec.log('timeline_dialog_click_observed', timeline[timeline.length - 1]);
      }
      if (!lateResolveRecorded && d.lateResolveCount >= 1) {
        lateResolveRecorded = true;
        timeline.push({ at: new Date().toISOString(), offsetMs: Date.now() - reqT0, event: 'late_resolve_observed', status: kit.safeClone(s), diag: { lateResolveCount: d.lateResolveCount, lateCapturerStopAttemptCount: d.lateCapturerStopAttemptCount, lateCapturerStopSuccessCount: d.lateCapturerStopSuccessCount, lastLateResolve: d.lastLateResolve } });
        rec.log('timeline_late_resolve_observed', timeline[timeline.length - 1]);
      }
      if (s.state === STATES.IDLE || s.state === STATES.ERROR || s.state === STATES.DENIED) {
        if (d.lateResolveCount >= 1 || s.state === STATES.DENIED || s.state === STATES.ERROR) {
          settled = true;
          timeline.push({ at: new Date().toISOString(), offsetMs: Date.now() - reqT0, event: 'settled_' + s.state, status: kit.safeClone(s) });
          break;
        }
      }
      await kit.sleep(50);
    }
    rec.result.lateTimeline = timeline;
    rec.result.lateHandlingWaitMs = Date.now() - waitT0;
    const statusAfterLate = rec.captureStatus(provider, 'afterLateHandling');
    const diagAfterLate = rec.captureDiagnostics(provider, 'afterLateHandling');
    rec.log('after_late_handling', { settled: settled, status: statusAfterLate, diagnostics: diagAfterLate });

    let uiAfterLate = null;
    try { uiAfterLate = { pkg: await Promise.resolve(acc.currentPackage()), act: await Promise.resolve(acc.currentActivity()) }; } catch (e) { uiAfterLate = { error: kit.errorSummary(e) }; }
    rec.result.uiAfterLateImmediate = uiAfterLate;
    // 弹窗关闭/Activity 切换有短暂过渡；轮询等待真实系统授权 Activity 离开（最多 3 秒）
    try {
      await kit.waitUntil(async function () {
        try {
          const p = await Promise.resolve(acc.currentPackage());
          const a = await Promise.resolve(acc.currentActivity());
          return p === 'org.botjs.app' && !/MediaProjectionPermissionActivity/i.test(String(a || ''));
        } catch (_) { return false; }
      }, 3000, 150);
      uiAfterLate = { pkg: await Promise.resolve(acc.currentPackage()), act: await Promise.resolve(acc.currentActivity()) };
    } catch (e) { rec.log('ui_after_late_wait_error', kit.errorSummary(e)); }
    rec.result.uiAfterLate = uiAfterLate;
    rec.log('ui_after_late_final', uiAfterLate);
    let gfAfterLate = null;
    if (statusAfterLate.state === STATES.IDLE) {
      gfAfterLate = await expectReject(provider.getFrame({ timeoutMs: 1000 }));
      rec.result.getFrameAfterLate = { rejected: gfAfterLate.rejected, error: kit.errorSummary(gfAfterLate.error) };
    }

    // 可选恢复验证：迟到清理后重新授权应成功
    let reauth = null;
    let reauthFrame = null;
    let reauthStop = null;
    let finalStatus = null;
    let finalDiag = null;
    if (statusAfterLate.state === STATES.IDLE) {
      const req2T0 = Date.now();
      const req2 = await provider.requestPermission({ timeoutMs: 15000, autoClick: true });
      reauth = { ok: req2.ok, state: req2.state, sessionId: req2.sessionId, elapsedMs: Date.now() - req2T0 };
      rec.result.reauthorize = reauth;
      const img2 = await provider.getFrame({ timeoutMs: 5000 });
      reauthFrame = kit.validateImageToTemp(image, img2, TEMP_PNG);
      rec.result.reauthorizeFrame = reauthFrame;
      reauthStop = await provider.stop();
      rec.result.reauthorizeStop = reauthStop;
    }
    finalStatus = rec.captureStatus(provider, 'final');
    finalDiag = rec.captureDiagnostics(provider, 'final');
    rec.result.finalStatus = finalStatus;
    rec.result.finalDiagnostics = finalDiag;
    rec.log('final_state', { status: finalStatus, late: diagAfterLate, finalDiag: finalDiag });

    const conditions = {
      timeoutBeforeResolve: first.rejected === true && timeoutErr && timeoutErr.code === ERROR_CODES.PERMISSION_TIMEOUT,
      pendingRightAfterTimeout: statusRightAfterTimeout.state === STATES.AUTH_PENDING && statusRightAfterTimeout.requestPending === true && statusRightAfterTimeout.callerTimedOut === true && statusRightAfterTimeout.hasCapturer === false,
      lateResolveObserved: settled === true && diagAfterLate.lateResolveCount === 1 && diagAfterLate.permissionSuccessCount === 0,
      lateCapturerStopActuallySucceeded: diagAfterLate.lateCapturerStopAttemptCount === 1 && diagAfterLate.lateCapturerStopSuccessCount === 1 &&
        diagAfterLate.lastLateResolve && diagAfterLate.lastLateResolve.stopAttempted === true && diagAfterLate.lastLateResolve.stopSucceeded === true,
      finalIdleNoCapturer: statusAfterLate.state === STATES.IDLE && statusAfterLate.hasCapturer === false && statusAfterLate.isAuthorized === false &&
        statusAfterLate.requestPending === false && statusAfterLate.sessionId === null && diagAfterLate.activeCapturerSessionCount === 0,
      noLeftoverDialog: !!(uiAfterLate && uiAfterLate.pkg === 'org.botjs.app' && !/MediaProjectionPermissionActivity/i.test(String(uiAfterLate.act || ''))),
      getFrameAfterLateRejected: !!(gfAfterLate && gfAfterLate.rejected && gfAfterLate.error && gfAfterLate.error.code === ERROR_CODES.NOT_AUTHORIZED),
      reauthorizeAfterLateOk: !!(reauth && reauth.ok === true && reauth.state === STATES.ACTIVE && reauthFrame && reauthFrame.pass === true && reauthStop && reauthStop.ok === true),
      finalIdleAfterReauth: finalStatus.state === STATES.IDLE && finalStatus.hasCapturer === false && finalDiag.activeCapturerSessionCount === 0,
      diagOk: finalDiag.permissionRequestCount === 2 && finalDiag.permissionSuccessCount === 1 && finalDiag.permissionTimeoutCount === 1 && finalDiag.lateResolveCount === 1 && finalDiag.lateCapturerStopAttemptCount === 1 && finalDiag.lateCapturerStopSuccessCount === 1,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      callerTimeoutMs: callerTimeoutMs,
      lateResolveHandled: lateResolveRecorded === true && diagAfterLate.lateResolveCount === 1,
      lateCapturerStopAttempted: diagAfterLate.lateCapturerStopAttemptCount === 1,
      lateCapturerStopSucceeded: diagAfterLate.lateCapturerStopSuccessCount === 1,
      finalState: finalStatus.state,
      getFrameAfterLateCode: gfAfterLate && gfAfterLate.error ? gfAfterLate.error.code : null
    };
  } catch (e) {
    rec.noteError('t5_main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
    try { await kit.emergencyDismissAuthDialog(provider, rec, 5000); } catch (_) {}
  } finally {
    summary.tempPngDeleted = rec.cleanupTemp(TEMP_PNG);
    if (provider) {
      try {
        const st = provider.getStatus();
        if (st.state === STATES.ACTIVE || (st.state === STATES.ERROR && st.hasCapturer)) {
          const clean = await provider.stop();
          rec.log('finally_cleanup_stop', clean);
        }
      } catch (cleanErr) { rec.log('finally_cleanup_stop_error', kit.errorSummary(cleanErr)); }
      try { rec.captureStatus(provider, 'before_finish'); rec.captureDiagnostics(provider, 'before_finish'); } catch (_) {}
    }
    try {
      const handles = process._getActiveHandles().map(function (h) {
        return { type: h && h.constructor ? h.constructor.name : typeof h, idleTimeout: h && h._idleTimeout, repeat: h && h._repeat, destroyed: h && h.destroyed };
      });
      rec.log('active_handles_at_finish', handles);
    } catch (he) { rec.log('active_handles_error', String(he)); }
    rec.finish(summary);
  }
})();