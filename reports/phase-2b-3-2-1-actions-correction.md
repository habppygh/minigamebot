# Phase 2B.3.2.1 — Actions 生命周期、诊断与权限错误分类补正

- 阶段：Phase 2B.3.2.1（Phase 2B.3.2 初版审核后的定点补正）
- 基线提交：`6c8fa635d6b9755c30a69510683f112d3a10cfa9`（Phase 2B.3.2 初版，父提交 `07013a64126df918c654668be8ea8e3fd6239098`）
- 状态：**补正完成；目标运行时 Node.js v16.14.0 下本地单测 103/103 PASS，0 failed，0 unhandledRejection；等待架构师最终验收**
- 设备输入：**NOT TESTED / 未批准**。本阶段只修改 Actions 模块、测试和文档，没有执行真实输入、没有修改 APK/Manifest/DEX、无障碍服务、Android 设置、模拟器刷新率，也没有接入 `main.node.js`。
- Phase 2B.3.1：PASS（保持不变）；Phase 2B.2 资源管理：**BLOCKED**；Phase 2C：**NOT APPROVED**；D1 Accessibility Screenshot：继续暂停等待 Bot.js 官方回复；模拟器刷新率保持 **15 FPS**。

> 标记约定：**[事实-F]** 本次代码/测试直接确认；**[推断-I]** 基于代码逻辑的推导，未做设备实测；**[UNKNOWN]** 无运行时证据。本补正不推翻 Phase 2B.3.2 的串行队列与 in-flight 超时保护架构；Phase 2B.3.2 初版报告见 [`phase-2b-3-2-actions-module.md`](phase-2b-3-2-actions-module.md)。

## 1. 补正范围

只补齐架构师在 Phase 2B.3.2 初版审核中指出的 5 项，不改变既有动作接口和核心不变量：

- 底层 Promise 未 settle 前，`inFlight` 不清除，后续动作不会下发；
- 调用方超时只拒绝调用方，不宣称底层手势已取消；
- `BACKEND_STUCK` 只是诊断状态，**绝不触发队列释放或自动恢复**；
- 正式 Actions 仍未接入 `main.node.js`，未做设备输入实验。

未修改的文件/组件：`main.node.js`、`platform/device.js`、`platform/capabilities.js`、`platform/screen-provider.js`、`core/`、APK、Manifest、DEX、无障碍服务、Android 设置、模拟器刷新率。

## 2. 5 项补正

### 2.1 生命周期状态字段

**[事实-F]** 在 `getStatus()`、超时错误 `details`、`history`、`lastLateSettle` 中补齐以下字段，并保留原有 `callerTimedOut` / `underlyingPending` / `blockedByPending`：

| 字段 | 含义与取值 |
| --- | --- |
| `underlyingPending` | 已下发且底层 Promise 尚未 settle 时为 `true`；queued 超时/预检失败等未下发场景为 `false` |
| `underlyingSettled` | 已下发后底层 Promise 已 settle 为 `true`；已下发但仍 pending 为 `false`；从未下发（queued 超时/预检失败）为 `null` |
| `cancelRequested` | 当前固定为 `false`（没有调用底层取消 API，也没有取消入口） |
| `cancelConfirmed` | 当前固定为 `false`（没有可确认的底层取消 API，绝不伪造取消成功） |
| `callerTimedOut` | 调用方是否已超时（保留） |
| `blockedByPending` | 队列是否因底层 pending 被锁定（保留） |

位置：

- `getStatus()` 顶层：`cancelRequested:false`、`cancelConfirmed:false`；
- `getStatus().inFlight`：`underlyingPending:true`、`underlyingSettled:false`、`cancelRequested:false`、`cancelConfirmed:false`、`callerTimedOut`、`timedOutAt`；
- `timeoutError()` 的 `details`：
  - in-flight：`underlyingPending:true`、`underlyingSettled:false`、`cancelRequested:false`、`cancelConfirmed:false`、`queueLocked:true`、`queueReleased:false`；
  - queued：`underlyingPending:false`、`underlyingSettled:null`、`cancelRequested:false`、`cancelConfirmed:false`、`queueLocked:false`、`queueReleased:true`；
- `history` 的 `timeout_in_flight` / `timeout_queued` / `finish` 记录、`lastLateSettle` 均同步记录，便于事后核对“是否下发、是否已 settle、是否请求/确认取消”。

**[事实-F]** 当前没有调用任何取消 API；`cancelRequested` / `cancelConfirmed` 只作为明确的状态记录，不代表存在可用的取消能力。

### 2.2 BACKEND_BUSY / BACKEND_STUCK 诊断状态

**[事实-F]** 新增常量 `BACKEND_STATES = { IDLE:'BACKEND_IDLE', BUSY:'BACKEND_BUSY', STUCK:'BACKEND_STUCK' }`，并在 `getStatus()` 暴露：

