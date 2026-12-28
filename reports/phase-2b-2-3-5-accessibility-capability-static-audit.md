# Phase 2B.2.3.5 — Bot.js Accessibility Screenshot Capability APK 静态审计报告

- 日期：2026-12-28
- 阶段：Phase 2B.2.3.5（纯只读 APK 能力配置静态审计；**等待架构师独立审核**）
- 本轮结论：**T1 APK 身份 PASS；T2 Manifest / metadata PASS；T3 DEX 静态审计 PASS；T4 只读系统能力核对 PASS；T5 根因分类 = `A / CONFIRMED`**。Bot.js 1.0.4 的 Accessibility Service metadata 缺少 `android:canTakeScreenshot="true"`；运行时 Bot.js `capabilities=41 (0x29)` 不含 Android `CAPABILITY_CAN_TAKE_SCREENSHOT (128)`；AutoJs6 为 `169 (0xA9)` 包含 128。
- 本阶段安全边界：**未调用任何截图 API（模块级 0 次、实例级 0 次）；未修改 APK / Manifest / XML / DEX / 资源；未重打包、签名、安装或覆盖 APK；未修改 Android 无障碍设置或服务；未重启 Bot.js / Android / MuMu / 无障碍服务；未调用 `enableService()` / `requiresService()` / `clearCache()` / `getServiceAsync()` / MediaProjection / ScreenCapturer；未调用 MCP；未修改正式 Provider / `main.node.js` / `platform/device.js`。**
- 代码与证据目录：`tests/screen_provider/accessibility_screenshot_audit/capability_static_audit/`
- 报告路径：`reports/phase-2b-2-3-5-accessibility-capability-static-audit.md`
- 本阶段最终 commit SHA：见交付消息（本报告与脚本、证据同一提交；Git 无法在文件内自引用本次提交哈希）。

---

## 1. 环境与基线

| 项 | 值 | 来源 |
| --- | --- | --- |
| 执行环境 | Windows 本地 PC，PowerShell 7；ADB serial `emulator-5554` | `evidence/run1/adb_devices.txt`、`t1_sdk.txt` |
| 模拟器 / Android | MuMu 模拟器，Android 12 / SDK 32，720×1280 竖屏（15 FPS 保持未改） | `t4_dumpsys_accessibility.txt`、`t1_sdk.txt`、上一阶段基线 |
| 仓库基线 HEAD | `7b80ffff1a028e9cb8678d35128e55c2de37fadd`（Phase 2B.2.3.4 提交，工作区干净） | 执行前 `git status` / `git rev-parse HEAD`；`host_summary.json.baselineHead` |
| 静态审计 APK 副本 | `D:\botjs\audit\org.botjs.app-1.0.4-base.apk`，`199,859,307` bytes，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | `apk_hash.json` |
| 二进制 XML 解码工具 | Python `3.13.16`，`androguard 4.1.4`，`androguard.core.axml.AXMLPrinter` | `t1_python_version.txt`、`t1_androguard_version.txt`、`manifest_service_findings.json.tool` |
| DEX 解析工具 | `androguard 4.1.4`，`androguard.core.dex.DEX` | `service_dex_findings.json.tool` |
| 临时提取目录 | `D:\botjs\audit\capability_static\extracted_run1`（仓库外，仅提取选定条目；不提交 APK/DEX/PNG） | `binary_xml_provenance.json.extraction` |

> 说明：本阶段未运行任何设备端 Node 脚本，因此没有新增 `executionId`、MCP 调用或设备临时目录文件；所有设备访问均为宿主机只读 ADB 命令。

---

## 2. 严格边界核对

