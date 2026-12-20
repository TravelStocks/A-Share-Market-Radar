// Run with the same Playwright + Chrome setup as test-page.cjs. No remote requests.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
const day='2026-12-18',prevDay='2026-12-17',code='600376';
const row={code,name:'首开股份',tags:['机器人']};
const session={day,prevDay,stamp:'09:31',up:[row],down:[],yest:[row],lines:{[code]:{base:10,p:[10,10.5]}}};
const save=(p,s)=>p.evaluate(s=>localArchive.save(s),s);
const read=p=>p.evaluate(day=>localArchive.read(day),day);
const list=p=>p.evaluate(()=>localArchive.list());
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const ctx=await b.newContext();
   await ctx.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}));
   async function tab(){
     const p=await ctx.newPage();
     await p.goto('https://radar.test/');
     await p.addScriptTag({path:path.join(__dirname,'local_archive.js')});
     return p
   }
   const a=await tab(),z=await tab();
   assert(await save(a,session));
   assert.deepEqual(await list(a),[]); // No samples in the bundled snapshot.

   const first=structuredClone(session),older=structuredClone(session);
   const event={c:code,time:'09:30:17',j:0,kind:'炸板'};
   first.log=[event];
   Object.assign(first.lines[code],{frames:[null,null,10.7,10.3],delays:[null,null,3,0],alertSamples:[['09:30:17',10.7]]});
   Object.assign(older,{up:[],stamp:'09:30',asof:'09:30:20',log:[event]});
   Object.assign(older.lines[code],{p:[10],frames:[null,10.1,10.8],delays:[null,2,0],alertSamples:[['09:30:20',10.8]]});
   assert.deepEqual(await Promise.all([save(a,first),save(z,older)]),[true,true]);
   const saved=await read(a);
   assert.equal(saved.stamp,'09:31');assert.equal(saved.up.length,1);
   assert.deepEqual(saved.lines[code].p,[10,10.5]);
   assert.deepEqual(saved.lines[code].frames,[null,10.1,10.8,10.3]);
   assert.deepEqual(saved.lines[code].delays,[null,2,0,0]);
   assert.deepEqual(saved.lines[code].alertSamples,[['09:30:17',10.7],['09:30:20',10.8]]);
   assert.deepEqual(saved.log,[event]);
   assert.deepEqual(await list(z),[{day,stamp:'09:31',total:1,frames:1}]);

   // Live polling mutates the same object. Reading must flush the latest frame.
   await a.evaluate(async({first,code})=>{
     await localArchive.save(first);
     first.lines[code].frames[9]=10.9;
     await localArchive.save(first)
   },{first,code});
   assert.equal((await read(a)).lines[code].frames[9],10.9);
   assert(await save(a,{...session,day:prevDay,prevDay:'2026-12-16',log:[event]}));
   await a.close();
   const restored=await tab();
   assert.deepEqual((await list(restored)).map(x=>[x.day,x.frames]),[[day,1],[prevDay,0]]);
   assert.equal((await read(restored)).lines[code].frames[9],10.9);
   assert.equal(await restored.evaluate(()=>localArchive.read('2026-12-16')),null);

   // Simulated write failure on the second store must roll back the first store.
   await restored.evaluate(()=>{
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(...args){
       if(this.name==='catalog')throw new DOMException('Full','QuotaExceededError');
       return put.apply(this,args)
     }
   });
   assert.equal(await save(restored,{...first,stamp:'15:00'}),false);
   assert.equal((await read(z)).stamp,'09:31');
   const denied=await tab();
   await denied.evaluate(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
   assert.equal(await save(denied,first),false);
   assert.deepEqual(await list(denied),[]);
   assert.equal(await read(denied),null);
   console.log('Local archive: concurrent samples, day isolation, reload and rollback passed.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
