// HTTP adapter + real production lane scheduling. No quotes or timeouts
// are inferred from the outcome of a detector.
const assert=require('node:assert/strict');
const {rig}=require('./test-priority-stream.cjs');
const day='2026-12-25';
const names=Array.from({length:81},(_,i)=>({code:String(600001+i),name:'样本'+i}));
async function cadence(offset,mode){
 const rows=names.slice(0,mode==='tail'?81:1),code=rows.at(-1).code;
 const edge=t=>Math.floor((t+offset)/3000)*3000-offset;
 const eligible=['core','hold','plan','tail'].includes(mode);
 const x=rig({rows,offset,wait:90000,
   stamp:t=>mode==='frozen'&&t===3000?edge(0):edge(t),
   delay:(cs,t)=>cs.includes(code)&&edge(t)+offset===6000?4600:1250,
   price:(t,c)=>c!==code?10:edge(t)+offset>=6000?9:mode==='far'?9.11:9.01,
   status:(cs,t)=>mode==='limited'&&t===3000?429:200});
 const plans=new Map();
 if(mode==='hold'||mode==='plan')plans.set(code,{code,planLabel:mode==='hold'?'持仓':''});
 x.stream.guard(day,plans,plans.size||mode==='ordinary'?[]:[code]);
 await x.until(13000);
 const calls=x.calls.filter(x=>x.codes.includes(code)).map(x=>x.at);
 const advance=eligible&&offset>=2000?Math.min(1750,offset-800):0;
 assert.deepEqual(calls.slice(0,3),[0,3000,6000-advance],mode+'/'+offset);
 if(mode==='tail')assert.deepEqual(x.calls.filter(k=>k.codes.includes(names[0].code)).map(k=>k.at),[0,3000,6000,9000,12000]);
 const hits=x.observed.filter(q=>q.c===code&&q.time==='10:00:06');
 assert.equal(hits.length,1);
 const elapsed=hits[0].at+offset-6000;
 assert.equal(elapsed,offset+4600-advance);
 if(eligible)assert(elapsed<=6600);
 assert.deepEqual(x.collisions,[]);assert.deepEqual(x.exceptions,[]);
 x.stream.stop();
 return elapsed
}
async function corroboration(mode){
 const rows=names.slice(0,3),code=rows[0].code;
 const stale=['stale','missing','frozen','alone'].includes(mode);
 const offset=stale?5600:2600;
 const x=rig({rows,offset,wait:90000,delay:()=>1250,
   price:(_,c)=>c===code?9.01:mode==='invalid'?8.5:10,
   stamp:t=>t===0?(mode==='frozen'?-8600:-offset):t,
   blank:(c,t)=>t===0&&(mode==='alone'?c!==code:c===rows[1].code&&['missing','short'].includes(mode))});
 x.stream.guard(day,new Map(),[code]);
 await x.until(6300);
 const shift=mode==='ok'?1750:['stale','missing','alone'].includes(mode)?600:0;
 assert.deepEqual(x.calls.map(c=>c.at),[0,3000-shift,6000-shift],mode);
 assert(!x.observed.some(q=>q.price===9));
 assert.deepEqual(x.collisions,[]);
 x.stream.stop()
}
// The faster request may beat publication. Recover the real trigger
// even if the board opens again before the following 3 s snapshot.
async function publication(trigger,lag,role){
 const rows=names.slice(0,1),code=rows[0].code,offset=2200;
 const stamp=t=>Math.floor((t+offset-(t+offset>=trigger&&t+offset<trigger+3000?lag:200))/3000)*3000-offset;
 const x=rig({rows,offset,wait:90000,stamp,
   price:t=>stamp(t)+offset===trigger?9:9.01,
   low:t=>stamp(t)+offset>=trigger?9:9.01,
   delay:(_,t)=>stamp(t)+offset===trigger?4500:1250});
 const plans=role==='core'?new Map():new Map([[code,{code,planLabel:role==='hold'?'持仓':''}]]);
 x.stream.guard(day,plans,plans.size?[]:[code]);
 x.useTrades(()=>[]);
 await x.until(trigger+8000);
 const hits=x.observed.filter(q=>q.c===code&&q.price===9);
 assert.equal(hits.length,1,[trigger,lag,role]);
 const elapsed=hits[0].at+offset-trigger;
 assert.equal(elapsed,lag<=800?5300:6550);
 const polls=x.calls.filter(r=>r.codes.includes(code)).map(r=>r.at+offset-trigger);
 assert.deepEqual(polls.filter(t=>t>=0&&t<3000),lag<=800?[800]:[800,2050]);
 assert.equal(x.scan().state(trigger+3000).lock.time,'10:00:'+String(trigger/1000).padStart(2,'0'));
 assert.deepEqual(x.collisions,[]);assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
// Cold launch, three corroborating exchange clocks. Hold back the
// publication at +0.85 s, let the next exchange slot carry the floor.
// Both the late first response and the new response must survive.
async function overlap(mode){
 const rows=names.slice(0,3),code=rows[0].code,offset=2600;
 const second=mode==='overtake'||mode==='reopen'?500:mode==='late'?4600:3300;
 const firstHit=mode==='reopen';
 const stamp=t=>t<1250||t===1250&&!firstHit?-offset:
   t===1250||t===3460&&!firstHit?400:3400;
 const x=rig({rows,offset,wait:90000,stamp,
   delay:(_,t)=>t===1250?4600:t===3460?second:1250,
   price:(t,c)=>c!==code?10:stamp(t)===400?9:9.01,
   status:(_,t)=>mode==='denied'&&t===3460?429:200,
   exchange:t=>mode==='yesterday'&&t===3460?'2026-12-24':day});
 x.useTrades(()=>[]);
 const plans=mode==='plan'||mode==='hold'?new Map([[code,{code,planLabel:mode==='hold'?'持仓':''}]]):new Map();
 x.stream.guard(day,plans,plans.size?[]:[code]);
 await x.until(3300);
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 await x.until(4900);
 if(mode==='stop')x.stream.stop();
 if(mode==='removed'){x.stream.urgent(rows.slice(1).map(x=>x.code));x.stream.watch(rows.slice(1))}
 await x.until(5750);
 assert(!x.observed.some(q=>q.price===9),'do not invert the publication order');
 if(mode==='unprotected'){
   assert.deepEqual(x.calls.map(x=>x.at),[0,1250]);x.stream.stop();return
 }
 await x.until(9050);
 const hit=x.observed.filter(q=>q.c===code&&q.price===9);
 assert.deepEqual(x.calls.filter(x=>x.codes.includes(code)).slice(0,3).map(r=>r.at),[0,1250,3460],mode);
 assert.equal(x.peak,2,'at most two slots');
 assert.equal(x.calls.filter(r=>r.at>=3460&&r.at<6460&&r.codes.includes(code)).length,1);
 assert.deepEqual(x.exceptions,[]);
 if(['removed','denied','yesterday','stop'].includes(mode))assert.equal(hit.length,0,mode);
 else{
   assert.equal(hit.length,1,mode);
   assert.equal(hit[0].time,'10:00:03');
   assert.equal(hit[0].at-400,Math.max(5450,3060+second));
   assert(hit[0].at-400<=7660,mode);
   assert.equal(x.scan().state(3000).lock.time,'10:00:03');
   if(firstHit)assert.equal(x.stream.session.lines[code].tick.price,9.01)
 }
 x.stream.stop()
}
// The first slot has settled on the old price. The second is still
// pending when the next 3 s publication can carry the first floor.
async function thirdSlot(mode){
 const rows=names.slice(0,3),code=rows[0].code,offset=2600;
 const stamp=t=>t<6460||mode==='frozen'?-offset:400;
 const x=rig({rows,offset,wait:90000,stamp,
   delay:(_,t)=>t===1250||t===3460?4600:mode==='frozen'&&t>=6460?4600:1250,
   price:(t,c)=>c===code&&stamp(t)===400?9:9.01,
   status:(_,t)=>mode==='denied'&&t===1250?429:200});
 x.useTrades(()=>[]);
 x.stream.guard(day,new Map(),[code]);
 await x.until(6075);
 if(mode==='stop')x.stream.stop();
 if(mode==='removed'){x.stream.urgent(rows.slice(1).map(x=>x.code));x.stream.watch(rows.slice(1))}
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 await x.until(8030);
 const active=mode==='delivered'||mode==='frozen';
 const calls=()=>x.calls.filter(r=>r.codes.includes(code)).map(r=>r.at);
 assert.equal(calls().some(t=>t>=6460&&t<6800),active,mode);
 assert(!x.observed.some(q=>q.price===9),'preserve exchange order despite faster third response');
 await x.until(8390);
 const hits=x.observed.filter(q=>q.c===code&&q.price===9);
 if(mode==='delivered'){
   assert.equal(hits.length,1);
   assert.equal(hits[0].time,'10:00:03');
   assert.equal(hits[0].at-400,7660);
   assert.equal(x.scan().state(3000).lock.time,'10:00:03')
 }
 if(mode==='frozen'){
   await x.until(11000);
   assert.equal(calls().length,4,'never keep a fourth request in flight on a frozen clock');
   assert(!x.observed.some(q=>q.price===9))
 }
 assert(x.peak<=2);assert.deepEqual(x.exceptions,[]);x.stream.stop()
}
// A very slow first response followed by a settled, still frozen batch
// used to defer the first available floor until 8.1 s after its print.
async function frozenResume(slots,lag){
 const rows=names.slice(0,3),code=rows[0].code,offset=2600;
 const trigger=400+(slots-2)*3000;
 const stamp=t=>t<trigger+6000+lag?-offset:trigger;
 const x=rig({rows,offset,wait:90000,stamp,
   delay:(_,t)=>t===1250||slots===3&&t===3460?4600:t===3460?500:1250,
   price:(t,c)=>c===code&&stamp(t)===trigger?9:9.01});
 x.useTrades(()=>[]);
 x.stream.guard(day,new Map(),[code]);
 await x.until(trigger+13000);
 const calls=x.calls.map(r=>r.at),hit=x.observed.filter(q=>q.c===code&&q.price===9);
 assert.deepEqual(calls.slice(0,3),[0,1250,3460]);
 assert.equal(hit.length,1);
 assert(hit[0].at-trigger<=8000,JSON.stringify({slots,lag,calls,ms:hit[0].at-trigger}));
 assert(calls[slots+1]-calls[slots]>=3000);
 assert.equal(calls[slots+2],trigger+9850,'restore the normal phase after one adjustment');
 assert.equal(x.scan().state(3000*(slots-1)).lock.time,slots===2?'10:00:03':'10:00:06');
 assert(x.peak<=2);assert.deepEqual(x.exceptions,[]);x.stream.stop()
}
// Move the browser's arrival phase without moving the exchange tick.
// The stale response must not consume any of the second slot's budget.
async function edgeWindow(offset,initial,transport){
 const rows=names.slice(0,3),code=rows[0].code;
 const stamp=t=>(t+offset<6000?0:3000)-offset;
 const x=rig({rows,offset,wait:90000,stamp,
   price:(t,c)=>c===code?(stamp(t)+offset===3000?9:9.01):10,
   delay:(_,t)=>!t?initial:t+offset<6000?4600:transport});
 x.useTrades(()=>[]);
 x.stream.guard(day,new Map(),[code]);
 await x.until(8000+3000-offset);
 const calls=x.calls.map(q=>q.at+offset-3000);
 assert.deepEqual(calls.slice(0,3),[offset-3000,Math.max(800,initial+offset-3000),3060]);
 const hits=x.observed.filter(q=>q.c===code&&q.price===9);
 assert.deepEqual(hits.map(q=>[q.time,q.at+offset-3000]),[['10:00:03',3060+transport]]);
 assert.equal(x.peak,2);assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
// Both requests beat publication. At +3.06 s only the +0 s quote
// exists. The next print hits the floor at +3 s then reopens at +6 s.
// A single retry after the queued snapshot must preserve that brief hit.
async function lateRelease(){
 const rows=names.slice(0,3),code=rows[0].code;
 const stamp=t=>t<2000?-2600:t<4000?400:t<6400?3400:6400;
 const x=rig({rows,offset:2600,wait:90000,stamp,
   price:(t,c)=>c!==code?10:stamp(t)===3400?9:9.01,
   low:(t,c)=>c===code&&stamp(t)>=3400?9:9.01,
   delay:(_,t)=>!t?1250:t===1250?4600:500});
 x.stream.guard(day,new Map(),[code]);x.useTrades(()=>[]);
 await x.until(10000);
 assert.deepEqual(x.calls.map(q=>q.at),[0,1250,3460,5850,8850]);
 assert.deepEqual(x.observed.filter(q=>q.c===code&&q.price===9).map(q=>q.time),['10:00:06']);
 assert.equal(x.scan().state(9000).lock.time,'10:00:06');
 assert.equal(x.stream.session.lines[code].tick.price,9.01);
 assert.equal(x.peak,2);assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
// A publisher lagging by 0.5 s would return the previous tick forever
// if the one-off +60 ms request permanently moved the cadence.
async function resumePhase(lag){
 const rows=names.slice(0,3),code=rows[0].code;
 const stamp=t=>Math.floor((t+2600-lag)/3000)*3000-2600;
 const x=rig({rows,offset:2600,wait:90000,stamp,delay:(_,t)=>t===1250?4600:1250,
   price:(t,c)=>c!==code?10:stamp(t)===400?9:stamp(t)<400?9.01:9.30,
   low:(t,c)=>c!==code?10:stamp(t)>=400?9:9.01});
 x.stream.guard(day,new Map(),[code]);x.useTrades(()=>[]);
 await x.until(30000);
 assert.deepEqual(x.calls.slice(0,4).map(q=>q.at),[0,1250,3460,7250]);
 for(const call of x.calls.slice(3))assert.equal(call.at-stamp(call.at),850);
 assert.equal(x.scan().state(27000).lock.time,'10:00:03');
 assert.equal(x.stream.session.lines[code].tick.price,9.30);
 assert.equal(x.peak,2);assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
async function ordering(mode){
 const rows=names.slice(0,3),code=rows[0].code;
 const reverse=['reverse','conflict','later'].includes(mode),future=mode==='future';
 const missing=['blank','omitted','old','denied'].includes(mode);
 const page=mode==='inflight'||mode==='mismatch';
 const x=rig({rows,offset:2600,wait:90000,
   delay:(_,t)=>!t?1250:t===1250?4600:t===3460?mode==='later'?2600:500:4600,
   stamp:t=>!t?-2600:t===1250?reverse?3400:page?-2600:400:t===3460?reverse?400:future?5400:3400:6400,
   price:(t,c)=>c!==code?10:!t?9.01:t===1250?9.01:page?9.04:9,
   low:(t,c)=>c!==code?10:!t||t===1250&&(!reverse||mode==='conflict')?9.01:9,
   blank:(c,t)=>mode==='blank'&&c===code&&t===3460,
   omit:(c,t)=>mode==='omitted'&&c===code&&t===3460,
   status:(_,t)=>mode==='denied'&&t===3460?429:200,
   exchange:t=>mode==='old'&&t===3460?'2026-12-24':day});
 x.stream.guard(day,new Map(),[code]);
 x.useTrades((c,_,at)=>c!==code||at<4750?[]:missing?
   ['101/10:00:06/9','100/10:00:03/9.01']:page?
   ['102/10:00:06/'+(mode==='inflight'?'9.04':'9.05'),'101/10:00:03/9','100/10:00:00/9.01']:[]);
 const recent=x.feeds.recent;
 x.feeds.recent=async(...args)=>{const r=await recent(...args);await x.sleep(900);return r};
 await x.until(7000);
 const l=x.stream.session.lines[code];
 assert.deepEqual(x.exceptions,[]);
 const valid=['reverse','later','inflight','blank','omitted'].includes(mode);
 if(valid&&missing){
   const hit=x.observed.filter(q=>q.c===code&&q.price===9);
   assert.equal(hit.length,1,mode);assert.equal(hit[0].time,'10:00:06');
   assert.equal(hit[0].at-3400,3350);
 }else if(valid){
   assert.equal(x.recovered.length,1,mode);
   assert.equal(x.recovered[0].time,'10:00:03');
   assert.equal(x.scan().state(3000).lock.time,'10:00:03');
   assert.equal(l.tick.time,'10:00:06');
   assert.equal(l.tick.price,page?9.04:9.01)
 }else{
   assert(!x.recovered.length&&!x.observed.some(r=>r.price===9),mode);
   assert(!x.scan().state(3000).lock,mode)
 }
 x.stream.stop()
}
// A successful HTTP round-trip is not proof of a fresh price. The
// alternative snapshot is dated :06 and the transaction page is empty.
async function staleSnapshot(mode){
 const rows=names.slice(0,mode==='many'?6:1),code=rows[0].code,requests=[];
 const slow=['lateRepeat','lateBlank','fresh','revision','lateFresh'].includes(mode);
 const x=rig({rows,wait:90000,delay:(_,t)=>t>=6000&&slow?2500:850,
   stamp:t=>t<6000||mode==='fresh'||mode==='lateFresh'?t:mode==='backward'?2000:3000,
   price:t=>mode==='far'?9.25:t>=6000&&mode==='revision'?9.06:9.01,
   omit:(_,t)=>t>=6000&&mode==='omit',blank:(_,t)=>t>=6000&&['blank','lateBlank'].includes(mode),
   exchange:t=>t>=6000&&mode==='wrongDay'?'2026-12-24':day,
   status:(_,t)=>t<6000?200:mode==='denied'?403:mode==='limited'?429:200,
   dayQuote:async(sym,at,sleep)=>{
     requests.push([sym.slice(2),at]);
     const key='20261225',q=Array(49).fill('');
     Object.assign(q,{2:sym.slice(2),3:'9',4:'10',30:key+(mode==='future'?(at<12000?'100012':'100018'):'100006'),33:'10',34:'9',47:'11',48:'9'});
     if(mode==='fresh')q[3]=q[34]='9.01';
     await sleep(500);
     return {ok:true,json:async()=>({code:0,data:{[sym]:{qt:{[sym]:q},data:[{date:key,data:[]}]}}})}
   }});
 const held=rows.at(-1).code;
 const plans=new Map(mode==='many'||mode==='holding'||mode==='plan'?[[held,{code:held,planLabel:mode==='plan'?'':'持仓'}]]:[]);
 x.stream.guard(day,plans,['ordinary','holding','plan'].includes(mode)?[]:rows.map(x=>x.code));
 x.useTrades(()=>mode==='trades'?['101/10:00:06/9','100/10:00:03/9.01']:[]);
 await x.until(8750);
 if(mode==='removed')x.stream.watch([]);
 if(mode==='stop')x.stream.stop();
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 await x.until(14000);
 const success=['repeat','blank','omit','backward','lateRepeat','lateBlank','holding','plan','many'].includes(mode);
 const floors=x.observed.filter(q=>q.price===9);
 if(success){
   assert.equal(floors.length,mode==='many'?4:1,mode);
   if(mode==='many'){
     assert.equal(requests[0][0],held);
     assert.equal(new Set(requests.map(([c])=>c)).size,requests.length);
     for(const [,at] of requests)assert(requests.filter(([,t])=>t>=at&&t<at+3000).length<=2)
   }else assert.equal(requests.length,1,mode);
   for(const hit of floors){
     assert.equal(hit.time,'10:00:06');
     assert.equal(hit.at-6000,mode==='many'?([held,code].includes(hit.c)?2500:5500):slow?2550:3000,mode)
   }
   assert.equal(x.scan().state(6000).lock.time,'10:00:06')
 }else{
   if(['ordinary','far','limited','denied','wrongDay','trades'].includes(mode))assert.deepEqual(requests,[],mode);
   if(mode==='trades')assert.equal(floors.length,1);
   else assert.equal(floors.length,0,mode)
 }
 assert.deepEqual(x.exceptions,[],mode);x.stream.stop()
}
// The minute endpoint has a separate qt vector and a different date
// envelope. A bar at the lower limit never supplies the proof.
async function spareSlot(mode){
 const rows=names.slice(0,mode==='budget'?3:1),code=rows[0].code,requests=[],key='20261225';
 const x=rig({rows,wait:90000,stamp:t=>t<6000||mode==='fresh'&&t>=9000?t:3000,
   delay:(_,t)=>t>6000&&mode==='fresh'?300:850,price:t=>mode==='revised'&&t>=9000?9.08:9.01,
   dayQuote:async(sym,at,sleep,signal)=>{
     requests.push(['day',at,sym]);
     if(mode==='limited'||mode==='denied')return {ok:false,status:mode==='limited'?429:403};
     if(mode==='unavailable')return {ok:false,status:503};
     if(mode==='timeout')return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
     if(mode==='network')throw new TypeError('offline');
     if(mode==='badData')return {ok:true,json:async()=>{throw new SyntaxError('invalid response')}};
     if(['expired','differentBase','accepted','dayWins','alternateWins'].includes(mode)){
       if(mode==='dayWins'||mode==='alternateWins')await sleep(1800);
       const qt=Array(49).fill('');
       Object.assign(qt,{2:sym.slice(2),3:'9',4:mode==='differentBase'?'10.1':'10',
         30:key+(mode==='expired'?'100003':'100006'),33:'10',34:'9',47:'11',48:'9'});
       return {ok:true,json:async()=>({code:0,data:{[sym]:{qt:{[sym]:qt},data:[{date:key,data:[]}]}}})}
     }
     return {ok:true,json:async()=>({code:0,data:{}})}
   },
   minuteQuote:async(sym,at,sleep)=>{
     requests.push(['second',at,sym]);
     const q=Array(49).fill('');
     Object.assign(q,{2:sym.slice(2),3:'9',4:'10',30:key+'100006',33:'10',34:'9',47:'11',48:'9'});
     const stock={data:{date:key,data:['1000 9.00']},qt:{[sym]:q}};
     if(mode==='bar')delete stock.qt;
     if(mode==='wrongDay')stock.data.date='20261224';
     if(mode==='wrongStock')q[2]='600077';
     if(mode==='wrongTick')q[30]='20261224100006';
     if(mode==='old')q[30]=key+'100004';
     if(mode==='future')q[30]=key+'100011';
     if(mode==='broken')q[3]='9.01';
     if(mode==='conflict')q[4]='10.02';
     await sleep(mode==='late'?2050:mode==='alternateWins'?200:500);
     return {ok:true,json:async()=>({code:0,data:{[sym]:stock}})}
   }});
 x.stream.guard(day,new Map(),rows.map(r=>r.code));
 x.useTrades(()=>[]);
 await x.until(9300);
 if(mode==='stop')x.stream.stop();
 if(mode==='removed')x.stream.watch([]);
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 await x.until(10250);
 if(mode==='raced')x.stream.guard(day,new Map(),[]);
 await x.until(15000);
 for(const [,at] of requests)assert(requests.filter(([,t])=>t>=at&&t<at+3000).length<=2);
 const none=['revised','fresh','stop','removed','unprotected','denied','limited','accepted'].includes(mode);
 const hit=x.observed.filter(r=>r.price===9);
 if(mode==='budget'){
   // Two shared starts per interval. The third stock gets its first
   // request before the remaining slot goes to a deferred verification.
   assert.deepEqual(requests.map(([api,at,c])=>[api,at,c.slice(-1)]),[
    ['day',8000,'1'],['day',8000,'2'],['day',11000,'3'],['second',11000,'1'],
    ['second',14000,'2'],['second',14000,'3']]);
   assert.deepEqual(hit.map(r=>[r.c,r.time,r.at]),[[code,'10:00:06',11500]]);
   assert.equal(x.scan().state(6000).lock.time,'10:00:06');
   assert.deepEqual(x.exceptions,[]);x.stream.stop();return
 }
 // The original check and a later independent fetch are separate.
 // Never count an old response that had a future timestamp on receipt.
 const checks=requests.filter(([k])=>k==='second');
 assert.equal(checks.filter(([,at])=>at<13000).length,none?0:1,mode);
 const repeat=['bar','wrongDay','wrongStock','wrongTick','old','future','broken','conflict','late'].includes(mode);
 if(mode==='revised'){
   assert.deepEqual(requests.map(([api,t])=>[api,t]),[['day',8500],['day',13350],['second',13900]]);
   assert.equal(hit.length,0,'the old snapshot expired before requalification');
 }else assert.equal(checks.length,none?0:repeat?2:1,mode);
 if(mode==='future'){
   assert.equal(checks[1][1],13050);
   assert.deepEqual(hit.map(r=>[r.time,r.at]),[['10:00:11',13550]]);
   assert.deepEqual(x.exceptions,[]);x.stream.stop();return
 }
 const positive=['ok','expired','differentBase','accepted','timeout','network','unavailable','badData','dayWins','alternateWins'].includes(mode);
 assert.equal(hit.length,Number(positive),mode);
 if(hit.length){
   const expected={accepted:2500,dayWins:4300,alternateWins:4200};
   assert.equal(hit[0].at-6000,expected[mode]??4500,mode);
   assert.equal(x.scan().state(6000).lock.time,'10:00:06')
 }
 assert.deepEqual(x.exceptions,[]);x.stream.stop()
}
async function snapshot(mode){
 const rows=names.slice(0,mode==='many'?8:1),code=rows[0].code,requests=[];
 const x=rig({rows,wait:90000,delay:(_,t)=>t<6000?1250:mode==='raced'?2300:4600,
   price:t=>t<6000?9.01:mode==='conflictMain'?9.03:9,
   dayQuote:async(sym,at,sleep)=>{
     requests.push([sym,at]);
     const key='20261225',q=Array(49).fill('');
     Object.assign(q,{2:sym.slice(2),3:'9.00',4:'10.00',30:key+'100006',33:'10',34:'9',47:'11',48:'9'});
     const stock={qt:{[sym]:q},data:[{date:key,data:['1000 9.00']}]};
     if(mode==='other')q[2]='600077';
     if(mode==='prior')q[30]='20261224100006';
     if(mode==='minute')delete stock.qt;
     if(mode==='noDate')stock.data=[];
     if(mode==='future')q[30]=key+'100009';
     if(mode==='frozen')q[30]=key+'100003';
     if(mode==='invalid')q[30]=key+'096066';
     if(mode==='origin')q[4]='10.02';
     if(mode==='limit')q[48]=q[3]=q[34]='9.01';
     if(mode==='upper')q[47]='11.01';
     if(mode==='reopen')q[3]='9.01';
     if(mode==='low')q[34]='9.02';
     if(mode==='nonprice')q[3]='0x9';
     await sleep(mode==='expired'?2100:500);
     return {ok:mode!=='limited',status:mode==='limited'?429:200,
       json:async()=>({code:mode==='error'?1:0,data:{[sym]:stock}})}
   }});
 x.stream.guard(day,new Map(),mode==='ordinary'?[]:rows.map(r=>r.code));
 x.useTrades(()=>[]);
 await x.until(8150);
 if(mode==='stop')x.stream.stop();
 if(mode==='removed')x.stream.watch([]);
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 if(mode==='priorEvidence')x.stream.session.lines[code].recentEdges=[['10:00:06',9.03]];
 await x.until(10200);
 assert.equal(requests.length,mode==='ordinary'?0:mode==='many'?2:1,mode);
 const hit=x.observed.filter(q=>q.time==='10:00:06'&&q.price===9);
 const good=['ok','conflictMain','many'].includes(mode);
 assert.equal(hit.length,good?requests.length:mode==='raced'?1:0,mode);
 if(good){
   assert.equal(x.stream.session.lines[code].tick.backup,true);
   assert.equal(x.scan().state(6000).lock.time,'10:00:06');
   await x.until(10750);
   assert.equal(x.stream.session.lines[code].tick.price,9);
   assert.equal(x.observed.filter(q=>q.c===code&&q.time==='10:00:06').length,1)
 }
 assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
// One malformed band must not poison a day lock. A missing field is
// different: all consumers should retain an already established price.
async function dayBands(mode){
 const code=names[0].code,minute=mode.startsWith('minute');
 const current=mode==='missing'||mode==='missingBoth'||mode==='unknown';
 const x=rig({rows:names.slice(0,1),wait:minute?4000:90000,delay:()=>850,
   replay:{day,quote:(at,sym,c,f)=>{
     const event=at===6000,price=event?(current?9:mode==='falseFloor'?9.25:9.4):9.4;
     const down=mode==='unknown'||event&&current?'':event&&['falseFloor','falseLow'].includes(mode)?9.25:
       event&&mode==='badLower'?10.25:9;
     const up=event&&mode==='missingBoth'?'':event&&mode==='badUpper'?10.5:11;
     Object.assign(f,{2:c,3:price,4:10,5:10,30:'202612251000'+String(at/1000).padStart(2,'0'),
       33:10,34:event&&mode==='falseLow'?9.25:price,47:up,48:down});
     return 'v_'+sym+'="'+f.join('~')+'";'
   }}});
 x.stream.guard(day,new Map(),[code]);
 let seen=0;
 x.feeds.minute=async c=>{
   if(c===code)seen++;
   return {code:c,day,prev:10,limitUp:mode==='minuteUpper'?10.5:11,
     limitDown:mode==='minuteLower'?9.25:9,points:[['09:30',10]]}
 };
 await x.until(7100);
 const l=x.stream.session.lines[code],signal=x.observed.find(r=>r.c===code&&r.time==='10:00:06');
 if(minute)assert(seen>0,mode);
 if(mode==='unknown'){
   assert(signal&&!signal.down&&!l.down&&!l.downSeenAt,mode)
 }else{
   assert.deepEqual([l.down,l.up],[9,11],mode);
   if(current){
     assert.equal(signal?.down,9,mode);
     assert.equal(signal.at,6850,mode);
     assert.equal(x.scan().state(6000).lock?.time,'10:00:06',mode)
   }else{
     if(!minute)assert.equal(l.time,'10:00:03',mode);
     assert(!l.downSeenAt,mode)
   }
 }
 await x.until(10100);
 assert.equal(l.time,'10:00:09',mode);
 assert.equal(x.scan().state(9000).lock?.time,current&&mode!=='unknown'?'10:00:06':undefined,mode);
 assert.deepEqual(x.exceptions,[]);x.stream.stop()
}
(async()=>{
 const bands=['falseFloor','falseLow','badLower','badUpper','missing','missingBoth','unknown','minuteLower','minuteUpper','minuteValid'];
 for(const mode of bands)await dayBands(mode);
 console.log(bands.length+' session limit checks passed.');
 const elapsed=[];
 const checks=['ok','bar','wrongDay','wrongStock','wrongTick','old','future','broken','conflict','late',
   'stop','removed','unprotected','fresh','revised','raced','limited','denied','budget',
   'accepted','expired','differentBase','timeout','network','unavailable','badData','dayWins','alternateWins'];
 for(const mode of checks)await spareSlot(mode);
 console.log(checks.length+' alternate qt vector and spare slot checks passed.');
 for(const mode of ['core','hold','plan','tail','far','ordinary','frozen','limited']){
   for(const ms of [0,550,1750,2000,2050,2250,2600,2850,2999]){
     const t=await cadence(ms,mode);
     if(['core','hold','plan','tail'].includes(mode))elapsed.push(t)
   }
 }
 for(const mode of ['ok','short','stale','missing','invalid','frozen','alone'])await corroboration(mode);
 for(const trigger of [6000,9000,12000])for(const lag of [500,800,1100,1500,2000])
   for(const role of ['core','hold','plan'])await publication(trigger,lag,role);
 const modes=['ok','other','prior','minute','noDate','future','frozen','invalid','origin','limit','upper','reopen',
   'low','nonprice','expired','error','limited','ordinary','stop','removed','unprotected','priorEvidence','conflictMain','raced','many'];
 for(const mode of modes)await snapshot(mode);
 const staleModes=['repeat','blank','omit','backward','lateRepeat','lateBlank','holding','plan','many','trades',
   'ordinary','far','fresh','lateFresh','revision','wrongDay','future','denied','limited','removed','stop','unprotected'];
 for(const mode of staleModes)await staleSnapshot(mode);
 console.log(staleModes.length+' settled stale quote and independent backup checks passed.');
 const races=['core','hold','plan','overtake','reopen','late','denied','removed','stop','yesterday','unprotected'];
 for(const mode of races)await overlap(mode);
 console.log(races.length+' consecutive-slot checks passed.');
 for(const mode of ['delivered','frozen','stop','removed','unprotected','denied'])await thirdSlot(mode);
 console.log('6 third-slot publication and cancellation checks passed.');
 for(const slots of [2,3])for(const lag of [60,400,500])await frozenResume(slots,lag);
 console.log('6 frozen-clock recovery checks passed.');
 for(const offset of [2000,2299,2500,2600,2999])for(const initial of [1050,1250,1460])
   for(const transport of [3300,4600,4760])await edgeWindow(offset,initial,transport);
 await lateRelease();
 for(const lag of [0,60,61,500,800,850])await resumePhase(lag);
 console.log('6 cadence recovery checks passed.');
 console.log('45 slow-window checks and a delayed re-opening passed.');
 for(const mode of ['reverse','later','conflict','future','blank','omitted','old','denied','inflight','mismatch'])
   await ordering(mode);
 console.log('10 out-of-order quote and trade checks passed.');
 console.log('79 cadence checks, 45 publication checks, '+modes.length+' secondary quote checks. Worst cadence input ms',Math.max(...elapsed))
})().catch(e=>{console.error(e);process.exitCode=1});
