'use strict';

// Phase 2B.2.3.4 — T2: the one and only permitted module-level screenshot call in this phase.
//
// Safety boundary:
// - Exactly ONE screenshot call site in this file: the module-level function exported by
//   require('accessibility'). The instance object does not expose this method.
// - Self-checks the same T1 preconditions before any screenshot call:
//   instance.enabled === true, instance.service != null,
//   typeof accessibilityModule.takeScreenshot === 'function',
//   typeof imageModule.writeImageSync === 'function',
//   typeof imageModule.readImageSync === 'function'.
//   If any check fails, writes BLOCKED result and does NOT call the screenshot API.
// - Awaits the returned Promise once; no retry, no second call, no loop.
// - Uses only T0-confirmed public image APIs: image.width, image.height,
//   imageModule.writeImageSync(image, pngPath, 100), imageModule.readImageSync(pngPath),
//   and Image.prototype.recycle() after all reads are done.
// - Does NOT call enableService/requiresService/clearCache/getServiceAsync/requestScreenCapture/
//   ScreenCapturer/MediaProjection, does NOT stop engines/processes, does NOT change settings.
// - Writes a pending marker immediately before the call. If the call hangs, the pending marker
//   remains for host inspection; no retry or cleanup is attempted.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const startedAt = new Date().toISOString();
const startedMs = Date.now();
const errors = [];

function errorSummary(e) {
  return {
    name: e && e.name ? String(e.name) : 'Error',
    message: e && e.message ? String(e.message) : String(e)
  };
}

function safeTypeOf(value) {
  if (value === null) return 'null';
  return typeof value;
}

function primitiveValue(value) {
  const t = typeof value;
  if (value === null || value === undefined) return null;
  if (t === 'boolean' || t === 'number' || t === 'string') return value;
  return null;
}

function readProcCmdline() {
  try {
    return fs.readFileSync('/proc/self/cmdline', 'utf8').replace(/\0/g, ' ').trim();
  } catch (_) {
    return null;
  }
}

function readEngineId() {
  try {
    const engines = require('engines');
    const engine = engines.myEngine();
    return engine && engine.id !== undefined ? engine.id : null;
  } catch (e) {
    errors.push({ label: 'engines.myEngine', error: errorSummary(e) });
    return null;
  }
}

function sha256File(p) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(p));
  return h.digest('hex');
}

function safeObjectMeta(value) {
  const meta = { typeOf: safeTypeOf(value), objectToString: null, constructorName: null };
  if (value !== null && value !== undefined) {
    try { meta.objectToString = Object.prototype.toString.call(value); } catch (_) {}
    try {
      meta.constructorName = value && value.constructor && value.constructor.name
        ? String(value.constructor.name)
        : null;
    } catch (_) {}
  }
  return meta;
}

const result = {
  test: 'phase_2b_2_3_4_t2_module_api_single_frame',
  phase: 'Phase 2B.2.3.4 — D1 module-level Accessibility Screenshot single-frame verification',
  startedAt: startedAt,
  finishedAt: null,
  durationMs: null,
  runtime: {
    nodeVersion: process.version,
    processPid: process.pid,
    ppid: process.ppid,
    argv: process.argv.slice(),
    cwd: process.cwd(),
    filename: typeof __filename === 'string' ? __filename : null,
    procCmdline: readProcCmdline(),
    autojsproVersion: process.versions && process.versions.autojspro ? process.versions.autojspro : null,
    myEngineId: readEngineId()
  },
  modules: {
    accessibilityLoaded: false,
    accessibilityLoadError: null,
    accessibilityExportPresent: false,
    accessibilityExportType: null,
    takeScreenshotType: null,
    imageLoaded: false,
    imageLoadError: null,
    writeImageSyncType: null,
    readImageSyncType: null
  },
  preconditions: {
    instanceEnabledTrue: false,
    serviceNonNull: false,
    moduleTakeScreenshotIsFunction: false,
    writeImageSyncIsFunction: false,
    readImageSyncIsFunction: false,
    allPassed: false,
    blocked: false,
    blockedReason: null
  },
  screenshot: {
    attempted: false,
    callSite: 'module-level accessibility takeScreenshot export',
    callCount: 0,
    callStartedAt: null,
    callFinishedAt: null,
    callDurationMs: null,
    returnedPromise: null,
    synchronousThrow: null,
    resolved: false,
    rejected: false,
    error: null,
    resultMeta: null,
    nonPromiseReturn: false
  },
  image: {
    valid: false,
    width: null,
    height: null,
    widthType: null,
    heightType: null,
    meta: null,
    readError: null
  },
  png: {
    path: null,
    existedBeforeSave: null,
    saveAttempted: false,
    saved: false,
    saveDurationMs: null,
    fileSizeBytes: null,
    sha256: null,
    error: null
  },
  reread: {
    attempted: false,
    success: false,
    readDurationMs: null,
    width: null,
    height: null,
    widthType: null,
    heightType: null,
    meta: null,
    dimensionsMatch: null,
    error: null
  },
  release: {
    publicMethodName: 'recycle',
    publicMethodConfirmed: false,
    publicMethodType: null,
    original: { called: false, succeeded: false, error: null },
    reread: { called: false, succeeded: false, error: null },
    accessAfterRelease: 'not accessed; public source doc states object should not be used after recycle',
    notes: 'T0 static audit in Phase 2B.2.3.3 confirmed Image.prototype.recycle() as public API (image.js:543-546, d.ts:3641).'
  },
  errorOccurred: false,
  errors: errors,
  safety: {
    calledTakeScreenshotCount: 0,
    calledModuleTakeScreenshot: false,
    calledInstanceTakeScreenshot: false,
    calledEnableService: false,
    calledRequiresService: false,
    calledClearCache: false,
    calledGetServiceAsync: false,
    calledRequestScreenCapture: false,
    calledScreenCapturer: false,
    calledMediaProjection: false,
    calledAdbScreencap: false,
    accessedPrivateImageFields: false,
    modifiedSystemState: false,
    stoppedEngine: false
  }
};

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const pendingFile = path.join(outDir, 't2_module_api_single_frame.pending.json');
const resultFile = path.join(outDir, 't2_module_api_single_frame.result.json');
const pngPath = path.join(outDir, 'd1_module_api_single_frame.png');
result.png.path = pngPath;

