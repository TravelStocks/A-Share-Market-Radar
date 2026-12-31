const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=files=>files.map(file=>fs.readFileSync(path.join(__dirname,file+'.js'),'utf8')).join('\n');
const {Model,Ten,Three,Relay,HotRisk,Velocity}=new Function(source(['model','relay','velocity','hot-risk'])+
 ';return {Model,Ten,Three,Relay,HotRisk,Velocity}')();
const day='2026-12-30',title='测试组';
const stocks=Array.from({length:30},(_,i)=>({code:String(600100+i),name:'样本'+i,rank:i+1,role:i?'跟随':'核心'}));
const [leader,a,b]=stocks;
const session=(asof,lines)=>({day,stamp:asof.slice(0,5),asof,lines,up:[],down:[],yest:[]});
const h=t=>Three.hms(34200+t);
function frames(points,grid=Three){
 const prices=[],delays=[];
 for(const [t,p] of points){
   const i=grid.index(h(t),true);
   prices[i]=p;delays[i]=grid.at(i)-34200-t
 }
 return grid===Three?{frames3:prices,delays3:delays}:{frames:prices,delays}
}
test('15. Two-poll freshness uses the actual partial-cell cutoff',()=>{
 for(const clock of [Three,Ten]){
   const lines=Object.fromEntries(stocks.map(({code},i)=>[code,{base:10,...frames([[0,10],[1,i<6?9.4:10]])}]));
   const at=t=>{
     const m=clock.compile(session(h(t),lines),false,false,null,[{title,stocks}]);
     return HotRisk.compile(m,clock,stocks).states[m.end]
   };
   if(clock===Three){
     assert.equal(at(7).n,30);
     assert(at(7).collective);
     assert.equal(at(8).n,0);
     assert(at(8).pending);
   }else{
     for(const r of Object.values(lines))Object.assign(r,frames([[0,10],[9,9.4]]));
     assert.equal(at(15).n,30);
     assert.equal(at(16).n,0)
   }
 }
});
test('16. A prior timed floor does not sound again after an intrabucket release',async()=>{
 for(const clock of ['Three','Ten','Model']){
   const line={base:10,down:9,p:[10],alertSamples:[]},s=session(h(0),{[leader.code]:line});
   const env={s,TRADE_TAPE:null,$:()=>({hidden:true,classList:{toggle(){}}}),set(){},icon(){},sign(){},pct(){},
     Sentiment:{draw(){}},setTimeout(){},clearTimeout(){},refreshWatched(){},rebuild(){},
     historical:null,seek:null,max:0,top:0,HotSource:{valid:()=>false,load:async()=>({day,asof:'09:15:00',stocks})}};
   const hot=vm.runInNewContext(source(['model','hot-risk','hot-core'])+
     '\nconst timeline='+clock+',times=timeline.times,timeLabel=i=>times[i];Model.clock=()=>({day:s.day,hm:s.stamp,time:s.asof});HotCore',env);
   hot.sync();await Promise.resolve();await Promise.resolve();
   const at=(t,price)=>{
     s.asof=h(t);line.tick={time:h(t),i:0,price};line.alertSamples.push([h(t),price]);
     env.max=env.top=clock==='Model'?0:Math.ceil(t/(clock==='Ten'?10:3));
     hot.compile();return Array.from(hot.live(),e=>[e.kind,e.time])
   };
   assert.deepEqual(at(0,10),[]);
   s.down=[{...leader,limit:9,observed:h(1),liveState:true}];
   assert.deepEqual(at(1,9),[['跌停',h(1)]]);
   s.down[0].liveState=false;
   assert.deepEqual(at(2,9.2),[]);
   assert.deepEqual(at(2,9.2),[],clock+' repeat');
   s.down[0].liveState=true;
   assert.deepEqual(at(3,9),[['再跌停',h(3)]]);
   assert.deepEqual(at(3,9),[]);
 }
});
function group(at,changes,extras={},offset=0){
 const rows=stocks.slice(0,3),lines={};
 for(const [j,r] of rows.entries()){
   const points=[];
   for(let t=0;t<=at;t+=3){
     const p=changes(j,t);
     if(p)points.push([offset+t,p])
   }
   lines[r.code]={base:10,...frames(points),recentEdges:extras[j]?.map(([t,p])=>[h(offset+t),p])}
 }
 const m=Three.compile(session(h(offset+at),lines),false,false,null,[{title,stocks:rows}]);
 return Relay.compile(m,Three,new Map())
}
test('17. Leader quote counts share the actual three-second clock used for diffusion',()=>{
 const lines={[leader.code]:{base:10,...frames([[0,10],[12,10],[16,10.1]])}};
 for(const clock of [Three,Ten,Model])for(const t of [16,18,19,20,21]){
   const m=Three.compile(session(h(t),lines),false,false,null,[{title,stocks:[leader]}]);
   const end=clock.index(m.latest,true);
   const flow=Relay.compile(m,clock,new Map(),end);
   assert.equal(flow.quoted(title,end),t<=19?1:0);
   assert.equal(!!flow.state(title,end),t<=19);
   if(clock===Three&&t>18)assert.equal(flow.quoted(title,6),1)
 }
 const tape={day,stocks:{[leader.code]:[[34200,10]]}};
 const m=Three.compile(session(h(21),lines),false,false,tape,[{title,stocks:[leader]}]);
 assert.equal(Relay.compile(m,Three,new Map()).quoted(title,m.end),1)
});
test('18. Same-cell reversal compares the core with its actual preceding observation',()=>{
 for(const dir of [-1,1]){
   const path=(j,t)=>j||t<12?10:10+dir*(t===12?.15:.1);
   const run=group(15,path,{0:[[14,10]]});
   assert.deepEqual(run.events.map(e=>e.time),[h(15)]);
   assert.deepEqual(group(14,path,{0:[[14,10]]}).events,[]);
   assert.deepEqual(group(15,path,{0:[[14,10+dir*.12]]}).events,[])
 }
});
test('18. A delayed release does not move the original trigger or backdate peers',()=>{
 for(const offset of [0,1785])for(const released of [9.2,9.6]){
   // At 09:30:16 / 10:00:01 the leader hits its floor. At +1s it
   // releases, at +2s only peers print, at +5s the correction is loaded.
   const changes=(j,t)=>t<18?10:j?9.95:t===18?null:released;
   const extra={0:[[16,9],[17,released]]};
   const stamps=r=>r.events.map(e=>[e.kind,e.time]);
   const first=[['核心急跌',h(offset+16)]];
   const through=released===9.2?[...first,['跟跌扩散',h(offset+18)]]:first;
   assert.deepEqual(stamps(group(15,changes,extra,offset)),[]);
   for(const t of [16,17])assert.deepEqual(stamps(group(t,changes,extra,offset)),first);
   for(const t of [18,21]){
     const r=group(t,changes,extra,offset);
     assert.deepEqual(stamps(r),through);
     if(r.events[1])assert.equal(r.events[1].age,2)
   }
 }
 const lines=Object.fromEntries(stocks.slice(0,3).map((r,j)=>[r.code,
   {base:10,...frames([[7185,10],[7197,10],[7200,j?10:9],[12600,j?9.95:9]])}]));
 const m=Three.compile(session('13:00:00',lines),false,false,null,[{title,stocks:stocks.slice(0,3)}]);
 const r=Relay.compile(m,Three,new Map());
 assert.deepEqual(r.events.map(e=>e.time),['11:30:00']);
 assert.equal(r.state(title,Three.mid+1),undefined)
});
test('19. A hidden pre-list move does not consume the first eligible speed warning',()=>{
 const line=frames([[0,10],[9,9.88],[18,9.74]]);
 const s=session(h(18),{[leader.code]:line});
 const row={...leader,base:10,first:0,j:3},ranked=[{...leader,captured:h(10)}];
 for(const clock of [Three,Ten,Model]){
   const market={end:clock.index(s.asof,true),latest:s.asof,byCode:new Map([[leader.code,row]])};
   const run=(sets=[],plans=new Map())=>Velocity.compile(sets,market,s,clock,plans,ranked,()=>row).events;
   assert.deepEqual(run().map(e=>[e.time,e.hot]),[[h(18),true]]);
   assert.deepEqual(run([[row]]).map(e=>[e.time,e.inTheme,!!e.hot]),[[h(9),true,false]]);
   assert.deepEqual(run([],new Map([[leader.code,{planLabel:'持仓'}]])).map(e=>[e.time,e.planLabel,!!e.hot]),[[h(9),'持仓',false]]);
   assert.deepEqual(run().map(e=>e.time),[h(18)])
 }
});
test('20. A later quote in the same cell cannot erase an earlier, timed speed reversal',()=>{
 for(const clock of [Three,Ten,Model]){
   const scan=(line,t=12)=>Velocity.scan({...leader,base:10},line,clock,clock.index(h(t),true),h(t));
   const base=[[0,10],[3,10],[6,10],[9,10]];
   for(const line of [
     {...frames([[10,9.8]],Ten),...frames([...base,[12,10]])},
     {...frames([...base,[10,9.8]]),tick:{time:h(12),price:10}}
   ]){
     assert.deepEqual(scan(line).events.map(e=>[e.time,e.kind]),[[h(10),'快速下杀']]);
     assert.equal(scan(line).rates[clock.index(h(12),true)].t,34212);
     assert.deepEqual(scan(line,10).events.map(e=>e.time),[h(10)])
   }
   const conflict={...frames([...base,[10,9.8]]),...frames([[10,10]],Ten)};
   assert.deepEqual(scan(conflict).events,[])
 }
});
test('21. Downside diffusion latency uses the triggering peer, excluding unrelated quotes',()=>{
 const s={day},origin=Date.parse(day+'T09:30:21+08:00'),shared=stocks.slice(0,4);
 const env={s,theme:title,historical:null,seek:null,performance,window:{addEventListener(){}},Date:class extends Date{static now(){return origin+4000}},
   document:{hidden:true,addEventListener(){}},$:()=>({}),setTimeout(){},clearTimeout(){},
   PlanMonitor:{guarded:new Map()},Relay:{isCore:()=>true}};
 const fast=vm.runInNewContext(source(['model','fast-risk'])+'\nFastRisk',env);
 fast.configure([{title,stocks:shared}],[]);
 for(const [i,row] of shared.entries())fast.sample(s,row.code,{time:h(i===0?18:21),prev:10,price:10,down:9},null,origin+i*1000);
 fast.announced([{c:leader.code,name:leader.name,kind:'跟跌扩散',time:h(21),theme:title,type:'relay',
   followers:[{code:a.code,time:h(21)},{code:b.code,time:h(18)}]}]);
 assert.equal(fast.stats().rows.at(-1).input,1000)
});
