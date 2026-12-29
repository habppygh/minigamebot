# Phase 2B.3.6 retry1 — Single Tap Retry After Emulator Restart

## 结论

**FAIL（复现原 Phase 2B.3.6 失败；未重试、未执行任何其他输入）**

在用户本轮明确要求“再次测试刚才没有成功的项目”后，于新基线 `fd2e940b8fb4004abc51ba1a3b581b78248124b4` 上，通过未修改的 `platform/actions.js` 默认 Accessibility 后端，对测试 UI `btnClick` 中心 `(360, 240)` 执行了**唯一一次**：

```js
actions.click(360, 240, { timeoutMs: 5000 })
```

结果与 2026-12-29 首次 Phase 2B.3.6 运行一致：

- **Actions API 侧通过**：Promise 正常 resolve，`ok === true`，`kind === 'tap'`，`result === true`，`actionId === 1`，外层调用耗时 236 ms；动作后队列恢复 `BACKEND_IDLE`、`inFlight === null`、`underlyingSettled === null`，无 timeout / backend error，`succeeded === 1`。
- **UI 侧失败**：动作返回后 12 个只读 UI 树快照（实际偏移 18–2759 ms）及最终完整树（`2026-12-29T06:16:36.027Z`）全部为 `CLICK_COUNT=0`、`lastEvent=NONE`。
- 其他计数（`LONG_COUNT`、`PRESS_COUNT`、`PRESS_CANCEL_COUNT`、`STROKES`、`MULTIPTR`、`GESTURE_CANCEL_COUNT`）全程为 0；`CLICK_COUNT` 从未超过 1。

## 模拟器重启后的恢复说明

原 Phase 2B.3.6 失败后模拟器曾意外退出。本轮重测前只读检查发现：

- MuMu 模拟器已重启并在线，ADB 同时暴露 `127.0.0.1:7555` 与 `127.0.0.1:16384` 两个指向同一设备的 transport；已断开重复的 `127.0.0.1:16384`，保留 `127.0.0.1:7555`。
- 重启后宿主 `adb forward tcp:19637 tcp:19637` 丢失，已重新建立转发；Bot.js MCP 使用既有已配对的 `probe` 客户端连接成功。
- 启动测试 UI `org.minigamebot.testui/.SafetyTestActivity` 到前台；过程中首次用未配对客户端名探测时，Bot.js 弹出 `PairingConfirmActivity`，已用返回键关闭并将其恢复到后台，不影响正式预检。未修改任何设置、未重装 APK、未重启无障碍服务。
- 上述准备动作发生在正式测试脚本之外；`run_single_tap.ps1` 主机编排自身仍只做只读 ADB/MCP 检查、部署脚本和一次 `engines.run_file`，没有执行输入、截图、应用启动/切换或设置写入。

## 与首次 Phase 2B.3.6 的对比

| 项 | 首次 Phase 2B.3.6 | 本次 retry1 |
| --- | --- | --- |
| 测试时间（UTC） | 2026-12-29T04:46:18Z | 2026-12-29T06:16:32Z |
| 基线 | `a061df2` | `fd2e940` |
| Actions API | `ok=true / result=true / resolved_true` | `ok=true / result=true / resolved_true` |
| 外层调用耗时 | 323 ms | 236 ms |
| `backendDurationMs` | 290.964 ms | 215.030 ms |
| 动作后状态 | `BACKEND_IDLE`、`inFlight=null` | `BACKEND_IDLE`、`inFlight=null` |
| 观察窗口 | 12 次，30–2926 ms + 最终树 ~3062 ms | 12 次，18–2759 ms + 最终树 06:16:36.027Z |
| UI 结果 | `CLICK_COUNT=0`、`lastEvent=NONE` | `CLICK_COUNT=0`、`lastEvent=NONE` |
| 总判定 | FAIL | FAIL |

两次运行都复现“API 返回 true 但目标 UI 没有点击计数”，说明该现象不是单次偶发或原会话缓存残留；结合 Phase 2B.3.6.1 静态结论，`true` 来自 `GestureResultCallback.onCompleted`，不能证明目标 UI 点击成功。最终系统/框架层根因仍为 UNKNOWN。

## 关键检查结果

| 检查项 | 结果 | 证据 |
| --- | --- | --- |
| 宿主只读预检 | PASS | `evidence/run1/host_summary.json` |
| 设备端 63/63 初始 token 检查 | PASS | `evidence/run1/device_single_tap_raw.result.json` |
| 唯一一次 `actions.click(360,240,{timeoutMs:5000})` | 已调用 1 次 | `action_result.json`、`evidence/run1/device_single_tap_raw.result.json` |
| Actions API A 条件 | PASS（24/24 检查） | `action_result.json` |
| UI B 条件 | **FAIL** | `observation_result.json`、`post_action_ui_tree.json` |
| 其他计数保持 0 | PASS | `observation_result.json` |
| MCP 执行状态 / 自然退出 | `finished`、0 hang、`naturalExit=true` | `evidence/run1/host_summary.json` |
| 动作后前台/屏幕/无障碍设置 | 保持 PASS / 未变化 | `evidence/run1/post_*`、`host_summary.json` |
| 测试后模拟器在线 | 是，`127.0.0.1:7555` 仍连接 | 本轮操作后 `adb devices` 检查 |
| 生产代码修改 | 无 | 本地仅新增本 retry 目录和报告；`platform/` 未改 |

## 文件清单

- `device_single_tap.node.js`：设备端测试脚本（复制自 Phase 2B.3.6，仅更新阶段标签、基线提交号和注释）。
- `run_single_tap.ps1`：宿主编排脚本（复制自 Phase 2B.3.6，仅更新阶段标签、基线提交号和设备目录）。
- `preflight_result.json`、`action_status_before.json`、`action_result.json`、`action_status_after.json`、`observation_result.json`、`post_action_ui_tree.json`、`result_summary.json`：由 `evidence/build_results.js` 从原始结果生成的阶段级文件。
- `evidence/run1/`：原始设备结果、宿主摘要、MCP 运行结果、前后 ADB 只读快照等。
- `evidence/build_results.js`：本地结果汇总脚本，不接触设备。

原始设备结果：`evidence/run1/device_single_tap_raw.result.json`（SHA-256 `31ec648368b678dde4d0e8ef0f1dee5bcbc59b31d34c7e6cacefb400a57576d1`，305,825 bytes）。
宿主摘要：`evidence/run1/host_summary.json`（SHA-256 `41944c3371ea5286185a74723c45e363951d40d88d1764fe0682217f78b7401a`）。

## 边界

- 本次仅按用户要求对原失败项进行一次重测；测试脚本内部 `actions.click` 调用次数为 1，未重试、未补点、未调用其他输入 API、未用 ADB/Shell/MCP 输入补救、未 `engines.stop`、未重启 Bot.js/无障碍服务/修改设置。
- 未生成 ZIP；不提交 APK/keystore/Token/凭据。
- 本次复现不改变 Phase 2B.3.6 / 2B.3.6.1 的根因结论；也不代表真实设备输入能力获批，后续仍由用户/架构师决定。