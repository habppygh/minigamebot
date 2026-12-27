# MiniGameBot — Phase 2A / 2A.1：Node.js MediaProjection 自动授权可行性实验

本目录是 **独立实验区**，不修改正式 `main.node.js` / `core/` / `platform/`，也不引入 Rhino。
Phase 2A 验证在 **Bot.js 1.0.4 的 Node.js 第二代引擎** 中，能否完成

> 发起 MediaProjection 授权 → 无障碍检测系统授权弹窗 → 自动点击“立即开始” → 授权 Promise 返回 →
> 获取 `ScreenCapturer` → 读到一帧并保存 PNG → 用 `image.readImageSync()` 复读校验 → 不崩溃地连续读 5 帧（同一授权会话）。

Phase 2A.1（2026-12-27 追加）在不改动 Phase 2A 核心实现的前提下补测五项边界：无 root 截图、用户拒绝授权、授权超时与资源清理、60 帧连续稳定性、停止后重新申请授权。

## 结论（MuMu Android 12 / 720×1280 竖屏实测）

**PASS** — 全部成功标准在 MuMu 当前环境中达成：

- 单次 `media_projection.requestScreenCapture({ orientation: Orientation.AUTO })` 发起授权并返回 Promise；
- 异步轮询无障碍（不使用 Rhino 线程、不使用 `worker_threads`）在约 **580ms** 后识别授权弹窗；
- 经 7 重约束校验后自动点击“立即开始”（`UiObject.click()` 返回 `true`）；
- 约 **960ms** 后 Promise resolve 为 `ScreenCapturer` 对象；
- 同一授权会话内连续读取 **5 帧**，全部保存为 720×1280 PNG，SHA-256 互不相同；
- `image.readImageSync()` 独立复读 5 张图片全部成功，64 点像素采样全部非黑；
- 全程 **无 V8 FatalError、无脚本异常、无重新授权**。

详细报告见 [`../../reports/phase-2a-node-media-projection.md`](../../reports/phase-2a-node-media-projection.md)（Phase 2A.1 补测见该报告 §12）。

## Phase 2A.1 补测结论（2026-12-27，同一 MuMu 环境）

| 测试 | 脚本 | 结果 | 判定 |
|---|---|---|---|
| A 无 root 截图 | `no-root-capture.node.js` | `shellApiCalls=0`、`rootApiCalls=0`，单次授权，`openQuickSettings/back` 触发 5 帧全部 720×1280、复读 PASS | **PASS** |
| B 用户拒绝授权 | `deny-capture.node.js` | 只点 `button2/取消`；Promise reject 为 `ScreenCaptureRequestError: code = 0`；未取得 capturer；弹窗关闭；MCP 正常 `finished` | **PASS** |
| C 授权超时与资源清理 | `timeout-cleanup.node.js` | 2500ms 超时内不点击；轮询停止、定时器 0、活动句柄 0；但请求保持 pending，MCP `engines.run_file` 25s 后仍 `status=running`，人工 adb `keyevent 4` 关闭弹窗后请求 reject、引擎退出 | **FAIL（部分通过）** |
| D 60 帧连续稳定性 | `stability-60-frames.node.js` | 单次授权 60/60 帧 PASS、0 超时、`capturer.stop()` 成功；每帧均 `readImageSync` 复读并立即覆盖同一临时 PNG；详见 `results/stability-60-frames.result.json` | **PASS** |
| E 停止后重新申请 | `reauthorize-after-stop.node.js` | 会话 1 读 3 帧并 stop；约 600ms 后会话 2 再次弹出授权框、自动点击成功、取得不同 capturer、读 2 帧并 stop | **PASS** |

**重要限制**：测试 C 表明，在当前 Bot.js 1.0.4 中，若 `requestScreenCapture` 已发起但授权弹窗长期未决，脚本本身可以结束轮询和定时器，但 Node 引擎会因挂起的 Promise 保持 `running`，必须人工关闭系统授权弹窗后才会 reject 并退出。不要用 `engines.stopAll()` 清理；不要在不允许点击的情况下强行制造悬空授权请求后无人处理。

## 文件说明

