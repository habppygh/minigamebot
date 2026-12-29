# Phase 2B.3.4 — 观察通道可行性评估

## 1. 评估边界

- 阶段：Phase 2B.3.4（Actions 设备只读运行时预检与观察条件确认）。
- 本文件只评估**只读观察通道**的可行性、依赖、限制与可靠性，不执行任何输入动作，不调用任何点击/长按/按压/滑动/手势/全局动作 API。
- 当前门禁：真实设备输入 **NOT APPROVED**；D1 Accessibility Screenshot 暂停（等待 Bot.js 官方回复）；Phase 2B.2 MediaProjection 资源管理 **BLOCKED**；Phase 2C **NOT APPROVED**；刷新率保持 **15 FPS**。
- 本阶段没有调用 `screen op=capture`，没有调用 `layout_inspector`，没有调用 `accessibility.currentPackage/currentActivity/root/rootOrNull/takeScreenshot`；没有用历史截图冒充本轮证据。

## 2. 证据与状态标记

| 标记 | 本文件中的含义 |
|---|---|
| `DEVICE_READ_ONLY_VERIFIED` | 本阶段在 MuMu / Bot.js 1.0.4 / Node v16.14.0 真机环境通过只读方式实际采集并核验 |
| `STATIC_VERIFIED` | 通过 Bot.js 1.0.4 已提取源码、MCP schema、MCP 工具文档或系统只读 dump 的静态内容核验 |
| `DEVICE_NOT_TESTED` | 结构或接口存在，但本阶段因门禁或只读范围未在设备上调用/验证 |
| `UNKNOWN` | 当前证据不足以判断运行时可用性或可靠性 |
| `BLOCKED` | 被既有门禁阻止，本阶段不得绕过 |

## 3. 候选观察通道逐项评估

### 3.1 MCP `screen` `op=state`（屏幕状态只读）

- **结论**：可作为**辅助只读环境状态通道**，不能单独证明点击/滑动/手势是否真正执行。
- **证据级别**：`DEVICE_READ_ONLY_VERIFIED`（仅 `op=state`）。
- **本阶段实测**：`screen` 工具 `op=state` 返回 `isError=false`，`screenOn=true`、`width=720`、`height=1280`、`orientation=portrait`、`rotation=0`、`rotationDegrees=0`、`density=2`、`densityDpi=320`。
- **依赖与限制**：MCP 文档说明 `op=state` 读取 `device.isScreenOn` 与 `device.info`，不依赖截图 capability；但不返回界面控件、计数或轨迹，无法确认动作是否被应用接收。
- **建议用途**：未来设备测试前/后确认屏幕亮灭、方向与尺寸未变化；作为安全前置检查，不作为动作效果的主证据。
- **证据文件**：`evidence/run1/mcp_screen_state.json`、`evidence/run1/mcp_docs_screen.json`。

### 3.2 MCP `screen` `op=capture`（`source=system` 等截图通道）

- **结论**：本阶段**不可作为已批准或已验证的观察通道**；运行时可用性 `UNKNOWN`，不得绕过 D1 或 Phase 2B.2。
- **证据级别**：文档依赖 `STATIC_VERIFIED`；运行时 `UNKNOWN`（未调用 `op=capture`）。
- **静态事实**：
  - MCP `screen` 工具文档明确：`op=capture` 的截图流程由 `ScreenTools` 执行，先读 `device.info` 取屏幕尺寸，再调用 `accessibility.screenshot` 获取 base64 图片；`source` 默认 `system`，枚举含 `auto/system/accessibility/root/adb`。
  - Bot.js 1.0.4 源码存在 `takeScreenshot(displayId = 0)` 导出，但其内部经 `accessibilityInternal.requiresService()` 后调用 `accessibilityGlobals.takeScreenshot(...)`；D1 阶段因 Bot.js 1.0.4 缺少截图 capability 暂停。
  - 本阶段系统 `dumpsys accessibility` 中 Bot.js Bound service 的 `capabilities=41`，与 D1 静态结论一致；未调用截图 API。
- **风险判断**：
  - 文档上的 `source=system` 捕获路径仍依赖 `accessibility.screenshot`；因此不能确认它独立于 D1 所遇的截图 capability 问题。
  - Phase 2B.2 MediaProjection 资源管理仍 `BLOCKED`；本阶段不得借截图通道绕开资源管理或 D1 审核。
