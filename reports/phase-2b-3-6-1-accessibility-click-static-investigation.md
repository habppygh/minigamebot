# Phase 2B.3.6.1 — Accessibility Click Static Root-Cause Investigation

## 结论摘要

- 本阶段在基线 `830a2a783c5abfc985818b27edd34829d43e849e` 上完成了纯静态调查，未执行任何设备命令、真实输入或设备脚本，未修改生产代码。
- `accessibility.click(x, y)` 是 Bot.js JavaScript 包装，最终调用 Android 框架 `AccessibilityService.dispatchGesture(...)`，不是 `AccessibilityNodeInfo.performAction(ACTION_CLICK)`。
- Bot.js 返回的 `true` 只绑定于 `GestureResultCallback.onCompleted` 回调，不能证明目标应用收到触摸或目标 View 触发点击；Actions 也缺少目标效果确认。
- Phase 2B.3.6 中 Actions API 的 `result=true` 与目标 UI `CLICK_COUNT=0` 可以并存：前者是回调/API 层结果，后者是目标效果未确认。
- 对“系统回调完成但测试 UI 未点击”的最终根因仍判定为 **UNKNOWN**。已确认的层是返回值语义；已排除 Actions 转发、坐标换算、已采样窗口遮挡、测试 UI 监听器和 Accessibility 权限能力等候选。
- 本阶段静态调查完成，不改变任何现有门禁：真实设备输入仍为 **NOT APPROVED**，Phase 2C 为 **NOT APPROVED**，`main.node.js` 接入尚未批准。

## 一、任务书 10 个问题回答

| # | 问题 | 静态回答 |
| --- | --- | --- |
| 1 | `accessibility.click(x, y)` 是 JS 包装还是 native 实现？ | 是 JavaScript 包装：`click -> press(x,y,TAB_TIMEOUT) -> performGesture([{x,y}], duration) -> performGestures([StrokeDescription])`。asset 中只有第 428 行一个 `function click(x, y)`。 |
| 2 | 最终调用哪个 Java/Android API？ | `AccessibilityGlobals.getService()` 返回 `com.stardust.view.accessibility.AccessibilityService` singleton 后，JS 调用 `service.dispatchGesture(gestureDescription, GestureResultCallback, handler)`；`android.jar` 中该方法属于 Android 框架 `android.accessibilityservice.AccessibilityService`。 |
| 3 | 是否使用 `dispatchGesture()`？ | 是。`performGestures` 第 548–572 行直接调用 `service.dispatchGesture(...)`。`android.jar` 中 `dispatchGesture(...)` 为 `public final`；根 DEX 中未发现任何 `dispatchGesture` 方法定义或覆写。 |
| 4 | 是否使用 `AccessibilityNodeInfo.performAction(ACTION_CLICK)`？ | 否。JS asset 搜索 `performAction|ACTION_CLICK` 无匹配；点击路径不获取 `AccessibilityNodeInfo`，也不做节点查找。 |
| 5 | 返回值 `true`/`false` 如何处理？ | `new GestureResultCallback({ onCompleted: () => resolve(true), onCancelled: () => resolve(false) })`；若 `dispatchGesture` 同步返回 `false`，则 `resolve(false)`。Actions 的 `finish` 把 `true` 记为 `resolved_true`、`succeeded += 1`，`false` 记为 `resolved_false`/REJECTED。 |
| 6 | 是否等待 `GestureResultCallback`？ | 是。Promise 在 `onCompleted`、`onCancelled` 或同步 `!succeed` 分支才 settle；DEX 显示 `GestureResultCallback.onCompleted/onCancelled` 直接转发给 `IGestureResultCallback` 同名方法，未吞回调。 |
| 7 | `true` 是否证明目标应用收到/消费触摸、View 点击成功？ | 否。`true` 仅表示 JS 收到 `onCompleted` 回调；回调没有读取目标窗口、目标 View、点击计数或任何 UI 状态。`dispatchGesture` 完成回调也不等于目标 View 点击成功。 |
| 8 | 为什么 Actions 返回成功但 `CLICK_COUNT` 仍为 0？ | Actions 的 `result=true` 映射自 Bot.js Promise `true`，而该 `true` 来自 `onCompleted` 回调而非目标 UI 确认；因此 API 层成功与目标 UI 未观察到点击可以同时存在。最终系统/框架层为何未触发目标点击，静态无法定论。 |
| 9 | Actions 是否有 UI 确认机制？ | 没有。`platform/actions.js` 的 `tap` 只调用 `invoke(mod,'click',[x,y])`；`finish` 只按 boolean/异常分类，不读取 `rootOrNull()`、`windows` 或目标节点，没有 `TARGET_EFFECT_CONFIRMED` 层级。 |
| 10 | 根因结论与静态证据范围限制？ | 已确认 Bot.js `click` 的 `true` 语义不等于目标点击成功；残余候选“系统输入注入/目标窗口触摸送达或框架运行时行为”为 UNKNOWN。静态范围无法证明受保护 DEX 与系统输入层内部全部行为，且窗口列表只在动作前后采样。 |

