# Phase 2B.3.8 — Evidence Index

- 阶段：Phase 2B.3.8 — Official API vs Actions Click Controlled Comparison
- 基线：`e806a77d23325973847c02055c5188b9192fcb1e`
- 证据目录：`tests/actions/device_input_test/phase_2b_3_8/`
- 机器可读结果：`reports/phase-2b-3-8-results.json`
- 报告：`reports/phase-2b-3-8-official-vs-actions-click-comparison.md`
- 哈希清单：`tests/actions/device_input_test/phase_2b_3_8/SHA256SUMS.txt`

> 证据分层标记：`REAL_DEVICE_COLLECTED` = 本轮设备/宿主真实只读采集或授权调用产生；`HISTORICAL_FROZEN` = 引用既有已冻结静态审计；`STATIC_SOURCE` = 本轮脚本源码静态事实；`DERIVED` = 由原始证据生成的报告/校验结果，非新的设备输入。

## 1. 关键文件 SHA-256

| 文件（相对仓库根） | SHA-256 | 类型 |
| --- | --- | --- |
| `tests/actions/device_input_test/phase_2b_3_8/evidence/run1/device_official_vs_actions_raw.result.json` | `c204b5838e56847fb47a23086ce52b2354dce22d331128202378f2ec08784788` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_8/evidence/run1/host_summary.json` | `394febdca7173234302e1c452a908406d0a713833dee4f22fbf0e1e63a8aeaea` | `REAL_DEVICE_COLLECTED` / 宿主派生 |
| `tests/actions/device_input_test/phase_2b_3_8/evidence/run1/post_run_identity.json` | `bbc5945e4719cacb693d1dfe368aed43ed9e68c6c95cb97ec9515a7c8b211412` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_8/evidence/probe/preflight_probe_raw.before_fixture_reset.result.json` | `0fd5ccc6a9f4f2bf844ac650a9dd7e676b169cf5e5d49adb3c1207efde2a7d06` | `REAL_DEVICE_COLLECTED`（零点击只读 probe） |
| `tests/actions/device_input_test/phase_2b_3_8/evidence/probe/preflight_probe_raw.result.json` | `fb996bd1520f9137c0c07c9d93323d719a2afb082ebc7abeb1d4ba51593da71f` | `REAL_DEVICE_COLLECTED`（零点击只读 probe） |
| `tests/actions/device_input_test/phase_2b_3_8/evidence/preparation/preparation_summary.json` | `08263d82381b1ee9a0e594d841175160b77c83e0acbb146dd0961cb870f5d337` | `DERIVED`（来自本轮准备操作记录） |
| `tests/actions/device_input_test/phase_2b_3_8/device_official_vs_actions.node.js` | `fbe5d8dbdd69b9e5ab360b474b6d428fa09aaa7a88a0db524195fb950367d718` | `STATIC_SOURCE`（设备执行脚本） |
| `tests/actions/device_input_test/phase_2b_3_8/run_comparison.ps1` | `bdb214beeaf61dc3ccb0be2597916caf945fb4b62e39a464dc64e2b81bde15b9` | `STATIC_SOURCE`（宿主编排） |
| `tests/actions/device_input_test/phase_2b_3_8/validate_phase_2b_3_8.node.js` | `5f9b77f3b6ea28522f456a248e9406f180a0b77b6ba530a9baaab57fa73019c1` | `STATIC_SOURCE`（Node 16 校验器） |
| `tests/actions/device_input_test/phase_2b_3_8/results/phase_2b_3_8_validation.result.json` | `636b1da9f47987c6c3cf2cac58839a134d5c12b08d782b6c043e69c23d3536e8` | `DERIVED`（79/79 PASS） |
| `reports/phase-2b-3-8-official-vs-actions-click-comparison.md` | `7b782068af501889be6dc7183f45ef86840b45c9f492316abeb6c7917b04ecba` | `DERIVED`（报告） |
| `reports/phase-2b-3-8-results.json` | `00f872fbcc87a088d32937aecba562111d91e3e88444ab69048c57ff3ba92553` | `DERIVED`（机器可读结果） |

`SHA256SUMS.txt` 列出阶段目录下除自身外的全部文件哈希（42 个文件，包含三次调用的原始结果、宿主摘要、只读 probe、准备记录、脚本与校验结果）。

## 2. 分项证据定位

