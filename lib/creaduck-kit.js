// CreaDuckKit 1.15.2（JavaScript，Node 18+ / Electron 主进程）
// 让 App 只登录一次 api.creaduck.com 就能用中转站的所有模型，不用让用户手填 Key。
// 无第三方依赖。接口和 Swift 版一一对应，协议见 ../PROTOCOL.md。
//
// 最少用法（Electron）：
//   const { CreaDuckKit, electronKeyStore } = require('./creaduck-kit');
//   const kit = new CreaDuckKit({ client: 'Ola', scene: '葡语实时翻译', returnURL: 'ola://connected',
//                                 store: electronKeyStore(safeStorage, path.join(app.getPath('userData'), 'creaduck.key')) });
//   await kit.connect({ open: (url) => shell.openExternal(url) });
//   const zh = await kit.chat('translate', { system: '…', user: 'Olá' });
'use strict';

const fs = require('fs');

const SOLUTIONS = ['chat', 'translate', 'sttFile', 'sttRealtime', 'omni', 'tts', 'voiceChat', 'image', 'video', 'videoRead'];
// 实时识别在 stt_rt；老服务器没有就从 stt 里按名字挑
const CATALOG_TYPES = { chat: ['chat'], translate: ['chat'], sttFile: ['stt'], sttRealtime: ['stt_rt', 'stt'], omni: ['omni'], tts: ['tts'], voiceChat: ['realtime', 'omni'], image: ['image'], video: ['video'], videoRead: ['vision', 'omni'] };   // videoRead：读视频（看视频输出文字，1.15.0），从看图和全模态里取；voiceChat：实时语音对话（新中转站单独分类，老的混在 omni 里）

class KitError extends Error {
  // code：notConnected / notAvailable / denied / expired / claimed / hubLogin / network（连不上）/ timeout（超时）/ cancelled（调用方取消）/ server（中转站返回错误）/ empty
  // status：HTTP 状态码；reason：按状态码归类；upstreamCode：中转站或上游给的 error.code（如 ModelNotOpen），没有就是 null
  constructor(code, message, status, upstreamCode) { super(message); this.code = code; this.status = status || 0; this.reason = reasonOf(this.status); this.upstreamCode = upstreamCode || null; }
}
/** 统一的出错原因：unauthorized（重新登录）、insufficientBalance（去充值）、forbidden（订阅到期或被拒）、
 *  rateLimited（稍后再试）、upstream（上游不可用，稍后再试）、badRequest；不是 HTTP 错误时为 null */
function reasonOf(s) {
  if (!s) return null;
  if (s === 401) return 'unauthorized';
  if (s === 402) return 'insufficientBalance';
  if (s === 403) return 'forbidden';
  if (s === 429) return 'rateLimited';
  if (s >= 500) return 'upstream';
  if (s >= 400) return 'badRequest';
  return null;
}

/** 明文文件存储（权限 600）；Electron 里请用 electronKeyStore 加密保存 */
function fileKeyStore(file) {
  return {
    load() { try { return fs.readFileSync(file, 'utf8').trim() || null; } catch { return null; } },
    save(key) {
      if (!key) { try { fs.unlinkSync(file); } catch {} return; }
      fs.writeFileSync(file, key, { mode: 0o600 });
    },
  };
}

/** Electron safeStorage 加密存储（系统钥匙串保护） */
function electronKeyStore(safeStorage, file) {
  return {
    load() {
      try {
        const buf = fs.readFileSync(file);
        return (safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(buf) : buf.toString('utf8')) || null;
      } catch { return null; }
    },
    save(key) {
      if (!key) { try { fs.unlinkSync(file); } catch {} return; }
      fs.writeFileSync(file, safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : key, { mode: 0o600 });
    },
  };
}

function memoryKeyStore() { let k = null; return { load: () => k, save: (v) => { k = v || null; } }; }

const trimSlash = (s) => String(s || '').trim().replace(/\/+$/, '');
const num = (v) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));

class CreaDuckKit {
  /**
   * @param {object} o
   * @param {string} o.client   应用名（显示在授权页）
   * @param {string} o.scene    用途说明（显示在授权页）
   * @param {string} [o.returnURL] 授权后回跳地址，如 ola://connected
   * @param {string} [o.base]   默认 https://api.creaduck.com/v1
   * @param {string} [o.vendor] 默认 all（一把密钥用所有厂商）
   * @param {{load():string|null, save(k:string|null):void}} [o.store]
   * @param {Function} [o.fetch] 测试用
   */
  constructor(o) {
    this.config = { base: 'https://api.creaduck.com/v1', vendor: 'all', ...o };
    this.store = o.store || memoryKeyStore();
    this.base = trimSlash(this.config.base);
    this.account = null;
    this.catalog = {};
    this.choices = {};
    this.grant = null;          // 最近一次授权时用户选的 { plan, models }          // { solution: modelId } 用户手选
    this.endpointResolver = o.endpointResolver || null;
    this.onAccountChange = o.onAccountChange || null;   // 积分变了：每次经 CreaDuck 调用模型后自动刷新，回调 (account)
    this.lowBalanceThreshold = o.lowBalanceThreshold ?? 5;   // 跌破它提醒一次（low），用完再提醒一次（empty）
    this.onLowBalance = o.onLowBalance || null;           // ({ kind: 'low'|'empty', available })；Electron 交给 showBalanceAlert
    this.onBalanceRestored = o.onBalanceRestored || null; // 充值后回到线上，用来收起角标
    this.beforeConnect = null;  // 装了 CREADUCK-API 时由 followAccount 设好：connect() 前先跟随它的账号
    this.hub = null;            // CREADUCK-API 管理登录的状态 { state: 'managed'|'needLogin', email }
    this.idleTimeout = o.idleTimeout ?? 45000;   // 读回应内容时的空闲时限（毫秒）：流式回答中途断流超过它就报 'timeout'
    this.accountError = null;   // 最近一次刷新积分失败的原因（KitError），成功后清空
    this.onUserSignOut = null;  // 用户自己退出时调用（followAccount 用它记住，下次启动不自动登录）
    this.onUserSignIn = null;   // 用户主动 connect() 时调用（清掉上面的记号）
    this._alerted = null;   // 其他服务商：id → { endpoint, key }
    this._fetch = o.fetch || globalThis.fetch;
    this._wake = false;
  }

  get key() { const k = this.store.load(); return k ? k : null; }
  get isConnected() { return !!this.key; }
  get root() { return this.base.endsWith('/v1') ? this.base.slice(0, -3) : this.base; }

  // ---------- 登录（设备授权） ----------