## 二、调用链与关键源码证据

证据文件：`tests/actions/device_input_test/phase_2b_3_6_1/botjs_click_call_chain.md`、`evidence/botjs_asset_excerpts.txt`、`evidence/botjs_dex_evidence.json`。

### 1. JS 调用链

```text
click(x, y)                                      // accessibility.js:428-432
  -> press(x, y, TAB_TIMEOUT)                    // line 431, TAB_TIMEOUT line 412
    -> performGesture([{x, y}], duration)        // lines 475-478
      -> performGestures([new StrokeDescription(...)]) // lines 529-532
        -> StrokeDescription.toAndroidStrokeDescription() // lines 1176-1205, path.moveTo(x,y)
        -> accessibilityInternal.requiresService() // lines 548-572 -> lines 328-334 -> 360-365
        -> service.dispatchGesture(gestureDescription, GestureResultCallback, handler)
```

- `service` getter 返回 `accessibilityGlobals.getService()`；DEX `classes6.dex` 中 `AccessibilityGlobals.getService()` 调用 `AccessibilityService.Companion.getInstance()` 并返回 singleton。
- `StrokeDescription` 对单点只执行 `path.moveTo(points[0].x, points[0].y)`，再 `new GestureDescription.StrokeDescription(path, delay, duration)`；无 dp/px、状态栏/窗口偏移或旋转换算。
- `performGlobalAction` 直接调用 `service.performGlobalAction(...)`，不走 `dispatchGesture`；本次 `tap` 路径不涉及。

### 2. APK/DEX 与 Android API

- Bot.js APK：`D:\botjs\audit\org.botjs.app-1.0.4-base.apk`，199,859,307 bytes，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`。
- `assets/v8/built_in_modules/accessibility.js`：42,450 bytes，SHA-256 `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561`；`D:\botjs\audit\binding\accessibility.js` 哈希一致。
- 根 DEX 共 14 个（`classes.dex`～`classes14.dex`）；`classes7.dex` 的 `GestureResultCallback` 继承 `AccessibilityService$GestureResultCallback`，`onCompleted/onCancelled` 直接 `invoke-interface` 转发；`classes.dex` 的 `NoMemoryLeakAccessibilityService` 未定义 `dispatchGesture` 覆写；`classes3.dex` 的 `SelectToSpeakService` 未定义 `dispatchGesture`。
- `assets/aapt/android.jar` 的 `AccessibilityService`：
  - `dispatchGesture(Landroid/accessibilityservice/GestureDescription;Landroid/accessibilityservice/AccessibilityService$GestureResultCallback;Landroid/os/Handler;)Z` 为 `public final`（access flags `0x11`）。
  - `performGlobalAction` 同样 `final`；`getRootInActiveWindow` 非 `final`。
- `AccessibilityServiceInfo` 常量：`CAPABILITY_CAN_PERFORM_GESTURES=0x20`。Phase 2B.3.6 dumpsys 记录 Bot.js bound service `capabilities=41`（`0x29`，包含 `0x20`），`accessibility_enabled=1`，enabled service 包含 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService`。

### 3. 受保护 DEX 溯源限制

