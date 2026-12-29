// Cut the auxiliary tape off at the last saved snapshot. The real quote
// adapter and trade decoder must handle both receipt orders.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {exercise}=require('./test-clock-matrix.cjs');
const codes=['002368','002017','002268'],time='09:30:51',kind='核心回落';
const sample=['2026-12-25',time,'量子科技与AI安全',kind];
(async()=>{
 const results=[];
 for(const background of [false,true])for(let j=0;j<27;j++){
   const offsets=[j%3,Math.floor(j/3)%3,Math.floor(j/9)];
   const r=await exercise(sample,offsets,'short',background,0,1250,codes);
   const alerts=r.events.filter(e=>e.kind===kind||e.paired===kind);
   assert.equal(alerts.length,1,JSON.stringify(r));
   const [drop]=alerts;
   assert.equal(drop.time,time);
   assert.equal(drop.focus,codes[0]);
   assert.equal(drop.plan,'关联计划');
   // Staggered starts can include the first 18.93 quote at :39 or
   // the equal quote at :42, :43 or :44. All must name the same fall.
   assert.match(drop.reason,/关联计划 东信和平、太极股份 .*太极股份 (?:[789]|12) 秒 -1\.22%/);
   assert(!drop.discard&&drop.detected>0&&drop.detected<=8000);
   assert(!r.events.some(e=>e.kind==='强回流'));
   const simultaneous=r.events.filter(e=>e.time===time&&e.kind==='题材分歧');
   if(!offsets[1]&&offsets[2]){
     assert.equal(simultaneous.length,1);
     if(!offsets[0]){
       assert.equal(drop,simultaneous[0]);
       assert.equal(r.matches.length,0,'both facts in one notification')
     }else{
       assert(drop.upgrade&&drop.repaired);
       assert(simultaneous[0].detected<drop.detected);
       assert(!simultaneous[0].reason.includes(kind));
       const missing=await exercise(sample,offsets,'noTarget',background,0,1250,codes);
       assert(!missing.events.some(e=>e.time===time&&(e.kind===kind||e.paired===kind)),
         'do not backdate a later quote to the missing execution')
     }
   }
   results.push(r)
 }
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'split-upgrades.json'),JSON.stringify(results));
 console.log('Short tape, foreground and other themes:',results.length,'trials + 8 missing-trade controls.',
   'Last drop received (ms)',Math.max(...results.flatMap(r=>r.events.filter(e=>e.kind===kind||e.paired===kind).map(e=>e.detected))));
 const trio=['000158','002261','600410'],limited=[];
 for(const [d,ref,signal] of [[25,'09:49:48','回流启动'],[25,'09:50:06','强回流'],
   [25,'09:50:39','题材分歧'],[29,'10:29:24','回流启动']]){
   for(let j=0;j<27;j++){
     const offsets=[j%3,Math.floor(j/3)%3,Math.floor(j/9)];
     const r=await exercise(['2026-12-'+d,ref,'华为算力',signal],offsets,'short',false,0,1250,trio);
     assert.equal(r.matches.length,1,JSON.stringify(r));
     const [e]=r.matches;
     // Do not backdate the hold or borrow a pre-diversion anchor. The
     // deadline still runs from the original full-tape reference.
     const expected=signal==='强回流'&&offsets[2]?'09:50:09':
       d===29&&!offsets[0]&&offsets[1]&&offsets[2]?'10:29:27':ref;
     assert.equal(e.time,expected,JSON.stringify(r));
     assert(e.detected>0&&e.detected<=8000&&!e.discard);
     assert.deepEqual(new Set(e.leaders),new Set(trio));
     if(signal==='题材分歧'){
       assert(e.detected<=5000);
       assert(e.reason.includes('较 09:50:'+[15,17,16][offsets[0]]));
       assert.match(e.reason,/常山北明 -0\.84%/);
     }
     if(signal==='强回流')assert.match(e.reason,/广度持续 9 秒/);
     else assert(!r.events.some(x=>x.kind==='强回流'));
     limited.push(r)
   }
 }
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'limited-trio.json'),JSON.stringify(limited));
 console.log('Three leaders with partial history:',limited.length,'trials. Max ms from full reference',
   Math.max(...limited.map(r=>r.matches[0].detected)))
})().catch(e=>{console.error(e);process.exitCode=1});
