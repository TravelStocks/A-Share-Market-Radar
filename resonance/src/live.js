/* One browser tab samples public pools and quotes. No request is a trade. */
function marketStream(seed,show,info,signal){
 const {clock,idx,index,times,eq}=Model;
 let s=seed,network=false,busy=false,timer=0,slow=0,yTry=0,quoteTime='',progress=0,failures=[],paused=false;
 const pending=new Set(),lastFetch=new Map(),preferred=new Set(),tradeFetch=new Map();
 let loadingTrades=false,storageFull=false,archiveError=false,started=false,watchDirty=false;
 const quoteInterval=Three.step*1000;
 let quoteTimer=0,reading=null,quoteErrors=[],lastPoll=0,epoch=0;
 let watched=new Map();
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
 let paintJob;
 const schedule=()=>{if(!paused&&!paintJob)paintJob=setTimeout(()=>{paintJob=0;if(!paused)show(s)},160)};
 // A full day can exceed localStorage quotas. The IndexedDB archive holds
 // the full grid. Keep over two minutes in the synchronous startup cache
 // to bridge the archive's one-minute checkpoints, including a hard reload.
 function startupSnapshot(){
   if(typeof localArchive==='undefined'||archiveError)return s;
   const lines={};
   for(const [c,line] of Object.entries(s.lines)){
     if(!line.frames3){lines[c]=line;continue}
     const {frames3,delays3,...rest}=line,start=Math.max(0,frames3.length-44);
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
     l.frames3=merged.frames3;l.delays3=merged.delays3
   }
   schedule()
 }
 restoreFrames(s).then(keepDay);
 function save(){
   keepDay();
   try{localStorage.setItem(key,JSON.stringify(startupSnapshot()));storageFull=false}catch{storageFull=true}
 }
 function tickStatus(){
   const notes=[...failures,...quoteErrors];
   if(storageFull)notes.push('浏览器缓存空间不足');
   if(archiveError)notes.push('本机历史保存失败，请检查存储权限或可用空间');
   info({network,busy,failures:notes,quoteTime,progress,paused,checked:lastPoll||slow})
 }
 const marketCodes=()=>new Set([...s.up,...s.down,...s.yest].map(x=>x.code));
 const codes=()=>[...new Set([...marketCodes(),...watched.keys()])];
 const wanted=c=>watched.has(c)||marketCodes().has(c);
 // Check concepts for the whole closing roster, including names absent from today's
 // event feeds. Do not block the first paint or apply today's concepts to older dates.
 let nextConceptCheck=0;
 function enrichYesterday(){
   if(!Feeds.labels||s.day!==clock().day||!s.yest.length||Date.now()<nextConceptCheck)return;
   const current=s;
   nextConceptCheck=Date.now()+1800000;
   Feeds.labels(s.yest.map(r=>r.code),s.day).then(tags=>{
     if(current!==s)return;
     let changed=false;
     for(const row of current.yest){
       const names=tags.get(row.code)||[];
       if(!names.length)nextConceptCheck=Math.min(nextConceptCheck,Date.now()+180000);
       const prior=row.concepts||[],all=[...new Set([...prior,...names])];
       if(all.length!==prior.length){row.concepts=all;changed=true}
     }
     if(changed){save();schedule()}
   }).catch(()=>{if(current===s)nextConceptCheck=Date.now()+180000})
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
     const obj={...old,...r,first:old?.first||r.first,observed:old?.observed||now,
      tags:!r.tags?.length||r.industryOnly&&old?.tags?.length||j===2&&old?.tags?.length>r.tags.length?old?.tags||[]:r.tags};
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
 function sampleFrame(l,t,price){
   if(t<'09:30:00'||t>'11:30:00'&&t<'13:00:00'||t>='15:00:00'||!(price>0))return;
   const i=Three.index(t,true),age=Three.at(i)-Three.toSec(t);
   if(age<0||age>=Three.step)return;
   l.frames3??=[];l.delays3??=[];
   if(l.frames3[i]==null||l.delays3[i]>=age){l.frames3[i]=price;l.delays3[i]=age}
   if(!s.asof||t>s.asof)s.asof=t
 }
 // Recent prints repair missed polls. Keep threshold and board transitions inside
 // a bucket as well as the last trade. Only read the active day's visible universe.
 async function repairFrames(){
   if(loadingTrades||paused||!Feeds.recent||s.day!==clock().day||!clock().active)return;
   const current=s,now=Date.now(),day=s.day;
   const queue=[...new Set([...preferred,...watched.keys()])].filter(c=>wanted(c)&&s.lines[c]?.base&&now-(tradeFetch.get(day+c)||0)>100000);
   if(!queue.length)return;
   loadingTrades=true;
   async function worker(){
     while(!paused&&s===current&&queue.length){
       const c=queue.shift(),l=current.lines[c];
       if(!wanted(c)||!preferred.has(c)&&!watched.has(c))continue;
       tradeFetch.set(day+c,Date.now());
       try{
         const trades=await Feeds.recent(c,day);
         if(paused||!wanted(c)||s!==current||trades.code!==c||trades.day!==day)continue;
         const edgeMap=new Map(l.recentEdges||[]);
         let previous;
         for(const [t,price] of trades.points){
           if(t>clock().time||t<='09:30:00'||price<=0||price>l.up&&l.up>0||price<l.down)continue;
           sampleFrame(l,t,price);
           const key=Model.band(Model.pct(price,l.base))+'-'+eq(price,l.up)+'-'+eq(price,l.down);
           if(previous!=null&&key!==previous)edgeMap.set(t,price);
           previous=key
         }
         l.recentEdges=[...edgeMap].sort(([a],[b])=>a.localeCompare(b));
       }catch{/* The regular quote poll remains authoritative when details are unavailable. */}
       await new Promise(resolve=>setTimeout(resolve,200))
     }
   }
   try{await Promise.all([worker(),worker()])}
   finally{loadingTrades=false;if(s===current&&!paused){save();schedule()}}
 }
 function putQuotes(map,prior){
   let maxTime='';
   const ups=new Map(s.up.map(r=>[r.code,r])),downs=new Map(s.down.map(r=>[r.code,r])),market=marketCodes();
   for(const [c,q] of Object.entries(map)){
     if(!market.has(c)&&!watched.has(c))continue;
     if(!q.time||!q.price||!q.prev||q.time<'09:25:00'||q.time>(s.day===clock().day?clock().time:'23:59:59'))continue;
     const l=s.lines[c]??={base:q.prev,p:Array(242).fill(null)};
     if(l.time&&l.time>q.time||!eq(l.base,q.prev))continue;
     l.open=q.open||l.open;l.up=q.up||l.up;l.down=q.down||l.down;l.time=q.time;
     // A session extreme can verify an earlier touch, but never dates it.
     // Keep the time at which that evidence was first available to this tab.
     if(watched.has(c)){
       if(q.high>=q.price&&q.high<=q.up+.0001&&q.up>0){
         l.highFrom??=q.time;
         if(eq(q.high,q.up))l.upSeenAt??=q.time
       }else if(l.highFrom&&q.time!==l.noHigh?.at(-1))(l.noHigh??=[]).push(q.time);
       if(eq(q.low,q.down)&&q.low<=q.price)l.downSeenAt??=q.time
     }
     sampleFrame(l,q.time,q.price);
     const i=index(q.time);
     // A quote at 10:00:45 is the current tick. Never rewrite the 10:00 historical price.
     if(q.time>='15:00:00')l.p[241]=q.price;
     else if(q.time<'09:30:00'||idx.has(q.time.slice(0,5))){
       l.tick={i,price:q.price,time:q.time};
       (l.samples??={})[index(q.time,true)]=q.price
     }
     const tm=times[i];if(tm>maxTime)maxTime=tm;
     if(q.time>quoteTime)quoteTime=q.time;
     const isRecent=clock().active&&s.day===clock().day&&Date.parse(s.day+'T'+clock().time+'+08:00')-Date.parse(s.day+'T'+q.time+'+08:00')<90000;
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
     for(const [j,pool,limit,extreme] of [[0,ups,q.up,q.high],[2,downs,q.down,q.low]]){
       if(!limit||!row)continue;
       const hit=eq(q.price,limit);
       if(!market.has(c)){
         // Observations for watch-only names stay out of the public market pools.
         const field=j===0?'watchUp':'watchDown';
         if(isRecent&&prior&&l[field]!=null&&l[field]!==hit){
           const again=l[field+'Seen'];
           const kind=j===0?(hit?(again?'回封':'涨停'):'炸板'):(hit?(again?'再跌停':'跌停'):'撬板');
           signal({kind,name:row.name,c,time:q.time,j,price:q.price})
         }
         if(hit)l[field+'Seen']=true;
         l[field]=hit;
         continue
       }
       if(!pool.has(c)&&(hit||eq(extreme,limit))){
         const added={code:c,name:row.name,tags:row.tags,observed:q.time>'15:00:00'?'15:00:00':q.time,limit,price:q.price,sealed:hit,opened:!hit,firstOpen:!hit&&isRecent?q.time:null};
         (j===0?s.up:s.down).push(added);pool.set(c,added);
         // A session high/low alone is not a fresh limit event.
         if(isRecent&&prior&&hit){
           signal({kind:j===0?'涨停':'跌停',name:row.name,c,time:q.time,j,price:q.price})
         }
       }
       if(!pool.has(c))continue;
       const r=pool.get(c);r.limit=limit;
       if(isRecent||tm==='15:00'&&q.time>='15:00:00'||!clock().active&&tm>=s.stamp){
         stateChange(r,j,hit,isRecent?q.time:null,prior?.get(j+c),q.price);
         if(j===2)r.opened=!hit;
         r.verifiedAt=Date.now();
       }
     }
   }
   if(maxTime>s.stamp)s.stamp=maxTime;
 }
 function queueMinutes(){
   const day=s.day,now=Date.now(),end=index(s.stamp);
   const todo=codes().filter(c=>{
    if(pending.has(day+c)||now-(lastFetch.get(day+c)||0)<65000)return false;
    const l=s.lines[c];
    return !l||l.filled==null&&!l.p?.[0]||!l.complete&&
       (l.filled==null||l.filled<end-4||end===241&&l.filled!==241)
   });
   if(!todo.length)return;
   async function load(){
    while(!paused&&day===s.day&&todo.length){
      const k=todo.findIndex(c=>preferred.has(c)),c=todo.splice(k<0?0:k,1)[0];
      if(!wanted(c)||pending.has(day+c)||Date.now()-(lastFetch.get(day+c)||0)<65000)continue;
      pending.add(day+c);lastFetch.set(day+c,Date.now());
      try{
       const m=await Feeds.minute(c,day);
       if(paused||!wanted(c)||s.day!==day||m.day!==day||c!==m.code||!m.prev)continue;
       const l=s.lines[c]??={base:m.prev,p:Array(242).fill(null)};
       if(!eq(l.base,m.prev))continue;
       l.up=m.limitUp||l.up;l.down=m.limitDown||l.down;
       let latest=-1;
       for(const [t,p] of m.points){
         const i=idx.get(t);if(i==null||!Number.isFinite(p)||p<=0||s.day===clock().day&&t>clock().hm)continue;
         l.p[i]=p;
         latest=Math.max(latest,i)
       }
       if(latest>=0){l.filled=latest;l.complete=latest===241;if(times[latest]>s.stamp)s.stamp=times[latest]}
       schedule()
      }catch{}finally{pending.delete(day+c)}
      await new Promise(r=>setTimeout(r,95));
    }
   }
   progress++;
   Promise.all(Array.from({length:5},load)).finally(()=>{progress--;save();schedule();tickStatus()});
 }
 const boardState=()=>new Map([...s.up.map(r=>['0'+r.code,r.liveState??r.sealed]),...s.down.map(r=>['2'+r.code,r.liveState??!r.opened])]);
 // Quote requests have their own clock. A slow pool, concept lookup or
 // historical backfill must never stall sampling or create overlapping polls.
 function pollQuotes(prior,automatic=false){
   if(reading)return reading;
   clearTimeout(quoteTimer);quoteTimer=0;
   const current=s,id=epoch,list=codes(),begin=Date.now(),n=clock();
   if(paused||!list.length||automatic&&(!n.active||n.day!==s.day))return;
   const valid=()=>!paused&&id===epoch&&s===current;
   lastPoll=begin;
   reading=Promise.resolve().then(()=>Feeds.quotes(list,current.day)).then(q=>{
     if(!valid())return;
     putQuotes(q,prior);
     const missing=[...watched.keys()].filter(c=>!q[c]&&list.includes(c)).length;
     quoteErrors=[];
     if(Object.keys(q).length<list.length)quoteErrors.push('同日报价 '+Object.keys(q).length+'/'+list.length);
     if(missing)quoteErrors.push('监测名单中 '+missing+' 只暂缺同日报价');
     if(n.active&&n.day===s.day&&(!quoteTime||index(n.hm)-index(quoteTime)>2))quoteErrors.push('报价时间待核验');
     if(automatic){save();schedule()}
   }).catch(()=>{if(valid())quoteErrors=['同日报价暂缺']}).finally(()=>{
     if(!valid())return;
     reading=null;
     const now=clock();
     if(now.active&&s.day===now.day){
       quoteTimer=setTimeout(()=>pollQuotes(network?boardState():null,true),Math.max(250,quoteInterval-(Date.now()-begin)))
     }
     if(automatic)tickStatus()
   });
   return reading
 }
 function cancelQuotes(){
   epoch++;clearTimeout(quoteTimer);quoteTimer=0;reading=null;quoteErrors=[];lastPoll=0
 }
 async function refresh(manual=false,background=false){
   if(busy||paused)return;
   busy=true;clearTimeout(timer);tickStatus();
   const n=clock(),begin=Date.now(),id=epoch;let errors=[];
   try{
     let p;
     try{
       p=await Feeds.pools();
       if(!p||p.day<s.day||p.day>n.day||!Array.isArray(p.up))throw Error('交易日异常');
       if(!p.up.length&&s.day===p.day&&s.up.length)errors.push('触板池为空，保留此前记录');
     }catch{p=null;errors.push('股池更新失败，保留上次记录')}
     if(paused||epoch!==id)return;
     if(p&&p.day!==s.day){
       cancelQuotes();
       s={day:p.day,prevDay:'',up:[],yest:[],down:[],lines:{},stamp:'',log:[]};
       quoteTime='';yTry=0;nextConceptCheck=0;network=false;
     }
     const fresh=s.day===n.day&&n.active;
     const prior=network&&fresh?boardState():null;
     const observed=fresh?clock().time:(p?.stamp||s.stamp||'15:00')+':00';
     if(p){
       errors.push(...p.warnings||[]);
       s.up=mergePool(s.up,p.up,0,observed,!!prior);
       s.down=mergePool(s.down,p.down,2,observed,!!prior);
       if(p.down==null)errors.push('跌停池暂缺');
       if(p.stamp&&p.stamp>s.stamp&&p.stamp<='15:00'&&(!fresh||p.stamp<=clock().hm))s.stamp=p.stamp;
       s.poolStamp=p.stamp||'';
       if(fresh&&p.stamp&&index(n.hm)-index(p.stamp)>3)errors.push('短线侠时标滞后');
       network=true;slow=Date.now();
     }
     if(!s.stamp)s.stamp=fresh?times[index(n.hm)]:'09:30';
     if(!s.yest.length&&(manual||Date.now()-yTry>60000)){
       yTry=Date.now();const day=s.day;
       Feeds.yesterday(day,seed).then(y=>{
         if(day!==s.day||!y.day||y.day>=day||!y.rows?.length)return;
         s.yest=y.rows;s.prevDay=y.day;s.prevSource=y.source||'上一交易日涨停池';
         enrichYesterday();
         failures=failures.filter(f=>f!=='昨封池待核验');save();schedule();queueMinutes();
         if(!busy&&!paused)refresh(false,true);
       }).catch(()=>{if(day===s.day){failures.push('昨封池请求失败');tickStatus()}})
     }
     if(!s.yest.length)errors.push('昨封池待核验');
     else enrichYesterday();
     if(p)schedule();
     const list=codes();
     const independent=background&&fresh&&(quoteTimer||reading);
     const verifiedSince=independent?Date.now()-2*quoteInterval:begin;
     if(!independent&&list.length&&(fresh||p||manual))await pollQuotes(prior);
     if(paused)return;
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
     save();schedule();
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
 return {get session(){return s},refresh,watch(rows){
     const next=new Map((rows||[]).filter(r=>r&&/^\d{6}$/.test(r.code)).map(r=>[r.code,{code:r.code,name:r.name||r.code}]));
     const added=[...next.keys()].filter(c=>!watched.has(c));
     watched=next;
     for(const c of added){lastFetch.delete(s.day+c);tradeFetch.delete(s.day+c)}
     if(started&&!paused){queueMinutes();if(busy)watchDirty=true;else refresh(true)}
   },prefer(rows){preferred.clear();rows.forEach(r=>preferred.add(r.code))},
   start(){started=true;paused=false;if(s.day===seed.day)for(const l of Object.values(s.lines))l.complete=true;show(s);tickStatus();refresh()},
   stop(){paused=true;cancelQuotes();clearTimeout(timer);clearTimeout(paintJob);paintJob=0}}
}
