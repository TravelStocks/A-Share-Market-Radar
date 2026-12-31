// Exercise the built page using deterministic exchange times. Never contact a quote service.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const pageHTML=fs.readFileSync(path.join(__dirname,'../index.html'));
const base='https://radar.test/resonance/';
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await b.newPage({viewport:{width:1420,height:940}}),errors=[];
   p.on('pageerror',e=>errors.push(String(e)));
   p.setDefaultTimeout(4500);
   await p.clock.install({time:new Date('2026-12-22T02:00:00Z')});
   await p.clock.pauseAt(new Date('2026-12-22T02:00:01Z'));
   await p.route('**/*',r=>r.request().url()===base?
     r.fulfill({body:pageHTML,contentType:'text/html; charset=utf-8'}):r.abort());
   await p.addInitScript(()=>{
     const day='2026-12-22';
     const time=()=>new Date(Date.now()+8*3600000).toISOString().slice(11,19);
     window.prices={};
     // Exercise a single-stock floor independently of the new quantum
     // risk watch. Group escalation is covered in test-resonance-goal.cjs.
     localStorage.setItem('theme-radar.edits.v1',JSON.stringify([{id:'量子科技',hide:[],add:[],core:{'002467':false}}]));
     const feeds={
       pools:async()=>({day,stamp:time().slice(0,5),up:window.pool||[],down:[]}),
       yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3,tags:['量子科技']}]}),
       quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,time:time(),high:prices[c]||10,low:prices[c]||10}])),
       minute:async code=>({code,day,prev:10,points:[['09:30',10],['09:55',10],['09:56',10],['10:00',10]]})
     };
     Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}});
   });
   const $=q=>p.locator(q),click=q=>$(q).click(),tick=n=>p.clock.runFor(n);
   const shots=process.env.RADAR_SHOTS;
   const frame=async name=>{if(shots){await p.waitForTimeout(450);await p.screenshot({path:path.join(shots,name+'.png')})}};
   const fresh=async prices=>{
     await p.evaluate(x=>window.prices=x,prices);
     await click('#refresh');await tick(850)
   };
   const flash=$('#spotlight'),kinds=()=>$('#flashes article').evaluateAll(nodes=>nodes.map(n=>n.dataset.kind));
   const verifyStyle=async(kind,risk,ms)=>{
     const card=$('#flashes [data-kind="'+kind+'"]').first();
     assert.equal(await card.getAttribute('data-risk'),risk);
     assert.equal(await card.evaluate(el=>el.style.getPropertyValue('--hold')),ms+'ms')
   };
   await p.goto(base);await tick(1600);
   assert.equal(await flash.isVisible(),false,'opening must not rebroadcast the day');
   await fresh({'002268':10.56,'002368':9}); // second stock belongs to another theme
   assert.deepEqual(errors,[]);
   assert.deepEqual(await kinds(),['涨超5%']);
   await verifyStyle('涨超5%',null,3200);
   assert.match(await flash.innerText(),/电科网安/);
   await tick(3100);assert.equal(await flash.isVisible(),false);
   await fresh({'002268':10.56,'002467':9});
   assert.deepEqual(await kinds(),['跌停'],'limit takes priority over a simultaneous -5% crossing');
   assert.match(await flash.innerText(),/二六三/);assert.match(await flash.innerText(),/-10\.00%/);
   await frame('live-down');
   const layout=async()=>{
     const r=await flash.boundingBox(),v=p.viewportSize();
     const bottom=v.height-r.y-r.height;
     assert(r.x>=0&&r.x<=26&&bottom>=-1&&bottom<=26&&r.y>=0,'bottom-left viewport anchor '+JSON.stringify({r,v}));
     const chart=await $('#mainchart').boundingBox();
     if(v.width>960)assert(r.x+r.width<=chart.x+1,'not covering the main workspace');
     const cards=await $('#flashes article').evaluateAll(nodes=>nodes.map(el=>({
       x:el.offsetLeft+el.offsetParent.getBoundingClientRect().left,width:el.offsetWidth,
       risk:!!el.dataset.risk,size:parseFloat(getComputedStyle(el.querySelector('.flashBody b')).fontSize)
     })));
     for(const card of cards){
       assert(card.x>=0&&card.x<=26&&card.x+card.width<=v.width,'all alerts remain left-aligned');
       if(card.risk)assert(card.size>=18,'readable negative stock name');
       else assert(card.size<=30,'restrained positive typography')
     }
     const overflow=await flash.evaluate(el=>[el,...el.querySelectorAll('.flash,.flashBody')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>[x.className,x.scrollWidth,x.clientWidth]));
     assert.deepEqual(overflow,[],'alert overflow at '+v.width+'px '+JSON.stringify(overflow))
   };
   await layout();
   await fresh({'002268':10.56,'002467':9,'002017':9.45});
   assert.deepEqual(await kinds(),['跌停','跌超5%']);
   await verifyStyle('跌停','limit',8000);await verifyStyle('跌超5%','drop',3200);
   await tick(3500);assert.deepEqual(await kinds(),['跌停']);
   await tick(3450);assert.equal(await flash.isVisible(),false,'auto dismiss after 8s');
   assert.equal(await $('#riskList [data-risk="limit"][data-stock="002467"]').count(),1,'keep one record after fading');
   assert.equal(await $('#riskList [data-kind="涨超5%"]').count(),0);
   // Let the simultaneous two-theme divergence and velocity alerts from
   // these previous moves expire before exercising the isolated board path.
   await fresh({});await tick(16000);
   await fresh({'002583':11});
   assert((await kinds()).includes('涨停'));
   await verifyStyle('涨停',null,8000);
   await layout();await frame('live-up');
   await fresh({'002583':10.7});
   assert((await kinds()).includes('炸板'));assert(!(await kinds()).includes('涨停'));
   await verifyStyle('炸板','break',5000);
   await fresh({'002583':11});
   assert((await kinds()).includes('回封'));
   await verifyStyle('回封',null,8000);
   await p.keyboard.press('Escape');assert(!await flash.isVisible());
   await fresh({'002583':11});assert(!await flash.isVisible(),'no repeated crossing');
   await p.evaluate(()=>window.pool=[{code:'003029',name:'吉大正元',tags:['量子科技'],first:'09:30:01',limit:11,sealed:true}]);
   await fresh({'002583':11,'003029':11});
   assert(!(await kinds()).includes('涨停'),'stale first touch is not a new seal');
   await click('#largeAlerts');assert.equal(await $('#largeAlerts').getAttribute('aria-pressed'),'false');
   await fresh({'002583':11,'003029':11,'603232':9});
   assert(!await flash.isVisible());
   assert.equal(await $('#events [data-kind="跌停"][data-stock="603232"]').count(),1);
   assert.equal(await $('#riskList [data-kind="跌停"][data-stock="603232"]').count(),1,'record live risks with large text off');
   await p.reload();await tick(1250);assert.equal(await $('#largeAlerts').getAttribute('aria-pressed'),'false');
   await click('#largeAlerts');
   await click('[data-scope="5"]');
   assert.equal(await $('#events .evt:not([data-risk])').count(),0);
   const row='#events .major[data-kind="跌停"][data-stock="002467"]';
   await $(row).first().click();assert.match(await flash.innerText(),/异动回放/);
   await verifyStyle('跌停','limit',8000);
   assert.match(await $('#pin').innerText(),/二六三/);
   for(const width of [1440,960,768,390,320]){
     await p.setViewportSize({width,height:850});await layout();
     if(width===390)await frame('mobile-down')
   }
   await click('#clearFlash');assert(!await flash.isVisible());
   await click('[data-scope="3"]');
   await click('#latest');await p.setViewportSize({width:1350,height:910});
   await fresh({'002268':10.6,'002017':10.7,'003029':10.6,'603232':10.7,'000555':11});
   assert.equal((await kinds()).length,3);
   assert.equal((await kinds())[0],'涨停','the limit must outrank simultaneous threshold alerts');
   assert(await $('#flashCount').isVisible());await layout();
   await tick(3350);assert((await kinds()).includes('涨停'));
   assert((await kinds()).length>1,'queued alerts fill free slots');
   await click('[data-theme="网络安全"]');assert(!await flash.isVisible());
   assert.equal(await $('[data-plan]').count(),3);
   await click('[data-theme="AI应用"]');
   await fresh({'002583':11,'002268':9.4,'002467':9});
   assert.equal(await $('.planStock.alarm').count(),2);
   assert.equal(await $('.alarm [data-plan="000573"]').count(),0);
   const positive=$('#flashes [data-stock="002583"]');
   assert.match(await positive.innerText(),/严重警告/);
   assert.match(await positive.innerText(),/\+10\.00%/);
   assert.match(await positive.innerText(),/量子科技.*电科网安走弱.*二六三.*跌停/);
   await click('#clearFlash');
   await fresh({'002583':9,'000573':9,'002268':9});
   assert.deepEqual(await kinds(),['退潮预警','退潮预警','退潮预警'],'plans are monitored even on unrelated themes');
   await verifyStyle('退潮预警','critical',12000);
   assert.match(await flash.innerText(),/严重警告/);assert.match(await flash.innerText(),/计划股自身跌停/);
   assert.equal(await $('.planStock.alarm').count(),3);
   assert.equal(await $('#events [data-risk="critical"]').count(),0,'separate plan alerts from the selected theme');
   await layout();
   for(const [width,height] of [[1920,900],[1670,865],[1280,720],[390,844],[320,568],[844,390]]){
     await p.setViewportSize({width,height});await layout()
   }
   await p.setViewportSize({width:1350,height:910});
   await fresh({'002583':9,'000573':9,'002268':9});
   await tick(11400);
   assert(!await flash.isVisible(),'a sustained warning does not restart the dismissal timer');
   assert.equal(await $('.planStock.alarm').count(),3,'the plan remains highlighted after the large notice fades');
   await click('[data-plan-alert="000573"]');await verifyStyle('退潮预警','critical',12000);
   assert.match(await $('#pin').innerText(),/粤宏远/);assert.match(await $('#subject').innerText(),/机器人/);
   await click('#clearFlash');await click('#latest');
   const changePlan=async rows=>p.evaluate(rows=>{
     const key='a-share-operation-plan-2026-12-21-v2';
     localStorage.setItem(key,JSON.stringify(rows));window.dispatchEvent(new StorageEvent('storage',{key}))
   },rows);
   await changePlan([{stock:'贵州茅台',theme:'量子科技'},{stock:'三未信安',theme:'量子科技'}]);
   await tick(1100);
   assert.equal(await $('[data-plan]').count(),1,'edited plans respect the 20cm exclusion');
   await click('[data-plan="600519"]');
   assert.match(await $('#pin').innerText(),/贵州茅台/);
   assert.equal(await $('#tb tr[data-code="600519"]').count(),0,'a plan-only name does not alter the ladder');
   await changePlan([{stock:'海能达',entryDay:'12/23'}]);await tick(1000);
   assert(!await $('#plans').isVisible(),'a different execution day never generates warnings');
   const changeHoldings=async rows=>p.evaluate(rows=>{
     const key='a-share-holding-plan-2026-12-21-v1';
     localStorage.setItem(key,JSON.stringify(rows));window.dispatchEvent(new StorageEvent('storage',{key}))
   },rows);
   await changeHoldings([{stock:'海能达',positionSize:'20%',stopLoss:'演示 < 1% <img src=x>'},{stock:'三未信安'},{stock:'贵州茅台'}]);
   await tick(1100);
   assert.equal(await $('[data-holding]').count(),2);
   assert(!await $('#plans').isVisible(),'a held name must not activate its future trade');
   await click('[data-holding-info="002583"]');
   assert.match(await $('.heldNotes').innerText(),/演示 < 1%/);
   assert.equal(await $('.heldNotes img').count(),0);
   await click('[data-holding="600519"]');
   assert.match(await $('#pin').innerText(),/贵州茅台/);
   assert.equal(await $('#tb tr[data-code="600519"]').count(),0);
   await changePlan([{stock:'海能达',entryDay:'12/22'}]);await tick(1000);
   assert.equal(await $('#mainchart > .overview > .planStack > #holdings + #briefBar + #plans').count(),1);
   const heldBox=await $('#holdings').boundingBox(),tradeBox=await $('#plans').boundingBox();
   assert(heldBox&&tradeBox&&heldBox.y+heldBox.height<=tradeBox.y+1,'holdings stay above the trading plan');
   assert(await $('#plans').isVisible());
   await click('[data-holding-alert="002583"]');
   assert.match(await flash.innerText(),/持仓及交易计划/);
   assert.equal(await $('#flashes article').count(),1);
   await click('#clearFlash');await click('#latest');
   await changeHoldings([]);await tick(800);
   assert.equal(await $('[data-holding]').count(),0);
   assert.equal(await $('[data-plan]').count(),1);
   await changePlan([]);await tick(1000);assert(!await $('#plans').isVisible());
   // The held name is deliberately subscribed last. It must not spend
   // two whole card lifetimes behind equally urgent trade plans.
   const trades=['600036','601398','601288','000001','600030','600000'];
   await changePlan(trades.map(stock=>({stock,entryDay:'12/22'})));
   await changeHoldings([{stock:'贵州茅台'}]);await tick(3500);
   assert.equal(await $('[data-plan]').count(),6);
   const atFloor=Object.fromEntries(trades.map(c=>[c,9]));
   await fresh({...atFloor,'600519':9});
   assert.equal(await $('#flashes article').first().getAttribute('data-stock'),'600519');
   assert.match(await $('#flashes article').first().innerText(),/持仓处理计划/);
   assert.equal(await $('#guardPins button').count(),7);
   await tick(450);
   const simultaneous=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows);
   const together=simultaneous.filter(r=>r.time===simultaneous.at(-1).time);
   for(const kind of ['跌停','退潮预警']){
     const rows=together.filter(r=>r.kind===kind);
     assert.equal(rows.length,7,kind+' · one holding and six plans');
     assert(rows.every(r=>r.total>0&&r.total<=5000),JSON.stringify(rows));
     assert.equal(rows.filter(r=>r.via==='摘要').length,4);
   }
   for(const code of ['600519',...trades]){
     const items=$('#burstItems [data-stock="'+code+'"],#flashes [data-stock="'+code+'"]');
     assert.match((await items.allInnerTexts()).join(' '),/退潮预警/);
   }
   assert(await $('#burstItems').evaluate(el=>el.scrollHeight<=el.clientHeight+1));
   const groups=await $('#burstItems>span').allInnerTexts();
   assert(groups.some(text=>text.includes('退潮预警 / 跌停')),'combine concurrent risks for the same name');
   await frame('simultaneous');
   await click('#clearFlash');await fresh({});
   await tick(3200);await fresh(atFloor);
   assert.equal(await $('#flashes [data-kind="退潮预警"]').count(),3);
   await fresh({...atFloor,'600519':9});
   assert.equal(await $('#flashes article').first().getAttribute('data-stock'),'600519');
   assert.deepEqual(errors,[]);
   console.log('Spotlight: live priority, independent timers, same-stock reversals, theme isolation, stale data, settings, mobile and replay passed.');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
