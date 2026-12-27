// Olá · display layer. No network or audio access.
const el=id=>document.getElementById(id);
const many=s=>Array.from(document.querySelectorAll(s));
const art=n=>'<svg class="pal" viewBox="0 0 100 88" aria-hidden="true">'+figures[n]+'</svg>';
const ico=id=>'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+glyphs[id]+'</svg>';
const preview=!!window.olaDemo;
const locales={pt:'葡语',zh:'中文',en:'英语'};
const waveShape=[.12,.25,.45,.75,.35,.5,.93,.65,.3,.5,.68,.28,.2,.5,.74,1,.65,.42,.65,.35,.19,.3,.2,.1];
many('[data-pal]').forEach(n=>n.innerHTML=art(+n.dataset.pal));
many('[data-ico]').forEach(n=>n.insertAdjacentHTML('afterbegin',ico(n.dataset.ico)));
many('button[title]').forEach(n=>n.setAttribute('aria-label',n.title));
el('wave').innerHTML=waveShape.map((_,i)=>'<i style="--d:-'+(i%7)*.11+'s"></i>').join('');
let clockBase=0,clockOffset=0,prevLevel=0,lastFrame=0,guard=null;
function tick(){
 let n=clockOffset+(clockBase?Math.floor((Date.now()-clockBase)/1000):0);
 const two=x=>String(Math.floor(x)).padStart(2,'0');
 el('duration').textContent=(n>=3600?two(n/3600)+':':'')+two(n/60%60)+':'+two(n%60);
}
setInterval(tick,1000);
const elapsed=()=>clockOffset+(clockBase?Math.floor((Date.now()-clockBase)/1000):0);
// 停止后还有内容：「继续翻译」接着同一场会议（同一份记录、时长接着算），「新会议」另开一场
function paintStart(){
 if(running||sampleMode)return void(el('btnRestart').hidden=true);
 const more=rows.length>0,t=more?'继续翻译':'开始翻译';
 el('btnRestart').hidden=!more;
 if(el('btnStart').textContent===t)return;
 el('btnStart').innerHTML=ico('play')+'<span>'+t+'</span>';
 el('btnStart').setAttribute('aria-label',el('btnStart').title=t+'  ⌘↩');
}
function setRun(on,offset=rows.length?elapsed():0){
 document.body.classList.toggle('running',on);
 el('btnStart').innerHTML=ico(on?'stop':'play')+'<span>'+(on?'停止':'开始翻译')+'</span>';
 el('btnStart').setAttribute('aria-label',el('btnStart').title=(on?'停止收音':'开始翻译')+'  ⌘↩');
 clockBase=on?Date.now():0;clockOffset=offset;tick();
 if(!on)paintWave(0,true);else if(preview)paintWave(.9,true);
 if(!rows.length)renderEmpty();
 updateIdle();updateTicker()
}
function updateIdle(){
 const idle=!running&&!sampleMode&&!rows.length&&!(typeof starting!=='undefined'&&starting);
 document.body.classList.toggle('idle',idle);paintStart();placeDock();
}
function placeDock(){
 const foot=document.querySelector('footer'),slot=document.querySelector('.dockSlot');
 if(!document.body.classList.contains('idle')||!slot){foot.style.top='';return}
 foot.style.top=(slot.getBoundingClientRect().top-el('app').getBoundingClientRect().top)+'px';
}
window.addEventListener('resize',placeDock);
function paintWave(v,force){
 if(!force&&Date.now()-lastFrame<55)return;
 lastFrame=Date.now();prevLevel=force?v:Math.max(v,prevLevel*.67);
 Array.from(el('wave').children).forEach((s,i)=>{s.style.height=(3+Math.min(1,prevLevel)*waveShape[i]*23)+'px'});
}
function closePanels(except){
 many('.panel').forEach(n=>{if(n.id!==except)n.hidden=true})
}
function openTab(name){
 many('.tab').forEach(n=>n.hidden=n.id!==name);
 many('[data-tab]').forEach(n=>n.setAttribute('aria-pressed',n.dataset.tab===name));
 el('settings').scrollTop=0;
}
const osDark=window.matchMedia?matchMedia('(prefers-color-scheme:dark)'):null;
function appearance(theme,save=false){
 document.body.classList.toggle('dark',theme==='dark'||(theme==='auto'&&!!osDark?.matches));
 many('[data-theme]').forEach(n=>n.setAttribute('aria-pressed',n.dataset.theme===theme));
 if(save){cfg.theme=theme;api.setConfig({theme})}
}
function layoutMode(view,save=false){
 document.body.classList.toggle('conversation',view==='chat');
 for(const id of ['columns','chat'])el(id).setAttribute('aria-pressed',view===id);
 if(save){cfg.view=view;api.setConfig({view});scrollBottom(false)}
}
function issue(msg,place='base'){
 if(!msg){el('alert').hidden=true;el('issue').textContent='';return}
 el('issue').textContent=msg;el('alert').hidden=false;el('repair').hidden=!place;
 el('repair').onclick=()=>openSettings(place);
}
function friendlyError(status){
 if(status==='hubLogin')return '还没登录 CreaDuck，已保留原文。请在 CREADUCK-API 里登录，登录后会自动同步。';
 if(status==='login')return '还没登录 CreaDuck，已保留原文。请在设置中登录。';
 if(status===401||status===403)return '翻译服务验证失败，已保留原文。请在设置中重新登录 CreaDuck，或检查服务商 Key。';
 if(status===402)return '翻译服务余额不足，已保留原文。请在设置中充值。';
 if(status===429)return '翻译请求过于频繁，稍后可重试。';
 return '暂时无法连接翻译服务，已保留原文。';
}
function confirmAction(title,text,fn){
 closePanels();guard=fn;el('confirmTitle').textContent=title;el('confirmText').textContent=text;
 el('confirmPanel').hidden=false;el('confirmPanel').querySelector('button').focus();
}
function askClear(){if(sampleMode)return exitSample();
 if(!rows.length)return toast('目前没有字幕');
 confirmAction('清空当前字幕？','这会移除窗口中的对话，已保存的录音和记录不会删除。'+(running?'':'下次开始算新的一场，说话人重新编号。'),clearAll);
}
function recordState(on){
 el('btnRec').innerHTML=ico('rec')+'<span>'+(on?'录音中':'录音')+'</span>';
 el('btnRec').classList.toggle('on',on);el('btnRec').setAttribute('aria-pressed',on);
 el('btnRec').setAttribute('aria-label',el('btnRec').title=on?'停止并保存录音':'开始录音');
 el('miniRec').hidden=!on;
}
function setupOla(){
 appearance(cfg.theme||'light');layoutMode(cfg.view||'columns');setRun(false);
 osDark?.addEventListener?.('change',()=>appearance(cfg.theme||'light'));
 many('[data-dismiss]').forEach(b=>b.onclick=()=>b.closest('.panel').hidden=true);
 many('[data-tab]').forEach(b=>b.onclick=()=>openTab(b.dataset.tab));
 many('[data-theme]').forEach(b=>b.onclick=()=>appearance(b.dataset.theme,true));
 for(const id of ['columns','chat'])el(id).onclick=()=>layoutMode(id,true);
 el('miniExpand').onclick=toggleCollapse;
 el('display').onclick=()=>{let show=el('viewPanel').hidden;closePanels();el('viewPanel').hidden=!show};
 el('dismiss').onclick=()=>issue('');
 el('acceptClear').onclick=()=>{closePanels();if(guard)guard();guard=null};
 el('opacityValue').textContent=Math.round(100*cfg.opacity)+'%';
 el('opacity').addEventListener('input',()=>el('opacityValue').textContent=Math.round(el('opacity').value*100)+'%');
 el('btnPin').setAttribute('aria-pressed',cfg.pinned!==false);
 el('btnPin').addEventListener('click',()=>setTimeout(()=>el('btnPin').setAttribute('aria-pressed',el('btnPin').classList.contains('on')),100));
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape')closePanels();
  if((e.key==='Enter'||e.key===' ')&&e.target.matches('.tag[data-key]')){e.preventDefault();openSpeaker(e.target)}
 });
 document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.panel,#bar,.tag,#repair'))closePanels();
 });
 el('rows').addEventListener('click',e=>{
  const row=e.target.closest('.r');
  if(!row)return;
  const item=rows.find(r=>r.el===row);if(!item)return;
  if(e.target.closest('.retry')){issue('');requestRow(item);return}
  if(e.target.closest('.copy')){
   const values={...item.tr,[item.src]:item.text};
   const t=LANGS.map(k=>values[k]).filter(Boolean).join('\n');
   if(navigator.clipboard?.writeText)navigator.clipboard.writeText(t).then(()=>toast('已复制这句对话')).catch(()=>toast('可选中文字手动复制'));
   else toast('可选中文字手动复制')
  }
 });
 if(preview)window.olaDemo.ready();
}
function meta(key,src,time,liveNow){
 return '<div class="meta">'+tagHtml(key)+'<time>'+escapeHtml(time)+'</time><span class="langName">'+locales[src]+'原声</span>'+
 (liveNow?'<span class="saying">正在说话</span>':'<button class="copy" title="复制这句对话" aria-label="复制这句对话">'+ico('copy')+'</button>')+'</div>';
}
function fillMeta(el,src){
 LANGS.forEach(lg=>{
  const c=el.querySelector('.cell.'+lg);c.lang=lg==='pt'?'pt-BR':lg==='zh'?'zh-CN':'en';
  c.dataset.label=locales[lg];c.style.setProperty('--order',lg===src?'0':lg==='zh'?'1':lg==='pt'?'2':'3');
  if(lg===src)c.classList.add('orig');
 });
}

const SAMPLE_DATA=[
 ['pt','Bom dia! Vamos confirmar o evento de sábado?','早上好！我们确认一下周六的活动安排吧？','Good morning! Shall we confirm the event on Saturday?'],
 ['zh','Claro. Quantas pessoas já se inscreveram?','好呀，现在有多少人报名了？','Sure. How many people have signed up so far?'],
 ['en','Já temos doze inscrições para a manhã.','上午已经有十二个人报名了。','We already have twelve sign-ups for the morning.'],
 ['pt','Ótimo! Eu mando a lista até as três.','太好了！我会在三点前发出名单。','Great! I’ll send the list by three.']
 ];

