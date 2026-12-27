'use strict';

/** Phase 2B.2 T3：消费者慢于生产者；同步 handler 快/慢两组；无队列、不持有旧 Image、记录内存与等待。 */

const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t3_slow_consumer');
const FAST_FRAMES = 15;
const SLOW_FRAMES = 15;
const SLOW_BUSY_MS = 220;

(async function main() {
  rec.log('script_start', { note: 'T3 同步 handler 快组/慢组（忙等 220ms 非 sleep 模拟生产者），观察等待、间隔、内存和队列' });
  let provider = null;
  let summary = { pass: false };
  try {
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');

    let retained = 0;
    async function runGroup(label, count, busyMs) {
      const memBefore = kit.memSample();
      const frames = [];
      const memSamples = [];
      const errors = [];
      for (let i = 1; i <= count; i++) {
        try {
          const f = await provider.consumeNextFrame(function (img) {
            // 只读宽高验证可用性；不把 img 存入数组/闭包/异步任务
            const w = img.width;
            const h = img.height;
            if (!(w > 0 && h > 0)) throw new Error('invalid image dimensions in handler: ' + w + 'x' + h);
            if (busyMs > 0) p2.busyWaitMs(busyMs);
            return null; // 同步返回
          }, { timeoutMs: 5000 });
          const mem = kit.memSample();
          memSamples.push({ afterSeq: f.frameSequence, rss: mem.rss, heapUsed: mem.heapUsed, external: mem.external, arrayBuffers: mem.arrayBuffers });
          frames.push(p2.frameDigest(f));
          if (i % 5 === 0) rec.log('group_progress', { label: label, count: i, last: frames[frames.length - 1], mem: mem });
        } catch (e) {
          errors.push({ index: i, error: kit.errorSummary(e) });
          rec.log('group_error', { label: label, index: i, error: kit.errorSummary(e) });
          break;
        }
      }
      const memAfter = kit.memSample();
      const result = {
        label: label,
        requested: count,
        frames: frames,
        errors: errors,
        memBefore: memBefore,
        memAfter: memAfter,
        memSamples: memSamples,
        maxRss: Math.max(memBefore.rss, memAfter.rss, ...memSamples.map(function (m) { return m.rss; })),
        maxHeapUsed: Math.max(memBefore.heapUsed, memAfter.heapUsed, ...memSamples.map(function (m) { return m.heapUsed; })),
        maxExternal: Math.max(memBefore.external, memAfter.external, ...memSamples.map(function (m) { return m.external; })),
        maxArrayBuffers: Math.max(memBefore.arrayBuffers, memAfter.arrayBuffers, ...memSamples.map(function (m) { return m.arrayBuffers; })),
        stats: {
          getFrameWaitMs: p2.stats(frames.map(function (f) { return f.waitMs; })),
          handlerDurationMs: p2.stats(frames.map(function (f) { return f.handlerMs; })),
          frameIntervalMs: p2.stats(frames.map(function (f) { return f.intervalMs; })),
          allDroppedCountUnknownNull: frames.every(function (f) { return f.dropped === null && f.droppedKnown === false; })
        }
      };
      rec.log('group_done', { label: label, stats: result.stats, errors: errors.length });
      return result;
    }

    const fast = await runGroup('fast_handler', FAST_FRAMES, 0);
    const slow = await runGroup('slow_handler_busy_' + SLOW_BUSY_MS + 'ms', SLOW_FRAMES, SLOW_BUSY_MS);
    rec.result.groups = { fast: fast, slow: slow };

    const finalStatusDuringActive = rec.captureStatus(provider, 'afterSlow');
    const finalDiag = rec.captureDiagnostics(provider, 'afterSlow');
    const stopRes = await provider.stop();
    rec.result.stopResult = stopRes;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const diagAfterStop = rec.captureDiagnostics(provider, 'afterStop');

    // 检查 Provider 没有任何图像队列字段；diagnostics 无数组；lastFrame 仅一个有界摘要
    const providerOwnKeys = Object.keys(provider);
    const queueLikeKeys = providerOwnKeys.filter(function (k) { return /queue|backlog|list|images|frames$/i.test(k); });
    const diagArrays = Object.keys(finalDiag).filter(function (k) { return Array.isArray(finalDiag[k]); });
    const frameStreamArrays = Object.keys(finalDiag.frameStream).filter(function (k) { return Array.isArray(finalDiag.frameStream[k]); });
    const noQueue = queueLikeKeys.length === 0 && diagArrays.length === 0 && frameStreamArrays.length === 0 &&
      !!(finalDiag.frameStream.lastFrame && Object.keys(finalDiag.frameStream.lastFrame).length > 0) &&
      (function () { try { return JSON.stringify(finalDiag.frameStream.lastFrame).length < 2000; } catch (_) { return false; } })();
    rec.result.queueAudit = {
      providerOwnKeys: providerOwnKeys,
      queueLikeKeys: queueLikeKeys,
      diagArrays: diagArrays,
      frameStreamArrays: frameStreamArrays,
      noQueue: noQueue,
      providerActivelyDroppedFrames: 0,
      droppedFrameCountKnown: false,
      droppedFrameCountNote: 'Provider 不维护待消费队列；慢 handler 期间底层 ScreenCapturer 可能自行覆盖最新帧，但其不暴露源帧序号，无法计数为 dropped；Provider 自身没有主动丢帧逻辑。',
      retainedImageReferencesInTest: retained
    };

    const fsStats = fast.stats;
    const ssStats = slow.stats;
    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      fastAllFrames: fast.frames.length === FAST_FRAMES && fast.errors.length === 0,
      slowAllFrames: slow.frames.length === SLOW_FRAMES && slow.errors.length === 0,
      fastHandlerFast: fsStats.handlerDurationMs.avg !== null && fsStats.handlerDurationMs.avg < 50,
      slowHandlerActuallySlow: ssStats.handlerDurationMs.avg !== null && ssStats.handlerDurationMs.avg >= 180,
      slowIntervalLargerThanFast: ssStats.frameIntervalMs.p50 !== null && fsStats.frameIntervalMs.p50 !== null && ssStats.frameIntervalMs.p50 > fsStats.frameIntervalMs.p50 + 100,
      waitsBoundedAfterSlowHandler: ssStats.getFrameWaitMs.max !== null && ssStats.getFrameWaitMs.max < 1000,
      noQueueAndBoundedLastFrame: noQueue === true,
      noDroppedCountFabrication: fast.stats.allDroppedCountUnknownNull === true && slow.stats.allDroppedCountUnknownNull === true,
      sequenceContinuous: fast.frames.concat(slow.frames).every(function (f, idx) { return f.seq === idx + 1; }),
      diagDeliveredMatches: finalDiag.frameStream.deliveredFrameCount === FAST_FRAMES + SLOW_FRAMES && finalDiag.frameStream.consumeFailureCount === 0,
      stopOk: stopRes.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false,
      memoryPeakRecorded: typeof slow.maxRss === 'number' && typeof slow.maxHeapUsed === 'number' && typeof slow.maxExternal === 'number' && typeof slow.maxArrayBuffers === 'number'
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      fastStats: fsStats,
      slowStats: ssStats,
      memory: {
        fast: { before: fast.memBefore, after: fast.memAfter, maxRss: fast.maxRss, maxHeapUsed: fast.maxHeapUsed, maxExternal: fast.maxExternal, maxArrayBuffers: fast.maxArrayBuffers },
        slow: { before: slow.memBefore, after: slow.memAfter, maxRss: slow.maxRss, maxHeapUsed: slow.maxHeapUsed, maxExternal: slow.maxExternal, maxArrayBuffers: slow.maxArrayBuffers }
      },
      queueAudit: rec.result.queueAudit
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
  console.error('T3 fatal', e && e.stack ? e.stack : e);
});