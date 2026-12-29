# Phase 2B.3.5 — 专用安全测试界面实现与只读 UI 树验证

## 阶段结论

**PASS**：本阶段已完成独立原生测试应用 `org.minigamebot.testui/.SafetyTestActivity` 的实现、APK 构建与静态安全审计（14/14 PASS）、设备安装与启动确认，以及通过 Bot.js Accessibility 的只读 UI 树观察验证（D1–D5 全部 PASS，`DEVICE_READ_ONLY_VERIFIED`）。**未执行任何真实输入动作，也未生成 ZIP。**

| 项目 | 状态 | 说明 |
|---|---|---|
| 专用测试 UI 实现 | **PASS** | Java 原生 View；9 个目标节点；所有状态同步到 TextView 文本与 contentDescription；纯内存、无网络/持久化/服务/悬浮窗/自动触摸 |
| APK 静态安全审计 | **PASS** | 14/14；无 permission、无 INTERNET、无危险权限、无 service/receiver/provider、仅 1 个 exported Activity、debuggable=false、allowBackup=false、无第三方运行时依赖；见 `apk_static_audit.md` / `apk_manifest_audit.json` |
| 安装与启动 | **PASS** | 安装前设备无同名包；`adb install` Success；安装后 APK SHA-256 与本地一致；`am start -W` Status ok；前台/ResumedActivity 为测试 Activity；无障碍设置与屏幕参数前后一致；见 `evidence/device/run1/install_launch_summary.json` |
| Accessibility UI 树只读读取 | **PASS** | 3 次只读读取均 PASS；`windows` 5 窗口、目标窗口唯一；`rootOrNull()` 非空；14 节点、9 目标节点完整；TextView/Button 文本、contentDescription、bounds 等均读取成功；D5 初始状态 59/59 PASS；3 次结果完全一致 |
| Actions 真实输入 | **NOT TESTED** | 本阶段未调用任何输入 API 或等价输入 |
| Actions 真实输入授权 | **NOT APPROVED** | 本阶段通过也不自动获得；需架构师另行裁定 |
| Phase 2B.2 资源管理 | **BLOCKED** | 既有门禁不变 |
| D1 Accessibility Screenshot | **暂停，等待官方回复** | 未调用截图/`screen op=capture` |
| Phase 2C | **NOT APPROVED** | 未进入 |
| `main.node.js` 接入 | 未批准 / 未接入 | 生产代码零改动 |
| 模拟器刷新率 | **保持 15 FPS** | 未修改设置 |

## 基线与变更范围

- 仓库：`D:\MiniGameBot`；分支 `main`；基线 `c72b5da6c03b4be481da3af01e39ae73b822d780`（父提交 `6e49bfa0900340b8fc543f1e05f79ef07fd6bfd8`）。
- 本阶段只新增 `tests/actions/device_readiness_audit/phase_2b_3_5/` 与阶段报告 `reports/phase-2b-3-5-test-ui-readonly-observation.md`；未修改生产代码、`platform/actions.js`、`main.node.js`、`platform/screen-provider.js`、Phase 1 冻结模块、既有测试结果和报告。
- APK、`app/build/`、`.gradle/`、`local.properties` 为本地构建产物/配置，不提交 Git。

## 关键只读结果摘要

