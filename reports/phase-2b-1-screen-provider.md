# Phase 2B.1 — Formal Screen Provider 报告

## 0. 结论摘要

- 已新增正式模块 `platform/screen-provider.js`（工厂 `createScreenProvider(options)`），封装 Node.js 第二代 `media_projection` 自动授权、无障碍弹窗识别、会话生命周期、stop/重新授权、错误处理和只读诊断；**未引入 Rhino，未修改 `main.node.js` 启动架构，未接入 `main.node.js`**。
- 当前 MuMu 环境（Android 12 / SDK 32 / 720×1280 竖屏 / Bot.js 1.0.4 / Node 16.14.0 / 显示刷新率 15 FPS）上，T1–T8 真实设备测试**全部 PASS**；本地注入替身单测 46/46 PASS；每次设备测试结束后 MCP `engines.list count=0`（脚本状态 `finished`）。
- 本轮最重要的超时分离要求已实现并实测：调用方 `timeoutMs` 超时只拒绝调用方等待，**不会**把状态重置为 `IDLE`；底层 Promise 继续被观察，仍 pending 时第二次请求返回 `SCREEN_REQUEST_PENDING`（BUSY）；人工关闭系统弹窗后记录真实 `ScreenCaptureRequestError: code = 0` 并清理恢复。
- T5 真实复现了“调用方超时后底层迟到 resolve”：Provider 短暂接管 capturer，等待一次首帧可用（实测 151 ms）后**实际调用 `capturer.stop()`**，清理回 `IDLE`，再次授权读帧成功；未使用模拟 Promise 代替。
- 本轮未执行：Phase 2B.2、Actions、Vision/OCR、横屏/旋转、VMOS、云手机、30/60 FPS 性能验证。历史 V8 FatalError 根因仍未定位，本轮两次调用未复现，不宣称已修复。
- Git commit：功能与测试提交 `b1fb89322e5811d8e2ce9cd2a34de38b628d1761`；本报告随紧随其后的文档提交入库（最终 HEAD 以 GitHub `main` 最新提交为准）。

## 1. 实际实现的文件清单

### 新增

| 文件 | 说明 |
|---|---|
| `platform/screen-provider.js` | 正式 Screen Provider：`createScreenProvider`、`ScreenProvider`、`ScreenProviderError`、`STATES`、`ERROR_CODES`、`DEFAULT_OPTIONS`；CommonJS，无第三方依赖，无全局 `uncaughtException` handler，无 `process.exit()`，无固定 FPS 等待 |
| `tests/screen_provider/unit.node.js` | 本地 Node.js 注入替身单测（只验证逻辑，不替代真机） |
| `tests/screen_provider/lib/device-kit.js` | 设备测试公共工具：结果/进度落盘、严格“取消”点击、PNG 复读校验、动态设备信息、临时文件清理 |
| `tests/screen_provider/t1_normal.node.js` | T1 正常授权、单帧、stop |
| `tests/screen_provider/t2_deny.node.js` | T2 用户拒绝授权（只点取消）、错误保留、恢复、再次授权 |
| `tests/screen_provider/t3_concurrency.node.js` | T3 并发/重复请求保护 |
| `tests/screen_provider/t4_timeout_pending.node.js` | T4 调用方超时后底层仍 pending（宿主通过 flag + adb `input keyevent 4` 人工关闭系统弹窗） |
| `tests/screen_provider/t5_late_resolve.node.js` | T5 调用方超时后底层迟到 resolve（真实 MediaProjection） |
| `tests/screen_provider/t6_reauthorize.node.js` | T6 stop 后重新授权、新旧会话隔离 |
| `tests/screen_provider/t7_error_paths.node.js` | T7 错误路径与清理 |
| `tests/screen_provider/t8_continuous.node.js` | T8 单次授权连续 15 次 `getFrame` 与耗时/间隔/内存观察 |
| `tests/screen_provider/README.md` | 测试说明、T4 宿主编排步骤、历史失败尝试说明 |
| `tests/screen_provider/.gitignore` | 排除 `out/*.png|jpg|jpeg|webp|bmp|tmp` 与 `out/t4-ready.flag` |
| `tests/screen_provider/out/*.result.json`、`*.progress.log` | 最终设备实测结果与全部日志；保留 T3/T4/T5 的历史 attempt1/attempt2 文件；`unit.result.json`/`unit.progress.log` |
| `reports/phase-2b-1-screen-provider.md` | 本报告 |

### 修改

| 文件 | 说明 |
|---|---|
| `README.md` | 更新当前进度为 Phase 2B.1、区分实验验证与正式 Provider、标明 MuMu 15 FPS 实测环境、未验证范围、目录结构、运行/复现说明；保留 Phase 1/2A/2A.1 历史 |
| `platform/capabilities.js` | **最小说明更新（允许范围内）**：原 `media_projection` 条目仍写“Phase 0 已知导致 V8 崩溃 / NOT_TESTED”，与现状矛盾。`probeCapabilities` 本身仍保持只读、不调用 MediaProjection，因此条目仍为 `NOT_TESTED`（不谎报模块/权限/运行时标志）；仅更新 `detail` 与 `evidence` 指向 Phase 2B.1 实测报告并列出未验证范围 |
| `tests/t_capabilities.node.js` | 更新/加强 `media_projection` 断言：仍要求 `status=NOT_TESTED`、`runtimeTested=null`、`evidence.probeExecuted=false`，且 `detail` 指向 Phase 2B.1 报告；其余 Phase 1 断言未改 |
| `tests/out/t_capabilities.result.json`、`tests/out/t_main.result.json` | 更新 capabilities 后设备回归结果（`t_capabilities` 52/52 PASS，`t_main` 16/16 PASS） |

### 未修改（按禁区确认）

- `main.node.js`、`core/logger.js`、`core/config.js`、`core/utils.js`、`platform/device.js`：未改
- `experiments/node-media-projection/*`：未改
- MCP 配置：未改
- 未引入 Rhino / 旧版 Auto.js API / 第三方 npm 依赖 / MCP 运行时依赖 / root 截图默认实现
- 未提交 PNG、真实截图、隐私文件、Token

## 2. Provider 对外接口

```js
const { createScreenProvider } = require('./platform/screen-provider');
const provider = createScreenProvider(options);
```

### 构造选项（默认值）

| 选项 | 默认 | 说明 |
|---|---:|---|
| `logger` | `null` | 可选 `debug/info/warn/error` 适配器；省略时静默 |
| `modules` | 无 | 仅测试注入：`{ media_projection, accessibility, device }`；生产不传，按名字 `require` |
| `defaultTimeoutMs` | 45000 | `requestPermission` 默认调用方等待超时 |
| `frameTimeoutMs` | 5000 | `getFrame` 默认等待首帧可用超时；也是迟到清理等待首帧的上限 |
| `pollIntervalMs` | 250 | 授权弹窗探测间隔（**不是帧率/帧间隔**） |
| `clickTimeoutMs` | 5000 | 单次 `UiObject.click()` 等待超时 |
| `autoClick` | `true` | 是否允许在严格约束满足时自动点击“立即开始”；`false` 时只观察不点击 |

