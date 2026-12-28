# Phase 2B.2.1 — 资源生命周期专项审计报告

- 日期：2026-12-28
- 仓库：`D:\MiniGameBot`
- 设备：MuMu 模拟器 `emulator-5554` / Android 12 / 720×1280 竖屏 / 15 FPS / Bot.js 1.0.4 / Node.js v16.14.0
- 审计对象：`platform/screen-provider.js` 中 `MediaProjection` / `ScreenCapturer` / `VirtualDisplay` 在授权、取帧、`stop()`、引擎退出后的资源生命周期
- 本阶段约束：未修改 `platform/screen-provider.js`（设备/本地 MD5 均为 `a07088561e711137fe1d46167a8bf51e`），未接入 `main.node.js`，未进入 Phase 2C，未引入 Rhino/npm，未修改 MCP 配置，未提交 PNG/Token/`mcp.ps1`，未打包 ZIP
- 测试/证据目录：`tests/screen_provider/resource_audit/`

## 1. 结论摘要

**资源管理验收结论：BLOCKED（不通过）。**

核心事实（均有脚本、宿主机 ADB 快照、原始 `dumpsys display` 与 JSON 证据）：

1. **每次有效的 Provider 会话都会新增一个独立的系统虚拟显示条目，并且在 `stop()` 之后不释放。**
   - 初始干净基线：`DisplayDeviceInfo{"org.autojs.screen_capture"` 条目数 = **0**，`dumpsys display` 只有内置 Display 0。
   - 有效单次会话 `single_run3/4/5`：每轮分别在 ACTIVE 阶段使条目数 `3→4→5→6`，新增 Display ID 依次为 `10, 11, 12`；`stop()` 后、2 秒后、引擎退出后 0/5/30 秒条目数与 Display ID 均**保持不变**。
   - 多会话最终 `wave10_session`（从进程重启后的 0 条目基线）：10 轮全部 PASS，条目数 `0→10`，新增 Display ID `40..49`；引擎自然退出后 0/5/30 秒仍为 10 条（`0,40..49`）。
2. **Provider 自身在 `stop()` 后引用已清空，没有发现 Provider 持有旧 session/capturer/Image 的证据。**
   - 每轮 `getStatus()` 为 `IDLE`、`hasCapturer=false`、`sessionId=null`、`stopInProgress=false`、`frameBusy=false`；
   - `inspectProviderReferences()` 检查 `_session/_capturer/_sessionId/_stopOperation/_frameBusy` 均为空；
   - 诊断计数 `activeCapturerSessionCount=0`，`stopUnderlyingCallCount` 严格等于会话序号，`nextImageSettledAfterStopCount=0`（正常路径）。
   - 因此虚拟显示条目持续保留发生在 **Provider 引用清空之后**，指向 Bot.js `ScreenCapturer.stop()` 与/或 Android DisplayManager/VirtualDisplay 层未释放，而不是 Provider 数组/闭包持续持有 capturer。
3. **T5 pending 风险已被独立复现确认。**
   - 正常对照 `t5_normal_control`：`nextImage()` 在 `stop()` 前已 settle，`stop()` 返回 IDLE，脚本正常结束，引擎自然退出（`process exit: 0`），但条目仍从 15 增至 16（新增 Display 22）且 0/5 秒保留。
   - pending 专项 `t5_pending_control`：同一 tick 启动 `consumeNextFrame()` 与 `stop()`；`stop()` 返回成功、状态 IDLE、Provider 引用清空，`consumeNextFrame()` 以 `SCREEN_SESSION_CHANGED` 拒绝并诚实记录 `underlyingNextImagePending=true`；但 **1s/5s/30s 三个观测点 `nextImageSettledAfterStopCount` 均为 0**（底层 `nextImage()` 在 30 秒内从未 settle），脚本写结果后引擎仍保持 `running`（MCP `run_file` 45 秒后仍为 running），最终由宿主记录人工定向 `engines op=stop executionId=4` 回收。虚拟显示条目从 10 增至 11（新增 Display 50），人工回收后 0/5/30 秒仍为 11。
   - 结论：**Provider 回到 IDLE 不等于底层 `nextImage()` 等待结束，也不等于引擎可以正常退出**；不得宣称取消成功。
