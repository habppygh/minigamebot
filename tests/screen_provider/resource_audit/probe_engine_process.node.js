'use strict';

/** 资源审计：只读探测脚本所在 Node 进程身份与 memoryUsage，并确认宿主可用能力；不修改任何资源。 */

const fs = require('fs');
const path = require('path');

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'probe_engine_process.result.json');

const res = {
  probe: 'probe_engine_process',
  startedAt: new Date().toISOString(),
  pid: process.pid,
  ppid: process.ppid,
  uptimeSec: process.uptime(),
  cwd: process.cwd(),
  version: process.version,
  mem: process.memoryUsage(),
  globals: {},
  modules: {}
};
['shell', '$shell', 'execSync', 'accessibility', 'app', 'image'].forEach(function (k) {
  res.globals[k] = typeof globalThis[k];
});
['child_process', 'shell', 'accessibility', 'app', 'image'].forEach(function (m) {
  try { require(m); res.modules[m] = 'available'; } catch (e) { res.modules[m] = 'unavailable: ' + (e && e.message ? e.message : String(e)); }
});
res.finishedAt = new Date().toISOString();
fs.writeFileSync(outFile, JSON.stringify(res, null, 2), 'utf8');
console.log(JSON.stringify(res, null, 2));