- **本阶段动作**：未调用 `screen op=capture`，未调用 `accessibility.takeScreenshot`，未使用历史截图作为本轮证据。
- **建议**：保持暂停；如果未来架构师要恢复截图观察通道，应作为独立门禁重新批准，并先解决 D1 / MediaProjection 的既有问题。
- **证据文件**：`evidence/run1/mcp_docs_screen.json`、`evidence/run1/mcp_observation_tool_schemas.json`、`evidence/run1/dumpsys_accessibility_before.txt`。

### 3.3 Bot.js 公开 `accessibility` API 的只读 UI 层级/窗口信息通道

- **结论**：**存在可用的只读窗口列表与 UI 层级通道，推荐作为未来专用测试界面的主只读观察通道（不依赖 MediaProjection）**；但其节点内容遍历能力本阶段只完成部分只读预检，完整使用前需在获批的下一步只读预检中确认。
- **证据级别**：
  - `windows` getter：`DEVICE_READ_ONLY_VERIFIED`（仅读取窗口数量）。
  - `rootOrNull` / `root` / `currentPackage` / `currentActivity` / `takeScreenshot` 的方法存在性：`STATIC_VERIFIED` + `DEVICE_READ_ONLY_VERIFIED`（仅 `typeof`）。
  - 节点文本/children 遍历：`DEVICE_NOT_TESTED`（本阶段未调用 `rootOrNull()`、未遍历节点、未调用 `select`/`find` 等）。
- **静态源码核验**（`D:\botjs\audit\capability_static\extracted_run1\assets\v8\built_in_modules\accessibility.js`）：
  - `get service()`（332–334 行）返回 `accessibilityGlobals.getService()`；`get enabled()`（335–337 行）为 `this.service != null`。
  - `rootOrNull()`（266–276 行）：仅读取 `this.service`，若存在则调用 `service.getRootInActiveWindow()` 并返回 `LazyUiObject.createRoot(...)`；**不调用 `getServiceAsync()`**，但本阶段未调用它。
  - `get windows()`（277–284 行）：读取 `this.service`，存在时返回 `service.getWindows()` 转数组，无 service 时返回 `[]`。
  - `root()`（256–264 行）：内部调用 `accessibilityGlobals.getServiceAsync()`；本阶段禁止调用，未调用。
  - `currentPackage(clearCache = true)`（851–861 行）：默认会调用 `exports.accessibility.clearCache()`；本阶段**禁止**无参调用，实际未调用。
  - `currentActivity()`（875–882 行）：读取 `ActivityInfoProvider.INSTANCE.getLatestActivity()`，可能返回陈旧最近 Activity；本阶段未调用。
  - `takeScreenshot(displayId = 0)`（823–835 行）：导出为函数，但受 D1 capability 门禁限制；本阶段未调用。
- **本阶段设备只读实测**：
  - `require('accessibility')` 加载成功；`accessibility.accessibility` 为对象（构造名 `AccessibilityImpl`）。
  - `accessibility.accessibility.enabled === true`；`accessibility.accessibility.service !== null`。
  - `accessibility.accessibility.windows` getter 读取成功，返回窗口数量 **5**；与系统 `dumpsys accessibility` 中 `Display[0]` 列出的 5 个 `Window[AccessibilityWindowInfo[...]]` 数量一致。
  - `typeof rootOrNull === 'function'`、`typeof root === 'function'`；但未调用它们。
  - `Windows` 原型描述符确认 `windows` 是 getter；`enabled`、`service` 也是 getter；`root`、`rootOrNull`、`enableService`、`clearCache` 为 function；`getServiceAsync` 不在实例原型描述符中。
- **依赖**：Bot.js 无障碍服务必须 Enabled + Bound；当前系统侧与 Node 侧均已只读确认。
- **限制**：
  - 只能看到 Android Accessibility 节点树暴露的窗口/节点信息；对 Canvas、WebView、Flutter、Unity 或自绘文本，节点可能缺失/无区分度。
  - `windows` 只给窗口列表；要读计数文本需遍历 `rootOrNull()` / 窗口根节点与节点属性；该遍历在本阶段属于 `DEVICE_NOT_TESTED`，未来必须在获批的只读步骤中验证。
  - 读树可能受界面刷新影响；对毫秒级按压时长只能读取界面显示值，不具备帧级采样能力。
  - 不应使用 `root()`（会调用 `getServiceAsync()` 且本阶段禁止），不应直接无参调用 `currentPackage()`（默认 `clearCache()`）。
