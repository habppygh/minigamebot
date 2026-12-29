# Phase 2B.3.3 — 设备测试前置条件与安全门禁（Preflight Checklist）

- 基线：`87b5af19e03b166f0f6dc70585373e267e3fcfb2`
- 适用范围：未来获得架构师单独批准的 Actions 真实设备输入测试；**本阶段只整理清单，不执行设备检查，不执行任何输入**。
- 本阶段状态：PC 静态核对项已按源码/既有证据完成；所有需要连接到 MuMu/Bot.js 运行时的前置项在本阶段均为 `NOT EXECUTED`（等待架构师批准后另行执行）。
- 证据标签：`STATIC_VERIFIED` / `LOCAL_TEST_VERIFIED` / `DEVICE_NOT_TESTED` / `UNKNOWN` / `NOT EXECUTED`。

## 0. 总门禁（开始任何设备操作前必须全部满足）

| 门禁 | 要求 | 本阶段状态 |
| --- | --- | --- |
| G0 批准 | 架构师明确批准 Phase 2B.3.3 静态报告并另行批准下一次受控设备输入测试；本静态报告本身不构成设备输入授权 | `NOT APPROVED`（本阶段不执行） |
| G1 基线 | 设备测试在批准的干净 commit 上运行，记录 commit SHA；不得修改 `platform/actions.js`、`main.node.js`、`platform/screen-provider.js`、冻结模块 | 待设备测试开始时复核；当前基线 `87b5af19e03b166f0f6dc70585373e267e3fcfb2` |
| G2 环境 | Bot.js 1.0.4 / Node.js 16.14.0 / V8 9.4 / Android 12 SDK 32 / MuMu / 720×1280 竖屏 / 15 FPS；不得修改模拟器刷新率或其他设备配置 | `DEVICE_NOT_TESTED` |
| G3 范围 | 测试界面与动作参数在测试前写入批准清单；禁止支付、购买、订单、账号注销/退出、删除、系统权限确认、安全确认及任何不可逆界面 | 待设备测试任务书指定 |
| G4 观察 | 必须事先确定独立、可复现的观测方式（专用测试界面事件/状态显示、经批准的只读截图/录屏等）来确认界面是否真的发生变化；不能只用 Promise resolve 判定成功 | 待设备测试任务书指定 |
| G5 停止权 | 任一前置条件不满足、服务失效、界面异常切换、出现权限/系统弹窗或证据不可观察时，立即停止，不自动重试、不改设置、不强行解锁队列 | `STATIC_VERIFIED` 作为规则；设备运行时 `NOT EXECUTED` |

## 1. C1 — Accessibility Service 前置检查

### C1.1 系统侧（只读）

| ID | 检查项 | 只读检查方法（批准后执行） | 通过标准 | 失败/阻断动作 | 证据记录 |
| --- | --- | --- | --- | --- | --- |
| C1-SYS-01 | 无障碍总开关已启用 | 只读查询系统设置 `settings get secure accessibility_enabled`（不写回） | 返回 `1` | 立即停止；不修改设置、不调用 `enableService()` | 命令、原始输出、时间、执行环境 |
| C1-SYS-02 | Bot.js 服务在已启用列表中 | 只读查询 `settings get secure enabled_accessibility_services` | 包含 Bot.js 无障碍服务组件名（结合本机包名/服务名核对） | 停止；记录为 `BLOCKED`；不得自行开启 | 原始输出、组件名匹配 |
| C1-SYS-03 | 系统认为服务已启用并已绑定 | 只读查看 `dumpsys accessibility`（按 Bot.js 包名/组件过滤） | 显示 Enabled 且 Bound（以实际 Android 12 输出字段为准） | 停止；区分“未启用”和“已启用未绑定” | 原始相关行（脱敏，不附截图/Token） |
| C1-SYS-04 | 目标设备/进程匹配 | 只读核对连接的设备、Android 版本、Bot.js 进程/包名与批准环境一致 | Android 12 / SDK 32 / MuMu / 批准版本 | 停止，不切换到未批准设备 | 设备型号、Android 版本、进程标识（不记录隐私） |
| C1-SYS-05 | 测试期间未被撤销或解绑 | 在每个测试步骤前、动作后以及结束前重复 C1-SYS-01 至 C1-SYS-03（或以等价的只读轮询） | 全程保持启用与绑定 | 任何一次失败/变化：立即停止后续动作 | 每次检查时间与结果摘要 |

