// Charter 模块 1.2.3B（出厂章程）—— 每个 CreaDuck / gitmefive 软件出厂都装
// 负责：许可、署名、开源可修改程度，以及每款软件出厂要带的法律文件和首次打开的同意。
// 规则写死在本文件里，和 Swift 版 Charter.swift 一致（tests/charter-test.js 会对照两边的设置）。
// 规范见 creaduck-api/出厂前模块-规范.md
//
// 出厂前（打包脚本里跑，不通过就停）：
//   node charter.js check  charter.json [项目根目录] [--against 上一版charter.json] [--legal legal/网页版] [--cdk CDK的creaduck-ai.js]
//        （AI 检查交给 CDK：读项目根目录的 creaduck-ai.json，调用 CDK 的 creaduck-ai.js check()）
//   node charter.js notice charter.json > NOTICE                       # 按章程生成 NOTICE
//   node charter.js legal  charter.json legal/网页版 Resources/legal   # 把要带的法律文件复制进软件包
//   node charter.js sha    charter.json                                # 指纹，写进 Info.plist 的 CreaDuckCharterSHA256
// 运行时（Electron 主进程）：
//   const charter = require('./lib/charter');
//   app.whenReady().then(() => charter.adopt({ app, dialog, shell, BrowserWindow, file: path.join(process.resourcesPath, 'charter.json'),
//       legalDir: path.join(process.resourcesPath, 'legal'), expectedSha256: require('./package.json').charterSha256 }));
//   // legal/ 要放在 asar 外面（electron-builder 的 extraResources），浏览器读不了 asar 里的文件
//   // 「关于」菜单：{ label: '关于', click: (item, win) => charter.showAbout(win) }
//   // 1.1.3：首次同意用 Charter 自己的小窗口，只有点了「同意并开始」才算；不要改回系统弹窗。
//   // 系统弹窗被中止时返回 0（Olá 实测会没人点就返回 0），所以剩下的系统弹窗（被改动提示、关于）0 号按钮都放无害的选项。
//   // adopt 要在软件自己的窗口建好之前 await，同意窗口关掉时不会触发 window-all-closed。
//   // 给 Adslot / CDK 的请求头：adslot.init({ ..., sign: charter.headers })
// electron-builder：mac.extendInfo 加 "CreaDuckCharter": "1.2.3"、"CreaDuckCharterVariant": "B"；charter.json、NOTICE、LICENSE、legal/ 用 extraResources 放在 asar 外面
//   （charter.json 要在 Contents/Resources/charter.json，商城上架时从这里取来算指纹；app.id、app.version 要和上传时填的一致）。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const VERSION = '1.2.3';
const VARIANT = 'B';                // 形态：A = Mac 原生版（swift/），B = 网页版（js/）

// ═══════════════ 设置：署名和法律文件只改这一处（Swift 版同名常量必须一致，自测会对照） ═══════════════
const SIGNATURE = {
  owner: 'gitmefive',                 // 原创软件的「原作者」、所有软件的「CD 版开发者」统一写这个
  site: 'gitmefive.com',              // 署名里显示的网址
  url: 'https://gitmefive.com',       // 「关于」窗口和 NOTICE 里的链接
  original: 'Original work by {owner} · {site}',                              // 原创软件的固定署名
  port: 'Based on {project} by {author} · CD edition by {owner} · {site}',    // 搬运软件的固定署名
};
const LEGAL = {
  version: '内测版 0.1',                    // 法律文件版本；改了以后所有软件下次打开会重新请用户同意
  base: 'https://gitmefive.com/legal/',     // 网页版的地址（待定）；软件包里带了本地副本时优先打开本地
  // 每款软件必带：用户服务协议（即软件的使用许可）、隐私政策、软件权限与数据说明、许可与署名说明
  required: ['terms', 'privacy', 'software', 'license'],
  docs: {
    terms: '用户服务协议', privacy: '隐私政策', software: '软件权限与数据说明', 'ai-policy': 'AI 使用规范',
    refund: '付费与退款规则', content: '内容与评价规则', creachat: 'CreaChat 专项条款', license: '许可与署名说明',
  },
  // 软件第一次打开时的确认文案（法律文件《页面确认文案》第 6 条）
  firstRun: '需要 AI 处理的内容会发送给你选择的模型厂商。其他设置和记录只存在这台电脑上。',
  recording: '请先告诉在场的人正在录音和转写。',
};
// 服务器比对：软件不自己联网，读 CREADUCK-API 写在本机的 updates.json（和更新提示同一份文件）。格式见 README「服务器比对」
const VERIFY = {
  schema: 1,
  file: 'updates.json',        // 在 ~/Library/Application Support/CreaDuck/ 下
  recheckHours: 6,             // 软件开着时隔多久再读一次
};
function fill(t, v) { return t.replace(/\{(\w+)\}/g, (_, k) => (v[k] != null ? v[k] : SIGNATURE[k] != null ? SIGNATURE[k] : '')); }

// ═══════════════ 写死的规则（改这里 = 发新版 Charter，两端同步改） ═══════════════

/** 开源可修改程度，从低到高 */
const OPENNESS = {
  closed:           '不公开源码：只能使用，不能看、改、转发',
  'source-visible': '源码可看：可以阅读学习，不能修改、不能转发',
  'modify-private': '可改自用：可以修改给自己用，不能转发原版或改版',
  open:             '彻底开源：按开源协议修改和转发，改版须改名、保留署名',
};
const OPENNESS_ORDER = ['closed', 'source-visible', 'modify-private', 'open'];

