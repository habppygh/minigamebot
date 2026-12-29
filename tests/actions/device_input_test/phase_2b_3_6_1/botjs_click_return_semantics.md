# Bot.js `accessibility.click` 返回值语义与证据边界

## 结论

`accessibility.click(x, y)` 返回的 `true` 来源于 `GestureResultCallback.onCompleted` 回调，经由 JS `resolve(true)` 产生；它不等同于“目标 View 已收到点击”或“目标应用已处理点击”。

`false` 有两个静态来源：

1. `GestureResultCallback.onCancelled` 回调触发 `resolve(false)`；
2. `service.dispatchGesture(...)` 同步返回 `false` 时立即 `resolve(false)`。

## JS 原文证据

`assets/v8/built_in_modules/accessibility.js` 第 548–572 行 `performGestures`：

```js
const succeed = service.dispatchGesture(
  gestureDescription,
  new classes.GestureResultCallback({
    onCompleted: () => resolve(true),
    onCancelled: () => resolve(false)
  }),
  myEngine().handler
);
if (!succeed) {
  resolve(false);
}
```

要点：

- Promise 只在 `onCompleted`、`onCancelled` 或 `!succeed` 分支被 settle。
- 没有在回调中读取目标节点、目标包名、目标窗口或任何 UI 状态。
- 没有等待目标应用确认，也没有第二次 UI 树/事件检查。
- 返回值为 boolean；没有区分“API 接受了派发请求”“输入已注入”“目标已响应”“目标效果已确认”等阶段。

## DEX 回调桥接证据

`classes7.dex` 中：

- `Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;` 的父类为 `Landroid/accessibilityservice/AccessibilityService$GestureResultCallback;`。
- 构造函数仅保存 `IGestureResultCallback callback` 字段。
- `onCompleted(Landroid/accessibilityservice/GestureDescription;)V` 的字节码为：参数非空检查 → 读取 `callback` 字段 → `invoke-interface IGestureResultCallback.onCompleted(...)` → `return-void`。
- `onCancelled(...)` 同理直接转发 `IGestureResultCallback.onCancelled(...)`，没有吞掉回调、没有额外条件判断、没有读取 UI 状态。
- `IGestureResultCallback` 为 abstract interface，声明 `onCancelled` 和 `onCompleted`。

`classes.dex` 中 `NoMemoryLeakAccessibilityService` 的字节码显示它是一个 `AccessibilityService` 子类，但没有覆写 `dispatchGesture`；`android.jar` 中 `AccessibilityService.dispatchGesture(...)` 为 `public final`。因此 JS 调用的 `dispatchGesture` 最终进入 Android 框架方法。

## 返回值语义表

| 条件 | JS Promise 结果 | 能证明 | 不能证明 |
| --- | --- | --- | --- |
| `onCompleted` 回调被调用 | `resolve(true)` | 框架向回调对象报告该 gesture 已完成；JS/包装层收到了完成回调 | 目标应用窗口收到触摸；目标 View 触发 `OnClickListener`；`CLICK_COUNT` 增加 |
| `onCancelled` 回调被调用 | `resolve(false)` | 框架报告 gesture 取消 | 目标效果 |
| `dispatchGesture(...)` 同步返回 `false` | `resolve(false)` | 派发调用在同步阶段返回 false | 目标效果 |
| `requiresService()` 无 service | 抛出异常（Promise 走 reject 路径） | Accessibility service 不可用 | 目标效果 |

## 与 Actions 结果的对应关系

`platform/actions.js` 中：

- `createAccessibilityBackend.invoke(mod, method, args)` 原样执行 `mod[method].apply(mod, args)`（第 395–402 行）。
- `tap` 分支调用 `invoke(mod, 'click', [request.x, request.y])`（第 409–410 行）。
- `finish(entry, { type: 'value', value: true })` 记为 `outcome: 'resolved_true'`，`succeeded += 1`；`value: false` 记为 `resolved_false`/REJECTED；非 boolean 记为 `protocol_error`；不检查 UI 树、不检查目标事件。

因此 Phase 2B.3.6 中看到的：

```text
Actions API: ok=true, result=true, kind=tap
Actions 状态: BACKEND_IDLE, inFlight=null, succeeded=1, lastAction.outcome=resolved_true
```

只表示 Actions 成功调用了 Bot.js `accessibility.click`，并且 Bot.js Promise resolve 为 `true`；它对应的是 `onCompleted` 回调路径，不是目标 UI 点击确认。这与动作后 12 个 UI 快照和最终完整树中 `CLICK_COUNT=0`、`lastEvent=NONE` 并不矛盾。

## 证据边界

- 静态分析只确认返回值在 JS/DEX/Android 契约中的来源；不能仅从静态代码判定为什么 `onCompleted` 已触发但测试 UI 未产生点击。
- 不能把 `true` 写成“点击成功”，也不能把 `dispatchGesture` 返回 true/`onCompleted` 等同于“目标 View 被点击”。
- 若要进一步区分结果，需要设备阶段另行获得授权后，增加只读观测或对目标 View 触摸事件进行记录；本阶段不修改生产代码，不新增设备验证。