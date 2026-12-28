# Phase 2B.2.2 — Bot.js 1.0.4 原生生命周期实现调查报告

- 日期：2026-12-28
- 调查性质：**只读调查**（未修改 `platform/screen-provider.js`、`main.node.js`、Bot.js APK、MCP 配置；未接入 `main.node.js`；未进入 Phase 2C）
- 实测环境：MuMu 模拟器 / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4（versionCode 10004）/ Node.js v16.14.0
- 结论：**已定位到 Bot.js 1.0.4 的明确实现缺陷**；资源管理维持 **BLOCKED**，不进入 Phase 2C。

## 0. 结论摘要

1. **Bot.js 1.0.4 的 `NativeMediaProjection.initVirtualDisplay()` 调用了 `MediaProjection.createVirtualDisplay("org.autojs.screen_capture", ...)`，但没有把返回值保存到 `virtualDisplay` 字段。** 字段在整个类中只有读取（`iget-object`）和 `stop()` 中写入 `null` 的 `iput-object`，没有任何非空赋值；因此 `virtualDisplay` 始终为 `null`。
2. `NativeMediaProjection.stop()` 的字节码中**确实存在** `VirtualDisplay.release()` 调用，但它被 `if (virtualDisplay != null)` 判空保护；由于字段始终为 `null`，**`VirtualDisplay.release()` 是不可达代码，从未执行**。`stop()` 实际执行的是：清空监听、释放 latestImage、关闭 `ImageReader`、调用 `MediaProjection.stop()`、检查并标记 `stopped`；**不会释放实际创建的 VirtualDisplay**。
3. **`ScreenCapturer.nextImage()` 在等待期间没有取消机制**：它创建 `new Promise((resolve) => ...)`，只有 `image_available` 事件且取到图像时才 `resolve`，没有 `reject`、超时或取消接口；`stop()` 不清除该监听、不触发 `image_available`、也不 settle 该 Promise，且 `$autojs.keepRunning()` 的 token 未取消。因此必须明确记录：**“`nextImage()` 在等待期间无法由当前已验证 API 保证取消”**。这解释了 Phase 2B.2.1 的 T5 pending 与引擎不退出。
4. 版本核验：设备安装包 `org.botjs.app` 为 `versionName=1.0.4 / versionCode=10004`，`base.apk` 大小 199,859,307 字节，SHA256 `07E947D7AE2A22226842E316E29D9962AFD031A725EE211BD527DED74E974175`；与官方更新日志 `v1.0.4`（发布日期 2026-12-17）匹配。**本报告只使用该已安装 1.0.4 APK 的静态资源与字节码，没有拿其他版本源码冒充。**
5. 由于没有找到**有效**的公开释放 API（唯一公开入口 `stop()` 内部的 `VirtualDisplay.release()` 因上述缺陷不可达），按任务书“未找到可靠方法不猜测 API、不执行危险实验”的要求，**本阶段没有设计或执行新的设备采集实验**；历史 Phase 2B.2.1 的 3+ 次 `single_run` 已记录 0/5/30 秒保留证据。本次只做了一次只读设备状态快照：当前仍存在 11 个 `org.autojs.screen_capture` VirtualDisplay 条目（Display ID `40..50`，主显示 0 共 12 个 Display State），与静态结论一致。
6. 方案评估：**没有纯 Node.js 的“真正释放”修复**；纯 Node 只能做“长期复用单一 capturer（方案 B）”缓解。彻底修复需 Bot.js 侧方案 A（原生保存并释放 VirtualDisplay + JS 侧取消语义）；或由架构师评估方案 D 更换截图实现，其中 `accessibility.takeScreenshot(displayId = 0): Promise<Image>` 是 1.0.4 已在类型声明和 `accessibility.js` 中公开的只读候选事实，但本阶段未测试、未切换。

---

## 1. API 来源与版本证据

### 1.1 版本证据

| 项目 | 结果 | 证据来源 |
|---|---|---|
| 设备安装包 | `org.botjs.app` | `adb shell pm path org.botjs.app` |
| APK 路径 | `/data/app/~~grhHZGlcIL6DKAgN6cFMaQ==/org.botjs.app-oxMWFIesF4pTIpTcNk0PJA==/base.apk` | 同上 |
| versionName / versionCode | `1.0.4` / `10004` | `adb shell dumpsys package org.botjs.app` |
| firstInstallTime / lastUpdateTime | `2026-12-23 20:35:36` / 同左 | 同上 |
| APK 大小 / SHA256 | 199,859,307 bytes / `07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175` | 本地拉取副本计算 + 设备 `sha256sum` 一致 |
| 官方更新日志 | `v1.0.4` 发布日期 2026-12-17；新增“悬浮截图”“脚本录制”，修复“编辑器主题” | <https://docs.botdevhub.com/changelog/> |
| 官方 Node 文档入口 | `docs.botjs.org/nodejs/api/modules/`（APK 内置 `api_index.json` 指向） | APK `assets/docs/api_index.json` |
| 官方文档页状态 | `https://docs.botjs.org/nodejs/api/modules/media_projection.html` 可访问但返回为单页壳标题（未取得可读正文），因此行为结论以 **同版本 APK 内置声明与实现** 为主，不拿网页空白内容推断 | 抓取结果 |

> 说明：`base.apk` 只拉到本地临时分析目录 `D:\botjs\audit\org.botjs.app-1.0.4-base.apk`，**未提交仓库、未修改**。

### 1.2 本阶段静态分析来源与哈希

| APK 内资源 | 大小 | SHA256 |
|---|---:|---|
| `assets/v8/built_in_modules/media_projection.js` | 14,744 B | `cc43716e86109658b9265c1250a7ccfa5ad7a6a1d092c5056dd31aa64b96eebe` |
| `assets/flutter_assets/.../@autojs/types-pro9/libautojs9.d.ts` | 579,417 B | `fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab` |
| `assets/docs/api_index.json` | 18,232 B | `e41bf587424d7721a66bdb149a86b64eeeee07d7fe641a1c2d7d95b370d5e916` |
| `assets/v8/built_in_modules/accessibility.js`（方案 D 候选事实） | 42,450 B | `47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561` |
| `classes6.dex`（包含 `NativeMediaProjection`） | — | 由静态审计脚本记录在 `evidence/static_audit_1.0.4.json` |