1. **D1 窗口读取**：`accessibility.windows` 返回 5 个窗口；唯一目标窗口为 id=21、title=`MiniGameBot Safety Test UI`、type=TYPE_APPLICATION、active=true、layer=0、bounds=0,0,720,1280；另有 4 个既有 `TYPE_SYSTEM` 窗口（非 active，不是目标）。
2. **D2 根节点**：仅调用 `rootOrNull()`；返回 object 非 null；`android.widget.FrameLayout`；packageName=`org.minigamebot.testui`；windowId=21；bounds=0,0,720,1280；childCount=2；无异常。**未调用 `root()`，未访问 `window.root`。**
3. **D3 目标节点**：遍历 14 个节点（最大深度 4，无截断），找到全部 9 个唯一目标节点。全部 9 个节点 contentDescription 非空；7 个 TextView/Button 文本非空；2 个 `android.view.View` 按设计 text 为空、状态在 contentDescription；9 个节点 resource-id、bounds、clickable/longClickable/enabled 均读取成功。
4. **D4 稳定性**：3 次独立只读读取，每次宿主显式休眠 1000 ms（宿主完成→下次预检查约 1048/1034 ms；设备脚本自身约 1.9–2.5 s；设备端 `startedAt` 起点间隔约 12.3/11.3 s，含宿主 ADB 护栏与 MCP 调用开销）。节点数量 14/14/14、目标节点 9/9/9、完整节点树、目标节点所有字段、根节点、窗口、初始状态 59/59、前台 Activity 全部一致；`unexpectedChanges=[]`。
5. **D5 初始状态**：`lastEvent=NONE`、`CLICK_COUNT=0`、`LONG_COUNT=0`、`PRESS_COUNT=0`、`CANCEL_COUNT=0`、`STROKES=0`、`MULTIPTR=0`；TextView 文本与 contentDescription 同步校验 59/59 PASS。
6. **观察通道分项结论**：
   - `windows getter`：`DEVICE_READ_ONLY_VERIFIED`
   - `rootOrNull()`：`DEVICE_READ_ONLY_VERIFIED`
   - 节点遍历：`DEVICE_READ_ONLY_VERIFIED`
   - TextView 文本读取：`DEVICE_READ_ONLY_VERIFIED`
   - contentDescription 读取：`DEVICE_READ_ONLY_VERIFIED`
   - 节点 bounds 读取：`DEVICE_READ_ONLY_VERIFIED`
   - ADB 前台护栏：`DEVICE_READ_ONLY_VERIFIED`
   - MCP `screen op=state`：`DEVICE_READ_ONLY_VERIFIED`（`screenOn=true`、720×1280、portrait、rotation=0、densityDpi=320）

## 交付文件索引

| 路径（相对本目录） | 内容 |
|---|---|
| `README.md` | 本文件 |
| `BUILD.md` | 构建环境、命令与 APK SHA-256 |
| `app/src/main/java/org/minigamebot/testui/SafetyTestActivity.java` | 原生 Java 测试 Activity 实现（9 个目标 View、事件统计、状态同步） |
| `app/src/main/AndroidManifest.xml` | 仅 1 个 exported portrait Activity；无任何 permission/组件 |
| `app/src/main/res/layout/activity_safety_test.xml` | 9 个目标节点布局与初始文本/contentDescription |
| `apk_static_audit.md` | APK 静态安全审计报告（14/14 PASS） |
| `apk_manifest_audit.json` | APK 静态审计结构化结果 |
| `ui_tree_readonly_report.md` | 只读 UI 树验证详细报告（D1–D5、分项结论、停止条件） |
| `ui_tree_readonly_result.json` | 只读 UI 树综合结果（聚合 3 次原始结果、宿主护栏、安全标志） |
| `observation_stability.json` | 3 次读取逐字段稳定性比较 |
| `SHA256SUMS.txt` | 本阶段交付文件与关键证据 SHA-256 清单 |
| `evidence/build_apk.ps1` | APK 构建脚本 |
| `evidence/apk_static_audit.js` | 生成 `apk_manifest_audit.json` 的确定性脚本 |
| `evidence/source_static_scan.txt` | 源码 19 个敏感模式静态扫描（全部 NO_MATCH） |
| `evidence/gradle_build_final.log` | 最终 `assembleRelease` 成功日志 |
| `evidence/apk_audit/` | aapt2/apksigner/zip entries/依赖/APK SHA-256 原始审计输入 |
| `evidence/run_install_launch.ps1` | 安装前检查 + 唯一 APK 安装 + 唯一 Activity 启动 + 只读验证脚本 |
| `evidence/device/run1/` | 安装/启动原始证据与 `install_launch_summary.json` |
| `evidence/device_readonly_ui_tree.node.js` | 设备端只读 UI 树遍历脚本（仅 `windows`/`rootOrNull()`/只读节点属性） |
| `evidence/run_ui_tree_readonly.ps1` | 主机侧 ADB 只读护栏 + MCP 编排 + 3 次读取脚本（无重试） |
| `evidence/build_ui_tree_artifacts.js` | 从原始结果生成阶段 JSON 交付物 |
| `evidence/ui_tree/` | 3 次读取原始结果、MCP 运行/引擎状态、宿主摘要、屏幕状态 |
| `../../../../reports/phase-2b-3-5-test-ui-readonly-observation.md` | 阶段正式报告（仓库根 `reports/`） |

