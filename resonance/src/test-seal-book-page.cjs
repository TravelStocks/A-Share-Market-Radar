// Only use local market fixtures. No test changes a person's saved preferences.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const base='https://radar.test/resonance/',review=require('./review-history.json')['2026-12-29'];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await b.newPage({viewport:{width:1536,height:990}}),errors=[];
   p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
   await p.clock.install({time:new Date('2026-12-30T01:45:59Z')});
   await p.clock.pauseAt(new Date('2026-12-30T01:46:00Z'));
   await p.route('**/*',r=>{
     const url=r.request().url(),file=url.slice(base.length).split('?')[0]||'index.html';
     if(!url.startsWith(base)||!['index.html','history/index.json','history/2026-12-29.json.gz'].includes(file))return r.abort();
     return r.fulfill({path:path.join(__dirname,'..',file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('.gz')?'application/octet-stream':'application/json'})
   });
   await p.addInitScript(review=>{
     localStorage.setItem('theme-radar.review.v1',JSON.stringify(review));
     const day='2026-12-30',clock=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
     window.queue=120000;window.off=false;window.stale=false;
     const price=c=>c==='002212'?(window.off?10.7:11):c==='002439'?11:10;
     const f={pools:async()=>({day,stamp:'09:46',up:[],down:[]}),
       yesterday:async()=>({day:review.day,rows:[{code:'600519',name:'贵州茅台',boards:1}]}),
       quotes:async codes=>Object.fromEntries(codes.filter(c=>c!=='002212'||!window.stale).map(code=>[code,{
         day,code,time:clock(),price:price(code),high:code==='002212'?11:price(code),low:10,prev:10,up:11,down:9,open:10,
         bid:price(code),bidLots:code==='002212'?window.queue:null,ask:0,askLots:0
       }])),
       minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:45',price(code)]]})};
     Object.defineProperty(window,'Feeds',{get:()=>f,set:()=>{}})
   },review);
   const $=s=>p.locator(s),click=q=>$(q).click(),tick=ms=>p.clock.runFor(ms);
   const row='#tb [data-code="002212"]',btn=row+' .sealChip';
   const shot=async(sel,name)=>{if(process.env.RADAR_SHOTS)await $(sel).screenshot({path:path.join(process.env.RADAR_SHOTS,'seal-'+name+'.png')})};
   await p.goto(base);await tick(6400);
   assert.deepEqual(errors,[]);
   assert.deepEqual((await $('#tb .stockRank').allTextContents()).slice(0,4),['龙头','龙头','前排','前排']);
   assert.match(await $(btn).innerText(),/12万手/);
   assert.match(await $('#tb [data-code="002439"] .sealNone').innerText(),/封单 —/);
   const original=await $('#track').inputValue();
   await p.evaluate(()=>window.queue=72000);await tick(3000);
   assert.match(await $(btn).innerText(),/7\.2万手[\s\S]*-40\.0%/);
   await shot('.members','desktop');await click(btn);
   assert.match(await $('#sealDetail').innerText(),/72,000 手/);
   assert.match(await $('#sealDetail').innerText(),/120,000 手/);
   assert.equal(await $('#sealDetail svg').count(),1);await shot('#sealDialog','details');
   await click('#closeSeal');
   await tick(3000);
   assert.match(await $(btn).innerText(),/较峰 -40\.0%/);
   for(const width of [1280,1024,390,320]){
     await p.setViewportSize({width,height:850});await tick(40);
     assert.deepEqual(await $('html,#stockSheet,.tablewrap,.sealChip').evaluateAll(es=>es.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.id,el.className,el.scrollWidth,el.clientWidth])),[],width+'px');
     if(width===390)await shot('.members','phone');
     if(width===320){
       await click(btn);await shot('#sealDialog','small');
       assert(await $('#sealDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));await click('#closeSeal')
     }
   }
   await p.setViewportSize({width:1536,height:990});
   await $('#track').evaluate((sl,v)=>{sl.value=v;sl.dispatchEvent(new Event('input',{bubbles:true}))},original);
   assert.match(await $(btn).innerText(),/12万手/);await click('#latest');
   await p.evaluate(()=>window.stale=true);await tick(7500);
   assert.match(await $(btn).innerText(),/待核/);
   await p.evaluate(()=>{window.stale=false;window.queue=36000});await tick(3100);
   assert.doesNotMatch(await $(btn).innerText(),/-50/);
   await p.evaluate(()=>window.off=true);await tick(3200);
   assert.match(await $(btn).innerText(),/回看/);await click(btn);
   assert.match(await $('#sealDetail').innerText(),/已炸板/);await click('#closeSeal');
   await p.evaluate(()=>{window.off=false;window.queue=20000});await tick(3100);
   assert.match(await $(btn).innerText(),/2万手/);assert.doesNotMatch(await $(btn).innerText(),/-44/);
   await click('[data-sort="latest"]');await click('[data-sort="rankLabel"]');
   assert.deepEqual((await $('#tb .stockRank').allTextContents()).slice(0,4),['龙头','龙头','前排','前排']);
   assert.deepEqual(errors,[]);console.log('Role ordering, book snapshots, change, missing book, replay, stale quotes, break, reseal, desktop and phone passed.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
