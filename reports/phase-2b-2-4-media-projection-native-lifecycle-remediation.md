# Phase 2B.2.4 — MediaProjection Native Lifecycle Remediation Package

- 日期：2026-12-28
- 仓库：`D:\MiniGameBot`
- 目标对象：Bot.js 1.0.4（Android 12 / MuMu 模拟器 / Node.js v16.14.0 / 720×1280 竖屏 / 15 FPS）
- 阶段性质：**上游缺陷报告与修复需求准备**；复核既有证据并整理成可交给 Bot.js 官方维护方的材料，不修复代码、不做设备实验。
- 当前门禁：Phase 2B.2 资源管理 **BLOCKED**；Phase 2C **NOT APPROVED**；正式 Screen Provider 不接入 `main.node.js`；D1 Accessibility Screenshot 路线保持暂停，等待 Bot.js 官方回复。

## 标记约定

- **【事实】**：已存在于仓库历史报告、原始 JSON 或只读设备快照中，可直接复核。
- **【推断】**：由已验证的代码路径或设备现象推导，尚未单独实验验证。
- **【建议】**：给 Bot.js 维护方的修复需求或验收建议，不代表已经实现或验证。
- **【未确认】**：当前证据不足，不能作为结论。

---

## 1. 问题摘要

Bot.js 1.0.4 的 MediaProjection 截图链存在**两个彼此独立的生命周期问题**，均会影响 MiniGameBot 的截图资源管理，且不能互相替代修复：

1. **缺陷 A：`VirtualDisplay` 未被正确保存和释放。**
   - **【事实】** `NativeMediaProjection.initVirtualDisplay()` 调用 `MediaProjection.createVirtualDisplay("org.autojs.screen_capture", ...)` 后没有保存返回值；`virtualDisplay` 字段从未被写入非空值；`stop()` 中的 `VirtualDisplay.release()` 被 `if (virtualDisplay != null)` 判空保护跳过。
   - **【事实】** 历史真机审计中，每个有效 Provider 会话都会新增 1 个 `org.autojs.screen_capture` VirtualDisplay/DisplayDeviceInfo 条目；`stop()` 回到 IDLE、Provider 引用清空、脚本自然退出后的 0/5/30 秒仍保留。
   - **【推断】** 重复创建截图会话会持续累积系统虚拟显示条目，存在系统资源累积风险；**不能声称已经证明 AndroidRuntime 崩溃由该累积直接导致**。

2. **缺陷 B：`ScreenCapturer.nextImage()` 等待期间没有可靠的取消、拒绝或超时机制。**
   - **【事实】** `nextImage()` 只创建 `new Promise((resolve) => ...)`，没有 reject、取消或超时入口；listener 只有在 `image_available` 事件触发并取到图像时才移除自身并取消 `$autojs.keepRunning()` token。
   - **【事实】** `ScreenCapturer.stop()` 不清除 `image_available` 上的 pending listener、不取消 keepRunning token、不 settle 等待中的 Promise；等待期间调用 `stop()` 后底层 `nextImage()` 保持 pending，Node 脚本引擎不自行退出。
   - **【事实】** Phase 2B.2.1 的 T5 pending 对照中，1s/5s/30s 三个观测点 `nextImageSettledAfterStopCount` 均为 0；脚本结束后 MCP 仍返回 `running`，最终由宿主定向回收测试执行并单独记录。

**整体判断：** **【事实】** 现有证据将主要问题定位在 Bot.js 的 `ScreenCapturer` / `NativeMediaProjection` 实现，而不是 MiniGameBot Provider 持续持有旧 capturer；Phase 2B.2 资源管理因此保持 BLOCKED。

---

## 2. Bot.js 版本与 APK 身份