### C1.2 Node/Bot.js 侧（只读，不调用输入 API）

| ID | 检查项 | 只读检查方法（批准后执行） | 通过标准 | 失败/阻断动作 | 证据记录 |
| --- | --- | --- | --- | --- | --- |
| C1-NODE-01 | 能读取 Bot.js `accessibility` 实例状态 | 在批准的只读脚本中加载 `require('accessibility')` 并按其导出的运行时实例读取状态；不调用任何点击、长按、滑动、手势、globalAction 或 `enableService()` | 能稳定读到当前实例状态，不抛异常 | 加载失败/字段不存在：`BLOCKED`；不得凭猜测推断 | 脚本路径、输出字段、Node/Bot.js 版本 |
| C1-NODE-02 | Node 侧 `enabled` 为真 | 只读读取当前 `accessibility` 实例的 `enabled` 字段 | `enabled === true`（严格布尔真） | 非 true：停止；不调用 `enableService()`、不改系统设置 | 原始类型与值、时间 |
| C1-NODE-03 | Node 侧 `service` 非空 | 只读读取当前 `accessibility` 实例的 `service` 字段 | `service !== null` 且存在可用对象/服务引用（不调用输入方法） | 为 null/undefined：停止；历史经验显示该项不能仅靠系统开关推断 | 类型与是否存在（不导出隐私对象全文） |
| C1-NODE-04 | 系统状态与 Node 状态一致 | 对比 C1-SYS-01/03 与 C1-NODE-02/03 | 系统 Enabled/Bound 且 Node `enabled===true`、`service!==null` | 任一不一致：停止并记录差异，不只信单侧 | 两侧结果并排记录 |
| C1-NODE-05 | 服务未在测试中失效/解绑/撤销 | 每项测试前后重复 C1-NODE-02/03；同时观察输入返回/错误码是否出现 `accessibility service is not enabled` | 全程 true/non-null，且无服务失效异常 | 一旦失效：停止队列等待/后续测试；保留现场日志，不自动恢复服务 | 前后状态、错误码、停止时间 |

> 说明：本阶段没有执行 C1 的任何设备/Node 运行时检查；C1 全部为 `NOT EXECUTED`。`.git` 与当前已授权 PC 上的静态检查不涉及调用无障碍服务。Bot.js 1.0.4 的 `requiresService()` 在 `service` 为空时会抛 `accessibility service is not enabled` `[STATIC_VERIFIED]`，但真实设备报错文本仍需在批准后的只读/受控场景确认。

## 2. C2 — Actions 后端前置检查

| ID | 检查项 | 检查方式 | 通过标准 | 失败/阻断动作 | 证据记录 |
| --- | --- | --- | --- | --- | --- |
| C2-01 | 仓库门禁未破坏 | 只读查看 `main.node.js`、`platform/actions.js`、`platform/screen-provider.js` 的当前 commit 与 git diff | `main.node.js` 未 require Actions；生产文件无未批准修改 | 停止；不自行回滚或改写 | commit、hash、diff 摘要 |
| C2-02 | 默认后端延迟加载语义未被绕过 | 只读确认 `createActions()` 构造不加载真实 `accessibility`；必须在设备脚本中显式调用动作才会进入 `load()` | 构造阶段不调用 `require('accessibility')`、不触发输入；已有 fake 单测覆盖 | 若构造阶段即加载/输入：停止并报告 | 源码行号/本地测试结果（`LOCAL_TEST_VERIFIED`） |
| C2-03 | 真实 `accessibility` 模块可加载 | 在批准的只读预检脚本中 `require('accessibility')`，不调用动作方法 | 模块可加载且非空 | 抛错或空模块：记录 `ACTIONS_MODULE_UNAVAILABLE` 对应条件，停止 | 错误名称/消息、Node 版本 |
| C2-04 | 九种动作所需 API 存在且形态正确 | 只读检查 `click`、`longClick`、`press`、`swipe`、`performGesture`、`performGestures`、`performGlobalAction` 为函数，`StrokeDescription` 为构造函数 | 全部存在且类型正确 | 任一缺失：`ACTIONS_BACKEND_UNAVAILABLE` 级别阻断，停止 | API 名称、typeof 结果 |
| C2-05 | 加载/API 缺失错误分类明确 | 依据 Actions 源码与 fake 测试核对；若设备预检自然遇到加载失败，记录实际错误并对照 | 加载失败为 `ACTIONS_MODULE_UNAVAILABLE`；API 缺失为 `ACTIONS_BACKEND_UNAVAILABLE`；不被误归为权限错误 | 分类不符或证据不足：停止并标 `UNKNOWN` | 源码依据 + fake 测试用例；设备异常原始记录 |
| C2-06 | 权限/服务错误分类准确 | 用既有 fake 测试结果确认 `accessibility service is not enabled` → `ACTIONS_PERMISSION_DENIED`；普通 `Permission denied` → `ACTIONS_BACKEND_ERROR`；不得在设备上故意撤销服务来制造错误 | 明确权限/服务消息 classified 为 `ACTIONS_PERMISSION_DENIED`；普通异常保留 `ACTIONS_BACKEND_ERROR` 和原始消息/cause | 若真实设备出现权限类错误，按 C1 停止并记录，不继续、不自动开启服务 | fake 单测结果（`LOCAL_TEST_VERIFIED`）；设备实际错误（若有） |
| C2-07 | 错误保留原始信息 | 核对 `mapBackendError` 详情包含 `originalName`、`originalMessage`、`cause`（权限类）或原始消息/cause（后端类） | 日志可追溯到底层错误，不吞掉原始信息 | 丢失原始信息：停止并要求补正 | 源码行号、错误对象字段 |

