const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
let now=Date.parse('2026-12-18T10:00:41+08:00'),price=10.2;
class FakeDate extends Date {static now(){return now}}
const requests=[],minutes=[],signals=[],jobs=new Map();let job=0;
const Feeds={pools:async()=>({day:'2026-12-18',stamp:'10:00',up:[],down:[]}),yesterday:async()=>({}),
 quotes:async codes=>{requests.push([...codes]);return Object.fromEntries(codes.map(c=>[c,{time:'10:00:40',price,prev:10,open:10,up:11,down:9,high:11,low:10}]))},
 minute:async(c,day)=>{minutes.push(c);return {code:c,day,prev:10,points:[['09:30',10],['10:00',10.1]]}}};
const ctx={Date:FakeDate,console,Feeds,localStorage:{getItem(){},setItem(){}},setTimeout(fn,ms){const id=++job;if(ms===95||ms===200)Promise.resolve().then(fn);else jobs.set(id,fn);return id},clearTimeout(id){jobs.delete(id)}};
vm.runInNewContext(fs.readFileSync('model.js','utf8')+'\n'+fs.readFileSync('live.js','utf8'),ctx);
const seed={day:'2026-12-18',stamp:'10:00',up:[],down:[],yest:[],lines:{},log:[]};
const stream=ctx.marketStream(seed,()=>{},()=>{},e=>signals.push(e));
const settle=async()=>{for(let i=0;i<30;i++)await Promise.resolve()};
(async()=>{
 stream.watch([{name:'测试',code:'600001'}]);assert.equal(requests.length,0);
 stream.start();await settle();
 assert(requests.some(r=>r.includes('600001')));assert(minutes.includes('600001'));
 assert(seed.lines['600001'].frames3.some(p=>p===10.2));assert(seed.lines['600001'].p.some(p=>p===10.1));
 assert.equal(seed.up.length,0);assert.equal(seed.down.length,0);assert.equal(seed.yest.length,0);
 price=10.6;await stream.refresh();assert(signals.some(e=>e.c==='600001'&&e.kind==='涨超5%'));
 stream.watch([{name:'新增',code:'600002'}]);await settle();assert(requests.at(-1).includes('600002'));assert(!requests.at(-1).includes('600001'));assert(minutes.includes('600002'));
 stream.watch([]);await settle();const count=requests.length;await stream.refresh();assert.equal(requests.length,count);
 stream.stop();stream.watch([{name:'暂停',code:'600003'}]);await settle();assert.equal(requests.length,count);
 console.log('watch stream tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
