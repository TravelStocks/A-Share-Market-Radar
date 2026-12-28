// Deterministic quotes in an isolated browser. All requests are intercepted.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {chromium}=require('playwright');
const base='https://radar.test/resonance/',read=name=>fs.readFileSync(path.join(__dirname,'..',name));
const html=read('index.html'),hot=JSON.parse(read('hot/2026-12-22.json'));
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1610,height:1000}}),errors=[];
  p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(String(e)));
  await p.clock.install({time:new Date('2026-12-22T02:00:00Z')});
  await p.clock.pauseAt(new Date('2026-12-22T02:00:01Z'));
  await p.route('**/*',r=>r.request().url().split('?')[0]===base?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
  await p.addInitScript(roster=>{
    localStorage.setItem('theme-radar.hot.v1',JSON.stringify(roster));
    localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify([{stock:'电科网安'},{stock:'贵州茅台'}]));
    const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
    window.prices={'002268':10.4};
    const feeds={
      pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
      yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
      quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,time:time()}])),
      minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:59',code==='002268'?10.4:10],['10:00',code==='002268'?10.4:10]]})
    };
    Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  // The original list was captured after the close. Here we exercise
  // a synthetic overlap with a roster already known before the open.
  },{...hot,asof:'09:15:00',captureMode:'simulation'});
  const $=s=>p.locator(s),click=s=>$(s).click(),tick=t=>p.clock.runFor(t);
  const move=async prices=>{await p.evaluate(v=>Object.assign(window.prices,v),prices);await tick(3000)};
  const snap=async (el,name)=>{if(process.env.RADAR_SHOTS)await $(el).screenshot({path:path.join(process.env.RADAR_SHOTS,'velocity-'+name+'.png'),animations:'disabled'})};
  await p.goto(base);await tick(8000);
  assert.equal(await $('#granularity .active').getAttribute('data-step'),'3');
  assert.match(await $('#asof').innerText(),/3 秒采样/);
  assert(!await $('#spotlight').isVisible(),'no backfill broadcast');
  await move({'002268':10.24,'002017':10.12,'002439':9.7});
  const dump='[data-kind="快速下杀"][data-stock="002268"]',up='[data-kind="快速拉升"][data-stock="002017"]';
  assert.equal(await $('#flashes '+dump).count(),1,'one notice across holding, plan, hot list and theme');
  assert.equal(await $('#flashes [data-stock="002268"]').count(),1);
  assert.match(await $('#flashes '+dump).innerText(),/持仓回撤[\s\S]*1\.54%/);
  const timings=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows);
  for(const kind of ['持仓回撤','快速下杀']){
    assert(timings.some(r=>r.kind===kind&&r.via==='卡片'&&r.total>0&&r.total<5000),'same card must measure '+kind);
  }
  assert.equal(await $('#flashes '+up).count(),1);
  assert.equal(await $('[data-kind][data-stock="002439"]').count(),0,'unrelated theme excluded');
  assert.match(await $('#flashes '+dump).innerText(),/10 秒涨速[\s\S]*-1\.54%[\s\S]*当日 \+2\.40%/);
  assert.equal(await $('#tb [data-code="002268"] .rates span').first().innerText(),'-1.54%');
  assert.equal(await $('#riskList '+dump).count(),1);
  assert.equal(await $('#riskList '+up).count(),0);
  assert.equal(await $('#tb [data-code="002268"] .rates .fast.neg').innerText(),'-1.54%');
  await click('#scope [data-scope="6"]');
  assert.equal(await $('#events .evt').count(),2);
  await snap('.lower','table');await snap('#spotlight','notice');await snap('#riskRail','rail');
  for(const key of ['theme','plan','hot','all']){
    await click('[data-channel="'+key+'"]');assert.equal(await $('#riskList '+dump).count(),1,key)
  }
  await click('[data-sort="rate10"]');await click('[data-sort="rate10"]');
  assert.equal(await $('[data-sort="rate10"]').innerText(),'10秒涨速 ↑');
  await click('#clearFlash');
  await move({'002268':10.09,'000158':9.78,'600519':9.86,'000573':10.11});
  assert.equal(await $('#flashes '+dump).count(),0,'same-direction cooldown');
  assert.equal(await $('#events '+dump).count(),1);
  for(const code of ['000158','600519','000573']){
    assert.equal(await $('#events [data-stock="'+code+'"]').count(),1,code+' tracked separately');
    assert.equal(await $('#tb [data-code="'+code+'"]').count(),0,'no changes to selected theme')
  }
  await click('#clearFlash');await tick(6000);await move({'002268':10.3});
  assert.equal(await $('#flashes [data-kind="快速拉升"][data-stock="002268"]').count(),1,'immediate reversal');
  await click('#riskList '+dump);
  assert.match(await $('#pin').innerText(),/电科网安/);
  assert.match(await $('#spotlight').innerText(),/异动回放/);
  assert.equal(await $('#moment').innerText(),'10:00:12');
  assert.equal(await $('#events [data-stock="000158"]').count(),0,'future events hidden');
  for(const width of [1610,1440,1280,1161,961,800,720,540,440,390,360,320]){
    await p.setViewportSize({width,height:910});
    const overflow=await $('html,.tablewrap,#scope,.evt,#riskList,.flash,.flashBody').evaluateAll(es=>es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]));
    assert.deepEqual(overflow,[],'overflow at '+width+' '+JSON.stringify(overflow));
    if(width===390)await snap('.lower','mobile')
  }
  await click('#clearFlash');await click('#latest');
  await move({'002467':9.87});
  assert.equal(await $('#flashes [data-kind="快速下杀"][data-stock="002467"]').count(),1,'first live tick after replay');
  await p.setViewportSize({width:1610,height:1000});
  await click('#clearFlash');await click('#marketView');await tick(800);await click('#scope [data-scope="6"]');
  await click('#events [data-stock="000158"]');
  assert.match(await $('#pin').innerText(),/常山北明/,'isolated top 30 stock can be replayed from market view');
  await click('#latest');
  await p.reload();await tick(1300);assert(!await $('#spotlight').isVisible(),'reload does not repeat signals');
  assert.deepEqual(errors,[]);
  console.log('Live velocity: alerts, cross-list isolation, reversal, sort, source tabs, history and narrow screens passed.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
