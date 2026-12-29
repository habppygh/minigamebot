# Phase 2B.3.5 — 专用安全测试界面与 Accessibility UI 树只读验证报告

## 1. 结论

**PASS（`DEVICE_READ_ONLY_VERIFIED`）**：在 MuMu（Android 12 / SDK 32 / 720×1280 / density 320 / portrait / 15 FPS）、Bot.js 1.0.4、Node.js v16.14.0 环境中，专用测试应用 `org.minigamebot.testui/.SafetyTestActivity` 在前台运行，Bot.js Accessibility Service 已启用并绑定；通过严格只读的 `accessibility.windows`、`rootOrNull()` 与节点遍历，成功识别 5 个窗口中的唯一目标窗口、读取根节点、遍历 14 个节点并找到全部 9 个目标节点；TextView / Button 文本、各目标节点 contentDescription、bounds、resource-id、clickable/longClickable/enabled 均读取成功；3 次重复只读读取的节点树、目标字段、初始状态和前台 Activity 完全一致；D5 初始状态 59/59 检查通过。

本阶段**没有执行任何真实输入动作、没有调用 `root()`/`window.root`/`select()`/`setText()`/节点动作方法、没有截图、没有修改设置或 APK、没有接入 `main.node.js`、没有进入 Phase 2C、没有生成 ZIP**。本结论只证明专用测试界面的只读观察通道可用，不代表任何 Actions 真实输入动作已验证。

## 2. 环境与基线

| 项目 | 值 |
|---|---|
| Repository baseline | `c72b5da6c03b4be481da3af01e39ae73b822d780`（`main`；父提交 `6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8`） |
| Device serial | `127.0.0.1:7555`（MuMu） |
| Device display | 720×1280，density 2 / 320 dpi，portrait，rotation 0，screenOn=true |
| Test package / Activity | `org.minigamebot.testui` / `org.minigamebot.testui/.SafetyTestActivity` |
| Test UI label | `MiniGameBot Safety Test UI` |
| Device Node runtime | Node `v16.14.0`；V8 `9.4.146.24-node.20`；Auto.js Pro `Pro 9.3.11-0`；`org.botjs.app:script` |
| Accessibility service | system `accessibility_enabled=1`；Bot.js service Enabled + Bound（`capabilities=41`）；Node `enabled=true`、`service` 非 null（object） |
| Raw evidence | `evidence/ui_tree/read1..3/`、`evidence/ui_tree/ui_tree_host_summary.json`、`evidence/ui_tree/mcp_screen_state.json` |
| Aggregated JSON | `ui_tree_readonly_result.json`、`observation_stability.json` |

## 3. D1 — 窗口读取

- 只读调用 `accessibility.accessibility.windows` 属性；未访问任何窗口的 `.root`。
- 窗口列表共 **5** 个窗口：4 个 `TYPE_SYSTEM`（原有系统状态/提示窗口，均 `active=false`）和 1 个 `TYPE_APPLICATION`。
- 唯一目标窗口：

| 字段 | 值 |
|---|---|
| index / id | 4 / 21 |
| title | `MiniGameBot Safety Test UI` |
| type | 1 (`TYPE_APPLICATION`) |
| active | `true` |
| layer | 0 |
| bounds | `left=0, top=0, right=720, bottom=1280`（720×1280） |

- 目标窗口按 `title === "MiniGameBot Safety Test UI" && type === 1` 唯一匹配；随后根节点 `root.windowId=21` 与目标窗口 `id=21` 一致、根节点 `packageName=org.minigamebot.testui`，确认读取的根节点属于该测试 Activity。
- 未出现权限弹窗或其他应用窗口抢占；系统 `TYPE_SYSTEM` 窗口为基线已有窗口，未作为目标、未遍历其节点。

## 4. D2 — 根节点读取

| 项目 | 实测结果 |
|---|---|
| 调用 API | 仅 `accessibility.accessibility.rootOrNull()`；**未调用 `root()`** |
| 返回值类型 | `object`；`isNull=false` |
| className | `android.widget.FrameLayout` |
| packageName | `org.minigamebot.testui` |
| windowId | 21（与 D1 目标窗口一致） |
| bounds | `left=0, top=0, right=720, bottom=1280`（720×1280） |
| childCount | 2 |
| 可安全遍历 | 是；遍历完成，无异常、无截断（14 节点，最大深度 4） |
| error | 无 |

## 5. D3 — 目标节点读取（9/9）

所有目标节点均存在且唯一，无缺失、无重复。以下为 read1 实测值；3 次读取完全一致。