  /** 一键登录：打开浏览器授权页，轮询直到拿到密钥。onPending({userCode, verifyURL}) 用来显示验证码 */
  async connect({ open, onPending, signal } = {}) {
    // 用户主动点登录：清掉「用户自己退出」的记号，恢复跟随 CREADUCK-API
    if (this.onUserSignIn) { try { await this.onUserSignIn(); } catch {} }
    // 装了 CREADUCK-API 时登录跟着它走（creaduck-hub.js 的 followAccount 会设好 beforeConnect）
    if (this.beforeConnect) {
      const gate = await this.beforeConnect();
      if (gate === 'managed' && this.key) return this.account || (await this.refreshAccount());
      if (gate === 'managed' || gate === 'needLogin') throw new KitError('hubLogin', '请在 CREADUCK-API 登录，登录后这里会自动同步');
    }
    const body = { client: this.config.client, scene: this.config.scene, vendor: this.config.vendor };
    if (this.config.returnURL) body.return_url = this.config.returnURL;
    // 授权页按版本分页签，让用户顺便选好每一步的模型：plans = [{ id, name, needs: ['translate','sttRealtime'], vendors?: { sttRealtime: ['soniox'] } }]（最多 3 个）
    // vendors 限定这个版本的某一步只能用哪些厂商，原样带给授权页；default_plan 是授权页默认打开的版本
    if (this.config.plans && this.config.plans.length) {
      body.plans = this.config.plans.slice(0, 3).map((p) => {
        const o = { id: p.id, name: p.name, needs: (p.needs || []).map((n) => (typeof n === 'string' ? n : n.solution)) };
        if (p.vendors && Object.keys(p.vendors).length) o.vendors = p.vendors;
        return o;
      });
    }
    const dp = this.config.defaultPlan || this.config.default_plan;
    if (dp) body.default_plan = dp;
    const start = await this._post(this.root + '/device/start', body);
    if (!start.device_code || !start.verify_url) throw new KitError('server', '服务器没有返回授权地址');
    if (onPending) onPending({ userCode: start.user_code || '', verifyURL: start.verify_url });
    if (open) await open(start.verify_url);
    const interval = Math.max(1, num(start.interval) || 2) * 1000;
    const deadline = Date.now() + (num(start.expires_in) || 600) * 1000;
    while (Date.now() < deadline) {
      for (let w = 0; w < interval && !this._wake; w += 100) {
        if (signal && signal.aborted) throw new KitError('cancelled', '已取消');
        await new Promise((r) => setTimeout(r, 100));
      }
      this._wake = false;
      const r = await this._post(this.root + '/device/poll', { device_code: start.device_code });
      if (r.status === 'ok') {
        if (!r.api_key) throw new KitError('server', '服务器没有返回密钥');
        if (r.base_url) this.base = trimSlash(r.base_url);
        this.store.save(r.api_key);
        this.account = { email: r.email || '', available: null, lowBalance: false, topupURL: r.topup_url || null };
        // 授权页上用户选的版本和每一步的模型；值为 null 表示「在软件里用其他服务商」
        const models = {};
        for (const [k, v] of Object.entries(r.models || {})) {
          if (!SOLUTIONS.includes(k)) continue;
          models[k] = v === 'custom' ? null : v;
          if (v !== 'custom') this.choices[k] = v;
        }
        this.grant = { plan: r.plan || null, models };
        try { await this.refresh(); } catch {}
        return this.account;
      }
      if (r.status === 'denied') throw new KitError('denied', '你在浏览器里取消了授权');
      if (r.status === 'claimed') throw new KitError('claimed', '这次授权的密钥已经被取走了，请再试一次');
      if (r.status === 'expired') throw new KitError('expired', '授权超时了，请再试一次');
    }
    throw new KitError('expired', '授权超时了，请再试一次');
  }

  /** 授权页的「打开 App」按钮回跳时调用，立刻查一次 */
  wake() { this._wake = true; }

  /** 手动设置密钥（迁移老用户或高级设置） */
  setKey(key, base) { this.store.save(key || null); if (base) this.base = trimSlash(base); }

  /**
   * 跟随 CREADUCK-API 的账号（一般不直接调，用 creaduck-hub.js 的 followAccount）。
   * @param {string|null} hubKey  CREADUCK-API 的密钥（hub.key 的内容），没登录传 null
   * @param {boolean} managed     当前密钥是不是之前由 CREADUCK-API 发的
   * @returns {{state: 'same'|'switched'|'loggedOut'|'standalone'|'error', email: string|null, managed: boolean, error?: Error}}
   *   hub 密钥只用来查账号和换发软件自己的密钥，调用模型一律用软件自己的密钥（用量按软件区分）
   */
  async followHub(hubKey, managed = false) {
    const emailOf = async (k) => {
      try { return { email: (await this._get(this.base + '/account', k)).email || null }; }
      catch (e) { return e.status === 401 || e.status === 403 ? { email: null } : { error: e }; }
    };
    const hub = hubKey ? await emailOf(hubKey) : { email: null };
    if (hub.error) return { state: 'error', email: null, managed, error: hub.error };
    if (!hub.email) {   // CREADUCK-API 没登录（或它的密钥失效）：它发的密钥一并断开，软件自己登录的不动
      if (managed && this.key) await this.disconnect({ userInitiated: false });
      return { state: managed ? 'loggedOut' : 'standalone', email: null, managed: false };
    }
    const old = this.key;
    if (old) {
      const mine = await emailOf(old);
      if (mine.error) return { state: 'error', email: hub.email, managed, error: mine.error };
      if (mine.email && mine.email.toLowerCase() === hub.email.toLowerCase()) return { state: 'same', email: hub.email, managed };
    }
    let r;
    try { r = await this._post(this.base + '/account/app-key', { client: this.config.client, scene: this.config.scene, vendor: this.config.vendor || 'all' }, hubKey); }
    catch (e) { return { state: 'error', email: hub.email, managed, error: e }; }
    if (!r.api_key) return { state: 'error', email: hub.email, managed, error: new KitError('server', '服务器没有返回密钥') };
    if (old) await this.disconnect({ userInitiated: false });   // 作废原来那个账号的密钥
    this.setKey(r.api_key, r.base_url);
    this.account = { email: r.email || hub.email, available: null, lowBalance: false, topupURL: r.topup_url || null };
    try { await this.refresh(); } catch {}
    return { state: 'switched', email: r.email || hub.email, managed: true };
  }

  /**
   * 断开：服务器上作废密钥并删除本地保存。
   * userInitiated 默认 true，表示用户在软件里自己退出：跟随 CREADUCK-API 时会记住，下次启动不自动登录，直到再调 connect()。
   * CDK 内部换账号、跟着 CREADUCK-API 退出时传 false。
   */
  async disconnect({ userInitiated = true } = {}) {
    const k = this.key;
    if (k) { try { await this._post(this.base + '/account/revoke', {}, k); } catch {} }
    this.store.save(null);
    this.account = null; this.catalog = {}; this.accountError = null;
    if (userInitiated && this.onUserSignOut) { try { await this.onUserSignOut(); } catch {} }
  }

  // ---------- 账户与目录 ----------

  /** 只刷新积分（不拉模型目录）。每次经 CreaDuck 调用模型后会自动调用；实时识别连接关掉后宿主也调一次。变了就回调 onAccountChange */
  /**
   * 刷新积分。默认失败时不抛错、返回上一次的 account（老行为）；失败原因放在 kit.accountError（成功后清空）。
   * strict: true 时失败直接抛 KitError：断网 code 'network'、超时 'timeout'，密钥失效 reason 'unauthorized'。
   */
  async refreshAccount({ strict = false } = {}) {
    const k = this.key;
    if (!k) { if (strict) throw new KitError('notConnected', '还没登录 CreaDuck'); return null; }
    try {
      const a = await this._get(this.base + '/account', k);
      const before = this.account;
      this.account = {
        email: a.email || (before && before.email) || '',
        available: num(a.available) ?? num(a.balance),
        lowBalance: !!a.low_balance,
        topupURL: a.topup_url || (before && before.topupURL) || null,
        // gitmefive 订阅（不含 CreaChat）：{ active, plan, expiresAt }；没有这个字段的老中转站为 null
        subscription: a.subscription ? { active: a.subscription.active === true, plan: a.subscription.plan || '', expiresAt: a.subscription.expires_at || null } : null,
      };
      this.checkBalance(this.account.available);
      const subOf = (x) => !!(x && x.subscription && x.subscription.active);
      if (this.onAccountChange && (!before || before.available !== this.account.available || before.lowBalance !== this.account.lowBalance || subOf(before) !== subOf(this.account))) {
        try { this.onAccountChange(this.account); } catch {}
      }
      this.accountError = null;
    } catch (e) {
      this.accountError = e;
      if (strict) throw e;
    }
    return this.account;
  }

  /** 按当前积分判断要不要提醒（刷新积分后自动调用） */
  checkBalance(available) {
    if (available === null || available === undefined) return null;
    if (available >= this.lowBalanceThreshold) {
      if (this._alerted) { this._alerted = null; if (this.onBalanceRestored) try { this.onBalanceRestored(); } catch {} }
      return null;
    }
    const kind = available <= 0 ? 'empty' : 'low';
    if (this._alerted === kind || (this._alerted === 'empty' && kind === 'low')) return null;
    this._alerted = kind;
    const a = { kind, available: Math.max(0, available) };
    if (this.onLowBalance) try { this.onLowBalance(a); } catch {}
    return a;
  }

