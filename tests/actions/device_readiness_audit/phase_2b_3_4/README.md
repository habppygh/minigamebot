# Phase 2B.3.4 — Actions 设备只读运行时预检与观察条件确认

## 阶段状态

- **基线提交**：`6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8`（父提交 `87b5af19e03b166f0f6dc70585373e267e3fcfb2`，分支 `main`）。
- **执行范围**：严格只读设备运行时预检 + 观察通道评估 + 专用测试界面方案设计。
- **执行结果**：任务 A / B / C 共 16 项只读检查全部 `PASS`（`DEVICE_READ_ONLY_VERIFIED`）；任务 D / E 已提交提案文档。
- **门禁**：真实设备输入仍 **NOT APPROVED**；Phase 2B.2 **BLOCKED**；D1 Accessibility Screenshot 暂停等待官方回复；Phase 2C **NOT APPROVED**；模拟器刷新率保持 **15 FPS**。本阶段只读预检完成不等于真实设备输入获批，最终由架构师审核裁定。

## 关键只读结论

| 项目 | 结论 | 证据级别 |
|---|---|---|
| 系统侧无障碍 | `accessibility_enabled=1`；Bot.js `org.botjs.app/...SelectToSpeakService` 在 Enabled services 与 Bound services 中；`Binding services:{}`、`Crashed services:{}` | `DEVICE_READ_ONLY_VERIFIED` |
| Node 侧无障碍 | `require('accessibility').accessibility.enabled === true`；`.service` 非空（object）；模块加载成功，实例构造名 `AccessibilityImpl` | `DEVICE_READ_ONLY_VERIFIED` |
| Accessibility API 存在性 | `click` / `longClick` / `press` / `swipe` / `performGesture` / `performGestures` / `performGlobalAction` / `StrokeDescription` 均为 `function`；**全部未调用** | 存在性 `DEVICE_READ_ONLY_VERIFIED`；行为 `DEVICE_NOT_TESTED` |
| 屏幕与方向 | 720×1280，density 2 / 320 dpi，portrait，rotation 0，state ON；刷新率 15.000001 Hz 环境未改动 | `DEVICE_READ_ONLY_VERIFIED` |
| 当前前台 | `app.lawnchair/.LawnchairLauncher`；只读运行前后焦点与 ResumedActivity 一致，未切换应用 | `DEVICE_READ_ONLY_VERIFIED` |
| 只读窗口通道 | `accessibility.windows` getter 返回数量 5，与 `dumpsys accessibility` 的 5 个窗口条目一致；仅读取数量 | `DEVICE_READ_ONLY_VERIFIED` |
| 截图观察通道 | `screen op=capture` 未调用；文档依赖 `accessibility.screenshot`，与 D1 暂停及 Bot.js `capabilities=41` 一致；运行时 `UNKNOWN` | `STATIC_VERIFIED` / `UNKNOWN` |
| 节点遍历 | `rootOrNull()` 仅确认 `typeof=function`，未调用；节点文本读取 `DEVICE_NOT_TESTED` | `DEVICE_NOT_TESTED` |
| 专用测试界面 | 仅设计提案（建议 `org.minigamebot.testui/.SafetyTestActivity`），未创建/安装/打开，whitelist 待架构师批准 | 设计提案 / `DEVICE_NOT_TESTED` |

## 交付文件索引

| 文件 | 内容 |
|---|---|
| `README.md` | 本阶段目录说明与结论索引 |
| `preflight_report.md` | 完整只读预检报告（任务 A–E、证据与门禁） |
| `accessibility_status.json` | 系统侧与 Node 侧无障碍状态、检查项与前后一致性 |
| `api_availability.json` | 目标 API 存在性/类型、运行时信息、未调用安全标志 |
| `screen_foreground_status.json` | 屏幕尺寸/方向/刷新率、前台包名与 Activity、设备/包版本信息 |
| `observation_channel_assessment.md` | 观察通道可行性、依赖、限制与推荐组合 |
| `test_ui_proposal.md` | 专用测试界面布局、计数与预期变化、可逆性设计提案 |
| `evidence/run_read_only_preflight.ps1` | 主机侧只读 ADB 采集 + MCP 只读运行脚本（已验证使用一次） |
| `evidence/device_readonly_preflight.node.js` | 设备端只读 Node 预检脚本（单次执行，自然退出） |
| `evidence/build_stage_artifacts.js` | 从原始证据确定性生成三个 JSON 交付物 |
| `evidence/run1/` | 本轮原始证据（ADB dump、MCP 运行与引擎状态、Node 原始结果、host summary） |
| `../../../../reports/phase-2b-3-4-read-only-device-preflight.md` | 阶段正式报告（仓库根 `reports/`） |

## 安全边界

本阶段实际只执行：

- ADB 只读查询：`getprop`、`wm size/density`、`settings get`、`dumpsys accessibility/package/display/window/activity`、`ps -A`、`adb devices`；
- MCP 只读调用：工具 schema/文档读取、`engines op=list`、`screen op=state`、`engines op=run_file` 运行本阶段只读 Node 脚本一次；
- ADB push 本阶段只读脚本与 pull 其结果 JSON 到测试目录。

本阶段没有执行：

- 任何输入 API/动作（`click`、`longClick`、`press`、`swipe`、`performGesture`、`performGestures`、`performGlobalAction`、`back`、`home`、Shell/ADB `input`、MCP 点击/滑动/按键）；
- `enableService`、`clearCache`、`getServiceAsync`、`takeScreenshot`、`currentPackage`、`currentActivity`、`root`、`rootOrNull`、`select`；
- `screen op=capture`、任何截图/MediaProjection 调用；
- 修改系统/无障碍设置、旋转屏幕、切换/启动应用、修改 APK/生产代码、重启/终止 Bot.js 进程；
- 接入 `main.node.js` 或进入 Phase 2C。

## 证据标记约定

- `DEVICE_READ_ONLY_VERIFIED`：本阶段在 MuMu / Bot.js 1.0.4 / Node v16.14.0 设备环境只读实测验证。
- `STATIC_VERIFIED`：源码、schema、文档或系统只读 dump 静态核验。
- `DEVICE_NOT_TESTED`：接口/设计存在但本阶段按门禁未在设备上调用/测试。
- `UNKNOWN`：现有证据不足以判断运行时可用性。
- `BLOCKED`：被既有门禁阻止，本阶段不绕过。

## 复现 / 验证说明

- `evidence/run_read_only_preflight.ps1` 只调用只读 ADB 查询与只读 MCP 调用，并只运行一次只读 Node 脚本；本阶段已在 `run1` 实际执行，结果 `mcpStatus=finished`、`naturalExit=true`、`hang=false`、`engines 0→0`、`rawPulled=true`。
- 三个 JSON 交付物由 `evidence/build_stage_artifacts.js` 仅读取 `evidence/run1/` 原始证据生成；如需核对可重跑该生成脚本（不会访问设备）。
- 原始证据未包含 token、`mcp.ps1` 或凭据；本阶段不生成 zip，通过独立 Git 提交推送 GitHub。