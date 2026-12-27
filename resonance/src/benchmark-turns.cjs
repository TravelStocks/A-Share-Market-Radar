// Two identical polls conceal a one-second fall in between. Verify that
// the next quote's new daily low leads to a bounded detail request and
// actual visible risk text, including a holding outside the active chart.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base='https://radar.test/resonance/',root=path.resolve(__dirname,'..');
async function run(browser,mode){
 const p=await browser.newPage({viewport:{width:1600,height:1040}}),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 try{
   await p.route('**/*',r=>r.request().url()===base?r.fulfill({path:path.join(root,'index.html')}):r.abort());
   await p.addInitScript(({mode})=>{
     const day='2026-12-22',target=Date.parse(day+'T10:00:16+08:00'),RealDate=Date;
     const code=mode==='off'?'600519':'002268';
     let start;
     const elapsed=()=>Math.floor(start==null?-3400:performance.now()-start-3400);
     window.Date=class extends RealDate{
       constructor(...a){super(...(a.length?a:[target+elapsed()]))}
       static now(){return target+elapsed()}
     };
     const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
     const stamp=ms=>new RealDate(target+ms+28800000).toISOString().slice(11,19);
     const log=window.result={mode,code,polls:[],proofs:[]};
     if(mode==='plan')localStorage.setItem('a-share-operation-plan-2026-12-21-v2',
       JSON.stringify([{stock:code,entryDay:'12/22',theme:'量子科技'}]));
     else localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify([{stock:code}]));
     const frames3=Array(604).fill(10);
     localStorage.setItem('theme-radar.session.3',JSON.stringify({day,prevDay:'2026-12-21',asof:'10:00:09',
       stamp:'10:00',up:[],down:[],yest:[],lines:{[code]:{base:10,open:10,up:11,down:9,frames3,
         delays3:frames3.map(()=>0),time:'10:00:09',tick:{time:'10:00:09',price:10},p:[10]}}}));
     const feeds={
       pools:async()=>({day,stamp:'10:00',up:[],down:[]}),
       yesterday:async()=>({day:'2026-12-21',rows:[]}),
       minute:async c=>({day,code:c,prev:10,points:[['09:30',10],['10:00',10]]}),
       quotes:async codes=>{
         start??=performance.now();
         const at=elapsed(),time=stamp(at);
         await sleep(1250);
         if(codes.includes(code))log.polls.push({time,at,received:elapsed()});
         return Object.fromEntries(codes.map(c=>[c,{day,code:c,time,price:10,prev:10,open:10,high:10,
           low:c===code&&at>=2000?9.6:10,up:11,down:9}]))
       },
       recent:async c=>{
         if(c!==code||elapsed()<2000)return {day,code:c,points:[]};
         const r={at:elapsed()};log.proofs.push(r);
         await sleep(450);r.received=elapsed();
         return {day,code,points:mode==='empty'?[]:[['10:00:16',9.6],['10:00:17',10]]}
       }
     };
     Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}});
     const visible=el=>{
       if(!el.isConnected||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
       const b=el.getBoundingClientRect();
       return b.width>0&&b.height>0&&b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight
     };
     function check(){
       for(const el of document.querySelectorAll('#flashes article')){
         if(!visible(el)||el.dataset.stock!==code||!el.innerText.includes('10:00:16')||!el.innerText.includes('快速下杀')||
           mode!=='plan'&&!el.innerText.includes('持仓回撤'))continue;
         requestAnimationFrame(()=>{if(!log.paint&&visible(el)){log.caption=el.innerText;log.paint=elapsed()}});
       }
       if(!log.paint&&elapsed()<6300)requestAnimationFrame(check)
     }
     document.addEventListener('DOMContentLoaded',check)
   },{mode});
   await p.goto(base);
   await p.waitForFunction(()=>result.paint||result.polls.some(q=>q.received>=6200),null,{timeout:15000});
   await p.waitForTimeout(460);
   const result=await p.evaluate(()=>({...window.result,
     rail:[...document.querySelectorAll('#riskList button')].filter(x=>x.dataset.stock===window.result.code)
       .map(x=>x.innerText).filter(t=>t.includes('10:00:16')),
     ledger:(JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')||'{}').rows||[])
       .filter(r=>r.time==='10:00:16')}));
   console.log(JSON.stringify(result));
   assert.deepEqual(errors,[]);
   assert.equal(result.proofs.length,1);
   const proof=result.proofs[0];
   assert(proof.at>=result.polls.find(r=>r.time==='10:00:18').received);
   if(mode==='empty'){
     assert(!result.paint&&!result.rail.length&&!result.ledger.length,'no trade proof, no timed signal')
   }else{
     assert(result.paint>=proof.received&&result.paint<=5000,'visible within five seconds');
     assert.match(result.caption,/4\.00%/);
     if(mode==='off')assert.match(result.caption,/贵州茅台/);
     assert.match(result.caption,/补查[\s\S]+10:00:18 报 10\.00/);
     for(const kind of ['瞬时急杀','快速下杀',...mode==='plan'?[]:['持仓回撤'],...mode==='off'?[]:['核心急跌']]){
       const rows=result.ledger.filter(r=>r.kind===kind);
       assert.equal(rows.length,1,kind);
       assert(rows[0].input>=proof.received&&rows[0].total>=rows[0].input&&rows[0].total<=5000,kind);
       assert(result.rail.some(t=>t.includes(kind)),kind+' missing from risk list')
     }
     if(process.env.RADAR_SHOTS)await p.locator('#spotlight').screenshot({path:path.join(process.env.RADAR_SHOTS,'turn-'+mode+'.png')})
   }
   return result
 }finally{await p.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const runs=[];
   for(const mode of process.argv.length>2?process.argv.slice(2):['holding','plan','off','empty'])runs.push(await run(browser,mode));
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'interval-turns.json'),JSON.stringify(runs,null,2))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
