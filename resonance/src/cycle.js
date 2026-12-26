// Evaluate only the user's review roster. The 3-second clock remains the
// source when the visible chart is coarser. No closing-board counts are used.
const Cycle=(()=>{
 const cutoff=9*3600+45*60,hold=60;
 const seconds=t=>t?Three.toSec(t):Infinity;
 const stamp=t=>Three.hms(t);
 function tracker(row,market,s){
   const line=s.lines[row.code]||{},down=market.memberships.get(row.code)?.[2];
   const limit=line.down||down?.limit,seenAt=seconds(line.downSeenAt);
   const hits=(market.events||[]).filter(e=>e.c===row.code&&['跌停','再跌停'].includes(e.kind))
     .map(e=>seconds(e.time)).sort((a,b)=>a-b);
   // Tape entries are changes. A dip between two grid closes also restarts
   // the timer. Live/minute quotes instead need repeated real observations.
   const points=row.raw.slice().sort((a,b)=>seconds(a.time)-seconds(b.time));
   let h=0,p=0,since=null,last=null,touched=false,risk=false,repaired=false,prior=0,price=null;
   function hit(){risk=touched=true;repaired=false;since=null}
   const outside=v=>limit>0&&row.base>0&&(v-limit)*100>=row.base-1e-7;
   return (i,t)=>{
     if(prior<=41400&&t>=46800){since=last=null;price=null}
     const prev=prior;prior=t;
     while(h<hits.length&&hits[h]<=t){
       if(hits[h]>prev)hit();
       h++
     }
     if(!touched&&seenAt<=t)hit();
     while(p<points.length&&seconds(points[p].time)<=t){
       const q=points[p++],at=seconds(q.time);
       if(at<34200&&t>=34200&&q.price!==limit)continue;
       if(Three.eq(q.price,limit))hit();
       // Minute closes can invalidate a hold, but never fill a missed
       // second-level quote or establish 60 seconds of continuous repair.
       if(!row.history&&q.source==='分钟价'&&risk&&outside(q.price))continue;
       // Never credit qualifying time before the last hit in this bucket.
       const start=hits[h-1]??(seenAt<=t?seenAt:0);
       if(!row.history&&last!=null&&at-last>5)since=null;
       last=at;price=q.price;
       if(!risk||at<start||!outside(price))since=null;
       else since??=at
     }
     if(!row.history&&last!=null&&t-last>5)since=null;
     const observed=row.history?t:last;
     const elapsed=since==null?0:observed-since;
     if(risk&&elapsed>=hold){risk=false;repaired=true;since=null}
     const known=price>0&&limit>0&&(row.history||last!=null&&t-last<=5);
     return {name:row.name,code:row.code,risk,touched,repaired,known,above:known&&outside(price),
       sealed:known&&Three.eq(price,limit),elapsed:Math.max(0,elapsed),holding:since!=null}
   }
 }
 function scan(title,rows,cores,market,s){
   const ids=new Set(cores.map(r=>r.code)),states=[],events=[];
   const yesterday=!!(s.prevDay&&s.prevDay<s.day&&market.hasYesterday);
   const rear=rows.filter(r=>!ids.has(r.code)&&!market.memberships.get(r.code)?.[1]);
   const candidates=yesterday?rear.map(r=>{
     const l=s.lines[r.code]||{},up=market.memberships.get(r.code)?.[0];
     const first=seconds(up?.at),observed=seconds(l.upSeenAt);
     const exact=!!up&&(!['本次股池','盘中采样'].includes(up.how)||r.raw.some(q=>seconds(q.time)===first&&Three.eq(q.price,up.limit)));
     return {r,at:Math.min(first,observed),from:seconds(l.highFrom),limit:l.up||up?.limit,dated:first<=observed&&exact,
       line:l,gaps:new Set((l.noHigh||[]).map(seconds)),verified:-Infinity}
   }):[];
   const ordered=candidates.filter(x=>Number.isFinite(x.at)).sort((a,b)=>a.at-b.at);
   const track=cores.map(r=>tracker(r,market,s));
   let absent=false,firsts=[],lastKey='',wasRisk=false,wasReturn=false,wasRelay=false;
   const end=seconds(market.latest);
   for(let i=0;i<=market.end;i++){
     const t=Math.min(end,Three.at(i)),checks=track.map(fn=>fn(i,t));
     const active=checks.filter(c=>c.risk),allKnown=checks.length>0&&checks.every(c=>c.known);
     const repaired=checks.filter(c=>c.repaired);
     // A minute close or a repaired trade is not an update to the day high.
     const covered=candidates.filter(x=>{
       const {r,limit,line}=x;
       if(!(limit>0))return false;
       if(r.history)return r.p[i]>0;
       if(line.frames3?.[i]>0){
         const at=Three.at(i)-(line.delays3?.[i]||0);
         if(at<=t&&at>=x.from&&!x.gaps.has(at))x.verified=at
       }
       const tick=seconds(line.time);
       if(tick<=t&&tick>=x.from&&!x.gaps.has(tick))x.verified=Math.max(x.verified,tick);
       return t-x.verified<=6
     }).length;
     const count=firsts.length;
     while(firsts.length<ordered.length&&ordered[firsts.length].at<=t){
       const x=ordered[firsts.length];
       firsts=firsts.concat({name:x.r.name,code:x.r.code,time:stamp(x.at),dated:x.dated})
     }
     const ready=candidates.length>0&&covered===candidates.length;
     if(firsts.length)absent=false;
     else if(t>=cutoff&&ready)absent=true;
     // A missing quote cannot clear an established warning or prove a
     // negative in the first place. Surface the last check in the UI.
     const level=Number(active.length>0)+Number(absent);
     const relay=firsts.length>=2&&new Set(firsts.filter(x=>x.dated).map(x=>x.time)).size>=2;
     const fading=repaired.some(c=>c.known&&!c.above);
     const returning=level===0&&allKnown&&relay&&repaired.length>0&&!fading;
     const label=level===2?'题材退潮':active.length?'核心跌停':absent?'后排无板':
       returning?'回流观察':!allKnown?'核心待核':fading?'修复后回落':!firsts.length&&!ready?'首板待核':
       relay?'首板接力':repaired.length?'核心修复':firsts.length?'后排首板':'观察中';
     const names=active.map(c=>c.name).join('、');
     const reason=[names&&names+'跌停未修复',absent&&'组内后排未见首板'].filter(Boolean).join(' · ');
     const rule=level===2?'整组禁做':level?'仓位＜2成':'';
     const state={level,label,reason,rule,checks,absent,firsts,relay,returning,ready,covered,allKnown};
     states.push(state);
     const note=(kind,why,focus,time=t)=>events.push({type:'cycle',slot:i,kind,time:stamp(time),theme:title,name:title,
       j:3,focus,level,reason:why,rule,source:title+' · '+why+(rule?' · '+rule:'')});
     const key=active.map(c=>c.code).join('/')+'|'+absent;
     if(level&&lastKey!==key&&(!wasRisk||level>states[i-1].level||active.some(c=>!states[i-1].checks.some(x=>x.code===c.code&&x.risk)))){
       note(label,reason,active[0]?.code)
     }else if(!level){
       if(returning&&!wasReturn)note('回流观察','核心撬板修复 · 组内后排首板接力',repaired[0].code);
       else if(wasRisk&&repaired.length&&states[i-1].checks.some(c=>c.risk))
         note('核心修复',repaired.map(c=>c.name).join('、')+'脱离跌停至少 1 个百分点满 60 秒',repaired[0].code);
       else if(relay&&!wasRelay&&!fading)note('首板接力','后排已有 '+firsts.length+' 只首板',firsts.at(-1).code);
       else if(!count&&firsts.length)note('后排首板',firsts[0].name+' 组内首板'+(firsts[0].dated?'':' · 首次观测'),firsts[0].code,seconds(firsts[0].time))
     }
     lastKey=key;wasRisk=level>0;wasRelay=relay;
     if(returning||level)wasReturn=returning
   }
   return {states,events,cores,rear,yesterday}
 }
 function compile(market,s,flows,clock,end){
   const groups=new Map(),events=[];
   for(const [title,sets] of market.groups){
     const g=scan(title,sets[3],flows.groups.get(title).cores,market,s);
     for(const e of g.events){e.i=Math.min(end,clock.index(e.time,true));events.push(e)}
     groups.set(title,g)
   }
   const state=(title,i)=>groups.get(title)?.states[i===end?market.end:Three.index(clock.times[i])];
   return {groups,events,state,latest:market.latest,native:{groups,state:(title,i)=>groups.get(title)?.states[i]}}
 }
 return {compile,scan,tracker,cutoff}
})();
