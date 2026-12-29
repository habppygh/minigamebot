# Phase 2B.3.3 — Actions 设备测试前静态准备与安全门禁审计报告

- 阶段：Phase 2B.3.3（设备测试前静态准备与安全门禁审计）
- 基线提交（也是本阶段唯一提交的父提交）：`87b5af19e03b166f0f6dc70585373e267e3fcfb2`
- 基线父提交：`481dd8ffced30bac3384e1d3dc7f6053e705bcb6`
- 本阶段分支：`main`；起始工作区：干净（`git status --porcelain` 为空）
- 本阶段提交：仅一个独立审计提交（包含本报告与全部审计交付物；由提交后的 `git rev-parse HEAD` 记录到交付摘要；SHA 不能在提交前自包含于本文件）
- 本阶段范围：只做静态源码审计、既有证据核对、前置条件整理、风险登记和未来设备测试计划设计；**不执行任何真实设备输入、不修改生产代码、不接入 `main.node.js`、不进入 Phase 2C**。
- 总体状态：**静态准备与安全门禁审计建议 PASS（等待架构师独立审核）；真实设备输入 NOT TESTED；真实设备输入授权 NOT APPROVED。**

## 1. 阶段状态表（最终裁定建议）

| 项目 | 状态 | 依据/说明 |
| --- | --- | --- |
| Phase 2B.3.1 输入 API 静态审计 | PASS（维持） | 既有报告与本轮可读证据一致；未修改 |
| Phase 2B.3.2 Actions 初版 | PASS（维持） | 既有验收基线提交 |
| Phase 2B.3.2.1 生命周期与诊断补正 | PASS（维持） | 既有验收基线提交 |
| Phase 2B.3.2.2 顶层字段补正 | PASS（维持） | 既有验收提交 `87b5af1...` |
| Phase 2B.3.3 静态准备与安全门禁审计 | **PASS（建议，等待独立审核）** | 交付物齐全、静态审计 29/29 通过、fake 单测回归 107/107；无生产代码改动；无真实设备输入 |
| 真实设备输入 | **NOT TESTED** | 本阶段严格禁止真实设备输入；未调用九种动作或任何等价输入 |
| 真实设备输入授权 | **NOT APPROVED** | 本阶段不授予；未来须架构师单独批准 |
| Phase 2B.2 资源管理 | **BLOCKED** | 门禁保持不变 |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 | 门禁保持不变 |
| Phase 2C | **NOT APPROVED** | 本阶段未进入 |
| `main.node.js` 接入 Actions | 未批准 / 未接入 | `main.node.js` 未修改、无 Actions 引用 |
| 模拟器刷新率 | 保持 15 FPS | 未修改任何设备/模拟器配置 |

## 2. 基线、变更范围与审计方法

### 2.1 Git 基线核对（开始阶段时）

| 检查 | 结果 |
| --- | --- |
| 当前分支 | `main` |
| HEAD | `87b5af19e03b166f0f6dc70585373e267e3fcfb2`（与任务书指定基线一致） |
| HEAD^ | `481dd8ffced30bac3384e1d3dc7f6053e705bcb6` |
| 起始工作区 | `git status --porcelain` 为空（干净） |
| 生产入口引用 | `main.node.js` 中 `actions` 匹配数 0；未 require `platform/actions`/`createActions` |

### 2.2 本阶段允许的变更文件清单（提交前检查）

本阶段只新增任务书规定的审计交付物，不修改任何生产代码、既有报告、主 README、tests README 或既有结果 JSON：

1. `tests/actions/device_readiness_audit/README.md`（新增）
2. `tests/actions/device_readiness_audit/api_mapping.md`（新增）
3. `tests/actions/device_readiness_audit/preflight_checklist.md`（新增）
4. `tests/actions/device_readiness_audit/device_test_plan.md`（新增）
5. `tests/actions/device_readiness_audit/risk_register.md`（新增）
6. `tests/actions/device_readiness_audit/evidence/static_audit_check.node.js`（新增）
7. `tests/actions/device_readiness_audit/evidence/static_check_result.json`（新增，静态脚本输出）
8. `tests/actions/device_readiness_audit/evidence/local_unit_regression.result.json`（新增，仓库外临时副本运行既有 fake 单测的结果）
9. `reports/phase-2b-3-3-device-readiness-audit.md`（新增，本报告）

### 2.3 审计方法

