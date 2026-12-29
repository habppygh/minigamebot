# Phase 2B.3.9 — Evidence Index

- 阶段：Phase 2B.3.9 — RootAutomator2 Minimal Controlled Device Validation
- 固定基线：`267dbf775967beda97c361c49e497deb64d4b6ed`
- 最终判定：**BLOCKED（0 次真实输入）**
- 阻塞原因：执行前只读门禁发现 `org.minigamebot.testui/.SafetyTestActivity` 不在前台；按任务书 §4.4 未启动/重建测试 UI，未创建 session，未执行 `press(360,240,50)`。
- 证据目录：`tests/actions/device_input_test/phase_2b_3_9/`
- 机器可读结果：`reports/phase-2b-3-9-results.json`
- 报告：`reports/phase-2b-3-9-root-automator2-minimal-validation.md`
- 哈希清单：`tests/actions/device_input_test/phase_2b_3_9/SHA256SUMS.txt`

> 证据分层：`REAL_DEVICE_COLLECTED` = 本轮宿主/设备真实只读采集；`STATIC_SOURCE` = 脚本文本与设备内模块源码只读核对；`HISTORICAL_FROZEN` = 引用已归档 Phase 2B.3.7 静态审计；`DERIVED` = 由原始证据生成的报告/结果/校验文件，非新设备输入。

## 1. 关键文件 SHA-256

| 文件（相对仓库根） | SHA-256 | 类型 |
| --- | --- | --- |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/device_readonly_probe_raw.result.json` | `619334db4b06821e345e9730a1c9cc306fda2ca106fb3c2a4438961880beb91e` | `REAL_DEVICE_COLLECTED`（设备只读 probe） |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/host_preflight_summary.json` | `649f49cde166d6cb1d8fa1c9b4b2109ceded2549afaa84c92be320374b3a2141` | `REAL_DEVICE_COLLECTED` / 宿主派生 |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/post_probe_process_detail.txt` | `8c3b60932c97dda52cc41d6c39be9715b6986ce959a60fea0ff460a5c7572733` | `REAL_DEVICE_COLLECTED`（补充只读 ps/focus 采集） |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/pre_botjs_apk_sha256.txt` | `da0ced653ba10a5d634660d47fb0d1d352b2f981889c1c57168619eb6465a329` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/pre_window_focus.txt` | `e63c9d4cb44aec97b6ba6470d410c8ae793fff4695c52029f0d299bdac74bab5` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/pre_activity_resumed.txt` | `37efec975191ace0b62620625f1273716f37c9b6d76eb07e47c785981a73fd01` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/pre_processes.txt` | `bbe3dfb4e6a4b9ae86f8b49794a639f396324914779db25fea30f4e89d397eca` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_9/evidence/preflight/post_processes.txt` | `19aec247e60726c1720f5d757a29970170b5276783db7a1ca41c3bf09666fb76` | `REAL_DEVICE_COLLECTED` |
| `tests/actions/device_input_test/phase_2b_3_9/device_readonly_probe.node.js` | `cba95a612625abe224f827de982ab002d1a62b2d436f2e9f1b1f0cf4b3723354` | `STATIC_SOURCE`（零 session/零 press） |
| `tests/actions/device_input_test/phase_2b_3_9/run_readonly_preflight.ps1` | `a358e5aee05fc2399e46252d38ba69bfc324234e3a3ee14878f894d94c11f877` | `STATIC_SOURCE`（只读宿主编排） |
| `tests/actions/device_input_test/phase_2b_3_9/build_results.node.js` | `bc335b249c9f561908d1c77325813a793518b6ae54c2ad64102582ed7e3567eb` | `STATIC_SOURCE` |
| `tests/actions/device_input_test/phase_2b_3_9/validate_phase_2b_3_9.node.js` | `04645acceccb210dc20836652b8b2a4b560b7983155804c5277c1fbbb5e1e300` | `STATIC_SOURCE` |
| `tests/actions/device_input_test/phase_2b_3_9/results/phase_2b_3_9_validation.result.json` | `afbec4c326648c60e730270cf6f476ba3aa2eff71d839b3fceb49a6041a1d88e` | `DERIVED`（54/54 PASS） |
| `reports/phase-2b-3-9-root-automator2-minimal-validation.md` | `06ea6f9d4f9329290c558ca49068edc0bdd7d17464ac23d59cbbe235bd6056c6` | `DERIVED`（报告） |
| `reports/phase-2b-3-9-results.json` | `e91d1298e8592a4193ee22026469906b6856e51559628fc5143dd5737e0a3760` | `DERIVED`（机器结果） |

`SHA256SUMS.txt` 列出阶段目录下除自身外的全部 35 个文件哈希（脚本、设备 probe 原始结果、宿主摘要、所有 pre/post 只读文本、MCP 运行记录与校验结果）。`SHA256SUMS.txt` 自身不包含在清单内。

