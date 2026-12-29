# Phase 2B.3.8 — Official API vs Actions Click Controlled Comparison

- 阶段：Phase 2B.3.8
- 基线提交：`e806a77d23325973847c02055c5188b9192fcb1e`
- 测试类型：受控设备验证，仅授权 **3 次**真实输入，实际执行 **3 次**
- 结论状态：`ALL_THREE_AUTHORIZED_CALLS_COMPLETED`（分层结论见 §3、§4；不写成单一 PASS/FAIL）
- 机器可读结果：`reports/phase-2b-3-8-results.json`
- 证据索引：`reports/phase-2b-3-8-evidence-index.md`

## 1. 核心结论

1. **T1（官方 API）与 T2（项目 Actions）在相同坐标 `(360,240)` 上表现一致**：二者 Promise 均正常 resolve，原始返回值均为 `true`，耗时分别约 201ms / 194ms（Actions backend 约 180ms）；两者目标 UI 均无变化（`CLICK_COUNT=0`、`lastEvent=NONE`，所有其他输入统计为 0，3 秒观察窗内 13 次采样差异为 0）。
2. **不能把本次“返回 true 但目标按钮无反应”归因于 Actions 封装、队列或 Promise 包装**。官方 `accessibility.click(360,240)` 绕过 Actions 直接调用，结果与 Actions 完全相同。按 Phase 2B.3.7 静态审计，官方 API 的 `true` 来自 `GestureResultCallback.onCompleted`，只表示手势回调完成，不表示目标 View 的 `onClick` 已执行。
3. **T3 在 `(497,954)` 上 Actions 同样正常完成后端调用**：Promise resolve、`result=true`、`backendCompletionStatus=BACKEND_COMPLETED`、耗时约 171ms（backend 约 170ms），Actions 调用后状态干净 idle。该坐标位于测试应用窗口内、非可点击 `tvGestureStats` TextView（bounds `48,952–672,1052`，`clickable=false`），不在 `viewGesturePad` 内（其 bottom=952），也不是系统/其他应用窗口。目标 UI 未变化符合非可点击区域的预期，**不表示后端失败**。
4. **根因仍为 UNKNOWN**。本实验把调查范围从“Actions 封装是否破坏调用”缩小到“底层系统手势派发/目标 UI 分发路径为什么在 `(360,240)` 未触发按钮”，但不足以确定具体系统/框架根因。
5. 本阶段未测试 `root_automator2`，未更换后端，未修改 Actions 生产代码，未批准任何后续设备测试。

### 关键判断矩阵对应行

| T1 官方 API | T2 Actions | 初步解释 |
| --- | --- | --- |
| 正常返回 `true` | 正常返回 `true` | 两种调用方式均可完成后端调用，继续看 UI 效果 |

| T1 目标 UI | T2 目标 UI | 初步解释 |
| --- | --- | --- |
| 不变（`CLICK_COUNT=0`） | 不变（`CLICK_COUNT=0`） | 两次调用均无目标效果，**不能归因于 Actions 封装**；继续调查底层系统路径和目标分发 |

## 2. 设备、运行时与执行前门禁

### 2.1 身份

| 项目 | 观测值 | 来源 |
| --- | --- | --- |
| 设备 | ADB `127.0.0.1:7555`，在线唯一设备；`product:a52xq model:SM_A5260 device:a52xq` | `evidence/run1/pre_adb_devices.txt`、`post_run_identity.json` |
| Android | 12 / API 32 | 设备脚本 `preflight.deviceInfo`；`ro.build.version.release=12`、`sdk=32` |
| 设备属性 | Samsung SM-A5260，ABI x86_64（MuMu 模拟器） | `post_run_identity.json`、`preflight.deviceInfo` |
| Bot.js | `org.botjs.app` versionName `1.0.4` / versionCode `10004` | `dumpsys package`（`post_run_identity.json`） |
| 测试 UI | `org.minigamebot.testui` versionName `1.0.0` / versionCode `1`，Activity `org.minigamebot.testui/.SafetyTestActivity` | `post_run_identity.json`、host pre/post focus |
| 设备端 Node 运行时 | `v16.14.0`，V8 `9.4.146.24-node.20`，AutoJsPro `9.3.11-0`，进程 pid 2203 | `device_official_vs_actions_raw.result.json:t1.runtime` |
| 屏幕 | 720×1280，portrait，density 2，densityDpi 320，rotation 0（host `mCurrentRotation=ROTATION_0`） | 设备脚本预检 + host `pre_*`/`post_*` |
| 宿主机 | Windows，PowerShell 7.6.4；Node 16 校验器 `D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe` | 本轮执行记录 |

