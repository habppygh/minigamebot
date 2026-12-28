# Phase 2B.2.3.1 — Accessibility Service Binding 只读诊断报告

- 日期：2026-12-28
- 阶段：Phase 2B.2.3.1（架构师在 Phase 2B.2.3 审核通过后下发的只读诊断任务）
- 结论先行：**Bot.js 自身无障碍服务组件未被 Android 系统启用/绑定**。系统级无障碍已开启，但启用列表和绑定列表中只有 AutoJs6 的服务；Bot.js Node 运行时位于 `org.botjs.app:script` 进程，`AccessibilityGlobals.getService()` 读取本进程内静态 `AccessibilityService.Companion.getInstance()` 得到 `null`，因此 `accessibility.accessibility.enabled=false`、`service=null`。这不是 Node 模块加载失败，也不是 `takeScreenshot` API 缺失，也不是 Android 全局无障碍关闭。
- 同时更正上一轮 Phase 2B.2.3 的诊断读取错误：前轮读的是 `require('accessibility').enabled/.service`（namespace 上不存在，值为 `undefined`，被 coercion 成 `false`/`null`）；正确读取路径是 `require('accessibility').accessibility.enabled/.service`。本轮用正确路径实测，实例值仍为 `false`/`null`，所以上一轮 **BLOCKED 的最终结论碰巧成立，但前轮用于支撑该结论的字段来源无效，不能再作为证据引用**。
- 本阶段未执行任何恢复、截图、系统设置修改、服务切换或进程操作；只读采集 1 次 T2 脚本并自然退出；D1 截图功能仍 **BLOCKED**，Phase 2B.2 资源管理仍 **BLOCKED**，未进入 Phase 2C。

---

## 1. 任务边界与合规核对

本轮按任务书执行，全部操作只读：

| 项目 | 要求 | 实际 |
| --- | --- | --- |
| 调用 `accessibility.takeScreenshot` | 禁止 | 未调用；T2 安全标志 `takeScreenshotCalled=false` |
| 调用 `requestScreenCapture` / MediaProjection | 禁止 | 未调用；安全标志均为 `false` |
| 调用 `accessibility.requiresService()` | 禁止（T2 明确禁止） | 未调用；仅检查 `typeof === 'function'`，标志 `requiresServiceCalled=false` |
| 调用 `accessibility.enableService()` / `clearCache()` / `getServiceAsync()` | 禁止 | 未调用；安全标志均为 `false` |
| 修改 Android 系统设置、启用/关闭/重启无障碍服务 | 禁止 | 未执行；`systemStateModified=false`、`accessibilitySettingsModified=false` |
| 重启 Bot.js / Android / 模拟器、杀进程、`engines.stopAll()` | 禁止 | 未执行；无 kill/stop/restart；MCP `engines` 运行前后均 `count=0` |
| 修改 `platform/screen-provider.js`、`main.node.js`、Bot.js APK、MCP 配置、正式 Provider | 禁止 | 未修改；仅新增 `binding_diagnostic/` 与报告、更新 README |
| Rhino / 反射 / 私有 API / npm | 禁止 | 未使用；仅 Node 公共模块、Python 只读 APK 审计、ADB 只读命令 |
| 实际截图 | 本阶段不调用截图 API | 0 张截图（未触发卡住分支；若卡住本应按用户偏好先用宿主 ADB `screencap` 留证，但本轮未触发） |

证据：`tests/screen_provider/accessibility_screenshot_audit/binding_diagnostic/evidence/run1/t2_runtime_readonly.result.json` 的 `safety` 字段、`host_summary.json` 的 `forbiddenActions`。

---

## 2. 环境与对象核验

