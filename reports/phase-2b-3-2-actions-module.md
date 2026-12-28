# Phase 2B.3.2 — Actions 模块接口设计与实现

- 阶段：Phase 2B.3.2
- 目标：基于 Phase 2B.3.1 的 `accessibility` 静态审计结论，完成统一 Actions 接口设计与本地实现；**不执行任何设备输入动作，不接入 `main.node.js`**。
- 状态：**本地逻辑单测通过（75/75，fake backend / fake screen）**；设备输入实测 **NOT TESTED**；等待架构师独立审核。
- 基线：Bot.js `1.0.4` / Node.js v16.14.0 / 第二代 API（Phase 2B.3.1 静态审计基线，本阶段未重新检查 APK 或设备）。

> 说明：本报告保留 Phase 2B.3.2 初版的原始设计记录。Phase 2B.3.2 初版审核后被要求补正；补正内容（生命周期字段、BACKEND_BUSY/BACKEND_STUCK 诊断、权限错误分类、`timedOutAt` 修正、Node.js 16.14.0 实测）见 [`phase-2b-3-2-1-actions-correction.md`](phase-2b-3-2-1-actions-correction.md)。

> 标记约定：**[事实-F]** 本阶段代码/测试直接确认；**[推断-I]** 基于静态代码与实现的推导，未做设备实测；**[建议-R]** 架构建议；**[UNKNOWN]** 当前没有运行时证据。Phase 2B.3.1 已确认 `accessibility` 手势返回的 Promise 只有 `resolve(true/false)`，没有 JS 层 `reject`、超时或取消入口。

## 1. 阶段边界

- 新增正式候选模块 `platform/actions.js`，但**未修改也未接入** `main.node.js`。
- 未修改 `platform/device.js`、`platform/capabilities.js`、`platform/screen-provider.js`、`core/`。
- 未调用真实 `accessibility` 输入 API、`shell` 输入、`root_automator`、MCP、MediaProjection、ScreenCapturer 或 Accessibility Screenshot。
- 未修改 Bot.js APK、Manifest、DEX、无障碍服务状态、Android 设置或模拟器刷新率。
- Phase 2B.2 资源管理保持 **BLOCKED**；Phase 2C 保持 **NOT APPROVED**；D1 Accessibility Screenshot 继续暂停等待 Bot.js 官方回复；刷新率保持 15 FPS。

## 2. 统一 Actions 接口

**[事实-F]** `createActions(options)` 返回的实例提供以下 Promise 方法；每次成功返回结果对象 `{ok:true, actionId, kind, result:true, startedAt, completedAt, queueWaitMs, backendDurationMs, totalDurationMs, screen, request}`，失败以 `ActionsError` reject。

| 方法 | 归一化请求 | 默认 `accessibility` 后端映射 |
| --- | --- | --- |
| `click(x, y, options?)` | `tap` | `accessibility.click(x, y)` |
| `longClick(x, y, options?)` | `longPress` | `accessibility.longClick(x, y)` |
| `press(x, y, durationMs, options?)` | `press` | `accessibility.press(x, y, durationMs)` |
| `swipe(x1, y1, x2, y2, durationMs, options?)` | `swipe` | `accessibility.swipe(x1, y1, x2, y2, durationMs)` |
| `gesture(points, durationMs, options?)` | `gesture`（`options.delayMs` 可选，默认 0） | `accessibility.performGesture(points, durationMs, delayMs)` |
| `gestures(strokes, options?)` | `gestures`（每项 `{points, durationMs, delayMs?}`） | `new accessibility.StrokeDescription(...)` → `accessibility.performGestures(strokes)` |
| `globalAction(action, options?)` | `globalAction` | `accessibility.performGlobalAction(action)`（同步 boolean） |
| `back(options?)` / `home(options?)` | `globalAction` | `performGlobalAction('back' / 'home')` |
| `getStatus()` / `getDiagnostics()` / `whenIdle()` | — | 状态、有界历史诊断、队列清空等待 |

- 所有动作方法的 `options` 支持 `timeoutMs`（调用方总等待预算，从入队开始计时；默认 `15000` ms，必须为正有限数）。
- 默认后端由 `createAccessibilityBackend()` 延迟加载 `require('accessibility')`；**构造 Actions 或后端时不加载模块、不执行输入**。支持测试注入 `loadModule` / 自定义 `backend.dispatch`。
- **[建议-R]** 本阶段不把 `shell`、`root_automator`、内部 `org.botjs.api.core.accessibility.Accessibility` 作为默认后端；它们未通过设备输入验证，且 Phase 2B.3.1 已记录静态风险。

