'use strict';

// Phase 2B.2.3.4 — T1: read-only preflight for the module-level accessibility screenshot API.
//
// Safety boundary:
// - Reads only public instance getters `enabled` and `service`, and reads `typeof`
//   for module-level accessibility.takeScreenshot and image.writeImageSync/readImageSync.
// - Does NOT call takeScreenshot, any service method, enableService, requiresService,
//   clearCache, getServiceAsync, requestScreenCapture, ScreenCapturer, or MediaProjection.
// - Does NOT modify Android settings/services/processes, stop engines, or change app state.
// - Writes a JSON result under out/ and exits naturally.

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
  const t = typeof value;
  if (value === null || value === undefined) return null;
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
  const out = {
    attempted: true,
    readSucceeded: false,
    id: null,
    engineObjectToString: null,
    error: null
  };
  try {
    const engines = require('engines');
    const engine = engines.myEngine();
    out.id = engine && engine.id !== undefined ? engine.id : null;
    try {
      out.engineObjectToString = Object.prototype.toString.call(engine);
    } catch (_) {}
    out.readSucceeded = out.id !== null;
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'engines.myEngine', error: out.error });
  }
  return out;
}

function readScreenMetrics() {
  const out = {
    attempted: true,
    ok: false,
    width: null,
    height: null,
    orientation: 'unknown',
    widthPixels: null,
    heightPixels: null,
    density: null,
    densityDpi: null,
    scaledDensity: null,
    source: 'require("device").device.displayMetrics',
    note: 'orientation is derived from width/height: width>height=landscape, height>width=portrait',
    error: null
  };
  try {
    const deviceModule = require('device');
    const dev = deviceModule.device || deviceModule;
    const dm = dev.displayMetrics;
    if (dm && typeof dm === 'object') {
      out.widthPixels = typeof dm.widthPixels === 'number' ? dm.widthPixels : null;
      out.heightPixels = typeof dm.heightPixels === 'number' ? dm.heightPixels : null;
      out.width = out.widthPixels;
      out.height = out.heightPixels;
      out.density = typeof dm.density === 'number' ? dm.density : null;
      out.densityDpi = typeof dm.densityDpi === 'number' ? dm.densityDpi : null;
      out.scaledDensity = typeof dm.scaledDensity === 'number' ? dm.scaledDensity : null;
      if (out.width !== null && out.height !== null && out.width > 0 && out.height > 0) {
        out.ok = true;
        if (out.width > out.height) out.orientation = 'landscape';
        else if (out.height > out.width) out.orientation = 'portrait';
        else out.orientation = 'unknown';
      } else {
        out.error = {
          name: 'RangeError',
          message: 'invalid screen dimensions width=' + String(out.width) + ' height=' + String(out.height)
        };
        errors.push({ label: 'screen.invalidDimensions', error: out.error });
      }
    } else {
      out.error = { name: 'TypeError', message: 'device.displayMetrics returned ' + String(dm) };
      errors.push({ label: 'device.displayMetrics', error: out.error });
    }
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'device.displayMetrics', error: out.error });
  }
  return out;
}

