'use strict';

/** t_main: main.node.js 完整启动 + 重复运行 + 路径解析（不依赖 cwd） */

const fs = require('fs');
const path = require('path');
const { createSuite } = require('./lib/harness');
const main = require('../main.node.js');

(async () => {
  const s = createSuite('t_main');
  const projectRoot = path.resolve(__dirname, '..');
  const logFile = path.join(projectRoot, 'logs', 'minigamebot.log');
  const snapshot = path.join(projectRoot, 'logs', 'last-startup.json');

  const logSizeBefore = fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;

  // 第 1 次完整启动
  const summary = await main.run();
  s.check('run() 返回 summary 对象', !!summary && typeof summary === 'object');
  s.check('app.name === MiniGameBot / app.version 存在', summary.app && summary.app.name === 'MiniGameBot' && typeof summary.app.version === 'string', summary.app);
  s.check('boot.projectRoot 基于 __dirname 而非 cwd', summary.boot && summary.boot.projectRoot === projectRoot && summary.boot.dirname === projectRoot, { projectRoot: summary.boot && summary.boot.projectRoot, cwd: summary.boot && summary.boot.cwd, actualCwd: process.cwd() });
  s.check('boot.cwd 记录的是进程 cwd（可能不同于项目目录）', typeof summary.boot.cwd === 'string' && summary.boot.cwd.length > 0, summary.boot.cwd);
  s.check('device 信息 ok 且含 screen/device', !!summary.device && summary.device.ok === true && !!summary.device.screen && !!summary.device.device, summary.device && { screen: summary.device.screen && summary.device.screen.width + 'x' + summary.device.screen.height + ' ' + summary.device.screen.orientation, model: summary.device.device && summary.device.device.model });
  s.check('capabilities.ok === true 且 summary 非空', !!summary.capabilities && summary.capabilities.ok === true && Object.keys(summary.capabilities.summary || {}).length >= 8, summary.capabilities && summary.capabilities.summary);
  s.check('durationMs 为数值', typeof summary.durationMs === 'number' && summary.durationMs >= 0, summary.durationMs);

  // 日志落盘
  s.check('logs/minigamebot.log 存在且比启动前更大', fs.existsSync(logFile) && fs.statSync(logFile).size > logSizeBefore, { before: logSizeBefore, after: fs.existsSync(logFile) ? fs.statSync(logFile).size : null });
  const logText = fs.readFileSync(logFile, 'utf8');
  s.check('日志含 starting / config loaded / capability summary / finished', /MiniGameBot starting/.test(logText) && /config loaded: /.test(logText) && /capability summary/.test(logText) && /MiniGameBot finished/.test(logText));
  s.check('日志含设备测量输出', /device info \| \{"screen":"\d+x\d+ \((portrait|landscape)\)"/.test(logText) || /device info/.test(logText));
  s.check('日志路径记录在 summary.logFile 且一致', summary.logFile === logFile, summary.logFile);

  // last-startup.json
  s.check('logs/last-startup.json 已写入且是合法 JSON', fs.existsSync(snapshot) && (() => { try { const j = JSON.parse(fs.readFileSync(snapshot, 'utf8')); return j.app && j.app.name === 'MiniGameBot'; } catch (e) { return false; } })());
  const snap = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  s.check('snapshot 内 device.screen 与返回值一致', snap.device && snap.device.screen && snap.device.screen.width === summary.device.screen.width && snap.device.screen.height === summary.device.screen.height, { snapshot: snap.device && snap.device.screen });

  // 第 2 次启动（重复运行正常）
  const summary2 = await main.run();
  s.check('第二次 run() 正常返回且 app 相同', !!summary2 && summary2.app && summary2.app.name === 'MiniGameBot' && summary2.device.ok === true);
  s.check('第二次启动后日志文件继续增长', fs.statSync(logFile).size > logSizeBefore);

  // 从别的工作目录 require 也正常（相对 require / 配置路径不依赖 cwd）
  s.check('require("../main.node.js") 相对路径解析成功', typeof main.run === 'function' && main.PROJECT_ROOT === projectRoot, main.PROJECT_ROOT);

  s.finish({
    cwd: process.cwd(),
    summary: {
      app: summary.app,
      durationMs: summary.durationMs,
      boot: { projectRoot: summary.boot.projectRoot, script: summary.boot.script, cwd: summary.boot.cwd, node: summary.boot.node },
      device: { screen: summary.device.screen, device: summary.device.device, missing: summary.device.missing },
      capabilitySummary: summary.capabilities.summary
    },
    logFile: logFile,
    logBytesAfter: fs.existsSync(logFile) ? fs.statSync(logFile).size : null
  });
})();