/** 平台认可的开源协议。kind：permissive 宽松 / weak 文件级传染 / copyleft 整体传染 */
const LICENSES = {
  'MIT':          { kind: 'permissive', name: 'MIT 许可证' },
  'Apache-2.0':   { kind: 'permissive', name: 'Apache 2.0', notice: true },
  'BSD-2-Clause': { kind: 'permissive', name: 'BSD 2 条款' },
  'BSD-3-Clause': { kind: 'permissive', name: 'BSD 3 条款' },
  'ISC':          { kind: 'permissive', name: 'ISC 许可证' },
  'Zlib':         { kind: 'permissive', name: 'zlib 许可证' },
  'MPL-2.0':      { kind: 'weak',       name: 'Mozilla 2.0' },
  'LGPL-3.0':     { kind: 'weak',       name: 'LGPL 3.0' },
  'GPL-3.0':      { kind: 'copyleft',   name: 'GPL 3.0' },
  'AGPL-3.0':     { kind: 'copyleft',   name: 'AGPL 3.0' },
};
/** 免费开源软件的默认协议（创作者没选时） */
const DEFAULT_OPEN_LICENSE = 'MIT';
/** gitmefive 自家原创软件：AGPL + 第 7 条署名附加条款 + 另售商业授权（2026-12-16 定） */
const HOUSE_LICENSE = 'AGPL-3.0';
/** 不开源软件的许可 = 平台《用户服务协议》 */
const EULA = 'LicenseRef-CreaDuck-EULA-1.0';
/** 三方谈成的商业授权登记编号格式 */
const COMMERCIAL_ID = /^GM-CL-\d{4}-\d{3,}$/;
/** 禁止商用的上游协议：不能收费，只能谈商业授权 */
const NONCOMMERCIAL = ['CC-BY-NC-4.0', 'CC-BY-NC-SA-4.0', 'PolyForm-Noncommercial-1.0.0', 'LicenseRef-Commons-Clause'];

/** 商标：任何开源协议都不授权使用，改版必须换名字和图标 */
const TRADEMARKS = ['CreaDuck', 'Creaduck-API', 'CREADUCK-API', 'gitmefive'];
// 平台自己的客户端可以用平台的名字：只认这个软件标识，而且原作者和 CD 版开发者都是 gitmefive
const PLATFORM_APP = { id: 'com.creaduck.api', name: 'CREADUCK-API' };
/** 出厂必带的模块（商城版不许删；开源改版能删，但删了拿不到平台服务） */
const PROTECTED = ['CDK', 'Induction', 'Charter', 'Adslot'];
const DISTRIBUTOR = 'gitmefive';

/** 平台附加要求。按上游协议决定哪几条能加（有冲突以原作者为准） */
const TERMS = {
  attribution: '改版必须原样保留「原作者」「CD 版开发者」署名和项目链接，只能追加「修改者」',
  mark_changes: '改版必须标明是改过的版本，不得冒充原版',
  trademark: '不授权使用 gitmefive / CreaDuck 名字和图标，改版转发须换名字和图标',
  store_only: '官方安装包只从 gitmefive 商城和 CREADUCK-API 下载和更新',
  no_redistribute: '不得转发安装包',
  launch_guard: '删改章程或出厂模块后软件不能启动',
};

// ═══════════════ 推导 ═══════════════

function spdxBase(id) { return String(id || '').replace(/-(only|or-later)$/, '').replace(/\+$/, ''); }
/** 平台自己的客户端：软件标识、名字都对上，原作者和 CD 版开发者都是 gitmefive */
function isPlatformApp(c) {
  const R = roles(c || {});
  return !!(c && c.app && c.app.id === PLATFORM_APP.id && c.app.name === PLATFORM_APP.name
    && R.original_author === SIGNATURE.owner && R.cd_developer === SIGNATURE.owner);
}
function lic(id) { return LICENSES[spdxBase(id)]; }
const https = (v) => /^https:\/\//.test(v || '');

/** 渠道：gitmefive（自研 / Deploy / Bounty 生成）或 creator（外部创作者上传自己的原创） */
function channel(c) { return c.channel === 'creator' ? 'creator' : 'gitmefive'; }

/** 这份章程下哪些平台附加要求生效 */
function terms(c) {
  const up = c.upstream;
  const ul = up && lic(up.license);
  const licensed = COMMERCIAL_ID.test(c.commercial_license || '');
  const kind = licensed ? 'licensed' : !up ? 'own' : ul ? ul.kind : 'unknown';
  const t = ['attribution', 'mark_changes', 'trademark'];            // AGPL/GPL 第 7 条也允许的三条，任何情况都有
  if (kind === 'copyleft') return t;                                // 整体传染：只能加这三条
  if (c.openness !== 'open') t.push('store_only', 'no_redistribute', 'launch_guard');
  else if (kind !== 'weak') t.push('store_only');                   // 开源的也约定官方包渠道（不限制别人自己编译）
  return t;
}

/** 三个角色（原作者 / CD 版开发者 / 修改者） */
function roles(c) {
  const r = c.roles || {};
  return {
    original_author: (r.original_author && r.original_author.name) || '',
    cd_developer: (r.cd_developer && r.cd_developer.name) || '',
    modified_by: Array.isArray(r.modified_by) ? r.modified_by : [],
  };
}

/** 固定署名那一行 */
function signatureLine(c) {
  return c.upstream
    ? fill(SIGNATURE.port, { project: c.upstream.name || c.upstream.url, author: c.upstream.author })
    : fill(SIGNATURE.original, { owner: roles(c).original_author || SIGNATURE.owner });
}

/** 这款软件要带的法律文件 id（必带四份 + 章程里加的；legal.ai 为 true 时加《AI 使用规范》） */
function legalDocs(c) {
  const extra = ((c.legal && c.legal.docs) || []).filter((d) => LEGAL.docs[d]);
  if (c.legal && c.legal.ai === true && !extra.includes('ai-policy')) extra.push('ai-policy');
  return [...new Set([...LEGAL.required, ...extra])];
}

