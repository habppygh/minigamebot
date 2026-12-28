# Accessibility Service Binding 只读诊断（Phase 2B.2.3.1）

本目录只做无障碍服务绑定只读诊断，不修复、不恢复无障碍服务、不调用截图，不进入 Phase 2C。

## 边界

- 禁止调用：`accessibility.takeScreenshot()`、`requestScreenCapture()`、MediaProjection、`accessibility.enableService()`、`accessibility.clearCache()`、`accessibility.requiresService()`、`accessibility.getServiceAsync()`。
- 禁止操作：修改 Android 系统设置、启用/关闭/重启无障碍服务、重启 Bot.js/Android/模拟器、杀进程、`engines.stop` / `engines.stopAll()`、修改 MCP 配置、修改 `platform/screen-provider.js` / `main.node.js` / Bot.js APK、Rhino/反射/私有 API/npm。
- 如果 MCP 脚本意外卡住：宿主只先用 ADB `screencap` 保存诊断截图并记录非自然退出；**不**调用 `engines.stop`、不杀进程、不修改服务状态。

## 文件

| 文件 | 作用 |
| --- | --- |
| `audit_accessibility_binding.py` | T1 静态审计：只读本地 Bot.js 1.0.4 APK 副本的 manifest、`accessibility.js`、`libautojs9.d.ts`、`AccessibilityGlobals` / `SelectToSpeakService` DEX 字节码；输出哈希与检查项。 |
| `t2_runtime_readonly.node.js` | T2 设备端只读脚本：记录 Node 引擎/PID/入口/进程信息；同时读取 `require('accessibility')` namespace 与 `accessibility.accessibility` 实例的 `enabled`/`service`；只检查方法是否可调用，不调用任何敏感方法。 |
| `run_binding_diagnostic.ps1` | 宿主只读采集 T3（settings、`dumpsys accessibility`、`dumpsys package`、`ps`、`dumpsys activity processes`、MCP `engines`/`accessibility status`），推送并运行 T2，拉回结果，写 `host_summary.json`。 |
| `evidence/t1_apk_binding_audit.json` / `.log` | T1 原始静态证据与摘要。 |
| `evidence/run1/` | 本轮唯一一次只读运行的全部原始证据（JSON/文本），无截图。 |

## 运行

```powershell
Set-Location D:\MiniGameBot\tests\screen_provider\accessibility_screenshot_audit\binding_diagnostic

# T1：静态审计（只读 APK 副本，不入库 APK）
python .\audit_accessibility_binding.py --apk D:\botjs\audit\org.botjs.app-1.0.4-base.apk --out .\evidence\t1_apk_binding_audit.json

# T2/T3：设备只读诊断（要求已存在 D:\botjs\verify\mcp.ps1；不得打印或提交其 token）
& .\run_binding_diagnostic.ps1 -RunName run1
```

本机 MuMu 的 ADB serial 为 `emulator-5554`；MCP 客户端名使用 `probe`。`evidence/run1/host_summary.json` 记录关键字段与安全标志，`evidence/run1/t2_runtime_readonly.result.json` 为 T2 原始结果。

## 本轮结论（简要）

- 前轮 Phase 2B.2.3 的只读预检读取 `require('accessibility').enabled/.service`，得到 `undefined`（被误记为 `false/null`）；正确路径是 `require('accessibility').accessibility.enabled/.service`。
- 本次实测：namespace 没有 `enabled`/`service`（`undefined`）；实例 `AccessibilityImpl` 的 `enabled=false`、`service=null`。所以“服务实例不可用/BLOCKED”的结论仍然成立，但前轮证据字段来源错误，详见新报告。
- 系统 `accessibility_enabled=1`，`enabled_accessibility_services` 仅包含 AutoJs6 的 `org.autojs.autojs6/org.autojs.autojs.core.accessibility.AccessibilityServiceUsher`；Bot.js 自身组件 `org.botjs.app/com.google.android.accessibility.selecttospeak.SelectToSpeakService` 未启用/未绑定；MCP `accessibility status` 前后均为 `state=disabled, systemEnabled=false`。
- T4 其他运行上下文对比：`NOT TESTED`（未发现/未创建其他合法脚本上下文）。
- 本阶段不执行任何恢复操作；候选恢复方式与风险见报告 T5。

详细分析、已确认事实/推断/UNKNOWN、T5 恢复方案风险与验收分类见：
[`reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md`](../../../../reports/phase-2b-2-3-1-accessibility-binding-diagnostic.md)。