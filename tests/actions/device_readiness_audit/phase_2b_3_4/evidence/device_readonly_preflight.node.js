'use strict';

/*
 * Phase 2B.3.4 — 只读设备运行时预检脚本（在 Bot.js Node.js 运行时中执行）。
 *
 * 严格边界：
 * - 只读取 accessibility 模块/实例的公开 getter 与 typeof；
 * - 只读取 device 模块的屏幕/设备属性与 app.packageName；不调用任何输入 API；
 * - 不调用 click/longClick/press/swipe/performGesture/performGestures/performGlobalAction；
 * - 不调用 accessibility.enableService/clearCache/getServiceAsync/requiresService；
 * - 不调用 accessibility.takeScreenshot/currentPackage/currentActivity/root/rootOrNull/select；
 * - 仅读取 accessibilityInstance.windows getter 的窗口数量（只读 UI 窗口信息，非输入）；
 * - 不修改系统设置、无障碍设置、界面或任何进程状态；
 * - 只写一个结果 JSON 到脚本同目录，然后自然退出。
 */

const fs = require('fs');
const path = require('path');

const startedAt = new Date().toISOString();
const startedMs = Date.now();
const errors = [];

function errorSummary(e) {
  return {
    name: e && e.name ? String(e.name) : 'Error',
    message: e && e.message ? String(e.message) : String(e)
  };
}

function safeTypeOf(value) {
  if (value === null) return 'null';
  return typeof value;
}

function primitiveValue(value) {
  if (value === null || value === undefined) return null;
  const t = typeof value;
  if (t === 'boolean' || t === 'number' || t === 'string') return value;
  return null;
}

function readProcCmdline() {
  try {
    return fs.readFileSync('/proc/self/cmdline', 'utf8').replace(/\0/g, ' ').trim();
  } catch (e) {
    errors.push({ label: 'proc_cmdline', error: errorSummary(e) });
    return null;
  }
}

function readEngine() {
  const out = { attempted: true, readSucceeded: false, id: null, error: null };
  try {
    const engines = require('engines');
    const engine = engines.myEngine();
    out.id = engine && engine.id !== undefined ? engine.id : null;
    out.readSucceeded = out.id !== null;
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'engines.myEngine', error: out.error });
  }
  return out;
}

function readRuntimeInfo() {
  const out = {
    nodeVersion: process.version,
    v8Version: process.versions ? process.versions.v8 : null,
    autojsproVersion: process.versions && process.versions.autojspro ? process.versions.autojspro : null,
    platform: process.platform,
    arch: process.arch,
    pid: process.pid,
    ppid: process.ppid,
    cwd: process.cwd(),
    argv: process.argv.slice(),
    filename: typeof __filename === 'string' ? __filename : null,
    mainFilename: require.main && require.main.filename ? require.main.filename : null,
    procCmdline: readProcCmdline(),
    myEngine: readEngine(),
    appPackageName: null
  };
  try {
    const app = require('app');
    out.appPackageName = app && typeof app.packageName === 'string' ? app.packageName : null;
  } catch (e) {
    errors.push({ label: 'require(app).packageName', error: errorSummary(e) });
  }
  return out;
}

function readDeviceInfo() {
  const out = {
    attempted: true,
    ok: false,
    source: 'require("device").device',
    screen: {
      widthPixels: null,
      heightPixels: null,
      width: null,
      height: null,
      orientation: 'unknown',
      density: null,
      densityDpi: null,
      scaledDensity: null
    },
    device: {
      brand: null,
      model: null,
      productName: null,
      device: null,
      board: null,
      androidRelease: null,
      sdkInt: null,
      sdkName: null
    },
    error: null
  };
  try {
    const deviceModule = require('device');
    const dev = deviceModule.device || deviceModule;
    const OS = deviceModule.OS;
    let dm = null;
    try { dm = dev.displayMetrics; } catch (e) { out.error = errorSummary(e); errors.push({ label: 'device.displayMetrics', error: out.error }); }
    if (dm && typeof dm === 'object') {
      out.screen.widthPixels = typeof dm.widthPixels === 'number' ? dm.widthPixels : null;
      out.screen.heightPixels = typeof dm.heightPixels === 'number' ? dm.heightPixels : null;
      out.screen.width = out.screen.widthPixels;
      out.screen.height = out.screen.heightPixels;
      out.screen.density = typeof dm.density === 'number' ? dm.density : null;
      out.screen.densityDpi = typeof dm.densityDpi === 'number' ? dm.densityDpi : null;
      out.screen.scaledDensity = typeof dm.scaledDensity === 'number' ? dm.scaledDensity : null;
      if (out.screen.width !== null && out.screen.height !== null && out.screen.width > 0 && out.screen.height > 0) {
        out.ok = true;
        if (out.screen.width > out.screen.height) out.screen.orientation = 'landscape';
        else if (out.screen.height > out.screen.width) out.screen.orientation = 'portrait';
        else out.screen.orientation = 'unknown';
      }
    }
    try {
      const product = dev.product;
      if (product && typeof product === 'object') {
        out.device.brand = typeof product.brand === 'string' ? product.brand : null;
        out.device.model = typeof product.model === 'string' ? product.model : null;
        out.device.productName = typeof product.name === 'string' ? product.name : null;
        out.device.device = typeof product.device === 'string' ? product.device : null;
        out.device.board = typeof product.board === 'string' ? product.board : null;
      }
    } catch (e) {
      errors.push({ label: 'device.product', error: errorSummary(e) });
    }
    if (OS) {
      try { out.device.androidRelease = typeof OS.release === 'string' ? OS.release : null; } catch (e) { errors.push({ label: 'OS.release', error: errorSummary(e) }); }
      try { out.device.sdkInt = typeof OS.sdkVersionCode === 'number' ? OS.sdkVersionCode : null; } catch (e) { errors.push({ label: 'OS.sdkVersionCode', error: errorSummary(e) }); }
      try { out.device.sdkName = typeof OS.sdkName === 'string' ? OS.sdkName : null; } catch (e) { errors.push({ label: 'OS.sdkName', error: errorSummary(e) }); }
    }
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'require(device)', error: out.error });
  }
  return out;
}

