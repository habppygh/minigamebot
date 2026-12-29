# Phase 2B.3.2.2 — `getStatus()` 顶层 `underlyingSettled` 单字段补正

- 阶段：Phase 2B.3.2.2（Phase 2B.3.2.1 审核后的单字段补正）
- 基线提交：`481dd8ffced30bac3384e1d3dc7f6053e705bcb6`
- 状态：**单字段补正完成；Node.js v16.14.0 下本地单测 107/107 PASS，0 failed，0 unhandledRejection；等待架构师最终验收**
- 范围：只修复 `getStatus()` 顶层缺少 `underlyingSettled` 的交付遗漏，未重构、未改队列/超时/诊断/权限分类逻辑，未做设备输入，未接入 `main.node.js`。

> Phase 2B.3.2 初版与 2B.3.2.1 报告保留为历史记录；本报告只记录本次单字段补正。

## 1. 补正内容

**[事实-F]** `platform/actions.js` 的 `getStatus()` 返回对象顶层新增：

```js
underlyingSettled: inFlight ? false : null,
```

位置在顶层 `cancelRequested: false` / `cancelConfirmed: false` 之前，与现有 `getStatus().inFlight.underlyingSettled`（进行中恒为 `false`）和 queued/未下发场景的 `null` 语义保持一致。

| 状态 | 顶层 `underlyingSettled` | 说明 |
| --- | --- | --- |
| 空闲（无 `inFlight`，包括初始、成功/失败结束、迟到 settle 后） | `null` | 当前没有底层动作；不是“已 settle 的动作”状态 |
| 有 `inFlight`（正常进行中） | `false` | 底层 Promise 尚未 settle |
| 调用方 in-flight 超时后、底层仍 pending | `false` | `inFlight` 仍保留，队列仍锁定 |
| 底层 settle 并释放队列后 | `null` | 回到无 `inFlight` 的空闲状态；该次动作的完成记录仍在 `history` / `lastAction` / `lastLateSettle` 中保留 `underlyingSettled:true`（或对应值） |

未修改字段：`getStatus().inFlight.underlyingSettled`、`cancelRequested`、`cancelConfirmed`、`BACKEND_STATES`、`stuckThresholdMs`、`ACTIONS_PERMISSION_DENIED`、`timedOutAt` 逻辑均保持 Phase 2B.3.2.1 实现不变。

## 2. 测试结果

- 测试文件：`tests/actions/unit.node.js`（fake backend / fake screen，不执行设备输入）；
- 新增 4 项顶层字段检查：
  1. 空闲状态 `getStatus().underlyingSettled === null`；
  2. 进行中状态 `getStatus().underlyingSettled === false`；
  3. in-flight 超时占用期间顶层仍为 `false`；
  4. 底层 settle 并空闲后顶层回到 `null`；
- 运行时：官方 Node.js v16.14.0 Windows x64 便携版（`D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe`，仓库外，未提交二进制）；
- 结果：`passed=107 failed=0 total=107`，`unhandledRejections=0`，耗时约 690 ms；
- 结果文件 `tests/actions/out/phase2b3_2_unit.result.json`：`phase="2B.3.2.2"`、`phaseBase="2B.3.2.1"`、`runtime.node="v16.14.0"`、`runtime.v8="9.4.146.24-node.20"`、`platform="win32"`、`arch="x64"`。

## 3. 门禁（保持不变）

| 项目 | 状态 |
| --- | --- |
| Phase 2B.3.1 | PASS |
| Phase 2B.3.2 初版核心架构 | 核心审核通过 |
| Phase 2B.3.2.1 | 单字段补正完成，等待最终验收 |
| Phase 2B.3.2.2 | 本次单字段补正，等待架构师审核 |
| 真实设备输入实测 | **NOT APPROVED / NOT TESTED** |
| Phase 2B.2 资源管理 | **BLOCKED** |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 |
| Phase 2C | **NOT APPROVED** |
| 模拟器刷新率 | 保持 15 FPS |
| 正式 Screen Provider / Actions 接入 `main.node.js` | 未接入 |

## 4. 交付文件

- `platform/actions.js`（修改：顶层 `underlyingSettled: inFlight ? false : null`；更新头部说明）
- `tests/actions/unit.node.js`（修改：新增 4 项顶层字段检查；更新 phase 元数据）
- `tests/actions/out/phase2b3_2_unit.result.json`（更新：Node.js v16.14.0，107/107 PASS）
- `tests/actions/README.md`（更新：计数、输出示例与覆盖说明）
- `reports/phase-2b-3-2-2-status-field-correction.md`（新增，本报告）
- `README.md`（更新当前状态/计数/说明）