'use strict';

// Phase 2B.2.3.3 — T1: read-only preflight before the single D1 screenshot call.
//
// Safety boundary:
// - Reads ONLY public accessibility instance getters `enabled` and `service`, and
//   `typeof accessibilityInstance.takeScreenshot` (does NOT call it).
// - Also records `typeof accessibilityModule.takeScreenshot` for T0/T1 comparison only;
//   never calls the module-level function either.
// - Does NOT call any service method, takeScreenshot, enableService, requiresService,
//   clearCache, getServiceAsync, requestScreenCapture, MediaCapturer/ScreenCapturer,
//   MediaProjection, or mutate any setting/service/process.
// - Runs once synchronously, writes result JSON + raw read-only dumpsys summaries,
//   and exits naturally.
//
// Host-side ADB/MCP observations (engines.list count, ps, dumpsys) are collected by
// run_d1_single_frame.ps1; this script records what is observable inside Bot.js Node.

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const startedAt = new Date().toISOString();
const startedMs = Date.now();
const errors = [];

function errorSummary(e) {
  return { name: e && e.name ? String(e.name) : 'Error', message: e && e.message ? String(e.message) : String(e) };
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
      }
    } else {
      out.error = { name: 'TypeError', message: 'device.displayMetrics returned ' + String(dm) };
    }
  } catch (e) {
    out.error = errorSummary(e);
    errors.push({ label: 'device.displayMetrics', error: out.error });
  }
  return out;
}