4. **意外进程崩溃提供了关键补充证据：虚拟显示条目随脚本进程死亡被系统一次性清理。**
   - 在累计到 32 个虚拟显示后，`org.botjs.app:script`（PID 2165）于 `11:39:19` 发生 AndroidRuntime `NullPointerException`（`SurfaceControl ... mNativeObject is null`，栈位于 `InsetsController` / `ViewRootImpl`）。
   - 进程死亡后脚本 PID 变为 14790，`dumpsys display` 的 `org.autojs.screen_capture` 条目从 32 一次性变为 **0**。
   - 说明这些系统显示条目并非永久残留，而是**绑定在应用进程/MediaProjection 生命周期上**；正常 `stop()`/引擎退出不会释放，只有进程死亡才被系统回收。这不能作为修复方案，但明确了资源归属与泄漏边界。
5. **不能仅凭 RSS 判定原生内存泄漏。** 本轮 RSS 与 Node `heapUsed/external/arrayBuffers` 数据均保留：
   - 初始基线进程复用：脚本进程 PID 2165 初始 RSS 约 189MB，探测预热后约 298MB（一次性增长，不能算入会话增量）；
   - 单次会话 `single_run3/4/5` 的 pre → post_exit 约 360→372MB、371→382MB、383→394MB（每轮约 +11–12MB 含进程复用与测试自身影响）；
   - `wave10_session` 中 10 轮 RSS 从 385MB 回落到 343MB，引擎退出后 330MB，Node heap 8–12MB、external 2–5MB、arrayBuffers 约 0.1–0.2MB；说明 RSS 受 GC/JIT/运行时波动影响，不能单独作为泄漏结论；
   - 但**虚拟显示条目每个会话单调 +1 且跨 stop/引擎退出/30 秒不消失**，是独立于 RSS 的系统级资源未释放证据。

**最终建议：** 资源管理验收保持 BLOCKED，暂缓进入 Phase 2C。需在 Bot.js `ScreenCapturer` / Android VirtualDisplay 释放路径侧修复或给出经验证的进程/显示回收方案，再由架构师复核；Provider 本轮不修改、不通过 `process.exit()`/`engines.stopAll()` 掩盖问题。

---

## 2. 环境、口径与基线

### 2.1 计数口径修正

`org.autojs.screen_capture` 每 1 个虚拟显示在 `dumpsys display` 中会出现约 5 行匹配文本（1 行 `DisplayDeviceInfo`、`mUniqueId`、`mPrimaryDisplayDevice` 及 `DisplayInfo` 等）。本报告**统一以以下两项为准**：

- `DisplayDeviceInfo{"org.autojs.screen_capture"` 条目数；
- 逻辑显示 ID 列表（`Display N:` / snapshot 的 `allDisplayIds`）。

历史 Phase 2B.2 报告中的 26/36 可能是原始 grep 行数，未沿用，也不与新口径直接比较。

### 2.2 初始干净基线（`evidence/baseline_initial/`）

- 系统刚重启约 17 分钟，MCP `engines list count=0`；
- `dumpsys display` 只有内置 Display 0；`org.autojs.screen_capture` 条目 **0**；
- `org.botjs.app:script` PID 2165 RSS 189240KB；`org.botjs.app` PID 2496 RSS 103360KB；
- 预热探测（`evidence/baseline_warm/`）：条目仍为 0，但 PID 2165 RSS 约 298188KB；`process.pid` 始终 2165，`process.uptime()` 每次脚本重置。说明 Node 脚本复用同一 Android 进程，`process.uptime()` 不能作为 Android 进程生命周期依据，探测预热造成的一次性 RSS 增长单独记录，不混入会话增量。

### 2.3 重启后的次级基线（`evidence/baseline_after_process_crash/`）

- 脚本进程崩溃重启后：PID 14790，`org.autojs.screen_capture` 条目 **0**；
- `dumpsys meminfo org.botjs.app:script`：TOTAL PSS 129897KB / TOTAL RSS 218072KB（`ps` 中 RSS 215024KB）；
- 该状态用于最终的 `wave10_session` 10 轮重跑。

