'use strict';

/** Phase 2B.2 设备测试公共辅助：统计、单调忙等慢 handler、单帧立即验证（只在测试中写 PNG）。 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const kit = require('./device-kit');

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

function stats(values) {
  const vals = values.filter(function (v) { return typeof v === 'number' && Number.isFinite(v); });
  if (!vals.length) return { count: 0, min: null, avg: null, p50: null, p95: null, max: null, sum: 0 };
  const sorted = vals.slice().sort(function (a, b) { return a - b; });
  const sum = sorted.reduce(function (a, b) { return a + b; }, 0);
  const r = function (v) { return Math.round(v * 1000) / 1000; };
  return {
    count: sorted.length,
    min: r(sorted[0]),
    avg: r(sum / sorted.length),
    p50: r(percentile(sorted, 0.50)),
    p95: r(percentile(sorted, 0.95)),
    max: r(sorted[sorted.length - 1]),
    sum: r(sum)
  };
}

/** 同步忙等（真实 CPU 消耗，不使用 sleep 模拟生产者；用于让同步 handler 慢于帧间隔） */
function busyWaitMs(ms) {
  const start = process.hrtime.bigint();
  const target = BigInt(Math.max(0, Math.floor(ms))) * 1000000n;
  let guard = 0;
  while (process.hrtime.bigint() - start < target) {
    guard++;
    if (guard > 2000000000) break;
  }
}

/** 测试辅助：把当前借用 Image 写同一临时 PNG 并复读，用于确认内容/可读性；结束后删除临时文件 */
function hashBorrowedImage(imageModule, img, tempFile) {
  const out = { ok: false, width: null, height: null, bytes: null, sha256: null, sha8: null, error: null };
  try {
    out.width = img.width;
    out.height = img.height;
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    imageModule.writeImageSync(img, tempFile, 100);
    const buf = fs.readFileSync(tempFile);
    out.bytes = buf.length;
    out.sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    out.sha8 = out.sha256.slice(0, 8);
    out.ok = true;
  } catch (e) {
    out.error = kit.errorSummary(e);
  }
  return out;
}

/**
 * 测试辅助：对“非顶部 MCP 浮层区域”做稀疏像素网格指纹（img.pixel 同步读取，不 PNG 落盘/不复读）。
 * 用途：Bot.js 引擎运行期间 MCP 浮层进度指示会动画，整屏 PNG SHA 会变化；静态画面语义测试需排除该浮层。
 */
function pixelFingerprint(img, options) {
  const o = options || {};
  const cols = o.cols || 8;
  const rows = o.rows || 12;
  const yStart = Math.max(1, Math.floor(img.height * (o.yStartRatio === undefined ? 0.30 : o.yStartRatio)));
  const yEnd = img.height - 2;
  const xStart = Math.max(1, Math.floor(img.width * 0.03));
  const xEnd = img.width - 2;
  const parts = [];
  try {
    for (let r = 0; r < rows; r++) {
      const y = yStart + Math.floor(((yEnd - yStart) * r) / Math.max(1, rows - 1));
      for (let c = 0; c < cols; c++) {
        const x = xStart + Math.floor(((xEnd - xStart) * c) / Math.max(1, cols - 1));
        const value = img.pixel(x, y);
        parts.push(x + ',' + y + '=' + String(value));
      }
    }
    const sha256 = crypto.createHash('sha256').update(parts.join('|')).digest('hex');
    return {
      ok: true, sha256: sha256, sha8: sha256.slice(0, 8), sampleCount: parts.length,
      region: { xStart: xStart, xEnd: xEnd, yStart: yStart, yEnd: yEnd, cols: cols, rows: rows },
      error: null
    };
  } catch (e) {
    return { ok: false, sha256: null, sha8: null, sampleCount: parts.length, region: null, error: kit.errorSummary(e) };
  }
}

async function authorizeProvider(provider, timeoutMs) {
  const t0 = Date.now();
  const res = await provider.requestPermission({ timeoutMs: timeoutMs || 15000 });
  return { ok: res.ok, state: res.state, sessionId: res.sessionId, elapsedMs: Date.now() - t0, raw: res };
}

function frameDigest(frame) {
  return {
    seq: frame.frameSequence,
    sessionId: frame.sessionId,
    waitMs: frame.getFrameWaitMs,
    handlerMs: frame.handlerDurationMs,
    intervalMs: frame.frameIntervalMs,
    w: frame.imageWidth,
    h: frame.imageHeight,
    arrival: frame.frameArrivalTime,
    droppedKnown: frame.droppedFrameCountKnown,
    dropped: frame.droppedFrameCount
  };
}

module.exports = {
  OUT_DIR: kit.OUT_DIR,
  TEMP_PNG: path.join(kit.OUT_DIR, 'phase2b2-temp-frame.png'),
  stats: stats,
  busyWaitMs: busyWaitMs,
  hashBorrowedImage: hashBorrowedImage,
  pixelFingerprint: pixelFingerprint,
  authorizeProvider: authorizeProvider,
  frameDigest: frameDigest,
  errorSummary: kit.errorSummary,
  sleep: kit.sleep
};