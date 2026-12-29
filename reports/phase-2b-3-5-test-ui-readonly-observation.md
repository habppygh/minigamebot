# Phase 2B.3.5 — 专用安全测试界面实现与只读 UI 树验证报告

- 阶段：Phase 2B.3.5（专用安全测试界面实现与只读 UI 树验证）
- 基线提交（本阶段唯一提交的父提交）：`c72b5da6c03b4be481da3af01e39ae73b822d780`
- 基线父提交：`6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8`
- 分支：`main`；起始工作区干净
- 本阶段提交：一个独立审计提交（提交哈希由提交后的 `git rev-parse HEAD` 记录到交付摘要；提交前无法将自身哈希写入本文件）
- 本阶段范围：独立原生测试应用实现、APK 构建与静态安全审计、唯一测试 APK 安装与 Activity 启动、Bot.js Accessibility 只读 UI 树验证（D1–D5）、只读观察通道可靠性结论（任务 E）
- 严格边界：**本阶段不执行任何真实输入动作，不修改生产代码，不接入 `main.node.js`，不进入 Phase 2C，不生成 ZIP**

## 1. 最终状态表（提交架构师审核）

| 项目 | 状态 | 依据 / 说明 |
|---|---|---|
| Phase 2B.3.1–2B.3.3 | PASS（维持） | 既有裁定，未修改 |
| Phase 2B.3.4 | PASS（维持） | 既有裁定，基线 `c72b5da...` |
| 专用测试 UI 实现 | **PASS** | 原生 Java 应用；9 个目标 View；TextView 文本与 contentDescription 同步；内存统计；无网络/持久化/服务/悬浮窗/自动触摸 |
| APK 静态安全审计 | **PASS** | 14/14 检查通过；无权限、无 INTERNET、无危险权限、无 service/receiver/provider；唯一 exported Activity；debuggable=false、allowBackup=false；无第三方运行时依赖；v2 签名通过 |
| 安装与启动 | **PASS** | 安装前无同名包；`adb install` Success；安装后 SHA-256 与本地一致；`am start -W` Status ok / COLD；前台与 ResumedActivity 为测试 Activity；无障碍设置/屏幕参数未变 |
| Accessibility UI 树只读读取 | **PASS** | D1–D5 全部 PASS；`DEVICE_READ_ONLY_VERIFIED`；3 次读取一致；9 个目标节点与初始状态 59/59 检查通过 |
| Actions 真实输入 | **NOT TESTED** | 本阶段严格只读，未调用任何输入 API 或等价输入 |
| Actions 真实输入授权 | **NOT APPROVED** | 本阶段验收通过也不自动获得；由架构师另行裁定 |
| Phase 2B.2 资源管理 | **BLOCKED** | 门禁维持不变 |
| D1 Accessibility Screenshot | 暂停，等待 Bot.js 官方回复 | 未调用截图/`screen op=capture` |
| Phase 2C | **NOT APPROVED** | 未进入 |
| `main.node.js` 接入 Actions | 未批准 / 未接入 | 生产代码零改动 |
| 模拟器刷新率 | 保持 15 FPS | 未修改配置；屏幕状态 720×1280、portrait、rotation 0 |
| ZIP 打包 | 未生成 | 按本轮用户要求仅上传 GitHub |

## 2. 基线、变更范围与安全边界

### 2.1 Git 基线

| 检查 | 结果 |
|---|---|
| 当前分支 | `main` |
| 起始 HEAD | `c72b5da6c03b4be481da3af01e39ae73b822d780`（与任务书指定基线一致） |
| HEAD^ | `6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8` |
| 起始工作区 | `git status --porcelain` 为空 |
| 阶段范围 | 仅新增 `tests/actions/device_readiness_audit/phase_2b_3_5/` 与 `reports/phase-2b-3-5-test-ui-readonly-observation.md` |
| 禁止修改项 | `platform/actions.js`、`main.node.js`、`platform/screen-provider.js`、Phase 1 冻结模块、既有测试结果和报告均未修改 |

### 2.2 本阶段新增交付物

