const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/model.js','utf8')+'\n'+fs.readFileSync(__dirname+'/hot-risk.js','utf8')+'\nthis.api={Model,Ten,HotRisk}',ctx);
const {Model,Ten,HotRisk}=ctx.api;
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
console.log('HotRisk thresholds, recovery, real limits, intrabucket reseals, collective breadth and no lookahead passed.');
