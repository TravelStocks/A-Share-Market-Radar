// The report must follow the historical cursor, including a backwards seek.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const page=await browser.newPage({viewport:{width:1440,height:940}}),errors=[];
   page.on('pageerror',e=>errors.push(String(e)));
   page.setDefaultTimeout(6500);
   await page.clock.setFixedTime(new Date('2026-12-25T08:20:03Z'));
   await page.route('**/*',route=>{
     const file=route.request().url().split('?')[0].slice(base.length)||'index.html';
     if(!route.request().url().startsWith(base)||!['index.html','history/index.json',
       'history/2026-12-25.json.gz','history/2026-12-22.json.gz'].includes(file))return route.abort();
     return route.fulfill({path:path.join(root,file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('gz')?'application/octet-stream':'application/json'})
   });
   const $=q=>page.locator(q),read=q=>$(q).innerText(),click=q=>$(q).click();
   const load=async(day,focus,at)=>{
     await page.goto(base+'?date='+day+'&focus='+focus+'&at='+at);
     await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
     assert.equal(await read('#moment'),at)
   };
   const seek=n=>$('#track').evaluate((el,k)=>{el.value=k;el.dispatchEvent(new Event('input',{bubbles:true}))},n);
   const open=async kind=>{
     await click('#reportOpen');
     await click('[data-report="phases"]');
     if(kind)await $('#phaseKind').selectOption(kind)
   };
   await load('2026-12-25','000158','09:50:06');
   await open('强回流');
   assert.equal(await $('#phaseArea').inputValue(),'华为算力');
   assert.match(await read('.proofGrid'),/常山北明[\s\S]*待满时[\s\S]*拓维信息[\s\S]*华胜天成/);
   assert.doesNotMatch(await read('#reportContent'),/09:50:39|1\.62%|实时记录/);
   await click('#closeReport');await seek(422);await open('强回流');
   assert.match(await read('.proofNext'),/09:50:39.*题材分歧.*33 秒/);
   assert.match(await read('.proofGrid'),/\+0\.96%/);assert.doesNotMatch(await read('.proofGrid'),/1\.62%/);
   await click('#closeReport');await seek(702);await open('强回流');
   assert.match(await read('.proofGrid'),/\+1\.26%[\s\S]*\+1\.62%[\s\S]*-0\.30%/);
   assert.match(await read('.proofCount'),/可核 1\/1.*上涨 1 次/);
   for(const width of [1440,720,390,320]){
     await page.setViewportSize({width,height:860});
     for(const kind of ['强回流','']){
       await $('#phaseKind').selectOption(kind);
       const bad=await $('html,#riskReport,#reportTabs,#reportBody,#reportContent,.proofTitle,.proofGrid,.proofGrid>*,.proofRow,.proofRow>*')
          .evaluateAll(es=>es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.innerText.slice(0,28)));
       assert.deepEqual(bad,[],width+'px '+JSON.stringify(bad));
       if(process.env.RADAR_SHOTS&&[1440,390].includes(width)&&kind==='强回流')
         await $('#riskReport').screenshot({path:path.join(process.env.RADAR_SHOTS,'phase-review-'+width+'.png')})
     }
   }
   await $('#phaseArea').selectOption('');
   await $('#phaseKind').selectOption('题材分歧');
   const row=$('.proofRow').filter({hasText:'09:50:39'}).filter({hasText:'华为算力'}).first();
   await row.focus();await page.keyboard.press('Enter');
   assert.match(await read('.proofTitle'),/09:50:39/);
   assert(await page.evaluate(()=>document.activeElement.matches('[data-revisit]')));
   await page.keyboard.press('Enter');
   assert.equal(await read('#moment'),'09:50:39');
   assert.match(await read('#phaseState'),/题材分歧/);
   await seek(401);await open('强回流');
   assert.match(await read('#reportContent'),/暂无信号/);
   await click('#closeReport');
   await page.setViewportSize({width:1440,height:940});
   await load('2026-12-22','002467','09:45:00');
   await open('集体退潮');
   assert.match(await read('.proofTitle'),/09:32:03\s+集体退潮/);
   assert.match(await read('.proofGrid'),/二六三/);
   assert.match(await read('.proofNext'),/09:45:00.*题材退潮/);
   assert(!await page.evaluate(()=>localStorage.getItem('theme-radar.risk-stats.v1')));
   assert.deepEqual(errors,[]);
   console.log('Phase audit follows the cursor, archived signal clocks, core prices, filters, narrow layouts and keyboard navigation.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