function inspectAccessibility() {
  const out = {
    module: {
      loaded: false,
      loadError: null,
      accessibilityExportPresent: false,
      accessibilityExportType: null
    },
    instance: {
      present: false,
      type: null,
      constructorName: null,
      enabled: {
        readAttempted: false,
        readSucceeded: false,
        typeOf: null,
        value: null,
        error: null
      },
      service: {
        readAttempted: false,
        readSucceeded: false,
        isNull: null,
        isUndefined: null,
        typeOf: null,
        present: false,
        objectToString: null,
        constructorName: null,
        error: null
      },
      prototypeDescriptorTypes: {},
      readonlyProbes: {
        note: 'Only reads public getters/metadata; root/rootOrNull/select/currentPackage/currentActivity are NOT invoked.',
        windowsGetterAttempted: false,
        windowsGetterReadSucceeded: false,
        windowsCount: null,
        windowsGetterError: null,
        rootOrNullType: null,
        rootType: null,
        selectType: null,
        currentPackageType: null,
        currentActivityType: null,
        takeScreenshotType: null
      }
    },
    apiAvailability: {},
    safety: {
      inputApisInvoked: false,
      enableServiceInvoked: false,
      clearCacheInvoked: false,
      getServiceAsyncInvoked: false,
      requiresServiceInvoked: false,
      takeScreenshotInvoked: false,
      currentPackageInvoked: false,
      currentActivityInvoked: false,
      rootOrNullInvoked: false,
      rootInvoked: false,
      selectInvoked: false,
      settingsModified: false,
      accessibilitySettingsModified: false,
      activityStarted: false,
      engineStopped: false,
      windowsGetterReadOnlyInvoked: false
    }
  };

  let mod = null;
  let inst = null;
  try {
    mod = require('accessibility');
    out.module.loaded = true;
  } catch (e) {
    out.module.loadError = errorSummary(e);
    errors.push({ label: 'require(accessibility)', error: out.module.loadError });
    return out;
  }

  try {
    const exported = mod.accessibility;
    out.module.accessibilityExportPresent = exported !== undefined && exported !== null;
    out.module.accessibilityExportType = safeTypeOf(exported);
    inst = exported;
  } catch (e) {
    errors.push({ label: 'module.accessibility', error: errorSummary(e) });
  }

  const apiNames = [
    'click', 'longClick', 'press', 'swipe',
    'performGesture', 'performGestures', 'performGlobalAction',
    'StrokeDescription'
  ];
  for (let i = 0; i < apiNames.length; i += 1) {
    const name = apiNames[i];
    let type = null;
    let present = false;
    let error = null;
    try {
      type = typeof mod[name];
      present = type !== 'undefined';
    } catch (e) {
      error = errorSummary(e);
      errors.push({ label: 'module.' + name, error: error });
    }
    out.apiAvailability[name] = {
      present: present,
      type: type,
      isFunction: type === 'function',
      error: error
    };
  }

  if (inst !== null && inst !== undefined) {
    out.instance.present = true;
    out.instance.type = safeTypeOf(inst);
    try {
      out.instance.constructorName = inst.constructor && inst.constructor.name ? inst.constructor.name : null;
    } catch (e) {
      errors.push({ label: 'instance.constructor', error: errorSummary(e) });
    }

    out.instance.enabled.readAttempted = true;
    try {
      const enabled = inst.enabled;
      out.instance.enabled.readSucceeded = true;
      out.instance.enabled.typeOf = safeTypeOf(enabled);
      out.instance.enabled.value = primitiveValue(enabled);
    } catch (e) {
      out.instance.enabled.error = errorSummary(e);
      errors.push({ label: 'instance.enabled', error: out.instance.enabled.error });
    }

    out.instance.service.readAttempted = true;
    try {
      const svc = inst.service;
      out.instance.service.readSucceeded = true;
      out.instance.service.isNull = svc === null;
      out.instance.service.isUndefined = svc === undefined;
      out.instance.service.typeOf = safeTypeOf(svc);
      out.instance.service.present = svc !== null && svc !== undefined;
      if (out.instance.service.present) {
        try { out.instance.service.objectToString = Object.prototype.toString.call(svc); } catch (_) {}
        try {
          out.instance.service.constructorName = svc && svc.constructor && svc.constructor.name ? svc.constructor.name : null;
        } catch (_) {}
      }
    } catch (e) {
      out.instance.service.error = errorSummary(e);
      errors.push({ label: 'instance.service', error: out.instance.service.error });
    }

    try {
      const proto = Object.getPrototypeOf(inst);
      if (proto) {
        const names = ['enabled', 'service', 'windows', 'root', 'rootOrNull', 'select', 'enableService', 'clearCache', 'getServiceAsync'];
        for (let i = 0; i < names.length; i += 1) {
          const n = names[i];
          const d = Object.getOwnPropertyDescriptor(proto, n);
          if (!d) out.instance.prototypeDescriptorTypes[n] = 'absent';
          else if (d.get) out.instance.prototypeDescriptorTypes[n] = 'getter';
          else if (d.set) out.instance.prototypeDescriptorTypes[n] = 'setter';
          else if (typeof d.value === 'function') out.instance.prototypeDescriptorTypes[n] = 'function';
          else out.instance.prototypeDescriptorTypes[n] = safeTypeOf(d.value);
        }
      }
    } catch (e) {
      errors.push({ label: 'instance.prototype', error: errorSummary(e) });
    }

    const readType = function (owner, name) {
      try { return typeof owner[name]; } catch (e) { return 'ERROR:' + (e && e.message ? e.message : String(e)); }
    };
    out.instance.readonlyProbes.rootOrNullType = readType(inst, 'rootOrNull');
    out.instance.readonlyProbes.rootType = readType(inst, 'root');
    out.instance.readonlyProbes.selectType = readType(inst, 'select');
    out.instance.readonlyProbes.currentPackageType = readType(mod, 'currentPackage');
    out.instance.readonlyProbes.currentActivityType = readType(mod, 'currentActivity');
    out.instance.readonlyProbes.takeScreenshotType = readType(mod, 'takeScreenshot');

    // Read-only window list channel probe: only reads the windows getter and count.
    // It does not traverse node text, click, or perform any action.
    out.instance.readonlyProbes.windowsGetterAttempted = true;
    out.safety.windowsGetterReadOnlyInvoked = true;
    try {
      const windows = inst.windows;
      out.instance.readonlyProbes.windowsGetterReadSucceeded = true;
      out.instance.readonlyProbes.windowsCount = Array.isArray(windows) ? windows.length : null;
    } catch (e) {
      out.instance.readonlyProbes.windowsGetterError = errorSummary(e);
      errors.push({ label: 'instance.windows', error: out.instance.readonlyProbes.windowsGetterError });
    }
  }

  return out;
}