非法选项（非正数超时、非布尔 `autoClick`）抛 `ScreenProviderError`，错误码 `SCREEN_INVALID_ARGUMENT`。

### 方法

| 方法 | 行为与返回 |
|---|---|
| `await requestPermission({ timeoutMs?, autoClick? })` | 发起一次真实 `media_projection.requestScreenCapture({ orientation: Orientation.AUTO })`；成功返回深冻结 `{ ok:true, state:'ACTIVE', sessionId, callerTimedOut:false, obtainedAt }`。用户拒绝/底层失败 reject `ScreenProviderError`（`code=SCREEN_PERMISSION_DENIED`，`cause` 保留原始错误，`underlyingName/underlyingMessage` 保留例如 `ScreenCaptureRequestError` / `code = 0`）。调用方超时 reject `SCREEN_PERMISSION_TIMEOUT`，`details.underlyingPending=true`；**Provider 状态不重置为 IDLE**。重复/并发请求在 pending 时 reject `SCREEN_REQUEST_PENDING`（`details.busy=true`）；已 ACTIVE 时 reject `SCREEN_ALREADY_AUTHORIZED`；ERROR 时 reject `SCREEN_ERROR_STATE`。 |
| `await getFrame({ timeoutMs? })` | 仅 ACTIVE 可用；从当前有效 capturer 调 `latestImageOrNull()`，为 null 时带超时 `awaitForImageAvailable()` 后再读，并在 await 后复核 state/session/capturer；返回真实 Bot.js Image **借用引用**（见 §5）。未授权/已停止抛 `SCREEN_NOT_AUTHORIZED`；REQUESTING/AUTH_PENDING 抛 `SCREEN_AUTH_PENDING`；ERROR 抛 `SCREEN_ERROR_STATE`；不返回伪造 Image。 |
| `await stop()` | 结束当前 capturer 会话。IDLE 重复调用安全返回 `{ ok:true, alreadyStopped:true, stoppedSessionId:null, state:'IDLE' }`；DENIED 清理转 IDLE 返回 `cleanedState:'DENIED'`；ACTIVE/ERROR 有 capturer 时真实 `await capturer.stop()`，成功清引用转 IDLE，失败保留引用、转 ERROR 并抛 `SCREEN_STOP_FAILED`；REQUESTING/AUTH_PENDING 时无法取消底层请求，抛 `SCREEN_STOP_BLOCKED_PENDING_AUTH` 且状态不变。 |
| `getStatus()` | 返回深冻结快照：`state`、`isAuthorized`、`hasCapturer`、`requestPending`、`sessionId`、`lastError`、`lastStateChangeTime`、`callerTimedOut`；不暴露内部可变状态对象。 |
| `getDiagnostics()` | 返回深冻结只读诊断，字段固定、不保存无界数组：`state`、`lastError`、授权请求/成功/拒绝/超时计数、`duplicateRequestRejectCount`、`lateResolveCount`、`lateRejectCount`、`lateCapturerStopAttemptCount/SuccessCount`、`activeCapturerSessionCount`、`stopAttempt/Success/FailureCount`、`captureRequest/Success/FailureCount`、`dialogObserved/Accepted/RejectedCount`、`dialogClickAttempt/SuccessCount`、`pollErrorCount`、`internalErrorCount`、有界最近摘要 `lastDialog`、`lastClick`、`lastLateResolve`。 |

### 授权弹窗 7 重严格约束

仅当以下条件全部满足且 `autoClick !== false` 才点击允许按钮，且每个 session 最多点击一次：

1. `currentPackage === com.android.systemui`
2. `currentActivity` 匹配 `MediaProjectionPermissionActivity`（忽略大小写）
3. 标题对象 `id === dialog_title`、`android.widget.TextView`、文案匹配中文/英文录制投射标题
4. 允许按钮 `id === button1`、`android.widget.Button`、文本匹配“立即开始/开始录制/开始/Start now”、`clickable === true`、`enabled !== false`、`packageName === com.android.systemui`
5. 允许按钮 bounds 位于当前动态读取的屏幕尺寸内（来自 `device.device.displayMetrics`，不写死 720×1280；读不到则 `screenKnown=false`，拒绝自动点击）
6. 取消按钮存在且 `id === button2`、文本为“取消/Cancel”、与允许按钮同一 `top`
7. 当前 session 尚未点击过允许按钮；`autoClick:false` 时只观察并记录，不点击

`Provider` 本身不会点击“取消/拒绝”。T2 的拒绝由测试侧严格校验后只点 `button2/取消`。任何无法安全确认的系统授权窗口不点击。

## 3. 状态机与转换条件

状态：`IDLE`、`REQUESTING`、`AUTH_PENDING`、`ACTIVE`、`DENIED`、`ERROR`。

| 转换 | 触发条件 |
|---|---|
| `IDLE → REQUESTING` | `requestPermission()` 通过参数/重入/模块检查后，创建 session 并调用真实 `requestScreenCapture` 前 |
| `REQUESTING → AUTH_PENDING` | 底层 API 返回 Promise，挂载双回调观察器与弹窗轮询后 |
| `REQUESTING → DENIED` | `requestScreenCapture` 同步抛错（包装为 `SCREEN_PERMISSION_DENIED`） |
| `REQUESTING → ERROR` | 底层 API 未返回 Promise（内部契约错误） |
| `AUTH_PENDING → ACTIVE` | 底层 Promise resolve 且 capturer 有效，正常授权成功（`callerOutcome === 'active'`） |
| `AUTH_PENDING → ACTIVE → IDLE/ERROR` | 迟到 resolve（`callerOutcome === 'timed_out'`）：短暂接管 capturer → 等待首帧可用（上限 `frameTimeoutMs`）→ 真实 `capturer.stop()`；成功回 IDLE，失败进 ERROR 并保留引用等待显式 `stop()` 重试 |
| `AUTH_PENDING → DENIED` | 底层 Promise reject（用户取消/系统失败/迟到 reject）；保留真实错误类型与消息，清空 session |
| `ACTIVE → IDLE` | `stop()` 真实 `capturer.stop()` 成功，或从 DENIED 清理 |
| `ACTIVE → ERROR` | `capturer.stop()` 失败（保留引用）、ACTIVE 不变量破坏、`latestImageOrNull()` 抛错等不可恢复会话错误 |
| `DENIED → IDLE` | `stop()` 完成清理，或下一次 `requestPermission` 前显式 `recover_after_denied` |
| `ERROR → IDLE` | 只有完成实际清理（`stop()` 成功/无 capturer 的 ERROR 清理）后才允许 |

