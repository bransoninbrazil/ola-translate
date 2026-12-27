// 说话人名字只属于当前这场会议。真的界面代码 + 假的声音、识别和翻译，不联网、不开窗口、不碰真实设置
// 用法：node tests/speakers-test.js（要 jsdom：装在别处时用 NODE_PATH 指过去）
const path = require('path');
let JSDOM; try { ({ JSDOM } = require('jsdom')); } catch { console.log('没跑：这台电脑没有 jsdom'); process.exit(2); }
let fails = 0; const ok = (c, m, got) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : '  实际：' + JSON.stringify(got))); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 旧版存下的名字和语言：升级后不能再用，也不能被删
const OLD = { speakerProfiles: { '1:1': { name: '旧名字甲', langs: ['en'] }, '0:1': { name: '旧名字乙' } }, chLangs: { 1: ['en'] } };
async function open(cfg) {
  const h = {}, log = { rows: [], sets: [], langs: [], files: 0, starts: 0, restarts: 0 };
  const api = new Proxy({
    getConfig: async () => ({ ...cfg }), setConfig: async (p) => { log.sets.push(p); return Object.assign(cfg, p); },
    cdState: async () => ({ connected: true }), sttStart: async () => { log.starts++; return true; }, sttRestart: () => { log.restarts++; },
    sttLangs: (m) => log.langs.push(m), newMeeting: () => { log.files++; }, logRow: (r) => log.rows.push({ ...r, file: log.files }),
    translate: (r) => setTimeout(() => h.onTrDone({ id: r.id, tr: { pt: 'p', zh: 'z', en: 'e' } }), 5),
    makeMinutes: async (d) => { log.minutes = d; return { md: '', file: '' }; },
    recentLogs: async () => [], costRates: async () => null, logDirInfo: async () => null, adsInfo: undefined, cdkSnapshot: undefined,
  }, { get: (t, k) => k in t ? t[k] : /^on[A-Z]/.test(k) ? (f) => { h[k] = f; } : async () => ({}) });
  const track = { readyState: 'live', stop() {} }, node = { connect: (n) => n || node, gain: {}, port: {}, stream: {} };
  const st = { getTracks: () => [track], getVideoTracks: () => [], getAudioTracks: () => [track] };
  const dom = await JSDOM.fromFile(path.join(__dirname, '../renderer/index.html'), { runScripts: 'dangerously', resources: 'usable', beforeParse(w) {
    Object.assign(w, { api, CSS: { escape: (s) => s }, matchMedia: () => ({ matches: false, addEventListener() {} }), AudioWorkletNode: function () { return node; }, MediaStream: function () { return st; },
      AudioContext: function () { return { audioWorklet: { addModule: async () => {} }, createMediaStreamSource: () => node, createChannelMerger: () => node, createMediaStreamDestination: () => node, createGain: () => node, close: async () => {} }; } });
    w.Element.prototype.scrollTo = () => {};
    Object.defineProperty(w.navigator, 'mediaDevices', { value: { getDisplayMedia: async () => st, getUserMedia: async () => st, enumerateDevices: async () => [] } });
  } });
  const w = dom.window; await new Promise((r) => w.addEventListener('load', r)); await sleep(50);
  const $ = (id) => w.document.getElementById(id);
  const say = async (ch, speaker, text, lang) => { h.onSttUpdate({ ch, finals: [{ text, speaker: String(speaker), lang }], interim: { text: '' }, endpoint: false }); h.onSttUpdate({ ch, finals: [], interim: { text: '' }, endpoint: true }); await sleep(30); };
  const tags = () => [...w.document.querySelectorAll('#rows .tag')].map((t) => t.textContent.trim());
  const rename = async (i, name, lang) => { w.openSpeaker(w.document.querySelectorAll('#rows .tag')[i]); $('spkName').value = name; if (lang) w.document.querySelector(`#spkPop .lang[data-lang="${lang}"]`).click(); $('spkSave').click(); await sleep(10); };
  return { w, $, h, log, cfg, say, tags, rename, close: () => w.close() };
}
const CFG = () => ({ cols: [34, 32, 34], fontSize: 17, opacity: 1, source: 'both', meetingContext: '', micDeviceId: 'default', focusPos: 0.7, theme: 'light', view: 'columns', ...JSON.parse(JSON.stringify(OLD)) });
const A = '我们先把这个星期的工作安排从头到尾说一遍，然后再分配任务。', B = '好的没有问题，那我来负责整理名单并且在下午发给所有人看一看。';
const C = '另外还有一件事情需要确认一下，就是下个月的场地到底订在哪里。', P = 'Bom dia pessoal, vamos começar a reunião de hoje com a lista de tarefas.';
(async () => {
  const t = await open(CFG()); const { say, tags, rename, log, $, w } = t;
  await w.start(); await say(1, 1, A, 'zh'); await say(1, 2, B, 'zh'); await say(0, 1, P, 'pt');
  ok(tags().join() === '现场 1,现场 2,线上 1', '升级后第一次开会：从 1 开始，不用旧版存的名字', tags());
  ok(!log.langs.some((m) => Object.keys(m).length) , '旧版给说话人指定的语言也不带过来', log.langs);
  await rename(0, '小林', 'zh'); await rename(2, 'Ana');
  ok(/小林/.test(tags()[0]) && tags()[1] === '现场 2' && tags()[2] === 'Ana', '改名立刻生效，只改那个人', tags());
  ok(JSON.stringify(log.langs.at(-1)) === '{"1":["zh"]}' && log.restarts === 1, '改语言：本场识别立刻换，不停收音', [log.langs, log.restarts]);
  t.h.onSttStatus({ state: 'reconnecting' }); t.h.onSttStatus({ state: 'listening' }); await say(1, 1, C, 'zh');
  ok(/小林/.test(tags()[3]), '断线重连后名字还在', tags());
  await w.stop(); await sleep(20); await w.start(); await say(1, 1, B.replace('名单', '文件'), 'zh'); await say(1, 2, '这一句是第二个人在继续之后说的话，用来确认编号和名字没有变化。', 'zh');
  ok(/小林/.test(tags()[4]) && tags()[5] === '现场 2' && log.files === 0, '同一场停了再继续：名字还在，还是同一份记录', [tags(), log.files]);
  await w.stop(); await w.makeMinutes(); ok(log.minutes.speakers.join() === '小林,现场 2,Ana', '纪要用本场的名字', log.minutes.speakers);
  await sleep(3200); const first = JSON.stringify(log.rows); ok(log.rows.length === 6 && log.rows.filter((r) => r.speaker === '小林').length === 3, '第一场的记录写的是改过的名字', log.rows.map((r) => r.speaker));
  await w.restart(); await say(1, 1, A.replace('星期', '季度'), 'zh'); await say(0, 1, P.replace('hoje', 'amanhã'), 'pt');
  ok(tags().join() === '现场 1,线上 1' && log.starts === 3 && log.files === 1, '点「新会议」：两路都从 1 重新编号，写进新记录', [tags(), log.starts, log.files]);
  ok(JSON.stringify(log.langs.at(-1)) === '{}', '新会议不带上一场指定的语言', log.langs.at(-1));
  await rename(0, '老王'); await sleep(3200); w.clearAll(); await say(1, 1, C.replace('下个月', '明年'), 'zh');
  ok(tags()[0] === '老王' && log.files === 1, '收音中清空字幕：还是同一场，名字留着', [tags(), log.files]);
  await w.stop(); await sleep(3200); w.clearAll(); await w.start(); await say(1, 1, A.replace('星期', '学期'), 'zh');
  ok(tags().join() === '现场 1' && log.files === 2, '停止后清空再开始：算新的一场，从 1 开始', [tags(), log.files]);
  await w.stop(); await sleep(3200);
  ok(JSON.stringify(log.rows.slice(0, 6)) === first && log.rows.map((r) => r.speaker).slice(6).join() === '老王,线上 1,老王,现场 1', '以前写好的记录不变，后面每场用自己的名字', log.rows.map((r) => r.speaker));
  ok(JSON.stringify({ speakerProfiles: t.cfg.speakerProfiles, chLangs: t.cfg.chLangs }) === JSON.stringify(OLD) && !log.sets.some((p) => 'speakerProfiles' in p || 'chLangs' in p), '设置文件里的旧名字没动，也没写入新名字', log.sets);
  t.close(); const u = await open(CFG()); await u.w.start(); await u.say(1, 1, A, 'zh'); ok(u.tags().join() === '现场 1', '重新打开软件：从 1 开始', u.tags());
  // 失败的那句：不写空记录，能重试
  u.h.onTrDone({ id: 1, tr: {}, error: true }); u.close();
  console.log(fails ? fails + ' 项没通过' : '全部通过'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