### 2.4 工具与最小探测

- MCP 只使用已配对 client `probe`；未打印/落盘 token；未使用新 client `audit`（返回 `PAIRING_REQUIRED`）。
- `probe_engine_process.node.js`：PID 2165，Node v16.14.0；`child_process / shell / accessibility / app / image` 模块可用。
- `probe_shell_dumpsys.node.js`：脚本内可读 `/proc/self/status`、调用 `logcat`；但应用 uid 直接执行 `dumpsys display` 为空输出，因此系统 display 快照必须由宿主经 ADB 抓取。
- 宿主轮询握手脚本 `host/run_resource_audit.ps1`：设备脚本写 phase JSON → 宿主用 `adb shell cat` 轮询 → 在 checkpoint 抓 `dumpsys display`、`ps`、`meminfo`、`logcat` → `adb shell touch` ack → 脚本继续；MCP `run_file` 放在 PowerShell `Start-Job` 中。`probe_handshake.node.js` 自测两次 checkpoint 均 ack（778ms/933ms）。

---

## 3. 单次会话释放测试

### 3.1 有效测试 `single_run3/4/5`（每轮独立 MCP `run_file`）

| 测试 | pre 条目/ID | ACTIVE 后条目 | post_exit 0/5/30s 条目/ID | 新增 Display ID | 引擎/MCP | 脚本结果 |
|---|---|---|---|---|---|---|
| `single_run3` | 3 / `0,7,8,9` | 4 / `0,7,8,9,10` | 4 / `0,7..10` | **10** | `engines=0`，MCP `finished`，duration 8226ms | PASS |
| `single_run4` | 4 / `0,7..10` | 5 / `0,7..11` | 5 / `0,7..11` | **11** | `engines=0`，MCP `finished`，duration 7844ms | PASS |
| `single_run5` | 5 / `0,7..11` | 6 / `0,7..12` | 6 / `0,7..12` | **12** | `engines=0`，MCP `finished`，duration 7217ms | PASS |

补充观测（RSS 单位 KB，见各 `host_summary.json`）：

- `single_run3`：pre 360816 → active_after_frame 401504 → after_stop 387828 → after_stop_2s 387864 → post_exit 0/5/30s 373584/371412/372108；
- `single_run4`：pre 371668 → active 413092 → after_stop 399556 → 2s 399556 → post_exit 384320/382752/382820；
- `single_run5`：pre 383084 → active 424140 → after_stop 410548 → 2s 410564 → post_exit 395420/394244/394504；
- 每轮 `Provider` 的 `session/capturer/sessionId/stopOperation/frameBusy` 检查均为空/false，`getStatus().state=IDLE`，诊断 `stopUnderlyingCallCount` 逐轮 +1、`activeCapturerSessionCount=0`。

### 3.2 历史/失败尝试（保留，不计入有效脚本结果）

- `exploratory_first_session_after_exit/`：宿主握手修复前先跑通一次脚本，引擎退出后条目 0→1、新增 Display 7；`logcat` 见 `PlutoV8 : 85 Object(s) still exist in runtime`；证明问题早于正式单次测试存在，但不能据此归因。
- `single_run1/2`：宿主轮询 bug 导致未 ack、MCP 30s 返回 `running`，未取得脚本 result；`single_run2` 由宿主定向 `engines op=stop executionId=4` 回收并保存 `manual_recovery.json` 与 `adb_screenshot_stuck.png`。两轮期间 display 分别由 1→2（Display 8）、2→3（Display 9），退出后 0/5/30 秒均保留。仅作为历史失败/恢复证据，不作为验收 PASS。

**单次结论：** 每个 Provider 会话在 ACTIVE 阶段产生一个新的独立 Display ID（依次 7,8,9,10,11,12）；`provider.stop()` 回到 IDLE 后以及脚本引擎正常退出后 0/5/30 秒，该 VirtualDisplay/`DisplayDeviceInfo` 条目仍保留。不是仅凭 RSS 推断，而是 `dumpsys display` 的条目与 ID 重复证据。