// ═══════════════ 检查 ═══════════════

/**
 * 按写死的规则检查 charter.json。返回 [{ code, message }]，空数组 = 通过。
 * opt.root：项目根目录，检查 LICENSE / NOTICE；opt.prev：上一版章程，检查锁定字段；opt.legalDir：法律文件网页版目录。
 */
function validate(c, opt = {}) {
  if (typeof opt === 'string') opt = { root: opt };
  const errs = [];
  const bad = (code, message) => errs.push({ code, message });
  if (!c || typeof c !== 'object' || Array.isArray(c)) return [{ code: 'format', message: 'charter.json 读不出来' }];
  const raw = rawProblem(c);
  if (raw) return [{ code: 'format', message: raw }];

  const up = c.upstream || null;
  const ul = up && lic(up.license);
  const ch = channel(c);
  const R = roles(c);
  const open = c.openness;
  const L = c.license && c.license.spdx;
  const licensed = COMMERCIAL_ID.test(c.commercial_license || '');
  if (c.commercial_license && !licensed) bad('commercial_license', 'commercial_license 编号格式应为 GM-CL-2026-001');

  // 1. 基本信息
  const str = (x) => typeof x === 'string' && x !== '';
  if (!c.app || !str(c.app.id) || !str(c.app.name)) bad('app', '缺少 app.id 或 app.name（要写成文字）');
  if (c.app && c.app.version !== undefined && !str(c.app.version)) bad('app', 'app.version 要写成文字，例如 "0.5.16"');
  if (c.distributor !== DISTRIBUTOR) bad('distributor', `distributor 必须是 ${DISTRIBUTOR}`);
  const platformApp = isPlatformApp(c);
  if (c.app && !platformApp && TRADEMARKS.some((t) => String(c.app.name).toLowerCase() === t.toLowerCase())) bad('trademark', '软件名不能直接用平台商标');
  if (!/^(©|Copyright \(c\)) \d{4}/.test(String(c.copyright || ''))) bad('copyright', 'copyright 要写成「© 2026 署名」');

  // 2. 角色与署名
  if (R.cd_developer !== SIGNATURE.owner) bad('roles', `CD 版开发者必须是 ${SIGNATURE.owner}`);
  if (up) {
    if (R.original_author !== up.author) bad('roles', '搬运软件的原作者必须和 upstream.author 一致');
  } else if (ch === 'gitmefive') {
    if (R.original_author !== SIGNATURE.owner) bad('roles', `gitmefive 原创软件的原作者必须是 ${SIGNATURE.owner}`);
  } else if (!R.original_author.trim()) bad('roles', '缺少原作者 roles.original_author.name');
  for (const m of R.modified_by) if (!m || !String(m.name || '').trim()) bad('roles', '修改者 modified_by 每项都要有 name');

  // 3. 售卖方式 × 开放程度 × 协议
  if (!['subscription', 'free'].includes(c.access)) bad('access', 'access 只能是 subscription 或 free');
  if (!OPENNESS[open]) bad('openness', `openness 只能是 ${OPENNESS_ORDER.join(' / ')}`);
  if (open === 'open') {
    if (!lic(L)) bad('license', `彻底开源必须用平台认可的开源协议：${Object.keys(LICENSES).join('、')}`);
    if (!https(c.source_url)) bad('source_url', '彻底开源必须填 https 源码地址 source_url');
  } else if (OPENNESS[open]) {
    if (L !== EULA) bad('license', `不是彻底开源时 license.spdx 必须是 ${EULA}`);
    if (open !== 'closed' && !https(c.source_url)) bad('source_url', '源码可看 / 可改自用 需要填源码地址 source_url');
  }
  if (c.open_source === true && open !== 'open') bad('open_source', '商城标了「开源」，openness 必须是 open');
  // 平台自己的客户端（CREADUCK-API）可以不开源：用户重新下载软件的入口
  if (!up && ch === 'gitmefive' && !licensed && !(platformApp && open === 'closed') && (open !== 'open' || spdxBase(L) !== HOUSE_LICENSE)) {
    bad('house', `gitmefive 原创软件用 ${HOUSE_LICENSE} 彻底开源（另售商业授权）`);
  }

  // 4. 搬运：原作者优先
  if (up) {
    if (!up.author || !https(up.url)) bad('upstream', '搬运必须写上游作者 upstream.author 和地址 upstream.url');
    if (!Array.isArray(c.modifications)) bad('modifications', '搬运必须列出改动 modifications（没改写空数组）');
    if (up.notices != null && !(Array.isArray(up.notices) && up.notices.every((n) => typeof n === 'string'))) bad('upstream.notices', 'upstream.notices 是上游附加条款原文的字符串数组');
    if (!up.license) { if (!licensed) bad('upstream.license', '上游没有开源协议 = 版权保留，不能搬运（除非有登记的商业授权）'); }
    else if (NONCOMMERCIAL.includes(up.license)) { if (!licensed) bad('noncommercial', `上游是 ${up.license}，禁止商用，需要三方商业授权`); }
    else if (!ul) { if (!licensed) bad('upstream.license', `上游协议 ${up.license} 不在认可名单里，先人工审核`); }
    if (open !== 'open' && !licensed) bad('port-open', '搬运软件默认彻底开源；要不公开源码，须登记三方商业授权 commercial_license');
    if (ul && open === 'open' && !licensed && ul.kind !== 'weak' && spdxBase(L) !== spdxBase(up.license)) bad('port-license', `上游是 ${up.license}，CD 版沿用同一协议`);
    if (ul && ul.kind === 'weak' && !https(c.source_url)) bad('weak-copyleft', `上游是 ${up.license}，改动过的上游文件必须公开，填 source_url`);
  }

  // 5. 第三方组件
  for (const t of c.third_party || []) {
    const tl = lic(t.license);
    if (!t.name || !t.license) bad('third_party', '第三方组件要写 name 和 license');
    else if (tl && tl.kind === 'copyleft' && open !== 'open' && !licensed) bad('third_party', `${t.name} 是 ${t.license}，整个软件必须彻底开源`);
  }

  // 6. 法律文件
  for (const d of (c.legal && c.legal.docs) || []) if (!LEGAL.docs[d]) bad('legal', `不认识的法律文件 ${d}，可选：${Object.keys(LEGAL.docs).join('、')}`);
  if (opt.legalDir) {
    for (const d of legalDocs(c)) if (!fs.existsSync(path.join(opt.legalDir, d + '.html'))) bad('legal', `法律文件目录里缺 ${d}.html（${LEGAL.docs[d]}）`);
    let sw = ''; try { sw = fs.readFileSync(path.join(opt.legalDir, 'software.html'), 'utf8'); } catch {}
    if (sw && c.app && !sw.includes(c.app.name)) bad('legal', `《软件权限与数据说明》里还没有 ${c.app.name} 这一行，请补上再出厂`);
  }

  // 6b. AI：规则在 CDK（creaduck-ai.js），这里只调用它，不另写一套
  if (opt.root) {
    const r = aiCheck(opt.root, opt.cdk);
    for (const e of r.errors) bad('ai', e);
    if (opt.warnings) for (const w of r.warnings) opt.warnings.push({ code: 'ai', message: w });
    if (r.usesAI && !legalDocs(c).includes('ai-policy')) bad('ai', '用到 AI 的软件要带《AI 使用规范》：charter.json 写 "legal": { "ai": true }');
  }

  // 7. 锁定字段：和上一版比
  if (opt.prev) for (const e of compareLocked(opt.prev, c)) errs.push(e);

  // 8. 出厂文件
  if (opt.root) {
    const has = (f) => fs.existsSync(path.join(opt.root, f));
    const read = (f) => { try { return fs.readFileSync(path.join(opt.root, f), 'utf8'); } catch { return ''; } };
    if (open === 'open' && !has('LICENSE') && !has('LICENSE.md')) bad('file', '缺 LICENSE 文件（协议原文，不要改动）');
    if (!has('NOTICE')) bad('file', '缺 NOTICE 文件（node charter.js notice charter.json > NOTICE）');
    else if (!read('NOTICE').includes(signatureLine(c))) bad('file', 'NOTICE 里没有固定署名那一行，重新生成');
    else if (((up && up.notices) || []).some((n) => !read('NOTICE').includes(n))) bad('file', 'NOTICE 里缺上游附加条款原文，重新生成');
  }
  return errs;
}

