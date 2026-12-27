'use strict';

/**
 * Phase 2B.1 T4：调用方超时后底层 Promise 仍 pending。
 *
 * 流程：
 *  1) Provider autoClick=false 发起授权并设置调用方超时（约 2500ms）；
 *  2) 等待真实授权弹窗出现并被 Provider 观测到（不点击任何按钮）；
 *  3) 调用方超时 -> 记录状态仍为 AUTH_PENDING / requestPending=true / 无 capturer；
 *  4) 第二次 requestPermission 必须被拒绝为 SCREEN_REQUEST_PENDING；
 *  5) 写 out/t4-ready.flag，等待宿主人工执行 `adb shell input keyevent 4` 关闭系统弹窗；
 *  6) 底层 Promise reject -> Provider 应进入 DENIED 且 lateRejectCount=1；
 *  7) stop() 清理 DENIED -> IDLE，再重新申请授权成功、读帧、stop。
 *
 * 宿主编排见 tests/screen_provider/README.md；不调用 engines.stopAll。
 */

const fs = require('fs');
const path = require('path');
const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t4_timeout_pending');
const FLAG_FILE = path.join(kit.OUT_DIR, 't4-ready.flag');
const TEMP_PNG = path.join(kit.OUT_DIR, 't4-temp-frame.png');

async function expectReject(promise) {
  try { return { rejected: false, result: await promise, error: null }; }
  catch (e) { return { rejected: true, result: null, error: e }; }
}

