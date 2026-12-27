// 用假 electron 跑 Ola 的 main.js，对着 CreaDuckKit 的假中转站测登录、翻译、纪要、断开
const Module = require('module'); const path = require('path'); const fs = require('fs'); const os = require('os');
const OLA = process.argv[2];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ola-'));
// 预置一份旧配置，含 deepseekKey，检查会被删掉
fs.mkdirSync(path.join(tmp, 'user'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'user', 'config.json'), JSON.stringify({ deepseekKey: 'sk-old', deepseekModel: 'x', sonioxKey: 's', engine: 'soniox' }));
const wins = [], consents = [], boxes = []; let answer = 0;   // boxes：异步弹窗和它挂在哪个窗口；answer：下一次点第几个按钮
const adsJs = [];   // adslot-main 转给页面的广告总开关
const dialogs = [], handles = {}, ons = {}, sent = [], opened = []; const appEv = {};
let readyRes; const ready = new Promise((r) => (readyRes = r));
const electron = {
  app: { whenReady: () => ready, on: (e, f) => (appEv[e] = f), once: (e, f) => (appEv['once:' + e] = f), quit() { appEv.quits = (appEv.quits || 0) + 1; }, requestSingleInstanceLock: () => true, setAsDefaultProtocolClient: (s) => { electron._proto = s; return true; },
    getVersion: () => require(path.join(OLA, 'package.json')).version, getPath: (n) => path.join(tmp, n === 'userData' ? 'user' : n),
    getName: () => 'Olá 翻译', getAppPath: () => OLA, getLocale: () => 'zh-CN', isPackaged: false, dock: { show() {}, hide() {}, setMenu() {}, isVisible: () => true } },
  Menu: { buildFromTemplate: (t) => t },
  BrowserWindow: class { static getFocusedWindow() { return null; } static getAllWindows() { return wins; }
    constructor(o = {}) {
      // Charter 的同意窗口：测试替用户点「同意并开始」
      this.consent = /前请确认$/.test(o.title || ''); this.ev = {}; (this.consent ? consents : wins).push(this);
      this.webContents = { send: (c, p) => sent.push([c, p]), setWindowOpenHandler() {}, once() {}, on: (e, f) => (this.ev[e] = f), reload() {}, isDestroyed: () => false, executeJavaScript: async (s) => { adsJs.push(s); } };
      if (!this.consent && appEv['once:browser-window-created']) appEv['once:browser-window-created']();
    }
    loadURL(u) { this.url = decodeURIComponent(u); this.mainFirst = wins.length > 0; setTimeout(() => this.ev['will-navigate']({ preventDefault() {} }, 'charter://agree'), 5); }
    once() {} hide() { this.hidden = true; } destroy() { this.gone = true; } setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setOpacity() {} loadFile() {} on() {} isDestroyed() { return !!this.gone; } isVisible() { return true; } isMinimized() { return false; } show() {} focus() {} },
  ipcMain: { handle: (c, f) => (handles[c] = f), on: (c, f) => (ons[c] = f) },
  session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDisplayMediaRequestHandler() {} } },
  desktopCapturer: {}, systemPreferences: {}, dialog: { showMessageBox: async (...a) => { dialogs.push(a.at(-1)); boxes.push({ win: a.length > 1 ? a[0] : null, opts: a.at(-1) }); return { response: answer }; }, showMessageBoxSync: (o) => { dialogs.push(o); dialogs.sync = (dialogs.sync || 0) + 1; return 0; } },
  shell: { openExternal: (u) => opened.push(u), openPath() {}, showItemInFolder() {} },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('ENC:' + s), decryptString: (b) => b.toString().slice(4) },
};
let hubOn = false, hubLib, kitRef;   // 测登录跟随时才当作装了 CREADUCK-API（目录在临时 HOME 里）
const RealWS = require(path.join(OLA, 'node_modules/ws'));
const wsUrls = [];
class FakeWS extends RealWS { constructor(u, o) { wsUrls.push(u); super(String(u).replace('wss://api.creaduck.com/v1/realtime/transcribe', 'ws://127.0.0.1:8791/rt'), o); } }
const orig = Module._load; Module._load = function (r, ...a) {
  // 和本机装的 CREADUCK-API 隔离：当作没装，测试只走 Ola 自己的登录
  if (String(r).endsWith('creaduck-hub')) {
    const real = orig.call(this, r, ...a);
    hubLib = real;
    return { ...real, hubInstalled: () => hubOn, followAccount: (k, o = {}) => { kitRef = k; return real.followAccount(k, { ...o, installed: () => hubOn }); }, adoptHub: (o) => real.adoptHub({ ...o, installed: () => false }) };
  }
  return r === 'electron' ? electron : r === 'ws' ? FakeWS : orig.call(this, r, ...a); };
