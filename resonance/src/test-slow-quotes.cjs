// A normal 1.25s quote can be followed by a 4.6s packet. A fall shortly
// after the previous poll must not wait for that slower packet.
const assert=require('node:assert/strict');
const {rig}=require('./test-priority-stream.cjs');
const day='2026-12-25',h=n=>'10:00:'+String(n).padStart(2,'0');
const stocks=Array.from({length:161},(_,i)=>({code:String(600001+i),name:'样本'+i,core:true}));
async function check(mode,count=1){
 const rows=stocks.slice(0,count),code=rows.at(-1).code;
 const start=count>160?6125:6000;
 const normal=mode==='normal',stopped=mode==='stop',open=mode==='open';
 const final=open?9.12:mode==='rise'?10.2:mode==='deep'?9.42:mode==='drop'?9.9:9;
 const t0=mode==='drop'||mode==='deep'||mode==='rise'?10:9.07;
 const x=rig({rows,wait:90000,
   delay:(cs,t)=>cs.includes(code)&&t>=start&&!normal?4600:count>160&&!cs.includes(code)?125:1250,
   price:(t,c)=>c!==code?10:t>=start?final:t0,
   low:(t,c)=>c!==code?10:t>=start&&open?9:t>=start?Math.min(t0,final):t0,
   stamp:t=>t>=start&&t<9000?open?5000:4000:t});
 await x.until(5500);
 const plans=new Map();
 if(mode==='plan')plans.set(code,{code});
 if(mode==='hold')plans.set(code,{code,planLabel:'持仓'});
 x.stream.guard(day,plans,plans.size||mode==='ordinary'?[]:rows.map(r=>r.code));
 const requests=[];
 x.useTrades(c=>{
   if(c!==code)return [];
   const data=['110/'+h(3)+'/'+t0,'111/'+h(4)+'/'+(open?9:final)];
   if(open)data.push('112/'+h(5)+'/9.12');
   if(mode==='conflict')data.push('112/'+h(4)+'/9.1');
   if(mode==='future')data.push('112/'+h(9)+'/9');
   if(mode==='damaged')data.push('114/'+h(5)+'/9');
   if(mode==='empty')return [];
   return data.reverse()
 });
 const previous=x.feeds.recent;
 let active=0,peak=0;
 x.feeds.recent=async(c,d)=>{
   requests.push(c);peak=Math.max(peak,++active);
   const page=await previous(c,d);
   await x.sleep(mode==='race'?3400:450);active--;
   if(mode==='day')page.day='2026-12-24';
   if(mode==='symbol')page.code='600999';
   if(mode==='limited')throw Object.assign(Error('rate limit'),{status:429});
   return page
 };
 await x.until(7750);
 if(stopped)x.stream.stop();
 if(mode==='removed')x.stream.watch([]);
 await x.until(9200);
 const line=x.stream.session.lines[code],tick=x.Three.observedTick(line);
 const accepted=['floor','open','plan','hold','drop','deep'].includes(mode);
 const late=x.observed.filter(r=>r.c===code&&r.time===h(4));
 if(normal||mode==='ordinary')assert(!requests.includes(code));
 else assert(requests.includes(code),mode+' needs a bounded detail check');
 assert(peak<=5);
 assert.equal(x.recovered.filter(r=>r.c===code).length,Number(open));
 if(!normal){
   assert.equal(line.time,h(3));assert.equal(line.tick.price,t0);
   assert.equal(late.length,Number(accepted&&!open),mode);
   assert.equal(tick.price,accepted?final:t0,mode);
   if(accepted)assert.equal(tick.time,h(open?5:4));
   if(final===9&&accepted){
     assert.equal(line.downSeenAt,h(4));assert(late[0].at-4000<=5000);
     if(count===1)assert.equal(x.scan().state(5000).lock.time,h(4))
   }else if(!open)assert(!line.downSeenAt,mode);
   if(!accepted)assert(!line.repair&&!line.confirmedPrint,mode);
 }
 if(!stopped&&mode!=='removed'){
   await x.until(12000);
   assert.equal(line.tick.price,final);
   if(mode==='race')assert.equal(x.observed.filter(r=>r.c===code&&r.time===h(4)).length,1);
   if(count===1&&accepted&&final===9)assert.equal(x.scan().state(5000).lock.time,h(4))
 }
 x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 return accepted&&!open?late[0].at-4000:null
}
async function repeated(mode){
 const rows=stocks.slice(0,1),code=rows[0].code;
 const x=rig({rows,wait:90000,delay:()=>180,omit:(_,t)=>t>=6000&&t<9000,
   stamp:t=>t>=9000?(mode==='equal'?6000:5000):t,price:t=>t>=9000?9.15:10});
 await x.until(5500);x.stream.guard(day,new Map(),[code]);
 x.useTrades(()=>['103/'+h(6)+'/9','102/'+h(5)+'/'+(mode==='retouch'?9.1:9),'101/'+h(4)+'/9','100/'+h(3)+'/10']);
 await x.until(6700);
 const l=x.stream.session.lines[code],hit=x.observed.find(r=>r.price===9);
 assert.equal(l.downSeenAt,h(4));
 assert.equal(hit.seal,h(4));assert.equal(hit.time,h(6));
 assert.equal(x.Three.observedTick(l).time,h(6));
 await x.until(10200);
 assert.equal(x.Three.observedTick(l).price,9);
 const {m,state}=x.scan();
 assert.equal(state(6000).lock.time,h(4));
 assert.deepEqual(Array.from(m.events.filter(e=>e.type==='board'),e=>e.kind),
   mode==='retouch'?['跌停','撬板','再跌停']:['跌停']);
 assert(!x.observed.some(e=>e.price===9.15));x.stream.stop()
}
// A first authenticated deep-water trade must not suppress the next
// independently authenticated floor while snapshots remain frozen.
async function escalating(mode){
 const rows=stocks.slice(0,1),code=rows[0].code;
 const x=rig({rows,wait:90000,delay:(_,t)=>mode==='slow'&&t>=6000?4600:1250,
   stamp:t=>t>=6000?3000:t});
 await x.until(5500);x.stream.guard(day,new Map(),[code]);
 x.useTrades((c,q,at)=>[
   ...(at>=9000?['102/'+h(9)+'/9']:[]),'101/'+h(4)+'/9.43','100/'+h(3)+'/10'
 ]);
 await x.until(8500);
 const line=x.stream.session.lines[code];
 assert.equal(x.Three.observedTick(line).time,h(4));
 assert(!line.downSeenAt);
 await x.until(13800);
 assert.equal(line.time,h(3));
 assert.equal(x.Three.observedTick(line).time,h(9),mode);
 assert.equal(x.scan().state(9000).lock.time,h(9));
 assert.deepEqual(x.observed.filter(q=>q.time>h(3)).map(q=>q.price),[9.43,9]);
 x.stream.stop()
}
// No snapshot has advanced. A verified dip and recovery must reach
// the urgent line, but cannot prove a group or rewrite the raw close.
async function brief(mode){
 const rows=stocks.slice(0,1),code=rows[0].code,turns=[];
 const x=rig({rows,wait:90000,delay:(_,t)=>mode==='slow'&&t>=6000?4600:1250,
   stamp:t=>t>=6000?3000:t,
   onTurn(s,c,from,to,price,path,received,end){
     turns.push({c,from,to,price,path:Array.from(path,p=>Array.from(p)),end,received});return true
   }});
 await x.until(5500);
 x.stream.guard(day,new Map([[code,{code,planLabel:'持仓'}]]),[]);
 x.useTrades(()=>{
   const points=[[3,10],[4,10.04],[5,mode==='deep'?9.44:9.94],[6,10]];
   if(mode==='conflict')points.splice(3,0,[5,10.01]);
   if(mode==='noStart')points.shift();
   if(mode==='future')points.push([9,10]);
   return points.map(([sec,p],i)=>[100+i+Number(mode==='damaged'&&i>0),h(sec),p].join('/')).reverse()
 });
 await x.until(8500);
 const ok=['repeat','deep','slow'].includes(mode),l=x.stream.session.lines[code];
 assert.equal(turns.length,Number(ok),mode);
 if(ok){
   const turn=turns[0];
   assert.deepEqual([turn.c,turn.from,turn.to,turn.price,turn.end],[code,h(3),h(6),10,10]);
   assert.deepEqual(turn.path,[[h(4),10.04],[h(5),mode==='deep'?9.44:9.94],[h(6),10]]);
   assert(turn.received-Date.parse(day+'T10:00:05+08:00')<8000)
 }
 assert.equal(l.time,h(3));assert.equal(x.Three.observedTick(l),l.tick);
 assert(!l.downSeenAt&&!l.confirmedPrint&&!l.repair);
 assert.deepEqual(x.exceptions,[]);x.stream.stop()
}
// A simultaneous stall exceeds the ten starts available per period.
// An unchanged first ten must not consume every later check as well.
async function rotate(mode,scenario,count=15,detailMs=450){
 const rows=stocks.slice(0,count),code=rows.at(-1).code,requests=[];
 const last=['near','allNear'].includes(scenario)?9.04:10;
 const others=['crowded','allNear'].includes(scenario)?9.04:10;
 const protectedCount=scenario==='allNear'?count:12;
 const x=rig({rows,wait:90000,price:(_,c)=>c===code?last:others,
   stamp:t=>t>=6000?3000:t,blank:(_,t)=>mode==='blank'&&t>=6000,
   delay:(_,t)=>mode==='slow'&&t>=6000?4600:1250});
 await x.until(5500);
 x.stream.guard(day,new Map(rows.slice(0,protectedCount).map((r,i)=>[r.code,
   {code:r.code,planLabel:i<6?'持仓':''}])),rows.slice(protectedCount).map(r=>r.code));
 x.useTrades((c,q,at)=>{
   requests.push({at,c});
   return c===code&&at>=6000?['101/'+h(6)+'/9','100/'+h(3)+'/'+last]:[]
 });
 const read=x.feeds.recent;
 let active=0,peak=0;
 x.feeds.recent=async(c,d)=>{
   peak=Math.max(peak,++active);
   try{const result=await read(c,d);await x.sleep(detailMs);return result}
   finally{active--}
 };
 await x.until(17000);
 const label=mode+' '+scenario+' '+count,events=x.observed.filter(r=>r.c===code&&r.price===9);
 assert.equal(events.length,1,label);
 assert(events[0].at>=6000&&events[0].at-6000<=8000,label);
 if(scenario==='near')assert.equal(requests[0].c,code,label);
 else assert.deepEqual(requests.slice(0,5).map(r=>r.c),rows.slice(0,5).map(r=>r.code),label);
 assert.equal(new Set(requests.slice(0,count).map(r=>r.c)).size,count,label);
 assert(peak<=5,label);
 for(let i=10;i<requests.length;i++)assert(requests[i].at-requests[i-10].at>=2500,label);
 assert.deepEqual(x.exceptions,[]);x.stream.stop();
 return events[0].at-6000
}
// A pending three-core signal should not lose its final print behind
// four flat plans. Two risk slots remain available in the first wave.
async function concurrentTeam(){
 const rows=stocks.slice(0,7),team=rows.slice(4),requests=[];
 const x=rig({rows,wait:90000,price:()=>10,stamp:t=>t>=6000?3000:t,delay:()=>1250});
 await x.until(5500);
 x.stream.guard(day,new Map(rows.slice(0,4).map((r,i)=>[r.code,{code:r.code,planLabel:i<2?'持仓':''}])),
   team.map(r=>r.code),[team]);
 x.stream.inspect(day,team.map(r=>r.code));
 x.feeds.recent=async(c,d)=>{
   requests.push(c);
   await x.sleep(450);
   return {day:d,code:c,points:[],count:0,complete:true}
 };
 await x.until(7500);
 assert.deepEqual(requests.sort(),[rows[0],rows[1],...team].map(r=>r.code).sort());
 await x.until(8300);
 assert.equal(new Set(requests).size,7);
 assert.deepEqual(x.exceptions,[]);x.stream.stop()
}
(async()=>{
 await concurrentTeam();
 const rotations=[];
 for(const mode of ['repeat','blank','slow'])
   for(const scenario of ['near','allNear','flat','crowded']){
     rotations.push(await rotate(mode,scenario));
     rotations.push(await rotate(mode,scenario,18,700))
   }
 console.log('Stalled priority rotation',rotations.length,'passed, worst ms',Math.max(...rotations));
 for(const mode of ['repeat','deep','slow','conflict','damaged','future','noStart'])await brief(mode);
 const cases=['floor','open','plan','hold','drop','deep','normal','ordinary','empty','conflict','future','damaged','rise','day','symbol','limited','stop','removed','race'];
 const timing=[];
 for(const mode of cases)timing.push(await check(mode));
 for(const count of [80,81,160,161])timing.push(await check('floor',count));
 for(const mode of ['retouch','older','equal'])await repeated(mode);
 for(const mode of ['stale','slow'])await escalating(mode);
 console.log('Slow quotes, bounded detail and competing responses',timing.length+12,'passed, worst early ms',
   Math.max(...timing.filter(Number.isFinite)))
})().catch(e=>{console.error(e);process.exitCode=1});
