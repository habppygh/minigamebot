# Phase 2B.2.3.3 — D1 单帧 Accessibility Screenshot 最小验证报告

- 日期：2026-12-28
- 阶段：Phase 2B.2.3.3（架构师已 APPROVED；Phase 2B.2.3.2 保持 PASS；Phase 2B.2 资源管理保持 **BLOCKED**；Phase 2C 保持 **NOT APPROVED**）
- 本轮结论：**BLOCKED** —— T0 静态审计 PASS；T1 只读预检因任务书前置条件 `typeof accessibilityInstance.takeScreenshot === 'function'` 不成立而阻断；**T2 单帧截图脚本未运行，唯一一次 `accessibilityInstance.takeScreenshot()` 调用未执行（调用次数 = 0）**。D1 图像有效性 / PNG 保存 / PNG 复读 / SHA-256 / 图像运行时释放全部 **NOT TESTED**。
- 代码与证据目录：`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/`
- 本阶段最终 commit SHA：见交付消息（本报告与脚本、原始证据同一提交；Git 无法在文件内自引用本次提交哈希）。

---

## 1. 环境信息

| 项 | 值 | 来源 |
| --- | --- | --- |
| 执行环境 | Windows 本地 PC，PowerShell 7；ADB serial `emulator-5554` | `evidence/run1/adb_devices.txt`；宿主记录 |
| 模拟器 / Android | MuMu 模拟器，Android 12 / SDK 32，720×1280 竖屏，density 320，15 FPS 保持未改 | 上一阶段结论 + 本轮 `device.displayMetrics` 与 `dumpsys display` 原始行 |
| Bot.js | 1.0.4（APK `org.botjs.app-1.0.4-base.apk`，size 199,859,307 bytes，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`） | T0 临时 APK 副本哈希（`t0_static_audit.json.files.apkCopy`） |
| Node 运行时 | v16.14.0；`Pluto.js v8`；`autojspro` `Pro 9.3.11-0` | `t1_preflight.result.json.runtime` |
| Bot.js 进程 | `org.botjs.app:script` PID `14790`（主进程 `2496`；`:inputmethod` `2778`；`:remote` `2815`） | 宿主 `before_t1_ps.txt` / `after_t1_ps.txt`（T1 前后一致） |
| AutoJs6 进程 | `org.autojs.autojs6` PID `5759` | 同上 |
| 无障碍服务 | Bot.js `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`；AutoJs6 `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher` | 宿主 `before_t1_*` / `after_t1_*` 原始采集 |
| 仓库基线 HEAD | `09c1109fa0ec0260dc4eb1e05f7f34c92c40470f`（工作区干净） | 执行前 `git rev-parse HEAD` |

> 说明：T0 使用 APK 副本解压到临时目录 `D:\botjs\audit\d1_static\` 的 `accessibility.js`、`image.js`、`libautojs9.d.ts` 与 androguard 输出的 `dex_evidence.json`；这些临时源文件不在仓库、未修改 APK。仓库证据只保存哈希、行号、片段与 DEX 指令摘录。

---

## 2. 严格边界核对

| 禁止事项 | 是否发生 | 证据 |
| --- | --- | --- |
| 调用 `accessibility.takeScreenshot()` / `accessibilityInstance.takeScreenshot()` | **否（0 次）** | `host_summary.json.t2.attempted=false`、`t2.mcpStatus="NOT_RUN"`、`t2.screenshotCallCount=0`；T1 脚本只读取 `typeof`，不调用；T2 脚本未 push、未运行 |
| 调用 MediaProjection / `requestScreenCapture()` / `ScreenCapturer` | 否 | T1 脚本安全标志全 false；T1 宿主未调用；T2 未运行 |
| 调用 `enableService()` / `requiresService()` / `clearCache()` / `getServiceAsync()` | 否（脚本侧） | `t1_preflight.result.json.safety` 全 false；仅 T1 读取实例 getter；`requiresService` 只存在于 `accessibility.js` 源码静态引用中 |
| 使用 ADB 修改 Android 设置 | 否 | 仅 `settings get`（宿主只读）与只读 `dumpsys`/`ps`；无 `settings put` |
| 开启/关闭/重启任何无障碍服务 | 否 | 无相关命令/调用 |
| 重启 Bot.js / Android / MuMu 模拟器 | 否 | 进程 PID 前后一致（2496/2778/2815/5759/14790） |
| 杀进程、`engines.stop()` / `engines.stopAll()`、人工停止脚本 | 否 | 宿主未调用 stop/stopAll；T1 自然退出；`engines.list` 前后 count=0 |
| 循环/连续/并发截图、60 秒吞吐测试 | 否 | 截图调用次数 0 |
| 使用 root 截图或 ADB `screencap` 作为 D1 证据 | 否 | 宿主脚本无 `screencap`；无截图文件 |
| 将 PNG 原始图像提交 GitHub | 否 | 本阶段无 PNG 生成；`.gitignore` 排除 `out/`、`*.png`、`evidence/**/*.png`；设备端 d1 目录仅 T1 脚本与 T1 文本产物 |
| 修改正式 Provider / `main.node.js` / `platform/device.js` / APK / MCP 配置 | 否 | `git status` 仅新增本阶段目录与报告/README 更新 |
| 修改历史报告/历史原始证据 | 否 | 仅新增目录与报告；未修改 2B.2.3.1/2.2.3.2 文件 |

---

## 3. T0 — 调用前静态审计（结果：**PASS**）

T0 由宿主 Node 脚本 `t0_static_audit.js` 在本地运行（不连接设备、不调用截图）。结果文件：
`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/evidence/run1/t0_static_audit.json`
（`startedAt=2026-12-28T09:18:01.757Z`，`finishedAt=2026-12-28T09:18:02.437Z`，12 项检查全部 `pass=true`，`errors=[]`）。

### 3.1 静态文件与哈希

| 文件 | 资产路径 | 大小（bytes） | SHA-256 |
| --- | --- | ---: | --- |
| APK 副本 | `D:\botjs\audit\org.botjs.app-1.0.4-base.apk` | 199,859,307 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` |
| `accessibility.js` | `assets/v8/built_in_modules/accessibility.js` | 42,450 | `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561` |
| `image.js` | `assets/v8/built_in_modules/image.js` | 61,286 | `e3224b4eacd442ceeef5355a45227e906d18aefadd3d6aa371c0ad65e4ecf6bb` |
| `libautojs9.d.ts` | `libautojs9.d.ts` | 579,417 | `fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab` |
| `classes6.dex` | APK 内 `classes6.dex` | — | `8fd27a1b6b6547d6a682d191eea687754444a40589dfb17bc2189e5f94e0df04` |

