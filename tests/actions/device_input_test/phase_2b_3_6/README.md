# Phase 2B.3.6 — Controlled Device Input Test A: Single Tap

## 结论

**FAIL（受控单击测试未通过；未重试，未执行任何其他输入）**

本阶段在基线 `a061df2f864b9cd13bc10e3607095b95cd27441d` 上，通过未修改的 `platform/actions.js` 默认 Accessibility 后端，对测试 UI 的 `btnClick` 中心 `(360, 240)` 执行了**唯一一次**：

```js
actions.click(360, 240, { timeoutMs: 5000 })
```

结果出现明确不一致：

- **Actions API 侧通过**：Promise 正常 resolve，`ok === true`，`kind === 'tap'`，`result === true`，`actionId === 1`，耗时 323 ms；动作结束后队列恢复 `BACKEND_IDLE`，`inFlight === null`，`underlyingSettled === null`，无 timeout / backend error。
- **UI 侧失败**：动作返回后按任务书要求通过只读 Accessibility UI 树观察 12 次（实际起始偏移 30–2926 ms，计划间隔 250 ms，总窗口 ≤ 3 s）并补采最终完整树；全部快照中 `CLICK_COUNT=0`、`lastEvent=NONE`，`btnClick` / `tvClickCount` / `tvStatus` 均未变为 `CLICK_COUNT=1`。
- 其他计数（`LONG_COUNT`、`PRESS_COUNT`、`PRESS_CANCEL_COUNT`、`STROKES`、`MULTIPTR`、`GESTURE_CANCEL_COUNT`）全程保持 0；`CLICK_COUNT` 从未超过 1。

按任务书“若 3 秒内未观察到 UI 变化，本次 FAIL，不重复点击”，本阶段判 **FAIL**，未重试、未补点、未调用其他输入 API、未用 ADB/Shell/MCP 输入补救、未 `engines.stop`、未重启 Bot.js/无障碍服务/修改设置。

## 阶段边界与安全事实

- 唯一动作调用次数：`1`（`device_single_tap.node.js` 内 `actions.click` 调用一次）。
- 未直接调用 `accessibility.click/longClick/press/swipe/performGesture(s)/performGlobalAction`。
- 未注入 fake backend；`platform/actions.js` 与 `platform/device.js` 均与基线 SHA-256 一致。
- 未使用 ADB/Shell/MCP 输入命令；未截图；未启动/切换应用；未改设置；未重装/卸载 APK。
- 未生成 ZIP；未提交 APK/keystore/Token/凭据。
- 设备端原 `/storage/emulated/0/botjs/mcp/MiniGameBot/platform/` 缺少 `actions.js`；执行前仅将本地基线的 `platform/actions.js` 原样部署到该设备路径并核对 SHA-256 为 `7b0589ec53f531c652a9ef085c05eeca730613821f58e6046bc977c91afb800d`，未修改本地生产代码或设备已有 `device.js`。

## 设备与环境

- 设备：MuMu ADB `127.0.0.1:7555`，Android 12 / SDK 32，`720x1280`，density 320，portrait，rotation `ROTATION_0`。
- 运行时：Bot.js 1.0.4；Node `v16.14.0`；V8 `9.4.146.24-node.20`；Auto.js Pro `9.3.11-0`。
- 测试应用：`org.minigamebot.testui` / `.SafetyTestActivity`（`MiniGameBot Safety Test UI`），执行全程位于前台且未切换。
- 唯一目标节点：`btnClick`，唯一存在，bounds `48,184,672,296`，`clickable=true`、`enabled=true`、`visibleToUser=true`，`longClickable=false`。

## 关键结果

| 检查项 | 结果 | 证据 |
|---|---|---|
| 执行前 11 项只读门禁 | PASS | `preflight_result.json`；设备侧 63/63 初始 token 检查通过 |
| 唯一一次 `actions.click(360,240,{timeoutMs:5000})` | 已调用 1 次 | `action_result.json`、`evidence/run1/device_single_tap_raw.result.json` |
| Actions API A 条件（resolve/ok/result/queue/timeout/error） | PASS（24/24 检查） | `action_result.json`、`action_status_after.json` |
| UI B 条件（`CLICK_COUNT 0→1`、`lastEvent=CLICK` 等） | **FAIL** | `observation_result.json`、`post_action_ui_tree.json` |
| 其他计数 C 条件保持 0 | PASS | `observation_result.json`、`post_action_ui_tree.json` |
| `CLICK_COUNT` 不超过 1 | PASS | `observation_result.json` |
| 引擎自然退出 | PASS：MCP `finished`，`engines` before=0 / after=0，无 hang | `evidence/run1/host_summary.json`、`mcp_run.json`、`mcp_engines_after_run.json` |
| 动作前/后前台与屏幕/无障碍系统设置 | 保持 PASS / 未变化 | `evidence/run1/pre_*`、`post_*`、`host_summary.json` |
| 生产代码修改 | 无 | 本地仅新增 `tests/actions/device_input_test/phase_2b_3_6/` 与阶段报告；`platform/` 未改 |

