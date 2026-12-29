# Phase 2B.3.4 — 专用测试界面方案（仅设计提案）

> 本文件仅提交设计提案。**本阶段不创建、不安装、不打开、不操作任何测试应用。** 是否创建、安装以及是否将某个 package/activity 列入真实设备测试 whitelist，必须由架构师另行批准，不由 Agent 自行决定。

## 1. 设计目标与合规要求

拟议测试界面用于未来获批后的 Actions 基础动作可观测验证，满足：

- 无账号、无登录、无支付、无网络交易、无删除、无注销、无持久化业务数据。
- 无 `INTERNET` 权限，不发网络请求，不跳转外部应用，不读剪贴板，不读写用户文件。
- 所有计数/状态只保存在内存中；关闭/重新打开 Activity 即恢复初始值；完全可逆。
- 不含容易误触的其他控件；除明确的测试目标区域外，其余区域全部不可点击、不可聚焦。
- 足够安全的空白间隔与底部安全边距；大尺寸目标区域，避免靠近状态栏/导航栏/系统手势边缘。
- 使用原生 Android View 与标准 `TextView` / `Button`，把关键计数和摘要同时写入可访问的文本与 `contentDescription`，便于未来通过 `accessibility` 只读 UI 树观察，不依赖 MediaProjection 或截图 capability。
- 不使用 WebView、Canvas-only 自绘文本、Flutter、Unity、悬浮窗、无障碍服务或前台服务。

## 2. 建议 Package / Activity 与构建参数

| 项目 | 建议值 | 状态 |
|---|---|---|
| Package | `org.minigamebot.testui` | 提议；未创建/未安装；待架构师批准 |
| Activity | `org.minigamebot.testui/.SafetyTestActivity` | 提议；未创建/未安装/未打开；待架构师批准 |
| 应用名 | `MinigameBot Safety Test UI` | 提议 |
| minSdk | 24 | 提议（需与目标 APK 兼容策略另行确认） |
| targetSdk / compileSdk | 32 / 32 | 提议（匹配当前 Android 12 / SDK 32 测试环境） |
| 权限 | 无（不声明 `INTERNET`、存储、系统设置、悬浮窗、无障碍、MediaProjection 等） | 设计要求 |
| 启动方式 | 未来获批后由架构师指定（手动/受控启动），Agent 不得自行打开 | 未执行 |
| 导出属性 | 建议仅未来受控启动方式需要时设置；不添加无关 intent-filter | 待批准 |
| 持久化 | 无 SharedPreferences/数据库/文件写入 | 设计要求 |

> 说明：包名与 Activity 只是提案占位，不代表设备上已存在或已获批准。若架构师批准，应在实施前再次核对设备无同名包冲突并记录安装/卸载基线。

## 3. 界面布局建议（竖屏 720×1280，density 2 → 360×640dp）

### 3.1 总体结构

- 单 Activity，竖屏，原生 `LinearLayout`（vertical），不可滚动；无 ActionBar/菜单/弹窗；状态栏与导航栏保持系统默认，不修改系统 UI。
- 水平安全边距：24dp（左右各 24dp），目标控件宽度约 312dp，减少靠近屏幕边缘的误触。
- 所有非目标 View 设置 `clickable=false`、`focusable=false`。
- 各交互区之间使用至少 12dp 的无交互空白间隔；底部保留 ≥ 16dp 空白，不放置任何控件在导航栏/手势区。
- 总高度预算（dp）：顶部状态 40 + 间隔 12 + 点击区（目标 56 + 文本 20）76 + 间隔 12 + 长按区 76 + 间隔 12 + 按压区（目标 64 + 文本 20）84 + 间隔 12 + 手势区（目标 128 + 摘要文本 28）156 + 上下 padding 24 + 底部安全余量约 20–40 ≈ 504–524dp，低于 360×640dp 可用内容区，留有安全余量。
- 最终像素坐标应在测试包实现后、获批的只读预检中重新测量后写入任务书，**不得沿用本提案中的 dp 估算作为点击坐标**。

### 3.2 从上到下的视图建议

