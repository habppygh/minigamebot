# Phase 2B.3.7 — Alternative Input Backend Feasibility & Selection Audit

- 阶段：Phase 2B.3.7
- 审计类型：**STATIC_ONLY**（只读静态审计；未执行任何设备输入、未修改生产代码/APK/设置/MCP）
- 基线提交：`71c8950d2815395569f8e259811049aaf87e296e`
- 审计对象：Bot.js 1.0.4 / `org.botjs.app`（`D:\botjs\audit\org.botjs.app-1.0.4-base.apk`）
- 机器可读对比矩阵：`reports/phase-2b-3-7-backend-comparison.json`
- 证据索引：`reports/phase-2b-3-7-evidence-index.md`
- 静态审计结果：`tests/actions/backend_audit/results/phase_2b_3_7_static_audit.json`
- 静态校验结果：`tests/actions/backend_audit/results/phase_2b_3_7_validation.result.json`

> 标记约定：`STATIC_CONFIRMED` = 由 APK 内源码、类型声明、DEX/Smali 或历史冻结证据直接确认；`DEVICE_VERIFIED_FAIL` = 历史真实设备运行已失败；`DEVICE_NOT_TESTED` = 本阶段未执行设备验证；`UNKNOWN` = 静态无法确认或本阶段未探测，不能写成 PASS。

---

## 1. 结论摘要与最终架构建议

1. **当前 `accessibility.click()` 不值得继续作为下一轮验证的默认坐标点击后端。** Phase 2B.3.6 与 retry1 两次真实设备单击均返回 `true` 但测试 UI `CLICK_COUNT` 未变化；Phase 2B.3.6.1 已确认 `true` 仅来自 `GestureResultCallback.onCompleted`，系统/框架根因仍为 **UNKNOWN**。继续在同一底层重复测试不会产生新的隔离证据。
2. **`performGesture` / `performGestures` / `StrokeDescription` / `swipe` / `press` / `longClick` 不是独立输入后端。** 它们全部汇合到 `performGestures()` → `service.dispatchGesture(...)`，与 `accessibility.click()` 共用同一底层派发路径；只是路径、multi-stroke 和多指封装不同（证据 E-A01、E-B01、E-B02）。
3. **`root_automator2` 是唯一值得进入下一轮最小受控设备验证的首选候选（C）。** 顶层 `classes6.dex` 存在 `RootAutomator2Helper` 绑定；APK 内嵌 `assets/template/template.apk` 的 `classes3.dex` / `classes4.dex` 定义了完整实现链：`su`/Shizuku → `app_process ... RootAutomator2Server` → 反射 `InputManager.getInstance()` / `InputManager.injectInputEvent(event, 2)`，不经过 `dispatchGesture`（证据 E-C01–E-C07）。
4. **但 `root_automator2` 的运行期适用性仍是 UNKNOWN，不是 PASS。** 其服务端 `RootAutomator2Server$a.b()` 丢弃 `Method.invoke` 的 Boolean 返回值并 `catch Throwable` 仅打印堆栈，随后主循环仍回写 `code=0`；因此 JS Promise resolve 只代表服务端读到了命令并回写响应，不代表系统接受注入或目标 View 收到点击。且顶层明文 DEX 中没有 `RootAutomator2` 类定义，实现来自内嵌模板 DEX，运行时是否加载同一份字节未被静态证明。
5. **Shell/ADB 路径不适合作为正式运行时后端。** `shell.Tap/Swipe` 默认依赖 `su` 执行设备内 `input tap/swipe`（不是宿主机 ADB）；`adb:true` 时高层 helper 会调用 `ShizukuShell.exec()` 并静态直接抛错；`shell.exec(cmd,{adb:true})` 走 Shizuku 远程进程且当前 Shizuku 状态未知；每次命令进程/远程调用开销、无动作级超时/取消、只返回 shell 退出码（证据 E-D01–E-D08）。
6. **Accessibility 节点动作（E）不是通用坐标点击替代，但底层与坐标手势不同。** `UiObject.click()` / `accessibility.clickText` 走 `AccessibilityNodeInfo.performAction(ACTION_CLICK=0x10)`，不共用 `dispatchGesture`；但仍依赖同一个 `AccessibilityService` 绑定和节点树，要求目标节点 `clickable=true`，对游戏/Canvas 适用性低，建议另立专项，不进入下一轮最小验证（证据 E-E01–E-E06）。
7. **不需要重写 Actions 队列核心架构。** 现有 `createActions({ backend })` 已支持注入后端、串行队列、调用方超时锁定队列和 `backendCompletionStatus` / `targetEffectStatus` 分层。若未来实施 `root_automator2` 后端，只需新增独立 adapter（`Promise<void>`→`true`、session 生命周期、root/Shizuku 错误映射、仅 tap 起步）；**本阶段不修改 `platform/actions.js`，不接入 `main.node.js`**。
8. **本阶段最终裁定：** 审计完成；唯一首选候选为 **C — `root_automator2`**，仅建议由架构师在下一份独立任务书中决定是否批准**最小受控设备验证**；**本阶段不批准、不实施、不执行任何设备输入**。

### 架构决策速查

| 架构师问题 | 本阶段回答 |
| --- | --- |
| 当前 `accessibility.click()` 是否继续作为默认坐标点击后端？ | **否**（不继续作为下一轮验证默认后端；保留已冻结历史实现，等待架构师决定后续） |
| `performGesture` 是否有独立于 `click` 的底层实现？ | **否**；同一 `performGestures → dispatchGesture` |
| `root_automator2` 是否值得作为下一候选？ | **是，唯一首选候选**；仅进入最小受控验证，不代表当前可用 |
| Shell/ADB 是否适合作为正式运行时后端？ | **否**（默认 root / Shizuku 限制、高层 helper `adb:true` 静态缺陷、无动作级超时取消、仅 shell 退出码） |
| 节点点击是否值得单独验证？ | **值得保留为独立低优先级专项，但不进入下一轮最小验证**；不能替代坐标点击 |
| 哪个候选最值得进入下一轮最小受控验证？ | **C — `root_automator2`** |
| 哪些候选暂时排除？ | B（同底层）、D1/D2（本阶段非首选）、E（非通用坐标）、宿主机 ADB（非运行时能力）、v1 `createRootAutomator`（不在本阶段范围） |
| 是否需要修改 Actions 架构？ | **不需要重写核心**；需要新增独立 backend adapter（后续阶段实施，本阶段不改代码） |

