// Induction 模块 1.1.2（归纳 + 绑定 CREADUCK-API，Electron 主进程）—— 每个 CreaDuck Mac 软件出厂都装；与 Swift 版行为一致。
// 负责本软件和 CREADUCK-API 客户端的绑定：登记到启动栏、程序坞 / ⌘Tab 归纳、Dock 右键菜单、更新提示（只走商城）。
// 中转站相关（登录、密钥、模型、余额、账号跟随 hub.key）归 CreaDuckKit，不在这里。
//
// 接入清单：
//   1. electron-builder 的 mac.extendInfo 加 "CreaDuckInduction": "1.1.2" 和 "LSUIElement": true
//      （以后台身份启动，由 Induction 按档位放出；否则归纳状态下再次 open 会被 LaunchServices 提回程序坞。adopt 时自检）
//   2. app.whenReady() 之后一行：
//      require('./lib/induction').adopt({ app, Menu, shell,
//        summary: '葡语实时翻译 · 三语会议字幕', category: '翻译', capabilities: ['翻译', '语音识别'],
//        fallback: () => true,                  // 没装 CREADUCK-API 时软件自己的设置（true = 程序坞显示）
//        dockMenu: () => [ /* 软件自己的程序坞菜单模板，可省略 */ ] });
//      bundle id 自动从 .app/Contents/Info.plist 读（打包后 package.json 没有 build 字段）；开发时没打包可传 bundleID。
//   3. Dock 菜单：交给 Induction 合并（传 dockMenu），软件不要自己调 app.dock.setMenu。
//   4. 设置页让位：managed() 为 true 时，软件自己的「在程序坞显示」开关禁用并显示「由 CREADUCK-API 管理」；onChange 刷新。
// 更新：只读 CREADUCK-API 写的 ~/Library/Application Support/CreaDuck/updates.json，有更高版本就提示去 CREADUCK-API 更新
//   （creaduckapi://store/app?id=<bundle id>&action=update）；软件自己不联网查、不下载安装包。软件原有的自更新要关掉。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const VERSION = '1.1.2';
const DIR = path.join(os.homedir(), 'Library', 'Application Support', 'CreaDuck');
const HUB_JSON = path.join(DIR, 'hub.json');
const UPDATES_JSON = path.join(DIR, 'updates.json');
const LEVELS = ['follow', 'release', 'collect'];
const TITLES = {
  collect: '归纳到 CREADUCK-API（程序坞和 ⌘Tab 一起）',
  release: '放出到程序坞和 ⌘Tab',
  follow: '跟随 CREADUCK-API 全局设置',
};

const state = { app: null, Menu: null, shell: null, dialog: null, id: null, fallback: () => true, dockMenu: null,
                offered: ['release', 'collect'], onChange: null, onUpdate: null, last: null, managed: null, policy: null,
                update: undefined, prompting: false, prompt: true, gitmefiveURL: null, watchers: [], want: null, recheck: null };

/** 旧的 active（用时显示）已删除，读到按 release 处理 */
function parseLevel(raw) { return raw === 'active' ? 'release' : (LEVELS.includes(raw) ? raw : null); }

function managed() {
  if (state.managed !== null) return state.managed;
  let found = fs.existsSync('/Applications/CREADUCK-API.app');
  if (!found) {
    try { found = execFileSync('/usr/bin/mdfind', ['kMDItemCFBundleIdentifier == "com.creaduck.api"'], { timeout: 3000 }).toString().trim() !== ''; } catch {}
  }
  state.managed = found;
  const t = setTimeout(() => { state.managed = null; }, 60000);
  if (t.unref) t.unref();
  return found;
}

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } }

/** hub.json → 档位（纯函数，测试用） */
function resolve(hub, id) {
  const ind = (hub && hub.induction) || {};
  let global = parseLevel(ind.default);
  if (!global || global === 'follow') global = hub && hub.collectDock === true ? 'collect' : 'release';
  const mine = parseLevel((ind.apps || {})[id]);
  return mine && mine !== 'follow' ? mine : global;
}

