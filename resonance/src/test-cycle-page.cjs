// Exercise the built single file with real polling timers and local fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1610,height:1000}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(5000);
  await p.clock.install({time:new Date('2026-12-22T01:44:40Z')});
  await p.clock.pauseAt(new Date('2026-12-22T01:44:41Z'));
  await p.route('**/*',r=>{
   const u=new URL(r.request().url()),file=u.pathname.slice('/resonance/'.length)||'index.html';
   if(u.origin==='https://radar.test'&&['index.html','history/index.json','history/2026-12-22.json.gz'].includes(file))
     return r.fulfill({path:path.join(root,file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('gz')?'application/octet-stream':'application/json'});
   return r.abort()
  });
  await p.addInitScript(()=>{
   const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
   window.prices={};
   const feeds={pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
    yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
    quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,high:Math.max(10,prices[c]||10),low:Math.min(10,prices[c]||10),time:time()}])),
    minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:44',10]]})};
   Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  });
  const $=s=>p.locator(s),click=s=>$(s).click(),tick=t=>p.clock.runFor(t),read=s=>$(s).innerText();
  const move=async prices=>{await p.evaluate(v=>Object.assign(window.prices,v),prices);await tick(3000)};
  const snap=async (s,name)=>{if(process.env.RADAR_SHOTS)await $(s).screenshot({path:path.join(process.env.RADAR_SHOTS,'cycle-'+name+'.png'),animations:'disabled'})};

  await p.goto(base);await tick(7000);
  const bar=()=>read('#cycleBar'),set=(q,v)=>$(q).selectOption(v);
  assert.match(await bar(),/09:45 核查/);
  await move({'002268':9});assert.match(await bar(),/仓位＜2成/);
  await tick(12000);
  assert.match(await bar(),/整组禁做/);
  assert.match(await read('#flashes'),/整组禁做/);
  assert.equal(await $('#riskList [data-kind="题材退潮"]').filter({hasText:'量子科技'}).count(),1);
  assert(await $('.planStock.alarm [data-plan="002583"]').count());
  await click('#cycleBar');await set('#cycleStage','shock');await set('#cycleRival','none');
  assert.match(await read('#cyclePersonal'),/分流.*修复/);
  await click('#cycleManage');await set('[data-core="002583"]','catch');await set('[data-core="002268"]','lead');
  await click('#doneWatch');await click('#cycleBar');
  assert.match(await read('#cycleLeaders'),/海能达[\s\S]*三进四/);
  await click('#closeCycle');
  await move({'002268':9.1});await tick(15000);await click('#cycleBar');
  assert.match(await bar(),/电科网安 修复还需/);
  assert.match(await read('#cycleChecks'),/修复计时/);
  await snap('#cycleDialog','dialog');
  await click('#closeCycle');await snap('.chartWorkspace','warning');await tick(500);
  await move({'002467':11});assert.match(await bar(),/仓位＜2成/);
  await move({'002467':10.7,'002017':11});assert.match(await bar(),/2 只 · 接力/);
  await tick(33000);assert.match(await bar(),/仓位＜2成/);
  await tick(9000);assert.match(await bar(),/回流观察/);
  assert.equal(await $('#events [data-kind="回流观察"]').count(),1);
  await move({'002017':10.5});
  assert.doesNotMatch(await bar(),/回流观察|首板接力|后排无板/);
  assert.match(await bar(),/后排全炸/);
  await click('#cycleBar');
  assert.match(await read('#cycleFirsts'),/封板率 0%.*炸板率 100%/);
  await click('#closeCycle');
  await move({'002017':11});
  assert.match(await bar(),/回封 1/);
  await click('#cycleBar');await set('#cycleStage','range');
  assert.match(await read('#cyclePersonal'),/反弹不追/);await click('#closeCycle');
  await p.reload();await tick(2000);await click('#cycleBar');
  assert.equal(await $('#cycleStage').inputValue(),'range');
  assert.match(await read('#cycleLeaders'),/三进四/);
  await click('#closeCycle');
  await click('[data-theme="网络安全"]');await click('#cycleBar');
  assert.equal(await $('#cycleStage').inputValue(),'');await click('#closeCycle');
  await click('[data-theme="量子科技"]');
  await p.goto(base+'?date=2026-12-22');await tick(1300);
  await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
  await click('#manage');await set('[data-core="000555"]','yes');await click('#doneWatch');
  const seek=async n=>$('#track').evaluate((el,k)=>{el.value=k;el.dispatchEvent(new Event('input',{bubbles:true}))},n);
  await seek(299);assert.match(await bar(),/仓位＜2成/);
  await seek(300);assert.match(await bar(),/整组禁做/);
  await seek(330);assert.match(await bar(),/整组禁做/);
  await seek(331);assert.match(await bar(),/整组禁做/,'二六三仍在跌停，神州信息修复不能解除整组纪律');
  await seek(388);assert.match(await bar(),/整组禁做/);
  await snap('.chartWorkspace','dated');
  for(const width of [1440,1161,961,780,540,390,320]){
   await p.setViewportSize({width,height:850});
   const check=async sel=>{
     const bad=await $(sel).evaluateAll(es=>es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth]));
     assert.deepEqual(bad,[],width+'px '+JSON.stringify(bad))
   };
   await check('html,#mainchart,#cycleBar,#riskList,.evt.cycle');
   await click('#cycleBar');await check('#cycleDialog,.cycleBody,.cycleFields');
   if(width===390)await snap('#cycleDialog','mobile');
   await click('#closeCycle')
  }
  await p.setViewportSize({width:1610,height:990});await click('#marketView');
  assert(!(await $('#cycleBar').isVisible()));assert.equal(await $('#riskList [data-kind="题材退潮"]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Cycle live 09:45, recovery, relay, plan alerts, roles, settings, true dated replay and responsive layout passed.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
