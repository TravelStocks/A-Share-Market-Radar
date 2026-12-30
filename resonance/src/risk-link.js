// Use the exchange clocks of the actual participants. A peer or a rear
// constituent can complete a signal after the global market clock advances.
const RiskLink=(()=>{
 // Only an already monitored group with a recent peer quote can have
 // a missing first quote. A roster edit or a historical import cannot.
 function gaps(market,session){
   const missing=new Map();
   for(const [title,sets] of market.groups){
     const rows=sets[3];
     if(!rows.some(r=>{
       const q=Three.observedTick(session.lines[r.code]);
       return q?.price>0&&q.time<=market.latest&&Three.toSec(market.latest)-Three.toSec(q.time)<=5
     }))continue;
     for(const {code} of rows)if(!Three.observedTick(session.lines[code])){
       if(!missing.has(code))missing.set(code,new Set());
       missing.get(code).add(title)
     }
   }
   return missing
 }
 function filled(prior,e,c,session){
   if(!prior.gaps?.get(c)?.has(e.theme))return false;
   const line=session.lines[c],q=Three.observedTick(line);
   return q?.time===e.time&&q.price>0&&q.price<line.base
 }
 const participants=(e,market)=>e.c?[e.c]:[e.focus,...[e.theme,e.peer].filter(Boolean)
     .flatMap(area=>(market.groups.get(area)?.[3]||[]).map(r=>r.code))];
 function repairedAt(e,market,prior,repairs){
   if(!repairs.size)return 0;
   const slot=Three.index(e.time,true);
   let at=0;
   for(const c of participants(e,market)){
     const r=repairs.get(c);
     if(!r||r===prior.repairs?.get(c))continue;
     const depth=e.kind==='集体退潮'&&e.time===r.depthAt&&e.focus===r.depthLead;
     if(depth||r.times.some(t=>Three.index(t,true)===slot))at=Math.max(at,r.received)
   }
   return at
 }
 function fresh(e,market,prior,times,corrected,session){
   if(e.time>prior.latest)return true;
   const ids=participants(e,market);
   const start=Three.at(Three.index(e.time,true))-2;
   return ids.some(c=>{
     const before=prior.times.get(c),after=times.get(c);
     if(corrected&&after===e.time&&(corrected.has(c)||filled(prior,e,c,session)))return true;
     return before&&after&&after>before&&before<e.time&&Three.toSec(after)>=start
   })
 }
 // A rapid fall is separate from the hard floor rule. Keep it until half
 // the impulse has been regained for 15 observed seconds. Gaps reset the hold.
 function scan(market,flows,cycle,themes,plans,risks){
   const groups=new Map(),events=[];
   for(const [title,flow] of flows.groups){
     const members=[...plans.values()].filter(p=>risks.get(p.code)?.themes.includes(title));
     if(!members.length)continue;
     const starts=new Map(),falling=new Map(),states=[];
     for(const e of flow.events)if(e.kind==='核心急跌')starts.set(Three.index(e.time,true),e);
     let since='',wasSevere=false;
     for(let i=0;i<=market.end;i++){
       const t=Math.min(Three.at(i),Three.toSec(market.latest)),now=Three.hms(t);
       const lead=starts.get(i);
       if(lead){
         const r=market.byCode.get(lead.c),price=lead.triggerPrice??r.p[i];
         if(price>0)falling.set(lead.c,{r,lead,half:(price+(lead.basePrice??price/(1+lead.rate/100)))/2})
       }
       const causes=[];
       for(const [c,f] of falling){
         const {r,lead,half}=f;
         const valid=r.p[i]>0&&(r.history&&r.bucket[i]>=(i>Three.mid?46800:34200)||r.quality[i]===2);
         const at=r.history?t:r.bucket[i];
         function observe(second,value){
           if(second<Three.toSec(lead.time)||second>t)return;
           if(second-f.last>5||value<half-1e-9)f.start=null;
           if(value>=half-1e-9)f.start??=second;
           f.last=second
         }
         for(const [second,value] of r.extra?.get(i)?.points||[])observe(second,value);
         if(valid)observe(at,r.p[i]);
         else f.start=null;
         if(f.start!=null&&at-f.start>=15){falling.delete(c);continue}
         causes.push({kind:'核心急跌',focus:c,unknown:!valid,since:lead.time,
           reason:r.name+' '+lead.span+' 秒 '+lead.rate.toFixed(2)+'%'+(f.start!=null?' · 回升待确认':'')})
       }
       const a=cycle.native.state(title,i),q=a.quality;
       if(q?.warning)causes.push({kind:'首板集体炸板',since:q.since,reason:q.reason,unknown:!!q.unknown.length});
       const pressure=themes.groups.get(title)?.states[i]||[];
       const floors=a.checks.filter(c=>c.risk);
       // Several simultaneous drops among leaders represent one type of
       // evidence. A floor in a different leader supplies a second source.
       const weak=causes.find(c=>c.kind==='核心急跌');
       const floor=floors.find(c=>c.code!==weak?.focus)||(!weak&&floors[0]);
       const evidence=[weak,floor&&{kind:'核心跌停',focus:floor.code,unknown:!floor.known,reason:floor.name+'跌停未修复'},
         causes.find(c=>c.kind==='首板集体炸板'),...pressure].filter(Boolean);
       const severe=evidence.length>=2||pressure.some(r=>r.kind==='退潮加速');
       if(severe){
         const joined=pressure.find(r=>r.kind==='退潮加速')?.since;
         since=since||(joined&&Three.index(joined,true)===i?joined:now);
         const reason=evidence.map(r=>r.reason).join(' · ');
         const signal={kind:'风险传导',focus:evidence.find(r=>r.focus)?.focus,reason,since,unknown:evidence.some(r=>r.unknown)};
         causes.unshift(signal);
         if(!wasSevere&&!signal.unknown&&a.level!==2)events.push({...signal,theme:title,i,time:Three.index(since,true)===i?since:now})
       }else since='';
       wasSevere=severe&&(wasSevere||!causes[0].unknown);
       if(causes.length)states[i]=causes
     }
     groups.set(title,{states,members})
   }
   return {groups,events}
 }
 return {fresh,scan,repairedAt,gaps,filled}
})();
