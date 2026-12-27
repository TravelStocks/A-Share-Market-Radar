// Same time-ordered prices through snapshots, gap repairs and historical
// change tapes. Prices here are synthetic, including those for named stocks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const code=['model','relay','cycle','theme-risk','phase-scan','risk-link']
 .map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n');
const {Three,Relay,Cycle,ThemeRisk,PhaseScan,RiskLink}=new Function(code+
 ';return {Three,Relay,Cycle,ThemeRisk,PhaseScan,RiskLink}')();
const day='2026-12-25',title='华为算力',h=t=>Three.hms(34200+t);
const anchors=[['000158','常山北明'],['002261','拓维信息'],['600410','华胜天成']]
 .map(([code,name])=>({code,name,priority:'leader'}));
const all=anchors.concat(Array.from({length:4},(_,i)=>({code:String(601711+i),name:'后排'+i,core:false})));
function scan(move,{until=36,source='live',stocks=anchors,extra=[],minutes=false,shift=0}={}){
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
 const flows=Relay.compile(market,Three,new Map()),cycle=Cycle.compile(market,session,flows,Three,market.end);
 const pressure=ThemeRisk.compile(market,flows);
 const phase=PhaseScan.compile(market,flows,cycle,pressure,{priorSplit:()=>true}).groups.get(title);
 const plans=new Map([['x',{code:'x'}]]),risks=new Map([['x',{themes:[title]}]]);
 const linked=RiskLink.scan(market,flows,cycle,pressure,plans,risks).groups.get(title);
 return {...phase,market,linked,events:phase.events.map(e=>[e.kind,e.time])}
}
const spike=(j,t)=>t<15?10:j||t===15?10.12:t===16?10.50:t===17?10.30:10.60;
const start=['回流启动',h(15)],failure=['核心回落',h(17)];
for(const source of ['live','repair','tape']){
 const input={source,extra:[16,17]};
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
console.log('Intracell chronology, held-risk continuity, non-overlap, archive parity and minute backfill passed.');