静态审计脚本：`tests/screen_provider/native_lifecycle_audit/audit_botjs_apk.py`；本次运行输出：`tests/screen_provider/native_lifecycle_audit/evidence/static_audit_1.0.4.json`。脚本全部检查项为 `true`（包含 APK 哈希、资源哈希、DEX 字段引用、`createVirtualDisplay` 返回值丢弃、`stop()` 判空、`registerCallback` 缺失等）。

### 1.3 调用链与底层资源创建

已确认的 JS 调用链（`media_projection.js` 行号来自 APK 内置文件）：

```
require('media_projection')
  → requestScreenCapture(options)                         [media_projection.js:363-390]
      → mergedOptions.orientation 默认 Orientation.AUTO (=1)
      → new ScreenCaptureRequester().request(ctx, callback)
          ※ 权限请求包装类：APK 顶层 classes*.dex 中只找到该描述符字符串引用，
            未在顶层 dex 类定义表中定位到类本体；其内部实现按 UNKNOWN 处理。
      → 系统 MediaProjection 授权弹窗结果：
          RESULT_OK(-1) → ScreenCapturer.fromIntent(data, mergedOptions)
  → ScreenCapturer.fromIntent(data, options)
      → new ScreenCapturer(data, options)
          → this.mediaProjection = NativeMediaProjection.fromIntent(data)
              → MediaProjectionManager.getMediaProjection(-1, intent.clone())  [DEX fromIntent]
              → new NativeMediaProjection(mediaProjection)                     [DEX fromIntent]
          → this.mediaProjection.setHandler(sharedHandlerThread.handler)
          → this.mediaProjection.setImageAvailableListener($java.wrap(...))
          → 若 orientation === AUTO：
                setOrientationChangedListener(...) → 方向变化时 refreshVirtualDisplay(orientation)
                initVirtualDisplay(...)                                      [media_projection.js:149-156]
            否则 CURRENT / 固定方向也调用 initVirtualDisplay(...)
          → initVirtualDisplay(orientation)                                   [media_projection.js:278-284]
              → getVirtualDisplayConfig(orientation)                           [media_projection.js:285-307]
                    format = RGBA_8888 = 1
                    maxImages = 3
                    densityDpi = displayMetrics.densityDpi
                    flags 默认 VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR = 16
                    width/height 按方向从显示 metrics 取得
              → this.mediaProjection.initVirtualDisplay(width, height, densityDpi,
                                                          virtualDisplayFlags, format, maxImages)
          → process.on('exit', this.onExit)
```

Native 层 `NativeMediaProjection.initVirtualDisplay`（`classes6.dex` 字节码）：

1. `refreshImageReader(width, height, format, maxImages)` → `ImageReader.newInstance(width, height, format, maxImages)`，并设置 `ImageAvailableListener` 和共享 `Handler`；
2. 取得 `ImageReader.getSurface()`；
3. 调用 `MediaProjection.createVirtualDisplay(name, width, height, densityDpi, flags, surface, callback, handler)`；
   - `name` 为硬编码 `"org.autojs.screen_capture"`；
   - 按字节码，调用前 `const/4 v9, 0`、`const/4 v10, 0`，即 **callback 与 handler 实参均为 `null`**（虽然 `NativeMediaProjection` 继承 `VirtualDisplay.Callback`，但未把自身传入）；
   - 返回的 `VirtualDisplay` 对象**被丢弃**（详见 §2.3）。

因此每次成功授权至少伴随以下资源/对象创建：

| 资源 | 创建位置 | 生命周期状态 |
|---|---|---|
| MediaProjection（系统授权 token） | `NativeMediaProjection.fromIntent` → `MediaProjectionManager.getMediaProjection` | `stop()` 调用 `MediaProjection.stop()` |
| ImageReader（RGBA_8888，maxImages=3） | `NativeMediaProjection.refreshImageReader` | `stop()` 调用 `ImageReader.close()` |
| ImageReader 的 Surface | `imageReader.getSurface()` 传给 `createVirtualDisplay` | 未见显式 `Surface.release()`；随 `ImageReader.close()` 处理，具体 native 资源释放范围未单独验证 |
| **VirtualDisplay `"org.autojs.screen_capture"`** | `MediaProjection.createVirtualDisplay(...)` | **返回值未保存到 `virtualDisplay` 字段；从未调用 `VirtualDisplay.release()`**（已确认缺陷） |
| JS 侧 `Image`/`Mat` 缓存 | `latestImageOrNull()` 创建，替换时及 `stop()` 时 `recycle()` | Provider 借用期间不持有；stop 后旧 Image 失效 |
| JS EventEmitter / `Deferred imageAvailable` / `keepRunning` token | `ScreenCapturer` 构造与 `nextImage()` | `stop()` 不清 `nextImage()` 监听与 keepRunning token |

另有构造函数中 `this.mediaProjection.setHandler(...)`、`setImageAvailableListener(...)`、`process.on('exit', this.onExit)` 以及 native 构造函数将自身登记到 `L.../bot_u5/c;` 辅助类（`j(this)`，stop 中 `l(this)`）的行为；该辅助类角色本阶段未展开，按 UNKNOWN 记录，不影响主结论。

---

## 2. `stop()` 内部实现调查

### 2.1 JS 层 `ScreenCapturer.stop()`

`media_projection.js` 第 261–271 行（原样摘录）：

```js
stop() {
    var _a;
    process.removeListener('exit', this.onExit);
    if (this._imageData) {
        this.mediaProjection.releaseImage(this._imageData);
    }
    this._imageData = undefined;
    this.mediaProjection.stop();
    (_a = this._image) === null || _a === void 0 ? void 0 : _a.recycle();
    this._image = undefined;
}
```

