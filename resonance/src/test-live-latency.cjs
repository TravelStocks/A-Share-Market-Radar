// Deterministic transport tests. All requests use the in-process clock.
const assert=require('node:assert/strict'),{rig}=require('./test-priority-stream.cjs');
const day='2026-12-25',priorDay='2026-12-24';
const rows=Array.from({length:320},(_,j)=>({code:String(600001+j),name:'样本'+j}));
async function focusLatency(review){
 const focus=rows.at(-1),visible=[];
 const x=rig({rows:[],delay:codes=>codes.includes(focus.code)?250:4600,
   onPaint(s,stream,at){if(s.lines[focus.code]?.tick)visible.push(at)}});
 x.stream.session.yest=rows;
 x.stream.prefer([focus],review);
 if(review)x.stream.watch([focus]);
 await x.until(1500);
 if(review)x.stream.watch([focus]);
 await x.until(9700);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 assert.deepEqual(x.collisions,[]);
 assert(x.peak<=3);
 assert.deepEqual(x.calls.filter(r=>r.codes.includes(focus.code)).map(r=>r.at),[0,5100],'coalesce already covered subscriptions');
 return {firstRequest:x.calls.find(c=>c.codes.includes(focus.code)).at,firstPaint:visible[0]}
}
async function lateSubscription(){
 const x=rig({rows:[],wait:200,delay:()=>800});
 await x.until(400);
 x.stream.watch([rows[0]]);
 await x.until(2200);x.stream.stop();
 assert.deepEqual(x.calls.filter(r=>r.codes.includes(rows[0].code)).map(c=>c.at),[1200],
   'a new observation during an in-flight quote still gets its own poll');
 assert.deepEqual(x.collisions,[]);
}
// The review quote and the market pool can arrive in either order. A
// prompt pool must not make the visible minute chart wait for 177 names.
async function reviewHistory(wait){
 const market=rows.slice(0,180),focus=market.slice(-3),held=focus.at(-1).code;
 const requested=[],visible=[];
 const x=rig({rows:focus,wait,delay:codes=>codes.includes(held)?200:4600,
   onPaint(s,stream,at){if(focus.every(({code})=>s.lines[code]?.p[0]))visible.push(at)}});
 x.stream.session.yest=market;
 x.stream.prefer(focus,true);
 x.stream.guard(day,new Map([[held,{code:held,planLabel:'持仓'}]]));
 x.feeds.minute=async(code,day)=>{
   requested.push([code,x.now]);await x.sleep(190);
   return {code,day,prev:10,points:[['09:30',10.1]]}
 };
 await x.until(12000);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 assert.deepEqual(x.collisions,[]);
 assert.deepEqual(requested[0],[held,200],'held stock first after a dated quote');
 assert.deepEqual(requested.filter(([,t])=>t<9200).map(([c])=>c).sort(),focus.map(r=>r.code));
 assert.equal(new Set(requested.map(([c])=>c)).size,requested.length,'no duplicate minute reads');
 assert.deepEqual(x.calls.filter(c=>c.codes.includes(held)).map(c=>c.at),[0,3000,6000,9000,12000]);
 assert(visible[0]<=550,'review history painted independently of slow market batches');
 return visible[0]
}
async function minuteLatency(){
 const calls=[];
 const reply=(sym,date='20261225')=>({ok:true,json:async()=>({code:0,data:{
   [sym]:{data:{date,prec:'10',data:['0930 10.1']}}
 }})});
 const x=rig({rows:[],dayQuote:async(sym,at,sleep,signal)=>{
   calls.push(['day',sym,at]);
   if(at<20000)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))));
   if(sym==='sh600021')return {ok:false,status:429};
   return reply(sym,['sh600020','sh600019'].includes(sym)?'20261224':undefined)
 },minuteQuote:async(sym,at,sleep)=>{
   calls.push(['minute',sym,at]);
   await sleep(150);
   return reply(sym,sym==='sh600019'?'20261224':undefined)
 }});
 x.stream.stop();
 let done;
 // Four parallel readers, same 95 ms spacing as the live minute queue.
 const read=Promise.all(rows.slice(0,4).map(async(_,i)=>{
   for(let j=i;j<16;j+=4){
     if(j>=4)await x.sleep(95);
     const m=await x.fetchMinute(rows[j].code,day);
     assert.equal(m.points[0][1],10.1)
   }
 })).then(()=>{done={at:x.now,requests:calls.length}});
 await x.until(20000);assert(done);await read;
 const history=await x.fetchMinute('600020',priorDay);
 assert.equal(history.day,priorDay);
 const current=x.fetchMinute('600019',day);
 await x.until(21000);
 await assert.rejects(current,/缺少/);
 await x.until(110000);
 const restored=x.fetchMinute('600018',day);
 await x.until(111000);await restored;
 await assert.rejects(x.fetchMinute('600021',day),/429/);
 return {done,order:calls.filter(c=>c[2]>=20000).map(c=>c[0])}
}
(async()=>{
 const market=await focusLatency(false),review=await focusLatency(true),minute=await minuteLatency();
 console.log('Simulated market, custom observation and 16-stock minute recovery (ms)',{market,review,minute});
 for(const result of [market,review])assert.deepEqual(result,{firstRequest:0,firstPaint:410});
 assert.deepEqual(minute.done,{at:5185,requests:20});
 assert.deepEqual(minute.order,['day','minute','day','day','day'],'isolate prior dates, reject wrong dates, expire preference and stop on denial');
 const poolDelays=[60,340,4400];
 console.log('First complete review history (ms) by pool delay',await Promise.all(poolDelays.map(reviewHistory)));
 await lateSubscription();
})().catch(e=>{console.error(e);process.exitCode=1});
