'use strict';

/** Phase 2B.2.1 T5 对照组：nextImage() 正常 resolve 并完成 consume 后再 stop；确认引擎可正常退出。 */

const { createScreenProvider, STATES } = require('../../../platform/screen-provider');
const kit = require('./lib/resource_audit_kit');
const deviceKit = require('../lib/device-kit');

const rec = kit.createRecorder('t5_normal_control');

(async function main() {
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('script_start', { note: 'T5 对照组：nextImage 正常 resolve 后 stop；宿主确认引擎正常退出', mem: kit.memSnapshot() });
    rec.log('foreground', await deviceKit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    const auth = await provider.requestPermission({ timeoutMs: 15000 });
    rec.captureStatus(provider, 'after_auth');
    rec.log('after_auth', { auth: { ok: auth.ok, state: auth.state, sessionId: auth.sessionId }, mem: kit.memSnapshot() });

    let handlerCalls = 0;
    const frame = await provider.consumeNextFrame(function (img) {
      handlerCalls++;
      return img.pixel(360, 900);
    }, { timeoutMs: 5000 });
    const refsAfterFrame = kit.inspectProviderReferences(provider);
    const diagAfterFrame = provider.getDiagnostics();
    rec.log('after_frame', {
      frame: kit.frameDigest(frame), handlerCalls: handlerCalls, refs: refsAfterFrame,
      nextImageSettledAfterStopCount: diagAfterFrame.frameStream.nextImageSettledAfterStopCount
    });

    const stopRes = await provider.stop();
    const statusAfterStop = rec.captureStatus(provider, 'after_stop');
    const diagAfterStop = rec.captureDiagnostics(provider, 'after_stop');
    const refsAfterStop = kit.inspectProviderReferences(provider);
    rec.log('after_stop', {
      stopResult: { ok: stopRes.ok, alreadyStopped: stopRes.alreadyStopped, stoppedSessionId: stopRes.stoppedSessionId, state: stopRes.state },
      refs: refsAfterStop,
      frameStream: diagAfterStop.frameStream,
      mem: kit.memSnapshot()
    });

    const cp = await rec.hostCheckpoint('after_stop', { sessionId: frame.sessionId });

    const conditions = {
      authOk: auth.ok === true,
      frameOk: !!(frame && frame.ok === true && handlerCalls === 1),
      underlyingNextImageSettledBeforeStop: refsAfterFrame.session_nextImageInFlightPresent === false &&
        diagAfterFrame.frameStream.nextImageSettledAfterStopCount === 0,
      stopOkIdle: stopRes.ok === true && stopRes.state === STATES.IDLE && statusAfterStop.state === STATES.IDLE,
      providerRefsClearedAfterStop: refsAfterStop.hasSessionRef === false && refsAfterStop.hasCapturerRef === false &&
        refsAfterStop.sessionId === null && refsAfterStop.hasStopOperationRef === false && refsAfterStop.hasFrameBusyRef === false,
      diagCounts: diagAfterStop.stopUnderlyingCallCount === 1 && diagAfterStop.activeCapturerSessionCount === 0 &&
        diagAfterStop.frameStream.nextImageSettledAfterStopCount === 0 && diagAfterStop.frameStream.deliveredFrameCount === 1,
      hostCheckpointAcked: cp.acked === true,
      noProviderErrors: rec.result.errors.length === 0
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      observed: {
        frame: kit.frameDigest(frame),
        stopResult: { ok: stopRes.ok, state: stopRes.state, stoppedSessionId: stopRes.stoppedSessionId },
        nextImageSettledAfterStopCount: diagAfterStop.frameStream.nextImageSettledAfterStopCount,
        nextImageInFlightClearedBeforeStop: refsAfterFrame.session_nextImageInFlightPresent === false
      }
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
  console.error('t5_normal_control fatal', e && e.stack ? e.stack : e);
});