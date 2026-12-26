// Test the published bundle with an isolated browser clock, fixture roster
// and no outbound quote requests, then replay a dated tape.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(4800);
  await p.clock.install({time:new Date('2026-12-22T01:35:00Z')});
  await p.clock.pauseAt(new Date('2026-12-22T01:35:01Z'));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url()),file=u.pathname.slice('/resonance/'.length)||'index.html';
   if(u.origin==='https://radar.test'&&['index.html','history/index.json','history/2026-12-22.json.gz'].includes(file))
     return r.fulfill({path:path.join(root,file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('gz')?'application/octet-stream':'application/json'});
   return r.abort()
  });
  await p.addInitScript(groups=>{
   const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
   const holdings='a-share-holding-plan-2026-12-21-v1';
   if(!location.search){
     const lines={};
     for(const g of groups)for(const r of g.stocks)lines[r.code]={base:10,up:11,down:9,frames3:Array(70).fill(10)};
     localStorage.setItem('theme-radar.session.3',JSON.stringify({day,prevDay:'2026-12-21',stamp:'09:35',up:[],yest:[],down:[],lines,log:[]}));
     localStorage.setItem(holdings,JSON.stringify([{stock:'贵州茅台',theme:'样例组合',positionSize:'15%'},{stock:'平安银行',theme:'样例组合',positionSize:'一成半'}]))
   }else localStorage.setItem(holdings,'[]');
   window.prices={};
   window.setHoldings=(v)=>{
     localStorage.setItem(holdings,JSON.stringify(v));window.dispatchEvent(new StorageEvent('storage',{key:holdings}))
   };
   const feeds={pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
     yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
     quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,high:Math.max(10,prices[c]||10),low:Math.min(10,prices[c]||10),time:time()}])),
     minute:async code=>({day,code,prev:10,points:[['09:30',10]]})};
   Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  },require('./review-seed.json').groups);
  const $=s=>p.locator(s),click=s=>$(s).click(),tick=t=>p.clock.runFor(t),read=s=>$(s).innerText();
  const snap=async (s,name)=>{if(process.env.RADAR_SHOTS)await $(s).screenshot({path:path.join(process.env.RADAR_SHOTS,'watch-'+name+'.png'),animations:'disabled'})};
  const move=async prices=>{await p.evaluate(v=>Object.assign(window.prices,v),prices);await tick(3300)};
  const held='[data-guard-row="600519"]',cap='#exposureAlert',fall='#riskList [data-kind="持仓回撤"][data-stock="600519"]';
  await p.goto(base);await tick(6500);
  assert.deepEqual(errors,[]);
  assert.match(await read(cap),/样例组合.*30%/);
  await click(cap);
  for(const [key,value] of Object.entries({Minutes:'1',Drop:'1.5',Cap:'30',Gap:'1.5',Wait:'60'}))
    assert.equal(await $('#risk'+key).inputValue(),value);
  assert.match(await read('#capEvidence'),/2\/2.*30%/);
  await $('#riskCap').fill('31');await click('#saveRiskSettings');
  assert(!await $(cap).isVisible());
  await p.reload();await tick(5000);await click('#openRiskSettings');
  assert.equal(await $('#riskCap').inputValue(),'31');
  await click('#riskDefaults');await click('#saveRiskSettings');assert(await $(cap).isVisible());
  await click('#guardToggle');await move({'600519':10.10});await move({'600519':9.94});
  assert.match(await read(held),/持仓回撤[\s\S]*1\.58%/);
  assert.equal(await $(fall).count(),1);
  assert.match(await read('#flashes'),/持仓回撤/);
  await click('[data-step="60"]');assert.match(await read(held),/持仓回撤/);
  await move({'600519':10});assert.match(await read(held),/持仓回撤/);
  await move({'600519':10.04});assert.doesNotMatch(await read(held),/持仓回撤/);
  assert.match(await read(held),/持仓集中/);
  await click('[data-step="3"]');await click(fall);assert.match(await read('#pin'),/贵州茅台/);
  await click('#guardLatest');await click('#guardToggle');
  const groups=require('./review-seed.json').groups;
  const change=(group,v)=>Object.fromEntries(groups[group].stocks.map(r=>[r.code,v]));
  await move({...change(0,9.9),...change(2,10.1)});
  await tick(18000);
  assert.match(await read('#riskWatch [data-check="diversion"]'),/1 组/);
  assert.match(await read('#riskList [data-kind="疑似分流"]'),/量子科技[\s\S]*AI应用/);
  await click('[data-check="diversion"]');assert.match(await read('#flowEvidence'),/重叠股/);
  await snap('#riskSettings','config');
  for(const width of [1440,1024,780,540,390,320]){
    await p.setViewportSize({width,height:875});
    const bad=await $('html,#guard,.guardHead,#riskWatch,#riskSettings,.riskConfig,.riskConfig section,#riskForm,#riskList').evaluateAll(es=>
      es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]));
    assert.deepEqual(bad,[],width+'px '+JSON.stringify(bad));
    if(width===390)await snap('#riskSettings','mobile')
  }
  await p.setViewportSize({width:1440,height:950});
  await click('#closeRiskSettings');await snap('#guard','guard');
  await move({...change(0,10),...change(2,10)});await tick(34000);
  assert.doesNotMatch(await read('[data-check="diversion"]'),/1 组/);
  await p.evaluate(()=>setHoldings([{stock:'贵州茅台',positionSize:'待填'},{stock:'平安银行',positionSize:'80%'}]));
  await click('[data-check="exposure"]');assert.match(await read('#capEvidence'),/仓位待核 贵州茅台/);
  await click('#closeRiskSettings');assert(!await $(cap).isVisible());
  await p.goto(base+'?date=2026-12-22');await tick(1200);
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  const seek=async n=>$('#track').evaluate((el,k)=>{el.value=k;el.dispatchEvent(new Event('input',{bubbles:true}))},n);
  await seek(17);assert.match(await read('#cycleBar'),/15 秒观察/);
  await seek(22);assert.match(await read('#cycleBar'),/30 秒观察/);
  await seek(31);assert.equal(await $('#riskList [data-kind="疑似假修复"]').count(),0);
  await seek(32);
  const warning=$('#riskList [data-kind="疑似假修复"]').filter({hasText:'量子科技'}).first();
  assert.match(await warning.innerText(),/09:31:36/);
  await warning.click();assert.match(await read('#pin'),/电科网安/);
  await click('#cycleBar');assert.match(await read('#cyclePressure'),/疑似假修复/);
  await click('#closeCycle');await click('[data-check="repair"]');await snap('#riskSettings','repair');
  assert.match(await read('#repairEvidence'),/后排/);
  await click('#closeRiskSettings');await click('#reportOpen');
  assert.match(await read('#reportDate'),/09:31:36/);
  assert.match(await read('#reportContent'),/电科网安 · 疑似假修复\s*待满时/);
  await click('#closeReport');await seek(132);await click('#reportOpen');
  assert.match(await read('#reportContent'),/电科网安 · 疑似假修复\s*1.96%/);
  await snap('#riskReport','stats');
  for(const width of [1440,720,390,320]){
    await p.setViewportSize({width,height:840});
    for(const tab of ['feed','stats','history']){
      await click('[data-report="'+tab+'"]');
      const bad=await $('html,#riskReport,#reportBody,#reportContent,#feedStatus,#riskTools').evaluateAll(es=>
        es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id));
      assert.deepEqual(bad,[],width+'px '+tab);
      if(width===390&&tab==='stats')await snap('#riskReport','stats-mobile')
    }
  }
  assert.match(await read('#reportContent'),/还没有收盘记录/);
  await click('#closeReport');await click('#feedStatus');
  assert.match(await read('#reportContent'),/缺秒级报价/);
  assert.deepEqual(errors,[]);
  console.log('Four risk checks passed: position sizing, quote reversal, price divergence, failed rebound, settings, archive and mobile.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
