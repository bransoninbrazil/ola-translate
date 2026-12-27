// CreaDuckKit 1.13.0 CreaDuckHub（Electron 主进程，无依赖）：让软件出现在 CREADUCK-API 里，并跟随它的归纳
// 1.8.0 起程序坞 / ⌘Tab 归纳交给同目录的 induction.js（Induction 模块，1.8.1 起为 1.0.1），新接入直接用：
//   require('./induction').adopt({ app, Menu, shell, summary, category, capabilities, fallback: () => true, dockMenu: () => [...] })
// adoptHub 保留为兼容包装，转调 induction.adopt：
//   const { adoptHub } = require('./creaduck-hub');
//   app.whenReady().then(() => adoptHub({ app, summary: '葡语实时翻译 · 三语会议字幕', category: '翻译', capabilities: ['翻译', '语音识别'] }));
// electron-builder 的 mac.extendInfo 里加 "CreaDuckKit": "1.13.0"、"CreaDuckInduction": "1.1.1" 和 "LSUIElement": true，没启动过也能被 CREADUCK-API 扫到。
// 约定：登记文件 ~/Library/Application Support/CreaDuck/apps/<bundle id>.json；hub.json 的 induction.default / induction.apps
// （旧字段 collectDock 兼容；CREADUCK-API 改时发分布式通知 com.creaduck.api.hub，Electron 收不到，改为盯 hub.json）。
// 本来就不在程序坞的软件只登记、不受归纳影响。归纳后也不会出现在 ⌘Tab 里（macOS 把两者绑在一起）。
//
// 登录跟着 CREADUCK-API 走（1.7.0）：启动时调一次 followAccount(kit, { onState })，之后它自己盯 hub.key、并在 connect() 前再跟一次。
//   装了 CREADUCK-API 且已登录 → 自动换成同一账号的密钥（POST /v1/account/app-key，不开浏览器），原来别的账号的密钥作废；
//   CREADUCK-API 退出登录 → 它发的密钥一并断开；没装 → 照旧自己登录。
//   设置页登录按钮改成「由 CREADUCK-API 管理 / 打开 CREADUCK-API」：openCreaDuckAPI(shell, { login: true })。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const induction = require('./induction');

const VERSION = '1.13.0';
const HUB_BUNDLE_ID = 'com.creaduck.api';
const DEFAULT_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'CreaDuck');

let installedCache = null;   // { at, value }：mdfind 较慢，一分钟内复用结果
function hubInstalled() {
  if (installedCache && Date.now() - installedCache.at < 60000) return installedCache.value;
  let v = fs.existsSync('/Applications/CREADUCK-API.app');
  if (!v) { try { v = execFileSync('/usr/bin/mdfind', [`kMDItemCFBundleIdentifier == "${HUB_BUNDLE_ID}"`], { timeout: 3000 }).toString().trim() !== ''; } catch {} }
  installedCache = { at: Date.now(), value: v };
  return v;
}

/** CREADUCK-API 已安装且打开了旧的「统一收纳」（兼容旧字段；新代码看 induction.level()） */
function collectDock({ dir = DEFAULT_DIR, installed = hubInstalled } = {}) {
  if (!installed()) return false;
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'hub.json'), 'utf8')).collectDock === true; } catch { return false; }
}

function bundlePath(app) {
  // .../Foo.app/Contents/MacOS/Foo -> .../Foo.app
  const exe = app.getPath('exe');
  const i = exe.indexOf('.app/');
  return i > 0 ? exe.slice(0, i + 4) : exe;
}

