# MiniGameBot — Phase 2A：Node.js MediaProjection 自动授权可行性验证报告

- 日期：2026-12-27
- 实验位置：`experiments/node-media-projection/`（独立实验目录；**未修改** `main.node.js`、`core/`、`platform/`、`config/`、`tests/` 及 Phase 1 报告）
- 运行环境：Bot.js 1.0.4 / MuMu 模拟器（`127.0.0.1:16384`）/ Android 12 / 720×1280 竖屏（density 2、320 dpi）/ Node v16.14.0、V8 9.4.146.24-node.20 / arm64
- 设备项目根：`/storage/emulated/0/botjs/mcp/MiniGameBot`
- 原则：Node.js 第二代 API 优先；**未引入 Rhino**（无 Rhino main.js / Launcher / 子引擎 / Rhino 线程代码）；未使用第三方 npm 包；未操作游戏点击/滑动；未操作支付账户；未修改 MCP 配置；未上传真实截图到仓库

---

## 1. 结论摘要

**结论：在 MuMu / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 当前环境中，纯 Node.js 自动授权截图路线可行，§7 的 10 项成功标准全部 PASS。**

核心链路实测结果：

1. `media_projection.requestScreenCapture({ orientation: Orientation.AUTO })` 成功发起系统 MediaProjection 授权并返回 Promise（未触发 V8 FatalError）；
2. 单线程 Node 事件循环中，`setTimeout` 异步轮询 + `accessibility.select()/firstOrNull()/UiObject.click()` 约 **578ms** 识别到系统授权弹窗；
3. 多重约束全部满足后自动点击“立即开始”，`click()` 返回 `true`（仅点击一次）；
4. 点击后约 **960ms** 授权请求 Promise resolve 为 `ScreenCapturer` 对象；
5. 同一授权会话中读取 **5 帧**并保存为 720×1280 PNG；5 帧 SHA-256 互不相同，写入后立刻用 `image.readImageSync()` 复读成功；独立校验脚本再次复读 5/5 通过；
6. 全程无 V8 FatalError、无脚本未捕获异常、未重新授权（`authorizationSessionsUsed=1`，`reauthorizationCount=0`）。

> 说明：以上只代表当前这一套设备/系统/方向/弹窗语言下的实测结果；横屏、其他系统版本、VMOS、云手机、后台/锁屏场景等仍未测试（见 §9）。

---

## 2. 任务约束遵守情况

| 约束 | 执行情况 |
|---|---|
| 不创建 Rhino main.js / Launcher、不启动 Rhino 子引擎、不移植 Rhino 线程 | 遵守。全部实验脚本为 `*.node.js`，只用 Bot.js Node.js 第二代 API |
| Phase 1 保持冻结，不修改其代码 | 遵守。`git status` 中仅新增 `experiments/` 与 `reports/phase-2a-node-media-projection.md`；`main.node.js` / `core/` / `platform/` / `config/` / `tests/` / Phase 1 报告零改动 |
| 独立实验目录 `experiments/node-media-projection/` | 遵守 |
| 不循环重试已知崩溃调用 | 遵守。两轮实验各调用 1 次 `requestScreenCapture`；均未崩溃。首轮失败原因是实验脚本选择器写法错误（见 §5），不是崩溃；修正后第二轮一次性成功 |
| 不引入 npm 包 / 不新增目录结构 | 遵守。仅使用 Node 内置 `fs/path/crypto` 与 Bot.js 内置模块 |
| 自动点击必须多重约束、不得盲点固定坐标 | 遵守。7 重约束全部满足才点击，且最多点击一次（见 §4） |
| 不操作游戏点击/滑动、不操作支付、不改 MCP 配置 | 遵守。仅点击系统 MediaProjection 授权“立即开始”，以及发送媒体音量键触发无害画面变化（用于验证连续帧） |
| 不上传截图中的隐私内容 | 遵守。`results/capture-*.png` 仅保留在本地设备/本机用于验证，已被 `experiments/node-media-projection/.gitignore` 排除，不进入 GitHub 仓库 |

---

## 3. 第一阶段：API 与环境调查（只读）

证据文件：
- `experiments/node-media-projection/results/inspect.result.json`
- `experiments/node-media-projection/results/accessibility-monitor.result.json`
- `experiments/node-media-projection/results/dialog-probe.result.json`
- `experiments/node-media-projection/results/dialog-live.uiautomator.xml`

### 3.1 运行时环境（`inspect.node.js`，MCP `status=finished`）

