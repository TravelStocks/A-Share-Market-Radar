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
(async()=>{
 const modes=['ok','many','held','plan','opened','ordinary','prior','exchange','code','price','pct','noPct',
   'ambiguous','noFunds','future','stale','invalid','missing','duplicate','partial','stop','removed',
   'unprotected','conflict','fresh','limited','denied','shared','expired','echo','resume'];
 for(const mode of modes)await run(mode);
 console.log(modes.length+' independent seal, ownership and rejection checks passed.')
 const jumps=['repeat','held','plan','batch','slow','blank','omit','empty','wrong','ordinary','healthy','removed','unprotected','stop'];
 for(const price of [9.25,10,10.51,11])for(const mode of jumps)await sudden(mode,price);
 console.log(4*jumps.length+' sudden falls, cancellations and healthy controls passed.')
})().catch(e=>{console.error(e);process.exitCode=1});
