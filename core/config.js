'use strict';

/**
 * MiniGameBot - core/config.js
 * 读取 config/default.json（或指定文件），提供点路径取值与默认值。
 * 配置不存在 / JSON 解析失败 都会抛出带清晰说明的错误，不静默吞掉。
 */

const fs = require('fs');
const path = require('path');
const { isObject, safeJoin } = require('./utils');

const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, '..'); // core/ 的上一级 = 项目根目录

class Config {
  constructor(data, filePath, projectRoot) {
    this._data = data;
    this.filePath = filePath;
    this.projectRoot = projectRoot;
  }

  /**
   * 按点路径取值，取不到返回 defaultValue。
   * 例：config.get('logging.level', 'info')
   */
  get(keyPath, defaultValue) {
    if (typeof keyPath !== 'string' || keyPath.length === 0) {
      throw new TypeError('Config.get(keyPath, defaultValue): keyPath must be a non-empty string');
    }
    const parts = keyPath.split('.');
    let current = this._data;
    for (const part of parts) {
      if (current !== null && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, part)) {
        current = current[part];
      } else {
        return defaultValue;
      }
    }
    return current === undefined ? defaultValue : current;
  }

  /** 是否存在该键（值不是 undefined） */
  has(keyPath) {
    return this.get(keyPath, undefined) !== undefined;
  }

  /** 返回整份配置的深拷贝（修改它不会影响 Config 内部数据） */
  all() {
    return JSON.parse(JSON.stringify(this._data));
  }

  /** 把配置里的相对路径解析为项目根目录下的绝对路径（禁止逃出项目根目录） */
  resolveProjectPath(p) {
    if (typeof p !== 'string' || p.length === 0) {
      throw new TypeError('Config.resolveProjectPath(p): p must be a non-empty string');
    }
    if (path.isAbsolute(p)) return path.resolve(p);
    return safeJoin(this.projectRoot, p);
  }
}

/**
 * @param {object} [options]
 * @param {string} [options.projectRoot] 项目根目录，默认 core/ 的上一级
 * @param {string} [options.file]        直接指定配置文件绝对/相对路径（优先于 fileName）
 * @param {string} [options.fileName]    相对 <projectRoot>/config/ 的文件名，默认 default.json
 * @returns {Config}
 */
function loadConfig(options) {
  const opts = options || {};
  const projectRoot = opts.projectRoot ? path.resolve(opts.projectRoot) : DEFAULT_PROJECT_ROOT;
  const filePath = opts.file
    ? path.resolve(opts.file)
    : path.resolve(projectRoot, 'config', opts.fileName || 'default.json');

  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    const err = new Error('Config file not found or unreadable: ' + filePath + ' (' + (e && e.message ? e.message : e) + ')');
    err.code = 'CONFIG_NOT_FOUND';
    err.configPath = filePath;
    err.cause = e;
    throw err;
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    const err = new Error('Config file is not valid JSON: ' + filePath + ' (' + (e && e.message ? e.message : e) + ')');
    err.code = 'CONFIG_PARSE_ERROR';
    err.configPath = filePath;
    err.cause = e;
    throw err;
  }

  if (!isObject(data)) {
    const err = new Error('Config root must be a JSON object: ' + filePath);
    err.code = 'CONFIG_INVALID_ROOT';
    err.configPath = filePath;
    throw err;
  }

  return new Config(data, filePath, projectRoot);
}

module.exports = { loadConfig, Config, DEFAULT_PROJECT_ROOT };