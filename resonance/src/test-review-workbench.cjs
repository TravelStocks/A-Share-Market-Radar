// Exercise the public review snapshot with a private, isolated browser store.
// Exchange clock and feeds are controlled. No network calls leave the test.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const base='https://radar.test/resonance/',review=structuredClone(require('./review-history.json')['2026-12-29']);
review.plans.find(p=>p.code==='002212').theme='数字经济';
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await b.newPage({viewport:{width:1440,height:920}}),errors=[];
   p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6500);
   await p.clock.install({time:new Date('2026-12-30T01:45:59Z')});
   await p.clock.pauseAt(new Date('2026-12-30T01:46:00Z'));
   await p.route('**/*',r=>r.request().url()===base?r.fulfill({path:path.join(__dirname,'../index.html'),contentType:'text/html; charset=utf-8'}):r.abort());
   await p.addInitScript(review=>{
     localStorage.setItem('theme-radar.review.v1',JSON.stringify(review));
     const day='2026-12-30',clock=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
     const up=[{code:'600999',name:'示例首板',price:11,limit:11,sealed:true,source:'短线侠',poolDay:day,boards:1,plate:'数字经济',tags:['数字经济','数据安全'],first:'09:45:12',last:'09:45:12'}];
     const f={pools:async()=>({day,stamp:'09:46',up,down:[],poolSources:{up:'短线侠',down:'东方财富'},
       marketLimits:{day,stamp:'09:46',source:'短线侠',up:35,first:24,down:13,
         auctionDown:[{code:'600901',name:'同线竞价',day,time:'09:25:00',tags:['数字经济']},
           {code:'600902',name:'异线竞价',day,time:'09:25:00',tags:['黄酒','数字经济']}]}}),
       yesterday:async()=>({day:review.day,rows:[{code:'600519',name:'贵州茅台',boards:1}]}),
       quotes:async codes=>Object.fromEntries(codes.map(code=>[code,{day,code,time:clock(),price:code==='600999'?11:10,high:10,low:10,prev:10,up:11,down:9,open:10}])),
       minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:45',10]]})};
     Object.defineProperty(window,'Feeds',{get:()=>f,set:()=>{}})
   },review);
   const $=s=>p.locator(s),txt=q=>$(q).innerText(),click=q=>$(q).click();
   await p.goto(base);await p.clock.runFor(6200);
   assert.deepEqual(await $('#themes strong').allTextContents(),review.groups.slice(0,4).map(g=>g.title));
   assert.deepEqual(await $('#themes .ladderPhase em').allTextContents(),['中强回流','分歧中修复','局部抱团','低位扩散']);
   assert.equal(await txt('#stageBadge'),'中强回流');
   assert.match(await txt('#tb [data-code="002212"] .rankCell'),/龙头\s*补涨高度/);
   assert.equal(await $('#tb [data-code="600999"]').count(),0);
   assert.equal(await $('#tb tr[data-code]').count(),9);
   assert.match(await txt('#poolDetail'),/示例首板/);
   assert.match(await txt('#cycleBar'),/后排首板\s*1 只.*外 1/);
   await $('#filter').fill('数字经济');assert.deepEqual(await $('#themes strong').allTextContents(),['量子与网络安全']);
   await $('#filter').fill('');assert.equal(await $('#themes .ladderRow').count(),4);
   assert.match(await txt('#poolDetail'),/数字经济/);
   await click('#poolDetail');assert.match(await txt('#outsideBoards'),/示例首板[\s\S]*09:45:12[\s\S]*短线侠/);
   assert.match(await txt('#outsideBoards'),/数字经济 1 只 → 量子与网络安全/);
   assert.match(await txt('#outsideBoards'),/同线竞价/);
   assert.doesNotMatch(await txt('#outsideBoards'),/异线竞价/);
   assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('theme-radar.review.v1')).plans.find(r=>r.code==='002212').theme),'数字经济');
   await click('#closeCycle');
   const seek=t=>$('#track').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input',{bubbles:true}))},t);
   await seek(300);assert.doesNotMatch(await txt('#poolDetail'),/示例首板|全市场/);
   await seek(304);assert.match(await txt('#poolDetail'),/示例首板/);
   await click('#latest');await click('[data-theme="机器人"]');
   assert.match(await txt('#tb [data-code="000837"] .rankCell'),/容量\s*换手前排/);
   assert.doesNotMatch(await txt('#poolDetail'),/示例首板/);
   await click('#stageBadge');await $('#cycleStage').selectOption('range');
   await click('#closeCycle');assert.equal(await txt('#stageBadge'),'高位震荡');
   await click('#stageBadge');await $('#cycleStage').selectOption('');await click('#closeCycle');
   assert.equal(await txt('#stageBadge'),'分歧中修复');
   await click('#manage');await $('[data-core="000837"]').selectOption('front');await click('#doneWatch');
   assert.equal(await txt('#tb [data-code="000837"] .stockRank'),'前排');
   await p.evaluate(()=>{
     const key='recap:2026-12-29:plan-notes-v1',entries=Array(12).fill('');
     entries[6]='容量中军';localStorage.setItem(key,JSON.stringify(entries));window.dispatchEvent(new StorageEvent('storage',{key}))
   });
   assert.match(await txt('#tb [data-code="000837"] .rankCell'),/容量中军/);
   assert.match(await txt('#plans'),/容量中军/);
   assert.doesNotMatch(await txt('#th'),/3秒涨速/);assert.match(await txt('#th'),/10秒涨速/);
   await click('#marketView');assert(!await $('#limitScope').isVisible());assert(!await $('#stageBadge').isVisible());
   await click('#reviewView');assert.equal(await $('#themes .ladderRow').count(),4);
   assert.deepEqual(errors,[]);console.log('Four review themes, stages, dual roles, private edits, outside-board timing, mean isolation and market mode passed.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