function execReadOnly(cmd) {
  try {
    const out = cp.execSync(cmd, { encoding: 'utf8', timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
    return { ok: true, exitCode: 0, stdout: String(out), error: null };
  } catch (e) {
    return { ok: false, exitCode: e && e.status !== undefined ? e.status : null, stdout: e && e.stdout ? String(e.stdout) : '', error: errorSummary(e) };
  }
}

function summarizeAccessibilityDumpsys(text) {
  const rawText = String(text || '');
  const permissionDenied = /Permission Denial/i.test(rawText);
  if (permissionDenied) {
    return {
      parsed: false,
      permissionDenied: true,
      rawLength: rawText.length,
      rawNote: rawText.trim().slice(0, 500),
      enabledServicesLines: [],
      boundServicesLines: [],
      bindingServicesLines: [],
      crashedServicesLines: [],
      registeredClientsLines: [],
      botjsEnabled: null,
      autojs6Enabled: null,
      botjsBound: null,
      autojs6Bound: null,
      hasDeadConnectionRecord: null,
      note: 'In-app child_process runs as app uid (not shell/root); Android denied dumpsys accessibility (missing android.permission.DUMP). Host ADB read-only snapshot is authoritative for system state.'
    };
  }
  const lines = rawText.split('\n');
  let section = null;
  const enabled = [];
  const bound = [];
  const binding = [];
  const crashed = [];
  const registeredClients = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    if (t.startsWith('Enabled services:')) { section = 'enabled'; if (t.length > 'Enabled services:'.length) enabled.push(t); continue; }
    if (t.startsWith('Bound services:')) { section = 'bound'; if (t.length > 'Bound services:'.length) bound.push(t); continue; }
    if (t.startsWith('Binding services:')) { section = 'binding'; if (t.length > 'Binding services:'.length) binding.push(t); continue; }
    if (t.startsWith('Crashed services:')) { section = 'crashed'; if (t.length > 'Crashed services:'.length) crashed.push(t); continue; }
    if (t.startsWith('Registered clients:')) { section = 'registered'; registeredClients.push(t); continue; }
    if (/^[A-Z][A-Za-z ]+:$/.test(t) && !t.startsWith('Service[')) { section = null; continue; }
    if (section === 'enabled') enabled.push(t);
    else if (section === 'bound') bound.push(t);
    else if (section === 'binding') binding.push(t);
    else if (section === 'crashed') crashed.push(t);
  }
  const enabledText = enabled.join('\n');
  const boundText = bound.join('\n');
  return {
    parsed: true,
    permissionDenied: false,
    rawLength: rawText.length,
    enabledServicesLines: enabled,
    boundServicesLines: bound,
    bindingServicesLines: binding,
    crashedServicesLines: crashed,
    registeredClientsLines: registeredClients,
    botjsEnabled: /org\.botjs\.app\//.test(enabledText) && /SelectToSpeakService/.test(enabledText),
    autojs6Enabled: /org\.autojs\.autojs6\//.test(enabledText) && /AccessibilityServiceUsher/.test(enabledText),
    botjsBound: /label=Bot\.js[:,]/.test(boundText) || /org\.botjs\.app/.test(boundText),
    autojs6Bound: /label=AutoJs6[:,]/.test(boundText) || /org\.autojs\.autojs6/.test(boundText),
    hasDeadConnectionRecord: /DEAD/.test(String(text || ''))
  };
}

function summarizeDisplayDumpsys(text) {
  const rawText = String(text || '');
  if (/Permission Denial/i.test(rawText)) {
    return {
      parsed: false,
      permissionDenied: true,
      rawLength: rawText.length,
      rawNote: rawText.trim().slice(0, 500),
      virtualDisplayCount: null,
      virtualDisplayIds: [],
      displayDeviceInfoCount: null,
      displayDeviceInfoModeIds: [],
      filteredRawLineCount: 0,
      filteredRawLines: [],
      parserNote: 'In-app dumpsys display was permission-denied (missing DUMP permission); host ADB read-only snapshot is authoritative for VirtualDisplay count/IDs.'
    };
  }
  const lines = rawText.split('\n');
  const virtualDisplayDeviceInfo = [];
  const virtualDisplayIds = [];
  const filtered = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (t.startsWith('DisplayDeviceInfo{"org.autojs.screen_capture"')) {
      const m = t.match(/modeId\s+(\d+)/);
      const info = { modeId: m ? Number(m[1]) : null, line: t };
      virtualDisplayDeviceInfo.push(info);
      filtered.push(t);
    } else if (/mBaseDisplayInfo=DisplayInfo\{"org\.autojs\.screen_capture", displayId\s+(\d+)/.test(t)) {
      const m = t.match(/displayId\s+(\d+)/);
      if (m) {
        const id = Number(m[1]);
        if (virtualDisplayIds.indexOf(id) < 0) virtualDisplayIds.push(id);
      }
      filtered.push(t);
    } else if (/mPrimaryDisplayDevice=org\.autojs\.screen_capture/.test(t)) {
      filtered.push(t);
    }
  }
  virtualDisplayIds.sort((a, b) => a - b);
  return {
    parsed: true,
    permissionDenied: false,
    rawLength: rawText.length,
    virtualDisplayCount: virtualDisplayIds.length,
    virtualDisplayIds: virtualDisplayIds,
    displayDeviceInfoCount: virtualDisplayDeviceInfo.length,
    displayDeviceInfoModeIds: virtualDisplayDeviceInfo.map(x => x.modeId),
    filteredRawLineCount: filtered.length,
    filteredRawLines: filtered,
    parserNote: 'Count/IDs parsed from mBaseDisplayInfo=DisplayInfo{"org.autojs.screen_capture", displayId <id>}; DisplayDeviceInfo modeIds listed for cross-check.'
  };
}

function summarizePs(text) {
  const rawText = String(text || '');
  if (/Permission Denial/i.test(rawText)) {
    return { parsed: false, permissionDenied: true, rawLength: rawText.length, rawNote: rawText.trim().slice(0, 500), filteredLines: [], processes: [], scriptPid: null, mainPid: null };
  }
  const lines = rawText.split('\n');
  const filtered = [];
  const processes = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    if (/org\.botjs\.app|org\.autojs\.autojs6/.test(t)) {
      filtered.push(t);
      const parts = t.split(/\s+/);
      processes.push({ raw: t, pid: parts.length >= 2 ? parts[1] : null, name: parts[parts.length - 1] });
    }
  }
  const script = processes.find(p => p.name === 'org.botjs.app:script');
  const main = processes.find(p => p.name === 'org.botjs.app');
  return { parsed: true, permissionDenied: false, rawLength: rawText.length, rawLines: filtered, filteredLines: filtered, processes: processes, scriptPid: script ? script.pid : null, mainPid: main ? main.pid : null };
}