| 项目 | 值 | 证据 |
| --- | --- | --- |
| 设备 / 系统 | MuMu 模拟器，Android 12 / SDK 32，720×1280，density 320（2x） | `evidence/run1/adb_devices.txt`、`device_info.txt` |
| ADB serial | `emulator-5554` | `adb_devices.txt` |
| Bot.js | 1.0.4 / versionCode 10004 | `dumpsys_package_botjs_relevant.txt`、T1 |
| 被测 APK 副本 | `D:\botjs\audit\org.botjs.app-1.0.4-base.apk`，199,859,307 bytes | `evidence/t1_apk_binding_audit.json` |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`（与期望一致） | T1 `apk.sha256_matches_expected=true` |
| Node 运行时 | Node v16.14.0，`process.title=Pluto.js v8`，`process.versions.autojspro=Pro 9.3.11-0` | T2 `runtime.processVersions` |
| AutoJs6（对照包） | `org.autojs.autojs6`，6.8.1 / versionCode 7732 | `dumpsys_package_autojs6_relevant.txt` |
| 设备项目根 | `/storage/emulated/0/botjs/mcp/MiniGameBot` | T2 `runtime.argv[1]` / `host_summary` |

> 说明：Bot.js 的无障碍服务组件声明为进程 `:script`；本轮 T2 的 Node 进程 PID 为 `14790`，`/proc/self/cmdline` 为 `org.botjs.app:script`，与 `ps` 中的 `org.botjs.app:script` PID 一致。

---

## 3. T1 — APK 静态审计（PASS）

原始证据：
- `binding_diagnostic/evidence/t1_apk_binding_audit.json`
- `binding_diagnostic/evidence/t1_apk_binding_audit.log`

脚本 `audit_accessibility_binding.py` 只读本地 APK 副本，不改 APK、不安装；检查项全部为 `true`（共 35 项，见 JSON `checks`）。

### 3.1 APK manifest 与无障碍组件

- `package="org.botjs.app"`, `versionName="1.0.4"`, `versionCode="10004"`（`manifest.checks` 均为 `true`）。
- 相关 Service 声明：

| Service | process | permission | exported | intent-filter action |
| --- | --- | --- | --- | --- |
| `org.botjs.app.feature.devtools.mcp.McpService` | `:script` | — | `false` | — |
| `org.botjs.app.feature.devtools.screenshot.ScreenshotBallService` | `:script` | — | `false` | — |
| `com.google.android.accessibility.selecttospeak.SelectToSpeakService` | `:script` | `android.permission.BIND_ACCESSIBILITY_SERVICE` | `true` | `android.accessibilityservice.AccessibilityService`、`android.intent.action.TTS_SERVICE` |

结论：Bot.js 包内**确实声明了自己的 AccessibilityService 组件**（类名 `SelectToSpeakService`，要求 `BIND_ACCESSIBILITY_SERVICE` 权限，位于 `:script` 进程，且与 `McpService` 同进程）。当前 APK 副本没有改动。

### 3.2 `accessibility.js` 实现（真实行为）

APK 内 asset 路径：`assets/v8/built_in_modules/accessibility.js`，大小 42,450 bytes，SHA-256 `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561`（与期望一致）。

关键行号与代码（原始片段见 T1 JSON `accessibility_js.snippets`）：

- line 34：`const accessibilityGlobals = $autojs.__internals.accessibilityGlobals;`
- line 285–298：`enableService(options = {})` 是实例方法；无 `timeout` 直接返回 `enableServiceInternal`；有 `timeout` 则用 `setTimeout` reject `TimeoutError` 包裹。
- line 299–331：`enableServiceInternal(options)`：
  1. 先读 `this.service`，非空直接返回（`return this.service`）；
  2. 若 `settings.enableAccessibilityServiceByRoot.value || this.hasSecureSettingsPermission()`，尝试 `AccessibilityServiceTool.ensureAccessibilityServiceEnabledBlocking.invoke(...)`，异常被吞掉；
  3. 可选 toast 后执行 `this.goToSettings()`；
  4. 返回 `accessibilityGlobals.getServiceAsync()`。
- line 332–334：`get service() { return accessibilityGlobals.getService(); }`
- line 335–337：`get enabled() { return this.service != null; }`
- line 338–341：`goToSettings()` 启动 `Settings.ACTION_ACCESSIBILITY_SETTINGS`（`FLAG_ACTIVITY_NEW_TASK`）。
- line 360–366：`requiresService(message = 'accessibility service is not enabled')` 只读 `this.service`，空则 `throw new Error(...)`。
- line 367–369：`clearCache() { accessibilityGlobals.clearCache(); }`
- line 400–402：`AccessibilityImpl.instance = new AccessibilityImpl(); const accessibilityInternal = AccessibilityImpl.instance;`
- line 411–412：`exports.accessibility = accessibilityInternal;`
- line 823–835：`takeScreenshot(displayId = 0)` 先 `OS.requiresAndroidVersion(ANDROID_R)`，再 `accessibilityInternal.requiresService()`（空则抛错），再 `accessibilityGlobals.takeScreenshot(service, displayId)`。

**namespace 与实例**：`exports.accessibility = accessibilityInternal` 只导出实例；模块 namespace 上没有 `enabled`/`service` 导出。T1 `namespace_export_patterns` 与 `checks.js_module_namespace_exports_enabled_service_absent=true` 均确认这一点。

### 3.3 `libautojs9.d.ts` 类型声明

- 路径：`assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts`
- 大小 579,417 bytes，SHA-256 `fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab`
- `declare module "accessibility"`：行 6970–7735；`interface Accessibility` 行 7046。
- 实例成员（约行 7078–7103）声明 `readonly service: AccessibilityService | null`、`readonly enabled: boolean`；`enableService(options?: EnableServiceOptions): Promise<AccessibilityService>` 文档写“Enable accessibility service, if no permission will request permission and wait for user to grant permission”。
- `clearCache()` 文档（约行 7181–7190）仅写“清除无障碍控件缓存 / Clear the accessibility cache of ui object”。
- `export const accessibility: Accessibility`（约行 7191–7200）；`export function takeScreenshot(displayId?: number): Promise<Image>`（行 7542，片段 7525–7544）。
- 类型声明同样**没有** namespace 级别的 `enabled`/`service` 导出。

### 3.4 DEX 字节码证据

**`AccessibilityGlobals`**（`classes6.dex`，SHA-256 `8fd27a1b6b6547d6a682d191eea687754444a40589dfb17bc2189e5f94e0df04`，类 `Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;`）：

- 字段仅有 `getServiceCallbacks: ArrayList`、`plutoJS: PlutoJS`——**没有任何 service 缓存字段**。
- `getService()` 字节码：`sget-object v0, AccessibilityService->Companion` → `invoke-virtual Companion.getInstance()` → `move-result-object` → `return-object`；即直接返回本进程内静态单例。
- `getServiceAsync()` 字节码：先调用 `Companion.getInstance()`；若实例非 null 则创建 `V8Promise` 并 `resolve(instance)` 返回；若为 null，则创建 `AccessibilityGlobals$a` 回调并调用 `Companion.registerEnableCallback(callback)`，成功注册后加入 `getServiceCallbacks`，返回 pending `V8Promise`。
- `takeScreenshot(service, displayId)` 字节码：创建 `V8Promise` 并 new `AccessibilityGlobals$b` 回调委托执行；未直接出现 `AccessibilityService.takeScreenshot` 调用（在回调类中，本轮未要求继续展开）。
- `clearCache()` 字节码只调用 `Lcom/stardust/obf/bot_a/b;->a()V`；该类在全部 14 个顶层 classes*.dex 中未找到定义（`clearCache_target_bot_a_b_defined_in_top_level_dex=false`），实现语义无法静态确认。
- `getBridge()` 调用 `AutoJs.getInstance().getAccessibilityBridge()`。

**`SelectToSpeakService`**（`classes3.dex`，SHA-256 `5dda933cd84c9ce11ccbf42ab5413539a30dfae81de5ecfe437f0551391d80e3`，类 `Lcom/google/android/accessibility/selecttospeak/SelectToSpeakService;`）：

- superclass：`Lcom/stardust/view/accessibility/AccessibilityService;`
- 方法名：`<init>`、`getRootInActiveWindow`、`hasCodeString`、`onCreate`、`onDestroy`、`onServiceConnected`。
- 父类 `Lcom/stardust/view/accessibility/AccessibilityService;` 在全部 14 个顶层 classes*.dex 中未找到定义（`superclass_accessibility_service_defined_in_top_level_dex=false`），因此无法从现有字节码静态确认 `Companion.getInstance()` 的赋值/清理时机与 `onServiceConnected` 内对 instance 的具体操作；本轮不据此下结论。

---

## 4. T2 — Node 运行时只读诊断（PASS）

原始证据：`binding_diagnostic/evidence/run1/t2_runtime_readonly.result.json`、`mcp_t2_runtime_readonly.json`、`mcp_engines_before.json`、`mcp_engines_after.json`。

运行方式：通过 Bot.js MCP `engines.run_file` 运行 `t2_runtime_readonly.node.js`，只读脚本自然结束。MCP 结果：`executionId=21`、`scriptExecutionId=21`、`status=finished`、`waited=true`、`waitMs=15000`、`durationMs=1706`；`consoleCount=1`（仅启动 TRACE），`resultReported=false`（结果写入文件后拉取）；执行前后 MCP `engines.list` 均 `count=0`、`executions=[]`。无人工 stop、无 kill、无卡住、无诊断截图。

### 4.1 引擎与进程

| 字段 | 值 |
| --- | --- |
| PID / PPID | `14790` / `1096` |
| `/proc/self/cmdline` | `org.botjs.app:script` |
| `process.argv` | `["node", "/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/binding_diagnostic/t2_runtime_readonly.node.js"]` |
| `process.execPath` | `node` |
| cwd | `/storage/emulated/0/botjs/mcp` |
| `__filename` / `require.main.filename` | 同一路径，即设备上的 `t2_runtime_readonly.node.js` |
| `process.title` | `Pluto.js v8` |
| `process.versions` | `node=v16.14.0`、`autojspro=Pro 9.3.11-0` |
| `engines.myEngine().id` | `21`（与本次 MCP `executionId=21` 一致） |
| `engines.myEngine()` 原型可见属性 | `constructor`, `execArgv`, `handler`, EventEmitter 方法（`addListener`, `on`, `once`, `removeListener`, ...） |

### 4.2 namespace 读取（复现前轮错误）

`require('accessibility')` 可加载，导出键共 32 个，包括 `accessibility`、`takeScreenshot`、`click` 等；`takeScreenshot`、`currentPackage`、`currentActivity` 类型均为 `function`。

| 字段 | 结果 |
| --- | --- |
| `hasOwn_enabled` / `in_enabled` | `false` / `false` |
| `enabled_raw` | `{type:"undefined", value:null}` |
| `hasOwn_service` / `in_service` | `false` / `false` |
| `service_raw` | `{type:"undefined", value:null}` |
| `accessibility_export_present` / `type` | `true` / `object` |

这直接复现了 Phase 2B.2.3 `lib/audit_kit.js` 第 183/186/188 行的错误来源：`const acc = require('accessibility'); acc.enabled === true` 得到 `false`（因为 `undefined === true` 为 false），`const svc = acc.service` 得到 `undefined`（随后记为 `servicePresent=false`）。旧证据中的 `enabled=false` / `service=null` 不是从真实 getter 得到的。

### 4.3 实例读取（正确路径）

`const acc = require('accessibility'); const inst = acc.accessibility;`

| 字段 | 结果 |
| --- | --- |
| `present` / `type` / `objectToString` | `true` / `object` / `[object Object]` |
| `constructorName` | `AccessibilityImpl` |
| 原型成员类型 | `enabled: getter`、`service: getter`、`windows: getter`；`requiresService`、`enableService`、`enableServiceInternal`、`clearCache`、`goToSettings` 等为 `function` |
| `inst.enabled` | **`false`**（type `boolean`，无异常） |
| `inst.service` | **`null`**（`servicePresent=false`、`serviceIsNull=true`、`serviceIsUndefined=false`、`serviceType="null"`） |
| `inst.requiresService` | `typeof === "function"`（`requiresServiceCallable=true`；**未调用**） |
| `inst.enableService` / `inst.clearCache` | 均为 `function`（可调用；**未调用**） |
| `$autojs.__internals.accessibilityGlobals` | 存在；成员 `getService`、`getServiceAsync`、`getBridge`、`clearCache`、`takeScreenshot` 均为 `function`；**未调用** |

### 4.4 安全标志

`t2.safety`：`requiresServiceCalled=false`、`takeScreenshotCalled=false`、`enableServiceCalled=false`、`clearCacheCalled=false`、`getServiceAsyncCalled=false`、`requestScreenCaptureCalled=false`、`mediaProjectionCalled=false`、`systemStateModified=false`、`accessibilitySettingsModified=false`。

---

## 5. T3 — 系统只读采集（PASS）

原始证据目录：`binding_diagnostic/evidence/run1/`。全部通过宿主 PowerShell 调用 ADB 只读命令采集；未修改系统状态。`dumpsys_activity_processes_relevant.txt` 为同次只读诊断会话内补充采集的 `dumpsys activity processes` 相关行（只读，未重启任何进程）。

### 5.1 Android 安全设置

文件 `secure_accessibility_settings.txt`：

- `settings get secure accessibility_enabled` = **`1`**
- `settings get secure enabled_accessibility_services` = **`org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher`**

即：系统全局无障碍已开启，但**启用列表只有 AutoJs6 的服务，没有 Bot.js 的 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`**。

