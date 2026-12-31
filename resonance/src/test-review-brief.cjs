// Exercise the full page against a delayed publication and local edits.
// No market, review or browser storage requests leave this context.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const origin='https://travelstocks.github.io/A-Share-Market-Radar/resonance/';
const report='2027-01-04',day='2027-01-05',prior=require('./review-history.json')['2026-12-30'];
const html=fs.readFileSync(path.join(__dirname,'../index.html'));
const stocks=prior.groups[0].stocks.slice(0,2);
const code=stocks[0].code;
const cache={day:report,prevDay:prior.day,stamp:'15:00',up:[],down:[],yest:[],lines:{}};
const makePage=cancel=>'<title>1月4日复盘｜1月5日预案</title><h1>2027 年 1 月 4 日复盘</h1><section id="review-ladders">'+
  '<details class="rx-ladder"><summary>网络安全</summary><table><thead><tr><th>角色</th><th>标的</th></tr></thead><tbody>'+
  stocks.map(r=>'<tr><td>核心</td><td>'+r.name+' '+r.code+'</td></tr>').join('')+
  '</tbody></table></details></section><h2 id="five-line-plan-title">'+day+'</h2>'+
  '<script type="application/json" data-plan-defaults>'+JSON.stringify(stocks.map(r=>({stock:r.name,stockCode:r.code,theme:'AI安全',executionDay:day})))+'</script>'+
  '<table><tbody>'+stocks.map((r,i)=>'<tr><td data-key="标的">'+(i?'D ':'A ')+r.name+'</td>'+
   '<td contenteditable data-key="定位">'+(i?'备选':'前排')+'</td>'+
   '<td contenteditable data-key="确认依据">确认样例</td><td contenteditable data-key="取消条件">'+cancel+'</td></tr>').join('')+
  '</tbody></table>';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await browser.newPage({viewport:{width:1366,height:768}}),errors=[];
   p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(9500);
   await p.clock.install({time:new Date(day+'T00:00:00Z')});
   await p.clock.pauseAt(new Date(day+'T00:00:01Z'));
   await p.addInitScript(({cache,report,stock,prior,day})=>{
     if(sessionStorage.getItem('today-fixture')){
       localStorage.setItem('theme-radar.review.v1',JSON.stringify(prior));
       localStorage.setItem('theme-radar.session.3',JSON.stringify({...cache,day,prevDay:report,stamp:'09:30'}));
       return
     }
     localStorage.setItem('theme-radar.session.3',JSON.stringify(cache));
     localStorage.setItem('a-share-holding-plan-'+report+'-v1',JSON.stringify([{stock:stock.name,stockCode:stock.code,nextStrategy:'本地持仓处理',stopLoss:'本地止损'}]));
   },{cache,report,stock:stocks[0],prior,day});
   let requests=0,failed=true,cancel='失效样例',wrongYear=false;
   await p.route('**/*',r=>{
     const url=r.request().url();
     if(url===origin)return r.fulfill({body:html,contentType:'text/html;charset=utf-8'});
     if(url.endsWith('/site-data.json')){
       requests++;
       return failed?r.abort():r.fulfill({json:[{date_iso:report,page_path:'pages/'+report+'.html',risk_focus_note:'复盘风险',tomorrow_focus_note:'开盘检查'}]})
     }
     if(url.endsWith('/pages/'+report+'.html'))return r.fulfill({body:wrongYear?makePage(cancel).replace('2027 年','2026 年'):makePage(cancel),contentType:'text/html;charset=utf-8'});
     return r.abort()
   });
   const $=s=>p.locator(s),txt=s=>$(s).innerText();
   const status=v=>$('#syncReview').filter({hasText:v}).waitFor();
   await p.goto(origin);await status('同步失败');
   assert.match(await txt('#planContext'),/01\/05 计划待同步/);
   await p.clock.runFor(14900);assert.equal(requests,1);
   await p.clock.runFor(200);await $('#syncReview[title*="30 秒"]').waitFor();
   assert.equal(requests,2);
   failed=false;
   await p.evaluate(()=>{for(let i=0;i<3;i++)window.dispatchEvent(new Event('online'))});
   await status('已同步');assert.equal(requests,3);
   assert.match(await txt('#planDate'),/01\/05 待开盘/);
   assert.match(await txt('#plans'),/失效样例/);
   assert.equal(await $('.planStock.alarm').count(),0);
   assert.equal(await $('.planKey.assigned').allTextContents().then(a=>a.join('')),'AD');
   await $('[data-cue="'+code+'"]').evaluate(el=>el.click());
   assert.equal(await p.evaluate(()=>document.activeElement.dataset.brief),'plan'+code);
   const content=await txt('#briefPanel');
   assert.match(content,/本地止损/);assert.match(content,/复盘风险/);assert.match(content,/确认样例/);
   assert.match(content,/已持有/);assert.match(content,/备选/);
   assert.match(await txt('#plans'),/前排/);
   assert.match(await $('[data-plan="'+code+'"]').getAttribute('title'),/网络安全/);
   assert.match(await $('.briefRow').first().innerText(),/本地持仓处理/);
   const published=()=>p.evaluate(()=>localStorage.getItem('theme-radar.review.v1'));
   assert.doesNotMatch(await published(),/本地持仓|本地止损/);
   wrongYear=true;
   await $('#syncReview').evaluate(el=>el.click());await status('同步失败');
   assert.match(await $('#syncReview').getAttribute('title'),/日期与目录不一致/);
   assert.match(await txt('#briefPanel'),/失效样例/);
   wrongYear=false;
   cancel='同日修订';await $('#syncReview').evaluate(el=>el.click());await status('已同步');
   assert.match(await txt('#briefPanel'),/同日修订/);
   await p.evaluate(report=>{
     const key='recap:'+report+':plan-notes-v1';
     localStorage.setItem(key,JSON.stringify(['核心','编辑后的确认','本地 < 3%','备选','','']));
     window.dispatchEvent(new StorageEvent('storage',{key}))
   },report);
   assert.match(await txt('#briefPanel'),/本地 < 3%/);
   assert.match(await txt('#briefPanel'),/编辑后的确认/);
   assert.doesNotMatch(await txt('#briefPanel'),/同日修订/);
   assert.doesNotMatch(await published(),/编辑后的确认|本地/);
   for(const width of [1366,1024,390,320]){
     await p.setViewportSize({width,height:850});
     assert(await p.evaluate(()=>['#briefPanel','#briefBar','#plans','.overview'].every(q=>{
       const e=document.querySelector(q);return e.scrollWidth<=e.clientWidth+1
     })),width+'px');
   }
   await $('#marketView').evaluate(el=>el.click());assert(!await $('#briefPanel').isVisible());assert(!await $('#briefBar').isVisible());
   // Quotes for today can arrive before the new review. Do not turn
   // yesterday's instructions into today's simply by updating the clock.
   failed=true;
   await p.setViewportSize({width:1366,height:768});
   await p.evaluate(()=>sessionStorage.setItem('today-fixture','1'));
   await p.clock.setSystemTime(new Date(day+'T01:30:02Z'));
   await p.goto(origin);await status('同步失败');
   assert.equal(await txt('#date'),day);
   assert.match(await txt('#planContext'),/01\/05 计划待同步/);
   assert.match(await txt('#planDate'),/12\/30 复盘/);
   assert.match(await txt('#guardCount'),/计划待同步/);
   assert(!await $('#plans').isVisible());
   assert.deepEqual(errors,[]);
   console.log('Review retry, reconnect, pending day, plan matching, conditions, privacy and responsive layout passed.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
