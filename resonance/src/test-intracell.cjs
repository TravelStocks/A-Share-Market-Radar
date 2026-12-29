// Same time-ordered prices through snapshots, gap repairs and historical
// change tapes. Prices here are synthetic, including those for named stocks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const code=['model','relay','cycle','theme-risk','phase-scan','risk-link','guard','plan-risk']
 .map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n');
const {Three,Relay,Cycle,ThemeRisk,PhaseScan,RiskLink,Guard,PlanRisk}=new Function(code+
 ';return {Three,Relay,Cycle,ThemeRisk,PhaseScan,RiskLink,Guard,PlanRisk}')();
const day='2026-12-25',title='华为算力',h=t=>Three.hms(34200+t);
const anchors=[['000158','常山北明'],['002261','拓维信息'],['600410','华胜天成']]
 .map(([code,name])=>({code,name,priority:'leader'}));
const all=anchors.concat(Array.from({length:4},(_,i)=>({code:String(601711+i),name:'后排'+i,core:false})));
function scan(move,{until=36,source='live',stocks=anchors,extra=[],minutes=false,shift=0,stage}={}){
 const lines={},tape={day,stocks:{}};
 for(const [j,r] of stocks.entries()){
   const line=lines[r.code]={base:10,up:11,down:9,open:10,frames3:[],delays3:[],extra3:[],recentEdges:[],p:[]};
   const changes=tape.stocks[r.code]=[];
   for(let t=0;t<=until;t++){
     const slot=Math.ceil(t/3),regular=t===0||(t+shift)%3===0;
     if(t%60===0&&minutes)line.p[t/60]=move(j,t);
     if(!regular&&!extra.includes(t))continue;
     const value=move(j,t);
     if(value==null)continue;
     if(changes.at(-1)?.[1]!==value)changes.push([34200+t,value]);
     if(!regular&&source==='repair'){line.recentEdges.push([h(t),value]);continue}
     if(line.frames3[slot])line.extra3.push([h(slot*3-line.delays3[slot]),line.frames3[slot]]);
     line.frames3[slot]=value;line.delays3[slot]=slot*3-t;
   }
 }
 const session={lines,day,asof:h(until),stamp:h(until).slice(0,5),up:[],down:[],yest:[]};
 const market=Three.compile(session,false,false,source==='tape'?tape:null,[{title,stocks}]);
 const flows=Relay.compile(market,Three,new Map()),cycle=Cycle.compile(market,session,flows,Three,market.end,{read:()=>({stage})});
 const pressure=ThemeRisk.compile(market,flows);
 const phase=PhaseScan.compile(market,flows,cycle,pressure,{priorSplit:()=>true,
   locked:(area,i)=>!!cycle.native.state(area,i)?.retreat||stage==='fall'}).groups.get(title);
 const plans=new Map([['x',{code:'x'}]]),risks=new Map([['x',{themes:[title]}]]);
 const linked=RiskLink.scan(market,flows,cycle,pressure,plans,risks).groups.get(title);
 return {...phase,market,session,linked,cycle,events:phase.events.map(e=>[e.kind,e.time])}
}
const spike=(j,t)=>t<15?10:j||t===15?10.12:t===16?10.50:t===17?10.30:10.60;
const start=['回流启动',h(15)],failure=['核心回落',h(17)];
for(const source of ['live','repair','tape']){
 const input={source,extra:[16,17]};
 // The active :15 quote is not repeated when the two later leaders
 // complete a launch at :16. A :17 dip cannot disappear when the
 // price rebounds at :18. Ignore any high replaced before the launch.
 for(const [idx,anchor] of anchors.entries())for(const until of [17,18,27,36])for(const replaced of [false,true]){
   const move=(j,t)=>t<15?10:j!==idx?t===15?10.03:t<18?10.06:10.12:
     t===15?10.12:t===16?(replaced?10.09:null):t===17?10.02:10.12;
   const r=scan(move,{...input,until}),label=source+' '+anchor.code+' carry into launch '+until+' '+replaced;
   const expected=replaced?[['回流启动',h(18)],['强回流',h(27)]]:[['核心回落',h(17)]];
   assert.deepEqual(r.events,expected.filter(e=>e[1]<=h(until)),label);
   if(!replaced){
     assert.equal(r.reversals[6].focus,anchor.code,label);
     assert(r.reversals[6].reason.includes(anchor.name+' 2 秒 -0.99%'),label)
   }
 }
 // A high superseded before the group first rallied is not the
 // starting price for a loss in the next cell. A staggered quote
 // still active at launch, or a peak after launch, is valid.
 for(const [mode,launch,prices,loss] of [
   // Times of the first core's prices are :16, :17, :18 and :21.
   ['before',18,[10.24,null,10.13,10.13]],
   ['before17',17,[10.24,10.13,10.13,10.13]],
   ['two',18,[10.24,10.23,10.13,10.13]],
   ['drop',18,[10.24,null,10.13,10.04],/3 秒 -0\.89%/],
   ['active',17,[10.24,null,10.20,10.13],/5 秒 -1\.07%/],
   ['first',16,[10.24,10.20,10.20,10.13],/5 秒 -1\.07%/],
   ['after',16,[10.20,10.24,10.20,10.13],/4 秒 -1\.07%/]
 ]){
   const move=(j,t)=>t<16?10:j?(t<launch?10.03:10.10):prices[Math.min(3,t-16)];
   const expected=[['回流启动',h(18)],loss?['核心回落',h(21)]:['强回流',h(27)]];
   for(const until of [18,21,27,36]){
     const r=scan(move,{...input,until});
     assert.deepEqual(r.events,expected.filter(e=>e[1]<=h(until)),[source,mode,until].join('/'));
     if(loss&&until>=21)assert.match(r.reversals[7].reason,loss)
   }
 }
 for(const early of [10.05,10.12]){
   const move=(j,t)=>!j&&t===12||j&&(t===11||t===13)?null:t<13?10:t<15?early:j===2?10.07:10.12;
   const r=scan(move,{source,extra:[11,13]});
   assert.equal(r.events.some(([k])=>k==='强回流'),source==='tape'||early===10.12,
     source+' avoid using the actual leader impulse as its own baseline')
 }
 // Follow other anchors after the first failed impulse. Moving a
 // second loss one sample later cannot remove its own recovery test.
 for(const second of [18,21,30])for(const repair of [false,true]){
   const move=(j,t)=>t<15?10:(j===0&&t===18?10.20:j===0&&t>18?10.25:
      j===1&&t>=second?10.04:10.30)+(t>=33?(repair&&j===1 ? .13 : .12):0);
   const r=scan(move,{source,until:60});
   const losses=r.events.filter(([k])=>k==='核心回落');
   assert.deepEqual(losses.map(e=>e[1]),[...new Set([18,second])].map(h),source+' secondary shock '+second);
   if(second!==18)assert.match(r.reversals[second/3].reason,/拓维信息/);
   assert(!r.events.some(([k,time])=>k==='强回流'&&time<h(48)),'each anchor must hold for 15 s');
   assert.equal(!!r.reversals[16],!repair,source+' recovery at '+second);
   if(second===30)assert(r.events.some(([k])=>k==='题材分歧'),'a separate 6 s clash blocks a fresh wave');
   else assert.equal(r.events.some(([k])=>k==='强回流'),repair,source+' renewed rise '+second);
   if(!repair)assert(r.reversals.at(-1))
 }
 for(const second of [33,34]){
   const r=scan((j,t)=>t<15?10:j===0&&t>=18?10.20:j===1&&t>=second?10.04:10.30,
     {source,extra:[34],until:45});
   assert.equal(r.events.filter(([k])=>k==='核心回落').length,second===33?2:1,'15 s secondary watch '+second)
 }
 // An off-grid launch can lose its followers before the first close.
 // A common quote at :16 qualifies. Do not hide a :17 split behind
 // the rebound at :18, or let a grid boundary change the outcome.
 for(const launch of [15,16])for(const drop of [17,18])for(const count of [1,2,4]){
   const move=(j,t)=>t<launch?10:j>=3&&j<3+count&&t===drop?10.01:10.30;
   const result=scan(move,{stocks:all,source,extra:[16,17],until:36});
   const first=result.events.find(([k])=>k==='题材分歧');
   if(count<2)assert(!first,'a single weak follower does not establish a split');
   else{
     assert.deepEqual(first,['题材分歧',h(drop)],[source,launch,drop,count].join('/'));
     assert.match(result.states[6].reason,new RegExp('后排 '+count+'/4 只回吐过半'));
     assert(!result.events.some(([k])=>k==='强回流'))
   }
 }
 // A rear split at :21 starts to settle at :24. A one-second relapse
 // before the :39 close restarts that hold, even when both peers
 // recover by the close. Do not combine different seconds' lows.
 for(const second of [37,38])for(const mode of ['both','gap','single','separate','half']){
   const move=(j,t)=>{
     if(mode==='gap'&&j===6&&t>34&&t<39)return null;
     if(t<15)return 10;
     if(j<3||t<21)return 10.30;
     if(t===21)return 10.05;
     const affected=j===3&&t===second||j===4&&mode!=='single'&&t===(mode==='separate'?75-second:second);
     return affected?(mode==='half'?10.15:10.05):10.20
   };
   const path={stocks:all,source,extra:[34,37,38]};
   const r=scan(move,{...path,until:57}),reset=mode==='both'||mode==='gap';
   const label=[source,mode,second].join('/');
   assert.deepEqual(r.events,[start,['题材分歧',h(21)]],label);
   for(const at of [39,51,54]){
     const expected=reset&&at<54?h(21):undefined;
     assert.equal(r.states[at/3]?.since,expected,label+' at '+at);
     assert.equal(scan(move,{...path,until:at}).states[at/3]?.since,expected,label+' replay '+at)
   }
 }
 const staggeredRear=(j,t)=>t&&t%3!==(j===1?1:j===3||j===4?2:0)?null:
   j===0?t<12?10:10.30:j===1?t<16?10:10.06:j===3||j===4?t<14?10:t===14?10.30:10.01:10;
 const retreat=scan(staggeredRear,{stocks:all,source,extra:Array.from({length:36},(_,i)=>i+1)});
 assert.deepEqual(retreat.events,[['题材分歧',h(17)]],source+' late follower');
 assert.match(retreat.states.at(-1).reason,/后排 2\/4 只回吐过半/);
 // Removing a non-core quote must never promote a failed leader hold.
 for(const hole of [false,true]){
   const move=(j,t)=>{
     if(!j){
       if(t===9||t===12)return null;
       if(t===8)return 10;
       if(t===11)return 10.05
     }else if(t===8||t===11)return null;
     if(hole&&j===6&&t===18)return null;
     if(t===16&&j!==6||t===20&&j!==2)return null;
     return t<=9?10:t<=12?10.05:t===20?10.07:10.12
   };
   const result=scan(move,{stocks:all,source,extra:[8,11,16,20]});
   assert.deepEqual(result.events,[start,['强回流',h(source==='tape'?24:30)]],source+' partial leaders '+hole)
 }
 // Same six-second comparison even when the last three seconds all
 // point down. The short fall must not mask the opposing core moves.
 const overlap=scan((j,t)=>t<15?10:t===15?[10.2,10,10.05][j]:[10.1,9.9,10][j],{source,until:90});
 assert.deepEqual(overlap.events,[['题材分歧',h(18)]],source+' 3 s fall masks 6 s split');
 for(const first of [15,16,17,18]){
   const conflict=(j,t)=>!j&&t===first?10.12:j===1&&t===first+1?10.12:10;
   for(const until of [first,first+1,first+2,36]){
     const r=scan(conflict,{source,extra:[first,first+1],until});
     assert.deepEqual(r.events,until===first?[]:[['题材分歧',h(first+1)]],[source,first,until].join('/'));
     if(until===first+1){
       const reason=r.states.at(-1).reason;
       assert(reason.includes('较 '+h(first))&&reason.includes('常山北明 -1.19%')&&reason.includes('拓维信息 +1.20%'),reason)
     }
   }
 }
 const stagger=(j,t)=>j===2&&t>0?t%3===1?t===16?10.12:10:null:t%3===0?j===1&&t===18?10.12:10:null;
 for(const until of [18,19,21,36]){
   const r=scan(stagger,{source,extra:[1,4,7,10,13,16,19,22,25,28,31,34],until});
   assert.deepEqual(r.events,until<19?[]:[['题材分歧',h(19)]],source+' stagger at '+until);
   if(until===19)assert.match(r.states.at(-1).reason,/较 09:30:16/)
 }
 // The high at :16 expires before the other price at :18. The drop
 // from 10.26 remains in range through :33, even if the cell recovers.
 for(const at of [32,33,34]){
   const path=(j,t)=>t<15?10:j||t===15?10.12:t===16?10.28:t<=18?10.26:
     t===at?10.17:10.25;
   const result=scan(path,{source,extra:[16,at],until:36});
   const losses=result.events.filter(([k])=>k==='核心回落');
   assert.deepEqual(losses,at<=33?[['核心回落',h(at)]]:[],source+' at '+at);
   if(at<=33){
     assert.match(result.states.at(-1).reason,new RegExp((at-18)+' 秒 -0\\.88%'));
     assert.equal(result.states.at(-1).kind,'核心回落')
   }
 }
 // At :16 all three stocks launch. A brief fall on the next second
 // must interrupt even if the same 3 s cell closes back at the high.
 for(const first of [true,false]){
   const move=(j,t)=>t<16?10:t===16&&!first&&j?10:!j&&t===17?10.18:10.30;
   const r=scan(move,{source,extra:[16,17],until:36});
   if(first){
     assert.equal(r.states[6]?.kind,'核心回落',source);
     assert.deepEqual(r.events.filter(([k])=>k==='核心回落'),[failure]);
     assert(!r.events.some(([k])=>k==='强回流'));
     assert(r.reversals[10]&&!r.reversals[11])
   }else assert(!r.events.some(([k])=>k==='核心回落'),'do not borrow a peak from before the launch')
 }
 // At :20 (or :29) one member has no price newer than four seconds.
 // Missing prices alone prove nothing. Even with that member rising,
 // two weak anchors or three retracing followers break the quorum.
 for(const stop of [21,30])for(const rear of [false,true]){
   const stocks=rear?all:anchors,threshold=rear?3:2;
   for(let losses=0;losses<=threshold;losses++){
     const move=(j,t)=>{
       if(j===stocks.length-1&&t>stop-5&&t<stop)return null;
       if(t<15)return 10;
       const index=rear?j-3:j;
       return t===stop-1&&index>=0&&index<losses?(rear?10.05:10.07):10.12
     };
     const r=scan(move,{source,stocks,extra:[stop-5,stop-1]});
     const broken=losses===threshold;
     const note=[source,stop,rear,losses].join('/');
     assert.deepEqual(r.events,[start,['强回流',h(stop===21&&broken?30:24)]],note);
     assert.equal(r.states[8]?.kind==='强回流',stop===30||!broken,note);
     assert.equal(r.states[10]?.kind==='强回流',stop===21||!broken,note)
   }
 }
 // The last tick in the cell vetoes a provisional or confirmed rebound.
 // Earlier prints must still be inspected before releasing its peak data.
 for(const stop of [18,27])for(const stage of ['rise','range','fall']){
   const last=stage==='rise'?[9,9.4,9.45]:[9,10.13,10.13];
   const move=(j,t)=>t<15?10:t<stop-2?10.12:t<stop?10.13:last[j];
   for(const until of [stop,stop+6]){
     const r=scan(move,{source,stage,extra:[stop-2,stop-1],until});
     const expected=stage==='rise'?'集体退潮':'周期禁做';
     assert.deepEqual(r.cycle.events.filter(e=>e.kind===expected).map(e=>e.time),[h(stop)]);
     if(stage==='fall')assert(!r.events.some(([k])=>k==='回流启动'||k==='强回流'));
     else assert.equal(r.states[stop/3-1].kind,stop===18?'回流启动':'强回流');
     assert(!['回流启动','强回流'].includes(r.states[r.market.end]?.kind));
     if(stage!=='rise')assert(r.events.some(([k,t])=>k==='题材分歧'&&t===h(stop)))
     const plans=new Map([[anchors[1].code,{...anchors[1],heldOnly:true,planLabel:'持仓处理计划'}],
       [anchors[2].code,anchors[2]]]);
     const risks=PlanRisk.compile(r.market,Three,[...plans.values()],r.cycle.native);
     const book=Guard.compile(r.market,r.session,plans,r.cycle.native,risks);
     const pinned=Guard.at(book,r.market.end,null,r.session.lines);
     assert.equal(pinned.length,2);
     for(const item of pinned){
       assert.equal(item.rank,stage==='rise'?3:5);
       const alerts=risks.get(item.plan.code).events.filter(e=>e.time===h(stop));
       assert(alerts.some(e=>e.kind==='退潮预警'&&e.severity===(stage==='rise'?2:4)));
     }
   }
 }
 const rearThenFloor=scan((j,t)=>t<15?10:t<17?10.30:t===17&&j>=3?10.02:t>=18&&!j?9:10.30,
   {...input,stocks:all,stage:'range',until:21});
 assert.deepEqual(rearThenFloor.events,[start,['题材分歧',h(17)]]);
 assert.equal(rearThenFloor.cycle.native.state(title,7).lock.time,h(18));
 // The following second may erase the price, never the observed split.
 const opposed=(j,t)=>t===16?[9.88,10.12,10][j]:10;
 for(const until of [15,16,17,18,24,36]){
   const r=scan(opposed,{...input,until});
   assert.deepEqual(r.events,until<16?[]:[['题材分歧',h(16)]],source+' brief split through '+h(until));
   if(until>=16&&until<=24){
     assert.match(r.states.at(-1).reason,/常山北明 -1\.20%/);
     assert.match(r.states.at(-1).reason,/拓维信息 \+1\.20%/)
   }
 }
 const apart=scan((j,t)=>!j&&t===16?9.88:j===1&&t===17?10.12:10,input);
 assert.deepEqual(apart.events,[],'opposite shocks at different instants cannot be joined');
 for(const second of [22,23]){
   const edge=scan((j,t)=>!j&&t===16?10.12:j===1&&t>=second?10.12:10,
     {source,extra:[16,second],until:30});
   assert.deepEqual(edge.events,second===22?[['题材分歧',h(22)]]:[],source+' six-second limit')
 }
 if(source!=='tape'){
   for(const stop of [31,32])for(const until of [stop,33,36,48]){
     const expiry=(j,t)=>t<16?10:t===18||t===stop&&j||t===33&&!j?null:
       j===2&&t>18?10.04:j===0&&t===stop?10.01:10.12;
     const r=scan(expiry,{source,extra:[16,stop],until});
     assert.deepEqual(r.events.filter(([k])=>k==='核心回落'),stop===31?[['核心回落',h(31)]]:[],
       source+' at expiry '+stop+' replay '+until)
   }
   const lostBase=scan((j,t)=>j===2&&t>12&&t<17?null:!j&&t===16?10.12:j===1&&t===17?10.12:10,input);
   assert.deepEqual(lostBase.events,[],'no complete baseline for the third anchor');
   const halted=last=>scan((j,t)=>j===2&&t>last?null:opposed(j,t),{source,extra:[13,16,17],until:21});
   assert.deepEqual(halted(12).events,[],'a third quote four seconds old cannot prove a split');
   const lost=halted(13);
   assert.deepEqual(lost.events,[['题材分歧',h(16)]]);
   assert(lost.states.at(-1).unknown,'a later missing quote cannot erase a verified split')
 }
 // Each symbol has at most one tick in the handoff cell. At :19 the
 // first leader faded, at :21 the third replaced it. Order matters.
 const handoff=(after,overlap)=>(j,t)=>{
   const early=overlap?2:0;
   if(t===after&&j!==early||t===after+2&&j===early)return null;
   if(t<15)return 10;
   return !j&&t>=after+(overlap?2:0)||j===2&&t<after+(overlap?0:2)?10.07:10.12
 };
 const swap=scan(handoff(19,false),{source,extra:[19]});
 assert.deepEqual(swap.events,[start,['强回流',h(30)]],source+' handoff must restart the hold');
 assert.deepEqual(scan(handoff(19,true),{source,extra:[19]}).events,[start,['强回流',h(24)]],
   'an overlapping handoff maintains quorum');
 const lateSwap=scan(handoff(25,false),{source,extra:[25]});
 assert.equal(lateSwap.states[8]?.kind,'强回流');
 assert.notEqual(lateSwap.states[9]?.kind,'强回流','a broken quorum must also withdraw confirmed strength');
 for(const until of [15,16,17,18,24,27,30,33,36]){
   const r=scan(spike,{...input,until});
   assert.deepEqual(r.events,until<17?[start]:[start,failure],source+' through '+h(until));
   if(until>=17&&until<=30){
     const danger=r.reversals[r.market.end];
     assert.equal(danger.since,h(17));
     assert.match(danger.reason,/常山北明 1 秒 -1\.90%/);
   }
   if(until>=33)assert(!r.reversals[r.market.end]);
 }
 const deeper=scan((j,t)=>!j&&t>=18?10.15:spike(j,t),input);
 assert.deepEqual(deeper.events,[start,failure],'a second lower print cannot redetermine the first trigger');
 const valley=scan((j,t)=>t<15?10:!j&&t===17?10.10:10.50,{source,extra:[17]});
 assert.deepEqual(valley.events,[start,failure]);
 const ramp=(j,t)=>t<15?10:10.30;
 const testRear=move=>scan(move,{stocks:all,source,extra:[19,20]});
 const drop=testRear((j,t)=>j>=3&&j<=5&&t===20?10.02:ramp(j,t));
 assert.deepEqual(drop.events,[start,['题材分歧',h(20)]]);
 assert.match(drop.states[7].reason,/后排 3\/4/);
 const separate=testRear((j,t)=>j===3&&t===19||j===4&&t===20?10.02:ramp(j,t));
 assert.deepEqual(separate.events,[start,['强回流',h(24)]],'disjoint dips cannot make a group sell-off');
 const shallow=testRear((j,t)=>j>=3&&t===20?10.05:t<15?10:10.12);
 assert.deepEqual(shallow.events,[start,['强回流',h(30)]],'recovered breadth must start a fresh 9s hold');
 const same=scan((j,t)=>t<15?10:10.12,input);
 assert.deepEqual(same.events,[start,['强回流',h(24)]],'extra steady quotes are harmless');
 const recovery=scan((j,t)=>j||t<15?10:t===15?9.80:t===29?9.89:9.93,{source,extra:[29],until:48});
 assert(recovery.linked.states[14]?.some(x=>x.kind==='核心急跌'),'intra-cell slip must restart the hold for linked positions');
 assert(!recovery.linked.states[15]?.some(x=>x.kind==='核心急跌'));
 // A slow erosion is already over the threshold before the closing
 // observation sets a new high. No single 15s span fell 0.8 percent.
 const erosion=(j,t)=>t<15?10:j?10.30:t>=63?10.40:Math.round(1030-(t-15)/3)/100;
 for(const until of [60,62,63,66,75,78]){
   const r=scan(erosion,{source,extra:[62],until});
   const dips=r.events.filter(([kind])=>kind==='核心回落');
   assert.deepEqual(dips,until<62?[]:[['核心回落',h(62)]],source+' cumulative loss through '+h(until));
   assert.equal(!!r.reversals[r.market.end],until>=62&&until<78);
   if(until===63)assert.match(r.reversals[r.market.end].reason,/累计回吐过半.*常山北明 47 秒 -1\.55%/);
 }
 const flatThenHigh=scan((j,t)=>!j&&t===62?10.15:erosion(j,t),{source,extra:[62],until:66});
 assert(!flatThenHigh.events.some(([kind])=>kind==='核心回落'),'a later high cannot create an earlier loss');
 const clash=scan((j,t)=>t<15?10:t<21?10.12:[10,10.28,10.12][j],{source});
 assert.equal(clash.states[7].focus,'000158','a split caused by a reversal must identify the falling leader');
 assert.match(clash.states[7].reason,/核心回落.*常山北明/);
 assert.deepEqual(clash.events,[start,['题材分歧',h(21)]],'one alert for a simultaneous clash and pullback');
 const cascade=scan((j,t)=>t<15?10:t>=16+j?10.01:10.12,{source,extra:[16,17]});
 assert.deepEqual(cascade.events,[start,['核心回落',h(16)]],'time the cascade from the first drop');
 assert.match(cascade.reversals[6].reason,/3\/3 只核心回落/);
}
const quantum=[['002467','二六三'],['002017','东信和平'],['000555','神州信息']]
 .map(([code,name])=>({code,name,priority:'leader'}));
