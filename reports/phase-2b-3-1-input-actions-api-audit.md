# Phase 2B.3.1 — Bot.js Node Input Actions API Static Audit

- 阶段：Phase 2B.3.1
- 审计对象：Bot.js `org.botjs.app` 1.0.4 / Node.js 第二代 API（当前 MuMu 模拟器安装版本）
- 审计类型：**只读静态审计**。未实现 Actions，未执行点击、长按、滑动、手势、按键、Shell `input` 或任何界面操作。
- 证据目录：`tests/actions_api_audit/evidence/run1/`
- 完整 API 清单：`tests/actions_api_audit/evidence/run1/api_inventory.json`

> 标记约定：**[事实-F]** 表示由包内源码、类型声明或明文 DEX 直接确认；**[推断-I]** 表示基于静态代码的推导/风险判断，未做设备实测；**[建议-R]** 表示架构建议，本阶段不实施。

## 1. 结论摘要

- **[事实-F]** Node.js 引擎在 `assets/docs/api_index.json` 中列出 39 个页面，包含 `accessibility`、`shell`、`ui_object`、`ui_selector`、`device`；**不包含** `input`、`keys`、`root_automator` 页面。`input`、`keys` 只在 Rhino 引擎页面中出现。`root_automator` 虽然没有 Node API 索引页，但包内存在 `assets/v8/built_in_modules/root_automator.js`、`libautojs9.d.ts` 中 `declare module "root_automator"` 以及 Node 示例 `assets/sample/English/Node.js/root-automator2.js`。
- **[事实-F]** 当前 APK 的 Node 输入相关公开模块主要有四组：`accessibility`（无障碍坐标手势、全局动作、节点操作）、`shell`（`Tap/Swipe/SendKey/InputText` 与 Shell 能力）、`ui_object`/`ui_selector`（无障碍节点查询与节点动作）、`root_automator`（root/adb 触摸注入，含 `createRootAutomator`/`createRootAutomator2`）。没有独立的 Node `input.js`、`keys.js` 或 `automator.js`。
- **[事实-F]** `accessibility` 是唯一同时具备公开 Node 模块、类型声明、Node 示例，并覆盖坐标点击、长按、按住、滑动、连续路径、多手势和全局按键的输入通道；它依赖无障碍服务（`requiresService()`），不依赖 Root。其手势 Promise 只有 `resolve(true/false)`，JS 层没有 `reject`、超时或取消入口。
- **[推断-I]** `shell` 的高层输入函数（`Tap/Swipe/SendKey/InputText`）默认走 `createShell({root:true})`（`su`）；按 1.0.4 源码静态推导，如果先把默认选项设为 `adb:true`，`getSharedShell()` 会创建 `ShizukuShell`，而这些函数调用 `sh.exec(...)`，`ShizukuShell.exec()` 会直接抛错。该结论只来自源码，**未做运行时验证**。
- **[建议-R]** 后续 Phase 2B.3.2 设计 Actions 时，建议以 **`accessibility` 模块作为首选底层**；`root_automator2` 只在确认 root/Shizuku 可用并完成设备实测后作为备选；`shell` 高层 helper 不推荐作为主路径；Bot.js 内部 `org.botjs.api.core.accessibility.Accessibility` 不属于公开 Node API，不推荐依赖。

## 2. T1 — Bot.js 版本与 APK 身份

