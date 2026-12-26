/* Evaluate only observations available at each replay position. */
const PlanRisk = (()=>{
 const num=Number.isFinite;
 function compile(market,clock,plans,cycle){
  const out=new Map(),planned=new Set(plans.filter(p=>!p.heldOnly).map(p=>p.code));
  const groups=[...market.groups].filter(([,sets])=>Array.isArray(sets[3]));
  const sealed=(code,j,i)=>{
   const row=market.memberships.get(code)?.[j];
   if(!row||row.first>i)return false;
   if(i===market.end&&row.unknown)return null;
   if(i===market.end&&typeof row.liveState==='boolean')return row.liveState;
   return num(row.p[i])&&row.limit>0?clock.eq(row.p[i],row.limit):null
  };
  // Use the same two-poll tolerance as the whole theme for both endpoints.
  const usable=(row,i)=>num(row.v[i])&&(row.quality?.[i]!==3||clock.at(i)-row.bucket[i]<=6);
  const delta=(row,i)=>{const k=clock.back(i);return k>=0&&usable(row,i)&&usable(row,k)?row.v[i]-row.v[k]:null};
  const weak=(row,i)=>{
   if(!num(row.v[i]))return null;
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
     return {title,rows,front}
   });
   const own={severity:3,theme:plan.theme||relevant[0]?.[0]||'计划股',reason:'计划股自身跌停'};
   const board=new Map();
   for(const e of market.events||[]){
    if(e.c!==plan.code||!['跌停','再跌停','撬板'].includes(e.kind))continue;
    if(!board.has(e.i))board.set(e.i,[]);
    board.get(e.i).push(e)
   }
   const note=({severity,theme,reason},i,hit)=>({
    c:plan.code,name:plan.name,theme,kind:'退潮预警',reason,severity,i,
    time:hit?.time||clock.times[i],change:hit?hit.change??null:num(stock?.v[i])?stock.v[i]:null,
    ...(hit?{boardKind:hit.kind}:{}),
    j:3,type:'signal',planLabel:plan.planLabel||'交易计划',source:(plan.planLabel||'交易计划')+' · '+theme+' · '+reason
   });
   // Unknown evidence is separate from a current alarm or a verified recovery.
   const unresolved=(prior,i)=>{
    if(prior===own)return sealed(plan.code,2,i)==null;
    if(prior.floor)return sealed(prior.floor.code,2,i)!==false&&weak(prior.leader,i)!==false;
    const b=clock.breadth(prior.rows,i,market.end);
    return b.insufficient||b.same.c<3||delta(prior.leader,i)==null
   };
   let previous=null,retreat='';
   for(let i=0;i<=market.end;i++){
    // Model emits board transitions in observation order. An intra-bucket
    // touch belongs in the log even if the last quote has already recovered.
    const priorLevel=previous?.severity||0;
    let touched=false;
    for(const e of board.get(i)||[]){
     if(e.kind==='撬板'){
      if(previous===own)previous=null;
      continue
     }
     if(previous!==own||e.kind==='再跌停')events.push(note(own,i,e));
     previous=own;touched=true
    }
    let best=sealed(plan.code,2,i)?own:null;
    for(const {title,rows,front} of targets){
     if(best?.severity>=2)break;
     const floors=rows.filter(r=>sealed(r.code,2,i));
     const leader=front.find(f=>weak(f,i)&&floors.some(r=>r.code!==f.code));
     if(leader){
      const other=floors.find(r=>r.code!==leader.code);
      best={severity:2,theme:title,leader,floor:other,
       reason:leader.name+'走弱，'+other.name+(floors.length>1?'等'+floors.length+'家':'')+'跌停'};
      continue
     }
     const breadth=clock.breadth(rows,i,market.end);
     if(!best&&breadth.flag==='同步回落'){
      const falling=front.find(f=>delta(f,i)!=null&&delta(f,i)<=-.5+1e-9&&
       rows.some(r=>r.code!==f.code&&delta(r,i)!=null&&delta(r,i)<-.0001));
      if(falling)best={severity:1,theme:title,rows,leader:falling,
       reason:falling.name+'走弱，'+breadth.same.b+'/'+breadth.same.c+'家同跌'}
     }
    }
    const red=cycle&&targets.find(t=>cycle.state(t.title,i)?.level===2);
    if(red){
     const reason=(best===own?'计划股自身跌停 · ':'')+cycle.state(red.title,i).reason+' · 整组禁做';
     const alarm=note({severity:4,theme:red.title,reason},i);
     states[i]=alarm;
     if(touched){
       for(let k=events.length-1;k>=0&&events[k].i===i;k--){
         const e=events[k];
         Object.assign(e,{...alarm,time:e.time,change:e.change})
       }
     }else if(red.title!==retreat)events.push(alarm)
    }else if(best){
     states[i]=note(best,i);
     if(!touched&&best.severity>priorLevel)events.push(states[i]);
    }
    retreat=red?.title||'';
    if(!previous||best?.severity>=previous.severity||!unresolved(previous,i))previous=best;
    if(previous&&previous.severity>(states[i]?.severity||0))pending[i]=previous
   }
   out.set(plan.code,{events,states,pending,themes:targets.map(t=>t.title)});
  }
  return out;
 }
 return Object.freeze({compile});
})();