## 3. 坐标与方向策略

- **[事实-F] 单位与原点**：按当前屏幕像素坐标直接传递，原点左上角；不做 dp、density、scaledDensity 换算，不对坐标取整或静默截断。
- **[事实-F] 每次执行前重新读取屏幕**：默认通过 `platform/device.js` 的 `readDeviceInfo()`（每次新鲜读取）取得 `screen.width/height/orientation`；支持测试注入 `getScreenInfo`。不使用 `device.getScreenSize()` 的缓存值（Phase 2B.3.1 已指出其首次缓存风险）。
- **[事实-F] 边界校验**：执行前按最新屏幕尺寸校验所有相关点，合法范围为 `0 <= x < width`、`0 <= y < height`；越界返回 `ACTIONS_OUT_OF_BOUNDS`，且不调用后端。`swipe` 校验起点/终点；`gesture` 校验全部路径点；`gestures` 校验每条 stroke 的全部点。
- **[事实-F] 方向策略**：不自动做横竖屏坐标变换；调用方必须传递“当前方向下”的屏幕坐标。执行前读取的 `screen` 会写入结果/历史/日志。若读取失败或宽高非法，返回 `ACTIONS_SCREEN_UNAVAILABLE`，不调用后端。
- **[UNKNOWN] 旋转竞态**：本模块读取屏幕到后端真正调用 `dispatchGesture` 之间存在极短时间窗；本模块不宣称对“读取后瞬间旋转”做原子隔离。实际 Android 对方向变化的处理未做设备实测。
- **[事实-F] 时长/坐标数值校验**：`durationMs` 必须为正有限数；`delayMs` 必须为非负有限数；points 必须非空；strokes 必须非空且每项合法。**不设置未经实测的 Android duration 上下限，不把校验通过等同于 Android 接受**（Phase 2B.3.1 将此列为 `UNKNOWN`）。

## 4. 串行队列与超时生命周期（核心）

### 4.1 不变量

**[事实-F] 队列不变量：同一时刻只有一个动作处于 `in_flight`；下一条动作只在“当前动作的底层调用已经 settle（resolve 或 reject）”或“当前动作执行前预检失败”后才允许启动。**

流程：

1. `submit()` 做参数/选项校验并创建队列项，启动 `timeoutMs` 定时器；
2. `pump()` 仅在 `inFlight === null` 时取下一条，标记 `in_flight`，读取屏幕、校验边界，再调用 `backend.dispatch()`；
3. `backend.dispatch()` 的返回值统一用 `Promise.resolve(...).then(...)` 附着成功/失败处理，**同步抛错也单独捕获**；
4. `finish()` 是唯一释放队列槽位并再次调用 `pump()` 的路径（除执行前预检失败外）；调用方超时不是释放队列的路径。

### 4.2 超时语义

| 超时发生阶段 | 调用方结果 | 队列/后端行为 |
| --- | --- | --- |
| 仍在排队 `queued` | reject `ACTIONS_TIMEOUT_QUEUED` | 从队列移除，**不调用 backend**；`details.backendDispatched=false`、`underlyingPending=false`、`queueLocked=false`、`queueReleased=true`；队列可继续处理其他项 |
| 已下发 `in_flight` | reject `ACTIONS_TIMEOUT_IN_FLIGHT` | **不清空 `inFlight`、不调用 `pump()`、不释放队列**；`details.backendDispatched=true`、`underlyingPending=true`、`queueLocked=true`、`queueReleased=false`；`getStatus().blockedByPending=true`，`inFlight.callerTimedOut=true` |
| 已下发后底层迟到 resolve(`true`)/resolve(`false`)/reject | 原调用方已收到超时错误，不再二次 settle | `finish()` 记录 `lateOutcome`（`resolved_true` / `resolved_false` / `backend_rejected` / 其他错误），清除 `blockedByPending`，释放槽位并 `pump()` 启动下一条；**不会产生 unhandledRejection** |

**[事实-F] 关键保护**：`onTimeout()` 的 `in_flight` 分支只标记 `callerTimedOut`、拒绝调用方 Promise 并记录 `timeout_in_flight` 历史；它**不**清空 `inFlight`，也**不**调用 `pump()`。因此调用方超时后，即使队列中已有后续动作，底层 Promise 未 settle 前也不会再调用一次 `backend.dispatch()`。

