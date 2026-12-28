# Phase 2B.2.3 — Accessibility Screenshot 后端可行性验证报告

- 日期：2026-12-28
- 环境：MuMu 模拟器 / Android 12（SDK 32）/ 720×1280 竖屏 / 显示刷新率 15.000001 FPS / Bot.js 1.0.4 / Node.js v16.14.0
- 目标：按架构师任务书验证纯 Node 官方 API `accessibility.takeScreenshot(displayId = 0): Promise<Image>` 是否可作为未来 Screen Provider 的替代截图后端。
- **最终结论：`BLOCKED`。** API 在运行时存在（`accessibility` 模块可加载，`takeScreenshot` 为函数），但当前 Bot.js Node 运行时报告 `accessibility.enabled=false`、`accessibility.service=null`；按任务边界未调用 `takeScreenshot`，未修改无障碍服务/系统设置/进程。T1/T2/T3/T5 均因只读预检不可用而报告 `BLOCKED`；T4 对 D1 的资源效应为 `BLOCKED`（仅完成阻断控制运行观察）；T6 三次独立运行的引擎自然退出与无新增 VirtualDisplay 控制项为 `PASS`，但 D1 真实截图、图片有效性、PNG 保存复读、60 秒吞吐与资源效应均 **NOT TESTED**。

> 本报告不将 `BLOCKED` 或控制运行结果当作 D1 可用性证据，也不据此批准或否决 D1；Phase 2B.2 资源管理继续 `BLOCKED`，不进入 Phase 2C，不修改正式 Screen Provider。

## 1. 任务边界遵守情况

本轮严格限定在独立实验目录 `tests/screen_provider/accessibility_screenshot_audit/` 内，未修改：

- `platform/screen-provider.js`、`main.node.js`、`core/`、`platform/device.js`、`platform/capabilities.js` 等 Phase 1/Phase 2 正式与冻结模块；
- Bot.js 1.0.4 APK / 原生代码 / 系统无障碍设置；
- MCP 配置与认证文件。

本轮未执行：

- Rhino / 旧 Auto.js API、npm 第三方依赖；
- MediaProjection、`requestScreenCapture()` 或任何主动创建 VirtualDisplay 的调用；
- `engines.stopAll()`、杀进程、重启应用、自动关闭或修改无障碍服务；
- 提高模拟器刷新率（三次运行前后均为 15.000001 FPS）；
- 提交 PNG、Token 或个人文件，打包 ZIP，或进入 Phase 2C。

测试脚本仅通过 Bot.js MCP `engines.run_file` 执行，每次均自然结束；未使用宿主强制停止作为 PASS 条件。

## 2. 运行前只读状态与阻塞原因

### 2.1 Bot.js Node 运行时状态（三次运行一致）

T1/T2/T3/T5 的 `apiStateBefore` 记录：

| 字段 | 观测值 |
|---|---|
| `moduleLoaded` | `true` |
| `takeScreenshotType` | `function` |
| `requiresServiceCallable` | `true` |
| `enabled` | `false` |
| `servicePresent` | `false` |
| `serviceClassName` | `null` |
| `error` | `null` |

`accessibility.js` 的公开实现显示：`takeScreenshot` 先执行 Android 版本检查，再调用 `accessibilityInternal.requiresService()`；当 `this.service == null` 时抛出 `accessibility service is not enabled`，不会进入实际截图路径。因此测试脚本在只读预检发现 `enabled=false` / `servicePresent=false` 后，按 T5 安全规则报告 `BLOCKED`，不调用 `takeScreenshot`。

### 2.2 OS 层只读观察（与本轮前期一致，未修改）

- `settings get secure enabled_accessibility_services` 返回 `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher`；
- `dumpsys accessibility` 显示系统侧启用服务为 `org.autojs.autojs6/...AccessibilityServiceUsher`，`Registered clients` 包含 `org.botjs.app` 与 `org.autojs.autojs6`；
- 这与 Bot.js Node 运行时 `accessibility.service=null` 并不等价：**系统侧服务已绑定，但 Bot.js 当前脚本运行时未能取得可用的无障碍服务实例**。该状态与 Phase 2B.2.1 崩溃后的观察一致；具体根因（代理失效/未重新绑定等）本轮未修改或重启任何服务，记为 `UNKNOWN`。

