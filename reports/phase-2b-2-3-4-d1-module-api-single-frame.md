# Phase 2B.2.3.4 — D1 模块级 Accessibility Screenshot 单帧验证报告

- 日期：2026-12-28
- 阶段：Phase 2B.2.3.4（架构师已 APPROVED；Phase 2B.2.3.3 报告与交付 PASS；Phase 2B.2 资源管理保持 **BLOCKED**；Phase 2C 保持 **NOT APPROVED**）
- 本轮结论：**T2 调用已实际执行一次，但被 Android 以 `java.lang.SecurityException: Services don't have the capability of taking the screenshot.` 拒绝（Promise reject，62 ms）**。T0 版本确认 PASS；T1 只读预检 PASS并放行 T2；**`accessibilityModule.takeScreenshot()` 实际调用次数 = 1**，无第二次调用、无重试。因未返回图像，图像有效性 / PNG 保存 / PNG 复读 / SHA-256 / 运行时 `recycle()` 均 **NOT TESTED**。D1 单帧技术验证未通过（T2 FAIL）。
- 代码与证据目录：`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame_module_api/`
- 报告路径：`reports/phase-2b-2-3-4-d1-module-api-single-frame.md`
- 本阶段最终 commit SHA：见交付消息（本报告与脚本、原始证据同一提交；Git 无法在文件内自引用本次提交哈希）。

---

## 1. 环境信息

| 项 | 值 | 来源 |
| --- | --- | --- |
| 执行环境 | Windows 本地 PC，PowerShell 7；ADB serial `emulator-5554` | `evidence/run1/adb_devices.txt` |
| 模拟器 / Android | MuMu 模拟器，Android 12 / SDK 32，720×1280 竖屏，density 320，15 FPS 保持未改 | T1 `screen` 读数 + 宿主 `dumpsys display` |
| Bot.js | **1.0.4**（versionCode `10004`），APK size `199,859,307` bytes，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | `evidence/run1/t0_version_confirm.json`、`version_*` |
| Node 运行时 | `v16.14.0`；`Pluto.js v8`；`autojspro` `Pro 9.3.11-0` | T1/T2 result `runtime` |
| Bot.js 进程 | `org.botjs.app:script` PID `14790`（主进程 `2496`；`:inputmethod` `2778`；`:remote` `2815`） | 宿主 `before_t1_ps.txt` / `after_t2_ps.txt` |
| AutoJs6 进程 | `org.autojs.autojs6` PID `5759` | 同上 |
| 无障碍服务 | Bot.js `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`；AutoJs6 `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher` | 宿主 `before_t1_*` / `after_t1_*` / `after_t2_*` |
| 仓库基线 HEAD | `39dc8d687ff78018146ec966d7a5c60b155c06c6`（工作区干净） | 执行前 `git rev-parse HEAD` |

---

## 2. 上一阶段阻断原因与本阶段 API 修正

### 2.1 上一阶段为什么 BLOCKED

Phase 2B.2.3.3 任务书要求 T1 检查 `typeof accessibilityInstance.takeScreenshot === "function"`，并在 T2 调用 `accessibilityInstance.takeScreenshot()`。T1 实测：

- `accessibilityModule.accessibility` 是 `AccessibilityImpl` 实例（`typeof object`），`enabled === true`、`service` 非 null；
- `typeof accessibilityInstance.takeScreenshot === "undefined"`；
- `typeof accessibilityModule.takeScreenshot === "function"`。

因此上一阶段按门禁安全停止：T2 未运行，`accessibilityInstance.takeScreenshot()` 调用次数 **0**；T0 静态审计已确认 `takeScreenshot` 实际是模块级导出（`accessibility.js:823-836`、`exports.takeScreenshot = takeScreenshot`），`AccessibilityImpl` 类体（151-399 行）没有该方法。上一阶段报告与证据保留在 `d1_single_frame/` 未修改；架构师已裁定其报告与交付 PASS、T0/T1 PASS、T2/D1 仍 NOT TESTED。

### 2.2 本阶段修正的 API 导出位置

