# Phase 2B.2 — Frame Stream, Timing & Resource Management 报告

- 阶段：MiniGameBot **Phase 2B.2 — Frame Stream, Timing & Resource Management**
- 状态：**实现完成、真机 T1–T9 全部 PASS（T5 带 Bot.js 运行时限制说明）、回归全部 PASS，等待架构师审核**
- 范围声明：本轮**未进入 Phase 2C Actions / Vision / OCR**，**未接入 `main.node.js`**，**未引入 Rhino / 第三方 npm**，**未修改 MCP 配置**，未提交 PNG / Token / 隐私文件。
- 固定实测环境：MuMu 模拟器（`127.0.0.1:16384`）· Android 12 / SDK 32 · Bot.js 1.0.4 · Node v16.14.0 / V8 9.4 · 720×1280 竖屏 · 显示刷新率 15.000001 FPS。
- 功能与测试提交：`a768faa7fc8ad6f8b1bc819d3dbd402dd8f5e48d`（短 hash `a768faa`）；本报告随紧随其后的文档提交入库（最终 HEAD 以 GitHub `main` 最新提交为准）。

## 1. 结论摘要

1. 正式 `platform/screen-provider.js` 新增 `consumeNextFrame(handler, options)`，基于真实 `ScreenCapturer.nextImage()` 等待下一张新帧；只有真实新帧交付给同步 handler 才递增 `frameSequence`。
2. 帧计时使用设备实测存在的 `process.hrtime.bigint()` 单调时钟（`clockSource='process.hrtime.bigint'`）；记录 `frameSequence / sessionId / frameArrivalTime / frameIntervalMs / getFrameWaitMs / imageWidth / imageHeight / handlerDurationMs / droppedFrameCount / errorCount`。
3. 并发 `stop()` 使用按 capturer/session 绑定的 `_stopOperation` 单飞保护：同一会话多个并发 `stop()` 只执行一次真实 `capturer.stop()`，所有调用者等待同一结果；失败保留引用进入 `ERROR` 供重试。
4. 单消费者策略：`getFrame()` / `consumeNextFrame()` 共用 `_frameBusy` 占用；并发请求立即拒绝 `SCREEN_CONSUMER_BUSY`。Provider 不建立帧队列；慢 handler 结束后下一次调用等待下一张新帧，不重放旧 `latestImageOrNull()`，不长期保存 Image。
5. Image 借用契约：`getFrame()` 返回真实借用引用；`consumeNextFrame()` 的 handler 必须同步完成，返回 Promise/thenable 拒绝 `SCREEN_HANDLER_ASYNC`，同步抛错包装 `SCREEN_HANDLER_ERROR`；Provider 无法从语言层面阻止调用方把 Image 保存到外部变量，已写入文档。
6. 真机 T1–T9 结果：**T1/T2/T3/T4/T6/T7/T8/T9 PASS；T5 契约与观测全部 PASS，但底层 `nextImage()` Promise 在 stop 后保持 pending，测试引擎未自动退出（宿主用 `engines.stop executionId=7` 回收），作为已知运行时限制单列。**
7. 回归：Phase 2B.2 本地单测 45/45 PASS；Phase 2B.1 原单测 46/46 PASS；Phase 2B.1 原 T1–T8 全部重跑 PASS；Phase 1 `t_capabilities` 52/52 PASS、`t_main` 16/16 PASS。
8. 已知风险（详见 §9）：停帧期间 stop 后底层 `nextImage()` 未决可导致 Bot.js 引擎不退出；`dumpsys display` 观察到虚拟显示条目随会话累计；T8/T9 观察到 RSS / external / arrayBuffers 增长但不能据此直接判定泄漏；30/60 FPS、横屏、VMOS、云手机仍 **NOT TESTED**。

## 2. 新增 / 修改文件清单

### 修改
- `platform/screen-provider.js`：Phase 2B.2 实现（`consumeNextFrame`、单调时钟、帧统计、BUSY 保护、并发 stop 单飞、迟到清理共用单飞、诊断扩展、文档注释更新）。
- `README.md`：修正阶段状态矛盾，更新 Phase 2B.1 核心验收状态、Phase 2B.2 进行中/等待审核、正式 Provider 仍未接入 `main.node.js`，更新目录结构、测试复现、能力清单和已知风险。

