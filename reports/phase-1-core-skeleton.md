# MiniGameBot — Phase 1: Core Skeleton 第一版开发与测试报告

- 版本：0.1.0
- 阶段：Phase 1 — Core Skeleton
- 运行环境：MuMu 模拟器 / Bot.js 1.0.4 / Node.js v16.14.0 / V8 9.4 / Android 12 (SDK 32) / 720×1280 竖屏
- 设备工作目录：`/storage/emulated/0/botjs/mcp/MiniGameBot`
- 测试时间：2026-12-27 14:14 ~ 14:16（首次），2026-12-27 18:05（审核修正后回归）
- 结论：**6 个测试套件共 168 项断言全部 PASS（审核修正后回归），主入口 `main.node.js` 实跑 `status=finished`（3629 ms；快照 `durationMs=2734`），日志与启动快照均正常落盘；实时横屏切换实测按约定标记 NOT TESTED（设备 adb 旋屏不生效，已用纯函数覆盖 720×1280→portrait 与 1280×720→landscape）。**
- 审核修正：已完成架构审核提出的两项修正（`probeRoot` 配置生效、`image.readImageSync` 严格校验），记录见 §0。

---

## 0. 审核修正记录（2026-12-27 第二轮）

架构审核结论为「有条件通过，需修正后封版」，只要求修正 `platform/capabilities.js` 两处，不重写项目、不进入 Phase 2。本轮按此执行：

### 修正 1：`probeRoot` 配置真正生效

- 现状问题：`main.node.js` 已传 `probeRoot`，但 `probeCapabilities()` 未读取，仍会调用 `shell.checkAccess('root')` / `shell.isRootAvailable()`。
- 修正（`platform/capabilities.js`）：
  - 新增 `const probeRoot = opts.probeRoot !== false;`（缺省/未提供时默认允许探测，保持原行为）。
  - 当 `probeRoot === false` 时：**不调用** `shell.checkAccess('root')`、`shell.isRootAvailable()`、`shell.exec('id', {root:true})`；只保留普通身份 `shell.exec('id')` 用于 `shell_exec` 探测。
  - `root` 能力条目标记为 `status: NOT_TESTED`，`moduleAvailable / functionAvailable / permissionGranted / runtimeTested` 全部为 `null`，`evidence = { skipped: true, reason: 'probeRoot=false', inspected: false }`，`detail` 明确写「root 探测已禁用（probeRoot=false）…状态为未探测」，不会伪装成「已检测为无 root」；同时在 `report.notes` 记录跳过原因。
  - 截图前提检查在 `probeRoot === false` 时把 `missingChecks` 记为 `root 探测（probeRoot=false，未探测）`，`ready=false`。
  - `probeRoot: true` 时保留原安全原则：`checkAccess('root') === true` 才执行 root 身份 `id`。
- 为可测性增加一个很小的可选参数：`probeCapabilities({ modules: { shell: 替身, image: 替身, ... } })`（仅测试注入用；值为 `null` 表示该模块不可用；生产调用不传，仍按名 `require`）。主入口与调用方式未变。

### 修正 2：严格校验截图所需的 `image.readImageSync`

- 现状问题：截图前提只检查 `image` 模块是否加载成功；`image_processing` 用 `some()` 任意一个导出存在即标 `FUNCTION_AVAILABLE`。
- 修正（`platform/capabilities.js`）：
  - `screenshot_root_screencap.evidence.checks` 拆分为 `shellExecRuntime / imageModule / imageReadImageSync / rootProbeEnabled / rootPermission`，并新增 `evidence.missingChecks` 数组。
  - `ready` 必须同时满足：`shell.exec` 运行探测通过、`image` 模块可用、`typeof image.readImageSync === 'function'`、root 探测已启用且已授权。
  - 缺少 `image.readImageSync` 时：`ready=false`，`missingChecks` 明确包含 `image.readImageSync`，`detail` 写「前提不满足，缺少: image.readImageSync」；`image` 模块不可用时 `missingChecks` 含 `image 模块`。
  - `image_processing` 改为检查 5 个关键导出（`readImageSync / readImage / findColorSync / findImageSync / matchTemplateSync`）的**完整存在性**：`functionAvailable = 5 个全部存在`；`evidence` 记录 `checkedExports / presentExports / missingExports`；`detail` 明写「仅检查关键导出存在性：present=[...] missing=[...]；未执行读图/找色/找图/模板匹配（runtimeTested=false）」；`runtimeTested` 始终为 `false`，不把「函数存在」标记为运行时实测。
  - 不执行真实截图，不调用 MediaProjection。

### 修正后的测试与实跑