### 3.2 `takeScreenshot` 实际实现（源码位置与机制）

- `assets/v8/built_in_modules/accessibility.js:823-836`：
  - 第 823 行：`function takeScreenshot(displayId = 0) {`
  - 第 824 行：`return __awaiter(this, void 0, void 0, function* () {` → 返回 **Promise**
  - 第 825 行：`device_1.OS.requiresAndroidVersion(device_1.OS.ANDROID_R);`
  - 第 826 行：`const service = accessibilityInternal.requiresService();`
  - 第 827 行：`const bitmap = yield accessibilityGlobals.takeScreenshot(service, displayId);`
  - 第 828–830 行：bitmap 为空则 `throw new Error("bitmap is null")`
  - 第 831 行：`const image = image_1.Image.ofBitmap(bitmap);`
  - 第 832 行：`bitmap.recycle();`
  - 第 833 行：`return image;`
  - 第 836 行：`exports.takeScreenshot = takeScreenshot;`（**模块 namespace 导出**）
- `accessibility.js:400-411`：`AccessibilityImpl.instance = new AccessibilityImpl(); const accessibilityInternal = AccessibilityImpl.instance; ... exports.accessibility = accessibilityInternal;`
- `accessibility.js:151-399`：`class AccessibilityImpl extends events_1.default { ... }`，**类体内没有 `takeScreenshot` 方法或属性定义**。
- 类型声明 `libautojs9.d.ts:7542`：`export function takeScreenshot(displayId?: number): Promise<Image>;`（属于 `declare module "accessibility"` 的模块级导出）。

### 3.3 原生 DEX 调用链（`classes6.dex`）

`t0_static_audit.json.dex.classes`（由 androguard 4.1.4 从 APK 的 `classes6.dex` 读取）：

- `AccessibilityGlobals.takeScreenshot(Lcom/stardust/view/accessibility/AccessibilityService; I)Lorg/autojs/autojspro/v8/util/V8Promise;`（16 条指令）：
  - `new-instance v1, Lorg/autojs/autojspro/v8/util/V8Promise;`
  - `new-instance v0, Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals$b;`（构造参数包含 `AccessibilityService`、`displayId`、`V8Promise`）
- `AccessibilityGlobals$b.invokeSuspend`（50 条指令）关键调用：
  - `new-instance v3, Landroid/os/Handler;`
  - `invoke-virtual v6, v1, v4, v3, Landroid/accessibilityservice/AccessibilityService;->takeScreenshot(I Ljava/util/concurrent/Executor; Landroid/accessibilityservice/AccessibilityService$TakeScreenshotCallback;)V`
  - `invoke-virtual v6, Landroid/accessibilityservice/AccessibilityService$ScreenshotResult;->getHardwareBuffer()Landroid/hardware/HardwareBuffer;`
  - `invoke-static v0, v6, Landroid/graphics/Bitmap;->wrapHardwareBuffer(Landroid/hardware/HardwareBuffer; Landroid/graphics/ColorSpace;)Landroid/graphics/Bitmap;`
  - `invoke-virtual ... Lorg/autojs/autojspro/v8/util/V8Promise;->resolve(Ljava/lang/Object;)V`
  - `invoke-virtual ... Lorg/autojs/autojspro/v8/util/V8Promise;->reject(Ljava/lang/Object;)V`

