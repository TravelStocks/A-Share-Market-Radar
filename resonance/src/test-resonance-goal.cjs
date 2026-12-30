// Real page, locally routed quotes, exchange and browser clocks deliberately
// offset. The dated case below is a separate, immutable archived trade tape.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const base='https://radar.test/resonance/',root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   for(const correction of [true,false])await exercise(browser,correction)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
async function exercise(browser,correction){
   const p=await browser.newPage({viewport:{width:1440,height:960}});
   const errors=[];
   p.on('pageerror',e=>errors.push(String(e)));
   p.on('console',msg=>{if(/即时信号处理失败/.test(msg.text()))errors.push(msg.text())});
   p.setDefaultTimeout(6000);
   await p.clock.install({time:new Date('2026-12-22T01:29:59Z')});
   await p.clock.pauseAt(new Date('2026-12-22T01:30:00Z'));
   await p.route('**/*',route=>{
     const u=new URL(route.request().url()),file=u.pathname.slice('/resonance/'.length)||'index.html';
     if(u.origin!=='https://radar.test'||!['index.html','history/index.json','history/2026-12-21.json.gz','history/2026-12-22.json.gz','history/2026-12-25.json.gz','history/2026-12-28.json.gz','hot/2026-12-28.json'].includes(file))return route.abort();
     return route.fulfill({path:path.join(root,file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('gz')?'application/octet-stream':'application/json'})
   });
   await p.addInitScript(()=>{
     const day='2026-12-22',clock=t=>new Date(t+28800000).toISOString().slice(11,19);
     const trio=['000158','002261','600410'];
     window.snapshots=[];window.delay=0;window.values={};window.prior=0;window.lows={};
     const api={
       pools:async()=>({day,stamp:clock(Date.now()).slice(0,5),up:[],down:[]}),
       yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
       minute:async code=>({day,code,prev:10,points:[['09:30',trio.includes(code)?9.8:10]]}),
       quotes:async codes=>{
         if(window.halt)return {};
         const t=Date.now();
         const result=Object.fromEntries(codes.map(c=>{
           const open=trio.includes(c)?9.8:10,price=window.values[c]??open;
           return [c,{code:c,day,time:clock(t-window.prior),price,open,high:Math.max(open,price),low:window.lows[c]??Math.min(open,price),prev:10,up:11,down:9}]
         }));
         if(window.delay)await new Promise(resolve=>setTimeout(resolve,window.delay));
         return result
       }
     };
     Object.defineProperty(window,'Feeds',{get:()=>api,set:()=>{}});
     document.addEventListener('DOMContentLoaded',()=>{
       const el=document.getElementById('fastLine');
       new MutationObserver(()=>{if(!el.hidden)window.snapshots.push([clock(Date.now()),el.innerText])}).observe(el,{childList:true,attributes:true})
     })
   });
   const $=q=>p.locator(q),read=q=>$(q).innerText(),click=q=>$(q).click(),tick=t=>p.clock.runFor(t);
   const change=(values,delay=0,prior=0)=>p.evaluate(([values,delay,prior])=>Object.assign(window,{values,delay,prior}),[values,delay,prior]);
   await p.goto(base+'?focus=000158');await tick(6100);
   await click('[data-theme="华为算力"]');
   const high={'000158':10.12,'002261':10.11,'600410':10.10};
   await change(high);await tick(3100);
   assert.match(await read('#phaseState'),/回流启动[\s\S]*常山北明[\s\S]*拓维信息[\s\S]*华胜天成/);
   await tick(9000);assert.match(await read('#phaseState'),/强回流/);
   await click('#reportOpen');await click('[data-report="phases"]');
   await $('#phaseKind').selectOption('强回流');
   assert.match(await read('.proofTime'),/实时记录.*到达 0\.000 秒.*上屏 0\.\d{3} 秒/);
   assert.match(await read('.proofGrid'),/10\.12 · 采样/);
   assert.doesNotMatch(await read('#reportContent'),/下一信号/);
   await click('#closeReport');
   // The same exchange second is corrected on the next HTTP reply.
   // The live event is kept once on the rail, separate from the chart.
   if(correction){
     await change({...high,'000158':9.9});await tick(3000);
     const warning='#riskList [data-kind="核心回落"]';
     assert.equal(await $(warning).count(),1);
     await change(high,0,3000);await tick(3000);
     assert.equal(await $(warning).count(),1);
     assert.match(await read(warning),/曾预警，最新数据已更正/);
     assert.deepEqual(errors,[]);
     return p.close()
   }
   // A market-wide outage has no later quote to trigger a normal rebuild.
   await p.evaluate(()=>window.halt=true);await tick(5100);
   assert.match(await read('#feedAlert'),/5 秒无新报价/);
   assert.match(await read('#phaseState'),/行情待核/);
   assert.doesNotMatch(await read('#phaseState'),/强回流/);
   assert.equal(await $('#flashes [data-kind="强回流"]').count(),0);
   assert.doesNotMatch(await read('[data-theme="华为算力"]'),/强回流/);
   await p.evaluate(()=>window.halt=false);
   await click('#cycleBar');await $('#cycleStage').selectOption('range');await click('#closeCycle');
   await change({...high,'000158':9},1650,2000);
   await tick(4800);
   assert.match(await read('#fastLine'),/常山北明.*跌停.*华为算力 当日禁做/);
   assert.match(await read('#cycleBar'),/整组禁做/);
   await tick(1100);
   await click('#feedStatus');
   const log=await read('#reportContent');
   assert.match(log,/常山北明 · 跌停（到达 3.65 秒）\s*3\.\d+ 秒/);
   assert.match(log,/10 秒内 [0-9]+\/[0-9]+/);
   console.log('Synthetic browser latency',log.split('\n').filter(x=>x.includes('常山北明')||x.includes('3.6')||x.includes('10 秒内')).slice(0,6));
   await click('#closeReport');
   await change(high);await tick(68500);
   assert.match(await read('#cycleBar'),/整组禁做/);
   assert.doesNotMatch(await read('#phaseState'),/强回流/);
   await click('#cycleBar');await $('#cycleStage').selectOption('rise');await click('#closeCycle');
   assert.match(await read('#cycleBar'),/当日锁定 · 整组禁做/);
   await change({...high,'000158':10.42,'002261':9.95,'600410':9.94});
   await tick(3400);
   assert.match(await read('#phaseState'),/周期禁做/);
   assert(await $('#riskList [data-kind="题材分歧"]').count()>0);
   await change({...high,'002261':9.05},3000,2800);
   await tick(6350);assert.match(await read('#fastLine'),/迟到报价/);
   assert.equal(await $('#riskList [data-kind="逼近跌停"][data-stock="002261"]').count(),1);
   await click('#feedStatus');assert.match(await read('#reportContent'),/拓维信息 · 逼近跌停（到达 6.00 秒）\s*6\.\d+ 秒/);
   assert.match(await read('#reportContent'),/超过 5 秒至 7 秒 [1-9]/);
   assert.doesNotMatch(await read('#reportContent'),/到达已超时 [1-9]/);
   assert.match(await read('#reportContent'),/95% 的已测信号用时不超过\s*6\.\d+ 秒/);await click('#closeReport');
   // The current price never hit the floor on a poll. Only an updated
   // day low proves the touch. Do not invent a seal or a five-second hit.
   await change(high);await tick(6800);
   await click('[data-theme="量子科技"]');
   await click('#cycleBar');await $('#cycleStage').selectOption('range');await click('#closeCycle');
   await p.evaluate(()=>window.lows={'002467':9});await tick(3400);
   assert.match(await read('#fastLine'),/二六三 触跌停已撬.*首触时刻待核/);
   assert.match(await read('#cycleBar'),/当日锁定.*整组禁做/);
   assert.match(await read('#phaseState'),/首触时刻待核/);
   assert.equal(await $('#riskList [data-kind="跌停"][data-stock="002467"]').count(),0);
   await click('#feedStatus');assert.match(await read('#reportContent'),/二六三 · 触跌停已撬（首触时刻待核）\s*未测/);await click('#closeReport');
   await tick(6400);assert.equal(await $('#riskList [data-kind="触跌停已撬"][data-stock="002467"]').count(),1);
   const metrics=await p.evaluate(()=>sessionStorage.getItem('theme-radar.tab-delay.v1'));
   assert.doesNotMatch(metrics,/二六三|常山北明|002467|000158|持仓处理计划|华为算力/);
   assert(JSON.parse(metrics).rows.some(r=>r.input===6000&&r.total>=6000));
   assert(JSON.parse(metrics).rows.some(r=>r.kind==='触跌停已撬'&&r.observedOnly&&r.total===null));
   await p.reload();await tick(1400);
   await click('#feedStatus');assert.match(await read('#reportContent'),/刷新前 · 触跌停已撬（首触时刻待核）\s*未测/);
   await click('#closeReport');
   assert.match(await read('#cycleBar'),/当日锁定/);
   await p.goto(base+'?date=2026-12-22&focus=002467&at=09:32:03');await tick(1100);
   await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
   assert.equal(await read('#moment'),'09:32:03');
   await click('#feedStatus');assert.doesNotMatch(await read('#reportContent'),/刷新前|信号上屏/);await click('#closeReport');
   assert.match(await read('#archiveSummary'),/前日复盘 2026-12-21/);
   const seek=t=>$('#track').evaluate((el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))},t);
   await seek(40);assert.doesNotMatch(await read('#cycleBar'),/两成|＜2成|禁做/);
   await seek(41);assert.match(await read('#phaseState'),/集体退潮[\s\S]*二六三[\s\S]*3\/6/);
   assert.equal(await $('#phaseState span button[data-code="002467"]').count(),1);
   assert.equal((await read('#phaseState')).split('3/6')[0].split('二六三').length,2);
   assert.match(await read('#cycleBar'),/仓位＜2成/);
   assert.match(await read('#riskList [data-kind="集体退潮"] >> nth=0'),/09:32:03/);
   const note=await read('#riskList [data-kind="集体退潮"] >> nth=0');
   assert.equal(note.split('关联计划').length,2,'one plan label per theme alert');
   assert.match(note,/海能达、电科网安/);
   await seek(300);assert.match(await read('#cycleBar'),/整组禁做/);
   await seek(40);assert.equal(await $('#riskList [data-kind="集体退潮"]').count(),0);
   await seek(41);
   for(const width of [1440,1280,1024,390,320]){
     await p.setViewportSize({width,height:890});
     if(width>=1280)assert(await $('.heldRow:has(.heldEmpty) .planHeading small').evaluate(el=>
       el.offsetHeight<parseFloat(getComputedStyle(el).lineHeight)*1.5),'empty portfolio date stays on one line');
     const bad=await $('html,#guard,#phaseState,#cycleBar,#riskList,#feedStatus').evaluateAll(es=>es.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.id));
     assert.deepEqual(bad,[],width+'px '+JSON.stringify(bad));
     if(process.env.RADAR_SHOTS&&[1440,390].includes(width))await $('#mainchart').screenshot({path:path.join(process.env.RADAR_SHOTS,'goal-'+width+'.png')})
   }
   await p.setViewportSize({width:1440,height:980});
   await p.goto(base+'?date=2026-12-21&focus=002163&at=09:32:12');await tick(1100);
   await $('#archiveSummary').filter({hasText:'前日复盘 2026-12-18'}).waitFor();
   assert.equal(await read('#moment'),'09:32:12');
   assert.match(await read('#relay'),/核心急涨[\s\S]*海南发展/);
   await seek(61);assert.match(await read('#relay'),/跟涨扩散[\s\S]*海峡股份[\s\S]*欣龙控股/);
   await seek(63);assert.match(await read('#phaseState'),/回流启动[\s\S]*海南发展先动，51 秒后跟涨扩散/);
   await seek(67);assert.match(await read('#phaseState'),/核心回落[\s\S]*海南发展/);
   await p.clock.fastForward(3*24*3600000);
   await p.goto(base+'?date=2026-12-25&focus=000158&at=09:50:06');await tick(1100);
   await $('#archiveSummary').filter({hasText:'前日复盘 2026-12-24'}).waitFor();
   assert.equal(await read('#moment'),'09:50:06');
   assert.match(await read('#phaseState'),/强回流[\s\S]*常山北明[\s\S]*华胜天成[\s\S]*拓维信息/);
   if(process.env.RADAR_SHOTS)await $('#mainchart').screenshot({path:path.join(process.env.RADAR_SHOTS,'goal-huawei.png')});
   await seek(97);assert.match(await read('#phaseState'),/核心回落[\s\S]*常山北明 9 秒 -1\.36%/);
   await seek(396);assert.match(await read('#phaseState'),/回流启动[\s\S]*回落风险未解除/);
   assert.equal(await $('#phaseState').getAttribute('data-tone'),'risk');
   await seek(400);assert.doesNotMatch(await read('#phaseState'),/强回流/);
   await seek(401);assert.doesNotMatch(await read('#phaseState'),/回落风险未解除|强回流/);
   await seek(413);assert.match(await read('#phaseState'),/题材分歧[\s\S]*华胜天成 \+1\.70%、常山北明 -0\.84%/);
   await seek(435);assert.doesNotMatch(await read('#phaseState'),/核心回落/);
   await seek(436);assert.match(await read('#phaseState'),/核心回落[\s\S]*常山北明 15 秒 -0\.83%/);
   assert.match(await read('#riskList [data-kind="核心回落"] >> nth=0'),/09:51:48/);
   await seek(446);assert.match(await read('#phaseState'),/核心回落/);
   await seek(447);assert.doesNotMatch(await read('#phaseState'),/核心回落/);
   await seek(466);assert.match(await read('#phaseState'),/题材分歧/);
   await click('[data-theme="消费与老周期"]');await seek(6);
   assert.match(await read('#relay'),/核心急涨[\s\S]*峨眉山/);
   await seek(13);assert.match(await read('#relay'),/跟涨扩散[\s\S]*东方海洋[\s\S]*九阳股份/);
   await seek(15);assert.match(await read('#phaseState'),/回流启动[\s\S]*09:30:18 峨眉山.先动，21 秒后跟涨扩散/);
   await seek(18);assert.match(await read('#phaseState'),/核心回落[\s\S]*9 秒 -1\.23%/);
   await click('[data-theme="量子科技与AI安全"]');await seek(174);
   assert.match(await read('#phaseState'),/重点股深水[\s\S]*二六三 -6\.56%/);
   assert.doesNotMatch(await read('#phaseState'),/回流启动|强回流/);
   await click('[data-theme="华为算力"]');
   await click('#cycleBar');await $('#cycleStage').selectOption('fall');await click('#closeCycle');
   await seek(3934);assert.doesNotMatch(await read('#cycleBar'),/整组禁做/);
   await seek(3935);assert.match(await read('#cycleBar'),/当日锁定 · 整组禁做/);
   await seek(4801);assert.match(await read('#cycleBar'),/当日锁定 · 整组禁做/);
   await click('#historyButton');
   assert.match(await read('[data-day="2026-12-22"][data-source="cloud"] .focusCoverage'),/华胜天成\s*仅分钟/);
   assert.match(await read('[data-day="2026-12-25"][data-source="cloud"]'),/复盘股 17 只 · 分笔 17 · 仅分钟 0 · 缺行情 0/);
   assert.match(await read('[data-day="2026-12-23"][data-source="cloud"]'),/复盘股 42 只 · 分笔 9 · 仅分钟 33 · 缺行情 0/);
   await p.clock.fastForward((3*24+8)*3600000);
   await p.goto(base+'?date=2026-12-28&focus=600293&at=09:30:45');await tick(1100);
   await $('#archiveSummary').filter({hasText:'前日复盘 2026-12-25'}).waitFor();
   assert.equal(await read('#moment'),'09:30:45');
   assert.match(await read('#phaseState'),/核心回落[\s\S]*09:30:45[\s\S]*三峡新材[\s\S]*09:30:36 起题材分歧未解除/);
   await p.goto(base+'?date=2026-12-28&focus=002467&at=09:35:39');await tick(1300);
   await $('#archiveSummary').filter({hasText:'前日复盘 2026-12-25'}).waitFor();
   assert.equal(await read('#moment'),'09:35:39');
   assert.match(await read('#phaseState'),/集体退潮[\s\S]*二六三[\s\S]*6\/11/);
   // The Dec 25 review explicitly identifies this as high consolidation.
   // The first core floor takes precedence over the single-signal cap.
   assert.match(await read('#stageBadge'),/高位震荡/);
   assert.match(await read('#cycleBar'),/当日锁定.*整组禁做/);
   await $('#hotSummary').filter({hasText:'该时点未采集'}).waitFor();
   await seek(423);assert.match(await read('#cycleBar'),/整组禁做/);
   await p.goto(base+'?date=2026-12-28&focus=000158&at=10:27:15');await tick(1300);
   await $('#archiveSummary').filter({hasText:'前日复盘 2026-12-25'}).waitFor();
   assert.equal(await read('#moment'),'10:27:15');
   assert.match(await read('#phaseState'),/回流启动[\s\S]*1\/3 只高于昨收/);
   assert.doesNotMatch(await read('#phaseState'),/强回流/);
   if(process.env.RADAR_SHOTS)await $('#mainchart').screenshot({path:path.join(process.env.RADAR_SHOTS,'goal-1228.png')});
   await click('#historyButton');
   assert.match(await read('[data-day="2026-12-28"][data-source="cloud"]'),/复盘股 29 只 · 分笔 29 · 仅分钟 0 · 缺行情 0/);
   if(process.env.RADAR_SHOTS)await $('#historyDialog').screenshot({path:path.join(process.env.RADAR_SHOTS,'goal-history.png')});
   assert.deepEqual(errors,[]);
   console.log('Rendered launch, split, return, lock, latency, outlier, dated quantum retreat and responsive checks passed.')
}
