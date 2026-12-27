'use strict';

/**
 * Phase 2B.2 设备诊断：检查 ScreenCapturer 的实际方法/属性以及 latestImageOrNull / awaitForImageAvailable 行为。
 * 不接入正式入口；不属于正式测试套件；仅保存 JSON 证据，不保存 PNG。
 */

const fs = require('fs');
const path = require('path');
const kit = require('../lib/device-kit');

const OUT_DIR = path.join(__dirname, '..', 'out');

function safeType(v) {
  try {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'object') {
      const ctor = v.constructor && v.constructor.name ? v.constructor.name : 'Object';
      return 'object:' + ctor;
    }
    return typeof v + ':' + String(v).slice(0, 80);
  } catch (e) {
    return 'unprintable';
  }
}

function listMembers(obj) {
  const out = [];
  let cur = obj;
  let depth = 0;
  const seen = {};
  while (cur && cur !== Object.prototype && depth < 5) {
    let names = [];
    try { names = Object.getOwnPropertyNames(cur); } catch (_) {}
    names.forEach(function (n) {
      if (n === 'constructor' || seen[n]) return;
      seen[n] = true;
      let t = '';
      let v = null;
      try { v = obj[n]; t = typeof v; } catch (e) { t = 'getter-threw:' + (e && e.message ? e.message : String(e)); }
      let desc = '';
      try {
        const d = Object.getOwnPropertyDescriptor(cur, n);
        if (d) desc = (d.get ? 'getter' : '') + (d.value && typeof d.value === 'function' ? 'fn/arity=' + d.value.length : '');
      } catch (_) {}
      out.push({ level: depth, name: n, type: t, desc: desc });
    });
    try { cur = Object.getPrototypeOf(cur); } catch (_) { cur = null; }
    depth++;
  }
  return out;
}

function imageInfo(img, prev) {
  const o = {
    isNull: img === null || img === undefined,
    sameAsPrev: img === prev,
    type: safeType(img),
    width: null,
    height: null,
    keys: null,
    protoMethods: null,
    error: null
  };
  if (o.isNull) return o;
  try { o.width = img.width; } catch (e) { o.error = String(e && e.message ? e.message : e); }
  try { o.height = img.height; } catch (e) { o.error = String(e && e.message ? e.message : e); }
  try { o.keys = Object.keys(img); } catch (_) {}
  try {
    const proto = Object.getPrototypeOf(img);
    o.protoMethods = proto ? Object.getOwnPropertyNames(proto) : null;
  } catch (_) {}
  return o;
}

