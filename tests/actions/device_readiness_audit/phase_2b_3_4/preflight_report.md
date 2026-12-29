# Phase 2B.3.4 — Actions 设备只读运行时预检报告

## 1. 阶段结论摘要

- **阶段目标**：按架构师任务书，在 Phase 2B.3.3 基线 `6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8` 上，只做 Actions 设备只读运行时预检与观察条件确认，不执行任何真实设备输入。
- **只读预检完成情况**：**已完成**。任务 A（无障碍双侧只读检查）、任务 B（Accessibility API 只读检查）、任务 C（屏幕与前台界面只读检查）全部只读检查项通过；任务 D（观察通道评估）与任务 E（专用测试界面方案）已形成提案文档。
- **检查结果**：A/B/C 共 16 项检查全部 `PASS`；本阶段没有 `BLOCKED` 项；`screen op=capture` 运行时可用性保持 `UNKNOWN`；`rootOrNull()` 节点遍历与 `layout_inspector` 保持 `DEVICE_NOT_TESTED`。
- **严格边界确认**：本阶段未调用任何输入 API、未调用 `click`/`longClick`/`press`/`swipe`/`performGesture`/`performGestures`/`performGlobalAction`、未调用 `enableService`/`clearCache`/`getServiceAsync`/`requiresService`、未调用 `takeScreenshot`/`currentPackage`/`currentActivity`/`root`/`rootOrNull`/`select`；未修改设置/无障碍/APK/生产代码；未接入 `main.node.js`；未进入 Phase 2C。
- **门禁提醒**：本报告完成只读预检，**不授予真实设备输入权限**。真实设备输入仍 **NOT APPROVED**；Phase 2B.2 仍 **BLOCKED**；D1 Accessibility Screenshot 暂停等待 Bot.js 官方回复；Phase 2C **NOT APPROVED**；模拟器刷新率保持 **15 FPS**。请架构师审核本阶段交付后另行裁定。

## 2. Git 基线校验

| 项目 | 结果 | 状态 |
|---|---|---|
| 仓库 | `D:\MiniGameBot` | — |
| 分支 | `main` | — |
| 起始 HEAD | `6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8` | `PASS` |
| 起始 HEAD 父提交 | `87b5af19e03b166f0f6dc70585373e267e3fcfb2` | `PASS` |
| 起始工作区 | 干净（`git status --porcelain` 为空） | `PASS` |
| 本阶段改动范围 | 仅新增 `tests/actions/device_readiness_audit/phase_2b_3_4/` 与 `reports/phase-2b-3-4-read-only-device-preflight.md`；未修改生产代码 | `PASS` |

## 3. 执行环境与只读采集方式

### 3.1 设备与运行时基线

| 项目 | 值 | 证据级别 |
|---|---|---|
| 设备连接 | ADB serial `127.0.0.1:7555`，`product:a52xq model:SM_A5260 device:a52xq` | `DEVICE_READ_ONLY_VERIFIED` |
| 系统 | Android 12，SDK 32，Samsung / SM-A5260 / a52xq | `DEVICE_READ_ONLY_VERIFIED` |
| 屏幕/密度/方向 | 720×1280，density 2（320 dpi），portrait，rotation 0，state ON | `DEVICE_READ_ONLY_VERIFIED` |
| 刷新率环境 | 活动/支持模式刷新率 15.000001 Hz；`primaryRefreshRateRange=[0 15]`；`appRequestRefreshRateRange=[0 15]`；系统 `min_refresh_rate`/`peak_refresh_rate`/`refresh_rate` 均为 `null` | `DEVICE_READ_ONLY_VERIFIED` |
| Bot.js | `org.botjs.app`，versionName `1.0.4`，versionCode `10004`，minSdk 24，targetSdk 33 | `DEVICE_READ_ONLY_VERIFIED` |
| Node 运行时 | `v16.14.0`，V8 `9.4.146.24-node.20`，Auto.js Pro 版本字符串 `Pro 9.3.11-0`，进程 cmdline `org.botjs.app:script` | `DEVICE_READ_ONLY_VERIFIED` |
| 当前前台（运行前后） | package `app.lawnchair`，Activity `app.lawnchair.LawnchairLauncher`（`app.lawnchair/.LawnchairLauncher`） | `DEVICE_READ_ONLY_VERIFIED` |