- 并发保护在任何 `await` 之前同步锁定：同一 tick 第二次 `requestPermission` 立即收到 `SCREEN_REQUEST_PENDING`，不产生第二个底层请求/授权弹窗。
- `getFrame` 在 `awaitForImageAvailable()` 后重新校验 `state === ACTIVE && session === 原 session && capturer === 原 capturer`，期间若已 `stop()` 或会话切换则抛 `SCREEN_SESSION_CHANGED`，不会读取旧 capturer。

## 4. 超时与底层 Promise 的处理

### 4.1 调用方超时 ≠ 底层请求取消

- `requestPermission({ timeoutMs })` 用 `Promise.race([callerPromise, timeoutPromise])` 只控制调用方等待；超时回调只做：标记 `session.callerOutcome='timed_out'`、`callerTimedOut=true`、`permissionTimeoutCount++`、记录 `lastError=SCREEN_PERMISSION_TIMEOUT`（details 含 `underlyingPending:true`、`callerTimedOut:true`、`timeoutMs/timeoutAt/sessionId/state`）、reject 调用方；**不停止弹窗轮询、不清空 session/capturer、不改变 `AUTH_PENDING` 状态**。
- 底层 Promise 一创建就挂载 `then(onFulfilled, onRejected)` 转为永不 reject 的 `underlyingOutcome`，再由后台 `_observeUnderlying(session)` 持续观察；因此调用方超时后底层最终 reject 不会产生 unhandled rejection。
- 底层仍 pending 时：状态 `AUTH_PENDING`、`requestPending=true`；再次 `requestPermission` 返回 `SCREEN_REQUEST_PENDING`（`details.busy=true`），不更新 `lastError`（保留超时错误于 status 供诊断），不产生新弹窗/新请求；`stop()` 返回 `SCREEN_STOP_BLOCKED_PENDING_AUTH`，不假设存在底层取消 API。
- 不使用 `engines.stopAll()`、不强制杀引擎、不使用 `process.exit()` 解决超时；不注册全局 `uncaughtException` handler。

### 4.2 迟到 reject

- 底层在调用方超时后才 reject（例如 T4 人工关闭系统弹窗）：`lateRejectCount++`、`permissionDeniedCount++`，记录真实 `ScreenProviderError(SCREEN_PERMISSION_DENIED, cause=底层错误)`，状态 `AUTH_PENDING → DENIED`，清理 session/sessionId；由于调用方已超时，不再 reject 调用方（但错误保存在 `status.lastError` / `diagnostics.lastError`）。之后 `stop()` 完成 `DENIED → IDLE`，可再次申请授权。

### 4.3 迟到 resolve（本轮真实设备排查与修正）

- 设计：调用方超时后若底层最终 resolve 且无新接管者：`lateResolveCount++`，把迟到 capturer 纳入 Provider 短暂所有权（`AUTH_PENDING → ACTIVE`，reason `late_resolve_take_ownership`），然后**实际调用 `await Promise.resolve(capturer.stop())`**；成功清空引用/session、`lateCapturerStopSuccessCount++`、记录 `lastLateResolve`、恢复 `IDLE`；失败保留引用、进 `ERROR`，需显式 `stop()` 实际清理成功后才可 `ERROR → IDLE`。迟到 resolve 不会调用原调用方的 resolve/reject。
- **真实设备诊断发现（重要）**：若在迟到 resolve 的同一微任务立刻 `stop()`，Provider 状态能回 `IDLE` 且 `process._getActiveHandles()`/`_getActiveRequests()` 为空，但 Bot.js Node 引擎进程不退出（MCP `engines.list` 仍显示 `running`，持续 >45 s）。用裸 `media_projection.requestScreenCapture()` 的临时诊断脚本复现同样现象；而在 resolve 后等待约 2 s 再 stop，或等待 `awaitForImageAvailable()`（实测约 81 ms）后立即 stop，脚本均 `status=finished`，引擎正常退出。
- **修正**：迟到清理在接管 capturer 后、调用 `stop()` 前，若 capturer 提供 `awaitForImageAvailable()`，先等待一次首帧可用（带 `frameTimeoutMs` 上限；不是固定 FPS 等待），记录 `firstFrameWait: { attempted, timedOut, error, elapsedMs }`，再调用真实 `stop()`。最终 T5 实测 `firstFrameWait.elapsedMs=151`、`timedOut=false`、`stopAttempted=true`、`stopSucceeded=true`，脚本 `status=finished`、`engines.list count=0`。
- 该等待是真实 capturer 就绪等待，不是按 15/30/60 FPS 的固定 sleep；但它是当前 Bot.js 1.0.4 运行时行为的工作区，已列入已知风险/需架构师确认项。

## 5. Image 所有权与有效期

- `getFrame()` 返回的是 `ScreenCapturer` 管理的**真实 Bot.js Image 借用引用**，Provider 不复制、不包装、不冻结该 Image；**Provider 不拥有返回给调用方的图像所有权**，真实所有权在 ScreenCapturer / 原生层。
- 有效期：仅保证在“同一帧未被下一帧替换且当前会话未 `stop()`”期间可读；下一帧到来后旧 Image 可能被 recycle/失效；`stop()` 之后旧 Image 可能失效。**T3 真实设备观察项**：`stop()` 后读取同一 Image 的 `width/height` 得到 `0 × 0`（`imageAfterStopProbe: {"read":true,"width":0,"height":0}`），与契约一致。
- 调用方限制：**禁止跨异步任务/跨帧长期持有 Image 引用**，不要把它放进长期数组或交给后续 Vision 延迟使用；如需保留画面，应在下一帧/停止前立即用已验证的 `image.writeImageSync()` 落盘（或自行同步消费完）。
- 本轮未验证可靠的 Image 内存复制 API，因此**不提供独立内存副本**，不伪造安全保证；`img = null`、局部变量离开作用域或 GC 不等同于原生图像资源已释放。
- `getFrame()` 为 Phase 2B.1 最小单帧接口；帧队列、多消费者订阅、过期帧策略留给 Phase 2B.2。

## 6. 测试结果总表

环境：MuMu Android 12 / SDK 32，720×1280 竖屏，Bot.js 1.0.4，Node v16.14.0 / V8 9.4，显示模式 15.000001 FPS（`dumpsys display` `mActiveSfDisplayMode`），无障碍已启用；本地单测 Node v22.23.2。

