const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/model.js','utf8')+'\n'+fs.readFileSync(__dirname+'/hot-risk.js','utf8')+'\nthis.api={Model,Ten,Three,HotRisk}',ctx);
const {Model,Ten,Three,HotRisk}=ctx.api;
const stocks=Array.from({length:30},(_,i)=>({code:String(600000+i),name:'股票'+i,rank:i+1}));
function sample(values){
 const rows=stocks.map((s,i)=>({...s,v:values(i),p:values(i).map(v=>v==null?null:10+v/10)}));
 return {end:rows[0].v.length-1,byCode:new Map(rows.map(r=>[r.code,r])),memberships:new Map(rows.map(r=>[r.code,[]])),events:[]}
}
const run=m=>HotRisk.compile(m,Model,stocks);
{
 const m=sample(i=>i<6?[-6,-7,-8,-7]:[0,0,0,0]);
 m.events=[{c:stocks[0].code,time:'09:30:04',i:1,kind:'跌停',change:-10}];
 const after=HotRisk.compile(m,Model,stocks,'16:08:25');
 assert.equal(after.events.length,0);
 assert.equal(after.states.length,0);
 const during=HotRisk.compile(m,Model,stocks,'09:31:11');
 assert(!during.states[0]&&!during.states[1]);
 assert(during.states[2].collective);
 assert(during.events.every(e=>Model.seconds(e.time)>='09:31:11'&&e.kind!=='跌停'))
}
{
 const m=sample(i=>i?Array(8).fill(0):[0,-5,-5.1,-4.8,-5.2,-4.4,-5,null]);
 const x=run(m);assert.deepEqual(Array.from(x.events,e=>e.i),[1,6]);
 assert.equal(x.events[0].kind,'深水');assert.equal(x.states[7].n,29);
 assert.equal(x.states[3].deep.length,0);
}
{
 const m=sample(i=>i?Array(4).fill(0):[-10,-20,-20,-10]);
 const r=m.byCode.get(stocks[0].code);m.memberships.set(r.code,[null,null,{...r,first:1,limit:8}]);
 const x=run(m);assert.equal(x.states[0].floors.length,0);assert.equal(x.states[1].floors.length,1);
 assert.equal(x.events[0].kind,'深水');assert.equal(x.events[1].kind,'跌停');
}
{
 const m=sample(i=>i?Array(3).fill(0):[0,-9,-10]);
 const r=m.byCode.get(stocks[0].code);m.memberships.set(r.code,[null,null,{...r,first:1,limit:9}]);
 m.events=[{c:r.code,i:1,time:'09:31:01',kind:'跌停',change:-10},
 {c:r.code,i:1,time:'09:31:02',kind:'撬板',change:-9},
 {c:r.code,i:1,time:'09:31:03',kind:'再跌停',change:-10}];
 r.p[1]=9;
 const x=run(m);assert.deepEqual(Array.from(x.events,e=>e.kind),['跌停','再跌停']);
 assert.equal(x.events[1].time,'09:31:03');
}
{
 const m=sample(i=>i<20?[0,-3,-3,0,0,0,0,-3]:Array(8).fill(0));
 const x=run(m);assert.equal(x.states[0].collective,null);assert(x.states[1].collective);
 assert.deepEqual(Array.from(x.events.filter(e=>e.kind==='集体负反馈'),e=>e.i),[1,7]);
 const insufficient=sample(i=>i<19?[0,-3]:[null,null]);
 assert.equal(run(insufficient).states[1].collective,null);
 const cluster=sample(i=>i<6?[0,-6,-6]:[0,8,8]);
 assert.match(run(cluster).states[1].collective.reason,/6 家深水/);
 const gaps=run(sample(i=>i===0?[-6,null,-6,-3,-6]:Array(5).fill(i<6?-6:0)));
 assert.equal(gaps.states[1].collective,null);
 assert.deepEqual(Array.from(gaps.events.filter(e=>e.kind==='集体负反馈'),e=>e.i),[0,4]);
 const floors=sample(i=>i<3?[0,-10]:[0,4]);
 for(const r of [...floors.byCode.values()].slice(0,3))floors.memberships.set(r.code,[null,null,{...r,first:1,limit:9}]);
 assert.match(run(floors).states[1].collective.reason,/3 家跌停/);
}
{
 const m=sample(i=>Array.from({length:32},(_,k)=>i<20?(k<30?5:3):5));
 const x=HotRisk.compile(m,Ten,stocks);
 assert.equal(x.states[29].collective,null);assert(x.states[30].collective);
 assert.match(x.states[30].collective.reason,/近5分/);
 assert.equal(x.states[30].down,0);
}
{
 // A lost contributor is not a rebound. Missing neutral quotes must not
 // prevent a demonstrated recovery from clearing the previous episode.
 const m=sample(i=>i===0?[-3,null,-3,0,-3]:i===29?[0,0,0,null,0]:Array(5).fill(i<20?-3:0));
 const x=run(m);assert(x.states[1].pending);assert(!x.states[3].pending);
 assert.deepEqual(Array.from(x.events.filter(e=>e.kind==='集体负反馈'),e=>e.i),[0,4]);
 const recovered=run(sample(i=>i===0?[-3,null]:i<20?[-3,-0.1]:[0,0]));
 assert(!recovered.states[1].pending);
 const rolling=sample(i=>Array.from({length:35},(_,k)=>i===0&&k===1?null:i>=20||k<30||i===0&&k===33?5:3));
 const y=HotRisk.compile(rolling,Ten,stocks);
 assert(y.states[31].pending);assert(!y.states[33].pending);
 assert.deepEqual(Array.from(y.events,e=>e.i),[30,34]);
}
{
 const m=sample(i=>i<5?Array(4).fill(-6):i===5?[0,0,0,-6]:Array(4).fill(1));
 const r=m.byCode.get(stocks[0].code);
 r.quality=[2,3,3,3];r.bucket=Array(4).fill(34200);
 const x=HotRisk.compile(m,Three,stocks);
 assert.equal(x.states[2].n,30);assert.equal(x.states[3].n,29);
 assert.deepEqual(Array.from(x.states[3].unverified),[r.code]);
 assert.equal(x.states[3].collective,null);
 // Verified historical tape and actual minute observations remain valid.
 for(const q of [1,4]){
   r.quality[3]=q;
   assert(HotRisk.compile(m,Three,stocks).states[3].collective)
 }
}
{
 const m=sample(i=>Array.from({length:34},(_,k)=>i<20&&k>=30?3:5));
 const r=m.byCode.get(stocks[0].code);
 r.quality=[2,3,2,2];r.bucket=[34200,34200,34220,34230];
 const x=HotRisk.compile(m,Ten,stocks);
 assert(x.states[31].pending);assert.equal(x.states[31].collective,null);
 assert.deepEqual(Array.from(x.events,e=>e.i),[30]);
 // Twenty other comparable members can independently confirm the move.
 m.byCode.get(stocks[20].code).v[31]=3;
 assert(HotRisk.compile(m,Ten,stocks).states[31].collective);
}
{
 const m=sample(i=>Array(4).fill(i<3?-10:3));
 for(const r of [...m.byCode.values()].slice(0,3))m.memberships.set(r.code,[null,null,{...r,first:0,limit:9,liveState:true}]);
 const r=m.byCode.get(stocks[0].code);
 r.quality=[2,3,3,3];r.bucket=Array(4).fill(34200);
 const x=HotRisk.compile(m,Three,stocks);
 assert.equal(x.states[3].floors.length,2);assert(x.states[3].pending);
 m.events.push({c:r.code,i:3,time:'09:30:09',kind:'再跌停',change:-10});
 assert.equal(HotRisk.compile(m,Three,stocks).states[3].floors.length,3);
}
{
 // Use compiled samples, including a minute-only archive, halted name and
 // full change tape. A minute close is evidence only at its own timestamp.
 const day='2026-12-22',rows=stocks.slice(0,3);
 const s={day,stamp:'09:31',up:[],yest:[],down:[],lines:{
   [rows[0].code]:{base:10,p:[9.4,9.3]},
   [rows[1].code]:{base:10,p:[]},
   [rows[2].code]:{base:10,p:[9.4]}
 }};
 const m=Three.compile(s,false,false,{day,stocks:{[rows[2].code]:[[34200,9.4]]}},[{title:'测试',stocks:rows}]);
 const x=HotRisk.compile(m,Three,rows);
 assert.deepEqual([0,2,3,19,20].map(i=>x.states[i].n),[2,2,1,1,2]);
 assert.equal(x.events.length,2);
 assert.equal(HotRisk.stale({quality:{[Three.mid+1]:3},bucket:{[Three.mid+1]:41400}},Three.mid+1,Three),true);
}
{
 // A partial right-closed cell must not admit a list captured one second
 // after the latest quote, or date an existing alert at the future close.
 const day='2026-12-30',rows=stocks.slice(0,6);
 for(const clock of [Three,Ten]){
   const s={day,stamp:'09:30',asof:'09:30:01',up:[],down:[],yest:[],lines:{}};
   for(const r of rows)s.lines[r.code]={base:10,p:[10],tick:{time:s.asof,price:9.4}};
   const m=clock.compile(s,false,false,null,[{title:'盘中补采',stocks:rows}]);
   const later=HotRisk.compile(m,clock,rows,'09:30:02');
   assert.equal(later.events.length,0,'a future roster cannot trigger a partial cell');
   assert.equal(later.states[m.end],undefined);
   const now=HotRisk.compile(m,clock,rows,s.asof);
   assert.equal(now.events.length,7);
   assert(now.events.every(e=>e.time===s.asof));
   // Another symbol advancing the watermark cannot relabel a stale
   // pre-list quote as a fresh trade on this symbol.
   s.asof='09:30:05';
   const late=clock.compile(s,false,false,null,[{title:'盘中补采',stocks:rows}]);
   const delayed=HotRisk.compile(late,clock,rows,'09:30:02');
   assert.equal(delayed.events.length,0,'an old trade in the same cell predates this roster');
   assert.equal(delayed.states[late.end].n,0);
 }
}
{
 // A complete change tape may keep a price within the session, but
 // waiting for the first afternoon trade must never confirm a cluster.
 const day='2026-12-30',rows=stocks;
 const s={day,stamp:'13:00',asof:'13:00:03',up:[],down:[],yest:[],lines:{}};
 const tape={day,stocks:{}};
 for(const [j,r] of rows.entries()){
   s.lines[r.code]={base:10};
   const price=j<6?9.4:10;
   tape.stocks[r.code]=[[41397,price],[j?46800:46803,price]]
 }
 const m=Three.compile(s,false,false,tape,[{title:'午休',stocks:rows}]);
 const {states,events}=HotRisk.compile(m,Three,rows,'09:15:00');
 assert.equal(states[Three.mid].n,30);
 const wait=states[Three.mid+1];
 assert.equal(wait.n,29);assert.equal(wait.deep.length,5);assert.equal(wait.collective,null);assert(wait.pending);
 assert.deepEqual(Array.from(wait.unverified),[rows[0].code]);
 assert(states[Three.mid+2].collective);
 assert.equal(events.filter(e=>e.kind==='集体负反馈').length,1);
}
console.log('HotRisk thresholds, recovery, real limits, intrabucket reseals, collective breadth and no lookahead passed.');