## 3. 测试执行记录（T6：3 次独立完整运行）

三次运行均使用同一脚本与同一设备状态，按 T1 → T2 → T3 → 自然退出后 0/5/30 秒快照 → T5 顺序执行。每次运行前仅清理本审计脚本在设备端的旧输出文件，不触碰其他数据。

| 运行 | 开始时间（本地） | executionId 序列（T1/T2/T3/T5） | 截图数量 | 错误数 | MCP 状态 / 引擎自然退出 | 人工停止 | VirtualDisplay 前 / 后 0s / 5s / 30s |
|---|---|---|---|---|---|---|---|
| run1 | 2026-12-28 13:15:02 | 9 / 10 / 11 / 12 | 0 / 0 / 0 / 0 | 0 | 全部 `finished`；`naturalExit=true` | 否 | 11 / 11 / 11 / 11 |
| run2 | 2026-12-28 13:15:43 | 13 / 14 / 15 / 16 | 0 / 0 / 0 / 0 | 0 | 全部 `finished`；`naturalExit=true` | 否 | 11 / 11 / 11 / 11 |
| run3 | 2026-12-28 13:16:23 | 17 / 18 / 19 / 20 | 0 / 0 / 0 / 0 | 0 | 全部 `finished`；`naturalExit=true` | 否 | 11 / 11 / 11 / 11 |

- 每次运行的 4 个脚本 MCP 返回均为 `status=finished`，执行引擎列表在脚本结束后为空；
- 运行期间及结束后均未出现卡住，未触发宿主定向清理，未使用 `engines.stopAll` 或杀进程；
- 3 次运行的基线 VirtualDisplay 均为 11 个，Display ID 均为 `40..50`；运行后 0/5/30 秒仍为 11 个且 ID 集合不变，无新增条目，历史 11 个未清理。

## 4. 逐项测试结果

| 测试 | 验证内容 | 分类 | 观测与说明 |
|---|---|---|---|
| **T1** | API 模块/方法存在；只读检查服务；单次 `await accessibility.takeScreenshot(0)`；Image 非空/宽高/尺寸/耗时/释放 | **BLOCKED** | `moduleLoaded=true`、`takeScreenshotType=function`、`requiresServiceCallable=true`（**API 存在：PASS**）；`enabled=false`、`servicePresent=false`，未调用 `takeScreenshot`；实际可用性、耗时、宽高、Image 释放均 **NOT TESTED**。run1–run3 脚本耗时 617/633/453 ms |
| **T2** | 连续 10 张截图；每张校验宽高；保存 PNG 到设备临时目录；`image.readImageSync()` 复读；释放原图与复读图；删除临时 PNG | **BLOCKED** | 只读预检判定服务不可用，0 张截图调用；PNG 保存、复读、图片有效性、Image 释放均 **NOT TESTED**；设备端未产生 PNG。run1–run3 脚本耗时 637/469/484 ms |
| **T3** | 连续运行 60 秒串行截图；严格等待上一 Promise；统计总帧数、平均 FPS、平均/P50/P95/最大耗时、超时/异常、RSS 起峰止、引擎自然退出 | **BLOCKED** | 只读预检判定服务不可用，60 秒循环未启动；0 帧；吞吐、耗时统计、RSS、超时/异常、连续稳定性均 **NOT TESTED**；不将 15 FPS 显示刷新率当作 API 性能证据。run1–run3 脚本耗时 613/458/484 ms |
| **T4** | 测试前后 `dumpsys display` 比较全部 `org.autojs.screen_capture` 条目与 Display ID；运行 T1/T2/T3 后自然退出并观察 0/5/30 秒 | **BLOCKED**（仅控制观察） | 三次运行基线均为 11 个条目、ID `40..50`；after T1/T2/T3/T5 及退出后 0/5/30 秒均为 11 个且 ID 不变；无新增、未清理历史条目。**因 T1/T2/T3 均未调用 `takeScreenshot`，该结果只证明“阻断控制脚本”不新增 VirtualDisplay，不能证明 D1 不创建 VirtualDisplay；D1 资源效应为 NOT TESTED** |
| **T5** | 只读检查服务状态；服务不可用时在不修改系统状态情况下识别并报告 BLOCKED；正常 Promise resolve；服务失效后 Promise 行为 | **BLOCKED** | 子项见下表：只读识别与 BLOCKED 报告 **PASS**；正常截图 Promise 解析 **BLOCKED / NOT TESTED**；服务失效后 Promise 是否 pending **UNKNOWN**（未主动关闭服务制造异常）。run1–run3 脚本耗时 467/496/461 ms |
| **T6** | 至少 3 次独立完整运行；记录 executionId、截图数量、错误、自然退出、VirtualDisplay 前后数量；不以宿主强制停止作为 PASS | **BLOCKED**（控制项 PASS） | 3 次独立运行全部完成（executionId 9–20）；每次 0 截图、0 错误、4 个脚本均 `finished`、引擎自然退出、无人工停止；VirtualDisplay 前后 11 个 ID 不变。**D1 截图重复稳定性因服务预检阻塞为 NOT TESTED**；控制项“独立重复 + 自然退出 + 无新增 VD”为 **PASS** |