- 根 DEX 中只有对 `Lcom/stardust/view/accessibility/AccessibilityService;` 的引用（`classes.dex`、`classes3.dex`、`classes6.dex`、`classes7.dex`、`classes8.dex`），没有类定义；`classes_defining_stardust_AccessibilityService: []`。
- APK 自带 `assets/template/template.apk`（`com.template.cn`，`versionName=1.0.1`）的 `classes3.dex` 中有同名类定义：super 为 `android.accessibilityservice.NoMemoryLeakAccessibilityService`，33 个方法，不含 `dispatchGesture`。该记录是 bundled 模板同名类的支持证据，**不是** Bot.js 1.0.4 受保护 DEX 的直接反编译。
- 关键的 Android 框架约束是 `dispatchGesture(...)` 在 `android.jar` 中为 `public final`，Java 子类无法覆写；根 DEX 也无任何 `dispatchGesture` 方法定义。`NoMemoryLeakAccessibilityService` 的 `dispatchGestureNoMemoryLeak`/`nativeDispatchGesture` 未在根 DEX 中找到调用点，静态范围无法完全排除运行时 hook 或系统输入层内部行为。

## 三、返回值语义

证据文件：`tests/actions/device_input_test/phase_2b_3_6_1/botjs_click_return_semantics.md`。

| 事件 | JS Promise | 语义 |
| --- | --- | --- |
| `GestureResultCallback.onCompleted` | `resolve(true)` | 框架报告 gesture 完成回调；不是目标 UI 点击确认 |
| `GestureResultCallback.onCancelled` | `resolve(false)` | 框架报告 gesture 取消 |
| `dispatchGesture(...)` 同步返回 false | `resolve(false)` | 派发同步失败 |
| 无 accessibility service | `requiresService()` 抛错 | 服务未启用/未连接 |

DEX 中 `GestureResultCallback.onCompleted/onCancelled` 仅做非空检查并直接转发给 `IGestureResultCallback` 同名方法，无额外逻辑；JS 回调中也没有读取目标 UI 或任何 `CLICK_COUNT`/`lastEvent`。因此 `true` 不能作为“目标 View 点击成功”的证据。

## 四、坐标、窗口与测试 UI 复核

证据文件：`coordinate_and_window_analysis.md`、`test_ui_static_review.md`、`evidence/phase_2b_3_6_recorded_state.json`、`evidence/test_ui_static_facts.json`。

### 坐标与目标

- 屏幕 `720x1280`、density 2 / densityDpi 320、portrait、`ROTATION_0`。
- 点击请求：`(360, 240)`。
- `btnClick` bounds：`{left:48, top:184, right:672, bottom:296}`，宽度 624，高度 112，中心恰为 `(360, 240)`。
- Actions `normalizeRequest` 只保留 `{kind,x,y}`，`validateBounds` 只做边界校验，`tap` 原样转发；JS `Path.moveTo(360,240)` 无变换。`coordinate转换错误` → EXCLUDED。

### 窗口列表（preflight 与动作后 final 相同）

| window id | type | active | layer | bounds | 是否含 `(360,240)` |
| --- | --- | --- | --- | --- | --- |
| 8 | `TYPE_SYSTEM` | false | 4 | `592,120,752,280` | 否 |
| 4 | `TYPE_SYSTEM` | false | 3 | `0,0,720,48` | 否 |
| 18 | `TYPE_SYSTEM` | false | 2 | `257,100,657,188` | 否 |
| 17 | `TYPE_SYSTEM` | false | 1 | `656,688,740,772` | 否 |
| 21 | `TYPE_APPLICATION` | true | 0 | `0,0,720,1280` | 是（测试 UI 自身全屏窗口） |

- id 8 与 id 18 分别与按钮右侧/顶部边缘部分重叠，但都不覆盖中心点 `(360,240)`。
- 采样限制：窗口列表只在动作前和动作后采集，动作执行瞬间未单独采样；静态结论为“已有采样时刻无系统窗口覆盖目标点”，不能证明动作毫秒期间绝无瞬态覆盖。

### 测试 UI 静态事实