| 证据 ID | 结论 | 可复核位置 | 类型 |
| --- | --- | --- | --- |
| E-2B38-01 | 准备阶段读取了既有测试 UI 内存状态：重置前只读 probe `BLOCKED_PREFLIGHT`，`lastEvent=PRESS | CLICK_COUNT=0 | PRESS_COUNT=1 | LAST_PRESS_MS=356`，probe 的 official/actions click 调用计数均为 0；仅重建指定测试 UI Activity 后，重置后只读 probe `PREFLIGHT_ONLY_PASS`，状态 `lastEvent=NONE | CLICK_COUNT=0 | ...全部 0` | `evidence/probe/preflight_probe_raw.before_fixture_reset.result.json`（`executionStatus`、`preflight.uiTree.state.raw.tvStatusText`、`safety`）；`evidence/probe/preflight_probe_raw.result.json`（同字段）；`evidence/preparation/preparation_summary.json` | `REAL_DEVICE_COLLECTED` + `DERIVED` |
| E-2B38-02 | 设备与运行时身份：ADB `127.0.0.1:7555`，Android 12/API 32，Samsung SM-A5260/x86_64；Bot.js 1.0.4/10004；测试 UI 1.0.0/1；Node `v16.14.0`，AutoJsPro `9.3.11-0` | `evidence/run1/post_run_identity.json`；`raw.runtime`；`raw.preflight.deviceInfo`；`evidence/run1/pre_adb_devices.txt`、`pre_run_wm_size.txt`、`pre_run_wm_density.txt`、`pre_run_window_rotation.txt` | `REAL_DEVICE_COLLECTED` |
| E-2B38-03 | 正式执行前门禁全部通过：`preflight.passed=true`、`failures=[]`；初始 `CLICK_COUNT=0`、`lastEvent=NONE`、其他统计全 0；`initialTokenChecks` 全通过；Actions fresh idle（`inFlight=null`、counters 全 0、`lastAction=null`）；目标窗口唯一 active、bounds 0,0–720,1280；`btnClick` bounds 48,184–672,296，`clickable=true`、`enabled=true`、`visibleToUser=true` | `raw.preflight.passed/failures/initialChecks/initialTokenChecks/actionsStatusCheck/target/uiTree`；`host_summary.json:preflight` 及 `pre_*` 文本；`raw.t1.preSnapshot` | `REAL_DEVICE_COLLECTED` |
| E-2B38-04 | T1 直接调用官方 `accessibilityModule.click(360, 240)`，仅两个参数、未传 timeoutMs；Promise `resolved`，原始返回 `true`（boolean），耗时 201ms，watchdog 5000ms 未触发；无 backendCompletionStatus 字段（`notProvidedByOfficialApi=true`）；目标 UI `TARGET_EFFECT_NOT_OBSERVED`：13 次采样全部 `CLICK_COUNT=0`、`lastEvent=NONE`、其他统计 0，diff 0，观察 3107ms | `raw.t1.requested`、`t1.call`、`t1.callClassification`、`t1.backendLayer`、`t1.targetEffectStatus`、`t1.preSnapshot`、`t1.observation.snapshots`、`t1.observation.effectEvaluation`、`t1.actionsStatusBefore/AfterCall` | `REAL_DEVICE_COLLECTED`（`true` 的 `onCompleted` 语义引用 `HISTORICAL_FROZEN`：`reports/phase-2b-3-7-alternative-input-backend-audit.md`） |
| E-2B38-05 | T2 通过 `createActions()` 默认 accessibility backend 调用 `actions.click(360, 240, {timeoutMs:5000})`；Promise `resolved`；`ok=true, actionId=1, kind=tap, result=true, backendCompletionStatus=BACKEND_COMPLETED, targetEffectStatus=TARGET_EFFECT_UNVERIFIED, totalDurationMs=181.56, backendDurationMs=179.98, queueWaitMs=1.58`；调用后 status clean idle、`inFlight=null`、counters 1/1/1、failed=0、timedOut*=0；目标 UI `TARGET_EFFECT_NOT_OBSERVED`：pre 与 T1 final 一致，13 次采样全 0/NONE，diff 0，观察 3064ms | `raw.t2.requested`、`t2.call.value`、`t2.callClassification`、`t2.backendLayer`、`t2.preStateMatchesT1FinalState`、`t2.actionsStatusBefore`、`t2.actionsStatusAfterCall`、`t2.statusAfterCallCheck`、`t2.preSnapshot`、`t2.observation` | `REAL_DEVICE_COLLECTED` |
| E-2B38-06 | T3 前只读门禁 `t3PreGate.passed=true`；坐标 `(497,954)` 位于测试应用窗口/root 内，无系统或其他窗口覆盖，命中 `tvGestureStats`（bounds 48,952–672,1052，`clickable=false`，`visibleToUser=true`），`hitRegionClassification=NON_CLICKABLE_NODE`，`inDedicatedInputPad=false`，不在系统状态栏；Actions `actions.click(497, 954, {timeoutMs:5000})` Promise `resolved`，`ok=true, actionId=2, result=true, backendCompletionStatus=BACKEND_COMPLETED, totalDurationMs=170.62, backendDurationMs=169.99`；调用后 clean idle、counters 2/2/2、failed=0；目标 UI 无变化（`TARGET_EFFECT_NOT_OBSERVED`，符合非可点击区域预期，13 次采样，观察 3102ms） | `raw.t3PreGate`、`raw.t3.hitAnalysis`、`raw.t3.requested`、`t3.call.value`、`t3.callClassification`、`t3.backendLayer`、`t3.actionsStatusAfterCall`、`t3.statusAfterCallCheck`、`t3.observation`、`raw.t3.preGate`；`raw.preflight.pointT3Hit` | `REAL_DEVICE_COLLECTED` |
| E-2B38-07 | 同坐标比较：T1 与 T2 均 resolve `true`/`result=true`、无异常/无超时，目标效果均为 `TARGET_EFFECT_NOT_OBSERVED`；结论：不能把问题归因于 Actions 封装；根因仍 UNKNOWN；关键矩阵行为“两者均返回 true、UI 均不变” | `reports/phase-2b-3-8-results.json:sameCoordinateComparison,keyJudgment,layeredConclusions`；`raw.t1/t2/t3`；`raw.t2.preStateMatchesT1FinalState`；`raw.t3.hitAnalysis` | `DERIVED`（依据 E-2B38-04/05/06） |
| E-2B38-08 | 宿主侧：设备脚本仅执行 1 次（`deviceScriptRunCount=1`），MCP 状态 `finished`，自然退出 `naturalExit=true`，结果成功拉取，`engines.list` 执行前后 count=0；执行后测试 UI 仍前台，屏幕/旋转/无障碍设置未变化；设备脚本 SHA-256 推送匹配 | `evidence/run1/host_summary.json`（`overallStatus`、`checks`、`execution`、`post`、`safety`）；`evidence/run1/mcp_run.json`；`pre_mcp_engines_before.json`、`pre_run_mcp_engines.json`、`mcp_engines_after_run.json`；`post_*` 文本；`raw.finalUiTree/finalMeta` | `REAL_DEVICE_COLLECTED` / 宿主派生 |
| E-2B38-09 | 静态调用点检查：设备脚本中 `accessibilityModule.click(360, 240)` 出现 1 次、`actions.click(360, 240, { timeoutMs: 5000 })` 出现 1 次、`actions.click(497, 954, { timeoutMs: 5000 })` 出现 1 次；无其他 `actions.click`、`longClick`、`swipe`、`press`、`gesture`、`gestures`、`globalAction`、`shell.exec`、`UiObject.click`、`root_automator2` 调用；设备脚本 safety 计数 official=1/actions=2/total=3；无重试/截图/设置修改/引擎停止 | `device_official_vs_actions.node.js`；`validate_phase_2b_3_8.node.js`；`results/phase_2b_3_8_validation.result.json`（79/79 PASS）；`raw.safety` | `STATIC_SOURCE` + `DERIVED` |
| E-2B38-10 | 安全边界：三次真实输入恰好为 T1/T2/T3；准备工作零真实点击；无 `longClick/press/swipe/gesture/gestures`、无节点点击、无 Shell/ADB 输入、无 root_automator2、无截图/MediaProjection、无设置/APK/MCP 配置修改、无生产代码修改、无 `engines.stop`/kill；宿主与设备脚本均一次性运行、无重试；Actions 无 inFlight/pending；最终 UI 状态 0/NONE 全零 | `raw.safety`、`raw.stopConditions=[]`、`raw.errors=[]`、`host_summary.json:safety/checks`、`preparation_summary.json:safety`、`results.json:safety` | `REAL_DEVICE_COLLECTED` + `STATIC_SOURCE` + `DERIVED` |
| E-2B38-11 | 原始结果与报告一致性：`results.json` 的 `actualRealClickCount=3`、T1/T2/T3 分层结论、sameCoordinateComparison、t3HitAnalysis、safety 字段与 raw 一致；报告包含 T1/T2/T3、对比矩阵、T3 命中分析、限制、安全记录 | `reports/phase-2b-3-8-results.json`；`reports/phase-2b-3-8-official-vs-actions-click-comparison.md`；`results/phase_2b_3_8_validation.result.json` | `DERIVED` |