> 注意：C2 的真实模块/API 存在性检查只读；**不得通过调用 `backend.dispatch()` 或任何动作方法**来验证 API 是否存在，因为那会触发真实输入。C2-03/04 若未来获准执行，仅检查模块导出，不派发动作。

## 3. C3 — 屏幕状态前置检查

| ID | 检查项 | 检查方式 | 通过标准 | 失败/阻断动作 | 证据记录 |
| --- | --- | --- | --- | --- | --- |
| C3-01 | 当前屏幕宽高可读且合法 | 在批准的只读脚本中调用只读屏幕信息接口（如现有 `platform/device.js` 的 `readDeviceInfo()`；不产生输入），记录返回 | `ok` 有效且 `width/height` 为正有限数 | 读取失败/宽高非法：停止；Actions 会报 `ACTIONS_SCREEN_UNAVAILABLE` | 宽、高、方向、时间、来源 |
| C3-02 | 屏幕方向明确 | 同上，记录返回方向或按宽高推导的结果 | 明确为竖屏/横屏，与当前 MuMu 720×1280 竖屏环境一致 | 方向不明/与批准环境不符：停止 | 方向字段/推导依据 |
| C3-03 | 禁止使用过期或写死坐标 | 核对未来测试脚本：不得硬编码未经验证的固定坐标；每个动作前重新读取屏幕；坐标必须落在当前屏幕 `[0,width) × [0,height)` | 测试脚本所有坐标均相对当前读取的屏幕/测试界面定义，且经过边界校验 | 发现固定坐标/过期坐标：不执行该测试，修改测试计划后再批准 | 坐标来源说明、每次动作前屏幕快照记录 |
| C3-04 | 尺寸/旋转变化停止规则 | 动作前后比较屏幕宽高与方向 | 全程一致；若变化则停止后续测试 | 任一变化：停止；不把旧坐标继续下发；重新申请测试 | 前后屏幕信息、变化时间 |
| C3-05 | Actions 边界使用半开区间 | 源码/本地测试核对 `[0,width) × [0,height)` 校验；设备测试前不执行越界坐标 | 静态确认边界表达式正确；设备侧不得主动尝试越界输入（除非任务书单独批准安全测试） | 未通过：停止 | 源码行号/本地测试结果（`STATIC_VERIFIED` / `LOCAL_TEST_VERIFIED`） |
| C3-06 | 分辨率/密度语义已知边界 | 记录当前 720×1280 竖屏与 Actions 像素直传、不做 dp/density 转换的事实 | 测试坐标以实际像素为单位，且经独立观测验证对应正确 UI 控件后才继续 | 坐标映射未验证：该测试标 `UNKNOWN`，不得 PASS | 屏幕信息、坐标依据、观察结果 |
| C3-07 | 刷新率/配置未修改 | 只读核对当前刷新率仍为 15 FPS（按批准读取方式），确认测试期间未改模拟器配置 | 保持 15 FPS 基线；Actions 不写死 30/60 FPS 假设 | 配置被修改/无法确认未修改：停止并报告 | 配置读取结果或“未修改”声明 |

