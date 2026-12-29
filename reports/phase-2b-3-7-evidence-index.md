# Phase 2B.3.7 — Evidence Index

- 阶段：Phase 2B.3.7
- 基线提交：`71c8950d2815395569f8e259811049aaf87e296e`
- 审计类型：`STATIC_ONLY`（没有设备调用、没有 APK/生产代码修改）
- APK：`D:\botjs\audit\org.botjs.app-1.0.4-base.apk`
- APK SHA-256：`07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`（199,859,307 bytes；与 `tests/actions_api_audit/evidence/run1/apk_identity.json` 一致）
- 嵌套模板：`assets/template/template.apk`，SHA-256 `94d1587ae7ec1a328e4626a197ff5bfda5ce0b32b65ef570035527be22cbd4a8`，24,787,236 bytes，包 `com.template.cn` 1.0.1（`classes.dex`–`classes11.dex`）
- 机器可读证据：`tests/actions/backend_audit/results/phase_2b_3_7_static_audit.json`
- 复现脚本：`tests/actions/backend_audit/static_audit.py`

> 约定：`STATIC_CONFIRMED` = 由 APK 内 JS/类型声明/DEX 指令直接确认；`HISTORICAL_FROZEN` = 引用已冻结的 Phase 2B.3.6/2B.3.6.1 历史证据，不在本阶段重跑；`UNKNOWN` = 静态无法确认或本阶段未探测，不能写成 PASS。

---

## 1. 源文件与哈希清单（本次从 APK 内存读取；未复制二进制）

| APK 条目 | 大小（bytes） | SHA-256 | 行数 | 用途 |
| --- | ---: | --- | ---: | --- |
| `assets/v8/built_in_modules/accessibility.js` | 42,450 | `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561` | 1326 | A/B/E：click、gesture、node selector |
| `assets/v8/built_in_modules/shell.js` | 23,653 | `7b22554d273b4267a7dcb497a752fe4bd7f7f7c190598233cf19261f53e71a90` | 617 | D：Shell/Tap/Swipe/ShizukuShell |
| `assets/v8/built_in_modules/root_automator.js` | 23,508 | `b88c745c82613bf63097a9302f502857579ac09018b52895af34a6f5567d9a3e` | 596 | C：createRootAutomator2/RootAutomator2Impl |
| `assets/v8/built_in_modules/lazy_ui_object.js` | 14,358 | `c66d29a355fa595b9e8e8568b61ccbb4a6ac1903f946d6153057d2f1e3eb79a9` | 451 | E：UiObject 运行时实现（performAction） |
| `assets/v8/built_in_modules/ui_object.js` | 5,106 | `92d7b25f8e1cd594571032b9522db1cb15496a776cc6f4b4811f3decbc7f9bf1` | 224 | E：仅基础包装，无 click 实现 |
| `assets/v8/built_in_modules/ui_selector.js` | 15,130 | `74e8db9b17ce4f4139e0c1c28a4459542d2bd712ea8a44744cb9141daf166cb3` | 585 | E：selector 默认 provider/重试默认值 |
| `assets/.../@autojs/types-pro9/libautojs9.d.ts` | 579,417 | `fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab` | 15587 | A/B/C/D/E 类型声明 |
| `assets/sample/English/Node.js/root-automator2.js` | 1,250 | `16070e0ad383ba31b3ecd9563fc775e2a3283a3a8b9ea76066b56e0fdc00fee4` | 52 | C 官方 Node 示例 |
| `assets/sample/English/Node.js/shell.js` | 1,138 | `ee2c03c8602c9e0ce8ae9dd2a084ad33337c4c724deef95a0b74b75ca91f8488` | 36 | D 官方 Node 示例 |
| `assets/sample/English/Node.js/Accessibility/click_swipe.js` | 723 | `8dc2c7406256c6ba6691a36e08ab901dcb132e4073a0de4be5468d64849b6b58` | 20 | A 官方 Node 示例 |

路径缩写 `assets/.../@autojs/types-pro9/libautojs9.d.ts` 完整条目为：
`assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts`。

**顶层/模板 DEX 边界：**

