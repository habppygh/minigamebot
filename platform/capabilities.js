'use strict';

/**
 * MiniGameBot - platform/capabilities.js
 * 运行时能力探测（只读 + 无副作用的检查）：
 *   - 不执行截图、点击、滑动等动作；
 *   - 不调用 MediaProjection；不触发系统授权弹窗；
 *   - root 检查只在 checkAccess('root') 已为 true 时才执行 `id`（root:true），避免弹授权框。
 *
 * 能力等级（从低到高）：
 *   NOT_TESTED < MODULE_AVAILABLE < FUNCTION_AVAILABLE < PERMISSION_GRANTED < RUNTIME_TESTED
 * 每个能力同时给出 moduleAvailable / functionAvailable / permissionGranted / runtimeTested 四个布尔（未知为 null），
 * 以及 detail / evidence，避免把 "require 成功" 当成 "功能可用"。
 */

const fs = require('fs');
const path = require('path');
const { isFunction, safeJoin } = require('../core/utils');

const LEVELS = Object.freeze([
  'NOT_TESTED',
  'MODULE_AVAILABLE',
  'FUNCTION_AVAILABLE',
  'PERMISSION_GRANTED',
  'RUNTIME_TESTED'
]);

const PROBE_MODULES = ['accessibility', 'image', 'shell', 'device'];

function errText(e) {
  return e && e.message ? e.message : String(e);
}

/**
 * 生成一条能力条目。
 * @param {object} input {moduleAvailable, functionAvailable, permissionGranted, runtimeTested, detail, evidence}
 */
function makeEntry(input) {
  const i = input || {};
  const b = (v) => (v === true ? true : (v === false ? false : null));
  const moduleAvailable = b(i.moduleAvailable);
  const functionAvailable = b(i.functionAvailable);
  const permissionGranted = b(i.permissionGranted);
  const runtimeTested = b(i.runtimeTested);
  let status = 'NOT_TESTED';
  if (runtimeTested === true) status = 'RUNTIME_TESTED';
  else if (permissionGranted === true) status = 'PERMISSION_GRANTED';
  else if (functionAvailable === true) status = 'FUNCTION_AVAILABLE';
  else if (moduleAvailable === true) status = 'MODULE_AVAILABLE';
  return {
    status,
    moduleAvailable,
    functionAvailable,
    permissionGranted,
    runtimeTested,
    detail: typeof i.detail === 'string' ? i.detail : '',
    evidence: i.evidence === undefined ? null : i.evidence
  };
}

/** 把 shell.exec 返回规整为 {code, stdout, stderr}（不同版本可能字段略有差异，做兼容） */
function normalizeExecResult(result) {
  if (result === null || result === undefined) return { code: null, stdout: '', stderr: '', rawType: typeof result };
  if (typeof result === 'string') return { code: 0, stdout: result, stderr: '', rawType: 'string' };
  if (typeof result === 'object') {
    const code = typeof result.code === 'number' ? result.code : (typeof result.exitCode === 'number' ? result.exitCode : null);
    const stdout = typeof result.stdout === 'string' ? result.stdout : (typeof result.result === 'string' ? result.result : '');
    const stderr = typeof result.stderr === 'string' ? result.stderr : (typeof result.error === 'string' ? result.error : '');
    return { code, stdout: String(stdout).trim(), stderr: String(stderr).trim(), rawType: 'object' };
  }
  return { code: null, stdout: '', stderr: '', rawType: typeof result };
}

function accessFlag(result) {
  if (result === true) return true;
  if (result && typeof result === 'object') {
    if (typeof result.root === 'boolean') return result.root;
    if (typeof result.granted === 'boolean') return result.granted;
  }
  return false;
}

/** 加载被探测模块：优先使用测试注入的替身（值为 null/undefined 视为模块不可用），否则 require(name) */
function loadProbeModule(name, overrides) {
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, name)) {
    const injected = overrides[name];
    if (injected === null || injected === undefined) {
      throw new Error('injected: module "' + name + '" unavailable');
    }
    return injected;
  }
  // eslint-disable-next-line global-require
  return require(name);
}