- 这是同步 `void` 方法，**没有返回 Promise**、没有回调参数；
- 先 `releaseImage(this._imageData)` 释放当前 native ImageData（若存在），再调用 `mediaProjection.stop()`，最后 recycle JS 缓存 Image；
- JS 层没有 `VirtualDisplay` 引用，也没有任何显式释放 VirtualDisplay 的代码；释放责任完全交给 Native `mediaProjection.stop()`；
- Provider 的 `stop()` 把 `capturer.stop()` 包在同步 try/catch 中，因此 `stop()` 成功只说明 JS 调用没有抛异常，不代表底层系统资源已全部释放。

### 2.2 Native `NativeMediaProjection.stop()` 字节码

`classes6.dex` 中 `Lorg/autojs/autojspro/v8/api/media/NativeMediaProjection;` 的 `stop()V` 关键流程（偏移为该方法的代码字节偏移，完整指令见 `evidence/static_audit_1.0.4.json`）：

| 偏移 | 指令/行为 | 说明 |
|---:|---|---|
| `0x00` | `iget-boolean v0, stopped`；`if-nez v0, ...` | 已停止则直接返回 |
| `0x0a`–`0x10` | `const/4 v0, 0`；`iput-object ... imageAvailableListener`；`iput-object ... orientationChangedListener` | 清空监听引用 |
| `0x14`–`0x1c` | 从 `bot_u5.c` 辅助注册表移除 `this` | `invoke-static ... l(this)` |
| `0x22`–`0x32` | `iget-wide latestImage`；为 0 则跳过；否则调用 `releaseImage(J)` | 释放最新 native ImageData |
| `0x38`–`0x46` | `iget-object imageReader`；判空后 `ImageReader.close()`；字段置 `null` | **确实关闭 ImageReader** |
| `0x4a`–`0x58` | `iget-object virtualDisplay`；`if-eqz v1, +005h`；`VirtualDisplay.release()`；字段置 `null` | **release 被判空跳过（见 §2.3）** |
| `0x5c`–`0x60` | `iget-object mediaProjection`；`MediaProjection.stop()` | **确实调用 MediaProjection.stop()** |
| `0x66`–`0x7c` | `images.isEmpty()`；若空则 `const/4 v0, 1; iput-boolean v0, stopped` 后返回；否则走 `"Check failed."` 抛出路径 | `images` 非空视为失败 |

可见 `stop()` 的意图包含 `VirtualDisplay.release()`，顺序是：先关 `ImageReader`，再 `VirtualDisplay.release()`，再 `MediaProjection.stop()`。但关键在 `virtualDisplay` 字段的实际值。

### 2.3 根因确认：`createVirtualDisplay` 返回值未保存，`virtualDisplay` 永远为 null

`initVirtualDisplay(IIIIII)Z` 在 `createVirtualDisplay` 附近的字节码：

```
0x003e  invoke-virtual/range v2 ... v10,
        Landroid/media/projection/MediaProjection;->createVirtualDisplay(
          Ljava/lang/String; I I I I Landroid/view/Surface;
          Landroid/hardware/display/VirtualDisplay$Callback;
          Landroid/os/Handler;)Landroid/hardware/display/VirtualDisplay;

0x0044  const/4 v11, 1
0x0046  return v11
```

- 原始字节码窗口（代码偏移 `0x3e` 起 10 字节）：
  `74 09 83 00 02 00 12 1b 0f 0b`
  即 `invoke-virtual/range`（`0x74`，3 个 code unit）→ `const/4 v11, 1`（`12 1b`）→ `return v11`（`0f 0b`）；
- `invoke` 之后**没有 `move-result-object`，也没有 `iput-object ... virtualDisplay`**；返回值没有被保存到任何寄存器，随即 `const/4` 返回 `true`；
- 对全类所有方法做字段引用扫描，`NativeMediaProjection;->virtualDisplay` 的引用只有：

| 方法 | 偏移 | 指令 | 性质 |
|---|---:|---|---|
| `ensureState` | `0x00` | `iget-object` | 只读 |
| `initVirtualDisplay` | `0x00` | `iget-object` | 只读（判空决定是否重复创建） |
| `refreshVirtualDisplay` | `0x00` | `iget-object` | 只读 |
| `stop` | `0x4a`（十进制 74） | `iget-object` | 只读 |
| `stop` | `0x58`（十进制 88） | `iput-object` | **唯一写入，值来自 `const/4 v0, 0`，即 `null`** |

结论（**已确认**，来自已安装 1.0.4 APK 的 DEX 字节码与 JS 资源）：

- `virtualDisplay` 字段**从未被赋值为非空**；
- `stop()` 的 `if (virtualDisplay != null) VirtualDisplay.release()` **分支永远不走**；
- 因此每次 `initVirtualDisplay` 调用都会通过 `MediaProjection.createVirtualDisplay` 创建一个真实的 `org.autojs.screen_capture` VirtualDisplay，但应用侧没有保存其引用、也没有调用 `release()`；
- 这正是 Phase 2B.2.1 观察到的“每次有效会话 +1 个条目、stop/引擎退出后 0/5/30 秒保留、进程死亡后清零”的直接实现原因。

补充静态观察（不改变主结论）：

- `ensureState()` 也读取 `virtualDisplay`，若被调用会因 null 抛错；本阶段未发现 JS 侧调用它，按代码现状仅记录；
- JS 的 `refreshVirtualDisplay(orientation)`（`media_projection.js:272-277`）实际调用的是 `this.mediaProjection.initVirtualDisplay(...)`，并非 Native 的 `refreshVirtualDisplay(...)`。在方向变化且 `virtualDisplay` 恒为 null 的情况下，会再次调用 `initVirtualDisplay` → 再次创建 `createVirtualDisplay`，从而可能一次会话泄漏多个 VirtualDisplay；这是**静态推断，本阶段未做旋屏真机实验**；
- Native `createVirtualDisplay` 传参中 callback/handler 为 `null`，且全类未出现 `MediaProjection.registerCallback` 调用；`NativeMediaProjection` 继承 `VirtualDisplay.Callback` 但未实际注册回调。系统级 `MediaProjection.Callback#onStop` 的取消/清理语义因此没有注册路径（框架侧行为 UNKNOWN）。

