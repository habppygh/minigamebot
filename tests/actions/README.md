# Actions 模块本地单测（Phase 2B.3.2）

本目录存放 `platform/actions.js` 的本地逻辑单测与结果证据。  
本阶段只验证 JS 队列、超时、坐标校验、错误分类、accessibility 后端映射和日志/诊断逻辑；**不调用真实 accessibility/device/shell/root_automator，不执行任何设备输入动作**。

## 文件

| 文件 | 内容 |
| --- | --- |
| `unit.node.js` | 注入 fake backend / fake screen 的本地 Node 单测（75 项检查） |
| `out/phase2b3_2_unit.result.json` | 最近一次运行结果（passed/failed/total、逐项检查、未处理 rejection 记录） |

## 运行

```powershell
Set-Location D:\MiniGameBot
node tests\actions\unit.node.js
```

预期输出：`phase2b3_2 unit passed=75 failed=0 total=75`，退出码 0。  
本地单测使用 Node 内置能力，不安装第三方依赖，不会修改设备状态。

## 覆盖重点

1. **调用方 in-flight 超时不释放队列**：A 超时后 `blockedByPending=true`、`inFlight` 仍占用；B 仅排队不调用 backend；A 迟到 resolve/false/reject 后才释放并启动 B。
2. **queued 超时安全移除**：从未下发的等待项被移除并返回 `ACTIONS_TIMEOUT_QUEUED`，后续队列继续。
3. **单队列 FIFO**：任意时刻 backend 最大并发 1。
4. **参数/屏幕边界**：屏幕像素半开区间 `[0,width) × [0,height)`；每次执行重新读取屏幕；竖屏/横屏切换后按新尺寸校验。
5. **错误分类**：`ACTIONS_BACKEND_ERROR`、`ACTIONS_REJECTED`、`ACTIONS_PROTOCOL_ERROR`、`ACTIONS_QUEUE_FULL`、`ACTIONS_MODULE_UNAVAILABLE`、`ACTIONS_BACKEND_UNAVAILABLE` 等。
6. **accessibility 映射**：fake module 验证 click/longClick/press/swipe/performGesture/performGestures/StrokeDescription/performGlobalAction；构造时不加载模块。

## 边界

- 不提交 APK、DEX、截图、个人文件或 Token。
- `platform/actions.js` 尚未接入 `main.node.js`；Phase 2B.2 资源管理保持 `BLOCKED`，Phase 2C 保持 `NOT APPROVED`，D1 继续暂停等待 Bot.js 官方回复。
- 本地 fake-backend 通过不等同设备输入验证通过；真实无障碍手势回调/权限/Android duration 边界仍为 `NOT_TESTED` / `UNKNOWN`。
- 详细设计与超时生命周期见 `reports/phase-2b-3-2-actions-module.md`。