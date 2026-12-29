# Bot.js 1.0.4 `accessibility.click(x, y)` 调用链静态分析

## 结论

`accessibility.click(x, y)` 是 Bot.js JavaScript 层对 `press`/`performGesture`/`performGestures` 的包装，最终通过 `service.dispatchGesture(...)` 调用 Android 无障碍手势注入 API；它**不是**通过 `AccessibilityNodeInfo.performAction(ACTION_CLICK)` 点击节点。

## 证据基础

| 项 | 值 |
| --- | --- |
| Bot.js APK | `D:\botjs\audit\org.botjs.app-1.0.4-base.apk` |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` |
| APK 内 asset | `assets/v8/built_in_modules/accessibility.js` |
| asset 大小 / SHA-256 | 42450 bytes / `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561` |
| 既有提取副本 | `D:\botjs\audit\binding\accessibility.js`，哈希与 APK 内 asset 一致 |
| 行号清单 | `evidence/botjs_asset_excerpts.txt`、`evidence/source_inventory.json` |

## 调用链

```text
accessibility.click(x, y)                       // accessibility.js:428-432
  -> press(x, y, TAB_TIMEOUT)                   // line 431; TAB_TIMEOUT = getTapTimeout() + 50 (line 412)
    -> performGesture([{x, y}], duration)       // press lines 475-478
      -> performGestures([new StrokeDescription(points, duration, delay)])  // lines 529-532
        -> gesture.toAndroidStrokeDescription() // StrokeDescription lines 1176-1205
        -> service = accessibilityInternal.requiresService()  // lines 548-572
          -> service getter returns accessibilityGlobals.getService() // lines 328-334
        -> new android.accessibilityservice.GestureDescription.Builder()
          -> addStroke(...); build()
        -> service.dispatchGesture(
             gestureDescription,
             new classes.GestureResultCallback({
               onCompleted: () => resolve(true),
               onCancelled: () => resolve(false)
             }),
             myEngine().handler
           )
          -> if (!succeed) resolve(false)