- `t_capabilities.node.js` 从 27 项断言扩充到 **52 项**，新增覆盖：
  - `probeRoot: false`：调用记录严格为 1 次普通 `exec('id')`，0 次 `checkAccess`、0 次 `isRootAvailable`、0 次 root 身份 `exec`；`root.status=NOT_TESTED` 且四标志位均为 `null`；`detail` 含 `probeRoot=false`；`notes` 有记录；截图前提 `ready=false` 并列出 `root 探测（probeRoot=false，未探测）`。
  - `probeRoot: true`：调用 `checkAccess('root')` + `isRootAvailable()`；`checkAccess=true` 时执行 root 身份 `id` 且 `root=RUNTIME_TESTED`；`checkAccess=false` 时不执行 root 身份 `id`，`root` 不标 `RUNTIME_TESTED`。
  - 不传 `probeRoot`：默认允许探测（与 `true` 一致）。
  - `image` 齐全（5 导出含 `readImageSync`）：`image_processing=FUNCTION_AVAILABLE` 且 `runtimeTested=false`，`evidence.missingExports=[]`，截图 `ready=true`、`checks.imageReadImageSync=true`。
  - `image` 存在但缺 `readImageSync`：截图 `ready=false`、`missingChecks=["image.readImageSync"]`、`checks.imageReadImageSync=false`，`image_processing=MODULE_AVAILABLE` 且 `missingExports=["readImageSync"]`。
  - 仅 `readImageSync` 存在：截图前提只依赖 `imageReadImageSync` → `ready=true`，但 `image_processing` 仍准确标为 `MODULE_AVAILABLE`（`missingExports` 4 个），不暗示全部图像能力可用。
  - `image` 模块不存在（注入 `null` 模拟 require 失败）：`module_image.moduleAvailable=false`、`image_processing.moduleAvailable=false`、`detail` 含「image 模块不可用」、截图 `ready=false` 且 `missingChecks` 含 `image 模块`。
- 全套回归实跑：6 个套件/168 项断言全部 PASS，主入口 `main.node.js` `status=finished`，见 §4。
- 同步更新：`README.md`（测试数、能力说明）、本报告 §1~§9；此前记录的 Node 引擎偶发挂起（§6）、横屏 NOT TESTED（§4.4）、VMOS/云手机未测试等事实全部保留，未改写为 PASS。

---

## 1. 文件结构

```
MiniGameBot/
├── main.node.js
├── README.md
├── .gitignore
├── core/
│   ├── logger.js
│   ├── config.js
│   └── utils.js
├── platform/
│   ├── device.js
│   └── capabilities.js
├── config/
│   └── default.json
├── logs/
│   ├── last-startup.json        # 最近一次启动快照（实跑产物，入库）
│   └── minigamebot.log          # 运行时日志（.gitignore，不入库；样例见 §5）
├── tests/
│   ├── lib/harness.js
│   ├── t_utils.node.js
│   ├── t_config.node.js
│   ├── t_logger.node.js
│   ├── t_device.node.js
│   ├── t_capabilities.node.js
│   ├── t_main.node.js
│   ├── manual_landscape_probe.node.js   # 横屏实测尝试用探针（只读设备信息）
│   └── out/                     # 实跑结果 JSON（证据，入库）
│       ├── t_utils.result.json
│       ├── t_config.result.json
│       ├── t_logger.result.json
│       ├── t_device.result.json
│       ├── t_capabilities.result.json
│       ├── t_main.result.json
│       └── landscape_probe.result.json
└── reports/
    └── phase-1-core-skeleton.md  # 本报告
```

约束核对：仅 Node.js 第二代 API（`require('device' | 'shell' | 'accessibility' | 'image')` + Node 内置 `fs` / `path` / `process`）；CommonJS；无第三方 npm 包；无 Rhino API；无 AutoJS 旧版全局对象；未修改 Bot.js 设置；未改动两个旧审计仓库。

---

## 2. 模块职责与 API 来源

