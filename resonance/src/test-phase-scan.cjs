const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const lib=['model','relay','cycle','theme-risk','phase-scan'].map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n');
const {Three,Ten,Model,Relay,Cycle,ThemeRisk,PhaseScan}=new Function(lib+
  ';return {Three,Ten,Model,Relay,Cycle,ThemeRisk,PhaseScan}')();
const title='华为算力',day='2026-12-22';
const trio=[['000158','常山北明'],['002261','拓维信息'],['600410','华胜天成']]
 .map(([code,name])=>({code,name,priority:'leader'}));
const others=Array.from({length:4},(_,j)=>({code:String(601120+j),name:'后排'+j,role:'后排'}));
const group=trio.concat(others);
const kinds=x=>x.events.map(e=>e.kind);
function evaluate(s,stocks,{tape,clock=Three,lock=false,prior=false,pressure,alter,currentQuote}={}){
 const m=Three.compile(s,false,false,tape,[{title,stocks}]);
 const end=clock.index(m.latest,true),f=Relay.compile(m,clock,new Map(),end);
 const cycle=Cycle.compile(m,s,f,clock,end),theme=ThemeRisk.compile(m,f);
 if(pressure)theme.groups.get(title).states=Array.from({length:m.end+1},(_,i)=>
   typeof pressure==='function'?pressure(i):[{kind:pressure}]);
 if(alter)cycle.groups.get(title).states.forEach(alter);
 const result=PhaseScan.compile(m,f,cycle,theme,{
   locked:(name,i)=>name===title&&(typeof lock==='function'?lock(i):lock),
   currentQuote,
   priorSplit:name=>name===title&&prior
 });
 return {events:result.events,states:result.groups.get(title).states,cycle:cycle.events,lagging:result.groups.get(title).lagging,lastStart:result.groups.get(title).lastStart}
}
// The clock can alternate between cells even with no dropped HTTP batches.
// Build from observed times up to the cutoff, never from later snapshots.
function alternating(move,stop=45,{collisions=true,skip=()=>false}={}){
 const lines={};
 for(const [j,r] of trio.entries()){
   const line=lines[r.code]={frames3:[],delays3:[],extra3:[],base:10,up:11,down:9};
   for(let t=0;t<=stop;t++){
     if(t&&!(j===1?[1,3]:[4,0]).includes(t%6)||skip(j,t))continue;
     const i=Math.ceil(t/3);
     if(collisions&&line.frames3[i])line.extra3.push([Three.hms(34200+3*i-line.delays3[i]),line.frames3[i]]);
     line.frames3[i]=move(j,t);line.delays3[i]=3*i-t
   }
 }
 return evaluate({day,asof:Three.hms(34200+stop),stamp:'09:30',up:[],yest:[],down:[],lines},trio,{prior:true})
}
{
 const opposed=(j,t)=>t<30?10:[10.12,9.88,10][j];
 assert.deepEqual(kinds(alternating(opposed,30)),[]);
 const first=alternating(opposed,31);
 assert.deepEqual(kinds(first),['题材分歧']);
 assert.equal(first.events[0].time,'09:30:31');
 for(const collisions of [true,false])assert.deepEqual(kinds(alternating(opposed,45,{collisions})),['题材分歧']);
 const halt=(j,t)=>j===2&&t>24;
 assert.deepEqual(kinds(alternating(opposed,45,{skip:halt})),[],'do not count a stalled third core');
 const rally=(j,t)=>t<30?10:10.12;
 assert.deepEqual(kinds(alternating(rally,45,{collisions:false})),[],'a chart carry alone cannot prove an impulse');
 assert.deepEqual(kinds(alternating(rally,45,{skip:halt})),[]);
 const wave=alternating(rally,48);
 assert.deepEqual(kinds(wave),['回流启动','强回流']);
 assert(Three.toSec(wave.events[1].time)>=34240,'nine real seconds from the last starter');
 const sell=(j,t)=>t<30?10:[9,9.4,9.3][j];
 assert(alternating(sell,31).cycle.some(e=>e.kind==='集体退潮'&&e.time==='09:30:31'));
 assert(!alternating(sell,45,{skip:halt}).cycle.some(e=>e.kind==='集体退潮'));
}
// Synthetic ticks exercise the detector, not claims about a past session.
function sample(price,{stocks=trio,end=24,start=0,delay=0,minute=false,extra={},...opts}={}){
 const lines={};
 for(const [j,r] of stocks.entries()){
   const frames3=[],delays3=[],p=[];
   for(let i=0;i<=end;i++){
     const v=price(j,i);
     if(minute){if(i%20===0)p[i/20]=v;continue}
     frames3[start+i]=v;
     delays3[start+i]=i?typeof delay==='function'?delay(j,i):delay:0
   }
   lines[r.code]={frames3,delays3,base:10,up:11,down:9,p,extra3:extra[j]}
 }
 const asof=Three.hms(Three.at(start+end)-(typeof delay==='number'?delay:0));
 return evaluate({day,asof,stamp:asof.slice(0,5),up:[],yest:[],down:[],lines},stocks,opts)
}
{
 // An unrelated market tick can advance the global slot first. Only a
 // complete set of original quotes may keep the previous start visible.
 const price=(j,i)=>i<5?10:i===5?10.12:null;
 const live={end:6,prior:true,currentQuote:()=>true};
 const visible=sample(price,live);
 assert.equal(visible.lastStart?.since,'09:30:15');
 assert.equal(visible.states[6],undefined);
 assert.deepEqual(kinds(visible),['回流启动']);
 for(const change of [{currentQuote:undefined},{currentQuote:r=>r.code!=='002261'},{end:7},
   {lock:i=>i===6},{pressure:i=>i===6?[{kind:'疑似分流'}]:[]}]){
   assert.equal(sample(price,{...live,...change}).lastStart,undefined);
 }
 assert.equal(sample((j,i)=>!j&&i===6?9:price(j,i),live).lastStart,undefined);
 assert.equal(sample((j,i)=>i<5?10:i<=8?10.12:null,{...live,end:9}).lastStart,undefined);
}
{
 // A low quote taken just before the 60s window can mask a loss.
 // Test against the other stocks at the actual peak, including limits
 // on the retreat, the opposing move and the common evidence.
 const run=({peak=10.20,last=10.11,after=10.04,hole=false,opp=10.10,rebound=false}={})=>
   sample((j,i)=>!j?(i<6?10:i===6?after:i<12?10.05:i===12?10.12:i===13?peak:rebound&&i===16?10.10:i<25?10.15:last):
     (hole&&i===12?null:i<25?10:j===1?opp:10.05),{end:25,delay:(j,i)=>!j&&i<25?1:0});
 const x=run();
 assert.deepEqual(kinds(x),['题材分歧']);
 assert.match(x.events[0].reason,/较 09:30:38 拓维信息 \+1\.00%、常山北明 -0\.88%/);
 for(const cfg of [{peak:10.19},{last:10.12},{after:10.02},{hole:true},{opp:10.07},{rebound:true}])
   assert(!kinds(run(cfg)).includes('题材分歧'),JSON.stringify(cfg));
}
{
 // A different stock may move the clock forward one cell first.
 // Ask only for the original deciding close, and never infer its price.
 for(const missing of [true,false])for(const shift of [1,2])for(const end of [6,7,8]){
   const price=(j,i)=>{
     if(i<5)return 10;
     if(j<3)return 10.12;
     if(i===5)return 10.05;
     if(j===3)return 9.90;
     if(j===4)return i===6?9.97:missing?null:10.05;
     return 10.05
   };
   const result=sample(price,{stocks:group,end,prior:true,delay:(j,i)=>i===6&&j===4?shift:0});
   const pending=end===6||end===7&&missing;
   assert.deepEqual(result.lagging,pending?[{code:'601121',through:'09:30:18',align:true,follower:true}]:[]);
   assert.deepEqual(kinds(result),['回流启动'])
 }
}
{
 // Recovery across a 39 s interval. The shorter standard window
 // misses the early steps. Its longer neighbour begins inside a veto.
 const prices=(j,i)=>i<=7?10:10+[.09,.06,.05][j]*(i-7)/13;
 const run=(veto,price=prices,opt={})=>sample(price,{end:20,prior:true,
   pressure:i=>i<=6?[{kind:'疑似分流',...veto}]:null,...opt});
 const resume=run({});
 assert.deepEqual(kinds(resume),['回流启动']);
 assert.match(resume.events[0].reason,/分流缓解后核心同步走强 · 较 09:30:21/);
 assert.deepEqual(kinds(run({unknown:true})),[]);
 assert.deepEqual(kinds(run({},prices,{lock:true})),[]);
 assert.deepEqual(kinds(run({},prices,{pressure:'疑似分流'})),[]);
 assert.deepEqual(kinds(run({},prices,{pressure:i=>i<=6?[{kind:'退潮加速'}]:null})),[]);
 assert.deepEqual(kinds(run({},(j,i)=>j===2&&i===7?null:prices(j,i))),[]);
 assert.deepEqual(kinds(run({},(j,i)=>j===2?10:prices(j,i))),[]);
 assert.deepEqual(kinds(run({},(j,i)=>i<6?10:10.12)),[],'do not count a move inside the veto');
}
{
 const surge=(j,i)=>i<6?10:[10.14,10.11,10.09][j];
 const x=sample(surge);
 assert.deepEqual(kinds(x),['题材启动']);
 assert.equal(x.events[0].time,'09:30:18');
 assert.deepEqual(x.events[0].leaders.map(r=>r.name),trio.map(r=>r.name));
 assert.match(x.events[0].reason,/三核心共振，后排未覆盖/);
 assert.deepEqual(kinds(sample((j,i)=>j===2?null:surge(j,i))),[]);
 assert.deepEqual(kinds(sample((j,i)=>j===2?10:surge(j,i))),[]);
 assert.deepEqual(kinds(sample((j,i)=>j===0?surge(j,i):10)),[]);
 assert.deepEqual(kinds(sample(surge,{minute:true,end:80})),[]);
 const reversed=sample((j,i)=>surge(2-j,i));
 assert.equal(reversed.events[0].focus,trio[2].code);
 const renamed=trio.map((r,j)=>({...r,name:'变更'+j,code:String(604300+j)}));
 assert.deepEqual(sample(surge,{stocks:renamed}).events[0].leaders.map(r=>r.name),renamed.map(r=>r.name));
 assert.deepEqual(kinds(sample(surge,{stocks:trio.map(r=>({...r,core:false}))})),[]);
}
{
 const gap=j=>[10.2,10.18,10.15][j];
 assert.deepEqual(kinds(sample(gap)),['题材启动'],'a gap alone is not a return');
 const x=sample(gap,{prior:true});
 assert.deepEqual(kinds(x),['回流启动','强回流']);
 assert.deepEqual(x.events.map(e=>e.time),['09:30:00','09:30:09']);
 assert.match(x.events[0].reason,/前日分歧/);
 for(const i of [0,1,2])assert(x.states[i].reason.startsWith('广度守稳 '+i*3+'/9 秒'));
 assert.match(x.states[3].reason,/广度持续 9 秒/);
 const weak=sample((j,i)=>i<5?10:j===0?10.12:10.07,{prior:true});
 assert.match(weak.states[5].reason,/急涨核心 1 只，需 2 只/);
 const modest=sample((j,i)=>i<5?10:10.09,{prior:true});
 assert.match(modest.states[5].reason,/领涨幅度不足 1%/);
 assert.deepEqual(kinds(sample((j,i)=>i===2&&j===2?null:gap(j),{prior:true})),['回流启动']);
 const failed=sample((j,i)=>i<2?gap(j):10,{prior:true});
 assert.deepEqual(kinds(failed),['回流启动','核心回落']);
 assert.match(failed.events[1].reason,/3\/3 只核心回落/);
 assert.deepEqual(kinds(sample(gap,{prior:true,lock:true})),[]);
}
{
 // All three traded at :16. A second quote at :18 must not postpone
 // the start of a clean hold, but it can invalidate it.
 const price=(j,i)=>i<6?10:10.12;
 const run=(extra,opts={})=>sample(price,{prior:true,delay:(j,i)=>i===6?0:2,end:11,extra,...opts});
 const early=trio.map(()=>[['09:30:16',10.12]]);
 const x=run(early);
 assert.equal(x.states[6].qualifyingAt,34216);
 assert.match(x.states[6].reason,/广度守稳 2\/9 秒/);
 assert.deepEqual(x.events.map(e=>[e.kind,e.time]),[['回流启动','09:30:18'],['强回流','09:30:25']]);
 for(const clock of [Model,Ten])assert.deepEqual(run(early,{clock}).events,x.events);
 for(const end of [6,7,8,9])assert.deepEqual(run(early,{end}).events,x.events.filter(e=>e.i<=end));
 // Even with all three leaders present, a later follower sets the
 // evidence time for the full group. Confirm on its first eligible tick.
 const stagger=group.map((r,j)=>[[j===6?'09:30:17':'09:30:16',10.12]]);
 const rear=run(stagger,{stocks:group,delay:(j,i)=>i<6?2:i===6?0:1});
 assert.equal(rear.states[6].qualifyingAt,34217);
 assert.equal(rear.events[1].time,'09:30:26');
 for(const extra of [[],early.slice(0,2),early.map(list=>[...list,['09:30:17',10.09]])]){
   const later=run(extra);
   assert.equal(later.states[6].qualifyingAt,34218);
   assert.equal(later.events[1].time,'09:30:28')
 }
 assert.deepEqual(kinds(run(early,{lock:i=>i===6})),[]);
 assert.deepEqual(kinds(run(early,{lock:i=>i===9})),['回流启动']);
}
{
 const turnaround=(j,i)=>i<2?9.83:[10.15,10.12,10.08][j];
 const x=sample(turnaround);
 assert.deepEqual(kinds(x),['回流启动','强回流']);
 assert.equal(x.events[0].time,'09:30:06');
 assert.deepEqual(kinds(sample((j,i)=>i<2?9.7:9.85)),['水下修复'],'a bounce still below water cannot confirm');
 const crossing=sample((j,i)=>i<2?9.7:i<6?9.85:10.12);
 assert.deepEqual(kinds(crossing),['水下修复','回流启动','强回流']);
 assert.deepEqual(crossing.events.map(e=>e.time),['09:30:06','09:30:18','09:30:27']);
 for(const positive of [1,2]){
   const broad=sample((j,i)=>i<2?9.7:j<positive?10.04:9.85);
   assert.equal(kinds(broad).includes('强回流'),positive===2);
   if(positive===1)assert.match(broad.states[3].reason,/仅 1\/3 只高于昨收/);
 }
 for(const clock of [Model,Ten])assert.deepEqual(sample(turnaround,{clock}).events,x.events);
 for(const end of [0,1,2,3,4,5,6,10,23]){
   const prefix=sample(turnaround,{end});
   assert.deepEqual(prefix.events,x.events.filter(e=>e.i<=end),'no future confirmation '+end);
   assert.deepEqual(prefix.states[end],x.states[end])
 }
 for(const pressure of ['疑似假修复','疑似分流','孤立拉升','退潮加速'])
   assert.deepEqual(kinds(sample(turnaround,{pressure})),[]);
 for(const alter of [a=>a.level=1,a=>a.level=2,a=>a.quality.warning=true,a=>a.quality.allBroken=true,
   a=>a.quality.unknown=[{}],a=>a.checks[0].risk=true])
   assert.deepEqual(kinds(sample(turnaround,{alter})),[]);
 assert.deepEqual(kinds(sample(turnaround,{lock:i=>i>=3})),['回流启动']);
 assert.deepEqual(kinds(sample((j,i)=>i===2&&j===0?null:turnaround(j,i),{end:2})),[]);
}
{
 const surge=(j,i)=>i<5?9.7:10.12;
 const phases=[0,1,2];
 for(const a of phases)for(const b of phases)for(const c of phases){
   const delays=[a,b,c],delay=j=>delays[j];
   const x=sample(surge,{delay,end:10});
   const at=Three.at(5)-Math.min(...delays);
   assert.deepEqual(kinds(x),['回流启动','强回流']);
   assert.equal(Three.toSec(x.events[0].time),at);
   assert.equal(x.events[1].i,a===b&&b===c?8:9,'count the hold from the last starter to the earliest confirmation');
 }
 for(const delay of [0,(j,i)=>i===6?2:0,(j,i)=>i===4?2:0]){
   const hole=sample((j,i)=>i===5&&j===0?null:surge(j,i),{delay});
   assert.deepEqual(kinds(hole),[],'a missing cell cannot establish a shared impulse even with clock jitter');
 }
 const jitter=sample(surge,{delay:(j,i)=>(i+j)%2*2});
 assert.deepEqual(kinds(jitter),['回流启动','强回流'],'adjacent cells up to 5s apart are valid');
 const veto=i=>[{lock:k=>k===i},{pressure:k=>k===i?[{kind:'退潮加速'}]:null},
   {alter:(a,k)=>{if(k===i)a.quality={...a.quality,warning:true}}},{alter:(a,k)=>{if(k===i)a.level=2}}];
 for(const opts of veto(5))assert.deepEqual(kinds(sample(surge,opts)),[],'no delayed replay of a vetoed move');
 for(const opts of veto(8))assert.deepEqual(kinds(sample(surge,opts)),['回流启动'],'veto beats confirmation');
 for(const opts of veto(9)){
   const x=sample(surge,opts);
   assert.equal(x.states[8].kind,'强回流');
   assert(!x.states[9]&&!x.states[10],'risk immediately cancels the active strong return');
 }
 const fresh=sample((j,i)=>i<8?surge(j,i):10.26,{lock:i=>i===5});
 assert.equal(fresh.events[0].time,'09:30:24','a genuine post-veto move can rearm');
 const opposed=(j,i)=>i<5?10:[10.11,9.89,10][j];
 const split=sample(opposed,{lock:true,delay:j=>j});
 assert.deepEqual(kinds(split),['题材分歧'],'two opposite core shocks with a flat third anchor');
 assert.equal(split.events[0].time,'09:30:15');
 assert.equal(split.states[12]?.kind,'题材分歧','the slowest quote has not finished 15s of calm');
 assert(!split.states[13]);
 const again=sample((j,i)=>i<13?opposed(j,i):10,{end:14});
 assert.deepEqual(again.events.map(e=>e.time),['09:30:15','09:30:39'],'a fresh split after calm has its own warning');
 const recurrent=sample((j,i)=>i<13?opposed(j,i):10,{end:14,delay:j=>j});
 assert.deepEqual(recurrent.events.map(e=>e.time),['09:30:15','09:30:39']);
 assert.match(recurrent.events[1].reason,/前次分歧未解除/);
 assert.equal(recurrent.states[13].since,'09:30:15','renewed pressure never erases the original active risk');
 const early=sample((j,i)=>i<12?opposed(j,i):10,{end:13,delay:j=>j});
 assert.deepEqual(kinds(early),['题材分歧'],'too few confirmed quiet samples to re-alert');
 const gap=sample((j,i)=>j===2&&i===10?null:i<13?opposed(j,i):10,{end:14,delay:j=>j});
 assert.deepEqual(kinds(gap),['题材分歧'],'do not rearm across a missing stock');
 const skew=sample((j,i)=>opposed(j,i-(j===1?1:0)),{delay:j=>j});
 assert.equal(skew.events[0].time,'09:30:17','the second opposing shock is visible before the grid closes');
 assert.match(skew.events[0].reason,/沿用上次报价 常山北明 09:30:15/);
 const hole=sample((j,i)=>j===1&&i===5?null:opposed(j,i));
 assert.deepEqual(kinds(hole),['题材分歧'],'a short gap vetoes rises, not observable adverse moves');
 assert.equal(hole.events[0].time,'09:30:18');
 const spread=(j,i)=>[9.65,10.01,i<5?10.25:10.31][j];
 const held=sample((j,i)=>!j&&i===5?null:spread(j,i));
 assert.match(held.events[0].reason,/沿用上次报价 常山北明 09:30:12/);
 assert.doesNotMatch(held.states[6].reason,/沿用上次报价/);
 const moved=sample((j,i)=>surge(j,i-(j===1?1:0)),{delay:j=>j});
 assert.deepEqual(kinds(moved),['回流启动','强回流']);
 assert.equal(moved.events[0].time,'09:30:18','wait for all three quotes across a boundary');
}
{
 const rotate=(j,i)=>i<6?10:i<8?(j===0?10.11:j>=3?9.94:10):
   [10.25,10.12,10.1,10.03,10.02,10.01,10.01][j];
 const x=sample(rotate,{stocks:group});
 assert.deepEqual(kinds(x),['题材分歧','回流启动','强回流']);
 assert.deepEqual(x.events.map(e=>e.time),['09:30:18','09:30:24','09:30:33']);
 assert.match(x.events[0].reason,/4 只走弱/);
 assert.match(x.events[1].reason,/后排 4\/4/);
 assert.deepEqual(x.events[1].leaders.map(r=>r.name),trio.map(r=>r.name));
 assert.deepEqual(kinds(sample(rotate,{stocks:group,lock:true})),['题材分歧']);
 const second=sample((j,i)=>i<12?rotate(j,i):j===0?10.41:j>=3?9.89:rotate(j,i),{stocks:group,end:12});
 assert.deepEqual(kinds(second),['题材分歧','回流启动','强回流','题材分歧'],'do not silence a new split after a recovery');
 const missing=sample((j,i)=>i===7?null:rotate(j,i),{stocks:group,end:7});
 assert(missing.states[7]?.unknown);
 const partial=sample((j,i)=>j===6?null:rotate(j,i),{stocks:group});
 assert(!kinds(partial).includes('强回流'));
 const late=sample(rotate,{stocks:group,delay:2});
 assert.deepEqual(late.events.map(e=>e.time),['09:30:16','09:30:22','09:30:31']);
 const stagger=sample(rotate,{stocks:group,delay:j=>j%3});
 assert.equal(stagger.events[0].time,'09:30:18');
 assert.equal(stagger.events.at(-1).time,'09:30:36','each participant must complete its hold');
 const pause=sample((j,i)=>i===7||i===8?null:i<7?10:10.12,{stocks:group});
 assert.deepEqual(kinds(pause),[],'no rise spanning an outage');
 const lunch=sample((j,i)=>i<7?10:10.12,{stocks:group,start:Three.mid-6});
 assert.deepEqual(kinds(lunch),[],'no rise measured across lunch');
 const noRear=sample((j,i)=>j<3&&i>=7?10.12:10,{stocks:group});
 assert.deepEqual(kinds(noRear),[],'when rear exists it must actually participate');
 const noise=sample((j,i)=>10+Math.round(3*Math.sin(i*.1+j))/100,{stocks:group,end:350});
 assert.deepEqual(kinds(noise),[],'minor opposite oscillations are not genuine divergence');
}
{
 // A pullback is measured from the affected anchor, including when
 // the other two are still near their highs and their average is green.
 const shock=(j,i)=>i<5?10:i<7||j!==0?10.50:10.05;
 const early=sample(shock,{prior:true});
 assert.deepEqual(kinds(early),['回流启动','核心回落']);
 assert.equal(early.events[1].time,'09:30:21');
 assert.equal(early.events[1].focus,'000158');
 assert.match(early.events[1].reason,/常山北明 3 秒 -4\.29%/);
 assert.equal(early.states.at(-1).kind,'核心回落');
 for(const clock of [Three,Ten,Model])for(const j of [0,1,2]){
   const delayed=(k,i)=>i<5?10:i<10||k!==j?10.5:10.3;
   const post=sample(delayed,{prior:true,clock,delay:k=>k});
   assert.deepEqual(kinds(post),['回流启动','强回流','核心回落']);
   assert.equal(post.events.at(-1).time,Three.hms(34230-j));
   assert.equal(post.events.at(-1).focus,trio[j].code);
   assert.equal(post.states[10].kind,'核心回落')
 }
 const both=sample((j,i)=>i<5?10:i<10?10.5:10.3,{prior:true});
 assert.deepEqual(kinds(both),['回流启动','强回流','核心回落']);
 assert.match(both.events.at(-1).reason,/强回流中断 · 3\/3/);
 const recover=(j,i)=>j===0&&i>=8?i===11?null:10.3:shock(j,i);
 const held=sample(recover,{prior:true});
 assert(held.states[11].unknown);
 assert.equal(held.states[16].kind,'核心回落','a gap restarts the 15 second hold');
 assert(!held.states[17]);
 assert.deepEqual(kinds(held),['回流启动','核心回落'],'no delayed confirmation of the old move');
 const rebound=sample((j,i)=>i<18?recover(j,i):[10.5,10.65,10.64][j],{prior:true});
 assert.deepEqual(kinds(rebound),['回流启动','核心回落','回流启动','强回流']);
 const noise=sample((j,i)=>i<5?10:i<7||j?10.50:10.43,{prior:true});
 assert.deepEqual(kinds(noise),['回流启动','强回流']);
 const lateJoin=(j,i)=>j===0?i<5?10:i<7?10.5:10.05:i<9?10:10.5;
 const rejected=sample(lateJoin,{prior:true});
 assert.deepEqual(kinds(rejected),['题材分歧'],'late followers cannot mask a 90% giveback');
 assert.equal(rejected.events[0].time,'09:30:27');
 assert.match(rejected.events[0].reason,/常山北明 -4\.29%/);
 const soft=p=>sample((j,i)=>i<5?10:j===0&&i>=7?p:10.12,{prior:true});
 assert.deepEqual(kinds(soft(10.05)),['回流启动'],'one leader below half invalidates the wave');
 assert(!soft(10.05).states[7]);
 assert.deepEqual(kinds(soft(10.06)),['回流启动','强回流'],'exactly half is still supported');
 const second=(j,i)=>i<5?10:i<7?10.5:i<8?10.3:10.45;
 const checking=sample(second,{prior:true});
 assert.deepEqual(kinds(checking),['回流启动','核心回落','回流启动','强回流']);
 assert(checking.states[8].recovering&&checking.states[12].recovering);
 assert.equal(checking.events.at(-1).time,'09:30:39','9s strength cannot clear a 15s risk hold early');
 const resumed=sample((j,i)=>i===12&&j===0?null:second(j,i),{prior:true});
 assert(!kinds(resumed).includes('强回流'),'a break while testing cannot confirm the rebound');
 const failedAgain=sample((j,i)=>i>=12&&j===0?10.35:second(j,i),{prior:true});
 assert(!kinds(failedAgain).includes('强回流'));
 assert.equal(failedAgain.states.at(-1).kind,'核心回落');
 const missed=sample((j,i)=>j===2&&i>=7?null:shock(j,i),{prior:true});
 assert.equal(missed.states[7].kind,'核心回落');
 for(let end=4;end<=20;end++){
   const before=sample(shock,{prior:true,end});
   assert.deepEqual(before.events,early.events.filter(e=>e.i<=end));
   assert.deepEqual(before.states[end],early.states[end])
 }
}
{
 // A provisional rally can start while the first damaged anchor is
 // testing recovery. The old peak of a different anchor still matters.
 const run=({at=8,low=10.41,back=low,delay=0,stocks=group,third=Infinity,resume=false,end=18}={})=>
   sample((j,i)=>{
     if(i<5)return 10;
     if(i===5)return 10.50;
     if(i===6)return [10.30,10.43,10.50][j]??10.50;
     if(resume&&i>=12)return j===1?10.63:10.86;
     if(j===1)return i<at?10.48:i===at?low:back;
     return j===2&&i>=third?10.53:10.65
   },{stocks,delay,prior:true,end});
 const loss=x=>x.events.filter(e=>e.kind==='核心回落');
 for(const stocks of [trio,group])for(const lag of [0,1,2]){
   const input={stocks,delay:j=>j===1?lag:0};
   const x=run(input);
   assert(x.states[7].recovering);
   assert.deepEqual(loss(x).map(e=>[e.time,e.focus]),[['09:30:18','000158'],[Three.hms(34224-lag),'002261']]);
   assert(!kinds(x).includes('强回流'),'the second anchor has not repaired');
   assert.deepEqual(run({...input,end:8}).events,x.events.filter(e=>e.i<=8))
 }
 // Both watches catch this print. The pre-rebound high sets the higher
 // recovery line (10.50 + 10.38) / 2, not the newer 10.48 high.
 for(const back of [10.43,10.44]){
   const x=run({low:10.38,back});
   assert.equal(loss(x).length,2);
   assert.deepEqual(loss(x)[1].leaders.map(v=>v.code),['002261']);
   assert.match(loss(x)[1].reason,/拓维信息 9 秒 -1\.14%/);
   assert.equal(x.states[13].kind,'核心回落');
   assert.equal(x.states[14]?.kind==='核心回落',back<10.44);
   const rally=run({low:10.38,back,resume:true});
   assert.deepEqual(rally.events.filter(e=>e.kind==='强回流').map(e=>e.time),
     [back<10.44?'09:30:51':'09:30:45'],'both the repair hold and the fresh rally must qualify')
 }
 const simultaneous=run({third:8});
 assert.deepEqual(loss(simultaneous)[1].leaders.map(v=>v.code).sort(),['002261','600410']);
 assert(!kinds(simultaneous).includes('强回流'));
 assert.deepEqual(loss(run({third:13})).map(e=>e.focus),['000158','002261','600410']);
 assert.equal(loss(run({third:14,delay:(j,i)=>j===2&&i===14?2:0})).length,2,
   'a fresh peak is covered until :39, not :40');
 // When the original high is outside the 15-second window it cannot
 // cause a late warning by itself. A new rise does not extend that peak.
 const boundary=run({at:10}).events.filter(e=>e.time==='09:30:30');
 assert.equal(boundary.length,1,'one combined alert when the loss also proves a split');
 assert.equal(boundary[0].kind,'题材分歧');
 assert.equal(boundary[0].focus,'002261');
 assert.match(boundary[0].reason,/核心回落.*拓维信息 15 秒 -0\.86%/);
 assert.equal(loss(run({at:11})).length,1);
}
{
 const start=Three.mid-4;
 const lunch=sample((j,i)=>i<2?10:i<5?[10.12,9.88,10][j]:i<8?null:10,{start,end:15});
 assert.equal(lunch.states[start+4].kind,'题材分歧');
 assert(lunch.states[start+5].unknown&&lunch.states[start+7].unknown,'lunch is not a recovery');
 assert.equal(lunch.states[start+12].kind,'题材分歧');
 assert(!lunch.states[start+13]);
 assert.deepEqual(kinds(lunch),['题材分歧']);
 const pause=sample((j,i)=>i<2?10:i<4||j?10.5:i===4?10.05:i<8?null:10.4,{start,end:15,prior:true});
 assert.equal(pause.states[start+4].kind,'核心回落');
 assert(pause.states[start+5].unknown&&pause.states[start+7].unknown);
 assert.equal(pause.states[start+12].kind,'核心回落');
 assert(!pause.states[start+13])
}
{
 // Dated exchange open and close checkpoints from the review's daily
 // promotionFeedbackQuotes on 2026-12-03. No intraday path is imputed.
 const quotes=[[20.33,22.36,22.36,22.36],[30.7,30,30.88,33.77],[26.18,25,25,28.8]];
 for(const j of [1,2]){
   const asof=j===1?'09:30:00':'15:00:00',lines={};
   for(const [k,r] of trio.entries()){
     const [base,,,up]=quotes[k],frames3=[];
     frames3[Three.index(asof)]=quotes[k][j];
     lines[r.code]={base,up,frames3}
   }
   const result=evaluate({day:'2026-12-03',stamp:asof.slice(0,5),asof,lines,up:[],down:[],yest:[]},trio);
   assert.deepEqual(kinds(result),['题材分歧']);
   assert.equal(result.events[0].time,asof);
   assert.match(result.events[0].reason,/核心强弱分化.*常山北明.*华胜天成/);
 }
 const wide=sample((j,i)=>[10.9,10.02,9.55][j],{end:350});
 assert.deepEqual(kinds(wide),['题材分歧'],'a prolonged split must not keep chiming');
 assert.equal(wide.states.at(-1).kind,'题材分歧');
}
{
 // The 8 December open was broadly weak. With only the two actual
 // endpoints we cannot infer intraday timing. Synthetic intermediate
 // observations below model a rapid rebound, not a historical replay.
 const prices=[[23.72,23.50,25.00],[33,31.89,35.56],[28.49,28.02,29.77]];
 function run(withFeed){
   const lines={};
   for(const [j,r] of trio.entries()){
     const [base,open,close]=prices[j],frames3=[open];
     if(withFeed)for(let i=1;i<=12;i++)frames3[i]=i<6?open:Number((base*1.01).toFixed(2));
     else frames3[Three.last]=close;
     lines[r.code]={base,open,frames3,up:Math.round(base*110)/100,down:Math.round(base*90)/100}
   }
   const asof=withFeed?'09:30:36':'15:00:00';
   return evaluate({day:'2026-12-08',stamp:asof.slice(0,5),asof,lines,up:[],down:[],yest:[]},trio)
 }
 assert.deepEqual(kinds(run(false)),[],'open and close are insufficient to time the launch');
 assert.deepEqual(kinds(run(true)),['回流启动','强回流']);
}
{
 const opts={stocks:group,prior:true,end:36};
 const drop=(j,i)=>i<5?10:j<3||i<7?10.30:10.05;
 const faded=sample(drop,opts);
 assert.deepEqual(kinds(faded),['回流启动','题材分歧']);
 assert.equal(faded.events[1].time,'09:30:21');
 assert.match(faded.events[1].reason,/后排 4\/4.*回吐过半.*后排0.*-2\.43%/);
 assert(!faded.states.slice(7).some(s=>s?.kind==='强回流'));
 assert.equal(faded.states.at(-1).kind,'题材分歧','a quiet but still separated group has not repaired');
 const early=sample(drop,{...opts,delay:(j,i)=>i===7&&j<5?2:0});
 assert.equal(early.events[1].time,'09:30:19','last unrelated peer must not reset the clock');
 const held=sample((j,i)=>i>=10&&j>=3?10.15:drop(j,i),opts);
 assert.equal(held.states[14].kind,'题材分歧');
 assert(!held.states[15],'fifteen seconds of restored breadth clears the split');
 for(const clock of [Three,Ten,Model])for(const end of [5,6,7,8,15,22,36]){
   const replay=sample(drop,{...opts,end,clock});
   assert.deepEqual(replay.events,faded.events.filter(e=>e.i<=end));
   assert.deepEqual(replay.states[end],faded.states[end])
 }
 const at=(n,price=10.05)=>sample((j,i)=>j>=3+n&&i>=7?10.30:j>=3&&i>=7?price:drop(j,i),opts);
 assert.deepEqual(kinds(at(1)),['回流启动','强回流'],'one laggard with three steady followers is not collective');
 assert.deepEqual(kinds(at(2)),['回流启动','题材分歧']);
 assert.deepEqual(kinds(at(4,10.15)),['回流启动','强回流'],'exactly half is protected');
 const shallow=sample((j,i)=>i<5?10:j<3||i<7?10.12:10.05,opts);
 assert.deepEqual(kinds(shallow),['回流启动'],'a small giveback loses breadth without a loud split');
 const delayed=sample((j,i)=>i<5?10:i<10||j<3?10.30:10.05,opts);
 assert.deepEqual(kinds(delayed),['回流启动','强回流','题材分歧']);
 assert.equal(delayed.states[10].kind,'题材分歧');
 const stagger=sample((j,i)=>i<5?10:j===3&&i>=7||j>=4&&i>=8?10.05:10.30,opts);
 assert.equal(stagger.events[1].time,'09:30:24');
 const missing=sample((j,i)=>i>=8&&j===3?null:drop(j,i),opts);
 assert(missing.states.at(-1).unknown);
 const regroup=sample((j,i)=>i<11?drop(j,i):j<3?10.45:10.25,opts);
 assert.deepEqual(kinds(regroup),['回流启动','题材分歧','回流启动','强回流']);
 assert.equal(regroup.events.at(-1).time,'09:30:42');
 const slow=(j,i)=>i<5?10:j?10.30:Math.max(10.14,10.30-(i-5)*.01);
 const slowRisk=sample(slow,opts);
 assert.deepEqual(kinds(slowRisk),['回流启动','强回流','核心回落']);
 assert.equal(slowRisk.events[2].time,'09:31:03');
 assert.match(slowRisk.events[2].reason,/累计回吐过半.*常山北明 48 秒 -1\.55%/);
 assert.equal(slowRisk.states.at(-1).kind,'核心回落');
 const recovery=sample((j,i)=>!j&&i>=22?10.22:slow(j,i),opts);
 assert.equal(recovery.states[26].kind,'核心回落');
 assert(!recovery.states[27])
 const slipped=sample((j,i)=>!j&&i>=22?10.22:slow(j,i),
   {...opts,extra:{0:[['09:31:19',10.21]]}});
 assert.equal(slipped.states[27].kind,'核心回落','a subcell dip interrupts the repair hold');
 assert(!slipped.states[32])
}
{
 const lead=(j,i)=>i<(j<3?5:25)?10:10.12;
 const opts={stocks:group,prior:true,end:32};
 for(const delay of [0,1,2]){
   const aligned=sample(lead,{...opts,delay});
   assert.deepEqual(kinds(aligned),['回流启动','强回流']);
   assert.deepEqual(aligned.events.map(e=>e.time),[75,84].map(t=>Three.hms(34200+t-delay)));
   assert.match(aligned.events[0].reason,/常山北明先动.*60 秒.*后排 4\/4/);
   assert.deepEqual(kinds(sample(lead,{...opts,delay,end:24})),[]);
 }
 assert.deepEqual(kinds(sample((j,i)=>j>=3&&i===25?10:lead(j,i),opts)),[]);
 assert.deepEqual(kinds(sample((j,i)=>j===1&&i===9?null:lead(j,i),opts)),[]);
 assert.deepEqual(kinds(sample(lead,{...opts,lock:i=>i===14})),[]);
 const failed=sample((j,i)=>j===0&&i>=12?10.02:lead(j,i),opts);
 assert(!kinds(failed).includes('强回流'));
 const lunch=sample(lead,{...opts,start:Three.mid-10});
 assert.deepEqual(kinds(lunch),[]);
}
{
 const file=path.join(__dirname,'..','history',day+'.json.gz');
 const {session,tape}=JSON.parse(z.gunzipSync(fs.readFileSync(file)));
 const ids=trio.map(r=>r.code);
 assert(ids.slice(0,2).every(c=>tape.stocks[c]?.length>0));
 // Exercise the two-out-of-three case even if the archive later fills in.
 const partial={...tape,stocks:{...tape.stocks}};
 delete partial.stocks[ids[2]];
 assert.deepEqual(kinds(evaluate(session,trio,{tape:partial})),[]);
}
console.log('Three-core launch, divergence, return, nine-second breadth, incomplete tape, lock and replay passed.');