| 项目 | 值 | 依据 |
|---|---|---|
| 包名 / versionName / versionCode | `org.botjs.app` / `1.0.4` / `10004` | APK 只读审计与只读设备快照 |
| APK 大小 | `199,859,307` bytes | 同上 |
| APK SHA-256 | `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | 本地拉取副本与设备 `sha256sum` 一致 |
| `assets/v8/built_in_modules/media_projection.js` | `14,744` bytes；SHA-256 `cc43716e86109658b9265c1250a7ccfa5ad7a6a1d092c5056dd31aa64b96eebe` | `static_audit_1.0.4.json` |
| `classes6.dex` | SHA-256 `8fd27a1b6b6547d6a682d191eea687754444a40589dfb17bc2189e5f94e0df04` | 同上 |
| 类型声明 `libautojs9.d.ts` | SHA-256 `fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab`；`media_projection` 模块位于第 9819–10050 行 | 同上 |
| `api_index.json` | SHA-256 `e41bf587424d7721a66bdb149a86b64eeeee07d7fe641a1c2d7d95b370d5e916` | 同上 |
| 目标 Native 类 | `Lorg/autojs/autojspro/v8/api/media/NativeMediaProjection;`（`classes6.dex`） | DEX 静态审计 |

**【事实】** 上述 APK 哈希与 Phase 2B.2.3.5 只读审计中的设备 APK 身份一致；本阶段未重新安装、覆盖或修改 Bot.js APK。

---

## 3. 缺陷 A 的代码与 DEX 证据

### 3.1 JS 层调用链

**【事实】** `media_projection.js` 中：

- `ScreenCapturer.initVirtualDisplay()`（第 278–284 行）调用 `this.mediaProjection.initVirtualDisplay(width, height, densityDpi, virtualDisplayFlags, format, maxImages)`。
- `ScreenCapturer.refreshVirtualDisplay()`（第 272–277 行）同样调用上述 native 方法。
- `ScreenCapturer.stop()`（第 261–271 行）只执行：

```js
stop() {
    process.removeListener('exit', this.onExit);
    if (this._imageData) {
        this.mediaProjection.releaseImage(this._imageData);
    }
    this._imageData = undefined;
    this.mediaProjection.stop();
    this._image?.recycle();
    this._image = undefined;
}
```

**【事实】** JS 层没有直接保存或释放 `VirtualDisplay`；唯一的释放入口是 `this.mediaProjection.stop()`。类型声明中也没有 `releaseVirtualDisplay()`、`dispose()` 等公开 API。

### 3.2 Native 层字节码

**【事实】** `classes6.dex` 的 `NativeMediaProjection` 具有字段 `private virtualDisplay Landroid/hardware/display/VirtualDisplay;`。

`initVirtualDisplay(I I I I I I)Z` 在偏移 `62` 调用：

```text
invoke-virtual/range {v2 ... v10}, Landroid/media/projection/MediaProjection;->createVirtualDisplay(Ljava/lang/String; I I I I Landroid/view/Surface; Landroid/hardware/display/VirtualDisplay$Callback; Landroid/os/Handler;)Landroid/hardware/display/VirtualDisplay;
```

随后直接：

```text
offset 68: const/4 v11, 1
offset 70: return v11
```

**【事实】** 该调用后没有 `move-result-object`，也没有 `iput-object ... virtualDisplay`；原始字节码片段记录为 `74 09 83 00 02 00 12 1b 0f 0b`（code offset 62）。

**【事实】** 全类扫描 `virtualDisplay` 字段引用：

- `ensureState()`、`initVirtualDisplay()`、`refreshVirtualDisplay()`、`stop()` 各有一处 `iget-object` 读取；
- 只有 `stop()` 偏移 `88` 有一处 `iput-object` 写入，写入的是 `null`（`const/4 v0, 0`）；
- `non_null_virtualDisplay_writes` 为空数组；
- 唯一 `VirtualDisplay.release()` 指令位于 `stop()` 偏移 `82`，在偏移 `74` 读取 `virtualDisplay` 之后，由偏移 `78` 的 `if-eqz v1, +005h` 判空保护。

**【事实】** `stop()` 实际执行顺序包含：清空监听、释放 latestImage、关闭 `ImageReader`、尝试 `VirtualDisplay.release()`、清空 `virtualDisplay`、调用 `MediaProjection.stop()`；同时静态审计显示 `createVirtualDisplay` 的 callback/handler 实参为 `const/4 v9, 0`、`const/4 v10, 0`，全类未出现 `MediaProjection.registerCallback`。

### 3.3 实际行为与预期行为差异

| 项目 | 预期行为（【建议】） | 当前行为（【事实】） |
|---|---|---|
| 保存 VirtualDisplay | 将 `createVirtualDisplay()` 返回值保存到 `virtualDisplay` 字段 | 返回值被丢弃，字段保持 `null` |
| 停止时释放 | `stop()` 对非空 `virtualDisplay` 调用 `release()` 并清空引用 | 字段恒为 `null`，`if-eqz` 跳过 `release()`，释放为不可达代码 |
| 方向刷新 | 释放旧 VirtualDisplay 后再创建新对象 | `initVirtualDisplay()` / `refreshVirtualDisplay()` 可能再次调用创建；**【未确认】** 旋屏真机行为未测 |
| 系统级回调 | 视设计在 `MediaProjection.Callback#onStop` 等路径处理生命周期 | **【事实】** 未发现 `registerCallback` 指令；**【未确认】** 框架侧是否有其他清理路径未验证 |