## 4. C4 — 测试界面安全要求

| ID | 要求 | 核对方法 | 通过标准 | 禁止/阻断条件 | 证据记录 |
| --- | --- | --- | --- | --- | --- |
| C4-01 | 测试界面明确且已批准 | 架构师在设备测试任务书中指定 whitelist：目标包名/Activity、可见页面、测试区域与预期反应 | 测试前人类确认当前界面与 whitelist 一致 | 未指定/无法确认：`BLOCKED` | 任务书引用、界面前后人工确认记录 |
| C4-02 | 禁止高风险与不可逆界面 | 核对测试界面与计划动作：不得位于游戏、支付/购买/下单/充值、账号登录/注销/退出/删除、系统权限确认/安全确认、锁屏/关机/恢复出厂/清除数据等界面 | 仅使用无账号、无支付、无删除、可逆的专用测试界面 | 任一项命中：绝对不测试；若意外出现立即停止 | 安全核对清单、界面确认 |
| C4-03 | 不得用 `globalAction` 触发高风险动作 | 特别核对 `back`/`home` 只测试安全返回和回桌面；禁止 `power_dialog`、`lock_screen` 等可能引发锁屏/系统对话框的动作；不要枚举未知动作 | 仅测试批准的安全动作与明确预期 | 出现系统权限/安全/锁屏/电源等界面：立即停止 | 动作白名单、实际返回 |
| C4-04 | 测试区域外无误触风险 | 选择有足够边距的专用测试控件/区域；动作前观察屏幕并标记目标与禁触区 | 目标区域与邻近控件、状态栏、导航区、系统浮层保持安全间距 | 无法排除误触支付/删除/权限等高风险控件：不执行 | 屏幕观察记录、坐标依据 |
| C4-05 | 本阶段不打开/操作测试界面 | 本阶段仅编写计划与检查清单；不调用 MCP、ADB、Bot.js 或任何应用操作界面 | 本阶段无任何设备界面动作 | 任何打开/点击/滑动/按键行为均属越权 | 本阶段静态审计范围声明 |
| C4-06 | 可观察、可复现 | 测试前明确如何独立观察界面变化（测试界面自身计数/状态文本/事件日志，或批准的只读截图/录屏），以及如何复现同一初始界面 | 每个测试有可记录的预期可观察变化和复位方式 | 只能看到 Promise resolve 而无法观察界面：该用例标 `UNKNOWN`，不得 PASS | 观察通道说明、测试前后证据 |

## 5. C5 — 并发、超时与异常停止规则

