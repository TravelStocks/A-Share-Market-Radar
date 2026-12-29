// The independent pool dates a seal. It cannot provide a continuous
// quote path, establish the first touch, or certify a rebound.
const assert=require('node:assert/strict');
const {rig}=require('./test-priority-stream.cjs');
const day='2026-12-25';
const rows=[{code:'600001',name:'样本甲'},{code:'002467',name:'样本乙'},{code:'600003',name:'样本丙'}];
async function run(mode){
 const calls=[],many=mode==='many',names=many?rows:rows.slice(0,1);
 const {code}=names[0];
 const resumes=['fresh','resume','echo'].includes(mode);
 const x=rig({rows:names,wait:90000,price:t=>resumes&&t>=9000?mode==='echo'?9:9.09:9.01,
   stamp:t=>t<6000||resumes&&t>=9000?t:3000,
   delay:(_,t)=>mode==='fresh'&&t>=9000?100:850,
   downPool:async(url,at,sleep)=>{
     calls.push(at);
     assert.equal(url.searchParams.get('date'),'20261225');
     const pool=names.map(r=>({c:r.code,m:r.code.startsWith('6')?1:0,n:r.name,p:9000,zdp:-10,
       lbt:100006,oc:0,fba:360000}));
     const q=pool[0];
     if(mode==='price')q.p=9010;
     if(mode==='pct')q.zdp=-9.8;
     if(mode==='ambiguous')q.p='9000';
     if(mode==='noPct')delete q.zdp;
     if(mode==='noFunds')q.fba=0;
     if(mode==='opened')q.oc=2;
     if(mode==='code')q.c='600123';
     if(mode==='exchange')q.m=0;
     if(mode==='future')q.lbt=100014;
     if(mode==='stale')q.lbt=100003;
     if(mode==='expired')q.lbt=100004;
     if(mode==='invalid')q.lbt=100060;
     if(mode==='missing')delete q.lbt;
     if(mode==='duplicate')pool.push({...q,p:9010});
     await sleep(mode==='expired'?2800:['fresh','removed','stop','unprotected','conflict'].includes(mode)?1050:500);
     if(mode==='denied'||mode==='limited')return {ok:false,status:mode==='limited'?429:403};
     return {ok:true,json:async()=>({rc:0,data:{qdate:mode==='prior'?20261224:20261225,
       tc:mode==='partial'?2:pool.length,pool:mode==='partial'&&calls.length>1?[]:pool}})}
   }});
 const held=names.at(-1);
 const plans=new Map(['held','plan'].includes(mode)?[[held.code,{...held,planLabel:mode==='held'?'持仓':''}]]:[]);
 x.stream.guard(day,plans,['ordinary','held','plan'].includes(mode)?[]:names.map(r=>r.code));
 x.useTrades(()=>[]);
 if(mode==='shared'){
   await x.until(8350);
   const pending=x.feeds.floorPool(day);
   assert.equal(x.feeds.floorPool(day),pending)
 }
 await x.until(8750);
 if(mode==='removed')x.stream.watch([]);
 if(mode==='stop')x.stream.stop();
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 if(mode==='conflict')x.stream.session.lines[code].recentEdges=[['10:00:06',9.02]];
 await x.until(14950);
 const expected=['ok','many','held','plan','opened','shared','echo','resume'].includes(mode);
 const hits=x.observed.filter(q=>q.price===9&&(!resumes||q.time==='10:00:06'));
 assert.equal(hits.length,expected?names.length:0,mode);
 if(expected){
   assert.deepEqual(calls,[mode==='shared'?8350:8500],mode);
   assert.equal(x.scan().state(6000).lock.time,'10:00:06');
   for(const hit of hits){
     assert.equal(hit.time,'10:00:06');assert.equal(hit.at,calls[0]+500);
     const l=x.stream.session.lines[hit.c];
     assert.equal(l.recentEdges.filter(([t])=>t==='10:00:06').length,1);
     if(resumes){
       assert.equal(l.time,'10:00:12');
       assert.equal(x.Three.observedTick(l).price,mode==='echo'?9:9.09);
       assert.equal(x.scan().state(12000).lock.time,'10:00:06','a later quote cannot move the lock');
       continue
     }
     assert.equal(l.time,'10:00:03','the raw quote must remain frozen');
     assert.equal(l.tick.price,9.01);
     assert.equal(x.Three.observedTick(l).price,9);
   }
 }
 if(mode==='ordinary')assert.deepEqual(calls,[]);
 if(['limited','denied'].includes(mode))assert.equal(calls.length,1);
 assert.deepEqual(x.exceptions,[],mode);x.stream.stop()
}
// At the time the tape stops a protected name may still be trading
// flat, up or far above the floor. Only a matching independent seal
// can turn that gap into a confirmed warning. Never fan out by stock.
async function sudden(mode,price){
 const calls=[],single=[],names=mode==='batch'?rows:rows.slice(0,1),c=names[0].code;
 const live=mode==='healthy',skip=mode==='ordinary',aborted=['removed','stop','unprotected'].includes(mode);
 const fast=()=>{single.push(1);throw Error('no individual snapshot expected')};
 const x=rig({rows:names,wait:90000,price:()=>price,high:()=>11,low:()=>Math.min(10,price),
   stamp:t=>t<6000||live?t:3000,dayQuote:fast,minuteQuote:fast,
   delay:(_,t)=>t>=6000&&mode==='slow'?4600:850,
   blank:(_,t)=>mode==='blank'&&t>=6000,omit:(_,t)=>mode==='omit'&&t>=6000,
   downPool:async(url,at,sleep)=>{
     calls.push(at);
     const pool=mode==='empty'?[]:names.map(r=>({c:r.code,m:r.code.startsWith('6')?1:0,n:r.name,p:9000,zdp:-10,
       lbt:100006,oc:0,fba:320000}));
     if(mode==='wrong')pool[0].zdp=-9.87;
     await sleep(750);
     return {ok:true,json:async()=>({rc:0,data:{qdate:20261225,tc:pool.length,pool}})}
   }});
 const guarded=mode==='held'||mode==='plan';
 x.stream.guard(day,new Map(guarded?[[c,{code:c,planLabel:mode==='held'?'持仓':''}]]:[]),
   skip||guarded?[]:names.map(r=>r.code));
 x.useTrades(()=>[]);
 await x.until(8750);
 if(mode==='removed')x.stream.watch([]);
 if(mode==='stop')x.stream.stop();
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 await x.until(15000);
 const hits=x.observed.filter(q=>q.price===9);
 const expected=!live&&!skip&&!aborted&&!['empty','wrong'].includes(mode);
 assert.equal(hits.length,expected?names.length:0,JSON.stringify({mode,price,calls,hits}));
 if(live||skip)assert.deepEqual(calls,[]);
 for(let i=1;i<calls.length;i++)assert(calls[i]-calls[i-1]>=3000,mode);
 if(expected){
   assert.equal(calls.length,1,mode);
   for(const hit of hits){
     assert.equal(hit.time,'10:00:06');assert.equal(hit.stored,price);
     assert(hit.at>=calls[0]+750&&hit.at-6000<=8000)
   }
   assert.equal(x.scan().state(6000).lock.time,'10:00:06')
 }
 assert.deepEqual(single,[],'individual requests stay reserved for near-floor names');
 assert.deepEqual(x.exceptions,[],mode);x.stream.stop()
}
// A market-level check may have just completed while the provider
// was still building its list. That empty response cannot occupy both
// chances to verify a seal. Exercise early transport failure separately.
async function turnover(mode,price){
 const calls=[],single=[],batch=mode==='many'?rows:rows.slice(0,1);
 const rejecting=['retryDenied','denied','badRequest','wrongDay','healthy'].includes(mode);
 const cancel=['stop','remove','revised','newer','release','swapOwner'].includes(mode);
 const failed=['outage','reset','retryDenied','held','plan'].includes(mode);
 const cached=mode==='cached'||mode==='pending';
 const code=batch[0].code;
 const x=rig({rows:batch,wait:90000,price:t=>mode==='revised'&&t>=9000?price+.01:price,high:()=>11,low:()=>Math.min(10,price),
   stamp:t=>t<6000||mode==='healthy'||mode==='newer'&&t>=9000?t:3000,
   exchange:t=>mode==='wrongDay'&&t>=6000?'2026-12-24':day,
   status:(_,t)=>{
     if(t<6000)return 200;
     if(mode==='reset')throw new TypeError('connection reset');
     return mode==='denied'?403:mode==='badRequest'?400:mode==='retryDenied'&&t>6000?429:failed?503:200
   },
   delay:(_,t)=>t>=6000&&mode==='slow'?4600:850,
   dayQuote:async()=>{single.push('day');throw Error('snapshot unavailable')},
   minuteQuote:async()=>{single.push('minute');throw Error('snapshot unavailable')},
   downPool:async(url,at,sleep)=>{
     calls.push(at);
     const first=calls.length===1;
     await sleep(first&&mode==='pending'?600:250);
     if(first&&mode==='poolDenied')return {ok:false,status:429};
     if(first&&mode==='poolFailure')return {ok:false,status:503};
     if(first&&mode==='poolReset')throw new TypeError('reset after request');
     const pool=first&&!failed?[]:batch.map(r=>({c:r.code,m:r.code.startsWith('6')?1:0,n:r.name,p:9000,zdp:-10,
        lbt:100006,oc:0,fba:310000}));
     if(mode==='expired')await sleep(2100);
     return {ok:true,json:async()=>({rc:0,data:{qdate:20261225,tc:pool.length,pool}})}
   }});
 const plan=['held','plan'].includes(mode);
 x.stream.guard(day,new Map(plan?[[code,{code,planLabel:mode==='held'?'持仓':''}]]:[]),plan?[]:batch.map(r=>r.code));
 x.useTrades(()=>[]);
 if(cached){await x.until(8100);x.feeds.floorPool(day)}
 await x.until(9750);
 if(mode==='stop')x.stream.stop();
 if(mode==='remove')x.stream.watch([]);
 if(mode==='release')x.stream.guard(day,new Map(),[]);
 if(mode==='swapOwner')x.stream.session.lines[code]={...x.stream.session.lines[code],tick:null};
 if(mode==='conflict')x.stream.session.lines[code].recentEdges=[['10:00:06',9.13]];
 await x.until(14000);
 const hits=x.observed.filter(q=>q.price===9),success=!rejecting&&!cancel&&!['expired','conflict','poolDenied'].includes(mode);
 const trace=JSON.stringify({mode,price,calls,hits});
 assert.equal(hits.length,success?batch.length:0,trace);
 if(rejecting)assert.equal(calls.length,0,trace);
 if(['stop','remove','release','poolDenied','newer'].includes(mode))assert.equal(calls.length,1,trace);
 if(success){
   assert.equal(calls.length,failed?1:2,trace);
   for(const hit of hits){
     assert.equal(hit.stored,price);assert.equal(hit.time,'10:00:06');
     assert(hit.at>=calls.at(-1)+250&&hit.at-6000<=8000,trace)
   }
   assert.equal(x.scan().state(6000).lock.time,'10:00:06')
 }
 for(let i=1;i<calls.length;i++)assert(calls[i]-calls[i-1]>=3000,trace);
 if(price>9.1)assert.deepEqual(single,[],trace);
 assert.deepEqual(x.exceptions,[],trace);x.stream.stop()
}
(async()=>{
 const modes=['ok','many','held','plan','opened','ordinary','prior','exchange','code','price','pct','noPct',
   'ambiguous','noFunds','future','stale','invalid','missing','duplicate','partial','stop','removed',
   'unprotected','conflict','fresh','limited','denied','shared','expired','echo','resume'];
 for(const mode of modes)await run(mode);
 console.log(modes.length+' independent seal, ownership and rejection checks passed.')
 const jumps=['repeat','held','plan','batch','slow','blank','omit','empty','wrong','ordinary','healthy','removed','unprotected','stop'];
 for(const price of [9.25,10,10.51,11])for(const mode of jumps)await sudden(mode,price);
 console.log(4*jumps.length+' sudden falls, cancellations and healthy controls passed.');
 const turns=['outage','reset','held','plan','emptyFirst','cached','pending','many','slow','retryDenied','denied','badRequest',
   'wrongDay','healthy','stop','remove','revised','newer','release','swapOwner','expired','conflict','poolDenied','poolFailure','poolReset'];
 const failures=[];
 for(const price of [10.24,9.01])for(const mode of turns){
   try{await turnover(mode,price)}catch(e){failures.push(e.message.split('\n')[0])}
 }
 assert.deepEqual(failures,[]);
 console.log(2*turns.length+' pool refresh, transport and cancellation checks passed.')
})().catch(e=>{console.error(e);process.exitCode=1});
