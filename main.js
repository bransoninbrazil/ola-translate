// 葡语实时翻译 — Electron main process
// 负责：置顶窗口、系统音频授权、实时转写和翻译（都经 CreaDuck 中转站）、配置与记录保存
const { app, BrowserWindow, ipcMain, session, desktopCapturer, systemPreferences, shell, dialog, safeStorage, Menu } = require('electron');
const { CreaDuckKit, electronKeyStore } = require('./lib/creaduck-kit');
const { showBalanceAlert, clearBalanceAlert } = require('./lib/creaduck-balance-alert');   // 积分低/用完提醒
const { Vocab } = require('./lib/vocab');
const charter = require('./lib/charter');   // 出厂章程：署名、许可、法律文件和首次打开的同意
let vocab = null;   // 我的词库模块（独立存档 vocab.json）
const path = require('path');
const fs = require('fs');
const WebSocket = require('ws');

// 第一次打开 Olá 时，把旧版「葡语实时翻译」的设置（密钥、术语、说话人、词库）带过来，不影响旧版
function migrateOld() {
  try {
    const dst = app.getPath('userData');
    if (fs.existsSync(path.join(dst, 'config.json'))) return;
    for (const name of ['葡语实时翻译', 'pt-live-translator']) {
      const src = path.join(app.getPath('appData'), name);
      if (!fs.existsSync(path.join(src, 'config.json'))) continue;
      fs.mkdirSync(dst, { recursive: true });
      const old = JSON.parse(fs.readFileSync(path.join(src, 'config.json'), 'utf8'));
      // 旧版的外观参数不搬（新界面有自己的默认字号、栏宽、窗口大小）
      for (const k of ['fontSize', 'opacity', 'cols', 'bounds']) delete old[k];
      fs.writeFileSync(path.join(dst, 'config.json'), JSON.stringify(old, null, 2));
      if (fs.existsSync(path.join(src, 'vocab.json'))) fs.copyFileSync(path.join(src, 'vocab.json'), path.join(dst, 'vocab.json'));
      return;
    }
  } catch { /* ignore */ }
}
const CONFIG_PATH = () => path.join(app.getPath('userData'), 'config.json');
const DEFAULT_CONFIG = {
  plan: 'pro',             // 只有一个版本：Soniox（混说 + 区分说话人）
  selections: {},          // 每一步用哪个模型：{ 'pro.translate': { source:'creaduck'|'custom', model, endpoint } }
  customs: {},             // 其他服务商（按「版本.步骤」）：{ 'pro.translate': { presetId, base, proto, model } }，Key 另外加密保存
  meetingContext: '',
  sttLangs: ['pt', 'zh', 'en'], // 识别哪些语言
  sttStrict: true,         // 只在这些语言里识别（不会把葡语认成别的语言）
  pinned: true,            // 窗口置顶
  speakerProfiles: {},     // 旧版存下的说话人名字和语言：0.5.17 起不再使用（名字只在当前这场会议有效），留着不删
  chLangs: {},             // 同上
  keyterms: '',            // 逗号分隔：人名、公司名、术语，提高识别率
  glossary: '',            // 翻译术语表，每行 "葡语=中文=English"
  source: 'both',          // mic | system | both
  micDeviceId: 'default',
  endpointingMs: 800,
  theme: "light", view: "columns", fontSize: 17,
  focusPos: 0.7,           // 注视线：最新一句停在窗口高度的 70% 处（设置里可拖动）
  opacity: 1,
  cols: [34, 32, 34],
  saveLog: true,
  logDir: '',              // 记录保存的文件夹；空 = 文稿/Olá 翻译记录
  bounds: null,
};

let config = { ...DEFAULT_CONFIG };
function loadConfig() {
  migrateOld();
  try { config = { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH(), 'utf8')) }; } catch { /* first run */ }
  // 环境变量也可以提供 key
  // 识别和翻译都改走 CreaDuck 账号，旧版手填的 Soniox / Deepgram / DeepSeek 密钥不再使用，从配置文件里删掉
  const OLD = ['sttLanguage', 'sonioxKey', 'sonioxModel', 'deepgramKey', 'sttModel', 'deepseekKey', 'deepseekModel', 'deepseekBaseUrl'];
  // 旧版「识别引擎」设置 → 语音识别这一步的模型
  if (config.engine) config.plan = config.engine === 'deepgram' ? 'basic' : 'pro';
  // 旧的单一版本「standard」→ 拆成 pro / basic：翻译和纪要两个版本都沿用，语音识别按厂商归到对应版本
  if (config.plan === 'standard' || Object.keys(config.selections || {}).some((k) => k.startsWith('standard.')) || Object.keys(config.customs || {}).some((k) => k.startsWith('standard.'))) {
    const move = (obj) => {
      const out = {};
      for (const [k, v] of Object.entries(obj || {})) {
        if (!k.startsWith('standard.')) { out[k] = v; continue; }
        const step = k.slice(9);
        if (step === 'sttRealtime') out[`${/deepgram/.test((v && v.model) || '') ? 'basic' : 'pro'}.${step}`] = v;
        else { out[`pro.${step}`] = v; out[`basic.${step}`] = v; }
      }
      return out;
    };
    config.selections = move(config.selections); config.customs = move(config.customs);
    if (config.plan === 'standard') config.plan = 'pro';
    try { saveConfig(); } catch { /* ignore */ }
  }
  // 0.5.13：基础版（Deepgram）并入唯一的 Soniox 版。Pro 里没设过的翻译 / 纪要沿用基础版的选择；基础版的旧设置留着不删
  const rtSel = (config.selections || {})['pro.sttRealtime'];
  if (config.plan !== 'pro' || (rtSel && /deepgram/i.test(rtSel.model || ''))) {
    const sel = { ...(config.selections || {}) }, cus = { ...(config.customs || {}) };
    if (config.plan === 'basic') for (const step of ['translate', 'chat']) {
      const from = `basic.${step}`, to = `pro.${step}`;
      if (sel[to] || !sel[from]) continue;
      if (sel[from].source === 'custom' && cus[from]) { cus[to] = { ...cus[from], keyFrom: from }; sel[to] = { source: 'custom', endpoint: to }; }
      else sel[to] = sel[from];
    }
    if (rtSel && /deepgram/i.test(rtSel.model || '')) delete sel['pro.sttRealtime'];
    config.selections = sel; config.customs = cus; config.plan = 'pro';
    try { saveConfig(); } catch { /* ignore */ }
  }
  if (config.engine) OLD.push('engine');
  if (OLD.some((k) => k in config)) {
    OLD.forEach((k) => delete config[k]);
    try { saveConfig(); } catch { /* ignore */ }
  }
}
function saveConfig() {
  fs.mkdirSync(path.dirname(CONFIG_PATH()), { recursive: true });
  fs.writeFileSync(CONFIG_PATH(), JSON.stringify(config, null, 2));
}

