// Exercise the real per-batch HTTP adapter and three-second timers on a
// deterministic clock. No request leaves the process.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=['model','feeds','live','cycle','velocity','relay','position-risk'].map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n');
const day='2026-12-25',priorDay='2026-12-24',base=Date.parse(day+'T10:00:00+08:00');
const watched=Array.from({length:82},(_,j)=>({code:String(600001+j),name:'样本'+j}));
const leader=watched[0].code,tail=watched.at(-1).code,other='600999';
const time=ms=>new Date(base+ms+28800000).toISOString().slice(11,19);
function rig({session=day,wait=0,delay=()=>900,price=()=>10,stamp=ms=>ms,exchange=()=>day,offset=0,onPaint,onTurn,
              low=price,high=()=>10,omit=()=>false,blank=()=>false,status=()=>200,replay,rows=watched,frameMs,dayQuote,minuteQuote,downPool}={}){
 const day=replay?.day||'2026-12-25';
 const base=Date.parse(day+'T10:00:00+08:00');
 let now=0,id=0,peak=0;
 const writes=[];
 const timers=new Map(),calls=[],observed=[],paints=[],pending=new Set(),collisions=[],exceptions=[];
 const later=(fn,ms)=>{timers.set(++id,{fn,t:now+ms});return id};
 const sleep=ms=>new Promise(resolve=>later(resolve,ms));
 const settle=async()=>{for(let i=0;i<55;i++)await Promise.resolve()};
 async function until(t){
   await settle();
   while(timers.size){
     const [n,j]=[...timers].sort((a,b)=>a[1].t-b[1].t)[0];
     if(j.t>t)break;
     timers.delete(n);now=j.t;j.fn();await settle()
   }
   now=t
 }
 async function fetch(url,{signal}={}){
   if(url.includes('/getTopicDTPool?')){
     if(!downPool)throw Error('no independent floor pool');
     return downPool(new URL(url),now,sleep,signal)
   }
   if(url.includes('/app/minute/query?')){
     if(!minuteQuote)throw Error('no alternate real-time quote');
     return minuteQuote(new URL(url).searchParams.get('code'),now,sleep,signal)
   }
   if(url.includes('/app/day/query?')){
     if(!dayQuote)throw Error('no alternate snapshot');
     return dayQuote(new URL(url).searchParams.get('code'),now,sleep,signal)
   }
   const at=now,syms=url.split('q=')[1].split(','),codes=syms.map(c=>c.slice(2));
   calls.push({at,codes});
   for(const c of codes){if(pending.has(c))collisions.push(c);pending.add(c)}
   peak=Math.max(peak,calls.filter(x=>!x.done).length);
   const call=calls.at(-1);
   const body=syms.filter(sym=>!omit(sym.slice(2),at)).map(sym=>{
     const c=sym.slice(2),f=Array(49).fill('');
     if(blank(c,at))return 'v_'+sym+'="";';
     if(replay)return replay.quote(at,sym,c,f);
     Object.assign(f,{2:c,3:price(at,c),4:10,5:10,30:exchange(at).replaceAll('-','')+time(stamp(at,c)+offset).replaceAll(':',''),
       33:high(at,c),34:low(at,c),47:11,48:9});
     return 'v_'+sym+'="'+f.join('~')+'";'
   }).join('\n');
   try{
     await new Promise((resolve,reject)=>{
       const job=later(resolve,delay(codes,at));
       signal?.addEventListener('abort',()=>{timers.delete(job);call.aborted=true;reject(Error('aborted'))},{once:true})
     });
     const code=status(codes,at);
     return {ok:code===200,status:code,arrayBuffer:async()=>new TextEncoder().encode(body).buffer}
   }finally{
     for(const c of codes)pending.delete(c);
     call.done=true
   }
 }
 class FakeDate extends Date{static now(){return base+now+offset}}
 const ctx={setTimeout:later,clearTimeout:i=>timers.delete(i),Date:FakeDate,fetch,TextDecoder,AbortController,URLSearchParams,
   console:{warn:(...args)=>exceptions.push(args)},localStorage:{getItem(){},setItem(k,value){writes.push({at:now,key:k,stamp:JSON.parse(value).asof})}}};
 ctx.window=ctx;
 if(frameMs)ctx.requestAnimationFrame=fn=>later(fn,frameMs);
 const {marketStream,Three,Cycle,Velocity,Relay,PositionRisk}=vm.runInNewContext(src+'\n;({marketStream,Three,Cycle,Velocity,Relay,PositionRisk})',ctx);
 const getTrades=ctx.Feeds.recent,fetchMinute=ctx.Feeds.minute;
 function useTrades(rows){
   ctx.Feeds.recent=getTrades;
   ctx.fetch=async(url,opts)=>{
     if(!url.includes('getMingxiV2'))return fetch(url,opts);
     const sym=new URL(url).searchParams.get('code'),code=sym.slice(2);
     const data=rows(code,stream.session.lines[code].tick,now);
     if(replay)await sleep(450);
     return {ok:true,json:async()=>({code:0,data:{date:day.replaceAll('-',''),symbol:sym,data}})}
   }
 }
 Object.assign(ctx.Feeds,{pools:async()=>{
   if(wait)await sleep(wait);
   return {day,stamp:'10:00',up:[],down:[]}
 },minute:async()=>({}),yesterday:async()=>({}),recent:undefined,labels:undefined});
 const seed=replay?.saved||{day:session,stamp:time(offset).slice(0,5),lines:{},up:[],down:[],yest:[{code:other,name:'对照'}]},recovered=[];
 const stream=marketStream(seed,s=>{
   paints.push({at:now,price:s.lines[leader]?.tick?.price});
   if(s.asof)onPaint?.(s,stream,now)
 },()=>{},()=>{},(s,c,q,seal)=>{
   observed.push({c,at:now,time:q.time,price:q.price,stored:s.lines[c]?.tick?.price,down:q.down,prev:q.prev,...(seal?{seal}:{})});
   return !!frameMs&&c===leader&&q.price===q.down
 },(s,c,time)=>recovered.push({day:s.day,c,time}),onTurn);
 stream.urgent(rows.map(r=>r.code));stream.watch(rows);stream.start();
 function scan(){
   const s=stream.session,stocks=[watched[0]],m=Three.compile(s,false,false,null,[{title:'组',stocks}]);
   const r=m.byCode.get(leader),g=Cycle.scan('组',[r],[r],m,s,{read:()=>({stage:'range'})});
   return {m,g,state:t=>g.states[Three.index(time(t),true)]}
 }
 function signals(){
   const {m}=scan(),row=m.byCode.get(leader);
   const alerts=[...Velocity.scan(row,stream.session.lines[leader],Three,m.end,m.latest).events,
     ...Relay.scan('组',[{...row,core:true}],new Map(),m.end,m.latest).events,
     ...PositionRisk.drawdown(row,m).events];
   return alerts.map(e=>(e.kind||'持仓回撤')+' '+e.time)
 }
 return {stream,calls,observed,paints,until,writes,collisions,exceptions,recovered,feeds:ctx.Feeds,sleep,scan,signals,useTrades,Three,fetchMinute,get now(){return now},get peak(){return peak}}
}
// Drive the real watch engine on every render, including partial replies,
// without creating a second timer that could miss a one-frame false alarm.
const watchRig=new Function(['model','relay','cycle','position-risk','theme-risk','phase-scan','risk-link','risk-watch','spotlight','plan-risk']
 .map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n')+`
 let historical=null,seek=null,reviewMode=true,info={network:true},s,max,timeline=Three,times=Three.times;
 const PlanMonitor={nextHoldings:[]},RiskReport={update(){},expired(){return []}},empty=new Map();
 return {RiskWatch,run(session,stream,groups,selected='甲',stage='',plans=empty){
   s=session;
   const m=Three.compile(s,false,false,null,groups,[...plans.values()]);
   max=m.end;
   const flows=Relay.compile(m,Three,plans);
   const cycle=Cycle.compile(m,s,flows,Three,m.end,{read:()=>({stage})});
   const risks=plans.size?PlanRisk.compile(m,Three,[...plans.values()],cycle.native):empty;
   RiskWatch.compile(m,flows,plans,risks,cycle,stream.checking);
   const late=[];
   if(selected!=='甲'){
     const teams=[...cycle.groups.values()].map(g=>g.monitors);
     stream.guard(s.day,plans,teams.flat().map(r=>r.code),teams,[...cycle.groups.keys()].map(t=>m.groups.get(t)[3]))
   }
   stream.inspect(s.day,RiskWatch.inspecting(selected,late),late);
   return RiskWatch.take()
 }}
`);
async function verifyStrong(mode){
 const {RiskWatch,run}=watchRig(),log=[],events=[],requests=[];
 const stocks=watched.slice(0,3).map(r=>({...r,core:true})),groups=[{title:'甲',stocks}];
 const replacement=mode.startsWith('retry');
 const x=rig({offset:-1800000,wait:90000,delay:()=>180,price:(at,c)=>at<15000?9.8:
   mode==='risk'&&at>=27000&&c===leader?9.6:10.15,
   omit:(c,at)=>replacement&&at===24000&&c===leader,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups))events.push({at,kind:e.kind,time:e.time});
     log.push({at,state:RiskWatch.phase('甲',8)?.kind,strong:RiskWatch.events.some(e=>e.kind==='强回流')})
   }});
 await x.until(1500);
 x.feeds.recent=async(code,d)=>{
   const tick=x.stream.session.lines[code]?.time;
   const normal={code,day:d,points:[[tick,10.15]]};
   if(code!==leader)return normal;
   requests.push(tick);
   if(requests.length<3)return normal;
   if(mode==='risk'||mode==='outage')return {...normal,points:[]};
   if(requests.length>3)return {...normal,points:[...(mode==='old'?[['09:30:23',9.87]]:[]),
     ['09:30:24',10.15],[tick,10.15]]};
   await x.sleep(mode==='timeout'?4600:800);
   if(mode==='throw')throw Error('unavailable');
   if(mode==='wrong')return {...normal,day:priorDay};
   if(mode==='old')return {...normal,points:[['09:30:18',10.15]]};
   if(mode==='retry-drop'||mode==='timeout')return {...normal,points:[['09:30:23',9.87]]};
   return {...normal,points:[['09:30:24',10.15]]}
 };
 await x.until(24800);
 assert(events.some(e=>e.kind==='回流启动'&&e.time==='09:30:15'),mode);
 assert.equal(log.at(-1).state,'行情待核',mode);
 const clean=mode==='retry-clean'||mode==='clean';
 await x.until(clean?24990:mode==='timeout'?29600:26100);
 assert(!log.some(row=>row.strong||row.state==='强回流'),mode+' flashed');
 await x.until(mode==='outage'?71000:42000);
 const signals=events.filter(e=>e.kind==='强回流');
 if(['retry-drop','old','risk','outage'].includes(mode)){
   assert(!signals.length&&!log.some(row=>row.strong||row.state==='强回流'),mode);
   if(mode==='outage')assert(requests.length<=9,'stop retrying an expired candidate');
   else assert(events.some(e=>e.kind==='核心回落'||e.kind==='题材分歧'),mode)
 }else{
   assert.deepEqual(signals.map(e=>e.time),['09:30:24'],mode);
   if(clean)assert(signals[0].at<26000,'a clean result must request a redraw')
 }
 x.stream.stop()
}
// Pass malformed and corrected exchange data through the real adapter.
async function verifySequences(mode){
 const {RiskWatch,run}=watchRig(),events=[],states=[];
 const stocks=watched.slice(0,3).map(r=>({...r,core:true})),groups=[{title:'甲',stocks}];
 const correction=mode==='correction';
 const x=rig({offset:-1800000,wait:90000,delay:()=>mode==='after'?1250:180,
   stamp:t=>correction&&t===27000?24000:t,
   price:(t,c)=>t<15000?9.8:correction&&t===24000&&c===leader?9.9:10.15,
   onPaint(s,stream){
     events.push(...run(s,stream,groups));
     states.push(RiskWatch.phase('甲',8)?.kind)
   }});
 await x.until(1500);
 x.useTrades((c,tick)=>{
   if(c!==leader||tick.time<'09:30:24')return ['99/'+tick.time+'/'+tick.price];
   if(correction)return [];
   if(mode==='after')return ['102/09:30:25/10.15'];
   if(mode==='previous')return ['100/09:30:21/10.15'];
   const middle={clean:'101/09:30:23/10.15',broken:'101/invalid/9.87',left:'101/09:30:21/9.87',
     duplicate:'100/09:30:22/10.15',risk:'103/09:30:23/9.87',missing:null}[mode];
   return ['102/09:30:24/10.15',middle,'100/09:30:21/10.15'].filter(Boolean)
 });
 await x.until(correction?30600:mode==='after'?25800:24900);
 assert.deepEqual(x.exceptions,[]);
 const pending=x.stream.checking(day,stocks,'09:30:24');
 assert.equal(pending,mode!=='clean',mode);
 assert.equal(states.includes('强回流'),mode==='clean',mode);
 assert.equal(events.some(e=>e.kind==='强回流'),mode==='clean',mode);
 if(correction||mode==='risk')assert(events.some(e=>e.kind==='核心回落'||e.kind==='题材分歧'),mode);
 if(correction)assert.equal(states.at(-1),'行情待核');
 x.stream.stop()
}
// A rebound within one polling interval must not erase the dip. An
// absent execution at :18 cannot authorize a synthetic closing price.
async function intragrid(shift,mode){
 const rows=watched.slice(0,3).map(r=>({...r,core:true})),groups=[{title:'甲',stocks:rows}];
 const {run,RiskWatch}=watchRig(),events=[],strong=[];
 const price=(t,c)=>t<15?9.8:mode!=='clean'&&t===16&&c===leader?(mode==='peak'?10.61:9.87):10.15;
 const x=rig({rows,offset:-1800000+shift*1000,wait:90000,delay:()=>1250,
   price:(ms,c)=>price(ms/1000+shift,c),onPaint(s,stream,at){
     for(const e of run(s,stream,groups)){
       events.push([e.kind,e.time,at+shift*1000]);
       if(mode==='peak'&&e.kind==='核心回落'){
         assert(e.repairedAt>0);
         assert.equal(stream.evidence(e.time,e.kind,[leader]),e.repairedAt)
       }
     }
     if(RiskWatch.events.some(e=>e.kind==='强回流'))strong.push(at)
   }});
 await x.until(1600);
 x.useTrades((c,q,now)=>[15,16,17,18,21,24,27,30].filter(t=>t<=now/1000+shift&&
   (t!==18||mode!=='noClose')&&(c===leader&&mode!=='clean'||![16,17].includes(t)))
   .map((t,i)=>i+'/09:30:'+t+'/'+price(t,c)).reverse());
 await x.until(30000);
 assert.deepEqual(x.exceptions,[]);
 const reason=mode+' '+shift+' '+JSON.stringify(events);
 if(mode==='clean')assert.equal(events.filter(e=>e[0]==='强回流').length,1,reason);
 else{
   const hits=events.filter(e=>e[0]==='核心回落'&&e[1]===(mode==='peak'?'09:30:17':'09:30:16'));
   assert.equal(hits.length,1,reason);
   assert(hits[0][2]>=16000&&hits[0][2]<=21000,reason);
   assert.equal(strong.length,0,reason)
 }
 x.stream.stop()
}
async function riskWithoutClose(floor){
 const rows=watched.slice(0,3).map(r=>({...r,core:true})),groups=[{title:'甲',stocks:rows}];
 const {run}=watchRig(),events=[],shift=floor?2:1;
 const x=rig({rows,offset:-1800000+shift*1000,wait:90000,delay:()=>1250,
   price:t=>t+shift*1000<15000?9.8:10.15,low:()=>9.8,onPaint(s,stream,at){
     for(const e of run(s,stream,groups))events.push([e.kind,e.time,at+shift*1000])
   }});
 await x.until(1500);
 x.useTrades((c,q,now)=>{
   const list=c!==leader?[15,18,21,24,27,30]:floor?[11,11,15,18,21,24,25,27,30]:[15,18,21,22,23,25,27,30];
   return list.filter(t=>t<=now/1000+shift).map((t,i)=>i+'/09:30:'+t+'/'+
     (t===11?9.83-i*.01:c===leader&&t===24?9:t===23?9.87:10.15)).reverse()
 });
 const recent=x.feeds.recent;
 if(!floor)x.feeds.recent=async(...args)=>{const r=await recent(...args);await x.sleep(1200);return r};
 await x.until(30000);
 assert.deepEqual(x.exceptions,[]);
 const hits=events.filter(([kind,time])=>kind===(floor?'核心跌停':'核心回落')&&time===(floor?'09:30:24':'09:30:23'));
 assert.equal(hits.length,1,JSON.stringify(events));
 assert(hits[0][2]-(floor?24000:23000)<=5000,JSON.stringify(events));
 assert.equal(events.filter(([kind])=>kind==='回流启动').length,1,JSON.stringify(events));
 assert(!events.some(([kind])=>kind==='强回流'),JSON.stringify(events));
 x.stream.stop()
}
// A monotone 0.5% decline need not trigger a single-stock warning. Its
// exact second can still break the two-leader condition for the group.
async function handoff(overlap){
 const {RiskWatch,run}=watchRig(),events=[],third=watched[2].code;
 const groups=[{title:'甲',stocks:watched.slice(0,3).map(r=>({...r,core:true}))}];
 const price=(at,c)=>at<15000?9.93:c===leader&&at>=(overlap?21000:19000)||
    c===third&&at<(overlap?19000:21000)?10:10.05;
 const x=rig({offset:-1800000,wait:90000,delay:()=>180,price,onPaint(s,stream){
   events.push(...run(s,stream,groups).filter(e=>['回流启动','强回流'].includes(e.kind)).map(e=>[e.kind,e.time]));
   stream.inspect(s.day,RiskWatch.inspecting('甲'))
 }});
 await x.until(1500);
 x.feeds.recent=async(code,day)=>{
   const tick=x.stream.session.lines[code].tick;
   const points=[[tick.time,tick.price]];
   if(code===(overlap?third:leader)&&tick.time==='09:30:21')points.unshift(['09:30:19',price(19000,code)]);
   return {code,day,points}
 };
 await x.until(33000);
 assert.deepEqual(events,[['回流启动','09:30:15'],['强回流',overlap?'09:30:24':'09:30:30']]);
 x.stream.stop()
}
async function teamTiming(offset,delay,mode){
 const rows=watched.slice(0,3),codes=rows.map(r=>r.code);
 const x=rig({rows,offset,wait:90000,delay:()=>delay,
   price:(t,c)=>mode==='edge'&&c===codes[0]?9.01:10,
   stamp:(v,c)=>Math.floor(((mode==='stall'?0:v)+offset)/3000)*3000-offset-
     (c===codes[0]||mode==='aligned'?0:2000)});
 x.stream.guard(day,new Map(),codes,mode==='other'?[rows.slice(1)]:[rows]);
 await x.until(16500);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 assert.deepEqual(x.collisions,[]);
 const sent=x.calls.map(r=>r.at);
 if(mode==='edge'){
   assert.deepEqual(sent.slice(0,3),[0,3000,4250],'one cent from the floor retains priority')
 }else if(mode==='shift'){
   assert.deepEqual(sent,[0,3000,5100,7400,10400,13400,16400]);
   const ticks=x.observed.filter(r=>r.c===codes[1]);
   assert.deepEqual(ticks.slice(0,4).map(r=>r.time),['09:59:58','10:00:01','10:00:04','10:00:07']);
   assert(ticks[1].at+offset-1000>=5000);
   assert.equal(ticks[3].at+offset-7000,4250,'750 ms remaining before expiry');
 }else assert.deepEqual(sent,[0,3000,6000,9000,12000,15000],mode)
}
async function peerTiming(review,lag){
 const rows=watched.slice(0,3),team=rows.slice(0,2),offset=2600;
 const x=rig({rows,offset,wait:90000,delay:()=>1250,
   stamp:(v,c)=>Math.floor((v+offset)/3000)*3000-offset-(c===rows[2].code?lag:0)});
 x.stream.guard(day,new Map(),team.map(r=>r.code),[team]);
 x.stream.prefer(rows,review);
 await x.until(9100);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);assert.deepEqual(x.collisions,[]);
 assert.deepEqual(x.calls.map(r=>r.at),review&&lag?[0,3000,5400,8400]:[0,3000,6000,9000])
}
// Polling stays on through the edges of lunch. Midday exchange stamps
// must never create a new session, a floor alert or a 13:00 minute sample.
async function lunchQuotes(){
 const rows=watched.slice(0,1),wait=90000,delay=()=>180;
 const morning=rig({rows,wait,delay,offset:5400000,stamp:t=>t?1000:0,price:t=>t?9:10});
 await morning.until(3500);morning.stream.stop();
 const am=morning.stream.session.lines[leader];
 const summary={am:morning.observed.map(r=>r.time),pmSample:am.samples[121],floor:am.downSeenAt};
 for(const session of [priorDay,day]){
   const x=rig({rows,wait,delay,session,offset:10797000,
     stamp:t=>t<3000?0:t<6000?2000:t-3000,price:t=>t<6000?9:10});
   await x.until(3500);
   if(session===priorDay)summary.before=x.stream.session.day;
   await x.until(6500);x.stream.stop();
   const pm=x.stream.session.lines[leader];
   assert.equal(x.stream.session.day,day);
   assert.equal(pm.tick.time,'13:00:00');
   assert.equal(pm.samples[121],10);
   assert.equal(pm.frames3[x.Three.mid+1],10);
   assert.deepEqual(x.calls.map(call=>call.at),[0,3000,6000]);
   assert.deepEqual(x.exceptions,[]);
   summary[session]=[x.observed.map(r=>r.time),pm.downSeenAt]
 }
 assert.deepEqual(summary,{am:['11:30:00'],pmSample:undefined,floor:undefined,before:priorDay,
   [priorDay]:[['13:00:00'],undefined],[day]:[['13:00:00'],undefined]});
 assert.equal(am.time,'11:30:00');
 assert.equal(am.frames3[morning.Three.mid],10);
 assert.equal(am.samples[120],10)
}
async function main(){
 await lunchQuotes();
 {
   const x=rig({delay:()=>60});
   let active=0,peak=0;
   const seen=new Set();
   x.feeds.minute=async code=>{
     assert(!seen.has(code));seen.add(code);
     peak=Math.max(peak,++active);await x.sleep(8600);active--;return {}
   };
   await x.until(2900);
   assert.equal(x.writes.length,1,'three simultaneous batches share a startup write');
   assert.equal(x.writes[0].stamp,'10:00:00');
   await x.until(20000);
   x.stream.watch([...watched,{code:'600500'}]);x.stream.prefer([{code:'600500'}],true);
   await x.until(32100);
   assert(seen.has('600500'),'new focus jumps the pending backlog');
   assert.equal(peak,4,'one shared minute queue, including edits and repeated refreshes');
   assert.deepEqual(x.writes.filter(w=>w.at<20000).map(w=>w.at),
     [185,3185,6185,9185,10125,12185,15185,18185],'one write per burst plus the independent pool update');
   const newest=x.stream.session.asof;
   assert.equal(newest,'10:00:32');
   assert.notEqual(x.writes.at(-1).stamp,newest);
   x.stream.stop();
   assert.equal(x.writes.at(-1).stamp,newest,'stop flushes the trailing quote')
 }
 {
   const x=rig({delay:()=>60,rows:watched.slice(0,2)});
   let read=0;
   x.feeds.minute=async(code,day)=>{
     if(code!==leader)return {};
     const stale=++read===1;
     await x.sleep(stale?600:900);
     return {code,day,prev:10,points:[['09:30',stale?9.13:10.22]]}
   };
   await x.until(200);x.stream.stop();x.stream.start();
   await x.until(800);
   assert.notEqual(x.stream.session.lines[leader].p[0],9.13,'ignore replies from before the archive switch');
   await x.until(1800);
   assert.equal(x.stream.session.lines[leader].p[0],10.22,'new epoch may refill that minute');
   x.stream.stop()
 }
 for(const lag of [0,1000,2000])for(const review of [true,false])await peerTiming(review,lag);
 for(const mode of ['shift','aligned','other','stall','edge'])await teamTiming(2600,1250,mode);
 await teamTiming(2600,200,'short reply');
 await teamTiming(900,1250,'early poll');
 // Even when a frame takes 110 ms, the full chart must not cut in
 // between the urgent line's first and second paints. Bound the wait
 // if the tab is suspended and animation frames stop entirely.
 for(const frameMs of [16,110,Infinity]){
   const x=rig({wait:18000,delay:()=>1250,frameMs,rows:watched.slice(0,1),price:ms=>ms>=3000?9:10});
   await x.until(4950);
   const signal=x.observed.find(e=>e.c===leader&&e.price===9);
   const waited=x.paints.find(p=>p.price===9).at-signal.at;
   assert.equal(signal.at,4250);
   assert(waited>=Math.min(450,frameMs*2)&&waited<=Math.max(48,Math.min(450,frameMs*2)+16));
   x.stream.stop()
 }
 // Normal background hydration may learn about the floor before the
 // priority poll does. Keep the real trade second, and distinguish an
 // already reopened floor from a currently sealed one.
 for(const mode of ['floor','reopened','dip','bad','conflicting','wrongDay','future','old']){
   const x=rig({wait:1900,delay:()=>180,rows:watched.slice(0,1)});
   await x.until(500);
   x.stream.prefer(watched.slice(0,1));
   const points=[[time(0),10],[time(mode==='future'?3000:1000),9]];
   if(mode==='reopened')points.push([time(2000),9.12]);
    if(mode==='dip'){points[1][1]=9.87;points.push([time(2000),10])}
   if(mode==='conflicting')points.push([time(1000),9.01]);
   if(mode==='old')points.pop();
   x.feeds.recent=async code=>({code,day:mode==='wrongDay'?priorDay:day,
     complete:mode!=='bad',count:points.length,points});
   await x.until(2700);
   const line=x.stream.session.lines[leader];
   assert.equal(line.tick.time,time(0));
   const live=x.observed.filter(e=>e.c===leader&&e.price===9);
   assert.equal(live.length,mode==='floor'?1:0,mode);
   assert.equal(x.recovered.length,mode==='reopened'?1:0,mode);
    const evidence=x.stream.evidence(time(1000),'核心回落',[leader]);
    if(mode==='dip')assert(evidence>=base+1900&&evidence<=base+2700);
    if(['conflicting','wrongDay','future','old'].includes(mode))assert.equal(evidence,0);
    assert.equal(x.stream.evidence(time(0),'回流启动',[leader]),0);
   if(mode==='floor'){
     assert.equal(live[0].time,time(1000));
     assert.equal(x.Three.observedTick(line).price,9);
     assert(live[0].at<3000)
   }
   x.stream.stop()
 }
 // Recheck one consecutive offset on receipt of the next quote, even
 // before the chart rebuild. No proof may be reused in the newer cell.
 {
   const x=rig({wait:18000,delay:()=>180,rows:watched.slice(0,1),stamp:t=>t-1000});
   await x.until(500);
   const calls=[];
   x.feeds.recent=async(code,d)=>{
     calls.push(code);
     return {code,day:d,count:1,complete:true,points:[[time(0),10]]}
   };
   x.stream.inspect(day,[],[{code:leader,through:time(0),align:true}]);
   await x.until(3190);
   assert.deepEqual(calls,[leader,leader]);
   const line=x.stream.session.lines[leader];
   assert.equal(x.Three.observedTick(line),line.tick);
   await x.until(6800);
   assert.deepEqual(calls,[leader,leader]);
   x.stream.stop()
 }
 // A slow quote in the cell before a floor needs the same protection
 // even for a holding outside the selected theme. Never promote an
 // unverified endpoint or a quote timestamp supplied by another stock.
 for(const mode of ['close','bad','future','conflict','wrong','quiet']){
   const price=mode==='quiet'?10:9.06;
   const x=rig({wait:18000,delay:()=>180,price:()=>price,stamp:t=>t===3000?2000:t});
   await x.until(1450);
   x.stream.guard(day,new Map([[leader,{code:leader,planLabel:'持仓处理计划'}]]));
   const calls=[];
   x.useTrades(c=>{
     calls.push(c);
     const at=mode==='future'?4000:3000;
     return ['3/'+time(at)+'/9',mode==='bad'?'bad row':'2/'+time(mode==='conflict'?3000:2000)+'/'+
       (mode==='wrong'?9.08:price),'1/'+time(0)+'/'+price]
   });
   await x.until(3550);
   assert.equal(calls.length,mode==='quiet'?0:1,mode);
   const l=x.stream.session.lines[leader];
   assert.equal(l.time,time(2000));assert.equal(l.tick.price,price);
   const floor=x.observed.filter(e=>e.c===leader&&e.price===9);
   assert.equal(floor.length,mode==='close'?1:0,mode);
   if(mode==='close'){
     assert.equal(floor[0].time,time(3000));
     assert.equal(x.Three.observedTick(l).price,9);
     assert(x.scan().state(3000).lock)
   }
   x.stream.stop()
 }
 // A quote at :01 can arrive before its :03 close. The timer may
 // request evidence once but cannot publish a price by itself.
 for(const mode of ['close','stop','removed','empty','wrongDay','noProof','stale']){
   const x=rig({offset:1000,wait:18000,delay:()=>90,rows:watched.slice(0,1)});
   await x.until(500);
   const l=x.stream.session.lines[leader],calls=[];
   x.feeds.recent=async(code,d)=>{
     calls.push(code);
     return {code,day:mode==='wrongDay'?priorDay:d,count:mode==='empty'?0:1,complete:mode!=='noProof',
       points:mode==='empty'?[]:[[time(3000),9]]}
   };
   const pending=[{code:leader,through:time(3000),align:true}];
   for(let j=0;j<3;j++)x.stream.inspect(day,[],pending);
   await x.until(1999);
   assert.equal(calls.length,0);
   if(mode==='stop')x.stream.stop();
   if(mode==='removed')x.stream.watch([]);
   if(mode==='stale')l.tick={...l.tick};
   await x.until(2500);
   assert.equal(calls.length,['removed','stop','stale'].includes(mode)?0:1,mode);
   assert.equal(l.tick.price,10);
   assert.equal(x.Three.observedTick(l).price,mode==='close'?9:10,mode);
   assert.equal(x.observed.filter(e=>e.price===9).length,mode==='close'?1:0,mode);
   x.stream.stop()
 }
 // 14:16:40 delivered at :46 can still identify a four-second-old
 // :42 floor. The old snapshot itself cannot qualify as that trade.
 {
   const x=rig({offset:2800,wait:18000,delay:()=>1250,price:()=>9.01,
     stamp:t=>t-4800});
   await x.until(1500);
   x.stream.guard(day,new Map(),[leader]);
   x.useTrades(()=>['3/'+time(3000)+'/9','2/'+time(1000)+'/9.01']);
   await x.until(4450);
   assert.equal(x.observed.filter(e=>e.c===leader&&e.price===9&&e.time===time(3000)).length,1);
   x.stream.stop()
 }
 // A valid same-price trade proves the actual cell close, never a
 // later cell or a replacement snapshot. Cached conflicts veto it.
 for(const mode of ['repeat','changed','conflict','missing','future','stale','cached','wrong','truncated','bad']){
   const x=rig({wait:18000,delay:()=>180,stamp:t=>t===3000?2000:t});
   await x.until(1500);
   const l=x.stream.session.lines[leader];
   if(mode==='cached')l.recentEdges=[[time(3000),9.99]];
   x.stream.inspect(day,[leader]);
   x.feeds.recent=async(code,d)=>{
     const points=[[time(2000),10]];
     if(mode!=='missing')points.push([time(mode==='future'?4000:3000),mode==='changed'?10.02:10]);
     if(mode==='conflict')points.push([time(3000),9.97]);
     if(mode==='stale')points.pop();
     if(mode==='truncated')while(points.length<100)points.unshift([time(1000),10]);
     return {code,day:mode==='wrong'?priorDay:d,points,complete:mode!=='bad'}
   };
   await x.until(3600);
   const accepted=['repeat','changed'].includes(mode);
   assert.equal(l.time,time(2000));assert.equal(l.tick.price,10);
   assert.equal(x.Three.observedTick(l).time,time(accepted?3000:2000),mode);
   assert.equal(x.Three.observedTick(l).price,mode==='changed'?10.02:10);
   assert(!JSON.stringify(l).includes('confirmedPrint'));
   x.stream.inspect(day,[]);
   await x.until(6500);
   assert.equal(x.Three.observedTick(l),l.tick);
   x.stream.stop()
 }
 // Only the time window between the lagging tick and the group's price
 // can prove this split. Later reports must not alter that instant.
 for(const mode of ['exact','otherDay','conflict','stale','future','later','stopped']){
   const x=rig({wait:18000,delay:()=>180}),probes=[];
   await x.until(5200);
   const l=x.stream.session.lines[leader],from=l.time;
   assert.equal(from,time(3000));
   x.feeds.recent=async(code,d)=>{
     probes.push(code);
     await x.sleep(200);
     return {code,day:mode==='otherDay'?priorDay:d,points:[
       [time(3000),9.8],...(mode==='later'?[]:[[time(4000),10.1]]),
       ...(mode==='conflict'?[[time(4000),9.9]]:[]),[time(5000),9.7]
     ]}
   };
   const through=time(mode==='future'?6000:mode==='stale'?3000:4000);
   const pending=[{code:leader,through}];
   x.stream.inspect(day,[],pending);x.stream.inspect(day,[],pending);
   if(mode==='stopped')x.stream.stop();
   await x.until(5750);
   assert(probes.length<=1,'overlapping renders must not repeat a lookup');
   if(mode==='exact')assert.deepEqual(Array.from(l.recentEdges,point=>Array.from(point)),[[time(4000),10.1]]);
   else assert(!l.recentEdges?.length,mode);
   assert.equal(l.time,from);assert.equal(l.tick.price,10);
   x.stream.stop()
 }
 for(const mode of ['missing','broken','left','duplicate','clean','risk','correction','after','previous'])await verifySequences(mode);
 for(const shift of [0,1,2])for(const mode of ['dip','noClose','clean'])await intragrid(shift,mode);
 await intragrid(2,'peak');
 for(const floor of [true,false])await riskWithoutClose(floor);
 for(const overlap of [false,true])await handoff(overlap);
 for(const mode of ['clean','retry-clean','retry-drop','throw','wrong','old','timeout','outage','risk'])
   await verifyStrong(mode);
 {
   const x=rig({wait:30000,delay:()=>180,high:(ms,c)=>c===leader&&ms>=18000?10.3:10});
   await x.until(15600);
   x.stream.guard(day,new Map([[leader,{code:leader,planLabel:'持仓处理计划'}]]));
   x.feeds.recent=async(code,day)=>({code,day,points:[[time(16000),10.3],[time(17000),10]]});
   await x.until(18800);
   assert.deepEqual(x.signals(),['快速拉升 10:00:16','核心急涨 10:00:16','持仓回撤 10:00:17']);
   x.stream.stop()
 }
 {
   const x=rig({wait:30000,delay:()=>180,low:ms=>ms>=18000?9.4:10});
   await x.until(15600);
   const codes=watched.slice(0,3).map(r=>r.code);
   x.stream.inspect(day,codes);
   x.stream.guard(day,new Map([[watched[4].code,watched[4]],[watched[5].code,watched[5]],
     [watched[6].code,{...watched[6],planLabel:'持仓'}]]));
   const requested=[];
   x.feeds.recent=async(code,day)=>{requested.push(code);await x.sleep(600);return {code,day,points:[]}};
   await x.until(18300);
   assert.deepEqual(requested,codes.concat(watched[6].code,watched[4].code));
   assert(x.stream.checking(day,watched.slice(0,3)),'do not displace confirmation probes');
   x.stream.stop()
 }
 for(const mode of ['holding','plan','core','old','conflict','wrong','empty','stale','tiny','no-prior']){
   const x=rig({wait:30000,delay:()=>180,low:(ms,c)=>c!==leader?10:ms>=18000?
     (mode==='tiny'?9.99:9.4):mode==='no-prior'?undefined:10});
   await x.until(15700);
   x.stream.guard(mode==='old'?priorDay:day,new Map(mode==='core'?[]:[[leader,{code:leader,planLabel:mode==='plan'?'':'持仓'}]]),
     mode==='core'?[leader]:[]);
   const requests=[];
   x.feeds.recent=async(code,d)=>{
     requests.push(code);
     await x.sleep(460);
     return {code,day:mode==='wrong'?priorDay:d,points:mode==='empty'?[]:
       [[time(mode==='stale'?13000:16000),9.4],[time(17000),10],...(mode==='conflict'?[[time(16000),10]]:[])]}
   };
   await x.until(18750);
   assert.deepEqual(requests,['old','tiny','no-prior'].includes(mode)?[]:[leader],mode);
   const hit=['holding','plan','core'].includes(mode);
   assert.deepEqual(x.signals(),hit?['快速下杀 10:00:16','核心急跌 10:00:16','持仓回撤 10:00:16']:[],mode);
   assert.equal(x.stream.session.lines[leader].tick.price,10);
   await x.until(22700);
   assert(requests.length<=1,'unchanged daily low is not a fresh reason to poll');
   x.stream.stop()
 }
 for(const price of [10.03,10.09,10.10,10.13]){
   const x=rig({wait:18000,delay:()=>180,price:ms=>ms===3000?10.09:10.12});
   await x.until(5700);
   x.stream.inspect(day,[leader]);
   x.feeds.recent=async(code,day)=>({code,day,points:[[time(5000),price]]});
   await x.until(6650);
   const {m}=x.scan(),r=m.byCode.get(leader);
   const detail=r.extra?.get(m.end);
   assert.equal(detail?.low,price===10.09?undefined:price,'retain a changed price during the hold, skip an unchanged repeat');
   assert(!detail?.jitter);
   assert.equal(r.p[m.end],10.12);
   x.stream.stop()
 }
 for(const changed of [false,true]){
   const x=rig({wait:400,delay:()=>180});
   let minuteDone;
   x.feeds.minute=async(code,day)=>{
     if(code!==leader)return {};
     await x.sleep(1600);minuteDone=true;
     return changed?{day,code,prev:10,points:[['09:30',10.01]]}:{}
   };
   await x.until(2900);
   assert(minuteDone);
   assert.equal(x.paints.filter(p=>p.at>=2000).length,Number(changed),
     'a changed minute schedules one rebuild, no additional refresh on batch completion');
   x.stream.stop()
 }
 {
   // Both trades stay inside the same price band. A detail lookup must
   // retain the earlier high as well as the dip when the quote then rises.
   const x=rig({wait:5100,delay:()=>180,price:ms=>ms>=6000?10.48:10.12});
   x.stream.prefer([watched[0]]);
   x.feeds.recent=async(code,day)=>({day,code,points:code===leader?[
     [time(4000),10.45],[time(5000),10.20]]:[]});
   await x.until(6900);
   const {m}=x.scan(),r=m.byCode.get(leader),i=m.end;
   assert.deepEqual(Array.from(r.extra.get(i).points,row=>Array.from(row)),[[36004,10.45],[36005,10.20]]);
   assert.equal(r.p[i],10.48);
   x.stream.stop()
 }
 {
   // Background details already contain the floor AND a later break
   // before the next quote arrives. Do not wait an extra poll to warn.
   const x=rig({wait:5100,delay:()=>180,price:()=>9.2});
   x.stream.prefer([watched[0]]);
   x.feeds.recent=async(code,day)=>({day,code,points:code===leader?[
     [time(4000),9],[time(5000),9.12],[time(6000),9]]:[]});
   await x.until(5700);
   assert.deepEqual(x.recovered,[{day,c:leader,time:time(4000)}]);
   assert.equal(x.stream.session.lines[leader].time,time(3000));
   assert.equal(x.scan().state(5000).lock.time,time(4000));
   assert(!x.scan().state(5000).checks[0].sealed);
   x.stream.stop()
 }
 for(const [stamp,cached] of [[7000,false],[6000,false],[7000,true]]){
   // A floor and a break in the same otherwise empty cell or inside
   // the closing quote's cell. Neither endpoint can be overwritten.
   const x=rig({wait:15000,delay:(codes,at)=>codes.includes(leader)&&at===6000?4500:180,
     stamp:at=>at===6850?stamp:at,price:()=>9.2});
   await x.until(5900);x.stream.prefer([watched[0]]);
   if(cached)x.stream.session.lines[leader].recentEdges=[[time(4000),9],[time(5000),9.15]];
   x.feeds.recent=async(code,day)=>({day,code,points:[
     [time(3000),9],[time(5000),9.15],[time(4000),9],[time(4000),9],[time(stamp),9],[time(9000),9]]});
   await x.until(7900);
   const l=x.stream.session.lines[leader],{m,state}=x.scan();
   assert.deepEqual(x.recovered,[{day,c:leader,time:time(4000)}]);
   assert.deepEqual(Array.from(m.events.filter(e=>e.type==='board'),e=>[e.kind,e.time]),
     [['跌停',time(4000)],['撬板',time(5000)]]);
   assert.equal(l.tick.time,time(stamp));assert.equal(l.tick.price,9.2);
   assert.equal(m.byCode.get(leader).p[m.end],9.2);
   assert(!state(stamp).checks[0].sealed);
   assert.equal(state(stamp).lock.time,time(4000));
   assert(!state(3000).lock);
   x.stream.stop()
 }
 for(const dip of [9,9.09,9.10,'conflict']){
   // Two successful snapshots, same daily low. The quote lane cannot
   // see the retest. Drive the live collector and real 60-second tracker.
   const x=rig({wait:130000,delay:()=>180,price:(ms,c)=>c===leader?(ms?9.2:9):10,
     low:(_,c)=>c===leader?9:10});
   const checks=[];
   x.feeds.recent=async(code,day)=>{
     checks.push(code);await x.sleep(150);
     const points=[[time(31000),dip==='conflict'?9:dip],[time(32000),9.2]];
     if(dip==='conflict')points.push([time(31000),9.18]);
     return {code,day,points}
   };
   await x.until(94500);
   const {m,state}=x.scan(),at=t=>state(t).checks[0];
   assert.equal(checks.length,30);assert(checks.every(c=>c===leader));
   assert.equal(x.calls.filter(k=>k.codes.includes(leader)).length,32);
   assert.equal(x.recovered.length,Number(dip===9));
   assert.equal(m.events.filter(e=>e.kind==='再跌停').length,Number(dip===9));
   if(dip===9||dip===9.09){
     assert(at(63000).risk);assert.equal(at(63000).elapsed,31);
     assert(!at(90000).repaired);assert(at(93000).repaired)
   }else assert(at(63000).repaired);
   assert.equal(state(93000).lock.time,time(0));assert.deepEqual(x.exceptions,[]);
   x.stream.stop()
 }
 {
   const x=rig({wait:15000,delay:()=>180,price:()=>9.16,low:()=>9});
   let count=0;
   x.feeds.recent=async(code,day)=>{count++;await x.sleep(3500);return {code,day,points:[[time(1000),9]]}};
   await x.until(6300);assert.equal(count,2,'two probes maximum, never queue behind them');
   x.stream.stop();await x.until(7300);assert.deepEqual(x.recovered,[])
 }
 for(const current of [true,false]){
   const x=rig({wait:15000,delay:(codes,at)=>codes.includes(leader)&&at===6000?4500:180,
     stamp:at=>at===6850?7000:at});
   await x.until(5900);
   x.stream.prefer(watched.slice(0,6));
   // The plan is listed first, the holding is off chart and would fall
   // outside the first 80. Only the active session is allowed to reorder.
   const book=[watched[7],watched[8],{...watched.at(-1),planLabel:'持仓处理计划'}];
   x.stream.guard(current?day:priorDay,new Map(book.map(p=>[p.code,p])));
   const repairs=[];
   x.feeds.recent=async(code,day)=>{
     repairs.push(code);return {code,day,points:[[time(6000),9]]}
   };
   await x.until(8000);
   const chart=watched.slice(0,3).map(r=>r.code);
   assert.deepEqual(repairs,current?[...chart,tail,watched[7].code]:chart);
   assert.equal(x.stream.session.lines[tail]?.repair!=null,current);
   assert.deepEqual(x.collisions,[]);
   x.stream.stop()
 }
 for(const status of [503,429]){
   const x=rig({wait:15000,delay:()=>180,price:(_,c)=>c===leader||c==='600002'?9.14:10,
     low:(ms,c)=>c===leader||c==='600002'&&ms>=6000?9:10});
   const requests=[];
   x.feeds.recent=async(code,day)=>{
     requests.push(code);
     if(code===leader)throw Object.assign(Error('source'),{status});
     return {code,day,points:[[time(4000),9]]}
   };
   await x.until(7100);
   assert.deepEqual(requests,status===429?[leader]:[leader,'600002']);
   assert.equal(x.recovered.length,Number(status!==429));x.stream.stop()
 }
 for(const mode of ['ok','expired','stopped','bad-date','bad-code','no-boundary','bad-price']){
   const x=rig({wait:15000,delay:(codes,at)=>codes.includes(leader)&&at===6000?4500:180,
     stamp:at=>at===6850?7000:at,omit:(c,at)=>mode==='no-boundary'&&at===6850&&c===leader});
   await x.until(5900);
   x.stream.prefer(watched.slice(0,6));
   const requests=[];
   x.feeds.recent=async(code,requestedDay)=>{
     requests.push(code);
     assert.equal(requestedDay,day);
     await x.sleep(code!==leader?4200:mode==='expired'?4600:mode==='no-boundary'?2300:450);
     return {code:mode==='bad-code'?tail:code,day:mode==='bad-date'?priorDay:day,points:[
       [time(3000),9.3],[time(6000),mode==='bad-price'?8:9],[time(7000),9.4],[time(9000),9.8]]}
   };
   await x.until(7100);
   if(mode==='stopped')x.stream.stop();
   await x.until(mode==='expired'?11900:mode==='no-boundary'?9900:8000);
   const l=x.stream.session.lines[leader];
   assert.deepEqual(requests,watched.slice(0,3).map(r=>r.code));
   assert.equal(l.tick.price,10);
   if(mode==='ok'){
     assert.deepEqual(x.recovered,[{day,c:leader,time:time(6000)}]);
     assert.equal(l.time,time(7000));
     assert.equal(l.repair.received,base+7300);
     assert.deepEqual(Array.from(l.repair.times),[time(6000)]);
     assert(l.frames3.includes(9),'missing slot repaired before slower peers');
     assert(!l.frames3.some(v=>v>9&&v<10),'ignore endpoint and future prints')
   }else{
     assert(!x.recovered.some(r=>r.c===leader),mode);
     if(mode==='expired')assert.equal(x.recovered.length,2,'unexpired peers may still repair their own slots');
     assert(!l.repair,mode);
     assert(!l.frames3.includes(9),mode)
   }
   x.stream.stop()
 }
 {
   // The first two complete snapshots establish the usual low latency.
   // A hang on the next request must not cost the following sampling slot.
   const x=rig({delay:(codes,at)=>codes.includes(leader)&&at===6000?4500:180,
     price:(at,c)=>c===leader&&at>=4000?9:10,stamp:at=>at>=6000&&at<9000?4000:at});
   await x.until(10800);
   const calls=x.calls.filter(k=>k.codes.includes(leader));
   assert.deepEqual(calls.map(k=>k.at),[0,3000,6000,6850,9000]);
   assert(calls[2].aborted);
   assert.deepEqual(x.collisions,[]);
   const hit=x.observed.find(q=>q.c===leader&&q.price===9);
   assert.equal(hit.at,7030);
   assert.equal(hit.time,'10:00:04');
   assert(x.paints.find(p=>p.price===9).at-4000<5000);
   x.stream.stop()
 }
 {
   const x=rig({delay:()=>180,omit:(c,at)=>c===leader&&at===3000,price:(at,c)=>c===leader&&at>=3000?9:10});
   await x.until(6700);
   assert.deepEqual(x.calls.filter(k=>k.codes.includes(leader)).map(k=>k.at),[0,3000,3180,6000]);
   assert.deepEqual(x.calls.find(k=>k.at===3180).codes,[leader]);
   assert.equal(x.observed.find(q=>q.c===leader&&q.price===9).at,3360);
   assert.equal(x.observed.find(q=>q.c===watched[1].code&&q.at>=3000).at,3180);
   assert.deepEqual(x.collisions,[]);
   x.stream.stop()
 }
 for(const [status,expected] of [[503,[0,180,3000,6000,9000,12000]],[429,[0,3000,6000,9000,12000]]]){
   const x=rig({delay:()=>180,status:()=>status});
   await x.until(12500);
   assert.deepEqual(x.calls.filter(k=>k.codes.includes(leader)).map(k=>k.at),expected);
   assert(!x.observed.length);
   assert(x.calls.filter(k=>k.codes.includes(other)).every(k=>k.at%3000===0));
   x.stream.stop()
 }
 {
   const x=rig({delay:()=>180,omit:(c,at)=>c===leader&&at===3000});
   await x.until(3100);x.stream.stop();await x.until(4200);
   assert(!x.calls.some(k=>k.at>3100),'no fallback after switching to archive');
   assert.deepEqual(x.collisions,[])
 }
 {
   const x=rig({stamp:ms=>ms===3000?1000:ms===6000?3000:ms,
     price:ms=>ms===3000?9.7:10});
   await x.until(7800);
   assert.deepEqual(Array.from(x.stream.session.lines[leader].extra3,p=>Array.from(p)),[['10:00:01',9.7]],
     'two priority snapshots in a cell must preserve the earlier observation');
   x.stream.stop()
 }
 {
   const x=rig({price:(ms,c)=>c===leader&&ms===3000?8.5:10});
   await x.until(8300);
   assert.deepEqual(x.observed.filter(q=>q.c===leader).map(q=>q.time),['10:00:00','10:00:06'],
     'impossible prices cannot become new quotes or false rapid falls');
   x.stream.stop()
 }
 {
   const x=rig({delay:codes=>codes.includes(leader)?1750:4600,
     price:(ms,c)=>c===leader&&ms>=1000?9:10,stamp:ms=>ms===3000?1000:ms});
   await x.until(12500);
   assert.deepEqual(x.calls.filter(k=>k.codes.includes(leader)).map(k=>k.at),[0,3000,6000,9000,12000]);
   assert.equal(x.peak,3);
   assert.deepEqual(x.collisions,[]);
   assert.deepEqual(x.exceptions,[]);
   assert(x.calls.some(k=>k.codes.includes(other)));
   assert(x.calls.some(k=>k.codes.includes(tail)));
   assert(x.calls.every(k=>k.codes.length<=80));
   const lead=x.observed.filter(q=>q.c===leader);
   assert.equal(lead.length,4,'batch callbacks and aggregate return must not double count');
   const alarm=lead.find(q=>q.price===9),paint=x.paints.find(p=>p.price===9);
   assert.deepEqual(alarm,{c:leader,time:'10:00:01',at:4750,price:9,stored:9,prev:10,down:9});
   assert(paint.at>=alarm.at&&paint.at<=alarm.at+160);
   console.log('Simulated 1750 ms priority / 4600 ms market and overflow. Exchange to callback',
     alarm.at-1000,'ms, to render request',paint.at-1000,'ms');
   x.stream.stop();
   const count=x.observed.length,reads=x.calls.length;
   await x.until(24000);
   assert.equal(x.observed.length,count);assert.equal(x.calls.length,reads)
 }
 {
   // A confirmed date from the quote endpoint starts the new session even
   // if the slower market-wide pool has not responded to the first request.
   const x=rig({session:priorDay,wait:8700,exchange:ms=>ms===0?priorDay:day});
   await x.until(2000);assert.equal(x.stream.session.day,priorDay);assert.equal(x.observed.length,0);
   await x.until(4000);assert.equal(x.stream.session.day,day);
   assert(x.observed.some(q=>q.c===leader&&q.time==='10:00:03'));
   await x.until(12000);
   assert.equal(x.observed.filter(q=>q.c===leader).length,3);
   x.stream.stop()
 }
 {
   const x=rig({stamp:ms=>ms===0?0:ms===3000?3000:ms===6000?1000:ms===9000?3000:ms===12000?3000:ms+4000,
     price:ms=>ms===6000?9:ms===12000?9.8:10});
   await x.until(17000);
   assert.deepEqual(x.observed.filter(q=>q.c===leader).map(q=>[q.time,q.price]),
     [['10:00:00',10],['10:00:03',10],['10:00:03',9.8]],'ignore old, repeated and future data, keep a changed same-second print');
   x.stream.stop()
 }
 {
   const x=rig({wait:8100,delay:(_,at)=>at===0?3000:600,price:at=>at===0?9:10});
   await x.until(100);x.stream.stop();
   await x.until(200);x.stream.start();
   await x.until(3400);
   assert.deepEqual(x.observed.filter(q=>q.c===leader).map(q=>[q.at,q.price]),[[800,10]],
     'resume polls immediately and discards an outstanding pre-archive reply');
   await x.until(9000);
   assert(x.calls.filter(k=>k.codes.includes(leader)).map(k=>k.at).includes(6200));
   x.stream.stop()
 }
}
module.exports={rig,watchRig};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
