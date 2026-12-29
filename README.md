# MiniGameBot

`MiniGameBot` 是基于 Bot.js 1.0.4（Node.js v16.14.0，CommonJS，第二代 API）的游戏自动化框架。

## 当前进度

- **Phase 1 — Core Skeleton**：已通过并冻结（`main.node.js` / `core/` / `platform/device.js` 保持 Phase 1 实现，不包含正式截图、点击、滑动、找图、找色）。
- **Phase 2A — Node.js MediaProjection 自动授权可行性**：已在 MuMu / Android 12 / 720×1280 竖屏实测通过（10/10），见 [`reports/phase-2a-node-media-projection.md`](reports/phase-2a-node-media-projection.md)。
- **Phase 2A.1 — 边界与稳定性补测**：独立实验完成（测试 A 无 root、B 拒绝授权、D 60 帧连续、E 停止后重新申请均 PASS；测试 C 调用方超时后底层 Promise 仍 pending、脚本结束后引擎保持 `running`，属历史部分通过记录，详见 Phase 2A 报告 §12）。
- **Phase 2B.1 — Formal Screen Provider**：**已新增正式模块 `platform/screen-provider.js`（`createScreenProvider`），并已通过架构师核心验收**；状态机、授权/采集会话生命周期、调用方超时与底层请求分离、迟到 resolve 清理、明确 Image 借用契约和只读诊断已实现，历史真机 T1–T8 全部 PASS。见 [`reports/phase-2b-1-screen-provider.md`](reports/phase-2b-1-screen-provider.md)。**正式 Provider 仍未接入 `main.node.js`**。
- **Phase 2B.2 — Frame Stream, Timing & Resource Management**：**核心功能已实现并完成真机 T1–T9，Phase 2B.2 功能核心通过；资源管理验收 BLOCKED**。在既有 `platform/screen-provider.js` 上新增 `consumeNextFrame(handler, options)`（基于真实 `ScreenCapturer.nextImage()` 新帧）、单调时钟帧统计、单消费者 BUSY 保护、有界最新帧优先、同步 handler 约束、并发 `stop()` 单飞保护；并回归 Phase 2B.1 T1–T8 与 Phase 1 `t_capabilities`/`t_main`。见 [`reports/phase-2b-2-frame-stream.md`](reports/phase-2b-2-frame-stream.md)。**仍未接入 `main.node.js`**。
- **Phase 2B.2.1 — 资源生命周期专项审计**：**已完成审计；资源管理结论继续 BLOCKED**。干净基线与 `single_run3/4/5`、`wave10_session` 实测表明，每次 Provider 会话都会新增 1 个 `DisplayDeviceInfo{"org.autojs.screen_capture"` 条目；`stop()` 回到 IDLE 与引擎退出后 0/5/30 秒条目仍保留（每次新增 Display ID 依次递增）；Provider 自身引用在 stop 后已清空。T5 pending 专项确认：`nextImage()` pending 时 `stop()` 后 1s/5s/30s 底层等待仍未 settle，引擎不自行退出（宿主定向人工回收并记录）。未修改 `platform/screen-provider.js`，未进入 Phase 2C。见 [`reports/phase-2b-2-1-resource-lifecycle-audit.md`](reports/phase-2b-2-1-resource-lifecycle-audit.md)。
- **Phase 2B.2.2 — Bot.js 1.0.4 原生生命周期实现调查（只读）**：**调查完成；资源管理继续 BLOCKED**。通过已安装 1.0.4 APK 的 `media_projection.js`、类型声明与 `classes6.dex` 字节码确认：`NativeMediaProjection.initVirtualDisplay()` 丢弃 `MediaProjection.createVirtualDisplay()` 返回值，`virtualDisplay` 字段从未赋非空值，`stop()` 中 `VirtualDisplay.release()` 被判空跳过；`ScreenCapturer.nextImage()` 仅 `resolve`、无取消接口，等待中 `stop()` 后永久 pending 且 `$autojs.keepRunning()` 使引擎不退出。未找到有效公开释放 API，按任务边界未执行新设备会话实验；未修改 Provider/Bot.js APK/MCP，未进入 Phase 2C。见 [`reports/phase-2b-2-2-botjs-native-lifecycle.md`](reports/phase-2b-2-2-botjs-native-lifecycle.md)。
- **Phase 2B.2.3 — Accessibility Screenshot 后端可行性验证（方案 D1）**：**独立审计已完成；结果 BLOCKED，等待架构师审阅**。当前 Bot.js Node 运行时 `accessibility.accessibility.enabled=false`、`accessibility.accessibility.service=null`（模块与 `takeScreenshot` 方法存在，但服务实例不可用；注：本阶段预检误读 namespace `enabled/service` 得 undefined，正确实例路径读取由 Phase 2B.2.3.1 复测仍为 `false`/`null`，更正见新报告）；按任务边界未调用截图、未修改无障碍服务。3 次独立完整运行（run1–run3）T1/T2/T3/T5 均按安全规则报告 BLOCKED，T5 只读识别与 BLOCKED 报告子项 PASS；T4 对 D1 资源效应 BLOCKED（阻断控制运行前后及 0/5/30 秒 VirtualDisplay 均 11 个、ID `40..50` 不变）；T6 三次运行 12 个脚本全部自然退出、无人工停止、截图 0/0/0/0。D1 实际可用性、图片有效性、PNG 保存复读、60 秒吞吐与资源效应均 NOT TESTED；Phase 2B.2 资源管理继续 BLOCKED，未修改 Provider，未进入 Phase 2C。见 [`reports/phase-2b-2-3-accessibility-screenshot-audit.md`](reports/phase-2b-2-3-accessibility-screenshot-audit.md)。**[更正] 旧预检字段读的是 namespace（undefined），不能作为直接证据；正确实例读取与根因见 Phase 2B.2.3.1 报告。**
- **Phase 2B.2.3.1 — Accessibility Service Binding 只读诊断**：**架构师审核通过；D1 仍 BLOCKED**。通过 APK 静态审计（manifest、`accessibility.js`、类型声明、`AccessibilityGlobals`/`SelectToSpeakService` DEX 字节码）、Node 运行时只读实例读取、系统 settings/dumpsys 只读采集与 MCP 前后对照确认：恢复前 Bot.js 自身无障碍服务组件 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` 未在系统 `enabled_accessibility_services` 中，也无活动绑定；系统只启用并绑定 AutoJs6 的 `AccessibilityServiceUsher`。Bot.js Node 在 `org.botjs.app:script` 进程（PID 14790，engine/executionId 21）读取 `accessibility.accessibility`（`AccessibilityImpl` 实例）得 `enabled=false`、`service=null`；namespace 的 `enabled/service` 实为 `undefined`，更正前轮预检错误。T1/T2/T3/T5 PASS；T4 其他运行上下文对比 NOT TESTED；T5 仅评估（候选：用户手动在系统无障碍设置启用 Bot.js 服务并保留 AutoJs6；本阶段不执行）；未截图、未改设置/服务/进程、未改 Provider/APK/MCP。见 [`reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md`](reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md)。**[架构师审核修正] MCP `accessibility status` 的 `systemEnabled=false` 不能直接等同 Android 全局无障碍开关，也不作为 Bot.js 服务 disabled 的独立证据；系统全局开关与启用/绑定以 `settings` + `dumpsys accessibility` 为准。**
- **Phase 2B.2.3.2 — Accessibility Service 恢复后只读验证**：**架构师独立审核 PASS（已最终裁定）**。用户手动在 Android 设置中启用 Bot.js `SelectToSpeakService` 并保留 AutoJs6 后，一次只读验证确认：`accessibility_enabled=1`；`enabled_accessibility_services` 与 `dumpsys accessibility` 的 Enabled 和 Bound **同时包含 Bot.js 与 AutoJs6**（Bound services 明确列出 `Service[label=AutoJs6,...]` 与 `Service[label=Bot.js,...]`）；ActivityManager 有 Bot.js 与 AutoJs6 各自的活动 `ConnectionRecord`/`ServiceRecord`（`org.botjs.app:script` PID 14790 与 AutoJs6 PID 5759）；旧 `DEAD` 记录仅属历史。新执行实例 `executionId=22`（非历史 21，同进程 PID 14790）读取 `accessibility.accessibility.enabled=true`、`service` 非 null（`typeof object`、`[object Object]`；未枚举/未调用 service 方法；`android.os.Process.myPid()` 当前公开环境不支持，PID 以 `process.pid` 对照）；`myEngine.id=22` 与 executionId 一致；脚本 596 ms 自然结束、MCP `status=finished`、`engines.list` 运行前后均 0、无人工停止/无挂起；未截图、未调用恢复 API、未改设置/服务/进程。见 [`reports/phase-2b-2-3-2-recovery-verification.md`](reports/phase-2b-2-3-2-recovery-verification.md)。
- **Phase 2B.2.3.3 — D1 单帧 Accessibility Screenshot 最小验证**：**架构师独立审核 PASS（报告/T0/T1 PASS；T2 未执行 NOT TESTED；D1 仍 BLOCKED/NOT TESTED）**。T0 静态审计 PASS：Bot.js 1.0.4 的 `takeScreenshot` 是模块级 async 函数（`accessibility.js:823-836`、`exports.takeScreenshot = takeScreenshot`；`.d.ts:7542 Promise<Image>`；DEX 经 `AccessibilityService.takeScreenshot(I, Executor, TakeScreenshotCallback)` → `Bitmap.wrapHardwareBuffer` → `V8Promise`），返回 `Image`（公开 `.width/.height`、`writeImageSync(..., ".png", 100)`、`readImageSync()`、`Image.prototype.recycle()`）；`AccessibilityImpl` 实例（`accessibility.accessibility`）没有 `takeScreenshot` 方法。T1 只读预检（最终 `executionId=24`，非历史 21/22；首次只读尝试 23 已归档）实测 `enabled=true`、`service` 非 null、**`typeof accessibilityInstance.takeScreenshot === "undefined"`**（任务书要求 `"function"`），按任务书标记 **BLOCKED**，门禁拒绝 T2；**唯一一次 `accessibilityInstance.takeScreenshot()` 调用未执行（调用次数 = 0）**，无截图/无 PNG/无复读/无运行时释放；Android 系统 Enabled/Bound 同时包含 Bot.js 与 AutoJs6（宿主只读快照；T1 进程内 settings/dumpsys 因应用 uid 权限被拒并如实记录），VirtualDisplay 11 个 ID `40..50` 与 PID 14790/2496/5759 均未变化，T1 自然退出、engines 0→0。D1 单帧截图能力仍 BLOCKED / NOT TESTED，Phase 2B.2 资源管理继续 BLOCKED，未进入 Phase 2C。见 [`reports/phase-2b-2-3-3-d1-single-frame.md`](reports/phase-2b-2-3-3-d1-single-frame.md)。
- **Phase 2B.2.3.4 — D1 模块级 Accessibility Screenshot 单帧验证**：**架构师审核通过；T0 版本确认 PASS；T1 PASS；T2 唯一一次调用 FAIL（Promise reject）**。本轮按要求修正调用位置并同步修正门禁：T0 复用上一阶段静态审计并确认设备 Bot.js 仍为 `1.0.4`、APK 大小/SHA-256 一致；T1（`executionId=25`、PID `14790`、`myEngine.id=25`）实测 `enabled=true`、`service` 非 null、`typeof accessibilityModule.takeScreenshot="function"`、`writeImageSync/readImageSync="function"`、屏幕 `720×1280`，`preconditions.allPassed=true` 放行 T2；T2（`executionId=26`、PID `14790`、`myEngineId=26`）执行**唯一一次** `accessibilityModule.takeScreenshot()`（`callCount=1`，调用 62 ms），返回 Promise 但 **reject**：`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`；无图像返回，图像有效性/PNG 保存/PNG 复读/SHA-256/运行时 `recycle()` 全部 NOT TESTED；无第二次调用/无重试。宿主只读快照：Bot.js Bound 服务 `capabilities=41`（未包含 Android `CAPABILITY_CAN_TAKE_SCREENSHOT` 能力位 128，与异常一致；未修改配置）；VirtualDisplay 11 个 ID `40..50`、PID `2496/2778/2815/5759/14790`、`engines` 0→0、无障碍 Enabled/Bound 状态均未变（`dumpsys accessibility` 前后无差异）；T1/T2 均自然退出、无挂起、无人工停止。未改正式代码/APK/MCP/设置/服务，未使用 MediaProjection/ADB screencap，未提交 PNG。D1 单帧技术验证未通过（T2 FAIL）；Phase 2B.2 资源管理继续 BLOCKED，未进入 Phase 2C。见 [`reports/phase-2b-2-3-4-d1-module-api-single-frame.md`](reports/phase-2b-2-3-4-d1-module-api-single-frame.md)。
- **Phase 2B.2.3.5 — Bot.js Accessibility Screenshot Capability APK 静态审计**：**纯只读审计完成并获架构师独立审核通过；T1/T2/T3/T4 PASS；T5 根因分类 `A / CONFIRMED`**。核对设备与本地 APK 均为 Bot.js `1.0.4` / versionCode `10004`、`199,859,307` bytes、SHA-256 `07e947...`；`AXMLPrinter` 解码 Manifest 与 `res/-N.xml`（资源 `0x7F140000` / `@org.botjs.app:xml/accessibility_service_config`）确认唯一 Accessibility Service `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` 的 metadata **缺少 `android:canTakeScreenshot="true"`**（`canRetrieveWindowContent`/`canRequestEnhancedWebAccessibility`/`canRequestFilterKeyEvents`/`canPerformGestures` 为 true）；DEX `SelectToSpeakService.onServiceConnected()` 仅读写 `AccessibilityServiceInfo.flags`（bits 2/4）并调用 `setServiceInfo()`，不修改 capabilities；明文 DEX 仅 1 处 `setServiceInfo` 与 1 处 `takeScreenshot`（`AccessibilityGlobals$b.invokeSuspend` → `AccessibilityService.takeScreenshot`）；只读 `dumpsys accessibility`：Bot.js Bound `capabilities=41 (0x29)` 不含 128，AutoJs6 `169 (0xA9)` 含 128，静态与运行时一致；**截图调用 0 次、MCP 0 次、无设置修改/无重启/无安装**；父类 `com.stardust.view.accessibility.AccessibilityService` 位于加密保护载荷未解密（限制已记录，不改变 A 确认）；**D1 路线暂停，等待 Bot.js 官方回复**（bug 已提交官方）；Phase 2B.2 继续 BLOCKED，未进入 Phase 2C。见 [`reports/phase-2b-2-3-5-accessibility-capability-static-audit.md`](reports/phase-2b-2-3-5-accessibility-capability-static-audit.md)。
- **Phase 2B.2.4 — MediaProjection Native Lifecycle Remediation Package**：**上游缺陷报告准备完成；未修改正式代码，未执行设备实验**。复核 Phase 2B.2.1 / 2B.2.2 报告、DEX 静态审计、只读设备快照与 T5 pending 证据，将两个独立问题整理为可提交 Bot.js 官方的报告：缺陷 A `NativeMediaProjection.initVirtualDisplay()` 丢弃 `createVirtualDisplay()` 返回值，`virtualDisplay` 字段无非空写入，`stop()` 的 `VirtualDisplay.release()` 被 `if (virtualDisplay != null)` 跳过；缺陷 B `ScreenCapturer.nextImage()` 仅有 `resolve`、无取消/超时/reject，`stop()` 不清 listener、不取消 `keepRunning` token，等待中 stop 后底层 Promise 30 秒仍 pending、脚本引擎保持 `running`（宿主人工定向回收）。本阶段仅新增报告与 `tests/screen_provider/native_lifecycle_audit/upstream_report/README.md`，未调用 MediaProjection/ScreenCapturer/MCP、未新增 VirtualDisplay、未改 APK/设置/正式代码；Phase 2B.2 资源管理继续 **BLOCKED**，Phase 2C **NOT APPROVED**，D1 继续保持暂停。见 [`reports/phase-2b-2-4-media-projection-native-lifecycle-remediation.md`](reports/phase-2b-2-4-media-projection-native-lifecycle-remediation.md)。
- **Phase 2B.3.1 — Bot.js Node Input Actions API Static Audit**：**架构师最终审核 PASS（补正提交 `07013a6`）**。只读审计 Bot.js 1.0.4 / Node.js 第二代 API 的输入能力：`accessibility` 是覆盖点击/长按/按住/滑动/路径手势/多手势/全局动作的公开 Node 通道，不依赖 Root，但手势 Promise 只有 resolve、无 JS 层 reject/超时/取消；`shell` 高层 helper 默认依赖 `su` 且 `adb:true` 下与 `ShizukuShell.exec()` 静态不兼容；`root_automator2` 原生实现与权限状态 `UNKNOWN`；内部 `org.botjs.api.core.accessibility.Accessibility` 不是公开 Node 模块；所有输入 API `RUNTIME_TESTED=NOT_TESTED`。本阶段未执行输入动作、未修改正式代码/APK/设备，见 [`reports/phase-2b-3-1-input-actions-api-audit.md`](reports/phase-2b-3-1-input-actions-api-audit.md)。
- **Phase 2B.3.2 — Actions 模块接口设计与实现**：**初版提交 `6c8fa63` 已获架构师方向认可，但被要求补正（5 项）；补正由 Phase 2B.3.2.1 完成，等待最终验收**。新增 `platform/actions.js`（未接入 `main.node.js`）：统一 `click/longClick/press/swipe/gesture/gestures/globalAction/back/home` 接口，基于 `accessibility` 的延迟加载默认后端；每次执行前重新读取屏幕并做像素坐标边界校验；单队列串行执行；**调用方 in-flight 超时只拒绝调用方、不释放队列，底层 Promise 未 settle 前绝不下发下一条动作**（`blockedByPending=true`、`queueLocked=true`），迟到 settle 记录后释放队列；queued 超时可安全移除；无 `stopAll`/杀引擎绕过。见 [`reports/phase-2b-3-2-actions-module.md`](reports/phase-2b-3-2-actions-module.md)、[`tests/actions/README.md`](tests/actions/README.md)。
- **Phase 2B.3.2.1 — Actions 生命周期、诊断与权限错误分类补正**：**初版补正完成（103/103），随后架构师要求 Phase 2B.3.2.2 单字段补正；官方 Node.js v16.14.0 下当前本地单测 107/107 PASS（0 failed / 0 unhandledRejection），等待架构师最终验收；设备输入实测 NOT TESTED**。补齐 `underlyingSettled` / `cancelRequested=false` / `cancelConfirmed=false` 生命周期字段；新增 `BACKEND_IDLE/BUSY/STUCK` 诊断与 `stuckThresholdMs`（默认 30000 ms，正有限数校验；**只诊断，绝不自动释放队列**）；新增 `ACTIONS_PERMISSION_DENIED` 并仅对明确无障碍权限/服务不可用错误分类，保留原始 cause；修正 `inFlight.timedOutAt` 为实际超时时刻且连续读取固定；结果 JSON 记录 Node v16.14.0 运行时。见 [`reports/phase-2b-3-2-1-actions-correction.md`](reports/phase-2b-3-2-1-actions-correction.md)。Phase 2B.2 资源管理继续 **BLOCKED**，Phase 2C **NOT APPROVED**，D1 继续暂停等待 Bot.js 官方回复，真实设备输入实验 **NOT APPROVED**。
- **Phase 2B.3.2.2 — `getStatus()` 顶层 `underlyingSettled` 单字段补正**：**单字段补正完成；Node.js v16.14.0 下本地单测 107/107 PASS，等待架构师最终验收**。`getStatus()` 顶层新增 `underlyingSettled: inFlight ? false : null`（空闲 `null`、进行中/超时占用 `false`、settle 后空闲回到 `null`）；只修此字段，未改队列/超时/诊断/权限分类逻辑，未做设备输入、未接入 `main.node.js`。见 [`reports/phase-2b-3-2-2-status-field-correction.md`](reports/phase-2b-3-2-2-status-field-correction.md)。
- **Phase 2B.3.6.2 — Actions Click Completion Semantics & Diagnostics Correction**：**静态语义修正完成，等待架构师独立审核；不改变 Phase 2B.3.6 首次与 retry1 的 FAIL 裁定，不恢复真实设备输入权限**。`platform/actions.js` 保留 `ok`/`result`/`counters.succeeded` 兼容字段并明确其只表示后端层；新增 `backendCompletionStatus`（`BACKEND_NOT_DISPATCHED`/`BACKEND_PENDING`/`BACKEND_COMPLETED`/`BACKEND_FAILED`）与 `targetEffectStatus`（当前始终 `TARGET_EFFECT_UNVERIFIED`），`counters.targetEffectConfirmed` 始终为 0；新增可复用诊断检查器修复 `inFlight`/`lastAction` 的 null/undefined/对象三态展示，历史 retry1 证据脚本因哈希冻结保留不改。Node.js v16.14.0 本地单测 127/127 PASS（0 failed / 0 unhandledRejection），仅 fake backend/fake screen，未做任何设备输入。见 [`reports/phase-2b-3-6-2-actions-result-semantics.md`](reports/phase-2b-3-6-2-actions-result-semantics.md)、[`tests/actions/API_RESULT_SEMANTICS.md`](tests/actions/API_RESULT_SEMANTICS.md)。
- **尚未开始 / 未集成**：正式入口接入、`Vision` / OCR、`Game Layer`。`platform/actions.js` 已新增设计与本地单测，但未接入 `main.node.js`、未做设备输入实测；实验代码仍位于 `experiments/node-media-projection/`，不接入正式入口。**未引入 Rhino**。

> 当前实测环境：MuMu 模拟器 / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / Node.js v16.14.0 / 显示刷新率 **15 FPS**。
> 尚未验证：横屏/旋转、VMOS、云手机、30/60 FPS 性能与帧流、长时间运行稳定性。不能据此推断所有设备或所有 Android 版本。

## 已完成的里程碑

| 阶段 | 内容 | 状态 | 证据 |
|---|---|---|---|
| Phase 1 | Core Skeleton：配置加载、统一日志、通用工具、设备信息读取、运行时能力探测（`MODULE_AVAILABLE → FUNCTION_AVAILABLE → PERMISSION_GRANTED → RUNTIME_TESTED`） | 已通过、已冻结 | `reports/phase-1-core-skeleton.md`、`tests/out/` |
| Phase 2A | 纯 Node.js：`requestScreenCapture → 无障碍识别系统授权弹窗 → 7 重约束自动点击“立即开始” → 取得 ScreenCapturer → 同一授权会话读取 5 帧、保存 PNG、readImageSync 复读` | 已通过（MuMu 实测 10/10） | `reports/phase-2a-node-media-projection.md` |
| Phase 2A.1 | 独立实验 A 无 root 授权+5 帧（PASS）；B 拒绝授权（PASS）；C 超时与资源清理（**历史 FAIL/部分通过**：调用方超时不取消底层 Promise，未决请求使引擎保持 `running`，人工关闭系统弹窗后退出）；D 60 帧连续（PASS）；E 停止后重新授权（PASS） | 已完成，历史记录保留 | Phase 2A 报告 §12、`experiments/node-media-projection/results/` |
| **Phase 2B.1** | **正式 `Screen Provider`：状态机、授权/采集会话、调用方超时分离、迟到 resolve/reject 清理、stop 后重新授权、错误路径、Image 借用契约、只读诊断；真实设备 T1–T8 全部 PASS** | **已新增正式 `platform/screen-provider.js`；核心验收通过；待架构师对 2B.2 增量审核** | `reports/phase-2b-1-screen-provider.md`、`tests/screen_provider/out/`（原 Phase 2B.1 证据保留） |
| **Phase 2B.2** | **Frame Stream / Timing / Resource Management：`consumeNextFrame()` 真实新帧接口、帧序号与单调时钟统计、单消费者 BUSY、慢消费者无队列背压、并发 `stop()` 单飞、Image 生命周期；真机 T1–T9 + 回归** | **功能核心通过；资源管理验收 BLOCKED（2B.2.1/2B.2.2 已完成调查并确认 Bot.js 原生释放缺陷；未接入 `main.node.js`）** | `reports/phase-2b-2-frame-stream.md`、`tests/screen_provider/out/`（含 `regression_*`） |
| **Phase 2B.2.1** | **资源生命周期专项审计：干净基线、单次会话释放 3 次、多会话 1/3/5/10、T5 正常/pending 对照、Provider/Bot.js/Android 归因** | **审计完成；资源管理 BLOCKED（每次会话新增 1 个 `org.autojs.screen_capture` VirtualDisplay 条目且 stop/退出后不释放；T5 pending 底层 nextImage 30s 未 settle、引擎不退出）；未修改 Provider、未进入 Phase 2C** | `reports/phase-2b-2-1-resource-lifecycle-audit.md`、`tests/screen_provider/resource_audit/` |
| **Phase 2B.2.2** | **Bot.js 1.0.4 原生生命周期只读调查：APK 版本/哈希核验、JS `media_projection.js` 与 `NativeMediaProjection` DEX 字节码、`nextImage()` 取消语义、四种方案对比** | **调查完成；资源管理继续 BLOCKED（确认 `createVirtualDisplay` 返回值未保存导致 `VirtualDisplay.release()` 不可达；`nextImage()` 等待中无法取消）；未执行新设备会话实验、未修改 Provider/APK/MCP、未进入 Phase 2C；方案 D1 获批进入 2B.2.3 独立验证** | `reports/phase-2b-2-2-botjs-native-lifecycle.md`、`tests/screen_provider/native_lifecycle_audit/` |
| **Phase 2B.2.3** | **Accessibility Screenshot 后端可行性验证（D1）：纯 Node `accessibility.takeScreenshot()` API 存在性/可用性、PNG 复读、60 秒串行吞吐、VirtualDisplay 资源对照、服务异常与自然退出，3 次独立运行** | **审计完成；结果 BLOCKED（当前 Bot.js Node 运行时 `accessibility.accessibility.enabled=false` / `service=null`；T1/T2/T3/T5 只读预检阻断，实际截图/PNG/吞吐 NOT TESTED；T5 只读识别与 BLOCKED 报告 PASS；T4 控制运行 VirtualDisplay 11 个 ID 不变但 D1 效应 NOT TESTED；T6 三次自然退出控制项 PASS）；注：原预检读取 namespace 字段有误，正确实例读取由 2B.2.3.1 更正后仍为 false/null；未修改无障碍服务、Provider/APK/MCP，未进入 Phase 2C** | `reports/phase-2b-2-3-accessibility-screenshot-audit.md`、`tests/screen_provider/accessibility_screenshot_audit/` |
| **Phase 2B.2.3.1** | **Accessibility Service Binding 只读诊断：APK manifest/`accessibility.js`/类型/DEX 静态审计、Node 运行时实例 getter 与进程/引擎信息、系统 settings/dumpsys/进程只读采集、其他上下文对比、恢复方式评估** | **架构师审核通过（T1/T2/T3/T5 PASS；T4 NOT TESTED）；恢复前根因确认 Bot.js 自身 `SelectToSpeakService` 未启用/未绑定，系统仅启用 AutoJs6 服务，Node 实例 `enabled=false`/`service=null`；更正前轮 namespace 读取错误；按架构师意见更正 MCP `systemEnabled` 证据解释；未截图/改设置/改服务/重启/杀进程；D1 BLOCKED，Phase 2B.2 资源管理 BLOCKED，未进入 Phase 2C** | `reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md`、`tests/screen_provider/accessibility_screenshot_audit/binding_diagnostic/` |
| **Phase 2B.2.3.2** | **Accessibility Service 恢复后只读验证：用户手动启用 Bot.js 后，T1 系统 settings/dumpsys/进程快照 + T2 单次 Node 实例 getter 读取 + T3 PID/executionId 对照 + T4 自然退出** | **架构师独立审核 PASS（已最终裁定）**：Android 同时 Enabled/Bound Bot.js 与 AutoJs6；新 executionId=22 读得 `accessibility.accessibility.enabled=true`、`service` 非 null（object/[object Object]）；process.pid 14790 与宿主 `:script` PID 一致；myEngine.id=22 与 executionId 一致；自然退出、engines 前后 count=0、无人工停止；未截图/未调用恢复 API/未改设置/未重启 | `reports/phase-2b-2-3-2-recovery-verification.md`、`tests/screen_provider/accessibility_screenshot_audit/recovery_verification/` |
| **Phase 2B.2.3.3** | **D1 单帧 Accessibility Screenshot 最小验证：T0 静态审计（`accessibility.js`/`image.js`/类型/DEX）、T1 只读预检（正确实例 getter、`typeof accessibilityInstance.takeScreenshot`、屏幕读数、宿主 ADB 系统快照）、T1 门禁与 T2 唯一一次截图脚本（未运行）** | **架构师独立审核 PASS（报告/T0/T1 通过；T2 NOT TESTED；D1 仍 BLOCKED/NOT TESTED）**：T0 PASS（`takeScreenshot` 为模块级 async 函数，返回 `Promise<Image>`；`Image` 公开宽高/PNG 保存/复读/`recycle()`）；T1 实测 `enabled=true`、`service` 非 null，但 **`typeof accessibilityInstance.takeScreenshot === "undefined"`**，不满足原任务书 `function` 前置条件，门禁拒绝 T2；**唯一一次 `takeScreenshot()` 未执行（0 次）**；图像/PNG/复读/SHA-256/运行时释放均 NOT TESTED；Android 全局开关=1、Bot.js 与 AutoJs6 同时 Enabled/Bound；T1 executionId=24 自然退出、PID 14790 一致、engines 前后 0；未修改正式代码/APK/MCP，未截图、ADB 未改设置/未 screencap；Phase 2B.2 资源管理继续 BLOCKED，未进入 Phase 2C** | `reports/phase-2b-2-3-3-d1-single-frame.md`、`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/` |
| **Phase 2B.2.3.4** | **D1 模块级 Accessibility Screenshot 单帧验证：T0 复用静态审计 + 版本/APK 哈希确认；T1 只读预检（`accessibilityModule.takeScreenshot`、image 写入/复读 API、实例状态、屏幕）；T2 唯一一次 `accessibilityModule.takeScreenshot()` 调用 + 失败错误记录 + 资源观察** | **架构师审核通过；T2 FAIL（唯一一次调用 1 次，Promise reject）**：T0 版本确认 PASS（Bot.js 1.0.4、APK 199,859,307 bytes、SHA-256 `07e947...` 一致）；T1 PASS（executionId=25：`enabled=true`、`service` 非 null、模块级 `takeScreenshot=function`、`writeImageSync/readImageSync=function`、720×1280，`preconditions.allPassed=true`，自然退出）；T2 executionId=26 调用唯一一次、耗时 62 ms、Promise reject：**`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`**；无图像返回，图像有效性/PNG 保存/复读/SHA-256/运行时释放均 NOT TESTED；Bot.js Bound `capabilities=41`（未含 Android 截图能力位 128）；VirtualDisplay 11 个 ID `40..50`、PID、engines 0→0、无障碍状态不变；T2 自然退出、无重试/无人工停止；未修改正式代码/APK/MCP/设置/服务，未提交 PNG；D1 单帧技术验证未通过（T2 FAIL），Phase 2B.2 继续 BLOCKED，Phase 2C 不进入** | `reports/phase-2b-2-3-4-d1-module-api-single-frame.md`、`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame_module_api/` |
| **Phase 2B.2.3.5** | **Bot.js Accessibility Screenshot Capability APK 静态审计：APK 身份核对、Manifest/Metadata 二进制 XML 解码、`SelectToSpeakService` / `AccessibilityGlobals` DEX 静态审计、只读 `dumpsys accessibility` 能力核对、根因分类** | **架构师审核通过；T1/T2/T3/T4 PASS；T5 根因 `A / CONFIRMED`；D1 路线暂停等待官方回复**：metadata（`res/-N.xml`，`0x7F140000` / `@org.botjs.app:xml/accessibility_service_config`）缺少 `android:canTakeScreenshot="true"`；`SelectToSpeakService.onServiceConnected()` 仅修改 `AccessibilityServiceInfo.flags`（bits 2/4）并调用 `setServiceInfo()`，不修改 capabilities；明文 DEX 仅 1 处 `setServiceInfo` 与 1 处 `takeScreenshot`（`AccessibilityGlobals$b`）；运行时 Bot.js `capabilities=41 (0x29)` 不含 128、AutoJs6 `169 (0xA9)` 含 128，静态/运行时一致；截图调用 0 次、MCP 0 次、无设置修改/无重启/无安装；D1 仍不可用，Phase 2B.2 继续 BLOCKED，Phase 2C 不进入** | `reports/phase-2b-2-3-5-accessibility-capability-static-audit.md`、`tests/screen_provider/accessibility_screenshot_audit/capability_static_audit/` |
| **Phase 2B.2.4** | **MediaProjection 原生生命周期上游缺陷报告：复核 2B.2.1/2B.2.2 报告、DEX 静态证据、只读设备快照与 T5 pending 证据，整理缺陷 A（VirtualDisplay 未保存/未释放）与缺陷 B（`nextImage()` 无法可靠取消）的官方修复需求** | **上游报告准备完成；未修改正式代码、未执行设备实验**：新增完整报告与 `tests/screen_provider/native_lifecycle_audit/upstream_report/README.md`；事实/推断/建议/未确认分开标记；缺陷 A 与 B 分别列修复需求和验收标准；未调用 MediaProjection/ScreenCapturer/MCP、未新增 VirtualDisplay、未改 APK/设置；Phase 2B.2 资源管理继续 BLOCKED，Phase 2C NOT APPROVED，D1 继续暂停等待官方回复 | `reports/phase-2b-2-4-media-projection-native-lifecycle-remediation.md`、`tests/screen_provider/native_lifecycle_audit/upstream_report/README.md` |
| **Phase 2B.3.1** | **Bot.js 1.0.4 Node 输入动作 API 静态审计：APK 身份、Node/Rhino API 索引、内置模块源码、类型声明、明文 DEX 调用链** | **架构师最终审核 PASS（补正提交 `07013a6`）**：`accessibility` 为公开主通道，手势 Promise 只有 resolve；`shell` helper 有静态 root/`ShizukuShell.exec()` 兼容问题；`root_automator2` 原生实现/权限 `UNKNOWN`；内部 `org.botjs.api.core.accessibility.Accessibility` 非公开模块；所有输入 API `RUNTIME_TESTED=NOT_TESTED`；未执行输入、未改正式代码/APK/设备 | `reports/phase-2b-3-1-input-actions-api-audit.md`、`tests/actions_api_audit/` |
| **Phase 2B.3.2** | **Actions 模块接口设计与实现：统一接口、屏幕像素/边界策略、延迟加载 accessibility 后端、单队列串行与超时生命周期、错误分类、日志/诊断、fake backend 本地单测** | **初版审核：核心队列保护通过；5 项补正要求已由 2B.3.2.1 完成，等待最终验收**：in-flight 调用方超时后 `inFlight` 不释放、`blockedByPending=true`；底层 Promise 未 settle 前绝不下发下一条动作；迟到 resolve/false/reject 记录后释放队列且无 unhandledRejection；queued 超时可安全移除；`platform/actions.js` 未接入 `main.node.js`，Phase 2B.2 继续 BLOCKED、Phase 2C NOT APPROVED、D1 暂停 | `reports/phase-2b-3-2-actions-module.md`、`platform/actions.js`、`tests/actions/` |
| **Phase 2B.3.2.1** | **Actions 定点补正：生命周期状态字段、BACKEND_BUSY/STUCK 诊断、无障碍权限/服务不可用错误分类、timedOutAt 修正、Node.js 16.14.0 实际单测** | **初版 103/103 PASS（Node v16.14.0）；补充 2B.3.2.2 后 107/107 PASS；设备输入 NOT TESTED，等待最终验收**：`underlyingSettled`/`cancelRequested=false`/`cancelConfirmed=false`；`stuckThresholdMs` 默认 30000，仅诊断不自动释放队列；`ACTIONS_PERMISSION_DENIED` 仅对可靠模式分类并保留原始 cause；`timedOutAt` 固定为实际超时 epoch 转 ISO；未改正式入口/APK/设备，未接入 `main.node.js` | `reports/phase-2b-3-2-1-actions-correction.md`、`platform/actions.js`、`tests/actions/` |
| **Phase 2B.3.2.2** | **`getStatus()` 顶层 `underlyingSettled` 单字段补正** | **本地 107/107 PASS（Node v16.14.0，0 failed / 0 unhandledRejection）；设备输入 NOT TESTED，等待架构师最终验收**：仅新增顶层 `underlyingSettled: inFlight ? false : null` 并补 4 项状态一致性检查；未重构队列/超时/诊断/权限分类，未接入 `main.node.js` | `reports/phase-2b-3-2-2-status-field-correction.md`、`platform/actions.js`、`tests/actions/` |
| **Phase 2B.3.6.2** | **Actions Click Completion Semantics & Diagnostics Correction：结果语义分层、诊断三态展示修复、fake 单测** | **本地 127/127 PASS（Node v16.14.0，0 failed / 0 unhandledRejection）；设备输入 NOT TESTED，等待架构师独立审核**：新增 `backendCompletionStatus` 与 `targetEffectStatus`（始终 `TARGET_EFFECT_UNVERIFIED`），保留 `ok`/`result`/`succeeded` 兼容语义说明；`targetEffectConfirmed` 始终 0；诊断 helper 修复 null/undefined/对象三态；Phase 2B.3.6 首次/retry1 仍 FAIL、根因 UNKNOWN、未恢复任何设备输入权限；未接入 `main.node.js` | `reports/phase-2b-3-6-2-actions-result-semantics.md`、`tests/actions/API_RESULT_SEMANTICS.md`、`platform/actions.js`、`tests/actions/` |

## 环境

- MuMu 模拟器（`127.0.0.1:16384`）
- Bot.js 1.0.4 · Node.js v16.14.0 · V8 9.4（Phase 2B.1 实测；Phase 2B.3.2.2 本地单测已用官方 Node.js 16.14.0 实测；本机另有 Node v22）
- Android 12 / SDK 32 · 720×1280 竖屏 · density 2 / 320 dpi
- 当前显示刷新率：15.000001 FPS（`dumpsys display` 的 `mActiveSfDisplayMode`；仅本机当前设置，不写死在代码中）
- 设备工作目录：`/storage/emulated/0/botjs/mcp/MiniGameBot`（Bot.js AI 工作区 `*.node.js` 入口规则）

## 目录结构

```
MiniGameBot/
├── main.node.js                 # Phase 1 统一入口（冻结；尚未接入 Screen Provider）
├── core/
│   ├── logger.js                # 分级日志 + 单文件轮转（1 份备份）
│   ├── config.js                # JSON 配置加载（明确错误码）
│   └── utils.js                 # sleep / isObject / isFunction / clamp / safeJoin
├── platform/
│   ├── device.js                # 设备信息（每次新鲜读取）+ 方向纯函数
│   ├── capabilities.js          # 运行时能力探测（只读；Phase 2B.1 仅更新 media_projection 说明/证据，不调用 MediaProjection）
│   ├── screen-provider.js       # 正式 Screen Provider（Phase 2B.2 帧流/并发 stop；尚未接入 main.node.js）
│   └── actions.js               # Phase 2B.3.2 Actions 接口设计与本地实现；2B.3.2.1/2B.3.2.2 补正（生命周期/诊断/权限分类/顶层字段；尚未接入 main.node.js，未设备实测）
├── config/
│   └── default.json
├── logs/                        # 运行日志（*.log 不入库）+ last-startup.json 启动快照
├── tests/
│   ├── lib/harness.js
│   ├── t_utils.node.js / t_config.node.js / t_logger.node.js
│   ├── t_device.node.js / t_capabilities.node.js / t_main.node.js
│   ├── manual_landscape_probe.node.js
│   ├── out/                     # Phase 1 设备回归结果 JSON（证据）
│   ├── actions/                 # Phase 2B.3.2 / 2B.3.2.1 / 2B.3.2.2 Actions 本地逻辑单测（fake backend/fake screen；不执行设备输入）
│   │   ├── README.md
│   │   ├── unit.node.js
│   │   └── out/phase2b3_2_unit.result.json
│   └── screen_provider/         # 正式 Provider 测试（Phase 2B.1 + 2B.2）
│       ├── README.md
│       ├── unit.node.js         # Phase 2B.1 本地注入替身单测（46/46，不替代真机）
│       ├── phase2b2_unit.node.js # Phase 2B.2 本地注入替身单测（45/45，不替代真机）
│       ├── lib/device-kit.js
│       ├── lib/phase2b2-kit.js  # Phase 2B.2 设备测试辅助（统计/忙等/像素指纹）
│       ├── t1_normal.node.js … t8_continuous.node.js        # Phase 2B.1 历史测试（保留）
│       ├── t1_new_frames.node.js … t9_15fps_observation.node.js # Phase 2B.2 T1–T9
│       ├── probes/              # ScreenCapturer API / nextImage 诊断探测脚本
│       ├── resource_audit/      # Phase 2B.2.1 资源生命周期专项审计
│       ├── native_lifecycle_audit/ # Phase 2B.2.2 Bot.js 1.0.4 原生生命周期只读审计
│       │   └── upstream_report/ # Phase 2B.2.4 上游缺陷报告准备（仅 README，无 APK/DEX/PNG）
│       ├── accessibility_screenshot_audit/ # Phase 2B.2.3 方案 D1 可行性审计（T1–T6 脚本与 run1–run3 证据）
│       │   ├── binding_diagnostic/ # Phase 2B.2.3.1 无障碍服务绑定只读诊断（脚本 + evidence/run1）
│       │   ├── recovery_verification/ # Phase 2B.2.3.2 服务恢复后只读验证（脚本 + evidence/run1）
│       │   ├── d1_single_frame/ # Phase 2B.2.3.3 D1 单帧最小验证（T0/T1/T2 脚本 + evidence/run1、首次只读尝试归档；T2 未运行）
│       │   ├── d1_single_frame_module_api/ # Phase 2B.2.3.4 D1 模块级单帧验证（T1/T2 脚本 + run1；唯一一次调用 reject）
│       │   └── capability_static_audit/ # Phase 2B.2.3.5 Bot.js 截图能力 APK 静态审计（脚本 + run1 解码 XML/DEX/运行态证据）
│       └── out/                 # 真机结果 JSON/日志 + 历史 attempt + regression_*；PNG/临时文件排除
├── experiments/
│   └── node-media-projection/   # Phase 2A / 2A.1 独立实验区（不接入正式入口）
│       ├── README.md
│       └── results/             # 实验 JSON/日志证据；真实截图 *.png 本地保留且排除
└── reports/
    ├── phase-1-core-skeleton.md
    ├── phase-2a-node-media-projection.md   # Phase 2A + §12 Phase 2A.1 补测结果
    ├── phase-2b-1-screen-provider.md       # Phase 2B.1 正式 Screen Provider 报告
    ├── phase-2b-2-frame-stream.md          # Phase 2B.2 帧流/时间管理报告
    ├── phase-2b-2-1-resource-lifecycle-audit.md # Phase 2B.2.1 资源生命周期审计
    ├── phase-2b-2-2-botjs-native-lifecycle.md   # Phase 2B.2.2 原生生命周期只读调查
    ├── phase-2b-2-3-accessibility-screenshot-audit.md # Phase 2B.2.3 方案 D1 可行性审计
    ├── phase-2b-2-3-1-accessibility-binding-diagnostic.md # Phase 2B.2.3.1 无障碍服务绑定只读诊断
    ├── phase-2b-2-3-2-recovery-verification.md # Phase 2B.2.3.2 服务恢复后只读验证
    ├── phase-2b-2-3-3-d1-single-frame.md # Phase 2B.2.3.3 D1 单帧最小验证（架构师 PASS；T2 未执行）
    ├── phase-2b-2-3-4-d1-module-api-single-frame.md # Phase 2B.2.3.4 D1 模块级单帧验证（T2 调用 1 次 reject，FAIL）
    ├── phase-2b-2-3-5-accessibility-capability-static-audit.md # Phase 2B.2.3.5 截图能力 APK 静态审计（根因 A / CONFIRMED）
    ├── phase-2b-2-4-media-projection-native-lifecycle-remediation.md # Phase 2B.2.4 MediaProjection 原生生命周期上游缺陷报告
    ├── phase-2b-3-1-input-actions-api-audit.md # Phase 2B.3.1 输入动作 API 静态审计
    ├── phase-2b-3-2-actions-module.md # Phase 2B.3.2 Actions 模块接口设计与实现
    ├── phase-2b-3-2-1-actions-correction.md # Phase 2B.3.2.1 Actions 补正（生命周期/诊断/权限分类/Node 16 实测）
    └── phase-2b-3-2-2-status-field-correction.md # Phase 2B.3.2.2 getStatus 顶层 underlyingSettled 单字段补正