### 5.2 `dumpsys accessibility` 关键段

文件 `dumpsys_accessibility.txt`：

- `Enabled services:{{org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher}}`
- `Bound services:{Service[label=AutoJs6, feedbackType[...], capabilities=169, eventTypes=TYPES_ALL_MASK, notificationTimeout=0, requestA11yBtn=false]}`
- `Binding services:{}`
- `Crashed services:{}`
- `Registered clients:{ [org.botjs.app][com.habppygh.shuzhi.recognizer][org.autojs.autojs6] }`（另有系统客户端列表）
- `attributes` 中 `installedServiceCount=3`（设备上已安装/声明的无障碍服务数量，不等于已启用数量）

**解读**：
- Enabled / Bound 中只有 AutoJs6 的 `AccessibilityServiceUsher`；Bot.js 的 `SelectToSpeakService` 不在其中。
- `Registered clients` 包含 `org.botjs.app` **不等于** Bot.js 的 AccessibilityService 已绑定；Registered clients 表示向 `AccessibilityManager` 注册客户端的应用，与 `Enabled services` / `Bound services` 是不同集合。机器人推理不能拿 Registered clients 当作服务可用证据。

### 5.3 `dumpsys package` 只读核对

- `dumpsys_package_botjs_relevant.txt`：`org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`，权限 `android.permission.BIND_ACCESSIBILITY_SERVICE`，Action `android.accessibilityservice.AccessibilityService`；版本 `1.0.4` / `10004`。
- `dumpsys_package_autojs6_relevant.txt`：`org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher`，权限 `android.permission.BIND_ACCESSIBILITY_SERVICE`；版本 `6.8.1` / `7732`。