### 3.2 本阶段实际执行的只读操作

- 主机侧只读 ADB 查询：`adb devices -l`、`getprop`、`wm size`、`wm density`、`settings get secure accessibility_enabled`、`settings get secure enabled_accessibility_services`、`settings get system min_refresh_rate/peak_refresh_rate/refresh_rate`、`dumpsys accessibility`、`dumpsys package org.botjs.app`、`dumpsys display`、`dumpsys window`、`dumpsys activity activities`、`ps -A`。
- 只读 MCP 查询：`mcp_docs op=tool tool=screen`、MCP 工具 schema 只读获取（筛选 `screen`/`accessibility`/`layout_inspector`/`device`/`app`）、`engines op=list`（前后各一次）、`screen op=state`（仅读屏幕状态）、`engines op=run_file` 运行只读 Node 预检脚本一次。
- 设备端只读 Node 预检脚本：`evidence/device_readonly_preflight.node.js`，通过 ADB push 到设备测试目录后由 MCP `engines.run_file` 执行一次；脚本只读模块/属性/`windows` getter 并把结果写到脚本同目录 JSON，等待自然退出后由 ADB pull 回主机。
- 设备端写入仅限本阶段自建测试目录内的只读脚本副本与结果 JSON；未修改既有设备文件、应用或系统设置。
- MCP 运行结果：`status=finished`，`durationMs=5493`，主机测量约 `5.56s`，`engines` 列表前后均为 `0`，脚本自然退出（`naturalExit=true`，`hang=false`）；未调用 `engines.stop`/`stopAll` 或任何杀进程操作。
- 前后对比：无障碍系统设置前后完全一致；`dumpsys accessibility` 前后完全一致；前台焦点、前台包名、ResumedActivity 前后完全一致；未发生应用启动/切换、旋转、截图或设置修改。

### 3.3 未执行的禁止操作（确认）

- 未执行 Shell `input`、ADB `input`、MCP 点击/滑动/按键、accessibility 输入 API。
- 未调用 `click`/`longClick`/`press`/`swipe`/`performGesture`/`performGestures`/`performGlobalAction`/`back`/`home`。
- 未调用 `screen op=capture`、未调用 `accessibility.takeScreenshot`、未使用历史截图作为本阶段证据。
- 未调用 `enableService`/`clearCache`/`getServiceAsync`；未重启/终止 Bot.js 进程；未调用 `screen` 的任何截图路径。
- 未修改 Android 设置、无障碍设置、刷新率、分辨率、DPI 或 APK；未接入 `main.node.js`。

## 4. 任务 A — Accessibility Service 双侧只读检查

### 4.1 系统侧结果（ADB 只读）