- **源码静态核对**：逐段读取当前基线 `platform/actions.js`、`main.node.js`、`tests/actions/unit.node.js`、`tests/actions/out/phase2b3_2_unit.result.json`；核对公开方法、参数校验、边界、默认后端映射、执行/队列/超时/生命周期、错误分类、`getStatus()` 字段。`[STATIC_VERIFIED]`
- **既有 Bot.js 1.0.4 证据核对**：读取 Phase 2B.3.1 既有 `tests/actions_api_audit/evidence/run1/source_snippets.json`、`type_declarations.json`、`api_inventory.json`，对九种动作逐项建立 Actions→Bot.js API 映射，并保留 `UNKNOWN` 与 `DEVICE_NOT_TESTED`。`[STATIC_VERIFIED]`
- **只读静态检查脚本**：编写并运行 `tests/actions/device_readiness_audit/evidence/static_audit_check.node.js`；仅用 Node 16 文件读取、字符串/正则检查、只读 `git` 查询，不 require `accessibility`/`device`，不触发任何输入。
- **允许范围 fake 单测回归**：将基线 `platform/actions.js` 与 `tests/actions/unit.node.js` 复制到仓库外临时目录，以相同相对路径用官方 Node.js v16.14.0 运行，避免改写仓库内已跟踪的 `tests/actions/out/phase2b3_2_unit.result.json`；仅使用 fake backend/fake screen。`[LOCAL_TEST_VERIFIED]`
- **禁止项遵守**：未调用九种真实输入动作或封装；未使用 Shell `input`、ADB input 或 MCP 操作界面；未调用 `accessibility.enableService()`、未改无障碍/Android/模拟器设置；未修改 APK；未修改生产代码；未接入 `main.node.js`；未进入 Phase 2C；未执行任何真实设备输入测试。

## 3. 任务 A — 基线与 Actions 源码核对结果

