# Phase 2B.2.3.2 — Accessibility Service 恢复后只读验证报告

- 日期：2026-12-28
- 阶段：Phase 2B.2.3.2（用户手动启用 Bot.js 无障碍服务后的最小化只读验证）
- **结论先行：本轮只读验证通过。用户手动启用成功，Android 系统同时启用并实际绑定了 Bot.js 与 AutoJs6 两个无障碍服务；Bot.js 当前 Node 运行时已经取得服务实例：`accessibility.accessibility.enabled === true`，`accessibility.accessibility.service !== null`（`typeof === "object"`，`[object Object]`）。**
- 本次诊断只运行一次专用只读脚本（新 `executionId=22`，不是历史 `executionId=21`）；脚本自然退出，PID 前后未变（`14790`），无人工停止、无重启、无截图。
- **边界提醒**：本轮只证明 Accessibility 服务实例已可用，**不代表 D1 截图能力已验收**；未调用 `takeScreenshot()`，图片有效性 / PNG / 60 秒吞吐 / 资源效应仍未测试，D1 保持 BLOCKED（等待架构师安排下一轮单帧截图测试）；Phase 2B.2 资源管理仍 BLOCKED；未进入 Phase 2C。

---

## 1. 验收项总表

| 验收项 | 结果 | 原始证据 |
| --- | --- | --- |
| Android 全局无障碍开关 | **PASS**：运行前后 `accessibility_enabled=1` | `evidence/run1/secure_accessibility_settings.txt`、`secure_accessibility_settings_after.txt` |
| Bot.js Enabled | **PASS**：`Enabled services` 同时含 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` | `dumpsys_accessibility.txt`、`dumpsys_accessibility_after.txt`、settings |
| Bot.js Bound | **PASS**：`Bound services` 含 `Service[label=Bot.js, ... capabilities=41 ...]`；ActivityManager 有活动 `ConnectionRecord{886eb66 ... CAPS org.botjs.app/...SelectToSpeakService}` 与 `ServiceRecord{40f7ea7 ...SelectToSpeakService}`（在 `:script` PID 14790 进程） | `dumpsys_accessibility.txt`（Bound 两行原文）、`dumpsys_activity_processes_relevant.txt` |
| AutoJs6 Enabled | **PASS**：`Enabled services` 同时含 `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher` | `dumpsys_accessibility.txt`、settings |
| AutoJs6 Bound | **PASS**：`Bound services` 含 `Service[label=AutoJs6, ... capabilities=169 ...]`；ActivityManager 有活动 `ConnectionRecord{c17cb51 ... CAPS org.autojs...AccessibilityServiceUsher}` 与 `ServiceRecord{5e4fc63}`（在 PID 5759 进程） | `dumpsys_accessibility.txt`、`dumpsys_activity_processes_relevant.txt` |
| Node enabled getter | **PASS**：`accessibility.accessibility.enabled === true`（`typeof boolean`，`readSucceeded=true`） | `t2_runtime_readonly.result.json` |
| Node service getter | **PASS**：非 null（`isNull=false`、`isUndefined=false`、`typeof "object"`、`present=true`、`[object Object]`） | `t2_runtime_readonly.result.json` |
| Node PID 与宿主 PID 一致 | **PASS**：T2 `process.pid=14790`；宿主 `org.botjs.app:script` 运行前/后均 `14790` | `t2_runtime_readonly.result.json`、`ps_before.txt`、`ps_after.txt`、`host_summary.json` |
| Node engine ID 与 executionId 一致 | **PASS**：T2 `engines.myEngine().id=22`；MCP `executionId=22`、`scriptExecutionId=22`（**新执行实例，非历史 21**） | `t2_runtime_readonly.result.json`、`mcp_t2_runtime_readonly.json` |
| 脚本自然退出 | **PASS**：`status=finished`、`waited=true`、`waitMs=15000`、`durationMs=1594`；`engines.list` 运行前后均 `count=0`；无人工停止/挂起 | `mcp_t2_runtime_readonly.json`、`mcp_engines_before.json`、`mcp_engines_after.json`、`host_summary.json` |
| T4 自然退出验证 | **PASS**：`naturalExit=true`、`hang=false`、`manualStopUsed=false`、`enginesRestored=true` | `host_summary.json` |
| 只读操作边界 | **PASS**：无截图/恢复 API/ADB 写设置/服务开关/重启/杀进程/stop | 脚本安全标志、`host_summary.json` |
| D1 单帧截图能力 | **BLOCKED / NOT TESTED** | 本阶段禁止调用 `takeScreenshot()`；未执行 |
| Phase 2B.2 资源管理 | **BLOCKED（保持）** | 未修改 Provider/APK/系统状态；非本阶段范围 |
| 是否进入 Phase 2C | **否** | 未开始、未修改正式入口 |

---

## 2. 任务边界与合规核对

| 约束 | 实际执行 |
| --- | --- |
| 只运行一次专用只读 Node 脚本，不重跑、不复用旧 executionId | 通过 MCP `engines.run_file` 运行 1 次 `t2_runtime_readonly.node.js`，`executionId=22`；明确是新执行实例，未声称与历史 `executionId=21` 是同一个引擎；未重跑 |
| 禁止 `accessibility.takeScreenshot()` | 未调用；T2 `safety.tookScreenshot=false`；0 张截图 |
| 禁止 MediaProjection / 屏幕录制权限 | 未调用；安全标志 `false` |
| 禁止 `enableService()` / `requiresService()` / `clearCache()` / `getServiceAsync()` | 未调用；安全标志均为 `false`；T2 未访问 service 上任何方法 |
| 禁止 ADB 修改设置 | 仅执行 ADB 只读 `settings get` / `dumpsys` / `ps` / `mkdir` / `push` / `pull`；未写 `secure` 设置；运行前后 settings 完全相同 |
| 禁止开启/关闭/重启无障碍服务 | 未执行；仅读取系统状态；用户已提前手动启用 |
| 禁止重启 Bot.js / Android / MuMu | 未执行；PID 运行前后未变 |
| 禁止杀进程 / `engines.stopAll()` / 人工停止脚本 | 未执行；T2 自然结束；`manualStopUsed=false` |
| 禁止修改 Provider / `main.node.js` / APK / MCP 配置 | 未修改；本阶段只新增 `recovery_verification/` 与报告、更新 README |
| 禁止为制造对照启动/停止其他运行上下文 | 未执行；`engines.list` 运行前后均 `count=0` |
| 禁止截图（含 ADB 截图） | 未执行任何截图命令；脚本未触发挂起；`adbScreenshot=false` |

T2 安全标志（原始 JSON `safety`）：`tookScreenshot=false`、`calledEnableService=false`、`calledRequiresService=false`、`calledClearCache=false`、`calledGetServiceAsync=false`、`calledServiceMethods=false`、`calledRequestScreenCapture=false`、`calledMediaProjection=false`、`modifiedSystemState=false`、`modifiedAccessibilitySettings=false`、`stoppedEngine=false`。

宿主运行汇总 `forbiddenActions` 全部为 `false`，包括 `adbSettingsWrite`、`accessibilityServiceToggleOrRestart`、`botjsOrOsRestart`、`processKill`、`enginesStop`、`enginesStopAll`、`createdOrStoppedOtherContexts`、`adbScreenshot`。

---

## 3. T1 — Android 系统状态采集（PASS）

证据目录：`tests/screen_provider/accessibility_screenshot_audit/recovery_verification/evidence/run1/`；采集时间：2026-12-28 16:33:22–16:33:26（本地时间）。

### 3.1 Secure 设置（运行前后一致）

`secure_accessibility_settings.txt` 与 `secure_accessibility_settings_after.txt`：

```text
enabled_accessibility_services=org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher
accessibility_enabled=1
```

- Android 全局无障碍开关：`accessibility_enabled=1`（开启）。
- `enabled_accessibility_services` 同时包含：
  - `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`
  - `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher`

### 3.2 `dumpsys accessibility` 原始关键段

`dumpsys_accessibility.txt`（运行后 `dumpsys_accessibility_after.txt` 相同）：

```text
Bound services:{Service[label=AutoJs6, feedbackType[FEEDBACK_SPOKEN, FEEDBACK_HAPTIC, FEEDBACK_AUDIBLE, FEEDBACK_VISUAL, FEEDBACK_GENERIC, FEEDBACK_BRAILLE], capabilities=169, eventTypes=TYPES_ALL_MASK, notificationTimeout=0, requestA11yBtn=false], 
                Service[label=Bot.js, feedbackType[FEEDBACK_SPOKEN, FEEDBACK_HAPTIC, FEEDBACK_AUDIBLE, FEEDBACK_VISUAL, FEEDBACK_GENERIC, FEEDBACK_BRAILLE], capabilities=41, eventTypes=TYPES_ALL_MASK, notificationTimeout=0, requestA11yBtn=false]}
