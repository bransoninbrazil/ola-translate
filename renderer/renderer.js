/* global api */
const $ = (id) => document.getElementById(id);
const LANGS = ['pt', 'zh', 'en'];
const SRC_LABEL = { 0: '线上', 1: '现场' };   // 0 = 系统声音（通话/会议软件），1 = 麦克风
const COLORS = ['#f59e0b', '#34d399', '#60a5fa', '#f472b6', '#a78bfa', '#f87171', '#2dd4bf', '#facc15'];
const MAX_CHARS = 220;       // 一直说不停时，超过这么长也强制断句翻译
const TR_WAIT_MS = 1200;      // 还可能接着变的行：等它稳定这么久再翻译，免得每接一段就整行重翻（每次都扣积分）
const TR_WAIT_MAX = 5000;     // 最多等这么久，一直在说也先翻一次
const CONTEXT_ROWS = 4;      // 翻译时附带的前文句数
// 同一个人的小停顿：接在同一行里继续说，整行重新翻译；换了人、停得久或太长才另起一行
const MERGE_GAP_MS = 2500;
const MERGE_MAX = 160;
// 按句断行：识别的停顿（endpoint）不等于一句说完，先攒着，说完整了、够长了才成一行
const MIN_ZH = 20;             // 中文一行至少这么多个字（不算标点）
const MIN_OTHER = 50;          // 葡语 / 英语一行至少这么多个字符
const QUIET_MS = 1800;         // 停顿后这么久没有新内容：不够长也出一行
const STALL_MS = 6000;         // 一直没收到停顿信号（例如断线）时的兜底
// 两路声音（通话 + 麦克风）听到同一句：几秒内内容相近就当成一句，只留先出来的那一行
const ECHO_MS = 8000;
const ECHO_TELL = 3;           // 麦克风连着这么多句都是电脑里的声音：提醒一次
const ECHO_DICE = 0.55;
const ECHO_COVER = 0.7;
// 多人交织：几秒内说话人来回切换就先收进「多人交织讨论」框，说完后按人分开再翻译（延后补上，紫色）
const WEAVE_WINDOW_MS = 5000;
const WEAVE_SWITCHES = 3;      // 5 秒内来回换人 3 次（A→B→A→B）才算交织
const WEAVE_MAX = 500;

let cfg = {};
let running = false;
let sampleMode=false;
let audio = null;            // { ctx, node, streams }
let channelMap = [0];        // worklet 声道序号 -> 逻辑音源(0=系统,1=麦克风)
const rows = [];             // { id, key, src, text, tr:{}, done, el }
const live = {};             // 逻辑音源 -> { speaker, text, langVotes:{}, interim:{text,speaker,lang} }
// 说话人的名字和语言只属于当前这场会议，不存盘：{ key: { name, langs:[第一母语, …] } }
// 设置文件里旧版存下的 speakerProfiles / chLangs 不再读取，也不删
let speakers = {};
const speakerOrder = [];     // key 出现顺序（决定颜色）
let nextId = 1;

// ---------------- 初始化 ----------------
(async function init() {
  cfg = await api.getConfig();
  applyLayout();
  $('source').value = cfg.source;
  $('opacity').value = cfg.opacity;
  markContextBtn();
  renderEmpty();
  bindUi();
  bindSpeakerPop();
  setupOla();
  loadRates(); setInterval(paintCost, 10000);
})();

function applyLayout() {
  const r = document.documentElement.style;
  const [a, b, c] = cfg.cols; $('fontValue').textContent = cfg.fontSize + ' px';
  r.setProperty('--c0', `${a}fr`); r.setProperty('--c1', `${b}fr`); r.setProperty('--c2', `${c}fr`);
  r.setProperty('--fs', `${cfg.fontSize}px`);
}

function enterSample(){
 if(rows.length||running||starting||sampleMode)return;
 closePanels();issue('');sampleMode=true;document.body.classList.add('sample');
 $('btnStart').innerHTML=ico('close')+'<span>退出示例</span>';
 $('btnStart').setAttribute('aria-label',$('btnStart').title='退出示例');
 $('status').textContent='示例对话';$('duration').textContent='00:00';$('source').disabled=true;
 paintWave(.92,true);
 SAMPLE_DATA.forEach(([src,pt,zh,en],i)=>{
  const row=addRow('sample:'+['Ana','小林','Leo','Ana'][i],src,{pt,zh,en}[src],new Date(2026,11,14,9,20+i));
  updateRow({id:row.id,tr:{pt,zh,en},done:true});
 });
 $('latency').textContent='';
}
function exitSample(){
 if(!sampleMode)return;
 sampleMode=false;document.body.classList.remove('sample');$('source').disabled=false;
 speakerOrder.length=0;clearAll();setRun(false);setStatus('idle');
}
function renderEmpty() {
  if (rows.length) return updateIdle();
  $('rows').innerHTML='<div class="empty"><div class="friends">'+art(3)+art(1)+art(0)+art(2)+'<span class="spark s1">'+ico('spark')+'</span><span class="spark s2">'+ico('spark')+'</span><span class="miniWave">'+waveShape.slice(4,20).map(v=>'<i style="height:'+(4+v*18)+'px"></i>').join('')+'</span></div><strong>'+(running?'我在听，请说话':'准备好听你说话了')+'</strong><p>'+(running?'识别到的原话和译文会在这里同步出现。':'原话和两种译文会逐句对齐。')+'</p><div class="dockSlot"></div><p class="costHint"></p>'+(!running&&!preview?'<button id="sampleStart">先看看示例对话</button>':'')+(!running?'<div id="lastMeeting" hidden></div>':'')+'</div>';
  if($('sampleStart'))$('sampleStart').onclick=enterSample;
  updateIdle();paintCost();
  if(!running)showLastMeeting();
}
async function showLastMeeting(){
  if(!api.recentLogs)return;
  let list=[];try{list=await api.recentLogs()}catch{}
  const box=$('lastMeeting');if(!box||!list.length)return;
  const m=list[0],st=new Date(m.start),now=new Date();
  const day=st.toDateString()===now.toDateString()?'今天':new Date(now-864e5).toDateString()===st.toDateString()?'昨天':(st.getMonth()+1)+'月'+st.getDate()+'日';
  const hm=st.toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit'});
  const mins=Math.max(1,Math.round((m.end-m.start)/60000));
  box.innerHTML='<button>'+ico('recent')+'<span class="lbl">上次会议</span><b>'+escapeHtml(m.title||(m.lines+' 句转写'))+'</b><span class="spacer"></span><span class="when">'+day+' '+hm+' · '+mins+' 分钟</span>'+ico('right')+'</button>';
  box.hidden=false;box.querySelector('button').onclick=()=>api.openFile(m.file);
}
// ---------------- UI ----------------
function bindUi() {
  $('btnAbout').onclick = () => api.showAbout();
  if ($('btnUpdate')) $('btnUpdate').onclick = async () => {
    const r = await api.checkUpdate();
    if (r.via === 'hub') toast('已打开 CREADUCK-API 商城');
    else if (r.via === 'none') toast('请安装 CREADUCK-API，在 gitmefive 商城里更新');
  };
  $('btnStart').onclick = () => (sampleMode?exitSample():running ? stop() : start());
  $('btnRestart').innerHTML = ico('plus') + '<span>新会议</span>'; $('btnRestart').onclick = askRestart;
  $('btnClose').onclick = () => api.close();
  $('btnCollapse').onclick = toggleCollapse;
  $('btnPin').classList.toggle('on', cfg.pinned !== false);
  $('btnPin').onclick = async () => { cfg.pinned = await api.pin(cfg.pinned === false); $('btnPin').classList.toggle('on', cfg.pinned); toast(cfg.pinned ? '已置顶' : '已取消置顶'); };
  $('btnRec').onclick = async () => { $('btnRec').disabled=true; try { await (recorder ? stopRec() : startRec()); } catch {toast('录音操作失败，请检查输入设备和保存位置')} finally { $('btnRec').disabled=false } };
  $('btnMinutes').onclick = makeMinutes;
  $('btnHistory').onclick = () => api.openLogs();
  $('dockContext').onclick = () => ($('contextPanel').hidden ? openContext() : ($('contextPanel').hidden = true));
  $('meetingTitle').addEventListener('mousedown', (e) => e.stopPropagation());
  $('meetingTitle').onclick = (e) => { e.stopPropagation(); openContext(); };
  $('minutesCopy').onclick = () => { const t=$('minutesBody').dataset.md||''; navigator.clipboard?.writeText(t).then(()=>toast('已复制纪要')).catch(()=>toast('可选中文字手动复制')); };
  // 顶栏空白处 / 收起后的细栏：单击 = 收起/展开，按住拖动 = 移动窗口
  ['ticker', 'grip'].forEach((id) => clickOrDrag($(id), toggleCollapse));
  $('btnClear').onclick = askClear;
  $('btnSettings').onclick = () => ($('settings').hidden ? openSettings() : ($('settings').hidden = true));
  $('btnContext').onclick = () => ($('contextPanel').hidden ? openContext() : ($('contextPanel').hidden = true));
  $('btnContextSave').onclick = saveContext;
  $('btnContextClear').onclick = () => { $('meetingContext').value = ''; };
  $('btnFontUp').onclick = () => setFont(cfg.fontSize + 1);
  $('btnFontDown').onclick = () => setFont(cfg.fontSize - 1);
  $('opacity').oninput = (e) => {cfg.opacity=Number(e.target.value);api.setConfig({opacity:cfg.opacity})};
  $('source').onchange = async (e) => {
    cfg = await api.setConfig({ source: e.target.value }); paintCost();
    if (running) { await stop(); await start(); }
  };
  $('btnSave').onclick = saveSettings;
  $('btnLogs').onclick = () => api.openLogs();
  $('btnLogDir').onclick = async () => {
    const r = await api.pickLogDir();
    if (!r || r.canceled) return;
    if (r.error) { toast(escapeHtml(r.error)); return; }
    showLogDir(r); toast('记录会保存到：' + escapeHtml(shortPath(r.dir, 40)), 5000);
  };
  $('btnLogDirReset').onclick = async () => { const r = await api.resetLogDir(); showLogDir(r); toast('已恢复默认：' + escapeHtml(shortPath(r.dir, 40)), 4000); };
  $('btnPrivacy').onclick = () => api.openPrivacy();
  $('btnVocabSogou').onclick = async () => {
    vocabMsg('正在读取本机搜狗词库…');
    const res = await api.vocabSogou();
    if (res.error) { vocabMsg(`${res.error}。也可以点「导入文件…」：搜狗偏好设置 › 词库 › 导出备份（.bin），或 .scel / .txt。`); return; }
    showVocab(res.stats);
    vocabMsg(`✓ 从本机搜狗词库读到 ${res.found} 个词，新增 ${res.added} 个。以后每次打开会自动同步搜狗新学的词。`);
  };
  $('btnVocabImport').onclick = async () => {
    const res = await api.vocabImport();
    if (!res) return;
    if (res.error) { vocabMsg(`导入失败：${res.error}`); return; }
    showVocab(res.stats);
    vocabMsg(`✓ 读到 ${res.found} 个词，新增 ${res.added} 个。`);
  };
  $('btnSpkReset').onclick = () => confirmAction('清除本场的说话人设置？','这场会议里改过的名字和语言会恢复成自动编号，已保存的记录不变。',() => {
    setSpeakers({});
    document.querySelectorAll('.tag[data-key]').forEach((t) => { t.innerHTML = tagInner(t.dataset.key); });
    updateTicker();toast('已清除说话人设置');
  });
  $('btnVocabClear').onclick = () => confirmAction('清空词库？','将清除这个版本中已导入的词汇。',async()=>{showVocab(await api.vocabClear());toast('已清空词库')});
  $('vocabEnabled').onchange = async (e) => showVocab(await api.vocabEnable(e.target.checked));
  setupFollow();

  // 点说话人标签改名
  document.addEventListener('click', (e) => {
    const tag = e.target.closest('.tag[data-key]');
    if (tag) { if(sampleMode)toast('示例人物不可编辑');else openSpeaker(tag); return; }
    if (!e.target.closest('#spkPop')) $('spkPop').hidden = true;
  });

  document.addEventListener('keydown', (e) => {
    if (!e.metaKey && !e.ctrlKey) return;
    if(e.target.closest('input,textarea,select') && e.key!=='j') return;
    if (e.key === 'Enter') { e.preventDefault(); running ? stop() : start(); }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); setFont(cfg.fontSize + 1); }
    if (e.key === '-') { e.preventDefault(); setFont(cfg.fontSize - 1); }
    if (e.key === 'k') { e.preventDefault(); askClear(); }
    if (e.key === 'j') { e.preventDefault(); toggleCollapse(); }
  });

  // 拖动分隔线调整三栏宽度
  document.querySelectorAll('.divider').forEach((d) => {
    d.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const i = Number(d.dataset.i);
      const total = $('cols-head').clientWidth || window.innerWidth;
      const startX = e.clientX;
      const start0 = [...cfg.cols];
      const sum = start0.reduce((a, b) => a + b, 0);
      const move = (ev) => {
        const dx = Math.min(start0[i+1]-14,Math.max(14-start0[i],((ev.clientX - startX) / total) * sum));
        const c = [...start0];
        c[i] = Math.max(10, start0[i] + dx);
        c[i + 1] = Math.max(10, start0[i + 1] - dx);
        cfg.cols = c; applyLayout();
      };
      const up = () => {
        window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
        api.setConfig({ cols: cfg.cols.map((x) => Math.round(x)) });
      };
      window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
    });
  });
}