### 5.4 进程列表（`ps -A` 过滤）

文件 `ps_relevant.txt`：

| 进程名 | PID | UID | 说明 |
| --- | --- | --- | --- |
| `org.botjs.app` | 2496 | u0_a52 | Bot.js 主进程 |
| `org.botjs.app:inputmethod` | 2778 | u0_a52 | Bot.js 输入法进程 |
| `org.botjs.app:remote` | 2815 | u0_a52 | Bot.js remote 进程 |
| `org.botjs.app:script` | **14790** | u0_a52 | Bot.js 脚本/MCP 进程，**T2 PID 相同**；`SelectToSpeakService` 声明的进程 |
| `com.habppygh.shuzhi.recognizer` | 4120 | u0_a50 | 数织识别 APK |
| `org.autojs.autojs6` | 5759 | u0_a42 | AutoJs6 独立包/独立进程 |

结论：Bot.js 与 AutoJs6 是不同包、不同 UID、不同进程；AutoJs6 的 `AccessibilityServiceUsher` 不能为 Bot.js `:script` 进程提供 Bot.js 的静态 `AccessibilityService.Companion.getInstance()` 实例。

### 5.5 `dumpsys activity processes` 补充只读证据

文件 `dumpsys_activity_processes_relevant.txt`：

- 3 条指向 Bot.js 无障碍服务的连接记录均带 `DEAD`：
  - `- ConnectionRecord{5fdad45 u0 CR FGSA CAPS DEAD org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:@47859bc}`
  - `- ConnectionRecord{975d142 u0 CR FGSA CAPS DEAD org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:@3bccb8d}`
  - `- ConnectionRecord{c507869 u0 CR FGSA CAPS DEAD org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:@8a08af0}`
