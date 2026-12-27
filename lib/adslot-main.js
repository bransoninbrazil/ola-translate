// Adslot 1.2.1 主进程小文件（Electron 主进程 / 任何 Node）：读、盯总开关 ads.json，转给页面里的 CDAds.setConfig
//
// ads.json 由 CREADUCK-API 从 /v1/apps 的 ads 字段原样写入：
//   ~/Library/Application Support/CreaDuck/ads.json   {"schema":1,"enabled":true,"endpoint":"https://ads.gitmefive.com"}
// 没有文件、读不出、不是 JSON 对象：转给页面的是 null，也就是关。
//
// 最短接法（主进程，创建窗口后一行）：
//   require('./lib/adslot-main').attach(win.webContents);
// 页面每次加载完、文件每次变化，都会把最新内容交给 window.CDAds.setConfig（页面还没 init 时先存在 window.__cdadsAds，init 时自动取）。
// 只读文件，不联网。
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const FILE = path.join(os.homedir(), 'Library', 'Application Support', 'CreaDuck', 'ads.json');

/** 读一次。不是 JSON 对象一律返回 null（= 关） */
function read(file = FILE) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
  } catch { return null; }
}

/**
 * 盯文件：开始时回调一次，之后内容变了才回调（CREADUCK-API 原子替换也能收到）。
 * 盯目录（fs.watch，立刻）+ 每 2 秒看一次（目录还不存在、fs.watch 不可用时兜底）。返回 stop()。
 */
function watch(cb, { file = FILE, interval = 2000 } = {}) {
  let last, timer = null, stopped = false;
  const check = () => {
    if (stopped) return;
    const v = read(file); const s = JSON.stringify(v);
    if (s !== last) { last = s; try { cb(v); } catch {} }
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(check, 50); };
  check();
  let w = null;
  try { w = fs.watch(path.dirname(file), (_e, name) => { if (!name || String(name) === path.basename(file)) soon(); }); w.on('error', () => {}); } catch {}
  fs.watchFile(file, { interval }, soon);
  return function stop() { stopped = true; clearTimeout(timer); try { w && w.close(); } catch {} fs.unwatchFile(file, soon); };
}

/** 把开关接到一个窗口：页面加载完、文件变化时转给页面。窗口关闭自动停止。返回 stop()。 */
function attach(webContents, opts = {}) {
  let cur = null;
  const send = () => {
    if (!webContents || webContents.isDestroyed()) return;
    const v = JSON.stringify(cur);
    webContents.executeJavaScript(`window.__cdadsAds=${v};if(window.CDAds&&window.CDAds.setConfig)window.CDAds.setConfig(window.__cdadsAds);`, true).catch(() => {});
  };
  const stop = watch((v) => { cur = v; send(); }, opts);
  webContents.on('did-finish-load', send);
  webContents.once('destroyed', stop);
  return stop;
}

module.exports = { FILE, read, watch, attach };