```

## 运行与复现

### Phase 1 基线（已冻结）

1. 推送代码到设备（项目根 `D:\MiniGameBot` 对应设备 `/storage/emulated/0/botjs/mcp/MiniGameBot`）：

```powershell
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
$dev = '127.0.0.1:16384'
$dst = '/storage/emulated/0/botjs/mcp/MiniGameBot'
& $adb -s $dev push D:\MiniGameBot\main.node.js "$dst/main.node.js"
& $adb -s $dev push D:\MiniGameBot\core\. "$dst/core/"
& $adb -s $dev push D:\MiniGameBot\platform\. "$dst/platform/"
& $adb -s $dev push D:\MiniGameBot\config\. "$dst/config/"
& $adb -s $dev push D:\MiniGameBot\tests\. "$dst/tests/"
```

2. 通过 Bot.js MCP 运行主入口（`engines.run_file`，`engine=node`）：

```
path = /storage/emulated/0/botjs/mcp/MiniGameBot/main.node.js
timeoutMs = 30000
```

预期：返回 `status=finished`，设备日志 `logs/minigamebot.log` 与启动快照 `logs/last-startup.json` 落盘。

3. 运行 Phase 1 测试：对 `tests/t_utils.node.js`、`t_config.node.js`、`t_logger.node.js`、`t_device.node.js`、`t_capabilities.node.js`、`t_main.node.js` 逐个执行 `engines.run_file`，结果写入 `tests/out/<name>.result.json`。Phase 2B.1 更新 `capabilities.media_projection` 说明后已回归 `t_capabilities`（52/52 PASS）与 `t_main`（16/16 PASS）。

### Phase 2B.1 — 正式 Screen Provider 测试

- 本地单测：`node D:\MiniGameBot\tests\screen_provider\unit.node.js`（46/46 PASS，仅用于逻辑验证，不能替代真机）。
- 设备测试：同步 `platform/screen-provider.js` 与 `tests/screen_provider/`，通过 Bot.js MCP `engines.run_file` 逐个运行 T1–T8。详细步骤、T4 宿主人工关闭弹窗编排、历史失败尝试见 [`tests/screen_provider/README.md`](tests/screen_provider/README.md)。
- 结果位置：`tests/screen_provider/out/*.result.json` 与 `*.progress.log`。最终 T1–T8 全部 PASS；每次脚本结束均确认 MCP `engines.list count=0`（引擎正常退出）。

### Phase 2B.2 — 帧流、计时与资源管理测试

- 本地单测：`node tests\screen_provider\phase2b2_unit.node.js`（45/45 PASS，注入替身；不能替代真机）；Phase 2B.1 原单测仍为 46/46 PASS（`regression_unit.result.json`）。
- 真机 T1–T9：`tests/screen_provider/t1_new_frames.node.js` … `t9_15fps_observation.node.js`，通过 Bot.js MCP `engines.run_file` 逐个执行；结果 JSON/日志在 `tests/screen_provider/out/`。T1–T9 全部 PASS（其中 T5 观察到底层 `nextImage()` 在 stop 后仍保持 pending，宿主用 `engines.stop` 回收了该测试引擎，详见 Phase 2B.2 报告）。
- 回归：Phase 2B.1 原 T1–T8 全部重跑 PASS（结果复制为 `out/regression_t*.result.json`，原 Phase 2B.1 证据文件保留）；Phase 1 `t_capabilities` 52/52 PASS、`t_main` 16/16 PASS（`tests/out/regression_t_capabilities.result.json`、`regression_t_main.result.json`）。
- 已知运行时观察（Phase 2B.2.1 审计确认）：T5 中 `stop()` 发生时若 `nextImage()` 仍 pending，Provider 不宣称取消成功，宿主引擎可能因该原生 Promise 未决而保持运行；`dumpsys display` 观察到 `org.autojs.screen_capture` 虚拟显示条目随每次会话累计且 `stop()` / 引擎退出后不释放（每会话 +1；进程死亡后系统一次性清理）。资源管理验收为 **BLOCKED**，详见 [`reports/phase-2b-2-1-resource-lifecycle-audit.md`](reports/phase-2b-2-1-resource-lifecycle-audit.md)，不据此进入 Phase 2C。

### Phase 2B.3.2 / 2B.3.2.1 / 2B.3.2.2 — Actions 本地单测（无设备输入）

- 单测：`tests/actions/unit.node.js`，仅使用 fake backend / fake screen，不加载真实 `accessibility` / `device`，不执行设备输入。
- 目标运行时实测命令（官方 Node.js 16.14.0 便携包放在仓库外；不提交二进制）：

```powershell
Set-Location D:\MiniGameBot
& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\unit.node.js
```

- 本次实测结果（Phase 2B.3.6.2）：**127/127 PASS，0 failed，0 unhandledRejection**（Node v16.14.0 / V8 9.4.146.24-node.20 / win32 x64；结果 JSON `tests/actions/out/phase2b3_6_2_unit.result.json` 含 `runtime` 字段）；Phase 2B.3.2.2 历史结果 `tests/actions/out/phase2b3_2_unit.result.json`（107/107）保留作历史证据。覆盖范围与边界见 [`tests/actions/README.md`](tests/actions/README.md)、[`tests/actions/API_RESULT_SEMANTICS.md`](tests/actions/API_RESULT_SEMANTICS.md) 和阶段报告。
- 注意：此单测通过不代表设备输入实测通过；真实无障碍手势回调/权限/Android duration 边界仍为 `NOT_TESTED` / `UNKNOWN`，设备输入实测 `NOT APPROVED`。

### Phase 2B.2.3 — Accessibility Screenshot 后端可行性验证（D1）

- 运行命令（宿主机 PowerShell，完整说明见 [`tests/screen_provider/accessibility_screenshot_audit/README.md`](tests/screen_provider/accessibility_screenshot_audit/README.md)）：

```powershell
Set-Location D:\MiniGameBot
& .\tests\screen_provider\accessibility_screenshot_audit\t4_resource_comparison.ps1 -RunName run1
& .\tests\screen_provider\accessibility_screenshot_audit\t4_resource_comparison.ps1 -RunName run2
& .\tests\screen_provider\accessibility_screenshot_audit\t4_resource_comparison.ps1 -RunName run3
```

- 2026-12-28 三次独立运行结果：当前 Bot.js Node 运行时 `accessibility.accessibility.enabled=false`、`accessibility.accessibility.service=null`，T1/T2/T3/T5 均在只读预检报告 `BLOCKED` 且未调用截图；T5 只读识别与 BLOCKED 报告子项 PASS；T4 阻断控制运行前后及 0/5/30 秒 VirtualDisplay 均为 11 个、ID `40..50` 不变（D1 效应 NOT TESTED）；T6 三次运行 12 个脚本全部 `finished` 自然退出、无人工停止、无 `stopAll`/杀进程。详细结果与分类见 [`reports/phase-2b-2-3-accessibility-screenshot-audit.md`](reports/phase-2b-2-3-accessibility-screenshot-audit.md)。（旧预检读取 namespace 字段有误；正确实例读取见 Phase 2B.2.3.1。）

### Phase 2B.2.3.1 — Accessibility Service Binding 只读诊断

- 目录：`tests/screen_provider/accessibility_screenshot_audit/binding_diagnostic/`（说明见该目录 `README.md`）。
- 命令（T1 静态审计；T2/T3 宿主只读采集，使用现有 `D:\botjs\verify\mcp.ps1`，不得打印/提交 token）：

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\binding_diagnostic
python .\audit_accessibility_binding.py --apk D:\botjs\audit\org.botjs.app-1.0.4-base.apk --out .\evidence\t1_apk_binding_audit.json
& .\run_binding_diagnostic.ps1 -RunName run1
```

- 2026-12-28 只读诊断结果：APK 静态证据确认 Bot.js 包声明了 `SelectToSpeakService`（进程 `:script`，`BIND_ACCESSIBILITY_SERVICE`），但系统 `enabled_accessibility_services` / `dumpsys accessibility` 的 Enabled 与 Bound 仅含 AutoJs6 的 `AccessibilityServiceUsher`；Bot.js MCP `accessibility status` 前后均为 `state=disabled, systemEnabled=false`（注：按架构师审核意见，`systemEnabled` 不能直接等同 Android 全局无障碍开关，也不作为 Bot.js 服务 disabled 的独立证据；以 settings + dumpsys 为准）。Node 运行时（PID 14790，`org.botjs.app:script`，executionId=21）读取 `require('accessibility').accessibility` 实例得 `enabled=false`、`service=null`；namespace 的 `enabled/service` 为 `undefined`（复现并更正 Phase 2B.2.3 的读取错误）。T2 在 1706 ms 自然退出；未调用截图/服务开关/`clearCache`/`requiresService`/`engines.stop`/杀进程，未改设置；T4 NOT TESTED；T5 仅评估不执行。详见 [`reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md`](reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md)。

### Phase 2B.2.3.2 — Accessibility Service 恢复后只读验证

- 目录：`tests/screen_provider/accessibility_screenshot_audit/recovery_verification/`（说明见该目录 `README.md`）。
- 命令（单次只读验证；使用现有 `D:\botjs\verify\mcp.ps1`，不得打印/提交 token）：

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\recovery_verification
& .\run_recovery_verification.ps1 -RunName run1
```

- 2026-12-28 结果：用户手动启用 Bot.js 无障碍服务后，`accessibility_enabled=1`，`enabled_accessibility_services` 与 `dumpsys accessibility` 的 Enabled/Bound 同时包含 Bot.js `SelectToSpeakService` 与 AutoJs6 `AccessibilityServiceUsher`（运行前后一致）；ActivityManager 有对应活动 ConnectionRecord/ServiceRecord（PID 14790 / 5759）。本次新 `executionId=22`（非历史 21，同进程 PID 14790）读取 `accessibility.accessibility.enabled=true`、`service` 非 null（`typeof object`、`[object Object]`，未枚举/未调用 service 方法；`android.os.Process.myPid()` 当前公开环境不支持，PID 用 `process.pid` 对照）；`myEngine.id=22` 与 executionId 一致；脚本 596 ms 自然结束，MCP `status=finished`、`durationMs=1594`，`engines.list` 前后均 `count=0`，无人工停止；未截图、未调用恢复 API、未改设置/服务/进程。本阶段已获架构师独立审核 **PASS**；D1 截图能力当时仍 BLOCKED / NOT TESTED，Phase 2B.2 资源管理仍 BLOCKED，未进入 Phase 2C。详见 [`reports/phase-2b-2-3-2-recovery-verification.md`](reports/phase-2b-2-3-2-recovery-verification.md)。

### Phase 2B.2.3.3 — D1 单帧 Accessibility Screenshot 最小验证

- 目录：`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame/`（说明见该目录 `README.md`）。
- 先运行 T0（宿主静态审计，只读临时解压资产与 DEX 证据）：

```powershell
Set-Location D:\MiniGameBot
node .\tests\screen_provider\accessibility_screenshot_audit\d1_single_frame\t0_static_audit.js
```

- 再运行 T1（含门禁；只有 T1 的 `enabled===true`、`service!==null`、`typeof accessibilityInstance.takeScreenshot==='function'` 全部成立才会 push/运行 T2 一次；本阶段因第三项为 `undefined` 而阻断，T2 未运行）：

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\d1_single_frame
& .\run_d1_single_frame.ps1 -RunName run1
```

- 2026-12-28 结果：T0 静态审计 **PASS**（12 项检查全过；`accessibility.js:823-836` 的 `takeScreenshot` 是模块级 async 函数、`exports.takeScreenshot`；DEX 经 `AccessibilityService.takeScreenshot` + `Bitmap.wrapHardwareBuffer` + `V8Promise`；`image.js` 公开 `.width/.height`、`writeImageSync(..., ".png", 100)`、`readImageSync()`、`Image.recycle()`；`AccessibilityImpl` 实例无 `takeScreenshot`）。T1 只读预检（最终 `executionId=24`，另首次只读 `executionId=23` 因解析修正归档于 `evidence/run1_initial_attempt_exec23/`）实测 `accessibility.accessibility.enabled=true`、`service` 非 null，但 **`typeof accessibilityInstance.takeScreenshot === "undefined"`**（`typeof accessibilityModule.takeScreenshot === "function"`，未调用），按任务书标记 **BLOCKED** 且门禁拒绝 T2；**唯一一次 `accessibilityInstance.takeScreenshot()` 调用未执行（0 次）**，图像有效性 / PNG 保存 / `image.readImageSync()` 复读 / SHA-256 / 运行时释放全部 NOT TESTED。宿主只读 ADB 证据：`accessibility_enabled=1`，Enabled/Bound 同时包含 Bot.js 与 AutoJs6，VirtualDisplay 11 个 ID `40..50` 与 PID（14790/2496/5759）未变，`engines.list` 前后 0；T1 脚本以应用 uid 10052 运行，进程内 `settings/dumpsys` 被拒并如实记为 `permissionDenied/parsed=false`，系统状态以宿主 ADB 只读快照为准。T1 自然退出（MCP `finished`、1685 ms、无 hang/无人工停止），PID 14790 与宿主一致，`myEngine.id=24` 与 executionId 一致。未修改正式 Provider/main/device/APK/MCP，未截图，未用 ADB 改设置或 screencap，未提交 PNG。详见 [`reports/phase-2b-2-3-3-d1-single-frame.md`](reports/phase-2b-2-3-3-d1-single-frame.md)。**该阶段报告与交付已获架构师独立审核 PASS；T2 仍 NOT TESTED，D1 仍 BLOCKED/NOT TESTED。**

### Phase 2B.2.3.4 — D1 模块级 Accessibility Screenshot 单帧验证

- 目录：`tests/screen_provider/accessibility_screenshot_audit/d1_single_frame_module_api/`（说明见该目录 `README.md`）。
- 运行方式（先核对设备 Bot.js 版本/APK 哈希；T1 PASS 才会运行 T2 一次）：

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\d1_single_frame_module_api
& .\run_module_api_single_frame.ps1 -RunName run1
```

- 2026-12-28 结果：**T0 版本确认 PASS；T1 PASS；T2 FAIL（唯一一次调用已执行，Promise reject）**。
  - T0：复用 `d1_single_frame/evidence/run1/t0_static_audit.json`（SHA-256 `accd0ade...`）；实时确认 Bot.js `1.0.4` / versionCode `10004`、APK size `199,859,307` bytes、SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`，与上一阶段 T0 一致。
  - T1（`executionId=25`，PID `14790`，`myEngine.id=25`，`durationMs=1632`，自然退出）：`enabled=true`、`service` 非 null、`typeof accessibilityModule.takeScreenshot="function"`、`typeof imageModule.writeImageSync="function"`、`typeof imageModule.readImageSync="function"`、动态屏幕 `720×1280` portrait；`preconditions.allPassed=true`，门禁 `t2Allowed=true`；`engines.list` 前后 0。
  - T2（`executionId=26`，PID `14790`，`myEngineId=26`，MCP 原始 `durationMs=1407`，自然退出）：唯一一次 `accessibilityModule.takeScreenshot()` 调用（`callCount=1`；`callStartedAt=2026-12-28T11:42:35.602Z`，`callFinishedAt=11:42:35.664Z`，耗时 62 ms；返回 Promise）在 62 ms 后 **reject**：`java.lang.SecurityException: Services don't have the capability of taking the screenshot.`。无图像对象返回，图像有效性/PNG 保存/PNG 复读/SHA-256/运行时 `recycle()` 全部 **NOT TESTED**；无第二次调用/无重试；设备 `out/` 仅两个结果 JSON，无 PNG/pending。
  - T3：`after_t1` vs `after_t2`：VirtualDisplay 11 个 ID `40..50`、PID `2496/2778/2815/5759/14790`、`engines` 0→0、无障碍 Enabled/Bound 状态全部不变，`dumpsys accessibility` 无差异（仅记录事实，不推断因果，无清理）；Bot.js Bound 服务 `capabilities=41`（未包含 Android `CAPABILITY_CAN_TAKE_SCREENSHOT` 能力位 128，与 SecurityException 一致；未修改任何能力/APK/设置）。
  - 未修改正式代码/APK/MCP/设置/服务，未使用 MediaProjection/ADB screencap，未提交 PNG。D1 单帧技术验证未通过（T2 FAIL）；Phase 2B.2 资源管理继续 BLOCKED，Phase 2C 不进入。详见 [`reports/phase-2b-2-3-4-d1-module-api-single-frame.md`](reports/phase-2b-2-3-4-d1-module-api-single-frame.md)。

### Phase 2B.2.3.5 — Bot.js Accessibility Screenshot Capability APK 静态审计

- 目录：`tests/screen_provider/accessibility_screenshot_audit/capability_static_audit/`（说明见该目录 `README.md`）。
- 运行方式（纯只读；不调用任何截图 API）：

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\capability_static_audit
& .\audit_capability.ps1 -RunName run1
```

- 2026-12-28 结果：**T1/T2/T3/T4 PASS；T5 根因分类 `A / CONFIRMED`；截图 API 调用 0 次**。
  - T1：设备安装包与本地副本均为 `org.botjs.app`、versionName `1.0.4`、versionCode `10004`、APK `199,859,307` bytes、SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`，与 Phase 2B.2.3.4 一致；Android 12 / SDK 32。
  - T2：`AXMLPrinter` 解码 Manifest 与 metadata XML（资源 `0x7F140000` / `@org.botjs.app:xml/accessibility_service_config` / APK 内 `res/-N.xml`）确认唯一 Accessibility Service `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` 的 metadata **缺少 `android:canTakeScreenshot="true"`**；`canRetrieveWindowContent`/`canRequestEnhancedWebAccessibility`/`canRequestFilterKeyEvents`/`canPerformGestures` 为 `true`。
  - T3：`classes3.dex` `SelectToSpeakService.onServiceConnected()` 调用 `getServiceInfo()`，仅读写 `AccessibilityServiceInfo.flags`（bits 2/4）后调用 `setServiceInfo()`，不读写 capabilities、不调用 `setCapabilities`、不引用 `takeScreenshot`/`canTakeScreenshot`；全局明文 DEX 仅 1 处 `setServiceInfo` 与 1 处 `takeScreenshot`（`classes6.dex` `AccessibilityGlobals$b.invokeSuspend` → `AccessibilityService.takeScreenshot(I, Executor, TakeScreenshotCallback)`）；JS 模块 `accessibility.js:823-836` 的模块级 `takeScreenshot` 经 `AccessibilityGlobals.getService()` 取得绑定服务后走该路径。
  - T4：`accessibility_enabled=1`；Enabled/Bound 同时包含 Bot.js 与 AutoJs6；Bot.js Bound `capabilities=41 (0x29)` 不含 128，AutoJs6 `capabilities=169 (0xA9)` 含 128；静态 metadata 与运行时截图能力位一致；APK 审计期间未变化。
  - T5：**根因 `A / CONFIRMED`**（metadata 缺少 `android:canTakeScreenshot="true"`）；B/C/D 排除说明见报告 §7。限制：父类 `com.stardust.view.accessibility.AccessibilityService` 不在明文 DEX，`assets/baiduprotect*.jar` 为加密保护载荷，本阶段未解密；不改变 A 确认。
  - 未修改正式代码/APK/设置/服务/进程，未调用 MCP/MediaProjection/ScreenCapturer，未提交 APK/DEX/PNG；D1 仍不可用，Phase 2B.2 资源管理继续 BLOCKED，Phase 2C 不进入。详见 [`reports/phase-2b-2-3-5-accessibility-capability-static-audit.md`](reports/phase-2b-2-3-5-accessibility-capability-static-audit.md)。

### Phase 2A / 2A.1 独立实验（历史）

实验脚本不接入正式入口，均通过 Bot.js MCP `engines.run_file` 在设备上单独运行；运行前设备需已启用无障碍服务并保持 Bot.js 在前台（Android 10+ 授权要求）。详细步骤见 [`experiments/node-media-projection/README.md`](experiments/node-media-projection/README.md) 与 Phase 2A 报告 §12。

注意：`timeout-cleanup.node.js` 会故意保留一个未决授权请求并在超时后不点击；该历史实验脚本不会自行结束，必须人工关闭残留系统授权弹窗（例如 adb `input keyevent 4`）后请求才 reject、引擎退出；不要用 `engines.stopAll()` 清理。

## Phase 1 基线实跑摘要（历史，已冻结）

- `main.node.js`：审核修正后回归 `status=finished`（3629 ms；快照 `durationMs=2734`），`capabilities.ok=true`
- 设备：720×1280 portrait，density 2 / 320 dpi，model SM-A5260，Android 12 / SDK 32
- Phase 1 能力探测结果：`node_runtime / filesystem / shell_exec / root / accessibility_service = RUNTIME_TESTED`；`accessibility_actions = PERMISSION_GRANTED`（未执行动作）；`image_processing = FUNCTION_AVAILABLE`（5 个关键导出齐全，未读图）；`screenshot_root_screencap = PERMISSION_GRANTED`（前提分项全 true，未截图）
- Phase 2B.1 对 `platform/capabilities.js` 做了最小说明更新：`probeCapabilities` 仍为只读、不调用 MediaProjection，所以能力探测条目本身仍为 `NOT_TESTED`（“本探测未执行”，不谎报 flag）；`detail/evidence` 指向 `reports/phase-2b-1-screen-provider.md` 的真实设备验证结果，并明确未验证范围
- 横竖屏：`classifyOrientation(720,1280)→portrait`、`classifyOrientation(1280,720)→landscape` 纯函数 PASS；实时横屏实测仍 **NOT TESTED**（MuMu 该实例 adb 旋屏不生效）

Phase 1 完整结果、日志样例、失败记录与排障过程见 `reports/phase-1-core-skeleton.md`。

## 已验证能力清单（长期规则）

| 能力 | 状态 | 适用环境 / 说明 |
| --- | --- | --- |
| Node.js 启动（`.node.js` 入口） | 已验证 | MuMu / Bot.js 1.0.4 |
| CommonJS `require` 内置模块 | 已验证 | MuMu |
| 文件系统读写删（项目目录） | 已验证 | MuMu |
| 设备分辨率/密度/型号读取（每次新鲜读取） | 已验证 | MuMu 720×1280 竖屏 |
| `shell.exec('id')` 非 root | 已验证 | MuMu |
| `shell.checkAccess('root')` / root `id`（仅 `probeRoot=true` 时探测） | 已验证 | 已授权 root 的 MuMu |
| `probeRoot=false` 完全跳过 root 探测（`NOT_TESTED`，不伪装无 root） | 已验证（替身单测） | 所有环境（配置控制） |
| 无障碍服务状态读取（enabled/windows getter） | 已验证 | 无障碍已启用的 MuMu |
| 无障碍动作导出齐全 | 已验证 | MuMu |
| `image` 模块 5 个关键导出完整存在性检查 | 已验证（导出 + 替身单测） | MuMu / 通用 |
| 截图前提严格校验 `image.readImageSync` | 已验证（替身单测 + 真机导出齐全） | 通用 |
| Node.js MediaProjection 发起授权 + 无障碍识别弹窗 + 严格约束自动点击“立即开始” | 已验证（Phase 2A） | MuMu / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / 中文弹窗 |
| MediaProjection 同一授权会话连续读帧、PNG 保存、`image.readImageSync` 复读 | 已验证（Phase 2A 5 帧；2A.1 测试 D 60 帧；2B.1 T8 15 次 getFrame） | 仅当前 MuMu 环境 |
| 无 root 环境下 MediaProjection 授权 + 连续 5 帧（不调用 shell/root） | 已验证（Phase 2A.1 测试 A，PASS） | 仅当前 MuMu 环境 |
| 用户拒绝授权（点击“取消”）→ `ScreenCaptureRequestError` + 正常收尾 | 已验证（Phase 2A.1 测试 B；Phase 2B.1 T2 PASS） | 仅当前 MuMu 环境 |
| **正式 Screen Provider**：`createScreenProvider(options)` → `requestPermission / getFrame / consumeNextFrame / stop / getStatus / getDiagnostics` | **已完成 Phase 2B.1 核心验收 + Phase 2B.2 实现与真机验证（尚未接入 `main.node.js`）** | 仅当前 MuMu / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / 15 FPS |
| **Phase 2B.2 `consumeNextFrame(handler)` 真实新帧接口**：基于 `nextImage()`，同步 handler、thenable 拒绝、单消费者 BUSY、无队列背压、单调时钟统计 | **已验证（Phase 2B.2 T1–T4、T9 PASS；尚未接入 `main.node.js`）** | 仅当前 MuMu 环境；30/60 FPS 未验证 |
| **并发 `stop()` 单飞保护** | **已验证（Phase 2B.2 T6 PASS：3 个并发 stop 仅 1 次真实 `capturer.stop()`，三者结果一致；新会话不受影响）** | 仅当前 MuMu 环境；单测补充失败重试路径 |
| 调用方 `timeoutMs` 超时与底层 Promise 分离：超时后保持 `AUTH_PENDING`、第二次请求 `SCREEN_REQUEST_PENDING`、`stop()` 被拒绝、人工关弹窗后记录真实 reject 并恢复 | 已验证（Phase 2B.1 T4 PASS） | 仅当前 MuMu 环境；宿主通过 adb `keyevent 4` 人工关弹窗 |
| 迟到 resolve：调用方已超时但最终取得 capturer，Provider 等待首帧可用后实际 `stop()` 并回 `IDLE`，再申请授权成功 | 已验证（Phase 2B.1 T5 PASS；历史立即 stop 导致引擎不退出的问题已定位并规避） | 仅当前 MuMu 环境 |
| `stop()` 后重新授权 + 新会话读图 + 旧会话不再被使用 | 已验证（Phase 2B.1 T6 PASS；Phase 2A.1 测试 E PASS） | 仅当前 MuMu 环境 |
| `stop()` 后旧 Image 行为 | **已验证（Phase 2B.2 T7：stop 后旧 Image width/height 读为 0，PNG 写入抛 OpenCV empty mat 错误；Provider 拒绝再交付旧会话 Image；不把失效当资源释放证明）** | 借用引用；无内存副本 API |
| **授权请求长期未决时引擎自行退出** | **历史问题（Phase 2A.1 测试 C FAIL / 部分通过）；Phase 2B.1 T4 设计为调用方超时后 Provider 继续观察，系统弹窗关闭后 reject 并正常退出；未决期间引擎保持运行属预期** | 需人工处理系统弹窗；未假设存在底层取消 API |
| **nextImage() pending 期间调用 stop() 后引擎退出** | **已知风险（Phase 2B.2 T5：底层 `nextImage()` Promise 在 stop 后仍 pending，脚本逻辑 PASS 但该测试引擎未自行退出，宿主用 `engines.stop` 回收；Provider 如实返回 SESSION_CHANGED 并记录 underlyingNextImagePending=true）** | Bot.js 1.0.4 运行时限制；正式使用应避免在 consume 等待期间 stop，或接受需回收引擎 |
| 正式 Provider 接入 `main.node.js` | 未开始（仍冻结） | Phase 2B.1/2B.2 均未接入主入口 |
| Phase 2B.2 帧流/计时/资源管理 | **已实现并真机 T1–T9 PASS；等待架构师审核** | 不进入 Phase 2C / Vision / 主入口 |
| Actions（点击/长按/滑动/按键） | **Phase 2B.3.2 新增 `platform/actions.js`；Phase 2B.3.2.2 补正后本地单测 107/107 PASS（Node v16.14.0，fake backend/fake screen）；未接入 `main.node.js`，设备输入 NOT TESTED** | Phase 2C 仍 NOT APPROVED；设备输入验证需单独批准 |
| Vision / OCR / 找图找色 / Game Layer | 未开始 | 后续阶段 |
| 实时横屏读取（1280×720）与横屏授权/截图 | 未测试（NOT TESTED） | 待专项验证 |
| VMOS 兼容 | 未测试（NOT TESTED） | VMOS |
| 云手机兼容 | 未测试（NOT TESTED） | 云手机 |
| 后台 / 锁屏 / 其他 App 前台时授权 | 未测试（NOT TESTED） | 当前要求 Bot.js 在前台 |
| 30 FPS / 60 FPS 性能与帧流稳定性 | 未测试（NOT TESTED） | 当前仅 15 FPS 显示环境实测；代码无固定 FPS 假设 |
| Phase 2B.2 T9 15 FPS 环境 60 秒实测 | **已验证（843 帧 / 60014 ms ≈ 14.047 fps；平均间隔 70.878 ms，p50 66.647 ms，p95 95.512 ms，max 725.896 ms；0 超时/0 错误）** | 仅当前 MuMu 环境；不声明 30/60 FPS、横屏、VMOS、云手机 |
| 长时间稳定性与 Android 原生内存/句柄泄漏 | **资源管理 BLOCKED（Phase 2B.2.1 审计确认 VirtualDisplay 条目不释放，T5 pending 不退出；Phase 2B.2.2 确认原生释放缺陷；RSS 仅作辅助观察，不单凭 RSS 判定原生泄漏）** | 当前 MuMu 环境；需 Bot.js/Android 层修复或经架构师确认的回收方案 |
| Phase 2B.2.3 `accessibility.takeScreenshot()` 替代截图后端（D1） | **API 存在已确认（PASS）；服务实例恢复验证 PASS（Phase 2B.2.3.2）；Phase 2B.2.3.3 架构师审核 PASS（原任务书调用点错误，T2 未执行）；Phase 2B.2.3.4 模块级单帧调用 1 次 FAIL（Promise reject）；Phase 2B.2.3.5 根因 `A / CONFIRMED`（APK metadata 缺 `android:canTakeScreenshot="true"`，运行时 `capabilities=41` 无 128）**：唯一一次 `accessibilityModule.takeScreenshot()` 调用 62 ms 后 reject `java.lang.SecurityException: Services don't have the capability of taking the screenshot.`；无图像返回，图片有效性 / PNG 保存复读 / SHA-256 / 运行时释放 / 60 秒吞吐 / D1 VirtualDisplay 效应 NOT TESTED；服务失效后 Promise 行为 UNKNOWN | 当前 MuMu / Bot.js 1.0.4 / Node 16.14.0 / 15 FPS；D1 当前不可用；需 Bot.js 维护方在 metadata 补充 `android:canTakeScreenshot="true"` 并发布新 APK 后由架构师批准再验证；正式 Provider 未切换 |

## 约束

- 只用 Node.js 第二代 API（`device` / `shell` / `accessibility` / `image` / `media_projection` + Node 内置模块），CommonJS，无第三方 npm，无 Rhino / AutoJS 旧全局
- 不修改 Bot.js 系统/MCP 设置，不把 MuMu 的 root 权限当作所有设备的默认条件；MCP 仅作为开发/设备测试工具，不是运行时依赖
- Phase 1 核心（`main.node.js` / `core/` / `platform/device.js`）保持冻结：不包含正式截图、点击、找图、找色；`platform/screen-provider.js` 是正式 Screen Provider 模块（Phase 2B.1 + 2B.2），**仍未接入 `main.node.js`**；`platform/actions.js` 是 Phase 2B.3.2/2B.3.2.1 Actions 候选模块（未接入 `main.node.js`、未做设备输入实测）；`platform/capabilities.js` 仅做 MediaProjection 说明/证据的最小更新，探测本身仍不调用 MediaProjection
- Screen Provider 的安全规则：自动点击只允许在多重约束确认属于 MediaProjection 授权弹窗后执行；不使用固定坐标；不盲点“允许/确定/立即开始”；不自动点击“取消/拒绝”（T2 拒绝测试由测试侧严格校验后只点取消）；不使用 `engines.stopAll()` / 杀引擎 / `process.exit()` 处理超时
- 不操作游戏、不操作支付账户、不修改 MCP 配置
- 仓库不包含访问令牌、设备截图、个人文件；真实截图 `*.png`、临时文件与日志已 `.gitignore` 排除

## 说明

- 版本：Phase 1 Core Skeleton 0.1.0（已冻结）+ Phase 2A / 2A.1 独立实验（已验证）+ Phase 2B.1 正式 Screen Provider（核心验收通过）+ Phase 2B.2 帧流/计时（功能核心通过；资源管理 BLOCKED）+ Phase 2B.2.1–2B.2.4 资源生命周期审计与上游缺陷报告（Phase 2B.2 继续 BLOCKED）+ Phase 2B.2.3.1–2B.2.3.5 Accessibility Screenshot 审计/D1 不可用（暂停等待官方回复）+ Phase 2B.3.1 输入动作 API 静态审计（架构师 PASS）+ Phase 2B.3.2 Actions 接口设计与本地实现（初版 75/75）+ Phase 2B.3.2.1 生命周期/诊断/权限分类补正（103/103）+ Phase 2B.3.2.2 `getStatus()` 顶层 `underlyingSettled` 单字段补正（Node v16.14.0 下 107/107 本地单测，未设备实测、未接入 `main.node.js`）
- 下一步：等待架构师最终验收 Phase 2B.3.2 / 2B.3.2.1 / 2B.3.2.2；不进入设备输入实测，除非另行获得明确批准；不自行修改/重装 APK、不修改无障碍设置、不自动重试 `takeScreenshot()`、不自动进入 Phase 2C / Vision / OCR、不接入 `main.node.js`、不引入 Rhino；Phase 2B.2 资源管理继续 BLOCKED，D1 继续暂停。