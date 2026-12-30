const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Velocity,Three,Ten,Model}=vm.runInNewContext(['model.js','velocity.js'].map(f=>fs.readFileSync(__dirname+'/'+f,'utf8')).join('\n')+'\n;({Velocity,Three,Ten,Model})');
const row={code:'600001',name:'示例',base:10};
function frames(points,extra={},grid=Ten){
 const prices=[],delays=[];
 for(const [t,p] of points){
   const i=grid.index(t,true);
   prices[i]=p;delays[i]=grid.at(i)-grid.toSec(t)
 }
 return grid===Three?{...extra,frames3:prices,delays3:delays}:{...extra,frames:prices,delays}
}
const three=(points,extra)=>frames(points,extra,Three);
const scan=(line,clock=Ten,last='15:00:00',first=0)=>Velocity.scan(row,line,clock,clock.index(last,true),last,first);
const kinds=result=>Array.from(result.events,e=>e.kind);
const rush=frames([['09:30:03',10.5],['09:30:13',10.29],['09:30:23',10.1],['09:30:34',10.3]]);
const x=scan(rush);
{
 const code=row.code,market={end:4,latest:'09:30:40',byCode:new Map([[code,row]])};
 const session={day:'2026-12-28',lines:{[code]:rush}},ranked=[{code,rank:1,captured:'09:30:24'}];
 const check=plans=>Velocity.compile([],market,session,Ten,plans,ranked,()=>row).events;
 const hot=check(new Map());
 assert.equal(hot.length,1);assert.equal(hot[0].time,'09:30:34');assert(hot[0].hot);
 const shared=check(new Map([[code,{planLabel:'持仓处理计划'}]]));
 assert.equal(shared.length,2);assert.equal(shared[0].planLabel,'持仓处理计划');
 assert(!shared[0].hot&&!shared[0].rank&&shared[1].hot);
}
assert.deepEqual(kinds(x),['快速下杀','快速拉升'],'cooldown, then immediate reversal');
assert.equal(x.events[0].time,'09:30:13');
assert.equal(x.events[0].span,10);
assert.equal(x.events[1].span,11);
assert(x.events[0].change>0&&Math.abs(x.events[0].rate+2)<1e-8,'negative speed despite a positive daily return');
assert.equal(x.rates[3].fast.span,10);
assert.equal(x.rates[5],undefined,'carried prices never count');
assert.deepEqual(kinds(scan(rush,Ten,'09:30:12')),[],'no future frames');
assert.deepEqual(kinds(scan(rush,Ten,'09:30:40',4)),['快速拉升'],'ignore moves before entering the displayed pool');
assert.deepEqual(kinds(scan(rush,Model)),kinds(x),'live frames survive switching to minute display');
assert.deepEqual(kinds(scan({p:[10,10.2,9.98]},Model)),['快速拉升','快速下杀']);
assert.equal(scan({p:[10,10.2]},Ten).events[0].span,60,'minute-only archive');
assert.deepEqual(kinds(scan(frames([['09:30:04',10],['09:30:14',10.1]]))),['快速拉升'],'inclusive threshold');
assert.deepEqual(kinds(scan(frames([['09:30:04',10],['09:30:14',9.9]]))),['快速下杀']);
assert.deepEqual(kinds(scan(frames([['09:30:04',.95],['09:30:14',.94]]))),[],'one-cent noise');
assert.deepEqual(kinds(scan(frames([['09:30:01',10],['09:30:20',9.8]]))),[],'missing slot');
assert.deepEqual(kinds(scan(frames([['09:30:01',10],['09:31:03',9.8]]))),['快速下杀'],'actual 62-second move');
const slow=frames([10,9.96,9.92,9.88,9.84,9.81,9.79,9.75].map((p,i)=>[Ten.times[i+1],p]));
assert.deepEqual(kinds(scan(slow)),['快速下杀'],'slower slide without an individual fast tick');
assert.equal(scan(slow).events[0].span,60);
const rebound=frames([10,9.89,9.89,9.89,9.89,9.89,9.89,9.77].map((p,i)=>[Ten.times[i+1],p]));
assert.deepEqual(kinds(scan(rebound)),['快速下杀','快速下杀'],'a fresh drop after a quiet minute');
assert.deepEqual(kinds(scan({p:[10,10.2,10.5,10.8,11]},Model)),['快速拉升'],'sustained move does not repeat');
assert.deepEqual(kinds(scan(frames([['11:30:00',10],['13:00:00',9.5]]))),[],'lunch');
assert.deepEqual(kinds(scan(frames([['09:29:59',10],['09:30:10',10.5]]))),[],'auction');
const tape={...row,history:true,p:[10,10.12,10.12,10.12]};
assert.deepEqual(kinds(Velocity.scan(tape,{},Ten,3,'09:30:30')),['快速拉升']);
const lunch={...row,history:true,p:[],bucket:[]};
lunch.p[720]=lunch.p[721]=10;lunch.bucket[720]=lunch.bucket[721]=41400;
lunch.p[722]=9.5;lunch.bucket[722]=46808;
assert.deepEqual(kinds(Velocity.scan(lunch,{},Ten,722,'13:00:10')),[],'afternoon tape waiting for first trade');
// Three actual moves, two within one ten-second display bucket.
const burst=three([['09:30:01',10],['09:30:04',10],['09:30:07',10],
  ['09:30:10',10.12],['09:30:13',9.89],['09:30:16',10.13]],{tick:{time:'09:30:16',price:10.13}});
