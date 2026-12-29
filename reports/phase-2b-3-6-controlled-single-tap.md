# Phase 2B.3.6 — Controlled Device Input Test A: Single Tap 阶段报告

## 1. 最终结论

**FAIL**

本阶段在唯一基线 `a061df2f864b9cd13bc10e3607095b95cd27441d` 上，经完整只读门禁通过后，执行了任务书唯一授权的一次正式封装调用：

```js
actions.click(360, 240, { timeoutMs: 5000 })
```

调用共 **1 次**，通过未修改的 `platform/actions.js` 默认 Accessibility 后端和默认 `platform/device.js` 屏幕读取路径完成。

**Actions API 报告成功，但专用测试 UI 的点击计数未发生变化：**

- API：`ok === true`、`kind === 'tap'`、`result === true`、`actionId === 1`，Promise 正常 resolve，耗时 323 ms；动作结束后队列空闲、`inFlight === null`、无 timeout、无 backend error。
- UI：动作返回后只读 Accessibility UI 树观察（12 个快照，起始偏移 30–2926 ms；窗口不超过 3 秒）以及最终完整树中，`CLICK_COUNT` 始终为 `0`，`lastEvent` 始终为 `NONE`，`btnClick` / `tvClickCount` / `tvStatus` 均未出现 `CLICK_COUNT=1`。

按任务书“若 3 秒内未观察到预期变化则本次 FAIL，不重复点击”，本阶段判定 **FAIL**。**未重试、未补点、未发送任何其他输入、未用 ADB/Shell/MCP 输入补救、未调用 `engines.stop`、未重启 Bot.js 或无障碍服务、未修改设置。**

本阶段唯一的一次单击授权已使用完毕并失败；在架构师审核本报告并给出新的明确授权前，不得再次执行点击或任何其他真实输入。

---

## 2. 基线与范围

| 项目 | 值 |
|---|---|
| 仓库 | `D:\MiniGameBot` |
| 分支 | `main` |
| 基线 commit | `a061df2f864b9cd13bc10e3607095b95cd27441d`（Phase 2B.3.5 验收通过提交） |
| 基线父提交 | `c72b5da6c03b4be481da3af01e39ae73b822d780` |
| 基线工作区 | 干净 |
| 本阶段新增 | `tests/actions/device_input_test/phase_2b_3_6/` 与 `reports/phase-2b-3-6-controlled-single-tap.md` |
| 生产代码修改 | 无（`platform/actions.js`、`platform/device.js` 等均未修改） |
| APK / keystore / ZIP | 未生成、未提交、未安装/卸载/覆盖 APK |
| Token / 凭据 | 未写入证据、未提交 |

本阶段只新增测试脚本、原始证据、结果 JSON 与报告，未接入 `main.node.js`，未执行其他输入或设备操作。

---

## 3. 设备与环境

| 项目 | 值 |
|---|---|
| ADB 设备 | `127.0.0.1:7555`（唯一连接设备） |
| 系统 | Android 12 / SDK 32 |
| 屏幕 | `720x1280`，density 320，portrait，`ROTATION_0`，15 FPS |
| Bot.js | 1.0.4 |
| 设备 Node | `v16.14.0`，V8 `9.4.146.24-node.20` |
| Auto.js Pro | `9.3.11-0` |
| 唯一允许应用 | `org.minigamebot.testui` / `org.minigamebot.testui/.SafetyTestActivity`（`MiniGameBot Safety Test UI`） |
| 唯一允许节点 | `btnClick` |
| 指定坐标 | `(360, 240)`（物理屏幕 px，不换算 dp） |
| 节点实测 bounds | `left=48, top=184, right=672, bottom=296`（中心 `(360,240)`） |

设备端原有 `/storage/emulated/0/botjs/mcp/MiniGameBot/platform/` 仅包含 `capabilities.js`、`device.js`、`screen-provider.js`，缺少 `actions.js`。执行前仅将本地基线 `platform/actions.js` 原样部署到设备 `/storage/emulated/0/botjs/mcp/MiniGameBot/platform/actions.js`，部署后 SHA-256 与本地基线完全一致；设备 `device.js` 与本地基线 SHA-256 一致，未改写。本地生产代码未改动。

---

## 4. 执行前只读门禁

### 4.1 必要准备与只读探针

