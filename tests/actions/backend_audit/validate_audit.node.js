'use strict';

/**
 * Phase 2B.3.7 static artifact validation.
 * No device, Bot.js, ADB, MCP, accessibility, shell or input API is called.
 * Only reads repository files and compares JSON/markdown consistency.
 * Compatible with Node.js 16.14.0 (CommonJS, no optional chaining).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..', '..');
const RESULTS_DIR = path.join(__dirname, 'results');
const STATIC_JSON = path.join(RESULTS_DIR, 'phase_2b_3_7_static_audit.json');
const COMPARISON_JSON = path.join(REPO, 'reports', 'phase-2b-3-7-backend-comparison.json');
const EVIDENCE_MD = path.join(REPO, 'reports', 'phase-2b-3-7-evidence-index.md');
const AUDIT_MD = path.join(REPO, 'reports', 'phase-2b-3-7-alternative-input-backend-audit.md');
const OUT = path.join(RESULTS_DIR, 'phase_2b_3_7_validation.result.json');
const BASELINE = '71c8950d2815395569f8e259811049aaf87e296e';

const checks = [];
function add(id, ok, detail) {
  checks.push({ id: id, status: ok ? 'PASS' : 'FAIL', detail: detail === undefined ? null : detail });
}
function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}
function nonEmpty(v) {
  return typeof v === 'string' ? v.trim().length > 0 : !!v;
}

let staticAudit = null;
let comparison = null;
try {
  staticAudit = readJson(STATIC_JSON);
} catch (e) {
  add('static_json_parse', false, String(e));
}
try {
  comparison = readJson(COMPARISON_JSON);
} catch (e) {
  add('comparison_json_parse', false, String(e));
}

if (staticAudit) {
  add('static_phase_baseline', staticAudit.phase === 'Phase 2B.3.7' && staticAudit.baseline_commit === BASELINE, {
    phase: staticAudit.phase,
    baseline_commit: staticAudit.baseline_commit
  });
  add('static_audit_type_read_only', staticAudit.audit_type === 'STATIC_ONLY' &&
    staticAudit.summary.device_input_executed === false &&
    staticAudit.summary.apk_modified === false &&
    staticAudit.summary.production_code_modified === false, staticAudit.summary);
  add('static_checks_no_fail', staticAudit.summary.fail === 0, {
    pass: staticAudit.summary.pass,
    fail: staticAudit.summary.fail,
    info: staticAudit.summary.info,
    total: staticAudit.summary.checks_total
  });
  add('apk_sha256_matches', staticAudit.apk.sha256 === '07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175' &&
    staticAudit.apk.identity_sha256_match === true, {
    sha256: staticAudit.apk.sha256,
    match: staticAudit.apk.identity_sha256_match
  });
  add('template_sha256_present', staticAudit.apk.nested_template.sha256 ===
    '94d1587ae7ec1a328e4626a197ff5bfda5ce0b32b65ef570035527be22cbd4a8', staticAudit.apk.nested_template);
  const requiredChecks = [
    'apk_identity_sha256_matches_history',
    'accessibility_js_click_chain',
    'root_automator2_js_chain',
    'shell_js_chain',
    'node_action_js_chain',
    'dex_plaintext_and_template_definition_scan',
    'root_automator2_template_dex_chain',
    'shizuku_template_dex_chain'
  ];
  const byId = {};
  staticAudit.checks.forEach(function (c) { byId[c.id] = c; });
  add('required_static_checks_present_pass', requiredChecks.every(function (id) {
    return byId[id] && byId[id].status === 'PASS';
  }), requiredChecks.map(function (id) { return { id: id, status: byId[id] ? byId[id].status : 'MISSING' }; }));
  const rd = staticAudit.dex_evidence.root_automator2_dex_checks;
  add('root_automator2_inject_mode_2_and_swallow_evidence',
    rd.server_inject_mode_2 === true &&
    rd.server_a_inject.checks['injectMotionEvent: '] === true &&
    rd.server_a_inject.checks['Throwable;->printStackTrace'] === true &&
    rd.server_main_writeInt_count === 3 &&
    staticAudit.dex_evidence.definition_matrix.top_root_automator2_definition_found === false &&
    staticAudit.dex_evidence.definition_matrix.template_root_automator2_definition_found === true,
    {
      server_inject_mode_2: rd.server_inject_mode_2,
      server_main_writeInt_count: rd.server_main_writeInt_count,
      top_definition: staticAudit.dex_evidence.definition_matrix.top_root_automator2_definition_found,
      template_definition: staticAudit.dex_evidence.definition_matrix.template_root_automator2_definition_found
    });
  add('historical_root_is_labeled_historical', staticAudit.historical_root_record &&
    staticAudit.historical_root_record.historical_only_not_current_probe === true, {
      available: staticAudit.historical_root_record && staticAudit.historical_root_record.available,
      historical_only: staticAudit.historical_root_record && staticAudit.historical_root_record.historical_only_not_current_probe
    });
}

if (comparison) {
  add('comparison_phase_baseline', comparison.phase === 'Phase 2B.3.7' &&
    comparison.baseline_commit === BASELINE && comparison.audit_type === 'STATIC_ONLY', {
    phase: comparison.phase,
    baseline_commit: comparison.baseline_commit,
    audit_type: comparison.audit_type
  });
  add('comparison_no_device_or_production_approval',
    comparison.device_input_executed === false &&
    comparison.production_code_modified === false &&
    comparison.apk_modified === false &&
    comparison.decision.device_input_approved === false &&
    comparison.decision.production_backend_switch_approved === false, comparison.decision);
  add('comparison_unique_preferred_candidate',
    comparison.decision.preferred_candidate === 'C_root_automator2' &&
    comparison.decision.blocked === false &&
    comparison.decision.selection_blocked === false &&
    comparison.decision.status === 'PREFERRED_CANDIDATE_SELECTED_FOR_NEXT_MINIMAL_CONTROLLED_VALIDATION', comparison.decision.status);
  const requiredFields = [
    'api_source', 'actual_entry', 'underlying_path', 'independent_from_accessibility_click',
    'permission_requirements', 'coordinate_semantics', 'promise_semantics', 'completion_semantics',
    'target_ui_confirmation', 'timeout_capability', 'cancel_capability', 'node16_compatibility',
    'current_environment_applicability', 'subsequent_test_risk'
  ];
  const rows = comparison.comparison_matrix || [];
  const rowIds = rows.map(function (r) { return r.id; });
  const expectedIds = [
    'A_accessibility_click',
    'B_accessibility_gesture_api',
    'C_root_automator2',
    'D1_shell_Tap_Swipe_root_default',
    'D2_shell_exec_adb_shizuku',
    'E_accessibility_node_action'
  ];
  add('comparison_matrix_has_all_six_candidates',
    expectedIds.every(function (id) { return rowIds.indexOf(id) >= 0; }) &&
    rows.length === expectedIds.length, { rowIds: rowIds });
  const missingFields = [];
  rows.forEach(function (r) {
    requiredFields.forEach(function (f) {
      if (!(f in r) || !nonEmpty(r[f])) missingFields.push(r.id + '.' + f);
      if (f in r && typeof r[f] === 'object' && r[f] !== null) {
        const val = r[f].value;
        if (!nonEmpty(val)) missingFields.push(r.id + '.' + f + '.value');
      }
    });
  });
  add('comparison_matrix_all_dimensions_filled', missingFields.length === 0, { missingFields: missingFields });
  function row(id) {
    return rows.filter(function (r) { return r.id === id; })[0] || null;
  }
  function indepText(id) {
    const r = row(id);
    return r && r.independent_from_accessibility_click && r.independent_from_accessibility_click.value
      ? r.independent_from_accessibility_click.value
      : '';
  }
  add('independence_flags_not_overclaiming',
    indepText('A_accessibility_click').indexOf('SELF') === 0 &&
    indepText('B_accessibility_gesture_api').indexOf('否') === 0 &&
    indepText('C_root_automator2').indexOf('是') === 0 &&
    indepText('D1_shell_Tap_Swipe_root_default').indexOf('是') === 0 &&
    indepText('D2_shell_exec_adb_shizuku').indexOf('是') === 0 &&
    indepText('E_accessibility_node_action').indexOf('部分独立') === 0, {
      A: indepText('A_accessibility_click'),
      B: indepText('B_accessibility_gesture_api'),
      C: indepText('C_root_automator2'),
      D1: indepText('D1_shell_Tap_Swipe_root_default'),
      D2: indepText('D2_shell_exec_adb_shizuku'),
      E: indepText('E_accessibility_node_action')
    });
  const cRow = row('C_root_automator2');
  add('preferred_candidate_runtime_unknown_not_pass',
    cRow && cRow.current_environment_applicability.indexOf('UNKNOWN') >= 0 &&
    cRow.status.indexOf('DEVICE_NOT_TESTED') >= 0 &&
    cRow.status.indexOf('PASS') < 0 &&
    cRow.completion_semantics.indexOf('不证明') >= 0, {
      status: cRow && cRow.status,
      applicability: cRow && cRow.current_environment_applicability
    });
  const bRow = row('B_accessibility_gesture_api');
  add('gesture_api_not_marked_independent',
    bRow && bRow.underlying_path.indexOf('dispatchGesture') >= 0 &&
    bRow.independent_from_accessibility_click.value.indexOf('不是独立') >= 0, bRow && bRow.underlying_path);
  const q = comparison.architect_questions || {};
  add('all_architect_questions_answered',
    ['q1_current_accessibility_click_as_default', 'q2_performGesture_independent',
      'q3_root_automator2_worth_next', 'q4_shell_adb_as_formal_runtime_backend',
      'q5_node_action_worth_separate_validation', 'q6_best_next_minimal_controlled_validation',
      'q7_candidates_temporarily_excluded', 'q8_need_actions_architecture_change']
      .every(function (k) { return nonEmpty(q[k]); }), { answered: Object.keys(q) });
  add('shell_adb_exclusions_and_host_adb_distinguished',
    comparison.comparison_matrix.some(function (r) { return r.id === 'D1_shell_Tap_Swipe_root_default' &&
      r.underlying_path.indexOf('不是宿主机 ADB') >= 0; }) &&
    comparison.out_of_scope_exclusions.some(function (x) { return x.indexOf('宿主机 ADB') >= 0; }),
    { excluded: comparison.out_of_scope_exclusions });
}

// Reports and evidence index must exist and contain core required sections.
add('audit_report_exists', fs.existsSync(AUDIT_MD) && fs.statSync(AUDIT_MD).size > 1000, {
  path: AUDIT_MD,
  exists: fs.existsSync(AUDIT_MD)
});
add('evidence_index_exists', fs.existsSync(EVIDENCE_MD) && fs.statSync(EVIDENCE_MD).size > 1000, {
  path: EVIDENCE_MD,
  exists: fs.existsSync(EVIDENCE_MD)
});

// Production baseline unchanged relative to fixed commit (local git only; no device access).
try {
  const changed = execFileSync('git', ['-C', REPO, 'diff', '--name-only', BASELINE, '--', 'platform', 'core', 'main.node.js', 'config'], { encoding: 'utf8' }).trim();
  add('production_files_unchanged_vs_baseline', changed === '', { changed: changed ? changed.split(/\r?\n/) : [] });
} catch (e) {
  add('production_files_unchanged_vs_baseline', false, String(e));
}

const passed = checks.filter(function (c) { return c.status === 'PASS'; }).length;
const failed = checks.filter(function (c) { return c.status === 'FAIL'; }).length;
const result = {
  schema_version: 'phase-2b-3-7-validation-v1',
  phase: 'Phase 2B.3.7',
  audit_type: 'STATIC_VALIDATION_ONLY',
  generated_at_utc: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform },
  baseline_commit: BASELINE,
  inputs: {
    static_audit: path.relative(REPO, STATIC_JSON).replace(/\\/g, '/'),
    comparison: path.relative(REPO, COMPARISON_JSON).replace(/\\/g, '/'),
    audit_report: path.relative(REPO, AUDIT_MD).replace(/\\/g, '/'),
    evidence_index: path.relative(REPO, EVIDENCE_MD).replace(/\\/g, '/')
  },
  checks: checks,
  summary: { total: checks.length, pass: passed, fail: failed, device_input_executed: false, apk_modified: false, production_code_modified: false }
};
fs.mkdirSync(RESULTS_DIR, { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ out: OUT, node: process.version, summary: result.summary }));
process.exit(failed === 0 ? 0 : 1);