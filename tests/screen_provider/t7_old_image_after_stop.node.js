'use strict';

/** Phase 2B.2 T7：stop 后旧 Image 行为；记录宽高/读取失效方式，不把失效当资源释放充分证据；Provider 不再交付旧会话图像。 */

const fs = require('fs');
const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t7_old_image_after_stop');
const TEMP_PNG = p2.TEMP_PNG;

async function expectReject(promise) {
  try { await promise; return { rejected: false, error: null, rawCode: null, rawDetails: null }; }
  catch (e) { return { rejected: true, error: kit.errorSummary(e), rawCode: e && e.code, rawDetails: e && e.details }; }
}

function tryRead(label, fn) {
  try { return { label: label, ok: true, value: fn(), error: null }; }
  catch (e) { return { label: label, ok: false, value: null, error: kit.errorSummary(e) }; }
}

(async function main() {
  rec.log('script_start', { note: 'T7 故意在测试中保存借用 Image 引用，stop 后探测读取行为；这是契约违约测试，不是正式用法' });
  let provider = null;
  let summary = { pass: false };
  try {
    // eslint-disable-next-line global-require
    const image = require('image');
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');

    let oldImg = null;
    let inHandler = null;
    const firstFrame = await provider.consumeNextFrame(function (img) {
      oldImg = img; // 仅为 T7 测试故意保留借用引用（正式契约禁止）
      inHandler = {
        width: img.width,
        height: img.height,
        ownKeys: Object.keys(img),
        protoKeys: Object.keys(Object.getPrototypeOf(img) || {})
      };
      return null;
    }, { timeoutMs: 5000 });
    rec.result.inHandler = inHandler;
    rec.result.firstFrame = p2.frameDigest(firstFrame);

    const stopResult = await provider.stop();
    const afterStopStatus = rec.captureStatus(provider, 'afterStop');
    const diagAfterStop = rec.captureDiagnostics(provider, 'afterStop');

    // stop 后读取旧 Image：逐项记录行为（不把可读/不可读当作资源释放证据）
    const widthRead = tryRead('oldImg.width', function () { return oldImg.width; });
    const heightRead = tryRead('oldImg.height', function () { return oldImg.height; });
    const matRead = tryRead('oldImg.mat', function () { return oldImg.mat === null ? null : typeof oldImg.mat; });
    const c4matRead = tryRead('oldImg.c4mat', function () { const v = oldImg.c4mat; return v === null ? null : typeof v; });
    const writeRead = tryRead('image.writeImageSync(oldImg, tempPng, 100)', function () {
      if (fs.existsSync(TEMP_PNG)) fs.unlinkSync(TEMP_PNG);
      image.writeImageSync(oldImg, TEMP_PNG, 100);
      const st = fs.statSync(TEMP_PNG);
      return { bytes: st.size, exists: true };
    });
    let writeSha8 = null;
    if (writeRead.ok && fs.existsSync(TEMP_PNG)) {
      try {
        // eslint-disable-next-line global-require
        const crypto = require('crypto');
        writeSha8 = crypto.createHash('sha256').update(fs.readFileSync(TEMP_PNG)).digest('hex').slice(0, 8);
      } catch (_) {}
    }
    rec.cleanupTemp(TEMP_PNG);
    const recycleFnType = tryRead('typeof oldImg.recycle', function () { return typeof oldImg.recycle; });

    // stop 后 Provider 不得再交付旧会话图像
    const getAfter = await expectReject(provider.getFrame({ timeoutMs: 200 }));
    let extraHandlerCalls = 0;
    const consumeAfter = await expectReject(provider.consumeNextFrame(function () { extraHandlerCalls++; return 'must-not-run'; }, { timeoutMs: 200 }));
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    const finalStatus = rec.captureStatus(provider, 'final');

    rec.result.oldImageAfterStop = {
      widthRead: widthRead,
      heightRead: heightRead,
      matRead: matRead,
      c4matRead: c4matRead,
      writeRead: writeRead,
      writeSha8: writeSha8,
      recycleFnType: recycleFnType,
      note: 'stop 后旧 Image 可能仍可读或返回陈旧数据/抛错；无论哪种都只是一次行为观察，不能证明原生 Image/Mat/Bitmap 已释放。Provider 不再对外交付旧会话 Image。'
    };
    rec.result.providerAfterStop = {
      getFrame: { rejected: getAfter.rejected, code: getAfter.rawCode, details: getAfter.rawDetails },
      consumeNextFrame: { rejected: consumeAfter.rejected, code: consumeAfter.rawCode, details: consumeAfter.rawDetails },
      extraHandlerCalls: extraHandlerCalls
    };
    rec.result.observation = {
      oldImageReadableViaWidthAfterStop: widthRead.ok,
      oldImageWritableToPngAfterStop: writeRead.ok,
      oldImageRecycleCallable: recycleFnType.ok && recycleFnType.value === 'function',
      resourceReleaseNotProven: true,
      readBehaviorRecorded: true
    };

    const oldImageReleasedClaim = false;
    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      inHandlerReadable: inHandler.width === 720 && inHandler.height === 1280,
      stopOk: stopResult.ok === true && afterStopStatus.state === STATES.IDLE && afterStopStatus.hasCapturer === false,
      postStopReadBehaviorRecorded: widthRead.ok || heightRead.ok || widthRead.error !== null || heightRead.error !== null,
      writeAttemptRecorded: writeRead.ok === true || writeRead.error !== null,
      noReleaseClaim: oldImageReleasedClaim === false && rec.result.observation.resourceReleaseNotProven === true,
      providerRefusesGetFrame: getAfter.rejected === true && getAfter.rawCode === ERROR_CODES.NOT_AUTHORIZED,
      providerRefusesConsume: consumeAfter.rejected === true && consumeAfter.rawCode === ERROR_CODES.NOT_AUTHORIZED && extraHandlerCalls === 0,
      deliveredCountUnchanged: finalDiag.frameStream.deliveredFrameCount === 1 && finalDiag.frameStream.presentedFrameCount === 1,
      finalIdle: finalStatus.state === STATES.IDLE && finalStatus.hasCapturer === false && finalStatus.sessionId === null
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      oldImageReadableViaWidthAfterStop: widthRead.ok,
      oldImageWritableToPngAfterStop: writeRead.ok,
      widthRead: widthRead,
      heightRead: heightRead,
      writeRead: writeRead,
      note: 'T7 重点验证 Provider 不再交付旧会话 Image；旧 Image 失效/可读行为仅记录，不等同资源释放证明。'
    };
  } catch (e) {
    rec.noteError('main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
  } finally {
    rec.cleanupTemp(TEMP_PNG);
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
  console.error('T7 fatal', e && e.stack ? e.stack : e);
});