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
const mode=process.argv.find(x=>x.startsWith('--'))?.slice(2)||'';
assert(['','stall','partial','confirm','touch','breadth'].includes(mode),'choose --stall, --partial, --confirm, --touch or --breadth');
const fault=mode==='confirm'?'stall':['touch','breadth'].includes(mode)?'':mode;
const selected=process.argv.slice(2).find(s=>!s.startsWith('--'));
const cases=[
 ['2026-12-22','09:32:03','量子科技','集体退潮','二六三'],
 ['2026-12-25','09:34:51','华为算力','核心回落'],
 ['2026-12-25','09:49:48','华为算力','回流启动'],
 ['2026-12-25','09:50:06','华为算力','强回流'],
 ['2026-12-25','09:50:39','华为算力','题材分歧'],
 ['2026-12-25','09:51:48','华为算力','核心回落'],
 ['2026-12-25','09:53:18','华为算力','题材分歧'],
 ['2026-12-25','14:16:42','华为算力','周期禁做','常山北明']
];
// Two dated observations, then four synthetic paths on a six-name group.
// Vary the quote path, never the production eligibility or risk gates.
const breadthCases=[
 ['09:30:45','回流启动','000888','',/峨眉山.先动，21 秒后跟涨扩散/],
 ['09:30:54','核心回落','000888','',/峨眉山. 9 秒 -1\.23%/],
 ['09:30:21','题材分歧','002104','rear',/后排 3\/3 只回吐过半/],
 ['09:31:03','核心回落','002368','slow',/累计回吐过半.*48 秒 -1\.55%/],
 ['09:31:15','回流启动','002104','follow',/先动，60 秒后跟涨扩散/],
 ['09:31:24','强回流','002104','follow',/广度持续 9 秒/]
].map(([time,kind,code,path,expected])=>['2026-12-25',time,path?'量子科技与AI安全':'消费与老周期',kind,null,{code,path,expected}]);
function fixture(day,time,scenario){
 const {session:s,tape}=JSON.parse(z.gunzipSync(read('../history/'+day+'.json.gz')));
 const review=reviews[s.prevDay],groups=Discipline.roster(review.groups,names);
 const roster=new Set([...groups.flatMap(g=>g.stocks),...review.plans].map(r=>r.code).filter(c=>!/^(30|68)/.test(c)));
 const target=Three.toSec(time),stop=target-9,asof=Three.hms(stop);
 const lines={},prints={},trades={};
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
   trades[c]=changes.filter(([t])=>t>stop&&t<=target+9).map(([t,p])=>[t,Three.hms(t),p])
 }
 // No final-day pool, final high/low, popularity backfill or future
 // minute closes in the preloaded session. Only yesterday's roster.
 const saved={day,prevDay:s.prevDay,asof,stamp:asof.slice(0,5),lines,up:[],down:[],log:[],
   yest:s.yest.filter(x=>roster.has(x.code))};
 if(scenario?.path){
   const cores=['002368','002017','002268'];
   const sample=(c,i)=>{
     if(i<5)return 10;
     if(scenario.path==='follow')return cores.includes(c)||i>=25?10.12:10;
     if(scenario.path==='rear'&&i>=7&&!cores.includes(c))return 10.05;
     if(scenario.path==='slow'&&c===cores[0])return +(10.30-Math.min(i-5,16)*.01).toFixed(2);
     return 10.30
   };
   for(const c of [...cores,'002467','002104','000555']){
     const frames3=Array.from({length:Three.index(asof)+1},(_,i)=>sample(c,i));
     lines[c]={base:10,open:10,down:9,up:11,frames3,delays3:frames3.map(()=>0),p:[10],
       time:asof,highFrom:'09:30:00',tick:{time:asof,price:frames3.at(-1)}};
     prints[c]=prints[c].map(({t})=>{
       const i=(t-34200)/3,price=sample(c,i);
       return {t,price,low:10,high:Math.max(price,sample(c,5))}
     });
     trades[c]=[]
   }
 }
 return {saved,review,prints,trades,target,day}
}
async function run(browser,[day,time,theme,kind,stock,scenario],touch=''){
 const p=await browser.newPage({viewport:{width:1560,height:1080}});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 try{
   await p.route('**/*',route=>route.request().url()===base?
     route.fulfill({path:path.join(__dirname,'../index.html'),contentType:'text/html; charset=utf-8'}):route.abort());
   await p.addInitScript(({day,saved,review,prints,trades,target,theme,kind,stock,delay,fault,touch,focusCode,synthetic})=>{
     // Synthetic between-poll stress test, not the archived price path.
     // Both snapshots are off the floor, at event -1s and +2s.
     if(touch){
       const c='000158',line=saved.lines[c],down=line.down,off=+(down+.21).toFixed(2);
       const repeated=touch==='repeat';
       if(repeated){
         line.downSeenAt=saved.asof;
         line.tick.price=line.frames3[line.frames3.length-1]=down
       }
       for(const x of prints[c]){x.price=off;x.low=repeated||x.t>=target?down:off}
       trades[c]=[[target,'14:16:42',down],[target+1,'14:16:43',off]]
     }
     localStorage.setItem('theme-radar.session.3',JSON.stringify(saved));
     localStorage.setItem('theme-radar.review.v1',JSON.stringify(review));
     if(synthetic)localStorage.setItem('theme-radar.cycle.v1.'+JSON.stringify([day,theme]),'{"priorSplit":true}');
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
     const log=window.bench={calls:[],repairs:[],errors:[],strongShown:false};
     const fetch=window.fetch.bind(window);
     window.fetch=async(url,opts)=>{
       if((fault==='stall'&&log.failure||touch&&String(url).includes('sz000158'))&&String(url).includes('/dealinfo/getMingxiV2?')){
         const sym=new URL(url).searchParams.get('code'),c=sym.slice(2),at=now()-goal;
         // The detail endpoint publishes the synthetic pair together.
         // Earlier background lookups have no data for this gap yet.
         const available=touch&&at<2000?[]:trades[c]||[];
         const data=available.filter(([t])=>t<=target+Math.floor(at/1000))
           .map(([,time,p],i)=>[i,time,p].join('/')).reverse();
         log.repairs.push({c,at,rows:data.length,hasTarget:available.some(([t])=>t===target&&t<=target+Math.floor(at/1000))});
         const response=log.repairs.at(-1);
         await new Promise(resolve=>setTimeout(resolve,140));response.received=now()-goal;
         return Response.json({code:0,data:{date:day.replaceAll('-',''),code:sym,data}})
       }
       if(!String(url).startsWith('https://qt.gtimg.cn/q='))return fetch(url,opts);
       start??=performance.now();
       const n=now(),slots=Math.floor((n-goal-(touch?2000:0))/3000),t=target+slots*3;
       const stamp=new RealDate(goal+28800000+slots*3000+(touch?2000:0)).toISOString().slice(0,19).replace(/\D/g,'');
       const rows=[],syms=String(url).split('=')[1].split(',');
       // Remove the decisive print, e.g. the first move through +3%
       // rather than a laggard that was already below -3% last poll.
       const focus=focusCode||(kind==='集体退潮'?'002467':kind==='题材分歧'&&new RealDate(goal+28800000).toISOString().slice(11,19)==='09:53:18'?'600410':'000158');
       const inject=fault&&slots===0&&syms.some(sym=>sym.slice(2)===focus)&&!log.failure;
       if(inject)log.failure=fault;
       for(const sym of syms){
         const c=sym.slice(2),line=saved.lines[c],x=prints[c]?.find(q=>q.t===t);
         if(inject&&fault==='partial'&&c===focus)continue;
         // Return an explicit unpriced entry for missing tapes. Never
         // represent a missing tape as either a quote or a network drop.
         if(!x||!line){rows.push('v_'+sym+'="";');continue}
         const f=Array(49).fill('');
         Object.assign(f,{2:c,3:x.price,4:line.base,5:line.open,30:stamp,33:x.high,34:x.low,47:line.up,48:line.down});
         rows.push('v_'+sym+'="'+f.join('~')+'";')
       }
       const entry={poll:n-goal,slots,rows:rows.length,requested:syms.length,
         focus:rows.some(row=>row.startsWith((focus[0]==='6'?'v_sh':'v_sz')+focus+'="~'))};log.calls.push(entry);
       await new Promise((resolve,reject)=>{
         const id=setTimeout(resolve,inject&&fault==='stall'?4500:delay);
         opts.signal.addEventListener('abort',()=>{
           clearTimeout(id);entry.aborted=now()-goal;reject(new DOMException('timeout','AbortError'))
         },{once:true})
       });
       entry.received=now()-goal;
       return new Response(rows.join('\n'))
     };
     document.addEventListener('DOMContentLoaded',()=>{
       // Include even transient positives on the main chart or notice stack.
       const track=new MutationObserver(()=>{
         if(document.querySelector('#phaseState b')?.textContent==='强回流'||
           document.querySelector('#flashes [data-kind="强回流"]'))log.strongShown=true
       });
       for(const id of ['phaseState','flashes'])track.observe(document.getElementById(id),{childList:true,subtree:true});
       for(const [id,word] of [['phaseState',kind],['fastLine',stock]]){
         if(!word)continue;
         const el=document.getElementById(id);
         const shown=()=>{
           const b=el.getBoundingClientRect();
           return b.height&&b.top>=0&&b.bottom<=innerHeight&&!el.hidden&&el.innerText.includes(word)&&
             (id!=='fastLine'||(touch?el.innerText.includes('成交核实')&&el.innerText.includes('14:16:42'):el.innerText.includes('跌停')))&&
             (id!=='phaseState'||el.querySelector('time')?.textContent===new RealDate(goal+28800000).toISOString().slice(11,19))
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
   },{...fixture(day,time,scenario),theme,kind,stock,delay:fault==='partial'?90:fault?180:1250,fault,touch,
     focusCode:scenario?.code,synthetic:scenario?.path});
   await p.goto(base);await p.locator('[data-theme="'+theme+'"]').click();
   const incomplete=mode==='confirm'&&kind==='强回流';
   if(touch==='repeat'){
     await p.waitForFunction(()=>window.bench.fastLine,null,{timeout:10800}).catch(()=>{})
   }else if(incomplete){
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots>=1&&c.received>5200),null,{timeout:13000});
     await p.waitForTimeout(500)
   }else await p.waitForFunction(need=>window.bench.phaseState&&(!need||window.bench.fastLine),!!stock,{timeout:10800}).catch(()=>{});
   const result=await p.evaluate(()=>({...window.bench,phase:document.getElementById('phaseState').innerText,
     mode:document.getElementById('state').innerText}));
   assert.deepEqual(errors,[]);
   console.log(day,time,kind,touch,JSON.stringify(result));
   const before=result.calls.find(x=>x.focus&&x.slots>=0&&x.received!=null);
   const evidence=touch?result.repairs.find(r=>r.c==='000158'&&r.hasTarget&&r.rows===2&&r.received>=2000):before;
   assert(evidence&&evidence.received>=(touch?2000:2500),'expected the triggering evidence for '+kind);
   if(fault){
     assert.equal(result.failure,fault);
     const bad=result.calls.find(x=>x.slots===0);
     if(fault==='stall'){
       assert(bad.aborted-bad.poll>=840&&before.poll>=bad.aborted);
       assert(before.slots>=1,'the replacement reads the newer market snapshot')
       assert(result.repairs.length<=5);
       assert.equal(new Set(result.repairs.map(x=>x.c)).size,result.repairs.length);
       if(kind==='题材分歧'){
         for(const c of ['000158','002261','600410'])assert(result.repairs.some(x=>x.c===c));
         assert(result.phaseState?.caption.includes(time),'recover the one-slot split at its original timestamp')
       }
     }else assert.equal(before.requested,1,'only the dropped symbol should be requested again')
   }
   if(mode==='confirm'){
     for(const c of ['000158','002261','600410']){
       const part=result.repairs.find(r=>r.c===c);
       assert(part,'each core must be checked');
       assert.equal(part.hasTarget,!incomplete||c!=='600410','use only dated price changes');
     }
     if(incomplete){
       assert(!result.phaseState&&!result.strongShown,'do not infer sustained strength from an unchanged prior price');
       assert.doesNotMatch(result.phase,/强回流/);
       return {day,time,kind,withheld:true,...result}
     }
   }
   if(touch){
     assert(result.repairs.some(r=>r.c==='000158'&&r.hasTarget&&r.at>0));
     assert.match(result.fastLine?.caption,/常山北明 触跌停已撬.*成交核实/);
     await p.waitForFunction(()=>document.getElementById('riskList').innerText.includes('14:16:42'),null,{timeout:3500});
     assert.match(await p.locator('#phaseState').innerText(),touch==='repeat'?/14:16:33/:/14:16:42/);
     assert.doesNotMatch(await p.locator('#phaseState').innerText(),/首触时刻待核/);
     assert.match(await p.locator('#cycleBar').innerText(),/当日锁定/)
   }
   for(const entry of touch==='repeat'?[result.fastLine]:stock?[result.fastLine,result.phaseState]:[result.phaseState]){
     assert(entry&&entry.submitted>=evidence.received,'no missing, stale or future signal for '+kind);
     assert(entry.paint<=5000,kind+' took '+entry.paint+' ms in the controlled feed benchmark')
   }
   if(scenario){
     assert.match(result.phaseState.caption,scenario.expected);
     if(scenario.path==='rear')assert(!result.strongShown);
     if(['题材分歧','核心回落'].includes(kind)){
       const record=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time});
       assert(await record.count()>0,'persistent risk entry is missing');
       if(scenario.path==='rear')assert.match(await record.first().innerText(),/关联计划|关联持仓/)
     }
     return {day,time,kind,theme,synthetic:scenario.path||false,...result}
   }
   if(kind==='强回流'||kind==='回流启动')for(const name of ['常山北明','拓维信息','华胜天成'])assert(result.phaseState.caption.includes(name));
   if(kind==='周期禁做')assert.match(await p.locator('#cycleBar').innerText(),/当日锁定/);
   if(kind==='核心回落'){
     assert.match(result.phaseState.caption,time==='09:34:51'?/常山北明 9 秒 -1\.36%/:/常山北明 15 秒 -0\.83%/);
     assert(await p.locator('#riskList [data-kind="核心回落"]').count()>0)
   }
   if(kind==='回流启动')assert.match(result.phaseState.caption,/回落风险未解除/);
   if(kind==='集体退潮')assert.match(await p.locator('#cycleBar').innerText(),/仓位＜2成/);
   return {day,time,kind,touch,...result}
 }finally{await p.close()}
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const results=[];
 try{
   if(mode==='touch'){
     for(const type of ['first','repeat'])results.push(await run(browser,cases.at(-1),type))
   }else for(const item of mode==='breadth'?breadthCases:cases)if((!selected||selected===item[1])&&
      (fault!=='stall'||['回流启动','强回流'].includes(item[3])===(mode==='confirm'))){
     try{results.push(await run(browser,item))}catch(e){console.error(e);process.exitCode=1}
   }
   assert(results.length,'no benchmark scenarios ran');
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'stream'+(mode?'-'+mode:'')+'.json'),JSON.stringify(results,null,2))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