| ID | 规则 | 要求/判定 | 依据 | 本阶段状态 |
| --- | --- | --- | --- | --- |
| C5-01 | 单队列 FIFO，不并发派发 | 所有动作共享一个 Actions 实例/队列；同一时刻最多一个 `inFlight`；测试脚本不得绕过 Actions 直接并发调用多个输入 API | `pump()` 的 `if (inFlight) return`；既有 fake 单测 `maxActive=1` `[STATIC_VERIFIED]` / `[LOCAL_TEST_VERIFIED]` | 静态已核对 |
| C5-02 | 队列满处理 | 默认 `maxQueueSize=32`；满队列时 `ACTIONS_QUEUE_FULL`，不得无限排队或忽略错误后继续 | `submit` / `ERROR_CODES.QUEUE_FULL` `[STATIC_VERIFIED]` | 静态已核对 |
| C5-03 | 调用方超时但底层 pending | `ACTIONS_TIMEOUT_IN_FLIGHT` 后调用方虽失败，但 `inFlight` 保持、`blockedByPending=true`、队列锁定；不得通过重启脚本、重复动作或重置模块来绕过未完成底层动作 | `onTimeout` in-flight 分支、`finish` 仅底层 settle 才释放 `[STATIC_VERIFIED]` + 既有单测 `[LOCAL_TEST_VERIFIED]` | 静态/本地已确认；设备触发场景 `DEVICE_NOT_TESTED` |
| C5-04 | `BACKEND_BUSY` / `BACKEND_STUCK` 只诊断 | `backendState` 仅由 `diagnoseBackendState` 计算；达到 `stuckThresholdMs`（默认 30000 ms）只显示 `BACKEND_STUCK`，不清空 `inFlight`、不 `pump()`、不伪造 `cancelConfirmed` | `diagnoseBackendState` / `getStatus`；既有单测“达到阈值后等待仍不自动释放队列” `[STATIC_VERIFIED]` / `[LOCAL_TEST_VERIFIED]` | 静态/本地已确认 |
| C5-05 | 队列/超时状态记录完整 | 检查 `getStatus()`：顶层 `backendState`、`stuckDiagnosed`、`stuckThresholdMs`、`underlyingSettled`（空闲 null / 占用 false）、`cancelRequested:false`、`cancelConfirmed:false`；`inFlight` 内 `timedOutAt` 是首次实际超时时间；`lastLateSettle` 记录迟到 settle | `getStatus()` 源码及 Phase 2B.3.2.2 既有单测 `[STATIC_VERIFIED]` / `[LOCAL_TEST_VERIFIED]` | 静态/本地已确认 |
| C5-06 | 服务突然失效/解绑/撤销 | 任何一步前后 C1 检查失败，或动作返回 `accessibility service is not enabled` / 权限类错误，立即停止全部测试；不尝试 `enableService()`，不改系统设置，不自动重试 | C1 + `mapBackendError` `[STATIC_VERIFIED]` | 规则已定；设备场景 `NOT EXECUTED` |
| C5-07 | 目标界面意外切换 | 动作后若界面不是预期页面（例如进入系统设置、权限弹窗、支付页、锁屏、Launcher 以外未知页面），立即停止；记录当前界面，不继续下一次动作 | 安全规则；测试脚本每步必须人工/独立观察确认 | 规则已定；设备场景 `NOT EXECUTED` |
| C5-08 | 权限弹窗/系统浮层覆盖 | 发现系统权限、安全、弹窗、通知/快捷设置、来电或其他覆盖层：停止；不得点击确认/拒绝/允许等按钮，也不得用 `back` 尝试关闭高风险弹窗（除非架构师批准安全处理方案） | 安全规则 | 规则已定；设备场景 `NOT EXECUTED` |
| C5-09 | 异常后不强行恢复队列 | 发生超时/STUCK/服务失效后，不通过新建第二个 Actions 实例并发发送下一条动作来绕过被锁队列；必须等待人工确认底层已结束或由架构师裁定 | 队列安全不变量 `[STATIC_VERIFIED]` + `[LOCAL_TEST_VERIFIED]` | 规则已定 |
| C5-10 | 失败记录完整 | 每个失败/停止事件记录：步骤 ID、时间、`backendState`、`inFlight` 摘要、`queueLength`、`blockedByPending`、错误 code/message、前后无障碍状态、界面变化；不包含 Token/隐私 | 审计追踪要求 | 待设备测试执行时记录 |

## 6. 未来设备测试前 Preflight 记录模板

批准后按顺序填写以下表，全项通过才允许进入 `device_test_plan.md` 的测试；任何 `FAIL/BLOCKED/UNKNOWN` 均按对应停止规则处理。

| 阶段 | 检查范围 | 状态（PASS / FAIL / BLOCKED / NOT EXECUTED） | 证据位置 | 执行人/时间 |
| --- | --- | --- | --- | --- |
| P0 | 审批与 commit/环境基线 | NOT EXECUTED | 待记录 | — |
| P1 | C1 系统 + Node 无障碍服务状态 | NOT EXECUTED | 待记录 | — |
| P2 | C2 Actions 后端模块/API 只读检查 | NOT EXECUTED | 待记录 | — |
| P3 | C3 屏幕宽高/方向/15 FPS | NOT EXECUTED | 待记录 | — |
| P4 | C4 测试界面 whitelist 与人工确认 | NOT EXECUTED | 待记录 | — |
| P5 | C5 队列/异常停止规则与观测通道确认 | NOT EXECUTED | 待记录 | — |

**本阶段结论**：C1–C4 的设备运行时检查全部未执行（`NOT EXECUTED` / `DEVICE_NOT_TESTED`）；C5 的 Actions 内部不变量已由源码静态审计和既有 fake 单测确认，但真实设备上的异常行为仍需未来受控测试验证。**本清单不授予真实设备输入权限。**