## 2. 分项证据定位

| 证据 ID | 结论 | 可复核位置 | 类型 |
| --- | --- | --- | --- |
| E-2B39-01 | 基线 `HEAD=267dbf775967beda97c361c49e497deb64d4b6ed`；`platform/main.node.js/config` 相对基线无 diff；开始时只有未跟踪的 phase_2b_3_9 目录 | `host_preflight_summary.json:git`、`host_preflight_summary.json:checks.gitBaselineHeadMatch/productionPathsUnchangedVsBaseline`；`results.json:identity/git` | `REAL_DEVICE_COLLECTED` + `STATIC_SOURCE` |
| E-2B39-02 | Bot.js 包 `org.botjs.app`，versionName `1.0.4` / versionCode `10004`，安装 APK 路径 `/data/app/~~grhHZGlcIL6DKAgN6cFMaQ==/org.botjs.app-oxMWFIesF4pTIpTcNk0PJA==/base.apk`，SHA-256 `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` 与任务书一致 | `pre_botjs_package_dump.txt`、`pre_botjs_pm_path.txt`、`pre_botjs_apk_sha256.txt`、`host_preflight_summary.json:preflight.botjs` | `REAL_DEVICE_COLLECTED` |
| E-2B39-03 | 设备 `127.0.0.1:7555` 唯一在线；Android 12 / SDK 32 / SM-A5260 / x86_64；屏幕 720×1280、320dpi、ROTATION_0；MCP screen state 一致；设备端 Node `v16.14.0`、AutoJsPro `Pro 9.3.11-0`、pid 2203 | `pre_adb_devices.txt`、`pre_wm_size.txt`、`pre_wm_density.txt`、`pre_window_rotation.txt`、`pre_mcp_screen_state.json`、`device_readonly_probe_raw.result.json:runtime` | `REAL_DEVICE_COLLECTED` |
| E-2B39-04 | Accessibility 已启用：`accessibility_enabled=1`、`enabled_accessibility_services` 包含 `org.botjs.app/...`、Bound services 含 `Service[label=Bot.js]`；Node probe `enabled=true, servicePresent=true` | `pre_accessibility_settings.txt`、`pre_dumpsys_accessibility_relevant.txt`、`device_readonly_probe_raw.result.json:accessibility` | `REAL_DEVICE_COLLECTED` |
| E-2B39-05 | **前台门禁失败**：宿主 `mCurrentFocus=Window{d87ede0 u0 app.lawnchair/app.lawnchair.LawnchairLauncher}`、`mFocusedApp=...app.lawnchair/.LawnchairLauncher t2`、`topResumedActivity=...LawnchairLauncher`；`dumpsys activity activities` 无 `org.minigamebot.testui`；Node active window title=`Lawnchair`（type=1），root package=`app.lawnchair`，`targetWindowPresent=false`，`targetWindowCount=0`，无任何 target node；测试 UI 只有后台进程 pid 3119，无 Activity | `pre_window_focus.txt`、`pre_activity_resumed.txt`、`post_window_focus.txt`、`post_activity_resumed.txt`、`device_readonly_probe_raw.result.json:accessibility/foregroundAssessment`、`post_probe_process_detail.txt` | `REAL_DEVICE_COLLECTED` |
| E-2B39-06 | Root 当前只读检查 `AVAILABLE`：`shell.checkAccess("root")` 返回 `true`（304ms，resolved），`shell.isRootAvailable()` 返回 `true`（147ms），`shell.exec("id",{root:true})` 返回 `code=0`、`uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0` | `device_readonly_probe_raw.result.json:root`、`results.json:rootPermission` | `REAL_DEVICE_COLLECTED` |
| E-2B39-07 | RootAutomator2 API 存在性：`require('root_automator')` 加载；exports `["createRootAutomator","createRootAutomator2"]`；`createRootAutomator2` 为 `function`；设备模块 `/data/data/org.botjs.app/files/v8/built_in_modules/root_automator.js`，SHA-256 `b88c745c82613bf63097a9302f502857579ac09018b52895af34a6f5567d9a3e`，23508 bytes；源码中 `createRootAutomator2`、`press(x, y, duration) {`、`exit(forced) {`、`tap → press`、`TAP_TIMEOUT = 5` 均找到 | `device_readonly_probe_raw.result.json:rootAutomatorApi`；对照冻结静态审计 `reports/phase-2b-3-7-alternative-input-backend-audit.md §3.3` | `REAL_DEVICE_COLLECTED`（设备只读源码核对） + `HISTORICAL_FROZEN` |
| E-2B39-08 | **零真实输入**：probe `safety` 全部 0/false：createRootAutomator2CallCount=0、rootAutomatorSessionCreated=false、pressCallCount=0、tapCallCount=0、touch*=0、exitCallCount=0、accessibilityClick=0、actionsClick=0、shellInputCommandCount=0；probe 内唯一 root shell 命令为只读 `id`（授权标志 true 后） | `device_readonly_probe_raw.result.json:safety`、`root`；`host_preflight_summary.json:safety`；`results.json:safety`；validator 静态检查（无 `rootAutomatorModule.createRootAutomator2(` / `ra.press(` / `ra.tap(` / `ra.exit(` / `actions.click(` 等） | `REAL_DEVICE_COLLECTED` + `STATIC_SOURCE` |
| E-2B39-09 | 只读 probe 通过 MCP `engines.run_file` 执行恰好 1 次（executionId=7，status=finished，naturalExit=true，hostDurationMs=6489，probe 6423ms，结果已拉回）；MCP engines 运行前/后均 count=0；宿主脚本未执行正式 session/press | `probe_mcp_run.json`、`probe_mcp_engines_after.json`、`pre_mcp_engines.json`、`host_preflight_summary.json:probeRun`、`mcp_engines` 计数 | `REAL_DEVICE_COLLECTED` |
| E-2B39-10 | 进程状态与残留：执行前 `su` pid 1881（ppid 1863 `sh -`, 休眠）和后台 testui pid 3119；无 `app_process`/root_automator/RootAutomator；只读 root `id` 后观测到 `su` pid 4669（ppid 2203 `org.botjs.app:script`, 休眠）；因此 host `postStateUnchanged=false`，`processListRelevantUnchanged=false`；未 kill/清理任何进程 | `pre_processes.txt`、`post_processes.txt`、`post_probe_process_detail.txt`、`host_preflight_summary.json:preflight.processes/post/checks`、`results.json:sessionCleanup` | `REAL_DEVICE_COLLECTED` |
| E-2B39-11 | 最终分层：Root=`AVAILABLE`；Session 创建=`NOT_ATTEMPTED`；press=`NOT_ATTEMPTED`；服务端响应=`NOT_APPLICABLE`；目标 UI=`TARGET_EFFECT_UNVERIFIED`；Session 清理=`NOT_APPLICABLE_NO_SESSION_CREATED`；最终=`BLOCKED` | `reports/phase-2b-3-9-results.json`（`finalVerdict`、`rootPermission`、`session`、`press`、`targetUiObservation`、`sessionCleanup`）；报告 §9 | `DERIVED` |
| E-2B39-12 | 一致性与静态校验：Node 16 校验 54/54 PASS；验证器确认 host/probe/results 三者一致、APK SHA 匹配、0 输入、无会话/press、前台失败、API 核对通过 | `results/phase_2b_3_9_validation.result.json`（`summary.total=54, pass=54, fail=0`）；`validate_phase_2b_3_9.node.js` | `DERIVED` |

