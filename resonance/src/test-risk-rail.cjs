// Real dated fixtures, with every browser request intercepted before it leaves the machine.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
const read=name=>fs.readFileSync(path.join(root,name));
const roster=JSON.parse(read('hot/2026-12-22.json'));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7000);
  await p.clock.install({time:new Date('2026-12-22T15:30:00Z')});
  await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin==='https://radar.test'){
    const rel=url.pathname.replace('/resonance/','');
    if(!rel)return route.fulfill({body:read('index.html'),contentType:'text/html; charset=utf-8'});
    if(['history/index.json','history/2026-12-22.json.gz','hot/latest.json','hot/2026-12-22.json'].includes(rel))
     return route.fulfill({body:read(rel),contentType:rel.endsWith('.gz')?'application/octet-stream':'application/json'});
   }
   return route.abort()
  });
  const $=q=>p.locator(q),click=q=>$(q).click();
  const rows=$('#riskList button[data-kind][data-risk]');
  const channel=key=>click('#riskRail [data-channel="'+key+'"]');
  await p.goto(base+'?date=2026-12-22');
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  // The actual file was captured at 22:45. It must not identify
  // stocks or generate any signals during this earlier replay.
  assert(roster.asof>'15:00:00');
  await $('#hotSummary').filter({hasText:'该时点未采集'}).waitFor();
  await click('#hotToggle');
  assert.equal(await $('#hotStocks button,#hotLog button,#hotLeaders button,#pathPanel button').count(),0);
  assert(!await $('#pathStrip').isVisible());
  await channel('hot');
  assert.equal(await rows.count(),0);
  await channel('all');
  // Compact repeats retain their own time and jump target. Hidden
  // duplicate labels must stay in the list's scroll container.
  const again=$('#riskList .riskRepeat').first();
  await again.waitFor();
  assert(await again.evaluate(row=>{
   const previous=row.previousElementSibling;
   return previous.dataset.stock===row.dataset.stock&&previous.dataset.kind===row.dataset.kind&&
     row.querySelector('time').innerText!==previous.querySelector('time').innerText&&
     row.getBoundingClientRect().height<previous.getBoundingClientRect().height
  }));
  assert(await p.evaluate(()=>document.documentElement.scrollHeight<=document.querySelector('#radarPage').offsetHeight+2));
  const raw=await rows.allTextContents();
  const original=await rows.count();
  await click('#riskFold');
  assert.equal(await $('#riskFold').getAttribute('aria-pressed'),'true');
  const reduced=await rows.count();assert(reduced<original,'same-kind crossings can be condensed');
  const batch=$('#riskList .riskBatch').first(),toggle=batch.locator('[data-times]');
  const batchSize=parseInt(await toggle.innerText());
  assert(batchSize>=2);
  await toggle.focus();await p.keyboard.press('Enter');
  assert.equal(await batch.locator('[data-record]').count(),batchSize);
  assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  assert.equal(await batch.locator('[data-risk="limit"]').count(),0);
  await toggle.click();
  assert.equal(await rows.count(),reduced);
  await click('#riskFold');
  assert.deepEqual(await rows.allTextContents(),raw,'switching back restores each event and its replay target');
  const repeatedTime=await again.locator('time').innerText();
  await again.focus();await p.keyboard.press('Enter');
  await $('#spotlight').waitFor();
  assert.equal(await $('#moment').innerText(),repeatedTime);
  await click('#clearFlash');
  // Inject an explicitly simulated early list for the UI interaction
  // tests. It takes precedence over the late, dated publication.
  await p.evaluate(r=>localStorage.setItem('theme-radar.hot.v1',JSON.stringify(r)),
    {...roster,asof:'09:15:03',captureMode:'simulation'});
  await p.reload();
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  await $('#hotSummary').filter({hasText:'30/30'}).waitFor();
  await rows.first().waitFor();
  const full=await rows.allTextContents();assert(full.length>0);
  const linked=['跌停扩散','风险传导','孤立拉升','退潮加速','首板集体炸板','题材退潮','核心跌停','后排无板','题材分歧','集体退潮','周期禁做'];
  const allowed=new Set(['退潮预警','集体负反馈','跌停','再跌停','深水','跌超5%','炸板','同步回落','溢价转负','快速下杀','核心急跌','跟跌扩散','持仓回撤','疑似分流','疑似假修复',...linked]);
  assert(await $('#riskList [data-kind="快速下杀"]').count()>0);
  assert((await rows.evaluateAll(es=>es.map(e=>e.dataset.kind))).every(k=>allowed.has(k)));
  await click('#scope [data-scope="4"]');
  assert.deepEqual(await rows.allTextContents(),full,'ordinary event filter must not change risk history');
  await click('#largeAlerts');
  assert.equal(await $('#largeAlerts').getAttribute('aria-pressed'),'false');
  assert.deepEqual(await rows.allTextContents(),full,'turning off transient notices must retain risk records');
  await click('#largeAlerts');
  for(const key of ['theme','plan','hot']){
   await channel(key);assert(await rows.count()>0,key+' has dated risk history');
   if(key==='plan'){
     const kinds=await rows.evaluateAll(es=>es.map(e=>e.dataset.kind));
     assert(kinds.every(k=>['退潮预警','快速下杀','炸板','跌超5%','持仓回撤','疑似分流','疑似假修复',...linked].includes(k)));
     assert(kinds.includes('集体退潮')&&kinds.includes('风险传导'),'linked theme risks remain visible under the plan filter');
     assert(kinds.includes('炸板'));
   }
   if(key==='hot')assert((await rows.allTextContents()).some(t=>roster.stocks.some(s=>t.includes(s.name))))
  }
  const row=rows.filter({hasText:'跌停'}).filter({hasText:'国光电器'}).first();
  const text=await row.innerText(),eventTime=text.match(/\b\d{2}:\d{2}(?::\d{2})?\b/)?.[0];
  assert(eventTime,'risk record exposes its event time');
  await row.click();await $('#spotlight').waitFor();
  assert.match(await $('#spotlight').innerText(),/异动回放/);
  assert.match(await $('#pin').innerText(),/国光电器/);
  const time=await $('#moment').innerText();
  const sec=t=>t.split(':').reduce((n,v)=>n*60+Number(v),0)*(t.length===5?60:1);
  assert(sec(time)>=sec(eventTime)&&sec(time)-sec(eventTime)<3,'replay locates containing 3s bucket');
  await p.waitForTimeout(400);
  const popup=await $('#spotlight').boundingBox(),workspace=await $('#mainchart').boundingBox();
  assert(popup.x>=0&&popup.x<=26&&popup.y>=0&&1000-popup.y-popup.height>=-1&&1000-popup.y-popup.height<=26,'risk popup is anchored bottom-left');
  assert(popup.x+popup.width<=workspace.x+1,'risk popup leaves the main workspace unobstructed');
  await click('#clearFlash');
  await channel('all');
  const layout=async width=>{
   await p.setViewportSize({width,height:1000});
   const graph=await $('#graph').boundingBox(),rail=await $('#riskRail').boundingBox();
   if(width===1440)assert(rail.x>=graph.x+graph.width-1,'desktop risk column is beside chart');
   else assert(rail.y>=graph.y+graph.height-1,'mobile risk column flows below chart');
   const bad=await $('html,#riskRail,#riskList').evaluateAll(es=>es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.tagName));
   assert.deepEqual(bad,[],'no horizontal overflow at '+width)
  };
  await layout(1440);await layout(390);
  await $('#track').evaluate(el=>{el.value='40';el.dispatchEvent(new Event('input',{bubbles:true}))});
  const cursor=sec(await $('#moment').innerText());
  const shown=await rows.allTextContents();
  for(const t of shown){const stamp=t.match(/\b\d{2}:\d{2}(?::\d{2})?\b/)?.[0];assert(stamp&&sec(stamp)<=cursor,'future risk hidden at cursor')}
  assert(shown.length<full.length,'earlier cursor has fewer events');
  assert.deepEqual(errors,[]);
  console.log('Risk column passed dated data, channels, isolated filters, persistent records, replay, bottom-left notices and responsive layout')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
