# Phase 2B.3.4 — Actions 设备只读运行时预检与观察条件确认报告

- 阶段：Phase 2B.3.4（Actions 设备只读运行时预检与观察条件确认）
- 基线提交（本阶段唯一提交的父提交）：`6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8`
- 基线父提交：`87b5af19e03b166f0f6dc70585373e267e3fcfb2`
- 本阶段分支：`main`；起始工作区：干净（`git status --porcelain` 为空）
- 本阶段提交：仅一个独立审计提交（包含本报告与 `tests/actions/device_readiness_audit/phase_2b_3_4/` 全部交付物；由提交后的 `git rev-parse HEAD` 记录到交付摘要；SHA 不能在提交前自包含于本文件）
- 本阶段范围：严格只读的设备运行时预检（系统侧/Node 侧无障碍、API 存在性、屏幕与前台状态、观察通道评估、专用测试界面方案设计）；**不执行任何真实设备输入、不修改生产代码、不接入 `main.node.js`、不进入 Phase 2C**。
- 总体状态：**只读预检执行完成，任务 A/B/C 共 16 项检查全部 PASS（`DEVICE_READ_ONLY_VERIFIED`），任务 D/E 已形成提案；等待架构师审核裁定。真实设备输入 NOT TESTED / NOT APPROVED。**

## 1. 阶段状态表（提交架构师审核）

| 项目 | 状态 | 依据/说明 |
| --- | --- | --- |
| Phase 2B.3.1 输入 API 静态审计 | PASS（维持） | 既有裁定，未修改 |
| Phase 2B.3.2 Actions 初版 | PASS（维持） | 既有裁定，未修改 |
| Phase 2B.3.2.1 生命周期与诊断补正 | PASS（维持） | 既有裁定，未修改 |
| Phase 2B.3.2.2 顶层字段补正 | PASS（维持） | 既有裁定，未修改 |
| Phase 2B.3.3 设备测试前静态准备与安全门禁审计 | PASS（维持） | 既有裁定，基线提交 `6e49bfa...` |
| Phase 2B.3.4 Actions 设备只读运行时预检与观察条件确认 | **只读预检完成；A/B/C 检查全通过，待架构师审核裁定** | 双侧无障碍一致；8 个 API 导出存在且未调用；屏幕/前台/15 FPS 环境只读核实；观察通道与测试界面提案已交付 |
| 真实设备输入实测 | **NOT TESTED** | 本阶段严格只读；未调用任何输入 API 或等价输入 |
| 真实设备输入授权 | **NOT APPROVED** | 本阶段通过也不自动获得；须架构师另行裁定 |
| Phase 2B.2 资源管理 | **BLOCKED** | 门禁维持不变 |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 | 门禁维持不变；未调用截图 |
| Phase 2C | **NOT APPROVED** | 未进入 |
| `main.node.js` 接入 Actions | 未批准 / 未接入 | 生产代码未修改 |
| 模拟器刷新率 | 保持 15 FPS | 只读确认 15.000001 Hz；未修改配置 |

## 2. 基线、变更范围与安全边界

### 2.1 Git 基线核对（阶段开始时与提交前复核）

| 检查 | 结果 |
| --- | --- |
| 当前分支 | `main` |
| 起始 HEAD | `6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8`（与任务书指定基线一致） |
| HEAD^ | `87b5af19e03b166f0f6dc70585373e267e3fcfb2` |
| 起始工作区 | `git status --porcelain` 为空（干净） |
| 阶段结束变更范围 | 仅新增 `tests/actions/device_readiness_audit/phase_2b_3_4/` 与本报告；生产代码零改动 |

### 2.2 本阶段新增交付物

1. `tests/actions/device_readiness_audit/phase_2b_3_4/README.md`
2. `tests/actions/device_readiness_audit/phase_2b_3_4/preflight_report.md`
3. `tests/actions/device_readiness_audit/phase_2b_3_4/accessibility_status.json`
4. `tests/actions/device_readiness_audit/phase_2b_3_4/api_availability.json`
5. `tests/actions/device_readiness_audit/phase_2b_3_4/screen_foreground_status.json`
6. `tests/actions/device_readiness_audit/phase_2b_3_4/observation_channel_assessment.md`
7. `tests/actions/device_readiness_audit/phase_2b_3_4/test_ui_proposal.md`
8. `tests/actions/device_readiness_audit/phase_2b_3_4/evidence/`（只读脚本、单次运行原始证据、JSON 生成脚本与说明）
9. `reports/phase-2b-3-4-read-only-device-preflight.md`（本报告）