// 假实时识别：收到第一帧音频后发 final → final → endpoint → partial；收到 end 发 done
const rtGot = { auth: null, frames: 0, end: false };
const rtServer = new RealWS.Server({ port: 8791 });
rtServer.on('connection', (sock, req) => {
  rtGot.auth = req.headers.authorization;
  sock.on('message', (m, isBin) => {
    if (isBin) { if (++rtGot.frames === 1) { for (const e of [{ type: 'final', text: 'Bom', speaker: 1, language: 'pt' }, { type: 'final', text: ' dia.', speaker: 1, language: 'pt' }, { type: 'endpoint' }, { type: 'partial', text: 'Tudo', speaker: 2, language: 'pt' }]) sock.send(JSON.stringify(e)); } return; }
    if (JSON.parse(m.toString()).type === 'end') { rtGot.end = true; sock.send(JSON.stringify({ type: 'done', seconds: 1 })); }
  });
});
const realFetch = globalThis.fetch; const urls = [];
globalThis.fetch = (u, o) => { u = String(u).replace('https://api.creaduck.com', 'http://127.0.0.1:8790'); urls.push(u);
  if (net !== 'ok' && u.endsWith('/chat/completions')) return badNet(u, o);
  return realFetch(u, o); };
// 坏网络：offline 断网；hang 一直不回应；stall 回了半句就没下文（连接不断）
let net = 'ok';
function badNet(_u, o) {
  if (net === 'offline') return Promise.reject(new TypeError('fetch failed'));
  const aborted = () => new DOMException('This operation was aborted', 'AbortError');
  if (net === 'hang') return new Promise((_r, rej) => o.signal.addEventListener('abort', () => rej(aborted())));
  const enc = (x) => new TextEncoder().encode(x);
  if (net === 'slow') {   // 每 200 毫秒来一点，总共 1.6 秒，超过空闲时限但一直有内容
    const stream = JSON.parse(o.body).stream, line = 'ZH: 早上好啊朋友', whole = JSON.stringify({ choices: [{ message: { content: line } }] });
    const n = Math.ceil(whole.length / 8), parts = Array.from({ length: 8 }, (_, i) => stream ? 'data: ' + JSON.stringify({ choices: [{ delta: { content: i ? line[i + 3] || '' : 'ZH: 早' } }] }) + '\n\n' : whole.slice(i * n, (i + 1) * n));
    return Promise.resolve(new Response(new ReadableStream({ async start(c) { for (const x of parts) { await wait(200); c.enqueue(enc(x)); } c.close(); } }), { status: 200 }));
  }
  return Promise.resolve(new Response(new ReadableStream({ start(c) {
    c.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta: { content: 'ZH: 早' } }] }) + '\n\n'));
    o.signal.addEventListener('abort', () => { try { c.error(aborted()); } catch {} });
  } }), { status: 200 }));
}
// CDK 等回应开头的 40 秒缩短到 0.4 秒，测超时不用真等
const realTimeout = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms === 40000 ? 400 : ms, ...a);
const realExists = fs.existsSync; fs.existsSync = (p) => p === '/Applications/CREADUCK-API.app' || realExists(p);   // 更新提示按装了 CREADUCK-API 测，结果不随电脑变
process.env.HOME = tmp;
require(path.join(OLA, 'main.js'));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  readyRes(); await wait(120);
  const cfg = JSON.parse(fs.readFileSync(path.join(tmp, 'user', 'config.json')));
  ok(!('deepseekKey' in cfg) && !('sonioxKey' in cfg), '旧的 DeepSeek / Soniox 密钥已从配置删除');
  ok(electron._proto === 'ola' && appEv['open-url'], '注册了 ola:// 协议和 open-url');
  ok((await handles['cd:state']()).connected === false, '初始未登录');
  // Charter 和广告模块
  const consent = path.join(tmp, 'user', 'charter-consent.json');
  ok(dialogs.length === 0 && consents.length === 1 && consents[0].url.includes('同意并开始') && consents[0].url.includes('录音') && fs.existsSync(consent), '第一次打开用 Charter 自己的窗口请用户同意，并提醒录音，不用系统弹窗');
  ok(!consents[0].mainFirst && wins.length === 1 && consents[0].hidden && consents[0].gone && !appEv.quits, '点了同意才建主窗口；主窗口建好后同意窗口收掉，软件不退出');
  const reg = JSON.parse(fs.readFileSync(path.join(tmp, 'Library/Application Support/CreaDuck/apps/com.creaduck.ola.charter.json')));
  ok(reg.valid === true && reg.sha256 === require(path.join(OLA, 'package.json')).charterSha256, '章程合规，指纹和打包时一致');
  ons['app:about'](); await wait(10); ok(dialogs.at(-1).detail.includes('Original work by gitmefive'), '「关于」里有署名');
  const ad = await handles['ads:info'](); ok(ad.app === 'com.creaduck.ola' && ad.subscribed === false && ad.headers['X-Charter-SHA256'] === reg.sha256, '广告模块拿到软件编号和章程指纹');
  // 广告总开关：只看本机 ads.json，运行中变了几秒内转给页面
  const adsFile = path.join(tmp, 'Library/Application Support/CreaDuck/ads.json'), sw = () => JSON.parse((adsJs.at(-1) || '=0;if').match(/=(.*?);if/)[1]);
  const adsTo = async (f) => { for (let i = 0; i < 80; i++) { if (f(sw())) return true; await wait(50); } return false; };
  ok(adsJs.length === 1 && sw() === null && !urls.some((x) => x.includes('ads.gitmefive.com')), '没有 ads.json：转给页面的是关，不联网');
  fs.writeFileSync(adsFile, JSON.stringify({ schema: 1, enabled: true })); ok(await adsTo((v) => v && v.enabled === true), '写入 ads.json 后几秒内转给页面');
  fs.writeFileSync(adsFile, JSON.stringify({ schema: 1, enabled: false })); ok(await adsTo((v) => v && v.enabled === false), '改成关也转给页面');
  fs.unlinkSync(adsFile); ok(await adsTo((v) => v === null), '删掉 ads.json 等于关');
  // 未登录时翻译
  ons['tr:translate']({}, { id: 1, text: 'Bom dia', src: 'pt', context: [] }); await wait(50);
  let d = sent.find(([c, p]) => c === 'tr:done' && p.id === 1);
  ok(d && d[1].error && d[1].status === 'login', '未登录翻译返回 status=login');
  ok((await handles['minutes:make']({}, { lines: [], speakers: [] })).status === 'login', '未登录纪要返回 status=login');
  // 登录：用 ola://connected 回跳唤醒
  const p = handles['cd:connect']();
  await wait(150); appEv['open-url']({ preventDefault() {} }, 'ola://connected');
  const st = await p;
  ok(st.connected && st.email === 'tester@example.com' && !st.error, '登录成功：' + JSON.stringify(st));
  ok(opened[0] && opened[0].includes('verify'), '打开了授权页');
  ok(sent.some(([c, p]) => c === 'cd:pending' && p.userCode === 'ABCD-1234'), '把验证码发给界面');
  const keyFile = fs.readFileSync(path.join(tmp, 'user', 'creaduck.key'), 'utf8');
  ok(keyFile.startsWith('ENC:'), '密钥用 safeStorage 加密存放');
  let snapR = await handles['cdk:snapshot']({}, { fresh: true });
  const c1 = JSON.parse(fs.readFileSync(path.join(tmp, 'user', 'config.json')));
  ok(c1.selections['pro.chat'] && c1.selections['pro.chat'].model === 'demo-chat-pro' && c1.plan === 'pro' && !('engine' in c1), '授权页选的模型写进每一步：' + JSON.stringify(c1.selections));
  ok(snapR.snap.steps.map((x) => x.title).join() === '语音识别,翻译,会议纪要' && snapR.snap.plans.map((p) => p.id).join() === 'pro' && snapR.snap.plan === 'pro', '只有一个版本');
  const rtS = snapR.snap.steps[0];
  ok(rtS.vendors.every((v) => v.vendor === 'soniox') && rtS.groups.every((g) => g.vendor === 'soniox') && rtS.current === 'soniox-stt-rt-v6', 'Pro 的语音识别只显示 Soniox');
  ok(snapR.snap.steps.every((x) => x.description), '每一步都有推荐理由：' + snapR.snap.steps.map((x) => x.description).join(' / '));
  ok((await handles['cdk:setPlan']({}, 'basic')).snap.plan === 'pro', '基础版已取消，切不过去');
  const cr0 = await handles['cost:rates'](); ok(cr0.sttPerMin === 0.21 && cr0.perCall === null && cr0.trNote === 'unknown', '没实测过的翻译模型不报翻译费用');
  const trS = snapR.snap.steps.find((x) => x.solution === 'translate');
  ok(trS.vendors.length >= 1 && trS.vendors.length <= 3 && trS.vendors.every((v) => v.cells.length === 3) && trS.groups.length > 0 && trS.current, '翻译：' + trS.current + ' ' + JSON.stringify(trS.vendors.map((v) => v.vendorName + ':' + v.cells.map((c) => c ? c.label + '=' + c.model.id : '-').join('/'))) + ' 推荐 ' + trS.recommended);
  ok(snapR.snap.steps[0].allowsCustom === false && trS.allowsCustom, '实时识别不能用其他服务商');
  ok(snapR.snap.presets.length >= 20, '内置服务商 ' + snapR.snap.presets.length);
  snapR = await handles['cdk:select']({}, { plan: 'pro', solution: 'translate', selection: { source: 'creaduck', model: 'demo-chat-flash' } });
  ok(snapR.snap.steps.find((x) => x.solution === 'translate').current === 'demo-chat-flash', '手选翻译模型');
  ok(st.available === 12.5, '积分 12.5');
  // 翻译（流式）
  ons['tr:translate']({}, { id: 2, text: 'Bom dia', src: 'pt', speaker: 'A', context: [] }); await wait(200);
  d = sent.find(([c, p]) => c === 'tr:done' && p.id === 2);
  ok(d && !d[1].error, '翻译完成没有报错');
  ok(sent.filter(([c, p]) => c === 'tr:partial' && p.id === 2).length >= 1, '收到流式中间结果');
  const body = urls.filter((u) => u.endsWith('/v1/chat/completions')).length;
  ok(body >= 1, '翻译请求打到中转站 /v1/chat/completions');
  // 纪要
  const m = await handles['minutes:make']({}, { lines: [{ time: '10:00', speaker: 'A', src: 'pt', text: 'Olá', zh: '你好' }], speakers: ['A'] });
  ok(m.md && m.md.startsWith('[demo-chat-pro'), '纪要生成并写文件：' + (m.md || m.error).slice(0, 40));
  ok(m.file && fs.existsSync(m.file), '纪要文件存在');
  // 实时识别
  await handles['config:set']({}, { keyterms: 'São Paulo, test-drive', meetingContext: '汽车经销商会议', sttLangs: ['pt', 'zh', 'en'] });
  ok(await handles['stt:start']({}, { channels: [0] }), '开始识别');
  await wait(150); ons['stt:audio']({}, { ch: 0, pcm: new Uint8Array(3200) }); await wait(200);
  const u = new URL(wsUrls[0]);
  ok(u.searchParams.get('model') === 'demo-rt-v1' || u.searchParams.get('model') === 'soniox-stt-rt-v6', '实时模型 ' + u.searchParams.get('model'));
  ok(u.searchParams.get('language') === 'pt,zh,en' && u.searchParams.get('language_strict') === 'true', '多语言和 strict 参数');
  ok(u.searchParams.get('terms').includes('São Paulo') && u.searchParams.get('context') === '汽车经销商会议', '关键词和会议背景参数');
  ok(rtGot.auth === 'Bearer sk-test-0000', '带 CreaDuck 密钥连接');
  const ups = sent.filter(([c]) => c === 'stt:update').map(([, p]) => p);
  ok(ups.length === 4 && ups[0].finals[0].text === 'Bom' && ups[1].finals[0].text === ' dia.' && ups[2].endpoint && ups[3].interim.text === 'Tudo' && ups[3].interim.speaker === '2', '事件转换：' + JSON.stringify(ups));
  ons['stt:stop'](); await wait(150); ok(rtGot.end, '停止时发 {type:end}');
  // 很长的背景会被截短，地址不超过 8KB
  wsUrls.length = 0; await handles['cdk:setPlan']({}, 'pro'); await handles['config:set']({}, { meetingContext: '很长的背景'.repeat(2000) });
  await handles['stt:start']({}, { channels: [0] }); await wait(150); ons['stt:stop']();
  ok(wsUrls[0].length < 7600 && new URL(wsUrls[0]).searchParams.get('context').length > 100, '长背景截短，地址长度 ' + wsUrls[0].length);
  // 其他服务商：纪要改用自定义接口
  const r = await handles['cdk:fetchModels']({}, { base: 'http://127.0.0.1:8790/custom/v1', proto: 'openai', key: 'custom-key' });
  ok(r.models && r.models.join() === 'c-1,c-2', '拉取其他服务商模型');
  snapR = await handles['cdk:customSave']({}, { plan: 'pro', solution: 'chat', data: { presetId: 'custom', base: 'http://127.0.0.1:8790/custom/v1/', proto: 'openai', model: 'c-2', key: 'custom-key' } });
  ok(!fs.readFileSync(path.join(tmp, 'user', 'config.json'), 'utf8').includes('custom-key') && fs.readFileSync(path.join(tmp, 'user', 'endpoint-keys.bin'), 'utf8').startsWith('ENC:'), '服务商 Key 加密存放，不进 config.json');
  ok(snapR.customs['pro.chat'].hasKey && snapR.snap.steps.find((x) => x.solution === 'chat').selection.source === 'custom', '纪要这一步改为其他服务商');
  const r2 = await handles['cdk:fetchModels']({}, { id: 'pro.chat', base: 'http://127.0.0.1:8790/custom/v1', proto: 'openai', key: '' });
  ok(r2.models && r2.models.length === 2, '没填新 Key 时用已保存的');
  const m2 = await handles['minutes:make']({}, { lines: [{ time: '10:00', speaker: 'A', src: 'pt', text: 'Olá', zh: '你好' }], speakers: ['A'] });
  ok(m2.md && m2.md.startsWith('custom:c-2:'), '纪要走其他服务商：' + (m2.md || m2.error).slice(0, 30));
  const n0 = urls.length;
  ons['tr:translate']({}, { id: 9, text: 'Olá', src: 'pt', context: [] }); await wait(150);
  ok(!urls.slice(n0).some((u) => u.includes('/custom/')), '翻译仍走 CreaDuck（只改了纪要）');
  snapR = await handles['cdk:select']({}, { plan: 'pro', solution: 'chat', selection: { source: 'creaduck' } });
  ok(snapR.snap.steps.find((x) => x.solution === 'chat').selection.source === 'creaduck' && snapR.customs['pro.chat'], '切回 CreaDuck，其他服务商设置保留');
  // 刷新与充值
  const av = (await handles['cd:refresh']()).available; ok(av < 12.5, '刷新积分（用过后扣了）' + av);
  ok(sent.some(([c, p]) => c === 'cd:state' && p.available !== null && p.available < 12.5), '调用后自动刷新积分并通知界面');
  ons['cd:topup'](); ok(opened.at(-1) === 'http://127.0.0.1/topup', '充值打开 topup_url');
  // 新会议：换一份记录文件，同一分钟内也不能盖掉前一份
  ons['log:row']({}, { text: 'Primeira', src: 'pt', tr: { zh: '第一场' } }); ons['log:newMeeting']({}); ons['log:row']({}, { text: 'Segunda', src: 'pt', tr: { zh: '第二场' } });
  const logD = path.join(tmp, 'documents', 'Olá 翻译记录'); const mds = fs.readdirSync(logD).filter((f) => /^\d{4}-.*\.md$/.test(f)).map((f) => fs.readFileSync(path.join(logD, f), 'utf8'));
  ok(mds.some((x) => x.includes('第一场') && !x.includes('第二场')) && mds.some((x) => x.includes('第二场') && !x.includes('第一场')), '新会议写进新的记录文件，旧记录保留');
  // 断开
  const s2 = await handles['cd:disconnect']();
  ok(!s2.connected && !fs.existsSync(path.join(tmp, 'user', 'creaduck.key')), '断开后本地密钥删除');
  ok(urls.some((u) => u.endsWith('/v1/account/revoke')), '断开时作废服务器上的密钥');
  // 取消登录
  const p2 = handles['cd:connect'](); await wait(50); ons['cd:cancel']();
  const s3 = await p2; console.log(JSON.stringify(s3)); ok(!s3.connected && !s3.error && !s3.logging, '取消登录不报错');
  // ---- 更新提示：挂在窗口上；不点「去更新」就不打开 CREADUCK-API；同一版本只提示一次 ----
  const induction = require(path.join(OLA, 'lib/induction.js'));
  const shared = path.join(tmp, 'Library/Application Support/CreaDuck');
  const setUpdate = (v) => fs.writeFileSync(path.join(shared, 'updates.json'), JSON.stringify({ schema: 1, apps: { 'com.creaduck.ola': { version: v } } }));
  const ups2 = () => boxes.filter((b) => /有新版本/.test(b.opts.message)); const hubOpens = () => opened.filter((x) => x.startsWith('creaduckapi://'));
  answer = 0; setUpdate('99.0.0'); induction.checkForUpdate(); await wait(50);
  ok(ups2().length === 1 && ups2()[0].win === wins[0] && ups2()[0].opts.message.includes('99.0.0'), '有新版本：提示挂在主窗口上');
  ok(ups2()[0].opts.cancelId === 0 && ups2()[0].opts.buttons[0] === '以后再说' && hubOpens().length === 0, '点「以后再说」不会打开 CREADUCK-API');
  induction.checkForUpdate(); induction.checkForUpdate(); await wait(300);
  ok(ups2().length === 1 && hubOpens().length === 0, '同一个版本只提示一次');
  answer = -1; setUpdate('99.0.1'); induction.checkForUpdate(); await wait(50);
  ok(ups2().length === 2 && hubOpens().length === 0, '弹窗被中止（返回负数）也不会打开 CREADUCK-API');
  answer = 1; setUpdate('99.0.2'); induction.checkForUpdate(); await wait(50);
  ok(ups2().length === 3 && hubOpens().length === 1 && hubOpens()[0] === 'creaduckapi://store/app?id=com.creaduck.ola&action=update', '点「去更新」才打开商城里本软件的更新页');
  // ---- 「关于」：挂在主窗口上；点《隐私政策》打开编码过的 file:// 地址 ----
  const nb = boxes.length, no = opened.length; answer = 1; ons['app:about'](); await wait(20);
  const legalU = opened[no] || '';
  ok(boxes.length === nb + 1 && boxes.at(-1).win === wins[0], '「关于」挂在主窗口上');
  ok(/^file:\/\/\/[\x21-\x7e]+\/privacy\.html$/.test(legalU) && realExists(require('url').fileURLToPath(legalU)), '《隐私政策》用编码过的 file:// 打开，文件存在');
  answer = 0;
  // ---- 登录跟随：自己退出后不自动登录，点登录才恢复 ----
  ok(hubLib && require('os').homedir() === tmp, '共享目录在临时文件夹里');
  hubOn = true; fs.writeFileSync(path.join(shared, 'hub.key'), 'sk-hub-a');
  await hubLib.followAccount(kitRef); await wait(150);
  let hs = await handles['cd:state'](); ok(hs.connected && hs.email === 'a@example.com', '跟随 CREADUCK-API 自动登录');
  // 订阅状态：设置页显示「订阅中」，广告模块当订阅用户
  const subTo = (on) => realFetch('http://127.0.0.1:8790/_sub?on=' + on).then(() => handles['cd:refresh']());
  ok(hs.subscribed === false && hs.subscription === null, '没订阅：订阅状态为空');
  hs = await subTo(1); let sn = (await handles['cdk:snapshot']({}, {})).snap;
  ok(hs.subscribed && hs.subscription.plan === '年付' && sn.account.subscription.active === true && (await handles['ads:info']()).subscribed, '有订阅：设置页和广告模块都拿到，方案 ' + (hs.subscription || {}).plan);
  hs = await subTo(0); ok(!hs.subscribed && hs.subscription === null, '订阅没了：状态跟着变');
  hs = await handles['cd:disconnect'](); ok(!hs.connected, '自己退出');
  const fr = await hubLib.followAccount(kitRef); await wait(50);
  ok(fr.optedOut === true && !(await handles['cd:state']()).connected, '自己退出后再跟随，不会自动登录');
  const nv = opened.length; hs = await handles['cd:connect']();
  ok(hs.connected && !hs.error && hs.email === 'a@example.com' && opened.length === nv, '点登录后恢复，不用再开浏览器');
  // ---- 断网 / 超时 / 半路断流 / 取消：有提示，不卡住，网络好了能继续 ----
  kitRef.idleTimeout = 600;   // 正式是 45 秒
  const friendly = new Function(fs.readFileSync(path.join(OLA, 'renderer/ola.js'), 'utf8').match(/function friendlyError\(status\)\{[\s\S]*?\n\}/)[0] + ';return friendlyError;')();
  const tryTr = async (id, mode) => { net = mode; ons['tr:translate']({}, { id, text: 'Bom dia', src: 'pt', context: [], log: false });
    for (let i = 0; i < 40; i++) { const x = sent.find(([c, p]) => c === 'tr:done' && p.id === id); if (x) return x[1]; await wait(50); } return null; };
  for (const [id, mode, name] of [[101, 'offline', '断网'], [102, 'hang', '一直没有回应'], [103, 'stall', '翻译到一半断流']]) {
    const x = await tryTr(id, mode); ok(x && x.error && friendly(x.status) === '暂时无法连接翻译服务，已保留原文。', name + '：' + (x ? friendly(x.status) : '2 秒还没结束，卡住了'));
  }
  const t1 = Date.now(); const x6 = await tryTr(106, 'stall'), took = Date.now() - t1;
  ok(x6 && x6.error && took >= 550 && took < 1500, `断流约等于空闲时限（600 毫秒）后报错：${took} 毫秒`);
  const x7 = await tryTr(107, 'ok'); ok(x7 && !x7.error, '断流后重试成功');
  const x8 = await tryTr(108, 'slow'); ok(x8 && !x8.error && x8.tr.zh && x8.ms > 1200, `翻译慢慢出字、总时长 ${x8 && x8.ms} 毫秒超过空闲时限，不会被误杀`);
  net = 'slow'; const t2 = Date.now(); const m3 = await handles['minutes:make']({}, { lines: [{ time: '10:00', speaker: 'A', src: 'pt', text: 'Olá' }], speakers: ['A'] }); net = 'ok';
  ok(m3.md && m3.md.includes('早上好') && Date.now() - t2 > 1200, '会议纪要慢慢返回、总时长超过空闲时限，不会被误杀');
  const realChat = kitRef.chat; kitRef.chat = (s, o) => { const c = new AbortController(); setTimeout(() => c.abort(), 50); return realChat.call(kitRef, s, { ...o, signal: c.signal }); };
  const xc = await tryTr(104, 'hang'); kitRef.chat = realChat; ok(xc && xc.error && friendly(xc.status) === '暂时无法连接翻译服务，已保留原文。', '中途取消：能正常结束');
  const x5 = await tryTr(105, 'ok'); ok(x5 && !x5.error, '网络恢复后照常翻译');
  induction.stop(); hubLib.stopFollowing(kitRef);
  console.log(fails ? `${fails} 项失败` : '全部通过'); rtServer.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