结论：这是 Android 11+（API 30+）的 `AccessibilityService.takeScreenshot(displayId, Executor, TakeScreenshotCallback)` 原生无障碍截图回调链；JS 侧返回 `Promise<Image>`。

### 3.4 返回对象及公开读写/释放 API（仅依据源码与 `.d.ts`）

| 项 | T0 确认结果 | 源码 / 类型位置 |
| --- | --- | --- |
| `takeScreenshot` 是否函数 | **模块级 `exports.takeScreenshot` 是 async 函数**；`AccessibilityImpl` 实例上没有 `takeScreenshot` | `accessibility.js:823,836`；类体 151-399 |
| 同步/异步机制 | async（`__awaiter`）→ `Promise<Image>` | `accessibility.js:824`；`libautojs9.d.ts:7542` |
| 成功返回的图像对象类型 | `Image`（`Image.ofBitmap(bitmap)`；`ofBitmap` 对非 ARGB_8888 先 `bitmap.copy(ARGB_8888,false)` 再转；`of_ARGB_8888_Bitmap` 用 `Utils.bitmapToMat` + `cvtColor(RGBA2BGRA)` 得到独立 OpenCV Mat；`accessibility.js` 随后 `bitmap.recycle()` 不破坏 Image） | `accessibility.js:831-832`；`image.js:165,558-570,589-598` |
| 取得宽高 | 公开 getter `image.width`（`return this._mat.cols`）、`image.height`（`return this._mat.rows`） | `image.js:197-199,209-211`；`.d.ts:3391,3401` |
| 保存 PNG | 公开 `image.writeImageSync(image, pngPath, 100)`；`.png` 分支调用 `writeImageSyncImpl(..., CompressFormat.PNG)` 后 `break`；内部 `bitmap = img.toBitmap()`、`bitmap.compress`、`finally` 中 `bitmap.recycle()` + `fos.close()`。**必须用 `.png`（`.webp` 分支缺少 `break`，不使用）** | `image.js:740-751,768-784`；`.d.ts:3744` |
| PNG 复读 | 公开 `image.readImageSync(pngPath)` 返回 `Image`；可再读 `.width/.height` 比较 | `image.js:614-623`；`.d.ts:3670` |
| 公开安全释放方法 | `Image.prototype.recycle()`；文档明确“回收图像对象。回收后不应对本对象进行任何操作”；在保存/复读读取完宽高之后对原图与复读图分别调用 `recycle()` 并捕获异常；不访问私有 `_mat` | `image.js:536-546`；`.d.ts:3641` |

### 3.5 T0 关键静态发现（决定门禁的事实）

1. Bot.js 1.0.4 的 `accessibility` 模块有两类独立导出：
   - `exports.accessibility = accessibilityInternal`（`AccessibilityImpl` 实例，提供 `enabled` / `service` 等）
   - `exports.takeScreenshot = takeScreenshot`（模块级函数）
2. `AccessibilityImpl` 类体（`accessibility.js:151-399`）**没有 `takeScreenshot` 方法**；静态预测 `typeof accessibilityInstance.takeScreenshot === "undefined"`。
3. 任务书要求的前置条件之一 `typeof accessibilityInstance.takeScreenshot === 'function'` 预计不成立；是否真的不成立由 T1 动态读取确认。按任务书“任何一项不满足，立即标记 BLOCKED，不调用截图 API”，本阶段不得擅自改为调用 `accessibilityModule.takeScreenshot()` 绕过前置条件。
4. 静态观察到的资源风险（记录，不修改模块）：`image.readImageSync(file)` 中 `BitmapFactory.decodeFile(file)` 返回的 bitmap 在源码里没有显式 `recycle()`；`image.writeImageSyncImpl` 已显式回收 `toBitmap()`；`accessibility.js` 在转换后回收原始 Android bitmap。底层 `HardwareBuffer`/`Bitmap.wrapHardwareBuffer` 生命周期属原生实现，公开文档未提供释放说明，保留为 UNKNOWN/风险观察项。

---

## 4. T1 — 运行前只读预检（结果：**BLOCKED**，门禁拒绝 T2）

### 4.1 T1 执行说明（含只读重跑的透明记录）

- 首次只读 T1：`executionId=23`（`evidence/run1_initial_attempt_exec23/`）。该次成功读到 `enabled=true`、`service` 非 null、`instance.takeScreenshot=undefined`，门禁同样为 `t2Allowed=false`、截图调用 0 次。但初版 T1 脚本对应用内 `settings/dumpsys` 被 Android 权限拒绝的输出误解析为“空列表/0 个 VirtualDisplay”；原始权限错误仍记录在结果 `errors`/文件中，但解析布尔值易误导。
- 修正 T1 脚本：遇到 `Permission Denial` 时显式记录 `parsed=false`、`permissionDenied=true`，相关计数与布尔值为 `null` 而不是 `false/0`；宿主侧补入同一预检窗口的 ADB 只读系统快照作为权威系统证据。
- 修正后重新运行只读 T1：`executionId=24`（最终 `run1`，`evidence/run1/`）；仍然没有任何截图调用（**整个阶段 `takeScreenshot()` 调用次数 = 0**）。两次 T1 均为只读、自然退出、无停止/无杀进程/无系统状态修改；未运行 T2。
- 本节以下所有数值以最终 `run1`（executionId=24）为准。