### 2.3 实际执行的只读操作

- **ADB 只读查询**：`adb devices -l`、`getprop`（Android 版本/SDK/品牌/型号/产品名）、`wm size`、`wm density`、`settings get secure accessibility_enabled`、`settings get secure enabled_accessibility_services`、`settings get system min_refresh_rate/peak_refresh_rate/refresh_rate`、`dumpsys accessibility`（前后各一次）、`dumpsys package org.botjs.app`、`dumpsys display`、`dumpsys window`（前后各一次）、`dumpsys activity activities`（前后各一次）、`ps -A`（前后各一次）。
- **MCP 只读调用**：`mcp_docs op=tool tool=screen`、筛选只读工具 schema（`screen`/`accessibility`/`layout_inspector`/`device`/`app`）、`engines op=list`（前后各一次）、`screen op=state`（仅状态）、`engines op=run_file` 单次执行本阶段只读 Node 预检脚本。
- **设备端只读 Node 脚本**：`device_readonly_preflight.node.js` 通过 ADB push 到设备测试目录，经 MCP `engines.run_file` 执行一次；脚本仅读取模块/属性/`windows` getter 并写结果 JSON 到同目录后自然退出；结果通过 ADB pull 回主机。
- **运行结果**：`status=finished`，`durationMs=5493`，主机测得约 `5.56s`；`engines` 列表前后均为 `0`；`naturalExit=true`、`hang=false`；结果 JSON 已拉回；`errors=[]`、`errorOccurred=false`。
- **前后一致性**：`accessibility_enabled` 与 `enabled_accessibility_services` 前后一致；`dumpsys accessibility` 前后逐行一致；前台焦点、`mFocusedApp`、`topResumedActivity`、`ResumedActivity` 前后完全一致；未发生应用启动/切换、旋转、截图或任何设置修改。

### 2.4 严格禁止项遵守情况

- 未调用 `click`、`longClick`、`press`、`swipe`、`performGesture`、`performGestures`、`performGlobalAction`、`back`、`home`。
- 未调用 Shell `input`、ADB `input`、MCP 点击/滑动/按键或 accessibility 输入 API。
- 未调用 `enableService()`、`clearCache()`、`getServiceAsync()`；未重启/终止 Bot.js 进程；未调用 `engines.stop`/`stopAll`。
- 未调用 `screen op=capture`、`accessibility.takeScreenshot()`、`currentPackage()`、`currentActivity()`、`root()`、`rootOrNull()`、`select()`。
- 未修改 Android/无障碍/刷新率/分辨率/DPI 设置；未修改 APK；未修改生产代码；未接入 `main.node.js`；未进入 Phase 2C；未使用历史截图作为本轮证据。

## 3. 任务 A — Accessibility Service 双侧只读检查

### 3.1 系统侧（ADB 只读）— `DEVICE_READ_ONLY_VERIFIED`

