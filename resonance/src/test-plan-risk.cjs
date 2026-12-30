const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const scope=vm.createContext({});
vm.runInContext(['model','cycle','risk-link','plan-risk','plans'].map(n=>fs.readFileSync(__dirname+'/'+n+'.js','utf8')).join('\n')+
 '\nthis.api={Model,Ten,Three,Cycle,PlanRisk,PlanMonitor}',scope);
const {Model,Ten,Three,Cycle,PlanRisk,PlanMonitor}=scope.api;
const row=(code,values,role='首板')=>({code,name:code,role,first:0,v:values,p:values.map(x=>x==null?null:10+x/10)});
const plan={code:'000001',name:'计划股',theme:'甲题材'};
function market(a,b,foreign=false){
 const rows=[a,b],sets=[[],[],[],foreign?[b]:rows];
 return {end:a.v.length-1,byCode:new Map(rows.map(r=>[r.code,r])),memberships:new Map(rows.map(r=>[r.code,[]])),groups:new Map([[foreign?'乙题材':'甲题材',sets]])}
}
function run(m,clock=Model,p=[plan]){return PlanRisk.compile(m,clock,p).get(plan.code)}
{
 // One security, two ladders. The first ladder recovers while the other
 // one goes dark. The second warning must survive, with its own start time.
 const a=row(plan.code,[1,-6,-6,-6,-6,-6,-6,-6,-6,-6]),
       b=row('000002',[0,-10,-10,-10,0,0,-10,0,0,0]),
       c=row('000003',[0,0,-10,null,null,null,-10,-9,-10,-10]);
 const m=market(a,b);
 m.groups.set('乙题材',[[],[],[],[a,c]]);
 for(const r of [b,c])m.memberships.set(r.code,[null,null,{...r,j:2,limit:9,first:1}]);
 const r=run(m,Three);
 assert.deepEqual(Array.from(r.events,e=>[e.i,e.theme]),[[1,'甲题材'],[2,'乙题材'],[6,'甲题材'],[8,'乙题材']]);
 assert.deepEqual(Array.from(r.related[2],e=>e.theme),['甲题材','乙题材']);
 assert.equal(r.pending[4].theme,'乙题材');
 assert.equal(r.related[4][0].unknown,true);
 assert.equal(r.states[7],null);
 assert.equal(r.pending[7],undefined);
}
{
 // An old chart price cannot supply either side of a new cross-stock alarm.
 for(const lag of [0,1]){
   const a=row(plan.code,[1,1,1,1,-6]),b=row('000002',[0,0,0,0,-10]);
   const r=[a,b][lag];r.v.fill(r.v[4],1);r.p.fill(r.p[4],1);
   r.quality=[2,2,3,3,3];r.bucket=Array(5).fill(Three.at(1));
   const m=market(a,b);m.memberships.set(b.code,[null,null,{...b,j:2,limit:9,first:1}]);
   assert.equal(run(m,Three).events.length,0);
   r.quality[4]=2;
   assert.equal(run(m,Three).events.length,1)
 }
}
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
 // Crossing the five-minute threshold repeatedly, or merely losing one
 // quote from the denominator, is one episode for EACH linked account row.
 const people=[plan,{...plan,code:'000002',heldOnly:true,planLabel:'持仓处理计划'}];
 function session(fn,n=124,clock=Three){
   const rows=Array.from({length:9},(_,j)=>{
     const r=row('00000'+(j+1),Array(n).fill(0));
     r.j=3;r.quality=Array(n).fill(2);r.bucket=r.v.map((_,i)=>clock.at(i));return r
   });
   const m=market(...rows.slice(0,2));
   m.groups.get(plan.theme)[3]=rows;m.byCode=new Map(rows.map(r=>[r.code,r]));
   m.latest=clock.times[m.end];
   for(let i=0;i<n;i++)fn(rows,i,m);
   for(const r of rows)r.p=r.v.map(x=>x==null?null:10+x/10);
   return [...PlanRisk.compile(m,clock,people).values()]
 }
 const move=(rows,i,x)=>rows.slice(0,6).forEach(r=>r.v[i]=x);
 for(const mode of ['mean','stale','partial']){
   const result=session((rows,i)=>{
     if(i<100)return;
     move(rows,i,mode==='mean'&&(i-100)%3?-.74:-.77);
     const r=rows[5];
     if(mode==='stale'&&(i-100)%4){r.quality[i]=3;r.bucket[i]=Three.at(i-(i-100)%4)}
     if(mode==='partial'&&i>100&&i<120)r.v[i]=null
   });
   assert.equal(result.length,2);
   for(const r of result){
     assert.deepEqual(Array.from(r.events,e=>e.i),[100],mode);
     const wait=mode==='mean'?101:103;
     assert.equal(r.related[wait][0].unknown,true);
     assert.equal(r.pending[wait].severity,1);assert.equal(r.states[wait],null);
     assert.equal(r.states[123]?.severity||r.pending[123]?.severity,1)
   }
 }
 const times=(fn,n,clock)=>Array.from(session(fn,n,clock)[0].events,e=>e.i);
 const neutral=(until,gap=-1)=>(rows,i)=>{
   if(i===100||i>=until)move(rows,i,-.8);
   if(i===gap)rows.forEach(r=>r.v[i]=null)
 };
 assert.deepEqual(times(neutral(111)),[100],'27 s of calm');
 assert.deepEqual(times(neutral(112)),[100,112],'30 s of calm, then a new selloff');
 assert.deepEqual(times(neutral(116,108)),[100],'a gap restarts the recovery clock');
 assert.deepEqual(times(neutral(120,108)),[100,120]);
 assert.deepEqual(times((rows,i)=>move(rows,i,i===100||i===102?-.8:i===101?.8:0)),[100,102],'opposite signal');
 assert.deepEqual(times((rows,i)=>move(rows,i,i===30||i>=35?-.8:0),36,Ten),[30,35]);
 const partial=session((rows,i,m)=>{
   neutral(125)(rows,i);if(i===111)m.latest=Three.hms(Three.at(i)-1)
 },112)[0];
 assert.equal(partial.pending[111].severity,1,'right-closed cell has only 29 seconds');
 const lunch=Three.mid;
 assert.deepEqual(times((rows,i)=>move(rows,i,i===lunch-1||i===lunch+2?-.8:0),lunch+3),[lunch-1]);
 const mixed=session((rows,i)=>{
   if(i===100)move(rows,i,-.8);
   if(i>100&&i<120)rows[5].v[i]=null
 })[0];
 assert.equal(mixed.pending[119].severity,1,'the missing decliner must be checked');
 assert.equal(mixed.pending[120],undefined,'the rejoined peer confirms the other eight');
 const late=session((rows,i,m)=>{
   if(i===100||i>101)move(rows,i,-.8);
   if(i===102){
     const peer=rows[2];peer.v[i]=-10;
     m.memberships.set(peer.code,[null,null,{...peer,j:2,limit:9,first:i,p:peer.v.map(x=>10+x/10)}])
   }
 })[0];
 assert.deepEqual(Array.from(late.events,e=>[e.i,e.severity]),[[100,1],[102,2]],'floor bypasses pending calm');
 // On a cold start, adjacent verified minute CLOSES are independent
 // evidence. Isolated ticks separated by a feed outage are not.
 for(const kind of [1,2]){
   const indices=times((rows,i)=>{
     rows.forEach(r=>{r.quality[i]=kind;if(i%20||i===180)r.v[i]=null});
     if(i===100||i===160||i===200)move(rows,i,-.8)
   },201);
   assert.deepEqual(indices,kind===1?[100,160]:[100])
 }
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
{
 // A plan quote can arrive behind another security or without advancing
 // the market timestamp. Late historical imports must remain silent.
 const day='2026-12-22',clock=Three;
 function sample(stamp,time,value){
   const s={day,stamp:'09:34',asof:stamp,up:[],down:[],yest:[],lines:{
     [plan.code]:{time,base:10,down:9,tick:{time,price:value}}}};
   const m=clock.compile(s,false,false,null,[],[plan]);
   Object.assign(scope,{s});
   return PlanMonitor.live(m,PlanRisk.compile(m,clock,[plan]),clock)
 }
 for(const stamp of ['09:34:05','09:34:08']){
   PlanMonitor.reset();
   assert.equal(sample('09:34:05','09:33:57',10).length,0);
   const update=sample(stamp,'09:34:04',9);
   assert.deepEqual(Array.from(update,e=>e.time),['09:34:04']);
   assert.equal(sample(stamp,'09:34:04',9).length,0)
 }
 PlanMonitor.reset();sample('09:34:05','09:33:57',10);
 assert.equal(sample('09:34:08','09:33:12',9).length,0);
 PlanMonitor.reset();sample('09:34:05','09:34:05',10);
 assert.equal(sample('09:34:05','09:34:05',9).length,1);
 assert.equal(sample('09:34:05','09:34:05',9).length,0)
}
{
 // An authenticated floor is discovered after the enclosing snapshot.
 // Both linked positions have rising prices and are outside the group.
 const people=[plan,{...plan,code:'000004',name:'持仓',planLabel:'持仓处理计划',heldOnly:true}];
 const stocks=['002467','002017','000555'].map((code,j)=>({code,name:['二六三','东信和平','神州信息'][j]}));
 const group={title:plan.theme,stocks},proof={times:['09:30:16'],received:12345};
 const run=(known,repair,stage='')=>{
   const lines={},day='2026-12-22',asof='09:30:18';
   for(const [j,{code}] of [...stocks,...people].entries()){
     const price=j>=3?10.4:j?9.4:9.15;
     lines[code]={base:10,down:9,up:11,time:asof,frames3:[10,10,10,10,10,j?price:10,price],tick:{time:asof,price}};
   }
   if(known)lines['002467'].recentEdges=[['09:30:16',9]];
   if(repair)lines['002467'].repair=proof;
   const s={lines,day,asof,stamp:'09:30',up:[],down:[],yest:[]};
   const m=Three.compile(s,false,false,null,[group],people);
   const flows={groups:new Map([[plan.theme,{cores:[m.byCode.get('002467')]}]])};
   const cycle=Cycle.compile(m,s,flows,Three,m.end,{read:()=>({stage})}),risks=PlanRisk.compile(m,Three,people,cycle);
   if(known)for(const one of people){
     const r=risks.get(one.code);
     assert.match(r.states[m.end].reason,stage?/二六三触跌停.*整组禁做/:/集体退潮.*二六三跌停/);
     assert.equal(r.events.length,1);
     assert.equal(r.events[0].time,'09:30:16');
   }
   Object.assign(scope,{s});return PlanMonitor.live(m,risks,Three)
 };
 PlanMonitor.reset();assert.equal(run(false,false).length,0);
 const alarms=run(true,true);
 assert.deepEqual(Array.from(alarms,e=>[e.c,e.kind,e.time,e.repairedAt]),people.map(p=>[p.code,'退潮预警','09:30:16',12345]));
 assert.equal(run(true,true).length,0,'no repeated warning on redraw');
 PlanMonitor.reset();run(false,false);assert.equal(run(true,false).length,0,'ordinary historical import must stay silent')
 for(const stage of ['range','fall']){
   PlanMonitor.reset();run(false,false,stage);
   assert.deepEqual(Array.from(run(true,true,stage),e=>[e.c,e.time,e.repairedAt,e.severity]),
     people.map(p=>[p.code,'09:30:16',12345,4]));
   assert.equal(run(true,true,stage).length,0);
   PlanMonitor.reset();run(false,false,stage);assert.equal(run(true,false,stage).length,0)
 }
}
{
 const people=[plan,{...plan,code:'000004',name:'持仓',planLabel:'持仓处理计划',heldOnly:true}];
 const stocks=['002467','002017','000555'].map((code,j)=>({code,name:['二六三','东信和平','神州信息'][j]}));
 const title=plan.theme,asof='09:30:15',day='2026-12-22';
 const frame=(prices,stage='',outside=10.2,force=false)=>{
   const lines={};
   for(const [j,{code}] of [...stocks,...people].entries()){
     if(prices[j]===null)continue;
     const price=prices[j]??outside;
     lines[code]={base:10,up:11,down:9,time:asof,frames3:[10,10,10,10,10,price],tick:{time:asof,price}}
   }
   const s={lines,day,asof,stamp:'09:30',up:[],down:[],yest:[]};
   const m=Three.compile(s,false,false,null,[{title,stocks}],people);
   const flows={groups:new Map([[title,{cores:[m.byCode.get('002467')]}]])};
   const cycle=Cycle.compile(m,s,flows,Three,m.end,{read:()=>({stage})});
   const risks=PlanRisk.compile(m,Three,people,cycle);
   if(force)for(const p of people)risks.get(p.code).events=[{theme:title,c:p.code,severity:2,
     time:asof,i:5,kind:'退潮预警',groupRetreat:true}];
   Object.assign(scope,{s});return PlanMonitor.live(m,risks,Three)
 };
 for(const stage of ['','range','fall']){
   PlanMonitor.reset();frame([9.01,9.4,9.45],stage);
   assert.deepEqual(Array.from(frame([9,9.4,9.45],stage),e=>[e.c,e.kind,e.time,e.severity]),
     people.map(p=>[p.code,'退潮预警',asof,stage?4:2]));
   assert.equal(frame([9,9.4,9.45],stage).length,0)
   PlanMonitor.reset();frame([null,9.4,9.45],stage);
   assert.equal(frame([9,9.4,9.45],stage).length,2,'first missing quote joined '+stage);
   assert.equal(frame([9,9.4,9.45],stage).length,0)
 }
 PlanMonitor.reset();frame([9,9.4,9.55]);
 assert.equal(frame([9,9.4,9.45]).length,2,'peer revision completes a group retreat');
 PlanMonitor.reset();frame([9.01,9.4,9.55],'',9.4);
 const first=frame([9,9.4,9.55],'',9.4);
 assert.equal(first.length,2);
 assert(first.every(e=>e.severity===2&&!e.groupRetreat));
 const more=frame([9,9.4,9.45],'',9.4);
 assert.deepEqual(Array.from(more,e=>e.c),people.map(p=>p.code),'same-second group retreat upgrades an earlier threshold warning');
 assert(more.every(e=>e.groupRetreat&&e.planRank>first[0].planRank));
 assert.equal(frame([9,9.4,9.45],'',9.4).length,0);
 for(const revised of [9.01,9.03]){
   PlanMonitor.reset();frame([9.01,9.4,9.45]);
   assert.equal(frame([revised,9.4,9.45],'',9.9,true).length,0,'no relevant downside revision')
 }
}
console.log('Plan and holding risk, independent themes, delayed quotes, recovery and intrabucket alerts passed.');
