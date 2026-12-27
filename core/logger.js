'use strict';

/**
 * MiniGameBot - core/logger.js
 * 统一日志：等级过滤、本地时间、控制台输出、单文件写入（带简单轮转，防止无限增长）。
 */

const fs = require('fs');
const path = require('path');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const LEVEL_LABELS = { debug: 'DEBUG', info: 'INFO ', warn: 'WARN ', error: 'ERROR' };
const DEFAULT_MAX_BYTES = 256 * 1024; // 256 KB

function pad(num, width) {
  return String(num).padStart(width || 2, '0');
}

/**
 * 本地时间：YYYY-MM-DD HH:mm:ss.SSS +HH:MM
 */
function formatLocalTime(date) {
  const d = date || new Date();
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  return (
    d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) + '.' + pad(d.getMilliseconds(), 3) +
    ' ' + sign + pad(Math.floor(abs / 60)) + ':' + pad(abs % 60)
  );
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch (e) {
    return String(value);
  }
}

function describeExtra(extra) {
  if (extra === undefined || extra === null) return '';
  if (extra instanceof Error) {
    return ' | ' + (extra.stack || (extra.name + ': ' + extra.message));
  }
  if (typeof extra === 'object') return ' | ' + safeStringify(extra);
  return ' | ' + String(extra);
}

class Logger {
  /**
   * @param {object} options
   * @param {string} [options.name]       logger 名字（写进每行日志）
   * @param {string} [options.level]      debug|info|warn|error
   * @param {string} options.logDir       日志目录（绝对路径；不存在会自动创建）
   * @param {string} [options.fileName]   日志文件名，默认 minigamebot.log
   * @param {number} [options.maxBytes]   单文件上限，超过后轮转为 <file>.1（只保留 1 份备份）
   * @param {boolean} [options.console]   是否同时打印到控制台，默认 true
   */
  constructor(options) {
    const opts = options || {};
    if (typeof opts.logDir !== 'string' || opts.logDir.length === 0) {
      throw new TypeError('Logger: options.logDir is required');
    }
    const level = String(opts.level || 'info').toLowerCase();
    if (!LEVELS[level]) {
      throw new TypeError('Logger: unknown level "' + opts.level + '" (use debug|info|warn|error)');
    }
    const maxBytes = typeof opts.maxBytes === 'number' && opts.maxBytes > 0 ? opts.maxBytes : DEFAULT_MAX_BYTES;

    this.name = opts.name || 'app';
    this.level = level;
    this.logDir = path.resolve(opts.logDir);
    this.fileName = opts.fileName || 'minigamebot.log';
    this.filePath = path.join(this.logDir, this.fileName);
    this.backupPath = this.filePath + '.1';
    this.maxBytes = maxBytes;
    this.consoleEnabled = opts.console !== false;
    this._fsWarned = false;

    fs.mkdirSync(this.logDir, { recursive: true });
  }

  isLevelEnabled(level) {
    return LEVELS[level] >= LEVELS[this.level];
  }

  write(level, message, extra) {
    if (!LEVELS[level]) throw new TypeError('Logger.write: unknown level "' + level + '"');
    if (!this.isLevelEnabled(level)) return null;

    const text = (message === undefined || message === null) ? '' : String(message);
    const line = formatLocalTime(new Date()) + ' [' + LEVEL_LABELS[level] + '] [' + this.name + '] ' + text + describeExtra(extra);

    if (this.consoleEnabled) {
      if (level === 'error') console.error(line);
      else if (level === 'warn') console.warn(line);
      else console.log(line);
    }
    this._append(line + '\n');
    return line;
  }

  debug(message, extra) { return this.write('debug', message, extra); }
  info(message, extra) { return this.write('info', message, extra); }
  warn(message, extra) { return this.write('warn', message, extra); }
  error(message, extra) { return this.write('error', message, extra); }

  /** 日志文件绝对路径 */
  getFilePath() {
    return this.filePath;
  }

  _append(text) {
    try {
      this._rotateIfNeeded(Buffer.byteLength(text, 'utf8'));
      fs.appendFileSync(this.filePath, text, 'utf8');
    } catch (e) {
      // 日志写盘失败不能拖垮主流程：只提示一次
      if (!this._fsWarned) {
        this._fsWarned = true;
        console.error('[logger] failed to write log file ' + this.filePath + ': ' + (e && e.message ? e.message : e));
      }
    }
  }

  _rotateIfNeeded(nextBytes) {
    let stat = null;
    try {
      stat = fs.statSync(this.filePath);
    } catch (e) {
      if (e && e.code === 'ENOENT') return;
      throw e;
    }
    if (stat.size > 0 && stat.size + nextBytes > this.maxBytes) {
      // 简单单文件方案：当前文件改名为 <file>.1（覆盖旧备份），新内容写进新的当前文件
      try { fs.rmSync(this.backupPath, { force: true }); } catch (e) { /* ignore */ }
      fs.renameSync(this.filePath, this.backupPath);
    }
  }
}

/**
 * 工厂函数
 * @param {object} options 见 Logger
 * @returns {Logger}
 */
function createLogger(options) {
  return new Logger(options);
}

module.exports = { createLogger, Logger, LEVELS, formatLocalTime, DEFAULT_MAX_BYTES };