---

## 4. 缺陷 B 的代码与 DEX 证据

### 4.1 `nextImage()` 实现

**【事实】** `media_projection.js` 第 216–234 行：

```js
nextImage() {
    return __awaiter(this, void 0, void 0, function* () {
        if (this._imageOutdated) {
            return this.latestImage();
        }
        const id = $autojs.keepRunning();
        return new Promise((resolve) => {
            const listener = () => {
                const img = this.latestImageOrNull();
                if (img != null) {
                    this.removeListener('image_available', listener);
                    $autojs.cancelKeepRunning(id);
                    resolve(img);
                }
            };
            this.on('image_available', listener);
        });
    });
}
```

**【事实】** 该 Promise 的 executor 只有 `resolve` 参数，没有 `reject`、取消入口或超时逻辑；`removeListener` 和 `cancelKeepRunning(id)` 只在 listener 收到图像并进入 `if (img != null)` 后执行。

### 4.2 `stop()` 与 pending Promise 的联动缺口

- **【事实】** `ScreenCapturer.stop()` 不保存、不枚举、不 reject 任何 pending 的 `nextImage()` 等待者。
- **【事实】** `stop()` 不调用 `removeAllListeners()`、不发射 `image_available`、不调用 `$autojs.cancelKeepRunning()`。
- **【事实】** 类型声明中 `ScreenCapturer` 公开成员只有 `latestImage`、`latestImageOrNull`、`nextImage`、`awaitForImageAvailable`、`stop`；模块内检索 `cancelNextImage`、`cancelWait`、`abort`、`AbortSignal`、`releaseVirtualDisplay`、`dispose`、`close` 均为不存在。
- **【事实】** 因此，若 `nextImage()` 在 `stop()` 前已进入等待且没有新图像事件，底层 Promise 不会 settle，`$autojs.keepRunning()` token 保留，Node 引擎保持 `running`。
- **【事实】** 停止后才调用 `nextImage()` 且 `_imageOutdated === true` 的窄路径可能抛 `ImageUnavailableError`；这不覆盖“已经挂在等待中”的 Promise。
- **【推断】** 同一实现中 `awaitForImageAvailable()` 使用的 `Deferred` 在首帧前 stop 时也可能没有 reject 路径；该子项本阶段未做独立设备实验。

### 4.3 对调用方、脚本引擎与资源释放的影响

- **【事实】** Provider 可以把 `stop()` 返回为 `IDLE` 并清空自身 `session`/`capturer` 引用，但底层 `nextImage()` 仍未结束。
- **【事实】** `t5_pending_control` 中 `consumeNextFrame()` 以 `SCREEN_SESSION_CHANGED` 拒绝，并诚实记录 `underlyingNextImagePending: true`；`handler` 从未执行、未交付帧。
- **【推断】** 等待期间闭包仍引用 `session`/`capturer`，且 keep-running 状态未取消；即使 Provider 外部引用清空，也不能仅靠 Provider 状态回到 `IDLE` 让脚本自然退出。

