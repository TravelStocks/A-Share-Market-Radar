// Exercise the built single file with real polling timers and local fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1610,height:1000}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(5000);
  await p.clock.install({time:new Date('2026-12-22T02:00:00Z')});
  await p.clock.pauseAt(new Date('2026-12-22T02:00:01Z'));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url()),file=u.pathname.slice('/resonance/'.length)||'index.html';
   if(u.origin==='https://radar.test'&&['index.html','history/index.json','history/2026-12-22.json.gz','history/2026-12-21.json.gz'].includes(file))
     return r.fulfill({path:path.join(root,file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('gz')?'application/octet-stream':'application/json'});
   return r.abort()
  });
  await p.addInitScript(()=>{
   const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
   window.prices={};
   const feeds={pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
    yesterday:async()=>({day:'2026-12-21',rows:[]}),
    quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,time:time()}])),
    minute:async code=>({day,code,prev:10,points:[['09:30',10],['10:00',10]]})};
   Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  });
  const $=s=>p.locator(s),click=s=>$(s).click(),tick=t=>p.clock.runFor(t),read=s=>$(s).innerText();
  const move=async prices=>{await p.evaluate(v=>Object.assign(window.prices,v),prices);await tick(3000)};
  const snap=async (s,name)=>{if(process.env.RADAR_SHOTS)await $(s).screenshot({path:path.join(process.env.RADAR_SHOTS,'relay-'+name+'.png'),animations:'disabled'})};
  const first='[data-kind="核心急跌"]',second='[data-kind="跟跌扩散"]';
  await p.goto(base);await tick(19500);
  assert.match(await read('#relay'),/核心观察/);assert(!(await $('#spotlight').isVisible()));
  await move({'002268':9.91});
  assert.equal(await $('#flashes '+first).count(),1,'overlapping themes share one flash');
  assert.equal(await $('#riskList '+first).count(),1,'one dated record for a shared leader');
  assert.match(await read('#riskList '+first),/量子科技 \/ 网络安全/);
  assert.match(await read('#relay'),/核心急跌[\s\S]*电科网安[\s\S]*-0.90%/);
  await move({'002583':9.95});
  assert.match(await read('#relay'),/跟跌 1\/2/);assert.equal(await $('#events '+second).count(),0);
  await move({'003029':9.95});
  assert.match(await read('#relay'),/跟跌扩散[\s\S]*海能达[\s\S]*吉大正元/);
  assert.equal(await $('#flashes '+second).count(),1);
  assert.equal(await $('#riskList '+second).count(),1);
  await click('#scope [data-scope="2"]');
  assert.equal(await $('#events '+first).count(),1);
  await click('#events '+first);assert.doesNotMatch(await read('#relay'),/扩散|吉大正元/);
  assert.equal(await $('#riskList '+second).count(),0,'no future followers');
  await click('#latest');await click('[data-theme="网络安全"]');
  assert.doesNotMatch(await read('#relay'),/扩散|吉大正元/);
  await click('#riskList '+second);assert.equal(await read('#subject'),'量子科技');
  await click('#clearFlash');await snap('.chartWorkspace','active');
  for(const width of [1440,1161,961,780,540,390,320]){
    await p.setViewportSize({width,height:905});
    const overflow=await $('html,#relay,#riskList,.evt.relay,.subbar').evaluateAll(es=>es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]));
    assert.deepEqual(overflow,[],width+'px '+JSON.stringify(overflow));
    if(width===390)await snap('.chartPane','mobile')
  }
  await click('#manage');
  await $('[data-core="002268"]').selectOption('no');await $('[data-core="002017"]').selectOption('yes');
  await snap('#watchEditor','editor');await click('#doneWatch');
  assert.equal(await $('#events '+first).count(),0);
  await p.reload();await tick(1200);
  assert.match(await read('#relay'),/东信和平/);assert.doesNotMatch(await read('#relay'),/电科网安/);
  await p.setViewportSize({width:1610,height:1000});
  await click('[data-theme="网络安全"]');assert.match(await read('#relay'),/电科网安/);
  await click('[data-theme="量子科技"]');await click('#manage');await click('#resetStocks');await click('#doneWatch');
  // Synthetic morning membership for the archived relay. The real 12/22
  // roster was captured after the close and is tested in test-risk-rail.
  await p.evaluate(()=>localStorage.setItem('theme-radar.hot.v1',JSON.stringify({
    day:'2026-12-22',provider:'同花顺',rankingType:'day',asof:'09:15:08',
    stocks:Array.from({length:30},(_,i)=>({rank:i+1,code:i?String(600000+i):'002268',name:i?'样本'+i:'电科网安'}))
  })));
  await p.goto(base+'?date=2026-12-22');await tick(1000);
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  await click('#scope [data-scope="2"]');
  for(const step of [3,10,60]){
    await click('[data-step="'+step+'"]');
    assert.match(await read('#events '+second),/09:48:18[\s\S]*21 秒后/);
    assert.equal(await $('#events '+second).count(),1)
  }
  await click('[data-step="3"]');await click('#events '+second);
  assert.equal(await read('#moment'),'09:48:18');assert.match(await read('#relay'),/海能达[\s\S]*吉大正元/);
  await click('#clearFlash');await snap('.chartWorkspace','archive');
  assert.match(await read('#pathStrip'),/电科网安[\s\S]*跟跌 2 只[\s\S]*已扩散/);
  assert.match(await read('#pathStrip'),/21 秒后扩散[\s\S]*海能达 已跟跌/);
  await click('#hotToggle');assert(await $('#hotDetails').isVisible());
  await click('#pathStrip');assert(!await $('#hotDetails').isVisible());
  await click('#hotToggle');assert(!await $('#pathPanel').isVisible());
  await click('#pathStrip');
  assert.match(await read('#pathPanel'),/海能达[\s\S]*吉大正元/);
  await snap('#hotCore','path');
  await click('#pathPanel [data-path-theme="量子科技"]');
  assert(!await $('#pathPanel').isVisible());
  assert.equal(await read('#moment'),'09:48:18');
  await click('#scope [data-scope="2"]');await $('#events '+first).first().click();
  assert.doesNotMatch(await read('#pathStrip'),/已扩散/);
  await p.goto(base+'?date=2026-12-21&at=09:30:15');await tick(1000);
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  await click('[data-theme="算力与半导体"]');await click('#scope [data-scope="3"]');
  const board=await read('#events');
  assert.match(board,/09:30:14\s+核心急跌\s+百傲化学/);
  assert.match(board,/09:30:15\s+核心急涨\s+顺灏股份/);
  assert(!board.includes('09:30:18'));
  assert.match(await read('#riskList'),/百傲化学[\s\S]{0,30}09:30:14/);
  assert.deepEqual(errors,[]);
  console.log('Leader, follow-through, independent edits, cross-group jump, replay, dated tape and mobile layout passed.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