```

### 1. JS 入口与包装

- 第 428–432 行：`function click(x, y) { return yield press(x, y, TAB_TIMEOUT); }`。
- 第 412 行：`TAB_TIMEOUT = android.view.ViewConfiguration.getTapTimeout() + 50`。
- 第 450–453 行：`longClick` 也走 `press(x, y, LONG_PRESS_TIMEOUT)`。
- 第 475–478 行：`press(x, y, duration)` 调 `performGesture([{x, y}], duration)`。
- 第 504–507 行：`swipe` 调 `performGesture([{x1, y1}, {x2, y2}], duration)`。
- 第 529–532 行：`performGesture(points, duration, delay=0)` 调 `performGestures([new StrokeDescription(points, duration, delay)])`。
- 全 asset 搜索 `performAction|ACTION_CLICK` 无匹配；唯一 `function click(x, y)` 位于第 428 行，未发现其他平台分支实现。

### 2. GestureDescription 构造

第 1176–1205 行 `StrokeDescription`：

- 构造函数要求 `points` 非空。
- `toAndroidStrokeDescription()` 创建 `android.graphics.Path`，执行 `path.moveTo(points[0].x, points[0].y)`；`points` 多于一个时循环 `path.lineTo(...)`。
- 单点点击只有一次 `moveTo`，没有 `lineTo`。
- 返回 `new GestureDescription.StrokeDescription(path, delay, duration)`；没有 dp/px 换算，没有状态栏/窗口偏移，也没有坐标变换。

### 3. service 获取与空值门禁

- 第 34 行：`const accessibilityGlobals = $autojs.__internals.accessibilityGlobals;`。
- 第 72–74 行：`AccessibilityService` 映射到 `com.stardust.view.accessibility.AccessibilityService`。
- 第 328–334 行：`service` getter 返回 `accessibilityGlobals.getService()`。
- 第 360–365 行：`requiresService()` 在无 service 时抛出 `Error('accessibility service is not enabled')`。
- DEX `classes6.dex` 中 `AccessibilityGlobals.getService()` 的字节码：读取 `AccessibilityService.Companion` 静态字段，调用 `Companion.getInstance()` 并返回结果，即返回实际 singleton；见 `evidence/botjs_dex_evidence.json`。

### 4. 手势派发

第 548–572 行 `performGestures(gestures)` 关键逻辑：

1. `OS.requiresAndroidVersion(OS.ANDROID_N)`。
2. 检查 gestures 非空。
3. `service = accessibilityInternal.requiresService()`。
4. 使用 `android.accessibilityservice.GestureDescription.Builder` 添加每个 stroke 并 `build()`。
5. 调用 `service.dispatchGesture(gestureDescription, new classes.GestureResultCallback({ onCompleted: () => resolve(true), onCancelled: () => resolve(false) }), myEngine().handler)`。
6. 若 `dispatchGesture` 同步返回 false，则 `resolve(false)`。

### 5. `dispatchGesture` 是 Android 框架 final 方法

- 第 589–596 行 `performGlobalAction` 直接调用 `service.performGlobalAction(...)`，不走 `dispatchGesture`；本阶段被调查的 `click` 路径不涉及它。
- APK 自带 `assets/aapt/android.jar` 中 `android/accessibilityservice/AccessibilityService.class`：
  - `dispatchGesture(Landroid/accessibilityservice/GestureDescription;Landroid/accessibilityservice/AccessibilityService$GestureResultCallback;Landroid/os/Handler;)Z` 的 access flags 为 `0x11`，即 `public final`。
  - `performGlobalAction` 也为 `final`；`getRootInActiveWindow` 非 `final`。
- 根 DEX 扫描结果：`classes.dex` 至 `classes14.dex` 中没有任何类定义名为 `dispatchGesture` 的方法（`classes_defining_dispatchGesture: []`）。
- `classes3.dex` 的 `SelectToSpeakService`（Bot.js manifest 中启用的无障碍 service）继承 `com.stardust.view.accessibility.AccessibilityService`，只定义/覆写 `<init>`、`getRootInActiveWindow`、`hasCodeString`、`onCreate`、`onDestroy`、`onServiceConnected`，没有 `dispatchGesture`。
- `classes.dex` 的 `NoMemoryLeakAccessibilityService` 继承 `android.accessibilityservice.AccessibilityService`，定义 `<init>`、`dispatchGestureNoMemoryLeak`、`nativeDispatchGesture`、`removeGestureCallbackInfo`，没有 `dispatchGesture` 覆写。
- 因此即使 `com.stardust.view.accessibility.AccessibilityService` 的受保护实现未直接出现在未加密根 DEX 中，Android 框架的 `dispatchGesture` 是 final 的，运行时分派最终只能落到该框架方法；`SelectToSpeakService` 或 `NoMemoryLeakAccessibilityService` 不能在 Java 层覆写它。

## 受保护 DEX 的溯源限制

- 根 DEX 中只在 `classes.dex`、`classes3.dex`、`classes6.dex`、`classes7.dex`、`classes8.dex` 找到对 `Lcom/stardust/view/accessibility/AccessibilityService;` 的引用，没有类定义；`classes_defining_stardust_AccessibilityService: []`。
- 为核对继承链，读取 APK 自带 `assets/template/template.apk`（`package=com.template.cn`，`versionName=1.0.1`）的 `classes3.dex`：其中同名 `com.stardust.view.accessibility.AccessibilityService` 继承 `android.accessibilityservice.NoMemoryLeakAccessibilityService`，定义 33 个方法，不含 `dispatchGesture`。
- `template.apk` 是 bundled 模板，不是 Bot.js 1.0.4 基 APK 受保护 DEX 的直接字节码；上述类记录仅作为同名 runtime 类的支持证据，不能表述为“已完整反编译 Bot.js 1.0.4 受保护类”。
- 反向核对：`NoMemoryLeakAccessibilityService` 中存在 `dispatchGestureNoMemoryLeak`/`nativeDispatchGesture` 方法和 native 库提示，但根 DEX 中未找到调用 `dispatchGestureNoMemoryLeak` 的调用点，也未在字符串中看到 `dispatchGesture` 以外的直接桥接证据。静态范围内不能排除运行时 hook 或系统框架内部行为，这也是最终点击未生效根因保留 UNKNOWN 的原因之一。

## 小结

| 问题 | 静态结论 |
| --- | --- |
| `click` 是直接 `performAction` 还是手势注入？ | 手势注入：`click -> press -> performGesture -> performGestures -> AccessibilityService.dispatchGesture` |
| 是否使用 `dispatchGesture()`？ | 是。JS 调 `service.dispatchGesture(...)`，`android.jar` 证明其为 `public final` |
| 是否使用 `performAction(ACTION_CLICK)`？ | 否。JS asset 无 `performAction`/`ACTION_CLICK` 匹配，且点击路径不获取 `AccessibilityNodeInfo` |
| 是否存在其他 `click` 实现？ | 未发现；只有第 428 行一个 `function click(x, y)` |

证据文件：`evidence/botjs_asset_excerpts.txt`、`evidence/botjs_dex_evidence.json`、`evidence/android_api_evidence.json`。