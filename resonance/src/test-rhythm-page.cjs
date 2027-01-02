// Read exactly the observations available at the archive cursor.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const page=await b.newPage({viewport:{width:1400,height:930}}),errors=[];
   page.on('pageerror',e=>{console.error(e);errors.push(String(e))});page.setDefaultTimeout(15000);
   await page.route('**/*',route=>{
     const u=route.request().url(),f=u.split('?')[0].slice(base.length)||'index.html';
     if(!u.startsWith(base)||!['index.html','history/index.json','history/2026-12-30.json.gz','hot/2026-12-30.json','history/2026-12-29.json.gz','hot/2026-12-29.json'].includes(f))return route.abort();
     return route.fulfill({path:path.join(root,f),contentType:f.endsWith('html')?'text/html; charset=utf-8':f.endsWith('gz')?'application/octet-stream':'application/json'})
   });
   const $=s=>page.locator(s),text=s=>$(s).innerText(),click=s=>$(s).click();
   const load=async (at,date='2026-12-30')=>{
     await page.goto(base+'?date='+date+'&at='+at);
     await $('#state').filter({hasText:'历史回放'}).waitFor();
     await $('#tb [data-trend="002268"]').waitFor();
   };
   const snap=async name=>{if(process.env.RADAR_SHOTS)await page.screenshot({path:path.join(process.env.RADAR_SHOTS,name+'.png'),animations:'disabled'})};
   const cells=$('#rhythmTrack button');
   await load('09:35:00','2026-12-29');
   await $('#rhythmTrack button').first().waitFor();
   console.log('12/29',await text('#subject'),await cells.allTextContents());
   await snap('morning29');
   const fixed=(await cells.allTextContents()).slice(0,3);
   assert.match(fixed[0],/分歧.*开价参考/);
   assert.match(fixed[1],/转回流 · 强.*核心回落/);
   assert.match(fixed[2],/回流 · 强.*题材分歧/);
   assert.match(await cells.nth(3).innerText(),/转分歧/);
   for(const step of [60,10,3]){
     await click('#granularity [data-step="'+step+'"]');
     assert.deepEqual((await cells.allTextContents()).slice(0,3),fixed);
   }
   await load('09:36:00');
   await $('#rhythmTrack button').first().waitFor();
   await snap('morning');
   console.log(await cells.allTextContents());
   assert.equal(await cells.count(),4);
   assert.match(await cells.first().innerText(),/开价参考/);
   assert.match(await cells.nth(1).innerText(),/09:31/);
   assert.match(await cells.nth(2).innerText(),/09:35/);
   await cells.first().click();
   assert.match(await text('#rhythmBody'),/独立竞价记录 0/);
   await click('#rhythmSwitch button:nth-child(3)');
   await snap('evidence');
   assert.match(await text('#rhythmBody'),/09:31/);
   await click('#markClimax');
   await $('#priorClimax').selectOption('yes');
   await click('#closeCycle');
   await $('#climaxNotice').waitFor();
   assert.match(await text('#climaxNotice'),/今日不接力/);
   assert(await $('#themes .noChase').isVisible());
   await load('09:30:30');
   await $('#climaxNotice').waitFor();
   assert.match(await cells.nth(1).innerText(),/滚动中/);
   assert.match(await cells.nth(2).innerText(),/未到/);
   assert.match(await cells.nth(1).innerText(),/分歧/);
   await click('#climaxNotice');
   await $('#priorClimax').selectOption('');
   await click('#closeCycle');
   assert(await $('#climaxNotice').isHidden());
   for(const width of [1920,1280,1024,768,390,320]){
     await page.setViewportSize({width,height:850});
     await $('#rhythm').scrollIntoViewIfNeeded();
     const overflow=await $('#rhythm').evaluate(b=>[b,...b.querySelectorAll('button:not([hidden]),strong')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent));
     assert.deepEqual(overflow,[],String(width)+' px overflow '+overflow);
     if(width===390)await snap('narrow');
   }
   await cells.nth(1).click();
   await snap('detail-small');
   assert(await $('#rhythmDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   assert.deepEqual(errors,[]);
   console.log('Checkpoint detail, manual climax, cursor and desktop/mobile widths passed')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
