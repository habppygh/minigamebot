'use strict';

/**
 * Phase 2B.2.3 — T3：60 秒连续 accessibility 截图（严格串行、每帧释放、无队列）。
 * 统计真实耗时/吞吐/截图耗时 P50/P95/最大、超时、异常、RSS；不把显示 15 FPS 当截图 FPS。
 */

const kit = require('./lib/audit_kit');

const rec = kit.createRecorder('t3_15fps_stability');
const DURATION_MS = 60000;
const CALL_TIMEOUT_MS = 10000;

(async function main() {
  let summary = { classification: 'FAIL' };
  try {
    rec.log('script_start', { note: 'T3 连续 60 秒 accessibility.takeScreenshot(0) 串行调用；不并发、每帧释放、无 Image 队列' });
    const api = kit.checkAccessibilityReadOnly();
    rec.result.apiStateBefore = api;
    if (!api.moduleLoaded || api.takeScreenshotType !== 'function') {
      summary = { classification: 'FAIL', reason: 'accessibility module or takeScreenshot function unavailable' };
      rec.finish(summary);
      return;
    }
    if (api.enabled !== true || api.servicePresent !== true) {
      summary = { classification: 'BLOCKED', reason: 'accessibility service unavailable (read-only precheck); no screenshot called', apiStateBefore: api };
      rec.finish(summary);
      return;
    }
    const acc = require('accessibility');
    const memStart = kit.memSample();
    let rssPeak = memStart.rss;
    let procVmRssPeak = memStart.proc && typeof memStart.proc.vmRssKb === 'number' ? memStart.proc.vmRssKb : null;

    const latencies = [];
    const intervals = [];
    const errors = [];
    let timeoutCount = 0;
    let successCount = 0;
    let allValid = true;
    let allRecycled = true;
    let prevCallStart = null;
    let loopStart = kit.monoMs();
    let loopEnd = loopStart;
    let frameIndex = 0;

    while (true) {
      const elapsed = kit.monoMs() - loopStart;
      if (elapsed >= DURATION_MS) break;
      frameIndex++;
      const callStart = kit.monoMs();
      let img = null;
      let callError = null;
      let timedOut = false;
      try {
        img = await kit.withTimeout(acc.takeScreenshot(0), CALL_TIMEOUT_MS, 'T3 frame ' + frameIndex);
      } catch (e) {
        callError = e;
        timedOut = !!(e && e.code === 'AUDIT_TIMEOUT');
      }
      const callEnd = kit.monoMs();
      const latency = callEnd - callStart;
      const check = kit.validateImage(img);
      const recycle = kit.safeRecycle(img);
      img = null;
      if (prevCallStart !== null) intervals.push(callStart - prevCallStart);
      prevCallStart = callStart;
      if (callError || !check.reasonableSize || !recycle.ok) {
        if (timedOut) timeoutCount++;
        if (check.dimensionsValid !== true || check.reasonableSize !== true) allValid = false;
        if (!recycle.ok) allRecycled = false;
        errors.push({
          index: frameIndex,
          elapsedMs: kit.round(callEnd - loopStart),
          timedOut: timedOut,
          latencyMs: kit.round(latency),
          error: kit.errorSummary(callError),
          imageCheck: check,
          recycle: recycle
        });
        rec.log('t3_frame_error', errors[errors.length - 1]);
        if (timedOut || errors.length >= 5) {
          // 无法取消的底层 Promise 不允许继续叠加新请求；停止循环并保留失败数据。
          break;
        }
      } else {
        successCount++;
        latencies.push(latency);
        const memNow = process.memoryUsage();
        if (memNow.rss > rssPeak) rssPeak = memNow.rss;
        if (frameIndex === 1 || frameIndex % 25 === 0) {
          rec.log('t3_progress', {
            framesAttempted: frameIndex,
            successCount: successCount,
            elapsedMs: kit.round(callEnd - loopStart),
            lastLatencyMs: kit.round(latency),
            rss: memNow.rss
          });
        }
      }
      loopEnd = kit.monoMs();
    }
    if (loopEnd <= loopStart) loopEnd = kit.monoMs();
    const actualDurationMs = loopEnd - loopStart;
    const memEnd = kit.memSample();
    if (memEnd.rss > rssPeak) rssPeak = memEnd.rss;
    if (memEnd.proc && typeof memEnd.proc.vmRssKb === 'number') {
      if (procVmRssPeak === null || memEnd.proc.vmRssKb > procVmRssPeak) procVmRssPeak = memEnd.proc.vmRssKb;
    }
    const apiAfter = kit.checkAccessibilityReadOnly();
    rec.result.apiStateAfter = apiAfter;

    const actualDurationSec = actualDurationMs / 1000;
    const avgFps = actualDurationMs > 0 ? successCount / actualDurationSec : 0;
    const latencyStats = kit.stats(latencies);
    const intervalStats = kit.stats(intervals);
    const conditions = {
      ranFullDuration: actualDurationMs >= (DURATION_MS - 50),
      hadScreenshots: successCount > 0,
      noErrors: errors.length === 0,
      noTimeouts: timeoutCount === 0,
      allImagesValid: allValid === true,
      allImagesRecycled: allRecycled === true,
      sequentialOnly: true,
      serviceStillEnabled: apiAfter.enabled === true && apiAfter.servicePresent === true
    };
    const pass = Object.keys(conditions).every(function (k) { return conditions[k] === true; });
    summary = {
      classification: pass ? 'PASS' : 'FAIL',
      pass: pass,
      targetDurationMs: DURATION_MS,
      actualDurationMs: kit.round(actualDurationMs),
      screenshotCount: successCount,
      attemptedCount: frameIndex,
      errorCount: errors.length,
      timeoutCount: timeoutCount,
      allImagesValid: allValid,
      allImagesRecycled: allRecycled,
      averageFps: kit.round(avgFps),
      meets15Fps: avgFps >= 15,
      throughputVs15FpsRatio: kit.round(avgFps / 15),
      throughputAssessment: avgFps >= 15 ? 'AT_OR_ABOVE_15_FPS' : 'BELOW_15_FPS',
      latencyMs: latencyStats,
      intervalMs: intervalStats,
      rss: {
        startBytes: memStart.rss,
        peakBytes: rssPeak,
        endBytes: memEnd.rss,
        deltaBytes: memEnd.rss - memStart.rss,
        procVmRssStartKb: memStart.proc ? memStart.proc.vmRssKb : null,
        procVmRssPeakKb: procVmRssPeak,
        procVmRssEndKb: memEnd.proc ? memEnd.proc.vmRssKb : null
      },
      conditions: conditions,
      note: 'T3 PASS 仅表示 60 秒连续截图稳定、无错误/超时且 Image 逐帧释放；显示刷新率 15 FPS 不等于截图 API 吞吐，meets15Fps 单独判定。引擎是否自然退出由宿主 MCP engines 检查。'
    };
    rec.result.latenciesMs = latencies.map(function (v) { return kit.round(v); });
    rec.result.intervalsMs = intervals.map(function (v) { return kit.round(v); });
    rec.result.errors = errors;
    rec.result.conditions = conditions;
    rec.result.memoryStart = memStart;
    rec.result.memoryEnd = memEnd;
  } catch (e) {
    rec.log('error_main', kit.errorSummary(e));
    summary = { classification: 'FAIL', pass: false, error: kit.errorSummary(e) };
  } finally {
    rec.finish(summary);
  }
})();