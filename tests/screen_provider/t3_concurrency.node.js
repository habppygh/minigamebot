'use strict';

/** Phase 2B.1 T3：并发/快速重复 requestPermission 保护，确认只有一个底层请求与 capturer */

const { createScreenProvider, STATES, ERROR_CODES } = require('../../platform/screen-provider');
const kit = require('./lib/device-kit');

const rec = kit.createRecorder('t3_concurrency');

(async function main() {
  rec.log('script_start', { note: 'T3 并发与重复调用保护' });
  let provider = null;
  let summary = { pass: false };
  try {
    const deviceInfo = kit.readDeviceInfo();
    rec.result.deviceInfo = deviceInfo;
    rec.log('foreground', await kit.ensureBotjsForeground(rec));
    provider = createScreenProvider({ logger: rec.providerLogger() });
    rec.captureStatus(provider, 'initial');

    // 同一 tick 连续发起两次请求（不 await 第一次）
    const firstPromise = provider.requestPermission({ timeoutMs: 15000 });
    const secondPromise = provider.requestPermission({ timeoutMs: 15000 });
    let secondError = null;
    let secondResult = null;
    try { secondResult = await secondPromise; } catch (e) { secondError = e; }
    rec.result.secondCall = { rejected: secondError !== null, error: kit.errorSummary(secondError) };
    rec.log('second_call_settled', rec.result.secondCall);

    let firstError = null;
    let firstResult = null;
    try { firstResult = await firstPromise; } catch (e) { firstError = e; }
    rec.result.firstCall = { rejected: firstError !== null, result: firstResult, error: kit.errorSummary(firstError) };
    rec.log('first_call_settled', { result: firstResult, error: kit.errorSummary(firstError) });

    const activeStatus = rec.captureStatus(provider, 'afterFirstResolved');
    const diagAfterFirst = rec.captureDiagnostics(provider, 'afterFirstResolved');

    // ACTIVE 时再次快速请求：不应产生第二个底层请求
    let activeRepeatError = null;
    try { await provider.requestPermission({ timeoutMs: 1000 }); } catch (e) { activeRepeatError = e; }
    rec.result.repeatWhileActive = { rejected: activeRepeatError !== null, error: kit.errorSummary(activeRepeatError) };
    const diagAfterRepeat = rec.captureDiagnostics(provider, 'afterRepeatWhileActive');

    const img = await provider.getFrame({ timeoutMs: 5000 });
    const frameDims = { width: img && img.width, height: img && img.height, widthType: typeof (img && img.width), heightType: typeof (img && img.height) };
    rec.result.frame = frameDims;
    const frameValidDims = !!(img && typeof frameDims.width === 'number' && frameDims.width > 0 && typeof frameDims.height === 'number' && frameDims.height > 0);
    const stopRes = await provider.stop();
    rec.result.stop = stopRes;
    const idleStatus = rec.captureStatus(provider, 'afterStop');
    const finalDiag = rec.captureDiagnostics(provider, 'final');
    // 观察项：stop 之后借用 Image 的字段是否还可读（不作为 T3 通过条件；用于 Image 生命周期文档）
    try {
      rec.result.imageAfterStopProbe = { read: true, width: img && img.width, height: img && img.height };
    } catch (e) {
      rec.result.imageAfterStopProbe = { read: false, error: kit.errorSummary(e) };
    }
    rec.log('image_after_stop_probe', rec.result.imageAfterStopProbe);

    const conditions = {
      secondRejectedPending: secondError !== null && secondResult === null && secondError.code === ERROR_CODES.REQUEST_PENDING && secondError.details && secondError.details.busy === true,
      firstSucceeded: firstError === null && firstResult && firstResult.ok === true && firstResult.state === STATES.ACTIVE,
      activeSingleSession: activeStatus.state === STATES.ACTIVE && activeStatus.hasCapturer === true && activeStatus.isAuthorized === true && activeStatus.sessionId === firstResult.sessionId,
      onlyOneUnderlyingRequest: diagAfterFirst.permissionRequestCount === 1 && diagAfterFirst.activeCapturerSessionCount === 1 && diagAfterFirst.duplicateRequestRejectCount === 1,
      activeRepeatRejected: activeRepeatError !== null && activeRepeatError.code === ERROR_CODES.ALREADY_AUTHORIZED,
      activeRepeatNoNewRequest: diagAfterRepeat.permissionRequestCount === 1 && diagAfterRepeat.duplicateRequestRejectCount === 2,
      frameValidDims: frameValidDims,
      stopOk: stopRes.ok === true && idleStatus.state === STATES.IDLE && idleStatus.hasCapturer === false && finalDiag.activeCapturerSessionCount === 0,
      noErrors: rec.result.errors.length === 0
    };
    summary = {
      pass: Object.keys(conditions).every(function (k) { return conditions[k] === true; }),
      conditions: conditions,
      firstSessionId: firstResult && firstResult.sessionId,
      secondErrorCode: secondError && secondError.code,
      repeatWhileActiveCode: activeRepeatError && activeRepeatError.code,
      finalState: idleStatus.state
    };
  } catch (e) {
    rec.noteError('t3_main', e);
    summary = { pass: false, error: kit.errorSummary(e) };
    try { await kit.emergencyDismissAuthDialog(provider, rec, 5000); } catch (_) {}
  } finally {
    if (provider) {
      try { rec.captureStatus(provider, 'before_finish'); rec.captureDiagnostics(provider, 'before_finish'); } catch (_) {}
    }
    rec.finish(summary);
  }
})();