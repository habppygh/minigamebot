# Bot.js 1.0.4 Node.js 输入动作 API 静态审计（Phase 2B.3.1）

本目录只存放 **Bot.js 1.0.4 Node.js 第二代 API 输入动作能力** 的静态审计脚本和证据。  
本阶段没有执行任何输入动作，也没有操作模拟器界面、调用 MCP、调用 Shell `input`、调用 MediaProjection / ScreenCapturer 或修改 APK/设备设置。

## 证据文件

| 文件 | 内容 |
| --- | --- |
| `audit_input_actions.py` | 受控静态审计脚本：读取本地 APK 副本，校验 SHA-256，提取 JS 片段、类型声明、API 索引和明文 DEX 调用链 |
| `evidence/run1/apk_identity.json` | Bot.js 1.0.4 APK 身份、大小、SHA-256 及与 Phase 2B.2.3.5 记录的一致性 |
| `evidence/run1/api_index_node_engine.json` | `assets/docs/api_index.json` 中 Node/Rhino 引擎页面清单及输入相关页面检查 |
| `evidence/run1/source_inventory.json` | APK 内 V8/Node 内置模块清单、相关源码文件哈希、Node 示例与 MCP 文档清单 |
| `evidence/run1/api_inventory.json` | 输入动作 API 清单、参数/返回值/Promise、坐标语义、**权限依赖、异常路径及状态标记** |
| `evidence/run1/source_snippets.json` | 关键 JS 源码片段（含行号和 SHA-256） |
| `evidence/run1/type_declarations.json` | `libautojs9.d.ts` 关键类型声明片段（含行号和 SHA-256） |
| `evidence/run1/dex_callchain_audit.json` | 明文 DEX 类/方法/指令证据与未在明文 DEX 中定义的类扫描结果 |
| `evidence/run1/script_hashes.json` | 脚本与证据 JSON 的 SHA-256 清单 |
| `evidence/run1/audit_stdout.txt` | 审计脚本最后运行输出 |

## 复现

```powershell
python "D:\MiniGameBot\tests\actions_api_audit\audit_input_actions.py"
```

脚本默认读取本地审计副本 `D:\botjs\audit\org.botjs.app-1.0.4-base.apk`，只进行文件读取、哈希计算和静态解析；如果 APK 身份与预期不一致会直接退出，不会把新版本 API 混入本阶段结论。

## 状态标记约定

- `MODULE_AVAILABLE`：APK 包内有内置模块 / Node API 索引页 / 示例。
- `FUNCTION_AVAILABLE`：包内源码或类型声明存在公开导出/方法签名。
- `STATIC_CONFIRMED`：由包内源码、类型声明或明文 DEX 直接确认；**不等于设备实测**。
- `PERMISSION_GRANTED`：本阶段未做运行时权限探测，统一为 `NOT_TESTED`；历史只读证据只作背景，不替代本阶段输入测试。
- `RUNTIME_TESTED`：本阶段没有执行任何输入 API，全部为 `NOT_TESTED`。
- `NOT_FOUND`：在当前 APK 中未找到，不自行推断。
- `UNKNOWN`：源码/类型/明文 DEX 没有足够证据，或实现位于加密载荷/混淆代码中。

## 重要边界

- 不提交 APK、DEX 二进制、截图、个人文件或任何 Token。
- 本目录不包含正式 Actions 模块，不修改 `platform/device.js`、`platform/capabilities.js`、`platform/screen-provider.js`、`main.node.js`。
- Phase 2B.2 资源管理保持 `BLOCKED`；Phase 2C 保持 `NOT APPROVED`；D1 Accessibility Screenshot 继续暂停等待 Bot.js 官方回复。
- 详细结论和架构建议见 `reports/phase-2b-3-1-input-actions-api-audit.md`。