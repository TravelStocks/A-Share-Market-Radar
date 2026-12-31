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
(async()=>{
 for(const clock of ['Three','Model']){await verify(clock);await verify(clock,true)}
 console.log('Live hot reseals, auction, backfill and pool-only guards passed on 3s and minute charts')
})().catch(e=>{console.error(e);process.exitCode=1});
