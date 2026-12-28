// Slow and incomplete review quotes in the second and third HTTP batches.
// Use the real polling adapter, scheduler and theme engine without a network.
const assert=require('node:assert/strict');
const {rig,watchRig}=require('./test-priority-stream.cjs');
const rows=n=>Array.from({length:n},(_,j)=>({code:String(600001+j),name:'样本'+(j+1),core:true}));
async function delayedFloor(n,fault){
 const stocks=rows(n),code=stocks.at(-1).code,first=n>160?6180:6000;
 const x=rig({rows:stocks,wait:30000,
   delay:(cs,t)=>fault==='stall'&&cs.includes(code)&&t===first?4500:180,
   omit:(c,t)=>fault==='partial'&&t===first&&c===code,
   status:(cs,t)=>t===first&&cs.includes(code)&&typeof fault==='number'?fault:200,
   price:(t,c)=>c===code&&t>=4000?9:10,stamp:t=>t>=6000&&t<9000?4000:t});
 await x.until(11300);x.stream.stop();
 const attempts=x.calls.filter(k=>k.at>=first&&k.at<9000&&k.codes.includes(code));
 const retryable=![403,429].includes(fault);
 assert.equal(attempts.length,retryable?2:1);
 if(fault==='stall')assert(attempts[0].aborted&&attempts[1].at===first+850);
 if(fault==='partial')assert.deepEqual(attempts[1].codes,[code]);
 assert(x.peak<=3);
 assert.deepEqual(x.collisions,[]);
 assert.deepEqual(x.exceptions,[]);
 const hits=x.observed.filter(q=>q.c===code&&q.price===9&&q.time==='10:00:04');
 assert.equal(hits.length,Number(retryable));
 if(!retryable)return 0;
 assert(hits[0].at-4000<5000);
 assert.equal(x.calls.filter(k=>k.codes.includes(code)&&k.at>=9000).length,1);
 return hits[0].at-4000
}
async function crowded(n,delay,chart,mode){
 const stocks=rows(n),last=stocks.at(-1).code;
 const groups=[{title:'主图',stocks:stocks.slice(0,-3)},{title:'跟踪',stocks:stocks.slice(-3)}];
 const {run}=watchRig(),seen=[],calls=[],time=t=>'09:30:'+String(t).padStart(2,'0');
 const price=t=>t<15000?9.96:t<21000?10.09:10.03;
 const x=rig({rows:stocks,offset:-1800000,wait:90000,delay:()=>delay,price,
   high:t=>t<15000?10:10.09,low:(t,c)=>c===last&&t>=16000?9.55:9.96,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups,chart))if(e.theme==='跟踪')seen.push([e.time,e.kind,at])
   }});
 await x.until(1500);
 let active=0,peak=0;
 x.feeds.recent=async(code,day)=>{
   const q=x.stream.session.lines[code].tick,sec=Number(q.time.slice(-2));
   calls.push([code,sec]);peak=Math.max(peak,++active);
   const points=Array.from({length:sec+1},(_,i)=>i).filter(t=>t%3===0||code===last&&t===16)
     .map(t=>[time(t),t===16?9.55:price(t*1000)]);
   await x.sleep(450);active--;
   if(code===last&&mode==='empty')points.length=0;
   return {code,day,count:points.length,points,complete:true}
 };
 await x.until(39900);x.stream.stop();
 const first=calls.filter(x=>x[1]===18).map(x=>x[0]);
 assert(peak<=5&&first.length<=10&&new Set(first).size===first.length);
 assert(first.slice(0,5).includes(last));
 const hits=seen.filter(e=>e[1]==='核心回落');
 assert(!seen.some(e=>e[1]==='强回流'));
 assert.deepEqual(x.exceptions,[]);
 assert.equal(hits.length,mode==='empty'?0:1);
 if(mode==='empty')return 0;
 assert.equal(hits[0][0],'09:30:16');
 assert(hits[0][2]-16000<5000);
 return hits[0][2]-16000
}
// A retry in the middle of a polling round must not switch off the
// last batch's own interval checks or its held strong-return candidate.
async function afterRetry(mode){
 const stocks=rows(161),last=stocks.at(-1).code,skip=stocks[80].code;
 const groups=[{title:'主图',stocks:stocks.slice(0,-3)},{title:'跟踪',stocks:stocks.slice(-3)}];
 const {RiskWatch,run}=watchRig(),seen=[],requests=[];
 const x=rig({rows:stocks,wait:90000,offset:-1800000,delay:()=>180,
   price:(t,c)=>c>='600159'?t<15000?9.8:10.15:10,
   omit:(c,at)=>c===skip&&at===24000,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups,'主图'))if(e.theme==='跟踪')seen.push([e.time,e.kind,at])
   }});
 await x.until(1500);
 x.feeds.recent=async(code,day)=>{
   const tick=x.stream.session.lines[code].tick,points=[[tick.time,tick.price]];
   if(code===last&&tick.time==='09:30:24'){
     requests.push(code);
     if(mode==='empty')points.length=0;
     if(mode==='dip')points.unshift(['09:30:23',9.87])
   }
   await x.sleep(450);
   return {code,day,count:points.length,points,complete:true}
 };
 await x.until(26800);
 assert(x.calls.some(c=>c.at===24180&&c.codes.length===1&&c.codes[0]===skip));
 assert.deepEqual(requests,[last]);
 const alarms=seen.filter(e=>e[1]==='核心回落');
 assert.equal(alarms.length,Number(mode==='dip'));
 if(mode==='dip')assert(alarms[0][0]==='09:30:23'&&alarms[0][2]-23000<=5000);
 if(mode==='empty')assert.equal(RiskWatch.phase('跟踪',8)?.kind,'行情待核');
 assert.equal(seen.filter(e=>e[1]==='强回流').length,Number(mode==='clean'));
 assert.deepEqual(x.collisions,[]);
 assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