### 2.4 逐项回答任务书第二部分

| 问题 | 调查结论 |
|---|---|
| `stop()` 是否调用 `VirtualDisplay.release()`？ | 字节码中存在该调用，但位于 `if (virtualDisplay != null)` 之后；`virtualDisplay` 字段从未保存非空值，实际**永远不调用**。 |
| 是否释放 ImageReader？ | 是。`stop()` 调用 `imageReader.close()` 并将字段置 `null`；JS `stop()` 也可能通过 `releaseImage` 先释放 latestImageData。 |
| 是否关闭 MediaProjection？ | 是。`stop()` 调用 `MediaProjection.stop()`（`0x60` 偏移）。 |
| 是否释放 Surface？ | 未发现显式 `Surface.release()` 调用；Surface 是 `ImageReader.getSurface()` 得到并传给 `createVirtualDisplay`，只随 `ImageReader.close()` 回收；native 侧是否完全释放 Surface 内部资源未单独验证（UNKNOWN）。 |
| 是否释放 VirtualDisplay？ | **否（有效行为）**：`release()` 调用因字段恒为 null 不可达，实际 VirtualDisplay 成为孤儿并保留在 `dumpsys display` 中。 |
| 是否只停止采集？ | 不是纯“停止采集”：`stop()` 确实清监听、释放 latestImage、close ImageReader、stop MediaProjection，但漏掉有效 VirtualDisplay.release；同时 JS 侧不清理 pending `nextImage()` 监听/keepRunning。 |
| 是否异步？ | `ScreenCapturer.stop()` 是同步 `void`，立即返回，没有 Promise/回调表示异步完成；`Provider.stop()` 的 `await` 只是把同步返回值包成 Promise。Native/framework 内部如 `MediaProjection.stop()` 是否有异步处理未做框架跟踪（UNKNOWN），但 JS 层没有等待语义。 |
| Promise resolve 的准确含义？ | `requestScreenCapture()` 的 Promise 在授权成功并构造完 `ScreenCapturer`（`createVirtualDisplay` 调用执行完）后 resolve；`nextImage()` 的 Promise 仅在 `image_available` 事件触发且 `latestImageOrNull()` 返回非空 Image 时 resolve；`stop()` 本身无 Promise，不能把 Provider 的 resolved stop 结果当作系统资源已经释放的证明。 |
| `stop()` 成功是否证明系统资源释放？ | **不能，且本阶段证明没有释放 VirtualDisplay**。`stop()` 成功只能说明 JS/native 调用返回且 Provider 进入 IDLE；实测与静态证据均显示 VirtualDisplay 保留。 |

### 2.5 为什么每次授权新增、stop/退出后仍保留

1. 每次 `requestScreenCapture()` 成功都会新建一个 `ScreenCapturer` 和一个新的 `NativeMediaProjection`；
2. 构造函数调用 `initVirtualDisplay`，每次都执行 `createVirtualDisplay("org.autojs.screen_capture", ...)`；
3. 返回值未写入字段，`stop()` 判空跳过 `release()`；`MediaProjection.stop()` 未使已创建的 VirtualDisplay 从 `dumpsys display` 的 DisplayDeviceInfo 中消失（Phase 2B.2.1 多次实测及本次只读快照均如此）；
4. `stop()` 后引擎若自然退出，Bot.js 主进程/脚本进程仍存活，虚拟显示条目继续保留；仅进程死亡（如 Phase 2B.2.1 观察到的 AndroidRuntime 崩溃）后系统一次性清零；
5. 本次只读设备快照（`evidence/readonly_device_state.json`）：`virtual_display_device_info_count = 11`，Display ID `40..50`，`display_states_count_including_primary = 12`（含主显示 0），`script_pid = 14790`；与上一阶段结束状态一致，**本次未启动任何新会话**。

---

## 3. `nextImage()` 取消语义

### 3.1 JS 实现

`media_projection.js` 第 216–234 行（原样摘录）：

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

### 3.2 底层取帧机制与等待状态

- `latestImageOrNull()`（`media_projection.js:190-205`）调用 `this.mediaProjection.acquireLatestImage()`；同版本 Native 类中对应 `acquireLatestImage()`，最终来自 `ImageReader.acquireLatestImage()`（通过 `ImageReader.OnImageAvailableListener` 回调触发 JS 层 `image_available` 事件）；不是轮询 `latestImage()`。
- `nextImage()` 分两种情况：
  1. `_imageOutdated === true`：走 `return this.latestImage()`（同步读最新可用 Image，`latestImageOrNull` 内部把 `_imageOutdated = false`）；
  2. `_imageOutdated === false`：创建 `Promise` 只保存 `resolve`，注册一次性 `image_available` 监听；只有回调内 `latestImageOrNull()` 返回非空 Image 才 `removeListener`、`cancelKeepRunning(id)`、`resolve(img)`。
- `ScreenCapturer` 内部另有 `imageAvailable = new Deferred()`（`media_projection.js:137`）供 `awaitForImageAvailable()` 使用；`awaitForImageAvailable()` 类型声明为一个 `Promise<void>`，没有取消参数/取消 API，若在首帧前 stop，其 Deferred 也没有 reject 路径（静态观察；本阶段未单独做设备实验）。

### 3.3 有无可用取消接口 / `stop()` 是否触发 settle

- 类型声明 `libautojs9.d.ts` 中 `declare module "media_projection"`（行 9819–10050）的 `ScreenCapturer` 公开成员只有：
  - `latestImage()`
  - `latestImageOrNull()`
  - `nextImage()`
  - `awaitForImageAvailable()`
  - `stop()`
  - `image_available` 事件