(async function main() {
  rec.log('script_start', { note: 'T4 调用方超时与底层 pending 分离；等待宿主人工 adb keyevent 4 关闭弹窗' });
  try { if (fs.existsSync(FLAG_FILE)) fs.unlinkSync(FLAG_FILE); } catch (_) {}
  let provider = null;
  let summary = { pass: false };
  try {
    // eslint-disable-next-line global-require
    const acc = require('accessibility');
    // eslint-disable-next-line global-require
    const image = require('image');
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.result.providerOptions = { autoClick: false, pollIntervalMs: 250, defaultTimeoutMs: 2500, frameTimeoutMs: 5000 };
    rec.log('foreground', await kit.ensureBotjsForeground(rec));

    provider = createScreenProvider({ logger: rec.providerLogger(), autoClick: false });
    rec.captureStatus(provider, 'initial');

    const callerTimeoutMs = 2500;
    const reqT0 = Date.now();
    const firstPromise = provider.requestPermission({ timeoutMs: callerTimeoutMs, autoClick: false });

    // 在调用方超时前等待真实授权弹窗被 Provider 观测到（不点击任何按钮）
    const dialogObserved = await kit.waitUntil(function () {
      return provider.getDiagnostics().dialogObservedCount >= 1;
    }, 2200, 80);
    let dialogState = null;
    try { dialogState = { pkg: await Promise.resolve(acc.currentPackage()), act: await Promise.resolve(acc.currentActivity()) }; } catch (e) { dialogState = { error: kit.errorSummary(e) }; }
    rec.result.dialogBeforeTimeout = {
      observedBeforeTimeout: dialogObserved,
      elapsedMs: Date.now() - reqT0,
      ui: dialogState,
      diagnostics: provider.getDiagnostics(),
      status: provider.getStatus()
    };
    rec.log('dialog_observed_before_timeout', { observed: dialogObserved, elapsedMs: Date.now() - reqT0, ui: dialogState });

    const first = await expectReject(firstPromise);
    const timeoutErr = first.error;
    rec.result.firstCall = {
      rejected: first.rejected,
      result: first.result,
      error: kit.errorSummary(timeoutErr),
      elapsedMs: Date.now() - reqT0
    };
    rec.log('caller_timeout_returned', rec.result.firstCall);

    const afterTimeoutStatus = rec.captureStatus(provider, 'afterCallerTimeout');
    const afterTimeoutDiag = rec.captureDiagnostics(provider, 'afterCallerTimeout');
    let uiAfterTimeout = null;
    try { uiAfterTimeout = { pkg: await Promise.resolve(acc.currentPackage()), act: await Promise.resolve(acc.currentActivity()) }; } catch (e) { uiAfterTimeout = { error: kit.errorSummary(e) }; }
    rec.result.uiAfterTimeout = uiAfterTimeout;
    const dialogStillVisibleAfterTimeout = !!(uiAfterTimeout && uiAfterTimeout.pkg === 'com.android.systemui' && /MediaProjectionPermissionActivity/i.test(String(uiAfterTimeout.act || '')));

    // 超时后第二次请求：必须 BUSY / REQUEST_PENDING，不产生新请求/新弹窗
    const second = await expectReject(provider.requestPermission({ timeoutMs: 1000, autoClick: false }));
    rec.result.secondRequestDuringPending = { rejected: second.rejected, error: kit.errorSummary(second.error) };
    rec.log('second_request_result', rec.result.secondRequestDuringPending);
    const diagAfterSecond = rec.captureDiagnostics(provider, 'afterSecondRequest');
    const statusAfterSecond = rec.captureStatus(provider, 'afterSecondRequest');

    const preConditions = {
      dialogObservedBeforeTimeout: dialogObserved === true && afterTimeoutDiag.dialogObservedCount >= 1,
      dialogStillVisibleAfterTimeout: dialogStillVisibleAfterTimeout,
      noClickAttempted: afterTimeoutDiag.dialogClickAttemptCount === 0 && afterTimeoutDiag.dialogClickSuccessCount === 0,
      timeoutErrorReturned: first.rejected === true && timeoutErr && timeoutErr.code === ERROR_CODES.PERMISSION_TIMEOUT && timeoutErr.details && timeoutErr.details.underlyingPending === true,
      stateStillAuthPending: afterTimeoutStatus.state === STATES.AUTH_PENDING && afterTimeoutStatus.requestPending === true && afterTimeoutStatus.callerTimedOut === true && afterTimeoutStatus.hasCapturer === false && afterTimeoutStatus.isAuthorized === false,
      noCapturerAfterTimeout: afterTimeoutDiag.activeCapturerSessionCount === 0 && afterTimeoutDiag.permissionTimeoutCount === 1,
      secondRejectedBusy: second.rejected === true && second.error && second.error.code === ERROR_CODES.REQUEST_PENDING && second.error.details && second.error.details.busy === true,
      stillSingleUnderlyingRequest: diagAfterSecond.permissionRequestCount === 1 && statusAfterSecond.state === STATES.AUTH_PENDING && statusAfterSecond.requestPending === true
    };

    // 写 flag 通知宿主：现在可以安全人工关闭系统授权弹窗
    rec.result.hostActionRequested = { flagFile: FLAG_FILE, requestedAt: new Date().toISOString(), action: 'adb shell input keyevent 4' };
    fs.writeFileSync(FLAG_FILE, JSON.stringify({
      test: 't4_timeout_pending', requestedAt: new Date().toISOString(), state: provider.getStatus().state, sessionId: provider.getStatus().sessionId
    }), 'utf8');
    rec.log('waiting_for_manual_close_flag_written', { flagFile: FLAG_FILE, state: provider.getStatus().state });

    const waitCloseT0 = Date.now();
    const deniedDetected = await kit.waitUntil(function () {
      return provider.getStatus().state === STATES.DENIED;
    }, 25000, 100);
    const waitCloseMs = Date.now() - waitCloseT0;
    rec.result.manualCloseWaitMs = waitCloseMs;
    rec.log('after_manual_close_state', { deniedDetected: deniedDetected, waitMs: waitCloseMs, status: provider.getStatus(), diagnostics: provider.getDiagnostics() });
    try { if (fs.existsSync(FLAG_FILE)) fs.unlinkSync(FLAG_FILE); } catch (_) {}

    const deniedStatus = rec.captureStatus(provider, 'afterManualClose');
    const deniedDiag = rec.captureDiagnostics(provider, 'afterManualClose');

    // DENIED -> stop() 完成清理 -> IDLE
    const stopFromDenied = await provider.stop();
    rec.result.stopFromDenied = stopFromDenied;
    const idleAfterDenied = rec.captureStatus(provider, 'afterDeniedStop');
    rec.log('stop_from_denied', { stop: stopFromDenied, state: idleAfterDenied.state });

    // 重新授权（autoClick=true）-> ACTIVE -> getFrame -> stop
    const req2T0 = Date.now();
    const req2 = await provider.requestPermission({ timeoutMs: 15000, autoClick: true });
    rec.result.reauthorizeResult = { ok: req2.ok, state: req2.state, sessionId: req2.sessionId, elapsedMs: Date.now() - req2T0 };
    const active2 = rec.captureStatus(provider, 'secondActive');
    const img2 = await provider.getFrame({ timeoutMs: 5000 });
    const validation2 = kit.validateImageToTemp(image, img2, TEMP_PNG);
    rec.result.secondFrame = validation2;
    const stop2 = await provider.stop();
    const idle2 = rec.captureStatus(provider, 'final');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    rec.log('reauthorize_done', { req2: rec.result.reauthorizeResult, frame: validation2, stop: stop2, finalState: idle2.state });

    const postConditions = {
      manualCloseObservedDenied: deniedDetected === true && deniedStatus.state === STATES.DENIED && deniedStatus.requestPending === false && deniedStatus.hasCapturer === false,
      underlyingRejectRecorded: deniedDiag.lateRejectCount === 1 && deniedDiag.permissionDeniedCount === 1 && deniedStatus.lastError &&
        deniedStatus.lastError.code === ERROR_CODES.PERMISSION_DENIED && deniedStatus.lastError.underlyingName === 'ScreenCaptureRequestError' &&
        deniedStatus.lastError.underlyingMessage === 'code = 0',
      noFabricatedCancelSuccess: deniedDiag.permissionSuccessCount === 0 && deniedDiag.activeCapturerSessionCount === 0,
      recoveredByStop: stopFromDenied.ok === true && stopFromDenied.cleanedState === STATES.DENIED && idleAfterDenied.state === STATES.IDLE,
      reauthorizeOk: req2.ok === true && active2.state === STATES.ACTIVE && active2.hasCapturer === true && active2.sessionId !== deniedStatus.sessionId,
      secondFrameOk: validation2.pass === true,
      secondStopOk: stop2.ok === true && idle2.state === STATES.IDLE && idle2.hasCapturer === false && finalDiag.activeCapturerSessionCount === 0,
      diagnosticsOk: finalDiag.permissionRequestCount === 2 && finalDiag.permissionTimeoutCount === 1 && finalDiag.permissionDeniedCount === 1 && finalDiag.lateRejectCount === 1 && finalDiag.permissionSuccessCount === 1 && finalDiag.duplicateRequestRejectCount === 1,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(preConditions).every(function (k) { return preConditions[k] === true; }) && Object.keys(postConditions).every(function (k) { return postConditions[k] === true; }),
      preConditions: preConditions,
      postConditions: postConditions,
      finalState: idle2.state,
      sessionIdBeforeClose: afterTimeoutStatus.sessionId,
      sessionIdAfterRecovery: req2.sessionId
    };
  } catch (e) {
    rec.noteError('t4_main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
    try { await kit.emergencyDismissAuthDialog(provider, rec, 5000); } catch (_) {}
  } finally {
    try { if (fs.existsSync(FLAG_FILE)) fs.unlinkSync(FLAG_FILE); } catch (_) {}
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
    summary.tempPngDeleted = rec.cleanupTemp(TEMP_PNG);
    rec.finish(summary);
  }
})();