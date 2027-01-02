// Simulated exchange clock with dated 09:25 quotes, no network requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1520,height:950}}),errors=[];
  p.on('pageerror',e=>{console.error(e);errors.push(String(e))});
  p.setDefaultTimeout(4000);
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  await p.clock.install({time:new Date('2026-12-22T01:24:59Z')});
  await p.clock.pauseAt(new Date('2026-12-22T01:25:00Z'));
  await p.route('**/*',r=>r.request().url()===base?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
  await p.addInitScript(()=>{
    const day='2026-12-22',prev='2026-12-21',title='量子科技';
    const stocks=['002467','002017','000555'].map((code,i)=>({code,name:['二六三','东信和平','神州信息'][i],role:i?'后排':'总龙'}));
    localStorage.setItem('theme-radar.review.v1',JSON.stringify({
      day:prev,url:'https://travelstocks.github.io/daily-trading-review/pages/test.html#review-ladders',
      groups:[{title,stocks,stage:'一致高潮'}],holdingDay:day,
      plans:[{code:'002583',name:'海能达',theme:title,executionDay:day}]
    }));
    localStorage.setItem('a-share-holding-plan-'+prev+'-v1',JSON.stringify([{stock:'电科网安',theme:title}]));
    window.values={};window.lag=0;
    const time=()=>new Date(Date.now()+28800000-window.lag).toISOString().slice(11,19);
    const api={
      pools:async()=>({day,stamp:'09:30',up:[],down:[]}),
      yesterday:async()=>({day:prev,rows:[{code:'600519',name:'贵州茅台',boards:1}]}),
      minute:async code=>({day,code,prev:10,points:[]}),
      quotes:async codes=>Object.fromEntries(codes.map(code=>{
        const price=window.values[code]??9.7;
        return [code,{day,code,time:time(),price,prev:10,open:9.7,high:10,low:price,up:11,down:9}]
      }))
    };
    Object.defineProperty(window,'Feeds',{get:()=>api,set:()=>{}})
  });
  const tick=ms=>p.clock.runFor(ms);
  const cells=p.locator('#rhythmTrack button');
  await p.goto(base);await tick(7050);
  const read=()=>cells.allTextContents();
  // The cloud catalog is offline. Future embedded closes must stay hidden.
  const prior=()=>p.locator('#trailSummary time').allTextContents();
  const previous=await prior();
  assert.equal(previous.length,5);
  assert.equal(previous.at(-1),'12/21');
  assert(previous.every(d=>d==='—'||d<'12/22'));
  console.log(await read(),await p.locator('#asof').innerText());
  if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'auction.png')});
  assert.match((await read())[0],/分歧/);
  assert.doesNotMatch((await read())[0],/开价参考/);
  assert.match((await read())[1],/待开盘/);
  assert(await p.locator('#climaxNotice').isVisible());
  await p.clock.fastForward(293000);
  await p.evaluate(()=>window.values={'002467':10,'002017':10,'000555':10,'002583':10,'002268':10});
  await tick(9050);
  console.log(await read());
  assert.match((await read())[0],/分歧/);
  assert.match((await read())[1],/转回流/);
  assert.equal(await cells.nth(1).getAttribute('aria-current'),'step');
  assert.match(await p.locator('#rhythmNow').innerText(),/回流/);
  assert.match((await read())[2],/未到/);
  assert(await p.locator('#climaxNotice').isVisible());
  assert(await p.locator('#rhythmDay').isHidden());
  // Same page, same roster, controlled late quotes and no published minutes.
  await p.clock.fastForward(19784000);
  await tick(3000);
  assert(await p.locator('#rhythmDay').isHidden());
  await p.evaluate(()=>window.values={'002467':10.4,'002017':10.3,'000555':10.1,'002583':10.3,'002268':10.4});
  await tick(11000);
  console.log('settled',await p.locator('#asof').innerText(),await p.locator('#rhythmDay').textContent());
  assert(await p.locator('#rhythmDay').isVisible());
  assert.match(await p.locator('#rhythmDay').textContent(),/今日定调弱回流/);
  assert(await p.locator('#climaxNotice').isVisible());
  assert.equal((await prior()).at(-1),'12/21');
  assert.deepEqual(errors,[]);
  console.log('Auction result, intraday turn and persistent no-chase notice passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
