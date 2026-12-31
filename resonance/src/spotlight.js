// The monitor keeps the full history. Spotlight only handles transient notices.
function signalStyle(kind){
 switch(kind){
   case '瞬时急杀':return {tone:'down',rank:2,ms:6000,risk:'rush'};
   case '逼近跌停':case '触跌停已撬':case '已在跌停':return {tone:'down',rank:3,ms:8000,risk:'limit'};
   case '跌停扩散':case '集体退潮':case '周期禁做':return {tone:'amber',rank:4,ms:14000,risk:'critical'};
   case '题材分歧':return {tone:'amber',rank:2,ms:7000,risk:'slide'};
   case '核心回落':return {tone:'down',rank:3,ms:8500,risk:'rush'};
   case '水下修复':return {tone:'blue',rank:1,ms:3000};
   case '强回流':return {tone:'up',rank:3,ms:6500};
   case '回流启动':case '题材启动':return {tone:'up',rank:2,ms:4500};
   case '风险传导':case '退潮加速':return {tone:'amber',rank:4,ms:12000,risk:'critical'};
   case '首板集体炸板':return {tone:'amber',rank:3,ms:9000,risk:'limit'};
   case '孤立拉升':return {tone:'amber',rank:2,ms:6500,risk:'break'};
   case '持仓回撤':return {tone:'down',rank:2,ms:7500,risk:'drop'};
   case '持仓集中':case '疑似假修复':return {tone:'amber',rank:2,ms:7500,risk:'break'};
   case '疑似分流':return {tone:'amber',rank:2,ms:6500,risk:'slide'};
   case '报价停更':return {tone:'amber',rank:2,ms:5500,risk:'slide'};
   case '题材退潮':return {tone:'amber',rank:4,ms:14000,risk:'critical'};
   case '核心跌停':case '后排无板':return {tone:'amber',rank:3,ms:9500,risk:'limit'};
   case '核心修复':case '首板接力':case '后排首板':case '回流观察':return {tone:'up',rank:2,ms:3800};
   case '核心急涨':case '跟涨扩散':return {tone:'up',rank:2,ms:3200};
   case '核心急跌':return {tone:'down',rank:2,ms:6000,risk:'rush'};
   case '跟跌扩散':return {tone:'down',rank:2,ms:7500,risk:'rush'};
   case '集体负反馈':case '退潮预警':return {tone:'amber',rank:4,ms:12000,risk:'critical'};
   case '重点股深水':
   case '深水':return {tone:'down',rank:2,ms:7000,risk:'drop'};
   case '快速下杀':return {tone:'down',rank:2,ms:6000,risk:'rush'};
   case '快速拉升':return {tone:'up',rank:2,ms:3200};
   case '涨停':case '回封':return {tone:'up',rank:3,ms:8000};
   case '跌停':case '再跌停':return {tone:'down',rank:3,ms:8000,risk:'limit'};
   case '涨超5%':return {tone:'up',rank:1,ms:3200};
   case '跌超5%':return {tone:'down',rank:1,ms:3200,risk:'drop'};
   case '炸板':return {tone:'amber',rank:2,ms:5000,risk:'break'};
   case '撬板':return {tone:'blue',rank:2,ms:5000};
   case '同步走强':case '溢价回正':return {tone:'up',rank:2,ms:5000};
   case '同步回落':case '溢价转负':return {tone:'down',rank:2,ms:5000,risk:'slide'};
   default:return {tone:'amber',rank:2,ms:5000}
 }
}
function signalValue(e){
 if(e.type==='watch')return e.drop!=null?'−'+e.drop.toFixed(2)+'%':e.percent!=null?e.percent+'%':'';
 if(e.type==='cycle')return e.rule;
 if(e.type==='relay')return e.followers?e.followers.length+' 只':pct(e.rate);
 if(e.type==='velocity')return pct(e.rate);
 if(num(e.change))return pct(e.change,Math.abs(Math.abs(e.change)-5)<.005?4:2);
 return num(e.d)?fmt(e.d)+' 个百分点':''
}
function createSpotlight(onMount){
 const box=$('spotlight'),list=$('flashes'),toggle=$('largeAlerts'),storage='theme-radar.large-alerts';
 let enabled=true,waiting=[],active=[],skipped=0;
 try{enabled=localStorage.getItem(storage)!=='off'}catch{}
 function setting(){
   toggle.setAttribute('aria-pressed',enabled);
   toggle.title=enabled?'关闭左下角提醒，保留列表和声音':'开启左下角提醒，突出显示负面信号';
 }
 setting();
 toggle.onclick=()=>{
   enabled=!enabled;clear();setting();
   try{localStorage.setItem(storage,enabled?'on':'off')}catch{}
   toast(enabled?'已开启左下角提醒':'已关闭大字提醒，负面信号仍保留在列表中')
 };
 const remove=x=>{
   clearTimeout(x.fade);clearTimeout(x.expire);x.node.remove();
   active=active.filter(a=>a!==x)
 };
 function clear(){
   FastRisk.pruneBurst(e=>!e.fast);
   active.forEach(remove);waiting=[];skipped=0;box.hidden=true
 }
 $('clearFlash').onclick=clear;
 // Reserve space under the theme list and, in expanded mode, under the chart.
 new ResizeObserver(()=>{
   document.body.style.setProperty('--notice-height',box.offsetHeight?box.offsetHeight+24+'px':'0px')
 }).observe(box);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()});
 // Rank the danger first. Within a level, do not let a long queue of
 // equally severe theme alerts push a position past the waiting timeout.
 const weight=x=>{
   const danger=x.risk?({critical:8,limit:7,drop:6,rush:5.5}[x.risk]||5):x.rank;
   if(!x.risk)return danger;
   const role=x.e.planLabel?.includes('持仓')?3:x.e.planLabel?2:x.e.hot?1:0;
   const score=danger+role/10;
   return x.replay?3+score/5:score
 };
 const order=(a,b)=>weight(b)-weight(a)||b.at-a.at;
 function mount(x){
   const {e,tone,rank,ms,risk}=x,el=document.createElement('article');
   x.node=el;el.className='flash tone-'+tone+(rank===3?' major':'');
   if(risk)el.dataset.risk=risk;
   if(x.replay)el.dataset.replay='true';
   el.dataset.kind=e.kind;el.dataset.stock=e.c||'';el.style.setProperty('--hold',ms+'ms');
   const value=signalValue(e);
   const heading=rank===4?x.label+' · 严重警告':e.later?(e.planLabel||'盘中异动')+' · 补查':x.label+(risk?' · 风险':'');
   if(e.type==='cycle')el.classList.add('cycleNotice');
   el.innerHTML='<div class="flashTop">'+icon(risk?'warning':'pulse',15)+'<b>'+heading+'</b><time>'+esc(e.time)+'</time></div>'+
     '<div class="flashBody"><div class="flashMeta"><strong>'+esc(e.kind)+'</strong><span>'+esc(e.type==='velocity'?e.span+' 秒涨速':x.area)+'</span></div>'+
     '<div class="flashQuote"><b'+(e.c&&e.name.length>4?' class="longName"':'')+'>'+esc(e.name)+'</b>'+
     '<span class="flashValue">'+esc(value)+'</span></div>'+(e.type==='velocity'?'<div class="rateDetail"><span>'+esc(x.area)+'</span>当日 '+pct(e.change)+'</div>':e.c?'<small>'+esc(e.c)+'</small>':'')+'</div>'+
     (e.later?'<div class="flashReason">触发后 '+esc(e.later.time)+' 报 '+e.later.price.toFixed(2)+' 元</div>':
       e.type==='relay'?'<div class="flashReason">'+(e.followers?e.age+' 秒后 · '+esc(e.followers.map(f=>f.name).join('、')):e.span+' 秒变动 · 观察后续 60 秒')+'</div>':'')+
     (e.burst?'<div class="rateDetail burstMetric"><span>'+esc(e.burst.kind)+'</span>'+e.burst.span+' 秒 '+pct(e.burst.rate)+'</div>':'')+
     (e.drawdown?'<div class="rateDetail drawdownMetric"><span>持仓回撤</span>−'+e.drawdown.toFixed(2)+'%</div>':'')+
     (e.type==='cycle'||e.type==='guard'||e.type==='watch'?'<div class="flashReason">'+esc(e.reason)+'</div>':rank===4?'<div class="flashReason">'+(e.hot?'同花顺人气前 30':esc(e.theme))+' · '+esc(e.reason)+'</div>':'');
   active.push(x);active.sort(order);
   list.insertBefore(el,active[active.indexOf(x)+1]?.node||null);
   if(!x.replay)onMount?.(e,el);
   x.fade=setTimeout(()=>el.classList.add('fading'),ms-450);
   x.expire=setTimeout(()=>{remove(x);fill()},ms)
 }
 function fill(){
   // Never let a burst at the open turn into a backlog of stale popups.
   waiting=waiting.filter(x=>Date.now()-x.at<15000);
   while(waiting.length&&active.length<3)mount(waiting.shift());
   box.hidden=!active.length;
   if(box.hidden)skipped=0;
   const n=waiting.length+skipped;
   $('flashCount').hidden=!n;
   $('flashCount').textContent=n?'另有 '+n+' 条 · 可在列表回看':''
 }
 function show(events,replay=false){
   if(!enabled||!events.length||document.hidden||document.querySelector('dialog[open]'))return;
   const batch=new Map();
   for(const e of events){
     if(e.upgrade&&!replay){
       // The new evidence strengthens this same warning. Leave other
       // times and themes untouched, including their queued alerts.
       const weaker=x=>!x.replay&&x.e.kind==='题材分歧'&&x.e.theme===e.theme&&x.e.time===e.time;
       for(const x of active)if(weaker(x))remove(x);
       waiting=waiting.filter(x=>!weaker(x))
     }
     const id=e.type==='cycle'?'cycle/'+e.theme:e.type==='watch'&&!e.c?e.kind+'/'+e.theme:e.c||e.kind;
     const style=e.recovering?{tone:'amber',rank:1,ms:4500}:signalStyle(e.pairedDrop?.kind||e.kind);
     const previous=batch.get(id)||active.find(a=>a.id===id)||waiting.find(a=>a.id===id);
     // One stock gets one card. A simultaneous threshold crossing never
     // obscures its limit, but a subsequent break must replace a seal.
     if(previous&&!(previous.replay&&!replay&&style.risk)&&((previous.rank===4&&style.rank<4)||
        (['velocity','relay'].includes(e.type)&&(previous.rank>=3||previous.e.kind==='深水'))||
        (style.rank===1&&previous.rank>1)||
        Model.seconds(previous.e.time)>Model.seconds(e.time)&&style.rank<=previous.rank||
        previous.e.kind===e.kind&&previous.e.time===e.time&&
         (previous.e.planRank||0)>=(e.planRank||0)))continue;
     const area=e.type==='cycle'?'题材纪律':e.type==='relay'?e.theme:e.planLabel||(e.type==='watch'?'复盘题材':e.hot?'情绪核心'+(e.rank?' · 第 '+e.rank+' 名':''):style.rank===4?'交易计划':e.market?'全市场':theme);
     batch.set(id,{e,id,...style,area,replay,at:Date.now(),label:replay?'异动回放':'盘中异动'})
   }
   if(!batch.size)return;
   for(const a of active)if(batch.has(a.id))remove(a);
   waiting=waiting.filter(x=>!batch.has(x.id)).concat([...batch.values()]).sort(order);
   if(waiting.length>12){skipped+=waiting.length-12;waiting.length=12}
   // Compare the highest priority item not already covered by a free slot
   // with the least important on screen. Equal priority waits its turn.
   while(active.length&&waiting.length){
     const i=3-active.length;
     if(!waiting[i]||weight(waiting[i])<=weight(active[active.length-1]))break;
     remove(active[active.length-1])
   }
   fill()
 }
 function prune(discard){
   FastRisk.pruneBurst(discard);
   const old=x=>!x.replay&&discard(x.e);
   const obsolete=active.filter(old),keep=waiting.filter(x=>!old(x));
   if(!obsolete.length&&keep.length===waiting.length)return;
   waiting=keep;obsolete.forEach(remove);fill()
 }
 return {show,clear,prune,get visible(){return !box.hidden}}
}