/**
 * AI 出厂检查：读 <root>/creaduck-ai.json，交给 CDK 的 creaduck-ai.js check(manifest)。
 * CDK 规则：格式不对 / 走 creaduck 的 need 没 audit / audit 有 missing / need 没对照到 → 不能出厂；
 * 有不经 CDK 的调用、有 need 走其他服务商 → 只提醒；ai 为空直接通过。
 */
function aiCheck(root, cdkPath) {
  const out = { errors: [], warnings: [], usesAI: false };
  const mf = path.join(root, 'creaduck-ai.json');
  if (!fs.existsSync(mf)) { out.errors.push('缺 creaduck-ai.json（用 CDK 的 scan → 人工核对 → audit --write 生成；不用 AI 也要有，写 "ai": []）'); return out; }
  let manifest; try { manifest = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch (e) { out.errors.push('creaduck-ai.json 读不出来：' + e.message); return out; }
  out.usesAI = Array.isArray(manifest.ai) && manifest.ai.length > 0;
  const candidates = [cdkPath, path.join(root, 'lib', 'creaduck-ai.js'), path.join(root, 'creaduck-ai.js'),
    path.join(root, 'CreaDuckKit', 'js', 'creaduck-ai.js'), path.join(root, 'node_modules', 'creaduck-kit', 'creaduck-ai.js')].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) { out.errors.push('找不到 CDK 的 creaduck-ai.js（CDK 1.11.0 起提供），用 --cdk 指定路径'); return out; }
  let r;
  try { r = require(path.resolve(found)).check(manifest); } catch (e) { out.errors.push('CDK 检查出错：' + e.message); return out; }
  const txt = (x) => (typeof x === 'string' ? x : (x && (x.message || JSON.stringify(x))) || String(x));
  out.errors.push(...((r && r.errors) || []).map(txt));
  out.warnings.push(...((r && r.warnings) || []).map(txt));
  if (r && r.ok === false && !out.errors.length) out.errors.push('CDK 检查没通过');
  return out;
}

/** 锁定字段：原作者、CD 版开发者、上游信息、已有修改者，只能追加不能改 */
function compareLocked(prev, next) {
  const errs = [];
  const a = roles(prev), b = roles(next);
  const same = (x, y) => canonJSON(x) === canonJSON(y);
  if (a.original_author !== b.original_author) errs.push({ code: 'locked', message: '原作者不能改' });
  if (a.cd_developer !== b.cd_developer) errs.push({ code: 'locked', message: 'CD 版开发者不能改' });
  if (!same(prev.upstream || null, next.upstream || null)) errs.push({ code: 'locked', message: '上游信息不能改' });
  if (b.modified_by.length < a.modified_by.length || a.modified_by.some((m, i) => !same(m, b.modified_by[i]))) {
    errs.push({ code: 'locked', message: '已有的修改者记录只能追加，不能删改' });
  }
  return errs;
}

// ═══════════════ 署名与文件 ═══════════════