1. **只读运行时探针**（`evidence/run1/runtime_probe.node.js`）：验证 Node 16 下异步等待与自然退出、`platform/actions.js` 可加载、`createActions().getStatus()` 只读可调用。结果：`asyncWaitCompleted=true`，无输入、无 action 方法调用、`engines` before/after=0。
2. **只读预检探针**（`evidence/run1/preflight_probe.node.js`）：由正式测试脚本相同代码生成，仅增加 `PREFLIGHT_ONLY_PROBE` 在唯一动作之前提前返回；结果：`preflightPassed=true`，失败 0 项，初始 token 检查 **63/63**，`clickCalls=0`，动作未执行。
3. **首次宿主编排预检的本地误报**：`run_single_tap.ps1` 第一版用 `\tdevice` 解析 `adb devices -l`，但该输出用空格分隔，导致宿主在**未推送脚本、未运行设备脚本、未发生任何点击**时本地误判 `BLOCKED`。已将该次只读记录归档到 `evidence/preflight_attempt1_parser_block/`；修正宿主解析（按空白行解析并确认仅一个连接设备）后执行唯一一次正式运行。该过程没有向设备发送任何输入，不是动作失败重试。

### 4.2 执行前 11 项只读检查

| # | 检查项 | 结果 | 依据 |
|---|---|---|---|
| 1 | ADB 设备唯一连接正常 | PASS | `pre_adb_devices.txt`：仅 `127.0.0.1:7555 device`；`adbUniqueConnected=true` |
| 2 | MCP `engines.list` = 0 | PASS | 预检/运行前 `count=0`；`evidence/run1/pre_mcp_engines_before.json`、`pre_run_mcp_engines.json` |
| 3 | 系统侧 Accessibility 服务启用 | PASS | `accessibility_enabled=1`；`enabled_accessibility_services` 含 `org.botjs.app`；`dumpsys accessibility` Bound services 含 `Service[label=Bot.js` |
| 4 | Node 侧 `accessibility.accessibility.enabled === true` | PASS | 初始 UI 快照 `accessibility.enabled=true` |
| 5 | Node 侧 `.service` 非 null | PASS | 初始 UI 快照 `servicePresent=true` |
| 6 | 测试 Activity 在前台 | PASS | ADB 焦点/恢复栈均指向 `org.minigamebot.testui/.SafetyTestActivity`；`mShowingDream=false`；设备侧目标窗口 `active=true` |
| 7 | `rootOrNull()` 正常返回 | PASS | 初始 UI 树快照 `ok=true`、根包名 `org.minigamebot.testui`、`windowId=21`、14 个节点 |
| 8 | 目标节点唯一存在 | PASS | `btnClick` 计数 1；`missingTargets=[]`、`duplicateTargets=[]` |
| 9 | 所有计数初始值为 0 | PASS | 初始 token 检查 63/63；`CLICK_COUNT=0`、`lastEvent=NONE`，其余计数/统计均为 0 |
| 10 | Actions 实例队列空闲且无 in-flight | PASS | `action_status_before.json`：`BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`blockedByPending=false`、`underlyingSettled=null`、全部 counters=0、`lastAction=null` |
| 11 | 屏幕 720×1280 / portrait / 320dpi / rotation=0 | PASS | `wm size`、`wm density`、`wm rotation=ROTATION_0`；`readDeviceInfo()`：720×1280、portrait、density 2、densityDpi 320；MCP `screen op=state`：720×1280/portrait/rotation 0/densityDpi 320 |

### 4.3 UI 树与目标检查

- 窗口：5 个；唯一目标窗口 `id=21`、`title=MiniGameBot Safety Test UI`、`type=TYPE_APPLICATION`、`active=true`、bounds `0,0,720,1280`。
- 根节点：`packageName=org.minigamebot.testui`、`windowId=21`；完整遍历 14 个节点，无截断、无缺失、无重复。
- `btnClick`：唯一；text `CLICK TARGET\nCLICK_COUNT=0`；contentDescription `btnClick CLICK_COUNT=0`；bounds 精确为 `48,184,672,296`；`clickable=true`、`enabled=true`、`visibleToUser=true`、`longClickable=false`；点击点 `(360,240)` 在允许区域内。
- 初始 `tvStatus`：`lastEvent=NONE | CLICK_COUNT=0 | LONG_COUNT=0 | PRESS_COUNT=0 | PRESS_CANCEL_COUNT=0 | GESTURE_CANCEL_COUNT=0 | STROKES=0 | MULTIPTR=0`。
- 初始 `tvClickCount`：text/desc 均含 `CLICK_COUNT=0`。
- 初始 63/63 token 检查通过（含 `tvPressStats`/`viewPressPad` 的 `PRESS_COUNT=0 LAST_PRESS_MS=0 CANCEL_COUNT=0`，以及 `tvGestureStats`/`viewGesturePad` 全部 `STROKES=0`、`MULTIPTR=0`、`DOWN_COUNT=0`、`UP_COUNT=0`、`GESTURE_CANCEL_COUNT=0`、`LAST_DURATION_MS=0`、`LAST_SAMPLES=0`、`LAST_MAX_POINTERS=0`、`LAST_START=0,0`、`LAST_END=0,0`）。

### 4.4 模块与工厂核对

- `platform/actions.js` SHA-256：`7b0589ec53f531c652a9ef085c05eeca730613821f58e6046bc977c91afb800d`（本地与设备一致）。
- `platform/device.js` SHA-256：`1c2e5e7889147c19e73cb1bc8ffa62030365e6f2f994ee67781e962084bfc920`（本地与设备一致）。
- 工厂调用：`createActions()`，参数 0 个，未注入 backend，`backendName='accessibility'`；`actions.click` 为函数。

---

## 5. 唯一一次动作调用记录

### 5.1 调用参数与返回

| 项目 | 值 |
|---|---|
| 调用 API | `actions.click(360, 240, { timeoutMs: 5000 })`（默认 Accessibility 后端） |
| 调用次数 | 1 |
| 调用开始 | `2026-12-29T04:46:18.686Z` |
| Promise 返回/结束 | `2026-12-29T04:46:19.009Z` |
| 调用总耗时 | 323 ms |
| Promise 状态 | resolve（未 reject） |
| API 结果 | `ok=true`、`actionId=1`、`kind='tap'`、`result=true` |
| API 内部开始/完成 | `2026-12-29T04:46:18.705Z` / `2026-12-29T04:46:18.997Z` |
| queueWaitMs | 13.587632999755442 |
| backendDurationMs | 290.96428399998695 |
| totalDurationMs | 304.5519169997424 |
| 请求指纹 | `request={kind:'tap', x:360, y:240}` |
| 屏幕信息 | `screen={width:720, height:1280, orientation:'portrait'}` |
| 错误 | `null` |

### 5.2 A 条件（Actions API 成功）逐项结果

| 检查 | 结果 | 实际值 |
|---|---|---|
| Promise resolve 且未 reject | PASS | `promiseResolved=true`, `promiseRejected=false` |
| `ok===true` | PASS | `true` |
| `kind==='tap'` | PASS | `tap` |
| `result===true` | PASS | `true` |
| `actionId===1` | PASS | `1` |
| `request.x=360, request.y=240` | PASS | `{kind:'tap',x:360,y:240}` |
| 屏幕 720×1280 portrait | PASS | `{width:720,height:1280,orientation:'portrait'}` |
| 结束后 `backendState=BACKEND_IDLE` / `idle=true` | PASS | `BACKEND_IDLE`, `true` |
| 结束后 `inFlight=null` / `queueLength=0` / `blockedByPending=false` | PASS | `null`, `0`, `false` |
| 顶层 `underlyingSettled=null` | PASS | `null` |
| counters：enqueued/started/succeeded = 1；failed/timedOutQueued/timedOutInFlight/lateSettled = 0 | PASS | 见 `action_status_after.json` |
| `lastAction.outcome='resolved_true'`，`code=null`，`error=null` | PASS | 见 `action_status_after.json` |

**A 条件总计：24/24 检查通过（PASS）。**

### 5.3 调用前/后 Actions 状态

- 调用前：`BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`blockedByPending=false`、`underlyingSettled=null`，所有 counters 0，`lastAction=null`。
- 调用刚返回时：`BACKEND_IDLE`、`idle=true`、`inFlight=null`、`queueLength=0`、`blockedByPending=false`、`underlyingSettled=null`，`enqueued=1`、`started=1`、`succeeded=1`、`failed=0`、`timedOutQueued=0`、`timedOutInFlight=0`、`lateSettled=0`，`lastAction.outcome='resolved_true'`、`code=null`、`error=null`。
- 观察结束后最终状态：与调用刚返回时完全一致，无 timeout、无 pending、无迟到 settle。

