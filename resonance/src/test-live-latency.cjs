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
// The review roster may list every plan before the only holding. Re-read
// the dated guard at dispatch even if the plan became a holding mid-queue.
async function holdingQueue(mode){
 const focus=rows.slice(0,13),held=focus.at(-1).code,requests=[],paints=[];
 const pair=mode==='pair'?focus.slice(-2):[];
 const x=rig({rows:focus.concat(pair),wait:15000,delay:()=>200,
   onPaint(s,stream,at){if(s.lines[held]?.p[0])paints.push(at)}});
 const guard=active=>x.stream.guard(mode==='expired'?priorDay:day,new Map([
   ...focus.map(r=>[r.code,r]),
   ...(pair.length?pair:active?focus.slice(-1):[]).map(r=>[r.code,{...r,planLabel:'持仓及交易计划'}])
 ]));
 x.stream.prefer(focus.slice(0,4),true);
 guard(mode!=='edit'&&mode!=='undo');
 let active=0,peak=0;
 x.feeds.minute=async(code,day)=>{
   requests.push([code,x.now]);peak=Math.max(peak,++active);
   await x.sleep(2000);active--;
   return {code,day,prev:10,points:[['09:30',10.1]]}
 };
 await x.until(900);
 if(mode==='edit')guard(true);
 if(mode==='undo'){guard(true);x.stream.prefer(focus.slice(-2),true);guard(false)}
 await x.until(10000);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 assert.deepEqual(x.collisions,[]);
 assert.equal(peak,4);
 assert.deepEqual(requests.map(([code])=>code).sort(),focus.map(r=>r.code));
 if(pair.length)assert.deepEqual(requests.slice(0,2),pair.map(r=>[r.code,200]));
 assert.deepEqual(x.calls.filter(r=>r.codes.includes(held)).map(r=>r.at),[0,3000,6000,9000]);
 return [requests.find(([code])=>code===held)[1],paints[0]]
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
// Both chart readers fail before a plan's first history. Keep ordinary
// refresh, denial backoff, late responses and the exchange clock intact.
async function firstChart(mode,offset=0){
 const focus=rows.slice(0,1),code=focus[0].code,calls=[],paint=[];
 const chart=async(sym,at,sleep,signal)=>{
   calls.push(at);
   const count=calls.length;
   if(count<=2){
     if(mode==='timeout')return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout'))));
     if(mode===401||mode===403||mode===429)return {ok:false,status:mode};
     if(mode==='backupDenied'&&count===2)return {ok:false,status:429};
     if(mode==='badDate'&&count===2)return {ok:true,json:async()=>({code:0,data:{
       [sym]:{data:{date:'20261224',prec:'10',data:['0930 10.1']}}
     }})};
     if(mode==='empty'&&count===2)return {ok:true,json:async()=>({code:0,data:{}})};
     if(mode==='gateway')return {ok:false,status:503};
     throw new TypeError('Failed to fetch')
   }
   if(mode==='persistent')throw new TypeError('Failed to fetch');
   if(mode==='stopped'||mode==='updated')await sleep(12500); // transport ignores abort
   return {ok:true,json:async()=>({code:0,data:{
     [sym]:{data:{date:'20261225',prec:'10',data:['0930 10.1','1000 10.2','1030 10.9']}}
   }})}
 };
 const x=rig({rows:focus,offset,wait:60,delay:()=>200,dayQuote:chart,minuteQuote:chart,
   onPaint(s,stream,at){if(s.lines[code]?.p?.[0])paint.push(at)}});
 x.stream.session.yest=focus;
 x.stream.prefer(focus,true);
 if(mode!=='other')x.stream.guard(day,new Map([[code,{code,planLabel:'持仓'}]]));
 x.feeds.minute=x.fetchMinute;
 await x.until(4000);
 const line=x.stream.session.lines[code];
 if(mode==='switch'){
   x.stream.prefer([],false);
   await x.until(8400);x.stream.prefer(focus,true)
 }
 if(mode==='unguarded')x.stream.guard(day,new Map());
 if(mode==='filled')line.p[0]=10.3;
 await x.until(12000);
 if(mode==='stopped')x.stream.stop();
 if(mode==='updated')line.p[0]=10.3;
 await x.until(62000);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 assert.deepEqual(x.collisions,[]);
 if(['network','timeout','gateway','switch'].includes(mode)){
   assert.deepEqual(calls,[60,mode==='timeout'?4360:60,10060]);
   assert.equal(paint[0],10220);
   assert.equal(line.filled,offset<0?0:30,'ignore future minutes');
   assert.equal(line.tick.price,10,'history cannot replace a quote');
   assert.equal(line.tick.time,offset<0?'09:31:00':'10:01:00');
   return paint[0]
 }
 if(mode==='persistent')assert.deepEqual(calls,[60,60,10060,10060],'only one early retry');
 else if(mode==='stopped'||mode==='updated'){
   assert.deepEqual(calls,[60,60,10060],'no second read while waiting');
   assert.equal(line.p[0],mode==='updated'?10.3:null,'discard late chart');
 }else assert.equal(calls.length,typeof mode==='number'?1:2,'keep ordinary backoff: '+mode);
}
(async()=>{
 const market=await focusLatency(false),review=await focusLatency(true),minute=await minuteLatency();
 console.log('Simulated market, custom observation and 16-stock minute recovery (ms)',{market,review,minute});
 for(const result of [market,review])assert.deepEqual(result,{firstRequest:0,firstPaint:410});
 assert.deepEqual(minute.done,{at:5185,requests:20});
 assert.deepEqual(minute.order,['day','minute','day','day','day'],'isolate prior dates, reject wrong dates, expire preference and stop on denial');
 const poolDelays=[60,340,4400];
 console.log('First complete review history (ms) by pool delay',await Promise.all(poolDelays.map(reviewHistory)));
 const timings=await Promise.all(['active','edit','expired'].map(holdingQueue));
 console.log('Holding minute request / paint (ms), active, edited and prior-day guard',timings);
 assert.deepEqual(timings,[[200,2360],[2295,4455],[6485,8645]]);
 assert.deepEqual(await holdingQueue('pair'),[200,2360]);
 assert.deepEqual(await holdingQueue('undo'),[6485,8645]);
 await firstChart('switch');
 await lateSubscription();
 console.log('First plan chart (ms) after two network errors, timeouts or 503s',
   await Promise.all([firstChart('network'),firstChart('timeout'),firstChart('gateway',-1800000)]));
 for(const mode of [401,403,429,'backupDenied','empty','badDate','other','persistent','unguarded','filled','stopped','updated'])
   await firstChart(mode);
 await firstChart('lunch',5395000);
 await firstChart('close',17995000);
})().catch(e=>{console.error(e);process.exitCode=1});