### 4.1 T5 子项判定

| 子项 | 判定 | 证据 |
|---|---|---|
| 只读检查 accessibility 模块、方法、服务状态 | **PASS** | `moduleLoaded=true`、`takeScreenshotType=function`、`enabled=false`、`servicePresent=false`、`requiresServiceCallable=true`、`error=null` |
| 无障碍服务不可用时识别并报告 BLOCKED，且不修改系统状态 | **PASS** | `blockedReported=true`、`systemStateModified=false`、`readOnlyCheckWorks=true`、`unavailableBlockedReporting=PASS`；未调用截图、未切换/修改无障碍设置 |
| 正常服务下 `takeScreenshot` Promise 正常 resolve | **BLOCKED / NOT TESTED** | 当前运行时服务实例为 null，不能安全调用；`normalPromiseResolve=BLOCKED` |
| 连续调用稳定性 | **BLOCKED / NOT TESTED** | 同上前置阻断；由 T2/T3 覆盖，均未启动 |
| 服务失效后 Promise 是否 pending | **UNKNOWN** | 按任务禁止主动关闭服务制造异常，无法验证；`serviceFailurePromiseBehavior=UNKNOWN` |

## 5. 验收分类汇总表（PASS / FAIL / BLOCKED / NOT TESTED / UNKNOWN）

| 验收项 | 分类 | 说明 |
|---|---|---|
| `accessibility.takeScreenshot` API 存在 | **PASS** | Node 运行时 `takeScreenshotType=function`，模块可加载；APK 类型/实现要求 Android 11+，当前 Android 12 |
| API 实际可用（可成功调用并返回 Image） | **BLOCKED** | Bot.js Node 运行时 `enabled=false`、`service=null`；未调用，不能判定 |
| 返回 Image 非空、宽高有效、尺寸合理 | **BLOCKED / NOT TESTED** | 无截图调用 |
| PNG 保存与 `image.readImageSync()` 复读成功 | **BLOCKED / NOT TESTED** | 未产生 PNG；设备端复读流程未执行 |
| 连续截图性能 / 60 秒吞吐 / 15 FPS 适配 | **BLOCKED / NOT TESTED** | T3 60 秒循环未启动；无 FPS、延迟、P50/P95、RSS 数据 |
| 资源生命周期（是否新增 `org.autojs.screen_capture` VirtualDisplay） | **BLOCKED（D1 效应 NOT TESTED）** | 仅控制观察：11 个历史条目 ID `40..50` 在三次运行前后及 0/5/30 秒均无变化；因未调用 D1，不能作为 D1 无新增 VD 的证据 |
| 引擎自然退出（阻断控制运行） | **PASS** | 3 次 × 4 个脚本全部 `status=finished`，自然退出，无人工 stop、`stopAll` 或杀进程 |
| Promise 正常 resolve / 连续调用不挂起 | **BLOCKED / NOT TESTED** | 未进入实际截图 Promise 路径；不能将脚本自然退出当作截图 Promise 自然退出证明 |
| 无障碍服务异常时的只读识别与 BLOCKED 报告 | **PASS** | T5 只读检查成功识别不可用并报告 BLOCKED，未修改系统状态 |
| 服务失效后 Promise 是否 pending | **UNKNOWN** | 禁止主动关闭服务制造异常，未验证 |
| 是否存在实际 FAIL 证据 | **无** | 所有未执行项均明确标为 BLOCKED/NOT TESTED/UNKNOWN，未用 PASS 替代 |