| 编号 | 测试 | 结果 | 关键证据位置 |
|---|---|---|---|
| — | Provider 注入替身逻辑单测 | **PASS 46/46** | `tests/screen_provider/out/unit.result.json`（仅逻辑验证，不替代真机） |
| T1 | 正常授权 → ACTIVE → getFrame → 尺寸/PNG 复读 → stop → IDLE | **PASS** | `t1_normal.result.json/.progress.log` |
| T2 | 真实授权窗口只点“取消” → reject → 错误保留 → DENIED → stop → 重新授权可读帧 | **PASS** | `t2_deny.result.json/.progress.log` |
| T3 | 同 tick 并发两次 requestPermission + ACTIVE 重复请求 | **PASS**（attempt1 为测试脚本缺陷，已归档并修正） | `t3_concurrency.result.json/.progress.log`、`t3_concurrency.attempt1.*` |
| T4 | 调用方超时后底层仍 pending，宿主人工关弹窗后 late reject 并恢复 | **PASS**（attempt1 为宿主时序错误，已归档并修正） | `t4_timeout_pending.result.json/.progress.log`、`t4_timeout_pending.attempt1.*` |
| T5 | 调用方超时后底层迟到 resolve，真实 stop 清理并可重新授权 | **PASS**（attempt1/2 保留历史问题证据；最终代码修复后 PASS） | `t5_late_resolve.result.json/.progress.log`、`t5_late_resolve.attempt1.*`、`attempt2.*` |
| T6 | stop 后重新授权、新 capturer 读图、旧会话不继续使用 | **PASS** | `t6_reauthorize.result.json/.progress.log` |
| T7 | 未授权/停止后 getFrame、重复 stop、错误码与状态一致 | **PASS** | `t7_error_paths.result.json/.progress.log` |
| T8 | 单次授权连续 15 次 getFrame、真实耗时/间隔/内存观察、stop | **PASS** | `t8_continuous.result.json/.progress.log` |
| 回归 | Phase 1 `t_capabilities` / `t_main`（capabilities 说明最小更新后） | **PASS 52/52、16/16** | `tests/out/t_capabilities.result.json`、`tests/out/t_main.result.json` |
| 未测 | 横屏/旋转、VMOS、云手机、30/60 FPS 性能、>60 帧长稳 | **NOT TESTED** | 见 §8、§10 |

最终 T1–T8 每次设备运行摘要（设备日志时间，UTC）：

| 测试 | startedAt | finishedAt | durationMs | MCP 状态 | 引擎退出 |
|---|---|---|---|---:|---|---|
| T1 | 2026-12-27T12:10:59.670Z | 2026-12-27T12:11:02.186Z | 2516 | finished | `engines.list count=0` |
| T2 | 2026-12-27T12:11:03.371Z | 2026-12-27T12:11:06.541Z | 3170 | finished | count=0 |
| T3 | 2026-12-27T12:11:07.533Z | 2026-12-27T12:11:10.214Z | 2681 | finished | count=0 |
| T6 | 2026-12-27T12:11:11.318Z | 2026-12-27T12:11:14.531Z | 3213 | finished | count=0 |
| T7 | 2026-12-27T12:11:15.536Z | 2026-12-27T12:11:17.738Z | 2202 | finished | count=0 |
| T8 | 2026-12-27T12:11:18.709Z | 2026-12-27T12:11:22.805Z | 4096 | finished | count=0 |
| T5 | 2026-12-27T12:11:23.748Z | 2026-12-27T12:11:27.198Z | 3450 | finished | count=0 |
| T4 | 2026-12-27T12:11:38.220Z | 2026-12-27T12:11:43.864Z | 5644 | finished（宿主等待后最终 finished） | count=0 |

（时间为设备脚本落盘的 UTC 时间，即北京时间 20:10–20:11；T4 由宿主编排在脚本运行中注入 `keyevent 4`，脚本自身 `durationMs=5644`。）

## 7. 每项测试的真实设备证据

### T1 正常授权（PASS）

- 请求：`requestPermission({timeoutMs:15000})` 1096 ms 返回 `{ok:true,state:'ACTIVE',sessionId:'screen-session-1',callerTimedOut:false}`。
- 弹窗真实身份（`lastDialog`）：`com.android.systemui` / `com.android.systemui.media.MediaProjectionPermissionActivity` / 标题 id `dialog_title` 文本“要开始使用Bot.js录制或投射内容吗？” / 允许按钮 `button1` 文本“立即开始”，bounds `[486,783][646,879]`，全部 7 重约束 true；`dialogObservedCount=1`、`dialogClickAttemptCount=1`、`dialogClickSuccessCount=1`。
- `getFrame({timeoutMs:5000})` 172 ms 返回 Image：`720×1280`，写临时 PNG `3682` 字节，SHA-256 `8bcdfdd04b44f0b305054026856ec884353e9113a4c02689c191d27c9c8b8899`（sha8 `8bcdfdd0`），`image.readImageSync` 复读 `720×1280` `rereadOk=true`；临时 PNG 已删除。
- `stop()` 返回 `{ok:true,alreadyStopped:false,stoppedSessionId:'screen-session-1',state:'IDLE'}`；最终 `IDLE`、`isAuthorized=false`、`hasCapturer=false`、`requestPending=false`、`sessionId=null`、`activeCapturerSessionCount=0`。
- 最终诊断：`permissionRequestCount=1, permissionSuccessCount=1, stopSuccessCount=1, captureSuccessCount=1, errors=0`。

### T2 拒绝授权（PASS）

- Provider 以 `autoClick:false` 启动，测试侧 `denyByClickingCancel` 严格核对 `com.android.systemui` / `MediaProjectionPermissionActivity` / 标题 `dialog_title` / 允许按钮 `button1`（“立即开始”，bounds `[486,783][646,879]`）/ 取消按钮 `button2`（“取消”，bounds `[358,783][486,879]`，与允许按钮同 top）后，**只点击 `button2/取消`**。
- Provider 自动点击计数 `dialogClickAttemptCount=0`（未误点允许）。底层 Promise reject：`ScreenProviderError{code:'SCREEN_PERMISSION_DENIED', cause: ScreenCaptureRequestError('code = 0'), underlyingName:'ScreenCaptureRequestError', underlyingMessage:'code = 0'}`；caller 收到该 reject 结果。
- `afterDeny` 状态：`state=DENIED, isAuthorized=false, hasCapturer=false, requestPending=false, lastError.code=SCREEN_PERMISSION_DENIED, permissionDeniedCount=1, dialogClickAttemptCount=0, activeCapturerSessionCount=0`。测试侧拒绝驱动检测并点击取消很快，Provider 的 250 ms 轮询尚未观测到窗口（`afterDeny.dialogObservedCount=0`）；`dialogClickAttemptCount=0` 表明 Provider 没有发生任何点击。后续重新授权的 `dialogObservedCount=1, dialogClickAttemptCount=1` 属于第二次正常授权会话。
- `stop()` from DENIED 返回 `{ok:true,alreadyStopped:true,cleanedState:'DENIED',state:'IDLE'}`；再次授权 `autoClick:true` 1210 ms 成功，`sessionId:'screen-session-2'`，帧 `720×1280`、`264127` 字节、sha8 `0e3e3b67`、rereadOk=true；随后 stop 成功。最终 `IDLE`，`errors=0`。

### T3 并发/重复请求保护（PASS）

