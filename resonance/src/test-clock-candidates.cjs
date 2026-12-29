// Keep every theme and the dated plans active, including other groups
// whose opposite move can block an otherwise valid recovery.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {exercise}=require('./test-clock-matrix.cjs');
const trio=['000158','002261','600410'],peers=['002017','000555','002467'];
const cases=[
 [29,'09:30:30','华为算力','题材启动',trio],
 [29,'09:30:48','华为算力','核心回落',trio],
 [29,'10:18:18','华为算力','题材启动',trio],
 [29,'10:29:24','华为算力','回流启动',trio],
 [28,'10:27:15','华为算力','回流启动',trio],
 [29,'09:34:09','量子与网络安全','题材分歧',peers],
 [25,'09:30:51','量子科技与AI安全','核心回落',['002368','002017','002268']],
 [28,'09:35:39','量子科技与网络安全','集体退潮',['002467','002017','000555']]
];
(async()=>{
 const results=[];
 for(const [date,time,title,kind,ids] of cases){
   for(let j=0;j<27;j++){
     const offsets=[j%3,Math.floor(j/3)%3,Math.floor(j/9)];
     const r=await exercise(['2026-12-'+date,time,title,kind],offsets,null,false,0,1250,ids);
     const tag=[date,time,offsets].join('/');
     const [e]=r.matches;
     assert.equal(r.matches.length,1,tag);
     assert.equal(e.time,time,tag);
     assert(e.detected>=0&&e.detected<=8000,tag);
     assert(!r.events.some(x=>x.kind==='强回流'),tag);
     if(kind==='题材启动'||kind==='回流启动')assert.deepEqual(new Set(e.leaders),new Set(trio),tag);
     if(kind==='核心回落')assert.equal(e.focus,ids[0],tag);
     if(kind==='集体退潮')assert.equal(e.focus,'002467',tag);
     if(kind==='题材分歧'&&offsets[1])assert(r.probes.some(([code,at])=>code==='000555'&&at>=0&&at<e.detected),tag);
     results.push(r)
   }
 }
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'clock-candidates.json'),JSON.stringify(results));
 console.log('Full review, independent quote clocks:',results.length,'cases. Max simulated ms',Math.max(...results.map(x=>x.matches[0].detected)))
})().catch(e=>{console.error(e);process.exitCode=1});
