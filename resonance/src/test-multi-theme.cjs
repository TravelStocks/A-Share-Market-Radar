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
// The HTTP adapter splits at 80 symbols. A group can straddle this
// boundary or belong entirely to a later batch. The unselected chart
// must not be used as a source of proof.
async function acrossBatches(n,mode,delay=180,selected='甲'){
 const rows=Array.from({length:n},(_,i)=>({code:String(600001+i),core:true,name:'样本'+(i+1)}));
 const target=rows.slice(-3),last=target.at(-1).code,ids=target.map(r=>r.code);
 const groups=[{title:'甲',stocks:rows.slice(0,-3)},{title:'乙',stocks:target}];
 const {RiskWatch,run}=watchRig(),seen=[],states=[],requests=[];
 const x=rig({rows,offset:-1800000,wait:90000,delay:codes=>codes.includes(last)?delay:180,
   price:(t,c)=>ids.includes(c)?t<15000?9.8:10.15:10,
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups,selected))if(e.theme==='乙')seen.push({at,time:e.time,kind:e.kind});
     states.push(RiskWatch.phase('乙',8)?.kind)
   }});
 await x.until(1500);
 x.feeds.recent=async(code,d)=>{
   const q=x.stream.session.lines[code].tick;
   requests.push([code,q.time]);
   await x.sleep(450);
   const points=[[q.time,q.price]];
   if(code===last&&q.time==='09:30:24'){
     if(mode==='missing')points.length=0;
     if(mode==='dip')points.unshift(['09:30:21',10.15],['09:30:23',9.87])
   }
   return {code,day:d,count:points.length,complete:true,points}
 };
 await x.until(26980);
 x.stream.stop();
 const info=JSON.stringify({n,mode,delay,selected,seen,requests});
 const good=mode==='clean',positive=seen.filter(e=>e.kind==='强回流'),warnings=seen.filter(e=>e.kind==='核心回落');
 assert.equal(positive.length,Number(good),info);
 assert.equal(states.includes('强回流'),good,info);
 if(good)assert(positive[0].at>=24000+delay+450&&positive[0].time==='09:30:24',info);
 if(mode==='missing')assert.equal(states.at(-1),'行情待核',info);
 if(mode==='dip'){
   assert.deepEqual(warnings.map(e=>e.time),['09:30:23'],info);
   assert(warnings[0].at>=24000+delay+450&&warnings[0].at-23000<=5000,info)
 }
 for(const id of ids)assert.deepEqual(requests.filter(([c])=>c===id).map(([,t])=>t),
   ['09:30:18','09:30:21','09:30:24'],info);
 assert.deepEqual(x.collisions,[]);
 assert.deepEqual(x.exceptions,[]);
 return warnings[0]?.at-23000||0
}
async function floor(reversed,mode){
 const rows=roster.slice(0,3);
 const three=rows.map((r,i)=>({title:'组'+i,stocks:[r]}));
 const {run}=watchRig(),seen=[],requested=[];
 const codes=(reversed?rows.slice().reverse():rows).map(r=>r.code);
 // Preserve the original 2.8s offset when monitoring begins mid-session.
 // Once the lane learns the clock, exercise both a fixed exchange grid
 // and a rolling feed whose next timestamp is again a second behind.
 const grid=mode==='grid',late=mode==='late';
 const x=rig({rows,wait:90000,offset:2800,delay:()=>1250,
   price:(at,c)=>at+(grid?2800:0)>=18000&&c==='600003'?9:9.06,
   stamp:t=>{
     const tick=grid?Math.floor((t+2800)/3000)*3000:t;
     return (tick===15000?14000:tick)-2800
   },
   onPaint(s,stream,at){
     if(!at)return;
     for(const e of run(s,stream,three,'组0','range'))seen.push({...e,delay:at+2800-15000});
     stream.guard(day,new Map(),late&&at<14500?[]:codes)
   }});
 await x.until(14500);
 x.stream.guard(day,new Map(),codes);
 x.feeds.recent=async(code,d)=>{
   requested.push([code,x.stream.session.lines[code].tick.time]);
   await x.sleep(450);
   return {code,day:d,count:3,complete:true,points:[
     ['10:00:12',9.06],['10:00:14',9.06],['10:00:15',code==='600003'?9:9.06]]}
 };
 await x.until(21000);
 for(const c of codes)assert.deepEqual(requested.filter(([k])=>k===c).map(([,t])=>t),
   mode==='rolling'?['10:00:14','10:00:17']:['10:00:14']);
 assert.deepEqual(x.collisions,[]);
 const locks=seen.filter(e=>e.kind==='周期禁做');
 assert.equal(locks.length,1);
 assert.equal(locks[0].theme,'组2');
 assert.equal(locks[0].time,'10:00:15');
 assert.equal(locks[0].delay,late?4500:3700);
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
 let worst=0,count=0;
 for(const n of [80,81,82,83,161])for(const mode of ['dip','missing','clean'])
   for(const delay of [180,1250])for(const selected of ['甲','乙']){
     worst=Math.max(worst,await acrossBatches(n,mode,delay,selected));count++
   }
 console.log('Batch boundary, cases and worst dip ms',count,worst);
 for(const sel of ['甲','乙'])for(const mode of ['clean','dip','missing'])await together(sel,mode);
 await together('甲','budget');
 for(const reversed of [false,true])for(const mode of ['late','rolling','grid'])
   console.log('third floor, milliseconds',mode,await floor(reversed,mode));
 for(const mode of ['stop','removed','expired','limited','complete'])await turns(mode);
 console.log('Simultaneous waves, independent verification, queued drops, limits and cancellation passed.')
})().catch(e=>{console.error(e);process.exitCode=1});
