// Integration of the actual three-second signal engine and delivery queue.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const code=['model','relay','cycle','position-risk','theme-risk','phase-scan','risk-link','risk-watch','spotlight']
 .map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n');
const rig=()=>new Function(code+`
 let historical=null,seek=null,reviewMode=true,info={network:true},s,max,timeline=Three,times=Three.times;
 const PlanMonitor={nextHoldings:[]},RiskReport={update(){},expired(){return []}};
 return {Three,RiskWatch,RiskLink,run(session,groups,plans,risks,past,checking){
   s=session;historical=past;
   const m=Three.compile(s,false,false,null,groups,[...plans.values()]);
   max=m.end;
   const flows=Relay.compile(m,Three,plans);
   const cycle=Cycle.compile(m,s,flows,Three,m.end);
   RiskWatch.compile(m,flows,plans,risks,cycle,checking);
   return RiskWatch.take()
 }}
`)();
// A same-second quote can correct a price without advancing the clock.
// Accept only a newly observed negative, never a duplicate or a rally.
{
 const day='2026-12-22',title='量子科技',rows=['002467','002017','000555'].map(code=>({code,name:code,core:true}));
 const test=()=>{
   const env=rig();
   return (values,end=5,mode='')=>{
     const asof=env.Three.times[end],lines={};
     for(const [j,{code}] of rows.entries()){
       if(values[j]==null)continue;
       const frames3=Array.from({length:end+1},(_,i)=>i<5?10:values[j]);
       if(!j&&mode==='first')frames3.fill(null,0,end);
       lines[code]={time:asof,base:10,up:11,down:9,frames3,tick:{price:values[j],time:asof}}
       if(!j&&mode==='history')delete lines[code].tick
     }
     return env.run({day,asof,stamp:'09:30',lines,up:[],down:[],yest:[]},[{title,stocks:mode==='absent'?rows.slice(1):rows}],new Map(),new Map()).map(e=>e.kind)
   }
 };
 const emit=test(),flat=[10,10,10],bad=[9,9.4,9.45];
 emit(flat,4);emit(flat);
 const warnings=emit(bad);
 for(const kind of ['集体退潮','核心跌停'])assert(warnings.includes(kind),'same-second correction lost '+kind);
 assert.deepEqual(emit(bad),[]);
 assert(!emit(bad,6).includes('集体退潮'));
 const up=test();
 up(flat,4);up(flat);
 assert(!up([10.2,10.2,10.2]).includes('题材启动'))
 for(const mode of ['first','history','absent']){
   const join=test();
   join([null,10,10],4,mode);
   join([null,9.4,9.45],5,mode);
   const alerts=join(bad,5,mode);
   assert.equal(alerts.includes('集体退潮'),mode==='first',mode);
   assert(!join(bad,5,mode).includes('集体退潮'))
 }
}
const stocks=Array.from({length:6},(_,j)=>({name:'样本'+j,code:String(600000+j),core:j===0}));
const groups=[{title:'甲',stocks:stocks.slice(0,5)}],held={...stocks[5],planLabel:'持仓处理计划',theme:'甲'};
const plans=new Map([[held.code,held]]),risks=new Map([[held.code,{themes:['甲']}]]);
function input(env,end,fn,past=false,checking){
 const lines={};
 for(const [j,r] of stocks.entries()){
   const frames3=Array.from({length:end+1},(_,i)=>fn(j,i));
   const time=env.Three.times[frames3.findLastIndex(p=>p>0)];
   lines[r.code]={time,base:10,up:11,down:9,frames3}
 }
 const asof=env.Three.times[end];
 return env.run({lines,day:'2026-12-22',asof,stamp:asof.slice(0,5),up:[],down:[],yest:[]},groups,plans,risks,past,checking)
}
{
 const x=rig(),rise=(j,i)=>j===5?10:i<5?9.8:10.15;
 input(x,4,rise);
 input(x,5,rise);
 assert.deepEqual(x.RiskWatch.inspecting('乙'),['600000'],'linked holdings qualify even if the chart is different');
 input(x,6,(j,i)=>i===6&&j<5?null:rise(j,i));
 assert.deepEqual(x.RiskWatch.inspecting('乙'),['600000'],'another stock must not cancel an active check');
 input(x,7,rise);
 const wait=()=>input(x,8,rise,false,()=>true);
 assert(!wait().some(e=>e.kind==='强回流'));
 assert.equal(x.RiskWatch.phase('甲',8).kind,'行情待核');
 assert(!wait().some(e=>e.kind==='强回流'));
 assert(!x.RiskWatch.events.some(e=>e.kind==='强回流'));
 const verified=input(x,8,rise,false,()=>false);
 assert.deepEqual(verified.filter(e=>e.kind==='强回流').map(e=>e.time),['09:30:24']);
 assert.equal(x.RiskWatch.phase('甲',8).kind,'强回流');
 assert(!input(x,8,rise).some(e=>e.kind==='强回流'),'clean verification releases only once');
 assert.deepEqual(x.RiskWatch.inspecting('甲'),[])
}
{
 const rise=(j,i)=>j===5?10:i<5?9.8:10.15;
 for(const initiallyHeld of [false,true]){
   const x=rig(),pending=()=>true;
   for(let i=4;i<=7;i++)input(x,i,rise,false,pending);
   if(initiallyHeld)input(x,8,rise,false,pending);
   input(x,8,(j,i)=>j===0&&i===8?9.9:rise(j,i),false,pending);
   assert.equal(x.RiskWatch.phase('甲',8).kind,'核心回落');
   assert(!input(x,8,rise,false,pending).some(e=>e.kind==='强回流'));
   assert.equal(x.RiskWatch.phase('甲',8).kind,'行情待核');
   assert(!x.RiskWatch.events.some(e=>e.kind==='强回流'));
   assert(!input(x,8,rise,false,()=>false).some(e=>e.kind==='强回流'),'no new alert from a correction');
   assert.equal(x.RiskWatch.phase('甲',8).kind,'强回流')
 }
}
{
 const x=rig();
 // The first positive impulse only gains 0.9% from its low. Full
 // breadth qualifies later, so its own nine-second hold needs checks.
 // Mark an opening loss to arm a return, without a deep-water gate.
 const delayed=(j,i)=>j===5?10:i<5?9.92:i<9?10.01:10.05;
 for(let i=0;i<=12;i++){
   if(i===12){
     input(x,i,(j,k)=>k===i&&j<5?null:delayed(j,k));
     assert.deepEqual(x.RiskWatch.inspecting('乙'),['600000'],'a peer cannot end the final check');
   }
   input(x,i,delayed);
   if(i>=9&&i<12)assert.deepEqual(x.RiskWatch.inspecting('乙'),['600000'],'verify the actual hold through '+i);
 }
 assert.equal(x.RiskWatch.phase('甲',12)?.kind,'强回流');
 assert.deepEqual(x.RiskWatch.inspecting('甲'),[])
}
{
 const x=rig();
 const shock=(j,i)=>i<5?10:i<7||j!==0?10.5:i<10?10.05:i===12?null:10.3;
 input(x,6,shock);
 const batch=input(x,7,shock),drop=batch.find(e=>e.kind==='核心回落');
 assert.equal(drop?.time,'09:30:21');
 assert.match(drop.reason,/关联持仓 样本5.*样本0 3 秒 -4\.29%/);
 assert.equal(drop.planLabel,'关联持仓');
 assert(!x.RiskWatch.showCycle({kind:'回流观察',slot:7,theme:'甲'}));
 assert(!input(x,7,shock).some(e=>e.kind==='核心回落'));
 input(x,19,shock);
 const risk=i=>x.RiskWatch.extra(held.code,['甲'],i).find(r=>r.label==='核心回落');
 assert(risk(12)?.unknown);
 assert.equal(risk(17)?.since,'09:30:21');
 assert(!risk(18));
}
{
 const x=rig();
 const price=(j,i)=>j?10:i<5?9.7:9.8;
 const late=(j,i)=>!j&&i>=25?null:price(j,i);
 assert.equal(input(x,24,price).length,0);
 assert.equal(input(x,25,late).length,0);
 const batch=input(x,25,price);
 assert.deepEqual(batch.map(e=>[e.kind,e.time]),[['疑似假修复','09:31:15']]);
 assert.match(batch[0].reason,/关联持仓 样本5/);
 assert.equal(input(x,25,price).length,0);
 assert.equal(input(x,26,price).length,0);
 const y=rig();
 input(y,25,late);
 assert.equal(input(y,32,price).length,0,'too old to chime');
 input(y,25,late,true);
 assert.equal(input(y,25,price,true).length,0,'archives never chime on recompilation');
 const z=rig();
 input(z,24,price);
 input(z,25,(j,i)=>j>=1&&j<=3&&i===25?null:price(j,i));
 assert.equal(input(z,25,price)[0].kind,'疑似假修复','late rear quotes also complete evidence')
}
{
 const x=rig(),price=(j,i)=>j===5?10.2:i<5||j>=3?10:i===8?null:i>=9?10:9.9;
 input(x,4,price);
 const events=input(x,5,price);
 assert(events.some(e=>e.kind==='风险传导'&&e.planLabel==='关联持仓'));
 assert.equal(x.RiskWatch.transmission(held.code,5).theme,'甲');
 assert(x.RiskWatch.extra(held.code,['甲'],5).some(e=>e.rank===3&&e.label==='风险传导'));
 assert.equal(input(x,8,price).length,0);
 assert(x.RiskWatch.transmission(held.code,8).unknown,'a gap cannot clear a holding warning');
 input(x,14,price);
 assert(!x.RiskWatch.transmission(held.code,14));
 assert(x.RiskWatch.transmission(held.code,6),'earlier evidence remains addressable')
}
{
 const x=rig(),{fresh,repairedAt}=x.RiskLink;
 const m={groups:new Map([['乙',[0,0,0,[{code:'P'}]]]])};
 const e={theme:'甲',peer:'乙',time:'09:30:12'};
 const prior={latest:'09:30:12',times:new Map([['P','09:30:09']])};
 assert(fresh(e,m,prior,new Map([['P','09:30:12']])));
 assert(!fresh(e,m,prior,new Map([['P','09:30:09'],['Q','09:30:12']])));
 const repairs=new Map([['P',{times:['09:30:11'],received:555}]]);
 assert.equal(repairedAt(e,m,prior,repairs),555);
 assert.equal(repairedAt({...e,c:'Q'},m,prior,repairs),0);
 assert.equal(repairedAt({...e,time:'09:30:15'},m,prior,repairs),0);
 assert.equal(repairedAt(e,m,{...prior,repairs},repairs),0)
}
console.log('Delayed core, rear and peer alerts, deduplication, green holdings and recovery passed.');