---

## 6. 动作后只读 UI 树观察

### 6.1 观察方法

- 仅通过 `require('accessibility')` 的只读实例属性（`.enabled`、`.service`、`.windows` 元数据）与 `rootOrNull()` 遍历只读 `LazyUiObject` getter；未调用任何节点动作方法、未截图、未启动/切换应用。
- 观察窗口 ≤ 3000 ms，每个快照按 250 ms 计划边界尝试；因每次树遍历有耗时，实际快照起始偏移如下。共 12 个快照，最后一个起始于动作返回后 2926 ms；之后补采一次完整只读树作为最终证据。

### 6.2 快照序列

| 快照 | 实际起始偏移 (ms) | `CLICK_COUNT` | `lastEvent` | `btnClick` / `tvClickCount` 含 `CLICK_COUNT=1` | 其他计数全 0 | B 条件 |
|---|---:|---:|---|---|---|---|
| 0 | 30 | 0 | NONE | 否 | 是 | FAIL |
| 1 | 291 | 0 | NONE | 否 | 是 | FAIL |
| 2 | 532 | 0 | NONE | 否 | 是 | FAIL |
| 3 | 770 | 0 | NONE | 否 | 是 | FAIL |
| 4 | 1007 | 0 | NONE | 否 | 是 | FAIL |
| 5 | 1252 | 0 | NONE | 否 | 是 | FAIL |
| 6 | 1713 | 0 | NONE | 否 | 是 | FAIL |
| 7 | 2279 | 0 | NONE | 否 | 是 | FAIL |
| 8 | 2471 | 0 | NONE | 否 | 是 | FAIL |
| 9 | 2638 | 0 | NONE | 否 | 是 | FAIL |
| 10 | 2780 | 0 | NONE | 否 | 是 | FAIL |
| 11 | 2926 | 0 | NONE | 否 | 是 | FAIL |

