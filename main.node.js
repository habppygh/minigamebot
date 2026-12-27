'use strict';

/**
 * MiniGameBot - main.node.js  (Phase 1: Core Skeleton 统一入口)
 *
 * 启动流程：
 *   1) 读取 config/default.json（失败=核心错误，明确抛出）
 *   2) 创建 Logger（logs/minigamebot.log）
 *   3) 读取设备信息（platform/device.js）
 *   4) 探测运行时能力（platform/capabilities.js）
 *   5) 打印并写入 logs/last-startup.json
 *
 * 约束：
 * - 所有路径基于 __dirname（项目根目录），不依赖 process.cwd()；
 * - 非核心能力不可用不会让框架启动失败（如实记录在 capabilities 里）；
 * - 核心配置/入口模块出错时明确抛出（由调用方或 Bot.js 引擎报告）。
 *
 * 运行：Bot.js MCP engines.run_file，path = /storage/emulated/0/botjs/mcp/MiniGameBot/main.node.js
 */

const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = __dirname;

function errText(e) {
  return e && e.stack ? e.stack : String(e);
}

/**
 * 启动一次并返回汇总对象（可被测试脚本直接 require 调用）。
 * @param {object} [options]
 * @param {string} [options.projectRoot] 覆盖项目根目录（测试用）
 * @returns {Promise<object>}
 */
async function run(options) {
  const opts = options || {};
  const projectRoot = opts.projectRoot ? path.resolve(opts.projectRoot) : PROJECT_ROOT;
  const startedAt = Date.now();
  const startedAtIso = new Date(startedAt).toISOString();

  // 1) 核心：Utils / Config
  const utils = require('./core/utils');
  const { loadConfig } = require('./core/config');

  let config;
  try {
    config = loadConfig({ projectRoot: projectRoot });
  } catch (e) {
    // 核心配置错误：打印并抛出，不静默
    console.error('[MiniGameBot] FATAL: ' + errText(e));
    throw e;
  }

  // 2) 核心：Logger
  const { createLogger } = require('./core/logger');
  const logDirSetting = config.get('logging.dir', 'logs');
  const logFileSetting = config.get('logging.file', 'minigamebot.log');
  const logDir = path.isAbsolute(logDirSetting) ? logDirSetting : utils.safeJoin(projectRoot, logDirSetting);
  const logger = createLogger({
    name: 'main',
    level: config.get('logging.level', 'info'),
    logDir: logDir,
    fileName: path.basename(logFileSetting),
    maxBytes: config.get('logging.maxBytes', 262144),
    console: config.get('logging.console', true)
  });

  const boot = {
    projectRoot: projectRoot,
    dirname: __dirname,
    script: __filename,
    cwd: process.cwd(),
    argv: process.argv.slice(),
    node: process.version,
    pid: process.pid
  };

  logger.info('=== MiniGameBot starting ===', {
    app: config.get('app.name', 'MiniGameBot'),
    version: config.get('app.version', '0.0.0'),
    phase: config.get('app.phase', 'unknown')
  });
  logger.debug('boot context', boot);
  logger.info('config loaded: ' + config.filePath);
  logger.debug('utils self-check', {
    sleep: typeof utils.sleep,
    clamp: utils.clamp(5, 0, 3),
    safeJoin: utils.safeJoin(projectRoot, 'logs')
  });

  // 3) 设备信息（非核心：失败不让启动崩）
  const deviceModule = require('./platform/device');
  let deviceInfo;
  try {
    deviceInfo = deviceModule.readDeviceInfo();
  } catch (e) {
    deviceInfo = { ok: false, error: String(e && e.message ? e.message : e), screen: null, device: null };
    logger.error('device.readDeviceInfo failed', e);
  }
  if (deviceInfo.ok) {
    logger.info('device info', {
      screen: deviceInfo.screen.width + 'x' + deviceInfo.screen.height + ' (' + deviceInfo.screen.orientation + ')',
      density: deviceInfo.screen.density,
      densityDpi: deviceInfo.screen.densityDpi,
      model: deviceInfo.device.model,
      brand: deviceInfo.device.brand,
      android: deviceInfo.device.androidRelease,
      sdkInt: deviceInfo.device.sdkInt
    });
    if (deviceInfo.missing && deviceInfo.missing.length) {
      logger.warn('device info missing fields: ' + deviceInfo.missing.join(', '));
    }
  } else {
    logger.warn('device info unavailable or incomplete', { errors: deviceInfo.errors, missing: deviceInfo.missing });
  }

  // 4) 能力探测（非核心：失败不让启动崩）
  const capabilitiesModule = require('./platform/capabilities');
  let capabilityReport;
  try {
    capabilityReport = await capabilitiesModule.probeCapabilities({
      logger: logger,
      projectRoot: projectRoot,
      config: config,
      probeRoot: config.get('capabilities.probeRoot', true) !== false
    });
  } catch (e) {
    capabilityReport = { ok: false, error: String(e && e.message ? e.message : e), capabilities: {}, summary: {} };
    logger.error('capability probe failed', e);
  }
  logger.info('capability summary', capabilityReport.summary || capabilityReport);
  if (!capabilityReport.ok) {
    logger.warn('capability probe finished with ok=false: ' + capabilityReport.error);
  }

  // 5) 启动汇总（打印 + 落盘）
  const summary = {
    app: {
      name: config.get('app.name', 'MiniGameBot'),
      version: config.get('app.version', '0.0.0'),
      phase: config.get('app.phase', 'unknown')
    },
    startedAt: startedAtIso,
    durationMs: null,
    boot: boot,
    config: { file: config.filePath, projectRoot: config.projectRoot },
    device: deviceInfo,
    capabilities: capabilityReport,
    logFile: logger.getFilePath()
  };

  summary.durationMs = Date.now() - startedAt;

  const snapshotFile = utils.safeJoin(projectRoot, 'logs', 'last-startup.json');
  try {
    fs.mkdirSync(path.dirname(snapshotFile), { recursive: true });
    fs.writeFileSync(snapshotFile, JSON.stringify(summary, null, 2), 'utf8');
    logger.info('startup snapshot written: ' + snapshotFile);
  } catch (e) {
    logger.warn('failed to write startup snapshot: ' + (e && e.message ? e.message : e));
  }

  console.log('[MiniGameBot] startup summary:');
  console.log(JSON.stringify({
    app: summary.app,
    startedAt: summary.startedAt,
    durationMs: summary.durationMs,
    boot: { projectRoot: boot.projectRoot, cwd: boot.cwd, node: boot.node },
    device: deviceInfo ? { screen: deviceInfo.screen, device: deviceInfo.device, ok: deviceInfo.ok } : null,
    capabilities: capabilityReport.summary
  }, null, 2));

  logger.info('=== MiniGameBot finished ===', { durationMs: summary.durationMs });
  return summary;
}

if (require.main === module) {
  run().catch((e) => {
    console.error('[MiniGameBot] startup failed: ' + errText(e));
    throw e;
  });
}

module.exports = { run, PROJECT_ROOT };