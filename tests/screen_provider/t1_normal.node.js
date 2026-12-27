'use strict';

/** Phase 2B.1 T1：正常授权 -> ACTIVE -> getFrame -> 检查尺寸/PNG 复读 -> stop -> IDLE */

const path = require('path');
const fs = require('fs');
const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t1_normal');
const TEMP_PNG = path.join(kit.OUT_DIR, 't1-temp-frame.png');

(async function main() {
  rec.log('script_start', { note: 'T1 正常授权、单帧有效性、stop 生命周期' });
  let provider = null;
  let summary = { pass: false };
  try {
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.result.providerOptions = { autoClick: true, pollIntervalMs: 250, defaultTimeoutMs: 45000, frameTimeoutMs: 5000 };
    rec.log('device_info', { screen: deviceInfo.screen && { width: deviceInfo.screen.width, height: deviceInfo.screen.height }, device: deviceInfo.device && { model: deviceInfo.device.model, androidRelease: deviceInfo.device.androidRelease, sdkInt: deviceInfo.device.sdkInt } });
    rec.log('foreground', await kit.ensureBotjsForeground(rec));

    // eslint-disable-next-line global-require
    const image = require('image');
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.captureStatus(provider, 'initial');

    const tReq = Date.now();
    const reqRes = await provider.requestPermission({ timeoutMs: 15000 });
    rec.result.requestResult = { ok: reqRes.ok, state: reqRes.state, sessionId: reqRes.sessionId, callerTimedOut: reqRes.callerTimedOut, elapsedMs: Date.now() - tReq };
    rec.log('requestPermission_resolved', rec.result.requestResult);
    const activeStatus = rec.captureStatus(provider, 'active');
    rec.captureDiagnostics(provider, 'active');

    const frameT0 = Date.now();
    const img = await provider.getFrame({ timeoutMs: 5000 });
    const frameMs = Date.now() - frameT0;
    rec.log('getFrame_returned', { ms: frameMs, typeofImage: typeof img, width: img && img.width, height: img && img.height });
    const validation = kit.validateImageToTemp(image, img, TEMP_PNG);
    rec.result.frame = Object.assign({ getFrameMs: frameMs }, validation);
    rec.log('frame_validation', rec.result.frame);
    const afterFrameStatus = rec.captureStatus(provider, 'afterFrame');

    const tStop = Date.now();
    const stopRes = await provider.stop();
    rec.result.stopResult = Object.assign({ elapsedMs: Date.now() - tStop }, stopRes);
    rec.log('stop_resolved', rec.result.stopResult);
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');

    const expectedW = deviceInfo.screen && deviceInfo.screen.width;
    const expectedH = deviceInfo.screen && deviceInfo.screen.height;
    const conditions = {
      requestOk: reqRes.ok === true && reqRes.state === STATES.ACTIVE && typeof reqRes.sessionId === 'string',
      activeStatusOk: activeStatus.state === STATES.ACTIVE && activeStatus.isAuthorized === true && activeStatus.hasCapturer === true && activeStatus.requestPending === false,
      frameValid: validation.pass === true && validation.width === expectedW && validation.height === expectedH && validation.rereadOk === true,
      stopOk: stopRes.ok === true && stopRes.alreadyStopped === false && stopRes.stoppedSessionId === reqRes.sessionId && stopRes.state === STATES.IDLE,
      idleStatusOk: idleStatus.state === STATES.IDLE && idleStatus.isAuthorized === false && idleStatus.hasCapturer === false && idleStatus.requestPending === false && idleStatus.sessionId === null,
      noErrors: rec.result.errors.length === 0,
      diagOk: finalDiag.permissionRequestCount === 1 && finalDiag.permissionSuccessCount === 1 && finalDiag.activeCapturerSessionCount === 0 && finalDiag.stopSuccessCount === 1 && finalDiag.captureSuccessCount === 1
    };
    summary = Object.assign({ pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }), conditions: conditions, expectedScreen: { width: expectedW, height: expectedH } }, { finalState: idleStatus.state, sessionId: reqRes.sessionId, frameMs: frameMs });
  } catch (e) {
    rec.noteError('t1_main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
    try { await kit.emergencyDismissAuthDialog(provider, rec, 5000); } catch (_) {}
  } finally {
    const deleted = rec.cleanupTemp(TEMP_PNG);
    if (provider) {
      try { rec.captureStatus(provider, 'finally'); rec.captureDiagnostics(provider, 'finally'); } catch (_) {}
    }
    summary.tempPngDeleted = deleted;
    try { rec.captureStatus(provider, 'before_finish'); } catch (_) {}
    rec.finish(summary);
  }
})();