function setFont(px) {
  cfg.fontSize = Math.max(11, Math.min(32, px));
  applyLayout();
  api.setConfig({ fontSize: cfg.fontSize });
}

async function openSettings(tab='base') {
  if(collapsed)toggleCollapse(); closePanels();openTab(tab);$('settings').hidden=false;
  $('contextPanel').hidden = true;
  ['endpointingMs', 'keyterms', 'glossary'].forEach((k) => { $(k).value = cfg[k] ?? ''; });
  $('saveLog').checked = !!cfg.saveLog;
  api.logDirInfo().then(showLogDir).catch(() => {});
  if (api.appVersion) api.appVersion().then((v) => { $('appVersion').textContent = 'Olá 翻译 ' + v; }).catch(() => {});
  document.querySelectorAll('.sttLang').forEach((c) => { c.checked = (cfg.sttLangs || ['pt', 'zh', 'en']).includes(c.value); });
  $('sttStrict').checked = cfg.sttStrict !== false;
  if (api.cdkSnapshot) { await loadCdk(false); loadCdk(true); }
  showVocab(await api.vocabStats());
  vocabMsg('');
  await fillMics();
}

// 记录保存位置：路径太长时中间省略，悬停看完整路径
function shortPath(p, max = 48) { // max 按半角宽度算，汉字算 2
  p = String(p || '').replace(/^\/Users\/[^/]+/, '~');
  const ch = [...p], w = (c) => (/[\u2e80-\uffff]/.test(c) ? 2 : 1);
  if (ch.reduce((n, c) => n + w(c), 0) <= max) return p;
  let head = '', tail = '', hw = 0, tw = 0, i = 0, j = ch.length - 1;
  while (j >= i && tw + w(ch[j]) <= max * 0.6) { tw += w(ch[j]); tail = ch[j--] + tail; }
  while (i <= j && hw + w(ch[i]) <= max - tw - 1) { hw += w(ch[i]); head += ch[i++]; }
  return head + '…' + tail;
}
function showLogDir(info) {
  if (!info || !info.dir) return;
  const el = $('logDirPath');
  el.textContent = '保存到 ' + shortPath(info.dir); el.title = info.dir;
  $('btnLogDirReset').hidden = !info.custom;
}
function vocabMsg(t) { $('vocabMsg').textContent = t; }
function showVocab(st) {
  $('vocabEnabled').checked = !!st.enabled;
  const src = (st.sources || []).map((s) => `${s.label} ${s.count}`).join('、');
  $('vocabInfo').textContent = st.total ? `共 ${st.total} 个词${src ? `（${src}）` : ''}${st.autoSync ? ' · 自动同步搜狗' : ''}` : '未导入';
  $('vocabInfo').title = (st.sample || []).join('、');
  $('btnVocabSogou').disabled = !st.sogouAvailable;
  $('btnVocabSogou').title = st.sogouAvailable ? '' : '这台 Mac 上没找到搜狗输入法';
}
function openContext() {
  closePanels();
  $('settings').hidden = true;
  $('meetingContext').value = cfg.meetingContext || '';
  $('contextPanel').hidden = false;
  $('meetingContext').focus();
}

async function saveContext() {
  cfg = await api.setConfig({ meetingContext: $('meetingContext').value.trim() });
  $('contextPanel').hidden = true;
  markContextBtn();
}

function markContextBtn() {
  const has=!!(cfg.meetingContext || '').trim();
  $('btnContext').classList.toggle('has', has);$('dockContext').classList.toggle('has', has);
  $('meetingTitle').textContent = meetingTitle() || '新的会议';
}
function meetingTitle() {
  const t = String(cfg.meetingContext || '').trim().split(/[\n。.!?！？；;]/)[0].replace(/^(例[:：]|主题[:：])/, '').trim();
  return t.length > 24 ? t.slice(0, 24) + '…' : t;
}