| 顺序 | View id（建议） | 控件类型 | 建议高度 | 是否可交互 | 初始文本 / contentDescription | 作用 |
|---|---|---|---|---|---|---|
| 1 | `tvStatus` | `TextView` | 40dp | 否 | `SAFETY TEST UI | lastEvent=NONE | strokes=0 | maxPointers=0` | 顶部只读状态栏，显示最近事件与全局摘要；`contentDescription` 同步 |
| 2 | `btnClick` | 大号 `Button` | 56dp | 是（仅点击） | `CLICK TARGET`；desc 含 `clickTarget clickCount=0` | 点击计数目标；仅在 `performClick`/`onClick` 时计数 |
| 3 | `tvClickCount` | `TextView` | 20dp | 否 | `CLICK_COUNT=0`；desc 同步 | 显示点击计数 |
| 4 | `btnLongPress` | 大号 `Button` | 56dp | 是（仅长按） | `LONG PRESS TARGET`；desc 含 `longPressTarget longCount=0` | 长按计数目标；`setOnLongClickListener` 返回 true；普通短点击不计入长按，可记录 `lastEvent=SHORT_TAP_IGNORED` |
| 5 | `tvLongCount` | `TextView` | 20dp | 否 | `LONG_COUNT=0`；desc 同步 | 显示长按计数 |
| 6 | `viewPressPad` | `View`（原生） | 64dp | 是（仅按下/抬起） | `PRESS DURATION PAD`；desc 含 `pressPad pressCount=0 lastDurationMs=0` | 使用 `OnTouchListener` 记录 `ACTION_DOWN` 时间戳与 `ACTION_UP` 时长；不设置 `OnClickListener`，不触发长按/点击计数 |
| 7 | `tvPressStats` | `TextView` | 20dp | 否 | `PRESS_COUNT=0 LAST_PRESS_MS=0 CANCEL_COUNT=0`；desc 同步 | 显示按压次数、最近按压时长（毫秒）、取消次数 |
| 8 | `viewGesturePad` | `View`（原生） | 128dp | 是（触摸轨迹区） | `GESTURE PAD (blank)`；desc 含 `gesturePad strokeSessions=0 maxPointers=0 lastEvent=NONE` | 大面积空白轨迹区；`OnTouchListener` 只记录 MotionEvent 事实：DOWN/UP/CANCEL 次数、起终点、时长、采样点数、最大 pointerCount、多指标记；不产生点击/长按/按压计数 |
| 9 | `tvGestureStats` | `TextView` | 28dp | 否 | `STROKES=0 MULTIPTR=0 LAST_SWIPE=NONE`；desc 同步 | 显示手势区统计与最近摘要 |

### 3.3 防误触设计要点

- 点击目标、长按目标、按压区与手势区之间均有 12dp 以上无交互间隔；点击/长按目标采用大按钮（约 312×56dp），但互不重叠。
- 按压区与手势区是不同 View，且中间有空白间隔；手势轨迹若从目标外开始或离开手势区，按原始 MotionEvent 记录但不计入“有效 stroke”，具体有效判定在测试前由架构师与实现共同定义并记录。
- 不在界面放置“重置”“删除”“退出”“设置”等额外按钮；不放置可点击的装饰控件。
- 不使用 Toast 作为唯一反馈（Toast 不进入普通布局且可能依赖系统窗口）；所有状态以界面可见 `TextView` 为准。
- 不拦截系统返回/主页以外行为；未来是否需要测试 `back`/`home` 全局动作不由此界面决定，需单独任务书与 whitelist 批准（未知 `globalAction` 枚举禁止枚举测试）。

## 4. 预期界面变化与可观测信号

> 以下为设计预期，不是本阶段实测结果。未来实际执行时以界面显示的计数与摘要为准；若平台事件分组与预期不同，应如实记录原始事件计数，不得在测试后编造或强改预期。

### 4.1 `click(x, y)`（点击目标内）

- 预期变化：`CLICK_COUNT` 从 N → N+1；`lastEvent=CLICK`；`clickCount` 的文本与 `contentDescription` 同步更新。
- 不应变化：`LONG_COUNT`、`PRESS_COUNT`、`STROKES`、`MULTIPTR`。
- 可观察信号：`tvClickCount` 文本、`btnClick`/`tvClickCount` 的 contentDescription、顶部 `tvStatus.lastEvent`。

### 4.2 `longClick(x, y)`（长按目标内）

- 预期变化：`LONG_COUNT` 从 M → M+1；`lastEvent=LONG_PRESS`；`longCount` 文本与 contentDescription 同步。
- 说明：视图同时处理普通点击时，把短点击显示为 `lastEvent=SHORT_TAP_IGNORED`，且不增加 `CLICK_COUNT`/`LONG_COUNT`；若未来实现选择短点击无响应，则 `lastEvent` 保持前值。该细节在实现前固定并由测试断言记录。
- 不应变化：`CLICK_COUNT`、`PRESS_COUNT`、`STROKES`、`MULTIPTR`。

### 4.3 `press(x, y, duration)`（按压区内）

- 预期变化：一次有效 DOWN→UP：`PRESS_COUNT` 从 P → P+1；`LAST_PRESS_MS` 更新为本次按压时长（毫秒，由 `ACTION_UP` eventTime − `ACTION_DOWN` eventTime 计算）；`lastEvent=PRESS`。
- 若产生 `ACTION_CANCEL`：`CANCEL_COUNT` +1、`lastEvent=PRESS_CANCEL`，不计入 `PRESS_COUNT`（或按批准的事件规则单独统计，规则在实现前冻结）。
- 不应变化：`CLICK_COUNT`、`LONG_COUNT`、`STROKES`。
- 可观察信号：`tvPressStats` 文本、`viewPressPad` 的 contentDescription、最近时长数值；未来测试应预先定义时长容差并记录原始显示值。