## 3. T1/T2/T3 关键数据摘录（均来自 raw 结果）

| 字段 | T1 官方 API | T2 Actions `(360,240)` | T3 Actions `(497,954)` |
| --- | --- | --- | --- |
| 调用入口 | `accessibilityModule.click(360, 240)` | `actions.click(360, 240, { timeoutMs: 5000 })` | `actions.click(497, 954, { timeoutMs: 5000 })` |
| 参数传递 | 仅 2 个坐标参数，无 timeoutMs | 坐标 + 调用方 `timeoutMs:5000`，未传给 Bot.js | 坐标 + 调用方 `timeoutMs:5000`，未传给 Bot.js |
| Promise 状态 | `resolved` | `resolved` | `resolved` |
| 原始返回 | `true` (boolean) | `{ok:true, actionId:1, kind:"tap", result:true, ...}` | `{ok:true, actionId:2, kind:"tap", result:true, ...}` |
| 耗时 | 201ms（watchdog 5000ms 未触发） | 总 194ms / backend 179.98ms / 外层 watchdog 8000ms 未触发 | 总 174ms / backend 169.99ms / 外层 watchdog 8000ms 未触发 |
| 异常 | `null` | `null` | `null` |
| 后端状态 | 官方无该字段（`notProvidedByOfficialApi=true`） | `BACKEND_COMPLETED`；status clean idle，counters 1/1/1 | `BACKEND_COMPLETED`；status clean idle，counters 2/2/2 |
| 目标前状态 | `CLICK_COUNT=0, lastEvent=NONE, 其他全 0` | `CLICK_COUNT=0, lastEvent=NONE, 其他全 0` | `CLICK_COUNT=0, lastEvent=NONE, 其他全 0` |
| 目标后状态 | `CLICK_COUNT=0, lastEvent=NONE, 其他全 0` | `CLICK_COUNT=0, lastEvent=NONE, 其他全 0` | `CLICK_COUNT=0, lastEvent=NONE, 其他全 0` |
| 观察采样 | 13 次，3107ms，diff 0 | 13 次，3064ms，diff 0 | 13 次，3102ms，diff 0 |
| 分层判定 | `API_CALL_RESOLVED` / `TARGET_EFFECT_NOT_OBSERVED` | `API_CALL_RESOLVED` / `BACKEND_COMPLETED` / `TARGET_EFFECT_NOT_OBSERVED` | `API_CALL_RESOLVED` / `BACKEND_COMPLETED` / `TARGET_EFFECT_NOT_OBSERVED` |

## 4. 静态/推断边界声明

- 本索引中 `REAL_DEVICE_COLLECTED` 条目来自本轮设备执行或宿主只读 ADB 采集；`DERIVED` 文件不产生新输入，仅整理/校验已有证据。
- “官方 `accessibility.click()` 的 `true` 来自 `GestureResultCallback.onCompleted`”属于 **Phase 2B.3.7 已冻结静态审计结论**（`reports/phase-2b-3-7-alternative-input-backend-audit.md`、`tests/actions/backend_audit/results/phase_2b_3_7_static_audit.json`），不是本轮新设备证据；本轮 T1 只真实观测到 Promise resolve `true` 与目标 UI 无变化。
- 根因 `UNKNOWN` 不是 PASS；本报告不将 `BACKEND_COMPLETED`/`true`/`API_CALL_RESOLVED` 写成目标 UI 成功，也不将 T3 非可点击区域无 UI 变化写成后端失败。
- 所有文件哈希以 `SHA256SUMS.txt` 为准；`SHA256SUMS.txt` 自身不包含在自身清单中。