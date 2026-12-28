'use strict';

/**
 * Phase 2B.2.3 — T1：accessibility.takeScreenshot(0) 基础可用性（真实设备实测）。
 * 仅调用 Bot.js 1.0.4 纯 Node 官方 accessibility 模块；不调用 MediaProjection。
 */

const kit = require('./lib/audit_kit');

const rec = kit.createRecorder('t1_basic');
const CALL_TIMEOUT_MS = 10000;

(async function main() {
  let img = null;
  let summary = { classification: 'FAIL' };
  try {
    rec.log('script_start', { note: 'T1 仅验证 accessibility.takeScreenshot(0) API 存在、服务只读可用、单次截图与 Image 释放' });
    const api = kit.checkAccessibilityReadOnly();
    rec.result.apiStateBefore = api;
    rec.log('readonly_accessibility_state', api);

    if (!api.moduleLoaded || api.takeScreenshotType !== 'function') {
      summary = {
        classification: 'FAIL',
        reason: 'accessibility module or takeScreenshot function is unavailable',
        apiExists: false,
        usable: false
      };
      rec.finish(summary);
      return;
    }
    if (api.enabled !== true || api.servicePresent !== true) {
      summary = {
        classification: 'BLOCKED',
        reason: 'accessibility service is not enabled/present (read-only precheck); takeScreenshot not called',
        apiExists: true,
        usable: false,
        apiStateBefore: api
      };
      rec.finish(summary);
      return;
    }

    const acc = require('accessibility');
    const t0 = kit.monoMs();
    let callError = null;
    let timedOut = false;
    try {
      img = await kit.withTimeout(acc.takeScreenshot(0), CALL_TIMEOUT_MS, 'accessibility.takeScreenshot(0)');
    } catch (e) {
      callError = kit.errorSummary(e);
      timedOut = !!(e && e.code === 'AUDIT_TIMEOUT');
    }
    const callMs = kit.monoMs() - t0;
    const imageCheck = kit.validateImage(img);
    const recycle = kit.safeRecycle(img);
    img = null;

    const apiAfter = kit.checkAccessibilityReadOnly();
    rec.result.apiStateAfter = apiAfter;

    const conditions = {
      apiExists: typeof acc.takeScreenshot === 'function',
      serviceReadableBefore: api.enabled === true && api.servicePresent === true,
      promiseResolved: callError === null && !timedOut && imageCheck.notNull,
      notNull: imageCheck.notNull,
      dimensionsPositive: imageCheck.dimensionsValid === true,
      dimensionsReasonable: imageCheck.reasonableSize === true,
      callCompleted: callError === null && !timedOut,
      callNotTimedOut: timedOut === false,
      imageRecycled: recycle.ok === true,
      serviceStillEnabledAfter: apiAfter.enabled === true && apiAfter.servicePresent === true
    };
    const pass = Object.keys(conditions).every(function (k) { return conditions[k] === true; });
    summary = {
      classification: callError && /accessibility service is not enabled|requires Android|android version|securityexception/i.test(callError.message || '') && !pass
        ? 'BLOCKED'
        : (pass ? 'PASS' : 'FAIL'),
      pass: pass,
      apiExists: true,
      usable: pass,
      width: imageCheck.width,
      height: imageCheck.height,
      imageCheck: imageCheck,
      latencyMs: kit.round(callMs),
      callError: callError,
      callTimedOut: timedOut,
      recycle: recycle,
      conditions: conditions,
      note: 'T1 通过只证明 API 当前可用并取得有效单帧；不代表连续稳定性或 PNG 保存复读通过。'
    };
    rec.result.image = {
      width: imageCheck.width,
      height: imageCheck.height,
      latencyMs: kit.round(callMs),
      imageCheck: imageCheck,
      recycle: recycle,
      callError: callError,
      callTimedOut: timedOut
    };
    rec.result.conditions = conditions;
  } catch (e) {
    rec.log('error_main', kit.errorSummary(e));
    summary = { classification: 'FAIL', pass: false, error: kit.errorSummary(e) };
  } finally {
    if (img) {
      const r = kit.safeRecycle(img);
      rec.log('finally_recycle', r);
      img = null;
    }
    rec.finish(summary);
  }
})();