### 新增（实现/测试/证据）
- `tests/screen_provider/phase2b2_unit.node.js`：Phase 2B.2 本地替身单测（45 项）。
- `tests/screen_provider/lib/phase2b2-kit.js`：设备测试统计、同步忙等慢 handler、像素指纹等辅助。
- `tests/screen_provider/probes/probe_capturer_api.node.js`、`probe_next_image.node.js`：设备 API 调查探测脚本。
- `tests/screen_provider/out/probe_capturer_api_1.result.json`、`probe_next_image.result.json`：探测结果。
- `tests/screen_provider/t1_new_frames.node.js` … `t9_15fps_observation.node.js`：Phase 2B.2 T1–T9 真机测试脚本。
- `tests/screen_provider/out/t1_new_frames.result.json`、`t2_static_content.attempt1.result.json`、`t2_static_content.result.json`、`t3_slow_consumer.result.json`、`t4_concurrent_consume.result.json`、`t5_stop_during_wait.result.json`、`t6_concurrent_stop.attempt1.result.json`、`t6_concurrent_stop.result.json`、`t7_old_image_after_stop.result.json`、`t8_multi_session_loop.result.json`、`t9_15fps_observation.result.json`：真机结果 JSON（保留历史失败 attempt）。
- `tests/screen_provider/out/phase2b2_unit.result.json`、`phase2b2_unit.progress.log`：本地单测结果。
- `tests/screen_provider/out/t8_pluto_logcat.txt`、`t9_pluto_logcat.txt`、`t9_display_mode.txt`、`t9_virtual_display_count.txt`、`virtual_display_count_after_regressions.txt`：宿主 logcat / 显示模式 / 虚拟显示计数证据。
- `tests/screen_provider/out/regression_unit.result.json`、`regression_phase2b2_unit.result.json`、`regression_t1_normal.result.json` … `regression_t8_continuous.result.json`：回归结果副本。
- `tests/out/regression_t_capabilities.result.json`、`regression_t_main.result.json`：Phase 1 回归结果副本。
- `reports/phase-2b-2-frame-stream.md`：本报告。

> 原 Phase 2B.1 测试脚本、原结果 JSON / progress.log（含 `t3_concurrency.attempt1.*`、`t4_timeout_pending.attempt1.*`、`t5_late_resolve.attempt1/attempt2.*`）全部保留，未被删除；本轮回归结果以 `regression_*` 另存，避免覆盖原证据。PNG 临时文件不入库。

## 3. 设备 API 实际行为与选择理由

### 3.1 探测结果（真实设备）

探测脚本：`tests/screen_provider/probes/probe_capturer_api.node.js`、`probe_next_image.node.js`；结果：`out/probe_capturer_api_1.result.json`、`out/probe_next_image.result.json`；两次探测期间 MCP `engines list count=0`，stop 后回到 IDLE。

| 调查项 | 实测结果 |
|---|---|
| 时钟 | `process.hrtime.bigint` = function；`process.hrtime` = function；`performance.now` = function；Node v16.14.0 / Android / arm64 |
| `ScreenCapturer` 自有成员 | `_events`, `_eventsCount`, `_maxListeners`, `_imageOutdated:boolean`, `_orientation:number`, `imageAvailable` 对象, `onExit()`, `options`, `mediaProjection` |
| 原型方法 | `latestImage()`, `latestImageOrNull()`, `nextImage()`, `awaitForImageAvailable()`, `stop()`, `refreshVirtualDisplay(1)`, `initVirtualDisplay(1)`, `getVirtualDisplayConfig(1)`, `getOrientationAwareMetrics(2)` + EventEmitter 方法 |
| `latestImageOrNull()` | 授权后第 0 次立即调用返回 `null`（15ms）；随后 15/30/80/200/300ms 调用均返回非空 `object:Image` 720×1280，每次 `sameAsPrev=false`（新包装对象） |
| `awaitForImageAvailable()` | 已有可用图像时两次 3ms / 1ms resolved（返回 `undefined`），之后 `latestImageOrNull()` 可取 Image；**只表示有可用图像，不是等待下一张新帧** |
| `nextImage()` | 同步返回 thenable / Promise（`ctor=Promise`，调用本身 2ms，不抛错）；`await` 后 resolved 为 `object:Image` 720×1280；首次 267ms，随后连续 12 次 waitMs = 33, 65, 66, 63, 69, 62, 67, 68, 59, 61, 63, 70 ms；全部 resolved、无错误、`sameAsPrev=false` |
| `nextImage()` 与 stop | probe 2 中 `nextImage()` 在 67ms 已 resolve，之后才 sleep 150ms 调用 stop，因此没有覆盖“仍 pending 时 stop”；T5 专门在同 tick 调 stop 覆盖，见 §5 |
| Image 对象 | 自有键 `["_onRecycledCallbacks","_mat"]`；原型含 `mat/c4mat/width/height/pixel/clip/clipSync/resize/.../copy/copySync/toBitmap/.../recycle`；**未采用未验证的内存 copy API** |

### 3.2 选择理由

