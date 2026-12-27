/**
 * MiniGameBot Phase 2A - 授权弹窗实时只读探针（诊断用）
 *
 * 在系统 MediaProjectionPermissionActivity 已显示时运行，只读检查：
 *  - accessibility 的窗口列表 / currentPackage / currentActivity
 *  - 不同 UiSelector 条件（仅 id / 仅 text / id+text / clickable 等）能否命中弹窗节点
 *  - 命中节点的 text / id / clickable / bounds 字段是否真实可读
 * 不做任何点击。
 *
 * 输出：results/dialog-probe.result.json
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RESULTS_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(RESULTS_DIR, 'dialog-probe.result.json');
const R = { test: 'phase2a_dialog_probe', time: new Date().toISOString(), note: '只读探针：不点击、不发起授权', probes: [] };

function errStr(e) { try { return String((e && (e.stack || e.message)) || e); } catch (_) { return 'unprintable'; } }

function snapNode(o) {
  if (!o) return null;
  const out = {};
  const fields = ['className', 'packageName', 'id', 'text', 'desc', 'clickable', 'enabled', 'visibleToUser'];
  for (let i = 0; i < fields.length; i++) {
    const k = fields[i];
    try { out[k] = o[k]; } catch (e) { out[k] = 'ERR:' + errStr(e); }
  }
  try {
    const b = o.boundsInScreen;
    out.bounds = [b.left, b.top, b.right, b.bottom];
    out.center = [b.centerX, b.centerY];
  } catch (e) { out.boundsError = errStr(e); }
  return out;
}

(async function main() {
  let acc;
  try { acc = require('accessibility'); } catch (e) { R.error = 'require: ' + errStr(e); fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2)); return; }

  R.env = { enabled: acc.enabled };
  try { R.env.currentPackage = acc.currentPackage(); } catch (e) { R.env.currentPackageErr = errStr(e); }
  try { R.env.currentActivity = acc.currentActivity(); } catch (e) { R.env.currentActivityErr = errStr(e); }

  // 窗口列表
  try {
    const wins = await acc.windows();
    R.windows = (wins || []).map(function (w) {
      try {
        const b = w.bounds;
        return { title: w.title, type: w.type, active: w.active, focused: w.focused, bounds: b ? [b.left, b.top, b.right, b.bottom] : null };
      } catch (e) { return { error: errStr(e) }; }
    });
  } catch (e) { R.windowsErr = errStr(e); }

  // root 文本概要
  try {
    const root = await acc.root();
    R.root = root ? { packageName: root.packageName, className: root.className } : null;
  } catch (e) { R.rootErr = errStr(e); }

  const TITLE_ID = 'com.android.systemui:id/dialog_title';
  const TITLE_TEXT_RE = /要开始使用.*(录制|投射)内容吗/;
  const probes = [
    { name: 'title_id_only', query: { id: TITLE_ID } },
    { name: 'title_text_regex_only', query: { text: TITLE_TEXT_RE } },
    { name: 'title_id_and_text_regex', query: { id: TITLE_ID, text: TITLE_TEXT_RE } },
    { name: 'title_id_and_text_string', query: { id: TITLE_ID, text: '要开始使用Bot.js录制或投射内容吗？' } },
    { name: 'button1_id_only', query: { id: 'android:id/button1' } },
    { name: 'button1_id_and_clickable', query: { id: 'android:id/button1', clickable: true } },
    { name: 'button2_id_only', query: { id: 'android:id/button2' } },
    { name: 'text_立即开始', query: { text: '立即开始' } },
  ];

  for (let i = 0; i < probes.length; i++) {
    const p = probes[i];
    const rec = { name: p.name, queryKeys: Object.keys(p.query), id: p.query.id, textType: p.query.text instanceof RegExp ? 'RegExp' : typeof p.query.text, clickable: p.query.clickable };
    const t = Date.now();
    try {
      const sel = acc.select(p.query);
      const raw = sel.firstOrNull();
      rec.rawIsPromise = !!(raw && typeof raw.then === 'function');
      const obj = await raw;
      rec.elapsedMs = Date.now() - t;
      rec.matched = !!obj;
      rec.snapshot = snapNode(obj);
    } catch (e) {
      rec.elapsedMs = Date.now() - t;
      rec.error = errStr(e);
    }
    R.probes.push(rec);
  }

  R.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8');
  console.log('[dialog-probe] done, matched=' + R.probes.filter(function (p) { return p.matched; }).map(function (p) { return p.name; }).join(','));
})().catch(function (e) {
  R.error = errStr(e);
  try { fs.writeFileSync(OUT_FILE, JSON.stringify(R, null, 2), 'utf8'); } catch (_) {}
});