### 4.2 T1 运行时事实（`evidence/run1/t1_preflight.result.json`）

| 字段 | 实际值 |
| --- | --- |
| 开始 / 结束（UTC） | `2026-12-28T09:22:16.341Z` / `2026-12-28T09:22:17.251Z` |
| 脚本时长 | 910 ms |
| Node.js 版本 | `v16.14.0` |
| `process.pid` | `14790`（宿主 `ps` 中 `org.botjs.app:script` PID `14790`，一致） |
| `process.ppid` | `1096` |
| 进程 cmdline / title | `org.botjs.app:script` / `Pluto.js v8` |
| `engines.myEngine().id` | `24`（与本次 MCP `executionId=24` 一致） |
| `require('accessibility')` | 加载成功（`module.loaded=true`，无异常） |
| `accessibilityModule.accessibility` | 存在、`typeof "object"`、`constructor.name="AccessibilityImpl"` |
| `accessibilityInstance.enabled` | 读取成功；`typeof "boolean"`；**值 `true`** |
| `accessibilityInstance.service` | 读取成功；`isNull=false`、`isUndefined=false`、`typeof "object"`、**present=true（非 null）** |
| `typeof accessibilityInstance.takeScreenshot` | **`"undefined"`**（读取无异常） |
| `typeof accessibilityModule.takeScreenshot` | `"function"`（仅对比记录；**未调用**） |
| 任务书前置条件汇总 | `instanceEnabledTrue=true`；`serviceNonNull=true`；**`instanceTakeScreenshotIsFunction=false`**；`allPassed=false`；`blockedReason="typeof accessibilityInstance.takeScreenshot !== \"function\" (actual=\"undefined\")"` |
| 动态屏幕读数 | `require('device').device.displayMetrics`：`widthPixels=720`、`heightPixels=1280`、`density=2`、`densityDpi=320`、`scaledDensity=2` → `width=720, height=1280, orientation="portrait", ok=true` |
| `errors` | 2 条，均为 T1 进程内 `settings get` 被 Android 拒绝（`SecurityException: Permission Denial: getCurrentUser() ... requires android.permission.INTERACT_ACROSS_USERS`，uid 10052）；非截图/非服务操作异常 |
| 安全标志 | `calledTakeScreenshot=false`、`calledModuleTakeScreenshot=false`、`calledEnableService=false`、`calledRequiresService=false`、`calledClearCache=false`、`calledGetServiceAsync=false`、`calledServiceMethods=false`、`calledRequestScreenCapture=false`、`calledScreenCapturer=false`、`calledMediaProjection=false`、`modifiedSystemState=false`、`stoppedEngine=false` |

### 4.3 T1 进程内系统探测的权限限制（如实记录，不替代 Android 证据）

T1 脚本按任务书尝试在 Node 内执行只读系统探测，但 Bot.js 脚本进程以应用 uid `10052` 运行，不是 shell/root：

| T1 内执行命令 | 返回 | 说明 |
| --- | --- | --- |
| `settings get secure accessibility_enabled` | 失败（exit 255） | `java.lang.SecurityException: Permission Denial: getCurrentUser() ... requires android.permission.INTERACT_ACROSS_USERS` |
| `settings get secure enabled_accessibility_services` | 失败（exit 255） | 同上 |
| `dumpsys accessibility` | 进程 exit 0，但输出 `Permission Denial: can't dump AccessibilityManagerService ... missing android.permission.DUMP permission` | 139 bytes；解析结果 `accessibilitySummary.parsed=false, permissionDenied=true`（布尔值为 null，不伪报 false） |
| `dumpsys display` | 进程 exit 0，但输出 `Permission Denial: can't dump DisplayManagerService ... missing android.permission.DUMP permission` | 133 bytes；解析结果 `displaySummary.parsed=false, permissionDenied=true`（数量/ID 为 null） |
| `ps -A` | 输出仅包含该次调用的 `ps` 进程自身（159 bytes，`u0_a52 21637 ... R ps`） | 不足以观察 Bot.js 进程；进程 PID 以宿主 ADB `ps -A` 为准 |

因此，Android 系统层证据（全局开关、Enabled/Bound、VirtualDisplay、进程、engines 数量）以**同一 T1 预检窗口的宿主只读 ADB/MCP 快照**为准：`before_t1_*`（T1 前）、`after_t1_*`（T1 后、T2 判断前）。原始文件与 `host_summary.json.t1.hostAdbBeforeT1 / hostAdbAfterT1`。

### 4.4 Android 系统事实（宿主只读 ADB，T1 前后一致）

