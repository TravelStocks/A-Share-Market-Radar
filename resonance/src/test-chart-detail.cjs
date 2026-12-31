// Read exactly the observations available at the archive cursor.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const page=await b.newPage({viewport:{width:1400,height:930}}),errors=[];
   page.on('pageerror',e=>errors.push(String(e)));page.setDefaultTimeout(15000);
   await page.route('**/*',route=>{
     const u=route.request().url(),f=u.split('?')[0].slice(base.length)||'index.html';
     if(!u.startsWith(base)||!['index.html','history/index.json','history/2026-12-30.json.gz','hot/2026-12-30.json'].includes(f))return route.abort();
     return route.fulfill({path:path.join(root,f),contentType:f.endsWith('html')?'text/html; charset=utf-8':f.endsWith('gz')?'application/octet-stream':'application/json'})
   });
   const $=s=>page.locator(s),text=s=>$(s).innerText(),click=s=>$(s).click();
   const load=async at=>{
     await page.goto(base+'?date=2026-12-30&at='+at);
     await $('#state').filter({hasText:'历史回放'}).waitFor();
     await $('#tb [data-trend="002268"]').waitFor();
   };
   const snap=async name=>{if(process.env.RADAR_SHOTS)await $('#trendDialog').screenshot({path:path.join(process.env.RADAR_SHOTS,name+'.png'),animations:'disabled'})};
   await load('09:36:00');
   const stock=$('#tb [data-code="002268"] .stock-id button');
   await stock.focus();await page.keyboard.press('Enter');
   assert.equal(await stock.getAttribute('aria-pressed'),'true');
   assert(await stock.evaluate(el=>el===document.activeElement));
   await page.keyboard.press('Enter');
   assert.equal(await stock.getAttribute('aria-pressed'),'false');
   const sort=$('#th [data-sort="rankLabel"]');
   await sort.focus();await page.keyboard.press('Enter');
   assert(await sort.evaluate(el=>el===document.activeElement));
   await page.keyboard.press('Enter');
   await click('#tb [data-trend="002268"]');
   const plot=$('#trendPlot');
   assert.equal(await $('#trendDialog .dialogGuard').isVisible(),false);
   assert.equal((await $('#trendPlot text').allTextContents()).filter(x=>x.includes(':')).at(-1),'09:45');
   await plot.focus();await page.keyboard.press('ArrowLeft');
   assert.match(await text('#trendPoint'),/09:35:57/);
   await page.keyboard.press('Home');assert.match(await text('#trendPoint'),/09:30:00/);
   await page.keyboard.press('End');assert.match(await text('#trendPoint'),/09:36:00/);
   assert.match(await plot.getAttribute('aria-valuetext'),/09:36:00/);
   await snap('stock-open');
   await click('#trendSwitch [data-chart="k"]');
   assert.equal(await $('#trendPlot rect').count(),2);
   assert.match(await text('#trendPoint'),/09:36:00.*形成中/s);
   await plot.focus();await page.keyboard.press('ArrowLeft');
   assert.match(await text('#trendPoint'),/09:35:00/);
   assert.doesNotMatch(await text('#trendPoint'),/形成中/);
   for(const width of [1440,390,320]){
     await page.setViewportSize({width,height:780});await page.waitForTimeout(160);
     assert.match(await text('#trendPoint'),/09:35:00/);
     assert(await $('#trendDialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
     assert.match(await text('#trendPoint'),/较昨收/);
     await snap('candles-'+width)
   }
   await page.keyboard.press('End');await page.keyboard.press('ArrowRight');
   assert.match(await text('#trendPoint'),/09:36:00/);
   // Compare two names at one time without changing the main cursor.
   const name=await text('#trendName');
   await plot.focus();await page.keyboard.press('ArrowLeft');
   await click('#trendNext');
   assert.notEqual(await text('#trendName'),name);
   assert.match(await text('#trendPoint'),/09:35:00/);
   await page.keyboard.press('PageUp');
   assert.equal(await text('#trendName'),name);
   await click('#trendSwitch [data-chart="line"]');
   assert.match(await text('#trendPoint'),/09:35:00/);
   await plot.focus();await page.keyboard.press('ArrowLeft');
   await click('#trendSwitch [data-chart="k"]');
   assert.match(await text('#trendPoint'),/09:35:00/);
   await click('#trendSwitch [data-chart="line"]');
   assert.match(await text('#trendPoint'),/09:34:57/);
   await click('#trendPrev');await page.keyboard.press('PageDown');
   assert.equal(await text('#trendName'),name);
   assert.match(await text('#trendPoint'),/09:34:57/);
   await click('#closeTrend');
   assert.equal(await text('#moment'),'09:36:00');
   await load('09:36:02');assert.equal(await text('#moment'),'09:36:00','archive links never advance to a future sample');
   await click('#jumpChart');
   assert.match(await text('#traceCaption'),/量子与网络安全/);
   const graph=$('#graph');
   await graph.focus();await page.keyboard.press('ArrowLeft');await $('#tip').waitFor();
   await page.keyboard.press('Escape');assert(!await $('#tip').isVisible());
   assert.equal(await text('#moment'),'09:36:00');
   await page.keyboard.press('ArrowLeft');await page.keyboard.press('Tab');
   assert(!await $('#tip').isVisible(),'Tab should clear the crosshair');
   await load('13:00:00');await click('#tb [data-trend="002268"]');
   await plot.focus();await page.keyboard.press('ArrowLeft');
   assert.match(await text('#trendPoint'),/11:30:00/);
   await page.keyboard.press('ArrowRight');assert.match(await text('#trendPoint'),/13:00:00/);
   await click('#trendSwitch [data-chart="k"]');
   assert.match(await text('#trendPoint'),/13:00:00/);
   await plot.focus();await page.keyboard.press('ArrowLeft');
   await click('#trendSwitch [data-chart="line"]');
   assert.match(await text('#trendPoint'),/11:30:00/);
   assert.deepEqual(errors,[]);
   console.log('Stock chart, price readout, K cursor, no lookahead, mobile and lunch break passed')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})