'use strict';

/**
 * Phase 2B.1 T8：单次授权连续读取 15 张图像的基础测试。
 * 注意：15 张读取不等于 15 FPS；本测试不插入任何固定帧率等待，记录 getFrame 实际耗时与相邻读取开始间隔。
 * 每个 Image 只做即时验证后立即丢弃引用，不长期持有；只覆盖同一个临时 PNG。
 */

const path = require('path');
const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t8_continuous');
const TEMP_PNG = path.join(kit.OUT_DIR, 't8-temp-frame.png');
const TARGET_READS = 15;

function stats(values) {
  if (!values.length) return { count: 0, min: null, avg: null, max: null, p95: null };
  const sorted = values.slice().sort(function (a, b) { return a - b; });
  const sum = values.reduce(function (a, b) { return a + b; }, 0);
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return {
    count: values.length,
    min: sorted[0],
    avg: Math.round((sum / values.length) * 100) / 100,
    max: sorted[sorted.length - 1],
    p95: sorted[p95Index]
  };
}

function logFrame(rec, i, frame) {
  rec.log('frame_done', {
    index: i, getFrameMs: frame.getFrameMs, intervalFromPrevCallStartMs: frame.intervalFromPrevCallStartMs,
    gapFromPrevCallEndMs: frame.gapFromPrevCallEndMs, width: frame.width, height: frame.height,
    bytes: frame.bytes, sha8: frame.sha8, rereadOk: frame.rereadOk, pass: frame.pass
  });
}