- 同一 tick 两次 `requestPermission`：第一次 `session-1` 成功 ACTIVE；第二次被立即拒绝 `SCREEN_REQUEST_PENDING`，`details={state:'AUTH_PENDING',sessionId:'screen-session-1',requestPending:true,busy:true}`。
- `afterFirstResolved`：`permissionRequestCount=1`（只有一次真实底层请求/一个授权弹窗）、`activeCapturerSessionCount=1`、`duplicateRequestRejectCount=1`、`dialogObservedCount=1`、`dialogClickAttemptCount=1`。
- ACTIVE 时再次请求被拒绝 `SCREEN_ALREADY_AUTHORIZED`；`permissionRequestCount` 仍为 1，`duplicateRequestRejectCount=2`，未产生新请求。
- `getFrame` 返回 `720×1280`（`widthType/heightType='number'`）；stop 成功；`activeCapturerSessionCount=0`。
- **Image 生命周期观察项**：`stop()` 后读取同一 Image 得 `imageAfterStopProbe: {"read":true,"width":0,"height":0}`。
- **历史 attempt1（已归档）**：首版测试在 stop 后才读取 `img.width/height` 做断言，得到 0×0 导致 `frameValidDims=false`；这是测试脚本时机缺陷，不是 Provider 状态机失败。修正后把尺寸记录移到 stop 前，并把 stop 后的 0×0 保留为文档观察项。

### T4 调用方超时后底层仍 pending（PASS）

- Provider 选项 `autoClick:false, pollIntervalMs:250`，`requestPermission({timeoutMs:2500, autoClick:false})`。
- 超时前真实弹窗被观测：`dialogBeforeTimeout.observedBeforeTimeout=true`，`elapsedMs=1003`，UI `com.android.systemui / MediaProjectionPermissionActivity`；Provider 未点击（`dialogClickAttemptCount=0`）。
- 调用方超时返回 `SCREEN_PERMISSION_TIMEOUT`，`elapsedMs=2727`，`details={timeoutMs:2500, state:'AUTH_PENDING', underlyingPending:true, callerTimedOut:true, sessionId:'screen-session-1'}`。
- 超时后立即状态：`AUTH_PENDING, isAuthorized=false, hasCapturer=false, requestPending=true, callerTimedOut=true, sessionId=screen-session-1`；诊断 `permissionTimeoutCount=1, permissionRequestCount=1, activeCapturerSessionCount=0`；UI 仍显示系统授权 Activity（`dialogStillVisibleAfterTimeout=true`）。
- 超时后第二次 `requestPermission({timeoutMs:1000, autoClick:false})`：被拒绝 `SCREEN_REQUEST_PENDING`（`busy=true`）；`permissionRequestCount` 仍为 1，状态仍 `AUTH_PENDING`、`requestPending=true`（未产生第二个授权请求/弹窗）。
- 脚本写 `out/t4-ready.flag` 后等待；宿主机轮询看到 flag 后执行 `adb -s 127.0.0.1:16384 shell input keyevent 4` 人工关闭系统弹窗（记录 `hostOrchestration: flagSeenAtHostMs=1798373490683`，同一时刻发送 keyevent4，对应设备时间戳约 `1798373501`；宿主/设备时钟差约 8–11 s，故必须按 flag 轮询而不能固定等待）。脚本 `manualCloseWaitMs=356` 检测到状态 `DENIED`。
- 人工关闭后：`lateRejectCount=1, permissionDeniedCount=1, permissionSuccessCount=0`，`lastError.code=SCREEN_PERMISSION_DENIED`、`underlyingName=ScreenCaptureRequestError`、`underlyingMessage='code = 0'`；`requestPending=false, hasCapturer=false`，无伪造取消成功。
- `stop()` from DENIED 返回 `{ok:true,alreadyStopped:true,cleanedState:'DENIED',state:'IDLE'}`；再次授权 `{timeoutMs:15000,autoClick:true}` 1159 ms 成功（`session-2`）；`getFrame` 帧 `720×1280`、`263865` 字节、sha8 `96fb4398`、rereadOk=true；`stop()` 成功，最终 `IDLE`。
- 最终诊断：`permissionRequestCount=2, permissionSuccessCount=1, permissionDeniedCount=1, permissionTimeoutCount=1, duplicateRequestRejectCount=1, lateRejectCount=1, stopSuccessCount=2, captureRequestCount=1, captureSuccessCount=1, captureFailureCount=0, activeCapturerSessionCount=0`。MCP `engines.list` 在脚本结束后 `count=0`（宿主 keyevent 后约 2.1 s 轮询确认退出）。
- **历史 attempt1（已归档）**：宿主首次按固定等待提前发送 keyevent4，导致底层在调用方超时前就 reject（首次调用收到 `SCREEN_PERMISSION_DENIED` 而非超时），随后第二次请求变成真实新授权请求并超时。重新编排为“轮询 flag 出现后再发 keyevent4”后通过。

### T5 迟到 resolve（PASS，真实 MediaProjection，无模拟 Promise）

- Provider 默认 `pollIntervalMs=250, autoClick:true`；`requestPermission({timeoutMs:120, autoClick:true})`。
- 调用方在 120 ms 超时先返回：`firstCall.rejected=true, code=SCREEN_PERMISSION_TIMEOUT, elapsedMs=307`（包含调用初始化开销）；超时后状态 `AUTH_PENDING, requestPending=true, callerTimedOut=true, hasCapturer=false`。
- 时间线（相对请求起点）：`732 ms` 观测到允许按钮点击（`dialogClickAttemptCount=1, result=true`）→ `1092 ms` 观测到迟到 resolve（`lateResolveCount=1`，Provider 已实际 stop 并恢复 IDLE）→ `1269 ms` 稳定 `IDLE`。
- Provider 日志：`caller_timeout`（state=AUTH_PENDING, requestPending=true）→ `late_resolve_take_ownership`（AUTH_PENDING→ACTIVE）→ `late_resolve_first_frame_wait`（`elapsedMs=151, timedOut=false`）→ `late_resolve_detected_stopping_capturer`（`ScreenCapturer`）→ `late_resolve_capturer_stopped`（ACTIVE→IDLE）。
- `afterLateHandling` 状态：`IDLE, isAuthorized=false, hasCapturer=false, requestPending=false, sessionId=null, activeCapturerSessionCount=0`；诊断 `permissionRequestCount=1, permissionSuccessCount=0, permissionTimeoutCount=1, lateResolveCount=1, lateCapturerStopAttemptCount=1, lateCapturerStopSuccessCount=1, lastLateResolve={capturerCtor:'ScreenCapturer', firstFrameWait:{attempted:true,timedOut:false,elapsedMs:151}, stopAttempted:true, stopSucceeded:true, error:null}`。
- 清理后调用 `getFrame` 被拒绝 `SCREEN_NOT_AUTHORIZED`；系统授权 Activity 已离开（`uiAfterLate.pkg=org.botjs.app, act=MainActivity`，无残留弹窗）。
- 之后再次授权（`timeoutMs:15000, autoClick:true`）1077 ms 成功（`session-2`），帧 `720×1280`、`3682` 字节、sha8 `8bcdfdd0`、rereadOk=true；`stop()` 成功，最终 `IDLE`。
- 最终诊断：`permissionRequestCount=2, permissionSuccessCount=1, permissionTimeoutCount=1, lateResolveCount=1, lateCapturerStopAttemptCount=1, lateCapturerStopSuccessCount=1, stopSuccessCount=1, captureRequestCount=2, captureSuccessCount=1, captureFailureCount=1, activeCapturerSessionCount=0`。MCP `status=finished`，`engines.list count=0`。
- **历史 attempt1/attempt2（已归档）**：attempt1 首次暴露“立即 stop 导致引擎不退出”，尽管 Provider 状态已 IDLE；attempt2 通过但 `noLeftoverDialog` 因瞬时读取到旧 `currentActivity` 字符串为 false（随后改为轮询等待 Activity 过渡完成）。详见 §9。

