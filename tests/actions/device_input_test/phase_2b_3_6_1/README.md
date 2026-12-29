# Phase 2B.3.6.1 — Accessibility Click Static Root-Cause Investigation

## 范围与状态

- 阶段：Phase 2B.3.6.1，纯静态根因调查。
- 分析基线：`830a2a783c5abfc985818b27edd34829d43e849e`（`origin/main` 基线，本轮不修改生产代码）。
- 分析方式：只读解析 Bot.js 1.0.4 APK/DEX/JavaScript、`android.jar` 编译桩、Phase 2B.3.6 已有结果文件、Phase 2B.3.5 测试 UI 源码与审计文件。
- 设备操作：**无**。未执行 ADB、未启动或操作 Bot.js、未调用任何输入 API、未重跑 Phase 2B.3.6 脚本。
- 授权边界：本阶段完成或被验收，均不自动获得真实设备输入权限。

## 结论摘要

1. `accessibility.click(x, y)` 是 JavaScript 包装：`click -> press -> performGesture -> performGestures -> AccessibilityService.dispatchGesture(...)`，不是 `AccessibilityNodeInfo.performAction(ACTION_CLICK)`。
2. JavaScript 返回的 `true` 绑定到 `GestureResultCallback.onCompleted` 回调；`false` 绑定到 `onCancelled` 或 `dispatchGesture(...)` 同步返回 `false`。
3. `true` 只说明手势回调链已走完，不能证明目标应用收到触摸，也不能证明目标 View 触发点击。Actions 层也没有 UI 效果确认机制。
4. 对“系统回调完成但测试 UI 的 `CLICK_COUNT` 仍为 0”的最终根因：**UNKNOWN**。静态证据可以排除 Actions 转发、坐标换算、已采样窗口遮挡、测试 UI 监听器和 Accessibility 权限能力等环节；但不能静态判定系统输入注入或目标窗口触摸送达/框架运行时行为。

## 文件清单

| 文件 | 内容 |
| --- | --- |
| `README.md` | 本阶段范围、结论与文件索引 |
| `botjs_click_call_chain.md` | `accessibility.click(x,y)` 调用链及 DEX/Android API 证据 |
| `botjs_click_return_semantics.md` | `true`/`false` 返回值语义与证据边界 |
| `coordinate_and_window_analysis.md` | 坐标、屏幕、测试按钮与窗口列表静态分析 |
| `test_ui_static_review.md` | Phase 2B.3.5 测试 UI 源码与 APK 静态复核 |
| `actions_semantics_review.md` | `platform/actions.js` 语义复核与缺口 |
| `root_cause_matrix.json` | 候选根因、判定（`CONFIRMED`/`EXCLUDED`/`UNKNOWN`）与证据 |
| `SHA256SUMS.txt` | 本阶段文件与本阶段报告哈希清单 |
| `evidence/collect_static_evidence.py` | 仅静态读文件的证据生成脚本 |
| `evidence/source_inventory.json` | 输入文件、哈希与版本清单 |
| `evidence/botjs_asset_excerpts.txt` | `accessibility.js` 关键行号节选 |
| `evidence/botjs_dex_evidence.json` | DEX 类/方法/字节码证据与 template APK 支持证据 |
| `evidence/android_api_evidence.json` | `AccessibilityServiceInfo` 能力常量、`dispatchGesture` final 标记、dumpsys capabilities |
| `evidence/phase_2b_3_6_recorded_state.json` | Phase 2B.3.6 记录的调用、状态、观察与窗口结果摘录 |
| `evidence/test_ui_static_facts.json` | 测试 UI 源码、监听器、布局、清单与 APK 审计事实 |

阶段报告：`reports/phase-2b-3-6-1-accessibility-click-static-investigation.md`。

## 复现静态证据

```powershell
python D:\MiniGameBot\tests\actions\device_input_test\phase_2b_3_6_1\evidence\collect_static_evidence.py
```

该脚本只读取本地 APK、仓库内源码与既有 Phase 2B.3.6 结果文件，不调用设备、不调用输入方法；输出文件写回 `evidence/` 目录。

## 静态调查限制

- Bot.js 基 APK 的未加密根 DEX（`classes.dex` 至 `classes14.dex`）中未找到 `com.stardust.view.accessibility.AccessibilityService` 的类定义，只有引用；其定义可能位于受保护载荷或运行时。继承链中对该类的支持证据来自 APK 自带的 `assets/template/template.apk`（模板 1.0.1 同名类），不是 Bot.js 1.0.4 受保护 DEX 的直接反编译。
- 但是 `android.jar` 中 `android.accessibilityservice.AccessibilityService.dispatchGesture(...)` 标记为 `public final`，Java 子类不能覆写该方法；`SelectToSpeakService` 与 `NoMemoryLeakAccessibilityService` 在根 DEX 中也都没有定义 `dispatchGesture` 覆写。
- 窗口列表只在 Phase 2B.3.6 动作前后采集，未在动作瞬间单独采样；因此“无系统窗口覆盖 `(360,240)`”是已有采样时刻的静态证据，不能替代动作瞬间观测。
- 未执行真实设备实验补证；本阶段不产生新的设备运行证据。