## 文件清单

- `device_single_tap.node.js`：设备端测试脚本；执行只读门禁、唯一一次 `actions.click(360,240,{timeoutMs:5000})`、最多 3 秒的只读 UI 树观察，自然退出。
- `run_single_tap.ps1`：宿主编排；只读 ADB/MCP 检查、推送脚本并以 MCP `engines.run_file` **恰好执行一次**；已有结果文件时拒绝重跑。
- `preflight_result.json`：宿主与设备执行前门禁、模块哈希、初始 UI 树与 63/63 初始检查汇总。
- `action_status_before.json`：唯一动作调用前的 `actions.getStatus()`。
- `action_result.json`：唯一动作调用记录、API 原始返回值、A 条件检查、总体结论。
- `action_status_after.json`：动作后最终 `actions.getStatus()`（与调用刚返回时的状态一致：`BACKEND_IDLE`、`idle=true`、`inFlight=null`、队列 0、succeeded=1、timeout=0）。
- `observation_result.json`：只读观察 12 个快照的摘要、A/B/C 判定与各快照目标节点状态。
- `post_action_ui_tree.json`：观察结束后的完整只读 UI 树快照（最终 `CLICK_COUNT=0`、`lastEvent=NONE`）。
- `result_summary.json`：机器可读的简短结论与安全标记。
- `evidence/run1/`：原始设备结果、宿主摘要、MCP 运行结果、前后 ADB 只读快照、脚本/模块/结果 SHA-256 证据表、只读运行时/预检探针结果。
- `evidence/preflight_attempt1_parser_block/`：首次宿主只读预检因 PowerShell `\tdevice` 空白解析 bug 产生的本地误报 BLOCKED（**未推送测试脚本、未运行设备脚本、未发生任何点击**）；修正解析后执行唯一一次正式运行，保留原件用于审计追溯。
- `evidence/build_results.js`：本地结果汇总脚本，从原始证据生成阶段级结果 JSON，不接触设备。

## 原始证据与复现说明

- 原始设备结果：`evidence/run1/device_single_tap_raw.result.json`（SHA-256 `7da1395928b3fee5438286339ce93cd43e8772906f456a6a6ad0f5d31d83da9c`）。
- 执行脚本：`device_single_tap.node.js`（SHA-256 `de9d608b6eae37954dc8153b4bc4ed5d084ec119cf4996f5021854cdee76bb1e`），与设备端运行副本哈希一致。
- 正式运行前做过两个**只读**探针（无任何输入）：`evidence/run1/runtime_probe.node.js` 验证 Node 16 异步等待/自然退出与模块加载；`evidence/run1/preflight_probe.node.js` 复用同一预检逻辑，`PREFLIGHT_ONLY_PROBE` 提前返回，结果 `preflightPassed=true`、63/63、`clickCalls=0`。
- `run_single_tap.ps1` 已加防重入保护：检测到本地或设备已有结果会拒绝运行。**在本阶段 FAIL 结论下，未经架构师新授权不得再次运行或改写为再次点击。**

## 已知原始证据展示瑕疵（不改写原始结果）

- `action_result.json` 内 `actionCall.aChecks.checks` 的 `status_inFlight_null` 判定为 `PASS`，但其 `actual` 展示字段写成了 `"present"`（脚本把 `null` 与 `undefined` 都标签为非 `undefined`）；实际 `actionStatusAfterCall.inFlight` 明确为 `null`。该展示瑕疵不影响执行、判定或结论。
- 原始 `stopConditions` 数组为空是因为脚本完成全程 3 秒观察后自然退出，未提前 break；`observation.summary.bEverPassed=false`、`finalUiTreeBPass=false`，脚本 `overallStatus=FAIL`。任务书层面的“3 秒内未变化即 FAIL，不重复点击”已执行。