说明：`screen.rotationDegrees` 在 Bot.js `device` 模块不暴露（`null`）；rotation 0 由 host `dumpsys window displays` 的 `mCurrentRotation=ROTATION_0` 及 MCP `screen op=state.rotation=0` 确认。

### 2.2 执行前准备与初始门禁

- 起始时设备前台为 Bot.js workspace `MainActivity`；本阶段将指定测试 UI 带到前台（`am start -n org.minigamebot.testui/.SafetyTestActivity`），未启动/切换其他应用。
- **初始夹具状态重置说明（透明记录）**：首次只读 preflight probe（不包含任何 click 调用，`official=0`、`actions=0`）发现测试 UI 内存状态不是 fresh：`lastEvent=PRESS | CLICK_COUNT=0 | PRESS_COUNT=1 | LAST_PRESS_MS=356`。这是本阶段任何点击之前已经存在的测试 UI 内存状态，不是本阶段三次授权点击造成的。由于测试 UI 源码明确“所有状态在内存中，Activity 重建时归零”，仅通过 `am start -f 0x10008000 -n org.minigamebot.testui/.SafetyTestActivity`（`FLAG_ACTIVITY_NEW_TASK | FLAG_ACTIVITY_CLEAR_TASK`）重建指定测试 UI Activity；**没有** force-stop Bot.js、没有设置修改、没有 APK 修改、没有输入命令、没有停止/重启引擎。第二次只读 probe 返回 `PREFLIGHT_ONLY_PASS`，状态恢复为 `lastEvent=NONE | CLICK_COUNT=0 | ... 全部 0`。原始失败 probe 与通过 probe 都保留在 `evidence/probe/`，详见 `evidence/preparation/preparation_summary.json`。
- 设备端基线依赖同步：设备原 `platform/actions.js` 为旧 SHA-256 `7b0589ec...`，本阶段仅将本地基线未修改的 `platform/actions.js`（SHA-256 `b28201ab6ac51bc3895a9d3bcd7ca5f259de7709536bb0ae7d1f5433bca5ffea`）和既有 `tests/actions/status_diagnostic_helpers.node.js`（SHA-256 `049127bdbaf...`）复制到设备 repo 路径；`platform/device.js` 与基线一致（`1c2e5e78...`）。本地生产文件未修改。
- 正式运行前门禁全部通过（`preflight.passed=true`，`failures=[]`）：
  - ADB 唯一设备在线；MuMu 在线；Bot.js 1.0.4；Node v16.14.0。
  - Accessibility Service 已启用并绑定；设备脚本内 `accessibility.enabled === true`，`accessibility.service` 非 null。
  - 测试 UI 前台/resumed；目标窗口 `MiniGameBot Safety Test UI` 唯一 active，`TYPE_APPLICATION`，bounds 0,0,720,1280。
  - 屏幕 720×1280、portrait、320dpi、rotation 0。
  - 初始 `lastEvent=NONE`，`CLICK_COUNT=0`，`LONG_COUNT=0`，`PRESS_COUNT=0`，`PRESS_CANCEL_COUNT=0`，`GESTURE_CANCEL_COUNT=0`，`STROKES=0`，`MULTIPTR=0`；`initialTokenChecks` 全部 PASS（`initialChecks` 全 true）。
  - 目标 `btnClick` 唯一，bounds `48,184–672,296`（center `360,240`），`clickable=true`、`enabled=true`、`visibleToUser=true`，`(360,240)` 位于其中。
  - Actions 初始状态 fresh idle：`backendName=accessibility`，`backendState=BACKEND_IDLE`，`idle=true`，`inFlight=null`，`queueLength=0`，`blockedByPending=false`，`underlyingSettled=null`，全部 counters=0，`lastAction=null`。
  - 设备端 Actions/device/helper 源码 SHA-256 与基线一致；测试脚本和证据目录已准备。

