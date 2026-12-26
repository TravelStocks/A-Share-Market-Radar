const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const day='2026-12-25',code='600001',base=Date.parse(day+'T10:00:00+08:00');
let ms=0,id=0,waiting,slowPool=false;
const timers=new Map(),reads=[],pools=[],cache=new Map(),notices=[];
const setTimer=(fn,delay)=>{timers.set(++id,{fn,due:ms+delay});return id};
const settle=async()=>{for(let k=0;k<32;k++)await Promise.resolve()};
async function until(t){
 await settle();
 for(;;){
   const job=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];
   if(!job||job[1].due>t)break;
   ms=job[1].due;timers.delete(job[0]);job[1].fn();await settle()
 }
 ms=t
}
const Feeds={
 pools:async()=>{
   pools.push(ms);
   if(slowPool)await new Promise(resolve=>setTimer(resolve,7400));
   return {day,stamp:'10:00',up:[],down:[]}
 },
 quotes:async()=>{
   reads.push(ms);
   const time=Three.hms(36000+Math.floor(ms/1000)),price=10+(ms%20000)/100000;
   if(waiting)await new Promise(resolve=>waiting=resolve);
   return {[code]:{price,open:10,prev:10,time,up:11,down:9}}
 }
};
class FakeDate extends Date{static now(){return base+ms}}
const ctx={Date:FakeDate,Feeds,setTimeout:setTimer,clearTimeout:key=>timers.delete(key),
 localStorage:{getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)}};
const {Three,Ten,marketStream}=vm.runInNewContext(['model.js','live.js'].map(f=>fs.readFileSync(__dirname+'/'+f,'utf8')).join('\n')+'\n;({Three,Ten,marketStream})',ctx);
const stock={code,name:'测试股',tags:['测试']};
const session=()=>({day,up:[],down:[],yest:[stock],stamp:'10:00',lines:{[code]:{base:10,p:[10],complete:true}}});
const stream=marketStream(session(),()=>{},()=>{},e=>notices.push(e));
(async()=>{
 assert.equal(Three.times.length,4802);
 for(const [i,t] of Three.times.entries()){
   assert.equal(Three.index(t),i);assert.equal(Three.index(t,true),i)
 }
 assert.equal(Three.times[2400],'11:30:00');assert.equal(Three.times[2401],'13:00:00');
 assert.equal(Three.times[Three.back(Three.index('13:00:03'))],'11:25:03');
 assert.equal(Three.times[4801],'15:00:00');
 stream.start();await until(9500);
 slowPool=true;await until(18200);
 assert.deepEqual(pools,[0,10000]);
 assert.deepEqual(reads,[0,3000,6000,9000,12000,15000,18000],'slow pool cannot stall prices');
 const from=Three.index('10:00:00'),l=stream.session.lines[code];
 const actual=reads.map(t=>10+t/100000);
 assert.deepEqual(Array.from(l.frames3.slice(from)),actual);
 assert.deepEqual(Array.from(Three.compile(stream.session).byCode.get(code).p.slice(from,from+7)),actual);
 const i=Ten.index('10:00:00');
 assert.deepEqual(Array.from(Ten.compile(stream.session).byCode.get(code).p.slice(i,i+3)),[10,10.09,10.18]);
 assert.equal(notices.length,0);
 waiting=true;await until(26800);
 assert.equal(reads.at(-1),21000);assert.equal(reads.length,8,'no overlapping requests');
 const done=waiting;waiting=null;done();await until(27300);
 assert.equal(reads.length,9,'recover after a slow quote');
 waiting=true;await until(30600);stream.stop();
 const stopped=JSON.stringify(stream.session),count=reads.length;
 waiting();await until(50000);
 assert.equal(reads.length,count);assert.equal(JSON.stringify(stream.session),stopped,'ignore late response after stop');
 const old=session();old.stamp='13:00';
 const legacy=old.lines[code];legacy.frames=[];legacy.delays=[];
 legacy.frames[i+1]=10.16;legacy.delays[i+1]=2;
 legacy.frames[Ten.mid]=10.2;
 const r=Three.compile(old).byCode.get(code);
 assert.equal(r.p[from+2],null);assert.equal(r.p[from+3],10.16);
 assert.equal(r.bucket[from+3],36008);assert.equal(r.quality[from+4],3);
 assert.equal(r.p[from+20],null,'no stale carry over 50 seconds');
 assert.equal(r.p[Three.mid+1],null,'no carry across lunch');
 console.log('3s price clock, slow pool, slow quote, stop, legacy timing and lunch verified.')
})().catch(e=>{console.error(e);process.exitCode=1});