| 检查项 | 实测结果 | 判定 |
| --- | --- | --- |
| ADB 设备 | serial `127.0.0.1:7555`，`product:a52xq model:SM_A5260 device:a52xq` | PASS |
| 系统版本 | Android 12，SDK 32，Samsung / SM-A5260 / a52xq | PASS |
| Bot.js 包版本 | `versionName=1.0.4`，`versionCode=10004`，minSdk 24，targetSdk 33 | PASS（记录） |
| `accessibility_enabled` | `1` | PASS |
| 已启用无障碍服务 | `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` 与 `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher` | PASS |
| Bot.js 服务 Enabled | `Enabled services` 含 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` | PASS |
| Bot.js 服务 Bound | `Bound services` 含 `Service[label=Bot.js, ..., capabilities=41, ...]` | PASS |
| AutoJs6 服务 | `Bound services` 含 `Service[label=AutoJs6, ..., capabilities=169, ...]`（仅记录，未修改） | PASS（记录） |
| Binding / Crashed services | `Binding services:{}`；`Crashed services:{}` | PASS |
| 前后一致性 | 无障碍设置与 `dumpsys accessibility` 前后逐行一致 | PASS |

> `capabilities=41` 与既有 D1 静态结论“Bot.js 1.0.4 缺少截图 capability”一致；本阶段未调用截图 API。

### 3.2 Node 侧（设备端 Node v16.14.0 只读脚本）— `DEVICE_READ_ONLY_VERIFIED`

| 检查项 | 实测结果 | 判定 |
| --- | --- | --- |
| 运行时 | Node `v16.14.0`；V8 `9.4.146.24-node.20`；Auto.js Pro 版本字符串 `Pro 9.3.11-0`；cmdline `org.botjs.app:script`；`app.packageName=org.botjs.app` | PASS（记录） |
| `require('accessibility')` | 加载成功，`module.loaded=true`，`loadError=null` | PASS |
| `accessibility.accessibility` | 存在，`typeof=object`，构造名 `AccessibilityImpl` | PASS |
| `.enabled` | `true`（boolean） | PASS |
| `.service` | 非 null/undefined；`typeof=object`；`present=true`；`[object Object]` | PASS |
| 双侧一致性 | 系统侧 Enabled+Bound；Node 侧 `enabled=true` 且 service 非空 | PASS |
| 只读安全标志 | 输入/服务控制/截图/clearCache/getServiceAsync 等禁止调用标志均为 `false`；仅 `windowsGetterReadOnlyInvoked=true` | PASS |

### 3.3 任务 A 结论

系统侧与 Node 侧分别记录、相互独立，结论一致：Bot.js 无障碍服务处于启用且已绑定状态，Node 运行时 `accessibility.accessibility.enabled=true`、`.service` 非空。无 `BLOCKED` 项。

## 4. 任务 B — Accessibility API 只读检查

仅通过 `require('accessibility')` 读取导出属性和 `typeof`，**未调用任何动作函数**，未构造 `StrokeDescription`，未通过调用动作检查返回值；所有行为可用性均为 `DEVICE_NOT_TESTED`。存在性均为 `DEVICE_READ_ONLY_VERIFIED`。

| API / 导出 | 存在 | `typeof` | 本阶段调用 | 行为状态 |
| --- | --- | --- | --- | --- |
| `click` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `longClick` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `press` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `swipe` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `performGesture` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `performGestures` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `performGlobalAction` | 是 | `function` | 未调用 | `DEVICE_NOT_TESTED` |
| `StrokeDescription` | 是 | `function` | 未构造、未调用 | `DEVICE_NOT_TESTED` |

- 实例原型只读描述符：`enabled`=getter、`service`=getter、`windows`=getter、`root`=function、`rootOrNull`=function、`enableService`=function、`clearCache`=function；`getServiceAsync` 不在实例原型描述符中（静态源码显示 `root()` 内部会调用 `accessibilityGlobals.getServiceAsync()`，未调用 `root()`）。
- 未调用 `currentPackage()`（源码显示默认 `clearCache=true` 会调用 `clearCache()`，本阶段禁止）、`currentActivity()`（源码基于 `getLatestActivity()`，可能陈旧）、`takeScreenshot()`（D1 暂停）。
- 任务 B 结论：8/8 目标导出存在且为 `function`；仅为只读存在性核验，不代表真实设备动作可用或正确。

## 5. 任务 C — 屏幕与前台界面只读检查

全部为 `DEVICE_READ_ONLY_VERIFIED`：

| 项目 | 实测值 | 判定 |
| --- | --- | --- |
| Node `device.displayMetrics` | 720×1280，density 2，densityDpi 320，scaledDensity 2，orientation `portrait` | PASS |
| ADB `wm size` / `wm density` | `Physical size: 720x1280` / `Physical density: 320` | PASS |
| MCP `screen op=state` | `screenOn=true`，720×1280，portrait，rotation 0，rotationDegrees 0，density 2，densityDpi 320 | PASS |
| `dumpsys display` | `state ON`，rotation 0，内置屏幕 720×1280，density 320 | PASS |
| 刷新率环境 | `mActiveSfDisplayMode` refreshRate=15.000001；supportedModes id=1 fps=15.000001；`mDisplayModeSpecs` baseModeId=1，primaryRefreshRateRange=[0 15]，appRequestRefreshRateRange=[0 15]；系统刷新率设置均 `null` | PASS |
| 当前前台（运行前后） | `mCurrentFocus=Window{8063f33 u0 app.lawnchair/app.lawnchair.LawnchairLauncher}`；`mFocusedApp=ActivityRecord{2de591b u0 app.lawnchair/.LawnchairLauncher t2}`；`topResumedActivity`/`ResumedActivity` 均为 `ActivityRecord{2de591b u0 app.lawnchair/.LawnchairLauncher t2}`；`mShowingDream=false mDreamingLockscreen=false` | PASS |
| 前后一致性 | 前台焦点/包名/ResumedActivity 前后一致 | PASS |
| 进程快照（只读） | `org.autojs.autojs6` PID 1728；`org.botjs.app` PID 2167；`:script` PID 2263；`:remote` PID 2624；`:inputmethod` PID 2655（快照仅记录） | PASS（记录） |

- 当前前台为 Lawnchair Launcher，不是 Bot.js 或专用测试界面；未启动/切换应用，仅记录事实。
- 15 FPS 环境记录核实且未做任何修改；未旋转屏幕、未打开快捷设置、未修改亮度/密度/分辨率。

## 6. 任务 D — 观察通道评估结论

详见 `tests/actions/device_readiness_audit/phase_2b_3_4/observation_channel_assessment.md`。摘要：

| 通道 | 结论 | 证据级别 |
| --- | --- | --- |
| MCP `screen op=state` | 可作辅助屏幕状态只读通道；不观察控件计数/轨迹 | `DEVICE_READ_ONLY_VERIFIED` |
| MCP `screen op=capture`（`source=system`） | 不作为已确认/已批准通道；文档说明经 `ScreenTools` 调用 `accessibility.screenshot`；Bot.js capabilities=41 与 D1 缺少截图 capability 一致；本阶段未调用 capture，运行时可用性 `UNKNOWN` | 文档依赖 `STATIC_VERIFIED`；运行时 `UNKNOWN` |
| Bot.js `accessibility.windows` getter | 运行时可读，返回 5 个窗口；与 `dumpsys accessibility` 5 个窗口条目一致 | `DEVICE_READ_ONLY_VERIFIED`（仅数量） |
| Bot.js `accessibility.rootOrNull()` | 静态确认存在且不调用 `getServiceAsync()`；本阶段仅 `typeof=function`，未调用；节点遍历 `DEVICE_NOT_TESTED` | `STATIC_VERIFIED` / `DEVICE_NOT_TESTED` |
| MCP `layout_inspector` | schema 为只读 UI 树候选；未调用 | `STATIC_VERIFIED` / `DEVICE_NOT_TESTED` |
| ADB `dumpsys window/activity` | 已验证的独立前台组件观察/护栏通道 | `DEVICE_READ_ONLY_VERIFIED` |
| 专用原生测试界面自身 TextView/contentDescription | 推荐作为未来内容观察面；不依赖 MediaProjection；尚未创建/安装/打开 | 设计提案 / `DEVICE_NOT_TESTED` |
| MediaProjection | 既有门禁 `BLOCKED`；不绕过 | 门禁状态 |

**推荐观察组合（供架构师审核）**：原生测试界面标准 TextView 文本 + contentDescription，经 Bot.js `accessibility` 只读 UI 树读取为主通道；ADB `dumpsys` 前台检查为独立护栏；MCP `screen op=state` 为环境状态检查；`screen op=capture` 在 D1/门禁另行批准前不使用；MediaProjection 保持 `BLOCKED`。`rootOrNull()` 实际节点遍历需在下一步获批只读预检中确认，再用于测试界面观测。

## 7. 任务 E — 专用测试界面方案摘要

详见 `tests/actions/device_readiness_audit/phase_2b_3_4/test_ui_proposal.md`。摘要：

- 建议 package `org.minigamebot.testui`、Activity `org.minigamebot.testui/.SafetyTestActivity`；**仅提案，未创建/未安装/未打开**；whitelist 由架构师批准。
- 无账号、无登录、无支付、无网络交易、无删除/注销；无 `INTERNET` 权限；状态全内存保存，重启清零，完全可逆。
- 竖屏原生布局：顶部只读状态栏、点击目标与计数、长按目标与计数、按压时长区与统计、大面积空白手势区与统计；交互区间隔 ≥12dp、底部安全空白、无额外可点击控件/重置按钮。
- 计数与摘要同时输出标准 `TextView` 文本与动态 `contentDescription`，便于只读 UI 树观察；不依赖截图/MediaProjection。
- 预期变化：点击计数 +1；长按计数 +1 且短点击不误计；按压计数 +1 并显示 `DOWN→UP` 时长；滑动/单 stroke 计数与摘要更新；多 stroke/多指手势按实际接收的 stroke 会话与最大 pointer 数记录。
- 本提案不覆盖未知 `globalAction` 枚举测试；`back`/`home` 如未来测试需另行批准；R16 边界输入保持 `UNKNOWN`。

## 8. 证据索引

- 阶段详细报告：`tests/actions/device_readiness_audit/phase_2b_3_4/preflight_report.md`
- 三个 JSON：`accessibility_status.json`、`api_availability.json`、`screen_foreground_status.json`
- 观察通道评估：`observation_channel_assessment.md`
- 测试界面提案：`test_ui_proposal.md`
- 证据目录：`tests/actions/device_readiness_audit/phase_2b_3_4/evidence/`（说明见其 `README.md`）
  - 设备端只读脚本：`evidence/device_readonly_preflight.node.js`
  - 主机采集脚本：`evidence/run_read_only_preflight.ps1`
  - 原始结果：`evidence/run1/device_preflight_raw.result.json`
  - MCP 证据：`mcp_run_device_preflight.json`、`mcp_engines_before.json`、`mcp_engines_after.json`、`mcp_screen_state.json`、`mcp_docs_screen.json`、`mcp_observation_tool_schemas.json`
  - 系统证据：`adb_devices.txt`、`device_properties.txt`、`wm_size.txt`、`wm_density.txt`、`system_refresh_settings.txt`、`secure_accessibility_settings_before/after.txt`、`dumpsys_accessibility_before/after.txt`、`dumpsys_display_relevant.txt`、`dumpsys_package_botjs_relevant.txt`、`dumpsys_window_focus_before/after.txt`、`dumpsys_activity_resumed_before/after.txt`、`ps_before/after.txt`
  - 汇总与生成：`evidence/run1/host_summary.json`、`evidence/build_stage_artifacts.js`
- 本阶段未包含 `mcp.ps1`、访问令牌或任何凭据。

## 9. 未解决问题与限制

1. **`screen op=capture`（`source=system`）**：运行时可用性 `UNKNOWN`。文档说明其经 `ScreenTools` 调用 `accessibility.screenshot`；D1 因 Bot.js 1.0.4 缺少截图 capability 暂停，系统 `capabilities=41` 与之吻合；本阶段未调用 capture。若未来恢复截图观察，需架构师另行批准并解决 D1 / Phase 2B.2 既有门禁。
2. **`rootOrNull()` 节点树读取**：`DEVICE_NOT_TESTED`。静态确认存在且不调用 `getServiceAsync()`；本阶段只验证 `typeof=function` 与 `windows` 数量。未来需在获批的只读预检中确认能读取测试界面的 TextView/contentDescription。
3. **MCP `layout_inspector`**：`DEVICE_NOT_TESTED`；schema 为只读候选，未调用；如未来使用需确认只读、无交互副作用。
4. **专用测试界面**：仅提案；未创建/未安装/未打开；package/activity whitelist、观察步骤、测试坐标与参数均待架构师批准。
5. **当前前台为 Lawnchair Launcher**：本阶段禁止切换应用，仅记录事实；未来受控输入测试前需按获批流程进入专用测试界面。
6. **真实设备输入**：**NOT APPROVED**；本阶段只读预检通过不会自动获得权限。

## 10. 下一步（等待架构师裁定）

- 请架构师审核本阶段提交、源码/脚本、原始证据、三个 JSON、报告与观察通道/测试界面提案。
- 如审核通过，由架构师决定是否批准下一阶段任务书：例如先做一次获批的只读节点读取预检（仅验证 `rootOrNull()` 对专用测试界面的 TextView 读取），或按批准范围创建/安装专用测试界面；任何真实设备输入动作仍需单独门禁批准，且不进入 Phase 2C。
- 本阶段不自行进入下一阶段，不执行任何设备输入；等待架构师进一步指令。