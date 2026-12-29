# Phase 2B.3.3 — 未来真实设备输入测试计划（只设计，不执行）

- 基线：`87b5af19e03b166f0f6dc70585373e267e3fcfb2`
- 状态：**计划文档，未执行任何设备输入**；本计划不构成真实设备输入授权。只有架构师另行批准并完成 `preflight_checklist.md` 全部前置检查后，才可按本计划逐项执行并记录。
- 环境基线（仅目标，本阶段未验证）：Bot.js 1.0.4 / Node.js 16.14.0 / V8 9.4 / Android 12 SDK 32 / MuMu / 720×1280 竖屏 / 15 FPS。不得修改刷新率或设备配置。

## 0. 通用原则

1. **安全优先**：只使用架构师批准的专用、可逆、无支付/账号/删除风险的测试界面；任何系统权限确认、安全确认、支付/购买/订单、账号注销/退出/删除、锁屏/电源、游戏界面均禁止测试。
2. **一次一个动作**：通过单一 Actions 实例串行执行；每项只发一个动作，等待其结果与界面观察记录完成后再执行下一项；禁止并发 `Promise.all` 或绕过 Actions 直接调用 Bot.js 输入 API。
3. **不把 resolve 当界面成功**：Actions Promise resolve（或 Bot.js `Promise<boolean>` resolve true）只证明 API/底层回调层返回 true；必须同时满足“预期的可观察界面变化”和“没有非预期界面变化”，才可判该项 PASS。
4. **观测不足即 UNKNOWN**：如果无法可靠观察界面变化（没有批准的只读观察通道、或界面变化不可区分），该项必须记 `UNKNOWN`，不能 PASS。
5. **不主动制造危险异常**：不故意撤销无障碍服务、不故意触发系统权限弹窗/锁屏/支付页、不故意让真实手势永久 pending；对无法安全复现的异常场景，只验证安全停止规则并记录 `UNKNOWN`/`DEVICE_NOT_TESTED`。
6. **证据标签**：`DEVICE_VERIFIED` 仅在真实设备测试完成并满足成功标准后授予；本计划内所有项当前均为 `DEVICE_NOT_TESTED`。
7. **统一结果记录**：每项必须记录动作参数、屏幕前后信息、Actions 返回/错误码、`getStatus()` 摘要、可观察界面变化、是否有非预期变化、人工确认、判定和证据路径。

## 1. 测试顺序总览

| 顺序 | 测试项 | 是否产生设备输入 | 当前状态 | 目标 |
| --- | --- | --- | --- | --- |
| 1 | Accessibility Service 状态确认 | 否（只读） | `DEVICE_NOT_TESTED` | 确认系统启用/绑定与 Node `enabled===true`、`service!==null` |
| 2 | 后端加载与只读状态确认 | 否（只读） | `DEVICE_NOT_TESTED` | 确认模块/API 存在、构造不触发输入、getStatus 初始一致 |
| 3 | `globalAction`（含 `back` / `home`） | 是 | `DEVICE_NOT_TESTED` | 验证同步 boolean、无障碍服务依赖、安全返回/回桌面 |
| 4 | `click` | 是 | `DEVICE_NOT_TESTED` | 验证点击控件生效且无误触 |
| 5 | `longClick` | 是 | `DEVICE_NOT_TESTED` | 验证长按控件生效且无误触 |
| 6 | `press` | 是 | `DEVICE_NOT_TESTED` | 验证指定时长按压生效且无误触 |
| 7 | `swipe` | 是 | `DEVICE_NOT_TESTED` | 验证安全区域两点滑动生效且无误触 |
| 8 | `gesture` | 是 | `DEVICE_NOT_TESTED` | 验证多点路径手势生效且无误触 |
| 9 | `gestures` | 是 | `DEVICE_NOT_TESTED` | 验证 `StrokeDescription` + 多 stroke 手势生效且无误触 |
| 10 | 错误 / timeout / pending / 异常停止 | 部分否（安全子项）；危险场景不主动制造 | `DEVICE_NOT_TESTED` / `UNKNOWN` | 验证安全失败路径与停止规则，不能确认的保持 UNKNOWN |

