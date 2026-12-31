// Only use local market fixtures. No test changes a person's saved preferences.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const base='https://radar.test/resonance/',review=require('./review-history.json')['2026-12-29'];
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await b.newPage({viewport:{width:1536,height:990}}),errors=[];
   p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
   await p.clock.install({time:new Date('2026-12-30T01:45:59Z')});
   await p.clock.pauseAt(new Date('2026-12-30T01:46:00Z'));
   await p.route('**/*',r=>{
     const url=r.request().url(),file=url.slice(base.length).split('?')[0]||'index.html';
     if(!url.startsWith(base)||!['index.html','history/index.json','history/2026-12-29.json.gz'].includes(file))return r.abort();
     return r.fulfill({path:path.join(__dirname,'..',file),contentType:file.endsWith('html')?'text/html; charset=utf-8':file.endsWith('.gz')?'application/octet-stream':'application/json'})
   });
   await p.addInitScript(review=>{
     localStorage.setItem('theme-radar.review.v1',JSON.stringify(review));
     const day='2026-12-30',clock=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
     const price=c=>({'002268':10.5,'002212':9.7,'601360':10.2,'000001':9})[c]||10;
     window.asked=[];
     const f={pools:async()=>({day,stamp:'09:46',up:[],down:[]}),
       yesterday:async()=>({day:review.day,rows:[{code:'600519',name:'贵州茅台',boards:1}]}),
       quotes:async codes=>{asked.push(...codes);return Object.fromEntries(codes.map(code=>[code,{day,code,time:clock(),price:price(code),high:Math.max(10,price(code)),low:Math.min(10,price(code)),prev:10,up:11,down:9,open:10}]))},
       minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:45',price(code)]]})};
     Object.defineProperty(window,'Feeds',{get:()=>f,set:()=>{}});
     window.drawn=new Set();
     const frames=new WeakMap(),screen=CanvasRenderingContext2D.prototype,copy=screen.drawImage;
     for(const c of [screen,window.OffscreenCanvasRenderingContext2D?.prototype].filter(Boolean)){
       const stroke=c.stroke,clear=c.clearRect;
       c.clearRect=function(...args){
         frames.set(this.canvas,new Set());
         return clear.apply(this,args)
       };
       c.stroke=function(...args){
         if(Math.abs(this.lineWidth-2.2)<0.001){
           const colors=this.canvas.id==='plot'?drawn:frames.get(this.canvas);
           colors?.add(this.strokeStyle.toLowerCase())
         }
         return stroke.apply(this,args)
       }
     }
     screen.drawImage=function(surface,...args){
       const ret=copy.call(this,surface,...args);
       if(this.canvas.id==='plot')for(const color of frames.get(surface)||[])drawn.add(color);
       return ret
     }
   },review);
   const $=s=>p.locator(s),txt=q=>$(q).innerText(),click=q=>$(q).click();
   const observe=c=>'[data-observe="'+c+'"]',pick=c=>'#observeResults [data-pick="'+c+'"]',selected=()=>$('[data-observe][aria-pressed="true"]').count();
   const shot=async (q,name)=>{if(process.env.RADAR_SHOTS)await $(q).screenshot({path:path.join(process.env.RADAR_SHOTS,'compare-'+name+'.png')})};
   const tick=(ms=6500)=>p.clock.runFor(ms);
   await p.goto(base);await tick();
   assert.deepEqual(errors,[]);
   assert.equal(await $('[data-observe]').count(),4);assert.equal(await selected(),0);
   assert.equal(await $('#riskRail > #limitScope #poolDetail').count(),1);
   assert.match(await txt(observe('002268')),/\+5\.00%/,'unselected core shows its own quote');
   const button=await $(observe('002268')).elementHandle();
   await button.focus();await tick(3100);
   assert(await button.evaluate(el=>el.isConnected&&document.activeElement===el),'tick preserves the core control and keyboard focus');
   assert.equal(await $('.ladderRow .themeMini svg').count(),4);
   const clockBefore=await txt('#asof');
   await click('#jumpStocks');assert.equal(await p.evaluate(()=>document.activeElement.id),'stockSheet');
   await click('#jumpChart');assert.equal(await p.evaluate(()=>document.activeElement.id),'graph');
   assert.equal(await txt('#asof'),clockBefore);
   assert.equal(await $('#mode [aria-pressed=true]').getAttribute('data-mode'),'4');
   const layers=()=>$('#cards [aria-pressed=true]').count();
   assert.equal(await layers(),1);
   await click('#cards [data-layer="1"]');assert.equal(await layers(),2);
   await click('#focusMode');assert.equal(await layers(),1);
   const basket=async()=>Promise.all(['#cards','#cycleBar','#poolDetail','#breadth'].map(txt));
   const before=await basket();
   await click(observe('002268'));await p.evaluate(()=>drawn.clear());await click(observe('002212'));
   assert.equal(await selected(),2);
   assert.match(await txt(observe('002268')),/\+5.00%/);
   assert.match(await txt(observe('002212')),/-3.00%/);
   assert.equal(await p.evaluate(()=>drawn.size),2);
   await click('#observeAdd');await click(pick('601360'));await $('#observeQuery').fill('平安银行');await click(pick('000001'));
   await $('#observeQuery').fill('300750');assert.equal(await $('#observeResults [data-pick]').count(),0);
   await $('#observeQuery').fill('000001');assert.equal(await $(pick('000001')).getAttribute('aria-pressed'),'true');
   await shot('#observeDialog','picker');await click('#observeDone');await tick(12500);
   assert.equal(await selected(),4);assert(await p.evaluate(()=>asked.includes('000001')));
   assert.match(await txt(observe('000001')),/-10.00%/);
   assert.equal(await $('#tb tr[data-code]').count(),9);
   assert.equal(await $('#tb [data-code="000001"]').count(),0);
   assert.deepEqual(await basket(),before);
   assert.doesNotMatch(await txt('#riskList'),/平安银行/);
   await click('#tb [data-trend="002439"]');assert(await $('#trendDialog').isVisible());
   const times=()=>$('#trendPlot text').allTextContents().then(ts=>ts.filter(t=>t.includes(':')||t==='午休'));
   const am=['09:30','09:40','09:50','10:00']; // 09:46 opens the half-hour window
   assert.deepEqual(await times(),am);
   await click('#trendSwitch [data-chart="k"]');assert.match(await txt('#trendSource'),/采样 K 线/);
   assert.deepEqual(await times(),am);
   await click('#closeTrend');assert.equal(await selected(),4);
   await click('#tb [data-code="002439"] .stock-id button');assert.equal(await selected(),4);await click('#pin');
   await shot('.chartPane','wide');
   await click('[data-theme="机器人"]');assert.equal(await selected(),0);assert.equal(await $(observe('000001')).count(),0);
   await click('[data-theme="量子与网络安全"]');assert.equal(await selected(),4);
   await p.reload();await tick();assert.equal(await selected(),4);
   await click('#observeAll');assert.equal(await selected(),6);
   for(const width of [1280,961,720,390,320]){
     await p.setViewportSize({width,height:920});
     const trend=await $('#tb .trendCell button').first().boundingBox();
     assert(trend&&trend.width>=70,width+'px compact stock chart');
     assert.deepEqual(await $('html,#relay,#observeBar,#observeList').evaluateAll(rs=>rs.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.id,el.scrollWidth,el.clientWidth])),[],width+'px');
     if(width===390)await shot('#relay','mobile')
   }
   await click('#observeClear');assert.equal(await selected(),0);
   await click('[data-unobserve="601360"]');assert.equal(await $(observe('601360')).count(),0);
   assert.equal(await $('#tb [data-code="601360"]').count(),1);
   await click(observe('000001'));
   await p.goto(base+'?date=2026-12-29&at=10:00:00');await tick(1500);
   await $('#archiveSummary').filter({hasText:'收盘档案'}).waitFor();
   assert.equal(await $(observe('000001')).count(),0);
   await click('#observeAdd');await $('#observeQuery').fill('000001');await click(pick('000001'));await click('#observeDone');
   assert.match(await txt(observe('000001')),/缺数据/);
   assert.deepEqual(await p.evaluate(()=>asked),[]);
   await click('[data-unobserve="000001"]');
   await p.goto(base);await tick();assert.equal(await selected(),1);
   assert.equal(await $(observe('000001')).count(),1);assert.deepEqual(errors,[]);
   console.log('Simultaneous colored curves, search, manual overlay, alerts/mean isolation, single pins, reload, mobile and archive isolation passed.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
