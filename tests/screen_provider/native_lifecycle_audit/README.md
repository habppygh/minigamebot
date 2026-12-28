# Phase 2B.2.2 — Bot.js 1.0.4 原生生命周期只读审计

本目录是 **只读调查** 的证据与脚本，不包含修复代码：

- 不修改 `platform/screen-provider.js`、`main.node.js`、Bot.js APK 或 MCP 配置；
- 不启动新的截图/授权会话，不点击系统弹窗，不调用 `engines.stopAll()`，不杀进程；
- 不提交 APK 文件本体，也不把第三方 APK 源码全文落盘入库。

## 文件

- `audit_botjs_apk.py`：读取本地拉取的 `org.botjs.app` 1.0.4 `base.apk`（只读），校验 SHA256，静态读取 `assets/v8/built_in_modules/media_projection.js`、类型声明 `libautojs9.d.ts`、`api_index.json`、`accessibility.js`，并用 `androguard` 离线读取 `classes6.dex` 的 `NativeMediaProjection` 字节码与字段引用。
- `collect_readonly_device_state.ps1`：仅通过 ADB 执行 `dumpsys package`、`pm path`、`dumpsys display`、`ps -A`、`stat`、`sha256sum` 等只读查询，记录当前设备状态。
- `evidence/static_audit_1.0.4.json`：`audit_botjs_apk.py` 的输出证据（哈希、关键 JS 方法片段、DEX 字节码/字段访问与检查结果）。
- `evidence/static_audit_1.0.4.log`：上述脚本本次运行的原始 stdout/stderr 日志。
- `evidence/readonly_device_state.json`：`collect_readonly_device_state.ps1` 的只读设备快照。

完整分析见 [`reports/phase-2b-2-2-botjs-native-lifecycle.md`](../../../reports/phase-2b-2-2-botjs-native-lifecycle.md)。

## 复现命令（宿主机 PowerShell）

```powershell
# 1) 先只读拉取已安装 APK 到仓库外临时分析路径（不得提交 APK）
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
& $adb -s emulator-5554 shell "pm path org.botjs.app"
# 按实际输出路径 pull 到 D:\botjs\audit\org.botjs.app-1.0.4-base.apk
# 期望 SHA256: 07E947D7AE2A22226842E316E29D9962AFD031A725EE211BD527DED74E974175

# 2) 只读静态审计（需要本地 Python 3 + androguard；androguard 仅用于离线分析，不是项目运行时依赖）
python D:\MiniGameBot\tests\screen_provider\native_lifecycle_audit\audit_botjs_apk.py `
  --apk D:\botjs\audit\org.botjs.app-1.0.4-base.apk `
  --out D:\MiniGameBot\tests\screen_provider\native_lifecycle_audit\evidence\static_audit_1.0.4.json

# 3) 只读设备快照（不发起截图授权/采集）
& D:\MiniGameBot\tests\screen_provider\native_lifecycle_audit\collect_readonly_device_state.ps1
```

## 结论速览

1. **已定位 Bot.js 1.0.4 的具体实现缺陷（静态字节码证据）**：`NativeMediaProjection.initVirtualDisplay()` 调用 `MediaProjection.createVirtualDisplay("org.autojs.screen_capture", ...)` 后丢弃返回值，没有写入 `virtualDisplay` 字段。该类对 `virtualDisplay` 只有读取（`iget-object`）和 `stop()` 中写入 `null` 的 `iput-object`，没有任何非空赋值。
2. `NativeMediaProjection.stop()` 的字节码确实包含 `VirtualDisplay.release()`，但被 `if (virtualDisplay != null)` 判空保护；字段始终为 `null`，所以 `release()` 永远不执行。实际只执行 `imageReader.close()`、`mediaProjection.stop()`、释放 latestImage 与清空监听。
3. `ScreenCapturer.nextImage()` 只创建 `new Promise((resolve) => ...)`，没有 reject/取消/超时；`stop()` 不清除监听、不触发 `image_available`、不 settle Promise；因此等待中 `stop()` 后底层 `nextImage()` 永久 pending，`$autojs.keepRunning()` 保持引擎不退出。当前已验证公开 API 无法取消等待中的 `nextImage()`。
4. 因未找到**有效**的公开释放 API（`stop()` 是唯一公开释放入口，但其内部 `VirtualDisplay.release()` 为不可达代码），按 Phase 2B.2.2 任务书规则**未执行猜测性/危险实验，也未启动新的设备会话**；历史 Phase 2B.2.1 的 3+ 次 `single_run` 已记录 0/5/30 秒持久保留证据。当前设备只读快照仍见 11 个 `org.autojs.screen_capture` 虚拟显示条目（Display ID `40..50`），与静态结论一致。

## 公开 API 之外的评估对象

- `accessibility.takeScreenshot(displayId = 0): Promise<Image>` 存在于同版本 1.0.4 的类型声明与 `assets/v8/built_in_modules/accessibility.js`（Android 11+，依赖无障碍服务；不使用 VirtualDisplay/MediaProjection）。本阶段**只记录其存在，不切换实现、不改 Provider**，留作方案 D 评估输入。