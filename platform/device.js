'use strict';

/**
 * MiniGameBot - platform/device.js
 * 设备信息读取：屏幕宽高/方向/密度、机型、Android 版本。
 *
 * 设计要点：
 * - 每次调用 readDeviceInfo() 都重新向 Bot.js device 模块读取（device.displayMetrics），不使用缓存值；
 * - 不写死 720×1280：宽高按当前读数计算，宽>高=landscape、高>宽=portrait；
 * - 取不到的字段返回 null 并列入 missing/errors/warnings，不伪造数据。
 *
 * Bot.js API 来源（Phase 1 审计 p1/src/device.js.txt）：
 * - require('device') 导出 { device, Device, BrightnessMode, OS }
 * - device.displayMetrics -> { widthPixels, heightPixels, density, scaledDensity, densityDpi, xdpi, ydpi }
 *   （getter 内部每次调用 display.getRealMetrics(displayMetrics)，值是最新的）
 * - device.product -> { name, device, board, brand, model }
 * - OS.sdkVersionCode / OS.release / OS.sdkName
 */

const ORIENTATION = Object.freeze({
  PORTRAIT: 'portrait',
  LANDSCAPE: 'landscape',
  UNKNOWN: 'unknown'
});

/**
 * 纯函数：根据宽高判断方向。
 * 720×1280 -> portrait；1280×720 -> landscape；宽高相等或非法 -> unknown。
 * @param {number} width
 * @param {number} height
 * @returns {'portrait'|'landscape'|'unknown'}
 */
function classifyOrientation(width, height) {
  if (typeof width !== 'number' || typeof height !== 'number') return ORIENTATION.UNKNOWN;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return ORIENTATION.UNKNOWN;
  if (width <= 0 || height <= 0) return ORIENTATION.UNKNOWN;
  if (width > height) return ORIENTATION.LANDSCAPE;
  if (height > width) return ORIENTATION.PORTRAIT;
  return ORIENTATION.UNKNOWN;
}

function errText(e) {
  return e && e.message ? e.message : String(e);
}

function positiveNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readProductField(product, key) {
  if (!product || typeof product !== 'object') return null;
  const v = product[key];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

/**
 * 读取当前设备信息。
 * @returns {{
 *   ok: boolean,
 *   capturedAt: string,
 *   source: string,
 *   screen: {width:number|null,height:number|null,orientation:string,aspectRatio:number|null,density:number|null,densityDpi:number|null,scaledDensity:number|null,rotationDegrees:number|null,rotationNote:string},
 *   device: {brand:string|null,model:string|null,productName:string|null,device:string|null,board:string|null,androidRelease:string|null,sdkInt:number|null,sdkName:string|null},
 *   missing: string[],
 *   warnings: string[],
 *   errors: string[]
 * }}
 */
function readDeviceInfo() {
  const errors = [];
  const warnings = [];
  const missing = [];

  const screen = {
    width: null,
    height: null,
    orientation: ORIENTATION.UNKNOWN,
    aspectRatio: null,
    density: null,
    densityDpi: null,
    scaledDensity: null,
    rotationDegrees: null,
    rotationNote: 'Bot.js device module does not expose rotation degrees; orientation is derived from width/height'
  };
  const device = {
    brand: null,
    model: null,
    productName: null,
    device: null,
    board: null,
    androidRelease: null,
    sdkInt: null,
    sdkName: null
  };

  let deviceModule = null;
  try {
    // eslint-disable-next-line global-require
    deviceModule = require('device');
  } catch (e) {
    errors.push('require("device") failed: ' + errText(e));
  }

  if (deviceModule) {
    const dev = deviceModule.device || deviceModule;
    const OS = deviceModule.OS;

    // 1) 屏幕：每次调用都重新读取 displayMetrics（不缓存）
    let dm = null;
    try {
      dm = dev.displayMetrics;
    } catch (e) {
      errors.push('device.displayMetrics failed: ' + errText(e));
    }
    if (dm && typeof dm === 'object') {
      screen.width = positiveNumberOrNull(dm.widthPixels);
      screen.height = positiveNumberOrNull(dm.heightPixels);
      screen.density = positiveNumberOrNull(dm.density);
      screen.densityDpi = positiveNumberOrNull(dm.densityDpi);
      screen.scaledDensity = positiveNumberOrNull(dm.scaledDensity);
    } else if (!errors.length) {
      errors.push('device.displayMetrics returned ' + String(dm));
    }
    screen.orientation = classifyOrientation(screen.width, screen.height);
    if (screen.width && screen.height) {
      screen.aspectRatio = Math.round((screen.width / screen.height) * 10000) / 10000;
    }

    // 2) 机型信息（取不到就是 null）
    let product = null;
    try {
      product = dev.product;
    } catch (e) {
      errors.push('device.product failed: ' + errText(e));
    }
    device.brand = readProductField(product, 'brand');
    device.model = readProductField(product, 'model');
    device.productName = readProductField(product, 'name');
    device.device = readProductField(product, 'device');
    device.board = readProductField(product, 'board');

    // 3) Android 版本
    if (OS) {
      try { device.androidRelease = typeof OS.release === 'string' && OS.release ? OS.release : null; } catch (e) { errors.push('OS.release failed: ' + errText(e)); }
      try { device.sdkInt = numberOrNull(OS.sdkVersionCode); } catch (e) { errors.push('OS.sdkVersionCode failed: ' + errText(e)); }
      try { device.sdkName = typeof OS.sdkName === 'string' && OS.sdkName ? OS.sdkName : null; } catch (e) { errors.push('OS.sdkName failed: ' + errText(e)); }
    } else {
      warnings.push('OS export not found on require("device")');
    }
  }

  // 统一收集缺失字段（不伪造）
  for (const key of ['width', 'height', 'density', 'densityDpi']) {
    if (screen[key] === null) missing.push('screen.' + key);
  }
  for (const key of ['brand', 'model', 'productName', 'device', 'board', 'androidRelease', 'sdkInt', 'sdkName']) {
    if (device[key] === null) missing.push('device.' + key);
  }
  if (screen.rotationDegrees === null) missing.push('screen.rotationDegrees');

  return {
    ok: screen.width !== null && screen.height !== null && errors.length === 0,
    capturedAt: new Date().toISOString(),
    source: 'botjs:device',
    screen,
    device,
    missing,
    warnings,
    errors
  };
}

module.exports = {
  ORIENTATION,
  classifyOrientation,
  readDeviceInfo
};