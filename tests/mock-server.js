// 合成数据的假中转站，只用于测试（不连真实服务器、不含真实账号）
// 用法：node tests/mock-server.js 8790
const http = require('http');

const KEY = 'sk-test-0000';
const MODELS = {
  chat: [
    { id: 'demo-chat-pro', vendor: 'demo', vendor_name: '示例厂商', recommended: false },
    { id: 'demo-chat-flash', vendor: 'demo', vendor_name: '示例厂商', recommended: true, pick: { chat: 'balanced' } },
    { id: 'deepseek-demo-flash', vendor: 'deepseek', vendor_name: 'DeepSeek' },
    { id: 'other-lite', vendor: 'other2', vendor_name: '厂商二' },
    { id: 'other-max', vendor: 'other2', vendor_name: '厂商二' },
    { id: 'other-flash', vendor: 'other2', vendor_name: '厂商二' },
    { id: 'rank-a', vendor: 'ranked', vendor_name: '排第一', rank: { chat: 1 }, pick: { chat: 'quality' } },
    { id: 'rank-b', vendor: 'ranked', vendor_name: '排第一', rank: 1, pick: { chat: 'cheap' } },
  ],
  stt: [
    { id: 'demo-asr-realtime', vendor: 'demo', vendor_name: '示例厂商' },
    { id: 'demo-asr-async', vendor: 'demo', vendor_name: '示例厂商' },
    { id: 'demo-asr-file', vendor: 'demo', vendor_name: '示例厂商' },
    { id: 'demo-asr-tagged', vendor: 'demo', vendor_name: '示例厂商', solutions: ['sttRealtime'] },
  ],
  stt_rt: [{ id: 'soniox-stt-rt-v6', vendor: 'soniox', vendor_name: 'Soniox' }, { id: 'deepgram-nova-3-rt', vendor: 'deepgram', vendor_name: 'Deepgram' }, { id: 'demo-rt-v1', vendor: 'demo', vendor_name: '示例厂商', solutions: ['sttRealtime'], recommended: true }],
  omni: [{ id: 'demo-vl-plus', vendor: 'demo', vendor_name: '示例厂商', solutions: ['omni'] }, { id: 'demo-omni-flash', vendor: 'demo', vendor_name: '示例厂商', solutions: ['omni'] },
    { id: 'demo-omni-plus', vendor: 'demo', vendor_name: '示例厂商', solutions: ['omni', 'chat'], pick: { omni: 'quality', chat: 'cheap' } },
    { id: 'demo-omni-mid', vendor: 'demo', vendor_name: '示例厂商', solutions: ['omni'], pick: { omni: 'balanced' } }],
  tts: [{ id: 'demo-tts', vendor: 'demo', vendor_name: '示例厂商', recommended: true, voices: ['v1', { id: 'v2' }], default_voice: 'v1' }],
};

let polls = 0;
let lastStart = {};
let revoked = false;
let spent = 0;   // 每次经中转站调用模型扣 0.5，用来测试调用后自动刷新积分
const seen = [];
// CREADUCK-API 的账号密钥和它换发给本软件的密钥（测登录跟随）
let appKeys = 0; let SUB = {};
const hubLive = new Set();

function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); }