  /** 调用结束（成功或失败）后在后台刷新积分，不耽误返回结果 */
  _afterCall(t) { if (t && t.relay) this.refreshAccount().catch(() => {}); }

  /** 刷新积分和各方案的模型目录 */
  async refresh(solutions = SOLUTIONS) {
    const k = this._need();
    await this.refreshAccount();
    const byType = {};
    for (const t of new Set(solutions.flatMap((s) => CATALOG_TYPES[s]))) {
      try { byType[t] = await this._models(t, k); } catch { byType[t] = []; }
    }
    for (const s of solutions) {
      const seen = new Set();
      this.catalog[s] = CATALOG_TYPES[s].flatMap((t) => byType[t] || []).filter((m) => !seen.has(m.id) && seen.add(m.id) && fits(m, s)).map((m) => resolved(m, s));
    }
    return this.account;
  }

  /** 充值页地址 */
  get topupURL() { return (this.account && this.account.topupURL) || this.root + '/topup'; }

  /** 某方案该用的模型：用户选的 > 服务器推荐 > 按名字最合适的 */
  model(solution) {
    const list = this.catalog[solution] || [];
    const c = this.choices[solution];
    if (c && list.some((m) => m.id === c)) return c;
    const r = rank(list, solution);
    return r.length ? r[0].id : null;
  }

  available(solution) { return !!this.model(solution); }

  // ---------- 每一步用哪个模型（CreaDuck 或其他服务商） ----------

  /**
   * 实际调用目标。via = { source: 'creaduck'|'custom', model?, endpoint? }
   * 其他服务商通过构造参数 endpointResolver(id) → { endpoint: {id,name,proto,base,model}, key } 提供
   */
  _target(solution, via, model) {
    if (via && via.source === 'custom') {
      const r = this.endpointResolver && via.endpoint ? this.endpointResolver(via.endpoint) : null;
      if (!r) throw new KitError('server', '没有找到这个服务商的设置');
      if (solution === 'sttRealtime') throw new KitError('notAvailable', '实时识别只能用 CreaDuck');
      return { base: trimSlash(r.endpoint.base), key: r.key || null, model: model || r.endpoint.model, proto: r.endpoint.proto || 'openai', relay: false };
    }
    const k = this._need();
    const list = this.catalog[solution] || [];
    const chosen = via && via.model && list.some((m) => m.id === via.model) ? via.model : null;
    const m = model || chosen || this.model(solution);
    if (!m) throw new KitError('notAvailable', `中转站暂时没有可用的「${solution}」模型`);
    return { base: this.base, key: k, model: m, proto: 'openai', relay: true };
  }

  _headers(t, json = true) {
    const h = json ? { 'Content-Type': 'application/json' } : {};
    if (t.key) h.Authorization = `Bearer ${t.key}`;
    return h;
  }

  // ---------- 调用 ----------