---

## 2. 固定基线、APK 身份与环境边界

### 2.1 基线

- 仓库：`D:\MiniGameBot`
- 基线提交：`71c8950d2815395569f8e259811049aaf87e296e`（`fix(actions): separate backend completion from target effect semantics`）
- 分支：`main`；本阶段开始前 `git status --short` 干净。
- 本阶段未重置、覆盖或改写历史提交；生产代码（`platform/actions.js` 等）保持基线内容不变。

### 2.2 APK 身份

| 项目 | 结果 | 来源 |
| --- | --- | --- |
| 本地审计副本 | `D:\botjs\audit\org.botjs.app-1.0.4-base.apk` | 本地静态读取 |
| 包名 / 版本 | `org.botjs.app` / `1.0.4`（versionCode `10004`） | 静态审计 JSON `apk.manifest_summary` |
| APK 大小 | `199,859,307` bytes | 本次重新计算 |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | 本次重新计算，匹配 `tests/actions_api_audit/evidence/run1/apk_identity.json` 与 Phase 2B.3.1/2B.3.6.1 历史记录 |
| 嵌套模板 | `assets/template/template.apk`（24,787,236 bytes） | APK 内条目 |
| 模板包名 / SHA-256 | `com.template.cn` / `1.0.1` / `94d1587ae7ec1a328e4626a197ff5bfda5ce0b32b65ef570035527be22cbd4a8` | 本次静态计算 |
| 顶层明文 DEX | 14 个（`classes.dex`–`classes14.dex`） | 本次扫描；另有受保护 `assets/baiduprotect*.dex` 未解密 |
| 关键资产哈希 | `accessibility.js` `47f4d62b...7c0561`；`shell.js` `7b22554d...ea90`；`root_automator.js` `b88c745c...d9a3e`；`lazy_ui_object.js` `c66d29a3...79a9` | 见 `static_audit.json` 的 `source_files` |

### 2.3 范围与限制

- 只读分析 APK 内 JS/DEX、仓库既有文件（含历史 `logs/last-startup.json` 只读记录）与本地 Git；未执行设备命令、未调用 Bot.js MCP、未调用 ADB、未截图、未切换应用、未修改 APK/设置/无障碍/MCP/生产代码。
- 顶层明文 DEX 不包含 `RootAutomator2` / `RootAutomator2Server` 类定义；这些实现位于 **APK 内嵌**的 `assets/template/template.apk` 的 `classes3.dex` 与 `classes4.dex`。这修正了 Phase 2B.3.1 当时仅扫描顶层明文 DEX 得到的 “RootAutomator2 原生实现 UNKNOWN”，但**不构成 Bot.js 运行时加载该内嵌副本的设备级证明**；该运行时绑定仍标 `UNVERIFIED/UNKNOWN`。
- 本阶段不读取当前设备状态；任何 “历史 RUNTIME_TESTED” 均来自 `logs/last-startup.json`（`startedAt=2026-12-27T10:05:49.685Z`），不是当前实时探测。

---

## 3. 候选路径 A–E 静态调查

### 3.1 A. Accessibility 坐标点击（当前正式候选）

**调用链（JS，证据 E-A01）：**

```text
accessibility.click(x, y) / accessibility.js:428-432
  -> press(x, y, TAB_TIMEOUT) / 431；TAB_TIMEOUT = ViewConfiguration.getTapTimeout()+50 / 412
  -> performGesture([{x, y}], duration) / 475-479
  -> performGestures([new StrokeDescription(points, duration, delay)]) / 529-533
  -> StrokeDescription.toAndroidStrokeDescription() / 1197-1205
       Path.moveTo(points[0].x, points[0].y); Path.lineTo(...)
       new GestureDescription.StrokeDescription(path, delay, duration)
  -> accessibilityInternal.requiresService() / 553
  -> new android.accessibilityservice.GestureDescription.Builder().addStroke(...).build() / 554-558
  -> service.dispatchGesture(gestureDescription, GestureResultCallback, handler) / 560-567
```

**底层返回语义（证据 E-A02）：**

| 事件 | Promise 结果 | 说明 |
| --- | --- | --- |
| `GestureResultCallback.onCompleted` | `resolve(true)` | 框架通知手势回调完成；**不证明目标 View 的 `onClick` 已执行** |
| `GestureResultCallback.onCancelled` | `resolve(false)` | 系统回调取消 |
| `dispatchGesture(...)` 同步返回 `false` | `resolve(false)` | 派发同步失败 |
| `requiresService()` 失败 / Android < N / 空 gestures | 同步抛异常 | 模块/版本前置失败 |

- `GestureResultCallback`（顶层 `classes7.dex`）继承 `AccessibilityService$GestureResultCallback`，`onCompleted/onCancelled` 直接转发给 `IGestureResultCallback`，无额外状态可读（E-A02）。
- JS 中没有其他可读取的手势派发状态；`performGestures()` 内没有 `reject`、超时、取消入口；Promise 仅 resolve 布尔值。
- `service` getter 返回 `accessibilityGlobals.getService()`（`accessibility.js:332-334`），`requiresService()` 在 `360` 行附近抛错；`windows` getter 读取 `service.getWindows()`（`277-284`），但 `click()` 路径**不使用**窗口层级或节点树。
- 无 JS 坐标转换：`Path.moveTo/lineTo` 直接使用传入的 `x/y`（E-A03）；`device.readDeviceInfo` 的 density/orientation 不参与该调用链；窗口/方向处理不在 Bot.js 点击代码中。
- 模板 `classes3.dex` 的同名 `com.stardust.view.accessibility.AccessibilityService` 方法列表中没有 `dispatchGesture` 定义；顶层 DEX 也没有 `dispatchGesture` 方法定义（E-A05）。Phase 2B.3.6.1 已记录 `dispatchGesture` 在 `android.jar` 为 `public final`，静态无法证明运行时 hook/系统输入层内部行为。

