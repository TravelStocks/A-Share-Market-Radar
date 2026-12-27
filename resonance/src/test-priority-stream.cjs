// Exercise the real per-batch HTTP adapter and three-second timers on a
// deterministic clock. No request leaves the process.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=['model','feeds','live'].map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n');
const day='2026-12-25',priorDay='2026-12-24',base=Date.parse(day+'T10:00:00+08:00');
const watched=Array.from({length:82},(_,j)=>({code:String(600001+j),name:'样本'+j}));
const leader=watched[0].code,tail=watched.at(-1).code,other='600999';
const time=ms=>new Date(base+ms+28800000).toISOString().slice(11,19);
function rig({session=day,wait=0,delay=()=>900,price=()=>10,stamp=ms=>ms,exchange=()=>day}={}){
 let now=0,id=0,peak=0;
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
 async function fetch(url){
   const at=now,syms=url.split('q=')[1].split(','),codes=syms.map(c=>c.slice(2));
   calls.push({at,codes});
   for(const c of codes){if(pending.has(c))collisions.push(c);pending.add(c)}
   peak=Math.max(peak,calls.filter(x=>!x.done).length);
   const call=calls.at(-1);
   const body=syms.map(sym=>{
     const c=sym.slice(2),f=Array(49).fill('');
     Object.assign(f,{2:c,3:price(at,c),4:10,5:10,30:exchange(at).replaceAll('-','')+time(stamp(at)).replaceAll(':',''),
       33:10,34:price(at,c),47:11,48:9});
     return 'v_'+sym+'="'+f.join('~')+'";'
   }).join('\n');
   await sleep(delay(codes,at));
   for(const c of codes)pending.delete(c);
   call.done=true;
   return {ok:true,arrayBuffer:async()=>new TextEncoder().encode(body).buffer}
 }
 class FakeDate extends Date{static now(){return base+now}}
 const ctx={setTimeout:later,clearTimeout:i=>timers.delete(i),Date:FakeDate,fetch,TextDecoder,AbortController,
   console:{warn:(...args)=>exceptions.push(args)},localStorage:{getItem(){},setItem(){}}};
 ctx.window=ctx;
 const marketStream=vm.runInNewContext(src+'\n;marketStream',ctx);
 Object.assign(ctx.Feeds,{pools:async()=>{
   if(wait)await sleep(wait);
   return {day,stamp:'10:00',up:[],down:[]}
 },minute:async()=>({}),yesterday:async()=>({}),recent:undefined,labels:undefined});
 const seed={day:session,stamp:'10:00',lines:{},up:[],down:[],yest:[{code:other,name:'对照'}]};
 const stream=marketStream(seed,s=>paints.push({at:now,price:s.lines[leader]?.tick?.price}),()=>{},()=>{},(s,c,q)=>{
   observed.push({c,at:now,time:q.time,price:q.price,stored:s.lines[c]?.tick?.price,down:q.down,prev:q.prev})
 });
 stream.urgent(watched.map(r=>r.code));stream.watch(watched);stream.start();
 return {stream,calls,observed,paints,until,collisions,exceptions,get peak(){return peak}}
}
async function main(){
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
main().catch(e=>{console.error(e);process.exitCode=1});