### T6 stop 后重新授权（PASS）

- 会话 1：`session-1` ACTIVE → `getFrame` `720×1280`、`3682` 字节、sha8 `8bcdfdd0`、rereadOk=true → `stop()` 成功 `stoppedSessionId=session-1` → `IDLE, hasCapturer=false, sessionId=null`。
- 停止后旧会话 `getFrame` 被拒绝 `SCREEN_NOT_AUTHORIZED`（验证不会继续读取旧 capturer）。
- 会话 2：再次授权（第二次请求耗时 996 ms）得到新 `session-2` → `getFrame` `720×1280`、`3682` 字节、sha8 `8bcdfdd0`、rereadOk=true → `stop()` 成功 `stoppedSessionId=session-2` → `IDLE`。
- 诊断：`permissionRequestCount=2, permissionSuccessCount=2, stopSuccessCount=2, captureRequestCount=3, captureSuccessCount=2, captureFailureCount=1, activeCapturerSessionCount=0`；`session1Id != session2Id`。

### T7 错误路径（PASS）

- 未授权（IDLE）调用 `getFrame`：拒绝 `SCREEN_NOT_AUTHORIZED`；状态保持 `IDLE`。
- IDLE 时重复 `stop()`：返回 `{ok:true, alreadyStopped:true, stoppedSessionId:null, state:'IDLE'}`，不崩溃。
- 授权成功（`session-1`）→ `getFrame` `720×1280` 临时 PNG 复读 pass → `stop()` 成功 → `IDLE`。
- 停止后再调用 `getFrame`：拒绝 `SCREEN_NOT_AUTHORIZED`，状态保持 `IDLE`；再次 `stop()` 仍安全 `alreadyStopped:true`。
- 诊断：`captureRequestCount=3, captureSuccessCount=1, captureFailureCount=2, stopAttemptCount=5, stopSuccessCount=5, stopFailureCount=0, activeCapturerSessionCount=0, permissionRequestCount=1, permissionSuccessCount=1`；`errors=0`。

### T8 连续读取 15 张图像（PASS，不代表 15 FPS）

- 单次授权（`permissionRequestCount=1, permissionSuccessCount=1, dialogClickAttemptCount=1`），连续 15 次 `getFrame`，全部成功（`captureRequestCount=15, captureSuccessCount=15, captureFailureCount=0`），每次 720×1280、262490 字节、sha8 全为 `94f2c3bd`（`uniqueSha8Count=1`，屏幕静止，因此画面内容相同；不要求人为制造变化），每次写临时 PNG 并 `readImageSync` 复读 `720×1280` `rereadOk=true`，临时 PNG 删除。
- 每次读取后丢弃借用引用，不保存 Image 数组，不长期持有上一帧；最后 `stop()` 成功，`IDLE`，`activeCapturerSessionCount=0`。
- 耗时/间隔统计见 §8。

## 8. 15 FPS 环境信息与实际截图时间间隔/耗时

### 8.1 显示环境证据

- `dumpsys display`：`Physical size: 720x1280`、`Physical density: 320`；`mActiveSfDisplayMode=DisplayMode{id=0,width=720,height=1280,xDpi=320.0,yDpi=320.0,refreshRate=15.000001,...}`；supportedModes 均 `refreshRate=15.000001`。
- `dumpsys SurfaceFlinger`（此前核对）：`activeMode width=720 height=1280 refreshRate=15.00fps`。
- 设备：MuMu / Android 12 / SDK 32 / 720×1280 portrait / density 2 / 320 dpi；Bot.js 1.0.4，Node v16.14.0，V8 9.4。T1 读取 `deviceInfo.device.model=SM-A5260`。
- 本轮未修改模拟器 FPS 设置。

### 8.2 T1/T8/T6 单帧耗时与 T8 统计

- T1 `getFrame` 耗时 172 ms（首次读取，包含首帧等待）；T3 首次 `getFrame` 计入整个测试时长；T8 统计如下（15 次读取，单次授权）：

| 指标 | 值 |
|---|---|
| 读取次数 | 15（成功 15，失败 0） |
| `getFrameMs` min / avg / p95 / max | 0 / 14.33 / 213 / 213 ms（首次 213 ms，后续多数 0 ms 直接取到 `latestImageOrNull` 当前帧） |
| 相邻 `getFrame` 调用开始间隔（14 个样本）min / avg / p95 / max | 114 / 154.14 / 428 / 428 ms |
| 上一调用结束到下一调用开始 gap（14 个样本）min / avg / p95 / max | 113 / 138.79 / 215 / 215 ms |
| 15 次读取循环总时长 | 2276 ms |
| 每帧临时 PNG 大小 | 262490 字节 × 15（sha8 `94f2c3bd` × 15） |
| `uniqueSha8Count` | 1（静止画面，SHA 相同是允许的，不要求制造变化） |

**明确说明**：15 次 `getFrame` 读取**不等于 15 FPS**，上述间隔也不是显示输出帧率或 `latestImageOrNull()` 新帧产出率；本次间隔主要包含测试侧每帧 `writeImageSync` PNG + SHA-256 + `readImageSync` 复读校验 + 临时文件清理的耗时。未在 Provider 内部建立帧队列或固定 15/30/60 FPS 等待。

### 8.3 帧率无关性