- AutoJs6 的无障碍服务有活动连接记录与 ServiceRecord：
  - `- ConnectionRecord{c17cb51 u0 CR FGSA CAPS org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher:@5073878}`
  - `- ServiceRecord{5e4fc63 u0 org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher}`
- Bot.js `:script` 进程有 `FloatyService`、`McpService` 等 ServiceRecord，但**没有活动运行中的 Bot.js SelectToSpeakService 记录**。
- 进程 `14790:org.botjs.app:script` 为当前 top-activity 进程（与 MCP 运行脚本和宿主状态一致）。

这进一步支持“Bot.js 无障碍服务当前未处于有效启用/连接状态”；历史遗留的 DEAD 连接记录也与“此前绑定曾断开、之后未重新启用/连接”一致（但纯只读快照不能单独证明断开发生的具体时间/触发事件，见 §7）。

### 5.6 MCP 只读状态前后对照

`mcp_accessibility_status_before.json` 与 `mcp_accessibility_status_after.json` 内容一致：

```json
{"ok":true,"op":"status","service":false,"connected":false,"systemEnabled":false,"state":"disabled"}
```

运行前后状态未变化；它进一步说明 Bot.js 自身无障碍服务处于 disabled。

---

## 6. T4 — 其他运行上下文对比（NOT TESTED）

- 运行前 `engines.list.count=0`，运行后 `count=0`；当前没有发现第二个已存在的合法 Bot.js 脚本运行上下文。
- 本阶段禁止启动、停止或重启其他上下文/服务，因此没有创建对照运行上下文，也没有使用重启/停止手段制造对照。
- 结果：**NOT TESTED**。不能据此判断“其他上下文是否能读到非 null 的 accessibility.service”，也不能推断多引擎之间共享/隔离行为。
- 证据：`host_summary.json` 的 `t4OtherRuntimeContext`（`classification="NOT TESTED"`）、`mcp_engines_before.json`、`mcp_engines_after.json`。

---

## 7. 综合分析：事实、推断与 UNKNOWN

### 7.1 已确认事实（直接证据）

1. **系统层无障碍总开关开启**：`accessibility_enabled=1`。
2. **系统当前启用/绑定的无障碍服务只有 AutoJs6**：`enabled_accessibility_services` 仅含 `org.autojs.autojs6/...AccessibilityServiceUsher`；`dumpsys accessibility` 的 Enabled/Bound 也仅此服务；Binding/Crashed 为空。
3. **Bot.js 包声明了自身无障碍组件**：`org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`，`BIND_ACCESSIBILITY_SERVICE` 权限，`exported=true`，进程 `:script`，含 `AccessibilityService` intent-filter。
4. **Bot.js 的无障碍组件不在系统启用列表中，也无活动绑定**：settings 无该组件；MCP `accessibility op=status` 前后均为 `state="disabled"`、`systemEnabled=false`；ActivityManager 中只有 3 条 `DEAD` 的历史连接记录，无活动 ServiceRecord。
5. **Bot.js Node 运行时位于 `org.botjs.app:script` 进程**：T2 PID `14790` 与 `ps` 中 `org.botjs.app:script` PID 一致；`engines.myEngine().id=21` 与 MCP `executionId=21` 一致。
6. **Node 模块可加载、实例存在、getter 可正常执行**：`require('accessibility')` 返回 32 个导出键；`require('accessibility').accessibility` 是 `AccessibilityImpl` 实例；实例的 `enabled` getter 返回 `false`，`service` getter 返回 `null`。
7. **Module namespace 没有 `enabled`/`service`**：两者 raw 类型均为 `undefined`，`hasOwn`/`in` 均为 `false`。
8. **实例 `enabled`/`service` 的源码路径**：`enabled` 返回 `this.service != null`；`service` 返回 `accessibilityGlobals.getService()`；DEX 中 `AccessibilityGlobals.getService()` 直接返回 `AccessibilityService.Companion.getInstance()`，且 `AccessibilityGlobals` 没有 service 缓存字段。
9. **AutoJs6 服务属于另一个包/进程/UID**：`org.autojs.autojs6`（PID 5759，u0_a42）与 Bot.js `:script`（PID 14790，u0_a52）分离；AutoJs6 的服务不是 Bot.js 本进程的静态单例。
10. **上一轮 Phase 2B.2.3 的只读字段来源有误**：`lib/audit_kit.js` 第 183/186/188 行读 namespace 的 `enabled`/`service`（得到 `undefined`）而非 `acc.accessibility` 实例 getter；旧报告与该预检字段不能再作为“实例 getter 返回 false/null”的直接证据；本轮正确路径复测的实例结果仍为 `false`/`null`。

### 7.2 有证据支持的推断（非直接实测）

- **直接原因链（高可信）**：Bot.js 自身 AccessibilityService 未启用/未处于有效绑定状态 → Bot.js `:script` 进程内 `AccessibilityService.Companion.getInstance()` 静态单例为 null → `AccessibilityGlobals.getService()` 返回 null → `AccessibilityImpl.service=null`、`enabled=false` → `requiresService()` 若被调用将抛 `accessibility service is not enabled`，因此 `takeScreenshot()` 在当前状态下不可用。
  - 该链条中“组件未启用/无活动绑定”“getter 返回值”“getService 字节码读取本进程静态单例”均为已确认事实；将两者连接为运行时因果属于基于代码与状态的合理推断；未调用 `requiresService()`/`takeScreenshot()` 做行为验证（任务禁止）。