| 项 | Phase 2B.2.3.3（原任务书） | Phase 2B.2.3.4（修正后） |
| --- | --- | --- |
| 实例状态读取 | `accessibilityModule.accessibility.enabled` / `.service` | 同左（不变） |
| 截图 API 检查 | `typeof accessibilityInstance.takeScreenshot` | **`typeof accessibilityModule.takeScreenshot`** |
| 截图调用点 | `accessibilityInstance.takeScreenshot()` | **模块级导出的 `accessibilityModule.takeScreenshot()`**（唯一调用一次） |
| 图像 API 前置检查 | 原任务书未将其作为 T1 门禁 | **`typeof imageModule.writeImageSync === "function"` 与 `typeof imageModule.readImageSync === "function"` 均纳入 T1 门禁** |
| 服务恢复方法 | 禁止直接调用 `requiresService()` 等 | **仍禁止 Agent 直接调用**；只允许模块级公开 API 自身内部路径间接触发其实现 |

本阶段 T1/T2 脚本均严格按上表同步修正，避免“门禁检查 A、实际调用 B”的不一致。T2 脚本中 `accessibilityModule.takeScreenshot(` 字面调用表达式全文件仅 **1 处**（第 338 行赋值调用），无实例方法调用。

---

## 3. 严格边界核对

| 禁止事项 | 是否发生 | 证据 |
| --- | --- | --- |
| 重跑 Phase 2B.2.3.2 | **否** | 仅新增本阶段目录；未修改历史证据 |
| 调用 MediaProjection / `requestScreenCapture()` / `ScreenCapturer` | **否** | T1/T2 `safety` 全 false；宿主脚本无相关调用 |
| 直接调用 `requiresService()` / `enableService()` / `clearCache()` / `getServiceAsync()` | **否（Agent 直接调用 0 次）** | T1/T2 `safety` 全 false；仅模块级公开 `takeScreenshot()` 内部实现会走其自身 `requiresService()`（Android 返回 SecurityException，未进入成功截图路径） |
| 修改 Android 无障碍设置，启停/重启服务 | **否** | 仅宿主 ADB `settings get` / `dumpsys` / `ps` 只读；无 `settings put`、无服务操作 |
| 重启 Bot.js / Android / MuMu | **否** | 进程 PID 前后一致（2496/2778/2815/5759/14790）；未重启任何进程 |
| 调用 kill / `engines.stop()` / `engines.stopAll()` / 人工停止测试引擎 | **否** | 宿主未调用 stop/stopAll；T1、T2 均自然结束；`engines.list` 前后 0 |
| 循环/连续/并发截图、60 秒吞吐测试、第二次截图 | **否** | T2 `screenshot.callCount=1`；本阶段仅一次 T2 运行；无重试 |
| 使用 root 截图或 ADB `screencap` 作为 D1 成功证据 | **否** | 宿主脚本无 `screencap`；本阶段无截图产物 |
| 将 PNG 原始文件提交 GitHub | **否（本阶段无 PNG 生成）** | 设备 `out/` 仅 2 个 JSON；`device_out_listing_after_run.txt`；仓库无 PNG；`.gitignore` 排除 `out/`、`*.png` |
| 修改正式代码 `platform/screen-provider.js`、`main.node.js`、`platform/device.js` | **否** | `git status` 仅新增本阶段目录；正式文件无改动 |
| 修改 APK 版本/服务配置或 MCP 配置 | **否** | 仅读取包信息与 APK SHA-256；未安装/修改任何 APK 或 MCP 配置 |
| 修改上一阶段报告、脚本或原始证据 | **否** | `d1_single_frame/` 文件未修改；T0 引用文件 SHA-256 `accd0adec490a4b4c516f1569ba8666af38662d2b4b886b8b9eef896a5c542d7` |

---

## 4. T0 — 版本确认与静态审计复用（结果：**PASS**）

Phase 2B.2.3.4 按要求不重复解压 APK 或重新执行完整 DEX 审计，直接引用上一阶段证据：

