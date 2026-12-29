# Phase 2B.3.3 — 设备测试前静态准备与安全门禁审计

本目录是 Phase 2B.3.3 的静态审计交付物（基线 `87b5af19e03b166f0f6dc70585373e267e3fcfb2`）。

**本阶段没有执行任何真实设备输入，没有修改生产代码、设备设置、无障碍设置、模拟器刷新率或 APK，也没有接入 `main.node.js` 或进入 Phase 2C。** 本目录中的“设备测试计划/前置检查清单”都是未来测试的设计与门禁，不是执行记录。

## 目录内容

| 文件 | 内容 |
| --- | --- |
| `README.md` | 本说明与审计结论摘要 |
| `api_mapping.md` | 任务 B：九种动作（`click`、`longClick`、`press`、`swipe`、`gesture`、`gestures`、`globalAction`、`back`、`home`）到 Bot.js 1.0.4 Accessibility API 的逐项静态映射、参数/返回/异常/超时/权限依赖与 `DEVICE_NOT_TESTED` 标记 |
| `preflight_checklist.md` | 任务 C：C1 Accessibility Service、C2 Actions 后端、C3 屏幕状态、C4 测试界面安全、C5 并发/异常停止前置门禁 |
| `device_test_plan.md` | 任务 D：未来获准后的设备测试顺序（1 服务状态 → 2 后端只读 → 3 globalAction → 4 click → 5 longClick → 6 press → 7 swipe → 8 gesture → 9 gestures → 10 错误/超时/异常停止），逐项目的/前置/输入/预期返回/界面观察/误触确认/停止条件/人工确认 |
| `risk_register.md` | 任务 E：16 项风险登记（证据、影响、触发条件、检测、防护、状态、是否需要设备实测） |
| `evidence/static_audit_check.node.js` | 只读静态审计脚本（不加载 `accessibility`/`device`、不触发设备输入）；读取源码与既有证据并执行 29 项静态断言 |
| `evidence/static_check_result.json` | 上述脚本在 Node.js v16.14.0 的静态检查结果（基线 commit、源码哈希、逐项 check） |
| `evidence/local_unit_regression.result.json` | 在仓库外临时副本运行既有 `tests/actions/unit.node.js`（fake backend/fake screen）得到的 Node.js v16.14.0 回归结果（107/107 PASS），不修改仓库既有 `tests/actions/out/phase2b3_2_unit.result.json` |

阶段报告位于仓库根目录的 `reports/phase-2b-3-3-device-readiness-audit.md`。

## 证据标签

- `STATIC_VERIFIED`：通过当前基线源码、类型声明或只读静态检查确认。
- `LOCAL_TEST_VERIFIED`：通过本地 fake backend/fake screen 单测或静态脚本确认；**不等于设备验证**。
- `DEVICE_VERIFIED`：本阶段**不得新增**（没有执行真实设备输入）。
- `DEVICE_NOT_TESTED`：设备端行为未验证；本阶段所有真实输入动作均使用此标签。
- `UNKNOWN`：底层实现/参数语义/设备表现无法从当前证据确定，不能写成已确认缺陷或已验证成功。

## 审计结论摘要

### 任务 A — 基线与 Actions 源码核对