| 模块 | 职责 | API 来源 |
| --- | --- | --- |
| `core/logger.js` | `createLogger({name, level, logDir, fileName, maxBytes, console})` → `debug/info/warn/error`；每行带本地时间（含 +08:00 偏移）、等级、模块名、消息与可选 extra（Error 额外输出 stack）；写 `logs/<fileName>`；轮转采用单备份：追加会超过 `maxBytes` 时把当前文件改名为 `<file>.1` 再写新文件（只保留 1 份备份）；写盘失败只降级到 `console.error` 一次，不抛异常。导出 `LEVELS / createLogger / Logger / formatLocalTime / DEFAULT_MAX_BYTES`。 | Node 内置 `fs`、`path`；无 Bot.js 内置 logger（Bot.js 不提供）。 |
| `core/config.js` | `loadConfig({projectRoot, file, fileName})` 默认读取 `<projectRoot>/config/default.json`（`projectRoot` 缺省为 `path.resolve(__dirname, '..')`）；错误带 `code`：`CONFIG_NOT_FOUND` / `CONFIG_PARSE_ERROR` / `CONFIG_INVALID_ROOT`，不吞 JSON 解析错误；`Config` 类提供 `get('a.b', default)`、`has`、`all()`（深拷贝）、`resolveProjectPath(p)`（相对路径经 `safeJoin` 绑定项目根，绝对路径原样）。 | Node 内置 `fs`、`path`。 |
| `core/utils.js` | `sleep(ms)`（非负有限数字，否则 reject `TypeError`）；`isObject(v)`（非数组非 null 的对象）；`isFunction(v)`；`clamp(value, min, max)`（非数字抛 `TypeError`，`min > max` 抛 `RangeError`）；`safeJoin(base, ...parts)`（`path.resolve` 后校验不逃出 `base`；NUL/非字符串/绝对路径 part 抛错）。 | 纯 JS + Node 内置 `path`。 |
| `platform/device.js` | `readDeviceInfo()` 每次调用都经 `require('device').device.displayMetrics` 读取 `display.getRealMetrics` 的新鲜值（不使用带 `_screenSize` 缓存的 `screenWidth/screenHeight`）；返回 `{ok, capturedAt, source:'botjs:device', screen:{width,height,orientation,aspectRatio,density,densityDpi,scaledDensity,rotationDegrees:null,rotationNote}, device:{brand,model,productName,device,board,androidRelease,sdkInt,sdkName}, missing, warnings, errors}`；`classifyOrientation(width,height)` 纯函数：宽>高 `landscape`，高>宽 `portrait`，相等/非法 `unknown`；`device.OS` 提供 `release / sdkVersionCode / sdkName`。`rotationDegrees` 当前 Bot.js 模块不暴露，恒为 `null` 并写入 `missing`，不伪造。 | Bot.js 内置 `device` 模块源码（`exports { device, Device, BrightnessMode, OS }`；`device.displayMetrics` getter → `display.getRealMetrics`；`device.product` → `{name,device,board,brand,model}`；`OS.sdkVersionCode=32 / OS.release="12"`）。 |
| `platform/capabilities.js` | `probeCapabilities({logger, projectRoot, config, probeRoot, modules})` 只读探测；5 档等级 `NOT_TESTED < MODULE_AVAILABLE < FUNCTION_AVAILABLE < PERMISSION_GRANTED < RUNTIME_TESTED`；每条能力同时输出 `moduleAvailable / functionAvailable / permissionGranted / runtimeTested`（未知为 `null`）与 `detail / evidence`，`require` 成功只记 `MODULE_AVAILABLE`。探测项：`node_runtime`、`module_accessibility/image/shell/device`、`filesystem`（在项目 `logs/` 写→读→删 `.fs-probe-<pid>-<ts>.tmp`）、`shell_exec`（`await shell.exec('id')`，要求 `code===0` 且 stdout 含 `uid=`）、`root`（**由 `probeRoot` 控制：仅显式 `false` 时完全跳过探测**，不调用 `checkAccess('root')` / `isRootAvailable()` / root 身份 `id`，条目为 `NOT_TESTED` 且四标志位 `null`、`evidence.skipped=true`；默认或 `true` 时先 `await shell.checkAccess('root')` / `isRootAvailable()`，**仅当 `checkAccess('root')` 返回 true 才执行 `shell.exec('id',{root:true})`**，避免弹授权框；输出含 `uid=0(root)` 才 `RUNTIME_TESTED`）、`accessibility_service`（`accMod.accessibility.enabled` 与 `.windows.length`，均来自 `accessibilityInternal` 实例 getter）、`accessibility_actions`（12 个动作导出是否存在，不执行动作）、`image_processing`（检查 5 个关键导出的完整存在性：`readImageSync/readImage/findColorSync/findImageSync/matchTemplateSync`，全部存在才 `FUNCTION_AVAILABLE`；`evidence` 列出 `checked/present/missing`；不读图，`runtimeTested=false`）、`screenshot_root_screencap`（只校验前提：`shell.exec` 运行通过 + `image` 模块可用 + `typeof image.readImageSync === 'function'` + root 探测已启用且已授权；`evidence.checks` 分项记录、`evidence.missingChecks` 列出缺项；不截图，`runtimeTested=false`）、`media_projection`（固定 `NOT_TESTED`，不调用）。`modules` 为仅测试用的可选模块注入；`main.node.js` 传入 `probeRoot: config.get('capabilities.probeRoot', true) !== false`。 | Bot.js 内置 `accessibility`（`exports.accessibility = accessibilityInternal`；`get enabled(){return this.service != null}`；`get windows()` 调 `service.getWindows()`）、`shell`（`exec(cmd,{root:true}) → {code,stdout,stderr}`、`checkAccess('root')`、`isRootAvailable()`）、`image`（`readImageSync/readImage/findColorSync/findImageSync/matchTemplateSync`）、`device`；以及 Node `process`。历史依据见平台审计报告：`https://github.com/habppygh/botjs-phase1-platform-audit/blob/main/reports/phase-1-platform-audit.md`。 |
| `main.node.js` | 统一入口 `run(options)`：`loadConfig` → `createLogger` → 日志 starting / boot context / config loaded / utils self-check → `readDeviceInfo()`（失败不让崩）→ `probeCapabilities()`（失败不让崩）→ 写 `logs/last-startup.json`（此时已含 `durationMs`）→ 控制台摘要 → 日志 finished → 返回 summary；核心配置错误直接 `console.error` + `throw`。仅用 `__dirname` / `path.resolve`，不依赖 `process.cwd()`（实测运行 cwd 为 `/storage/emulated/0/botjs/mcp`，项目根仍正确解析为 `/storage/emulated/0/botjs/mcp/MiniGameBot`）。导出 `{run, PROJECT_ROOT}`；`require.main === module` 时自动执行。 | Node 内置 `fs`/`path`/`process` + 本项目模块。 |