- 引用证据路径：`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/evidence/run1/t0_static_audit.json`
- 引用文件 SHA-256：`accd0adec490a4b4c516f1569ba8666af38662d2b4b886b8b9eef896a5c542d7`
- 记录文件：`evidence/run1/t0_reused_reference.json`
- 上一阶段 T0 结论摘要：`accessibilityModule.takeScreenshot` 是模块级 async 函数（`accessibility.js:823-836`，`exports.takeScreenshot = takeScreenshot`；`.d.ts:7542` 声明 `Promise<Image>`）；`AccessibilityImpl` 类体无 `takeScreenshot`；`Image` 公开 `.width`/`.height`、`writeImageSync(..., ".png", 100)`、`readImageSync()`、`Image.prototype.recycle()`。

### 4.1 当前设备 Bot.js 版本/APK 哈希核对

`evidence/run1/t0_version_confirm.json`（宿主 ADB 只读采集，2026-12-28T19:42:19+08:00）：

| 项 | 当前设备实测 | 上一阶段 T0 期望值 | 是否一致 |
| --- | --- | --- | --- |
| versionName | `1.0.4` | `1.0.4` | **是** |
| versionCode | `10004` | —（记录） | — |
| APK 路径 | `/data/app/~~grhHZGlcIL6DKAgN6cFMaQ==/org.botjs.app-oxMWFIesF4pTIpTcNk0PJA==/base.apk` | — | — |
| APK 大小 | `199,859,307` bytes | `199,859,307` bytes | **是** |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | **是** |
| `versionMatches` | **true** | — | **PASS；允许继续 T1/T2** |

原始命令输出：`version_dumpsys_package_filtered.txt`、`version_pm_path.txt`、`version_apk_stat.txt`、`version_apk_sha256.txt`。

---

## 5. T1 — 修正后的运行前只读预检（结果：**PASS**，门禁放行 T2）

T1 脚本：`t1_module_api_preflight.node.js`；结果：`evidence/run1/t1_module_api_preflight.result.json`；宿主汇总：`evidence/run1/t1_host_summary.json`；MCP 原始响应：`evidence/run1/mcp_t1_preflight.json`。

### 5.1 T1 运行时事实

| 字段 | 实际值 |
| --- | --- |
| 开始 / 结束（UTC） | `2026-12-28T11:42:32.038Z` / `2026-12-28T11:42:32.645Z` |
| 脚本时长 | 607 ms |
| MCP `engines.run_file` | `executionId=25`、`scriptExecutionId=25`、`status="finished"`、`waited=true`、`waitMs=15000`、`durationMs=1632`、`consoleCount=1` |
| 宿主总墙钟 | 1721 ms |
| Node.js 版本 | `v16.14.0` |
| `process.pid` | `14790`（宿主 `ps` 中 `org.botjs.app:script` PID `14790`，一致） |
| `process.ppid` | `1096` |
| 进程 cmdline / title | `org.botjs.app:script` / `Pluto.js v8` |
| `engines.myEngine().id` | `25`（与本次 MCP `executionId=25` 一致） |
| `require('accessibility')` | 加载成功，无异常 |
| `accessibilityModule.accessibility` | 存在，`typeof "object"`，`constructorName="AccessibilityImpl"` |
| `accessibilityInstance.enabled` | 读取成功，`typeof "boolean"`，**值 `true`** |
| `accessibilityInstance.service` | 读取成功，`isNull=false`、`isUndefined=false`、`typeof "object"`、**present=true（非 null）** |
| `typeof accessibilityModule.takeScreenshot` | **`"function"`** |
| `typeof accessibilityInstance.takeScreenshot` | `"undefined"`（仅作对照记录；本阶段不作为门禁） |
| `require('image')` | 加载成功，无异常 |
| `typeof imageModule.writeImageSync` | **`"function"`** |
| `typeof imageModule.readImageSync` | **`"function"`** |
| 动态屏幕读数 | `require('device').device.displayMetrics`：`widthPixels=720`、`heightPixels=1280`、`density=2`、`densityDpi=320`、`scaledDensity=2` → `width=720, height=1280, orientation="portrait", ok=true` |
| `preconditions` | `instanceEnabledTrue=true`、`serviceNonNull=true`、`moduleTakeScreenshotIsFunction=true`、`writeImageSyncIsFunction=true`、`readImageSyncIsFunction=true`、`screenDimensionsPositive=true`、**`allPassed=true`**、`blockedReason=null` |
| 异常 | T1 `errors=[]`、`errorOccurred=false` |
| 安全标志 | `calledScreenshot=false`、`calledModuleTakeScreenshot=false`、`calledInstanceTakeScreenshot=false`、`calledEnableService=false`、`calledRequiresService=false`、`calledClearCache=false`、`calledGetServiceAsync=false`、`calledServiceMethods=false`、`calledRequestScreenCapture=false`、`calledScreenCapturer=false`、`calledMediaProjection=false`、`modifiedSystemState=false`、`stoppedEngine=false` |