async function sealTime(mode){
 const stocks=rows(81),last=stocks.at(-1).code;
 const x=rig({rows:stocks,wait:90000,delay:(cs,t)=>cs.includes(last)&&t===6000?4500:180,
   price:(t,c)=>c===last&&t>=6000?9:10});
 await x.until(5500);
 x.stream.guard('2026-12-25',new Map(),[last]);
 const requests=[];
 x.feeds.recent=async(code,day)=>{
   requests.push(code);
   const points=[['10:00:05',9]];
   if(mode==='conflict')points.push(['10:00:05',9.1]);
   if(mode==='opened')points.push(['10:00:06',9.2]);
   if(mode==='future')points[0][0]='10:00:08';
   if(mode==='old')points[0][0]='10:00:02';
   await x.sleep(mode==='late'?600:90);
   return {code,day:mode==='wrong'?'2026-12-24':day,points,count:points.length,complete:mode!=='broken'}
 };
 await x.until(7800);
 assert.deepEqual(requests,[last]);
 const hits=x.observed.filter(q=>q.c===last&&q.price===9);
 assert.equal(hits.length,1);
 assert.equal(hits[0].at,7030,'do not delay the floor for an outstanding trade page');
 assert.equal(hits[0].time,'10:00:06','preserve the actual quote timestamp');
 assert.equal(hits[0].seal,mode==='valid'?'10:00:05':undefined,mode);
 assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
async function ahead(mode){
 const stocks=rows(3);
 const {run,RiskWatch}=watchRig(),groups=[{title:'跟踪',stocks}],seen=[],states=[];
 const x=rig({rows:stocks,wait:90000,offset:-1800000,delay:()=>180,
   price:(t,c)=>t<15000?9.80:mode==='reverse'&&t>=27000&&c==='600003'?9.80:10.15,
   onPaint(s,stream,at){
     // An unrelated detail response is already one cell ahead of these cores.
     if(at>=24000&&at<27000&&mode!=='normal')s.asof='09:30:27';
     for(const e of run(s,stream,groups,'跟踪'))seen.push([e.time,e.kind,at]);
     if(at>=24000&&at<30000)states.push([at,RiskWatch.phase('跟踪',at<27000?8:9)?.kind])
   }});
 await x.until(1500);
 x.feeds.recent=async(code,day)=>{
   const q=x.stream.session.lines[code].tick;
   const points=[[q.time,q.price]];
   if(q.time==='09:30:24'&&code==='600003'&&mode==='dip')points.unshift(['09:30:23',9.87]);
   await x.sleep(450);
   return {code,day,count:points.length,points,complete:true}
 };
 await x.until(32000);x.stream.stop();
 const strong=seen.filter(e=>e[1]==='强回流');
 assert.deepEqual(strong.map(e=>e[0]),['ahead','normal'].includes(mode)?['09:30:24']:[]);
 if(mode==='ahead')assert(strong[0][2]>=27000&&strong[0][2]<=31000);
 if(mode!=='normal')assert(!states.some(([at,kind])=>at<27000&&kind==='强回流'));
 if(mode==='reverse'||mode==='dip')
   assert(seen.some(e=>e[1]==='核心回落'&&e[0]===(mode==='dip'?'09:30:23':'09:30:27')));
 assert.deepEqual(x.exceptions,[]);
}
async function bothLanes(){
 const stocks=rows(85),started=[],candidates=stocks.slice(0,5).concat(stocks.slice(-5));
 const x=rig({rows:stocks,wait:90000,delay:()=>180,omit:(c,t)=>t===6000});
 await x.until(5400);
 x.stream.prefer(candidates);
 x.stream.guard('2026-12-25',new Map(candidates.slice(3,5).map(r=>[r.code,r])),stocks.map(r=>r.code));
 x.feeds.recent=async(code,day)=>{
   started.push(code);await x.sleep(450);
   return {code,day,count:0,complete:true,points:[]}
 };
 await x.until(7200);
 assert.equal(started.length,5);
 assert.equal(new Set(started).size,5);
 assert.equal(x.calls.filter(c=>c.at===6180).length,2);
 assert.deepEqual(x.collisions,[]);
 assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
(async()=>{
 const report=[];
 for(const n of [80,81,160,161])for(const fault of ['stall','partial',503,403,429])
   report.push({n,fault,ms:await delayedFloor(n,fault)});
 for(const n of [10,11,12])for(const delay of [180,1250])for(const chart of ['主图','跟踪'])for(const mode of ['dip','empty'])
   report.push({n,delay,chart,mode,ms:await crowded(n,delay,chart,mode)});
 for(const mode of ['dip','empty','clean'])await afterRetry(mode);
 for(const mode of ['valid','wrong','conflict','opened','late','broken','future','old'])await sealTime(mode);
 await bothLanes();
 for(const mode of ['normal','ahead','reverse','dip'])await ahead(mode);
 if(process.env.RADAR_SHOTS)require('node:fs').writeFileSync(require('node:path').join(process.env.RADAR_SHOTS,
   'review-pressure.json'),JSON.stringify(report,null,2));
 console.log('Floor, crowd, later batch, seal evidence, simultaneous failures, clock lead: 20 + 24 + 3 + 8 + 1 + 4 passed. Worst simulated ms',
   Math.max(...report.filter(x=>x.fault).map(x=>x.ms)),Math.max(...report.filter(x=>x.mode).map(x=>x.ms)))
})().catch(e=>{console.error(e);process.exitCode=1});