- 顶层 `classes.dex`–`classes14.dex` 已全部扫描；`classes6.dex` 定义 `RootAutomator2Helper`/`$a` 与 `GestureResultCallback` 的同层辅助类，`classes7.dex` 定义 `GestureResultCallback`。
- 顶层明文 DEX **不含** `RootAutomator2`、`RootAutomator2Server`、`ShizukuShell` 类定义；APK 内另有受保护 `assets/baiduprotect*.dex`（未解密/未修改）。
- 内嵌 `assets/template/template.apk` 的 `classes3.dex` 定义 `RootAutomator2`、`RootAutomator2Server`、`RootAutomator2Server$a`、`RootAutomator2$...`、`RootAutomator`、`RootAutomator$SimpleProcessShell`、`ShizukuShell`、`ShizukuShell$Companion`、`InputDevices`；`classes4.dex` 定义同名 `RootAutomator2Helper`/`$a`。

---

## 2. 证据 ID 索引

### 2.1 A — `accessibility.click()` 复核

| 证据 ID | 结论 | 可复核位置 | 状态 |
| --- | --- | --- | --- |
| E-A01 | `click(x,y)` → `press(x,y,TAB_TIMEOUT)` → `performGesture([{x,y}], duration)` → `performGestures([StrokeDescription])` → `service.dispatchGesture(...)`；`TAB_TIMEOUT = ViewConfiguration.getTapTimeout()+50` | `assets/v8/built_in_modules/accessibility.js`：`TAB_TIMEOUT` 412；`click` 428–432；`press` 475–479；`performGesture` 529–533；`performGestures` 548–572；`dispatchGesture` 560–567 | `STATIC_CONFIRMED` |
| E-A02 | 返回值语义：`onCompleted`→`resolve(true)`；`onCancelled`→`resolve(false)`；`dispatchGesture` 同步 false→`resolve(false)`；无 reject/timeout/cancel；`GestureResultCallback` 直接转发回调 | `accessibility.js:559-571`；顶层 `classes7.dex` `Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;` 的 `onCompleted/onCancelled`（`static_audit.json:dex_evidence.gesture_dex_checks`）；`static_audit.json:js_evidence.A_accessibility_click` | `STATIC_CONFIRMED` |
| E-A03 | 坐标与路径：`StrokeDescription` 用 `android.graphics.Path.moveTo/lineTo` 原样使用 `points.x/y`，无 dp/density/orientation 转换；`service` getter 取 `accessibilityGlobals.getService()`；`requiresService()` 无服务抛错；`windows` getter 仅 `service.getWindows()`，`click()` 不读取窗口层级 | `accessibility.js:1158-1207`（`toAndroidStrokeDescription` 1197–1205）；`service` getter 332–334；`requiresService` 360 起；`windows` 277–284；`static_audit.json:js_evidence.A_accessibility_click` | `STATIC_CONFIRMED` |
| E-A04 | Phase 2B.3.6 / retry1 两次真实设备 `accessibility.click()` 均返回 `true`，但目标测试 UI `CLICK_COUNT=0`、`lastEvent=NONE`；系统/框架根因 UNKNOWN | 历史冻结证据：`reports/phase-2b-3-6-controlled-single-tap.md`、`reports/phase-2b-3-6-retry1-single-tap.md`、`reports/phase-2b-3-6-1-accessibility-click-static-investigation.md`、`tests/actions/device_input_test/phase_2b_3_6_1/`（本阶段未重跑设备） | `HISTORICAL_FROZEN / DEVICE_VERIFIED_FAIL` |
| E-A05 | `dispatchGesture` 底层为 Android 框架方法；顶层/模板 `com.stardust.view.accessibility.AccessibilityService` 均无 `dispatchGesture` 方法定义（无覆写）；Phase 2B.3.6.1 已确认 `android.jar` 中为 `public final` | 本次扫描 `static_audit.json:dex_evidence.definition_matrix`（`top_dispatchGesture_method_definitions=[]`、`template_dispatchGesture_method_definitions=[]`、`template_accessibility_service_has_dispatchGesture_override=false`）；历史 `reports/phase-2b-3-6-1-accessibility-click-static-investigation.md` §2 | `STATIC_CONFIRMED`（Android 框架约束来自历史冻结证据 + 本次无覆写扫描） |