### 4.4 `swipe(...)`（手势区内）

- 预期变化：手势区内一次 DOWN→UP 完整 stroke：`STROKES` 从 S → S+1；`LAST_SWIPE` 更新为摘要（例如 `dur=...ms dx=... dy=... samples=... maxPtr=1`）；`lastEvent=SWIPE`（若起终点/事件满足滑动定义）或 `GESTURE_STROKE`（原始事件记录）。
- 若为多指同时触摸：`MULTIPTR` 计数按批准的规则增加（例如每次检测到 `maxPointerCount>=2` 的 stroke 记 1 次），`LAST_SWIPE` 摘要包含 `maxPtr=N`；单指/多指原始计数都能在文本中体现。
- 不应变化：`CLICK_COUNT`、`LONG_COUNT`、`PRESS_COUNT`。

### 4.5 `performGesture` / `performGestures`（手势区内）

- `performGesture(StrokeDescription)`：预期在 `viewGesturePad` 产生至少一次完整 DOWN→UP 事件序列，`STROKES` 增加；摘要记录起终点、时长、采样点数、最大 pointerCount。
- `performGestures` 多 stroke：
  - 顺序多 stroke：预期出现多组 DOWN→UP，`STROKES` 按实际接收的 stroke 数增加（例如两段顺序 stroke → `STROKES` +2）；摘要与顶部 `tvStatus.strokes` 同步。
  - 同时多指：预期 `maxPointers`/`MULTIPTR` 体现同时触点数；摘要区分 `MULTIPTR` 与单指 stroke。
- 不应变化：`CLICK_COUNT`、`LONG_COUNT`、`PRESS_COUNT`（若手势轨迹完全位于 gesture pad 内）。
- 重要：R16 手势时长/路径/点数/多 stroke 下限仍为 `UNKNOWN`，本阶段不做边界输入测试；未来具体测试用例（含参数、容差、有效/无效轨迹判定）必须由架构师另行批准。

### 4.6 只读观察映射

| 期望验证点 | 只读观察位置 | 观察方式（未来获批后） |
|---|---|---|
| 点击计数 | `tvClickCount` 文本 / `btnClick` 与 `tvClickCount` contentDescription | `accessibility` 只读 UI 树；先以 `windows` 定位窗口，再读取节点文本/desc；具体节点遍历步骤需获批只读预检 |
| 长按计数 | `tvLongCount` 文本 / `btnLongPress` desc | 同上 |
| 按压次数与最近时长 | `tvPressStats` 文本 / `viewPressPad` desc | 同上 |
| 滑动/多手势计数与最近摘要 | `tvGestureStats` 文本 / `viewGesturePad` desc / `tvStatus` | 同上 |
| 当前前台确为测试 Activity | `org.minigamebot.testui/.SafetyTestActivity` | ADB `dumpsys window` / `dumpsys activity activities` 只读 |
| 屏幕方向/尺寸/亮屏 | 720×1280 portrait；rotation 0 | ADB / MCP `screen op=state` 只读 |
| 初始/最终状态 | 所有计数为 0（除非测试步骤有意累加）；`lastEvent=NONE` | 只读 UI 树与界面文本 |

## 5. 安全与可逆性说明

- 测试界面没有任何真实业务后果：无登录、无支付、无网络交易、无删除、无注销、无通知发送、无文件/联系人/短信访问。
- 所有计数器仅内存保存；退出/重新打开 Activity 清零；不写设备存储；卸载即完全移除。
- 不申请额外权限；不成为默认输入法/Launcher/无障碍服务；不监听全局按键；不创建悬浮窗。
- 不包含隐藏控件、不拦截点击到其他应用；不自动执行任何触摸。
- 本提案不构成安装/运行/测试批准；在任何真实设备输入动作执行前，必须先由架构师批准：
  1. 测试界面包名、Activity、源码/APK 构建与安装方式；
  2. 测试界面 whitelist 与启动/退出/恢复方式；
  3. 只读观察通道与节点遍历步骤（特别是 `rootOrNull()` 读取测试界面节点的批准）；
  4. 具体测试动作、坐标、时长、手势参数、容差与停止条件。

## 6. 状态标记

- 本文件全部内容为设计提案：`STATIC_VERIFIED` 仅指方案设计与现有观察通道约束保持一致；实际测试界面与行为均为 `DEVICE_NOT_TESTED`。
- 未创建、未安装、未打开、未操作任何测试应用；未修改设备或仓库生产代码。