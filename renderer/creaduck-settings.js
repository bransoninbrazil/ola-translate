// CreaDuckKit 1.13.0 设置页组件（浏览器 / Electron 渲染进程，无依赖）
// 统一排版：① CreaDuck 账号（最上，一键登录）② 版本 ③ 每一步一个分组，直接展开：
//           用哪个（CreaDuck / 其他服务商）→ 按厂商（最多 3 家，三列对齐）→ 全部模型
// 数据来自主进程 kit.snapshot({ plans, plan, selections })；每次打开设置先 kit.refresh()，以中转站实时目录为准。
//
// 用法：
//   CreaDuckSettings.render(el, snapshot, {
//     connect, cancel, topup, refresh, disconnect,          // 账号
//     openHub({ login }),                                     // 装了 CREADUCK-API（snapshot.hub 有值）时：打开它，主进程用 openCreaDuckAPI(shell, { login })
//     setPlan(planId),                                        // 换版本
//     select(planId, solution, selection),                   // 选模型 / 切换来源，selection = { source, model?, endpoint? }
//     custom: {                                               // 其他服务商（宿主保存地址、模型和 Key）
//       get(planId, solution) → { presetId, base, proto, model, hasKey } | null,
//       save(planId, solution, { presetId, base, proto, model, key? }),
//       fetchModels({ base, proto }, key?) → Promise<string[]>,
//     },
//   }, { t: (s) => s, waiting: false, userCode: '', error: '', recommendLabel: RECOMMEND_LABEL[界面语言] })
// 中转站推荐的模型（便宜 / 均衡 / 质量三个必推）在按钮右上角有「★ 推荐」角标；默认选中均衡，没有就便宜，再没有就质量。
(function (root) {
  'use strict';
  // 厂商名缩短：去掉括号里的补充和「语音」这类后缀，左侧标题列放得下
  const shortVendor = (n) => String(n || '').split(/[（(]/)[0].replace(/\s*(语音|Speech|Voice)$/i, '').trim() || n;
  const KINDS = ['cheap', 'balanced', 'quality'];

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }

  function seg(items, value, onPick) {
    return h('div', { class: 'cdk-seg' }, items.map(([v, label]) =>
      h('button', { class: v === value ? 'on' : '', onclick: () => onPick(v) }, label)));
  }

  function render(el, snap, on, opts = {}) {
    const t = opts.t || ((s) => s);
    el.classList.add('cdk');
    el.replaceChildren(account(snap, on, opts, t), plans(snap, on, t), ...snap.steps.map((st, i) => step(st, i, snap, on, t, opts)));
  }

  // 订阅状态（gitmefive 订阅；没订阅或老中转站不显示，1.13.0）
  function subRow(a, t) {
    const s = a && a.subscription;
    if (!s || !s.active) return null;
    const until = s.expiresAt ? `，${t('到期')} ${String(s.expiresAt).slice(0, 10)}` : '';
    return h('div', { class: 'cdk-note', style: 'padding:0 0 6px' }, `${t('订阅中')}${s.plan ? '：' + s.plan : ''}${until}`);
  }

  // ① 账号
  function account(snap, on, opts, t) {
    const rows = [];
    const hub = snap.hub;   // 装了 CREADUCK-API：登录由它管理，这里不再自己登录 / 断开
    const openHub = (login) => h('button', { class: 'cdk-btn' + (login ? ' primary' : ''), onclick: () => on.openHub && on.openHub({ login }) }, t('打开 CREADUCK-API'));
    if (hub && snap.connected && snap.account) {
      const a = snap.account;
      rows.push(h('div', { class: 'cdk-row' }, h('span', { class: 'grow' }, a.email || t('已连接 CreaDuck')),
        a.available !== null && a.available !== undefined ? h('span', { class: a.lowBalance ? 'cdk-warn' : '' }, `${t('可用积分')} ${Number(a.available).toFixed(2)}`) : null));
      if (subRow(a, t)) rows.push(subRow(a, t));
      rows.push(h('div', { class: 'cdk-row' }, h('button', { class: 'cdk-btn', onclick: on.topup }, t('充值')),
        h('button', { class: 'cdk-btn', onclick: on.refresh }, t('刷新')), h('span', { class: 'grow' }),
        hub.state === 'managed' ? h('span', { class: 'cdk-note', style: 'padding:0' }, t('由 CREADUCK-API 管理')) : null, openHub(false)));
      if (hub.state === 'needLogin') rows.push(h('div', { class: 'cdk-note cdk-warn' }, t('请在 CREADUCK-API 登录，登录后这里会自动同步')));
    } else if (hub) {
      rows.push(h('div', { class: 'cdk-note', style: 'padding-top:10px' }, t(hub.state === 'managed' ? '正在同步 CREADUCK-API 的账号…' : '登录由 CREADUCK-API 管理：在 CREADUCK-API 登录后，这里会自动同步，不用再登录一次。')));
      rows.push(h('div', { style: 'padding:4px 0 10px' }, openHub(true)));
      if (opts.error) rows.push(h('div', { class: 'cdk-note cdk-warn' }, opts.error));
    } else if (snap.connected && snap.account) {
      const a = snap.account;
      rows.push(h('div', { class: 'cdk-row' }, h('span', { class: 'grow' }, a.email || t('已连接 CreaDuck')),
        a.available !== null && a.available !== undefined ? h('span', { class: a.lowBalance ? 'cdk-warn' : '' }, `${t('可用积分')} ${Number(a.available).toFixed(2)}`) : null));
      if (subRow(a, t)) rows.push(subRow(a, t));
      rows.push(h('div', { class: 'cdk-row' }, h('button', { class: 'cdk-btn', onclick: on.topup }, t('充值')),
        h('button', { class: 'cdk-btn', onclick: on.refresh }, t('刷新')), h('span', { class: 'grow' }),
        h('button', { class: 'cdk-btn danger', onclick: on.disconnect }, t('断开'))));
    } else {
      rows.push(h('div', { class: 'cdk-note', style: 'padding-top:10px' }, t('登录一次 CreaDuck，所有厂商的模型都能用，积分统一充值，不用自己找 Key。')));
      if (opts.waiting) {
        rows.push(h('div', { class: 'cdk-row' }, h('span', { class: 'grow' }, t('请在浏览器里登录或注册，然后点「授权」…'), opts.userCode ? h('b', {}, ' ' + opts.userCode) : null),
          h('button', { class: 'cdk-btn', onclick: on.cancel }, t('取消'))));
      } else {
        rows.push(h('div', { style: 'padding:4px 0 10px' }, h('button', { class: 'cdk-btn primary', onclick: on.connect }, '⚡ ' + t('一键登录 CreaDuck'))));
        if (opts.error) rows.push(h('div', { class: 'cdk-note cdk-warn' }, opts.error));
      }
    }
    return h('div', {}, h('div', { class: 'cdk-h' }, t('CreaDuck 账号')), h('div', { class: 'cdk-card' }, rows));
  }

  // ② 版本
  function plans(snap, on, t) {
    if (snap.plans.length < 2) return h('div');
    const p = snap.plans.find((x) => x.id === snap.plan) || {};
    return h('div', {}, h('div', { class: 'cdk-h' }, t('版本')),
      h('div', { class: 'cdk-card' },
        h('div', { class: 'cdk-row' }, seg(snap.plans.map((x) => [x.id, x.name]), snap.plan, on.setPlan)),
        p.note ? h('div', { class: 'cdk-note' }, p.note) : null));
  }

  // ③ 一步
  function step(st, i, snap, on, t, opts) {
    const body = [];
    if (st.local) {
      body.push(h('div', { class: 'cdk-row' }, h('span', { class: 'lbl' }, t('使用')), st.local));
    } else {
      if (st.allowsCustom) {
        body.push(h('div', { class: 'cdk-row' }, h('span', { class: 'grow' }, t('用哪个')),
          seg([['creaduck', t('CreaDuck（推荐）')], ['custom', t('其他服务商')]], st.selection.source || 'creaduck',
            (src) => on.select(snap.plan, st.solution, { ...st.selection, source: src, endpoint: src === 'custom' ? (st.selection.endpoint || `${snap.plan}.${st.solution}`) : st.selection.endpoint }))));
      }
      if (st.selection.source === 'custom' && st.allowsCustom) body.push(...custom(st, snap, on, t));
      else body.push(...creaduck(st, snap, on, t, opts));
    }
    return h('div', {}, h('div', { class: 'cdk-h' }, h('span', { class: 'n' }, String(i + 1)), t(st.title)), h('div', { class: 'cdk-card' }, body));
  }

  function creaduck(st, snap, on, t, opts = {}) {
    if (!snap.connected) return [h('div', { class: 'cdk-row cdk-warn' }, t('先在上面登录 CreaDuck，就能选这里的模型。'))];
    if (!st.groups.length) return [h('div', { class: 'cdk-row cdk-warn' }, t('中转站暂时没有这一步能用的模型。'))];
    const pick = (id) => on.select(snap.plan, st.solution, { source: 'creaduck', model: id });
    const rec = new Set(st.recommended || []);
    const chip = (o) => o
      ? h('button', { class: 'cdk-chip' + (o.model.id === st.current ? ' on' : ''), title: o.model.description || o.model.id, onclick: () => pick(o.model.id) },
          h('span', { class: 'k ' + o.kind }, t(o.label)), h('span', { class: 'm' }, o.model.id),
          rec.has(o.model.id) ? h('span', { class: 'rec' }, '★ ' + (opts.recommendLabel || t('推荐'))) : null)
      : h('span', { class: 'cdk-chip cdk-gap', 'aria-hidden': 'true' });
    const rows = [];
    for (const v of st.vendors) rows.push(h('div', { class: 'cdk-row' }, h('span', { class: 'lbl', title: v.vendorName }, shortVendor(v.vendorName)), v.cells.map((o) => chip(o))));
    const sel = h('select', { onchange: (e) => pick(e.target.value) },
      st.groups.map((g) => h('optgroup', { label: g.vendorName }, g.models.map((id) => h('option', { value: id, selected: id === st.current }, id)))));
    rows.push(h('div', { class: 'cdk-row' }, h('span', { class: 'grow' }, t('全部模型')), sel));
    // 推荐理由：显示在所选模型下面；中转站没给说明就用档位说明
    const why = st.description || (st.reason ? t(st.reason) : '');
    if (why) rows.push(h('div', { class: 'cdk-note' }, why));
    return rows;
  }

  function custom(st, snap, on, t) {
    const c = (on.custom && on.custom.get(snap.plan, st.solution)) || { presetId: snap.presets[0] && snap.presets[0].id, base: snap.presets[0] && snap.presets[0].base, proto: 'openai', model: '' };
    const preset = (id) => snap.presets.find((p) => p.id === id);
    const base = h('input', { value: c.base || '', placeholder: 'https://…/v1' });
    const key = h('input', { type: 'password', placeholder: c.hasKey ? t('已保存，留空不改') : t('粘贴 API 密钥') });
    const model = h('input', { value: c.model || '', placeholder: t('模型 ID'), list: `cdk-m-${snap.plan}-${st.solution}` });
    const dl = h('datalist', { id: `cdk-m-${snap.plan}-${st.solution}` });
    const proto = h('select', {}, [['openai', 'OpenAI'], ['anthropic', 'Anthropic']].map(([v, l]) => h('option', { value: v, selected: (c.proto || 'openai') === v }, l)));
    const ps = h('select', { onchange: (e) => { const p = preset(e.target.value); if (p) { base.value = p.base; proto.value = p.proto; model.value = p.models[0] || ''; } } },
      snap.presets.map((p) => h('option', { value: p.id, selected: p.id === c.presetId }, p.name)), h('option', { value: 'custom', selected: c.presetId === 'custom' }, t('自定义')));
    const note = h('div', { class: 'cdk-note' }, st.solution === 'chat' || st.solution === 'translate' ? '' : t('需要服务商支持 OpenAI 格式的接口（识别用 /audio/transcriptions，语音大模型用 input_audio）。'));
    const save = () => on.custom.save(snap.plan, st.solution, { presetId: ps.value, base: base.value.trim(), proto: proto.value, model: model.value.trim(), key: key.value.trim() || undefined });
    const fetchBtn = h('button', { class: 'cdk-btn', onclick: async () => {
      fetchBtn.textContent = t('获取中…');
      try { const ids = await on.custom.fetchModels({ base: base.value.trim(), proto: proto.value }, key.value.trim() || undefined); dl.replaceChildren(...ids.map((id) => h('option', { value: id }))); fetchBtn.textContent = t('已获取 {0} 个').replace('{0}', ids.length); }
      catch (e) { fetchBtn.textContent = t('获取失败'); }
    } }, t('获取模型'));
    const kp = preset(ps.value);
    return [
      h('div', { class: 'cdk-row' }, h('span', { class: 'lbl' }, t('服务商')), ps, h('span', { class: 'grow' }), kp && kp.keyURL ? h('a', { href: kp.keyURL, target: '_blank' }, t('去哪拿密钥？')) : null),
      h('div', { class: 'cdk-row' }, h('span', { class: 'lbl' }, t('接口地址')), base, proto),
      h('div', { class: 'cdk-row' }, h('span', { class: 'lbl' }, t('API 密钥')), key),
      h('div', { class: 'cdk-row' }, h('span', { class: 'lbl' }, t('模型')), model, dl, fetchBtn),
      h('div', { class: 'cdk-row' }, h('span', { class: 'grow' }), h('button', { class: 'cdk-btn', style: 'background:var(--action);color:#fff', onclick: save }, t('保存'))),
      note.textContent ? note : null,
    ].filter(Boolean);
  }

  const api = { render };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CreaDuckSettings = api;
})(typeof window !== 'undefined' ? window : globalThis);