### 2.2 B — Accessibility 手势 API

| 证据 ID | 结论 | 可复核位置 | 状态 |
| --- | --- | --- | --- |
| E-B01 | `performGesture` 只是 `performGestures([new StrokeDescription(points,duration,delay)])` 的封装；`performGestures` 检查 Android N、非空数组、`requiresService()`、`GestureDescription.Builder.addStroke(...)`、`dispatchGesture`；支持多 stroke/multi-touch 数据结构 | `accessibility.js:529-533`、`548-572`；`StrokeDescription` 1158–1207 | `STATIC_CONFIRMED` |
| E-B02 | `swipe`（504–509）、`press`（475–479）、`longClick`（450–455）都通过 `performGesture` 进入同一 `performGestures → dispatchGesture`；无独立派发路径；无 timeout/cancel/reject 语义 | `accessibility.js:450-509`、`475-479`、`504-509`；`static_audit.json:js_evidence.B_accessibility_gesture_api` | `STATIC_CONFIRMED` |

### 2.3 C — `root_automator2`

| 证据 ID | 结论 | 可复核位置 | 状态 |
| --- | --- | --- | --- |
| E-C01 | JS 入口 `createRootAutomator2(options)` → `RootAutomator2Helper.create(new ShellOptions(cmd, adb))`；默认 `computeOptions` 得 `cmd='sh'`，随后 `if (!adb && cmd==='sh') cmd='su'`；类型声明 `createRootAutomator2(options?: ShellOptions): Promise<RootAutomator2>`（d.ts:11391）；官方 Node 示例存在 | `root_automator.js:565-575`、`586-595`（`computeOptions`）；`libautojs9.d.ts:11059`（`RootAutomator2` 接口）、`11391`；`assets/sample/English/Node.js/root-automator2.js` | `STATIC_CONFIRMED` |
| E-C02 | 顶层 `classes6.dex` 定义 `Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;` 与 `$a`；`create(ShellOptions)` 返回 `V8Promise`；`$a.invokeSuspend` 调用 `RootAutomator2$Companion.getClassPathProvider()` 后执行 `new-instance Lcom/stardust/autojs/core/inputevent/RootAutomator2;`；顶层明文 DEX **无** `RootAutomator2` 类定义 | 本次 DEX 扫描 `static_audit.json:dex_evidence.top_level_summary.classes6.dex`、`definition_matrix`；`root_automator2_dex_checks.helper_invoke` | `STATIC_CONFIRMED`（顶层绑定/缺失）；`UNKNOWN`（运行时加载来源） |
| E-C03 | 模板 `classes3.dex` 定义 `Lcom/stardust/autojs/core/inputevent/RootAutomator2;`；构造函数依据 `ShellOptions.getAdb()` 选择 `ShizukuShell` 或 `RootAutomator$SimpleProcessShell`，将 `CLASSPATH` 设为 `classPath`，通过 `Shell.exec` 执行 `exec app_process -Djava.class.path=<classPath> /system/bin com.stardust.autojs.shell.RootAutomator2Server`，随后启动 `readOutput()`、`waitForResult()`；`classPath` 由 Helper 的 `getClassPathProvider()` 获取并传入；模板 `classes4.dex` 定义同名 `RootAutomator2Helper`/`$a` | `static_audit.json:dex_evidence.template_summary.classes3.dex`（`RootAutomator2.<init>` 75 条指令）；`classes4.dex`（`RootAutomator2Helper`）；`root_automator2_dex_checks.root_automator2_ctor` | `STATIC_CONFIRMED`（内嵌模板 DEX）；运行时绑定 `UNKNOWN` |
| E-C04 | `RootAutomator2Server.main` 读取 `(command, actionId)`，支持 press(2)/swipe(3)/touch(4)/exit(0)；每个动作处理后在 `DataOutputStream` 写 `marker=1`、`actionId`、`code=0` 并 `flush`（3 次 `writeInt`、1 次 `flush`）；`RootAutomator2Server$a.<init>` 用 `InputDevice.getDeviceIds()` 查找 `supportsSource(4098)` 设备，反射 `InputManager.getDeclaredMethod("getInstance")` 与 `getDeclaredMethod("injectInputEvent", InputEvent.class, int.class)` 并 `setAccessible(true)` | `static_audit.json:dex_evidence.root_automator2_dex_checks.server_main`（190 条指令；`writeInt`×3、`flush`×1）；`server_a_init`（40 条指令） | `STATIC_CONFIRMED` |
| E-C05 | `RootAutomator2Server$a.a` 构造 `MotionEvent.obtain(...)`、`setSource(4098)` 后调用 `$a.b`；`$a.b` 日志 `"injectMotionEvent: "`，`Integer.valueOf(2)` 作为 mode 参数调用反射 `Method.invoke(InputManager, event, 2)`，**返回值被丢弃**，`catch Throwable` 仅 `printStackTrace()` 后返回 void；主循环不因异常改变 code=0 | `static_audit.json:dex_evidence.root_automator2_dex_checks.server_a_motion_event`（`MotionEvent;->obtain`、`setSource`、`4098`）；`server_a_inject`（`injectMotionEvent: `、`Method;->invoke`、`Throwable;->printStackTrace`、20 条指令）；`server_inject_mode_2=true` | `STATIC_CONFIRMED` |
| E-C06 | JS 侧 `RootAutomator2Impl`：`tap(x,y) -> press(x,y,TAP_TIMEOUT)`，`TAP_TIMEOUT=5ms`（`root_automator.js:105-106`，`tap` 339–340）；`exec()` 生成 actionId 放入 `pendingActions`；Java 回调 `code===0` resolve、否则 reject Error；`touchUp(undefined|number)` 直接调用 `javaObject.touchUp(...)` 绕过 `pendingActions`；`flush`/`exit`；无 timeout/cancel；`process.on('exit')` 触发 `exit(true)` | `root_automator.js:105-106, 317-414`；`static_audit.json:js_evidence.C_root_automator2`（`tap_timeout_5ms`、`impl_callback_code_zero_resolve`、`touchUp_bypass` 等） | `STATIC_CONFIRMED` |
| E-C07 | Shizuku 权限链：`ShizukuShell` 要求 Android M+（`isSupported()`，否则 `Adb shell with Shizuku requires Android M (Android 6.0)`）；`init` 使用 `ShizukuRemoteProcess`；`ShizukuShell$Companion.checkPermission` 读取 Shizuku binder 授权（binder 未收到抛 `IllegalStateException("binder haven't been received")`）；共享 `execCommand` 创建 `ShizukuRemoteProcess` 并 `waitFor()`；Manifest 声明 `rikka.shizuku.ShizukuProvider` 与 `moe.shizuku.manager.permission.API_V23`，并声明 `android.permission.BIND_ACCESSIBILITY_SERVICE`、`android.permission.INJECT_EVENTS`、`android.permission.ACCESS_SUPERUSER` 等 | 模板 `classes3.dex` `ShizukuShell`/`ShizukuShell$Companion` 方法（`static_audit.json:dex_evidence.shizuku_dex_checks`）；`static_audit.json:apk.manifest_summary` | `STATIC_CONFIRMED`（API/权限声明）；当前 Shizuku 运行状态 `UNKNOWN` |
| E-C08 | 历史只读记录 `logs/last-startup.json`（`startedAt: 2026-12-27T10:05:49.685Z`）：`capabilities.capabilities.root` 为 `status=RUNTIME_TESTED`、`checkAccessRoot=true`、`isRootAvailable=true`、`idRoot.code=0`、stdout `uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0`；普通 shell `uid=10052(u0_a52) ... context=u:r:untrusted_app:s0:...` | 仓库 `logs/last-startup.json`；`static_audit.json:historical_root_record`（`historical_only_not_current_probe=true`） | `HISTORICAL_FROZEN`（**不是当前实时探测**） |
| E-C09 | 安全/限制：顶层存在受保护 `assets/baiduprotect*.dex` 未解密；模板 DEX 与顶层 helper 类签名匹配但运行时实际加载副本未证明；`$a.b` 异常吞噬导致 Promise resolve ≠ 注入成功/目标 UI 成功；mode=2 为 ASYNC 无完成回调；无每动作 timeout/cancel | `static_audit.json:dex_evidence.limitations`、`root_automator2_dex_checks.catch_swallow_note`、`historical_root_record.note`；本报告 §1、§3.3.3、§8 | `STATIC_CONFIRMED`（限制/风险）；实际注入 `UNKNOWN` |