---

## 4. 多会话释放测试（1 + 3 + 5 + 10）

### 4.1 尝试 1：`multi_session_attempt1`（原始 19 轮脚本，700ms 间隔前）

- 起始：条目 6 / IDs `0,7..12`，PID 2165 RSS 394624KB。
- 前 9 轮（wave 1+3+5）全部成功，9/9 checkpoint ack；条目 `6→15`，IDs `0,7..21`，cycle 9 after_stop RSS 440860KB。
- **cycle 10 失败**：`requestPermission` 等待 15000ms 后 `SCREEN_PERMISSION_TIMEOUT`，state=`AUTH_PENDING`，session=`screen-session-10`；cycle 11–19 因同一 pending 请求立即 `SCREEN_REQUEST_PENDING` 拒绝；脚本 `cyclesOk=9/19`，duration 33482ms，`finalIdle=false`。
- 宿主在 MCP 30s 返回 `running` 后先 ADB 截图，再定向 `engines op=stop executionId=10` 回收并记录 `manual_recovery.json`（回收后 `engines=0`，条目仍为 15）。
- 失败原因调查：`adb_screenshot_stuck.png` / `current_state.png` 确认系统 `MediaProjectionPermissionActivity` 弹窗正常显示（文案“要开始使用Bot.js录制或投射内容吗？”，按钮“立即开始”）。但此时 `probe_accessibility_after_failure.json` 读到：
  - `currentPackage = com.android.systemui`
  - `currentActivity = org.botjs.app.IlvActivity`（已过期，不是 `MediaProjectionPermissionActivity`）
  - 无障碍仍能找到正确标题与“立即开始”按钮（id `dialog_title` / `button1`，bounds `[486,783,646,879]`）。
  - Provider 的严格约束要求 `pkg=systemui && activity 匹配 MediaProjectionPermissionActivity` 才会点击，因此拒绝自动点击并最终 caller timeout。这是无障碍/系统窗口状态异常导致测试编排阻塞，不是 Provider 资源释放逻辑改变；但该轮不能算 PASS。宿主随后用 `adb shell input keyevent 4` 关闭残留弹窗并保存前后台证据。
- 退出后 0/5/30 秒条目均为 15，IDs `0,7..21`，RSS 417704/416180/415932KB；`engines=0`。

### 4.2 尝试 2：`multi_session`（增加 700ms 节奏，19 轮）

- 起始：条目 16 / IDs `0,7..22`（`t5_normal_control` 增加 1 条后），RSS 432436KB。
- 前 **16 轮连续成功**（wave 1=1、wave 3=3、wave 5=5、wave 10 前 7 轮=7），16/16 checkpoint ack；条目 `16→32`，IDs `0,7..38`；cycle 16 after_stop RSS 478004KB。
- **cycle 17 失败**：同样 15000ms 后 `SCREEN_PERMISSION_TIMEOUT`，state=`AUTH_PENDING`，session=`screen-session-17`；cycle 18–19 立即 `SCREEN_REQUEST_PENDING`；`cyclesOk=16/19`，duration 60717ms，`finalIdle=false`；日志中 cycle 17 没有 `auth_dialog_detected`，与尝试 1 同类窗口状态/无障碍问题。
- 宿主人工定向 `engines op=stop executionId=13`；退出后 0/5/30 秒条目均 32，IDs `0,7..38`，RSS 463484/461572/461444KB。
- 后续连带环境问题（保留于 `wave10_session_attempt1_foreground_IlvActivity` 与 `wave10_session_attempt2_process_crash`）：
  1. 人工回收后前台停留在 `org.botjs.app.IlvActivity`；`wave10_session` 首次独立运行时 `ensureBotjsForeground` 只校验包名为 `org.botjs.app`，未能恢复 `MainActivity`，10 轮均立刻报底层 `Start activity to request screen capture timeout (5000ms), ensure the app is in foreground!`，`cyclesOk=0/10`，未新增显示（条目仍 32）。宿主用 `am start -n org.botjs.app/.feature.workspace.MainActivity` 恢复前台并截图记录。
  2. 随后一次 `wave10_session` 运行中，PID 2165 在约 11:39:19 发生 AndroidRuntime 崩溃（`NullPointerException: Invalid Surface ... mNativeObject is null ... InsetsController/ViewRootImpl`）；`logcat -b crash` 原文保存在 `evidence/baseline_after_process_crash/crash_buffer_2165.txt`。进程死亡后脚本 PID 变为 14790，32 个虚拟显示条目被系统一次性清零到 **0**。这一崩溃不是测试预期，但客观说明虚拟显示随进程/MediaProjection 生命周期存活；不能据此把崩溃当作资源释放方案。
  3. 进程重启后无障碍代理失效：`probe_accessibility_dialog.json` 与 `probe_accessibility_after_toggle.json` 显示 `currentPackage/currentActivity/title/button` 均为 `null`（`dumpsys accessibility` 仍显示 AutoJs6 服务已绑定；切换 `accessibility_enabled` 0→1 未恢复脚本侧代理）。

