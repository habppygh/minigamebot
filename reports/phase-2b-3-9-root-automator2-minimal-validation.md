# Phase 2B.3.9 — RootAutomator2 Minimal Controlled Device Validation

- 阶段：Phase 2B.3.9
- 仓库：https://github.com/habppygh/minigamebot
- 固定基线：`267dbf775967beda97c361c49e497deb64d4b6ed`
- 执行日期：2026-12-29（Asia/Shanghai）
- **最终判定：BLOCKED（未创建 session，未执行任何真实输入）**
- 阻塞原因：`SAFETY_TEST_ACTIVITY_NOT_FOREGROUND_BEFORE_SESSION` → 按任务书 §4.4 / §8 / §13 在创建 RootAutomator2 session 前停止，未启动/重建测试 UI

## 1. 结论摘要

1. **当前不能执行本轮唯一授权的 `ra.press(360, 240, 50)`，因此实际真实输入次数为 0。** 执行前只读检查发现设备前台不是 `org.minigamebot.testui/.SafetyTestActivity`，而是 `app.lawnchair/.LawnchairLauncher`；`dumpsys activity activities` 中也不存在 `org.minigamebot.testui` 的 ActivityRecord。
2. **安全门禁按任务书执行：** 任务书 §4.4 明确“必须确认 SafetyTestActivity 已在前台……如果初始状态不符合要求，直接 BLOCKED”，且禁止通过重建 Activity 重置测试状态。因此没有启动/切换/重建测试 UI，没有执行任何输入，也没有创建 RootAutomator2 session。
3. **其他只读门禁结果：** APK 身份与 SHA-256 匹配（`07e947d7…4175`）；Android 12/SDK 32；Node `v16.14.0`；屏幕 720×1280 / 320dpi / rotation 0；Bot.js 1.0.4/10004；无障碍服务已启用并绑定；MCP engines 执行前为 0；无 `app_process`/`RootAutomator2` 服务端进程。
4. **当前 root 权限只读检查：AVAILABLE。** `shell.checkAccess("root")` 返回 `true`（304ms）；`shell.isRootAvailable()` 返回 `true`（147ms）；仅在授权标志为 true 后执行只读 `shell.exec("id", {root:true})`，返回 `uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0`、`code=0`。这是权限检查，不是输入命令。
5. **RootAutomator2 API 存在性检查通过：** `require('root_automator')` 加载成功，导出 `["createRootAutomator", "createRootAutomator2"]`；`createRootAutomator2` 为 `function`；设备内模块源码 `/data/data/org.botjs.app/files/v8/built_in_modules/root_automator.js`（SHA-256 `b88c745c82613bf63097a9302f502857579ac09018b52895af34a6f5567d9a3e`，23508 bytes）包含 `press(x, y, duration) {`、`exit(forced) {`、`tap → press(x,y,TAP_TIMEOUT)` 与 `TAP_TIMEOUT = 5`，与 Phase 2B.3.7 冻结静态审计一致。**没有调用 `createRootAutomator2()`，没有调用 `press()` / `tap()` / `exit()`。**
6. **当前测试 UI 状态无法验证且不存在于前台：** 当前无障碍窗口列表中 active 窗口为 `Lawnchair`（id 7，type 1，bounds 0,0–720,1280）；当前 `rootOrNull()` 的 package 为 `app.lawnchair`；`org.minigamebot.testui` 仅有一个后台进程 pid 3119，没有任何 ActivityRecord，也没有 `btnClick`/`tvStatus` 等测试 UI 节点。`CLICK_COUNT`、`lastEvent` 等初始状态无法读取，未伪造为 0/NONE。
7. **进程状态与残留：**
   - 执行前存在一个休眠的 `su` 进程 pid 1881（ppid 1863 `sh -`，u0_a42）；当时无 `app_process` / `RootAutomator2` 服务端进程。
   - 只读 root `id` 检查后观测到新的休眠 `su` 进程 pid 4669（ppid 2203 `org.botjs.app:script`，u0_a52）。因此宿主 `postStateUnchanged=false`（进程字符串与内存字段变化）；前台、屏幕、无障碍设置未变。
   - 按任务规则**未执行任何 kill、force-stop、清理或重启**；该残留 `su` 已如实记录，交由架构师决定后续处理。没有 RootAutomator2 服务端残留（因为从未创建 session）。
