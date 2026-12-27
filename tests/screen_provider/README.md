# Phase 2B.1 — Screen Provider 测试

本目录是正式模块 `platform/screen-provider.js` 的测试与设备实测证据，不接入正式入口 `main.node.js`。

- `unit.node.js`：本地 Node.js 注入替身单测（不需要设备，不能替代真实设备测试）。
- `lib/device-kit.js`：设备测试公共工具（结果落盘、严格“取消”点击、PNG 复读校验、设备信息读取等）。
- `t1_normal.node.js` … `t8_continuous.node.js`：在 MuMu 设备上通过 Bot.js MCP `engines.run_file` 逐个运行的实测脚本。
- `out/`：实测结果 JSON 与进度日志（保留全部最终结果和失败尝试历史；真实 PNG/临时文件不入库，由 `.gitignore` 排除）。

## 环境

- MuMu 模拟器（`127.0.0.1:16384`），Android 12 / SDK 32，720×1280 竖屏，**显示刷新率 15 FPS**
- Bot.js 1.0.4，Node.js v16.14.0 / V8 9.4，无障碍服务已启用
- 设备项目根：`/storage/emulated/0/botjs/mcp/MiniGameBot`

## 运行

1. 同步文件到设备：

```powershell
$adb = 'C:\Program Files\Netease\MuMu\nx_main\adb.exe'
$dev = '127.0.0.1:16384'
$dst = '/storage/emulated/0/botjs/mcp/MiniGameBot'
& $adb -s $dev push D:\MiniGameBot\platform\screen-provider.js "$dst/platform/screen-provider.js"
& $adb -s $dev push D:\MiniGameBot\tests\screen_provider\. "$dst/tests/screen_provider/"
```

2. 本地单测：

```powershell
node D:\MiniGameBot\tests\screen_provider\unit.node.js
```

3. T1–T3、T5–T8 通过 Bot.js MCP `engines.run_file` 逐个运行（`engine=node`），例如：

```
path = /storage/emulated/0/botjs/mcp/MiniGameBot/tests/screen_provider/t1_normal.node.js
timeoutMs = 60000
```

每次运行后拉回 `tests/screen_provider/out/<name>.result.json` 与 `<name>.progress.log`。脚本结束打印一条摘要，`summary.pass` 为最终判定。

## T4 宿主人工介入流程

`t4_timeout_pending.node.js` 故意让调用方超时、不点击允许按钮，并等待宿主人工关闭系统授权弹窗：

1. 先确保 MCP `engines op=list` 返回 `count=0`，并删除设备上的 `tests/screen_provider/out/t4-ready.flag`。
2. 通过 `engines.run_file` 启动 `t4_timeout_pending.node.js`（可先 `timeoutMs=4000` 返回 `running`，然后由宿主编排）。
3. 宿主机轮询设备：`adb ... shell "test -f $dst/tests/screen_provider/out/t4-ready.flag && echo YES || echo NO"`。
4. 看到 `YES` 后，**立刻**执行 `adb -s 127.0.0.1:16384 shell input keyevent 4` 关闭系统授权弹窗（注意：本机 MuMu 设备时钟与宿主机存在数秒偏差，不要用固定 sleep 或宿主机时间推算，必须以 flag 文件出现为准）。
5. 脚本检测到底层 Promise reject → `DENIED` → 清理 → 重新授权成功 → `getFrame` → `stop` → `IDLE`。
6. 轮询 `engines op=list` 直到 `count=0`，确认引擎正常退出；拉回结果。

不要使用 `engines.stopAll()`、杀引擎或 `process.exit()` 处理授权超时。T4 的“人工关闭系统弹窗”仅用于真实设备测试路径；Provider 本身不会点击“取消/拒绝”。

## 历史失败尝试

`out/` 中保留了以下 attempt 文件，用于如实记录测试脚本/宿主编排缺陷与调试过程：

- `t3_concurrency.attempt1.*`：首版测试在 `stop()` 之后才读取 `img.width/height`，得到 0×0，误判 frameValidDims；修正为 stop 前记录尺寸，并把 stop 后的 0×0 作为 Image 借用生命周期观察项。
- `t4_timeout_pending.attempt1.*`：宿主在 flag 出现前过早发送 `keyevent 4`，导致底层在调用方超时前 reject；改为轮询 flag 文件后通过。
- `t5_late_resolve.attempt1.*` / `attempt2.*`：首次暴露 Bot.js 运行时问题——在迟到 resolve 的同一微任务立刻 `stop()` 后 Provider 状态为 IDLE 但 Node 引擎不退出；随后 Provider 在迟到清理前等待一次首帧可用（`awaitForImageAvailable`，受 `frameTimeoutMs` 上限约束）再 stop，最终运行 PASS 且引擎正常退出（`status=finished`，`engines.list count=0`）。