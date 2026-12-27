'use strict';

/**
 * MiniGameBot — Phase 2A 实验 1：API 与环境检查（不触发授权）
 *
 * 只做只读检查：
 *  - Node 进程 / Bot.js 模块导出
 *  - media_projection 的导出与函数签名（不调用 requestScreenCapture）
 *  - accessibility / ui_selector / ui_object 的可用接口与当前状态
 *  - 前台服务 / 通知 / app 相关模块导出
 *  - 相关 Android/Java 类是否可被 $autojs.java 找到（只查类名）
 *
 * 结果写入 experiments/node-media-projection/results/inspect.result.json
 */

const fs = require('fs');
const path = require('path');

const RESULT_PATH = path.join(__dirname, 'results', 'inspect.result.json');

function errText(e) {
  return (e && (e.stack || e.message)) || String(e);
}

function safe(fn, fallback) {
  try {
    return fn();
  } catch (e) {
    return fallback !== undefined ? fallback : { error: errText(e) };
  }
}

function describeExport(v) {
  if (v === null) return 'null';
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') {
    return {
      type: 'function',
      name: v.name || '',
      length: v.length,
      sourceSnippet: String(v).slice(0, 800)
    };
  }
  if (typeof v === 'object') {
    const keys = Object.keys(v);
    const proto = v.prototype ? Object.getOwnPropertyNames(v.prototype).filter(function (p) { return p !== 'constructor'; }) : undefined;
    return { type: 'object', keys: keys, protoMethods: proto };
  }
  return { type: typeof v, value: String(v).slice(0, 200) };
}

function inspectModule(name, withExports) {
  const info = { name: name, requireOk: false };
  try {
    const mod = require(name);
    info.requireOk = true;
    const keys = (mod && (typeof mod === 'object' || typeof mod === 'function')) ? Object.keys(mod) : [];
    info.exportCount = keys.length;
    info.exportKeys = keys.slice(0, 80);
    if (withExports) {
      info.exports = {};
      for (const k of keys) {
        if (typeof mod[k] === 'function') {
          info.exports[k] = { type: 'function', name: mod[k].name || '', length: mod[k].length };
        } else {
          info.exports[k] = describeExport(mod[k]);
        }
      }
    }
  } catch (e) {
    info.error = errText(e);
  }
  return info;
}

const result = {
  test: 'phase2a_inspect',
  time: new Date().toISOString(),
  note: '仅只读检查；未调用 media_projection.requestScreenCapture，未触发任何授权弹窗',
  env: {
    node: process.version,
    v8: process.versions && process.versions.v8,
    arch: process.arch,
    platform: process.platform,
    cwd: process.cwd(),
    projectRoot: path.resolve(__dirname, '..', '..'),
    dirname: __dirname,
    pid: process.pid
  },
  modules: {},
  mediaProjection: {},
  javaBridge: {},
  androidClasses: {},
  accessibility: {},
  foregroundApis: {}
};

// ---------- 1. 模块导出 ----------
const moduleNames = [
  'media_projection', 'media', 'accessibility', 'ui_selector', 'ui_object',
  'image', 'device', 'shell', 'work_manager', 'notification', 'app', 'floating_window', 'settings'
];
for (const n of moduleNames) {
  result.modules[n] = inspectModule(n, n === 'media_projection');
}

// ---------- 2. media_projection 细节 ----------
const mpInfo = result.mediaProjection;
if (result.modules.media_projection && result.modules.media_projection.requireOk) {
  const mp = require('media_projection');
  mpInfo.exportKeys = Object.keys(mp);
  mpInfo.requestScreenCapture = describeExport(mp.requestScreenCapture);
  mpInfo.ScreenCapturer = describeExport(mp.ScreenCapturer);
  mpInfo.Orientation = describeExport(mp.Orientation);
  mpInfo.ImageUnavailableError = mp.ImageUnavailableError ? { name: mp.ImageUnavailableError.name, proto: Object.getOwnPropertyNames(mp.ImageUnavailableError.prototype) } : null;
  mpInfo.ScreenCaptureRequestError = mp.ScreenCaptureRequestError ? { name: mp.ScreenCaptureRequestError.name, proto: Object.getOwnPropertyNames(mp.ScreenCaptureRequestError.prototype) } : null;

  // ScreenCapturer 实例方法名（只读原型，不实例化）
  if (mp.ScreenCapturer && mp.ScreenCapturer.prototype) {
    mpInfo.screenCapturerMethods = Object.getOwnPropertyNames(mp.ScreenCapturer.prototype).filter(function (p) { return p !== 'constructor'; });
  }
} else {
  mpInfo.error = 'media_projection not available';
}

// ---------- 3. $autojs Java 桥接可见性（只读） ----------
const jb = result.javaBridge;
jb.autojsGlobalType = typeof $autojs;
if (typeof $autojs !== 'undefined' && $autojs) {
  jb.autojsKeys = safe(function () { return Object.keys($autojs).slice(0, 60); }, []);
  jb.hasInternals = safe(function () { return !!$autojs.__internals; }, false);
  jb.internalsKeys = safe(function () { return $autojs.__internals ? Object.keys($autojs.__internals).slice(0, 40) : []; }, []);
  jb.javaType = safe(function () { return typeof $autojs.java; }, null);
  jb.javaKeys = safe(function () { return $autojs.java ? Object.keys($autojs.java).slice(0, 40) : []; }, []);
  jb.hasAndroidContext = safe(function () { return !!$autojs.androidContext; }, false);
  jb.scriptServiceSetForeground = safe(function () {
    const ss = $autojs.__internals && $autojs.__internals.scriptService;
    return ss ? { exists: true, setForeground: typeof ss.setForeground, keys: Object.keys(ss).slice(0, 20) } : { exists: false };
  }, {});
  jb.keepRunningType = safe(function () { return typeof $autojs.keepRunning; }, null);
  jb.cancelKeepRunningType = safe(function () { return typeof $autojs.cancelKeepRunning; }, null);
} else {
  jb.note = '$autojs global not visible from script scope';
}

