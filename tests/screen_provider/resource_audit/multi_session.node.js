'use strict';

/**
 * Phase 2B.2.1 多会话释放测试：同一 Provider 顺序执行 1 + 3 + 5 + 10 = 19 次完整会话。
 * 每次：授权 -> consumeNextFrame 真实新帧 -> stop；每次 stop 后通过 phase/ack 握手让宿主抓取
 * dumpsys display / 进程 RSS / meminfo；脚本自身逐次记录 Node memoryUsage 与引用状态。
 * 不持有旧 session/capturer/Image 的强引用（WeakSet 仅用于检测 capturer 是否复用）。
 */

const { createScreenProvider, STATES } = require('../../../platform/screen-provider');
const kit = require('./lib/resource_audit_kit');
const deviceKit = require('../lib/device-kit');

const WAVES = [1, 3, 5, 10];
const rec = kit.createRecorder('multi_session');

function pad2(n) { return (n < 10 ? '0' : '') + n; }

(async function main() {
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('script_start', {
      note: '多会话释放测试：同一 Provider 1+3+5+10=19 次授权/真实新帧/stop；每次 stop 后宿主抓取系统 display/RSS',
      waves: WAVES,
      mem: kit.memSnapshot()
    });
    rec.log('foreground', await deviceKit.ensureBotjsForeground(rec));

    provider = createScreenProvider({ logger: rec.providerLogger() });
    const seenCapturers = new WeakSet();
    const cycles = [];
    const waveRecords = [];
    const errors = [];
    let totalCheckpointsAcked = 0;
    let totalCheckpoints = 0;

    for (let wi = 0; wi < WAVES.length; wi++) {
      const waveCount = WAVES[wi];
      const startCycle = cycles.length + 1;
      rec.log('wave_start', { waveIndex: wi + 1, waveCount: waveCount, startCycle: startCycle });
      for (let j = 0; j < waveCount; j++) {
        const idx = cycles.length + 1;
        let cycle = { cycle: idx, waveIndex: wi + 1, waveCount: waveCount, startedAt: new Date().toISOString() };
        let capturerObj = null;
        try {
          // 给无障碍/窗口事件留出稳定间隔，避免连续弹窗后 currentActivity 仍为旧窗口（不改 Provider，仅测试节奏）
          if (idx > 1) await kit.sleep(700);
          const memBeforeAuth = kit.memSnapshot();
          const req = await provider.requestPermission({ timeoutMs: 15000 });
          capturerObj = provider._capturer;
          const capIsObject = !!(capturerObj && (typeof capturerObj === 'object' || typeof capturerObj === 'function'));
          const capPreviouslySeen = capIsObject ? seenCapturers.has(capturerObj) : null;
          if (capIsObject) seenCapturers.add(capturerObj);
          const memAfterAuth = kit.memSnapshot();

          let handlerCalls = 0;
          let handlerW = 0;
          let handlerH = 0;
          const frame = await provider.consumeNextFrame(function (img) {
            handlerCalls++;
            handlerW = img.width;
            handlerH = img.height;
            // 仅读取像素一次验证可读，不保存 Image
            return img.pixel(360, 900);
          }, { timeoutMs: 5000 });

          const refsAfterFrame = kit.inspectProviderReferences(provider);
          const memAfterFrame = kit.memSnapshot();
          const stopRes = await provider.stop();
          const statusAfterStop = provider.getStatus();
          const diagAfterStop = provider.getDiagnostics();
          const refsAfterStop = kit.inspectProviderReferences(provider);
          const memAfterStop = kit.memSnapshot();

          cycle = Object.assign(cycle, {
            request: { ok: req.ok, state: req.state, sessionId: req.sessionId },
            capturerIsObject: capIsObject,
            capturerPreviouslySeen: capPreviouslySeen,
            capturerReusedAcrossSessions: capPreviouslySeen === true,
            frame: kit.frameDigest(frame),
            handlerCalls: handlerCalls,
            handlerDims: { w: handlerW, h: handlerH },
            nextImageInFlightClearedBeforeStop: refsAfterFrame.session_nextImageInFlightPresent === false,
            stopResult: { ok: stopRes.ok, alreadyStopped: stopRes.alreadyStopped, stoppedSessionId: stopRes.stoppedSessionId, state: stopRes.state },
            statusAfterStop: {
              state: statusAfterStop.state,
              hasCapturer: statusAfterStop.hasCapturer,
              sessionId: statusAfterStop.sessionId,
              stopInProgress: statusAfterStop.stopInProgress,
              frameBusy: statusAfterStop.frameBusy
            },
            refsAfterStop: refsAfterStop,
            diagnosticsAfterStop: {
              stopAttemptCount: diagAfterStop.stopAttemptCount,
              stopSuccessCount: diagAfterStop.stopSuccessCount,
              stopFailureCount: diagAfterStop.stopFailureCount,
              stopUnderlyingCallCount: diagAfterStop.stopUnderlyingCallCount,
              activeCapturerSessionCount: diagAfterStop.activeCapturerSessionCount,
              deliveredFrameCount: diagAfterStop.frameStream.deliveredFrameCount,
              presentedFrameCount: diagAfterStop.frameStream.presentedFrameCount,
              nextImageSettledAfterStopCount: diagAfterStop.frameStream.nextImageSettledAfterStopCount
            },
            memBeforeAuth: memBeforeAuth,
            memAfterAuth: memAfterAuth,
            memAfterFrame: memAfterFrame,
            memAfterStop: memAfterStop
          });
          // 清除本轮临时强引用，避免测试脚本自身把旧 capturer 一直留住
          capturerObj = null;

          cycle.ok = !!(req.ok === true && req.state === STATES.ACTIVE &&
            capPreviouslySeen === false &&
            frame && frame.ok === true && handlerCalls === 1 && handlerW === 720 && handlerH === 1280 &&
            refsAfterFrame.session_nextImageInFlightPresent === false &&
            stopRes.ok === true && statusAfterStop.state === STATES.IDLE && statusAfterStop.hasCapturer === false &&
            statusAfterStop.sessionId === null &&
            refsAfterStop.hasSessionRef === false && refsAfterStop.hasCapturerRef === false &&
            refsAfterStop.sessionId === null && refsAfterStop.hasStopOperationRef === false && refsAfterStop.hasFrameBusyRef === false &&
            diagAfterStop.stopUnderlyingCallCount === idx && diagAfterStop.activeCapturerSessionCount === 0 &&
            diagAfterStop.stopFailureCount === 0);

          rec.log('cycle_done', {
            cycle: idx, waveIndex: wi + 1, sessionId: req.sessionId, seq: frame.frameSequence,
            waitMs: frame.getFrameWaitMs, capturerReused: capPreviouslySeen,
            stopOk: stopRes.ok, stopUnderlyingCallCount: diagAfterStop.stopUnderlyingCallCount,
            memAfterStop: memAfterStop
          });
        } catch (e) {
          cycle.ok = false;
          cycle.error = kit.errorSummary(e);
          errors.push({ cycle: idx, waveIndex: wi + 1, error: cycle.error });
          rec.log('cycle_error', { cycle: idx, waveIndex: wi + 1, error: cycle.error });
          try {
            const st = provider.getStatus();
            if (st.state === STATES.ACTIVE || st.state === STATES.ERROR || st.state === STATES.DENIED) {
              cycle.recoveryStop = await provider.stop();
            }
          } catch (e2) { cycle.recoveryStopError = kit.errorSummary(e2); }
          capturerObj = null;
        }
        cycles.push(cycle);
        totalCheckpoints++;
        let cp = { acked: false, timedOut: true };
        if (cycle.ok === true) {
          cp = await rec.hostCheckpoint('cycle_' + pad2(idx) + '_after_stop', {
            cycle: idx, waveIndex: wi + 1, sessionId: cycle.request ? cycle.request.sessionId : null,
            stopUnderlyingCallCount: cycle.diagnosticsAfterStop ? cycle.diagnosticsAfterStop.stopUnderlyingCallCount : null
          });
          if (cp.acked) totalCheckpointsAcked++;
        }
        cycle.hostCheckpoint = cp;
      }
      waveRecords.push({
        waveIndex: wi + 1, waveCount: waveCount, startCycle: startCycle,
        endCycle: cycles.length,
        cyclesOk: cycles.slice(startCycle - 1, cycles.length).filter(function (c) { return c.ok === true; }).length
      });
      rec.log('wave_done', { waveIndex: wi + 1, waveCount: waveCount, startCycle: startCycle, endCycle: cycles.length });
    }

    const finalStatus = rec.captureStatus(provider, 'final');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    const finalMem = kit.memSnapshot();
    const uniqueSessionIds = Array.from(new Set(cycles.filter(function (c) { return c.request; }).map(function (c) { return c.request.sessionId; })));
    const capturerReuseCount = cycles.filter(function (c) { return c.capturerReusedAcrossSessions === true; }).length;
    const conditions = {
      cyclesCompleted: cycles.length === 19,
      allCyclesOk: cycles.every(function (c) { return c.ok === true; }),
      noErrors: errors.length === 0,
      waveSizes: waveRecords.map(function (w) { return w.waveCount; }).join(',') === '1,3,5,10',
      waveCyclesOk: waveRecords.every(function (w) { return w.cyclesOk === w.waveCount; }),
      uniqueSessions: uniqueSessionIds.length === 19,
      noCapturerReuse: capturerReuseCount === 0,
      sequencesStrict: cycles.every(function (c, i) { return c.frame && c.frame.frameSequence === i + 1; }),
      eachHandlerOnce: cycles.every(function (c) { return c.handlerCalls === 1; }),
      eachStopOkIdle: cycles.every(function (c) { return c.stopResult && c.stopResult.ok === true && c.statusAfterStop && c.statusAfterStop.state === STATES.IDLE && c.statusAfterStop.hasCapturer === false; }),
      eachDiagCounts: cycles.every(function (c, i) { return c.diagnosticsAfterStop && c.diagnosticsAfterStop.stopUnderlyingCallCount === i + 1 && c.diagnosticsAfterStop.activeCapturerSessionCount === 0; }),
      eachProviderRefsCleared: cycles.every(function (c) { return c.refsAfterStop && c.refsAfterStop.hasSessionRef === false && c.refsAfterStop.hasCapturerRef === false && c.refsAfterStop.sessionId === null && c.refsAfterStop.hasStopOperationRef === false; }),
      finalIdle: finalStatus.state === STATES.IDLE && finalStatus.hasCapturer === false && finalStatus.sessionId === null,
      finalDiagCounts: finalDiag.permissionRequestCount === 19 && finalDiag.permissionSuccessCount === 19 &&
        finalDiag.stopSuccessCount === 19 && finalDiag.stopFailureCount === 0 &&
        finalDiag.stopUnderlyingCallCount === 19 && finalDiag.activeCapturerSessionCount === 0 &&
        finalDiag.frameStream.deliveredFrameCount === 19 && finalDiag.frameStream.presentedFrameCount === 19 &&
        finalDiag.frameStream.nextImageSettledAfterStopCount === 0,
      allHostCheckpointsAcked: totalCheckpoints > 0 && totalCheckpointsAcked === totalCheckpoints
    };
    rec.result.waves = waveRecords;
    rec.result.cycles = cycles;
    rec.result.errors = errors;
    rec.result.finalMemory = finalMem;
    rec.result.finalDiagnostics = finalDiag;
    rec.result.conditions = conditions;
    rec.result.resourceObservation = {
      note: '逐次 memAfterStop 见 cycles；是否释放不由脚本按 RSS 单独判定，需结合宿主 dumpsys display / Android RSS 证据。',
      rssSeries: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.node.rss : null; }),
      heapUsedSeries: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.node.heapUsed : null; }),
      externalSeries: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.node.external : null; }),
      arrayBuffersSeries: cycles.map(function (c) { return c.memAfterStop ? c.memAfterStop.node.arrayBuffers : null; }),
      procVmRssKbSeries: cycles.map(function (c) { return c.memAfterStop && c.memAfterStop.proc ? c.memAfterStop.proc.vmRssKb : null; })
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      cyclesOk: cycles.filter(function (c) { return c.ok === true; }).length + '/19',
      waves: waveRecords,
      uniqueSessionIds: uniqueSessionIds,
      capturerReuseCount: capturerReuseCount,
      hostCheckpointsAcked: totalCheckpointsAcked + '/' + totalCheckpoints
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
  console.error('multi_session fatal', e && e.stack ? e.stack : e);
});