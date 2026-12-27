// Use the production polling lane, gap tracker and watch engine with
// simultaneous themes. No browser clock or market provider is involved.
const assert=require('node:assert/strict');
const {rig,watchRig}=require('./test-priority-stream.cjs');
const day='2026-12-25';
const roster=Array.from({length:12},(_,i)=>({code:String(600001+i),core:true,name:'样本'+(i+1)}));
const group=(title,index)=>({title,stocks:roster.slice(index*3,index*3+3)});
async function together(selected,mode){
 const count=mode==='budget'?4:2;
 const groups=Array.from({length:count},(_,i)=>group('甲乙丙丁'[i],i));
 const rows=groups.flatMap(g=>g.stocks),target=groups.at(-1).title;
 const {RiskWatch,run}=watchRig(),seen=[],log=[],requests=[];
 const x=rig({rows,offset:-1800000,wait:90000,delay:()=>180,price:t=>t<15000?9.8:10.15,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups,selected))seen.push({at,area:e.theme,kind:e.kind,time:e.time});
     log.push([at,RiskWatch.phase(target,8)?.kind])
   }});
 await x.until(1500);
 let concurrent=0,peak=0;
 x.feeds.recent=async(code,d)=>{
   const tick=x.stream.session.lines[code].tick;
   requests.push([code,tick.time]);
   peak=Math.max(++concurrent,peak);
   await x.sleep(450);concurrent--;
   const points=[[tick.time,tick.price]];
   if(tick.time==='09:30:24'&&code==='600006'){
     if(mode==='dip')points.unshift(['09:30:21',10.15],['09:30:23',9.87]);
     if(mode==='missing')points.length=0
   }
   return {day:d,code,points,count:points.length,complete:true}
 };
 await x.until(25200);
 const atClose=requests.filter(([,t])=>t==='09:30:24').map(([c])=>c);
 assert.equal(peak,5);
 assert.equal(new Set(atClose).size,atClose.length);
 assert.equal(atClose.length,Math.min(count*3,10));
 const inArea=area=>seen.filter(e=>e.area===area&&e.kind==='强回流');
 assert.deepEqual(inArea('甲').map(e=>e.time),['09:30:24']);
 if(mode==='clean'){
   assert.deepEqual(inArea(target).map(e=>e.time),['09:30:24']);
   if(selected==='甲')assert(inArea(target)[0].at>=25080,'wait for the queued proof')
 }else{
   assert.equal(inArea(target).length,0);
   assert(!log.some(([,state])=>state==='强回流'),'no transient false positive');
   if(mode==='dip'){
     const warning=seen.filter(e=>e.area===target&&e.kind==='核心回落');
     assert.equal(warning.length,1);
     assert.equal(warning[0].time,'09:30:23');
     assert(warning[0].at-23000<=5000)
   }else assert.equal(log.at(-1)[1],'行情待核')
 }
 assert.deepEqual(x.exceptions,[]);
 x.stream.stop()
}
async function floor(reversed){
 const rows=roster.slice(0,3);
 const three=rows.map((r,i)=>({title:'组'+i,stocks:[r]}));
 const {run}=watchRig(),seen=[],requested=[];
 const x=rig({rows,wait:90000,offset:2800,delay:()=>1250,
   price:(at,c)=>at>=18000&&c==='600003'?9:9.06,stamp:t=>t===15000?11200:t-2800,
   onPaint(s,stream,at){
     if(!at)return;
     for(const e of run(s,stream,three,'组0','range'))seen.push({...e,delay:at+2800-15000});
     stream.guard(day,new Map(),(reversed?rows.slice().reverse():rows).map(r=>r.code))
   }});
 await x.until(14500);
 x.feeds.recent=async(code,d)=>{
   requested.push(code);
   await x.sleep(450);
   return {code,day:d,count:3,complete:true,points:[
     ['10:00:12',9.06],['10:00:14',9.06],['10:00:15',code==='600003'?9:9.06]]}
 };
 await x.until(21000);
 assert.equal(requested.length,3);
 const locks=seen.filter(e=>e.kind==='周期禁做');
 assert.equal(locks.length,1);
 assert.equal(locks[0].theme,'组2');
 assert.equal(locks[0].time,'10:00:15');
 assert(locks[0].delay>=4500&&locks[0].delay<=5000);
 x.stream.stop();
 return locks[0].delay
}
async function turns(mode){
 const rows=roster.slice(0,6),starts=[];
 const x=rig({rows,wait:90000,delay:()=>180,price:()=>10,low:t=>t>=15000?9.55:10});
 await x.until(14500);
 x.stream.guard(day,new Map([[rows[4].code,rows[4]],[rows[5].code,{...rows[5],planLabel:'持仓'}]]),
   rows.map(r=>r.code));
 x.feeds.recent=async(code,d)=>{
   starts.push(code);await x.sleep(mode==='expired'?2300:450);
   if(mode==='limited')throw Object.assign(new Error('rate limited'),{status:429});
   return {code,day:d,points:[['10:00:12',10],['10:00:14',9.55],['10:00:15',10]]}
 };
 await x.until(15400);
 assert.deepEqual(starts.slice(0,2),['600006','600005']);
 assert.equal(starts.length,5);
 if(mode==='stop')x.stream.stop();
 if(mode==='removed')x.stream.watch(rows.filter(r=>r.code!=='600004'));
 await x.until(17800);
 assert.equal(starts.length,mode==='complete'?6:5,mode);
 for(const {code} of rows){
   const l=x.stream.session.lines[code];
   if(mode==='stop'||mode==='limited'||mode!=='complete'&&code==='600004')assert(!l.recentEdges,mode+' '+code);
   else assert.equal(new Map(l.recentEdges).get('10:00:14'),9.55)
 }
 x.stream.stop()
}
(async()=>{
 for(const sel of ['甲','乙'])for(const mode of ['clean','dip','missing'])await together(sel,mode);
 await together('甲','budget');
 for(const reversed of [false,true])console.log('third floor, milliseconds',await floor(reversed));
 for(const mode of ['stop','removed','expired','limited','complete'])await turns(mode);
 console.log('Simultaneous waves, independent verification, queued drops, limits and cancellation passed.')
})().catch(e=>{console.error(e);process.exitCode=1});