  /** 文字对话 / 翻译。onDelta(text) 给了就用流式，边出边回调；via 指定这一步的选择 */
  async chat(solution = 'chat', { via, system, user, messages, model, temperature = 0.3, timeout = 40000, onDelta, signal, idleTimeout } = {}) {
    const t = this._target(solution, via, model);
    try {
      if (t.proto === 'anthropic') {
        const h = { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' };
        if (t.key) h['x-api-key'] = t.key;
        const res = await this._raw(anthropicURL(t.base, '/messages'), { method: 'POST', headers: h, body: JSON.stringify({
          model: t.model, max_tokens: 4096, temperature, system: system || '',
          messages: messages ? messages.filter((m) => m.role !== 'system') : [{ role: 'user', content: user || '' }] }) }, timeout, signal);
        const j = await res.json();
        const out = (j.content || []).map((c) => c.text || '').join('');
        if (onDelta && out) onDelta(out);
        return message({ choices: [{ message: { content: out } }] });
      }
      const body = {
        model: t.model, temperature, stream: !!onDelta,
        messages: messages || [{ role: 'system', content: system || '' }, { role: 'user', content: user || '' }],
      };
      if (isDeepSeek(t.model) || t.base.includes('deepseek.com')) body.thinking = { type: 'disabled' };   // V4 默认开思考，关掉才快
      const res = await this._raw(t.base + '/chat/completions', { method: 'POST', headers: this._headers(t), body: JSON.stringify(body) }, timeout, signal, idleTimeout);
      if (!onDelta) return message(await res.json());
      let out = '', buf = '';
      const dec = new TextDecoder();
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const d = line.slice(5).trim();
          if (d === '[DONE]') continue;
          try {
            const x = JSON.parse(d).choices?.[0]?.delta?.content || '';
            if (x) { out += x; onDelta(x); }
          } catch {}
        }
      }
      return cleanText(out);
    } finally { this._afterCall(t); }
  }

  /**
   * 要用量、结束原因、输出上限或固定 JSON 格式时用这个（1.14.0）。内部走流式，只发一次，不自动重试。
   * 返回 { text, model, finishReason, usage: { input, output, cached, audio, video, reasoning } | null }。
   * finishReason：stop 正常说完，length 到了输出上限（内容不全），content_filter 被拦；null 表示连接提前断了。内容为空不报错。
   * responseFormat、extra 原样发出（extra 不能改 model / messages / stream）；其他服务商的 Anthropic 接口不支持这两项。
   */
  async chatResult(solution = 'chat', { via, messages, model, temperature = 0.3, maxTokens, responseFormat, extra, timeout = 120000, onProgress, signal, idleTimeout = 120000 } = {}) {
    const t = this._target(solution, via, model);
    try {
      if (t.proto === 'anthropic') {
        const h = { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' };
        if (t.key) h['x-api-key'] = t.key;
        const j = await (await this._raw(anthropicURL(t.base, '/messages'), { method: 'POST', headers: h, body: JSON.stringify({
          model: t.model, max_tokens: maxTokens || 4096, ...(temperature == null ? {} : { temperature }),
          system: messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n'),
          messages: messages.filter((m) => m.role !== 'system') }) }, timeout, signal, idleTimeout)).json();
        const stop = j.stop_reason || null;
        return { text: (j.content || []).map((c) => c.text || '').join(''), model: j.model || t.model,
          finishReason: stop === 'max_tokens' ? 'length' : stop === 'end_turn' || stop === 'stop_sequence' ? 'stop' : stop, usage: chatUsage(j.usage) };
      }
      const body = { ...(isDeepSeek(t.model) || t.base.includes('deepseek.com') ? { thinking: { type: 'disabled' } } : {}),
        stream_options: { include_usage: true }, ...(temperature == null ? {} : { temperature }), ...(maxTokens ? { max_tokens: maxTokens } : {}),
        ...(extra || {}), ...(responseFormat ? { response_format: responseFormat } : {}), model: t.model, messages, stream: true };
      const res = await this._raw(t.base + '/chat/completions', { method: 'POST', headers: this._headers(t), body: JSON.stringify(body) }, timeout, signal, idleTimeout);
      const out = { text: '', model: t.model, finishReason: null, usage: null };
      const take = (j) => {
        const c = (j.choices && j.choices[0]) || {};
        const e = j.error || c.error;
        if (e) throw new KitError('server', e.message || '上游中断了这次回答', Number.isInteger(e.code) ? e.code : 502, e.code ? String(e.code) : null);   // 已经开始回答后上游才报错
        if (j.model) out.model = j.model;
        if (j.usage) out.usage = chatUsage(j.usage);
        if (c.finish_reason) out.finishReason = c.finish_reason;
        const x = (c.delta || c.message || {}).content;
        if (typeof x === 'string' && x) { out.text += x; if (onProgress) onProgress(out.text.length); }
      };
      let buf = '', plain = '', done = false;   // plain：不支持流式的上游会一次性返回 JSON
      const dec = new TextDecoder();
      const line = (l) => {
        if (done) return;
        if (!l.startsWith('data:')) { if (!l.startsWith(':') && !l.startsWith('event:')) plain += l; return; }
        const d = l.slice(5).trim();
        if (d === '[DONE]') { done = true; return; }
        let j; try { j = JSON.parse(d); } catch { return; }
        take(j);
      };
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trim()); buf = buf.slice(i + 1); }
        if (done) break;
      }
      if (buf.trim()) line(buf.trim());
      if (!out.text && plain) { let j = null; try { j = JSON.parse(plain); } catch {} if (j) take(j); }
      if (out.text.startsWith('<think>') && out.text.includes('</think>')) out.text = out.text.slice(out.text.indexOf('</think>') + 8);
      out.text = out.text.trim();
      return out;
    } finally { this._afterCall(t); }
  }

  /** 录完再识别：audio 为 Buffer / Uint8Array */
  async transcribe(audio, { via, filename = 'audio.wav', mime = 'audio/wav', language, model } = {}) {
    const t = this._target('sttFile', via, model);
    try {
      const fd = new FormData();
      fd.append('model', t.model);
      if (language) fd.append('language', String(language).slice(0, 2));
      fd.append('response_format', 'json');
      fd.append('file', new Blob([audio], { type: mime }), filename);
      const res = await this._raw(t.base + '/audio/transcriptions', { method: 'POST', headers: this._headers(t, false), body: fd }, 60000);
      const j = await res.json();
      return String(j.text || '').trim();
    } finally { this._afterCall(t); }
  }

  /** 直接把音频交给语音大模型 */
  async chatAudio({ via, system, text, audio, format = 'wav', model }) {
    const t = this._target('omni', via, model);
    try {
      const b64 = Buffer.from(audio).toString('base64');
      const send = async (data) => message(await (await this._raw(t.base + '/chat/completions', {
        method: 'POST', headers: this._headers(t), body: JSON.stringify({
          model: t.model, stream: false, modalities: ['text'],
          messages: [{ role: 'system', content: system }, { role: 'user', content: [{ type: 'input_audio', input_audio: { data, format } }, { type: 'text', text }] }],
        }) }, 60000)).json());
      this._dataURI = this._dataURI || new Set();
      if (this._dataURI.has(t.model)) return send('data:;base64,' + b64);
      try { return await send(b64); }
      catch (e) {
        if (e.status === 400 && /URL/.test(e.message)) { this._dataURI.add(t.model); return send('data:;base64,' + b64); }   // 通义千问等要求 data URI，记住
        throw e;
      }
    } finally { this._afterCall(t); }
  }

  /** 朗读：返回 Buffer；不传 voice 用默认音色 */
  async speak(text, { via, voice, format = 'mp3', model } = {}) {
    const t = this._target('tts', via, model);
    try {
      const res = await this._raw(t.base + '/audio/speech', {
        method: 'POST', headers: this._headers(t),
        body: JSON.stringify({ model: t.model, input: text, response_format: format, ...(voice ? { voice } : {}) }),
      }, 60000);
      return Buffer.from(await res.arrayBuffer());
    } finally { this._afterCall(t); }
  }

  /** 边说边识别的连接参数（只有 CreaDuck），给 ws 库用：new WebSocket(url, { headers }) */
  realtime({ via, language, model } = {}) {
    const t = this._target('sttRealtime', via, model);
    const u = new URL(t.base.replace(/^http/, 'ws') + '/realtime/transcribe');
    u.searchParams.set('model', t.model);
    if (language) u.searchParams.set('language', language);
    return { url: u.toString(), headers: { Authorization: `Bearer ${t.key}` }, model: t.model };
  }

  /** 是不是 gitmefive 订阅用户（广告模块等用它判断免广告）；没登录或老中转站返回 false */
  get isSubscriber() { return !!(this.account && this.account.subscription && this.account.subscription.active); }

  // ---------- 图片生成（文生图、带参考图改图） ----------

  /** 图片模型目录：GET /v1/models?type=image（以中转站实时目录为准，不要写死） */
  async imageModels() {
    if (!this.key) throw new KitError('notConnected', '还没登录 CreaDuck');
    const list = await this._models('image', this.key);
    this.imageCatalog = list;
    return list;
  }

  /**
   * 生成图片：POST /v1/images/generations（同步）。带 image（参考图 URL 或 data URI，可多张）就是改图；不支持 mask。
   * @param {{prompt: string, model?: string, size?: string, n?: number, image?: string|string[], responseFormat?: 'url'|'b64_json',
   *          sequential?: boolean, extra?: object, timeout?: number, signal?: AbortSignal}} o
   *   size 如 '2048x2048' 或 '2K'；sequential: true 时一次出一组（最多 15 张）。extra 原样并进请求体。
   * @returns {{ model, images: [{ url?, b64?, size? }], usage }}  按张计费，先按请求张数预扣，再按实际张数结算
   */
  async generateImage({ prompt, model, size, n, image, responseFormat = 'url', sequential, extra, timeout = 180000, signal } = {}) {
    if (!this.key) throw new KitError('notConnected', '还没登录 CreaDuck');
    if (!model) {
      model = this.model('image');                      // 用户选的 > 中转站推荐（均衡档）
      if (!model) {
        const list = this.imageCatalog || (await this.imageModels());
        if (!list.length) throw new KitError('notAvailable', '中转站暂时没有可用的图片模型');
        model = list[0].id;
      }
    }
    const body = { model, prompt: prompt || '', response_format: responseFormat };
    if (size) body.size = size;
    if (n) body.n = n;
    if (image) body.image = image;
    if (sequential) body.sequential_image_generation = 'auto';
    Object.assign(body, extra || {});
    try {
      const j = await this._post(this.base + '/images/generations', body, this.key, timeout, signal);
      return { model: j.model || model, images: (j.data || []).map((d) => ({ url: d.url || null, b64: d.b64_json || null, size: d.size || null })), usage: j.usage || null };
    } finally { this._afterCall({ relay: true }); }
  }

  /** 实时语音对话的连接地址和握手头（宿主自己连 WebSocket 时用） */
  voiceChatRequest({ model } = {}) {
    if (!this.key) throw new KitError('notConnected', '还没登录 CreaDuck');
    model = model || this.model('voiceChat') || VOICE_CHAT_MODEL;   // 用户选的 > 中转站推荐 > 默认
    const u = new URL(this.base.replace(/^http/, 'ws') + '/realtime/chat');
    u.searchParams.set('model', model);
    return { url: u.toString(), headers: { Authorization: `Bearer ${this.key}` }, model };
  }

  /**
   * 实时语音对话（边说边答、可打断）：wss://…/v1/realtime/chat，Qwen-Omni-Realtime（OpenAI Realtime 风格）事件。
   * 需要能带握手头的 WebSocket：Node 22+ 自带的 WebSocket，或传 { WebSocket: require('ws') }。Electron 请在主进程里用。
   * @param {object} o
   *   voice='Tina'、instructions、tools（只支持 function 工具）、vad=true（服务器判断说完；false 时自己 commit()）
   *   onAudio(Buffer)        模型说话的声音：PCM16 单声道 24 kHz
   *   onUserText(text, done) 用户说的话（识别中 / 一句说完）
   *   onText(text, done)     模型说的话（字幕）
   *   onInterrupt()          用户开口打断：立刻停掉正在播的声音
   *   onEvent(event)         其他所有原始事件（function 工具调用等）
   *   onError({code,message})
   * @returns 会话：ready（Promise，可以开始发声音时完成）、sendAudio(PCM16 16 kHz 单声道 Buffer)、commit()、
   *          sendText(text)、cancel()（停止当前回答）、send(event)、close() → Promise<{ usage, credits }>
   */
  voiceChat(o = {}) {
    const { model, voice = 'Tina', instructions, tools, vad = true } = o;
    const req = this.voiceChatRequest({ model });
    const WS = o.WebSocket || globalThis.WebSocket;
    if (!WS) throw new KitError('server', '这个环境没有 WebSocket：请传 { WebSocket: require("ws") }');
    const ws = new WS(req.url, { headers: req.headers });
    const pending = [];
    let ready = false, closed = false, doneInfo = null;
    let readyOk, readyErr, doneOk;
    const readyP = new Promise((a, b) => { readyOk = a; readyErr = b; });
    const doneP = new Promise((a) => { doneOk = a; });
    readyP.catch(() => {});
    const connectTimer = setTimeout(() => { if (!ready) { call(o.onError, { code: 'timeout', message: '实时语音对话连接超时' }); try { ws.close(); } catch {} finish(); } }, o.connectTimeout || 15000);
    const raw = (e) => ws.send(JSON.stringify(e));
    const send = (e) => { if (closed) return; if (ready || e.type === 'session.update' || e.type === 'relay.end') raw(e); else pending.push(e); };
    const call = (f, ...a) => { try { if (f) f(...a); } catch {} };
    const finish = (info) => {
      if (closed) return; closed = true; clearTimeout(connectTimer); doneInfo = info || doneInfo || { usage: null, credits: null };
      if (!ready) readyErr(new KitError('server', '实时语音对话没有连上'));
      this.refreshAccount().catch(() => {});
      doneOk(doneInfo);
    };
    const on = (name, f) => { if (ws.addEventListener) ws.addEventListener(name, f); else ws.on(name, (...a) => f(name === 'message' ? { data: a[0] } : a[0])); };
    on('message', (m) => {
      let e; try { e = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(m.data).toString('utf8')); } catch { return; }
      switch (e.type) {
        case 'session.created': {
          const session = { modalities: ['text', 'audio'], voice, turn_detection: vad ? { type: 'server_vad' } : null };
          if (instructions) session.instructions = instructions;
          if (tools) session.tools = tools;
          raw({ type: 'session.update', session });
          break;
        }
        case 'session.updated':
          if (!ready) { ready = true; clearTimeout(connectTimer); for (const p of pending.splice(0)) raw(p); readyOk(); }
          break;
        case 'response.audio.delta': if (e.delta) call(o.onAudio, Buffer.from(e.delta, 'base64')); break;
        case 'response.audio_transcript.delta': call(o.onText, e.delta || '', false); break;
        case 'response.audio_transcript.done': call(o.onText, e.transcript || '', true); break;
        case 'conversation.item.input_audio_transcription.delta': call(o.onUserText, e.delta || '', false); break;
        case 'conversation.item.input_audio_transcription.completed': call(o.onUserText, e.transcript || '', true); break;
        case 'input_audio_buffer.speech_started': call(o.onInterrupt); break;
        case 'error': {
          const err = e.error || {};
          if (err.code === 'insufficient_balance') this.checkBalance(0);
          call(o.onError, { code: err.code || 'error', message: err.message || '' });
          break;
        }
        case 'relay.done': doneInfo = { usage: e.usage || null, credits: e.credits ?? null }; try { ws.close(); } catch {} finish(doneInfo); return;
      }
      call(o.onEvent, e);
    });
    on('close', () => finish());
    on('error', (err) => { call(o.onError, { code: 'network', message: String((err && err.message) || err || '连接断开') }); });
    return {
      ready: readyP,
      sendAudio: (pcm) => send({ type: 'input_audio_buffer.append', audio: Buffer.from(pcm).toString('base64') }),
      commit: () => { send({ type: 'input_audio_buffer.commit' }); if (!vad) send({ type: 'response.create' }); },
      clearAudio: () => send({ type: 'input_audio_buffer.clear' }),
      sendText: (text) => { send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }); send({ type: 'response.create' }); },
      cancel: () => send({ type: 'response.cancel' }),
      send,
      close: () => { if (!closed) { try { raw({ type: 'relay.end' }); } catch { finish(); } setTimeout(() => { if (!closed) { try { ws.close(); } catch {} finish(); } }, 5000); } return doneP; },
    };
  }

  // ---------- 其他服务商 ----------

  /** 拉取其他服务商的模型列表 */
  async fetchModels(endpoint, key) {
    const b = trimSlash(endpoint.base);
    const anth = endpoint.proto === 'anthropic';
    const h = anth ? { 'x-api-key': key || '', 'anthropic-version': '2023-06-01' } : (key ? { Authorization: `Bearer ${key}` } : {});
    const res = await this._raw(b + (anth && !b.endsWith('/v1') ? '/v1/models' : '/models'), { headers: h });
    const j = await res.json();
    return (j.data || []).map((m) => m.id).filter(Boolean);
  }

  /** 内置常见服务商 */
  static get presets() { return PRESETS; }

  // ---------- 推荐（每步最多 3 家，每家最多 3 个选项：便宜 / 均衡 / 质量） ----------

  /** 返回 [{ vendor, vendorName, options: [{ kind: 'cheap'|'balanced'|'quality', label, model }] }] */
  picks(solution, { vendors = 3, options = 3 } = {}) { return picks(this.catalog[solution] || [], solution, vendors, options); }

  /**
   * 设置页数据快照（纯数据，可经 IPC 发给渲染进程的 creaduck-settings.js）
   * @param {{plans: Array, plan: string, selections: Object}} o  selections 形如 { 'pro.translate': { source, model, endpoint } }
   */
  snapshot({ plans = [], plan, selections = {} } = {}) {
    const p = plans.find((x) => x.id === plan) || plans[0] || { id: '', name: '', needs: [] };
    const brief = (m) => ({ id: m.id, vendor: m.vendor, vendorName: shortVendor(m.vendorName), description: m.description || '' });
    const opt = (o) => o && { kind: o.kind, label: o.label, model: brief(o.model) };
    return {
      connected: this.isConnected,
      hub: this.hub || null,   // CREADUCK-API 管理登录时 { state: 'managed'|'needLogin', email }
      account: this.account,
      topupURL: this.isConnected ? this.topupURL : null,
      plans: plans.map((x) => ({ id: x.id, name: x.name, note: x.note || '', needs: x.needs, vendors: x.vendors || null })),
      plan: p.id,
      steps: (p.needs || []).map((need) => {
        const n = typeof need === 'string' ? { solution: need } : need;
        const sel = selections[`${p.id}.${n.solution}`] || { source: 'creaduck' };
        // 版本限定了厂商（plan.vendors）时，按钮、下拉和推荐都只留这几家
        const allowed = p.vendors && p.vendors[n.solution] && p.vendors[n.solution].length ? p.vendors[n.solution] : null;
        const ok = (m) => vendorAllowed(allowed, m);
        const list = (this.catalog[n.solution] || []).filter(ok);
        const feat = this.featured(n.solution).filter((o) => ok(o.model));
        const vpicks = picks(list, n.solution, 3, 3);
        let current = sel.model && list.some((m) => m.id === sel.model) ? sel.model : this.model(n.solution);
        if (!list.some((m) => m.id === current)) current = firstDefault(feat, vpicks) || (list[0] ? list[0].id : null);
        const kindOf = (id) => { const f = feat.find((o) => o.model.id === id); if (f) return f.kind;
          for (const v of vpicks) { const o = v.options.find((x) => x.model.id === id); if (o) return o.kind; } return ''; };
        const groups = [];
        for (const m of list) {
          let g = groups.find((x) => x.vendor === m.vendor);
          if (!g) { g = { vendor: m.vendor, vendorName: shortVendor(m.vendorName), models: [] }; groups.push(g); }
          g.models.push(m.id);
        }
        return {
          solution: n.solution, title: n.title || STEP_TITLE[n.solution], local: n.local || null,
          allowsCustom: !['sttRealtime', 'voiceChat', 'image', 'video'].includes(n.solution), selection: sel, current,
          description: (list.find((m) => m.id === current) || {}).description || '',
          reason: TIER_REASON[kindOf(current)] || '',   // 中转站没给说明时，设置页用这句档位说明（经宿主翻译）
          allowedVendors: allowed,
          featured: ['cheap', 'balanced', 'quality'].map((k) => opt(feat.find((o) => o.kind === k)) || null),
          recommended: feat.map((o) => o.model.id),
          vendors: vpicks.map((v) => ({ vendor: v.vendor, vendorName: shortVendor(v.vendorName),
            cells: ['cheap', 'balanced', 'quality'].map((k) => opt(v.options.find((o) => o.kind === k)) || null) })),
          groups,
        };
      }),
      presets: PRESETS.map((x) => ({ id: x.id, name: x.name, base: x.base, proto: x.proto, models: x.models, needsKey: x.needsKey, keyURL: x.keyURL })),
    };
  }

  /** 三个必推（便宜 / 均衡 / 质量，跨厂商，来自服务器 pick）；服务器没标时按名字从全部模型里挑 */
  /**
   * 三档推荐（省钱 / 均衡 / 质量），只读中转站目录里的 pick，和授权页同一套；CDK 不另写一份。
   * 只给软件实际用到的 needs；先 await kit.refresh(needs)。
   * @returns [{ need, name, cheap, balanced, quality, default, missing }]
   *   每档是 { id, vendor, vendorName, description } 或 null；default 默认均衡（没有就省钱，再没有就质量）；
   *   missing = 中转站目录里这一类一个 pick 都没有（要请中转站补）
   */
  recommendations(needs = []) {
    return needs.filter((n) => SOLUTIONS.includes(n)).map((need) => {
      const list = this.catalog[need] || [];
      const by = (k) => { const m = list.find((x) => x.pick === k); return m ? { id: m.id, vendor: m.vendor, vendorName: shortVendor(m.vendorName), description: m.description || '' } : null; };
      const cheap = by('cheap'), balanced = by('balanced'), quality = by('quality');
      // 规则（和中转站、Charter 一致）：至少要有均衡档；缺省钱或质量只算提醒；界面只显示有的档位
      return { need, name: STEP_TITLE[need] || need, cheap, balanced, quality, default: balanced || cheap || quality || null,
        missing: !balanced, partial: !!balanced && (!cheap || !quality), models: list.length };
    });
  }

  featured(solution) {
    const list = this.catalog[solution] || [];
    if (list.some((m) => m.pick)) {
      return ['cheap', 'balanced', 'quality'].map((k) => [k, list.find((m) => m.pick === k)]).filter(([, m]) => m).map(([k, m]) => ({ kind: k, label: KIND_LABEL[k], model: m }));
    }
    return vendorOptions(list, 3);
  }

  // ---------- 内部 ----------

  _need() { const k = this.key; if (!k) throw new KitError('notConnected', '还没登录 CreaDuck'); return k; }

  async _models(type, key) {
    const j = await this._get(`${this.base}/models?type=${type}`, key);
    return (j.data || []).filter((m) => m.id && (!m.type || m.type === type)).map((m) => ({
      id: m.id, type, vendor: m.vendor || 'other', vendorName: m.vendor_name || m.vendor || '其他',
      description: m.description || '', recommended: !!m.recommended, solutions: m.solutions || [],
      voices: (m.voices || []).map((v) => (typeof v === 'string' ? v : v.id)).filter(Boolean), defaultVoice: m.default_voice || null,
      // 服务器标注是按用途的字典（{"translate":"balanced"} / {"chat":0}），老格式是单个值
      ranks: m.rank && typeof m.rank === 'object' ? m.rank : (typeof m.rank === 'number' ? { '*': m.rank } : {}),
      picks: m.pick && typeof m.pick === 'object' ? m.pick : (typeof m.pick === 'string' ? { '*': m.pick } : {}),
    }));
  }

  /**
   * 发请求。timeout：等到回应开头（响应头）的时限；之后读内容按空闲计时：
   * 每收到一段就重新计时，超过 idleTimeout（默认 kit.idleTimeout = 45 秒）没有新内容就抛 'timeout'，读的时候调用方取消抛 'cancelled'。
   * 图片这类一次性返回的，等结果的时间算在 timeout 里，不受空闲时限影响。
   */
  async _raw(url, init, timeout = 20000, signal, idleTimeout = this.idleTimeout) {
    const ctl = new AbortController();
    let timedOut = false;
    const t = setTimeout(() => { timedOut = true; ctl.abort(); }, timeout);
    const cancelled = () => !!(signal && signal.aborted);
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', () => ctl.abort(), { once: true }); }
    let res;
    try { res = await this._fetch(url, { ...init, signal: ctl.signal }); }
    catch (e) {
      clearTimeout(t);
      if (cancelled()) throw new KitError('cancelled', '已取消');
      if (timedOut) throw new KitError('timeout', `中转站超过 ${Math.round(timeout / 1000)} 秒没有回应`);
      throw new KitError('network', `连不上中转站：${e.message}`);
    }
    clearTimeout(t);
    res = this._idleBody(res, ctl, idleTimeout, cancelled);
    if (!res.ok) {
      let msg = '', code = null;
      try {
        const j = await res.json();
        msg = (typeof j.detail === 'string' ? j.detail : '') || (j.error && j.error.message) || j.message || '';
        code = (j.error && (j.error.code || j.error.type)) || j.code || (j.detail && typeof j.detail === 'object' && j.detail.code) || null;
      } catch {}
      if (res.status === 402 && url.startsWith(this.base)) this.checkBalance(0);   // 中转站说积分不够
      throw new KitError('server', `中转站出错（${res.status}）：${msg}`, res.status, code ? String(code) : null);
    }
    return res;
  }

  /** 把响应内容包一层：每收到一段重新计时，空闲超时或取消时以 KitError 结束（res.json() / text() / body 都适用） */
  _idleBody(res, ctl, idleTimeout, cancelled) {
    if (!res.body || !(idleTimeout > 0) || typeof ReadableStream === 'undefined' || typeof Response === 'undefined') return res;
    const reader = res.body.getReader();
    let timer = null, idled = false;
    const stop = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const arm = () => { stop(); timer = setTimeout(() => { idled = true; ctl.abort(); try { reader.cancel().catch(() => {}); } catch {} }, idleTimeout); if (timer.unref) timer.unref(); };
    const fail = (e) => cancelled() ? new KitError('cancelled', '已取消')
      : idled ? new KitError('timeout', `中转站超过 ${Math.round(idleTimeout / 1000)} 秒没有发来新内容`)
      : e instanceof KitError ? e : new KitError('network', `读取中转站回应时断开：${(e && e.message) || e}`);
    const body = new ReadableStream({
      start() { arm(); },
      async pull(c) {
        try {
          const { done, value } = await reader.read();
          if (idled || cancelled()) { stop(); c.error(fail()); return; }
          if (done) { stop(); c.close(); return; }
          arm(); c.enqueue(value);
        } catch (e) { stop(); c.error(fail(e)); }
      },
      cancel(r) { stop(); return reader.cancel(r); },
    });
    const out = new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
    Object.defineProperty(out, 'url', { value: res.url });
    return out;
  }

  async _post(url, json, key, timeout, signal) {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await this._raw(url, { method: 'POST', headers, body: JSON.stringify(json) }, timeout, signal);
    try { return await res.json(); } catch (e) { if (e instanceof KitError) throw e; return {}; }
  }

  async _get(url, key) {
    const res = await this._raw(url, { headers: { Authorization: `Bearer ${key}` } });
    try { return await res.json(); } catch (e) { if (e instanceof KitError) throw e; return {}; }
  }
}

