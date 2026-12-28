'use strict';

// Phase 2B.2.3.1 — T2: read-only Node runtime accessibility binding diagnostic.
// Safety: does NOT call requiresService(), takeScreenshot(), enableService(),
// clearCache(), requestScreenCapture(), MediaProjection, or mutate any setting/
// service/process. It only reads public getters/types from the current Node
// runtime and writes one result JSON under this diagnostic's out/ directory.

const fs = require('fs');
const path = require('path');

function safeTypeOf(value) {
  return value === null ? 'null' : typeof value;
}

function primitiveSummary(value) {
  if (value === undefined) return { type: 'undefined', value: null };
  if (value === null) return { type: 'null', value: null };
  const t = typeof value;
  if (t === 'boolean' || t === 'number' || t === 'string') {
    return { type: t, value: value };
  }
  return { type: t, value: null };
}

function errorSummary(e) {
  return {
    name: e && e.name ? String(e.name) : 'Error',
    message: e && e.message ? String(e.message) : String(e)
  };
}

function tryRead(label, fn, errors) {
  try {
    return fn();
  } catch (e) {
    errors.push({ label: label, error: errorSummary(e) });
    return null;
  }
}

const startedAt = new Date().toISOString();
const startedMs = Date.now();
const errors = [];

let procCmdline = null;
try {
  procCmdline = fs.readFileSync('/proc/self/cmdline', 'utf8').replace(/\0/g, ' ').trim();
} catch (e) {
  errors.push({ label: 'proc_cmdline', error: errorSummary(e) });
}

let myEngine = null;
try {
  const engines = require('engines');
  const engine = engines.myEngine();
  myEngine = {
    id: engine.id,
    engineObjectString: String(engine),
    prototypeProperties: Object.getOwnPropertyNames(Object.getPrototypeOf(engine))
  };
} catch (e) {
  myEngine = { error: errorSummary(e) };
  errors.push({ label: 'engines.myEngine', error: errorSummary(e) });
}

const acc = require('accessibility');

// Namespace-level properties: record raw types to document whether direct
// namespace reads like `require('accessibility').enabled` are valid.
const namespace = {
  keys: Object.keys(acc).sort(),
  keyTypes: {},
  hasOwn_enabled: Object.prototype.hasOwnProperty.call(acc, 'enabled'),
  hasOwn_service: Object.prototype.hasOwnProperty.call(acc, 'service'),
  in_enabled: 'enabled' in acc,
  in_service: 'service' in acc,
  enabled_raw: primitiveSummary(tryRead('namespace.enabled', function () { return acc.enabled; }, errors)),
  service_raw: primitiveSummary(tryRead('namespace.service', function () { return acc.service; }, errors)),
  accessibility_export_present: acc.accessibility !== undefined && acc.accessibility !== null,
  accessibility_export_type: safeTypeOf(acc.accessibility),
  takeScreenshot_type: typeof acc.takeScreenshot,
  currentPackage_type: typeof acc.currentPackage,
  currentActivity_type: typeof acc.currentActivity
};
for (const k of namespace.keys) {
  namespace.keyTypes[k] = typeof acc[k];
}

const instance = acc.accessibility || null;
const instanceInfo = {
  present: instance !== null && instance !== undefined,
  type: safeTypeOf(instance),
  objectToString: instance !== null && instance !== undefined ? Object.prototype.toString.call(instance) : null,
  constructorName: null,
  prototypeMemberNames: [],
  prototypeMemberTypes: {},
  enabled: null,
  enabledType: null,
  enabledError: null,
  servicePresent: false,
  serviceIsNull: null,
  serviceIsUndefined: null,
  serviceType: null,
  serviceObjectToString: null,
  serviceConstructorName: null,
  requiresServiceCallable: false,
  requiresServiceType: null,
  requiresServiceCalled: false,
  clearCacheCallable: false,
  enableServiceCallable: false
};