/**
 * 章程里只允许 JS 和 Swift 算指纹结果一定相同的写法：键名只用英文字母、数字、. _ -；数字只用普通整数（安全整数范围内）；
 * 字符串必须是完整的 Unicode。返回第一处问题，没有返回 ''。
 */
function rawProblem(v, at = 'charter') {
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { const p = rawProblem(v[i], `${at}[${i}]`); if (p) return p; } return ''; }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      if (!/^[A-Za-z0-9_.-]+$/.test(k)) return `${at} 里的键名「${k}」只能用英文字母、数字和 . _ -`;
      const p = rawProblem(v[k], `${at}.${k}`); if (p) return p;
    }
    return '';
  }
  if (typeof v === 'number') return Number.isSafeInteger(v) && !Object.is(v, -0) ? '' : `${at} 的数字 ${Object.is(v, -0) ? "-0" : v} 只能写普通整数`;
  if (typeof v === 'string') return /[\uD800-\uDFFF]/.test(v.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')) ? `${at} 里有不完整的字符` : '';
  return '';
}

/** 规范化后的指纹：键按 UTF-16 排序、紧凑 JSON、SHA-256。Swift 版逐字照这个规则输出（tests/fingerprint-vectors.json 两边共用） */
// 自己拼 JSON，不靠对象的键顺序：JS 会把 "9"、"10" 这种数字键排在最前面，和排序结果不同
function canonJSON(v) {
  if (Array.isArray(v)) return '[' + v.map(canonJSON).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonJSON(v[k])).join(',') + '}';
  return v === undefined ? 'null' : JSON.stringify(v);
}
function fingerprint(c) { return crypto.createHash('sha256').update(canonJSON(c)).digest('hex'); }

function licenseName(c) {
  const s = c.license && c.license.spdx;
  return s === EULA ? `《${LEGAL.docs.terms}》` : ((lic(s) || {}).name || s);
}

/** 「关于」窗口里的署名文字。上游条款排最前，原样显示。各软件不得删减，可加内容 */
function attribution(c) {
  const R = roles(c);
  const lines = [`${c.app.name} ${c.app.version || ''}`.trim(), signatureLine(c), ''];
  if (c.upstream) {
    lines.push(`原作者：${R.original_author}（${c.upstream.license || '见商业授权'}）  ${c.upstream.url}`);
    for (const n of c.upstream.notices || []) lines.push(n);
  } else lines.push(`原作者：${R.original_author}`);
  lines.push(`CD 版开发者：${R.cd_developer}`);
  for (const m of R.modified_by) lines.push(`修改者：${m.name}${m.note ? `（${m.note}）` : ''}`);
  lines.push(c.copyright, '');
  lines.push(`许可：${licenseName(c)}`);
  if (c.commercial_license) lines.push(`商业授权：${c.commercial_license}`);
  lines.push(`开放程度：${OPENNESS[c.openness]}`);
  if (c.source_url) lines.push(`源码：${c.source_url}`);
  lines.push(`法律文件（${LEGAL.version}）：${legalDocs(c).map((d) => `《${LEGAL.docs[d]}》`).join('')}`);
  lines.push(`由 ${DISTRIBUTOR} 商城分发 · ${SIGNATURE.url}`);
  return lines.join('\n');
}

/** 生成 NOTICE 文件（许可模板包第 4 / 6 节的格式） */
function notice(c) {
  const R = roles(c);
  const appUrl = `${SIGNATURE.url}/apps/${c.app.id}`;
  const out = [`${c.app.name} Notices`, ''];
  if (c.upstream) {
    const u = c.upstream;
    out.push('==== Original Work ====', '', u.name || u.url, `Original author: ${u.author}`, `Source: ${u.url}`, `License: ${u.license || 'see commercial license'}`, '');
    if ((u.notices || []).length) out.push('---- Original notices (reproduced verbatim) ----', '', ...u.notices, '');
    out.push('The original license terms and any additional terms of the original work', 'take precedence over everything below.', '', '==== CD Edition ====', '');
  }
  out.push(signatureLine(c), c.copyright, `Original author: ${R.original_author}`, `CD edition developer: ${R.cd_developer}`);
  for (const m of R.modified_by) out.push(`Modified by: ${m.name}${m.note ? ` (${m.note})` : ''}`);
  out.push(`Project: ${appUrl}`, '');
  if (c.upstream && (c.modifications || []).length) out.push('Changes from the original:', ...c.modifications.map((m) => `- ${m}`), '');
  const T = terms(c);
  const isGPL = lic(c.license.spdx) && lic(c.license.spdx).kind === 'copyleft';
  const s7 = (letter, text) => (isGPL ? `Pursuant to Section 7(${letter}), ${text[0].toLowerCase()}${text.slice(1)}` : text);
  out.push(c.license.spdx === EULA
    ? `This software is licensed under the gitmefive User Service Agreement: ${LEGAL.base}terms.html`
    : `This program is licensed under ${c.license.spdx}. See LICENSE for the full license terms.`, '');
  out.push(isGPL ? `==== Additional Terms under ${spdxBase(c.license.spdx)} Section 7 ====` : '==== Platform Terms ====', '');
  if (T.includes('attribution')) out.push(
    s7('b', 'Modified versions must preserve the following attribution in the Appropriate Legal'),
    'Notices and in any prominent about, legal, footer, or attribution location presented by',
    `the user interface, together with a visible link to ${appUrl}:`, '', `    "${signatureLine(c)}"`, '');
  if (T.includes('mark_changes')) out.push(
    s7('c', 'Modified versions must be marked as changed from the original and must not'),
    'misrepresent its origin. A modifier may add a line "Modified by [name]" but must not',
    'remove or alter the original author or the CD edition developer.', '');
  if (T.includes('trademark')) out.push(
    s7('e', 'This License grants no right to use the names, trademarks, or logos'),
    `${TRADEMARKS.map((t) => `"${t}"`).join(', ')}. Modified versions distributed to others must use a different name and icon.`, '');
  if (T.includes('store_only')) out.push('Official builds are distributed and updated only through the gitmefive store and CREADUCK-API.', '');
  if (!c.upstream && channel(c) === 'gitmefive' && c.openness === 'open') out.push('==== Commercial License ====', '',
    'If you wish to use this software without complying with the AGPLv3, for example to keep',
    `your modifications private, a commercial license is available from gitmefive: ${SIGNATURE.url}`, '');
  out.push('==== Legal Documents ====', '', ...legalDocs(c).map((d) => `- ${LEGAL.docs[d]}: ${LEGAL.base}${d}.html`), '');
  if ((c.third_party || []).length) out.push('==== Third-Party Components ====', '', ...c.third_party.map((t) => `- ${t.name} (${t.license})`), '');
  return out.join('\n');
}