| 检查项 | before_t1 | after_t1 | 判定 |
| --- | --- | --- | --- |
| Android 全局无障碍开关 `settings get secure accessibility_enabled` | `1` | `1` | **PASS** |
| `enabled_accessibility_services` | `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService:org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher` | 同左 | **PASS（两者均 Enabled）** |
| `dumpsys accessibility` Enabled services | `Enabled services:{{org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService}, {org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher}}` | 同左 | Bot.js Enabled **PASS**；AutoJs6 Enabled **PASS** |
| `dumpsys accessibility` Bound services | `Service[label=AutoJs6, ... capabilities=169, ...]` 与 `Service[label=Bot.js, ... capabilities=41, ...]` 同时存在 | 同左 | Bot.js Bound **PASS**；AutoJs6 Bound **PASS** |
| Binding / Crashed services | `Binding services:{}`；`Crashed services:{}` | 同左 | 无绑定中/崩溃服务 |
| ActivityManager 连接记录 | 活动：Bot.js `ConnectionRecord{886eb66 u0 CR FGSA CAPS org.botjs.app/...SelectToSpeakService:@47f27c1}`、`ServiceRecord{40f7ea7 ...}`；AutoJs6 `ConnectionRecord{c17cb51 ... AccessibilityServiceUsher}`、`ServiceRecord{5e4fc63 ...}`；历史 DEAD：`5fdad45`、`975d142`、`c507869` | 同左 | 活动连接存在；DEAD 仅历史记录 |
| `dumpsys display` VirtualDisplay | **11 个**，ID `40,41,42,43,44,45,46,47,48,49,50`（`DisplayDeviceInfo` modeId 同 40..50；uniqueId `virtual:org.botjs.app,10052,org.autojs.screen_capture,0`） | 11 个，ID 完全相同 | 基线记录（非本阶段新增；来自历史会话残留） |
| `ps -A`（Bot.js/AutoJs6） | `org.botjs.app` 2496；`:inputmethod` 2778；`:remote` 2815；`org.autojs.autojs6` 5759；`:script` 14790 | PID 全部相同（`:script` RSS 427132→440268 KiB，PID 未变） | 无进程退出/重启 |
| MCP `engines.list` | `count=0`，`executions=[]` | `count=0` | 运行前后一致；T1 执行时仅有 T1 自身（`myEngine.id=24`）一个引擎 |

> 说明：当前引擎数量在 T1 执行瞬间为 T1 诊断脚本自身 1 个（`engines.myEngine().id=24`）；宿主 MCP `engines.list` 在 T1 前/后均为 0（其他上下文未创建/停止）。Bot.js Node 运行时未假设公开 `engines.list` 全量 API。

### 4.5 T1 自然退出与对照

| 项 | 值 | 判定 |
| --- | --- | --- |
| MCP `engines.run_file` 结果 | `executionId=24`、`scriptExecutionId=24`、`status="finished"`、`waited=true`、`waitMs=15000`、`durationMs=1685`、`resultReported=false`、`consoleCount=1`（仅启动 TRACE） | **PASS** |
| 宿主等待自然退出 | `naturalExit=true`、`hang=false`；宿主总墙钟 1748 ms | **PASS** |
| `engines.list` | 前 `count=0` → 后 `count=0` | **PASS（恢复）** |
| 人工停止 / kill / stopAll | 无 | **PASS** |
| PID 对照 | T1 `process.pid=14790` = 宿主 `:script` PID `14790` | **PASS** |
| engine ID 对照 | T1 `myEngine.id=24` = 宿主 executionId `24` | **PASS** |
| 历史 executionId 关系 | 24 为新执行实例，未复用历史 21/22；T1 首次只读尝试为 23（见 4.1，已归档） | 如实记录 |

---

## 5. T1 门禁与 T2 单帧调用（结果：**未执行 / NOT TESTED**）

`evidence/run1/host_summary.json.gate`：

```json
{
  "t2Allowed": false,
  "reasons": [
    "T1 preconditions.allPassed is false: typeof accessibilityInstance.takeScreenshot !== \"function\" (actual=\"undefined\")"
  ],
  "t1ResultPath": "t1_preflight.result.json"
}
```

- 门禁条件：T1 结果已拉回、MCP `status=="finished"`、自然退出无挂起、`preconditions.allPassed===true`。
- 实际：只有最后一条不满足（`instanceTakeScreenshotIsFunction=false`），因此宿主编排 **没有 push `t2_single_frame.node.js`、没有调用 `engines.run_file` 运行 T2**。
- 设备目录核对（只读 `adb shell ls`）：`.../d1_single_frame/` 只有 `t1_preflight.node.js` 与 `out/`（T1 文本结果）；**不存在 `t2_single_frame.node.js`、`d1_single_frame.png`、`t2_single_frame.result.json`、`t2_single_frame.pending.json`**。
- `host_summary.json.t2`：`allowedByT1Gate=false`、`attempted=false`、`executionId=null`、`mcpStatus="NOT_RUN"`、`screenshotAttempted=false`、`screenshotCallCount=0`、`resultPulled=false`、`pendingPulled=false`；无 T2 PNG/复读/释放数据。
- T2 脚本 `t2_single_frame.node.js` 已作为本阶段交付物写入仓库并做静态语法检查；脚本内部也做了同样的自检门禁（前置条件不满足即 `BLOCKED` 且不调用截图），且全文件只有一个 `accessibilityInstance.takeScreenshot()` 字面调用点；**本轮未运行、未验证其运行时行为**。