- 在该模块块中检索 `cancelNextImage`、`cancelWait`、`abort`、`AbortSignal`、`releaseVirtualDisplay`、`dispose`、`close` 均为**不存在**；公开 API 中没有可取消 `nextImage()` 等待的接口。
- `ScreenCapturer.stop()`（§2.1）完全没有操作 `image_available` 监听、没有 `removeAllListeners`、没有保存/拒绝 pending Promise、没有发射事件。
- Native `stop()` 只把 `imageAvailableListener` 字段置空并关闭 `ImageReader`，不会反向触发 JS 的 `image_available`；因此：
  - 如果 `nextImage()` 在 `stop()` 之前已经处于等待状态，它注册的 JS listener 不会被调用，Promise **永久 pending**；
  - `$autojs.keepRunning()` 生成的 token 只有回调成功取到图像时才 `cancelKeepRunning(id)`；Promise 未决期间不会取消，因此 Node 脚本逻辑结束后引擎仍保持 `running`（与 Phase 2B.2.1 T5 `t5_pending_control` 观察完全一致）；
  - 如果 `nextImage()` 是在 `stop()` 之后才调用，且 `_imageOutdated === true`，则走 `latestImage()` → `latestImageOrNull()`：native `acquireLatestImage()` 在 `imageReader == null` 时返回空字符串 `""`，JS 将其视为 falsy 后返回 `_image ?? null`（此时 `stop()` 已清空 `_image`，得到 `null`），随后 `latestImage()` 抛 `ImageUnavailableError`。这只覆盖“停止后 stale 状态调用”的窄路径，**不能取消已经挂在等待中的 `nextImage()`**。

### 3.4 必须记录的结论

**“`nextImage()` 在等待期间无法由当前已验证 API 保证取消。”**

- 没有已公开、已验证的取消机制；
- `capturer.stop()` 不会使等待中的 `nextImage()` reject 或 resolve；
- 外部超时（Provider 的 `awaitWithTimeout`）只能让调用方超时，不会取消底层 Promise；
- 进程/引擎强制回收（如 `engines.stop`、杀进程）只是终止运行时，不是 API 取消，也不能作为正常释放手段；`engines.stopAll()` 被任务边界禁止。

---

## 4. 已确认事实与 UNKNOWN

| 类别 | 事实/判断 | 证据 | 状态 |
|---|---|---|---|
| 版本 | 设备安装 `org.botjs.app` 为 1.0.4（10004），APK SHA256 与本地分析副本一致 | `dumpsys package`、`readonly_device_state.json` | **已确认** |
| JS 实现 | `ScreenCapturer` 的 `stop()` 仅调用 `releaseImage`、`mediaProjection.stop()`、recycle `_image`，JS 层无 VirtualDisplay 释放 | APK `media_projection.js:261-271` + 哈希 | **已确认** |
| Native 实现 | `NativeMediaProjection.initVirtualDisplay` 调用 `createVirtualDisplay` 后没有保存返回值；无 `move-result-object`/`iput-object` | `classes6.dex` 字节码 `0x3e..0x47`，原始字节 `74 09 83 00 02 00 12 1b 0f 0b` | **已确认** |
| Native 字段 | 全类对 `virtualDisplay` 只有 4 处 `iget-object` 读取和 1 处 `stop()` 内写 `null` 的 `iput-object` | 全类字段引用扫描 | **已确认** |
| Native stop | `stop()` 存在 `VirtualDisplay.release()` 调用，但被 `if (virtualDisplay != null)` 保护，因字段恒 null 不可达；实际执行 `ImageReader.close()` 与 `MediaProjection.stop()` | `stop` 字节码偏移 `0x38..0x60` | **已确认** |
| nextImage | JS 用 `new Promise((resolve) => ...)`，无 reject/取消/超时；`stop()` 不清监听；等待中 stop 后 Promise 不 settle，keepRunning token 不释放 | `media_projection.js:216-234, 261-271` + 类型声明 | **已确认** |
| 公开 API | 1.0.4 类型声明中无取消/释放 VirtualDisplay 的公开 API；`stop()` 是唯一公开释放入口 | `libautojs9.d.ts:9819-10050` 扫描结果 | **已确认** |
| 设备现象 | 每次有效会话新增 1 个 `org.autojs.screen_capture` 条目，stop/引擎退出后 0/5/30 秒保留（历史 Phase 2B.2.1 3+ 次）；当前只读快照仍有 11 个条目（IDs 40..50） | `reports/phase-2b-2-1-resource-lifecycle-audit.md`；`evidence/readonly_device_state.json` | **已确认（历史实测 + 当前只读快照）** |
| 方向变化 | JS `refreshVirtualDisplay` 调用 native `initVirtualDisplay` 会再次 `createVirtualDisplay`，可能重复泄漏 | `media_projection.js:272-284` + 字节码推断 | **静态推断，未真机旋屏验证** |
| 路径 | `ScreenCaptureRequester` 类本体未在 APK 顶层 dex 类定义表中定位到（仅 JS 引用 + classes.dex 字符串），权限弹窗阶段内部实现 | APK 扫描 | **UNKNOWN** |
| 框架行为 | 为什么 `MediaProjection.stop()` 不回收已创建的 VirtualDisplay、条目为何保留到进程死亡；MuMu/Android 12 DisplayManagerService 内部行为 | 未做 AOSP/framework 源码跟踪 | **UNKNOWN** |
| 框架细节 | `ImageReader.close()` 是否完整释放 Surface/生产者侧 native 资源；`MediaProjection` 异步回调线程细节 | 未单独追踪 | **UNKNOWN** |
| 系统取消 | 类中未见 `MediaProjection.registerCallback`，`createVirtualDisplay` 的 callback/handler 为 null；外部系统取消/前台切换/应用退后台表现未测 | 字节码 + 无对应测试 | **UNKNOWN** |
| 其他版本/环境 | Android 11/13/14、真机、VMOS、云手机、长时间多帧、15 FPS 以外的帧率 | 仅当前 MuMu Android 12 / 720×1280 / 15 FPS | **UNKNOWN / NOT TESTED** |