| 项 | 实测值 |
|---|---|
| Node / V8 | v16.14.0 / 9.4.146.24-node.20 |
| 进程架构 / 平台 | arm64 / android |
| `process.cwd()` | `/storage/emulated/0/botjs/mcp` |
| `__dirname` | `/storage/emulated/0/botjs/mcp/MiniGameBot/experiments/node-media-projection` |
| 设备模块读取 | `require('device').device.displayMetrics` → `widthPixels=720`、`heightPixels=1280`、`densityDpi=320`、`density=2`（注意导出是 `{ device, Device, OS, BrightnessMode }`，不是顶层 `screenWidth`） |
| 无障碍状态 | `enabled=true`；前台 `org.botjs.app / org.botjs.app.feature.workspace.MainActivity` |

### 3.2 `media_projection` 模块真实导出（与安装的 1.0.4 源码一致）

- 导出键（5 个）：`ScreenCaptureRequestError, ImageUnavailableError, Orientation, ScreenCapturer, requestScreenCapture`
- `requestScreenCapture`：`function`，`length=2`，源码签名 `function requestScreenCapture(options, context)`
  - 内部先执行 `$autojs.__internals.scriptService.setForeground(true)`（`setForeground` 实际存在且为 function）；
  - 默认 context 为 `$autojs.androidContext`；
  - 使用 `new ScreenCaptureRequester().request(ctx, $java.wrap({ onRequestResult, onRequestError }))` 桥接 Activity 结果；
  - 返回 Promise；成功时 `ScreenCapturer.fromIntent(data, mergedOptions)`，拒绝时抛 `ScreenCaptureRequestError`。
- `Orientation`：`CURRENT=0, AUTO=1, LANDSCAPE=2, PORTRAIT=3`
- `ScreenCapturer` 原型方法：`latestImage, latestImageOrNull, nextImage, awaitForImageAvailable, stop, refreshVirtualDisplay, initVirtualDisplay, getVirtualDisplayConfig, getOrientationAwareMetrics`
- 内部依赖：`@autojs/opencv`（`Mat.__fromImageData`）、`handler_thread.sharedHandlerThread.handler`、`process.on('exit', ...)` 清理
- `$autojs` 全局在 Node 脚本作用域可见；`$java.findClass` 可查到：
  `android.media.projection.MediaProjectionManager`、`android.media.projection.MediaProjection`、`android.content.Intent`、`android.app.Activity`、`com.stardust.autojs.core.image.capture.ScreenCaptureRequester`、`org.autojs.autojspro.v8.api.media.NativeMediaProjection`（仅类查找，未直接实例化）。
- 官方文档线索（MediaProjection 需前台 Activity 发起、截图期间需前台服务）与本机 1.0.4 源码/实测一致；具体能力判断以本机实测为准，未把在线新版本文档当成当前版本事实。

### 3.3 `accessibility` / `ui_selector` / `ui_object` 实测

- `accessibility` 32 个导出，含：`accessibility, click, longClick, press, swipe, performGesture(s), back, home, currentPackage, currentActivity, select, clickText, inputText, setText, nextEvent, nextEventOrNull, takeScreenshot` 等。
- `acc.accessibility` 实例存在，有 EventEmitter 方法（`on/once/addListener/removeListener`）；窗口/root 等属性位于该实例上（`acc.accessibility.windows` 等），**`acc.windows` / `acc.root` 不是顶层函数**（`dialog-probe` 初版误用，属诊断脚本问题）。
- `acc.select(query)` 返回 `UiSelector`；原型方法：`where, from, atMost, atLeast, atLeastOne, timeout, maxRetries, retryInterval, all, firstOrNull, first, findFirst, findFirstOrNull, lastOrNull, last, findLast, findLastOrNull, takeAtOrNull, takeAt, findAt, findAtOrNull, find, iterator, withFindOptions`。
- **关键坑 1（已实测）：`firstOrNull()` / `all()` / `UiObject.click()` 在 Node 侧返回 Promise**，必须 `await`；不 `await` 的 Promise 恒为 truthy，会制造假阳性。`accessibility-monitor` 修正前曾因此把未命中查询报成 `dialogMatches=11`，修正后 5 次轮询 `dialogMatches=0`、miss 返回 `null`。
- **关键坑 2（已实测）：`UiObject.id` 返回短 id**（`dialog_title` / `button1` / `button2`），不是 uiautomator XML 的完整 resource-id（`com.android.systemui:id/dialog_title`）。用完整 resource-id 查询 `acc.select({ id: ... })` 不命中；用文本查询可命中，再用 `packageName + 短 id + className` 校验身份。
- `UiObject` 可读字段（真实弹窗节点实测）：`text, id, desc, className, packageName, clickable, enabled, visibleToUser, boundsInScreen{left,top,right,bottom,centerX,centerY}`；`await node.click()` 返回 boolean。
- `nextEventOrNull(event, {timeout})` 实测：合法事件名包括 `window_state_changed, windows_changed, window_content_changed, view_clicked, view_focused, view_scrolled, ...`；超时返回 `null`（1200ms 探测约 1218ms 返回）；非法事件名抛 `Error: unknown event type ...`，错误信息列出全部合法事件名。

