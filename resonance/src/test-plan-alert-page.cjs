// Exercise a late downside revision with the same exchange timestamp.
// Capture sound requests at the notification boundary without playing audio.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1520,height:950}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));
  p.setDefaultTimeout(4000);
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8')
    .replace('const alertSound=createAlertSound();','const alertSound=createAlertSound(); alertSound.notify=events=>window.calls.push(...events.filter(e=>e.planRank));');
  await p.clock.install({time:new Date('2026-12-22T01:29:59Z')});
  await p.clock.pauseAt(new Date('2026-12-22T01:30:00Z'));
  await p.route('**/*',r=>r.request().url()===base?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
  await p.addInitScript(()=>{
    const day='2026-12-22',prev='2026-12-21',title='量子科技';
    const stocks=['002467','002017','000555'].map((code,i)=>({code,name:['二六三','东信和平','神州信息'][i],role:i?'后排':'总龙'}));
    localStorage.setItem('theme-radar.review.v1',JSON.stringify({
      day:prev,url:'https://travelstocks.github.io/daily-trading-review/pages/test.html#review-ladders',
      groups:[{title,stocks}],holdingDay:day,
      plans:[{code:'002583',name:'海能达',theme:title,executionDay:day}]
    }));
    localStorage.setItem('a-share-holding-plan-'+prev+'-v1',JSON.stringify([{stock:'电科网安',theme:title}]));
    window.calls=[];window.values={};window.lag=0;
    const time=()=>new Date(Date.now()+28800000-window.lag).toISOString().slice(11,19);
    const api={
      pools:async()=>({day,stamp:'09:30',up:[],down:[]}),
      yesterday:async()=>({day:prev,rows:[{code:'600519',name:'贵州茅台',boards:1}]}),
      minute:async code=>({day,code,prev:10,points:[['09:30',10]]}),
      quotes:async codes=>Object.fromEntries(codes.map(code=>{
        const price=window.values[code]??10;
        return [code,{day,code,time:time(),price,prev:10,open:10,high:10,low:price,up:11,down:9}]
      }))
    };
    Object.defineProperty(window,'Feeds',{get:()=>api,set:()=>{}})
  });
  const tick=ms=>p.clock.runFor(ms),calls=()=>p.evaluate(()=>window.calls.map(e=>[e.c,e.time,e.planRank]));
  const update=async lag=>{
    await p.evaluate(ms=>{
      window.lag=ms;window.values={'002467':9,'002017':9.4,'000555':ms?9.45:9.55,'002583':9.4,'002268':9.4}
    },lag);
    await tick(3000)
  };
  await p.goto(base);await tick(6100);await update(0);
  const first=await calls();
  assert.deepEqual(first.map(a=>a[0]).sort(),['002268','002583']);
  assert(first.every(a=>a[2]===4));
  await update(3000);
  const next=await calls();
  assert.deepEqual(next.slice(2).map(a=>a[0]).sort(),['002268','002583']);
  assert(next.slice(2).every(a=>a[1]===first[0][1]&&a[2]===5));
  const card=p.locator('#flashes [data-kind="退潮预警"]');
  assert.equal(await card.count(),2);
  for(const text of await card.allTextContents())assert.match(text,/集体退潮.*二六三跌停/);
  const rail=p.locator('#riskList [data-kind="退潮预警"]');
  assert.equal(await rail.count(),2);
  for(const title of await rail.evaluateAll(ns=>ns.map(n=>n.title)))assert.match(title,/集体退潮/);
  if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'plan-escalation.png')});
  await p.locator('#riskChannels [data-channel="held"]').click();
  assert.equal(await rail.count(),1);
  assert.equal(await rail.first().getAttribute('data-stock'),'002268');
  await p.locator('#riskChannels [data-channel="plan"]').click();
  assert.equal(await rail.count(),2);
  await p.locator('#riskChannels [data-channel="all"]').click();
  await update(6000);assert.deepEqual(await calls(),next);
  assert.deepEqual(errors,[]);
  console.log('Same-second escalation on plan and holding cards, risk rail and sound requests passed.',JSON.stringify(next));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