/** 写登记文件，返回写入的内容（没有 bundle id 时返回 null） */
function registerHub(app, o = {}, dir = DEFAULT_DIR) {
  let id = o.bundleID;
  if (!id && app.isPackaged) { try { const b = require(path.join(app.getAppPath(), 'package.json')).build; id = b && b.appId; } catch {} }
  if (!id) return null;
  const apps = path.join(dir, 'apps');
  fs.mkdirSync(apps, { recursive: true });
  const obj = { bundleID: id, name: o.name || app.getName(), path: bundlePath(app), summary: o.summary || '',
    category: o.category || '效率', capabilities: o.capabilities || [], version: app.getVersion(),
    kit: VERSION, induction: induction.VERSION, updatedAt: new Date().toISOString() };
  const file = path.join(apps, id + '.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(obj, null, 2));
  fs.renameSync(file + '.tmp', file);
  return obj;
}

/**
 * 兼容包装：登记 + 按 CREADUCK-API 的归纳档位显示 / 隐藏程序坞图标（转调 induction.adopt）。返回 { apply, stop }。
 * 传了 dir / installed（测试用）时走 1.7 的旧实现，不碰真实目录。
 * @param {{app, Menu?, shell?, dockMenu?, name?, summary?, category?, capabilities?, bundleID?, dir?, installed?, interval?}} o
 */
function adoptHub({ app, dir, installed, interval = 2000, ...o }) {
  const none = { apply() {}, stop() {} };
  if (process.platform !== 'darwin') return none;
  if (dir || installed) return legacyAdoptHub({ app, dir: dir || DEFAULT_DIR, installed: installed || hubInstalled, interval, ...o });
  // 本来就不在程序坞的软件（LSUIElement / 已隐藏）只登记
  if (!app.dock || (typeof app.dock.isVisible === 'function' && !app.dock.isVisible())) {
    try { registerHub(app, o); } catch {}
    return none;
  }
  let Menu = o.Menu;
  if (!Menu) { try { Menu = require('electron').Menu; } catch {} }
  induction.adopt({ app, Menu, shell: o.shell, bundleID: o.bundleID, dockMenu: o.dockMenu, fallback: () => true,
    name: o.name, summary: o.summary, category: o.category, capabilities: o.capabilities });
  return { apply: induction.refresh, stop() {} };
}

/** 1.7 的旧实现（只看 collectDock），保留给测试注入目录用 */
function legacyAdoptHub({ app, dir = DEFAULT_DIR, installed = hubInstalled, interval = 2000, ...o }) {
  const none = { apply() {}, stop() {} };
  try { registerHub(app, o, dir); } catch {}
  if (!app.dock) return none;
  if (typeof app.dock.isVisible === 'function' && !app.dock.isVisible()) return none;
  let last = null;
  const apply = () => {
    const c = collectDock({ dir, installed });
    if (c === last) return;
    last = c;
    if (c) app.dock.hide(); else app.dock.show();
  };
  apply();
  const hub = path.join(dir, 'hub.json');
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  fs.watchFile(hub, { interval }, apply);
  return { apply, stop: () => fs.unwatchFile(hub, apply) };
}

// ---------- 登录跟着 CREADUCK-API 走 ----------

const ACCOUNT_URL = 'creaduckapi://account';
const LOGIN_URL = 'creaduckapi://account?login=1';
const fp = (k) => crypto.createHash('sha256').update(String(k)).digest('hex').slice(0, 32);
const markFile = (dir, client) => path.join(dir, 'managed', fp('client:' + client) + '.key');
// 用户在软件里自己退出的记号：有它时启动不跟随、不自动登录，直到用户再调 connect()（1.13.0）
const optOutFile = (dir, client) => path.join(dir, 'managed', fp('optout:' + client) + '.off');

/** CREADUCK-API 的登录状态：hub.key 的内容，没登录（文件不存在）返回 null */
function readHubKey(dir = DEFAULT_DIR) {
  try { return fs.readFileSync(path.join(dir, 'hub.key'), 'utf8').trim() || null; } catch { return null; }
}

/** 打开 CREADUCK-API 的账号页；login: true 直接发起登录 */
function openCreaDuckAPI(shell, { login = false } = {}) { return shell.openExternal(login ? LOGIN_URL : ACCOUNT_URL); }

const followers = new WeakMap();   // kit → { running, stop }

/**
 * 跟随 CREADUCK-API 的账号。返回 { state: 'standalone'|'managed'|'needLogin', email, changed }，也写到 kit.hub 和 onState。
 * 第一次调用会顺便：盯 hub.key 变化（CREADUCK-API 登录 / 退出 / 换账号）、设好 kit.beforeConnect（connect() 前再跟一次）。
 * @param {object} kit  CreaDuckKit 实例
 * @param {{dir?, installed?, onState?, watch?, interval?}} o
 */
function followAccount(kit, o = {}) {
  let f = followers.get(kit);
  // 第一次调用的参数会记住，之后（通知、connect 前）不传参数也用同一套
  const { dir = DEFAULT_DIR, installed = hubInstalled, onState = null, watch = true, interval = 2000 } = { ...(f ? f.opts : {}), ...o };
  if (!f) {
    f = { running: null, stop() {}, opts: { dir, installed, interval } };
    followers.set(kit, f);
    kit.beforeConnect = async () => (await followAccount(kit)).state;
    kit.onUserSignOut = () => {
      try { fs.mkdirSync(path.join(dir, 'managed'), { recursive: true }); fs.writeFileSync(optOutFile(dir, kit.config.client), String(Date.now()), { mode: 0o600 }); } catch {}
      try { fs.rmSync(markFile(dir, kit.config.client), { force: true }); } catch {}
    };
    kit.onUserSignIn = () => { try { fs.rmSync(optOutFile(dir, kit.config.client), { force: true }); } catch {} };
    if (watch) {
      const file = path.join(dir, 'hub.key');
      const on = () => { followAccount(kit).catch(() => {}); };
      try { fs.mkdirSync(dir, { recursive: true }); } catch {}
      fs.watchFile(file, { interval }, on);
      f.stop = () => fs.unwatchFile(file, on);
    }
  }
  if (onState) f.onState = onState;
  // 同一时间只跑一次，避免 hub.key 连续变化时换发两把密钥
  if (f.running) return f.running;
  f.running = (async () => {
    if (!installed()) { kit.hub = null; return report(f, kit, { state: 'standalone', email: null, changed: false }); }
    // 用户自己退出过：不领密钥，按普通登录处理（standalone），等用户点登录
    if (fs.existsSync(optOutFile(dir, kit.config.client))) { kit.hub = null; return report(f, kit, { state: 'standalone', email: null, changed: false, optedOut: true }); }
    const mark = markFile(dir, kit.config.client);
    let managed = false;
    try { managed = !!kit.key && fs.readFileSync(mark, 'utf8').trim() === fp(kit.key); } catch {}
    const r = await kit.followHub(readHubKey(dir), managed);
    if (r.state !== 'error') {
      try {
        if (r.managed && kit.key) { fs.mkdirSync(path.dirname(mark), { recursive: true }); fs.writeFileSync(mark, fp(kit.key), { mode: 0o600 }); }
        else fs.rmSync(mark, { force: true });
      } catch {}
    }
    // 跟随失败（如中转站 app-key 出错、网络不通）时不能报 managed：软件手里还是原来的密钥，
    // 退回普通登录（standalone），界面照常显示自己的账号和「登录 / 断开」，connect() 也走浏览器授权
    if (r.state === 'error') {
      kit.hub = null;
      return report(f, kit, { state: 'standalone', email: null, changed: false, error: r.error });
    }
    const state = r.email ? 'managed' : 'needLogin';
    kit.hub = { state, email: r.email || null };
    return report(f, kit, { state, email: r.email || null, changed: r.state === 'switched' || r.state === 'loggedOut' });
  })().finally(() => { f.running = null; });
  return f.running;
}
function report(f, kit, s) { if (f.onState) { try { f.onState(s); } catch {} } return s; }
/** 不再跟随（测试或退出时） */
function stopFollowing(kit) { const f = followers.get(kit); if (f) { f.stop(); followers.delete(kit); kit.beforeConnect = null; kit.onUserSignOut = null; kit.onUserSignIn = null; } }

module.exports = { adoptHub, induction, collectDock, registerHub, hubInstalled, followAccount, stopFollowing, readHubKey, openCreaDuckAPI,
  ACCOUNT_URL, LOGIN_URL, HUB_BUNDLE_ID, VERSION };
