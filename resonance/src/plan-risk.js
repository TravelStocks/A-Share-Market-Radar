/* Evaluate only observations available at each replay position. */
const PlanRisk = (()=>{
 const num=Number.isFinite;
 function compile(market,clock,plans,cycle){
  const out=new Map(),planned=new Set(plans.filter(p=>!p.heldOnly).map(p=>p.code));
  const groups=[...market.groups].filter(([,sets])=>Array.isArray(sets[3]));
  // Carry prices for drawing only. In a theme alarm, both legs must
  // have evidence no older than the two-poll tolerance used for breadth.
  const expired=(row,i)=>row.quality?.[i]===3&&clock.at(i)-row.bucket[i]>6;
  const sealed=(code,j,i)=>{
   const row=market.memberships.get(code)?.[j];
   if(!row||row.first>i)return false;
   if(expired(row,i)||i===market.end&&row.unknown)return null;
   if(i===market.end&&typeof row.liveState==='boolean')return row.liveState;
   return num(row.p[i])&&row.limit>0?clock.eq(row.p[i],row.limit):null
  };
  // Use the same two-poll tolerance as the whole theme for both endpoints.
  const usable=(row,i)=>num(row.v[i])&&!expired(row,i);
  const delta=(row,i)=>{const k=clock.back(i);return k>=0&&usable(row,i)&&usable(row,k)?row.v[i]-row.v[k]:null};
  const weak=(row,i)=>{
   if(!usable(row,i))return null;
   const up=market.memberships.get(row.code)?.[0],change=delta(row,i);
   if(clock.band(row.v[i])===-1||change!=null&&change<=-.5+1e-9||
    up&&up.first<=i&&num(up.p[i])&&up.limit>0&&up.p[i]<up.limit-.0001)return true;
   return clock.back(i)>=0&&change==null?null:false
  };
  for(const plan of plans){
   if(out.has(plan.code))continue;
   const stock=market.byCode.get(plan.code),events=[],states=Array(market.end+1).fill(null),pending=[];
   const relevant=groups.filter(([title,sets])=>title===plan.theme||title===plan.otherTheme||sets[3].some(r=>r.code===plan.code))
    .sort(([a],[b])=>Number(b===plan.theme)-Number(a===plan.theme));
   const targets=relevant.map(([title,sets])=>{
     const rows=sets[3],cores=cycle?.groups?.get(title)?.cores;
     const front=cores?[...cores]:rows.filter(r=>r.core??(planned.has(r.code)||/核心|总龙|龙头|情绪候选|中军|前排/.test(r.role||'')));
     if(stock&&!front.some(r=>r.code===plan.code))front.push(stock);
     return {title,rows,front,previous:null,red:false}
   });
   const own={severity:3,theme:plan.theme||relevant[0]?.[0]||'计划股',reason:'计划股自身跌停'};
   const board=new Map();
   for(const e of market.events||[]){
    if(e.c!==plan.code||!['跌停','再跌停','撬板'].includes(e.kind))continue;
    if(!board.has(e.i))board.set(e.i,[]);
    board.get(e.i).push(e)
   }
   const note=({severity,theme,reason,retreatAt,retreatFocus,trigger},i,hit)=>{
    const indirect=hit?hit.observedOnly:trigger?.observedOnly;
    if(indirect&&!reason.includes('首触时刻待核'))reason+=' · 首触时刻待核';
    return {
    c:plan.code,name:plan.name,theme,kind:'退潮预警',reason,severity,i,
     time:hit?.time||trigger?.time||retreatAt||clock.times[i],change:hit?hit.change??null:num(stock?.v[i])?stock.v[i]:null,
     ...(indirect?{observedOnly:true}:{}),
     ...(!hit&&trigger?.code?{triggerCode:trigger.code}:{}),
     ...(retreatAt?{groupRetreat:true,retreatFocus}:{}),
    ...(hit?{boardKind:hit.kind}:{}),
    j:3,type:'signal',planLabel:plan.planLabel||'交易计划',source:(plan.planLabel||'交易计划')+' · '+theme+' · '+reason
    }
   };
   // Unknown evidence is separate from a current alarm or a verified recovery.
   const unresolved=(prior,i)=>{
    if(prior.floor)return sealed(prior.floor.code,2,i)!==false&&weak(prior.leader,i)!==false;
    const b=clock.breadth(prior.rows,i,market.end);
    return b.insufficient||b.same.c<3||delta(prior.leader,i)==null
   };
   function detect({title,rows,front},i){
     const floors=rows.filter(r=>sealed(r.code,2,i));
     const leader=floors.length&&front.find(f=>weak(f,i)&&floors.some(r=>r.code!==f.code));
     if(leader){
       const other=floors.find(r=>r.code!==leader.code);
       return {severity:2,theme:title,leader,floor:other,
         reason:leader.name+'走弱，'+other.name+(floors.length>1?'等'+floors.length+'家':'')+'跌停'}
     }
     const breadth=clock.breadth(rows,i,market.end);
     if(breadth.flag!=='同步回落')return null;
     const falling=front.find(f=>delta(f,i)!=null&&delta(f,i)<=-.5+1e-9&&
       rows.some(r=>r.code!==f.code&&delta(r,i)!=null&&delta(r,i)<-.0001));
     return falling?{severity:1,theme:title,rows,leader:falling,
       reason:falling.name+'走弱，'+breadth.same.b+'/'+breadth.same.c+'家同跌'}:null
   }
   // Keep the headline for compact cards, but evaluate each theme even
   // when the stock itself or a different theme is already in distress.
   let ownRisk=false;
   const related=[];
   for(let i=0;i<=market.end;i++){
     const hits=[],fresh=[];
     for(const e of board.get(i)||[]){
       if(e.kind==='撬板'){ownRisk=false;continue}
       if(!ownRisk||e.kind==='再跌停')hits.push(e);
       ownRisk=true
     }
     const status=sealed(plan.code,2,i);
     const firstSeal=status&&!ownRisk;
     if(status!=null)ownRisk=status;
     let best=status?own:null,uncertain=ownRisk&&!status?own:null;
     for(const t of targets){
       const active=detect(t,i),prev=t.previous,priorLevel=prev?.severity||0;
       const waiting=prev&&priorLevel>(active?.severity||0)&&unresolved(prev,i);
       if(!waiting)t.previous=active;
       if(waiting&&priorLevel>(uncertain?.severity||0))uncertain=prev;
       const alarm=waiting?prev:active;
       if(alarm){
         (related[i]??=[]).push({theme:t.title,severity:alarm.severity,reason:alarm.reason,unknown:!!waiting})
       }
       const rule=cycle?.state(t.title,i);
       const red=rule?.level===2;
       // A verified group retreat can outlast a short-lived floor. Name
       // every associated plan even if the stock itself is still green.
       const retreat=rule?.retreat;
       const current=red?{theme:t.title,severity:4,trigger:rule.riskStart,reason:(status?'计划股自身跌停 · ':'')+rule.reason+' · 整组禁做'}:
         retreat?{theme:t.title,severity:2,reason:'集体退潮 · '+retreat.reason,retreatAt:retreat.since,retreatFocus:retreat.focus}:active;
       if(current){
         if(current.severity>(best?.severity||0))best=current;
         if(!t.red&&(red||!t.retreat&&(retreat||current.severity>priorLevel)))fresh.push(current)
       }
       t.red=red;t.retreat=!!retreat
     }
     if(best)states[i]=note(best,i);
     if(uncertain&&uncertain.severity>(best?.severity||0))pending[i]=uncertain;
     // Preserve all real touches within this grid cell. A higher-level rule
     // can annotate the touch without duplicating the same stock's alarm.
     const red=best?.severity===4;
     for(const hit of hits)events.push(note(red?{...best,reason:(status?'':'计划股自身触及跌停 · ')+best.reason}:own,i,hit));
     if(firstSeal&&!hits.length&&!red)events.push(states[i]);
     if(!hits.length)for(const alarm of fresh.sort((a,b)=>a.severity-b.severity)){
       if(alarm.severity>=3||!status&&!red)events.push(note(alarm,i))
     }
   }
   out.set(plan.code,{events,states,pending,related,themes:targets.map(t=>t.title)});
  }
  return out;
 }
 return Object.freeze({compile});
})();