function level() {
  if (!managed()) return state.fallback() ? 'release' : 'collect';
  return resolve(readJSON(HUB_JSON), state.id);
}

// dock.show() 会激活软件，激活又触发 reapply：所以先看程序坞现在的样子，已经是要的就不再调（1.1.2 修的循环）。
// Electron 会忽略 show 之后 1 秒内的 hide：收起后 1.2 秒再查，没收起就补一次（最多 3 次）；期间改成放出就取消。
const HIDE_RECHECK_MS = 1200;
function dockVisible() {
  const d = state.app.dock;
  return typeof d.isVisible === 'function' ? !!d.isVisible() : state.policy;
}
function setDock(show) {
  state.want = show;
  if (state.recheck) { clearTimeout(state.recheck); state.recheck = null; }
  if (dockVisible() !== show) { if (show) state.app.dock.show(); else state.app.dock.hide(); }
  state.policy = show;
  if (!show) scheduleHideRecheck(3);
}
function scheduleHideRecheck(left) {
  if (left <= 0 || typeof state.app.dock.isVisible !== 'function') return;
  state.recheck = setTimeout(() => {
    state.recheck = null;
    if (state.want !== false || !state.app.dock.isVisible()) return;
    state.app.dock.hide();
    scheduleHideRecheck(left - 1);
  }, HIDE_RECHECK_MS);
  if (state.recheck.unref) state.recheck.unref();
}

function apply() {
  const l = level();
  setDock(l !== 'collect');
  if (l !== state.last) { state.last = l; updateDockMenu(); if (state.onChange) state.onChange(l); }
}

function request(l) {
  if (!state.id || !LEVELS.includes(l)) return;
  state.shell.openExternal(`creaduckapi://induction?app=${encodeURIComponent(state.id)}&level=${l}`);
}

/** 打开 CREADUCK-API 商城：带 action 时打开本软件的详情页（action=update 即更新） */
function openStore(action) {
  if (!managed()) { if (state.gitmefiveURL) state.shell.openExternal(state.gitmefiveURL); return; }
  const u = action && state.id ? `creaduckapi://store/app?id=${encodeURIComponent(state.id)}&action=${encodeURIComponent(action)}` : 'creaduckapi://store';
  state.shell.openExternal(u);
}
function openUpdate() { openStore('update'); }

function dockMenuItems() {
  const items = [];
  const v = availableUpdate();
  if (v) items.push({ label: `有新版本 ${v}（${managed() ? '去 CREADUCK-API 更新' : '从 gitmefive 商城获取'}）`, click: openUpdate });
  if (managed()) {
    const cur = level();
    for (const l of state.offered) if (l !== cur && TITLES[l]) items.push({ label: TITLES[l], click: () => request(l) });
  }
  if (items.length) items.push({ type: 'separator' });
  return items;
}

function updateDockMenu() {
  if (!state.Menu || !state.app || !state.app.dock) return;
  const own = state.dockMenu ? state.dockMenu() : [];
  const tpl = [...dockMenuItems(), ...own];
  if (tpl.length && tpl[tpl.length - 1].type === 'separator') tpl.pop();
  state.app.dock.setMenu(state.Menu.buildFromTemplate(tpl));
}

// ---------- 更新（只走商城） ----------

/** 按数字逐段比较版本号：a > b 返回 1，相等 0，小于 -1 */
function compareVersions(a, b) {
  const x = String(a).split('.').map((s) => parseInt(s, 10) || 0), y = String(b).split('.').map((s) => parseInt(s, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] || 0, q = y[i] || 0;
    if (p !== q) return p > q ? 1 : -1;
  }
  return 0;
}

/** updates.json 里本软件比当前更高的版本；没有文件 / 解析失败 / 没有条目 / 不更高都返回 null */
function availableUpdate(updates) {
  const j = updates || readJSON(UPDATES_JSON);
  if (!state.id || !state.app || (j.schema !== undefined && j.schema !== 1)) return null;
  const e = (j.apps || {})[state.id];
  const v = e && typeof e.version === 'string' ? e.version : null;
  return v && compareVersions(v, state.app.getVersion()) > 0 ? v : null;
}