| 检查项 | 实测值 | 结果 | 证据级别 |
|---|---|---|---|
| `settings get secure accessibility_enabled` | `1` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| `enabled_accessibility_services` | `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| Bot.js 服务 Enabled | `Enabled services` 含 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| Bot.js 服务 Bound | `Bound services` 含 `Service[label=Bot.js, ..., capabilities=41, ...]` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| AutoJs6 服务（背景事实） | `Bound services` 含 `Service[label=AutoJs6, ..., capabilities=169, ...]`；未修改其状态 | 记录 | `DEVICE_READ_ONLY_VERIFIED` |
| 绑定/崩溃服务 | `Binding services:{}`；`Crashed services:{}` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| Bot.js 版本 | `versionName=1.0.4`，`versionCode=10004`，`lastUpdateTime=2026-12-23 20:35:36` | 记录 | `DEVICE_READ_ONLY_VERIFIED` |
| 运行前后无障碍状态 | 设置与 `dumpsys accessibility` 前后逐行一致 | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |

### 4.2 Node 侧结果（设备端 Node v16.14.0 只读脚本）

| 检查项 | 实测值 | 结果 | 证据级别 |
|---|---|---|---|
| `require('accessibility')` 加载 | 成功，`module.loaded=true`，`loadError=null` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| `accessibility.accessibility` 导出 | 存在，`typeof=object`，构造名 `AccessibilityImpl` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| `accessibility.accessibility.enabled` | `true`（boolean） | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| `accessibility.accessibility.service` | 非 null/undefined，`typeof=object`，`present=true`，`[object Object]` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| 系统侧与 Node 侧一致性 | 系统侧 Enabled+Bound；Node 侧 `enabled=true` 且 service 非空 | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |

- 双侧记录分别留存于 `accessibility_status.json` 的 `systemSide` 与 `nodeSide`，未用一侧替代另一侧。
- 定义 `accessibilityInstance = require('accessibility').accessibility` 后直接读取 `.enabled` / `.service`，与任务书要求一致；未读取 namespace 顶层 `.enabled` 造成 undefined 的旧问题未出现。
- 脚本安全标志：`inputApisInvoked=false`、`enableServiceInvoked=false`、`clearCacheInvoked=false`、`getServiceAsyncInvoked=false`、`requiresServiceInvoked=false`、`takeScreenshotInvoked=false`、`currentPackageInvoked=false`、`currentActivityInvoked=false`、`rootOrNullInvoked=false`、`rootInvoked=false`、`selectInvoked=false`、`settingsModified=false`、`accessibilitySettingsModified=false`、`activityStarted=false`、`engineStopped=false`；仅 `windowsGetterReadOnlyInvoked=true`（只读窗口数量探测，见任务 D）。
- 脚本运行无错误：`errors=[]`，`errorOccurred=false`。

## 5. 任务 B — Accessibility API 只读检查

以下仅核验导出存在性与 `typeof`，**未调用任何目标函数**，未构造 `StrokeDescription`，未通过调用动作检查返回值。所有行为可用性均标为 `DEVICE_NOT_TESTED`。

| API / 导出 | 是否存在 | `typeof` | 本阶段调用情况 | 存在性证据级别 | 行为证据级别 |
|---|---|---|---|---|---|
| `click` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `longClick` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `press` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `swipe` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `performGesture` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `performGestures` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `performGlobalAction` | 是 | `function` | 未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |
| `StrokeDescription` | 是 | `function` | 未构造、未调用 | `DEVICE_READ_ONLY_VERIFIED` | `DEVICE_NOT_TESTED` |

- 实例原型只读描述符：`enabled`=getter、`service`=getter、`windows`=getter、`root`=function、`rootOrNull`=function、`enableService`=function、`clearCache`=function；`getServiceAsync` 不在实例原型描述符中（静态源码显示 `root()` 内部会调用 `accessibilityGlobals.getServiceAsync()`，本阶段未调用 `root()`）。
- 未调用 `accessibility.currentPackage()`（静态源码显示默认 `clearCache=true` 会调用 `clearCache()`，本阶段禁止）；未调用 `currentActivity()`（静态源码显示基于 `getLatestActivity()`，可能陈旧）；未调用 `takeScreenshot()`（D1 capability 门禁）。
- API 检查结果：8/8 导出存在且为 function；`api_availability.json` 总体 `PASS`（仅只读存在性）。

## 6. 任务 C — 屏幕与前台界面只读检查

| 检查项 | 实测值 | 结果 | 证据级别 |
|---|---|---|---|
| Node 侧 `device.displayMetrics` | widthPixels 720，heightPixels 1280，density 2，densityDpi 320，scaledDensity 2，orientation portrait | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| ADB `wm size` / `wm density` | `Physical size: 720x1280` / `Physical density: 320` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| MCP `screen op=state` | `screenOn=true`，720×1280，portrait，rotation 0，rotationDegrees 0，density 2，densityDpi 320 | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| `dumpsys display` 状态/方向 | `state ON`，rotation 0，内置屏幕 720×1280，density 320 | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| 刷新率环境 | `mActiveSfDisplayMode` refreshRate=15.000001；supportedModes id=1 fps=15.000001；`mDisplayModeSpecs` baseModeId=1，primaryRefreshRateRange=[0 15]，appRequestRefreshRateRange=[0 15]；系统刷新率设置均 null | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| 当前前台包名/Activity（运行前） | `mCurrentFocus=Window{8063f33 u0 app.lawnchair/app.lawnchair.LawnchairLauncher}`；`mFocusedApp=ActivityRecord{2de591b u0 app.lawnchair/.LawnchairLauncher t2}`；`topResumedActivity` 与 `ResumedActivity` 同为 `ActivityRecord{2de591b u0 app.lawnchair/.LawnchairLauncher t2}`；`mShowingDream=false mDreamingLockscreen=false` | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| 运行前后前台一致性 | `mCurrentFocus`、`mFocusedApp`、`topResumedActivity`、`ResumedActivity` 前后一致 | `PASS` | `DEVICE_READ_ONLY_VERIFIED` |
| 进程快照（只读，不作稳定性承诺） | 运行前 `org.autojs.autojs6` PID 1728；`org.botjs.app` PID 2167；`org.botjs.app:script` PID 2263；`org.botjs.app:remote` PID 2624；`org.botjs.app:inputmethod` PID 2655 | 记录 | `DEVICE_READ_ONLY_VERIFIED` |
| 屏幕/前台修改 | 未旋转、未切换应用、未打开快捷设置、未修改任何界面状态 | `PASS` | 只读约束确认 |

- 当前前台为 Lawnchair Launcher，不是 Bot.js 或专用测试界面；本阶段按任务书只记录事实，未启动/切换任何应用。
- MCP `screen` 只调用 `op=state`；**未调用** `op=capture`，未调用截图 API；`screen source=system` 截图路径运行时可用性保持 `UNKNOWN`。
- 未修改刷新率、分辨率或 DPI；15 FPS 环境记录与设备现状一致。

## 7. 任务 D — 观察通道可行性评估摘要

详细评估见 [`observation_channel_assessment.md`](./observation_channel_assessment.md)。核心结论：

| 通道 | 结论 | 证据级别 |
|---|---|---|
| MCP `screen op=state` | 可作辅助屏幕状态只读通道；不能观察控件计数/轨迹 | `DEVICE_READ_ONLY_VERIFIED` |
| MCP `screen op=capture`（`source=system`） | 不可作为已确认/已批准通道；文档说明经 `ScreenTools` 调用 `accessibility.screenshot`；Bot.js capabilities=41 与 D1 缺少截图能力一致；本阶段未调用 `capture`，运行时可用性 `UNKNOWN` | 文档依赖 `STATIC_VERIFIED`；运行时 `UNKNOWN` |
| Bot.js `accessibility.windows` getter 只读读取 | 运行时可读，返回窗口数量 5，与 `dumpsys accessibility` 5 个窗口条目一致 | `DEVICE_READ_ONLY_VERIFIED`（仅窗口数量） |
| Bot.js `accessibility.rootOrNull()` 只读 UI 树 | 静态确认存在且不调用 `getServiceAsync()`；本阶段仅确认 `typeof=function`，未调用；节点遍历能力 `DEVICE_NOT_TESTED` | `STATIC_VERIFIED` + `DEVICE_NOT_TESTED` |
| MCP `layout_inspector` | schema 显示为只读 UI 树候选，与无障碍树同源；本阶段未调用 | `STATIC_VERIFIED` / `DEVICE_NOT_TESTED` |
| ADB `dumpsys window/activity` 只读前台观察 | 已验证，可独立确认前台包名/Activity；适合作为护栏，不能观察内部计数 | `DEVICE_READ_ONLY_VERIFIED` |
| 专用原生测试界面自身 TextView/contentDescription | 推荐作为未来内容观察面；不依赖 MediaProjection；尚未创建/安装/打开 | 设计提案；`DEVICE_NOT_TESTED` |
| MediaProjection | 既有门禁 `BLOCKED`；本阶段不绕过、不使用 | 门禁状态 |

**推荐组合（供架构师审核）**：未来受控测试优先使用“原生测试界面标准 TextView/contentDescription + Bot.js `accessibility` 只读 UI 树读取”为主通道，ADB `dumpsys` 前台检查为独立护栏，MCP `screen op=state` 为环境状态检查；`screen op=capture` 在 D1/门禁另行批准前不使用；MediaProjection 维持 `BLOCKED`。

## 8. 任务 E — 专用测试界面方案摘要

详细提案见 [`test_ui_proposal.md`](./test_ui_proposal.md)。核心内容：

- 建议 package：`org.minigamebot.testui`；建议 Activity：`org.minigamebot.testui/.SafetyTestActivity`（**仅为提案，未创建/未安装/未打开，待架构师批准 whitelist**）。
- 竖屏原生 Android 布局，无账号/登录/支付/网络交易/删除/注销；无 `INTERNET` 权限；状态仅内存保存，重启清零，完全可逆。
- 界面区域：
  1. 顶部只读状态栏（`tvStatus`，不可点击）显示 `lastEvent`、总 stroke 数、最大 pointer 数；
  2. 点击目标（`btnClick`）+ 点击计数（`tvClickCount`）；
  3. 长按目标（`btnLongPress`）+ 长按计数（`tvLongCount`）；
  4. 按压时长区（`viewPressPad`）+ 按压统计（`tvPressStats`：按压次数、最近时长 ms、取消次数）；
  5. 大面积空白手势区（`viewGesturePad`）+ 手势统计（`tvGestureStats`：stroke 会话数、多指标记、最近滑动/手势摘要）。
- 所有计数/摘要同时输出为标准 `TextView` 文本与动态 `contentDescription`，便于未来获批的只读 UI 树观察；不依赖截图/MediaProjection。
- 各交互区之间设置 ≥12dp 无交互间隔，目标控件大尺寸、远离系统手势区，界面无“重置/删除/退出/设置”等额外可点击控件，底部预留安全空白。
- 预期变化：
  - 点击 → `CLICK_COUNT +1`，其他计数不变；
  - 长按 → `LONG_COUNT +1`，短点击被忽略或记录 `SHORT_TAP_IGNORED`，不误计点击/长按；
  - 按压 → `PRESS_COUNT +1`，`LAST_PRESS_MS` 显示 `DOWN→UP` 时长，取消单独计入 `CANCEL_COUNT`；
  - 滑动/单次手势 → `STROKES` 增加，记录起终点/时长/采样点数/最大 pointer；
  - 多 stroke / 多指手势 → 按实际接收的 stroke 会话与 `maxPointers`/`MULTIPTR` 记录；具体事件语义与容差需在批准测试前冻结。
- 不覆盖 `globalAction` 未知枚举测试；`back`/`home` 若未来要测需另行任务书与 whitelist 批准；R16 边界输入维持 `UNKNOWN`，本阶段不做边界测试。

## 9. 交付文件与证据清单

### 9.1 规定交付文件

- `tests/actions/device_readiness_audit/phase_2b_3_4/README.md`
- `tests/actions/device_readiness_audit/phase_2b_3_4/preflight_report.md`（本文件）
- `tests/actions/device_readiness_audit/phase_2b_3_4/accessibility_status.json`
- `tests/actions/device_readiness_audit/phase_2b_3_4/api_availability.json`
- `tests/actions/device_readiness_audit/phase_2b_3_4/screen_foreground_status.json`
- `tests/actions/device_readiness_audit/phase_2b_3_4/observation_channel_assessment.md`
- `tests/actions/device_readiness_audit/phase_2b_3_4/test_ui_proposal.md`
- `tests/actions/device_readiness_audit/phase_2b_3_4/evidence/`
- `reports/phase-2b-3-4-read-only-device-preflight.md`

### 9.2 原始证据（`evidence/run1/`）

- 设备脚本与运行：`device_readiness_audit/phase_2b_3_4/evidence/device_readonly_preflight.node.js`、`evidence/run_read_only_preflight.ps1`、`evidence/run1/push_device_script.txt`、`pull_device_result.txt`
- Node 只读原始结果：`evidence/run1/device_preflight_raw.result.json`
- MCP 运行证据：`evidence/run1/mcp_run_device_preflight.json`、`mcp_engines_before.json`、`mcp_engines_after.json`、`mcp_screen_state.json`、`mcp_docs_screen.json`、`mcp_observation_tool_schemas.json`
- 系统只读证据：`adb_devices.txt`、`device_properties.txt`、`wm_size.txt`、`wm_density.txt`、`system_refresh_settings.txt`、`secure_accessibility_settings_before.txt`、`secure_accessibility_settings_after.txt`、`dumpsys_accessibility_before.txt`、`dumpsys_accessibility_after.txt`、`dumpsys_display_relevant.txt`、`dumpsys_package_botjs_relevant.txt`、`dumpsys_window_focus_before.txt`、`dumpsys_window_focus_after.txt`、`dumpsys_activity_resumed_before.txt`、`dumpsys_activity_resumed_after.txt`、`ps_before.txt`、`ps_after.txt`
- 主机汇总：`evidence/run1/host_summary.json`
- JSON 交付物生成脚本（仅读原始证据并写三个 JSON）：`evidence/build_stage_artifacts.js`
- 证据说明：`evidence/README.md`

> 未将 `mcp.ps1`、访问令牌、任何凭据或本机敏感路径配置复制入仓库；证据文件不含 token。

## 10. 未解决问题、限制与下一步建议

| 编号 | 项目 | 当前状态 | 说明 / 下一步 |
|---|---|---|---|
| 1 | `screen op=capture`（`source=system`）运行时观察能力 | `UNKNOWN` | 文档依赖 `accessibility.screenshot`，D1 暂停、2B.2 BLOCKED；本阶段未调用 capture；如未来需要截图通道，需独立门禁批准并解决 D1/2B.2 问题 |
| 2 | `rootOrNull()` 节点文本遍历 | `DEVICE_NOT_TESTED` | 静态确认存在且不调用 `getServiceAsync()`；本阶段只验证 `typeof=function` 与 `windows` 数量；未来获批后先做只读节点遍历预检，再用于测试界面计数读取 |
| 3 | MCP `layout_inspector` 运行时只读行为 | `DEVICE_NOT_TESTED` | schema 只读候选；本阶段未调用；未来如使用需批准并确认不会触发交互/等待动作 |
| 4 | 专用测试界面 | 仅提案；`DEVICE_NOT_TESTED` | 未创建/未安装/未打开；package/activity、whitelist、观察步骤均待架构师批准 |
| 5 | 当前前台为 Lawnchair Launcher | 事实记录 | 本阶段禁止切换应用；未来受控输入测试前需在获批流程中启动/确认专用测试界面 |
| 6 | 真实设备输入 | **NOT APPROVED** | 即使本阶段审核通过也不自动获得输入权限；等待架构师对下一阶段任务书与 whitelist 的裁定 |
| 7 | Phase 2B.2 / D1 / Phase 2C | `BLOCKED` / 暂停 / `NOT APPROVED` | 维持既有门禁；刷新率保持 15 FPS |

## 11. 阶段门禁状态（提交架构师审核时）

| 项目 | 状态 |
|---|---|
| Phase 2B.3.1 输入 API 静态审计 | PASS（既有裁定） |
| Phase 2B.3.2 / 2B.3.2.1 / 2B.3.2.2 Actions 初版、生命周期与字段补正 | PASS（既有裁定） |
| Phase 2B.3.3 设备测试前静态准备与安全门禁审计 | PASS（既有裁定） |
| Phase 2B.3.4 Actions 设备只读运行时预检与观察条件确认 | **只读预检完成，A/B/C 检查全通过；待架构师审核裁定** |
| 真实设备输入实测 | **NOT APPROVED** |
| Phase 2B.2 资源管理 | **BLOCKED** |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 |
| Phase 2C | **NOT APPROVED** |
| 模拟器刷新率 | 保持 **15 FPS** |