- 正式代码中**没有** 66.7 / 33.3 / 16.7 ms 等固定帧率等待，也没有按帧率设置的无界图像队列。
- `pollIntervalMs` 仅用于授权弹窗探测；`frameTimeoutMs` 是首帧可用等待超时；`late resolve` 首帧等待使用 `awaitForImageAvailable()` 事件 + `frameTimeoutMs` 上限，不是固定帧率 sleep。
- 断言“当前每次 `getFrame` 都得到新显示帧”或“模拟器设置 15 FPS = 实际截图输出 15 FPS”均不成立；T8 的 SHA 相同与读取间隔已证明这一点。
- 30/60 FPS 性能未实测；Provider 逻辑不依赖帧率，但真实帧流队列、时间戳、过期帧丢弃、帧率统计留到 Phase 2B.2。
- 尚未实测项：30 FPS / 60 FPS 环境下授权/读帧/延迟/内存、横屏/旋转、VMOS、云手机、后台/锁屏授权、>60 帧长时间运行与 Android 原生内存/句柄泄漏。

## 9. 内存与运行时对象观察

### T8 `process.memoryUsage()` 观察（单次脚本进程内，未强制 GC）

| 采样 | rss | heapTotal | heapUsed | external | arrayBuffers |
|---|---:|---:|---:|---:|---:|
| 读取前 `memoryBefore` | 884,101,120 B（≈843.1 MiB） | 17,924,096 B（≈17.1 MiB） | 12,837,624 B（≈12.2 MiB） | 2,541,916 B（≈2.4 MiB） | 83,589 B（≈0.08 MiB） |
| 15 次读取后循环结束 `memoryAfterLoop` | 955,932,672 B（≈911.7 MiB） | 19,759,104 B（≈18.8 MiB） | 9,824,360 B（≈9.4 MiB） | 6,092,850 B（≈5.8 MiB） | 4,093,522 B（≈3.9 MiB） |
| stop 后 `memoryFinal` | 944,857,088 B（≈901.1 MiB） | 19,759,104 B（≈18.8 MiB） | 10,225,408 B（≈9.75 MiB） | 6,149,682 B（≈5.9 MiB） | 4,150,354 B（≈3.96 MiB） |

- 现象：RSS 增加约 61 MB，external/arrayBuffers 增加约 3.6 MB（对应 15 次 PNG 写入与 `readImageSync` 复读产生的缓冲）；heapUsed 反而下降约 2.5 MB（无强制 GC，不能据此判断泄漏或已释放）。只覆盖 15 次读取的短时观察，不是长稳/原生内存泄漏验收。
- 所有测试脚本结束后 `engines.list count=0`（引擎退出，进程级内存由系统/引擎回收），但不把“引擎退出”等同于“所有原生资源已证明释放”。

### Bot.js 运行时对象日志

- 本轮最终测试结束时 `logcat` 末尾可见：`12-27 20:11:43.926 ... E PlutoV8 : 246 Object(s) still exist in runtime`（在最后一次 T4 引擎退出附近），最后 600 行 logcat 中未见 `FatalError` / `Fatal signal`。
- 历史 Phase 2A.1 观察：5 帧后 `93`、60 帧后 `576`、测试 C 人工关弹窗后 `167`。本轮**不能**据此认定是内存泄漏，也未定位 V8 FatalError 根因；仅记录为运行时对象观察项，长稳/对象生命周期留待 Phase 2B.2 及后续专项。

## 10. 失败尝试与诊断记录（如实保留）

### 10.1 T3 attempt1（测试脚本时机缺陷）

- 结果文件 `t3_concurrency.attempt1.result.json`：`pass=false`，仅 `frameValidDims=false`；原因为测试在 `stop()` 之后才读取 `img.width/height`，得到 `0×0`，并非 Provider 授权/并发失败。
- 修正：在 stop 前记录帧尺寸并判定；另新增 `imageAfterStopProbe`，把 stop 后读取到 `0×0` 作为 Image 借用契约的真实设备观察。最终 T3 PASS。

### 10.2 T4 attempt1（宿主机固定等待时序错误）

- 结果文件 `t4_timeout_pending.attempt1.result.json`：`pass=false`；宿主在脚本书写 flag 之前就提前执行 `keyevent 4`，导致底层 Promise 在调用方 2500 ms 超时前 reject（首次调用实际收到 `SCREEN_PERMISSION_DENIED` 而非 `SCREEN_PERMISSION_TIMEOUT`，且 `dialogBeforeTimeout` 等前置条件失败），随后第二次请求触发真实的新授权请求并超时（`SCREEN_PERMISSION_TIMEOUT`，`AUTH_PENDING`），测试清理阶段调用 `stop()` 时按设计收到 `SCREEN_STOP_BLOCKED_PENDING_AUTH` 并以 FAIL 结束。
- 诊断：宿主机与 MuMu 设备时钟存在约 8–11 s 偏差；不能用宿主机固定时长推算设备侧阶段。
- 修正：宿主编排改为轮询设备上的 `out/t4-ready.flag`，看到 flag 后才执行 `adb ... input keyevent 4`；最终 T4 PASS，脚本和引擎均正常结束。

### 10.3 T5 attempt1/attempt2 与引擎不退出根因（真实设备诊断）

- `t5_late_resolve.attempt1.result.json`：Provider 状态与断言均 PASS，但 `engines.list` 在脚本结束 45 s 后仍显示 `running`；`process._getActiveHandles()`/`_getActiveRequests()` 为空。
- `t5_late_resolve.attempt2.result.json`：加入 active handles 记录后仍 `running`，`active_handles_at_finish=[]`；同时 `noLeftoverDialog` 因在弹窗刚关闭瞬间直接读到 `pkg=org.botjs.app` 但 `currentActivity` 仍为旧的 `MediaProjectionPermissionActivity` 字符串而误判失败（Activity 过渡尚未完成）。
- 隔离诊断（设备本地临时脚本，非正式测试、未替代 T5）：
  - 裸 `media_projection.requestScreenCapture` 在调用方“已超时/继续等待”后 resolve，立刻 `stop()`：脚本写文件结束但 MCP 仍 `running`，`handles=[]`；延迟约 2000 ms 再 `stop()`：`status=finished`。
  - 裸 API 在 resolve 后用 `awaitForImageAvailable()` 等待首帧可用（实测约 81 ms）再 `stop()`：`status=finished`。
  - 结论：当前 Bot.js 1.0.4 下，MediaProjection 刚 resolve 就对 capturer 调 `stop()` 可能让 Node 引擎进程不退出（不是 Provider JS 残留定时器；裸 API 同样复现）。等待真实首帧可用后再 stop 可规避。
- 修正：Provider 迟到清理在 `late_resolve_take_ownership` 后，若 capturer 有 `awaitForImageAvailable()`，先等待一次首帧可用（`awaitWithTimeout(..., frameTimeoutMs)`，记录 `firstFrameWait`），再执行真实 `stop()`；T5 测试侧同时改为轮询等待系统授权 Activity 离开后再判定 `noLeftoverDialog`。
- 最终 `t5_late_resolve.result.json`：`pass=true`，`firstFrameWait.elapsedMs=151, timedOut=false`，`lateCapturerStopAttemptCount=1, lateCapturerStopSuccessCount=1`，`MCP status=finished`，`engines.list count=0`。
- 保留风险：该等待是 Bot.js 运行时行为规避，不是架构级修复；若 `awaitForImageAvailable()` 超时/报错，Provider 仍会在 `frameTimeoutMs` 后尝试 stop，若 stop 失败会进入 ERROR 并保留引用等待显式 stop。

