'use strict';

/** Phase 2B.2 T4：并发消费保护；同一 Provider 同时两个消费请求返回明确 CONSUMER_BUSY，不并发操作同一 ScreenCapturer、不重复交付。 */

const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');
const p2 = require('./lib/phase2b2-kit');

const rec = kit.createRecorder('t4_concurrent_consume');

async function expectReject(promise) {
  try { await promise; return { rejected: false, error: null }; }
  catch (e) { return { rejected: true, error: kit.errorSummary(e), rawCode: e && e.code, rawDetails: e && e.details }; }
}

(async function main() {
  rec.log('script_start', { note: 'T4 同一 tick 双消费 + handler 内部重入消费；单消费者立即拒绝 BUSY' });
  let provider = null;
  let summary = { pass: false };
  try {
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.result.requestResult = await p2.authorizeProvider(provider, 15000);
    rec.captureStatus(provider, 'active');

    // 计数包装真实 capturer.nextImage（只记录调用次数，不改变行为）
    const cap = provider._capturer;
    const origNext = cap.nextImage.bind(cap);
    const observed = { nextImageCalls: 0 };
    cap.nextImage = function () { observed.nextImageCalls++; return origNext(); };

    let handlerCalls = 0;
    const handlerLog = [];
    // Scenario A：同一 tick 发起两个 consumeNextFrame
    const first = provider.consumeNextFrame(function (img) {
      handlerCalls++;
      handlerLog.push({ which: 'first', width: img.width, height: img.height });
      return 'first-sync';
    }, { timeoutMs: 5000 });
    const secondPromise = provider.consumeNextFrame(function (img) {
      handlerCalls++;
      handlerLog.push({ which: 'second-should-not-run', width: img.width, height: img.height });
      return 'second-sync';
    }, { timeoutMs: 5000 });
    const secondResult = await expectReject(secondPromise);
    const firstFrame = await first;
    rec.log('scenarioA', { secondRejected: secondResult.rejected, code: secondResult.rawCode, details: secondResult.rawDetails, firstSeq: firstFrame.frameSequence });

    // Scenario B：handler 内部同步重入 consumeNextFrame（同一时刻 handler 正在消费借用 Image）
    let reentrantPromise = null;
    let reentrantObserved = null;
    const outerFrame = await provider.consumeNextFrame(function (img) {
      handlerCalls++;
      handlerLog.push({ which: 'outer', width: img.width, height: img.height });
      reentrantPromise = provider.consumeNextFrame(function (innerImg) {
        handlerCalls++;
        handlerLog.push({ which: 'reentrant-should-not-run', width: innerImg.width, height: innerImg.height });
        return 'inner';
      }, { timeoutMs: 5000 });
      return 'outer-sync';
    }, { timeoutMs: 5000 });
    reentrantObserved = await expectReject(reentrantPromise);
    rec.log('scenarioB', { reentrantRejected: reentrantObserved.rejected, code: reentrantObserved.rawCode, outerSeq: outerFrame.frameSequence });

    const diag = rec.captureDiagnostics(provider, 'afterConcurrent');
    const stopRes = await provider.stop();
    rec.result.stopResult = stopRes;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    rec.result.scenarioA = { secondResult: secondResult, firstFrame: p2.frameDigest(firstFrame) };
    rec.result.scenarioB = { reentrantResult: reentrantObserved, outerFrame: p2.frameDigest(outerFrame) };
    rec.result.observed = {
      capturerNextImageCalls: observed.nextImageCalls,
      handlerCalls: handlerCalls,
      handlerLog: handlerLog,
      frameStreamDiag: diag.frameStream,
      note: '并发请求在调用 nextImage 之前被 SCREEN_CONSUMER_BUSY 拒绝；只有 2 次真实新帧交付 2 个同步 handler。'
    };

    const conditions = {
      authOk: rec.result.requestResult.ok === true,
      secondRejectedBusy: secondResult.rejected === true && secondResult.rawCode === ERROR_CODES.CONSUMER_BUSY &&
        secondResult.rawDetails && secondResult.rawDetails.busyKind === 'consumeNextFrame',
      reentrantRejectedBusy: reentrantObserved.rejected === true && reentrantObserved.rawCode === ERROR_CODES.CONSUMER_BUSY,
      onlyTwoHandlersExecuted: handlerCalls === 2 && handlerLog.length === 2 &&
        handlerLog[0].which === 'first' && handlerLog[1].which === 'outer',
      onlyTwoNextImageCalls: observed.nextImageCalls === 2,
      sequenceTwoFrames: firstFrame.frameSequence === 1 && outerFrame.frameSequence === 2,
      busyRejectCountTwo: diag.frameStream.consumerBusyRejectCount === 2,
      deliveredTwo: diag.frameStream.deliveredFrameCount === 2 && diag.frameStream.consumeSuccessCount === 2 && diag.frameStream.consumeFailureCount === 2,
      noDuplicateDelivery: firstFrame.frameSequence !== outerFrame.frameSequence,
      stopOk: stopRes.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false
    };
    rec.result.conditions = conditions;
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      observed: rec.result.observed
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
  console.error('T4 fatal', e && e.stack ? e.stack : e);
});