### 3.4 系统授权弹窗真实 UI 证据

来源：`results/dialog-live.uiautomator.xml`（第一轮实验超时后弹窗仍残留时用 `uiautomator dump` 抓取，并与 `dialog-probe.result.json` 实时只读探针结果交叉验证）：

| 项目 | 实测值 |
|---|---|
| 前台包名 / Activity | `com.android.systemui` / `com.android.systemui.media.MediaProjectionPermissionActivity` |
| 标题节点 | `text="要开始使用Bot.js录制或投射内容吗？"`；XML resource-id `com.android.systemui:id/dialog_title`；Node 侧 `id="dialog_title"`；`class=android.widget.TextView`；bounds `[98,501][622,602]` |
| 确认按钮 | `text="立即开始"`；XML resource-id `android:id/button1`；Node 侧 `id="button1"`；`class=android.widget.Button`；`clickable=true, enabled=true`；bounds `[486,783][646,879]`；中心 `(566,831)` |
| 取消按钮 | `text="取消"`；XML resource-id `android:id/button2`；Node 侧 `id="button2"`；`clickable=true`；bounds `[358,783][486,879]`；与确认按钮同一 `top=783` |
| 弹窗整体 | bounds `[18,361][702,919]`；message 为 `android:id/message` |

> 这些坐标仅作为证据记录；自动点击不使用固定坐标，而是走 `UiSelector + 多重约束 + UiObject.click()`。

### 3.5 前台服务 / 异步机制调查

- `requestScreenCapture` 自己调用 `scriptService.setForeground(true)`；`scriptService` 存在且 `setForeground` 为 function。
- `work_manager` 导出均为定时/Intent 任务（`addDailyTask`、`addIntentTask` 等），`notification` 导出 `notify/cancel/...`，无直接“前台服务”API；当前版本实际由 `media_projection` 内部处理前台声明。
- `worker_threads` 不用于本实验（无法访问 Bot.js accessibility 模块）；改用单线程 Node 事件循环：`async` 轮询（`setTimeout`）+ Promise 等待，未使用 Rhino `threads.start()`。

---

## 4. 自动点击授权实现与安全约束

脚本：`experiments/node-media-projection/request-capture.node.js`

流程：
1. 校验模块与环境（设备动态宽高来自 `device.displayMetrics`）；
2. 启动异步轮询任务（每 300ms 一次），不阻塞事件循环；
3. 调用**仅一次** `requestScreenCapture({ orientation: mp.Orientation.AUTO })`；
4. 轮询检测到授权弹窗后，必须以下 **7 重约束全部为真**才调用 `await button.click()`，且用 `dialogHandled` 保证最多点击一次：
   - 约束 1：`currentPackage === "com.android.systemui"` 且 `currentActivity` 匹配 `MediaProjectionPermissionActivity`；
   - 约束 2：标题 `text` 匹配授权问句（`要开始使用…录制/投射内容吗` 等）；
   - 约束 3：标题节点 `packageName=com.android.systemui`、`id="dialog_title"`、`className="android.widget.TextView"`；
   - 约束 4：确认按钮 `text` 匹配 `立即开始/开始/Start now`，且 `clickable=true`；
   - 约束 5：确认按钮 `packageName=com.android.systemui`、`id="button1"`、`className="android.widget.Button"`、`enabled !== false`；
   - 约束 6：确认按钮 `boundsInScreen` 合法且在 720×1280 屏幕内；
   - 约束 7：取消按钮存在且 `packageName=com.android.systemui`、`id="button2"`、`text="取消"`、与确认按钮同一 `top` 行。
5. 约束不满足时记录 `click_skipped` 并放弃自动点击，不盲目点“允许/确定”之类模糊文本；
6. 授权成功后在同一 `ScreenCapturer` 上连续读 5 帧、逐帧保存 PNG 并用 `image.readImageSync()` 立即复读校验，最后调用 `capturer.stop()` 释放。

---

