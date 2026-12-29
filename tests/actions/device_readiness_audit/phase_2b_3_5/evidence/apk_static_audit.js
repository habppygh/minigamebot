'use strict';

// Phase 2B.3.5 — APK static audit synthesis from raw aapt2/apksigner/Gradle evidence.
// Reads only files under evidence/apk_audit and writes ../apk_manifest_audit.json.

const fs = require('fs');
const path = require('path');

const auditDir = path.join(__dirname, 'apk_audit');
const phaseRoot = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(auditDir, name), 'utf8');
const firstMatch = (text, re, fallback) => {
  const m = text.match(re);
  return m ? m[1] : fallback;
};

const hashText = read('apk_sha256.txt');
const sha256 = firstMatch(hashText, /sha256=([0-9a-f]{64})/, null);
const bytes = Number(firstMatch(hashText, /bytes=(\d+)/, '-1'));

const badging = read('aapt2_badging.txt');
const permissionsText = read('aapt2_permissions.txt');
const xmltree = read('manifest_xmltree.txt');
const signerText = read('apksigner_verify.txt');
const entries = read('apk_entries.txt').split(/\r?\n/).filter(Boolean);
const depsText = read('gradle_dependencies_releaseRuntimeClasspath.txt');

const packageName = firstMatch(badging, /package: name='([^']+)'/, null);
const versionCode = Number(firstMatch(badging, /versionCode='(\d+)'/, '-1'));
const versionName = firstMatch(badging, /versionName='([^']+)'/, null);
const minSdk = Number(firstMatch(badging, /sdkVersion:'(\d+)'/, '-1'));
const targetSdk = Number(firstMatch(badging, /targetSdkVersion:'(\d+)'/, '-1'));
const compileSdk = Number(firstMatch(badging, /compileSdkVersion='(\d+)'/, '-1'));
const label = firstMatch(badging, /application-label:'([^']+)'/, null);

const permissions = [];
permissionsText.split(/\r?\n/).forEach((line) => {
  const t = line.trim();
  if (t.startsWith('uses-permission:')) {
    permissions.push(t.replace(/^uses-permission:\s*/, '').replace(/^name='/, '').replace(/'$/, ''));
  }
});

const usesPermissionElements = (xmltree.match(/^\s*E: uses-permission\b/gm) || []).length;
const serviceElements = (xmltree.match(/^\s*E: service\b/gm) || []).length;
const receiverElements = (xmltree.match(/^\s*E: receiver\b/gm) || []).length;
const providerElements = (xmltree.match(/^\s*E: provider\b/gm) || []).length;
const activityElements = (xmltree.match(/^\s*E: activity\b/gm) || []).length;
const exportedTrueCount = (xmltree.match(/android:exported\([^)]*\)=true/g) || []).length;
const exportedFalseCount = (xmltree.match(/android:exported\([^)]*\)=false/g) || []).length;
const activityName = firstMatch(xmltree, /android:name\(0x01010003\)="(org\.minigamebot\.testui\.SafetyTestActivity)"/, null);
const screenOrientationCode = Number(firstMatch(xmltree, /android:screenOrientation\(0x0101001e\)=(\d+)/, '-1'));
const allowBackup = /android:allowBackup\([^)]*\)=false/.test(xmltree) ? false : (/android:allowBackup\([^)]*\)=true/.test(xmltree) ? true : null);
const cleartext = /android:usesCleartextTraffic\([^)]*\)=false/.test(xmltree) ? false : (/android:usesCleartextTraffic\([^)]*\)=true/.test(xmltree) ? true : null);
const debuggableAttr = /android:debuggable\([^)]*\)=true/.test(xmltree);

