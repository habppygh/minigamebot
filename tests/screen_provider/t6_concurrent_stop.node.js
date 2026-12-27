'use strict';

/** Phase 2B.2 T6：ACTIVE 时并发多个 stop()；同一会话仅一次真实 capturer.stop()，结果一致；成功后新会话不受旧 stop 影响。 */

const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t6_concurrent_stop');

function wrapStopCounter(provider) {
  const cap = provider._capturer;
  const origStop = cap.stop.bind(cap);
  const counter = { calls: 0, callTimes: [], results: [] };
  cap.stop = function () {
    counter.calls++;
    counter.callTimes.push(Date.now());
    try {
      const r = origStop();
      counter.results.push('returned');
      return r;
    } catch (e) {
      counter.results.push('threw:' + (e && e.message ? e.message : String(e)));
      throw e;
    }
  };
  return { cap: cap, counter: counter };
}

(async function main() {
  rec.log('script_start', { note: 'T6 同步发起 3 个 stop()，包装 capturer.stop 只计数不改行为，验证同一会话真实调用 1 次' });
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');
    const session1 = rec.result.requestResult.sessionId;
    const w1 = wrapStopCounter(provider);

    const t0 = Date.now();
    const p1 = provider.stop();
    const statusAfterFirst = provider.getStatus();
    const p2Stop = provider.stop();
    const p3Stop = provider.stop();
    const settled = await Promise.allSettled([p1, p2Stop, p3Stop]);
    const totalStopMs = Date.now() - t0;
    const results = settled.map(function (s) {
      return s.status === 'fulfilled'
        ? { status: s.status, value: s.value }
        : { status: s.status, reason: kit.errorSummary(s.reason) };
    });
    const afterStopStatus = rec.captureStatus(provider, 'afterConcurrentStop');
    const diagAfter = rec.captureDiagnostics(provider, 'afterConcurrentStop');
    rec.result.concurrentStop = {
      statusAfterFirstCall: statusAfterFirst,
      totalStopMs: totalStopMs,
      settled: results,
      observedCapturerStopCalls: w1.counter,
      diag: diagAfter,
      afterStopStatus: afterStopStatus
    };
    rec.log('concurrent_stop_done', rec.result.concurrentStop);

    // 新会话：重新授权 + 读取 + 单独 stop，确认旧并发 stop 未影响新会话
    const res2 = await provider.requestPermission({ timeoutMs: 15000 });
    const status2 = rec.captureStatus(provider, 'active2');
    const w2 = wrapStopCounter(provider);
    const frame2 = await provider.getFrame({ timeoutMs: 1000 });
    // 借用契约：必须在 stop 前读取尺寸；stop 后旧 Image 可能失效/返回 0
    const frame2Dims = { width: frame2 ? frame2.width : null, height: frame2 ? frame2.height : null };
    const stop2 = await provider.stop();
    const statusAfter2 = rec.captureStatus(provider, 'afterStop2');
    const diagFinal = rec.captureDiagnostics(provider, 'final');
    rec.result.secondSession = {
      request: { ok: res2.ok, state: res2.state, sessionId: res2.sessionId },
      frameWidth: frame2Dims.width,
      frameHeight: frame2Dims.height,
      frameWidthAfterStop: frame2 ? frame2.width : null,
      frameHeightAfterStop: frame2 ? frame2.height : null,
      observedCapturerStopCalls: w2.counter,
      stopResult: stop2,
      statusAfterStop: statusAfter2,
      diag: diagFinal
    };

    const allFulfilled = settled.every(function (s) {
      return s.status === 'fulfilled' && s.value && s.value.ok === true && s.value.state === STATES.IDLE && s.value.stoppedSessionId === session1;
    });
    const sameStoppedSession = allFulfilled && results.every(function (r) { return r.value && r.value.stoppedSessionId === session1 && r.value.state === STATES.IDLE; });
    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      allThreeSucceededConsistently: allFulfilled && sameStoppedSession,
      oneRealCapturerStopCall: w1.counter.calls === 1,
      diagUnderlyingOne: diagAfter.stopUnderlyingCallCount === 1,
      diagAttemptsAndSuccesses: diagAfter.stopAttemptCount === 3 && diagAfter.stopSuccessCount === 3 && diagAfter.stopFailureCount === 0,
      diagConcurrentJoinsTwo: diagAfter.stopConcurrentJoinCount === 2,
      noCapturerAfterStop: afterStopStatus.state === STATES.IDLE && afterStopStatus.hasCapturer === false && afterStopStatus.stopInProgress === false && afterStopStatus.sessionId === null,
      statusShowedStopInProgress: statusAfterFirst.stopInProgress === true,
      newSessionDifferentId: res2 && res2.ok === true && res2.sessionId !== session1 && status2.state === STATES.ACTIVE,
      newSessionFrameOk: frame2Dims.width === 720 && frame2Dims.height === 1280,
      newSessionOneStopCall: w2.counter.calls === 1 && stop2.ok === true && stop2.stoppedSessionId === res2.sessionId,
      newSessionIdle: statusAfter2.state === STATES.IDLE && statusAfter2.hasCapturer === false,
      finalDiagTwoUnderlyingTotal: diagFinal.stopUnderlyingCallCount === 2 && diagFinal.stopSuccessCount === 4 && diagFinal.stopFailureCount === 0
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      firstSessionStopCalls: w1.counter.calls,
      secondSessionStopCalls: w2.counter.calls,
      concurrentStopResults: results,
      stopTotalMs: totalStopMs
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
  console.error('T6 fatal', e && e.stack ? e.stack : e);
});