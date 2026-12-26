const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),z=require('node:zlib');
const {Three,Ten,Model,Relay,Cycle,PlanRisk}=new Function(['model','relay','cycle','plan-risk'].map(f=>
 fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')+';return {Three,Ten,Model,Relay,Cycle,PlanRisk}')();
const day='2026-12-22',prevDay='2026-12-21',title='测试组',base=Three.index('09:44:00');
const roster=['核心甲','后排乙','后排丙','昨天涨停'].map((name,i)=>({code:String(600000+i),name,core:i===0}));
const yesterday=[{...roster[3],boards:1}];
function run(prices,{end=70,begin=base,stocks=roster,yest=yesterday,known=true,dates={},clock=Three}={}){
 const lines={},last=begin+end;
 for(const [j,r] of roster.entries()){
  const frames3=[];
  for(let i=0;i<=end;i++)frames3[begin+i]=prices(j,i);
  lines[r.code]={frames3,up:11,down:9,base:10,highFrom:known?Three.times[begin]:undefined,...dates[r.code]}
 }
 const s={day,prevDay,up:[],down:[],yest,lines,asof:Three.times[last],stamp:Three.times[last].slice(0,5)};
 const m=Three.compile(s,false,false,null,[{title,stocks}]);
 const cycle=Cycle.compile(m,s,Relay.compile(m,Three,new Map()),clock,clock.index(s.asof,true));
 return {m,cycle,events:cycle.events,state:i=>cycle.state(title,begin+i)}
}
const plain=()=>10;
{
 const x=run(plain);
 assert.equal(x.state(19).level,0);
 assert.equal(x.state(20).level,1);
 assert.equal(x.state(20).rule,'仓位＜2成');
 assert.deepEqual(x.events.map(e=>e.time),['09:45:00']);
 for(const opts of [{known:false},{yest:[]},{stocks:[roster[0],roster[3]]}]){
   const missing=run(plain,opts);
   assert.equal(missing.state(21).ready,false);
   assert.equal(missing.events.length,0)
 }
 assert.equal(run((j,i)=>j===1&&i>=14?null:10).state(20).absent,false);
 const minuteOnly=run((j,i)=>j===1&&i>=14?null:10,{dates:{600001:{p:Array(16).fill(10)}}});
 assert(!minuteOnly.state(20).absent,'a minute close cannot verify the day high');
 const lostHigh=run(plain,{dates:{600001:{noHigh:['09:44:54','09:44:57','09:45:00']}}});
 assert(!lostHigh.state(20).absent,'a current price alone cannot verify the day high');
 assert(lostHigh.state(21).absent);
 const late=run(plain,{dates:{600001:{upSeenAt:'09:45:15'}}});
 assert(late.state(24).absent);
 assert.equal(late.state(25).firsts.length,1);
 assert.equal(late.state(25).firsts[0].dated,false);
 assert(!late.state(25).absent);
 assert.equal(run((j,i)=>j===3&&i===3?11:10).state(20).absent,true,'yesterday cannot be a new board')
}
{
 const prices=(j,i)=>j===0?(i<5?10:i<10?9:i<12?9.09:9.10):j===1&&[35,37].includes(i)||j===2&&i===40?11:10;
 const {m,cycle,state,events}=run(prices);
 assert.equal(state(4).level,0);assert.equal(state(5).level,1);
 assert.equal(state(11).checks[0].holding,false);
 assert.equal(state(20).level,2);assert.equal(state(20).rule,'整组禁做');
 assert.equal(state(31).checks[0].elapsed,57);assert.equal(state(31).level,2);
 assert.equal(state(32).level,1);assert(state(32).checks[0].repaired);
 assert.equal(state(35).level,0);assert.equal(state(38).firsts.length,1);
 assert.equal(state(39).returning,false);assert(state(40).returning);
 assert.equal(events.filter(e=>e.kind==='题材退潮').length,1);
 assert.equal(events.at(-1).kind,'回流观察');
 const faded=run((j,i)=>!j&&i>=39?9.01:prices(j,i));
 assert(!faded.state(40).returning);
 assert.equal(faded.state(40).label,'修复后回落');
 for(const clock of [Ten,Model])assert.deepEqual(run(prices,{clock}).events.map(e=>e.time),events.map(e=>e.time));
 for(const end of [4,5,11,20,31,32,35,40]){
   const short=run(prices,{end});
   assert.deepEqual(short.state(end),state(end));
   assert.deepEqual(short.events,events.filter(e=>e.slot<=base+end))
 }
 const plan={code:roster[2].code,name:'计划股',theme:title};
 const hold={code:'600099',name:'持仓股',theme:title,heldOnly:true,planLabel:'持仓处理计划'};
 for(const r of PlanRisk.compile(m,Three,[plan,hold],cycle).values()){
   assert.equal(r.states[base+20].severity,4);assert.match(r.states[base+20].reason,/整组禁做/);
   assert.equal(r.events.filter(e=>e.severity===4).length,1)
 }
 for(const dip of [9,9.09,null]){
   const interrupted=run((j,i)=>!j&&i===22?dip:prices(j,i));
   assert(!interrupted.state(42).checks[0].repaired);
   assert(interrupted.state(43).checks[0].repaired)
 }
 const noon=run((j,i)=>!j?(i===0?9:9.1):10,{begin:Three.mid-14});
 assert(!noon.state(34).checks[0].repaired);assert(noon.state(35).checks[0].repaired);
 const same=run((j,i)=>i===8&&j?11:prices(j,i)===11?10:prices(j,i));
 assert.equal(same.state(47).relay,false,'simultaneous touches do not imply ongoing supply')
}
{
 const {session:s,tape}=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname,'../history/2026-12-22.json.gz'))));
 const seed=require('./review-seed.json'),group=seed.groups[0];
 function history(core,extra=[]){
   const stocks=group.stocks.filter(r=>!/^(30|68)/.test(r.code)).map(r=>r.code===core?{...r,core:true}:r);
   const m=Three.compile(s,false,false,tape,[{title,stocks:stocks.concat(extra)}]);
   const result=Cycle.compile(m,s,Relay.compile(m,Three,new Map()),Three,m.end);
   return time=>result.state(title,Three.index(time))
 }
 const east=history('002017'),info=history('000555');
 assert(east('09:36:12').checks.some(c=>c.risk&&!c.sealed));
 assert.equal(east('09:45:00').level,2);
 assert.equal(info('09:46:30').level,2);assert.equal(info('09:46:33').level,1);
 assert.equal(info('09:49:24').level,2);
 const added=history('000555',[{code:'603677',name:'奇精机械',core:false}]);
 assert.equal(added('09:33:21').firsts.length,0);
 assert.equal(added('09:34:00').firsts.length,1);
 assert.equal(added('09:45:00').firsts.length,1)
}
console.log('Cycle timing, coverage, first-board identity, 60s continuity, plan/holding warnings, 12/22 tape and replay passed.');
