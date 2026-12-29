'use strict';
const fs = require('fs');
const path = require('path');
const inst = require('accessibility').accessibility;
function snap(tag) {
  let ws = [];
  try { ws = inst.windows.map(w => ({ title: w.title, type: w.type, active: w.active, id: w.id })); } catch (e) { ws = [{ error: String(e) }]; }
  return { tag: tag, at: new Date().toISOString(), enabled: inst.enabled, servicePresent: !!inst.service, windows: ws };
}
const out = [snap('t0')];
const p = path.join(__dirname, 'noop_focus_probe.json');
setTimeout(() => { out.push(snap('t300')); fs.writeFileSync(p, JSON.stringify(out, null, 2)); }, 300);