| 文件 | 作用 | 是否触碰正式代码 |
|---|---|---|
| `inspect.node.js` | 只读调查 Node 环境中 `media_projection` / `accessibility` / `device` / `shell` / `$autojs` 等真实 API 与导出 | 否 |
| `accessibility-monitor.node.js` | 只读观察无障碍窗口列表、事件流、`nextEventOrNull` 超时行为、`UiSelector.firstOrNull()` 返回值 | 否 |
| `dialog-probe.node.js` | 授权弹窗显示期间的只读选择器探针（诊断 `UiObject.id` 短 id 问题） | 否 |
| `request-capture.node.js` | **核心实验**：单次发起授权 + 异步轮询识别/自动点击 + 5 帧捕获 + 独立复读校验 | 否 |
| `capture-result.node.js` | 独立校验结果：只用 `image.readImageSync()` 复读 `capture-*.png`，检查尺寸/字节/像素采样/哈希去重 | 否 |
| `no-root-capture.node.js` | Phase 2A.1 测试 A：不调用 shell/root，无障碍 `openQuickSettings/back` 触发画面变化，单次授权读 5 帧并复读 | 否 |
| `deny-capture.node.js` | Phase 2A.1 测试 B：严格识别授权弹窗后只点“取消”，验证 Promise reject、错误类型、无 capturer、弹窗关闭、引擎收尾 | 否 |
| `timeout-cleanup.node.js` | Phase 2A.1 测试 C：短超时观察轮询/定时器/请求/残留弹窗；**故意不点击**，残留弹窗需人工关闭（见 `results/timeout-cleanup.host-observation.json`） | 否 |
| `stability-60-frames.node.js` | Phase 2A.1 测试 D：单次授权连续 60 帧，逐帧写/复读临时 PNG 后覆盖，统计耗时与内存，不保留 Image 引用，最后 stop | 否 |
| `reauthorize-after-stop.node.js` | Phase 2A.1 测试 E：会话 1 授权读 3 帧并 stop，会话 2 再次申请、识别/点击弹窗、取得新 capturer 读 2 帧并 stop | 否 |
| `results/*.json`、`results/*.log`、`results/*.xml` | 真实设备运行证据（含 Phase 2A 两轮实验、原始 uiautomator XML、Phase 2A.1 A–E 结果；`timeout-cleanup.host-observation.json` 为测试 C 宿主机侧观测） | — |
| `results/capture-*.png` | 5 帧真实截图。**仅本地验证用，已被本目录 `.gitignore` 排除，不上传仓库**（可能包含设备界面信息） | — |

## 关键实测发现（写 Phase 2B 前必须知道）

1. **Bot.js Node 侧 `UiObject.id` 是短 id**：实际返回 `dialog_title` / `button1` / `button2`，
   不是 uiautomator XML 里的 `com.android.systemui:id/dialog_title` / `android:id/button1`。
   用完整 resource-id 调 `acc.select({ id: ... })` 不会命中（第一轮实验就栽在这里）。
2. **`UiSelector.firstOrNull()` / `all()` / `UiObject.click()` 在 Node 侧返回 Promise**，必须 `await`；
   不 `await` 的 Promise 恒为 truthy，会产生假阳性匹配。
3. **旧 Phase 0 的 V8 FatalError 本次未复现**：按当前源码签名 `<options> = { orientation: AUTO }`
   调用 `requestScreenCapture(options)`，两轮实验（共 2 次调用）均未崩溃。
   历史崩溃记录保留，但尚不能宣称根因已完全定位。
4. 系统授权窗口精确身份（Android 12，720×1280 竖屏）：
   - 包名：`com.android.systemui`
   - Activity：`com.android.systemui.media.MediaProjectionPermissionActivity`
   - 标题：`dialog_title`，文本 `要开始使用Bot.js录制或投射内容吗？`
   - 确认按钮：`button1`，文本 `立即开始`，`clickable=true`，bounds `[486,783][646,879]`
   - 取消按钮：`button2`，文本 `取消`，bounds `[358,783][486,879]`（与确认按钮同一水平行）
5. `media_projection.requestScreenCapture()` 内部会调用
   `$autojs.__internals.scriptService.setForeground(true)` 并启动
   `ScreenCaptureRequester`；Android 10+ 要求 Bot.js 在前台，截图期间需保持前台服务。

## 自动点击安全约束（已实现）

`request-capture.node.js` 只有在以下条件**全部满足**时才点击：

