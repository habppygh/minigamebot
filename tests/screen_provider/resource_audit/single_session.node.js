'use strict';

/**
 * Phase 2B.2.1 单次会话释放测试（每次运行独立引擎进程）。
 * 授权 -> consumeNextFrame 获取一张真实新帧（nextImage 正常 resolve）-> stop -> 等待宿主在 ACTIVE / stop 后抓取
 * dumpsys display 与进程 RSS -> 再等 2 秒后再次记录 -> 脚本结束，由宿主确认 MCP 引擎退出与 PlutoV8 日志。
 * 本脚本不持有旧 session / capturer / Image 的强引用；不调用任何未经验证的清理接口。
 */

const { createScreenProvider, STATES } = require('../../../platform/screen-provider');
const kit = require('./lib/resource_audit_kit');
const deviceKit = require('../lib/device-kit');

const rec = kit.createRecorder('single_session');

(async function main() {
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('script_start', {
      note: '单次会话释放测试：授权 -> 一张真实新帧 -> stop -> 宿主抓取 display/RSS -> 再观察 2 秒',
      mem: kit.memSnapshot()
    });
    rec.log('foreground', await deviceKit.ensureBotjsForeground(rec));

    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.log('mem_before_auth', kit.memSnapshot());

    const auth = await provider.requestPermission({ timeoutMs: 15000 });
    const statusAfterAuth = rec.captureStatus(provider, 'after_auth');
    rec.log('after_auth', { auth: { ok: auth.ok, state: auth.state, sessionId: auth.sessionId }, mem: kit.memSnapshot() });

    let handlerCalls = 0;
    let handlerW = 0;
    let handlerH = 0;
    let handlerPixel = null;
    const frame = await provider.consumeNextFrame(function (img) {
      handlerCalls++;
      handlerW = img.width;
      handlerH = img.height;
      handlerPixel = img.pixel(360, 900);
      return handlerPixel;
    }, { timeoutMs: 5000 });

    const statusAfterFrame = rec.captureStatus(provider, 'active_after_frame');
    const diagAfterFrame = rec.captureDiagnostics(provider, 'after_frame');
    const refsAfterFrame = kit.inspectProviderReferences(provider);
    const memAfterFrame = kit.memSnapshot();
    rec.log('after_frame', {
      frame: kit.frameDigest(frame),
      handlerCalls: handlerCalls,
      handlerDims: { w: handlerW, h: handlerH },
      handlerPixel: handlerPixel,
      refs: refsAfterFrame,
      frameStream: diagAfterFrame.frameStream,
      mem: memAfterFrame
    });

    const checkpointActive = await rec.hostCheckpoint('active_after_frame', {
      sessionId: frame.sessionId, frameSequence: frame.frameSequence
    });

    const stopRes = await provider.stop();
    const statusAfterStop = rec.captureStatus(provider, 'after_stop');
    const diagAfterStop = rec.captureDiagnostics(provider, 'after_stop');
    const refsAfterStop = kit.inspectProviderReferences(provider);
    const memAfterStop = kit.memSnapshot();
    rec.log('after_stop', {
      stopResult: { ok: stopRes.ok, alreadyStopped: stopRes.alreadyStopped, stoppedSessionId: stopRes.stoppedSessionId, state: stopRes.state },
      refs: refsAfterStop,
      stopDiagnostics: {
        stopUnderlyingCallCount: diagAfterStop.stopUnderlyingCallCount,
        activeCapturerSessionCount: diagAfterStop.activeCapturerSessionCount,
        stopSuccessCount: diagAfterStop.stopSuccessCount,
        stopFailureCount: diagAfterStop.stopFailureCount
      },
      frameStream: diagAfterStop.frameStream,
      mem: memAfterStop
    });

    const checkpointAfterStop = await rec.hostCheckpoint('after_stop', { sessionId: frame.sessionId });

    await kit.sleep(2000);
    const memAfterStop2s = kit.memSnapshot();
    const diagAfter2s = rec.captureDiagnostics(provider, 'after_stop_2s');
    rec.log('after_stop_2s', { mem: memAfterStop2s, frameStream: diagAfter2s.frameStream });
    const checkpointAfter2s = await rec.hostCheckpoint('after_stop_2s', { sessionId: frame.sessionId });

    const conditions = {
      authOk: auth.ok === true && statusAfterAuth.state === STATES.ACTIVE,
      frameOk: !!(frame && frame.ok === true && frame.frameSequence === 1 && frame.imageWidth > 0 && frame.imageHeight > 0),
      handlerCalledOnce: handlerCalls === 1 && handlerW === 720 && handlerH === 1280,
      nextImageInFlightClearedBeforeStop: refsAfterFrame.session_nextImageInFlightPresent === false,
      stopOkIdle: stopRes.ok === true && stopRes.state === STATES.IDLE && statusAfterStop.state === STATES.IDLE,
      providerRefsClearedAfterStop: refsAfterStop.hasSessionRef === false && refsAfterStop.hasCapturerRef === false &&
        refsAfterStop.sessionId === null && refsAfterStop.hasStopOperationRef === false && refsAfterStop.hasFrameBusyRef === false,
      diagCounts: diagAfterStop.stopUnderlyingCallCount === 1 && diagAfterStop.activeCapturerSessionCount === 0 &&
        diagAfterStop.stopSuccessCount === 1 && diagAfterStop.stopFailureCount === 0 &&
        diagAfterStop.frameStream.deliveredFrameCount === 1 && diagAfterStop.frameStream.presentedFrameCount === 1,
      hostCheckpointsAcked: checkpointActive.acked === true && checkpointAfterStop.acked === true && checkpointAfter2s.acked === true,
      noProviderErrors: rec.result.errors.length === 0
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      sessionId: frame.sessionId,
      frameSequence: frame.frameSequence,
      memAfterStop: memAfterStop,
      memAfterStop2s: memAfterStop2s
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
  console.error('single_session fatal', e && e.stack ? e.stack : e);
});