### 2.4 D — Shell / ADB

| 证据 ID | 结论 | 可复核位置 | 状态 |
| --- | --- | --- | --- |
| E-D01 | `createShell(options)`：`adb:true` → `new ShizukuShell(cmd, env)`；否则 `new ChildProcessShell(cmd,{env})`；`exec(cmd, options)`：`adb:true` 调用 `classes.ShizukuShell.Companion.exec(cmd, initialCommand, env, 'io')`，否则 `createShell(options)` + `sh.exec(cmd)`；默认 `defaultOptions = {root:false, adb:false, env:...}` | `shell.js:300-308`（createShell）、`340-355`（exec）、`225-229`（defaultOptions）、`608-616`（computeOptions） | `STATIC_CONFIRMED` |
| E-D02 | `Tap(x,y)` 执行 `sh.exec(\`input tap ${x} ${y}\`)`；`Swipe` 执行 `input swipe ...`；均经 `getSharedShell()` + `assertNoError(code===0)`；`getSharedShell()` 在 `defaultOptions.adb=false` 时 `createShell({root:true})`（`su`），并缓存 `sharedShell` | `shell.js:447-452`（Tap）、`486-497`（Swipe）、`589-607`（assertNoError/getSharedShell）、`608-616`（computeOptions） | `STATIC_CONFIRMED` |
| E-D03 | JS `ShizukuShell.exec(cmd)` 直接 throw `exec() is not supported for adb shell, please use submit() instead`；因此 `adb:true` 时 `getSharedShell()` 创建 `ShizukuShell` 后，高层 `Tap/Swipe/SendKey/InputText` 调用 `sh.exec(...)` 静态不可用（此前 Phase 2B.3.1 已推断，本次再次确认） | `shell.js:196-218`（`ShizukuShell.exec` 204–206）、`595-607`（getSharedShell） | `STATIC_CONFIRMED` |
| E-D04 | 模板 `classes3.dex` `ShizukuShell`/`ShizukuShell$Companion`：`init` 使用 `ShizukuRemoteProcess` + `AbstractShell.envToArray`；`isSupported()` 控制 Android M+；`checkPermission(Context)` 检查 Shizuku binder；`execCommand(String[],String,Map)` 用 `ShizukuRemoteProcess` + `waitFor()` + `AbstractShell$Result` | `static_audit.json:dex_evidence.shizuku_dex_checks`（`shizuku_shell_init_uses_shizuku_process`、`shizuku_companion_exec_command` 等） | `STATIC_CONFIRMED` |
| E-D05 | `shell.exec(cmd,{adb:true})` 返回 `ExecutionResultImpl(result.code, result.result, result.error)`（对应 `AbstractShell.Result`）；`types` 中 `ShellOptions.adb` 注释说明“当前实现为 Shizuku”；无动作级 timeout/cancel | `shell.js:340-355`；`libautojs9.d.ts:4137-4177`（`ShellOptions`）；`static_audit.json:js_evidence.D_shell` | `STATIC_CONFIRMED`（API/返回结构）；Shizuku 运行状态 `UNKNOWN` |
| E-D06 | `ChildProcessShell` 通过 `child_process.spawn` 创建 `sh`/`su` 子进程；`Tap/Swipe` 依赖 `su` 和 Android `input` 命令；每次命令启动/共享 shell，无动作级取消；返回码仅代表 shell 命令退出码，不确认目标 UI | `shell.js:107-194`（`ChildProcessShell`）、`447-497`、`589-593`；Phase 2B.3.1 历史报告（未在本阶段重跑） | `STATIC_CONFIRMED`（实现）；运行期 `input` 注入效果 `UNKNOWN` |
| E-D07 | 宿主机 ADB（外部 `adb shell input tap`）不是 Bot.js 脚本公开 API；`shell.js` 中 `adb:true` 实现是 `ShizukuShell`/`ShizukuRemoteProcess`，不是宿主机 ADB 转发；`shell` 是设备内 Shell。`exec({adb:false})` 默认普通 `sh`（非 root），静态上普通应用 uid 不具备 `INJECT_EVENTS` 等权限 | `shell.js:300-308`、`340-355`、`196-218`；`static_audit.json:apk.manifest_summary`（权限声明）；本报告 §3.4.1 | `STATIC_CONFIRMED`（API 路径/权限语义）；非 root 执行结果 `UNKNOWN` |
| E-D08 | Manifest：`rikka.shizuku.ShizukuProvider`、`moe.shizuku.manager.permission.API_V23`、`android.permission.BIND_ACCESSIBILITY_SERVICE`、`android.permission.INJECT_EVENTS`、`android.permission.ACCESS_SUPERUSER` 等已声明；顶层与模板 `ShizukuShell` 定义/引用已扫描 | `static_audit.json:apk.manifest_summary`、`dex_evidence.definition_matrix`、`shizuku_dex_checks` | `STATIC_CONFIRMED` |