配置 `config/default.json`：

```json
{
  "app": { "name": "MiniGameBot", "version": "0.1.0", "phase": "phase-1-core-skeleton" },
  "logging": { "level": "debug", "dir": "logs", "file": "minigamebot.log", "maxBytes": 262144, "console": true },
  "capabilities": { "probeRoot": true }
}
```

---

## 3. 测试代码

测试驱动方式：`adb push` 项目到 `/storage/emulated/0/botjs/mcp/MiniGameBot` 后，通过 Bot.js MCP `engines.run_file`（`engine=node`，`timeoutMs=30000`）逐个执行 `tests/t_*.node.js`；每个脚本用 `tests/lib/harness.js` 的 `createSuite(name)` 记录 `check(label, cond, detail)` / `throws(...)`，结束时把结果写入 `tests/out/<name>.result.json`（含 `passed/failed/total/durationMs/checks[node/cwd/dirname]`）。

| 测试脚本 | 覆盖点 | 断言数 |
| --- | --- | --- |
| `tests/t_utils.node.js` | 导出齐全；`isObject`（对象/数组/null/字符串/undefined/Date）；`isFunction`（普通/async/非函数）；`clamp` 正常、边界相等、`NaN`/字符串抛 `TypeError`、`min>max` 抛 `RangeError`；`sleep(60)` 实测 ≥50 ms、`sleep(0)` resolve、`sleep(-1)/sleep("10")` reject；`safeJoin` 正常/`.`/`..` 归位、逃逸、绝对路径 part、非字符串、空 base、NUL 字节。 | 33 |
| `tests/t_config.node.js` | 读取默认 `config/default.json`；`get` 点路径与默认值；`has`；`all()` 深拷贝不被外部修改；`resolveProjectPath`（相对/绝对）；缺文件 → `CONFIG_NOT_FOUND`（message 含路径）；坏 JSON → `CONFIG_PARSE_ERROR`（不吞解析错误）；非法根 → `CONFIG_INVALID_ROOT`。 | 17 |
| `tests/t_logger.node.js` | 行格式（时间/等级/模块/消息/extra）；等级过滤；`Error` 输出 stack；写盘与追加；轮转（`maxBytes=400` 时 `rot.log` 含 line-14、`rot.log.1` 含 line-10..13、两文件总行数 < 15）；`console=false` 时控制台劫持无输出；构造参数校验；临时目录清理。 | 24 |
| `tests/t_device.node.js` | `classifyOrientation` 12 组表驱动：720×1280→portrait、1280×720→landscape、1080×1920→portrait、1920×1080→landscape、720×720→unknown、0/-1 宽→unknown、null/undefined/NaN/Infinity→unknown；`ORIENTATION` 常量；实测 `readDeviceInfo()`：width/height 为正数（不写死）、orientation 与 classify 一致、aspectRatio、density/densityDpi、`rotationDegrees===null` 且 `rotationNote` 说明原因、model/brand、sdkInt/androidRelease、missing/warnings/errors 为数组。 | 26 |
| `tests/t_capabilities.node.js` | `normalizeExecResult` 各形态（code/exitCode、stdout/result、null）；`probeCapabilities()` 报告结构（ok/platform/capabilities/summary、条目数 ≥8、status 合法、四标志位 boolean\|null、status 与标志位不矛盾且每条有 detail）；`node_runtime=filesystem=shell_exec=RUNTIME_TESTED`；四个 `module_*` 至少 `MODULE_AVAILABLE` 且不谎报 `runtimeTested`；本机 `root` 与 `accessibility_service` 为 `RUNTIME_TESTED`；`accessibility_actions.runtimeTested=false`、`image_processing.runtimeTested=false`；`screenshot_root_screencap.evidence.ready===true` 且 `runtimeTested===false`；`media_projection=NOT_TESTED`；`summary` 与各条一致。**审核修正新增**：用模块替身验证 `probeRoot:false`（0 次 `checkAccess`/`isRootAvailable`/root `exec`，只跑普通 `exec('id')`，`root=NOT_TESTED` 且四标志位 `null`，`notes` 有记录，截图 `ready=false` 且 `missingChecks` 含 `probeRoot=false`）；`probeRoot:true`（`checkAccess=true` 才执行 root `id` → `RUNTIME_TESTED`；`checkAccess=false` 不执行 root `id`）；缺省 `probeRoot` 默认允许探测；`image` 齐全/缺 `readImageSync`/仅 `readImageSync`/模块不可用四种场景下 `image_processing` 与截图 `ready`/`missingChecks`/`checks.imageReadImageSync` 的一致性。 | 52 |
| `tests/t_main.node.js` | `main.run()` 两次：返回 summary；app 元信息；`boot.projectRoot` 基于 `__dirname` 且 `cwd` 为进程 cwd；device ok；capabilities.ok 且 summary 非空；durationMs 数值；`logs/minigamebot.log` 增长且含 `starting / config loaded / capability summary / finished` 与设备测量行；`summary.logFile` 一致；`logs/last-startup.json` 合法且 `device.screen` 与返回值一致；第二次运行正常且日志继续增长；`require("../main.node.js")` 相对路径解析。 | 16 |
| `tests/manual_landscape_probe.node.js` | 可选横屏实测探针：adb 临时旋屏后读取 `platform/device.js` 真实输出并写 `tests/out/landscape_probe.result.json`。 | — |

