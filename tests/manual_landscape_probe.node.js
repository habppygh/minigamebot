'use strict';

/**
 * MiniGameBot - tests/manual_landscape_probe.node.js
 *
 * 手动横屏验证探针（可选）：
 * 用 adb 临时把设备切到横屏（user_rotation=1）后运行本脚本，
 * 读取 platform/device.js 的真实输出并落盘 tests/out/landscape_probe.result.json。
 * 本脚本只读设备信息，不做截图 / 点击 / 滑动。
 */

const fs = require('fs');
const path = require('path');
const device = require('../platform/device');

const outFile = path.join(__dirname, 'out', 'landscape_probe.result.json');

const info = device.readDeviceInfo();
const result = {
  test: 'manual_landscape_probe',
  time: new Date().toISOString(),
  screen: info.screen,
  device: info.device,
  ok: info.ok,
  missing: info.missing,
  warnings: info.warnings,
  errors: info.errors,
  node: process.version
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(result, null, 2), 'utf8');
console.log('[manual_landscape_probe] ' + JSON.stringify(result.screen));