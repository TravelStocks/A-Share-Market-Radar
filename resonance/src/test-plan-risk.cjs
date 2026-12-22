const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const scope=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/model.js','utf8')+'\n'+fs.readFileSync(__dirname+'/plan-risk.js','utf8')+'\nthis.api={Model,Ten,PlanRisk}',scope);
const {Model,Ten,PlanRisk}=scope.api;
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
console.log('Plan risk tests passed');
