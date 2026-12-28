'use strict';

/** 资源审计：只读探测脚本内 child_process 是否能调用 dumpsys / 读取 /proc/self/status。 */

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const outDir = path.join(__dirname, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'probe_shell_dumpsys.result.json');
const res = { probe: 'probe_shell_dumpsys', startedAt: new Date().toISOString(), pid: process.pid, steps: [] };

function run(cmd) {
  const step = { cmd: cmd, ok: false, exitCode: null, bytes: null, head: null, error: null };
  try {
    const out = cp.execSync(cmd, { encoding: 'utf8', timeout: 10000, maxBuffer: 8 * 1024 * 1024 });
    step.ok = true;
    step.exitCode = 0;
    step.bytes = out.length;
    step.head = out.slice(0, 500);
  } catch (e) {
    step.error = { message: e && e.message ? String(e.message) : String(e), status: e && e.status, signal: e && e.signal };
    if (e && e.stdout) step.stdoutHead = String(e.stdout).slice(0, 500);
    if (e && e.stderr) step.stderrHead = String(e.stderr).slice(0, 500);
  }
  res.steps.push(step);
  return step;
}

try {
  res.procStatus = fs.readFileSync('/proc/self/status', 'utf8').slice(0, 3000);
} catch (e) { res.procStatusError = String(e && e.message ? e.message : e); }

run('id');
run("dumpsys display | grep -i 'org.autojs.screen_capture' | head -5");
run("dumpsys display | grep -E 'Display [0-9]+:|uniqueId=' | head -10");
run("logcat -d -t 50 | grep -E 'PlutoV8|process exit' | tail -5");
run('cat /proc/self/status | grep -E "Name:|VmRSS|VmSize|Threads:"');

res.finishedAt = new Date().toISOString();
fs.writeFileSync(outFile, JSON.stringify(res, null, 2), 'utf8');