## 5. 真实设备运行记录（两轮）

### 5.1 第一轮（实验脚本缺陷，未完成；无崩溃）

证据：`results/attempt1-request-capture.result.json`、`results/attempt1-request-capture.progress.log`、`results/dialog-live.uiautomator.xml`

| 时间（UTC，设备本地为 +8） | 事件 | 结果 |
|---|---|---|
| 11:07:30.865 | `script_start` | Node 正常运行 |
| 11:07:31.346 | `modules_loaded` | 模块加载成功 |
| 11:07:31.412 | `before_requestScreenCapture_call` | 发起前日志已同步落盘 |
| 11:07:31.446 | `after_requestScreenCapture_call` | `returnedPromise: true`（**未崩溃**） |
| 11:07:31.463（logcat） | `START com.android.systemui/.media.MediaProjectionPermissionActivity` | 系统授权 Activity 已启动；11:07:31.662 `Displayed ... +217ms` |
| 11:07:31–11:08:16 | 异步轮询 132 次 | `foundCount=0, errors=0`（全部未命中） |
| 11:08:16.473 | `auth_failed` | `Error: requestScreenCapture timeout after 45000ms`（实验超时逻辑触发） |
| 11:08:16.696 | `script_finished` | `authSuccess=false, clickAttempted=false, failureCategory="A_or_B_node_cannot_initiate_or_detect_dialog"`（当时脚本里的粗分类） |

**失败原因定位（非 API 故障）**：
- 超时后实测 `mCurrentFocus = com.android.systemui/.media.MediaProjectionPermissionActivity`，`uiautomator dump` 证实授权弹窗仍在屏幕上（标题/按钮与 Phase 1 XML 一致）；
- 随后在弹窗仍显示时运行 `dialog-probe.node.js`（只读探针）：`text: /要开始使用.*(录制|投射)内容吗/` 命中标题节点，`text: "立即开始"` 命中按钮节点；而 `id: "com.android.systemui:id/dialog_title"`、`id: "android:id/button1"` 均不命中；命中节点实际 `id` 为 `dialog_title` / `button1`；
- 结论：第一轮脚本误把 uiautomator XML 的完整 resource-id 当作 Bot.js Node 的 `UiObject.id`，属于**实验脚本选择器缺陷**；系统弹窗成功弹出且无障碍可读取，不属于“无障碍无法识别弹窗”的能力缺失；
- 超时后弹窗残留，已用 `adb shell input keyevent 4` 取消关闭；未发生 V8 FatalError，未循环重试。

`dialog-probe.result.json` 中的 8 个只读探针结果（弹窗显示期间实时）：

| 探针 | 查询 | 是否命中 |
|---|---|---|
| `title_id_only` | `id=com.android.systemui:id/dialog_title` | false（短 id 不一致） |
| `title_text_regex_only` | `text=/要开始使用.*(录制\|投射)内容吗/` | **true**（id=`dialog_title`, package=`com.android.systemui`, bounds 98,501,622,602） |
| `title_id_and_text_regex` | 完整 id + regex | false |
| `title_id_and_text_string` | 完整 id + 完整文本 | false |
| `button1_id_only` | `id=android:id/button1` | false |
| `button1_id_and_clickable` | 完整 id + clickable=true | false |
| `button2_id_only` | `id=android:id/button2` | false |
| `text_立即开始` | `text="立即开始"` | **true**（id=`button1`, class=`android.widget.Button`, clickable=true, bounds 486,783,646,879） |

> 该诊断脚本同时暴露了 `acc.windows` / `acc.root` 不是顶层函数（`windowsErr` / `rootErr`），不影响选择器结论。

### 5.2 第二轮（修正选择器后，一次性成功）

脚本：`request-capture.node.js`；证据：`results/request-capture.result.json`、`results/request-capture.progress.log`、`results/capture-result.result.json`；MCP `engines.run_file` 返回 `status=finished, durationMs=8638, exception=""`。

