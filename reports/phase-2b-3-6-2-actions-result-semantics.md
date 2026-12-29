# Phase 2B.3.6.2 — Actions Click Completion Semantics & Diagnostics Correction

## 0. 结论摘要

**STATIC_AUDIT：完成。UNIT_TESTED：完成（Node.js v16.14.0，127/127 PASS，0 failed，0 unhandledRejection）。DEVICE_NOT_TESTED：本阶段严格未进行任何真实设备输入。**

本阶段只修正 Actions 结果语义、诊断展示和单元测试，不解决 Android 手势为何未触发目标 View 的根因，也不改变以下既有裁定：

- Phase 2B.3.6 首次单击：**FAIL**；Phase 2B.3.6 retry1：**FAIL**（证据交付审核 PASS）。
- 单击端到端能力：**NOT VERIFIED**；系统/框架根因：**UNKNOWN**。
- 其他真实输入动作：**NOT APPROVED**；真实设备输入权限未恢复。
- Phase 2B.2 资源管理：**BLOCKED**；D1 Accessibility Screenshot：暂停等待官方回复；Phase 2C：**NOT APPROVED**；`main.node.js` 未接入 Actions。

本阶段完成的是“让结果字段诚实可区分”，**不得表述为点击问题已经修复**。

## 1. 固定基线与提交

- 仓库：`https://github.com/habppygh/minigamebot`
- 基线提交：`c9455eebcc8af60e9b0651ffaca2098a00e7390f`（Phase 2B.3.6 retry1）
- 本轮从该提交开始，不重置/覆盖/修改历史提交；所有改动收敛为一个独立提交并推送 `origin/main`。

## 2. 源码审计（STATIC_AUDIT）

### 2.1 审计范围

完整检查了：

- `platform/actions.js`（Actions 队列、超时、状态、历史、结果对象、计数器、默认后端映射）
- `tests/actions/`（`unit.node.js`、`README.md`、历史结果 JSON、`device_input_test/`、`device_readiness_audit/`）
- 根目录 `README.md`
- `main.node.js` 及全部 JS 代码中对 `createActions` / `createAccessibilityBackend` / `platform/actions` / `lastAction` / `lastAction.outcome` / `counters.succeeded` 的引用

### 2.2 结论

1. `platform/actions.js` 是唯一的生产实现文件；`main.node.js` 不含 `platform/actions` 或 `createActions` 引用，Actions 尚未接入正式入口。
2. 仓库内除本地单测和历史设备测试脚本/报告/证据外，没有其他生产模块调用 Actions API 或消费 `result` / `ok` / `succeeded` / `lastAction.outcome`。
3. 历史 `platform/actions.js` 中 `finish()` 将底层 `value === true` 记为 `resolved_true`、`succeeded += 1` 并 resolve `{ok:true, result:true, ...}`，没有任何目标 UI 效果确认字段；`lastAction.outcome` 同样只有 `resolved_true` 等原始后端分类。该语义确实容易被误解为目标点击成功。
4. `getStatus()` 历史 `inFlight` 内部有 `underlyingPending/underlyingSettled/cancelRequested/cancelConfirmed`；本轮只追加语义字段，不改变这些生命周期字段和队列逻辑。
5. 历史 Phase 2B.3.6 / retry1 设备测试脚本中的 `checkStatusIdle()` 与 `actionFunctionChecks()` 对 `inFlight` / `lastAction` 使用了 `value === undefined ? null : 'present'`，导致 `null` 的 PASS 检查展示 `actual: "present"`。这是证据展示缺陷，不改变原始状态 JSON 中 `inFlight === null` 的事实，也不改变 FAIL 裁定。

## 3. 实现修改

### 3.1 `platform/actions.js` 结果契约

新增导出枚举：

- `BACKEND_COMPLETION_STATUSES`：`BACKEND_NOT_DISPATCHED`、`BACKEND_PENDING`、`BACKEND_COMPLETED`、`BACKEND_FAILED`
- `TARGET_EFFECT_STATUSES`：`TARGET_EFFECT_UNVERIFIED`、`TARGET_EFFECT_CONFIRMED`、`TARGET_EFFECT_NOT_OBSERVED`（后两者为预留值，当前代码不会发出）

成功结果对象在保留既有字段的基础上追加：

```json
{
  "ok": true,
  "result": true,
  "backendCompletionStatus": "BACKEND_COMPLETED",
  "targetEffectStatus": "TARGET_EFFECT_UNVERIFIED"
}
```

语义：

