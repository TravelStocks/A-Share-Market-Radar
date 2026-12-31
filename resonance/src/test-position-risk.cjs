const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Three,PositionRisk}=new Function(['model','position-risk'].map(f=>
 fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')+';return {Three,PositionRisk}')();
const code='600001',day='2026-12-22';
function scan(line,end,config={},tape=null){
 const s={day,stamp:'09:30',asof:Three.times[end],up:[],yest:[],down:[],lines:{[code]:{base:10,...line}}};
 const market=Three.compile(s,false,false,tape?{day,stocks:{[code]:tape}}:null,[],[{code,name:'持仓甲'}]);
 return PositionRisk.drawdown(market.byCode.get(code),market,config)
}
{
 const frames3=[10,9.86,9.85,9.75,9.85,9.9,9.8,10.2,10];
 const {states,events}=scan({frames3},8);
 assert.deepEqual(events.map(x=>x.time),['09:30:06','09:30:24']);
 assert.equal(states[1],null);assert.equal(states[4].since,'09:30:06');
 assert(states[5]);assert.equal(states[7],null);
 assert.equal(events[0].peak,10);assert.equal(events[0].price,9.85);
 assert.match(events[0].reason,/高点 10\.00/);
 for(let i=0;i<frames3.length;i++){
   const short=scan({frames3},i);
   assert.deepEqual(short.events,events.filter(e=>e.i<=i));
   assert.deepEqual(short.states,states.slice(0,i+1))
 }
}
{
 const frames3=Array(22).fill(9.95);frames3[0]=10;frames3[21]=9.85;
 assert.equal(scan({frames3},21).events.length,0,'not a fast fall');
 assert.equal(scan({frames3},21,{minutes:3}).events.length,1);
 frames3[1]=10;
 assert.equal(scan({frames3},21).events.length,1,'equal high re-arms the window');
 assert.equal(scan({frames3},21,{drop:2}).events.length,0);
 assert.equal(scan({frames3},21,{minutes:0.5}).events.length,0);
 const clear=scan({frames3:[20,19.7,19.84,19.85,19.7]},4);
 assert.equal(clear.events.length,2);assert(clear.states[2]);assert.equal(clear.states[3],null);
 const gap=scan({frames3:[10,null,null,9.5]},3);
 assert.equal(gap.events.length,0,'do not invent speed across a quote outage');
 const held=scan({frames3:[10,9.7,null,null,null,9.8,10]},6);
 assert(held.states[4].unknown);assert(!held.states[5].unknown);assert.equal(held.states[6],null);
 assert.equal(scan({p:[10,9.5]},20).events.length,0,'minute-only chart is not live evidence');
 const noon=[];
 noon[Three.mid]=10;noon[Three.mid+1]=9.5;noon[Three.mid+2]=9.2;
 assert.equal(scan({frames3:noon},Three.mid+2).events.length,0,'no reset to a lower afternoon peak');
 noon[Three.mid-1]=10.5;
 const active=scan({frames3:noon},Three.mid+2);
 assert.equal(active.events.length,1);assert(active.states.at(-1));
}
{
 // Snapshot and trade-detail batches can disagree on one second. The
 // iteration order must not clear, re-arm or redate an existing drawdown.
 for(const [a,b] of [[9.65,9.95],[9.95,9.65],[9.65,10],[10,9.65]]){
   const line={frames3:[10,9.70,a,9.70,9.94,9.70],recentEdges:[['09:30:06',b]]};
   const x=scan(line,5);
   assert.equal(x.states[2]?.since,'09:30:03','conflict cannot end drawdown '+[a,b]);
   assert(x.states[2].unknown);
   assert.equal(x.states[2].price,9.70);
   assert(!x.states[3].unknown);
   assert.equal(x.states[4],null);
   assert.deepEqual(x.events.map(e=>e.time),['09:30:03','09:30:15']);
   for(let i=0;i<=5;i++)assert.deepEqual(scan(line,i).states,x.states.slice(0,i+1));
 }
 const same=scan({frames3:[10,9.70,9.95],recentEdges:[['09:30:06',9.95]]},2);
 assert.equal(same.states[2],null,'agreement can verify a recovery');
 const spike=scan({frames3:[10,10,10],recentEdges:[['09:30:03',10.25]]},2);
 assert.equal(spike.events.length,0,'a conflicting high is not a new high');
 const sparse=scan({frames3:[10,null,10,9.70],recentEdges:[['09:30:06',10.25]]},3);
 assert.equal(sparse.events.length,0,'conflicts cannot bridge a nine-second gap');
 const tape=scan({},4,{},[[34200,10],[34203,9.70],[34206,9.65],[34206,9.95],[34212,9.94]]);
 assert(tape.states[2]?.unknown&&tape.states[3]?.unknown,'never carry an ambiguous archive price forward');
 assert.equal(tape.states[4],null);
}
{
 const tape=[[34200,10],[34201,10.1],[34202,9.8],[34203,10.1]];
 const {events,states}=scan({},1,{},tape);
 assert.equal(events[0].time,'09:30:02');assert.equal(states[1],null);
 const live=scan({frames3:[10,10.1],alertSamples:[['09:30:01',10.1],['09:30:02',9.8]]},1);
 assert.deepEqual(live.events,events);
 const prior=scan({alertSamples:[['09:25:00',11],['09:30:00',10],['09:30:03',9.95]]},1);
 assert.equal(prior.events.length,0)
}
{
 for(const [text,n] of [['20%',20],['１０．５％',10.5],['2成',20],['两成半',25],['半成仓',5],['十成',100],['1.5成',15],['0%',0]]){
   assert.equal(PositionRisk.size(text),n)
 }
 assert.equal(PositionRisk.size('仓位： 20 %'),20);
 assert.equal(PositionRisk.size('半仓'),50);
 assert.equal(PositionRisk.size('两成仓位'),20);
 for(const text of ['','待填','30','0.3','1 5%','5-15%','一成或两成','约三成','超 20%','102%','11成','-3%','1.5成半']){
   assert.equal(PositionRisk.size(text),null)
 }
 const held=(code,positionSize,theme)=>[code,{code,positionSize,theme,planLabel:'持仓及交易计划'}];
 const plans=new Map([held('a','两成','主线'),held('b','10%','主线、机器人'),held('c','待填','机器人'),
    held('d','15%','待定'),['e',{code:'e',positionSize:'50%',theme:'主线'}]]);
 const membership=new Map([['a',['主线','主线','次线']],['b',['次线']],['e',['主线']]]);
 const x=PositionRisk.exposure(plans,membership);
 assert.deepEqual(x.groups.filter(g=>g.active).map(g=>g.theme),['主线','次线']);
 assert.deepEqual(x.groups[0].codes,['a','b']);
 assert.deepEqual(x.unknown,['c']);assert.deepEqual(x.unlinked,['d']);
 assert.equal(x.total,45);assert.equal(x.known,3);assert.equal(x.count,4);
 assert.equal(PositionRisk.exposure(plans,membership,{cap:31}).groups.filter(g=>g.active).length,0);
 assert.equal(PositionRisk.exposure(plans,membership,{cap:5}).groups.filter(g=>g.active).length,2,'single positions excluded');
 const excessive=PositionRisk.exposure(new Map([held('a','80%','主线'),held('b','30%','主线')]),membership);
 assert(excessive.invalid);assert(!excessive.groups.some(g=>g.active))
}
console.log('Position drawdown timing, gaps, tape, recovery, exposure parsing, membership and dedup passed.');