/**
 * 探测当前环境能力。
 * @param {object} [options]
 * @param {object} [options.logger]      可选 logger
 * @param {string} [options.projectRoot] 项目根目录（用于文件系统探测）
 * @param {object} [options.config]      可选 Config
 * @param {boolean} [options.probeRoot=true] 显式 false 时跳过一切 root 探测（不调用 checkAccess / isRootAvailable / root id）
 * @param {object} [options.modules]     仅测试用：按模块名注入替身（值为 null 表示该模块不可用）
 * @returns {Promise<object>}
 */
async function probeCapabilities(options) {
  const opts = options || {};
  const logger = opts.logger || null;
  const projectRoot = opts.projectRoot ? path.resolve(opts.projectRoot) : path.resolve(__dirname, '..');
  const log = (msg, extra) => { if (logger && typeof logger.debug === 'function') logger.debug('[capabilities] ' + msg, extra); };
  // probeRoot 默认允许探测；显式 false 时跳过一切 root 检查（不调用 checkAccess/isRootAvailable/root id）
  const probeRoot = opts.probeRoot !== false;
  // 测试可注入模块替身（仅用于测试；生产不传，按名字 require）
  const moduleOverrides = opts.modules && typeof opts.modules === 'object' ? opts.modules : null;

  const report = {
    ok: true,
    probedAt: new Date().toISOString(),
    platform: {
      node: process.version,
      v8: process.versions && process.versions.v8 ? process.versions.v8 : null,
      arch: process.arch || null,
      platform: process.platform || null,
      pid: process.pid
    },
    capabilities: {},
    notes: []
  };
  const caps = report.capabilities;

  // ---------- 1. Node.js 基础环境 ----------
  caps.node_runtime = makeEntry({
    runtimeTested: typeof process.version === 'string' && !!process.versions,
    detail: 'Node ' + process.version + ' / V8 ' + (report.platform.v8 || 'unknown'),
    evidence: { node: process.version, v8: report.platform.v8, arch: report.platform.arch }
  });

  // ---------- 2. require 各模块（只确认可 require + 导出存在，不当作功能可用） ----------
  const modules = {};
  for (const name of PROBE_MODULES) {
    try {
      // eslint-disable-next-line global-require
      const mod = loadProbeModule(name, moduleOverrides);
      const keys = mod && (typeof mod === 'object' || typeof mod === 'function') ? Object.keys(mod) : [];
      modules[name] = { ok: true, exports: mod, keys };
      caps['module_' + name] = makeEntry({
        moduleAvailable: true,
        functionAvailable: null,
        runtimeTested: null,
        detail: 'require("' + name + '") 成功，导出 ' + keys.length + ' 项；仅确认模块可加载，未据此判定功能可用',
        evidence: { exportCount: keys.length }
      });
    } catch (e) {
      modules[name] = { ok: false, error: errText(e) };
      caps['module_' + name] = makeEntry({
        moduleAvailable: false,
        detail: 'require("' + name + '") 失败: ' + errText(e)
      });
    }
  }

  // ---------- 3. 文件系统（在项目 logs 目录里写→读→删临时文件） ----------
  try {
    const probeDir = safeJoin(projectRoot, 'logs');
    fs.mkdirSync(probeDir, { recursive: true });
    const probeFile = safeJoin(probeDir, '.fs-probe-' + process.pid + '-' + Date.now() + '.tmp');
    const payload = 'minigamebot-fs-probe';
    fs.writeFileSync(probeFile, payload, 'utf8');
    const back = fs.readFileSync(probeFile, 'utf8');
    fs.unlinkSync(probeFile);
    const gone = !fs.existsSync(probeFile);
    const ok = back === payload && gone;
    caps.filesystem = makeEntry({
      moduleAvailable: true,
      functionAvailable: true,
      runtimeTested: ok,
      detail: ok ? 'write/read/delete 临时文件成功（项目 logs 目录）' : '写入或读回不一致 / 删除失败',
      evidence: { dir: probeDir, readBackEqual: back === payload, deleted: gone }
    });
  } catch (e) {
    caps.filesystem = makeEntry({
      moduleAvailable: true,
      functionAvailable: true,
      runtimeTested: false,
      detail: '文件系统探测失败: ' + errText(e)
    });
  }

  // ---------- 4. shell.exec（普通身份 id，只读无副作用） ----------
  const shellMod = modules.shell && modules.shell.ok ? modules.shell.exports : null;
  if (shellMod) {
    let defaultExec = null;
    let defaultErr = null;
    try {
      defaultExec = normalizeExecResult(await shellMod.exec('id'));
    } catch (e) {
      defaultErr = errText(e);
    }
    const defaultOk = !!(defaultExec && defaultExec.code === 0 && /uid=\d+/.test(defaultExec.stdout || ''));
    caps.shell_exec = makeEntry({
      moduleAvailable: true,
      functionAvailable: isFunction(shellMod.exec),
      permissionGranted: defaultOk,
      runtimeTested: defaultOk,
      detail: defaultOk ? 'shell.exec("id") 成功（应用身份）' : ('shell.exec("id") 未通过: ' + (defaultErr || (defaultExec && defaultExec.stderr) || 'unknown')),
      evidence: defaultExec || { error: defaultErr }
    });

    // ---------- 5. root 权限 ----------
    if (!probeRoot) {
      // 配置禁用：不得调用 checkAccess('root') / isRootAvailable() / root 身份 id，
      // 也不得把结果伪装成“已检测为无 root”；标记为未探测/已禁用。
      caps.root = makeEntry({
        moduleAvailable: null,
        functionAvailable: null,
        permissionGranted: null,
        runtimeTested: null,
        detail: 'root 探测已禁用（probeRoot=false）：未调用 checkAccess("root")、isRootAvailable() 或 root 身份 id，状态为未探测',
        evidence: { skipped: true, reason: 'probeRoot=false', inspected: false }
      });
      report.notes.push('root: probeRoot=false，已跳过 root 探测（未调用 checkAccess / isRootAvailable / root exec）');
    } else {
      let checkRoot = null;
      let rootAvailable = null;
      const rootProbeErrors = [];
      try { checkRoot = await shellMod.checkAccess('root'); } catch (e) { rootProbeErrors.push('checkAccess("root"): ' + errText(e)); }
      try { rootAvailable = await shellMod.isRootAvailable(); } catch (e) { rootProbeErrors.push('isRootAvailable(): ' + errText(e)); }
      const grantedFlag = accessFlag(checkRoot);
      let rootId = null;
      let rootIdErr = null;
      if (grantedFlag) {
        // 只有 checkAccess('root') 已为 true 才跑 id，避免在未授权设备上弹超级用户授权框
        try {
          rootId = normalizeExecResult(await shellMod.exec('id', { root: true }));
        } catch (e) {
          rootIdErr = errText(e);
        }
      } else {
        report.notes.push('root: checkAccess("root") 不为 true，已跳过 root id 检查（避免触发授权弹窗）');
      }
      const rootRuntimeOk = !!(rootId && rootId.code === 0 && /uid=0\(root\)/.test(rootId.stdout || ''));
      caps.root = makeEntry({
        moduleAvailable: true,
        functionAvailable: isFunction(shellMod.exec) && isFunction(shellMod.checkAccess),
        permissionGranted: grantedFlag && (rootRuntimeOk || rootId === null ? true : false),
        runtimeTested: rootRuntimeOk,
        detail: rootRuntimeOk
          ? '已授予 root：shell.exec("id", {root:true}) 返回 uid=0(root)'
          : (grantedFlag ? ('checkAccess("root")=true，但 id 检查未通过: ' + (rootIdErr || (rootId && rootId.stderr) || 'unknown')) : 'root 未授权或不可用（未执行 root 命令）'),
        evidence: {
          skipped: false,
          checkAccessRoot: checkRoot,
          isRootAvailable: rootAvailable,
          idRoot: rootId,
          idRootError: rootIdErr,
          errors: rootProbeErrors
        }
      });
    }
  } else {
    report.notes.push('shell 模块不可用，跳过 shell.exec 与 root 探测');
  }

  // ---------- 6. 无障碍服务（只读：enabled / windows 数量） ----------
  // 注意：require('accessibility') 导出的是「函数命名空间 + accessibility 实例」，
  //      enabled / windows 是实例（accessibility.accessibility）上的 getter，不在命名空间上。
  const accMod = modules.accessibility && modules.accessibility.ok ? modules.accessibility.exports : null;
  if (accMod) {
    const accInstance = accMod.accessibility || accMod;
    let enabled = null;
    let windowCount = null;
    const accErrors = [];
    try { enabled = accInstance.enabled === true; } catch (e) { accErrors.push('enabled: ' + errText(e)); }
    try {
      const w = accInstance.windows;
      if (Array.isArray(w)) windowCount = w.length;
      else if (w && typeof w.length === 'number') windowCount = w.length;
    } catch (e) { accErrors.push('windows: ' + errText(e)); }
    const accRuntime = enabled === true && windowCount !== null;
    caps.accessibility_service = makeEntry({
      moduleAvailable: true,
      functionAvailable: typeof accMod.select === 'function' && typeof accMod.click === 'function',
      permissionGranted: enabled === true,
      runtimeTested: accRuntime,
      detail: accRuntime ? '无障碍服务已连接（enabled=true，可读取窗口列表）' : ('无障碍服务未连接或读取失败（enabled=' + String(enabled) + '）'),
      evidence: { enabled: enabled, windowCount: windowCount, errors: accErrors }
    });
    const actionExports = ['click', 'longClick', 'press', 'swipe', 'performGesture', 'performGlobalAction', 'back', 'home', 'select', 'inputText', 'setText', 'nextEvent'];
    caps.accessibility_actions = makeEntry({
      moduleAvailable: true,
      functionAvailable: actionExports.every((k) => isFunction(accMod[k])),
      permissionGranted: enabled === true,
      runtimeTested: false,
      detail: '本阶段按要求不执行点击/滑动等动作：仅确认动作导出存在' + (enabled === true ? '且服务已连接' : '，服务未连接'),
      evidence: { checkedExports: actionExports }
    });
  }

  // ---------- 7. image 模块（只确认可加载与关键导出存在，不做读图/匹配） ----------
  const IMAGE_KEY_EXPORTS = ['readImageSync', 'readImage', 'findColorSync', 'findImageSync', 'matchTemplateSync'];
  const imageMod = modules.image && modules.image.ok ? modules.image.exports : null;
  const imagePresentExports = imageMod ? IMAGE_KEY_EXPORTS.filter((k) => isFunction(imageMod[k])) : [];
  const imageMissingExports = IMAGE_KEY_EXPORTS.filter((k) => imagePresentExports.indexOf(k) < 0);
  if (imageMod) {
    caps.image_processing = makeEntry({
      moduleAvailable: true,
      functionAvailable: imageMissingExports.length === 0,
      runtimeTested: false,
      detail: 'image 模块可 require；仅检查关键导出存在性：present=[' + imagePresentExports.join(', ') + '] missing=[' + (imageMissingExports.join(', ') || '无') + ']；未执行读图/找色/找图/模板匹配（runtimeTested=false）',
      evidence: { checkedExports: IMAGE_KEY_EXPORTS, presentExports: imagePresentExports, missingExports: imageMissingExports }
    });
  } else {
    caps.image_processing = makeEntry({
      moduleAvailable: false,
      functionAvailable: false,
      runtimeTested: false,
      detail: 'image 模块不可用；未检查关键导出，未执行读图/找色/找图/模板匹配',
      evidence: { checkedExports: IMAGE_KEY_EXPORTS, presentExports: [], missingExports: IMAGE_KEY_EXPORTS }
    });
  }

  // ---------- 8. 截图路径前提条件（不执行截图） ----------
  const shellOk = !!caps.shell_exec && caps.shell_exec.runtimeTested === true;
  const imageModuleOk = !!(modules.image && modules.image.ok && imageMod);
  const imageReadSyncOk = !!(imageMod && isFunction(imageMod.readImageSync));
  const rootPerm = !!caps.root && caps.root.permissionGranted === true && caps.root.runtimeTested === true;
  const missingChecks = [];
  if (!shellOk) missingChecks.push('shell.exec 运行检查');
  if (!imageModuleOk) missingChecks.push('image 模块');
  else if (!imageReadSyncOk) missingChecks.push('image.readImageSync');
  if (!probeRoot) missingChecks.push('root 探测（probeRoot=false，未探测）');
  else if (!rootPerm) missingChecks.push('root 授权');
  const ready = missingChecks.length === 0;
  caps.screenshot_root_screencap = makeEntry({
    moduleAvailable: shellOk && imageModuleOk,
    functionAvailable: !!(caps.shell_exec && caps.shell_exec.functionAvailable === true) && imageReadSyncOk,
    permissionGranted: rootPerm,
    runtimeTested: false,
    detail: ready
      ? '前提就绪：shell.exec + image 模块 + image.readImageSync + root 已授权；但本阶段不执行截图，运行时尚未验收（NOT_TESTED）'
      : ('前提不满足，缺少: ' + missingChecks.join('、')),
    evidence: {
      ready: ready,
      path: 'shell.exec("screencap -p <file>", {root:true}) -> image.readImageSync(file)',
      missingChecks: missingChecks,
      checks: {
        shellExecRuntime: shellOk,
        imageModule: imageModuleOk,
        imageReadImageSync: imageReadSyncOk,
        rootProbeEnabled: probeRoot,
        rootPermission: rootPerm
      }
    }
  });

  // ---------- 9. MediaProjection（本探测不调用；正式 Screen Provider 实测结果见报告） ----------
  // 说明：probeCapabilities 保持只读、无副作用，不在此处调用 requestScreenCapture（会弹系统授权框）。
  // 因此本探测条目仍只能是 NOT_TESTED（“本探测未执行”），不谎报模块/权限/运行时标志。
  // 正式 Node.js MediaProjection 能力已在 Phase 2A / 2A.1 / 2B.1 用独立实验和 platform/screen-provider.js
  // 在 MuMu Android 12（720×1280 竖屏，Bot.js 1.0.4，Node 16.14.0，15 FPS）真实设备验证；
  // 横屏、VMOS、云手机、30/60 FPS 尚未验证，不能据此推断所有设备。
  caps.media_projection = makeEntry({
    moduleAvailable: null,
    functionAvailable: null,
    permissionGranted: null,
    runtimeTested: null,
    detail: '本能力探测不调用、不探测 media_projection（避免触发系统授权弹窗），因此本探测条目为 NOT_TESTED；Phase 2B.1 正式 Screen Provider（platform/screen-provider.js）已在 MuMu Android 12 / Bot.js 1.0.4 实测，结果见 reports/phase-2b-1-screen-provider.md（不代表横屏/VMOS/云手机/30或60 FPS 已验证）',
    evidence: {
      probeExecuted: false,
      verifiedBy: 'Phase 2A / 2A.1 experiments + Phase 2B.1 platform/screen-provider.js',
      verifiedReport: 'reports/phase-2b-1-screen-provider.md',
      verifiedEnvironment: 'MuMu Android 12 / SDK 32 / Bot.js 1.0.4 / Node 16.14.0 / 720x1280 portrait / display 15 FPS',
      notVerified: ['landscape', 'rotation', 'VMOS', 'cloud phone', '30 FPS', '60 FPS', 'long-run stability beyond tested frames']
    }
  });

  report.summary = {};
  for (const key of Object.keys(caps)) report.summary[key] = caps[key].status;
  log('probe finished', report.summary);
  return report;
}

module.exports = {
  LEVELS,
  PROBE_MODULES,
  makeEntry,
  normalizeExecResult,
  probeCapabilities
};