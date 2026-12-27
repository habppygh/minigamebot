'use strict';

/** Phase 2B.1 T7：错误路径与清理（未授权 getFrame、停止后 getFrame、重复 stop） */

const path = require('path');
const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t7_error_paths');
const TEMP_PNG = path.join(kit.OUT_DIR, 't7-temp-frame.png');

async function expectReject(promise) {
  try { return { rejected: false, result: await promise, error: null }; }
  catch (e) { return { rejected: true, result: null, error: e }; }
}

(async function main() {
  rec.log('script_start', { note: 'T7 未授权/停止后 getFrame 错误、重复 stop 安全与状态一致性' });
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

    // 1) 未授权 getFrame
    const gfIdle = await expectReject(provider.getFrame({ timeoutMs: 1000 }));
    const errIdle = kit.errorSummary(gfIdle.error);
    rec.log('getFrame_idle_result', { rejected: gfIdle.rejected, error: errIdle });
    const stateAfterIdleGet = rec.captureStatus(provider, 'afterIdleGetFrame');

    // 2) IDLE 重复 stop
    const stopIdle1 = await provider.stop();
    const stopIdle2 = await provider.stop();
    rec.log('repeat_stop_idle', { first: stopIdle1, second: stopIdle2 });
    const stateAfterIdleStop = rec.captureStatus(provider, 'afterIdleStops');

    // 3) 正常授权 -> getFrame -> stop
    const req = await provider.requestPermission({ timeoutMs: 15000 });
    const activeStatus = rec.captureStatus(provider, 'active');
    const img = await provider.getFrame({ timeoutMs: 5000 });
    const validation = kit.validateImageToTemp(image, img, TEMP_PNG);
    const stopActive = await provider.stop();
    const stateAfterActiveStop = rec.captureStatus(provider, 'afterActiveStop');
    rec.log('active_cycle_done', { req: req, validation: validation, stopActive: stopActive });

    // 4) 停止后 getFrame
    const gfStopped = await expectReject(provider.getFrame({ timeoutMs: 1000 }));
    const errStopped = kit.errorSummary(gfStopped.error);
    rec.log('getFrame_stopped_result', { rejected: gfStopped.rejected, error: errStopped });
    const stateAfterStoppedGet = rec.captureStatus(provider, 'afterStoppedGetFrame');

    // 5) 已停止状态重复 stop
    const stopStopped1 = await provider.stop();
    const stopStopped2 = await provider.stop();
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    const finalStatus = rec.captureStatus(provider, 'final');
    rec.log('repeat_stop_after_stop', { first: stopStopped1, second: stopStopped2 });

    const conditions = {
      idleGetFrameError: gfIdle.rejected && gfIdle.error && gfIdle.error.code === ERROR_CODES.NOT_AUTHORIZED,
      idleStateAfterError: stateAfterIdleGet.state === STATES.IDLE && stateAfterIdleGet.hasCapturer === false && stateAfterIdleGet.requestPending === false,
      idleStopSafe: stopIdle1.ok === true && stopIdle1.alreadyStopped === true && stopIdle2.ok === true && stopIdle2.alreadyStopped === true && stateAfterIdleStop.state === STATES.IDLE,
      authOk: req.ok === true && activeStatus.state === STATES.ACTIVE && activeStatus.hasCapturer === true,
      frameValid: validation.pass === true,
      activeStopOk: stopActive.ok === true && stopActive.alreadyStopped === false && stateAfterActiveStop.state === STATES.IDLE && stateAfterActiveStop.hasCapturer === false,
      stoppedGetFrameError: gfStopped.rejected && gfStopped.error && gfStopped.error.code === ERROR_CODES.NOT_AUTHORIZED,
      stoppedStateAfterError: stateAfterStoppedGet.state === STATES.IDLE && stateAfterStoppedGet.hasCapturer === false && stateAfterStoppedGet.requestPending === false && stateAfterStoppedGet.sessionId === null,
      stoppedRepeatStopSafe: stopStopped1.ok === true && stopStopped1.alreadyStopped === true && stopStopped2.ok === true && finalStatus.state === STATES.IDLE,
      diagnosticsOk: finalDiag.captureRequestCount === 3 && finalDiag.captureSuccessCount === 1 && finalDiag.captureFailureCount === 2 &&
        finalDiag.activeCapturerSessionCount === 0 && finalDiag.stopAttemptCount === 5 && finalDiag.stopFailureCount === 0 && finalDiag.stopSuccessCount === 5,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      idleGetFrameCode: errIdle && errIdle.code,
      stoppedGetFrameCode: errStopped && errStopped.code,
      finalState: finalStatus.state
    };
  } catch (e) {
    rec.noteError('t7_main', e);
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