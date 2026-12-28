# Accessibility Service 恢复后只读验证（Phase 2B.2.3.2）

在用户手动于 Android 系统无障碍设置启用 Bot.js 的 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`（并保留 AutoJs6 `AccessibilityServiceUsher`）后，验证系统是否同时启用并绑定两个服务，以及当前 Bot.js Node 运行时是否取得 `accessibility.accessibility` 服务实例。

## 边界

- 只运行一次专用只读 Node 脚本 `t2_runtime_readonly.node.js`，不重跑、不复用旧 executionId。
- 不截图（包括不调用 `accessibility.takeScreenshot()` 与不执行 ADB 截图）；不调用 `requestScreenCapture()` / MediaProjection / `enableService()` / `requiresService()` / `clearCache()` / `getServiceAsync()`。
- 不使用 ADB 修改设置，不开启/关闭/重启无障碍服务，不重启 Bot.js/Android/模拟器，不杀进程、不 `engines.stopAll()`/人工停止脚本，不创建/停止其他运行上下文。
- 不改正式 Provider、`main.node.js`、APK 或 MCP 配置；不修改历史报告与原始证据。
- 如脚本挂起：不人工停止、不杀进程，只记录现象并标记 BLOCKED；本脚本不做任何截图。

## 文件

| 文件 | 作用 |
| --- | --- |
| `t2_runtime_readonly.node.js` | T2 只读诊断脚本：正确读取 `require('accessibility').accessibility.enabled` 与 `.service`；记录模块加载、实例构造类型、getter 类型/值、service null/undefined/type/非 null 构造元数据、`engines.myEngine().id`、`process.pid`、可选 `android.os.Process.myPid()`、开始/结束时间、异常与安全标志。不调用 service 上任何方法、不枚举 service、不调用恢复/等待 API。 |
| `run_recovery_verification.ps1` | 宿主只读采集 T1/T3/T4：settings、`dumpsys accessibility`、`dumpsys activity processes`、`ps -A`（运行前后）、MCP `engines.list`（运行前后）、推送并运行一次 T2、拉回结果、写 `host_summary.json`。 |
| `evidence/run1/` | 本轮唯一一次只读验证的原始 JSON/ADB 文本证据；无截图。 |
| `evidence/run1/host_summary.json` | 宿主汇总（便捷索引）；`Bound services` 跨多行，完整绑定请以 `dumpsys_accessibility.txt` 原文为准。 |

## 运行

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\recovery_verification
& .\run_recovery_verification.ps1 -RunName run1
```

- 使用现有 `D:\botjs\verify\mcp.ps1`（含 token，禁止打印/提交）与 MCP 客户端名 `probe`；ADB serial `emulator-5554`。
- **T2 只执行一次**（本轮 `executionId=22`，为新执行实例，不是历史 `executionId=21`）；若失败/挂起不重跑、不停止/杀进程。

## 本轮摘要

- T1：`accessibility_enabled=1`；`enabled_accessibility_services` 同时包含 Bot.js `SelectToSpeakService` 与 AutoJs6 `AccessibilityServiceUsher`；`dumpsys accessibility` 的 Enabled 和 Bound 同时包含两个服务（运行前后一致）。
- T2：`accessibility.accessibility.enabled === true`；`accessibility.accessibility.service` 非 null（`typeof === "object"`，`[object Object]`；构造名 null，未枚举内部）；`errorOccurred=false`、`errors=[]`；`process.pid=14790`，`myEngine.id=22`；`android.os.Process.myPid()` 当前公开环境不支持（`supported=false`）；脚本 596 ms 结束。
- T3：MCP `engines.run_file` 返回 `status=finished`、`executionId=22`、`scriptExecutionId=22`、`durationMs=1594`；`engines.list` 运行前后均 `count=0`；`org.botjs.app:script` PID 运行前后均为 `14790`（与 T2 `process.pid` 一致），`org.botjs.app` 2496、`org.autojs.autojs6` 5759 均未变化，无意外重启；`myEngine.id=22` 与 executionId 一致。
- T4：自然退出 PASS；`naturalExit=true`、`hang=false`、无人工停止；运行前后状态已恢复（count=0）。未截图、未改设置/服务、未调用恢复 API。
- 本轮仅验证服务实例可用条件；**D1 截图能力仍未测试（BLOCKED）**，Phase 2B.2 资源管理仍 BLOCKED，未进入 Phase 2C。

注：`run1` 执行后仅修正了宿主汇总脚本的展示解析（多行 `Bound services` 续行合并、空 `errors` 数组计数为 0）；未重跑 T2、未改动任何原始证据。详细结论与验收表见：
[`reports/phase-2b-2-3-2-recovery-verification.md`](../../../../reports/phase-2b-2-3-2-recovery-verification.md)。