运行命令示例（Windows PowerShell，沿用 `D:\botjs\verify\mcp.ps1` 的 MCP 客户端）：

```powershell
. D:\botjs\verify\mcp.ps1
$s = Mcp-Init -ClientName 'probe'
$r = Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path='/storage/emulated/0/botjs/mcp/MiniGameBot/tests/t_utils.node.js'; timeoutMs=30000 } -TimeoutSec 60
```

---

## 4. 测试结果

### 4.1 测试套件汇总（设备实跑，2026-12-27 18:05 审核修正后回归）

| 测试 | passed | failed | total | 结果文件 |
| --- | --- | --- | --- | --- |
| `t_utils` | 33 | 0 | 33 | `tests/out/t_utils.result.json` |
| `t_config` | 17 | 0 | 17 | `tests/out/t_config.result.json` |
| `t_logger` | 24 | 0 | 24 | `tests/out/t_logger.result.json` |
| `t_device` | 26 | 0 | 26 | `tests/out/t_device.result.json` |
| `t_capabilities`（新增 25 项审核修正断言） | 52 | 0 | 52 | `tests/out/t_capabilities.result.json` |
| `t_main` | 16 | 0 | 16 | `tests/out/t_main.result.json` |
| **合计** | **168** | **0** | **168** | |

> 首次交付（2026-12-27 14:14~14:16）为 6 个套件 143 项 PASS；审核修正后回归为 168 项 PASS（`tests/out/*.result.json` 已更新为最新实跑结果）。

### 4.2 主入口实跑结果（审核修正后）

- 命令：MCP `engines.run_file` → `/storage/emulated/0/botjs/mcp/MiniGameBot/main.node.js`（`timeoutMs=30000`）
- 返回：`engine=node`，`status=finished`，`durationMs=3629`，`exception=""`
- 启动快照 `logs/last-startup.json` 关键字段（实跑产物，已入库）：
  - `app = { name:"MiniGameBot", version:"0.1.0", phase:"phase-1-core-skeleton" }`
  - `startedAt = 2026-12-27T10:05:49.685Z`；`durationMs = 2734`
  - `boot.cwd = /storage/emulated/0/botjs/mcp`；`boot.projectRoot = /storage/emulated/0/botjs/mcp/MiniGameBot`
  - `device.ok = true`；`screen = 720×1280 portrait, aspectRatio 0.5625, density 2, densityDpi 320, scaledDensity 2, rotationDegrees null`
  - `device.device = { brand:"Samsung", model:"SM-A5260", productName:"a52xq", device:"a52xq", board:"SM-A5260", androidRelease:"12", sdkInt:32, sdkName:"unknown" }`
  - `missing = ["screen.rotationDegrees"]`；`warnings = []`；`errors = []`
  - `capabilities.ok = true`，`capabilities.summary` 见 §4.3

### 4.3 能力探测结果（当前设备实跑）

| 能力 | status | 说明 / 证据 |
| --- | --- | --- |
| `node_runtime` | RUNTIME_TESTED | Node v16.14.0 / V8 9.4 |
| `module_accessibility` / `module_image` / `module_shell` / `module_device` | MODULE_AVAILABLE | `require` 成功 + 导出键数量；`functionAvailable=null`、`runtimeTested=null`（不把 require 当功能通过） |
| `filesystem` | RUNTIME_TESTED | 项目 `logs/` 写入→读回一致→删除成功（临时文件 `.fs-probe-<pid>-<ts>.tmp`） |
| `shell_exec` | RUNTIME_TESTED | `shell.exec('id')` → code 0，`uid=10052(u0_a52)...`（应用身份） |
| `root` | RUNTIME_TESTED（默认 `probeRoot=true`） | `checkAccess('root')=true`、`isRootAvailable()=true`；`shell.exec('id',{root:true})` → `uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0`。若 `probeRoot=false` 则完全不探测，固定 `NOT_TESTED` + 四标志位 `null` + `evidence.skipped=true` |
| `accessibility_service` | RUNTIME_TESTED | `accMod.accessibility.enabled === true`，`windows.length = 4`（只读 getter） |
| `accessibility_actions` | PERMISSION_GRANTED | 12 个动作导出均存在；服务已连接；**本阶段未执行任何动作**（`runtimeTested=false`） |
| `image_processing` | FUNCTION_AVAILABLE | 5 个关键导出全部存在（`readImageSync/readImage/findColorSync/findImageSync/matchTemplateSync`，`evidence.missingExports=[]`）；仅表示导出齐全，**未读图/匹配**（`runtimeTested=false`） |
| `screenshot_root_screencap` | PERMISSION_GRANTED | 前提分项检查 `shellExecRuntime=true / imageModule=true / imageReadImageSync=true / rootProbeEnabled=true / rootPermission=true`（`evidence.ready=true`、`missingChecks=[]`）；**未截图**（`runtimeTested=false`） |
| `media_projection` | NOT_TESTED | 按约束不调用、不探测（Phase 0 已知 Node API 会 V8 崩溃） |