| 禁止事项 | 是否发生 | 证据 / 说明 |
| --- | --- | --- |
| 调用 `accessibilityModule.takeScreenshot()` | **否（0 次）** | `host_summary.json.safety.accessibilityModuleTakeScreenshotCalls=0`；脚本无任何截图调用 |
| 调用 `accessibilityInstance.takeScreenshot()` | **否（0 次）** | `host_summary.json.safety.accessibilityInstanceTakeScreenshotCalls=0` |
| 单帧 / 连续 / 并发截图 | **否（0 次）** | `screenshotApiCalls=0`、`singleFrameContinuousOrConcurrentScreenshotRuns=0` |
| 修改 APK / manifest / XML / DEX / 资源 | **否** | 仅 `zipfile` 只读读取；副本与设备 APK 哈希前后一致（`apk_hash.json`、`runtime_capabilities.json.device.apkUnchangedDuringAudit=true`） |
| 重打包、签名、安装或覆盖 APK | **否** | 无 `adb install`、无签名/打包命令；`apkRepackedSignedInstalledOrOverwritten=false` |
| 修改 Android 无障碍设置 / 启停服务 | **否** | 仅执行 `settings get secure ...` 与 `dumpsys accessibility`；原始输出 `t4_*` |
| 重启 Bot.js / Android / MuMu / 无障碍服务 | **否** | 无 `am`/`pm`/`reboot`/`force-stop`/`kill` 命令；`botjsOrAndroidOrMumuRestarted=false` |
| 调用 `enableService()` / `requiresService()` / `clearCache()` / `getServiceAsync()` | **否** | 纯 ADB + 本地静态读取；无 Node 运行时代码执行 |
| 调用 MediaProjection / ScreenCapturer | **否** | `mediaProjectionOrScreenCapturerCalls=0` |
| 修改正式 Provider / `main.node.js` / `platform/device.js` | **否** | `git status` 仅显示本阶段新增目录；`formalProviderOrDeviceOrMainModified=false` |
| 调用 MCP | **否** | `mcpCalls=0`；未读取/调用 `D:\botjs\verify\mcp.ps1` |
| 提交 APK / DEX / PNG / 个人文件 | **否** | 仓库新增文件仅脚本、README、解码 XML 与 JSON 文本证据；`.gitignore` 排除 `*.apk`、`*.png`、`tmp/`；无 DEX/APK/PNG |

---

## 3. T1 — APK 与服务身份（结果：**PASS**）

证据：`evidence/run1/apk_hash.json`、`t1_pm_path.txt`、`t1_dumpsys_package_filtered.txt`、`t1_apk_stat.txt`、`t1_apk_sha256.txt`、`t1_sdk.txt`。

| 项 | 当前设备实测 | 本地审计副本 / 上一阶段期望 | 是否一致 |
| --- | --- | --- | --- |
| package | `org.botjs.app` | `org.botjs.app` | **是** |
| versionName | `1.0.4` | `1.0.4`（Phase 2B.2.3.4 T0） | **是** |
| versionCode | `10004` | `10004`（Phase 2B.2.3.4 T0） | **是** |
| APK 实际路径 | `/data/app/~~grhHZGlcIL6DKAgN6cFMaQ==/org.botjs.app-oxMWFIesF4pTIpTcNk0PJA==/base.apk` | — | — |
| APK 大小 | `199,859,307` bytes | 本地副本 `199,859,307` bytes；上一阶段 `199,859,307` bytes | **是** |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | 本地副本与上一阶段同一 SHA-256 | **是** |
| Android / SDK | Android `12` / SDK `32` | — | 记录 |
| Accessibility Service 完整组件名 | `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` | Manifest 声明一致（见 §4） | **是** |
| 审计期间 APK 是否变化 | 否（T4 再次核对 `apkUnchangedDuringAudit=true`） | — | **是** |
| `identityPass` | **true** | — | **PASS，允许继续 T2/T3/T4** |

> 结论：设备当前安装的 Bot.js 仍是 `1.0.4`（`10004`），APK 大小与 SHA-256 与 Phase 2B.2.3.4 完全一致；没有版本/哈希变化，未触发 BLOCKED。

---

## 4. T2 — Manifest 与 Service Metadata 审计（结果：**PASS**）

证据：`manifest_decoded.xml`、`manifest_service_findings.json`、`accessibility_service_metadata.xml`、`binary_xml_provenance.json`。

### 4.1 提取方式

- 使用 `zipfile` 从本地 APK 副本只读读取 APK 内条目；将 `AndroidManifest.xml`、`resources.arsc`、`res/-N.xml`、`assets/v8/built_in_modules/accessibility.js` 及 `classes*.dex` 提取到仓库外临时目录 `D:\botjs\audit\capability_static\extracted_run1`（清单与 SHA-256 见 `binary_xml_provenance.json.extraction`）；**APK 本身未修改，未提取 APK 到仓库**。
- `AndroidManifest.xml` 与 `res/-N.xml` 是二进制 Android XML，使用 `androguard 4.1.4` 的 `AXMLPrinter` 完整解码，并将解码结果保存为 `manifest_decoded.xml` 与 `accessibility_service_metadata.xml`；不是仅对二进制做字符串搜索。

### 4.2 APK 身份与资源定位