let win;
// 图钉只管「浮在其他窗口上面」。窗口始终只在一个桌面，不要用 setVisibleOnAllWorkspaces(true)，否则每个桌面都会出现它
function applyPin() {
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(config.pinned !== false, 'floating');
}
function createWindow() {
  const b = config.bounds || { width: 1120, height: 635 };
  win = new BrowserWindow({
    ...b,
    minWidth: 420,
    minHeight: 240,
    frame: false,
    transparent: false,
    backgroundColor: config.theme === 'dark' ? '#18191d' : '#ffffff',
    alwaysOnTop: true,
    hasShadow: true,
    fullscreenable: false,
    title: 'Olá · 葡语实时翻译',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  // 普通置顶（floating）：在其他窗口上面，但低于微信/系统截图的选框层，截图时可以框选到它
  // （之前用 screen-saver 最高层，会盖住截图工具的选框）
  applyPin();
  win.setOpacity(config.opacity);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // 设置页里的外部链接（如「去哪拿密钥？」）用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });

  const saveBounds = () => { if (win && !win.isDestroyed() && !collapsedFrom) { config.bounds = win.getBounds(); saveConfig(); } };
  win.on('moved', saveBounds);
  win.on('resized', saveBounds);
}

// ---------------- CreaDuck 账号（翻译和会议纪要都走 api.creaduck.com） ----------------
let kit = null;
let cdLogin = null;          // 正在进行的登录：{ ctl: AbortController }
let cdRefreshedAt = 0;
// 版本 → 每一步（授权页按版本让用户选模型，设置页也按这个结构显示）
// 只有一个版本（0.5.13 起）：语音识别用 Soniox，葡/中/英混说、区分说话人，也比 Deepgram 省积分。id 沿用 'pro'，以前的模型选择照样有效
const PLANS = [
  { id: 'pro', name: 'Olá 翻译', note: '', needs: [{ solution: 'sttRealtime', title: '语音识别', vendors: ['soniox'] }, { solution: 'translate', title: '翻译' }, { solution: 'chat', title: '会议纪要' }] },
];
const DEFAULT_PLAN = 'pro';
// 授权页和设置页用的厂商限定：{ sttRealtime: ['soniox'] }（中转站会拒绝限定以外的厂商）
const planVendors = (p) => Object.fromEntries(p.needs.filter((n) => n.vendors).map((n) => [n.solution, n.vendors]));
const plan = () => PLANS.find((p) => p.id === config.plan) || PLANS.find((p) => p.id === DEFAULT_PLAN);
const needs = () => plan().needs.map((n) => n.solution);
const selKey = (solution) => `${plan().id}.${solution}`;
// 某一步在当前版本里限定的厂商（只有语音识别有限定）
const stepVendors = (solution) => (plan().needs.find((n) => n.solution === solution) || {}).vendors || null;
const vendorOk = (vendors, m) => !vendors || vendors.some((v) => m.vendor === v || String(m.id).toLowerCase().includes(v));
// 限定厂商后的默认模型：这家的均衡档，没有就便宜，再没有就质量，再没有就第一个
function defaultModel(solution) {
  const vendors = stepVendors(solution);
  if (!vendors) return null;
  const list = ((kit && kit.catalog[solution]) || []).filter((m) => vendorOk(vendors, m));
  for (const g of kit.picks(solution, { vendors: 10 })) {
    if (!vendorOk(vendors, { vendor: g.vendor, id: '' })) continue;
    for (const k of ['balanced', 'cheap', 'quality']) { const o = g.options.find((x) => x.kind === k); if (o) return o.model.id; }
  }
  return list.length ? list[0].id : null;
}
function via(solution) {
  const sel = (config.selections || {})[selKey(solution)] || { source: 'creaduck' };
  const vendors = stepVendors(solution);
  if (sel.source === 'custom' || !vendors || !kit) return sel;
  const list = (kit.catalog[solution] || []).filter((m) => vendorOk(vendors, m));
  return list.some((m) => m.id === sel.model) ? sel : { source: 'creaduck', model: defaultModel(solution) || sel.model };
}

// 其他服务商的 Key：用系统钥匙串加密，存在 endpoint-keys.bin（不写进 config.json）
const EP_KEYS = () => path.join(app.getPath('userData'), 'endpoint-keys.bin');
function loadEpKeys() {
  try {
    const buf = fs.readFileSync(EP_KEYS());
    return JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8'));
  } catch { return {}; }
}
function saveEpKeys(keys) {
  const txt = JSON.stringify(keys);
  fs.writeFileSync(EP_KEYS(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(txt) : txt, { mode: 0o600 });
}
// 从基础版并过来的设置：Key 还在原来的名下，直到重新保存
const epKey = (id) => { const keys = loadEpKeys(), c = (config.customs || {})[id]; return keys[id] || (c && c.keyFrom && keys[c.keyFrom]) || null; };
// 其他服务商的地址、模型和 Key（endpoint id 就是「版本.步骤」）
function endpointResolver(id) {
  const c = (config.customs || {})[id];
  if (!c) return null;
  const preset = CreaDuckKit.presets.find((p) => p.id === c.presetId);
  return { endpoint: { id, name: preset ? preset.name : '自定义', proto: c.proto || 'openai', base: c.base, model: c.model }, key: epKey(id) };
}

let hubFail = '';   // 跟随 CREADUCK-API 账号失败的原因（空 = 正常）
function kitReady() { if (!kit) setupKit(); return kit; }
function setupKit() {
  kit = new CreaDuckKit({
    client: 'Ola 翻译', scene: '葡语实时翻译', returnURL: 'ola://connected',
    plans: PLANS.map((p) => ({ id: p.id, name: p.name, needs: p.needs.map((n) => n.solution), vendors: planVendors(p) })), defaultPlan: DEFAULT_PLAN, endpointResolver,
    onAccountChange: () => send('cd:state', cdState()),   // 每次用完模型积分会变
    onLowBalance: (a) => showBalanceAlert(require('electron'), a, { lang: app.getLocale(), topupURL: kit.topupURL }),
    onBalanceRestored: () => clearBalanceAlert(require('electron')),
    store: electronKeyStore(safeStorage, path.join(app.getPath('userData'), 'creaduck.key')),
  });
  if (kit.isConnected) refreshKit().catch(() => {});
  // 装了 CREADUCK-API：登录跟着它走（它登录 / 退出 / 换账号，这里自动同步，不再自己开浏览器）
  try {
    require('./lib/creaduck-hub').followAccount(kit, { onState: (s) => {
      // 没跟上（网络或中转站换账号接口出错）：先退回软件自己登录，免得界面显示「由 CREADUCK-API 管理」却还是旧账号
      hubFail = s.error ? (s.error.message || String(s.error.status || 'error')) : '';
      if (hubFail) console.warn('[hub follow] 没能跟上 CREADUCK-API 的账号：', hubFail);
      if (s.changed && kit.isConnected) refreshKit().catch(() => {});
      send('cd:state', { ...cdState(), hub: s.state, hubFail });
    } }).catch(() => {});
  } catch (e) { console.warn('[hub follow]', e && e.message); }
}
function cdState() {
  const a = (kit && kit.account) || {};
  return {
    connected: !!(kit && kit.isConnected), logging: !!cdLogin,
    email: a.email || '', available: a.available ?? null, lowBalance: !!a.lowBalance,
    subscribed: !!(kit && kit.isSubscriber),   // 订阅用户不看广告
    subscription: a.subscription || null,      // 设置页账号分组显示「订阅中」
  };
}
async function refreshKit() {
  await kit.refresh(needs());
  cdRefreshedAt = Date.now();
  send('cd:state', cdState());
  return cdState();
}
// 用之前确认模型目录已经拿到（启动时没网、刚登录等情况），最多每 30 秒补一次
async function ensureKit(solution) {
  if (via(solution).source === 'custom') return;
  if (kit.isConnected && !kit.available(solution) && Date.now() - cdRefreshedAt > 30000) await refreshKit().catch(() => {});
}
function kitStatus(err) { return err && err.code === 'hubLogin' ? 'hubLogin' : err && err.code === 'notConnected' ? (kit && kit.hub ? 'hubLogin' : 'login') : (err && err.status) || 0; }

// ---- 设置页「服务」：CreaDuckKit 统一组件（renderer/creaduck-settings.js）要的数据 ----
function cdkSnapshot() {
  const customs = {};
  for (const [id, c] of Object.entries(config.customs || {})) customs[id] = { ...c, hasKey: !!epKey(id) };
  const p = plan();
  const selections = { ...(config.selections || {}) };
  for (const n of p.needs) if (n.vendors) selections[`${p.id}.${n.solution}`] = via(n.solution);
  const snap = kit.snapshot({ plans: PLANS.map((pl) => ({ id: pl.id, name: pl.name, note: pl.note, vendors: planVendors(pl), needs: pl.needs.map(({ solution, title }) => ({ solution, title })) })), plan: p.id, selections });
  for (const st of snap.steps) {
    const vendors = stepVendors(st.solution);
    if (vendors) {   // 这个版本只用指定厂商：其他厂商的按钮和下拉项都不显示
      st.vendors = st.vendors.filter((v) => vendorOk(vendors, { vendor: v.vendor, id: '' }));
      st.groups = st.groups.filter((g) => vendorOk(vendors, { vendor: g.vendor, id: '' }));
      const ids = new Set(st.groups.flatMap((g) => g.models));
      st.recommended = (st.recommended || []).filter((id) => ids.has(id));
      if (!ids.has(st.current)) st.current = defaultModel(st.solution);
      const m = (kit.catalog[st.solution] || []).find((x) => x.id === st.current);
      st.description = (m && m.description) || '';
    }
    if (!st.description) st.description = reason(st);
  }
  if (hubFail && snap.hub) snap.hub = null;   // 跟随失败：设置页照常显示登录 / 断开，可以直接换账号
  return { snap, customs, waiting: !!cdLogin, hubFail };
}
// 中转站没给模型说明时，按厂商和档位给一句推荐理由
function reason(st) {
  if (st.selection && st.selection.source === 'custom') return '';
  let kind = '', vendor = '';
  for (const v of st.vendors || []) for (const c of v.cells || []) if (c && c.model.id === st.current) { kind = c.kind; vendor = v.vendor; }
  const id = String(st.current || '').toLowerCase();
  const who = st.solution === 'sttRealtime'
    ? (vendor === 'soniox' || id.includes('soniox') ? '葡语、中文、英文混着说都能认，能分清不同说话人。' : '')
    : '';
  const tier = { cheap: '这一档最省积分，适合长时间开着用。', balanced: '速度和效果兼顾，大多数会议用它就够了。', quality: '效果最好，也最费积分，适合重要会议。' }[kind] || '';
  return who + tier;
}
// 打开设置时先按中转站实时目录刷新（模型以中转站为准，不缓存）
ipcMain.handle('cdk:snapshot', async (_e, { fresh } = {}) => { kitReady();
  if (fresh && kit.isConnected) await refreshKit().catch(() => {});
  return cdkSnapshot();
});
// 估算费用用的单价（积分）。中转站的模型目录不给单价，这里用 2026-12-24 真实账单实测；没实测过的翻译模型不报数
const RATE = { sttPerMin: 0.21, perCall: { 'qwen3.8-flash': 0.027 } };
ipcMain.handle('cost:rates', () => { kitReady();
  const sel = via('translate');
  if (sel.source === 'custom') return { sttPerMin: RATE.sttPerMin, perCall: 0, trNote: 'custom' };
  let model = sel.model; try { model = kit._target('translate', sel).model; } catch { /* 没登录：按选择的模型 */ }
  return { sttPerMin: RATE.sttPerMin, perCall: RATE.perCall[model] ?? null, trNote: RATE.perCall[model] == null ? 'unknown' : '' };
});
ipcMain.handle('cdk:setPlan', (_e, id) => { kitReady();
  if (PLANS.some((p) => p.id === id)) { config.plan = id; saveConfig(); restartStt(); }
  return cdkSnapshot();
});
ipcMain.handle('cdk:select', (_e, { plan: pid, solution, selection }) => { kitReady();
  config.selections = { ...(config.selections || {}), [`${pid}.${solution}`]: selection };
  saveConfig();
  if (solution === 'sttRealtime') restartStt();
  return cdkSnapshot();
});
// 保存一步的其他服务商；key 不传时保留原来的 Key
ipcMain.handle('cdk:customSave', (_e, { plan: pid, solution, data }) => { kitReady();
  const id = `${pid}.${solution}`;
  const kept = epKey(id);
  config.customs = { ...(config.customs || {}), [id]: { presetId: data.presetId || 'custom', base: String(data.base || '').trim().replace(/\/+$/, ''), proto: data.proto === 'anthropic' ? 'anthropic' : 'openai', model: String(data.model || '').trim() } };
  config.selections = { ...(config.selections || {}), [id]: { source: 'custom', endpoint: id } };
  if (data.key !== undefined) { const keys = loadEpKeys(); if (data.key) keys[id] = data.key; else delete keys[id]; saveEpKeys(keys); }
  else if (kept) { const keys = loadEpKeys(); if (!keys[id]) { keys[id] = kept; saveEpKeys(keys); } }
  saveConfig();
  return cdkSnapshot();
});
// 拉取其他服务商的模型列表；没填新 Key 时用这一步已保存的
ipcMain.handle('cdk:fetchModels', async (_e, { id, base, proto, key }) => { kitReady();
  try { return { models: await kit.fetchModels({ base, proto }, key || (id && epKey(id)) || '') }; }
  catch (err) { return { error: err.message.replace('连不上中转站', '连不上服务商').replace('中转站出错', '服务商出错') }; }
});
ipcMain.on('open:url', (_e, u) => { if (/^https:\/\//.test(String(u))) shell.openExternal(u); });

// 授权页的「打开 App」按钮会跳回 ola://connected，收到后立刻去查登录结果
function onDeepLink(url) {
  if (String(url || '').startsWith('ola://') && kit) kit.wake();
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', (_e, argv) => onDeepLink(argv.find((a) => a.startsWith('ola://'))));
app.on('open-url', (e, url) => { e.preventDefault(); onDeepLink(url); });
if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient('ola', process.execPath, [path.resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient('ola');

ipcMain.handle('cd:state', () => { kitReady(); return cdState(); });
ipcMain.handle('cd:connect', async () => { kitReady();
  if (cdLogin) return { ...cdState(), error: '正在等浏览器里授权' };
  cdLogin = { ctl: new AbortController() };
  send('cd:state', cdState());
  let error = '';
  const gate = kit.beforeConnect;
  if (hubFail) kit.beforeConnect = null;   // 跟随失败时允许直接在浏览器里登录
  try {
    await kit.connect({
      open: (u) => shell.openExternal(u),
      onPending: (p) => send('cd:pending', p),
      signal: cdLogin.ctl.signal,
    });
    cdRefreshedAt = Date.now();
    // 授权页上选的模型 → 每一步的设置（选了「其他服务商」的那一步保持软件里原来的设置）
    const g = kit.grant;
    if (g) {
      if (g.plan && PLANS.some((p) => p.id === g.plan)) config.plan = g.plan;
      for (const [s, m] of Object.entries(g.models || {})) if (m) config.selections = { ...(config.selections || {}), [selKey(s)]: { source: 'creaduck', model: m } };
      saveConfig();
    }
  } catch (err) {
    error = err.code === 'cancelled' ? '' : err.code === 'hubLogin' ? '请在 CREADUCK-API 登录，登录后这里会自动同步' : err.message;
  }
  kit.beforeConnect = gate;
  cdLogin = null;
  send('cd:state', cdState());
  return error ? { ...cdState(), error } : cdState();
});
// 更新只走 gitmefive 商城：装了 CREADUCK-API 就打开它的商城，没装就打开 gitmefive 主站（地址待定）
const GITMEFIVE_URL = '';
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.on('app:about', async () => {   // 挂在主窗口上的异步弹窗：开着「关于」也不卡住翻译
  const c = charter.charter; if (!c || !win || win.isDestroyed()) return;
  const { response } = await dialog.showMessageBox(win, { type: 'info', message: `关于 ${c.app.name}`, detail: charter.attribution(c), buttons: ['好', '查看《隐私政策》'], defaultId: 0, cancelId: 0 });
  if (response === 1) charter.openLegal('privacy');
});
ipcMain.handle('ads:info', () => ({ app: 'com.creaduck.ola', version: app.getVersion(), headers: charter.headers(), subscribed: cdState().subscribed }));
ipcMain.handle('app:checkUpdate', () => {
  const induction = require('./lib/induction');
  // 装了 CREADUCK-API：打开本软件的商城详情页（Induction 1.1.0 起统一走它）
  if (induction.managed()) { induction.openUpdate(); return { via: 'hub' }; }
  if (GITMEFIVE_URL) { shell.openExternal(GITMEFIVE_URL); return { via: 'site' }; }
  return { via: 'none' };
});
ipcMain.on('cd:openHub', (_e, o) => { require('./lib/creaduck-hub').openCreaDuckAPI(shell, { login: !!(o && o.login) }); });
ipcMain.on('cd:cancel', () => { if (cdLogin) cdLogin.ctl.abort(); });
ipcMain.handle('cd:refresh', async () => { kitReady();
  if (!kit.isConnected) return cdState();
  try { return await refreshKit(); } catch (err) { return { ...cdState(), error: err.message }; }
});
ipcMain.handle('cd:disconnect', async () => { kitReady(); await kit.disconnect(); send('cd:state', cdState()); return cdState(); });
ipcMain.on('cd:topup', () => { kitReady(); if (kit) shell.openExternal(kit.topupURL); });

app.whenReady().then(async () => {
  // Induction：登记到 CREADUCK-API，程序坞 / ⌘Tab 归纳由它统一管理（没装 CREADUCK-API 时照常显示在程序坞）
  try {
    // bundle id 由 Induction 1.1.0 自动从 Info.plist 读；更新提示读 CREADUCK-API 写的 updates.json
    require('./lib/induction').adopt({ app, Menu, shell, dialog, summary: '葡语实时翻译 · 三语会议字幕', category: '翻译',
      capabilities: ['翻译', '语音识别'], fallback: () => true, gitmefiveURL: GITMEFIVE_URL || null });
  } catch (e) { console.warn('[induction]', e && e.message); }
  const RES = app.isPackaged ? process.resourcesPath : __dirname;   // 章程和法律文件在安装包的 Contents/Resources 里（asar 外面），商城上架时从那里读章程
  // Charter：核对章程；第一次打开（或法律文件更新后）用它自己的小窗口请用户同意，不同意就退出；主窗口要等它返回 true 才建。法律文件放在安装包的 Resources 里，浏览器才打得开
  if (!(await charter.adopt({ app, dialog, shell, BrowserWindow, file: path.join(RES, 'charter.json'),
    legalDir: path.join(RES, 'legal'), expectedSha256: require('./package.json').charterSha256 }))) return;
  loadConfig();
  vocab = new Vocab(app.getPath('userData'));
  setTimeout(() => vocab.autoSync(), 3000); // 读过本机搜狗词库的话，每次启动同步一次新学的词

  // 允许麦克风 / 媒体权限
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(['media', 'audioCapture', 'display-capture'].includes(permission)));
  session.defaultSession.setPermissionCheckHandler(() => true);

  // getDisplayMedia -> 系统音频 loopback（macOS 14.2+ 走 CoreAudio Tap，不需要 BlackHole）
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => callback({ video: sources[0], audio: 'loopback' }))
      .catch(() => callback(null));
  }, { useSystemPicker: false });

  createWindow();
  require('./lib/adslot-main').attach(win.webContents);   // 广告总开关：盯本机 ads.json，转给页面；没有文件就是关
  // 先让窗口显示出来，再读钥匙串里的 CreaDuck 密钥（读钥匙串是同步的，放前面会让启动卡好几秒）
  win.webContents.once('did-finish-load', () => setTimeout(() => kitReady(), 200));
  // 页面进程意外退出或卡死时自动重新加载，避免整窗白屏
  win.webContents.on('render-process-gone', (_e, d) => { console.error('renderer gone:', d && d.reason); if (win && !win.isDestroyed()) setTimeout(() => win.reload(), 500); });
  win.on('unresponsive', () => { console.error('renderer unresponsive'); if (win && !win.isDestroyed()) win.webContents.forcefullyCrashRenderer(); });
});
app.on('window-all-closed', () => { stopStt(); app.quit(); });

// ---------------- IPC: 配置 / 窗口 ----------------
ipcMain.handle('config:get', () => config);
ipcMain.handle('config:set', (_e, patch) => {
  config = { ...config, ...patch };
  saveConfig();
  if (patch.opacity != null && win) win.setOpacity(Number(patch.opacity));
  return config;
});
ipcMain.on('win:close', () => app.quit());
ipcMain.on('win:minimize', () => win && win.minimize());
// 置顶 / 取消置顶
ipcMain.handle('win:pin', (_e, on) => {
  config.pinned = !!on; saveConfig();
  applyPin();
  return config.pinned;
});

// ---------------- 录音（边录边写文件，不占内存） ----------------
let recFile = null;
ipcMain.handle('rec:start', (_e, ext) => {
  fs.mkdirSync(logDir(), { recursive: true });
  recFile = path.join(logDir(), `录音_${stamp()}.${ext || 'webm'}`);
  fs.writeFileSync(recFile, Buffer.alloc(0));
  return recFile;
});
ipcMain.on('rec:chunk', (_e, buf) => { if (recFile) fs.appendFileSync(recFile, Buffer.from(buf)); });
ipcMain.handle('rec:stop', () => { const f = recFile; recFile = null; return f; });
ipcMain.on('open:path', (_e, p) => { if (p) shell.showItemInFolder(p); });

// ---------------- 会议纪要 ----------------
ipcMain.handle('minutes:make', async (_e, { lines, speakers }) => { kitReady();
  let transcript = lines.map((l) => `[${l.time}] ${l.speaker || '某人'}（${l.src}）：${l.text}${l.zh && l.src !== 'zh' ? `\n  （中译：${l.zh}）` : ''}`).join('\n');
  if (transcript.length > 150000) transcript = transcript.slice(-150000); // 太长只取后段
  const bg = (config.meetingContext || '').trim();
  const sys = [
    '你是专业的会议秘书。根据下面的实时语音转写（可能有识别错误，葡语/中文/英文混杂）写一份简体中文会议纪要。',
    '结构：# 会议纪要（标题含日期）\n## 基本信息（时间、参会人及说话人对应）\n## 会议概要（3-5 句）\n## 讨论要点（按议题分组，写清谁提出了什么）\n## 决定事项\n## 待办事项（表格：事项 | 负责人 | 截止时间，未提到写"未定"）\n## 需要确认的问题',
    '要求：只写转写里有依据的内容，不编造；数字、金额、日期、人名、公司名保持准确；识别错误按上下文合理纠正；关键原话可附葡语/英语原文。',
    bg ? `【会议背景】\n${bg}` : '',
  ].filter(Boolean).join('\n\n');
  try {
    await ensureKit('chat');
    const md = await kit.chat('chat', {
      via: via('chat'),
      messages: [{ role: 'system', content: sys }, { role: 'user', content: `日期：${new Date().toLocaleString('zh-CN')}\n说话人：${speakers.join('、') || '未区分'}\n\n转写：\n${transcript}` }],
      temperature: 0.3,
      timeout: 180000, idleTimeout: 180000, // 长会议的纪要要写一会儿；一次性返回，中间可能很久没有新内容
    });
    fs.mkdirSync(logDir(), { recursive: true });
    const file = path.join(logDir(), `会议纪要_${stamp()}.md`);
    fs.writeFileSync(file, md);
    return { file, md };
  } catch (err) {
    return { error: err.message, status: kitStatus(err) };
  }
});

// 手动拖动（顶栏空白处要同时支持“单击收起”和“按住拖动”，所以不用系统拖动区）
let dragOrigin = null;
ipcMain.on('win:dragStart', () => { if (win) dragOrigin = win.getBounds(); });
ipcMain.on('win:dragMove', (_e, dx, dy) => {
  if (win && dragOrigin) win.setBounds({ ...dragOrigin, x: Math.round(dragOrigin.x + dx), y: Math.round(dragOrigin.y + dy) });
});
ipcMain.on('win:dragEnd', () => {
  dragOrigin = null;
  if (win && !collapsedFrom) { config.bounds = win.getBounds(); saveConfig(); }
});
// 收起成一条细栏：只改窗口高度，收音和翻译照常进行
let collapsedFrom = null;
const BAR_H = 76;
ipcMain.on('win:collapse', (_e, on) => {
  if (!win) return;
  const b = win.getBounds();
  if (on && !collapsedFrom) {
    collapsedFrom = { width: b.width, height: b.height };
    win.setMinimumSize(300, BAR_H);
    win.setMaximumSize(16000, BAR_H);
    win.setBounds({ ...b, width: Math.min(760,b.width), height: BAR_H });
  } else if (!on && collapsedFrom) {
    win.setMaximumSize(16000, 16000);
    const area = require('electron').screen.getDisplayMatching(b).workArea;
    const width = Math.min(collapsedFrom.width, area.width), height = Math.min(collapsedFrom.height, area.height);
    win.setBounds({x: Math.max(area.x, Math.min(b.x,area.x+area.width-width)), y: Math.max(area.y, Math.min(b.y,area.y+area.height-height)), width, height});
    collapsedFrom = null;
    win.setMinimumSize(420, 240);
  }
});
ipcMain.handle('logs:recent', () => recentLogs());
ipcMain.on('open:file', (_e, p) => { if (p && path.resolve(p).startsWith(logDir() + path.sep)) shell.openPath(p); });
// 记录保存位置：可在设置里改，空 = 文稿/Olá 翻译记录
ipcMain.handle('logs:dir', () => ({ dir: logDir(), custom: !!config.logDir }));
ipcMain.handle('logs:pickDir', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择记录保存的文件夹',
    defaultPath: logDir(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return { canceled: true };
  const dir = r.filePaths[0];
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch { return { error: '这个文件夹不能写入' }; }
  config.logDir = dir;
  saveConfig();
  logFile = null; // 下一句话写进新文件夹的新文件
  return { dir: logDir(), custom: true };
});
ipcMain.handle('logs:resetDir', () => {
  config.logDir = '';
  saveConfig();
  logFile = null;
  return { dir: logDir(), custom: false };
});
ipcMain.on('open:logs', () => { fs.mkdirSync(logDir(), { recursive: true }); shell.openPath(logDir()); });
// ---------------- 我的词库（lib/vocab.js） ----------------
ipcMain.handle('vocab:stats', () => vocab.stats());
ipcMain.handle('vocab:sogou', () => { const r = vocab.importSogouLocal(); return { ...r, stats: vocab.stats() }; });
ipcMain.handle('vocab:import', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: '选择词库文件（搜狗备份 .bin、细胞词库 .scel、文本 .txt，可多选）',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '词库', extensions: ['bin', 'scel', 'txt'] }, { name: '所有文件', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  try { return { ...vocab.importFiles(r.filePaths), stats: vocab.stats() }; } catch (err) { return { error: err.message }; }
});
ipcMain.handle('vocab:clear', () => { vocab.clear(); return vocab.stats(); });
ipcMain.handle('vocab:enable', (_e, on) => { vocab.setEnabled(on); return vocab.stats(); });
ipcMain.on('open:privacy', () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'));

// ---------------- 实时转写（经 CreaDuck 中转站，Soniox 模型），每个音源一条连接 ----------------
// 统一发给界面的事件：stt:update { ch, finals:[{text,speaker,lang}], interim:{text,speaker,lang}, endpoint }
const conns = {};          // ch -> { ws, wanted, timer, reconnect }
let sttWanted = false;

function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }

async function startStt({ channels }) {
  if (!kit.isConnected) {
    send('stt:status', { state: 'error', msg: '请先在设置里登录 CreaDuck' });
    return false;
  }
  await ensureKit('sttRealtime');
  sttWanted = true;
  channels.forEach((ch) => connect(ch));
  return true;
}

function connect(ch) {
  const c = (conns[ch] ||= {});
  clearTimeout(c.reconnect);
  send('stt:status', { state: 'connecting' });
  connectRelay(ch, c);
}

function onClose(ch, c, ws) {
  if (kit && kit.isConnected) kit.refreshAccount().catch(() => {});   // 实时识别按秒扣积分，连接关掉后刷新一次
  if (c.ws !== ws) return; // 换语言时主动替换掉的旧连接，不重连
  c.ws = null;
  if (sttWanted) {
    send('stt:status', { state: 'reconnecting' });
    c.reconnect = setTimeout(() => connect(ch), 1000);
  } else {
    send('stt:status', { state: 'idle' });
  }
}

// 每个音源要识别的语言：给说话人指定过语言的，用这些人语言的并集；否则用设置里的识别语言
let meetingLangs = {};     // 本场会议里给说话人指定的语言：{ 音源: ['pt', …] }，不存盘
ipcMain.on('stt:langs', (_e, m) => { meetingLangs = m && typeof m === 'object' ? m : {}; });
function langsFor(ch) {
  const fromSpeakers = meetingLangs[ch];
  const base = Array.isArray(config.sttLangs) && config.sttLangs.length ? config.sttLangs : ['pt', 'zh', 'en'];
  return Array.isArray(fromSpeakers) && fromSpeakers.length ? fromSpeakers : base;
}

function endStream(ws) { try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'end' })); } catch { /* ignore */ } }