| 核对项 | 审计结果 | 源码/证据位置 | 标签 |
| --- | --- | --- | --- |
| 未接入 `main.node.js` | `main.node.js` 不含 `platform/actions`/`createActions` 引用；只加载既有 fs/path/core/utils/config/logger/device/capabilities 模块 | `main.node.js`；静态脚本 `main_does_not_require_actions` | `STATIC_VERIFIED` |
| accessibility 延迟加载 | 模块顶层不 require `accessibility`/`./device`；`require('accessibility')` 仅在 `createAccessibilityBackend` 的默认 `loadModule()` 内部；`require('./device')` 仅在 `createActions` 内部默认 `getScreenInfo` | `platform/actions.js:376-380, 478-489`；静态脚本对应懒加载断言 | `STATIC_VERIFIED` |
| 构造阶段无输入 | `createActions` 构造时只创建 backend 包装对象；不调用 `backend.dispatch`、不调用 `getScreenInfo`/`readDeviceInfo`、不加载真实模块 | `platform/actions.js:478-489, 846-883`；既有 fake 单测“构造默认 accessibility 后端时不加载模块” | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| 每次执行动态读取屏幕 | `execute(entry)` 每次调用 `readScreenSnapshot(getScreenInfo)`，随后 `validateBounds`；无缓存屏幕尺寸；`getScreenInfo` 默认每次 `readDeviceInfo()` | `platform/actions.js:344-362, 846-858`；静态脚本 `execute_reads_screen_every_action` | `STATIC_VERIFIED` |
| 半开区间坐标校验 | `p.x < 0 || p.x >= screen.width || p.y < 0 || p.y >= screen.height` 即拒绝；tap/longPress/press 校单点，swipe 校起终点，gesture 校全部 points，gestures 校所有 strokes 全部 points，globalAction 不校坐标 | `platform/actions.js:309-342`；静态脚本 `bounds_half_open_interval` | `STATIC_VERIFIED` |
| 方向/尺寸变化风险 | 动作前重读屏幕可降低风险，但读取快照与真正 `backend.dispatch` 之间仍有时间窗（TOCTOU）；坐标按像素直传，不做 dp/density 或方向转换；当前固定 720×1280 竖屏仅为环境约束，未在设备实测旋转 | `platform/actions.js:309-342, 846-866`；`api_mapping.md`；`risk_register.md` R09/R10 | `STATIC_VERIFIED`（风险 `POSSIBLE`） |
| 队列/并发 | 单一 `inFlight` + FIFO 队列；`pump()` 中 `if (inFlight) return;`，设置 `inFlight = entry` 后执行并 `return`；`maxQueueSize=32`，满队列 `ACTIONS_QUEUE_FULL` | `platform/actions.js:885-965`；静态脚本 `queue_single_inflight_fifo_pump`/`submit_queue_limit_and_timer` | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| 超时保护 | queued 超时从队列移除、不下发并 `pump()`；in-flight 超时仅设置 `callerTimedOut`、记录 `timedOutAtMs`、`blockedByPending=true`，拒绝调用方，不清空 `inFlight`、不调用 `pump()` | `platform/actions.js:556-666`；静态脚本 `in_flight_timeout_never_unlocks_queue`/`queued_timeout_removes_without_dispatch`；既有 fake 单测 | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| 底层 Promise 生命周期 | `execute` 捕获同步 throw 进 `finish(sync_error)`；对返回值 `Promise.resolve(returned).then(finish value, finish rejected)`；非 boolean → `ACTIONS_PROTOCOL_ERROR`，true 成功，false → `ACTIONS_REJECTED`；`finish` 仅在底层 settle 后清空 `inFlight` 并 `pump()` | `platform/actions.js:711-883`；静态脚本 `execute_handles_sync_throw_and_promise_reject`/`finish_only_release_after_underlying_settle` | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| `getStatus()` 顶层 `underlyingSettled` | 顶层 `underlyingSettled: inFlight ? false : null`；顶层 `cancelRequested:false`、`cancelConfirmed:false`；`inFlight` 内 `underlyingPending:true`、`underlyingSettled:false`、cancel 标志 false | `platform/actions.js:1018-1055`；静态脚本 `status_top_level_underlying_settled`/`status_lifecycle_fields_complete`；既有单测四状态 | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| `BACKEND_STUCK` 只诊断不解锁 | `diagnoseBackendState`：`stuck = callerTimedOut && elapsedMs >= cfg.stuckThresholdMs`（默认 30000ms）；返回 `BACKEND_BUSY`/`BACKEND_STUCK`；函数内无 `inFlight = null`、无 `pump()`；达到阈值不清队列 | `platform/actions.js:1003-1016`；静态脚本 `backend_stuck_diagnostic_only`；既有单测“达到阈值后等待仍不自动释放队列” | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| `timedOutAt` 精度 | `onTimeout` 记录 `entry.timedOutAtMs = Date.now()`；`getStatus().inFlight.timedOutAt` 用 `new Date(inFlight.timedOutAtMs).toISOString()`；不随读取状态时间变化 | `platform/actions.js:620-623, 1036-1038`；静态脚本 `timedOutAt_uses_recorded_time`；既有单测 `timedOutAt` 一致 | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |
| 权限错误分类 | 明确模式（含 `accessibility service is not enabled`、`bind_accessibility_service` 等）→ `ACTIONS_PERMISSION_DENIED` 并保留 `matchedRule`/`originalName`/`originalMessage`/`cause`；其他错误 → `ACTIONS_BACKEND_ERROR` 保留原始消息/cause | `platform/actions.js:668-709`；静态脚本 `permission_error_classification_and_fallback`；既有 fake 单测 | `STATIC_VERIFIED` + `LOCAL_TEST_VERIFIED` |

**任务 A 结论**：当前基线源码与已验收的 Phase 2B.3.2.2 状态一致；未发现队列安全不变量被破坏，也未发现本阶段生产代码被改动。`[STATIC_VERIFIED]`

## 4. 任务 B — 九种动作 API 映射结论

完整逐项表见 `tests/actions/device_readiness_audit/api_mapping.md`。九种动作均完成了公开方法→内部 kind→默认后端 Bot.js 1.0.4 API 的静态映射，且每种都记录了公开方法、底层 API、参数映射、参数校验、返回值、异常行为、超时行为、权限依赖、静态证据、设备验证状态十个字段；所有设备验证状态均为 `DEVICE_NOT_TESTED`。