- **当前禁用状态的可能由来（历史证据支持，不能证明本轮具体触发事件）**：
  - `reports/phase-1-core-skeleton.md:226` 附近历史记录表明：执行 `am force-stop org.botjs.app` 后，Android 无障碍启用列表会移除 Bot.js 服务，只剩 AutoJs6；当时把 `org.autojs.autojs6/...AccessibilityServiceUsher` 与 `org.botjs.app/...SelectToSpeakService` 一起写入 `enabled_accessibility_services` 后，`accessibility status` 恢复为 `connected`，并备注“属于设备环境恢复操作；后续如果再重启 Bot.js，需要重新确认无障碍已启用”。
  - 本轮同时观察到 ActivityManager 中存在 3 条 `DEAD` 的 Bot.js `SelectToSpeakService` 连接记录，而没有活动 ServiceRecord，说明此前确实存在已断开的绑定历史。结合 Phase 2B.2.1/2B.2.2 历史中的进程异常/重启记录，**当前最可能的解释是 Bot.js 进程曾被停止/异常退出/重启，系统把 Bot.js 的无障碍服务从启用绑定中移除，之后未重新启用**。
  - 但本轮是只读快照，不能证明究竟是哪一次停止/崩溃/更新导致当前 disabled，也不能证明系统在任何重启场景下都必然移除服务；因此“具体触发事件/时间”仍属于 **UNKNOWN**。

### 7.3 UNKNOWN（不能声称已知）

1. Bot.js 服务当前未启用的**确切触发事件与时间**（只读快照无法回溯；历史证据只证明机制存在）。
2. 在当前已存在的 `:script` 进程（PID 14790）中，若由系统重新启用 `SelectToSpeakService`，`AccessibilityService.Companion.getInstance()` 是否会在**无需重启 Bot.js/Node 进程**的情况下实时变为非 null（DEX 父类 `Lcom/stardust/view/accessibility/AccessibilityService;` 和 `onServiceConnected` 实现不在顶层 dex 中，无法静态确认；本轮禁止尝试）。
3. `SelectToSpeakService.onServiceConnected` 具体如何设置/清理 `Companion` 静态单例（父类字节码不可见）。
4. 通过官方 `accessibility.enableService(options)` 在当前引擎内启用后，回调 Promise 是否能在无重启条件下 resolve、需要多长时间、是否会被前台界面/系统弹窗打断（未执行，属禁止操作）。
5. `accessibility.clearCache()` 的底层 `com.stardust.obf.bot_a.b.a()` 具体语义，以及它是否会对绑定产生任何影响（顶层 dex 未定义；文档只写清控件缓存；无重连证据）。
6. 同一设备上其他合法 Node 运行上下文/多引擎的 `accessibility.service` 状态（T4 NOT TESTED；当前只有单个运行时上下文，不能创建/停止/重启对照）。
7. 服务失效或未启用时 `takeScreenshot()` 返回的 Promise 具体 reject/挂起行为（本轮未调用截图 API；D1 相关行为继续 UNKNOWN）。
8. 为何 `dumpsys accessibility` 的 Registered clients 包含 `org.botjs.app` 的具体内部注册来源（只确认 Registered clients 不等同于无障碍服务已启用/绑定）。

---

## 8. T5 — 恢复方式评估（只评估，不执行）

> 边界：以下仅记录基于公开文档/公开 API/APK 明确实现与历史记录的候选方案和风险；本阶段**不执行**任何恢复、不修改系统设置/服务、不重启/杀进程、不调用 `enableService()`/`clearCache()`。