---

## 5. Phase 2B.2.1 的真实设备行为证据

### 5.1 干净基线

- **【事实】** `baseline_initial`：系统刚重启约 17 分钟，`org.autojs.screen_capture` 条目 **0**；`dumpsys display` 仅有内置 Display `0`；`engines.list count=0`。
- **【事实】** `baseline_after_process_crash`：脚本进程崩溃重启后，PID `14790`，`org.autojs.screen_capture` 条目 **0**，Display ID 仅 `0`。

### 5.2 单次会话

| 证据 | pre 条目 / ID | ACTIVE 后条目 | 退出后 0/5/30 秒 | 新增 Display ID |
|---|---|---|---|---|
| `single_run3` | 3 / `0,7,8,9` | 4 | 4 / `0,7..10` 保持 | `10` |
| `single_run4` | 4 / `0,7..10` | 5 | 5 / `0,7..11` 保持 | `11` |
| `single_run5` | 5 / `0,7..11` | 6 | 6 / `0,7..12` 保持 | `12` |

- **【事实】** 三轮 `provider.stop()` 后状态均为 `IDLE`、`hasCapturer=false`、`sessionId=null`，Provider 诊断 `activeCapturerSessionCount=0`；每轮在引擎自然退出后 0/5/30 秒显示条目仍保留。

### 5.3 多会话（最终 10 轮）

| checkpoint | 条目数 | Display ID |
|---|---|---|
| pre | 0 | `0` |
| cycle 1 after_stop | 1 | `0,40` |
| cycle 2 after_stop | 2 | `0,40,41` |
| cycle 3–9 after_stop | 3→9 | `0,40..48` |
| cycle 10 after_stop | 10 | `0,40..49` |
| post_exit 0s / 5s / 30s | 10 / 10 / 10 | `0,40..49` 保持 |

- **【事实】** `wave10_session`：`cyclesOk=10/10`、10 个唯一 session、`capturerReuseCount=0`、`summary.pass=true`、MCP `finished`、`manualStopUsed=false`、退出时 `enginesList count=0`。
- **【事实】** 该轮因进程崩溃后脚本侧无障碍代理失效，系统权限弹窗由宿主 ADB 仅作确认兜底（`host_dialog_assist.log.jsonl` 记录 10 次点击，坐标 `566,831`）；Provider 未被修改，仍真实经过授权、取帧、`stop()`。
- **【事实】** 历史 `multi_session` 两次尝试分别完成 9/19、16/19 轮，后续因权限窗口状态/无障碍代理异常阻塞；不能声称同一受控进程 19 轮全部 PASS，但每次成功会话均使显示条目 `+1`，`stop()` 与退出后不释放。

### 5.4 T5 正常对照与 pending 专项

| 证据 | 关键结果 |
|---|---|
| `t5_normal_control` | `nextImage()` 在 `stop()` 前已 settle；脚本 `summary.pass=true`；MCP `finished`、引擎自然退出；显示条目仍 `15→16`（新增 Display `22`），0/5 秒保留 |
| `t5_pending_control` | 同一 tick 启动 `consumeNextFrame()` 与 `stop()`；`stop()` 返回 `ok=true, state=IDLE`；1s/5s/30s `nextImageSettledAfterStopCount=0`，底层 `nextImage()` 未 settle；显示条目 `10→11`（新增 Display `50`）；脚本写出结果但 MCP `run_file` 45 秒仍 `status=running`，`enginesListAfterJob.count=1`，宿主随后定向 `engines op=stop executionId=4` 回收（`manualStopUsed=true`），回收后 0/5/30 秒条目仍为 11 |

- **【事实】** `t5_pending_control` 的 `summary.pass=true` 仅表示脚本对可观测 Provider 状态和门禁检查全部通过，**不表示底层等待已取消**；`underlyingNextImagePendingAtReject=true`、`nextImageSettledAfterStopCount=0` 是明确记录。

