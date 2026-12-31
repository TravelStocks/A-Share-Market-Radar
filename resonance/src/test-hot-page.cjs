// Drive an open tab through 09:15 and a trading session with controlled quotes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const base='https://radar.test/resonance/',html=fs.readFileSync(path.join(__dirname,'../index.html'));
const list=Array.from({length:35},(_,i)=>({order:i+1,code:i===0?'300501':String(600000+i),name:'测试'+i})).reverse();
const day='2026-12-22';
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:1510,height:920}}),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(5000);
  let reads=0;
  await p.clock.install({time:new Date(day+'T09:14:50+08:00')});
  await p.clock.pauseAt(new Date(day+'T09:14:54+08:00'));
  await p.route('**/*',r=>{
   const u=r.request().url();
   if(u===base)return r.fulfill({body:html,contentType:'text/html; charset=utf-8'});
   if(u.startsWith('https://dq.10jqka.com.cn/')){
     reads++;return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{status_code:0,data:{stock_list:list}}})
   }
   return r.abort()
  });
  await p.addInitScript(()=>{
   window.values={};
   const now=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
   const day=()=>now()<'09:25'?'2026-12-21':'2026-12-22';
   const feeds={pools:async()=>({day:day(),stamp:now()<'09:25'?'15:00':now().slice(0,5),up:[],down:[]}),
    yesterday:async()=>({day:'2026-12-21',rows:[]}),
    quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:values[c]??10,prev:10,open:10,high:10,low:values[c]??10,up:11,down:c==='300501'?8:9,time:now()}])),
    minute:async code=>({code,day:day(),prev:10,points:[['09:30',10],['09:55',10],['10:00',10]]})};
   Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  });
  const $=q=>p.locator(q),click=q=>$(q).click(),tick=ms=>p.clock.runFor(ms);
  const prices=async v=>{
   await p.evaluate(v=>window.values=v,v);await click('#refresh');await tick(900)
  };
  await p.goto(base);await tick(1400);assert.equal(reads,0);
  await tick(5100);await $('#hotStamp').filter({hasText:'09:15'}).waitFor();
  await click('#hotToggle');
  assert.equal(await $('#hotStocks button').count(),30);
  assert.equal(await $('#hotStocks button').first().getAttribute('data-hot-stock'),'300501');
  assert.equal(await $('#hotStocks button').last().getAttribute('data-hot-stock'),'600029');
  assert.equal(await $('#tb [data-code="300501"]').count(),0);
  await click('#hotToggle');
  await p.clock.fastForward(660000);await tick(2300);
  await prices({'600029':9.4});
  const auction=$('#riskList [data-stock="600029"][data-kind="深水"] time').first();
  const first=await auction.innerText();
  assert.match(first,/^09:26:/,'do not label auction observations with the future 09:30 slot');
  await tick(4200);
  assert.equal(await auction.innerText(),first,'quote refresh does not move the observation');
  await click('#hotToggle');assert.match(await $('#hotLog').innerText(),new RegExp(first));await click('#hotToggle');
  await prices({});await p.clock.fastForward(2040000);await tick(2300);
  await prices({});await click('[data-theme="AI应用"]');
  const compare=await $('#tb').innerText();
  await prices({'300501':9.5});
  assert.match(await $('#spotlight').innerText(),/情绪核心.*第 1 名/s);
  assert.match(await $('#spotlight').innerText(),/深水/);
  assert.equal(await $('#tb').innerText(),compare);
  assert.equal(await $('#events [data-stock="300501"]').count(),0);
  await click('#clearFlash');await prices({'300501':9.4});
  assert(!await $('#spotlight').isVisible(),'no repeat while still deep');
  await prices({'300501':8});assert.match(await $('#spotlight').innerText(),/跌停/);
  await click('#clearFlash');
  await prices(Object.fromEntries(Array.from({length:20},(_,i)=>[String(600001+i),9.65])));
  assert.match(await $('#hotSummary').innerText(),/集体负反馈/);
  assert.match(await $('#spotlight').innerText(),/集体负反馈/);
  assert.equal(await $('#flashes article').first().getAttribute('data-risk'),'critical');
  await click('#clearFlash');await click('#hotToggle');
  for(const width of [1440,1161,961,820,721,390,320]){
    await p.setViewportSize({width,height:860});
    const over=await $('html,#hotToggle,#hotStocks,#hotSummary,#hotStocks button').evaluateAll(es=>es.some(el=>el.scrollWidth>el.clientWidth+1));
    assert(!over,'overflow at '+width)
  }
  await $('#hotLog button').filter({hasText:'集体负反馈'}).first().click();
  assert.match(await $('#spotlight').innerText(),/异动回放/);
  await click('#clearFlash');await click('#hotToggle');await click('[data-hot-stock="300501"]');
  assert.match(await $('#pin').innerText(),/测试0/);
  await p.reload();await tick(1600);await $('#hotStamp').filter({hasText:'09:15'}).waitFor();
  assert.equal(reads,1,'today’s closed roster should survive refresh');
  assert.deepEqual(errors,[]);console.log('Morning capture, exact ranks, separate model, deep water, floor, collective, replay and caching passed')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