| 字段 | 说明 |
| --- | --- |
| `backendState` | `BACKEND_IDLE` / `BACKEND_BUSY` / `BACKEND_STUCK` |
| `backendElapsedMs` | 当前 `inFlight` 从下发到读取状态的耗时；无 `inFlight` 为 `null` |
| `stuckThresholdMs` | 当前诊断阈值（默认 `30000` ms） |
| `stuckDiagnosed` | 当前是否满足 STUCK 诊断条件（布尔值，仅诊断） |

诊断规则（只根据模块内状态计算，不改变队列）：

- 无 `inFlight`：`BACKEND_IDLE`；
- 有 `inFlight`，但尚未同时满足“调用方已超时 + 后端执行耗时达到 `stuckThresholdMs`”：`BACKEND_BUSY`；
- 有 `inFlight`、底层仍 pending、`callerTimedOut=true` 且 `backendElapsedMs >= stuckThresholdMs`：`BACKEND_STUCK`。

选项校验：

- `createActions({ stuckThresholdMs })` 接受正有限数；默认 `DEFAULT_OPTIONS.stuckThresholdMs = 30000`；
- `0`、负数、`NaN`、`Infinity`、非数字均以 `TypeError` 拒绝（已测试）；
- `getDiagnostics().config.stuckThresholdMs` 同步暴露。

**[事实-F] 阈值只用于诊断，绝不自动释放队列。** 单测证明：达到并超过 `stuckThresholdMs` 后状态变为 `BACKEND_STUCK`，`blockedByPending` 仍为 `true`、队列仍锁定、后续动作仍未下发、`cancelConfirmed` 仍为 `false`；只有底层 Promise 真正 settle 后才释放队列并恢复 `BACKEND_IDLE`。

**[推断-I] STUCK 不是“永久卡死”的证明。** 它只表示“调用方已超时且底层执行超过诊断阈值，仍未观察到 settle”，用于提示人工/上层排查；不会在阈值到达时删除队列项、结束进程或启动下一条动作。

### 2.3 无障碍权限/服务不可用错误分类

**[事实-F]** 新增独立错误码 `ACTIONS_PERMISSION_DENIED`。`mapBackendError()` 在保留原始错误（`cause`、`underlyingName`、`underlyingMessage`）的基础上，仅对可明确识别的无障碍权限/服务不可用错误分类，`details` 记录：

```json
{
  "classification": "accessibility_permission_or_service_unavailable",
  "matchedRule": "<匹配到的模式>",
  "originalName": "<原始错误名>",
  "originalMessage": "<原始错误消息>"
}
```

当前可靠识别模式（大小写不敏感，针对 `name + ': ' + message`）：

- `accessibility service is not enabled`（Phase 2B.3.1 已静态确认的 Bot.js 1.0.4 `accessibility.js` `requiresService()` 报错）；
- `accessibility service (is) disabled / not connected / unavailable / not running`；
- `accessibility permission (is) denied / not granted / missing`；
- `no/missing accessibility service|permission`；
- `BIND_ACCESSIBILITY_SERVICE`（含 Android 权限名/`SecurityException` 的明确错误）。

**[事实-F] 不误分类：** 普通 `Permission denied`（没有无障碍上下文）和普通后端错误仍返回 `ACTIONS_BACKEND_ERROR`，保留原始信息；已测试。未能可靠识别的错误不会被强行归入权限码。

### 2.4 修正 `getStatus().inFlight.timedOutAt`

**[事实-F]** 超时发生时记录两个不同用途的时间：

- `timedOutAtMs = Date.now()`（实际超时的 epoch 毫秒，用于对外的 ISO 时间）；
- `timedOutAtIso = new Date(timedOutAtMs).toISOString()`（写入历史/迟到记录）；
- `blockedSinceMs` 仍使用单调时钟 `monotonicNowMs()`，只用于 `blockedForMs` 等耗时计算，不与 epoch 混用。

`getStatus().inFlight.timedOutAt` 现在使用：

```js
timedOutAt: (inFlight.callerTimedOut && inFlight.timedOutAtMs !== null)
  ? new Date(inFlight.timedOutAtMs).toISOString()
  : null
```

**[事实-F]** 单测验证：超时后间隔 35 ms 两次调用 `getStatus()`，`timedOutAt` 字符串完全相同、可被 `Date.parse` 解析、且不晚于当前时间；历史超时记录与 `lastLateSettle` 中的 `timedOutAt` 与之一致。不再每次读取状态时生成新的当前时间。

### 2.5 Node.js 16.14.0 实际运行单测

**[事实-F]** 之前使用本机默认 Node v22 的结果不能直接代表目标运行时。本次已用官方 Node.js v16.14.0 Windows x64 便携版单独运行同一份单测：

- 运行时：`D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe`（仓库外，未提交二进制）；
- 下载包：`D:\botjs\tools\node-v16.14.0-win-x64.zip`，SHA-256 `c783f32aa22758e9fdcabb23daf348cc52f876fbd679d54edc2c4921ccd6d6c5`，与官方 `SHASUMS256-v16.14.0.txt` 一致；
- `node.exe --version`：`v16.14.0`；
- 命令（仓库根目录）：`& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\unit.node.js`；
- 结果：`passed=103 failed=0 total=103`，`unhandledRejections=0`，耗时约 686 ms；
- 结果文件 `tests/actions/out/phase2b3_2_unit.result.json` 已记录 `runtime: { node: "v16.14.0", v8: "9.4.146.24-node.20", platform: "win32", arch: "x64" }`、`phase: "2B.3.2.1"`、`phaseBase: "2B.3.2"`。