**结论：** `accessibility.click()` 的 `true` 是**回调层成功语义**，不是目标 UI 成功；Phase 2B.3.6/retry1 两次设备 FAIL（`CLICK_COUNT=0`）与本次静态复核一致；最终系统/框架根因仍为 **UNKNOWN**。

---

### 3.2 B. Accessibility 手势 API

- `performGesture(points, duration, delay=0)` 在 `accessibility.js:529-533` 只是 `performGestures([new StrokeDescription(points, duration, delay)])` 的封装（E-B01）。
- `performGestures(gestures)` 在 `548-572`：
  - `OS.requiresAndroidVersion(ANDROID_N)`；
  - `gestures.length === 0` 抛错；
  - `requiresService()`；
  - 每个 `StrokeDescription` 调 `toAndroidStrokeDescription()` 后 `builder.addStroke(...)`；
  - 最终 `service.dispatchGesture(...)` + `GestureResultCallback`（同一回调语义）。
- `StrokeDescription`（`1158-1207`）构造 `android.graphics.Path`，依次 `moveTo` / `lineTo`，然后 `GestureDescription.StrokeDescription(path, delay, duration)`；duration/delay 单位毫秒，坐标原样使用（E-A03、E-B01）。
- 多指/多 stroke：`GestureDescription.Builder.addStroke` 可添加多个 stroke；`swipe`、`press`、`longClick` 也分别通过 `performGesture` 汇入 `performGestures`（`450-508`；E-B02）。
- **独立性判定：否。** B 不是独立后端，只是同一 `dispatchGesture` 派发路径的路径/多指封装；若当前根因在 `dispatchGesture` 或其后的系统层，换 B 不会绕过。不能把 B 写成 “performGesture backend”，也不能将同一底层包装当作多个独立候选。

---

### 3.3 C. `root_automator2`（唯一首选候选）

#### 3.3.1 JS 入口与类型声明（E-C01、E-C06）

- `require('root_automator').createRootAutomator2(options)`：`root_automator.js:565-575`；类型声明 `libautojs9.d.ts:11391`；官方 Node 示例 `assets/sample/English/Node.js/root-automator2.js`。
- `computeOptions(options)`（`586-595`）：
  - 默认 `root:false, adb:false, cmd:'sh'`；
  - 随后 `createRootAutomator2` 中 `if (!adb && cmd === 'sh') cmd = 'su';`（`568-570`）——**默认未传参数也会走 `su`**；
  - `adb:true` 时走 `ShizukuShell`；否则调用 `RootAutomator2Helper.create(new ShellOptions(cmd, adb))`（`571`）。
- `RootAutomator2Impl`（`317-414`）：
  - `tap(x,y)` → `press(x,y,TAP_TIMEOUT)`（`339-341`）；`TAP_TIMEOUT = 5`（ms，`106`）；
  - `swipe`、`press`、`longPress`、`touchDown`、`touchMove` 均经 `exec()`（`392-401`）生成 `actionId` 并放入 `pendingActions`（`398-400`）；
  - Java 回调 `(id, code, msg)`（`325-337`）：`code === 0` → `deferred.resolve()`（Promise<void>），否则 `reject(new Error(...))`；
  - `flush()` 等待所有 `pendingActions`（`372-378`）；`exit(forced)` 非强制先 flush（吞异常）再 `javaObject.exit()`（`379-391`）；
  - `touchUp(undefined|number)` 直接 `return this.javaObject.touchUp(...)`（`357-365`），**绕过 `exec()`/pendingActions**，与 `touchUp(pointers)` 返回 Promise 不一致（类型/语义缺陷）；
  - 模块内无动作级 `timeout` 或 `cancel` API；`process.on('exit')` 触发 `exit(true)`。

#### 3.3.2 顶层 DEX 绑定与内嵌模板实现（E-C02–E-C05）

- **顶层 `classes6.dex`**：定义 `Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;` 与 `$a`；`create(ShellOptions)` 返回 `V8Promise`；`RootAutomator2Helper$a.invokeSuspend` 调用 `RootAutomator2$Companion.getClassPathProvider()`，随后 `new-instance Lcom/stardust/autojs/core/inputevent/RootAutomator2;`（E-C02）。
- **顶层明文 DEX 不包含** `Lcom/stardust/autojs/core/inputevent/RootAutomator2;`、`RootAutomator2Server`、`ShizukuShell` 的类定义；APK 另有受保护 `assets/baiduprotect*.dex`（未解密）。因此 Phase 2B.3.1 当时将这些类的底层实现标为 `UNKNOWN` 是有范围的结论。
- **内嵌模板 `assets/template/template.apk`**：
  - `classes3.dex` 定义 `RootAutomator2`、`RootAutomator2$Companion`、`RootAutomator2$readOutput$1`、`RootAutomator2$waitForResult$1`、`RootAutomator2Server`、`RootAutomator2Server$a`、`RootAutomator`、`RootAutomator$SimpleProcessShell`、`InputDevices`、`ShizukuShell`、`ShizukuShell$Companion` 等（E-C03、E-C07）；
  - `classes4.dex` 定义同描述符的 `Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;` 与 `$a`（与顶层 `classes6.dex` 的 helper 类签名一致）。