> 结论措辞边界：本报告说 **“Bot.js 1.0.4 已安装 APK 中存在明确实现缺陷：`createVirtualDisplay` 返回值未写入 `virtualDisplay` 字段，导致 `stop()` 内 `VirtualDisplay.release()` 不可达”**；这是基于安装包资源与字节码的静态确认。Phase 2B.2.1 的进程崩溃仍是独立运行时问题，不能据此把它归因成“已证明由 VirtualDisplay 累积直接引起”，也不能把杀进程当作释放方案。

---

## 5. 四种架构方案对比

### 5.1 汇总表

| 维度 | A. 修复 Bot.js `ScreenCapturer.stop` 底层释放 | B. 长期授权会话复用单个 capturer | C. 寻找 1.0.4 其他公开释放接口 | D. 更换截图实现（若 1.0.4 不可修） |
|---|---|---|---|---|
| 是否有现成 API | 无；修复点已定位，需要改 Bot.js 源码/APK | 有（现有 `requestScreenCapture` + 保持 capturer 存活） | 无；类型与实现中均无其他释放/取消 API | 候选 D1：`accessibility.takeScreenshot(displayId=0)` 已公开在 1.0.4 类型与 `accessibility.js`；其他候选需另建原生/外部方案 |
| 是否需修改 Bot.js | 是（Native 保存返回值 + `stop()` 释放；另需 JS 层 `nextImage` 取消语义） | 否 | 否（但没有可用 API） | 取决于方案：D1 不需要改 Bot.js；D2 自建原生组件需新增 Kotlin/Java 代码；D3 不涉及 Bot.js 修改但依赖外部能力 |
| 是否需原生 Android 代码 | 是（修复 `NativeMediaProjection.initVirtualDisplay`/`stop` 属 Bot.js 原生层；JS 取消逻辑属 Bot.js JS 层） | 否 | 否 | D1 否（官方 JS API）；D2 是；D3 可能依赖 shell/root/ADB，不是纯 Node |
| 是否纯 Node.js 可完成 | 否 | 是 | 否（无可调 API） | D1 是（纯 Node 调用官方接口）；D2 否；D3 通常否 |
| 未来 VMOS/云手机兼容性 | 修复合入 Bot.js 后与现有 MediaProjection 路径一致，兼容性取决于 Bot.js 本体 | 需验证 MediaProjection 长期会话在目标环境是否会被系统/后台策略终止 | 不适用（当前无 API） | D1 依赖目标环境无障碍服务与 Android 11+，VMOS/云手机兼容性未知；D2 取决于权限/MediaProjection；D3 依赖外部宿主/root，通常不适合云手机 |
| 引擎挂起风险 | A1 只修显示释放不能消除 `nextImage` pending；A2 修复 JS 监听/keepRunning 取消后可消除当前 T5 风险 | 仍存在：若在 `nextImage()` pending 时 `stop()`，Promise 仍永不 settle、keepRunning 仍留 engine；需靠生命周期约束规避 | 无法解决 | D1 为独立 Promise，若无障碍服务断开可能 pending（UNKNOWN，未测）；无 MediaProjection nextImage keepRunning 链；仍需测试取消/超时；D2/D3 取决于实现 |
| 资源泄漏风险 | A1 修复后 VirtualDisplay 可在 stop 时释放；仍需验证 ImageReader/Surface 与方向刷新 | 未根治：每个长生命周期进程最多泄漏 1 个 VirtualDisplay（直到进程死亡），避免无界增长但非释放 | 不适用 | D1 不创建 VirtualDisplay/MediaProjection，无该类泄漏（需验证其他资源）；D2 取决于实现质量；D3 一般无 VirtualDisplay 泄漏 |
| 是否需重设计 Provider | A1 可保持现有 Provider 调用方式；若加 A2 取消语义可能需适配 stop 后 reject | **是**：会话从单次授权/采集/stop 改为长期持有 capturer，需改并发、失败恢复、授权撤销、关闭策略 | 不适用 | **是**：新截图后端需要新的权限/生命周期/帧接口适配，仍保持 `consumeNextFrame`/同步 handler 契约需重新实现与真机验证 |
| 当前是否可执行 | **否**：禁止修改 Bot.js APK/引入原生修改，当前无修复版本 | 可作为架构评审候选缓解，但不是真正释放；本阶段不实施 | 否 | 可作为架构评审候选调查；D1 本阶段仅确认 API 存在，未测试未切换 |

### 5.2 逐项说明

#### A. 修复 Bot.js `ScreenCapturer.stop` 底层释放

- **问题本质**：不是“Bot.js 没有写 release 调用”，而是 `NativeMediaProjection.initVirtualDisplay()` 丢弃了 `createVirtualDisplay()` 返回值，导致 `virtualDisplay` 恒 null，`stop()` 内的 `VirtualDisplay.release()` 被判空跳过；JS 层 `nextImage()` 又没有可取消的等待。
- **需要的改动（仅建议，本阶段未实施）**：
  1. Native 层：`initVirtualDisplay` 把 `MediaProjection.createVirtualDisplay(...)` 的返回值保存到 `virtualDisplay` 字段；`stop()` 中确保实际执行 `virtualDisplay.release()`（建议先释放 VirtualDisplay，再关闭 ImageReader、停止 MediaProjection，具体顺序由 Bot.js 官方与真机验证确认）；方向刷新时先释放旧 VirtualDisplay 再创建新的；
  2. JS 层（解决 T5，而非只修显示泄漏）：`ScreenCapturer` 跟踪 pending 的 `nextImage()` 等待者/listener；`stop()` 时移除监听、取消对应 `$autojs.keepRunning()` token，并用明确错误 reject（或按契约 settle）；`nextImage()` 在已停止状态下立即 reject，而不是挂起；
  3. 如要完整处理方向变化，`refreshVirtualDisplay` 应避免重复 `createVirtualDisplay` 泄漏。
- **限制**：需 Bot.js 官方/源码/APK 修改，当前禁止；即使修好 A1（显示释放），不修 A2 仍有 `nextImage` pending 引擎挂起。A 是最接近根治的路线，但不在本仓库可独立完成。

#### B. 不反复创建 VirtualDisplay，长期授权会话复用 capturer

