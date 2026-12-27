'use strict';

/** Phase 2B.2 T8：>=10 次完整授权/读取/stop 循环；记录 sessionId、capturer 是否复用、每轮内存；不保留旧 Image/capturer。 */

const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t8_multi_session_loop');
const CYCLES = 10;

function memorySnapshot(label) {
  const m = kit.memSample();
  return { label: label, rss: m.rss, heapTotal: m.heapTotal, heapUsed: m.heapUsed, external: m.external, arrayBuffers: m.arrayBuffers };
}

(async function main() {
  rec.log('script_start', { note: 'T8 同一 Provider 顺序 10 轮授权/单帧消费/stop；每轮记录内存与 session；WeakSet 检测 capturer 是否被跨会话复用' });
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    const seenCapturers = new WeakSet();
    const cycles = [];
    const errors = [];

    for (let i = 1; i <= CYCLES; i++) {
      const memBeforeAuth = memorySnapshot('beforeAuth');
      let cycle = { cycle: i, startedAt: new Date().toISOString(), memBeforeAuth: memBeforeAuth };
      try {
        const req = await provider.requestPermission({ timeoutMs: 15000 });
        const cap = provider._capturer;
        const capIsObject = !!(cap && (typeof cap === 'object' || typeof cap === 'function'));
        const capPreviouslySeen = capIsObject ? seenCapturers.has(cap) : null;
        if (capIsObject) seenCapturers.add(cap);
        const memAfterAuth = memorySnapshot('afterAuth');
        let handlerCalls = 0;
        const frame = await provider.consumeNextFrame(function (img) {
          handlerCalls++;
          // 仅核对当前调用内尺寸，不保存 Image 引用
          if (!(img.width > 0 && img.height > 0)) throw new Error('invalid dims');
          return null;
        }, { timeoutMs: 5000 });
        const memAfterFrame = memorySnapshot('afterFrame');
        const stopRes = await provider.stop();
        const memAfterStop = memorySnapshot('afterStop');
        const st = provider.getStatus();
        cycle = Object.assign(cycle, {
          request: { ok: req.ok, state: req.state, sessionId: req.sessionId },
          capturerIsObject: capIsObject,
          capturerPreviouslySeen: capPreviouslySeen,
          capturerReusedAcrossSessions: capPreviouslySeen === true,
          frame: p2.frameDigest(frame),
          handlerCalls: handlerCalls,
          stopResult: stopRes,
          statusAfterStop: { state: st.state, hasCapturer: st.hasCapturer, sessionId: st.sessionId, stopInProgress: st.stopInProgress, frameBusy: st.frameBusy },
          memAfterAuth: memAfterAuth,
          memAfterFrame: memAfterFrame,
          memAfterStop: memAfterStop,
          ok: !!(req.ok === true && req.state === STATES.ACTIVE && frame && frame.ok === true && handlerCalls === 1 && stopRes.ok === true && st.state === STATES.IDLE && st.hasCapturer === false && st.sessionId === null && capPreviouslySeen === false)
        });
        rec.log('cycle_done', {
          cycle: i, sessionId: req.sessionId, seq: frame.frameSequence, waitMs: frame.getFrameWaitMs,
          capturerReused: capPreviouslySeen, stopOk: stopRes.ok, memAfterStop: memAfterStop
        });
      } catch (e) {
        cycle.ok = false;
        cycle.error = kit.errorSummary(e);
        errors.push({ cycle: i, error: cycle.error });
        rec.log('cycle_error', { cycle: i, error: cycle.error });
        // 尝试恢复清理，不吞掉错误
        try {
          const st = provider.getStatus();
          if (st.state === STATES.ACTIVE || st.state === STATES.ERROR) {
            const recoveryStop = await provider.stop();
            cycle.recoveryStop = recoveryStop;
          } else if (st.state === STATES.DENIED) {
            cycle.recoveryStop = await provider.stop();
          }
        } catch (e2) { cycle.recoveryStopError = kit.errorSummary(e2); }
      }
      cycles.push(cycle);
    }

    const memFinal = memorySnapshot('final');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    const finalStatus = rec.captureStatus(provider, 'final');
    rec.result.cycles = cycles;
    rec.result.errors = errors;
    rec.result.memFinal = memFinal;
    rec.result.resourceSeries = {
      rss: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.rss : null; }),
      heapTotal: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.heapTotal : null; }),
      heapUsed: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.heapUsed : null; }),
      external: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.external : null; }),
      arrayBuffers: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.arrayBuffers : null; })
    };
    function monotonic(series) {
      let inc = true;
      for (let i = 1; i < series.length; i++) {
        if (series[i] === null || series[i - 1] === null || series[i] < series[i - 1]) { inc = false; break; }
      }
      return inc;
    }
    const uniqueSessionIds = Array.from(new Set(cycles.filter(function (c) { return c.request; }).map(function (c) { return c.request.sessionId; })));
    const capturerReuseCount = cycles.filter(function (c) { return c.capturerReusedAcrossSessions === true; }).length;
    const conditions = {
      cyclesCompleted: cycles.length === CYCLES,
      allCyclesOk: cycles.every(function (c) { return c.ok === true; }),
      noErrors: errors.length === 0,
      uniqueSessions: uniqueSessionIds.length === CYCLES,
      noCapturerReuse: capturerReuseCount === 0,
      sequencesStrict: cycles.every(function (c, idx) { return c.frame && c.frame.seq === idx + 1; }),
      eachHandlerOnce: cycles.every(function (c) { return c.handlerCalls === 1; }),
      eachStopOkIdle: cycles.every(function (c) { return c.stopResult && c.stopResult.ok === true && c.statusAfterStop.state === STATES.IDLE && c.statusAfterStop.hasCapturer === false; }),
      diagCounts: finalDiag.permissionRequestCount === CYCLES && finalDiag.permissionSuccessCount === CYCLES &&
        finalDiag.stopSuccessCount === CYCLES && finalDiag.activeCapturerSessionCount === 0 && finalDiag.stopFailureCount === 0,
      deliveredCount: finalDiag.frameStream.deliveredFrameCount === CYCLES && finalDiag.frameStream.presentedFrameCount === CYCLES,
      finalIdle: finalStatus.state === STATES.IDLE && finalStatus.hasCapturer === false && finalStatus.sessionId === null,
      resourceSeriesRecorded: rec.result.resourceSeries.rss.length === CYCLES && rec.result.resourceSeries.heapUsed.length === CYCLES &&
        rec.result.resourceSeries.external.length === CYCLES && rec.result.resourceSeries.arrayBuffers.length === CYCLES
    };
    rec.result.resourceObservation = {
      rssMonotonicNonDecreasing: monotonic(rec.result.resourceSeries.rss),
      heapUsedMonotonicNonDecreasing: monotonic(rec.result.resourceSeries.heapUsed),
      externalMonotonicNonDecreasing: monotonic(rec.result.resourceSeries.external),
      arrayBuffersMonotonicNonDecreasing: monotonic(rec.result.resourceSeries.arrayBuffers),
      rssStart: rec.result.resourceSeries.rss[0],
      rssEnd: rec.result.resourceSeries.rss[rec.result.resourceSeries.rss.length - 1],
      heapUsedStart: rec.result.resourceSeries.heapUsed[0],
      heapUsedEnd: rec.result.resourceSeries.heapUsed[rec.result.resourceSeries.heapUsed.length - 1],
      note: 'Node process.memoryUsage() 单进程观测，未强制 GC；持续单向增长只保留为证据，不直接判定泄漏；PlutoV8 引擎退出对象日志需宿主 logcat 补充。'
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      cyclesOk: cycles.filter(function (c) { return c.ok === true; }).length + '/' + CYCLES,
      uniqueSessionIds: uniqueSessionIds,
      capturerReuseCount: capturerReuseCount,
      memory: {
        start: cycles[0] && cycles[0].memAfterStop,
        end: cycles[cycles.length - 1] && cycles[cycles.length - 1].memAfterStop,
        final: memFinal
      },
      resourceObservation: rec.result.resourceObservation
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
  console.error('T8 fatal', e && e.stack ? e.stack : e);
});