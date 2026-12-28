'use strict';

/**
 * Phase 2B.2.3 — T5：accessibility 服务只读状态检查与正常 Promise 行为。
 * 不关闭、不修改无障碍服务；若只读检测到服务不可用则报告 BLOCKED 且不调用截图。
 * 服务失效后 Promise 是否 pending 不在当前安全边界内验证，明确记录 UNKNOWN。
 */

const kit = require('./lib/audit_kit');

const rec = kit.createRecorder('t5_service_state');
const CALL_TIMEOUT_MS = 10000;

(async function main() {
  let img = null;
  let summary = { classification: 'FAIL' };
  try {
    rec.log('script_start', { note: 'T5 只读检查 accessibility.enabled/service；服务可用时仅做一次正常 takeScreenshot；不主动关闭服务' });
    const apiBefore = kit.checkAccessibilityReadOnly();
    rec.result.apiStateBefore = apiBefore;
    rec.log('readonly_state_before', apiBefore);

    const moduleAndApiOk = apiBefore.moduleLoaded === true && apiBefore.takeScreenshotType === 'function';
    if (!moduleAndApiOk) {
      summary = {
        classification: 'FAIL',
        reason: 'accessibility module or takeScreenshot API unavailable',
        readOnlyCheckWorks: false,
        apiStateBefore: apiBefore
      };
      rec.finish(summary);
      return;
    }

    if (apiBefore.enabled !== true || apiBefore.servicePresent !== true) {
      // 安全可控的 BLOCKED 分支：不修改任何系统设置、不尝试启用/关闭服务。
      summary = {
        classification: 'BLOCKED',
        pass: false,
        blockedReported: true,
        systemStateModified: false,
        reason: 'accessibility service unavailable via read-only check; screenshot not called',
        readOnlyCheckWorks: true,
        apiStateBefore: apiBefore,
        unavailableCaseTriggered: true,
        unavailableBlockedReporting: 'PASS',
        normalPromiseResolve: 'BLOCKED',
        serviceFailurePromiseBehavior: 'UNKNOWN',
        note: '无障碍服务当前不可用：只读检查成功识别并报告 BLOCKED，未修改任何系统状态；正常截图 Promise 与连续调用无法测试，记为 BLOCKED/NOT TESTED；服务失效后 Promise 是否 pending 记为 UNKNOWN。'
      };
      rec.finish(summary);
      return;
    }

    const acc = require('accessibility');
    const t0 = kit.monoMs();
    let callError = null;
    let timedOut = false;
    try {
      img = await kit.withTimeout(acc.takeScreenshot(0), CALL_TIMEOUT_MS, 'T5 takeScreenshot(0)');
    } catch (e) {
      callError = kit.errorSummary(e);
      timedOut = !!(e && e.code === 'AUDIT_TIMEOUT');
    }
    const latencyMs = kit.monoMs() - t0;
    const imageCheck = kit.validateImage(img);
    const recycle = kit.safeRecycle(img);
    img = null;
    const apiAfter = kit.checkAccessibilityReadOnly();
    rec.result.apiStateAfter = apiAfter;
    rec.result.image = { imageCheck: imageCheck, recycle: recycle, callError: callError, callTimedOut: timedOut, latencyMs: kit.round(latencyMs) };

    const conditions = {
      readOnlyCheckWorks: apiBefore.moduleLoaded === true && apiBefore.takeScreenshotType === 'function' && apiBefore.enabled === true && apiBefore.servicePresent === true,
      normalPromiseResolved: callError === null && !timedOut && imageCheck.notNull === true,
      imageValid: imageCheck.reasonableSize === true,
      imageRecycled: recycle.ok === true,
      serviceStillEnabledAfter: apiAfter.enabled === true && apiAfter.servicePresent === true
    };
    const pass = Object.keys(conditions).every(function (k) { return conditions[k] === true; });
    summary = {
      classification: pass ? 'PASS' : 'FAIL',
      pass: pass,
      readOnlyCheckWorks: true,
      readOnlyCheckMethod: ['accessibility.enabled', 'accessibility.service'],
      normalPromiseResolved: callError === null && !timedOut,
      callError: callError,
      callTimedOut: timedOut,
      latencyMs: kit.round(latencyMs),
      width: imageCheck.width,
      height: imageCheck.height,
      recycle: recycle,
      conditions: conditions,
      unavailableCaseTriggered: false,
      unavailableCaseWithReadOnlyBlocked: 'NOT_TESTED (service is currently enabled; cannot disable per task boundary)',
      unavailableBranchImplemented: true,
      systemStateModified: false,
      serviceFailurePromiseBehavior: 'UNKNOWN',
      note: '当前无障碍服务可用，因此“服务不可用→报告 BLOCKED”的安全分支未触发，记为 NOT_TESTED；服务失效后 Promise 是否 pending 未验证，记为 UNKNOWN。'
    };
    rec.result.conditions = conditions;
  } catch (e) {
    rec.log('error_main', kit.errorSummary(e));
    summary = { classification: 'FAIL', pass: false, error: kit.errorSummary(e), serviceFailurePromiseBehavior: 'UNKNOWN' };
  } finally {
    if (img) {
      const r = kit.safeRecycle(img);
      rec.log('finally_recycle', r);
      img = null;
    }
    rec.finish(summary);
  }
})();