http.createServer((req, res) => {
  let body = [];
  req.on('data', (c) => body.push(c));
  req.on('end', () => {
    body = Buffer.concat(body);
    const url = new URL(req.url, 'http://x');
    const bearer = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (url.pathname === '/_sub') { SUB = url.searchParams.get('on') === '1' ? { subscription: { active: true, plan: '年付', expires_at: '2027-12-27T00:00:00Z' } } : {}; return json(res, 200, SUB); }   // 测试用：切换订阅
    if (url.pathname === '/v1/account/app-key') {
      if (bearer !== 'sk-hub-a') return json(res, 403, { detail: 'only CREADUCK-API keys' });
      const k = `sk-app-${++appKeys}`; hubLive.add(k);
      return json(res, 200, { status: 'ok', api_key: k, email: 'a@example.com', topup_url: 'http://127.0.0.1/topup' });
    }
    if (bearer === 'sk-hub-a' && url.pathname === '/v1/account') return json(res, 200, { email: 'a@example.com', available: 7, low_balance: false, ...SUB });
    if (hubLive.has(bearer) && url.pathname === '/v1/account') return json(res, 200, { email: 'a@example.com', available: 7, low_balance: false, topup_url: 'http://127.0.0.1/topup', ...SUB });
    if (hubLive.has(bearer) && url.pathname === '/v1/account/revoke') { hubLive.delete(bearer); return json(res, 200, { ok: true }); }
    const auth = (bearer === KEY && !revoked) || hubLive.has(bearer);
    seen.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/_seen') return json(res, 200, { seen });
    if (url.pathname === '/device/start') {
      const b = JSON.parse(body.toString() || '{}');
      if (b.return_url && !/^[a-z][a-z0-9+.-]*:\/\/connected$/.test(b.return_url)) return json(res, 400, { detail: 'bad return_url' });
      polls = 0; revoked = false; spent = 0; lastStart = b;
      return json(res, 200, { device_code: 'dev-1', user_code: 'ABCD-1234', verify_url: 'http://127.0.0.1/verify?c=ABCD-1234', interval: 1, expires_in: 30 });
    }
    if (url.pathname === '/device/poll') {
      polls += 1;
      if (polls < 2) return json(res, 200, { status: 'pending' });
      return json(res, 200, { status: 'ok', api_key: KEY, email: 'tester@example.com', topup_url: 'http://127.0.0.1/topup',
        ...(lastStart.plans ? { plan: lastStart.default_plan || lastStart.plans[0].id, models: { chat: 'demo-chat-pro', sttFile: 'custom' } } : {}) });
    }
    if (url.pathname.startsWith('/custom/')) {
      if (req.headers.authorization !== 'Bearer custom-key' && req.headers['x-api-key'] !== 'custom-key') return json(res, 401, { error: { message: 'bad custom key' } });
      if (url.pathname.endsWith('/models')) return json(res, 200, { data: [{ id: 'c-1' }, { id: 'c-2' }] });
      if (url.pathname.endsWith('/messages')) { const b = JSON.parse(body.toString()); return json(res, 200, { content: [{ type: 'text', text: `anthropic:${b.model}:${b.system}:${b.messages[0].content}` }] }); }
      if (url.pathname.endsWith('/chat/completions')) { const b = JSON.parse(body.toString()); return json(res, 200, { choices: [{ message: { content: `custom:${b.model}:${b.messages[1].content}` } }] }); }
      if (url.pathname.endsWith('/audio/transcriptions')) return json(res, 200, { text: 'custom-stt' });
    }
    if (!url.pathname.startsWith('/v1/')) return json(res, 404, { detail: 'not found' });
    if (!auth) return json(res, 401, { error: { message: 'invalid key' } });
    const p = url.pathname.slice(3);
    if (p === '/account') return json(res, 200, { email: 'tester@example.com', available: 12.5 - spent, low_balance: false, topup_url: 'http://127.0.0.1/topup' });
    if (p === '/account/revoke') { revoked = true; return json(res, 200, { ok: true }); }
    if (p === '/models') {
      const t = url.searchParams.get('type') || 'chat';
      return json(res, 200, { data: (MODELS[t] || []).map((m) => ({ type: t, description: '', ...m })) });
    }
    if (p === '/chat/completions' || p === '/audio/transcriptions' || p === '/audio/speech') spent += 0.5;
    if (p === '/chat/completions') {
      const b = JSON.parse(body.toString());
      const user = b.messages[b.messages.length - 1].content;
      const thinkingOff = b.thinking && b.thinking.type === 'disabled';
      if (Array.isArray(user) && /omni/.test(b.model) && !String(user[0].input_audio.data).startsWith('data:')) return json(res, 400, { error: { message: 'The provided URL does not appear to be valid.' } });
      if (b.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        // Olá 的翻译要求按「PT: / ZH: / EN:」输出，真的模型会照做，这里也照做
        const tags = [...String(b.messages[0].content).matchAll(/^(PT|ZH|EN): </gm)].map((m) => m[1]);
        for (const piece of tags.length ? tags.map((t) => `${t}: [${b.model}] 译文\n`) : ['[', b.model, '] ', user]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
        return res.end('data: [DONE]\n\n');
      }
      return json(res, 200, { choices: [{ message: { content: `<think>x</think>[${b.model}${thinkingOff ? ',nothink' : ''}] ${typeof user === 'string' ? user : 'audio'}` } }] });
    }
    if (p === '/audio/transcriptions') {
      const s = body.toString('latin1');
      const model = (s.match(/name="model"\r\n\r\n([^\r]+)/) || [])[1];
      return json(res, 200, { text: ` 合成识别结果 (${model}, ${body.length > 100 ? 'audio' : 'empty'}) ` });
    }
    if (p === '/audio/speech') { res.writeHead(200, { 'Content-Type': 'audio/mpeg' }); return res.end(Buffer.from('ID3FAKE')); }
    return json(res, 404, { detail: 'not found' });
  });
}).listen(Number(process.argv[2] || 8790), '127.0.0.1', () => console.log('mock ready'));
