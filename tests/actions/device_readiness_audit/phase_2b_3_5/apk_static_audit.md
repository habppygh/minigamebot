# Phase 2B.3.5 — APK 静态安全审计报告

## 结论

**PASS（`STATIC_VERIFIED`）**：唯一批准的测试 APK 满足全部静态安全要求，可进入设备安装与启动阶段。审计发现任何不符合要求前不得安装；本次 14/14 静态检查通过。

## 1. APK 基本信息

| 项目 | 值 |
|---|---|
| 构建产物（本地，不提交 Git） | `app/build/outputs/apk/release/app-release.apk` |
| SHA-256 | `3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666` |
| 大小 | 13004 bytes |
| Package | `org.minigamebot.testui`（与 whitelist 一致） |
| Version | `versionCode=1`，`versionName=1.0.0` |
| Application label | `MiniGameBot Safety Test UI` |
| minSdk / targetSdk / compileSdk | 24 / 32 / 34 |
| 构建类型 | release（`debuggable=false`） |
| 签名 | APK Signature Scheme v2 验证通过；证书 `C=US, O=Android, CN=Android Debug`（仅本地测试安装用 debug 证书） |

## 2. 权限与组件审计

| 检查项 | 结果 | 说明 |
|---|---|---|
| permissions 列表 | `[]` | `aapt2 dump permissions` 仅包名行；Manifest 中 `uses-permission` 元素数为 0 |
| INTERNET 权限 | 无 | 未声明 `android.permission.INTERNET` |
| 危险权限 | 无 | 无存储/相机/录音/定位/联系人/短信/电话等权限 |
| 无障碍权限/服务 | 无 | 无 `BIND_ACCESSIBILITY_SERVICE`，无 `<service>` 声明（services=0） |
| 悬浮窗权限 | 无 | 无 `SYSTEM_ALERT_WINDOW`，无 `WindowManager` 代码，无悬浮窗 |
| 后台服务 / 输入法 | 无 | services=0；无 `:inputmethod`/后台 Service 类 |
| 广播接收器 / ContentProvider | 无 | receivers=0；providers=0 |
| Activity | 仅 1 个 | `org.minigamebot.testui.SafetyTestActivity` |
| exported Activity | `exported=true` | 仅唯一 whitelist Activity，供 ADB 显式启动；无额外 Activity |
| 屏幕方向 | `portrait` | Manifest 声明竖屏，匹配 720×1280 环境 |
| 备份 / 明文流量 | `allowBackup=false`；`usesCleartextTraffic=false` | 无持久化备份风险；无明文网络配置 |

## 3. 依赖与内容审计

- `gradle :app:dependencies --configuration releaseRuntimeClasspath`：**No dependencies**（无 AndroidX、无第三方运行时库）。
- APK 条目仅：
  - `AndroidManifest.xml`
  - `resources.arsc`
  - `classes.dex`
  - `res/9f.xml`
  - `META-INF/com/android/build/gradle/app-metadata.properties`
  - `META-INF/version-control-info.textproto`
- 无 `lib/` 原生库，无额外 assets，无额外业务功能组件。

## 4. 源码静态安全审计

- 语言：Java；仅使用 `android.app.Activity`、`android.view.View`/`MotionEvent`、`android.widget.Button`/`TextView`。
- 未发现网络（`INTERNET`/`HttpURLConnection`/`java.net`/`Socket`）、持久化（`SharedPreferences`/`SQLite`）、后台服务（`startService`/`bindService`）、广播/Provider、悬浮窗（`WindowManager`/`TYPE_APPLICATION_OVERLAY`）或输入注入（`dispatchGesture`/`performGlobalAction`/`MotionEvent.obtain`/`injectInputEvent`/`Runtime.exec`/`ProcessBuilder`）代码。
- 所有状态仅内存保存；Activity 重建清零；无自动触摸/手势；仅对实际收到的 `onClick`/`onLongClick`/`OnTouchListener` 回调进行统计。
- 原始源码扫描记录：`evidence/source_static_scan.txt`（全部 19 个模式 `NO_MATCH`）。

## 5. 14 项静态检查结果

| ID | 检查项 | 结果 |
|---|---|---|
| PKG | package 与 whitelist 一致 | PASS |
| VER | versionCode/versionName 正确 | PASS |
| SDK | minSdk=24 / targetSdk=32 / compileSdk=34 | PASS |
| PERM | 无任何 `uses-permission` 声明 | PASS |
| NET | 无 INTERNET 权限 | PASS |
| DANGER | 无危险权限 | PASS |
| COMP | 无 service / receiver / provider | PASS |
| ACT | 仅一个 whitelist Activity | PASS |
| EXPORT | 唯一 Activity exported=true | PASS |
| HARDEN | debuggable=false、allowBackup=false、cleartext=false | PASS |
| DEPS | 无运行时第三方依赖 | PASS |
| CONTENT | APK 条目最小化，无 native libs/额外资产 | PASS |
| SIGN | APK 签名验证通过（v2，Android Debug 证书） | PASS |
| SHA | APK SHA-256 已记录 | PASS |

## 6. 原始审计证据

- `evidence/apk_audit/aapt2_badging.txt`
- `evidence/apk_audit/aapt2_permissions.txt`
- `evidence/apk_audit/manifest_xmltree.txt`
- `evidence/apk_audit/apksigner_verify.txt`
- `evidence/apk_audit/apk_entries.txt`
- `evidence/apk_audit/apk_sha256.txt`
- `evidence/apk_audit/gradle_dependencies_releaseRuntimeClasspath.txt`
- `evidence/source_static_scan.txt`
- `evidence/gradle_build_final.log`
- `apk_manifest_audit.json`（结构化审计结果）

## 7. 备注

- 本审计仅针对本轮构建的唯一测试 APK；若源码/构建配置变更，必须重新构建、重新计算 SHA-256、重新审计后才允许安装。
- release 构建采用本地 Android Debug 证书签名仅用于测试安装；keystore 与 APK 均不提交 Git。
- 静态审计通过不代表任何 Actions 输入动作已测试；本阶段不执行任何真实输入。