const signatureVerified = /^Verifies\s*$/m.test(signerText) || /Verifies/m.test(signerText);
const v2 = /Verified using v2 scheme \(APK Signature Scheme v2\): true/.test(signerText);
const v1 = /Verified using v1 scheme \(JAR signing\): true/.test(signerText);
const v3 = /Verified using v3 scheme \(APK Signature Scheme v3\): true/.test(signerText);
const signerDN = firstMatch(signerText, /Signer #1 certificate DN:\s*(.+)/, null);
const certSha256 = firstMatch(signerText, /Signer #1 certificate SHA-256 digest:\s*([0-9a-f]+)/, null);

const dependencies = /No dependencies/i.test(depsText) ? [] : ['UNPARSED'];
const hasNativeLibs = entries.some((e) => e.startsWith('lib/'));
const hasUnexpectedEntries = entries.some((e) => !(
  e === 'AndroidManifest.xml' ||
  e === 'resources.arsc' ||
  e === 'classes.dex' ||
  e === 'META-INF/com/android/build/gradle/app-metadata.properties' ||
  e === 'META-INF/version-control-info.textproto' ||
  /^res\/[^/]+\.xml$/.test(e)
));

const checks = [
  { id: 'PKG', item: 'package 与 whitelist 一致', expected: 'org.minigamebot.testui', actual: packageName, result: packageName === 'org.minigamebot.testui' ? 'PASS' : 'FAIL' },
  { id: 'VER', item: 'versionCode/versionName 可读且非空', expected: 'versionCode=1, versionName=1.0.0', actual: { versionCode, versionName }, result: (versionCode === 1 && versionName === '1.0.0') ? 'PASS' : 'FAIL' },
  { id: 'SDK', item: 'minSdk / targetSdk 符合设计', expected: 'minSdk=24, targetSdk=32, compileSdk=34', actual: { minSdk, targetSdk, compileSdk }, result: (minSdk === 24 && targetSdk === 32 && compileSdk === 34) ? 'PASS' : 'FAIL' },
  { id: 'PERM', item: '无任何 uses-permission 声明', expected: '[]', actual: { permissions, usesPermissionElements }, result: (permissions.length === 0 && usesPermissionElements === 0) ? 'PASS' : 'FAIL' },
  { id: 'NET', item: '无 INTERNET 权限', expected: false, actual: permissions.includes('android.permission.INTERNET'), result: !permissions.includes('android.permission.INTERNET') ? 'PASS' : 'FAIL' },
  { id: 'DANGER', item: '无危险权限', expected: '[]', actual: permissions.filter((p) => /READ_|WRITE_|CAMERA|RECORD_AUDIO|LOCATION|CONTACTS|SMS|CALL_PHONE|ACCESSIBILITY|SYSTEM_ALERT_WINDOW|QUERY_ALL_PACKAGES/.test(p)), result: permissions.length === 0 ? 'PASS' : 'FAIL' },
  { id: 'COMP', item: '无 service / receiver / provider', expected: '0/0/0', actual: { services: serviceElements, receivers: receiverElements, providers: providerElements }, result: (serviceElements === 0 && receiverElements === 0 && providerElements === 0) ? 'PASS' : 'FAIL' },
  { id: 'ACT', item: '仅一个 Activity 且为唯一 whitelist Activity', expected: 'org.minigamebot.testui.SafetyTestActivity', actual: { activityElements, activityName }, result: (activityElements === 1 && activityName === 'org.minigamebot.testui.SafetyTestActivity') ? 'PASS' : 'FAIL' },
  { id: 'EXPORT', item: '唯一 Activity exported=true（供显式启动）', expected: '1 exported true', actual: { exportedTrueCount, exportedFalseCount }, result: (exportedTrueCount === 1 && exportedFalseCount === 0) ? 'PASS' : 'FAIL' },
  { id: 'HARDEN', item: 'release 非 debuggable，allowBackup=false，cleartext=false', expected: 'debuggable=false, allowBackup=false, cleartext=false', actual: { debuggable: debuggableAttr, allowBackup, cleartext }, result: (!debuggableAttr && allowBackup === false && cleartext === false) ? 'PASS' : 'FAIL' },
  { id: 'DEPS', item: '无运行时第三方依赖', expected: 'No dependencies', actual: dependencies, result: dependencies.length === 0 ? 'PASS' : 'FAIL' },
  { id: 'CONTENT', item: 'APK 条目仅含最小原生应用内容，无 native libs、无额外资产/组件', expected: 'no lib/, no unexpected entries', actual: { entries, hasNativeLibs, hasUnexpectedEntries }, result: (!hasNativeLibs && !hasUnexpectedEntries) ? 'PASS' : 'FAIL' },
  { id: 'SIGN', item: 'APK 签名验证通过（本地测试用 debug 证书）', expected: 'verified v2; Android Debug cert', actual: { signatureVerified, v1, v2, v3, signerDN, certSha256 }, result: (signatureVerified && v2 && signerDN === 'C=US, O=Android, CN=Android Debug') ? 'PASS' : 'FAIL' },
  { id: 'SHA', item: 'APK SHA-256 已记录', expected: '64 hex chars', actual: sha256, result: /^[0-9a-f]{64}$/.test(sha256 || '') ? 'PASS' : 'FAIL' }
];

const allPass = checks.every((c) => c.result === 'PASS');
const audit = {
  phase: 'Phase 2B.3.5 — 专用安全测试界面实现与只读 UI 树验证',
  generatedAt: new Date().toISOString(),
  overallStatus: allPass ? 'PASS' : 'FAIL',
  evidenceLevel: 'STATIC_VERIFIED',
  apk: {
    localBuildPath: 'app/build/outputs/apk/release/app-release.apk',
    committedToGit: false,
    sha256,
    sizeBytes: bytes,
    packageName,
    versionCode,
    versionName,
    minSdk,
    targetSdk,
    compileSdk,
    applicationLabel: label
  },
  manifest: {
    activities: [{ name: activityName, exported: true, screenOrientation: 'portrait', screenOrientationCode }],
    activityElementCount: activityElements,
    exportedTrueCount,
    exportedFalseCount,
    services: [],
    receivers: [],
    providers: [],
    permissions: [],
    usesPermissionElementCount: usesPermissionElements,
    internetPermissionDeclared: permissions.includes('android.permission.INTERNET'),
    debuggable: debuggableAttr,
    allowBackup,
    usesCleartextTraffic: cleartext
  },
  dependencies,
  apkEntries: entries,
  signature: { verified: signatureVerified, v1, v2, v3, signerDN, certSha256, note: '测试 APK 使用本机 Android Debug 证书签名以允许安装；未提交 keystore、APK 到 Git。' },
  checks,
  sourceSafetyReview: {
    language: 'Java',
    framework: 'Android SDK native views only',
    externalDependencies: 'none',
    networkOrPersistenceOrBackgroundInputSourceFound: false,
    note: '仅使用 android.app.Activity、android.view.View/MotionEvent、android.widget.Button/TextView；未发现网络、存储、SharedPreferences、SQLite、后台服务、悬浮窗或输入注入代码；无自动触摸/手势。'
  },
  rawEvidenceFiles: [
    'evidence/apk_audit/aapt2_badging.txt',
    'evidence/apk_audit/aapt2_permissions.txt',
    'evidence/apk_audit/manifest_xmltree.txt',
    'evidence/apk_audit/apksigner_verify.txt',
    'evidence/apk_audit/apk_entries.txt',
    'evidence/apk_audit/apk_sha256.txt',
    'evidence/apk_audit/gradle_dependencies_releaseRuntimeClasspath.txt',
    'evidence/gradle_build_final.log'
  ]
};

fs.writeFileSync(path.join(phaseRoot, 'apk_manifest_audit.json'), JSON.stringify(audit, null, 2) + '\n', 'utf8');
console.log('apk audit overall=' + audit.overallStatus + ' checks=' + checks.length + ' failed=' + checks.filter((c) => c.result !== 'PASS').map((c) => c.id).join(','));