- **`consumeNextFrame()` 只使用 `nextImage()` 作为新帧来源**：`latestImageOrNull()` 每次可返回新的 Image 包装对象但可能是同一张旧帧；`awaitForImageAvailable()` 只保证“有可用图像”。`nextImage()` 在实测中等价于等待下一张真实新帧（Promise resolve 为 Image），才能满足“真实新帧语义、不能把每次 latestImageOrNull 当新帧”。
- **`getFrame()` 保留**：保持 Phase 2B.1 接口与语义，不新增帧序号；`getFrame()` 继续是“读取当前可用借用 Image”，不计入 `frameSequence`；并发占用与 `consumeNextFrame()` 共用 BUSY 锁。
- **不使用固定 sleep / 不写死 15 FPS**：Provider 中没有帧率等待；`pollIntervalMs` 仅用于授权弹窗轮询，`frameTimeoutMs` 是调用方等待超时；T9 的实测统计全部来自真实 `nextImage()` 事件。
- **`droppedFrameCount` 记为 `null` + `droppedFrameCountKnown=false`**：Provider 不维护待消费队列；底层 `ScreenCapturer` 不暴露源帧序号，无法真实判断慢 handler 期间底层覆盖/跳过了多少帧，因此不伪造 0，也不把 `frameSequence` 跳号当 Android 丢帧。Provider 自身没有主动丢帧逻辑（`providerActivelyDroppedFrames=0`）。
- **单消费者拒绝 BUSY而非队列串行**：同一 Provider 同一时刻只允许一个帧操作；并发请求立即返回 `SCREEN_CONSUMER_BUSY`，避免重复操作同一 capturer 和借用 Image 竞态；调用方可顺序调用下一帧。

## 4. 帧序号、时间戳与统计语义

### 4.1 `consumeNextFrame(handler, options)`

- 校验 `handler` 为 function；`options.timeoutMs` 默认 `frameTimeoutMs`（5000）。
- 状态必须为 `ACTIVE`；若 stop 正在执行（`_stopOperation`）拒绝 `SCREEN_SESSION_CHANGED`（details `stopInProgress=true`）；若当前 session 已有帧操作占用，拒绝 `SCREEN_CONSUMER_BUSY`（details `busyKind`）。
- 每个 session 同一时刻最多一个 pending `nextImage()`（`session.nextImageInFlight` 跟踪复用）；调用方超时不会取消底层 Promise；该 Promise settle 后清空引用并丢弃结果（不交付 handler）。若会话已进入 stop，记录 `nextImageSettledAfterStopCount` 与日志 `next_image_settled_after_stop`。
- 拿到 Image 后复核 `ACTIVE` / 同 session / 同 capturer / 无 stop 操作；读取 `width/height` 校验；然后：
  - `frameArrivalTime`：ISO 时间（UTC）；
  - `frameArrivalMonotonicMs`：`process.hrtime.bigint()` 转毫秒；
  - `frameSequence`：仅在此处对真实新帧递增（从 1 开始，Provider 内单调递增；跨会话连续，sessionId 区分会话）；
  - `frameIntervalMs`：当前帧 arrival 与**上一次交付给 handler 的真实新帧** arrival 的单调时刻差；首帧为 `null`；包含上一次 handler 耗时和等待下一帧时间；
  - `getFrameWaitMs`：本次调用等待 `nextImage()` 的单调耗时；
  - `handlerDurationMs`：同步 handler 调用的单调耗时；
  - `droppedFrameCount: null`，`droppedFrameCountKnown: false`，附说明；
  - `errorCount`：截至本次交付前累计 `consumeFailureCount`（不包含本次成功）；
  - `clockSource`：`process.hrtime.bigint`。
- 返回对象 `deepFreeze`；Provider 诊断 `frameStream.lastFrame` 只保存最近一帧有界摘要，不保存帧数组/Image 引用。

### 4.2 handler 契约与错误码

| 情况 | 行为 | 错误码 |
|---|---|---|
| handler 同步正常返回非 thenable | 成功，计入 `consumeSuccess/deliveredFrameCount` | — |
| handler 返回 Promise 或带 `then` 的对象 | 拒绝；不记成功；对返回 Promise 附 `catch` 防 unhandled；无法收回已交给异步 handler 的 Image | `SCREEN_HANDLER_ASYNC`（details `contractViolation=true`） |
| handler 同步 throw | 包装并拒绝，`handlerErrorCount++`；frameSequence 已递增但不计成功 | `SCREEN_HANDLER_ERROR` |
| 并发消费 / 并发帧操作 | 立即拒绝，`consumerBusyRejectCount++`（consume 侧） | `SCREEN_CONSUMER_BUSY` |
| 等待超时且会话仍 ACTIVE | `frameTimeoutCount++` | `SCREEN_FRAME_TIMEOUT` |
| 等待/交付前 stop 或会话切换 | `consumeFailureCount++`，绝不调用 handler | `SCREEN_SESSION_CHANGED` |
| `nextImage()` reject（会话仍有效） | `nextImageErrorCount++`，附 underlying 错误 | `SCREEN_FRAME_UNAVAILABLE` |
| 非 ACTIVE | 状态码映射：AUTH_PENDING / NOT_AUTHORIZED / ERROR_STATE | 对应错误码 |
| Image 为空 / 宽高非法 | 拒绝 | `SCREEN_FRAME_INVALID` |

### 4.3 诊断字段