> 步骤 1、2 只读，不派发任何动作；步骤 3–9 每项必须先通过前置检查并在测试记录中确认界面，再发一个动作。步骤 10 的安全子项按后文说明执行，危险场景只列停止规则。

## 2. 测试界面与观察要求（适用于步骤 3–9）

- 由架构师在设备测试任务书中指定 **唯一 whitelist**：测试包名/Activity、初始屏幕、允许的目标控件/区域、预期可观察变化、复位方式。本阶段不打开、不操作任何界面。
- 建议使用**专用本地测试界面**（无账号/无网络支付/无删除功能）：包含大字按钮/状态计数器、长按指示区、可滚动或可绘制区域，并能在屏幕上显示最近一次事件类型/次数；若架构师不批准专用界面，则改用已确认的只读观测通道（例如批准的只读截图/录屏或测试界面自身日志），否则该项 `BLOCKED` 或 `UNKNOWN`。
- 目标坐标不得写死：每次动作前读取当前屏幕宽高/方向，用测试界面当前可见控件的像素中心计算坐标；坐标必须位于 `[0,width) × [0,height)` 且留有足够边距，远离状态栏、导航栏、系统浮层和其他可触发控件。
- 人工确认：每个有设备输入的测试项在动作前确认当前界面属于 whitelist，动作后确认可见结果；若自动观测不可靠，必须由人工确认并记录；不能确认则 `UNKNOWN`。

## 3. 逐项测试设计

### 测试 1：Accessibility Service 状态确认（只读）

| 字段 | 内容 |
| --- | --- |
| 目的 | 确认测试前系统无障碍启用/绑定状态与 Node 侧 `accessibility` 状态分别满足 C1，且二者一致 |
| 前置条件 | 架构师批准设备测试；已按 `preflight_checklist.md` 连接批准设备；不修改任何设置 |
| 测试界面要求 | 不需要操作界面；当前界面保持静止，不打开新页面 |
| 输入参数 | 无输入。只读查询系统无障碍设置/Binding 状态，以及只读读取 Node 激活实例 `enabled`、`service` |
| 预期底层返回 | 系统：`accessibility_enabled=1`、已启用服务列表含 Bot.js、`dumpsys` 显示 Enabled/Bound；Node：`enabled === true` 且 `service !== null` |
| 预期可观察界面变化 | 无（不执行输入，界面应保持不变） |
| 如何确认动作真正发生 | 不适用（本项不执行动作）；只确认状态读数与系统/Node 双侧一致 |
| 如何确认未误触其他区域 | 无输入命令，不存在误触；可用只读屏幕状态确认界面未变 |
| 失败/停止条件 | 任一读数不满足、系统与 Node 不一致、读取报错、界面意外变化 → 停止并记 `BLOCKED`；不调用 `enableService()`、不改设置 |
| 人工确认 | 需要：确认设备/进程与批准环境一致；记录时间与原始只读输出 |

### 测试 2：Actions 后端加载与只读状态确认

