# Phase 2B.2.3.4 — D1 模块级 Accessibility Screenshot 单帧验证

架构师已批准本轮在 Phase 2B.2.3.3 之后修正 API 调用位置，执行**唯一一次**模块级公开 API `accessibilityModule.takeScreenshot()`（即 `require('accessibility').takeScreenshot`）单帧测试。

**本阶段结论：T0 版本确认 PASS；T1 只读预检 PASS；T2 唯一一次调用 FAIL（Promise reject，`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`，耗时 62 ms）；图像 / PNG / 复读 / SHA-256 / 运行时释放均为 NOT TESTED。`accessibilityModule.takeScreenshot()` 实际调用次数 = 1，无第二次调用、无重试。** Phase 2B.2 资源管理仍 BLOCKED，未进入 Phase 2C。

## 边界

- 整个阶段只允许调用一次模块级 `accessibilityModule.takeScreenshot()`；本轮实际调用 **1 次**，返回 Promise reject，未重试。
- T0 复用上一阶段静态审计 `../d1_single_frame/evidence/run1/t0_static_audit.json`，并单独确认当前设备 Bot.js 仍为 `1.0.4`、APK 大小 `199,859,307` bytes、SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`。
- 未调用 MediaProjection / `requestScreenCapture()` / `ScreenCapturer` / `enableService()` / 直接 `requiresService()` / `clearCache()` / `getServiceAsync()`；未修改 Android 设置或无障碍服务；未重启 Bot.js/模拟器；未 kill / `engines.stop()` / `engines.stopAll()` / 人工停止；未使用 ADB `screencap` 或 root 截图。
- 未修改 `platform/screen-provider.js`、`main.node.js`、`platform/device.js`、APK 或 MCP 配置；未修改上一阶段 `d1_single_frame/` 的历史脚本、报告或原始证据。
- 本阶段无 PNG 生成；`.gitignore` 排除 `out/`、`*.png`、`evidence/**/*.png`。

## 文件

| 文件 | 作用 |
| --- | --- |
| `t1_module_api_preflight.node.js` | T1 只读预检：读取 `accessibilityModule.accessibility.enabled`、`.service`、`typeof accessibilityModule.takeScreenshot`、`typeof imageModule.writeImageSync/readImageSync`、`device.displayMetrics`；全部满足才 `preconditions.allPassed=true`；不调用截图 API。 |
| `t2_module_api_single_frame.node.js` | T2 单帧脚本：自检相同前置条件后，执行唯一一次模块级 `accessibilityModule.takeScreenshot()`；await Promise；若 resolve 则校验公开 `.width/.height`、`imageModule.writeImageSync(..., ".png", 100)` 保存 PNG、`imageModule.readImageSync()` 复读、SHA-256、公开 `recycle()`；若 reject 则保存完整错误并退出，不重试。 |
| `run_module_api_single_frame.ps1` | 宿主编排：先核对 Bot.js 版本/APK 哈希（不一致则停止）；T1 前后 ADB 只读快照与 engines.list；T1 门禁满足才 push/运行 T2 一次；拉回结果、pending、元数据（PNG 仅允许拉到仓库外目录）；不重试、不停止/杀进程；生成 `host_summary.json` 等证据。 |
| `evidence/run1/` | 本轮原始证据：T0 引用/版本确认、T1/T2 result、宿主前后快照、MCP 响应、设备 out 列表、脚本哈希等；无 PNG。 |

## 运行

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\d1_single_frame_module_api
& .\run_module_api_single_frame.ps1 -RunName run1
```

- 使用本机 `D:\botjs\verify\mcp.ps1`（含访问 token，禁止打印/提交）与 MCP 客户端名 `probe`；ADB serial `emulator-5554`。
- 设备端目录：`/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/d1_single_frame_module_api/`；PNG 拉取目标为仓库外 `D:\botjs\audit\d1_single_frame_module_api_pulled\run1`（本轮无 PNG）。

## 本轮摘要（2026-12-28）

- **T0 版本确认：PASS**。设备 `org.botjs.app` versionName `1.0.4` / versionCode `10004`，APK 大小与 SHA-256 与上一阶段 T0 完全一致；`t0_reused_reference.json` 引用上一阶段 T0 证据，`t0_version_confirm.json` 记录实时核对。
- **T1：PASS**（`executionId=25`，PID `14790`，`myEngine.id=25`）：`enabled=true`、`service` 非 null、`typeof accessibilityModule.takeScreenshot="function"`、`typeof imageModule.writeImageSync="function"`、`typeof imageModule.readImageSync="function"`、屏幕 `720×1280` portrait；`preconditions.allPassed=true`；MCP `status=finished`、`durationMs=1632`、`engines` 0→0、自然退出。
- **T2：FAIL（唯一一次调用已执行，Promise reject）**（`executionId=26`，PID `14790`，`myEngineId=26`）：
  - 调用入口：模块级 `accessibilityModule.takeScreenshot`；`callCount=1`；`callStartedAt=2026-12-28T11:42:35.602Z`，`callFinishedAt=11:42:35.664Z`，耗时 **62 ms**；返回 Promise `true`；`resolved=false`、`rejected=true`；无同步异常。
  - 完整错误：**`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`**
  - 无图像返回：图像有效性 / PNG 保存 / PNG 复读 / SHA-256 / 运行时 `recycle()` 均 **NOT TESTED**；设备 `out/` 仅两个结果 JSON，无 PNG、无 pending。
  - 自然退出：MCP `status=finished`、原始 `durationMs=1407`、`engines` 0→0、无挂起、无人工停止。
- **T3 资源观察**：`after_t1` vs `after_t2`：VirtualDisplay 11 个 ID `40..50` 不变、PID `2496/2778/2815/5759/14790` 不变、`engines` 0→0、无障碍状态不变；`dumpsys accessibility` 内容无差异；仅记录事实，不作因果推断，无清理。
- **关键系统观察**：Bot.js Bound 服务 `capabilities=41`（未包含 Android `CAPABILITY_CAN_TAKE_SCREENSHOT` 的 128 能力位，与 SecurityException 一致；未修改任何配置，是否进一步调查由架构师决定）。
- **结论**：D1 单帧技术验证未通过（T2 FAIL）；Phase 2B.2 资源管理继续 BLOCKED，Phase 2C 不进入；等待架构师独立审核。

完整报告见 [`reports/phase-2b-2-3-4-d1-module-api-single-frame.md`](../../../../reports/phase-2b-2-3-4-d1-module-api-single-frame.md)。