const accessibilityInfo = inspectAccessibility();
const result = {
  test: 'phase_2b_3_4_readonly_device_preflight',
  phase: 'Phase 2B.3.4 — Actions 设备只读运行时预检与观察条件确认',
  startedAt: startedAt,
  finishedAt: null,
  durationMs: null,
  runtime: readRuntimeInfo(),
  device: readDeviceInfo(),
  accessibility: accessibilityInfo,
  foreground: {
    source: 'host ADB dumpsys (this script does not call accessibility.currentPackage/currentActivity)',
    note: 'Foreground package/activity must be collected from host ADB read-only output; not queried from Node.'
  },
  errorOccurred: false,
  errors: errors
};

result.errorOccurred = errors.length > 0;
result.finishedAt = new Date().toISOString();
result.durationMs = Date.now() - startedMs;

const outFile = path.join(__dirname, 'device_preflight_raw.result.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');

console.log('[2B.3.4] moduleLoaded=' + result.accessibility.module.loaded +
  ' enabled=' + JSON.stringify(result.accessibility.instance.enabled.value) +
  ' servicePresent=' + result.accessibility.instance.service.present +
  ' windowsCount=' + JSON.stringify(result.accessibility.instance.readonlyProbes.windowsCount) +
  ' errors=' + result.errors.length);
console.log('[2B.3.4] result written: ' + outFile);