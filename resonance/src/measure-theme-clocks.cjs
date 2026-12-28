// Replay actual dated price changes and all groups competing for the
// same detail slots. Exclude the final-day pool, future quotes and minutes.
const {rig,watchRig}=require('./test-priority-stream.cjs');
const {fixture,Three,Discipline,names}=require('./benchmark-stream.cjs');
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
async function run(theme,from,to,lag,delay=1250,chart=theme){
 const day='2026-12-28',start=Three.toSec(from),end=Three.toSec(to);
 const {session:s,tape}=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname,'../history/'+day+'.json.gz'))));
 const {review,saved}=fixture(day,Three.hms(start+9));
 const groups=Discipline.roster(review.groups,names);
 for(const g of groups)g.stocks=g.stocks.filter(x=>!/^(30|68)/.test(x.code));
 const plans=new Map(review.plans.filter(r=>!/^(30|68)/.test(r.code)).map(x=>[x.code,x]));
 const rows=Object.keys(saved.lines).map(code=>({code,name:names[code]}));
 const symbols=new Set(groups.find(g=>g.title===theme).stocks.map(x=>x.code));
 const signals=[],probes=[],w=watchRig(),ticks=new Map(),lead=3250-lag*1000;
 for(const {code:c} of rows){
   const line=s.lines[c],out=saved.lines[c],tapeRows=tape.stocks[c];
   let low=line.open,high=low,price=low,k=0;
   const readings=[];
   for(let i=0;Three.at(i)<=end+6;i++){
     const t=Math.max(34200,Three.at(i)-lag);
     while(k<tapeRows.length&&tapeRows[k][0]<=t){
       price=tapeRows[k++][1];high=Math.max(high,price);low=Math.min(low,price)
     }
     if(Three.at(i)<=start){
       out.frames3[i]=price;out.delays3[i]=Three.at(i)-t;
       out.time=Three.hms(t);out.tick={time:out.time,price,low,high}
     }else readings.push({price,t,low,high})
   }
   ticks.set(c,readings)
 }
 saved.asof=Three.hms(Math.max(34200,start-lag));
 const replay={day,saved,quote(at,sym,c,f){
   const x=ticks.get(c)?.[Math.floor(at/3000)],l=s.lines[c];
   if(!x)return '';
   Object.assign(f,{2:c,3:x.price,4:l.base,5:l.open,30:day.replaceAll('-','')+Three.hms(x.t).replaceAll(':',''),33:x.high,34:x.low,47:l.up,48:l.down});
   return 'v_'+sym+'="'+f.join('~')+'";'
 }};
 const x=rig({rows,replay,wait:240000,offset:(start-36000)*1000+lead,delay:()=>delay,
   onPaint(session,stream,at){
     if(!at)return;
     for(const e of w.run(session,stream,groups,chart,'',plans)){
       if(e.theme===theme&&['题材分歧','核心回落','回流启动','题材启动','强回流','水下修复'].includes(e.kind)){
         const elapsed=at+lead+(start-Three.toSec(e.time))*1000;
         assert(elapsed>=0,'future alarm '+theme+' '+e.time);
         signals.push({time:e.time,kind:e.kind,elapsed,reason:e.reason})
       }
     }
   }});
 x.useTrades((c,tick,ms)=>{
   const now=start+Math.floor((ms+lead)/1000);
   probes.push([c,ms+lead]);
   return tape.stocks[c].filter(([u])=>u<=now&&u>now-70).slice(-100).map(([u,p],i)=>[i,Three.hms(u),p].join('/')).reverse()
 });
 await x.until((end-start)*1000-lead+5300);
 x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 for(let i=10;i<probes.length;i++)assert(probes[i][1]-probes[i-10][1]>=2500,'detail budget exceeded');
 return {day,theme,lag,delay,chart,signals,count:probes.length,relevant:probes.filter(([c])=>symbols.has(c)).length}
}
async function main(){
 const report=[];
 const cases=[
   ['锂电池','09:30:00','09:32:03',[['09:30:06','题材分歧'],['09:30:27','回流启动'],['09:30:36','题材分歧'],
     ['09:31:39','回流启动'],['09:31:57','核心回落'],['09:32:00','题材分歧']]],
   ['机器人与稀土','10:07:48','10:09:03',[['10:09:00','题材分歧']]]
 ];
 for(const [theme,a,b,expected] of cases)for(const delay of [1250,90])for(const lag of [0,1,2]){
   const r=await run(theme,a,b,lag,delay);
   assert(!r.signals.some(e=>e.kind==='强回流'));
   const matches=expected.map(([ref,kind])=>{
     const found=r.signals.filter(e=>e.kind===kind&&Math.abs(Three.toSec(e.time)-Three.toSec(ref))<=2);
     assert.equal(found.length,1,JSON.stringify({ref,kind,r}));
     const e=found[0],offset=Three.toSec(e.time)-Three.toSec(ref);
     // Count both the actual observation clock and any lag from the
     // change-tape reference. Earlier warnings cannot offset latency.
     const elapsed=e.elapsed+Math.max(0,offset)*1000;
     assert(elapsed<=5000,JSON.stringify({ref,kind,e,elapsed}));
     return {ref,time:e.time,kind,elapsed}
   });
   console.log(theme,lag,delay,matches.length,Math.max(...matches.map(x=>x.elapsed)));
   report.push({...r,matches})
 }
 assert.equal(report.flatMap(x=>x.matches).length,42);
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'theme-clocks.json'),JSON.stringify(report,null,2))
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={run};