/** 把要带的法律文件复制进软件包（出厂命令 legal 用） */
function bundleLegal(c, fromDir, toDir) {
  fs.mkdirSync(toDir, { recursive: true });
  const copied = [];
  for (const d of legalDocs(c)) {
    const src = path.join(fromDir, d + '.html');
    if (!fs.existsSync(src)) throw new Error(`缺 ${src}`);
    fs.copyFileSync(src, path.join(toDir, d + '.html'));
    copied.push(d);
  }
  fs.writeFileSync(path.join(toDir, 'version.txt'), LEGAL.version + '\n');
  return copied;
}

// ═══════════════ 运行时 ═══════════════

const DIR = path.join(os.homedir(), 'Library', 'Application Support', 'CreaDuck');
const state = { firstRunText: null, platformWarned: false, verdict: null, verifying: false, updatesFile: null, charter: null, app: null, dialog: null, shell: null, BrowserWindow: null, legalDir: null, window: null, problems: [], sha: '', intact: false };

/** 同步弹窗，有窗口就挂上；返回按下的按钮序号 */
function ask(opts, win) {
  const w = win || state.window;
  return w ? state.dialog.showMessageBoxSync(w, opts) : state.dialog.showMessageBoxSync(opts);
}

function load(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

/** 法律文件地址：软件包里有本地副本就用本地，否则用网页版 */
function legalURL(id) {
  const local = state.legalDir && path.join(state.legalDir, id + '.html');
  return local && fs.existsSync(local) ? require('url').pathToFileURL(local).href : `${LEGAL.base}${id}.html`;   // 路径带空格、中文也能打开
}
function openLegal(id) { if (state.shell) state.shell.openExternal(legalURL(id)); }

/**
 * 启动时调用：读章程、自检、核对指纹、登记到 CREADUCK-API、首次打开请用户同意法律文件。
 * 不开源且章程被删改（和打包时的指纹不一致）→ 提示后退出（launch_guard）。
 */
async function adopt({ app, dialog, shell, BrowserWindow, file, legalDir, expectedSha256, window, updatesFile, firstRunText }) {
  const electron = () => require('electron');
  Object.assign(state, { app, dialog, shell: shell || electron().shell, BrowserWindow: BrowserWindow || electron().BrowserWindow,
    legalDir: legalDir || null, window: window || null, updatesFile: updatesFile || null,
    firstRunText: typeof firstRunText === 'string' && firstRunText.trim() ? firstRunText.trim().slice(0, 500) : null });
  try { state.charter = load(file); } catch { state.problems = [{ code: 'format', message: 'charter.json 缺失或损坏' }]; }
  if (state.charter) { state.problems = validate(state.charter); state.sha = fingerprint(state.charter); }
  state.intact = !!state.charter && state.problems.length === 0 && (!expectedSha256 || expectedSha256 === state.sha);
  if (!state.intact) console.warn('[Charter] 章程不合规或被改动：', state.problems.map((p) => p.message).join('；') || '指纹不一致');
  try { register(); } catch {}
  if (!state.intact && (!state.charter || terms(state.charter).includes('launch_guard'))) {
    ask({ type: 'error', buttons: ['退出'], message: '这个副本被改动过，无法使用',
      detail: `请从 gitmefive 商城或 CREADUCK-API 重新下载安装。\n${SIGNATURE.url}` });
    app.quit(); return false;
  }
  if (!state.charter) return true;
  const ok = await firstRunConsent();
  if (ok && verifyLater()) return false;   // 读本机 updates.json 里商城登记的指纹（不联网）；判定被改动并退出时返回 false
  return ok;
}

// ═══════════════ 服务器比对 ═══════════════

/**
 * 读 CREADUCK-API 写的 updates.json，找本软件的 charter 记录。读不到、格式不对、没有记录都返回 null，什么也不做。
 * 记录：apps[<软件标识>].charter = { version, sha256, action, message? }
 */
function verifyOnce() {
  if (!state.charter) return null;
  try {
    const j = JSON.parse(fs.readFileSync(state.updatesFile || path.join(DIR, VERIFY.file), 'utf8'));
    if (!j || j.schema !== VERIFY.schema || !j.apps || typeof j.apps !== 'object') return null;
    const a = j.apps[state.charter.app.id];
    const r = a && a.charter;
    return r && typeof r === 'object' ? r : null;
  } catch { return null; }
}

/**
 * 只有这几条全成立才算被改动：记录的 version 和本机软件版本相同、sha256 是指纹格式、和本机指纹不同、action 是 block。
 * 其余（没有记录、版本不同、字段缺、认不出的值）一律照常用。
 */
function applyVerdict(r) {
  state.verdict = r;
  const c = state.charter;
  if (!r || !c || typeof r.version !== 'string' || !r.version || r.version !== c.app.version
      || typeof r.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.sha256)
      || r.sha256 === state.sha || r.action !== 'block') return false;
  state.intact = false;
  console.warn('[Charter] 和商城登记的章程指纹不一致');
  try { register(); } catch {}
  if (isPlatformApp(c)) {
    // 平台客户端是重新下载软件的唯一入口，updates.json 也是它自己写的：服务器比对只提示，不退出（本机指纹不符照旧退出）
    if (!state.platformWarned) {
      state.platformWarned = true;
      ask({ type: 'warning', buttons: ['好'], defaultId: 0, cancelId: 0, message: '这个副本和商城登记的不一致',
        detail: `建议从 ${SIGNATURE.url} 重新下载安装 ${c.app.name}。` });
    }
    return true;
  }
  if (terms(c).includes('launch_guard')) {
    const msg = typeof r.message === 'string' && r.message.length <= 300 ? r.message : '';
    ask({ type: 'error', buttons: ['退出'], message: '这个副本被改动过，无法使用',
      detail: `${msg || '请从 gitmefive 商城或 CREADUCK-API 重新下载安装。'}\n${SIGNATURE.url}` });
    state.app.quit();
  }
  return true;
}