| 项 | 值 |
| --- | --- |
| APK 内 Manifest 路径 | `AndroidManifest.xml`（原始大小 `176,796` bytes） |
| Manifest 原始 SHA-256 | `43ee7c60c40c317089ce027afc1b769c9b941d7a7322233c3d6111f7439e8d83` |
| Manifest 解码文件 | `evidence/run1/manifest_decoded.xml`（SHA-256 `ddebfbfa25f068659549ce1175d1e66d847aac31e0c722f4a07fb4bdf4c4bc6a`） |
| `<service>` 总数 | `22` 个 `<service>` 声明 |
| Accessibility Service 数量 | **`1` 个**（不存在多个无障碍服务声明导致检查错服务的情况） |
| Bot.js 无障碍服务类 | `com.google.android.accessibility.selecttospeak.SelectToSpeakService` |
| 权限 / 导出 / 进程 | `android.permission.BIND_ACCESSIBILITY_SERVICE` / `exported=true` / `:script` |
| metadata 声明 | `<meta-data android:name="android.accessibilityservice" android:resource="@7F140000"/>` |
| 资源 ID | `0x7F140000` |
| 资源名 | `@org.botjs.app:xml/accessibility_service_config` |
| APK 内实际 XML 文件路径 | **`res/-N.xml`**（原始大小 `720` bytes） |
| metadata 原始 SHA-256 | `1cbf669a522583358114919458ca0920ef3c2ca76b4d539f2da60465a4b461e0` |
| metadata 解码文件 | `evidence/run1/accessibility_service_metadata.xml`（SHA-256 `820e1d5b6e8d119976e0a261a07220e02048a86db1c2bf2116648af2f7b8f0f4`） |

### 4.3 Manifest 原始解码片段（Bot.js Accessibility Service）

```xml
<service android:name="com.google.android.accessibility.selecttospeak.SelectToSpeakService" android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE" android:exported="true" android:process=":script">
  <intent-filter>
    <action android:name="android.accessibilityservice.AccessibilityService"/>
    <action android:name="android.intent.action.TTS_SERVICE"/>
  </intent-filter>
  <meta-data android:name="android.accessibilityservice" android:resource="@7F140000"/>
</service>
```

该 `<service>` 通过 `android.accessibilityservice` metadata 指向 `0x7F140000`，由 `resources.arsc` 解析为 `@org.botjs.app:xml/accessibility_service_config`，实际打包文件为 `res/-N.xml`。Manifest 中仅有这一个同时具备 `BIND_ACCESSIBILITY_SERVICE` 权限、accessibility metadata 与 `android.accessibilityservice.AccessibilityService` intent action 的服务。

### 4.4 Metadata XML 原始解码内容（`res/-N.xml`）

```xml
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android" android:description="@7F1100BE" android:accessibilityEventTypes="0xFFFFFFFF" android:accessibilityFeedbackType="0xFFFFFFFF" android:notificationTimeout="0" android:accessibilityFlags="0x0000007A" android:canRetrieveWindowContent="true" android:canRequestEnhancedWebAccessibility="true" android:canRequestFilterKeyEvents="true" android:canPerformGestures="true"/>
```

### 4.5 能力相关属性核对

| 属性 | 值 | 说明 |
| --- | --- | --- |
| `android:canTakeScreenshot` | **缺失（属性不存在）** | `canTakeScreenshotAttributePresent=false`、`canTakeScreenshotValue=null`、`canTakeScreenshotEffective=false` |
| `android:canRetrieveWindowContent` | `true` | 已声明 |
| `android:canRequestEnhancedWebAccessibility` | `true` | 已声明 |
| `android:canRequestFilterKeyEvents` | `true` | 已声明 |
| `android:canPerformGestures` | `true` | 已声明 |
| `android:canRequestTouchExplorationMode` | 缺失 | 未声明 |
| `android:canRequestFingerprintGestures` | 缺失 | 未声明 |
| `android:canControlMagnification` | 缺失 | 未声明 |
| `android:accessibilityFlags` | `0x0000007A` | 原始设定值，后续运行时 DEX 路径只改 `flags` 位 2/4 |

> **T2 结论**：Bot.js 1.0.4 的 Accessibility Service metadata 明确**缺少 `android:canTakeScreenshot="true"`**。这不是“声明为 false”，而是该属性完全不存在；按 Android AccessibilityService 能力解析规则，系统不会为它设置 `CAPABILITY_CAN_TAKE_SCREENSHOT`（128 / `0x80`）。