- `tests/actions/device_readiness_audit/phase_2b_3_5/README.md`
- `tests/actions/device_readiness_audit/phase_2b_3_5/BUILD.md`
- `tests/actions/device_readiness_audit/phase_2b_3_5/app/`（原生 Java 源码、Manifest、布局与资源）
- `tests/actions/device_readiness_audit/phase_2b_3_5/apk_static_audit.md`
- `tests/actions/device_readiness_audit/phase_2b_3_5/apk_manifest_audit.json`
- `tests/actions/device_readiness_audit/phase_2b_3_5/ui_tree_readonly_report.md`
- `tests/actions/device_readiness_audit/phase_2b_3_5/ui_tree_readonly_result.json`
- `tests/actions/device_readiness_audit/phase_2b_3_5/observation_stability.json`
- `tests/actions/device_readiness_audit/phase_2b_3_5/SHA256SUMS.txt`
- `tests/actions/device_readiness_audit/phase_2b_3_5/evidence/`（构建、静态审计、安装启动、只读 UI 树脚本与原始结果）
- `reports/phase-2b-3-5-test-ui-readonly-observation.md`（本报告）

APK 位于本地 `app/build/outputs/apk/release/app-release.apk`，被 `.gitignore` 忽略，**不提交 Git**。

### 2.3 实际执行的授权操作

- 创建原生测试应用源码/构建配置并执行 `gradle assembleRelease`；
- 使用 `aapt2`、`apksigner`、zip 条目、Gradle 依赖与源码模式扫描进行 APK 静态安全审计；
- 安装前只读检查设备无同名 package；执行唯一一次 `adb install` 安装指定 APK；执行唯一一次 `am start -W` 启动指定 Activity；
- ADB 只读核对安装路径、安装后 APK SHA-256、package dump、前台窗口与 ResumedActivity、无障碍设置、wm size/density；
- MCP `engines op=list`、`screen op=state`、`engines op=run_file` 运行本阶段只读 Node 脚本 3 次；脚本均自然退出，engines 0→0；
- ADB 只读查询与 push/pull 本阶段脚本和结果。

### 2.4 严格禁止项遵守情况

- 未调用 `click`、`longClick`、`press`、`swipe`、`performGesture`、`performGestures`、`performGlobalAction`、`back`、`home`。
- 未调用 ADB/Shell `input`、MCP 输入、`select()`、`setText()`、节点动作方法（`click`/`longClick`/`focus`/`select`/`setText`/`scroll`/`performAction` 等）。
- 未调用 `root()`、`window.root`、`currentPackage()`、`currentActivity()`、`takeScreenshot()`、`enableService()`、`clearCache()`、`getServiceAsync()`。
- 未调用 `screen op=capture`、任何截图/MediaProjection。
- 未修改无障碍设置、系统设置、APK 或生产代码；未覆盖/卸载其他应用；未重启/终止 Bot.js 进程；未调用 `engines.stop`。
- 未接入 `main.node.js`；未进入 Phase 2C；未生成 ZIP。

## 3. 任务 A — 专用测试 UI 实现

### 3.1 应用身份与结构

| 项目 | 值 |
|---|---|
| Package / Activity | `org.minigamebot.testui` / `org.minigamebot.testui/.SafetyTestActivity` |
| Label | `MiniGameBot Safety Test UI` |
| Language | Java（仅原生 Android SDK View，无 AndroidX/第三方依赖） |
| Version | `versionCode=1`，`versionName=1.0.0` |
| minSdk / targetSdk / compileSdk | 24 / 32 / 34 |
| Activity 属性 | 唯一 Activity；`exported=true`；`screenOrientation=portrait`；`debuggable=false`；`allowBackup=false`；`usesCleartextTraffic=false` |

### 3.2 目标节点与事件设计

9 个目标 View 全部实现：`tvStatus`、`btnClick`、`tvClickCount`、`btnLongPress`、`tvLongCount`、`viewPressPad`、`tvPressStats`、`viewGesturePad`、`tvGestureStats`。

