# Phase 2B.3.5 测试 UI 静态复核

## 结论

测试 UI 的 `btnClick` 监听器、状态更新和布局均未发现会阻止点击计数的缺陷；其逻辑是标准 `OnClickListener` 中递增 `clickCount` 并 `renderState()`。因此 `CLICK_COUNT` 保持 0 更符合“点击事件未到达/未触发 `btnClick` 的点击路径”，而不是测试 UI 监听器逻辑错误。不过，静态复核不能证明运行期 View 一定被正确挂载或事件分发链路一定到达该 View；该结论以源码和 APK 静态审计为依据。

## 证据文件

| 文件 | SHA-256 |
| --- | --- |
| `tests/actions/device_readiness_audit/phase_2b_3_5/app/src/main/java/org/minigamebot/testui/SafetyTestActivity.java` | `evidence/test_ui_static_facts.json` 中记录 |
| `tests/actions/device_readiness_audit/phase_2b_3_5/app/src/main/res/layout/activity_safety_test.xml` | 同上 |
| `tests/actions/device_readiness_audit/phase_2b_3_5/app/src/main/AndroidManifest.xml` | 同上 |
| `tests/actions/device_readiness_audit/phase_2b_3_5/apk_manifest_audit.json` | 同上 |
| `tests/actions/device_readiness_audit/phase_2b_3_5/app/build/outputs/apk/release/app-release.apk` | `3b82f10eb8c06a95f1e20d3c34875678ae71f5e5c09e56a3543f0b2f740cc666`，13004 bytes（与 Phase 2B.3.5 审计记录一致） |

## 源码事实

### 1. `btnClick` 监听器

`SafetyTestActivity.java` 第 72–79 行：

```java
btnClick.setOnClickListener(new View.OnClickListener() {
    @Override
    public void onClick(View v) {
        clickCount += 1;
        lastEvent = "CLICK";
        renderState();
    }
});
```

- 只存在一个 `btnClick` 点击监听器；没有条件分支拒绝计数。
- 触发后会同时更新 `clickCount` 与 `lastEvent`，并调用 `renderState()`。
- 未设置 disabled、不可见或在运行期切换 `setEnabled(false)` / `setVisibility(...)`；源码全文未匹配 `setEnabled(false)` 或 `setVisibility`。
- 未在 `btnClick` 或父容器上设置覆盖点击的 `OnTouchListener`；`setOnTouchListener` 只出现在 `viewPressPad`（第 100–131 行）与 `viewGesturePad`（第 133–221 行）两个独立区域。
- 源码中未出现 `WindowManager`、`TYPE_APPLICATION_OVERLAY`、`dispatchGesture`、`performAction`、`MotionEvent.obtain`、`injectInputEvent`、`Runtime.exec`、`ProcessBuilder`；未发现覆盖层或输入注入逻辑。

### 2. `renderState()` 同步刷新显示

`SafetyTestActivity.java` 第 276–303 行：

- `tvStatus.setText(statusStr)` / `setContentDescription("tvStatus " + statusStr)`
- `btnClick.setText("CLICK TARGET\n" + clickStr)` / `setContentDescription("btnClick " + clickStr)`
- `tvClickCount.setText(clickStr)` / `setContentDescription("tvClickCount " + clickStr)`
- 其余控件同理同步更新。
- `statusText()`（第 265–274 行）包含 `lastEvent=` 与 `CLICK_COUNT=`。
- `lastEvent` 初始为 `"NONE"`（第 55 行）。

因此只要 `onClick` 被调用，下一次 UI 树读取应同时观察到 `CLICK_COUNT` 与 `lastEvent=CLICK`；不存在只更新内部字段但不刷新树文本的静态路径。

### 3. 布局与可见性

`activity_safety_test.xml`：

- `btnClick` 位于 `LinearLayout` 中，在 `tvStatus` 之后。
- `clickable=true`、`focusable=true`，高度为 56dp（density 320 即 112 px），宽度 match_parent 内边距后为 624 px。
- 在 Phase 2B.3.6 UI 树中：`btnClick` bounds `{left:48, top:184, right:672, bottom:296}`，text/contentDescription 初始为 `CLICK_COUNT=0`；`clickable/enabled/visibleToUser` 均为 true。
- 目标坐标 `(360,240)` 位于 bounds 中心。

### 4. Manifest 与 APK 审计

- `AndroidManifest.xml` 仅声明 `org.minigamebot.testui.SafetyTestActivity`，`exported=true`，竖屏。
- 无 `services`、`receivers`、`providers`、`usesPermission` 声明。
- Phase 2B.3.5 APK 静态审计 `apk_manifest_audit.json`：
  - `overallStatus: PASS`。
  - `checks` 共 14 项，全部 `PASS`：PKG、VER、SDK、PERM、NET、DANGER、COMP、ACT、EXPORT、HARDEN、DEPS、CONTENT、SIGN、SHA。
  - 本地 APK SHA-256 与审计记录一致（`3b82f10e...`，13004 bytes）。

## 判定与边界

- 在源码和 APK 静态范围内，`测试 UI 监听器问题` → `EXCLUDED`。
- 排除依据是监听器/渲染/布局无阻断条件且 APK 与审计一致；并不等于运行期事件分发链路已被设备实测证明正常。
- Phase 2B.3.6 观察到的 `CLICK_COUNT=0`、`lastEvent=NONE` 与“`onClick` 从未被调用”一致，但不能仅凭静态代码判断事件在哪一层没有送达。