| 字段 | 内容 |
| --- | --- |
| 目的 | 确认默认 `accessibility` 模块可加载、九种动作所需 API 存在、构造 Actions 不加载真实后端/不发输入，且初始 `getStatus()` 一致 |
| 前置条件 | 测试 1 通过；执行批准的只读脚本；禁止调用任何公开动作方法 |
| 测试界面要求 | 保持测试 1 后静止界面；不得打开/操作应用 |
| 输入参数 | 无动作参数。只读 `require('accessibility')`，检查 `click`/`longClick`/`press`/`swipe`/`performGesture`/`performGestures`/`performGlobalAction` 为 function、`StrokeDescription` 为 function；通过测试替身或只读元数据核对 `createActions()` 构造不加载真实后端 |
| 预期底层返回 | 模块加载成功；API 类型全部正确；构造阶段无 `require('accessibility')`、无输入；`getStatus()`：`idle=true`、`backendState='BACKEND_IDLE'`、`inFlight=null`、`underlyingSettled=null`、`cancelRequested=false`、`cancelConfirmed=false`、`queueLength=0` |
| 预期可观察界面变化 | 无 |
| 如何确认动作真正发生 | 不适用；仅确认只读 API 检查和初始状态字段真值；不仅凭“函数存在”推断设备可用，设备可用性由测试 3 起验证 |
| 如何确认未误触其他区域 | 不调用 dispatch；检查无输入痕迹、界面未变 |
| 失败/停止条件 | 模块加载失败、任一必需 API 缺失/类型不符、构造阶段触发加载或输入、初始状态不符合 → 停止并记 `BLOCKED`（加载失败/API 缺失对应 `ACTIONS_MODULE_UNAVAILABLE`/`ACTIONS_BACKEND_UNAVAILABLE` 条件） |
| 人工确认 | 需要：确认只读脚本没有调用输入方法；记录 Node/Bot.js 版本、API 类型与状态字段 |

### 测试 3：`globalAction`（含 `back` / `home`）

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `globalAction('back')`、`globalAction('home')`、`back()`、`home()` 的 Actions 包装语义、同步底层返回 boolean、界面导航效果和安全边界 |
| 前置条件 | 测试 1–2 通过；当前在 whitelist 专用测试界面；无障碍状态仍满足 C1；批准动作白名单只含 `back`、`home` |
| 测试界面要求 | 专用安全测试界面（例如测试 Activity 内可返回的页面，且返回后仍为安全页面；`home` 只能从该测试界面执行，目的是回到已知安全桌面/主屏）。禁止在任何系统权限/安全/支付/账号/游戏页面执行 |
| 输入参数 | `globalAction('back', {timeoutMs: <批准值，默认15000>})`；`globalAction('home', ...)`；单独调用 `back(...)`；单独调用 `home(...)`。每次动作间恢复到批准的初始测试界面 |
| 预期底层返回 | Bot.js `performGlobalAction` 同步返回 boolean（true/false）；Actions 返回 Promise；true 时 resolve 且 `result:true`，false 时 reject `ACTIONS_REJECTED`；服务缺失时 `ACTIONS_PERMISSION_DENIED`（若出现则停止） |
| 预期可观察界面变化 | `back`：从测试子页面回到批准的上一级安全页面；`home`：显示已知安全桌面/主屏；`globalAction('back')` 与 `back()` 效果一致，`globalAction('home')` 与 `home()` 效果一致 |
| 如何确认动作真正发生 | 同时满足：Promise resolve 且 `result:true`；独立观察（批准截图/录屏或测试界面/桌面可见状态）确认发生预期导航变化；`getStatus()` 记录完成并根据人工确认标记 |
| 如何确认未误触其他区域 | 观察动作后只发生预期导航，无系统权限弹窗、锁屏、支付页、设置页等非预期界面；检查未打开其他应用/高危控件 |
| 失败/停止条件 | 任何非预期页面、权限/安全弹窗、锁屏、Promise reject/超时、服务状态变化、无法观察变化 → 立即停止；未确认界面变化记 `UNKNOWN`，不得 PASS；不得继续尝试其他 `globalAction` 枚举 |
| 人工确认 | 需要：动作前后确认界面并在记录中勾选“预期变化/无非预期变化/无观察通道不可判定” |