- **启动链（E-C03、E-C04）**：
  1. `RootAutomator2.<init>(String classPath, ShellOptions options)`：若 `options.getAdb()` 为 true，`new ShizukuShell(options.getCmd())`；否则 `new RootAutomator$SimpleProcessShell(options.getCmd())`；把 `CLASSPATH=classPath` 放入 `defaultEnv`，用 `Shell` 执行  
     `exec app_process -Djava.class.path=<classPath> /system/bin com.stardust.autojs.shell.RootAutomator2Server`；
  2. 启动 `readOutput()` 与 `waitForResult()` 协程；
  3. `RootAutomator2` 接收的 `classPath` 由 `RootAutomator2Helper$a` 通过 `RootAutomator2$Companion.getClassPathProvider()` 获取后传入（E-C02、E-C03）。
- **服务端（E-C04、E-C05）**：
  - `RootAutomator2Server.main` 从 stdin 读取 `(command, actionId)`：
    - `command=0` 退出；
    - `command=2` press：读 `actionId + x/y float + duration long`，生成 MotionEvent down/up（`MotionEvent.obtain` + `setSource(4098)`）；
    - `command=3` swipe：读 `actionId + x1/y1/x2/y2 + duration`，按时间插值 down/move/up；
    - `command=4` touch 事件（多指数组）：构造 PointerCoords/PointerProperties，`MotionEvent.obtain` 后 `RootAutomator2Server$a.b(event)`；
    - 每个动作处理完执行 `writeInt(1)`（响应 marker）、`writeInt(actionId)`、`writeInt(0)`（code=0）并 `flush()`（`main` 中 3 次 `DataOutputStream.writeInt`、1 次 `flush`）。
  - `RootAutomator2Server$a.<init>`：遍历 `InputDevice.getDeviceIds()`，找到第一个 `supportsSource(4098)` 的触屏 device id；反射 `android.hardware.input.InputManager.getDeclaredMethod("getInstance")` 并 `setAccessible(true)`；反射 `getDeclaredMethod("injectInputEvent", InputEvent.class, int.class)` 并 `setAccessible(true)`；
  - `RootAutomator2Server$a.a(...)`：`MotionEvent.obtain(...)`、`setSource(4098)`，随后调用 `$a.b(event)`；
  - `RootAutomator2Server$a.b(MotionEvent)`：日志 `"injectMotionEvent: "` 后，调用 `Method.invoke(inputManager, event, Integer.valueOf(2))`；**返回值（Boolean）被丢弃**；捕获 `Throwable` 仅 `printStackTrace()`；方法返回 `void`，主循环仍写 `code=0`。
  - `2` 是 `InputManager.INJECT_INPUT_EVENT_MODE_ASYNC`（mode 2，异步注入），无系统手势完成回调。
- **Shizuku 权限链（E-C07、E-D04）**：
  - `ShizukuShell` 构造要求 `ShizukuShell.Companion.isSupported()`（Android M+，否则抛 “Adb shell with Shizuku requires Android M (Android 6.0)”）；
  - `ShizukuShell.init` 使用 `ShizukuRemoteProcess`（来自 Shizuku 库）创建远程进程；
  - `ShizukuShell$Companion.checkPermission(Context)` 读取 Shizuku binder 授权，binder 未收到时抛 `IllegalStateException("binder haven't been received")`；
  - Manifest 声明 `rikka.shizuku.ShizukuProvider` 与 `moe.shizuku.manager.permission.API_V23`（`static_audit.json:apk.manifest_summary`）；`adb:true` 依赖 Shizuku 服务运行和授权，当前设备状态未知。
- **root 权限历史记录（E-C08）**：`logs/last-startup.json`（`startedAt: 2026-12-27T10:05:49.685Z`）中 `capabilities.capabilities.root` 记录 `status=RUNTIME_TESTED`、`checkAccessRoot=true`、`isRootAvailable=true`、`idRoot.code=0`、`stdout: uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0`；普通 shell 为 `uid=10052(u0_a52) ... untrusted_app`。**这是历史只读记录，不是本阶段当前实时探测。**

#### 3.3.3 完成语义、超时与风险

- Promise resolve 语义是 **“server ack code=0”**，不是“系统注入成功”或“目标 UI 点击成功”：`$a.b` 吞异常并丢弃 Boolean，主循环永远回写 code=0；server 进程退出/通信中断才触发 pending reject（`waitForResult`/`readOutput` 路径）。
- 无每动作超时/取消；`exit(true)` 只能结束整个 session/shell，不能取消单个 pending 动作；`touchUp` 可手动抬起但不等价于通用取消。
- `RootAutomator2Server` 作为高权限 `app_process` 进程运行，需清理；若 server 启动失败，首个动作可能等待 shell/服务退出后才 reject，具体时序未设备验证。
- 运行期风险：Android 12 隐藏 API `InputManager.getInstance/injectInputEvent` 反射可能被拒绝；`injectInputEvent` 返回值/异常可能被吞；`input mode=2` 异步；实际注入是否到达目标窗口、坐标映射/旋转是否符合当前 720×1280 竖屏，均需设备验证（**本阶段未执行**）。

---

### 3.4 D. Shell / ADB 输入

#### 3.4.1 路径与权限区分（E-D01–E-D08）