## 3. 三次授权调用结果

> 真实输入计数：T1 = 1 次官方 `accessibility.click`；T2 = 1 次 Actions `click`；T3 = 1 次 Actions `click`；总计 = **3**，无重试、无额外输入。

### 3.1 T1 — 官方 `accessibility.click(360, 240)`

- 调用方式：直接 `require('accessibility')`，调用 `accessibilityModule.click(360, 240)`；**仅传入两个坐标参数**，未传入 `timeoutMs` 或项目 options，未经过 Actions。
- 调用时间：`2026-12-29T11:53:52.569Z` 开始，`2026-12-29T11:53:52.770Z` 返回；Promise 最终状态 `resolved`，原始返回 `true`（boolean），耗时 `201ms`，未触发 5000ms watchdog，异常 `null`。
- 分层判定：
  - `API_CALL_RESOLVED`
  - 后端状态：官方 API 无 `backendCompletionStatus` 字段（`notProvidedByOfficialApi=true`）；按 Phase 2B.3.7 静态审计，`true` 与 `GestureResultCallback.onCompleted` 相关，不代表目标 UI 点击成功。
  - 目标效果：`TARGET_EFFECT_NOT_OBSERVED` — presnapshot `CLICK_COUNT=0, lastEvent=NONE` → 3 秒观察窗内 13 次采样全部 `CLICK_COUNT=0, lastEvent=NONE`，差异快照 0，所有其他统计为 0。
- Actions 状态（仅作为只读旁观测）：调用前/后均为 fresh idle，counters 全 0，未受官方 API 触发影响。
- 观察：返回到最后采样约 3006ms 偏移，观测总时长 3107ms，全部 UI 树读取成功。

### 3.2 T2 — Actions `actions.click(360, 240, { timeoutMs: 5000 })`

