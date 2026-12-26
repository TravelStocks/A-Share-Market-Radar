// Comparison of observed review names only. Relative price changes cannot
// establish a transfer of capital. Neither warning changes the cycle rules.
const ThemeRisk=(()=>{
 const eps=1e-9,diversion='疑似分流',failure='疑似假修复';
 const at=(r,i)=>r.history?Three.at(i):r.bucket[i];
 // A tape stores changes only. Elsewhere require a sampled price, never
 // a minute close or the drawing layer's extended value.
 function observed(r,i){
   if(i<0||!(r.p[i]>0)||r.bucket[i]<(i>Three.mid?46800:34200))return false;
   return r.history||r.quality[i]===2
 }
 function movement(rows,i,end){
   const k=Three.back(i);
   if(k<0||i>Three.mid&&k<=Three.mid)return null;
   const usable=rows.filter(r=>observed(r,i)&&observed(r,k));
   if(usable.length<3||2*usable.length<rows.length)return null;
   const b=Three.breadth(usable,i,end);
   return b.insufficient?null:b
 }
 function add(g,i,risk){
   (g.states[i]??=[]).push(risk)
 }
 function emit(g,i,now,risk,events){
   risk.since=Three.hms(now);
   events.push({theme:g.theme,i,time:risk.since,kind:risk.kind,reason:risk.reason,peer:risk.peer,focus:risk.focus})
 }
 function split(g,i,now,end,gap,events){
   let best=null,known=false;
   for(const p of g.pairs){
     const {peer,left,right}=p;
     const opposite=g.move?.flag==='同步回落'&&peer.move?.flag==='同步走强';
     const current=g.out?.peer===peer.theme;
     if(!opposite&&!current){p.start=null;continue}
     const a=left===g.rows?g.move:movement(left,i,end);
     const b=right===peer.rows?peer.move:movement(right,i,end);
     const valid=!!(g.move&&peer.move&&a&&b);
     if(current)known=valid;
     if(!valid||!opposite||a.flag!=='同步回落'||b.flag!=='同步走强'||b.same.d-a.same.d<gap-eps){
       p.start=null;continue
     }
     p.start??=now;
     if((current||now-p.start>=15)&&(!best||current||!best.current&&b.same.d-a.same.d>best.distance))
       best={peer:peer.theme,current,distance:b.same.d-a.same.d,a:a.same.d,b:b.same.d}
   }
   if(best){
     const reason='剔除重叠股后，近5分钟本组 '+best.a.toFixed(2)+'、'+best.peer+' +'+best.b.toFixed(2)+' 个百分点';
     const risk={kind:diversion,peer:best.peer,focus:'',reason,unknown:false,since:g.out?.since};
     if(!g.out)emit(g,i,now,risk,events);
     g.out=risk;g.clear=null
   }else if(g.out){
     if(!known)g.clear=null;
     else g.clear??=now;
     if(g.clear!=null&&now-g.clear>=30)g.out=null;
     else add(g,i,{...g.out,unknown:!known,reason:g.out.reason+(known?' · 缓解待确认':'')});
     return
   }
   if(g.out)add(g,i,g.out)
 }
 const follows=(p,b)=>p-b>=.02-eps&&Three.pct(p,b)>=Relay.follow-eps;
 function startWatch(g,e,i,end){
   const lead=g.cores.find(r=>r.code===e.c),start=Three.toSec(e.time);
   const k=Three.index(Three.hms(start-e.span),true);
   if(!lead||!observed(lead,k)||!observed(lead,i)||k<=Three.mid&&i>Three.mid)return null;
   const low=lead.p[k],price=lead.p[i];
   if(!(price>low))return null;
   const weak=Number.isFinite(lead.v[k])&&lead.v[k]<=-2+eps;
   if(!weak&&movement(g.rows,k,end)?.flag!=='同步回落')return null;
   const rear=[];
   for(const r of g.rear){
     if(!observed(r,k)||!observed(r,i))continue;
     // Simultaneous strength counts as support if retained. Requiring a
     // second rise from such names would label a broad rebound a failure.
     rear.push({r,base:follows(r.p[i],r.p[k])?r.p[k]:r.p[i]})
   }
   const minimum=Math.max(2,Math.ceil(g.rear.length/2));
   if(rear.length<minimum)return null;
   return {lead,start,last:start,half:(price+low)/2,rear,minimum,needed:Math.max(2,Math.ceil(g.rear.length/3))}
 }
 function evidence(w,i,after){
   if(!observed(w.lead,i)||at(w.lead,i)<after)return null;
   let n=0,up=0;
   for(const {r,base} of w.rear){
     if(!observed(r,i)||at(r,i)<after)continue;
     n++;
     if(follows(r.p[i],base))up++
   }
   if(n<w.minimum)return null;
   const held=w.lead.p[i]>=w.half-eps;
   return {n,up,held,ok:held&&up>=w.needed}
 }
 function repair(g,i,now,end,wait,events){
   const e=g.starts.get(i);
   // Users can choose a longer window than Relay's 90-second cooldown.
   // A second impulse must not postpone the first one's check.
   for(let n=g.watches.length-1;n>=0;n--){
     const w=g.watches[n];
     const due=w.start+wait;
     // A blank observation window is not proof that the rear did not
     // participate. Allow one missed poll, not an entire feed outage.
     if(now>due+6||now-w.last>6)g.watches.splice(n,1);
     else{
       const proof=evidence(w,i,now>=due?due:w.start);
       if(proof)w.last=now;
       if(now>=due&&proof){
         g.watches.splice(n,1);
         if(!proof.ok){
           const reason=w.lead.name+'急涨后 '+(now-w.start)+' 秒，后排 '+proof.up+'/'+proof.n+' 跟涨'+
             (!proof.held?' · 核心回吐过半':' · 未达 '+w.needed+' 只');
           const risk={kind:failure,focus:w.lead.code,peer:'',reason,unknown:false,since:g.bad?.since};
           if(!g.bad)emit(g,i,now,risk,events);
           g.bad=risk;g.reference=w;g.recovered=null
         }else if(g.bad){
           // A later, independently verified rebound can also repair an
           // earlier one. Keep the same confirmation interval.
           g.reference=w;g.recovered=null
         }
       }
     }
   }
   if(e){
     const w=startWatch(g,e,i,end);
     if(w)g.watches.push(w)
   }
   if(!g.bad)return;
   const proof=evidence(g.reference,i,g.reference.start);
   if(!proof?.ok)g.recovered=null;
   else g.recovered??=now;
   if(g.recovered!=null&&now-g.recovered>=15){g.bad=g.reference=null;return}
   add(g,i,{...g.bad,unknown:!proof,reason:g.bad.reason+(proof?.ok?' · 跟随恢复待确认':'')})
 }
 function compile(market,flows,config={}){
   const gap=config.gap>0?+config.gap:1.5,wait=config.wait>0?+config.wait:60;
   const groups=new Map(),events=[],list=[];
   for(const [theme,sets] of market.groups){
     const rows=sets[3];
     if(!rows)continue;
     const flow=flows?.groups?.get(theme),cores=flow?.cores||[],states=[],starts=new Map();
     // Relay events' i values may refer to a coarser display clock.
     for(const e of flow?.events||[])if(e.kind==='核心急涨')starts.set(Three.index(e.time,true),e);
     const coreIds=new Set(cores.map(r=>r.code));
     const rear=rows.filter(r=>!coreIds.has(r.code));
     groups.set(theme,{states});
     list.push({theme,rows,states,cores,rear,starts,ids:new Set(rows.map(r=>r.code)),pairs:[],watches:[]})
   }
   for(const g of list)for(const peer of list)if(g!==peer){
     const overlap=g.rows.some(r=>peer.ids.has(r.code));
     const left=overlap?g.rows.filter(r=>!peer.ids.has(r.code)):g.rows;
     const right=overlap?peer.rows.filter(r=>!g.ids.has(r.code)):peer.rows;
     if(left.length>=3&&right.length>=3)g.pairs.push({peer,left,right})
   }
   const end=market.end,cutoff=Three.toSec(market.latest);
   for(let i=0;i<=end;i++){
     const now=Math.min(Three.at(i),cutoff);
     for(const g of list)if(g.pairs.length)g.move=movement(g.rows,i,end);
     for(const g of list){
       if(i===Three.mid+1){
         g.watches.length=0;g.recovered=g.clear=null;
         for(const p of g.pairs)p.start=null
       }
       split(g,i,now,end,gap,events);
       repair(g,i,now,end,wait,events)
     }
   }
   return {groups,events}
 }
 return {compile}
})();
