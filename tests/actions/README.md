# Actions 模块本地单测（Phase 2B.3.2 / 2B.3.2.1 / 2B.3.2.2）

本目录存放 `platform/actions.js` 的本地逻辑单测与结果证据。  
本阶段只验证 JS 队列、超时、坐标校验、错误分类、accessibility 后端映射、生命周期字段和诊断逻辑；**不调用真实 accessibility/device/shell/root_automator，不执行任何设备输入动作**。

## 文件

| 文件 | 内容 |
| --- | --- |
| `unit.node.js` | 注入 fake backend / fake screen 的本地 Node 单测（Phase 2B.3.2.2 共 107 项检查） |
| `out/phase2b3_2_unit.result.json` | 最近一次运行结果（Phase 2B.3.2.2；含 `runtime.node`、passed/failed/total、逐项检查、未处理 rejection 记录） |

## 运行

目标运行时为 Bot.js 使用的 Node.js v16.14.0；本地 Windows 已用官方 Node.js 16.14.0 便携版实际运行验证（不提交该二进制）。

```powershell
Set-Location D:\MiniGameBot
# 使用 Node.js 16.14.0（示例路径为仓库外工具目录）
& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\unit.node.js
```

预期输出（Phase 2B.3.2.2）：

```text
phase2b3_2_2 unit passed=107 failed=0 total=107 node=v16.14.0 -> ...\tests\actions\out\phase2b3_2_unit.result.json
```

退出码 0；结果文件会记录 `runtime: { node, v8, platform, arch }`，不能拿其他 Node 版本结果冒充目标运行时实测。
本地单测使用 Node 内置能力，不安装第三方依赖，不会修改设备状态。

## 覆盖重点

1. **调用方 in-flight 超时不释放队列**：A 超时后 `blockedByPending=true`、`inFlight` 仍占用；B 仅排队不调用 backend；A 迟到 resolve/false/reject 后才释放并启动 B。
2. **queued 超时安全移除**：从未下发的等待项被移除并返回 `ACTIONS_TIMEOUT_QUEUED`，后续队列继续。
3. **单队列 FIFO**：任意时刻 backend 最大并发 1。
4. **参数/屏幕边界**：屏幕像素半开区间 `[0,width) × [0,height)`；每次执行重新读取屏幕；竖屏/横屏切换后按新尺寸校验。
5. **错误分类**：`ACTIONS_BACKEND_ERROR`、`ACTIONS_PERMISSION_DENIED`（仅明确无障碍权限/服务不可用错误）、`ACTIONS_REJECTED`、`ACTIONS_PROTOCOL_ERROR`、`ACTIONS_QUEUE_FULL`、`ACTIONS_MODULE_UNAVAILABLE`、`ACTIONS_BACKEND_UNAVAILABLE` 等。
6. **accessibility 映射**：fake module 验证 click/longClick/press/swipe/performGesture/performGestures/StrokeDescription/performGlobalAction；构造时不加载模块。
7. **生命周期字段（2B.3.2.1 / 2B.3.2.2）**：`underlyingSettled`、`cancelRequested=false`、`cancelConfirmed=false` 在状态、超时错误、历史、迟到记录中均可观察；`getStatus()` 顶层 `underlyingSettled` 在空闲为 `null`、进行中/超时占用为 `false`、settle 后空闲回到 `null`。
8. **诊断状态（2B.3.2.1）**：`BACKEND_IDLE` / `BACKEND_BUSY` / `BACKEND_STUCK`；`stuckThresholdMs` 只诊断，不自动释放队列；默认 30000，非法值被拒绝。
9. **`timedOutAt`（2B.3.2.1）**：记录实际超时 epoch 并转 ISO，连续读取保持固定。
10. **权限错误分类（2B.3.2.1）**：Bot.js `accessibility service is not enabled`、服务不可用、`BIND_ACCESSIBILITY_SERVICE` 归类为 `ACTIONS_PERMISSION_DENIED` 并保留原始错误；普通 `Permission denied`/无关错误保持 `ACTIONS_BACKEND_ERROR`。

## 边界

- 不提交 APK、DEX、截图、个人文件、Node 二进制或 Token。
- `platform/actions.js` 尚未接入 `main.node.js`；Phase 2B.2 资源管理保持 `BLOCKED`，Phase 2C 保持 `NOT APPROVED`，D1 继续暂停等待 Bot.js 官方回复，真实设备输入实测 `NOT APPROVED`。
- 本地 fake-backend 通过不等同设备输入验证通过；真实无障碍手势回调/权限/Android duration 边界仍为 `NOT_TESTED` / `UNKNOWN`。
- 详细设计与补正内容见 `reports/phase-2b-3-2-actions-module.md`、`reports/phase-2b-3-2-1-actions-correction.md` 和 `reports/phase-2b-3-2-2-status-field-correction.md`。