- 调用方式：`const actions = createActions()`（无参数，默认 Accessibility backend，未注入 fake backend），调用 `actions.click(360, 240, { timeoutMs: 5000 })`；`timeoutMs` 仅由 Actions 调用方使用，未传给 Bot.js。
- 调用时间：`2026-12-29T11:53:55.966Z` 开始，`2026-12-29T11:53:56.160Z` 返回；Promise 最终状态 `resolved`；原始 Actions 结果摘要：`ok=true`、`actionId=1`、`kind=tap`、`result=true`、`backendCompletionStatus=BACKEND_COMPLETED`、`targetEffectStatus=TARGET_EFFECT_UNVERIFIED`、`totalDurationMs=181.56`、`backendDurationMs=179.98`、`queueWaitMs=1.58`、`screen={720,1280,portrait}`、`request={kind:tap,x:360,y:240}`；无异常。
- 分层判定：
  - `API_CALL_RESOLVED`
  - 后端：`BACKEND_COMPLETED`。调用前 status 为 fresh idle（counters 全 0，lastAction null）；调用后 status：`backendState=BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`blockedByPending=false`、`underlyingSettled=null`、counters `enqueued=1, started=1, succeeded=1, failed=0, timedOutQueued=0, timedOutInFlight=0, lateSettled=0, targetEffectConfirmed=0`，`lastAction={actionId:1, kind:tap, outcome:resolved_true, backendCompletionStatus:BACKEND_COMPLETED, targetEffectStatus:TARGET_EFFECT_UNVERIFIED}`；`statusAfterCallCheck` 全 PASS。
  - 目标效果：`TARGET_EFFECT_NOT_OBSERVED` — presnapshot `CLICK_COUNT=0, lastEvent=NONE`（与 T1 结束时状态一致，`preStateMatchesT1FinalState=true`）→ 13 次采样全部 `CLICK_COUNT=0, lastEvent=NONE`，差异快照 0，其他统计为 0。注意 `result.targetEffectStatus` 按设计固定为 `TARGET_EFFECT_UNVERIFIED`，不等于也不宣称目标 UI 成功。
- 观察：最后采样约 3005ms 偏移，观测总时长 3064ms，全部 UI 树读取成功。

### 3.3 T3 — Actions `actions.click(497, 954, { timeoutMs: 5000 })`

- 执行前只读门禁（`t3PreGate.passed=true`）：
  - 当前前台/root package = `org.minigamebot.testui`；目标窗口唯一 active；屏幕仍 720×1280/portrait/320dpi；root bounds `0,0–720,1280`；坐标 `(497,954)` 在目标窗口和 root 内。
  - 覆盖该点的窗口：仅目标应用窗口 `MiniGameBot Safety Test UI`（layer 0，bounds 0,0,720,1280）；无系统窗口、其他应用窗口、导航栏或 overlay 覆盖该点。
  - 坐标命中分析：`hitRegionClassification=NON_CLICKABLE_NODE`；最深节点 `tvGestureStats`，class `android.widget.TextView`，bounds `48,952–672,1052`（624×100），`clickable=false`、`enabled=true`、`visibleToUser=true`；`inDedicatedInputPad=false`（`viewGesturePad` bounds `48,728–672,952`，该点 y=954 不在其中）；不在系统状态栏（status bar bottom=48）或系统导航区域。
  - 该点是测试应用窗口内的**非可点击 TextView**，不是空白区域，也不是专用手势/按压输入区域；预期不会触发点击回调。
- 调用方式：`actions.click(497, 954, { timeoutMs: 5000 })`，物理像素坐标，不做 dp 换算，不修改坐标，未用官方 API 替代，只调用一次。
- 调用时间：`2026-12-29T11:53:59.305Z` 开始，`2026-12-29T11:53:59.479Z` 返回；Promise `resolved`；原始结果摘要：`ok=true`、`actionId=2`、`kind=tap`、`result=true`、`backendCompletionStatus=BACKEND_COMPLETED`、`targetEffectStatus=TARGET_EFFECT_UNVERIFIED`、`totalDurationMs=170.62`、`backendDurationMs=169.99`、`queueWaitMs=0.63`、`request={kind:tap,x:497,y:954}`；无异常。
- 分层判定：
  - `API_CALL_RESOLVED`
  - 后端：`BACKEND_COMPLETED`。调用后 status：`BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`blockedByPending=false`、counters `enqueued=2, started=2, succeeded=2, failed=0, timedOutQueued=0, timedOutInFlight=0, lateSettled=0, targetEffectConfirmed=0`，`lastAction.actionId=2, outcome=resolved_true`；`statusAfterCallCheck` 全 PASS。未超时、未进入 pending、未挂起。
  - 目标效果：`TARGET_EFFECT_NOT_OBSERVED` — 13 次采样全部与 pre 状态相同（`CLICK_COUNT=0`、`lastEvent=NONE`、所有统计 0），差异快照 0。该坐标位于非可点击 `tvGestureStats`，**无 UI 变化不表示后端失败**，而是符合非点击目标的预期。
- 观察：最后采样约 3009ms 偏移，观测总时长 3102ms，全部 UI 树读取成功。

### 3.4 三次调用汇总表

| 调用 | API / 参数 | Promise 与原始返回 | 耗时 | 后端状态 | 目标 UI 观察 | 分层判定 |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | 官方 `accessibility.click(360, 240)`，2 参数 | RESOLVED，`true` (boolean) | 201ms | 官方无该字段（静态审计：`onCompleted` 语义） | 0 → 0，NONE → NONE，13 采样全相同 | API_CALL_RESOLVED / TARGET_EFFECT_NOT_OBSERVED |
| T2 | Actions `actions.click(360, 240, {timeoutMs:5000})` | RESOLVED，`ok=true,result=true,actionId=1` | 总 194ms，backend 180ms | `BACKEND_COMPLETED`，调用后 clean idle，`succeeded=1` | 0 → 0，NONE → NONE，13 采样全相同 | API_CALL_RESOLVED / BACKEND_COMPLETED / TARGET_EFFECT_NOT_OBSERVED |
| T3 | Actions `actions.click(497, 954, {timeoutMs:5000})` | RESOLVED，`ok=true,result=true,actionId=2` | 总 174ms，backend 170ms | `BACKEND_COMPLETED`，调用后 clean idle，`succeeded=2` | 0 → 0，NONE → NONE，13 采样全相同；命中不可点击 `tvGestureStats` | API_CALL_RESOLVED / BACKEND_COMPLETED / TARGET_EFFECT_NOT_OBSERVED |