未提交 Node 二进制、zip 或官方 hash 文件到仓库。

## 3. 本地测试结果与新增覆盖

- 测试文件：`tests/actions/unit.node.js`（fake backend / fake screen；不加载真实 `accessibility`/`device`，不执行任何输入）；
- 检查项：**103/103 PASS**（原 75 项 + 本次补正新增 28 项）；
- 结果文件：`tests/actions/out/phase2b3_2_unit.result.json`（Node.js v16.14.0 实测，0 unhandledRejection）。

本次新增/强化的覆盖：

1. **生命周期字段**：正常 inFlight、in-flight 超时、queued 超时、迟到完成历史、`lastLateSettle` 均断言 `underlyingSettled` / `cancelRequested` / `cancelConfirmed` 与 `underlyingPending` 组合；
2. **`timedOutAt` 固定性**：两次读取状态字符串完全一致、可解析且不晚于当前时间；
3. **BACKEND_BUSY → BACKEND_STUCK 转换**：超时后未达阈值先为 BUSY；达到阈值且仍 pending 为 STUCK；证明 STUCK 后队列仍锁定、后续动作未下发；底层 settle 后才恢复 IDLE；
4. **`stuckThresholdMs` 配置**：默认 30000；0/负数/NaN/Infinity/字符串被 `TypeError` 拒绝；
5. **权限错误分类**：Bot.js `accessibility service is not enabled`、`Accessibility service not connected`、`SecurityException ... BIND_ACCESSIBILITY_SERVICE` → `ACTIONS_PERMISSION_DENIED` 且保留 `cause`/原始消息/分类详情；普通 `Permission denied` 与无关错误仍为 `ACTIONS_BACKEND_ERROR`，不误分类；
6. **回归**：原有 75 项（FIFO、核心 in-flight 超时锁队列、queued 超时移除、迟到 resolve/false/reject、屏幕边界/方向、accessibility 映射、队列上限、日志/历史、`whenIdle`）全部继续通过。

## 4. 风险、限制与未确认事项

- **[UNKNOWN] 真实设备输入行为未测**：`accessibility` 手势 Promise 的真实 resolve 时序、服务未启用/未连接时的真实错误文案、`dispatchGesture` 返回 false 的场景均未在设备上重新验证；本阶段所有输入 API 的 `RUNTIME_TESTED` 仍为 `NOT_TESTED`。
- **[推断-I] 权限分类模式来自静态审计和通用 Android 权限命名**：已覆盖 Bot.js 1.0.4 `requiresService()` 的精确报错及明确服务不可用表述；真实设备上的其他原生异常文案可能不同，无法可靠识别时保留 `ACTIONS_BACKEND_ERROR` 和原始错误。
- **[事实-F] STUCK 仅诊断**：阈值达到后不会自动恢复或释放队列；如果底层 Promise 永久不 settle，队列会保持锁定，这是为了避免两条手势重叠执行的有意安全选择。
- **[事实-F] 未接入集成**：`main.node.js` 仍未 require `platform/actions.js`；是否进入受控设备输入实验由架构师另行决定。
- **[UNKNOWN] 取消能力**：当前没有已确认的底层取消 API；`cancelRequested` / `cancelConfirmed` 明确为 `false`，不代表存在可用的取消或强制解锁能力。

## 5. 阶段门禁（补正后保持不变）

| 项目 | 状态 |
| --- | --- |
| Phase 2B.3.1 输入 API 静态审计 | PASS |
| Phase 2B.3.2 Actions 初版 | 补正完成，等待架构师最终验收 |
| Phase 2B.3.2.1 补正 | 本次提交，等待架构师审核 |
| 真实设备输入实测 | **NOT APPROVED** |
| Phase 2B.2 资源管理 | **BLOCKED** |
| Phase 2C | **NOT APPROVED** |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 |
| 模拟器刷新率 | 保持 15 FPS |
| 正式 Screen Provider / Actions 接入 `main.node.js` | 未接入 |

## 6. 交付文件

- `platform/actions.js`（修改：生命周期字段、BACKEND_STATES、`stuckThresholdMs`、权限分类、`timedOutAt` 修正）
- `tests/actions/unit.node.js`（修改：新增补正检查、运行时记录）
- `tests/actions/out/phase2b3_2_unit.result.json`（更新：Node.js v16.14.0 实测，103/103 PASS）
- `tests/actions/README.md`（更新：阶段说明、运行结果与覆盖重点）
- `reports/phase-2b-3-2-1-actions-correction.md`（新增，本报告）
- `reports/phase-2b-3-2-actions-module.md`（仅新增指向本报告的说明，保留初版记录）
- `README.md`（更新 Phase 2B.3.2.1 状态、测试结果、目录与说明）