// ---------- 选模型规则（和 Swift 版相同） ----------

/** 把按用途的 rank / pick 换算成当前方案的值 */
function resolved(m, s) {
  const r = m.ranks || {}, p = m.picks || {};
  const rank = r[s] ?? (s === 'translate' ? r.chat : undefined) ?? r['*'];
  return { ...m, rank: typeof rank === 'number' ? rank : null, pick: p[s] || p['*'] || null };
}

function fits(m, s) {
  const l = m.id.toLowerCase();
  if (s === 'omni' && (l.includes('-vl') || l.includes('ocr'))) return false;   // 只看图、不听音频
  const realtime = l.includes('-realtime');
  if (s === 'omni' && realtime) return false;                                      // 实时对话模型归 voiceChat
  if (s === 'voiceChat') return (m.solutions || []).includes('voiceChat') || realtime;   // 老中转站：solutions 还是 omni，按名字认
  // 读视频：目录只从 type=vision 和 type=omni 取，这两类都能用，不看 solutions（中转站给看图模型标的是 ["chat"]，1.15.1）；
  // 只排除实时对话和只认字的 OCR
  if (s === 'videoRead') return !(realtime || l.includes('ocr'));
  if (m.solutions && m.solutions.length) return m.solutions.includes(s) || (s === 'translate' && m.solutions.includes('chat'));
  if (s === 'sttFile') return !(l.includes('realtime') || l.includes('-rt') || l.includes('stream'));
  if (s === 'sttRealtime') return !(l.includes('file') || l.includes('async'));
  return true;
}

