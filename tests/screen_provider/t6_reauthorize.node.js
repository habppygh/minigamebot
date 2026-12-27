'use strict';

/** Phase 2B.1 T6：stop 后重新授权，新 capturer 可读图，旧会话不再被使用 */

const path = require('path');
const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t6_reauthorize');
const TEMP_PNG = path.join(kit.OUT_DIR, 't6-temp-frame.png');

(async function main() {
  rec.log('script_start', { note: 'T6 stop 后重新授权，新旧会话隔离' });
  let provider = null;
  let summary = { pass: false };
  try {
    // eslint-disable-next-line global-require
    const image = require('image');
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.captureStatus(provider, 'initial');

    // 会话 1
    const req1 = await provider.requestPermission({ timeoutMs: 15000 });
    const active1 = rec.captureStatus(provider, 'session1Active');
    const img1 = await provider.getFrame({ timeoutMs: 5000 });
    const val1 = kit.validateImageToTemp(image, img1, TEMP_PNG);
    const stop1 = await provider.stop();
    const idle1 = rec.captureStatus(provider, 'afterSession1Stop');
    rec.log('session1_done', { req1: req1, frame1: val1, stop1: stop1, idle1: idle1 });

    // 旧会话停止后 getFrame 必须拒绝，不能继续读旧 capturer
    let afterStopErr1 = null;
    try { await provider.getFrame({ timeoutMs: 500 }); } catch (e) { afterStopErr1 = e; }
    rec.log('getFrame_after_session1_stop', { rejected: afterStopErr1 !== null, error: kit.errorSummary(afterStopErr1) });

    // 会话 2
    const tReq2 = Date.now();
    const req2 = await provider.requestPermission({ timeoutMs: 15000 });
    const active2 = rec.captureStatus(provider, 'session2Active');
    const img2 = await provider.getFrame({ timeoutMs: 5000 });
    const val2 = kit.validateImageToTemp(image, img2, TEMP_PNG);
    const stop2 = await provider.stop();
    const idle2 = rec.captureStatus(provider, 'afterSession2Stop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    rec.log('session2_done', { req2: req2, frame2: val2, stop2: stop2, idle2: idle2 });

    const conditions = {
      session1Active: req1.ok === true && active1.state === STATES.ACTIVE && active1.hasCapturer === true && active1.sessionId === req1.sessionId,
      session1FrameValid: val1.pass === true,
      session1Stopped: stop1.ok === true && stop1.alreadyStopped === false && idle1.state === STATES.IDLE && idle1.hasCapturer === false && idle1.sessionId === null,
      oldSessionRejectedAfterStop: afterStopErr1 !== null && afterStopErr1.code === ERROR_CODES.NOT_AUTHORIZED,
      session2ActiveWithNewId: req2.ok === true && active2.state === STATES.ACTIVE && active2.hasCapturer === true && typeof req2.sessionId === 'string' && req2.sessionId !== req1.sessionId,
      session2FrameValid: val2.pass === true,
      session2Stopped: stop2.ok === true && stop2.alreadyStopped === false && stop2.stoppedSessionId === req2.sessionId && idle2.state === STATES.IDLE && idle2.hasCapturer === false && idle2.sessionId === null,
      diagOk: finalDiag.permissionRequestCount === 2 && finalDiag.permissionSuccessCount === 2 && finalDiag.stopSuccessCount === 2 && finalDiag.activeCapturerSessionCount === 0 && finalDiag.captureRequestCount === 3 && finalDiag.captureFailureCount === 1 && finalDiag.captureSuccessCount === 2,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      session1Id: req1.sessionId,
      session2Id: req2.sessionId,
      sessionIdsDifferent: req1.sessionId !== req2.sessionId,
      secondRequestElapsedMs: Date.now() - tReq2,
      finalState: idle2.state
    };
  } catch (e) {
    rec.noteError('t6_main', e);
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