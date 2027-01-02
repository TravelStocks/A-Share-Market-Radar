// No network. Use the actual native price series, including session edges.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const {Three,Rhythm}=new Function(read('model.js')+'\n'+read('rhythm.js')+';return {Three,Rhythm}')();
const stocks=['000001','000002','000003','000004','000005'].map((code,i)=>({code,name:'A'+i,core:i<2}));
const title='test',day='2026-12-30',prev='2026-12-29';
const series=[[34200,9.7],[34209,9.8],[34260,10],[34470,10.2],[34500,9.85],
 [34530,9.86],[34800,10.4],[34830,10.15],[35640,10.6],[41400,10],[46806,10.2],[46836,10.4],[54000,10.5]];
function fixture(change=()=>{},cores=stocks.slice(0,2)){
 const s={day,stamp:'15:00',up:[],down:[],yest:[],lines:{}},tape={day,stocks:{}};
 for(const {code} of stocks){
   s.lines[code]={base:10,open:9.7,up:11,down:9,p:[9.7,10,null,null,null,9.85],auction:['09:25:01',9.7]};
   tape.stocks[code]=series
 }
 change(s,tape);
 const m=Three.compile(s,false,false,tape,[{title,stocks}]);
 const run=(at,stale=false,phase,replay=false)=>Rhythm.scan(m,s,title,cores,at,stale,phase,replay);
 return Object.assign((...args)=>run(...args).slots,{run})
}
const scan=fixture();
assert.equal(scan(33899)[0].label,'待竞价');
assert.equal(scan(33900)[0].label,'待核');
assert.equal(scan(33901)[0].verified,5);
assert.deepEqual(scan(33901).map(v=>v.label),['分歧','待开盘',...Array(7).fill('未到')]);
assert.equal(scan(34209)[1].turn,'转向');
assert.equal(scan(34259)[1].to,34259);
assert.equal(scan(34260)[1].to,34260);
assert.equal(scan(34499)[2].label,'未到');
const deadlines=[34800,36000,37800,41400,48600,50400,52200,54000];
assert.deepEqual(Rhythm.stages.slice(1).map(p=>p.end),deadlines);
const close=scan(54000);
for(const [idx,end] of deadlines.entries()){
 const i=idx+1;
 assert.equal(scan.run(end-3).current,i);
 assert.equal(scan(end-3)[i].to,end-3);
 assert.deepEqual(scan(end)[i],close[i]);
 assert(scan(end).slice(i+1).every(v=>v.label==='未到'&&!v.points.length));
 assert(scan(end-3).slice(i+1).every(v=>v.label==='未到'));
 assert.deepEqual(scan(end-3).slice(0,i),close.slice(0,i));
}
assert.equal(scan(34803)[2].from,34800);
assert.equal(scan(34830)[2].dir,-1);
assert.equal(scan(34830)[2].turn,'转向');
assert.equal(scan(35640)[2].dir,1);
assert.equal(scan(34830)[2].dir,-1);
assert.deepEqual(scan(35640)[1],scan(34830)[1]);
assert.equal(scan.run(34830).live.quick,true);
assert.equal(scan.run(34830).live.dir,-1);
assert.equal(scan.run(34830).live.slower.dir,1);
assert.equal(scan.run(34830,true).live.label,'待核');
assert.equal(scan(34830,true)[2].label,'待核');
assert.deepEqual(scan(34830,true)[1],close[1]);
assert.equal(scan.run(46000).t,41400);
assert.equal(scan(46800)[5].label,'待核');
assert.equal(scan(46836)[5].from,46806);
assert.equal(scan(46836)[5].dir,1);
assert.equal(scan.run(46836).live.dir,1);
assert.equal(scan(46803)[5].label,'待核');
assert.equal(scan(34500)[1].to,34500);
assert.equal(scan(34259)[2].label,'未到');
assert.equal(scan(33900)[0].verified,0);
assert.equal(scan(34209)[1].points[0].delta,Three.pct(9.8,9.7));
const partialBid=fixture(s=>delete s.lines['000005'].auction);
assert.deepEqual(partialBid(34199)[0].points,partialBid(34500)[0].points);
assert.equal(partialBid(34500)[0].verified,4);
const noBid=fixture(s=>Object.values(s.lines).forEach(l=>delete l.auction));
assert.equal(noBid(34199)[0].label,'待核');
assert(noBid(34200)[0].estimated);
assert.equal(noBid(34500)[0].level,2);
const onlyMinutes=fixture((s,t)=>t.stocks={});
assert.equal(onlyMinutes(34259)[1].label,'待核');
assert.equal(onlyMinutes(34260)[1].level,2);
assert.equal(onlyMinutes(34500)[1].partial,true);
assert.equal(onlyMinutes(34503)[1].label,'待核');
const replay=onlyMinutes.run(34503,false,undefined,true);
assert.equal(replay.slots[1].to,34500);
assert.equal(replay.slots[1].minuteAsOf,true);
assert.equal(replay.live.to,34500);
assert.equal(replay.live.dir,1);
assert.equal(onlyMinutes.run(34497,false,undefined,true).live.label,'待核');
const missing=fixture((s,t)=>{for(const r of stocks.slice(0,2)){delete s.lines[r.code];delete t.stocks[r.code]}});
assert(missing(54000).every(v=>v.label==='待核'));
const split=(t)=>t===34260?{kind:'题材分歧',since:'09:30:09',reason:'opposed'}:null;
assert.equal(scan(34260,false,split)[1].label,'回流');
assert.equal(scan(34260,false,split)[1].concurrent,true);
assert.equal(scan.run(34260,false,split).live.label,'分歧');
assert.equal(scan.run(34260,false,split).live.contrast,'回流');
assert.equal(scan(34500)[1].label,'回流');
assert.equal(Rhythm.auction({auction:['09:30:00',10]},34200),null);
assert.equal(Rhythm.auction({auction:['09:25:01',10],open:9},34200),null);
assert.equal(Rhythm.auction({auction:['09:25:01',10],up:9},34200),null);
const judge=(...changes)=>Rhythm.judge(changes.map((delta,i)=>({delta,core:i<2})));
assert.equal(judge(1,1,-1,-1,-1).label,'分歧');
assert.equal(judge(1,1,0,0,0).leading,true);
assert.equal(judge(0,0,0,0,0).label,'持平');
assert.equal(judge(-.2,-.1,-.2,0,0).level,1);
assert.equal(judge(.5,.5,.5,.5,.5).level,2);
assert.equal(judge(1,1,1,1,1).level,3);
assert.equal(judge(5,.05,1,1,1).level,2);
assert.equal(judge(2,null,1,1,1).level,2);
assert.equal(judge(1,1,null,null,null).label,'待核');
const broad=Rhythm.judge([.2,.3,.5].map(delta=>({delta,core:false})));
assert.equal(broad.groupOnly,true);
assert.equal(broad.label,'回流');
assert.equal(broad.level,1);
assert.equal(Rhythm.judge([1,0,-1].map(delta=>({delta,core:false}))).label,'分歧');
assert.equal(Rhythm.judge([1,null,-1].map(delta=>({delta,core:false}))).label,'待核');
// Only a verified closing slot settles the day. Reversing time must
// hide the result even after the full archive was rendered once.
function settlement(dir,edit=()=>{}){
 return fixture((s,t)=>{
   for(const {code} of stocks){
     const prices=[0,1,2,3,4,4,5,5,6,5].map(p=>10+dir*p/10);
     const l=s.lines[code];
     l.auction=['09:25:04',10];l.open=10;l.p[241]=prices.at(-1);
     t.stocks[code]=[34200,34800,36000,37800,41400,46800,48600,50400,52200,54000].map((sec,i)=>[sec,prices[i]]);
   }
   edit(s,t)
 })
}
for(const dir of [-1,1]){
 const dayScan=settlement(dir);
 assert.equal(dayScan.run(53999).today,null);
 const {today,slots}=dayScan.run(54000);
 assert.equal(today.dir,dir);
 assert.equal(today.level,3);
 assert.equal(today.count,8);
 assert.equal(slots.at(-1).dir,-dir);
 assert.equal(dayScan.run(53997).today,null);
 assert.deepEqual(dayScan.run(54000).today,today)
}
const unassigned=fixture(s=>Object.values(s.lines).forEach(l=>l.p[241]=10.5),[]).run(54000);
assert(unassigned.today.groupOnly&&unassigned.today.level===1);
const shortTape=settlement(1,s=>s.stamp='14:59');
assert.equal(shortTape.run(54000).today,null);
const incomplete=settlement(1,s=>{delete s.lines['000001'].p[241]});
assert.equal(incomplete.run(54000).today.label,'待核');
assert.equal(incomplete.run(54000).today.k,1);
assert.equal(incomplete.run(54000).today.n,4);
assert.equal(settlement(1,s=>s.lines['000002'].p[241]=12).run(54000).today.label,'待核');
const twoMissing=settlement(1,s=>{for(const c of ['000004','000005'])delete s.lines[c].p[241]});
assert.equal(twoMissing.run(54000).today.level,2);
const gapUp=settlement(1,s=>Object.values(s.lines).forEach(l=>{l.open=10.8;l.auction=['09:25:04',10.8]}));
const fade=gapUp.run(54000).today;
assert.equal(fade.faded,true);
assert.equal(fade.dir,-1);
assert.equal(fade.level,1);
const flat=settlement(1,s=>Object.values(s.lines).forEach(l=>l.p[241]=10)).run(54000).today;
assert.equal(flat.label,'持平');
assert.equal(flat.dir,0);
const climax=(stage,climax='',date=prev)=>Rhythm.climax({climax},stage,date,day,prev);
for(const stage of ['高潮','题材高潮','一致高潮','主升 · 高潮','集体高潮'])assert.equal(climax(stage),'昨日复盘');
for(const stage of ['强回流','可能高潮','接近高潮','高潮次日','高潮后分歧','不是高潮','未高潮'])assert(!climax(stage));
assert(!climax('高潮','','2026-12-28'));
assert(!climax('高潮','',day));
assert(!climax('高潮','no'));
assert.equal(climax('','yes'),'手动标记');
console.log('Checkpoint timing, coverage, bid evidence, fast reversal, locked snapshots and climax gating passed');
