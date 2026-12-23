const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Velocity,Ten,Model}=vm.runInNewContext(['model.js','velocity.js'].map(f=>fs.readFileSync(__dirname+'/'+f,'utf8')).join('\n')+'\n;({Velocity,Ten,Model})');
const row={code:'600001',name:'示例',base:10};
function frames(points,extra={}){
 const line={frames:[],delays:[],...extra};
 for(const [t,p] of points){
   const i=Ten.index(t,true);
   line.frames[i]=p;line.delays[i]=Ten.at(i)-Ten.toSec(t)
 }
 return line
}
const scan=(line,clock=Ten,last='15:00:00',first=0)=>Velocity.scan(row,line,clock,clock.index(last,true),last,first);
const kinds=result=>Array.from(result.events,e=>e.kind);
const rush=frames([['09:30:03',10.5],['09:30:13',10.29],['09:30:23',10.1],['09:30:34',10.3]]);
const x=scan(rush);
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
console.log('Velocity thresholds, timing, reversal, session boundaries, stale data and tape passed.');