### 3.5 T1 vs T2 同坐标并排比较

| 对比字段 | T1 官方 API | T2 Actions | 对比结果 |
| --- | --- | --- | --- |
| 坐标 | (360,240) | (360,240) | 相同 |
| 调用方式 | `accessibilityModule.click(x,y)` 直接调用 | `createActions().click(x,y,{timeoutMs:5000})` | Actions 仅封装一次，未注入 fake backend |
| Promise 最终状态 | RESOLVED | RESOLVED | 一致 |
| 原始 result | `true` (boolean) | `ok=true, result=true` | 数值语义一致（`result=true`） |
| 返回耗时 | 201ms | 194ms（backend 179.98ms，queueWait 1.58ms） | 均约 0.2s，正常返回 |
| 异常信息 | null | null | 均无异常 |
| 有无 watchdog 超时 | 否（5000ms 未触发） | 否（5000ms 调用方超时未触发，外层 8000ms 未触发） | 均未 pending/超时 |
| 后端完成状态 | 官方 API 无该字段 | `BACKEND_COMPLETED`（Actions status `idle=true, inFlight=null`） | 官方仅知手势回调完成；Actions 记录后端完成 |
| `targetEffectStatus` | 无（官方 API 无字段） | API 结果 `TARGET_EFFECT_UNVERIFIED`；外部 UI 观察 `TARGET_EFFECT_NOT_OBSERVED` | API 自身不宣称目标效果；观察层均无目标效果 |
| 目标 CLICK_COUNT | 动作前 0 → 观察 0 | 动作前 0 → 观察 0 | 均未增加 |
| lastEvent | NONE → NONE | NONE → NONE | 均未变化 |
| 其他输入统计 | 全 0 → 全 0 | 全 0 → 全 0 | 均未产生额外事件 |
| Actions getStatus() 前后 | fresh idle（0/0/0/0） → 仍 fresh idle | fresh idle → `enqueued/started/succeeded=1`，其余失败/超时/延迟计数 0，idle | Actions 队列路径正常，无挂起 |

**同坐标结论**：T1 与 T2 在 Promise 结果、耗时量级、后端完成/无超时、目标 UI 无变化上**完全一致**。如果把“按钮无反应”归因于 Actions 封装或 Promise 包装，无法解释绕过 Actions 的 T1 出现相同结果。实验因此把问题定位到两者共同依赖的下层路径（按 Phase 2B.3.7 静态审计为 `service.dispatchGesture(...)` / 系统手势派发与目标窗口分发链路），具体根因仍未确定（`UNKNOWN`）。

## 4. 结果分类与分层结论

| 项目 | T1 | T2 | T3 |
| --- | --- | --- | --- |
| Promise 正常 resolve | `API_CALL_RESOLVED` | `API_CALL_RESOLVED` | `API_CALL_RESOLVED` |
| Promise reject / 同步异常 | 无 | 无 | 无 |
| Watchdog / 调用方超时且底层 pending | 无（5s 未触发） | 无（5s 未触发，外层 8s 未触发） | 无（5s 未触发，外层 8s 未触发） |
| Actions 后端完成 | 不适用（官方无该字段） | `BACKEND_COMPLETED` | `BACKEND_COMPLETED` |
| Actions 后端失败 | 不适用 | 无 | 无 |
| 目标 UI 变化 | `TARGET_EFFECT_NOT_OBSERVED` | `TARGET_EFFECT_NOT_OBSERVED` | `TARGET_EFFECT_NOT_OBSERVED`（不可点击命中区域，预期无变化） |
| 目标效果无法确认 | 否（3s 观察完整、UI 树读取全部成功） | 否 | 否 |

