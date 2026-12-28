# Phase 2B.2.3.3 — D1 单帧 Accessibility Screenshot 最小验证

架构师批准在 Phase 2B.2.3.2 后将 D1 单帧验证作为独立阶段执行。**本阶段结论：BLOCKED（T2 未执行，`accessibilityInstance.takeScreenshot()` 调用次数 = 0）**，未解除 Phase 2B.2 资源管理 BLOCKED，未进入 Phase 2C。

## 边界

- 最多只允许调用一次 `accessibilityInstance.takeScreenshot()`；本阶段实际调用 **0 次**。
- T0 先做静态审计；T1 做运行前只读预检；只有 T0 与 T1 都满足任务书前置条件才允许 T2。
- 未调用任何 MediaProjection / `requestScreenCapture()` / `ScreenCapturer` / `enableService()` / `requiresService()` / `clearCache()` / `getServiceAsync()`；未改 Android 设置或无障碍服务；未重启 Bot.js/模拟器；未 kill / `engines.stop()` / `engines.stopAll()` / 人工停止；未使用 ADB `screencap` 截图。
- 未修改 `platform/screen-provider.js`、`main.node.js`、`platform/device.js`、APK 或 MCP 配置；未修改历史报告与历史原始证据。
- PNG 仅允许本地临时目录保存；本仓库证据不含任何本阶段 PNG，`out/` 与 `*.png` 已在 `.gitignore` 排除。

## 文件

| 文件 | 作用 |
| --- | --- |
| `t0_static_audit.js` | 宿主静态审计脚本：读取临时解压的 `assets/v8/built_in_modules/accessibility.js`、`image.js`、`libautojs9.d.ts` 与 DEX 证据，输出 `evidence/run1/t0_static_audit.json`（哈希、行号、API 结论、DEX 指令）。不连接设备、不调用截图。 |
| `t1_preflight.node.js` | 运行前只读预检 Node 脚本：读取正确实例 `require('accessibility').accessibility` 的 `enabled`、`service`、`typeof accessibilityInstance.takeScreenshot`（不调用）；读取 `device.displayMetrics`；记录只读应用内 `settings/dumpsys/ps` 探测结果（应用 uid 无权限时如实记 `parsed=false/permissionDenied=true`）；写 `out/t1_preflight.result.json`。 |
| `t2_single_frame.node.js` | D1 单帧 Node 脚本：严格自检同一组前置条件，满足时才执行唯一字面调用点 `accessibilityInstance.takeScreenshot()`（仅此一处）；按 T0 公开 API 校验宽高、保存 PNG、`readImageSync()` 复读、SHA-256、调用公开 `Image.recycle()`；挂起前写 pending 标记。**本阶段因 T1 门禁未通过，未运行、未 push 到设备、未执行。** |
| `run_d1_single_frame.ps1` | 宿主编排：ADB 只读系统快照（settings/dumpsys display/accessibility/ps/activity）、MCP `engines.list` 前后对照、push 并运行一次 T1；T1 结果自然退出且 `preconditions.allPassed===true` 时才 push/运行 T2 一次；若 T1 阻断则绝不运行 T2；挂起时不停止/不杀进程/不重试；PNG 只拉到仓库外目录，证据只记大小/SHA-256 元数据。 |
| `evidence/run1/` | 最终 `run1` 原始证据（T0、T1 executionId=24、宿主 ADB 快照、门禁与 T3 观察）；无 T2 证据（未执行），无 PNG。 |
| `evidence/run1_initial_attempt_exec23/` | 首次只读 T1（executionId=23）原始证据：初版脚本把应用内无权限的 `dumpsys/settings` 输出误解析为空列表/0；修正 `permissionDenied/parsed=false` 后重新只读预检为 `run1`（executionId=24）。两次 T1 均未调用截图。 |
| `evidence/run1/t0_static_audit.json` | T0 静态审计结果（12 项检查全部 PASS）。 |
| `evidence/run1/t1_preflight.result.json` | 最终 T1 Node 脚本原始结果（executionId=24）。 |
| `evidence/run1/host_summary.json` | 宿主总汇（含 T1 宿主系统快照、门禁、T2 状态、T3/T4、原始文件名清单）。 |

## 运行

```powershell
Set-Location D:\MiniGameBot
# T0：宿主静态审计（只读本机临时解压资产与 dex 证据）
node .\tests\screen_provider\accessibility_screenshot_audit\d1_single_frame\t0_static_audit.js

# T1（含 T1 门禁；仅在 T1 前置条件全部 true 时才会运行 T2 一次）
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\d1_single_frame
& .\run_d1_single_frame.ps1 -RunName run1
```