- 所有 12 个快照：`ok=true`，`CLICK_COUNT=0`，`CLICK_COUNT` 最大值为 0（从未 >1），`lastEvent=NONE`，其他所有计数/统计保持 0。
- 最终完整只读树于 `2026-12-29T04:46:22.071Z` 采集（动作返回后约 3062 ms，紧接观察循环自然结束，无额外输入）；结果同样是 `CLICK_COUNT=0`、`lastEvent=NONE`，其余计数为 0。
- 最终树关键节点：
  - `tvStatus` text/desc：`lastEvent=NONE | CLICK_COUNT=0 | LONG_COUNT=0 | PRESS_COUNT=0 | PRESS_CANCEL_COUNT=0 | GESTURE_CANCEL_COUNT=0 | STROKES=0 | MULTIPTR=0`
  - `btnClick` text：`CLICK TARGET\nCLICK_COUNT=0`；desc：`btnClick CLICK_COUNT=0`
  - `tvClickCount` text：`CLICK_COUNT=0`；desc：`tvClickCount CLICK_COUNT=0`
  - `btnLongPress` / `tvLongCount` / `viewPressPad` / `tvPressStats` / `viewGesturePad` / `tvGestureStats` 全部保持初始 0 状态和原 bounds。

### 6.3 B/C 条件判定

| 条件 | 要求 | 结果 |
|---|---|---|
| A. Actions API | resolve、`ok=true`、`result=true`、队列空闲、`inFlight=null`、无 timeout/backend error | **PASS** |
| B. UI 变化 | `CLICK_COUNT` 0→1；`btnClick` text/desc 均含 `CLICK_COUNT=1`；`tvClickCount` text/desc 均含 `CLICK_COUNT=1`；`tvStatus` 含 `CLICK_COUNT=1` 且 `lastEvent=CLICK` | **FAIL**：全程 `CLICK_COUNT=0`、`lastEvent=NONE` |
| C. 其他状态保持 0 | `LONG_COUNT`、`PRESS_COUNT`、`PRESS_CANCEL_COUNT`、`STROKES`、`MULTIPTR`、`GESTURE_CANCEL_COUNT` 保持 0 | **PASS**（且其余统计项均为 0） |
| `CLICK_COUNT` 不超过 1 | 全程 ≤1 | **PASS**（实际始终 0） |

**综合：A PASS + B FAIL + C PASS ⇒ 本阶段 FAIL。**

---

## 7. 停止条件检查