| 目标节点 | className | bounds (l,t,r,b) | clickable / longClickable / enabled | text 摘要 | contentDescription 摘要 |
|---|---|---|---|---|---|
| `tvStatus` | `android.widget.TextView` | 48,72,672,160 | false / false / true | `lastEvent=NONE \| CLICK_COUNT=0 \| LONG_COUNT=0 \| PRESS_COUNT=0 \| PRESS_CANCEL_COUNT=0 \| GESTURE_CANCEL_COUNT=0 \| STROKES=0 \| MULTIPTR=0` | `tvStatus ` + 同上 |
| `btnClick` | `android.widget.Button` | 48,184,672,296 | true / false / true | `CLICK TARGET\nCLICK_COUNT=0` | `btnClick CLICK_COUNT=0` |
| `tvClickCount` | `android.widget.TextView` | 48,296,672,336 | false / false / true | `CLICK_COUNT=0` | `tvClickCount CLICK_COUNT=0` |
| `btnLongPress` | `android.widget.Button` | 48,360,672,472 | true / true / true | `LONG PRESS TARGET\nLONG_COUNT=0` | `btnLongPress LONG_COUNT=0` |
| `tvLongCount` | `android.widget.TextView` | 48,472,672,512 | false / false / true | `LONG_COUNT=0` | `tvLongCount LONG_COUNT=0` |
| `viewPressPad` | `android.view.View` | 48,536,672,664 | false / false / true | （空；非 TextView） | `viewPressPad PRESS_COUNT=0 LAST_PRESS_MS=0 CANCEL_COUNT=0` |
| `tvPressStats` | `android.widget.TextView` | 48,664,672,704 | false / false / true | `PRESS_COUNT=0 LAST_PRESS_MS=0 CANCEL_COUNT=0` | `tvPressStats ` + 同上 |
| `viewGesturePad` | `android.view.View` | 48,728,672,952 | false / false / true | （空；非 TextView） | `viewGesturePad STROKES=0 MULTIPTR=0 DOWN_COUNT=0 UP_COUNT=0 GESTURE_CANCEL_COUNT=0 LAST_DURATION_MS=0 LAST_SAMPLES=0 LAST_MAX_POINTERS=0 LAST_START=0,0 LAST_END=0,0` |
| `tvGestureStats` | `android.widget.TextView` | 48,952,672,1052 | false / false / true | `STROKES=0 MULTIPTR=0 DOWN_COUNT=0 UP_COUNT=0 GESTURE_CANCEL_COUNT=0 LAST_DURATION_MS=0 LAST_SAMPLES=0 LAST_MAX_POINTERS=0 LAST_START=0,0 LAST_END=0,0` | `tvGestureStats ` + 同上 |

补充：

- 9 个节点 `resource-id` 均为 `org.minigamebot.testui:id/<targetId>`；`visibleToUser=true`；`windowId=21`；`enabled=true`。
- `btnClick` 仅 `clickable=true`；`btnLongPress` 同时 `clickable=true`、`longClickable=true`；其余 7 个非按钮节点 `clickable=false`、`longClickable=false`。
- 完整节点树共 14 个节点：根 `FrameLayout` → `LinearLayout` → `android:id/content` `FrameLayout` → `LinearLayout`（9 个目标子节点）；另有 1 个 `android:id/statusBarBackground` 节点（`visibleToUser=false`）。所有节点均属 `org.minigamebot.testui`、`windowId=21`。
- 只读取 `text`/`desc`(contentDescription)/`className`/`packageName`/`id`/`fullId`/`boundsInScreen`/`clickable`/`longClickable`/`enabled`/`focusable`/`visibleToUser`/`depth`/`childCount`/`windowId` 只读属性；未调用任何节点动作方法。

## 6. D4 — 3 次重复只读稳定性

| 读取 | 设备结果状态 | 设备脚本耗时 | 节点数 / 深度 / 目标数 | MCP 状态 / engines | 前台 Activity（ADB 前后） |
|---|---|---|---|---|---|
| read1 | PASS | 2021 ms | 14 / 4 / 9 | `finished`；0→0；自然退出 | 测试 Activity / 测试 Activity |
| read2 | PASS | 1865 ms | 14 / 4 / 9 | `finished`；0→0；自然退出 | 测试 Activity / 测试 Activity |
| read3 | PASS | 2497 ms | 14 / 4 / 9 | `finished`；0→0；自然退出 | 测试 Activity / 测试 Activity |