const result = {
  test: 'phase_2b_2_3_3_t1_preflight',
  phase: 'Phase 2B.2.3.3 — D1 single-frame accessibility screenshot',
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
  module: {
    moduleName: 'accessibility',
    loaded: false,
    loadError: null,
    accessibilityExportPresent: false,
    accessibilityExportType: null,
    moduleNamespaceTakeScreenshotType: null
  },
  instance: {
    present: false,
    typeOf: null,
    constructorName: null,
    enabled: { readAttempted: false, readSucceeded: false, typeOf: null, value: null, error: null },
    service: {
      readAttempted: false, readSucceeded: false, isNull: null, isUndefined: null, typeOf: null, present: false, error: null
    },
    takeScreenshotType: null,
    takeScreenshotReadError: null
  },
  preconditions: {
    instanceEnabledTrue: false,
    serviceNonNull: false,
    instanceTakeScreenshotIsFunction: false,
    allPassed: false,
    blockedReason: null,
    note: 'Per task book: all three must be satisfied; otherwise BLOCKED and no screenshot API call.'
  },
  screen: null,
  system: {
    commands: {},
    secureAccessibilityEnabled: null,
    enabledAccessibilityServices: null,
    accessibilitySummary: null,
    displaySummary: null,
    processSummary: null
  },
  engineContext: {
    myEngineId: null,
    note: 'No public engines.list API inside the Bot.js Node runtime was assumed; host-side MCP engines.list count is recorded by run_d1_single_frame.ps1 before/after T1. While T1 runs, the diagnostic engine itself is the observed executing engine.'
  },
  errorOccurred: false,
  errors: errors,
  safety: {
    calledTakeScreenshot: false,
    calledModuleTakeScreenshot: false,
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
try {
  accessibilityModule = require('accessibility');
  result.module.loaded = true;
  result.module.moduleNamespaceTakeScreenshotType = typeof accessibilityModule.takeScreenshot;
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
  result.instance.typeOf = safeTypeOf(accessibilityInstance);
  try {
    result.instance.constructorName = accessibilityInstance.constructor && accessibilityInstance.constructor.name
      ? accessibilityInstance.constructor.name
      : null;
  } catch (e) {
    errors.push({ label: 'accessibilityInstance.constructor', error: errorSummary(e) });
  }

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
    result.instance.takeScreenshotType = typeof accessibilityInstance.takeScreenshot;
  } catch (e) {
    result.instance.takeScreenshotType = 'THROW:' + (e && e.message ? e.message : String(e));
    result.instance.takeScreenshotReadError = errorSummary(e);
    errors.push({ label: 'accessibilityInstance.takeScreenshot typeof', error: result.instance.takeScreenshotReadError });
  }
}

result.preconditions.instanceEnabledTrue = result.instance.enabled.value === true;
result.preconditions.serviceNonNull = result.instance.service.present === true;
result.preconditions.instanceTakeScreenshotIsFunction = result.instance.takeScreenshotType === 'function';
result.preconditions.allPassed = result.preconditions.instanceEnabledTrue &&
  result.preconditions.serviceNonNull &&
  result.preconditions.instanceTakeScreenshotIsFunction;
if (!result.preconditions.allPassed) {
  const reasons = [];
  if (!result.preconditions.instanceEnabledTrue) reasons.push('accessibilityInstance.enabled !== true (actual=' + JSON.stringify(result.instance.enabled.value) + ', type=' + result.instance.enabled.typeOf + ')');
  if (!result.preconditions.serviceNonNull) reasons.push('accessibilityInstance.service is ' + (result.instance.service.isNull ? 'null' : (result.instance.service.isUndefined ? 'undefined' : 'not present')));
  if (!result.preconditions.instanceTakeScreenshotIsFunction) reasons.push('typeof accessibilityInstance.takeScreenshot !== "function" (actual=' + JSON.stringify(result.instance.takeScreenshotType) + ')');
  result.preconditions.blockedReason = reasons.join('; ');
}

result.screen = readScreenMetrics();
result.engineContext.myEngineId = result.runtime.myEngine.id;

// ---- Read-only shell probes inside the Bot.js Node runtime ----
const cmdAccessibilityEnabled = execReadOnly('settings get secure accessibility_enabled');
const cmdEnabledServices = execReadOnly('settings get secure enabled_accessibility_services');
const cmdDumpsysAccessibility = execReadOnly('dumpsys accessibility');
const cmdDumpsysDisplay = execReadOnly('dumpsys display');
const cmdPs = execReadOnly('ps -A');

result.system.commands = {
  accessibility_enabled: { ok: cmdAccessibilityEnabled.ok, exitCode: cmdAccessibilityEnabled.exitCode, error: cmdAccessibilityEnabled.error },
  enabled_accessibility_services: { ok: cmdEnabledServices.ok, exitCode: cmdEnabledServices.exitCode, error: cmdEnabledServices.error },
  dumpsysAccessibility: { ok: cmdDumpsysAccessibility.ok, exitCode: cmdDumpsysAccessibility.exitCode, bytes: cmdDumpsysAccessibility.stdout.length, error: cmdDumpsysAccessibility.error },
  dumpsysDisplay: { ok: cmdDumpsysDisplay.ok, exitCode: cmdDumpsysDisplay.exitCode, bytes: cmdDumpsysDisplay.stdout.length, error: cmdDumpsysDisplay.error },
  psA: { ok: cmdPs.ok, exitCode: cmdPs.exitCode, bytes: cmdPs.stdout.length, error: cmdPs.error }
};
result.system.secureAccessibilityEnabled = cmdAccessibilityEnabled.ok ? cmdAccessibilityEnabled.stdout.trim() : null;
result.system.enabledAccessibilityServices = cmdEnabledServices.ok ? cmdEnabledServices.stdout.trim() : null;
result.system.accessibilitySummary = cmdDumpsysAccessibility.ok ? summarizeAccessibilityDumpsys(cmdDumpsysAccessibility.stdout) : null;
result.system.displaySummary = cmdDumpsysDisplay.ok ? summarizeDisplayDumpsys(cmdDumpsysDisplay.stdout) : null;
result.system.processSummary = cmdPs.ok ? summarizePs(cmdPs.stdout) : null;

for (const [label, r] of Object.entries(result.system.commands)) {
  if (!r.ok) errors.push({ label: 'shell:' + label, error: r.error });
}

result.errorOccurred = errors.length > 0;
result.finishedAt = new Date().toISOString();
result.durationMs = Date.now() - startedMs;

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 't1_preflight.result.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');

