'use strict';

/** Phase 2B.2 T5：nextImage() 等待期间 stop()；不读取旧 capturer，返回 SESSION_CHANGED/STOPPED，并观察底层 nextImage 是否结束。 */

const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t5_stop_during_wait');
const WAIT_TIMEOUT_MS = 1200;
const SETTLE_OBSERVE_MS = 800;

async function expectReject(promise) {
  try { await promise; return { rejected: false, error: null, rawCode: null, rawDetails: null }; }
  catch (e) { return { rejected: true, error: kit.errorSummary(e), rawCode: e && e.code, rawDetails: e && e.details }; }
}

(async function main() {
  rec.log('script_start', { note: 'T5 在同一 tick 启动 consumeNextFrame(nextImage) 与 stop()，真实覆盖 nextImage pending 期间 stop' });
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');

    let handlerCalls = 0;
    const consumeStartMono = Date.now();
    const consumePromise = provider.consumeNextFrame(function () {
      handlerCalls++;
      return 'must-not-run';
    }, { timeoutMs: WAIT_TIMEOUT_MS });
    // 同一 tick 立刻 stop：nextImage 尚未到下一帧（实测帧间隔 ~60-70ms）
    const stopCallStartedMono = Date.now();
    const stopPromise = provider.stop();
    const statusDuringStop = provider.getStatus();
    rec.log('stop_started', { statusDuringStop: statusDuringStop, sinceConsumeStartMs: stopCallStartedMono - consumeStartMono });
    const stopResult = await stopPromise;
    const stopEndedMono = Date.now();
    rec.captureStatus(provider, 'afterStop');

    const consumeResult = await expectReject(consumePromise);
    const consumeEndedMono = Date.now();
    rec.log('consume_settled', {
      rejected: consumeResult.rejected,
      code: consumeResult.rawCode,
      details: consumeResult.rawDetails,
      consumeElapsedMs: consumeEndedMono - consumeStartMono,
      stopElapsedMs: stopEndedMono - stopCallStartedMono
    });

    // 观察底层 nextImage Promise 在 stop 后是否最终 settle（诊断计数，不假装取消成功）
    let settleObserved = false;
    let settleObservedAtMs = null;
    const obsDeadline = Date.now() + SETTLE_OBSERVE_MS;
    while (Date.now() < obsDeadline) {
      const d = provider.getDiagnostics();
      if (d.frameStream.nextImageSettledAfterStopCount > 0) {
        settleObserved = true;
        settleObservedAtMs = Date.now() - stopEndedMono;
        break;
      }
      await kit.sleep(20);
    }
    const diag = rec.captureDiagnostics(provider, 'afterObserve');
    const finalStatus = provider.getStatus();

    // stop 后 Provider 不再交付旧会话图像：getFrame / consumeNextFrame 必须拒绝
    const getAfter = await expectReject(provider.getFrame({ timeoutMs: 200 }));
    const consumeAfter = await expectReject(provider.consumeNextFrame(function () { handlerCalls++; return 'must-not-run-2'; }, { timeoutMs: 200 }));
    rec.result.getAfterStop = { rejected: getAfter.rejected, code: getAfter.rawCode, details: getAfter.rawDetails };
    rec.result.consumeAfterStop = { rejected: consumeAfter.rejected, code: consumeAfter.rawCode, details: consumeAfter.rawDetails };

    rec.result.observed = {
      statusDuringStop: statusDuringStop,
      stopResult: stopResult,
      stopElapsedMs: stopEndedMono - stopCallStartedMono,
      consumeRejected: consumeResult.rejected,
      consumeCode: consumeResult.rawCode,
      consumeDetails: consumeResult.rawDetails,
      consumeElapsedMs: consumeEndedMono - consumeStartMono,
      handlerCalls: handlerCalls,
      underlyingNextImageSettledAfterStopObserved: settleObserved,
      settledObservedAtMsAfterStopReturned: settleObservedAtMs,
      nextImageSettledAfterStopCount: diag.frameStream.nextImageSettledAfterStopCount,
      frameStreamDiag: diag.frameStream,
      finalStatus: finalStatus,
      note: '若底层 nextImage Promise 在 stop 后仍 pending，Provider 通过调用方超时返回 SESSION_CHANGED 并在诊断中保留 underlyingNextImagePending=true；不宣称底层取消成功。'
    };

    const stopInProgressWasVisible = statusDuringStop.stopInProgress === true;
    const underlyingObservedOrPendingHonest = consumeResult.rawDetails &&
      typeof consumeResult.rawDetails.underlyingNextImagePending === 'boolean';
    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      stopResultOk: stopResult.ok === true && stopResult.state === STATES.IDLE && stopResult.stoppedSessionId === rec.result.requestResult.sessionId,
      statusDuringStopInProgress: stopInProgressWasVisible,
      consumeReturnedSessionChanged: consumeResult.rejected === true && consumeResult.rawCode === ERROR_CODES.SESSION_CHANGED,
      handlerNeverCalled: handlerCalls === 0,
      noFrameDelivered: diag.frameStream.deliveredFrameCount === 0 && diag.frameStream.consumeSuccessCount === 0,
      underlyingBehaviorRecordedHonestly: underlyingObservedOrPendingHonest === true,
      settleObservationRecorded: typeof diag.frameStream.nextImageSettledAfterStopCount === 'number',
      getAfterStopRejected: getAfter.rejected === true && getAfter.rawCode === ERROR_CODES.NOT_AUTHORIZED,
      consumeAfterStopRejected: consumeAfter.rejected === true && consumeAfter.rawCode === ERROR_CODES.NOT_AUTHORIZED && handlerCalls === 0,
      finalIdleNoCapturer: finalStatus.state === STATES.IDLE && finalStatus.hasCapturer === false && finalStatus.sessionId === null && finalStatus.frameBusy === false,
      diagNoOldSession: diag.activeCapturerSessionCount === 0 && diag.frameStream.consumeFailureCount >= 1
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      observed: rec.result.observed
    };
  } catch (e) {
    rec.noteError('main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
  } finally {
    if (provider) {
      rec.captureStatus(provider, 'finally');
      rec.captureDiagnostics(provider, 'finally');
      const st = provider.getStatus();
      if (st.state !== STATES.IDLE && st.state !== STATES.DENIED) {
        try { await provider.stop(); } catch (e2) { rec.noteError('finally_stop', e2); }
      }
    }
  }
  rec.finish(summary);
})().catch(function (e) {
  try { rec.noteError('fatal', e); rec.finish({ pass: false, fatal: kit.errorSummary(e) }); } catch (_) {}
  console.error('T5 fatal', e && e.stack ? e.stack : e);
});