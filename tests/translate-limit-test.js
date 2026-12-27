// 一句译文最多等 45 秒：中转站一直发保活、完全不回、只回一半、回空的，都要有结果，不能停在「翻译中…」。不联网
// 用法：node tests/translate-limit-test.js
const Module = require('module'), fs = require('fs'), os = require('os'), path = require('path');
const user = fs.mkdtempSync(path.join(os.tmpdir(), 'ola-tr-')), sent = [], on = {}, h = {};
fs.writeFileSync(path.join(user, 'config.json'), JSON.stringify({ plan: 'pro', saveLog: true, logDir: path.join(user, 'logs'), selections: { 'pro.translate': { source: 'custom', endpoint: 'pro.translate' } }, customs: { 'pro.translate': { presetId: 'custom', base: 'http://127.0.0.1:1/v1', proto: 'openai', model: 'm' } } }));
fs.writeFileSync(path.join(user, 'endpoint-keys.bin'), JSON.stringify({ 'pro.translate': 'test-key' }));
const e = { app: { whenReady: () => Promise.resolve(), on() {}, quit() {}, requestSingleInstanceLock: () => true, setAsDefaultProtocolClient() {}, getPath: () => user, getLocale: () => 'zh-CN' },
  BrowserWindow: class { constructor() { this.ev = {}; this.webContents = { send: (c, p) => sent.push([c, p]), setWindowOpenHandler() {}, once() {}, on: (n, f) => (this.ev[n] = f), isDestroyed: () => false, executeJavaScript: async () => {} }; } loadURL() { setTimeout(() => this.ev['will-navigate']({ preventDefault() {} }, 'charter://agree'), 0); } once() {} hide() {} destroy() {} setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setOpacity() {} loadFile() {} on() {} isDestroyed() { return false; } },
  ipcMain: { handle: (c, f) => (h[c] = f), on: (c, f) => (on[c] = f) }, session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {} } }, desktopCapturer: {}, systemPreferences: {}, dialog: { showMessageBox: async () => ({ response: 0 }), showMessageBoxSync: () => 0 }, shell: {}, safeStorage: { isEncryptionAvailable: () => false } };
const o = Module._load; Module._load = function (r, ...a) { if (String(r).endsWith('creaduck-hub')) return { ...o.call(this, r, ...a), hubInstalled: () => false, followAccount: async () => {} }; return r === 'electron' ? e : o.call(this, r, ...a); };
process.env.HOME = user;
const real = setTimeout; globalThis.setTimeout = (f, ms, ...a) => real(f, ms >= 40000 && ms <= 45000 ? ms / 100 : ms, ...a);   // 45 秒缩成 0.45 秒
let mode = ''; const line = (t) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`, enc = new TextEncoder();
globalThis.fetch = async (_u, { signal } = {}) => {
  if (!mode) throw new Error('测试不联网');
  if (mode === '不回') return new Promise((_r, no) => signal.addEventListener('abort', () => no(new Error('abort'))));
  let iv; return new Response(new ReadableStream({ start(c) {
    if (mode === '正常') { c.enqueue(enc.encode(line('ZH: 你好\nEN: Hello') + 'data: [DONE]\n\n')); return c.close(); }
    if (mode === '空的') { c.enqueue(enc.encode('data: [DONE]\n\n')); return c.close(); }
    if (mode === '半句') c.enqueue(enc.encode(line('ZH: 你')));
    iv = setInterval(() => { try { c.enqueue(enc.encode(': keep-alive\n\n')); } catch { clearInterval(iv); } }, 50);   // 只有保活，没有译文
  }, cancel() { clearInterval(iv); } }), { status: 200 });
};
require(path.join(__dirname, '../main.js'));
let fails = 0, id = 0; const ok = (c, m, got) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : '  实际：' + JSON.stringify(got))); if (!c) fails++; };
const run = async (m) => { mode = m; const i = ++id, t = Date.now(); on['tr:translate']({}, { id: i, text: 'Olá', src: 'pt', context: [], log: false }); let d;
  while (!d && Date.now() - t < 2500) { await new Promise((r) => real(r, 20)); d = sent.find(([c, p]) => c === 'tr:done' && p.id === i); } const ms = Date.now() - t; await new Promise((r) => real(r, 200));
  return { d: d && d[1], ms, n: sent.filter(([c, p]) => c === 'tr:done' && p.id === i).length }; };
real(async () => {
  for (const m of ['保活', '不回', '半句']) { const r = await run(m); ok(r.d && r.d.error && r.ms < 900 && r.n === 1, `中转站${m === '保活' ? '一直只发保活' : m === '不回' ? '完全不回' : '只回半句就没了'}：到时限就报失败，只报一次`, r); }
  let r = await run('空的'); ok(r.d && r.d.error, '回了空的：算失败，可以重试', r);
  r = await run('正常'); ok(r.d && !r.d.error && r.d.tr.zh === '你好' && r.d.tr.en === 'Hello', '之后照常翻译（重试能出来）', r);
  fs.rmSync(user, { recursive: true, force: true }); console.log(fails ? fails + ' 项没通过' : '全部通过'); process.exit(fails ? 1 : 0);
}, 300);