8. **没有可报告的 press 结果或目标 UI 效果：** 未创建 session、未执行 press、未执行 `ra.exit()`；分层状态分别为 Root `AVAILABLE`、Session 创建 `NOT_ATTEMPTED`、press `NOT_ATTEMPTED`、服务端响应 `NOT_APPLICABLE`、目标 UI `TARGET_EFFECT_UNVERIFIED`、Session 清理 `NOT_APPLICABLE_NO_SESSION_CREATED`。**本阶段没有验证 root_automator2 的注入能力。**

## 2. 固定基线与仓库状态

- `git rev-parse HEAD`：`267dbf775967beda97c361c49e497deb64d4b6ed`（与任务书固定基线一致；远端 `origin/main` 在本阶段开始时也是同一 SHA）。
- `git diff --name-only 267dbf77... -- platform main.node.js config`：空；无生产代码修改。
- 本阶段只新增 `tests/actions/device_input_test/phase_2b_3_9/` 与 `reports/phase-2b-3-9-*` 文件；开始前工作区干净，最终提交后工作区干净。
- 未修改 Actions、未接入 `main.node.js`、未开发 RootAutomator2 adapter。

## 3. 设备与运行时身份（只读）

| 项 | 实测值 | 证据 |
| --- | --- | --- |
| ADB 设备 | 唯一在线设备 `127.0.0.1:7555`，`SM-A5260`，`x86_64` | `evidence/preflight/pre_adb_devices.txt`、`host_preflight_summary.json` |
| Android | 12 / SDK 32 | `host_preflight_summary.json:preflight.deviceOs` |
| Bot.js 包 | `org.botjs.app`，versionName `1.0.4`，versionCode `10004` | `pre_botjs_package_dump.txt` |
| Bot.js APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`（与任务书期望一致） | `pre_botjs_apk_sha256.txt` |
| 屏幕/密度/旋转 | 720×1280，density 320，ROTATION_0 | `pre_wm_size.txt`、`pre_wm_density.txt`、`pre_window_rotation.txt` |
| 设备端 Node | `v16.14.0`，V8 `9.4.146.24-node.20`，AutoJsPro `Pro 9.3.11-0`，pid 2203 | `device_readonly_probe_raw.result.json:runtime` |
| 无障碍 | `accessibility_enabled=1`，Bot.js service 已绑定；Node `enabled=true`、`service` 非 null | `pre_accessibility_settings.txt`、`pre_dumpsys_accessibility_relevant.txt`、probe `accessibility` |
| 测试 UI APK | 已安装 `org.minigamebot.testui`（只读 `pm path` 验证） | `pre_testui_pm_path.txt` |

## 4. 执行前只读门禁

| 门禁 | 结果 | 说明 |
| --- | --- | --- |
| Git 基线 HEAD | PASS | `267dbf775967beda97c361c49e497deb64d4b6ed` |
| 生产路径无修改 | PASS | `git diff` 为空 |
| ADB 唯一连接 | PASS | 唯一 `127.0.0.1:7555 device` |
| Android 12 / SDK 32 | PASS | 12 / 32 |
| Bot.js 1.0.4 / 10004 | PASS | 包信息只读核对 |
| APK SHA-256 | PASS | 与任务书/历史一致 |
| 屏幕 720×1280 / 320dpi / rotation 0 | PASS | ADB `wm` + `dumpsys window displays` + MCP screen state |
| Accessibility 已启用并绑定 | PASS | 设置与 `dumpsys accessibility` 只读核对 |
| 无 RootAutomator2 / app_process 残留 | PASS（当时） | 无 `app_process` / `root_automator` / `RootAutomator`；但存在休眠 `su` pid 1881（见 §7） |
| MCP engines 执行前为 0 | PASS | `pre_mcp_engines.json` count=0 |
| **SafetyTestActivity 在前台/resumed** | **FAIL** | 实际为 `app.lawnchair/.LawnchairLauncher`；`dumpsys activity activities` 中无 testui ActivityRecord |
| **初始 UI 树与 0/NONE 状态** | **无法验证（BLOCKED）** | 当前活动窗口为 Lawnchair，无 `btnClick` / `tvStatus` 节点，不伪造计数 |

**门禁结论：** `hostPreflightAllGatesPassed=false`，`failures=["org.minigamebot.testui/.SafetyTestActivity is not the foreground/resumed Activity (per task must BLOCKED, no Activity reset/launch)"]`。按 §4.4 直接 BLOCKED，不创建 session、不输入。

## 5. Root 权限与 RootAutomator2 API 只读核对

检查由 `device_readonly_probe.node.js` 通过一次只读 MCP `run_file` 完成（`executionId=7`，MCP status=`finished`，自然退出，结果已拉取；**内部零输入调用**）。

### 5.1 Root 权限（当前实时）

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `shell.checkAccess("root")` | `true`（304ms，resolved） | probe `root.checkAccess` |
| `shell.isRootAvailable()` | `true`（147ms，resolved） | probe `root.isRootAvailable` |
| `shell.exec("id", {root:true})`（仅授权标志 true 后只读执行） | `code=0`，`uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0` | probe `root.idRoot` |
| Root 可用性判定 | `AVAILABLE` | probe `root.availability` |

### 5.2 RootAutomator2 API 存在性（未创建 session）

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `require('root_automator')` | 加载成功，无异常 | probe `rootAutomatorApi` |
| exports | `["createRootAutomator", "createRootAutomator2"]` | 同上 |
| `createRootAutomator2` 类型 | `function` | 同上 |
| 设备内模块路径 | `/data/data/org.botjs.app/files/v8/built_in_modules/root_automator.js` | 同上 |
| 模块源码 SHA-256 / 大小 | `b88c745c82613bf63097a9302f502857579ac09018b52895af34a6f5567d9a3e` / 23508 bytes | 同上 |
| `function createRootAutomator2(options)` | 找到（charIndex 21049） | 同上 |
| `exports.createRootAutomator2 = createRootAutomator2;` | 找到（charIndex 21437） | 同上 |
| `press(x, y, duration) {` | 找到（charIndex 12899） | 同上 |
| `exit(forced) {` | 找到（charIndex 11348） | 同上 |
| `tap()` → `press(x, y, TAP_TIMEOUT)` | 找到；`TAP_TIMEOUT = 5` 找到 | 同上 |
| 是否调用 `createRootAutomator2()` / `press()` / `tap()` / `exit()` | **全部未调用（0/0/0/0）** | probe `safety`、`rootAutomatorApi` |

> 说明：本阶段只核对公开模块导出与设备内模块 JS 源码中的方法存在性，与 Phase 2B.3.7 冻结静态审计的 `root_automator.js` 行号/调用链一致；本阶段没有进入模板 DEX/服务端运行期验证，因为创建 session 已被前置门禁阻止。

## 6. 测试 UI 当前实际状态（只读）

- 宿主 ADB：`mCurrentFocus=Window{d87ede0 u0 app.lawnchair/app.lawnchair.LawnchairLauncher}`；`mFocusedApp=ActivityRecord{... app.lawnchair/.LawnchairLauncher t2}`；`topResumedActivity` / `ResumedActivity` 均为 Lawnchair。
- 宿主 `dumpsys activity activities` 检索 `org.minigamebot.testui`：无输出（无 Activity 记录）。
- 进程列表中只有后台进程 `u0_a54 3119 ... org.minigamebot.testui`，没有对应前台 Activity。
- 设备端 Accessibility 只读窗口：5 个窗口，唯一 active 窗口为 `title="Lawnchair"` type=1 layer=0 bounds 0,0–720,1280；`accessibility.rootOrNull()` 返回 packageName `app.lawnchair`，rootWindowId=7，rootBounds=0,0–720,1280。
- 当前 UI 树遍历中 `targetWindowPresent=false`、`targetWindowCount=0`；`tvStatus`、`btnClick`、`tvClickCount` 等全部 target nodes 缺失；`point360_240` 无 btnClick 命中。
- 因此 `CLICK_COUNT`、`lastEvent`、`LONG_COUNT`、`PRESS_COUNT` 等状态在真实测试 UI 中**不可读、未验证**；本报告不将它们记录为“已确认 0/NONE”。

## 7. 进程与残留状态

执行前/后由宿主 ADB 只读采集，补充快照见 `evidence/preflight/post_probe_process_detail.txt`。

| 进程 | 观测 | 说明 |
| --- | --- | --- |
| `su` pid 1881（ppid 1863 `sh -`，u0_a42） | 探针前后均存在，状态 `S (sleeping)` | 本阶段开始前已存在的休眠 root shell 进程；不是 `app_process`/RootAutomator2 服务端；未清理/未 kill |
| `su` pid 4669（ppid 2203 `org.botjs.app:script`，u0_a52） | 只读 root `id` 检查后出现，状态 `S (sleeping)` | 由 `shell.exec("id",{root:true})` 只读身份检查引出的休眠 `su`；未执行任何输入；未清理/未 kill |
| `org.botjs.app` 及其 `:script` / `:remote` / `:inputmethod` | pid 2156 / 2203 / 2603 / 2609 持续存在 | Bot.js 常驻进程；探测引擎通过 MCP `run_file` 执行一次后自然退出，MCP engines 计数回到 0 |
| `org.minigamebot.testui` | pid 3119 存在（后台进程） | 无 ActivityRecord，不在前台 |
| `app_process` / `root_automator` / `RootAutomator2` / `com.stardust` | 未发现 | 未创建过 RootAutomator2 session，无 RootAutomator2 服务端残留 |

说明：宿主摘要中的 `postStateUnchanged=false`、`processListRelevantUnchanged=false` 来自：
1) 探测后新增休眠 `su` pid 4669；
2) 进程 RSS/VSZ 等动态字段变化。
前台窗口、屏幕尺寸/密度/旋转、无障碍设置均保持未变（对应 checks 均为 true）。宿主脚本未做任何进程回收。

## 8. 实际执行行为与安全边界

- **真实输入次数：0 / 1 授权上限。**
- 未调用：`createRootAutomator2()`（0 次）、`ra.press()`（0 次）、`ra.tap()`（0 次）、`ra.exit()`（0 次）、`actions.click()`（0 次）、`accessibility.click()`（0 次）、`longClick()`、`swipe()`、`gesture()/gestures()`、`touchDown/touchMove/touchUp()`、`UiObject.click()`、节点输入、Shell/ADB 输入、Shizuku 输入、其他 root 输入。
- 未启动、切换、关闭或重建 `org.minigamebot.testui` 或其他应用；未调用 `am start`；未修改无障碍服务、Android 设置、MuMu 15FPS、MCP 配置、APK、生产代码。
- 未截图、未使用 MediaProjection、未调用 MCP 截图；仅使用 `screen op=state` 只读元数据。
- 未调用 `engines.stop`、`kill`、`force-stop`、重启 Bot.js 或任何进程清理。
- 只读操作：ADB 查询/文件 push 探测脚本、MCP `run_file` 执行只读 probe 一次（自然退出）、ADB pull probe 结果；probe 内部无任何输入 API 调用。宿主和 probe 内安全计数器均为 0 输入。

## 9. 分层判定

| 层级 | 状态 | 说明 |
| --- | --- | --- |
| Root 权限 | `AVAILABLE` | `checkAccess("root")=true`、`isRootAvailable()=true`、`id` 返回 `uid=0(root)` |
| Session 创建 | `NOT_ATTEMPTED` | 前置前台门禁失败，未调用 `createRootAutomator2()` |
| press Promise | `NOT_ATTEMPTED` | 未执行唯一授权的 `press(360,240,50)`；无 Promise 结果 |
| 服务端响应 | `NOT_APPLICABLE` / `UNKNOWN` | 未创建 session，无服务端 ACK/ERROR 可读 |
| 目标 UI 效果 | `TARGET_EFFECT_UNVERIFIED` | 测试 UI 不在前台，无 `btnClick`，未执行输入；不把状态写成成功或“未触发”的实测结论 |
| Session 清理 | `NOT_APPLICABLE_NO_SESSION_CREATED` | 无 session 需 `exit`；无 RootAutomator2 服务端残留；但存在两个休眠 `su` 进程（见 §7） |
| **最终判定** | **`BLOCKED`** | 按任务书 §4.4 / §8 初始前台不符合要求，未执行唯一动作 |

## 10. RootAutomator2 能力边界与 UNKNOWN 项

- 本阶段**没有**验证 RootAutomator2 session 能否创建成功、`press()` 是否 resolve、服务端是否回写 `code=0`、`InputManager.injectInputEvent(event, 2)` 是否到达目标窗口、按钮是否触发。
- RootAutomator2 的完成语义仍按 Phase 2B.3.7 静态审计：Promise resolve 仅代表服务端 ack；服务端吞掉 `Method.invoke` Boolean 与异常并回写 `code=0`；这不等同于目标 UI 点击成功。本阶段没有产生新的运行期反驳或确认证据。
- `postStateUnchanged=false` 与残留 `su` 进程是当前环境需要架构师决定的事项；本阶段按规则未擅自清理。
- 目标 `SafetyTestActivity` 当前只有后台进程，无 ActivityRecord；无法确认初始 `CLICK_COUNT=0 / lastEvent=NONE`，因此即使 root 与 API 检查通过，也不能绕过 §4.4 门禁执行输入。

## 11. 后续最小验证建议（仅建议，未执行）

1. 请架构师决定是否在下一份任务书中**明确授权**将 `org.minigamebot.testui/.SafetyTestActivity` 置前/重建为干净测试状态（本阶段明确禁止重置，故未执行）；或者由人工先在设备上将测试 UI 置前并保持运行。
2. 在下一阶段启动前确认当前残留的休眠 `su` 进程（pid 1881、4669）是否影响验收；如需清理，应由架构师授权单独处理，不要在本阶段隐式 kill。
3. 若下一任务书重新授权一次 `ra.press(360, 240, 50)`：建议在新的阶段/新的证据目录中执行，不复用本次 BLOCKED 结果为 press 证据；继续只允许一次 session 创建、一次 press、一次 `ra.exit(true)`，并在 3 秒只读观察中分别记录 `CLICK_COUNT`、`lastEvent` 与其他统计。
4. 在任何 root_automator2 运行期测试前，保留 RootAutomator2 服务端进程清理策略与残留记录要求；本次已证明前置门禁能阻止在不安全状态下误输入。

## 12. 交付物

- `reports/phase-2b-3-9-root-automator2-minimal-validation.md`（本报告）
- `reports/phase-2b-3-9-results.json`（机器可读 BLOCKED 结果）
- `reports/phase-2b-3-9-evidence-index.md`（证据索引与 SHA-256）
- `tests/actions/device_input_test/phase_2b_3_9/device_readonly_probe.node.js`（只读 probe，零 session/零 press）
- `tests/actions/device_input_test/phase_2b_3_9/run_readonly_preflight.ps1`（宿主机只读门禁与单次 probe 编排）
- `tests/actions/device_input_test/phase_2b_3_9/build_results.node.js`
- `tests/actions/device_input_test/phase_2b_3_9/validate_phase_2b_3_9.node.js` 与 `results/phase_2b_3_9_validation.result.json`
- `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/`：宿主只读快照、MCP 运行记录、设备 probe 原始结果、补充进程快照
- `tests/actions/device_input_test/phase_2b_3_9/SHA256SUMS.txt`

## 13. 停止状态

按任务书停止条件，本阶段在执行前只读门禁发现测试 UI 不在前台后立即 BLOCKED，未创建 session、未执行任何输入、未执行清理/kill。等待架构师独立审核与下一份任务书；不进入 Phase 2C，不实施 adapter，不切换 Shizuku/Shell，不自行进行第二次尝试。