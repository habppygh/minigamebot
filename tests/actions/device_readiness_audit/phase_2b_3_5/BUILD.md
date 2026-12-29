# Phase 2B.3.5 — 专用安全测试 UI 构建说明

## 环境（本轮实际使用）

- JDK：Temurin 17.0.21.1（`C:\Users\946955300\shuzhi-android-toolchain\jdk`）
- Gradle：8.7（`C:\Users\946955300\shuzhi-android-toolchain\gradle\bin\gradle.bat`）
- Android SDK：compileSdk / platform `android-34`，build-tools `34.0.0`
- AGP：8.5.2
- 应用：`org.minigamebot.testui` / `org.minigamebot.testui.SafetyTestActivity`
- 版本：`versionCode=1`，`versionName=1.0.0`
- 语言：Java（仅原生 Android SDK View，无 AndroidX/第三方运行时依赖）
- 签名：release 构建使用本机 Android Debug 证书签名，仅用于测试设备安装；未提交 keystore/APK 到 Git。

## 构建命令

```powershell
$env:JAVA_HOME = 'C:\Users\946955300\shuzhi-android-toolchain\jdk'
$env:ANDROID_HOME = 'C:\Users\946955300\shuzhi-android-toolchain\android-sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
& 'C:\Users\946955300\shuzhi-android-toolchain\gradle\bin\gradle.bat' --no-daemon -p . assembleRelease
```

或运行 `evidence/build_apk.ps1`（支持通过参数覆盖上述工具路径）。

## 构建产物

- 本地 APK：`app/build/outputs/apk/release/app-release.apk`（已 `.gitignore`，不提交 Git）
- 本阶段 APK SHA-256：`3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666`
- 大小：13004 bytes

## 说明

- `app/build.gradle` 关闭 `checkReleaseBuilds` lint 仅用于避免本机 TLS 环境下载额外 lint 依赖失败；已完成静态权限/Manifest/签名/源码审计（见 `apk_static_audit.md`、`apk_manifest_audit.json`）。
- 未提交 `app/build/`、`.gradle/`、`local.properties` 或任何二进制 APK。
- 不得修改 package / Activity 名称；若设备已存在同名 package 必须停止，不得覆盖安装。