| 方案 | 官方性/证据 | 是否修改系统状态 | 是否需用户确认/交互 | 是否需重启 Bot.js 或 Node 引擎 | 对现有自动化的影响 | 生命周期/复发风险 | 本阶段建议 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **A. 用户手动在 Android 系统设置 → 无障碍中开启 Bot.js（`SelectToSpeakService`），并保留 AutoJs6 无障碍服务** | 官方系统 UI；Bot.js manifest 明确声明该组件（`BIND_ACCESSIBILITY_SERVICE`、进程 `:script`）；历史 Phase 1 记录显示恢复启用列表后状态回到 connected | **是**（新增/启用 Bot.js 无障碍服务绑定） | **是**，必须由用户明确确认并手动操作；不可由 Agent 擅自点按或修改 | **预计不需要**：组件运行在 `:script` 进程，系统启用后由系统绑定；但“现有 PID 14790 是否立即获得非 null 单例”尚未实测（见 UNKNOWN 2/3），不能保证；若需重启须另案批准 | 会新增第二个启用的无障碍服务；若保留 AutoJs6，可能增加系统事件分发/资源占用；若误关闭 AutoJs6 会影响 AutoJs6 的自动化；两者包名/服务名不同，需选对 Bot.js 组件 | 中：历史证据表明 `force-stop org.botjs.app` 会把 Bot.js 服务从启用列表移除；之后 Bot.js 崩溃/停止/更新可能再次丢失，需要重新确认/恢复；保留 AutoJs6 是否长期稳定共存未实测 | **唯一有直接针对性、基于官方系统界面的候选恢复路径；本阶段不执行，需架构师批准后由用户手动操作并另行做恢复验证** |
| **B. 在 Node 脚本中调用官方 `accessibility.enableService(options)`** | 官方公开 API（`accessibility.js` line 285–331；`libautojs9.d.ts` 声明 `enableService(options?: EnableServiceOptions): Promise<...>`；文档明说无权限会请求权限并等待用户授权） | **是**：若有 root/secure-settings 权限会调用 `AccessibilityServiceTool.ensureAccessibilityServiceEnabledBlocking`；否则 `goToSettings()` 打开 `ACTION_ACCESSIBILITY_SETTINGS` 等待用户开启 | **是**：无权限时必须用户手动在系统设置开启；会弹出设置界面/toast（若传 toast）；不是无交互自动恢复 | 调用本身在现有 Node 引擎内；是否无需重启即可在现有引擎内 resolve 未实测；若未授权会返回 pending Promise（可由 `options.timeout` 超时 reject，超时行为未实测） | 会把前台切到系统无障碍设置页，可能影响当前界面/自动化流程；如果被用于无人值守流程，可能长时间 pending 并占用引擎；root/secure settings 分支会直接改系统设置，风险更高 | 高：属于修改系统/需要用户交互的路径，不能当作安全的 headless 恢复；即使成功，同样可能因 Bot.js 停止/崩溃/更新再次失效 | **不执行；不建议作为自动/无人值守恢复；仅作为“用户手动开启”的官方 API 封装登记，需要时另案批准** |
| **C. 调用 `accessibility.clearCache()`** | 公开 API，但类型文档只写“清除无障碍控件缓存”；`accessibility.js` line 367–369 委托 `accessibilityGlobals.clearCache()`；DEX 只调用未在顶层 dex 定义的 `Lcom/stardust/obf/bot_a/b;->a()V` | 不改系统设置；可能清内部缓存状态 | 否 | 否 | 未知（内部实现不可见）；无证据表明它重新启用/重新绑定无障碍服务 | 无任何重连/恢复证据；把它当作恢复无依据 | **不建议、不执行**；当前 `service=null` 是服务未启用/未绑定，`clearCache` 不是服务启用 API |
| **D. 直接使用 `adb shell settings put secure enabled_accessibility_services ...`（历史 Phase 1 曾用于恢复）** | 非应用公开 API；属于系统设置写入；历史报告 `reports/phase-1-core-skeleton.md:226` 记录过当时恢复步骤并注明“属于设备环境恢复操作，后续如果再重启 Bot.js，需要重新确认无障碍已启用” | **是，直接修改系统 secure settings** | **是**，必须经用户/架构师明确批准；Agent 本阶段禁止执行 | 历史记录未说明需要重启；但当前未验证，不能保证 | 高风险：若只写 Bot.js 而漏写 AutoJs6 或覆盖其他已启用服务，会破坏现有无障碍配置；历史记录显示当时列表包含 AutoJs6 + Bot.js 两个服务 | 高：强停 Bot.js 后服务仍可能再次被移除；不同 Android/OEM 行为可能不同；误写值可能影响其他自动化 | **本阶段不执行、不推荐作为首选**；如架构师批准，必须先完整备份当前值并由用户确认，禁止盲写 |
| **E. 重启 Bot.js / 重启 Android/模拟器 / 杀进程 / `engines.stopAll()`** | 禁止操作；历史记录反而证明 `am force-stop org.botjs.app` 会把 Bot.js 服务从启用列表移除 | 会改变进程/系统状态 | 是 | 是 | 高：中断 MCP/脚本/其他服务；不保证能恢复无障碍 | **历史证据显示这不是恢复方法，反而可能造成服务被移除/维持 disabled**；重启 Android 后 Bot.js 服务是否自动启用未知 | **禁止，不执行，不推荐** |
| **F. 保持现状（D1 继续 BLOCKED，等待架构师决策）** | 本阶段任务边界默认 | 否 | 否（等待审阅） | 否 | 无影响 | 无新增风险；D1 保持不可测 | **当前默认建议**；在架构师批准 A/B 的受控恢复验证前，不做任何恢复 |

**T5 结论**：目前没有发现“官方公开、无需用户确认、无需改系统状态、无需重启、且已有重连证据”的安全自动恢复 API。唯一直接针对当前问题且有官方系统界面/组件证据的候选是 **A（用户手动在系统设置启用 Bot.js `SelectToSpeakService`，保留 AutoJs6）**；`enableService()` 只是官方对同一系统启用流程的 API 封装，会打开设置或依赖权限/用户交互，不能当作无感自动修复。`clearCache()`、直接 `settings put`、重启/杀进程均不建议在本阶段执行。本阶段按只读边界不恢复，等待架构师裁定下一步。

---

## 9. 验收分类