function rank(list, s) {
  const score = (m) => {
    const l = m.id.toLowerCase();
    let v = (m.recommended ? 100 : 0) + ({ balanced: 3000, cheap: 2000, quality: 1000 }[m.pick] || 0);   // 默认：均衡，没有就便宜，再没有就质量
    if (s === 'translate') { if (/flash|turbo|lite/.test(l)) v += 20; if (l.includes('pro')) v -= 10; }
    if (s === 'sttFile') { if (l.includes('file')) v += 20; else if (l.includes('async')) v += 15; }   // 同步文件识别比异步排队快
    if (s === 'sttRealtime' && /realtime|-rt|stream|nova/.test(l)) v += 20;
    return v;
  };
  return list.map((m, i) => [m, i]).sort((a, b) => score(b[0]) - score(a[0]) || a[1] - b[1]).map((x) => x[0]);
}

const VENDOR_PREF = {
  chat: ['deepseek', 'doubao', 'qwen', 'kimi', 'zhipu', 'minimax', 'openai', 'anthropic', 'google'],
  translate: ['deepseek', 'qwen', 'doubao', 'kimi', 'openai', 'google'],
  sttFile: ['doubao_speech', 'soniox', 'deepgram', 'qwen'],
  sttRealtime: ['soniox', 'deepgram', 'doubao_speech'],
  omni: ['qwen', 'google', 'openai'],
  tts: ['doubao_speech', 'deepgram', 'minimax'],
};
const VOICE_CHAT_MODEL = 'qwen3.8-omni-flash-realtime';   // 实时语音对话的默认模型
const KIND_LABEL = { cheap: '便宜', balanced: '均衡', quality: '质量' };
// 中转站没给模型说明时的档位说明（设置页经宿主翻译后显示在所选模型下面）
const TIER_REASON = { cheap: '这一档最省积分，适合大量使用。', balanced: '速度和效果兼顾，大多数情况用它就够了。', quality: '效果最好，也最费积分。' };
/** 版本限定厂商时，模型是否属于这几家（厂商 id 相同，或模型名里带厂商名） */
function vendorAllowed(allowed, m) {
  if (!allowed || !allowed.length) return true;
  const v = String(m.vendor || '').toLowerCase(), id = String(m.id || '').toLowerCase();
  return allowed.some((a) => { a = String(a).toLowerCase(); return v === a || id.includes(a); });
}
/** 限定后的默认模型：推荐的均衡 > 便宜 > 质量，再看各厂商的同样顺序 */
function firstDefault(feat, vpicks) {
  for (const k of ['balanced', 'cheap', 'quality']) { const o = feat.find((x) => x.kind === k); if (o) return o.model.id; }
  for (const v of vpicks) for (const k of ['balanced', 'cheap', 'quality']) { const o = v.options.find((x) => x.kind === k); if (o) return o.model.id; }
  return null;
}
/** 积分提醒的文字：[标题(低), 说明(低，{0}=剩余积分), 标题(用完), 说明(用完), 去充值, 稍后] */
const BALANCE_TEXT = {
  'zh-Hans': ['积分低于 5 积分提醒！', '还剩 {0} 积分，充值后继续畅用～', '积分用完啦！', '充值后马上就能继续用', '去充值', '稍后'],
  'zh-Hant': ['積分低於 5 積分提醒！', '還剩 {0} 積分，儲值後繼續暢用～', '積分用完啦！', '儲值後馬上就能繼續用', '去儲值', '稍後'],
  en: ['Credits below 5!', '{0} credits left. Top up to keep going.', 'Out of credits!', 'Top up to keep going right away.', 'Top up', 'Later'],
  pt: ['Créditos abaixo de 5!', 'Restam {0} créditos. Recarregue para continuar.', 'Seus créditos acabaram!', 'Recarregue para continuar agora mesmo.', 'Recarregar', 'Depois'],
  es: ['¡Créditos por debajo de 5!', 'Te quedan {0} créditos. Recarga para seguir.', '¡Te quedaste sin créditos!', 'Recarga para seguir al instante.', 'Recargar', 'Luego'],
  fr: ['Crédits sous la barre des 5 !', 'Il reste {0} crédits. Rechargez pour continuer.', 'Plus de crédits !', 'Rechargez pour continuer tout de suite.', 'Recharger', 'Plus tard'],
  de: ['Guthaben unter 5!', 'Noch {0} Credits. Jetzt aufladen und weitermachen.', 'Guthaben aufgebraucht!', 'Aufladen und sofort weitermachen.', 'Aufladen', 'Später'],
  it: ['Crediti sotto 5!', 'Restano {0} crediti. Ricarica per continuare.', 'Crediti esauriti!', 'Ricarica per continuare subito.', 'Ricarica', 'Più tardi'],
  ja: ['クレジットが5を切りました！', '残り{0}クレジット。チャージして続けよう', 'クレジットがなくなりました！', 'チャージすればすぐ使えます', 'チャージ', 'あとで'],
  ko: ['크레딧이 5 미만이에요!', '{0} 크레딧 남았어요. 충전하고 계속 쓰세요', '크레딧을 다 썼어요!', '충전하면 바로 계속 쓸 수 있어요', '충전', '나중에'],
  ar: ['رصيدك أقل من 5!', 'تبقّى {0} من الرصيد. اشحن لتواصل.', 'نفد رصيدك!', 'اشحن لتواصل فورًا.', 'شحن', 'لاحقًا'],
};

