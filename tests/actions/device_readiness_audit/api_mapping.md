# Phase 2B.3.3 — Actions 九种动作 API 映射审计

- 审计基线：`87b5af19e03b166f0f6dc70585373e267e3fcfb2`（`main`，Phase 2B.3.2.2 验收提交）
- 审计日期：2026-12-29
- 本阶段性质：只做静态源码与既有证据核对，**不执行任何真实设备输入**；所有设备实测状态均为 `DEVICE_NOT_TESTED`。
- 证据标签：`STATIC_VERIFIED` / `LOCAL_TEST_VERIFIED` / `DEVICE_NOT_TESTED` / `UNKNOWN`（本阶段不产生 `DEVICE_VERIFIED`）。

## 1. 证据来源

| 证据 | 位置 | 说明 |
| --- | --- | --- |
| Actions 公开方法 | `platform/actions.js:967-1001` | `click`、`longClick`、`press`、`swipe`、`gesture`、`gestures`、`globalAction`、`back`、`home` |
| Actions 参数校验 | `platform/actions.js:167-274` | `finiteNumber`、`positiveNumber`、`nonNegativeNumber`、`normalizePoint(s)`、`normalizeCallOptions`、`normalizeRequest` |
| Actions 坐标边界 | `platform/actions.js:309-342`、`846-858` | 每次 `execute` 重新读取屏幕并调用 `validateBounds` |
| Actions 默认后端 | `platform/actions.js:376-437` | 延迟 `require('accessibility')`、`invoke`、`dispatch` 的 7 个请求 kind 映射 |
| Actions 执行/队列 | `platform/actions.js:846-965` | `execute`、`pump`、`submit` |
| Actions 生命周期 | `platform/actions.js:556-844`、`1003-1068` | `timeoutError`、`onTimeout`、`finish`、`getStatus`、`diagnoseBackendState` |
| Bot.js 1.0.4 源码片段 | `tests/actions_api_audit/evidence/run1/source_snippets.json` | `assets/v8/built_in_modules/accessibility.js`（sha256 `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561`） |
| Bot.js 1.0.4 类型声明 | `tests/actions_api_audit/evidence/run1/type_declarations.json` | `@autojs/types-pro9/libautojs9.d.ts` |
| Phase 2B.3.1 API 清单 | `tests/actions_api_audit/evidence/run1/api_inventory.json` | 各 API 的源码/类型行号、返回、错误路径、`RUNTIME_TESTED:NOT_TESTED` |
| Phase 2B.3.2.x 本地单测 | `tests/actions/unit.node.js`、`tests/actions/out/phase2b3_2_unit.result.json` | fake backend / fake screen；107/107、Node v16.14.0（上一阶段既有证据） |

## 2. 全局共享行为（九种动作共同适用）

### 2.1 执行模型

- 公开方法全部通过 `submit(kind, fields, callOptions)` 进入单一 FIFO 队列；默认 `maxQueueSize=32`，超限时返回 rejected Promise `ACTIONS_QUEUE_FULL`，不入队。`[STATIC_VERIFIED]`
- 同一时刻只允许一个 `inFlight`；`pump()` 在 `inFlight` 非空时直接 `return`，不会同时启动第二条动作。`[STATIC_VERIFIED]`
- 每次 `execute(entry)` 都重新调用 `readScreenSnapshot(getScreenInfo)`，再按本次宽高做边界校验；没有缓存屏幕尺寸。`[STATIC_VERIFIED]`
- 默认 `getScreenInfo` 直到真正执行动作时才调用 `require('./device').readDeviceInfo()`；`createActions()` 构造阶段不加载真实 `accessibility`，也不执行输入。`[STATIC_VERIFIED]`，并有既有 fake 单测覆盖 `[LOCAL_TEST_VERIFIED]`。
- 坐标按当前屏幕像素直接传给 Bot.js，**不做 dp/density 转换，也不做方向/坐标变换**。`[STATIC_VERIFIED]`

### 2.2 坐标与参数校验

- 所有坐标必须是有限数（`typeof number` 且 `Number.isFinite`）；宽高必须是正有限数。
- 边界使用半开区间：`p.x < 0 || p.x >= screen.width || p.y < 0 || p.y >= screen.height` 即拒绝。`[STATIC_VERIFIED]`
- 受坐标边界约束的动作：
  - `click` / `longClick` / `press`：校验单点。
  - `swipe`：校验起点、终点。
  - `gesture`：校验 points 数组中的每一个点。
  - `gestures`：校验每个 stroke 的 points 中的每一个点。
  - `globalAction`（包括 `back` / `home`）：**不校验坐标**。`[STATIC_VERIFIED]`
