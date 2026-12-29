# 坐标与窗口静态分析

## 结论

在 Phase 2B.3.6 记录中，点击参数 `(360, 240)` 正好是测试 UI `btnClick` 的中心点；屏幕为 `720x1280`、density `2`、densityDpi `320`、竖屏、`ROTATION_0`。Actions 层只做边界校验，不做坐标变换或旋转换算；Bot.js JS 层也只把点直接写入 `Path.moveTo(x, y)`。动作前后采样的窗口列表中，没有 `TYPE_SYSTEM` 窗口覆盖 `(360, 240)`。

## 屏幕与点击点

| 项 | 值 | 来源 |
| --- | --- | --- |
| 屏幕分辨率 | `720 x 1280` | Phase 2B.3.6 preflight/action result（`evidence/phase_2b_3_6_recorded_state.json`） |
| orientation | `portrait` | 同上 |
| density / densityDpi | `2` / `320` | Phase 2B.3.6 记录 |
| rotation | `ROTATION_0` | Phase 2B.3.6 preflight/pre_dumpsys |
| 请求 kind | `tap` | `action_result.json` |
| 请求坐标 | `x=360, y=240` | `action_result.json` / raw result |
| 调用次数 | 1 | 同上；未重试 |

## 坐标链

1. Actions `normalizeRequest`（`platform/actions.js` 第 218–274 行）对 `tap` 只保留 `{ kind, x, y }`。
2. `validateBounds`（第 309–342 行）只检查有限数以及 `0 <= x < width`、`0 <= y < height`；`(360, 240)` 位于 `720x1280` 内。
3. `execute`（第 846–883 行）读取 screen snapshot 后做边界校验，然后调用 backend；`screen` 只用于校验与记录，不参与坐标换算。
4. `createAccessibilityBackend` 的 `tap` 分支（第 409–410 行）直接 `invoke(mod, 'click', [request.x, request.y])`；`invoke`（第 395–402 行）使用 `mod[method].apply(mod, args)` 原样转发。
5. Bot.js JS `click(x, y)` → `press(x, y, TAB_TIMEOUT)` → `performGesture([{x, y}], duration)` → `new StrokeDescription(points, duration, delay)` → `toAndroidStrokeDescription()`：对单点只执行 `path.moveTo(360, 240)`，再用 `GestureDescription.StrokeDescription(path, delay, duration)` 构建；没有 dp/px、状态栏高度、窗口偏移、rotation 或 display cutout 的换算。
6. rotation 为 `ROTATION_0`，即使按显示旋转理解，坐标轴与屏幕坐标也一致；静态链路中未发现任何坐标变换代码。

## 目标按钮几何

Phase 2B.3.5 测试 UI 源码与 Phase 2B.3.6 UI 树记录一致：

| 项 | 值 |
| --- | --- |
| id | `btnClick` |
| bounds | `{left: 48, top: 184, right: 672, bottom: 296}` |
| width x height | `624 x 112` |
| center | `(360, 240)` |
| clickable / focusable / enabled | `true` |
| text / contentDescription 初始 | `CLICK_COUNT=0` |
| click 点是否位于 bounds 内 | 是：`48 <= 360 < 672` 且 `184 <= 240 < 296` |
| click 点是否恰为中心 | 是：`(48+672)/2=360`，`(184+296)/2=240` |

因此坐标换算错误这一候选可排除：静态链路无换算，目标点与按钮中心一致。

## 窗口列表（动作前 / 动作后）

来源：`tests/actions/device_input_test/phase_2b_3_6/evidence/run1/device_single_tap_raw.result.json` 中 `preflight.uiTree.windows.list` 与 `finalUiTree.windows.list`；提取结果见 `evidence/phase_2b_3_6_recorded_state.json`。两次窗口集合完全相同：

| index | window id | type | active | layer | bounds | 是否包含 `(360,240)` |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 8 | `TYPE_SYSTEM` (3) | false | 4 | `592,120,752,280` | 否 |
| 1 | 4 | `TYPE_SYSTEM` (3) | false | 3 | `0,0,720,48` | 否 |
| 2 | 18 | `TYPE_SYSTEM` (3) | false | 2 | `257,100,657,188` | 否 |
| 3 | 17 | `TYPE_SYSTEM` (3) | false | 1 | `656,688,740,772` | 否 |
| 4 | 21 | `TYPE_APPLICATION` (1) | true | 0 | `0,0,720,1280` | 是（测试 UI 自身全屏窗口） |

补充几何：

- window id 8（`592,120,752,280`）覆盖按钮右上区域的一部分（与按钮 bounds 在 `x=592..672, y=184..280` 有重叠），但不包含中心点 `x=360`。
- window id 18（`257,100,657,188`）覆盖按钮顶部边缘上方区域（与按钮 bounds 在 `y=184..188` 有 4 px 重叠），但底边 `y=188 < 240`，不包含中心点。
- 其他系统窗口分别位于顶部状态栏区域（`y<48`）或右下角（`x>=656, y>=688`），不包含 `(360,240)`。
- window id 21 是 `org.minigamebot.testui` 的全屏 active `TYPE_APPLICATION` 窗口，bounds `0,0,720,1280`，包含目标点；其节点树中 `btnClick` 位于该点。

## 窗口采样限制

- 窗口列表是在 Phase 2B.3.6 的 preflight 和动作结束后的 final 树采集中获得，**没有在 `click` 执行瞬间单独采样窗口**。
- 因此静态结论是：已有采样时刻没有覆盖 `(360,240)` 的系统窗口；可以看到两个系统窗口与按钮边缘有部分重叠，但均不覆盖点击中心点。不能从这两次采样静态证明动作执行毫秒期间绝无瞬态窗口出现。
- 该限制在根因矩阵中标注为证据边界；在已有证据范围内，`系统窗口遮挡` 判定为 `EXCLUDED`（并保留动作瞬间未采样的说明）。