- 3 次读取均为主机显式休眠 **1000 ms** 后发起下一次读取（宿主记录：read1 完成→read2 预检查 1048 ms；read2 完成→read3 预检查 1034 ms）。每次读取的设备脚本执行约 2 秒；由于主机的 ADB 前后护栏、MCP 调用和结果拉取开销，设备端 `startedAt` 起点间隔约 12.3 s / 11.3 s；期间**没有任何输入、点击、滑动、设置修改或应用切换**。设备时钟相对主机存在偏移，时间仅作原始记录，不用于跨设备时序比较。
- 比较结果（`observation_stability.json`）：
  - 节点数量：`[14, 14, 14]`，完全一致；
  - 最大深度：`[4, 4, 4]`；
  - 目标节点存在性：每次 9/9，`missingTargets=[]`、`duplicateTargets=[]`；
  - 窗口列表 / 目标窗口：5 个窗口，target id=21、title、type、active、layer、bounds 完全一致；
  - 根节点字段：className、packageName、windowId、bounds、childCount 等完全一致；
  - 9 个目标节点的 text、contentDescription、className、resource-id、bounds、clickable、longClickable、enabled、focusable、visibleToUser、depth、childCount、windowId 完全一致；
  - 完整 14 节点树逐字段完全一致；
  - 初始状态检查：每次 59/59 PASS，检查记录完全一致；
  - 前台 Activity：3 次读取的前/后 ADB focus 与 resumed 均为 `org.minigamebot.testui/.SafetyTestActivity`，文本内容一致；
  - 屏幕：720×1280 / 320 dpi / rotation 0，前后一致；无障碍设置前后逐字节一致。
- **未发生非预期变化**；`unexpectedChanges=[]`。

## 7. D5 — 初始状态校验（59/59 PASS）

| 校验项 | 预期 | TextView 文本 | contentDescription | 结果 |
|---|---|---|---|---|
| `tvStatus` | `lastEvent=NONE`，所有计数 0 | `lastEvent=NONE`；CLICK/LONG/PRESS/STROKES/MULTIPTR 均为 0；PRESS_CANCEL_COUNT=0；GESTURE_CANCEL_COUNT=0 | 前缀 `tvStatus `，其余相同 | PASS |
| 点击区 | `CLICK_COUNT=0` | `btnClick` 与 `tvClickCount` 文本均为 `CLICK_COUNT=0` | `btnClick CLICK_COUNT=0`、`tvClickCount CLICK_COUNT=0` | PASS |
| 长按区 | `LONG_COUNT=0` | `btnLongPress` 与 `tvLongCount` 文本均含 `LONG_COUNT=0` | `btnLongPress LONG_COUNT=0`、`tvLongCount LONG_COUNT=0` | PASS |
| 按压区 | `PRESS_COUNT=0`、`LAST_PRESS_MS=0`、`CANCEL_COUNT=0` | `tvPressStats` 文本完全匹配 | `tvPressStats` 与 `viewPressPad` 的 contentDescription 均匹配 | PASS |
| 手势区 | `STROKES=0`、`MULTIPTR=0`、`DOWN_COUNT=0`、`UP_COUNT=0`、`GESTURE_CANCEL_COUNT=0`、`LAST_DURATION_MS=0`、`LAST_SAMPLES=0`、`LAST_MAX_POINTERS=0`、`LAST_START=0,0`、`LAST_END=0,0` | `tvGestureStats` 文本完全匹配 | `tvGestureStats` 与 `viewGesturePad` 的 contentDescription 均匹配 | PASS |

- 共 59 项 token 检查，`failures=[]`；3 次读取均通过。
- `viewPressPad`、`viewGesturePad` 为原生 `android.view.View`，按设计 `text` 为空，其状态通过 contentDescription 暴露；其对应的 TextView `tvPressStats` / `tvGestureStats` 均同时校验了 text 与 contentDescription。

## 8. 只读观察通道分项结论（任务 E）