## 11. 已知问题、风险与需要架构师决策项

1. **迟到 resolve 首帧等待工作区**：当前为避免 Bot.js 1.0.4“刚 resolve 立刻 stop 导致引擎不退出”而设计，T5 实测多等约 151 ms；是否接受该语义、未来是否做成可配置/上报给 Bot.js，需架构师确认。
2. **Image 借用契约**：本轮明确返回 ScreenCapturer 的借用引用，不提供复制；T3 观察 stop 后 Image 宽高变 0，下一帧 recycle 风险已在代码注释与 README/报告写明。未来 Vision 若需跨帧持有，应改用“立即落盘/同步消费”或另行验证可靠复制 API（Phase 2B.2/后续）。
3. **调用方超时后底层仍 pending**：AUTH_PENDING 期间引擎保持运行是预期（Provider 继续观察，等待用户处理系统弹窗）；无底层取消 API，不假设可强制取消；不能把调用方超时当作 Provider 生命周期结束。
4. **capabilities 探测语义**：`probeCapabilities` 为保持只读无副作用仍返回 `media_projection=NOT_TESTED`（本探测不调用），仅在 detail/evidence 指向 Phase 2B.1 实测报告；架构师如希望 capability 汇总改显式显示“正式 Provider 已验证”，需另行定义非探测型能力元数据，避免把静态声明伪装成运行时探测。
5. **历史 V8 FatalError 根因未定位**：本轮未复现，不宣称已修复；多轮 `requestScreenCapture` / 连续帧长时间稳定性仍需谨慎。
6. **横屏/旋转、VMOS、云手机、30/60 FPS、后台/锁屏**：均未实测（NOT TESTED）；不得把当前 MuMu 竖屏 15 FPS 结果外推为所有设备结论。
7. **T4 宿主人工关弹窗**：为测试真实 late reject 路径，宿主使用 adb `keyevent 4` 关闭系统弹窗；Provider 本身不点击取消/拒绝，不盲点任何不确定控件。按钮识别/自动拒绝不在本轮范围。
8. **MCP 仅测试工具**：正式 Provider 不依赖 MCP；测试通过 MCP 启动是开发手段。

## 12. 与 Phase 2A.1 的差异

| 项目 | Phase 2A.1（独立实验） | Phase 2B.1（正式 Provider） |
|---|---|---|
| 代码位置 | `experiments/node-media-projection/*`，不接入正式目录 | 正式 `platform/screen-provider.js`，未接入 `main.node.js`（按要求） |
| 生命周期 | 各实验脚本各自 `requestScreenCapture`/poll/click/stop | 状态机 `IDLE/REQUESTING/AUTH_PENDING/ACTIVE/DENIED/ERROR` + 会话/sessionId + 单实例单请求锁定 |
| 调用方超时 | 测试 C：脚本超时后主流程结束，但底层 Promise pending 使引擎保持 running；无 Provider 状态模型 | 调用方超时只拒绝等待；Provider 保持 `AUTH_PENDING`、继续观察；BUSY 拒绝第二次请求；`stop()` 被拒绝；人工关弹窗后 late reject 记录真实错误→DENIED→清理；调用方与底层生命周期显式分离 |
| 迟到 resolve | 未覆盖 | 真实 T5 覆盖：迟到 capturer 被短暂接管，等待首帧可用后实际 `stop()`，回 IDLE，可再次授权；未遗留无人管理 capturer |
| 拒绝授权 | 测试 B 点击取消→reject；脚本结束 | T2：Provider `autoClick:false`，测试侧严格只点取消；包装错误保留 `cause/underlyingName/underlyingMessage`；DENIED→stop→IDLE→重新授权读帧 |
| 错误处理 | 以实验脚本判定为主 | 稳定错误码、`ScreenProviderError`、拒绝路径不 unhandled rejection；getFrame 在未授权/已停止/pending/ERROR 明确报错；重复 stop 安全；stop 失败保留引用转 ERROR |
| Image 契约 | 观察到新帧 recycle，未正式定义 | 明确借用引用契约与有效期；T3 实测 stop 后 width/height 0；不伪造内存副本 |
| 诊断 | 脚本级日志 | 固定字段 `getStatus()`/`getDiagnostics()` 深冻结快照，有界，不无限增长 |
| 帧率 | 实验脚本 60 帧实验 | 代码无固定 15/30/60 FPS 假设；15 次读取仅作生命周期/耗时观察，不当作 FPS；明确列出 30/60 FPS 未测 |
| root | 测试 A 验证无 root 授权+5帧，D 用 root 发音量键制造画面变化 | Provider 不使用 shell/root 截图；T1–T8 脚本不使用 root 命令；T4 宿主仅用 adb keyevent4 关弹窗用于测试路径 |
| 回归 | Phase 1 测试 168 项历史 | `t_capabilities` 52/52、`t_main` 16/16；`main.node.js`/core/device 未改 |

## 13. 证据文件与复现入口

- 正式模块：`platform/screen-provider.js`
- 测试说明：`tests/screen_provider/README.md`
- 本地单测：`node tests/screen_provider/unit.node.js` → `tests/screen_provider/out/unit.result.json`（46/46 PASS）
- 设备最终结果：`tests/screen_provider/out/t1_normal.result.json`、`t2_deny.result.json`、`t3_concurrency.result.json`、`t4_timeout_pending.result.json`、`t5_late_resolve.result.json`、`t6_reauthorize.result.json`、`t7_error_paths.result.json`、`t8_continuous.result.json`，及各自 `.progress.log`
- 历史尝试：`t3_concurrency.attempt1.*`、`t4_timeout_pending.attempt1.*`、`t5_late_resolve.attempt1.*`、`t5_late_resolve.attempt2.*`
- Phase 1 回归：`tests/out/t_capabilities.result.json`、`tests/out/t_main.result.json`
- 本报告：`reports/phase-2b-1-screen-provider.md`

## 14. Git 提交

- 本轮功能与测试提交（`platform/screen-provider.js`、测试、结果、README、capabilities 最小说明及测试更新）：`b1fb89322e5811d8e2ce9cd2a34de38b628d1761`（短 hash `b1fb893`）
- 报告提交：在本提交之后紧接的文档提交中加入本报告并回填上述 hash（最终 HEAD 以 GitHub `main` 最新提交为准）
- 推送目标：`https://github.com/habppygh/minigamebot`（`main`）
- 提交前核验：无 PNG/截图/Token 进入提交；`platform/screen-provider.js`、`tests/screen_provider/*`、`reports/phase-2b-1-screen-provider.md` 与更新后的 README 均包含在本轮提交中。