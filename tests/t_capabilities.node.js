'use strict';

/** t_capabilities: platform/capabilities.js —— 分类结果检查（不执行任何危险动作） */

const path = require('path');
const { createSuite } = require('./lib/harness');
const { probeCapabilities, LEVELS, normalizeExecResult } = require('../platform/capabilities');

(async () => {
  const s = createSuite('t_capabilities');
  const projectRoot = path.resolve(__dirname, '..');

  // normalizeExecResult 纯函数
  s.check('normalizeExecResult({code:0,stdout:"uid=0(root)",stderr:""})', (() => { const r = normalizeExecResult({ code: 0, stdout: 'uid=0(root)\n', stderr: '' }); return r.code === 0 && r.stdout === 'uid=0(root)' && r.stderr === ''; })());
  s.check('normalizeExecResult 兼容 exitCode/result 字段', (() => { const r = normalizeExecResult({ exitCode: 1, result: 'out', error: 'err' }); return r.code === 1 && r.stdout === 'out' && r.stderr === 'err'; })());
  s.check('normalizeExecResult(null) 不抛错', normalizeExecResult(null).code === null);

  const report = await probeCapabilities({ projectRoot: projectRoot });
  const caps = report.capabilities || {};
  s.check('report.ok === true 且含 capabilities/summary', report.ok === true && typeof caps === 'object' && typeof report.summary === 'object');
  s.check('platform 信息存在（node/v8）', report.platform.node === process.version && typeof report.platform.v8 === 'string', report.platform);

  const names = Object.keys(caps);
  s.check('能力条目数量合理（>= 8）', names.length >= 8, names);

  // 每条能力：status 合法，四个标志位是 boolean 或 null，且与 status 不矛盾
  let badStatus = [];
  let badFlags = [];
  let contradiction = [];
  for (const name of names) {
    const c = caps[name];
    if (LEVELS.indexOf(c.status) < 0) badStatus.push(name + '=' + c.status);
    for (const k of ['moduleAvailable', 'functionAvailable', 'permissionGranted', 'runtimeTested']) {
      if (!(c[k] === true || c[k] === false || c[k] === null)) badFlags.push(name + '.' + k);
    }
    if (c.status === 'RUNTIME_TESTED' && c.runtimeTested !== true) contradiction.push(name);
    if (c.status === 'MODULE_AVAILABLE' && c.moduleAvailable !== true) contradiction.push(name);
    if (typeof c.detail !== 'string' || c.detail.length === 0) contradiction.push(name + ':no-detail');
  }
  s.check('所有能力 status 在 5 个合法值内', badStatus.length === 0, badStatus);
  s.check('所有能力四个标志位为 boolean|null', badFlags.length === 0, badFlags);
  s.check('status 与标志位不矛盾且每条有 detail', contradiction.length === 0, contradiction);

  // 已知事实（MuMu 当前环境）应被正确探测到
  s.check('node_runtime = RUNTIME_TESTED', caps.node_runtime && caps.node_runtime.status === 'RUNTIME_TESTED');
  s.check('filesystem = RUNTIME_TESTED', caps.filesystem && caps.filesystem.status === 'RUNTIME_TESTED', caps.filesystem && caps.filesystem.evidence);
  for (const m of ['accessibility', 'image', 'shell', 'device']) {
    s.check('module_' + m + ' 至少 MODULE_AVAILABLE', caps['module_' + m] && ['MODULE_AVAILABLE', 'FUNCTION_AVAILABLE', 'PERMISSION_GRANTED', 'RUNTIME_TESTED'].indexOf(caps['module_' + m].status) >= 0, caps['module_' + m] && { status: caps['module_' + m].status, detail: caps['module_' + m].detail });
    s.check('module_' + m + ' 未谎报 runtimeTested', caps['module_' + m] && caps['module_' + m].runtimeTested === null);
  }
  s.check('shell_exec = RUNTIME_TESTED（应用身份 id 成功）', caps.shell_exec && caps.shell_exec.status === 'RUNTIME_TESTED', caps.shell_exec && caps.shell_exec.evidence);
  s.check('root 探测结果已记录（本机应为 RUNTIME_TESTED）', caps.root && caps.root.status === 'RUNTIME_TESTED' && /uid=0\(root\)/.test(JSON.stringify(caps.root.evidence)), caps.root && { status: caps.root.status, permissionGranted: caps.root.permissionGranted, detail: caps.root.detail });
  s.check('accessibility_service 已连接（本机应为 RUNTIME_TESTED）', caps.accessibility_service && caps.accessibility_service.status === 'RUNTIME_TESTED', caps.accessibility_service && caps.accessibility_service.evidence);
  s.check('accessibility_actions 未跑动作：runtimeTested=false', caps.accessibility_actions && caps.accessibility_actions.runtimeTested === false && typeof caps.accessibility_actions.detail === 'string', caps.accessibility_actions && caps.accessibility_actions.status);
  s.check('image_processing 未跑读图：runtimeTested=false', caps.image_processing && caps.image_processing.runtimeTested === false, caps.image_processing && caps.image_processing.status);
  s.check('screenshot_root_screencap：ready=true 但 runtimeTested=false（本阶段不截图）', caps.screenshot_root_screencap && caps.screenshot_root_screencap.evidence && caps.screenshot_root_screencap.evidence.ready === true && caps.screenshot_root_screencap.runtimeTested === false, caps.screenshot_root_screencap && caps.screenshot_root_screencap.evidence);
  s.check('media_projection = NOT_TESTED（不探测不调用）', caps.media_projection && caps.media_projection.status === 'NOT_TESTED');
  s.check('report.summary 与各能力 status 一致', names.every((n) => report.summary[n] === caps[n].status));

  s.finish({ summary: report.summary, notes: report.notes, rootEvidence: caps.root && caps.root.evidence, accEvidence: caps.accessibility_service && caps.accessibility_service.evidence });
})();