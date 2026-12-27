// Comparison of observed review names only. Relative price changes cannot
// establish a transfer of capital. These warnings leave cycle rules intact.
const ThemeRisk=(()=>{
 const eps=1e-9,diversion='疑似分流',failure='疑似假修复',isolated='孤立拉升',crash='退潮加速';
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
 const follows=(p,b,dir)=>dir*(p-b)>=.02-eps&&dir*Three.pct(p,b)>=Relay.follow-eps;
 function quote(r,i,t){
   if(t<Three.at(i))return Three.observedAt(r,i,t);
   return observed(r,i)?{price:r.p[i],last:at(r,i)}:null
 }
 function startWatch(g,e,i,end,wait){
   const lead=g.cores.find(r=>r.code===e.c),start=Three.toSec(e.time);
   const k=Three.index(Three.hms(start-e.span),true);
   if(!lead||!observed(lead,k)||k<=Three.mid&&i>Three.mid)return null;
   const base=e.basePrice??lead.p[k],price=e.triggerPrice??quote(lead,i,start)?.price,dir=e.kind==='核心急跌'?-1:1;
   if(!((price-base)*dir>0))return null;
   const weak=dir>0&&(Number.isFinite(lead.v[k])&&lead.v[k]<=-2+eps||movement(g.rows,k,end)?.flag==='同步回落');
   const rear=[];
   for(const r of g.rear){
     const q=quote(r,i,start);
     if(!observed(r,k)||!q)continue;
     // Retain simultaneous moves. A rear stock bouncing off a low that
     // still meets the decline threshold must not count on both sides.
     const before=r.p[k],current=q.price;
     rear.push({r,before,current,peak:current,initial:follows(current,before,1)?1:follows(current,before,-1)?-1:0})
   }
   const total=g.rear.length,minimum=Math.max(2,Math.ceil(total/2));
   return {lead,start,last:start,dir,weak,base,peak:price,half:(price+base)/2,rear,total,minimum,
     needed:Math.max(2,Math.ceil(total/3)),wait:dir<0?Relay.windowSec:wait}
 }
 function evidence(w,i,after,now){
   const lead=quote(w.lead,i,now),known=!!lead&&lead.last>=after;
   let n=0,up=0,down=0,time=known?lead.last:0;
   for(const peer of w.rear){
     const {r,before,current,initial}=peer;
     const q=quote(r,i,now);
     if(!q||q.last<after)continue;
     n++;time=Math.max(time,q.last);
     const p=q.price;
     if(w.dir>0)peer.peak=Math.max(peer.peak,p);
     const faded=w.dir>0&&Relay.gaveBack(p,initial>0?before:current,peer.peak);
     if(initial&&follows(p,before,initial)){
       if(initial<0)down++;else if(!faded)up++
     }else if(!faded&&follows(p,current,1))up++;
     else if(follows(p,current,-1))down++
   }
   if(known&&w.dir>0)w.peak=Math.max(w.peak,lead.price);
   const held=known&&(lead.price-w.half)*w.dir>=-eps&&!(w.dir>0&&Relay.gaveBack(lead.price,w.base,w.peak));
   const unknown=!known||n<w.minimum;
   // Even a sample covering half the group can be inconclusive if all
   // missing rear names together could still supply the required breadth.
   const ambiguous=w.dir>0&&held&&up<w.needed&&up+w.total-n>=w.needed;
   return {n,up,down,held,known,unknown,ambiguous,time,ok:!unknown&&held&&up>=w.needed}
 }
 // Progress is descriptive only. In particular the 15/30 second checks
 // do not emit a second alert or change the user's confirmation window.
 function progress(g,w,i,now,p){
   const {lead,start,dir,wait,total,needed,minimum}=w,{up,down,n,held}=p;
   const unknown=p.unknown||p.ambiguous;
   const age=now-start,stage=age>=30?30:age>=15?15:0;
   const kind=unknown?'跟随待核':dir<0?(held&&down>=minimum?crash:'跟跌观察'):
     p.ok?'跟涨扩散':stage&&held&&down>=minimum?isolated:'跟随观察';
   const reason=lead.name+(dir>0?'急涨':'急跌')+'后 '+age+' 秒 · '+
     (unknown?(w.invalid?'采样中断，跟随待核':'后排可核 '+n+'/'+total+'，跟随待核'):'跟涨 '+up+' · 跟跌 '+down+' · 可比 '+n+' 只'+
       (!held?' · 核心回吐过半':''));
   g.progress[i]={kind,focus:lead.code,name:lead.name,dir,age,wait,stage,up,down,n,total,
     needed:dir>0?needed:minimum,held,unknown,reason}
 }
 function accelerate(g,w,i,now,p,events){
   if(p.unknown||!p.held||p.down<w.minimum)return;
   const reason=w.lead.name+'急跌，后排 '+p.down+'/'+p.n+' 同步下跌至少 '+Relay.follow+'%';
   const risk={kind:crash,focus:w.lead.code,peer:'',reason,unknown:false,since:g.crash?.since};
   if(!g.crash)emit(g,i,now,risk,events);
   g.crash=risk;g.fall=w;g.easing=null
 }
 function confirm(g,w,i,now,p,events){
   // Silence is not divergence. For a non-rebound, require a sustained
   // drop in at least half of the entire rear roster, with the core up.
   const {up,down,n,held}=p;
   if(p.ok){
     if(g.bad){g.reference=w;g.recovered=null}
     return
   }
   const kind=w.weak?failure:isolated;
   if(kind===isolated&&(!held||w.falling==null||now-w.falling<15||g.bad?.kind===failure))return;
   // Missing names might complete the quorum. A verified reversal of the
   // lead itself remains independent of the exact number of followers.
   if(p.ambiguous)return;
   const reason=w.lead.name+'急涨后 '+(now-w.start)+' 秒，后排 '+up+'/'+n+' 跟涨'+
     (kind===isolated?' · '+down+' 只走低':!held?' · 核心回吐过半':' · 未达 '+w.needed+' 只');
   const risk={kind,focus:w.lead.code,peer:'',reason,unknown:false,since:g.bad?.since};
   if(g.bad?.kind!==kind)emit(g,i,now,risk,events);
   g.bad=risk;g.reference=w;g.recovered=null
 }
 function repair(g,i,now,end,wait,events,final){
   const e=g.starts.get(now);
   if(e){
     const w=startWatch(g,e,i,end,wait);
     if(w)g.watches.push(w)
   }
   // Users can choose a longer window than Relay's 90-second cooldown.
   // A second impulse must not postpone the first one's check.
   for(let n=0;n<g.watches.length;n++){
     const w=g.watches[n];
     const due=w.start+w.wait;
     // A blank observation window is not proof that the rear did not
     // participate. Allow one missed poll, not an entire feed outage.
     if(now>due+6){g.watches.splice(n--,1);continue}
     const proof=evidence(w,i,now>=due?due:w.start,now);
     const tick=proof.unknown?now:Math.min(now,proof.time);
     if(tick-w.last>6)w.invalid=true;
     if(w.invalid)proof.unknown=true;
     progress(g,w,i,tick,proof);
     if(w.dir<0&&proof.known&&!proof.held){g.watches.splice(n--,1);continue}
     if(proof.unknown){
       w.falling=null;
       if(w.invalid&&tick>=due)g.watches.splice(n--,1);
       continue
     }
     w.last=tick;
     if(w.dir<0){
       // A fresh selloff needs a fresh lead after the old one reverses.
       accelerate(g,w,i,tick,proof,events)
     }else if(proof.held&&!proof.ambiguous&&proof.down>=w.minimum&&proof.up<w.needed)w.falling??=tick;
     else w.falling=null;
     if(tick>=due){
       g.watches.splice(n--,1);
       if(w.dir>0)confirm(g,w,i,tick,proof,events)
     }
   }
   if(g.crash){
     const w=g.fall,p=evidence(w,i,w.start,now);
     const uncertain=p.unknown||p.held&&p.down<w.minimum&&p.down+w.total-p.n>=w.minimum;
     if(uncertain||p.held&&p.down>=w.minimum)g.easing=null;
     else g.easing??=p.time;
     if(g.easing!=null&&p.time-g.easing>=15)g.crash=g.fall=null;
     else if(final)add(g,i,{...g.crash,unknown:uncertain,reason:g.crash.reason+(g.easing!=null?' · 缓解待确认':'')})
   }
   if(!g.bad)return;
   const proof=evidence(g.reference,i,g.reference.start,now);
   if(!proof.ok)g.recovered=null;
   else g.recovered??=proof.time;
   if(g.recovered!=null&&proof.time-g.recovered>=15){g.bad=g.reference=null;return}
   if(final)add(g,i,{...g.bad,unknown:proof.unknown||proof.ambiguous,reason:g.bad.reason+(proof.ok?' · 跟随恢复待确认':'')})
 }
 function compile(market,flows,config={}){
   const gap=config.gap>0?+config.gap:1.5,wait=config.wait>0?+config.wait:60;
   const groups=new Map(),events=[],list=[];
   for(const [theme,sets] of market.groups){
     const rows=sets[3];
     if(!rows)continue;
     const flow=flows?.groups?.get(theme),cores=flow?.cores||[],states=[],progress=[],starts=new Map();
     // Relay events' i values may refer to a coarser display clock.
     for(const e of flow?.events||[])if(e.kind==='核心急涨'||e.kind==='核心急跌')starts.set(Three.toSec(e.time),e);
     const coreIds=new Set(cores.map(r=>r.code));
     const rear=rows.filter(r=>!coreIds.has(r.code));
     groups.set(theme,{states,progress});
     list.push({theme,rows,states,progress,cores,rear,starts,ids:new Set(rows.map(r=>r.code)),pairs:[],watches:[]})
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
         g.watches.length=0;g.recovered=g.clear=g.easing=null;
         for(const p of g.pairs)p.start=null
       }
       split(g,i,now,end,gap,events);
       if(g.watches.length||g.crash||g.bad||g.starts.has(now)||g.starts.has(now-1)||g.starts.has(now-2))
         for(const t of Relay.moments(g.rows,i,now))repair(g,i,t,end,wait,events,t===now)
     }
   }
   return {groups,events}
 }
 return {compile}
})();
