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
   assert.deepEqual(await list(z),[{day,stamp:'09:31',total:1,frames:1,frames3:0}]);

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

   // Both tabs now supply only new 3-second frames for the same day.
   // These must coexist with the original 10-second prices and include a
   // watch-only code absent from the public market pools.
   const fast=structuredClone(session),lag=structuredClone(session);
   Object.assign(fast.lines[code],{time:'09:30:09',frames3:[null,10.01,10.04,10.09],delays3:[null,2,2,0]});
   Object.assign(lag.lines[code],{time:'09:30:06',frames3:[null,10.02,10.06],delays3:[null,1,0]});
   fast.lines[code].extra3=[['09:30:07',10.07]];
   lag.lines[code].extra3=[['09:30:05',10.05]];
   lag.lines['600001']={base:11,p:[11],frames3:[null,11.21],delays3:[null,0]};
   assert.deepEqual(await Promise.all([save(z,fast),save(restored,lag)]),[true,true]);
   const combined=await read(z),line=combined.lines[code];
   assert.deepEqual(line.frames3,[null,10.02,10.06,10.09]);
   assert.deepEqual(line.delays3,[null,1,0,0]);
   assert.deepEqual(line.extra3,[['09:30:05',10.05],['09:30:07',10.07]]);
   assert.equal(line.time,'09:30:09');
   assert.equal(line.frames[9],10.9);
   assert.equal(line.frames[2],10.8,'slot 2 on the old grid is distinct');
   assert.equal(combined.lines['600001'].frames3[1],11.21);
   assert.deepEqual((await list(z))[0],{day,stamp:'09:31',total:2,frames:2,frames3:2});
   assert.equal((await z.evaluate(d=>localArchive.read(d),prevDay)).lines[code].frames3,undefined);
   const backfill=await restored.evaluate(({line,newer})=>localArchive.mergeLine(line,newer),{
     line,newer:{base:10,time:'09:30:11',frames3:[null,null,null,null,10.11],delays3:[null,null,null,null,1]}
   });
   assert.deepEqual(backfill.frames3,[null,10.02,10.06,10.09,10.11]);
   await restored.close();
   const afterReload=await tab();
   assert.deepEqual((await read(afterReload)).lines[code].frames3,line.frames3);

   // Simulated write failure on the second store must roll back the first store.
   await afterReload.evaluate(()=>{
     const put=IDBObjectStore.prototype.put;
     IDBObjectStore.prototype.put=function(...args){
       if(this.name==='catalog')throw new DOMException('Full','QuotaExceededError');
       return put.apply(this,args)
     }
   });
   assert.equal(await save(afterReload,{...first,stamp:'15:00'}),false);
   assert.equal((await read(z)).stamp,'09:31');
   const denied=await tab();
   await denied.evaluate(()=>Object.defineProperty(window,'indexedDB',{value:undefined}));
   assert.equal(await save(denied,first),false);
   assert.deepEqual(await list(denied),[]);
   assert.equal(await read(denied),null);
   // An intraday reload starts from the compact tail in localStorage, then
   // hydrates the earlier prices (including the previous 10s data) from IDB.
   const warm=await tab();
   for(const name of ['model.js','live.js'])await warm.addScriptTag({path:path.join(__dirname,name)});
   const summary=await warm.evaluate(async({session,code})=>{
     const key='theme-radar.session.3';
     const old=await localArchive.read(session.day);
     const l=old.lines[code];l.frames3[1792]=10.82;l.delays3[1792]=1;
     l.time='10:59:35';old.stamp='10:59';
     window.Feeds={pools:async()=>({...old}),quotes:async()=>({}),minute:async()=>null};
     const quiet=()=>{};
     const source=marketStream(old,quiet,quiet,quiet);
     await source.refresh();source.stop();
     await localArchive.read(session.day);
     const cached=JSON.parse(localStorage.getItem(key)).lines[code];
     const target=marketStream(session,quiet,quiet,quiet);
     const timeout=Date.now()+3000;
     while(!target.session.lines[code].frames3?.[1]&&Date.now()<timeout)await new Promise(r=>setTimeout(r,20));
     const r=target.session.lines[code];target.stop();
     return [cached.tail3[1].length,!cached.frames3,r.frames3[1],r.frames3[1792],r.delays3[1792],r.frames[9]]
   },{session,code});
   assert.deepEqual(summary,[44,true,10.02,10.82,1,10.9]);
   console.log('Local archive: concurrent 3s/10s samples, coverage, day isolation, reload and rollback passed.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
