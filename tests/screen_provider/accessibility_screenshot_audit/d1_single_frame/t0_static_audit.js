'use strict';

/**
 * Phase 2B.2.3.3 — T0 静态审计（宿主 Node.js 运行，不在 Android/Bot.js 内运行）。
 *
 * 只做本地静态读取与证据归档：
 * - 读取从 Bot.js 1.0.4 APK 解出的 assets/v8/built_in_modules/accessibility.js、image.js、libautojs9.d.ts
 *   以及临时 androguard 输出 dex_evidence.json（APK 副本不修改、不提交）。
 * - 输出 evidence/run1/t0_static_audit.json：文件哈希、源码行号与片段、公开类型声明、
 *   DEX 字节码证据及安全 API 结论。
 * - 不连接设备、不调用截图 API、不修改任何正式代码或历史证据。
 *
 * 用法：node t0_static_audit.js [extractDir]
 * 默认 extractDir = D:\\botjs\\audit\\d1_static（本机临时静态审计目录，不入库）。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const extractDir = process.argv[2] || process.env.T0_EXTRACT_DIR || 'D:\\botjs\\audit\\d1_static';
const outDir = path.join(__dirname, 'evidence', 'run1');
fs.mkdirSync(outDir, { recursive: true });

function sha256File(p) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(p));
  return h.digest('hex');
}

function readText(name) {
  const p = path.join(extractDir, name);
  const buf = fs.readFileSync(p);
  return { path: p, size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), text: buf.toString('utf8'), lines: buf.toString('utf8').split('\n') };
}

function findLines(file, patterns) {
  const out = {};
  for (const key of Object.keys(patterns)) {
    const re = patterns[key];
    out[key] = [];
    for (let i = 0; i < file.lines.length; i++) {
      if (re.test(file.lines[i])) {
        out[key].push({ line: i + 1, text: file.lines[i].trim() });
      }
    }
  }
  return out;
}

function errorSummary(e) {
  return { name: e && e.name ? String(e.name) : 'Error', message: e && e.message ? String(e.message) : String(e) };
}

const result = {
  test: 'phase_2b_2_3_3_t0_static_audit',
  phase: 'Phase 2B.2.3.3 — D1 single-frame accessibility screenshot',
  startedAt: new Date().toISOString(),
  finishedAt: null,
  host: {
    nodeVersion: process.version,
    platform: process.platform,
    extractDir: extractDir,
    note: 'Host-side static audit only; no ADB/Bot.js/MCP call and no screenshot call from this script.'
  },
  errors: [],
  files: {},
  checks: {},
  dex: null,
  conclusions: {},
  limitations: []
};

function check(name, pass, detail) {
  result.checks[name] = { pass: !!pass, detail: detail || null };
}

try {
  const apkPath = process.env.T0_APK_PATH || 'D:\\botjs\\audit\\org.botjs.app-1.0.4-base.apk';
  let apkMeta = null;
  if (fs.existsSync(apkPath)) {
    const st = fs.statSync(apkPath);
    apkMeta = { path: apkPath, sizeBytes: st.size, sha256: sha256File(apkPath) };
  } else {
    result.errors.push({ label: 'apkMeta', error: { message: 'APK copy not found at ' + apkPath } });
  }

  const acc = readText('accessibility.js');
  const img = readText('image.js');
  const dts = readText('libautojs9.d.ts');
  result.files = {
    apkCopy: apkMeta,
    accessibilityJs: { path: acc.path, assetPath: 'assets/v8/built_in_modules/accessibility.js', sizeBytes: acc.size, sha256: acc.sha256 },
    imageJs: { path: img.path, assetPath: 'assets/v8/built_in_modules/image.js', sizeBytes: img.size, sha256: img.sha256 },
    libautojs9Dts: { path: dts.path, assetPath: 'libautojs9.d.ts', sizeBytes: dts.size, sha256: dts.sha256 }
  };

  // ---- accessibility.js ----
  const accLines = findLines(acc, {
    exportsAccessibility: /exports\.accessibility\s*=\s*accessibilityInternal/,
    accessibilityImplInstance: /AccessibilityImpl\.instance\s*=\s*new AccessibilityImpl\(\)/,
    classAccessibilityImpl: /class AccessibilityImpl\b/,
    exportsTakeScreenshot: /exports\.takeScreenshot\s*=\s*takeScreenshot/,
    takeScreenshotFunction: /^\s*function takeScreenshot\(displayId = 0\)/,
    takeScreenshotAwaiter: /return __awaiter\(this, void 0, void 0, function\* \(\) \{/,
    takeScreenshotRequiresService: /const service = accessibilityInternal\.requiresService\(\);/,
    takeScreenshotGlobalsCall: /const bitmap = yield accessibilityGlobals\.takeScreenshot\(service, displayId\);/,
    takeScreenshotNullCheck: /if \(!bitmap\)/,
    takeScreenshotOfBitmap: /const image = image_1\.Image\.ofBitmap\(bitmap\);/,
    takeScreenshotBitmapRecycle: /bitmap\.recycle\(\);/,
    takeScreenshotReturn: /return image;/
  });

  const classStart = acc.lines.findIndex(l => /class AccessibilityImpl\b/.test(l));
  const classEnd = acc.lines.findIndex((l, i) => i > classStart && /^AccessibilityImpl\.instance = new AccessibilityImpl/.test(l.trim()));
  const classBody = classStart >= 0 && classEnd > classStart ? acc.lines.slice(classStart, classEnd).join('\n') : '';
  const implHasTakeScreenshotMethod = /(^|\n)\s*(async\s+)?takeScreenshot\s*\(/.test(classBody);
  const implHasTakeScreenshotProp = /(^|\n)\s*takeScreenshot\s*=/.test(classBody);
  const accFnLine = accLines.takeScreenshotFunction.length ? accLines.takeScreenshotFunction[0].line : -1;
  const accFnSlice = accFnLine > 0 ? acc.lines.slice(accFnLine - 1, accFnLine + 14) : [];
  const nearAcc = (re) => accFnSlice.map((t, idx) => ({ line: accFnLine + idx, text: t.trim() })).filter(x => re.test(x.text));
  const tsNear = {
    requiresService: nearAcc(/const service = accessibilityInternal\.requiresService\(\);/),
    globalsCall: nearAcc(/const bitmap = yield accessibilityGlobals\.takeScreenshot\(service, displayId\);/),
    nullCheck: nearAcc(/if \(!bitmap\)/),
    ofBitmap: nearAcc(/const image = image_1\.Image\.ofBitmap\(bitmap\);/),
    bitmapRecycle: nearAcc(/^bitmap\.recycle\(\);$/),
    returnImage: nearAcc(/^return image;$/)
  };
  check('accessibilityJsExportsInstance', accLines.exportsAccessibility.length === 1, accLines.exportsAccessibility);
  check('accessibilityJsExportsModuleTakeScreenshot', accLines.exportsTakeScreenshot.length === 1, accLines.exportsTakeScreenshot);
  check('accessibilityJsTakeScreenshotIsAsyncAwaiter', accFnLine > 0 && accLines.takeScreenshotAwaiter.some(x => x.line > accFnLine && x.line <= accFnLine + 3), {
    functionLine: accLines.takeScreenshotFunction, awaiterLine: accLines.takeScreenshotAwaiter.slice(0, 3)
  });
  check('accessibilityJsTakeScreenshotCallsGlobalsAndRecyclesBitmap', tsNear.requiresService.length === 1 && tsNear.globalsCall.length === 1 && tsNear.nullCheck.length === 1 && tsNear.ofBitmap.length === 1 && tsNear.bitmapRecycle.length === 1 && tsNear.returnImage.length === 1, tsNear);
  check('accessibilityImplClassBodyHasNoTakeScreenshotMethod', !implHasTakeScreenshotMethod && !implHasTakeScreenshotProp, {
    classStartLine: classStart >= 0 ? classStart + 1 : null,
    classEndLine: classEnd >= 0 ? classEnd + 1 : null,
    hasMethodDeclaration: implHasTakeScreenshotMethod,
    hasPropertyAssignment: implHasTakeScreenshotProp,
    note: 'Static source review only; T1 must dynamically check typeof accessibilityInstance.takeScreenshot.'
  });

  // ---- image.js ----
  const imgLines = findLines(img, {
    classImage: /^\s*class Image\b/,
    widthGetter: /^\s*get width\(\)/,
    heightGetter: /^\s*get height\(\)/,
    recycleMethod: /^\s*recycle\(\)\s*\{/,
    recycleDoc: /回收图像对象。回收后不应对本对象进行任何操作/,
    ofBitmap: /^\s*static ofBitmap\(bitmap\)/,
    ofArgbBitmap: /^\s*static of_ARGB_8888_Bitmap\(bitmap\)/,
    bitmapConfigCheck: /config\.equals\(classes\.ARGB_8888\)/,
    bitmapCopy: /bitmap\.copy\(classes\.ARGB_8888, false\)/,
    bitmapToMat: /Utils\.bitmapToMat\(bitmap, javaMat\)/,
    cvtColor: /new Image\(mat\.cvtColor\(cv\.COLOR_RGBA2BGRA\)\)/,
    exportsImage: /^exports\.Image = Image;/,
    readImageSync: /^\s*function readImageSync\(file\)/,
    readDecodeFile: /const bitmap = classes\.BitmapFactory\.decodeFile\(file\);/,
    readOfBitmap: /const img = Image\.ofBitmap\(bitmap\);/,
    exportsReadImageSync: /^exports\.readImageSync = readImageSync;/,
    writeImageSync: /^\s*function writeImageSync\(img, file, quality = 100\)/,
    writePngCase: /case '\.png':/,
    writeCompressPng: /writeImageSyncImpl\(img, file, quality, classes\.CompressFormat\.PNG\);/,
    writeImageSyncImpl: /^\s*function writeImageSyncImpl\(img, file, quality, config\)/,
    toBitmap: /bitmap = img\.toBitmap\(\);/,
    compress: /bitmap\.compress\(config, quality, fos\);/,
    finallyRecycle: /bitmap === null \|\| bitmap === void 0 \? void 0 : bitmap\.recycle\(\);/,
    exportsWriteImageSync: /^exports\.writeImageSync = writeImageSync;/
  });
  const imgClassLine = imgLines.classImage.length ? imgLines.classImage[0].line : -1;
  const imgClassEndLine = imgLines.exportsImage.length ? imgLines.exportsImage[0].line : -1;
  const imgClassSlice = imgClassLine > 0 && imgClassEndLine > imgClassLine ? img.lines.slice(imgClassLine - 1, imgClassEndLine) : [];
  const inImgClass = (re) => imgClassSlice.map((t, idx) => ({ line: imgClassLine + idx, text: t.trim() })).filter(x => re.test(x.text));
  const widthInClass = inImgClass(/^get width\(\)/);
  const heightInClass = inImgClass(/^get height\(\)/);
  const recycleInClass = inImgClass(/^recycle\(\)\s*\{/);
  const recycleDocInClass = inImgClass(/回收图像对象。回收后不应对本对象进行任何操作/);
  check('imageJsImageClassAndGetters', imgClassLine > 0 && imgClassEndLine > imgClassLine && widthInClass.length === 1 && heightInClass.length === 1, {
    classImage: imgLines.classImage, widthGetter: widthInClass, heightGetter: heightInClass, exportsImage: imgLines.exportsImage
  });
  check('imageJsPublicRecycle', imgClassLine > 0 && recycleInClass.length === 1 && recycleDocInClass.length >= 1, { recycleMethod: recycleInClass, recycleDoc: recycleDocInClass.slice(0, 2), classRange: [imgClassLine, imgClassEndLine] });
  check('imageJsOfBitmapCopiesToMatAndDoesNotHoldAndroidBitmap', imgLines.ofBitmap.length === 1 && imgLines.ofArgbBitmap.length === 1 && imgLines.bitmapConfigCheck.length === 1 && imgLines.bitmapCopy.length === 1 && imgLines.bitmapToMat.length === 1 && imgLines.cvtColor.length === 1, {
    ofBitmap: imgLines.ofBitmap, ofArgbBitmap: imgLines.ofArgbBitmap, bitmapConfigCheck: imgLines.bitmapConfigCheck, bitmapCopy: imgLines.bitmapCopy, bitmapToMat: imgLines.bitmapToMat, cvtColor: imgLines.cvtColor
  });
  const readSliceStart = imgLines.readImageSync.length ? imgLines.readImageSync[0].line : -1;
  const readSlice = readSliceStart > 0 ? img.lines.slice(readSliceStart - 1, readSliceStart + 10) : [];
  const readTextJoined = readSlice.join('\n');
  const readHasDecodeFile = /BitmapFactory\.decodeFile\(file\)/.test(readTextJoined);
  const readHasOfBitmap = /Image\.ofBitmap\(bitmap\)/.test(readTextJoined);
  const readHasExplicitRecycle = /bitmap\.recycle\(\)/.test(readSlice.map(l => l.trim()).join('\n'));
  check('imageJsReadImageSyncPublic', imgLines.readImageSync.length === 1 && readHasDecodeFile && readHasOfBitmap && imgLines.exportsReadImageSync.length === 1, {
    readImageSync: imgLines.readImageSync, decodeFile: imgLines.readDecodeFile, ofBitmap: imgLines.readOfBitmap, exports: imgLines.exportsReadImageSync,
    explicitBitmapRecycleInReadImageSync: readHasExplicitRecycle,
    staticObservation: 'readImageSync 源码在 decodeFile 后没有显式 bitmap.recycle()；属于模块自身潜在 bitmap 生命周期风险，不在本阶段修改，也不能通过私有 API 绕过。'
  });
  const writeFnStart = imgLines.writeImageSync.length ? imgLines.writeImageSync[0].line : -1;
  const writeFnSlice = writeFnStart > 0 ? img.lines.slice(writeFnStart - 1, writeFnStart + 20) : [];
  const writeImplStart = imgLines.writeImageSyncImpl.length ? imgLines.writeImageSyncImpl[0].line : -1;
  const writeImplSlice = writeImplStart > 0 ? img.lines.slice(writeImplStart - 1, writeImplStart + 15) : [];
  const inSlice = (slice, startLine, re) => slice.map((t, idx) => ({ line: startLine + idx, text: t.trim() })).filter(x => re.test(x.text));
  const writeInfo = {
    fn: imgLines.writeImageSync,
    pngCaseInSync: inSlice(writeFnSlice, writeFnStart, /case '\.png':/),
    pngCompressInSync: inSlice(writeFnSlice, writeFnStart, /writeImageSyncImpl\(img, file, quality, classes\.CompressFormat\.PNG\);/),
    impl: imgLines.writeImageSyncImpl,
    toBitmapInImpl: inSlice(writeImplSlice, writeImplStart, /bitmap = img\.toBitmap\(\);/),
    compressInImpl: inSlice(writeImplSlice, writeImplStart, /bitmap\.compress\(config, quality, fos\);/),
    finallyRecycleInImpl: inSlice(writeImplSlice, writeImplStart, /bitmap === null \|\| bitmap === void 0 \? void 0 : bitmap\.recycle\(\);/),
    exports: imgLines.exportsWriteImageSync
  };
  check('imageJsWriteImageSyncPngPublic', writeFnStart > 0 && writeImplStart > 0 && writeInfo.pngCaseInSync.length === 1 && writeInfo.pngCompressInSync.length === 1 && writeInfo.toBitmapInImpl.length === 1 && writeInfo.compressInImpl.length === 1 && writeInfo.finallyRecycleInImpl.length === 1 && imgLines.exportsWriteImageSync.length === 1, writeInfo);

  // ---- libautojs9.d.ts ----
  const dtsLines = findLines(dts, {
    accessibilityModule: /declare module "accessibility" \{/,
    takeScreenshotDecl: /export function takeScreenshot\(displayId\?: number\): Promise<Image>;/,
    imageModule: /declare module "image" \{/,
    imageClass: /export class Image\b/,
    widthDecl: /get width\(\): number;/,
    heightDecl: /get height\(\): number;/,
    recycleDecl: /recycle\(\): void;/,
    readImageSyncDecl: /export function readImageSync\(file: string\): Image;/,
    writeImageSyncDecl: /export function writeImageSync\(img: Image, file: string, quality\?: number\): void;/
  });
  check('dtsDeclaresPublicApis', dtsLines.accessibilityModule.length === 1 && dtsLines.takeScreenshotDecl.length === 1 && dtsLines.imageModule.length === 1 && dtsLines.imageClass.length === 1 && dtsLines.widthDecl.length >= 1 && dtsLines.heightDecl.length >= 1 && dtsLines.recycleDecl.length >= 1 && dtsLines.readImageSyncDecl.length === 1 && dtsLines.writeImageSyncDecl.length === 1, {
    accessibilityModule: dtsLines.accessibilityModule, takeScreenshotDecl: dtsLines.takeScreenshotDecl, imageModule: dtsLines.imageModule, imageClass: dtsLines.imageClass,
    widthDecl: dtsLines.widthDecl.slice(0, 3), heightDecl: dtsLines.heightDecl.slice(0, 3), recycleDecl: dtsLines.recycleDecl.slice(0, 3),
    readImageSyncDecl: dtsLines.readImageSyncDecl, writeImageSyncDecl: dtsLines.writeImageSyncDecl
  });

  // ---- DEX evidence (trimmed) ----
  const dexPath = path.join(extractDir, 'dex_evidence.json');
  if (fs.existsSync(dexPath)) {
    const raw = JSON.parse(fs.readFileSync(dexPath, 'utf8'));
    const pick = (cls, methods, filter) => {
      const info = raw.classes[cls];
      if (!info) return null;
      const out = { dex_file: info.dex_file, dex_sha256: info.dex_sha256, class: info.class, superclass: info.superclass, fields: info.fields, methods: {} };
      for (const m of methods) {
        const found = info.methods[m];
        if (!found) continue;
        out.methods[m] = {
          name: found.name, descriptor: found.descriptor, access: found.access, instruction_count: found.instruction_count,
          instructions: filter ? found.instructions.filter(i => filter(i)) : found.instructions
        };
      }
      return out;
    };
    const interesting = i => /takeScreenshot|V8Promise|AccessibilityService|Bitmap|Handler|Executor|wrapHardwareBuffer|AccessibilityGlobals\$b|AccessibilityGlobals\$a|HardwareBuffer|ColorSpace|resolve|reject|invoke|create|check-cast|new-instance|return/.test(i.output);
    result.dex = {
      source: dexPath,
      apk_sha256: raw.apk_sha256,
      apk_size_bytes: raw.apk_size_bytes,
      classes: {
        accessibilityGlobals: pick('Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;', ['takeScreenshot(Lcom/stardust/view/accessibility/AccessibilityService; I)Lorg/autojs/autojspro/v8/util/V8Promise;'], null),
        accessibilityGlobalsA: pick('Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals$a;', ['call(Ljava/lang/Object;)V'], interesting),
        accessibilityGlobalsB: pick('Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals$b;', ['invokeSuspend(Ljava/lang/Object;)Ljava/lang/Object;', 'create(Ljava/lang/Object; Lcom/stardust/obf/bot_u3/d;)Lcom/stardust/obf/bot_u3/d;', 'invoke(Ljava/lang/Object; Ljava/lang/Object;)Ljava/lang/Object;'], interesting)
      }
    };
    const b = result.dex.classes.accessibilityGlobalsB;
    const bIns = b && b.methods['invokeSuspend(Ljava/lang/Object;)Ljava/lang/Object;'] ? b.methods['invokeSuspend(Ljava/lang/Object;)Ljava/lang/Object;'].instructions.map(i => i.output) : [];
    const a = raw.classes['Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;'];
    const aM = a && a.methods['takeScreenshot(Lcom/stardust/view/accessibility/AccessibilityService; I)Lorg/autojs/autojspro/v8/util/V8Promise;'];
    check('dexShowsTakeScreenshotPromiseAndAccessibilityServiceApi', !!aM && aM.instructions.some(i => /V8Promise/.test(i.output)) && aM.instructions.some(i => /AccessibilityGlobals\$b/.test(i.output)) && bIns.some(x => /AccessibilityService;->takeScreenshot\(I Ljava\/util\/concurrent\/Executor; Landroid\/accessibilityservice\/AccessibilityService\$TakeScreenshotCallback;\)V/.test(x)) && bIns.some(x => /wrapHardwareBuffer/.test(x)) && bIns.some(x => /V8Promise;->resolve/.test(x)) && bIns.some(x => /V8Promise;->reject/.test(x)), {
      takeScreenshotMethodInstructions: aM ? aM.instructions : null,
      callbackSuspendInterestingInstructions: bIns
    });
  } else {
    result.errors.push({ label: 'dexEvidence', error: { message: 'dex_evidence.json not found at ' + dexPath } });
  }

  result.conclusions = {
    moduleNamespaceTakeScreenshot: {
      present: accLines.exportsTakeScreenshot.length === 1,
      asyncReturnsPromise: accLines.takeScreenshotAwaiter.length >= 1,
      implementation: 'assets/v8/built_in_modules/accessibility.js:823-836 (exports.takeScreenshot = takeScreenshot)',
      nativePath: 'assets/v8/built_in_modules/accessibility.js:827 -> AccessibilityGlobals.takeScreenshot(service, displayId) -> classes6.dex AccessibilityGlobals.takeScreenshot -> AccessibilityGlobals$b.invokeSuspend -> AccessibilityService.takeScreenshot(displayId, Executor, TakeScreenshotCallback) -> Bitmap.wrapHardwareBuffer -> V8Promise.resolve/reject'
    },
    accessibilityInstanceTakeScreenshot: {
      staticallyPresent: implHasTakeScreenshotMethod || implHasTakeScreenshotProp,
      expectedTypeof: (implHasTakeScreenshotMethod || implHasTakeScreenshotProp) ? 'function (predicted)' : 'undefined (predicted)',
      note: 'AccessibilityImpl 类体（accessibility.js 151-399）没有 takeScreenshot 方法；模块命名为 exports.accessibility（实例）与 exports.takeScreenshot（模块级函数）分离。任务书要求的 accessibilityInstance.takeScreenshot 是否成立必须由 T1 动态读取确认；若不成立，按任务书标记 BLOCKED，禁止改为调用 accessibilityModule.takeScreenshot 绕过条件。'
    },
    returnObject: {
      type: 'Promise<Image>（T0 静态：accessibility.js async function + libautojs9.d.ts:7542 Promise<Image>）',
      imageClass: 'Image（image.js:165；由 Image.ofBitmap(bitmap) 创建，内部持有 OpenCV Mat 的独立副本）',
      widthApi: 'image.width getter（image.js:197-199；d.ts:3391）',
      heightApi: 'image.height getter（image.js:209-211；d.ts:3401）'
    },
    pngSave: {
      api: 'image.writeImageSync(image, pngPath, 100)（image.js:768-784；d.ts:3744）',
      extension: '必须使用 .png（writeImageSync 的 case .png 调用 CompressFormat.PNG 后 break；.webp 分支缺少 break，不使用）',
      internalBehavior: 'writeImageSyncImpl 中 img.toBitmap() 压缩后 finally 显式 bitmap.recycle() 并 fos.close()（image.js:740-751）'
    },
    pngReread: {
      api: 'image.readImageSync(pngPath)（image.js:614-623；d.ts:3670）',
      returns: 'Image；宽高通过 .width/.height 读取并与原图比较',
      staticObservation: 'readImageSync 解码得到的 bitmap 在源码中未显式 recycle（模块实现细节，属于潜在资源风险，不通过私有 API 修改或绕过）'
    },
    imageRelease: {
      publicMethod: 'Image.prototype.recycle()（image.js:543-546；d.ts:3641）',
      doc: '回收图像对象。回收后不应对本对象进行任何操作。',
      safeUsage: '在 PNG 保存和 readImageSync 复读并读取完宽高之后，对原 Image 与复读 Image 分别调用公开 recycle()，并捕获/记录异常；不得访问私有 _mat，不猜测其他释放方法。'
    },
    taskBookPreconditions: {
      requiredInstanceTypeofTakeScreenshot: 'function',
      staticPrediction: 'accessibilityInstance.takeScreenshot 预计为 undefined（模块实例没有此方法；模块级 exports.takeScreenshot 为 function）',
      gate: 'T1 动态读取为准；若 typeof accessibilityInstance.takeScreenshot !== "function"，必须标记 BLOCKED 且不得调用任何截图 API'
    }
  };
  result.limitations = [
    'T0 只做静态审计；未调用设备/Bot.js 运行时 API，未调用任何截图 API。',
    '源码来自 APK 副本解压的 JS 与类型声明；DEX 字节码由 androguard 4.1.4 读取 classes6.dex 得到。',
    'readImageSync 内部解码 bitmap 未显式 recycle，以及 Android HardwareBuffer/Bitmap.wrapHardwareBuffer 的底层生命周期不在公开 API 文档中，保留为资源风险观察项。',
    '在 T1 动态确认 accessibilityInstance.takeScreenshot 之前，不能仅凭静态结论调用任何截图 API。'
  ];
} catch (e) {
  result.errors.push({ label: 't0_static_audit', error: errorSummary(e), stack: e && e.stack ? String(e.stack) : null });
}

result.finishedAt = new Date().toISOString();
result.errorOccurred = result.errors.length > 0;
const outFile = path.join(outDir, 't0_static_audit.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log('[T0] wrote ' + outFile);
console.log('[T0] checks=' + Object.keys(result.checks).map(k => k + ':' + (result.checks[k].pass ? 'PASS' : 'FAIL')).join(' '));
console.log('[T0] errors=' + result.errors.length + ' staticInstanceHasTakeScreenshot=' + (result.conclusions && result.conclusions.accessibilityInstanceTakeScreenshot ? result.conclusions.accessibilityInstanceTakeScreenshot.staticallyPresent : 'n/a'));
if (result.errors.length > 0) process.exitCode = 2;