| 路径 | 实际实现 | 权限 | 是否宿主机 ADB | 说明 |
| --- | --- | --- | --- | --- |
| `shell.Tap/Swipe/SendKey/InputText`（默认） | `getSharedShell()` → `createShell({root:true})` → `ChildProcessShell` → `su` → `input tap/swipe/keyevent/text` | 设备 root（`su`） | 否（设备内 Shell） | 每次/共享 shell 子进程执行 Android `input` 命令；`assertNoError(code===0)` |
| `shell.Tap/Swipe`（`defaultOptions.adb=true`） | `getSharedShell()` → `createShell()` → JS `ShizukuShell`；调用 `sh.exec(...)` | Shizuku | 否（设备内 Shizuku 远程进程） | **静态不可用**：`ShizukuShell.exec()`（`shell.js:204-206`）直接抛 `exec() is not supported for adb shell, please use submit() instead` |
| `shell.exec(cmd, {adb:true})` | `shell.js:340-355` → `classes.ShizukuShell.Companion.exec(cmd, cmd, env, 'io')` → 模板 `ShizukuShell$Companion.execCommand` → `ShizukuRemoteProcess.waitFor()` | Shizuku 服务 + 授权 | 否（设备内 Shizuku 远程进程） | 可用性取决于 Shizuku 安装/运行/授权（当前 UNKNOWN）；返回 `ExecutionResult`（code/result/error） |
| `shell.exec(cmd, {root:false})` / 普通 `sh` | `ChildProcessShell` spawn `sh` | 普通应用 uid | 否 | 静态上普通 uid 不具备 `INJECT_EVENTS` 等注入能力，`input tap` 对外应用不可用（未执行验证） |
| 宿主机 ADB / 外部 `adb shell input tap` | 不在 Bot.js 脚本公开 API 内 | 宿主机 ADB | 是 | **不能误认为 Bot.js 脚本运行时能力**；不在候选矩阵内 |

- `shell.js:300-308` `createShell`：`adb` 为 true → `new ShizukuShell`，否则 `new ChildProcessShell(cmd,{env})`；
- `shell.js:595-607` `getSharedShell`：`const { adb } = computeOptions({}); const shell = adb ? createShell() : createShell({root:true});` 并缓存 `sharedShell`；
- `shell.js:608-616` `computeOptions`：默认 `root:false, adb:false`，`root` 决定 `initialCommand: root ? "su" : "sh"`；
- `Tap`（`447-452`）与 `Swipe`（`486-497`）只执行命令并检查退出码；`CheckAccess`/`isRootAvailable`（`385-416`）只做权限检查，不是输入。

#### 3.4.2 语义与适用性

- Promise：`Tap/Swipe` 为 `Promise<void>`，Shell 退出码非 0 抛 Error；`exec({adb:true})` 为 `Promise<ExecutionResult>`（code/result/error）；均无动作级 `timeout`/`cancel`。
- 完成语义：Shell 命令退出码 0，**不是目标 UI 确认**；`input` 内部注入模式/退出码与窗口效果的对应关系未静态证实。
- 当前环境适用性：默认 root 路径只有在当前 `su` 可用且 `input` 命令可注入时才有意义；历史 root 记录支持“有 root”，但本阶段未验证 `input tap`；Shizuku 未验证；因此为 `UNKNOWN / 低优先级备选`，不推荐作为正式运行时后端。

---

### 3.5 E. Accessibility 节点动作

- 实际实现不是 `ui_object.js` 中的类方法（该类只包装 `javaObject` 与基础方法，不含 `click()`），而是运行时 `LazyUiObject`（`lazy_ui_object.js`）：
  - `const ACTION_CLICK = 0x00000010;`（`134`）；
  - `click() { return this.performAction(ACTION_CLICK); }`（`314-316`）；
  - `performAction(action) { return this.javaObject.performAction(action); }`（`414-416`）；
  - `boundsInScreen` 通过 `javaObject.getBoundsInScreen(r)` 读取（`207-209`）（E-E01）。
- 节点来源：`UiSelector.defaultUiObjectProvider = () => { const root = exports.accessibility.rootOrNull(); ... }`（`accessibility.js:1142-1148`）→ `AccessibilityService.getRootInActiveWindow()`（`rootOrNull` `266-276`）；`select` 在 `898-906`；`clickText` 在 `923-931`，`clickUiObject` 在 `1121-1140` 向上找 `clickable` 祖先并调用 `o.click()`（`1130-1131`）；其后的坐标回退代码位于 `if (o.clickable) return o.click(); else {}` 之后，静态控制流下不可达（E-E02、E-E03）。
- 返回/完成语义：`UiObject.click()` 同步 `boolean`，直接来自 `javaObject.performAction(ACTION_CLICK)`；`accessibility.clickText` 等是 async wrapper `Promise<boolean>`；返回 `true` 只表示框架接受/执行节点动作请求，不证明 View `onClick` 或 UI 变化；`performAction` 无完成回调，需要外部只读 UI 树（如 `CLICK_COUNT`/`lastEvent`）验证（E-E04）。
- 超时/取消：节点动作无内建超时/取消；`UiSelector` 默认 `_timeout = Number.MAX_SAFE_INTEGER`、`_maxRetries = Number.MAX_SAFE_INTEGER`（`ui_selector.js:54-55`），不显式设置可能长时间等待（E-E05）。
- 与 A 的关系：不共用 `dispatchGesture`，但共享同一个 `AccessibilityService` 绑定、权限和节点树；对 Canvas/自绘/游戏界面通常没有可点击节点；对测试 UI 的理论按钮节点需只读 UI 树确认 `clickable=true` 后再另行授权验证。**本阶段不执行节点查询或点击。**

---

## 4. 输入后端对比矩阵

> 完整逐字段值（含证据引用）见 `reports/phase-2b-3-7-backend-comparison.json`。下表按任务书要求列出 14 个维度与 6 个候选（A/B/C/D1/D2/E），值为简写。

