// 旧配置（基础版 / Deepgram）启动后自动并到唯一的 Soniox 版。用法：node tests/migrate-test.js
const Module = require('module'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
if (process.argv[2]) {
  const user = process.argv[2], h = {};
  const enc = { isEncryptionAvailable: () => false };
  const e = { app: { whenReady: () => Promise.resolve(), on() {}, quit() {}, requestSingleInstanceLock: () => true, setAsDefaultProtocolClient() {}, getPath: () => user, getLocale: () => 'zh-CN' },
    BrowserWindow: class { constructor() { this.ev = {}; this.webContents = { send() {}, setWindowOpenHandler() {}, once() {}, on: (n, f) => (this.ev[n] = f), isDestroyed: () => false, executeJavaScript: async () => {} }; } loadURL() { setTimeout(() => this.ev['will-navigate']({ preventDefault() {} }, 'charter://agree'), 0); } once() {} hide() {} destroy() {} setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setOpacity() {} loadFile() {} on() {} isDestroyed() { return false; } },
    ipcMain: { handle: (c, f) => (h[c] = f), on() {} }, session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {} } }, desktopCapturer: {}, systemPreferences: {}, dialog: { showMessageBox: async () => ({ response: 0 }), showMessageBoxSync: () => 0 }, shell: {}, safeStorage: enc };
  const o = Module._load; Module._load = function (r, ...a) { if (String(r).endsWith('creaduck-hub')) return { ...o.call(this, r, ...a), hubInstalled: () => false, followAccount: async () => {} }; return r === 'electron' ? e : o.call(this, r, ...a); };
  process.env.HOME = user; globalThis.fetch = async () => { throw new Error('测试不联网'); };
  require(path.join(root, 'main.js'));
  setTimeout(async () => { const s = await h['cdk:snapshot']({}, {}); process.stdout.write('@@' + JSON.stringify({ cfg: JSON.parse(fs.readFileSync(path.join(user, 'config.json'))), customs: s.customs, plan: s.snap.plan, plans: s.snap.plans.length, rates: await h['cost:rates']() })); process.exit(0); }, 200);
} else {
  let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
  const run = (cfg, keys) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ola-mig-')); fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify(cfg)); if (keys) fs.writeFileSync(path.join(d, 'endpoint-keys.bin'), JSON.stringify(keys));
    const r = spawnSync(process.execPath, [__filename, d], { encoding: 'utf8', timeout: 20000 }); const t = r.stdout.split('@@')[1]; if (!t) { console.log(r.stdout, r.stderr); process.exit(1); } return JSON.parse(t); };
  const cd = (model) => ({ source: 'creaduck', model });
  let r = run({ plan: 'basic', sttLanguage: 'pt-BR', speakerProfiles: { '1:1': { name: 'Ana' } }, selections: { 'pro.sttRealtime': cd('deepgram-nova-3-multi-rt'), 'basic.sttRealtime': cd('deepgram-nova-3-multi-rt'), 'pro.translate': cd('qwen3.8-flash'), 'basic.translate': cd('other-flash'), 'basic.chat': cd('chat-x') } });
  ok(r.cfg.plan === 'pro' && r.plan === 'pro' && r.plans === 1 && !r.cfg.selections['pro.sttRealtime'], '基础版 → 唯一版本，不再选 Deepgram');
  ok(r.cfg.selections['pro.translate'].model === 'qwen3.8-flash' && r.cfg.selections['pro.chat'].model === 'chat-x', 'Pro 原有选择保留，没设过的沿用基础版');
  ok(r.cfg.speakerProfiles['1:1'].name === 'Ana' && !('sttLanguage' in r.cfg), '旧版存的说话人名字留在设置文件里不删，Deepgram 专用设置清掉');
  ok(r.rates.perCall === 0.027 && r.rates.sttPerMin === 0.21, '实测过的模型给出单价');
  r = run({ plan: 'basic', selections: { 'basic.translate': { source: 'custom', endpoint: 'basic.translate' } }, customs: { 'basic.translate': { presetId: 'custom', base: 'http://127.0.0.1:1/v1', proto: 'openai', model: 'm' } } }, { 'basic.translate': 'test-key' });
  ok(r.cfg.selections['pro.translate'].endpoint === 'pro.translate' && r.customs['pro.translate'].hasKey && r.rates.trNote === 'custom', '基础版里自填的服务商和 Key 能继续用');
  r = run({ engine: 'deepgram' }); ok(r.cfg.plan === 'pro' && !('engine' in r.cfg), '很早的 engine=deepgram 配置也能转');
  r = run({ plan: 'pro', selections: { 'pro.sttRealtime': cd('soniox-stt-rt-v6') } }); ok(r.cfg.selections['pro.sttRealtime'].model === 'soniox-stt-rt-v6', '本来就是 Soniox 的不动');
  console.log(fails ? fails + ' 项失败' : '全部通过'); process.exit(fails ? 1 : 0);
}
