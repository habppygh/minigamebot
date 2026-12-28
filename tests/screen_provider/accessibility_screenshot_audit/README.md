# Phase 2B.2.3 — Accessibility Screenshot 后端可行性验证

本目录是 Phase 2B.2.3 的独立实验代码，**不修改正式 Screen Provider / main.node.js / Phase 1 冻结模块 / Bot.js APK / MCP 配置**，不调用 MediaProjection 或 `requestScreenCapture()`，不创建新的 VirtualDisplay，不使用 Rhino/npm 依赖。

## 文件

- `lib/audit_kit.js`：公共辅助（单调时钟、统计、RSS、只读 accessibility 状态检查、Promise 超时包装、PNG 保存与 `image.readImageSync()` 复读）。
- `t1_basic.node.js`：T1 API 基础可用性（API 存在、无障碍服务只读检查、单次 `accessibility.takeScreenshot(0)`、宽高有效、Image 释放、耗时）。
- `t2_image_validity.node.js`：T2 连续 10 张截图，每张校验宽高、保存 PNG 到设备临时 `out/t2_frame.png`、`image.readImageSync()` 复读、释放原图与复读图并删除临时 PNG。
- `t3_15fps_stability.node.js`：T3 连续 60 秒串行截图（不并发堆积、每帧释放、无队列），统计真实吞吐、截图耗时 P50/P95/最大、超时/异常、RSS 起峰止。
- `t4_resource_comparison.ps1`：宿主编排脚本（T4/T6）：记录 `dumpsys display` 基线，通过 Bot.js MCP `engines.run_file` 依次运行 T1/T2/T3，结束后 0/5/30 秒读取 `dumpsys display` 与引擎列表，检查是否新增 `org.autojs.screen_capture` VirtualDisplay、引擎是否自然退出；随后运行 T5。支持 `-RunName`，用不同 RunName 独立运行至少 3 次。
- `t5_service_state.node.js`：T5 只读无障碍服务状态检查与正常截图 Promise 行为；服务不可用时报告 BLOCKED 且不调用截图；不修改无障碍服务；服务失效后的 Promise pending 行为不验证并记录 UNKNOWN。

## 运行（宿主机 PowerShell）

```powershell
Set-Location D:\MiniGameBot
& .\tests\screen_provider\accessibility_screenshot_audit\t4_resource_comparison.ps1 -RunName run1
& .\tests\screen_provider\accessibility_screenshot_audit\t4_resource_comparison.ps1 -RunName run2
& .\tests\screen_provider\accessibility_screenshot_audit\t4_resource_comparison.ps1 -RunName run3
```

结果 JSON 位于 `evidence/<RunName>/`；设备端脚本输出位于设备 `/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/out/`。真实 PNG 仅写入设备临时目录 `out/t2_frame.png` 并在复读后删除，**不提交仓库**（`.gitignore` 已排除截图与临时文件）。

## 当前运行结果（2026-12-28，run1–run3）

当前 Bot.js Node 运行时 `accessibility.enabled=false`、`accessibility.service=null`（模块可加载、`takeScreenshot` 为函数）。按安全规则，T1/T2/T3 在只读预检阶段报告 `BLOCKED` 且不调用截图，T5 的只读识别与 BLOCKED 报告为 PASS；T4 对 D1 的资源效应为 `BLOCKED`（控制运行前后及 0/5/30 秒 VirtualDisplay 均为 11 个、ID `40..50` 未变）；T6 三次独立运行全部自然退出、无人工停止、截图次数 0。**D1 的实际截图、PNG 复读、60 秒吞吐与 VirtualDisplay 效应均为 NOT TESTED / BLOCKED。**

完整报告见 [`reports/phase-2b-2-3-accessibility-screenshot-audit.md`](../../../reports/phase-2b-2-3-accessibility-screenshot-audit.md)。

## 子阶段状态

- **Phase 2B.2.3.1 — 无障碍服务绑定只读诊断**：架构师审核通过；目录 `binding_diagnostic/`，见 [`reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md`](../../../reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md)。
- **Phase 2B.2.3.2 — 服务恢复后只读验证**：架构师独立审核 PASS；目录 `recovery_verification/`，见 [`reports/phase-2b-2-3-2-recovery-verification.md`](../../../reports/phase-2b-2-3-2-recovery-verification.md)。
- **Phase 2B.2.3.3 — D1 单帧 Accessibility Screenshot 最小验证**：**架构师独立审核 PASS（T0/T1/报告交付 PASS；T2 未执行 NOT TESTED；D1 仍 BLOCKED/NOT TESTED）**；目录 `d1_single_frame/`。原任务书误将 `takeScreenshot` 指定为实例方法，T1 因 `typeof accessibilityInstance.takeScreenshot === "undefined"` 安全阻断 T2，`takeScreenshot()` 调用 0 次；见 [`reports/phase-2b-2-3-3-d1-single-frame.md`](../../../reports/phase-2b-2-3-3-d1-single-frame.md)。
- **Phase 2B.2.3.4 — D1 模块级 Accessibility Screenshot 单帧验证**：**架构师审核通过；T2 FAIL（唯一一次模块级调用已执行，Promise reject）**；目录 `d1_single_frame_module_api/`。T0 版本确认 PASS（Bot.js 1.0.4、APK 哈希一致）；T1 PASS（`enabled=true`、`service` 非 null、`accessibilityModule.takeScreenshot=function`、`writeImageSync/readImageSync=function`、720×1280）；T2 唯一一次 `accessibilityModule.takeScreenshot()` 调用 1 次，62 ms 后 reject：`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`；无图像返回，图像/PNG/复读/SHA-256/运行时释放均 NOT TESTED；宿主快照 Bot.js Bound `capabilities=41`；VirtualDisplay 11 个 ID `40..50` 与 PID 未变；T1/T2 自然退出、`engines` 0→0；Phase 2B.2 资源管理继续 BLOCKED，未进入 Phase 2C。见 [`reports/phase-2b-2-3-4-d1-module-api-single-frame.md`](../../../reports/phase-2b-2-3-4-d1-module-api-single-frame.md)。
- **Phase 2B.2.3.5 — Bot.js Accessibility Screenshot Capability APK 静态审计**：**纯只读审计完成；T1/T2/T3/T4 PASS；T5 根因 `A / CONFIRMED`（等待架构师独立审核）**；目录 `capability_static_audit/`。`AXMLPrinter` 解码 Manifest 与 `res/-N.xml`（`0x7F140000` / `@org.botjs.app:xml/accessibility_service_config`）确认 Bot.js `SelectToSpeakService` metadata 缺少 `android:canTakeScreenshot="true"`；`SelectToSpeakService.onServiceConnected()` 仅读写 `AccessibilityServiceInfo.flags`（bits 2/4）并调用 `setServiceInfo()`，不修改 capabilities；明文 DEX 仅 1 处 `setServiceInfo` 与 1 处 `takeScreenshot`（`AccessibilityGlobals$b.invokeSuspend`）；只读 `dumpsys accessibility`：Bot.js Bound `capabilities=41 (0x29)` 不含 128，AutoJs6 `169 (0xA9)` 含 128；截图 API 调用 0 次、MCP 0 次、无设置修改/重启/安装；D1 仍不可用，Phase 2B.2 继续 BLOCKED，未进入 Phase 2C。见 [`reports/phase-2b-2-3-5-accessibility-capability-static-audit.md`](../../../reports/phase-2b-2-3-5-accessibility-capability-static-audit.md)。