### 4.3 最终 10 轮专项：`wave10_session`（PASS，但使用宿主 ADB 确认兜底）

- 起点：`baseline_after_process_crash`，条目 0，PID 14790；运行前 `pre` 快照条目 0（RSS 345688KB，含此前失败尝试预热）。
- 由于无障碍代理返回 null，Provider 自动点击不可用；宿主使用测试编排辅助 `host/run_with_dialog_assist.ps1`：仅在系统 `MediaProjectionPermissionActivity` 前台连续停留 >900ms 后，用 `adb shell input tap 566 831` 点击经无障碍 bounds 校验过的“立即开始”，逐次记录在 `evidence/wave10_session/host_dialog_assist.log.jsonl`（共 10 次，坐标 566,831）。**未修改 Provider；兜底仅用于确认系统权限弹窗。**
- 结果：`wave10_session.result.json` `summary.pass=true`，`cyclesOk=10/10`，`hostCheckpointsAcked=10/10`，`uniqueSessionIds=10`，`capturerReuseCount=0`，全部 13 项条件 true；脚本 duration 40117ms；MCP `finished`，`jobCompletedNaturally=true`，`manualStop=false`。
- 系统显示与内存：

| checkpoint | 条目数 | Display ID | PID 14790 RSS (KB) |
|---|---|---|---|
| pre | 0 | `0` | 345688 |
| cycle 1 after_stop | 1 | `0,40` | 385944 |
| cycle 2 after_stop | 2 | `0,40,41` | 355820 |
| cycle 3–9 after_stop | 3→9 | `0,40..48` | 354192→349436 |
| cycle 10 after_stop | 10 | `0,40..49` | 343120 |
| post_exit 0s | 10 | `0,40..49` | 332264 |
| post_exit 5s | 10 | `0,40..49` | 330408 |
| post_exit 30s | 10 | `0,40..49` | 330336 |

- Node 自身内存在 `cycles[].memAfterStop`：cycle1 node rss 376.4MB / heapUsed 11.83MB / external 2.5MB / arrayBuffers 0.1MB；cycle10 node rss 334.7MB / heapUsed 8.34MB / external 5MB / arrayBuffers 0.1MB；进程 `vmRssKb` 385496→342708。RSS 在这 10 轮中未单调增长，但显示条目严格 0→10 且退出后 30 秒保持 10。

### 4.4 多会话结论

- 1/3/5 轮波次在 `multi_session`（尝试 2）中连续 PASS；10 轮波次在进程重启后的独立 `wave10_session` 中 10/10 PASS。
- **原始“同一受控进程 1+3+5+10=19 轮”的两次尝试分别被 cycle 10/17 的无障碍窗口状态异常阻塞（9/19、16/19）**，且后续发生进程崩溃；因此不能声称一次 19 轮全绿。但 19 次会话（1+3+5+10）均已在独立/组合证据中观察到：**每次会话都使 `org.autojs.screen_capture` 条目 +1，且 `stop()` 与引擎退出后不释放**。
- 无障碍/前台/进程稳定性的异常已逐项保存原始证据并写入本报告，未当作通过条件掩盖。

---