/** 界面语言（如 pt-BR、zh-TW）→ 内置文字的语言键 */
function langKey(lang) {
  const l = lang || 'zh-Hans';
  if (/^zh/i.test(l)) return /Hant|TW|HK|MO/i.test(l) ? 'zh-Hant' : 'zh-Hans';
  return l.slice(0, 2).toLowerCase();
}

/** 积分提醒要显示的文字 { title, body, topup, later }，available 按该语言格式化 */
function balanceText(alert, lang) {
  const k = langKey(lang), t = BALANCE_TEXT[k] || BALANCE_TEXT.en;
  let n; try { n = Number(alert.available || 0).toLocaleString(k, { maximumFractionDigits: 1 }); } catch { n = String(Math.round((alert.available || 0) * 10) / 10); }
  return alert.kind === 'empty'
    ? { title: t[2], body: t[3], topup: t[4], later: t[5], badge: '0', rtl: k === 'ar' }
    : { title: t[0], body: t[1].replace('{0}', n), topup: t[4], later: t[5], badge: n, rtl: k === 'ar' };
}

/** 「推荐」角标在各语言里的写法（短，放得进按钮右上角） */
const RECOMMEND_LABEL = { 'zh-Hans': '推荐', 'zh-Hant': '推薦', en: 'Recommended', es: 'Recomendado', pt: 'Recomendado', fr: 'Recommandé', de: 'Empfohlen', it: 'Consigliato', ja: 'おすすめ', ko: '추천', ar: 'مُوصى به' };
const STEP_TITLE = { chat: '文本模型', translate: '翻译模型', sttFile: '语音识别', sttRealtime: '实时语音识别', omni: '语音大模型', tts: '朗读', voiceChat: '实时语音对话', image: '图片生成', video: '视频生成', videoRead: '读视频' };
/** 厂商短名：去掉括号里的说明（「豆包（火山方舟-语音）」→「豆包」） */
/** Anthropic 接口地址：预设是 https://api.anthropic.com（没有 /v1），补上 /v1；已经带 /v1 的不重复补（1.15.2） */
const anthropicURL = (base, p) => { const b = trimSlash(base); return b + (b.endsWith('/v1') ? '' : '/v1') + p; };
const shortVendor = (n) => String(n || '').split(/[（(]/)[0].trim();

function kindScore(m, k) {
  if (m.pick) return m.pick === k ? 1000 : -1000;
  const l = m.id.toLowerCase();
  const cheap = ['economy', 'lite', 'mini', 'nano', 'small'].some((x) => l.includes(x));
  const fast = ['flash', 'turbo', 'async', 'aura-1'].some((x) => l.includes(x));
  const strong = ['pro', 'max', 'large', 'ultra', 'plus', 'opus', 'v6', 'multi'].some((x) => l.includes(x));
  if (k === 'cheap') return (cheap ? 40 : 0) + (fast ? 20 : 0) - (strong ? 30 : 0);
  if (k === 'balanced') return (m.recommended ? 100 : 0) + (fast ? 20 : 0) - (cheap ? 10 : 0) - (strong ? 5 : 0);
  return (strong ? 40 : 0) - (cheap ? 30 : 0) - (fast ? 20 : 0);
}

/** 一家厂商里挑选项：先定均衡，再从剩下的挑质量、便宜；只有一个模型就只给均衡 */
function vendorOptions(models, n) {
  const best = (k, pool) => pool.filter((m) => !m.pick || m.pick === k).reduce((a, m) => (a === null || kindScore(m, k) > kindScore(a, k) ? m : a), null);
  let pool = models.slice();
  const chosen = {};
  for (const k of ['balanced', 'quality', 'cheap']) {
    if (Object.keys(chosen).length >= n) break;
    const m = best(k, pool);
    if (!m) continue;
    chosen[k] = m; pool = pool.filter((x) => x.id !== m.id);
  }
  return ['cheap', 'balanced', 'quality'].filter((k) => chosen[k]).map((k) => ({ kind: k, label: KIND_LABEL[k], model: chosen[k] }));
}

function picks(list, s, vendors = 3, options = 3) {
  const groups = [];
  for (const m of list) {
    let g = groups.find((x) => x.vendor === m.vendor);
    if (!g) { g = { vendor: m.vendor, vendorName: m.vendorName, models: [] }; groups.push(g); }
    g.models.push(m);
  }
  const pref = VENDOR_PREF[s] || [];
  const vscore = (g) => {
    const ranks = g.models.map((m) => m.rank).filter((r) => typeof r === 'number');
    if (ranks.length) return 10000 - Math.min(...ranks);
    const i = pref.indexOf(g.vendor);
    return (g.models.some((m) => m.recommended) ? 1000 : 0) + (i >= 0 ? 100 - i : 0);
  };
  return groups.map((g, i) => [g, i]).sort((a, b) => vscore(b[0]) - vscore(a[0]) || a[1] - b[1]).slice(0, vendors)
    .map(([g]) => ({ vendor: g.vendor, vendorName: g.vendorName, options: vendorOptions(g.models, options) }));
}

const isDeepSeek = (m) => m.toLowerCase().includes('deepseek');
function cleanText(s) { const i = s.indexOf('</think>'); return (i >= 0 ? s.slice(i + 8) : s).trim(); }
/** 各家 usage 统一成一种写法，没给的项是 0；video / audio 可用来确认模型真的读了附件 */
function chatUsage(u) {
  if (!u || typeof u !== 'object') return null;
  const i = u.prompt_tokens_details || u.input_tokens_details || {}, o = u.completion_tokens_details || u.output_tokens_details || {};
  const n = (...v) => Math.max(0, ...v.map((x) => Number(x) || 0));
  return { input: n(u.prompt_tokens, u.input_tokens), output: n(u.completion_tokens, u.output_tokens), cached: n(i.cached_tokens, u.cache_read_input_tokens),
    audio: n(i.audio_tokens), video: n(i.video_tokens), reasoning: n(o.reasoning_tokens) };
}

function message(j) {
  const out = cleanText(String((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''));
  if (!out) throw new KitError('empty', '模型没有返回内容');
  return out;
}

// <presets>（由 tools/embed-presets.py 从 presets.json 生成，勿手改）
const PRESETS = [{"id": "deepseek", "name": "DeepSeek", "base": "https://api.deepseek.com", "proto": "openai", "models": ["deepseek-flash", "deepseek-v4-pro"], "needsKey": true, "keyURL": "https://platform.deepseek.com/api_keys"}, {"id": "openai", "name": "OpenAI", "base": "https://api.openai.com/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://platform.openai.com/api-keys"}, {"id": "anthropic", "name": "Anthropic (Claude)", "base": "https://api.anthropic.com", "proto": "anthropic", "models": [], "needsKey": true, "keyURL": "https://console.anthropic.com/settings/keys"}, {"id": "google", "name": "Google Gemini", "base": "https://generativelanguage.googleapis.com/v1beta/openai", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://aistudio.google.com/apikey"}, {"id": "openrouter", "name": "OpenRouter", "base": "https://openrouter.ai/api/v1", "proto": "openai", "models": ["openrouter/free"], "needsKey": true, "keyURL": "https://openrouter.ai/keys"}, {"id": "moonshot", "name": "Kimi（月之暗面）", "base": "https://api.moonshot.cn/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://platform.moonshot.cn/console/api-keys"}, {"id": "moonshot-intl", "name": "Kimi (Moonshot AI, international)", "base": "https://api.moonshot.ai/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://platform.moonshot.ai/console/api-keys"}, {"id": "qwen", "name": "通义千问（阿里云百炼）", "base": "https://dashscope.aliyuncs.com/compatible-mode/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://bailian.console.aliyun.com/"}, {"id": "qwen-intl", "name": "Qwen (Alibaba Cloud, international)", "base": "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "doubao", "name": "豆包（火山方舟）", "base": "https://ark.cn-beijing.volces.com/api/v3", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://console.volcengine.com/ark"}, {"id": "zhipu", "name": "智谱 GLM", "base": "https://open.bigmodel.cn/api/paas/v4", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://open.bigmodel.cn/usercenter/apikeys"}, {"id": "minimax", "name": "MiniMax", "base": "https://api.minimaxi.com/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "siliconflow", "name": "硅基流动 SiliconFlow", "base": "https://api.siliconflow.cn/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://cloud.siliconflow.cn/account/ak"}, {"id": "groq", "name": "Groq", "base": "https://api.groq.com/openai/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://console.groq.com/keys"}, {"id": "mistral", "name": "Mistral", "base": "https://api.mistral.ai/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://console.mistral.ai/api-keys"}, {"id": "xai", "name": "xAI (Grok)", "base": "https://api.x.ai/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": "https://console.x.ai/"}, {"id": "together", "name": "Together AI", "base": "https://api.together.xyz/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "fireworks", "name": "Fireworks", "base": "https://api.fireworks.ai/inference/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "cerebras", "name": "Cerebras", "base": "https://api.cerebras.ai/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "nvidia", "name": "NVIDIA NIM", "base": "https://integrate.api.nvidia.com/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "huggingface", "name": "Hugging Face", "base": "https://router.huggingface.co/v1", "proto": "openai", "models": [], "needsKey": true, "keyURL": null}, {"id": "ollama", "name": "Ollama（本机）", "base": "http://localhost:11434/v1", "proto": "openai", "models": [], "needsKey": false, "keyURL": null}, {"id": "lmstudio", "name": "LM Studio（本机）", "base": "http://localhost:1234/v1", "proto": "openai", "models": [], "needsKey": false, "keyURL": null}];
// </presets>

const VERSION = '1.15.2';
const VARIANT = 'B';   // 形态字母：B = 网页版（Node / Electron / 浏览器），见 creaduck-cdk README 的版本号规则；比较版本只用 VERSION
module.exports = { VERSION, VARIANT, VOICE_CHAT_MODEL, STEP_TITLE, CreaDuckKit, KitError, SOLUTIONS, PRESETS, RECOMMEND_LABEL, BALANCE_TEXT, balanceText, langKey, fileKeyStore, electronKeyStore, memoryKeyStore, _rules: { fits, rank, picks, vendorAllowed } };