`getDiagnostics()` 保持固定字段、无数组、深冻结；新增：
- `stopUnderlyingCallCount`（Provider 真实调用 capturer.stop 的次数，含正常 stop 与迟到清理）
- `stopConcurrentJoinCount`（并发 stop 加入已有单飞操作的次数）
- `frameStream`：`clockSource, presentedFrameCount, deliveredFrameCount, consumeRequestCount, consumeSuccessCount, consumeFailureCount, consumerBusyRejectCount, handlerAsyncRejectCount, handlerErrorCount, frameTimeoutCount, nextImageErrorCount, nextImageSettledAfterStopCount, frameBusy, frameBusyKind, lastFrame`
- `getStatus()` 新增只读 `stopInProgress, frameBusy, frameBusyKind`。

## 5. 单消费者、背压与 Image 生命周期

### 5.1 单消费者与有界背压
- 单 Provider 单消费者：`_frameBusy` 记录 `{kind, sessionId, startedAt}`；`getFrame()` 与 `consumeNextFrame()` 都检查/占用；同一会话并发立即 BUSY。旧会话遗留的 busy token 不阻塞新会话（按 sessionId 判断；旧异步 finally 按 token 身份清理，不误清新 token）。
- 无帧队列：不保存历史 Image；慢 handler 执行期间新帧不被读入数组；handler 返回后下一次 `consumeNextFrame()` 才重新等待下一张 `nextImage()`，因此不会积累旧 Image。
- 慢消费者与底层覆盖：Provider 无法知道 handler 期间底层虚拟显示产生并覆盖了多少帧；`droppedFrameCount` 保持 `null`。这区分于“Provider 主动丢弃”（本 Provider 无主动丢帧逻辑，计数 0）与“底层覆盖/未提供（未知）”。

### 5.2 Image 所有权与有效期
- `getFrame()` 返回真实借用引用；`consumeNextFrame(handler)` 在调用内把借用 Image 交给同步 handler，降低误持有风险，但**无法从语言层面绝对阻止**调用方把 `img` 赋给外部变量/全局；这是契约违约，Provider 不承担该引用。
- 借用引用不保证下一帧或 stop 后可读；T7 实测 stop 后 `width/height` 读为 0，PNG 写入抛 `Mat::CvtColor - OpenCV Error: (!_src.empty()) ... status -215`。这仅说明对象失效表现，**不等于证明原生内存/Mat/Bitmap 已释放**。
- 未验证的 `copy/copySync/clip/clipSync` 等 API 未用于正式路径；正式 Provider 不每帧 PNG 保存/哈希/复读。

## 6. 并发 stop() 单飞保护设计

- 字段 `_stopOperation = {session, capturer, sessionId, previousState, kind, startedAt, promise}`。
- `stop()` 在 ACTIVE/ERROR 分支：
  1. 若 `_stopOperation` 存在且 capturer/sessionId/session 匹配：作为 follower 加入同一 Promise，增加 `stopAttemptCount` / `stopConcurrentJoinCount`，按 leader 的最终成功/失败增加自己的 `stopSuccessCount` / `stopFailureCount`；不再次调用 `capturer.stop()`。
  2. 若 `_stopOperation` 存在但不匹配：拒绝 `SCREEN_INTERNAL_ERROR`，避免并发 stop 不同 capturer。
  3. 否则 leader 建立 op，先置 `_stopOperation`，`_diag.stopUnderlyingCallCount++`，调用一次 `capturer.stop()`；成功时仅当 `_capturer/_sessionId` 仍是该会话才清引用、转 IDLE、返回冻结 `{ok:true, alreadyStopped:false, stoppedSessionId, state:'IDLE'}`；失败保留引用、转 `ERROR`、拒绝 `SCREEN_STOP_FAILED`；finally 仅清理当前 op。
- stop 进行中 `getFrame()` / `consumeNextFrame()` 拒绝 `SCREEN_SESSION_CHANGED`，绝不读取旧 capturer；`getStatus().stopInProgress=true`。
- 迟到 resolve 清理路径也接入 `_stopOperation`：late 首帧等待期间若外部 stop 已启动，late 加入外部 op（记录 `externalStopJoined=true`），不再二次 stop；若 late 先创建 op，外部 stop 加入同一 op。失败保留引用，外部 stop 加入者收到同一拒绝。
- 顺序语义保持：IDLE 重复 stop → `alreadyStopped=true`；DENIED → 清理回 IDLE；AUTH_PENDING → `SCREEN_STOP_BLOCKED_PENDING_AUTH`；迟到 resolve 首帧等待规避保持不变（Bot.js 1.0.4 运行时规避，不当作 Android 通用规范）。

## 7. 真机 T1–T9 结果与证据

> 结果文件均在 `tests/screen_provider/out/`；每次设备脚本结束均确认 MCP `engines list count=0`（除 T5 见下）。