| Actions 方法 | 底层 API | 关键静态结论 |
| --- | --- | --- |
| `click` | `accessibility.click(x,y)` | `tap`；单点有限数/边界校验；Bot.js 实际转 `press(x,y,TAB_TIMEOUT)`→手势 Promise；true 仅回调完成，不代表 UI 变化 |
| `longClick` | `accessibility.longClick(x,y)` | `longPress`；单点校验；Bot.js 实际转 `press(x,y,LONG_PRESS_TIMEOUT)`→手势 Promise |
| `press` | `accessibility.press(x,y,durationMs)` | 正有限 duration（无范围限制）；单点边检；Bot.js `performGesture([{x,y}],duration)` |
| `swipe` | `accessibility.swipe(x1,y1,x2,y2,durationMs)` | 四点有限数、起终点边检、duration 正有限；Bot.js 两点路径手势 Promise |
| `gesture` | `accessibility.performGesture(points,durationMs,delayMs)` | points 非空有限点、全部边检、duration 正有限、delay 默认 0 非负；Bot.js 内部 `StrokeDescription`+`performGestures` |
| `gestures` | `new accessibility.StrokeDescription(...)` + `accessibility.performGestures(strokes)` | strokes 非空、每 stroke points 非空且全部边检、duration/delay 校验；缺少 `StrokeDescription` 或 `performGestures` 报后端不可用；多手势实际语义 `UNKNOWN` |
| `globalAction` | `accessibility.performGlobalAction(action)` | action 为 trim 后非空字符串或非负整数；无白名单/无坐标校验；Bot.js 同步 boolean，Actions 包装 Promise；未知字符串/数值行为 `UNKNOWN` |
| `back` | `accessibility.performGlobalAction('back')` | Actions 不直接调 Bot.js `back()`，但 Bot.js wrapper 同样转 `performGlobalAction('back')`；同步 boolean 包装为 Promise |
| `home` | `accessibility.performGlobalAction('home')` | 同 `back`，转 `performGlobalAction('home')` 并包装为 Promise |

共享语义已逐条写入 `api_mapping.md`：九种动作统一校验/错误码/超时/队列生命周期；全部需要 Bot.js 无障碍服务；Bot.js 手势 Promise 无 JS reject/timeout/cancel；`globalAction` 同步 boolean 由 Actions 包装为 Promise。所有真实设备动作验证状态为 `DEVICE_NOT_TESTED`，底层时长/路径/多手势/未知枚举语义保留 `UNKNOWN`。

## 5. 任务 C — 设备测试前置条件与安全门禁结论

完整清单见 `tests/actions/device_readiness_audit/preflight_checklist.md`，覆盖 C1–C5：

- **C1 Accessibility Service**：系统侧只读检查（`accessibility_enabled`、`enabled_accessibility_services`、`dumpsys accessibility`、设备/进程匹配）与 Node 侧只读检查（`enabled===true`、`service!==null`）分别记录并比对；失效、解绑、撤销、单侧不一致时立即停止；不调用 `enableService()`、不修改无障碍设置。本阶段未执行任何设备/Node 运行时检查（`NOT EXECUTED`）。
- **C2 Actions 后端**：延迟加载、构造不加载模块、真实模块可加载性只读检查、九种所需 API 类型存在、模块/API 缺失明确错误码（`ACTIONS_MODULE_UNAVAILABLE` / `ACTIONS_BACKEND_UNAVAILABLE`）、权限错误明确分类与普通错误回退；C2 只在批准后做只读模块/API 检查，不调用 `dispatch` 验证存在性。本阶段静态/fake 部分已验证，设备运行时 `NOT EXECUTED`。
- **C3 屏幕状态**：动作前读取宽高/方向并记录，必须在 `[0,width) × [0,height)` 内；禁止写死/过期坐标；屏幕尺寸/方向改变立即停止；保持 15 FPS，不修改模拟器配置；Actions 不做 dp/density 转换，实际像素映射需未来设备观察。本阶段设备读取 `NOT EXECUTED`。
- **C4 测试界面**：必须由架构师指定 whitelist 专用、可逆、无账号/支付/删除的安全界面；禁止游戏、支付/购买/下单/充值、账号注销/退出/删除、系统权限/安全确认、锁屏/电源等高风险/不可逆界面；本阶段不得自行打开或操作界面。本阶段 `NOT EXECUTED`。
- **C5 并发与异常**：单 FIFO 队列串行、队列满处理、in-flight 超时后队列锁定、`BACKEND_STUCK` 只诊断不解锁、服务突然失效/界面意外切换/权限弹窗或系统浮层立即停止、异常后不强行恢复队列/不新建第二实例绕过；要求完整记录状态与错误。Actions 内部不变量已静态/本地确认，设备侧异常场景 `NOT EXECUTED`。

## 6. 任务 D — 未来设备测试计划结论

见 `tests/actions/device_readiness_audit/device_test_plan.md`。计划严格按任务书顺序设计：