| 项目 | 结果 | 说明 |
| --- | --- | --- |
| T1 APK 内 `accessibility.js`/manifest/types/DEX 只读审计 | **PASS** | 哈希匹配；getter 来源、`requiresService`、`enableServiceInternal`、`clearCache`、`takeScreenshot`、`AccessibilityGlobals` 字节码、`SelectToSpeakService` 定义均有原始证据 |
| T2 Node 运行时只读诊断 | **PASS** | 正确读取实例 getter：`enabled=false`、`service=null`；namespace 值 `undefined`；PID/引擎 ID/入口/安全标志齐全；脚本 1706 ms 自然退出，executionId=21 |
| T3 系统只读采集 | **PASS** | settings、dumpsys accessibility、dumpsys package、ps、dumpsys activity processes、MCP 前后状态均已留证 |
| T4 其他运行上下文对比 | **NOT TESTED** | 无第二合法运行上下文；禁止启动/停止/重启，未制造对照 |
| T5 恢复方式评估 | **PASS（仅评估）** | 已基于公开文档/公开 API/APK 明确实现与历史记录评估 A–F；未执行任何恢复 |
| 根因定位 | **已确认直接状态 + 历史支持的可能由来** | 直接状态：Bot.js 自身无障碍服务组件未启用/未有效绑定，静态单例 null；具体历史触发事件/时间 UNKNOWN |
| 上一轮 Phase 2B.2.3 诊断字段更正 | **已更正并记录** | 前轮 namespace 读取错误；实例正确读取仍为 false/null；旧预检字段不能作为直接证据 |
| D1 截图功能实际可用性 | **BLOCKED** | 服务实例不可用；未调用截图 API；图片有效性/PNG/60 秒吞吐/资源效应 NOT TESTED；服务失效 Promise 行为 UNKNOWN |
| Phase 2B.2 资源管理 | **BLOCKED（保持）** | 与本阶段无关，未修改 Provider/APK/系统状态；继续等待架构师 |
| 是否进入 Phase 2C | **否** | 未开始、未修改正式 Provider/主入口 |

---

## 10. 证据文件清单

目录：`tests/screen_provider/accessibility_screenshot_audit/binding_diagnostic/`

- 脚本：
  - `audit_accessibility_binding.py`（T1 静态审计）
  - `t2_runtime_readonly.node.js`（T2 设备只读诊断）
  - `run_binding_diagnostic.ps1`（宿主 T3 采集 + T2 执行 + 汇总）
  - `README.md`、`.gitignore`
- T1：
  - `evidence/t1_apk_binding_audit.json`
  - `evidence/t1_apk_binding_audit.log`
- 本轮运行 `evidence/run1/`：
  - `adb_devices.txt`、`device_info.txt`
  - `secure_accessibility_settings.txt`
  - `dumpsys_accessibility.txt`
  - `dumpsys_package_botjs_relevant.txt`、`dumpsys_package_autojs6_relevant.txt`
  - `ps_relevant.txt`
  - `dumpsys_activity_processes_relevant.txt`（同次只读会话补充采集）
  - `mcp_engines_before.json`、`mcp_engines_after.json`
  - `mcp_accessibility_status_before.json`、`mcp_accessibility_status_after.json`
  - `push_t2.txt`
  - `mcp_t2_runtime_readonly.json`
  - `t2_runtime_readonly.result.json`
  - `host_summary.json`

未包含真实截图（本轮 0 张）；未包含 APK 本体、MCP helper 或访问令牌。`binding_diagnostic/.gitignore` 排除图片与临时文件。

---

## 11. 复现方式

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\binding_diagnostic

# T1：静态审计（只读本地 APK 副本；不修改 APK，不提交 APK）
python .\audit_accessibility_binding.py --apk D:\botjs\audit\org.botjs.app-1.0.4-base.apk --out .\evidence\t1_apk_binding_audit.json

# T2/T3：设备只读诊断（需现有 D:\botjs\verify\mcp.ps1；不得打印/提交其中的 token）
& .\run_binding_diagnostic.ps1 -RunName run1
```

- 宿主脚本通过 `C:\Program Files\Netease\MuMu\nx_main\adb.exe -s emulator-5554` 执行只读 ADB 命令，并通过 MCP 客户端名 `probe` 调用 `engines.list`、`engines.run_file`、`accessibility(status)`；不调用截图/服务开关/stop/kill。
- 若 T2 卡住，`run_binding_diagnostic.ps1` 会先用 ADB `screencap` 保存宿主诊断截图后再记录结果；本轮 T2 在 1706 ms 内自然结束，未触发该分支。
- 本轮为单次完整只读运行（`run1`）；未重复多次运行、未做恢复实验。

---

## 12. 下一步建议（等待架构师审核，不自动执行）

1. 请架构师审阅本报告，确认是否批准**由用户在 Android 无障碍设置中手动启用 Bot.js `SelectToSpeakService`、同时保留 AutoJs6 `AccessibilityServiceUsher`** 的受控恢复步骤；批准前不修改任何系统状态。
2. 若获批准，恢复动作仅由用户手动完成或按架构师明确的用户确认流程执行；恢复后先只读复测 `accessibility.accessibility.enabled/service` 与 `dumpsys accessibility` 的 Enabled/Bound 状态，再决定是否进入 D1 截图验证；不直接调用 `takeScreenshot()` 盲测。
3. 若暂不恢复，则 D1 继续 BLOCKED，等待 Bot.js 官方修复或架构师调整方案；Phase 2B.2 资源管理继续 BLOCKED，不进入 Phase 2C。