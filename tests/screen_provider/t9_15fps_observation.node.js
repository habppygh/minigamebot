'use strict';

/** Phase 2B.2 T9：15 FPS 环境下持续 >=60 秒真实新帧采集统计；不写死帧率、不 sleep 模拟生产者。 */

const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t9_15fps_observation');
const DURATION_MS = 60000;
const FRAME_TIMEOUT_MS = 5000;

function monoMs() {
  try {
    const ns = process.hrtime.bigint();
    return Number(ns / 1000000n) + Number(ns % 1000000n) / 1e6;
  } catch (_) { return Date.now(); }
}

(async function main() {
  rec.log('script_start', { note: 'T9 连续 60 秒 consumeNextFrame 统计；显示刷新率 15 FPS 由宿主 adb dumpsys 记录，不能当作实际采集帧率保证' });
  let provider = null;
  let summary = { pass: false };
  try {
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');

    const memoryBefore = kit.memSample();
    const frames = [];
    const errors = [];
    let timeouts = 0;
    let handlerCalls = 0;
    const loopStartMono = monoMs();
    const loopStartedAt = new Date().toISOString();
    let seqIndex = 0;

    while (true) {
      const elapsed = monoMs() - loopStartMono;
      if (elapsed >= DURATION_MS) break;
      seqIndex++;
      try {
        const f = await provider.consumeNextFrame(function (img) {
          handlerCalls++;
          // 只读尺寸，不保存 Image
          if (!(img.width > 0 && img.height > 0)) throw new Error('invalid dims');
          return null;
        }, { timeoutMs: FRAME_TIMEOUT_MS });
        // 压缩字段以减少结果文件体积
        frames.push({
          seq: f.frameSequence,
          waitMs: Math.round(f.getFrameWaitMs * 1000) / 1000,
          intervalMs: f.frameIntervalMs === null ? null : Math.round(f.frameIntervalMs * 1000) / 1000,
          handlerMs: Math.round(f.handlerDurationMs * 1000) / 1000,
          w: f.imageWidth,
          h: f.imageHeight
        });
        if (frames.length % 100 === 0) {
          rec.log('t9_progress', {
            frames: frames.length, elapsedMs: Math.round(monoMs() - loopStartMono), lastSeq: f.frameSequence,
            lastWaitMs: f.getFrameWaitMs, lastIntervalMs: f.frameIntervalMs
          });
        }
      } catch (e) {
        const code = e && e.code ? e.code : null;
        if (code === 'SCREEN_FRAME_TIMEOUT') timeouts++;
        const es = kit.errorSummary(e);
        errors.push({ index: seqIndex, elapsedMs: Math.round(monoMs() - loopStartMono), code: code, error: es });
        rec.log('t9_frame_error', { index: seqIndex, code: code, error: es });
        if (errors.length >= 10) break;
      }
    }
    const loopEndMono = monoMs();
    const actualDurationMs = loopEndMono - loopStartMono;
    const loopEndedAt = new Date().toISOString();
    const memoryAfter = kit.memSample();

    const intervals = frames.map(function (f) { return f.intervalMs; });
    const waits = frames.map(function (f) { return f.waitMs; });
    const handlers = frames.map(function (f) { return f.handlerMs; });
    const stats = {
      durationMs: Math.round(actualDurationMs),
      frameCount: frames.length,
      handlerCalls: handlerCalls,
      errorCount: errors.length,
      timeoutCount: timeouts,
      effectiveFramesPerSecond: Math.round((frames.length / (actualDurationMs / 1000)) * 1000) / 1000,
      getFrameWaitMs: p2.stats(waits),
      frameIntervalMs: p2.stats(intervals),
      handlerDurationMs: p2.stats(handlers),
      maxIntervalMs: p2.stats(intervals).max,
      p50IntervalMs: p2.stats(intervals).p50,
      p95IntervalMs: p2.stats(intervals).p95,
      dimensions: {
        all720x1280: frames.every(function (f) { return f.w === 720 && f.h === 1280; })
      },
      note: '显示刷新率设置（如 15 FPS）≠ ScreenCapturer 实际提供频率 ≠ Provider 取得频率；以上 statistics 全部来自真实 nextImage() 事件。'
    };
    rec.result.stats = stats;
    rec.result.frames = frames;
    rec.result.errors = errors;
    rec.result.memoryBefore = memoryBefore;
    rec.result.memoryAfterLoop = memoryAfter;
    rec.result.loopWindow = { startedAt: loopStartedAt, endedAt: loopEndedAt, durationMs: Math.round(actualDurationMs) };
    rec.log('loop_done', stats);

    const stopResult = await provider.stop();
    rec.result.stopResult = stopResult;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    const diagFs = finalDiag.frameStream;

    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      durationAtLeast60s: actualDurationMs >= DURATION_MS,
      gotFrames: frames.length > 0,
      handlersEqualFrames: handlerCalls === frames.length,
      noErrors: errors.length === 0,
      noTimeouts: timeouts === 0,
      intervalsRecorded: stats.frameIntervalMs.count >= Math.max(1, frames.length - 1) && stats.frameIntervalMs.p50 !== null && stats.frameIntervalMs.p95 !== null && stats.frameIntervalMs.max !== null,
      waitsRecorded: stats.getFrameWaitMs.count === frames.length && stats.getFrameWaitMs.p50 !== null && stats.getFrameWaitMs.p95 !== null,
      sequenceStrict: frames.every(function (f, idx) { return f.seq === idx + 1; }),
      dimensions720x1280: stats.dimensions.all720x1280 === true,
      stopOk: stopResult.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false,
      diagMatches: diagFs.deliveredFrameCount === frames.length && diagFs.presentedFrameCount === frames.length &&
        diagFs.consumeSuccessCount === frames.length && diagFs.consumeFailureCount === errors.length &&
        diagFs.frameTimeoutCount === 0 && diagFs.clockSource === 'process.hrtime.bigint'
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      stats: stats,
      memory: { before: memoryBefore, afterLoop: memoryAfter },
      stopState: idleStatus.state,
      note: 'T9 只对本轮 15 FPS 环境真实观测负责；不声明 30/60 FPS、横屏、VMOS、云手机或固定 FPS。'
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
  console.error('T9 fatal', e && e.stack ? e.stack : e);
});