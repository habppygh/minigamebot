# MiniGameBot

`MiniGameBot` 是基于 Bot.js 1.0.4（Node.js v16.14.0，CommonJS，第二代 API）的游戏自动化框架。

当前进度：

- **Phase 1 — Core Skeleton**：已通过并冻结（`main.node.js` / `core/` / `platform/` 保持 Phase 1 实现，不包含正式截图、点击、滑动、找图、找色）。
- **Phase 2A — Node.js MediaProjection 自动授权可行性**：已在 MuMu / Android 12 / 720×1280 竖屏实测通过（10/10），见 [`reports/phase-2a-node-media-projection.md`](reports/phase-2a-node-media-projection.md)。
- **Phase 2A.1 — 边界与稳定性补测**：已完成独立实验（测试 A 无 root、B 拒绝授权、D 60 帧连续、E 停止后重新申请均 PASS；测试 C 超时后引擎自行退出 FAIL，详见报告 §12）。
- **尚未集成**：正式 `Screen Provider`、`Actions`、`Vision`、`Game Layer`；实验代码仍位于 `experiments/node-media-projection/`，不接入正式入口。**未引入 Rhino**。

## 已完成的里程碑

| 阶段 | 内容 | 状态 | 证据 |
|---|---|---|---|
| Phase 1 | Core Skeleton：配置加载、统一日志、通用小工具、设备信息读取、运行时能力探测（按 `MODULE_AVAILABLE → FUNCTION_AVAILABLE → PERMISSION_GRANTED → RUNTIME_TESTED` 分级） | 已通过、已冻结 | `reports/phase-1-core-skeleton.md` |
| Phase 2A | 纯 Node.js 实现 `requestScreenCapture → 无障碍识别系统授权弹窗 → 7 重约束自动点击“立即开始” → 取得 ScreenCapturer → 同一授权会话读取 5 帧、保存 PNG、image.readImageSync 复读` | 已通过（MuMu 实测，10/10） | `reports/phase-2a-node-media-projection.md` |
| Phase 2A.1 | 测试 A 无 root 授权+5 帧（PASS）；B 拒绝授权（PASS）；C 超时与资源清理（**FAIL / 部分通过**：脚本侧轮询和定时器可清理，但未决请求会使 Node 引擎保持 `running`，需人工关闭系统弹窗后才退出）；D 60 帧连续（PASS，60/60）；E 停止后重新授权（PASS） | 已完成，待架构师审核 | 报告 §12、`experiments/node-media-projection/results/` |

Phase 2A / 2A.1 的结论仅代表 **MuMu 模拟器 / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / 中文系统弹窗** 这一实测环境；不代表所有设备或所有 Android 版本。

## 环境

- MuMu 模拟器（`127.0.0.1:16384`）
- Bot.js 1.0.4 · Node.js v16.14.0 · V8 9.4
- Android 12 / SDK 32 · 720×1280 竖屏 · density 2 / 320 dpi
- 设备工作目录：`/storage/emulated/0/botjs/mcp/MiniGameBot`（Bot.js AI 工作区 `*.node.js` 入口规则）

## 目录结构

```
MiniGameBot/
├── main.node.js                 # Phase 1 统一入口（冻结；不含正式截图/操作）
├── core/
│   ├── logger.js                # 分级日志 + 单文件轮转（1 份备份）
│   ├── config.js                # JSON 配置加载（明确错误码）
│   └── utils.js                 # sleep / isObject / isFunction / clamp / safeJoin
├── platform/
│   ├── device.js                # 设备信息（每次新鲜读取）+ 方向纯函数
│   └── capabilities.js          # 运行时能力探测（只读；Phase 1 冻结）
├── config/
│   └── default.json
├── logs/                        # 运行日志（*.log 不入库）+ last-startup.json 启动快照
├── tests/
│   ├── lib/harness.js
│   ├── t_utils.node.js / t_config.node.js / t_logger.node.js
│   ├── t_device.node.js / t_capabilities.node.js / t_main.node.js
│   ├── manual_landscape_probe.node.js
│   └── out/                     # Phase 1 实跑测试结果 JSON（证据）
├── experiments/
│   └── node-media-projection/   # Phase 2A / 2A.1 独立实验区（不接入正式入口）
│       ├── inspect.node.js / accessibility-monitor.node.js / dialog-probe.node.js
│       ├── request-capture.node.js / capture-result.node.js
│       ├── no-root-capture.node.js / deny-capture.node.js
│       ├── timeout-cleanup.node.js / stability-60-frames.node.js
│       ├── reauthorize-after-stop.node.js
│       ├── README.md
│       └── results/             # 实验 JSON/日志证据；真实截图 *.png 本地保留且 .gitignore 排除
└── reports/
    ├── phase-1-core-skeleton.md
    └── phase-2a-node-media-projection.md   # Phase 2A + §12 Phase 2A.1 补测结果
```

