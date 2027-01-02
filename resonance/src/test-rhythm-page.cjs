// Read exactly the observations available at the archive cursor.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const page=await b.newPage({viewport:{width:1400,height:930}}),errors=[];
   page.on('pageerror',e=>{console.error(e);errors.push(String(e))});page.setDefaultTimeout(15000);
   const tapes=[];
   await page.route('**/*',route=>{
     const u=route.request().url(),f=u.split('?')[0].slice(base.length)||'index.html';
     if(!u.startsWith(base)||!['index.html','history/index.json','history/2026-12-30.json.gz','hot/2026-12-30.json','history/2026-12-29.json.gz','hot/2026-12-29.json','history/2026-12-31.json.gz','hot/2026-12-31.json'].includes(f))return route.abort();
     if(f.endsWith('.json.gz'))tapes.push(f);
     return route.fulfill({path:path.join(root,f),contentType:f.endsWith('html')?'text/html; charset=utf-8':f.endsWith('gz')?'application/octet-stream':'application/json'})
   });
   const $=s=>page.locator(s),text=s=>$(s).innerText(),click=s=>$(s).click();
   const load=async (at,date='2026-12-30')=>{
     await page.goto(base+'?date='+date+'&at='+at);
     await $('#state').filter({hasText:'历史回放'}).waitFor();
     if(date==='2026-12-31')await $('#date').filter({hasText:date}).waitFor();
     else await $('#tb [data-trend="002268"]').waitFor();
   };
   const snap=async name=>{if(process.env.RADAR_SHOTS)await page.screenshot({path:path.join(process.env.RADAR_SHOTS,name+'.png'),animations:'disabled'})};
   const cells=$('#rhythmTrack button');
   const seek=async stamp=>{
     const [h,m,s]=stamp.split(':').map(Number),seconds=h*3600+60*m+s;
     const slot=seconds<=41400?(seconds-34200)/3:2401+(seconds-46800)/3;
     await $('#track').evaluate((e,value)=>{e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}))},slot);
     assert((await text('#rhythmNow')).includes(stamp),await text('#rhythmNow'))
   };
   const clip=async name=>{
     if(process.env.RADAR_SHOTS)await $('#rhythm').screenshot({path:path.join(process.env.RADAR_SHOTS,name+'.png'),animations:'disabled'})
   };
   await load('09:35:00','2026-12-29');
   await cells.first().waitFor();
   assert.equal(await cells.count(),9);
   assert.match(await cells.first().innerText(),/开价参考/);
   assert.match(await cells.nth(1).innerText(),/转回流 · 强/);
   assert.match(await text('#rhythmNow'),/分歧/);
   await clip('morning29');
   const trailDates=()=>$('#trailSummary time').allTextContents();
   assert.deepEqual(await trailDates(),['12/22','12/23','12/24','12/25','12/28']);
   assert.match(await text('#trailSummary'),/连续2日分歧/);
   await click('#trailSummary');
   assert.equal(await $('#trailDetails a').count(),6);
   assert.match(await text('#trailDetails'),/量子科技/);
   assert.match(await text('#trailDetails'),/网络安全/);
   for(const width of [1400,768,390,320]){
     await page.setViewportSize({width,height:930});
     const overflow=await $('#rhythmTrail').evaluate(b=>[b,...b.querySelectorAll('summary,.trailDay,a')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent));
     assert.deepEqual(overflow,[],width+'px '+overflow);
     await clip('trail'+width)
   }
   await page.setViewportSize({width:1400,height:930});
   await click('#trailSummary');
   assert.equal(tapes.length,1);
   await seek('13:42:00');
   const playingCell=cells.nth(6);
   assert.match(await playingCell.innerText(),/13:42:00/);
   await seek('13:42:03');
   assert.match(await playingCell.innerText(),/13:42:03/);
   await seek('10:12:00');
   assert.equal(await cells.nth(3).getAttribute('aria-current'),'step');
   const fixed=(await cells.allTextContents()).slice(0,3);
   for(const step of [60,10,3]){
     await click('#granularity [data-step="'+step+'"]');
     assert.deepEqual((await cells.allTextContents()).slice(0,3),fixed);
   }
   const cuts=['09:37:00','09:54:00','10:12:00','11:09:00','13:17:00','13:42:00','14:12:00','14:51:00'];
   for(let i=1;i<=8;i++){
     await seek(cuts[i-1]);
     assert.equal(await cells.nth(i).getAttribute('aria-current'),'step');
     assert.equal(await $('#rhythmTrack [data-state=future]').count(),8-i);
     assert.match(await cells.nth(i).innerText(),/分歧|回流/);
     assert.match(await text('#rhythmNow'),/分歧|回流/);
     console.log(cuts[i-1],(await cells.nth(i).textContent()),await $('#rhythmNow').textContent());
     if(i===6){await clip('midday29');await snap('layout29')}
   }
   await seek('14:59:57');
   assert(await $('#rhythmDay').isHidden());
   assert.equal(await $('.rhBadge').count(),0);
   await seek('15:00:00');
   assert.match(await text('#rhythmDay'),/今日定调.*强回流/s);
   assert.equal(await $('.rhBadge').count(),4);
   assert.match(await text('#themes .active .rhBadge'),/强回流/);
   await snap('close-desktop');
   await click('#rhythmDay');
   assert.match(await text('#rhythmBody'),/盘中 8 段/);
   assert.match(await text('#rhythmBody'),/较开盘/);
   await snap('close-detail');
   await click('#rhythmSwitch button:nth-child(2)');
   assert.match(await text('#rhythmBody'),/09:30–09:40/);
   await click('.rhDayTab');
   assert.match(await text('#rhythmBody'),/今日定调/);
   await click('#closeRhythm');
   for(const step of [60,10,3]){
     await click('#granularity [data-step="'+step+'"]');
     assert.match(await text('#rhythmDay'),/强回流/);
   }
   assert.equal(await $('#rhythmTrack [data-state=done]').count(),9);
   await clip('close29');
   const all=await cells.allTextContents();
   assert.deepEqual(all.slice(0,3),fixed);
   await seek('11:30:00');
   assert(await $('#rhythmDay').isHidden());
   assert.equal(await $('.rhBadge,.rhDayTab').count(),0);
   assert.equal(await $('#rhythmTrack [data-state=future]').count(),4);
   await seek('13:00:03');
   assert.equal(await cells.nth(5).getAttribute('aria-current'),'step');
   assert.deepEqual((await cells.allTextContents()).slice(0,5),all.slice(0,5));
   await seek('09:35:00');
   assert.equal(await $('#rhythmTrack [data-state=future]').count(),7);
   await click('#play');
   await page.waitForFunction(()=>!document.querySelector('#rhythmNow').textContent.includes('09:35:00'));
   await click('#play');
   await click('#themes [data-theme="光通信与硬件"]');
   assert.match((await cells.allTextContents()).join(' '),/仅组内/);
   await load('13:02:15','2026-12-31');
   await click('#themes [data-theme="数字经济与网络安全"]');
   assert.deepEqual(await trailDates(),['12/24','12/25','12/28','12/29','12/30']);
   assert.deepEqual(await $('#trailSummary .trailDay b').allTextContents(),['强回流','弱分歧','中分歧','强回流','弱分歧']);
   await click('#trailSummary');
   const lastURL=new URL(await $('#trailDetails a').last().getAttribute('href'),base);
   assert.equal(lastURL.searchParams.get('theme'),'量子与网络安全');
   await click('#trailSummary');
   await click('#themes [data-theme="锂电池"]');
   assert.match(await text('#trailSummary'),/未列入/);
   assert.equal(tapes.length,2);
   console.log('minute replay',await text('#rhythmNow'),await cells.nth(5).innerText());
   await clip('minute31');
   assert.match(await text('#rhythmNow'),/分钟 13:02/);
   assert.match(await cells.nth(5).innerText(),/分歧|回流/);
   await page.goto(lastURL.href);
   await $('#subject').filter({hasText:'量子与网络安全'}).waitFor();
   await $('#rhythmDay').filter({hasText:'弱分歧'}).waitFor();
   assert.equal(await text('#date'),'2026-12-30');
   assert.deepEqual(await trailDates(),['12/23','12/24','12/25','12/28','12/29']);
   await load('09:36:00');
   await cells.first().waitFor();
   await clip('morning30');
   await seek('15:00:00');
   console.log('closing read',await text('#rhythmDay'));
   assert.match(await text('#rhythmDay'),/弱分歧/);
   await click('#themes [data-theme="机器人"]');
   assert.match(await text('#rhythmDay'),/强分歧/);
   assert.match(await text('#trailSummary'),/上日合组/);
   assert.match(await $('#trailSummary .trailDay b').last().innerText(),/[*]$/);
   await click('#themes [data-theme="量子与网络安全"]');
   assert.match(await text('#rhythmDay'),/弱分歧/);
   await clip('close30');
   await seek('09:36:00');
   await cells.first().click();
   assert.match(await text('#rhythmBody'),/独立竞价记录 0/);
   await click('#rhythmSwitch button:nth-child(2)');
   assert.match(await text('#rhythmBody'),/09:30–09:40/);
   await click('#rhythmSwitch button:nth-child(7)');
   assert.match(await text('#rhythmBody'),/未到/);
   assert.equal(await $('.rhList').count(),0);
   await click('#rhythmSwitch button:last-child');
   assert.match(await text('#rhythmBody'),/盘中回放/);
   await click('#markClimax');
   await $('#priorClimax').selectOption('yes');
   await click('#closeCycle');
   await $('#climaxNotice').waitFor();
   assert.match(await text('#climaxNotice'),/今日不接力/);
   assert(await $('#themes .noChase').isVisible());
   await load('09:30:30');
   await $('#climaxNotice').waitFor();
   assert.equal(await cells.nth(1).getAttribute('aria-current'),'step');
   assert.match(await cells.nth(2).innerText(),/未到/);
   assert.match(await cells.nth(1).innerText(),/分歧/);
   await click('#climaxNotice');
   await $('#priorClimax').selectOption('');
   await click('#closeCycle');
   assert(await $('#climaxNotice').isHidden());
   await seek('15:00:00');
   for(const width of [1920,1540,1390,1350,1280,1200,1100,1024,768,640,445,390,320]){
     await page.setViewportSize({width,height:850});
     await $('#rhythm').scrollIntoViewIfNeeded();
     const overflow=await $('#rhythm').evaluate(b=>[b,...b.querySelectorAll('button:not([hidden]),strong')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent));
     if([1280,768,445,390,320].includes(width))await clip('width'+width);
     assert.deepEqual(overflow,[],String(width)+' px overflow '+overflow);
     if(width===390)await snap('narrow');
   }
   await click('#rhythmDay');
   await snap('detail-small');
   assert(await $('#rhythmDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   assert.deepEqual(errors,[]);
   console.log('Checkpoint detail, manual climax, cursor and desktop/mobile widths passed')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
