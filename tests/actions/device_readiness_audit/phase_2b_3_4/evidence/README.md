# Phase 2B.3.4 — 原始证据说明

## 目录内容

| 路径 | 作用 |
|---|---|
| `device_readonly_preflight.node.js` | 设备端只读 Node 预检脚本；由 MCP `engines op=run_file` 单次执行，结果写入脚本同目录 JSON 后自然退出 |
| `run_read_only_preflight.ps1` | 主机侧采集脚本：执行只读 ADB 查询、MCP 只读调用、push 只读 Node 脚本并运行一次、pull 结果；不执行任何输入/设置修改/截图/停止引擎操作 |
| `build_stage_artifacts.js` | 仅读取 `run1/` 原始证据，生成上级目录的三个 JSON 交付物（可脱离设备复跑） |
| `run1/` | 本轮实际采集的原始证据（时间 2026-12-29；ADB serial `127.0.0.1:7555`） |

## `run1/` 原始证据清单

### 设备端结果与 MCP 执行

- `device_preflight_raw.result.json`：设备端 Node 原始结果（运行时、device 信息、无障碍模块/实例状态、8 个 API 类型、只读探针、安全标志、错误列表）
- `mcp_run_device_preflight.json`：MCP `engines op=run_file` 运行结果（`status=finished`，`durationMs=5493`，`waited=true`）
- `mcp_engines_before.json` / `mcp_engines_after.json`：运行前后引擎列表（均 `count=0`）
- `push_device_script.txt` / `pull_device_result.txt`：脚本 push 与结果 pull 输出
- `host_summary.json`：主机侧汇总（时间、MCP 状态、自然退出、前后对比、安全标志）

### 系统只读查询

- `adb_devices.txt`：`adb devices -l`
- `device_properties.txt`：Android 版本/SDK/品牌/型号/产品名只读属性
- `wm_size.txt` / `wm_density.txt`：物理分辨率与密度
- `system_refresh_settings.txt`：`settings get system min_refresh_rate/peak_refresh_rate/refresh_rate`（均 null）
- `secure_accessibility_settings_before.txt` / `secure_accessibility_settings_after.txt`：无障碍开关与已启用服务列表（前后一致）
- `dumpsys_accessibility_before.txt` / `dumpsys_accessibility_after.txt`：无障碍服务绑定/能力/窗口 dump（前后逐行一致）
- `dumpsys_display_relevant.txt`：显示模式、刷新率、状态、方向、DPI 相关行
- `dumpsys_package_botjs_relevant.txt`：Bot.js 包版本与更新时间
- `dumpsys_window_focus_before.txt` / `dumpsys_window_focus_after.txt`：焦点窗口与前台包名（前后一致）
- `dumpsys_activity_resumed_before.txt` / `dumpsys_activity_resumed_after.txt`：topResumedActivity/ResumedActivity（前后一致）
- `ps_before.txt` / `ps_after.txt`：Bot.js / AutoJs6 进程快照（仅快照，未停止/杀死）

### 只读 MCP 证据

- `mcp_screen_state.json`：`screen op=state` 只读结果（未调用 `op=capture`）
- `mcp_docs_screen.json`：`mcp_docs op=tool tool=screen` 文档（记录 capture 经 `ScreenTools` 调用 `accessibility.screenshot` 的依赖）
- `mcp_observation_tool_schemas.json`：`screen` / `accessibility` / `layout_inspector` / `device` / `app` 工具 schema 只读快照

## 安全与脱敏

- 未复制 `mcp.ps1`、访问令牌、凭据或任何 secret；`run_read_only_preflight.ps1` 仅在运行时 dot-source 本机 helper，不写入证据。
- 未调用任何输入 API、未调用 `screen op=capture`、未调用 `takeScreenshot`/`root`/`rootOrNull`/`currentPackage`/`currentActivity`/`enableService`/`clearCache`/`getServiceAsync`。
- 设备端只读脚本安全标志：仅 `windowsGetterReadOnlyInvoked=true`（只读窗口数量），其余禁止调用标志均为 `false`；`errors=[]`。
- 本目录为只读预检证据，不包含真实输入验证结果。