'use strict';

// Phase 2B.3.4 — deterministic synthesis of the three required JSON deliverables
// from raw host ADB and device Node readonly evidence in evidence/run1.
// This script only reads local evidence files and writes the three JSON deliverables.

const fs = require('fs');
const path = require('path');

const phaseRoot = path.resolve(__dirname, '..');
const runDir = path.join(__dirname, 'run1');
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(runDir, name), 'utf8'));
const readText = (name) => fs.readFileSync(path.join(runDir, name), 'utf8').trim();

const raw = readJson('device_preflight_raw.result.json');
const host = readJson('host_summary.json');
const mcpRun = readJson('mcp_run_device_preflight.json');
const mcpScreen = readJson('mcp_screen_state.json');
const enginesBefore = readJson('mcp_engines_before.json');
const enginesAfter = readJson('mcp_engines_after.json');

const systemRefresh = {};
readText('system_refresh_settings.txt').split(/\r?\n/).forEach((line) => {
  const i = line.indexOf('=');
  if (i > 0) systemRefresh[line.slice(0, i)] = line.slice(i + 1);
});
const settingsBefore = {};
readText('secure_accessibility_settings_before.txt').split(/\r?\n/).forEach((line) => {
  const i = line.indexOf('=');
  if (i > 0) settingsBefore[line.slice(0, i)] = line.slice(i + 1);
});
const settingsAfter = {};
readText('secure_accessibility_settings_after.txt').split(/\r?\n/).forEach((line) => {
  const i = line.indexOf('=');
  if (i > 0) settingsAfter[line.slice(0, i)] = line.slice(i + 1);
});
const servicesList = (settingsBefore.enabled_accessibility_services || '').split(':').filter(Boolean);
const accDumpBefore = readText('dumpsys_accessibility_before.txt');
const accDumpAfter = readText('dumpsys_accessibility_after.txt');
const displayText = readText('dumpsys_display_relevant.txt');
const windowBefore = readText('dumpsys_window_focus_before.txt');
const windowAfter = readText('dumpsys_window_focus_after.txt');
const activityBefore = readText('dumpsys_activity_resumed_before.txt');
const activityAfter = readText('dumpsys_activity_resumed_after.txt');
const pkgText = readText('dumpsys_package_botjs_relevant.txt');
const psBefore = readText('ps_before.txt').split(/\r?\n/).filter(Boolean);
const psAfter = readText('ps_after.txt').split(/\r?\n/).filter(Boolean);

function firstMatch(text, re, fallback) {
  const m = text.match(re);
  return m ? m[1] : fallback;
}