补充：
- 三次 `afterCall`/`afterObservation` 的 foreground proxy 均保持 `org.minigamebot.testui`（windowId 29，root bounds 0,0–720,1280）；无系统弹窗或前台切换。
- T2/T3 的 UI 观察均持续 >=3 秒（13 次采样，约 250ms 间隔）；每次调用后 read-only UI 树读取全部成功，没有因树读取失败而中断。
- T1/T2 目标均为可点击按钮 `btnClick`，故“无变化”不是由空白区域或无点击目标导致；T3 目标为非可点击 `tvGestureStats`，其无变化不应解释为后端失败。

## 5. 对任务问题的逐条回答

1. **直接调用官方 `accessibility.click(360,240)` 在 `(360,240)` 返回什么？**
   - Promise 正常 resolve，原始返回 `true`（boolean），耗时 201ms，无异常、无 pending、无 watchdog 超时。
2. **相同坐标下官方 API 和 `actions.click()` 返回是否一致？**
   - 一致：两者均 resolve `true`/`ok=true,result=true`；耗时 201ms vs Actions 总 194ms/backend 180ms；两者目标 UI 均无变化。Actions 另外明确记录 `BACKEND_COMPLETED` 与 clean idle 状态。
3. **`(497,954)` 上 `actions.click()` 是否正常返回？**
   - 正常：Promise resolve，`ok=true,result=true,backendCompletionStatus=BACKEND_COMPLETED`，耗时总 174ms/backend 170ms，无超时、无 pending；Actions 状态 `succeeded=2, failed=0, idle=true, inFlight=null`。
4. **不同坐标的返回表现是否存在差异？**
   - 返回层面无差异：T2 `(360,240)` 与 T3 `(497,954)` 均正常 resolve `true` 且 `BACKEND_COMPLETED`；耗时量级相近（180ms vs 170ms backend）。目标效果层面 T1/T2 命中可点击按钮仍无变化，T3 命中的是不可点击 TextView，本来预期无点击效果；仅凭这两个坐标不能把失败归因于坐标命中区域，但说明后端完成返回值与目标效果并不相关。
5. **API 返回、后端完成状态和目标 UI 效果之间关系？**
   - 官方 API 的 `true` 是手势完成回调结果，不是目标 UI 点击成功；Actions 的 `result=true`、`backendCompletionStatus=BACKEND_COMPLETED` 也只描述后端手势调用完成，`targetEffectStatus` 固定为 `TARGET_EFFECT_UNVERIFIED`。外部只读 UI 观察显示三次均无目标 UI 变化（T1/T2 在可点击按钮上属于未观测到预期效果；T3 在不可点击 TextView 上符合预期）。三者必须分开报告，不能用后端完成或 `true` 替代目标效果。

## 6. 安全、权限与执行边界

- 实际真实输入：**恰好 3 次**——1 次官方 `accessibility.click(360,240)`、1 次 `actions.click(360,240,{timeoutMs:5000})`、1 次 `actions.click(497,954,{timeoutMs:5000})`；无重试、无补点、无其他坐标。
- 未调用：`longClick`、`press`、`swipe`、`gesture`、`gestures`、`globalAction`、`back`、`home`、`UiObject.click()`/节点输入、Shell/ADB 输入、`root_automator2`、其他输入后端。
- 未执行：截图、MediaProjection、MCP screen capture（仅 `screen op=state` 只读元数据）、应用切换（准备阶段仅把指定测试 UI 置前/重建其 Activity）、无障碍设置修改、Android 设置修改、模拟器分辨率/density/刷新率修改、Bot.js APK 修改、MCP 配置修改、`engines.stop`/`kill`/强制停止、生产代码修改、Actions 接入 `main.node.js`。
- 引擎：`engines.run_file` 仅一次，MCP 状态 `finished`，自然退出 `true`，执行后 `engines.list count=0`，未 hang；无重试。
- 执行后只读核对：测试 UI 仍前台/resumed；屏幕仍 720×1280/320dpi/rotation 0；无障碍设置未变化；orientation 未变化；最终 UI 树状态仍 `lastEvent=NONE | CLICK_COUNT=0 | ...` 全部 0；Actions 最终状态 idle、counters `enqueued=2, started=2, succeeded=2`，无 inFlight/pending。
- 宿主/设备权限：仅使用常驻 ADB 只读查询、ADB push（未修改的基线依赖与本阶段脚本/证据目录）、MCP 只读/引擎运行、Accessibility 只读 UI 树与授权输入；未请求 root/Shizuku，未执行 `adb shell input`。

