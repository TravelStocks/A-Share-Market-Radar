// Exercise the built single file with real polling timers and local fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1610,height:1000}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(5000);
  await p.clock.install({time:new Date('2026-12-22T01:34:40Z')});
  await p.clock.pauseAt(new Date('2026-12-22T01:34:41Z'));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url()),file=u.pathname.slice('/resonance/'.length)||'index.html';
   if(u.origin==='https://travelstocks.github.io'&&file==='index.html'){
     const html=fs.readFileSync(path.join(root,file),'utf8');
     return r.fulfill({contentType:'text/html; charset=utf-8',body:html.replace('const alertSound=createAlertSound();',
       'const alertSound=createAlertSound(); alertSound.notify=events=>window.sounds.push(...events.map(e=>e.kind));')})
   }
   if(u.origin==='https://radar.test'&&['index.html','history/index.json','history/2026-12-22.json.gz'].includes(file))
     return r.fulfill({path:path.join(root,file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('gz')?'application/octet-stream':'application/json'});
   return r.abort()
  });
  await p.addInitScript(()=>{
   const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
   window.prices={};window.freeze={};window.delays={};
   if(location.hostname==='travelstocks.github.io'){
     window.sounds=[];window.reads=0;
     window.fetch=async (url,options)=>{
       if(options?.method!=='HEAD'||!String(url).startsWith('history/index.json?clock='))throw Error('offline test');
       window.reads++;
       const now=Date.now()-6600;
       return new Response(null,{headers:{Date:new Date(now).toUTCString(),Age:'150',
         'X-Timer':'S'+(now/1000).toFixed(6)+',VS0,VE1'}})
     };
     window.delays=new Proxy({}, {get:(obj,c)=>6600+(obj[c]||0)});
     prices['600519']=9.01
   }
   const quoteTime=c=>new Date(Date.now()+28800000-(delays[c]||0)).toISOString().slice(11,19);
   localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify([
    {stock:'贵州茅台',stopLoss:'低于演示价 <img src=x>'},{stock:'海能达',theme:'量子科技'}]));
   localStorage.setItem('a-share-operation-plan-2026-12-21-v2',JSON.stringify([
    {stock:'海能达',theme:'量子科技',entryDay:'12/22',failureAction:'示例预案'},
    {stock:'电科网安',theme:'网络安全',entryDay:'12/22'}]));
   const feeds={pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
    yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
    quotes:async codes=>window.halt?new Promise(()=>{}):Object.fromEntries(codes.filter(c=>!freeze[c]).map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,high:Math.max(10,prices[c]||10),low:Math.min(10,prices[c]||10),time:quoteTime(c)}])),
    minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:34',10]]})};
   Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  });
  const $=s=>p.locator(s),click=s=>$(s).click(),tick=t=>p.clock.runFor(t),read=s=>$(s).innerText();
  const move=async prices=>{await p.evaluate(v=>Object.assign(window.prices,v),prices);await tick(3000)};
  const snap=async (s,name)=>{if(process.env.RADAR_SHOTS)await $(s).screenshot({path:path.join(process.env.RADAR_SHOTS,'guard-'+name+'.png'),animations:'disabled'})};


  const guard=()=>read('#guard'),pin='[data-guard-pin="600519"]',row='[data-guard-row="600519"]';
  await p.goto(base);await tick(7500);
  assert.match(await guard(),/3 只/);
  await click('#guardToggle');
  assert.equal(await $('#guardRows article').count(),3);
  assert.equal(await $('[data-guard-row="002583"]').count(),1);
  assert.match(await read('[data-guard-row="002583"]'),/持仓＋计划[\s\S]*示例预案/);
  assert.match(await read(row),/<img src=x>/);assert.equal(await $('#guard img').count(),0);
  // Stay in a stock chart while another holding drops. The live guard
  // must remain readable and never start a second alarm behind the dialog.
  await $('#tb [data-trend]').first().click();
  await move({'600519':9,'002583':10.2});
  const liveBadge=$('#trendDialog .dialogGuard');
  assert(await liveBadge.isVisible(),'intraday risk must remain visible inside a stock chart');
  assert.match(await liveBadge.innerText(),/贵州茅台.*跌停/);
  assert.equal((await liveBadge.innerText()).split('贵州茅台').length,2);
  await p.setViewportSize({width:320,height:488});
  await $('#trendDialog').evaluate(el=>el.scrollTop=el.scrollHeight);
  await tick(250);
  assert(await liveBadge.evaluate(el=>{
   const d=el.closest('dialog').getBoundingClientRect(),r=el.getBoundingClientRect();
   return r.top>=d.top&&r.bottom<=d.bottom&&el.scrollWidth<=el.clientWidth+1
  }));
  await snap('#trendDialog','risk-in-chart');
  await click('#closeTrend');await p.setViewportSize({width:1610,height:1000});
  assert.match(await read(pin),/自身跌停/);
  assert.equal(await $('#tb [data-code="600519"]').count(),0);
  await click('#largeAlerts');await click('[data-channel="hot"]');
  await click('[data-theme="机器人"]');await click('[data-step="60"]');
  assert.match(await read(pin),/自身跌停/);
  await p.evaluate(()=>{freeze['600519']=true});await tick(5600);
  assert.match(await read('#quoteCaution'),/风险待核[\s\S]*持仓 · 贵州茅台[\s\S]*上次在跌停价/);
  assert.match(await read(row),/延迟/);
  assert.match(await read('[data-holding="600519"] [data-plan-quote]'),/延迟/);
  assert.match(await read(pin),/跌停未修复[\s\S]*待核/);
  await tick(12400);
  assert.match(await read(row),/停更/);assert.match(await read(pin),/待核/);
  assert.equal(await $('#guardRows .lag').count(),1,'other quotes keep moving');
  assert.equal(await read('[data-holding="600519"] [data-plan-quote]'),'停更');
  assert.match(await read('#feedAlert'),/报价停更.*贵州茅台/);
  assert.match(await read('#feedStatus'),/持仓 1\/2\s+计划 2\/2/);
  assert(!await $('#spotlight').isVisible());
  await snap('#guard','stale');
  await click('#marketView');await tick(1000);
  assert.match(await read(pin),/待核/);
  assert.equal(await $('#tb [data-code="600519"]').count(),0);
  await click('#prevSlot');
  assert.match(await guard(),/部分报价停更 · 图表回看/);
  await p.evaluate(()=>{delete freeze['600519'];prices['600519']=9.2});await tick(5000);
  assert.match(await guard(),/风控跟随实时/);
  assert.match(await read(pin),/跌停未修复/);
  assert.doesNotMatch(await read(row),/停更/);
  assert(!await $('#feedAlert').isVisible());
  assert(!await $('#quoteCaution').isVisible());
  await tick(61000);assert.match(await read(pin),/深水/);
  await click('#guardLatest');await click('[data-guard-view="600519"]');
  assert.equal(await read('#subject'),'量子科技');
  assert.match(await read('#pin'),/贵州茅台/);assert.equal(await $('#guardRows').isVisible(),false);
  await move({'600519':9.56});await tick(1000);
  assert.match(await read(pin),/持仓回撤/);assert.doesNotMatch(await read(pin),/深水/);
  await move({'600519':9.95});
  assert.equal(await $(pin).count(),0);
  await p.evaluate(()=>{freeze['600519']=true});await tick(15100);
  assert(!await $('#quoteCaution').isVisible(),'ordinary stale prices do not imply downside risk');
  await move({'002268':9.09});
  await p.evaluate(()=>{freeze['002268']=true});await tick(5600);
  assert.match(await read('#feedAlert'),/报价停更.*贵州茅台.*5 秒无新报价.*电科网安/);
  assert.match(await read('#quoteCaution'),/交易计划 · 电科网安[\s\S]*距跌停 0\.09 元[\s\S]*关联持仓 海能达/);
  assert.match(await read('#coverage'),/实时 .*待核/);
  assert.match(await read('#tb [data-quote="002268"]'),/延迟 .*秒/);
  assert.match(await read('[data-plan="002268"] [data-plan-quote]'),/延迟/);
  assert.match(await read('[data-observe="002268"]'),/延迟/);
  await click('#coverage');
  assert.match(await read('#reportContent'),/高风险报价待核[\s\S]*电科网安/);
  await click('#closeReport');
  await click('#quoteCaution');
  assert.match(await read('#reportContent'),/高风险报价待核[\s\S]*电科网安[\s\S]*海能达/);
  await click('#closeReport');
  for(const width of [1440,390,320]){
    await p.setViewportSize({width,height:850});
    assert(await $('#quoteCaution').evaluate(el=>el.clientWidth>=el.scrollWidth-1));
    assert(await $('#coverage').isVisible());
    assert(await $('.subbar').evaluate(el=>el.clientWidth>=el.scrollWidth-1));
    if(width!==320)await snap('#guard','risk-gap-'+width)
  }
  await p.setViewportSize({width:1610,height:1000});
  await p.evaluate(()=>{delete freeze['600519'];delete freeze['002268']});
  await move({'002268':9});await tick(800);
  assert.equal(await read('#tb [data-quote="002268"]'),'');
  assert.match(await read('[data-plan="002268"] [data-plan-quote]'),/-10\.00%/);
  assert.match(await read('[data-observe="002268"]'),/-10\.00%/);
  assert.doesNotMatch(await read('#coverage'),/停更|待核/);
  assert(!await $('#quoteCaution').isVisible());
  assert.match(await guard(),/未解除/);await click('#guardToggle');
  assert.match(await read('[data-guard-pin="002583"]'),/2 个题材/);
  await click('[data-guard-view="002583"][data-guard-area="网络安全"]');
  assert.equal(await read('#subject'),'网络安全');
  assert.match(await read('#pin'),/海能达/);
  await click('#guardToggle');
  await snap('.desk','desk');
  await click('#expand');assert(await $('#mainchart #guard').isVisible());await click('#expand');
  for(const width of [1610,1350,1000,961,768,520,390,320]){
   await p.setViewportSize({width,height:850});
   const bad=await $('html,#guard,.guardHead,#guardRows,#guardRows article,#guardPins button').evaluateAll(es=>
     es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]));
   assert.deepEqual(bad,[],width+'px '+JSON.stringify(bad));
   await p.evaluate(()=>window.scrollTo(0,450));assert((await $('#guard').boundingBox()).y>=-1,'stays visible on scroll');
   if(width===390){
     await snap('#guard','mobile');
     await click('#expand');
     assert.equal(await $('#expand').getAttribute('aria-label'),'退出放大');
     const boxes=await p.evaluate(()=>['#guard','.graphhead','#graph','.player','#mainchart'].map(k=>{
       const {top,bottom}=document.querySelector(k).getBoundingClientRect();return {top,bottom}
     }));
     const [risk,head,chart,player,panel]=boxes;
     assert(head.top>=risk.bottom-1&&chart.top>=head.bottom-1&&player.bottom<=panel.bottom+1,JSON.stringify(boxes));
     await click('#expand');
     assert.equal(await $('#expand').getAttribute('aria-label'),'放大图表')
   }
  }
  await p.setViewportSize({width:1610,height:930});
  await click('#largeAlerts');
  const heldFlash='#flashes [data-stock="600519"]';
  await click('[data-theme="机器人"]');
  await move({'600519':9.4});
  assert.match(await read(heldFlash),/跌超5%[\s\S]*持仓处理计划/);
  await click('#clearFlash');await move({'600519':11});await move({'600519':10.9});
  assert.match(await read(heldFlash),/炸板[\s\S]*持仓处理计划/);
  await click('#marketView');await tick(3600);
  await click('#prevSlot');
  await p.evaluate(()=>{delays['600519']=4000});await tick(9000);
  await move({'600519':9});
  assert.match(await read(heldFlash),/严重警告[\s\S]*持仓处理计划/);
  await click('#clearFlash');await tick(5000);
  assert.equal(await $(heldFlash).count(),0,'no repeat when late quote catches up');
  await p.evaluate(()=>{delays['600519']=0});await tick(4000);
  await click('#guardLatest');await click('#reviewView');await tick(1500);
  await p.evaluate(()=>{window.halt=true});await tick(16100);
  assert.match(await guard(),/全部报价停更/);
  assert.match(await read('#spotlight'),/报价停更/);
  await tick(8000);
  assert(!await $('#spotlight').isVisible());
  assert.equal(await $('#guardRows .lag').count(),3,'even when a poll hangs');
  await p.goto(base+'?date=2026-12-22');await tick(1100);
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  assert.match(await guard(),/档案回放.*实时已暂停/);
  assert(!await $('#quoteCaution').isVisible());
  await $('#track').press('Home');
  assert.doesNotMatch(await guard(),/停更/);
  assert.equal(await $('#guardPins [data-rank="5"]').count(),0);
  await click('#guardLatest');await tick(1600);assert.doesNotMatch(await guard(),/已暂停/);
  await p.evaluate(()=>{
   const key='a-share-operation-plan-2026-12-21-v2';
   localStorage.setItem('a-share-holding-plan-2026-12-21-v1','[]');
   localStorage.setItem(key,JSON.stringify([{stock:'海能达',entryDay:'12/23'}]));
   window.dispatchEvent(new StorageEvent('storage',{key}))
  });
  assert.match(await guard(),/1 只待执行[\s\S]*海能达/);
  assert.equal(await $('#guardToggle').isDisabled(),true);
  assert.equal(await $('#guardRows article').count(),0);
  await tick(6500);
  await p.evaluate(()=>{freeze['002268']=true});await tick(16000);
  assert.match(await read('#feedAlert'),/电科网安/,'independent core heartbeat with no active plan');
  await click('#feedAlert');
  assert.match(await read('#reportContent'),/电科网安\s+002268\s*停更/);
  await click('#closeReport');
  await p.evaluate(()=>{delete freeze['002268']});await tick(4500);
  assert(!await $('#feedAlert').isVisible());
  await p.clock.fastForward(new Date('2026-12-22T06:59:51Z').getTime()-await p.evaluate(()=>Date.now()));
  await tick(16000);
  await click('#reportOpen');await click('[data-report="history"]');
  assert.match(await read('#reportContent'),/2026-12-22/,'closing summary is recorded with no user action');
  const records=await p.evaluate(()=>JSON.parse(localStorage.getItem('theme-radar.risk-stats.v1')));
  assert.equal(records.length,1);
  assert(!records[0].rows,'do not persist individual stocks in the daily summary');
  // Machine is 6.6 s fast. A fresh near-floor holding must not cause a
  // stale-feed chime during clock acquisition, or mask a later real hit.
  await p.clock.setSystemTime(new Date('2026-12-22T01:36:00Z'));
  await p.goto('https://travelstocks.github.io/resonance/');
  await tick(4700);
  assert.match(await read('#feedStatus'),/网页核时 −[56]\./);
  assert(!await $('#quoteCaution').isVisible());
  assert(!(await p.evaluate(()=>sounds)).includes('报价停更'),'fresh quote while calibrating');
  await move({'600519':9});
  assert.match(await read(pin),/自身跌停/);
  await click('#feedStatus');
  assert.match(await read('#reportContent'),/10 秒内 [1-9][\s\S]*网页核时/);
  await click('#closeReport');
  await p.evaluate(()=>{freeze['600519']=true});await tick(7000);
  assert.match(await read('#quoteCaution'),/贵州茅台[\s\S]*上次在跌停价/);
  assert.equal(await p.evaluate(()=>sounds.filter(k=>k==='报价停更').length),1);
  // In the market view an unheld review leader is still protected for
  // the linked holding. Only the supplemental quote has the new floor.
  // The earlier scenario has already saved a 15:00 close on radar.test.
  await p.addInitScript(()=>localStorage.removeItem('theme-radar.session.3'));
  // A frozen flat core is not a confirmed downside move. Use current
  // breadth to flag the linked plans only while their group is under stress.
  await p.goto(base);await tick(6600);
  await click('[data-theme="量子科技"]');
  await move({'002467':10.1,'002017':9.40,'000555':9.51,'003029':9.95,'002583':9.98,'002268':9.99});
  await p.evaluate(()=>{freeze['002467']=true});await tick(6100);
  assert(!await $('#quoteCaution').isVisible(),'one deep peer does not qualify');
  await move({'000555':9.49});
  assert.match(await read('#quoteCaution'),/二六三.*10\.10 元.*量子科技.*同组 2 只深水/);
  for(const code of ['002583','002268']){
    const pin=await read('[data-guard-pin="'+code+'"]');
    assert.match(pin,/二六三待核/);assert.doesNotMatch(pin,/禁做|退潮预警/)
  }
  assert.equal(await $('#riskList [data-stock="002467"][data-kind="跌停"]').count(),0);
  assert.doesNotMatch(await read('#cycleBar'),/当日锁定|仓位＜2成/);
  await click('#quoteCaution');
  const peerNames=await read('#reportContent');
  for(const name of ['东信和平','神州信息'])assert(peerNames.includes(name));
  await click('#closeReport');
  await move({'000555':9.6});assert(!await $('#quoteCaution').isVisible());
  await move({'000555':9.49});assert(await $('#quoteCaution').isVisible());
  await p.evaluate(()=>{delete freeze['002467']});await tick(3200);
  assert(!await $('#quoteCaution').isVisible());
  assert.doesNotMatch(await read('#guardPins'),/二六三待核/);
  await p.goto(base);await tick(6500);
  await click('[data-theme="量子科技"]');await click('#cycleBar');
  await $('#cycleStage').selectOption('range');await click('#closeCycle');
  await move({'002467':9.01,'002583':10.2});
  await click('#marketView');await tick(3300);
  // The first quote is one cent above its floor. Freeze only this
  // leader. Two linked positions have healthy prices, and an unrelated
  // position must not inherit the data warning.
  await p.evaluate(()=>{freeze['002467']=true});await tick(5200);
  for(const code of ['002583','002268']){
    const selector='[data-guard-pin="'+code+'"]';
    assert.match(await read(selector),/二六三待核/);
    assert.doesNotMatch(await read(selector),/禁做|退潮预警/);
  }
  assert.equal(await $('[data-guard-pin="600519"]').filter({hasText:'二六三待核'}).count(),0);
  await snap('#guard','linked-pins');
  await click('#guardToggle');
  for(const code of ['002583','002268']){
    const selector='[data-guard-row="'+code+'"]';
    assert.match(await read(selector),/关联核心待核 · 二六三.*距跌停 0\.01 元/);
    assert.equal(await $(selector+' .guardQuote .lag').count(),0)
  }
  await snap('#guard','linked-gap');
  await click('#guardToggle');
  await p.evaluate(()=>{delete freeze['002467']});await tick(3500);
  assert.doesNotMatch(await read('#guardPins'),/二六三待核/);
  await p.evaluate(()=>{
    const original=Feeds.quotes;
    window.checks=[];
    Feeds.recent=async code=>({day:'2026-12-22',code,points:[],complete:false});
    Feeds.floorQuote=async(code,day)=>{
      checks.push(code);
      const time=new Date(Date.now()+28800000).toISOString().slice(11,19);
      return {code,day,time,price:9,prev:10,down:9,up:11,low:9,backup:true}
    };
    Feeds.quotes=codes=>codes.includes('002467')?new Promise(()=>{}):original(codes)
  });
  await tick(6500);
  assert.deepEqual(await p.evaluate(()=>checks),['002467']);
  assert.match(await read('#fastLine'),/二六三.*跌停.*备用快照.*当日禁做/);
  assert.match(await read('[data-guard-pin="002583"]'),/禁做/);
  assert.match(await read('[data-guard-pin="002268"]'),/禁做/);
  assert.equal(await $('#tb [data-code="002467"]').count(),0);
  // Freeze two holdings, a plan and an off-chart core. The first is
  // still above deep water but its latest price was an abrupt fall.
  await p.goto(base);await tick(6600);
  const codes=['600519','002583','002268','002467'];
  await move({'600519':9.88,'002583':9.32,'002268':9.01,'002467':9.05});
  await p.evaluate(list=>list.forEach(c=>freeze[c]=true),codes);
  await tick(5700);
  const banner=await read('#quoteCaution');
  assert.match(banner,/贵州茅台/);assert.match(banner,/共 4 只/);
  assert.match(await $('[data-gap="600519"]').getAttribute('title'),/急杀.*-1\.20%/);
  assert.deepEqual((await $('[data-gap]').evaluateAll(els=>els.map(el=>el.dataset.gap))).sort(),codes.slice().sort());
  for(const width of [1440,390,320]){
    await p.setViewportSize({width,height:850});await tick(100);
    assert(await $('#quoteCaution').evaluate(el=>el.clientWidth>=el.scrollWidth-1));
    if(width!==320)await snap('#guard','multi-gap-'+width)
  }
  await p.setViewportSize({width:1440,height:850});
  await click('#quoteCaution');
  const firstReport=await read('#reportContent');
  assert.match(firstReport,/待核提醒上屏[\s\S]*10 秒内 4 条[\s\S]*超时 0 条 · 未测 0 条/);
  // A new valid price ends the old episode. A second decline hidden by
  // a modal is unmeasured until visible, then honestly marked late.
  await p.evaluate(()=>{freeze={};prices={}});await tick(4000);
  assert(!await $('#quoteCaution').isVisible());
  await move({'600519':9.89});
  await p.evaluate(()=>{freeze['600519']=true});await tick(11500);
  const covered=await read('#reportContent');
  assert.match(covered,/待核提醒上屏[\s\S]*10 秒内 4 条[\s\S]*超时 0 条 · 未测 1 条/);
  await click('#closeReport');await tick(1400);await click('#quoteCaution');
  const secondReport=await read('#reportContent');
  assert.match(secondReport,/待核提醒上屏[\s\S]*10 秒内 4 条[\s\S]*超时 1 条 · 未测 0 条/);
  if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'gap-times.json'),
    JSON.stringify([firstReport,covered,secondReport].map(t=>t.split('待核提醒上屏')[1].split('信号上屏')[0]),null,2));
  await click('#closeReport');
  await p.evaluate(()=>{freeze={}});await tick(3200);
  await p.evaluate(()=>{freeze['600519']=true});await tick(6200);
  assert(!await $('#quoteCaution').isVisible(),'a later steady quote at the same price ends a shock');
  // Simultaneous quote gaps and replay used to push the chart or player
  // below the fold on phones. The pinned guard must remain operable too.
  await p.goto(base);await tick(7500);
  await move({'600519':9,'002268':9.09});
  await p.evaluate(()=>{freeze['600519']=freeze['002268']=true});await tick(18600);
  for(const [width,height] of [[320,568],[844,390]]){
    await p.setViewportSize({width,height});await tick(250);
    await $('#prevSlot').evaluate(el=>el.click());await tick(300);
    assert.match(await guard(),/部分报价停更 · 图表回看/);
    await click('#jumpChart');await tick(400);
    const check=()=>p.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      const hit=s=>{
        const el=document.querySelector(s),b=rect(s);
        return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
      };
      return {
        chart:rect('#graph').top>=rect('#guard').bottom&&rect('.player').bottom<=innerHeight+1,
        pinned:hit('#guardLatest')&&hit('[data-guard-pin="600519"]'),
        scrollable:document.querySelector('#guard').scrollHeight>rect('#guard').height
      }
    });
    assert.deepEqual(await check(),{chart:true,pinned:true,scrollable:true},width+'px jump');
    await click('#guardToggle');await $('#guard').evaluate(el=>el.scrollTop=el.scrollHeight);await tick(200);
    assert.equal((await check()).pinned,true,width+'px scrolled');
    await click('#guardLatest');assert(!await $('#guardLatest').isVisible());
    await click('#guardToggle');await $('#guard').evaluate(el=>el.scrollTop=0);
    await click('[data-holding-alert="600519"]');await tick(400);
    assert.match(await read('#pin'),/贵州茅台/);
    assert.match(await guard(),/图表回看/);
    assert(await p.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      return rect('#graph').top>=rect('#guard').bottom&&rect('.player').bottom<=rect('#radarPage').bottom+1
    }),width+'px replay should leave controls accessible');
    if(await $('#spotlight').isVisible())await click('#clearFlash');
    await click('#guardLatest');await tick(250);
  }
  assert.deepEqual(errors,[]);
  console.log('Guard: pinning, dedup, per-stock freeze, full stall, intraday seek, market view, archives, recovery and mobile passed.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
