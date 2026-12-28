'use strict';

/**
 * Phase 2B.2.1 T5 pending 专项：nextImage() pending 时同一 tick 调 stop()。
 * - 观察 stop 后 1s / 5s / 30s：底层 nextImage Promise 是否 settle（Provider 诊断计数；不伪造取消成功）；
 * - 每个观测点通过 hostCheckpoint 让宿主抓取 dumpsys display；
 * - 30s 后写结果并结束脚本，由宿主观察引擎是否自行退出；若仍 pending，宿主只能人工 engines.stop 并记录。
 * 本脚本不使用 process.exit / engines.stopAll / 未验证清理 API。
 */

const { createScreenProvider, STATES, ERROR_CODES } = require('../../../platform/screen-provider');
const kit = require('./lib/resource_audit_kit');
const deviceKit = require('../lib/device-kit');

const rec = kit.createRecorder('t5_pending_control');
const CONSUME_TIMEOUT_MS = 1200;
const OBSERVE_AT_MS = [1000, 5000, 30000];

async function expectReject(promise) {
  try { await promise; return { rejected: false, error: null, rawCode: null, rawDetails: null }; }
  catch (e) { return { rejected: true, error: kit.errorSummary(e), rawCode: e && e.code, rawDetails: e && e.details }; }
}

async function waitUntilSince(t0Wall, targetElapsedMs) {
  const target = t0Wall + targetElapsedMs;
  while (Date.now() < target) {
    await kit.sleep(Math.min(50, Math.max(1, target - Date.now())));
  }
  return Date.now() - t0Wall;
}