const result = {
  test: 'phase_2b_2_3_4_t1_module_api_preflight',
  phase: 'Phase 2B.2.3.4 — D1 module-level Accessibility Screenshot single-frame verification',
  startedAt: startedAt,
  finishedAt: null,
  durationMs: null,
  runtime: {
    nodeVersion: process.version,
    processPid: process.pid,
    ppid: process.ppid,
    argv: process.argv.slice(),
    cwd: process.cwd(),
    filename: typeof __filename === 'string' ? __filename : null,
    processTitle: process.title,
    procCmdline: readProcCmdline(),
    autojsproVersion: process.versions && process.versions.autojspro ? process.versions.autojspro : null,
    myEngine: readEngine()
  },
  modules: {
    accessibility: {
      loaded: false,
      loadError: null,
      accessibilityExportPresent: false,
      accessibilityExportType: null,
      constructorName: null,
      takeScreenshotType: null,
      instanceTakeScreenshotType: null,
      note: 'takeScreenshotType is typeof accessibilityModule.takeScreenshot — module-level public export; instanceTakeScreenshotType is informational only and is not a precondition in this phase.'
    },
    image: {
      loaded: false,
      loadError: null,
      writeImageSyncType: null,
      readImageSyncType: null
    },
    device: {
      loaded: false,
      loadError: null
    }
  },
  instance: {
    present: false,
    typeOf: null,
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
      error: null
    }
  },
  screen: null,
  preconditions: {
    instanceEnabledTrue: false,
    serviceNonNull: false,
    moduleTakeScreenshotIsFunction: false,
    writeImageSyncIsFunction: false,
    readImageSyncIsFunction: false,
    screenDimensionsPositive: false,
    allPassed: false,
    blockedReason: null,
    note: 'All six checks must pass; otherwise BLOCKED and no screenshot API call in this phase.'
  },
  errorOccurred: false,
  errors: errors,
  safety: {
    calledScreenshot: false,
    calledModuleTakeScreenshot: false,
    calledInstanceTakeScreenshot: false,
    calledEnableService: false,
    calledRequiresService: false,
    calledClearCache: false,
    calledGetServiceAsync: false,
    calledServiceMethods: false,
    calledRequestScreenCapture: false,
    calledScreenCapturer: false,
    calledMediaProjection: false,
    modifiedSystemState: false,
    stoppedEngine: false
  }
};

let accessibilityModule = null;
let accessibilityInstance = null;
let imageModule = null;

try {
  accessibilityModule = require('accessibility');
  result.modules.accessibility.loaded = true;
  result.modules.accessibility.takeScreenshotType = typeof accessibilityModule.takeScreenshot;
} catch (e) {
  result.modules.accessibility.loadError = errorSummary(e);
  errors.push({ label: 'require(accessibility)', error: result.modules.accessibility.loadError });
}

if (accessibilityModule) {
  try {
    const exported = accessibilityModule.accessibility;
    result.modules.accessibility.accessibilityExportPresent = exported !== undefined && exported !== null;
    result.modules.accessibility.accessibilityExportType = safeTypeOf(exported);
    accessibilityInstance = exported;
    if (exported) {
      try {
        result.modules.accessibility.constructorName = exported.constructor && exported.constructor.name
          ? String(exported.constructor.name)
          : null;
      } catch (e) {
        errors.push({ label: 'accessibilityExport.constructor', error: errorSummary(e) });
      }
    }
  } catch (e) {
    errors.push({ label: 'accessibilityModule.accessibility', error: errorSummary(e) });
  }
}

try {
  imageModule = require('image');
  result.modules.image.loaded = true;
  result.modules.image.writeImageSyncType = typeof imageModule.writeImageSync;
  result.modules.image.readImageSyncType = typeof imageModule.readImageSync;
} catch (e) {
  result.modules.image.loadError = errorSummary(e);
  errors.push({ label: 'require(image)', error: result.modules.image.loadError });
}

try {
  require('device');
  result.modules.device.loaded = true;
} catch (e) {
  result.modules.device.loadError = errorSummary(e);
  errors.push({ label: 'require(device)', error: result.modules.device.loadError });
}

if (accessibilityInstance !== null && accessibilityInstance !== undefined) {
  result.instance.present = true;
  result.instance.typeOf = safeTypeOf(accessibilityInstance);

  result.instance.enabled.readAttempted = true;
  try {
    const enabled = accessibilityInstance.enabled;
    result.instance.enabled.readSucceeded = true;
    result.instance.enabled.typeOf = safeTypeOf(enabled);
    result.instance.enabled.value = primitiveValue(enabled);
  } catch (e) {
    result.instance.enabled.error = errorSummary(e);
    errors.push({ label: 'accessibilityInstance.enabled', error: result.instance.enabled.error });
  }

  result.instance.service.readAttempted = true;
  try {
    const service = accessibilityInstance.service;
    result.instance.service.readSucceeded = true;
    result.instance.service.isNull = service === null;
    result.instance.service.isUndefined = service === undefined;
    result.instance.service.typeOf = safeTypeOf(service);
    result.instance.service.present = service !== null && service !== undefined;
  } catch (e) {
    result.instance.service.error = errorSummary(e);
    errors.push({ label: 'accessibilityInstance.service', error: result.instance.service.error });
  }

  try {
    result.modules.accessibility.instanceTakeScreenshotType = typeof accessibilityInstance.takeScreenshot;
  } catch (e) {
    result.modules.accessibility.instanceTakeScreenshotType = 'THROW:' + (e && e.message ? e.message : String(e));
    errors.push({ label: 'accessibilityInstance.takeScreenshot typeof', error: errorSummary(e) });
  }
}