## 安全边界

本阶段实际只执行：

- 构建与静态审计测试 APK；
- ADB 只读查询与安装唯一批准 APK、启动唯一批准 Activity；
- ADB push/pull 本阶段脚本和结果 JSON；
- MCP `engines op=list`、`screen op=state`、`engines op=run_file` 执行 3 次本阶段只读 Node 脚本（均自然退出，engines 0→0）；
- `accessibility.windows` 只读属性、`rootOrNull()`、只读节点属性遍历。

本阶段未执行：

- 任何真实输入动作（click/longClick/press/swipe/performGesture/performGestures/performGlobalAction/back/home）；
- ADB/Shell/MCP 输入、节点动作方法、`select()`/`setText()`/`root()`/`window.root`；
- `currentPackage()`/`currentActivity()`/`takeScreenshot()`/`enableService()`/`clearCache()`/`getServiceAsync()`；
- `screen op=capture`、任何截图/MediaProjection；
- 修改无障碍/系统设置/APK/生产代码、启动其他应用、终止/重启 Bot.js、卸载/覆盖其他应用；
- `main.node.js` 接入、Phase 2C、ZIP 打包。

## 复现说明

- 构建与静态审计：参见 `BUILD.md`、`apk_static_audit.md`、`evidence/apk_static_audit.js`。
- 安装与启动：`evidence/run_install_launch.ps1` 会先检查设备无同名包，再安装唯一 APK 并启动指定 Activity；本轮只执行了 `run1` 一次，不得在已有同名包时覆盖安装。
- 只读 UI 树验证：`evidence/run_ui_tree_readonly.ps1 -RunCount 3 -IntervalMs 1000` 只使用只读 ADB 查询与只读 MCP；本轮已执行并返回 `reads=3/3 status=PASS`，无重试、未调用 `engines.stop`。
- 阶段 JSON 可重生成：`node evidence/build_ui_tree_artifacts.js` 仅读取 `evidence/ui_tree/` 原始结果，不访问设备。

## 证据标记

- `DEVICE_READ_ONLY_VERIFIED`：本阶段在 MuMu / Bot.js 1.0.4 / Node v16.14.0 环境只读实测验证。
- `STATIC_VERIFIED`：APK/源码/Manifest 静态审计。
- `NOT TESTED` / `NOT APPROVED` / `BLOCKED`：按任务书与既有门禁标注，不因本阶段部分通过而升级。

## 备注

- `evidence/ui_tree/read1..3/` 的原始结果包含设备端运行时间、PID 等运行态字段；稳定性比较已排除这些运行态标识，只比较窗口、根节点、节点树、目标字段、初始状态与前台 Activity。
- 设备时钟相对主机存在偏移，跨设备时间戳仅作原始记录；宿主间隔以宿主 `host_read.json` 为准。
- 4 个 `TYPE_SYSTEM` 窗口是基线已有系统窗口（状态栏/系统提示等），本阶段未遍历其节点，也未将其加入 whitelist。
- 本阶段不生成 ZIP；用户已要求本轮仅上传 GitHub。