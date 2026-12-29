'use strict';

/*
 * Phase 2B.3.8 — Node.js 16 static and evidence consistency validator.
 * No device interaction, no production-code writes.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const phaseDir = __dirname;
const repoRoot = path.resolve(phaseDir, '..', '..', '..', '..');
const rawPath = path.join(phaseDir, 'evidence', 'run1', 'device_official_vs_actions_raw.result.json');
const hostPath = path.join(phaseDir, 'evidence', 'run1', 'host_summary.json');
const probeBeforePath = path.join(phaseDir, 'evidence', 'probe', 'preflight_probe_raw.before_fixture_reset.result.json');
const probeAfterPath = path.join(phaseDir, 'evidence', 'probe', 'preflight_probe_raw.result.json');
const prepPath = path.join(phaseDir, 'evidence', 'preparation', 'preparation_summary.json');
const resultsPath = path.join(repoRoot, 'reports', 'phase-2b-3-8-results.json');
const reportPath = path.join(repoRoot, 'reports', 'phase-2b-3-8-official-vs-actions-click-comparison.md');
const scriptPath = path.join(phaseDir, 'device_official_vs_actions.node.js');
const hostScriptPath = path.join(phaseDir, 'run_comparison.ps1');
const outPath = path.join(phaseDir, 'results', 'phase_2b_3_8_validation.result.json');
const expectedActionsSha = 'b28201ab6ac51bc3895a9d3bcd7ca5f259de7709536bb0ae7d1f5433bca5ffea';
const expectedDeviceSha = '1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920';
const baselineCommit = 'e806a77d23325973847c02055c5188b9192fcb1e';

const checks = [];
function check(name, condition, actual) {
    checks.push({ name, pass: !!condition, actual: actual === undefined ? null : actual });
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function stripComments(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}
function containsToken(status, token) { return typeof status === 'string' && status.indexOf(token) !== -1; }

let raw = null, host = null, results = null, before = null, after = null, prep = null, report = '';
try { raw = readJson(rawPath); check('raw_result_exists', true, rawPath); } catch (e) { check('raw_result_exists', false, String(e)); }
try { host = readJson(hostPath); check('host_summary_exists', true, hostPath); } catch (e) { check('host_summary_exists', false, String(e)); }
try { results = readJson(resultsPath); check('results_json_exists', true, resultsPath); } catch (e) { check('results_json_exists', false, String(e)); }
try { before = readJson(probeBeforePath); check('probe_before_exists', true, probeBeforePath); } catch (e) { check('probe_before_exists', false, String(e)); }
try { after = readJson(probeAfterPath); check('probe_after_exists', true, probeAfterPath); } catch (e) { check('probe_after_exists', false, String(e)); }
try { prep = readJson(prepPath); check('preparation_summary_exists', true, prepPath); } catch (e) { check('preparation_summary_exists', false, String(e)); }
try { report = fs.readFileSync(reportPath, 'utf8'); check('report_md_exists', report.length > 1000, report.length); } catch (e) { check('report_md_exists', false, String(e)); }

// Static checks on device script source.
const src = fs.readFileSync(scriptPath, 'utf8');
const code = stripComments(src);
const officialMatches = code.match(/accessibilityModule\.click\(360, 240\)/g) || [];
const actions360Matches = code.match(/actions\.click\(360, 240, \{ timeoutMs: 5000 \}\)/g) || [];
const actions497Matches = code.match(/actions\.click\(497, 954, \{ timeoutMs: 5000 \}\)/g) || [];
check('static_official_click_call_count_1', officialMatches.length === 1, officialMatches.length);
check('static_actions_click_360_count_1', actions360Matches.length === 1, actions360Matches.length);
check('static_actions_click_497_count_1', actions497Matches.length === 1, actions497Matches.length);
check('static_official_call_has_exactly_two_args', /accessibilityModule\.click\(360, 240\)/.test(code) && !/accessibilityModule\.click\([^)]*timeoutMs/.test(code), '2 args only');
check('static_no_other_actions_click_calls', (code.match(/actions\.click\s*\(/g) || []).length === 2, (code.match(/actions\.click\s*\(/g) || []).length);
const bannedCallPatterns = [
    /\.longClick\s*\(/, /\.swipe\s*\(/, /\.press\s*\(/, /\.gesture\s*\(/, /\.gestures\s*\(/,
    /globalAction\s*\(/, /\.back\s*\(/, /\.home\s*\(/, /shell\.exec\s*\(/, /\.startActivity\s*\(/,
    /engines\.stop\s*\(/, /root_automator2\s*\(/, /UiObject\.click\s*\(/, /screen\.capture\s*\(/
];
const bannedHits = [];
bannedCallPatterns.forEach(function (re) { if (re.test(code)) bannedHits.push(String(re)); });
check('static_no_unauthorized_input_or_stop_calls', bannedHits.length === 0, bannedHits);
check('static_preflight_only_probe_default_false', /const PREFLIGHT_ONLY_PROBE = false;/.test(src), true);
check('static_actions_timeout_5000_passed_only_to_actions', actions360Matches.length === 1 && actions497Matches.length === 1 && !/timeoutMsPassedToOfficialApi:\s*true/.test(src), true);

// Git / production immutability checks.
try {
    const gitRoot = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    check('git_repo_root', path.resolve(gitRoot) === path.resolve(repoRoot), gitRoot);
    let ancestorOk = false;
    try { execFileSync('git', ['-C', repoRoot, 'merge-base', '--is-ancestor', baselineCommit, 'HEAD'], { stdio: 'pipe' }); ancestorOk = true; } catch (e) { ancestorOk = false; }
    check('baseline_is_ancestor_of_HEAD', ancestorOk, baselineCommit);
    const diffNames = execFileSync('git', ['-C', repoRoot, 'diff', '--name-only', baselineCommit, '--', 'platform', 'main.node.js', 'config'], { encoding: 'utf8' }).trim();
    check('production_paths_unchanged_vs_baseline', diffNames === '', diffNames || '(none)');
} catch (e) {
    check('git_static_checks', false, String(e));
}
check('platform_actions_sha_matches_baseline', sha256(path.join(repoRoot, 'platform', 'actions.js')) === expectedActionsSha, sha256(path.join(repoRoot, 'platform', 'actions.js')));
check('platform_device_sha_matches_baseline', sha256(path.join(repoRoot, 'platform', 'device.js')) === expectedDeviceSha, sha256(path.join(repoRoot, 'platform', 'device.js')));
check('host_script_exists', fs.existsSync(hostScriptPath), hostScriptPath);

// Raw result checks.
if (raw) {
    check('raw_baseline_commit', raw.baselineCommit === baselineCommit, raw.baselineCommit);
    check('raw_execution_all_three_completed', raw.executionStatus === 'ALL_THREE_AUTHORIZED_CALLS_COMPLETED', raw.executionStatus);
    check('raw_preflight_passed', raw.preflight && raw.preflight.passed === true && raw.preflight.failures.length === 0, raw.preflight ? raw.preflight.failures : null);
    check('raw_stop_conditions_empty', Array.isArray(raw.stopConditions) && raw.stopConditions.length === 0, raw.stopConditions);
    check('raw_errors_empty', Array.isArray(raw.errors) && raw.errors.length === 0, raw.errors);
    check('raw_runtime_node_16_14_0', raw.runtime && raw.runtime.nodeVersion === 'v16.14.0', raw.runtime ? raw.runtime.nodeVersion : null);
    check('raw_device_720x1280_portrait_320', raw.preflight && raw.preflight.deviceInfo && raw.preflight.deviceInfo.ok === true && raw.preflight.deviceInfo.screen.width === 720 && raw.preflight.deviceInfo.screen.height === 1280 && raw.preflight.deviceInfo.screen.orientation === 'portrait' && raw.preflight.deviceInfo.screen.densityDpi === 320, raw.preflight ? raw.preflight.deviceInfo.screen : null);
    check('raw_initial_click_count_zero', raw.preflight && raw.preflight.uiTree && raw.preflight.uiTree.state.clickCount === 0, raw.preflight ? raw.preflight.uiTree.state.clickCount : null);
    check('raw_initial_last_event_none', raw.preflight && raw.preflight.uiTree && raw.preflight.uiTree.state.lastEventText === 'NONE' && raw.preflight.uiTree.state.lastEventDesc === 'NONE', raw.preflight ? raw.preflight.uiTree.state.lastEventText : null);
    check('raw_initial_other_stats_zero', raw.preflight && raw.preflight.uiTree && raw.preflight.uiTree.state.allOtherStatsZero === true, raw.preflight ? raw.preflight.uiTree.state.allOtherStatsZero : null);
    check('raw_initial_token_checks_pass', raw.preflight && raw.preflight.initialTokenChecks && raw.preflight.initialTokenChecks.passed === true, raw.preflight ? raw.preflight.initialTokenChecks.passCount : null);
    check('raw_initial_actions_status_check_pass', raw.preflight && raw.preflight.actionsStatusCheck && raw.preflight.actionsStatusCheck.passed === true, raw.preflight ? raw.preflight.actionsStatusCheck.passed : null);
    check('raw_target_btnClick_bounds_clickable', raw.preflight && raw.preflight.initialChecks && raw.preflight.initialChecks.checks && raw.preflight.initialChecks.checks.targetBoundsExact === true && raw.preflight.initialChecks.checks.point360_240InsideBtnClick === true && raw.preflight.target && raw.preflight.target.clickable === true && raw.preflight.target.enabled === true && raw.preflight.target.visibleToUser === true, raw.preflight ? { initialChecks: raw.preflight.initialChecks, target: raw.preflight.target } : null);

    check('raw_safety_counts_1_official_2_actions_3_total', raw.safety.officialAccessibilityClickInvocationCount === 1 && raw.safety.actionsClickInvocationCount === 2 && raw.safety.totalRealClickInvocationCount === 3 && raw.safety.authorizedClickLimit === 3, { official: raw.safety.officialAccessibilityClickInvocationCount, actions: raw.safety.actionsClickInvocationCount, total: raw.safety.totalRealClickInvocationCount });
    check('raw_safety_no_retry_or_extra_input', raw.safety.retryAttempted === false && raw.safety.otherInputApisInvoked === false && raw.safety.shellInputInvoked === false && raw.safety.adbInputInvoked === false && raw.safety.settingsModified === false && raw.safety.screenshotTaken === false && raw.safety.mediaProjectionUsed === false && raw.safety.appSwitchedByScript === false && raw.safety.engineStopInvoked === false && raw.safety.productionCodeModifiedByScript === false, raw.safety);

    check('T1_requested_two_args_no_timeout', raw.t1 && raw.t1.requested && raw.t1.requested.x === 360 && raw.t1.requested.y === 240 && raw.t1.requested.argumentsPassed === 2 && raw.t1.requested.timeoutMsPassedToOfficialApi === false, raw.t1 ? raw.t1.requested : null);
    check('T1_promise_resolved_true_201ms', raw.t1 && raw.t1.call && raw.t1.call.status === 'resolved' && raw.t1.call.value === true && raw.t1.call.valueType === 'boolean' && raw.t1.call.durationMs === 201 && raw.t1.call.error === null && raw.t1.call.watchdogMs === 5000, raw.t1 ? raw.t1.call : null);
    check('T1_classification_api_resolved', raw.t1 && raw.t1.callClassification === 'API_CALL_RESOLVED', raw.t1 ? raw.t1.callClassification : null);
    check('T1_backend_status_not_provided_marker', raw.t1 && raw.t1.backendLayer && raw.t1.backendLayer.notProvidedByOfficialApi === true && raw.t1.backendLayer.backendCompletionStatus === null, raw.t1 ? raw.t1.backendLayer : null);
    check('T1_target_effect_not_observed', raw.t1 && raw.t1.targetEffectStatus === 'TARGET_EFFECT_NOT_OBSERVED' && raw.t1.preSnapshot.state.clickCount === 0 && raw.t1.observation && raw.t1.observation.snapshots.length === 13 && raw.t1.observation.allSnapshotsOk === true && raw.t1.observation.durationMs >= 3000 && raw.t1.observation.effectEvaluation.diffSnapshotCount === 0, raw.t1 ? { target: raw.t1.targetEffectStatus, snapshots: raw.t1.observation.snapshotCount, duration: raw.t1.observation.durationMs } : null);
    check('T1_target_text_no_click_observed', raw.t1 && raw.t1.observation.snapshots.every(function (s) { return s.ok && s.state.clickCount === 0 && s.state.lastEventText === 'NONE' && s.state.allOtherStatsZero === true; }), 'all 13 snapshots checked');

    check('T2_requested_actions_360_240_timeout_5000', raw.t2 && raw.t2.requested && raw.t2.requested.x === 360 && raw.t2.requested.y === 240 && raw.t2.requested.timeoutMs === 5000, raw.t2 ? raw.t2.requested : null);
    check('T2_pre_state_matches_t1_final', raw.t2 && raw.t2.preStateMatchesT1FinalState === true, raw.t2 ? raw.t2.preStateMatchesT1FinalState : null);
    check('T2_promise_resolved_actions_result', raw.t2 && raw.t2.call && raw.t2.call.status === 'resolved' && raw.t2.call.error === null && raw.t2.call.value && raw.t2.call.value.ok === true && raw.t2.call.value.actionId === 1 && raw.t2.call.value.kind === 'tap' && raw.t2.call.value.result === true && raw.t2.call.value.backendCompletionStatus === 'BACKEND_COMPLETED' && raw.t2.call.value.targetEffectStatus === 'TARGET_EFFECT_UNVERIFIED' && raw.t2.call.value.backendDurationMs > 0 && raw.t2.call.value.request.x === 360 && raw.t2.call.value.request.y === 240, raw.t2 ? raw.t2.call.value : null);
    check('T2_classification_api_resolved', raw.t2 && raw.t2.callClassification === 'API_CALL_RESOLVED', raw.t2 ? raw.t2.callClassification : null);
    check('T2_backend_status_completed', raw.t2 && raw.t2.backendLayer && raw.t2.backendLayer.backendCompletionStatus === 'BACKEND_COMPLETED', raw.t2 ? raw.t2.backendLayer : null);
    check('T2_status_after_call_clean', raw.t2 && raw.t2.statusAfterCallCheck && raw.t2.statusAfterCallCheck.passed === true && raw.t2.actionsStatusAfterCall && raw.t2.actionsStatusAfterCall.backendState === 'BACKEND_IDLE' && raw.t2.actionsStatusAfterCall.idle === true && raw.t2.actionsStatusAfterCall.inFlight === null && raw.t2.actionsStatusAfterCall.queueLength === 0 && raw.t2.actionsStatusAfterCall.blockedByPending === false && raw.t2.actionsStatusAfterCall.counters.enqueued === 1 && raw.t2.actionsStatusAfterCall.counters.started === 1 && raw.t2.actionsStatusAfterCall.counters.succeeded === 1 && raw.t2.actionsStatusAfterCall.counters.failed === 0 && raw.t2.actionsStatusAfterCall.counters.timedOutInFlight === 0 && raw.t2.actionsStatusAfterCall.lastAction.outcome === 'resolved_true', raw.t2 ? raw.t2.actionsStatusAfterCall : null);
    check('T2_target_effect_not_observed', raw.t2 && raw.t2.targetEffectStatus === 'TARGET_EFFECT_NOT_OBSERVED' && raw.t2.preSnapshot.state.clickCount === 0 && raw.t2.observation && raw.t2.observation.snapshots.length === 13 && raw.t2.observation.allSnapshotsOk === true && raw.t2.observation.durationMs >= 3000 && raw.t2.observation.effectEvaluation.diffSnapshotCount === 0, raw.t2 ? { target: raw.t2.targetEffectStatus, snapshots: raw.t2.observation.snapshotCount, duration: raw.t2.observation.durationMs } : null);
    check('T2_all_snapshots_zero_unchanged', raw.t2 && raw.t2.observation.snapshots.every(function (s) { return s.ok && s.state.clickCount === 0 && s.state.lastEventText === 'NONE' && s.state.allOtherStatsZero === true; }), 'all 13 snapshots checked');

    check('T3_pre_gate_passed', raw.t3PreGate && raw.t3PreGate.passed === true && raw.t3PreGate.failedChecks.length === 0, raw.t3PreGate ? raw.t3PreGate.failedChecks : null);
    check('T3_hit_non_clickable_tvGestureStats_not_pad', raw.t3 && raw.t3.hitAnalysis && raw.t3.hitAnalysis.hitRegionClassification === 'NON_CLICKABLE_NODE' && raw.t3.hitAnalysis.deepestNode && raw.t3.hitAnalysis.deepestNode.shortId === 'tvGestureStats' && raw.t3.hitAnalysis.deepestNode.clickable === false && raw.t3.hitAnalysis.deepestNode.bounds.left === 48 && raw.t3.hitAnalysis.deepestNode.bounds.top === 952 && raw.t3.hitAnalysis.deepestNode.bounds.right === 672 && raw.t3.hitAnalysis.deepestNode.bounds.bottom === 1052 && raw.t3.hitAnalysis.inDedicatedInputPad === false && raw.t3.hitAnalysis.insideTargetWindow === true && raw.t3.hitAnalysis.insideRootBounds === true && raw.t3.hitAnalysis.hasNonTargetWindowOverlayCoveringPoint === false, raw.t3 ? raw.t3.hitAnalysis : null);
    check('T3_requested_actions_497_954_timeout_5000', raw.t3 && raw.t3.requested && raw.t3.requested.x === 497 && raw.t3.requested.y === 954 && raw.t3.requested.timeoutMs === 5000, raw.t3 ? raw.t3.requested : null);
    check('T3_promise_resolved_actions_result', raw.t3 && raw.t3.call && raw.t3.call.status === 'resolved' && raw.t3.call.error === null && raw.t3.call.value && raw.t3.call.value.ok === true && raw.t3.call.value.actionId === 2 && raw.t3.call.value.kind === 'tap' && raw.t3.call.value.result === true && raw.t3.call.value.backendCompletionStatus === 'BACKEND_COMPLETED' && raw.t3.call.value.targetEffectStatus === 'TARGET_EFFECT_UNVERIFIED' && raw.t3.call.value.backendDurationMs > 0 && raw.t3.call.value.request.x === 497 && raw.t3.call.value.request.y === 954, raw.t3 ? raw.t3.call.value : null);
    check('T3_classification_api_resolved', raw.t3 && raw.t3.callClassification === 'API_CALL_RESOLVED', raw.t3 ? raw.t3.callClassification : null);
    check('T3_backend_status_completed', raw.t3 && raw.t3.backendLayer && raw.t3.backendLayer.backendCompletionStatus === 'BACKEND_COMPLETED', raw.t3 ? raw.t3.backendLayer : null);
    check('T3_status_after_call_clean', raw.t3 && raw.t3.statusAfterCallCheck && raw.t3.statusAfterCallCheck.passed === true && raw.t3.actionsStatusAfterCall && raw.t3.actionsStatusAfterCall.backendState === 'BACKEND_IDLE' && raw.t3.actionsStatusAfterCall.idle === true && raw.t3.actionsStatusAfterCall.inFlight === null && raw.t3.actionsStatusAfterCall.queueLength === 0 && raw.t3.actionsStatusAfterCall.blockedByPending === false && raw.t3.actionsStatusAfterCall.counters.enqueued === 2 && raw.t3.actionsStatusAfterCall.counters.started === 2 && raw.t3.actionsStatusAfterCall.counters.succeeded === 2 && raw.t3.actionsStatusAfterCall.counters.failed === 0 && raw.t3.actionsStatusAfterCall.counters.timedOutInFlight === 0 && raw.t3.actionsStatusAfterCall.lastAction.outcome === 'resolved_true', raw.t3 ? raw.t3.actionsStatusAfterCall : null);
    check('T3_target_effect_not_observed_expected_for_nonclickable', raw.t3 && raw.t3.targetEffectStatus === 'TARGET_EFFECT_NOT_OBSERVED' && raw.t3.preSnapshot.state.clickCount === 0 && raw.t3.observation && raw.t3.observation.snapshots.length === 13 && raw.t3.observation.allSnapshotsOk === true && raw.t3.observation.durationMs >= 3000 && raw.t3.observation.effectEvaluation.diffSnapshotCount === 0, raw.t3 ? { target: raw.t3.targetEffectStatus, snapshots: raw.t3.observation.snapshotCount, duration: raw.t3.observation.durationMs } : null);
    check('T3_all_snapshots_zero_unchanged', raw.t3 && raw.t3.observation.snapshots.every(function (s) { return s.ok && s.state.clickCount === 0 && s.state.lastEventText === 'NONE' && s.state.allOtherStatsZero === true; }), 'all 13 snapshots checked');

    check('raw_final_state_clean_zero', raw.finalUiTree && raw.finalUiTree.ok === true && raw.finalUiTree.state.clickCount === 0 && raw.finalUiTree.state.lastEventText === 'NONE' && raw.finalUiTree.state.allOtherStatsZero === true && raw.finalMeta && raw.finalMeta.actionsStatus && raw.finalMeta.actionsStatus.idle === true && raw.finalMeta.actionsStatus.inFlight === null && raw.finalMeta.actionsStatus.counters.enqueued === 2 && raw.finalMeta.actionsStatus.counters.succeeded === 2, raw.finalUiTree ? raw.finalUiTree.state.raw.tvStatusText : null);
    check('T2_and_T3_foreground_proxy_kept_testui', raw.t2 && raw.t2.observation && raw.t2.observation.afterCallMeta && raw.t2.observation.afterCallMeta.foregroundAccessibilityProxy && raw.t2.observation.afterCallMeta.foregroundAccessibilityProxy.packageName === 'org.minigamebot.testui' && raw.t3 && raw.t3.observation && raw.t3.observation.afterCallMeta && raw.t3.observation.afterCallMeta.foregroundAccessibilityProxy && raw.t3.observation.afterCallMeta.foregroundAccessibilityProxy.packageName === 'org.minigamebot.testui', 'testui preserved across actions');
}

// Host summary checks.
if (host) {
    check('host_overall_completed', host.overallStatus === 'COMPLETED', host.overallStatus);
    check('host_invoked_once', host.invokedDeviceScript === true && host.deviceScriptRunCount === 1, host.deviceScriptRunCount);
    check('host_mcp_finished_natural_exit_pulled', host.execution.mcpStatus === 'finished' && host.execution.naturalExit === true && host.execution.resultPulled === true, { mcp: host.execution.mcpStatus, natural: host.execution.naturalExit, pulled: host.execution.resultPulled });
    check('host_post_guards_ok', host.checks.postForegroundOk === true && host.checks.postScreenOk === true && host.checks.postAccessibilitySettingsUnchanged === true && host.checks.postOrientationUnchanged === true, host.checks);
    check('host_device_script_hash_matched', host.deviceScript && host.deviceScript.pushed === true && host.deviceScript.deviceSha256 === host.deviceScript.localSha256, host.deviceScript);
    check('host_preflight_passed', host.preflight && host.preflight.passed === true && host.preflight.failures.length === 0, host.preflight ? host.preflight.failures : null);
    check('host_platform_modules_match_baseline', host.preflight && host.preflight.actionsModule && host.preflight.actionsModule.deviceShaAfter === expectedActionsSha && host.preflight.deviceModule && host.preflight.deviceModule.deviceShaAfter === expectedDeviceSha && host.preflight.statusHelperModule && host.preflight.statusHelperModule.deviceShaAfter === host.preflight.statusHelperModule.expectedSha256, host.preflight ? { actions: host.preflight.actionsModule.deviceShaAfter, device: host.preflight.deviceModule.deviceShaAfter, helper: host.preflight.statusHelperModule.deviceShaAfter } : null);
}

// Probe and preparation checks.
if (before && after && prep) {
    check('probe_before_reset_blocked_zero_clicks', before.executionStatus === 'BLOCKED_PREFLIGHT' && before.safety.officialAccessibilityClickInvocationCount === 0 && before.safety.actionsClickInvocationCount === 0 && before.safety.totalRealClickInvocationCount === 0 && containsToken(before.preflight.uiTree.state.raw.tvStatusText, 'PRESS_COUNT=1'), before.executionStatus);
    check('probe_after_reset_passed_zero_clicks', after.executionStatus === 'PREFLIGHT_ONLY_PASS' && after.preflight.passed === true && after.safety.totalRealClickInvocationCount === 0 && after.preflight.uiTree.state.clickCount === 0 && after.preflight.uiTree.state.lastEventText === 'NONE' && after.preflight.uiTree.state.allOtherStatsZero === true, after.executionStatus);
    check('preparation_summary_zero_real_clicks', prep.safety && prep.safety.realClicksDuringPreparation === 0 && prep.safety.officialAccessibilityClickCallsDuringPreparation === 0 && prep.safety.actionsClickCallsDuringPreparation === 0, prep ? prep.safety : null);
}

// Results JSON consistency checks.
if (results) {
    check('results_actual_real_click_count_3', results.actualRealClickCount === 3 && results.authorizedRealClickLimit === 3, results.actualRealClickCount);
    check('results_same_coordinate_same_return_and_effect', results.sameCoordinateComparison && results.sameCoordinateComparison.sameRawReturnValue === true && results.sameCoordinateComparison.sameObservedTargetEffect === true && results.sameCoordinateComparison.bothObservedNoTargetEffect === true && results.sameCoordinateComparison.t1ObservedTargetEffect === 'TARGET_EFFECT_NOT_OBSERVED' && results.sameCoordinateComparison.t2ObservedTargetEffect === 'TARGET_EFFECT_NOT_OBSERVED', results.sameCoordinateComparison);
    check('results_layered_T1_T2_T3_not_single_pass_fail', results.layeredConclusions && results.layeredConclusions.T1 && results.layeredConclusions.T2 && results.layeredConclusions.T3 && containsToken(results.layeredConclusions.T1.targetEffectLayer, 'TARGET_EFFECT_NOT_OBSERVED') && containsToken(results.layeredConclusions.T2.targetEffectLayer, 'TARGET_EFFECT_NOT_OBSERVED') && containsToken(results.layeredConclusions.T3.targetEffectLayer, 'TARGET_EFFECT_NOT_OBSERVED'), 'layered conclusions present');
    check('results_key_judgment_actions_not_attributed_root_cause_unknown', results.keyJudgment && containsToken(results.keyJudgment.actionsWrapperAttribution, 'NOT_SUPPORTED') && containsToken(results.keyJudgment.rootCauseStatus, 'UNKNOWN'), results.keyJudgment);
    check('results_t3_hit_recorded_nonclickable', results.t3HitAnalysis && results.t3HitAnalysis.hitRegionClassification === 'NON_CLICKABLE_NODE' && results.t3HitAnalysis.deepestNode && results.t3HitAnalysis.deepestNode.shortId === 'tvGestureStats', results.t3HitAnalysis ? results.t3HitAnalysis.hitRegionClassification : null);
    check('results_safety_counts', results.safety && results.safety.deviceScriptSafety && results.safety.deviceScriptSafety.officialAccessibilityClickInvocationCount === 1 && results.safety.deviceScriptSafety.actionsClickInvocationCount === 2 && results.safety.deviceScriptSafety.totalRealClickInvocationCount === 3, results.safety ? results.safety.deviceScriptSafety : null);
}

if (report) {
    check('report_contains_required_sections_and_findings', report.indexOf('Phase 2B.3.8') !== -1 && report.indexOf('TARGET_EFFECT_NOT_OBSERVED') !== -1 && report.indexOf('BACKEND_COMPLETED') !== -1 && report.indexOf('根因仍为 UNKNOWN') !== -1 && report.indexOf('不能把本次') !== -1 && report.indexOf('(497,954)') !== -1, 'report key phrases');
}
if (host && raw) {
    check('results_equals_host_and_raw_status', results && results.host.overallStatus === host.overallStatus && results.finalState.clickCount === raw.finalUiTree.state.clickCount && results.finalState.lastEvent === raw.finalUiTree.state.lastEventText, true);
}

const passCount = checks.filter(function (c) { return c.pass; }).length;
const failCount = checks.length - passCount;
const validation = {
    phase: 'Phase 2B.3.8',
    validator: 'validate_phase_2b_3_8.node.js',
    nodeVersion: process.version,
    summary: { total: checks.length, pass: passCount, fail: failCount, passed: failCount === 0 },
    checks: checks.map(function (c) { return { check: c.name, result: c.pass ? 'PASS' : 'FAIL', actual: c.actual }; }),
    note: 'Static/evidence validation only; does not claim target UI success. Device runtime result: T1/T2/T3 API_CALL_RESOLVED + TARGET_EFFECT_NOT_OBSERVED (T3 non-clickable expected).'
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(validation, null, 2) + '\n', 'utf8');
console.log('[2B.3.8] validation: ' + passCount + '/' + checks.length + ' PASS, ' + failCount + ' FAIL; wrote ' + outPath);
process.exit(failCount === 0 ? 0 : 1);