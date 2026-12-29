'use strict';

/*
 * Phase 2B.3.9 — Node.js 16 static and evidence consistency validator.
 * No device interaction, no production-code writes, deterministic output.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const phaseDir = __dirname;
const repoRoot = path.resolve(phaseDir, '..', '..', '..', '..');
const hostPath = path.join(phaseDir, 'evidence', 'preflight', 'host_preflight_summary.json');
const probePath = path.join(phaseDir, 'evidence', 'preflight', 'device_readonly_probe_raw.result.json');
const supplementPath = path.join(phaseDir, 'evidence', 'preflight', 'post_probe_process_detail.txt');
const probeScriptPath = path.join(phaseDir, 'device_readonly_probe.node.js');
const hostScriptPath = path.join(phaseDir, 'run_readonly_preflight.ps1');
const buildScriptPath = path.join(phaseDir, 'build_results.node.js');
const resultsPath = path.join(repoRoot, 'reports', 'phase-2b-3-9-results.json');
const reportPath = path.join(repoRoot, 'reports', 'phase-2b-3-9-root-automator2-minimal-validation.md');
const outPath = path.join(phaseDir, 'results', 'phase_2b_3_9_validation.result.json');
const baselineCommit = '267dbf775967beda97c361c49e497deb64d4b6ed';
const expectedApkSha = '07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175';

const checks = [];
function check(name, cond, actual) {
    checks.push({ check: name, result: cond ? 'PASS' : 'FAIL', actual: actual === undefined ? null : actual });
}
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function sha256(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
function stripComments(src) { return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1'); }

let host = null, probe = null, results = null, report = '', supplement = '';
try { host = readJson(hostPath); check('host_summary_exists', true); } catch (e) { check('host_summary_exists', false, String(e)); }
try { probe = readJson(probePath); check('probe_raw_exists', true); } catch (e) { check('probe_raw_exists', false, String(e)); }
try { results = readJson(resultsPath); check('results_json_exists', true); } catch (e) { check('results_json_exists', false, String(e)); }
try { report = fs.readFileSync(reportPath, 'utf8'); check('report_md_exists', report.length > 2000, report.length); } catch (e) { check('report_md_exists', false, String(e)); }
try { supplement = fs.readFileSync(supplementPath, 'utf8'); check('supplement_process_detail_exists', supplement.indexOf('pid 4669') !== -1 && supplement.indexOf('Lawnchair') !== -1, supplement.length); } catch (e) { check('supplement_process_detail_exists', false, String(e)); }

// Static source checks: probe must not create session or press/click.
const probeSrc = fs.readFileSync(probeScriptPath, 'utf8');
const probeCode = stripComments(probeSrc);
const forbiddenProbe = [
    [/rootAutomatorModule\.createRootAutomator2\s*\(/, 'rootAutomatorModule.createRootAutomator2(...)'],
    [/\bra\.press\s*\(/, 'ra.press(...)'],
    [/\bra\.tap\s*\(/, 'ra.tap(...)'],
    [/\bra\.exit\s*\(/, 'ra.exit(...)'],
    [/actions\.click\s*\(/, 'actions.click(...)'],
    [/accessibilityModule\.click\s*\(/, 'accessibilityModule.click(...)'],
    [/\.longClick\s*\(/, '.longClick(...)'],
    [/\.swipe\s*\(/, '.swipe(...)'],
    [/\.gestures?\s*\(/, '.gesture(s)(...)'],
    [/\.touchDown\s*\(/, '.touchDown(...)'],
    [/\.touchMove\s*\(/, '.touchMove(...)'],
    [/\.touchUp\s*\(/, '.touchUp(...)'],
    [/UiObject/, 'UiObject reference']
];
const forbiddenHits = [];
forbiddenProbe.forEach(function (pair) { if (pair[0].test(probeCode)) forbiddenHits.push(pair[1]); });
check('static_probe_no_forbidden_session_or_input_calls', forbiddenHits.length === 0, forbiddenHits);
check('static_probe_has_readonly_root_checks', /shellModule\.checkAccess\('root'\)/.test(probeCode) && /shellModule\.isRootAvailable\(\)/.test(probeCode), true);
const idExecMatches = probeCode.match(/shellModule\.exec\('id',\s*\{\s*root:\s*true\s*\}\)/g) || [];
check('static_probe_root_id_readonly_exec_count_1', idExecMatches.length === 1, idExecMatches.length);
check('static_probe_has_no_input_commands', !/input\s+(tap|swipe|keyevent|text)/i.test(probeCode) && !/shell\.Tap|shell\.Swipe|shell\.SendKey/.test(probeCode), true);

const hostSrc = fs.readFileSync(hostScriptPath, 'utf8');
const hostCode = stripComments(hostSrc);
check('static_host_no_input_or_app_launch_or_kill', !/Invoke-Adb\s+@\('shell',\s*'input'/.test(hostCode) && !/Invoke-Adb\s+@\('shell',\s*'am',\s*'start'/.test(hostCode) && !/force-stop/.test(hostCode) && !/op\s*=\s*'stop'/.test(hostCode) && !/Stop-Process/.test(hostCode), true);
check('static_host_has_readonly_apis_and_mcp_probe', hostCode.indexOf('Mcp-Tool') !== -1 && hostCode.indexOf("op = 'run_file'") !== -1 && hostCode.indexOf('Get-DeviceFileSha') !== -1, true);
check('static_build_and_host_files_exist', fs.existsSync(buildScriptPath) && fs.existsSync(hostScriptPath), true);

// Git / production immutability.
try {
    const gitRoot = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    check('git_repo_root', path.resolve(gitRoot) === path.resolve(repoRoot), gitRoot);
    let ancestorOk = false;
    try { execFileSync('git', ['-C', repoRoot, 'merge-base', '--is-ancestor', baselineCommit, 'HEAD'], { stdio: 'pipe' }); ancestorOk = true; } catch (_) { ancestorOk = false; }
    check('baseline_is_ancestor_of_HEAD', ancestorOk, baselineCommit);
    const diff = execFileSync('git', ['-C', repoRoot, 'diff', '--name-only', baselineCommit, '--', 'platform', 'main.node.js', 'config'], { encoding: 'utf8' }).trim();
    check('production_paths_unchanged_vs_baseline', diff === '', diff || '(none)');
} catch (e) { check('git_checks', false, String(e)); }
check('validator_self_exists', fs.existsSync(__filename), true);

// Host summary checks.
if (host) {
    check('host_overall_BLOCKED', host.overallStatus === 'BLOCKED', host.overallStatus);
    check('host_stop_reason_foreground_no_input', host.stopReason === 'INITIAL_FOREGROUND_GATE_FAILED_NO_INPUT', host.stopReason);
    check('host_git_head_baseline', host.git && host.git.head === baselineCommit && host.git.baselineMatch === true, host.git ? host.git.head : null);
    check('host_production_diff_empty', host.git && Array.isArray(host.git.productionDiffVsBaseline) && host.git.productionDiffVsBaseline.length === 0, host.git ? host.git.productionDiffVsBaseline : null);
    check('host_apk_identity_sha_match', host.preflight && host.preflight.botjs && host.preflight.botjs.versionName === '1.0.4' && host.preflight.botjs.versionCode === '10004' && host.preflight.botjs.actualApkSha256 === expectedApkSha, host.preflight ? host.preflight.botjs : null);
    check('host_device_android12_sdk32', host.preflight && host.preflight.deviceOs && host.preflight.deviceOs.androidRelease === '12' && host.preflight.deviceOs.sdk === '32', host.preflight ? host.preflight.deviceOs : null);
    check('host_adb_unique_connected', host.checks.adbUniqueConnected === true, host.checks.adbUniqueConnected);
    check('host_screen_and_mcp_screen_ok', host.checks.screen720x1280Portrait320Rotation0 === true && host.checks.mcpScreenStateOk === true, { screen: host.checks.screen720x1280Portrait320Rotation0, mcp: host.checks.mcpScreenStateOk });
    check('host_accessibility_ok', host.checks.accessibilityEnabledAndBotjsBound === true, host.checks.accessibilityEnabledAndBotjsBound);
    check('host_no_app_process_residual_before', host.checks.noResidualRootAutomatorAppProcess === true, host.checks.noResidualRootAutomatorAppProcess);
    check('host_engines_before_zero', host.checks.mcpEnginesBeforeZero === true, host.checks.mcpEnginesBeforeZero);
    check('host_foreground_gate_failed', host.checks.safetyTestActivityForeground === false && Array.isArray(host.failures) && host.failures.join(' ').indexOf('SafetyTestActivity is not the foreground') !== -1, host.failures);
    check('host_preflight_overall_failed', host.checks.hostPreflightAllGatesPassed === false && host.preflight.passedAllHostGates === false, host.preflight.passedAllHostGates);
    check('host_foreground_actual_lawnchair', host.preflight && host.preflight.foreground && (host.preflight.foreground.focus || []).join(' ').indexOf('app.lawnchair/app.lawnchair.LawnchairLauncher') !== -1 && (host.preflight.foreground.resumed || []).join(' ').indexOf('app.lawnchair/.LawnchairLauncher') !== -1, host.preflight ? host.preflight.foreground : null);
    check('host_probe_invoked_once_natural_exit_pulled', host.probeRun && host.probeRun.invoked === true && host.probeRun.invocationCount === 1 && host.probeRun.mcpStatus === 'finished' && host.probeRun.naturalExit === true && host.probeRun.resultPulled === true, host.probeRun ? { count: host.probeRun.invocationCount, mcp: host.probeRun.mcpStatus, natural: host.probeRun.naturalExit, pulled: host.probeRun.resultPulled } : null);
    check('host_probe_execution_status_blocked', host.probeRun && host.probeRun.deviceExecutionStatus === 'READONLY_PREFLIGHT_BLOCKED', host.probeRun ? host.probeRun.deviceExecutionStatus : null);
    check('host_safety_all_no_input', host.safety && host.safety.hostReadOnlyAdbQueriesOnly === true && host.safety.adbInputCommandsUsed === false && host.safety.rootAutomatorSessionCreated === false && host.safety.pressInvoked === false && host.safety.accessibilityInputInvoked === false && host.safety.actionsInputInvoked === false && host.safety.shellInputCommandInvoked === false && host.safety.screenshotOrMediaProjectionUsed === false && host.safety.appLaunchedSwitchedOrRecreated === false && host.safety.settingsModifiedOrApkChanged === false && host.safety.engineStopKillOrForceStopUsed === false && host.safety.productionCodeModifiedByHost === false, host.safety);
    check('host_post_foreground_screen_accessibility_unchanged', host.post && host.post.foregroundUnchanged === true && host.post.screenIs720x1280_320_rotation0 === true && host.post.accessibilitySettingsUnchanged === true, host.post ? { fg: host.post.foregroundUnchanged, screen: host.post.screenIs720x1280_320_rotation0, acc: host.post.accessibilitySettingsUnchanged } : null);
    check('host_post_process_changed_truthfully_recorded', host.post && host.post.processListRelevantUnchanged === false && host.checks.postStateUnchanged === false, host.post ? { procs: host.post.processListRelevantUnchanged, composite: host.checks.postStateUnchanged } : null);
}

// Device probe checks.
if (probe) {
    check('probe_status_blacked_zero_input', probe.executionStatus === 'READONLY_PREFLIGHT_BLOCKED', probe.executionStatus);
    check('probe_safety_zero_session_press_tap_exit_clicks', probe.safety && probe.safety.readOnlyProbe === true && probe.safety.createRootAutomator2CallCount === 0 && probe.safety.rootAutomatorSessionCreated === false && probe.safety.pressCallCount === 0 && probe.safety.tapCallCount === 0 && probe.safety.touchDownCallCount === 0 && probe.safety.touchMoveCallCount === 0 && probe.safety.touchUpCallCount === 0 && probe.safety.exitCallCount === 0 && probe.safety.accessibilityClickCallCount === 0 && probe.safety.actionsClickCallCount === 0 && probe.safety.shellInputCommandCount === 0 && probe.safety.screenshotTaken === false && probe.safety.appSwitchedByScript === false && probe.safety.settingsModified === false, probe.safety);
    check('probe_runtime_node16_14_0', probe.runtime && probe.runtime.nodeVersion === 'v16.14.0', probe.runtime ? probe.runtime.nodeVersion : null);
    check('probe_root_checks_true', probe.root && probe.root.checked === true && probe.root.checkAccess && probe.root.checkAccess.value === true && probe.root.checkAccess.timedOut === false && probe.root.isRootAvailable && probe.root.isRootAvailable.value === true && probe.root.isRootAvailable.timedOut === false, probe.root ? { check: probe.root.checkAccess, avail: probe.root.isRootAvailable } : null);
    check('probe_root_id_uid0', probe.root && probe.root.idRoot && probe.root.idRoot.code === 0 && /uid=0\(root\)/.test(probe.root.idRoot.stdout || '') && probe.root.availability === 'AVAILABLE', probe.root ? probe.root.idRoot : null);
    const api = probe.rootAutomatorApi || {};
    const sc = api.sourceChecks || {};
    const allNeedles = ['createRootAutomator2_function', 'createRootAutomator2_export', 'press_method', 'exit_method', 'tap_calls_press', 'tap_timeout_5'];
    check('probe_api_module_and_create_function', api.moduleLoaded === true && api.createRootAutomator2IsFunction === true && api.createRootAutomator2Type === 'function' && Array.isArray(api.exportsKeys) && api.exportsKeys.indexOf('createRootAutomator2') !== -1, { keys: api.exportsKeys, type: api.createRootAutomator2Type });
    check('probe_api_device_source_all_methods_found', api.sourceFileReadable === true && api.sourceBytes === 23508 && api.sourceSha256 === 'b88c745c82613bf63097a9302f502857579ac09018b52895af34a6f5567d9a3e' && allNeedles.every(function (k) { return sc[k] && sc[k].found === true; }), { sha: api.sourceSha256, bytes: api.sourceBytes });
    check('probe_api_no_session_press_tap_exit', api.sessionCreated === false && api.pressCallCount === 0 && api.tapCallCount === 0 && api.exitCallCount === 0, { session: api.sessionCreated, press: api.pressCallCount, tap: api.tapCallCount, exit: api.exitCallCount });
    check('probe_accessibility_enabled_and_lawnchair_active', probe.accessibility && probe.accessibility.moduleLoaded === true && probe.accessibility.enabled === true && probe.accessibility.servicePresent === true && probe.accessibility.rootPackageName === 'app.lawnchair' && probe.accessibility.rootClassName === 'android.widget.FrameLayout' && probe.accessibility.targetWindowPresent === false && probe.accessibility.targetWindowCount === 0, probe.accessibility ? { enabled: probe.accessibility.enabled, service: probe.accessibility.servicePresent, pkg: probe.accessibility.rootPackageName, target: probe.accessibility.targetWindowPresent } : null);
    check('probe_active_window_is_lawnchair', Array.isArray(probe.accessibility.windows) && probe.accessibility.windows.filter(function (w) { return w.active === true; }).length === 1 && probe.accessibility.windows.filter(function (w) { return w.active === true; })[0].title === 'Lawnchair', probe.accessibility ? probe.accessibility.windows : null);
    check('probe_target_nodes_absent', probe.accessibility && probe.accessibility.traversal && Object.keys(probe.accessibility.traversal.targetNodesFound || {}).length === 0 && probe.accessibility.traversal.targetNodeCounts && Object.keys(probe.accessibility.traversal.targetNodeCounts).length === 0, probe.accessibility && probe.accessibility.traversal ? { targetCounts: probe.accessibility.traversal.targetNodeCounts, nodeCount: probe.accessibility.traversal.nodeCount } : null);
    check('probe_gate_blocked_foreground', probe.gateEvaluation && probe.gateEvaluation.allGatesPassed === false && probe.gateEvaluation.targetForegroundByAccessibilityRoot === false && probe.gateEvaluation.failures.indexOf('SAFETY_TEST_UI_NOT_FOREGROUND') !== -1 && probe.gateEvaluation.rootAvailable === true && probe.gateEvaluation.rootAutomatorApiCreateFunctionPresent === true, probe.gateEvaluation);
    check('probe_foreground_assessment_not_target', probe.foregroundAssessment && probe.foregroundAssessment.isTargetAppForegroundByProbe === false && probe.foregroundAssessment.currentAccessibilityRootPackage === 'app.lawnchair', probe.foregroundAssessment);
}

// Cross-consistency checks.
if (results && host && probe) {
    check('results_verdict_blocked_zero_input', results.finalVerdict === 'BLOCKED' && results.finalVerdictReason === 'INITIAL_FOREGROUND_GATE_FAILED_NO_INPUT' && results.summary && results.summary.actualRealInputCount === 0 && results.summary.authorizedRealInputLimit === 1 && results.summary.createRootAutomator2CallCount === 0 && results.summary.rootAutomatorSessionCreated === false && results.summary.pressCallCount === 0 && results.summary.tapCallCount === 0 && results.summary.exitCallCount === 0, results.summary);
    check('results_layers_root_available_session_press_not_attempted_target_unverified', results.rootPermission && results.rootPermission.availability === 'AVAILABLE' && results.session && results.session.status === 'NOT_ATTEMPTED' && results.press && results.press.status === 'NOT_ATTEMPTED' && results.targetUiObservation && results.targetUiObservation.status === 'TARGET_EFFECT_UNVERIFIED' && results.sessionCleanup && results.sessionCleanup.status === 'NOT_APPLICABLE_NO_SESSION_CREATED', { root: results.rootPermission && results.rootPermission.availability, session: results.session && results.session.status, press: results.press && results.press.status, target: results.targetUiObservation && results.targetUiObservation.status, cleanup: results.sessionCleanup && results.sessionCleanup.status });
    check('results_safety_zero_inputs', results.safety && results.safety.actualRealInputCount === 0 && results.safety.rootAutomatorPressInvocationCount === 0 && results.safety.rootAutomatorTapInvocationCount === 0 && results.safety.rootAutomatorCreateSessionInvocationCount === 0 && results.safety.rootAutomatorExitInvocationCount === 0 && results.safety.officialAccessibilityClickInvocationCount === 0 && results.safety.actionsClickInvocationCount === 0 && results.safety.appLaunchedSwitchedOrRecreated === false && results.safety.screenshotOrMediaProjectionUsed === false, results.safety);
    check('results_hashes_match_evidence', results.evidence && results.evidence.hostSummarySha256 === sha256(hostPath) && results.evidence.probeResultSha256 === sha256(probePath) && results.evidence.probeScriptSha256 === sha256(probeScriptPath) && results.evidence.hostScriptSha256 === sha256(hostScriptPath), results.evidence);
    check('results_residual_process_recorded', results.summary && Array.isArray(results.summary.residualSuProcessesObserved) && results.summary.residualSuProcessesObserved.indexOf(1881) !== -1 && results.summary.residualSuProcessesObserved.indexOf(4669) !== -1 && results.summary.residualRootAutomatorServerProcess === false, results.summary ? results.summary.residualSuProcessesObserved : null);
}
if (report) {
    check('report_contains_key_findings', report.indexOf('最终判定：BLOCKED') !== -1 && report.indexOf('app.lawnchair') !== -1 && report.indexOf('07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175') !== -1 && report.indexOf('createRootAutomator2()') !== -1 && report.indexOf('4669') !== -1 && report.indexOf('TARGET_EFFECT_UNVERIFIED') !== -1 && report.indexOf('实际真实输入次数为 0') !== -1, true);
}

const passCount = checks.filter(function (c) { return c.result === 'PASS'; }).length;
const failCount = checks.length - passCount;
const validation = {
    phase: 'Phase 2B.3.9',
    validator: 'validate_phase_2b_3_9.node.js',
    nodeVersion: process.version,
    summary: { total: checks.length, pass: passCount, fail: failCount, passed: failCount === 0 },
    checks: checks,
    note: 'Static/evidence validation only. Device result: BLOCKED at read-only foreground gate; RootAutomator2 session/press never attempted; zero real inputs.'
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(validation, null, 2) + '\n', 'utf8');
console.log('[2B.3.9] validation: ' + passCount + '/' + checks.length + ' PASS, ' + failCount + ' FAIL; wrote ' + outPath);
process.exit(failCount === 0 ? 0 : 1);