function ignoredFile() { try { return path.join(state.app.getPath('userData'), 'induction.json'); } catch { return null; } }
function ignoredVersion() { const f = ignoredFile(); return f ? readJSON(f).ignoredUpdate || null : null; }
function setIgnored(v) {
  const f = ignoredFile(); if (!f) return;
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ ignoredUpdate: v })); } catch {}
}

/** 读一次 updates.json；有新版本且没被忽略就提示（启动、激活、文件变化时自动调用）。返回新版本号或 null */
function checkForUpdate() {
  const v = availableUpdate();
  if (v !== state.update) { state.update = v; updateDockMenu(); if (state.onUpdate) state.onUpdate(v); }
  if (v && state.prompt && !state.prompting && ignoredVersion() !== v) promptUpdate(v);
  return v;
}

function parentWindow() {
  try {
    const BrowserWindow = state.BrowserWindow || require('electron').BrowserWindow;
    const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.isVisible());
    return w && !w.isDestroyed() ? w : null;
  } catch { return null; }
}

async function promptUpdate(v) {
  const dialog = state.dialog || (() => { try { return require('electron').dialog; } catch { return null; } })();
  if (!dialog) return;
  state.prompting = true;
  setIgnored(v);   // 不管点哪个，这个版本都不再自动弹；Dock 菜单里保留「有新版本」入口
  try {
    const hub = managed();
    const opts = {
      type: 'info', message: `${state.app.getName()} 有新版本 ${v}`,
      detail: hub ? '请在 CREADUCK-API 商城里更新。' : '请从 gitmefive 商城下载 CREADUCK-API 获取更新。',
      // 「以后再说」放序号 0：弹窗被系统中止时 AppKit 返回 0，这样怎么结束都不会自己去打开商城
      buttons: ['以后再说', hub ? '去 CREADUCK-API 更新' : (state.gitmefiveURL ? '打开 gitmefive 商城' : '好')],
      defaultId: 1, cancelId: 0,
    };
    // 不挂窗口的异步 showMessageBox 在 Electron 45 / macOS 27 上会没人点就返回第一个按钮（Charter 1.1.1 同一问题）。
    // 有窗口：挂到窗口上，仍是异步，不卡住软件正在做的事；没有窗口：用同步弹窗。
    const win = parentWindow();
    const r = win ? await dialog.showMessageBox(win, opts) : { response: dialog.showMessageBoxSync(opts) };
    if (r && r.response === 1) openUpdate();
  } catch {} finally { state.prompting = false; }
}

// ---------- 登记 / 自检 ----------

function bundlePath(app) {
  const exe = app.getPath('exe');
  const i = exe.indexOf('.app/');
  return i > 0 ? exe.slice(0, i + 4) : exe;
}