### 2.5 E — Accessibility 节点动作

| 证据 ID | 结论 | 可复核位置 | 状态 |
| --- | --- | --- | --- |
| E-E01 | `lazy_ui_object.js` 定义 `ACTION_CLICK = 0x00000010`（134 行）；`click()` 返回 `this.performAction(ACTION_CLICK)`（314–316）；`performAction(action)` 返回 `this.javaObject.performAction(action)`（414–416）；`boundsInScreen` 查询在 207–209；`ui_object.js` 只导出基础 `UiObject`（无 `click()` 方法） | `lazy_ui_object.js:134,207-209,314-318,414-423`；`ui_object.js:13-89`；`static_audit.json:js_evidence.E_node_actions`（`ui_object_has_click=false`） | `STATIC_CONFIRMED` |
| E-E02 | `accessibility.select(query)`（898–906）；`UiSelector.defaultUiObjectProvider` 返回 `[accessibility.rootOrNull()]`（1142–1148）；`clickText`（923–931）与 `clickUiObject`（1121–1140）向上找 `clickable` 祖先后 `o.click()`；后续坐标回退分支源码控制流不可达（`if (o.clickable) return o.click();` 之前 while 已保证 o 为空或 clickable） | `accessibility.js:898-906, 923-931, 1121-1148`；`ui_selector.js:51,480-481` | `STATIC_CONFIRMED` |
| E-E03 | 节点查找与节点动作共享 `AccessibilityService`（`rootOrNull` → `getRootInActiveWindow()`）；与 A 的 `dispatchGesture` 不同底层，但共享无障碍权限/绑定；不是脱离无障碍的独立输入后端 | `accessibility.js:266-276`（rootOrNull）、`332-334`（service）、`1142-1148`（provider）；`static_audit.json:dex_evidence.template_summary.classes3.dex`（`AccessibilityService` 方法列表） | `STATIC_CONFIRMED` |
| E-E04 | `UiObject.click()` 同步 boolean 来自 `performAction`；无回调/无目标 UI 确认；`clickText` 等 async wrapper 返回 Promise<boolean>；可通过只读 UI 树/状态对比（如 `CLICK_COUNT`/`lastEvent`）做外部确认，但本阶段禁止执行 | `lazy_ui_object.js:314-318,414-423`；`libautojs9.d.ts:1239,1253`（UiObject.click 类型）；Phase 2B.3.6.1 测试 UI 状态说明 | `STATIC_CONFIRMED`（语义）；设备效果 `UNKNOWN` |
| E-E05 | 无内建动作超时/取消；`UiSelector` 默认 `_timeout = Number.MAX_SAFE_INTEGER`、`_maxRetries = Number.MAX_SAFE_INTEGER`（54–55），默认重试间隔 10ms（483）；不显式设置可能长时间等待；无 clickable 节点的游戏/Canvas 不适用 | `ui_selector.js:54-55, 192-215, 427, 443-444, 483`；`static_audit.json:js_evidence.E_node_actions` | `STATIC_CONFIRMED` |
| E-E06 | 本阶段未执行节点查询/点击/clickText；节点是否存在/可见/clickable、窗口遮挡、performAction 返回值与 UI 变化关系均未设备验证，标 UNKNOWN | 本阶段安全门禁；`static_audit.json:audit_type=STATIC_ONLY`、`summary.device_input_executed=false` | `UNKNOWN / DEVICE_NOT_TESTED` |

