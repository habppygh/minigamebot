'use strict';

/** Phase 2B.1 T2：真实显示授权窗口 -> 只点击取消 -> 底层 reject -> DENIED -> 恢复/再次授权成功 */

const path = require('path');
const { createScreenProvider, STATES, ERROR_CODES, ScreenProviderError } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t2_deny');
const TEMP_PNG = path.join(kit.OUT_DIR, 't2-temp-frame.png');

(async function main() {
  rec.log('script_start', { note: 'T2 用户拒绝授权（只点取消），验证错误保留、DENIED 状态、恢复及再次授权' });
  let provider = null;
  let summary = { pass: false };
  try {
    // eslint-disable-next-line global-require
    const acc = require('accessibility');
    // eslint-disable-next-line global-require
    const image = require('image');
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.result.providerOptions = { autoClick: false, pollIntervalMs: 250, defaultTimeoutMs: 15000, frameTimeoutMs: 5000 };
    rec.log('foreground', await kit.ensureBotjsForeground(rec));

    provider = createScreenProvider({ logger: rec.providerLogger(), autoClick: false });
    rec.captureStatus(provider, 'initial');

    // 并行：Provider 发起请求（不自动点击允许），测试侧严格识别弹窗并只点击“取消”
    const reqPromise = provider.requestPermission({ timeoutMs: 15000, autoClick: false });
    const denyDriverPromise = kit.denyByClickingCancel(acc, {
      timeoutMs: 9000, pollMs: 120,
      screenWidth: deviceInfo.screen && deviceInfo.screen.width,
      screenHeight: deviceInfo.screen && deviceInfo.screen.height
    });

    let reqError = null; let reqResult = null;
    try { reqResult = await reqPromise; } catch (e) { reqError = e; }
    const denyDriver = await denyDriverPromise;
    rec.result.denyDriver = denyDriver;
    rec.log('deny_driver_done', { clicked: denyDriver.clicked, timedOut: denyDriver.timedOut, dialogRejected: denyDriver.dialogRejected });
    const deniedStatus = rec.captureStatus(provider, 'afterDeny');
    const deniedDiag = rec.captureDiagnostics(provider, 'afterDeny');

    const errorInfo = kit.errorSummary(reqError);
    rec.result.rejectError = errorInfo;
    rec.result.requestResult = reqResult;

    const cancelOnly = denyDriver.clicked === true && denyDriver.target === 'button2/取消' && denyDriver.dialog && denyDriver.dialog.allow && denyDriver.dialog.allow.id === 'button1';
    const errorPreserved = !!(reqError instanceof ScreenProviderError && reqError.code === ERROR_CODES.PERMISSION_DENIED &&
      reqError.underlyingName === 'ScreenCaptureRequestError' && reqError.underlyingMessage === 'code = 0' &&
      reqError.cause && reqError.cause.name === 'ScreenCaptureRequestError' && reqError.cause.message === 'code = 0');
    const deniedOk = deniedStatus.state === STATES.DENIED && deniedStatus.isAuthorized === false && deniedStatus.hasCapturer === false &&
      deniedStatus.requestPending === false && deniedStatus.lastError && deniedStatus.lastError.code === ERROR_CODES.PERMISSION_DENIED &&
      deniedStatus.lastError.underlyingName === 'ScreenCaptureRequestError' && deniedDiag.permissionDeniedCount === 1 &&
      deniedDiag.dialogClickAttemptCount === 0 && deniedDiag.activeCapturerSessionCount === 0;

    // DENIED -> stop() 完成清理 -> IDLE
    const stopFromDenied = await provider.stop();
    rec.result.stopFromDenied = stopFromDenied;
    const idleStatus = rec.captureStatus(provider, 'afterDeniedStop');
    const recoveredByStop = stopFromDenied.ok === true && stopFromDenied.alreadyStopped === true && stopFromDenied.cleanedState === STATES.DENIED && idleStatus.state === STATES.IDLE;

    // 再次申请授权（这次启用自动点击允许）→ ACTIVE → getFrame → stop
    const tReq2 = Date.now();
    const req2 = await provider.requestPermission({ timeoutMs: 15000, autoClick: true });
    rec.result.secondRequest = { ok: req2.ok, state: req2.state, sessionId: req2.sessionId, elapsedMs: Date.now() - tReq2 };
    rec.log('second_request_resolved', rec.result.secondRequest);
    const active2 = rec.captureStatus(provider, 'secondActive');
    const img2 = await provider.getFrame({ timeoutMs: 5000 });
    const validation2 = kit.validateImageToTemp(image, img2, TEMP_PNG);
    rec.result.secondFrame = validation2;
    const stop2 = await provider.stop();
    const idle2 = rec.captureStatus(provider, 'secondAfterStop');
    rec.captureDiagnostics(provider, 'final');
    rec.log('second_frame_and_stop', { frame: validation2, stop: stop2, idleState: idle2.state });

    const conditions = {
      cancelOnly: cancelOnly,
      noAllowClickByProvider: deniedDiag.dialogClickAttemptCount === 0,
      deniedResult: reqError !== null && reqResult === null,
      errorPreserved: errorPreserved,
      deniedStatusOk: deniedOk,
      recoveredByStop: recoveredByStop,
      secondAuthOk: req2.ok === true && active2.state === STATES.ACTIVE && active2.hasCapturer === true,
      secondFrameOk: validation2.pass === true,
      secondStopOk: stop2.ok === true && idle2.state === STATES.IDLE && idle2.hasCapturer === false,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      denyDriverClicked: denyDriver.clicked,
      rejectError: errorInfo,
      finalState: idle2.state
    };
  } catch (e) {
    rec.noteError('t2_main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
    try { await kit.emergencyDismissAuthDialog(provider, rec, 5000); } catch (_) {}
  } finally {
    summary.tempPngDeleted = rec.cleanupTemp(TEMP_PNG);
    if (provider) {
      try { rec.captureStatus(provider, 'before_finish'); rec.captureDiagnostics(provider, 'before_finish'); } catch (_) {}
    }
    rec.finish(summary);
  }
})();