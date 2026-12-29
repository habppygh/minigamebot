# Phase 2B.3.6 retry1 — Single Tap Retry After Emulator Restart

## 摘要

**结果：FAIL（复现原 Phase 2B.3.6 失败）**

用户本轮明确要求再次测试上次没有成功的单击项目；原测试后模拟器曾意外退出。重启环境后，在基线 `fd2e940b8fb4004abc51ba1a3b581b78248124b4` 上执行了唯一一次 `actions.click(360, 240, { timeoutMs: 5000 })`：

- Actions API 返回 `ok=true`、`kind=tap`、`result=true`、`actionId=1`，外层耗时 236 ms，动作后队列 `BACKEND_IDLE`、`inFlight=null`、`underlyingSettled=null`、`succeeded=1`。
- 动作后 12 次只读 UI 树观察（偏移 18–2759 ms）与最终完整树（`2026-12-29T06:16:36.027Z`）全部显示 `CLICK_COUNT=0`、`lastEvent=NONE`。
- 未重试、未补点、未使用其他输入 API、未截图、未停止引擎、未修改设置或生产代码。

## 环境恢复记录

1. 模拟器重启后在线，ADB 列出 `127.0.0.1:7555` 和 `127.0.0.1:16384` 两个指向同一设备的 transport；断开重复的 `16384`，保留 `7555`。
2. 重启后宿主到设备的 `tcp:19637 -> tcp:19637` ADB forward 丢失，已重新建立；使用既有的 `probe` MCP 客户端连接成功。
3. 将测试 UI `org.minigamebot.testui/.SafetyTestActivity` 启动到前台。期间用新客户端名做一次探测触发了 Bot.js `PairingConfirmActivity`，已返回取消并重新置前测试 UI；未修改任何设置/APK/无障碍服务。
4. 正式测试前检查设备端 `platform/actions.js` 与 `platform/device.js` 哈希与基线一致（`7b0589e...` / `1c2e5e7...`）。

## 运行与结果

| 项 | 值 |
| --- | --- |
| 设备/环境 | MuMu `127.0.0.1:7555`，Android 12 / SDK 32，720×1280，density 320，portrait，ROTATION_0 |
| 运行时 | Bot.js 1.0.4，Node v16.14.0，V8 9.4.146.24-node.20，Auto.js Pro 9.3.11-0 |
| 测试 UI | `org.minigamebot.testui/.SafetyTestActivity`，全程前台 |
| 目标 | `btnClick` 唯一节点，bounds `48,184,672,296`，中心 `(360,240)`，clickable/enabled/visibleToUser=true，初始 `CLICK_COUNT=0` |
| 预检 | 宿主只读预检 PASS；设备端初始 token 63/63 PASS |
| 调用 | 唯一一次 `actions.click(360, 240, { timeoutMs: 5000 })` |
| 调用时间 | `2026-12-29T06:16:32.784Z` → `2026-12-29T06:16:33.020Z`（236 ms） |
| API 结果 | `ok=true, kind=tap, result=true, actionId=1`；`backendDurationMs≈215.030`、`totalDurationMs≈219.495` |
| API A 条件 | 24/24 PASS |
| 状态后置 | `BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`underlyingSettled=null`、`enqueued=started=succeeded=1`、其余失败/超时/迟到计数 0；`lastAction.outcome=resolved_true` |
| UI 观察 | 12 个快照偏移 18, 261, 502, 766, 1006, 1259, 1501, 1760, 2007, 2255, 2513, 2759 ms；全部 `ok=true`、`CLICK_COUNT=0`、`lastEvent=NONE` |
| 最终完整树 | `2026-12-29T06:16:36.027Z`，`CLICK_COUNT=0`、`lastEvent=NONE`，其他计数全为 0 |
| 运行状态 | 脚本 `overallStatus=FAIL`；宿主 `overallStatus=FAIL`；`mcp=finished`、`naturalExit=true`、`engine=0` |
| 测试后 | 测试 UI 仍前台；屏幕/无障碍设置未变化；ADB 仍显示 `127.0.0.1:7555 device`，模拟器未再退出 |

### 与首次 Phase 2B.3.6 对照

首次运行（2026-12-29T04:46:18Z，基线 `a061df2`）与本次 retry1 均为：

```text
Actions API ok=true / result=true / resolved_true
BACKEND_IDLE / inFlight=null
12 snapshots + final tree: CLICK_COUNT=0 / lastEvent=NONE
overall FAIL
```

不同的仅是耗时与精确时间：首次外层 323 ms / backend 290.964 ms，本次外层 236 ms / backend 215.030 ms。两次独立运行（其中本次发生在模拟器重启后的新会话）复现同一失败，排除了单次偶发或旧会话状态残留的解释。

## 解释与不变结论

结合 Phase 2B.3.6.1 静态调查：

- `accessibility.click(x,y)` 返回的 `true` 来自 `GestureResultCallback.onCompleted` 回调，不是目标 UI 点击成功确认；Actions 层没有 UI 效果确认机制。
- 因此 `result=true` 与 `CLICK_COUNT=0` 同时出现符合已确认的返回值语义。
- 为什么系统完成回调但目标 UI 未收到/处理点击，仍为 **UNKNOWN**；本次重测是行为复现，不是静态调查的替代，也未引入新的根因证据。

## 安全与范围

- 仅调用一次 `actions.click(360, 240, { timeoutMs: 5000 })`；`callCount=1`、`actionsClickInvocationCount=1`；未重试。
- 未直接调用任何 `accessibility.*` 输入方法；未使用 ADB/Shell/MCP 输入补救；无截图；无 `engines.stop`；无设置修改；无 APK/生产代码修改。
- 未生成 ZIP。
- 证据目录：`tests/actions/device_input_test/phase_2b_3_6_retry1/`
  - `README.md`、`result_summary.json`、`action_result.json`、`observation_result.json`、`post_action_ui_tree.json`、`preflight_result.json`、`action_status_before.json`、`action_status_after.json`、`SHA256SUMS.txt`
  - `evidence/run1/device_single_tap_raw.result.json`（SHA-256 `31ec648368b678dde4d0e8ef0f1dee5bcbc59b31d34c7e6cacefb400a57576d1`）
  - `evidence/run1/host_summary.json`（SHA-256 `41944c3371ea5286185a74723c45e363951d40d88d1764fe0682217f78b7401a`）
  - `evidence/build_results.js`