### 4.4 横竖屏

- 纯函数覆盖（PASS）：`classifyOrientation(720,1280) → "portrait"`、`classifyOrientation(1280,720) → "landscape"`，另有 10 组边界/非法输入（见 `t_device.result.json`）。
- 实时横屏实测：**NOT TESTED**。尝试通过 `adb shell settings put system accelerometer_rotation 0` + `user_rotation 1` 临时旋屏，等待 3 秒后 `dumpsys window | grep mCurrentRotation` 仍为 `ROTATION_0`，`wm size` 仍为 `Physical size: 720x1280`，探针 `readDeviceInfo()` 输出仍为 720×1280 portrait（证据：`tests/out/landscape_probe.result.json`）。已把 `accelerometer_rotation` 恢复为 1、`user_rotation` 恢复为 0。即 MuMu 该实例不接受 adb 旋屏，实时横屏识别留待后续在支持旋转的设备/模拟器上验收。

---

## 5. 日志样例

最终一次干净启动（审核修正后）`logs/minigamebot.log`（设备路径 `/storage/emulated/0/botjs/mcp/MiniGameBot/logs/minigamebot.log`，2026-12-27 18:05:49~52）：

```text
2026-12-27 18:05:49.803 +08:00 [INFO ] [main] === MiniGameBot starting === | {"app":"MiniGameBot","version":"0.1.0","phase":"phase-1-core-skeleton"}
2026-12-27 18:05:49.855 +08:00 [DEBUG] [main] boot context | {"projectRoot":"/storage/emulated/0/botjs/mcp/MiniGameBot","dirname":"/storage/emulated/0/botjs/mcp/MiniGameBot","script":"/storage/emulated/0/botjs/mcp/MiniGameBot/main.node.js","cwd":"/storage/emulated/0/botjs/mcp","argv":["node","/storage/emulated/0/botjs/mcp/MiniGameBot/main.node.js"],"node":"v16.14.0","pid":17861}
2026-12-27 18:05:49.866 +08:00 [INFO ] [main] config loaded: /storage/emulated/0/botjs/mcp/MiniGameBot/config/default.json
2026-12-27 18:05:49.878 +08:00 [DEBUG] [main] utils self-check | {"sleep":"function","clamp":3,"safeJoin":"/storage/emulated/0/botjs/mcp/MiniGameBot/logs"}
2026-12-27 18:05:50.293 +08:00 [INFO ] [main] device info | {"screen":"720x1280 (portrait)","density":2,"densityDpi":320,"model":"SM-A5260","brand":"Samsung","android":"12","sdkInt":32}
2026-12-27 18:05:50.297 +08:00 [WARN ] [main] device info missing fields: screen.rotationDegrees
2026-12-27 18:05:52.400 +08:00 [DEBUG] [main] [capabilities] probe finished | {"node_runtime":"RUNTIME_TESTED","module_accessibility":"MODULE_AVAILABLE","module_image":"MODULE_AVAILABLE","module_shell":"MODULE_AVAILABLE","module_device":"MODULE_AVAILABLE","filesystem":"RUNTIME_TESTED","shell_exec":"RUNTIME_TESTED","root":"RUNTIME_TESTED","accessibility_service":"RUNTIME_TESTED","accessibility_actions":"PERMISSION_GRANTED","image_processing":"FUNCTION_AVAILABLE","screenshot_root_screencap":"PERMISSION_GRANTED","media_projection":"NOT_TESTED"}
2026-12-27 18:05:52.409 +08:00 [INFO ] [main] capability summary | {"node_runtime":"RUNTIME_TESTED","module_accessibility":"MODULE_AVAILABLE","module_image":"MODULE_AVAILABLE","module_shell":"MODULE_AVAILABLE","module_device":"MODULE_AVAILABLE","filesystem":"RUNTIME_TESTED","shell_exec":"RUNTIME_TESTED","root":"RUNTIME_TESTED","accessibility_service":"RUNTIME_TESTED","accessibility_actions":"PERMISSION_GRANTED","image_processing":"FUNCTION_AVAILABLE","screenshot_root_screencap":"PERMISSION_GRANTED","media_projection":"NOT_TESTED"}
2026-12-27 18:05:52.431 +08:00 [INFO ] [main] startup snapshot written: /storage/emulated/0/botjs/mcp/MiniGameBot/logs/last-startup.json
2026-12-27 18:05:52.439 +08:00 [INFO ] [main] === MiniGameBot finished === | {"durationMs":2734}
```

补充观察：本次 `console.log` 输出可在 Bot.js MCP `console op=tail` 中看到（level=debug、线程 Thread-40），与 Phase 0 记录的“console.log 不进 MCP 日志”不一致；按事实记录于此，未影响功能。

---

## 6. 失败记录与排障过程