### 测试 4：`click`

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `actions.click(x, y)` 将单点像素坐标映射到 Bot.js `click` 并在安全测试控件上产生一次点击事件，而非只得到 Promise resolve |
| 前置条件 | 测试 1–3 通过；测试界面显示“点击计数”大按钮；当前屏幕宽高/方向已只读读取 |
| 测试界面要求 | 专用测试界面：一个带足够边距的大按钮，点击后计数 +1 或有明确状态变化；按钮周围至少保留明显安全空白，远离其他可交互控件 |
| 输入参数 | 每次执行前读取屏幕，取按钮中心像素 `(x,y)`；`actions.click(x, y, {timeoutMs: <批准值>})`；不写死坐标；先只执行 1 次 |
| 预期底层返回 | Actions 返回 `{ok:true, kind:'tap', result:true, ...}`；Bot.js `click` Promise resolve true（`onCompleted`） |
| 预期可观察界面变化 | 测试按钮的点击计数从 `N` 变为 `N+1`（或明确的点击状态指示变化），恰好一次，无其他控件变化 |
| 如何确认动作真正发生 | Promise resolve（底层 true） **且** 独立观察到计数恰好 +1；记录动作前后截图/状态文本/人工确认 |
| 如何确认未误触其他区域 | 除目标按钮外其他计数/开关/开关状态不变；未出现系统弹窗、其他页面或高危控件响应 |
| 失败/停止条件 | Promise reject/超时、计数未变、计数增加多次、其他控件变化、出现非预期界面/浮层、服务状态异常 → 停止；若计数无法观察则 `UNKNOWN` |
| 人工确认 | 需要：确认目标按钮位置与动作前后状态 |

### 测试 5：`longClick`

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `actions.longClick(x, y)` 映射 Bot.js `longClick`，在安全测试控件上产生长按事件而非普通点击或误触 |
| 前置条件 | 测试 1–4 通过；测试界面显示“长按计数/长按状态”控件；屏幕方向/宽高已重读 |
| 测试界面要求 | 专用保护区：长按只改变长按计数/状态；点击不应触发高风险操作；与普通点击控件分离，周围留安全边距 |
| 输入参数 | 每次重读屏幕，取长按控件中心像素 `(x,y)`；`actions.longClick(x, y, {timeoutMs: <批准值>})`；执行 1 次 |
| 预期底层返回 | Actions 返回 `{ok:true, kind:'longPress', result:true}`；Bot.js `longClick` Promise resolve true（内部 `LONG_PRESS_TIMEOUT`） |
| 预期可观察界面变化 | 长按计数从 `M` 变为 `M+1` 或长按指示状态出现；普通点击计数不变（除非测试界面明确同时记录，需符合批准预期） |
| 如何确认动作真正发生 | Promise resolve 且独立观察长按指示/计数恰好一次；记录动作前后状态 |
| 如何确认未误触其他区域 | 点击计数/其他控件不变；未出现系统弹窗或其他页面；无多次触发 |
| 失败/停止条件 | Promise reject/超时、长按未触发、误触发普通点击/其他控件、非预期界面/浮层、服务异常 → 停止；不能可靠观察长按结果则 `UNKNOWN` |
| 人工确认 | 需要：确认长按控件位置、前后状态及未误触 |

### 测试 6：`press`

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `actions.press(x, y, durationMs)` 传递指定时长到 Bot.js `press`，并产生持续按压的可观察效果 |
| 前置条件 | 测试 1–5 通过；测试界面有“按下时长/按压计数”指示控件；屏幕宽高已重读 |
| 测试界面要求 | 专用安全控件，能记录 down/up 或按压持续指示；位于安全区域，周围无高风险/其他可交互控件 |
| 输入参数 | 每次重读屏幕取控件中心 `(x,y)`；批准的安全 duration（例如 `300` ms，最终数值由设备测试任务书确认）；`actions.press(x, y, 300, {timeoutMs: <批准值>})`；执行 1 次；不得传入极大/极小未批准值 |
| 预期底层返回 | Actions 返回 `{ok:true, kind:'press', result:true}`；Bot.js `press` 通过 `performGesture([{x,y}], duration)` 返回 Promise resolve true |
| 预期可观察界面变化 | 控件显示按压事件/时长指示或按压计数 +1，效果与批准 duration 的预期一致（若只能确认“发生一次按压”而不能确认时长，则时长部分记 `UNKNOWN`） |
| 如何确认动作真正发生 | Promise resolve 且独立观察按压事件/计数；若测试界面提供时长日志则核对；不能仅凭 resolve 判定 |
| 如何确认未误触其他区域 | 其他控件计数不变、无系统弹窗/其他页面、无重复按压 |
| 失败/停止条件 | reject/超时、无按压效果、时长异常且超出批准容差、误触其他区域、异常界面 → 停止；无法确认则 `UNKNOWN` |
| 人工确认 | 需要：确认控件、前后状态及按压时长可观察性 |