result.screen = readScreenMetrics();

const preconditions = result.preconditions;
preconditions.instanceEnabledTrue = result.instance.enabled.value === true;
preconditions.serviceNonNull = result.instance.service.present === true;
preconditions.moduleTakeScreenshotIsFunction = result.modules.accessibility.takeScreenshotType === 'function';
preconditions.writeImageSyncIsFunction = !!imageModule && typeof imageModule.writeImageSync === 'function';
preconditions.readImageSyncIsFunction = !!imageModule && typeof imageModule.readImageSync === 'function';
preconditions.screenDimensionsPositive = !!result.screen && result.screen.ok === true &&
  typeof result.screen.width === 'number' && result.screen.width > 0 &&
  typeof result.screen.height === 'number' && result.screen.height > 0;
preconditions.allPassed = preconditions.instanceEnabledTrue &&
  preconditions.serviceNonNull &&
  preconditions.moduleTakeScreenshotIsFunction &&
  preconditions.writeImageSyncIsFunction &&
  preconditions.readImageSyncIsFunction &&
  preconditions.screenDimensionsPositive;

if (!preconditions.allPassed) {
  const reasons = [];
  if (!preconditions.instanceEnabledTrue) reasons.push('accessibilityInstance.enabled !== true (actual=' + JSON.stringify(result.instance.enabled.value) + ', type=' + result.instance.enabled.typeOf + ')');
  if (!preconditions.serviceNonNull) reasons.push('accessibilityInstance.service is ' + (result.instance.service.isNull ? 'null' : (result.instance.service.isUndefined ? 'undefined' : 'not present')));
  if (!preconditions.moduleTakeScreenshotIsFunction) reasons.push('typeof accessibilityModule.takeScreenshot !== "function" (actual=' + JSON.stringify(result.modules.accessibility.takeScreenshotType) + ')');
  if (!preconditions.writeImageSyncIsFunction) reasons.push('typeof imageModule.writeImageSync !== "function" (actual=' + JSON.stringify(result.modules.image.writeImageSyncType) + ')');
  if (!preconditions.readImageSyncIsFunction) reasons.push('typeof imageModule.readImageSync !== "function" (actual=' + JSON.stringify(result.modules.image.readImageSyncType) + ')');
  if (!preconditions.screenDimensionsPositive) reasons.push('screen width/height not both > 0 (width=' + String(result.screen ? result.screen.width : null) + ', height=' + String(result.screen ? result.screen.height : null) + ')');
  preconditions.blockedReason = reasons.join('; ');
}

result.errorOccurred = errors.length > 0;
result.finishedAt = new Date().toISOString();
result.durationMs = Date.now() - startedMs;

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 't1_module_api_preflight.result.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');

console.log('[T1] node=' + result.runtime.nodeVersion + ' process.pid=' + result.runtime.processPid + ' myEngine.id=' + result.runtime.myEngine.id);
console.log('[T1] accessibilityLoaded=' + result.modules.accessibility.loaded + ' instance=' + result.instance.typeOf + '/' + result.modules.accessibility.constructorName + ' enabled=' + JSON.stringify(result.instance.enabled.value) + ' servicePresent=' + result.instance.service.present);
console.log('[T1] typeof accessibilityModule.takeScreenshot=' + JSON.stringify(result.modules.accessibility.takeScreenshotType) + ' typeof accessibilityInstance.takeScreenshot=' + JSON.stringify(result.modules.accessibility.instanceTakeScreenshotType));
console.log('[T1] imageLoaded=' + result.modules.image.loaded + ' writeImageSync=' + JSON.stringify(result.modules.image.writeImageSyncType) + ' readImageSync=' + JSON.stringify(result.modules.image.readImageSyncType));
console.log('[T1] screen=' + JSON.stringify(result.screen) + ' preconditions.allPassed=' + preconditions.allPassed);
if (preconditions.blockedReason) console.log('[T1] BLOCKED: ' + preconditions.blockedReason);
console.log('[T1] result written: ' + outFile);