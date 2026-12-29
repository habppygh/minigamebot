# Actions API 结果语义说明（Phase 2B.3.6.2）

本文件说明 `platform/actions.js` 的返回结果、历史记录和计数器的真实含义。核心结论：**Actions API 返回 `ok: true` / `result: true` 只表示后端调用层拿到底层 API 的返回值，不代表目标应用收到了输入，更不代表目标 UI 产生了预期效果。**

## 三个层次（不得混淆）

| 层次 | 含义 | 当前可观察性 |
| --- | --- | --- |
| A. 后端调用 | Actions 已完成参数/屏幕校验并调用底层 Accessibility API | 由 `backendDispatched` 等字段表示 |
| B. 后端执行完成 | 底层 Promise 已 settle，或收到对应完成回调 | `backendCompletionStatus` 表示；`resolved_true` 仅表示 API 返回 `true` |
| C. 目标 UI 效果确认 | 目标应用确实发生了预期变化（例如测试 UI 的 `CLICK_COUNT` 从 0 变为 1） | **当前后端不具备可靠确认机制，所有动作均为 `TARGET_EFFECT_UNVERIFIED`** |

对当前已审计的 `accessibility.click()`：`result: true` 来自 `GestureResultCallback.onCompleted`。这只证明底层手势完成回调发生，不证明目标 View 的点击监听器执行，也不证明 UI 变化。因此不能把 A 或 B 写成 C。

## 结果对象（Promise resolve 时）

成功结果保留既有字段以兼容调用方，同时新增显式语义字段：

| 字段 | 语义 | 兼容/新增 |
| --- | --- | --- |
| `ok: true` | Actions 后端调用层完成且底层 API 返回 `true`；**不代表目标 UI 效果** | 既有字段，语义澄清 |
| `result: true` | 底层 API 原始返回值（如 `accessibility.click()` 的 `GestureResultCallback.onCompleted` 对应 `true`）；**不代表目标点击成功** | 既有字段，语义澄清 |
| `backendCompletionStatus: 'BACKEND_COMPLETED'` | 层次 B：底层 API 返回布尔值并完成（含 `true`/`false`；`false` 会以 `ACTIONS_REJECTED` 拒绝） | 新增 |
| `targetEffectStatus: 'TARGET_EFFECT_UNVERIFIED'` | 层次 C：没有目标 UI 效果确认机制，效果未验证 | 新增 |
| `actionId` / `kind` / `startedAt` / `completedAt` / `queueWaitMs` / `backendDurationMs` / `totalDurationMs` / `screen` / `request` | 既有执行与诊断信息 | 保留 |

`targetEffectStatus` 枚举定义：
- `TARGET_EFFECT_UNVERIFIED`：当前所有动作唯一可能返回的值；未验证目标 UI 效果。
- `TARGET_EFFECT_CONFIRMED` / `TARGET_EFFECT_NOT_OBSERVED`：预留值，当前没有任何代码会发出（除非未来接入真实目标 UI 校验并单独审核）。

## 枚举与状态矩阵

`BACKEND_COMPLETION_STATUSES`（导出常量）：

| 值 | 含义 |
| --- | --- |
| `BACKEND_NOT_DISPATCHED` | 未下发到后端（参数/屏幕预检失败、queued 超时等） |
| `BACKEND_PENDING` | 已下发，底层 Promise/回调尚未 settle（`inFlight` 状态与 in-flight 超时历史） |
| `BACKEND_COMPLETED` | 底层 API 返回布尔值（`resolved_true` 或 `resolved_false`） |
| `BACKEND_FAILED` | 后端同步抛错、Promise reject 或返回非 boolean（协议错误） |

`TARGET_EFFECT_STATUSES`（导出常量）：见上，当前始终为 `TARGET_EFFECT_UNVERIFIED`。

各结果路径：