### 唯一一次 `takeScreenshot()` 结论（明确回答）

> **唯一一次 `accessibilityInstance.takeScreenshot()` 调用未执行，调用次数 = 0；既不是“调用成功”，也不是“调用失败/reject”，而是 T1 前置条件未满足，按任务书在调用前被阻断（BLOCKED）。没有第二次调用，也没有任何截图尝试。**

---

## 6. T3 — 图像生命周期与资源观察（结果：**NOT TESTED / 仅 T1 期快照**）

因 T2 未运行，本阶段不存在“本次唯一截图”的图像对象、PNG 或释放过程：

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| 返回图像对象是否有效 | **NOT TESTED**（无截图） | T2 未执行 |
| 图像尺寸 | **NOT TESTED** | 同上 |
| PNG 保存 | **NOT TESTED**（无 PNG 生成） | 同上；设备与仓库均无本阶段 PNG |
| PNG 复读（`image.readImageSync()`） | **NOT TESTED** | 同上 |
| PNG SHA-256 / 大小 | **NOT TESTED** | 同上 |
| 公开安全释放方法 | **T0 静态确认存在 `Image.prototype.recycle()`**；**运行时释放 NOT TESTED**（无本次截图图像）；若后续执行，`recycle()` 为 T0 确认的公开方法而非猜测 | `t0_static_audit.json.conclusions.imageRelease` |
| 截图前 VirtualDisplay / engines / PID / 无障碍状态 | 已记录：VirtualDisplay 11 个 ID `40..50`；engines `count=0`；`:script` PID 14790；`accessibility_enabled=1`，Bot.js/AutoJs6 Enabled+Bound 均 true（`after_t1`，即 T2 未运行时最后一次快照） | `host_summary.json.t3.beforeScreenshot`；`after_t1_*` |
| 截图后对照 | **NOT TESTED**（无截图；未执行 `after_t2` 快照） | `host_summary.json.t3.afterScreenshot=null`；`t3.comparison=null` |
| 是否有资源变化 | 本阶段仅 T1 只读预检：T1 前后 VirtualDisplay 均 11 个 ID 不变、PID 不变、engines 0→0、无障碍状态不变；未进行资源清理 | `before_t1_*` vs `after_t1_*` |

---

## 7. 验收项总表

状态定义：PASS / FAIL / BLOCKED / NOT TESTED / UNKNOWN。