### 5.2 T1 门禁

`host_summary.json.gate`：

```json
{
  "t2Allowed": true,
  "reasons": [],
  "t1ResultPath": "t1_module_api_preflight.result.json"
}
```

T1 结果已拉回、MCP `status=finished`、自然退出无挂起、六项前置条件全为 true，宿主编排按任务书 **push 并运行 T2 一次**。

### 5.3 T1 前后 Android 系统只读快照（宿主 ADB；权威系统证据）

| 检查项 | before_t1 | after_t1 | 说明 |
| --- | --- | --- | --- |
| 全局无障碍开关 | `accessibility_enabled=1` | `1` | 开启 |
| Enabled services | Bot.js `SelectToSpeakService` 与 AutoJs6 `AccessibilityServiceUsher` 同时存在 | 同左 | 两个服务均 Enabled |
| Bound services | `Service[label=AutoJs6, ... capabilities=169, ...]` 与 **`Service[label=Bot.js, ... capabilities=41, ...]`** 同时存在 | 同左 | 两个服务均 Bound；Bot.js 的 capabilities=41 记录为关键观察 |
| Binding / Crashed | `Binding services:{}` / `Crashed services:{}` | 同左 | 无绑定中/崩溃服务 |
| VirtualDisplay | 11 个，ID `40..50` | 11 个，ID `40..50` | 与历史基线一致 |
| 进程 PID | `2496` / `2778` / `2815` / `5759` / `14790` | 全部相同 | 无进程退出或重启 |
| MCP `engines.list` | `count=0` | `count=0` | T1 执行时仅自身 1 个引擎，执行前后宿主列表均 0 |

原始文件：`before_t1_*`、`after_t1_*`。

---

## 6. T2 — 唯一一次模块级截图调用（结果：**FAIL — Promise reject**）

T2 脚本：`t2_module_api_single_frame.node.js`；结果：`evidence/run1/t2_module_api_single_frame.result.json`；宿主汇总：`evidence/run1/t2_host_summary.json`；MCP 原始响应：`evidence/run1/mcp_t2_single_frame.json`。

### 6.1 调用前自检与唯一调用

- T2 自检：`instanceEnabledTrue=true`、`serviceNonNull=true`、`moduleTakeScreenshotIsFunction=true`、`writeImageSyncIsFunction=true`、`readImageSyncIsFunction=true`、`allPassed=true`、`blocked=false`。
- 调用次数：**1 次**（`screenshot.callCount=1`、`safety.calledTakeScreenshotCount=1`、`safety.calledModuleTakeScreenshot=true`、`safety.calledInstanceTakeScreenshot=false`）。
- 调用入口：`require('accessibility')` 的模块级导出函数（`accessibilityModule.takeScreenshot`）；全文件仅 1 处字面调用表达式。
- 没有第二次调用、没有重试、没有循环、没有超时后重试。

### 6.2 调用结果

| 字段 | 实际值 |
| --- | --- |
| T2 开始 / 结束（UTC） | `2026-12-28T11:42:35.072Z` / `2026-12-28T11:42:35.665Z` |
| T2 脚本时长 | 593 ms |
| 调用开始 / 结束（UTC） | `2026-12-28T11:42:35.602Z` / `2026-12-28T11:42:35.664Z` |
| 调用耗时 | **62 ms** |
| 返回 Promise | `true` |
| 同步异常 | `null` |
| Promise resolve | **false** |
| Promise reject | **true** |
| 完整错误 | **`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`** |
| 返回图像对象 | 无（`resultMeta=null`） |
| MCP `engines.run_file` | `executionId=26`、`scriptExecutionId=26`、`status="finished"`、`waited=true`、`waitMs=30000`、`durationMs=1407`、`consoleCount=1`（仅启动 TRACE） |
| pending 标记 | 调用前写入；因 T2 正常结束并写 result，pending 已在最终清理时删除；宿主拉取显示设备无 pending 文件 |
| 设备 `out/` 实际文件 | 仅 `t1_module_api_preflight.result.json`、`t2_module_api_single_frame.result.json`；**无 PNG、无 pending**（`device_out_listing_after_run.txt`） |