| 路径 | Promise | `outcome`（历史） | `backendCompletionStatus` | `targetEffectStatus` |
| --- | --- | --- | --- | --- |
| 底层返回 `true` | resolve 结果对象 | `resolved_true` | `BACKEND_COMPLETED` | `TARGET_EFFECT_UNVERIFIED` |
| 底层返回 `false` | reject `ACTIONS_REJECTED` | `resolved_false` | `BACKEND_COMPLETED` | `TARGET_EFFECT_UNVERIFIED` |
| 底层 Promise reject | reject `ACTIONS_BACKEND_ERROR` | `backend_rejected` | `BACKEND_FAILED` | `TARGET_EFFECT_UNVERIFIED` |
| 后端同步抛错 | reject `ACTIONS_BACKEND_ERROR` | `backend_sync_error` | `BACKEND_FAILED` | `TARGET_EFFECT_UNVERIFIED` |
| 非 boolean 返回 | reject `ACTIONS_PROTOCOL_ERROR` | `protocol_error` | `BACKEND_FAILED` | `TARGET_EFFECT_UNVERIFIED` |
| 屏幕/边界预检失败 | reject `ACTIONS_SCREEN_UNAVAILABLE` / `ACTIONS_OUT_OF_BOUNDS` | `preflight_error` | `BACKEND_NOT_DISPATCHED` | `TARGET_EFFECT_UNVERIFIED` |
| queued 超时 | reject `ACTIONS_TIMEOUT_QUEUED` | `timeout_queued` | `BACKEND_NOT_DISPATCHED` | `TARGET_EFFECT_UNVERIFIED` |
| in-flight 超时（底层仍未 settle） | reject `ACTIONS_TIMEOUT_IN_FLIGHT` | `timeout_in_flight` | `BACKEND_PENDING` | `TARGET_EFFECT_UNVERIFIED` |
| 超时后底层迟到 settle | 调用方已收到超时错误 | 新历史记录 `resolved_true` / `resolved_false` / `backend_rejected` 等 | 按实际结果 `COMPLETED` / `FAILED` | `TARGET_EFFECT_UNVERIFIED` |

`lastAction` / `getDiagnostics().history` / `lastLateSettle` 均携带 `backendCompletionStatus` 与 `targetEffectStatus`，`lastAction.outcome` 仍是兼容用的原始结果分类（如 `resolved_true`），不应单独作为目标 UI 成功依据。

## 计数器语义

- `counters.succeeded`：**仅统计层次 B 中底层 API 返回 `true` 的完成次数（`resolved_true`）**；不统计目标 UI 效果确认。保留旧名称以兼容既有调用方和诊断读取。
- `counters.failed`：失败/拒绝/协议错误计数（含 `resolved_false`）。
- `counters.targetEffectConfirmed`：**始终为 0**；当前没有目标 UI 确认机制，不允许任何代码将其增加或伪造。
- `enqueued` / `started` / `timedOutQueued` / `timedOutInFlight` / `lateSettled` 维持既有含义。

## 兼容性说明

- 未删除、未重命名字段：`ok`、`result`、`kind`、`actionId`、`startedAt`、`completedAt`、`queueWaitMs`、`backendDurationMs`、`totalDurationMs`、`screen`、`request`、`lastAction.outcome`、`counters.succeeded` 等继续保留。
- 原有调用方式（如 `actions.click(x, y)` 与 `actions.click(x, y, { timeoutMs })`）不变；队列串行、超时锁定、生命周期字段、`BACKEND_STUCK` 只诊断不解锁、权限错误分类均未改变。
- 新增字段为追加式变更；未发现仓库内真实调用者依赖旧字段的端到端成功含义。静态审计结果：`main.node.js` 未引用 Actions；除单测和历史设备测试脚本/报告外，没有生产模块调用 Actions API。

## 当前门禁（本文件不改变任何裁定）

- Phase 2B.3.6 首次单击：**FAIL**；Phase 2B.3.6 retry1：**FAIL**（证据交付审核 PASS）。
- 单击端到端能力：**NOT VERIFIED**；系统/框架根因：**UNKNOWN**。
- 本次 Phase 2B.3.6.2 仅修正结果语义、诊断展示和单元测试，**不代表点击问题已修复，也不恢复真实设备输入权限**。