| 测试 | 结果 | 关键证据与数据 |
|---|---|---|
| **T1** 新帧连续获取 | **PASS** | `t1_new_frames.result.json`：单次授权 100/100 帧成功；loop 6683ms；frameSequence 1..100；全部 720×1280；`getFrameWaitMs` avg 60.82 / p50 61.172 / p95 70.862 / max 131.882 ms；`frameIntervalMs` avg 65.982 / p50 66.546 / p95 75.332 / max 89.113 ms；handler 仅计数/即时读宽高、不保存 Image（avg 0.036ms）；stop 回 IDLE、无 capturer；MCP run_file `status=finished`（10613ms）；诊断 presented/delivered/consumeSuccess=100、consumeFailure=0、clockSource=`process.hrtime.bigint` |
| **T2** 静止画面重复内容 | **PASS（第 2 次；第 1 次失败证据保留）** | `t2_static_content.attempt1.result.json`：整屏 PNG SHA 8 帧出现 6 个不同值（`42bfc19c,f651dbc9,8f3c312a,5d885800,09c78f09,88f97693,8f3c312a,f651dbc9`）——定位为 Bot.js 顶部 **MCP 浮层动态进度指示** 动画导致整屏 SHA 变化（ADB 静止状态两次截图 PNG SHA 相同；handler 内写 PNG 也阻塞 ~125ms）。`t2_static_content.result.json`：排除顶部 30% 浮层区域，用 `img.pixel` 8×12 网格指纹（96 点，不写 PNG），8 帧指纹唯一 1 个 `677eaae7`（8 次全同）；frameSequence 仍为 1..8；stop IDLE。验证了“内容相同仍按 nextImage 新帧事件递增 frameSequence”。 |
| **T3** 消费者慢于生产者 | **PASS** | `t3_slow_consumer.result.json`：快组 15/15、慢组（handler 内同步忙等 220ms，非 sleep 模拟生产者）15/15；快组 handler avg 0.113ms、帧间隔 p50 63.228ms；慢组 handler avg 224.896ms、帧间隔 p50 247.926ms / max 313.734ms；慢组 wait avg 19.264ms / max 44.518ms（未随积压增长）；Provider 自有字段无 queue/backlog/list/images 类字段、diagnostics 无数组、lastFrame 有界；`droppedFrameCount=null/known=false`；测试未保存 Image 引用。内存：快组 RSS 422.2→442.5MB、heapUsed 12.68→9.73MB、external 2.57→2.22MB、arrayBuffers 81KB→224KB；慢组 RSS 442.6→459.8MB（峰值459.86）、heapUsed 9.83→12.89MB（峰值16.78）、external 2.24→2.11MB、arrayBuffers 240KB→111KB；两组无错误、stop IDLE |
| **T4** 并发消费保护 | **PASS** | `t4_concurrent_consume.result.json`：同 tick 第二个 `consumeNextFrame` 拒绝 `SCREEN_CONSUMER_BUSY`（details `busyKind=consumeNextFrame`）；handler 内部同步重入 consume 同样 BUSY；包装真实 capturer `nextImage()` 计数=2，handler 仅执行 2 次（first/outer），frameSequence=1、2；诊断 `consumerBusyRejectCount=2`、delivered=2、consumeSuccess=2、consumeFailure=2；无重复交付；stop IDLE |
| **T5** nextImage 等待期间 stop | **PASS（带运行时限制：引擎未自行退出）** | `t5_stop_during_wait.result.json`：同 tick 启动 consume(timeout=1200ms) 与 3 个并发 stop 前的单 stop；`stopInProgress=true` 捕获；stop 63ms 成功回 IDLE；consume 在 1205ms 超时后拒绝 `SCREEN_SESSION_CHANGED`（details `underlyingNextImagePending=true`），handler 调用 0、delivered=0；stop 后 `getFrame`/`consumeNextFrame` 均拒绝 `SCREEN_NOT_AUTHORIZED`；`nextImageSettledAfterStopCount=0`（800ms 观察窗口内未 settle）。**脚本逻辑 pass=true，但该引擎在脚本结束后仍保持 running（底层 nextImage Promise 未决），宿主按用户要求先 ADB 截图确认界面后用 `engines op=stop executionId=7` 回收，随后 `engines list count=0`；未假装取消成功。** |
| **T6** 并发 stop | **PASS（第 2 次；第 1 次测试断言错误证据保留）** | `t6_concurrent_stop.attempt1.result.json`：第一次成功并发 stop，但测试在 stop 后才读第二会话 Image 宽高得到 0（借用契约导致，属测试读取时机错误）；已修正测试在 stop 前记录宽高。`t6_concurrent_stop.result.json`：3 个同步并发 stop 全部 fulfilled 且返回同一 `{ok:true, state:'IDLE', stoppedSessionId:'screen-session-1'}`；包装真实 capturer.stop 计数=1；诊断 stopUnderlyingCallCount=1、stopAttemptCount=3、stopSuccessCount=3、stopFailureCount=0、stopConcurrentJoinCount=2、activeCapturerSessionCount=0；stopTotalMs=134；随后重新授权 session-2（不同 ID）、读帧 720×1280、stop 仅 1 次真实调用、总 underlying=2、最终 IDLE |
| **T7** stop 后旧 Image | **PASS** | `t7_old_image_after_stop.result.json`：handler 内 720×1280 可读；测试故意保留旧引用；stop 成功后旧 Image `width` 读为 0、`height` 读为 0；`image.writeImageSync` 抛 `Mat::CvtColor - OpenCV Error: (!_src.empty()) ... line 182, status -215`；Provider 对旧会话 `getFrame`/`consumeNextFrame` 均拒绝 `SCREEN_NOT_AUTHORIZED`，extraHandlerCalls=0、delivered/presented 不变；明确记录 `resourceReleaseNotProven=true`，不把失效当释放证据 |
| **T8** 多会话重复循环 | **PASS（资源泄漏未判定）** | `t8_multi_session_loop.result.json`：10/10 轮授权/单帧/stop 全部成功；sessionId `screen-session-1..10` 唯一；WeakSet 检测 capturer 跨会话复用计数 0；frameSequence 1..10；每轮 handler 1 次、stop 回 IDLE；diagnostics permissionRequest/Success=10、stopSuccess=10、active=0、stopFailure=0、delivered/presented=10。内存见 §8；`t8_pluto_logcat.txt`：T8 引擎 `process exit: 0` 后 `E PlutoV8 : 240 Object(s) still exist in runtime` |
| **T9** 15 FPS 环境真实观测 | **PASS** | `t9_15fps_observation.result.json` + `t9_display_mode.txt`：真实内置屏 `720x1280, fps=15.000001`、`mActiveSfDisplayMode refreshRate=15.000001`（同时发现虚拟 `org.autojs.screen_capture` 显示条目配置 fps=60.0，说明显示设置/虚拟显示配置/实际采集频率不可混同）；持续 60014ms，843 帧成功（14.047 fps），0 错误/0 超时；wait avg 50.821 / p50 50.396 / p95 70.009 / max 301.58 ms；间隔 avg 70.878 / p50 66.647 / p95 95.512 / max 725.896 ms；handler avg 0.105 / p95 0.184 / max 17.197 ms；全部 720×1280；stop IDLE；内存 RSS 537.8→693.0MB、heapUsed 12.79→21.05MB、external 2.50→8.44MB、arrayBuffers 73KB→2.88MB（未强制 GC，仅记录）；`t9_pluto_logcat.txt`：`process exit: 0` 后 `E PlutoV8 : 90 Object(s) still exist in runtime` |