1. **`accessibility_service` 误报 `FUNCTION_AVAILABLE`（已修复）**
   - 现象：第一版 `capabilities.js` 直接读 `require('accessibility').enabled / .windows`（命名空间上没有这些 getter，得到 `undefined`），第一次主入口运行得到 `enabled:false, windowCount:null`。
   - 修复：源码确认 `accessibility.js` 导出 `{...动作函数, accessibility: accessibilityInternal}`，`enabled` / `windows` 是实例 getter；改为读取 `accMod.accessibility || accMod` 的实例属性。修复后实跑 `accessibility_service = RUNTIME_TESTED`（`enabled=true, windowCount=4`），当时的 `t_capabilities` 27 项断言全过（审核修正后已扩充至 52 项）。

2. **主入口第二次运行挂起（已恢复，根因未完全定位）**
   - 现象：14:09 用修复后的 `capabilities.js` 重跑 `main.node.js`，MCP `engines.run_file` 超时后仍 `status=running`（executionId=27）；设备日志止于 `device info missing fields: screen.rotationDegrees`，`last-startup.json` 未生成；随后排队的 `probe_acc.node.js`（executionId=28）与简单写文件脚本均无输出。
   - 排查：`engines stop_all` 返回 `{"stopped":2}`、`engines stop 27` 返回 `stopped:true`，但 `engines list` 仍显示 27/28 `running`；MCP `accessibility status` 正常。
   - 恢复：`adb shell am force-stop org.botjs.app` 后 `am start -n org.botjs.app/.feature.workspace.MainActivity`，MCP 服务随应用自动恢复（端口 19637 重新监听，`engines list` 归零）。
   - 副作用与恢复：force-stop 导致 Android 无障碍启用列表里 Bot.js 服务被移除（`settings get secure enabled_accessibility_services` 只剩 AutoJs6）。用 `adb shell settings put secure enabled_accessibility_services "org.autojs.autojs6/...:org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService"` 恢复，`accessibility status` 回 `connected`。**注意：这属于设备环境恢复操作；后续如果再重启 Bot.js，需要重新确认无障碍已启用。**
   - 分步探针验证（14:11 之后）：`enabled`/`windows` 读取在无障碍已连接时正常（`enabled=true, windows.len=4`，耗时数十 ms）；`shell.exec('id')`、`checkAccess('root')`、`isRootAvailable()`、root `id` 均正常。同一份代码重启后两次实跑均 `finished`（2901 ms / 2439 ms / 最终 1905 ms）。
   - 结论：代码路径逐项已实测通过；14:09 挂起视为 Bot.js Node 引擎/宿主会话层的偶发卡死，stop 无法解除，需重启 Bot.js 应用恢复。已记录为已知运行风险；如复现，建议先用 `fs.appendFileSync` 细粒度打点定位后再考虑规避方案。

3. **MCP 新客户端名需要配对（流程提示）**
   - 用新 `ClientName 'runner'` 调用 MCP 返回 `PAIRING_REQUIRED`（需在 Bot.js 应用里确认 54 秒）。改用已配对客户端名 `probe` 后全部正常。非代码问题，仅记录。

4. **实时横屏实测未成功（标记 NOT TESTED）**
   - 见 §4.4。adb 旋屏设置对 MuMu 实例无效（`mCurrentRotation` 保持 `ROTATION_0`），已还原系统设置；用 `classifyOrientation` 纯函数测试覆盖 720×1280 与 1280×720 两组输入。

5. **启动快照 `durationMs` 为 null（已修复）**
   - 现象：`logs/last-startup.json` 写入时 `summary.durationMs` 尚未赋值。
   - 修复：`main.node.js` 在写快照前先计算 `summary.durationMs`；推送后重跑 `t_main`（16/16 PASS）并重新干净运行主入口（首次修正后快照 `durationMs=1216`；审核修正后回归为 2734）。

6. **架构审核发现：`probeRoot:false` 未真正生效（已修补，2026-12-27 第二轮）**
   - 现象：`main.node.js` 传了 `probeRoot`，但 `probeCapabilities()` 未读取，仍调用 `shell.checkAccess('root')` / `shell.isRootAvailable()`。
   - 修复：`probeRoot=false` 时完全不调用这三个 root 相关入口；`root` 能力固定 `NOT_TESTED` + 四标志位 `null` + `evidence.skipped=true`，不伪装成「无 root」；截图前提 `ready=false` 并注明 `probeRoot=false`。`probeRoot` 缺省保持默认探测；`probeRoot:true` 保留「`checkAccess` 为 true 才执行 root `id`」。
   - 测试：以模块替身验证调用记录（0 次 `checkAccess`、0 次 `isRootAvailable`、0 次 root `exec`、1 次普通 `exec('id')`）；`probeRoot:true`、`checkAccess=false`、缺省值场景均覆盖。`t_capabilities` 由 27 项扩至 52 项。