- 无账号/登录、无支付/网络交易、无 INTERNET/存储/悬浮窗/无障碍/系统设置权限、无后台服务/悬浮窗、不读取用户数据/不写数据库/SharedPreferences/用户文件、不自动执行触摸或手势。
- 所有统计仅内存保存，Activity 重建清零；统一 `renderState()` 同步写入 TextView 文本与对应 View 的 contentDescription。
- 点击区仅实际 `onClick` 回调增加 `CLICK_COUNT`；长按区仅 `onLongClick` 增加 `LONG_COUNT`，短点击记 `lastEvent=SHORT_TAP_IGNORED` 不误增长按；按压区记录 DOWN/UP/持续时长/CANCEL，不增加点击/长按统计；手势区仅记录原始 MotionEvent 的 DOWN/UP/CANCEL、起点/终点/时长/采样数/最大 pointerCount，多指按实际 pointerCount 统计 `MULTIPTR`，不绘制覆盖层。
- 源码静态扫描 19 个敏感模式全部 `NO_MATCH`（`evidence/source_static_scan.txt`）。

任务 A 结论：**PASS**。

## 4. 任务 B — APK 静态安全审计

| 项目 | 结果 |
|---|---|
| APK SHA-256 | `3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666` |
| 大小 | 13004 bytes |
| Package / Version | `org.minigamebot.testui`；versionCode=1 / versionName=1.0.0 |
| Permissions | `[]`（无任何 `uses-permission`） |
| INTERNET / 危险权限 | 无 / 无 |
| Accessibility service / 悬浮窗 | 无无障碍服务声明；无 `SYSTEM_ALERT_WINDOW` / WindowManager |
| service / receiver / provider | 均 0 |
| Activity | 仅 1 个 `org.minigamebot.testui.SafetyTestActivity`，exported=true，portrait |
| 安全属性 | debuggable=false、allowBackup=false、usesCleartextTraffic=false |
| 运行时依赖 | `releaseRuntimeClasspath`: **No dependencies** |
| APK 条目 | 仅 Manifest/resources.arsc/classes.dex/res 资源/AGP 元数据，无 native lib/额外 assets |
| 签名 | APK Signature Scheme v2 验证通过（本地 Android Debug 证书，仅测试安装；APK/keystore 不提交） |
| 静态检查 | **14/14 PASS**（PKG、VER、SDK、PERM、NET、DANGER、COMP、ACT、EXPORT、HARDEN、DEPS、CONTENT、SIGN、SHA） |

原始证据：`evidence/apk_audit/`、`evidence/source_static_scan.txt`、`evidence/gradle_build_final.log`、`apk_manifest_audit.json`、`apk_static_audit.md`。

任务 B 结论：**PASS（`STATIC_VERIFIED`）**。

## 5. 任务 C — 构建、安装与启动

### 5.1 构建

- 使用本地工具链 JDK Temurin 17.0.21.1、Gradle 8.7、Android SDK platform `android-34`、build-tools `34.0.0`、AGP 8.5.2。
- 因离线依赖缺少 kotlin-reflect/annotations、在线 lintVital 下载 TLS 失败，在 `app/build.gradle` 中关闭 release lint 检查（`checkReleaseBuilds false` / `abortOnError false`），随后 `assembleRelease` 成功。最终构建日志保存为 `evidence/gradle_build_final.log`，失败日志已删除。
- 本阶段静态审计已覆盖权限、Manifest、组件、依赖、条目、签名与源码敏感模式；关闭 lint 不影响静态安全审计结论。

### 5.2 安装前检查与安装

- 安装前 `pm path org.minigamebot.testui` 为空，确认设备无同名 package；未覆盖安装。
- `evidence/run_install_launch.ps1` 执行一次 `adb install`：`Performing Streamed Install` / `Success`。
- 安装路径：`/data/app/~~Ndp5pCzr9hsTODIozzwyFA==/org.minigamebot.testui-GK1-6b-lBgSjAIgXOSlvsQ==/base.apk`。
- `pull` 回安装 APK 核对 SHA-256：`3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666`，与本地一致；13004 bytes。
- 设备 package dump：versionCode=1、minSdk=24、targetSdk=32、versionName=1.0.0。

### 5.3 启动与只读确认

- `am start -W -n org.minigamebot.testui/.SafetyTestActivity`：`Status: ok`，`LaunchState: COLD`，`TotalTime: 1332`，`WaitTime: 1348`。
- 启动后只读 dump：
  - `mCurrentFocus=Window{80d6491 u0 org.minigamebot.testui/org.minigamebot.testui.SafetyTestActivity}`；
  - `mFocusedApp=ActivityRecord{908df35 u0 org.minigamebot.testui/.SafetyTestActivity t372}`；
  - `topResumedActivity`、`ResumedActivity` 均为测试 Activity；
  - `mShowingDream=false`、`mDreamingLockscreen=false`。
