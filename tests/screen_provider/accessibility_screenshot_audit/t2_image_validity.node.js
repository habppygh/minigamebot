'use strict';

/**
 * Phase 2B.2.3 — T2：连续 10 张 accessibility 截图有效性 + PNG 保存/readImageSync 复读。
 * PNG 仅写入设备临时 out/t2_frame.png，逐帧复读后立即删除，不提交仓库。
 */

const fs = require('fs');
const path = require('path');
const kit = require('./lib/audit_kit');

const rec = kit.createRecorder('t2_image_validity');
const TOTAL = 10;
const CALL_TIMEOUT_MS = 10000;
const PNG_PATH = path.join(kit.OUT_DIR, 't2_frame.png');

(async function main() {
  let summary = { classification: 'FAIL' };
  try {
    rec.log('script_start', { note: 'T2 连续 10 张 accessibility 截图：校验宽高、保存 PNG、readImageSync 复读并释放两个 Image；逐帧删除 PNG' });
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
    let imageModule = null;
    let imageModuleError = null;
    try {
      imageModule = require('image');
    } catch (e) {
      imageModuleError = kit.errorSummary(e);
    }
    if (!imageModule || typeof imageModule.writeImageSync !== 'function' || typeof imageModule.readImageSync !== 'function') {
      summary = {
        classification: 'FAIL',
        reason: 'image module or writeImageSync/readImageSync unavailable',
        imageModuleError: imageModuleError
      };
      rec.finish(summary);
      return;
    }

    const frames = [];
    for (let i = 1; i <= TOTAL; i++) {
      let img = null;
      const entry = {
        index: i,
        startedAt: new Date().toISOString(),
        latencyMs: null,
        width: null,
        height: null,
        imageCheck: null,
        png: null,
        imageRecycled: false,
        recycle: null,
        success: false,
        error: null,
        callTimedOut: false
      };
      try {
        const t0 = kit.monoMs();
        try {
          img = await kit.withTimeout(acc.takeScreenshot(0), CALL_TIMEOUT_MS, 'T2 frame ' + i);
        } catch (e) {
          entry.error = kit.errorSummary(e);
          entry.callTimedOut = !!(e && e.code === 'AUDIT_TIMEOUT');
        }
        entry.latencyMs = kit.round(kit.monoMs() - t0);
        const check = kit.validateImage(img);
        entry.imageCheck = check;
        entry.width = check.width;
        entry.height = check.height;
        if (img && check.reasonableSize) {
          entry.png = kit.writePngAndReread(imageModule, img, PNG_PATH);
        }
        const recResult = kit.safeRecycle(img);
        entry.recycle = recResult;
        entry.imageRecycled = recResult.ok;
        img = null;
        entry.success = !!(check.reasonableSize && entry.png && entry.png.pass && entry.imageRecycled && !entry.error);
      } catch (e) {
        entry.error = kit.errorSummary(e);
      } finally {
        if (img) {
          const recResult = kit.safeRecycle(img);
          entry.recycle = recResult;
          entry.imageRecycled = recResult.ok;
          img = null;
        }
        try {
          if (fs.existsSync(PNG_PATH)) fs.unlinkSync(PNG_PATH);
        } catch (_) {}
      }
      frames.push(entry);
      rec.log('t2_frame_done', entry);
      if (entry.callTimedOut) {
        rec.log('t2_stop_after_timeout', { index: i });
        break;
      }
    }

    const successCount = frames.filter(function (f) { return f.success === true; }).length;
    const failureCount = TOTAL - successCount;
    const allRereadOk = frames.length === TOTAL && frames.every(function (f) { return !!(f.png && f.png.pass && f.png.rereadOk); });
    const allRecycled = frames.every(function (f) { return f.imageRecycled === true && !!(f.png && f.png.rereadRecycled === true); });
    const allPngDeleted = frames.every(function (f) { return !!(f.png && f.png.pngDeleted === true); });
    const apiAfter = kit.checkAccessibilityReadOnly();
    rec.result.apiStateAfter = apiAfter;
    rec.result.frames = frames;
    const conditions = {
      attemptedAll10: frames.length === TOTAL,
      successAll10: successCount === TOTAL,
      noFailures: failureCount === 0,
      allDimensionsPositive: frames.every(function (f) { return f.imageCheck && f.imageCheck.dimensionsValid === true; }),
      allPngSaved: frames.every(function (f) { return !!(f.png && f.png.saved === true && f.png.bytes > 1000); }),
      allRereadOk: allRereadOk,
      allImagesAndRereadRecycled: allRecycled,
      allPngDeleted: allPngDeleted,
      serviceStillEnabled: apiAfter.enabled === true && apiAfter.servicePresent === true
    };
    const pass = Object.keys(conditions).every(function (k) { return conditions[k] === true; });
    summary = {
      classification: pass ? 'PASS' : 'FAIL',
      pass: pass,
      totalTarget: TOTAL,
      attemptedCount: frames.length,
      successCount: successCount,
      failureCount: failureCount,
      pngBytes: frames.map(function (f) { return f.png ? f.png.bytes : null; }),
      latencyMs: kit.stats(frames.map(function (f) { return f.latencyMs; })),
      dimensions: frames.map(function (f) { return { index: f.index, width: f.width, height: f.height }; }),
      conditions: conditions,
      note: 'T2 通过证明连续 10 张有效截图、PNG 保存与 image.readImageSync 复读成功；真实 PNG 已逐帧删除，未提交。'
    };
    rec.result.conditions = conditions;
  } catch (e) {
    rec.log('error_main', kit.errorSummary(e));
    summary = { classification: 'FAIL', pass: false, error: kit.errorSummary(e) };
  } finally {
    try { if (fs.existsSync(PNG_PATH)) fs.unlinkSync(PNG_PATH); } catch (_) {}
    rec.finish(summary);
  }
})();