- **可行性**：纯 Node.js 可通过现有公开 API 实现：应用生命周期内只调用一次 `requestScreenCapture()` 并长期保留 `ScreenCapturer`，所有采集复用同一 capturer，不再每次 Provider 会话都 stop + 重新授权。
- **优点**：不修改 Bot.js，不需要原生代码；避免每次会话都新增一个 VirtualDisplay，进程内最多 1 个条目（直到进程死亡）；避免重复授权弹窗。
- **问题/风险**：
  - 不是真正修复：单个 VirtualDisplay 仍无法释放，`stop()` 后仍保留；只是把“无界累积”变为“每进程 1 个”；
  - `nextImage()` 等待期间若执行 `stop()`，仍会永久 pending + keepRunning 使引擎不退出；Provider 必须规定“不在 consume 等待中 stop”，或仅在无 pending 时关闭，容错能力有限；
  - 长期授权会话在锁屏/切后台/系统回收/方向变化等场景是否保持有效，本阶段未测；VMOS/云手机权限策略未知；
  - Provider 需要从“每会话一次授权/停止”改为“长期持有 + 受控销毁”，状态机和错误恢复需重新设计；不满足“资源管理已释放”的验收定义。

#### C. 若存在其他公开释放接口

- **结论：当前 1.0.4 没有。**
  - JS 模块导出只有 `requestScreenCapture`、`ScreenCapturer`、`Orientation`、错误类等；
  - `ScreenCapturer` 公开方法只有 `latestImage`、`latestImageOrNull`、`nextImage`、`awaitForImageAvailable`、`stop`；
  - 类型声明扫描无 `cancelNextImage` / `cancelWait` / `AbortSignal` / `releaseVirtualDisplay` / `dispose` / `close` 等接口；
  - Native 类无公开释放方法可供 JS 调用，且任务禁止未验证私有 API/Java 反射。
- 若 Bot.js 后续版本新增公开释放或取消 API，应按本报告方案 A 的验证计划重新核验版本后使用；目前不可执行。

#### D. 若 1.0.4 存在不可修复底层限制，评估更换截图实现

- **D1：`accessibility.takeScreenshot(displayId?: number): Promise<Image>`（同版本 1.0.4 公开 API；纯 Node 调用）**
  - 证据：`libautojs9.d.ts:7542` 声明 `takeScreenshot(displayId?: number): Promise<Image>`，注释要求 Android 11+；`assets/v8/built_in_modules/accessibility.js` 中实现为：`OS.requiresAndroidVersion(ANDROID_R)` → `accessibilityInternal.requiresService()` → `accessibilityGlobals.takeScreenshot(service, displayId)` → `Image.ofBitmap(bitmap)` → `bitmap.recycle()`；
  - 不经过 `MediaProjection`/`VirtualDisplay`，因此不会触发本次发现的 VirtualDisplay 泄漏链；
  - 但依赖**无障碍服务**处于可用状态（本环境 Phase 2B.2.1 曾观察到崩溃后无障碍代理失效，稳定性和恢复须专项验证）；单帧截图频率/15 FPS 性能/延迟、Promise 是否可取消、服务断开时是否 pending 均未测试；仍需重设计 Provider 并做真机验证；
  - 未来 VMOS/云手机兼容性取决于无障碍/系统截图权限实现（UNKNOWN）。
- **D2：自建原生 Android 释放/截图组件（Kotlin/Java + MediaProjection 或 AccessibilityService）**
  - 可完全控制 `VirtualDisplay.release()`、ImageReader close、MediaProjection 生命周期，但需新增原生代码与权限/工程集成，超出纯 Node 范围；需评估与现有 APK/AutoJs6/Bot.js 的关系；当前禁止开发。
- **D3：宿主 ADB / root / Shizuku / `screencap` 等外部截图**
  - 通常不是纯设备内 Node；依赖宿主连接或高权限，不适合作为 VMOS/云手机长期方案；仅可作为调试/对照手段（本阶段也只用 ADB 做只读状态查询，没有用来截图或绕过）。

---

## 6. 是否存在纯 Node.js 可行修复

**直接回答：对于当前 1.0.4 的 `media_projection` 路径，不存在通过公开 Node.js API 实现的“真正释放 VirtualDisplay”修复。**

原因：VirtualDisplay 对象在 Native `initVirtualDisplay` 中被丢弃，JS 层拿不到对象/引用；`ScreenCapturer.stop()` 是唯一公开释放入口，但它只能调用同一个有缺陷的 Native `stop()`；类型声明中没有任何释放或取消 API。要靠纯 Node 改变 Native 字段行为只能使用未验证私有 API/反射或修改 APK，均被任务边界禁止。

纯 Node 仅有两个非等价选项：

1. **缓解 B**：长期复用单个 capturer，把泄漏限制为每进程最多 1 个 VirtualDisplay，仍不释放、仍受 T5 pending 风险约束；
2. **替换 D1**：改用官方 `accessibility.takeScreenshot()`，属于更换截图实现，不是修复 MediaProjection 生命周期，且需 Provider 重设计与性能/权限/兼容性验证。

---

## 7. 推荐后续路线

1. **维持现状**：资源管理继续 **BLOCKED**，不进入 Phase 2C（不开发 Actions/Vision/OCR，不接入 `main.node.js`），不修改 Provider。
2. **首选：把本报告提交给架构师与 Bot.js 侧，按方案 A 推动修复**：
   - A1（必须）：修复 Native `initVirtualDisplay` 保存 `VirtualDisplay` 引用，并让 `stop()` 实际调用 `release()`；处理方向刷新时的旧 VirtualDisplay 释放；
   - A2（必须，否则 T5 仍存在）：JS `ScreenCapturer.stop()` / `nextImage()` 增加可验证的取消/拒绝语义，清理 `image_available` 监听与 `$autojs.keepRunning()` token；
   - 修复版本发布后，重新核验 versionName/versionCode/APK SHA256 再验证，不能拿旧版本结论套用。