### 限制与解释边界

1. 本实验每个动作仅执行一次、观察窗约 3 秒（13 次采样）；不能排除超过观察窗的延迟 UI 变化，但每次调用均返回完成后立即开始观察且 3 秒内无统计变化。
2. T1 官方 API 没有 `backendCompletionStatus` 字段，其完成语义只能依据 Phase 2B.3.7 静态审计所述的 `GestureResultCallback.onCompleted`；本次没有新增对官方回调的源码级证据。
3. `accessibility.click()` / Actions 返回 `true` 本身不是目标 UI 成功证据；本报告不将 `API_CALL_RESOLVED` 或 `BACKEND_COMPLETED` 写作目标 UI PASS。
4. `(360,240)` 的 `TARGET_EFFECT_NOT_OBSERVED` 说明在这套设备/模拟器/测试 UI 状态下，两次调用均未触发按钮；具体系统/框架根因仍为 `UNKNOWN`，需架构师决定是否授权进一步针对 `dispatchGesture` 系统下发与目标窗口分发的调查，或另行评估 `root_automator2` 最小验证。
5. 设备初态存在历史内存状态 `PRESS_COUNT=1`，按 §2.2 仅重建指定测试 UI Activity 后门禁通过；所有原始 probe 与重置准备记录均已保存，未隐藏该事实。

## 7. 交付物与证据

- `reports/phase-2b-3-8-results.json`：机器可读结果（身份、门禁、T1–T3 原始结果与分层判定、同坐标比较、T3 命中分析、安全字段）
- `reports/phase-2b-3-8-evidence-index.md`：逐项证据定位与 SHA-256 清单
- `tests/actions/device_input_test/phase_2b_3_8/device_official_vs_actions.node.js`：设备端唯一执行脚本（含只读门禁、三次授权调用、3s 只读 UI 观察、停止条件）
- `tests/actions/device_input_test/phase_2b_3_8/run_comparison.ps1`：宿主机只读门禁与单次 MCP 运行编排
- `tests/actions/device_input_test/phase_2b_3_8/build_results.node.js`：由原始结果生成 `results.json`
- `tests/actions/device_input_test/phase_2b_3_8/validate_phase_2b_3_8.node.js`：Node.js 16 静态/证据一致性校验脚本
- `tests/actions/device_input_test/phase_2b_3_8/evidence/run1/device_official_vs_actions_raw.result.json`：设备端原始结果
- `tests/actions/device_input_test/phase_2b_3_8/evidence/run1/host_summary.json`：宿主运行摘要与执行前后只读检查
- `tests/actions/device_input_test/phase_2b_3_8/evidence/probe/`：重置前/后只读 preflight probe 与 no-op 焦点探针
- `tests/actions/device_input_test/phase_2b_3_8/evidence/preparation/preparation_summary.json`：准备步骤、依赖同步、夹具重置和零输入说明
- `tests/actions/device_input_test/phase_2b_3_8/evidence/run1/post_run_identity.json`：执行后只读设备/包身份
- `tests/actions/device_input_test/phase_2b_3_8/SHA256SUMS.txt`：本阶段证据/脚本/结果 SHA-256 清单
- `tests/actions/device_input_test/phase_2b_3_8/results/phase_2b_3_8_validation.result.json`：Node 16 校验结果

## 8. 停止状态

三次授权调用已完成，未再发起任何输入。按任务书停止条件，本报告等待架构师独立审核；不自行测试 `root_automator2`、不更换后端、不修改 Actions、不进行第四次点击或任何其他输入。
