// No network. Use the actual native price series, including session edges.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const {Three,Rhythm}=new Function(read('model.js')+'\n'+read('rhythm.js')+';return {Three,Rhythm}')();
const stocks=['000001','000002','000003','000004','000005'].map((code,i)=>({code,name:'A'+i,core:i<2}));
const title='test',day='2026-12-30',prev='2026-12-29';
const series=[[34200,9.7],[34209,9.8],[34260,10],[34470,10.2],[34500,9.85],
 [34530,9.86],[34800,10.4],[34830,10.15],[41400,10],[46806,10.2],[46836,10.4],[54000,10.5]];
function fixture(change=()=>{}){
 const s={day,stamp:'15:00',up:[],down:[],yest:[],lines:{}},tape={day,stocks:{}};
 for(const {code} of stocks){
   s.lines[code]={base:10,open:9.7,up:11,down:9,p:[9.7,10,null,null,null,9.85],auction:['09:25:01',9.7]};
   tape.stocks[code]=series
 }
 change(s,tape);
 const m=Three.compile(s,false,false,tape,[{title,stocks}]);
 return (at,stale=false,phase)=>Rhythm.scan(m,s,title,stocks.slice(0,2),at,stale,phase).slots
}
const scan=fixture();
assert.equal(scan(33899)[0].label,'待竞价');
assert.equal(scan(33900)[0].label,'待核');
assert.equal(scan(33901)[0].verified,5);
assert.deepEqual(scan(33901).map(v=>v.label),['分歧','待开盘','未到','待开盘']);
assert.equal(scan(34209)[1].turn,'转向');
assert.equal(scan(34259)[1].to,34259);
assert.equal(scan(34260)[1].to,34260);
assert.equal(scan(34499)[2].label,'未到');
assert.deepEqual(scan(34500).slice(0,3).map(v=>[v.label,v.level]),[['分歧',3],['回流',3],['分歧',3]]);
assert.deepEqual(scan(54000).slice(0,3),scan(34500).slice(0,3));
assert.equal(scan(34830)[3].quick,true);
assert.equal(scan(34830)[3].dir,-1);
assert.equal(scan(34830)[3].slower.dir,1);
assert.equal(scan(34830,true)[3].label,'待核');
assert.equal(scan(46800)[3].label,'待核');
assert.equal(scan(46836)[3].dir,1);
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
assert.equal(onlyMinutes(34500)[2].partial,true);
assert.equal(onlyMinutes(34503)[3].label,'待核');
const missing=fixture((s,t)=>{for(const r of stocks.slice(0,2)){delete s.lines[r.code];delete t.stocks[r.code]}});
assert(missing(34500).every(v=>v.label==='待核'));
const split=(t)=>t===34260?{kind:'题材分歧',since:'09:30:09',reason:'opposed'}:null;
assert.equal(scan(34500,false,split)[1].label,'回流');
assert.equal(scan(34500,false,split)[1].concurrent,true);
assert.equal(scan(34260,false,split)[3].label,'分歧');
assert.equal(scan(34260,false,split)[3].contrast,'回流');
assert.equal(scan(34500)[1].label,'回流');
assert.equal(Rhythm.auction({auction:['09:30:00',10]},34200),null);
assert.equal(Rhythm.auction({auction:['09:25:01',10],open:9},34200),null);
assert.equal(Rhythm.auction({auction:['09:25:01',10],up:9},34200),null);
const judge=(...changes)=>Rhythm.judge(changes.map((delta,i)=>({delta,core:i<2})));
assert.equal(judge(1,1,-1,-1,-1).label,'分歧');
assert.equal(judge(1,1,0,0,0).label,'核心先动');
assert.equal(judge(0,0,0,0,0).label,'平衡');
assert.equal(judge(-.2,-.1,-.2,0,0).level,1);
assert.equal(judge(.5,.5,.5,.5,.5).level,2);
assert.equal(judge(1,1,1,1,1).level,3);
assert.equal(judge(5,.05,1,1,1).level,2);
assert.equal(judge(2,null,1,1,1).level,2);
assert.equal(judge(1,1,null,null,null).label,'待核');
const climax=(stage,climax='',date=prev)=>Rhythm.climax({climax},stage,date,day,prev);
for(const stage of ['高潮','题材高潮','一致高潮','主升 · 高潮','集体高潮'])assert.equal(climax(stage),'昨日复盘');
for(const stage of ['强回流','可能高潮','接近高潮','高潮次日','高潮后分歧','不是高潮','未高潮'])assert(!climax(stage));
assert(!climax('高潮','','2026-12-28'));
assert(!climax('高潮','',day));
assert(!climax('高潮','no'));
assert.equal(climax('','yes'),'手动标记');
console.log('Checkpoint timing, coverage, bid evidence, fast reversal, locked snapshots and climax gating passed');