3. **若无法等待官方修复，提请架构师在以下两者中做架构决策**：
   - **B 缓解**：仅在可接受“每长生命周期进程最多 1 个 VirtualDisplay 不释放、进程退出才清理”且禁止在 `nextImage()` pending 时 stop 的前提下考虑；需 Provider 长会话重设计、后台/长时间稳定性测试；
   - **D1 更换后端调查**：单独做 `accessibility.takeScreenshot()` 的权限/可用性/帧率/延迟/异常/无障碍失效恢复实验；未验证前不切换 Provider。
4. **修复后的最小验证计划（待有有效释放 API 后再执行）**：
   - 基线记录 `dumpsys display` 中 `org.autojs.screen_capture` 条目数；
   - 单次创建 capturer → 取得真实新帧 → 调用修复后的 `stop()`；
   - 记录 stop 后 0s / 1s / 5s / 30s 条目数，确认回落到基线且引擎正常退出（不靠杀进程/`engines.stopAll`）；
   - 至少重复 3 次；另做 T5 pending 对照，验证 stop 后 `nextImage()` 能 reject/settle 且 keepRunning token 释放；
   - 结果仍须提交架构师审核后才能解除 BLOCKED。

---

## 8. 风险与未测试项

| 风险/未测试项 | 说明 |
|---|---|
| 未执行新设备采集实验 | 因未找到有效公开释放 API，按任务书边界未启动新会话；结论中设备条目数来自只读 `dumpsys` 快照与 Phase 2B.2.1 历史实测，不是本阶段新会话对照实验 |
| 静态分析局限 | 结论来自已安装 1.0.4 APK 的 ZIP 资源 + DEX 字节码（只读）；未做动态 hook/调试器验证，未修改 APK；`ScreenCaptureRequester` 类本体不在顶层 dex，权限申请内部细节 UNKNOWN |
| 框架内部原因 UNKNOWN | 为什么 `MediaProjection.stop()` 后 VirtualDisplay 仍留在 `dumpsys display`、为何进程死亡后才清零，未做 Android 12/MuMu DisplayManagerService 源码级跟踪 |
| 方向变化未测 | `Orientation.AUTO` 下 `refreshVirtualDisplay` 再次调用 `initVirtualDisplay` 可能重复创建 VirtualDisplay，属静态推断；MuMu 旋屏限制导致未验证 |
| Surface/ImageReader 细节 | 未显式 `Surface.release()`；`ImageReader.close()` 是否释放 Surface 底层全部 native 资源未单独验证 |
| 系统取消/回调 | `NativeMediaProjection` 未注册 `MediaProjection.Callback`、`createVirtualDisplay` 的 callback/handler 为 null；外部系统取消 MediaProjection、锁屏/切后台行为未测 |
| 方案 D1 未验证 | `accessibility.takeScreenshot()` 的无障碍前提、实际帧率、延迟、异常恢复、是否 pending、与 15 FPS 要求匹配度均未测试；本阶段未切换实现 |
| 方案 B 未验证 | 长期授权会话跨锁屏/切后台/方向变化/长时间运行的保持性、权限撤销、并发使用未测；不是真正释放 |
| 环境覆盖有限 | 仅 MuMu 模拟器 / Android 12 / 720×1280 竖屏 / Bot.js 1.0.4 / 15 FPS；Android 11/13/14、真机、VMOS、云手机、30/60 FPS 均未验证 |
| 进程崩溃 | Phase 2B.2.1 的 AndroidRuntime NPE 仍为独立问题；本报告不声称已证明其由 VirtualDisplay 累积直接引起，也不把进程崩溃/杀进程当作清理方案 |
| 变更边界 | 本阶段未修改 `platform/screen-provider.js`、`main.node.js`、Bot.js APK、MCP 配置；未引入 Rhino、未引入 npm 依赖（本地 `androguard` 仅用于离线只读分析，不是项目运行时依赖）；未提交 APK、PNG、Token、个人文件；未打包 ZIP；未进入 Phase 2C |

---

## 附录 A：证据文件与检查结果

- 静态审计脚本：`tests/screen_provider/native_lifecycle_audit/audit_botjs_apk.py`
- 设备只读采集脚本：`tests/screen_provider/native_lifecycle_audit/collect_readonly_device_state.ps1`
- 静态审计证据：`tests/screen_provider/native_lifecycle_audit/evidence/static_audit_1.0.4.json`
- 静态审计日志：`tests/screen_provider/native_lifecycle_audit/evidence/static_audit_1.0.4.log`
- 设备只读快照：`tests/screen_provider/native_lifecycle_audit/evidence/readonly_device_state.json`

静态审计全部检查为 `true`：

- `apk_sha256_matches`、`media_js_sha256_matches`、`types_sha256_matches`、`api_index_sha256_matches`
- `dex_target_class_found`、`dex_virtualDisplay_field_exists`
- `dex_only_virtualDisplay_store_is_null_in_stop`、`dex_createVirtualDisplay_return_discarded`
- `dex_initVirtualDisplay_calls_createVirtualDisplay`、`dex_any_virtualDisplay_release_instruction_exists`
- `dex_stop_guards_release_with_field_null_check`、`dex_mediaProjection_registerCallback_absent`
- `dex_fromIntent_gets_MediaProjection_then_constructs`、`dex_native_stop_calls_mediaProjection_stop`、`dex_native_stop_closes_ImageReader`

关键字节码原文（`initVirtualDisplay`，代码偏移 `0x3e` 起）：

```
74 09 83 00 02 00    invoke-virtual/range v2..v10, MediaProjection.createVirtualDisplay(...)VirtualDisplay
12 1b                const/4 v11, 1
0f 0b                return v11
```

`createVirtualDisplay` 之后直接 `const/4` + `return`，没有 `move-result-object`/`iput-object`；与全类字段引用表相互印证。

当前设备只读快照摘要（`evidence/readonly_device_state.json`）：

- `version_name = 1.0.4`、`version_code = 10004`
- `apk_sha256 = 07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175`
- `virtual_display_device_info_count = 11`，`virtual_display_ids = [40..50]`
- `display_states_count_including_primary = 12`，`display_state_ids = [0, 40..50]`
- `capture_session_started = false`、`read_only = true`