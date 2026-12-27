// Browser integration with controlled public data. No requests leave the test.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const seed=require('./review-seed.json');
const base='https://travelstocks.github.io/A-Share-Market-Radar/resonance/';
const html=fs.readFileSync(path.join(__dirname,'../index.html'));
const roster=seed.groups[0].stocks.filter(s=>!/^30|^68/.test(s.code));
const nextGroup=roster.slice(0,4);
const marketOnly={code:'000001',name:'平安银行',tags:['量子科技'],limit:9,observed:'09:31:00'};
const line=(last)=>({base:10,p:[10,10,10,10,10,last],open:10,up:11,down:9});
const sample={day:'2026-12-22',stamp:'09:35',up:[],yest:[],down:[marketOnly],lines:{
  '000001':line(9),'002268':line(10.2),'002467':line(10.2),'002583':line(10.2),'002017':line(9.9)
}};
const makePage=(day,groups)=>'<title>复盘（'+day+'）</title><section id="review-ladders"><h3>题材梯队｜'+groups.length+' 组</h3>'+
 groups.map((g,i)=>'<details class="rx-ladder"><summary>'+g.title+' · '+g.stocks.length+' 只</summary>'+
   '<table><thead><tr><th>角色</th><th>'+['名称与代码','核心标的','标的'][i%3]+'</th></tr></thead><tbody>'+
   g.stocks.map(r=>'<tr><td>'+r.role+'</td><td>'+r.name+' '+r.code+'</td></tr>').join('')+
   '</tbody></table></details>').join('')+'</section><img src="https://radar.invalid/unrelated">';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
   p.on('pageerror',e=>errors.push(String(e)));
   p.setDefaultTimeout(5000);
   await p.clock.install({time:new Date('2026-12-22T11:00:00Z')});
   await p.addInitScript(data=>localStorage.setItem('theme-radar.session.3',JSON.stringify(data)),sample);
   let day=seed.day,groups=seed.groups,broken=false;
   await p.route('**/*',r=>{
     const u=r.request().url();
     if(u.startsWith(base))return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
     if(u.endsWith('site-data.json'))return r.fulfill({json:[{date_iso:day,page_path:'pages\\复盘 +预案.html'}]});
     if(u.includes('daily-trading-review/pages/'))return r.fulfill({body:broken?'<html/>':makePage(day,groups),contentType:'text/html; charset=utf-8'});
     if(u.includes('radar.invalid'))errors.push('inert document fetched an image');
     return r.abort()
   });
   const $=q=>p.locator(q),click=q=>$(q).click(),text=q=>$(q).innerText();
   const codes=()=>$('#tb tr[data-code]').evaluateAll(rows=>rows.map(r=>r.dataset.code).sort());
   const ready=async()=>{await $('#syncReview').filter({hasText:'已同步'}).waitFor()};
   const remove=code=>click('#editStocks [data-stock="'+code+'"]');
   const has=async code=>(await codes()).includes(code);
   await p.goto(base);await ready();
   assert.equal(await text('#subject'),'量子科技');
   assert.equal(await text('#numTheme'),'5 个题材 · 去重 25 只');
   await click('[data-theme="华为算力"]');
   assert.deepEqual(await codes(),['000158','002261','600410']);
   await click('[data-theme="量子科技"]');
   assert.deepEqual(await codes(),roster.map(r=>r.code).sort());
   assert.match(await text('[data-layer="3"]'),/\+1\.25%/);
   assert.match(await text('#breadth'),/3 同涨.*1 同跌.*4 家/);
   assert.match(await text('#strength'),/同步走强/);
   assert.equal(await $('#events [data-kind="同步走强"]').count(),1);
   assert.doesNotMatch(await text('.monitor'),/全市|平安银行/);
   assert.equal(await $('#compare').isVisible(),false);
   await click('[data-step="60"]');assert.match(await text('#strength'),/同步走强/);
   await click('#manage');await remove('002583');
   await $('#stockQuery').fill('平安银行');await click('#stockResults [data-stock="000001"]');
   assert.equal(await $('#editStocks button').count(),7);
   await $('#stockQuery').fill('688489');
   assert.match(await text('#stockResults'),/已排除/);
   assert.equal(await $('#stockResults button').count(),0);
   await $('#stockQuery').fill('000001');assert.equal(await $('#stockResults button').isDisabled(),true);
   await click('#doneWatch');assert.equal(await has('002583'),false);assert(await has('000001'));
   assert.match(await text('#ticker'),/本组曾跌停 1/);assert.doesNotMatch(await text('#strength'),/同步走强/);
   await click('[data-theme="网络安全"]');assert(await has('002583'));assert.equal(await has('000001'),false);
   await click('#marketView');assert(await $('#market').isVisible());
   await click('#reviewView');assert.equal(await has('002583'),false);
   await p.reload();await ready();assert.equal(await has('002583'),false);assert(await has('000001'));
   day='2026-12-22';groups=[{...seed.groups[0],stocks:nextGroup},seed.groups[3]];
   await click('#syncReview');await $('#reviewLink').filter({hasText:'12/22'}).waitFor();
   assert.deepEqual(await codes(),['000001','002017','002268','002467']);
   broken=true;await p.reload();await $('#syncReview').filter({hasText:'同步失败'}).waitFor();
   assert.deepEqual(await codes(),['000001','002017','002268','002467']);
   await click('#manage');await click('#resetStocks');await click('#doneWatch');
   assert.deepEqual(await codes(),nextGroup.map(r=>r.code).sort());
   await click('#manage');for(const r of nextGroup)await remove(r.code);await click('#doneWatch');
   assert.equal((await codes()).length,0);assert.equal(await text('#subject'),'量子科技');
   await click('#manage');await click('#resetStocks');await click('#doneWatch');
   for(const width of [1280,961,768,390,320]){
     await p.setViewportSize({width,height:850});
     assert(await p.evaluate(()=>['html','#mainchart','.graphhead','.player','.card'].every(q=>
       [...document.querySelectorAll(q)].every(e=>e.scrollWidth<=e.clientWidth+1))),width+'px overflow');
   }
   await click('[data-quick="机器人"]');assert.equal(await text('#subject'),'机器人');
   await click('#manage');await $('#stockQuery').fill('600519');await $('#stockQuery').press('Enter');
   await click('#doneWatch');assert(await has('600519'));
   assert.deepEqual(errors,[]);
   console.log('Review groups, quotes, five-minute signals, editing, reload, next day, failure, mobile and market isolation passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