### T4/T5 宿主操作记录（真实发生）
- T4 并发消费测试：MCP `run_file` 一次跑完（duration 4773ms），`engines list count=0`。
- T5：脚本 `pass=true`，但 MCP `run_file` 在 waitMs=30000 时返回 `status=running`；立即执行 `adb -s 127.0.0.1:16384 exec-out screencap -p` 截图到本地 `out/diag_t5_stuck.png` 确认前台为 Bot.js 且 MCP 浮层“MCP 运行中”；`engines list` 显示 `executionId=7 state=running`；随后 `engines op=stop executionId=7` 返回 `stopped=true`，列表 count=0。该截图仅本地诊断、`.gitignore` 排除、不入库。

## 8. 15 FPS 实测统计、慢消费者与资源观察

### 8.1 T9 15 FPS 实测统计（60 秒）
- 显示模式：真实内置屏 `720x1280, modeId 1, fps=15.000001`，`mDisplayModeSpecs primaryRefreshRateRange=[0 15]`，`mActiveSfDisplayMode id=0 refreshRate=15.000001`。
- 实测采集：843 帧 / 60014 ms = **14.047 fps**；0 超时 / 0 错误 / 0 handler 异常。
- 帧间隔：avg 70.878 ms，p50 66.647 ms，p95 95.512 ms，max 725.896 ms；`getFrameWaitMs` avg 50.821，p50 50.396，p95 70.009，max 301.58；handler avg 0.105，p95 0.184，max 17.197。
- 结论：实际采集频率由 `ScreenCapturer.nextImage()` 真实事件决定，约 14 fps，不完全等于显示刷新率 15 FPS，更不等于虚拟显示配置的 60 FPS；**不声明 30/60 FPS 通过**。

### 8.2 T3 慢消费者
- 快组 15 帧（handler 接近 0ms）：frameInterval p50 63.228ms；慢组 15 帧（同步忙等 220ms）：handler avg 224.896ms，frameInterval p50 247.926ms；慢组下一次等待 avg 19.264ms、max 44.518ms，没有出现等待时间随帧数线性累积（无队列积压）。
- 内存两组均在 ~422–460MB RSS 区间，heapUsed 峰值 16.78MB；测试每帧只读尺寸，不保存 Image；Provider 无队列字段；`droppedFrameCount` 不伪造。