1. Accessibility Service 状态确认（只读）
2. 后端加载与只读状态确认（只读，不派发）
3. `globalAction`（含 `globalAction('back'/'home')`、`back()`、`home()` 安全测试）
4. `click`
5. `longClick`
6. `press`
7. `swipe`
8. `gesture`
9. `gestures`
10. 错误 / timeout / pending / 异常停止场景

每项均包含目的、前置条件、测试界面要求、输入参数、预期底层返回、预期可观察界面变化、如何确认动作真正发生、如何确认未误触其他区域、失败停止条件、是否需要人工确认；并明确成功标准必须同时满足 Actions 返回成功、底层 settle、独立观察到的预期界面变化、无非预期界面变化/误触。禁止把 Promise resolve 当界面成功；观测不可靠时标 `UNKNOWN` 不得 PASS。步骤 10 只主动执行安全的预派发校验项，明确禁止故意制造真实设备永久 pending、撤销无障碍服务或触发高危系统界面；无法安全复现的设备项保持 `DEVICE_NOT_TESTED`/`UNKNOWN`。

## 7. 任务 E — 风险登记结论

见 `tests/actions/device_readiness_audit/risk_register.md`，已覆盖任务书要求的 16 项风险（R01–R16），每项含风险描述、已知证据、影响、发生条件、检测方式、建议防护、状态（`CONFIRMED`/`POSSIBLE`/`UNKNOWN`）、是否需要设备实测：

- `CONFIRMED`（4）：R04 底层 API 同步抛错（机制已在源码/本地确认）、R07 调用方 timeout 但底层仍执行、R08 `BACKEND_STUCK` 只诊断不解锁、R11 多动作串行保护。
- `POSSIBLE`（11）：R01 无障碍服务解绑/不可用、R02 `service=null`、R03 模块加载失败、R05 Promise reject、R06 Promise 永久 pending、R09 屏幕旋转/尺寸变化、R10 坐标越界/坐标映射、R12 目标界面意外切换、R13 权限弹窗/系统浮层、R14 resolve 但界面无变化、R15 成功但作用于错误控件。
- `UNKNOWN`（1）：R16 底层手势时长/路径/参数限制未知。
- 未把未知底层参数限制或未在设备观察的行为写成已确认缺陷；`CONFIRMED` 明确表示当前源码/本地 fake 已确认的行为或安全不变量，不代表设备故障已发生。

## 8. 测试执行情况

### 8.1 只读静态审计脚本

- 脚本：`tests/actions/device_readiness_audit/evidence/static_audit_check.node.js`
- 运行运行时：Node.js `v16.14.0`、V8 `9.4.146.24-node.20`、win32/x64（与目标运行时一致）
- 执行内容：基线/分支/父提交核对、tracked/untracked 范围核对、`main.node.js` 未接入 Actions、Actions 顶层延迟加载、`accessibility`/`./device` 懒加载位置、构造不派发、禁止 API 检查、每次执行重读屏幕/半开区间边界、九种公开方法与底层映射、队列/pump/队列满/超时锁定/`finish` 仅 settle 释放、`getStatus()` 生命周期字段与 `underlyingSettled`、`timedOutAt`、`BACKEND_STUCK` 仅诊断、权限分类/回退、既有单测/结果 JSON 元数据、交付物完整性。
- 结果：**29/29 PASS，0 failed；conclusion=PASS**（详见 `evidence/static_check_result.json`）。
- 注：静态脚本不加载真实 `accessibility` / `device`，不触发任何输入；只读 git 查询仅用于确认基线和变更范围。

### 8.2 允许范围的 fake 单测回归

- 原因：直接运行仓库 `tests/actions/unit.node.js` 会改写已跟踪的 `tests/actions/out/phase2b3_2_unit.result.json`，不符合本阶段只新增审计交付物的要求。
- 方法：将基线 `platform/actions.js` 与 `tests/actions/unit.node.js` 复制到仓库外临时目录，保持相对路径，使用官方 Node.js v16.14.0 运行；仅 fake backend/fake screen。
- 结果：**107/107 PASS，failed=0，total=107，unhandledRejections=[]**；runtime `node=v16.14.0`、`v8=9.4.146.24-node.20`、`platform=win32`、`arch=x64`（详见 `evidence/local_unit_regression.result.json`）。
- 仓库内既有 `tests/actions/out/phase2b3_2_unit.result.json` 保持未修改（Phase 2B.3.2.2 既有证据，Node v16.14.0 107/107 PASS）。