// ---------- 4. 相关 Java/Android 类是否存在（只查类名） ----------
const classesToCheck = [
  'android.media.projection.MediaProjectionManager',
  'android.media.projection.MediaProjection',
  'android.content.Intent',
  'android.app.Activity',
  'com.stardust.autojs.core.image.capture.ScreenCaptureRequester',
  'org.autojs.autojspro.v8.api.media.NativeMediaProjection'
];
for (const cls of classesToCheck) {
  result.androidClasses[cls] = safe(function () {
    if (typeof $autojs === 'undefined' || !$autojs || !$autojs.java) return { checked: false, reason: '$autojs.java unavailable' };
    const c = $autojs.java.findClass(cls);
    return { checked: true, found: !!c, className: c ? String(c.getName ? c.getName() : c) : null };
  }, { checked: false, error: 'lookup failed' });
}

// ---------- 5. accessibility / ui_selector / ui_object 接口与当前状态 ----------
const accInfo = result.accessibility;
try {
  const acc = require('accessibility');
  accInfo.exportCount = Object.keys(acc).length;
  accInfo.exportKeys = Object.keys(acc).slice(0, 60);
  accInfo.selectType = typeof acc.select;
  accInfo.clickType = typeof acc.click;
  accInfo.currentPackageType = typeof acc.currentPackage;
  accInfo.currentActivityType = typeof acc.currentActivity;
  accInfo.nextEventType = typeof acc.nextEvent;
  accInfo.inputTextType = typeof acc.inputText;

  const inst = acc.accessibility || acc;
  accInfo.instanceExists = !!acc.accessibility;
  accInfo.instanceProto = safe(function () {
    return Object.getOwnPropertyNames(Object.getPrototypeOf(inst)).filter(function (p) { return p !== 'constructor'; }).slice(0, 80);
  }, []);
  accInfo.eventEmitter = {
    on: safe(function () { return typeof inst.on; }, null),
    once: safe(function () { return typeof inst.once; }, null),
    addListener: safe(function () { return typeof inst.addListener; }, null),
    removeListener: safe(function () { return typeof inst.removeListener; }, null)
  };
  accInfo.state = {
    enabled: safe(function () { return inst.enabled === true; }, null),
    windowsCount: safe(function () { const w = inst.windows; return w ? w.length : null; }, null),
    currentPackage: safe(function () { return acc.currentPackage ? acc.currentPackage() : null; }, null),
    currentActivity: safe(function () { return acc.currentActivity ? acc.currentActivity() : null; }, null)
  };
} catch (e) {
  accInfo.error = errText(e);
}

try {
  const uiSel = require('ui_selector');
  accInfo.uiSelector = {
    requireOk: true,
    exports: Object.keys(uiSel),
    protoMethods: safe(function () { return Object.getOwnPropertyNames(uiSel.UiSelector.prototype).filter(function (p) { return p !== 'constructor'; }); }, [])
  };
  // select({}) 仅构造 UiSelector 对象，不执行查询；记录返回类型
  const acc = require('accessibility');
  const sel = acc.select({});
  accInfo.selectReturns = sel ? sel.constructor && sel.constructor.name : String(sel);
} catch (e) {
  accInfo.uiSelector = { requireOk: false, error: errText(e) };
}

try {
  const uiObj = require('ui_object');
  accInfo.uiObject = {
    requireOk: true,
    exports: Object.keys(uiObj),
    protoMethods: safe(function () { return Object.getOwnPropertyNames(uiObj.UiObject.prototype).filter(function (p) { return p !== 'constructor'; }); }, [])
  };
} catch (e) {
  accInfo.uiObject = { requireOk: false, error: errText(e) };
}

// ---------- 6. 前台服务 / 通知 / app 接口（只读导出） ----------
const fg = result.foregroundApis;
for (const n of ['work_manager', 'notification', 'app']) {
  const m = result.modules[n];
  if (m && m.requireOk) {
    fg[n] = { requireOk: true, exportKeys: m.exportKeys };
  } else {
    fg[n] = { requireOk: false, error: m && m.error };
  }
}
try {
  const app = require('app');
  const appProto = app && app.App ? Object.getOwnPropertyNames(app.App.prototype).filter(function (p) { return p !== 'constructor'; }) : [];
  fg.appClassInfo = {
    exports: Object.keys(app),
    protoMethods: appProto.slice(0, 60),
    hasActivity: appProto.indexOf('activity') >= 0,
    hasStartActivity: appProto.indexOf('startActivity') >= 0,
    hasForeground: appProto.indexOf('foreground') >= 0
  };
} catch (e) {
  fg.appClassInfo = { error: errText(e) };
}

fs.mkdirSync(path.dirname(RESULT_PATH), { recursive: true });
fs.writeFileSync(RESULT_PATH, JSON.stringify(result, null, 2), 'utf8');
console.log('[phase2a_inspect] written: ' + RESULT_PATH);
console.log('[phase2a_inspect] media_projection keys: ' + JSON.stringify(mpInfo.exportKeys || []));
console.log('[phase2a_inspect] a11y enabled=' + (accInfo.state && accInfo.state.enabled) + ' windows=' + (accInfo.state && accInfo.state.windowsCount));