- 起始基线：分支 `main`、HEAD `87b5af19e03b166f0f6dc70585373e267e3fcfb2`、父提交 `481dd8ffced30bac3384e1d3dc7f6053e705bcb6`、工作区干净（起始核对结果）；本阶段只新增审计交付物与阶段报告。
- `main.node.js` 未 require `platform/actions` 或 `createActions`；Actions 未接入主入口。`[STATIC_VERIFIED]`
- `platform/actions.js` 顶层不加载真实 `accessibility` / `./device`；默认 `accessibility` 仅在 `createAccessibilityBackend` 的 `loadModule()` 中延迟 `require`，`createActions` 构造阶段不派发动作/不输入。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- 每次 `execute` 都重新读取屏幕宽高并校验半开区间 `[0,width) × [0,height)`；没有缓存尺寸，没有 dp/density 转换；读取屏幕与实际 dispatch 之间存在 TOCTOU 风险 `[STATIC_VERIFIED]`。
- 单 FIFO 队列、单 `inFlight`、队列满 `ACTIONS_QUEUE_FULL`；in-flight 调用方超时只拒绝调用方、不清空 `inFlight`、不调用 `pump()`；只有底层 Promise settle 后 `finish()` 释放队列；queued 超时移除且不下发。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- `getStatus()` 顶层有 `underlyingSettled`（空闲 `null`、占用 `false`）、`cancelRequested:false`、`cancelConfirmed:false`、`backendState`、`stuckDiagnosed`、`stuckThresholdMs`、`backendElapsedMs`；`inFlight.timedOutAt` 使用首次超时记录的 `timedOutAtMs` 转 ISO。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- `BACKEND_BUSY` / `BACKEND_STUCK` 只由 `diagnoseBackendState` 计算；达到 `stuckThresholdMs`（默认 30000 ms）且调用方已超时后只诊断 `BACKEND_STUCK`，不清空 `inFlight`、不释放队列。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`
- 明确无障碍服务/权限错误模式归类 `ACTIONS_PERMISSION_DENIED` 并保留原始信息；普通错误归 `ACTIONS_BACKEND_ERROR`。`[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]`

### 任务 B — 九种动作 API 映射

九种动作均已完成源码映射，详见 `api_mapping.md`：
`click`→`tap`→`accessibility.click(x,y)`；`longClick`→`longPress`→`accessibility.longClick(x,y)`；`press`→`accessibility.press(x,y,durationMs)`；`swipe`→`accessibility.swipe(...)`；`gesture`→`accessibility.performGesture(points,durationMs,delayMs)`；`gestures`→`StrokeDescription` 数组→`accessibility.performGestures(strokes)`；`globalAction`→`accessibility.performGlobalAction(action)`；`back`/`home`→`performGlobalAction('back'/'home')`。

- 所有动作都遵循统一参数校验、半开区间坐标校验（`globalAction` 除外）、统一 Promise 返回/错误分类/超时生命周期。
- Bot.js 1.0.4 的手势 Promise 正常只有 resolve(true/false)，无 JS reject/timeout/cancel；`performGlobalAction` 同步返回 boolean，`back`/`home` 的底层 wrapper 也调用 `performGlobalAction('back'/'home')`。`[STATIC_VERIFIED]`
- 所有动作的真实设备状态：`DEVICE_NOT_TESTED`；Duration/路径/多 stroke/未知 `globalAction` 等底层限制标 `UNKNOWN`。

### 任务 C — 设备测试前置条件与安全门禁

`preflight_checklist.md` 完整列出 C1–C5：
- C1 系统侧与 Node 侧分别检查，不调用 `enableService()`、不修改无障碍设置；系统/Node 任一侧不满足立即停止。
- C2 后端延迟加载、模块/API 存在性只读检查、加载失败/API 缺失/权限分类/保留原始错误。
- C3 动作前重读屏幕宽高与方向，半开区间校验，禁用固定/过期坐标，屏幕变化立即停止。
- C4 只使用架构师指定的专用可逆测试界面，严禁支付/订单/账号注销退出/删除/系统权限/安全确认/不可逆界面；本阶段不打开或操作界面。
- C5 串行队列、队列满、in-flight 超时锁队列、`BACKEND_STUCK` 只诊断不解锁、服务突然失效/界面意外切换/系统浮层停止规则。

**本阶段未执行 C1–C4 的设备运行时检查**（全部 `NOT EXECUTED` / `DEVICE_NOT_TESTED`）；C5 的 Actions 内部不变量已由静态与 fake 单测确认，真实设备异常行为仍需未来受控测试。

### 任务 D — 未来设备测试计划

`device_test_plan.md` 按任务书要求给出 1–10 顺序及每项的目的、前置条件、测试界面要求、输入参数、预期底层返回、预期可观察界面变化、如何确认动作真正发生、如何确认未误触其他区域、失败停止条件、是否需要人工确认。成功标准强制同时满足：Actions 调用/返回成功、底层 settle、独立观察到的预期界面变化、无非预期界面/误触；无法可靠观察界面时标 `UNKNOWN`，不得 PASS。

### 任务 E — 风险登记

`risk_register.md` 登记 16 项风险（R01–R16）：
- `CONFIRMED`（4）：底层 API 同步抛错机制（R04）、调用方 timeout 但底层仍执行（R07）、`BACKEND_STUCK` 只诊断不解锁（R08）、多动作串行保护（R11）。
- `POSSIBLE`（11）：服务解绑/不可用（R01）、`service=null`（R02）、模块加载失败（R03）、Promise reject（R05）、Promise 永久 pending（R06）、屏幕旋转/尺寸变化（R09）、坐标越界/坐标映射（R10）、目标界面意外切换（R12）、权限弹窗/系统浮层（R13）、resolve 但界面无变化（R14）、命中错误控件（R15）。
- `UNKNOWN`（1）：底层手势时长/路径/参数限制（R16）。

所有设备发生概率或底层语义未确认项均未写成已确认缺陷。

## 本阶段状态表

| 项目 | 状态 |
| --- | --- |
| Phase 2B.3.3 静态准备与安全门禁审计 | **PASS（建议，等待架构师独立复核）** |
| 真实设备输入 | **NOT TESTED** |
| 真实设备输入授权 | **NOT APPROVED** |
| Phase 2B.3.1 输入 API 静态审计 | PASS（维持原裁定） |
| Phase 2B.3.2 / 2B.3.2.1 / 2B.3.2.2 Actions | PASS（维持原裁定） |
| Phase 2B.2 资源管理 | **BLOCKED** |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 |
| Phase 2C | **NOT APPROVED** |
| 模拟器刷新率 | 保持 15 FPS |

## 如何复现静态检查与允许的本地回归

在基线/批准工作区（PC，不连接设备）使用 Node.js 16.14.0：

1. 运行只读静态审计脚本（不加载 `accessibility`/`device`）：
   `node tests/actions/device_readiness_audit/evidence/static_audit_check.node.js`
   输出 `evidence/static_check_result.json`；本次应为 29/29 PASS。
2. 运行允许范围的 fake 单测回归（不要在仓库目录直接运行，避免改写已跟踪的 `tests/actions/out/phase2b3_2_unit.result.json`）：
   - 复制 `platform/actions.js` 与 `tests/actions/unit.node.js` 到仓库外临时目录，保持相同相对路径；
   - 用 Node.js 16.14.0 运行临时副本的 `tests/actions/unit.node.js`；
   - 本次结果 `107/107 PASS`、`failed=0`、`unhandledRejections=[]`、runtime `v16.14.0`；副本结果保存在 `evidence/local_unit_regression.result.json`。

## 限制声明

- 本目录只做静态源码审计与已有证据核对；没有运行任何真实设备动作（点击、长按、按压、滑动、路径手势、多手势、返回、Home、globalAction 均未在设备执行）。
- 没有调用 MCP 设备操作、ADB input/Shell `input`、`accessibility.enableService()`，没有修改 Android 设置、无障碍设置、模拟器刷新率、APK 或生产代码。
- 历史 Phase 2B.2 设备证据只作为环境/约束背景，不代表本阶段新测试结果，也不作为 Actions 输入验证。
- 架构师独立审核前，本目录不能作为设备输入授权依据。