### 8.3 未执行的测试

- **未执行任何真实设备输入测试**：`click`、`longClick`、`press`、`swipe`、`gesture`、`gestures`、`globalAction`、`back`、`home` 均未在 MuMu/真机执行。
- **未执行 C1–C4 的设备运行时前置检查**（设备/无障碍/屏幕状态/测试界面均未由本阶段实际操作或打开）。
- **未执行任何 MCP、ADB input、Shell `input`、`accessibility` 输入或 `enableService()`**。
- 因此真实设备输入与授权状态保持 `NOT TESTED` / `NOT APPROVED`。

## 9. 未解决问题、风险与限制

### 9.1 未解决/待确认问题（保留 `UNKNOWN` / `DEVICE_NOT_TESTED`）

1. **底层参数限制**：Android `GestureDescription` 对 duration 上下限、路径长度/点数、stroke 数量、delay、重叠/交错手势的限制未从现有证据确认；Actions 只做正有限/非负有限/非空校验，未加范围限制。
2. **未知 `globalAction` 行为**：Actions 接受任意非空字符串或非负整数，Bot.js 源码未显式白名单；未知字符串/数值传入 Android 的实际行为未确认（`UNKNOWN`）。未来测试只使用批准的安全动作（如 `back`/`home`），不得枚举未知/高风险动作。
3. **真实设备回调时机与异常文案**：Bot.js `performGesture(s)` 的 `onCompleted`/`onCancelled` 回调时机、服务被解绑时的真实错误文本/行为未在设备观察；需未来只读预检与受控测试记录。
4. **真实像素/控件映射**：当前环境 720×1280 竖屏、Actions 像素直传、不做 dp/density/方向转换；目标控件像素位置和状态栏/导航栏偏移未在设备验证。
5. **界面观察通道**：未来设备测试必须由架构师指定只读观测通道与 whitelist 测试界面；本阶段未打开/操作界面，无法确认具体观测实现。
6. **历史证据边界**：Phase 2B.2 的截屏/无障碍绑定恢复记录只作为环境背景；Actions 手势/全局动作的设备行为没有历史实测可替代本阶段新测试。

### 9.2 限制

- 本报告所有“通过”仅指静态准备与安全门禁审计的文档/静态检查/本地 fake 逻辑层面，不表示真实设备输入已验证。
- 本轮未修改 `platform/actions.js`、`main.node.js`、`platform/screen-provider.js`、`platform/device.js`、冻结模块、既有报告/README/结果 JSON，也未修改 APK、Android/无障碍设置或模拟器配置。
- 本报告不授予任何真实设备输入权限，也不构成 Phase 2C 批准。

## 10. 需要架构师裁定的事项

1. 是否接受本阶段 Phase 2B.3.3 静态审计为 **PASS**（本报告建议 PASS；所有静态检查/本地 fake 回归通过，无静态阻断项）。
2. 是否批准进入下一次受控设备测试准备/执行（如批准，请指定：测试界面 whitelist、只读观察通道、允许动作子集、超时/停止策略、是否允许任何超时/异常自然场景记录）。
3. 对 `UNKNOWN` 项（R16 手势参数限制、未知 `globalAction`、真实回调时机/文案）是否要求单独的安全边界测试，或维持 `UNKNOWN`/`DEVICE_NOT_TESTED`。
4. 确认门禁维持：Phase 2B.2 资源管理 `BLOCKED`；D1 Accessibility Screenshot 暂停等待 Bot.js 官方回复；Phase 2C `NOT APPROVED`；模拟器刷新率 15 FPS；真实设备输入仍 `NOT APPROVED / NOT TESTED`，直到架构师明确批准。

## 11. 最终结论

Phase 2B.3.2/2B.3.2.1/2B.3.2.2 的 Actions 本地逻辑与安全不变量已验收；本阶段完成 Phase 2B.3.3 设备测试前静态准备、九种动作 API 静态映射、前置条件/安全门禁、未来设备测试计划和 16 项风险登记。静态检查 29/29 PASS、Node v16.14.0 下 fake 单测回归 107/107 PASS；未执行任何真实设备输入，未修改生产代码或设备配置。**建议 Phase 2B.3.3 静态审计 PASS；真实设备输入 NOT TESTED / NOT APPROVED；停止并等待架构师独立审核。**