| 时间（UTC） | ms（相对脚本启动） | 事件 | 关键数据 |
|---|---|---|---|
| 11:10:30.753 | 7 | `script_start` | pid 17861, Node v16.14.0, cwd `/storage/emulated/0/botjs/mcp` |
| 11:10:31.419 | 673 | `modules_loaded` | `accessibilityEnabled=true`；device `720×1280, 320dpi, density 2` |
| 11:10:31.452 | 706 | `baseline_ui` | `org.botjs.app / MainActivity`（Bot.js 前台） |
| 11:10:31.464 | 718 | `before_requestScreenCapture_call` | `orientation: 1 (AUTO)` |
| 11:10:31.487 | 741 | `after_requestScreenCapture_call` | `returnedPromise: true`（**调用返回，未崩溃**） |
| 11:10:32.065 | 1319 | `dialog_detected` | **请求调用后约 601ms**；`reasons` 10 个检查项（对应 §4 的 7 重约束）`activityOk/titleTextOk/titleIdentityOk/textOk/classOk/pkgOk/shortIdOk/clickableOk/boundsOk/cancelOk` **全部 true**；标题/按钮/取消快照见 §3.4 |
| 11:10:32.075 | 1329 | `before_click` | 开始点击“立即开始” |
| 11:10:32.090 | 1344 | `after_click` | **`ret: true`**（仅点击 1 次） |
| 11:10:32.451 | 1705 | `requestScreenCapture_resolved` | `capturerCtor: "ScreenCapturer"`；`latestImageOrNull/nextImage/stop` 均为 function（点击后约 361ms 授权返回） |
| 11:10:32.462 | 1716 | `auth_success` | 授权链路完成 |
| 11:10:32.584 | 1838 | `first_image_available` | 首帧可用 |
| 11:10:32.863 | 2117 | `capture_saved #1` | 无触发（授权后首帧）；720×1280；223,985 B；`reread.ok=true` |
| 11:10:33.586 | 2840 | `screen_change_triggered` | `input keyevent 25`（音量减，`code:0`） |
| 11:10:34.271 | 3525 | `capture_saved #2` | 720×1280；223,839 B；`reread.ok=true` |
| 11:10:34.952 | 4206 | `screen_change_triggered` | `input keyevent 25`（`code:0`） |
| 11:10:35.601 | 4855 | `capture_saved #3` | 720×1280；223,977 B；`reread.ok=true` |
| 11:10:36.314 | 5568 | `screen_change_triggered` | `input keyevent 24`（音量加，`code:0`） |
| 11:10:36.950 | 6204 | `capture_saved #4` | 720×1280；233,768 B；`reread.ok=true` |
| 11:10:37.679 | 6933 | `screen_change_triggered` | `input keyevent 24`（`code:0`） |
| 11:10:38.333 | 7587 | `capture_saved #5` | 720×1280；226,485 B；`reread.ok=true` |
| 11:10:38.654 | 7908 | `capturer_stopped` | `capturer.stop()` 释放成功 |
| 11:10:38.664 | 7918 | `script_finished` | `authSuccess=true; dialogPoll.iterations=20, foundCount=1, errors=0; clickAttempted=true, clickResult=true; capturerObtained=true; capturesSucceeded=5/5; distinctFrameHashes=5; authorizationSessionsUsed=1; reauthorizationCount=0; failureCategory=null` |

5 帧截图汇总（独立校验脚本 `capture-result.node.js`，MCP `status=finished, durationMs=1254, exception=""`）：

| 帧 | 触发 | 尺寸 | 字节数 | SHA-256（前 16 位） | `image.readImageSync` 复读 | 64 点采样：非黑比例 / 不同颜色数 | 校验 |
|---|---|---|---|---|---|---|---|
| capture-1.png | 授权后首帧 | 720×1280 | 223,985 | `b57a0ebd778193b2` | OK（720×1280） | 1.0 / 11 | PASS |
| capture-2.png | keyevent 25 | 720×1280 | 223,839 | `ecc49d5ddd6c6e95` | OK（720×1280） | 1.0 / 11 | PASS |
| capture-3.png | keyevent 25 | 720×1280 | 223,977 | `8302f83d76fb0398` | OK（720×1280） | 1.0 / 11 | PASS |
| capture-4.png | keyevent 24 | 720×1280 | 233,768 | `b7a75a26f8b4c385` | OK（720×1280） | 1.0 / 11 | PASS |
| capture-5.png | keyevent 24 | 720×1280 | 226,485 | `6f707cd401f07536` | OK（720×1280） | 1.0 / 12 | PASS |

- 独立校验脚本结论：`foundCount=5, passCount=5, uniqueHashCount=5, allPass=true`；`imageReadSyncAvailable=true, expectedFiveImages=true, allImagesPass=true, allHashesDistinct=true`。
- 本机人工查看其中 `capture-1.png` / `capture-3.png` / `capture-5.png`：为真实 720×1280 竖屏画面（Bot.js 文件列表界面；后段帧可见系统音量条浮层），不是黑屏、花屏或旧缓存；截图文件仅保留本地，未提交仓库。
- 5 次截图**全部复用同一授权会话与同一 `ScreenCapturer`**；请求只在 11:10:31.464 发起一次，之后 5 帧均通过 `latestImageOrNull()` / `nextImage()` 获取，没有重新发起授权，也未伪造 5 次独立授权。

