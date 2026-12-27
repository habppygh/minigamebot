'use strict';

/**
 * 测试小工具：收集断言，写 tests/out/<name>.result.json，并打印一行摘要。
 */

const fs = require('fs');
const path = require('path');

function createSuite(name, options) {
  const opts = options || {};
  const checks = [];
  const startedAt = Date.now();

  function safeClone(v) {
    if (v === undefined) return null;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return String(v); }
  }

  function check(label, cond, detail) {
    const pass = !!cond;
    checks.push({ label: label, pass: pass, detail: detail === undefined ? null : safeClone(detail) });
    return pass;
  }

  /** 断言 fn() 抛错（可选正则匹配 message） */
  function throws(label, fn, pattern) {
    try {
      fn();
      check(label, false, 'no error thrown');
      return false;
    } catch (e) {
      const msg = e && e.message ? String(e.message) : String(e);
      const ok = pattern ? pattern.test(msg) : true;
      check(label, ok, msg);
      return ok;
    }
  }

  function finish(extra) {
    const outDir = opts.outDir || path.resolve(__dirname, '..', 'out');
    fs.mkdirSync(outDir, { recursive: true });
    const passed = checks.filter((c) => c.pass).length;
    const failed = checks.length - passed;
    const result = Object.assign({
      test: name,
      time: new Date().toISOString(),
      passed: passed,
      failed: failed,
      total: checks.length,
      durationMs: Date.now() - startedAt,
      checks: checks
    }, extra || {});
    const file = path.join(outDir, name + '.result.json');
    fs.writeFileSync(file, JSON.stringify(result, null, 2), 'utf8');
    console.log('[' + name + '] passed=' + passed + ' failed=' + failed + ' total=' + checks.length + ' -> ' + file);
    for (const c of checks) {
      if (!c.pass) console.log('  FAIL: ' + c.label + ' | ' + JSON.stringify(c.detail));
    }
    return { result: result, file: file };
  }

  return { check: check, throws: throws, finish: finish, checks: checks };
}

module.exports = { createSuite };