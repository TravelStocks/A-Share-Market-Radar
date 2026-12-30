// Saturated secondary sources, real adapter + exchange clock, no network.
const assert=require('node:assert/strict'),{rig}=require('./test-priority-stream.cjs');
const day='2026-12-25',key='20261225';
const rows=Array.from({length:5},(_,i)=>({code:String(600001+i),name:'样本'+i}));
const names=rows.map(r=>r.code);
async function run(mode,count=2,offset=0){
 const calls=[],inflight=new Set(),picks=rows.slice(0,count);
 const token=(c,t)=>[c,t].join('/');
 function start(sym,at,api){
   const c=sym.slice(2);
   assert(!inflight.has(c));inflight.add(c);
   calls.push({api,at,c});return c
 }
 const x=rig({rows:picks,wait:90000,delay:()=>850,offset,
   price:(t,c)=>mode==='revised'&&t>=9000&&c===names[0]?9.04:9.01,
   stamp:(t,c)=>t<6000||mode==='fresh'&&t>=9000&&c===names[0]?t:3000,
   dayQuote:async(sym,at,sleep)=>{
     const c=start(sym,at,'day');
     await sleep(100);inflight.delete(c);
     if(mode==='empty')return {ok:true,json:async()=>({code:0,data:{}})};
     return {ok:false,status:mode==='denied'?403:mode==='limited'?429:503}
   },
   minuteQuote:async(sym,at,sleep)=>{
     const c=start(sym,at,'minute'),q=Array(49).fill('');
     const t=mode==='old'?3:mode==='expired'?5:mode==='first'?6:mode==='future'?20:9;
     const stamp=key+'1000'+String(t).padStart(2,'0');
     Object.assign(q,{2:c,3:'9',4:mode==='base'?'10.1':'10',30:stamp,33:'10',34:'9',47:'11',48:'9'});
     const packet={data:{date:mode==='otherDay'?'20261224':key,data:['1000 9.00']},qt:{[sym]:q}};
     if(mode==='bars')delete packet.qt;
     await sleep(500);inflight.delete(c);
     return {ok:true,json:async()=>({code:0,data:{[sym]:packet}})}
   }
 });
 const plans=new Map();
 if(mode==='priority'){
   plans.set(names[3],{code:names[3]});
   plans.set(names[4],{code:names[4],planLabel:'持仓处理计划'})
 }
 x.stream.guard(day,plans,picks.map(p=>p.code));x.useTrades(()=>[]);
 await x.until(10500);
 if(mode==='stop')x.stream.stop();
 if(mode==='removed')x.stream.watch([]);
 if(mode==='unprotected')x.stream.guard(day,new Map(),[]);
 if(mode==='changed')x.stream.guard(day,new Map(),[names[1]]);
 await x.until(11250);
 if(mode==='raced')x.stream.guard(day,new Map(),[]);
 await x.until(15700);
 for(const {at} of calls){
   assert(calls.filter(r=>r.at>=at&&r.at<at+3000).length<=2,JSON.stringify(calls))
 }
 const last=new Map();
 for(const {at,c,api} of calls){
   const key=token(c,api);
   assert(at-(last.get(key)??-Infinity)>=3000,'no retry storm');
   last.set(key,at)
 }
 assert.deepEqual(x.exceptions,[]);
 const hits=x.observed.filter(r=>r.price===9);
 if(['stale','empty','first','priority'].includes(mode)){
   const expected=mode==='priority'?[names[3],names[4]]:picks.map(r=>r.code);
   if(mode==='priority')for(const api of ['day','minute']){
     assert.deepEqual(calls.filter(r=>r.api===api).slice(0,2).map(r=>r.c),[names[4],names[3]])
   }
   for(const c of expected){
     const found=hits.filter(q=>q.c===c);
     assert.equal(found.length,1,JSON.stringify({mode,count,c,calls,hits}));
     const trigger=mode==='first'?6000:9000;
     assert.equal(found[0].time,trigger===6000?'10:00:06':'10:00:09');
     assert(found[0].at+offset-trigger<=10000);
     if(c===names[0])assert.equal(x.scan().state(trigger).lock.time,found[0].time)
   }
 }else if(mode==='revised'){
   // The old price's verification is retired. Only the second outage
   // and a new pair of lookups can act on the revised, still-stale quote.
   assert.deepEqual(calls.filter(r=>r.c===names[0]).map(r=>[r.api,r.at]),
     [['day',8000],['day',13350],['minute',14000]]);
   assert.deepEqual(hits.map(r=>[r.c,r.at]),[[names[1],11500],[names[0],14500]]);
 }else if(['fresh','changed'].includes(mode)){
   assert.deepEqual(hits.map(r=>r.c),[names[1]],mode)
 }else assert.equal(hits.length,0,mode);
 if(['stop','removed','unprotected','denied','limited'].includes(mode))
   assert.equal(calls.filter(r=>r.api==='minute').length,0,mode);
 x.stream.stop();
 return {mode,count,offset,calls,hits:hits.map(r=>[r.c,r.time,r.at+offset])}
}
// The primary recovers after the first near-floor check, then stalls
// on a different quote. Never reuse the first response or its ownership.
async function secondOutage(source){
 const picks=rows.slice(0,1),calls=[];
 const reply=api=>async(sym,at,sleep)=>{
   calls.push([api,at]);
   const q=Array(49).fill('');Object.assign(q,{2:names[0],3:'9',4:'10',30:key+'100012',33:'10',34:'9',47:'11',48:'9'});
   const data=api==='day'?[{date:key,data:[]}]:{date:key,data:[]};
   await sleep(500);
   return {ok:true,json:async()=>({code:0,data:at>=12000&&api===source?{[sym]:{qt:{[sym]:q},data}}:{}})}
 };
 const x=rig({rows:picks,wait:90000,delay:()=>850,price:t=>t<9000?9.01:9.02,
   stamp:t=>t<6000?t:t<9000?3000:9000,dayQuote:reply('day'),minuteQuote:reply('minute')});
 x.stream.guard(day,new Map(),[names[0]]);x.useTrades(()=>[]);
 await x.until(22000);x.stream.stop();
 assert.deepEqual(x.observed.filter(r=>r.price===9).map(r=>r.time),['10:00:12'],JSON.stringify(calls));
 assert.equal(x.scan().state(12000).lock.time,'10:00:12');
 assert.deepEqual(x.exceptions,[])
}
(async()=>{
 const reports=[];
 for(const endpoint of ['day','minute'])await secondOutage(endpoint);
 for(const mode of ['stale','empty','first','expired','old','base','future','otherDay','bars','stop','removed','unprotected','changed','raced','denied','limited','fresh','revised'])
   reports.push(await run(mode));
 reports.push(await run('stale',3),await run('priority',5));
 console.log(reports.length+' shared budget checks and two fresh outage checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
