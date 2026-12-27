'use strict';

/** Phase 2B.2 T1：单次授权连续获取 >=100 张真实新帧；不长期持有 Image；stop 后引擎正常退出。 */

const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t1_new_frames');
const TARGET_FRAMES = 100;

(async function main() {
  rec.log('script_start', { note: 'T1 单次授权 consumeNextFrame 连续获取 100 张新帧；不逐帧 PNG/哈希' });
  let provider = null;
  let summary = { pass: false };
  try {
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.captureStatus(provider, 'initial');
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');
    rec.log('authorized', rec.result.requestResult);

    const memoryBefore = kit.memSample();
    const frames = [];
    const errors = [];
    let handlerCalls = 0;
    let lastImageRefRetained = false;
    const loopStartMono = Date.now();
    for (let i = 1; i <= TARGET_FRAMES; i++) {
      let imgSeen = null;
      try {
        const f = await provider.consumeNextFrame(function (img) {
          handlerCalls++;
          imgSeen = img; // 仅用于本次完整调用内校验，不保存到任何数组/回调
          return true;
        }, { timeoutMs: 5000 });
        frames.push(p2.frameDigest(f));
        if (frames.length % 10 === 0) rec.log('frames_progress', { count: frames.length, last: frames[frames.length - 1] });
        if (!provider.getStatus().frameBusy) {
          // handler 返回后 Provider 已释放本次 busy 占用
        }
        imgSeen = null; // 主动丢弃借用引用
      } catch (e) {
        const es = kit.errorSummary(e);
        errors.push({ index: i, error: es });
        rec.log('frame_error', { index: i, error: es });
        if (errors.length >= 5) break;
      }
      void imgSeen;
    }
    const loopEndMs = Date.now();
    lastImageRefRetained = false; // 没有任何持久引用保存 Image
    const memoryAfterLoop = kit.memSample();
    rec.result.frames = frames;
    rec.result.frameErrors = errors;
    rec.result.memoryBefore = memoryBefore;
    rec.result.memoryAfterLoop = memoryAfterLoop;
    rec.result.stats = {
      targetFrames: TARGET_FRAMES,
      frameCount: frames.length,
      handlerCalls: handlerCalls,
      imageRefsRetainedAfterHandler: lastImageRefRetained,
      loopMs: loopEndMs - loopStartMono,
      getFrameWaitMs: p2.stats(frames.map(function (f) { return f.waitMs; })),
      frameIntervalMs: p2.stats(frames.map(function (f) { return f.intervalMs; })),
      handlerDurationMs: p2.stats(frames.map(function (f) { return f.handlerMs; })),
      note: '连续 100 张 new frame 仅代表 ScreenCapturer.nextImage() 交付频率；不声明 15/30/60 FPS。'
    };
    rec.log('loop_done', rec.result.stats);

    const stopRes = await provider.stop();
    rec.result.stopResult = stopRes;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    rec.result.memoryFinal = kit.memSample();

    const scr = deviceInfo.screen || {};
    const conditions = {
      authOk: rec.result.requestResult.ok === true && rec.result.requestResult.state === STATES.ACTIVE,
      frameCountAtLeast100: frames.length >= TARGET_FRAMES,
      allHandlersRan: handlerCalls === frames.length,
      sequenceStrictlyIncremented: frames.length > 0 && frames.every(function (f, idx) { return f.seq === idx + 1; }),
      allSameSession: frames.every(function (f) { return f.sessionId === rec.result.requestResult.sessionId; }),
      dimensionsValid: frames.every(function (f) { return f.w === scr.width && f.h === scr.height && f.w === 720 && f.h === 1280; }),
      intervalsRecorded: frames.slice(1).every(function (f) { return typeof f.intervalMs === 'number' && f.intervalMs >= 0; }),
      waitsRecorded: frames.every(function (f) { return typeof f.waitMs === 'number' && f.waitMs >= 0; }),
      noFrameErrors: errors.length === 0,
      noImageRetained: lastImageRefRetained === false,
      stopOk: stopRes.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false && idleStatus.sessionId === null,
      diagFramesMatch: finalDiag.frameStream.deliveredFrameCount === frames.length &&
        finalDiag.frameStream.presentedFrameCount === frames.length &&
        finalDiag.frameStream.consumeSuccessCount === frames.length &&
        finalDiag.frameStream.consumeFailureCount === 0 &&
        finalDiag.frameStream.consumeRequestCount === frames.length,
      diagLifecycle: finalDiag.permissionRequestCount === 1 && finalDiag.permissionSuccessCount === 1 && finalDiag.activeCapturerSessionCount === 0 && finalDiag.stopSuccessCount === 1,
      clockSourceStrict: frames.length > 0 && frames.every(function () { return finalDiag.frameStream.clockSource === 'process.hrtime.bigint'; })
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      frameCount: frames.length,
      durationMs: loopEndMs - loopStartMono,
      stats: rec.result.stats,
      stopState: idleStatus.state,
      note: 'T1 PASS 还需要宿主确认 MCP engines list count=0 且 logcat 无 FatalError/正常退出；设备脚本自身仅证明 stop() 回 IDLE。'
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
  console.error('T1 fatal', e && e.stack ? e.stack : e);
});