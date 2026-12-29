# Phase 2B.3.7 — Backend Audit Static Scripts

本目录只包含 **只读静态审计** 脚本与结果，不调用设备、Bot.js MCP、ADB、accessibility、shell 或任何输入 API。

## 文件

- `static_audit.py`：读取本地 Bot.js 1.0.4 APK 与内嵌 `assets/template/template.apk`，校验 SHA-256，提取 JS/DEX 证据，生成：
  - `results/phase_2b_3_7_static_audit.json`
- `validate_audit.node.js`：Node.js 16 兼容的静态校验脚本，核对：
  - static audit JSON 与 `reports/phase-2b-3-7-backend-comparison.json` 的字段完整性；
  - 6 个候选后端（A、B、C、D1、D2、E）的 14 个维度完整填写；
  - 独立性标记（B 不得写成独立后端；C/D1/D2 为独立静态路径；E 为部分独立）；
  - APK/模板哈希与固定基线；
  - `platform`、`core`、`main.node.js`、`config` 相对基线 `71c8950d2815395569f8e259811049aaf87e296e` 未修改；
  - 结果写入 `results/phase_2b_3_7_validation.result.json`。

## 运行（仅本地静态读取）

```powershell
Set-Location D:\MiniGameBot
python tests\actions\backend_audit\static_audit.py
& 'D:\botjs\tools\node-v16.14.0\node-v16.14.0-win-x64\node.exe' tests\actions\backend_audit\validate_audit.node.js
```

依赖：Python 3.13（已安装 `androguard`、`loguru`）、Node.js v16.14.0（或更新版本）、本地 APK 副本 `D:\botjs\audit\org.botjs.app-1.0.4-base.apk`。

## 安全边界

- 不读取当前设备状态、不执行输入、不截图、不启动/切换应用、不修改 APK/设置/MCP/生产代码。
- 只将短指令摘要、行号引用和哈希写入仓库 JSON；不复制 APK/DEX/JS 二进制到仓库。
- 结果中的 `STATIC_CONFIRMED` 不等于设备运行期 PASS；设备能力仍为 `DEVICE_NOT_TESTED / UNKNOWN`，等待架构师独立审核。