- 时长/延迟只校验正有限数（`durationMs > 0`）或非负有限数（`delayMs >= 0`）；Actions **没有** duration 上下限、路径长度、手势数量、Android 版本或 `globalAction` 白名单校验。`[STATIC_VERIFIED]`；这些底层限制是否存在 `[UNKNOWN]`，需要设备实测或 Bot.js 官方确认。

### 2.3 返回与异常统一映射

Actions 对九种动作统一返回 Promise，结果按以下规则处理：

| 底层表现 | Actions 结果 | 证据 |
| --- | --- | --- |
| 参数校验失败 | 返回 rejected Promise，`ACTIONS_INVALID_ARGUMENT`，不会入队/不会调用后端 | `[STATIC_VERIFIED]` |
| 队列已满 | 返回 rejected Promise，`ACTIONS_QUEUE_FULL` | `[STATIC_VERIFIED]` |
| 读取屏幕失败 / 宽高非法 | `ACTIONS_SCREEN_UNAVAILABLE`，不会调用后端 | `[STATIC_VERIFIED]` |
| 坐标越界 | `ACTIONS_OUT_OF_BOUNDS`，不会调用后端 | `[STATIC_VERIFIED]` |
| 默认后端 `require('accessibility')` 失败/模块为空 | `ACTIONS_MODULE_UNAVAILABLE` | `[STATIC_VERIFIED]` |
| 所需 API 不是函数 / `StrokeDescription` 不是构造函数 | `ACTIONS_BACKEND_UNAVAILABLE` | `[STATIC_VERIFIED]` |
| 后端同步 throw 或 Promise reject | `ACTIONS_BACKEND_ERROR`；若错误文本命中明确的无障碍服务/权限模式，则 `ACTIONS_PERMISSION_DENIED` | `[STATIC_VERIFIED]`，fake 单测 `[LOCAL_TEST_VERIFIED]` |
| 底层 resolve `true` | Promise resolve，`result: true` | `[STATIC_VERIFIED]`；仅表示 Bot.js 回调/接口返回 true，不代表界面发生变化 |
| 底层 resolve `false` | rejected Promise，`ACTIONS_REJECTED` | `[STATIC_VERIFIED]` |
| 底层返回非 boolean（或非 Promise） | rejected Promise，`ACTIONS_PROTOCOL_ERROR` | `[STATIC_VERIFIED]` |

权限错误分类采用明确匹配，不把普通错误泛化为权限错误：