---

## 5. T3 — DEX 静态代码审计（结果：**PASS**）

证据：`service_dex_findings.json`（完整指令与扫描明细）；脚本只读取 DEX 字节码，**没有在设备或本地执行 APK 代码**。

### 5.1 `SelectToSpeakService` 类与覆盖方法

| 项 | 值 |
| --- | --- |
| 类描述符 | `Lcom/google/android/accessibility/selecttospeak/SelectToSpeakService;` |
| 所在 DEX | `classes3.dex`（SHA-256 `5dda933cd84c9ce11ccbf42ab5413539a30dfae81de5ecfe437f0551391d80e3`） |
| 访问标志 | `public final` |
| 父类 | `Lcom/stardust/view/accessibility/AccessibilityService;` |
| 声明的字段 | 无 |
| 声明的方法 | `<init>()V`、`getRootInActiveWindow()`、`hasCodeString()`、`onCreate()`、`onDestroy()`、`onServiceConnected()` |
| 是否覆盖 `onServiceConnected()` | **是**（`public`，41 条指令） |
| 是否调用 `getServiceInfo()` | **是** |
| 是否调用 `setServiceInfo()` | **是**（全类唯一一处） |
| 是否调用父类 `onServiceConnected()` | **是**（方法末尾 `invoke-super`） |
| 是否访问 `AccessibilityServiceInfo` | **是，仅读写 `flags` 字段** |
| 是否读取/写入 `capabilities` 字段或调用 `setCapabilities` / `getCapabilities` | **否** |
| 是否包含 `takeScreenshot` 或 `canTakeScreenshot` 引用 | **否** |

### 5.2 `onServiceConnected()` 关键指令证据

`classes3.dex` 中 `SelectToSpeakService.onServiceConnected()V` 的关键指令（完整列表见 `service_dex_findings.json.selectToSpeakService.methodEvidence`）：

```text
invoke-virtual   v5, Landroid/accessibilityservice/AccessibilityService;->getServiceInfo()Landroid/accessibilityservice/AccessibilityServiceInfo;
move-result-object v0
iget             v3, v0, Landroid/accessibilityservice/AccessibilityServiceInfo;->flags I
and-int/lit8     v3, v3, -3              # clear bit 2 (stable mode branch)
or-int/lit8      v3, v3, 2               # set bit 2 (non-stable branch)
iput             v3, v0, Landroid/accessibilityservice/AccessibilityServiceInfo;->flags I
...
or-int/lit8      v1, v3, 4               # set bit 4 (gesture observing branch)
and-int/lit8     v1, v3, -5              # clear bit 4 (other branch)
iput             v1, v0, Landroid/accessibilityservice/AccessibilityServiceInfo;->flags I
invoke-virtual   v5, v0, Landroid/accessibilityservice/AccessibilityService;->setServiceInfo(Landroid/accessibilityservice/AccessibilityServiceInfo;)V
...
invoke-super     v5, Lcom/stardust/view/accessibility/AccessibilityService;->onServiceConnected()V
```

结构化结论（`selectToSpeakService.summary`）：

- `overridesOnServiceConnected=true`
- `callsGetServiceInfo=true`
- `callsSetServiceInfo=true`
- `callsSuperOnServiceConnected=true`
- `AccessibilityServiceInfoFieldsRead=["flags"]`
- `AccessibilityServiceInfoFieldsWritten=["flags"]`
- `modifiesCapabilities=false`
- `touchesOnlyFlagsField=true`
- `referencesSetCapabilities=false`
- `referencesTakeScreenshot=false`
- `containsCanTakeScreenshotString=false`

也就是说，DEX 中确实存在一个运行时 `getServiceInfo() → 修改 flags（bits 2/4）→ setServiceInfo()` 路径，但它**没有修改 `AccessibilityServiceInfo` 的 capabilities**，没有把 `128` 能力位加进去；它只是在已有 `ServiceInfo` 上按应用偏好切换 `flags` 的 bit 2 / bit 4。这里不能把“调用了 `setServiceInfo()`”直接当成“覆盖截图能力”，具体指令显示它只读写 `flags`。

### 5.3 全局明文 DEX 扫描结果

对 `classes.dex` 至 `classes14.dex` 共 14 个明文 DEX 先做原始字节预筛（包含关键符号的 `classes3.dex`、`classes6.dex`、`classes8.dex` 进入指令扫描；其余 11 个不包含这些符号，未逐方法解析），结果：

