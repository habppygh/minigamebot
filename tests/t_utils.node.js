'use strict';

/** t_utils: core/utils.js 纯函数测试（含边界条件） */

const { createSuite } = require('./lib/harness');
const utils = require('../core/utils');

(async () => {
  const s = createSuite('t_utils');
  const { sleep, isObject, isFunction, clamp, safeJoin } = utils;

  s.check('导出齐全', ['sleep', 'isObject', 'isFunction', 'clamp', 'safeJoin'].every((k) => isFunction(utils[k])), Object.keys(utils));

  // isObject
  s.check('isObject({}) === true', isObject({}) === true);
  s.check('isObject([]) === false', isObject([]) === false);
  s.check('isObject(null) === false', isObject(null) === false);
  s.check('isObject("x") === false', isObject('x') === false);
  s.check('isObject(undefined) === false', isObject(undefined) === false);
  s.check('isObject(new Date()) === true', isObject(new Date()) === true);

  // isFunction
  s.check('isFunction(普通函数) === true', isFunction(function () {}) === true);
  s.check('isFunction(async 函数) === true', isFunction(async () => {}) === true);
  s.check('isFunction(1/null/{}) === false', isFunction(1) === false && isFunction(null) === false && isFunction({}) === false);

  // clamp
  s.check('clamp(-5,0,10) === 0', clamp(-5, 0, 10) === 0);
  s.check('clamp(5,0,10) === 5', clamp(5, 0, 10) === 5);
  s.check('clamp(99,0,10) === 10', clamp(99, 0, 10) === 10);
  s.check('clamp(3,3,3) === 3（边界相等）', clamp(3, 3, 3) === 3);
  s.check('clamp(value===min) === min', clamp(0, 0, 10) === 0);
  s.check('clamp(value===max) === max', clamp(10, 0, 10) === 10);
  s.check('clamp(NaN,0,1) 抛 TypeError', (() => { try { clamp(NaN, 0, 1); return false; } catch (e) { return e instanceof TypeError; } })());
  s.check('clamp("5",0,10) 抛 TypeError', (() => { try { clamp('5', 0, 10); return false; } catch (e) { return e instanceof TypeError; } })());
  s.check('clamp(1,0,"10") 抛 TypeError', (() => { try { clamp(1, 0, '10'); return false; } catch (e) { return e instanceof TypeError; } })());
  s.check('clamp(5,10,0) 抛 RangeError', (() => { try { clamp(5, 10, 0); return false; } catch (e) { return e instanceof RangeError; } })());

  // sleep
  const t0 = Date.now();
  await sleep(60);
  const dt = Date.now() - t0;
  s.check('sleep(60) 实际耗时 >= 50ms', dt >= 50, { dt: dt });
  await sleep(0);
  s.check('sleep(0) 正常 resolve', true);
  let negRejected = false;
  try { await sleep(-1); } catch (e) { negRejected = e instanceof TypeError; }
  s.check('sleep(-1) reject TypeError', negRejected);
  let strRejected = false;
  try { await sleep('10'); } catch (e) { strRejected = e instanceof TypeError; }
  s.check('sleep("10") reject TypeError', strRejected);

  // safeJoin（在设备上 base 是 POSIX 路径）
  const base = '/storage/emulated/0/botjs/mcp/MiniGameBot';
  s.check('safeJoin(base,"logs","a.log")', safeJoin(base, 'logs', 'a.log') === base + '/logs/a.log', safeJoin(base, 'logs', 'a.log'));
  s.check('safeJoin(base,".") === base', safeJoin(base, '.') === base);
  s.check('safeJoin(base,"logs","..") === base', safeJoin(base, 'logs', '..') === base);
  s.throws('safeJoin(base,"..") 抛错', () => safeJoin(base, '..'), /escapes base directory/);
  s.throws('safeJoin(base,"logs","..","..","x") 抛错', () => safeJoin(base, 'logs', '..', '..', 'x'), /escapes base directory/);
  s.throws('safeJoin(base,"/etc/passwd") 抛错（绝对路径 part）', () => safeJoin(base, '/etc/passwd'), /escapes base directory/);
  s.throws('safeJoin(base, 123) 抛 TypeError', () => safeJoin(base, 123), /every part must be a string/);
  s.throws('safeJoin("") 抛 TypeError', () => safeJoin('', 'x'), /base must be a non-empty string/);
  s.throws('safeJoin(base,"a\\0b") 抛错（NUL 字节）', () => safeJoin(base, 'a\0b'), /NUL byte/);

  s.finish({ node: process.version, cwd: process.cwd(), dirname: __dirname });
})();