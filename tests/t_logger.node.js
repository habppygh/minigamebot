'use strict';

/** t_logger: core/logger.js 等级过滤、时间戳、错误对象、文件写入、轮转 */

const fs = require('fs');
const path = require('path');
const { createSuite } = require('./lib/harness');
const { createLogger, formatLocalTime, LEVELS, DEFAULT_MAX_BYTES } = require('../core/logger');

(async () => {
  const s = createSuite('t_logger');
  const projectRoot = path.resolve(__dirname, '..');
  const tmpDir = path.join(projectRoot, 'logs', '.test-logger-' + process.pid);
  fs.rmSync(tmpDir, { recursive: true, force: true });

  // 1) 格式与等级
  const line1 = formatLocalTime(new Date());
  s.check('formatLocalTime 格式 YYYY-MM-DD HH:mm:ss.SSS +HH:MM', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} [+-]\d{2}:\d{2}$/.test(line1), line1);
  s.check('LEVELS 含 debug/info/warn/error', ['debug', 'info', 'warn', 'error'].every((k) => typeof LEVELS[k] === 'number'));
  s.check('DEFAULT_MAX_BYTES 是正数', typeof DEFAULT_MAX_BYTES === 'number' && DEFAULT_MAX_BYTES > 0, DEFAULT_MAX_BYTES);

  s.throws('createLogger 缺少 logDir 抛 TypeError', () => createLogger({}), /logDir is required/);
  s.throws('createLogger 未知 level 抛 TypeError', () => createLogger({ logDir: tmpDir, level: 'verbose' }), /unknown level/);

  // 2) 四个等级 + 错误对象 + 额外字段
  const logger = createLogger({ name: 'test', level: 'debug', logDir: tmpDir, fileName: 'test.log', maxBytes: 16384, console: false });
  const file1 = path.join(tmpDir, 'test.log');
  s.check('log 文件路径正确', logger.getFilePath() === file1, logger.getFilePath());
  s.check('目录自动创建', fs.existsSync(tmpDir));
  s.check('debug 返回写入的日志行', typeof logger.debug('debug message', { a: 1 }) === 'string');
  logger.info('info message');
  logger.warn('warn message', 'extra-string');
  logger.error('error message', new Error('boom-error'));
  s.check('logger.debug 会执行 debug 级别', logger.isLevelEnabled('debug') === true);

  const content = fs.readFileSync(file1, 'utf8');
  s.check('文件含 4 个等级且带时间戳/等级/名字', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} [+-]\d{2}:\d{2} \[DEBUG\] \[test\] debug message \| \{"a":1\}$/m.test(content)
    && /\[INFO \] \[test\] info message$/m.test(content)
    && /\[WARN \] \[test\] warn message \| extra-string$/m.test(content)
    && /\[ERROR\] \[test\] error message \| Error: boom-error/m.test(content), content.split(/\r?\n/).slice(0, 6));
  s.check('错误对象带堆栈（stack 里有 at ）', /Error: boom-error\n\s+at /.test(content));
  s.check('日志文件大小 > 0', fs.statSync(file1).size > 0, { bytes: fs.statSync(file1).size });

  // 3) 等级过滤：level=warn 时不写 debug/info
  const logger2 = createLogger({ name: 'warn-only', level: 'warn', logDir: tmpDir, fileName: 'filter.log', console: false });
  s.check('isLevelEnabled: debug=false info=false warn=true', logger2.isLevelEnabled('debug') === false && logger2.isLevelEnabled('info') === false && logger2.isLevelEnabled('warn') === true);
  const r1 = logger2.debug('should-not-write');
  const r2 = logger2.info('should-not-write');
  const r3 = logger2.warn('visible warn');
  logger2.error('visible error');
  const filterContent = fs.readFileSync(path.join(tmpDir, 'filter.log'), 'utf8');
  s.check('被过滤的等级返回 null 且不写文件', r1 === null && r2 === null && typeof r3 === 'string');
  s.check('filter.log 只含 warn/error', /visible warn/.test(filterContent) && /visible error/.test(filterContent) && !/should-not-write/.test(filterContent) && !/\[DEBUG\]/.test(filterContent) && !/\[INFO /.test(filterContent), filterContent.trim());

  // 4) 轮转：超过 maxBytes 时旧文件改名为 .1（只留 1 份备份，更早的丢弃），当前文件不超上限
  const logger3 = createLogger({ name: 'rot', level: 'debug', logDir: tmpDir, fileName: 'rot.log', maxBytes: 400, console: false });
  for (let i = 0; i < 15; i++) logger3.info('line-' + i + '-' + 'x'.repeat(60));
  const rotPath = path.join(tmpDir, 'rot.log');
  const rotBak = rotPath + '.1';
  const rotSize = fs.statSync(rotPath).size;
  const bakSize = fs.existsSync(rotBak) ? fs.statSync(rotBak).size : null;
  const rotLines = (fs.readFileSync(rotPath, 'utf8').match(/line-\d+-/g) || []).length;
  const bakLines = fs.existsSync(rotBak) ? (fs.readFileSync(rotBak, 'utf8').match(/line-\d+-/g) || []).length : 0;
  s.check('轮转后 rot.log 存在且 <= maxBytes(400)', fs.existsSync(rotPath) && rotSize <= 400, { rotSize: rotSize });
  s.check('轮转产生 rot.log.1 备份且 <= maxBytes(400)', fs.existsSync(rotBak) && bakSize > 0 && bakSize <= 400, { bakBytes: bakSize });
  s.check('只保留 1 份备份（无 .2）', !fs.existsSync(rotPath + '.2'));
  s.check('最新内容在 rot.log（含 line-14），上一批在 rot.log.1', /line-14-/.test(fs.readFileSync(rotPath, 'utf8')) && /line-1[0-3]-/.test(fs.readFileSync(rotBak, 'utf8')), { rotLines: rotLines, bakLines: bakLines });
  s.check('更早内容按单备份策略丢弃（两文件合计行数 < 15 且 > 0）', rotLines + bakLines > 0 && rotLines + bakLines < 15, { rotLines: rotLines, bakLines: bakLines });
  s.check('当前文件不超上限 => 不会无限增长', rotSize <= 400 && bakSize !== null && bakSize <= 400, { rotSize: rotSize, bakSize: bakSize });

  // 5) 控制台输出（临时劫持 console）
  const captured = [];
  const origLog = console.log, origWarn = console.warn, origErr = console.error;
  try {
    console.log = (m) => captured.push(['log', String(m)]);
    console.warn = (m) => captured.push(['warn', String(m)]);
    console.error = (m) => captured.push(['error', String(m)]);
    const logger4 = createLogger({ name: 'console-test', level: 'debug', logDir: tmpDir, fileName: 'console.log', console: true });
    logger4.info('to console info');
    logger4.warn('to console warn');
    logger4.error('to console error');
  } finally {
    console.log = origLog; console.warn = origWarn; console.error = origErr;
  }
  s.check('console: info/warn/error 分别走 log/warn/error 且带等级', captured.length === 3
    && captured[0][0] === 'log' && /\[INFO \] \[console-test\] to console info$/.test(captured[0][1])
    && captured[1][0] === 'warn' && /\[WARN \] \[console-test\] to console warn$/.test(captured[1][1])
    && captured[2][0] === 'error' && /\[ERROR\] \[console-test\] to console error$/.test(captured[2][1]), captured.map((c) => c[0]));

  // 6) 写盘失败不拖垮主流程（logDir 指向一个已存在的普通文件）
  const blocker = path.join(tmpDir, 'blocker-file');
  fs.writeFileSync(blocker, 'x');
  let noThrow = true;
  try { createLogger({ logDir: path.join(blocker, 'sub'), fileName: 'x.log', console: false }); } catch (e) { noThrow = false; }
  s.check('logDir 无法创建时构造阶段抛出（明确失败）', noThrow === false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
  s.check('临时测试目录已清理', !fs.existsSync(tmpDir));

  s.finish({ loggerFileSample: content.split(/\r?\n/).slice(0, 8) });
})();