1. `currentPackage === com.android.systemui`
2. `currentActivity` 匹配 `MediaProjectionPermissionActivity`
3. 标题节点 `text` 匹配授权问句，且 `packageName=com.android.systemui`、短 `id=dialog_title`、`className=android.widget.TextView`
4. 确认按钮 `text` 匹配 `立即开始` 等，`clickable=true`、`enabled=true`、短 `id=button1`、`className=android.widget.Button`
5. 确认按钮 `boundsInScreen` 在屏幕范围内且非空
6. 取消按钮存在且为 `systemui`、短 `id=button2`、文本 `取消`，与确认按钮同一水平行
7. 全流程**最多点击一次**；任一约束不满足则跳过点击并记录原因

## 在设备上运行（MCP `engines.run_file`）

设备项目根：`/storage/emulated/0/botjs/mcp/MiniGameBot`
实验目录：`/storage/emulated/0/botjs/mcp/MiniGameBot/experiments/node-media-projection`

```powershell
. D:\botjs\verify\mcp.ps1
$s = Mcp-Init -ClientName 'probe'
$dst = '/storage/emulated/0/botjs/mcp/MiniGameBot/experiments/node-media-projection'

# 1) 只读 API 调查
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/inspect.node.js"; timeoutMs=30000 } -TimeoutSec 60

# 2) 只读无障碍观察（不会截图，不会点击）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/accessibility-monitor.node.js"; timeoutMs=25000 } -TimeoutSec 50

# 3) 核心实验：仅调用一次 requestScreenCapture；成功后自动点击授权并读取 5 帧
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/request-capture.node.js"; timeoutMs=90000 } -TimeoutSec 130

# 4) 独立校验 5 张 PNG（只读，不截图）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/capture-result.node.js"; timeoutMs=30000 } -TimeoutSec 60

# 5) Phase 2A.1 测试 A：无 root 授权 + 5 帧（约 4.4s）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/no-root-capture.node.js"; timeoutMs=30000 } -TimeoutSec 60

# 6) Phase 2A.1 测试 B：拒绝授权（约 3.1s）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/deny-capture.node.js"; timeoutMs=25000 } -TimeoutSec 60

# 7) Phase 2A.1 测试 C：超时观察（脚本约 4.2s 结束主流程；MCP 会因请求未决保持 running，需人工 adb keyevent 4 关闭残留授权弹窗）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/timeout-cleanup.node.js"; timeoutMs=25000 } -TimeoutSec 60

# 8) Phase 2A.1 测试 D：60 帧连续（约 23s）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/stability-60-frames.node.js"; timeoutMs=60000 } -TimeoutSec 100

# 9) Phase 2A.1 测试 E：停止后重新申请（约 6.5s）
Mcp-Tool $s -Name 'engines' -Arguments @{ op='run_file'; path="$dst/reauthorize-after-stop.node.js"; timeoutMs=30000 } -TimeoutSec 60
```

运行后从设备拉回 `results/` 下的 JSON / 日志（PNG 仅拉回本地验证，不入库）：

```powershell
adb -s 127.0.0.1:16384 pull "$dst/results/request-capture.result.json" D:\MiniGameBot\experiments\node-media-projection\results\
adb -s 127.0.0.1:16384 pull "$dst/results/capture-result.result.json" D:\MiniGameBot\experiments\node-media-projection\results\
```

## 已知限制与未验证项（NOT TESTED）

- 仅验证 **MuMu 模拟器 / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / 中文系统弹窗**；
- 横屏/旋转切换、其他 Android 版本或 OEM 弹窗差异、英文弹窗、VMOS、云手机：**NOT TESTED**；
- 锁屏/熄屏、Bot.js 退到后台、其他 App 前台时的授权与截图：**NOT TESTED**；
- 授权超时且弹窗未处理时，Node 引擎无法自行退出：**已知限制（Phase 2A.1 测试 C FAIL，详见报告 §12.5）**，正式 Provider 需要显式设计处理；
- 超过 60 帧的长时间稳定性、Android 原生内存/句柄泄漏、测试 D 结束时 V8 对象残留计数（576）是否构成泄漏：**NOT TESTED / 仅初步指标**；
- 本目录实验代码不接入正式 `main.node.js`，不开发 Rhino，不进入 Phase 2B。