## 5. T5 正常与 pending 对照

### 5.1 正常对照 `t5_normal_control`

- pre：条目 15 / IDs `0,7..21`（注：此为尝试 1 完成后、尝试 2 开始前状态）。
- `after_stop` checkpoint：条目 16 / IDs `0,7..22`；`post_exit 0s`、`5s`：条目 16，RSS 433712 / 432420KB，`engines=0`。
- 脚本 `summary.pass=true`：`authOk=true`、`frameOk=true`、`underlyingNextImageSettledBeforeStop=true`、`stopOkIdle=true`、`providerRefsClearedAfterStop=true`、`nextImageSettledAfterStopCount=0`；MCP `run_file` 正常 `finished`，引擎自然退出，logcat `process exit: 0`。
- 说明：正常先 settle 再 stop 的路径下，Provider 逻辑与引擎退出正常，但虚拟显示条目仍 +1 且退出后保留。

### 5.2 pending 专项 `t5_pending_control`

- pre：条目 10 / IDs `0,40..49`（`wave10_session` 完成后）；宿主用同一 ADB 确认兜底（1 次 tap，记录于 `evidence/t5_pending_control/host_dialog_assist.log.jsonl`）。
- 进入 ACTIVE 后同一 tick 启动 `consumeNextFrame()` 与 `stop()`：
  - `stop()` 返回 `ok=true, state=IDLE, stoppedSessionId=screen-session-1`；
  - `consumeNextFrame()` 以 `SCREEN_SESSION_CHANGED` 拒绝，`underlyingNextImagePending=true`，handler 从未执行，未交付帧；
  - 1s/5s/30s 观测：`nextImageSettledAfterStopCount` 均为 **0**，`underlyingNextImageSettledObserved=false`（实际经过 2256/5005/30001ms）；
  - Provider 状态最终 IDLE、引用清空、无 Provider 错误，脚本 `summary.pass=true`（指脚本自身对可观测状态的检查全通过，**不表示底层等待已结束**）。
- 脚本结束后：MCP `run_file` 45 秒仍返回 `status=running`（`executionId=4`）；宿主按规则先 ADB 截图（`adb_screenshot_stuck.png`，可见 Bot.js 文件界面 + “MCP 运行中”浮层，无权限弹窗），再定向 `engines op=stop executionId=4` 回收并记录 `manual_recovery.json`。
- 回收后 0/5/30 秒：条目 **11** / IDs `0,40..50`，`engines=0`。即 T5 pending 会话同样新增 1 个 Display 50 并保留。
- 源码对应：`platform/screen-provider.js` `_acquireNextImage()`（约 1355–1393 行）明确说明 `tracked` Promise 永不 reject、调用方超时不取消底层 Promise；其 `then` 闭包在底层 `raw` 未 settle 前仍引用 `session`/`capturer`，虽然 `stop()` 清空了 Provider 外部引用且 `getDiagnostics().frameStream.lastFrame` 只存标量摘要，但**底层原生等待本身未结束**，测试脚本/引擎无法靠 Provider 状态回到 IDLE 自行退出。结论：T5 风险真实存在，须作为独立运行时限制对待；Provider 未伪造取消成功是正确的，但不能据此认为资源/引擎生命周期已闭合。

---

## 6. 源码审计结论（未改动）

`platform/screen-provider.js` 审计要点：

- 构造器/会话字段（约 306–363 行）：会话对象按次创建，stop 后清空 `_session/_capturer/_sessionId`；
- `getFrame`（573–717 行）、`consumeNextFrame`（732–961 行）：同步 handler、单消费者、有界最新帧；只保存帧摘要，不保存 Image 数组；
- `stop()`（970–1122 行）：成功后清空 `_capturer/_session/_sessionId`，`finally` 清 `_stopOperation`，`stopUnderlyingCallCount` 只在真实调用底层 stop 时递增；
- `_acquireNextImage`（1355–1393 行）：正常 resolve 后 `session.nextImageInFlight=null`；pending 时 tracked Promise 闭包保留 session/capturer 直到底层 settle（T5 特例）；
- `_observeUnderlying`（1399 行起）与迟到 resolve/cleanup（1470–1584 行）：轮询 timer 在 `_stopPolling` 中停止，迟到结果按会话清理，不向旧 handler 交付；
- `getStatus/getDiagnostics`：返回标量/冻结对象，无 Image/旧 capturer 泄漏字段；
- 最终清理（约 1615–1619 行）：无额外资源持有。