async function raceTimeout(p, ms) {
  let timer = null;
  const t0 = Date.now();
  try {
    const r = await Promise.race([
      Promise.resolve(p).then(function (v) { return { settled: 'resolved', value: v }; }, function (e) { return { settled: 'rejected', error: e }; }),
      new Promise(function (resolve) { timer = setTimeout(function () { resolve({ settled: 'timeout' }); }, ms); })
    ]);
    r.elapsedMs = Date.now() - t0;
    return r;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function main() {
  const result = {
    probe: 'capturer_api_1',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    steps: [],
    summary: null
  };
  function log(step, data) {
    const rec = { t: new Date().toISOString(), step: step, data: data === undefined ? null : kit.safeClone(data) };
    result.steps.push(rec);
    try { fs.writeFileSync(path.join(OUT_DIR, 'probe_capturer_api_1.result.json'), JSON.stringify(result, null, 2), 'utf8'); } catch (_) {}
    console.log(JSON.stringify(rec));
  }

  let provider = null;
  try {
    log('monotonic_check', {
      hrtimeBigint: typeof process.hrtime.bigint,
      hrtime: typeof process.hrtime,
      performanceNow: typeof (global.performance && global.performance.now),
      dateNow: typeof Date.now,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch
    });
    const deviceInfo = kit.readDeviceInfo();
    log('device_info', deviceInfo);
    const fg = await kit.ensureBotjsForeground({ log: function () {} });
    log('foreground', fg);

    const { createScreenProvider } = require('../../../platform/screen-provider');
    provider = createScreenProvider({
      autoClick: true,
      frameTimeoutMs: 5000,
      logger: { debug: function () {}, info: function (m, e) { log('provider_info', { message: m, extra: e }); }, warn: function (m, e) { log('provider_warn', { message: m, extra: e }); }, error: function (m, e) { log('provider_error', { message: m, extra: e }); } }
    });
    const req = await provider.requestPermission({ timeoutMs: 15000, autoClick: true });
    log('request_resolved', req);

    // 直接取得底层 capturer（仅诊断目的；正式代码不这样做）
    const capturer = provider._capturer;
    const info = {
      capturerType: safeType(capturer),
      members: listMembers(capturer),
      nextImageType: typeof (capturer && capturer.nextImage),
      latestImageOrNullType: typeof (capturer && capturer.latestImageOrNull),
      awaitForImageAvailableType: typeof (capturer && capturer.awaitForImageAvailable),
      stopType: typeof (capturer && capturer.stop)
    };
    log('capturer_api', info);

    // latestImageOrNull 重复读取
    const latestSamples = [];
    let prev = null;
    const sleeps = [0, 15, 30, 80, 200, 300];
    for (let i = 0; i < sleeps.length; i++) {
      if (sleeps[i] > 0) await kit.sleep(sleeps[i]);
      let img = null;
      let err = null;
      const t0 = Date.now();
      try { img = capturer.latestImageOrNull(); } catch (e) { err = e; }
      const inf = imageInfo(img, prev);
      inf.index = i;
      inf.ms = Date.now() - t0;
      inf.error = err ? String(err && err.message ? err.message : err) : inf.error;
      latestSamples.push(inf);
      prev = img;
    }
    log('latest_samples', latestSamples);

    // awaitForImageAvailable 两次
    const waitSamples = [];
    for (let i = 0; i < 2; i++) {
      let w = null;
      const t0 = Date.now();
      try { w = await raceTimeout(capturer.awaitForImageAvailable(), 3000); } catch (e) { w = { threw: String(e && e.message ? e.message : e) }; }
      let img = null;
      let imgErr = null;
      try { img = capturer.latestImageOrNull(); } catch (e) { imgErr = e; }
      waitSamples.push({
        index: i,
        wait: { settled: w.settled || 'threw', elapsedMs: w.elapsedMs === undefined ? null : w.elapsedMs, valueType: w.value === undefined ? 'undefined' : safeType(w.value), error: w.error ? String(w.error && w.error.message ? w.error.message : w.error) : null, threw: w.threw || null },
        imageAfter: imageInfo(img, prev),
        imageAfterErr: imgErr ? String(imgErr && imgErr.message ? imgErr.message : imgErr) : null
      });
      prev = img;
      await kit.sleep(120);
    }
    log('wait_samples', waitSamples);

    // 再取一次 latest 看是否与等待前同一对象
    let imgAfterWait = null;
    try { imgAfterWait = capturer.latestImageOrNull(); } catch (_) {}
    log('latest_after_wait', imageInfo(imgAfterWait, prev));

    const stopRes = await provider.stop();
    log('stop_resolved', stopRes);
    log('final_status', provider.getStatus());
    log('final_diag', provider.getDiagnostics());
    result.summary = { ok: true, note: 'probe complete' };
  } catch (e) {
    log('probe_error', kit.errorSummary(e));
    result.summary = { ok: false, error: kit.errorSummary(e) };
    if (provider) {
      try {
        const st = provider.getStatus();
        log('error_status', st);
        if (st.state === 'ACTIVE' || st.state === 'ERROR') {
          log('best_effort_stop', await provider.stop());
        }
      } catch (e2) { log('cleanup_error', kit.errorSummary(e2)); }
    }
  }
  result.finishedAt = new Date().toISOString();
  try { fs.writeFileSync(path.join(OUT_DIR, 'probe_capturer_api_1.result.json'), JSON.stringify(result, null, 2), 'utf8'); } catch (_) {}
  console.log('[probe_capturer_api_1] ' + JSON.stringify(result.summary));
}

main().catch(function (e) {
  try { console.error(e && e.stack ? e.stack : String(e)); } catch (_) {}
});