错误原文（`t2_module_api_single_frame.result.json.screenshot.error` / `errors[0]`）：

```json
{
  "name": "Error",
  "message": "java.lang.SecurityException: Services don't have the capability of taking the screenshot."
}
```

### 6.3 图像 / PNG / 复读 / 释放结果

由于 Promise reject、无图像对象返回，以下全部 **NOT TESTED**（不是 PASS，也不是可用的图像数据）：

| 项 | 结果 | 说明 |
| --- | --- | --- |
| 图像有效性（宽高 > 0） | **NOT TESTED** | 无返回图像；`image.width/height` 为 `null` |
| PNG 保存（`writeImageSync`） | **NOT TESTED** | `png.saveAttempted=false`、`saved=false`；设备无 PNG |
| PNG 文件大小 / SHA-256 | **NOT TESTED** | 无 PNG 文件可计算 |
| PNG 复读（`image.readImageSync()`） | **NOT TESTED** | `reread.attempted=false`；无 PNG 可读 |
| 原图/复读图 `recycle()` | **NOT TESTED（运行时）** | T0 静态已确认 `Image.prototype.recycle()` 是公开方法；本次无图像对象，`release.original.called=false`、`release.reread.called=false` |

> 说明：本阶段没有把 `image.recycle()` 标记为 PASS，也没有猜测其他释放方法；由于 `takeScreenshot()` 没有成功返回 Image，不存在需要/能够调用 `recycle()` 的对象。

---

## 7. T3 — 资源观察（截图前后宿主只读快照）

`evidence/run1/t3_host_observation.json`；原始快照 `after_t1_*`（T2 调用前）与 `after_t2_*`（T2 返回后）：

| 项 | 截图前（after_t1） | 截图后（after_t2） | 变化 |
| --- | --- | --- | --- |
| VirtualDisplay 数量 | 11 | 11 | 0 |
| VirtualDisplay ID | `40,41,42,43,44,45,46,47,48,49,50` | 同左 | 无变化 |
| Bot.js `:script` PID | `14790` | `14790` | 无变化 |
| Bot.js 主进程 PID | `2496` | `2496` | 无变化 |
| AutoJs6 PID | `5759` | `5759` | 无变化 |
| MCP `engines.list` | `count=0` | `count=0` | 无残留引擎 |
| 无障碍全局开关 | `1` | `1` | 无变化 |
| Bot.js Enabled / Bound | `true` / `true` | `true` / `true` | 无变化 |
| AutoJs6 Enabled / Bound | `true` / `true` | `true` / `true` | 无变化 |
| Accessibility dumpsys 差异 | — | — | `before_t1` 与 `after_t2` 的 `dumpsys accessibility` 内容无差异（`Compare-Object` 为空） |

> 任务书明确要求：本阶段测试的是 Android Accessibility Screenshot 后端；**不得把已有的 11 个 MediaProjection VirtualDisplay 条目变化直接解释成 Accessibility Screenshot 创建或释放了 VirtualDisplay**。本轮观察结果是 11 个/ID 不变，仅记录事实；未做任何清理，也不作因果推断。

---