### 测试 7：`swipe`

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `actions.swipe(x1,y1,x2,y2,durationMs)` 在安全区域内产生预期的两点滑动/滚动，且不触发其他控件 |
| 前置条件 | 测试 1–6 通过；测试界面有安全可滚动列表/滑动计数区；已读取当前屏幕宽高与可滚动区域边界 |
| 测试界面要求 | 专用测试界面内的安全滚动区域或滑动指示区；起点/终点均在安全区域内，远离可点击按钮、系统手势导航边缘/状态栏；不允许在支付/列表删除等区域滑动 |
| 输入参数 | 每次重读屏幕，计算安全区域内起点 `(x1,y1)`、终点 `(x2,y2)`；例如区域内从下向上短距离滑动，duration 使用批准的 `400` ms（具体由设备测试任务书确认）；`actions.swipe(x1,y1,x2,y2,400,{timeoutMs:<批准值>})`；执行 1 次 |
| 预期底层返回 | Actions 返回 `{ok:true, kind:'swipe', result:true}`；Bot.js `swipe` Promise resolve true |
| 预期可观察界面变化 | 安全滚动区滚动到预期的下一段/滑动指示变化；或测试界面显示收到一次滑动轨迹（按批准测试界面定义） |
| 如何确认动作真正发生 | Promise resolve 且独立观察滚动位置/滑动计数变化与预期方向和距离大致一致；记录前后滚动位置/截图/人工确认 |
| 如何确认未误触其他区域 | 没有点击按钮、没有触发其他控件、没有离开测试界面、没有系统手势/通知栏/导航栏误触 |
| 失败/停止条件 | reject/超时、无滚动/滑动、方向明显错误、误触按钮或离开测试界面、进入系统区域/弹窗 → 停止；无法可靠观察则 `UNKNOWN` |
| 人工确认 | 需要：确认滑动区域、前后滚动状态、未误触 |

### 测试 8：`gesture`

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `actions.gesture(points, durationMs, options?)` 将非空点列表、duration、delay 映射到 Bot.js `performGesture`，在安全绘制/手势区产生预期路径效果 |
| 前置条件 | 测试 1–7 通过；测试界面有安全手势区（可显示轨迹/计数）；已读取屏幕宽高与安全区边界 |
| 测试界面要求 | 专用手势测试区域，路径不跨越按钮、系统栏或其他应用；不需要高风险手势（不做锁定/解锁/支付确认）；测试区能记录轨迹点或变化 |
| 输入参数 | 每次重读屏幕；安全区内 4–6 个点组成简单折线（如小范围横线/折线），每点有限像素坐标且全部在边界内；`durationMs` 使用批准的 `400`–`600` ms；`options.delayMs` 先 `0`，如批准可另测小延迟（例如 `50` ms）；`actions.gesture(points, durationMs, {delayMs: 0, timeoutMs:<批准值>})`；每次 1 条 |
| 预期底层返回 | Actions 返回 `{ok:true, kind:'gesture', result:true}`；Bot.js `performGesture` 返回 Promise resolve true |
| 预期可观察界面变化 | 测试区显示一条与输入折线形状/方向一致的轨迹、绘制计数 +1 或批准的可见状态变化 |
| 如何确认动作真正发生 | Promise resolve 且独立观察轨迹/测试区状态与输入路径相符；不能仅凭 resolve；无法观察轨迹时 `UNKNOWN` |
| 如何确认未误触其他区域 | 路径及周边按钮/系统栏无响应、未离开界面、无弹窗/其他应用变化 |
| 失败/停止条件 | reject/超时、轨迹未出现/明显不符、误触按钮或系统区域、离开测试界面、异常弹窗 → 停止；无法确认轨迹则 `UNKNOWN` |
| 人工确认 | 需要：确认路径处于安全区域、前后轨迹/状态和未误触 |