### 8.3 T8 10 次会话资源序列（afterStop，字节）
| cycle | session | RSS | heapTotal | heapUsed | external | arrayBuffers | capturer复用 |
|---|---|---|---|---|---|---|---|
| 1 | screen-session-1 | 512417792 | 17559552 | 12661872 | 2570113 | 86916 | false |
| 2 | screen-session-2 | 514007040 | 20180992 | 9102496 | 2095474 | 96146 | false |
| 3 | screen-session-3 | 514932736 | 20180992 | 10359080 | 2237882 | 238554 | false |
| 4 | screen-session-4 | 515866624 | 20180992 | 11814160 | 2442434 | 443106 | false |
| 5 | screen-session-5 | 521584640 | 12840960 | 9512912 | 2692769 | 184774 | false |
| 6 | screen-session-6 | 522440704 | 12840960 | 9478328 | 3005361 | 194530 | false |
| 7 | screen-session-7 | 523419648 | 12840960 | 9703384 | 3363850 | 219111 | false |
| 8 | screen-session-8 | 524656640 | 12840960 | 9401640 | 3776399 | 167099 | false |
| 9 | screen-session-9 | 525090816 | 13889536 | 9247432 | 4251227 | 146222 | false |
| 10 | screen-session-10 | 526376960 | 15986688 | 9318536 | 4771990 | 156067 | false |

观察：
- RSS **单调非递减**：512.4MB → 526.4MB（+13.96MB）；`external` 从 2.57MB → 4.77MB（非全程单调但后段持续上升）；`arrayBuffers` 波动（峰值 443KB）；`heapUsed` 非单调（12.66→9.32MB，未强制 GC）。
- 不能仅凭 10 次循环直接判定泄漏；但 RSS/external 持续增长与下述虚拟显示/PlutoV8 现象一起提示原生资源稳定性需继续观察。
- `t8_pluto_logcat.txt`：T8 退出 `process exit: 0`，`PlutoV8 : 240 Object(s) still exist in runtime`（Phase 2B.1 文档曾记录 246/93 等残值；本轮未清理/未 GC）。
- `dumpsys display` 观察到 `org.autojs.screen_capture` 虚拟显示条目：T9 后计数 **26**（`t9_virtual_display_count.txt`），旧 T1–T8 回归后计数 **36**（`virtual_display_count_after_regressions.txt`）。注意该计数是设备累计状态（包含此前 Phase 2A/2B.1 会话历史），**不是严格每会话加一的对照实验**；但不能据此宣称无原生资源泄漏。可能原因：Bot.js 1.0.4 / `ScreenCapturer.stop()` 未释放虚拟显示或 DisplayManager 保留条目，需专项验证，不在本轮 Provider 内做未验证清理。

## 9. 回归结果

| 回归项 | 结果 | 证据 |
|---|---|---|
| Phase 2B.2 本地单测 | **45/45 PASS**（duration 341ms） | `out/phase2b2_unit.result.json`、`regression_phase2b2_unit.result.json` |
| Phase 2B.1 原本地单测 | **46/46 PASS** | `out/regression_unit.result.json`；原 `unit.result.json` 已恢复保留 |
| Phase 2B.1 原 T1 正常授权/读帧/stop | **PASS** | `out/regression_t1_normal.result.json`（720×1280，IDLE） |
| Phase 2B.1 原 T2 拒绝授权 | **PASS** | `out/regression_t2_deny.result.json`（只点取消，DENIED→stop→再授权） |
| Phase 2B.1 原 T3 并发请求保护 | **PASS** | `out/regression_t3_concurrency.result.json`（第二次 REQUEST_PENDING，ACTIVE 重复 ALREADY_AUTHORIZED） |
| Phase 2B.1 原 T4 调用方超时/pending | **PASS（宿主 adb keyevent 4 流程）** | `out/regression_t4_timeout_pending.result.json`（超时后 AUTH_PENDING，人工关弹窗后 DENIED，再授权成功，IDLE） |
| Phase 2B.1 原 T5 迟到 resolve | **PASS** | `out/regression_t5_late_resolve.result.json`（late stop 成功，最终 IDLE） |
| Phase 2B.1 原 T6 重新授权 | **PASS** | `out/regression_t6_reauthorize.result.json` |
| Phase 2B.1 原 T7 错误路径 | **PASS** | `out/regression_t7_error_paths.result.json` |
| Phase 2B.1 原 T8 连续 15 读帧 | **PASS** | `out/regression_t8_continuous.result.json`（15/15，uniqueSha8Count=1，IDLE） |
| Phase 1 `t_capabilities` | **52/52 PASS** | `tests/out/regression_t_capabilities.result.json` |
| Phase 1 `t_main` | **16/16 PASS** | `tests/out/regression_t_main.result.json` |

> 回归运行后已把设备结果复制为 `regression_*` 新文件，并把原 Phase 2B.1 / Phase 1 已提交证据恢复为 git 原文件；历史失败 attempt 未删除。