---

## 6. 每一步测试状态与失败分类

### 6.1 步骤级判定

| # | 步骤 | 判定 | 说明 |
|---|---|---|---|
| 1 | Node.js 发起 MediaProjection 授权 | **PASS** | `requestScreenCapture({orientation:AUTO})` 返回 Promise；系统 `MediaProjectionPermissionActivity` 实际显示 |
| 2 | Node.js 检测系统授权窗口 | **PASS**（第二轮）/ 第一轮因脚本选择器错误 FAIL | 第二轮首次轮询即命中，`reasons` 10 项全 true；第一轮未命中是完整/短 id 写法问题，已在 §5.1 定位并修正 |
| 3 | Node.js 使用 Accessibility 定位授权按钮 | **PASS** | `acc.select({text:/^(立即开始…)$/, clickable:true}).firstOrNull()` 命中 `button1`；标题/取消按钮也通过属性读取校验 |
| 4 | Node.js 自动点击正确按钮 | **PASS** | 7 重约束全满足后 `await button.click()` → `true`；仅尝试 1 次 |
| 5 | 授权请求成功返回 | **PASS** | `requestScreenCapture_resolved`：`ScreenCapturer`；点击后约 361ms / 发起后约 964ms |
| 6 | Node.js 获取截图对象 | **PASS** | `ScreenCapturer` 含 `latestImageOrNull/nextImage/stop` 等；`awaitForImageAvailable` 正常返回 |
| 7 | Node.js 成功读取一帧并保存 PNG | **PASS** | 5 帧全部保存成功；首帧在授权后约 400ms 内可读 |
| 8 | 验证截图分辨率与图片有效性 | **PASS** | 5/5 为 720×1280；字节 223,839–233,768；64 点非黑采样 100%；SHA-256 全不同 |
| 9 | 保存图片可被 Bot.js `image` 模块重新读取 | **PASS** | 脚本内 `image.readImageSync` 复读 5/5；独立 `capture-result.node.js` 再复读 5/5 |
| 10 | 不崩溃下连续 ≥5 帧且不重复授权 | **PASS** | 同会话 5 帧；无 V8 FatalError；`authorizationSessionsUsed=1, reauthorizationCount=0` |

### 6.2 A–G 失败分类对应情况

| 分类 | 本轮情况 |
|---|---|
| A. Node.js 无法发起 MediaProjection 请求 | **NOT TRIGGERED**（两轮均成功发起并显示系统授权 Activity） |
| B. 请求可发起，但无障碍无法识别授权弹窗 | **NOT TRIGGERED（最终状态）**。第一轮表面现象是“请求已发起、脚本轮询 0 命中”，但只读探针证明弹窗存在且无障碍可以读取标题/按钮节点；根因是实验脚本用错 id 格式（完整 resource-id vs 短 id），修正选择器后第二轮 PASS。第一轮旧 JSON 中的 `A_or_B_node_cannot_initiate_or_detect_dialog` 为当时粗分类，按本表细化归为“实验脚本缺陷导致的检测失败”，不是 API/无障碍能力缺失 |
| C. 能识别弹窗但无法点击 | **NOT TRIGGERED**（`click()` 返回 `true`，弹窗关闭） |
| D. 点击成功但请求没有返回 | **NOT TRIGGERED**（点击后约 361ms Promise resolve） |
| E. 授权成功但无法获取截图对象 | **NOT TRIGGERED**（获得 `ScreenCapturer` 且方法齐全） |
| F. 能获取对象但无法读图 | **NOT TRIGGERED**（5/5 读图与保存成功） |
| G. 单次成功但连续运行不稳定 | **NOT TRIGGERED（5 帧范围内）**；>5 帧长稳仍为 NOT TESTED |

---

## 7. 成功标准逐项判定