| 维度 | A `accessibility.click` | B `accessibility` 手势 API | C `root_automator2` | D1 `shell.Tap/Swipe`（默认 root） | D2 `shell.exec({adb:true})` / ShizukuShell | E Accessibility 节点动作 |
| --- | --- | --- | --- | --- | --- | --- |
| API 来源 | 官方公开 API（accessibility 模块） | 官方公开 API（accessibility 模块） | 内置 API（root_automator；类型/示例存在，API 索引页无） | 官方公开 API（shell 模块） | 官方公开 API（shell.exec + ShellOptions.adb→Shizuku） | 官方公开 API（lazy_ui_object / ui_selector / accessibility.select/clickText） |
| 实际入口 | `accessibility.js:428-432 → 475-479 → 529-533 → 548-572` | `accessibility.js:529-572, 1158-1207` | `root_automator.js:565-575 → RootAutomator2Helper.create → RootAutomator2 → RootAutomator2Server` | `shell.js:447-452/486-497 → getSharedShell → ChildProcessShell` | `shell.js:340-355 → ShizukuShell.Companion.exec` | `lazy_ui_object.js:314-318/414-423`；`accessibility.js:898-906/1121-1148` |
| 底层路径 | `AccessibilityService.dispatchGesture` | **同一** `dispatchGesture`（同 A） | `su`/Shizuku → `app_process` → 反射 `InputManager.injectInputEvent(event, 2)` | 设备内 `su` → `input tap/swipe` 命令 → 系统输入注入 | Shizuku 远程进程 → 设备命令（如 `input tap`） | `AccessibilityNodeInfo.performAction(0x10)` |
| 是否独立（与 `accessibility.click`） | SELF（本项） | **否，共用底层** | **是**（静态；运行时 DEX 绑定未设备确认） | 是（不共用 dispatchGesture；与 C 都到 InputManager） | 是（不共用 dispatchGesture） | 部分独立（不共用 dispatchGesture；共享 AccessibilityService） |
| 权限要求 | 无障碍服务 | 无障碍服务 | 默认 root（`su`）；`adb:true` 走 Shizuku（服务+API_V23 授权） | 默认 root（`su`）；adb=true 时高层 helper 静态抛错 | Shizuku 服务 + 授权 | 无障碍服务 + 节点 clickable/可见 |
| 坐标语义 | 物理 px；无 JS 换算/方向转换 | 物理 px；无 JS 换算；多 stroke 路径 | 物理 px（float 直接入 MotionEvent）；无 JS 换算；系统映射未证实 | 命令参数 px；无 JS 换算 | 由 Shell 命令决定（px 字符串） | 无坐标（节点动作） |
| Promise 语义 | Promise<boolean>；只 resolve(±)；无 reject/timeout/cancel | 同 A；空/版本/服务错同步抛 | Promise<void>；`code=0` resolve，否则 reject；`tap=5ms`；`touchUp` 绕过 pending | Promise<void>；退出码非 0 抛错；无动作超时/取消 | Promise<ExecutionResult>；无超时/取消 | `click()` 同步 boolean；wrapper 为 Promise<boolean>；无动作超时/取消 |
| 完成语义 | 派发接受 + onCompleted；非目标 UI | 同 A | 服务端 ack `(1,id,0)`；注入返回值/异常被吞；mode=2 异步；非目标 UI | Shell 退出码 0；非目标 UI | 远程进程退出码/stdout/stderr；非目标 UI | performAction 返回布尔；非 UI 效果确认 |
| 目标 UI 确认 | 无 | 无 | 无（需外部只读 UI 树） | 无 | 无 | 无内建；可外部只读 UI 树对比 |
| 超时能力 | 无（Actions 外层超时不释放队列） | 无 | 无（仅外层） | 无 | 无 | 无（selector 可配置 timeout/maxRetries） |
| 取消能力 | 无（仅系统 onCancelled 回调） | 无 | 无单动作取消；`exit(true)` 仅全局结束 session | 无单动作取消；可退出共享 shell | 无单动作取消；可 destroy 远程进程 | 无 |
| Node.js 16 兼容性 | 已确认（静态；App 运行时） | 已确认（静态；App 运行时） | 已确认（静态；内置模块/类型/示例；未执行） | 已确认（静态；App 运行时） | 已确认（静态；App 运行时） | 已确认（静态；App 运行时） |
| 当前环境适用性 | **不可行**（两次设备 FAIL；根因 UNKNOWN） | **不可行作为独立替代**（同底层） | **UNKNOWN**（历史 root 记录支持；当前实时/隐藏 API/注入未验证）→ 可取唯一首选验证 | UNKNOWN / 低优先级备选（未验证 `su+input tap`；adb helper 静态坏） | UNKNOWN（Shizuku 状态未探测） | 非通用坐标后端；需节点 clickable，未验证 |
| 后续测试风险 | 同路径重复无新证据；无法证真 | 无法绕过当前 UNKNOWN 根因 | 高权限；隐藏 API/反射；异常被吞；无超时/取消；app_process 生命周期 | su/Shell 依赖；进程开销；命令拼接；adb:true 静态缺陷 | 需安装/授权 Shizuku；环境变量多；无超时/取消 | 节点不可点击/遮挡/无限重试；仅适用有节点 UI |

---

## 5. 已确认、已排除与 UNKNOWN

### 5.1 已确认（STATIC_CONFIRMED / 历史冻结）

- APK SHA-256 与历史 `apk_identity.json` 完全一致。
- A/B 共用 `performGestures → service.dispatchGesture`；`true` 仅绑定 `onCompleted`，非目标 View 点击成功。
- `root_automator2` 在顶层 `classes6.dex` 有 `RootAutomator2Helper` 绑定；模板 `classes3.dex` 定义 `RootAutomator2`/`RootAutomator2Server`/`$a`/`ShizukuShell`，模板 `classes4.dex` 定义 `RootAutomator2Helper`；调用链最终使用反射 `InputManager.injectInputEvent(event, 2)`。
- `RootAutomator2Server.main` 固定写 `(1, actionId, 0)`；`$a.b` 丢弃 `Method.invoke` 返回值并 `catch Throwable` 只打印堆栈。
- `root_automator2` 默认无参调用因 `!adb && cmd==='sh'` 改为 `su`；`tap` 使用 `TAP_TIMEOUT=5ms`。
- `shell.Tap/Swipe` 默认 `getSharedShell → createShell({root:true}) → su`；`adb:true` 高层 helper 因 `ShizukuShell.exec()` 抛错而静态不可用；`shell.exec(cmd,{adb:true})` 走 ShizukuShell.Companion.exec 而非宿主机 ADB。
- 节点动作 `UiObject.click` 实际在 `lazy_ui_object.js` 走 `performAction(ACTION_CLICK=0x10)`，默认 provider 为 `accessibility.rootOrNull()`。
- 历史 `logs/last-startup.json` 记录过 `su` uid=0 成功（`startedAt=2026-12-27T10:05:49.685Z`）。