**[事实-F] 超时后的新提交**：在 `blockedByPending=true` 期间，新动作仍可进入队列（受 `maxQueueSize` 限制），但只能等待；它们各自的 `timeoutMs` 从入队时开始计时，若在排队期间超时，会以 `ACTIONS_TIMEOUT_QUEUED` 安全移除，不会触碰后端。若队列已满，提交立即 reject `ACTIONS_QUEUE_FULL`。

**[事实-F] 不宣称取消**：本模块没有、也不会伪造底层手势取消 API；调用方超时只表示“调用方停止等待”。如果底层 Promise 永久不 settle，队列会保持 `blockedByPending=true` 且不启动下一条动作；本模块不提供强制清队列、杀引擎或 `process.exit()` 的绕过路径。这是有意的安全选择，状态与历史会如实暴露。

## 5. 错误分类

| 错误码 | 触发场景 | 是否调用后端 |
| --- | --- | --- |
| `ACTIONS_INVALID_ARGUMENT` | 参数/选项/points/strokes/action 类型或取值非法；未知 kind | 否 |
| `ACTIONS_SCREEN_UNAVAILABLE` | 屏幕信息读取抛错、`ok=false`、宽高非法 | 否 |
| `ACTIONS_OUT_OF_BOUNDS` | 任一相关坐标超出当前屏幕 `[0,width)×[0,height)` | 否 |
| `ACTIONS_QUEUE_FULL` | 等待队列达到 `maxQueueSize`（默认 32） | 否 |
| `ACTIONS_MODULE_UNAVAILABLE` | 默认后端 `require('accessibility')` 失败或模块为空 | 否（加载阶段失败） |
| `ACTIONS_BACKEND_UNAVAILABLE` | accessibility 模块缺少所需方法/`StrokeDescription` 构造器 | 否（调用前检查） |
| `ACTIONS_BACKEND_ERROR` | 后端同步抛错或 Promise reject（包括无障碍服务未连接等运行时错误） | 是（已尝试调用） |
| `ACTIONS_REJECTED` | 后端返回 `false`（手势取消/`dispatchGesture` 返回 false）或全局动作返回 false | 是 |
| `ACTIONS_PROTOCOL_ERROR` | 后端返回非 boolean（且非 Promise<boolean>） | 是 |
| `ACTIONS_TIMEOUT_QUEUED` | 排队期间调用方超时，安全移除 | 否 |
| `ACTIONS_TIMEOUT_IN_FLIGHT` | 已下发后调用方超时，底层仍 pending，队列保持锁定 | 是 |
| `ACTIONS_INTERNAL_ERROR` | 内部未预期状态 | 视情况 |

**[事实-F]** `ActionsError` 保留 `code`、`details`、`underlyingName`、`underlyingMessage`、`cause`（若有）；历史中记录有界 `summarizeError`。`performGestures` 的同步参数/服务错误会走 `backend_sync_error` → `ACTIONS_BACKEND_ERROR`（若后端抛出的是 `ActionsError` 则保留其 code）。

## 6. 日志与诊断结构

- logger 可选；不传 logger 不影响功能。所有日志通过安全包装调用，日志失败不会影响动作/队列状态。
- 事件：`action_enqueued`、`action_started`、`action_succeeded`、`action_failed`、`timeout_queued`、`timeout_in_flight`、`late_settle`。
- 字段示例：`actionId`、`kind`、`queueWaitMs`、`backendDurationMs`、`totalDurationMs`、`timeoutMs`、`code`、`outcome`、`queueLength`、`underlyingPending`、`queueReleased`、`pendingQueueLength`。请求摘要只保留路径点数/首尾点/时长等有界字段，不把完整坐标数组无限写入历史。
- `getStatus()`：`backendName`、`clockSource`、`idle`、`inFlight`（含 `callerTimedOut` / `elapsedMs` / `screen`）、`queueLength`、`blockedByPending`、`blockedForMs`、`counters`（`enqueued/started/succeeded/failed/timedOutQueued/timedOutInFlight/lateSettled`）、`lastAction`、`lastLateSettle`。
- `getDiagnostics()`：`status`、`config`、`history`（最多 `maxHistory` 条，默认 50；超限 FIFO 丢弃最旧记录）。
- 时间：单调时钟优先 `process.hrtime.bigint()`，退化 `process.hrtime()`，最后 `Date.now()` 并在 `clockSource` 暴露；同时保留 ISO 时间戳供日志关联。

## 7. 本地验证