- `SafetyTestActivity.java` 第 72–79 行：`btnClick.setOnClickListener` 无条件下 `clickCount += 1`、`lastEvent = "CLICK"`、`renderState()`。
- 第 265–303 行：`statusText()` 包含 `lastEvent=` 和 `CLICK_COUNT=`；`renderState()` 同步更新 `tvStatus`、`btnClick`、`tvClickCount` 等控件的 text 与 contentDescription。
- 源码无 `setEnabled(false)`、`setVisibility`、`WindowManager`、覆盖层、`dispatchGesture`、`performAction`、输入注入；`setOnTouchListener` 只在 `viewPressPad` 与 `viewGesturePad` 两个独立区域。
- `activity_safety_test.xml`：`btnClick` 在 `tvStatus` 之后，clickable/focusable=true，56dp 高；Phase 2B.3.6 UI 树记录 `clickable/enabled/visibleToUser=true`，初始 text/desc 为 `CLICK_COUNT=0`。
- APK 静态审计 `apk_manifest_audit.json`：`overallStatus=PASS`，14/14 检查 PASS；本地 `app-release.apk` SHA-256 `3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666`（13,004 bytes），与审计记录一致。
- `测试 UI 监听器问题` → EXCLUDED（静态范围内无阻断逻辑；不等于设备运行期事件分发已被实测证明）。

## 五、Actions 语义复核

证据文件：`tests/actions/device_input_test/phase_2b_3_6_1/actions_semantics_review.md`。