for(const source of ['live','repair','tape']){
 const test=(fn,until=36)=>scan(fn,{source,stocks:quantum,extra:[16,17],until}).cycle;
 const collapse=(j,t)=>t===16?[9,9.4,9.45][j]:t>16?[9.12,9.55,9.53][j]:10;
 for(const until of [15,16,17,18,21,30,33,36]){
   const cycle=test(collapse,until),hits=cycle.events.filter(e=>e.kind==='集体退潮');
   assert.deepEqual(hits.map(e=>e.time),until<16?[]:[h(16)],source+' group pressure through '+h(until));
   const state=cycle.groups.get(title).states.at(-1);
   if(until>=16){
     assert.equal(hits[0].focus,'002467');
     assert.match(hits[0].reason,/二六三跌停.*3\/3.*东信和平.*神州信息/);
     assert.equal(state.level,1,'the sixty-second floor hold is separate from group pressure');
     assert.equal(!!state.retreat,until<33)
   }
 }
 const disjoint=test((j,t)=>t===16&&!j?9:t===17&&j?9.40:10);
 assert(!disjoint.events.some(e=>e.kind==='集体退潮'),'the floor and deep peers must overlap');
 const late=test((j,t)=>(t===16||t===17)&&!j?9:t===17&&j?9.40:10);
 assert.deepEqual(late.events.filter(e=>e.kind==='集体退潮').map(e=>e.time),[h(17)]);
 const stale=test((j,t)=>j===2&&t>=15?null:j===2&&t===12?9.40:collapse(j,t));
 if(source!=='tape')assert(!stale.events.some(e=>e.kind==='集体退潮'),'a stale peer cannot establish a retreat')
}
// Minute backfill cannot displace real ticks just before the minute.
for(const shift of [1,2]){
 const atMinute=(j,t)=>t<60-shift?10:10.15;
 const input={shift,until:78};
 const plain=scan(atMinute,input),backfilled=scan(atMinute,{...input,minutes:true});
 assert.deepEqual(plain.events,[['回流启动',h(60-shift)],['强回流',h(69-shift)]]);
 assert.deepEqual(backfilled.events,plain.events);
 const row=backfilled.market.byCode.get('000158');
 assert.equal(row.bucket[20],34260-shift);
 assert.equal(row.quality[20],2)
}
// The leaders held their original advance while the rest turned.
// A lone dip or two dips at different instants are not a group split.
let checks=0;
for(const source of ['live','repair','tape'])for(const j of [0,1,2]){
 for(const at of [16,17,18,19,20,21,23,24,25,26,27,30]){
   for(const kind of ['clash','paired','solo','weak','staged','exit']){
     function price(k,t){
       if(t<15)return 10;
       if(kind==='paired'||kind==='exit'){
         if(t<at)return 10.30;
         if(k===j)return kind==='paired'?10.21:10.09;
         return k===3||k===4?10.05:10.30
       }
       if(k<3)return 10.12;
       const dip=k===3&&t===at||k===4&&kind!=='solo'&&t===at+Number(kind==='staged');
       return dip?(kind==='weak'?9.97:9.90):10.05
     }
     const {events,states}=scan(price,{source,stocks:all,extra:[at,at+1]});
     const split=events.find(x=>x[0]==='题材分歧');
     const tag=[source,j,at,kind].join('/');
     if(kind==='paired'||kind==='clash'){
       assert.equal(split?.[1],h(at),tag);
       assert(!events.some(([event,time])=>event==='强回流'&&time>=h(at)),tag);
       if(kind==='paired')assert.match(states[Math.ceil(at/3)].reason,/核心回落/,tag)
     }else assert(!split,tag);
     checks++
   }
 }
}
// Retiring a split neither discards the remaining downside watch nor
// extends its original deadline. A later core can turn in its own right.
for(const source of ['live','repair','tape'])for(const at of [23,31]){
 const price=(k,t)=>{
   if(t<15)return 10;
   if(k===0&&t>=at||k===1&&at===23&&t>=29)return 9.67;
   if(k<3)return 10.12;
   return (k===3||k===4)&&t===18?9.90:10.05
 };
 const {events,reversals}=scan(price,{stocks:all,source,until:39,extra:[18,19,23,29,31]});
 const expected=[start,['题材分歧',h(18)]];
 if(at===23){
   expected.push(['核心回落',h(23)],['核心回落',h(29)]);
   assert.match(reversals[10].reason,/拓维信息、常山北明/)
 }
 assert.deepEqual(events,expected)
}
// A first weak follower can cancel strength before a second one joins.
// A simultaneous pair is still detectable until the risk watch expires.
let joins=0,recurrences=0;
for(const source of ['live','repair','tape']){
 for(let at=27;at<=39;at++)for(let span=1;span<=3;span++){
   for(const mode of ['overlap','one','offset','light']){
     function price(j,t){
       if(t<15)return t<12?10.06:10;
       if(j<3)return 10.12;
       if(j===3&&t>=at-span&&t<=at-Number(mode==='offset'))return 9.90;
       if(j===4&&t===at&&mode!=='one')return mode==='light'?9.97:9.90;
       return 10.05
     }
     const {events}=scan(price,{source,stocks:all,extra:[at-span,at,at+1],until:60});
     const splits=events.filter(([kind])=>kind==='题材分歧');
     assert.deepEqual(splits,mode==='overlap'?[['题材分歧',h(at)]]:[],[source,at,span,mode].join('/'));
     joins++
   }
 }
 for(let at=25;at<=39;at++)for(const mode of ['overlap','one','offset','light','none']){
   function price(j,t){
     if(t<15)return t<12?10.06:10;
     if(j<3)return 10.12;
     if(j<=4&&t===21)return 9.90;
     const dip=j===3&&t===at||j===4&&t===at+Number(mode==='offset')&&mode!=='one';
     return mode!=='none'&&dip?(mode==='light'?9.97:9.90):10.05
   }
   const {states,events}=scan(price,{source,stocks:all,extra:[at,at+1,at+2],until:60});
   const release=mode==='overlap'?Math.ceil((at+1)/3)*3+15:39;
   assert.deepEqual(events,[start,['题材分歧',h(21)]]);
   for(let t=21;t<release;t+=3)assert.equal(states[t/3]?.since,h(21));
   assert(!states[release/3],[source,mode,at,release].join('/'));
   recurrences++
 }
}
console.log('Intracell chronology, held-risk continuity, non-overlap, archive parity and minute backfill passed.',
 checks,'split checks,',joins,'delayed joins,',recurrences,'recurrences');