### 5.2 已排除

- `performGesture/performGestures` 是独立输入后端（否，同 A 底层）。
- 将坐标换算/dp-density/已采样窗口遮挡列为 Phase 2B.3.6 FAIL 的已证实根因（Phase 2B.3.6.1 已排除；最终根因仍 UNKNOWN）。
- 宿主机 ADB 转发是 Bot.js 脚本运行时能力（否）。
- `root_automator2` Promise resolve 等于系统注入成功/目标 View 点击成功（否）。
- `root_automator2` 与 `accessibility` 共用 dispatcher（否；静态实现链独立于 `dispatchGesture`）。
- 节点点击是通用坐标点击替代（否；需 clickable 节点且依赖同一无障碍服务）。

### 5.3 UNKNOWN（不得写成 PASS）

- Phase 2B.3.6/retry1 返回 `true` 但 `CLICK_COUNT` 未变化的最终系统/框架根因：**UNKNOWN**。
- Bot.js 1.0.4 运行时是否实际加载 `assets/template/template.apk` 中这份 `RootAutomator2` DEX 副本（顶层明文 DEX 无该类；另有受保护 `baiduprotect*.dex`）：**UNKNOWN / 未设备验证**。
- 当前实时设备 root/Shizuku/无障碍状态：本阶段禁止探测；仅历史 root 记录，当前 **UNKNOWN**。
- Android 12 上 `app_process` 以 `su` 运行反射 `InputManager.getInstance/injectInputEvent(..., 2)` 是否被隐藏 API 限制/权限拒绝、是否真正注入：**UNKNOWN**。
- `root_automator2` 服务端启动失败/挂起时首个 Promise settle 行为、shell exit 时 pending 动作 reject 时序：**UNKNOWN**。
- Shell `input tap` 退出码与目标 UI 的对应关系、Shizuku 是否安装/授权：**UNKNOWN**。
- 节点动作对当前测试 UI/游戏画布的实际节点是否存在、是否 clickable、`performAction` 返回值与 UI 变化关系：**UNKNOWN**（本阶段禁止节点查询/点击）。
- Node.js v16.14.0 下 `root_automator2` 实际运行兼容性：仅静态确认，运行时 **UNVERIFIED**。

---

## 6. 首选候选、排除理由与安全边界

### 6.1 首选候选：C — `root_automator2`

选择理由：

1. **静态调用链真正独立于 `accessibility.dispatchGesture`**：通过 `su`/Shizuku 启动 `app_process` 服务端，反射 `InputManager.injectInputEvent(event, 2)`，与 A/B 不同底层；且 E 节点动作共享无障碍服务、不适用于通用坐标。
2. **公开入口与可复核实现证据齐全**：内置 JS 模块 + 类型声明 + 官方 Node 示例 + 顶层 `classes6.dex` Helper + 模板 `classes3.dex/classes4.dex` 实现；所有方法/字符串均可在 `static_audit.json` 复核。
3. **历史 root 可行记录支持低风险起步**：`logs/last-startup.json` 记录过 `su` uid=0（历史，不是当前实时）；默认 root 路径不需要先引入 Shizuku 变量。
4. **更接近 Actions 的持久动作模型**：server 进程常驻、动作级 `actionId`/Promise 与 `flush()`，比 D1 每次 `input` 命令更适合作为未来串行队列后端基础。

选择是“**进入下一轮最小受控设备验证**”，不是“当前已批准或已验证可用”；若运行期权限/隐藏 API/目标效果不成立，立即退回 BLOCKED。

### 6.2 不推荐候选及理由

- **A**：两次设备 FAIL 且根因 UNKNOWN；`true` 只是 `onCompleted`；不再做同路径重复设备测试。
- **B**：与 A 同底层 `dispatchGesture`；多指/路径封装不改变派发路径，不能隔离根因。
- **D1/D2**：默认 root 的 Shell `input` 每次命令进程开销高且只是退出码；`adb:true` 高层 helper 静态不可用；`exec({adb:true})` 依赖 Shizuku 服务且当前状态未知；本阶段不引入额外环境变量。
- **E**：节点动作不是通用坐标输入；要求节点 clickable/可见，游戏/Canvas 适用性低；与 A/B 共享同一 AccessibilityService；本阶段禁止节点查询/点击。
- **宿主机 ADB**：不是 Bot.js 脚本运行时 API；不能把 MCP/外部 ADB 能力误写成脚本内后端。
- **createRootAutomator（v1）**：不在任务指定 C（root_automator2）审计深度内；不列入本次候选，不优先于 v2。

### 6.3 下一轮最小设备验证建议（仅建议，未批准）

> 本节只是给架构师的后续任务书输入；**本阶段不批准、不执行**。

1. **只读 preflight**：确认基线/干净工作区、APK SHA-256 与历史一致、设备在线且测试 UI 在前台（只读）；只读查询 root 状态（`shell.checkAccess("root")` / `isRootAvailable()`，不执行 `input`）；不修改 APK、无障碍、设置、MCP。
2. **独立最小脚本**：仅 `require('root_automator')`，仅 `createRootAutomator2({root:true})` 一次；记录创建耗时/resolve/reject/错误文本；不启用 Shizuku。
3. **单次显式时长点击**：由于 `root_automator2.tap` 内部使用 `TAP_TIMEOUT=5ms`，首轮建议使用 `ra.press(360,240,50)`（或架构师指定 duration）对测试 UI 按钮中心执行**唯一一次**动作；若任务书指定 `tap`，需记录 `5ms` 这一变量。不重试、不滑、不长按、不多指。
4. **只读目标确认**：通过只读 UI 树/状态读取验证 `CLICK_COUNT` / `lastEvent` 是否变化；Promise resolve 但 UI 未变化仍判 FAIL，不写成成功。
5. **清理与停止条件**：`ra.exit(true)` 结束本次 server；任何权限检查失败、APK 哈希不一致、create/tap 超时或 reject、目标 UI 未变化 → 立即停止并保留证据；不自动切换 Shell/Shizuku/节点动作。
6. **成功判据**：会话建立成功（短超时内）+ 单次动作 Promise settle 且记录耗时 + 测试 UI 出现预期状态变化 + 无 unhandledRejection/残留进程/系统变更；否则 FAIL/UNKNOWN。

