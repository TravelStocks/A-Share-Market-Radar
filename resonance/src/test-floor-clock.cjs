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
(async()=>{
 const elapsed=[];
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
 console.log('79 cadence checks, 45 publication checks, '+modes.length+' secondary quote checks. Worst cadence input ms',Math.max(...elapsed))
})().catch(e=>{console.error(e);process.exitCode=1});