| 成功标准 | 判定 | 证据 |
|---|---|---|
| Node.js 成功发起授权 | **PASS** | §5.2 `before/after_requestScreenCapture_call`；系统授权 Activity 显示 |
| 能检测到系统授权窗口 | **PASS** | §5.2 `dialog_detected` 全部约束 true（请求后约 601ms） |
| 自动点击正确的授权按钮 | **PASS** | §5.2 `before_click`/`after_click ret=true`；点击的是标题校验通过的 `button1` “立即开始” |
| 授权请求成功返回 | **PASS** | `requestScreenCapture_resolved`（`ScreenCapturer`） |
| 获得有效截图对象 | **PASS** | `ScreenCapturer` 具有 `latestImageOrNull/nextImage/stop` |
| 成功读取一帧 | **PASS** | `first_image_available` 后读取 720×1280；保存 PNG |
| 保存的图片可被 Bot.js image 模块重新读取 | **PASS** | 内联复读 5/5 + 独立校验 5/5 |
| 图片尺寸和内容有效 | **PASS** | 720×1280；223–233KB；64 点采样非黑 100%；11–12 种采样颜色；SHA-256 全不同；本机人工核对真实画面 |
| 不发生 V8 FatalError | **PASS（本轮两次调用均未发生）** | 两轮 MCP 均正常结束；progress 日志完整至 `script_finished`；logcat 无 `FatalError/Empty MaybeLocal`。历史 Phase 0 崩溃记录仍保留，未宣称根因已根除 |
| 连续 ≥5 次截图且不每次重新授权 | **PASS** | 同会话 5 帧；`authorizationSessionsUsed=1; reauthorizationCount=0`；`capture-1..5.png` 5 个不同哈希 |

**综合判定：满足 Phase 2A「Node.js MediaProjection 自动授权截图可行性」全部成功标准（限当前实测环境）。**

---

## 8. 错误与异常记录（完整）

1. **第一轮脚本超时（实验逻辑错误，非 API 崩溃）**
   - 现象：`Error: requestScreenCapture timeout after 45000ms`（progress 11:08:16.473，ms=45618）；`dialogPoll.iterations=132, foundCount=0, errors=0`。
   - 根因：`UiObject.id` 短 id 与完整 resource-id 不一致，第一轮脚本用完整 id 查询，导致漏检。
   - 处置：保留第一轮完整 JSON/日志/XML 证据；修正为文本查询 + package + 短 id + class + bounds + cancel 行对齐的多重约束；第二轮未再发生。
   - 遗留：第一轮超时后系统授权弹窗仍停留在前台（`mCurrentFocus=MediaProjectionPermissionActivity`），随后用 `adb shell input keyevent 4` 关闭，未点击“立即开始”；未发生崩溃。
2. **`dialog-probe.node.js` 初版辅助探查报错（非核心）**
   - `acc.windows is not a function`、`acc.root is not a function`：窗口/root 位于 `acc.accessibility` 实例上，不是顶层导出函数；不影响 `acc.select/text/firstOrNull` 探针结论。
3. **V8 FatalError 历史记录**
   - Phase 0 曾记录 `media_projection.requestScreenCapture` 触发 `FatalError(v8::ToLocalChecked): Empty MaybeLocal.`（无结果文件）。
   - 本轮按当前安装版本 1.0.4 源码签名调用 `requestScreenCapture({ orientation: Orientation.AUTO })`，两轮共 2 次调用均未复现 FatalError；第一轮的超时是选择器漏检，不是崩溃。两者差异原因尚未定位，因此不把历史崩溃标为“已修复/已根除”，继续作为已知运行风险记录；本轮亦未做循环重试。
4. **第二轮 logcat 非致命告警（均未影响实验）**
   - `W System.err: java.io.IOException: Is a directory`（Bot.js 主 Activity 线程，19:10:32.336，弹窗关闭返回界面瞬间；属系统/应用后台告警，授权与截图链路继续成功）。
   - `W InputManager-JNI: Input channel object '...MediaProjectionPermissionActivity (client)' was disposed without first being removed with the input manager!`（系统在弹窗关闭时的历史告警，两轮均出现，系统侧）。
   - `OpenCV/StaticHelper`：`Cannot load info library for OpenCV`、`failed lock verification and will run slower`（OpenCV 初始化提示，Mat 转 Image 正常）。
   - `PlutoV8 : 2727 Object(s) still exist in runtime`（第一轮超时后进程退出时，ms 见 logcat 19:08:20）；`PlutoV8 : 93 Object(s) still exist in runtime`（第二轮正常结束后，19:10:38.709）。属引擎退出时的对象残留计数提示，不是脚本异常；异常退出时残留数明显偏高，提示**长时间/异常路径的内存与句柄稳定性仍需后续验证（NOT TESTED）**。
5. **未观察到**：脚本 `uncaughtException` / `unhandledRejection`（均为 0 次）；`ScreenCaptureRequestError`；`ImageUnavailableError`；引擎挂起/重启；无障碍掉线。历史“偶发 Node 引擎挂起（根因未定位）”仍作为已知风险保留，本轮未出现不代表已消除。

