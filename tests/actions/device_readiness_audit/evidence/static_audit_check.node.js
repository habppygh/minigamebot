'use strict';

/*
 * Phase 2B.3.3 静态审计脚本（只读，不加载 accessibility/device，不触发设备输入）。
 * 运行方式（Node.js 16.14.0）：
 *   node tests/actions/device_readiness_audit/evidence/static_audit_check.node.js
 * 输出：
 *   tests/actions/device_readiness_audit/evidence/static_check_result.json
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cp = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..', '..', '..');
const outPath = path.join(__dirname, 'static_check_result.json');
const EXPECTED_BASELINE = '87b5af19e03b166f0f6dc70585373e267e3fcfb2';
const EXPECTED_PARENT = '481dd8ffced30bac3384e1d3dc7f6053e705bcb6';

function readText(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function stripFullLineAndBlockComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '');
}

function lineNumberAt(src, needle) {
  const idx = src.indexOf(needle);
  if (idx < 0) return null;
  return src.slice(0, idx).split('\n').length;
}

function countOccurrences(src, needle) {
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = src.indexOf(needle, pos);
    if (idx < 0) return count;
    count += 1;
    pos = idx + needle.length;
  }
}

function runGit(args) {
  try {
    return cp.execFileSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
  } catch (e) {
    return '__GIT_ERROR__:' + (e && e.message ? e.message : String(e));
  }
}

function splitLines(text) {
  if (!text) return [];
  return text.split(/\r?\n/).filter(function (s) { return s.length > 0; });
}

function isAllowedAuditPath(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  return normalized.indexOf('tests/actions/device_readiness_audit/') === 0 ||
    normalized === 'reports/phase-2b-3-3-device-readiness-audit.md';
}

const checks = [];
function addCheck(id, description, pass, detail) {
  checks.push({
    id: id,
    description: description,
    pass: !!pass,
    detail: detail === undefined ? null : detail
  });
}

const actionsPath = 'platform/actions.js';
const mainPath = 'main.node.js';
const unitTestPath = 'tests/actions/unit.node.js';
const resultPath = 'tests/actions/out/phase2b3_2_unit.result.json';

const actionsSrc = readText(actionsPath);
const actionsCode = stripFullLineAndBlockComments(actionsSrc);
const mainSrc = readText(mainPath);
const mainCode = stripFullLineAndBlockComments(mainSrc);
const unitTestSrc = readText(unitTestPath);
const existingResult = JSON.parse(readText(resultPath));

const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
const head = runGit(['rev-parse', 'HEAD']);
const parent = runGit(['rev-parse', 'HEAD^']);
const trackedDiff = splitLines(runGit(['diff', '--name-only']));
const stagedDiff = splitLines(runGit(['diff', '--cached', '--name-only']));
const untracked = splitLines(runGit(['ls-files', '--others', '--exclude-standard']));
const unexpectedUntracked = untracked.filter(function (p) { return !isAllowedAuditPath(p); });
const trackedModifiedOutsideAudit = trackedDiff.concat(stagedDiff).filter(function (p) {
  return !isAllowedAuditPath(p);
});

addCheck(
  'git_branch_main',
  '当前分支为 main',
  branch === 'main',
  { actual: branch }
);
addCheck(
  'git_head_baseline',
  'HEAD 等于任务书指定基线 commit',
  head === EXPECTED_BASELINE,
  { expected: EXPECTED_BASELINE, actual: head }
);
addCheck(
  'git_parent_baseline',
  'HEAD^ 等于任务书指定父提交',
  parent === EXPECTED_PARENT,
  { expected: EXPECTED_PARENT, actual: parent }
);
addCheck(
  'git_no_tracked_changes',
  'tracked/staged 文件无任何修改（审计期间只能新增未跟踪审计文件）',
  trackedDiff.length === 0 && stagedDiff.length === 0,
  {
    trackedDiff: trackedDiff,
    stagedDiff: stagedDiff,
    trackedModifiedOutsideAudit: trackedModifiedOutsideAudit
  }
);
addCheck(
  'git_untracked_only_allowed_audit_files',
  '未跟踪文件仅位于允许的审计交付路径内',
  unexpectedUntracked.length === 0 && trackedModifiedOutsideAudit.length === 0,
  {
    untracked: untracked,
    unexpectedUntracked: unexpectedUntracked,
    allowedPrefixes: [
      'tests/actions/device_readiness_audit/',
      'reports/phase-2b-3-3-device-readiness-audit.md'
    ]
  }
);

addCheck(
  'main_does_not_require_actions',
  'main.node.js 未接入 platform/actions 或 createActions',
  !/platform\/actions|createActions|require\(['"]\.\/actions['"]\)/.test(mainCode),
  {
    evidence: lineNumberAt(mainSrc, 'actions') === null
      ? 'no occurrence of "actions" in main.node.js'
      : 'found "actions" at line ' + lineNumberAt(mainSrc, 'actions')
  }
);

const idxCreateAccessibilityBackend = actionsCode.indexOf('function createAccessibilityBackend');
const idxValidateFactoryOptions = actionsCode.indexOf('function validateFactoryOptions');
const idxCreateActions = actionsCode.indexOf('function createActions');
const topLevelCodeBeforeBackend = actionsCode.slice(0, idxCreateAccessibilityBackend);
addCheck(
  'actions_top_level_no_real_module_require',
  'platform/actions.js 顶层（createAccessibilityBackend 之前）不 require accessibility 或 ./device',
  idxCreateAccessibilityBackend > 0 &&
    !/require\(['"]accessibility['"]\)/.test(topLevelCodeBeforeBackend) &&
    !/require\(['"]\.\/device['"]\)/.test(topLevelCodeBeforeBackend),
  {
    createAccessibilityBackendLine: lineNumberAt(actionsSrc, 'function createAccessibilityBackend'),
    createActionsLine: lineNumberAt(actionsSrc, 'function createActions'),
    accessibilityRequireLine: lineNumberAt(actionsSrc, "require('accessibility')"),
    deviceRequireLine: lineNumberAt(actionsSrc, "require('./device')")
  }
);
addCheck(
  'accessibility_require_lazy_in_backend_load_module',
  'require("accessibility") 仅出现在 createAccessibilityBackend 的默认 loadModule 函数中',
  countOccurrences(actionsCode, "require('accessibility')") === 1 &&
    actionsCode.indexOf("require('accessibility')") > idxCreateAccessibilityBackend &&
    actionsCode.indexOf("require('accessibility')") < idxValidateFactoryOptions,
  {
    occurrencesInCode: countOccurrences(actionsCode, "require('accessibility')"),
    line: lineNumberAt(actionsSrc, "require('accessibility')")
  }
);
addCheck(
  'device_require_lazy_in_get_screen_info',
  'require("./device") 仅出现在 createActions 内部的默认 getScreenInfo 函数中',
  countOccurrences(actionsCode, "require('./device')") === 1 &&
    actionsCode.indexOf("require('./device')") > idxCreateActions,
  {
    occurrencesInCode: countOccurrences(actionsCode, "require('./device')"),
    line: lineNumberAt(actionsSrc, "require('./device')")
  }
);
addCheck(
  'actions_construct_does_not_dispatch_or_load',
  'createActions 构造阶段不调用 backend.dispatch 且使用延迟加载的默认 backend',
  /backend\s*=\s*opts\.backend \|\| createAccessibilityBackend\(\{\s*loadModule:\s*opts\.loadModule\s*\}\)/.test(actionsCode) &&
    actionsCode.indexOf('backend.dispatch(') > actionsCode.indexOf('function execute'),
  {
    backendConstructionLine: lineNumberAt(actionsSrc, 'createAccessibilityBackend({ loadModule: opts.loadModule })'),
    backendDispatchLine: lineNumberAt(actionsSrc, 'backend.dispatch('),
    executeLine: lineNumberAt(actionsSrc, 'function execute')
  }
);
addCheck(
  'actions_no_forbidden_device_or_shell_apis',
  'platform/actions.js 不含 enableService、shell/child_process、root_automator 等越权调用',
  !/\benableService\s*\(/.test(actionsCode) &&
    !/\b(child_process|execSync|spawnSync|root_automator)\b/.test(actionsCode) &&
    !/\bshell\s*\(/.test(actionsCode),
  { forbiddenPatternsChecked: ['enableService(', 'child_process', 'execSync', 'spawnSync', 'root_automator', 'shell('] }
);

const idxExecute = actionsCode.indexOf('function execute');
const idxPump = actionsCode.indexOf('function pump');
const executeSlice = actionsCode.slice(idxExecute, idxPump);
addCheck(
  'execute_reads_screen_every_action',
  '每次 execute 都重新调用 readScreenSnapshot(getScreenInfo) 并立即 validateBounds',
  countOccurrences(actionsCode, 'screen = readScreenSnapshot(getScreenInfo);') === 1 &&
    executeSlice.indexOf('screen = readScreenSnapshot(getScreenInfo);') >= 0 &&
    executeSlice.indexOf('validateBounds(entry.request, screen);') >
      executeSlice.indexOf('screen = readScreenSnapshot(getScreenInfo);'),
  {
    readScreenSnapshotCallOccurrences: countOccurrences(actionsCode, 'screen = readScreenSnapshot(getScreenInfo);'),
    executeLine: lineNumberAt(actionsSrc, 'function execute'),
    readLine: lineNumberAt(actionsSrc, 'screen = readScreenSnapshot(getScreenInfo);'),
    validateLine: lineNumberAt(actionsSrc, 'validateBounds(entry.request, screen);')
  }
);

const idxSubmit = actionsCode.indexOf('function submit');
const pumpSlice = actionsCode.slice(idxPump, idxSubmit);
addCheck(
  'queue_single_inflight_fifo_pump',
  'pump 仅在 inFlight 为空时取下一条，设置 inFlight 后 return，不同时启动第二条',
  /if\s*\(inFlight\)\s*return;/.test(pumpSlice) &&
    /inFlight\s*=\s*entry;/.test(pumpSlice) &&
    /execute\(entry\);\s*return;/.test(pumpSlice),
  {
    pumpLine: lineNumberAt(actionsSrc, 'function pump'),
    inFlightGuardLine: lineNumberAt(actionsSrc, 'if (inFlight) return;'),
    executeReturnLine: lineNumberAt(actionsSrc, 'execute(entry);')
  }
);
addCheck(
  'submit_queue_limit_and_timer',
  'submit 在 queue.length >= maxQueueSize 时返回 ACTIONS_QUEUE_FULL，并为每个 entry 设置 timeout',
  /queue\.length\s*>=\s*cfg\.maxQueueSize/.test(actionsSrc) &&
    /ERROR_CODES\.QUEUE_FULL/.test(actionsSrc) &&
    /setTimeout\(function \(\) \{ onTimeout\(entry\); \}, timeoutMs\)/.test(actionsCode),
  {
    queueFullLine: lineNumberAt(actionsSrc, 'queue.length >= cfg.maxQueueSize'),
    timerLine: lineNumberAt(actionsSrc, 'setTimeout(function () { onTimeout(entry); }, timeoutMs)')
  }
);

const idxOnTimeout = actionsCode.indexOf('function onTimeout');
const idxPermissionPatterns = actionsCode.indexOf('const ACCESSIBILITY_PERMISSION_ERROR_PATTERNS');
const onTimeoutSlice = actionsCode.slice(idxOnTimeout, idxPermissionPatterns);
const idxInFlightTimeoutBranch = onTimeoutSlice.indexOf("if (entry.status === 'in_flight')");
const inFlightTimeoutSlice = onTimeoutSlice.slice(idxInFlightTimeoutBranch);
const queuedTimeoutSlice = onTimeoutSlice.slice(0, idxInFlightTimeoutBranch);
addCheck(
  'in_flight_timeout_never_unlocks_queue',
  'in_flight 超时分支只标记 callerTimedOut/timedOutAt、拒绝调用方，不清空 inFlight 不调用 pump',
  idxInFlightTimeoutBranch >= 0 &&
    /entry\.callerTimedOut = true;/.test(inFlightTimeoutSlice) &&
    /entry\.timedOutAtMs = Date\.now\(\);/.test(inFlightTimeoutSlice) &&
    /blockedByPending = true;/.test(inFlightTimeoutSlice) &&
    !/inFlight\s*=\s*null/.test(inFlightTimeoutSlice) &&
    !/\bpump\s*\(/.test(inFlightTimeoutSlice),
  {
    onTimeoutLine: lineNumberAt(actionsSrc, 'function onTimeout'),
    inFlightBranchLine: lineNumberAt(actionsSrc, "if (entry.status === 'in_flight')"),
    timedOutAtLine: lineNumberAt(actionsSrc, 'entry.timedOutAtMs = Date.now();'),
    commentStrippedChecks: ['no inFlight = null', 'no pump(']
  }
);
addCheck(
  'queued_timeout_removes_without_dispatch',
  'queued 超时分支从队列 splice，只拒绝调用方并 pump，不下发 backend',
  /queue\.splice\(idx, 1\)/.test(queuedTimeoutSlice) &&
    /rejectEntry\(entry, timeoutError\(entry, 'queued'\)\);/.test(queuedTimeoutSlice) &&
    /pump\(\);/.test(queuedTimeoutSlice),
  {
    spliceLine: lineNumberAt(actionsSrc, 'queue.splice(idx, 1)'),
    rejectLine: lineNumberAt(actionsSrc, "rejectEntry(entry, timeoutError(entry, 'queued'));")
  }
);

const idxFinish = actionsCode.indexOf('function finish');
const idxDiagnose = actionsCode.indexOf('function diagnoseBackendState');
const finishSlice = actionsCode.slice(idxFinish, idxDiagnose);
addCheck(
  'finish_only_release_after_underlying_settle',
  'finish 仅在底层 Promise settle 回调中清空 inFlight 并 pump，且记录迟到 settle 和晚到结果',
  /if \(inFlight === entry\) inFlight = null;/.test(finishSlice) &&
    /pump\(\);/.test(finishSlice) &&
    /lastLateSettle/.test(finishSlice) &&
    /underlyingSettled:\s*true/.test(finishSlice) &&
    /cancelRequested:\s*false/.test(finishSlice) &&
    /cancelConfirmed:\s*false/.test(finishSlice),
  {
    finishLine: lineNumberAt(actionsSrc, 'function finish'),
    releaseLine: lineNumberAt(actionsSrc, 'if (inFlight === entry) inFlight = null;'),
    pumpCallLine: lineNumberAt(actionsSrc, 'function finish') > 0
      ? 'inside finish (grep line below)'
      : null,
    lastLateSettleLine: lineNumberAt(actionsSrc, 'lastLateSettle')
  }
);
addCheck(
  'execute_handles_sync_throw_and_promise_reject',
  'execute 同时捕获 backend 同步 throw 与 Promise rejection，并统一进入 finish 观察路径',
  /returned = backend\.dispatch\(entry\.request/.test(executeSlice) &&
    /catch \(e\) \{\s*finish\(entry, \{ type: 'sync_error', error: e \}\);/.test(executeSlice) &&
    /promise = Promise\.resolve\(returned\);/.test(executeSlice) &&
    /promise\.then\(/.test(executeSlice) &&
    /function \(reason\) \{ finish\(entry, \{ type: 'rejected', error: reason \}\); \}/.test(executeSlice),
  {
    dispatchLine: lineNumberAt(actionsSrc, 'backend.dispatch(entry.request'),
    promiseResolveLine: lineNumberAt(actionsSrc, 'promise = Promise.resolve(returned);')
  }
);

const idxGetStatus = actionsCode.indexOf('function getStatus');
const idxGetDiagnostics = actionsCode.indexOf('function getDiagnostics');
const getStatusSlice = actionsCode.slice(idxGetStatus, idxGetDiagnostics);
addCheck(
  'status_top_level_underlying_settled',
  'getStatus() 顶层包含 underlyingSettled: inFlight ? false : null',
  /underlyingSettled:\s*inFlight\s*\?\s*false\s*:\s*null/.test(getStatusSlice),
  { line: lineNumberAt(actionsSrc, 'underlyingSettled: inFlight ? false : null') }
);
addCheck(
  'status_lifecycle_fields_complete',
  'getStatus() 顶层/inFlight 包含 backendState、stuckThresholdMs、stuckDiagnosed、underlyingPending、underlyingSettled、cancelRequested、cancelConfirmed',
  /backendState:\s*backendDiagnostics\.state/.test(getStatusSlice) &&
    /stuckThresholdMs:\s*cfg\.stuckThresholdMs/.test(getStatusSlice) &&
    /stuckDiagnosed:\s*backendDiagnostics\.stuck/.test(getStatusSlice) &&
    /backendElapsedMs:\s*backendDiagnostics\.elapsedMs/.test(getStatusSlice) &&
    /underlyingPending:\s*true/.test(getStatusSlice) &&
    /underlyingSettled:\s*false/.test(getStatusSlice) &&
    /cancelRequested:\s*false/.test(getStatusSlice) &&
    /cancelConfirmed:\s*false/.test(getStatusSlice),
  {
    getStatusLine: lineNumberAt(actionsSrc, 'function getStatus'),
    lifecycleFieldLines: {
      backendState: lineNumberAt(actionsSrc, 'backendState: backendDiagnostics.state'),
      underlyingSettledTop: lineNumberAt(actionsSrc, 'underlyingSettled: inFlight ? false : null'),
      cancelRequestedTop: lineNumberAt(actionsSrc, 'cancelRequested: false'),
      cancelConfirmedTop: lineNumberAt(actionsSrc, 'cancelConfirmed: false')
    }
  }
);
addCheck(
  'timedOutAt_uses_recorded_time',
  'getStatus().inFlight.timedOutAt 使用超时回调记录的 timedOutAtMs 转换 ISO，而非读取状态时的当前时间',
  /entry\.timedOutAtMs = Date\.now\(\);/.test(onTimeoutSlice) &&
    /new Date\(inFlight\.timedOutAtMs\)\.toISOString\(\)/.test(getStatusSlice) &&
    !/new Date\(\)\.toISOString\(\)/.test(getStatusSlice),
  {
    recordLine: lineNumberAt(actionsSrc, 'entry.timedOutAtMs = Date.now();'),
    convertLine: lineNumberAt(actionsSrc, 'new Date(inFlight.timedOutAtMs).toISOString()')
  }
);

const diagnoseSlice = actionsCode.slice(idxDiagnose, idxGetStatus);
addCheck(
  'backend_stuck_diagnostic_only',
  'BACKEND_BUSY/BACKEND_STUCK 仅由 diagnoseBackendState 计算；BUSY/STUCK 条件明确且诊断函数不释放队列',
  /const stuck = callerTimedOut && elapsedMs >= cfg\.stuckThresholdMs;/.test(diagnoseSlice) &&
    /state: stuck \? BACKEND_STATES\.STUCK : BACKEND_STATES\.BUSY/.test(diagnoseSlice) &&
    /IDLE:\s*'BACKEND_IDLE'/.test(actionsSrc) &&
    /BUSY:\s*'BACKEND_BUSY'/.test(actionsSrc) &&
    /STUCK:\s*'BACKEND_STUCK'/.test(actionsSrc) &&
    !/inFlight\s*=\s*null/.test(diagnoseSlice) &&
    !/\bpump\s*\(/.test(diagnoseSlice),
  {
    diagnoseLine: lineNumberAt(actionsSrc, 'function diagnoseBackendState'),
    stuckFormula: 'callerTimedOut && elapsedMs >= cfg.stuckThresholdMs',
    defaultStuckThresholdMs: 30000
  }
);

const idxValidateBounds = actionsCode.indexOf('function validateBounds');
const idxReadScreen = actionsCode.indexOf('function readScreenSnapshot');
const validateBoundsSlice = actionsCode.slice(idxValidateBounds, idxReadScreen);
addCheck(
  'bounds_half_open_interval',
  'validateBounds 使用半开区间 [0,width) × [0,height)，并覆盖 tap/longPress/press/swipe/gesture/gestures 全部坐标点',
  /p\.x < 0 \|\| p\.x >= screen\.width \|\| p\.y < 0 \|\| p\.y >= screen\.height/.test(actionsSrc) &&
    /case 'tap':/.test(validateBoundsSlice) &&
    /case 'longPress':/.test(validateBoundsSlice) &&
    /case 'press':/.test(validateBoundsSlice) &&
    /case 'swipe':/.test(validateBoundsSlice) &&
    /case 'gesture':/.test(validateBoundsSlice) &&
    /case 'gestures':/.test(validateBoundsSlice),
  {
    validateBoundsLine: lineNumberAt(actionsSrc, 'function validateBounds'),
    conditionLine: lineNumberAt(actionsSrc, 'p.x < 0 || p.x >= screen.width || p.y < 0 || p.y >= screen.height')
  }
);

addCheck(
  'all_nine_backend_mappings_present',
  '默认 accessibility 后端完整映射 tap/longPress/press/swipe/gesture/gestures/globalAction 及其底层 API',
  /invoke\(mod, 'click', \[request\.x, request\.y\]\)/.test(actionsCode) &&
    /invoke\(mod, 'longClick', \[request\.x, request\.y\]\)/.test(actionsCode) &&
    /invoke\(mod, 'press', \[request\.x, request\.y, request\.durationMs\]\)/.test(actionsCode) &&
    /invoke\(mod, 'swipe', \[request\.x1, request\.y1, request\.x2, request\.y2, request\.durationMs\]\)/.test(actionsCode) &&
    /invoke\(mod, 'performGesture', \[request\.points, request\.durationMs, request\.delayMs\]\)/.test(actionsCode) &&
    /typeof mod\.StrokeDescription !== 'function'/.test(actionsCode) &&
    /new mod\.StrokeDescription\(s\.points, s\.durationMs, s\.delayMs\)/.test(actionsCode) &&
    /invoke\(mod, 'performGestures', \[strokes\]\)/.test(actionsCode) &&
    /invoke\(mod, 'performGlobalAction', \[request\.action\]\)/.test(actionsCode),
  {
    dispatchCases: ['tap->click', 'longPress->longClick', 'press->press', 'swipe->swipe', 'gesture->performGesture', 'gestures->StrokeDescription+performGestures', 'globalAction->performGlobalAction']
  }
);
addCheck(
  'all_nine_public_methods_present',
  '公开九种方法 click/longClick/press/swipe/gesture/gestures/globalAction/back/home 均存在并映射到 submit/globalAction',
  /function click\(x, y, callOptions\)/.test(actionsCode) &&
    /return submit\('tap', \{ x: x, y: y \}, callOptions\);/.test(actionsCode) &&
    /function longClick\(x, y, callOptions\)/.test(actionsCode) &&
    /return submit\('longPress', \{ x: x, y: y \}, callOptions\);/.test(actionsCode) &&
    /function press\(x, y, durationMs, callOptions\)/.test(actionsCode) &&
    /function swipe\(x1, y1, x2, y2, durationMs, callOptions\)/.test(actionsCode) &&
    /function gesture\(points, durationMs, callOptions\)/.test(actionsCode) &&
    /function gestures\(strokes, callOptions\)/.test(actionsCode) &&
    /function globalAction\(action, callOptions\)/.test(actionsCode) &&
    /function back\(callOptions\)/.test(actionsCode) &&
    /function home\(callOptions\)/.test(actionsCode),
  {
    publicMethodsLine: lineNumberAt(actionsSrc, 'function click(x, y, callOptions)')
  }
);

const idxMapBackendError = actionsCode.indexOf('function mapBackendError');
const mapErrorSlice = actionsCode.slice(idxMapBackendError, idxFinish);
addCheck(
  'permission_error_classification_and_fallback',
  '明确无障碍服务/权限错误映射 ACTIONS_PERMISSION_DENIED，其余错误回退 ACTIONS_BACKEND_ERROR 并保留原始消息/cause',
  /ERROR_CODES\.PERMISSION_DENIED,\s*'accessibility permission\/service unavailable: ' \+ originalMessage/.test(mapErrorSlice) &&
    /accessibility service is not enabled/.test(actionsCode) &&
    /bind_accessibility_service/i.test(actionsCode) &&
    /classification: 'accessibility_permission_or_service_unavailable'/.test(mapErrorSlice) &&
    /originalMessage: originalMessage/.test(mapErrorSlice) &&
    /ERROR_CODES\.BACKEND_ERROR/.test(actionsSrc) &&
    /cause: e/.test(mapErrorSlice),
  {
    permissionCodeLine: lineNumberAt(actionsSrc, "PERMISSION_DENIED: 'ACTIONS_PERMISSION_DENIED'"),
    mapBackendErrorLine: lineNumberAt(actionsSrc, 'function mapBackendError'),
    patternArrayLine: lineNumberAt(actionsSrc, 'const ACCESSIBILITY_PERMISSION_ERROR_PATTERNS')
  }
);

addCheck(
  'existing_unit_tests_fake_backend_only',
  '仓库既有 tests/actions/unit.node.js 为 fake backend/fake screen 单测，并覆盖延迟加载、超时锁定、权限分类和顶层字段',
  /fake/i.test(unitTestSrc) &&
    /createActions\(\{\s*backend:/.test(unitTestSrc) &&
    /构造默认 accessibility 后端时不加载模块/.test(unitTestSrc) &&
    /A 超时后 inFlight 仍占用且 blockedByPending=true/.test(unitTestSrc) &&
    /BACKEND_STUCK 仅诊断：队列仍锁定/.test(unitTestSrc) &&
    /accessibility service is not enabled/.test(unitTestSrc) &&
    /进行中状态 getStatus\(\) 顶层 underlyingSettled=false/.test(unitTestSrc),
  {
    unitTestPath: unitTestPath,
    unitTestLineCount: unitTestSrc.split('\n').length
  }
);
addCheck(
  'existing_result_json_metadata',
  '既有 Phase 2B.3.2.2 结果 JSON 为 Node v16.14.0、107/107 PASS、0 unhandledRejections（来自上一阶段既有证据，不是本阶段新运行结果）',
  existingResult.phase === '2B.3.2.2' &&
    existingResult.phaseBase === '2B.3.2.1' &&
    existingResult.kind === 'local-unit-fake-backend' &&
    existingResult.passed === 107 &&
    existingResult.failed === 0 &&
    existingResult.total === 107 &&
    existingResult.runtime &&
    existingResult.runtime.node === 'v16.14.0' &&
    existingResult.runtime.v8 === '9.4.146.24-node.20' &&
    Array.isArray(existingResult.unhandledRejections) &&
    existingResult.unhandledRejections.length === 0,
  {
    phase: existingResult.phase,
    phaseBase: existingResult.phaseBase,
    passed: existingResult.passed,
    failed: existingResult.failed,
    total: existingResult.total,
    runtime: existingResult.runtime,
    unhandledRejections: existingResult.unhandledRejections
  }
);

const reportPath = 'reports/phase-2b-3-3-device-readiness-audit.md';
const auditDir = 'tests/actions/device_readiness_audit';
const requiredDeliverables = [
  auditDir + '/README.md',
  auditDir + '/api_mapping.md',
  auditDir + '/preflight_checklist.md',
  auditDir + '/device_test_plan.md',
  auditDir + '/risk_register.md',
  auditDir + '/evidence/static_audit_check.node.js',
  reportPath
];
const missingDeliverables = requiredDeliverables.filter(function (rel) {
  return !fs.existsSync(path.join(repoRoot, rel));
});
addCheck(
  'deliverables_present',
  '任务书要求的审计文档、证据脚本与阶段报告均已创建',
  missingDeliverables.length === 0,
  { requiredCount: requiredDeliverables.length, missing: missingDeliverables }
);

const sourceHashes = {};
[actionsPath, mainPath, unitTestPath, resultPath].forEach(function (rel) {
  sourceHashes[rel] = sha256(fs.readFileSync(path.join(repoRoot, rel)));
});

const passedCount = checks.filter(function (c) { return c.pass; }).length;
const failedChecks = checks.filter(function (c) { return !c.pass; });
const output = {
  phase: '2B.3.3',
  kind: 'static-audit-read-only-no-device',
  generatedAt: new Date().toISOString(),
  runtime: {
    node: process.version,
    v8: process.versions.v8,
    platform: process.platform,
    arch: process.arch
  },
  baseline: {
    branch: branch,
    head: head,
    parent: parent,
    expectedHead: EXPECTED_BASELINE,
    expectedParent: EXPECTED_PARENT
  },
  git: {
    trackedDiff: trackedDiff,
    stagedDiff: stagedDiff,
    untracked: untracked,
    unexpectedUntracked: unexpectedUntracked,
    trackedModifiedOutsideAudit: trackedModifiedOutsideAudit
  },
  sourceHashes: sourceHashes,
  checks: checks,
  summary: {
    passed: passedCount,
    failed: failedChecks.length,
    total: checks.length,
    conclusion: failedChecks.length === 0 ? 'PASS' : 'FAIL'
  }
};

fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log('static audit checks: ' + passedCount + '/' + checks.length + ' passed; conclusion=' + output.summary.conclusion);
failedChecks.forEach(function (c) {
  console.log('FAIL ' + c.id + ': ' + JSON.stringify(c.detail));
});
process.exitCode = failedChecks.length === 0 ? 0 : 1;
