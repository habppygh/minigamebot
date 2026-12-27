# MiniGameBot

`MiniGameBot` 是基于 Bot.js 1.0.4（Node.js v16.14.0，CommonJS，第二代 API）的游戏自动化框架，当前进度为 **Phase 1 — Core Skeleton**。

- 主入口：`main.node.js`
- 当前功能：配置加载、统一日志、通用小工具、设备信息读取（分辨率/方向/密度/型号）、运行时能力探测（root / 无障碍 / shell / image / 文件系统，按 `MODULE_AVAILABLE → FUNCTION_AVAILABLE → PERMISSION_GRANTED → RUNTIME_TESTED` 分级）
- 本阶段**不包含**：真正的截图、点击、滑动、找图、找色；不调用 MediaProjection；不触发系统授权弹窗
- 测试报告：`reports/phase-1-core-skeleton.md`

## 环境

- MuMu 模拟器（`127.0.0.1:16384`）
- Bot.js 1.0.4 · Node.js v16.14.0 · V8 9.4
- Android 12 / SDK 32 · 720×1280 竖屏 · density 2 / 320 dpi
- 设备工作目录：`/storage/emulated/0/botjs/mcp/MiniGameBot`（Bot.js AI 工作区 `*.node.js` 入口规则）

## 目录结构

```
MiniGameBot/
├── main.node.js                 # 统一入口
├── core/
│   ├── logger.js                # 分级日志 + 单文件轮转（1 份备份）
│   ├── config.js                # JSON 配置加载（明确错误码）
│   └── utils.js                 # sleep / isObject / isFunction / clamp / safeJoin
├── platform/
│   ├── device.js                # 设备信息（每次新鲜读取）+ 方向纯函数
│   └── capabilities.js          # 运行时能力探测（只读）
├── config/
│   └── default.json
├── logs/                        # 运行日志（*.log 不入库）+ last-startup.json 启动快照
├── tests/
│   ├── lib/harness.js
│   ├── t_utils.node.js / t_config.node.js / t_logger.node.js
│   ├── t_device.node.js / t_capabilities.node.js / t_main.node.js
│   ├── manual_landscape_probe.node.js
│   └── out/                     # 实跑测试结果 JSON（证据）
└── reports/
    └── phase-1-core-skeleton.md
```

## 运行与复现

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

3. 运行测试：对 `tests/t_utils.node.js`、`t_config.node.js`、`t_logger.node.js`、`t_device.node.js`、`t_capabilities.node.js`、`t_main.node.js` 逐个执行 `engines.run_file`，结果写入 `tests/out/<name>.result.json`。本仓库 `tests/out/` 内为本轮设备实跑结果（6 个套件共 168 项断言全部 PASS；含审核修正新增的 `probeRoot` 与 `image.readImageSync` 场景测试）。

## 本轮实跑结果摘要

- `main.node.js`：审核修正后回归 `status=finished`（3629 ms；快照 `durationMs=2734`），`capabilities.ok=true`
- 设备：720×1280 portrait，density 2 / 320 dpi，model SM-A5260，Android 12 / SDK 32
- 能力：`node_runtime / filesystem / shell_exec / root / accessibility_service = RUNTIME_TESTED`；`accessibility_actions = PERMISSION_GRANTED`（未执行动作）；`image_processing = FUNCTION_AVAILABLE`（5 个关键导出齐全，未读图）；`screenshot_root_screencap = PERMISSION_GRANTED`（前提分项 `shellExecRuntime / imageModule / imageReadImageSync / rootProbeEnabled / rootPermission` 全 true，未截图）；`media_projection = NOT_TESTED`
- 能力判断规则（审核修正）：`probeRoot=false` 时完全不调用 root 探测入口，`root = NOT_TESTED` 且四标志位 `null`；截图 `ready` 必须显式满足 `typeof image.readImageSync === 'function'`；`image_processing` 仅在 5 个关键导出全部存在时为 `FUNCTION_AVAILABLE`，始终 `runtimeTested=false`
- 横竖屏：`classifyOrientation(720,1280)→portrait`、`classifyOrientation(1280,720)→landscape` 纯函数 PASS；实时横屏实测 NOT TESTED（MuMu 该实例 adb 旋屏不生效）

完整结果、日志样例、失败记录与排障过程见 `reports/phase-1-core-skeleton.md`。

## 已验证能力清单（长期规则）

| 能力 | 状态 | 适用环境 |
| --- | --- | --- |
| Node.js 启动（`.node.js` 入口） | 已验证 | MuMu / Bot.js 1.0.4 |
| CommonJS `require` 内置模块 | 已验证 | MuMu |
| 文件系统读写删（项目目录） | 已验证 | MuMu |
| 设备分辨率/密度/型号读取（每次新鲜读取） | 已验证 | MuMu 720×1280 竖屏 |
| `shell.exec('id')` 非 root | 已验证 | MuMu |
| `shell.checkAccess('root')` / root `id`（仅 `probeRoot=true` 时探测） | 已验证 | 已授权 root 的 MuMu |
| `probeRoot=false` 完全跳过 root 探测（`NOT_TESTED`，不伪装无 root） | 已验证（替身单测） | 所有环境（配置控制） |
| 无障碍服务状态读取（enabled/windows getter） | 已验证 | 无障碍已启用的 MuMu |
| 无障碍动作导出齐全（未实际执行动作） | 已验证（导出） | MuMu |
| `image` 模块 5 个关键导出完整存在性检查（未读图/匹配） | 已验证（导出 + 替身单测） | MuMu |
| 截图前提严格校验 `image.readImageSync` | 已验证（替身单测 + 真机导出齐全） | 通用 |
| 实时横屏读取（1280×720） | 尚未独立验收（NOT TESTED，纯函数覆盖） | 待测 |
| VMOS 兼容 | 未测试 | VMOS |
| 云手机兼容 | 未测试 | 云手机 |
| `screencap + readImageSync` 路径前提 | 前提就绪（未在本阶段验收运行时） | 已授权 root 的 MuMu |
| MediaProjection（Node API） | 不探测 / NOT TESTED | 已知 V8 崩溃，暂不使用 |

## 约束

- 只用 Node.js 第二代 API（`device` / `shell` / `accessibility` / `image` + Node 内置模块），CommonJS，无第三方 npm，无 Rhino / AutoJS 旧全局
- 不修改 Bot.js 系统/MCP 设置，不把 MuMu 的 root 权限当作所有设备的默认条件
- 不执行真实截图、点击、找图、找色；不调用 MediaProjection；不触发系统授权弹窗
- 仓库不包含访问令牌、设备截图、个人文件；`logs/*.log` 已 `.gitignore`

## 说明

- 版本：0.1.0（Phase 1 Core Skeleton）
- 进入 Phase 2 前等待架构设计者审核本版代码、结构与报告。