## 8. T4 — 自然退出与进程/执行实例对照（结果：**PASS**）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| T1 自然退出 | **PASS**：`status=finished`、`waitMs=15000`、`durationMs=1632`、宿主 `naturalExit=true`、`hang=false`、`engines` 0→0 | `mcp_t1_preflight.json`、`t1_host_summary.json` |
| T2 自然退出 | **PASS**：`status=finished`、`waitMs=30000`、MCP 原始 `durationMs=1407`、宿主 `naturalExit=true`、`hang=false`、`engines` 0→0 | `mcp_t2_single_frame.json`、`t2_host_summary.json`、`host_summary.json.t4` |
| 是否需要人工停止 | **否** | 宿主未调用 stop/stopAll/kill；两脚本自然结束 |
| 是否异常或挂起 | **无挂起**；T2 以 Promise reject 结束（脚本捕获异常、写入结果并自然退出） | `t2_module_api_single_frame.result.json` |
| PID 对照（T1） | `process.pid=14790` = 宿主 `:script` PID `14790` | `t1_host_summary.json.nodePidMatchesHostScriptProcess=true` |
| engine ID 对照（T1） | `myEngine.id=25` = executionId `25` | `t1_host_summary.json.engineIdMatchesExecutionId=true` |
| PID 对照（T2） | T2 `process.pid=14790` = 宿主 `:script` PID `14790`（同一进程，未重启） | `t2_result.runtime.processPid` 与 `after_t2_ps.txt` |
| engine ID 对照（T2） | `myEngineId=26` = executionId `26`（新执行实例，未复用 25 或历史 23/24） | `t2_host_summary.json` |
| 历史执行实例关系 | T1=`25`、T2=`26`，均为本轮新 executionId；历史 2B.2.3.3 为 23/24，未复用/未重启进程 | 原始 MCP/result 记录 |

> 说明：`host_summary.json.t2.mcpDurationMs` / `wallMs` 在本轮汇总脚本中为 `null`（汇总脚本字段引用遗漏），**原始 MCP 响应 `evidence/run1/mcp_t2_single_frame.json` 明确 `durationMs=1407`、`status=finished`**；未因此重跑 T2。

---

## 9. 关键错误分析与待架构师决定事项

### 9.1 本轮唯一错误

- **错误类型**：T2 唯一一次模块级 `accessibilityModule.takeScreenshot()` 返回的 Promise reject。
- **完整错误**：`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`
- **时间**：调用开始 `11:42:35.602Z`，reject `11:42:35.664Z`，耗时 62 ms。
- **调用次数**：1 次（无第二次调用）。

### 9.2 与系统快照一致的观察（仅记录，不作越界修复）