| 能力 | 结论 | 依据 |
|---|---|---|
| `windows getter` | **`DEVICE_READ_ONLY_VERIFIED`** | 返回 5 个窗口列表；唯一 target window id=21、title=`MiniGameBot Safety Test UI`、type=APPLICATION、active=true、bounds 720×1280；3 次一致 |
| `rootOrNull()` | **`DEVICE_READ_ONLY_VERIFIED`** | 返回 object 非 null；FrameLayout；packageName=`org.minigamebot.testui`；windowId=21；bounds 720×1280；childCount=2；无异常 |
| 节点遍历 | **`DEVICE_READ_ONLY_VERIFIED`** | 14 节点、最大深度 4、未截断；全部 9 个目标节点唯一存在；3 次完整树一致 |
| TextView 文本读取 | **`DEVICE_READ_ONLY_VERIFIED`** | 7 个 TextView/Button（`tvStatus`、`btnClick`、`tvClickCount`、`btnLongPress`、`tvLongCount`、`tvPressStats`、`tvGestureStats`）均读到非空文本；2 个 View 按设计为空；D5 全部通过 |
| contentDescription 读取 | **`DEVICE_READ_ONLY_VERIFIED`** | 9 个目标节点均读到非空 contentDescription；D5 全部通过 |
| 节点 bounds 读取 | **`DEVICE_READ_ONLY_VERIFIED`** | 9 个目标节点均返回非零 left/top/right/bottom/width/height/centerX/centerY；3 次一致 |
| ADB 前台护栏 | **`DEVICE_READ_ONLY_VERIFIED`** | 3 次读取前后 `mCurrentFocus`、`mFocusedApp`、`topResumedActivity`、`ResumedActivity` 均为 `org.minigamebot.testui/.SafetyTestActivity`；前后文本一致 |
| MCP `screen op=state` | **`DEVICE_READ_ONLY_VERIFIED`** | `screenOn=true`、720×1280、portrait、rotation=0、densityDpi=320；未调用 `screen op=capture` |

## 9. 停止条件检查

| 停止条件 | 本阶段情况 |
|---|---|
| Accessibility Service 不可用 | 未发生；system 与 Node 侧均启用，service 非 null |
| `rootOrNull()` 同步异常 / 返回 null | 未发生；3 次均返回 object，无异常 |
| 节点遍历异常 | 未发生；3 次遍历完成，无 error，无截断 |
| 测试 Activity 不在前台 | 未发生；3 次读取前后焦点与 resumed 均为测试 Activity |
| 出现权限弹窗 | 未发生；窗口列表无权限弹窗，前台为测试 Activity |
| 出现其他应用覆盖 | 未发生其他应用覆盖；4 个既有 `TYPE_SYSTEM` 系统窗口非 active，不是目标窗口 |
| 屏幕尺寸或方向变化 | 未发生；前后 720×1280、320 dpi、rotation 0 |
| 引擎运行异常或无法自然退出 | 未发生；3 次 `mcpStatus=finished`、engines 0→0、`naturalExit=true`、`hang=false` |
| 设备非预期状态变化 | 未发生；无障碍设置、wm size/density、前台状态前后一致 |

## 10. 安全边界与未验证范围

实际只执行：ADB 只读查询（`dumpsys window/activity/accessibility`、`settings get`、`wm size/density`、`sha256sum`、`ls`、`pull`）、MCP `screen op=state`、`engines op=list`、`engines op=run_file`（3 次只读 Node 脚本，均自然退出）、ADB push 只读脚本与 pull 结果 JSON。

未执行：任何输入 API（click/longClick/press/swipe/performGesture/performGestures/performGlobalAction/back/home）、ADB/Shell/MCP 输入、`select()`、`setText()`、节点动作方法、`root()`、`window.root`、`currentPackage()`、`currentActivity()`、`takeScreenshot()`、`enableService()`、`clearCache()`、`getServiceAsync()`、`screen op=capture`、`engines.stop`、设置/APK/生产代码修改、应用启动或切换、重启服务、kill 进程、ZIP 生成。

**限制**：本阶段只验证指定测试 Activity 在当前设备环境下的只读 UI 树观察；不证明其他应用或系统窗口可遍历，不证明 Actions 动作有效，也不构成真实设备输入授权。

## 11. 文件索引

| 文件 | 说明 |
|---|---|
| `ui_tree_readonly_result.json` | 阶段只读 UI 树综合结果（D1–D5、宿主护栏、安全标志、分项结论） |
| `observation_stability.json` | 3 次只读读取的逐字段稳定性比较 |
| `ui_tree_readonly_report.md` | 本报告 |
| `evidence/device_readonly_ui_tree.node.js` | 设备端只读 Node 遍历脚本（只调用 `windows`/`rootOrNull()`/只读节点属性） |
| `evidence/run_ui_tree_readonly.ps1` | 主机侧只读 ADB 护栏 + MCP 编排脚本（3 次读取，显式 1000 ms 间隔，无重试） |
| `evidence/build_ui_tree_artifacts.js` | 由原始结果确定性生成两个 JSON 交付物 |
| `evidence/ui_tree/` | 3 次读取原始结果、宿主检查、MCP 响应与屏幕状态 |
| `app/`、`BUILD.md` 等 | 测试 UI 源码、资源与构建配置；APK 为本地忽略产物，不提交 |