---

## 3. 关键 DEX 方法定位摘要

所有指令/方法细节已完整保存在 `tests/actions/backend_audit/results/phase_2b_3_7_static_audit.json` 的 `dex_evidence` 下；本节给出可手工复查的最高层定位。

| 类 / 方法 | DEX 位置 | 关键指令/方法证据 | 关联 ID |
| --- | --- | --- | --- |
| `Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;` `onCompleted`/`onCancelled` | 顶层 `classes7.dex` | 继承 `AccessibilityService$GestureResultCallback`；直接转发 `IGestureResultCallback.onCompleted/onCancelled` | E-A02 |
| `Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;` `getService` | 顶层 `classes6.dex` | 返回 `AccessibilityService.Companion.getInstance()`（Phase 2B.3.6.1 已记录；本次 `gesture_dex_checks.accessibility_globals_getService` `PASS`） | E-A03 |
| `Lcom/stardust/view/accessibility/AccessibilityService`（同名模板） | 模板 `classes3.dex` | 33 个方法；无 `dispatchGesture` 覆写 | E-A05 |
| `Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;` `create(ShellOptions)` / `$a.invokeSuspend` | 顶层 `classes6.dex`（模板 `classes4.dex` 同名） | `create` 返回 `V8Promise`；`invokeSuspend` 调 `RootAutomator2$Companion.getClassPathProvider()` 并 `new-instance Lcom/stardust/autojs/core/inputevent/RootAutomator2;` | E-C02 |
| `Lcom/stardust/autojs/core/inputevent/RootAutomator2;` `<init>`、`press`、`swipe`、`touchUp`、`exit` | 模板 `classes3.dex` | `<init>` 75 条指令：`ShizukuShell`/`RootAutomator$SimpleProcessShell`、`CLASSPATH`、`exec app_process -Djava.class.path=... /system/bin com.stardust.autojs.shell.RootAutomator2Server`；`press` 写 `2, actionId, float x,y, long duration`；`swipe` 写 `3,...` | E-C03、E-C06 |
| `Lcom/stardust/autojs/shell/RootAutomator2Server;` `main` | 模板 `classes3.dex` | 190 条指令；读取 command/actionId；press/swipe/touch；`DataOutputStream.writeInt` 三次（marker=1, actionId, code=0）+ `flush` | E-C04 |
| `Lcom/stardust/autojs/shell/RootAutomator2Server$a;` `<init>` / `a` / `b` | 模板 `classes3.dex` | `<init>`：`getDeviceIds`、`supportsSource(4098)`、反射 `getInstance`/`injectInputEvent`/`setAccessible`；`a`：`MotionEvent.obtain`、`setSource(4098)`；`b`：`injectMotionEvent:`、`Integer.valueOf(2)`、`Method.invoke`、`Throwable.printStackTrace`（结果丢弃） | E-C04、E-C05 |
| `Lcom/stardust/autojs/core/shell/ShizukuShell;` / `$Companion` | 模板 `classes3.dex` | `<init>` 校验 `isSupported`；`init` 用 `ShizukuRemoteProcess`；`checkPermission` 检查 binder；`execCommand` 用 `ShizukuRemoteProcess` + `waitFor` + `AbstractShell$Result` | E-C07、E-D04 |
| `Lcom/stardust/autojs/core/inputevent/RootAutomator2$waitForResult$1` / `readOutput$1` | 模板 `classes3.dex` | shell 退出时创建错误 Result 并对 `pendingActionIds` 逐个回调 `onResult(id, exitCode, err)`；`readOutput` 跳过非 1 首 int，读取 actionId/code 回调（解释 server 固定 code=0 与 shell 异常退出时的 pending reject 路径） | E-C06 |

