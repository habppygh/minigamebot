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
  s.check('media_projection：本探测不调用，status=NOT_TESTED 且 detail/evidence 指向 Phase 2B.1 实测报告', caps.media_projection && caps.media_projection.status === 'NOT_TESTED' && caps.media_projection.runtimeTested === null && caps.media_projection.evidence && caps.media_projection.evidence.probeExecuted === false && /Phase 2B\.1/.test(caps.media_projection.detail || '') && /reports\/phase-2b-1-screen-provider\.md/.test(caps.media_projection.detail || ''), caps.media_projection);
  s.check('report.summary 与各能力 status 一致', names.every((n) => report.summary[n] === caps[n].status));

  // ------------------------------------------------------------------
  // 审核修正项 1：probeRoot 配置真正生效（用注入模块替身验证调用记录）
  // ------------------------------------------------------------------
  function makeFakeShell(opts) {
    const o = opts || {};
    const calls = [];
    const shell = {
      calls: calls,
      exec: async (cmd, execOpts) => {
        calls.push({ fn: 'exec', cmd: cmd, execOpts: execOpts || null });
        if (execOpts && execOpts.root) return { code: 0, stdout: 'uid=0(root) gid=0(root)\n', stderr: '' };
        return { code: 0, stdout: 'uid=10052(u0_a52) gid=10052\n', stderr: '' };
      },
      checkAccess: async (perm) => {
        calls.push({ fn: 'checkAccess', perm: perm });
        return o.granted !== false;
      },
      isRootAvailable: async () => {
        calls.push({ fn: 'isRootAvailable' });
        return o.granted !== false;
      }
    };
    return shell;
  }
  function makeFakeImage(exportsList, opts) {
    const o = opts || {};
    const image = {};
    exportsList.forEach(function (k) { image[k] = function () {}; });
    if (o.readImageSync !== undefined) {
      if (o.readImageSync === null) delete image.readImageSync;
      else image.readImageSync = function () {};
    }
    return image;
  }
  const fakeA11y = {};
  const fakeDevice = {};
  const ALL_IMAGE_EXPORTS = ['readImageSync', 'readImage', 'findColorSync', 'findImageSync', 'matchTemplateSync'];

  // 1a. probeRoot: false —— 禁止调用 checkAccess / isRootAvailable / root id
  const shellOff = makeFakeShell();
  const reportOff = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: false,
    modules: { shell: shellOff, image: makeFakeImage(ALL_IMAGE_EXPORTS), accessibility: fakeA11y, device: fakeDevice }
  });
  const callsOff = shellOff.calls;
  const offCheckAccess = callsOff.filter(function (c) { return c.fn === 'checkAccess'; });
  const offIsRoot = callsOff.filter(function (c) { return c.fn === 'isRootAvailable'; });
  const offRootExec = callsOff.filter(function (c) { return c.fn === 'exec' && c.execOpts && c.execOpts.root === true; });
  const offPlainExec = callsOff.filter(function (c) { return c.fn === 'exec' && !(c.execOpts && c.execOpts.root === true); });
  s.check('probeRoot=false：未调用 shell.checkAccess', offCheckAccess.length === 0, callsOff);
  s.check('probeRoot=false：未调用 shell.isRootAvailable', offIsRoot.length === 0, callsOff);
  s.check('probeRoot=false：未执行 root 身份 id（exec 无 root:true）', offRootExec.length === 0, callsOff);
  s.check('probeRoot=false：仍执行普通身份 shell.exec("id") 探测 shell_exec', offPlainExec.length === 1 && offPlainExec[0].cmd === 'id', callsOff);
  s.check('probeRoot=false：root 状态明确为未探测（NOT_TESTED，permissionGranted/runtimeTested=null）',
    reportOff.capabilities.root.status === 'NOT_TESTED' && reportOff.capabilities.root.permissionGranted === null && reportOff.capabilities.root.runtimeTested === null,
    reportOff.capabilities.root);
  s.check('probeRoot=false：root.detail 说明已禁用，不伪装成无 root',
    /probeRoot=false/.test(reportOff.capabilities.root.detail) && reportOff.capabilities.root.evidence && reportOff.capabilities.root.evidence.skipped === true,
    { detail: reportOff.capabilities.root.detail, evidence: reportOff.capabilities.root.evidence });
  s.check('probeRoot=false：notes 记录跳过 root 探测', Array.isArray(reportOff.notes) && reportOff.notes.some(function (n) { return /probeRoot=false/.test(n); }), reportOff.notes);
  s.check('probeRoot=false：截图前提 ready=false 且指出 root 未探测',
    reportOff.capabilities.screenshot_root_screencap.evidence.ready === false &&
    reportOff.capabilities.screenshot_root_screencap.evidence.missingChecks.some(function (m) { return /probeRoot=false/.test(m); }),
    reportOff.capabilities.screenshot_root_screencap.evidence);

  // 1b. probeRoot: true —— 保留原有逻辑；checkAccess===true 才执行 root id
  const shellOn = makeFakeShell();
  const reportOn = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: true,
    modules: { shell: shellOn, image: makeFakeImage(ALL_IMAGE_EXPORTS), accessibility: fakeA11y, device: fakeDevice }
  });
  const callsOn = shellOn.calls;
  s.check('probeRoot=true：调用了 checkAccess("root") 与 isRootAvailable',
    callsOn.some(function (c) { return c.fn === 'checkAccess' && c.perm === 'root'; }) &&
    callsOn.some(function (c) { return c.fn === 'isRootAvailable'; }), callsOn);
  s.check('probeRoot=true 且 checkAccess=true：执行了 root 身份 id',
    callsOn.some(function (c) { return c.fn === 'exec' && c.execOpts && c.execOpts.root === true; }), callsOn);
  s.check('probeRoot=true 且 checkAccess=true：root = RUNTIME_TESTED',
    reportOn.capabilities.root.status === 'RUNTIME_TESTED' && reportOn.capabilities.root.runtimeTested === true, reportOn.capabilities.root);

  // 1c. probeRoot=true 但 checkAccess=false：不执行 root id（原有安全原则）
  const shellDenied = makeFakeShell({ granted: false });
  const reportDenied = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: true,
    modules: { shell: shellDenied, image: makeFakeImage(ALL_IMAGE_EXPORTS), accessibility: fakeA11y, device: fakeDevice }
  });
  s.check('probeRoot=true 且 checkAccess=false：未执行 root 身份 id',
    shellDenied.calls.filter(function (c) { return c.fn === 'exec' && c.execOpts && c.execOpts.root === true; }).length === 0, shellDenied.calls);
  s.check('probeRoot=true 且 checkAccess=false：root 不标记为 RUNTIME_TESTED',
    reportDenied.capabilities.root.runtimeTested === false && reportDenied.capabilities.root.permissionGranted === false && reportDenied.capabilities.root.status !== 'RUNTIME_TESTED',
    reportDenied.capabilities.root);

  // 1d. 默认参数（不传 probeRoot）：保持默认允许探测
  const shellDefault = makeFakeShell();
  const reportDefault = await probeCapabilities({
    projectRoot: projectRoot,
    modules: { shell: shellDefault, image: makeFakeImage(ALL_IMAGE_EXPORTS), accessibility: fakeA11y, device: fakeDevice }
  });
  s.check('不传 probeRoot：默认允许探测（调用 checkAccess 且 root RUNTIME_TESTED）',
    shellDefault.calls.some(function (c) { return c.fn === 'checkAccess' && c.perm === 'root'; }) &&
    reportDefault.capabilities.root.status === 'RUNTIME_TESTED',
    { root: reportDefault.capabilities.root.status, calls: shellDefault.calls });

  // ------------------------------------------------------------------
  // 审核修正项 2：截图前提必须明确验证 image.readImageSync；image_processing 准确表达检查范围
  // ------------------------------------------------------------------
  // 2a. image 模块存在且五个关键导出齐全（含 readImageSync）
  const shellImgOk = makeFakeShell();
  const reportImgOk = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: true,
    modules: { shell: shellImgOk, image: makeFakeImage(ALL_IMAGE_EXPORTS), accessibility: fakeA11y, device: fakeDevice }
  });
  const imgOkCaps = reportImgOk.capabilities;
  s.check('image 齐全：image_processing = FUNCTION_AVAILABLE 且 runtimeTested=false（未运行读图）',
    imgOkCaps.image_processing.status === 'FUNCTION_AVAILABLE' && imgOkCaps.image_processing.runtimeTested === false,
    imgOkCaps.image_processing);
  s.check('image 齐全：image_processing.evidence 列出 checked/present/missing（missing 为空）',
    imgOkCaps.image_processing.evidence.missingExports.length === 0 &&
    imgOkCaps.image_processing.evidence.presentExports.length === 5 &&
    imgOkCaps.image_processing.evidence.checkedExports.length === 5,
    imgOkCaps.image_processing.evidence);
  s.check('image 齐全且 shell/root 就绪：截图前提 ready=true 且 checks.imageReadImageSync=true',
    imgOkCaps.screenshot_root_screencap.evidence.ready === true &&
    imgOkCaps.screenshot_root_screencap.evidence.checks.imageReadImageSync === true &&
    imgOkCaps.screenshot_root_screencap.runtimeTested === false,
    imgOkCaps.screenshot_root_screencap.evidence);

  // 2b. image 模块存在但缺少 readImageSync（其余 4 个导出仍在）
  const shellImgNoRead = makeFakeShell();
  const reportImgNoRead = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: true,
    modules: { shell: shellImgNoRead, image: makeFakeImage(ALL_IMAGE_EXPORTS, { readImageSync: null }), accessibility: fakeA11y, device: fakeDevice }
  });
  const noReadCaps = reportImgNoRead.capabilities;
  s.check('缺 readImageSync：截图前提 ready=false', noReadCaps.screenshot_root_screencap.evidence.ready === false, noReadCaps.screenshot_root_screencap.evidence);
  s.check('缺 readImageSync：missingChecks 明确含 image.readImageSync',
    noReadCaps.screenshot_root_screencap.evidence.missingChecks.indexOf('image.readImageSync') >= 0,
    noReadCaps.screenshot_root_screencap.evidence.missingChecks);
  s.check('缺 readImageSync：checks.imageReadImageSync=false 且 detail 指出缺少 image.readImageSync',
    noReadCaps.screenshot_root_screencap.evidence.checks.imageReadImageSync === false &&
    /image\.readImageSync/.test(noReadCaps.screenshot_root_screencap.detail),
    noReadCaps.screenshot_root_screencap.detail);
  s.check('缺 readImageSync：image_processing 不标 FUNCTION_AVAILABLE（moduleAvailable=true, functionAvailable=false）',
    noReadCaps.image_processing.moduleAvailable === true && noReadCaps.image_processing.functionAvailable === false &&
    noReadCaps.image_processing.status === 'MODULE_AVAILABLE' &&
    noReadCaps.image_processing.evidence.missingExports.indexOf('readImageSync') >= 0,
    noReadCaps.image_processing);

  // 2c. 仅有 readImageSync（其余缺失）：截图前提可 ready，但 image_processing 仍准确标为 MODULE_AVAILABLE
  const reportImgOnlyRead = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: true,
    modules: { shell: makeFakeShell(), image: makeFakeImage(['readImageSync']), accessibility: fakeA11y, device: fakeDevice }
  });
  s.check('仅 readImageSync 存在：截图前提只依赖 imageReadImageSync → ready=true，但 image_processing 仍为 MODULE_AVAILABLE',
    reportImgOnlyRead.capabilities.screenshot_root_screencap.evidence.ready === true &&
    reportImgOnlyRead.capabilities.screenshot_root_screencap.evidence.checks.imageReadImageSync === true &&
    reportImgOnlyRead.capabilities.image_processing.status === 'MODULE_AVAILABLE' &&
    reportImgOnlyRead.capabilities.image_processing.evidence.missingExports.length === 4,
    { shot: reportImgOnlyRead.capabilities.screenshot_root_screencap.evidence, img: reportImgOnlyRead.capabilities.image_processing.evidence });

  // 2d. image 模块不存在（require 失败）
  const reportImgMissing = await probeCapabilities({
    projectRoot: projectRoot,
    probeRoot: true,
    modules: { shell: makeFakeShell(), image: null, accessibility: fakeA11y, device: fakeDevice }
  });
  const imgMissingCaps = reportImgMissing.capabilities;
  s.check('image 模块不可用：module_image.moduleAvailable=false',
    imgMissingCaps.module_image.moduleAvailable === false, imgMissingCaps.module_image);
  s.check('image 模块不可用：image_processing.moduleAvailable=false 且 detail 说明未检查',
    imgMissingCaps.image_processing.moduleAvailable === false && /image 模块不可用/.test(imgMissingCaps.image_processing.detail),
    imgMissingCaps.image_processing);
  s.check('image 模块不可用：截图前提 ready=false，missingChecks 含 image 模块',
    imgMissingCaps.screenshot_root_screencap.evidence.ready === false &&
    imgMissingCaps.screenshot_root_screencap.evidence.missingChecks.indexOf('image 模块') >= 0 &&
    imgMissingCaps.screenshot_root_screencap.evidence.checks.imageModule === false &&
    imgMissingCaps.screenshot_root_screencap.evidence.checks.imageReadImageSync === false,
    imgMissingCaps.screenshot_root_screencap.evidence);

  s.finish({
    summary: report.summary,
    notes: report.notes,
    rootEvidence: caps.root && caps.root.evidence,
    accEvidence: caps.accessibility_service && caps.accessibility_service.evidence,
    imageEvidence: caps.image_processing && caps.image_processing.evidence,
    screenshotEvidence: caps.screenshot_root_screencap && caps.screenshot_root_screencap.evidence,
    auditFixEvidence: {
      probeRootFalseCalls: callsOff,
      probeRootFalseRoot: reportOff.capabilities.root,
      probeRootFalseShot: reportOff.capabilities.screenshot_root_screencap.evidence,
      missingReadImageSyncShot: noReadCaps.screenshot_root_screencap.evidence,
      missingReadImageSyncImage: noReadCaps.image_processing,
      imageMissingShot: imgMissingCaps.screenshot_root_screencap.evidence
    }
  });
})();