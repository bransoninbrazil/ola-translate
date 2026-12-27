// Adslot 广告模块 1.2.1（Electron 渲染进程 / 网页）—— 每个 CreaDuck 联网软件出厂都装
// 规范见 creaduck-api/广告模块-规范.md；与 Swift 版 Adslot.swift 行为一致。
//
// 总开关是本机文件 ~/Library/Application Support/CreaDuck/ads.json（CREADUCK-API 从 /v1/apps 的 ads 字段原样写入）。
// 渲染进程读不到文件，由主进程的 adslot-main.js 读、盯，再转给本模块的 setConfig。
// 没有文件、读不出、或 enabled 不是 true：广告位全部隐藏（不占空间），不拉配置、不请求广告、不上报，一个请求都不发。
// 打开后才访问 ads.gitmefive.com，并且只有「全平台 + 本软件 + 本广告位」三层都开、用户不是订阅用户时才显示。
// 软件开着时文件被改成关：正在显示的广告立刻收起，停止请求和上报（没发出的事件留在本机，再次打开后补发，最多 7 天）。
//
// 接入（渲染进程，页面加载后）：
//   <script src="lib/adslot.js"></script>           // 必须挂在 window.CDAds 上，主进程靠它转开关
//   CDAds.init({
//     app: 'com.example.app', version: '1.0.0',
//     isSubscriber: () => window.creaduck?.account?.subscription?.active === true,   // 订阅用户完全免广告
//     isBusy: () => recording,                       // 正在录音 / 打字 / 演示时返回 true，不出弹窗
//     openExternal: (url) => window.creaduck?.openExternal(url),
//   });
//   CDAds.mount(document.querySelector('#ad-settings'), { id: 'settings.banner', kind: 'banner', size: 'small' });
// 主进程：require('./lib/adslot-main').attach(win.webContents)
//
// 页面里放广告位的地方只需要一个空 <div>，默认就是隐藏的：<div id="ad-settings" hidden></div>
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CDAds = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = '1.2.1';
  const DEFAULT_ENDPOINT = 'https://ads.gitmefive.com';

  // —— 广告位类型和显示尺寸（pt）。提交物料是 @2x 像素，见规范第 2 节 ——
  const KINDS = {
    banner: { sizes: { large: [728, 90], small: [468, 60], rect: [300, 250] }, def: 'large', closable: false },
    bottom_bar: { sizes: { std: [640, 56] }, def: 'std', closable: true },
    popup: { sizes: { landscape: [480, 320], portrait: [360, 480] }, def: 'landscape', closable: true },
    native: { sizes: { std: [0, 52], compact: [0, 22] }, def: 'std', closable: false },   // compact：桌面组件底部的一行小条
    splash: { sizes: { std: [1440, 900] }, def: 'std', closable: true, reserved: true }, // 预留，暂不做
  };

  // —— 写死的规则（后台改不了） ——
  const RULES = {
    popupStartupGuardMs: 60_000,     // 启动后 60 秒内不出弹窗
    loadTimeoutMs: 2_000,            // 加载超过 2 秒就不显示
    viewableRatio: 0.5,              // 一半面积可见
    viewableMs: 1_000,               // 连续 1 秒 → 有效曝光（计费）
    minClickMs: 300,                 // 显示不到 300 毫秒的点击不算
    flushMs: 30_000,                 // 每 30 秒上报一次
    queueMaxAgeMs: 7 * 86400_000,    // 断网时最多存 7 天
    queueMax: 500,
    configTtlMs: 6 * 3600_000,       // 配置每 6 小时拉一次
    defaultCaps: { banner: 0, native: 0, bottom_bar: 3, popup: 1, splash: 1 }, // 每天次数，0 = 不限
  };

  const S = {
    inited: false, opt: null, config: null, configAt: 0, startedAt: 0,
    sw: null,          // 总开关：ads.json 的内容（主进程转来）；null = 没有文件 = 关
    gen: 0,            // 每次开关变化 +1，丢掉开关变化前发出的配置请求结果
    cfgPromise: null,  // 正在拉的配置（多个广告位同时要配置时只拉一次）
    queue: [], slots: new Map(), dismissed: new Set(), timer: null,
  };

  // ———————————————————— 工具 ————————————————————
  const now = () => (S.opt && S.opt.now ? S.opt.now() : Date.now());
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const storage = () => (S.opt && S.opt.storage) || (typeof localStorage !== 'undefined' ? localStorage : memStore());
  let _mem; function memStore() { if (!_mem) { const m = new Map(); _mem = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; } return _mem; }
  const key = (k) => `cdads:${S.opt.app}:${k}`;
  function load(k, d) { try { const v = storage().getItem(key(k)); return v == null ? d : JSON.parse(v); } catch { return d; } }
  function save(k, v) { try { storage().setItem(key(k), JSON.stringify(v)); } catch {} }
  function rid() {
    const c = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : null;
    return c || 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, (ch) => { const r = (Math.random() * 16) | 0; return (ch === 'x' ? r : (r & 3) | 8).toString(16); });
  }
  const http = () => (S.opt && S.opt.fetch) || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);

  // 匿名设备 ID：第一次运行随机生成，不用硬件序列号；可重置
  function deviceId() {
    const k = key('device');                 // 每个软件各用各的 ID，不能跨软件认出同一台设备
    let id = null; try { id = storage().getItem(k); } catch {}
    if (!id) { id = rid(); try { storage().setItem(k, id); } catch {} }
    return id;
  }
  function resetDeviceId() { try { storage().removeItem(key('device')); } catch {} return deviceId(); }

  // ———————————————————— 开关 ————————————————————
  // 总开关 ads.json：{ "schema": 1, "enabled": true, "endpoint"?: "https://ads.gitmefive.com" }
  //   也可以直接带下面的 apps / app，这时不再拉 /v1/config。
  // 广告位配置（ads.gitmefive.com /v1/config）：
  //   { enabled: true, apps: { "<bundle id>": { enabled: true, slots: { "<slot id>": { enabled: true, cap?: 3 } } } } }
  // 或已按本软件裁好的：{ enabled: true, app: { enabled, slots } }
  const gate = () => !!(S.sw && S.sw.enabled === true);
  const inline = () => (S.sw && (S.sw.apps || S.sw.app) ? S.sw : null);

  /** 只接受 https 的 gitmefive.com 及其子域名，返回 origin；其他一律 null */
  function validEndpoint(u) {
    if (typeof u !== 'string' || typeof URL === 'undefined') return null;
    try {
      const x = new URL(u);
      if (x.protocol !== 'https:' || x.username || x.password || x.port) return null;
      const h = x.hostname.toLowerCase();
      return h === 'gitmefive.com' || h.endsWith('.gitmefive.com') ? x.origin : null;
    } catch { return null; }
  }
  function appCfg(cfg) { if (!cfg) return null; return cfg.app || (cfg.apps || {})[S.opt.app] || null; }

  function slotCfg(slotId) { const a = appCfg(S.config); return a && a.slots ? a.slots[slotId] || null : null; }

  /** 这个广告位此刻能不能出广告。返回 [true] 或 [false, 原因]。 */
  function canShow(slotId, kind) {
    if (!S.inited) return [false, 'not_inited'];
    if (!KINDS[kind]) return [false, 'bad_kind'];
    if (!gate()) return [false, 'global_off'];
    const cfg = S.config;
    if (!cfg || cfg.enabled !== true) return [false, 'global_off'];
    const a = appCfg(cfg);
    if (!a || a.enabled !== true) return [false, 'app_off'];
    const sc = slotCfg(slotId);
    if (!sc || sc.enabled !== true) return [false, 'slot_off'];
    if (KINDS[kind].reserved && sc.allowReserved !== true) return [false, 'reserved'];
    try { if (S.opt.isSubscriber && S.opt.isSubscriber()) return [false, 'subscriber']; } catch { return [false, 'subscriber_unknown']; }
    if (S.dismissed.has(slotId)) return [false, 'dismissed_this_run'];
    if (kind === 'popup' || kind === 'splash') {
      if (kind === 'popup' && now() - S.startedAt < RULES.popupStartupGuardMs) return [false, 'startup_guard'];
      try { if (S.opt.isBusy && S.opt.isBusy()) return [false, 'busy']; } catch {}
      if (load('closed:' + slotId, null) === today()) return [false, 'closed_today'];
    }
    const cap = sc.cap != null ? sc.cap : RULES.defaultCaps[kind];
    if (cap > 0) {
      const c = load('cap:' + slotId, { d: '', n: 0 });
      if (c.d === today() && c.n >= cap) return [false, 'cap'];
    }
    return [true];
  }

  function countShow(slotId) {
    const c = load('cap:' + slotId, { d: '', n: 0 });
    save('cap:' + slotId, c.d === today() ? { d: c.d, n: c.n + 1 } : { d: today(), n: 1 });
  }

  // ———————————————————— 网络 ————————————————————
  const endpoint = () => validEndpoint(S.sw && S.sw.endpoint) || validEndpoint(S.opt && S.opt.endpoint) || DEFAULT_ENDPOINT;
  /** 图片、视频必须来自广告平台本身（和 endpoint 同源），这样软件的 CSP 只要放行这一个域名 */
  const fromPlatform = (u) => { try { return new URL(u).origin === endpoint(); } catch { return false; } };

  async function refreshConfig(force) {
    if (!S.inited || !gate()) { S.config = null; return null; }        // 关着：一个请求都不发
    const inl = inline();
    if (inl) { S.config = inl; S.configAt = now(); return S.config; }
    if (!force && S.config && now() - S.configAt < RULES.configTtlMs) return S.config;
    if (S.cfgPromise) return S.cfgPromise;
    const f = http();
    if (!f) { S.config = null; return null; }
    const gen = S.gen;
    S.cfgPromise = (async () => {
      let c = null;
      try {
        const r = await f(`${endpoint()}/v1/config?app=${encodeURIComponent(S.opt.app)}&v=${encodeURIComponent(S.opt.version || '')}&sdk=${VERSION}`, { method: 'GET' });
        c = r.ok ? await r.json() : null;                   // 拉不到 → 当作关
      } catch {}
      if (gen === S.gen && gate()) { S.config = c; S.configAt = now(); }
      return S.config;
    })().finally(() => { if (S.gen === gen) S.cfgPromise = null; });
    return S.cfgPromise;
  }

  async function requestAd(slotId, kind, size) {
    if (!gate()) return null;
    const f = http(); if (!f) return null;
    const body = { app: S.opt.app, app_version: S.opt.version || '', sdk: VERSION, slot: slotId, kind, size,
                   device_id: deviceId(), lang: (typeof navigator !== 'undefined' && navigator.language) || '', os: osName() };
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = setTimeout(() => ctl && ctl.abort(), RULES.loadTimeoutMs);
    try {
      const r = await f(`${endpoint()}/v1/ad/request`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...sign() }, body: JSON.stringify(body), signal: ctl && ctl.signal });
      if (!r.ok || r.status === 204) return null;
      const ad = await r.json();
      if (!ad || !ad.token || !(ad.image || ad.video || ad.title)) return null;
      if ((ad.image && !fromPlatform(ad.image)) || (ad.video && !fromPlatform(ad.video))) return null;   // 素材不是平台给的：不显示
      return gate() ? ad : null;
    } catch { return null; } finally { clearTimeout(t); }
  }

  function osName() { try { return typeof process !== 'undefined' ? `${process.platform} ${process.getSystemVersion ? process.getSystemVersion() : ''}`.trim() : ''; } catch { return ''; } }
  function sign() { try { return S.opt.sign ? S.opt.sign() || {} : {}; } catch { return {}; } }  // 宿主可带 Charter 指纹签名

  // ———————————————————— 监测 ————————————————————
  function track(token, event, extra) {
    const e = Object.assign({ token, event, ts: now(), app: S.opt.app, app_version: S.opt.version || '', device_id: deviceId() }, extra || {});
    S.queue.push(e);
    if (S.queue.length > RULES.queueMax) S.queue.splice(0, S.queue.length - RULES.queueMax);
    save('queue', S.queue);
    if (S.opt.onEvent) try { S.opt.onEvent(e); } catch {}
    return e;
  }

  async function flush() {
    if (!S.queue.length) return true;
    if (!gate()) return false;                                // 关着不上报，事件留在本机，再打开后补发
    const cutoff = now() - RULES.queueMaxAgeMs;
    const batch = S.queue.filter((e) => e.ts >= cutoff);
    const f = http(); if (!f) return false;
    try {
      const r = await f(`${endpoint()}/v1/ad/events`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...sign() }, body: JSON.stringify({ events: batch }), keepalive: true });
      if (!r.ok) return false;
      const sent = new Set(batch);
      S.queue = S.queue.filter((e) => !sent.has(e) && e.ts >= cutoff);
      save('queue', S.queue);
      return true;
    } catch { return false; }
  }

  /**
   * 一次展示的计时器（和界面无关，Swift 版同一套逻辑）。
   * 宿主 / 界面层在可见比例或前台状态变化时调用 visible(ratio, foreground)。
   */
  function Impression(slotId, kind, ad) {
    const shownAt = now();
    let viewStart = null, viewable = false, closed = false, clicked = false, maxRatio = 0, timer = null;
    track(ad.token, 'impression', { slot: slotId, kind });
    const fire = () => { if (closed || viewable) return; viewable = true; track(ad.token, 'viewable', { slot: slotId, kind, visible_ratio: maxRatio }); };
    return {
      get viewable() { return viewable; },
      visible(ratio, foreground) {
        if (closed || viewable) return;
        maxRatio = Math.max(maxRatio, ratio);
        const ok = ratio >= RULES.viewableRatio && foreground !== false;
        if (ok && viewStart == null) {
          viewStart = now();
          timer = setTimeout(() => { if (viewStart != null && now() - viewStart >= RULES.viewableMs) fire(); }, RULES.viewableMs + 20);
        } else if (!ok && viewStart != null) {
          if (now() - viewStart >= RULES.viewableMs) fire();
          viewStart = null; clearTimeout(timer);
        }
      },
      tick() { if (viewStart != null && now() - viewStart >= RULES.viewableMs) fire(); },
      click() {
        if (closed || clicked) return false;
        if (now() - shownAt < RULES.minClickMs) return false;
        clicked = true; track(ad.token, 'click', { slot: slotId, kind, dwell_ms: now() - shownAt });
        return true;
      },
      close(reason) {
        if (closed) return; this.tick(); closed = true; clearTimeout(timer);
        track(ad.token, 'close', { slot: slotId, kind, dwell_ms: now() - shownAt, close_reason: reason || 'unknown', visible_ratio: maxRatio });
      },
      video(progress) { track(ad.token, 'video', { slot: slotId, kind, progress }); },
    };
  }

  // ———————————————————— 界面（DOM） ————————————————————
  const CSS = `
.cdads{position:relative;box-sizing:border-box;overflow:hidden;font:12px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}
.cdads img,.cdads video{display:block;width:100%;height:100%;object-fit:cover;cursor:pointer}
.cdads-label{position:absolute;left:4px;top:4px;padding:1px 5px;border-radius:4px;background:rgba(0,0,0,.45);color:#fff;font-size:10px;line-height:14px;pointer-events:none}
.cdads-x{position:absolute;right:4px;top:4px;width:24px;height:24px;border:0;border-radius:12px;background:rgba(0,0,0,.45);color:#fff;font-size:14px;line-height:24px;cursor:pointer;padding:0}
.cdads-bottom{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:center;z-index:2147483000;pointer-events:none}
.cdads-bottom>.cdads{pointer-events:auto;border-radius:8px 8px 0 0;box-shadow:0 -2px 12px rgba(0,0,0,.12)}
.cdads-mask{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:2147483001}
.cdads-mask>.cdads{border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.3)}
.cdads-native{display:flex;align-items:center;gap:10px;padding:6px 8px;cursor:pointer}
.cdads-native img{width:40px;height:40px;border-radius:9px;flex:none}
.cdads-native b{display:block;font-size:13px}.cdads-native span{opacity:.65}
.cdads-native.cdads-compact{padding:2px 6px;gap:6px;font-size:11px}.cdads-native.cdads-compact img{width:18px;height:18px;border-radius:4px}.cdads-native.cdads-compact b{display:inline;font-size:11px}.cdads-native.cdads-compact span{display:none}
.cdads-native .cdads-label{position:static;margin-left:auto;background:rgba(127,127,127,.25);color:inherit}`;
  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById('cdads-css')) return;
    const s = document.createElement('style'); s.id = 'cdads-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  function hide(el) { if (el) { el.hidden = true; el.style.display = 'none'; el.innerHTML = ''; } }
  function openUrl(url) {
    if (!/^https:\/\//i.test(url || '')) return;           // 落地页必须 https，只在默认浏览器打开
    if (S.opt.openExternal) S.opt.openExternal(url); else if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener');
  }
  const foreground = () => typeof document === 'undefined' || (document.visibilityState !== 'hidden' && (!document.hasFocus || document.hasFocus()));

  function loadMedia(ad) {
    return new Promise((resolve) => {
      if (!ad.image && !ad.video) return resolve(null);
      const isVideo = !!ad.video;
      const m = document.createElement(isVideo ? 'video' : 'img');
      const t = setTimeout(() => resolve(null), RULES.loadTimeoutMs);
      const ok = () => { clearTimeout(t); resolve(m); };
      if (isVideo) { Object.assign(m, { muted: true, autoplay: true, playsInline: true, poster: ad.image || '' }); m.oncanplay = ok; m.onerror = () => resolve(null); m.src = ad.video; }
      else { m.onload = ok; m.onerror = () => resolve(null); m.alt = ad.title || '广告'; m.src = ad.image; }
    });
  }

  async function render(handle) {
    if (handle.current) return handle.current;
    if (handle.loading) return handle.loading;          // 防止同时触发两次，出两个广告
    handle.loading = doRender(handle).finally(() => { handle.loading = null; });
    return handle.loading;
  }

  async function doRender(handle) {
    const { el, id, kind, size } = handle;
    const [ok, why] = canShow(id, kind);
    if (!ok) {
      hide(el);
      // 弹窗在启动 60 秒保护期里被挡住：保护期过后自动再试一次
      if (why === 'startup_guard' && !handle.retry) {
        handle.retry = setTimeout(() => { handle.retry = null; if (S.slots.get(id) === handle) render(handle); }, RULES.popupStartupGuardMs - (now() - S.startedAt) + 1000);
        if (handle.retry && handle.retry.unref) handle.retry.unref();
      }
      return null;
    }
    const ad = await requestAd(id, kind, size);
    if (!ad || !canShow(id, kind)[0] || S.slots.get(id) !== handle) { hide(el); return null; }
    injectCss();
    const [w, h] = KINDS[kind].sizes[size];
    const box = document.createElement('div');
    box.className = 'cdads cdads-' + kind;
    let media = null;
    if (kind === 'native') {
      box.classList.add('cdads-native'); if (size === 'compact') box.classList.add('cdads-compact');
      box.style.height = (size === 'compact' ? 22 : 52) + 'px'; box.style.boxSizing = 'border-box';
      const icon = ad.image ? await loadMedia(ad) : null;
      if (icon) box.appendChild(icon);
      const txt = document.createElement('div');
      const b = document.createElement('b'); b.textContent = (ad.title || '').slice(0, 32);
      const sp = document.createElement('span'); sp.textContent = (ad.desc || '').slice(0, 60);
      txt.append(b, sp); box.appendChild(txt);
    } else {
      media = await loadMedia(ad);
      if (!media) { hide(el); return null; }
      box.style.width = w + 'px'; box.style.maxWidth = '100%'; box.style.height = h + 'px';
      box.appendChild(media);
    }
    if (!canShow(id, kind)[0] || S.slots.get(id) !== handle) { hide(el); return null; }   // 加载素材期间被关掉了
    const label = document.createElement('div'); label.className = 'cdads-label'; label.textContent = '广告'; box.appendChild(label);

    const imp = Impression(id, kind, ad);
    countShow(id);
    let host = el, wrapper = null;
    const teardown = (reason) => {
      imp.close(reason); io && io.disconnect(); clearInterval(poll);
      if (wrapper) wrapper.remove(); else hide(el);
      handle.current = null;
    };
    if (KINDS[kind].closable) {
      const x = document.createElement('button'); x.className = 'cdads-x'; x.textContent = '✕'; x.title = '关闭广告'; x.setAttribute('aria-label', '关闭广告');
      x.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (kind === 'popup' || kind === 'splash') save('closed:' + id, today());
        else S.dismissed.add(id);
        teardown('close_button');
      });
      box.appendChild(x);
    }
    (media || box).addEventListener('click', () => { if (imp.click()) openUrl(ad.url); });
    if (media && media.tagName === 'VIDEO') {
      const marks = [25, 50, 75, 100]; let i = 0;
      media.addEventListener('playing', () => imp.video(0), { once: true });
      media.addEventListener('timeupdate', () => { const p = media.duration ? (media.currentTime / media.duration) * 100 : 0; while (i < marks.length && p >= marks[i] - 0.5) imp.video(marks[i++]); });
      media.addEventListener('volumechange', () => { if (!media.muted) imp.video('unmute'); });
    }

    if (kind === 'bottom_bar') { wrapper = document.createElement('div'); wrapper.className = 'cdads-bottom'; wrapper.appendChild(box); document.body.appendChild(wrapper); }
    else if (kind === 'popup' || kind === 'splash') { wrapper = document.createElement('div'); wrapper.className = 'cdads-mask'; wrapper.appendChild(box); document.body.appendChild(wrapper); }
    else { host.innerHTML = ''; host.appendChild(box); host.hidden = false; host.style.display = ''; }

    let ratio = 0, io = null;
    if (typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((es) => { for (const e of es) { ratio = e.intersectionRatio; imp.visible(ratio, foreground()); } }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
      io.observe(box);
    } else { ratio = 1; imp.visible(1, foreground()); }
    const poll = setInterval(() => { imp.visible(ratio, foreground()); imp.tick(); }, 250);
    handle.current = { ad, imp, teardown };
    return handle.current;
  }

  // ———————————————————— 对外接口 ————————————————————
  function init(opt) {
    if (!opt || !opt.app) throw new Error('CDAds.init 需要 app（软件 bundle id）');
    S.opt = Object.assign({}, opt);                        // 旧的 remote 参数已不用：只看 ads.json
    S.startedAt = now();
    S.queue = load('queue', []);
    if (opt.config !== undefined) S.sw = opt.config;       // 宿主直接给开关（测试、或宿主自己读了文件）
    else if (S.sw == null && typeof window !== 'undefined' && window.__cdadsAds) S.sw = window.__cdadsAds;   // 主进程在 init 之前就送到了
    S.config = null; S.configAt = 0; S.gen++; S.cfgPromise = null;
    S.inited = true;
    if (typeof window !== 'undefined' && window.addEventListener && !S.unloadHooked) {
      S.unloadHooked = true;
      window.addEventListener('beforeunload', () => { for (const h of S.slots.values()) h.current && h.current.teardown('app_quit'); if (S.queue.length) flush(); });
    }
    clearInterval(S.timer);
    S.timer = setInterval(() => {
      if (!gate()) return;
      if (S.queue.length) flush();
      if (!inline() && now() - S.configAt >= RULES.configTtlMs) refreshConfig(true).then(refresh);   // 长期开着的软件每 6 小时更新一次广告位配置
    }, RULES.flushMs);
    if (S.timer && S.timer.unref) S.timer.unref();
    if (!gate()) return Promise.resolve(null);
    return refreshConfig(true).then((c) => { if (S.queue.length) flush(); return c; });   // 上次没发出的事件（含退出前的）在这里补发
  }

  /** 放一个广告位。el 为空（弹窗、底部横幅）时也可以。开关关着时 el 被隐藏，不占空间。 */
  function mount(el, { id, kind, size } = {}) {
    if (!S.inited) throw new Error('先调用 CDAds.init');
    if (!KINDS[kind]) throw new Error('未知广告位类型：' + kind);
    const sz = size && KINDS[kind].sizes[size] ? size : KINDS[kind].def;
    hide(el);
    const handle = { el, id, kind, size: sz, current: null };
    S.slots.set(id, handle);
    const go = async () => { await refreshConfig(false); return render(handle); };
    handle.ready = go();
    handle.refresh = () => { if (handle.current) return Promise.resolve(handle.current); return render(handle); };
    handle.unmount = (reason) => { clearTimeout(handle.retry); if (handle.current) handle.current.teardown(reason || 'page_leave'); S.slots.delete(id); };
    return handle;
  }

  /**
   * 总开关变了时调用（主进程 adslot-main.js 读到 ads.json 后自动调用）。传 ads.json 的内容，没有文件传 null。
   * 关：正在显示的广告立刻收起，停止请求和上报。开：拉 /v1/config，补发积压的事件，各广告位重新判断。
   */
  function setConfig(sw) {
    S.sw = sw && typeof sw === 'object' && !Array.isArray(sw) ? sw : null;
    S.gen++; S.config = null; S.configAt = 0; S.cfgPromise = null;
    if (!S.inited) return Promise.resolve();
    if (!gate()) {
      for (const h of S.slots.values()) { clearTimeout(h.retry); h.retry = null; if (h.current) h.current.teardown('disabled'); else hide(h.el); }
      return Promise.resolve();
    }
    return refreshConfig(true).then(() => { if (S.queue.length) flush(); return refresh(); });
  }

  /** 订阅状态、登录状态变了，或页面重新显示时调一下：不该显示的立刻收起，该显示的重新判断 */
  function refresh() {
    const jobs = [];
    for (const h of S.slots.values()) {
      if (h.current && !canShow(h.id, h.kind)[0]) h.current.teardown('disabled');
      else if (!h.current) jobs.push(render(h));
    }
    return Promise.all(jobs);
  }

  return {
    VERSION, KINDS, RULES, FILE_HINT: '~/Library/Application Support/CreaDuck/ads.json', validEndpoint, init, mount, setConfig, refresh, refreshConfig, canShow, flush, deviceId, resetDeviceId,
    _internal: { Impression, track, state: S, countShow },
  };
});