/** 启动时读一次，之后软件开着每 6 小时再读一次。返回 true = 启动时这一次就判定被改动、软件正在退出 */
function verifyLater() {
  if (state.verifying) return false; state.verifying = true;
  const run = () => {
    if (applyVerdict(verifyOnce()) && terms(state.charter).includes('launch_guard') && !isPlatformApp(state.charter)) return true;
    const t = setTimeout(run, VERIFY.recheckHours * 3600 * 1000); if (t.unref) t.unref();
    return false;
  };
  return run();
}

/** 首次同意窗口的页面（纯 HTML，不跑脚本；按钮用 charter:// 链接通知主进程） */
/** 首次同意的那句数据说明：软件传了 firstRunText 就用它（比如数据会存到服务器的软件），否则用 LEGAL.firstRun */
function firstRunLine() { return state.firstRunText || LEGAL.firstRun; }

/** 同意窗口的高度：按文字量估算，最高到屏幕可用高度；页面本身也能滚动，估少了也不会截断 */
function consentHeight(c) {
  const perLine = 30;                                    // 412px 宽、13px 字，一行大约 30 个汉字（英文按半个算）
  const lines = (t) => Math.max(1, Math.ceil([...String(t)].reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.5 : 1), 0) / perLine));
  const docs = legalDocs(c).map((d) => `《${LEGAL.docs[d]}》`).join('');
  let n = lines(firstRunLine()) + lines('继续使用即表示你同意' + docs + '。') + lines(signatureLine(c)) + 1;
  if (c.legal && c.legal.recording) n += lines(LEGAL.recording);
  let h = 22 + 34 + n * 20 + 4 * 10 + 46 + 18 + 28;      // 上边距 + 标题 + 正文 + 段距 + 按钮 + 下边距 + 标题栏
  try { const s = require('electron').screen; if (s) h = Math.min(h, s.getPrimaryDisplay().workAreaSize.height - 40); } catch {}
  return Math.max(240, Math.round(h));
}

function consentHTML(c) {
  const esc = (x) => String(x).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const docs = legalDocs(c).map((d) => `<a class="l" href="charter://view/${d}">《${esc(LEGAL.docs[d])}》</a>`).join('');
  const rec = c.legal && c.legal.recording ? `<p class="rec">${esc(LEGAL.recording)}</p>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
html,body{margin:0;overflow-y:auto;font:13px/1.5 -apple-system,"PingFang SC","Segoe UI","Microsoft YaHei",system-ui,sans-serif;color:#1d1d1f;background:#fff;-webkit-user-select:none;user-select:none}
@media (prefers-color-scheme:dark){html,body{color:#f2f2f7;background:#1e1e1e}.sig{color:#98989d!important}}
.w{padding:22px 24px 18px}h1{margin:0 0 10px;font-size:16px}p{margin:0 0 10px}.rec{font-weight:600}
.l{color:#2f7bf5;text-decoration:none;cursor:pointer}.sig{color:#6e6e73;font-size:12px}
.a{display:flex;gap:8px;justify-content:flex-end;margin-top:16px}
.b{height:30px;line-height:30px;padding:0 14px;border-radius:8px;text-decoration:none;font-weight:600;color:inherit;background:rgba(127,127,127,.16);cursor:pointer}
.b.ok{background:#2f7bf5;color:#fff}
</style></head><body><div class="w">
<h1>使用 ${esc(c.app.name)} 前请确认</h1>
<p>${esc(firstRunLine())}</p>${rec}
<p>继续使用即表示你同意${docs}。</p>
<p class="sig">${esc(signatureLine(c))}</p>
<div class="a"><a class="b" href="charter://quit">退出</a><a class="b ok" href="charter://agree">同意并开始</a></div>
</div></body></html>`;
}

/**
 * 首次同意用自己的小窗口，不用系统弹窗：系统弹窗被程序中止时会返回 0，正好等于第一个按钮，会被当成「同意」。
 * 只有点了「同意并开始」才算同意；关掉窗口、页面出错、点退出都不算。
 * 返回 Promise<'agree' | 'quit' | 'closed' | 'error'>
 */
