const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Three,Ten,Model,Relay}=new Function(['model','relay'].map(name=>
 fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')).join('\n')+';return {Three,Ten,Model,Relay}')();
const day='2026-12-22',title='测试',plans=new Map();
const roster=Array.from({length:8},(_,i)=>({code:'60000'+i,name:'标的'+i,role:i?'跟随':'中军'}));
function build(prices,{offset=0,end=32,stocks=roster.slice(0,4),delay=0,extra={}}={}){
 const lines={};
 for(const [j,r] of stocks.entries()){
   const frames3=[],delays3=[];
   for(let i=0;i<=end;i++){
     frames3[offset+i]=prices(j,i);
     delays3[offset+i]=i+offset?(typeof delay==='function'?delay(j,i):delay):0
   }
   lines[r.code]={base:10,frames3,delays3,extra3:extra[j]}
 }
 const s={day,stamp:Three.times[offset+end].slice(0,5),asof:Three.times[offset+end],up:[],down:[],yest:[],lines};
 return Three.compile(s,false,false,null,[{title,stocks}])
}
const scan=m=>Relay.compile(m,Three,plans);
const kinds=m=>scan(m).events.map(e=>e.kind);
const swing=(j,i)=>!j?i<5?10:9.92:j<3&&i>=5+j?9.96:10;
{
 const m=build(swing),x=scan(m);
 assert.deepEqual(kinds(m),['核心急跌','跟跌扩散']);
 assert.equal(x.state(title,4),undefined);
 assert.equal(x.state(title,5).followers.length,0);
 assert.equal(x.state(title,6).followers.length,1);
 assert.equal(x.state(title,7).spread,true);
 assert.equal(x.state(title,26),undefined);
 assert.equal(x.events[1].age,6);
 assert.deepEqual(x.events[1].followers.map(r=>r.name),['标的1','标的2']);
 for(const clock of [Three,Ten,Model]){
   const r=Relay.compile(m,clock,plans,clock.index(m.latest,true));
   assert.deepEqual(r.events.map(e=>e.time),['09:30:15','09:30:21']);
   assert.deepEqual(r.events.map(e=>e.i),r.events.map(e=>clock.index(e.time,true)))
 }
 // Prefixes are identical to historical playback. Future prices cannot
 // change earlier alerts and filtering the current group cannot import peers.
 for(let end=0;end<=8;end++)assert.deepEqual(scan(build(swing,{end})).events,x.events.filter(e=>e.i<=end));
 assert.deepEqual(kinds(build((j,i)=>20-swing(j,i))),['核心急涨','跟涨扩散']);
 assert.deepEqual(kinds(build(swing,{stocks:roster})),['核心急跌'],'8 names require 3 followers');
 assert.deepEqual(kinds(build(swing,{offset:Three.mid-3})),[],'lunch');
 assert.deepEqual(kinds(build((j,i)=>!j&&i>5?9.97:swing(j,i))),['核心急跌'],'retracement');
 assert.deepEqual(kinds(build((j,i)=>j===1&&i>=5?i<6?9.95:9.90:swing(j,i))),['核心急跌'],'peer already moved');
 assert.deepEqual(kinds(build((j,i)=>j===2&&i<26?10:swing(j,i))),['核心急跌'],'after 60 seconds');
 assert.deepEqual(kinds(build((j,i)=>j===2&&i<=5?null:swing(j,i))),['核心急跌'],'missing baseline');
 assert.deepEqual(kinds(build((j,i)=>j===1&&i>=7?10:swing(j,i))),['核心急跌'],'followers must overlap');
 assert.deepEqual(kinds(build((j,i)=>!j&&i>5?null:swing(j,i))),['核心急跌'],'no stale follow-up');
 assert.deepEqual(kinds(build((j,i)=>j===0&&i===5?9.91:i>=6&&j===0?10.1:10)),['核心急跌','核心急涨']);
 assert.equal(scan(build(swing,{delay:2})).events[0].time,'09:30:13');
 const retreat=(j,i)=>i<5?10:!j?i<6?10.1:10.3:i<6?10:i<7?10.3:10.05;
 const faded=scan(build(retreat));
 assert.equal(faded.state(title,6).spread,true);
 assert.equal(faded.state(title,7).spread,false,'followers lost more than half their gains');
 const interrupted=(j,i)=>j&&i>=7?10.1:!j&&i===7?10.1:j?10:retreat(j,i);
 const resumed=scan(build(interrupted));
 assert.equal(resumed.state(title,7),undefined);
 assert.equal(resumed.events[1].time,'09:30:24','resume only when the lead regains half of the new peak');
 assert.equal(resumed.state(title,11).firstAge,9);
 for(const delay of [0,1,2]){
   const final=(j,i)=>j&&i<25?10:swing(j,i);
   const r=scan(build(final,{delay}));
   assert.equal(r.events[1].age,60);
   assert.equal(r.events[1].time,Three.hms(34275-delay));
   assert.equal(r.state(title,25).age,60);
   assert.equal(r.state(title,26),undefined);
   const late=build(final,{delay});
   for(const row of late.groups.get(title)[3].slice(1))row.bucket[25]=34276-delay;
   assert(!kinds(late).includes('跟跌扩散'),'quotes beyond second 60 must not complete the spread')
 }
 assert(Relay.isCore({role:'高度'},plans));
 assert(!Relay.isCore({role:'旧核心'},plans));
 assert(!Relay.isCore({role:'龙头',core:false},plans));
 assert(Relay.isCore({role:'手动添加',core:true},plans));
 assert(!Relay.isCore(roster[1],new Map([[roster[1].code,{heldOnly:true}]])));
}
{
 // Losing the leader's quote prevents a spread, but it cannot erase a
 // follower's intervening high. A recovery to exactly half counts again.
 for(const lag of [0,1,2]){
   const delay=(j,i)=>!j&&i===6?lag:0;
   const price=(j,i)=>i<5?10:!j?i===7?null:10.12:j===1?
     i===7?10.30:i===8?10.05:i>8?10.15:10:j===2&&i>=8?10.06:10;
   const full=scan(build(price,{delay,end:9}));
   assert.equal(full.state(title,8).spread,false);
   assert.equal(full.events[1].time,'09:30:27');
   assert.deepEqual(scan(build(price,{delay,end:8})).events,full.events.slice(0,1));
   const extra={1:[['09:30:20',10.30]]};
   const fast=scan(build((j,i)=>j===1&&i===7?10.05:price(j,i),{delay,extra,end:9}));
   assert.equal(fast.events[1].time,'09:30:27')
 }
}
{
 // At :21 the other follower joins. A missing :21 quote on the first
 // follower or the leader can stand in only up to three actual seconds.
 for(const dir of [-1,1])for(const absent of [0,1])for(const lag of [0,1,2]){
   const price=(j,i)=>j===absent&&i===7?null:i<5+j?10:10+dir*(j ? .05 : .12);
   const delay=(j,i)=>j===absent&&i===6?lag:0;
   const before=scan(build(price,{delay,end:7}));
   assert.equal(!!before.state(title,7)?.spread,!lag);
   assert.equal(before.events.length,lag?1:2);
   const full=scan(build(price,{delay,end:10}));
   assert.deepEqual(full.events.map(e=>e.kind),dir>0?['核心急涨','跟涨扩散']:['核心急跌','跟跌扩散']);
   assert.equal(full.events[1].time,lag?'09:30:24':'09:30:21');
   assert.equal(full.events[1].age,lag?9:6);
   assert.deepEqual(before.events,full.events.filter(e=>e.i<=7))
 }
}
{
 const stocks=roster.slice(0,3),lines=Object.fromEntries(stocks.map(r=>[r.code,{base:10,p:Array.from({length:11},(_,i)=>10-.02*i)}]));
 const s={day,stamp:'09:40',up:[],down:[],yest:[],lines};
 for(const clock of [Three,Ten,Model]){
   const m=clock.compile(s,false,false,null,[{title,stocks}]),group=m.groups.get(title)[3];
   assert.deepEqual(clock.stat(group,m.end).events.map(e=>e.kind),['同步回落']);
   if(clock===Three)assert.deepEqual(kinds(m),[])
 }
 const rows=deltas=>deltas.map((d,i)=>({code:i,j:3,first:0,v:[0,0,0,0,0,d]}));
 assert.equal(Model.breadth(rows([-.1,-.1,-2,null,null,null,null,null]),5,5).insufficient,true);
 assert.equal(Model.breadth(rows([-.1,-.1,-2]),5,5).flag,'');
 assert.equal(Model.breadth(rows([.1,.1,2]),5,5).same.dominant,true);
 const half=Model.pct(32.16,32);
 assert.equal(Model.breadth(rows([half,half,half]),5,5).flag,'同步走强');
 assert.equal(Model.breadth(rows([-half,-half,-half]),5,5).flag,'同步回落');
 s.yest=stocks;
 for(const l of Object.values(lines))l.p=[10.1,10.1,10.1,9.9,9.9,9.9];
 const m=Three.compile(s,false,false,null,[{title,stocks}]),sets=m.groups.get(title);
 const events=Three.signals(sets,sets.map(rows=>Three.stat(rows,m.end)),m.end);
 assert.equal(events.find(e=>e.kind==='溢价转负').time,'09:34:00')
}
console.log('Core timing, reversal, lag, freshness, expiry, replay, roles, sampling gaps and breadth passed.');