- **建议**：将“原生测试界面 + 标准 TextView/contentDescription 计数 + `accessibility` 只读 UI 树/窗口读取”作为首选观察方案；`windows` 已验证可读；`rootOrNull()` 节点读取作为下一步只读预检项，不在本阶段执行。
- **证据文件**：`evidence/run1/device_preflight_raw.result.json`、`evidence/run1/dumpsys_accessibility_before.txt`。

### 3.4 MCP `layout_inspector`（无障碍节点树只读工具）

- **结论**：从 schema 看是只读 UI 层级候选通道，与 `accessibility` 节点树同源；本阶段未调用，运行时可靠性与只读边界保持 `DEVICE_NOT_TESTED` / `UNKNOWN`。
- **证据级别**：schema/工具描述 `STATIC_VERIFIED`；运行时 `DEVICE_NOT_TESTED`。
- **已知事实**（`mcp_observation_tool_schemas.json`）：
  - `op` 包含 `methods` / `windows` / `dump` / `find` / `wait` / `explain`。
  - 工具描述明确直接调用项目里的 `LayoutNodeFetcher`：`method=0` 无障碍、`method=1` 数字助理、`method=2` XML；`window` 支持 `active/all/窗口 id`；提示对游戏/Canvas/WebView/Flutter/Unity 不要硬找节点。
- **限制/风险**：
  - 本阶段未调用，不能宣称已实测；且 `wait` 等可能涉及等待语义，未来如获批应只使用一次性只读查询，严格避免与输入动作混淆。
  - 若未来使用，应确认仅读取 UI 树，不触发点击、滚动、聚焦或等待交互。
- **建议**：作为可选的第二只读通道，仅在架构师批准后做一次只读验证；不作为本阶段已确认通道。
- **证据文件**：`evidence/run1/mcp_observation_tool_schemas.json`。

### 3.5 系统只读状态确认前台包名/Activity（ADB `dumpsys`）

- **结论**：**已验证的辅助只读通道**，适合作为前台应用/Activity 的独立仲裁和测试边界护栏；不能观察应用内部计数与轨迹。
- **证据级别**：`DEVICE_READ_ONLY_VERIFIED`。
- **本阶段实测**：
  - `dumpsys window`：`mCurrentFocus=Window{8063f33 u0 app.lawnchair/app.lawnchair.LawnchairLauncher}`，`mFocusedApp=ActivityRecord{2de591b u0 app.lawnchair/.LawnchairLauncher t2}`，`mShowingDream=false mDreamingLockscreen=false`。
  - `dumpsys activity activities`：`topResumedActivity` 与 `ResumedActivity` 均为 `ActivityRecord{2de591b u0 app.lawnchair/.LawnchairLauncher t2}`。
  - 运行只读 Node 脚本前后，前台焦点、前台包名、ResumedActivity 完全一致；无障碍系统设置与 `dumpsys accessibility` 也一致。
- **依赖**：ADB 只读查询；不依赖 MediaProjection/截图 capability。
- **限制**：只能确认前台组件与窗口焦点，不能确认某次点击是否被目标控件接收，也不能替代计数器断言。
- **建议用途**：每次未来设备测试前后确认前台处于获批的专用测试界面（或测试结束回到预期界面），并防止误触其他应用；动作是否生效仍需 UI 树计数验证。
- **证据文件**：`evidence/run1/dumpsys_window_focus_before.txt`、`dumpsys_window_focus_after.txt`、`dumpsys_activity_resumed_before.txt`、`dumpsys_activity_resumed_after.txt`。

### 3.6 专用测试界面自身可观测（原生控件文本/描述）

