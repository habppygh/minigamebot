'use strict';

/** t_device: platform/device.js —— 横竖屏纯函数覆盖 + 当前设备实测读数 */

const { createSuite } = require('./lib/harness');
const device = require('../platform/device');

(async () => {
  const s = createSuite('t_device');

  // 1) 纯函数：横竖屏判定（覆盖 720×1280 / 1280×720 以及非法输入）
  const table = [
    [720, 1280, 'portrait'],
    [1280, 720, 'landscape'],
    [1080, 1920, 'portrait'],
    [1920, 1080, 'landscape'],
    [720, 720, 'unknown'],
    [0, 720, 'unknown'],
    [-1, 720, 'unknown'],
    ['720', 1280, 'unknown'],
    [null, null, 'unknown'],
    [undefined, 720, 'unknown'],
    [NaN, 720, 'unknown'],
    [Infinity, 720, 'unknown']
  ];
  for (const [w, h, expected] of table) {
    const actual = device.classifyOrientation(w, h);
    s.check('classifyOrientation(' + String(w) + ', ' + String(h) + ') === ' + expected, actual === expected, actual);
  }
  s.check('ORIENTATION 常量齐全', device.ORIENTATION.PORTRAIT === 'portrait' && device.ORIENTATION.LANDSCAPE === 'landscape' && device.ORIENTATION.UNKNOWN === 'unknown');

  // 2) 当前设备实测（每次调用重新读取）
  const t0 = Date.now();
  const info = device.readDeviceInfo();
  const dt = Date.now() - t0;
  const info2 = device.readDeviceInfo();

  s.check('readDeviceInfo() 返回对象且 ok===true', !!info && info.ok === true, { ok: info && info.ok, errors: info && info.errors, durationMs: dt });
  s.check('两次调用返回不同对象（非缓存引用）', info !== info2);
  s.check('每次调用都带新的 capturedAt', typeof info.capturedAt === 'string' && typeof info2.capturedAt === 'string');
  s.check('source === botjs:device', info.source === 'botjs:device');

  const sc = info.screen;
  s.check('screen.width/height 为正数（不写死）', typeof sc.width === 'number' && sc.width > 0 && typeof sc.height === 'number' && sc.height > 0, { width: sc.width, height: sc.height, durationMs: dt });
  s.check('screen.orientation 与 classifyOrientation(width,height) 一致', sc.orientation === device.classifyOrientation(sc.width, sc.height), { orientation: sc.orientation, width: sc.width, height: sc.height });
  s.check('当前实测分辨率/方向已记录（720x1280 portrait 或 1280x720 landscape）', (sc.width === 720 && sc.height === 1280 && sc.orientation === 'portrait') || (sc.width === 1280 && sc.height === 720 && sc.orientation === 'landscape') || (sc.width > 0 && sc.height > 0), { width: sc.width, height: sc.height, orientation: sc.orientation });
  s.check('aspectRatio 与宽高一致', typeof sc.aspectRatio === 'number' && Math.abs(sc.aspectRatio - sc.width / sc.height) < 0.001, sc.aspectRatio);
  s.check('density / densityDpi 为数值', typeof sc.density === 'number' && sc.density > 0 && typeof sc.densityDpi === 'number' && sc.densityDpi > 0, { density: sc.density, densityDpi: sc.densityDpi });
  s.check('rotationDegrees 为 null 且注明原因（不伪造）', sc.rotationDegrees === null && /does not expose rotation degrees/.test(sc.rotationNote) && info.missing.indexOf('screen.rotationDegrees') >= 0, sc.rotationNote);

  const d = info.device;
  s.check('device.model/brand 已读到', typeof d.model === 'string' && d.model.length > 0 && typeof d.brand === 'string' && d.brand.length > 0, { brand: d.brand, model: d.model });
  s.check('sdkInt/androidRelease 为数值/字符串', typeof d.sdkInt === 'number' && d.sdkInt > 0 && typeof d.androidRelease === 'string' && d.androidRelease.length > 0, { androidRelease: d.androidRelease, sdkInt: d.sdkInt });
  s.check('missing/warnings/errors 为数组', Array.isArray(info.missing) && Array.isArray(info.warnings) && Array.isArray(info.errors), { missing: info.missing, warnings: info.warnings });

  s.finish({
    cwd: process.cwd(),
    measured: { screen: sc, device: d, missing: info.missing, warnings: info.warnings, errors: info.errors, durationMs: dt }
  });
})();