**归属判断：**

| 层 | 观察到的事实 | 判定 |
|---|---|---|
| Provider（本仓库） | `stop()` 后引用清空、IDLE、诊断计数一致；正常路径无旧 Image/capturer 持有；pending nextImage 是底层原生 Promise 未决 | 未发现 Provider 自身保留旧 capturer 导致 VirtualDisplay 条目不消失的证据；T5 pending 闭包是次生现象，需与底层 ScreenCapturer 能力一并评估 |
| Bot.js `ScreenCapturer` / `MediaProjection` | 每会话真实 `capturer.stop()` 被调用（`underlyingCall=true`），但系统 `DisplayDeviceInfo{"org.autojs.screen_capture"` +1 且跨 stop/引擎退出保留；进程死亡后全部清除 | **主要怀疑对象**：`ScreenCapturer.stop()` 未释放/未触发 `VirtualDisplay.release()` 或 MediaProjection token/VirtualDisplay 仍被 Bot.js/Android 层保留；需要在 Bot.js 源码/运行时层进一步定位（本轮不修改 Bot.js） |
| Android DisplayManager/系统 | 显示条目状态均为 ON，ID/模式号递增；进程死亡后系统一次性清理 32 条 | 系统按进程/MediaProjection 生命周期管理 VirtualDisplay；不是 Provider 可在 JS 侧通过已验证 API 释放的资源（未验证 `Image.recycle()/copy()` 等私有 API，未调用） |

---

## 7. 已知限制与未验证项

- 未修改 Bot.js 源码/未做 Bot.js APK 侧逆向，`ScreenCapturer.stop()` 内部是否调用 `VirtualDisplay.release()` 的具体代码行未定位，只能依据外部行为（Provider 引用清空后条目仍保留 + 进程死亡后条目清零）归因到 Bot.js/Android 层；
- 一次 19 轮单进程全绿未取得（受无障碍 `currentActivity` 陈旧窗口与进程崩溃影响）；1/3/5 波次与 10 波次分别有 PASS 证据，失败尝试与重跑证据全部保留；
- 最终 `wave10_session` 与 `t5_pending_control` 的系统权限弹窗确认使用了宿主 ADB tap 兜底（记录在 `host_dialog_assist.log.jsonl`），因为脚本进程崩溃后无障碍代理返回 null；Provider 代码与其严格约束逻辑未被绕过或修改，测试仍真实经过系统授权、真实新帧、`stop()` 和底层 nextImage 观察；
- 未重新初始化/重启 Bot.js MCP 配置，未用 `engines.stopAll()`、`process.exit()` 或修改 MCP 设置来清理资源；仅使用宿主人工定向 `engines op=stop executionId=<id>` 回收卡住测试执行，并逐次记录 `manual_recovery.json`；
- 其他设备、Android 版本、横竖屏、VMOS、云手机未验证；本结论仅针对当前 MuMu / Android 12 / 720×1280 环境。

---

## 8. 证据索引

所有路径相对 `tests/screen_provider/resource_audit/`：

