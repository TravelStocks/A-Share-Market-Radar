// Both the priority poll and its retry can miss a symbol. Exercise the
// real quote parser, timers, and transaction parser on that same clock.
const assert=require('node:assert/strict');
const {rig}=require('./test-priority-stream.cjs');
const day='2026-12-25',code='600001';
const h=s=>'10:00:'+String(s).padStart(2,'0');
const rows=[{code,name:'样本',core:true}];
async function check(mode){
 const exit=mode==='reopen',late=mode==='timeout',stale=['repeat','blank','backward'].includes(mode);
 const x=rig({rows,wait:90000,delay:(_,t)=>late&&t===6180?6000:180,
   omit:(_,t)=>!stale&&(t===6000||t>=6180&&t<9000&&!['old','timeout'].includes(mode)),
   blank:(_,t)=>mode==='blank'&&t===6000,
   stamp:t=>mode==='old'&&t===6180||mode==='repeat'&&t===6000?3000:mode==='backward'&&t===6000?2000:t,
   price:t=>t<9000||exit?10:9});
 await x.until(5500);
 x.stream.guard(day,new Map(),[code]);
 const data=['101/'+h(4)+'/9','100/'+h(3)+'/10'];
 if(exit)data.unshift('102/'+h(5)+'/9.15');
 if(mode==='conflict')data.unshift('102/'+h(4)+'/9.15');
 if(mode==='future')data.unshift('102/'+h(7)+'/9');
 if(mode==='mismatch')data[1]='100/'+h(3)+'/10.02';
 if(mode==='broken')data[0]='103/'+h(4)+'/9';
 if(mode==='rally')data[0]='101/'+h(4)+'/10.6';
 if(mode==='bad')data[0]='101/'+h(4)+'/8.92';
 x.useTrades(()=>data);
 const recent=x.feeds.recent;
 x.feeds.recent=async(...args)=>{
   const r=await recent(...args);
   await x.sleep(mode==='race'?3400:mode==='delayed'?890:90);
   if(mode==='day')r.day='2026-12-24';
   if(mode==='code')r.code='600002';
   return r
 };
 await x.until(6310);
 if(mode==='stopped')x.stream.stop();
 if(mode==='removed')x.stream.watch([]);
 await x.until(8000);
 const l=x.stream.session.lines[code],hits=x.observed.filter(q=>q.price===9);
 assert.deepEqual(x.exceptions,[]);
 assert.equal(l.time,h(3));assert.equal(l.tick.time,h(3));assert.equal(l.tick.price,10);
 const positive=stale||['missing','old','delayed','timeout','reopen'].includes(mode);
 if(stale)assert.equal(x.calls.filter(k=>k.at>=6000&&k.codes.includes(code)).length,1);
 assert.equal(hits.length,Number(positive&&!exit),mode);
 assert.equal(x.recovered.length,Number(exit),mode);
 if(positive){
   assert.equal(l.downSeenAt,h(4));
   assert.equal(x.scan().state(5000).lock.time,h(4));
   assert.equal(x.scan().state(5000).checks[0].sealed,!exit);
   assert.equal(x.Three.observedTick(l).price,exit?9.15:9);
   assert(!x.scan().state(3000).lock);
   assert(x.stream.evidence(h(4),'核心回落',[code])>0);
   if(!exit)assert(hits[0].time===h(4)&&hits[0].at-4000<=3500);
   assert(!JSON.stringify(l).includes('confirmedPrint'));
 }else{
   assert(!l.repair&&!l.confirmedPrint&&!l.downSeenAt,mode);
   assert.equal(x.stream.evidence(h(4),'核心回落',[code]),0)
 }
 if(positive||mode==='race'){
   await x.until(10400);
   assert.equal(l.tick.time,h(9));assert.equal(x.Three.observedTick(l).time,h(9));
   assert.equal(x.observed.filter(q=>q.time===h(4)).length,Number(positive&&!exit));
   assert.equal(x.recovered.length,Number(exit));
   if(!positive)assert.equal(x.scan().state(9000).lock.time,h(9))
 }
 x.stream.stop()
}
(async()=>{
 const cases=['missing','old','reopen','timeout','delayed','broken','conflict','future','mismatch','rally','bad','day','code','stopped','removed','race','repeat','blank','backward'];
 for(const mode of cases)await check(mode);
 console.log(cases.length,'replacement failures and independent floor evidence passed')
})().catch(err=>{console.error(err);process.exitCode=1});
