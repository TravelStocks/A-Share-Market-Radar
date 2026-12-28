// The final cell of a strong return is still waiting on a slow HTTP
// batch. Check the production path, including the 80-symbol boundary.
const assert=require('node:assert/strict');
const {rig,watchRig}=require('./test-priority-stream.cjs');
const h=n=>'09:30:'+String(n).padStart(2,'0');
async function runCase(n,mode){
 const rows=Array.from({length:n},(_,i)=>({code:String(600001+i),core:true,name:'样本'+i}));
 const stocks=rows.slice(-3),groups=[{title:'甲',stocks}],ids=stocks.map(r=>r.code);
 const {RiskWatch,run}=watchRig(),seen=[],states=[],checks=[];
 const price=t=>t<15000?9.8:10.15;
 const lag=mode==='early'?1600:mode==='between'?1800:4600;
 const x=rig({rows,offset:-1800000,wait:90000,delay:(cs,t)=>t===24000?lag:1250,price,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups))seen.push([e.kind,e.time,at]);
     states.push([at,RiskWatch.phase('甲',8)?.kind]);
     stream.guard(s.day,new Map(),ids,[stocks])
   }});
 await x.until(1500);
 x.feeds.recent=async(c,day)=>{
   const q=x.stream.session.lines[c].tick;
   const points=[[q.time,q.price]],last=c===ids.at(-1);
   if(q.time===h(21)&&x.calls.some(k=>k.at===24000&&k.codes.includes(c))){
     checks.push(c);
     if(last&&mode==='dip')points.push([h(23),9.87]);
     if(last&&mode==='conflict')points.push([h(24),10.12]);
     if(!last||mode!=='missing')points.push([h(24),10.15]);
     if(last&&mode==='uneven')points.push([h(25),10.15]);
     if(last&&mode==='future')points.push([h(28),10.15]);
     if(last&&mode==='noStart')points.shift()
   }
   await x.sleep(last?450:100);
   return {day,code:c,count:points.length,points,complete:!(last&&mode==='damaged')}
 };
 await x.until(27700);
 const verified=mode==='ok'||lag<2000,info=JSON.stringify({n,mode,checks,seen,states});
 assert.deepEqual(x.exceptions,[]);
 if(lag===4600)for(const c of ids)assert.equal(x.stream.session.lines[c].time,h(21));
 assert.equal(states.some(([at,k])=>at<26000&&k==='强回流'),false,info);
 assert.equal(states.some(([,k])=>k==='强回流'),verified,info);
 const positives=()=>seen.filter(([kind])=>kind==='强回流');
 assert.equal(positives().length,Number(verified),info);
 if(verified){
   assert.equal(positives()[0][1],h(24));
   assert(positives()[0][2]>=26000&&positives()[0][2]<27700);
   await x.until(29100);
   assert.equal(positives().length,1,'late snapshot caused a second strong confirmation')
 }
 if(mode==='dip')assert(seen.some(([kind,t])=>kind==='核心回落'&&t===h(23)),info);
 x.stream.stop()
}
(async()=>{
 for(const n of [3,81])for(const mode of ['ok','early','between','conflict','missing','noStart','uneven','damaged','future','dip'])
   await runCase(n,mode);
 console.log('20 slow-wave cases passed including partial, unsafe, reversed and cross-batch paths.')
})().catch(e=>{console.error(e);process.exitCode=1});