### 5.5 进程崩溃基线的边界

- **【事实】** 累计到 32 个虚拟显示条目后，`org.botjs.app:script`（PID `2165`）于 `11:39:19` 发生 AndroidRuntime `NullPointerException`（`SurfaceControl ... mNativeObject is null`，栈位于 `InsetsController` / `ViewRootImpl`）；进程死亡后 `org.autojs.screen_capture` 条目从 32 一次性变为 **0**。
- **【推断】** 条目并非永久残留，而是与脚本进程/MediaProjection 生命周期绑定；正常 `stop()`/引擎退出不释放，只有进程死亡后由系统清理。
- **【未确认】** 该 AndroidRuntime 崩溃是否由 VirtualDisplay 累积直接触发，现有证据不足以建立因果；不能把杀进程或崩溃当作修复方案。

---

## 6. 复现条件与实际影响

### 6.1 复现条件（本阶段仅记录，不再执行）

- 环境：MuMu 模拟器 / Android 12 / SDK 32 / 720×1280 竖屏 / 15 FPS / Bot.js `1.0.4` / Node.js `v16.14.0`。
- 授权方式：`media_projection.requestScreenCapture()` 经系统 MediaProjection 授权成功后创建新的 `ScreenCapturer` 与 `NativeMediaProjection`。
- 缺陷 A：任意一次有效会话完成 `requestScreenCapture()` 后，观察 `dumpsys display` 的 `DisplayDeviceInfo{"org.autojs.screen_capture"` 条目数与逻辑 Display ID；执行 `provider.stop()`、等待引擎退出后再观察 0/5/30 秒。
- 缺陷 B：调用 `nextImage()`（或通过 Provider `consumeNextFrame()` 进入等待）后，在无新图像到达的同一 tick 调用 `stop()`；观察底层 `nextImage()` 是否 settle、脚本引擎是否退出。
- 历史复现由 `tests/screen_provider/resource_audit/` 中的脚本与宿主机记录完成；本阶段不启动新的会话或权限弹窗。

### 6.2 实际影响

- **【事实】** 每次成功会话产生 1 个新的 `org.autojs.screen_capture` 显示条目；Provider 回到 IDLE 与引擎退出后 0/5/30 秒均不释放。
- **【事实】** `nextImage()` pending 时调用 `stop()`，Provider 可回到 IDLE，但底层等待 30 秒仍未 settle，脚本引擎保持 `running`，需要宿主人工定向回收。
- **【推断】** 这会使 MiniGameBot 无法满足“截图会话结束后正常回收系统资源、脚本引擎可自然退出”的资源管理门禁；因此 Phase 2B.2 维持 BLOCKED，Phase 2C 不能启动。
- **【推断】** 长期高频/多会话运行可能持续累积系统显示条目，并可能增加系统资源压力；但本轮没有做长时稳定性实验，不能给出泄漏速率或崩溃阈值。

---

## 7. 维护方预期修复行为

> 以下均为 **【建议】**，不是对当前实现的描述；修复 A 与修复 B 必须分别完成并分别验收。

### 7.1 缺陷 A（Native `VirtualDisplay` 持有与释放）

1. **保存返回值**：`NativeMediaProjection.initVirtualDisplay()` 调用 `MediaProjection.createVirtualDisplay(...)` 后，应将返回的 `VirtualDisplay` 对象保存到 `virtualDisplay` 字段，并处理返回 `null` 的失败情况。
2. **可靠释放**：`NativeMediaProjection.stop()` 在字段非空时必须调用 `VirtualDisplay.release()`，释放后清空字段；确保重复 `stop()` 幂等、不重复释放、不抛空指针。
3. **方向刷新路径**：`refreshVirtualDisplay()` / `initVirtualDisplay()` 再次执行时，应先释放旧 `VirtualDisplay` 再创建新的，避免方向变化产生额外未释放对象。
4. **生命周期覆盖**：检查 `MediaProjection.Callback#onStop`、系统取消授权、Activity 销毁或异常路径是否应触发同一释放逻辑；至少保证所有可到达的结束路径最终执行 release。
5. **可观测性**：建议提供可验证的释放结果或明确契约，让调用方能够区分“已停止采集”与“VirtualDisplay 已释放”，而不是仅以 JS `stop()` 返回作为资源已清理的依据。