### 测试 9：`gestures`

| 字段 | 内容 |
| --- | --- |
| 目的 | 验证 `actions.gestures(strokes)` 构造 `StrokeDescription` 并调用 `performGestures`，在安全多手势区产生预期效果（包括 2 条互不重叠 stroke 的情况） |
| 前置条件 | 测试 1–8 通过；测试界面有多指/多轨迹测试区或能确认多个独立 stroke 的指示；屏幕宽高已重读；Android N+ 条件已由测试 2 只读 API 检查覆盖 |
| 测试界面要求 | 专用多触点/多轨迹安全区，两个 stroke 位于互不重叠区域；不覆盖系统栏/按钮；不做捏合缩放支付确认/锁屏等高风险手势 |
| 输入参数 | 每次重读屏幕；先执行 1 条 stroke（安全区短路径，duration 批准值如 `400` ms，delay `0`），再执行 2 条互不重叠短期 stroke（各自 points 在独立安全小区域、duration 与 delay 使用批准值，如 `400`/`0` ms）；`actions.gestures(strokes, {timeoutMs:<批准值>})`；每次只在测试界面确认后执行 |
| 预期底层返回 | Actions 返回 `{ok:true, kind:'gestures', result:true}`；Bot.js `performGestures` 返回 Promise resolve true（回调 onCompleted）；若 Android 版本/构建器/服务异常则按 Actions 错误映射记录并停止 |
| 预期可观察界面变化 | 测试区显示对应 1 条/2 条轨迹或至少逐次显示每条 stroke 的独立效果/计数变化；具体多指同时执行表现若测试界面不能确认，标记该子项 `UNKNOWN` |
| 如何确认动作真正发生 | Promise resolve 且独立观察到 1 条和 2 条 stroke 对应的预期效果；不能仅凭 resolve；若测试界面无法区分同时/先后，记录 `UNKNOWN` |
| 如何确认未误触其他区域 | 两个 stroke 均未越出批准安全区、未触发按钮/系统栏/其他应用、无异常弹窗 |
| 失败/停止条件 | reject/超时、轨迹缺失/越界、出现系统手势/权限弹窗/其他页面、多 stroke 造成非预期区域变化 → 停止；无法观察的语义记 `UNKNOWN`；不能因为“API 接受参数”就宣称多手势通过 |
| 人工确认 | 需要：确认多手势区安全、动作前后界面和未误触 |

### 测试 10：错误 / timeout / pending / 异常停止场景

> 本项分为“可安全执行”和“禁止故意制造/只能记录停止规则”两类。任何不确定的场景保持 `UNKNOWN` 或 `DEVICE_NOT_TESTED`，不得伪造通过。