// 语言设置变了：不停收音，换一条新连接，旧连接收尾后关闭
function restartStt() {
  if (!sttWanted) return;
  for (const [ch, c] of Object.entries(conns)) {
    const old = c.ws;
    if (!old) continue;
    connect(Number(ch));
    endStream(old);
    setTimeout(() => { try { old.close(); } catch { /* ignore */ } }, 3000);
  }
}
ipcMain.on('stt:restart', () => restartStt());

const termsList = () => (config.keyterms || '').split(/[,，\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 100);
const sttTerms = () => vocab.sttTerms(termsList());

// 连接地址：所有识别参数都放在查询参数里（中转站协议）
function relayURL(ch) {
  const sel = via('sttRealtime');
  const rt = kit.realtime({ via: sel, language: langsFor(ch).join(',') });
  if (!vendorOk(stepVendors('sttRealtime'), { id: rt.model })) throw new Error('中转站暂时没有 Soniox 语音识别模型，请稍后再试');   // 不悄悄换成更贵的
  const u = new URL(rt.url);
  const terms = sttTerms().slice(0, 200).map((t) => t.replace(/,/g, ' '));
  if (terms.length) u.searchParams.set('terms', terms.join(','));
  if (config.sttStrict !== false) u.searchParams.set('language_strict', 'true');
  // 太短会在说话换气时就断句、硬补句号（「第二。天客户。」），所以至少等 1.5 秒；界面那边再按句子攒
  u.searchParams.set('max_endpoint_delay_ms', String(Math.max(1500, Math.min(3000, Number(config.endpointingMs) || 1500))));
  // 会议背景帮助识别专有名词；地址总长要控制在 8KB 以内，中文编码后很长，放不下就截短
  let bg = (config.meetingContext || '').trim().slice(0, 8000);
  while (bg) {
    u.searchParams.set('context', bg);
    if (u.toString().length < 7600) break;
    bg = bg.slice(0, Math.floor(bg.length * 0.8));
  }
  if (!bg) u.searchParams.delete('context');
  // 地址还是太长（关键词特别多）就减少关键词
  while (u.toString().length >= 7600 && u.searchParams.get('terms')) {
    const t = u.searchParams.get('terms').split(',');
    t.length = Math.floor(t.length * 0.8);
    if (t.length) u.searchParams.set('terms', t.join(',')); else u.searchParams.delete('terms');
  }
  return { url: u.toString(), headers: rt.headers };
}

function connectRelay(ch, c) {
  let rt;
  try { rt = relayURL(ch); } catch (err) {
    send('stt:status', { state: 'error', msg: err.message }); sttWanted = false; return;
  }
  const ws = new WebSocket(rt.url, { headers: rt.headers });
  c.ws = ws;
  ws.on('open', () => send('stt:status', { state: 'listening' }));
  // 事件顺序：final（定稿，追加）→ endpoint（一句说完，断句）→ partial（未定稿全文，覆盖显示）
  ws.on('message', (data) => {
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    const sp = msg.speaker != null && msg.speaker !== '' ? String(msg.speaker) : null;
    const lang = msg.language || null;
    if (msg.type === 'final') {
      const text = msg.text || '';
      if (text) send('stt:update', { ch, finals: [{ text, speaker: sp, lang }], interim: { text: '' }, endpoint: false });
    } else if (msg.type === 'endpoint') {
      send('stt:update', { ch, finals: [], interim: { text: '' }, endpoint: true });
    } else if (msg.type === 'partial') {
      send('stt:update', { ch, finals: [], interim: { text: msg.text || '', speaker: sp, lang }, endpoint: false });
    } else if (msg.type === 'error') {
      const m = String(msg.message || '识别出错');
      send('stt:status', { state: 'error', msg: `识别：${m}` });
      if (/401|402|403|key|auth|balance|credit|积分|余额/i.test(m)) sttWanted = false;
    }
  });
  ws.on('unexpected-response', (_req, res) => {
    const code = res.statusCode;
    send('stt:status', { state: 'error', msg: code === 402 ? '识别：CreaDuck 积分不足 (402 balance)' : code === 401 || code === 403 ? `识别：CreaDuck 登录已失效 (${code} auth)` : `识别服务拒绝连接 (HTTP ${code})` });
    if ([400, 401, 402, 403, 404].includes(code)) sttWanted = false;
  });
  ws.on('error', (err) => send('stt:status', { state: 'error', msg: `识别连接错误：${err.message}` }));
  ws.on('close', () => onClose(ch, c, ws));
}

function stopStt() {
  sttWanted = false;
  for (const c of Object.values(conns)) {
    clearTimeout(c.reconnect);
    const ws = c.ws;
    if (ws && ws.readyState === 1) {
      endStream(ws);
      setTimeout(() => { try { ws.close(); } catch { /* ignore */ } }, 1500);
    }
  }
}

ipcMain.handle('stt:start', (_e, opts) => { kitReady(); return startStt(opts); });
ipcMain.on('stt:stop', () => stopStt());
ipcMain.on('stt:audio', (_e, { ch, pcm }) => {
  const c = conns[ch];
  if (c && c.ws && c.ws.readyState === 1) c.ws.send(Buffer.from(pcm));
});

// ---------------- 翻译（流式，走 CreaDuck 中转站） ----------------
const LANG_NAME = { pt: '葡萄牙语', zh: '简体中文', en: '英文' };
const TAG = { pt: 'PT', zh: 'ZH', en: 'EN' };

function buildMessages(text, src, targets, context) {
  const glossary = (config.glossary || '').trim();
  const bg = (config.meetingContext || '').trim();
  const sys = [
    '你是专业会议同声传译员。输入来自实时语音识别，可能有识别错误、缺标点、半句话，也可能葡萄牙语（巴西）、中文、英文混在一句里。',
    `把这句话翻译成：${targets.map((t) => LANG_NAME[t]).join('、')}。`,
    '要求：意译通顺、口语自然；保留人名、公司名、数字和金额；识别明显有误时结合会议背景和上下文合理纠正；不要解释，不要加多余内容。',
    `严格按以下格式输出，每种语言一行：\n${targets.map((t) => `${TAG[t]}: <${LANG_NAME[t]}译文>`).join('\n')}`,
    bg ? `【会议背景】（用于理解场景、人物和专业词汇）：\n${bg}` : '',
    glossary ? `【术语表】（葡语=中文=English，必须遵守）：\n${glossary}` : '',
    vocab.hint(text, src),
  ].filter(Boolean).join('\n\n');
  const ctx = (context || []).map((c) => `${c.speaker ? `[${c.speaker}] ` : ''}PT: ${c.pt}\nZH: ${c.zh}\nEN: ${c.en}`).join('\n\n');
  const user = (ctx ? `前文（仅供理解上下文，不要翻译）：\n${ctx}\n\n` : '') + `现在翻译这一句（原文主要是${LANG_NAME[src] || '葡萄牙语'}）：\n${text}`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}

function parseLines(s, targets) {
  const out = {};
  for (const t of targets) {
    const m = s.match(new RegExp(`(?:^|\\n)\\s*${TAG[t]}\\s*[:：]\\s*([^\\n]*)`));
    if (m) out[t] = m[1].trim();
  }
  return out;
}

// 一句最多等这么久。kit 的时限是「多久没有新内容」：中转站只发保活、不发译文时会一直等下去，所以这里再封顶
const TR_LIMIT_MS = 45000;
ipcMain.on('tr:translate', async (_e, { id, text, src, speaker, context, log }) => {
  const source = ['pt', 'zh', 'en'].includes(src) ? src : 'pt';
  const targets = ['pt', 'zh', 'en'].filter((l) => l !== source);
  const t0 = Date.now(), ctl = new AbortController();
  let limit;
  try {
    kitReady();
    let out = '';
    const late = new Promise((_r, no) => { limit = setTimeout(() => { no(new Error('翻译超时')); ctl.abort(); }, TR_LIMIT_MS); });
    const work = async () => { await ensureKit('translate'); if (ctl.signal.aborted) return; await kit.chat('translate', {
      via: via('translate'), signal: ctl.signal,
      messages: buildMessages(text, source, targets, context),
      temperature: 0.3,
      onDelta: (d) => { out += d; if (!ctl.signal.aborted) send('tr:partial', { id, tr: parseLines(out, targets) }); },
    }); };
    await Promise.race([work(), late]);
    const tr = parseLines(out, targets);
    if (!Object.values(tr).some(Boolean)) throw new Error('没有收到译文');   // 当作失败，界面给「重试翻译」，不写空记录
    send('tr:done', { id, tr, ms: Date.now() - t0 });
    if (log !== false) appendLog(text, source, tr, speaker);
  } catch (err) {
    send('tr:done', { id, tr: {}, error: true, status: kitStatus(err) });
  } finally { clearTimeout(limit); }
});
// 一行定稿后由界面发来写记录（同一个人的短句会先合并、整行重翻，定稿了才写，免得记录里重复）
ipcMain.on('log:row', (_e, r) => {
  if (!r || typeof r.text !== 'string') return;
  const src = ['pt', 'zh', 'en'].includes(r.src) ? r.src : 'pt';
  appendLog(r.text, src, r.tr && typeof r.tr === 'object' ? r.tr : {}, typeof r.speaker === 'string' ? r.speaker : '');
});
// ---------------- 会话记录 ----------------
function stamp() { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; }
function defaultLogDir() { return path.join(app.getPath('documents'), 'Olá 翻译记录'); }
function logDir() {
  const d = typeof config.logDir === 'string' ? config.logDir.trim() : '';
  return d && path.isAbsolute(d) ? d : defaultLogDir();
}
let logFile = null;
ipcMain.on('log:newMeeting', () => { logFile = null; });   // 「新会议」：下一句写进新的记录文件
function meetingTitle() {
  const t = String(config.meetingContext || '').trim().split(/[\n。.!?！？；;]/)[0].replace(/^(例[:：]|主题[:：])/, '').trim();
  return t.length > 24 ? t.slice(0, 24) + '…' : t;
}
// 最近的会议记录（待机页「上次会议」）
function recentLogs(limit = 5) {
  try {
    const dir = logDir();
    return fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}_\d{4}(-\d+)?\.md$/.test(f))
      .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, limit)
      .map(({ f, t }) => {
        const file = path.join(dir, f);
        const body = fs.readFileSync(file, 'utf8');
        const head = (body.split('\n')[0] || '').replace(/^#\s*/, '');
        const title = head.split(' · ')[0];
        const lines = (body.match(/^\*\*/gm) || []).length;
        const m = f.match(/^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})/);
        return { file, title: /翻译记录/.test(title) ? '' : title, start: new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]).getTime(), end: t, lines };
      });
  } catch { return []; }
}
function appendLog(text, src, tr, speaker) {
  if (!config.saveLog) return;
  try {
    if (!logFile) {
      fs.mkdirSync(logDir(), { recursive: true });
      const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
      const base = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
      logFile = path.join(logDir(), `${base}.md`);
      for (let i = 2; fs.existsSync(logFile); i++) logFile = path.join(logDir(), `${base}-${i}.md`);   // 同一分钟内又开一份：不能盖掉前一份
      fs.writeFileSync(logFile, `# ${meetingTitle() || 'Olá 翻译记录'} · ${d.toLocaleString('zh-CN')}\n\n`);
    }
    const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    const all = { ...tr, [src]: text };
    fs.appendFileSync(logFile, `**${time}**${speaker ? ` ${speaker}` : ''} (${src})\n- PT: ${all.pt || ''}\n- 中: ${all.zh || ''}\n- EN: ${all.en || ''}\n\n`);
  } catch { /* ignore */ }
}