async function fillMics() {
  const sel = $('micDeviceId');
  let devs=[];
  if(!preview)try{devs=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput')}catch{}
  if(!devs.some(d=>d.deviceId==='default'))devs.unshift({deviceId:'default',label:'系统默认麦克风'});
  devs=devs.filter(d=>d.deviceId);
  sel.innerHTML = devs.map((d) => `<option value="${escapeHtml(d.deviceId)}">${escapeHtml(d.label || d.deviceId)}</option>`).join('');
  sel.value = devs.some((d) => d.deviceId === cfg.micDeviceId) ? cfg.micDeviceId : 'default';
}

async function saveSettings() {
  const patch = {};
  ['keyterms', 'glossary', 'micDeviceId'].forEach((k) => { patch[k] = $(k).value.trim(); });
  patch.endpointingMs = Math.max(100,Math.min(2000,Number($('endpointingMs').value)||800));
  patch.saveLog = $('saveLog').checked;
  patch.sttLangs = [...document.querySelectorAll('.sttLang')].filter((c) => c.checked).map((c) => c.value);
  if (!patch.sttLangs.length) patch.sttLangs = ['pt', 'zh', 'en'];
  patch.sttStrict = $('sttStrict').checked;
  cfg = await api.setConfig(patch);issue('');toast(preview?'已更新本次演示设置':'设置已保存');
  $('settings').hidden = true;
  if (running) { await stop(); await start(); }
}

function setStatus(state, msg) {
  $('dot').className = `dot ${state}`;
  const text = { idle: '准备就绪', connecting: '连接中', listening: '正在听', reconnecting: '重连中', error: '连接异常' }[state] || '待连接';
  $('status').textContent = text; $('status').title = text;
  if(state==='error'){
   let m=String(msg||'');
   if(/登录|key|auth|401|403/i.test(m)) issue('语音识别需要登录 CreaDuck，请在设置中登录。');
   else if(/402|balance|credit|积分/i.test(m))issue('CreaDuck 积分不足，请在设置中充值。');
   else if(/系统声音|media|denied|mic|权限|audio/i.test(m))issue('无法获取音频，请检查麦克风和系统录音权限。','sound');
   else issue('语音识别暂时不可用，请检查网络和 CreaDuck 账号。');
  }
}
// ---------------- 音频采集 ----------------
async function getSystemStream() {
  const s = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
  s.getVideoTracks().forEach((t) => t.stop());
  const a = s.getAudioTracks()[0];
  if (!a || a.readyState === 'ended') {
    throw new Error('拿不到系统声音：请在「系统设置 → 隐私与安全性 → 屏幕与系统录音」里允许本应用，然后重启应用');
  }
  return new MediaStream([a]);
}

async function getMicStream() {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: cfg.micDeviceId && cfg.micDeviceId !== 'default' ? { exact: cfg.micDeviceId } : undefined,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });
}

let starting=false;
async function start() {
  if (sampleMode)return exitSample();
  if (running || starting || restarting) return;
  if(preview)return window.olaDemo.start();
  const cdOk=!api.cdState||(await api.cdState()).connected;
  if(!cdOk){
    await openSettings();toast('请先登录 CreaDuck，识别和翻译都要用它');return;
  }
  const streams={};let ctx=null;starting=true;
  $('btnStart').disabled=true;closePanels();issue('');
  $('settings').hidden = true;
  $('contextPanel').hidden = true;
  setStatus('connecting');
  try {
    const src = cfg.source;

    if (src === 'system' || src === 'both') streams.sys = await getSystemStream();
    if (src === 'mic' || src === 'both') streams.mic = await getMicStream();

    ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.audioWorklet.addModule('pcm-worklet.js');

    const inputs = [];
    if (streams.sys) inputs.push({ logical: 0, node: ctx.createMediaStreamSource(streams.sys) });
    if (streams.mic) inputs.push({ logical: 1, node: ctx.createMediaStreamSource(streams.mic) });
    channelMap = inputs.map((x) => x.logical);
    const n = inputs.length;

    const node = new AudioWorkletNode(ctx, 'pcm-worklet', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
      channelCount: n, channelCountMode: 'explicit', channelInterpretation: n === 2 ? 'discrete' : 'speakers',
      processorOptions: { channels: n },
    });
    if (n === 2) {
      const merger = ctx.createChannelMerger(2);
      inputs[0].node.connect(merger, 0, 0);
      inputs[1].node.connect(merger, 0, 1);
      merger.connect(node);
    } else {
      inputs[0].node.connect(node);
    }
    const recDest = ctx.createMediaStreamDestination(); // 录音用：所有音源混在一起
    inputs.forEach((x) => x.node.connect(recDest));
    const mute = ctx.createGain(); mute.gain.value = 0;
    node.connect(mute).connect(ctx.destination);

    node.port.onmessage = ({ data }) => {
      data.pcm.forEach((buf, i) => api.sttAudio(channelMap[i], buf));
      showLevels(data.level);
    };

    // 同一场会议里停了再开：上次没出完的话先出掉，名字留着
    Object.keys(live).forEach((ch) => { clearTimeout(live[ch].quiet); flush(Number(ch)); endWeave(Number(ch)); delete live[ch]; });
    echoRun = 0; echoTold = false;
    const ok = await api.sttStart({ channels: channelMap });
    if (!ok) { await teardown({ ctx, streams }); openSettings(); return; }
    audio = { ctx, node, streams, recDest };
    running = true; run = { at: Date.now(), calls: 0, streams: channelMap.length };
    setRun(true); loadRates();
  } catch (err) {
    await teardown({ctx,streams});setStatus('error', err.message || String(err));
  } finally {starting=false;$('btnStart').disabled=false}
}

async function teardown(a) {
  if (!a) return;
  Object.values(a.streams || {}).forEach((s) => s.getTracks().forEach((t) => t.stop()));
  try { await a.ctx.close(); } catch { /* ignore */ }
}

// 「新会议」：当前内容存进记录 → 清空 → 新的记录文件 → 马上开始（会议背景保留，说话人从 1 重新编号）
let stoppedAt = 0, restarting = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function askRestart() {
  if (running || starting || restarting || sampleMode || !rows.length) return;
  confirmAction('开始新会议？', '当前内容会保存到记录里，界面会清空并马上开始新会议的翻译。', restart);
}
async function restart() {
  if (running || starting || restarting) return;
  restarting = true; $('btnRestart').disabled = $('btnStart').disabled = true;
  try {
    await sleep(Math.max(0, stoppedAt + 1700 - Date.now()));   // 旧连接收尾：最后几个字别落进新的一场
    Object.keys(live).forEach((ch) => { clearTimeout(live[ch].quiet); flush(Number(ch)); endWeave(Number(ch)); delete live[ch]; });
    rows.forEach((r) => { if (!r.sealed) sealRow(r); });
    for (let i = 0; i < 25 && rows.some((r) => !r.done); i++) await sleep(200);   // 等还没回来的译文，最多 5 秒
    rows.forEach((r) => {   // 没翻出来的也把原话记下
      if (r.logged) return;
      r.logged = true; api.logRow({ text: r.text, src: r.src, tr: { ...(r.prevTr || {}), ...r.tr }, speaker: speakerLabel(r.key) });
    });
    clearAll(); renderLive();
  } finally { restarting = false; $('btnRestart').disabled = $('btnStart').disabled = false; }
  await start();
}

async function stop() {
  if (!running) return;
  if(preview)return window.olaDemo.stop();
  if (recorder) await stopRec();
  running = false; stoppedAt = Date.now(); run = null;
  api.sttStop();
  await teardown(audio);
  audio = null;
  Object.keys(live).forEach((ch) => { flush(Number(ch)); endWeave(Number(ch)); });
  rows.forEach((r) => { if (!r.sealed) sealRow(r); });
  showLevels([]);
  setRun(false);setStatus('idle');renderLive();
}
function showLevels(level){
 const peak=Math.max(0,...(level||[]));
 paintWave(Math.min(1,Math.sqrt(peak)*1.8));
 $('wave').title=channelMap.map((ch,i)=>(ch?'麦克风 ':'通话 ')+Math.round(100*(level[i]||0))+'%').join(' · ');
}

function clickOrDrag(el, onClick) {
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sx = e.screenX, sy = e.screenY;
    let dragging = false;
    api.dragStart();
    const move = (ev) => {
      const dx = ev.screenX - sx, dy = ev.screenY - sy;
      if (!dragging && Math.abs(dx) + Math.abs(dy) > 4) dragging = true;
      if (dragging) api.dragMove(dx, dy);
    };
    const up = () => {
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
      if (dragging) api.dragEnd(); else onClick();
    };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  });
}

// ---------------- 提示条 ----------------
let toastTimer = null;
function toast(html, ms = 3000) {
  const t = $('toast');
  t.innerHTML = html; t.hidden = false;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  return t;
}

// ---------------- 录音 ----------------
let recorder = null, recChain = Promise.resolve();
async function startRec() {
  if(sampleMode)return toast('正在展示示例，未收音。请先退出示例。');
  if(preview)return window.olaDemo.rec();
  if (!running) await start();
  if (!running || !audio) { toast('先开始收音才能录音'); return; }
  const types = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
  const mimeType = types.find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
  const ext = mimeType.startsWith('audio/mp4') ? 'm4a' : 'webm';
  await api.recStart(ext);
  recChain = Promise.resolve();
  recorder = new MediaRecorder(audio.recDest.stream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : {});
  recorder.ondataavailable = (e) => { if (e.data && e.data.size) recChain = recChain.then(async () => api.recChunk(await e.data.arrayBuffer())); };
  recorder.start(2000);
  recordState(true);
  toast('开始录音');
}
async function stopRec() {
  const r = recorder; recorder = null;
  if (!r) return;
  await new Promise((res) => { r.onstop = res; r.stop(); });
  await recChain;
  const file = await api.recStop();
  recordState(false);
  const t = toast(`录音已保存：${escapeHtml(file.split('/').pop())}<a>在访达中显示</a>`, 8000);
  t.querySelector('a').onclick = () => api.openPath(file);
}