| 停止/失败条件 | 是否触发 | 事实 |
|---|---|---|
| 测试 Activity 不在前台 | 否 | 动作前后 ADB 焦点/恢复栈均为 `SafetyTestActivity`；设备侧目标窗口 active |
| Accessibility 服务不可用 | 否 | 系统设置、Bound Service、Node `.enabled=true`、`.service` 非 null |
| `rootOrNull()` 异常或 null | 否 | 12 个观察快照 + 初始/最终完整树均正常 |
| 目标节点不存在/重复/bounds 不符 | 否 | 初始/最终 `btnClick` 唯一，bounds `48,184,672,296`，可点/可用/可见 |
| 初始计数非 0 | 否 | 63/63 初始检查通过；所有计数 0，lastEvent NONE |
| 屏幕尺寸/方向/density 变化 | 否 | 动作前后均 720×1280、320dpi、rotation 0 |
| Actions 队列非空或已有 in-flight | 否 | 动作前/后均空闲，`inFlight=null` |
| API 超时/拒绝/返回 false | 否 | API resolve，`ok=true`、`result=true` |
| **点击后 3 秒内计数不变** | **是（最终 FAIL 依据）** | 12 个快照（30–2926 ms）+ 最终完整树均 `CLICK_COUNT=0` |
| 点击后计数 >1 | 否 | 最大 `CLICK_COUNT=0` |
| 其他计数意外变化 | 否 | 所有其他计数/统计保持 0 |
| 异常或引擎无法自然退出 | 否 | 无 errors；MCP `finished`，engines 0→0，自然退出 |

任务书触发项：“3 秒内未观察到预期变化判 FAIL，不重复点击”已执行；**没有重试**。

---

## 8. 安全边界与“无其他输入”核对

| 安全项 | 结果 |
|---|---|
| `actions.click` 调用次数 | 1（仅此一次） |
| 直接调用 `accessibility.click/longClick/press/swipe/performGesture(s)/performGlobalAction` | 否 |
| 注入 fake backend | 否 |
| ADB/Shell/MCP 输入命令 | 否（宿主只用只读查询 `dumpsys/wm/settings get/pm path/sha256sum/ls/engines list/screen state`；MCP 只 `engines.run_file` 运行本阶段只读/测试脚本） |
| 失败后重试 / 补点 / 补救输入 | 否 |
| 截图 | 否 |
| 启动/切换/重装/卸载应用 | 否 |
| 修改设置 / 重启无障碍 / 重启 Bot.js | 否 |
| `engines.stop` / kill / 强制停止 | 否 |
| 调用 `root()`、`currentPackage()`、`currentActivity()`、`enableService()`、`clearCache()` | 否 |
| 修改生产代码或已有设备模块 | 否；仅新增测试脚本/证据/报告；设备 `platform/actions.js` 为缺失后原样部署的基线副本（SHA 一致） |
| 其他真实输入 | 无（`longClick/press/swipe/gesture/gestures/globalAction/back/home` 均未调用） |

**意外状态变化核对：** 除“目标 `CLICK_COUNT` 未按预期从 0 变 1”这一失败事实外，未观察到其他 UI/计数/前台/屏幕/系统设置变化。`CLICK_COUNT` 始终为 0，而不是 >1；其他输入计数始终为 0。

---

## 9. 引擎自然退出与宿主后置检查

| 项目 | 值 |
|---|---|
| MCP 运行 | `engines op=run_file` 仅调用 1 次；`status=finished`；`waited=true`；MCP 记录 `durationMs=7289`；`executionId=6` |
| 设备脚本 | 开始 `2026-12-29T04:46:16.772Z`，结束 `2026-12-29T04:46:22.230Z`，脚本 durationMs=5457 |
| `engines` 列表 | 运行前 count=0；运行后 count=0 |
| 自然退出 | `naturalExit=true`；`hang=false`；未停止/杀死任何引擎 |
| 原始结果拉取 | 成功；`device_single_tap_raw.result.json` 305792 bytes；SHA-256 `7da1395928b3fee5438286339ce93cd43e8772906f456a6a6ad0f5d31d83da9c` |
| 动作后前台 | `SafetyTestActivity` 仍为焦点/恢复 Activity；`mShowingDream=false` |
| 动作后屏幕 | 720×1280，320dpi，`mCurrentRotation=ROTATION_0`，方向未变 |
| 动作后系统 Accessibility 设置 | 与动作前完全一致，未修改 |
| 宿主总耗时 | 7454 ms |

---

## 10. 失败事实与待架构师审核点

### 10.1 已确认事实

1. 唯一一次正式封装 `actions.click(360, 240, { timeoutMs: 5000 })` 通过默认 Accessibility 后端返回 `result: true`。
2. 同一脚本在动作前确认目标窗口、节点 bounds、可点击/可用/可见、初始计数全 0、屏幕与无障碍可用。
3. 动作后 3 秒内只读 UI 树 12 次 + 最终完整树均显示 `CLICK_COUNT=0`、`lastEvent=NONE`，其他计数保持 0。
4. 原生设备、前台 Activity、屏幕方向、无障碍设置均未变化，引擎自然退出，无异常。