| 子项 | 目的 | 前置条件/测试界面 | 输入参数 | 预期底层返回/停止行为 | 预期可观察界面变化 | 如何确认动作真正发生 | 如何确认未误触其他区域 | 失败/停止条件 | 人工确认 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10.1 预派发校验错误（安全） | 确认越界/非法参数在 Actions 侧拒绝且不产生设备输入 | 测试 1–2 通过；静止安全测试界面；无需派发动作 | 示例：`click(-1, 0)`；`gesture([],100)`；`press(10,10,0)`；使用当前屏幕宽高构造一个 `x >= width` 的点击 | 返回 rejected Promise（`ACTIONS_INVALID_ARGUMENT` / `ACTIONS_OUT_OF_BOUNDS` / `ACTIONS_SCREEN_UNAVAILABLE` 按条件）；**不调用后端**、无界面变化；`getStatus().counters` 不应出现 backend 派发记录 | 无界面变化；测试前后界面保持静止且一致 | 记录错误 code/details（`backendDispatched:false`、`queueReleased` 等）并核对无 `action_started`/后端派发记录 | 只读观察测试界面所有计数/状态均未变化，无系统弹窗或页面切换 | 若出现设备输入或界面变化：立即停止并报告（说明校验失效）；不得继续其他测试 | 需要：确认界面未变、无动作发生 |
| 10.2 服务/权限错误分类（自然发生或 fake 确认） | 确认服务缺失/不可用归类 `ACTIONS_PERMISSION_DENIED`，普通异常不被误分类 | 仅当测试 1 已发现服务不可用时记录为 `BLOCKED` 停止；**不得故意撤销服务/改设置**；否则仅在本地 fake 单测/静态源码层面确认 | 无真实设备触发参数；若自然遇到 `accessibility service is not enabled` 记录实际错误 | 明确服务/权限消息 → `ACTIONS_PERMISSION_DENIED` 且保留 `originalMessage`/`cause`；普通错误 → `ACTIONS_BACKEND_ERROR`；服务不可用时立即停止全部测试 | 无输入/无界面变化；若自然发生服务失败，界面静止或由系统自身状态决定，不能把该情况当作输入动作 | fake 单测结果已 `[LOCAL_TEST_VERIFIED]`；真实设备仅记录自然发生的错误与前后无障碍状态 | 本项不主动下发动作；确认未修改无障碍设置、未产生误触或页面切换 | 不故意让服务失效；若出现权限错误，不自动重试、不改设置；无法在设备上安全复现则标 `DEVICE_NOT_TESTED` | 需要：确认未修改无障碍设置 |
| 10.3 in-flight timeout / 永久 pending | 验证调用方超时后底层未 settle 时队列继续锁定；`BACKEND_STUCK` 只诊断不解锁 | **禁止故意制造真实设备永久 pending/超时**（无安全取消 API，可能耗死队列）；仅可用本地 fake backend 回归确认；若真实设备自然发生超时，按停止规则处理 | 不主动设置超短 timeout 或伪造 pending；自然发生时记录 `timeoutMs`、`timedOutAt`、`getStatus()`、`lastLateSettle`（若后续 settle） | 预期（静态/本地已确认）：`ACTIONS_TIMEOUT_IN_FLIGHT`、`inFlight` 保留、`blockedByPending=true`、`queueLocked=true`、后续动作不下发；达到 `stuckThresholdMs` 显示 `BACKEND_STUCK` 但不自动解锁；真实设备自然发生后的实际表现需记录 | 不主动制造；自然发生时记录界面是否因底层仍未结束的动作出现迟到变化/无变化（结果可为 `UNKNOWN`） | 通过 `getStatus()`/错误 details/`lastLateSettle` 确认调用方超时与底层后续 settle；不把 Promise 失败当界面结果；fake 结果仅作逻辑证据 | 自然发生时不继续下发动作，不因等待/重试造成额外输入；核对未出现新的误触 | 不尝试重启服务/改设置/并发绕过锁定；若发生，立即停止后续设备测试并报告架构师 | 需要：确认未故意制造或绕过锁定 |
| 10.4 目标界面意外切换 / 系统浮层 | 确认停止规则有效，不继续误操作 | 不主动触发危险界面；测试过程中真实发生，或仅做规则演练（不操作设备）；安全界面已批准 | 无主动输入；若步骤 3–9 任一步出现非预期界面/权限弹窗，立即停止 | 立即停止，不点击弹窗、不继续下一动作、不尝试用 `back` 处理高风险弹窗；记录当前界面和现场状态 | 出现非预期页面/系统权限或浮层本身即为异常观察结果；记录其内容类别与出现时间 | 记录发生时间、界面类别、前后状态，确认没有继续下发动作、没有点击弹窗 | 确认未按下确认/拒绝/允许等按钮，未对高风险界面进行任何输入 | 任何非预期界面/浮层均停止；不故意重试触发 | 需要：人工确认现场并报告架构师 |