- **结论**：未来若获批创建专用测试界面，界面自身将点击/长按/按压时长/手势统计用标准原生 `TextView` 文本与 `contentDescription` 展示，可作为 **不依赖 MediaProjection** 的稳定只读观察面（通过 `accessibility` UI 树和/或以后获批的 `layout_inspector` 读取）。
- **证据级别**：`DEVICE_NOT_TESTED`（本阶段仅设计，不创建、不安装、不打开、不操作）。
- **优势**：原生 TextView/contentDescription 对无障碍树可读；不依赖截图 capability；所有状态在内存中、无账号/支付/网络/删除/注销、可逆；观测值与输入结果直接对应。
- **限制**：读取的是界面最终显示状态而非事件时间线；毫秒级时长读取界面文本（更新可能延迟）；需要未来只读预检确认节点可被 `rootOrNull`/窗口根读取，且需架构师批准 package/activity whitelist 后才能安装/打开。
- **详见**：`test_ui_proposal.md`。

### 3.7 MediaProjection 方案

- **结论**：当前 **BLOCKED**，本阶段不得使用、不得为获得观察通道而绕过 Phase 2B.2 资源管理门禁。
- **证据级别**：门禁状态（既有裁定）。
- **建议**：如未来架构师恢复 MediaProjection 路线，另行批准资源管理阶段；本阶段推荐的无 MediaProjection 方案不改变该门禁。

## 4. 推荐观察通道组合（供架构师审核）

若未来批准第一次受控设备输入测试，建议按以下主/辅通道组合执行，且必须由架构师另行批准具体测试界面与只读读取步骤：

1. **主通道（内容观察）**：专用原生测试界面的标准 `TextView` 计数/状态文本 + 动态 `contentDescription`；通过 Bot.js `accessibility` 只读 UI 树读取（先用已实测的 `windows` 获取目标窗口；节点遍历使用 `rootOrNull()` 等只读方法，需在获批的下一步先做只读预检确认）。
2. **独立护栏（组件观察）**：ADB `dumpsys window` / `dumpsys activity activities` 只读确认前台为获批测试 Activity，未被其他应用/悬浮窗覆盖；测试前后对比。
3. **环境护栏**：MCP `screen op=state` 只读确认屏幕亮、720×1280、portrait、rotation=0；不用于判断动作内容。
4. **禁止/暂停通道**：`screen op=capture`（`source=system`）当前 `UNKNOWN` 且文档依赖 `accessibility.screenshot`，不得绕过 D1；MediaProjection 仍 `BLOCKED`；不调用 `takeScreenshot`。

### 可靠性判断

| 观察目标 | 推荐通道 | 可靠性 | 说明 |
|---|---|---|---|
| 前台包名 / Activity | ADB `dumpsys` | 高（只读已验证） | 能发现前台切换/遮挡，但不能证明动作成功 |
| 屏幕开关、尺寸、方向、旋转 | MCP `screen op=state` + ADB `wm`/`dumpsys display` | 高（只读已验证） | 适合测试前后安全校验 |
| 点击次数、长按次数 | 原生测试界面 TextView + accessibility 只读树 | 高（需下一步只读确认节点遍历） | 文本直接显示累计值；避免依赖截图 |
| 按压时长数值 | 原生测试界面 TextView 显示最近时长 | 中高 | 读取界面显示值，更新延迟与舍入误差需在测试容差中定义 |
| 滑动/多手势轨迹或计数 | 原生测试界面 TextView/contentDescription 计数与起终点摘要 | 中高（计数）/中（精确轨迹） | 计数与起终点可读；完整轨迹采样需界面记录摘要或事件日志；无障碍树不是帧级采样 |
| 像素级视觉证据 | 截图 / MediaProjection | `UNKNOWN` / `BLOCKED` | D1 暂停、2B.2 BLOCKED；本阶段不可用、不绕过 |

## 5. 未解决问题与门禁

- `screen op=capture` 的运行时可用性：`UNKNOWN`；因 D1 暂停且文档依赖 `accessibility.screenshot`，本阶段未调用。
- `rootOrNull()` / 节点文本遍历：`DEVICE_NOT_TESTED`；需未来获批只读预检确认可在测试界面读取计数节点。
- `layout_inspector`：`DEVICE_NOT_TESTED`。
- 专用测试界面 package/activity 与观察通道组合：尚未批准；本文件仅提交评估与建议，不自行确定 whitelist。
- 结论仅支持“只读观察通道基础已确认/候选方案已评估”，**不授予真实设备输入权限**。