---

## 4. 历史冻结证据引用（非本阶段重跑）

| 路径 | 用途 |
| --- | --- |
| `reports/phase-2b-3-6-controlled-single-tap.md` | Phase 2B.3.6 首次设备单击 FAIL：返回 true、目标 UI CLICK_COUNT=0 |
| `reports/phase-2b-3-6-retry1-single-tap.md` | retry1 FAIL 记录 |
| `reports/phase-2b-3-6-1-accessibility-click-static-investigation.md` | `accessibility.click` 静态调用链、true 语义、根因 UNKNOWN、坐标/窗口排除、`android.jar` `dispatchGesture` final 证据 |
| `tests/actions/device_input_test/phase_2b_3_6_1/` | 冻结的 JSON/证据文件（未修改） |
| `tests/actions_api_audit/evidence/run1/apk_identity.json` | APK SHA-256/身份历史记录 |
| `logs/last-startup.json` | 历史 Phase 1 只读 root/shell 能力记录（`startedAt=2026-12-27T10:05:49.685Z`），不是当前实时状态 |
| `reports/phase-2b-3-1-input-actions-api-audit.md` | 上一轮静态审计（当时顶层 DEX 未见 `RootAutomator2` 类定义，标 UNKNOWN；本阶段通过内嵌模板 DEX 补充实现证据） |