| 扫描符号 | 指令命中数 | 命中位置 / 结论 |
| --- | --- | --- |
| `setServiceInfo` | **1** | 仅 `classes3.dex` `SelectToSpeakService.onServiceConnected()V`（见 §5.2） |
| `takeScreenshot` | **1** | 仅 `classes6.dex` `AccessibilityGlobals$b.invokeSuspend()` 调用 `AccessibilityService.takeScreenshot(I, Executor, TakeScreenshotCallback)` |
| `canTakeScreenshot` | **0** | 明文 DEX 指令与字符串均未命中 |
| `setCapabilities` | **9** | 全部为 `com.sun.mail`（`IMAPProtocol`、`POP3Store`、`Protocol`），与 Android Accessibility 无关；`accessibilitySetCapabilitiesHits=0` |

补充：`dexStringPoolHits.canTakeScreenshot` 为空；`setServiceInfo` 与 `takeScreenshot` 的 DEX 字符串出现位置与上述指令命中一致（完整命中列表见 `service_dex_findings.json.globalReferenceScan.instructionHits`）。

### 5.4 当前模块级 `takeScreenshot()` 是否确实走 Bot.js Service

从 APK 提取的 Node 模块 `assets/v8/built_in_modules/accessibility.js`（SHA-256 `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561`）关键行：

| 位置 | 内容 |
| --- | --- |
| 第 34 行 | `const accessibilityGlobals = $autojs.__internals.accessibilityGlobals;` |
| 第 332–333 行 | `get service()` → `return accessibilityGlobals.getService();` |
| 第 360–365 行 | `requiresService(message = 'accessibility service is not enabled')` → `const service = this.service; ... return service;` |
| 第 823–836 行 | `function takeScreenshot(displayId = 0)` → `const service = accessibilityInternal.requiresService();` → `const bitmap = yield accessibilityGlobals.takeScreenshot(service, displayId);` → `exports.takeScreenshot = takeScreenshot;` |

对应 DEX（`classes6.dex`，SHA-256 `8fd27a1b6b6547d6a682d191eea687754444a40589dfb17bc2189e5f94e0df04`）：

- `AccessibilityGlobals.getService()` 调用 `Lcom/stardust/view/accessibility/AccessibilityService$Companion;->getInstance()Lcom/stardust/view/accessibility/AccessibilityService;`，取得当前绑定的 `AccessibilityService` 实例；
- `AccessibilityGlobals.takeScreenshot(AccessibilityService, int)` 构造 `AccessibilityGlobals$b` 协程；
- `AccessibilityGlobals$b.invokeSuspend()` 直接调用 `Landroid/accessibilityservice/AccessibilityService;->takeScreenshot(I Ljava/util/concurrent/Executor; Landroid/accessibilityservice/AccessibilityService$TakeScreenshotCallback;)V`。

由于 Manifest 中只有一个 Accessibility Service（`org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`），运行时系统 Enabled/Bound 列表里的 Bot.js 服务也是该组件，所以 Node 模块级 `accessibilityModule.takeScreenshot()` 最终调用的就是当前绑定的 Bot.js `SelectToSpeakService` 继承自 `android.accessibilityservice.AccessibilityService` 的 `takeScreenshot` 方法。上一阶段 T2 的 `SecurityException: Services don't have the capability of taking the screenshot.` 正是该 `AccessibilityService.takeScreenshot(...)` 调用被 Android 以能力位不足拒绝的结果。

### 5.5 静态声明 / DEX 运行时配置 / Android Bound 能力的区分

| 层面 | 本阶段证据 | 结论 |
| --- | --- | --- |
| APK Manifest / metadata 静态声明 | `res/-N.xml` 解码：无 `android:canTakeScreenshot` | 静态未声明截图能力 |
| DEX 运行时服务配置 | `SelectToSpeakService.onServiceConnected()` 只读写 `flags`，不触碰 capabilities | 没有发现运行时增加截图能力的路径 |
| Android 实际 Bound Service 能力 | `dumpsys accessibility`：Bot.js `capabilities=41`（`0x29`），无 128 | 与静态未声明一致 |

