'use strict';

/**
 * Phase 2B.2 T2：静止画面重复内容。
 * 观察：Bot.js 1.0.4 在引擎运行期间 MCP 浮层（顶部 ~0-30% 区域）进度指示会动画，导致整屏 PNG SHA 变化；
 * 因此本测试在同步 handler 内用 img.pixel(x,y) 对排除顶部浮层后的稀疏网格做指纹（不写 PNG/不复读，正式路径也不做）。
 * 验证：静止画面区域像素指纹可保持相同，但 frameSequence 仍随 nextImage() 新帧事件连续递增，
 *       即 frameSequence 代表真实新帧事件，不是 SHA 变化次数。
 */

const { createScreenProvider, STATES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t2_static_content');
const FRAME_COUNT = 8;

(async function main() {
  rec.log('script_start', { note: 'T2 排除顶部 MCP 浮层动画区域，对静止画面做像素网格指纹；不逐帧写 PNG' });
  let provider = null;
  let summary = { pass: false };
  try {
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');

    const frames = [];
    for (let i = 1; i <= FRAME_COUNT; i++) {
      let fp = null;
      const f = await provider.consumeNextFrame(function (img) {
        fp = p2.pixelFingerprint(img, { cols: 8, rows: 12, yStartRatio: 0.30 });
        return null;
      }, { timeoutMs: 5000 });
      const digest = Object.assign(p2.frameDigest(f), {
        pixelSha8: fp ? fp.sha8 : null,
        pixelSha256: fp ? fp.sha256 : null,
        sampleCount: fp ? fp.sampleCount : null,
        pixelOk: !!(fp && fp.ok),
        region: fp ? fp.region : null,
        pixelError: fp ? fp.error : null
      });
      frames.push(digest);
      rec.log('frame_fingerprinted', digest);
    }
    const uniqueSha = Array.from(new Set(frames.filter(function (f) { return f.pixelSha256; }).map(function (f) { return f.pixelSha256; })));
    rec.result.frames = frames;
    rec.result.stats = {
      frameCount: frames.length,
      uniquePixelFingerprintCount: uniqueSha.length,
      uniquePixelFingerprint: uniqueSha,
      frameSequence: frames.map(function (f) { return f.seq; }),
      frameIntervalMs: p2.stats(frames.map(function (f) { return f.intervalMs; })),
      getFrameWaitMs: p2.stats(frames.map(function (f) { return f.waitMs; })),
      handlerDurationMs: p2.stats(frames.map(function (f) { return f.handlerMs; })),
      regionExcluded: 'y < 30% 高度的顶部区域（含 Bot.js MCP 浮层动态进度指示与状态栏），其余画面做 8x12 像素网格采样',
      note: '内容像素指纹相同仍得到连续递增 frameSequence；frameSequence 计数的是 nextImage() 新帧事件，不是 SHA 变化次数。'
    };

    const stopRes = await provider.stop();
    rec.result.stopResult = stopRes;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');

    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      countOk: frames.length === FRAME_COUNT,
      seqStrict: frames.every(function (f, idx) { return f.seq === idx + 1; }),
      allFingerprintsOk: frames.every(function (f) { return f.pixelOk === true && f.sampleCount === 96; }),
      contentRepeated: uniqueSha.length === 1,
      sameSession: frames.every(function (f) { return f.sessionId === rec.result.requestResult.sessionId; }),
      diagDelivered: finalDiag.frameStream.deliveredFrameCount === FRAME_COUNT && finalDiag.frameStream.presentedFrameCount === FRAME_COUNT,
      stopOk: stopRes.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      uniquePixelFingerprintCount: uniqueSha.length,
      frameSequence: frames.map(function (f) { return f.seq; }),
      pixelSha8Values: frames.map(function (f) { return f.pixelSha8; }),
      frameIntervalMs: rec.result.stats.frameIntervalMs,
      handlerDurationMs: rec.result.stats.handlerDurationMs,
      note: '整屏 PNG SHA 会受顶部 MCP 浮层动画干扰；本测试用排除浮层后的像素网格指纹验证静止内容重复。'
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
  console.error('T2 fatal', e && e.stack ? e.stack : e);
});