'use strict';

// Phase 2B.2.3.2 — T2: read-only Node runtime accessibility recovery verification.
//
// Safety boundary:
// - Reads ONLY the public accessibility instance getters `enabled` and `service`.
// - Does NOT call any service method, takeScreenshot, enableService, requiresService,
//   clearCache, getServiceAsync, requestScreenCapture, MediaProjection, or mutate
//   any setting/service/process.
// - Does NOT enumerate or print the full service object; only records nullish/type/
//   constructor-name metadata.
// - Runs once synchronously, writes one result JSON, and exits naturally.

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
  const out = { attempted: true, readSucceeded: false, id: null, engineObjectToString: null, error: null };
  try {
    const engines = require('engines');
    const engine = engines.myEngine();
    out.id = engine && engine.id !== undefined ? engine.id : null;
    try { out.engineObjectToString = Object.prototype.toString.call(engine); } catch (_) {}
    out.readSucceeded = out.id !== null;
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'engines.myEngine', error: out.error });
  }
  return out;
}

function readAndroidProcessPid() {
  const out = { supported: false, attempted: false, pid: null, error: null };
  try {
    out.supported = typeof android !== 'undefined' && android !== null &&
      android.os && android.os.Process && typeof android.os.Process.myPid === 'function';
    if (out.supported) {
      out.attempted = true;
      out.pid = android.os.Process.myPid();
    }
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'android.os.Process.myPid', error: out.error });
  }
  return out;
}

const result = {
  test: 'phase_2b_2_3_2_t2_runtime_readonly',
  startedAt: startedAt,
  finishedAt: null,
  durationMs: null,
  runtime: {
    processPid: process.pid,
    ppid: process.ppid,
    argv: process.argv.slice(),
    cwd: process.cwd(),
    filename: typeof __filename === 'string' ? __filename : null,
    mainFilename: require.main && require.main.filename ? require.main.filename : null,
    processTitle: process.title,
    procCmdline: readProcCmdline(),
    nodeVersion: process.version,
    autojsproVersion: process.versions && process.versions.autojspro ? process.versions.autojspro : null,
    androidProcess: readAndroidProcessPid(),
    myEngine: readEngine()
  },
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
      constructorName: null,
      objectToString: null,
      error: null
    }
  },
  errorOccurred: false,
  errors: errors,
  safety: {
    tookScreenshot: false,
    calledEnableService: false,
    calledRequiresService: false,
    calledClearCache: false,
    calledGetServiceAsync: false,
    calledServiceMethods: false,
    calledRequestScreenCapture: false,
    calledMediaProjection: false,
    modifiedSystemState: false,
    modifiedAccessibilitySettings: false,
    stoppedEngine: false
  }
};

let accessibilityModule = null;
let accessibilityInstance = null;

try {
  accessibilityModule = require('accessibility');
  result.module.loaded = true;
} catch (e) {
  result.module.loadError = errorSummary(e);
  errors.push({ label: 'require(accessibility)', error: result.module.loadError });
}

if (accessibilityModule) {
  try {
    const exported = accessibilityModule.accessibility;
    result.module.accessibilityExportPresent = exported !== undefined && exported !== null;
    result.module.accessibilityExportType = safeTypeOf(exported);
    accessibilityInstance = exported;
  } catch (e) {
    errors.push({ label: 'accessibilityModule.accessibility', error: errorSummary(e) });
  }
}

if (accessibilityInstance !== null && accessibilityInstance !== undefined) {
  result.instance.present = true;
  result.instance.type = safeTypeOf(accessibilityInstance);
  try {
    result.instance.constructorName = accessibilityInstance.constructor && accessibilityInstance.constructor.name
      ? accessibilityInstance.constructor.name
      : null;
  } catch (e) {
    errors.push({ label: 'accessibilityInstance.constructor', error: errorSummary(e) });
  }

  // Required correct read path: instance getters, not module namespace properties.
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
    if (result.instance.service.present) {
      try { result.instance.service.objectToString = Object.prototype.toString.call(service); }
      catch (e) { result.instance.service.objectToString = 'ERROR:' + (e && e.message ? e.message : String(e)); }
      try {
        result.instance.service.constructorName = service && service.constructor && service.constructor.name
          ? service.constructor.name
          : null;
      } catch (e) {
        result.instance.service.constructorName = 'ERROR:' + (e && e.message ? e.message : String(e));
      }
    }
  } catch (e) {
    result.instance.service.error = errorSummary(e);
    errors.push({ label: 'accessibilityInstance.service', error: result.instance.service.error });
  }
}

result.errorOccurred = errors.length > 0;
result.finishedAt = new Date().toISOString();
result.durationMs = Date.now() - startedMs;

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 't2_runtime_readonly.result.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');

console.log('[T2] module loaded=' + result.module.loaded +
  ' exportPresent=' + result.module.accessibilityExportPresent +
  ' exportType=' + result.module.accessibilityExportType);
console.log('[T2] instance present=' + result.instance.present +
  ' constructor=' + result.instance.constructorName +
  ' enabledType=' + result.instance.enabled.typeOf +
  ' enabled=' + JSON.stringify(result.instance.enabled.value));
console.log('[T2] service readSucceeded=' + result.instance.service.readSucceeded +
  ' isNull=' + result.instance.service.isNull +
  ' isUndefined=' + result.instance.service.isUndefined +
  ' type=' + result.instance.service.typeOf +
  ' present=' + result.instance.service.present +
  ' constructor=' + result.instance.service.constructorName +
  ' objectToString=' + result.instance.service.objectToString);
console.log('[T2] process.pid=' + result.runtime.processPid +
  ' androidPid=' + result.runtime.androidProcess.pid +
  ' engineId=' + result.runtime.myEngine.id +
  ' errors=' + result.errors.length);
console.log('[T2] result written: ' + outFile);