- `ok: true` 与 `result: true` 保留以兼容原调用方，但仅表示 Actions 后端调用层得到底层 API 返回值，不代表目标 UI 效果。
- `backendCompletionStatus` 表示层次 B（底层 Promise/完成回调状态）。
- `targetEffectStatus` 表示层次 C；当前无可靠目标 UI 确认机制，始终为 `TARGET_EFFECT_UNVERIFIED`。
- `lastAction`、`history`、`lastLateSettle`、`inFlight` 与超时错误 `details` 均补充相同语义字段；`lastAction.outcome` 保留为兼容用的原始结果分类。
- 计数器新增 `targetEffectConfirmed: 0`（始终不递增）；`succeeded` 保留名称但明确只统计底层返回 `true` 的 `resolved_true` 次数，不统计目标 UI 效果确认。
- `timeoutError` details 中：queued 超时为 `BACKEND_NOT_DISPATCHED`，in-flight 超时为 `BACKEND_PENDING`，`targetEffectStatus` 均为 `TARGET_EFFECT_UNVERIFIED`。

### 3.2 语义矩阵

| 路径 | Promise | outcome | backendCompletionStatus | targetEffectStatus |
| --- | --- | --- | --- | --- |
| 底层返回 `true` | resolve | `resolved_true` | `BACKEND_COMPLETED` | `TARGET_EFFECT_UNVERIFIED` |
| 底层返回 `false` | reject `ACTIONS_REJECTED` | `resolved_false` | `BACKEND_COMPLETED` | `TARGET_EFFECT_UNVERIFIED` |
| 底层 Promise reject | reject `ACTIONS_BACKEND_ERROR` | `backend_rejected` | `BACKEND_FAILED` | `TARGET_EFFECT_UNVERIFIED` |
| 后端同步抛错 | reject `ACTIONS_BACKEND_ERROR` | `backend_sync_error` | `BACKEND_FAILED` | `TARGET_EFFECT_UNVERIFIED` |
| 非 boolean 返回 | reject `ACTIONS_PROTOCOL_ERROR` | `protocol_error` | `BACKEND_FAILED` | `TARGET_EFFECT_UNVERIFIED` |
| 预检失败（屏幕/边界） | reject | `preflight_error` | `BACKEND_NOT_DISPATCHED` | `TARGET_EFFECT_UNVERIFIED` |
| queued 超时 | reject `ACTIONS_TIMEOUT_QUEUED` | `timeout_queued` | `BACKEND_NOT_DISPATCHED` | `TARGET_EFFECT_UNVERIFIED` |
| in-flight 超时（底层未 settle） | reject `ACTIONS_TIMEOUT_IN_FLIGHT` | `timeout_in_flight` | `BACKEND_PENDING` | `TARGET_EFFECT_UNVERIFIED` |
| 超时后底层迟到 settle | 调用方已收到超时错误 | 新历史记录原 outcome | 按实际结果 `COMPLETED`/`FAILED` | `TARGET_EFFECT_UNVERIFIED` |

### 3.3 诊断检查器修正

新增可复用模块 `tests/actions/status_diagnostic_helpers.node.js`：

- `buildNullCheck(name, value)`：检查结果与 `actual` 由同一函数生成。
  - `null` → PASS，`actual: null`、`actualType: "null"`
  - `undefined` → FAIL，`actual: "undefined"`、`actualType: "undefined"`，与 null 可区分
  - 对象 → FAIL，`actual: { present: true, type: "object", ... }`
- `checkStatusInFlightNull(status)` / `checkStatusLastActionNull(status)` 封装 `status_inFlight_null` / `status_lastAction_null`。

历史 Phase 2B.3.6 / retry1 设备脚本与原始证据保持原样，避免破坏 `host_summary.json` 与 `SHA256SUMS.txt` 记录的脚本哈希（retry1 脚本 `d129fa...`）；后续设备测试脚本必须使用上述 helper，不得再复制旧展示逻辑。原始 `action_status_after.json` 与 raw 结果中的 `inFlight` 仍为 `null`。

### 3.4 文档更新

- 新增 `tests/actions/API_RESULT_SEMANTICS.md`（分层语义、字段、计数器、兼容性、当前门禁）。
- 更新 `tests/actions/README.md` 与根目录 `README.md`。
- 测试结果输出改为 `tests/actions/out/phase2b3_6_2_unit.result.json`；旧 `phase2b3_2_unit.result.json` 保留为历史证据。

## 4. 单元测试（UNIT_TESTED）

运行环境与命令：

```powershell
Set-Location D:\MiniGameBot
& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\unit.node.js
```

结果：

- Node.js `v16.14.0`，V8 `9.4.146.24-node.20`
- **127/127 PASS，0 failed，0 unhandledRejections**，退出码 0
- 结果 JSON：`tests/actions/out/phase2b3_6_2_unit.result.json`（含 `runtime.node`、逐项检查、`unhandledRejections: []`）

新增覆盖（全部使用 fake backend / fake screen，不加载真实 `accessibility` / `device`，无设备输入）：