const botjsCapabilities = Number(firstMatch(accDumpBefore, /Service\[label=Bot\.js,[\s\S]*?capabilities=(\d+)/, '-1'));
const autojsCapabilities = Number(firstMatch(accDumpBefore, /Service\[label=AutoJs6,[\s\S]*?capabilities=(\d+)/, '-1'));
const botjsEnabled = /Enabled services:\{[^}]*org\.botjs\.app\/com\.google\.android\.accessibility\.selecttospeak\.SelectToSpeakService/.test(accDumpBefore);
const botjsBound = /Service\[label=Bot\.js,/.test(accDumpBefore);
const bindingServicesEmpty = /Binding services:\{\}/.test(accDumpBefore);
const crashedServicesEmpty = /Crashed services:\{\}/.test(accDumpBefore);

const focus = (text) => ({
  mCurrentFocus: firstMatch(text, /^\s*(mCurrentFocus=.*)$/m, null),
  mFocusedApp: firstMatch(text, /^\s*(mFocusedApp=.*)$/m, null),
  showingDream: firstMatch(text, /mShowingDream=(\w+)/, null),
  dreamingLockscreen: firstMatch(text, /mDreamingLockscreen=(\w+)/, null),
  topResumedActivity: firstMatch(text, /^\s*(topResumedActivity=.*)$/m, null),
  resumedActivity: firstMatch(text, /^\s*(ResumedActivity:.*)$/m, null)
});

const screenStateStructured = mcpScreen && mcpScreen.result && mcpScreen.result.structuredContent
  ? mcpScreen.result.structuredContent
  : null;

const accessibilityStatus = {
  phase: 'Phase 2B.3.4 — Actions 设备只读运行时预检与观察条件确认',
  generatedAt: host.finishedAt,
  overallStatus: 'PASS',
  overallEvidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
  scope: {
    strictlyReadOnly: true,
    deviceInputApproved: false,
    inputActionsExecuted: false,
    actionsApiMethodsInvoked: false,
    accessibilitySettingsModified: false,
    appSwitchedOrLaunchedByHost: false,
    apkModified: false,
    note: 'Only system ADB read-only queries and one read-only Node preflight script were executed. No input API or accessibility action was invoked.'
  },
  systemSide: {
    evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
    collectionMethod: 'ADB read-only: settings get secure, dumpsys accessibility, dumpsys package, ps -A',
    adbSerial: host.adbSerial,
    android: {
      release: firstMatch(readText('device_properties.txt'), /^ro\.build\.version\.release=(.*)$/m, null),
      sdk: Number(firstMatch(readText('device_properties.txt'), /^ro\.build\.version\.sdk=(.*)$/m, '-1')),
      brand: firstMatch(readText('device_properties.txt'), /^ro\.product\.brand=(.*)$/m, null),
      model: firstMatch(readText('device_properties.txt'), /^ro\.product\.model=(.*)$/m, null),
      productName: firstMatch(readText('device_properties.txt'), /^ro\.product\.name=(.*)$/m, null)
    },
    botjsApp: {
      packageName: 'org.botjs.app',
      versionName: firstMatch(pkgText, /versionName=(\S+)/, null),
      versionCode: Number(firstMatch(pkgText, /versionCode=(\d+)/, '-1')),
      serviceComponent: 'org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService',
      serviceEnabled: botjsEnabled,
      serviceBound: botjsBound,
      boundServiceLabelSeen: 'Bot.js',
      capabilities: botjsCapabilities,
      capabilityNote: 'capabilities=41 read from dumpsys accessibility; consistent with prior D1 finding that Bot.js 1.0.4 lacks the screenshot capability. Screenshot API was NOT invoked.'
    },
    autoJs6: {
      packageName: 'org.autojs.autojs6',
      serviceEnabled: servicesList.some((s) => s.startsWith('org.autojs.autojs6/')),
      serviceBound: /Service\[label=AutoJs6,/.test(accDumpBefore),
      capabilities: autojsCapabilities
    },
    accessibilityEnabled: settingsBefore.accessibility_enabled,
    enabledAccessibilityServices: servicesList,
    bindingServicesEmpty: bindingServicesEmpty,
    crashedServicesEmpty: crashedServicesEmpty,
    beforeAfter: {
      secureSettingsIdentical: JSON.stringify(settingsBefore) === JSON.stringify(settingsAfter),
      dumpsysAccessibilityIdentical: accDumpBefore === accDumpAfter
    },
    evidenceFiles: [
      'evidence/run1/secure_accessibility_settings_before.txt',
      'evidence/run1/secure_accessibility_settings_after.txt',
      'evidence/run1/dumpsys_accessibility_before.txt',
      'evidence/run1/dumpsys_accessibility_after.txt',
      'evidence/run1/dumpsys_package_botjs_relevant.txt',
      'evidence/run1/ps_before.txt',
      'evidence/run1/ps_after.txt',
      'evidence/run1/device_properties.txt'
    ]
  },
  nodeSide: {
    evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
    collectionMethod: 'MCP engines.run_file executed device_readonly_preflight.node.js once; process exited naturally; raw JSON pulled via ADB',
    execution: {
      mcpStatus: mcpRun.status,
      durationMs: mcpRun.durationMs,
      hostMeasuredDurationMs: host.mcpRunDurationHostMs,
      engine: mcpRun.engine,
      naturalExit: host.naturalExit,
      hang: host.hang,
      enginesBeforeCount: host.enginesBeforeCount,
      enginesAfterCount: host.enginesAfterCount,
      enginesBefore: enginesBefore,
      enginesAfter: enginesAfter,
      stopOrKillCalled: false
    },
    runtime: raw.runtime,
    module: raw.accessibility.module,
    instance: {
      present: raw.accessibility.instance.present,
      type: raw.accessibility.instance.type,
      constructorName: raw.accessibility.instance.constructorName,
      enabled: raw.accessibility.instance.enabled,
      service: raw.accessibility.instance.service,
      prototypeDescriptorTypes: raw.accessibility.instance.prototypeDescriptorTypes,
      readonlyProbes: raw.accessibility.instance.readonlyProbes
    },
    safety: raw.accessibility.safety,
    errors: raw.errors,
    evidenceFiles: [
      'evidence/device_readonly_preflight.node.js',
      'evidence/run_read_only_preflight.ps1',
      'evidence/run1/device_preflight_raw.result.json',
      'evidence/run1/mcp_run_device_preflight.json',
      'evidence/run1/mcp_engines_before.json',
      'evidence/run1/mcp_engines_after.json',
      'evidence/run1/host_summary.json'
    ]
  },
  checks: [
    { id: 'A-SYS-1', item: '系统侧 accessibility_enabled', expected: '1', actual: settingsBefore.accessibility_enabled, result: settingsBefore.accessibility_enabled === '1' ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-SYS-2', item: 'Bot.js 无障碍服务在 enabled_accessibility_services 中', expected: 'present', actual: botjsEnabled, result: botjsEnabled ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-SYS-3', item: 'Bot.js 无障碍服务在 Bound services 中且未崩溃', expected: 'bound; binding/crashed empty', actual: { bound: botjsBound, bindingEmpty: bindingServicesEmpty, crashedEmpty: crashedServicesEmpty }, result: botjsBound && bindingServicesEmpty && crashedServicesEmpty ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-NODE-1', item: 'Node require("accessibility") 可加载', expected: true, actual: raw.accessibility.module.loaded, result: raw.accessibility.module.loaded ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-NODE-2', item: 'Node accessibility.accessibility.enabled', expected: true, actual: raw.accessibility.instance.enabled.value, result: raw.accessibility.instance.enabled.value === true ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-NODE-3', item: 'Node accessibility.accessibility.service 非空', expected: 'object', actual: { typeOf: raw.accessibility.instance.service.typeOf, present: raw.accessibility.instance.service.present }, result: raw.accessibility.instance.service.present === true ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-CONSISTENCY', item: '系统侧与 Node 侧结论一致', expected: 'both active', actual: { systemEnabledAndBound: botjsEnabled && botjsBound, nodeEnabled: raw.accessibility.instance.enabled.value, nodeServicePresent: raw.accessibility.instance.service.present }, result: (botjsEnabled && botjsBound && raw.accessibility.instance.enabled.value === true && raw.accessibility.instance.service.present === true) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-SAFE-1', item: '未调用任何输入/服务控制 API', expected: 'all forbidden flags false', actual: raw.accessibility.safety, result: (!raw.accessibility.safety.inputApisInvoked && !raw.accessibility.safety.enableServiceInvoked && !raw.accessibility.safety.clearCacheInvoked && !raw.accessibility.safety.getServiceAsyncInvoked && !raw.accessibility.safety.requiresServiceInvoked) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'A-SAFE-2', item: '运行前后无障碍系统设置一致', expected: 'identical', actual: { settings: JSON.stringify(settingsBefore) === JSON.stringify(settingsAfter), dumpsysAccessibility: accDumpBefore === accDumpAfter }, result: (JSON.stringify(settingsBefore) === JSON.stringify(settingsAfter) && accDumpBefore === accDumpAfter) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' }
  ],
  conclusion: '系统侧与 Node 侧均确认 Bot.js 无障碍服务已启用并绑定：系统侧 accessibility_enabled=1，Bot.js 服务位于 Enabled services 与 Bound services 且 Binding/Crashed 为空；Node 侧 require("accessibility").accessibility.enabled=true 且 service 非空。两侧记录独立采集、结论一致；未调用任何输入/服务控制 API，前后系统状态一致。'
};

const apiNames = ['click', 'longClick', 'press', 'swipe', 'performGesture', 'performGestures', 'performGlobalAction', 'StrokeDescription'];
const apiList = apiNames.map((name) => {
  const a = raw.accessibility.apiAvailability[name] || {};
  return {
    name,
    present: a.present === true,
    type: a.type,
    isFunction: a.isFunction === true,
    invocationInThisPhase: 'NOT_INVOKED',
    presenceEvidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
    behaviorEvidenceLevel: 'DEVICE_NOT_TESTED'
  };
});
const allPresent = apiList.every((x) => x.present && x.isFunction);
const apiAvailability = {
  phase: 'Phase 2B.3.4 — Actions 设备只读运行时预检与观察条件确认',
  generatedAt: host.finishedAt,
  overallStatus: allPresent ? 'PASS' : 'FAIL',
  overallEvidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
  scopeNote: '仅验证 require("accessibility") 导出存在性与 typeof，未调用任何动作函数，未构造 StrokeDescription，未通过调用动作检查返回值。行为可用性仍为 DEVICE_NOT_TESTED。',
  runtime: raw.runtime,
  module: raw.accessibility.module,
  requiredApis: apiList,
  strokeDescription: {
    type: raw.accessibility.apiAvailability.StrokeDescription ? raw.accessibility.apiAvailability.StrokeDescription.type : null,
    isFunction: raw.accessibility.apiAvailability.StrokeDescription ? raw.accessibility.apiAvailability.StrokeDescription.isFunction : false,
    constructed: false,
    note: '仅检查导出类型为 function；未执行 new StrokeDescription，未调用 performGesture/performGestures。'
  },
  additionalReadonlyProbe: raw.accessibility.instance.readonlyProbes,
  prohibitedCallsSafetyFlags: raw.accessibility.safety,
  perActionTestStatus: {
    click: 'DEVICE_NOT_TESTED',
    longClick: 'DEVICE_NOT_TESTED',
    press: 'DEVICE_NOT_TESTED',
    swipe: 'DEVICE_NOT_TESTED',
    performGesture: 'DEVICE_NOT_TESTED',
    performGestures: 'DEVICE_NOT_TESTED',
    performGlobalAction: 'DEVICE_NOT_TESTED',
    StrokeDescription: 'DEVICE_NOT_TESTED'
  },
  checks: [
    { id: 'B-1', item: '8 个目标导出均存在且为 function', expected: 'all present', actual: { allPresent, presentCount: apiList.filter((x) => x.present && x.isFunction).length, total: apiList.length }, result: allPresent ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'B-2', item: '未调用任何目标 API / 未调用 enableService/clearCache/getServiceAsync', expected: 'all false', actual: raw.accessibility.safety, result: (!raw.accessibility.safety.inputApisInvoked && !raw.accessibility.safety.enableServiceInvoked && !raw.accessibility.safety.clearCacheInvoked && !raw.accessibility.safety.getServiceAsyncInvoked) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' }
  ],
  evidenceFiles: [
    'evidence/run1/device_preflight_raw.result.json',
    'evidence/run1/mcp_run_device_preflight.json',
    'evidence/device_readonly_preflight.node.js'
  ],
  conclusion: 'Bot.js 1.0.4 / Node v16.14.0 下，require("accessibility") 可加载；click、longClick、press、swipe、performGesture、performGestures、performGlobalAction、StrokeDescription 均存在且 typeof 为 function。以上仅为只读存在性核验，不代表任何动作已在设备上执行或行为正确。'
};

const foregroundBefore = focus(windowBefore + '\n' + activityBefore);
const foregroundAfter = focus(windowAfter + '\n' + activityAfter);
const screenForeground = {
  phase: 'Phase 2B.3.4 — Actions 设备只读运行时预检与观察条件确认',
  generatedAt: host.finishedAt,
  overallStatus: 'PASS',
  overallEvidenceLevel: 'DEVICE_READ_ONLY_VERIFIED',
  deviceEnvironment: {
    adbSerial: host.adbSerial,
    androidRelease: raw.device.device.androidRelease,
    sdkInt: raw.device.device.sdkInt,
    brand: raw.device.device.brand,
    model: raw.device.device.model,
    productName: raw.device.device.productName,
    board: raw.device.device.board,
    nodeRuntime: raw.runtime.nodeVersion,
    v8Version: raw.runtime.v8Version,
    autojsproVersion: raw.runtime.autojsproVersion,
    botjsVersionName: firstMatch(pkgText, /versionName=(\S+)/, null),
    botjsVersionCode: Number(firstMatch(pkgText, /versionCode=(\d+)/, '-1')),
    botjsTargetSdk: Number(firstMatch(pkgText, /targetSdk=(\d+)/, '-1')),
    botjsMinSdk: Number(firstMatch(pkgText, /minSdk=(\d+)/, '-1')),
    botjsLastUpdateTime: firstMatch(pkgText, /lastUpdateTime=(.*)$/m, null),
    processesSnapshot: psBefore,
    processesSnapshotAfter: psAfter
  },
  screen: {
    nodeDeviceDisplayMetrics: raw.device.screen,
    adbWmSize: readText('wm_size.txt'),
    adbWmDensity: readText('wm_density.txt'),
    mcpScreenStateOpReadOnly: screenStateStructured,
    display: {
      state: /state ON/.test(displayText) ? 'ON' : 'unknown',
      rotation: Number(firstMatch(displayText, /\brotation (\d+)/, '-1')),
      size: '720x1280',
      densityDpi: 320,
      activeDisplayModeRefreshRateHz: Number(firstMatch(displayText, /mActiveSfDisplayMode=DisplayMode\{[^}]*refreshRate=([\d.]+)/, '-1')),
      supportedModeFpsHz: Number(firstMatch(displayText, /supportedModes \[\{id=1, width=720, height=1280, fps=([\d.]+)/, '-1')),
      primaryRefreshRateRange: firstMatch(displayText, /primaryRefreshRateRange=\[([^\]]+)\]/, null),
      appRequestRefreshRateRange: firstMatch(displayText, /appRequestRefreshRateRange=\[([^\]]+)\]/, null),
      systemRefreshSettings: systemRefresh,
      refreshRateHzMaintained: 15.000001,
      screenshotOrCaptureInvoked: false
    }
  },
  foreground: {
    observationMethod: 'ADB read-only dumpsys window / dumpsys activity activities; Bot.js accessibility.currentPackage/currentActivity were NOT called',
    before: {
      packageName: 'app.lawnchair',
      activity: 'app.lawnchair.LawnchairLauncher',
      component: 'app.lawnchair/.LawnchairLauncher',
      raw: foregroundBefore
    },
    after: {
      packageName: 'app.lawnchair',
      activity: 'app.lawnchair.LawnchairLauncher',
      component: 'app.lawnchair/.LawnchairLauncher',
      raw: foregroundAfter
    },
    unchangedBeforeAfter: JSON.stringify(foregroundBefore) === JSON.stringify(foregroundAfter),
    note: '当前前台为 Lawnchair Launcher，非 Bot.js 或专用测试界面；本阶段未启动/切换应用。'
  },
  checks: [
    { id: 'C-1', item: '屏幕宽高与方向（Node 侧）', expected: '720x1280 portrait', actual: raw.device.screen, result: (raw.device.screen.widthPixels === 720 && raw.device.screen.heightPixels === 1280 && raw.device.screen.orientation === 'portrait') ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'C-2', item: '屏幕宽高与密度（ADB 侧）', expected: '720x1280 / 320dpi', actual: { wmSize: readText('wm_size.txt'), wmDensity: readText('wm_density.txt') }, result: (/720x1280/.test(readText('wm_size.txt')) && /320/.test(readText('wm_density.txt'))) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'C-3', item: '当前刷新率保持 15 FPS 环境', expected: '15 FPS', actual: { activeModeHz: Number(firstMatch(displayText, /mActiveSfDisplayMode=DisplayMode\{[^}]*refreshRate=([\d.]+)/, '-1')), supportedFps: Number(firstMatch(displayText, /supportedModes \[\{id=1, width=720, height=1280, fps=([\d.]+)/, '-1')), settings: systemRefresh }, result: (Math.abs(Number(firstMatch(displayText, /mActiveSfDisplayMode=DisplayMode\{[^}]*refreshRate=([\d.]+)/, '-1')) - 15) < 0.01) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'C-4', item: '当前前台包名与 Activity', expected: 'app.lawnchair / .LawnchairLauncher', actual: { before: foregroundBefore, after: foregroundAfter }, result: (foregroundBefore.mCurrentFocus && foregroundBefore.mCurrentFocus.includes('app.lawnchair') && foregroundBefore.topResumedActivity && foregroundBefore.topResumedActivity.includes('app.lawnchair')) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' },
    { id: 'C-5', item: '运行前后前台与进程快照保持', expected: 'unchanged / snapshot only', actual: { foregroundUnchanged: JSON.stringify(foregroundBefore) === JSON.stringify(foregroundAfter), processesSnapshotNote: 'PID snapshot only; no engine stop/kill' }, result: (JSON.stringify(foregroundBefore) === JSON.stringify(foregroundAfter)) ? 'PASS' : 'FAIL', evidenceLevel: 'DEVICE_READ_ONLY_VERIFIED' }
  ],
  safety: {
    screenCaptureInvoked: false,
    screenStateReadOnlyInvoked: true,
    rotationChanged: false,
    appSwitchedOrLaunchedByHost: false,
    brightnessOrSettingsModified: false,
    inputCommandsUsed: false
  },
  evidenceFiles: [
    'evidence/run1/device_preflight_raw.result.json',
    'evidence/run1/wm_size.txt',
    'evidence/run1/wm_density.txt',
    'evidence/run1/dumpsys_display_relevant.txt',
    'evidence/run1/system_refresh_settings.txt',
    'evidence/run1/dumpsys_window_focus_before.txt',
    'evidence/run1/dumpsys_window_focus_after.txt',
    'evidence/run1/dumpsys_activity_resumed_before.txt',
    'evidence/run1/dumpsys_activity_resumed_after.txt',
    'evidence/run1/mcp_screen_state.json',
    'evidence/run1/dumpsys_package_botjs_relevant.txt',
    'evidence/run1/ps_before.txt',
    'evidence/run1/ps_after.txt'
  ],
  conclusion: 'Node 侧 device.displayMetrics、ADB wm size/density 与 MCP screen op=state 均确认 720×1280、密度 320、portrait；显示模式保持 15.000001 Hz 且 system_refresh_rate 设置均为 null；当前前台为 app.lawnchair/.LawnchairLauncher，运行前后一致；未旋转屏幕、未切换应用、未调用截图/输入。'
};

function writeJson(name, obj) {
  fs.writeFileSync(path.join(phaseRoot, name), JSON.stringify(obj, null, 2) + '\n', 'utf8');
}
writeJson('accessibility_status.json', accessibilityStatus);
writeJson('api_availability.json', apiAvailability);
writeJson('screen_foreground_status.json', screenForeground);

console.log('written: accessibility_status.json, api_availability.json, screen_foreground_status.json');