---

## 7. 与当前 Actions API 的兼容性

现有 `platform/actions.js`（基线 `71c8950...`）已提供：

- `createActions({ backend })`：可注入任意 `backend.dispatch(request)`（`platform/actions.js:488-511`）；默认 `createAccessibilityBackend` 仅调用 `accessibility` 模块；
- 单队列串行 FIFO（`pump`/`execute`，`938-961`/`899-935`）；
- 执行前读取最新屏幕并做边界校验（`readScreenSnapshot`/`validateBounds`，`331-390`）；
- 调用方超时只拒绝调用方、底层 Promise 未 settle 前队列保持锁定（`onTimeout`/`finish`，`605-690`/`743-897`）；
- `backendCompletionStatus`（后端层）与 `targetEffectStatus`（始终 `UNVERIFIED`）分离（`62-76`，`760-795`）。

若未来实现 `root_automator2` adapter（本阶段不实施）：

1. `dispatch(request)` 映射 `tap/longPress/press/swipe` 到 `ra.press/longPress/swipe`；Promise<void> resolve 时返回 `true`（或 adapter 内部完成），但**不得**把 `targetEffectStatus` 改为 `CONFIRMED`；
2. `gesture/gestures` 没有等效高层 `performGesture`/`StrokeDescription` API，需另行设计 `touchDown/touchMove/touchUp` 或排除；`globalAction` 不支持；
3. 需要 session 生命周期管理（初始化 `createRootAutomator2`、退出 `ra.exit(true)`、进程清理）和 root/Shizuku/隐藏 API 错误映射；不要复用无障碍权限错误分类误判；
4. 无每动作 timeout/cancel；现有 Actions 的超时锁定语义继续适用，但 adapter 不应伪造 `cancelConfirmed=true`；
5. 只需要新增独立 backend + adapter，不需要重写队列核心。**本阶段不修改生产代码。**

---

## 8. 安全与权限风险

- `root_automator2` 属于高权限输入：需要 root 或 Shizuku；隐藏 API 反射/`injectInputEvent` 可能影响系统输入；必须最小权限、单动作、仅在测试 UI。
- 服务端 `catch Throwable` + 丢弃 `Method.invoke` 返回值 + 固定 `code=0` 导致 **Promise resolve 不能证明注入成功**；必须外部只读确认目标 UI。
- 注入模式 2 为异步且无系统手势完成回调；无动作级超时/取消，若挂起可能使 Actions 队列在调用方超时后仍锁定。
- `app_process` 服务端/`su` 进程需要清理；服务端启动失败、shell 退出或进程残留需在后续任务中定义诊断与停止条件。
- Shell 路径需 root/Shizuku，`input` 命令内部行为未静态证实；`adb:true` 高层 helper 静态失败会制造额外混淆。
- 节点动作依赖同一无障碍服务与 clickable 节点；不应用于 Canvas/无节点场景，且 `performAction` 返回 `true` 不等于 `onClick` 已执行。
- 本阶段严格遵守只读门禁：**未调用** `actions.click`、`accessibility.click`、`longClick`、`press`、`swipe`、`gesture`、`gestures`、`UiObject.click`、任何节点输入、任何 Shell/ADB 输入命令；**未**启动/切换/关闭设备应用；**未**截图/MediaProjection；**未**修改无障碍服务、Android 设置、MuMu/15FPS、Bot.js APK、MCP 配置、`platform/actions.js`、`main.node.js`；未执行设备补测。

---

## 9. 交付物与可复现性

新增：

- `reports/phase-2b-3-7-alternative-input-backend-audit.md`（本报告）
- `reports/phase-2b-3-7-backend-comparison.json`（机器可读输入后端对比矩阵与架构决策）
- `reports/phase-2b-3-7-evidence-index.md`（证据 ID、文件/行号/DEX 方法定位）
- `tests/actions/backend_audit/static_audit.py`（只读静态审计脚本）
- `tests/actions/backend_audit/validate_audit.node.js`（JSON/Markdown/基线静态校验脚本，Node.js 16 兼容）
- `tests/actions/backend_audit/results/phase_2b_3_7_static_audit.json`
- `tests/actions/backend_audit/results/phase_2b_3_7_validation.result.json`
- `tests/actions/backend_audit/README.md`

复现命令（只读，使用本地 host Python/Node 16，不调用设备）：

```powershell
Set-Location D:\MiniGameBot
python tests\actions\backend_audit\static_audit.py
& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\backend_audit\validate_audit.node.js
```

---

## 10. 阶段裁定与停止条件

- 本阶段 **静态审计完成**：A–E 五类候选路径均已调查；对比矩阵 14 个维度 × 6 个候选完整；所有结论可追溯至源码行号、类型声明、DEX 方法/指令或历史冻结记录。
- **唯一首选候选：C — `root_automator2`**（仅推荐进入下一轮最小受控设备验证）。
- **当前未批准任何设备输入、未修改 Actions 架构/生产代码、未修改 APK/系统设置/MCP。**
- 本报告、对比 JSON、证据索引与静态审计脚本/结果提交后立即停止，等待架构师独立审核及下一阶段任务书。