**限制（必须保留）**：`SelectToSpeakService` 的父类 `com.stardust.view.accessibility.AccessibilityService` 未在明文 `classes*.dex` 中定义；APK 内的 `assets/baiduprotect1.jar`–`baiduprotect10.jar` 为非 ZIP 的加密保护载荷（样本头 `bd68...`），本阶段未解密或反编译这些保护载荷，因此父类实现未逐条静态审计。该限制不影响对根因 A 的确认：Manifest 指向的 metadata XML 明确缺少 `android:canTakeScreenshot="true"`，运行时 `capabilities=41` 不含 128，且唯一明文 `setServiceInfo()` 路径只读写 `flags`，不写 capabilities。

---

## 6. T4 — 只读 Android 运行状态核对（结果：**PASS**）

证据：`runtime_capabilities.json`、`t4_dumpsys_accessibility.txt`、`t4_dumpsys_package_org.botjs.app.txt`、`t4_pm_path.txt`、`t4_apk_stat.txt`、`t4_apk_sha256.txt`、`t4_enabled_accessibility_services.txt`、`t4_accessibility_enabled.txt`。

### 6.1 设置与启用状态

- `settings get secure accessibility_enabled` → **`1`**
- `settings get secure enabled_accessibility_services` →
  `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher`
- `dumpsys accessibility` Enabled services：上述两个组件同时存在。
- `Bound services` 中两个服务同时 Bound（原始行摘录）：

```text
Bound services:{Service[label=AutoJs6, feedbackType[FEEDBACK_SPOKEN, FEEDBACK_HAPTIC, FEEDBACK_AUDIBLE, FEEDBACK_VISUAL, FEEDBACK_GENERIC, FEEDBACK_BRAILLE], capabilities=169, eventTypes=TYPES_ALL_MASK, notificationTimeout=0, requestA11yBtn=false], 
                Service[label=Bot.js, feedbackType[FEEDBACK_SPOKEN, FEEDBACK_HAPTIC, FEEDBACK_AUDIBLE, FEEDBACK_VISUAL, FEEDBACK_GENERIC, FEEDBACK_BRAILLE], capabilities=41, eventTypes=TYPES_ALL_MASK, notificationTimeout=0, requestA11yBtn=false]}
Enabled services:{{org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService}, {org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher}}
```

### 6.2 能力位对比

| 服务 | Bound | capabilities（十进制） | 十六进制 | 二进制（低 8 位） | 是否包含 128 / `CAPABILITY_CAN_TAKE_SCREENSHOT` |
| --- | --- | --- | --- | --- | --- |
| AutoJs6 | 是 | `169` | `0xA9` | `0b10101001` | **是**（169 = 128+32+8+1） |
| Bot.js | 是 | `41` | `0x29` | `0b00101001` | **否**（41 = 32+8+1，缺少 128） |

位名解析（按 Android `AccessibilityServiceInfo` 位定义）：

- `41` = `CAPABILITY_CAN_RETRIEVE_WINDOW_CONTENT (1)` + `CAPABILITY_CAN_REQUEST_FILTER_KEY_EVENTS (8)` + `CAPABILITY_CAN_PERFORM_GESTURES (32)`
- `169` = 上述 41 再加上 `CAPABILITY_CAN_TAKE_SCREENSHOT (128)`

### 6.3 静态声明与运行时一致性

- `manifest_service_findings.metadata.canTakeScreenshotAttributePresent=false`、`canTakeScreenshotEffective=false`
- `runtime_capabilities.botjs.hasScreenshotCapability128=false`
- `runtime_capabilities.staticComparison.screenshotCapabilityConsistentBetweenStaticMetadataAndRuntime=true`
- 审计期间设备 APK 路径、大小 `199,859,307` bytes、SHA-256 `07e947...` 均未变化（`apkUnchangedDuringAudit=true`）。

> **T4 结论**：Bot.js 当前仍是 `capabilities=41`，AutoJs6 仍为 `capabilities=169` 且包含 128；APK metadata 静态声明与 Android 实际 Bound Service 能力在“截图能力位缺失”这一点上完全一致。未修改任何设置或服务。

---

## 7. T5 — 根因分类