(async function main() {
  rec.log('script_start', { note: 'T8 单次授权连续读取 15 张图像；记录真实读取耗时/间隔；不代表 FPS' });
  let provider = null;
  let summary = { pass: false };
  try {
    // eslint-disable-next-line global-require
    const image = require('image');
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.captureStatus(provider, 'initial');

    const tReq = Date.now();
    const req = await provider.requestPermission({ timeoutMs: 15000 });
    rec.result.requestResult = { ok: req.ok, state: req.state, sessionId: req.sessionId, elapsedMs: Date.now() - tReq };
    rec.captureStatus(provider, 'active');
    rec.log('authorized', rec.result.requestResult);

    const memoryBefore = kit.memSample();
    const frames = [];
    const errors = [];
    let prevCallEnd = null;
    let prevCallStart = null;
    const loopStartMs = Date.now();

    for (let i = 1; i <= TARGET_READS; i++) {
      const callStart = Date.now();
      let img = null;
      let frameErr = null;
      try {
        img = await provider.getFrame({ timeoutMs: 5000 });
      } catch (e) {
        frameErr = e;
      }
      const callEnd = Date.now();
      const callMs = callEnd - callStart;
      const gapFromPrevCallEnd = prevCallEnd === null ? null : callStart - prevCallEnd;
      const intervalFromPrevCallStart = prevCallStart === null ? null : callStart - prevCallStart;
      prevCallEnd = callEnd;
      prevCallStart = callStart;

      if (frameErr) {
        const es = kit.errorSummary(frameErr);
        errors.push({ index: i, stage: 'getFrame', error: es });
        rec.log('frame_error', { index: i, error: es });
        frames.push({
          index: i, startOffsetMs: callStart - loopStartMs, endOffsetMs: callEnd - loopStartMs,
          getFrameMs: callMs, gapFromPrevCallEndMs: gapFromPrevCallEnd, intervalFromPrevCallStartMs: intervalFromPrevCallStart,
          pass: false, error: es
        });
        img = null;
        continue;
      }

      // 即时验证真实 Image（写同一临时 PNG 并复读），随后立即丢弃引用；不长期持有
      const val = kit.validateImageToTemp(image, img, TEMP_PNG);
      const framePass = !!(val.pass && val.width === (deviceInfo.screen && deviceInfo.screen.width) && val.height === (deviceInfo.screen && deviceInfo.screen.height));
      if (!framePass && !errors.some(function (x) { return x.index === i; })) {
        errors.push({ index: i, stage: 'validateImage', detail: val });
      }
      frames.push({
        index: i,
        startOffsetMs: callStart - loopStartMs,
        endOffsetMs: callEnd - loopStartMs,
        getFrameMs: callMs,
        gapFromPrevCallEndMs: gapFromPrevCallEnd,
        intervalFromPrevCallStartMs: intervalFromPrevCallStart,
        width: val.width, height: val.height, bytes: val.bytes, sha8: val.sha8,
        rereadOk: val.rereadOk, pass: framePass, error: val.error
      });
      logFrame(rec, i, frames[frames.length - 1]);
      img = null; // 丢弃借用引用
    }

    const loopEndMs = Date.now();
    rec.result.frames = frames;
    rec.result.frameErrors = errors;
    rec.result.memoryBefore = memoryBefore;
    rec.result.memoryAfterLoop = kit.memSample();

    const frameTimes = frames.filter(function (f) { return typeof f.getFrameMs === 'number'; }).map(function (f) { return f.getFrameMs; });
    const intervals = frames.filter(function (f) { return typeof f.intervalFromPrevCallStartMs === 'number'; }).map(function (f) { return f.intervalFromPrevCallStartMs; });
    const gaps = frames.filter(function (f) { return typeof f.gapFromPrevCallEndMs === 'number'; }).map(function (f) { return f.gapFromPrevCallEndMs; });
    const uniqueSha8 = Array.from(new Set(frames.filter(function (f) { return f.sha8; }).map(function (f) { return f.sha8; })));
    rec.result.stats = {
      targetReads: TARGET_READS,
      successfulReads: frames.filter(function (f) { return f.pass === true; }).length,
      failedReads: frames.filter(function (f) { return f.pass !== true; }).length,
      totalLoopMs: loopEndMs - loopStartMs,
      getFrameMs: stats(frameTimes),
      intervalBetweenCallStartsMs: stats(intervals),
      gapAfterPreviousCallEndMs: stats(gaps),
      uniqueSha8Count: uniqueSha8.length,
      uniqueSha8: uniqueSha8,
      note: '这些是 API 读取耗时/调用间隔，不是屏幕实际输出帧率；15 次读取不代表 15 FPS。'
    };
    rec.log('loop_done', rec.result.stats);

    const stopRes = await provider.stop();
    rec.result.stopResult = stopRes;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    rec.result.memoryFinal = kit.memSample();

    const conditions = {
      authOk: req.ok === true && req.state === STATES.ACTIVE,
      readsCount: frames.length === TARGET_READS,
      allFramesPass: frames.every(function (f) { return f.pass === true; }),
      noFrameErrors: errors.length === 0,
      stopOk: stopRes.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false,
      diagOk: finalDiag.permissionRequestCount === 1 && finalDiag.permissionSuccessCount === 1 &&
        finalDiag.captureRequestCount === TARGET_READS && finalDiag.captureSuccessCount === TARGET_READS &&
        finalDiag.captureFailureCount === 0 && finalDiag.activeCapturerSessionCount === 0 && finalDiag.stopSuccessCount === 1,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      successfulReads: rec.result.stats.successfulReads,
      failedReads: rec.result.stats.failedReads,
      uniqueSha8Count: uniqueSha8.length,
      getFrameMs: rec.result.stats.getFrameMs,
      intervalBetweenCallStartsMs: rec.result.stats.intervalBetweenCallStartsMs,
      totalLoopMs: loopEndMs - loopStartMs,
      finalState: idleStatus.state,
      fpsWarning: '15 张图像不等于 15 FPS；实际间隔见 stats，未将截图读取次数当作帧率'
    };
  } catch (e) {
    rec.noteError('t8_main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
    try { await kit.emergencyDismissAuthDialog(provider, rec, 5000); } catch (_) {}
  } finally {
    summary.tempPngDeleted = rec.cleanupTemp(TEMP_PNG);
    if (provider) {
      try { rec.captureStatus(provider, 'before_finish'); rec.captureDiagnostics(provider, 'before_finish'); } catch (_) {}
    }
    rec.finish(summary);
  }
})();