- `platform/actions.js` SHA-256 `7b0589ec53f531c652a9ef085c05eeca730613821f58e6046bc977c91afb800d`；`platform/device.js` SHA-256 `1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920`。
- `createAccessibilityBackend` 的 `tap` 分支调用 `invoke(mod, 'click', [request.x, request.y])`；`invoke` 原样 `apply`；`finish` 对 `value === true` 记 `resolved_true` 并 `succeeded += 1`，对 `false` 记 `resolved_false`/REJECTED，对非 boolean 记 `protocol_error`；无 UI 确认步骤。
- Phase 2B.3.6 记录：`ok=true`、`kind=tap`、`result=true`、`startedAt=2026-12-29T04:46:18.705Z`、`completedAt=2026-12-29T04:46:18.997Z`、`backendDurationMs≈290.964`、`totalDurationMs≈304.552`；调用后 `BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`underlyingSettled=null`、`succeeded=1`；`lastAction.outcome=resolved_true`、`backendDispatched=true`、`underlyingSettled=true`。
- 这些状态是队列生命周期和 Promise resolve 的记录，不是目标 UI 点击确认。
- 语义缺口：当前仅返回/记录 API 层 `result:true` 或 `resolved_true`，未区分 `API_ACCEPTED`、`INPUT_DISPATCHED`、`TARGET_EFFECT_CONFIRMED`、`UNKNOWN`。本阶段不改生产代码。

## 六、根因矩阵

完整机读文件：`tests/actions/device_input_test/phase_2b_3_6_1/root_cause_matrix.json`。

| id | 候选 | 判定 | 简要依据 |
| --- | --- | --- | --- |
| RC1 | Actions 封装错误 | `EXCLUDED` | `tap` 转发、坐标和返回值映射正确；没有把 false 记为 true 或调用错方法 |
| RC2 | Bot.js click 返回值语义（true 被当作成功） | `CONFIRMED` | `true` 仅在 `GestureResultCallback.onCompleted` 中 resolve；无目标 UI 读取；Actions 记 `resolved_true` |
| RC3 | `dispatchGesture` 派发失败（同步 false/onCancelled） | `EXCLUDED` | API 返回 `result=true`，Promise 正常 resolve，未观察到同步 false 或取消 |
| RC4 | 坐标转换错误 | `EXCLUDED` | 无换算/偏移；`(360,240)` 正是 `btnClick` 中心；`ROTATION_0` |
| RC5 | 系统窗口遮挡 | `EXCLUDED` | pre/post 4 个 `TYPE_SYSTEM` 窗口均不覆盖 `(360,240)`；保留动作瞬间未采样限制 |
| RC6 | 测试 UI 监听器问题 | `EXCLUDED` | `btnClick` OnClickListener 无条件递增并刷新；无禁用/遮挡/触摸拦截；APK 审计 14/14 PASS |
| RC7 | Accessibility 权限或能力问题 | `EXCLUDED` | `accessibility_enabled=1`，Bot.js service enabled/bound，`capabilities=41` 含 `CAPABILITY_CAN_PERFORM_GESTURES=0x20` |
| RC8 | UI 树缓存或观察延迟 | `EXCLUDED` | 12 次新鲜 `rootOrNull()` 至 2926ms 及 ~3062ms 最终树均 `CLICK_COUNT=0`、`lastEvent=NONE` |
| RC9 | 系统输入注入/目标窗口触摸送达/框架运行时行为（残余） | `UNKNOWN` | 静态范围无法验证系统输入层是否送达 MotionEvent，也无法覆盖受保护运行时全部行为 |

**总根因判定：**

- 已确认：Bot.js `accessibility.click` 的 `true` 是回调层语义，不是目标 UI 成功证据；Actions 缺少目标效果确认。
- 未确认：为何系统回调完成但测试 UI 未收到/处理点击。最终根因保持 `UNKNOWN`，未为了填满矩阵强行下结论。

## 七、影响与后续最小验证建议（仅建议，未执行）

本报告不改变以下状态：

| 项 | 状态 |
| --- | --- |
| Phase 2B.3.1 / 2B.3.2 / 2B.3.2.1 / 2B.3.2.2 | 维持既有 PASS |
| Phase 2B.3.3 / 2B.3.4 / 2B.3.5 / 2B.3.6 | 维持既有裁定 |
| Phase 2B.3.6.1 本阶段 | 静态调查完成，等待架构师审核 |
| 真实设备输入 | NOT APPROVED（本阶段不自动获得授权） |
| Phase 2B.2 资源管理 | BLOCKED |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 |
| Phase 2C | NOT APPROVED |
| `main.node.js` 接入 | 尚未批准 |

仅当架构师另行明确批准设备测试后，建议优先考虑一个最小、可观测的区分实验（本阶段未执行、未写设备脚本）：

1. 针对已有测试 UI 的 `viewPressPad`（其 `OnTouchListener` 已在 `ACTION_DOWN`、`ACTION_UP`、`ACTION_CANCEL` 记录 `PRESS_COUNT`、`PRESS_CANCEL_COUNT` 与 `lastEvent`），在受控单击/触摸测试中观察原始触摸事件是否到达目标 View；这有助于区分“输入层未送达任何 MotionEvent”与“触摸到达但 `Button` 未合成 `OnClick`”。
2. 如仍需进一步缩小范围，再由架构师决定是否在测试 UI 中增加仅记录 `ACTION_DOWN`/`ACTION_UP` 的只读观测点；本阶段不修改测试 UI 或生产代码。
3. 在 Actions 语义上，可另行提案区分 `API_ACCEPTED`、`INPUT_DISPATCHED`、`TARGET_EFFECT_CONFIRMED`、`UNKNOWN`，并在后续受控测试中要求调用方显式确认目标 UI 效果；本阶段仅记录建议。

## 八、交付物与证据完整性

- 阶段目录：`tests/actions/device_input_test/phase_2b_3_6_1/`
- 阶段报告：`reports/phase-2b-3-6-1-accessibility-click-static-investigation.md`
- 阶段文档：`README.md`、`botjs_click_call_chain.md`、`botjs_click_return_semantics.md`、`coordinate_and_window_analysis.md`、`test_ui_static_review.md`、`actions_semantics_review.md`、`root_cause_matrix.json`、`SHA256SUMS.txt`
- 证据文件：`evidence/source_inventory.json`、`evidence/botjs_asset_excerpts.txt`、`evidence/botjs_dex_evidence.json`、`evidence/android_api_evidence.json`、`evidence/phase_2b_3_6_recorded_state.json`、`evidence/test_ui_static_facts.json`、`evidence/collect_static_evidence.py`

本阶段只新增上述阶段文件与报告，未修改 `platform/actions.js`、`platform/device.js`、`main.node.js`、`platform/screen-provider.js`、测试 UI 或 APK，未生成 ZIP。