| 分类 | 判定 | 依据 |
| --- | --- | --- |
| **A. Bot.js APK 的 Service metadata 缺少 `android:canTakeScreenshot="true"`** | **CONFIRMED** | `res/-N.xml`（`0x7F140000` / `@org.botjs.app:xml/accessibility_service_config`）二进制 XML 解码后无该属性；运行时 Bot.js `capabilities=41` 不含 128；DEX 无运行时添加 capabilities 的路径 |
| B. Metadata 已声明，但运行时 `ServiceInfo` 被其他代码覆盖或改变 | **不成立** | Metadata 根本没有声明 `canTakeScreenshot`，不具备“已声明后被覆盖”的前提；唯一的明文 `setServiceInfo()` 路径只读写 `AccessibilityServiceInfo.flags`，不读写 capabilities、不调用 `setCapabilities` |
| C. APK 声明正确，但 Android 系统绑定后仍未授予能力 | **不成立** | Metadata 未声明 `canTakeScreenshot`，不属于“声明正确但系统未授予” |
| D. 当前证据不足，无法判断 | **不成立** | Manifest/metadata 静态声明、DEX 运行时配置、Android 运行态 `dumpsys accessibility` 三方证据互相印证，足以确认 A |

### 7.1 根因结论

**根因分类：`A / CONFIRMED`。**

Bot.js 1.0.4 APK 的 Accessibility Service metadata（`res/-N.xml`，资源名 `@org.botjs.app:xml/accessibility_service_config`）没有声明 `android:canTakeScreenshot="true"`。因此 Android 在绑定 `SelectToSpeakService` 时生成的 `AccessibilityServiceInfo.capabilities` 为 `41`（`0x29`），不包含 `CAPABILITY_CAN_TAKE_SCREENSHOT`（128 / `0x80`）。Node 模块级 `accessibilityModule.takeScreenshot()` 最终走 `AccessibilityGlobals$b.invokeSuspend()` → `AccessibilityService.takeScreenshot(...)`，被系统以 `SecurityException: Services don't have the capability of taking the screenshot.` 拒绝，和 metadata 缺少声明、运行时缺少 128 能力位完全一致。

### 7.2 修复方向与阶段边界

- 若架构师决定继续推进 D1，需要由 Bot.js 维护方在其 Accessibility Service metadata XML（对应 `res/-N.xml` / `android.accessibilityservice` metadata 源文件）中补充 `android:canTakeScreenshot="true"`，重新打包、签名并发布新版本 APK；随后由架构师审核并批准安装/验证。
- **本阶段不修改 APK、不重打包、不安装、不修改无障碍设置、不重试任何截图 API。** Agent 不应自行修改或重装 APK，也不应在当前 APK 上继续调用截图 API。
- 当前 D1 仍**不可用**，不能接入正式 Screen Provider；Phase 2B.2 资源管理继续 **BLOCKED**，Phase 2C 继续 **NOT APPROVED**。
- 补充说明：即使维护方补充声明并发布新 APK，也仍需在目标设备上重新执行能力与单帧验证；本阶段只确认当前 1.0.4 APK 的根因，不代表新 APK 或连续截图、吞吐、资源管理已经验证。

---

## 8. 验收标准核对

| 验收项 | 要求 | 本轮结果 | 证据 |
| --- | --- | --- | --- |
| T1 APK 身份 | 版本/哈希与 Phase 2B.2.3.4 一致 | **PASS** | `apk_hash.json`、`t1_*` |
| T2 Manifest / metadata | 有完整证据 | **PASS** | `manifest_decoded.xml`、`manifest_service_findings.json`、`accessibility_service_metadata.xml`、`binary_xml_provenance.json` |
| T3 DEX | 有具体类名、方法和代码证据 | **PASS** | `service_dex_findings.json`（`SelectToSpeakService`、`AccessibilityGlobals$b` 指令级证据） |
| T4 系统能力 | 有只读原始证据 | **PASS** | `runtime_capabilities.json`、`t4_dumpsys_accessibility.txt`、`t4_dumpsys_package_org.botjs.app.txt`、settings 原始文件 |
| T5 根因分类 | 明确标记 CONFIRMED / LIKELY / UNKNOWN | **A / CONFIRMED** | `root_cause_classification.json`、§7 |
| 安全边界 | 无设置修改、无截图调用、无重启、无安装 | **PASS** | `host_summary.json.safety`、§2；截图调用 0 次，MCP 调用 0 次 |

---

## 9. 错误、风险与未验证项

