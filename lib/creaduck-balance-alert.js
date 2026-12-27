// CreaDuckKit 1.13.0 积分提醒组件（Electron 主进程，无依赖）
// 积分跌破 5 / 用完时：① 程序坞角标 + 跳一下（Windows 是任务栏闪烁）② 屏幕底部、程序坞上方冒出蓝色圆润气泡 ③ 系统通知（点了打开充值页）
//
// 用法（主进程）：
//   const { showBalanceAlert, clearBalanceAlert } = require('./creaduck-balance-alert');
//   const electron = require('electron');
//   kit.onLowBalance = (a) => showBalanceAlert(electron, a, { lang: app.getLocale(), topupURL: kit.topupURL });
//   kit.onBalanceRestored = () => clearBalanceAlert(electron);
// 说明：Electron 拿不到程序坞里图标的准确位置，气泡放在屏幕底部中间、程序坞正上方（macOS 程序坞默认就在那里；Windows 在任务栏上方靠右）。
'use strict';
const { balanceText } = require('./creaduck-kit');

let bubbleWin = null, hideTimer = null;

/** 气泡页面（纯 HTML，按钮用 cdk://topup、cdk://later 通知主进程） */
function bubbleHTML(alert, lang) {
  const t = balanceText(alert, lang);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!doctype html><html dir="${t.rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><style>
html,body{margin:0;background:transparent;overflow:hidden;font-family:-apple-system,"PingFang SC","Segoe UI","Microsoft YaHei",system-ui,sans-serif;-webkit-user-select:none;user-select:none}
.w{padding:16px 16px 6px;display:flex;flex-direction:column;align-items:center}
.b{position:relative;width:320px;box-sizing:border-box;padding:16px 18px 14px;border-radius:24px;background:#2f7bf5;color:#fff;box-shadow:0 10px 26px rgba(24,60,160,.35);transform-origin:50% 100%;animation:pop .6s cubic-bezier(.3,1.4,.5,1) both}
.r{display:flex;gap:12px;align-items:center}
.f{width:46px;height:46px;flex:none;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;gap:7px}
.f i{width:6px;height:13px;border-radius:3px;background:#2f7bf5}
h1{margin:0;font-size:17px;font-weight:800;line-height:1.25}p{margin:2px 0 0;font-size:13px;line-height:1.35;color:rgba(255,255,255,.88)}
.a{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}
a{height:32px;line-height:32px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:700;text-decoration:none;color:rgba(255,255,255,.88);cursor:pointer}
a.t{background:#fff;color:#2f7bf5;font-weight:800;padding:0 16px}
.s{position:absolute;right:-9px;top:-11px;animation:tw 1.8s ease-in-out infinite}
.tail{width:24px;height:13px}
@keyframes pop{0%{opacity:0;transform:translateY(30px) scale(.4)}60%{opacity:1;transform:translateY(-6px) scale(1.05)}100%{opacity:1;transform:none}}
@keyframes tw{0%,100%{transform:scale(1) rotate(0)}50%{transform:scale(1.2) rotate(18deg)}}
@media (prefers-reduced-motion:reduce){.b,.s{animation:none}}
</style></head><body><div class="w"><div class="b">
<div class="r"><div class="f"><i></i><i></i></div><div><h1>${esc(t.title)}</h1><p>${esc(t.body)}</p></div></div>
<div class="a"><a href="cdk://later">${esc(t.later)}</a><a class="t" href="cdk://topup">${esc(t.topup)}</a></div>
<svg class="s" width="26" height="26" viewBox="0 0 30 30"><path d="M15 1c1.2 7.4 6.6 12.8 14 14-7.4 1.2-12.8 6.6-14 14-1.2-7.4-6.6-12.8-14-14C8.4 13.8 13.8 8.4 15 1z" fill="#2bd47e"/></svg>
</div><svg class="tail" viewBox="0 0 24 13"><path d="M0 0h24L13.4 12.2c-.7.8-2 .8-2.8 0z" fill="#2f7bf5"/></svg></div></body></html>`;
}

/**
 * 显示积分提醒
 * @param {object} electron  require('electron')（要用 app、BrowserWindow、Notification、screen、shell）
 * @param {{kind:'low'|'empty', available:number}} alert  kit.onLowBalance 给的
 * @param {{lang?:string, topupURL?:string, notify?:boolean, duration?:number}} [o]
 */
function showBalanceAlert(electron, alert, o = {}) {
  const { app, BrowserWindow, Notification, screen, shell } = electron;
  const lang = o.lang || (app && app.getLocale && app.getLocale()) || 'zh-Hans';
  const t = balanceText(alert, lang);
  const topup = () => { if (o.topupURL) shell.openExternal(o.topupURL); closeBubble(); };
  // ① 程序坞角标 / 任务栏闪烁
  if (process.platform === 'darwin' && app.dock) { app.dock.setBadge(t.badge); app.dock.bounce('informational'); }
  else if (BrowserWindow.getAllWindows()[0]) BrowserWindow.getAllWindows()[0].flashFrame(true);
  // ② 气泡
  closeBubble();
  const W = 352, H = 190;
  const area = screen.getPrimaryDisplay().workArea;
  const x = process.platform === 'darwin' ? Math.round(area.x + (area.width - W) / 2) : area.x + area.width - W - 12;
  const y = area.y + area.height - H;
  bubbleWin = new BrowserWindow({
    width: W, height: H, x, y, frame: false, transparent: true, resizable: false, movable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, backgroundColor: '#00000000',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
  });
  bubbleWin.setAlwaysOnTop(true, 'status');
  if (bubbleWin.setVisibleOnAllWorkspaces) bubbleWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  bubbleWin.webContents.on('will-navigate', (e, url) => { e.preventDefault(); if (url === 'cdk://topup') topup(); else closeBubble(); });
  bubbleWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bubbleWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(bubbleHTML(alert, lang)));
  bubbleWin.once('ready-to-show', () => bubbleWin && bubbleWin.showInactive());
  hideTimer = setTimeout(closeBubble, (o.duration || 8) * 1000);
  // ③ 系统通知
  if (o.notify !== false && Notification && Notification.isSupported()) {
    const n = new Notification({ title: t.title, body: t.body });
    n.on('click', topup);
    n.show();
  }
}

function closeBubble() {
  clearTimeout(hideTimer); hideTimer = null;
  if (bubbleWin && !bubbleWin.isDestroyed()) bubbleWin.destroy();
  bubbleWin = null;
}

/** 充值后收起角标和气泡 */
function clearBalanceAlert(electron) {
  const { app, BrowserWindow } = electron;
  if (process.platform === 'darwin' && app.dock) app.dock.setBadge('');
  else if (BrowserWindow.getAllWindows()[0]) BrowserWindow.getAllWindows()[0].flashFrame(false);
  closeBubble();
}

module.exports = { showBalanceAlert, clearBalanceAlert, bubbleHTML };