if (instance) {
  try {
    const proto = Object.getPrototypeOf(instance);
    if (proto) {
      instanceInfo.prototypeMemberNames = Object.getOwnPropertyNames(proto).sort();
      for (const n of instanceInfo.prototypeMemberNames) {
        const d = Object.getOwnPropertyDescriptor(proto, n);
        if (d && d.get) instanceInfo.prototypeMemberTypes[n] = 'getter';
        else if (d && d.set) instanceInfo.prototypeMemberTypes[n] = 'setter';
        else if (d && typeof d.value === 'function') instanceInfo.prototypeMemberTypes[n] = 'function';
        else instanceInfo.prototypeMemberTypes[n] = safeTypeOf(d ? d.value : undefined);
      }
    }
  } catch (e) {
    errors.push({ label: 'instance.prototype', error: errorSummary(e) });
  }
  try {
    instanceInfo.constructorName = instance.constructor ? instance.constructor.name || null : null;
  } catch (e) {
    errors.push({ label: 'instance.constructor', error: errorSummary(e) });
  }
  try {
    const en = instance.enabled;
    instanceInfo.enabled = en;
    instanceInfo.enabledType = safeTypeOf(en);
  } catch (e) {
    instanceInfo.enabledError = errorSummary(e);
    errors.push({ label: 'instance.enabled', error: errorSummary(e) });
  }
  try {
    const svc = instance.service;
    instanceInfo.servicePresent = svc !== null && svc !== undefined;
    instanceInfo.serviceIsNull = svc === null;
    instanceInfo.serviceIsUndefined = svc === undefined;
    instanceInfo.serviceType = safeTypeOf(svc);
    if (instanceInfo.servicePresent) {
      try { instanceInfo.serviceObjectToString = Object.prototype.toString.call(svc); } catch (e) { instanceInfo.serviceObjectToString = 'ERROR:' + (e && e.message); }
      try {
        instanceInfo.serviceConstructorName = svc && svc.constructor ? (svc.constructor.name || null) : null;
      } catch (e) {
        instanceInfo.serviceConstructorName = 'ERROR:' + (e && e.message);
      }
    }
  } catch (e) {
    errors.push({ label: 'instance.service', error: errorSummary(e) });
  }
  instanceInfo.requiresServiceType = safeTypeOf(instance.requiresService);
  instanceInfo.requiresServiceCallable = typeof instance.requiresService === 'function';
  instanceInfo.clearCacheCallable = typeof instance.clearCache === 'function';
  instanceInfo.enableServiceCallable = typeof instance.enableService === 'function';
}

const internalGlobals = {};
try {
  const g = $autojs && $autojs.__internals ? $autojs.__internals.accessibilityGlobals : undefined;
  internalGlobals.present = g !== undefined && g !== null;
  internalGlobals.type = safeTypeOf(g);
  internalGlobals.memberTypes = {};
  if (g) {
    for (const name of ['getService', 'getServiceAsync', 'getBridge', 'clearCache', 'takeScreenshot']) {
      try { internalGlobals.memberTypes[name] = typeof g[name]; }
      catch (e) { internalGlobals.memberTypes[name] = 'ERROR:' + (e && e.message); }
    }
  }
} catch (e) {
  internalGlobals.error = errorSummary(e);
  errors.push({ label: 'internalGlobals', error: errorSummary(e) });
}

const finishedAt = new Date().toISOString();
const result = {
  test: 't2_runtime_readonly_binding_diagnostic',
  startedAt: startedAt,
  finishedAt: finishedAt,
  durationMs: Date.now() - startedMs,
  runtime: {
    pid: process.pid,
    ppid: process.ppid,
    execPath: process.execPath,
    argv: process.argv.slice(),
    cwd: process.cwd(),
    filename: typeof __filename === 'string' ? __filename : null,
    dirname: typeof __dirname === 'string' ? __dirname : null,
    mainFilename: require.main && require.main.filename ? require.main.filename : null,
    processTitle: process.title,
    procCmdline: procCmdline,
    processVersions: {
      node: process.version,
      autojspro: process.versions && process.versions.autojspro ? process.versions.autojspro : null
    },
    myEngine: myEngine
  },
  moduleNamespace: namespace,
  accessibilityInstance: instanceInfo,
  internalGlobals: internalGlobals,
  safety: {
    requiresServiceCalled: false,
    takeScreenshotCalled: false,
    enableServiceCalled: false,
    clearCacheCalled: false,
    getServiceAsyncCalled: false,
    requestScreenCaptureCalled: false,
    mediaProjectionCalled: false,
    systemStateModified: false,
    accessibilitySettingsModified: false
  },
  errors: errors
};

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 't2_runtime_readonly.result.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');

console.log('[T2] module namespace enabled=', namespace.enabled_raw, 'service=', namespace.service_raw);
console.log('[T2] instance enabled=', instanceInfo.enabled, 'servicePresent=', instanceInfo.servicePresent, 'requiresServiceCallable=', instanceInfo.requiresServiceCallable);
console.log('[T2] myEngine.id=', myEngine && myEngine.id, 'pid=', process.pid);
console.log('[T2] result written:', outFile);