| 验收项 | 结果 | 说明 |
| --- | --- | --- |
| T0 静态审计 | **PASS** | 12 项静态检查全通过；API 实现、返回类型、宽高/保存/复读/释放方式均有源码、类型声明与 DEX 证据 |
| T1 运行预检（整体门禁） | **BLOCKED** | runtime 前置条件第三项 `typeof accessibilityInstance.takeScreenshot === 'function'` 不成立（实际 `"undefined"`）；按任务书阻断 T2 |
| Android 全局无障碍开关 | **PASS** | 宿主 ADB `accessibility_enabled=1`（T1 前后一致） |
| Bot.js Enabled | **PASS** | `enabled_accessibility_services` 与 `dumpsys accessibility` Enabled 均含 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` |
| Bot.js Bound | **PASS** | `dumpsys accessibility` Bound 含 `Service[label=Bot.js, ... capabilities=41, ...]`；活动 `ConnectionRecord{886eb66...}`/`ServiceRecord{40f7ea7...}` |
| AutoJs6 Enabled | **PASS** | `enabled_accessibility_services` 与 Enabled 均含 `org.autojs.autojs6/...AccessibilityServiceUsher` |
| AutoJs6 Bound | **PASS** | Bound 含 `Service[label=AutoJs6, ... capabilities=169, ...]`；活动 `ConnectionRecord{c17cb51...}`/`ServiceRecord{5e4fc63...}` |
| Node `enabled` getter | **PASS（读取层面）** | `accessibility.accessibility.enabled === true`，`typeof "boolean"` |
| Node `service` getter | **PASS（读取层面）** | `accessibility.accessibility.service` 非 null：`isNull=false`、`isUndefined=false`、`typeof "object"`、`present=true` |
| Node `typeof accessibilityInstance.takeScreenshot` | **FAIL（前置条件）** | 实际 `"undefined"`，任务书要求 `"function"`；导致 T1 门禁 BLOCKED |
| 动态屏幕宽高/方向 | **PASS** | `device.displayMetrics`：720×1280、portrait、densityDpi 320 |
| 当前引擎数量记录 | **PASS** | T1 自身 1 个（`myEngine.id=24`）；宿主 MCP `engines.list` 前/后均 `count=0` |
| VirtualDisplay 数量及 ID 记录（T1 预检） | **PASS** | 宿主 ADB `dumpsys display`：11 个，ID 40..50（T1 前后一致）；T1 进程内 `dumpsys` 因权限被拒已如实记为 `parsed=false/permissionDenied=true` |
| Node PID 与宿主 PID 一致 | **PASS** | `process.pid=14790` = 宿主 `org.botjs.app:script` PID 14790 |
| Node engine ID 与 executionId 一致 | **PASS** | `myEngine.id=24` = executionId 24（新执行实例，非历史 21/22；首次只读尝试 23 已归档） |
| 脚本自然退出（T1） | **PASS** | MCP `status=finished`、`naturalExit=true`、`hang=false`、`engines.list` 0→0、无人工停止 |
| 脚本自然退出（T2） | **NOT TESTED** | T2 未执行（门禁阻断）；不是挂起/失败 |
| T2 单帧调用（唯一一次） | **NOT TESTED / BLOCKED** | 未执行，`screenshotCallCount=0`；无 resolve/reject/耗时数据 |
| 图像有效性（宽高 > 0） | **NOT TESTED** | 无截图结果 |
| PNG 保存（文件生成且大小 > 0） | **NOT TESTED** | 无 PNG 生成/保存 |
| PNG 复读（`image.readImageSync()` 尺寸一致） | **NOT TESTED** | 无 PNG 可复读 |
| SHA-256 计算并记录 | **NOT TESTED** | 无 PNG |
| 图像释放 | **NOT TESTED（运行时）** | T0 已确认公开方法 `Image.prototype.recycle()`；无运行时图像调用 |
| 资源观察（截图前后） | **NOT TESTED（截图相关）** | 仅记录 T1 前后系统快照；无截图前后对照 |
| D1 单帧技术验证最低通过条件 | **未满足（BLOCKED）** | 要求 T0 PASS + T1 PASS + T2 PASS + 图像有效性 PASS + PNG 保存 PASS + PNG 复读 PASS + 引擎自然退出；实际 T1 BLOCKED、T2/图像/PNG/复读均 NOT TESTED |

---

## 8. 阻断原因与证据链

1. 任务书 T1 要求：
   - `accessibilityInstance.enabled === true` → 实测 **true**（满足）
   - `accessibilityInstance.service !== null` → 实测 **非 null**（满足）
   - `typeof accessibilityInstance.takeScreenshot === 'function'` → 实测 **`"undefined"`**（**不满足**）
2. 原因不是服务实例失效，也不是 T1 脚本读取路径错误：T1 使用任务书指定路径
   `const accessibilityModule = require('accessibility'); const accessibilityInstance = accessibilityModule.accessibility;`
   读取实例 getter 成功；`AccessibilityImpl` 实例本身确实提供 `enabled=true` 与非 null `service`。
3. 根因来自 Bot.js 1.0.4 模块 API 形状（T0 静态 + T1 动态相互印证）：
   - `takeScreenshot` 是 `accessibility` 模块的**顶层导出函数**（`accessibility.js:823,836` 的 `exports.takeScreenshot = takeScreenshot`；`.d.ts:7542` 的模块级 `export function takeScreenshot(...)`）；
   - `accessibility.accessibility` 是 `AccessibilityImpl` 单例（`accessibility.js:400-411`），其类体 151-399 没有定义 `takeScreenshot`；
   - T1 动态读取 `typeof accessibilityModule.takeScreenshot === "function"`（仅记录，未调用），进一步印证模块级导出存在、实例属性为 `undefined`。
4. 按任务书“任何一项不满足，立即标记 BLOCKED，不调用截图 API”和“执行时最重要的是：先完成 T0 静态检查，再做 T1 预检；只有两者都满足条件，才允许执行那唯一一次截图调用”，本轮没有把调用改为 `accessibilityModule.takeScreenshot()` 绕过门禁，也没有执行 0 次之外的任何截图尝试。

### 待架构师裁定（本阶段不自动执行）

- 若架构师认可 Bot.js 1.0.4 的真实公开 API 形状，可将下一份任务书修正为：
  - 前置检查改为 `typeof accessibilityModule.takeScreenshot === 'function'`（同时保留正确实例 `accessibilityModule.accessibility.enabled === true`、`service !== null` 检查）；
  - T2 调用点改为 `accessibilityModule.takeScreenshot()`（模块级 async 函数，内部通过 `accessibilityInternal.requiresService()` 取服务并返回 `Promise<Image>`）；
  - 其余 T0 确认的 `Image.width/height`、`writeImageSync(..., ".png", 100)`、`readImageSync()`、`Image.prototype.recycle()` 公开 API 与安全边界保持不变。
- 本轮不修改任务书、不调用模块级 `takeScreenshot()`、不进入 D1 连续截图测试，保持等待独立审核。

---

## 9. 限制、未验证项与保留风险

- **D1 单帧截图能力**：NOT TESTED/BLOCKED（从未执行 `takeScreenshot()`，也无任何历史截图成功证据可复用）。
- **图像有效性、PNG 保存、`readImageSync()` 复读、SHA-256、运行时 `recycle()`**：全部 NOT TESTED；仅 T0 静态确认公开 API 存在与实现位置。
- **PNG / 内存资源**：本阶段无截图/无 PNG，未观察截图相关的 VirtualDisplay、HardwareBuffer、Bitmap、Image 生命周期；历史基线 VirtualDisplay 11 个 ID `40..50` 为本轮前既有状态，T1 前后未变，未做任何清理。
- **静态观察到的潜在风险**：`image.readImageSync()` 源码未显式回收 `BitmapFactory.decodeFile()` 返回的 bitmap（模块实现细节，不通过私有 API 修复）；`wrapHardwareBuffer` 底层资源生命周期未在公开文档说明，后续若获准截图需观察。
- **T1 进程内系统探测限制**：应用 uid 10052 无 `INTERACT_ACROSS_USERS` / `DUMP` 权限，因此 T1 脚本内 `settings/dumpsys` 被拒；Android 系统层结论依赖同窗口宿主 ADB 只读快照（原始 `before_t1_*` / `after_t1_*`）。这是环境权限事实，不是系统状态异常。
- **只读 T1 重跑透明记录**：首次 T1 `executionId=23` 因脚本解析修正归档在 `evidence/run1_initial_attempt_exec23/`；最终 `run1` 为 `executionId=24`。两次均只读、未调用截图、未改系统、自然退出；截图调用次数全程为 0。
- **阶段边界保持**：
  - Phase 2B.2 资源管理：**继续 BLOCKED**；本阶段没有解决 MediaProjection/VirtualDisplay 生命周期问题。
  - Phase 2C：**NOT APPROVED / 不进入**。
  - 未验证连续截图、60 秒吞吐、并发截图、长期资源管理、其他 Android OEM/VMOS/云手机兼容、30/60 FPS 性能；刷新率保持 15 FPS 未修改。
  - 正式 `platform/screen-provider.js`、`main.node.js`、`platform/device.js`、APK、MCP 配置均未修改。

---

## 10. 实际新增/修改文件清单

新增目录 `tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/`：

- `.gitignore`
- `README.md`
- `t0_static_audit.js`
- `t1_preflight.node.js`
- `t2_single_frame.node.js`（仅交付脚本；**未运行**）
- `run_d1_single_frame.ps1`
- `evidence/run1/t0_static_audit.json`
- `evidence/run1/t1_preflight.result.json`
- `evidence/run1/t1_host_summary.json`
- `evidence/run1/host_summary.json`
- `evidence/run1/t2_host_summary.json`（记录 `NOT_RUN`、`screenshotCallCount=0`）
- `evidence/run1/t3_host_observation.json`
- `evidence/run1/mcp_t1_preflight.json`、`mcp_engines_after_t1.json`
- `evidence/run1/before_t1_*`、`after_t1_*`（宿主 ADB 只读系统快照、MCP engines 快照、pull/push 日志）
- `evidence/run1/t1_dumpsys_accessibility.txt`、`t1_dumpsys_display_filtered.txt`、`t1_dumpsys_display_raw.txt`、`t1_ps_filtered.txt`、`t1_ps_raw.txt`（T1 内探测原始输出，含权限拒绝证据）
- `evidence/run1_initial_attempt_exec23/`（首次只读 T1 `executionId=23` 原始证据归档；同样无截图）

新增报告：

- `reports/phase-2b-2-3-3-d1-single-frame.md`（本文件）

更新：

- `README.md`（阶段状态、目录结构、阶段记录与下一步）
- `tests/screen_provider/accessibility_screenshot_audit/README.md`（子阶段状态）

未加入仓库/未提交：本轮无任何 PNG；`t2_single_frame.node.js` 未写入设备；未改 APK/MCP 配置。

---

## 11. 本轮明确结论（供独立审核）

- **T0：PASS**（静态证据完整；`takeScreenshot` 为模块级 async 函数，返回 `Promise<Image>`；公开 API 读写/保存/复读/释放路径明确；实例 `accessibilityInstance.takeScreenshot` 静态不存在）。
- **T1：BLOCKED**（`enabled=true`、`service` 非 null 均成立；`typeof accessibilityInstance.takeScreenshot` 为 `"undefined"` 而非 `"function"`；T1 自然退出、PID/engine ID 对照通过、Android 系统 Enabled/Bound 同时包含 Bot.js 与 AutoJs6）。
- **T2：NOT TESTED / 未执行** — **唯一一次 `accessibilityInstance.takeScreenshot()` 未执行，调用次数 0；不存在成功/失败结果**。
- **D1 单帧验收：未通过最低条件（BLOCKED）**；图像有效性、PNG 保存、PNG 复读、SHA-256、运行时释放均 NOT TESTED。
- Phase 2B.2 资源管理继续 **BLOCKED**；Phase 2C 不进入；等待架构师审核并裁定是否修正 API 路径后重新下发 D1 任务。