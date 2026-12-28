'use strict';

/** 资源审计：宿主 phase/ack 握手协议自测脚本（不访问 Provider）。 */

const kit = require('./lib/resource_audit_kit');
const rec = kit.createRecorder('probe_handshake');

(async function main() {
  rec.log('start', { pid: process.pid, mem: kit.memSnapshot() });
  const cp1 = await rec.hostCheckpoint('hello_1');
  const cp2 = await rec.hostCheckpoint('hello_2');
  rec.finish({ pass: cp1.acked === true && cp2.acked === true, cp1: cp1, cp2: cp2 });
})().catch(function (e) { try { rec.noteError('fatal', e); rec.finish({ pass: false, error: kit.errorSummary(e) }); } catch (_) {} });