- 匹配模式：`accessibility service is not enabled`、`accessibility service (is) (disabled|not connected|unavailable|not running)`、`accessibility permission (is) (denied|not granted|missing)`、`(no|missing) accessibility (service|permission)`、`bind_accessibility_service`（大小写不敏感）。`[STATIC_VERIFIED]`
- Bot.js `requiresService(message = 'accessibility service is not enabled')` 在 `service` 为空时同步抛出该默认消息 `[STATIC_VERIFIED]`；因此默认后端下的“服务未启用/未连接”会归到 `ACTIONS_PERMISSION_DENIED`，并保留 `originalMessage` 与 `cause`。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`（fake 错误文本测试）
- 普通 `Permission denied` 或无关错误不命中上述模式时保持 `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`

### 2.4 超时与 Promise 生命周期

- 默认 `defaultTimeoutMs=15000`；`options.timeoutMs` 必须是正有限数；计时从入队开始。`[STATIC_VERIFIED]`
- **queued 超时**：从等待队列移除，返回 `ACTIONS_TIMEOUT_QUEUED`，不会调用后端。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- **in-flight 超时**：只标记 `callerTimedOut=true`、记录首次 `timedOutAtMs`、`blockedByPending=true`，并拒绝调用方 `ACTIONS_TIMEOUT_IN_FLIGHT`；**不清空 `inFlight`、不调用 `pump()`、不启动下一条动作**。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- 只有底层 Promise 真正 settle 后才进入 `finish()` 清空 `inFlight`、释放队列并 `pump()`；迟到 settle 会记录 `lastLateSettle` 且不二次 settle 调用方。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- 若底层 Promise 永久不 settle：`inFlight` 持续占用，达到 `stuckThresholdMs`（默认 30000 ms）且调用方已超时后只诊断 `BACKEND_STUCK`，**不自动解锁**。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- 上述超时生命周期是 Actions 自身语义；Bot.js 1.0.4 的手势 Promise 只有 `onCompleted`/`onCancelled`/`dispatchGesture` 返回值路径，没有 JS 层 reject、timeout 或 cancel API。`[STATIC_VERIFIED]`（Phase 2B.3.1 源码片段）

### 2.5 权限依赖（所有九种动作共同）

Bot.js 1.0.4 的 `accessibility` 手势/全局动作入口在派发前调用 `requiresService()`；`service` 为空时同步抛出 `Error('accessibility service is not enabled')`。Actions 自身不调用 `enableService()`，不修改无障碍设置；权限依赖由默认 `accessibility` 模块承担。九种动作均需要 Bot.js 无障碍服务可用。`[STATIC_VERIFIED]`；真实设备上当前服务是否启用/绑定 `DEVICE_NOT_TESTED`。

## 3. 九种动作总览

| # | Actions 公开方法 | 内部 kind | 默认后端底层 API（Bot.js 1.0.4） | 底层返回形态 | Actions 设备状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | `click(x, y, options?)` | `tap` | `accessibility.click(x, y)` | `Promise<boolean>` | `DEVICE_NOT_TESTED` |
| 2 | `longClick(x, y, options?)` | `longPress` | `accessibility.longClick(x, y)` | `Promise<boolean>` | `DEVICE_NOT_TESTED` |
| 3 | `press(x, y, durationMs, options?)` | `press` | `accessibility.press(x, y, durationMs)` | `Promise<boolean>` | `DEVICE_NOT_TESTED` |
| 4 | `swipe(x1, y1, x2, y2, durationMs, options?)` | `swipe` | `accessibility.swipe(x1, y1, x2, y2, durationMs)` | `Promise<boolean>` | `DEVICE_NOT_TESTED` |
| 5 | `gesture(points, durationMs, options?)` | `gesture` | `accessibility.performGesture(points, durationMs, delayMs)` | `Promise<boolean>` | `DEVICE_NOT_TESTED` |
| 6 | `gestures(strokes, options?)` | `gestures` | `new accessibility.StrokeDescription(points, durationMs, delayMs)` → `accessibility.performGestures(strokes)` | `Promise<boolean>` | `DEVICE_NOT_TESTED` |
| 7 | `globalAction(action, options?)` | `globalAction` | `accessibility.performGlobalAction(action)` | 同步 `boolean`（被 Actions 包装为 Promise） | `DEVICE_NOT_TESTED` |
| 8 | `back(options?)` | `globalAction` | `accessibility.performGlobalAction('back')` | 同步 `boolean`（被 Actions 包装为 Promise） | `DEVICE_NOT_TESTED` |
| 9 | `home(options?)` | `globalAction` | `accessibility.performGlobalAction('home')` | 同步 `boolean`（被 Actions 包装为 Promise） | `DEVICE_NOT_TESTED` |

## 4. 逐动作映射明细

以下每个动作均按任务书要求记录十个字段。源码依据中的 Bot.js 片段均来自 `tests/actions_api_audit/evidence/run1/source_snippets.json` 与 `type_declarations.json`；具体行号沿用 Phase 2B.3.1 静态审计证据。

### 4.1 `click(x, y, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.click(x, y, options?)`；`platform/actions.js:967-969` |
| 底层 Accessibility API | `accessibility.click(x, y)`；Actions 映射 `kind='tap'` → `invoke(mod, 'click', [x, y])`（`actions.js:409-410`） |
| 参数映射 | Actions `normalizeRequest('tap')` 校验 `x`、`y` 为有限数；`options.timeoutMs` 正有限数；坐标按像素原样传递。Bot.js `click(x, y)` 内部调用 `press(x, y, TAB_TIMEOUT)`，`TAB_TIMEOUT = ViewConfiguration.getTapTimeout() + 50`，最终 `performGesture([{x,y}], TAB_TIMEOUT)`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：`x/y` 类型/有限数校验 + 执行前 `validateBounds` 单点半开区间校验；无 duration 参数。Bot.js：类型声明 `click(x: number, y: number): Promise<boolean>`，无公开参数语义校验注释。`[STATIC_VERIFIED]` |
| 返回值 | Actions 返回 `Promise<{ok:true, actionId, kind:'tap', result:true, ...}>`；若 Bot.js resolve `false` 则 reject `ACTIONS_REJECTED`。Bot.js 类型 `Promise<boolean>`；源码 `onCompleted` resolve(true)，`onCancelled` 或 `dispatchGesture` 返回 false 时 resolve(false)。`[STATIC_VERIFIED]`；真实界面语义 `DEVICE_NOT_TESTED` |
| 异常行为 | 参数/越界在 Actions 侧拒绝且不调用后端；Bot.js 若 `service` 为空，`requiresService()` 抛 `accessibility service is not enabled`（经 async wrapper 表现为 rejected Promise），Actions 分类为 `ACTIONS_PERMISSION_DENIED`；Android 版本不满足/构造手势失败等由 Bot.js 抛出，Actions 捕获为 `ACTIONS_BACKEND_ERROR`（若文本不命中权限模式）。`[STATIC_VERIFIED]` |
| 超时行为 | 遵循统一队列语义：等待中 `ACTIONS_TIMEOUT_QUEUED`；已派发调用方超时返回 `ACTIONS_TIMEOUT_IN_FLIGHT`，但队列保持锁定直到 Bot.js Promise settle。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`（通用 fake 用例） |
| 权限依赖 | 需要 Bot.js 无障碍服务已启用且 `accessibility` 实例已绑定；Actions 不调用 `enableService()`。`[STATIC_VERIFIED]`；真实权限状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:967-969, 222-224, 309-342, 409-410, 846-883`；`source_snippets.json` `accessibility.js:409-545, 548-610`；`type_declarations.json` `click`；`api_inventory.json` `click`（`MODULE_AVAILABLE:YES`、`FUNCTION_AVAILABLE:YES`、`PERMISSION_GRANTED:NOT_TESTED`、`RUNTIME_TESTED:NOT_TESTED`） |
| 设备验证状态 | `DEVICE_NOT_TESTED`（本阶段禁止真实输入） |

### 4.2 `longClick(x, y, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.longClick(x, y, options?)`；`platform/actions.js:971-973` |
| 底层 Accessibility API | `accessibility.longClick(x, y)`；Actions 映射 `kind='longPress'` → `invoke(mod, 'longClick', [x, y])`（`actions.js:411-412`） |
| 参数映射 | Actions `normalizeRequest('longPress')` 校验 `x/y` 有限数；无 duration 参数；像素坐标原样传递。Bot.js `longClick(x,y)` → `press(x, y, LONG_PRESS_TIMEOUT)`，`LONG_PRESS_TIMEOUT = ViewConfiguration.getLongPressTimeout() + 100`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：`x/y` 有限数 + 单点半开区间边界；无 duration 校验。Bot.js 类型 `longClick(x,y): Promise<boolean>`。`[STATIC_VERIFIED]` |
| 返回值 | Actions 返回 Promise；Bot.js 返回 `Promise<boolean>`，`onCompleted` → true，`onCancelled`/dispatch false → false；Actions 对 false 报 `ACTIONS_REJECTED`。`[STATIC_VERIFIED]` |
| 异常行为 | 同 `click`：参数/越界由 Actions 拒绝；Bot.js 服务缺失抛 `accessibility service is not enabled`，Actions 归 `ACTIONS_PERMISSION_DENIED`；其他底层异常归 `ACTIONS_BACKEND_ERROR`（除非命中明确权限模式）。`[STATIC_VERIFIED]` |
| 超时行为 | 同统一队列/超时语义；in-flight 超时队列锁定直到底层 settle。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`（通用 fake 用例） |
| 权限依赖 | 需要 Bot.js 无障碍服务可用；Actions 不启用服务。`[STATIC_VERIFIED]`；当前权限状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:971-973, 222-224, 309-342, 411-412`；`source_snippets.json` `accessibility.js:409-545`（`LONG_PRESS_TIMEOUT`、`longClick`）；`type_declarations.json` `longClick`；`api_inventory.json` `longClick` |
| 设备验证状态 | `DEVICE_NOT_TESTED` |

### 4.3 `press(x, y, durationMs, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.press(x, y, durationMs, options?)`；`platform/actions.js:975-977` |
| 底层 Accessibility API | `accessibility.press(x, y, durationMs)`；Actions 映射 `kind='press'` → `invoke(mod, 'press', [x, y, durationMs])`（`actions.js:413-414`） |
| 参数映射 | Actions：`x/y` 有限数、`durationMs` 正有限数；像素坐标与毫秒时长原样传递。Bot.js `press(x, y, duration)` → `performGesture([{x,y}], duration)`（单点路径，delay 默认 0）。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：正有限数 duration（仅 `>0`，无上限/下限）；坐标执行前单点边界校验。Bot.js：类型 `press(x:number,y:number,duration:number): Promise<boolean>`；源码不对 duration 做数值范围校验。`[STATIC_VERIFIED]` |
| 返回值 | Actions 返回 Promise；Bot.js 返回 `Promise<boolean>`（完成 true / 取消或 dispatch false 为 false）；Actions 将 false 转 `ACTIONS_REJECTED`。`[STATIC_VERIFIED]` |
| 异常行为 | 同统一映射；Bot.js 服务缺失抛明确错误并被 Actions 归 `ACTIONS_PERMISSION_DENIED`；其他同步/异步异常归 `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` |
| 超时行为 | 同统一队列/超时语义；调用方超时不释放队列，等待 Bot.js 手势 Promise settle。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`（通用 fake 用例） |
| 权限依赖 | 需要 Bot.js 无障碍服务；Actions 不调用 `enableService()`。`[STATIC_VERIFIED]`；真实权限状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:975-977, 225-231, 309-342, 413-414`；`source_snippets.json` `accessibility.js:409-545`（`press`）；`type_declarations.json` `press`；`api_inventory.json` `press` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；具体 Android API 可接受时长上下限、超长 press 行为 `[UNKNOWN]` |

### 4.4 `swipe(x1, y1, x2, y2, durationMs, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.swipe(x1, y1, x2, y2, durationMs, options?)`；`platform/actions.js:979-981` |
| 底层 Accessibility API | `accessibility.swipe(x1, y1, x2, y2, durationMs)`；Actions 映射 `kind='swipe'` → `invoke(mod, 'swipe', [x1, y1, x2, y2, durationMs])`（`actions.js:415-416`） |
| 参数映射 | Actions：四点均有限数、`durationMs` 正有限数；像素坐标/ms 原样传递。Bot.js `swipe(x1,y1,x2,y2,duration)` → `performGesture([{x:x1,y:y1},{x:x2,y:y2}], duration)`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：四点有限数 + 起点和终点分别做半开区间边界校验；duration 仅 `>0`。Bot.js：类型 `swipe(x1,y1,x2,y2,duration): Promise<boolean>`；未校验起终点是否相同、路径长度等。`[STATIC_VERIFIED]` |
| 返回值 | Actions 返回 Promise；Bot.js `Promise<boolean>`；Actions 对 false 报 `ACTIONS_REJECTED`。`[STATIC_VERIFIED]` |
| 异常行为 | 同统一映射；Bot.js 服务缺失抛明确错误（Actions 归 `ACTIONS_PERMISSION_DENIED`）；其他手势构造/执行异常归 `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` |
| 超时行为 | 同统一队列/超时语义；底层 Promise 未 settle 时队列不释放。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]` |
| 权限依赖 | 需要 Bot.js 无障碍服务；Actions 不启用/不修改设置。`[STATIC_VERIFIED]`；权限状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:979-981, 232-240, 309-342, 415-416`；`source_snippets.json` `accessibility.js:409-545`（`swipe`）；`type_declarations.json` `swipe`；`api_inventory.json` `swipe` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；duration 上下限/滑动轨迹语义 `[UNKNOWN]` |

### 4.5 `gesture(points, durationMs, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.gesture(points, durationMs, options?)`；`platform/actions.js:983-985` |
| 底层 Accessibility API | `accessibility.performGesture(points, durationMs, delayMs)`；Actions 映射 `kind='gesture'` → `invoke(mod, 'performGesture', [points, durationMs, delayMs])`（`actions.js:417-418`） |
| 参数映射 | Actions：`points` 非空数组，每项必须是含数值有限 `x/y` 的普通对象；`durationMs` 正有限数；`options.delayMs` 缺省为 0，必须为非负有限数。传给 Bot.js 的 `delayMs` 为显式第三参数。Bot.js `performGesture(points, duration, delay=0)` → `performGestures([new StrokeDescription(points, duration, delay)])`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：至少 1 个点、每点有限数、全部点边界校验、duration 正有限数、delay 非负有限数；无最大点数/总时长/路径长度校验。Bot.js `performGesture` 直接转调 `performGestures`；`StrokeDescription` 只检查 `points.length === 0`。`[STATIC_VERIFIED]`；Android 侧限制 `[UNKNOWN]` |
| 返回值 | Actions 返回 Promise；Bot.js 返回 `Promise<boolean>`（onCompleted true；onCancelled/dispatch false 为 false）；Actions 对 false 报 `ACTIONS_REJECTED`。`[STATIC_VERIFIED]` |
| 异常行为 | Actions 参数/越界在派发前拒绝；Bot.js `performGesture` 为 async wrapper，服务缺失/空点/Android 版本不满足等抛错会表现为 rejected Promise，Actions 按权限模式或 `ACTIONS_BACKEND_ERROR` 分类。`[STATIC_VERIFIED]` |
| 超时行为 | 同统一队列/超时语义；in-flight 超时不取消底层手势、不释放队列。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]` |
| 权限依赖 | 需要 Bot.js 无障碍服务及 Android N+（`performGestures` 内 `OS.requiresAndroidVersion(ANDROID_N)`）；Actions 不启用服务。`[STATIC_VERIFIED]`；设备端服务/版本状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:983-985, 241-247, 190-205, 309-342, 417-418`；`source_snippets.json` `accessibility.js:409-545, 548-610, 1158-1207`；`type_declarations.json` `performGesture`、`Point`；`api_inventory.json` `performGesture` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；路径/时长/点数上限与 `delay` 实际语义 `[UNKNOWN]` |

### 4.6 `gestures(strokes, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.gestures(strokes, options?)`；`platform/actions.js:987-989` |
| 底层 Accessibility API | `accessibility.StrokeDescription` + `accessibility.performGestures(strokes)`；Actions 映射 `kind='gestures'`（`actions.js:419-428`） |
| 参数映射 | Actions：`strokes` 非空数组，每项为普通对象：`points` 非空数组（每点有限 x/y）、`durationMs` 正有限数、`delayMs` 缺省 0 且非负有限数。默认后端先检查 `typeof mod.StrokeDescription === 'function'`，再对每个 stroke 执行 `new mod.StrokeDescription(points, durationMs, delayMs)`，最后 `performGestures(strokes)`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：strokes 非空；每个 stroke 的 points 非空、每点有限数、全部点边界校验；每个 duration 正有限数、delay 非负有限数；无 stroke 数量/交错/重叠/最大时长限制。Bot.js `performGestures` 检查 Android N+、`gestures.length !== 0`、`requiresService()`；`StrokeDescription` 只检查 points 非空。`[STATIC_VERIFIED]`；Android 手势构建器限制 `[UNKNOWN]` |
| 返回值 | Actions 返回 Promise；Bot.js 返回 `Promise<boolean>`；`onCompleted` true，`onCancelled` 或 dispatch false 为 false；Actions 对 false 报 `ACTIONS_REJECTED`。`[STATIC_VERIFIED]` |
| 异常行为 | Actions 先校验 `StrokeDescription` 为函数，缺少则 `ACTIONS_BACKEND_UNAVAILABLE`；Bot.js `performGestures` 的 Android 版本/空列表/服务缺失/构建器失败等同步异常由 Actions `execute` 捕获；服务缺失明确消息归 `ACTIONS_PERMISSION_DENIED`，其余归 `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]`；跨 stroke 同时执行语义 `[UNKNOWN]` |
| 超时行为 | 同统一队列/超时语义；底层的 `dispatchGesture` 回调未到达时 Promise pending，队列保持锁定；超时不能取消底层手势。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`（fake 映射/通用队列） |
| 权限依赖 | `performGestures` 需要无障碍服务；Actions 不启用服务；Android N+ 版本要求 `[STATIC_VERIFIED]`；设备实际状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:987-989, 248-261, 309-342, 419-428, 376-437`；`source_snippets.json` `accessibility.js:548-610, 1158-1207`；`type_declarations.json` `performGestures`、`StrokeDescription`；`api_inventory.json` `performGestures`、`StrokeDescription` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；多指/多 stroke 实际执行、重叠/交错、时长和延迟限制 `[UNKNOWN]` |

### 4.7 `globalAction(action, options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.globalAction(action, options?)`；`platform/actions.js:991-993` |
| 底层 Accessibility API | `accessibility.performGlobalAction(action)`；Actions 映射 `kind='globalAction'` → `invoke(mod, 'performGlobalAction', [action])`（`actions.js:430-431`） |
| 参数映射 | Actions：`action` 必须是 trim 后非空字符串，或非负整数；字符串会 trim，数字原样；无白名单限制。Bot.js `performGlobalAction(action)`：number 直接传 `service.performGlobalAction(action)`；string 转大写后取 `AccessibilityService['GLOBAL_ACTION_' + action.toUpperCase()]` 传入。`back`/`home` 是字符串映射的特例。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：仅 non-empty string 或 non-negative integer；不校验字符串是否为 `GlobalAction` 合法枚举，也不校验数值常量有效性。Bot.js：类型声明 `GlobalAction` 为有限字符串联合（`back`、`home`、`recents`、`notifications`、`quick_settings`、`power_dialog`、`toggle_split_screen`、`lock_screen`、`take_screenshot`、`keycode_headsethook`、`accessibility_button`、`accessibility_shortcut`、`accessibility_all_apps`）或 `number`；源码未对未知字符串做显式校验。`[STATIC_VERIFIED]`；未知字符串/无效数值在 Android 层的实际行为 `[UNKNOWN]` |
| 返回值 | Actions 公开方法总是返回 Promise；默认后端 `performGlobalAction` 同步返回 `boolean`，Actions `Promise.resolve(returned)` 后 true 成功、false → `ACTIONS_REJECTED`、非 boolean → `ACTIONS_PROTOCOL_ERROR`。`[STATIC_VERIFIED]` |
| 异常行为 | Actions 参数非法在入队前拒绝；`globalAction` 无坐标边界校验。Bot.js `performGlobalAction` 同步调用 `requiresService()`，服务为空抛 `accessibility service is not enabled`，Actions 捕获后归 `ACTIONS_PERMISSION_DENIED`；其他同步异常归 `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` |
| 超时行为 | Actions 统一计时：queued 超时不下发；in-flight 超时后队列锁定直到该同步返回值路径完成（或自定义 backend Promise settle）。默认 Bot.js 同步返回，通常很快完成，但 Actions 仍使用同一超时/锁定不变量。`[STATIC_VERIFIED]`；真实设备异常阻塞行为 `DEVICE_NOT_TESTED` |
| 权限依赖 | `performGlobalAction` 直接需要 Bot.js 无障碍服务；Actions 不启用服务、不调用 `back()`/`home()` 等 Actions 之外的 wrapper。`[STATIC_VERIFIED]` |
| 静态证据 | `platform/actions.js:991-993, 262-270, 430-431, 846-883`；`source_snippets.json` `accessibility.js:548-610`（`performGlobalAction`）；`type_declarations.json` `GlobalAction`、`performGlobalAction`；`api_inventory.json` `performGlobalAction` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；`GlobalAction` 各枚举/数值的真实效果与未知值行为 `[UNKNOWN]` |

### 4.8 `back(options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.back(options?)`；`platform/actions.js:995-997` |
| 底层 Accessibility API | `accessibility.performGlobalAction('back')`；Actions 通过 `globalAction('back', options)` → `invoke(mod, 'performGlobalAction', ['back'])`。注意：Actions 没有直接调用 Bot.js 的 `accessibility.back()` wrapper，但 Bot.js `back()` 本身也是 `performGlobalAction('back')`。`[STATIC_VERIFIED]` |
| 参数映射 | Actions：无坐标/动作参数；仅透传 `callOptions`（`timeoutMs`）。字符串 `'back'` 原样交给 `performGlobalAction`，Bot.js 映射到 `GLOBAL_ACTION_BACK`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：只校验 options；无坐标边界校验。Bot.js：类型 `back(): boolean`；`performGlobalAction('back')` 由 `requiresService()` 保护。`[STATIC_VERIFIED]` |
| 返回值 | Actions 返回 Promise；后端同步 boolean 被 `Promise.resolve` 包装；true 成功，false → `ACTIONS_REJECTED`。`[STATIC_VERIFIED]` |
| 异常行为 | 参数错误入队前拒绝；Bot.js 服务缺失抛明确错误 → `ACTIONS_PERMISSION_DENIED`；其他异常 → `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` |
| 超时行为 | 同统一队列/超时语义；默认同步返回路径。`[STATIC_VERIFIED]`；设备端实际返回时机 `DEVICE_NOT_TESTED` |
| 权限依赖 | 需要 Bot.js 无障碍服务可用；Actions 不修改系统设置。`[STATIC_VERIFIED]`；设备当前状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:995-997, 991-993, 430-431`；`source_snippets.json` `accessibility.js:548-610, 611-820`（`back()` → `performGlobalAction('back')`）；`type_declarations.json` `back`、`performGlobalAction`；`api_inventory.json` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；返回 true 是否必然导致界面返回栈变化不能仅凭 API 断言 `[UNKNOWN]`（需设备界面观察） |

### 4.9 `home(options?)`

| 字段 | 审计结果 |
| --- | --- |
| 公开方法 | `actions.home(options?)`；`platform/actions.js:999-1001` |
| 底层 Accessibility API | `accessibility.performGlobalAction('home')`；Actions 通过 `globalAction('home', options)` → `invoke(mod, 'performGlobalAction', ['home'])`；Bot.js `home()` wrapper 也调用 `performGlobalAction('home')`。`[STATIC_VERIFIED]` |
| 参数映射 | Actions：无坐标/动作参数；仅透传 `callOptions`（`timeoutMs`）。字符串 `'home'` 交给 `performGlobalAction`，Bot.js 映射到 `GLOBAL_ACTION_HOME`。`[STATIC_VERIFIED]` |
| 参数校验 | Actions：只校验 options；无坐标边界校验。Bot.js：类型 `home(): boolean`。`[STATIC_VERIFIED]` |
| 返回值 | Actions 返回 Promise；true 成功，false → `ACTIONS_REJECTED`，非 boolean → `ACTIONS_PROTOCOL_ERROR`。`[STATIC_VERIFIED]` |
| 异常行为 | 参数错误入队前拒绝；Bot.js 服务缺失抛明确错误 → `ACTIONS_PERMISSION_DENIED`；其他异常 → `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` |
| 超时行为 | 同统一队列/超时语义；默认同步返回路径。`[STATIC_VERIFIED]`；设备端实际行为 `DEVICE_NOT_TESTED` |
| 权限依赖 | 需要 Bot.js 无障碍服务可用；Actions 不修改系统设置。`[STATIC_VERIFIED]`；设备当前状态 `DEVICE_NOT_TESTED` |
| 静态证据 | `platform/actions.js:999-1001, 991-993, 430-431`；`source_snippets.json` `accessibility.js:548-610, 611-820`（`home()` → `performGlobalAction('home')`）；`type_declarations.json` `home`、`performGlobalAction`；`api_inventory.json` |
| 设备验证状态 | `DEVICE_NOT_TESTED`；返回 true 是否必然回到桌面及目标界面变化 `[UNKNOWN]`（需设备界面观察） |

## 5. 静态结论与设备未验证项

- 九种动作都能在 `platform/actions.js` 找到公开方法、入参校验、默认后端映射、统一返回/异常/超时生命周期；静态映射完整。`[STATIC_VERIFIED]`
- 默认后端只使用 `accessibility.click/longClick/press/swipe/performGesture/performGestures/StrokeDescription/performGlobalAction`，没有额外注入或修改 Bot.js 的权限/设置调用。`[STATIC_VERIFIED]`
- 所有九种动作的设备实测状态均为 `DEVICE_NOT_TESTED`。不会把既有 Phase 2B.2 的截屏相关实验或 Phase 2B.3.2 的 fake 单测当作设备输入验证。
- 尚未确认的底层语义（标记 `UNKNOWN`，需要在获准的设备测试中通过可观察界面和真实返回值确认）：
  1. Android 对 `durationMs`、`delayMs`、路径点数、stroke 数、总时长、重叠/交错手势的实际接受范围与截断行为。
  2. `globalAction` 未知字符串、无效数值枚举的实际行为；`back`/`home` 返回 true 与界面状态变化的对应关系。
  3. Bot.js `performGestures` / `performGesture` 在真实设备上的回调时机（`onCompleted`/`onCancelled`）、超时敏感度和服务被解绑时的异常文案。
  4. 真实坐标像素、方向、状态栏/导航栏偏移是否与 Actions 直接传入的 720×1280 像素一致（本阶段不实测）。
