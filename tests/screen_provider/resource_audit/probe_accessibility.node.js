'use strict';

/** 资源审计：只读探测此刻 accessibility 的 currentPackage/currentActivity 与授权弹窗可见性。 */

const fs = require('fs');
const path = require('path');
const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'probe_accessibility.result.json');

(async function main() {
  const out = { probe: 'probe_accessibility', at: new Date().toISOString(), steps: [] };
  try {
    const acc = require('accessibility');
    let pkg = null; let act = null; let pkgErr = null; let actErr = null;
    try { pkg = await Promise.resolve(acc.currentPackage()); } catch (e) { pkgErr = String(e && e.message ? e.message : e); }
    try { act = await Promise.resolve(acc.currentActivity()); } catch (e) { actErr = String(e && e.message ? e.message : e); }
    out.currentPackage = pkg; out.currentActivity = act; out.pkgErr = pkgErr; out.actErr = actErr;
    let title = null; let titleErr = null; let btn = null; let btnErr = null;
    try { title = await acc.select({ text: /要开始使用.*(录制|投射)内容吗|start recording or casting/i }).firstOrNull(); } catch (e) { titleErr = String(e && e.message ? e.message : e); }
    try { btn = await acc.select({ text: /^(立即开始|开始录制|开始|Start now)$/i, clickable: true }).firstOrNull(); } catch (e) { btnErr = String(e && e.message ? e.message : e); }
    function snap(o) {
      if (!o) return null;
      const r = {};
      ['className', 'packageName', 'id', 'text', 'clickable', 'enabled'].forEach(function (k) { try { r[k] = o[k]; } catch (_) {} });
      try { const b = o.boundsInScreen; r.bounds = [b.left, b.top, b.right, b.bottom]; } catch (_) {}
      return r;
    }
    out.title = snap(title); out.titleErr = titleErr; out.button = snap(btn); out.buttonErr = btnErr;
  } catch (e) {
    out.fatal = String(e && e.stack ? e.stack : e);
  }
  out.finishedAt = new Date().toISOString();
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2), 'utf8');
})();