- **脚本/辅助**：`lib/resource_audit_kit.js`、`probe_engine_process.node.js`、`probe_shell_dumpsys.node.js`、`probe_handshake.node.js`、`probe_accessibility.node.js`、`single_session.node.js`、`multi_session.node.js`、`wave10_session.node.js`、`t5_normal_control.node.js`、`t5_pending_control.node.js`、`host/run_resource_audit.ps1`、`host/run_with_dialog_assist.ps1`、`.gitignore`。
- **基线**：`evidence/baseline_initial/`、`evidence/baseline_warm/`、`evidence/baseline_after_process_crash/`（含 `crash_buffer_2165.txt`、`meminfo_script.txt`、`processes.txt`、`dumpsys_display_full.txt`、`engines_list.json`、`foreground.png`）。
- **探测**：`evidence/probe_engine_process.result.json`、`probe_shell_dumpsys.result.json`、`evidence/probe_handshake/`。
- **单次**：`evidence/exploratory_first_session_after_exit/`、`evidence/single_run1/`、`single_run2/`（含 `manual_recovery.json`）、`single_run3/`、`single_run4/`、`single_run5/`（含 `single_session.result.json`、`host_summary.json`、`mcp_run_result.json`、各 checkpoint snapshot/display/meminfo）。
- **多会话尝试**：`evidence/multi_session_attempt1/`（含 `probe_accessibility_after_failure.json`、`current_state.png`、`manual_recovery.json`）、`evidence/multi_session/`（attempt2，含 `manual_recovery.json`、`adb_screenshot_stuck.png`）。
- **10 轮最终与排查**：`evidence/wave10_session/`（含 `wave10_session.result.json`、`host_summary.json`、`host_dialog_assist.log.jsonl`、`probe_accessibility_dialog.json`、`probe_accessibility_after_toggle.json`）；历史失败留档 `evidence/wave10_session_attempt1_foreground_IlvActivity/`、`wave10_session_attempt2_process_crash/`、`wave10_session_attempt3_accessibility_unavailable/`。
- **T5**：`evidence/t5_normal_control/`（`t5_normal_control.result.json`、`host_summary.json`）、`evidence/t5_pending_control/`（`t5_pending_control.result.json`、`host_summary.json`、`manual_recovery.json`、`adb_screenshot_stuck.png`、`host_dialog_assist.log.jsonl`）。

### 复现（宿主机 PowerShell，需 ADB + 已配对 MCP `probe`）

```powershell
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
# 设备同步（目录整体 push）
& $adb -s emulator-5554 push D:\MiniGameBot\platform\. /storage/emulated/0/botjs/mcp/MiniGameBot/platform/
& $adb -s emulator-5554 push D:\MiniGameBot\tests\screen_provider\. /storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/
# 单次会话（每轮独立 MCP run_file；需要无障碍可用）
& 'D:\MiniGameBot\tests\screen_provider\resource_audit\host\run_resource_audit.ps1' -ScriptName 'single_session.node.js' -RunName 'single_run_new' -RunTimeoutMs 30000 -ToolTimeoutSec 60 -CheckpointTimeoutSec 45 -PostExitDelaysSec 0,5,30
# 10 轮会话（无障碍不可用时可用宿主 ADB 确认兜底）
& 'D:\MiniGameBot\tests\screen_provider\resource_audit\host\run_with_dialog_assist.ps1' -ScriptName 'wave10_session.node.js' -RunName 'wave10_new' -RunTimeoutMs 90000 -ToolTimeoutSec 120 -CheckpointTimeoutSec 60 -PostExitDelaysSec 0,5,30
# T5 pending
& 'D:\MiniGameBot\tests\screen_provider\resource_audit\host\run_with_dialog_assist.ps1' -ScriptName 't5_pending_control.node.js' -RunName 't5_pending_new' -RunTimeoutMs 45000 -ToolTimeoutSec 75 -CheckpointTimeoutSec 60 -PostExitDelaysSec 0,5,30
```

（注意：复现前确认 Bot.js `MainActivity` 在前台、无残留系统权限弹窗；若脚本进程崩溃后无障碍代理失效，需先恢复无障碍或使用明确记录的 ADB 确认兜底；不要用 `engines.stopAll()` 或 `process.exit()` 掩盖问题。）

## 9. 提交/状态说明

- 本轮仅新增资源审计脚本、宿主编排脚本、证据与本报告，并只更新 README 的 Phase 2B.2.1 状态；未改动 `platform/screen-provider.js`、`main.node.js` 或 MCP 配置；
- 不提交任何 PNG（由 `.gitignore` 排除 `evidence/**/*.png`）或 Token/`mcp.ps1`；不生成 ZIP；不进入 Phase 2C；
- 资源管理结论仍为 **BLOCKED**，等待架构师审阅本专项审计后再决定后续修复或方案。