'use strict';

/** t_config: core/config.js 读取 / 默认值 / 错误路径 */

const fs = require('fs');
const path = require('path');
const { createSuite } = require('./lib/harness');
const { loadConfig } = require('../core/config');

(async () => {
  const s = createSuite('t_config');
  const projectRoot = path.resolve(__dirname, '..');

  // 正常加载 config/default.json（不传任何参数，应基于 __dirname 定位，而不是 cwd）
  const cfg = loadConfig();
  s.check('loadConfig() 读到 config/default.json', typeof cfg.filePath === 'string' && cfg.filePath === path.join(projectRoot, 'config', 'default.json'), cfg.filePath);
  s.check('projectRoot 基于 __dirname 而非 cwd', cfg.projectRoot === projectRoot, { projectRoot: cfg.projectRoot, cwd: process.cwd() });
  s.check('get("app.name") === MiniGameBot', cfg.get('app.name') === 'MiniGameBot', cfg.get('app.name'));
  s.check('get("logging.level") === debug', cfg.get('logging.level') === 'debug', cfg.get('logging.level'));
  s.check('get("logging.maxBytes") 是正数', typeof cfg.get('logging.maxBytes') === 'number' && cfg.get('logging.maxBytes') > 0, cfg.get('logging.maxBytes'));
  s.check('get 缺失键返回默认值', cfg.get('no.such.key', 'fallback') === 'fallback');
  s.check('get 缺失键且无默认值返回 undefined', cfg.get('no.such.key') === undefined);
  s.check('get 深层缺失键返回默认值', cfg.get('logging.no.such.deep', 42) === 42);
  s.check('has() 正确', cfg.has('app.version') === true && cfg.has('no.such') === false);
  s.check('all() 返回深拷贝（改它不影响 Config）', (() => {
    const all = cfg.all();
    all.app.name = 'HACKED';
    return cfg.get('app.name') === 'MiniGameBot' && cfg.all().app.name === 'MiniGameBot';
  })());
  s.throws('get("") 抛 TypeError', () => cfg.get(''), /keyPath must be a non-empty string/);

  // 配置缺失：清晰错误
  const missingPath = path.join(projectRoot, 'config', '__no_such_config__.json');
  let e1 = null;
  try { loadConfig({ file: missingPath }); } catch (e) { e1 = e; }
  s.check('配置缺失抛 CONFIG_NOT_FOUND 且 message 含路径', !!e1 && e1.code === 'CONFIG_NOT_FOUND' && e1.message.indexOf(missingPath) >= 0, e1 && e1.message);

  // 非法 JSON：不静默吞掉
  const tmpDir = path.join(projectRoot, 'logs');
  fs.mkdirSync(tmpDir, { recursive: true });
  const badFile = path.join(tmpDir, '.bad-json-' + process.pid + '.json');
  fs.writeFileSync(badFile, '{ "app": ', 'utf8');
  let e2 = null;
  try { loadConfig({ file: badFile }); } catch (e) { e2 = e; }
  s.check('非法 JSON 抛 CONFIG_PARSE_ERROR 且 message 含路径', !!e2 && e2.code === 'CONFIG_PARSE_ERROR' && e2.message.indexOf(badFile) >= 0, e2 && e2.message);

  // 根不是对象（数组）：也报错
  fs.writeFileSync(badFile, '[]', 'utf8');
  let e3 = null;
  try { loadConfig({ file: badFile }); } catch (e) { e3 = e; }
  s.check('根为数组抛 CONFIG_INVALID_ROOT', !!e3 && e3.code === 'CONFIG_INVALID_ROOT', e3 && e3.message);
  fs.unlinkSync(badFile);

  // resolveProjectPath
  s.check('resolveProjectPath 相对路径', cfg.resolveProjectPath('logs/x.log') === path.join(projectRoot, 'logs', 'x.log'));
  s.check('resolveProjectPath 绝对路径原样', cfg.resolveProjectPath('/sdcard/a.txt') === '/sdcard/a.txt');
  s.throws('resolveProjectPath 禁止逃出项目根目录', () => cfg.resolveProjectPath('../outside.txt'), /escapes base directory/);

  s.finish({ cwd: process.cwd(), projectRoot: projectRoot });
})();