// Save raw read-only shell outputs locally (not printed to console in full).
if (cmdDumpsysAccessibility.ok) fs.writeFileSync(path.join(outDir, 't1_dumpsys_accessibility.txt'), cmdDumpsysAccessibility.stdout, 'utf8');
if (cmdDumpsysDisplay.ok) {
  const filtered = result.system.displaySummary ? result.system.displaySummary.filteredRawLines.join('\n') : '';
  fs.writeFileSync(path.join(outDir, 't1_dumpsys_display_filtered.txt'), filtered + (filtered ? '\n' : ''), 'utf8');
}
if (cmdPs.ok) fs.writeFileSync(path.join(outDir, 't1_ps_raw.txt'), cmdPs.stdout, 'utf8');
if (cmdDumpsysDisplay.ok) fs.writeFileSync(path.join(outDir, 't1_dumpsys_display_raw.txt'), cmdDumpsysDisplay.stdout, 'utf8');
if (cmdPs.ok) fs.writeFileSync(path.join(outDir, 't1_ps_filtered.txt'), (result.system.processSummary ? result.system.processSummary.filteredLines.join('\n') : '') + '\n', 'utf8');

console.log('[T1] node=' + result.runtime.nodeVersion + ' process.pid=' + result.runtime.processPid + ' myEngine.id=' + result.runtime.myEngine.id);
console.log('[T1] moduleLoaded=' + result.module.loaded + ' instancePresent=' + result.instance.present + ' constructor=' + result.instance.constructorName);
console.log('[T1] enabled=' + JSON.stringify(result.instance.enabled.value) + ' (' + result.instance.enabled.typeOf + ') serviceIsNull=' + result.instance.service.isNull + ' servicePresent=' + result.instance.service.present + ' serviceType=' + result.instance.service.typeOf);
console.log('[T1] typeof accessibilityInstance.takeScreenshot=' + JSON.stringify(result.instance.takeScreenshotType) + ' typeof accessibilityModule.takeScreenshot=' + JSON.stringify(result.module.moduleNamespaceTakeScreenshotType));
console.log('[T1] screen=' + JSON.stringify(result.screen) + ' preconditions.allPassed=' + result.preconditions.allPassed);
if (result.preconditions.blockedReason) console.log('[T1] BLOCKED: ' + result.preconditions.blockedReason);
console.log('[T1] virtualDisplayCount=' + (result.system.displaySummary ? result.system.displaySummary.virtualDisplayCount : null) + ' ids=' + JSON.stringify(result.system.displaySummary ? result.system.displaySummary.virtualDisplayIds : null));
console.log('[T1] accessibilityEnabled=' + JSON.stringify(result.system.secureAccessibilityEnabled) + ' botjsEnabled=' + (result.system.accessibilitySummary ? result.system.accessibilitySummary.botjsEnabled : null) + ' autojs6Enabled=' + (result.system.accessibilitySummary ? result.system.accessibilitySummary.autojs6Enabled : null) + ' botjsBound=' + (result.system.accessibilitySummary ? result.system.accessibilitySummary.botjsBound : null) + ' autojs6Bound=' + (result.system.accessibilitySummary ? result.system.accessibilitySummary.autojs6Bound : null));
console.log('[T1] result written: ' + outFile);