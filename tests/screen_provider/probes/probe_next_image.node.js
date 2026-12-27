'use strict';

/**
 * Phase 2B.2 设备诊断：检查 ScreenCapturer.nextImage() 的真实返回类型、等待耗时、对象标识与 stop 时行为。
 * 仅诊断，不属于正式测试套件；不保存 PNG。
 */

const fs = require('fs');
const path = require('path');
const kit = require('../lib/device-kit');

const OUT_DIR = path.join(__dirname, '..', 'out');
const RESULT_FILE = path.join(OUT_DIR, 'probe_next_image.result.json');

function hrMs() {
  return Number(process.hrtime.bigint() / 1000000n);
}

async function raceTimeout(p, ms) {
  let timer = null;
  const t0 = hrMs();
  try {
    const r = await Promise.race([
      Promise.resolve(p).then(function (v) { return { settled: 'resolved', value: v }; }, function (e) { return { settled: 'rejected', error: e }; }),
      new Promise(function (resolve) { timer = setTimeout(function () { resolve({ settled: 'timeout' }); }, ms); })
    ]);
    r.elapsedMs = hrMs() - t0;
    return r;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function imageSummary(img) {
  if (img === null || img === undefined) return { isNull: true };
  const o = {
    isNull: false,
    type: typeof img,
    ctor: (img && img.constructor && img.constructor.name) ? img.constructor.name : null,
    thenable: !!(img && typeof img.then === 'function')
  };
  try { o.width = img.width; } catch (e) { o.widthError = String(e && e.message ? e.message : e); }
  try { o.height = img.height; } catch (e) { o.heightError = String(e && e.message ? e.message : e); }
  return o;
}

function errStr(e) {
  if (e === null || e === undefined) return null;
  return { name: e.name || null, code: e.code || null, message: e && e.message ? String(e.message) : String(e) };
}

async function main() {
  const result = { probe: 'next_image', startedAt: new Date().toISOString(), finishedAt: null, steps: [], summary: null };
  function log(step, data) {
    const rec = { t: new Date().toISOString(), step: step, data: data === undefined ? null : kit.safeClone(data) };
    result.steps.push(rec);
    try { fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8'); } catch (_) {}
    console.log(JSON.stringify(rec));
  }

  let provider = null;
  try {
    const fg = await kit.ensureBotjsForeground({ log: function () {} });
    log('foreground', fg);
    const { createScreenProvider } = require('../../../platform/screen-provider');
    provider = createScreenProvider({
      autoClick: true,
      frameTimeoutMs: 5000,
      logger: {
        debug: function () {},
        info: function (m, e) { log('provider_info', { message: m, extra: e }); },
        warn: function (m, e) { log('provider_warn', { message: m, extra: e }); },
        error: function (m, e) { log('provider_error', { message: m, extra: e }); }
      }
    });
    const req = await provider.requestPermission({ timeoutMs: 15000, autoClick: true });
    log('request_resolved', req);
    const capturer = provider._capturer;

    // 1) 单次 nextImage 的类型与返回值
    const tCall0 = hrMs();
    let raw;
    let syncErr = null;
    try { raw = capturer.nextImage(); } catch (e) { syncErr = e; }
    const callMs = hrMs() - tCall0;
    const rawSummary = { syncErr: errStr(syncErr), rawType: typeof raw, rawThenable: !!(raw && typeof raw.then === 'function'), callMs: callMs, rawJsonSafe: imageSummary(raw) };
    log('nextImage_raw', rawSummary);

    let first = null;
    if (!syncErr) {
      const r1 = await raceTimeout(raw, 4000);
      first = { settled: r1.settled, elapsedMs: r1.elapsedMs, error: errStr(r1.error), image: imageSummary(r1.value) };
    }
    log('nextImage_first', first);

    // 2) 连续 12 次 nextImage，逐次等待，记录对象标识
    const seq = [];
    let prev = null;
    for (let i = 0; i < 12; i++) {
      const t0 = hrMs();
      let r;
      try { r = await raceTimeout(capturer.nextImage(), 4000); } catch (e) { r = { settled: 'threw', error: e, elapsedMs: hrMs() - t0 }; }
      const img = r.value;
      seq.push({
        index: i,
        settled: r.settled,
        waitMs: r.elapsedMs,
        error: errStr(r.error),
        image: imageSummary(img),
        sameAsPrev: img === prev,
        sameCtor: !!(prev && img && prev.constructor === img.constructor)
      });
      prev = img;
      // 不保存 img 到数组；只记录摘要
    }
    log('nextImage_sequence', seq);

    // 3) nextImage 等待期间 stop：观察 Promise 是否结束
    const tWait = hrMs();
    let pendingPromise;
    let pendingSyncErr = null;
    try { pendingPromise = capturer.nextImage(); } catch (e) { pendingSyncErr = e; }
    let pendingSettled = null;
    if (!pendingSyncErr) {
      Promise.resolve(pendingPromise).then(
        function (v) { pendingSettled = { settled: 'resolved', atMs: hrMs() - tWait, image: imageSummary(v) }; },
        function (e) { pendingSettled = { settled: 'rejected', atMs: hrMs() - tWait, error: errStr(e) }; }
      );
    }
    log('pending_nextImage_started', { syncErr: errStr(pendingSyncErr), thenable: !!(pendingPromise && typeof pendingPromise.then === 'function') });
    await kit.sleep(150);
    const after150 = pendingSettled ? kit.safeClone(pendingSettled) : { settled: null };
    log('pending_nextImage_after150ms', after150);
    const stopT0 = hrMs();
    const stopRes = await provider.stop();
    log('stop_resolved', { stopRes: stopRes, stopMs: hrMs() - stopT0, pendingAtStop: pendingSettled ? kit.safeClone(pendingSettled) : null });
    await kit.sleep(300);
    log('pending_nextImage_after_stop300ms', pendingSettled ? kit.safeClone(pendingSettled) : { settled: null });
    await kit.sleep(1500);
    log('pending_nextImage_after_stop1800ms', pendingSettled ? kit.safeClone(pendingSettled) : { settled: null });
    log('final_status', provider.getStatus());
    log('final_diag', provider.getDiagnostics());
    result.summary = { ok: true, pendingAfterStop1800ms: pendingSettled ? pendingSettled.settled : null };
  } catch (e) {
    log('probe_error', kit.errorSummary(e));
    result.summary = { ok: false, error: kit.errorSummary(e) };
    if (provider) {
      try {
        const st = provider.getStatus();
        log('error_status', st);
        if (st.state === 'ACTIVE' || st.state === 'ERROR') log('best_effort_stop', await provider.stop());
      } catch (e2) { log('cleanup_error', kit.errorSummary(e2)); }
    }
  }
  result.finishedAt = new Date().toISOString();
  try { fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8'); } catch (_) {}
  console.log('[probe_next_image] ' + JSON.stringify(result.summary));
}

main().catch(function (e) {
  try { console.error(e && e.stack ? e.stack : String(e)); } catch (_) {}
});