## 10. 已知风险与下一阶段建议

1. **T5 运行时限制（高优先级）**：`nextImage()` 返回的原生 Promise 在 `capturer.stop()` 后仍可保持 pending（T5 800ms 观察窗内未 settle，`nextImageSettledAfterStopCount=0`），导致 Bot.js 1.0.4 测试引擎不自行退出。Provider 已如实返回 `SCREEN_SESSION_CHANGED` 并记录 `underlyingNextImagePending=true`，未假装取消成功；本轮宿主用 `engines.stop` 回收。建议 Phase 2C 前约定：调用方尽量避免在 consume 等待期间 stop；若必须支持，需要验证 Bot.js 后续版本或专门的引擎回收边界，不要用 `process.exit`/`stopAll` 混入 Provider 正常路径（本轮仅在测试宿主回收）。
2. **虚拟显示累计 / 原生资源未证明释放**：`dumpsys display` 观察到 `org.autojs.screen_capture` 虚拟显示条目累计（T9 后 26，旧回归后 36）；T8 RSS 单调上升（+13.96MB）、external 上升；PlutoV8 退出仍有 240/90 objects。需在下一阶段或独立实验里设计“重启 Bot.js 进程/清空历史后的单会话对照实验”判断是否 `ScreenCapturer.stop()` 真泄漏，不能仅凭本轮判定泄漏或无泄漏。
3. **T2 测试方法说明**：整屏 PNG SHA 会受 Bot.js MCP 顶部浮层进度动画干扰；T2 使用排除顶部 30% 区域的像素网格指纹（`img.pixel`，96 点）验证静止内容重复，未写 PNG。该限制仅影响测试观测，不影响 Provider 正式路径（正式路径不做 PNG/哈希）。若架构师要求整屏 SHA 对比，需要在静默/无浮层环境下另行复测。
4. **`droppedFrameCount` 无法真实计数**：底层不暴露源帧序号；当前 `null + known=false`。建议后续若需要真实丢帧统计，评估是否有可靠的底层帧序号/回调可用，或明确由上层应用定义业务级 drop 口径。
5. **单消费者 BUSY 快速失败**：当前不做排队串行等待；调用方需捕获 `SCREEN_CONSUMER_BUSY` 或顺序调用。若 Phase 2C 需要“等待当前帧完成再消费”，应在上层明确重试/退避策略，不在 Provider 内引入无界等待。
6. **未验证范围**：30/60 FPS、横屏/旋转、VMOS、云手机、后台/锁屏授权、长期稳定性（仅 T9 60 秒 + T8 10 次）均 **NOT TESTED**；不得以本轮 15 FPS 实测推断其他环境。
7. **下一阶段建议**：先由架构师审核本轮实现与证据；确认 T5 运行时限制的接收方式后再考虑 Phase 2C Actions / Vision；正式 Provider 继续不接入 `main.node.js` 直到架构师批准。

## 11. README 状态修订说明

- 原文第 7–11、23、37/45、140–146、160、167 行存在“Phase 2B.1 等待架构师审核”“Phase 2B.2 尚未开始/未集成”“正式 Provider 接入 main.node.js / Phase 2B.2 未开始 等架构师审核”等互相矛盾的过期描述。
- 本次修订为：
  - Phase 2B.1：**已新增正式 `platform/screen-provider.js`、已完成核心验收、历史真机 T1–T8 PASS**。
  - Phase 2B.2：**进行中 / 本轮已实现、真机 T1–T9 PASS、等待架构师审核**。
  - 正式 Provider **仍未接入 `main.node.js`**（Phase 1 入口保持冻结）。
  - 区分实验验证（`experiments/node-media-projection/`）、正式 Provider 实现（`platform/screen-provider.js`）、主入口集成（`main.node.js`）。
  - 保留 Phase 1 / 2A / 2A.1 历史与未验证声明（30/60 FPS、横屏、VMOS、云手机）。
  - 增加 Phase 2B.2 测试文件/报告/证据目录、T5 引擎退出风险与虚拟显示观察。
- 已全文检索确认 README 无“Phase 2B.1 待审核 / Phase 2B.2 未开始 / 尚未集成正式 Provider”类矛盾（保留的“未接入 `main.node.js`”与当前代码事实一致）。

## 12. 交付与审核停止点

- 功能与测试提交：`a768faa7fc8ad6f8b1bc819d3dbd402dd8f5e48d`（短 hash `a768faa`）。
- 报告 `reports/phase-2b-2-frame-stream.md` 随文档提交入库并推送 GitHub `main`；本阶段**不打包 zip**（沿用用户明确要求“不要打包 zip，直接上传 GitHub 审核”）。
- **停止等待架构师审核**：不进入 Phase 2C Actions / Vision，不接入 `main.node.js`，不修改 MCP 配置，不提交 PNG/Token/隐私文件。