(async function main() {
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('script_start', {
      note: 'T5 pending：nextImage 等待中同一 tick stop；观察 stop 后 1s/5s/30s settle、display、引擎退出',
      mem: kit.memSnapshot()
    });
    rec.log('foreground', await deviceKit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    const auth = await provider.requestPermission({ timeoutMs: 15000 });
    rec.captureStatus(provider, 'active');
    rec.log('after_auth', { auth: { ok: auth.ok, state: auth.state, sessionId: auth.sessionId }, mem: kit.memSnapshot() });

    // 同一 tick 启动 consumeNextFrame(nextImage) 与 stop()
    const consumeStartWall = Date.now();
    let handlerCalls = 0;
    const consumePromise = provider.consumeNextFrame(function () {
      handlerCalls++;
      return 'must-not-run';
    }, { timeoutMs: CONSUME_TIMEOUT_MS });
    const stopStartWall = Date.now();
    const stopPromise = provider.stop();
    const statusDuringStop = provider.getStatus();
    rec.log('stop_started', { statusDuringStop: statusDuringStop, sinceConsumeStartMs: stopStartWall - consumeStartWall });

    const stopResult = await stopPromise;
    const stopReturnedWall = Date.now();
    const statusAfterStop = rec.captureStatus(provider, 'after_stop');
    rec.log('stop_returned', {
      stopResult: { ok: stopResult.ok, alreadyStopped: stopResult.alreadyStopped, stoppedSessionId: stopResult.stoppedSessionId, state: stopResult.state },
      statusAfterStop: statusAfterStop,
      stopElapsedMs: stopReturnedWall - stopStartWall
    });

    const consumeResult = await expectReject(consumePromise);
    const consumeSettledWall = Date.now();
    const diagAfterConsume = rec.captureDiagnostics(provider, 'after_consume_reject');
    const refsAfterConsume = kit.inspectProviderReferences(provider);
    rec.log('consume_rejected', {
      rejected: consumeResult.rejected,
      code: consumeResult.rawCode,
      details: consumeResult.rawDetails,
      error: consumeResult.error,
      consumeElapsedMs: consumeSettledWall - consumeStartWall,
      frameStreamAfterReject: diagAfterConsume.frameStream,
      refsAfterConsume: refsAfterConsume
    });

    const cpAfterStop = await rec.hostCheckpoint('after_stop', { sessionId: auth.sessionId });

    const observations = [];
    let lastAck = true;
    for (let i = 0; i < OBSERVE_AT_MS.length; i++) {
      const targetMs = OBSERVE_AT_MS[i];
      const elapsed = await waitUntilSince(stopReturnedWall, targetMs);
      const diag = provider.getDiagnostics();
      const status = provider.getStatus();
      const refs = kit.inspectProviderReferences(provider);
      const obs = {
        targetMs: targetMs,
        actualElapsedMsSinceStopReturned: elapsed,
        nextImageSettledAfterStopCount: diag.frameStream.nextImageSettledAfterStopCount,
        underlyingNextImageSettledObserved: diag.frameStream.nextImageSettledAfterStopCount > 0,
        status: status,
        refs: refs
      };
      observations.push(obs);
      rec.log('observation_' + targetMs + 'ms', obs);
      const cp = await rec.hostCheckpoint('t' + (targetMs / 1000) + 's', { targetMs: targetMs, actualElapsedMs: elapsed });
      if (!cp.acked) lastAck = false;
    }

    const finalDiag = rec.captureDiagnostics(provider, 'final');
    const finalStatus = rec.captureStatus(provider, 'final');
    rec.result.observations = observations;
    rec.result.consumeRejection = {
      rejected: consumeResult.rejected, code: consumeResult.rawCode, details: consumeResult.rawDetails
    };
    const conditions = {
      authOk: auth.ok === true,
      stopOkIdle: stopResult.ok === true && stopResult.state === STATES.IDLE && statusAfterStop.state === STATES.IDLE,
      statusDuringStopInProgress: statusDuringStop.stopInProgress === true,
      consumeRejectedSessionChanged: consumeResult.rejected === true && consumeResult.rawCode === ERROR_CODES.SESSION_CHANGED,
      underlyingPendingRecordedHonestly: !!(consumeResult.rawDetails && typeof consumeResult.rawDetails.underlyingNextImagePending === 'boolean'),
      handlerNeverCalled: handlerCalls === 0,
      noFrameDelivered: finalDiag.frameStream.deliveredFrameCount === 0 && finalDiag.frameStream.consumeSuccessCount === 0,
      providerRefsClearedAfterStop: refsAfterConsume.hasSessionRef === false && refsAfterConsume.hasCapturerRef === false &&
        refsAfterConsume.sessionId === null && refsAfterConsume.hasStopOperationRef === false && refsAfterConsume.hasFrameBusyRef === false,
      settleObservationsAt1s5s30s: observations.length === 3 && observations[0].actualElapsedMsSinceStopReturned >= 1000 &&
        observations[1].actualElapsedMsSinceStopReturned >= 5000 && observations[2].actualElapsedMsSinceStopReturned >= 30000,
      hostCheckpointsAcked: cpAfterStop.acked === true && lastAck === true,
      finalStatusIdle: finalStatus.state === STATES.IDLE && finalStatus.hasCapturer === false && finalStatus.sessionId === null,
      noProviderErrors: rec.result.errors.length === 0
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      stopResult: { ok: stopResult.ok, state: stopResult.state, stoppedSessionId: stopResult.stoppedSessionId },
      consumeCode: consumeResult.rawCode,
      underlyingNextImagePendingAtReject: consumeResult.rawDetails ? consumeResult.rawDetails.underlyingNextImagePending : null,
      observations: observations.map(function (o) {
        return {
          targetMs: o.targetMs, actualElapsedMsSinceStopReturned: o.actualElapsedMsSinceStopReturned,
          nextImageSettledAfterStopCount: o.nextImageSettledAfterStopCount,
          underlyingNextImageSettledObserved: o.underlyingNextImageSettledObserved
        };
      }),
      note: '底层 nextImage 是否取消由观测计数决定；脚本结束后的引擎退出/人工回收由宿主记录，不计为 Provider 正常退出。'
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
  console.error('t5_pending_control fatal', e && e.stack ? e.stack : e);
});