// The display cursor may lag the native 3s clock.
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
 // A second print can refine the start time within one 3 s cell.
 // Notify once for the same participants. Keep the corrected time in
 // the log and keep every separate risk and confirmation eligible.
 const stamp=e=>e.kind==='回流启动'&&e.leaders?.length?
   [e.kind,e.theme,e.leaders.map(r=>r.code).sort().join(','),Three.index(e.time,true)].join('/'):
   [e.kind,e.theme,positive.has(e.kind)?e.time:e.kind==='题材分歧'?'':e.c||e.focus,e.i].join('/');
 function compile(market,flows,plans,risks,cycle,checking){
   const prior=snapshot;
   live=[];log=[];snapshot=null;
   if(!market){RiskReport.update(null);return}
   const themes=ThemeRisk.compile(market,flows,config),positions=new Map(),membership=new Map();
   const phases=PhaseScan.compile(market,flows,cycle,themes,{
     currentQuote:!historical&&reviewMode&&seek==null&&info.network&&((r,i)=>{
       const tick=Three.observedTick(s.lines[r.code]);
       return tick?.time&&Three.toSec(tick.time)===r.bucket[i]&&tick.price===r.p[i]
     }),
     priorSplit:area=>cycle.groups.get(area).policy.priorSplit,
     locked:(area,i)=>!!cycle.native.state(area,i)?.retreat||cycle.groups.get(area).policy.stage==='fall'
   });
   const linked=RiskLink.scan(market,flows,cycle,themes,plans,risks);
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
   const cycles=cycle.events.filter(e=>signalStyle(e.kind).risk);
   for(const e of [...themes.events,...linked.events,...cycles,...phases.events]){
     const members=linked.groups.get(e.theme)?.members||[];
     const held=members.filter(p=>p.planLabel);
     const label=!signalStyle(e.kind).risk?'':held.length?'关联持仓':members.length?'关联计划':'';
     const affected=held.concat(members.filter(p=>!p.planLabel));
     const related=label?(held.length&&held.length<members.length?'关联持仓及计划':label)+' '+
       affected.slice(0,3).map(p=>p.name).join('、')+(affected.length>3?'等 '+affected.length+' 只':''):'';
     const prefix=related?related+' · ':'',reason=prefix+e.reason;
     const entry={...e,name:e.theme,planLabel:label,reason,source:reason};
     if(e.pairedDrop)entry.pairedDrop={...e.pairedDrop,reason:prefix+e.pairedDrop.reason};
     list.push(entry)
   }
   const seen=new Map(),day=s.day,archive=!!historical,linkedCycles=[];
   const times=new Map([...market.byCode.keys()].map(c=>[c,Three.observedTick(s.lines[c])?.time||s.lines[c]?.time]));
   const repairs=new Map(),quotes=new Map(),corrected=new Set();
   for(const [c,time] of times){
     const line=s.lines[c],tick=Three.observedTick(line);
     if(line?.repair)repairs.set(c,line.repair);
     if(archive||!time||tick?.time!==time||!(tick.price>0))continue;
     // Keep a value snapshot: the upstream session is mutated in place.
     const old=prior?.quotes.get(c),floor=line.downSeenAt===time;
     if(old&&prior.times.get(c)===time&&(old.price!==tick.price||!old.floor&&floor))corrected.add(c);
     quotes.set(c,{price:tick.price,floor})
   }
   const ongoing=prior&&prior.day===day&&prior.archive===archive&&prior.config===config&&
     market.latest>=prior.latest&&!archive&&info.network&&prior.online;
   // The final snapshot can arrive before its auxiliary trades. Never
   // flash "strong" while an earlier dip may still be in flight. Only
   // the matching positive is held; every negative is delivered normally.
   const verifying=new Map(),unverified=new Set(),releasable=new Set();
   // Rerunning the scan recreates every cell. Hold the original event and
   // all its cells even if the current cell has since become a warning.
   if(checking&&!archive)for(const event of phases.events){
     if(event.kind!=='强回流')continue;
     const {theme:area,time:since}=event,key=area+'/'+since;
     const held=prior?.day===day&&prior.unverified.has(key);
     const expired=Three.toSec(market.latest)-Three.toSec(since)>20;
     if(!held&&expired)continue;
     const {states}=phases.groups.get(area),cores=flows.groups.get(area).cores;
     // A peer's trade page can advance the market into the next cell
     // before this group's next observation. Do not consume an undelivered
     // confirmation when it has no current state to display. Carry only
     // that exact candidate for one cell, never through a reversal.
     const waitingCell=ongoing&&event.i===market.end-1&&!states[market.end]&&
       !prior.seen.has(stamp(event))&&cores.some(r=>r.bucket[market.end]<=Three.toSec(since));
     if(!expired&&checking(day,cores,since)===false&&!waitingCell)continue;
     // Corrections and backfills need proof too. Only an originally
     // live candidate can become a new notification on release.
     if(ongoing&&(prior.releasable.has(key)||RiskLink.fresh(event,market,prior,times)))releasable.add(key);
     unverified.add(key);
     if(waitingCell)states[market.end]={kind:'行情待核',leaders:event.leaders,since,
       reason:'等待核心股下一轮报价，暂缓确认走强'};
     if(states[market.end]?.since===since)verifying.set(area,since);
     for(let i=event.i;i<=market.end&&states[i]?.since===since&&states[i].kind==='强回流';i++)
       states[i]={kind:'行情待核',leaders:states[i].leaders,since,
         reason:expired?'核心股采样间成交未能核实，本次不确认走强':'正在核对核心股采样间成交，暂缓确认走强'}
   }
   const withheld=e=>e.kind==='强回流'&&unverified.has(e.theme+'/'+e.time);
   if(unverified.size)phases.events=phases.events.filter(e=>!withheld(e));
   if(ongoing)for(const [id,t] of prior.seen)if(Three.toSec(market.latest)-t<=20)seen.set(id,t);
   for(const event of list){
     if(withheld(event))continue;
     let e={...event,type:event.type==='cycle'?'cycle':'watch',j:3,i:Math.min(max,timeline.index(event.time,true))};
     if(e.type==='cycle'){
       if(e.planLabel)linkedCycles.push(e)
     }else if(reviewMode||e.planLabel)log.push(e);
     const slot=event.slot??event.i,age=Three.toSec(market.latest)-Three.toSec(event.time);
     let key=stamp({...event,i:slot});
     if(age<0||age>20)continue;
     seen.set(key,Three.toSec(event.time));
     if(event.pairedDrop){
       // A corrected focus does not make a new split. A newly proven
       // pullback does warrant its own alert, with the original clock,
       // plan label and the same receipt checks as any other live risk.
       const drop=event.pairedDrop,dropKey=stamp({...drop,theme:e.theme,i:slot});
       seen.set(dropKey,Three.toSec(event.time));
       if(ongoing&&prior.seen.has(key)){
         key=dropKey;
         e={...e,...drop,pairedDrop:null,upgrade:true,source:drop.reason}
       }
     }
     if(!ongoing||prior.seen.has(key)||(!reviewMode||seek!=null)&&!e.planLabel)continue;
     // An authenticated print can arrive after both enclosing quotes.
     // Only a new negative for that participant and slot may bypass the
     // clock-advance gate. A historical fill alone cannot announce a rally.
     const repaired=signalStyle(e.kind).risk&&RiskLink.repairedAt(e,market,prior,repairs);
     const released=e.kind==='强回流'&&prior.verifying.get(e.theme)===e.time&&prior.releasable.has(e.theme+'/'+e.time)&&
       phases.groups.get(e.theme)?.states[market.end]?.since===e.time;
     if(repaired||released||RiskLink.fresh(e,market,prior,times,signalStyle(e.kind).risk&&corrected,s))
       live.push(repaired?{...e,repairedAt:repaired}:e)
   }
   if(ongoing&&!preview&&!prior.preview)for(const g of active){
     if(prior.active.some(a=>a.theme===g.theme))continue;
     live.push({type:'watch',static:true,kind:capTag,name:g.theme,theme:g.theme,planLabel:'持仓风控',
       time:Model.clock().time,percent:g.percent,reason:g.reason+' · '+names(g.codes,portfolio)})
   }
   snapshot={themes,phases,flows,verifying,unverified,releasable,positions,plans,portfolio,preview,exposure,active,day,archive,config,seen,linked,linkedCycles,
     online:!!info.network,latest:market.latest,end:market.end,times,repairs,quotes,gaps:archive?null:RiskLink.gaps(market,s)};
   RiskReport.update({market,flows,cycle,risks,plans,log,phases,verifying})
 }
 function extra(code,areas,i){
   if(!snapshot)return [];
   const causes=[],d=snapshot.positions.get(code)?.states[i];
   if(d)causes.push({id:'drawdown',rank:2,label:tag,since:d.since,reason:d.reason,unknown:d.unknown});
   if(!snapshot.preview)for(const g of snapshot.active)if(g.codes.includes(code))
     causes.push({id:'exposure/'+g.theme,rank:1,label:capTag,since:'持仓表',reason:g.reason,area:g.theme});
   for(const area of areas){
     const state=snapshot.phases.groups.get(area)?.states[i];
     if(state?.kind==='题材分歧')causes.push({id:'split/'+area,rank:1,label:state.kind,area,
       reason:state.reason,since:state.since,unknown:state.unknown})
     const drop=snapshot.phases.groups.get(area)?.reversals?.[i];
     if(drop)causes.push({id:'reversal/'+area,rank:2,label:drop.kind,area,
       reason:drop.reason,since:drop.since,unknown:drop.unknown})
   }
   for(const area of areas)for(const src of [snapshot.linked,snapshot.themes])
     for(const r of src.groups.get(area)?.states[i]||[]){
       if(r.kind==='核心急跌'&&r.focus===code)continue;
       causes.push({id:r.kind+'/'+area,rank:r.kind==='风险传导'?3:2,label:r.kind,since:r.since,area,reason:r.reason,unknown:r.unknown})
     }
   return causes
 }
 function point(i){
   return !snapshot?0:i===max?snapshot.end:Math.min(snapshot.end,Three.index(times[i]))
 }
 const forChart=(title,i)=>snapshot?.themes.groups.get(title)?.states[point(i)]||[];
 const progress=(title,i)=>snapshot?.themes.groups.get(title)?.progress?.[point(i)];
 const positive=new Set(['题材启动','水下修复','回流启动','强回流']);
 // During qualification, check for adverse prints between two successful
 // polls too. Changing charts must not blind the other review groups.
 // Rank proof requests before the stream applies its concurrency limits.
 function inspecting(selected,lagging){
   if(!snapshot||historical||!info.network)return [];
   const {phases,flows,linked,end,latest}=snapshot,targets=new Map(),pending=new Map();
   for(const [area,group] of phases.groups){
     const members=linked.groups.get(area)?.members||[];
     if(!reviewMode&&!members.length)continue;
     const priority=members.some(p=>p.planLabel)?4:members.length?3:area===selected?2:1;
      // A plan in a large group does not make all of its peers direct
      // positions. Reserve capacity for an emerging split even when
      // every theme reports slightly ahead of the same boundary.
      const cores=flows.groups.get(area)?.cores||[];
      const values=cores.map(r=>r.v?.[end]).filter(Number.isFinite);
      const spread=values.length>=2&&Math.min(...values)<=-2&&Math.max(...values)-Math.min(...values)>=6;
     if(lagging)for(const item of group.lagging||[]){
       const direct=snapshot.plans.get(item.code);
       const score=(direct?.planLabel?200:direct?100:0)+(!item.align?40:0)+
         (spread?20:0)+Number(area===selected)*10+priority;
       // Never demote a core because another theme treats it as a follower.
       const secondary=Number(item.follower&&!direct||false),old=pending.get(item.code);
       if(!old||secondary<old.secondary||secondary===old.secondary&&score>old.score)
         pending.set(item.code,{score,item,secondary})
     }
     // Another theme can advance the clock into the final cell while
     // the cores' decisive batch is still due. Use the last actual
     // candidate's clock for at most one such cell.
     const slot=group.states[end]?end:end-1,state=group.states[slot];
     if(!state)continue;
     const retry=state.kind==='行情待核'&&snapshot.verifying.get(area)===state.since;
     if(!retry&&(!positive.has(state.kind)||state.kind==='强回流'))continue;
     // Breadth can qualify well after the first impulse. Protect the
     // actual nine-second hold as well as the initial move.
     const age=Math.min(Three.at(slot),Three.toSec(latest))-Math.max(Three.toSec(state.since),state.qualifyingAt??0);
     // The last participant in a staggered group can cross the threshold
     // just after the 9 s boundary. Keep its actual intervening prints.
     const window=9+(state.staggered?Three.step:0);
     if(age<0||(retry?age+Three.step>20:age>=window))continue;
      for(const r of cores){
       const score=10*priority+Number(area===selected)*2+Number(state.focus===r.code);
       targets.set(r.code,Math.max(targets.get(r.code)||0,score))
     }
   }
   if(lagging){
     let followers=0;
     for(const {item,secondary} of [...pending.values()].sort((a,b)=>a.secondary-b.secondary||b.score-a.score)){
       if(secondary&&++followers>2)break;
       lagging.push(item)
     }
   }
   return [...targets].sort((a,b)=>b[1]-a[1]).map(([code])=>code)
 }
 function checkpoint(title,at,live=false){
   const group=snapshot?.phases.groups.get(title);
   const state=group?.states[at]||(live&&!historical&&seek==null&&at===snapshot?.end?group?.lastStart:undefined),drop=group?.reversals?.[at];
   // Keep both causes on the position pins. On the chart a new
   // damaged anchor should not disappear behind an older split.
   if(state?.kind==='题材分歧'&&drop?.since>state.since)
     return {...drop,unknown:state.unknown||drop.unknown,reason:drop.reason+
       ' · '+state.since+' 起题材分歧未解除'};
   return state
 }
 function phase(title,i){
   const state=checkpoint(title,point(i),true);
   if(!state||!positive.has(state.kind))return state;
   const group=snapshot.phases.groups.get(title);
   const missing=RiskReport.expired(title,state.kind==='强回流'||state===group.lastStart);
   if(!missing.length)return state;
   return {kind:'行情待核',reason:missing.slice(0,3).map(r=>r.name).join('、')+' 缺本时段报价或满 5 秒未更新，暂停确认走强',leaders:state.leaders}
 }
 function discard(e){
   if(!positive.has(e.kind)||e.type!=='watch'||historical||seek!=null)return false;
   const state=phase(e.theme,max);
   return !state||state.kind!==e.kind||state.since!==e.time
 }
 function transmission(code,i){
   if(!snapshot)return;
   for(const [theme,g] of snapshot.linked.groups){
     if(!g.members.some(p=>p.code===code))continue;
     const alarm=g.states[point(i)]?.find(x=>x.kind==='风险传导');
     if(alarm)return {...alarm,theme}
   }
 }
 // Evaluate at the event's native slot even when the chart uses minutes.
 // The underlying first-board and floor checks remain independent.
 const showCycle=e=>e.kind!=='回流观察'||!snapshot?.themes.groups.get(e.theme)?.states[e.slot]?.length&&
   !snapshot?.phases.groups.get(e.theme)?.reversals?.[e.slot]&&
   snapshot?.phases.groups.get(e.theme)?.states[e.slot]?.kind!=='题材分歧';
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
     '　·　'+(current.length?'当前 '+current.length+' 项行情预警':'暂无触发记录，缺数情况见行情完整度');
   function lines(kind){
     return current.filter(r=>r.kind===kind).map(r=>'<div class="raised">'+
       link(r.theme||'',r.c||r.focus,r.name||r.theme)+'　'+esc(r.since)+(r.unknown?' · 待核':'')+'<br>'+
       esc(r.reason)+(r.peer?'　'+link(r.peer,'','看'+r.peer):'')+'</div>').join('')
   }
   const blank='<span>当前未触发或可核样本不足</span>';
   set('dropEvidence',lines(tag)||(positions.size?blank:'<span>暂无执行日持仓</span>'));
   set('flowEvidence',lines(flowTag)||blank);
   set('repairEvidence',lines(weakTag)+lines('孤立拉升')+lines('退潮加速')||blank);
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
     pin=c||'';tab=ALL;on[3]=true;render();revealTrace()
   })
 }
 return {init,compile,draw,extra,forChart,progress,phase,checkpoint,inspecting,discard,transmission,showCycle,rail,get events(){return log},
   get linkedCycles(){return snapshot?.linkedCycles||[]},take(){const batch=live;live=[];return batch}}
})();
