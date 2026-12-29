# `platform/actions.js` 语义复核

## 结论

`platform/actions.js` 对 `tap` 的转发和返回值映射没有发现实现错误：它原样调用 Bot.js `accessibility.click(x, y)`，并把 Promise 的 `true` 记为 `resolved_true`/`succeeded += 1`。但它存在一个明确的语义层级缺口：当前只记录“API 调用被接受且 Promise resolve 为 true”，没有区分或确认“目标 UI 已响应”，也没有 `TARGET_EFFECT_CONFIRMED` 一类结果。这不是把 `true` 误传成别的值的封装错误，而是返回结果的证据边界需要被正确解释。

## 输入与哈希

- 基线：`830a2a783c5abfc985818b27edd34829d43e849e`。
- `platform/actions.js` SHA-256：`7b0589ec53f531c652a9ef085c05eeca730613821f58e6046bc977c91afb800d`。
- `platform/device.js` SHA-256：`1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920`。
- 本阶段未修改任何生产文件。

## 关键路径复核

| 位置 | 行为 | 对 `accessibility.click` 的影响 |
| --- | --- | --- |
| `normalizeRequest`（218–274 行） | `tap` 只保留 `{kind, x, y}` | 无坐标变换、无偏移、无额外字段 |
| `validateBounds`（309–342 行） | 只检查有限数及 `0 <= x < width`、`0 <= y < height` | `(360,240)` 在 `720x1280` 内，通过 |
| `readScreenSnapshot`（344–368 行）与 `execute`（846–883 行） | 读取 screen 后校验并传给 backend | screen 用于校验/记录，不参与坐标换算 |
| `createAccessibilityBackend`（376–437 行） | 加载 Bot.js `accessibility` 模块，构造 backend | 无参数注入时使用真实模块 |
| `invoke(mod, method, args)`（395–402 行） | `mod[method].apply(mod, args)` | 原样调用 `accessibility.click(360, 240)` |
| `tap` 分支（409–410 行） | `return invoke(mod, 'click', [request.x, request.y])` | 不调用 `longClick`/`press`/`swipe`/`performGestures`/`globalAction` |
| `execute` Promise 链（846–883 行） | `Promise.resolve().then(...).then(value => finish(entry, {type:'value', value}))` | 等待 `click` Promise settle |
| `finish`（711–844 行） | `value === true` → `resolved_true`、`succeeded += 1`；`value === false` → `resolved_false`/REJECTED；非 boolean → `protocol_error` | 只按返回值分类，不读取 UI 树或目标事件 |
| `getStatus`（1018–1055 行） | `underlyingSettled: inFlight ? false : null`；空闲时 `inFlight=null` | 本次调用后 `underlyingSettled=null`，与空闲状态一致 |
| JS 包装 `click(x,y,{...})`（967–969 行） | `return submit('tap', {x, y}, callOptions)` | 入口映射正确 |

## Phase 2B.3.6 记录的状态与实际返回值

`evidence/phase_2b_3_6_recorded_state.json` 中记录：

- 调用：`actions.click(360, 240, { timeoutMs: 5000 })`，调用次数 1。
- 外层：`callStartedAt=2026-12-29T04:46:18.686Z`，`callReturnedAt=2026-12-29T04:46:19.009Z`，`callDurationMs≈323`。
- API 结果：`ok=true`、`actionId=1`、`kind=tap`、`result=true`；`startedAt=2026-12-29T04:46:18.705Z`、`completedAt=2026-12-29T04:46:18.997Z`、`backendDurationMs≈290.964`、`totalDurationMs≈304.552`、`request={kind:'tap', x:360, y:240}`、`screen={width:720, height:1280, orientation:'portrait'}`。
- 动作后状态：`backendState=BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`blockedByPending=false`、`underlyingSettled=null`、`cancelRequested=false`、`cancelConfirmed=false`；`counters.enqueued=1`、`started=1`、`succeeded=1`、其余计时/失败/迟到计数为 0。
- `lastAction`：`kind=tap`、`outcome=resolved_true`、`code=null`、`error=null`、`backendDispatched=true`、`underlyingPending=false`、`underlyingSettled=true`、`callerTimedOut=false`、`timedOutAt=null`。

将这些值与 Bot.js 返回值语义对照：

1. Actions 调用了 `accessibility.click`，其 Promise resolve 为 `true`；
2. 按 `botjs_click_return_semantics.md`，该 `true` 来自 `GestureResultCallback.onCompleted`，不能证明目标 `btnClick` 收到点击；
3. 因此 `ok=true/result=true` 与 Phase 2B.3.6 目标 UI 观察 `CLICK_COUNT=0`、`lastEvent=NONE` 可以同时成立。

## Actions 语义缺口

当前 `actions` 对外返回的是一个 `result: true`（仅 `tap` 等只返回 boolean 的 action）及 `lastAction.outcome='resolved_true'`。静态复核未发现：

- 任何读取 `rootOrNull()`、`windows`、目标节点或目标包名的确认步骤；
- 任何等待目标 UI 文本/事件变化的机制；
- 任何将结果区分为 `API_ACCEPTED`、`INPUT_DISPATCHED`、`TARGET_EFFECT_CONFIRMED`、`UNKNOWN` 的字段；
- 任何把 `GestureResultCallback.onCompleted` 与“目标 View 点击成功”区分开的命名或说明。

因此，`Actions 封装错误` 判定为 `EXCLUDED`，依据是：本次 `tap` 的调用转发、坐标、参数和返回值映射都符合 Bot.js 契约，未发现会把 `false` 写成 `true` 或调用错方法的代码路径；返回值只是属于 API/回调层面的成功。与此同时，**返回值语义无法证明目标效果** 是独立的确认缺口，已写入根因矩阵和后续建议，本阶段不修改生产代码。

## 后续可选的语义改进方向（仅提案，不实施）

若架构师在后续阶段批准修改 `platform/actions.js`，可考虑：

- 明确区分 `API_ACCEPTED`（调用成功且 backend resolve）、`INPUT_DISPATCHED`（若后续能取得派发层证据）、`TARGET_EFFECT_CONFIRMED`（由调用方提供或显式观测目标 UI 后确认）、`UNKNOWN`；
- 文档和测试中明确 `result:true` 只表示 Bot.js `accessibility.click` Promise 为 true，不表示目标 UI 点击成功。

本阶段仅记录建议，不改代码、不改测试。