// ---------------- 会议纪要 ----------------
async function makeMinutes() {
  const done = rows.filter((r) => r.done || r.src);
  if (!done.length) { toast('还没有内容，开始收音后再生成纪要'); return; }
  if(sampleMode)return toast('示例纪要 · 周六上午的活动已有 12 人报名，下午三点前会发出名单。',5000);
  if(preview)return window.olaDemo.minutes();
  const lines = done.map((r) => {
    const all = { ...r.tr, [r.src]: r.text };
    return { time: r.time.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' }), speaker: speakerLabel(r.key), src: r.src, text: r.text, zh: all.zh || '' };
  });
  const speakers = [...new Set(lines.map((l) => l.speaker).filter(Boolean))];
  $('btnMinutes').disabled = true;
  toast('正在生成会议纪要…', 0);
  let res;
  try {res=await api.makeMinutes({lines,speakers})}catch{res={error:'error'}}finally{$('btnMinutes').disabled=false}
  if(res.error){issue(res.status==='login'?'还没登录 CreaDuck，登录后才能生成纪要。':res.status===401||res.status===403?'纪要生成失败，请在设置中重新登录 CreaDuck。':res.status===402?'CreaDuck 积分不足，请在设置中充值后再生成纪要。':'未能生成纪要，请检查网络或 CreaDuck 账号。');return}

  $('toast').hidden = true;
  showMinutes(res.md || '', res.file);
}

function mdToHtml(md){
  const inline=t=>escapeHtml(t).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/`(.+?)`/g,'<code>$1</code>');
  const out=[];let list=null,table=null;
  const flush=()=>{if(list){out.push('<ul>'+list.join('')+'</ul>');list=null}if(table){out.push('<table>'+table.join('')+'</table>');table=null}};
  for(const raw of md.split('\n')){
    const l=raw.trim();
    if(/^\|.*\|$/.test(l)){if(list){out.push('<ul>'+list.join('')+'</ul>');list=null}
      if(/^\|[\s:|-]+\|$/.test(l))continue;table=table||[];
      const cells=l.slice(1,-1).split('|').map(c=>c.trim());const tag=table.length?'td':'th';
      table.push('<tr>'+cells.map(c=>'<'+tag+'>'+inline(c)+'</'+tag+'>').join('')+'</tr>');continue}
    const li=l.match(/^(?:[-*•]|\d+[.)、])\s+(.*)/);
    if(li){if(table){out.push('<table>'+table.join('')+'</table>');table=null}const box=li[1].match(/^\[( |x)\]\s*(.*)/i);
      (list=list||[]).push('<li'+(box?' class="todo"':'')+'>'+(box?'<i class="box'+(box[1].trim()?' on':'')+'"></i>'+inline(box[2]):inline(li[1]))+'</li>');continue}
    flush();
    const h=l.match(/^(#{1,4})\s+(.*)/);
    if(h){out.push('<h'+(h[1].length===1?4:5)+'>'+inline(h[2])+'</h'+(h[1].length===1?4:5)+'>');continue}
    if(l)out.push('<p>'+inline(l)+'</p>');
  }
  flush();return out.join('');
}
function showMinutes(md,file){
  closePanels();
  const body=$('minutesBody');body.dataset.md=md;body.innerHTML=mdToHtml(md)||'<p class="hint">纪要内容为空。</p>';
  $('minutesOpen').hidden=!file;$('minutesOpen').onclick=()=>api.openFile(file);
  $('minutesPanel').hidden=false;body.scrollTop=0;
}

// ---------------- 收起 / 展开（收起后照常收音和翻译） ----------------
let collapsed = false;
function toggleCollapse() {
  collapsed = !collapsed;
  document.body.classList.toggle('collapsed', collapsed);
  closePanels();
  $('btnCollapse').setAttribute('aria-expanded',String(!collapsed));

  api.collapse(collapsed);
  updateTicker();
  if (!collapsed) setTimeout(scrollBottom, 50);
}
function updateTicker() {
  const last = rows.at(-1);
  if(!last){$('ticker').textContent=running?'正在听…':'点此展开翻译';return}
  const all={...last.tr,[last.src]:last.text};
  const who=(sampleMode?'示例 · ':'')+speakerLabel(last.key);
  const top=all.zh||last.text;
  const bottom=last.error?'翻译暂不可用，展开查看':(all.en&&all.en!==top?all.en:(all.pt&&all.pt!==top?all.pt:'翻译中…'));
  $('ticker').innerHTML='<div>'+(who?'<b>'+escapeHtml(who)+'</b> ':'')+escapeHtml(top)+'</div><div class="en">'+escapeHtml(bottom)+'</div>';
}
// ---------------- 费用估算：每 10 分钟约多少积分 ----------------
// 识别按音源路数和时间扣（没人说话也扣），翻译按次扣。开始前按常见语速估，开始 2 分钟后按这次实际的翻译次数估
let rates = null, run = null;                 // run：{ at, calls, streams }
const CALLS_PER_MIN = [6, 12];
async function loadRates() {
  if (!api.costRates) return;
  try { rates = await api.costRates(); } catch { rates = null; }
  paintCost();
}
function estimate() {
  if (!rates || !(rates.sttPerMin > 0)) return null;
  const streams = run ? run.streams : cfg.source === 'both' ? 2 : 1;
  const min = run ? (Date.now() - run.at) / 60000 : 0;
  const live = min >= 2, rate = live ? [run.calls / min * 0.8, run.calls / min * 1.2] : CALLS_PER_MIN;
  const stt = rates.sttPerMin * streams * 10, per = rates.perCall || 0;
  return { lo: Math.floor(stt + rate[0] * 10 * per), hi: Math.ceil(stt + rate[1] * 10 * per), streams, live, note: rates.trNote };
}
function paintCost() {
  const e = sampleMode || preview ? null : estimate();
  const n = e && (e.note ? `识别约 ${e.lo}–${e.hi} 积分 / 10 分钟` : `约 ${e.lo}–${e.hi} 积分 / 10 分钟`);
  const more = !e ? '' : e.note === 'custom' ? '，翻译走你自己的服务商' : e.note === 'unknown' ? '，翻译按所选模型另计' : '';
  $('cost').textContent = n || '';
  $('cost').title = e ? `${e.live ? '按这次实际的翻译次数估算' : '按常见语速估算'}；${e.streams === 2 ? '通话和麦克风两路都计费' : '一路收音'}${more}` : '';
  const h = document.querySelector('.costHint');
  if (h) h.textContent = n ? n + more + (e.streams === 2 ? '（只选一路收音更省）' : '') : '';
}
// ---------------- 说话人 ----------------
const multiSource = () => channelMap.length > 1;
function speakerKey(ch, sp) { return `${ch}:${sp ?? '-'}`; }
const LANG_SHORT = { pt: '葡', zh: '中', en: '英' };
const profile = (key) => speakers[key] || {};
function speakerLabel(key) {
  if(key.startsWith('sample:'))return key.slice(7);
  if (profile(key).name) return profile(key).name;
  const [ch, sp] = key.split(':');
  const base = multiSource() ? SRC_LABEL[ch] : '说话人';
  if (sp === '-') return multiSource() ? base : '';
  return `${base} ${sp}`;
}
function speakerColor(key) {
  let i = speakerOrder.indexOf(key);
  if (i < 0) { speakerOrder.push(key); i = speakerOrder.length - 1; }
  return COLORS[i % COLORS.length];
}
function tagInner(key) {
  const langs = profile(key).langs || [];
  return '<i class="avatar">'+ico('wave')+'</i>'+escapeHtml(speakerLabel(key)||'说话人') + (langs.length ? `<i class="langs">${langs.map((l) => LANG_SHORT[l]).join('')}</i>` : '');
}
function tagHtml(key) {
  const c=speakerColor(key);
  return '<span role="button" tabindex="0" class="tag" data-key="'+escapeHtml(key)+'" title="更改姓名与语言" style="--speaker:'+c+'">'+tagInner(key)+'</span>';
}
function refreshTags(key) {
  document.querySelectorAll(`.tag[data-key="${CSS.escape(key)}"]`).forEach((t) => { t.innerHTML = tagInner(key); });
}

// 说话人面板：改名 + 指定语言（按点选顺序，第一个是第一母语）
let popKey = null, popLangs = [];
function openSpeaker(tag) {
  if(sampleMode)return;
  closePanels();popKey = tag.dataset.key;
  popLangs = [...(profile(popKey).langs || [])];
  $('spkName').value = speakerLabel(popKey);
  renderPopLangs();
  const pop = $('spkPop');
  pop.hidden = false;
  const r = tag.getBoundingClientRect();
  pop.style.left = `${Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)}px`;
  pop.style.top = `${Math.min(r.bottom + 4, window.innerHeight - pop.offsetHeight - 8)}px`;
  $('spkName').focus(); $('spkName').select();
}
function renderPopLangs() {
  document.querySelectorAll('#spkPop .lang').forEach((b) => {
    const i = popLangs.indexOf(b.dataset.lang);
    b.classList.toggle('on', i >= 0);
    b.querySelector('.n').textContent = i >= 0 ? String(i + 1) : '';
  });
}
function computeChLangs(profiles) {
  const out = {};
  for (const [key, p] of Object.entries(profiles)) {
    if (!p.langs || !p.langs.length) continue;
    const ch = key.split(':')[0];
    (out[ch] ||= { first: [], rest: [] });
    out[ch].first.push(p.langs[0]);
    out[ch].rest.push(...p.langs.slice(1));
  }
  return Object.fromEntries(Object.entries(out).map(([ch, v]) => [ch, [...new Set([...v.first, ...v.rest])]]));
}
function setSpeakers(next) {
  const before = JSON.stringify(computeChLangs(speakers));
  const chLangs = computeChLangs(next);
  speakers = next;
  if (api.sttLangs) api.sttLangs(chLangs);
  if (running && JSON.stringify(chLangs) !== before) api.sttRestart(); // 不停收音，换成新语言设置
}
// 新的一场会议：说话人从 1 重新编号，上一场改的名字和语言不带过来，记录写进新文件
function beginMeeting() {
  setSpeakers({}); speakerOrder.length = 0; $('spkPop').hidden = true;
  if (api.newMeeting) api.newMeeting();
}
function saveSpeaker() {
  const profiles = { ...speakers };
  const name = $('spkName').value.trim();
  const p = { ...profiles[popKey] };
  const [ch, sp] = popKey.split(':');
  const auto = sp === '-' ? (multiSource() ? SRC_LABEL[ch] : '') : `${multiSource() ? SRC_LABEL[ch] : '说话人'} ${sp}`;
  if (name && name !== auto) p.name = name; else delete p.name;
  if (popLangs.length) p.langs = [...popLangs]; else delete p.langs;
  if (Object.keys(p).length) profiles[popKey] = p; else delete profiles[popKey];
  setSpeakers(profiles);
  refreshTags(popKey);updateTicker();
  $('spkPop').hidden = true;
}
function bindSpeakerPop() {
  document.querySelectorAll('#spkPop .lang').forEach((b) => {
    b.onclick = () => {
      const l = b.dataset.lang; const i = popLangs.indexOf(l);
      if (i >= 0) popLangs.splice(i, 1); else popLangs.push(l);
      renderPopLangs();
    };
  });
  $('spkSave').onclick = saveSpeaker;
  $('spkCancel').onclick = () => { $('spkPop').hidden = true; };
  $('spkName').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveSpeaker(); if (e.key === 'Escape') $('spkPop').hidden = true; });
}

