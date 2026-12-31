const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),z=require('node:zlib');
const {Three,Ten,Model,Relay,Cycle,PlanRisk}=new Function(['model','relay','cycle','plan-risk'].map(f=>
 fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')+';return {Three,Ten,Model,Relay,Cycle,PlanRisk}')();
const day='2026-12-22',prevDay='2026-12-21',title='测试组',base=Three.index('09:44:00');
const roster=['核心甲','后排乙','后排丙','昨天涨停'].map((name,i)=>({code:String(600000+i),name,core:i===0}));
const yesterday=[{...roster[3],boards:1}];
function run(prices,{end=70,begin=base,stocks=roster,yest=yesterday,known=true,dates={},clock=Three,asof}={}){
 const lines={},last=begin+end;
 for(const [j,r] of roster.entries()){
  const frames3=[];
  for(let i=0;i<=end;i++)frames3[begin+i]=prices(j,i);
  lines[r.code]={frames3,up:11,down:9,base:10,highFrom:known?Three.times[begin]:undefined,...dates[r.code]}
 }
 const s={day,prevDay,up:[],down:[],yest,lines,asof:asof||Three.times[last],stamp:(asof||Three.times[last]).slice(0,5)};
 const m=Three.compile(s,false,false,null,[{title,stocks}]);
 const cycle=Cycle.compile(m,s,Relay.compile(m,Three,new Map()),clock,clock.index(s.asof,true));
 return {m,cycle,events:cycle.events,state:i=>cycle.state(title,begin+i)}
}
const plain=()=>10;
{
 // A cursor inside lunch still maps to the 13:00 grid cell. Neither
 // that clock nor an out-of-session print can finish a morning repair.
 const core=roster[0],code=core.code;
 function status(asof,stage,values,line={}){
   const s={day,prevDay,stamp:asof.slice(0,5),asof,up:[],down:[],yest:[],
     lines:{[code]:{base:10,down:9,...line}}};
   const tape=values&&{day,stocks:{[code]:values}};
   const m=Three.compile(s,false,false,tape,[{title,stocks:[core]}]);
   const rows=m.groups.get(title)[3];
   return Cycle.scan(title,rows,rows,m,s,{read:()=>({stage})}).states.at(-1)
 }
 const morning=[[41370,9],[41373,9.10]];
 assert.equal(status('11:30:00','rise',morning).checks[0].elapsed,27);
 const complete=[[41337,9],[41340,9.10]];
 for(const at of ['11:30:00','11:32:00','13:00:00']){
   const state=status(at,'rise',complete);
   assert(state.checks[0].repaired&&state.level===0,'completed by lunch at '+at)
 }
 for(const at of ['11:32:00','13:00:00']){
   const c=status(at,'rise',morning.concat([[41460,9.10]])).checks[0];
   assert(c.risk&&!c.repaired&&!c.known&&!c.holding,'no repair during lunch at '+at)
 }
 const stale=status('13:00:00','rise',null,{alertSamples:[['11:29:57',9],['12:59:59',9.10]]});
 assert(stale.checks[0].risk&&!stale.checks[0].known&&!stale.checks[0].holding);
 const afternoon=morning.concat([[46800,9.10]]);
 for(const stage of ['rise','shock','range','fall']){
   const late=stage==='range'||stage==='fall';
   const before=status('13:00:59',stage,afternoon),after=status('13:01:00',stage,afternoon);
   assert.equal(before.checks[0].elapsed,59);
   assert.equal(before.level,late?2:1);
   assert(after.checks[0].repaired);
   assert.equal(after.level,late?2:0);
   assert.equal(after.lock?.time,late?'11:29:30':undefined)
 }
 // A minute backfill can show a touch, never a fresh quote in a gap.
 for(const close of [9,9.03,9.10]){
   const c=status('09:31:00','rise',null,{frames3:[9,9.10],p:[9,close]}).checks[0];
   assert(c.risk&&!c.known&&!c.holding&&!c.sealed,'stale core at minute close '+close)
 }
 const bar=status('09:31:00','fall',null,{p:[10,9]});
 assert(bar.checks[0].risk&&!bar.checks[0].known&&bar.lock?.observedOnly&&bar.level===2);
}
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
 assert(late.state(25).quality.allBroken);
 assert(!late.state(25).quality.warning,'one open board cannot imply a collective break');
 assert(!late.events.some(e=>e.kind==='后排首板'),'the observed high is not a current seal');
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
 assert.equal(events.find(e=>e.slot===base+40).kind,'回流观察');
 assert.equal(state(40).quality.sealRate,50);
 assert.equal(state(40).quality.breakRate,50);
 assert.equal(events.at(-1).kind,'首板集体炸板');
 assert.equal(events.at(-1).slot,base+41);
 assert(!state(41).returning);
 const faded=run((j,i)=>!j&&i>=39?9.01:prices(j,i));
 assert(!faded.state(40).returning);
 assert.equal(faded.state(40).label,'修复后回落');
 for(const clock of [Ten,Model])assert.deepEqual(run(prices,{clock}).events.map(e=>e.time),events.map(e=>e.time));
 for(const end of [4,5,11,20,31,32,35,40,41]){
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
 // The core recovers after both first boards failed. A later gap cannot
 // clear the break alarm, and a genuine reseal can rearm it.
 const prices=(j,i)=>{
   if(!j)return i?9.10:9;
   if(j===3||i<j+1)return 10;
   if(i===j+1)return 11;
   if(i>=5&&i<=8)return j===1?null:11;
   if(i===26)return null;
   return i>=25&&i<31?11:9.4
 };
 const {state,events}=run(prices);
 assert.equal(state(3).quality.warning,false);
 const q=state(4).quality;
 assert.equal(q.since,'09:44:12');
 assert(q.allBroken&&q.warning);
 assert.equal(q.breakRate,100);
 assert.equal(q.sealRate,0);
 assert.deepEqual(q.broken.map(f=>f.name),['后排乙','后排丙']);
 assert.match(q.reason,/后排乙、后排丙/);
 assert.equal(state(5).quality.unknown[0].code,roster[1].code);
 assert.equal(state(5).quality.resealed[0].code,roster[2].code);
 assert.equal(state(5).quality.sealRate,100,'denominator includes only verified observations');
 assert(state(5).quality.warning&&!state(5).quality.allBroken&&!state(5).relay);
 assert.equal(state(5).quality.since,q.since);
 assert.equal(state(20).level,1,'both breaks do not undo historical first boards at 09:45');
 assert(!state(20).absent);
 assert(state(21).checks[0].repaired);
 assert.equal(state(21).label,'后排全炸');
 assert.equal(state(21).level,0);
 assert(!state(21).returning&&!state(21).relay);
 assert.equal(state(25).quality.sealed.length,2);
 assert.equal(state(25).quality.resealed.length,2);
 assert(!state(25).quality.warning&&state(25).returning);
 assert.equal(state(26).quality.sealRate,null);
 assert.equal(state(26).quality.breakRate,null);
 assert.equal(state(26).quality.unknown.length,2);
 assert(!state(26).returning&&!state(26).relay);
 assert.equal(state(26).label,'首板封板待核');
 assert.deepEqual(events.filter(e=>e.kind==='回流观察').map(e=>e.slot-base),[25]);
 const warnings=events.filter(e=>e.kind==='首板集体炸板');
 assert.deepEqual(warnings.map(e=>e.slot-base),[4,31]);
 assert.equal(warnings[0].severity,3);
 for(const end of [2,3,4,5,9,20,21,25,26,27,31]){
   const short=run(prices,{end});
   assert.deepEqual(short.state(end),state(end));
   assert.deepEqual(short.events,events.filter(e=>e.slot<=base+end))
 }
}
{
 const withGap=run((j,i)=>j===1&&i===20?null:j===1&&i>=2||j===2&&i>=3?11:10,{
   dates:{600001:{p:{15:11},recentEdges:[['09:44:07',10.7]]}}
 });
 assert.equal(withGap.state(2).quality.resealed.length,0);
 assert.equal(withGap.state(3).quality.resealed[0].name,'后排乙','intra-cell break is dated');
 assert(!withGap.state(20).relay,'the minute-close price cannot certify a live seal');
 assert.equal(withGap.state(20).quality.unknown.length,1);
 assert(withGap.state(21).relay);
 assert.equal(withGap.events.filter(e=>e.kind==='首板接力').length,1,'no extra alerts after a missing frame')
}
{
 // Quotes inside the same right-closed cell can land a poll apart. A
 // partial end bucket must neither pull the late name forward nor redetect
 // the crossing when an unrelated quote moves the end of the day.
 const dates={
   600001:{delays3:{[base+4]:2,[base+6]:1}},
   600002:{delays3:{[base+4]:1,[base+6]:2}}
 };
 const prices=(j,i)=>{
   if(j===0||j===3||i<j+1)return 10;
   if(i>=7&&i<=12)return null;
   return i===4||i===5?10.5:11
 };
 const partial=asof=>run(prices,{dates,end:15,asof});
 const early=partial('09:44:10'),late=partial('09:44:11'),full=partial('09:44:12');
 const alerts=x=>x.events.filter(e=>e.kind==='首板集体炸板');
 assert.equal(alerts(early).length,0);
 assert.equal(early.state(4).quality.unknown.length,1);
 assert.equal(alerts(late).length,1);
 assert.equal(alerts(late)[0].time,'09:44:11');
 assert.deepEqual(alerts(full),alerts(late));
 const replay=partial('09:44:45');
 assert.deepEqual(alerts(replay),alerts(late));
 assert(replay.state(5).quality.warning);
 assert.equal(replay.state(6).quality.resealed.length,2);
 assert(!replay.state(6).quality.warning&&replay.state(6).relay);
 assert.equal(replay.state(7).quality.unknown.length,2);
 assert(!replay.state(7).relay&&!replay.state(7).quality.warning);
 assert.equal(replay.state(7).quality.resealed.length,0);
 assert.equal(replay.state(13).quality.resealed.length,2);
 assert.deepEqual(partial('09:44:45').events,replay.events)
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