1. **父类保护载荷限制**：`com.stardust.view.accessibility.AccessibilityService` 未出现在明文 `classes*.dex`；`assets/baiduprotect*.jar` 为非 ZIP 加密载荷，本阶段未解密或反编译，父类实现未逐条审计。已通过 metadata 与运行时证据确认 A，不将父类未审计误报为 D。
2. **未验证修复后行为**：本阶段未修改 APK，未安装新版本，未重试 `accessibilityModule.takeScreenshot()`；补充 `android:canTakeScreenshot="true"` 后的实际截图结果、PNG 保存/复读、`Image.recycle()`、连续截图、60 秒吞吐和资源管理全部仍为 **NOT TESTED**。
3. **未验证其他 Android 版本/设备**：只在 MuMu Android 12 / SDK 32 只读核对；其他版本、设备厂商对能力的授予行为未测试。
4. **AutoJs6 的 128 能力位只是旁证**：AutoJs6 是另一个包/服务，`capabilities=169` 证明当前 Android 12 环境能够授予无障碍截图能力，但不能替代 Bot.js 自身的 metadata 声明；Bot.js 模块路径使用 Bot.js 自己的绑定服务。
5. **未调用任何截图 API**：本阶段 `accessibilityModule.takeScreenshot()` 调用次数 **0**，`accessibilityInstance.takeScreenshot()` 调用次数 **0**；这是任务书要求的纯只读审计，不是截图能力通过。
6. **脚本复现依赖本机环境**：`audit_capability.ps1` 使用本机 ADB 路径、serial `emulator-5554`、本地 APK 审计副本和 Python `androguard 4.1.4`；换设备/换 APK 时需按 T1 身份门禁重新核对。

---

## 10. 最终结论

**Phase 2B.2.3.5 纯只读静态审计完成，根因分类为 `A / CONFIRMED`：Bot.js 1.0.4 APK 的 Accessibility Service metadata 缺少 `android:canTakeScreenshot="true"`，导致 Android 运行态 `capabilities=41` 不含截图能力位 128，进而使 `accessibilityModule.takeScreenshot()` 被系统以 `SecurityException` 拒绝。**

本阶段未调用任何截图 API（调用次数 0），未修改 APK/设置/服务/正式代码，未重装或重启任何进程。等待架构师独立审核；在架构师批准并由 Bot.js 维护方发布修正版 APK 之前，D1 继续不可用，Phase 2B.2 资源管理继续 **BLOCKED**，Phase 2C 继续 **NOT APPROVED**。

---

## 11. 交付文件与证据索引

全部位于 `tests/screen_provider/accessibility_screenshot_audit/capability_static_audit/`：

| 文件 | 说明 |
| --- | --- |
| `README.md` | 目录说明、边界、运行方式、摘要 |
| `.gitignore` | 排除 `tmp/`、`*.apk`、`*.png`、`evidence/**/*.png` |
| `audit_capability.ps1` | 只读宿主编排与 T1/T4 采集、汇总；SHA-256 见 `evidence/run1/script_hashes.txt` |
| `audit_apk_capability.py` | APK 二进制 XML / DEX 静态审计；SHA-256 见 `evidence/run1/script_hashes.txt` |
| `evidence/run1/manifest_decoded.xml` | 完整解码 Manifest |
| `evidence/run1/accessibility_service_metadata.xml` | 解码后的 `res/-N.xml` metadata XML |
| `evidence/run1/manifest_service_findings.json` | Manifest 服务清单、Bot.js 服务片段、metadata 属性与资源映射 |
| `evidence/run1/binary_xml_provenance.json` | 提取目录、原始/解码哈希、工具版本 |
| `evidence/run1/service_dex_findings.json` | `SelectToSpeakService` / `AccessibilityGlobals` 指令级 DEX 审计与全局引用扫描 |
| `evidence/run1/runtime_capabilities.json` | 只读运行态能力位、settings、静态/运行时一致性 |
| `evidence/run1/root_cause_classification.json` | 根因 `A / CONFIRMED`、排除项与限制 |
| `evidence/run1/apk_hash.json` | 设备/本地 APK 身份核对 |
| `evidence/run1/host_summary.json` | 阶段安全标志、结果、文件清单、脚本哈希 |
| `evidence/run1/t1_*` / `t4_*` | 原始 ADB 只读输出（版本、路径、APK 大小/SHA-256、package dump、accessibility dump、settings） |
| `evidence/run1/static_audit_stdout.txt`、`script_hashes.txt` | 静态审计控制台摘要与脚本 SHA-256 |

### 复现命令

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\capability_static_audit
& .\audit_capability.ps1 -RunName run1
```

脚本默认使用 ADB `C:\Program Files\Netease\MuMu\nx_main\adb.exe`、serial `emulator-5554`、本地 APK 副本 `D:\botjs\audit\org.botjs.app-1.0.4-base.apk`，临时提取到 `D:\botjs\audit\capability_static\extracted_run1`（仓库外）。