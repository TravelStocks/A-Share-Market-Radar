/* Evaluate only observations available at each replay position. */
const PlanRisk = (()=>{
 const num=Number.isFinite;
 function compile(market,clock,plans){
  const out=new Map(),planned=new Set(plans.filter(p=>!p.heldOnly).map(p=>p.code));
  const groups=[...market.groups].filter(([,sets])=>Array.isArray(sets[3]));
  const sealed=(code,j,i)=>{
   const row=market.memberships.get(code)?.[j];
   if(!row||row.first>i)return false;
   if(i===market.end&&row.unknown)return false;
   if(i===market.end&&typeof row.liveState==='boolean')return row.liveState;
   return num(row.p[i])&&row.limit>0&&clock.eq(row.p[i],row.limit)
  };
  const delta=(row,i)=>{const k=clock.back(i);return k>=0&&num(row.v[i])&&num(row.v[k])?row.v[i]-row.v[k]:null};
  const weak=(row,i)=>{
   if(!num(row.v[i]))return false;
   const up=market.memberships.get(row.code)?.[0],change=delta(row,i);
   return clock.band(row.v[i])===-1||change!=null&&change<=-.5+1e-9||
    !!up&&up.first<=i&&num(up.p[i])&&up.limit>0&&up.p[i]<up.limit-.0001
  };
  for(const plan of plans){
   if(out.has(plan.code))continue;
   const stock=market.byCode.get(plan.code),events=[],states=Array(market.end+1).fill(null);
   const relevant=groups.filter(([title,sets])=>title===plan.theme||title===plan.otherTheme||sets[3].some(r=>r.code===plan.code))
    .sort(([a],[b])=>Number(b===plan.theme)-Number(a===plan.theme));
   const targets=relevant.map(([title,sets])=>{
     const rows=sets[3],front=rows.filter(r=>planned.has(r.code)||/核心|总龙|龙头|情绪候选|中军|前排/.test(r.role||''));
     if(stock&&!front.some(r=>r.code===plan.code))front.push(stock);
     return {title,rows,front}
   });
   let previous=0;
   for(let i=0;i<=market.end;i++){
    let best=null;
    const accept=(severity,theme,reason)=>{if(!best||severity>best.severity)best={severity,theme,reason}};
    if(sealed(plan.code,2,i))accept(3,plan.theme||relevant[0]?.[0]||'计划股','计划股自身跌停');
    for(const {title,rows,front} of targets){
     const floors=rows.filter(r=>sealed(r.code,2,i));
     const leader=front.find(f=>weak(f,i)&&floors.some(r=>r.code!==f.code));
     if(leader){
      const other=floors.find(r=>r.code!==leader.code);
      accept(2,title,leader.name+'走弱，'+other.name+(floors.length>1?'等'+floors.length+'家':'')+'跌停');
      continue
     }
     const breadth=clock.breadth(rows,i,market.end);
     if(breadth.flag==='同步回落'){
      const falling=front.find(f=>delta(f,i)!=null&&delta(f,i)<=-.5+1e-9&&
       rows.some(r=>r.code!==f.code&&delta(r,i)!=null&&delta(r,i)<-.0001));
      if(falling)accept(1,title,falling.name+'走弱，'+breadth.same.b+'/'+breadth.same.c+'家同跌')
     }
    }
    if(best){
     const event={c:plan.code,name:plan.name,theme:best.theme,kind:'退潮预警',reason:best.reason,
      severity:best.severity,i,time:clock.times[i],change:num(stock?.v[i])?stock.v[i]:null,
      j:3,type:'signal',planLabel:plan.planLabel||'交易计划',source:(plan.planLabel||'交易计划')+' · '+best.theme+' · '+best.reason};
     states[i]=event;
     if(best.severity>previous)events.push(event);
    }
    previous=best?.severity||0;
   }
   out.set(plan.code,{events,states});
  }
  return out;
 }
 return Object.freeze({compile});
})();