function consentWindow(c) {
  const BW = state.BrowserWindow;
  return new Promise((resolve) => {
    let done = false;
    const win = new BW({
      width: 460, height: consentHeight(c), useContentSize: false, resizable: false, minimizable: false, maximizable: false,
      fullscreenable: false, show: false, center: true, title: `使用 ${c.app.name} 前请确认`, alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    });
    const finish = (r) => {
      if (done) return; done = true;
      if (r === 'agree') {
        // 先藏起来，等软件自己的窗口建好再关，免得触发 window-all-closed 把软件退出
        win.hide();
        const close = () => { if (!win.isDestroyed()) win.destroy(); };
        if (state.app.once) state.app.once('browser-window-created', () => setTimeout(close, 0));
        const t = setTimeout(close, 10000); if (t.unref) t.unref();
      } else if (!win.isDestroyed()) win.destroy();
      resolve(r);
    };
    const wc = win.webContents;
    wc.on('will-navigate', (e, url) => {
      e.preventDefault();
      if (url === 'charter://agree') finish('agree');
      else if (url === 'charter://quit') finish('quit');
      else if (url.startsWith('charter://view/')) openLegal(url.slice('charter://view/'.length));
    });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('did-fail-load', () => finish('error'));
    wc.on('render-process-gone', () => finish('error'));
    win.on('closed', () => finish('closed'));
    win.once('ready-to-show', () => { if (!done) { win.show(); win.focus(); if (state.app.focus) state.app.focus({ steal: true }); } });
    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(consentHTML(c)));
  });
}

/** 首次打开（或法律文件版本更新后）请用户同意。返回 true = 已同意 */
async function firstRunConsent() {
  const c = state.charter;
  const flag = path.join(state.app.getPath('userData'), 'charter-consent.json');
  try { if (JSON.parse(fs.readFileSync(flag, 'utf8')).version === LEGAL.version) return true; } catch {}
  let r = 'error';
  try { r = await consentWindow(c); } catch (e) { console.error('[Charter] 同意窗口打不开：', e); }
  if (r !== 'agree') { if (r === 'error') console.error('[Charter] 同意窗口出错，没有同意，退出'); state.app.quit(); return false; }
  fs.mkdirSync(path.dirname(flag), { recursive: true });
  fs.writeFileSync(flag, JSON.stringify({ version: LEGAL.version, docs: legalDocs(c), at: new Date().toISOString(), charter: state.sha }));
  return true;
}

/** 给 CDK / Adslot 请求带上的章程信息；服务端按 /v1/apps 的 charter_sha256 比对，不一致的不给平台服务、不计费 */
function headers() {
  const c = state.charter;
  return c ? { 'X-Charter-Version': VERSION, 'X-Charter-App': c.app.id, 'X-Charter-SHA256': state.sha } : {};
}

function register() {
  const c = state.charter; if (!c) return;
  const dir = path.join(DIR, 'apps');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, c.app.id + '.charter.json'), JSON.stringify({
    ...c, charter: VERSION, sha256: state.sha, valid: state.intact, signature: signatureLine(c), terms: terms(c),
    legal_version: LEGAL.version, legal_docs: legalDocs(c),
  }, null, 2));
}

function showAbout(win) {
  const c = state.charter; if (!c || !state.dialog) return;
  const response = ask({ type: 'info', message: `关于 ${c.app.name}`, detail: attribution(c), buttons: ['好', `查看《${LEGAL.docs.privacy}》`], defaultId: 0, cancelId: 0 }, win);
  if (response === 1) openLegal('privacy');
}

module.exports = {
  consentHTML, consentHeight, firstRunLine,
  VERSION, VARIANT, SIGNATURE, LEGAL, VERIFY, OPENNESS, OPENNESS_ORDER, LICENSES, DEFAULT_OPEN_LICENSE, HOUSE_LICENSE, EULA, COMMERCIAL_ID,
  NONCOMMERCIAL, TRADEMARKS, PLATFORM_APP, PROTECTED, DISTRIBUTOR, TERMS,
  isPlatformApp, validate, rawProblem, compareLocked, terms, roles, signatureLine, legalDocs, aiCheck, fingerprint, attribution, notice, bundleLegal,
  adopt, headers, showAbout, verifyOnce, applyVerdict, openLegal, legalURL,
  get verdict() { return state.verdict; },
  get charter() { return state.charter; }, get problems() { return state.problems; }, get intact() { return state.intact; },
};

// ═══════════════ 命令行 ═══════════════
if (require.main === module) {
  const args = process.argv.slice(2);
  const take = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const against = take('--against');
  const legalDir = take('--legal');
  const cdk = take('--cdk');
  const [cmd, file, a3, a4] = args;
  const usage = () => { console.log('用法：node charter.js check|notice|legal|sha charter.json …（见文件开头）'); process.exit(2); };
  if (!file || !['check', 'notice', 'legal', 'sha'].includes(cmd)) usage();
  let c; try { c = load(file); } catch (e) { console.error('读不出 ' + file + '：' + e.message); process.exit(1); }
  if (cmd === 'notice') { process.stdout.write(notice(c)); process.exit(0); }
  if (cmd === 'sha') { console.log(fingerprint(c)); process.exit(0); }
  if (cmd === 'legal') {
    if (!a3 || !a4) usage();
    try { console.log(`✓ 已复制：${bundleLegal(c, a3, a4).map((d) => LEGAL.docs[d]).join('、')}`); process.exit(0); }
    catch (e) { console.error('✗ ' + e.message); process.exit(1); }
  }
  let prev = null;
  if (against) { try { prev = load(against); } catch (e) { console.error('读不出 ' + against + '：' + e.message); process.exit(1); } }
  const warnings = [];
  const errs = validate(c, { root: a3 || path.dirname(file), prev, legalDir, cdk, warnings });
  warnings.forEach((w) => console.warn(`! [${w.code}] ${w.message}`));
  if (errs.length) { errs.forEach((e) => console.error(`✗ [${e.code}] ${e.message}`)); process.exit(1); }
  console.log(`✓ ${c.app.name} 章程合规\n  署名：${signatureLine(c)}\n  生效的平台要求：${terms(c).map((t) => TERMS[t]).join('；')}\n  法律文件：${legalDocs(c).map((d) => LEGAL.docs[d]).join('、')}\n  sha256=${fingerprint(c)}`);
}
