# Phase 2B.2.3.5 — Bot.js Accessibility Screenshot Capability APK 静态审计

本目录是 Phase 2B.2.3.5 的纯只读 APK 能力配置审计脚本与原始证据，**不调用任何截图 API、不修改 APK/Manifest/Metadata/DEX/资源、不修改 Android 无障碍设置或服务、不重启进程、不重装 APK、不调用 MediaProjection/ScreenCapturer/MCP**。

**本轮结论：T1 APK 身份 PASS；T2 Manifest/Metadata PASS；T3 DEX 静态审计 PASS；T4 只读系统能力 PASS；T5 根因分类 = `A / CONFIRMED`：Bot.js 1.0.4 APK 的 Accessibility Service metadata（资源 `0x7F140000`，`@org.botjs.app:xml/accessibility_service_config`，APK 内 `res/-N.xml`）缺少 `android:canTakeScreenshot="true"`。运行时 Bot.js `capabilities=41`（`0x29`）不含截图位 128；AutoJs6 为 `169`（`0xA9`）包含 128。`accessibilityModule.takeScreenshot()` / `accessibilityInstance.takeScreenshot()` 实际调用次数均为 0。**

完整报告见 [`reports/phase-2b-2-3-5-accessibility-capability-static-audit.md`](../../../../reports/phase-2b-2-3-5-accessibility-capability-static-audit.md)。

## 边界与安全声明

- 本阶段是纯只读审计；无截图 API 调用（模块级/实例级均为 0 次），无单帧/连续/并发截图。
- ADB 仅执行只读命令：`devices`、`getprop`、`pm path`、`dumpsys package`、`stat`、`sha256sum`、`settings get`、`dumpsys accessibility`；没有 `settings put`、`am/pm`、`force-stop`、`screencap`、`input`。
- 不修改 APK，不重打包/签名/安装/覆盖；不重启 Bot.js/Android/MuMu/无障碍服务；不调用 `enableService()`、`requiresService()`、`clearCache()`、`getServiceAsync()`；不调用 MediaProjection 或 ScreenCapturer；不修改正式 `platform/screen-provider.js`、`main.node.js`、`platform/device.js`。
- 本地 APK 审计副本与设备安装 APK 的大小/SHA-256 已核对一致；仅将选定条目提取到仓库外临时目录（默认 `D:\botjs\audit\capability_static\extracted_run1`），不向仓库复制 APK、DEX 或 PNG。
- 二进制 Android XML 使用 `androguard 4.1.4` 的 `AXMLPrinter` 解码，不是二进制字符串搜索；DEX 使用 `androguard 4.1.4` 解析。

## 文件

| 文件 | 作用 |
| --- | --- |
| `audit_capability.ps1` | 宿主编排：T1 只读核对设备 APK/版本/哈希；调用 Python 静态审计；T4 只读采集 settings/`dumpsys accessibility`/`dumpsys package`/APK 哈希；生成 `apk_hash.json`、`runtime_capabilities.json`、`host_summary.json`。 |
| `audit_apk_capability.py` | 静态审计：读取本地 APK；提取选定条目到仓库外临时目录；用 `AXMLPrinter` 解码 Manifest 与 metadata XML；用 `DEX` 审计 `SelectToSpeakService`、`AccessibilityGlobals` 与全局能力相关引用；生成 `manifest_service_findings.json`、`binary_xml_provenance.json`、`service_dex_findings.json`、`root_cause_classification.json`。 |
| `evidence/run1/` | 本轮完整原始证据与汇总 JSON/XML；无 APK/DEX/PNG。 |

## 运行

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\capability_static_audit
& .\audit_capability.ps1 -RunName run1
```

- 依赖：PowerShell 7、Python 3.13.16、`androguard 4.1.4`（`AXMLPrinter`/`DEX`）、ADB `C:\Program Files\Netease\MuMu\nx_main\adb.exe`、serial `emulator-5554`。
- 默认 APK 审计副本：`D:\botjs\audit\org.botjs.app-1.0.4-base.apk`（199,859,307 bytes，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`）。
- 若设备 APK 版本/大小/哈希与 Phase 2B.2.3.4 不一致，脚本写入 `blocked.json` 并退出，不套用旧静态证据。

## 本轮关键证据（`evidence/run1/`）

- `apk_hash.json`：设备 APK 路径、大小、SHA-256 与本地副本/上一阶段一致，`identityPass=true`。
- `manifest_decoded.xml`：完整解码 Manifest；`manifest_service_findings.json` 含 Bot.js `<service>` 原始片段、`accessibilityServicesCount=1`、metadata 资源映射。
- `accessibility_service_metadata.xml`：解码后的 metadata XML，`android:canTakeScreenshot` 缺失；`android:canRetrieveWindowContent`/`android:canRequestEnhancedWebAccessibility`/`android:canRequestFilterKeyEvents`/`android:canPerformGestures` 为 `true`。
- `service_dex_findings.json`：`SelectToSpeakService` 覆盖 `onServiceConnected()`，读取/写入 `AccessibilityServiceInfo.flags`（bits 2/4），调用 `setServiceInfo()`，不修改 capabilities；全局明文 DEX 仅 1 处 `setServiceInfo`（上述方法）与 1 处 `takeScreenshot`（`AccessibilityGlobals$b.invokeSuspend`）；`canTakeScreenshot` 字符串/引用 0 处。
- `runtime_capabilities.json`：`accessibility_enabled=1`，Bot.js 与 AutoJs6 同时 Enabled/Bound；Bot.js `capabilities=41 (0x29)`，不含 128；AutoJs6 `capabilities=169 (0xA9)`，包含 128；静态与运行时截图能力位一致。
- `root_cause_classification.json`：根因 `A / CONFIRMED`；B/C/D 排除说明与父类保护载荷限制。

## 限制与未验证项

- `SelectToSpeakService` 的父类 `com.stardust.view.accessibility.AccessibilityService` 未出现在明文 `classes*.dex` 中；APK 内 `assets/baiduprotect*.jar` 为非 ZIP 的加密保护载荷，本阶段未解密/反编译，因此父类实现未逐条审计。该限制不改变根因 A：metadata XML 明确缺少 `android:canTakeScreenshot="true"`，且运行时 `capabilities=41` 与未声明 128 一致。
- 本阶段未修改 APK/设置，未重装，未重试任何截图 API；D1 是否可用仍需 Bot.js 维护方发布包含 `android:canTakeScreenshot="true"` 的新 APK 后，由架构师批准再验证。当前 D1 仍**不可用**。

## 子阶段状态

- Phase 2B.2.3.4：报告与执行证据审核通过，T2 实际截图 FAIL；调用 1 次被 `SecurityException` 拒绝。
- Phase 2B.2.3.5：本轮纯只读静态审计完成，根因 `A / CONFIRMED`；等待架构师独立审核。
- Phase 2B.2 资源管理：继续 **BLOCKED**；Phase 2C：继续 **NOT APPROVED**。