## 6. 对 D1 核心问题的回答状态

1. **是否可纯 Node 调用**：API 存在性 **PASS**；实际调用 **BLOCKED**，不能确认可成功执行。
2. **是否完全不创建 `org.autojs.screen_capture` VirtualDisplay**：**NOT TESTED**（D1 调用未发生）；仅确认阻断控制运行未新增条目。
3. **是否稳定取得有效 Image**：**BLOCKED / NOT TESTED**。
4. **是否可保存 PNG 并用现有 Image API 复读**：**BLOCKED / NOT TESTED**。
5. **60 秒连续调用吞吐能否满足当前 15 FPS 环境**：**BLOCKED / NOT TESTED**；无性能结论，未以显示刷新率替代 API 吞吐证据。
6. **Promise 是否正常 resolve / 是否存在引擎挂起风险**：正常 resolve **BLOCKED / NOT TESTED**；服务失效后 pending 行为 **UNKNOWN**；仅确认无截图调用时脚本可自然退出。
7. **无障碍服务异常时会发生什么**：只读状态可识别并报告 BLOCKED（**PASS**），未修改服务；其他异常行为未测试。
8. **是否值得据此重新设计 Provider**：**当前不能据此决定**。D1 可用性、稳定性和资源效应均缺少实测证据；不修改 Provider、不进入 Phase 2C。

## 7. 解除阻塞所需条件与下一步建议

当前阻塞不是截图 API 返回错误，而是 Bot.js Node 运行时的 accessibility 服务实例为 null，而任务边界禁止本阶段修改或重启无障碍服务/进程。若架构师要求完成 D1 实测，需要先由用户或架构师确认并恢复环境，使 Bot.js Node 脚本中满足：

- `require('accessibility').enabled === true`
- `require('accessibility').service != null`

恢复环境（例如人工重新绑定无障碍服务或重启相关应用，具体由用户/架构师决定）后，重新运行本目录同一套 T1–T6 三次独立测试即可。恢复动作本身不属于本报告执行范围，未由 Agent 执行。

在环境恢复前，建议维持：

- Phase 2B.2 资源管理：**BLOCKED**；
- D1 替代后端：**环境 BLOCKED，尚无可行性结论**；
- 不进入 Phase 2C，不切换正式 Provider，不引入 Rhino/MediaProjection 绕过；
- 等待架构师决定是等待 Bot.js 官方修复，还是授权恢复无障碍环境后补做 D1 实测。

## 8. 证据文件索引

所有证据位于 `tests/screen_provider/accessibility_screenshot_audit/evidence/`：

- `run1/`、`run2/`、`run3/`：
  - `host_summary.json`：每次运行的 verdict、executionId、截图数量、错误数、自然退出与 VirtualDisplay 前后计数汇总；
  - `t1_basic.result.json`、`t2_image_validity.result.json`、`t3_15fps_stability.result.json`、`t5_service_state.result.json`：脚本结果与状态；
  - `mcp_t*.json`：MCP `engines.run_file` 返回（含 executionId、`status=finished`）；
  - `pre.*`、`after_t1.*`、`after_t2.*`、`after_t3_natural_exit.*`、`post_exit_0s.*`、`post_exit_5s.*`、`post_exit_30s.*`、`after_t5.*`：只读快照与完整 `dumpsys display` 文本（完整文本仅保留在证据文件中）。
- 测试代码与说明：`tests/screen_provider/accessibility_screenshot_audit/`。
- 设备端临时输出目录：`/storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/accessibility_screenshot_audit/out/`（无 PNG 入库）。

> 注：此次无实际截图，故无 PNG 证据；`.gitignore` 仍排除设备/本地临时 PNG 与临时文件。仓库提交中不包含 APK、Token、个人文件。