- 无障碍设置与 wm size/density 前后一致；屏幕保持 720×1280 / 320 dpi。
- 安装启动摘要 `evidence/device/run1/install_launch_summary.json` 8 项检查全部 true，status=PASS。
- 说明：脚本初版 `accSame` 比较逻辑误把 pre 第一行与 post 全文件比较导致误报 FAIL，实际前后文件完全相同；已修正为整文件比较并基于已有原始结果重算摘要为 PASS，**未重新安装或重启 Activity**。

任务 C 结论：**PASS**。

## 6. 任务 D — Accessibility UI 树只读验证

### 6.1 D1 窗口读取

- 系统侧：`accessibility_enabled=1`；Bot.js service 在 Enabled 与 Bound services 中（`capabilities=41`）。
- Node 侧：`accessibility.accessibility.enabled=true`（boolean）；`.service` 非 null（object）。
- `accessibility.windows` getter 返回 **5** 个窗口（原始结果 3 次一致）：
  - 4 个 `TYPE_SYSTEM`（id=8/4/18/17，active=false，为基线已有系统状态/提示窗口）；
  - 1 个 `TYPE_APPLICATION`：index=4、id=21、title=`MiniGameBot Safety Test UI`、active=true、layer=0、bounds=`0,0,720,1280`。
- 按 title + type 唯一识别目标窗口；`rootOrNull()` 根节点 `windowId=21` 与目标窗口 id 一致、`packageName=org.minigamebot.testui`。
- 未访问任何 `window.root`；未出现权限弹窗或其他应用窗口。

D1 判定：**PASS**。

### 6.2 D2 根节点读取

- 只调用 `accessibility.accessibility.rootOrNull()`，未调用 `root()`。
- 返回类型 `object`，`isNull=false`，无异常。
- 根节点：`android.widget.FrameLayout`，packageName=`org.minigamebot.testui`，windowId=21，bounds=`0,0,720,1280`，childCount=2。
- 可安全遍历；完整遍历 14 节点、最大深度 4，无截断、无异常。

D2 判定：**PASS**。

### 6.3 D3 目标节点读取

9 个目标节点全部找到且唯一（无缺失、无重复），均属 `org.minigamebot.testui`、windowId=21、visibleToUser=true、enabled=true：

| 目标节点 | className | bounds | clickable / longClickable | text | contentDescription |
|---|---|---|---|---|---|
| `tvStatus` | TextView | 48,72,672,160 | false / false | 非空（`lastEvent=NONE \| CLICK_COUNT=0 \| LONG_COUNT=0 \| PRESS_COUNT=0 \| PRESS_CANCEL_COUNT=0 \| GESTURE_CANCEL_COUNT=0 \| STROKES=0 \| MULTIPTR=0`） | 非空（`tvStatus ` + 同上） |
| `btnClick` | Button | 48,184,672,296 | true / false | `CLICK TARGET\nCLICK_COUNT=0` | `btnClick CLICK_COUNT=0` |
| `tvClickCount` | TextView | 48,296,672,336 | false / false | `CLICK_COUNT=0` | `tvClickCount CLICK_COUNT=0` |
| `btnLongPress` | Button | 48,360,672,472 | true / true | `LONG PRESS TARGET\nLONG_COUNT=0` | `btnLongPress LONG_COUNT=0` |
| `tvLongCount` | TextView | 48,472,672,512 | false / false | `LONG_COUNT=0` | `tvLongCount LONG_COUNT=0` |
| `viewPressPad` | View | 48,536,672,664 | false / false | 空（非 TextView） | `viewPressPad PRESS_COUNT=0 LAST_PRESS_MS=0 CANCEL_COUNT=0` |
| `tvPressStats` | TextView | 48,664,672,704 | false / false | `PRESS_COUNT=0 LAST_PRESS_MS=0 CANCEL_COUNT=0` | `tvPressStats ` + 同上 |
| `viewGesturePad` | View | 48,728,672,952 | false / false | 空（非 TextView） | `viewGesturePad STROKES=0 MULTIPTR=0 DOWN_COUNT=0 UP_COUNT=0 GESTURE_CANCEL_COUNT=0 LAST_DURATION_MS=0 LAST_SAMPLES=0 LAST_MAX_POINTERS=0 LAST_START=0,0 LAST_END=0,0` |
| `tvGestureStats` | TextView | 48,952,672,1052 | false / false | `STROKES=0 MULTIPTR=0 DOWN_COUNT=0 UP_COUNT=0 GESTURE_CANCEL_COUNT=0 LAST_DURATION_MS=0 LAST_SAMPLES=0 LAST_MAX_POINTERS=0 LAST_START=0,0 LAST_END=0,0` | `tvGestureStats ` + 同上 |

