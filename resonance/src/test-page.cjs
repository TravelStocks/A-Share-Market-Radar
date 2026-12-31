const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require("playwright");
const url=pathToFileURL(path.resolve(__dirname,"../index.html")).href+'?view=market';
(async()=>{
 const b=await chromium.launch({channel:"chrome",headless:true});
 try{
 // Assertions below refer to the bundled 12/18 close, independent of today's live pools.
 const p=await b.newPage({offline:true,viewport:{width:1440,height:925},acceptDownloads:true});
 const errors=[];p.on("pageerror",e=>errors.push(String(e)));p.on("console",m=>{if(m.type()==="error")console.log("error",m.text().slice(0,130))});
 // Inspect the actual canvas ticks without depending on chart internals.
 await p.addInitScript(()=>{
   // Count offscreen labels only once the matching frame reaches #plot.
   const frames=new WeakMap(),screen=CanvasRenderingContext2D.prototype,copy=screen.drawImage;
   for(const c of [screen,window.OffscreenCanvasRenderingContext2D?.prototype].filter(Boolean)){
     const fill=c.fillText,clear=c.clearRect;
     c.clearRect=function(...args){
       frames.set(this.canvas,[]);
       if(this.canvas.id==='plot')window.ticks=frames.get(this.canvas);
       return clear.apply(this,args)
     };
     c.fillText=function(t,x,...args){
       if(/^\d\d:/.test(t))frames.get(this.canvas)?.push([t,x]);
       return fill.call(this,t,x,...args)
     }
   }
   screen.drawImage=function(surface,...args){
     const ret=copy.call(this,surface,...args);
     if(this.canvas.id==='plot'&&frames.has(surface))window.ticks=frames.get(surface);
     return ret
   }
 });
 const ticks=()=>p.evaluate(()=>window.ticks);
 const results={};p.on('response',r=>{if(/^https/.test(r.url()))results[new URL(r.url()).hostname]=r.status()});
 const $=id=>p.locator(id);
 const text=async id=>$(id).innerText();
 const seekTo=i=>$('#track').evaluate((slider,v)=>{slider.value=String(v);slider.dispatchEvent(new Event('input',{bubbles:true}))},i);
 const step=async(seconds,time)=>{
   await $('#granularity [data-step="'+seconds+'"]').click();
   assert.equal(await $('#track').getAttribute('max'),seconds===3?'4801':seconds===10?'1441':'241');
   assert.equal(await text('#moment'),time);
 };
 await p.goto(url);await $('#state').filter({hasText:/已收盘|行情待核/}).waitFor({timeout:16000});
 console.log("browser",await text('header'),results,await text('#warning'),await text('#cards'));
 assert.equal(await $('#track').getAttribute('max'),'4801');
 assert.equal(await $('#granularity .active').getAttribute('data-step'),'3');
 assert.equal(await $('[data-sort="rate3"]').count(),0);
 assert.deepEqual(await $('.rates [data-sort]').allTextContents(),['10秒涨速','1分涨速']);
 assert.equal(await text('#moment'),'15:00:00');
 assert.match(await text('#cards'),/\+6.31%/);assert.match(await text('#cards'),/\+0.81%/);
 await p.screenshot({path:'final-full.png',fullPage:true});
 await $('.members').screenshot({path:'board-preview.png'});
 await step(60,'15:00');
 const height=async c=>(await $('#tb [data-code="'+c+'"] .height-chip').allTextContents()).join('/');
 const attrs=c=>$('#tb [data-code="'+c+'"] .stock-attr').allTextContents();
 const topCode=(i=0)=>$('#tb tr').nth(i).getAttribute('data-code');
 const status=c=>text('#tb [data-code="'+c+'"] td:nth-child(4)');
 const checkPinned=async(n,total,down)=>{
   const headers=await $('#th th').allTextContents();
   assert.deepEqual(headers.slice(0,4).map(t=>t.replace(/ [↑↓]$/,'')),['股票','连板','属性','状态']);
   const items=await $('#tb tr').evaluateAll(rows=>rows.map(tr=>[tr.dataset.code,!!tr.querySelector('.stock-attr.yday'),tr.cells[3].textContent==='跌停',tr.cells.length]));
   assert.equal(items.length,total);
   assert.equal(new Set(items.map(x=>x[0])).size,total);
   assert.equal(items.filter(([,yes])=>yes).length,n);
   const other=items.slice(down),prev=other.filter(([,yes])=>yes).length;
   assert(items.every(([,,at,count],i)=>at===(i<down)&&count===headers.length));
   assert(other.every(([,yes],i)=>yes===(i<prev)));
 };
 assert.equal(await $('#cards button').first().getAttribute('data-layer'),'1');
 assert.equal(await $('#tabs .active').innerText(),'全部');
 await checkPinned(13,20,4);
 await $('#track').press('Home');
 assert.equal(await text('#moment'),'09:30');
 await checkPinned(13,14,1);
 assert.equal(await topCode(),'002146');
 assert.equal(await status('002146'),'跌停');
 assert.equal(await topCode(1),'600376');
 assert.equal(await topCode(2),'603728');
 assert.equal(await height('600376'),'昨4连板');
 assert.equal(await height('603266'),'昨首板/今2连板');
 assert.deepEqual(await attrs('600376'),['昨封板']);
 assert.deepEqual(await attrs('603728'),['昨封板']);
 assert.match(await text('#cards'),/\+4.33%/);
 assert.match(await text('#coverage'),/14 条个股线/);
 await step(10,'09:30:00');
 assert.deepEqual(await attrs('600376'),['昨封板']);
 const firstSeal=$('#events .evt[data-stock="600376"][data-kind="涨停"]');
 assert.equal(await firstSeal.count(),0);
 await $('h1').click();
 await p.keyboard.press('Home');
 await p.waitForTimeout(200);
 await p.mouse.move(12,18);
 await p.setViewportSize({width:1920,height:1500});
 await p.waitForTimeout(200);
 await p.screenshot({path:'opening-view.png',fullPage:true});
 await $('.members').screenshot({path:'opening-table.png'});
 await $('#track').press('ArrowRight');
 assert.equal(await text('#moment'),'09:30:10');
 assert.deepEqual(await attrs('600376'),['昨封板','今触板']);
 assert.equal(await firstSeal.locator('time').innerText(),'09:30:08');
 await $('#track').press('ArrowLeft');
 assert.equal(await text('#moment'),'09:30:00');
 assert.equal(await firstSeal.count(),0);
 await $('#latest').click();
 await firstSeal.click();
 assert.equal(await text('#moment'),'09:30:10');
 assert.equal(await $('#track').inputValue(),'1');
 assert.match(await text('#pin'),/首开股份/);
 assert.match(await text('#tb [data-code="600376"]'),/\+10.03%/);
 await $('#nextSlot').click();assert.equal(await text('#moment'),'09:30:20');
 await $('#prevSlot').click();assert.equal(await text('#moment'),'09:30:10');
 await seekTo(89);
 await $('#zoomTime').click();
 assert.equal(await text('#moment'),'09:44:50');
 assert.equal(await $('#zoomTime').getAttribute('aria-pressed'),'true');
 assert.equal(await text('#zoomTime'),'看上午');
 assert.equal((await ticks()).at(-1)[0],'09:45:00');
 await p.mouse.move(5,5);await p.waitForTimeout(150);
 await $('#mainchart').screenshot({path:'ten-second-view.png'});
 await $('#zoomTime').click();
 await $('#pin').click();
 // Both session boundaries are valid points. One step skips the entire lunch break.
 await seekTo(720);
 assert.equal(await text('#moment'),'11:30:00');
 const am=await ticks();
 assert.deepEqual(am.map(t=>t[0]),['09:30','09:45','10:00','10:15','10:30','10:45','11:00','11:15','11:30']);
 const box=await $('#graph').boundingBox();
 await p.mouse.move(box.x+am[4][1],box.y+70);
 assert.match(await text('#tip'),/10:30:00/);
 await $('#track').press('ArrowRight');
 assert.equal(await text('#moment'),'13:00:00');
 const pm=await ticks();
 assert.equal(pm.at(-1)[0],'15:00');
 assert.equal(pm[4][0],'11:30 / 13:00');
 assert.equal(pm[4][1],am[4][1]);
 await $('#track').press('ArrowRight');
 assert.equal(await text('#moment'),'13:00:10');
 await $('#track').press('ArrowLeft');
 await step(60,'13:00');
 assert.equal(await $('#track').inputValue(),'121');
 await seekTo(95);
 assert.equal((await ticks()).at(-1)[0],'11:30');
 assert.equal(await text('#moment'),'11:05');await checkPinned(13,18,1);
 assert.equal(await topCode(),'002146');assert.equal(await status('002146'),'跌停');
 assert.equal(await topCode(1),'600376');assert.equal(await height('600376'),'昨4连板');
 assert.equal(await topCode(2),'603728');
 await step(10,'11:05:00');
 assert.equal(await $('#track').inputValue(),'570');
 await p.setViewportSize({width:1920,height:1750});
 assert(await $('.tablewrap').evaluate(el=>el.scrollHeight<=el.clientHeight));
 await $('.members').screenshot({path:'priority-table.png'});
 await step(60,'11:05');
 await seekTo(0);
 await p.setViewportSize({width:1440,height:925});
 await $('[data-mode="3"]').click();
 assert.match(await text('#coverage'),/13 条个股线/);
 await $('#track').press('ArrowRight');
 assert.equal(await text('#moment'),'09:31');
 assert.deepEqual(await attrs('600376'),['昨封板','今触板']);
 await checkPinned(13,14,1);
 await $('[data-mode="1"]').click();
 await $('#latest').click();
 assert.equal(await text('#th .attr-cell'),'属性');
 assert.equal(await topCode(),'603009');
 assert.equal(await topCode(4),'600376');
 assert.equal(await height('600376'),'昨4连板');
 assert.equal(await height('000573'),'昨首板/今2连板');
 assert.deepEqual(await attrs('600376'),['昨封板','今触板']);
 assert.deepEqual(await attrs('002031'),['今触板']);
 await $('[data-sort="first"]').click();assert.equal(await topCode(4),'603266');
 await checkPinned(13,20,4);
 await $('[data-sort="height"]').click();assert.equal(await topCode(4),'600376');
 await $('[data-sort="height"]').click();assert.match(await height(await topCode(4)),/^昨首板/);
 await checkPinned(13,20,4);
 await $('[data-sort="height"]').click();
 await $('[data-scope="2"]').click();
 await $('#events .evt').filter({hasText:'09:36'}).click();
 assert.equal(await text('#moment'),'09:36');await checkPinned(13,14,0);
 assert.equal(await status('002146'),'已撬开');
 assert.deepEqual(await attrs('002146'),['触跌停']);
 assert.equal(await topCode(),'600376');assert.equal(await height('600376'),'昨4连板/今5连板');
 for(let i=0;i<6;i++)await $('#track').press('ArrowRight');
 assert.equal(await text('#moment'),'09:42');
 assert.equal(await topCode(),'002146');assert.equal(await status('002146'),'跌停');
 await $('#latest').click();
 await $('#events .evt').filter({hasText:'13:26'}).click();
 assert.equal(await text('#moment'),'13:26');await checkPinned(13,19,2);
 assert.deepEqual(await attrs('603009'),['昨封板']);
 await $('#latest').click();
 assert.deepEqual(await attrs('603009'),['昨封板','触跌停']);
 await $('#compare').selectOption('3');
 assert.match(await text('#cards'),/全市昨封\s+48 家/);
 assert.match(await text('#cards'),/全市跌停\s+12 家/);
 assert.equal(await text('#subject'),'机器人');
 await $('[data-tab="1"]').click();assert.equal(await $('#tb tr').count(),48);
 await $('#compare').selectOption('2');assert.equal(await $('#tb tr').count(),13);
 await $('[data-tab="2"]').click();assert.equal(await $('#tb tr').count(),12);
 assert.equal(await topCode(),'603009');
 assert.deepEqual(await attrs('603009'),['昨封板','触跌停']);
 assert.equal(await $('#tb [data-code="000656"] .height-chip').count(),0);
 await $('#compare').selectOption('0');assert.equal(await $('#tb tr').count(),3);
 await $('[data-mode="1"]').click();
 console.log("all-lines",await text('#coverage'));assert.match(await text('#coverage'),/20 条个股线/);
 await $('[data-tab="1"]').click();await checkPinned(13,13,1);
 assert.equal(await topCode(),'603009');assert.equal(await status('603009'),'跌停');
 assert.equal(await topCode(1),'600376');
 const dWait=p.waitForEvent('download');await $('#download').click();const f=await dWait;
 await f.saveAs("test.csv");console.log('download',f.suggestedFilename());
 const csv=require('fs').readFileSync('test.csv','utf8');
 assert.match(csv,/10秒涨速%.*1分钟涨速%/);assert.doesNotMatch(csv,/3秒涨速/);
 assert.match(csv,/属性/);assert.match(csv,/昨封板 \/ 今触板/);
 assert.match(csv.split(/\r?\n/)[1],/603009.*北特科技.*跌停/);
 assert.match(csv.split(/\r?\n/)[2],/600376.*首开股份.*昨4连板/);
 assert.match(csv,/昨封板 \/ 触跌停/);assert.match(csv,/今2连板/);
 await $('#tb tr').first().click();assert(await $('#pin').isVisible());
 await $('[data-mode="2"]').click();assert(!(await $('#pin').isVisible()));
 await $('[data-layer="2"]').click();assert.equal(await $('[data-layer="2"]').getAttribute("aria-pressed"),"false");
 await $('[data-layer="2"]').click();
 await $('#graph').hover();assert(await $('#tip').isVisible());
 await $('#graph').click({position:{x:60,y:92}});console.log('replay',await text('#moment'),await text('#cards'));assert.match(await text('#state'),/回放/);
 await $('#latest').click();await $('#play').click();await p.waitForTimeout(700);await $('#play').click();console.log('play',await text('#moment'));assert.notEqual(await text('#moment'),'15:00');
 await $('#latest').click();await $('[data-scope="1"]').click();await $('.evt').first().click();console.log('event',await text('#moment'),await text('#pin'));assert(await $('#pin').isVisible());
 await $('#latest').click();await $('#filter').fill('603357');await $('#filter').press('Enter');console.log("search",await text('#subject'));
 await $('[data-theme="全市场"]').click();await checkPinned(48,110,12);
 await $('[data-tab="0"]').click();assert.equal(await $('#tb tr').count(),67);
 await $('#st').click();assert.equal(await $('#tb tr').count(),68);
 await $('#st').click();await $('#primary').click();await $('[data-theme="机器人"]').click();await $('[data-tab="0"]').click();
 console.log('primary',await text('#cards'));assert.equal(await $('#tb tr').count(),7);
 await $('#primary').click();await $('[data-mode="0"]').click();await $('#expand').click();await p.keyboard.press('Escape');
 await $('#help').click();assert(await $('#modal').isVisible());await p.keyboard.press("Escape");
 await step(10,'15:00:00');
 for(const w of [1280,1161,1024,768,390,360,320]){
   await p.setViewportSize({width:w,height:850});await p.waitForTimeout(120);
   assert(await $('.player').evaluate(el=>el.scrollWidth<=el.clientWidth+1),w+'px 十秒回放条超宽');
   console.log('layout',w,await p.evaluate(()=>[document.documentElement.scrollWidth,...[...document.querySelectorAll('.card,.head,.player,.tablewrap,.graphhead')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.className+':'+(x.scrollWidth-x.clientWidth))]));
   if([1280,390,320].includes(w))await p.screenshot({path:'size'+w+'.png',fullPage:true})
 }
 await $('#choose').click();assert(await $('#rail').isVisible());await $('[data-theme="海南"]').click();assert.equal(await text('#subject'),'海南');
 console.log('errors',errors);assert.deepEqual(errors,[]);
 const q=await b.newPage();await q.context().setOffline(true);await q.goto(url);await q.waitForTimeout(380);console.log("offline",await q.locator('#warning').innerText(),await q.locator('#subject').innerText());
 assert.match(await q.locator('#cards').innerText(),/\+6.31%/);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