### 10.2 本阶段未验证、未扩大范围排查的事项

- **Actions API 返回成功与测试 UI 未观察到状态变化之间的差异原因尚未确定**。可能涉及 Bot.js Accessibility `click()` 返回值语义、底层手势下发/确认与实际触摸事件送达、测试 UI 的点击处理方式，或 UI 树读取时序/缓存等，但本阶段按任务书禁止重试和其他输入，**没有**进行进一步设备实验或猜测性结论。
- 原始只读 `dumpsys accessibility` 显示 Bot.js `capabilities=41`；本阶段不对该值与 `click()` 行为的关系下结论，仅保留为原始证据供架构师复核。
- 架构师可重点审核：API 返回 `result=true` 是否仅代表调用/入队成功而非目标控件实际接收到点击；若是产品封装语义问题，将影响后续设备测试设计；但本阶段不修改生产代码、不重试、不扩大范围。

### 10.3 已知原始证据展示瑕疵（不改写原始结果）

- 原始脚本 `aChecks` 中 `status_inFlight_null` 检查为 `PASS`，但 `actual` 展示字段写成了 `"present"`（脚本把 null/undefined 都标记为非 undefined 标签）；`actionStatusAfterCall.inFlight` 实际为 `null`。该展示瑕疵不影响判定。
- 原始 `stopConditions` 为空是因为脚本未提前 break，完整走完 3 秒观察后自然退出；`observation.summary.bEverPassed=false`、`finalUiTreeBPass=false`，`overallStatus=FAIL`。任务书规定的“3 秒未变化即 FAIL 且不重复点击”已执行。
- 首次宿主只读预检的空白解析误报（未运行设备脚本、未发生点击）已按第 4.1 节归档保留。

---

## 11. 交付物与提交

阶段目录：`tests/actions/device_input_test/phase_2b_3_6/`

- `README.md`
- `device_single_tap.node.js`（设备端脚本；SHA-256 `de9d608b6eae37954dc8153b4bc4ed5d084ec119cf4996f5021854cdee76bb1e`）
- `run_single_tap.ps1`（宿主单次编排；含结果存在时拒绝重跑保护）
- `preflight_result.json`
- `action_result.json`
- `post_action_ui_tree.json`
- `action_status_before.json`
- `action_status_after.json`
- `observation_result.json`
- `result_summary.json`
- `evidence/`（原始设备结果、宿主摘要、MCP 运行/engines 证据、前后 ADB 只读快照、只读探针结果、首次预检误报归档、`SHA256SUMS` 输入文件等）
- `SHA256SUMS.txt`（覆盖阶段目录文件与本报告）

阶段报告：`reports/phase-2b-3-6-controlled-single-tap.md`

Git 基线为 `a061df2f864b9cd13bc10e3607095b95cd27441d`；本阶段新增文件作为独立提交推送 `origin/main`。未生成 ZIP；未提交 APK/keystore/Token/凭据；未修改生产代码。

---

## 12. 正式门禁状态（本阶段后）

| 项目 | 状态 |
|---|---|
| Phase 2B.3.1 输入 API 静态审计 | PASS |
| Phase 2B.3.2 Actions 初版 | PASS |
| Phase 2B.3.2.1 / 2B.3.2.2 生命周期与字段补正 | PASS |
| Phase 2B.3.5 专用测试 UI 与只读观察 | PASS |
| Phase 2B.3.6 Controlled Device Input Test A: Single Tap | **FAIL（本轮交付物；等待架构师审核）** |
| Actions 真实设备输入 | 本次唯一授权单击已使用且 FAIL；**不再有真实输入授权；重试 NOT APPROVED** |
| `longClick/press/swipe/gesture/gestures/globalAction/back/home` | NOT TESTED / 其他真实输入 NOT APPROVED |
| `main.node.js` 接入 | NOT APPROVED |
| Phase 2B.2 资源管理 | BLOCKED |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 |
| Phase 2C | NOT APPROVED |
| 模拟器刷新率 | 保持 15 FPS |

**最终建议：** 请架构师审核本次 FAIL 证据与 Actions API / UI 不一致现象；在获得新的明确授权前，Agent 不得再次执行点击或其他任何真实设备输入。