## 3. 分层状态表

| 层级 | 状态 | 证据 |
| --- | --- | --- |
| Root 权限 | `AVAILABLE` | E-2B39-06 |
| Session 创建 | `NOT_ATTEMPTED` | E-2B39-08；前置前台门禁 BLOCKED |
| press Promise | `NOT_ATTEMPTED` | E-2B39-08；授权调用 `ra.press(360,240,50)` 未执行 |
| 服务端响应 | `NOT_APPLICABLE` | 未创建 session，无 ACK/ERROR |
| 目标 UI 效果 | `TARGET_EFFECT_UNVERIFIED` | E-2B39-05；测试 UI 不在前台，无 btnClick，无输入 |
| Session 清理 | `NOT_APPLICABLE_NO_SESSION_CREATED` | 无 session/无 RootAutomator2 服务端；存在休眠 `su` 1881/4669（未清理） |
| 最终判定 | `BLOCKED` | `INITIAL_FOREGROUND_GATE_FAILED_NO_INPUT` |

## 4. 证据边界声明

- 本索引与报告中的设备数据均来自本轮只读 ADB 查询、MCP 只读 probe 与设备端模块源码读取；未将静态推断写成设备实测。
- `RootAutomator2` 的服务端注入路径、Android 12 隐藏 API 反射结果、`press` Promise 行为与按钮目标效果在本轮**均未运行测试**，仍为 `UNKNOWN/UNVERIFIED`；不得把本次 BLOCKED 报告当作注入成功或失败证据。
- 休眠 `su` 进程 1881、4669 是实际残留观测；其中 4669 由只读 root `id` 检查后出现，报告已如实列出，未执行 kill。`postStateUnchanged=false` 已如实保留，未修饰成 true。
- 文件哈希以 `SHA256SUMS.txt` 与 §1 表为准；所有文件在提交前工作区为当前采集版本，最终提交后工作区干净。