## 运行与复现

### Phase 1 基线（已冻结）

1. 推送代码到设备（项目根 `D:\MiniGameBot` 对应设备 `/storage/emulated/0/botjs/mcp/MiniGameBot`）：

```powershell
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
$dev = '127.0.0.1:16384'
$dst = '/storage/emulated/0/botjs/mcp/MiniGameBot'
& $adb -s $dev push D:\MiniGameBot\main.node.js "$dst/main.node.js"
& $adb -s $dev push D:\MiniGameBot\core\. "$dst/core/"
& $adb -s $dev push D:\MiniGameBot\platform\. "$dst/platform/"
& $adb -s $dev push D:\MiniGameBot\config\. "$dst/config/"
& $adb -s $dev push D:\MiniGameBot\tests\. "$dst/tests/"
```

2. 通过 Bot.js MCP 运行主入口（`engines.run_file`，`engine=node`）：

```
path = /storage/emulated/0/botjs/mcp/MiniGameBot/main.node.js
timeoutMs = 30000
```

预期：返回 `status=finished`，设备日志 `logs/minigamebot.log` 与启动快照 `logs/last-startup.json` 落盘。

3. 运行 Phase 1 测试：对 `tests/t_utils.node.js`、`t_config.node.js`、`t_logger.node.js`、`t_device.node.js`、`t_capabilities.node.js`、`t_main.node.js` 逐个执行 `engines.run_file`，结果写入 `tests/out/<name>.result.json`。本仓库 `tests/out/` 内为 Phase 1 设备实跑结果（6 个套件共 168 项断言全部 PASS；含审核修正新增的 `probeRoot` 与 `image.readImageSync` 场景测试）。

### Phase 2A / 2A.1 独立实验

实验脚本不接入正式入口，均通过 Bot.js MCP `engines.run_file` 在设备上单独运行；运行前设备需已启用无障碍服务并保持 Bot.js 在前台（Android 10+ 授权要求）。详细步骤、安全约束和结果见 [`experiments/node-media-projection/README.md`](experiments/node-media-projection/README.md) 与报告 §12。

注意：`timeout-cleanup.node.js` 会故意保留一个未决授权请求并在超时后不点击；当前 Bot.js 1.0.4 下引擎不会自行结束，必须人工关闭残留系统授权弹窗（例如 adb `input keyevent 4`）后请求才 reject、引擎退出；不要用 `engines.stopAll()` 清理。

## Phase 1 基线实跑摘要（历史，已冻结）

- `main.node.js`：审核修正后回归 `status=finished`（3629 ms；快照 `durationMs=2734`），`capabilities.ok=true`
- 设备：720×1280 portrait，density 2 / 320 dpi，model SM-A5260，Android 12 / SDK 32
- Phase 1 能力探测结果：`node_runtime / filesystem / shell_exec / root / accessibility_service = RUNTIME_TESTED`；`accessibility_actions = PERMISSION_GRANTED`（未执行动作）；`image_processing = FUNCTION_AVAILABLE`（5 个关键导出齐全，未读图）；`screenshot_root_screencap = PERMISSION_GRANTED`（前提分项全 true，未截图）
- 说明：Phase 1 的 `platform/capabilities.js` 已冻结，仍只做静态分级、不调用 MediaProjection；MediaProjection 的运行时实测证据来自 Phase 2A / 2A.1 独立实验，而不是 Phase 1 能力探测模块
- 横竖屏：`classifyOrientation(720,1280)→portrait`、`classifyOrientation(1280,720)→landscape` 纯函数 PASS；实时横屏实测仍 **NOT TESTED**（MuMu 该实例 adb 旋屏不生效）

Phase 1 完整结果、日志样例、失败记录与排障过程见 `reports/phase-1-core-skeleton.md`。

## 已验证能力清单（长期规则）

