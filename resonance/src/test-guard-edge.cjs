// Cross-check native observations, the cycle clock and the persistent
// holding/plan view. All fixtures are local and use the production model.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const test=require('node:test');
const {Three,Cycle,Guard,PlanRisk,PositionRisk,Discipline}=new Function(
 ['model','cycle','guard','plan-risk','position-risk','discipline']
 .map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')+
 ';return {Three,Cycle,Guard,PlanRisk,PositionRisk,Discipline}')();
const day='2026-12-22',prevDay='2026-12-21',title='测试主题';
const core={name:'核心甲',code:'600001',core:true},rear={name:'后排乙',code:'600002',core:false};
const held={name:'持仓丙',code:'600003',planLabel:'持仓处理计划',heldOnly:true,theme:title};
const plan={name:'计划丁',code:'600004',theme:title};
const external={name:'名单外',code:'600005',plate:title,source:'短线侠',boards:1,poolDay:day,sealed:true,first:'09:45:07'};
const yest=[{name:'昨封',code:'600006',boards:1}];
function build(asof,{a={},b={},linked,up=[],options,tape}={}){
 const lines={},plans=linked?[held,plan]:[];
 for(const [stock,data] of [[core,a],[rear,b],...plans.map(p=>[p,linked])])
   lines[stock.code]={base:10,down:9,up:11,...data};
 const s={day,prevDay,yest,lines,stamp:asof.slice(0,5),asof,down:[],up};
 const m=Three.compile(s,false,false,tape&&{day,stocks:tape},[{title,stocks:[core,rear]}],plans);
 const flows={groups:new Map([[title,{cores:[m.byCode.get(core.code)]}]])};
 const cycle=Cycle.compile(m,s,flows,Three,m.end,options);
 const risks=PlanRisk.compile(m,Three,plans,cycle);
 const book=Guard.compile(m,s,new Map(plans.map(p=>[p.code,p])),cycle,risks);
 const items=(i=m.end)=>Guard.at(book,i,null,s.lines);
 return {items,events:cycle.events,states:cycle.groups.get(title).states}
}
test('A disputed second cannot start a 60-second core or holding recovery',()=>{
 for(const [frame,detail] of [[9.09,9.1],[9.1,9.09]]){
   const frames3=[9,frame,...Array(21).fill(9.1)];
   const a={frames3,recentEdges:[['09:30:03',detail]]};
   const {states,items}=build('09:31:06',{a,linked:a});
   assert.equal(states[1].checks[0].holding,false);
   assert.equal(states[1].checks[0].known,false);
   assert.equal(states[21].checks[0].elapsed,57);
   assert.equal(states[21].rule,'仓位＜2成');
   assert(items(21).every(x=>x.causes.some(c=>c.id==='floor')));
   assert(states[22].checks[0].repaired);
   assert(items(22).every(x=>!x.causes.some(c=>c.id==='floor')))
 }
 const a={frames3:[9,...Array(21).fill(9.1)],recentEdges:[['09:30:03',9.1]]};
 assert(build('09:31:03',{a}).states[21].checks[0].repaired,'agreeing quotes still count')
});
test('Earlier verified floor refines a saved daily lock after a stage edit',()=>{
 for(const stage of ['range','fall']){
   const key=title+stage,options=Discipline.options(day,false,true);
   const policy={read:()=>options.read(key),remember:(_,lock)=>options.remember(key,lock)};
   Discipline.set(day,key,false,{stage});
   const a={frames3:[10,10,10,9.2],downSeenAt:'09:30:09'};
   const first=build('09:30:09',{a,options:policy});
   assert(first.states[3].lock?.observedOnly);
   Discipline.set(day,key,false,{stage:'rise'});
   const better=build('09:30:09',{a:{...a,recentEdges:[['09:30:04',9]]},options:policy,linked:a});
   assert.equal(better.states[1].lock,null);
   assert.equal(better.states[2].lock?.time,'09:30:04');
   assert.equal(better.states[3].lock.stage,stage);
   assert.equal(better.states[3].lock.observedOnly,false);
   assert.equal(options.read(key).lock.time,'09:30:04');
   assert.deepEqual(better.events.filter(e=>e.kind==='周期禁做').map(e=>e.time),['09:30:04']);
   assert(better.items(2).every(x=>x.causes.some(c=>c.label==='整组禁做'&&c.since==='09:30:04')));
   assert(!Discipline.get(prevDay,key,false).lock);
   assert(!Discipline.get(day,key,true).lock);
   // A within-cell recovery can change the current seal, never the day lock.
   const quotes={recentEdges:[['09:30:16',9],['09:30:17',9.2]]};
   for(const second of [16,18]){
     const result=build('09:30:'+second,{a:quotes,options:{read:()=>({stage})}});
     const end=result.states.at(-1);
     assert.equal(end.lock.time,'09:30:16');
     assert.equal(end.level,2);
     assert(end.checks[0].risk&&end.checks[0].known);
     assert.equal(end.checks[0].sealed,second===16);
     assert.equal(end.checks[0].holding,second===18)
   }
 }
});
test('A dated outside first board resolves the guard check even with missing rear highs',()=>{
 const a={frames3:Array(304).fill(10)};
 const run=row=>build('09:45:09',{a,b:a,linked:a,up:[row]});
 const valid=run(external);
 assert(valid.items(302).every(x=>x.missing&&x.checks.some(s=>s.includes('后排首板待核'))));
 assert.equal(valid.states[303].outside.length,1);
 assert(valid.items(303).every(x=>!x.missing&&!x.checks.length));
 const floor=build('09:45:09',{a:{frames3:Array(304).fill(9)},b:a,linked:a,up:[external]});
 assert(floor.items().every(x=>!x.checks.length&&x.causes.some(c=>c.label==='仓位＜2成')));
 assert(run({...external,poolDay:prevDay}).items().every(x=>x.missing));
 assert(run({...external,boards:2}).items().every(x=>x.missing))
});
test('Removing one restriction preserves the surviving condition’s own trigger time',()=>{
 const a={frames3:Array(326).fill(10)},b={frames3:Array(326).fill(10),highFrom:'09:30:00'};
 a.frames3[299]=9;
 const check=(rows,since)=>assert.deepEqual(rows.map(x=>x.causes.find(c=>c.label==='仓位＜2成')?.since),[since,since]);
 const keepFloor=build('09:46:15',{a,b,linked:b,up:[external]});
 assert(keepFloor.items(300).every(x=>x.causes.some(c=>c.label==='整组禁做'&&c.since==='09:45:00')));
 check(keepFloor.items(303),'09:44:57');
 assert(keepFloor.items(320).every(x=>!x.causes.some(c=>c.id.startsWith('cycle/'))));
 const keepAbsent=build('09:46:15',{a,b,linked:b});
 check(keepAbsent.items(320),'09:45:00');
 check(keepAbsent.items(325),'09:45:00')
});
test('An out-of-session quote does not clear or create deep-water alarms',()=>{
 for(const [morning,interruption] of [[9.4,9.7],[9.7,9.4]]){
   const linked={alertSamples:[['11:29:57',morning],['12:59:59',interruption],['13:00:03',10]]};
   const {items}=build('13:00:03',{linked});
   for(const x of items(Three.mid+1)){
     const cause=x.causes.find(c=>c.id==='deep');
     assert.equal(cause?.since,morning===9.4?'11:29:57':undefined);
     assert.equal(x.lastQuote,'11:29:57');
     assert(x.quoteMissing);
     if(cause)assert(cause.unknown)
   }
   assert(items().every(x=>!x.causes.some(c=>c.id==='deep')))
 }
});
test('An exact review title containing a separator also counts an off-roster holding',()=>{
 for(const theme of ['量子／网安','人工智能、算力']){
   const holding=(p,size)=>[p.code,{...p,theme,positionSize:size,planLabel:'持仓处理计划'}];
   const plans=new Map([holding(held,'两成'),holding(plan,'10%'),[core.code,{...core,theme,positionSize:'8%'}]]);
   const membership=new Map([[held.code,[theme,theme]]]);
   const result=PositionRisk.exposure(plans,membership);
   assert.equal(result.total,30);
   assert.deepEqual(result.groups.map(g=>[g.theme,g.active,g.percent]),[[theme,true,30]]);
   plans.get(plan.code).positionSize='9.99%';
   assert(!PositionRisk.exposure(plans,membership).groups.some(g=>g.active))
 }
});
test('A short simultaneous floor leaves a dated event but not a false closing spread',()=>{
 const run=(end,second)=>build(end,{a:{recentEdges:[['09:30:01',9],['09:30:02',9.2]]},
   b:{recentEdges:[[second,9],['09:30:03',9.3]]}});
 const first=run('09:30:01','09:30:01'),later=run('09:30:03','09:30:01');
 const alerts=x=>x.events.filter(e=>e.kind==='跌停扩散').map(e=>[e.time,e.affected]);
 assert.deepEqual(alerts(first),[['09:30:01',[core.code,rear.code]]]);
 assert.deepEqual(alerts(later),alerts(first));
 assert(!later.states[1].spread);
 assert.deepEqual(alerts(run('09:30:03','09:30:02')),[]);
 const tape={[core.code]:[[34201,9],[34202,9.2]],[rear.code]:[[34201,9],[34203,9.3]]};
 assert.deepEqual(alerts(build('09:30:03',{tape})),alerts(first));
 const atFloor={recentEdges:[['09:30:01',9]]};
 const disputed={...atFloor,extra3:[['09:30:01',9.2]]};
 for(const [a,b] of [[atFloor,disputed],[disputed,atFloor]])
   assert.deepEqual(alerts(build('09:30:03',{a,b})),[],'disputed quotes cannot prove a simultaneous floor')
});
