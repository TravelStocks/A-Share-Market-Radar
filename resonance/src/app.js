'use strict';
const $=id=>document.getElementById(id),{num,eq,mean}=Model;
let timeline=Three,{times,back,index,atLimit}=timeline,zoomTime=false;
function timeLabel(i){
 if(i===max){
   if(timeline.step<60&&compiled?.latest<times[i]&&compiled.latest>='09:30:00')return compiled.latest;
   // A live minute can contain an actual tick after :00. Show its cutoff
   // without extending completed bars, archives or the lunch boundary.
   if(!historical&&timeline.step===60&&s.asof?.slice(0,5)===times[i]&&s.asof>times[i]+':00'&&
      i!==timeline.mid&&i!==timeline.last)return s.asof
 }
 return times[i]
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=2)=>num(v)?(v>0.00001?'+':'')+(Math.abs(v)<.00001?0:v).toFixed(d):'—';
const fmtPrice=v=>num(v)?v.toFixed(2):'—';
const pct=(v,d=2)=>num(v)?fmt(v,d)+'%':'—',sign=v=>v>.0001?'pos':v<-.0001?'neg':'';
const tones=['#ffaf72','#b2a0ff','#43d5ac','#73b4ff'],names=['今日触板','昨封溢价','触及跌停','题材等权'];
const ALL=3,initialParams=new URLSearchParams(location.search);
let reviewMode=initialParams.get('view')!=='market',displayOrder,watchGroups,planStocks=[];
const signalLayer=e=>e.kind.startsWith('溢价')?1:reviewMode&&(e.type==='cycle'||e.type==='watch'||e.type==='relay'||e.kind.startsWith('同步'))?3:0;
const palette=['#f3d174','#ca91fc','#4fcbdc','#f584ae','#97beff','#afa4ff','#e4a16b','#94d6b5','#ee8392','#6ec1ff','#dfe8ff','#c9c875','#ec9eda','#87c8c7','#e3bda6'];
const paths={
 briefcase:'M4 7h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM8 7V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3M2 12q10 4 20 0M12 13v3',
 warning:'M10.3 4a2 2 0 0 1 3.4 0l8.4 14.3a1.9 1.9 0 0 1-1.7 2.8H3.6a1.9 1.9 0 0 1-1.7-2.8L10.3 4ZM12 9v5m0 3.1v.1',
 limit:'m5 5 7 6 7-6M5 13l7 6 7-6',
 slide:'m2 5 7 7 5-5 8 11m-8 0h8v-8',
 drop:'M12 3v17M5 13l7 7 7-7',
 focus:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 16l5-9 5 9M9 13h6',
 edit:'M4 20h4l12-12-4-4L4 16v4ZM13 7l4 4M12 20h8',
 calendar:'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM7 2v4M17 2v4M3 10h18M7 14h3M14 14h3M7 17h3',
 layers:'M3 7l9-4 9 4-9 4-9-4zm0 5 9 4 9-4M3 17l9 4 9-4',
 info:'M12 11v5m0-9h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
 link:'M7 17 17 7M7 7h10v10',refresh:'M20 10a8 8 0 1 0-1 6M20 4v6h-6',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',chev:'m6 9 6 6 6-6',
 expand:'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',close:'M6 6l12 12M6 18 18 6',
 list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 play:'M8 5v14l11-7Z',pause:'M8 5v14M16 5v14',pulse:'M2 12h5l3-9 4 18 3-9h5',
 sound:'M3 9h4l5-5v16l-5-5H3zM16 9q3 3 0 6m3-9q6 6 0 12',
 mute:'M3 9h4l5-5v16l-5-5H3zM16 10l5 5m-5 0 5-5',right:'m9 6 6 6-6 6'
};
const icon=(k,n=17)=>'<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="'+(k==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(k==='pause'?3:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon));
// Compare source markup for render-only containers. Reading innerHTML
// serializes all descendants and normalizes SVG and boolean attributes.
// Editable controls stay separate. Seal expiry invalidates the table.
const painted=new Map(),staticPanes=new Set([
 'cards','themes','quickThemes','market','th','hotSummary','hotLeaders','hotStocks',
 'hotLog','briefPanel','plans','holdings','guardPins','cycleBar','rhythmBody','phaseState','pathStrip','pathPanel','limitScope'
]);
function invalidatePane(id){painted.delete(id)}
function set(id,html){
 const el=$(id);
 if(staticPanes.has(id)){
   const before=painted.get(id);
   if(before?.el===el&&before.html===html)return;
   el.innerHTML=html;painted.set(id,{el,html})
 }else if(el.innerHTML!==html)el.innerHTML=html
}
// Newest first. Number buttons from the oldest end, so a new arrival
// does not renumber every older row. Compare complete markup to catch
// same-size corrections and changed neighbours. Keep the scroll anchor.
const logMarkup=new Map();
function setLog(id,rows,empty){
 // Keep the newest rows directly accessible. Older rows are split from
 // the oldest end so new arrivals leave existing blocks in place. Browsers
 // can skip layout below the scrollport without dropping replay targets.
 if(rows.length>=64){
   const n=32+rows.length%32,blocks=rows.slice(0,n);
   for(let i=n;i<rows.length;i+=32)blocks.push('<div class="logPage">'+rows.slice(i,i+32).join('')+'</div>');
   rows=blocks
 }
 const list=$(id),prev=logMarkup.get(id)||[];
 if(!rows.length){
   if(prev.length||list.innerHTML!==empty)list.innerHTML=empty
 }else{
   let keep=0;
   while(keep<prev.length&&keep<rows.length&&prev[prev.length-1-keep]===rows[rows.length-1-keep])keep++;
   if(!keep||list.childElementCount!==prev.length)list.innerHTML=rows.join('');
   else{
     for(let n=prev.length-keep;n>0;n--)list.firstElementChild.remove();
     if(rows.length>keep)list.insertAdjacentHTML('afterbegin',rows.slice(0,rows.length-keep).join(''))
   }
 }
 logMarkup.set(id,rows)
}
// Break averages when too few names still have prices between minute
// closes. The board pools grow intraday: use only members already admitted.
// Raw means, stock quotes, signal markers and alarm rules stay independent.
function themeCurve(stat,rows){
 const joins=new Uint32Array(stat.avg.length);
 for(const r of rows)if(r.first>=0&&r.first<joins.length)joins[r.first]++;
 let size=0;
 return stat.avg.map((value,i)=>{
   size+=joins[i];
   const min=Math.max(Math.min(3,size),Math.ceil(size/2));
   return stat.n[i]>=min?value:null
 })
}
function spark(v,c,fill,key,accent=false,length=v.length){
 // Rendering thousands of SVG vertices per 100px row can block the
 // next poll. Keep both extremes in time order in each column and both
 // ends of each uninterrupted segment. Never bridge a missing sample.
 let min=Infinity,max=-Infinity,count=0;
 for(let i=0;i<length;i++){
   const value=v[i];
   if(num(value)){min=Math.min(min,value);max=Math.max(max,value);count++}
 }
 if(!count)return '';
 const width=fill?240:accent?180:120,end=Math.max(1,length-1);
 let d='',pen=false,lo=-1,hi=-1,column=-1,last=-1;
 // An isolated print used to leave an invisible SVG move. Draw a dot,
 // without bridging either gap or extending a price to a later time.
 let isolated='',first=-1;
 function finish(){
   if(first>=0&&first===last){
     const x=100*last/end,y=max===min?20:37-34*(v[last]-min)/(max-min);
     isolated+='<circle cx="'+x+'" cy="'+y+'" r="1.65" fill="'+c+'"/>'
   }
   first=-1;pen=false
 }
 function point(i){
   if(i<=last)return;
   if(!pen)first=i;
   const x=Math.round(10000*i/end)/100,y=max===min?20:Math.round(3700-3400*(v[i]-min)/(max-min))/100;
   d+=(pen?'L':'M')+x+' '+y;pen=true;last=i
 }
 function flush(i){
   if(lo<0)return;
   point(Math.min(lo,hi));point(Math.max(lo,hi));point(i);lo=hi=-1
 }
 for(let i=0;i<length;i++){
   if(Number.isNaN(v[i])){flush(i-1);continue}
   if(!num(v[i])){flush(i-1);if(pen)finish();continue}
   if(pen&&i<end&&v[i]===v[i-1]&&v[i]===v[i+1])continue;
   const col=Math.floor(width*i/length);
   if(lo<0||column!==col&&v[i]!==v[i-1]){
     flush(i-1);point(i);lo=hi=i;column=col
   }else{
     if(v[i]<v[lo])lo=i;
     if(v[i]>v[hi])hi=i
   }
 }
 flush(length-1);finish();
 const base=accent&&min<0&&max>0?37-34*(-min)/(max-min):null;
 const guide=base==null?'':'<line x1="0" x2="100" y1="'+base+'" y2="'+base+'" stroke="#688094" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>';
 const endY=length<2||max===min?20:37-34*(v[end]-min)/(max-min);
 const marker=accent&&length>1&&num(v[end])?'<circle cx="100" cy="'+endY+'" r="1.9" fill="'+c+'"/>':'';
 return '<svg aria-hidden="true" class="'+(fill?'spark':'')+'" viewBox="0 0 100 40" preserveAspectRatio="none">'+guide+
  (fill&&count===length&&count>1?'<defs><linearGradient id="s'+key+'" x2="0" y2="1"><stop stop-color="'+c+'" stop-opacity=".23"/><stop offset="1" stop-color="'+c+'" stop-opacity="0"/></linearGradient></defs><path d="'+d+' L100 40 L0 40Z" fill="url(#s'+key+')"/>':'')+
  '<path d="'+d+'" fill="none" stroke="'+c+'" stroke-linejoin="round" vector-effect="non-scaling-stroke" stroke-width="'+(accent?1.9:fill?1.5:1.15)+'"/>'+isolated+marker+'</svg>'
}
let s,compiled,lastDay='',info={},max=timeline.last,seek=null,top=timeline.last,theme='机器人',order=0,mode=1,tab=ALL,scope=3,st=false,primary=false,on=[true,true,true],pin='',query='',sort,desc,auto=0,speed=5,cache,tableRows=[],allEvents=[],noticeId;
function resetTableSort(){
 sort=reviewMode?'rankLabel':'height';desc=!reviewMode;
 document.querySelector('.tablewrap').scrollTop=0
}
const plot=graphView(i=>jump(i));
const spotlight=createSpotlight(FastRisk.mounted);
const alertSound=createAlertSound();
function presentAlerts(events,replay=false,manual=false){
 // A high-to-low drawdown, a sharp fall and a limit hit can all start
 // on the same observation. Keep the original event and show both metrics.
 const drops=new Map(events.filter(e=>e.kind==='持仓回撤').map(e=>[e.c,e]));
 if(drops.size){
   const same=new Set(events.filter(e=>e.kind!=='持仓回撤'&&e.c&&e.type!=='relay'&&signalStyle(e.kind).risk).map(e=>e.c));
   events=events.filter(e=>e.kind!=='持仓回撤'||!same.has(e.c)).map(e=>
     same.has(e.c)&&drops.has(e.c)?{...e,drawdown:drops.get(e.c).drop,drawdownEvent:drops.get(e.c),planLabel:e.planLabel||drops.get(e.c).planLabel}:e)
 }
 // Keep the strongest existing stock alert. One core may belong to several
 // ladders, but must not create several simultaneous cards or chimes.
 const other=new Set(events.filter(e=>e.type!=='relay'&&e.type!=='velocity').map(e=>e.c));
 const leaders=new Map();
 for(const e of events)if(e.type==='relay'&&!other.has(e.c)){
   const prior=leaders.get(e.c);
   if(!prior||!prior.followers&&e.followers||!!prior.followers===!!e.followers&&e.theme===theme)leaders.set(e.c,e)
 }
 events=events.filter(e=>e.type!=='relay'||leaders.get(e.c)===e);
 // A short-term move must never mask a simultaneous seal, break or deep loss.
 const moves=new Map(events.filter(e=>e.type==='velocity').map(e=>[e.c,e]));
 if(moves.size){
   const stronger=new Set(events.filter(e=>e.type!=='velocity').map(e=>e.c));
   events=events.filter(e=>e.type!=='velocity'||!stronger.has(e.c))
     .map(e=>moves.has(e.c)&&stronger.has(e.c)?{...e,burst:moves.get(e.c)}:e)
 }
 // Overlapping membership should produce one notice, with plan warnings first.
 const hot=new Set(events.filter(e=>e.hot&&e.c).map(e=>e.c));
 const critical=new Set(events.filter(e=>e.kind==='退潮预警').map(e=>e.c));
 // A named holding/plan alarm already contains the theme rule. Do not
 // replay the same warning from a queue after the 12-second card expires.
 const covered=new Set(events.filter(e=>e.kind==='退潮预警'&&e.severity===4).map(e=>e.theme));
 const elevated=new Set(events.filter(e=>e.kind==='风险传导').map(e=>e.theme));
 // Keep every simultaneous floor on the rail, but don't queue another
 // transient popup behind the same stocks' serious plan warnings.
 const exits=new Set(events.filter(e=>['周期禁做','集体退潮','题材退潮'].includes(e.kind)).map(e=>e.theme));
 events=events.filter(e=>e.kind!=='跌停扩散'||!exits.has(e.theme)&&!e.affected?.some(code=>critical.has(code)));
 events=events.filter(e=>!elevated.has(e.theme)||e.type!=='watch'||e.c||e.kind==='风险传导'||e.static);
 // Keep per-theme evidence in the log. Coalesce simultaneous warnings on
 // a shared core only for transient notices, preferring a linked holding.
 const notices=new Map(),priority=e=>e.planLabel?.includes('持仓')?2:e.planLabel?1:0;
 for(const e of events){
   if(e.type!=='watch'||!e.focus)continue;
   const id=[e.kind,e.focus,e.time].join('/');
   const first=notices.get(id);
   if(!first){notices.set(id,e);continue}
   const winner=priority(e)>priority(first)?e:first;
   notices.set(id,{...winner,name:first.name+' / '+e.name})
 }
 events=events.filter(e=>e.type!=='watch'||!e.focus).concat([...notices.values()]);
 events=events.filter(e=>e.type!=='cycle'||!covered.has(e.theme)&&!(e.kind==='核心跌停'&&critical.has(e.focus)));
 events=events.filter(e=>!hot.has(e.c)||e.kind==='退潮预警'||e.hot&&!critical.has(e.c));
 spotlight.show(events,replay);
 alertSound.notify(events.filter(e=>!e.recovering),manual)
}
const globalPool=j=>!reviewMode&&theme!=='全市场'&&(j===1||j===2)&&!!(+$('compare').value & (1<<(j-1)));
function updateWatch(){
 resetAlerts();
 watchGroups=reviewMode?Watch.groups():null;
 planStocks=PlanMonitor.roster();
 refreshWatched()
}
function refreshWatched(){
 // Keep the review roster subscribed for the independent plan guard when
 // switching to a market chart. Its stocks never enter the market averages.
 const groups=watchGroups||(!historical&&planStocks.length?Watch.groups():[]);
 stream.urgent(FastRisk.configure(groups,planStocks,HotCore.watch()));
 subscribeQuotes(groups)
}
function subscribeQuotes(groups=watchGroups||[]){
 const roster=[...HotCore.watch(),...groups.flatMap(g=>g.stocks),...planStocks];
 const seen=new Set(roster.map(r=>r.code));
 for(const row of Observe.subscriptions())if(!seen.has(row.code)){seen.add(row.code);roster.push(row)}
 stream.watch(roster)
}
function switchView(review,init=false){
 if(!init&&reviewMode===review)return;
 reviewMode=review;
 resetTableSort();
 $('pinnedCount').title=review?'默认按地位排列，龙头、核心、前排、中位与容量在前，后排和首板在末。同档跌停优先。点击其他表头可改用该列排序。':'当前跌停股最先，其次为其余昨封股。昨封数包含正在跌停的昨封股。点击表头在组内排序。';
 document.body.classList.toggle('watching',review);
 for(const id of ['marketCols','market','primary','st','compare','subtitle'])$(id).hidden=review;
 for(const id of ['sourceBar','reviewCols','manage','mobileReview','quickThemes','focusMode'])$(id).hidden=!review;
 document.querySelector('[data-scope="1"]').hidden=review;
 for(const id of ['reviewView','marketView']){
   const active=(id==='reviewView')===review;
   $(id).classList.toggle('active',active);$(id).setAttribute('aria-pressed',active)
 }
 displayOrder=review?[3,1,0,2]:[1,0,2];
 on=review?[false,false,false,true]:[true,true,true];
 $('compare').value='0';pin='';scope=3;mode=review?4:1;tab=ALL;query='';$('filter').value='';
 pendingNotices.length=0;$('toast').hidden=true;
 updateWatch();
 theme=review?watchGroups[0].title:'机器人';
 if(!init){
   const url=new URL(location.href);
   if(review)url.searchParams.delete('view');else url.searchParams.set('view','market');
   try{history.replaceState(null,'',url)}catch{}
   $('themes').scrollTop=0;rebuild(s)
 }
 if(review||!historical&&Model.clock().active)Watch.sync()
}
$('compare').onchange=()=>{
 resetAlerts();cache=null;pin='';scope=3;render()
};
function toast(msg){clearTimeout(noticeId);$('toast').textContent=msg;$('toast').hidden=false;noticeId=setTimeout(()=>$('toast').hidden=true,3600)}
const pendingNotices=[],sent=new Map();
let historical=null,signalStart=null,lastQuotes=null,flows=null,cycle=null,lastCycle=null;
function resetAlerts(){
 pendingNotices.length=0;signalStart=null;lastQuotes=lastCycle=null;spotlight.clear()
}
function snapshotQuotes(){
 lastQuotes=new Map();
 const codes=new Set(cache.velocity.rates.keys());
 if(reviewMode)for(const g of watchGroups)for(const r of g.stocks)codes.add(r.code);
 for(const c of codes){
   const line=s.lines[c];
   if(line?.time)lastQuotes.set(c,{time:line.time,price:line.time>='15:00:00'?line.p?.[241]:line.tick?.price,
     repair:line.repair})
 }
}
function freshMoves(){
 // A repaired negative may have already reversed by the next snapshot.
 // Require a new timed print on the affected stock, not a minute fill.
 const before=lastQuotes;
 snapshotQuotes();
 if(!before)return [];
 const moves=[];
 for(const list of [flows?.events||[],cache.velocity.events])for(const e of list){
   const direction=e.type==='relay'?e.dir:e.rate;
   let advanced=false,repairedAt=0;
   for(const c of [e.c,...(e.followers||[]).map(r=>r.code)]){
     const prev=before.get(c),next=lastQuotes.get(c);
     if(!prev||!next)continue;
     if(e.time>prev.time&&e.time===next.time&&(next.price-prev.price)*direction>0)advanced=true;
     const repair=next.repair;
     if(direction<0&&repair&&repair!==prev.repair&&repair.times.includes(e.time))
       repairedAt=Math.max(repairedAt,repair.received)
   }
   if(repairedAt||advanced)moves.push(repairedAt?{...e,repairedAt}:e)
 }
 return moves
}
function notify(e){
 if(historical)return;
 const event=PlanMonitor.tag(e);
 if(seek==null||event.planLabel)pendingNotices.push(event)
}
function announce(native){
 const batch=pendingNotices.splice(0),now=Model.clock(),plans=GuardPanel.take();
 if(historical||s.day!==now.day||!now.active){signalStart=lastQuotes=lastCycle=null;PlanMonitor.reset();HotCore.reset();return}
 batch.push(...plans,...RiskWatch.take());
 if(seek!=null){
   signalStart=lastQuotes=lastCycle=null;HotCore.reset();
   for(let i=batch.length-1;i>=0;i--)if(!batch[i].planLabel)batch.splice(i,1)
 }
 // Only a new live sample can produce a fresh resonance alert. Rebuilding
 // the chart, hydrating an archive or changing themes must not replay the day.
 if(signalStart!=null&&info.network){
   for(const e of cache.signals)if(e.type!=='relay'&&e.type!=='cycle'&&e.i>signalStart&&e.i>=max-1){
     batch.push({...e,time:timeLabel(e.i)})
   }
 }
 if(info.network&&seek==null){
   signalStart=max;
   batch.push(...freshMoves());
   if(reviewMode){
     const seen=new Set();
     for(const e of cycle.events){
       const key=[e.theme,e.slot,e.kind].join('/');
       seen.add(key);
       if(!signalStyle(e.kind).risk&&lastCycle&&!lastCycle.seen.has(key)&&e.time>=lastCycle.time&&e.time<=cycle.latest&&e.kind!=='后排首板'&&RiskWatch.showCycle(e))batch.push(e)
     }
     lastCycle={time:cycle.latest,seen}
   }
   batch.unshift(...HotCore.live())
 }
 if(!batch.length)return;
 const active=new Set(cache.sets.flat().filter(visible).map(r=>r.code));
 const alerts=[];
 for(const [key,entry] of sent)if(Date.now()-entry.at>120000)sent.delete(key);
 for(const e of batch){
   if(RiskWatch.discard(e))continue;
   const market=e.type!=='relay'&&!e.hot&&!e.planLabel&&e.c&&!active.has(e.c)&&e.kind!=='退潮预警';
   if(!e.planLabel&&!e.hot&&e.c&&(!compiled.byCode.has(e.c)||market&&(reviewMode||e.j!==2)))continue;
   const age=Model.toSec(now.time)-Model.toSec(e.time);
   if(age<0||age>(e.planLabel||e.type==='velocity'||e.type==='relay'?20:60))continue;
   const id=[s.day,e.c||(e.hot?'hot':theme),e.kind,Model.seconds(e.time),e.type==='relay'||e.type==='cycle'||e.type==='watch'||e.kind==='退潮预警'?e.theme:''].join('/');
   // Permit a same-second escalation, never a downgrade or repeat.
   const rank=e.planRank||0;
   if(sent.get(id)?.rank>=rank)continue;
   sent.set(id,{at:Date.now(),rank});
   const line=s.lines[e.c];
   const limit=e.hot?line?.down:signalStyle(e.kind).rank===3?(e.j===2?line?.down:line?.up)||compiled.memberships.get(e.c)?.[e.j]?.limit:null;
   const change=e.change??Model.pct(e.price||limit,line?.base);
   const later=e.repairedAt&&line?.tick?.time>e.time&&['核心急跌','快速下杀','持仓回撤'].includes(e.kind)?
     line.tick:null;
   const role=later&&PlanMonitor.guarded.get(e.c);
   alerts.push({...e,market,change,...(later?{later,planLabel:role?(role.planLabel||'交易计划'):e.planLabel}:{})})
 }
 if(!alerts.length)return;
 RiskRail.remember(alerts);
 // Keep each affected theme on the rail. One core on several ladders
 // still has just one price, one visible warning and one delivery time.
 const drops=new Map();
 for(const e of alerts)if(e.kind==='核心急跌'){
   const key=e.c+'/'+e.time;
   if(!drops.has(key)||e.theme===theme)drops.set(key,e)
 }
 const notices=alerts.filter(e=>e.kind!=='核心急跌'||drops.get(e.c+'/'+e.time)===e);
 FastRisk.announced(notices,stream.evidence,flows,native);
 presentAlerts(notices)
}
// 09:30 is the chart's first bucket, not a received pre-open quote.
function deskStamp(i,now=Model.clock()){
 if(!historical&&seek==null&&s.day===now.day&&now.hm<'09:30'&&i===0){
   if(info.quoteTime&&info.quoteTime<=now.time)return info.quoteTime;
   return now.hm<'09:25'?'待开盘':'待报价'
 }
 return timeLabel(i)
}
function report(p){
 info=p;if(!s)return;
 if(historical){
   $('date').textContent=s.day;$('state').textContent='历史回放';$('state').className='archived';
   $('asof').textContent=timeLabel(top);$('warning').hidden=true;
   return
 }
 const n=Model.clock(),day=s.day===n.day,current=day&&n.active;
 // Market label enrichment and unrelated missing quotes don't affect a fixed roster.
 const err=(p.failures||[]).filter(msg=>reviewMode?!/^东财补充 |^短线侠同日板块时标暂缺|^同日报价 \d+\//.test(msg):!msg.startsWith('监测名单中'));
 $('date').textContent=s.day;
 const session=current?(n.hm<'09:30'?'集合竞价':n.hm<'15:00'?'交易时段':'收盘核对'):day&&n.hm>'11:30'&&n.hm<'13:00'?'午间休市':s.stamp==='15:00'?'已收盘':'最近快照';
 $('state').textContent=seek!=null?'历史回放':err.length?'行情待核':!p.network?(p.busy?'正在同步':'本地快照'):session;
 $('state').className=err.length?'warn':current&&p.network&&seek==null?'live':'';
 $('asof').textContent=seek!=null?timeLabel(top):deskStamp(max,n)+(current&&p.network?' · 3 秒采样':p.busy?' · 更新中':'');
 $('asof').title=p.quoteTime?'最新报价 '+p.quoteTime+' · 分时粒度不影响实时报价频率':'等待同日报价';
 $('refresh').disabled=!!p.busy;
 const msg=[...err];if(!day&&(n.active||reviewMode&&s.day<Watch.day)&&!msg.includes('尚未收到今日行情'))msg.unshift('当前为 '+s.day+' 历史快照');
 $('warning').textContent=msg.join('　·　');$('warning').hidden=!msg.length;
 $('warning').classList.toggle('brief',msg.length===1&&msg[0].length<=16);
}
// A snapshot owns at most four review themes. Never reuse its series
// across a quote, history day, edited roster or clock change.
const themeSnapshots=new Map();
function rebuild(data,at){
 themeSnapshots.clear();
 if(lastDay&&data.day!==lastDay){resetAlerts();stop();seek=null;pin='';query='';$('filter').value='';tab=ALL;scope=3;resetTableSort()}
 s=data;lastDay=s.day;compiled=timeline.compile(s,st,primary,historical?historical.tape:TRADE_TAPE,watchGroups,planStocks);max=compiled.end;
 let native;
 PlanMonitor.compile(current=>{
   if(!reviewMode){flows=cycle=null;return}
   native=timeline===Three?compiled:Three.compile(s,st,primary,historical?historical.tape:TRADE_TAPE,watchGroups,planStocks);
   flows=Relay.compile(native,timeline,current,max);
   cycle=Cycle.compile(native,s,flows,timeline,max,Discipline.options(s.day,!!historical,s.day===Model.clock().day,title=>Watch.policy(title,s.day,s.prevDay),Watch.excluded));
   return cycle
 });
 RhythmPanel.bind(native);
 GuardPanel.compile(native,historical?null:stream.checking);
 HotCore.compile();
 if(!compiled.groups.has(theme))theme=[...compiled.groups].filter(([k])=>k!=='全市场').sort((a,b)=>b[1][0].length-a[1][0].length)[0]?.[0]||'全市场';
 // A time in a shared link is an upper bound, including minute-only days.
 if(at)seek=Math.min(max,index(at));
 cache=null;render();spotlight.prune(RiskWatch.discard);announce(native)
}
function visible(r){return timeline.visible(r,top,max)}
function changeStep(step){
 const next=step===3?Three:step===10?Ten:Model;
 if(next===timeline)return;
 const time=seek==null?null:timeLabel(top);
 resetAlerts();stop();timeline=next;({times,back,index,atLimit}=next);
 if(['delta10','delta'].includes(sort))resetTableSort();
 seek=time==null?null:index(time);rebuild(s)
}
function buttons(id,k,v){
 for(const e of $(id).querySelectorAll('[data-'+k+']')){
  const active=+e.dataset[k]===v;e.classList.toggle('active',active);e.setAttribute('aria-pressed',active)
 }
}
function themes(){
 const q=query.toLowerCase(),counts=[];
 if(reviewMode)return Watch.railRows(q);
 let market='';
 for(const [k,sets] of compiled.groups){
   const groups=sets.map(rs=>rs.filter(visible)),size=groups.map(rs=>rs.length);
   if(!size.some(Boolean)&&k!=='全市场'&&k!==theme)continue;
   const match=q&&groups.flat().find(r=>(r.name+r.code).toLowerCase().includes(q));
   if(k!=='全市场'&&q&&!k.toLowerCase().includes(q)&&!match)continue;
   const row='<button class="theme cols '+(k===theme?'active':'')+'" data-theme="'+esc(k)+'" title="'+esc(k)+'" aria-pressed="'+(k===theme)+'"><span>'+esc(k)+(match&&k!=='全市场'?'<small>'+esc(match.name)+'</small>':'')+'</span>'+size.map(x=>'<span class="num '+(!x?'zero':'')+'">'+(x||'·')+'</span>').join('')+'</button>';
   if(k==='全市场')market=row;else counts.push({size,k,row})
 }
 counts.sort((a,b)=>b.size[order]-a.size[order]||b.size[0]-a.size[0]||b.size[1]-a.size[1]||b.size[2]-a.size[2]||a.k.localeCompare(b.k,'zh-CN'));
 set('market',market);set('themes',counts.map(x=>x.row).join('')||'<div class="empty">暂无匹配题材</div>');
 $('numTheme').textContent=counts.length+' 个题材';buttons('rail','order',order);
 $('st').setAttribute('aria-pressed',st);$('primary').textContent=primary?'首标签':'多标签'
}
// Each series belongs to one immutable compilation. Keep a single
// cursor image per series; never retain a trail of replay frames.
const miniatureCache=new WeakMap();
function miniature(values,rows,color,fill=false,key=null,accent=false){
 const last=miniatureCache.get(values);
 if(last&&last.at===top&&last.color===color&&last.key===key&&last.accent===accent&&last.fill===fill)return last.svg;
 const path=reviewMode?Trend.trace(values,rows,timeline,top):values;
 const svg=spark(path,color,fill,key,accent,Math.min(path.length,top+1));
 miniatureCache.set(values,{at:top,color,fill,key,accent,svg});
 return svg
}
function calculate(){
 const sets=compiled.groups.get(theme).map((rows,j)=>globalPool(j)?compiled.groups.get('全市场')[j]:rows);
 $('compare').disabled=reviewMode||theme==='全市场';
 $('compare').classList.toggle('active',theme!=='全市场'&&$('compare').value!=='0');
 const color=new Map();let k=0;
 for(const r of sets.flat()){if(!color.has(r.code))color.set(r.code,palette[k++%palette.length]);r.color=color.get(r.code)}
 // The live session can receive a batch before its next rebuild. Only
 // reuse velocity calculations when the source is a fixed archive.
 const reusable=reviewMode&&historical;
 cache=reusable&&themeSnapshots.get(theme);
 if(!cache){
   const stats=sets.map(rs=>timeline.stat(rs,max));
   const velocity=Velocity.compile(sets,compiled,s,timeline,PlanMonitor.current,HotCore.ranked,HotCore.focus,
     historical?historical.tape:TRADE_TAPE);
   const signals=timeline.signals(sets,stats,max);
   if(reviewMode){
     stats.forEach((stat,j)=>{stat.curve=themeCurve(stat,sets[j])});
     signals.push(...flows.groups.get(theme).events,...cycle.groups.get(theme).events.filter(RiskWatch.showCycle))
   }
   cache={sets,stats,velocity,signals};
   if(reusable&&themeSnapshots.size<4)themeSnapshots.set(theme,cache)
 }
 if(!historical){
   stream.prefer(sets.flat(),reviewMode);
   const lagging=[];
   stream.inspect(s.day,RiskWatch.inspecting(reviewMode?theme:null,lagging),lagging)
 }
}
function boardCounts(rows){return rows.reduce((a,r)=>{const hit=atLimit(r,top,max);if(hit===true)a[0]++;else if(hit===false)a[1]++;else a[2]++;return a},[0,0,0])}
function drawRelay(){
 $('relay').hidden=!reviewMode;
 if(!reviewMode)return new Map();
 const bar=$('relayMove'),group=flows.groups.get(theme),state=flows.state(theme,top);
 const stock=(r,label)=>'<button data-code="'+r.code+'" aria-pressed="'+(r.code===pin)+'" title="高亮 '+esc(r.name)+' 分时">'+esc(r.name)+(label||'')+'</button>';
 const n=flows.quoted(theme,top);
 const tip=!group.cores.length?'添加股票对比分时':!n?'暂无核心秒级报价':n<group.cores.length?'核心秒级报价 '+n+'/'+group.cores.length:'点击多选';
 const picked=Observe.draw(group.cores,tip);
 bar.hidden=!state;
 if(!state){set('relayMove','');return picked}
 if(state.lead.dir>0&&RiskReport.expired(theme).length){
   bar.dataset.side='';
   set('relayMove','<b>'+icon('warning',15)+'核心报价待核</b><small>暂停跟涨确认</small>');
   return picked
 }
 bar.dataset.side=sign(state.lead.dir);
 const {lead,age,followers,spread,comparable}=state;
 const word=lead.dir<0?'跟跌':'跟涨',count=followers.length;
 const status=spread?word+'扩散 · '+count+' 只':word+' '+count+'/'+group.needed;
 set('relayMove','<b>'+lead.kind+'</b>'+stock({name:lead.name,code:lead.c},'<em>'+pct(lead.rate)+'</em>')+
   '<span class="relayArrow">→</span><b class="relayStep">'+status+'</b><div>'+
   followers.map(f=>stock(f,'<em>'+pct(f.rate)+'</em>')).join('')+'</div>'+
   '<small>'+(age?'可比 '+comparable+' 只 · ':'')+age+' / 60 秒</small>');
 return picked
}
function render(){
 top=Math.min(max,seek??max);if(!cache)calculate();
 if(!lastQuotes&&!historical&&seek==null&&info.network)snapshotQuotes();
 const {sets,stats}=cache,groups=sets.map(rs=>rs.filter(visible));
 const ups=boardCounts(groups[0]),downs=boardCounts(groups[2]),opening=mean(groups[1].map(r=>r.open).filter(num));
 const details=[ups[0]+' 封板 · '+ups[1]+' 炸板','开盘 '+pct(opening),downs[0]+' 在板 · '+downs[1]+' 撬开','全部成分股'];
 if(reviewMode){
   const vals=groups[3].map(r=>r.v[top]).filter(num);
   details[3]=vals.filter(x=>x>0).length+' 涨 · '+vals.filter(x=>x<0).length+' 跌';
 }
 if(downs[2])details[2]=downs[0]+' 在板 · '+downs[2]+' 待核';
 $('subject').textContent=theme;$('subject').title=theme;
 report(info);PlanMonitor.render();HotCore.draw();
 GuardPanel.draw();
 themes();
 const singleLayer=reviewMode&&groups[3].length>0&&groups.slice(0,3).every(rows=>!rows.length);
 $('cards').classList.toggle('singleLayer',singleLayer);
 set('cards',displayOrder.map(j=>{
   const rows=groups[j];
   const c=tones[j],stat=stats[j],curve=stat.curve||stat.avg,v=curve[top],count=stat.n[top];
   let sub=rows.length?details[j]:singleLayer?'':'暂无样本';
   if(j===1&&!s.yest.length)sub=historical?'无昨封档案':'等待昨封名单';
   if(count<rows.length)sub=count+'/'+rows.length+' 家有报价'+(stat.curve&&!num(v)?' · 样本不足':'');
   if(j===3&&!rows.length)sub='请添加个股';
   const label=globalPool(j)?(j===1?'全市昨封':'全市跌停'):names[j];
   const state=(on[j]?'':' off')+(rows.length?'':' noSamples');
   return '<button data-layer="'+j+'" aria-pressed="'+on[j]+'" class="card'+state+'" title="点击'+(on[j]?'隐藏':'显示')+label+'曲线" style="--tone:'+c+'"><div><span class="caption">'+label+'<small>'+rows.length+' 家</small></span><b class="metric">'+pct(v)+'</b><span class="detail">'+sub+'</span></div>'+miniature(curve,sets[j],c,true,j)+'</button>'
 }).join(''));
 const breadth=stats[3]||stats[0],{a,b,c,d,dominant}=breadth.same[top],flag=breadth.moves[top];
 set('breadth',c?'近 5 分钟　<b class="pos">'+a+'</b> 同涨　<b class="neg">'+b+'</b> 同跌　共 '+c+' 家':'近 5 分钟 · 等待可比样本');
 const status=reviewMode&&(c<3||c*2<groups[3].length)?'样本不足':dominant?'单股主导':flag||'均变动';
 set('strength',c?'<span class="'+sign(d)+'">'+status+' '+fmt(d)+' 个百分点</span>':'');
 CyclePanel.draw();
 if(!$('cycleDialog').open)BoardPanel.draw();
 const picked=drawRelay();
 const unique=new Map();
 if(reviewMode&&mode===1){
   for(const r of groups[3])unique.set(r.code,r)
 }else{
   groups.forEach((rs,j)=>rs.forEach(r=>{if(on[j]&&(mode===1||mode===0&&j===0||mode===3&&j===1)&&!unique.has(r.code))unique.set(r.code,r)}))
 }
 const focus=groups.flat().find(r=>r.code===pin)||(PlanMonitor.has(pin)&&{...compiled.memberships.get(pin)[3],color:'#ffcd73'})||HotCore.focus(pin);
 if(focus)unique.set(pin,focus);else pin='';
 if(mode!==2)for(const [code,row] of picked)unique.set(code,row);
 const wasSealed=r=>!!compiled.memberships.get(r.code)?.[1];
 const lines=[...unique.values()].sort((a,b)=>Number(wasSealed(a))-Number(wasSealed(b)));
 $('pin').hidden=!focus;$('pin').textContent=focus?focus.name+' ×':'';
 if(!reviewMode){
   const label=$('coverage');
   label.disabled=true;label.classList.remove('lagging');label.title='';
   label.textContent=(lines.length?lines.length+' 条个股线 · ':'')+on.filter((a,j)=>a&&groups[j].length).length+' 条等权线'
 }
 buttons('mode','mode',mode);
 const axis=Trend.session(timeline,top,timeLabel(top));
 const {start,span}=Trend.windowRange(timeline,axis,zoomTime);
 plot({end:axis.end,start,span,zoom:zoomTime,live:!historical&&seek==null,day:s.day,step:timeline.step,theme,stats,sets,lines,on,pin,signals:cache.signals});
 const mark=focus?focus.name+' '+pct(focus.v[top]):'';
 const caption=theme+(mark?'　·　'+mark:'');
 if($('traceCaption').textContent!==caption)$('traceCaption').textContent=caption;
 $('graph').setAttribute('aria-label',caption+'。左右键逐格，Page Up 和 Page Down 前后五分钟，Home 和 End 查看窗口两端，回车定位回放，Esc 关闭预览');
 $('track').max=max;$('track').value=top;$('track').style.setProperty('--done',100*top/Math.max(1,max)+'%');
 const stamp=deskStamp(top);$('track').setAttribute('aria-valuetext',stamp);$('moment').textContent=stamp;
 buttons('granularity','step',timeline.step);
 $('prevSlot').disabled=top===0;$('nextSlot').disabled=top===max;
 $('zoomTime').setAttribute('aria-pressed',zoomTime);
 $('zoomTime').textContent=zoomTime?(axis.morning?'看上午':'看全天'):'近 15 分';
 $('zoomTime').title=zoomTime?(axis.morning?'恢复上午分时':'恢复全天分时'):'放大查看当前时点之前的 15 个交易分钟';
 const selected=[...new Map(groups.flat().map(r=>[r.code,r])).values()];
 const count=q=>selected.filter(r=>r.quality[top]===q).length;
 const coverage=timeline===Model?'分钟分时':[
   ['分笔',count(4)],['采样',count(2)],['分钟',count(1)],['沿用',count(3)],['缺价',count(0)]
 ].filter(([,n])=>n).map(([what,n])=>what+' '+n).join(' · ');
 $('resolution').textContent=coverage;
 $('resolution').title='当前成分股家数。分笔为成交明细汇总，采样为实际报价，分钟为分钟源补缺，沿用表示格内无新价。';
 $('latest').textContent=historical?(s.stamp==='15:00'?'回到收盘':'回到末尾'):seek==null?'最新分时':'回到最新';$('latest').disabled=seek==null;
 $('latest').title=historical?'定位到当前档案的最后一格':'退出回放，跟随最新行情';
 $('play').disabled=!max;
 renderTable(groups);Trend.refresh();renderEvents(groups);RiskRail.draw()
}

// Drawing coverage includes carried prices. The live indicator uses
// the guard's independent clock, including when the whole feed stops.
function quoteCoverage(){
 if(!reviewMode||!cache)return;
 const el=$('coverage'),stocks=cache.sets[3],n=stocks.length;
 const status=!historical&&seek==null&&RiskReport.status;
 PlanMonitor.refreshQuotes(status);
 const rows=status&&stocks.map(r=>status.get(r.code));
 const live=rows&&n&&rows.every(r=>r?.age!=null);
 const late=live?rows.filter(r=>!r.usable):[];
 const lost=late.filter(r=>r.delayed).length;
 const summary=lost?lost+' 停更':late.some(r=>r.overdue)?late.length+' 待核':late.length?'同步中':'';
 const label=live?'实时 '+(n-late.length)+'/'+n+(summary?' · '+summary:'')+' ↗':
   '题材报价 '+cache.stats[3].n[top]+'/'+n+' 只';
 el.disabled=!live;
 el.classList.toggle('lagging',late.some(r=>r.overdue));
 if(el.textContent!==label)el.textContent=label;
 el.title=live?['近 5 秒有报价的成分股 · 点击核查行情',...late.map(r=>r.name+' '+r.why)].join('\n'):'当前时点有价格的成分股，含可沿用的价格';
 if(!status)return;
 for(const cell of $('tb').querySelectorAll('.quoteGap')){
   const r=live&&status.get(cell.dataset.quote);
   const text=!r||!r.overdue?'':r.age===Infinity?'待报价':(r.delayed?'停更 ':'延迟 ')+r.age+'秒';
   if(cell.textContent!==text)cell.textContent=text
 }
}
function rowAt(source){
 // Resolve the current status by code across tabs. A past touch alone cannot pin a stock.
 const [up,,down]=compiled.memberships.get(source.code);
 const seen=[down,up].filter(x=>x&&visible(x));
 const active=seen.find(x=>atLimit(x,top,max)===true)||seen.sort((a,b)=>b.first-a.first)[0];
 const hit=active?atLimit(active,top,max):null;
 const downNow=active?.j===2&&hit===true;
 const r=tab===ALL&&active?{...active,color:source.color,tags:source.tags}:source;
 const v=r.v[top],z=back(top),delta=num(v)&&num(r.v[z])?v-r.v[z]:null;
 const facts=timeline.stockInfo(compiled,r.code,top,max);
 const delta10=timeline===Ten&&top>0&&top!==Ten.mid+1&&num(v)&&num(r.v[top-1])&&r.quality[top]!==3&&r.quality[top-1]!==3?v-r.v[top-1]:null;
 let status=!active?'—':hit==null?'待核':active.j===2?(hit?'跌停':'已撬开'):(hit?'封板':'炸板');
 if(active?.j===0&&hit&&active.last&&active.last>active.at&&active.count>0&&index(active.last,true)<=top)status='回封';
 const badge=hit==null?'':active.j===2?(hit?'down':'blue'):hit?'up':'amber';
 const history=cache.velocity.rates.get(r.code);
 let rates=history?.[top];
 // Polling can finish just after the right edge of a bucket. Keep a recent
 // measurement visible, without generating an event for an empty bucket.
 if(!rates&&!historical&&seek==null&&timeline.step<60&&history?.[top-1]&&
    timeline.toSec(compiled.latest)-history[top-1].t<=timeline.step)rates=history[top-1];
 return {...r,...facts,rankLabel:source.rankLabel,planNote:source.planNote,detail:source.detail,first:r.j===1?null:r.first,wasSealed:facts.attrs.includes('昨封板'),downNow,
   rates,rate10:rates?.fast?.rate,rate60:rates?.minute?.rate,
   area:globalPool(source.j)?'全市场':theme,latest:v,delta,delta10,status,badge,currentPrice:r.p[top]}
}
const attrStyles={'昨封板':'yday','今触板':'today','触跌停':'fall'};
function identityCells(r){
 const chip=(label,cls)=>label?'<span class="height-chip '+cls+'">'+label+'</span>':'';
 const badge='<span class="heights">'+chip(r.prevLabel,r.yesterdayHeight===1?'first':'prev')+chip(r.nowLabel,r.todayHeight===1?'first':'now')+'</span>';
 const labels=r.attrs.map(v=>'<span class="stock-attr '+attrStyles[v]+'">'+v+'</span>').join('');
 const role=r.rankLabel||'待标注',level=/龙头|总龙|补涨龙/.test(role)?'leader':/核心|前排|中军/.test(role)?'key':/容量/.test(role)?'volume':'other';
 const rank=reviewMode?'<td class="rankCell" title="'+esc(r.detail||role)+'"><span class="stockRank '+level+'">'+esc(role)+'</span>'+
   (r.planNote&&role!==r.planNote?'<small>'+esc(r.planNote)+'</small>':'')+'</td>':'';
 return '<td><div class="stock-id"><button aria-pressed="'+(pin===r.code)+'" title="高亮 '+esc(r.name)+' 分时"><i class="dot" style="--tone:'+r.color+'"></i>'+esc(r.name)+'</button><small>'+r.code+'</small></div></td>'+rank+
  '<td class="height-cell">'+badge+'</td><td class="attr-cell"><div class="attr-list">'+labels+'</div></td>'+
  '<td class="status-cell">'+(r.status==='—'?'—':'<span class="badge '+r.badge+'">'+r.status+'</span>')+'</td>'
}
function reviewTier(row){
 // The primary label includes manual overrides. A plan annotation or
 // the observed board count must not demote a named leader or core.
 for(const role of [row.rankLabel,row.planNote]){
   if(!role||/旧龙|老龙|旧核心|老核心/.test(role))continue;
   if(/后排|非核心|跟随/.test(role))return 5;
   if(/总龙|龙头|补涨龙/.test(role))return 0;
   if(/核心/.test(role))return 1;
   if(/前排/.test(role))return 2;
   if(/中位|容量|中军/.test(role))return 3;
   if(/首板|助攻/.test(role))return 5
 }
 return row.height===1?5:4
}
function compareRows(a,b){
 if(reviewMode&&sort==='rankLabel'){
   // Stable ties preserve the source roster on every quote refresh.
   const tier=reviewTier(a)-reviewTier(b);
   return (desc?-tier:tier)||Number(b.downNow)-Number(a.downNow)
 }
 if(!reviewMode){
   if(a.downNow!==b.downNow)return a.downNow?-1:1;
   if(a.wasSealed!==b.wasSealed)return a.wasSealed?-1:1
 }
 const key=!reviewMode&&sort==='height'&&a.wasSealed?'yesterdayHeight':sort;
 const v=a[key],u=b[key];
 if((v==null)!==(u==null))return v==null?1:-1;
 const cmp=v==null?0:(desc?-1:1)*(typeof v==='string'?v.localeCompare(u,'zh-CN'):v-u);
 if(cmp)return cmp;
 if(sort==='first'&&a.at!==b.at)return (desc?-1:1)*a.at.localeCompare(b.at);
 if(sort==='height'){
   const tie=(b.todayHeight||0)-(a.todayHeight||0);
   if(tie)return tie;
   if((tab===1||tab===ALL)&&a.latest!==b.latest)return (b.latest??-Infinity)-(a.latest??-Infinity);
   if(tab!==1&&a.at!==b.at)return a.at.localeCompare(b.at);
 }
 return a.code.localeCompare(b.code)
}
// Keep stock labels, role badges and other unchanged cells mounted
// between ticks. Rebuild on membership, sort or schema changes. The
// seal expiry timer invalidates this snapshot via invalidatePane('tb').
function paintRows(rows,width){
 const el=$('tb'),prev=painted.get('tb');
 const active=document.activeElement;
 const focused=el.contains(active)&&active.closest('tr[data-code]')?.dataset.code;
 const control=focused&&(active.hasAttribute('data-trend')?'[data-trend]':
   active.hasAttribute('data-seal')?'[data-seal]':'.stock-id button');
 const markup=r=>'<tr data-code="'+r.code+'" class="'+r.cls+'" title="'+esc(r.title)+'">'+
   r.identity+r.cells.join('')+'</tr>';
 const stable=rows.length&&prev?.el===el&&prev.width===width&&prev.rows.length===rows.length&&
   rows.every((r,i)=>r.code===prev.rows[i].code&&r.cells.length===prev.rows[i].cells.length);
 if(!stable){
   el.innerHTML=rows.map(markup).join('')||'<tr><td colspan="'+width+'"><div class="empty">该时点没有'+
     ['触板','昨封','跌停','可见'][tab]+'样本</div></td></tr>'
 }else{
   rows.forEach((r,i)=>{
     const before=prev.rows[i],row=el.rows[i];
     if(before.identity!==r.identity){row.outerHTML=markup(r);return}
     if(before.cls!==r.cls)row.className=r.cls;
     if(before.title!==r.title)row.title=r.title;
     const offset=width-r.cells.length;
     for(let k=0;k<r.cells.length;k++)if(before.cells[k]!==r.cells[k])row.cells[offset+k].outerHTML=r.cells[k]
   })
 }
 // Live re-sorts and replaced cells must not redirect a keyboard press
 // to a different stock. Never steal focus from a dialog or a new tab.
 if(focused&&!active.isConnected){
   const idx=rows.findIndex(row=>row.code===focused);
   if(idx>=0){
     const tr=el.rows[idx];
     (tr.querySelector(control)||tr.querySelector('.stock-id button'))?.focus({preventScroll:true})
   }
 }
 painted.set('tb',{el,width,rows})
}
function renderTable(groups){
 buttons('tabs','tab',tab);
 const cols=[['name','股票'],['height','连板','height-cell'],['attrs','属性','attr-cell'],['status','状态','status-cell'],['line','分时','sidehide trendCell'],['latest',tab===1?'当前溢价':'涨跌幅','latest-col'],['open',tab===1?'开盘溢价':'开盘','open-col'],['rates','涨速','rates'],tab===1?['currentPrice','今价','price-col']:['first','首见','tinyhide']];
 if(reviewMode)cols.splice(1,0,['rankLabel','地位','rankCell']);
 const deltaCol=timeline===Ten?['delta10','10 秒变动','point-change']:['delta','5 分变动','point-change'];
 const fastView=timeline===Three;
 if(!fastView)cols.splice(-1,0,deltaCol);
 const sorter=(key,title)=>'<button class="'+(sort===key?'active':'')+'" data-sort="'+key+'">'+title+(sort===key?(desc?' ↓':' ↑'):'')+'</button>';
 set('th','<tr>'+cols.map(([key,title,cls])=>{
    if(key==='rates')return '<th scope="col" class="rates" title="按区间起始价计算涨速，点击排序。10 秒或 1 分钟涨速达到阈值时高亮。"><div>'+sorter('rate10','10秒涨速')+sorter('rate60','1分涨速')+'</div></th>';
    const head=['line','attrs','status'].includes(key)?title:sorter(key,title);
    const ordered=sort===key;
    return '<th scope="col" class="'+(cls||'')+'"'+(ordered?' aria-sort="'+(desc?'descending':'ascending')+'"':'')+'>'+head+'</th>'
 }).join('')+'</tr>');
 const source=tab===ALL&&!reviewMode?[...new Map(displayOrder.flatMap(j=>groups[j]).map(r=>[r.code,r])).values()]:groups[tab];
 tableRows=source.map(rowAt).sort(compareRows);
 const pinned=tableRows.filter(r=>r.wasSealed).length;
 $('pinnedCount').textContent=tableRows.length?'昨封 '+pinned+' / '+tableRows.length:'';
 const quality=r=>timeline.step<60?['缺价','分钟价','采样 '+timeline.hms(r.bucket[top]),'沿用 '+timeline.hms(r.bucket[top]),'同日成交明细'][r.quality[top]]:'分钟分时';
 const cell=(x,cls='',v=pct(x))=>'<td class="num '+sign(x)+' '+cls+'">'+v+'</td>';
 const trend=r=>{
   const tone=r.latest>0?'#ff7b80':r.latest<0?'#3be3b2':'#a8c9e1';
   const svg=miniature(r.v,[r],reviewMode?tone:r.color,false,null,reviewMode);
   return reviewMode?'<button data-trend="'+r.code+'" title="放大分时与 5 分 K" aria-label="放大查看'+esc(r.name)+'分时与 5 分 K">'+(svg||'暂无分时')+'</button>':svg
 };
 const speedCell=(v,limit,t)=>'<span class="num '+sign(v?.rate)+(Velocity.qualifies(v,limit)?' fast':'')+'" title="'+
   (v?Ten.hms(t)+' · '+v.span+' 秒涨速 '+pct(v.rate):'暂无可比报价')+'">'+pct(v?.rate)+'</span>';
 const rateCell=r=>'<td class="rates"><div>'+
   speedCell(r.rates?.fast,Velocity.short,r.rates?.t)+speedCell(r.rates?.minute,Velocity.long,r.rates?.t)+'</div></td>';
 const bookTime=SealBook.cutoff();
 const lag=reviewMode&&!historical&&seek==null;
 const rows=tableRows.map(r=>{
   const label=lag?'<small class="quoteGap" data-quote="'+r.code+'"></small>':'';
   const cells=['<td class="sidehide trendCell">'+trend(r)+'</td>',
     cell(r.latest,'latest-col',pct(r.latest)+SealBook.chip(r,bookTime)+label),
     cell(r.open,'open-col'),rateCell(r)];
   if(!fastView)cells.push(cell(r[deltaCol[0]],'point-change',fmt(r[deltaCol[0]])));
   cells.push(tab===1?'<td class="num price-col">'+fmtPrice(r.currentPrice)+'</td>':
     '<td class="num tinyhide" title="'+esc(r.how)+'">'+(r.at?.slice(0,timeline.step<60?8:5)||'—')+'</td>');
   return {code:r.code,identity:identityCells(r),cells,
     cls:(r.downNow?'down-row ':r.wasSealed?'yday-row ':'')+(pin===r.code?'active':''),
     title:r.tags.join(' · ')+'\n'+quality(r)+' · 点击高亮分时'}
 });
 paintRows(rows,cols.length);
 SealBook.refresh(bookTime);quoteCoverage()
}
// A replay step changes the cutoff but usually leaves the event universe
// unchanged. Keep one ordered list for this exact set of memberships.
let eventView;
function orderedEvents(starts,riskOnly){
 const prior=eventView,plans=PlanMonitor.events,watch=RiskWatch.events;
 if(prior&&prior.cache===cache&&prior.scope===scope&&prior.plans===plans&&prior.watch===watch&&
    starts.size===prior.starts.size&&[...starts].every(([code,first])=>prior.starts.get(code)===first))return prior;
 const events=scope===2||scope===3||riskOnly?cache.signals.filter(e=>(!riskOnly||signalStyle(e.kind).risk)):[];
 if(scope===6||scope===3||riskOnly){
   for(const e of cache.velocity.events)if((scope===6||e.inTheme)&&(!riskOnly||e.rate<0))events.push(e)
 }
 if(reviewMode&&(scope===2||scope===3||riskOnly)){
   events.push(...PlanMonitor.events.filter(e=>e.theme===theme))
   events.push(...RiskWatch.events.filter(e=>(!riskOnly||signalStyle(e.kind).risk)&&(e.theme===theme||e.c&&starts.has(e.c))))
 }
 if(scope!==2&&scope!==6)for(const e of compiled.events){
   if(scope===1){
     if(e.j!==2||e.type!=='board')continue;
   }else{
     if(!starts.has(e.c)||e.i<starts.get(e.c))continue;
     if(scope===0&&e.type!=='board'||scope===4&&e.type!=='move')continue;
     if(riskOnly&&!signalStyle(e.kind).risk)continue;
   }
   events.push(e)
 }
 const priority=e=>e.kind==='退潮预警'?3:e.type==='board'?2:e.type==='move'?0:1;
 events.sort((a,b)=>Model.seconds(b.time).localeCompare(Model.seconds(a.time))||priority(b)-priority(a));
 return eventView={cache,scope,plans,watch,starts,events,html:[]}
}
function renderEvents(groups){
 buttons('scope','scope',scope);
 const market=reviewMode?groups[2]:compiled.groups.get('全市场')[2].filter(visible),[n,m]=boardCounts(market);
 // Membership is by code. A prior-day winner can hit either limit under a different label.
 const starts=new Map(),zones=[0,0,0];
 for(const r of groups.flat()){
   if(!starts.has(r.code)){
     const zone=Model.band(r.v[top]);if(zone!=null)zones[zone+1]++;
   }
   starts.set(r.code,Math.min(starts.get(r.code)??Infinity,r.first))
 }
 set('moveCounts','<span class="pos">涨超5% <b>'+zones[2]+'</b></span><span class="neg '+(zones[0]?'hasDrops':'')+'">跌超5% <b>'+zones[0]+'</b></span>');
 const riskOnly=scope===5;
 const previous=allEvents,lastView=eventView;
 const view=orderedEvents(starts,riskOnly);
 allEvents=view.events.filter(e=>e.i<=top);
 // Aggregate counts may exceed what minute prices and live samples can timestamp.
 const gaps=[];
 if((scope===0||scope===3||riskOnly)&&top===max&&(top===timeline.last||seek==null)){
   const breaks=new Map();
   for(const e of allEvents)if(e.kind==='炸板')breaks.set(e.c,(breaks.get(e.c)||0)+1);
   for(const c of starts.keys()){
     const up=compiled.memberships.get(c)[0],miss=(up?.count||0)-(breaks.get(c)||0);
     if(miss>0&&visible(up))gaps.push({name:up.name,miss})
   }
 }
 $('untimed').hidden=!gaps.length;
 if(gaps.length){
   $('untimed').querySelector('summary').textContent='另有 '+gaps.reduce((sum,g)=>sum+g.miss,0)+' 次炸板仅有次数';
   $('untimed').querySelector('div').textContent=gaps.map(g=>g.name+' '+g.miss+' 次').join(' · ')
 }
 set('ticker','<div class="tickerline"><span>'+(reviewMode?'本组曾跌停':'全市曾跌停')+' <b>'+market.length+'</b></span><span class="'+(n?'atFloor':'')+'">仍在板 <b>'+n+'</b></span><span>已撬开 <b>'+m+'</b></span></div>');
 // The cursor can advance without adding a single alert. A same-size
 // replacement or correction must still redraw and preserve click indices.
 const unchanged=lastView===view&&previous.length===allEvents.length&&
   allEvents.length&&allEvents.every((e,i)=>previous[i]===e);
 if(unchanged)return;
 setLog('events',allEvents.map((e,position)=>{
   const i=allEvents.length-1-position,prior=view.html[i];
   if(prior?.event===e)return prior.html;
   const html=eventRow(e,i);
   view.html[i]={event:e,html};
   return html
 }),'<div class="empty">截至 '+times[top]+(riskOnly?' 暂无风险异动':' 暂无可核验异动')+'</div>')
}
function eventRow(e,i){
   const {tone:cls,rank,risk}=signalStyle(e.kind);
   const marker=risk?icon(risk==='break'||risk==='critical'?'warning':risk,15):'';
   const change=e.type==='watch'?signalValue(e):e.type==='cycle'?e.rule:num(e.change)?pct(e.change,Math.abs(Math.abs(e.change)-5)<.005?4:2):num(e.d)?fmt(e.d):'';
   const title=(e.c?e.name+' '+e.c+' · ':'')+e.source+' · 点击定位到 '+times[e.i];
   if(e.type==='relay'){
     const sub=e.followers?e.followers.map(f=>f.name).join('、'):'观察后续 60 秒';
     return '<button data-event="'+i+'" data-stock="'+e.c+'" data-kind="'+e.kind+'" '+(risk?'data-risk="'+risk+'" ':'')+
       'class="evt velocity relay tone-'+cls+'" title="'+esc(title)+'"><time>'+e.time+'</time><span class="badge '+cls+'">'+e.kind+
       '</span><span class="ename">'+esc(e.name)+'<small>'+esc(sub)+'</small></span><span class="num '+sign(e.dir)+'">'+
       signalValue(e)+'<small>'+(e.followers?e.age+' 秒后':e.span+' 秒变动')+'</small></span><i>'+icon('right',14)+'</i></button>'
   }
   if(e.type==='velocity'){
     const area=e.planLabel||(e.hot?'情绪核心':theme);
     return '<button data-event="'+i+'" data-stock="'+e.c+'" data-kind="'+e.kind+'" '+(risk?'data-risk="'+risk+'" ':'')+
       'class="evt velocity tone-'+cls+'" title="'+esc(title)+'"><time>'+e.time+'</time><span class="badge '+cls+'">'+e.kind+
       '</span><span class="ename">'+esc(e.name)+'<small>'+esc(area)+'</small></span><span class="num '+sign(e.rate)+'">'+
       pct(e.rate)+'<small>'+e.span+' 秒涨速</small></span><i>'+icon('right',14)+'</i></button>'
   }
   return '<button data-event="'+i+'" data-stock="'+(e.c||'')+'" data-kind="'+esc(e.kind)+'" '+(risk?'data-risk="'+risk+'" ':'')+
     'class="evt '+(e.type||'signal')+' tone-'+cls+(rank===3?' major':'')+'" title="'+esc(title)+'">'+
     '<time>'+esc(e.time)+'</time><span class="badge '+cls+'">'+marker+esc(e.kind)+'</span><span class="ename">'+esc(e.name)+'</span>'+
     '<span class="num '+sign(e.change??e.d)+'">'+change+'</span><i>'+icon('right',14)+'</i></button>'
}
function choose(k){
 // putQuotes writes the live session before the scheduled rebuild. Keep
 // the prior quote snapshot across a chart switch so that the rebuild
 // can still detect that batch's moves, including cross-theme leaders.
 const now=Model.clock();
 if(reviewMode&&!historical&&seek==null&&info.network&&now.active&&s.day===now.day){
   signalStart=lastCycle=null;
   for(let i=pendingNotices.length-1;i>=0;i--)if(!pendingNotices[i].planLabel)pendingNotices.splice(i,1);
   spotlight.prune(e=>!e.fast&&!e.planLabel)
 }else resetAlerts();
 if(reviewMode)$('toast').hidden=true;
 theme=k;cache=null;pin='';scope=3;query='';$('filter').value='';
 tab=ALL;
 const sets=compiled.groups.get(k);
 if(reviewMode&&(mode===1||mode===4))on[3]=true;
 if(!sets.some((rs,j)=>on[j]&&rs.some(visible))){
   const first=displayOrder.find(j=>sets[j].some(visible));
   if(first!=null)on[first]=true;
 }
 resetTableSort();
 $('events').scrollTop=0;rail(false);render()
}
function rail(open){
 document.body.classList.toggle('railopen',open);
 if(open){$('filter').focus();$('filter').select();$('rail').querySelector('.theme.active')?.scrollIntoView({block:'nearest'})}
}
function stop(){clearInterval(auto);auto=0;set('play',icon('play'))}
function jump(i){resetAlerts();stop();seek=Math.min(max,Math.max(0,i));render()}
function replayAlerts(){
 const batch=allEvents.filter(e=>e.i===top).reverse();
 if(scope!==6)for(const e of cache.velocity.events)if(!e.inTheme&&e.i===top)batch.push(e);
 for(const e of PlanMonitor.events)if(e.i===top&&!batch.includes(e))batch.push(e);
 for(const e of RiskWatch.events)if(e.i===top&&!batch.includes(e))batch.push(e);
 batch.push(...HotCore.at(top));
 if(batch.length)presentAlerts(batch.map(e=>({...e,market:scope===1})),true)
}
function run(){
 if(auto){stop();return}
 const restart=seek===null||seek>=max;
 resetAlerts();if(restart)seek=0;render();if(restart)replayAlerts();set('play',icon('pause'));
 auto=setInterval(()=>{seek++;if(seek>=max){stop();seek=max}render();replayAlerts()},1000/speed)
}
function help(){
 const lines=[...compiled.byCode.values()],n=lines.filter(l=>num(l.p?.[max])).length;
 const fresh=historical?'历史回放':info.network?'已连接':'本地快照';
 $('notes').innerHTML='<div class="note"><p><b>'+s.day+'　'+fresh+'</b>　分时至 '+timeLabel(max)+'，该时刻有报价 '+n+' / '+lines.length+' 家。短线侠板块时标 '+esc(s.poolStamp||'—')+'，腾讯报价最新时标 '+esc(info.quoteTime||'—')+'。</p><p>昨日封板取 '+esc(s.prevDay||'待确认')+'。'+esc(s.prevSource||'盘面雷达收盘存档 · 短线侠题材')+'。今日触板以短线侠为主，东方财富补充涨停、炸板和跌停池。第一个标签可能是行业或按强度排在首位的概念。标签不能说明涨跌原因。</p><p>默认每 3 秒一格，可切到 10 秒或 1 分钟。近 15 分放大当前时点之前的分时，左右按钮逐格查看。分笔来自当日成交明细，每格显示截至该时刻的最近成交价，开盘和收盘以行情快照为准。采样为实际报价，分钟为历史分钟价，沿用表示该格缺少新报价，最多保留前价 50 秒。没有报价时留空。点击三张指标卡切换均线，点击成分股高亮全天轨迹。默认合并显示三组个股，按股票代码去重。点「昨日涨停股」可单看昨封股的分时。用题材名旁的对照菜单，单独把昨封、跌停或两者切至全市场。按「/」查找，按 Esc 退出回放。</p><p>按股票代码合并昨、今已知题材。昨封股从开盘起保留，即使今天没有触板或暂无报价。实盘在题材信息到达后补入，回放可能包含后来才确认的归属。「今触板」与「触跌停」从首次可见时刻起标记，炸板或撬开后仍保留。</p><p>「状态」显示所看时刻的状态。当前跌停股优先排在最上方。撬开后保留「触跌停」属性，回到原组。其余昨封股按昨日收盘连板数降序，同板数时优先显示今天仍封板的股票。点击表头仅调整组内顺序。「昨」显示昨天的连板数。今天封板时另列「今」的高度，炸板后仅保留昨日高度。</p><p>三条粗线均按各时刻已入组且有报价的样本等权计算。细线展示已入组个股从开盘起的走势，圆点标记首次可见的价格。入组会改变均值。图下红绿柱表示今触板组近 5 个交易分钟的同涨、同跌占比。两端均有数据且起点已入组才纳入。</p><p>可比样本至少 3 家，至少三分之二同向且平均涨跌幅变化达到 ±0.50 个百分点，才记录同步走强或回落。表中「10 秒变动」或「5 分变动」单位为百分点，图下共振统计仍使用 5 个交易分钟。5 分钟内至少 3 家首次触板时标为「集中触板」。昨封样本不少于 3 家且报价完整，平均溢价转到零轴另一侧并持续至少 1 分钟时标记回正或转负。图上三角形标记这些信号，点击「共振」列表查看对应时点。</p><p>「盘中异动」默认同时显示题材共振和成分股播报。相对昨收严格超过 +5% 或低于 −5% 时记录一次，持续超线不刷屏，回到区间内再突破会再次记录。顶部数字是此刻超线的股票数。开盘或入组时已经超线也会记录。点击异动可定位该分钟并高亮股票。</p><p>涨停、炸板、回封、跌停、撬板和再跌停按可核验时刻逐次记录。秒级异动按所选粒度定位到包含该事件的格末。名单按代码合并，同一股票跨题材也能触发。股池仅有次数的炸板单列，轮询与分钟价可能遗漏瞬间变化。阈值用于观察，未做收益验证。</p><p>股池给出首封或末封的秒级时刻，分笔或分钟价可能更早记录触板，撬板指价格离开跌停价。全市统计受 ST 开关影响，仅覆盖股池与已跟踪个股。行情中断或网页关闭期间可能遗漏已撬板个股。</p></div>'+window.radarHelp();
 if(reviewMode){
   $('notes').innerHTML='<div class="note"><p><b>复盘题材 · '+Watch.day+' 名单</b>　行情日期为 '+s.day+'。只取「地利与题材」前四组。地位列保留梯队角色，旁边列出每日计划的具体定位。题材阶段取自同日复盘，点击阶段可单独调整。点击「管理个股」增删或恢复当前组，修改仅保存在本浏览器，后续同名题材沿用。清除网站数据会清除这些修改。</p>'+
     '<p>复盘视图排除创业板、科创板个股（代码以 30 或 68 开头）。金色线为本组全部有报价个股的等权涨幅，未触板股票也参与。蓝、橙、绿三条线分别只看组内昨封、今日触板和触及跌停的股票。点击卡片开关曲线，点击成分股高亮，点击异动回放。全市跌停提醒只在全市场视图生效。</p>'+
     '<p><b>持仓处理计划与交易计划</b>　最上方单列持仓，下一行显示交易计划。优先读取同一浏览器、同一站点保存的对应复盘表。点持仓股下方的策略展开详情，点股名定位分时，点警告回看。两行都排除 20cm，名单外的股票只单独叠加。同一只股票在两行都有时只预警一次。</p>'+
     '<p><b>退潮预警</b>　题材出现集体退潮时，逐只点名关联持仓和交易计划，即使个股还在上涨。计划股自身跌停、前排走弱且组内另有个股仍跌停，或题材同步回落且前排近 5 分钟下滑至少 0.5 个百分点并有其他成员同跌，也会提醒。前排含计划股和标注为核心、龙头、总龙、中军、情绪候选、前排的成员。走弱指达到该回落幅度、跌超 5% 或触板后尚未回封。提示用于提醒核查。查看其他题材时仍监测计划股所属各组。</p>'+
     '<p><b>重点视图</b>　默认显示题材等权和你选中的个股。点击上方指标卡开关对应均线，点「重点」恢复单条均线。只改变图中曲线，信号与统计始终按完整名单计算。</p><p><b>核心观察</b>　点击股名可同时高亮多条分时线，点「添加」可从组内或按股票名称、代码多选。手动观察仅用于对比，不变更题材成员、风控与均线。点「清空」取消对比，点手动股旁的 × 移出观察栏。实时与历史按题材分别保存在当前浏览器。</p><p><b>核心信号</b>　自动选取组内当日交易计划股及核心、总龙、龙头、中军、前排、高度、身位等角色。可在「管理个股」逐组指定核心或仅作跟随。约 15 秒涨跌达到 0.8% 且价差至少 3 分时先报核心急涨或急跌。随后 60 秒内，以提醒时价格为起点，其他成员至少 2 只且不少于其总数的三分之一同向变动达到 0.4% 和 2 分，核心仍保留至少一半原走势，才报跟涨或跟跌扩散。核心启动时已达到跟随门槛的股票不重复算作跟随。只用秒级报价和完整分笔，不跨午休。方向相同的核心提醒每组至少间隔 90 秒。图上空心点是核心异动，三角形是扩散等题材信号。先后顺序不代表因果。</p>'+
     '<p>左侧红绿条和图下同涨同跌按近 5 个交易分钟计算。两端可比至少 3 只且覆盖本组一半，至少三分之二同向，平均变化达到 ±0.50 个百分点，去掉该方向变动最大一只后其余仍平均同向变化至少 0.20 个百分点，才记录同步走强或回落。图中沿用超过 6 秒的旧价不计入可比样本。样本不足不会解除去重，反向信号可以立即触发。</p>'+
     '<p><b>分歧与回流</b>　比较同一时段内的 3、6、15、30、60 秒价格。两个核心反向急动、核心与同组个股明显反向或核心强弱分化，提示分歧。至少 3 只且超过半数组员同步走强，核心领涨并有后排参与，才提示启动。核心仍未翻红时只报水下修复。开盘走弱、同步回落或分歧后的启动，先报回流启动。强回流需要连续 9 秒全组有可核数据、至少三分之二走强、多数在昨收上方，且没有同窗明显走弱或题材风险。仅有三核心时注明后排未覆盖。</p>'+
     '<p><b>后排回吐</b>　核心先动后，跟涨扩散的观察期包含第 60 秒。后排相对本轮起点曾涨至少 0.8% 且至少 3 分，回吐过半就不再计入跟涨。核心仍强时，至少两只且不少于一半后排回吐过半，各自从高点跌至少 0.8% 且至少 3 分，提示题材分歧。分歧持续时保留警告。重新同步走强，或分歧条件消失且完整报价平稳 15 秒，才解除。</p>'+
     '<p><b>核心回落</b>　从共同起点涨幅达到 0.8% 且至少 3 分的核心，须各自守住一半涨幅。启动或修复中及结束后 15 秒内，任一核心在 15 秒内回撤至少 0.8%，价差达到 3 分（4 秒内为 2 分），中断走强并预警。触发的核心均须收复触发跌幅的一半并保持 15 秒，缺报价或跨午休会重计。守稳期间如有新的同步拉升，仅显示观察提示，风险解除前不确认强回流。核心满 5 秒无新报价暂停确认走强，保留已确认风险。</p>'+
     '<p><b>核心缓慢转弱</b>　回落超过 15 秒时，如果核心已回吐本轮涨幅的一半以上，且相对本轮高点累计回撤至少 0.8% 和 3 分，同样提示核心回落。恰好守住一半时不触发这条累计回撤规则。</p>'+
     '<p><b>触跌停已撬</b>　首次发现日低触板，或已触板的优先股距离跌停不超过昨收的 2% 时，额外核对两次报价之间的成交。同时最多核对两只，持仓和计划优先。成交核实后按成交时刻记录，只有日低或分钟价时，首触时刻待核。再触板或跌回修复门槛以内，60 秒重新计时。个股修复不会撤销当日锁定。</p>'+
     '<p><b>重点风控</b>　常山北明、拓维信息、华胜天成优先跟踪。量子题材另盯二六三。每组可自行调整。核心跌停且含该股至少 3 只跌幅达到 5%、过半下跌、至少三分之二有秒级数据时提示集体退潮。阶段优先使用手动标注，未设置时读取上一交易日复盘。只有明确标注高位震荡或退潮阶段时，核心触跌停即当日整组禁做，下一交易日重评。</p>'+
     '<p><b>即时风险</b>　持仓、交易计划、题材核心和当前组优先。连续报价间隔 1 至 4 秒下跌至少 0.8% 且不少于 2 分时提示瞬时急杀。距跌停不超过昨收的 1% 时提示逼近跌停。报价超过 5 秒标为迟到。信号上屏目标为 10 秒。行情完整度按 5、7、8、10 秒分段，超过 10 秒计入超时。</p>'+
     '<p>相邻采样格内的实时报价最多相差 3 秒可核对分歧及集体退潮。同一格内先跌停再撬板，按可核实的成交先后判断是否曾同时深水。个股撬板修复独立计时。重点风控股仍跌 5% 或更多、或秒级报价缺失时，暂停确认题材走强。</p>'+
     '<p><b>跨题材核查</b>　切换图表后，其他复盘题材仍监测分歧与回流。启动初期及强回流的 9 秒确认期内，持仓、计划和当前题材优先核查。与急跌、临近跌停共用最多 5 个并发名额。成交缺口未核实时，该组暂缓确认强回流，负面预警正常触发。</p>'+
     '<p>历史回放优先使用归档中的上一交易日复盘梯队。前日名单待核时只显示固定观察组。演练的自选修改与实时名单分开保存。日期列表分列复盘股分笔、仅分钟和缺行情数量，分钟价不能证明精确触发秒数。</p></div>'+window.radarHelp()
 }
 $('notes').insertAdjacentHTML('afterbegin','<div class="note">'+
   '<p><b>行情完整度</b>　持仓、计划和题材核心按个股报价时间独立核查。满 5 秒待核，满 15 秒提醒停更。实时补到的最近 20 秒内的关联风险只报一次。点停更提示查看缺价名单。</p>'+
   '<p><b>核心与后排</b>　核心异动后第 15、30 秒显示跟随情况。非弱势急涨后核心守住一半涨幅，跟涨不足且至少半数、至少两只后排持续走低 15 秒，在观察期末提示孤立拉升。核心急跌后一分钟内保留一半跌幅，至少半数且不少于两只后排同跌，提示退潮加速。后排变动按 0.4% 且至少 2 分核查。</p>'+
   '<p><b>风险传导</b>　核心急跌、另一核心跌停、首板集体炸板、疑似分流或反弹背离中至少两项叠加，或出现退潮加速时，点名关联持仓与计划。急跌收复跌幅一半并维持 15 秒后解除该项观察。跌停修复和仓位纪律独立执行。</p>'+
   '<p><b>风控复盘</b>　点击行情完整度旁的「风控复盘」核对预警后的 1、3、5 分钟最大回撤。当天收到收盘行情后按执行名单在本机保存最近 60 日汇总，页面关闭期间不采集。历史回放按当前名单重算，不能用于推断实盘命中率。</p>'+
   '<p><b>四项预警</b>　点持仓风控栏中的项目看依据，点「风控设置」调整阈值。回撤按观测高点计算，集中度使用复盘持仓表。疑似分流比较复盘题材的相对强弱，疑似假修复核查弱势核心反弹后能否守住涨幅、带动后排。出现这两种题材风险时暂缓回流提示，既有两项仓位纪律不变。缺少秒级样本时不推断快速变化。</p>'+
   '<p><b>持仓风控</b>　按执行日合并持仓和交易计划，风险未解除时常驻。点股名展开原因、触发时间和预案。多个题材分别判断和解除，点题材名可查看对应分时。同级实时风险优先显示持仓，再看交易计划。切换全市场、分时粒度或回看今天的图表，仍跟随最新报价。打开日期档案时暂停实盘。跌停需脱离跌停价至少 1 个百分点持续 60 秒，深水需回到 −4.5% 以上，炸板需回封，各自解除。预案文字仅供核对，不会自动下单。</p>'+
   '<p><b>风险待核</b>　连续交易时，持仓、计划或核心股满 5 秒没有新报价即待核。上次报价跌幅达到 5% 或距跌停不超过昨收的 1% 时，顶部点名并注明上次报价时间。开启声音后，满 6 秒轻提示，同股一分钟内最多一次。满 15 秒单独提醒停更。缺数不算修复，待核不触发禁做，也不计入正式信号的 10 秒统计。</p>'+
   '<p><b>3 秒分时</b>　交易时段约每 3 秒请求报价，按行情源的实际时间记录。涨速只显示 10 秒和 1 分钟两档。切换 10 秒或 1 分钟视图不会降低采样频率。打开历史档案时暂停采样。</p>'+
   '<p><b>快速下杀与快速拉升</b>　涨速按区间起始价计算。约 10 秒涨跌达到 1%，或约 1 分钟达到 2%，且价差至少 0.02 元时提醒。允许采样时间分别偏差 4 秒和 5 秒，显示实际秒数。午休、竞价和缺价沿用不参与。每只股票同方向冷却 60 秒，反向可立即提醒。</p>'+
   '<p>点「涨速」查看当前题材、持仓、交易计划和情绪核心的记录。提醒大字为区间涨速，当日涨跌幅另列。成分股涨速可点表头排序，短时下杀会留在右侧负面记录。分钟档案缺少分笔时只计算 1 分钟涨速。</p>'+
   '<p><b>市场情绪核心标的</b>　每天北京时间 09:15 采集同花顺 A 股人气日榜前 30 名，保留原排名，包括 20cm 个股。页面标明实际采集时间。报价按盘中频率更新，缺价不参与统计。展开可看明细和预警回放。</p>'+
   '<p><b>情绪传导</b>　摘要只展示一组关联。点「查明细」可看其他题材、当日持仓与交易计划。深水包含跌停。「同题材」只表示名单关联。只有核心先动、其他个股随后 60 秒内满足跟随条件，才标为跟涨或跟跌。先后顺序不能证明因果。秒数旁的百分比是区间涨速，名单里的涨跌幅相对昨收。</p>'+
   '<p><b>个股预警</b>　相对昨收跌幅达到 5% 进入深水，回升至跌幅小于 4.5% 后允许再次提醒。跌停按实际跌停价和行情记录单独判断。</p>'+
   '<p><b>集体负反馈</b>　任一条件满足即预警。① 至少 20 只下跌且有价股平均跌幅达到 2%。② 近 5 个交易分钟至少 20 只回落且可比股平均回落至少 1 个百分点。③ 至少 6 只深水或 3 只仍跌停。</p>'+
   '<p><b>负面信号</b>　图表右栏按时间倒序保留当前题材、交易计划和情绪核心的风险记录。点记录跳到触发时刻，点「回到最新」或「回到收盘」查看后续。回放只列出截至所选时刻的信号。手机上列表位于图表下方。</p>'+
   '<p><b>声音提醒</b>　点页头「声音关」开启，开关在本浏览器保存。正面提示一声。多次点击「试听」可依次试听一般走弱两声、深水或跌超 5% 四声、跌停或再跌停六声、计划退潮或集体负反馈十声。高风险会打断低风险提示。同批信号只播放最紧急的一档。实时和回放均生效。</p>'+
   '<p><b>大字提醒</b>　异动在左下角出现并淡出，负面信号加粗显示。计划退潮和集体负反馈显示 12 秒，涨停、跌停、回封和再跌停显示 8 秒，深水显示 7 秒，炸板、撬板和题材共振显示 5 秒，涨跌超 5% 显示约 3 秒。按 Esc 或 × 立即收起。关闭大字或声音仍保留负面记录。</p></div>');
 $('modal').showModal();$('modal').scrollTop=0
}
function download(){
 const area=globalPool(tab)?'全市场':theme;
 const rows=[['交易日','时刻','题材','股池','代码','名称','属性','连板标记','昨日连板数','当前在板连板数','昨收','开盘涨幅%','价格','涨跌幅%','近5分变化(百分点)','近10秒变化(百分点)','首见时刻','状态','标签'],...tableRows.map(r=>[s.day,timeLabel(top),r.area,tab===ALL?'全部成分股':names[tab],r.code,r.name,r.attrs.join(' / '),[r.prevLabel,r.nowLabel].filter(Boolean).join(' / '),r.yesterdayHeight,r.todayHeight,r.base,r.open?.toFixed(2),r.p[top],r.latest?.toFixed(2),r.delta?.toFixed(2),r.delta10?.toFixed(2),r.at,r.status,r.tags.join(' / ')])];
 const bookTime=SealBook.cutoff();
 rows[0].push('地位','题材阶段','10秒涨速%','1分钟涨速%','封单快照时间','封单量(手)','较前变化(手)','较前变化%');
 tableRows.forEach((r,i)=>{
   const b=SealBook.inspect(r,bookTime);
   rows[i+1].push(reviewMode?r.rankLabel:'',reviewMode?Watch.stage(theme).label:'',r.rate10?.toFixed(2),r.rate60?.toFixed(2),
     ...(b?.fresh?[b.time,b.qty,b.diff,b.change?.toFixed(2)]:['','','','']))
 });
 const quote=v=>{let t=String(v??'');if(/^[=+@\t\r-]/.test(t)&&!Number.isFinite(+t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
 const blob=new Blob(['\ufeff'+rows.map(a=>a.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=s.day+'-'+timeLabel(top).replaceAll(':','')+'-'+area+'-'+names[tab]+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)
}
// Keep jumps below the pinned risk inventory, even when a new alert
// or an expanded plan changes its height during replay.
const chartPanel=$('mainchart');
function sizeGuard(){
 chartPanel.style.setProperty('--guard-height',$('guard').offsetHeight+'px')
}
new ResizeObserver(sizeGuard).observe($('guard'));
function expand(){
 const big=document.body.classList.toggle('big');
 GuardPanel.place(big);
 // The enlarged guard is height-capped. Update the sticky header before
 // scrolling, without waiting a frame for the resize observer.
 sizeGuard();
 const label=big?'退出放大':'放大图表';
 set('expand',icon(big?'close':'expand'));$('expand').title=label;
 $('expand').setAttribute('aria-label',label);
 if(big){
   // On a phone the plans and metrics can take up the entire first
   // screen. Scroll only the enlarged panel, never the underlying page.
   const frame=chartPanel.getBoundingClientRect();
   const bottom=chartPanel.querySelector('.player').getBoundingClientRect().bottom;
   chartPanel.scrollTop+=Math.max(0,Math.ceil(bottom-frame.bottom)+1)
 }else chartPanel.scrollTop=0
}
// The phone scrolls inside #radarPage. Respect the pinned risk rows on
// both scroll surfaces and move keyboard focus without a second scroll.
// An alert can open below two screens of plans. Only move the desk if
// the trace or the time controls would be clipped by a pinned warning.
function revealTrace(){
 const graph=$('graph'),frame=$('radarPage');
 const rect=graph.getBoundingClientRect(),bottom=chartPanel.querySelector('.player').getBoundingClientRect().bottom;
 const big=document.body.classList.contains('big');
 const edge=big?chartPanel.getBoundingClientRect().bottom:getComputedStyle(frame).overflowY==='auto'?frame.getBoundingClientRect().bottom:innerHeight;
 if(rect.top>=$('guard').getBoundingClientRect().bottom&&bottom<=edge)return;
 if(!big)return deskJump(false);
 chartPanel.scrollTop+=Math.min(bottom-edge+4,rect.top-$('guard').getBoundingClientRect().bottom-4)
}
function deskJump(stocks){
 sizeGuard();
 const target=stocks?$('stockSheet'):document.querySelector('.graphhead');
 target.scrollIntoView({block:'start'});
 if(!stocks){
   // When all controls cannot fit, keep the trace and replay controls
   // together directly below the pinned guard. Never change the cursor.
   const frame=$('radarPage'),phone=getComputedStyle(frame).overflowY==='auto';
   const bottom=document.querySelector('.player').getBoundingClientRect().bottom;
   const room=$('graph').getBoundingClientRect().top-$('guard').getBoundingClientRect().bottom;
   const shift=Math.min(bottom-(phone?frame.clientHeight:innerHeight)+12,room-8);
   if(shift>0)(phone?frame:window).scrollBy(0,Math.ceil(shift))
 }
 (stocks?target:$('graph')).focus({preventScroll:true})
}
$('jumpChart').onclick=()=>deskJump(false);
$('jumpStocks').onclick=()=>deskJump(true);
$('jumpRisk').onclick=()=>{
 const panel=$('riskRail');
 panel.scrollIntoView({block:'start'});panel.focus({preventScroll:true})
};
document.addEventListener('click',e=>{
 let el=e.target.closest('button,tr[data-code]');if(!el)return;
 if(el.dataset.seal)return SealBook.open(el.dataset.seal);
 if(el.dataset.trend)return Trend.open(tableRows.find(r=>r.code===el.dataset.trend));
 if(el.closest('tr[data-code]'))el=el.closest('tr[data-code]');
 const d=el.dataset;
 if(d.channel||d.record!=null)return RiskRail.select(d);
 if(d.pathStock)return HotCore.select({hotStock:d.pathStock});
 if(d.hotStock||d.hotEvent!=null)return HotCore.select(d);
 if(d.cue)return PlanMonitor.reveal(d.cue);
 if(el.id==='briefToggle')return PlanMonitor.toggleBrief();
 if(d.holdingInfo)return PlanMonitor.toggleDetails(d.holdingInfo);
 if(d.transmission){
   const linked=RiskWatch.transmission(d.transmission,top);
   if(linked){
     if(linked.theme!==theme)choose(linked.theme);
     pin=d.transmission;render();$('cycleBar').click()
   }
   return
 }
 if(d.holding||d.holdingAlert)return PlanMonitor.select(d.holding||d.holdingAlert,!!d.holdingAlert,true);
 if(d.plan||d.planAlert)return PlanMonitor.select(d.plan||d.planAlert,!!d.planAlert);
 if(d.step)return changeStep(+d.step);
 if(d.theme)return choose(d.theme);
 if(d.quick)return choose(d.quick);
 if(d.order!=null){order=+d.order;themes();$('themes').scrollTop=0;return}
 if(d.layer!=null){
  const j=+d.layer;if(on[j]&&on.filter(Boolean).length===1)return toast('至少保留一组曲线');
  on[j]=!on[j];pin='';render();return
 }
 if(d.mode!=null){
   mode=+d.mode;
   if(reviewMode){
     // A new preset starts with a clean chart. Cards still toggle individual averages.
     on=[mode===0||mode===2,mode===3||mode===2,mode===2,true]
   }else if(mode===3)on[1]=true;else if(mode===0)on[0]=true;
   pin='';render();return
 }
 if(d.tab!=null){tab=+d.tab;pin='';resetTableSort();render();return}
 if(d.scope!=null){scope=+d.scope;$('events').scrollTop=0;renderEvents(cache.sets.map(rs=>rs.filter(visible)));return}
 if(d.sort){
   const focused=document.activeElement===el;
   desc=sort===d.sort?!desc:!['name','first','rankLabel'].includes(d.sort);sort=d.sort;
   document.querySelector('.tablewrap').scrollTop=0;renderTable(cache.sets.map(rs=>rs.filter(visible)));
   if(focused)$('th').querySelector('[data-sort="'+sort+'"]')?.focus({preventScroll:true});
   return
 }
 if(d.code){pin=pin===d.code?'':d.code;render();if(innerWidth<961&&pin)revealTrace();return}
 if(d.event!=null){
   const r=allEvents[allEvents.length-1-Number(d.event)],oldScope=scope;if(scope===1&&!globalPool(2))choose('全市场');
   scope=oldScope;pin=r.c||r.focus||'';tab=ALL;
   if(!r.hot&&(!reviewMode||mode!==4))on[r.c?r.j:signalLayer(r)]=true;
   resetTableSort();
   jump(r.i);presentAlerts([{...r,market:scope===1}],true,true);
   $('events').scrollTop=0;revealTrace();return
 }
 switch(el.id){
   case 'choose':if(document.body.classList.contains('big'))expand();rail(true);break;
   case 'st':resetAlerts();st=!st;rebuild(s);break;
   case 'primary':resetAlerts();primary=!primary;rebuild(s);break;
   case 'refresh':if(!historical){stream.refresh(true);Watch.sync(true);HotCore.sync(true)}break;
   case 'play':run();break;
   case 'prevSlot':jump(top-1);break;
   case 'nextSlot':jump(top+1);break;
   case 'zoomTime':zoomTime=!zoomTime;render();break;
   case 'speed':speed=speed===5?15:speed===15?1:5;el.textContent=speed+'×';if(auto){stop();run()}break;
   case 'latest':resetAlerts();stop();seek=null;render();break;
   case 'expand':expand();break;
   case 'closeRail':rail(false);break;
   case 'pin':pin='';render();break;
   case 'help':case 'state':help();break;
   case 'closeHelp':$('modal').close();break;
   case 'download':download();break;
 }
});
$('scrim').onclick=()=>rail(false);
$('filter').oninput=e=>{query=e.target.value.trim();themes();$('themes').scrollTop=0};
$('filter').onkeydown=e=>{if(e.key==='Enter'){const b=$('themes').querySelector('button');if(b)choose(b.dataset.theme)}};
// Dragging may emit several inputs before the monitor can repaint.
 // Keep the final target, never skip a timed replay step or key press.
const slider=$('track');
let dragging=false,dragFrame=0,dragSlot;
function finishDrag(){
 if(dragFrame){cancelAnimationFrame(dragFrame);dragFrame=0;jump(dragSlot)}
 dragging=false
}
slider.addEventListener('pointerdown',()=>{dragging=true;stop()});
slider.oninput=e=>{
 const i=Number(e.target.value);
 if(!dragging){jump(i);return}
 dragSlot=i;
 if(!dragFrame)dragFrame=requestAnimationFrame(()=>{dragFrame=0;jump(dragSlot)})
};
slider.addEventListener('change',finishDrag);
slider.addEventListener('blur',finishDrag);
document.addEventListener('pointerup',finishDrag);
document.addEventListener('pointercancel',finishDrag);
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]')||!s)return;
 if(e.key==='/'&&e.target!==$('filter')){e.preventDefault();if(document.body.classList.contains('big'))expand();rail(true)}
 if(e.key==='Escape'){
   if(spotlight.visible){spotlight.clear();return}
   if(document.body.classList.contains('railopen')||query){rail(false);query='';$('filter').value='';$('filter').blur();themes()}
   else if(document.body.classList.contains('big'))expand();
   else{stop();seek=null;pin='';render()}
 }
});
const stream=marketStream(structuredClone(BUNDLED),data=>{if(!historical)rebuild(data)},p=>{if(!historical)report(p)},e=>{if(!historical)notify(e)},FastRisk.sample,FastRisk.recovered,FastRisk.turn);
function viewArchive(record){
 FastRisk.clear();
 stream.stop();stop();resetAlerts();info={};seek=null;pin='';tab=ALL;scope=3;resetTableSort();
 $('events').scrollTop=0;$('toast').hidden=true;
 const wasReplay=!!historical;
 historical=record;
 document.body.classList.toggle('archiveView',!!record);
 if(record||wasReplay){
   Watch.useArchive(record);updateWatch();
   if(reviewMode&&!watchGroups.some(g=>g.title===theme))theme=watchGroups[0].title;
   if(!record)Watch.sync()
 }
 $('backLive').hidden=$('archiveBar').hidden=!record;
 $('refresh').hidden=!!record;
 const fineButton=document.querySelector('[data-step="10"]');
 const threeButton=document.querySelector('[data-step="3"]');
 threeButton.disabled=!!record&&!record.three;
 threeButton.title=threeButton.disabled?'当日无三秒样本或分笔明细':'按 3 秒回放';
 fineButton.disabled=!!record&&!record.fine;
 fineButton.title=fineButton.disabled?'当日仅有分钟分时':'按 10 秒回放';
 if(record){
   const step=record.three?Three:record.fine?Ten:Model;
   timeline=step;({times,back,index,atLimit}=step);
   if(reviewMode&&record.theme&&watchGroups.some(g=>g.title===record.theme))theme=record.theme;
   else if(reviewMode&&record.focus){
     const target=watchGroups.find(g=>g.stocks.some(r=>r.priority&&r.code===record.focus))||
       watchGroups.find(g=>g.stocks.some(r=>r.code===record.focus));
     if(target)theme=target.title
   }
   rebuild(record.session,record.at)
 }else{
   timeline=Three;({times,back,index,atLimit}=Three);
   stream.start()
 }
}
QuoteClock.start();
HotCore.init();Watch.init();Observe.init();Trend.init();RhythmPanel.init();CyclePanel.init();BoardPanel.init();RiskWatch.init();GuardPanel.init();switchView(reviewMode,true);startHistory(RhythmTrail);
// A reconnect may happen between pool polls. The stream already serializes
// requests. Coalesce network flaps and never wake a historical session.
let nextReconnect=0;
window.addEventListener('online',()=>{
 if(historical||!s||document.hidden||Date.now()<nextReconnect)return;
 nextReconnect=Date.now()+5000;
 stream.refresh(true);
 HotCore.sync(true)
});
document.addEventListener('visibilitychange',()=>{if(!historical&&s&&!document.hidden&&Date.now()-(info.checked||0)>3000)stream.refresh()});