---

## 9. 未验证项（NOT TESTED）

- 实时横屏 / 旋转切换（本轮仅 720×1280 竖屏 + `Orientation.AUTO`，未实际旋转屏幕验证横屏输出）；
- 锁屏、熄屏、Bot.js 处于后台、其他 App 前台的授权与截图；
- 不同 Android 版本、不同 OEM/ROM 的 MediaProjection 弹窗文案/节点 id/Activity 名差异、英文系统弹窗；
- VMOS、云手机、其他真机设备；
- 点击“取消”/拒绝授权的自动化处理路径、授权被拒绝后的再次请求流程；
- 多次独立授权会话、授权会话过期/断流、虚拟显示释放后的再次申请；
- 超过 5 帧的长时间连续截图稳定性、内存/句柄泄漏、与“偶发 Node 引擎挂起”的相关性；
- 正式 Screen Provider / Actions / Vision（本轮禁止进入，未做）；
- Rhino 方案（本轮禁止引入，未做）。

---

## 10. 给后续阶段（Phase 2B 前）的接口性输入（本报告不实施）

以下仅为通过 Phase 2A 后设计 Phase 2B Screen Provider 的建议输入，**本轮未修改正式代码，也未进入 2B**：

- 授权是**会话级**的：建议 Screen Provider 在会话内只申请一次，复用同一 `ScreenCapturer`，避免每次截图都弹授权；
- 授权弹窗识别不要依赖“允许/确定/立即开始”单个文本；复用本实验的 `package + activity + 标题节点身份 + 按钮短 id/class/clickable/bounds + 取消按钮同行` 多重约束；不满足则 fail-safe 不点击并上报；
- Bot.js Node 侧 `firstOrNull()` / `all()` / `UiObject.click()` 必须 `await`；`UiObject.id` 是短 id；
- 读帧后要在触发下一帧前保存/复制当前 `Image`，因为 `latestImageOrNull()` 获取新帧时会 recycle 上一 `Image`；
- `ScreenCapturer.stop()` 需在会话结束时调用，避免前台服务/虚拟显示残留；请求取消/拒绝路径应显式处理 `ScreenCaptureRequestError`；
- 授权期间 Bot.js 必须在前台；未来若在后台/锁屏使用，需单独验证，不应假设与前台相同；
- 5 帧连续成功只是初步稳定性证据；长稳与异常路径（取消、拒绝、超时后清理）留待 2B 或专项验证。

---

## 11. 复现文件与证据清单

| 路径 | 说明 |
|---|---|
| `experiments/node-media-projection/inspect.node.js` | API/环境只读调查脚本 |
| `experiments/node-media-projection/accessibility-monitor.node.js` | 无障碍只读观察脚本（含 `firstOrNull` Promise 验证） |
| `experiments/node-media-projection/dialog-probe.node.js` | 授权弹窗显示期间只读选择器探针（发现短 id） |
| `experiments/node-media-projection/request-capture.node.js` | 核心自动授权 + 5 帧抓取实验（单次 requestScreenCapture） |
| `experiments/node-media-projection/capture-result.node.js` | 5 帧 PNG 独立复读校验脚本 |
| `experiments/node-media-projection/README.md` | 实验说明、运行方式、限制 |
| `experiments/node-media-projection/results/inspect.result.json` | 第一轮阶段 API 调查结果 |
| `experiments/node-media-projection/results/accessibility-monitor.result.json` | 无障碍观察结果（修正后） |
| `experiments/node-media-projection/results/dialog-probe.result.json` | 实时弹窗 8 项选择器探针结果 |
| `experiments/node-media-projection/results/dialog-live.uiautomator.xml` | 实时授权弹窗 uiautomator XML（仅界面节点，无个人数据） |
| `experiments/node-media-projection/results/attempt1-request-capture.result.json` / `.progress.log` | 第一轮失败证据（选择器缺陷，完整保留） |
| `experiments/node-media-projection/results/request-capture.result.json` / `.progress.log` | 第二轮成功证据（逐步时间线、5 帧哈希与复读结果） |
| `experiments/node-media-projection/results/capture-result.result.json` | 独立校验结果（5/5 PASS） |
| `experiments/node-media-projection/results/capture-1..5.png` | 5 帧真实截图；**本地保留、不入库**（`.gitignore` 排除） |

**本轮结束，按要求停止：不开发 Rhino，不进入 Actions，不修改正式 Screen Provider，不开始 Phase 2B，等待架构师审核。**