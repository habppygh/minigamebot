# Bot.js Upstream Report — MediaProjection Native Lifecycle Defects

本目录只存放 **Phase 2B.2.4 上游缺陷报告准备材料**，用于向 Bot.js 官方维护方提交问题；不包含 APK、DEX、PNG、个人文件、令牌或修复代码。

- 完整技术报告：[`reports/phase-2b-2-4-media-projection-native-lifecycle-remediation.md`](../../../../reports/phase-2b-2-4-media-projection-native-lifecycle-remediation.md)
- 阶段性质：只读证据复核与报告整理；不修改 MiniGameBot 正式代码，不修改 Bot.js APK，不执行新的设备实验。
- 当前状态：Phase 2B.2 资源管理 **BLOCKED**；Phase 2C **NOT APPROVED**；D1 Accessibility Screenshot 暂停，等待 Bot.js 官方回复。

## 可提交给官方的摘要

**标题：Bot.js 1.0.4 MediaProjection lifecycle defects: VirtualDisplay leak and uncancellable `nextImage()` wait**

**环境**：MuMu 模拟器 / Android 12（SDK 32）/ 720×1280 竖屏 / Bot.js 1.0.4（versionCode 10004）/ Node.js v16.14.0。

**APK**：`org.botjs.app` 1.0.4，大小 `199,859,307` bytes，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`。

**缺陷 A：`VirtualDisplay` 未被保存和释放**

- `NativeMediaProjection.initVirtualDisplay()` 调用 `MediaProjection.createVirtualDisplay("org.autojs.screen_capture", ...)` 后丢弃返回值，没有写入 `virtualDisplay` 字段；全类只有 `stop()` 写入 `null`，没有非空赋值。
- `NativeMediaProjection.stop()` 中的 `VirtualDisplay.release()` 位于 `if (virtualDisplay != null)` 之后；字段始终为 `null`，因此 release 不可达。
- 真机表现：每个有效截图会话新增 1 个 `org.autojs.screen_capture` DisplayDeviceInfo 条目（单次测试 ID 10/11/12；10 轮测试从 0 增至 10，ID 40..49），Provider 回到 IDLE 且引擎退出后 0/5/30 秒仍保留。

**缺陷 B：`ScreenCapturer.nextImage()` 等待无法取消**

- `nextImage()` 创建 `new Promise((resolve) => ...)`，没有 reject、超时或取消入口；listener 只有在取到图像后才移除自身并调用 `$autojs.cancelKeepRunning(id)`。
- `ScreenCapturer.stop()` 不清理 pending 的 `image_available` listener、不取消 keep-running token、不 settle pending Promise。
- 真机表现：等待期间调用 `stop()` 后，1s/5s/30s 三个观测点底层 `nextImage()` 仍未 settle；Provider 可回到 IDLE，但脚本引擎保持 `running`，需宿主人工回收测试执行。

**请求**：分别修复两个独立缺陷，并按下述验收标准发布验证版本；修复 A 不替代 B，修复 B 不自动释放 VirtualDisplay。详见完整报告第 7–9 节。

## 证据入口（均为仓库内历史证据）

- `tests/screen_provider/native_lifecycle_audit/evidence/static_audit_1.0.4.json`
- `tests/screen_provider/native_lifecycle_audit/evidence/readonly_device_state.json`
- `tests/screen_provider/resource_audit/evidence/single_run3/`、`single_run4/`、`single_run5/`
- `tests/screen_provider/resource_audit/evidence/wave10_session/`
- `tests/screen_provider/resource_audit/evidence/t5_normal_control/`
- `tests/screen_provider/resource_audit/evidence/t5_pending_control/`
- `reports/phase-2b-2-1-resource-lifecycle-audit.md`
- `reports/phase-2b-2-2-botjs-native-lifecycle.md`

## 边界

- 本目录不复制 APK、DEX、PNG、个人文件或敏感凭据。
- 本阶段未启动任何 MediaProjection / ScreenCapturer 会话，未调用 MCP，未新增 VirtualDisplay，未修改正式代码或设备状态。
- 不把进程崩溃直接归因于 VirtualDisplay 累积；该因果关系仍为未确认事项。