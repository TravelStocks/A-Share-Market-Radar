// Four independent checks. The display cursor may lag the native 3s clock.
// Concentration describes a roster, never an invented intraday trade.
const RiskWatch=(()=>{
 const defaults={minutes:1,drop:1.5,cap:30,gap:1.5,wait:60},storeKey='theme-radar.risk-settings.v1';
 const fields={minutes:'riskMinutes',drop:'riskDrop',cap:'riskCap',gap:'riskGap',wait:'riskWait'};
 let config={...defaults},snapshot=null,live=[],log=[],current=[],slot=0,links=[];
 const tag='持仓回撤',capTag='持仓集中',flowTag='疑似分流',weakTag='疑似假修复';
 const amount=n=>Number(n.toFixed(2))+'%';
 const names=(codes,plans)=>codes.map(c=>plans.get(c)?.name||c).join('、');
 const themesAt=i=>snapshot?[...snapshot.themes.groups].flatMap(([theme,g])=>
   (g.states[i]||[]).map(x=>({...x,theme}))):[];
 const positionAt=i=>snapshot?[...snapshot.positions].flatMap(([c,r])=>{
   const state=r.states[i];
   return state?[{...state,c,name:snapshot.plans.get(c).name,kind:tag}]:[]
 }):[];
 const stamp=e=>[e.kind,e.theme,e.c,e.i].join('/');
 function compile(market,flows,plans,risks){
   const prior=snapshot;
   live=[];log=[];snapshot=null;
   if(!market)return;
   const themes=ThemeRisk.compile(market,flows,config),positions=new Map(),membership=new Map();
   const future=PlanMonitor.nextHoldings,preview=!!future.length;
   const portfolio=preview?new Map(future.map(p=>[p.code,p])):plans;
   for(const [area,sets] of market.groups)for(const {code} of sets[3]){
     if(!portfolio.has(code))continue;
     if(!membership.has(code))membership.set(code,[]);
     membership.get(code).push(area)
   }
   const exposure=PositionRisk.exposure(portfolio,membership,config);
   const active=exposure.groups.filter(g=>g.active);
   const list=[];
   for(const [code,p] of plans)if(p.planLabel&&PositionRisk.size(p.positionSize)!==0){
     const result=PositionRisk.drawdown(market.byCode.get(code),market,config);
     positions.set(code,result);
     for(const e of result.events)list.push({...e,c:code,kind:tag,name:p.name,planLabel:p.planLabel,
       theme:risks.get(code)?.themes[0]||p.theme||'',source:e.reason})
   }
   for(const e of themes.events){
     const members=[...plans.values()].filter(p=>risks.get(p.code)?.themes.includes(e.theme));
     const held=members.filter(p=>p.planLabel);
     const label=held.length?'关联持仓':members.length?'关联计划':'';
     const affected=held.length?held:members;
     const related=label?label+' '+affected.slice(0,3).map(p=>p.name).join('、')+(affected.length>3?'等 '+affected.length+' 只':''):'';
     const reason=e.reason+(related?' · '+related:'');
     list.push({...e,name:e.theme,planLabel:label,reason,source:reason})
   }
   const seen=new Set(),day=s.day,archive=!!historical;
   const ongoing=prior&&prior.day===day&&prior.archive===archive&&prior.config===config&&
     market.latest>=prior.latest&&!archive&&info.network&&prior.online;
   for(const event of list){
     const e={...event,type:'watch',j:3,i:Math.min(max,timeline.index(event.time,true))};
     if(reviewMode||e.planLabel)log.push(e);
     const key=stamp(event),age=Three.toSec(market.latest)-Three.toSec(event.time);
     if(age<0||age>20)continue;
     seen.add(key);
     if(!ongoing||prior.seen.has(key)||(!reviewMode||seek!=null)&&!e.planLabel)continue;
     const before=prior.times.get(e.c),time=s.lines[e.c]?.time;
     if(e.time>prior.latest||e.c&&before&&time>before&&e.time>before&&time>=e.time)live.push(e)
   }
   if(ongoing&&!preview&&!prior.preview)for(const g of active){
     if(prior.active.some(a=>a.theme===g.theme))continue;
     live.push({type:'watch',static:true,kind:capTag,name:g.theme,theme:g.theme,planLabel:'持仓风控',
       time:Model.clock().time,percent:g.percent,reason:g.reason+' · '+names(g.codes,portfolio)})
   }
   snapshot={themes,positions,plans,portfolio,preview,exposure,active,day,archive,config,seen,
     online:!!info.network,latest:market.latest,end:market.end,times:new Map([...plans.keys()].map(c=>[c,s.lines[c]?.time]))}
 }
 function extra(code,areas,i){
   if(!snapshot)return [];
   const causes=[],d=snapshot.positions.get(code)?.states[i];
   if(d)causes.push({id:'drawdown',rank:2,label:tag,since:d.since,reason:d.reason,unknown:d.unknown});
   if(!snapshot.preview)for(const g of snapshot.active)if(g.codes.includes(code))
     causes.push({id:'exposure/'+g.theme,rank:1,label:capTag,since:'持仓表',reason:g.reason,area:g.theme});
   for(const area of areas)for(const r of snapshot.themes.groups.get(area)?.states[i]||[])
     causes.push({id:r.kind+'/'+area,rank:2,label:r.kind,since:r.since,area,reason:r.reason,unknown:r.unknown});
   return causes
 }
 function point(i){
   return !snapshot?0:i===max?snapshot.end:Math.min(snapshot.end,Three.index(times[i]))
 }
 const forChart=(title,i)=>snapshot?.themes.groups.get(title)?.states[point(i)]||[];
 // Evaluate at the event's native slot even when the chart uses minutes.
 // The underlying first-board and floor checks remain independent.
 const showCycle=e=>e.kind!=='回流观察'||!snapshot?.themes.groups.get(e.theme)?.states[e.slot]?.length;
 function draw(){
   $('riskWatch').hidden=!snapshot;
   if(!snapshot)return;
   slot=historical?point(top):snapshot.end;
   const {exposure:x,preview,active,positions}=snapshot;
   const drops=positionAt(slot),signals=themesAt(slot);
   current=drops.concat(signals);
   const flow=signals.filter(e=>e.kind===flowTag),weak=signals.filter(e=>e.kind===weakTag);
   const count=group=>group.length?group.length+' 组'+(group.some(e=>e.unknown)?' · 待核':''):'—';
   const missing=new Set([...x.unknown,...x.unlinked]).size;
   const largest=x.groups.find(g=>g.codes.length>=2);
   const cap=x.invalid?'合计异常':active.length?amount(active[0].percent)+(missing?' · 待核':''):
     missing?missing+' 待核':largest?amount(largest.percent):'—';
   const pill=(k,label,value,on,tip)=>'<button data-check="'+k+'"'+(on?' class="watchOn"':'')+
     ' title="'+esc(tip)+'"><span>'+label+'</span><b>'+esc(value)+'</b></button>';
   set('riskWatch',pill('drawdown',tag,drops.length?drops.length+' 只':positions.size?'—':'无持仓',drops.length,
      config.minutes+' 分钟内从日高回撤 '+config.drop+'%')+
     pill('exposure',preview?'待执行集中度':'持仓集中度',cap,active.length||x.invalid||missing,'同题材至少两只持仓合计达到 '+config.cap+'% 提醒')+
     pill('diversion',flowTag,count(flow),flow.length,'比较复盘题材近 5 分钟的强弱差')+
     pill('repair',weakTag,count(weak),weak.length,'核心急涨后观察 '+config.wait+' 秒'));
   if($('riskSettings').open)evidence()
 }
 function rail(channel){
   const el=$('exposureAlert'),x=snapshot?.exposure,active=snapshot?.active;
   el.hidden=!x||!['all','plan'].includes(channel)||!x.invalid&&!active.length;
   if(el.hidden)return;
   el.textContent=(snapshot.preview?'待执行 · ':'')+(x.invalid?'持仓合计超过 100% · 待核':
     '持仓集中 · '+active[0].theme+' '+amount(active[0].percent)+(active.length>1?' 等 '+active.length+' 组':''))+' ↗'
 }
 function evidence(){
   if(!snapshot)return;
   const {exposure:x,portfolio,preview,positions}=snapshot;
   links=[];
   const link=(area,c,text)=>{
     if(!area&&!c)return esc(text);
     const id=links.push({area,c})-1;
     return '<button type="button" data-check-link="'+id+'">'+esc(text)+' ↗</button>'
   };
   $('riskContext').textContent=snapshot.day+'　'+(historical?'档案回放 '+timeLabel(top):'行情截至 '+snapshot.latest)+
     '　·　'+(current.length?'当前 '+current.length+' 项行情预警':'当前无回撤、分流或假修复预警');
   function lines(kind){
     return current.filter(r=>r.kind===kind).map(r=>'<div class="raised">'+
       link(r.theme||'',r.c||r.focus,r.name||r.theme)+'　'+esc(r.since)+(r.unknown?' · 待核':'')+'<br>'+
       esc(r.reason)+(r.peer?'　'+link(r.peer,'','看'+r.peer):'')+'</div>').join('')
   }
   const blank='<span>当前未触发或可核样本不足</span>';
   set('dropEvidence',lines(tag)||(positions.size?blank:'<span>暂无执行日持仓</span>'));
   set('flowEvidence',lines(flowTag)||blank);
   set('repairEvidence',lines(weakTag)||blank);
   let summary=(preview?(Watch.holdingDay||'下一交易日')+' 待执行 · ':'')+(x.count?'仓位已核 '+x.known+'/'+x.count+' 只 · 已知合计 '+amount(x.total):'暂无持仓记录');
   if(x.invalid)summary+=' · 合计异常，请核对持仓表';
   if(x.unknown.length)summary+=' · 仓位待核 '+names(x.unknown,portfolio);
   if(x.unlinked.length)summary+=' · 题材待核 '+names(x.unlinked,portfolio);
   set('capEvidence','<div>'+esc(summary)+'</div>'+x.groups.map(g=>
     '<div class="capLine'+(g.active?' raised':'')+'"><b>'+esc(g.theme)+'</b><span>'+esc(names(g.codes,portfolio))+'</span><strong>'+
     amount(g.percent)+(g.active?' · 集中':'')+'</strong></div>').join(''))
 }
 function fill(settings){
   for(const [key,id] of Object.entries(fields))$(id).value=settings[key]
 }
 function open(section){
   if(!snapshot)return;
   fill(config);evidence();$('riskEdited').textContent='';
   const box=$('riskSettings');
   box.showModal();box.scrollTop=0;
   for(const e of box.querySelectorAll('[data-config]')){
     e.classList.toggle('chosen',e.dataset.config===section);
     if(e.dataset.config===section)e.scrollIntoView({block:'nearest'})
   }
 }
 function init(){
   try{
     const saved=JSON.parse(localStorage.getItem(storeKey));
     for(const [key,id] of Object.entries(fields))if(Number.isFinite(saved?.[key])){
       $(id).value=saved[key];
       if($(id).validity.valid)config[key]=saved[key]
     }
   }catch{}
   $('openRiskSettings').onclick=()=>open();
   $('riskWatch').onclick=e=>open(e.target.closest('button')?.dataset.check);
   $('exposureAlert').onclick=()=>open('exposure');
   const dialog=$('riskSettings');
   $('closeRiskSettings').onclick=()=>dialog.close();
   $('riskDefaults').onclick=()=>{fill(defaults);$('riskEdited').textContent='保存后生效'};
   $('riskForm').oninput=()=>$('riskEdited').textContent='保存后生效';
   $('riskForm').onsubmit=event=>{
     event.preventDefault();
     config=Object.fromEntries(Object.entries(fields).map(([key,id])=>[key,$(id).valueAsNumber]));
     let stored=true;
     try{localStorage.setItem(storeKey,JSON.stringify(config))}catch{stored=false}
     dialog.close();rebuild(s);toast(stored?'风控设置已保存':'存储不可用，设置仅本次生效')
   };
   dialog.addEventListener('click',e=>{
     const id=e.target.closest('button')?.dataset.checkLink;
     if(id==null||!links[id])return;
     const {area,c}=links[id];
     dialog.close();stop();if(!historical)seek=null;
     if(!reviewMode)switchView(true);
     if(area&&compiled.groups.has(area))choose(area);
     pin=c||'';tab=ALL;on[3]=true;render();$('graph').scrollIntoView({block:'nearest'})
   })
 }
 return {init,compile,draw,extra,forChart,showCycle,rail,get events(){return log},take(){const batch=live;live=[];return batch}}
})();
