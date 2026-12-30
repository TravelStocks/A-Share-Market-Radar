// Keep proofs continuous through several frozen polls. Prices below are
// synthetic, including the dip and the opposite moves in the split test.
const assert=require('node:assert/strict');
const {rig,watchRig}=require('./test-priority-stream.cjs');
const h=n=>'09:30:'+String(n).padStart(2,'0');
async function chain(mode,n){
 const rows=Array.from({length:n},(_,i)=>({code:String(600001+i),core:true,name:'样本'+i}));
 const stocks=rows.slice(-3),groups=[{title:'甲',stocks}],ids=stocks.map(r=>r.code);
 const {run}=watchRig(),seen=[];
 const split=mode==='split',cross=mode.startsWith('cross');
 const price=(t,i)=>split?(t>=21?[9.88,10.12,10][i]:10):t<15?9.8:10.15;
 const limit=split?18:cross?21:12;
 const stamp=t=>t>=30000?t:Math.min(limit*1000,t);
 const x=rig({rows,offset:-1800000,wait:90000,
   delay:()=>1250,stamp,price:t=>price(stamp(t)/1000,0),
   blank:(c,t)=>(mode==='blank'||cross)&&t>limit*1000&&t<30000,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups))seen.push([e.kind,e.time,at]);
     const team=mode==='changed'&&at>=23000?stocks.slice(0,2):stocks;
     stream.guard(s.day,new Map(),ids,[team])
   }});
 await x.until(1500);
 x.feeds.recent=async(c,day)=>{
   const last=c===ids.at(-1),i=ids.indexOf(c),points=[];
   const poll=x.calls.filter(k=>k.codes.includes(c)).at(-1).at/1000;
   const through=cross?Math.min(poll,last&&poll===24?21:24):poll;
   for(let t=0;t<=through;t+=3){
     if(last&&poll>=24){
       if(t===24&&mode==='dip')points.push([h(23),9.87]);
       if(t===21&&mode==='late-dip')points.push([h(20),9.87]);
       if(t===21&&mode==='no-anchor'||t===24&&mode==='missing')continue;
       if(t===18&&mode==='revised'){points.push([h(t),9.97]);continue}
     }
     points.push([h(t),price(t,i)])
   }
   if(!last&&cross&&poll>=27)points.push([h(24),10.12]);
   if(last&&mode==='future'&&poll>=24)points.push([h(poll+3),10.15]);
   if(last&&mode==='wrong-day'&&poll>=24)day='2025-01-02';
   await x.sleep(last===(mode!=='cross-first')?450:100);
   return {day,code:c,count:points.length,points,complete:!(last&&mode==='broken'&&poll>=24)}
 };
 await x.until(29600);
 assert.deepEqual(x.exceptions,[]);
 const info=JSON.stringify({mode,n,seen});
 const hits=k=>seen.filter(([kind])=>kind===k);
 const check=(kind,t)=>{
   const events=hits(kind);
   assert.equal(events.length,1,info);
   assert.equal(events[0][1],h(t),info);
   assert(events[0][2]>=t*1000+1700&&events[0][2]<t*1000+8000,info)
 };
 if(split)check('题材分歧',21);
 else{
   if(!cross)check('回流启动',15);
   if(mode==='dip')check('核心回落',23);
   if(mode==='ok'||mode==='blank'){
     check('强回流',24);
     for(const code of ids){
       const l=x.stream.session.lines[code];
       assert.equal(l.time,h(limit));
       assert.equal(l.confirmedPrint.time,h(27))
     }
     await x.until(32500);
     check('强回流',24)
   }else assert.equal(hits('强回流').length,0,info)
 }
 x.stream.stop()
}
(async()=>{
 const modes=['ok','blank','split','dip','late-dip','missing','no-anchor','revised',
   'future','wrong-day','broken','changed','cross-first','cross-last'];
 for(const mode of modes)for(const n of [3,81])await chain(mode,n);
 console.log(modes.length*2,'repeated-poll checks passed, including revised or missing trades and cross-round collisions.')
})().catch(e=>{console.error(e);process.exitCode=1});