- 宿主 `dumpsys accessibility` 中 Bot.js Bound 服务的 `capabilities=41`（`before_t1_*`、`after_t1_*`、`after_t2_*` 均一致）。
- Android `AccessibilityServiceInfo.CAPABILITY_CAN_TAKE_SCREENSHOT` 为截图能力位（AOSP 常量值为 `1 << 7 = 128`；参见 Android 源码/文档：[AccessibilityServiceInfo.java](https://android.googlesource.com/platform/frameworks/base.git/+/master/core/java/android/accessibilityservice/AccessibilityServiceInfo.java)、[AccessibilityServiceCapabilities](https://learn.microsoft.com/en-us/dotnet/api/android.accessibilityservices.accessibilityservicecapabilities?view=net-android-36.0)）。
- 41 = 32 + 8 + 1，从位掩码上看**未包含 128（0x80）截图能力位**；这与 Android 返回的 “Services don't have the capability of taking the screenshot.” 一致。该说明是基于本轮系统快照与公开 Android API 文档的观察，**本阶段未修改 Bot.js APK、服务声明、无障碍设置或任何能力配置，也未进一步调查 APK 内部声明**；如需要，是否核查 Bot.js 无障碍服务 `canTakeScreenshot` 配置/能力来源由架构师决定。

### 9.3 本阶段不擅自采取的动作

- 未重试 `accessibilityModule.takeScreenshot()`（已用掉唯一一次调用机会）。
- 未尝试 `accessibilityInstance.takeScreenshot()`（不存在）。
- 未修改 Bot.js 无障碍服务设置（包括开关/能力配置/重启服务）。
- 未改用 MediaProjection / `requestScreenCapture()` / `ScreenCapturer` / ADB `screencap` / root 截图。
- 未修改正式 Provider / `main.node.js` / `platform/device.js` / APK / MCP 配置。
- 未进入连续截图、60 秒吞吐、Phase 2C。

---

## 10. 验收项总表

状态定义：PASS / FAIL / BLOCKED / NOT TESTED / UNKNOWN。

| 验收项 | 结果 | 说明 |
| --- | --- | --- |
| T0 版本确认 | **PASS** | 当前设备 Bot.js `1.0.4`、APK size `199,859,307`、SHA-256 `07e947...` 与上一阶段 T0 静态审计一致；`t0_reused_reference.json` 引用上一阶段证据 |
| T1 实例状态 | **PASS** | `enabled=true`、`service` 非 null（`typeof object`、present=true）；宿主 ADB 确认全局开关=1、Bot.js/AutoJs6 均 Enabled/Bound |
| T1 模块 API | **PASS** | `typeof accessibilityModule.takeScreenshot === "function"` |
| T1 图像 API | **PASS** | `typeof imageModule.writeImageSync === "function"`、`typeof imageModule.readImageSync === "function"` |
| T1 动态屏幕 | **PASS** | `720×1280`、portrait、densityDpi 320；宽高均 >0 |
| T1 自然退出 | **PASS** | executionId=25，MCP `finished`，`engines` 0→0，无人工停止、无挂起 |
| T2 唯一一次调用 | **FAIL** | 仅调用 1 次（`callCount=1`），返回 Promise 但 reject（62 ms）：`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`；无第二次调用 |
| 图像有效性（宽高 > 0） | **NOT TESTED** | 无图像对象返回（`image.valid=false`、width/height=null）；不存在可验证图像 |
| PNG 保存（文件存在且大小 > 0） | **NOT TESTED** | 未生成 PNG；设备 `out/` 无 PNG |
| PNG SHA-256 | **NOT TESTED** | 无 PNG 文件 |
| PNG 复读（`image.readImageSync()`） | **NOT TESTED** | 无 PNG 可复读；未执行 |
| Image 释放 | **NOT TESTED（运行时）** | T0 静态确认 `Image.prototype.recycle()` 为公开方法；本轮无图像对象，未调用 `recycle()` |
| 资源观察（前后快照完整） | **PASS（观察记录完整）** | before_t1/after_t1/after_t2 均完整采集；VirtualDisplay 11 个 ID `40..50` 不变、PID 不变、engines 0→0、无障碍状态不变；无清理；不推断因果 |
| 自然退出（T2） | **PASS** | MCP `finished`、`naturalExit=true`、`hang=false`、`engines` 0→0；无人工停止 |
| D1 单帧技术验证最低条件 | **未通过（T2 FAIL）** | T0 PASS、T1 PASS，但 T2 调用被 reject，图像/PNG/复读均 NOT TESTED，未达到最低通过条件 |

---

## 11. 限制、风险与未验证项

- **D1 单帧截图能力**：未验证成功；唯一一次 API 调用被 Android `SecurityException` 拒绝，未获得图像。不宣称 D1 可用，也不宣称 D1 “失败原因是最终根因已确认”；仅记录错误文本与 `capabilities=41` 的观察，根因需架构师后续核定。
- **图像 / PNG / 复读 / 释放**：图像有效性、PNG 保存、SHA-256、`image.readImageSync()`、运行时 `Image.recycle()` 全部 NOT TESTED；无 PNG，因此不存在 PNG 资源残留/哈希/复读问题。
- **未验证性能/长稳**：连续截图、60 秒吞吐、并发、长期资源管理、其他 OEM/VMOS/云手机兼容、30/60 FPS 均未测试；刷新率保持 15 FPS。
- **Phase 2B.2 资源管理**：继续 **BLOCKED**；本阶段未解决 MediaProjection/VirtualDisplay 生命周期问题；本阶段无任何资源清理操作。
- **Phase 2C**：未获批准，不进入。
- **正式代码**：`platform/screen-provider.js`、`main.node.js`、`platform/device.js` 均未修改；未接入 `main.node.js`。
- **脚本汇总字段瑕疵**：`host_summary.json` / `t2_host_summary.json` 中 T2 的 `mcpDurationMs` 为 null（脚本取值遗漏），原始 `mcp_t2_single_frame.json` 的 `durationMs=1407` 有效；未重跑 T2。`t2_host_summary.json.errors` 因单条错误经 PowerShell 序列化为对象而非数组，原始 `t2_module_api_single_frame.result.json.errors` 为单元素数组。
- **T1/T2 权限与环境限制**：本轮宿主 PowerShell 采集 Android 系统快照；T1/T2 内没有依赖应用 uid 的 `settings/dumpsys` 结果作为系统状态依据。宿主 ADB 与 MCP 均为只读/运行脚本操作，无设置写入。

---

## 12. 实际新增/修改文件清单

新增目录 `tests/screen_provider/accessibility_screenshot_audit/d1_single_frame_module_api/`：

- `.gitignore`
- `README.md`
- `t1_module_api_preflight.node.js`（T1 只读预检脚本）
- `t2_module_api_single_frame.node.js`（T2 唯一一次模块级截图脚本，已运行一次）
- `run_module_api_single_frame.ps1`（宿主编排/门禁/快照/证据拉取）
- `evidence/run1/`：
  - `t0_reused_reference.json`、`t0_version_confirm.json`
  - `version_dumpsys_package_filtered.txt`、`version_pm_path.txt`、`version_apk_stat.txt`、`version_apk_sha256.txt`
  - `adb_devices.txt`
  - `before_t1_*`（secure settings、dumpsys accessibility、dumpsys display virtual、ps、dumpsys activity relevant、mcp engines）
  - `after_t1_*`（同上六类）
  - `after_t2_*`（同上六类）
  - `push_t1.txt`、`mcp_t1_preflight.json`、`mcp_engines_after_t1.json`、`pull_t1_result.txt`
  - `t1_module_api_preflight.result.json`、`t1_host_summary.json`
  - `push_t2.txt`、`mcp_t2_single_frame.json`、`mcp_engines_after_t2.json`、`pull_t2_result.txt`、`pull_t2_pending.txt`、`pull_png_metadata_only.txt`、`t2_png_host_verification.json`
  - `t2_module_api_single_frame.result.json`、`t2_host_summary.json`
  - `t3_host_observation.json`、`host_summary.json`
  - `device_out_listing_after_run.txt`、`script_hashes.txt`

新增报告：

- `reports/phase-2b-2-3-4-d1-module-api-single-frame.md`（本文件）

更新：

- 根 `README.md`（阶段状态、里程碑表、目录树、运行/结果、能力表、版本与下一步）
- `tests/screen_provider/accessibility_screenshot_audit/README.md`（子阶段状态）

未加入仓库/未提交：本轮无 PNG；T2 运行输出仅设备 `out/` 两个 JSON（已拉回证据目录）；未修改历史 `d1_single_frame/` 报告、脚本或证据；未修改 APK/MCP/正式代码；未修改无障碍设置或服务。

---

## 13. 本轮明确结论（供独立审核）

- **T0 版本确认：PASS**（Bot.js 1.0.4，APK 大小与 SHA-256 与上一阶段静态审计一致；引用上一阶段 T0 证据，未重复解包/DEX 审计）。
- **T1：PASS**（`enabled=true`、`service` 非 null、模块级 `takeScreenshot` 为 function、`writeImageSync`/`readImageSync` 为 function、屏幕 720×1280；门禁放行 T2；executionId=25 自然退出）。
- **T2：FAIL** — **`accessibilityModule.takeScreenshot()` 实际执行 1 次，返回 Promise 在 62 ms 后 reject**：`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`；**无第二次调用、无重试**。
- **图像有效性 / PNG 保存 / PNG 复读 / SHA-256 / 运行时 `Image.recycle()`：全部 NOT TESTED**（无返回图像，无 PNG）。
- **资源观察：前后快照完整且无变化**（VirtualDisplay 11 个 ID `40..50`、PID、engines 0→0、无障碍状态均不变；不作因果推断）。
- **自然退出：T2 PASS**（executionId=26，MCP `finished`、无挂起、无人工停止、`engines.list` 0→0）。
- **D1 单帧技术验证：未通过（T2 FAIL）**。Phase 2B.2 资源管理继续 **BLOCKED**；Phase 2C 不进入；等待架构师独立审核并决定下一步（如是否核查 Bot.js 无障碍服务截图能力声明/替代方案），本阶段停止开发，不提前开展连续截图测试。