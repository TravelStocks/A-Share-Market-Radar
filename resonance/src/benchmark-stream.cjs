// Replay the checked-in change tapes as sampled HTTP responses, not as a
// historical chart. Only Date's epoch moves. Chrome timers, JS work, local
// I/O, DOM layout and animation frames use real wall time throughout.
// This probes a specified feed delay, not a live provider service guarantee.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const assert=require('node:assert/strict'),{chromium}=require('playwright');
const read=name=>fs.readFileSync(path.join(__dirname,name));
const {Three,Discipline}=new Function(read('model.js')+'\n'+read('discipline.js')+';return {Three,Discipline}')();
const names=JSON.parse(read('stock-names.json')),reviews=JSON.parse(read('review-history.json'));
reviews['2026-12-21']=JSON.parse(read('review-seed.json'));
const base='https://radar.test/resonance/';
const cases=[
 ['2026-12-22','09:32:03','量子科技','集体退潮','二六三'],
 ['2026-12-25','09:49:48','华为算力','回流启动'],
 ['2026-12-25','09:50:06','华为算力','强回流'],
 ['2026-12-25','09:53:18','华为算力','题材分歧'],
 ['2026-12-25','14:16:42','华为算力','周期禁做','常山北明']
];
function fixture(day,time){
 const {session:s,tape}=JSON.parse(z.gunzipSync(read('../history/'+day+'.json.gz')));
 const review=reviews[s.prevDay],groups=Discipline.roster(review.groups,names);
 const roster=new Set([...groups.flatMap(g=>g.stocks),...review.plans].map(r=>r.code).filter(c=>!/^(30|68)/.test(c)));
 const target=Three.toSec(time),stop=target-9,asof=Three.hms(stop);
 const lines={},prints={};
 for(const c of roster){
   const changes=tape.stocks[c],l=s.lines[c];if(!changes?.length||!l?.open)continue;
   const frames3=[],delays3=[];
   let price=l.open,low=price,high=price,k=0;
   const points=[];
   for(let i=0;i<=Three.index(Three.hms(target+9));i++){
     const t=Three.at(i);
     while(k<changes.length&&changes[k][0]<=t){
       price=changes[k++][1];low=Math.min(low,price);high=Math.max(high,price)
     }
     if(t<=stop){
       frames3.push(price);delays3.push(0);
       if(t===stop)lines[c]={base:l.base,down:l.down,up:l.up,open:l.open,time:asof,highFrom:'09:30:00',
         tick:{time:asof,price},frames3,delays3,p:[l.open]}
     }else points.push({t,price,low,high})
   }
   prints[c]=points
 }
 // No final-day pool, final high/low, popularity backfill or future
 // minute closes in the preloaded session. Only yesterday's roster.
 const saved={day,prevDay:s.prevDay,asof,stamp:asof.slice(0,5),lines,up:[],down:[],log:[],
   yest:s.yest.filter(x=>roster.has(x.code))};
 return {saved,review,prints,target,day}
}
async function run(browser,[day,time,theme,kind,stock]){
 const p=await browser.newPage({viewport:{width:1560,height:1080}});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 try{
   await p.route('**/*',route=>route.request().url()===base?
     route.fulfill({path:path.join(__dirname,'../index.html'),contentType:'text/html; charset=utf-8'}):route.abort());
   await p.addInitScript(({day,saved,review,prints,target,theme,kind,stock,delay})=>{
     localStorage.setItem('theme-radar.session.3',JSON.stringify(saved));
     localStorage.setItem('theme-radar.review.v1',JSON.stringify(review));
     if(kind==='周期禁做')localStorage.setItem('theme-radar.cycle.v1.'+JSON.stringify([day,theme]),'{"stage":"range"}');
     const goal=Date.parse(day+'T00:00:00+08:00')+target*1000;
     const RealDate=Date;
     // Place the first poll just before a source update. Eliminate cold
     // launch jitter from this *steady-state* benchmark only. After the
     // first request no timers or paint measurements are adjusted.
     let start;
     const now=()=>Math.floor(goal-3400+(start==null?0:performance.now()-start));
     window.Date=class extends RealDate{
       constructor(...params){super(...(params.length?params:[now()]))}
       static now(){return now()}
     };
     const log=window.bench={calls:[],errors:[]};
     const fetch=window.fetch.bind(window);
     window.fetch=async(url,opts)=>{
       if(!String(url).startsWith('https://qt.gtimg.cn/q='))return fetch(url,opts);
       start??=performance.now();
       const n=now(),slots=Math.floor((n-goal)/3000),t=target+slots*3;
       const stamp=new RealDate(goal+28800000+slots*3000).toISOString().slice(0,19).replace(/\D/g,'');
       const rows=[];
       for(const sym of String(url).split('=')[1].split(',')){
         const c=sym.slice(2),line=saved.lines[c],x=prints[c]?.find(q=>q.t===t);
         if(!x||!line)continue;
         const f=Array(49).fill('');
         Object.assign(f,{2:c,3:x.price,4:line.base,5:line.open,30:stamp,33:x.high,34:x.low,47:line.up,48:line.down});
         rows.push('v_'+sym+'="'+f.join('~')+'";')
       }
       const entry={poll:n-goal,slots,rows:rows.length};log.calls.push(entry);
       await new Promise(resolve=>setTimeout(resolve,delay));entry.received=now()-goal;
       return new Response(rows.join('\n'))
     };
     document.addEventListener('DOMContentLoaded',()=>{
       for(const [id,word] of [['phaseState',kind],['fastLine',stock]]){
         if(!word)continue;
         const el=document.getElementById(id);
         const shown=()=>{
           const b=el.getBoundingClientRect();
           return b.height&&b.top>=0&&b.bottom<=innerHeight&&!el.hidden&&el.innerText.includes(word)&&
             (id!=='fastLine'||el.innerText.includes('跌停'))
         };
         const observer=new MutationObserver(()=>{
           if(!shown())return;
           const submitted=now()-goal;
           requestAnimationFrame(()=>requestAnimationFrame(()=>{
             if(log[id]||!shown())return;
             log[id]={submitted,paint:now()-goal,caption:el.innerText};observer.disconnect()
           }))
         });
         observer.observe(el,{childList:true,attributes:true,subtree:true})
       }
     })
   },{...fixture(day,time),theme,kind,stock,delay:1250});
   await p.goto(base);await p.locator('[data-theme="'+theme+'"]').click();
   await p.waitForFunction(need=>window.bench.phaseState&&(!need||window.bench.fastLine),!!stock,{timeout:10800}).catch(()=>{});
   const result=await p.evaluate(()=>({...window.bench,phase:document.getElementById('phaseState').innerText,
     mode:document.getElementById('state').innerText}));
   assert.deepEqual(errors,[]);
   console.log(day,time,kind,JSON.stringify(result));
   const before=result.calls.find(x=>x.rows&&x.slots===0);
   assert(before&&before.received>=1250,'expected a measured response for '+kind);
   for(const entry of stock?[result.fastLine,result.phaseState]:[result.phaseState]){
     assert(entry&&entry.submitted>=before.received,'no missing, stale or future signal for '+kind);
     assert(entry.paint<=5000,kind+' took '+entry.paint+' ms in the controlled feed benchmark')
   }
   if(kind==='强回流'||kind==='回流启动')for(const name of ['常山北明','拓维信息','华胜天成'])assert(result.phaseState.caption.includes(name));
   if(kind==='周期禁做')assert.match(await p.locator('#cycleBar').innerText(),/当日锁定/);
   if(kind==='集体退潮')assert.match(await p.locator('#cycleBar').innerText(),/仓位＜2成/);
   return {day,time,kind,...result}
 }finally{await p.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const results=[];
 try{
   for(const item of cases)if(!process.argv[2]||process.argv[2]===item[1]){
     try{results.push(await run(browser,item))}catch(e){console.error(e);process.exitCode=1}
   }
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'stream.json'),JSON.stringify(results,null,2))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