7. **架构审核发现：截图前提未严格校验 `image.readImageSync`、`image_processing` 用 `some()` 过宽（已修补，2026-12-27 第二轮）**
   - 现象：原 `imageOk` 只看 `image` 模块加载成功；`image_processing.functionAvailable` 只要任意一个关键导出存在即为 true。
   - 修复：截图 `ready` 增加显式 `typeof image.readImageSync === 'function'` 检查（缺项写入 `evidence.missingChecks`，如 `["image.readImageSync"]`）；`image_processing` 改为 5 个关键导出**全部存在**才 `FUNCTION_AVAILABLE`，并输出 `checked/present/missing`，`runtimeTested` 恒为 `false`；`image` 模块缺失时也有明确条目与 detail。
   - 测试：四种场景（齐全 / 缺 `readImageSync` / 仅 `readImageSync` / 模块不可用）均有实跑断言，结果见 `tests/out/t_capabilities.result.json` 的 `auditFixEvidence`。

---

## 7. 已验证能力清单（长期规则）

| 能力 | 状态 | 适用环境 |
| --- | --- | --- |
| Node.js 启动（`.node.js` 入口） | 已验证 | MuMu / Bot.js 1.0.4（Node 16.14.0） |
| CommonJS `require` 内置模块 | 已验证 | MuMu |
| 文件系统读写删（项目目录） | 已验证 | MuMu |
| 设备分辨率/密度/型号读取（每次新鲜读取） | 已验证 | MuMu 720×1280 竖屏 |
| `shell.exec('id')` 非 root | 已验证 | MuMu |
| `shell.checkAccess('root')` / root `id`（需已授予 Bot.js root；仅 `probeRoot=true` 时探测） | 已验证 | 已授权 root 的 MuMu |
| `probeRoot=false` 完全跳过 root 探测（`NOT_TESTED`，不伪装无 root） | 已验证（模块替身单测，未在真机改配置实跑） | 所有环境（配置控制） |
| 无障碍服务状态读取（enabled/windows getter） | 已验证 | 无障碍已启用并连接的 MuMu |
| 无障碍动作导出齐全（不实际执行动作） | 已验证（导出） | MuMu |
| `image` 模块 5 个关键导出完整存在性检查（未读图/未匹配） | 已验证（导出存在性 + 替身场景单测） | MuMu |
| 截图前提严格校验 `image.readImageSync`（不存在则 `ready=false` 并列入 `missingChecks`） | 已验证（替身场景单测 + 真机导出齐全） | MuMu / 通用 |
| 实时横屏读取（1280×720） | 尚未独立验收（NOT TESTED，纯函数覆盖） | 待测 |
| VMOS 兼容 | 未测试 | VMOS |
| 云手机兼容 | 未测试 | 云手机 |
| `screencap + readImageSync` 路径前提（不截图） | 前提就绪（`ready=true`，运行时未在本阶段验收） | 已授权 root 的 MuMu |
| MediaProjection（Node API） | 不探测 / NOT TESTED | 已知 V8 崩溃，暂不使用 |

---

## 8. 尚未实现的功能（按本轮要求不做）

- 真正的截图（`screencap` / `image.readImageSync`）、点击、滑动、长按、手势（Phase 2：Actions + Screen）。
- 找图、找色、模板匹配、颜色判断、图像资源管理（Phase 3：Vision）。
- 游戏状态机、任务、异常恢复（Phase 4）。
- VMOS / 云手机 / 多分辨率 / 横竖屏适配、归一化坐标转换、游戏画布偏移/黑边处理（Phase 5）。
- 悬浮控制台、OCR、OpenCV 匹配。
- 日志按日期多文件分片（当前为单文件 + 1 份轮转备份）。

---

## 9. 后续建议

1. **Phase 2 进入前先确认**：截图 Provider 抽象（`root screencap` 作为 MuMu 实现，不能假定 VMOS/云手机可用），截图路径由配置/路径模块管理，不写死。
2. **Device 横屏实测**：在一台支持旋转的设备或可切换横屏的模拟器上跑 `tests/manual_landscape_probe.node.js`，补齐 1280×720 实测证据。
3. **无障碍稳定性**：重启 Bot.js 会丢掉 Android 无障碍启用状态，建议在框架启动日志/能力报告中显式提醒该状态（当前已通过 `accessibility_service` 状态体现）。
4. **根因跟进**：如再次出现 Node 引擎 `running` 卡死，先落盘细粒度打点（每一步 `fs.appendFileSync`）再判断是否与 MCP 会话/宿主相关；避免直接 force-stop，必要时重启后再确认无障碍启用列表。
5. **日志纪律**：`logs/*.log` 不入库，仅 `last-startup.json` 作为启动快照入库；后续若快照包含可变设备信息，可按需改为构建产物不入库、仅报告引用。

---

## 10. 安全与合规核对

- 未执行截图、点击、滑动、长按、手势、文本输入等动作；未调用 MediaProjection；未触发系统授权弹窗。
- 未修改 Bot.js MCP 配置与端口；未操作支付、账户或敏感界面；未改动 `botjs-phase0-runtime-audit` / `botjs-phase1-platform-audit` 两个旧仓库。
- 仓库中不包含访问令牌、设备截图、个人文件；运行日志 `logs/*.log` 已 `.gitignore`，不上传。
- root 探测只在 `checkAccess('root') === true` 时执行 `id`，避免在未授权设备上弹超级用户授权框；MuMu 当前已授权 root，结果如实标记为 `RUNTIME_TESTED`，但不作为所有设备的默认假设（能力探测结果会随环境变化）。