for(const clock of [Three,Ten,Model]){
 const result=scan(burst,clock,'09:30:16');
 assert.deepEqual(kinds(result),['快速拉升','快速下杀','快速拉升']);
 assert.deepEqual(Array.from(result.events,e=>e.time),['09:30:10','09:30:13','09:30:16']);
 for(const e of result.events){
   assert.equal(e.i,clock.index(e.time,true),'position by quote second, not slot end');
   assert.equal(e.span,9,'ten-second window uses closest real sample')
 }
 const last=result.rates[clock.index('09:30:16',true)];
 assert.equal(last.instant,undefined);
 assert.equal(last.fast.span,9);
}
assert.deepEqual(kinds(scan(burst,Three,'09:30:12')),['快速拉升'],'future three-second sample hidden');
const jitter=scan(three([['09:30:02',10],['09:30:04',10.5],['09:30:08',10.5],
  ['09:30:12',10.5],['09:30:13',10.5],['09:30:18',10.5]]),Three);
assert(jitter.rates.filter(Boolean).every(r=>!('instant' in r)));
assert.deepEqual(kinds(jitter),[],'brief changes alone cannot fire a ten-second alarm');
const gradual=three(Array.from({length:21},(_,i)=>[Three.times[i+1],10-i/100]));
const slide=scan(gradual,Three);
assert.deepEqual(kinds(slide),['快速下杀']);assert.equal(slide.events[0].span,60);
assert.equal(slide.rates[21].minute.span,60);
const afternoon=scan(three([['11:30:00',10],['13:00:01',9.5],['13:00:04',9.5]]),Three);
assert.equal(afternoon.rates[Three.index('13:00:01',true)].fast,null);
assert.equal(afternoon.rates[Three.index('13:00:04',true)].fast,null);
assert.deepEqual(kinds(scan(three([['09:29:59',10],['09:30:09',10.5]]),Three)),[],'exclude auction');
const old=frames([['09:30:09',10],['09:30:12',10.2]]);
assert.equal(scan(old,Three).rates[4].fast,null,'no ten-second reference');
assert.equal(scan({p:[10,10.3]},Three).rates[20].fast,null,'no rate from sparse minute closes');
const mixed=scan(three([['09:30:15',10.25],['09:30:18',10.1]],old),Three);
assert.equal(mixed.rates[5].instant,undefined);
assert.equal(mixed.rates[6].instant,undefined);
assert.equal(mixed.rates[6].fast.span,9,'old quotes are still eligible for the existing ten-second metric');
const tape3=Velocity.scan(tape,{},Three,3,'09:30:09');
assert.equal(tape3.rates[1].instant,undefined);
assert.equal(tape3.rates[1].fast,null);
const close=three([['14:59:50',10],['14:59:58',10.01]],{p:{241:9.85}});
assert.equal(scan(close,Three,'14:59:58').rates[Three.last].t,53998);
assert.equal(scan(close,Three).rates[Three.last].t,54000);
assert.equal(scan(close,Three).events[0].time,'15:00:00');
for(const clock of [Three,Ten,Model]){
 const samples=three([['09:30:03',10],['09:30:06',10],['09:30:09',10],['09:30:12',10]]);
 const edges=[['09:30:10',9.8],['09:30:11',10]];
 for(const field of ['extra3','recentEdges']){
   const result=scan({...samples,[field]:edges},clock,'09:30:12');
   assert.equal(result.events.length,1);
   assert.equal(result.events[0].time,'09:30:10');
   assert.equal(result.events[0].kind,'快速下杀');
   assert.equal(result.rates[clock.index('09:30:12',true)].t,34212);
   assert.equal(scan({...samples,[field]:edges},clock,'09:30:09').events.length,0)
 }
 assert.equal(scan({...samples,extra3:edges,recentEdges:[['09:30:10',10]]},clock,'09:30:12').events.length,0)
}
// A cached scan and a cold scan must agree even if the provider edits
// old prices, adds an earlier same-cell tick or truncates the stream.
{
 const line=three([['09:30:03',10],['09:30:06',10],['09:30:09',10],['09:30:12',10.3]]);
 const session={day:'2026-12-28',lines:{[row.code]:line}},sets=[[{...row,first:0,j:3}]];
 let saved,snapshot;
 function compare(at='09:30:15'){
   const end=Three.index(at,true),market={end,latest:at};
   const warm=Velocity.compile(sets,market,session,Three,new Map(),[],()=>null);
   const cold=Velocity.scan(sets[0][0],line,Three,end,at,sets[0][0].first);
   assert.deepEqual(warm.rates.get(row.code),cold.rates);
   assert.deepEqual(structuredClone(warm.events).map(({inTheme,j,...e})=>e),structuredClone(cold.events));
   if(!saved){saved=warm.rates.get(row.code);snapshot=JSON.stringify(saved)}
   assert.equal(JSON.stringify(saved),snapshot,'previous display not mutated')
 }
 compare();line.frames3[5]=9.1;compare();
 line.delays3[5]=2;compare();
 line.extra3=[['09:30:10',9.45],['09:30:11',9.55]];compare();
 line.recentEdges=[['09:30:10',9.44]];compare();
 line.frames3[1]=10.52;compare();compare('09:30:06');compare();
 sets[0][0].first=5;compare();sets[0][0].base=9.8;compare();
 line.p={241:10.21};compare('15:00:00');compare('15:00:00')
}
console.log('Velocity 3s, legacy frames, cross-display reversals, thresholds, timing, session boundaries and tape passed.');