### 7.2 缺陷 B（`nextImage()` 等待取消与清理）

1. **跟踪 pending 等待**：`ScreenCapturer` 应保存所有 pending `nextImage()` 的 listener、resolve/reject 函数及 `$autojs.keepRunning()` token。
2. **stop() 联动**：调用 `stop()` 时，移除 pending 的 `image_available` listener，取消对应 keep-running token，并按明确契约 settle 所有 pending Promise；建议以文档化错误 code/message **reject**，而不是继续 pending。
3. **停止后调用**：已停止状态再调用 `nextImage()` 应立即以明确错误失败，不注册永久 listener。
4. **幂等与并发**：多次 `stop()`、重复等待、等待前已有缓存图像、`_imageOutdated` 分支和 `awaitForImageAvailable()` 等路径均应有确定的结束语义，不能遗留监听器或 keep-running 状态。
5. **不能互相替代**：修复 B 只解决等待/引擎退出与监听清理，**不能**自动释放已经泄漏的 VirtualDisplay；修复 A 只保存并释放原生对象，**不能**自动 settle pending `nextImage()`。

---

## 8. 修复后的验收标准（需求，本阶段不执行）

维护方发布修复版本后，建议在相同环境和更广覆盖下重新验证：

1. **缺陷 A 正常路径**：连续创建、停止多次截图会话后，`org.autojs.screen_capture` 条目数与 Display ID 不再随会话数单调增加；单次会话 stop 后、引擎退出后 0/5/30 秒不残留新条目。
2. **缺陷 A 多会话路径**：同一进程连续 10 次有效会话全部成功，`requestScreenCapture()` 每次产生新 capturer，但结束后 VirtualDisplay 数量回到稳定基线；可另测方向刷新不产生额外条目。
3. **缺陷 B pending 路径**：`nextImage()` 等待期间调用 `stop()`，底层 Promise 在约定时间内 reject/settle，不出现永久 pending；没有遗留 `image_available` listener 或 keep-running token。
4. **缺陷 B 正常路径**：先收到图像再 stop 时，图像正常交付，stop 后无残留等待，脚本自然退出。
5. **自然退出**：正常、异常、拒绝授权、调用方超时、pending 中 stop 等路径均自然退出，MCP 作业结束、`engines.list` 回到预期状态。
6. **清理边界**：不得以 `engines.stop()`、`engines.stopAll()`、`process.exit()`、杀进程或重启 Android 作为正常清理机制。
7. **回归与文档**：修复版本需给出变更说明、风险、已覆盖的 Android 版本/设备及未验证项；建议同时补充 `nextImage()`/`stop()` 的取消契约文档。

---

## 9. 当前无法确认的事项

- **【未确认】** `VirtualDisplay.release()` 在正确保存返回值后，Android 12 / DisplayManager 是否会立即移除 `DisplayDeviceInfo` 条目，以及最长需要多久；由于当前 release 不可达，未做真机验证。
- **【未确认】** `MediaProjection.stop()` 单独是否存在延迟超过 30 秒的异步清理；历史仅观察到 0/5/30 秒和进程生命周期范围，未做长时观察。
- **【未确认】** 进程崩溃与 VirtualDisplay 累积之间是否存在直接因果关系；不能把崩溃当作泄漏后果的已证结论。
- **【未确认】** RSS 增长与原生内存泄漏的关系；历史 RSS 随 GC/JIT 波动，不能只凭 RSS 判定内存泄漏。
- **【未确认】** 方向刷新（旋屏）、重复 `refreshVirtualDisplay()`、`ensureState()` 路径的实际设备行为；目前只有静态代码证据。
- **【未确认】** `awaitForImageAvailable()` 的 `Deferred` 在首帧前 stop 时是否永久 pending；本阶段仅作静态观察，未单独实验。
- **【未确认】** 其他 Android 版本、其他设备、云手机/VMOS、其他 Bot.js 版本或构建是否存在相同/不同行为。
- **【未确认】** `MediaProjection.Callback` 未注册的实际影响；这属于静态缺失，不能替代系统框架行为验证。
- **【限制】** 静态审计覆盖已验证 APK 的 `media_projection.js`、类型声明和 `classes6.dex` 目标类；未对其他 DEX/加密载荷做完整反编译。该限制不影响已定位的 `NativeMediaProjection` 与 `ScreenCapturer` 代码证据。

