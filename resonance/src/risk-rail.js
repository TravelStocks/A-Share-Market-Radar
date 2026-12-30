// A dated, seekable log. The screen overlay and the lower monitor have their
// own filters and timers, neither of which can remove an entry from this list.
const RiskRail=(()=>{
 let channel='all',source,entries=[],shown=[],day='',view='',lastCount=-1;
 const observed=new Map();
 const list=document.getElementById('riskList');
 let scrolled=false;
 list.addEventListener('scroll',()=>{scrolled=list.scrollTop>=3},{passive:true});
 const family=e=>signalStyle(e.kind).risk;
 const order={critical:4,limit:3,drop:2,rush:2,break:1,slide:1};
 const group=e=>e.planLabel||e.kind==='退潮预警'?'plan':e.hot?'hot':'theme';
 const label=e=>group(e)==='plan'?[e.planLabel||'交易计划',e.theme].filter(Boolean).join(' · '):
   e.hot?'情绪核心'+(e.rank?' · 第 '+e.rank+' 名':''):e.market?'全市场':e.type==='cycle'?e.reason:e.type==='relay'?e.theme:theme;
 const key=e=>[e.c||e.kind,e.type==='watch'?e.kind:family(e)==='drop'?'深水':e.kind,Model.seconds(e.time),e.followers||e.type==='cycle'||e.type==='watch'||e.kind==='退潮预警'?e.theme:''].join('/');
 function remember(events){
   // Keep a received quote even if a later update replaces the latest price in
   // this bucket. Only the active theme, plans and the top 30 may contribute.
   for(const e of events){
     if(!family(e)||e.type==='cycle'||e.type==='watch'&&!['核心回落','题材分歧'].includes(e.kind))continue;
     if(e.type==='watch'){
       // Keep a warning the user actually received if a correction later
       // removes it from the recomputed timeline. Never re-alert it.
       observed.set([reviewMode,key(e)].join('/'),{...e,review:reviewMode});
       continue
     }
     const area=group(e)==='theme'&&e.type!=='relay'?theme:'';
     const record={...e,area,review:reviewMode};
     observed.set([area,reviewMode,group(e),key(e)].join('/'),record)
   }
   source=null;draw()
 }
 function collect(){
   const starts=new Map(),rows=new Map(),sampled=new Set();
   for(const r of cache.sets.flat())starts.set(r.code,Math.min(r.first,starts.get(r.code)??Infinity));
   function add(e){
     const risk=family(e),kind=group(e);
     if(!risk||channel!=='all'&&channel!==kind)return;
     const id=key(e);
     // A ranked stock can also belong to the selected theme. Its two source
     // tabs retain the record, while the combined view shows one crossing.
     const old=rows.get(id);
     if(!old||e.planLabel||e.hot&&!old.planLabel)rows.set(id,e);
     else if(e.type==='relay'&&!e.followers&&e.theme!==old.theme){
       rows.set(id,{...old,themes:[...(old.themes||[old.theme]),e.theme]})
     }
     if(e.hot||e.type==='signal'||!e.c)sampled.add([kind,e.c,e.kind,e.i].join('/'))
   }
   for(const e of cache.signals)add(e);
   for(const e of flows?.events||[])if(e.theme!==theme)add(e);
   for(const e of cycle?.events||[])if(e.theme!==theme)add(e);
   for(const e of compiled.events){
     if(reviewMode&&channel!=='theme'){
       const plan=PlanMonitor.tag(e);
       if(plan.planLabel)add(plan)
     }
     if(starts.has(e.c)&&e.i>=starts.get(e.c))add(e);
     else if(!reviewMode&&e.j===2&&family(e)==='limit')add({...e,market:true})
   }
   for(const e of PlanMonitor.events)add(e);
   if(reviewMode&&channel!=='theme')for(const e of RiskWatch.linkedCycles)add(e);
   for(const e of RiskWatch.events){
     if(channel==='theme'&&!e.c)add({...e,planLabel:''});
     else add(e)
   }
   for(const e of HotCore.events)add(e);
   for(const e of FastRisk.events)if(reviewMode||e.planLabel||e.hot)add({...e,i:Math.min(max,index(e.time,true))});
   for(const e of cache.velocity.events){
     if(e.inTheme&&channel==='theme')add({...e,hot:false,planLabel:null});
     else if(e.hot&&channel==='hot')add({...e,planLabel:null});
     else add(e)
   }
   if(!historical)for(const e of observed.values()){
     if(e.review!==reviewMode||e.area&&e.area!==theme)continue;
     if(e.type==='relay'&&!flows?.groups.get(e.theme)?.cores.some(r=>r.code===e.c))continue;
     const i=Math.min(max,index(e.time,true));
     if(e.type==='watch'){
       if(!rows.has(key(e))&&compiled.groups.has(e.theme)){
         // The recomputed timeline combines simultaneous facts. An
         // upgrade already delivered separately is still supported.
         const split=e.upgrade&&rows.get(key({...e,kind:'题材分歧'}));
         const valid=split&&split.pairedDrop?.focus===e.focus;
         add({...e,i,reason:valid?e.reason:'曾预警，最新数据已更正 · '+e.reason})
       }
       continue
     }
     if(!sampled.has([group(e),e.c,e.kind,i].join('/'))&&!rows.has(key(e)))add({...e,i})
   }
   entries=[...rows.values()].sort((a,b)=>b.i-a.i||Model.seconds(b.time).localeCompare(Model.seconds(a.time))||
     order[family(b)]-order[family(a)]);
   source=cache;lastCount=-1
 }
 function item(e,id){
   const risk=family(e),area=e.type==='watch'?(e.planLabel||(e.hot?'情绪核心':e.theme||'复盘题材')):e.themes?.join(' / ')||label(e),value=signalValue(e);
   // Keep the complete record for replay. Print the source once, beside
   // the timestamp, and keep the affected stock names with the evidence.
   const source=e.planLabel&&e.name===e.theme?e.planLabel:area===e.name?'':area;
   const evidence=source&&e.reason?.startsWith(source+' ')?e.reason.slice(source.length+1):e.reason;
   const title=[source,e.c,evidence||e.source,'点击回放 '+e.time].filter(Boolean).join(' · ');
   // Consecutive threshold crossings share a source line. Every time,
   // price and replay target stays visible.
   const newer=shown[id-1];
   const threshold=['跌超5%','深水'].includes(e.kind);
   const repeat=newer&&e.c&&(threshold||e.kind==='退潮预警'||risk==='limit')&&
     newer.c===e.c&&newer.kind===e.kind&&newer.type===e.type&&newer.theme===e.theme&&
     newer.planLabel===e.planLabel&&newer.hot===e.hot&&newer.rank===e.rank&&newer.market===e.market&&
     !e.themes&&!newer.themes&&!e.followers&&!newer.followers&&(threshold||signalValue(newer)===value);
   const inline=e.type==='watch'&&!value&&!source&&e.name?.length<=8;
   return '<button data-record="'+(shown.length-1-id)+'" data-kind="'+esc(e.kind)+'" data-stock="'+(e.c||'')+
     '" data-risk="'+risk+'" title="'+esc(title)+'"'+(repeat?' class="riskRepeat"':inline?' class="riskTheme"':'')+'>'+
     '<span class="riskRow"><strong>'+esc(e.kind)+'</strong><b>'+esc(e.name)+'</b>'+
     '<span class="num '+sign(e.rate??e.change??e.d)+'">'+esc(value)+'</span></span>'+
     '<span class="riskMeta"><time>'+esc(e.time)+'</time>'+(e.type==='velocity'?'<b>'+e.span+' 秒涨速</b>':e.type==='relay'?'<b>'+(e.followers?e.age+' 秒后':e.span+' 秒变动')+'</b>':'')+(source?'<span>'+esc(source)+'</span>':'')+icon('right',13)+'</span>'+
     (e.type==='watch'||e.type==='cycle'&&e.planLabel?'<span class="riskEvidence">'+esc(evidence)+'</span>':'')+
     (e.followers?'<span class="riskFollowers">跟跌　'+esc(e.followers.map(f=>f.name).join('、'))+'</span>':'')+'</button>'
 }
 function draw(){
   if(!s||!cache)return;
   if(day!==s.day){day=s.day;observed.clear()}
   if(!reviewMode&&channel==='plan')channel='all';
   RiskWatch.rail(channel);
   const next=[day,theme,reviewMode,historical?.source,channel].join('/');
   for(const btn of $('riskChannels').children){
     btn.hidden=btn.dataset.channel==='plan'&&!reviewMode;
     btn.setAttribute('aria-pressed',String(btn.dataset.channel===channel))
   }
   if(source!==cache||next!==view)collect();
   const offset=entries.findIndex(e=>e.i<=top),count=offset<0?0:entries.length-offset;
   if(lastCount===count&&count)return;
   const reset=scrolled&&(next!==view||count<shown.length);
   shown=count?entries.slice(offset):[];
   $('riskCount').textContent=count+' 条';
   setLog('riskList',shown.map(item),'<div class="riskEmpty">截至 '+timeLabel(top)+' 暂无负面信号</div>');
   if(reset){list.scrollTop=0;scrolled=false}
   lastCount=count;view=next
 }
 function select(d){
   if(d.channel){channel=d.channel;draw();return}
   const e=shown[shown.length-1-Number(d.record)];
   if(!e)return;
   if(group(e)==='plan'&&!reviewMode)switchView(true);
   if(e.market&&theme!=='全市场')choose('全市场');
   else if((group(e)==='plan'||e.type==='relay'||e.type==='cycle'||e.type==='watch')&&theme!==e.theme&&compiled.groups.has(e.theme))choose(e.theme);
   pin=e.c||e.focus||'';tab=ALL;
   if(!e.hot)on[e.c?e.j??(reviewMode?3:0):signalLayer(e)]=true;
   jump(e.i);presentAlerts([e],true,true);
   $('graph').scrollIntoView({block:'nearest'})
 }
 return {draw,remember,select}
})();