// ---------------- 转写 → 断句 ----------------
api.onSttStatus(({ state, msg }) => {
  setStatus(state, msg);
  if (state === 'error' && running && /拒绝|key|401|402|403|auth|balance|credit/i.test(msg || '')) stop();
});

function normLang(l) {
  if (!l) return null;
  const s = l.toLowerCase();
  if (s.startsWith('zh') || s.startsWith('cmn') || s.startsWith('yue')) return 'zh';
  if (s.startsWith('pt')) return 'pt';
  if (s.startsWith('en')) return 'en';
  return null;
}

const END_RE = /[。！？!?.…]["'”’」』)）\]]*\s*$/;
const ABBR_RE = /(?:^|\s)(?:sr|sra|srs|dr|dra|mr|mrs|ms|prof|av|etc|nº|no|\p{L})\.\s*$/iu;
const hasCjk = (t) => /[\u4e00-\u9fff]/.test(t);
function longEnough(t) {
  return hasCjk(t) ? (t.match(/[\p{L}\p{N}]/gu) || []).length >= MIN_ZH : t.trim().length >= MIN_OTHER;
}
const endsSentence = (t) => END_RE.test(t) && !ABBR_RE.test(t);
const isWhole = (t) => endsSentence(t) && longEnough(t);
function newLive() { return { speaker: null, text: '', votes: {}, interim: { text: '' }, startAt: 0, paused: false, cand: null }; }

api.onSttUpdate(({ ch, finals, interim, endpoint }) => {
  const L = (live[ch] ||= newLive());
  const active = finals.some((f) => f.text) || !!(interim && interim.text);
  if (active && !L.startAt) L.startAt = Date.now();
  for (const f of finals) {
    if (!f.text) continue;
    takeFinal(ch, L, f);
    cutSentences(ch);
    if (L.text.length >= MAX_CHARS) flush(ch);
  }
  L.interim = interim || { text: '' };
  if (endpoint) {
    L.paused = true; L.cand = null;
    if (isWhole(L.text)) { flush(ch); if (L.weave) endWeave(ch); }
  }
  if (active || endpoint) armQuiet(ch);
  renderLive();
});

// 接一段定稿文字；换人时先看是不是真的换人
function takeFinal(ch, L, f) {
  const sp = f.speaker;
  if (L.text.trim() && sp && L.speaker && sp !== L.speaker) {
    if (L.paused || endsSentence(L.text)) { noteSwitch(ch); flush(ch); }   // 停顿或一句说完后换人：先把上一个人的话翻出去
    else if (!L.cand || L.cand.sp !== sp) L.cand = { sp, pos: L.text.length }; // 一句话中间换人：多半是音色认错，先不拆
  } else if (sp === L.speaker) L.cand = null;                               // 又变回来了：确实是认错，整句归原来的人
  if (!L.text.trim()) { L.speaker = sp || L.speaker; L.cand = null; L.startAt ||= Date.now(); }
  // 停顿之后接着说：外文单词之间补一个空格
  const gap = L.paused && L.text && !/\s$/.test(L.text) && /^[\p{L}\p{N}]/u.test(f.text) && !hasCjk(L.text.slice(-3) + f.text[0]);
  L.text += (gap ? ' ' : '') + f.text;
  L.paused = false;
  const lg = normLang(f.lang);
  if (lg) L.votes[lg] = (L.votes[lg] || 0) + f.text.length;
  // 新的人连续说了一小段：真的换人了，从他开口的地方拆开
  if (L.cand) {
    const tail = L.text.slice(L.cand.pos);
    if (tail.trim().length >= (hasCjk(tail) ? 6 : 20)) {
      const next = L.cand.sp, votes = lg ? { [lg]: tail.length } : {};
      L.text = L.text.slice(0, L.cand.pos); noteSwitch(ch); flush(ch);
      L.text = tail; L.speaker = next; L.votes = votes; L.startAt = Date.now();
    }
  }
}

// 一路连着说时，句子已经完整、后面又接上了新的话：在句末切开
function cutSentences(ch) {
  const L = live[ch];
  if (L.cand) return;
  const re = /[。！？!?.…]+["'”’」』)）\]]*/g;
  let m;
  while ((m = re.exec(L.text))) {
    const at = m.index + m[0].length, head = L.text.slice(0, at), rest = L.text.slice(at);
    if (!rest.trim()) return;
    if (/[.!?…]["'”’)\]]*$/.test(head) && !/^\s/.test(rest) && !hasCjk(rest[0])) continue;   // 3.5、site.com 不是句末
    if (!isWhole(head)) continue;
    const sp = L.speaker, lg = Object.keys(L.votes).sort((a, b) => L.votes[b] - L.votes[a])[0];
    L.text = head; flush(ch);
    L.text = rest; L.speaker = sp; L.votes = lg ? { [hasCjk(rest) ? 'zh' : lg]: rest.length } : {}; L.startAt = Date.now();
    re.lastIndex = 0;
  }
}

// 安静一会儿：把攒着的话出成一行
function armQuiet(ch) {
  const L = live[ch];
  clearTimeout(L.quiet);
  L.quiet = setTimeout(() => { flush(ch); if (L.weave) endWeave(ch); }, L.paused || !running ? QUIET_MS : STALL_MS);
}

function flush(ch) {
  const L = live[ch];
  if (!L) return;
  const text = L.text.replace(/\s+/g, ' ').trim();
  const { votes, speaker } = L;
  const startAt = L.startAt || Date.now();
  L.text = ''; L.votes = {}; L.speaker = null; L.cand = null; L.startAt = 0;
  if (text && /[\p{L}\p{N}]/u.test(text)) {
    const key = speakerKey(ch, speaker);
    let src = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0] || guessLang(text);
    const langs = profile(key).langs || [];
    if (langs.length && !langs.includes(src)) src = langs[0]; // 不在这个人会的语言里：按他的第一母语处理
    const fresh = dropEcho(ch, text, startAt, key);
    const online = Number(ch) === 1 && fresh ? onlineKey(ch, fresh) : null;
    if (Number(ch) === 1) noteEcho(!fresh || !!online);
    if (fresh) { placeText(ch, online || key, src, fresh, startAt); clearEcho(ch, fresh); }
  }
  renderLive();
}

// ---------------- 两路声音去重 ----------------
const normText = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const weight = (n) => n.length + (n.match(/[\u4e00-\u9fff]/g) || []).length;   // 一个汉字算两个字符
function grams(n, k) {
  const m = new Map();
  for (let i = 0; i + k <= n.length; i++) { const g = n.slice(i, i + k); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
function shared(a, b, k) {
  const A = grams(a, k), B = grams(b, k); let n = 0;
  for (const [g, c] of A) n += Math.min(c, B.get(g) || 0);
  return n;
}
function dice(a, b) {
  if (a === b) return 1;
  return a.length < 2 || b.length < 2 ? 0 : 2 * shared(a, b, 2) / (a.length + b.length - 2);
}
// a 的内容是不是已经在 b 里（容许识别差几个字；很短的话不算，免得「……可以吗？」「可以。」这种回答被当成重复）
function within(a, b) {
  if (weight(a) >= 12 && b.includes(a)) return true;
  const k = hasCjk(a) ? 2 : 3;
  return weight(a) >= 12 && a.length > k && shared(a, b, k) / (a.length - k + 1) >= ECHO_COVER;
}
const sameTalk = (a, b) => dice(a, b) >= ECHO_DICE || within(a, b) || within(b, a);
const liveText = (L) => L.text + (L.interim?.text || '');
// 麦克风先说完、电脑那一路还在攒同样的话：直接用电脑那一路的说话人
function onlineKey(ch, text) {
  const O = live[0];
  if (Number(ch) !== 1 || !O || !sameTalk(normText(text), normText(liveText(O)))) return null;
  return speakerKey(0, O.speaker || O.interim?.speaker || null);
}
function setRowKey(row, key) {
  if (row.key === key) return;
  row.key = key;
  const tag = row.el.querySelector('.tag');
  if (tag) tag.outerHTML = tagHtml(key);
}
// 返回要新出的文字；整句都是另一路已经有的就返回 ''
// key：这一路的说话人。两路内容相同，说明是电脑放出来的声音又被麦克风收到了
// （系统声音里不会混进房间里的声音），所以一律算电脑那一路（0）的人
function dropEcho(ch, text, startAt, key) {
  const own = (r) => { if (Number(ch) === 0 && !r.logged) setRowKey(r, key); };
  const others = rows.filter((r) => !r.key.startsWith('sample:') && r.ch !== Number(ch) && r.lastAt >= startAt - ECHO_MS);
  if (!others.length) return text;
  const t = normText(text), all = others.map((r) => normText(r.text)).join('');
  if (t.length <= all.length && within(t, all)) { others.forEach((r) => { const n = normText(r.text); if (sameTalk(n, t)) own(r); }); return ''; }
  const hit = others.filter((r) => { const n = normText(r.text); return dice(n, t) >= ECHO_DICE || within(n, t); });
  if (hit.length) {
    hit.forEach(own);
    if (t.length <= 1.08 * hit.reduce((n, r) => n + normText(r.text).length, 0)) return '';   // 只差一两个字不值得重翻
    const [keep, ...extra] = hit;                       // 这一路听得更完整：换掉文字，说话人还是先出来的那个
    extra.forEach((r) => { if (r.logged || r.late || r.el.classList.contains('pinnedRow')) return; clearTimeout(r.sealTimer); r.el.remove(); rows.splice(rows.indexOf(r), 1); });
    if (!keep.logged) setRowText(keep, text);
    return '';
  }
  // 开头几小句另一路已经有了：只留后面新的
  const parts = text.match(/[^，。！？；,.!?;…—]+[，。！？；,.!?;…—"'”’」』)）]*\s*/g) || [text];
  let i = 0;
  while (i < parts.length && within(normText(parts[i]), all)) i++;
  return parts.slice(i).join('').trim();
}
// 这句已经出成一行了，另一路还攒着同样的话就清掉
function clearEcho(ch, text) {
  const t = normText(text);
  for (const [c, O] of Object.entries(live)) {
    if (Number(c) === Number(ch) || !O.text.trim()) continue;
    const o = normText(O.text);
    if (o.length <= t.length * 1.1 && (dice(o, t) >= ECHO_DICE || within(o, t))) { O.text = ''; O.votes = {}; O.speaker = null; O.cand = null; O.startAt = 0; if (c === '1') noteEcho(true); }
  }
}
let echoRun = 0, echoTold = false;
function noteEcho(isEcho) {
  echoRun = isEcho ? echoRun + 1 : 0;
  if (echoRun < ECHO_TELL || echoTold || !running) return;
  echoTold = true;
  toast('麦克风在收电脑播放的声音，已自动去重；看视频时可以把收音改成「仅通话声音」或戴耳机', 9000);
}

// ---------------- 预处理：短句合并 / 多人交织 ----------------
function placeText(ch, key, src, text, startAt = Date.now()) {
  const L = live[ch];
  if (L && L.weave) {
    L.weave.parts.push({ key, src, text, at: new Date() });
    paintWeave(L.weave);
    if (L.weave.parts.reduce((n, p) => n + p.text.length, 0) > WEAVE_MAX) endWeave(ch);
    return;
  }
  const last = rows.at(-1);
  if (last && !last.sealed && !last.late && last.key === key && last.src === src && last.el.parentNode === $('rows')
    && startAt - last.lastAt < MERGE_GAP_MS && last.text.length + text.length <= MERGE_MAX
    && !isWhole(last.text)   // 上一行已经是完整的一句就不再往里接
    && !last.el.classList.contains('pinnedRow')) return mergeRow(last, text);
  addRow(key, src, text, null, { ch: Number(ch) });
}
function joinText(a, b) { return (a + (/[\u4e00-\u9fff，。？！]$/.test(a) && /^[\u4e00-\u9fff]/.test(b) ? '' : ' ') + b).trim(); }
function mergeRow(row, text) { setRowText(row, joinText(row.text, text)); }
function setRowText(row, text) {
  row.text = text;
  row.el.querySelector('.cell.' + row.src).textContent = row.text;
  row.prevTr = { ...(row.prevTr || {}), ...row.tr };   // 新译文出来前先留着旧的，不闪
  row.id = nextId++;                                   // 旧的翻译结果作废
  row.done = false;
  armSeal(row);
  queueTranslate(row);
  updateTicker(); scrollBottom();
}
// 一行「定稿」：不再接新的话，写进会议记录
function armSeal(row) { row.lastAt = Date.now(); clearTimeout(row.sealTimer); row.sealTimer = setTimeout(() => trySeal(row), MERGE_GAP_MS + 300); }
// 还有一句正在说、可能要并进这一行（或和它是同一句）：等它说完再定稿
function trySeal(row) {
  const wait = Object.values(live).some((L) => L.startAt && L.startAt - row.lastAt < MERGE_GAP_MS);
  if (wait) row.sealTimer = setTimeout(() => trySeal(row), 500); else sealRow(row);
}
function sealRow(row) {
  clearTimeout(row.sealTimer); if (row.sealed) return;
  row.sealed = true; logIfReady(row);
}
function logIfReady(row) {
  if (!row.sealed || !row.done || row.error || row.logged || row.key.startsWith('sample:') || sampleMode) return;
  row.logged = true;
  api.logRow({ text: row.text, src: row.src, tr: row.tr, speaker: speakerLabel(row.key) });
}
function noteSwitch(ch) {
  const L = live[ch], now = Date.now();
  L.switches = (L.switches || []).filter((t) => now - t < WEAVE_WINDOW_MS);
  L.switches.push(now);
  if (!L.weave && L.switches.length >= WEAVE_SWITCHES) startWeave(ch);
}
function startWeave(ch) {
  const L = live[ch];
  if(!rows.length&&$('rows').querySelector('.empty'))$('rows').innerHTML='';
  const box = document.createElement('div'); box.className = 'weave busy';
  box.innerHTML = '<div class="wh"><span class="wt">多人交织讨论</span><span class="wp"></span><span class="ws">正在分开整理…</span></div>';
  const w = { box, parts: [] };
  // 刚才已经单独出来的几句（几秒内、同一个音源）一起收回来
  const now = Date.now(); const back = [];
  while (rows.length) {
    const r = rows.at(-1);
    if (r.late || r.ch !== Number(ch) || now - r.lastAt > WEAVE_WINDOW_MS || r.el.classList.contains('pinnedRow') || r.logged || r.el.parentNode !== $('rows')) break;
    rows.pop(); clearTimeout(r.sealTimer); r.el.remove(); back.unshift({ key: r.key, src: r.src, text: r.text, at: r.time });
  }
  w.parts.push(...back);
  $('rows').appendChild(box);
  L.weave = w; paintWeave(w); scrollBottom();
}
function paintWeave(w) {
  const keys = [...new Set(w.parts.map((p) => p.key))];
  w.box.querySelector('.wp').innerHTML = keys.map(tagHtml).join('');
}
function endWeave(ch) {
  const L = live[ch]; const w = L && L.weave; if (!w) return;
  L.weave = null; L.switches = [];
  // 按人分开：同一个人的几段按时间顺序拼起来，人按第一次开口的先后排
  const groups = new Map();
  for (const p of w.parts) {
    const g = groups.get(p.key) || { key: p.key, text: '', votes: {}, at: p.at };
    g.text = joinText(g.text, p.text); g.votes[p.src] = (g.votes[p.src] || 0) + p.text.length;
    groups.set(p.key, g);
  }
  // 另一路已经出过的话不再重复
  for (const [k, g] of groups) { g.text = dropEcho(ch, g.text, g.at.getTime(), k); if (!g.text) groups.delete(k); }
  if (!groups.size) { w.box.remove(); sizeFollow(); return; }
  w.box.classList.remove('busy');
  w.box.querySelector('.ws').textContent = groups.size > 1 ? `已按 ${groups.size} 个人分开 · 延后翻译` : '延后翻译';
  for (const g of groups.values()) {
    const src = Object.keys(g.votes).sort((a, b) => g.votes[b] - g.votes[a])[0];
    addRow(g.key, src, g.text, g.at, { parent: w.box, late: true, ch: Number(ch) });
  }
  scrollBottom();
}


function guessLang(t) {
  if (/[一-鿿]/.test(t)) return 'zh';
  if (/[ãõçáéíóúâêôà]|\b(que|não|uma|para|com|você|é)\b/i.test(t)) return 'pt';
  if (/\b(the|and|is|are|you|we|this|that)\b/i.test(t)) return 'en';
  return 'pt';
}

// ---------------- 行渲染 ----------------
function cellsHtml() {
  return '<div class="cell pt"></div><div class="sep"></div><div class="cell zh"></div><div class="sep"></div><div class="cell en"></div>';
}

function addRow(key,src,text,at=null,opts={}) {
  if(!rows.length&&$('rows').querySelector('.empty'))$('rows').innerHTML='';
  const row={id:nextId++,key,src,text,tr:{},done:false,time:at||new Date(),lastAt:Date.now(),late:!!opts.late,sealed:!!opts.late,ch:opts.ch??Number(key.split(':')[0])};   // ch：实际从哪一路听来的（名字可能改挂到电脑那一路）
  const node=document.createElement('div');node.className='r'+(opts.late?' late':'');row.el=node;
  const stamp=row.time.toLocaleTimeString('zh-CN',{hour12:false,hour:'2-digit',minute:'2-digit'});
  node.innerHTML=meta(key,src,stamp,false)+'<div class="cells">'+cellsHtml()+'</div>';
  fillMeta(node,src);
  node.querySelector('.cell.'+src).textContent=text;
  for(const lg of LANGS)if(lg!==src)node.querySelector('.cell.'+lg).innerHTML='<span class="txt"></span>';
  if(opts.parent){
   opts.parent.appendChild(node);
   const i=rows.findIndex(r=>node.compareDocumentPosition(r.el)&Node.DOCUMENT_POSITION_FOLLOWING);
   if(i<0)rows.push(row);else rows.splice(i,0,row);
  }else{$('rows').appendChild(node);rows.push(row);if(!row.sealed)armSeal(row)}
  if(opts.late)node.querySelector('.meta time').insertAdjacentHTML('afterend','<span class="lateTag">延后整理</span>');
  updateIdle();scrollBottom();updateTicker();if(!sampleMode){if(row.late||isWhole(text))requestRow(row);else queueTranslate(row)}
  return row;
}
// 稳定了再翻译：每次文字变化重新计时；后面还有话正要接进来就再等等
function queueTranslate(row){
  clearTimeout(row.trTimer);row.trSince||=Date.now();
  row.trTimer=setTimeout(()=>{
    if(!rows.includes(row))return;                       // 已被去重或收进「多人交织」
    const more=Object.values(live).some(L=>L.startAt&&L.startAt-row.lastAt<MERGE_GAP_MS);
    if(more&&!row.sealed&&Date.now()-row.trSince<TR_WAIT_MAX)return queueTranslate(row);
    requestRow(row);
  },TR_WAIT_MS);
}
function requestRow(row){
  if(sampleMode||row.key.startsWith('sample:'))return;
  clearTimeout(row.trTimer);row.trSince=0;
  if(row.error)row.id=nextId++;
  row.error=false;row.done=false;row.tr={};
  row.el.querySelector('.retry')?.remove();
  for(const lg of LANGS){
    if(lg===row.src)continue;
    const cell=row.el.querySelector('.cell.'+lg);
    cell.classList.remove('err');cell.classList.add('pending');cell.querySelector('.txt').textContent=(row.prevTr&&row.prevTr[lg])||'翻译中…'
  }
  const context=rows.slice(0,rows.indexOf(row)).filter(r=>r.done&&!r.error).slice(-CONTEXT_ROWS).map(r=>{
   const all={...r.tr,[r.src]:r.text};
   return {speaker:speakerLabel(r.key),pt:all.pt||'',zh:all.zh||'',en:all.en||''}
  });
  if(run)run.calls++;
  api.translate({id:row.id,text:row.text,src:row.src,speaker:speakerLabel(row.key),context,log:false});
}
function updateRow({id,tr,done,error,ms,status}) {
 const row=rows.find(r=>r.id===id);
 if(!row||row.done)return;
 if(error)row.tr={};else Object.assign(row.tr,tr||{});
 for(const lg of LANGS){
  if(lg===row.src)continue;
  const cell=row.el.querySelector('.cell.'+lg);
  cell.querySelector('.txt').textContent=row.tr[lg]||(row.prevTr&&row.prevTr[lg])||(done?'—':'翻译中…');
  cell.classList.toggle('pending',!done&&!row.tr[lg]);cell.classList.toggle('err',!!error)
 }
 if(done){
  row.done=true;row.error=!!error;if(!error)row.prevTr=null;logIfReady(row);
  if(error){
   issue(friendlyError(status));row.el.querySelector('.meta').insertAdjacentHTML('beforeend','<button class="retry">重试翻译</button>');
  }
  if(ms)$('latency').innerHTML=ico('time')+'<span>延迟 '+(ms/1000).toFixed(1)+' s</span>';
 }
 updateTicker();scrollBottom();
}
api.onTrPartial((p) => updateRow({ ...p, done: false }));
api.onTrDone((p) => updateRow({ ...p, done: true }));

function renderLive() {
  const shown = Object.entries(live).filter(([, L]) => liveText(L).trim());
  const html = shown
    .filter(([ch, L]) => {   // 麦克风又听了一遍电脑里的声音：只显示电脑那一路
      const n = normText(liveText(L)), other = shown.find(([c]) => c !== ch);
      if (ch === '1' && other) {
        const o = normText(liveText(other[1]));
        const early = Math.min(weight(n), weight(o)) < 12 && Math.abs(L.startAt - other[1].startAt) < 2500; // 刚开口还比不出来，先不显示
        if (weight(n) < 12 || early || sameTalk(n, o)) return false;
      }
      const past = rows.filter((r) => r.ch !== Number(ch) && r.lastAt >= L.startAt - ECHO_MS).map((r) => normText(r.text)).join('');
      return !(past && within(n, past));
    })
    .map(([ch, L]) => {
      const sp = L.speaker || (L.interim && L.interim.speaker);
      const lang = normLang(L.interim && L.interim.lang) || Object.keys(L.votes).sort((a, b) => L.votes[b] - L.votes[a])[0] || 'pt';
      const text=escapeHtml(L.text+(L.interim?.text||''));
      const key=speakerKey(ch,sp);
      const parts=LANGS.map(lg=>'<div class="cell '+lg+(lg===lang?' orig':' pending')+'" data-label="'+locales[lg]+'">'+(lg===lang?text+'<i class="caret"></i>':'<span class="dots">···</span>')+'</div>');
      return '<div class="r">'+meta(key,lang,'',true)+'<div class="cells">'+parts.join('<div class="sep"></div>')+'</div></div>';

    }).join('');
  $('live').innerHTML = html;document.body.classList.toggle('talking',!!html);
  scrollBottom();
}

function clearAll() {
  if(sampleMode)return exitSample();
  rows.forEach((r) => clearTimeout(r.sealTimer));Object.values(live).forEach((L) => { L.weave = null; L.switches = []; });
  rows.length = 0;issue('');$('latency').textContent='';resumeFollow(false);updateTicker();
  $('rows').innerHTML = '';
  if (!running) { clockBase = 0; clockOffset = 0; tick(); beginMeeting(); }   // 停着时清空 = 这场结束，下次开始是新的一场
  renderEmpty();
}

// ---------------- 跟随最新一句（像看歌词）----------------
// 1) 注视线：最新一句的底边停在窗口的这个高度（默认 70%），右边的小圆点可以上下拖动调整；
// 2) 手动翻看时暂停跟随，停手 2 秒后自动回到最新；
// 3) 点选某一句就一直停在那里（高亮），再点一次那一句或点「继续滚动」才恢复，并回到最新。
const follow = { mode: 'auto', timer: null, pinned: null };   // mode: auto | manual | pinned
const RESUME_MS = 2000;
function focusFrac() { const f = Number(cfg && cfg.focusPos); return f >= 0.2 && f <= 0.9 ? f : 0.7; }
function hasRows() { return !$('rows').querySelector('.empty') && !!($('rows').querySelector('.r') || $('live').firstElementChild); }
function latestEl() {
  const lv = $('live');
  if (lv.lastElementChild) return lv.lastElementChild;
  const tail = $('rows').lastElementChild;
  if (tail && tail.classList.contains('weave')) return tail;
  const rs = $('rows').querySelectorAll('.r');
  return rs[rs.length - 1] || null;
}
// 底部留白：让最后一句也能停在注视线上，而不是贴着窗口底边
function sizeFollow() {
  const sc = $('scroller'), sp = $('followSpacer'), fl = $('focusLine');
  const on = hasRows();
  if (sp) sp.style.height = on ? Math.max(0, Math.round(sc.clientHeight * (1 - focusFrac()) - 12)) + 'px' : '0px';
  if (fl) { fl.hidden = !on || collapsed; fl.style.top = Math.round(sc.offsetTop + sc.clientHeight * focusFrac()) + 'px'; }
}
function followTarget() {
  const sc = $('scroller'), el = latestEl();
  if (!el) return 0;
  const bottom = el.getBoundingClientRect().bottom - sc.getBoundingClientRect().top + sc.scrollTop;
  return Math.max(0, Math.min(bottom - sc.clientHeight * focusFrac(), sc.scrollHeight - sc.clientHeight));
}
function scrollBottom(smooth = true) {
  sizeFollow();
  if (follow.mode !== 'auto') return;
  const sc = $('scroller'), top = followTarget();
  if (Math.abs(sc.scrollTop - top) < 2) return;
  sc.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
}
function showJump() {
  const b = $('btnJump');
  b.hidden = follow.mode === 'auto';
  const lbl = follow.mode === 'pinned' ? '继续滚动' : '最新';
  const t = [...b.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
  if (t) t.textContent = lbl; else b.append(lbl);
  b.title = follow.mode === 'pinned' ? '已停在选中的这一句，点这里或再点一次那一句恢复自动滚动' : '停手 2 秒后会自动回到最新';
}
function resumeFollow(smooth = true) {
  clearTimeout(follow.timer);
  if (follow.pinned) follow.pinned.classList.remove('pinnedRow');
  follow.pinned = null; follow.mode = 'auto';
  showJump(); scrollBottom(smooth);
}
function userScrolled() {
  if (follow.mode === 'pinned') return;
  follow.mode = 'manual'; showJump();
  clearTimeout(follow.timer);
  follow.timer = setTimeout(() => { if (follow.mode === 'manual') resumeFollow(); }, RESUME_MS);
}
function pinRow(el) {
  if (follow.pinned === el) return resumeFollow();
  if (follow.pinned) follow.pinned.classList.remove('pinnedRow');
  clearTimeout(follow.timer);
  follow.pinned = el; el.classList.add('pinnedRow'); follow.mode = 'pinned'; showJump();
}
function setupFollow() {
  const sc = $('scroller');
  if (!$('followSpacer')) sc.insertAdjacentHTML('beforeend', '<div id="followSpacer" aria-hidden="true"></div>');
  if (!$('focusLine')) sc.insertAdjacentHTML('afterend', '<div id="focusLine" hidden><b title="拖动调整注视线：最新一句会停在这个高度">⋮</b><i></i></div>');
  $('btnJump').onclick = () => resumeFollow();
  // 只有人手的滚动才算「翻看」：滚轮 / 触控板、拖滚动条、键盘翻页
  sc.addEventListener('wheel', userScrolled, { passive: true });
  sc.addEventListener('touchmove', userScrolled, { passive: true });
  sc.addEventListener('pointerdown', (e) => { if (e.offsetX > sc.clientWidth) userScrolled(); });
  sc.addEventListener('keydown', (e) => { if (['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(e.key)) userScrolled(); });
  // 点选一句：停在这里；再点一次恢复（点复制、重试、说话人标签和选文字时不算）
  $('rows').addEventListener('click', (e) => {
    const row = e.target.closest('.r');
    if (!row || e.target.closest('button,.tag,a,input,select,textarea')) return;
    if (String(window.getSelection && window.getSelection()).trim()) return;
    pinRow(row);
  });
  // 拖动注视线
  const fl = $('focusLine'), grip = fl.querySelector('b');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); fl.classList.add('drag');
    const move = (ev) => {
      const r = sc.getBoundingClientRect();
      cfg.focusPos = Math.min(0.9, Math.max(0.2, (ev.clientY - r.top) / r.height));
      sizeFollow(); if (follow.mode === 'auto') scrollBottom(false);
    };
    const up = () => {
      fl.classList.remove('drag'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up);
      api.setConfig({ focusPos: Math.round(cfg.focusPos * 100) / 100 });
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
  });
  window.addEventListener('resize', () => scrollBottom(false));
  showJump(); sizeFollow();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------- 设置 → 服务：CreaDuck 账号、版本、每一步的模型（CreaDuckKit 统一组件） ----------------
const cdk = { data: null, waiting: false, userCode: '', error: '' };
function cdkPaint() {
  if (!cdk.data || !window.CreaDuckSettings) return;
  const d = cdk.data;
  const set = async (p) => { cdk.data = await p; cdkPaint(); loadRates(); };
  setTimeout(() => {   // 跟随 CREADUCK-API 失败时的说明
    const box = $('cdkSettings'); if (!box) return; box.querySelector('.hubFail')?.remove();
    if (d.hubFail) box.insertAdjacentHTML('afterbegin', '<p class="hint hubFail">没能自动跟上 CREADUCK-API 的账号（' + escapeHtml(d.hubFail) + '）。要换账号，可以先断开，再点登录在浏览器里登录新账号。</p>');
  });
  CreaDuckSettings.render($('cdkSettings'), d.snap, {
    connect: async () => {
      cdk.waiting = true; cdk.error = ''; cdk.userCode = ''; cdkPaint();
      const st = await api.cdConnect();
      cdk.waiting = false; cdk.error = st.error || '';
      if (st.connected) { issue(''); toast('已登录 CreaDuck'); }
      await set(api.cdkSnapshot({ fresh: true }));
    },
    cancel: () => api.cdCancel(),
    openHub: ({ login } = {}) => api.cdOpenHub({ login }),
    topup: () => api.cdTopup(),
    refresh: async () => { await api.cdRefresh(); await set(api.cdkSnapshot({})); },
    disconnect: () => confirmAction('断开 CreaDuck？', '断开后这台电脑上的识别和翻译会停用，重新登录即可恢复。', async () => {
      await api.cdDisconnect(); await set(api.cdkSnapshot({})); openSettings(); toast('已断开 CreaDuck');
    }),
    setPlan: (id) => set(api.cdkSetPlan(id)),
    select: (plan, solution, selection) => set(api.cdkSelect({ plan, solution, selection })),
    custom: {
      get: (plan, solution) => d.customs[`${plan}.${solution}`] || null,
      save: async (plan, solution, data) => {
        if (!/^https?:\/\//.test(data.base || '')) return toast('请填写以 http:// 或 https:// 开头的接口地址');
        if (!data.model) return toast('请填写或获取一个模型');
        await set(api.cdkCustomSave({ plan, solution, data })); toast('已保存，这一步改用其他服务商');
      },
      fetchModels: async ({ base, proto }, key) => {
        const r = await api.cdkFetchModels({ id: `${d.snap.plan}.${stepOf(base)}`, base, proto, key });
        if (r.error) { toast('获取失败：' + r.error); throw new Error(r.error); }
        return r.models;
      },
    },
  }, { waiting: cdk.waiting, userCode: cdk.userCode, error: cdk.error, recommendLabel: '推荐' });
}
// 获取模型时用哪一步已保存的 Key：按接口地址找
function stepOf(base) {
  const hit = Object.entries((cdk.data && cdk.data.customs) || {}).find(([, c]) => c.base === String(base).replace(/\/+$/, ''));
  return hit ? hit[0].split('.').slice(1).join('.') : '';
}
async function loadCdk(fresh) {
  if (!api.cdkSnapshot) return;
  cdk.data = await api.cdkSnapshot({ fresh });
  cdk.waiting = cdk.waiting || cdk.data.waiting;
  cdkPaint(); loadRates();
}
// 广告位（Adslot）：总开关是本机 ads.json（CREADUCK-API 写，主进程的 adslot-main 转过来）；没有文件就不联网、不显示、不占位置。订阅用户不显示
const ads = { subscribed: false };
async function setupAds() {
  if (!api.adsInfo) return;
  const info = await api.adsInfo(); ads.subscribed = info.subscribed;
  await CDAds.init({ app: info.app, version: info.version, isSubscriber: () => ads.subscribed,
    isBusy: () => running, sign: () => info.headers, openExternal: (u) => api.openUrl(u) });
  CDAds.mount($('adSettings'), { id: 'settings.banner', kind: 'banner', size: 'small' });
  api.onCdState((st) => { if (st.subscribed !== ads.subscribed) { ads.subscribed = st.subscribed; CDAds.refresh(); } });
}
setupAds().catch((e) => console.warn('[adslot]', e && e.message));
if (api.cdkSnapshot) {
  api.onCdPending((p) => { cdk.userCode = p.userCode || ''; cdkPaint(); });
  api.onCdState(async (st) => {
    if (st.hubFail && !cdk.hubWarned) { cdk.hubWarned = true; toast('没能自动跟上 CREADUCK-API 的账号，可以在设置里断开后直接登录'); }
    if (!cdk.data || $('settings').hidden) return;
    if (st.hub) { cdk.data = await api.cdkSnapshot({}); return cdkPaint(); }   // CREADUCK-API 那边登录 / 退出 / 换了账号
    cdk.data.snap.account = st.connected ? { ...(cdk.data.snap.account || {}), email: st.email, available: st.available, lowBalance: st.lowBalance, subscription: st.subscription } : null;
    cdkPaint();
  });
}
