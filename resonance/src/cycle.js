// Scope the vendor pools to the selected review theme before evaluating risk.
// Never insert outside names into the membership map or the return series.
const BoardScope=(()=>{
 const clean=value=>String(value??'').trim().replace(/\s+/g,'').replace(/概念$/,'').toUpperCase();
 const alias=new Map([['量子','量子科技'],['量子安全','量子科技'],['量子通信','量子科技'],
   ['量子计算','量子科技'],['网安','网络安全'],['网络信息安全','网络安全'],
   ['人形机器人','机器人'],['旅游','文旅'],['旅游酒店','文旅'],
   ['半导体芯片','芯片'],['人工智能应用','AI应用']]);
 const token=v=>alias.get(clean(v))||clean(v);
 const parts=v=>[...new Set(clean(v).split(/[与和及、+＋／/·]/).filter(Boolean).map(token))];
 // These are alternate names for one *combined* review ladder. A session
 // with separate quantum and network ladders must keep them independent.
 const digital='数字经济',family=['量子科技','网络安全',digital];
 function combined(v){
   const names=parts(v);
   return token(v)===digital||names.length>1&&names.every(n=>family.includes(n))
 }
 function identity(v){
   return combined(v)?'量子与网络安全':parts(v).sort().join('+')
 }
 function labels(title){
   return new Set([token(title),...parts(title),...(combined(title)?family:[])]
     .filter(n=>n.length>=2&&!/^(?:其他|科技|其他科技|旧周期|对照|未分类)$/.test(n)))
 }
 // Route a plan to a published ladder only when the name is unambiguous.
 // Keep the original title as the key for edits, replays and daily locks.
 function resolve(value,titles){
   if(!value||titles.includes(value))return value;
   const exact=titles.filter(t=>clean(t)===clean(value));
   if(exact.length)return exact.length===1?exact[0]:value;
   const same=titles.filter(t=>identity(t)===identity(value));
   const hits=same.length?same:titles.filter(t=>combined(t)&&labels(t).has(token(value)));
   return hits.length===1?hits[0]:value
 }
 function search(title,q){
   return identity(title)===identity(q)||[...labels(title)].some(n=>n.includes(clean(q)))
 }
 function matcher(title){
   const names=labels(title),group=parts(title).length>1||combined(title)?identity(title):'';
   return row=>{
     const tags=Array.isArray(row.tags)?row.tags:[];
     const main=clean(row.plate)?row.plate:tags[0];
     for(const raw of [main,...tags]){
       if(typeof raw!=='string')continue;
       const key=token(raw);
       // A secondary "数字经济" alone is common on unrelated wine/tourism
       // names. An explicit quantum or network tag can still qualify them.
       if(key===digital&&token(main)!==digital)continue;
       if(names.has(key)||group&&identity(raw)===group)return raw
     }
   }
 }
 const match=(title,row)=>matcher(title)(row);
 function dated(t){
   return typeof t==='string'&&/^\d{2}:[0-5]\d:[0-5]\d$/.test(t)&&
     (t>='09:25:00'&&t<='11:30:00'||t>='13:00:00'&&t<='15:00:00')
 }
 function external(title,rows,s,exclude=[]){
   const skip=new Set([...exclude,...rows.map(r=>r.code),...(s.yest||[]).map(r=>r.code)]);
   const prior=s.prevDay&&s.prevDay<s.day&&s.yest?.length;
   const result=new Map(),belongs=matcher(title);
   for(const entry of s.up||[]){
     const proof=entry.boardProof;
     const r=entry.industryOnly&&entry.poolDay===s.day&&proof?.day===s.day?
       {...entry,...proof,source:'短线侠',industryOnly:false}:entry;
     if(skip.has(r.code)||/^(30|68)/.test(r.code)||!/^([06]\d|[48]\d|92)\d{4}$/.test(r.code)||!r.name||r.industryOnly||!dated(r.first))continue;
     // Pre-source archives retain board tags from the dated market ledger.
     // A single industry or a current concept list is never a match.
     const legacy=!r.source&&!r.poolDay&&s.review?.day===s.prevDay&&Array.isArray(s.focus)&&r.tags?.length>1;
     if(!legacy&&(r.poolDay!==s.day||r.source!=='短线侠'))continue;
     if(r.boards>1||!(prior||r.boards===1&&!legacy&&r.sealed))continue;
     const tag=belongs(r);
     if(!tag)continue;
     const saved=result.get(r.code);
     if(!saved||r.first<saved.time)result.set(r.code,{code:r.code,name:r.name,time:r.first,tag,source:legacy?'同日档案':'短线侠'})
   }
   return [...result.values()].sort((a,b)=>a.time.localeCompare(b.time)||a.code.localeCompare(b.code))
 }
 function spread(rows,checks,limits,i,t){
   const core=new Set(checks.filter(c=>c.known&&c.sealed).map(c=>c.code));
   if(!core.size)return null;
   const sealed=rows.filter(r=>Three.recent(r,i,t)&&limits.get(r.code)>0&&Three.eq(r.p[i],limits.get(r.code)));
   return describeSpread(sealed,core,i,t)
 }
 // Only inspect stocks that could form a pair. The model keeps all raw
 // sources, including conflicting prices hidden by the cell's last print.
 const disputedSeconds=new WeakMap();
 function agreed(r,i,t){
   if(!r.raw?.length)return true;
   let disputed=disputedSeconds.get(r.raw);
   if(!disputed){
     disputed=new Set();
     const seen=new Map();
     for(const q of r.raw){
       if(q.source==='分钟价'||q.source==='盘中采样')continue;
       const at=q.sec??Three.toSec(q.time);
       if(seen.has(at)&&!Three.eq(seen.get(at),q.price))disputed.add(at);
       seen.set(at,q.price)
     }
     disputedSeconds.set(r.raw,disputed)
   }
   if(!disputed.size)return true;
   const at=r.bucket[i]<=t?r.bucket[i]:r.extra?.get(i)?.points.findLast(([sec])=>sec<=t)?.[0]??r.bucket[i-1];
   return !disputed.has(at)
 }
 function describeSpread(sealed,core,i,t){
   if(sealed.length<2)return null;
   sealed=sealed.filter(r=>agreed(r,i,t));
   if(sealed.length<2||!sealed.some(r=>core.has(r.code)))return null;
   const leaders=sealed.filter(r=>core.has(r.code));
   const others=sealed.filter(r=>!core.has(r.code));
   return {focus:leaders[0].code,codes:sealed.map(r=>r.code),count:sealed.length,leaders:leaders.map(r=>r.name),
     others:others.map(r=>r.name),reason:'核心 '+leaders.map(r=>r.name).join('、')+' 跌停'+
       (others.length?' · 同跌停 '+others.map(r=>r.name).join('、'):' · 多核心同时封死')}
 }
 return {match,external,spread,describeSpread,resolve,search,combined}
})();
// The 3-second clock remains the
// source when the visible chart is coarser. No closing-board counts are used.
const Cycle=(()=>{
 const cutoff=9*3600+45*60,hold=60;
 const seconds=t=>t?Three.toSec(t):Infinity;
 const stamp=t=>Three.hms(t);
 const trading=t=>t>=33900&&t<=41400||t>=46800&&t<=54000;
 function tracker(row,market,s){
   const line=s.lines[row.code]||{},down=market.memberships.get(row.code)?.[2];
   const limit=line.down||down?.limit,seen=seconds(line.downSeenAt);
   const seenAt=trading(seen)?seen:Infinity;
   const hits=(market.events||[]).filter(e=>e.c===row.code&&['跌停','再跌停'].includes(e.kind))
     .map(e=>seconds(e.time)).filter(trading).sort((a,b)=>a-b);
   // Tape entries are changes. A dip between two grid closes also restarts
   // the timer. Live/minute quotes instead need repeated real observations.
   const instant=q=>q.sec??seconds(q.time);
   const points=row.raw.slice().sort((a,b)=>instant(a)-instant(b));
   let h=0,p=0,since=null,last=null,touched=false,risk=false,repaired=false,prior=0,price=null;
   let disputed=false,failedAt=null;
   function hit(){risk=touched=true;repaired=false;since=null}
   const outside=v=>limit>0&&row.base>0&&(v-limit)*100>=row.base-1e-7;
   return (i,t)=>{
     // A partial first afternoon cell can have a cutoff inside lunch.
     // A change-only archive must not carry the morning timer through it.
     if(prior<=41400&&t>41400){since=last=null;price=null}
     const prev=prior;prior=t;
     while(h<hits.length&&hits[h]<=t){
       if(hits[h]>prev)hit();
       h++
     }
     if(!touched&&seenAt<=t)hit();
     while(p<points.length&&instant(points[p])<=t){
       const q=points[p++],at=instant(q);
       if(!trading(at)||at<34200&&t>=34200&&q.price!==limit)continue;
       if(Three.eq(q.price,limit))hit();
       if(!outside(q.price))failedAt=at;
       // Minute closes can invalidate a hold, but never fill a missed
       // second-level quote or establish 60 seconds of continuous repair.
       if(!row.history&&q.source==='分钟价'){
         if(!outside(q.price))since=null;
         continue
       }
       // Never credit qualifying time before the last hit in this bucket.
       const start=hits[h-1]??(seenAt<=t?seenAt:0);
       if(!row.history&&last!=null&&at-last>5)since=null;
       // Two sources can disagree within a second. Their insertion order
       // cannot establish the last price or start a fresh recovery.
       disputed=at===last&&(disputed||!Three.eq(q.price,price));
       last=at;price=q.price;
       if(!risk||at<start||disputed||failedAt===at)since=null;
       else since??=at
     }
     if(!row.history&&last!=null&&t-last>5)since=null;
     const observed=row.history?t:last;
     const elapsed=since==null?0:observed-since;
     if(risk&&elapsed>=hold){risk=false;repaired=true;since=null}
     const known=!disputed&&price>0&&limit>0&&(row.history||last!=null&&t-last<=5);
     return {name:row.name,code:row.code,risk,touched,repaired,known,above:known&&outside(price),
       sealed:known&&Three.eq(price,limit),elapsed:Math.max(0,elapsed),holding:since!=null}
   }
 }
 // A dated touch remains true all day. Whether it is *still* sealed needs
 // a fresh quote. In particular, an observed day high is not the last price.
 function boardQuality(ordered,market){
   const opened=new Map();
   // Preserve breaks shorter than one cell. Never use a final pool count or
   // a synthesized last state to infer that a break had already happened.
   for(const e of market.events||[])if(e.kind==='炸板'&&e.source!=='最新股池或报价'&&e.source!=='分钟价'){
     opened.set(e.c,Math.min(opened.get(e.c)??Infinity,seconds(e.time)))
   }
   let previous,key;
   return (firsts,i,t)=>{
     let pattern='';
     for(let n=0;n<firsts.length;n++){
       const x=ordered[n],{r,limit}=x,at=r.bucket[i],price=r.p[i];
       const known=limit>0&&price>0&&at>=x.at&&at<=t&&at>=(i>Three.mid?46800:34200)&&
         (r.history||r.quality[i]===2);
       // At the first seal the opening price can still refer to the auction.
       // A conflicting print in that second cannot date a subsequent break.
       if(!known||price>limit+.0001||x.dated&&at===x.at&&!Three.eq(price,limit))pattern+='?';
       else if(!Three.eq(price,limit)){x.wasBroken=true;pattern+='b'}
       else pattern+=x.wasBroken||opened.get(r.code)<at?'r':'s'
     }
     // Most consecutive samples share a status. Keep earlier states immutable.
     if(pattern===key)return previous;
     key=pattern;
     const sealed=[],broken=[],resealed=[],unknown=[];
     firsts.forEach((f,n)=>{
       if(pattern[n]==='?')unknown.push(f);
       else if(pattern[n]==='b')broken.push(f);
       else{sealed.push(f);if(pattern[n]==='r')resealed.push(f)}
     });
     const known=sealed.length+broken.length;
     const allBroken=broken.length>0&&broken.length===firsts.length;
     // Require at least two confirmed breaks and half of *all* touches.
     // Unknowns must neither inflate that fraction nor clear a prior alarm.
     const triggered=broken.length>=2&&2*broken.length>=firsts.length;
     const warning=triggered||!!(previous?.warning&&unknown.length);
     let since=warning?previous?.since:null;
     if(warning&&!since){
       // The last cell is often still open. Date the crossing from the
       // necessary quotes, not a later poll from an unrelated symbol.
       const times=[];
       for(let n=0;n<firsts.length;n++)if(pattern[n]==='b')times.push(ordered[n].r.bucket[i]);
       times.sort((a,b)=>a-b);
       since=stamp(times[Math.max(2,Math.ceil(firsts.length/2))-1])
     }
     const reason=!warning?'':(triggered?'后排首板 '+broken.length+'/'+firsts.length+' 只炸开 · '+
       broken.map(f=>f.name).join('、'):'首板集体炸板未解除')+(unknown.length?' · '+unknown.length+' 只待核':'');
     previous={sealed,broken,resealed,unknown,allBroken,warning,since,reason,
       sealRate:known?100*sealed.length/known:null,breakRate:known?100*broken.length/known:null};
     return previous
   }
 }
 // A floor and three deep stocks must be observable at the same time.
 // Look between cell closes as well, without combining independent lows.
 function insideRisks(rows,limits,floorPrices,i,t){
   const start=Three.at(i)-2;
   let instants;
   for(const r of rows){
     const last=r.bucket[i];
     if(last>=start&&last<t&&(r.history||r.quality[i]===2))(instants??=new Set()).add(last);
     for(const [at] of r.extra?.get(i)?.points||[])if(at<t)(instants??=new Set()).add(at)
   }
   if(!instants)return;
   let spread,retreat;
   for(const at of [...instants].sort((a,b)=>a-b)){
     let valid=0,red=0,lead;
     const deep=[],sealed=[];
     for(const r of rows){
       const q=Three.observedAt(r,i,at);
       if(!q)continue;
       if(Three.eq(q.price,floorPrices.get(r.code)))sealed.push(r);
       if(!(r.base>0))continue;
       valid++;
       if(q.price<r.base)red++;
       if(q.price<=.95*r.base+1e-8){
         deep.push(r);
         if(Three.eq(q.price,limits.get(r.code)))lead??=r
       }
     }
     // A brief simultaneous seal is a historical event even when both
     // stocks reopen before the cell ends. The panel still uses the close.
     if(!spread&&sealed.length>=2){
       const hit=BoardScope.describeSpread(sealed,limits,i,at);
       if(hit)spread={at,hit}
     }
     if(!retreat&&lead&&deep.length>=3&&valid*3>=rows.length*2&&red*2>valid)
       retreat={at,lead,deep,count:valid};
     if(retreat&&spread)break
   }
   return {retreat,spread}
 }
 function scan(title,rows,cores,market,s,options){
   const ids=new Set(cores.map(r=>r.code)),states=[],events=[];
   const yesterday=!!(s.prevDay&&s.prevDay<s.day&&market.hasYesterday);
   const outside=BoardScope.external(title,rows,s,options?.excluded?.(title));
   const rear=rows.filter(r=>!ids.has(r.code)&&!market.memberships.get(r.code)?.[1]&&
     !(market.memberships.get(r.code)?.[0]?.boards>1));
   const candidates=yesterday?rear.map(r=>{
     const l=s.lines[r.code]||{},up=market.memberships.get(r.code)?.[0];
     const first=seconds(up?.at),observed=seconds(l.upSeenAt);
     const exact=!!up&&(!['本次股池','盘中采样'].includes(up.how)||r.raw.some(q=>seconds(q.time)===first&&Three.eq(q.price,up.limit)));
     return {r,at:Math.min(first,observed),from:seconds(l.highFrom),limit:l.up||up?.limit,dated:first<=observed&&exact,
       line:l,gaps:new Set((l.noHigh||[]).map(seconds)),verified:-Infinity}
   }):[];
   const ordered=candidates.filter(x=>Number.isFinite(x.at)).sort((a,b)=>a.at-b.at);
   const qualityAt=boardQuality(ordered,market);
   // A former leader can remain on the downside watch while playing no
   // part in selecting rebound leaders. Honour explicit manual exclusions.
   const monitors=cores.concat(rows.filter(r=>r.priority==='risk'&&r.core!==false&&!ids.has(r.code)));
   const track=monitors.map(r=>tracker(r,market,s));
   const limits=new Map(monitors.map(r=>[r.code,s.lines[r.code]?.down||market.memberships.get(r.code)?.[2]?.limit]));
   const floorPrices=new Map(rows.map(r=>[r.code,s.lines[r.code]?.down||market.memberships.get(r.code)?.[2]?.limit]));
   const policy=options?.read(title)||{},late=['range','fall'].includes(policy.stage);
   const prior=policy.lock?.day===s.day?policy.lock:null;
   let lock=null,retreat=null,clearAt=null;
   const firstTouch=new Map(),indirectTouches=new Set();
   for(const e of market.events)if(e.kind==='跌停'||e.kind==='再跌停'){
     if(!trading(seconds(e.time)))continue;
     const id=e.i+'/'+e.c;
     if(!firstTouch.has(id)||e.time<firstTouch.get(id)){
       firstTouch.set(id,e.time);
       if(e.observedOnly||e.source==='分钟价')indirectTouches.add(id);else indirectTouches.delete(id)
     }
   }
   let outsideSeen=[],absent=false,firsts=[],lastKey='',wasRisk=false,wasReturn=false,wasRelay=false;
   const coreStarts=new Map();
   let absentStart=null;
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
     while(outsideSeen.length<outside.length&&seconds(outside[outsideSeen.length].time)<=t)
       outsideSeen=outsideSeen.concat(outside[outsideSeen.length]);
     if(firsts.length||outsideSeen.length)absent=false;
     else if(t>=cutoff&&ready)absent=true;
     // A missing quote cannot clear an established warning or prove a
     // negative in the first place. Surface the last check in the UI.
     const lockBefore=lock;
     const indirect=c=>indirectTouches.has(i+'/'+c.code)||s.lines[c.code]?.downSeenAt&&!firstTouch.has(i+'/'+c.code)&&
       seconds(s.lines[c.code].downSeenAt)<=t&&(!i||seconds(s.lines[c.code].downSeenAt)>Three.at(i-1))&&!c.sealed;
     const touchAt=c=>firstTouch.get(i+'/'+c.code)||(indirect(c)?s.lines[c.code].downSeenAt:stamp(t));
     // Track each condition through a joint restriction. Releasing either
     // one must not move the surviving warning to the release time.
     if(!absent)absentStart=null;
     else absentStart??={time:stamp(t)};
     let floorStart=null;
     for(const c of checks){
       if(!c.risk){coreStarts.delete(c.code);continue}
       if(!coreStarts.has(c.code))coreStarts.set(c.code,{time:touchAt(c),code:c.code,observedOnly:!!indirect(c)});
       const start=coreStarts.get(c.code);
       if(!floorStart||start.time<floorStart.time)floorStart=start
     }
     if(!lock&&prior&&seconds(prior.time)<=t)lock=prior;
     // A late detail can date a saved observation to an earlier cell.
     // Keep the original stage even if the user has since changed it.
     if((!lock||lock===prior)&&prior?.observedOnly){
       const at=firstTouch.get(i+'/'+prior.code);
       if(at&&seconds(at)<=t&&at<=prior.time&&!indirectTouches.has(i+'/'+prior.code)){
         lock={...prior,time:at,observedOnly:false};
         options?.remember?.(title,lock)
       }
     }
     if(!lock&&late&&active.length){
       const hit=active.filter(c=>!states[i-1]?.checks.some(old=>old.code===c.code&&old.risk)||
         firstTouch.has(i+'/'+c.code)).sort((a,b)=>touchAt(a).localeCompare(touchAt(b)))[0];
       if(hit){
         lock={day:s.day,time:touchAt(hit),name:hit.name,code:hit.code,stage:policy.stage,
           observedOnly:!!indirect(hit)};
         options?.remember?.(title,lock)
       }
     }
     const level=lock?2:Number(active.length>0)+Number(absent);
     const previousRetreat=retreat;
     const earlier=active.length&&rows.length>=2?insideRisks(rows,limits,floorPrices,i,t):null;
     if(active.length||retreat){
       const inside=earlier?.retreat;
       if(inside){
         const {lead,deep,count,at}=inside;
         const reason=lead.name+'跌停 · '+deep.length+'/'+count+' 只深水（'+deep.map(r=>r.name).join('、')+'）';
         retreat={since:retreat?.since||stamp(at),focus:lead.code,reason,unknown:false};
         clearAt=null
       }
       const valid=rows.filter(r=>Three.recent(r,i,t));
       const deep=valid.filter(r=>r.v[i]<=-5+1e-8),red=valid.filter(r=>r.v[i]<0);
       const lead=active.find(c=>c.known&&c.sealed&&deep.some(r=>r.code===c.code));
       const enough=valid.length>=3&&valid.length*3>=rows.length*2;
       const hit=lead&&enough&&deep.length>=3&&red.length*2>valid.length;
       if(hit){
         const reason=lead.name+'跌停 · '+deep.length+'/'+valid.length+' 只深水（'+deep.map(r=>r.name).join('、')+'）';
         // Live snapshots carry exchange times. A later chart boundary or
         // an unrelated symbol must not move the alert's clock forward.
         const confirmed=Math.max(...valid.map(r=>r.history?t:r.bucket[i]));
         if(!inside)retreat={since:retreat?.since||stamp(confirmed),focus:lead.code,reason,unknown:false};
         clearAt=null
       }else if(retreat){
         const unknown=!enough||active.some(c=>!c.known)||valid.some(r=>!r.history&&r.quality[i]!==2)||
           valid.length<rows.length&&deep.length+rows.length-valid.length>=3&&!!active.length;
         if(unknown||i===Three.mid+1)clearAt=null;
         if(!unknown)clearAt??=t;
         if(clearAt!=null&&t-clearAt>=15)retreat=null;
         else retreat={...retreat,unknown}
       }
     }
     const spread=active.length?BoardScope.spread(rows,checks,floorPrices,i,t):null;
     const quality=qualityAt(firsts,i,t);
     const relay=quality.sealed.length>0&&!quality.unknown.length&&!quality.warning&&
       firsts.length>=2&&new Set(firsts.filter(x=>x.dated).map(x=>x.time)).size>=2;
     const fading=repaired.some(c=>c.known&&!c.above);
     // Passing the one-minute floor-repair rule does not imply that the
     // monitored stock has recovered above the deep-water threshold.
     const weakMonitor=monitors.find(r=>r.priority==='risk'&&Three.recent(r,i,t)&&r.v[i]<=-5+1e-8);
     const deepWatch=weakMonitor?{code:weakMonitor.code,name:weakMonitor.name,rate:weakMonitor.v[i]}:null;
     const returning=!retreat&&level===0&&allKnown&&relay&&repaired.length>0&&!fading;
     const label=lock?'周期禁做':level===2?'题材退潮':active.length?'核心跌停':absent?'后排无板':
       quality.allBroken?'后排全炸':quality.warning?'首板集体炸板':quality.unknown.length?'首板封板待核':
       returning?'回流观察':!allKnown?'核心待核':fading?'修复后回落':!firsts.length&&!outsideSeen.length&&!ready?'首板待核':
       relay?'首板接力':repaired.length?'核心修复':firsts.length||outsideSeen.length?'后排首板':'观察中';
     const names=active.map(c=>c.name).join('、');
     const reason=[lock&&(lock.stage==='range'?'高位震荡':'退潮期')+' · '+lock.time+(lock.observedOnly?' 观测到 ':' ')+lock.name+
       '触跌停'+(lock.observedOnly?'（首触时刻待核）':'')+'，当日禁做，下一交易日重评',
       names&&names+'跌停未修复',absent&&'后排未见首板'].filter(Boolean).join(' · ');
     const rule=level===2?'整组禁做':level?'仓位＜2成':'';
     const state={level,label,reason,rule,checks,absent,firsts,outside:outsideSeen,spread,quality,relay,returning,ready,covered,allKnown,lock,retreat,deepWatch};
     // Keep the trigger of a restriction separate from the chart cell.
     // Adding an affected stock later must not redate the restriction.
     if(level)state.riskStart=lock||(level===1?absentStart||floorStart:
       level===states[i-1]?.level?states[i-1].riskStart:null);
     states.push(state);
     const note=(kind,why,focus,time=t,extra)=>events.push({type:'cycle',slot:i,kind,time:stamp(time),theme:title,name:title,
       j:3,focus,level,reason:why,rule,source:title+' · '+why+(rule?' · '+rule:''),...extra});
     const spreadHit=earlier?.spread?.hit||spread;
     if(spreadHit&&!states[i-1]?.spread)
       note('跌停扩散',spreadHit.reason,spreadHit.focus,earlier?.spread?.at??t,{severity:4,affected:spreadHit.codes});
     if(quality.warning&&!states[i-1]?.quality.warning)
       note('首板集体炸板',quality.reason,quality.broken[0].code,seconds(quality.since),{severity:3});
     if(retreat&&!previousRetreat)note('集体退潮',retreat.reason,retreat.focus,seconds(retreat.since),{severity:4});
     if(lock&&!lockBefore)note('周期禁做',reason,lock.code,seconds(lock.time),{severity:4,observedOnly:!!lock.observedOnly});
     const key=active.map(c=>c.code).join('/')+'|'+absent;
     if(!lock&&level&&lastKey!==key&&(!wasRisk||level>states[i-1].level||active.some(c=>!states[i-1].checks.some(x=>x.code===c.code&&x.risk)))){
       const fresh=active.filter(c=>!states[i-1]?.checks.some(x=>x.code===c.code&&x.risk))
         .sort((a,b)=>touchAt(a).localeCompare(touchAt(b)))[0];
       const trigger=fresh&&(!absent||states[i-1]?.absent)?fresh:null;
       const observedOnly=!!(trigger&&indirect(trigger));
       const time=trigger?seconds(touchAt(trigger)):t;
       state.riskStart??={time:stamp(time),code:trigger?.code,observedOnly};
       note(label,reason+(observedOnly?' · 首触时刻待核':''),(fresh||active[0])?.code,time,{observedOnly})
     }else if(!level){
       if(returning&&!wasReturn)note('回流观察','核心撬板修复 · 组内后排首板接力',repaired[0].code);
       else if(wasRisk&&repaired.length&&states[i-1].checks.some(c=>c.risk))
         note('核心修复',repaired.map(c=>c.name).join('、')+'脱离跌停至少 1 个百分点满 60 秒',repaired[0].code);
       else if(relay&&!wasRelay&&!fading)note('首板接力','后排首板 '+quality.sealed.length+'/'+firsts.length+' 只在封',quality.sealed.at(-1).code);
       else if(!count&&quality.sealed.includes(firsts[0]))note('后排首板',firsts[0].name+' 组内首板'+(firsts[0].dated?'':' · 首次观测'),firsts[0].code,seconds(firsts[0].time))
     }
     lastKey=key;wasRisk=level>0;
     if(!quality.unknown.length||quality.warning)wasRelay=relay;
     if(returning||level||quality.warning||quality.allBroken)wasReturn=returning
   }
   return {states,events,cores,monitors,rear,yesterday,policy}
 }
 function compile(market,s,flows,clock,end,options){
   const groups=new Map(),events=[];
   for(const [title,sets] of market.groups){
     const g=scan(title,sets[3],flows.groups.get(title).cores,market,s,options);
     for(const e of g.events){e.i=Math.min(end,clock.index(e.time,true));events.push(e)}
     groups.set(title,g)
   }
   const state=(title,i)=>groups.get(title)?.states[i===end?market.end:Three.index(clock.times[i])];
   return {groups,events,state,latest:market.latest,native:{groups,state:(title,i)=>groups.get(title)?.states[i]}}
 }
 return {compile,scan,tracker,cutoff,trading}
})();