function writePending(extra) {
  try {
    fs.writeFileSync(
      pendingFile,
      JSON.stringify(
        Object.assign(
          {
            writtenAt: new Date().toISOString(),
            startedAt: startedAt,
            processPid: process.pid,
            myEngineId: result.runtime.myEngineId,
            pngPath: pngPath
          },
          extra || {}
        ),
        null,
        2
      ) + '\n',
      'utf8'
    );
  } catch (e) {
    errors.push({ label: 'write_pending', error: errorSummary(e) });
  }
}

function writeFinal() {
  result.errorOccurred = errors.length > 0;
  result.finishedAt = new Date().toISOString();
  result.durationMs = Date.now() - startedMs;
  fs.writeFileSync(resultFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
  try {
    if (fs.existsSync(pendingFile)) fs.unlinkSync(pendingFile);
  } catch (_) {}
}

async function main() {
  let accessibilityModule = null;
  let accessibilityInstance = null;
  let imageModule = null;

  try {
    accessibilityModule = require('accessibility');
    result.modules.accessibilityLoaded = true;
    result.modules.takeScreenshotType = typeof accessibilityModule.takeScreenshot;
  } catch (e) {
    result.modules.accessibilityLoadError = errorSummary(e);
    errors.push({ label: 'require(accessibility)', error: result.modules.accessibilityLoadError });
  }

  if (accessibilityModule) {
    try {
      const exported = accessibilityModule.accessibility;
      result.modules.accessibilityExportPresent = exported !== undefined && exported !== null;
      result.modules.accessibilityExportType = safeTypeOf(exported);
      accessibilityInstance = exported;
    } catch (e) {
      errors.push({ label: 'accessibilityModule.accessibility', error: errorSummary(e) });
    }
  }

  try {
    imageModule = require('image');
    result.modules.imageLoaded = true;
    result.modules.writeImageSyncType = typeof imageModule.writeImageSync;
    result.modules.readImageSyncType = typeof imageModule.readImageSync;
  } catch (e) {
    result.modules.imageLoadError = errorSummary(e);
    errors.push({ label: 'require(image)', error: result.modules.imageLoadError });
  }

  // ---- Preconditions: read only; no service methods and no screenshot call ----
  if (accessibilityInstance !== null && accessibilityInstance !== undefined) {
    try {
      result.preconditions.instanceEnabledTrue = accessibilityInstance.enabled === true;
    } catch (e) {
      errors.push({ label: 'preconditions.enabled', error: errorSummary(e) });
    }
    try {
      const service = accessibilityInstance.service;
      result.preconditions.serviceNonNull = service !== null && service !== undefined;
    } catch (e) {
      errors.push({ label: 'preconditions.service', error: errorSummary(e) });
    }
  }
  result.preconditions.moduleTakeScreenshotIsFunction =
    !!accessibilityModule && typeof accessibilityModule.takeScreenshot === 'function';
  result.preconditions.writeImageSyncIsFunction =
    !!imageModule && typeof imageModule.writeImageSync === 'function';
  result.preconditions.readImageSyncIsFunction =
    !!imageModule && typeof imageModule.readImageSync === 'function';

  result.preconditions.allPassed =
    result.preconditions.instanceEnabledTrue &&
    result.preconditions.serviceNonNull &&
    result.preconditions.moduleTakeScreenshotIsFunction &&
    result.preconditions.writeImageSyncIsFunction &&
    result.preconditions.readImageSyncIsFunction;

  if (!result.preconditions.allPassed) {
    result.preconditions.blocked = true;
    const reasons = [];
    if (!result.preconditions.instanceEnabledTrue) reasons.push('accessibilityInstance.enabled !== true');
    if (!result.preconditions.serviceNonNull) reasons.push('accessibilityInstance.service is null/undefined');
    if (!result.preconditions.moduleTakeScreenshotIsFunction) reasons.push('typeof accessibilityModule.takeScreenshot !== "function"');
    if (!result.preconditions.writeImageSyncIsFunction) reasons.push('typeof imageModule.writeImageSync !== "function"');
    if (!result.preconditions.readImageSyncIsFunction) reasons.push('typeof imageModule.readImageSync !== "function"');
    result.preconditions.blockedReason = reasons.join('; ');
    console.log('[T2] BLOCKED before screenshot: ' + result.preconditions.blockedReason);
    writeFinal();
    return;
  }

  try {
    if (fs.existsSync(pngPath)) fs.unlinkSync(pngPath);
  } catch (e) {
    errors.push({ label: 'remove_stale_png', error: errorSummary(e) });
  }
  result.png.existedBeforeSave = fs.existsSync(pngPath);

  // ---- Single screenshot call site (do not duplicate) ----
  result.screenshot.attempted = true;
  result.screenshot.callCount = 1;
  result.safety.calledTakeScreenshotCount = 1;
  result.safety.calledModuleTakeScreenshot = true;
  result.screenshot.callStartedAt = new Date().toISOString();
  const callStartMs = Date.now();
  writePending({ state: 'calling_takeScreenshot', screenshot: result.screenshot });

  let returned;
  try {
    returned = accessibilityModule.takeScreenshot();
  } catch (e) {
    result.screenshot.callFinishedAt = new Date().toISOString();
    result.screenshot.callDurationMs = Date.now() - callStartMs;
    result.screenshot.synchronousThrow = errorSummary(e);
    result.screenshot.error = errorSummary(e);
    errors.push({ label: 'takeScreenshot.syncThrow', error: result.screenshot.synchronousThrow });
    writeFinal();
    console.log('[T2] takeScreenshot threw synchronously: ' + result.screenshot.synchronousThrow.message);
    return;
  }

  const thenable =
    returned !== null &&
    returned !== undefined &&
    (typeof returned === 'object' || typeof returned === 'function') &&
    typeof returned.then === 'function';
  result.screenshot.returnedPromise = thenable;
  writePending({
    state: thenable ? 'awaiting_takeScreenshot_promise' : 'returned_non_promise',
    screenshot: result.screenshot
  });

  let image = null;
  if (thenable) {
    try {
      image = await returned;
      result.screenshot.resolved = true;
    } catch (e) {
      result.screenshot.callFinishedAt = new Date().toISOString();
      result.screenshot.callDurationMs = Date.now() - callStartMs;
      result.screenshot.rejected = true;
      result.screenshot.error = errorSummary(e);
      errors.push({ label: 'takeScreenshot.reject', error: result.screenshot.error });
      writeFinal();
      console.log('[T2] takeScreenshot rejected: ' + JSON.stringify(result.screenshot.error));
      return;
    }
  } else {
    image = returned;
    result.screenshot.resolved = true;
    result.screenshot.nonPromiseReturn = true;
  }
  result.screenshot.callFinishedAt = new Date().toISOString();
  result.screenshot.callDurationMs = Date.now() - callStartMs;
  result.screenshot.resultMeta = safeObjectMeta(image);

  // ---- Validate image via public width/height getters only ----
  try {
    result.image.meta = safeObjectMeta(image);
    if (image === null || image === undefined) {
      result.image.readError = { name: 'TypeError', message: 'takeScreenshot resolved to ' + String(image) };
      errors.push({ label: 'image.invalid', error: result.image.readError });
    } else {
      const w = image.width;
      const h = image.height;
      result.image.widthType = typeof w;
      result.image.heightType = typeof h;
      result.image.width = typeof w === 'number' ? w : null;
      result.image.height = typeof h === 'number' ? h : null;
      result.image.valid =
        typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0;
      if (!result.image.valid) {
        result.image.readError = {
          name: 'RangeError',
          message: 'invalid image dimensions width=' + String(w) + ' height=' + String(h)
        };
        errors.push({ label: 'image.invalidDimensions', error: result.image.readError });
      }
    }
  } catch (e) {
    result.image.readError = errorSummary(e);
    errors.push({ label: 'image.readWidthHeight', error: result.image.readError });
  }

  // ---- Public PNG save (image-module export, confirmed by T0) ----
  if (result.image.valid) {
    result.png.saveAttempted = true;
    const saveStartMs = Date.now();
    try {
      imageModule.writeImageSync(image, pngPath, 100);
      result.png.saveDurationMs = Date.now() - saveStartMs;
      const st = fs.statSync(pngPath);
      result.png.fileSizeBytes = st.size;
      result.png.saved = st.size > 0;
      if (result.png.saved) {
        result.png.sha256 = sha256File(pngPath);
      } else {
        errors.push({ label: 'png.empty', error: { name: 'Error', message: 'PNG file size is ' + st.size } });
      }
    } catch (e) {
      result.png.saveDurationMs = Date.now() - saveStartMs;
      result.png.error = errorSummary(e);
      errors.push({ label: 'png.writeImageSync', error: result.png.error });
    }
  }

  // ---- Public PNG reread (image-module export, confirmed by T0) ----
  let rereadImage = null;
  if (result.png.saved) {
    result.reread.attempted = true;
    const readStartMs = Date.now();
    try {
      rereadImage = imageModule.readImageSync(pngPath);
      result.reread.readDurationMs = Date.now() - readStartMs;
      result.reread.meta = safeObjectMeta(rereadImage);
      const rw = rereadImage.width;
      const rh = rereadImage.height;
      result.reread.widthType = typeof rw;
      result.reread.heightType = typeof rh;
      result.reread.width = typeof rw === 'number' ? rw : null;
      result.reread.height = typeof rh === 'number' ? rh : null;
      result.reread.dimensionsMatch =
        result.reread.width === result.image.width && result.reread.height === result.image.height;
      result.reread.success =
        typeof rw === 'number' &&
        typeof rh === 'number' &&
        rw > 0 &&
        rh > 0 &&
        result.reread.dimensionsMatch;
      if (!result.reread.success) {
        errors.push({
          label: 'reread.dimensions',
          error: {
            name: 'Error',
            message:
              'reread dims ' + String(rw) + 'x' + String(rh) +
              ' vs original ' + String(result.image.width) + 'x' + String(result.image.height)
          }
        });
      }
    } catch (e) {
      result.reread.readDurationMs = Date.now() - readStartMs;
      result.reread.error = errorSummary(e);
      errors.push({ label: 'reread.readImageSync', error: result.reread.error });
    }
  }

  // ---- Public release method: Image.prototype.recycle (confirmed by T0) ----
  try {
    if (image && typeof image.recycle === 'function') {
      result.release.publicMethodConfirmed = true;
      result.release.publicMethodType = typeof image.recycle;
      result.release.original.called = true;
      try {
        image.recycle();
        result.release.original.succeeded = true;
      } catch (e) {
        result.release.original.error = errorSummary(e);
        errors.push({ label: 'release.original.recycle', error: result.release.original.error });
      }
    } else {
      result.release.publicMethodType = image ? typeof image.recycle : null;
    }
    if (rereadImage && typeof rereadImage.recycle === 'function') {
      result.release.reread.called = true;
      try {
        rereadImage.recycle();
        result.release.reread.succeeded = true;
      } catch (e) {
        result.release.reread.error = errorSummary(e);
        errors.push({ label: 'release.reread.recycle', error: result.release.reread.error });
      }
    }
  } catch (e) {
    errors.push({ label: 'release.recycleTypeOf', error: errorSummary(e) });
  }

  writeFinal();
  console.log('[T2] screenshot attempted=' + result.screenshot.attempted + ' resolved=' + result.screenshot.resolved + ' rejected=' + result.screenshot.rejected + ' callDurationMs=' + result.screenshot.callDurationMs);
  console.log('[T2] image valid=' + result.image.valid + ' size=' + result.image.width + 'x' + result.image.height + ' meta=' + JSON.stringify(result.image.meta));
  console.log('[T2] png saved=' + result.png.saved + ' bytes=' + result.png.fileSizeBytes + ' sha256=' + result.png.sha256 + ' saveDurationMs=' + result.png.saveDurationMs);
  console.log('[T2] reread success=' + result.reread.success + ' size=' + result.reread.width + 'x' + result.reread.height + ' match=' + result.reread.dimensionsMatch + ' readDurationMs=' + result.reread.readDurationMs);
  console.log('[T2] release confirmed=' + result.release.publicMethodConfirmed + ' original=' + result.release.original.succeeded + ' reread=' + result.release.reread.succeeded + ' errors=' + result.errors.length);
  console.log('[T2] result written: ' + resultFile);
  console.log('[T2] png path: ' + pngPath);
}

main().catch(function (e) {
  errors.push({ label: 't2_main_uncaught', error: errorSummary(e), stack: e && e.stack ? String(e.stack) : null });
  try { writeFinal(); } catch (_) {}
  console.log('[T2] uncaught error: ' + JSON.stringify(errorSummary(e)));
});