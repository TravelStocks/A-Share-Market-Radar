// Switch charts after putQuotes has mutated the session but before the
// deferred rebuild. Run the real bundle, isolating all network traffic.
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await browser.newPage({viewport:{width:1610,height:1050}}),errors=[];
   p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(5000);
   await p.clock.install({time:new Date('2026-12-22T01:29:59Z')});
   await p.clock.pauseAt(new Date('2026-12-22T01:30:00Z'));
   await p.route('**/*',r=>r.request().url()===base?
     r.fulfill({path:path.join(__dirname,'../index.html'),contentType:'text/html; charset=utf-8'}):r.abort());
   await p.addInitScript(()=>{
     const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
     localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify([{stock:'贵州茅台'}]));
     localStorage.setItem('a-share-operation-plan-2026-12-21-v2',JSON.stringify([{stock:'平安银行',entryDay:'12/22'}]));
     window.prices={'000001':11,'002017':11};
     const feeds={pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
       yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
       quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,
         up:11,down:9,high:Math.max(10,prices[c]||10),low:Math.min(10,prices[c]||10),time:time()}])),
       minute:async code=>({day,code,prev:10,points:[['09:30',10]]})};
     Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
   });
   const tick=t=>p.clock.runFor(t),read=q=>p.locator(q).innerText();
   await p.goto(base);await tick(16500);
   assert.equal(await read('#subject'),'量子科技');
   await p.evaluate(()=>window.prices['600519']=9);await tick(3000);
   const held='#flashes [data-stock="600519"][data-kind="退潮预警"]';
   assert.match(await read(held),/贵州茅台/);
   await p.evaluate(()=>{
     const line=document.getElementById('fastLine');
     const observer=new MutationObserver(()=>{
       if(!line.textContent.includes('电科网安'))return;
       observer.disconnect();
       document.querySelector('#themes [data-theme="网络安全"]').click()
     });
     observer.observe(line,{childList:true});
     Object.assign(window.prices,{'002268':9.91,'000001':10.98,'002017':10.98})
   });
   await tick(3000);
   assert.equal(await read('#subject'),'网络安全');
   assert.equal(await p.locator(held).count(),1,'switch must keep the existing holding alarm');
   const ledger=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows);
   const rows=await ledger();
   for(const [code,kind] of [['000001','炸板'],['002268','核心急跌']]){
     const signal='[data-stock="'+code+'"][data-kind="'+kind+'"]';
     assert.equal(await p.locator('#riskList '+signal).count(),1,kind+' on the risk rail');
     assert.equal(await p.locator('#flashes '+signal+',#burstItems '+signal).count(),1,kind+' shown exactly once');
     const delivery=rows.filter(r=>r.kind===kind&&r.time==='09:30:21');
     assert.equal(delivery.length,1,kind+' measured once');
     assert(delivery[0].total>0&&delivery[0].total<=5000,kind+' latency')
   }
   assert.equal(await p.locator('#flashes [data-stock="002017"],#burstItems [data-stock="002017"]').count(),0);
   await p.locator('#prevSlot').click();
   assert.equal(await p.locator(held).count(),0,'moving into replay clears live notices');
   await p.locator('#latest').click();await tick(3100);
   assert.deepEqual(await ledger(),rows,'return to live does not replay the same quotes');
   assert.deepEqual(errors,[]);
   console.log('Live theme switch preserved pending plan, current holding and fresh core drop without unrelated replay.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