---

## 5. 本阶段静态校验结果

- `static_audit.py` 退出码 0：`checks_total=10`，`pass=9`，`fail=0`，`info=1`；`device_input_executed=false`、`apk_modified=false`、`production_code_modified=false`。
- `validate_audit.node.js` 在 Node.js v16.14.0 下运行，校验 JSON/矩阵字段、独立性标记、APK/模板哈希、生产文件相对基线未变；结果写入 `tests/actions/backend_audit/results/phase_2b_3_7_validation.result.json`。
- 校验结果为静态材料一致性检查，**不是设备输入 PASS**；所有设备运行期能力仍标 `DEVICE_NOT_TESTED / UNKNOWN`。

---

## 6. 复现命令（只读）

```powershell
Set-Location D:\MiniGameBot
python tests\actions\backend_audit\static_audit.py
& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\backend_audit\validate_audit.node.js
```

脚本读取：

- 本地 APK：`D:\botjs\audit\org.botjs.app-1.0.4-base.apk`（仅内存读取与哈希/解析，不写入仓库二进制）
- 仓库身份基线：`tests/actions_api_audit/evidence/run1/apk_identity.json`
- 历史只读记录：`logs/last-startup.json`
- 生成的报告/对比矩阵/结果 JSON；脚本不调用任何设备、Bot.js、ADB、MCP、accessibility、shell 或输入 API。

---

## 7. 证据限制与禁止外推

1. **内嵌模板 DEX ≠ 运行时加载证明**：`RootAutomator2` 实现在 `assets/template/template.apk` 的 `classes3.dex/classes4.dex` 中；顶层明文 DEX 中无该类定义（另有受保护 `baiduprotect*.dex` 未解密）。只能确认类签名与调用点匹配，不能宣称 Bot.js 1.0.4 运行时一定加载该副本；需下一阶段设备验证。
2. **静态实现链 ≠ 运行期注入成功**：`InputManager.getInstance/injectInputEvent` 反射在 Android 12 上是否被允许、`injectInputEvent(event, 2)` 是否返回 true 或抛异常、MotionEvent 是否到达目标窗口，均为 `UNKNOWN`。
3. **服务端 code=0 ≠ 目标 View 点击**：`$a.b` 丢弃 Boolean 返回值并吞 `Throwable`；Promise resolve 只说明 server 进程回写了响应；必须外部只读确认目标 UI（如 `CLICK_COUNT=1`）。
4. **历史 root 记录 ≠ 当前实时状态**：`logs/last-startup.json` 是 2026-12-27 的历史只读记录；本阶段禁止设备探测，当前 root/Shizuku/前台应用状态均未重新读取。
5. **本阶段没有任何设备输入发生**：没有 `actions.click`、`accessibility.click`、`longClick`、`press`、`swipe`、`gesture`、`gestures`、`UiObject.click`、节点输入、Shell/ADB 输入、应用启动/切换/关闭、截图/MediaProjection、设置/APK/MCP/生产代码修改。