1. 全部 9 种动作（click/longClick/press/swipe/gesture/gestures/globalAction/back/home）的成功结果均带 `BACKEND_COMPLETED` + `TARGET_EFFECT_UNVERIFIED`，且不携带伪造的 `targetEffectConfirmed` 成功标志。
2. 底层 true / false / reject / 同步抛错 / 非 boolean / 预检失败 的语义矩阵与 `lastAction` 历史记录一致。
3. 成功计数只统计后端 `resolved_true`，`counters.targetEffectConfirmed === 0`。
4. queued 超时为 `NOT_DISPATCHED`、in-flight 超时为 `PENDING`（状态、历史、错误 details 一致）；底层 pending 时队列保持锁定；迟到 settle 后队列释放并记录 `COMPLETED` + `UNVERIFIED`。
5. 原有 107 项检查继续全部通过（队列串行、超时锁、错误分类、生命周期字段、`BACKEND_STUCK` 只诊断不解锁、权限错误分类、配置兼容等）。
6. 诊断 helper 的 null / undefined / 对象三态 PASS 与 actual 一致性，以及 `status.inFlight` / `status.lastAction` 字段缺失与对象存在场景。
7. 静态检查 `main.node.js` 未引用 `platform/actions` / `createActions`。

## 5. 风险与兼容性说明

- **兼容性**：未删除或重命名 `ok`、`result`、`kind`、`actionId`、`timestamps`、`screen`、`request`、`lastAction.outcome`、`counters.succeeded`；原有调用方式 `actions.click(x, y)` 与 `{ timeoutMs }` 不变；队列/超时/诊断逻辑未修改。
- **语义风险**：仍可能有人只看旧字段 `ok/result/succeeded` 而忽略新字段。缓解：结果对象、历史记录、状态 `inFlight`、超时错误 details 均带独立语义字段，`targetEffectConfirmed` 显式保持 0，文档明确旧字段仅代表后端层；后续设备测试脚本应检查 `backendCompletionStatus`/`targetEffectStatus` 及真实 UI 观察，而不是仅凭 `ok=true` 判定成功。
- **日志事件**：保留既有 `action_succeeded` 兼容事件名，但负载追加 `backendCompletionStatus` 与 `targetEffectStatus`；不应把该事件名单独当作目标 UI 成功证据。
- **未解决根因**：`accessibility.click()` 返回 `true`（`GestureResultCallback.onCompleted`）但目标 UI `CLICK_COUNT` 未变化的现象仍为两次独立实测 FAIL；为什么回调发生而目标 View 未处理点击仍为 UNKNOWN，本阶段不触碰。
- **设备侧未验证**：`DEVICE_NOT_TESTED`；未执行任何真实动作、ADB/MCP 输入、截图、应用切换、设置/APK/MCP 配置修改，未将 Actions 接入 `main.node.js`。

## 6. 变更文件清单

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `platform/actions.js` | 修改 | 结果语义枚举、成功结果/历史/状态/超时 details 字段、`targetEffectConfirmed` 计数器、导出常量 |
| `tests/actions/unit.node.js` | 修改 | 新增 Case 13/14 共 20 项检查，输出文件名/phase 更新为 2B.3.6.2 |
| `tests/actions/status_diagnostic_helpers.node.js` | 新增 | null/undefined/对象三态诊断检查器 helper |
| `tests/actions/API_RESULT_SEMANTICS.md` | 新增 | API 结果语义说明文档 |
| `tests/actions/out/phase2b3_6_2_unit.result.json` | 新增 | Node.js 16.14.0 完整单测结果 JSON（127/127 PASS） |
| `tests/actions/README.md` | 修改 | 文件、运行输出、覆盖与边界更新 |
| `README.md` | 修改 | 阶段状态、测试结果与文档链接更新 |
| `reports/phase-2b-3-6-2-actions-result-semantics.md` | 新增 | 本报告 |

未修改 `platform/device.js`、`main.node.js`、`platform/screen-provider.js`、测试 UI、APK、MCP 配置、MuMu 设置或刷新率；未修改历史设备测试证据文件。

## 7. 验收对照

| 验收项 | 状态 | 依据 |
| --- | --- | --- |
| Node.js 16.14.0 目标环境测试通过 | PASS | 127/127，runtime `v16.14.0` |
| 所有现有 Actions 单测通过 | PASS | 原 107 项全部保留并通过 |
| 新增测试全部通过 | PASS | Case 13/14 共 20 项通过 |
| 0 unhandledRejections | PASS | 结果 JSON `unhandledRejections: []` |
| inFlight 诊断展示正确 | PASS | helper 三态测试与一致性断言 |
| 新 API 语义不再将后端完成误表示为目标效果确认 | PASS | `TARGET_EFFECT_UNVERIFIED` 全覆盖；`targetEffectConfirmed=0` |
| 无未经说明的 API 兼容性破坏 | PASS | 旧字段保留并在报告/API 文档说明 |
| 无真实设备输入 | PASS | 仅 fake backend/fake screen |
| 无设备设置/APK/MCP 配置修改 | PASS | 未执行任何设备命令 |
| 工作区干净 | 提交后验证 | 见提交前 `git status --short` 与提交结果 |
| 一个独立 Git commit 推送 origin/main | 提交后验证 | 提交哈希见最终交付说明 |

## 8. 停止条件

已完成本阶段交付并推送；未自行开始设备测试、未再次点击、未申请或恢复任何真实输入权限，等待架构师独立审核与下一阶段授权。