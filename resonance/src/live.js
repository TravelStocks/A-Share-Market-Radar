/* One browser tab samples public pools and quotes. No request is a trade. */
// Only accepted, dated level-one quotes can describe the queue. Trades
// alone cannot populate it. Null = missing book, -1 = observed off limit.
function recordSeal(line,q){
 const t=q.time;
 if(!q.up||t<'09:30:00'||t>'11:30:00'&&t<'13:00:00')return;
 const sealed=Model.eq(q.price,q.up),last=line.sealBook?.at(-1);
 // A verified lower-limit quote has no depth. It does prove the
 // previous upper-limit queue stopped before the next reseal.
 if(q.backup&&(sealed||!Model.eq(q.price,q.down)))return;
 if(!sealed&&(!last||last[1]===-1))return;
 const valid=Model.eq(q.bid,q.up)&&Number.isSafeInteger(q.bidLots)&&q.bidLots>0&&
   q.ask===0&&q.askLots===0&&(t<'14:57:00'||t>='15:00:00');
 const qty=!sealed?-1:valid?q.bidLots:null;
 if(qty===null&&!last)return;
 const rows=line.sealBook??=[];
 if(last&&last[0]>t)return;
 if(last?.[0]===t){
   // Repeated packets are not independent observations.
   if(qty!==null)last[1]=qty;
   return
 }
 if(last&&qty===null&&last[1]===null)return;
 rows.push([t,qty])
}
function marketStream(seed,show,info,signal,onSample,onRecoveredFloor,onTurn){
 const {clock,idx,index,times,eq}=Model;
 let s=seed,network=false,busy=false,timer=0,slow=0,yTry=0,quoteTime='',progress=0,failures=[],paused=false;
 const pending=new Set(),lastFetch=new Map(),preferred=new Set(),tradeFetch=new Map();
 let loadingTrades=false,storageFull=false,archiveError=false,started=false,watchDirty=false;
 const quoteInterval=Three.step*1000;
 const lane=()=>({reading:null,timer:0,errors:[],codes:new Set(),day:'',quick:0,retryAfter:0,retryUntil:0,
   nearClock:new Map(),adjustAfter:0,edge:null,teamClock:new Map(),teamAfter:0,teamStep:false});
 const priority=lane(),following=lane(),marketLane=lane(),lanes=[priority,following,marketLane];
 let nextBatchAfter=0;
 let lastPoll=0,epoch=0,watched=new Map(),urgent=new Set(),sampleErrorUntil=0;
 let protectedDay='',protectedCodes=[],coreCodes=[],inspectDay='',inspectCodes=[];
 let monitorSets=[],priorityCores=new Set(),reviewFocus=false;
 let breadthGroups=[];
 const checkedBreadth=new WeakMap();
 const key='theme-radar.session.3';
 try{
   const tmp=JSON.parse(localStorage.getItem(key));
   if(tmp&&tmp.day>=seed.day&&tmp.day<=clock().day&&Array.isArray(tmp.up)&&tmp.lines&&tmp.stamp){
     for(const l of Object.values(tmp.lines))if(l.tail3){
       const [offset,prices,delays]=l.tail3;
       l.frames3=Array(offset).concat(prices);l.delays3=Array(offset).concat(delays);
       delete l.tail3
     }
     s=tmp
   }
 }catch{}
 function keepDay(){
   if(typeof localArchive!=='undefined')localArchive.save(s).then(ok=>{archiveError=!ok})
 }
 const elapsed=()=>typeof performance!=='undefined'?performance.now():Date.now();
 let paintJob,paintAt=0,paintPending=0,probeUntil=0;
 function schedule(priorityQuote=false,ready=false){
   // Pull a pending market redraw forward for the priority batch. Never
   // defer an already scheduled paint when more providers answer.
   const now=elapsed(),delay=ready?0:priorityQuote?48:160,target=now+delay;
   // A browser clock jump or suspended timer must not strand a pending
   // quote. Replace an overdue callback immediately, keeping paint guards.
   const overdue=paintJob&&now-paintAt>400;
   if(paused||paintJob&&!overdue&&paintAt<=target)return;
   clearTimeout(paintJob);paintAt=target;
   const draw=()=>{
     // Give an urgent line two frames before a full-day chart rebuild.
     // Bound this wait even in throttled or minimized windows.
     const at=elapsed();
     if(at<paintPending||at<priority.retryUntil||at<following.retryUntil||probing.size&&at<probeUntil){
       paintJob=setTimeout(draw,16);return
     }
     paintJob=0;if(!paused)show(s)
   };
   paintJob=setTimeout(draw,overdue?0:delay)
 }
 // A full day can exceed localStorage quotas. The IndexedDB archive holds
 // the full grid. Keep over two minutes in the synchronous startup cache
 // to bridge the archive's one-minute checkpoints, including a hard reload.
 function startupSnapshot(){
   if(typeof localArchive==='undefined'||archiveError)return s;
   const lines={};
   for(const [c,line] of Object.entries(s.lines)){
     if(!line.frames3){lines[c]=line;continue}
     const {frames3,delays3,...rest}=line,start=Math.max(0,frames3.length-44);
     if(rest.sealBook)rest.sealBook=rest.sealBook.slice(-50);
     if(rest.extra3)rest.extra3=rest.extra3.filter(([t])=>Three.index(t,true)>=start);
     lines[c]={...rest,tail3:[start,frames3.slice(start),delays3.slice(start)]}
   }
   return {...s,lines}
 }
 async function restoreFrames(current){
   if(typeof localArchive==='undefined'||!Object.values(current.lines).some(l=>l.frames3?.length))return;
   const old=await localArchive.read(current.day);
   if(!old||s!==current||old.day!==s.day)return;
   for(const [c,l] of Object.entries(current.lines)){
     const prev=old.lines[c];
     if(!prev?.frames3||!eq(prev.base,l.base))continue;
     const merged=localArchive.mergeLine(prev,l);
     l.frames3=merged.frames3;l.delays3=merged.delays3;l.extra3=merged.extra3;
     if(merged.sealBook)l.sealBook=merged.sealBook
   }
   schedule()
 }
 restoreFrames(s).then(keepDay);
 // Quotes for the review roster, overflow and market often arrive in
 // the same frame. Write the small synchronous cache once per burst.
 // The first deadline is fixed; later arrivals cannot postpone it.
 let pendingWrite=0;
 function flushStartup(){
   if(!pendingWrite)return;
   clearTimeout(pendingWrite);pendingWrite=0;
   try{localStorage.setItem(key,JSON.stringify(startupSnapshot()));storageFull=false}catch{storageFull=true}
 }
 function save(){
   keepDay();
   if(!pendingWrite)pendingWrite=setTimeout(flushStartup,125);
   if(!started||paused||globalThis.document?.hidden)flushStartup()
 }
 globalThis.addEventListener?.('pagehide',flushStartup);
 globalThis.document?.addEventListener?.('visibilitychange',()=>{if(document.hidden)flushStartup()});
 function tickStatus(){
   const notes=[...new Set([...failures,...lanes.flatMap(group=>group.errors)])];
   if(storageFull)notes.push('浏览器缓存空间不足');
   if(archiveError)notes.push('本机历史保存失败，请检查存储权限或可用空间');
   if(sampleErrorUntil>Date.now())notes.push('即时信号处理异常，核对分时和风控栏');
   info({network,busy,failures:notes,quoteTime,progress,paused,checked:lastPoll||slow})
 }
 const marketCodes=()=>new Set([...s.up,...s.down,...s.yest].map(x=>x.code));
 const codes=()=>[...new Set([...marketCodes(),...watched.keys()])];
 const wanted=c=>watched.has(c)||marketCodes().has(c);
 // Check concepts for the whole closing roster, including names absent from today's
 // event feeds. Do not block the first paint or apply today's concepts to older dates.
 let nextConceptCheck=0;
 function enrichYesterday(){
   if(paused||!Feeds.labels||s.day!==clock().day||!s.yest.length||Date.now()<nextConceptCheck)return;
   const current=s,id=epoch;
   nextConceptCheck=Date.now()+1800000;
   Feeds.labels(s.yest.map(r=>r.code),s.day).then(tags=>{
     if(current!==s)return;
     if(paused||epoch!==id){nextConceptCheck=0;return}
     let changed=false;
     for(const row of current.yest){
       const names=tags.get(row.code)||[];
       if(!names.length)nextConceptCheck=Math.min(nextConceptCheck,Date.now()+180000);
       const prior=row.concepts||[],all=[...new Set([...prior,...names])];
       if(all.length!==prior.length){row.concepts=all;changed=true}
     }
     if(changed){save();schedule()}
   }).catch(()=>{if(current===s)nextConceptCheck=paused||epoch!==id?0:Date.now()+180000})
 }
 function stateChange(row,j,hit,at,was,price){
   if(typeof hit!=='boolean')return;
   row.liveState=hit;row.unknown=false;
   if(was===hit||was==null||!at||!clock().active||s.day!==clock().day)return;
   const event={c:row.code,name:row.name,j,time:at,price,kind:j===0?(hit?'回封':'炸板'):(hit?'再跌停':'撬板')};
   s.log??=[];
   if(!s.log.some(e=>e.time===at&&e.c===event.c&&e.kind===event.kind)){
     s.log.push(event);
     signal(event);
   }
 }
 function mergePool(existing,rows,j,now,alert){
   const by=new Map(existing.map(r=>[r.code,r]));
   for(const r of rows||[]){
     const old=by.get(r.code);
     const obj={...old,...r,first:old?.first&&(!r.first||old.first<r.first)?old.first:r.first,observed:old?.observed||now,
      tags:!r.tags?.length||r.industryOnly&&old?.tags?.length||j===2&&old?.tags?.length>r.tags.length?old?.tags||[]:r.tags};
     // A transient industry-only fallback must not erase a confirmed
     // same-day classification or attach it to a different stock.
     if(j===0&&r.industryOnly&&old?.source==='短线侠'&&!old.industryOnly&&
        old.poolDay===s.day&&r.poolDay===s.day&&old.name===r.name){
       Object.assign(obj,{boardProof:{day:s.day,tags:old.tags,plate:old.plate,first:old.first}})
     }
     if(j===2){obj.opened=false;obj.unknown=false}
     if(!old&&j===0&&r.sealed===false&&clock().active&&s.day===clock().day)obj.firstOpen=now;
     if(!old&&alert){
       const at=(j===0?r.first:r.last)||now;
       // A late first sighting of a broken board does not date the break.
       if(j!==0||r.sealed!==false)signal({kind:j===0?'涨停':'跌停',name:r.name,c:r.code,time:at,j,price:r.limit});
       else if(Model.toSec(now)-Model.toSec(at)<=60)
         signal({kind:'炸板',name:r.name,c:r.code,time:now,j,price:r.price})
     }
     by.set(r.code,obj)
   }
   return [...by.values()]
 }
 // One price per 3-second close. The delay identifies the actual quote time
 // and prevents an older batch from overwriting a newer tick in the same slot.
 function sampleFrame(l,t,price,edges){
   if(t<'09:30:00'||t>'11:30:00'&&t<'13:00:00'||t>='15:00:00'||!(price>0))return;
   const i=Three.index(t,true),age=Three.at(i)-Three.toSec(t);
   if(age<0||age>=Three.step)return;
   l.frames3??=[];l.delays3??=[];
   // A detail lookup may supply a peak and a dip without crossing any
   // fixed price band. Preserve the earlier second before the cell closes.
   if(edges&&l.frames3[i]>0&&l.delays3[i]!==age){
     const old=Three.hms(Three.at(i)-(l.delays3[i]||0));
     if(t<old)edges.set(t,price);
     else edges.set(old,l.frames3[i])
   }
   if(l.frames3[i]==null||l.delays3[i]>=age){l.frames3[i]=price;l.delays3[i]=age}
   if(!s.asof||t>s.asof)s.asof=t
 }
 // Preserve the actual seconds, even if multiple prints close in a single
 // grid cell. Colliding prices without a unique second cannot date a turn.
 function prints(l,points,from,to,inclusive=false){
   const byTime=new Map();
   for(const [t,v] of points){
     if(typeof t!=='string'||t<=from||t>to||!inclusive&&t===to||Three.hms(Three.toSec(t))!==t||
       t<'09:30:00'||t>'11:30:00'&&t<'13:00:00'||t>'14:57:00'||
       !Number.isFinite(v)||v<=0||l.up&&v>l.up||l.down&&v<l.down)continue;
     if(byTime.has(t)&&byTime.get(t)!==v)byTime.set(t,null);else byTime.set(t,v)
   }
   return [...byTime].filter(([,v])=>v>0).sort(([a],[b])=>a.localeCompare(b))
 }
 function recovered(c,hit,to,proof){
   if(!onRecoveredFloor)return;
   try{if(onRecoveredFloor(s,c,hit,to,proof)===true)waitForPaint()}catch(e){
     sampleErrorUntil=Date.now()+15000;console.warn('补查跌停提示失败',e)
   }
 }
 function mergeGap(c,l,from,to,points,received,{near=false,impulse,inclusive=false,edgesOnly=false,snapshot=false,notifyAt=to}={}){
   const ticks=prints(l,points,from,to,inclusive);
   // The extra near-limit probe may interrupt a repair but must not
   // manufacture bullish continuity when there is no adverse print.
   if(!ticks.length)return false;
   if(impulse){
     let peak=impulse.prev;
     const adverse=[...ticks.map(([,v])=>v),impulse.next].some(price=>{
       peak=Math.max(peak,price);
       return peak-price>=.02-1e-8&&price<=peak*.992+1e-8
     });
     // A turn may cross a threshold measured from an earlier peak.
     // During a group hold even a monotone move can transfer leadership
     // before or after another symbol moves. Keep its actual timestamp.
     const turn=ticks.some(([,v])=>v<Math.min(impulse.prev,impulse.next)||v>Math.max(impulse.prev,impulse.next));
     if(!adverse&&!turn&&!(impulse.wave&&ticks.some(([,v])=>!eq(v,impulse.prev))))return false
   }else if(near&&!ticks.some(([,v])=>(v-l.down)*100<l.base-1e-7))return false;
   const edges=new Map(l.recentEdges||[]),extra=l.extra3&&new Map(l.extra3),filled=[];
   let hit;
   for(const [t,v] of ticks){
     if(extra?.has(t))continue;
     const i=Three.index(t,true);
     const stored=l.frames3?.[i]>0&&Three.at(i)-(l.delays3?.[i]||0)===Three.toSec(t);
     if(stored||edges.has(t)){
       // A slow background scan can have saved the same floor before
       // the enclosing quote arrived. Confirm it once at that boundary.
       if(!edgesOnly&&eq(v,l.down)&&(!stored||eq(l.frames3[i],v))&&(!edges.has(t)||eq(edges.get(t),v)))hit??=t;
       continue
     }
     // Keep the enclosing snapshots intact. A different print inside
     // either endpoint cell is still evidence on the event timeline.
     if(!near&&!edgesOnly&&i>Three.index(from,true)&&i<Three.index(to,true))sampleFrame(l,t,v);
     edges.set(t,v);filled.push(t);
     if(eq(v,l.down))hit??=t
   }
   if(hit&&!filled.includes(hit))filled.push(hit);
   if(!filled.length)return false;
   l.recentEdges=[...edges].sort(([a],[b])=>a.localeCompare(b));
   const prior=l.repair?.received===received?l.repair.times:[];
   l.repair={times:[...new Set([...prior,...filled])],received};
   receipt(l,received,filled);
   schedule(true);
   if(hit)recovered(c,hit,notifyAt,snapshot?{snapshot:true,received}:undefined);
    else if(impulse&&onTurn){
      // Use only the prints accepted above, never a rejected same-second
      // conflict or an undated high/low. The latest snapshot stays intact.
      const path=ticks.filter(([t])=>filled.includes(t));
      if(path.length&&onTurn(s,c,from,notifyAt,impulse.prev,path,received))waitForPaint()
    }
   return true
 }
 // Transport completion is not proof. Keep only unresolved intervals from
 // the 9 s hold and the 20 s live alert window. A later recent page can
 // repair several of them, but never a quote newer than its own boundary.
 const gaps=new Map();
 // Local timing evidence is separate from both prices and eligibility.
 // Never restore a receipt from a prior tab, or let an HTTP completion
 // alone advance the exchange clock. Only accepted prints and proved
 // intervals are recorded. Keep enough for the 20 s live alert window.
 let receipts=new WeakMap();
 function receipt(l,received,times,gap){
   let history=receipts.get(l);
   if(!history)receipts.set(l,history=[]);
   const last=history.at(-1);
   if(!gap&&last?.times&&last.received===received){
     for(const time of times)last.times.add(time);
     return
   }
   history.push(gap?{received,from:gap.from,to:gap.to,prev:gap.prev,next:gap.next}:{received,times:new Set(times)});
   while(history.length>32||received-history[0].received>30000)history.shift()
 }
 function evidence(time,kind,codes,cores,observed){
   let at=0;
   for(const c of codes)for(const page of receipts.get(s.lines[c])||[]){
     if(page.times?.has(observed?.get(c)?.time||time)||kind==='强回流'&&page.from<time&&cores?.some(r=>r.code===c)&&
       Three.toSec(time)-Three.toSec(page.to)<9)
       at=Math.max(at,page.received)
   }
   return at
 }
 function trackGap(c,l,prev,next){
   const from=prev?.time,to=next?.time;
   if(!from||!to)return;
   const span=Three.toSec(to)-Three.toSec(from);
   if(span<2||span>12||
      from<'09:30:00'||from<'13:00:00'&&to>'11:30:00'||to>'14:57:00')return;
   if(!gaps.has(c))gaps.set(c,[]);
   gaps.get(c).push({l,from,to,prev:prev.price,next:next.price,wave:true,extremes:changedExtremes(prev,next)})
 }
 // A new session extreme beyond both endpoints needs a dated print.
 // It cannot by itself locate the turn or establish a floor.
 function changedExtremes(prev,next){
   const out=[];
   if(next.low<prev.low&&next.low<next.price&&next.low<prev.price)out.push(next.low);
   if(next.high>prev.high&&next.high>next.price&&next.high>prev.price)out.push(next.high);
   return out
 }
 function conflicts(l,t,p){
   const i=Three.index(t,true);
   return p==null||[l.recentEdges,l.extra3].some(rows=>rows?.some(([at,v])=>at===t&&!eq(v,p)))||
     l.frames3?.[i]>0&&Three.at(i)-(l.delays3?.[i]||0)===Three.toSec(t)&&!eq(l.frames3[i],p)
 }
 function recorded(l,t){
   const i=Three.index(t,true);
   return l.frames3?.[i]>0&&Three.at(i)-(l.delays3?.[i]||0)===Three.toSec(t)||
     [l.recentEdges,l.extra3].some(rows=>rows?.some(([time])=>time===t))
 }
 // A later page may disclose a sell-off inside an interval that a
 // previous page had already closed. Only a bracketed, non-conflicting
 // print can add a risk. A disputed price cannot release the old hold.
 function recheckIntervals(c,l,reply,received){
   const history=receipts.get(l),q=Three.observedTick(l);
   if(!history||!q||!reply.complete||!Number.isInteger(reply.count)||reply.count>100||
      !reply.points.length||reply.points.length>reply.count)return;
   const now=clock().time,cut=Three.toSec(now)-15;
   const prior=history.filter(p=>p.from&&p.to<=q.time&&Three.toSec(p.to)>=cut);
   if(!prior.length)return;
   const map=new Map();
   let last='';
   for(const [t,v] of reply.points){
     if(t<last||t>now||Three.hms(Three.toSec(t))!==t||!Number.isFinite(v)||v<=0||
        v<l.down||l.up&&v>l.up)return;
     map.set(t,map.has(t)&&!eq(map.get(t),v)?null:v);last=t
   }
   for(const p of prior){
     const {from,to,prev,next}=p;
     let conflict=false,added=false;
     for(const [t,v] of map)if(t>=from&&t<=to){
       if(v==null||t===from&&!eq(prev,v)||t===to&&!eq(next,v)||conflicts(l,t,v))conflict=true;
       else if(t>from&&t<to&&!recorded(l,t)&&(v<Math.min(prev,next)||v>Math.max(prev,next)))added=true
     }
     if(!added&&!conflict)continue;
     if(!p.disputed){p.disputed=true;schedule(true)}
     if(added&&!conflict&&eq(map.get(from),prev)&&eq(map.get(to),next))
       mergeGap(c,l,from,to,reply.points,received,{near:true,impulse:{prev,next,wave:true},notifyAt:q.time})
   }
 }
 // Close only a lagging stock's own cell, never a future one. The
 // previous minute's dated closes may also resolve a misaligned base.
 function alignCell(c,l,source,from,to,reply,received){
   if(l.tick!==source||source?.time!==from||reply.complete!==true||!Number.isInteger(reply.count)||reply.count>100||
      reply.points.length>reply.count||reply.count===100&&reply.points[0]?.[0]>from)return false;
   const end=Three.toSec(to),last=Three.toSec(from),now=clock().time;
   if(end<=last||end-last>=Three.step||end!==Three.at(Three.index(from,true))||to>now)return false;
   const start=Math.max(end-60,end>=46800?46800:34200),map=new Map();
   let oldConflict=false;
   for(const [t,p] of reply.points){
     if(t>now||!Number.isFinite(p)||p<=0||l.up&&p>l.up||l.down&&p<l.down||
        Three.hms(Three.toSec(t))!==t)return false;
     if(t>to||Three.toSec(t)<start)continue;
     if(map.has(t)&&!eq(map.get(t),p)||conflicts(l,t,p)){
       if(t>=from)return false;
       oldConflict=true
     }
     map.set(t,p)
   }
   if(map.has(from)&&!eq(map.get(from),source.price))return false;
   // A dated adverse execution stands on its own. An unrelated earlier
   // collision cannot hide a new floor. A missing close cannot delay
   // an actual drop by an extra poll or lend it a later timestamp.
   const [at,price]=[...map].findLast(([t])=>t>from)||[];
   const adverse=price>0&&(eq(price,l.down)||
     source.price-price>=.02-1e-8&&price<=source.price*.992+1e-8);
   if(oldConflict&&!adverse)return false;
   const until=at===to||adverse?at:from;
   // Keep the path between observed snapshots, including changes that
   // reverse before the next grid close. Never overwrite a stored quote
   // or advance the clock beyond the last witnessed price.
   let bound=last;
   for(let i=Three.index(from,true)-1;!oldConflict&&i>=0&&Three.at(i)>=start;i--){
     if(!(l.frames3?.[i]>0))break;
     bound=Three.at(i)-(l.delays3?.[i]||0)
   }
   const merged=mergeGap(c,l,Three.hms(bound),until,[...map],received,
     {inclusive:true,edgesOnly:true});
   // A newly recovered peak can explain a fall on the already stored
   // tick across a cell boundary. Its own execution must corroborate it.
   if(merged&&map.has(from)&&l.repair.times.some(t=>t<from&&last-Three.toSec(t)<=Three.step&&
       map.get(t)>source.price)&&!l.repair.times.includes(from)){
     l.repair.times.push(from);
     receipt(l,received,[from])
   }
   let previous;
   for(const [t,p] of map){
     const i=Three.index(t,true);
     const at=Three.toSec(t),prior=previous;
     previous={at,p};
     if(oldConflict||Three.at(i)!==at||!(l.frames3?.[i]>0))continue;
     // The in-between quote repeated the prior execution. Keep it
     // visible, with proof that no fresh trade set a new low or peak.
     if(prior&&at-prior.at===Three.step&&prior.p!==p)
       (l.flatQuotes??={})[t]=[prior.p,p];
   }
   if(until===from)return merged;
   publishClose(c,l,source,until,price,received);
   return true
 }
 function publishClose(c,l,source,to,price,received,firstTouch,poolSeal=false){
   // Keep the independent seal visible to linked plans when a peer
   // already advanced the chart. It is not a verified trade page.
   if(poolSeal)l.repair={times:[to],received};
   else receipt(l,received,[to]);
   Object.defineProperty(l,'confirmedPrint',{value:{source,time:to,price},configurable:true});
   if(!s.asof||s.asof<to)s.asof=to;
   if(eq(price,l.down)&&source.price>l.down){
     l.downSeenAt??=firstTouch||to;
     const q={time:to,price,prev:l.base,down:l.down,up:l.up,low:price};
     if(poolSeal)q.poolSeal=true;
     const row=s.down.find(r=>r.code===c)||s.yest.find(r=>r.code===c)||watched.get(c);
     recordLimit(c,l,firstTouch?{...q,time:firstTouch}:q,row,2,new Map(s.down.map(r=>[r.code,r])),
       {isMarket:marketCodes().has(c),isRecent:true,prior:boardState(),active:true});
     if(onSample?.(s,c,q,firstTouch,received)===true)waitForPaint()
   }
   schedule(true)
 }
 function verifyPage(c,l,to,reply,received,through=to,source){
   const {points,count=points.length,complete=true}=reply;
   const queue=gaps.get(c);
   if(!queue||!points.length||count>100||count<points.length)return false;
   // A later-only page and a cached left endpoint both leave the gap
   // unknown. Unchanged prices need an execution or a continuous page
   // bracketing the quiet interval.
   const now=clock().time,byTime=new Map();
   for(const [t,v] of points){
     if(typeof t!=='string'||Three.hms(Three.toSec(t))!==t||t>now||
        !Number.isFinite(v)||v<=0||l.up&&v>l.up||l.down&&v<l.down)return false;
     byTime.set(t,byTime.has(t)&&byTime.get(t)!==v?null:v)
   }
   const [last,price]=points.at(-1);
   let changed=false;
   if(through>to&&reply.count!=null&&source===l.tick){
     const trade=points.findLast(([t])=>t>to&&t<=through);
     if(trade&&(eq(trade[1],l.down)||trade[1]<source.price&&trade[0]<through)&&
        alignCell(c,l,source,to,through,reply,received)){
       through=to;
       changed=true
     }
   }
   for(const gap of [...queue]){
     if(gap.l!==l||gap.to>to)continue;
     // The caller has already processed the current interval. Repair
     // earlier intervals too before releasing their held confirmations.
     if(gap.to<to&&mergeGap(c,l,gap.from,gap.to,points,received,{near:true,impulse:gap}))changed=true;
     if(!complete||count===100&&points[0][0]>gap.from)continue;
      if(gap.extremes?.some(v=>!points.some(([t,p])=>t>gap.from&&t<gap.to&&eq(p,v))))continue;
     if(last<gap.to&&(last<=gap.from||Three.toSec(gap.to)-Three.toSec(last)>Three.step||
        !eq(gap.prev,gap.next)||!eq(price,gap.next)))continue;
     const close=points.findLast(([t])=>t<=gap.to&&t>gap.from);
     if(!close&&!(last>gap.to&&eq(gap.prev,gap.next)&&
        eq(points.findLast(([t])=>t<=gap.from)?.[1],gap.prev)))continue;
     if(close&&!eq(close[1],gap.next)||
        byTime.has(gap.from)&&!eq(byTime.get(gap.from),gap.prev)||
        byTime.has(gap.to)&&!eq(byTime.get(gap.to),gap.next)||
        [...byTime].some(([t,p])=>t>gap.from&&t<gap.to&&p==null))continue;
     // Only this poll's verified page can finish its own 3 s cell. A
     // repeated price counts only when there is a new, dated execution.
     // Keep the snapshot (and the next poll's gap boundaries) intact.
     if(through>to&&gap.to===to&&l.tick===source&&source?.time===to&&
        eq(source.price,gap.next)&&byTime.get(through)>0){
       if([...byTime].some(([t,p])=>t>to&&t<=through&&conflicts(l,t,p)))continue;
       if(reply.count!=null){
         if(!alignCell(c,l,source,to,through,reply,received))continue
       }else{
         mergeGap(c,l,to,through,points,received,{inclusive:true});
         publishClose(c,l,source,through,byTime.get(through),received)
       }
       changed=true
     }
     receipt(l,received,null,gap);
     queue.splice(queue.indexOf(gap),1);
     if(gap.awaited)schedule(true)
   }
   if(!queue.length)gaps.delete(c);
   return changed
 }
 // After an extended outage a complete recent page can still prove a
 // local sell-off. Start at a real trade in the fresh tail, never at the
 // pre-outage quote. Do not fill the gap or release a group confirmation.
 function recoverTail(c,l,anchor,close,reply,received){
   const n=clock(),frozen=!close,owner=frozen?Three.observedTick(l):l.tick;
   const to=close?.time||reply.points.at(-1)?.[0];
   if(!to||!n.active||n.day!==s.day||protectedDay!==n.day||!watched.has(c)||
      !protectedCodes.includes(c)&&!coreCodes.includes(c)||s.lines[c]!==l||
      !owner||owner.time!==(close||anchor).time||!eq(owner.price,(close||anchor).price)||
      anchor.time<'09:30:00'||anchor.time<'13:00:00'&&n.time>'11:30:00'||n.time>'14:57:00'||
      to>n.time||Three.toSec(n.time)-Three.toSec(to)>5||
      reply.complete!==true||!Number.isInteger(reply.count)||reply.count>100||
      !reply.points.length||reply.points.length>reply.count)return;
   const cut=Three.toSec(to)-12,tail=[];
   let prior=anchor.time,price=anchor.price;
   for(const [t,p] of reply.points){
     if(t<anchor.time)continue;
     if(t<prior||t>n.time||Three.hms(Three.toSec(t))!==t||!Number.isFinite(p)||p<=0||
        p<l.down||l.up&&p>l.up||t===prior&&!eq(price,p)||conflicts(l,t,p))return;
     if(t>to||t===prior)continue;
     if(Three.toSec(t)>=cut){
       if(close&&(p<close.low||p>close.high))return;
       if(Three.toSec(t)-Three.toSec(prior)>4)tail.length=0;
       tail.push([t,p])
     }
     prior=t;price=p
   }
   if(prior!==to||close&&!eq(price,close.price)||tail.length<2)return;
   // An actual floor needs no preceding peak. Other drops need both
   // sides of the move. A quiet or rising page cannot refresh a quote.
   const floor=tail.find(([t,p])=>t<to&&eq(p,l.down));
   const adverse=tail.some(([t,p],i)=>{
     if(!i||p>=price||recorded(l,t))return false;
     const a=tail[i-1][1];
     return a-p>=.02-1e-8&&p<=a*.992+1e-8||a>l.base*.95&&p<=l.base*.95+1e-8||
       l.down>0&&a-l.down>l.base*.01+1e-8&&p-l.down<=l.base*.01+1e-8
   });
   if(floor?frozen||recorded(l,floor[0]):!adverse)return;
   if(!mergeGap(c,l,anchor.time,to,tail,received,{edgesOnly:true,inclusive:frozen}))return;
   if(frozen&&(!s.asof||s.asof<to))s.asof=to;
   if(!floor&&onTurn){
     const [[start,base],...path]=tail;
     if(onTurn(s,c,start,to,base,path,received,frozen?price:undefined,
       frozen?anchor:undefined))waitForPaint()
   }
   return true
 }
 // A failed replacement must not hide a dated floor. Only a complete,
 // non-conflicting trade page can stand alone, and only for downside
 // evidence. Never move the HTTP quote or resolve a bullish hold here.
 function rescueRisk({c,l,from,price,trades,received,until}){
   const source=l.tick,observed=Three.observedTick(l),now=clock();
   if(!now.active||now.time<until||!watched.has(c)||s.lines[c]!==l||l.time!==from||
      source?.time!==from||!eq(source.price,price)||
      !(l.down>0&&price>l.down)||trades.complete!==true||!Number.isInteger(trades.count)||
      trades.count>100||!trades.points.length||trades.points.length>trades.count)return;
   // A previous rescue can precede a second, more severe move. Start
   // at the last proved print, while keeping the raw quote as owner.
   if(observed!==source){
     if(!(observed.price>l.down)||observed.time>=until)return;
     from=observed.time;price=observed.price
   }
   let last=from,prev=price,hit;
   const path=new Map();
   for(const [t,v] of trades.points){
     if(t<from)continue;
     if(t<last||t>until||t>'14:57:00'||from<'13:00:00'&&t>'11:30:00'||
        Three.hms(Three.toSec(t))!==t||!Number.isFinite(v)||v<l.down||l.up&&v>l.up||
        t===last&&!eq(v,prev)||conflicts(l,t,v))return;
     if(t===from)continue;
     if(eq(v,l.down)&&prev>l.down)hit??=t;
     path.set(t,v);last=t;prev=v
   }
   const span=Three.toSec(last)-Three.toSec(from);
   if(span<=0||Three.toSec(now.time)-Three.toSec(last)>5)return;
   if(span>12){
     // A complete page may contain fresh adverse executions even when
     // the prior snapshot has long expired. Retain only the fresh tail,
     // never infer the speed, continuity or first touch across an outage.
     if(protectedDay!==now.day||!protectedCodes.includes(c)&&!coreCodes.includes(c)||
        from<'09:30:00'||now.time>'14:57:00'||from<'13:00:00'&&now.time>'11:30:00')return;
     hit=undefined;
     for(const [time,v] of path){
       if(Three.toSec(now.time)-Three.toSec(time)>5)path.delete(time);
       else if(eq(v,l.down))hit??=time
     }
   }
   // A decline has to be present in the actual prints. Never convert
   // missing data or an older daily low into a new adverse execution.
   const falling=prev<price&&(price>l.base*.95&&prev<=l.base*.95+1e-8||
     price-l.down>l.base*.01+1e-8&&prev-l.down<=l.base*.01+1e-8||
     span<=4&&price-prev>=.02-1e-8&&prev<=price*.992+1e-8);
   const turn=span>12&&!hit&&recoverTail(c,l,observed,null,trades,received);
   if(!hit&&!falling){
     if(span>12)return turn;
     // A brief sell-off can finish before the first fresh snapshot.
     // Require the page to include the actual starting price. A single
     // path can report a turn but cannot attest a bullish group close.
     if(onTurn&&path.size>1&&trades.points.some(([t,p])=>t===from&&eq(p,price))&&
        onTurn(s,c,from,last,price,[...path],received,prev)){
       waitForPaint();schedule(true)
     }
     return
   }
   const edges=new Map(l.recentEdges||[]);
   for(const [t,v] of path)edges.set(t,v);
   l.recentEdges=[...edges].sort(([a],[b])=>a.localeCompare(b));
   l.repair={times:[...path.keys()],received};
   receipt(l,received,l.repair.times);
   // The lock starts at the first touch. The freshness watermark must
   // reach the last execution, even after a break and another seal.
   if(hit)l.downSeenAt??=hit;
   publishClose(c,l,source,last,prev,received,hit);
   if(hit){
     if(!eq(prev,l.down))recovered(c,hit,last,{time:last,price:prev,received})
   }else{
     const q={time:last,price:prev,prev:l.base,down:l.down,up:l.up};
     if(onSample?.(s,c,q,undefined,received)===true)waitForPaint();
     // The raw quote may have been flat. A new, verified drop can now
     // qualify for a backup even if the next snapshot never arrives.
     stalledFloors(now.day,[c])
   }
   return true
 }
 // After a missed priority request, a replacement snapshot may already be
 // past a brief split or floor. In parallel, ask for actual prints on at
 // most three monitored names and two additional holdings/plans. Accept only the bounded hole between
 // two valid quotes. Do not change quote time or fabricate flat samples.
 const repairing=new Set();
 function recoverPrints(missing,day){
   if(!Feeds.recent||day!==s.day||!clock().active)return;
   const current=s,id=epoch,selected=new Set(missing);
   const eligible=c=>{
     if(!selected.has(c)||!watched.has(c)||!current.lines[c]?.time)return false;
     const base=Three.toSec(current.lines[c].time),age=Three.toSec(clock().time)-base;
     return base>=34200&&(base<41400||base>=46800&&base<53820)&&age>=Three.step&&age<=12
   };
   const verifying=inspectDay===day?inspectCodes.filter(eligible):[];
   // A missed off-chart core can be the first limit-down of the day.
   // Fill unused slots even if it had no running wave or selected chart.
   const cores=protectedDay===day?coreCodes.filter(eligible):[];
   const codes=[...new Set([...verifying,...urgentCodes().filter(c=>preferred.has(c)&&eligible(c)),...cores])].slice(0,3);
   if(protectedDay===day)codes.push(...protectedCodes.filter(c=>!codes.includes(c)&&eligible(c)).slice(0,2));
   // Share the five replacement lookups across both review lanes. An
   // unassigned stock still goes through normal interval verification.
   const assigned=new Set(codes.filter(c=>!repairing.has(c)).slice(0,5-repairing.size));
   if(!assigned.size)return;
   const start=Date.now(),before=new Map(verifying.filter(c=>assigned.has(c)).map(c=>[c,current.lines[c].tick]));
   const ready=new Map();
   let pendingSave=false;
   const tasks=[...assigned].map(async c=>{
     const l=current.lines[c],from=l.time,price=l.tick?.price;
     repairing.add(c);
     try{
       if(start<probePause)return;
       const trades=await Feeds.recent(c,day);
       if(trades.day!==day||trades.code!==c||Date.now()-start>4500||!Array.isArray(trades.points))return;
       const row={c,l,from,price,trades,received:Date.now(),until:clock().time};
       ready.set(c,row);
       // Give the usual fast retry its short head start. Do not wait
       // for a hung retry, another batch or a slow peer to time out.
       if(!delivered)setTimeout(()=>{if(!delivered&&valid()&&rescueRisk(row))saveLater()},Math.max(0,220-(row.received-start)));
       return row
     }catch(e){
       if(current===s&&epoch===id&&(e?.status===429||e?.status===403))probePause=Date.now()+100000
     }finally{if(epoch===id&&s===current)repairing.delete(c)}
   });
   const valid=()=>!paused&&epoch===id&&current===s&&s.day===day&&day===clock().day;
   const saveLater=()=>{
     if(pendingSave)return;
     pendingSave=true;
     setTimeout(()=>{pendingSave=false;if(valid())save()},100)
   };
   let delivered=false;
   const finish=()=>{
     if(delivered)return;
     delivered=true;
     if(!valid())return;
     // Freeze the replacement boundary even if a newer poll arrives before
     // the prints. One slow peer must not hold other repairs in the queue.
     const ends=new Map([...assigned].map(c=>[c,current.lines[c]?.time])),at=Date.now();
     for(const [c,prev] of before)trackGap(c,current.lines[c],prev,current.lines[c].tick);
     for(const task of tasks)task.then(x=>{
       if(!valid()||!x)return;
       const {c,l,from,trades,received}=x,to=ends.get(c);
       if(to===from){if(rescueRisk(x))saveLater();return}
       if(!watched.has(c)||s.lines[c]!==l||!to||to<=from||Three.toSec(to)-Three.toSec(from)>12||
          from<'13:00:00'&&to>'11:30:00')return;
       const timestamp=Math.max(received,at);
       const merged=mergeGap(c,l,from,to,trades.points,timestamp);
       if(verifyPage(c,l,to,trades,timestamp)||merged)saveLater()
     })
   };
   // A stalled request may cross the next quote boundary. If the trade
   // page has already arrived, show the known seal time on the first
   // warning. Never delay a warning to wait for it or backdate a quote.
   function seal(c,l,prior,q){
     const page=ready.get(c);
     if(!page||page.l!==l||!valid()||prior?.time!==page.from||!(q.down>0&&prior.price>q.down)||
       !eq(q.price,q.down)||Three.toSec(q.time)-Three.toSec(page.from)>12||
       page.from<'13:00:00'&&q.time>'11:30:00'||page.trades.complete!==true)return;
     const end=page.until<q.time?page.until:q.time;
     const rows=prints(l,page.trades.points,page.from,end,true);
     const hit=rows.find(([t,p])=>t<q.time&&eq(p,q.down));
     if(!hit||page.trades.points.some(([t,p])=>t>=hit[0]&&t<=q.time&&
       (!eq(p,q.down)||conflicts(l,t,p))))return;
     return hit[0]
   }
   return {assigned,finish,seal}
 }
 // A changed daily extreme can justify a lookup, never a timestamp.
 // Compare two valid snapshots. The closing price alone already handles
 // a move that is still at the extreme. A small new low is not a probe.
 function newTurn(l,prev,next){
   const {low,high,price}=next;
   return low>0&&low<prev.low&&low<price&&low<prev.price&&
     (prev.price-low>=.02-1e-8&&low<=prev.price*.992+1e-8||prev.price>l.base*.95&&low<=l.base*.95)||
     prev.high>0&&high>prev.high&&high>price&&high>prev.price&&
     high-price>=.02-1e-8&&price<=high*.992+1e-8
 }
 // Share the five slots. Pending evidence remains a gap even when all
 // workers are busy. Never carry a queued job onto a replacement quote.
 const probing=new Set(),probeAfter=new Map(),waveProbes=new Set(),waiting=new Map();
 const deferred=new Map(),offsetHints=new Map();
 function clearDeferred(){
   for(const job of deferred.values())clearTimeout(job.timer);
   deferred.clear();offsetHints.clear();repairing.clear();priority.retryUntil=following.retryUntil=0
 }
 // Fast quotes can arrive just before the cell closes. Look up the
 // actual executions once the boundary has passed. A timer alone cannot
 // supply a price, advance a quote or release a pending confirmation.
 function atClose(day,c,l,from,to,options,close){
   const source=l.tick,previous=deferred.get(c);
   if(previous?.source===source&&(!options.wave||previous.wave))return;
   const delay=Three.toSec(close)*1000+150-(QuoteClock.now()+28800000)%86400000;
   if(delay>2150)return;
   if(previous)clearTimeout(previous.timer);
   const timer=setTimeout(()=>{
     deferred.delete(c);
     const now=clock();
     if(paused||!now.active||now.day!==day||s.day!==day||!watched.has(c)||
        s.lines[c]!==l||l.tick!==source||now.time<close||Three.toSec(now.time)-Three.toSec(close)>5)return;
     probe(day,c,l,from,to,options)
   },Math.max(0,delay));
   deferred.set(c,{source,timer,wave:options.wave})
 }
 const starts=[],slowPages=new Map();
 const peerQuotes=new WeakMap();
 const samePoll=(a,b)=>!!a&&!!b&&(a===b||a.lane!==b.lane&&Math.abs(a.begin-b.begin)<quoteInterval/2);
 // A fresh snapshot can corroborate a stalled teammate only with its
 // own dated executions. Reuse any wave/risk lookup already in flight.
 function checkPeer(c,l,q,from,to,round){
   const peer=peerQuotes.get(q);
   if(!peer||!samePoll(peer.round,round)||peer.anchor.time!==from||q.time!==to||
      !watched.has(c)||Three.observedTick(l)!==q||repairing.has(c)||waiting.has(c))return;
   probe(s.day,c,l,from,to,{companion:true,impulse:{prev:peer.anchor.price,next:q.price,wave:true}})
 }
 let drainScheduled=false;
 let probePause=0;
 // The price and the detail page can finish in either order. If the
 // snapshot won, use that same detail to check its original interval.
 function settleDelayed(c,l,source,reply,received){
   const next=l.tick,from=source.time,to=next?.time,now=clock();
   if(!to||to<=from||!now.active||now.day!==s.day||!watched.has(c)||s.lines[c]!==l||
      Three.toSec(to)-Three.toSec(from)>12||from<'13:00:00'&&to>'11:30:00'||
      to>'14:57:00'||!reply.points.length)return;
   const gap=gaps.get(c)?.find(g=>g.l===l&&g.from===from&&g.to===to);
   const merged=mergeGap(c,l,from,to,reply.points,received,
     {near:true,impulse:gap||{prev:source.price,next:next.price}});
   if(!gap)return false;
   verifyPage(c,l,to,reply,received);
   const resolved=!gaps.get(c)?.includes(gap);
   if(merged||resolved)schedule(true);
   return resolved
 }
 // Only a whole group of independent trade pages can replace a late
 // snapshot for direction checks. Require every actual close, including
 // unchanged trades, both ends of the interval and the same group clock.
 function delayedGroup({batch,round},c,l,source,anchor,reply,received){
   const fresh=anchor.time<source.time;
   if(!round||batch&&!batch.pending.has(c)||l.tick!==source||source.time!==l.time||
      !fresh&&anchor!==source&&!anchor.group||
      !monitorSets.some(group=>group.includes(c))||
      reply.complete!==true||!Number.isInteger(reply.count)||reply.count>100||
      !reply.points.length||reply.points.length>reply.count)return;
   // A proven team close can start another short interval. Keep the
   // raw owner unchanged so a late snapshot invalidates pending work.
   const from=anchor.time,start=Three.toSec(from),now=clock();
   if(!now.active||start%Three.step!==0)return;
   const path=new Map();
   let last=from;
   for(const [t,v] of reply.points){
     if(t<from){
       // A changed close or a newly disclosed intermediate trade can
       // invalidate the nine-second hold. Never certify through it.
       const at=Three.toSec(t);
       if(at>=start-9){
         if(Three.hms(at)!==t||conflicts(l,t,v)||!recorded(l,t))return
       }
       continue
     }
     if(t<last||t>now.time||t>'14:57:00'||from<'13:00:00'&&t>'11:30:00'||
        Three.hms(Three.toSec(t))!==t||!Number.isFinite(v)||v<=0||v<=l.down||l.up&&v>l.up||
        path.has(t)&&!eq(path.get(t),v)||conflicts(l,t,v))return;
     path.set(t,v);last=t
   }
   const end=Three.toSec(last);
   if(!eq(path.get(from),anchor.price)||end<=start||end-start>2*Three.step||
      end%Three.step||Three.toSec(now.time)-end>=5)return;
   if(fresh&&(last!==source.time||!eq(path.get(last),source.price)||
      changedExtremes(anchor,source).some(v=>![...path.values()].some(p=>eq(p,v)))))return;
   for(let t=start+Three.step;t<=end;t+=Three.step)if(!path.has(Three.hms(t)))return;
   path.delete(from);
   // A fast response with the old quote or a blank is still a gap.
   // Join only verified executions, never the transport result. An in-flight
   // page must also still belong to its request when the team completes.
   const observed=Three.observedTick(l);
   // An immediate downside alert from this very page may have published
   // its close already. A floor anywhere on the path was rejected above.
   if(fresh?observed!==source:observed!==anchor&&
      (observed.source!==source||observed.time!==last||!eq(observed.price,path.get(last))))return;
   slowPages.set(c,{c,l,source,anchor,observed,path,reply,received,last,round,fresh,pending:batch?.pending});
   for(const members of monitorSets){
     if(!members.includes(c))continue;
     const pages=members.map(code=>slowPages.get(code));
     if(fresh&&!pages.some(x=>x&&!x.fresh&&samePoll(x.round,round)))continue;
     const team=members.slice().sort().join(',');
     if(!fresh)for(const code of members){
       const line=s.lines[code];
       if(line?.tick&&code!==c)checkPeer(code,line,line.tick,from,last,round)
     }
     // Two HTTP lanes may start a few milliseconds apart. Never splice
     // different polls of a lane, even if they report the same time.
     if(!pages.every(x=>samePoll(x?.round,round)&&x.last===last&&x.anchor.time===from&&
        (!x.anchor.group||x.anchor.team===team)&&
        (!x.pending||x.pending.has(x.c))&&watched.has(x.c)&&s.lines[x.c]===x.l&&x.l.tick===x.source&&
        Three.observedTick(x.l)===x.observed&&![...x.path].some(([t,v])=>conflicts(x.l,t,v)))||
        new Set(pages.map(x=>x.round)).size!==new Set(pages.map(x=>x.round.lane)).size)continue;
     // Synchronous commit. No chart can see a partial group. These
     // prints still go through normal breadth, wave and lock checks.
     for(const x of pages){
       const edges=new Map(x.l.recentEdges||[]);
       for(const [t,v] of x.path)edges.set(t,v);
       x.l.recentEdges=[...edges].sort(([a],[b])=>a.localeCompare(b));
       x.l.repair={times:[...x.path.keys()],received:x.received};
       receipt(x.l,x.received,x.l.repair.times);
       verifyPage(x.c,x.l,last,x.reply,x.received);
       receipt(x.l,x.received,null,{from,to:last,prev:x.anchor.price,next:x.path.get(last)});
       if(!x.fresh){
         publishClose(x.c,x.l,x.source,last,x.path.get(last),x.received);
         x.l.confirmedPrint.group=true;
         x.l.confirmedPrint.team=team;
         if(x.anchor.low)x.l.confirmedPrint.low=Math.min(x.anchor.low,...x.path.values());
         if(x.anchor.high)x.l.confirmedPrint.high=Math.max(x.anchor.high,...x.path.values())
       }
       slowPages.delete(x.c)
     }
     // All members are already in this synchronous commit. No more
     // batching delay is needed before the five-second freshness check.
     schedule(true,true);
     return true
   }
 }
 // Also accept a current floor in the qt array of an already pending
 // chart request. Do not read minute bars or mutate the trade proof.
 function acceptFloorQuote(c,l,r){
   const n=clock(),q=Three.observedTick(l),id=epoch,current=s;
   if(!r?.backup||!q||!n.active||paused||s.day!==n.day||protectedDay!==n.day||
      !watched.has(c)||s.lines[c]!==l||!protectedCodes.includes(c)&&!coreCodes.includes(c)||
      r.code!==c||r.day!==n.day||!(q.price>l.down&&l.down>0)||q.time<'09:30:00'||
      r.time<=q.time||r.time>n.time||r.time>'14:57:00'||q.time<'13:00:00'&&r.time>'11:30:00'||
      Three.toSec(n.time)-Three.toSec(r.time)>5||
      !eq(r.prev,l.base)||!eq(r.up,l.up)||!eq(r.down,l.down)||!eq(r.price,l.down)||
      conflicts(l,r.time,r.price))return;
   putQuotes({[c]:r},boardState());
   if(l.tick?.backup){
     schedule(true);
     setTimeout(()=>{if(!paused&&id===epoch&&s===current)save()},100)
   }
 }
 // A verified intermediate print advances the comparison time without
 // replacing its HTTP owner. A changed owner cancels a scheduled check.
 // If another print arrives in flight, only a strictly later seal counts.
 function floorBasis(l,owner){
   const raw=l?.tick;
   if(!raw||raw.time!==l.time||raw.time!==owner?.time||!eq(raw.price,owner.price))return;
   const seen=Three.observedTick(l);
   if(l.up>l.base&&l.base>l.down&&l.down>0&&seen.price>l.down&&seen.price<=l.up&&raw.price>l.down)
     return seen
 }
 // The other provider can prove a recent seal while quotes and trades
 // from the first one are frozen. Keep the last raw quote as owner.
 // A missing stock proves nothing, in particular never a reopening.
 function sealReceiver(day,stalled){
   const current=s,id=epoch,start=Date.now(),now=clock(),owners=[];
   if(paused||day!==now.day||day!==s.day||!now.active||day!==protectedDay)return;
   for(const c of new Set([...protectedCodes,...coreCodes])){
     const l=s.lines[c],q=l?.tick,seen=floorBasis(l,q);
     if(!seen||!watched.has(c)||q.time<'09:30:00'||now.time>'14:57:00'||
        q.time<'13:00:00'&&now.time>'11:30:00')continue;
     const age=Three.toSec(now.time)-Three.toSec(q.time);
     if(now.time<seen.time||stalled&&age<5)continue;
     owners.push({c,l,q})
   }
   if(!owners.length||stalled&&!owners.some(({c,l,q})=>{
     const saved=stalled.get(c);
     return saved?.l===l&&saved.q.time===q.time&&eq(saved.q.price,q.price)
   }))return;
   return packet=>{
     const n=clock();
     if(!packet||packet.day!==day||packet.received<start||paused||current!==s||id!==epoch||
        !n.active||s.day!==day||n.day!==day||protectedDay!==day||n.time>'14:57:00')return;
     let changed=false;
     for(const {c,l,q} of owners){
       const seal=packet.seals.get(c),seen=floorBasis(l,q);
       if(!seal||s.lines[c]!==l||!watched.has(c)||!protectedCodes.includes(c)&&!coreCodes.includes(c)||
          !seen)continue;
       const {time,price,pct}=seal;
       const expected=Three.pct(price,l.base);
       // Some responses retain only hundredths of a percentage point.
       // Do not widen the tolerance for higher-precision disagreements.
       const matches=Number.isFinite(pct)&&expected<0&&
         (Math.abs(pct-expected)<=.001||pct===-Math.round(-expected*100+1e-8)/100);
       // An independently dated seal can be fresh even if the last
       // snapshot is minutes old. It proves only this observation. Do
       // not bridge the gap, certify a hold or infer an earlier touch.
       if(time<=seen.time||time>n.time||q.time<'13:00:00'&&time>'11:30:00'||
          Three.toSec(n.time)-Three.toSec(time)>6||
          !eq(price,l.down)||!matches||conflicts(l,time,price))continue;
       const edges=new Map(l.recentEdges||[]);
       edges.set(time,price);
       l.recentEdges=[...edges].sort(([a],[b])=>a.localeCompare(b));
       publishClose(c,l,l.tick,time,price,packet.received,undefined,true);
       changed=true
     }
     if(changed)setTimeout(()=>{if(!paused&&id===epoch&&s===current)save()},100)
   }
 }
 // Both snapshot endpoints share a rolling two-start budget. Keep a
 // pending check per owner and endpoint instead of losing it on a full
 // slot. No minute bar, old response or trigger time is queued.
 const floorChecks=new Set(),floorAfter=new Map(),floorStarts=[],floorQueue=new Map();
 // Leave room for a snapshot request's two-second transport timeout.
 const floorInterval=4000;
 let floorTimer=0;
 function clearFloorQueue(){
   clearTimeout(floorTimer);floorTimer=0;floorQueue.clear()
 }
 function floorOwner(job,now){
   const {id,current,day,c,l,q}=job;
   if(current!==s||id!==epoch||paused||s.day!==day||protectedDay!==day||
      !now.active||now.day!==day||now.time>'14:57:00'||q.time<'13:00:00'&&now.time>'11:30:00'||
      !watched.has(c)||!protectedCodes.includes(c)&&!coreCodes.includes(c)||s.lines[c]!==l)return false;
   const seen=floorBasis(l,q);
   return !!seen&&seen.price-l.down<=l.base*.01+1e-8
 }
 function checkFloorQuotes(day,candidates,delay=500){
   if(!Feeds.floorQuote||!candidates.length||paused||Date.now()<probePause)return;
   const now=clock(),start=Date.now();
   for(const {c,l,q} of candidates){
     const old=floorQueue.get(c);
     if(old&&floorOwner(old,now))continue;
     const ready=Math.max(start+delay,floorAfter.get(c)||0);
     const job={day,c,l,q,current:s,id:epoch,ready,round:0};
     if(floorOwner(job,now))floorQueue.set(c,job)
   }
   scheduleFloors()
 }
 function scheduleFloors(){
   clearTimeout(floorTimer);floorTimer=0;
   const start=Date.now();
   if(paused||start<probePause){floorQueue.clear();return}
   if(!floorQueue.size||floorChecks.size>=2)return;
   while(floorStarts.length&&floorStarts[0]<=start-quoteInterval)floorStarts.shift();
   let due=Infinity;
   for(const job of floorQueue.values())due=Math.min(due,job.ready);
   if(floorStarts.length>=2)due=Math.max(due,floorStarts[0]+quoteInterval);
   floorTimer=setTimeout(drainFloors,Math.max(0,due-start))
 }
 function drainFloors(){
   const now=clock(),start=Date.now();
   if(paused||start<probePause||!now.active){clearFloorQueue();return}
   while(floorStarts.length&&floorStarts[0]<=start-quoteInterval)floorStarts.shift();
   // Give holdings and plans their first two sources before a repeat.
   // Old work within the same class goes first, including across lanes.
   const rank=c=>protectedCodes.includes(c)?protectedCodes.indexOf(c):protectedCodes.length+Number(!priorityCores.has(c));
   const jobs=[...floorQueue].filter(([,j])=>j.ready<=start)
     .sort(([,a],[,b])=>a.round-b.round||rank(a.c)-rank(b.c)||a.ready-b.ready);
   for(const [key,job] of jobs){
     if(floorChecks.size>=2||floorStarts.length>=2)break;
     floorQueue.delete(key);
     const {c,l,q,day,round,alternate}=job;
     if(!floorOwner(job,now)||pending.has(day+c)||floorChecks.has(key))continue;
     const age=Three.toSec(now.time)-Three.toSec(q.time);
     if((alternate&&age<7)||(round&&age<5))continue;
     const read=alternate?Feeds.minuteFloor:Feeds.floorQuote;
     if(!read)continue;
     floorChecks.add(key);floorStarts.push(start);
     if(!alternate){
       // A new frozen quote qualifies separately. It cannot inherit the
       // previous reply or skip the minimum spacing between day queries.
       floorAfter.set(c,start+floorInterval);
       const second='minute:'+c,old=floorQueue.get(second);
       if(Feeds.minuteFloor&&(!old||!floorOwner(old,now))){
         const after=Date.parse(day+'T'+q.time+'+08:00')+7000-QuoteClock.now();
         floorQueue.set(second,{...job,alternate:true,ready:start+Math.max(550,after)})
       }
       // Refresh while the primary is stuck. A 12 s gap can lose a
       // valid snapshot which expires after five seconds. Never catch
       // up missed timers in a burst. Revalidate before every request.
       floorQueue.set(c,{...job,round:round+1,ready:start+floorInterval})
     }
     read(c,day).then(r=>{
       if(r&&Date.now()-start<=2000&&floorOwner(job,clock()))acceptFloorQuote(c,l,r)
     }).catch(e=>{
       if(job.id===epoch&&job.current===s&&(e?.status===429||e?.status===403))
         probePause=Math.max(probePause,Date.now()+100000)
     }).finally(()=>{floorChecks.delete(key);scheduleFloors()})
   }
   scheduleFloors()
 }
 // A successful but empty pool can predate publication. Recheck once
 // at the provider's next shared slot, including during a longer outage.
 // In particular, a cached empty answer is not a new observation.
 function checkSeals(day,batch,delay,pending){
   const owner=s,id=epoch;
   const valid=()=>id===epoch&&s===owner&&!paused&&Date.now()>=probePause;
   function check(items,again,cached=false){
     if(!items.length||!valid())return;
     const start=Date.now(),receive=sealReceiver(day,new Map(items.map(x=>[x.c,x])));
     if(!receive)return;
     Feeds.floorPool(day).then(packet=>{
       if(!valid())return;
       if(packet)receive(packet);
       const refreshAt=Feeds.floorRefreshAt?.(day);
       if(again||!Number.isFinite(refreshAt))return;
       const wait=Math.max(0,refreshAt-Date.now()+5);
       const retry=items.filter(({c,q,l})=>{
         const seen=floorBasis(l,q);
         return seen&&(!packet||packet.received<start||!packet.seals.has(c))
       });
       // Permit one cached lookup and one actual follow-up per batch.
       // Subsequent polls own the next checks. Never loop on a cache.
       const old=!cached&&packet&&packet.received<start;
       if(retry.length)setTimeout(()=>check(retry,!old,!!old),wait)
     })
   }
   setTimeout(()=>check(pending?batch.filter(x=>pending.has(x.c)):batch,false),delay)
 }
 // Missing, blank and repeated quotes can all arrive too quickly to
 // trip the slow-request timer. Allow detail checks and the normal
 // retry to finish first. Never spend the budget on a fresh snapshot.
 function stalledFloors(day,codes,pending){
   const now=clock();
   if(!codes.length||!now.active||s.day!==day||day!==now.day||protectedDay!==day||
      Date.now()<probePause||now.time>'14:57:00'||!Feeds.floorPool&&!Feeds.floorQuote&&!Feeds.recent)return;
   const selected=new Set(codes),batches=new Map();
   for(const c of new Set([...protectedCodes,...coreCodes])){
     if(!selected.has(c)||!watched.has(c))continue;
     const l=s.lines[c],q=l?.tick,seen=floorBasis(l,q);
     if(!seen||q.time<'09:30:00'||q.time<'13:00:00'&&now.time>'11:30:00')continue;
     const age=Three.toSec(now.time)-Three.toSec(q.time);
     if(age<(pending?0:Three.step))continue;
     // Omitted symbols and transport errors may never pass through
     // checkIntervals. Reuse the same bounded queue once ordinary
     // short-interval recovery has expired, including for blank ticks.
     if(!pending&&Feeds.recent&&Three.toSec(now.time)-Three.toSec(seen.time)>12)
       probe(day,c,l,q.time,now.time,{stalled:true,...stallOrder(day,c,l)});
     // If already overdue at dispatch, allow the primary response to
     // settle (including a rejection or a correction) before probing.
     const delay=pending&&age>5?1550:500+Math.max(0,(5-age)*1000-QuoteClock.now()%1000);
     if(!batches.has(delay))batches.set(delay,[]);
     batches.get(delay).push({c,l,q})
   }
   // A sudden fall can start at any price. Share one market pool across
   // both lanes, keeping the per-stock budget for near-floor names only.
   for(const [delay,batch] of batches){
     if(Feeds.floorPool)checkSeals(day,batch,delay,pending);
     if(!pending){
       const near=batch.filter(({l})=>Three.observedTick(l).price-l.down<=l.base*.01+1e-8);
       // Two near floors will fill both slots. Start at the five-second
       // stale mark so the next interval can still see the original hit.
       checkFloorQuotes(day,near,near.length>1?Math.max(0,delay-500):delay)
     }
   }
 }
 // A repeated quote is often a new object. Track an actual lookup by
 // line and last verified price/time, never by queue position. Cover
 // skipped names before rechecking the same stale observation.
 let checkedStalls=new WeakMap();
 function stallOrder(day,c,l){
   const q=Three.observedTick(l),last=checkedStalls.get(l);
   const checked=last?.time===q.time&&eq(last.price,q.price)?last.at:0;
   const nearLimit=q.price-l.down<=l.base*.01+1e-8;
   const confirming=inspectDay===day&&inspectCodes.includes(c);
   const rank=Number(protectedCodes.includes(c))*16+
     Number(confirming)*8+Number(priorityCores.has(c))*4+
     Number(q.price<=l.base*.95)*2+Number(preferred.has(c));
   return {nearLimit,checked,rank,confirming}
 }
 const firstStall=(a,b)=>a.checked-b.checked||Number(b.nearLimit)-Number(a.nearLimit)||b.rank-a.rank;
 // A 4.8s network timeout plus the 3s sampling interval can already
 // exceed the warning budget. Start independent checks while waiting.
 // Pending includes later batches that have not yet reached the wire.
 function checkDelayed(day,pending,round,overflow=false){
   const now=clock();
   if(!pending?.size||!now.active||now.day!==day||s.day!==day||protectedDay!==day||
      !Feeds.recent||Date.now()<probePause)return;
   const candidates=[],batch={pending};
   for(const c of new Set([...protectedCodes,...coreCodes])){
     if(!pending.has(c)||!watched.has(c)||repairing.has(c)||probing.has(c)||waiting.has(c)||
        Date.now()<(probeAfter.get(c)||0))continue;
     const l=s.lines[c],q=l?.tick,observed=Three.observedTick(l);
     if(!q||q.time!==l.time||!(l.down>0&&observed.price>l.down&&q.price>l.down)||
        q.time<'09:30:00'||now.time>'14:57:00'||q.time<'13:00:00'&&now.time>'11:30:00')continue;
     if(Three.toSec(now.time)-Three.toSec(q.time)<Three.step)continue;
     candidates.push({c,l,q,...stallOrder(day,c,l)})
   }
   candidates.sort(firstStall);
   if(!overflow){
     checkFloorQuotes(day,candidates.filter(x=>x.nearLimit));
     // On a stalled 4.8s batch the first 2.5s budget expires before
     // the quote arrives. Reuse it once for skipped names only. Leave
     // one of five slots open for fresh quotes and continuity checks.
     if(candidates.length>10&&!candidates[10].checked){
       const id=epoch;
       setTimeout(()=>{if(id===epoch&&!paused)checkDelayed(day,pending,round,true)},2510)
     }
   }
   for(const {c,l,q,...order} of candidates.slice(0,overflow?4:10)){
     if(overflow&&order.checked)break;
     probe(day,c,l,q.time,now.time,{stalled:true,...order,batch,round})
   }
 }
 // The first returned snapshot can beat its own trade page. Give an
 // empty or lagging complete page one more shared slot. A new quote,
 // a transport denial, cancellation or a full queue takes precedence.
 function checkTail(day,c,l,anchor,close){
   const id=epoch,options={turn:true,tail:anchor,again:true};
   const run=()=>probe(day,c,l,anchor.time,close.time,options);
   run();
   setTimeout(()=>{
     const now=clock(),q=l.tick;
     if(!options.again||id!==epoch||paused||s.day!==day||day!==now.day||!now.active||
        s.lines[c]!==l||!watched.has(c)||protectedDay!==day||
        !protectedCodes.includes(c)&&!coreCodes.includes(c)||
        q?.time!==close.time||!eq(q.price,close.price)||Three.toSec(now.time)-Three.toSec(q.time)>5)return;
     run()
   },2020)
 }
 function checkIntervals(before,day,round){
   const now=clock(),current=s;
   if(!now.active||day!==now.day||s.day!==day)return;
   for(const [c,queue] of gaps){
     while(queue.length&&Three.toSec(now.time)-Three.toSec(queue[0].to)>40)queue.shift();
     if(!queue.length||!watched.has(c))gaps.delete(c)
   }
   const candidates=urgentCodes().filter(c=>current.lines[c]?.downSeenAt);
   if(inspectDay===day)for(const c of inspectCodes)if(!candidates.includes(c))candidates.push(c);
    const turns=new Set();
    if(protectedDay===day)for(const c of [...protectedCodes,...coreCodes]){
      const l=current.lines[c],prev=before.get(c);
      if(!prev||!l?.tick||!watched.has(c))continue;
      // A rebound need not set a new daily extreme. Inspect the first
      // fresh quote after a long gap once, even if the price is unchanged.
      if(Three.toSec(l.tick.time)-Three.toSec(prev.time)<=12&&!newTurn(l,prev,l.tick))continue;
      turns.add(c);
      if(!candidates.includes(c))candidates.push(c)
    }
   for(const c of candidates){
     const prev=before.get(c),l=current.lines[c],next=l?.tick;
     if(!prev||!next)continue;
     const inspect=inspectDay===day&&inspectCodes.includes(c);
     if(inspect)trackGap(c,l,prev,next);
     const saved=slowPages.get(c);
     if(saved&&!saved.fresh&&saved.l===l&&saved.source===prev&&
        settleDelayed(c,l,prev,saved.reply,Math.max(saved.received,Date.now())))continue;
     const floor=l.downSeenAt&&l.down>0&&prev.price>l.down&&next.price>l.down&&
       (Math.min(prev.price,next.price)-l.down<=l.base*.02+1e-8||l.downSeenAt===next.time);
     const wave=!floor&&inspect;
     if(!wave&&!floor&&!turns.has(c))continue;
     const from=prev.time,to=next.time,span=Three.toSec(to)-Three.toSec(from);
     if(span<2||from<'09:30:00'||from<'13:00:00'&&to>'11:30:00'||
        to>'14:57:00'||Three.toSec(now.time)-Three.toSec(to)>5)continue;
     if(span>12){
       if(turns.has(c))checkTail(day,c,l,prev,next);
       continue
     }
     const impulse=floor?null:{prev:prev.price,next:next.price,wave};
     const close=Three.hms(Three.at(Three.index(to,true)));
     if(wave&&!turns.has(c)&&close>now.time&&close<='14:57:00'){
       atClose(day,c,l,from,to,{wave,impulse},close);
       continue
     }
     probe(day,c,l,from,to,{wave,floor,impulse,turn:turns.has(c)})
   }
   // A valid HTTP reply can repeat the same quote, move backwards or
   // explicitly omit the price. Consult actual trades for the protected
   // roster only. Use the shared probe budget, never retry that snapshot.
   const stalled=[];
   if(protectedDay===day)for(const c of new Set([...protectedCodes,...coreCodes])){
     // A verified group close serves as the next gap boundary above.
     // For detecting a stalled transport, compare its raw owner instead.
     const boundary=before.get(c),prev=boundary?.group?boundary.source:boundary;
     const l=current.lines[c],q=l?.tick,seen=Three.observedTick(l);
     if(!prev||!q||q.time!==prev.time||q.price!==prev.price||!watched.has(c)||
        !(l.down>0&&q.price>l.down&&seen?.price>l.down)||repairing.has(c))continue;
     if(Three.toSec(now.time)-Three.toSec(q.time)<Three.step||q.time<'09:30:00'||now.time>'14:57:00'||
        q.time<'13:00:00'&&now.time>'11:30:00')continue;
     stalled.push(c);
     if(Three.toSec(now.time)-Three.toSec(seen.time)>12)continue;
     probe(day,c,l,q.time,now.time,{stalled:true,round,...stallOrder(day,c,l)})
   }
   if(stalled.length)stalledFloors(day,stalled);
   // One lane may settle after the other lane's proof. Bind the
   // interval to this quote object, never to a ticker's older poll.
   if(protectedDay===day)for(const group of monitorSets)for(const c of group){
     const anchor=before.get(c),l=current.lines[c],q=l?.tick;
     if(!anchor||!q||q.backup||q.time<=anchor.time||q.price<=l.down||anchor.price<=l.down||
        anchor.time<'09:30:00'||q.time>'14:57:00'||Three.toSec(q.time)%Three.step)continue;
     // Retain just one step. Keeping prior tick objects as WeakMap
     // keys as well as values would chain a whole trading day together.
     peerQuotes.delete(anchor.source||anchor);
     peerQuotes.set(q,{round,anchor});
     for(const code of group){
       const x=slowPages.get(code);
       if(x&&!x.fresh&&samePoll(x.round,round))checkPeer(c,l,q,x.anchor.time,x.last,x.round)
     }
   }
   // An almost flat stock one tick above its floor has no volatility
   // trigger. Reserve the risk slots for holdings, plans and then cores.
   if(protectedDay===day)for(const c of new Set([...protectedCodes,...coreCodes])){
     const l=current.lines[c],q=l?.tick;
     if(!before.has(c)||!watched.has(c)||!q||!(l.down>0&&q.price>l.down&&q.price-l.down<=l.base*.01+1e-8))continue;
     const close=Three.hms(Three.at(Three.index(q.time,true)));
     // The delayed snapshot only selects the page. Freshness belongs
     // to the dated closing trade, which can be two seconds newer.
     if(q.time>=close||q.time<'09:30:00'||close>'14:57:00'||
        q.time<'13:00:00'&&close>'11:30:00'||Three.toSec(now.time)-Three.toSec(close)>5)continue;
     if(close>now.time)atClose(day,c,l,q.time,close,{align:true,nearLimit:true},close);
     else probe(day,c,l,q.time,close,{align:true,nearLimit:true})
   }
   // A moving anchor with a recurrent feed offset can be checked as
   // soon as its next quote arrives. The previous cell is a scheduling
   // hint only. The new cell still needs its own complete trade page.
   for(const [c,prior] of offsetHints){
     const l=current.lines[c],q=l?.tick;
     if(!before.has(c)||!q||!watched.has(c)||prior.day!==day||prior.line!==l)continue;
     const close=Three.hms(Three.at(Three.index(q.time,true)));
     if(close<=prior.close)continue;
     offsetHints.delete(c);
     if(Three.toSec(close)-Three.toSec(prior.close)!==Three.step||q.time>=close||
        close>'14:57:00'||Three.toSec(now.time)-Three.toSec(close)>5||deferred.get(c)?.source===q)continue;
     const options={split:true,align:true};
     if(close>now.time)atClose(day,c,l,q.time,close,options,close);
     else probe(day,c,l,q.time,close,options)
   }
 }
 // On a current core floor, missing followers can hide the third deep
 // stock. Check only the affected review team and use the regular queue.
 function checkBreadth(day){
   const now=clock();
   if(paused||!Feeds.recent||day!==now.day||s.day!==day||!now.active||now.time>'14:57:00')return;
   for(const {cores,members} of breadthGroups){
     const floor=cores.map(c=>[c,Three.observedTick(s.lines[c])]).find(([c,q])=>
       q&&watched.has(c)&&q.time>='09:30:00'&&s.lines[c].down>0&&eq(q.price,s.lines[c].down)&&
       Three.toSec(now.time)-Three.toSec(q.time)<=5);
     if(!floor)continue;
     const [lead,owner]=floor,at=Three.toSec(owner.time);
     const missing=[];
     let deep=0,red=0,valid=0;
     for(const c of members){
       const l=s.lines[c],q=Three.observedTick(l);
       if(!q||!watched.has(c)||q.time>owner.time)continue;
       if(at-Three.toSec(q.time)<=Three.step){
         valid++;
         if(q.price<=l.base*.95+1e-8)deep++;
         if(q.price<l.base)red++
       }else if(!cores.includes(c)&&q===l.tick&&q.time>='09:30:00'&&!(q.time<'13:00:00'&&owner.time>'11:30:00')&&
          !repairing.has(c)&&checkedBreadth.get(l)!==owner.time)missing.push(c)
     }
     if(!missing.length||deep>=3&&valid*3>=members.length*2&&red*2>valid)continue;
     for(const c of missing){
       const l=s.lines[c];
       if(!waiting.has(c))probe(day,c,l,l.time,owner.time,{breadth:{lead,owner}})
     }
   }
 }
 function acceptDepth(c,l,source,{lead,owner},reply,received){
   const now=clock(),at=Three.toSec(owner.time);
   if(l.tick!==source||Three.observedTick(l)!==source||!now.active||Three.toSec(now.time)-at>6||
      Three.observedTick(s.lines[lead])!==owner||!watched.has(lead)||
      !breadthGroups.some(g=>g.cores.includes(lead)&&g.members.includes(c))||
      reply.complete!==true||!Number.isInteger(reply.count)||reply.count>100||
      !reply.points.length||reply.points.length>reply.count)return;
   let last=source.time,price=source.price;
   for(const [t,v] of reply.points){
     if(t<source.time)continue;
     if(t<last||t>owner.time||Three.hms(Three.toSec(t))!==t||!Number.isFinite(v)||v<=0||
        v<l.down||l.up&&v>l.up||t===last&&!eq(v,price)||conflicts(l,t,v))return;
     last=t;price=v
   }
   // Apply the full comparison including recoveries. A stock that is
   // no longer deep must still count towards coverage and the majority.
   if(at-Three.toSec(last)>Three.step)return;
   checkedBreadth.set(l,owner.time);
   // Preserve the execution's real second. No synthetic quote, bullish
   // continuity, or backdating the floor from a previous daily low.
   if(!mergeGap(c,l,source.time,last,[[last,price]],received,{inclusive:true,edgesOnly:true}))return;
   // The retreat can be one cell later than this follower's trade.
   // Remember which seal the lookup corroborated, not a new trade time.
   l.repair.depthAt=owner.time;l.repair.depthLead=lead;
   schedule(true,true);
   return true
 }
 function probe(day,c,l,from,to,options){
   if(probing.has(c)||Date.now()<probePause||Date.now()<(probeAfter.get(c)||0))return;
   const source=l.tick;
   // Keep the interval verification if a later render requests the
   // same symbol again while it is waiting. One page can do both jobs.
   if(waiting.get(c)?.source===source)return;
   waiting.set(c,{day,c,l,from,to,options,source,queued:Date.now()});
   queueDrain()
 }
 // A fresh extreme on a rallying core is a risk check too. Use a risk
 // slot, but keep the wave flag for full continuity verification.
 // A stale packet during a pending confirmation still needs the same
 // three continuity slots as a fresh packet. Keep near-floor checks
 // on the risk queue and do not reserve slots for repeat lookups.
 const ordinaryCheck=options=>!options.turn&&(options.wave||options.split||
   options.stalled&&options.confirming&&!options.nearLimit&&!options.checked);
 function queueDrain(){
   if(drainScheduled||!waiting.size)return;
   drainScheduled=true;
   Promise.resolve().then(()=>{
     drainScheduled=false;
     const now=Date.now();
     while(starts.length&&starts[0]<=now-2500)starts.shift();
     if(paused||now<probePause||starts.length>=10){waiting.clear();return}
     const risk=[],waves=[];
     for(const [c,job] of waiting){
       if(job.day!==s.day||!watched.has(c)||job.l!==s.lines[c]||job.source!==job.l.tick||
          job.options.batch&&!job.options.batch.pending.has(c)||
          now-job.queued>2200||now<(probeAfter.get(c)||0)){
         waiting.delete(c);continue
       }
       if(ordinaryCheck(job.options))waves.push(job);
       else risk.push(job)
     }
     // Repeated lows outside the core and portfolio must never consume
     // the extra slots. Only new evidence or a priority stock may borrow.
     const extra=job=>!job.options.floor||job.l.downSeenAt===job.to||
       protectedDay===job.day&&(protectedCodes.includes(job.c)||coreCodes.includes(job.c));
     // Use the same ordering after a fast, stale HTTP reply as while
     // waiting on a slow one. New near-floor evidence gets priority.
     const priority=job=>{
        if(job.options.companion)return -1;
        if(job.options.breadth)return 0;
       const {stalled,checked,nearLimit,floor}=job.options;
       if(stalled&&checked)return 4;
       const urgent=protectedCodes.includes(job.c)||stalled&&nearLimit;
       return Number(!!urgent)*8+Number(extra(job))*4+(floor?3:nearLimit?2:1)
     };
     risk.sort((a,b)=>priority(b)-priority(a)||
       Number(!!a.options.stalled)-Number(!!b.options.stalled)||
       (a.options.stalled?firstStall(a.options,b.options):0));
     // Prefer three continuity checks and two risks. Either side may
     // borrow idle slots. At most two batches per sampling period.
     while(probing.size<5&&starts.length<10&&(waves.length||risk.length)){
       const job=waves.length&&(waveProbes.size<3||!risk.length)?waves.shift():risk.shift();
       waiting.delete(job.c);
       if(job.options.floor&&!extra(job)&&probing.size-waveProbes.size>=2)continue;
       starts.push(now);
       startProbe(job)
     }
   })
 }
 function startProbe({day,c,l,source,from,to,options,queued}){
     const {wave,floor,impulse,split,align,nearLimit}=options;
     const id=epoch,current=s,start=Date.now();
     const close=Three.hms(Three.at(Three.index(to,true)));
     const through=wave&&close<=clock().time&&close<='14:57:00'?close:to;
     if(ordinaryCheck(options))waveProbes.add(c);
     if(options.stalled){
       slowPages.delete(c);
       const {time,price}=Three.observedTick(l);
       checkedStalls.set(l,{time,price,at:start})
     }
     probing.add(c);probeAfter.set(c,options.batch?start:start+2000);tradeFetch.set(day+c,start);
     // Leave a short gap for the floor proof before doing a full-day
     // chart rebuild. Immediate risk and the lock already paint directly.
     // Never wait for the full network timeout or delay the next poll.
     probeUntil=Math.max(probeUntil,elapsed()+(floor||align?480:180)-(start-queued));
     const valid=()=>!paused&&id===epoch&&s===current&&watched.has(c)&&s.lines[c]===l&&clock().day===day;
     Promise.resolve().then(()=>valid()&&Feeds.recent(c,day)).then(reply=>{
       const received=Date.now();
       if(!valid()||reply?.day!==day||reply.code!==c||received-start>4500||!Array.isArray(reply.points))return;
       if(options.tail){
         options.again=reply.complete===true&&(!reply.points.length||reply.points.at(-1)[0]<to);
         if(recoverTail(c,l,options.tail,source,reply,received))setTimeout(()=>{if(valid())save()},100);
         return
       }
       if(options.breadth){
         if(acceptDepth(c,l,source,options.breadth,reply,received))setTimeout(()=>{if(valid())save()},100);
         return
       }
       if(l.tick===source)recheckIntervals(c,l,reply,received);
       if(options.stalled){
         if(l.tick!==source&&l.tick?.time>from){
           // A duplicate quote can start its own check just before the
           // next slot arrives. Accept it only with both actual endpoints.
           if(!options.batch&&(!reply.complete||
              !reply.points.some(([t,p])=>t===from&&eq(p,source.price))||
              !reply.points.some(([t,p])=>t===l.tick.time&&eq(p,l.tick.price))||
              reply.points.some(([t,p])=>t>=from&&t<=l.tick.time&&conflicts(l,t,p))))return;
           settleDelayed(c,l,source,reply,received);return
         }
         const anchor=Three.observedTick(l);
         const rescued=rescueRisk({c,l,from,price:source.price,trades:reply,received,until:clock().time});
         if(delayedGroup(options,c,l,source,anchor,reply,received)||rescued)
           setTimeout(()=>{if(valid())save()},100);
         return
       }
       // A split check can ask for a whole cell while its snapshot
       // stalls. Such a page cannot align a fractional close, but a
       // verified adverse trade should still reach the priority line.
       if(split&&align&&Three.toSec(to)-Three.toSec(from)===Three.step&&
          rescueRisk({c,l,from,price:source.price,trades:reply,received,until:clock().time})){
         setTimeout(()=>{if(valid())save()},100);
         return
       }
       const merged=align?alignCell(c,l,source,from,to,reply,received):
         mergeGap(c,l,from,to,reply.points,received,{near:!split,impulse,inclusive:split});
       const verified=!split&&!nearLimit&&verifyPage(c,l,to,reply,received,through,source);
       const peer=peerQuotes.get(source);
       const joined=peer&&delayedGroup(peer,c,l,source,peer.anchor,reply,received);
       if(verified||merged||joined)
         setTimeout(()=>{if(valid())save()},100)
     }).catch(e=>{
       if(!valid())return;
       if(e?.status===429||e?.status===403)probePause=Date.now()+100000;
       else probeAfter.set(c,Date.now()+12000)
     }).finally(()=>{
       if(id===epoch&&s===current){probing.delete(c);waveProbes.delete(c);queueDrain()}
     })
 }
 function inspect(day,codes,lagging){
   inspectDay=day;inspectCodes=[...new Set(codes)];
   if(!lagging?.length||!Feeds.recent||paused||day!==s.day)return;
   const now=clock();
   if(!now.active||now.day!==day)return;
   for(const {code:c,through:to,align} of lagging){
     const l=s.lines[c],from=l?.tick?.time;
     if(!watched.has(c)||!from||from>=to||to>'14:57:00'||from<'09:30:00'||
       Three.toSec(to)-Three.toSec(from)>Three.step||Three.toSec(now.time)-Three.toSec(to)>5)continue;
     if(align)offsetHints.set(c,{day,line:l,close:to});
     if(to<=now.time)probe(day,c,l,from,to,{split:true,align});
     else if(align)atClose(day,c,l,from,to,{split:true,align},to)
   }
 }
 // Recent prints repair missed polls. Keep threshold and board transitions inside
 // a bucket as well as the last trade. Only read the active day's visible universe.
 async function repairFrames(){
   if(loadingTrades||paused||!Feeds.recent||s.day!==clock().day||!clock().active)return;
   const current=s,now=Date.now(),day=s.day,id=epoch;
   const queue=[...new Set([...preferred,...watched.keys()])].filter(c=>wanted(c)&&s.lines[c]?.base&&now-(tradeFetch.get(day+c)||0)>100000);
   if(!queue.length)return;
   loadingTrades=true;
   let updated=false;
   async function worker(){
     while(!paused&&epoch===id&&s===current&&queue.length){
       const c=queue.shift(),l=current.lines[c];
       if(!wanted(c)||!preferred.has(c)&&!watched.has(c))continue;
        // This slow queue was prepared before any later priority lookups.
        // Do not race a second page for the very same stock into the next
        // 3 s cell while its current interval is being verified.
        if(probing.has(c)||repairing.has(c)||(tradeFetch.get(day+c)||0)>=now)continue;
       tradeFetch.set(day+c,Date.now());
       try{
         const trades=await Feeds.recent(c,day);
         if(paused||epoch!==id||!wanted(c)||s!==current||s.lines[c]!==l||trades.code!==c||
           trades.day!==day||day!==clock().day)continue;
         if(!trades.points?.length)continue;
         updated=true;
         const edgeMap=new Map(l.recentEdges||[]),extra=l.extra3&&new Map(l.extra3),received=Date.now(),fresh=[];
         const until=clock().time,source=l.tick,observed=Three.observedTick(l),from=observed?.time;
         let previous,hit,latest;
         for(const [t,price] of prints(l,trades.points,'09:30:00',until,true)){
           const i=Three.index(t,true);
           const stored=l.frames3?.[i]>0&&Three.at(i)-(l.delays3?.[i]||0)===Three.toSec(t);
           // A displaced snapshot is still authoritative for its own
           // second. A conflicting trade would hide both prices in replay.
           if(stored&&!eq(price,l.frames3[i])||extra?.has(t)&&!eq(extra.get(t),price)||
              edgeMap.has(t)&&!eq(edgeMap.get(t),price))continue;
           // The history worker can win the race with the priority lookup.
           // Time only a new, unambiguous print. It cannot prove a hold.
           if(!stored&&!edgeMap.has(t)&&t>from&&Three.toSec(until)-Three.toSec(t)<=20&&
             !conflicts(l,t,price))fresh.push(t);
           if(t>from&&l.down>0&&observed.price>l.down&&!conflicts(l,t,price)){
             if(eq(price,l.down)&&(!hit||latest.price>l.down))hit=t;
             latest={time:t,price}
           }
           sampleFrame(l,t,price,edgeMap);
           const under=l.down>0&&(price-l.down)*100<l.base-1e-7;
           const key=Model.band(Model.pct(price,l.base))+'-'+eq(price,l.up)+'-'+eq(price,l.down)+'-'+under;
           if((previous!=null||under||eq(price,l.up))&&key!==previous&&!edgeMap.has(t))edgeMap.set(t,price);
           previous=key
         }
         l.recentEdges=[...edgeMap].sort(([a],[b])=>a.localeCompare(b));
         if(fresh.length)receipt(l,received,fresh);
         // A chart hydration can win the race with the next priority
         // check. Use the same strict trade validation for a fresh drop.
         const longGap=latest&&Three.toSec(latest.time)-Three.toSec(from)>12;
         if(latest&&(hit?longGap:latest.price<observed.price)&&fresh.includes(latest.time)&&
            protectedDay===day&&(protectedCodes.includes(c)||coreCodes.includes(c)))
           rescueRisk({c,l,from:source.time,price:source.price,trades,received,until});
         // Both prints can arrive before the next snapshot. Their own
         // timestamps bound the touch and break. Never advance l.time.
         if(hit&&!longGap&&Three.toSec(until)-Three.toSec(hit)<=5&&watched.has(c)){
           if(latest.price>l.down){
             l.repair={times:[hit,latest.time],received:Date.now()};
             recovered(c,hit,latest.time,latest);
             schedule(true)
           }else if(trades.complete===true&&Number.isInteger(trades.count)&&trades.count<=100&&
              trades.points.length<=trades.count&&trades.points.at(-1)[0]===latest.time&&
              trades.points.every(([t,v])=>t<from||t===from&&eq(v,observed.price)||
                t>from&&t<=until&&v>=l.down&&(!l.up||v<=l.up)&&!conflicts(l,t,v))){
             // A background page can beat the next priority poll. Publish
             // the still-sealed floor now, without advancing the snapshot.
             l.repair={times:[hit],received:Date.now()};
             publishClose(c,l,source,hit,l.down,l.repair.received)
           }
         }
       }catch{/* The regular quote poll remains authoritative when details are unavailable. */}
       await new Promise(resolve=>setTimeout(resolve,200))
     }
   }
   try{await Promise.all([worker(),worker()])}
   finally{loadingTrades=false;if(updated&&epoch===id&&s===current&&!paused){save();schedule()}}
 }
 function waitForPaint(){
   if(typeof requestAnimationFrame!=='function')return;
   // On a busy foreground tab the first frame alone can take >120 ms.
   // Release on the second frame, with a fallback for suspended tabs.
   const due=paintPending=elapsed()+450;
   requestAnimationFrame(()=>requestAnimationFrame(()=>{if(paintPending===due)paintPending=0}))
 }
 function recordLimit(c,l,q,row,j,pool,{isMarket,isRecent,prior,tm,active}){
     const limit=j===0?q.up:q.down,extreme=j===0?q.high:q.low;
     if(!limit||!row)return;
     const hit=eq(q.price,limit);
     if(!isMarket){
       // Observations for watch-only names stay out of the public market pools.
       const field=j===0?'watchUp':'watchDown';
       if(isRecent&&prior&&l[field]!=null&&l[field]!==hit){
         const again=l[field+'Seen'];
         const kind=j===0?(hit?(again?'回封':'涨停'):'炸板'):(hit?(again?'再跌停':'跌停'):'撬板');
         signal({kind,name:row.name,c,time:q.time,j,price:q.price})
       }
       if(hit)l[field+'Seen']=true;
       l[field]=hit;
       return
     }
     if(!pool.has(c)&&(hit||eq(extreme,limit))){
       const added={code:c,name:row.name,tags:row.tags,observed:q.time>'15:00:00'?'15:00:00':q.time,limit,price:q.price,sealed:hit,opened:!hit,firstOpen:!hit&&isRecent?q.time:null};
       (j===0?s.up:s.down).push(added);pool.set(c,added);
       // A session high/low alone is not a fresh limit event.
       if(isRecent&&prior&&hit){
         signal({kind:j===0?'涨停':'跌停',name:row.name,c,time:q.time,j,price:q.price})
       }
     }
     if(!pool.has(c))return;
     const r=pool.get(c);r.limit=limit;
     if(isRecent||tm==='15:00'&&q.time>='15:00:00'||!active&&tm>=s.stamp){
       stateChange(r,j,hit,isRecent?q.time:null,prior?.get(j+c),q.price);
       if(j===2)r.opened=!hit;
       r.verifiedAt=Date.now();
     }
 }
 // The line belongs to a single exchange day. Never replace an existing
 // reference with a contradictory packet or infer a missing price band.
 function consistentLimits(line,prev,up,down){
   return (!up||up>prev&&(!line?.up||eq(up,line.up)))&&
     (!down||down>0&&down<prev&&(!line?.down||eq(down,line.down)))
 }
 const inBand=(price,down,up)=>Number.isFinite(price)&&price>0&&
   (!(down>0)||price>=down-1e-6)&&(!(up>0)||price<=up+1e-6);
 // The polling clock starts before the afternoon open and runs past
 // 11:30. A lunch stamp would round up into the first afternoon cell.
 // Keep actual 11:30 closes, 13:00 opens and delayed closing quotes.
 const quoteStamp=(time,until)=>time>='09:25:00'&&time<=until&&(time<='11:30:00'||time>='13:00:00');
 function putQuotes(map,prior,repair){
   let maxTime='';
   const now=clock(),live=now.active&&s.day===now.day;
   const ups=new Map(s.up.map(r=>[r.code,r])),downs=new Map(s.down.map(r=>[r.code,r])),market=marketCodes();
   for(const [c,packet] of Object.entries(map)){
     if(!market.has(c)&&!watched.has(c))continue;
     const existing=s.lines[c];
     if(!packet||!consistentLimits(existing,packet.prev,packet.up,packet.down))continue;
     // Keep the callback, board state and chart on the same limits. Do
     // not modify the original row used to verify provider timing.
     const q=(!packet.down&&existing?.down||!packet.up&&existing?.up)?
       {...packet,down:packet.down||existing.down,up:packet.up||existing.up}:packet;
     if(!Number.isFinite(q.prev)||q.prev<=0||q.day&&q.day!==s.day||q.code&&q.code!==c||
       !quoteStamp(q.time,s.day===now.day?now.time:'23:59:59'))continue;
     // Ignore inconsistent packets before updating the freshness clock.
     // No stated limits is a valid case and cannot imply a nominal 10% band.
     const {down:lower,up:upper}=q;
     if(!inBand(q.price,lower,upper))continue;
     const l=s.lines[c]??={base:q.prev,p:Array(242).fill(null)};
     const known=Three.observedTick(l);
     if(l.time&&l.time>q.time||known?.time>q.time||!eq(l.base,q.prev)||
        (known!==l.tick||known?.backup)&&known?.time===q.time&&!eq(known.price,q.price))continue;
     const changed=l.time!==q.time||(q.time>='15:00:00'?l.p?.[241]:l.tick?.price)!==q.price||
       q.down&&!l.down||q.up&&!l.up||watched.has(c)&&(eq(q.low,q.down)&&!l.downSeenAt||eq(q.high,q.up)&&!l.upSeenAt);
     // Only a dated, in-band post-match quote can witness the auction.
     // The first continuous trade can also set q.open, even hours later.
     if(!q.backup&&q.day===s.day&&q.time<'09:30:00'&&eq(q.open,q.price)&&
        (!l.auction||!eq(l.auction[1],q.price)))l.auction=[q.time,q.price];
     l.open=q.open||l.open;l.up=q.up||l.up;l.down=q.down||l.down;l.time=q.time;
     // A session extreme can verify an earlier touch, but never dates it.
     // Keep the time at which that evidence was first available to this tab.
     if(watched.has(c)){
       if(q.high>=q.price&&q.high<=q.up+.0001&&q.up>0){
         l.highFrom??=q.time;
         if(eq(q.high,q.up))l.upSeenAt??=q.time
       }else if(l.highFrom&&q.time!==l.noHigh?.at(-1))(l.noHigh??=[]).push(q.time);
       if(eq(q.price,q.down)||eq(q.low,q.down)&&q.low<=q.price)l.downSeenAt??=q.time
     }
     // Two successive HTTP snapshots can fall in one 3s cell, leaving the
     // next one blank. Keep both exchange times for the review universe.
     const priorTick=l.tick;
     if(watched.has(c)&&priorTick?.time>='09:30:00'&&priorTick.time<q.time&&
        Three.index(priorTick.time,true)===Three.index(q.time,true)&&
        Three.toSec(q.time)-Three.toSec(priorTick.time)<3){
       (l.extra3??=[]).push([priorTick.time,priorTick.price])
     }
     // The last detail may be newer than priorTick, which is deliberately
     // the last snapshot. Do not lose that detail or count it as a poll.
     if(watched.has(c)&&l.frames3){
       const slot=Three.index(q.time,true);
       if(l.frames3[slot]>0){
         const earlier=Three.hms(Three.at(slot)-(l.delays3?.[slot]||0));
         if(earlier<q.time&&earlier!==priorTick?.time&&!l.recentEdges?.some(([t])=>t===earlier))
           (l.recentEdges??=[]).push([earlier,l.frames3[slot]])
       }
     }
     recordSeal(l,q);
     sampleFrame(l,q.time,q.price);
     const i=index(q.time);
     // A quote at 10:00:45 is the current tick. Never rewrite the 10:00 historical price.
     if(q.time>='15:00:00')l.p[241]=q.price;
     else if(q.time<'09:30:00'||idx.has(q.time.slice(0,5))){
       l.tick={i,price:q.price,time:q.time};
       if(q.backup)l.tick.backup=true;
       if(watched.has(c)){
         if(Number.isFinite(q.low)&&q.low>0&&q.low<=q.price&&(!lower||q.low>=lower))l.tick.low=q.low;
         if(Number.isFinite(q.high)&&q.high>=q.price&&(!upper||q.high<=upper))l.tick.high=q.high
       }
       (l.samples??={})[index(q.time,true)]=q.price
     }
     const tm=times[i];if(tm>maxTime)maxTime=tm;
     if(q.time>quoteTime)quoteTime=q.time;
     const isRecent=live&&Model.toSec(now.time)-Model.toSec(q.time)<90;
     const row=ups.get(c)||downs.get(c)||s.yest.find(t=>t.code===c)||watched.get(c);
     if(isRecent&&row&&q.time<='15:00:00'){
       // Keep intraminute entries AND exits so two actual crossings survive a reload.
       const change=Model.pct(q.price,l.base),zone=Model.band(change);
       const atBoard=eq(q.price,q.up)?1:eq(q.price,q.down)?-1:0;
       if(zone!==l.zone||atBoard!==l.atBoard){
         (l.alertSamples??=[]).push([q.time,q.price]);
         if(prior&&zone&&l.zone!=null&&zone!==l.zone)signal({c,name:row.name,time:q.time,kind:zone>0?'涨超5%':'跌超5%',change,type:'move'});
         l.zone=zone;l.atBoard=atBoard
       }
     }
     const context={isMarket:market.has(c),isRecent,prior,tm,active:now.active};
     recordLimit(c,l,q,row,0,ups,context);
     recordLimit(c,l,q,row,2,downs,context);
     if(onSample&&changed&&isRecent&&q.time<='15:00:00'){
       if(maxTime>s.stamp)s.stamp=maxTime;
       try{
         if(onSample(s,c,q,repair?.seal(c,l,priorTick,q))===true)waitForPaint()
       }catch(e){sampleErrorUntil=Date.now()+15000;console.warn('即时信号处理失败',e)}
     }
   }
   if(maxTime>s.stamp)s.stamp=maxTime;
 }
 // A slow minute endpoint must not create a new fleet of readers per
 // refresh. Share four slots across roster edits, retries and day changes.
 // Pick the next symbol at dispatch, so a theme switch takes effect even
 // while old requests are outstanding.
 const minutes=new Set();
 let minuteDirty=false,reviewPrimed=false;
 function resetMinutes(){
   minutes.clear();minuteDirty=false;reviewPrimed=false;
   for(const key of pending)lastFetch.delete(key)
 }
 // Give a protected stock with no chart one earlier turn in the existing
 // four-reader queue. Do not retry across a break, archive switch or edit.
 function needsFirstChart(c){
   const n=clock(),l=s.lines[c];
   return n.active&&s.day===n.day&&s.day===protectedDay&&protectedCodes.includes(c)&&
     watched.has(c)&&l?.filled==null&&!l?.p?.some(p=>p>0)&&
     (n.hm>='09:30'&&n.hm<'11:30'||n.hm>='13:00'&&n.hm<'15:00')
 }
 function minuteDue(c,now){
   const last=lastFetch.get(s.day+c);
   return !last||now-last.at>=65000||last.epoch===epoch&&now>=last.retryAt&&needsFirstChart(c)
 }
 function queueMinutes(roster=codes()){
   if(paused)return;
   const now=Date.now(),end=index(s.stamp);
   for(const c of roster){
     if(!minuteDue(c,now))continue;
     const l=s.lines[c];
     if(!l||l.filled==null&&!l.p?.[0]||!l.complete&&
       (l.filled==null||l.filled<end-4||end===241&&l.filled!==241))minutes.add(c)
   }
   pumpMinutes()
 }
 function pumpMinutes(){
   while(!paused&&minutes.size&&progress<4&&[...minutes].some(c=>!pending.has(s.day+c))){
     progress++;
     loadMinutes().finally(()=>{
       progress--;
       if(!paused&&minutes.size)pumpMinutes();
       else if(!progress){
         if(minuteDirty&&!paused){minuteDirty=false;save()}
         tickStatus()
       }
     })
   }
 }
 async function loadMinutes(){
    while(!paused&&minutes.size){
      const day=s.day;
      // The subscription list can put plans ahead of holdings. Follow
      // the current guard's holding-first order on every free slot.
      const guarded=day===protectedDay&&protectedCodes.find(code=>minutes.has(code)&&!pending.has(day+code));
      let c=guarded,priority=-1;
      if(!guarded)for(const code of minutes){
        if(pending.has(day+code))continue;
        const rank=preferred.has(code)?3:urgent.has(code)?2:watched.has(code)?1:0;
        if(rank>priority){c=code;priority=rank;if(rank===3)break}
      }
      if(!c)return;
      minutes.delete(c);
      if(!wanted(c)||pending.has(day+c)||floorChecks.has(c)||floorChecks.has('minute:'+c)||
         !minuteDue(c,Date.now()))continue;
      const prior=lastFetch.get(day+c),request={at:Date.now()};
      const first=guarded&&!prior&&needsFirstChart(c);
      const retry=prior&&request.at-prior.at<65000;
      const id=epoch,current=s,line=s.lines[c];
      pending.add(day+c);lastFetch.set(day+c,request);
      try{
       const m=await Feeds.minute(c,day,r=>{
         if(line&&current===s&&id===epoch&&(!retry||needsFirstChart(c)))acceptFloorQuote(c,line,r)
       });
       if(paused||id!==epoch||current!==s||!wanted(c)||s.day!==day||m.day!==day||c!==m.code||!m.prev)continue;
       if(retry&&!needsFirstChart(c))continue;
       const l=s.lines[c]??={base:m.prev,p:Array(242).fill(null)};
       if(!eq(l.base,m.prev)||!consistentLimits(l,m.prev,m.limitUp,m.limitDown))continue;
       let changed=!!(m.limitUp&&m.limitUp!==l.up||m.limitDown&&m.limitDown!==l.down);
       l.up=m.limitUp||l.up;l.down=m.limitDown||l.down;
       const end=index(s.stamp);
       let latest=-1;
       const now=clock();
       for(const [t,p] of m.points){
         const i=idx.get(t);if(i==null||!inBand(p,l.down,l.up)||s.day===now.day&&t>now.hm)continue;
         if(l.p[i]!==p)changed=true;
         l.p[i]=p;
         latest=Math.max(latest,i)
       }
       // A delayed partial chart may fill holes without moving the
       // last known minute backwards or undoing a complete close.
       if(latest>=0&&latest>=(l.filled??0)){
         if(l.filled!==latest||times[latest]>s.stamp)changed=true;
         l.filled=latest;l.complete=latest===241;if(times[latest]>s.stamp)s.stamp=times[latest]
       }
       if(changed){
         minuteDirty=true;
         // An unrelated stock's minute history is not a review input.
         // Still redraw if the session clock advances or it is watched.
         if(!reviewFocus||watched.has(c)||preferred.has(c)||latest>end)schedule()
       }
      }catch(error){
       if(first&&error?.transient&&!paused&&id===epoch&&current===s&&needsFirstChart(c)){
         request.epoch=id;
         request.retryAt=Math.max(request.at+8000,Date.now()+1000)
       }
      }finally{pending.delete(day+c)}
      await new Promise(r=>setTimeout(r,95));
    }
 }
 const boardState=()=>new Map([...s.up.map(r=>['0'+r.code,r.liveState??r.sealed]),...s.down.map(r=>['2'+r.code,r.liveState??!r.opened])]);
 function resetLane(group){
   clearTimeout(group.timer);
   Object.assign(group,lane())
 }
 function cancelQuotes(){
   if(minuteDirty)save();
   flushStartup();resetMinutes();
   clearFloorQueue();clearDeferred();
   checkedStalls=new WeakMap();
   receipts=new WeakMap();
   epoch++;lanes.forEach(resetLane);lastPoll=0;
   probing.clear();waveProbes.clear();waiting.clear();starts.length=0
 }
 function openDay(day){
   if(minuteDirty)save();
   flushStartup();resetMinutes();
   clearFloorQueue();floorAfter.clear();clearDeferred();
   receipts=new WeakMap();
   probing.clear();waveProbes.clear();waiting.clear();slowPages.clear();starts.length=0;gaps.clear();probeAfter.clear();probePause=0;
   resetLane(marketLane);
   for(const group of [priority,following])if(group.day!==day)resetLane(group);
   s={day,prevDay:'',up:[],yest:[],down:[],lines:{},stamp:'',log:[]};
   quoteTime='';yTry=0;nextConceptCheck=0;slow=0;network=false;
 }
 const urgentCodes=()=>[...new Set([...(protectedDay===clock().day?protectedCodes:[]),...urgent])]
   .filter(c=>urgent.has(c)&&watched.has(c));
 function ensurePriority(){
   if(!urgent.size)return;
   for(const group of [priority,following])if(!group.timer&&!group.reading)
     pollQuotes(network?boardState():null,true,group)
 }
 // When two snapshots advance normally but one is already five seconds
 // old on receipt, the next request may be landing just before a new
 // batch. Rephase against a faster member of the same group. This
 // does not update any quote, bypass freshness or add a parallel request.
 function teamAdvance(group,day,begin,quotes,start){
   const prior=group.teamClock,seen=group.teamClock=new Map(),cost=Date.now()-begin;
   const second=group.teamStep;
   group.teamStep=false;
   if(!monitorSets.length||cost<=0||cost>=quoteInterval||begin<group.teamAfter)return 0;
   const steady=new Map(),members=new Set(monitorSets.flat());
   // A follower can decide a split. Only use the selected review group,
   // and only when two of its actual cores corroborate the earlier clock.
   const focused=reviewFocus&&monitorSets.some(team=>team.every(c=>preferred.has(c)));
   const peers=focused?[...preferred].filter(c=>!members.has(c)):[];
   for(const c of [...members,...peers]){
     const q=quotes[c],l=s.lines[c];
     if(!q||!l||!watched.has(c)||q.day!==day||q.code!==c||!q.time||
        q.time<'09:30:00'||q.time>'14:56:57'||q.time>'11:29:57'&&q.time<'13:00:00'||
        q.time<'13:00:00'&&start>41400000||l.tick?.time!==q.time||
        !eq(l.tick.price,q.price)||!eq(q.prev,l.base)||Three.observedTick(l)!==l.tick)continue;
     const stamp=Three.toSec(q.time)*1000,age=start-stamp;
     if(age<0||age>=2*quoteInterval)continue;
     seen.set(c,{l,stamp});
     const prev=prior.get(c);
     if(prev?.l===l&&stamp-prev.stamp===quoteInterval)steady.set(c,age)
   }
   let advance=0;
   for(const team of monitorSets){
     const ages=team.map(c=>steady.get(c)).filter(Number.isFinite);
     const fast=Math.min(...ages),slow=Math.max(...ages);
     if(fast>=quoteInterval||slow-fast>=quoteInterval||slow===fast||
        slow+cost<(second?4500:5000))continue;
     // Reserve 750 ms for a trade check and paint, but never
     // move ahead of the last corroborated publication boundary.
     const margin=Math.max(800,4250-cost-(slow-fast));
     advance=Math.max(advance,Math.min(fast-margin,quoteInterval-cost-250))
   }
   if(!advance&&peers.length)for(const team of monitorSets){
     if(!team.every(c=>preferred.has(c)))continue;
     const ages=team.map(c=>steady.get(c));
     const fast=ages[0];
     if(!(fast<quoteInterval)||!ages.every(age=>age===fast))continue;
     if(peers.some(c=>steady.get(c)>fast&&steady.get(c)-fast<quoteInterval&&steady.get(c)+cost>=4750))
       advance=Math.max(advance,Math.min(600,fast-1500,quoteInterval-cost-250))
   }
   // Leave room for the two-second per-stock proof cooldown. Split
   // larger corrections between two successive, corroborated batches.
   if(advance>0){
     if(advance>900&&!second)group.teamStep=true;
     else group.teamAfter=begin+12000
   }
   return Math.min(900,advance)
 }
 // A fixed interval can repeatedly request the previous print just before
 // the next one is published. At the floor that leaves too little time
 // for a slow response. Reserve 4.8 s for transport and 0.2 s for paint.
 // Use two consecutive ticks of the same stock. On a cold start require
 // two other accepted stocks to corroborate its exchange timestamp.
 // This changes scheduling only, never evidence or alarm time.
 function phaseAdvance(group,day,begin,quotes){
   const prior=group.nearClock,seen=group.nearClock=new Map();
   if(!quotes||day!==s.day||protectedDay!==day||begin<group.adjustAfter){
     group.teamClock.clear();group.teamStep=false;return 0
   }
   const budget=2000,start=(begin+QuoteClock.shift()+28800000)%86400000;
   group.edge=null;
   let advance=0,clocks;
   for(const c of new Set([...protectedCodes,...coreCodes])){
     const q=quotes[c],l=s.lines[c];
     if(!q||!l||!watched.has(c)||q.day!==day||q.code!==c||!q.time||
        q.time<'09:30:00'||q.time>'14:56:57'||q.time>'11:29:57'&&q.time<'13:00:00'||
        !(q.down>0&&q.price>q.down&&q.price-q.down<=l.base*.01+1e-8)||
        !eq(q.prev,l.base)||!eq(q.down,l.down)||l.tick?.time!==q.time||
        !eq(l.tick.price,q.price)||Three.observedTick(l)!==l.tick)continue;
     const stamp=Three.toSec(q.time)*1000,age=start-stamp;
     // An entire batch can be one update behind. Its update cadence can
     // still be corroborated but its stale prices cannot confirm a move.
     // Never chase a frozen clock across the lunch or opening boundary.
     if(age<budget||age>=2*quoteInterval||age%quoteInterval<budget||
        q.time<'13:00:00'&&start>41400000)continue;
     seen.set(c,{l,stamp});
     const prev=prior.get(c);
     // With no other usable tick, a newly observed near-limit quote
     // already five seconds old warrants one earlier check on its own.
     // Do not keep chasing repeats, or treat this as a new observation.
     if(!prev&&age>=5000){
       advance=Math.max(advance,age%quoteInterval-budget);
       continue
     }
     if(!prev&&!clocks){
       clocks=new Map();
       for(const [code,r] of Object.entries(quotes)){
         const line=s.lines[code];
         if(!r||!line?.tick||!watched.has(code)||r.code!==code||r.day!==day||
            r.time!==line.tick.time||!eq(r.price,line.tick.price)||!eq(r.prev,line.base)||
            Three.observedTick(line)!==line.tick)continue;
         clocks.set(r.time,(clocks.get(r.time)||0)+1)
       }
     }
     if(prev?prev.l===l&&stamp-prev.stamp===quoteInterval:clocks.get(q.time)>=3){
       // One cent above the floor and the next exchange tick already
       // due in transit. Reserve another round-trip for a repeated old
       // quote. Only use a corroborated fresh clock, never a stale batch.
       const elapsed=Date.now()-begin;
       const tight=age<quoteInterval&&q.price-q.down<=.0100001&&elapsed>=600&&
         age+elapsed>=quoteInterval&&elapsed<quoteInterval;
       const shift=age%quoteInterval-(tight?800:budget);
       if(tight&&shift>advance)group.edge={c,l,time:q.time,expected:begin+quoteInterval-age};
       advance=Math.max(advance,shift)
     }
   }
   if(advance>0)group.adjustAfter=begin+12000;
   if(!advance&&!seen.size)return teamAdvance(group,day,begin,quotes,start);
   group.teamClock.clear();group.teamStep=false;
   return advance
 }
 // Disjoint clocks with three normal HTTP workers. Reserve the first 80-name batch
 // for the highest-ranked review stocks, not the head of the market. Neither
 // a pending pool request nor a slow market batch can delay the next review
 // sample. A code changing lanes cannot be requested by two lanes.
 function pollQuotes(prior,automatic=false,group=marketLane,prefetched=null){
   if(group.reading)return group.reading;
   clearTimeout(group.timer);group.timer=0;
   const fast=group!==marketLane,begin=prefetched?.begin??Date.now(),n=clock();
   const round={begin,lane:group===priority?'priority':'following'};
   const day=fast?n.day:s.day;
   if(paused||automatic&&(!n.active||n.day!==day))return;
   const high=n.active?urgentCodes():[],reserved=new Set(high);
   const roster=group===priority?high.slice(0,80):fast?high.slice(80):codes().filter(c=>!reserved.has(c));
   const list=roster.filter(c=>(!prefetched||prefetched.codes.has(c))&&
     !lanes.some(other=>other!==group&&other.codes.has(c)));
   // An extra observation or the current market chart can be well past
   // the first 80 names. Reorder only the existing market batches. Never
   // displace the protected review roster or subscribe an extra symbol.
   if(!fast&&list.length>80){
     const rank=c=>watched.has(c)?2:preferred.has(c)?1:0;
     list.sort((a,b)=>rank(b)-rank(a))
   }
   if(!list.length){
     group.errors=[];
     if(fast&&roster.length)group.timer=setTimeout(()=>{group.timer=0;ensurePriority()},250);
     return
   }
   if(group.day!==day){group.quick=0;group.retryAfter=0}
   group.day=day;
   group.codes=new Set(list);
   const workers=fast?1:3-Math.min(2,Math.ceil(high.length/80));
   const valid=()=>!paused&&group.reading===task&&day>=s.day;
   lastPoll=begin;
   let streamed=false;
   function deliver(q,replacement=false,blank=[]){
     if(!valid())return;
     streamed=true;
     if(day!==s.day){
       // Only an exchange-dated same-day quote can start a new session
       // before the public pool arrives. Never roll over on a timer alone.
       const now=clock();
       if(!fast||day!==now.day||!now.active||!Object.entries(q).some(([c,r])=>
         watched.has(c)&&r?.day===day&&r.code===c&&quoteStamp(r.time,now.time)&&
         Number.isFinite(r.prev)&&r.prev>0&&consistentLimits(null,r.prev,r.up,r.down)&&inBand(r.price,r.down,r.up)))return;
       openDay(day);prior=null
     }
     // The 80-symbol boundary controls transport only. A core in a
     // subsequent batch must establish the same continuity as the first.
     const before=automatic&&fast&&Feeds.recent?
       new Map([...Object.keys(q),...blank].filter(c=>!replacement||!repair?.assigned.has(c)).map(c=>{
         const l=s.lines[c];
         return [c,l?.confirmedPrint?.group?Three.observedTick(l):l?.tick]
       })):null;
     putQuotes(q,prior,replacement?repair:null);
     // Finish against this batch, not the end of an arbitrarily long
     // roster. Later original batches must still check their own gaps.
     if(replacement){repair?.finish();group.retryUntil=0}
     if(before?.size)checkIntervals(before,day,round);
     if(fast&&quoteTime){
       if(!network){network=true;tickStatus()}
       // A fast pool sets network=true before the first review quote.
       // Start the visible history on that quote in either arrival order,
       // without waiting for every page of unrelated market quotes.
       if(!reviewPrimed&&reviewFocus&&busy&&watched.size){
         reviewPrimed=true;
         queueMinutes(watched.keys())
       }
     }
     // A cold/manual poll can have several slow pages. Release the
     // visible batch now and let the normal paint timer coalesce the rest.
     if(automatic||list.length>80&&Object.keys(q).some(c=>watched.has(c)||preferred.has(c)))schedule(fast)
   }
   // Protect both review lanes against a single hung packet. After
   // a sub-600ms reply leave room for recovery within this poll. Two
   // consecutive fast replies allow more margin for layout on large days.
   const armed=!prefetched&&fast&&automatic&&begin>=group.retryAfter;
   let retried=false,repair,arrived,phaseQuotes;
   const recovery=armed?{
     timeout:group.quick>=2?850:group.quick?1100:4800,
     arrived(){arrived=Date.now()},
     reserve(missing){
       const now=clock(),ms=Date.now(),remaining=begin+quoteInterval-250-ms;
       if(retried||!valid()||!now.active||now.day!==day||remaining<350)return 0;
       retried=true;group.quick=0;group.retryAfter=ms+12000;
       // A fast partial batch and its retry often arrive one frame
       // apart. Don't block the retry on a full-day chart computation.
       group.retryUntil=elapsed()+Math.min(220,remaining);
       repair=recoverPrints(missing,day);
       return remaining
     }
   }:null;
   const outstanding=fast&&automatic&&Feeds.recent?new Set(list):null;
   // Anchor the pool window to the exchange quote, not the HTTP timeout.
   // A normally completed request retires this reservation via onSettled.
   if(outstanding&&Feeds.floorPool)stalledFloors(day,list,outstanding);
   const onSettled=outstanding?codes=>{
     for(const c of codes){
       outstanding.delete(c);
       // onBatch runs synchronously after transport settlement. Keep
       // a completed page through that callback, never into a new poll.
       if(slowPages.get(c)?.pending===outstanding)Promise.resolve().then(()=>{
         if(slowPages.get(c)?.pending===outstanding)slowPages.delete(c)
       })
     }
   }:null;
   // Pull the primary query forward without querying the trade page
   // before the same publication window as an ordinary adjusted poll.
   const edge=fast&&automatic&&begin<group.adjustAfter&&group.edge;
   const phase=edge?(begin-edge.expected)%quoteInterval:0;
   const early=edge&&phase>=0&&phase<2000?2000-phase:0;
   const slowDelay=1550+early;
   const slowCheck=outstanding&&setTimeout(()=>{if(valid())checkDelayed(day,outstanding,round)},Math.max(0,begin+slowDelay-Date.now()));
   // A multi-stock batch can still be waiting for the previous publication
   // when the next 3 s slot opens. Preserve both slots, including a brief
   // floor that reopens before the second response. Only start the next
   // scheduled batch once. If the first returns the identical old
   // tick and the second is still pending three seconds later, keep
   // one last regular slot. Never allow three in flight. Measure
   // from the corroborated exchange slot, not from the previous HTTP
   // start. Leave 60 ms for the boundary and at least 1.55 s for the
   // running request. A repeated price still needs independent proof.
   const slotDelay=prefetched?quoteInterval+4:Math.max(1550,quoteInterval-phase+60);
   let nextBatch;
   const denied=status=>{
     nextBatchAfter=Math.max(nextBatchAfter,Date.now()+100000);
     if(status===403||status===429)probePause=Math.max(probePause,nextBatchAfter)
   };
   const onMissing=fast&&automatic?codes=>{if(valid())stalledFloors(day,codes)}:null;
   const keepSlot=(!prefetched||prefetched.repeat)&&early&&list.length>1&&list.length<=80&&outstanding&&setTimeout(()=>{
     const at=Date.now(),now=clock(),{c,l}=edge,q=Three.observedTick(l);
     // A denial or another lane changing the cooldown cancels this
     // reservation. A different quote also ends the old-price check.
     const reservedSlot=prefetched?.repeat&&nextBatchAfter===begin+12000&&
       q===prefetched.repeat&&at>=begin+quoteInterval;
     if(!valid()||!outstanding.has(c)||at<nextBatchAfter&&!reservedSlot||at<probePause||at>=group.adjustAfter||
        !now.active||day!==now.day||day!==s.day||day!==protectedDay||!watched.has(c)||
        !urgent.has(c)||!protectedCodes.includes(c)&&!coreCodes.includes(c)||
        s.lines[c]!==l||!q||q!==l.tick||!(q.price>l.down&&q.price-l.down<=.0100001)||
        q.time<'09:30:00'||q.time<'13:00:00'&&now.time>'11:30:00'||now.time>'14:57:00')return;
     const codes=list.filter(code=>urgent.has(code)&&watched.has(code));
     if(codes.length<2)return;
     nextBatchAfter=at+12000;
     const sources=new Map(codes.map(code=>[code,Three.observedTick(s.lines[code])]));
     let blanks=[];
     // Freeze the latest possible exchange time at receipt. Waiting for
     // the older request must not make a future time appear legitimate.
     const result=Feeds.quotes(codes,day,{workers:1,onDenied:denied,markOmitted:true,
       onBatch:(_,replacement,empty)=>{blanks=empty||[]}
     }).then(quotes=>{
       const n=clock();
       return n.active&&n.day===day?{quotes,blanks,until:n.time}:null
     }).catch(()=>null);
     // Only this slot moves forward. Otherwise every subsequent poll
     // can stay just ahead of publication and read the preceding quote.
     nextBatch={begin:at,resume:prefetched?prefetched.resume+quoteInterval:begin+2*quoteInterval,codes:new Set(codes),sources,result}
   },Math.max(0,begin+slotDelay-Date.now()));
   const task=Promise.resolve().then(async()=>{
     if(!valid())return {};
     if(!prefetched)return Feeds.quotes(list,day,{workers,onBatch:deliver,recovery,onSettled,onDenied:denied,onMissing});
     const packet=await prefetched.result,part={};
     if(!valid()||!packet||day!==s.day||clock().day!==day)return part;
     const {quotes,blanks,until}=packet,empty=[];
     for(const c of list){
       if(!watched.has(c)||!urgent.has(c))continue;
       if(blanks.includes(c)){empty.push(c);continue}
       const q=quotes[c],l=s.lines[c],last=Three.observedTick(l);
       if(!q||q.day!==day||q.code!==c||q.time>until)continue;
       if(last&&q.time<last.time){
         // The later request can see an earlier exchange tick. Retain
         // that floor only inside a consistent, bounded interval. Never
         // rewind the price or treat a snapshot as a transaction page.
         const from=prefetched.sources.get(c)?.time;
         if(from&&from<q.time&&last===l.tick&&last.time<='14:57:00'&&
            !(from<'13:00:00'&&last.time>'11:30:00')&&Three.toSec(last.time)-Three.toSec(from)<=12&&
            eq(q.prev,l.base)&&eq(q.down,l.down)&&eq(q.up,l.up)&&eq(q.price,l.down)&&
            eq(q.low,l.down)&&eq(last.low,l.down)&&!conflicts(l,q.time,q.price))
           mergeGap(c,l,from,last.time,[[q.time,q.price]],Date.now(),{snapshot:true});
         continue
       }
       part[c]=q
     }
     deliver(part,false,empty);
     return part
   }).then(q=>{
     if(!valid())return;
     // Adapters predating the streaming callback return one aggregate.
     if(!streamed)deliver(q);
     if(fast&&automatic&&!retried)phaseQuotes=q;
     const missing=list.filter(c=>watched.has(c)&&!q[c]).length;
     if(fast)group.quick=!retried&&Object.keys(q).length&&(arrived??Date.now())-begin<=600?group.quick+1:0;
     repair?.finish();
     group.errors=[];
     if(Object.keys(q).length<list.length)group.errors.push('同日报价 '+Object.keys(q).length+'/'+list.length);
     if(missing)group.errors.push('监测名单中 '+missing+' 只暂缺同日报价');
     if(n.active&&n.day===s.day&&(!quoteTime||index(n.hm)-index(quoteTime)>2))group.errors.push('报价时间待核验');
     if(automatic&&day===s.day)save()
   }).catch(()=>{if(valid()){group.quick=0;group.errors=['同日报价暂缺']}}).finally(()=>{
     clearTimeout(keepSlot);clearTimeout(slowCheck);if(outstanding?.size)onSettled(outstanding);
     if(!valid())return;
     group.retryUntil=0;
     group.reading=null;group.codes.clear();
     const now=clock();
     if(now.active&&day===now.day){
       const advance=fast&&automatic?phaseAdvance(group,day,begin,phaseQuotes):0;
       const hot=fast&&automatic&&begin<group.adjustAfter&&group.edge;
       const q=hot&&phaseQuotes?.[hot.c];
       const validEdge=q&&q.code===hot.c&&q.day===day&&day===protectedDay&&watched.has(hot.c)&&
         (protectedCodes.includes(hot.c)||coreCodes.includes(hot.c))&&s.lines[hot.c]===hot.l&&
         q.time===hot.l.tick?.time&&Three.observedTick(hot.l)===hot.l.tick&&eq(q.price,hot.l.tick.price)&&
         eq(q.prev,hot.l.base)&&eq(q.down,hot.l.down)&&q.price>hot.l.down&&q.price-hot.l.down<=.0100001;
       // If we reached the server before it published the next tick,
       // fall back once to the previous schedule. Keep this protection
       // on subsequent ticks too. Do not chase a frozen clock.
       const repeat=validEdge&&edge===hot&&early&&
         (begin+QuoteClock.shift()+28800000)%86400000-Three.toSec(q.time)*1000===quoteInterval+phase;
       const due=validEdge&&(advance||repeat);
       if(nextBatch&&repeat&&!prefetched)nextBatch.repeat=hot.l.tick;
       // A queued batch may itself precede publication. Let that batch
       // verify its own timestamp before retiring the one-off retry.
       if(edge&&(!validEdge||repeat&&!nextBatch))group.edge=null;
       let next=repeat?begin+early:prefetched?.resume??(edge?.restore||begin+quoteInterval-advance);
       if(edge?.restore)group.edge=null;
       // A completed overlap still carries the original one-cent quote.
       // Allow 0.5 s for publication, keep 3 s between starts, then
       // restore the regular phase. Never open a fourth request in flight.
       if(prefetched&&!nextBatch&&validEdge&&edge===hot&&q.time===hot.time&&
          urgent.has(hot.c)&&!repeat&&Date.now()>=probePause&&now.time<='14:57:00'&&
          !(q.time<'13:00:00'&&now.time>'11:30:00')){
         hot.restore=next+quoteInterval;
         next=Math.min(next,begin+quoteInterval+Math.max(0,500-phase))
       }
       const delay=next-Date.now();
       // With the previous request settled, start the overdue poll
       // before history storage and chart work can occupy the UI thread.
       if(nextBatch)pollQuotes(network?boardState():null,true,group,nextBatch);
       else if(due&&delay<=0)pollQuotes(network?boardState():null,true,group);
       else group.timer=setTimeout(()=>pollQuotes(network?boardState():null,true,group),Math.max(due?1:250,delay))
     }
     if(automatic)tickStatus()
   });
   group.reading=task;
   return task
 }
 async function refresh(manual=false,background=false){
   if(busy||paused)return;
   busy=true;clearTimeout(timer);tickStatus();
   if(manual&&urgent.size&&clock().active){
     const prior=network?boardState():null;
     for(const lane of [priority,following])pollQuotes(prior,true,lane)
   }else ensurePriority();
   const n=clock(),begin=Date.now(),id=epoch;let errors=[];
   try{
     let p;
     try{
       p=await Feeds.pools(sealReceiver(n.day));
       if(!p||p.day<s.day||p.day>n.day||!Array.isArray(p.up))throw Error('交易日异常');
       if(!p.up.length&&s.day===p.day&&s.up.length)errors.push('触板池为空，保留此前记录');
     }catch{p=null;errors.push('股池更新失败，保留上次记录')}
     if(paused||epoch!==id)return;
     if(p&&p.day!==s.day)openDay(p.day);
     const fresh=s.day===n.day&&n.active;
     // Priority quotes may connect before the first pool. Never announce a
     // historical catch-up of the entire pool as fresh individual changes.
     const prior=slow&&fresh?boardState():null;
     const observed=fresh?clock().time:(p?.stamp||s.stamp||'15:00')+':00';
     if(p){
       errors.push(...p.warnings||[]);
       s.up=mergePool(s.up,p.up,0,observed,!!prior);
       s.down=mergePool(s.down,p.down,2,observed,!!prior);
       if(p.down==null)errors.push('跌停池暂缺');
       if(p.stamp&&p.stamp>s.stamp&&p.stamp<='15:00'&&(!fresh||p.stamp<=clock().hm))s.stamp=p.stamp;
       s.poolStamp=p.stamp||'';
       s.poolSources=p.poolSources||null;
       s.marketLimits=p.marketLimits?.day===p.day?p.marketLimits:null;
       if(fresh&&p.stamp&&index(n.hm)-index(p.stamp)>3)errors.push('短线侠时标滞后');
       network=true;slow=Date.now();
     }
     if(!s.stamp)s.stamp=fresh?times[index(n.hm)]:'09:30';
     if(!s.yest.length&&(manual||Date.now()-yTry>60000)){
       const day=s.day,session=s,attempt=yTry=Date.now();
       // Returning to history invalidates this refresh. Let the next
       // live cycle try again once this old request has settled.
       const valid=()=>{
         if(s!==session||attempt!==yTry)return false;
         if(!paused&&epoch===id)return true;
         yTry=0;return false
       };
       Feeds.yesterday(day,seed).then(y=>{
         if(!valid()||!y.day||y.day>=day||!y.rows?.length)return;
         s.yest=y.rows;s.prevDay=y.day;s.prevSource=y.source||'上一交易日涨停池';
         enrichYesterday();
         failures=failures.filter(f=>f!=='昨封池待核验');save();schedule();queueMinutes();
         if(!busy&&!paused)refresh(false,true);
       }).catch(()=>{if(valid()){failures.push('昨封池请求失败');tickStatus()}})
     }
     if(!s.yest.length)errors.push('昨封池待核验');
     else enrichYesterday();
     if(p)schedule();
     const list=codes(),current=s;
     const independent=background&&fresh&&(marketLane.timer||marketLane.reading);
     const verifiedSince=independent?Date.now()-2*quoteInterval:begin;
     if(!independent&&list.length&&(fresh||p||manual)){
       // Edits made while waiting for the pool are already included in
       // this new batch. Only a later edit needs another immediate poll.
       if(!marketLane.reading)watchDirty=false;
       await pollQuotes(prior)
     }
     if(paused||epoch!==id||s!==current)return;
     if(p){
       for(const [j,rows] of [[0,p.up],[2,p.down||[]]]){
         const set=new Map((j===0?s.up:s.down).map(r=>[r.code,r]));
         for(const row of rows){
           const r=set.get(row.code),l=s.lines[row.code];
           if(fresh&&!(r.verifiedAt>=verifiedSince)){
             stateChange(r,j,j===0?row.sealed:true,observed,prior?.get(j+row.code));
           }
         }
       }
     }
     if(p?.down){
       const inPool=new Set(p.down.map(r=>r.code));
       for(const r of s.down){
         if(!inPool.has(r.code)&&!(r.verifiedAt>=verifiedSince)&&r.liveState!==false&&!r.opened)r.unknown=true;
       }
       if(s.down.some(r=>r.unknown))errors.push('部分跌停状态待核');
     }
     if(s.day<n.day&&n.active)errors.push('尚未收到今日行情');
     if(watched.size||s.day!==seed.day||list.some(c=>!s.lines[c]?.p?.[0]))queueMinutes();
     if(fresh)repairFrames();
     // A failed background pool poll with no market-lane quotes must
     // not queue a second full-day rebuild ahead of the priority quote.
     // With no pool and no quote request the old session is unchanged.
     // Do not let a deferred write of the bundled fallback overwrite a
     // more recent observation on reload.
     if(p||manual||fresh&&(!urgent.size||!independent&&list.some(c=>!urgent.has(c)))){save();schedule()}
   }catch(e){errors.push('部分数据异常，稍后重试');console.warn(e)}
   finally{
     busy=false;failures=[...new Set(errors.filter(f=>f!=='昨封池待核验'||!s.yest.length))];tickStatus();
     if(!paused){
       const immediate=watchDirty,now=clock(),t=Model.toSec(now.time);
       watchDirty=false;
       const idle=Math.min(90000,...[33900,46740].filter(x=>x>t).map(x=>(x-t)*1000));
       const delay=now.active?Math.max(3000,10000-(Date.now()-begin)):idle;
       timer=setTimeout(()=>refresh(false,!immediate),immediate?0:delay)
     }
   }
 }
 return {get session(){return s},refresh,urgent(list){
     urgent=new Set([...(list||[])].filter(c=>typeof c==='string'&&/^\d{6}$/.test(c)));
     if(started&&!paused)ensurePriority()
   },watch(rows){
     const next=new Map((rows||[]).filter(r=>r&&/^\d{6}$/.test(r.code)).map(r=>[r.code,{code:r.code,name:r.name||r.code}]));
     const added=[...next.keys()].filter(c=>!watched.has(c));
     const changed=added.length||next.size!==watched.size;
     watched=next;
     for(const c of added){lastFetch.delete(s.day+c);tradeFetch.delete(s.day+c)}
     if(started&&!paused){
       ensurePriority();
       if(!changed&&network&&(marketLane.reading||marketLane.timer)&&s.day===clock().day&&clock().active)return;
       queueMinutes();if(busy)watchDirty=true;else refresh(true)
     }
   },prefer(rows,review=false){reviewFocus=review;preferred.clear();rows.forEach(r=>preferred.add(r.code))},
   inspect,evidence,
   checking(day,cores,since){
     if(day!==s.day||paused)return false;
     let pending=false;
      if(since)for(const {code} of cores)if(receipts.get(s.lines[code])?.some(p=>p.disputed&&
          p.from<since&&Three.toSec(since)-Three.toSec(p.to)<9))return true;
     for(const {code} of cores)for(const gap of gaps.get(code)||[]){
       if(since&&(gap.from>=since||Three.toSec(since)-Three.toSec(gap.to)>=9))continue;
       gap.awaited=true;pending=true
     }
     return pending
   },
   guard(day,plans,cores=[],teams=[],members=[]){
     protectedDay=day;
     coreCodes=[...new Set(cores)];
     monitorSets=teams.filter(rows=>rows.length>=2).map(rows=>rows.map(r=>r.code));
     priorityCores=new Set(teams.flat().filter(r=>r.priority==='leader').map(r=>r.code));
     protectedCodes=[...plans.values()].sort((a,b)=>Number(!!b.planLabel)-Number(!!a.planLabel)).map(p=>p.code);
     breadthGroups=members.map((rows,i)=>({members:rows.map(r=>r.code),cores:teams[i].map(r=>r.code)}))
       .filter(g=>g.members.length>=3&&g.cores.length&&g.members.length>g.cores.length);
     if(breadthGroups.length)checkBreadth(day)
   },
   start(){
     started=true;paused=false;
     if(s.day===seed.day)for(const l of Object.values(s.lines))l.complete=true;
     show(s);tickStatus();ensurePriority();
     if(busy)watchDirty=true;else refresh()
   },
   stop(){paused=true;cancelQuotes();clearTimeout(timer);clearTimeout(paintJob);paintJob=0}}
}