/** 读本软件 .app/Contents/Info.plist（XML 或二进制都行） */
function readInfoPlist(app) {
  const f = path.join(bundlePath(app), 'Contents', 'Info.plist');
  let xml = '';
  try { xml = fs.readFileSync(f, 'utf8'); } catch { return null; }
  if (!xml.startsWith('<?xml')) { try { xml = execFileSync('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', f], { timeout: 3000 }).toString(); } catch { return null; } }
  const str = (k) => { const m = xml.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`)); return m ? m[1] : null; };
  const bool = (k) => { const m = xml.match(new RegExp(`<key>${k}</key>\\s*<(true|false)\\s*/>`)); return m ? m[1] === 'true' : null; };
  return { CFBundleIdentifier: str('CFBundleIdentifier'), CreaDuckInduction: str('CreaDuckInduction'), LSUIElement: bool('LSUIElement') };
}

function resolveID(app, bundleID) {
  if (bundleID) return bundleID;
  if (app.isPackaged !== false) { const info = readInfoPlist(app); if (info && info.CFBundleIdentifier) return info.CFBundleIdentifier; }
  try { return require(path.join(app.getAppPath(), 'package.json')).build.appId; } catch { return null; }
}

/** 接入自检：缺 LSUIElement、版本标记不对时返回提示（adopt 时打到日志）；没打包时不检查 */
function selfCheck(app = state.app) {
  if (!app || app.isPackaged === false) return [];
  const info = readInfoPlist(app);
  if (!info) return ['读不到 Info.plist，无法自检'];
  const out = [];
  if (info.LSUIElement !== true) out.push('Info.plist 缺 LSUIElement=true：归纳状态下再次打开软件会被 LaunchServices 提回程序坞');
  if (info.CreaDuckInduction !== VERSION) out.push(`Info.plist 的 CreaDuckInduction 应为 ${VERSION}（现在是 ${info.CreaDuckInduction || '空'}）`);
  return out;
}

function register(app, o) {
  const dir = path.join(DIR, 'apps');
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date().toISOString();
  const obj = { bundleID: state.id, name: o.name || app.getName(), path: bundlePath(app), summary: o.summary || '',
                category: o.category || '效率', capabilities: o.capabilities || [], version: app.getVersion(),
                induction: VERSION, updatedAt: now, lastLaunch: now };
  const f = path.join(dir, state.id + '.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(obj, null, 2));
  fs.renameSync(f + '.tmp', f);
}

/** 盯共享目录：CREADUCK-API 原子替换 hub.json / updates.json，盯目录比盯文件可靠；fs.watch 不行再退回每 2 秒看一次 */
function watch() {
  fs.mkdirSync(DIR, { recursive: true });
  const on = (name) => {
    if (!name || name === 'hub.json') apply();
    if (!name || name === 'updates.json') checkForUpdate();
  };
  try {
    const w = fs.watch(DIR, (_ev, name) => on(name && String(name)));
    w.on('error', () => { try { w.close(); } catch {} fallbackWatch(on); });
    if (w.unref) w.unref();
    state.watchers.push(() => w.close());
  } catch { fallbackWatch(on); }
}
function fallbackWatch(on) {
  const h = () => on('hub.json'), u = () => on('updates.json');
  fs.watchFile(HUB_JSON, { interval: 2000 }, h);
  fs.watchFile(UPDATES_JSON, { interval: 2000 }, u);
  state.watchers.push(() => { fs.unwatchFile(HUB_JSON, h); fs.unwatchFile(UPDATES_JSON, u); });
}
/** 停止盯文件（测试或退出时） */
function stop() {
  state.watchers.splice(0).forEach((f) => { try { f(); } catch {} });
  if (state.recheck) { clearTimeout(state.recheck); state.recheck = null; }
}

function adopt({ app, Menu, shell, dialog, BrowserWindow, bundleID, fallback, dockMenu, offered, onChange, onUpdate, promptForUpdates, gitmefiveURL, ...o }) {
  if (process.platform !== 'darwin' || !app.dock) return;
  Object.assign(state, { app, Menu, shell: shell || require('electron').shell, dialog, BrowserWindow, dockMenu, onChange, onUpdate });
  if (fallback) state.fallback = fallback;
  if (offered) state.offered = offered.filter((l) => TITLES[l]);
  if (promptForUpdates === false) state.prompt = false;
  if (gitmefiveURL) state.gitmefiveURL = gitmefiveURL;
  state.id = resolveID(app, bundleID);
  if (!state.id) console.warn('[Induction] 读不到 bundle id，无法登记到 CREADUCK-API');
  for (const p of selfCheck(app)) console.warn('[Induction]', p);
  try { if (state.id) register(app, o); } catch {}
  apply();
  watch();
  // LaunchServices 重新打开软件时会把它提回程序坞：按档位重新应用，顺便看一眼有没有新版本
  const reapply = () => { state.policy = null; apply(); checkForUpdate(); };
  app.on('did-become-active', reapply);
  app.on('activate', reapply);
  const t = setTimeout(checkForUpdate, 2000);
  if (t.unref) t.unref();
}

module.exports = { adopt, level, resolve, parseLevel, managed: () => managed(), refresh: apply, request, openStore, openUpdate,
  dockMenuItems, updateDockMenu, checkForUpdate, availableUpdate, compareVersions, selfCheck, readInfoPlist, stop, VERSION };
