const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const scope=vm.createContext({});
vm.runInContext(['model','plan-risk','plans'].map(n=>fs.readFileSync(__dirname+'/'+n+'.js','utf8')).join('\n')+
 '\nthis.api={Model,Ten,Three,PlanRisk,PlanMonitor}',scope);
const {Model,Ten,Three,PlanRisk,PlanMonitor}=scope.api;
const row=(code,values,role='首板')=>({code,name:code,role,first:0,v:values,p:values.map(x=>x==null?null:10+x/10)});
const plan={code:'000001',name:'计划股',theme:'甲题材'};
function market(a,b,foreign=false){
 const rows=[a,b],sets=[[],[],[],foreign?[b]:rows];
 return {end:a.v.length-1,byCode:new Map(rows.map(r=>[r.code,r])),memberships:new Map(rows.map(r=>[r.code,[]])),groups:new Map([[foreign?'乙题材':'甲题材',sets]])}
}
function run(m,clock=Model,p=[plan]){return PlanRisk.compile(m,clock,p).get(plan.code)}
{
 const a=row('000001',[1,1,1,1,1,0,0,0,0,0,0,0]),b=row('000002',[0,0,0,0,0,-10,-10,-10,-10,0,0,0]);
 const m=market(a,b);m.memberships.set(b.code,[null,null,{...b,j:2,limit:9,first:5}]);
 const result=run(m);
 assert.equal(result.events.length,1);assert.equal(result.events[0].i,5);
 assert.equal(result.states[4],null);assert.equal(result.states[5].severity,2);assert.equal(result.states[9],null);
 // A future closing limit must not create an opening warning.
 m.memberships.get(b.code)[2].first=9;
 assert.equal(run(m).events.length,0);
 // A different theme cannot infect the plan.
 const other=market(a,b,true);other.memberships=m.memberships;
 assert.equal(run(other).events.length,0);
}
{
 const a=row('000001',[0,-10,-10,0,-10]);const m=market(a,row('000002',[0,0,0,0,0]));
 m.groups.clear();m.memberships.set(a.code,[null,null,{...a,j:2,limit:9,first:1}]);
 assert.deepEqual(Array.from(run(m).events,e=>e.i),[1,4]);
 assert.equal(run(m).states[2].severity,3);
}
{
 const a=row('000001',[1,1,1,1,1,0,0,0]),b=row('000002',[1,1,1,1,1,0,0,0]),c=row('000003',[1,1,1,1,1,0,0,0]);
 const m=market(a,b);m.groups.get('甲题材')[3].push(c);m.byCode.set(c.code,c);
 assert.equal(run(m).events[0].i,5);assert.equal(run(m).events[0].severity,1);
 // Missing prices cannot count as a falling core.
 a.v.fill(null);assert.equal(run(m).events.length,0);
}
{
 const n=35,a=row('000001',Array.from({length:n},(_,i)=>i<30?1:0)),b=row('000002',Array.from({length:n},(_,i)=>i<30?0:-10));
 const m=market(a,b);m.memberships.set(b.code,[null,null,{...b,j:2,limit:9,first:30}]);
 assert.equal(run(m,Ten).events[0].i,30);
 // Explicit theme is monitored even when the manually added plan is outside it.
 m.groups.get('甲题材')[3]=[b];
 assert.equal(run(m,Ten).events[0].i,30);
}
{
 // A missing floor or missing leader is not a recovery. An actual break is.
 const a=row(plan.code,[0,-6,-6,-6,null,-6,-6,-6]),b=row('000002',[0,-10,null,-10,-10,-10,-9,-10]);
 const m=market(a,b);m.memberships.set(b.code,[null,null,{...b,j:2,first:1,limit:9}]);
 const result=run(m,Three);
 assert.deepEqual(Array.from(result.events,e=>e.i),[1,7]);
 for(const i of [2,4,6])assert.equal(result.states[i],null);
}
{
 // Minute-only names are blank at :51/:54/:57 on the three-second grid.
 const stocks=[plan,{code:'000002',name:'乙'},{code:'000003',name:'丙'}];
 const compile=(clock,line)=>{
   const s={day:'2026-12-22',stamp:'09:40',up:[],down:[],yest:[],
    lines:Object.fromEntries(stocks.map(r=>[r.code,{...line,base:10}]))};
   return run(clock.compile(s,false,false,null,[{title:plan.theme,stocks}]),clock)
 };
 for(const clock of [Three,Ten,Model]){
   const falling=compile(clock,{p:Array.from({length:11},(_,i)=>10-i*.02)});
   const sealed=compile(clock,{p:Array(11).fill(9),down:9});
   assert.deepEqual(Array.from(falling.events,e=>e.severity),[1]);
   assert.deepEqual(Array.from(sealed.events,e=>e.severity),[3]);
   if(clock===Three){
     const gap=clock.index('09:35:51');
     assert.equal(falling.states[gap],null);assert.equal(sealed.states[gap],null);
     assert.equal(falling.states[gap+3].severity,1);assert.equal(sealed.states[gap+3].severity,3)
   }
 }
}
{
 // A stale front-runner must not corroborate fresh weakness among other stocks.
 const values=Array.from({length:104},(_,i)=>i>=100?-1:0);
 const a=row(plan.code,values),b=row('000002',values),m=market(a,b);
 m.groups.get(plan.theme)[3].push(row('000003',values),row('000004',values));
 a.quality=[];a.bucket=[];
 for(let i=100;i<104;i++){a.quality[i]=3;a.bucket[i]=Three.at(97)}
 assert.equal(run(m,Three).events.length,0);
 a.quality[103]=2;
 assert.deepEqual(Array.from(run(m,Three).events,e=>e.i),[103])
}
{
 // A real hit, break and reseal can all arrive inside one bucket. Keep
 // exact prices/times in both live and replay, including holdings-only names.
 const day='2026-12-22',hits=[['09:30:01',9],['09:30:02',9.2],['09:30:03',9]];
 for(const clock of [Three,Ten]){
   Object.assign(scope,{reviewMode:true,timeline:clock,timeLabel:i=>clock.times[i],
    Watch:{day:'2026-12-21',plans:()=>clock===Ten?[plan]:[],holdings:()=>[plan],holdingDay:day}});
   const snapshot=n=>{
     const s={day,prevDay:'2026-12-21',stamp:'09:30',asof:hits[n-1]?.[0]||'09:30:00',
      up:[],down:[],yest:[],lines:{[plan.code]:{base:10,p:[10],down:9,alertSamples:hits.slice(0,n)}}};
     const compiled=clock.compile(s,false,false,null,[],[plan]);
     Object.assign(scope,{s,compiled,max:compiled.end});PlanMonitor.compile();
     return compiled
   };
   PlanMonitor.roster();snapshot(0);assert.equal(PlanMonitor.live().length,0);
   const opened=run(snapshot(2),clock);
   assert.equal(opened.states[1],null);
   const fresh=PlanMonitor.live();
   assert.deepEqual(Array.from(fresh,e=>e.time),['09:30:01']);
   assert.equal(fresh[0].severity,3);assert(Math.abs(fresh[0].change+10)<1e-9);
   assert.equal(fresh[0].planLabel,clock===Ten?'持仓及交易计划':'持仓处理计划');
   snapshot(2);assert.equal(PlanMonitor.live().length,0);
   const sealed=run(snapshot(3),clock);
   assert.equal(sealed.states[1].severity,3);
   assert.deepEqual(Array.from(sealed.events,e=>e.time),['09:30:01','09:30:03']);
   assert.deepEqual(Array.from(PlanMonitor.live(),e=>e.time),['09:30:03']);
   PlanMonitor.reset();assert.equal(PlanMonitor.live().length,0);
   snapshot(3);assert.equal(PlanMonitor.live().length,0)
 }
}
console.log('Plan and holding risk, missing quotes, confirmed recovery and intrabucket live alerts passed.');