| 项目 | 结果 | 状态 |
| --- | --- | --- |
| 包名 | `org.botjs.app` | STATIC_CONFIRMED |
| versionName / versionCode | `1.0.4` / `10004` | STATIC_CONFIRMED |
| minSdk / targetSdk | 24 / 33 | STATIC_CONFIRMED |
| APK 大小 | `199,859,307` bytes | STATIC_CONFIRMED |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527dedded74e974175` | STATIC_CONFIRMED |
| 设备与 Phase 2B.2.3.5 对照 | T1 只读核对结果与本地审计副本一致，且与 Phase 2B.2.3.5 的 `runtime_capabilities.json` 记录一致（`emulator-5554`，Android 12 / SDK 32） | STATIC_CONFIRMED（历史只读记录） |

本阶段本地脚本重新计算了本地审计副本的大小与 SHA-256，见 `evidence/run1/apk_identity.json`；没有复制 APK 或 DEX 二进制到仓库。

## 3. 审计对象与证据范围

**[事实-F]** 审计读取的 APK 内文件及 SHA-256（完整清单见 `source_inventory.json`）：

- `assets/v8/built_in_modules/accessibility.js`：`47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561`（42,450 bytes）
- `assets/v8/built_in_modules/shell.js`
- `assets/v8/built_in_modules/root_automator.js`
- `assets/v8/built_in_modules/ui_object.js`、`lazy_ui_object.js`、`ui_selector.js`、`device.js`
- `assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts`
- `assets/docs/api_index.json`
- APK 顶层 `classes.dex`、`classes3.dex`、`classes6.dex`、`classes7.dex`、`classes8.dex` 等 DEX 的明文类/方法/指令（详见 `dex_callchain_audit.json`）

**[事实-F] 静态范围限制：**

- `com.stardust.view.accessibility.AccessibilityService`、`com.stardust.autojs.core.inputevent.RootAutomator2`、`com.stardust.autojs.core.inputevent.RootAutomator2$Companion`、`com.stardust.autojs.core.accessibility.AccessibilityBridge`、`com.stardust.autojs.core.shell.Shell` 的类描述符出现在 DEX 引用中，但**未在明文 DEX 中找到类定义**（`dex_callchain_audit.json` 的 `target_definition_scan` 记录 `plaintext_definition_found: false`）。这些类可能位于 APK 的加密/保护载荷中，本阶段没有解密，也没有修改 APK。
- 因此，Bot.js 无障碍服务基类内部实现、`RootAutomator2` 原生实现、`Shell` 原生实现的具体细节只能标为 `UNKNOWN`；不能把“明文 DEX 未见”写成“不存在”或“不可用”。
- 本阶段没有调用 `adb` 输入命令、没有操作模拟器界面、没有调用 MCP、没有执行任何输入动作或截图 API。

## 4. T2 — 输入动作 API 清单

完整逐项参数、返回值、异常路径和行号见 `evidence/run1/api_inventory.json`。以下为按功能类别的汇总。

### 4.1 坐标点击、长按、按住、滑动、连续手势

| 类别 | API 与位置 | 参数 / 返回值 / Promise | 坐标语义 | 依赖 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 坐标点击 | `accessibility.click(x,y)`<br>`accessibility.js:428-433`；类型 `7247` | `(x:number,y:number) -> Promise<boolean>`；必须 `await` 获取结果 | 文档：原点左上角，最大值等于屏幕分辨率；无 JS density/dp 转换、无边界校验 | 无障碍服务 | `MODULE_AVAILABLE`、`FUNCTION_AVAILABLE`、`STATIC_CONFIRMED`；`PERMISSION_GRANTED=NOT_TESTED`、`RUNTIME_TESTED=NOT_TESTED` |
| 长按 | `accessibility.longClick(x,y)`<br>`accessibility.js:434,450-455`；类型 `7263` | `-> Promise<boolean>`；内部 `press(x,y, LONG_PRESS_TIMEOUT)`，其中 `LONG_PRESS_TIMEOUT = ViewConfiguration.getLongPressTimeout() + 100`（动态值，未实测） | 同上 | 无障碍服务 | 同上 |
| 按住指定时间 | `accessibility.press(x,y,duration)`<br>`accessibility.js:475-480`；类型 `7283` | `(x,y,duration ms) -> Promise<boolean>` | 单点路径 `[{x,y}]`；无 duration 上下限校验 | 无障碍服务 | 同上 |
| 直线滑动 | `accessibility.swipe(x1,y1,x2,y2,duration)`<br>`accessibility.js:504-509`；类型 `7307` | `-> Promise<boolean>` | 两点折线；原样传给 Android `Path.moveTo/lineTo` | 无障碍服务 | 同上 |
| 单指路径手势 | `accessibility.performGesture(points,duration,delay=0)`<br>`accessibility.js:529-534`；类型 `7327` | `(points:Point[], duration:number, delay?:number) -> Promise<boolean>` | 折线路径；无 bounds/duration/delay 校验 | 无障碍服务 | 同上 |
| 多手势/多指 | `accessibility.performGestures(gestures)`<br>`accessibility.js:548-572`；类型 `7341` | `(gestures:StrokeDescription[]) -> Promise<boolean>`；函数本身非 `async`，参数/版本/服务错误会同步抛，返回的 Promise 只有 resolve | 每个 `StrokeDescription` 转为一条 stroke；`GestureDescription.Builder.addStroke()`；未校验最大 stroke 数、越界、并发 | 无障碍服务，Android N+ | 同上 |
| 手势描述 | `accessibility.StrokeDescription(points,duration,delay=0)`、`toAndroidStrokeDescription()`<br>`accessibility.js:1158-1207`；类型 `7697-7732` | `points` 非空才构造；构造 Android `GestureDescription.StrokeDescription(path, delay, duration)` | `Path.moveTo/lineTo` 原样使用坐标；无数字类型、越界、duration 校验 | 不依赖服务，仅构造对象 | `STATIC_CONFIRMED` |

**[事实-F] 手势 Promise 完成/取消语义：** `performGestures()` 使用 `promise((resolve) => { const succeed = service.dispatchGesture(gestureDescription, new classes.GestureResultCallback({ onCompleted: () => resolve(true), onCancelled: () => resolve(false) }), myEngine().handler); if (!succeed) resolve(false); })`（`accessibility.js:559-571`）。`GestureResultCallback` 在 `classes7.dex` 中继承 Android `AccessibilityService$GestureResultCallback`，`onCompleted`/`onCancelled` 回调 `IGestureResultCallback`；见 `dex_callchain_audit.json`。

### 4.2 全局动作与按键

| API | 位置 | 返回/Promise | 说明 | 状态 |
| --- | --- | --- | --- | --- |
| `accessibility.performGlobalAction(action)` | `accessibility.js:589-597`；类型 `7358` | **同步 `boolean`**，不需要 `await` | 先 `requiresService()`；数字直接传入；字符串转大写映射 `GLOBAL_ACTION_*` | `STATIC_CONFIRMED`；`RUNTIME_TESTED=NOT_TESTED` |
| `back/home/toggleRecents/openNotifications/openQuickSettings/togglePowerDialog/toggleSplitScreen/lockScreen/sendKeyCodeHeadsethook/triggerAccessibilityButton/triggerAccessibilityShortcut/showLauncherAllApps` | `accessibility.js:611-820`；类型 `7372-7526` | 同步 `boolean` | 全局动作封装；`toggleSplitScreen` 要求 Android N+，`lockScreen` 要求 Android P+，后四个要求 Android S+（Android 12+） | 同上 |
| `shell.SendKey(key)` | `shell.js:534-548`；类型 `4426` | `Promise<void>` | 执行 `input keyevent <key>`；数字直接使用，字符串转为 `KEYCODE_<大写>`；可传入音量键名/键码（未实测）；未知名称抛错 | `MODULE_AVAILABLE`、`FUNCTION_AVAILABLE`、`STATIC_CONFIRMED`；权限 `NOT_TESTED` |
| 专用音量键输入 API | 未在 `accessibility.js` 导出/类型中找到 | — | `accessibility` 只有全局动作，没有 volume key 专用封装；`shell.SendKey` 是 Shell 路径 | `NOT_FOUND`（accessibility 模块内） |

### 4.3 控件 / 选择器操作

| API | 位置 | 返回/Promise | 说明 | 状态 |
| --- | --- | --- | --- | --- |
| `accessibility.select(query?)` | `accessibility.js:898-906`；类型 `7587` | 返回 `UiSelector`（同步） | 默认 provider 在 `accessibility.js:1142-1145` 绑定为 `accessibility.rootOrNull()` | `STATIC_CONFIRMED` |
| `UiSelector` 查询方法 | `ui_selector.js:48-62,236-280,400-485`；类型 `6549-6881` | 多数返回 `Promise<UiObject|UiObject[]|null>` | `findFirst/last` 默认至少返回 1 个，默认 `timeout/maxRetries = Number.MAX_SAFE_INTEGER`、重试间隔 10 ms；无服务或节点不存在时可能长时间等待，除非显式设置 `timeout/maxRetries` | `STATIC_CONFIRMED`，异常等待风险 `[推断-I]` |
| `UiObject.click()` / `longClick()` | `lazy_ui_object.js:314-318,414-416`；类型 `1239,1253` | **同步 `boolean`** | `ACTION_CLICK = 0x10`、`ACTION_LONG_CLICK = 0x20`，调用 `javaObject.performAction(action)` | `STATIC_CONFIRMED`；依赖无障碍服务 |
| `UiObject.setText/scrollForward/scrollBackward/focus/clearFocus/select/clearSelection/accessibilityFocus/clearAccessibilityFocus/copy/paste/cut/expand/collapse/dismiss/showOnScreen/scrollToPosition/scrollUp/Down/Left/Right/pageUp/Down/Left/Right/contextClick` | `lazy_ui_object.js:320-407`；类型 `678-1822` | **同步 `boolean`**（`performAction` / `performActionWithExtras`） | 节点动作 ID 或 extras 参数 | `STATIC_CONFIRMED`；依赖无障碍服务 |
| `accessibility.clickText(text,index=0)` | `accessibility.js:923-932`；类型 `7604` | `Promise<boolean>` | 找到文本后向上找 `clickable` 祖先并调用 `UiObject.click()`；找不到返回 false | `STATIC_CONFIRMED` |
| `accessibility.inputText/setText/scrollForward/scrollBackward` | `accessibility.js:950-1028`；类型 `7622-7672` | `Promise<boolean>` | 对可编辑/可滑动节点调用 `setText` / `scrollForward` / `scrollBackward`；找不到节点返回 false | `STATIC_CONFIRMED` |

**[推断-I] `clickText` 静态细节：** `clickUiObject()`（`accessibility.js:1121-1140`）先向上寻找 `clickable` 祖先；找不到返回 `false`，找到后直接 `return o.click()`。后面的坐标点击分支位于 `if (o.clickable) return ...; else {}` 之后，按当前源码控制流不可达，因此 `clickText` 实际走节点 `ACTION_CLICK`，没有坐标点击回退。

### 4.4 Shell 高层输入函数

| API | 位置 | 返回 | 行为 / 风险 | 状态 |
| --- | --- | --- | --- | --- |
| `shell.Tap(x,y)` | `shell.js:447-452`；类型 `4356` | `Promise<void>` | `sh.exec('input tap x y')`；`assertNoError()` 在退出码非 0 时抛 Error | `STATIC_CONFIRMED`；`PERMISSION_GRANTED=NOT_TESTED` |
| `shell.Swipe(x1,y1,x2,y2,duration?)` | `shell.js:486-496`；类型 `4389` | `Promise<void>` | `input swipe ... [duration]`；省略 duration 走 Android `input` 默认 | 同上 |
| `shell.SendKey(key)` | `shell.js:534-548`；类型 `4426` | `Promise<void>` | `input keyevent ...`；字符串未知抛 Error | 同上 |
| `shell.InputText(text)` | `shell.js:582-587`；类型 `4459` | `Promise<void>` | `input text ...`；文档明确仅支持 ASCII、不支持中文 | 同上 |

**[推断-I] Shell 共享实例与 adb 模式静态缺陷：**

- `shell.js:225-229` 默认 `root:false, adb:false`；`getSharedShell()`（`595-607`）在 `adb` 为 false 时直接 `createShell({root:true})`，`computeOptions()`（`608-616`）选择 `initialCommand: 'su'`；因此 `Tap/Swipe/SendKey/InputText` 默认依赖 root shell，而不是普通 `sh`。
- 当 `setDefaultShellOptions({adb:true})` 后首次调用这些高层函数时，`getSharedShell()` 调用 `createShell()`，`createShell()`（`300-308`）因 `adb=true` 返回 `ShizukuShell`；而 `ShizukuShell.exec()`（`196-206`）直接抛出 `exec() is not supported for adb shell, please use submit() instead`。所以这些高层 helper 在 adb 模式下静态不可用；该问题未做运行时复现。
- `getSharedShell()` 会缓存 `sharedShell`（`595-607`），后续修改默认选项不会替换已创建的共享 shell。
- `ChildProcessShell`（`107-194`）通过 `spawn` 创建子进程，只监听 `stdout/stderr` 数据事件，JS 层没有显式监听 `error` 事件；启动失败（如无 `su`）时 `exec()` 的 Promise 是否会 settle 未实测，标为 `UNKNOWN`，不写成已证实的挂起结论。

### 4.5 RootAutomator 系列

| API | 位置 | 返回/Promise | 说明 | 状态 |
| --- | --- | --- | --- | --- |
| `root_automator.createRootAutomator(options?)` | `root_automator.js:461-493`；类型 `11319` | `Promise<RootAutomator>` | 需要 root 或 adb；若两者均未指定且默认均为 false，则强制 `root=true`；通过 `RootAutomatorEngine` 启动，`orientationAware` 默认 true | `MODULE_AVAILABLE`（bundle/type/Node 示例；API 索引页 `NOT_FOUND`）、`STATIC_CONFIRMED`、权限 `NOT_TESTED` |
| `RootAutomator.tap/swipe/press/longPress` | `root_automator.js:219-250`；类型 `10906-10963` | `Promise<void>` | `tap` 用 `TAP_TIMEOUT`；`longPress` 用 `getLongPressTimeout()+100`；`swipe` 按 `sampleMs=8` 线性插值；通过 `shell.submit()` 发 Linux 输入事件 | 同上 |
| `RootAutomator.touchDown/touchMove/touchUp` | `root_automator.js:252-297`；类型 `10977-11005` | JS 同步（返回 undefined）；类型声明 `void` | 支持 `id` 多指槽位；`touch()` 在 landscape 且 `orientationAware` 时做坐标转换；但低层 `touchMove()` 直接写 `ABS_MT_POSITION_X/Y`，**绕过** `touch()` 转换 | 同上；`STATIC_CONFIRMED` |
| `root_automator.createRootAutomator2(options?)` | `root_automator.js:565-575`；类型 `11391` | `Promise<RootAutomator2>` | 默认 `root:false, adb:false, cmd:'sh'` 时，若 `!adb && cmd==='sh'` 自动改为 `cmd='su'`；调用 `RootAutomator2Helper.create(new ShellOptions(cmd,adb))` | `MODULE_AVAILABLE`（同上）、`STATIC_CONFIRMED`（工厂/Helper）；原生命令细节 `UNKNOWN` |
| `RootAutomator2.tap/swipe/press/longPress` | `root_automator.js:339-350`；类型 `11087-11174` | `Promise<void>` | 通过回调 id 映射到 `pendingActions`，code=0 resolve，否则 reject Error | 同上 |
| `RootAutomator2.touchDown/touchMove/touchUp/flush/exit` | `root_automator.js:351-402`；类型 `11188-11276` | 多数 `Promise<void>`；`touchMove(x,y,id?)` 类型声明为 `void` 与 JS 返回 Promise **TYPE_CONFLICT**；`touchUp(undefined|number)` 直接返回 `javaObject.touchUp(...)`，**不经过 `exec()`/pendingActions** | 支持 pointer 数组；`flush()` 等待当前 pendingActions；`exit(forced!==true)` 先 flush（吞掉异常）再 `javaObject.exit()`；`process.on('exit')` 触发 `exit(true)` | 同上；类型缺陷与完成语义为 `STATIC_CONFIRMED` / `UNKNOWN` |

**[事实-F] DEX 对 RootAutomator2 的支持：** `classes6.dex` 存在 `org.autojs.autojspro.v8.api.automator.RootAutomator2Helper`（`create(ShellOptions) -> V8Promise`）及其内部类 `$a`；`$a.invokeSuspend` 调用 `RootAutomator2$Companion.getClassPathProvider().getAsync(...)`，并 `new-instance Lcom/stardust/autojs/core/inputevent/RootAutomator2;` 传入 `(String, ShellOptions)`。`RootAutomator2` 类本身不在明文 DEX 中定义，底层实现 `UNKNOWN`。

### 4.6 其他输入接口（内部桥接）与 NOT_FOUND

| 项目 | 证据 | 结论 / 状态 |
| --- | --- | --- |
| `org.botjs.api.core.accessibility.Accessibility` 静态方法 | `classes8.dex` 定义；包含 `touchDown(int,int[,int]) -> boolean`、`touchMove(...) -> boolean`、`touchUp(...) -> boolean` 等 14 个方法；字节码转到混淆类 `Ll1;->f/h/k` | 存在内部 native 桥接，但**不是 Node 公共模块**：没有 `built_in_modules` JS 文件、没有 Node API 索引页、没有类型声明；MCP 工具文档描述它支持 `click/long_click/swipe/gesture/touch_down/move/up` 等，但底层经 `Ll1` 不可静态确认。`MODULE_AVAILABLE=NOT_FOUND`（公开 Node 层），`STATIC_CONFIRMED`（仅 DEX 表面），实现/权限/清理 `UNKNOWN`，`RUNTIME_TESTED=NOT_TESTED` |
| `org.botjs.api.core.input.Input` | `classes7.dex` 定义；128 个方法，含 `IInputAidlService`、`keyCode`、`bindService` 等 AIDL 结构 | 是 Bot.js 内部输入法 AIDL 服务，不是 Node `input` 模块、不是触摸坐标 API；本阶段未调用。Node `require('input')` 状态为 `NOT_FOUND` |
| Node `keys` / `input` 模块 | Node API 索引 39 页无 `keys`、`input`；Rhino 索引有 `keys`、`input`；`built_in_modules` 无 `keys.js`/`input.js` | 对 Node 第二代 API 为 `NOT_FOUND` |
| `accessibility` 音量键专用方法 | `accessibility.js:611-820`、类型 `7342-7540` 无 volume key 专用封装 | `NOT_FOUND`；可用路径为 `shell.SendKey`（需权限，未实测） |
| `shell` 专用长按 helper | `shell.js` 只有 `Tap/Swipe/SendKey/InputText` | `NOT_FOUND`，不推断 |
| `root_automator` Node API 索引页 | `api_index.json` Node 页无 `root_automator`，但包内 JS/d.ts/Node 示例存在 | `NOT_FOUND`（仅索引页缺失），不等于模块不存在 |

## 5. T3 — 底层调用链与证据分层

### 5.1 Accessibility 手势链路

**[事实-F]** `accessibility.click/longClick/press/swipe/performGesture` → `performGestures([StrokeDescription...])` → `OS.requiresAndroidVersion(OS.ANDROID_N)` → 空数组检查 → `accessibilityInternal.requiresService()` → `new android.accessibilityservice.GestureDescription.Builder()` → `builder.addStroke(gesture.toAndroidStrokeDescription())` → `builder.build()` → `service.dispatchGesture(gestureDescription, new classes.GestureResultCallback({onCompleted, onCancelled}), myEngine().handler)`。`StrokeDescription.toAndroidStrokeDescription()` 使用 `new android.graphics.Path()`、`moveTo/lineTo`、`new GestureDescription.StrokeDescription(path, delay, duration)`。

- `requiresService()`（`accessibility.js:360-366`）在 `service` 为空时同步抛 `Error('accessibility service is not enabled')`。
- `GestureResultCallback` 在 `classes7.dex` 中继承 `android.accessibilityservice.AccessibilityService$GestureResultCallback`，构造器接受 `IGestureResultCallback`，`onCompleted/onCancelled` 委托给该接口（`dex_callchain_audit.json`）。
- `com.stardust.view.accessibility.AccessibilityService` 基类未在明文 DEX 中定义（`plaintext_definition_found: false`），因此无法从明文 DEX 继续追踪其 `dispatchGesture` 覆写/服务实现；只能确认 JS 调用点和 Android 回调类。

### 5.2 Shell 链路

**[事实-F]** `Tap/Swipe/SendKey/InputText` → `getSharedShell()` → `createShell(...)` → `ChildProcessShell`（`spawn('su')` 或 `spawn('sh')`）或 `ShizukuShell` → `sh.exec('input ...')` → `assertNoError(result)`。`ChildProcessShell` 通过 `stdin.write(cmd + '\necho MAGIC$?\n')` 执行并靠 MAGIC 行获取退出码；`ShizukuShell.submit()` 调用 `this.shell.exec(input)`，但 JS `ShizukuShell.exec()` 本身抛错。`com.stardust.autojs.core.shell.Shell` 未在明文 DEX 中定义，Java 侧底层 `UNKNOWN`。

### 5.3 RootAutomator 链路

**[事实-F]** `createRootAutomator` → `createShell` → `RootAutomatorEngine.Companion.getExecutablePath(context)` → `shell.submit('<exe> -d <inputDevice> -sw <device.width> -sh <device.height>')` → 监听 `"Start scanning input"` / exit code 行 → 返回 `RootAutomatorImpl`，动作经 `shell.submit()/sendEventInternal()` 发送输入事件字符串。`createRootAutomator2` → `RootAutomator2Helper.create(ShellOptions)`（DEX 已确认）→ `RootAutomator2$Companion.getClassPathProvider().getAsync()` → 构造 `RootAutomator2(String, ShellOptions)`；原生类实现未在明文 DEX 中定义。

### 5.4 证据分层标注

| 能力 | 表面存在 | 调用路径存在 | 当前环境权限可用 | 已通过设备输入实测 |
| --- | --- | --- | --- | --- |
| `accessibility.click/longClick/press/swipe/performGesture/performGestures` | `FUNCTION_AVAILABLE` | `STATIC_CONFIRMED`（JS→Android GestureDescription→dispatchGesture；回调 DEX 已确认） | `UNKNOWN/NOT_TESTED`（本阶段无输入调用；仅历史只读证据见下） | `NOT_TESTED` |
| `accessibility.performGlobalAction` 及封装 | `FUNCTION_AVAILABLE` | `STATIC_CONFIRMED`（同步调用 `service.performGlobalAction`） | `UNKNOWN/NOT_TESTED` | `NOT_TESTED` |
| `ui_object` / `ui_selector` 节点动作 | `FUNCTION_AVAILABLE` | `STATIC_CONFIRMED`（`javaObject.performAction`） | `UNKNOWN/NOT_TESTED` | `NOT_TESTED` |
| `shell.Tap/Swipe/SendKey/InputText` | `FUNCTION_AVAILABLE` | `STATIC_CONFIRMED`（JS 拼接 `input` 命令） | `UNKNOWN/NOT_TESTED`（默认 `su`；adb 高层 helper 静态有 `exec` 抛错） | `NOT_TESTED` |
| `root_automator`（v1/v2） | `FUNCTION_AVAILABLE`（bundle/type/sample） | v1 `STATIC_CONFIRMED`（JS 事件字符串）；v2 工厂/Helper `STATIC_CONFIRMED`，原生类 `UNKNOWN` | `UNKNOWN/NOT_TESTED` | `NOT_TESTED` |
| 内部 `org.botjs.api.core.accessibility.Accessibility` | DEX `STATIC_CONFIRMED`（非 Node 公共模块） | DEX 跳到混淆 `Ll1`，实现 `UNKNOWN` | `UNKNOWN/NOT_TESTED` | `NOT_TESTED` |

> **历史只读证据说明（不作为本阶段权限实测）：** Phase 2B.2.3.5 的 `runtime_capabilities.json` 记录过 Bot.js 无障碍服务已绑定（`bound: true`）、系统 `capabilitiesDecimal: 41`，包含 `CAPABILITY_CAN_RETRIEVE_WINDOW_CONTENT`、`CAPABILITY_CAN_REQUEST_FILTER_KEY_EVENTS`、`CAPABILITY_CAN_PERFORM_GESTURES`（0x29）。该记录来自历史只读查询；本阶段没有重新检查当前绑定状态，也没有执行任何手势；因此所有输入 API 的 `PERMISSION_GRANTED` 与 `RUNTIME_TESTED` 仍统一标记为 `NOT_TESTED`。

## 6. T4 — 坐标、方向与时长语义

| 检查项 | 静态证据 | 结论 / 状态 |
| --- | --- | --- |
| 坐标单位 | `accessibility.click` 文档（`accessibility.js:420-427`）写明原点左上角、最大值为屏幕分辨率；`GestureDescription`/`Path` 接收 JS 传入的数值 | **[事实-F]** 文档语义为屏幕坐标；是否严格物理像素由 Android 输入子系统决定，未做多设备实测；`STATIC_CONFIRMED`（文档/源码层面） |
| 原点 | 文档明确“左上角” | **[事实-F]** `STATIC_CONFIRMED`（文档） |
| density / dp 影响 | `click/press/swipe/performGesture/StrokeDescription` 中无 `density`、`dp`、`displayMetrics.density` 转换；`device.displayMetrics` 单独暴露 `density/densityDpi`（`device.js:821-832`） | **[事实-F]** JS 层不做 dp 转换；输入坐标是否等价物理像素需设备实测，未测项 `UNKNOWN` |
| 屏幕外 / 负坐标 / 越界处理 | `accessibility.js` 无边界检查；`StrokeDescription` 只检查 `points.length === 0`；`shell` 不校验；`root_automator` v1 不校验 | **[事实-F]** JS 无校验；Android framework / native 的越界、负值、屏幕外路径处理 `UNKNOWN`（未执行设备测试） |
| 横竖屏变化 | `accessibility` JS 无方向转换；`device.getScreenSize()` 首次读取时按 `display.getRotation()` 交换 `widthPixels/heightPixels`，但缓存 `_screenSize`（`device.js:785-797`）；`RootAutomator` v1 在 landscape + `orientationAware=true` 时发送 `X = device.screenWidth - y, Y = x`（`root_automator.js:163-188`），但低层 `touchMove()` 直接发送原始坐标（`289-297`）；v2 JS 无转换 | **[事实-F]** accessibility 方向行为交给 Android，`UNKNOWN`；v1 有明确横屏转换但高层与低层不一致；v2 `UNKNOWN`；`device.screenWidth/screenHeight` 首次读取后可能缓存旧方向尺寸（`[推断-I]` 静态风险） |
| duration / delay 范围 | `accessibility.press/swipe/performGesture/StrokeDescription` 无 min/max 校验；`shell.Swipe` 无校验；`root_automator` `tap`/`longPress` 使用动态 `ViewConfiguration` 超时值；`createRootAutomator2` 无校验 | **[事实-F]** JS 无范围限制；Android/native 拒绝或裁剪行为 `UNKNOWN`；`UNKNOWN` |
| 并发 / 手势重叠 | `performGestures()` 每次直接 `service.dispatchGesture(...)`，JS 无队列、互斥或取消；`shell` 共享 shell 顺序排队依赖 shell 本身；`RootAutomator2` 用 `pendingActions` 支持多 id | **[事实-F]** JS 无并发协调；并发调用行为、失败/取消语义 `UNKNOWN`（未测） |
| 多设备适配 | `device.screenWidth/screenHeight` 来自 `DisplayMetrics`，`displayMetrics` 暴露 `xdpi/ydpi/density`；accessibility 无 dp 转换；root_automator v1 依赖输入设备路径检测 | **[事实-F]** 坐标按设备像素传递；需按设备分辨率/方向适配；v2 原生兼容性 `UNKNOWN`；未做多设备实测 |

## 7. T5 — 方案比较与架构建议

| 评估维度 | A. `accessibility` 模块（无障碍手势/节点） | B. `shell` / `input` 命令 | C. `root_automator`（root/adb 事件注入） | D. 内部 `org.botjs.api.core.accessibility.Accessibility` |
| --- | --- | --- | --- | --- |
| Node.js 第二代 API 兼容性 | 高：Node API 索引页、内置模块、类型声明、Node 示例齐全 | 高（模块公开），但高层 helper 默认依赖 `su`；`adb:true` 静态有 `ShizukuShell.exec()` 抛错问题 | 中：bundle/类型/Node 示例存在，但 Node API 索引页缺失；依赖 root/Shizuku | 无公开 Node API；仅 DEX 内部静态方法 |
| 额外权限 | 无 Root 依赖；需无障碍服务启用并连接（历史只读记录 `bound:true`、含手势能力位；本阶段未重测） | Root 或 Shizuku adb；默认 `su`；无权限时不可用或失败（未测） | Root 或 Shizuku adb；v1 还需输入设备路径检测；权限未测 | 可能依赖无障碍/系统内部开关（MCP 文档提到坐标操作开关）；未确认 |
| 动作精度/能力 | 坐标点击、长按、按住、直线滑动、多节点路径、多 stroke 手势、全局动作、节点动作；没有持续 pointer id 的 touchDown/Move/Up 多指流（多 stroke 并发不等同持续多指控制，语义未测） | `input tap/swipe/keyevent/text`；Swipe 仅直线，无多指/多点路径；InputText 仅 ASCII；无专用长按 | 支持多指、动态路径、按住、点击；v1 有 `sampleMs` 插值；v2 原生行为未确认 | DEX 暴露 touchDown/Move/Up（可带 id），入口语义接近底层触摸流；底层实现 `Ll1` 不明 |
| 执行耗时 | 手势异步回调 `Promise<boolean>`，耗时随 duration；具体延迟未测 `UNKNOWN` | 每次命令经共享 shell 执行，启动/命令延迟未测；`su` 启动可能慢 | 事件注入按 `sampleMs`/duration 控制；v2 回调异步；耗时未测 | 未测 |
| Promise / 并发语义 | `click/longClick/press/swipe/performGesture` 返回 Promise；`performGestures` 仅 resolve，无 reject/timeout/cancel；`performGlobalAction` 同步；并发未协调 | 高层返回 `Promise<void>`；`assertNoError` 抛错；共享 shell 串行；`ShizukuShell.exec` 抛错；spawn 失败是否 settle 未测 | v1 高层返回 Promise；v2 通过 callback/pendingActions，非 0 reject；`touchUp(undefined|number)` 不经过 exec；`touchMove` 类型与实现冲突 | 同步返回 boolean；异常/线程/清理未知 |
| 多设备适配 | 依赖 Android 标准无障碍手势，坐标按像素；需适配屏幕分辨率与方向；无 dp 转换 | 依赖 root/Shizuku 与 `input` 命令行为；设备差异较大 | v1 依赖输入设备路径，官方文档也提示兼容性；v2 宣称更好兼容性但未实测 | 内部接口，版本兼容性无保证 |
| 是否可能阻塞脚本引擎 | Promise 等待若回调不触发可能长期 pending（与 `nextImage` 不同根因，但同样存在“等待无超时”风险）；`performGlobalAction` 同步调用 | `sh.exec()` 等待 shell 输出；无 `su`/spawn 失败是否挂起 `UNKNOWN` | v1 启动等待 `"Start scanning input"`，若未收到可能 pending；v2 `flush()`/`exec()` 等待 native callback，若丢失可能 pending | 同步调用，若 native 阻塞则阻塞（未测） |
| 是否适合统一 Actions 接口 | **最适合**：覆盖主要点击/长按/滑动/手势/按键需求，无需 root，Promise + boolean 易封装 | 仅适合作为辅助/按键 fallback；root 依赖、adb bug、无多指，不适合主接口 | 可作为高权限备选（多指/动态手势），但权限与兼容性门槛高 | 不适合：非公开 Node API，内部实现混淆 |

**[建议-R] 推荐方案（本阶段不实现）：**

1. 以 **A（`accessibility`）** 作为后续 Actions 模块的统一主底层。接口设计应显式 `await` 手势 Promise，并把 `true/false` 作为成功/失败；对 `performGestures()` 的同步异常（缺少服务、无手势、Android 版本不足、构建/参数异常）单独捕获。
2. Actions 包装层应自行处理：坐标范围校验（基于每次重新读取的屏幕尺寸）、动作串行化（避免依赖未定义的并发语义）、明确超时/用户取消后的上层状态（不能假设底层 Promise 会 settle，也不能把超时当成系统手势已取消）、日志记录和失败返回。不要把 `performGestures` 的“静默 pending”误判为成功。
3. `shell` 仅保留为后续可选辅助路径（例如确需媒体/音量键时评估 `SendKey`），且在确认 root 或 Shizuku 能力并修复/绕过 `ShizukuShell.exec()` 静态问题前，不用于主 Actions。
4. `root_automator2` 作为需要多指/高精度事件注入时的后评估备选；先确认设备 root/Shizuku 权限与 `RootAutomator2` 原生行为，再决定是否引入。
5. 不使用内部 `org.botjs.api.core.accessibility.Accessibility` 作为 Actions 底层；若未来官方文档公开对应 Node API，再重新审计。

## 8. 关键风险与未确认事项

**[事实-F] 静态确认的问题/限制：**

- `accessibility.performGestures()` 没有 `reject`、超时、取消或监听器清理路径；只处理 `dispatchGesture` 返回 false、`onCompleted`、`onCancelled` 三种结果。若回调不触发，Promise 保持 pending（本阶段未做运行触发）。
- `accessibility.performGestures()` 非 `async` 函数，`OS.requiresAndroidVersion()`、空手势、`requiresService()`、`GestureDescription.Builder`/`addStroke`/`build` 的错误是**同步抛出**，不是 Promise reject；包装层需要同时处理同步异常与 Promise 结果。
- `clickText`/`clickUiObject` 在无 `clickable` 祖先时返回 false；`clickUiObject` 的坐标回退分支按当前源码控制流不可达。
- `UiSelector` 默认 `timeout`/`maxRetries = Number.MAX_SAFE_INTEGER`，`retryInterval = 10ms`；`findFirst()`/`last()` 在无服务或节点缺失时可能长时间重试，必须由调用方显式设置超时/重试次数。
- `device.getScreenSize()` 首次读取后缓存 `_screenSize`；若先竖屏读取再旋转，`device.screenWidth/screenHeight` 可能返回旧方向尺寸（静态代码推导）。
- `shell.getSharedShell()` 默认使用 `root:true`（`su`）；`adb:true` 时返回 `ShizukuShell`，其 `exec()` 直接抛错，与 `Tap/Swipe/SendKey/InputText` 的 `sh.exec()` 调用不兼容；共享 shell 首次创建后缓存，后续 `setDefaultShellOptions` 不替换。
- `RootAutomator2` 的 `touchMove(x,y,id?)` 类型声明为 `void`，JS 实现返回 `exec()` Promise；`touchUp(undefined|number)` 直接返回 `javaObject.touchUp(...)`，不进入 `pendingActions`；类型与完成语义需后续实测。
- `RootAutomator` v1 高层 `touch()` 在横屏做坐标转换，但低层 `touchMove()` 直接发送原始 `ABS_MT_POSITION`；同一实例混用高层与低层坐标时存在坐标系不一致风险（静态推导）。

**[UNKNOWN] 未确认事项（不得当作事实或通过项）：**

- Android `dispatchGesture` 对越界、负坐标、屏幕外路径、duration/delay 上下限、并发手势和快速连续手势的实际行为。
- 当前设备上 `accessibility`、`shell`、`root_automator` 的实时权限状态（本阶段仅历史只读记录显示 Bot.js 服务绑定且 capabilities=41；未重新探测，未执行输入）。
- `RootAutomator2`、`RootAutomator2Helper` 的原生执行细节、设备兼容性与清理语义；`RootAutomator` v2 坐标/方向是否转换。
- `com.stardust.view.accessibility.AccessibilityService`、`com.stardust.autojs.core.shell.Shell` 在加密/保护载荷中的实现细节。
- Bot.js 内部桥接 `Ll1` 的实现、异常处理、线程模型以及与 MCP 工具文档的一致性。
- `ChildProcessShell` 在 `su` 不存在/启动失败时 `exec()` Promise 是否挂起；`createRootAutomator` 在未输出 start line 时是否无限等待。

## 9. 阶段安全边界与门禁

- 本阶段未调用 `click`、`longClick`、`swipe`、`gesture`、`press`、`back`、`home` 等任何输入动作。
- 未调用 `Shell input tap/swipe/keyevent/text` 或 `root_automator` 创建/动作；未修改无障碍服务状态、Android 设置或模拟器刷新率。
- 未修改 APK/Manifest/DEX/资源，未重打包/重签名/安装。
- 未修改 `platform/device.js`、`platform/capabilities.js`、`platform/screen-provider.js`、`main.node.js`；未新增正式 Actions 模块。
- 未调用 MCP、MediaProjection、ScreenCapturer 或 Accessibility Screenshot；D1 路线继续暂停等待 Bot.js 官方回复。
- **Phase 2B.2 资源管理保持 BLOCKED；Phase 2C 保持 NOT APPROVED；正式 Screen Provider 未接入 `main.node.js`。**
- 本阶段仅完成静态审计与证据准备，等待架构师独立审核；不自动进入 Actions 实现或设备输入实验。

## 10. 交付物

- `reports/phase-2b-3-1-input-actions-api-audit.md`（本报告）
- `tests/actions_api_audit/README.md`
- `tests/actions_api_audit/audit_input_actions.py`
- `tests/actions_api_audit/evidence/run1/`：
  - `apk_identity.json`
  - `api_index_node_engine.json`
  - `source_inventory.json`
  - `api_inventory.json`
  - `source_snippets.json`
  - `type_declarations.json`
  - `dex_callchain_audit.json`
  - `script_hashes.json`
  - `audit_stdout.txt`
