const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const day='2026-12-28',now={day,hm:'16:20',time:'16:20:00'};
const snapshot=asof=>({day,asof,provider:'同花顺',rankingType:'day',
 stocks:Array.from({length:30},(_,i)=>({code:String(600100+i),rank:i+1,name:'样本'+i}))});
let local,published,requests=0,days;
const source=vm.runInNewContext(fs.readFileSync(__dirname+'/hot-source.js','utf8')+';HotSource',{
 location:{protocol:'https:'},Model:{clock:()=>now},setTimeout,clearTimeout,AbortController,
 localStorage:{getItem:key=>key.endsWith('.days.v1')?days:JSON.stringify(local),
  setItem:(key,data)=>{if(key.endsWith('.days.v1'))days=data;else local=JSON.parse(data)}},
 fetch:async url=>{
   requests++;
   if(url.startsWith('https://dq.')){
     now.time='09:15:02';
     return {ok:true,json:async()=>({status_code:0,data:{stock_list:snapshot('09:15:02').stocks.map(r=>({...r,order:r.rank}))}})}
   }
   return {ok:true,json:async()=>published}
 }
});
(async()=>{
 local=snapshot('09:15:03');published=snapshot('16:08:25');
 assert.equal((await source.load(day,true,published)).asof,local.asof);
 assert.equal(requests,0);
 local=snapshot('13:40:00');published=snapshot('09:18:00');
 assert.equal((await source.load(day,true,local)).asof,published.asof);
 published=snapshot('16:08:25');
 assert.equal((await source.load(day,true,snapshot('10:01:22'))).asof,'10:01:22');
 now.time='09:27:40';now.hm='09:27';
 assert.equal(await source.load(day,true,published),null);
 now.time='09:15:00';now.hm='09:15';
 const direct=await source.load(day,false);
 assert.equal(direct.asof,'09:15:02');assert.equal(direct.captureMode,'browser');
 assert.equal(local.asof,'09:15:02');
 const nextDay='2026-12-29';
 now.day=nextDay;now.time='09:16:04';now.hm='09:16';
 published={...snapshot('09:15:17'),day:nextDay};
 const before=requests;
 await Promise.all([source.load(nextDay,false),source.load(nextDay,false)]);
 assert.equal(requests-before,1,'same request shared between simultaneous readers');
 assert.equal(local.day,nextDay);
 published=snapshot('15:57:56');
 assert.equal((await source.load(day,true,published)).asof,'09:15:02','morning survives next day and late archive');
 assert.equal(local.day,nextDay,'replay never replaces live roster');
 assert.equal(await source.load('2026-12-27',true,published),null);
 days='corrupt';
 local=snapshot('09:15:07');
 published={...snapshot('09:15:42'),day:nextDay};
 await source.load(nextDay,false);
 assert.equal((await source.load(day,true)).asof,'09:15:07','migrate the previous format before overwriting');
 assert.equal(JSON.parse(days).length,2);
 console.log('Earliest valid ranking retained, later and future rankings excluded')
})().catch(e=>{console.error(e);process.exitCode=1});