- resource-id 均存在：`org.minigamebot.testui:id/<targetId>`。
- 完整节点树另含根/容器共 5 个非目标节点与 1 个 `statusBarBackground`（`visibleToUser=false`），总计 14 节点。
- 仅调用只读属性 getter；未调用任何节点动作方法。

D3 判定：**PASS**。

### 6.4 D4 重复只读稳定性

| 读取 | 结果文件 | 设备脚本耗时 | 节点数/深度/目标数 | 宿主引擎状态 | 前台 Activity 前后 |
|---|---|---|---|---|---|
| read1 | `evidence/ui_tree/read1/device_readonly_ui_tree.result.json` | 2021 ms | 14 / 4 / 9 | finished；0→0；自然退出 | 测试 Activity / 测试 Activity |
| read2 | `evidence/ui_tree/read2/device_readonly_ui_tree.result.json` | 1865 ms | 14 / 4 / 9 | finished；0→0；自然退出 | 测试 Activity / 测试 Activity |
| read3 | `evidence/ui_tree/read3/device_readonly_ui_tree.result.json` | 2497 ms | 14 / 4 / 9 | finished；0→0；自然退出 | 测试 Activity / 测试 Activity |

- 读取间隔：主脚本在每次读取完成并写完宿主记录后显式 `Start-Sleep -Milliseconds 1000` 再开始下一次预检查；宿主完成→下次启动间隔为 **1048 ms / 1034 ms**。每次设备脚本执行约 2 秒；因宿主 ADB 前后护栏、MCP 调用与结果拉取开销，设备端 `startedAt` 起点间隔约 **12.3 s / 11.3 s**；期间无任何输入或界面操作。
- 3 次读取比较（`observation_stability.json`）：节点数量 14/14/14、目标节点 9/9/9、完整节点树、9 个目标节点全部字段（text/contentDescription/className/resource-id/bounds/clickable/longClickable/enabled/focusable/visibleToUser/depth/childCount/windowId）、根节点、窗口列表与目标窗口、初始状态检查记录、前台 Activity 全部一致。
- 前后屏幕：720×1280、density 320、rotation 0 一致；无障碍设置逐字节一致；`unexpectedChanges=[]`。

D4 判定：**PASS**。

### 6.5 D5 初始状态校验

- 共 59 项 token 检查，3 次读取均 **59/59 PASS**，`failures=[]`。
- 核对项：`lastEvent=NONE`、`CLICK_COUNT=0`、`LONG_COUNT=0`、`PRESS_COUNT=0`、`CANCEL_COUNT=0`、`STROKES=0`、`MULTIPTR=0`，以及手势区 `DOWN_COUNT=0`、`UP_COUNT=0`、`GESTURE_CANCEL_COUNT=0`、`LAST_DURATION_MS=0`、`LAST_SAMPLES=0`、`LAST_MAX_POINTERS=0`、`LAST_START=0,0`、`LAST_END=0,0`。
- 同时核对 TextView/Button 文本与 contentDescription；`tvPressStats`/`tvGestureStats` 与对应 pad 的 contentDescription 均匹配；`viewPressPad`/`viewGesturePad` 为 View，text 按设计为空。

D5 判定：**PASS**。

## 7. 任务 E — 只读观察通道可靠性结论

