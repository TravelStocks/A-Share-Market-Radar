// Compile actual exchange samples and exercise the live alert delta, including
// a minute view where multiple board changes can share the same chart slot.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=['model','hot-risk','hot-core'].map(n=>fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n');
async function verify(clock,auction=false){
 const day='2026-12-25',stocks=Array.from({length:30},(_,i)=>({code:String(600000+i),name:'样本'+i,rank:i+1}));
 const code=stocks[0].code,line={base:10,down:9,p:auction?[]:[10],alertSamples:[]};
 const s={day,stamp:'09:30',asof:'09:30:00',up:[],yest:[],down:[],lines:{[code]:line},log:[]};
 const env={s,$:()=>({hidden:true,classList:{toggle(){}}}),set(){},icon(){},pct(){},sign(){},Sentiment:{draw(){}},
   TRADE_TAPE:null,seek:null,top:0,max:0,rebuild(){},refreshWatched(){},historical:null,setTimeout(){},clearTimeout(){},
   HotSource:{load:async()=>({day,asof:'09:15:00',stocks}),valid:()=>false}};
 const hot=vm.runInNewContext(source+'\nconst timeline='+clock+',times=timeline.times,timeLabel=i=>times[i];'+
   'Model.clock=()=>({day:s.day,hm:s.stamp,time:s.asof});HotCore',env);
 hot.sync();await Promise.resolve();await Promise.resolve();
 const read=(time,price)=>{
   s.asof=time;s.stamp=auction?'09:30':time.slice(0,5);
   const minute=auction?0:Number(time.slice(3,5))-30;
   env.top=env.max=clock==='Three'&&!auction?minute*20+Math.ceil(Number(time.slice(6))/3):minute;
   line.tick={time,price,i:minute};
   hot.compile();
   return Array.from(hot.live(),e=>[e.kind,e.time])
 };
 const at=i=>(auction?'09:25:0':'09:30:0')+i;
 assert.deepEqual(read(at(0),10),[]);
 line.alertSamples.push([at(1),9]);
 s.down=[{...stocks[0],limit:9,observed:at(1),liveState:true}];
 assert.deepEqual(read(at(1),9),[['跌停',at(1)]]);
 assert.deepEqual(read(at(1),9),[]);
 line.alertSamples.push([at(2),9.2],[at(3),9]);
 const due=read(at(3),9);
 assert.deepEqual(Array.from(hot.events,e=>e.kind),['跌停','再跌停']);
 assert.deepEqual(due,[['再跌停',at(3)]],clock+' must deliver a new verified reseal');
 assert.deepEqual(read(at(3),9),[]);
 assert.deepEqual(read(at(6),9),[]);
 if(auction)return;
 // A delayed pair of trades should enrich the log without sounding now.
 assert.deepEqual(read('09:30:12',9),[]);
 line.alertSamples.push(['09:30:10',9.2],['09:30:11',9]);
 assert.deepEqual(read('09:30:12',9),[]);
 assert(hot.events.some(e=>e.kind==='再跌停'&&e.time==='09:30:11'));
 // A pool timestamp alone is not proof of an intrabucket transaction.
 assert.deepEqual(read('09:30:13',9),[]);
 line.alertSamples.push(['09:30:14',9.2]);
 s.down[0].last='09:30:15';
 assert.deepEqual(read('09:30:15',null),[]);
 assert(hot.events.some(e=>e.kind==='再跌停'&&e.time==='09:30:15'&&!e.timedFloor));
}
async function switching(){
 const day='2026-12-30',earlier='2026-12-29',pending=[],rebuild=[];
 const env={s:{day},$:()=>({hidden:true,classList:{toggle(){}}}),set(){},Sentiment:{draw(){}},
   seek:null,top:0,max:0,rebuild:s=>rebuild.push(s.day),refreshWatched(){},historical:null,
   setTimeout(){},clearTimeout(){},HotSource:{valid:()=>false,load:()=>new Promise(r=>pending.push(r))}};
 const hot=vm.runInNewContext(source+'\nModel.clock=()=>({day:"'+day+'",hm:"10:00",time:"10:00:00"});HotCore',env);
 hot.sync();
 env.historical={};env.s={day:earlier};hot.sync();
 env.historical=null;env.s={day};hot.sync();
 assert.equal(pending.length,3);
 for(const j of [2,1,0]){
   pending[j]({day:j===1?earlier:day,asof:'09:15:00',stocks:[{code:'60000'+j}]});
   await Promise.resolve();
   assert.equal(hot.watch()[0].code,'600002','a superseded response cannot change current subscriptions');
   assert.equal(hot.watch()[0].captured,'09:15:00');assert.equal(hot.watch()[0].rankDay,day)
 }
 assert.deepEqual(rebuild,[day])
}
async function minuteRelay(){
 const day='2026-12-30',stocks=Array.from({length:30},(_,i)=>({code:String(600200+i),rank:i+1,name:'样本'+i}));
 const [a,b,c]=stocks,rows=[a,b,c],title='甲',s={day,stamp:'10:00',asof:'10:00:40',up:[],down:[],yest:[],lines:{}};
 for(const {code} of rows)s.lines[code]={base:10,tick:{time:s.asof,i:30,price:10.1}};
 const nodes={},$=id=>nodes[id]??={hidden:true,dataset:{},classList:{toggle(){}},setAttribute(){}};
 const lead={c:a.code,name:a.name,time:'10:00:29',kind:'核心急涨',dir:1,span:15,rate:1};
 const followers=[b,c].map(r=>({...r,time:'10:00:40',rate:.5}));
 let stale=false;
 const env={s,$,set:(id,text)=>$(id).text=text,icon(){return ''},sign(){},pct:x=>x,esc:x=>x,num:Number.isFinite,
   reviewMode:true,seek:null,historical:null,top:30,max:30,pin:'',TRADE_TAPE:null,
   setTimeout(){},clearTimeout(){},refreshWatched(){},rebuild(){},
   compiled:{groups:new Map([[title,[[],[],[],rows]]])},watchGroups:[{title}],
   PlanMonitor:{current:new Map([[b.code,{...b,planLabel:'持仓及交易计划'}]]),risks:new Map([[b.code,{themes:[title]}]])},
   RiskReport:{expired:()=>stale?[a]:[]},flows:{state:()=>({lead,age:11,firstAge:11,spread:true,followers})},
   HotSource:{load:async()=>({day,asof:'10:00:25',stocks}),valid:()=>false}};
 const source2=['relay','sentiment'].map(f=>fs.readFileSync(__dirname+'/'+f+'.js','utf8')).join('\n');
 const hot=vm.runInNewContext(source+'\n'+source2+'\nconst timeline=Model,timeLabel=()=>s.stamp;'+
   'Model.clock=()=>({day:s.day,hm:s.stamp,time:s.asof});HotCore',env);
 hot.sync();await Promise.resolve();await Promise.resolve();hot.compile();hot.draw();
 assert.match($('pathStrip').text,/已跟涨/,'live minute must include confirmed group evidence after capture');
 assert.match($('pathStrip').text,/持仓 1 · 计划 1/);
 stale=true;hot.refreshSentiment();
 assert($('pathStrip').hidden,'a stalled live core must pause the positive path without waiting for a quote');
 stale=false;hot.draw();assert(!$('pathStrip').hidden);
 env.seek=30;hot.draw();
 assert($('pathStrip').hidden,'replay at 10:00:00 cannot use the list captured at 10:00:25')
}
function delayedRisk(){
 const day='2026-12-30',s={day},arrived=Date.parse(day+'T10:00:05+08:00');
 const sounds=[],guarded=new Map(),line={replaceChildren(){},append(){}};
 const env={s,theme:'甲',historical:null,Date:class extends Date{static now(){return arrived}},
   performance,setTimeout(){},clearTimeout(){},window:{addEventListener(){}},
   document:{hidden:true,addEventListener(){},createElement:()=>({dataset:{}})},$:()=>line,
   PlanMonitor:{guarded},Relay:{isCore:r=>r.core},alertSound:{notify:events=>sounds.push(...events)}};
 const fast=vm.runInNewContext(fs.readFileSync(__dirname+'/model.js','utf8')+'\n'+
   fs.readFileSync(__dirname+'/fast-risk.js','utf8')+'\nFastRisk',env);
 const list=Array.from({length:6},(_,i)=>({code:String(600100+i),rank:i+1,name:'样本'+i,
   core:i===1,captured:'10:00:02',rankDay:day}));
 const plans=list.slice(2,4).map((p,i)=>({...p,theme:'乙',planLabel:i?'持仓处理计划':''}));
 for(const p of plans)guarded.set(p.code,p);
 fast.configure([{title:'乙',stocks:[list[1],list[5]]},{title:'甲',stocks:[list[4]]}],plans,list);
 const floor=(j,time)=>fast.sample(s,list[j].code,{time,prev:10,price:9,down:9});
 floor(0,'10:00:01');
 floor(5,'10:00:01');
 assert.equal(fast.events.length,0,'late pre-capture quote cannot enter the hot risk log');
 assert.equal(sounds.length,0);
 for(const j of [1,2,3,4])floor(j,'10:00:01');
 assert.deepEqual(Array.from(fast.events,e=>e.c),list.slice(1,5).map(r=>r.code));
 assert(fast.events.every(e=>!e.hot&&!e.rank&&!e.reason.includes('情绪核心')));
 assert.equal(sounds.length,4);
 floor(0,'10:00:02');
 assert.equal(fast.events.at(-1).rank,1,'early quote must not consume first eligible observation');
 floor(5,'10:00:02');
 assert.equal(fast.events.at(-1).rank,6,'a background group must not consume the first eligible hot observation');
 assert.equal(sounds.length,6)
}
(async()=>{
 delayedRisk();
 await switching();
 await minuteRelay();
 for(const clock of ['Three','Model']){await verify(clock);await verify(clock,true)}
 console.log('Live hot reseals, auction, backfill and pool-only guards passed on 3s and minute charts')
})().catch(e=>{console.error(e);process.exitCode=1});
