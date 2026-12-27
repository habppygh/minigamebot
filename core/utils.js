'use strict';

/**
 * MiniGameBot - core/utils.js
 * 真正通用的小工具。不依赖 Bot.js，不依赖任何项目内模块（只依赖 Node 内置 path）。
 */

const path = require('path');

/**
 * 延时。
 * @param {number} ms 非负有限毫秒数
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve, reject) => {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) {
      reject(new TypeError('sleep(ms): ms must be a non-negative finite number'));
      return;
    }
    setTimeout(resolve, ms);
  });
}

/**
 * 是否是普通对象（排除 null、数组、函数、原始值；Date 等对象算 object）。
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 是否是函数。
 */
function isFunction(value) {
  return typeof value === 'function';
}

/**
 * 把数字限制在 [min, max]。
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new TypeError('clamp(value, min, max): value must be a number');
  }
  if (typeof min !== 'number' || typeof max !== 'number' || Number.isNaN(min) || Number.isNaN(max)) {
    throw new TypeError('clamp(value, min, max): min and max must be numbers');
  }
  if (min > max) {
    throw new RangeError('clamp(value, min, max): min (' + min + ') > max (' + max + ')');
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * 安全路径拼接：结果必须落在 base 目录内（含 base 自身），否则抛错。
 * - base 必须是字符串；
 * - parts 必须是字符串；不允许 NUL 字节；
 * - 绝对路径 part、'..' 越界都会抛错。
 * @param {string} base 基准目录（会被 path.resolve）
 * @param {...string} parts 相对片段
 * @returns {string} 解析后的绝对路径
 */
function safeJoin(base, ...parts) {
  if (typeof base !== 'string' || base.length === 0) {
    throw new TypeError('safeJoin(base, ...parts): base must be a non-empty string');
  }
  for (const part of parts) {
    if (typeof part !== 'string') {
      throw new TypeError('safeJoin(base, ...parts): every part must be a string');
    }
    if (part.indexOf('\0') >= 0) {
      throw new Error('safeJoin: part contains a NUL byte');
    }
  }
  const baseResolved = path.resolve(base);
  const target = path.resolve(baseResolved, ...parts);
  const rel = path.relative(baseResolved, target);
  if (rel === '') return target;
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw new Error('safeJoin: path escapes base directory: ' + target);
  }
  return target;
}

module.exports = { sleep, isObject, isFunction, clamp, safeJoin };