| 能力 | 结论 | 证据 |
|---|---|---|
| `windows getter` | **`DEVICE_READ_ONLY_VERIFIED`** | 返回 5 窗口；唯一目标窗口 id=21、title=`MiniGameBot Safety Test UI`、APPLICATION、active=true、720×1280；3 次一致 |
| `rootOrNull()` | **`DEVICE_READ_ONLY_VERIFIED`** | object 非 null；FrameLayout；packageName/windowId 匹配；bounds 720×1280；childCount=2；无异常 |
| 节点遍历 | **`DEVICE_READ_ONLY_VERIFIED`** | 14 节点、深度 4、无截断；9/9 目标唯一存在；3 次完整树一致 |
| TextView 文本读取 | **`DEVICE_READ_ONLY_VERIFIED`** | 7 个 TextView/Button 文本非空；2 个 View 按设计为空；D5 通过 |
| contentDescription 读取 | **`DEVICE_READ_ONLY_VERIFIED`** | 9 个目标节点均非空；D5 通过 |
| 节点 bounds 读取 | **`DEVICE_READ_ONLY_VERIFIED`** | 9 个目标节点均返回有效 bounds（width/height>0）；3 次一致 |
| ADB 前台护栏 | **`DEVICE_READ_ONLY_VERIFIED`** | 3 次读取前后 focus/resumed 均为测试 Activity，文本一致 |
| MCP `screen op=state` | **`DEVICE_READ_ONLY_VERIFIED`** | `screenOn=true`、720×1280、portrait、rotation=0、densityDpi=320；未调用 capture |

**不得泛化声明**：以上仅证明专用测试 Activity 的只读 UI 树观察可用；不证明其他应用/系统窗口可遍历，不证明 Actions 输入动作已经验证。

## 8. 停止条件检查

| 停止条件 | 本轮情况 |
|---|---|
| Accessibility Service 不可用 | 未发生；双侧 enabled/bound/service 正常 |
| `rootOrNull()` 同步异常/返回 null | 未发生；3 次均 object 非 null |
| 节点遍历异常 | 未发生；3 次无异常无截断 |
| 测试 Activity 不在前台 | 未发生；安装启动后及 3 次读取前后均为测试 Activity |
| 出现权限弹窗 | 未发生 |
| 出现其他应用覆盖 | 未发生其他应用覆盖；4 个既有系统窗口非 active、未作为目标 |
| 屏幕尺寸/方向变化 | 未发生；720×1280、density 320、rotation 0 前后一致 |
| 引擎运行异常/无法自然退出 | 未发生；3 次 finished、0→0、naturalExit=true、hang=false |
| 设备非预期状态变化 | 未发生；无障碍设置/屏幕/前台状态前后一致 |

## 9. 未验证范围与限制

- Actions 真实输入（点击、长按、按压、滑动、路径手势、多指手势、globalAction）均 **NOT TESTED**；本阶段不构成输入授权。
- UI 树只读验证仅针对 `org.minigamebot.testui/.SafetyTestActivity`；未验证其他应用或 `TYPE_SYSTEM` 窗口节点，`layout_inspector` 未测试。
- `windows` 仅读取元数据，未调用 `window.root`；`rootOrNull()` 只读取当前活跃窗口根节点。
- APK 静态审计为静态检查；关闭 release lint 以避免本机 TLS 下载依赖失败，不影响已完成的静态安全审计范围。
- APK 为本地忽略构建产物，不提交 Git；如需核对 SHA-256，见 `apk_static_audit.md` 和 `SHA256SUMS.txt` 中的记录。
- 设备时钟相对主机有偏移，跨设备时间戳不作严格时序比较；宿主护栏间隔以 `ui_tree_host_summary.json` 为准。

## 10. 交付与 Git 说明

- 所有本阶段新增文件位于 `tests/actions/device_readiness_audit/phase_2b_3_5/` 与本报告路径；不包含 APK、`app/build/`、`.gradle/`、keystore、Token/凭据或用户个人文件。
- 提交前执行静态检查、APK manifest 审计、只读 UI 树检查、`git diff --check`、最终 diff 范围核对；提交后核对 `git rev-parse HEAD`、`HEAD^`、`git status --short`、`origin/main`，确保工作区干净。
- 本轮不生成 ZIP，按用户要求直接提交并推送 GitHub。完成后立即停止，等待架构师独立审核；**在新的设备测试门禁明确批准前，不执行任何真实输入动作。**