---

## 10. 对 MiniGameBot 的影响与临时状态

- **【事实】** 本阶段只新增报告与上游报告目录 README，未修改 `platform/screen-provider.js`、`main.node.js`、`platform/device.js`；未修改 Bot.js APK/Manifest/XML/DEX；未重打包、重签名、安装或覆盖 APK。
- **【事实】** 本阶段未调用 MediaProjection / ScreenCapturer / MCP，未启动任何设备会话，未新增 VirtualDisplay，未执行 `engines.stopAll()` 或 `process.exit()`。
- **【事实】** 本阶段只复核仓库既有证据与只读设备快照；不执行新的设备实验。
- **【事实】** 当前历史只读设备快照（`readonly_device_state.json`，2026-12-28 12:50:05 +08:00）仍可见 11 个 `org.autojs.screen_capture` 条目（Display ID `40..50`），与之前审计留下的状态一致；本阶段不清理、不重启。
- **【状态】** Phase 2B.2 资源管理：**BLOCKED**，原因包括缺陷 A 与缺陷 B 尚未由上游修复。
- **【状态】** Phase 2C：**NOT APPROVED**；正式 Screen Provider 不接入 `main.node.js`。
- **【状态】** D1 Accessibility Screenshot：**暂停，等待 Bot.js 官方回复**；已确认的 APK 截图能力声明缺失（根因 A / CONFIRMED）不通过修改 APK 或重试截图来绕过。
- **【建议】** 下一步将本报告提交 Bot.js 官方维护方；待上游发布修复版本后，按新的任务书重新进行只读核验与设备验收，当前不在 MiniGameBot 内添加临时 hack 绕过原生生命周期问题。

---

## 11. 证据索引

以下路径均相对仓库根 `D:\MiniGameBot`：

- 历史审计报告：
  - `reports/phase-2b-2-1-resource-lifecycle-audit.md`
  - `reports/phase-2b-2-2-botjs-native-lifecycle.md`
- 静态与只读设备证据：
  - `tests/screen_provider/native_lifecycle_audit/evidence/static_audit_1.0.4.json`
  - `tests/screen_provider/native_lifecycle_audit/evidence/static_audit_1.0.4.log`
  - `tests/screen_provider/native_lifecycle_audit/evidence/readonly_device_state.json`
  - `tests/screen_provider/native_lifecycle_audit/audit_botjs_apk.py`
  - `tests/screen_provider/native_lifecycle_audit/collect_readonly_device_state.ps1`
- 真机资源生命周期证据：
  - `tests/screen_provider/resource_audit/evidence/baseline_initial/`
  - `tests/screen_provider/resource_audit/evidence/baseline_after_process_crash/`（含 `crash_buffer_2165.txt`、`dumpsys_display_full.txt`）
  - `tests/screen_provider/resource_audit/evidence/single_run3/`、`single_run4/`、`single_run5/`
  - `tests/screen_provider/resource_audit/evidence/wave10_session/`
  - `tests/screen_provider/resource_audit/evidence/t5_normal_control/`
  - `tests/screen_provider/resource_audit/evidence/t5_pending_control/`（含 `manual_recovery.json`）
- 上游报告材料目录：`tests/screen_provider/native_lifecycle_audit/upstream_report/README.md`