- 使用本机 `D:\botjs\verify\mcp.ps1`（含访问 token，禁止打印/提交）与 MCP 客户端名 `probe`；ADB serial `emulator-5554`。
- 本阶段 `t2_single_frame.node.js` **未运行**；`t2_host_summary.json` 中 `attempted=false`、`screenshotCallCount=0`。

## 本轮摘要（2026-12-28）

- **T0 静态审计：PASS。** `assets/v8/built_in_modules/accessibility.js:823-836` 中 `takeScreenshot` 为模块级 async 函数（`exports.takeScreenshot = takeScreenshot`），内部 `AccessibilityGlobals.takeScreenshot` → `AccessibilityService.takeScreenshot(I, Executor, TakeScreenshotCallback)` → `Bitmap.wrapHardwareBuffer` → `Image.ofBitmap(bitmap)` 后 `bitmap.recycle()`；对应 DEX 在 `classes6.dex`（SHA-256 `8fd27a1b...`）。`AccessibilityImpl` 类体（151-399）没有 `takeScreenshot` 方法；`exports.accessibility = accessibilityInternal`（411）只导出实例，**模块级 `takeScreenshot` 不在 `accessibilityInstance` 上**。`Image` 公开 API：`.width`/`.height` getter、`writeImageSync(img, "*.png", 100)`、`readImageSync(path)`、`Image.prototype.recycle()`（d.ts 3641 / image.js 543-546）。
- **T1 预检：BLOCKED（前置条件不满足）。** 所有 runtime 事实：
  - Node v16.14.0，`process.pid=14790`，`org.botjs.app:script`，`myEngine.id=24`（与 executionId 24 一致；宿主 `:script` PID 14790 一致）；自然退出，MCP `status=finished`、`durationMs=1685ms`、`engines.list` 前后均 `count=0`。
  - `require('accessibility').accessibility`：构造类型 `AccessibilityImpl`，`enabled === true`，`service` 非 null（`isNull=false`/`isUndefined=false`/`typeof "object"`）。
  - **`typeof accessibilityInstance.takeScreenshot === "undefined"`**（任务书要求 `"function"`）；`typeof accessibilityModule.takeScreenshot === "function"`（模块级函数存在，但按任务书不得改成调用它绕过前置条件）。
  - 任务书前置条件 `enabled === true` ✅、`service !== null` ✅、`typeof accessibilityInstance.takeScreenshot === 'function'` ❌ → `preconditions.allPassed=false`，T1 门禁拒绝 T2，**未调用截图 API**。
  - 动态屏幕：`require('device').device.displayMetrics` = 720×1280、portrait、density 2 / densityDpi 320。
  - Android 系统证据（宿主 ADB 只读快照 `before_t1_*`/`after_t1_*`，因为 T1 Node 脚本以应用 uid 10052 运行，`settings get` 被 `INTERACT_ACROSS_USERS` 拒绝、`dumpsys accessibility/display` 被 `android.permission.DUMP` 拒绝，T1 脚本将其记为 `permissionDenied=true`）：`accessibility_enabled=1`；`enabled_accessibility_services` 同时包含 Bot.js `SelectToSpeakService` 与 AutoJs6 `AccessibilityServiceUsher`；`dumpsys accessibility` 的 Enabled 与 Bound 均同时列出两个服务（Bound：`Service[label=AutoJs6,...capabilities=169]`、`Service[label=Bot.js,...capabilities=41]`）；VirtualDisplay 11 个，ID `40..50`（T1 前后一致）；进程 PID 均未变化（`org.botjs.app` 2496、`:script` 14790、AutoJs6 5759）。历史 DEAD 连接记录仍存在（`5fdad45`、`975d142`、`c507869`），活动连接仍为 Bot.js `ConnectionRecord{886eb66...}`/`ServiceRecord{40f7ea7}` 与 AutoJs6 `ConnectionRecord{c17cb51...}`/`ServiceRecord{5e4fc63}`。
- **T2 单帧调用：未执行（NOT TESTED，受 T1 门禁阻断）。** `host_summary.json` 中 `t2.attempted=false`、`t2.mcpStatus="NOT_RUN"`、`t2.screenshotCallCount=0`；设备上只有 `t1_preflight.node.js`，无 `t2_single_frame.node.js`、无 PNG、无 result/pending 文件。
- **T3 / 资源观察：** 仅记录 T1 前后系统快照（VirtualDisplay 11/ID 40..50 不变、engines 0→0、PID 不变、无障碍 Enabled/Bound 不变）；截图前/后对照因无截图而 NOT TESTED。
- **T4 自然退出：** T1 自然退出 PASS（无人工停止、无 kill、无 hang）；T2 自然退出 NOT TESTED（未执行）。

完整报告见 [`reports/phase-2b-2-3-3-d1-single-frame.md`](../../../../reports/phase-2b-2-3-3-d1-single-frame.md)。