Enabled services:{{org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService}, {org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher}}
Binding services:{}
Crashed services:{}
```

- **Enabled services**：完整包含 Bot.js 与 AutoJs6 两个服务。
- **Bound services**：同时包含 `Service[label=AutoJs6 ...]` 和 `Service[label=Bot.js ...]`；因此不是只看 Enabled 列表推断绑定，而是系统 `dumpsys accessibility` 明确列出两个服务的实际绑定。
- `Binding services` 为空；`Crashed services` 为空。
- `attributes` 中 `installedServiceCount=3`（已安装/声明的服务数量，不等于启用数量）；本次两个目标服务均启用且绑定。

### 3.3 ActivityManager 活动连接记录（`dumpsys activity processes`）

`dumpsys_activity_processes_relevant.txt`（运行后 `dumpsys_activity_processes_relevant_after.txt` 相同）：

- **Bot.js 活动连接**：
  - `- ConnectionRecord{886eb66 u0 CR FGSA CAPS org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:@47f27c1}`（无 `DEAD`，`CAPS` 活动连接）
  - `- ServiceRecord{40f7ea7 u0 org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService}`，位于 `*APP* UID 10052 ProcessRecord{fe938ca 14790:org.botjs.app:script/u0a52}` 进程下
- **AutoJs6 活动连接**：
  - `- ConnectionRecord{c17cb51 u0 CR FGSA CAPS org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher:@5073878}`
  - `- ServiceRecord{5e4fc63 u0 org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher}`，位于 `*APP* UID 10042 ProcessRecord{22c7b6e 5759:org.autojs.autojs6/u0a42}` 进程下
- **历史 DEAD 记录**：仍有 3 条指向 Bot.js `SelectToSpeakService` 的 `ConnectionRecord{... DEAD ...}`（`5fdad45`、`975d142`、`c507869`），对应此前诊断阶段的断开历史；它们与本次活动的 `ConnectionRecord{886eb66 ... CAPS ...}` 不同，**不是当前活动连接**。当前绑定以活动 ConnectionRecord、ServiceRecord、dumpsys Bound services 与 Node 实例为准。
- 进程 `org.botjs.app:script` 同时运行 `FloatyService`、`SelectToSpeakService`、`McpService`（同一 PID 14790），与 §4 T2 的 `procCmdline`/PID 一致。

### 3.4 进程快照（`ps -A`）

`ps_before.txt` 与 `ps_after.txt`（关键进程）：

| 进程名 | 运行前 PID | 运行后 PID | 是否变化 |
| --- | --- | --- | --- |
| `org.botjs.app` | 2496 | 2496 | 否 |
| `org.botjs.app:inputmethod` | 2778 | 2778 | 否 |
| `org.botjs.app:remote` | 2815 | 2815 | 否 |
| `org.botjs.app:script` | **14790** | **14790** | 否 |
| `org.autojs.autojs6` | 5759 | 5759 | 否 |

无意外进程退出、重启或 PID 变化；Bot.js `:script` 进程在运行前后保持 PID 14790。

---

## 4. T2 — Node 运行时只读诊断（PASS）

原始证据：`evidence/run1/t2_runtime_readonly.result.json`、`mcp_t2_runtime_readonly.json`、`pull_t2.txt`。

- 脚本：`recovery_verification/t2_runtime_readonly.node.js`（CommonJS，Node.js 第二代 API，仅同步读取公开 getter 与元数据）。
- 通过 Bot.js MCP `engines.run_file` 运行一次；MCP 返回：`executionId=22`、`scriptExecutionId=22`、`status=finished`、`waited=true`、`waitMs=15000`、`durationMs=1594`、`consoleCount=1`（仅启动 TRACE）、`resultReported=false`（结果写入 JSON 后拉取）。
- 脚本自身时间：`startedAt=2026-12-28T08:33:34.646Z`、`finishedAt=2026-12-28T08:33:35.242Z`、`durationMs=596`；`errorOccurred=false`、`errors=[]`。

### 4.1 模块与实例

| 字段 | 实测值 |
| --- | --- |
| `module.loaded` | `true` |
| `module.loadError` | `null` |
| `module.accessibilityExportPresent` | `true` |
| `module.accessibilityExportType` | `"object"` |
| `instance.present` / `type` | `true` / `"object"` |
| `instance.constructorName` | `"AccessibilityImpl"` |
| `enabled.readSucceeded` / `typeOf` / `value` / `error` | `true` / `"boolean"` / **`true`** / `null` |
| `service.readSucceeded` | `true` |
| `service.isNull` | **`false`** |
| `service.isUndefined` | **`false`** |
| `service.typeOf` | **`"object"`** |
| `service.present` | **`true`** |
| `service.objectToString` | `"[object Object]"` |
| `service.constructorName` | `null`（wrapper 未暴露 constructor.name；未枚举内部对象） |
| `service.error` | `null` |

正确读取路径（脚本直接执行）：

```js
const accessibilityModule = require('accessibility');
const accessibilityInstance = accessibilityModule.accessibility;
const enabled = accessibilityInstance.enabled;   // -> true
const service = accessibilityInstance.service;   // -> 非 null object
```

- 仅读取 `enabled` 和 `service` getter；未调用 `service` 上任何方法（`calledServiceMethods=false`），未枚举/输出完整 service 内部内容。
- 未调用 `requiresService()`、`getServiceAsync()`、`takeScreenshot()`、`enableService()`、`clearCache()`；未等待任何 Promise。
- 非 null 服务对象的精确 Java 类名未能通过受限只读元数据获得（`constructorName=null`、`[object Object]`），该点记为 **UNKNOWN**；这不影响“`service !== null`”的验收。

### 4.2 运行时身份与进程信息

| 字段 | 实测值 |
| --- | --- |
| `process.pid` | **14790** |
| `process.ppid` | 1096 |
| `/proc/self/cmdline` | `org.botjs.app:script` |
| `process.title` | `Pluto.js v8` |
| `process.version` | `v16.14.0` |
| `process.versions.autojspro` | `Pro 9.3.11-0` |
| `process.argv` | `["node", "/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/recovery_verification/t2_runtime_readonly.node.js"]` |
| `cwd` | `/storage/emulated/0/botjs/mcp` |
| `__filename` / `require.main.filename` | 设备上的 `.../recovery_verification/t2_runtime_readonly.node.js` |
| `android.os.Process.myPid()` | 当前公开运行环境不支持：`supported=false`、`attempted=false`、`pid=null`、`error=null` |
| `engines.myEngine().id` | **22**（`readSucceeded=true`、`error=null`） |

> `android.os.Process.myPid()` 无法调用（当前公开环境未暴露 `android.os.Process.myPid` 函数），按任务“如果当前公开运行环境支持”如实记录为不支持；PID 对照使用 `process.pid`（14790），已与宿主 `ps` 的 `org.botjs.app:script` 一致。

---

## 5. T3 — PID / executionId 对照（PASS）

| 项目 | 结果 |
| --- | --- |
| 运行前 MCP `engines.list` | `{"count":0,"executions":[]}` |
| 运行前 `ps -A` 中 `org.botjs.app:script` | PID `14790` |
| 本次 MCP `executionId` | **22**（`scriptExecutionId=22`） |
| T2 `process.pid` | **14790** |
| T2 `engines.myEngine().id` | **22** |
| 运行后 MCP `engines.list` | `{"count":0,"executions":[]}` |
| 运行后 `ps -A` 中 `org.botjs.app:script` | PID `14790` |
| Node PID 与宿主 `:script` PID 一致 | **是**（`14790 == 14790`，运行前后均一致） |
| Node engine ID 与本次 executionId 一致 | **是**（`22 == 22`） |
| 意外进程退出/重启 | **无**：`org.botjs.app` 2496→2496、`org.botjs.app:script` 14790→14790、`org.autojs.autojs6` 5759→5759，`pidChanges=[]` |
| 新旧 executionId 关系 | 本次为**新执行实例 executionId=22**；历史 Phase 2B.2.3.1 为 executionId=21；两者不是同一个引擎，未声称复用旧 engine；同一 `org.botjs.app:script` 进程 PID 14790 保持运行（与上一阶段报告 PID 14790 相同） |

---

## 6. T4 — 自然退出验证（PASS）

| 项目 | 结果 |
| --- | --- |
| 脚本最终状态 | `finished`（`waited=true`，`durationMs=1594`，`consoleCount=1`） |
| `engines.list` 是否恢复运行前状态 | 是：运行前 `count=0`，运行后 `count=0` |
| 是否需要人工停止 | 否：`manualStopUsed=false`；未调用 `engines.stop`/`stopAll`，未杀进程 |
| 是否发生异常或挂起 | 否：`hang=false`、`naturalExit=true`；T2 `errorOccurred=false`、`errors=[]` |
| 拉回结果文件 | 成功：`t2_runtime_readonly.result.json`（2339 bytes，`pull_t2.txt`） |

---

## 7. 综合结论与边界（区分已确认、UNKNOWN、未测）

### 7.1 已确认

1. 用户在 Android 无障碍设置中手动启用 Bot.js 的操作已生效：`accessibility_enabled=1`，`enabled_accessibility_services` 同时包含 Bot.js `SelectToSpeakService` 和 AutoJs6 `AccessibilityServiceUsher`（运行前后一致）。
2. Android 系统**实际绑定了两个服务**：`dumpsys accessibility` 的 `Bound services` 同时列出 `Service[label=AutoJs6, ...]` 与 `Service[label=Bot.js, ...]`；ActivityManager 分别存在活动的 `ConnectionRecord`（无 `DEAD`）与 `ServiceRecord`；Bot.js 服务位于 `org.botjs.app:script` PID 14790，AutoJs6 服务位于 PID 5759。
3. Bot.js Node 运行时（PID 14790，新 executionId 22）已取得服务实例：`accessibility.accessibility.enabled === true`，`accessibility.accessibility.service` 非 null（`typeof object`，`[object Object]`）；`errorOccurred=false`。
4. 脚本仅运行一次并通过 MCP 自然结束；`myEngine.id` 与 `executionId` 均为 22；Node PID 与宿主 `:script` PID 均为 14790；运行前后无进程重启，`engines.list` 均回到 0。
5. 本阶段没有截图、没有调用恢复 API、没有改设置/服务/进程；只读取公开 getter 与元数据；旧历史报告和原始证据未改动。
6. 此前 Phase 2B.2.3.1 确认的“服务未启用/未绑定 → Node 实例 false/null”直接原因，与本次“用户手动启用后系统 Enabled/Bound 同时存在 → Node 实例 true/非 null”形成前后对照；并且 `org.botjs.app:script` PID 仍为 14790（与上一阶段相同），说明现有进程已在未重启 Bot.js 的情况下取得服务实例（本阶段只读观察，未主动触发任何恢复）。

### 7.2 UNKNOWN（不夸大）

1. `service` 非 null 对象的精确 Java 类名/内部实现未在受限读取中确认：`constructor.name=null`，`Object.prototype.toString.call(service)` 为 `[object Object]`；按任务要求未枚举完整对象、未调用 service 上任何方法。
2. `android.os.Process.myPid()` 当前公开运行环境不支持（`supported=false`）；改用 `process.pid` 完成 Node PID 对照；若未来运行环境暴露该 API，可另行记录。
3. `takeScreenshot()` 的实际行为仍未验证：未调用；图片有效性、PNG 保存复读、60 秒吞吐、VirtualDisplay 资源效应、服务失效/异常时 Promise 行为均 **NOT TESTED / UNKNOWN**，D1 仍 **BLOCKED**。
4. Phase 2B.2 资源管理仍 **BLOCKED**：本阶段不涉及也不解除原生释放缺陷的受阻状态；不能因服务实例可用就推断资源管理修复。
5. 其他运行上下文/多引擎对比未在本阶段执行（本阶段任务不要求，且只有单次脚本运行上下文）；不推断多引擎行为。

### 7.3 验收重点回答

- `enabled === true`：**成立**（boolean `true`）。
- `service !== null`：**成立**（`isNull=false`、`isUndefined=false`、`typeof object`、`present=true`）。
- 因此，**Bot.js 的 Node 运行时已经拿到 AccessibilityService 实例**；是否进入下一轮 D1 单帧截图测试、如何控制资源与异常边界，等待架构师审核本报告后另行下发任务书。本轮停止，不自动进入 D1 截图测试、不自动进入 Phase 2C。

---

## 8. 证据与提交说明

### 8.1 新增文件

目录：`tests/screen_provider/accessibility_screenshot_audit/recovery_verification/`

- `README.md`
- `.gitignore`
- `t2_runtime_readonly.node.js`
- `run_recovery_verification.ps1`
- `evidence/run1/`：
  - `adb_devices.txt`
  - `secure_accessibility_settings.txt`、`secure_accessibility_settings_after.txt`
  - `dumpsys_accessibility.txt`、`dumpsys_accessibility_after.txt`
  - `ps_before.txt`、`ps_after.txt`
  - `dumpsys_activity_processes_relevant.txt`、`dumpsys_activity_processes_relevant_after.txt`
  - `mcp_engines_before.json`、`mcp_engines_after.json`
  - `push_t2.txt`、`pull_t2.txt`
  - `mcp_t2_runtime_readonly.json`
  - `t2_runtime_readonly.result.json`
  - `host_summary.json`

### 8.2 证据说明（避免误读）

- `host_summary.json` 是宿主便捷汇总，不是唯一原始证据。`Bound services` 在 `dumpsys accessibility` 中是跨两行的字段；run1 的 `host_summary.json` 的 `boundServicesLines` 仅记录了首行（AutoJs6 行，尾随逗号），第二行 `Service[label=Bot.js ...]` 完整保存在原始 `dumpsys_accessibility.txt` / `dumpsys_accessibility_after.txt` 中。判断两个绑定以原始 `dumpsys_accessibility.txt` 的 Bound services 两行原文及 ActivityManager 活动连接为准。
- run1 的 `host_summary.json` 中 `errorsCount` 为 `null` 是 PowerShell 空数组 truthiness 造成的汇总字段问题；T2 原始 JSON 明确为 `errorOccurred=false`、`errors=[]`，脚本控制台 `errors=0`。
- 上述两处宿主汇总展示问题已在 `run_recovery_verification.ps1` 中修正（多行 `Bound services` 续行合并、空数组计数为 0），仅用于后续复现；**未重跑 T2、未改动原始证据**。

### 8.3 复现命令

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\recovery_verification
& .\run_recovery_verification.ps1 -RunName run1
```

- 使用现有 `D:\botjs\verify\mcp.ps1`（含 token，禁止打印/提交）与 MCP 客户端名 `probe`；ADB serial `emulator-5554`。
- 如有下一次验证，使用新的 `-RunName` 目录，避免覆盖本次 `run1` 原始证据。

### 8.4 阶段状态

- Phase 2B.2.3.2：**只读验证完成（PASS）**，等待架构师审核。
- Phase 2B.2.3 D1：**BLOCKED**（服务实例现已可用，但截图功能尚未测试；等待架构师安排下一轮最小化单帧测试）。
- Phase 2B.2 资源管理：**BLOCKED（保持）**。
- Phase 2C：**暂不进入**。
- 未修改正式 Provider、`main.node.js`、APK、MCP 配置或历史报告证据；未自动进入 D1 截图测试。