### 7.1 命令与结果

```powershell
Set-Location D:\MiniGameBot
node tests\actions\unit.node.js
```

- 结果：**75/75 PASS，0 failed，0 unhandledRejection**（本地 Node v22；fake backend / fake screen；运行耗时约 398 ms，详见 `tests/actions/out/phase2b3_2_unit.result.json`）。
- 本单测不会 `require('accessibility')` 或 `require('device')` 的真实实现，不执行任何输入动作；只验证 JS 队列/超时/校验/映射逻辑，**不能替代设备实测**。

### 7.2 关键覆盖

1. **核心：in-flight 超时后队列保护** — A 已下发且调用方超时；`calls.length` 保持 1；B 仅排队、不触发后端；A 迟到 resolve 后 B 才启动并成功；状态显示 `blockedByPending` 从 true 恢复 false，`lateSettled=1`。
2. **queued 超时安全移除** — B 在排队期间超时被移除且从未下发；A 完成后直接启动 C。
3. **迟到 reject / resolve(false)** — 均释放队列，不产生 unhandledRejection，记录对应 `lateOutcome`。
4. **后端错误分类** — 同步抛错、`false`、Promise reject、非 boolean 返回分别映射错误码，前面失败不阻塞队列。
5. **队列上限** — `maxQueueSize=2` 时第三条等待项被 `ACTIONS_QUEUE_FULL` 拒绝，已有三条最终全部成功。
6. **屏幕边界/方向** — 每次执行重新读取屏幕；竖屏通过后切换到 1280×720 横屏，旧坐标按新尺寸重新校验；越界不调用后端。
7. **accessibility 映射** — 不加载真实模块情况下验证 click/longClick/press/swipe/performGesture/performGestures/StrokeDescription/performGlobalAction 映射；缺失模块/函数/构造器返回对应错误码。
8. **日志/诊断** — 事件齐全、历史有界（maxHistory=3 时保留最后 3 条）、`whenIdle()` 在队列清空后 resolve。

## 8. 风险、限制与未确认事项

- **[UNKNOWN] 设备输入行为未测**：手势 Promise 的实际完成/取消时序、`dispatchGesture` 返回 false 的具体场景、多手势/连续手势并发、无障碍服务未连接时的真实错误文案、`StrokeDescription` 参数边界均未在设备上验证；本阶段所有输入 API 的 `RUNTIME_TESTED` 仍为 `NOT_TESTED`，`PERMISSION_GRANTED` 未重新探测。
- **[UNKNOWN] Android duration 限制与屏幕外坐标**：本模块只做正数/非负有限数和屏幕内校验；Android framework 对 duration/delay 上下限、浮点坐标、旋转竞态的实际处理未实测。
- **[事实-F] 底层不取消则队列长期锁定**：若 `performGestures` 的 Promise 永不 settle，Actions 队列会保持 `blockedByPending=true`；后续动作不会重叠，但也会一直等待或按各自 `timeoutMs` 排队超时。当前没有安全的方式证明“底层已取消”，因此不提供强制解锁；后续如需恢复流程，必须由架构师批准设备验证与恢复策略。
- **[推断-I] 当前实现依赖 `platform/device.js` 读取屏幕**：若 `device.readDeviceInfo()` 失败或部分字段缺失，动作在预检阶段拒绝；不静默使用缓存尺寸。
- **[事实-F] 未接入集成**：`main.node.js` 仍不 require `platform/actions.js`；Phase 2B.3.2 之后是否进入受控设备输入验证由架构师决定。

## 9. 阶段门禁

- **Phase 2B.3.2：本地逻辑实现与单测完成，等待架构师独立审核；设备输入验证 NOT APPROVED。**
- Phase 2B.2 资源管理：**BLOCKED**。
- Phase 2C：**NOT APPROVED**。
- D1 Accessibility Screenshot：**暂停，等待 Bot.js 官方回复**。
- 正式 Screen Provider 未接入 `main.node.js`；模拟器刷新率保持 15 FPS。

## 10. 交付文件

- `platform/actions.js`（新增；未接入 `main.node.js`）
- `tests/actions/unit.node.js`（新增；fake backend / fake screen 本地单测）
- `tests/actions/out/phase2b3_2_unit.result.json`（新增；75/75 PASS 证据）
- `tests/actions/README.md`（新增）
- `reports/phase-2b-3-2-actions-module.md`（本报告）
- `README.md`（仅补充 Phase 2B.3.2 状态与目录说明）