| 能力 | 状态 | 适用环境 / 说明 |
| --- | --- | --- |
| Node.js 启动（`.node.js` 入口） | 已验证 | MuMu / Bot.js 1.0.4 |
| CommonJS `require` 内置模块 | 已验证 | MuMu |
| 文件系统读写删（项目目录） | 已验证 | MuMu |
| 设备分辨率/密度/型号读取（每次新鲜读取） | 已验证 | MuMu 720×1280 竖屏 |
| `shell.exec('id')` 非 root | 已验证 | MuMu |
| `shell.checkAccess('root')` / root `id`（仅 `probeRoot=true` 时探测） | 已验证 | 已授权 root 的 MuMu |
| `probeRoot=false` 完全跳过 root 探测（`NOT_TESTED`，不伪装无 root） | 已验证（替身单测） | 所有环境（配置控制） |
| 无障碍服务状态读取（enabled/windows getter） | 已验证 | 无障碍已启用的 MuMu |
| 无障碍动作导出齐全 | 已验证 | MuMu |
| `image` 模块 5 个关键导出完整存在性检查 | 已验证（导出 + 替身单测） | MuMu / 通用 |
| 截图前提严格校验 `image.readImageSync` | 已验证（替身单测 + 真机导出齐全） | 通用 |
| Node.js MediaProjection 发起授权 + 无障碍识别弹窗 + 严格约束自动点击“立即开始” | 已验证（Phase 2A） | MuMu / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / 中文弹窗 |
| MediaProjection 同一授权会话连续读帧、PNG 保存、`image.readImageSync` 复读 | 已验证（Phase 2A 5 帧；2A.1 测试 D 60 帧） | 仅当前 MuMu 环境 |
| 无 root 环境下 MediaProjection 授权 + 连续 5 帧（不调用 shell/root） | 已验证（Phase 2A.1 测试 A，PASS） | 仅当前 MuMu 环境 |
| 用户拒绝授权（点击“取消”）→ `ScreenCaptureRequestError` + 正常收尾 | 已验证（Phase 2A.1 测试 B，PASS） | 仅当前 MuMu 环境 |
| 授权请求长期未决时引擎自行退出 | **未解决（Phase 2A.1 测试 C，FAIL / 部分通过）** | 脚本轮询/定时器可清理，但 Promise pending 会使引擎保持 `running`，需人工关闭系统弹窗后退出 |
| `ScreenCapturer.stop()` 后再次申请授权 + 新会话读图 | 已验证（Phase 2A.1 测试 E，PASS；第二次会再次弹窗） | 仅当前 MuMu 环境 |
| 正式 Screen Provider（接入 `main.node.js` / 统一截图接口） | 尚未集成 | 待 Phase 2B |
| 正式 `screen.initialize()/capture()/release()` 接口与 Image 生命周期封装 | 未开始 | 待 Phase 2B 设计 |
| Actions（点击/长按/滑动/按键） | 未开始 | Phase 2C |
| Vision / OCR / 找图找色 / Game Layer | 未开始 | 后续阶段 |
| 实时横屏读取（1280×720）与横屏授权/截图 | 未测试（NOT TESTED） | 待专项验证 |
| VMOS 兼容 | 未测试（NOT TESTED） | VMOS |
| 云手机兼容 | 未测试（NOT TESTED） | 云手机 |
| 后台 / 锁屏 / 其他 App 前台时授权 | 未测试（NOT TESTED） | 当前要求 Bot.js 在前台 |
| >60 帧长时间稳定性与 Android 原生内存/句柄泄漏 | 未测试（NOT TESTED；60 帧仅初步指标） | 待 Phase 2B 长稳测试 |

## 约束

- 只用 Node.js 第二代 API（`device` / `shell` / `accessibility` / `image` / `media_projection` + Node 内置模块），CommonJS，无第三方 npm，无 Rhino / AutoJS 旧全局
- 不修改 Bot.js 系统/MCP 设置，不把 MuMu 的 root 权限当作所有设备的默认条件
- Phase 1 正式代码（`main.node.js` / `core/` / `platform/`）保持冻结：不包含正式截图、点击、找图、找色、MediaProjection 调用；相关能力仅在 `experiments/node-media-projection/` 独立脚本中验证
- 实验脚本的安全规则：自动点击只允许在多重约束确认属于 MediaProjection 授权弹窗后执行；不使用固定坐标；不盲点“允许/确定/立即开始”；不使用 `engines.stopAll()` 清理实验
- 不操作游戏、不操作支付账户、不修改 MCP 配置
- 仓库不包含访问令牌、设备截图、个人文件；真实截图 `results/*.png` 及 `logs/*.log` 已 `.gitignore` 排除

## 说明

- 版本：Phase 1 Core Skeleton 0.1.0（已冻结）+ Phase 2A / 2A.1 独立实验（已验证，尚未集成到正式入口）
- 下一步等待架构师审核 Phase 2A.1 结果后再决定是否进入 Phase 2B（正式 Screen Provider）；当前不引入 Rhino。