## 4. 整体成功标准（必须同时满足）

对步骤 3–9 的每个通过项（`DEVICE_VERIFIED` 候选）必须同时满足：

1. **Actions 调用成功**：Promise resolve，且 `result === true`，无 `ACTIONS_BACKEND_ERROR` / `ACTIONS_PERMISSION_DENIED` / `ACTIONS_REJECTED` / `ACTIONS_TIMEOUT_*` 等错误。
2. **底层 Promise/同步返回 settle**：Bot.js `Promise<boolean>` resolve true 或 `performGlobalAction` 同步返回 true，并且记录底层层面的完成时间/耗时；不能只以 Actions 返回成功代替底层记录。
3. **预期界面变化可确认**：独立观察通道确认出现了批准测试界面定义的、与动作对应的界面变化；不同动作的预期变化见逐项表。
4. **无非预期界面变化/无误触**：目标区域之外没有界面变化、其他控件没有被触发、没有进入系统/支付/账号/权限/删除/etc 高风险界面；无权限/安全弹窗。
5. **前置与服务状态保持**：动作前后 C1 检查通过，`getStatus()` 无队列锁定/异常状态（除非本项是第 10 类失败场景且符合预期停止规则）。

以上任一条无法确认（尤其第 3 条无法可靠观察界面）→ 该项判 `UNKNOWN`，**不能 PASS**；任一失败/非预期 → `FAIL` 并停止后续测试。

## 5. 单次测试记录模板

| 字段 | 记录内容 |
| --- | --- |
| 测试 ID / 日期时间 / 执行者 | 如 `T4-click-2026xxxx-01` |
| 基线 commit / 设备 / 环境 | commit SHA、MuMu/Android 12/Bot.js 1.0.4/Node 16.14.0/屏幕宽高/方向/15 FPS |
| Preflight 状态 | C1 系统与 Node 状态、C2–C5 结果和证据路径 |
| 初始界面 | whitelist 包名/Activity、屏幕状态、目标控件坐标来源、人工确认 |
| 动作与参数 | 方法、坐标/点列表/duration/delay/`timeoutMs`、坐标计算依据 |
| Actions 返回/错误 | Promise 结果、`actionId`、`kind`、`result`、错误 code/message/details |
| 生命周期状态 | 动作前/后 `getStatus()`：`backendState`、`inFlight`、`queueLength`、`blockedByPending`、`underlyingSettled`、`cancelRequested/Confirmed`、`lastLateSettle` |
| 底层证据 | Bot.js 返回值/耗时/回调可记录信息（若可得）；不能把 resolve 当 UI 成功 |
| 界面观察 | 动作前后截图/录屏/测试界面计数或人工确认记录；预期变化是否出现；是否有非预期变化/误触 |
| 判定 | `PASS/CONFIRMED`（仅设备实测满足全部标准）、`FAIL`、`UNKNOWN`、`BLOCKED`，并写明理由 |
| 证据路径 | 保存位置（只保存脱敏、与测试相关的日志/截图，不含 Token/隐私/无关文件） |

**结尾声明**：本文件仅为未来设备测试计划；本阶段没有执行上述任何真实设备输入动作，所有设备实测项仍为 `DEVICE_NOT_TESTED`。是否批准以及何时执行，必须由架构师另行裁定。