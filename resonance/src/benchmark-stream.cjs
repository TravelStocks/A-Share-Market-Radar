// Replay the checked-in change tapes as sampled HTTP responses, not as a
// historical chart. Only Date's epoch moves. Chrome timers, JS work, local
// I/O, DOM layout and animation frames use real wall time throughout.
// This probes a specified feed delay, not a live provider service guarantee.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const assert=require('node:assert/strict');
const read=name=>fs.readFileSync(path.join(__dirname,name));
const {Three,Discipline}=new Function(read('model.js')+'\n'+read('discipline.js')+';return {Three,Discipline}')();
const names=JSON.parse(read('stock-names.json')),reviews=JSON.parse(read('review-history.json'));
reviews['2026-12-21']=JSON.parse(read('review-seed.json'));
const base='https://radar.test/resonance/';
const mode=process.argv.find(x=>x.startsWith('--'))?.slice(2)||'';
assert(['','stall','partial','confirm','touch','breadth','burst','intra','interval','hold','reopen','continuity','skew','align','critical','linked','background','phase','dated','overflow','pressure','window','blackout','switch','slow','slowphase','stalephase','brief','reserve','stuck','seals'].includes(mode),'unknown benchmark mode');
const largeView=mode==='pressure'||mode==='switch';
const batchFault=['confirm','intra'].includes(mode)?'stall':['stall','partial'].includes(mode)?mode:'';
const intra=['intra','interval'].includes(mode);
const linked=mode==='linked',reopen=linked||mode==='reopen';
const simultaneous=['600519','600036','601398','601288','000001','600030','600000'];
const selected=process.argv.slice(2).find(s=>!s.startsWith('--'));
const smallBurst=mode==='burst'&&selected;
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
// Dated observations followed by synthetic paths on a six-name group.
// Vary the quote path, never the production eligibility or risk gates.
const breadthCases=[
 ['09:30:45','回流启动','000888','',/峨眉山.先动，21 秒后跟涨扩散/],
 ['09:30:54','核心回落','000888','',/峨眉山. 9 秒 -1\.23%/],
 ['09:30:21','题材分歧','002104','rear',/后排 3\/3 只回吐过半/],
 ['09:31:03','核心回落','002368','slow',/累计回吐过半.*48 秒 -1\.55%/],
 ['09:31:15','回流启动','002104','follow',/先动，60 秒后跟涨扩散/],
 ['09:31:24','强回流','002104','follow',/广度持续 9 秒/]
].map(([time,kind,code,path,expected])=>['2026-12-25',time,path?'量子科技与AI安全':'消费与老周期',kind,null,{code,path,expected}]);
const nextCoreCases=[
 ['2026-12-25','09:34:06','量子科技与AI安全','002268',/电科网安 12 秒 -0\.87%/],
 ['2026-12-28','09:30:45','锂电池','600293',/三峡新材 6 秒 -0\.87%/],
 ['2026-12-28','09:31:57','锂电池','002882',/金龙羽 9 秒 -0\.86%/],
 ['2026-12-28','09:32:39','锂电池','600293',/三峡新材 6 秒 -1\.64%/]
].map(([day,time,theme,code,expected])=>[day,time,theme,'核心回落',null,{code,expected}]);
const continuityCases=[
 ['09:30:18','题材分歧','overlap','',0,/较 09:30:12 .*常山北明 \+1\.00%.*拓维信息 -1\.00%/],
 ['09:30:19','题材分歧','stagger','',2,/较 09:30:16 .*拓维信息 \+1\.20%.*华胜天成 -1\.19%/],
 ['09:30:16','题材分歧','blink','stall',2,/常山北明 -1\.20%/],
 ['09:30:23','核心回落','retry','partial',1,/常山北明/],
 ['09:30:24','强回流','unproven','',0],
 ['09:30:24','核心回落','second-anchor','',0,/拓维信息 9 秒 -0\.86%/],
 ['09:30:24','核心回落','second-anchor-proof','',0,/拓维信息 9 秒 -0\.86%/],
 ['09:30:30','强回流','handoff','',0,/广度持续 9 秒/],
 ['09:30:30','强回流','partial-quorum','',0,/广度持续 9 秒/]
].map(([time,kind,path,fault,offset,expected])=>['2026-12-25',time,'华为算力',kind,null,
 {path,fault,offset,expected,lags:path==='stagger'?{'600410':2}:undefined}]);
function fixture(day,time,scenario){
 const {session:s,tape}=JSON.parse(z.gunzipSync(read('../history/'+day+'.json.gz')));
 assert.equal(s.day,day);assert.equal(tape.day,day);
 assert(s.prevDay<day);
 const prior=reviews[s.prevDay],fixed=s.review;
 if(fixed)assert.equal(fixed.day,s.prevDay);
 const review={...prior,...fixed,plans:(prior?.plans||[]).filter(p=>!p.executionDay||p.executionDay===day)};
 assert.equal(review.day,s.prevDay);
 const second=scenario?.path?.startsWith('second-anchor');
 if(second){
   review.groups=[{title:'华为算力',stocks:['000158','002261','600410',...simultaneous.slice(0,4)]
     .map((code,j)=>({code,name:names[code]||'样本'+j,role:j<3?'核心':'后排'}))}];
   review.holdings=[];review.plans=[]
 }
 if(mode==='overflow'||largeView||scenario?.large){
   const stocks=Array.from({length:scenario.path==='crowded'?8:78},(_,i)=>({code:String(600001+i),name:'样本'+(i+1),role:'核心'}));
   review.groups=[{title:'对照组',stocks},{title:'华为算力',stocks:['002261','600410','000158']
     .map(code=>({code,name:names[code],role:'核心'}))}];
   review.holdings=[];review.plans=[]
 }
 const groups=Discipline.roster(review.groups,names);
 const roster=new Set([...groups.flatMap(g=>g.stocks),...review.plans].map(r=>r.code).filter(c=>!/^(30|68)/.test(c)));
 const target=Three.toSec(time)+(scenario?.offset||(intra||reopen&&!linked?1:0)),stop=target-9-(scenario?.refLag||0),asof=Three.hms(stop);
 const lines={},prints={},trades={};
 for(const c of roster){
   const changes=tape.stocks[c],l=s.lines[c];if(!changes?.length||!l?.open)continue;
   const lag=scenario?.lags?.[c]||0;
   const frames3=[],delays3=[];
   let price=l.open,low=price,high=price,k=0;
   const points=[];
   for(let i=0;i<=Three.index(Three.hms(target+9));i++){
     const t=Three.at(i);
     const actual=Math.max(34200,t-lag);
     while(k<changes.length&&changes[k][0]<=actual){
       price=changes[k++][1];low=Math.min(low,price);high=Math.max(high,price)
     }
     if(t<=stop){
       frames3.push(price);delays3.push(t-actual);
       if(t===stop)lines[c]={base:l.base,down:l.down,up:l.up,open:l.open,time:Three.hms(actual),highFrom:'09:30:00',
         tick:{time:Three.hms(actual),price},frames3,delays3,p:[l.open]}
     }else points.push({t,price,low,high})
   }
   if(scenario?.gap&&c===scenario.code){
     // Replay the last price as it was before the outage. Remove all
     // later samples for this stock, including the startup history.
     const line=lines[c],cut=target-scenario.gap,slot=Three.index(Three.hms(cut));
     const price=line.frames3[slot],stamp=Three.hms(cut);
     assert(price>line.down&&line.time>stamp);
     line.frames3.length=line.delays3.length=slot+1;
     line.time=line.tick.time=stamp;line.tick.price=price;
     for(const x of points)Object.assign(x,{price,lag:x.t-cut,high:price,low:price})
   }
   prints[c]=points
   const since=scenario?.recentHistory?target-84:stop+1;
   trades[c]=changes.filter(([t])=>t>=since&&t<=target+9).map(([t,p])=>[t,Three.hms(t),p])
 }
 // No final-day pool, final high/low, popularity backfill or future
 // minute closes in the preloaded session. Only yesterday's roster.
 const saved={day,prevDay:s.prevDay,asof,stamp:asof.slice(0,5),lines,up:[],down:[],log:[],
   yest:s.yest.filter(x=>roster.has(x.code))};
 if(mode==='align'||day==='2026-12-25'&&(scenario?.complete||
    time==='09:50:06'&&['','hold','partial'].includes(mode))){
   const from=scenario?.clipped?stop+1:target-(mode==='align'?30:72);
   for(const [c,rows] of Object.entries(require('./core-prints.cjs').verified(tape)))
     trades[c]=rows.filter(([t])=>t>=from&&t<=target+9).map(([t,p])=>[t,Three.hms(t),p])
 }else if(largeView||scenario?.large){
   // For the floor cases preserve the three archived paths. Only the
   // independent group used to move the deciding core to #81 is synthetic.
   const crowded=scenario.path==='crowded',times=prints['000158'].map(x=>x.t);
   for(const c of roster){
     if(!crowded&&['002261','600410','000158'].includes(c))continue;
     const price=t=>!crowded?10:c==='000158'&&t===34216?9.55:t<34215?9.96:t<34221?10.09:10.03;
     const frames3=Array.from({length:Three.index(asof)+1},(_,i)=>price(Three.at(i)));
     lines[c]={base:10,up:11,down:9,open:frames3[0],p:[frames3[0]],time:asof,highFrom:'09:30:00',
       frames3,delays3:frames3.map(()=>0),tick:{time:asof,price:frames3.at(-1)}};
     prints[c]=times.map(t=>({t,price:price(t),low:crowded?c==='000158'&&t>=34216?9.55:9.96:10,
       high:crowded&&t>=34215?10.09:10}));
     trades[c]=[];
     if(crowded)for(let t=stop;t<=target+9;t++)if(t%3===0||c==='000158'&&t===34216)
       trades[c].push([t,Three.hms(t),price(t)])
   }
 }else if(mode==='continuity'||mode==='overflow'){
   if(mode==='overflow')for(const {code} of review.groups[0].stocks){
     const frames3=Array(Three.index(asof)+1).fill(10);
     lines[code]={base:10,open:10,down:9,up:11,frames3,delays3:frames3.map(()=>0),time:asof,p:[10],
       highFrom:'09:30:00',tick:{time:asof,price:10}};
     prints[code]=prints['000158'].map(({t})=>({t,price:10,low:10,high:10}));
     trades[code]=[]
   }
   for(const c of second?[...roster]:['000158','002261','600410']){
     const first=c==='000158',swap=scenario.path==='handoff';
     const value=t=>{
       if(scenario.path==='carry')return t<34215?10:
         c===scenario.code?(t===34217?10.02:10.12):t===34215?10.03:t<34218?10.06:10.12;
       if(second)return t<34215?10:t<34218?10.50:t<34221?(first?10.30:c==='002261'?10.43:10.50):
         c==='002261'?(t<34224?10.48:10.41):10.65;
       if(scenario.path==='overlap')return t<34215?10:t<34218?(first?10.2:c==='002261'?10:10.05):
         first?10.1:c==='002261'?9.9:10;
       if(scenario.path==='stagger')return c==='600410'&&t>=34216&&t<34219||c==='002261'&&t>=34218&&t<34221?10.12:10;
       if(scenario.path==='blink')return t===34216?(first?9.88:c==='002261'?10.12:10):10;
       if(t<34215)return 10;
       if(first&&t===34223&&scenario.path==='dip')return 9.87;
       if(first&&t===34223&&scenario.path==='retry')return 9.98;
       if(swap&&(first&&t>=34219||c==='600410'&&t<34221))return 10.07;
       return 10.12
     };
     const frames3=Array.from({length:Three.index(asof)+1},(_,i)=>value(Three.at(i)));
     const delays3=frames3.map(()=>0);
     if(swap&&first)delays3[7]=2;
     const at=Three.hms(stop-delays3.at(-1));
     lines[c]={base:10,open:10,down:9,up:11,frames3,delays3,p:[10],time:at,
       highFrom:'09:30:00',tick:{time:at,price:frames3.at(-1)}};
     if(scenario.path==='partial-quorum'){
       // At :20 two leaders are below +0.8%. The third last updated
       // at :16 and cannot meet the two-leader rule single-handedly.
       if(c==='600410')delays3[6]=2;
       else lines[c].extra3=[['09:30:20',10.07]]
     }
     if(second)prints[c]=Array.from({length:9},(_,i)=>({t:stop+(i+1)*3}));
     prints[c]=prints[c].map(({t})=>{
       if(scenario.path==='carry'&&t===34218){
         const lag=c===scenario.code?1:2,price=value(t-lag);
         return {t,lag,price,high:Math.max(10,price,c===scenario.code?10.12:0),low:10}
       }
       const price=value(t-(scenario.lags?.[c]||0));
       return {t,price,high:Math.max(10,price),low:Math.min(10,price)}
     });
     trades[c]=[];
     if(!(first&&scenario.path==='unproven'))for(let t=stop;t<=target+(second?18:9);t++)
       if(!(swap&&first&&t===stop)&&(t%3===0||value(t)!==value(t-1)))trades[c].push([t,Three.hms(t),value(t)])
   }
 }else if(scenario?.path){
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
     trades[c]=prints[c].map(({t,price})=>[t,Three.hms(t),price])
   }
 }
 // Add seven synthetic simultaneous falls to a real theme retreat.
 if(mode==='burst')for(const code of simultaneous){
   const frames3=Array(Three.index(asof)+1).fill(10);
   lines[code]={base:10,open:10,down:9,up:11,frames3,delays3:frames3.map(()=>0),p:[10],
     time:asof,highFrom:'09:30:00',tick:{time:asof,price:10}};
   prints[code]=prints['002467'].map(({t})=>({t,price:t<target?10:9,low:t<target?10:9,high:10}));
   trades[code]=[]
 }
 if(intra)for(const c of ['000158','002261','600410']){
   // In the late case the first pulse at :15 is only 0.9%. Breadth
   // qualifies at :27. A dip at :35 is 0.59% from the last snapshot
   // but 0.89% from the earlier peak, followed by a rebound at :36.
   const late=target===34236;
   const value=t=>t<34215?10:late?t<34227?10.09:t===34233&&c==='000158'?10.09:10.12:
     c!=='000158'||t<target?10.12:10.60;
   const frames3=Array.from({length:Three.index(asof)+1},(_,i)=>value(Three.at(i)));
   lines[c]={base:10,open:10,down:9,up:11,frames3,delays3:frames3.map(()=>0),p:[10],
     time:asof,highFrom:'09:30:00',tick:{time:asof,price:frames3.at(-1)}};
   prints[c]=prints[c].map(({t})=>{
     const price=value(t);
     return {t,price,high:late&&t>=34227?10.12:price,low:10}
   });
   trades[c]=c==='000158'?[[target-2,Three.hms(target-2),late?10.09:10.50],[target-1,Three.hms(target-1),late?10.03:10.30]]:[]
 }
 if(reopen){
   // Snapshot prices never hit the limit. The floor is known only
   // from the delayed trade response. Both linked names are positive.
   for(const [code,price] of Object.entries({'002467':linked?9.06:9.12,'002017':9.4,'000555':9.45,
           '002268':9.9,'002583':10.11,'003029':10.1})){
     const frames3=Array(Three.index(asof)+1).fill(price);
     lines[code]={base:10,open:price,down:9,up:11,frames3,delays3:frames3.map(()=>0),p:[price],
       time:asof,highFrom:'09:30:00',tick:{time:asof,price}};
     prints[code]=prints[code].map(({t})=>({t,price,high:price,low:!linked&&code==='002467'&&t>=target?9:price}));
     trades[code]=code==='002467'?[[Three.toSec(time),time,9]]:[]
   }
 }
 if(mode==='blackout'&&scenario.variant==='opened'||mode==='slow'&&['opened','retouch'].includes(scenario.variant)){
   const t=Three.toSec(time)+1;
   trades['000158'].push([t,Three.hms(t),16.82]);
   if(scenario.variant==='retouch')trades['000158'].push([t+1,Three.hms(t+1),16.59])
 }
 if(mode==='brief'){
   // Keep all snapshots flat. Only the trade page contains the
   // transient sell-off and its rebound. No floor price is present.
   const code=scenario.code,at=Three.toSec(time),frames3=Array(Three.index(asof)+1).fill(10);
   lines[code]={base:10,open:10,down:9,up:11,frames3,delays3:frames3.map(()=>0),p:[10],
     time:asof,highFrom:'09:30:00',tick:{time:asof,price:10}};
   prints[code]=prints[code].map(({t})=>({t,price:10,low:10,high:10}));
   trades[code]=[[-3,10],[0,scenario.dip],[1,10]].map(([d,v])=>[at+d,Three.hms(at+d),v]);
   if(scenario.variant==='conflict')trades[code].splice(2,0,[at,time,9.55])
 }
 return {saved,review,prints,trades,target:Three.toSec(time),refLag:scenario?.refLag||0,day,intra,reopen,hold:mode==='hold',burst:mode==='burst'?simultaneous:null}
}
async function run(browser,[day,time,theme,kind,stock,scenario],touch=''){
 const fault=scenario?.fault??batchFault;
 const p=await browser.newPage({viewport:scenario?.viewport||{width:1560,height:1080}});
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 try{
   // Explicit focus allows the fixed Huawei scenario outside the daily four.
   const entry=base+(theme==='华为算力'?'?focus=000158':'');
   await p.route('**/*',route=>route.request().url()===entry?
     route.fulfill({path:path.join(__dirname,'../index.html'),contentType:'text/html; charset=utf-8'}):route.abort());
   await p.addInitScript(({day,saved,review,prints,trades,target,refLag,theme,kind,stock,delay,fault,touch,focusCode,synthetic,burst,intra,hold,reopen,skew,lags,chart,phaseLag,delayedPrint,overflow,slowReply,blackout,slow,stalePhase,brief,cold,reserve,dayFault,seals,frozen})=>{
     // Conditional stress test. Change only the last pre-event tick in
     // this browser, leaving the archived tape and seal time untouched.
     const step=seals&&seals.includes('step');
     const printsOnly=seals&&seals.includes('prints');
     if(seals&&/rapid|deep|step/.test(seals)){
       const prev=prints[focusCode].find(q=>q.t===target-3);
       prev.price=+(saved.lines[focusCode].base*(seals.includes('deep')?.925:seals.startsWith('lock')?1.03:1)).toFixed(2);
       prev.high=Math.max(prev.high,prev.price);
       prev.low=Math.min(prev.low,prev.price);
       if(step){
         // The only fresh execution is one cent above the limit. The
         // later seal is available exclusively from the independent pool.
         const t=target-1,p=+(saved.lines[focusCode].down+.01).toFixed(2);
         trades[focusCode]=[[t,new Date(Date.parse(day+'T00:00:00+08:00')+28800000+t*1000).toISOString().slice(11,19),p]]
       }
     }
     if(reopen){
       localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify([{stock:'002583',theme}]));
       localStorage.setItem('a-share-operation-plan-2026-12-21-v2',JSON.stringify([{stock:'003029',theme,entryDay:'12/22'}]))
     }
     if(burst){
       localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify([{stock:burst[0]}]));
       localStorage.setItem('a-share-operation-plan-2026-12-21-v2',JSON.stringify(burst.slice(1).map(stock=>({stock,entryDay:'12/22'}))))
     }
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
     if(synthetic||intra)localStorage.setItem('theme-radar.cycle.v1.'+JSON.stringify([day,theme]),'{"priorSplit":true}');
     if(kind==='周期禁做')localStorage.setItem('theme-radar.cycle.v1.'+JSON.stringify([day,theme]),JSON.stringify({stage:slow==='fall'?'fall':'range'}));
     const goal=Date.parse(day+'T00:00:00+08:00')+target*1000;
     const RealDate=Date;
     // Place the first poll just before a source update. Eliminate cold
     // launch jitter from this *steady-state* benchmark only. After the
     // first request no timers or paint measurements are adjusted.
     let start;
     // A cold start has only one poll before the trigger. A stale group
     // is one tick behind. A sparse batch lacks corroborating clocks.
     const lead=cold?400:phaseLag?5750+phaseLag*1000:3400+1000*refLag;
     const now=()=>Math.floor(goal-lead+(start==null?0:performance.now()-start));
     window.Date=class extends RealDate{
       constructor(...params){super(...(params.length?params:[now()]))}
       static now(){return now()}
     };
     const log=window.bench={calls:[],repairs:[],errors:[],strongShown:false,longTasks:[]};
     document.addEventListener('click',e=>{
       if(!e.isTrusted||e.target.closest('[data-theme]')?.dataset.theme!==(chart||theme))return;
       log.click=now()-goal;
       requestAnimationFrame(()=>requestAnimationFrame(()=>{
         if(document.getElementById('subject').textContent===(chart||theme))log.switchPaint=now()-goal
       }))
     },true);
     if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
       new PerformanceObserver(list=>{
         for(const task of list.getEntries())if(start!=null&&task.duration>=100)
           log.longTasks.push({at:Math.round(task.startTime-start-lead),duration:Math.round(task.duration)})
       }).observe({type:'longtask'})
     }
     const fetch=window.fetch.bind(window);
     window.fetch=async(url,opts)=>{
       if(seals&&String(url).includes('/getTopicDTPool?')){
         const at=now()-goal,urlDate=new URL(url).searchParams.get('date');
         const mark={at,urlDate};(log.pool??=[]).push(mark);
         const key=day.replaceAll('-',''),c=focusCode,line=saved.lines[c];
         const time=Number(new RealDate(goal+28800000).toISOString().slice(11,19).replaceAll(':',''));
         const pool=[];
         // A synthetic exchange-timed last seal. The end-of-day pool
         // cannot tell us when an intraday response became available.
         if(!printsOnly&&urlDate===key&&at>=(seals.includes('later')?4500:2000)){
           mark.hit=true;
           const pct=(line.down/line.base-1)*100;
           mark.zdp=seals.includes('-gap')?Number(pct.toFixed(2)):pct;
           pool.push({c,m:0,n:stock,p:Math.round(line.down*1000),lbt:time,
             zdp:mark.zdp,oc:0,fba:120000})
         }
         await new Promise(resolve=>setTimeout(resolve,seals==='lagged'?1650:420));
         mark.received=now()-goal;
         return Response.json({rc:0,data:{tc:pool.length,qdate:Number(key),pool}})
       }
       const outage=reserve==='outage'||reserve==='outage-alt';
       const secondary=(reserve==='secondary'||reserve==='outage-alt')&&String(url).includes('/appstock/app/minute/query?code=');
       if(reserve&&String(url).includes('/appstock/app/day/query?code=')||secondary){
         const sym=new URL(url).searchParams.get('code'),c=sym.slice(2),line=saved.lines[c];
         const at=now()-goal,entry={at,c,secondary};(log.reserve??=[]).push(entry);
         const x=prints[c]?.find(p=>p.t===target);
         // In the early case a background chart request already has
         // the fresh snapshot. In the other cases only a later call has it.
         const failed=dayFault&&!secondary&&at>=2000;
         // A long outage starts well before the dated trigger. Both
         // fallbacks initially lack evidence. Only a NEW fetch can
         // return the original target print after publication.
         const missing=outage?at<500||secondary!==(reserve==='outage-alt'):
           reserve==='secondary'&&!secondary||reserve!=='early'&&at<(reserve==='stuck'?2000:3500);
         if(!line||!x||c!==focusCode||!failed&&missing)return Response.json({code:0,data:{}});
         if(failed){
           entry.failure=dayFault;
           if(dayFault==='unavailable')return new Response('',{status:503});
           if(dayFault==='timeout')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>{
             entry.abort=now()-goal;reject(opts.signal.reason)
           },{once:true}))
         }
         const qt=Array(49).fill(''),key=day.replaceAll('-','');
         Object.assign(qt,{2:c,3:String(x.price),4:String(line.base),33:String(x.high),34:String(x.low),
           30:key+new RealDate(goal+28800000).toISOString().slice(11,19).replaceAll(':',''),47:String(line.up),48:String(line.down)});
         // A background request can predate the trigger. Release its
         // snapshot only after it exists and the previous tick has arrived.
         await new Promise(resolve=>setTimeout(resolve,reserve==='early'?Math.max(500,1800-at):500));
         if(failed)qt[30]=key+new RealDate(goal+28800000-6000).toISOString().slice(11,19).replaceAll(':','');
         else entry.received=now()-goal;
         const data=secondary?{date:key,data:[]}:[{date:key,data:[]}];
         return Response.json({code:0,data:{[sym]:{qt:{[sym]:qt},data}}})
       }
       if(((step||printsOnly)&&String(url).includes(focusCode)||slow||blackout&&log.failure||lags||hold||kind==='强回流'&&fault!=='stall'||synthetic==='retry'||synthetic==='second-anchor-proof'||fault==='stall'&&log.failure||intra&&!fault||reopen&&String(url).includes('sz002467')||touch&&String(url).includes('sz000158'))&&String(url).includes('/dealinfo/getMingxiV2?')){
         const sym=new URL(url).searchParams.get('code'),c=sym.slice(2),at=now()-goal;
         // The detail endpoint publishes the synthetic pair together.
         // Earlier background lookups have no data for this gap yet.
         // In the delayed-print case, do not let a background hydration
         // deliver the proof before the intentionally lagging snapshot.
         // Stock 81's decisive trade becomes available with its second-batch
         // snapshot. Older prints can still be fetched by the history worker.
         const ready=!overflow||c!=='000158'||log.calls.some(p=>p.slots>=0&&p.focus&&p.received!=null);
         const available=slow&&!refLag&&at<(stalePhase?1750:3500)||(touch||reopen||delayedPrint)&&at<2000?[]:(trades[c]||[]).filter(([t])=>(ready||t<target)&&(!stalePhase||t<=target+Math.floor((at-(brief?1250:1750))/1000)));
         if(slow==='no-proof'&&c==='600410'&&(!frozen||at>=1750)||printsOnly&&at<1000)available.length=0;
         const data=available.filter(([t])=>t<=target+Math.floor(at/1000))
           .map(([,time,p],i)=>[i,time,p].join('/')).reverse();
         log.repairs.push({c,at,rows:data.length,hasTarget:available.some(([t])=>t===target&&t<=target+Math.floor(at/1000))});
         const response=log.repairs.at(-1);
         await new Promise(resolve=>setTimeout(resolve,slow?slow==='lagged'?1050:450:synthetic==='retry'&&c==='000158'&&at>2000?800:phaseLag||(lags||hold||reopen||intra&&target>=34223)&&at>2000?450:140));response.received=now()-goal;
         return Response.json({code:0,data:{date:day.replaceAll('-',''),code:sym,data}})
       }
       if(!String(url).startsWith('https://qt.gtimg.cn/q='))return fetch(url,opts);
       start??=performance.now();
       const shift=intra||reopen&&!lags?1:skew;
       const offset=touch?2000:shift*1000;
       const n=now(),slots=Math.floor((n-goal-offset+phaseLag*1000)/3000);
       // The outage control withholds the decisive price until the next
       // request, preserving its original exchange timestamp on release.
       const source=stalePhase&&refLag?Math.min(slots,-3):stalePhase&&slots>=0?-1:cold==='extended'&&slots>=0?(slots<3?-1:0):
         (cold==='unpublished'||cold==='tenWindow'||cold==='settled')&&slots>=0?(slots<2?-1:0):
         ['outage','withheld','nearDeadline','pastDeadline'].includes(cold)&&slots>=0?(slots===0?-1:0):
         (cold==='stale'||cold==='sparse')&&slots===-1?-2:slots,t=target+source*3+shift;
       const stamp=lag=>new RealDate(goal+28800000+source*3000+offset-1000*lag).toISOString().slice(0,19).replace(/\D/g,'');
       const rows=[],syms=String(url).split('=')[1].split(','),clocks={};
       // Remove the decisive print, e.g. the first move through +3%
       // rather than a laggard that was already below -3% last poll.
       const focus=focusCode||(kind==='集体退潮'?'002467':kind==='题材分歧'&&new RealDate(goal+28800000).toISOString().slice(11,19)==='09:53:18'?'600410':'000158');
       const inject=fault&&slots===0&&syms.some(sym=>sym.slice(2)===focus)&&!log.failure;
       if(inject)log.failure=fault;
       for(const sym of syms){
         const c=sym.slice(2),line=saved.lines[c],lost=blackout&&slots>=(outage?-3:0)&&c===focus;
         const advancing=frozen&&!frozen.includes(c);
         if(stalePhase&&!advancing&&slow==='blank'&&slots>=(refLag?-2:0)||cold==='sparse'&&slots===-1&&c!==focus){rows.push('v_'+sym+'="";');continue}
         const repeat=lost&&blackout==='repeat';
         const x=prints[c]?.find(q=>q.t===(advancing?target+slots*3:repeat?target-(outage?12:3):t));
         if(lost&&blackout==='blank'){rows.push('v_'+sym+'="";');continue}
         if(!repeat&&(inject&&fault==='partial'&&c===focus||lost))continue;
         // Return an explicit unpriced entry for missing tapes. Never
         // represent a missing tape as either a quote or a network drop.
         if(!x||!line){rows.push('v_'+sym+'="";');continue}
         if(seals&&c===focus&&x.t===target-3)log.previous={price:x.price,base:line.base,floor:line.down};
         const f=Array(49).fill('');
         const lag=repeat?(outage?12:3)+slots*3+(x.lag||0):x.lag||lags?.[c]||0;
         Object.assign(f,{2:c,3:x.price,4:line.base,5:line.open,30:stamp(advancing?lag-3*(slots-source):lag),33:x.high,34:x.low,47:line.up,48:line.down});
         if(outage&&c===focus||frozen&&['000158','002261','600410','002467','002017','000555'].includes(c))clocks[c]=x.t-target;
         if(seals&&seals.includes('-gap')&&c===focus)log.lastBeforeGap={stamp:f[30],price:x.price};
         rows.push('v_'+sym+'="'+f.join('~')+'";')
       }
       const entry={poll:n-goal,slots,source,...(frozen||outage?{clocks}:{}),rows:rows.length,requested:syms.length,
         focus:rows.some(row=>row.startsWith((focus[0]==='6'?'v_sh':'v_sz')+focus+'="~'))};log.calls.push(entry);
       // A fast failure settles before the slow-request watchdog. The
       // primary and its normal retry must both fail in this fixture.
       if(seals&&/reset|server/.test(seals)&&slots>=0&&entry.focus){
         await new Promise(resolve=>setTimeout(resolve,140));
         entry.failure=seals.includes('server')?'503':'reset';entry.failedAt=now()-goal;
         if(entry.failure==='503')return new Response('',{status:503});
         throw new TypeError('simulated connection reset')
       }
       await new Promise((resolve,reject)=>{
         const id=setTimeout(resolve,slowReply&&slots===0?slowReply:
           cold==='pastDeadline'&&slots>0||['unpublished','tenWindow','extended'].includes(cold)&&slots===1?4600:
           cold==='tenWindow'&&slots===2?2850:cold==='withheld'&&slots>0?3300:cold==='nearDeadline'&&slots>0?1920:inject&&fault==='stall'?4500:delay);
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
         if(document.querySelector('#phaseState b')?.textContent==='行情待核'&&
            document.querySelector('#phaseState span')?.textContent.includes('正在核对核心股采样间成交'))log.pendingAt??=now()-goal;
         if(document.querySelector('#phaseState b')?.textContent==='强回流'||
           document.querySelector('#flashes [data-kind="强回流"],#burstItems [data-kind="强回流"]')){
           log.strongShown=true;log.firstStrongAt??=now()-goal
         }
       });
       for(const id of ['phaseState','flashes','burstItems'])track.observe(document.getElementById(id),{childList:true,subtree:true});
       if(chart){
         const time=new RealDate(goal+28800000).toISOString().slice(11,19);
         const shown=el=>{
           if(!(el.dataset.kind===kind||el.querySelector('[data-kind="'+kind+'"]'))||
              !el.isConnected||!el.checkVisibility({opacityProperty:true,visibilityProperty:true})||
              !el.innerText.includes(time)||!el.innerText.includes(theme)||!el.innerText.includes(kind))return false;
           const r=el.getBoundingClientRect(),clip=el.closest('#burstItems')?.getBoundingClientRect();
           return r.height&&r.width&&r.top>=0&&r.left>=0&&r.bottom<=innerHeight&&r.right<=innerWidth&&
             (!clip||r.left>=clip.left&&r.top>=clip.top&&r.right<=clip.right&&r.bottom<=clip.bottom)
         };
         const scan=()=>{
           if(log.background||now()-goal>8000)return;
           const nodes=[...document.querySelectorAll('#flashes article,#burstItems>span')];
           const el=nodes.find(shown);
           if(el){
             const submitted=now()-goal;
             requestAnimationFrame(()=>{
               if(!log.background&&shown(el))log.background={submitted,paint:now()-goal,caption:el.innerText,via:el.parentElement.id}
             })
           }
           requestAnimationFrame(scan)
         };
         requestAnimationFrame(scan)
       }
       if(burst||reopen){
         const codes=reopen?['002583','003029']:burst.concat('002467');
         const visible=el=>{
           if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
           const rect=el.getBoundingClientRect(),clip=document.getElementById('burstItems').getBoundingClientRect();
           if(!el.getClientRects().length||!rect.width||!rect.height||rect.top<0||rect.bottom>innerHeight||
              rect.left<0||rect.right>innerWidth)return false;
           if(el.closest('#burstItems')&&(rect.top<clip.top||rect.bottom>clip.bottom))return false;
           // A clipped guard inside the viewport is not visible. The floating
           // overlay itself ignores pointer events, so check its bounds too.
           const spot=document.getElementById('spotlight');
           if(spot.contains(el))return true;
           const overlay=spot.getBoundingClientRect();
           for(const box of el.getClientRects())for(const y of [box.top+3,box.bottom-3]){
             const x=box.left+box.width/2;
             if(!el.contains(document.elementFromPoint(x,y))||x>=overlay.left&&x<=overlay.right&&
                y>=overlay.top&&y<=overlay.bottom)return false
           }
           return true
         };
         const get=(c,kind)=>{
           const match=document.querySelector('#burstItems [data-stock="'+c+'"][data-kind="'+kind+'"]')?.parentElement;
           if(match&&visible(match))return match;
           return [...document.querySelectorAll('#flashes article,#fastLine>span')]
             .find(el=>el.dataset.stock===c&&el.dataset.kind===kind&&visible(el))
         };
         const seen=log.simultaneous={};
         function check(){
           for(const c of codes)for(const k of reopen?['退潮预警']:c==='002467'?['跌停']:['跌停','退潮预警']){
             const el=get(c,k),key=c+'/'+k;
             if(el&&!seen[key])requestAnimationFrame(()=>{
               if(!seen[key]&&el.isConnected&&visible(el))seen[key]={paint:now()-goal,via:el.parentElement.id,text:el.innerText}
             })
           }
           if(now()-goal<8000&&Object.keys(seen).length<(reopen?2:15))requestAnimationFrame(check)
         }
         setTimeout(check,5500)
       }
       for(const [id,word] of [['phaseState',kind],['fastLine',stock],['quoteCaution',
           reserve==='outage'||reserve==='outage-alt'?new RealDate(goal+28800000-12000).toISOString().slice(11,19)+' 报 ':
           seals&&seals.includes('-gap')?stock:seals||reserve==='secondary'?new RealDate(goal+28800000-3000).toISOString().slice(11,19)+' 报 ':
           ['outage','withheld','nearDeadline','pastDeadline','unpublished','tenWindow','extended','settled'].includes(cold)&&'14:16:39 报 16.60 元']]){
         if(!word)continue;
         const el=document.getElementById(id);
         const shown=()=>{
           const b=el.getBoundingClientRect();
           return b.height&&b.top>=0&&b.bottom<=innerHeight&&!el.hidden&&el.innerText.includes(word)&&
             (id!=='fastLine'||(reserve==='outage'||reserve==='outage-alt'?el.innerText.includes('备用快照'):step?el.innerText.includes('东财末封'):brief?el.innerText.includes(kind)&&el.innerText.includes('补查'):touch?el.innerText.includes('成交核实')&&el.innerText.includes('14:16:42'):el.innerText.includes('跌停')))&&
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
   },{...fixture(day,time,scenario),theme,kind,stock,delay:fault==='partial'?90:fault?180:1250,fault,touch,cold:scenario?.cold,reserve:scenario?.outage|| (scenario?.secondary?'secondary':mode==='stuck'?'stuck':mode==='reserve'&&scenario.variant),
     focusCode:scenario?.code,seals:mode==='seals'&&scenario.variant,dayFault:scenario?.dayFault,synthetic:scenario?.path,skew:scenario?.offset||0,lags:scenario?.lags,chart:scenario?.chart,
     phaseLag:scenario?.phaseLag||0,delayedPrint:mode==='skew'&&kind==='题材分歧'||largeView,blackout:mode==='seals'&&scenario.code==='002467'?'repeat':mode==='stuck'?scenario.loss:mode==='blackout'&&scenario.variant,
     overflow:mode==='overflow'||scenario?.path==='crowded',slowReply:scenario?.slowReply,slow:['slow','slowphase','stalephase','brief'].includes(mode)&&scenario.variant,
     stalePhase:mode==='stalephase'||mode==='brief',brief:mode==='brief',frozen:scenario?.frozen});
   await p.goto(entry);
   const chartButton=p.locator('[data-theme="'+(scenario?.chart||theme)+'"]');
   if(mode==='pressure'||smallBurst){
     // A constantly rebuilding 78-row chart can defer an automated mouse
     // click until after the alarm. Select the view as soon as it exists
     // and fail if the tested quote already arrived. No clock is reset.
     await p.waitForFunction(view=>{
       const get=()=>document.querySelector('[data-theme="'+view+'"]');
       if(!get())return false;
       if(get().getAttribute('aria-pressed')!=='true')get().click();
       if(get()?.getAttribute('aria-pressed')!=='true')return false;
       window.bench.onTime=!window.bench.calls.some(c=>c.focus&&c.slots>=0&&c.received!=null);
       return true
     },scenario.chart||theme,{timeout:6000});
     assert(await p.evaluate(()=>window.bench.onTime),'the chart must be selected before the decisive quote')
   }else{
     // A real pointer action during the price change, after the off-chart
     // warning, or at startup. Never reset the exchange clock on selection.
     if(mode==='switch'&&scenario.after)
       await p.waitForFunction(()=>window.bench.fastLine,null,{timeout:8500});
     await chartButton.click()
   }
   const incomplete=(mode==='confirm'||mode==='skew')&&kind==='强回流'||scenario?.path==='unproven'||scenario?.variant==='no-proof';
   if(smallBurst){
     if(scenario.zoom)await p.locator('#expand').click();
     await p.waitForFunction(()=>window.bench.calls.some(q=>q.slots>=0&&q.received),null,{timeout:10500});
     await p.waitForTimeout(850);
     const dir=process.env.RADAR_SHOTS,key=scenario.id;
     if(dir)await p.screenshot({path:path.join(dir,'burst-'+key+'.png')});
     await p.waitForFunction(()=>Object.keys(window.bench.simultaneous).length===15,null,{timeout:4600}).catch(()=>{});
     // Storage is debounced and a scroll can trigger a later frame. Read
     // the ledger after it flushes. Neither clock nor deadline changes.
     await p.waitForFunction(()=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')||'{}').rows
       ?.filter(r=>r.time==='09:32:03'&&['退潮预警','跌停'].includes(r.kind)&&r.total>0).length>=15,
       null,{timeout:1800}).catch(()=>{});
     const outcome=await p.evaluate(()=>({
       entries:window.bench.simultaneous,
       records:(JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')||'{}').rows||[])
         .filter(r=>r.time==='09:32:03'&&['退潮预警','跌停'].includes(r.kind)),
       guard:document.getElementById('guard').getBoundingClientRect().toJSON(),
       width:document.documentElement.scrollWidth
     }));
     const rows=Object.values(outcome.entries);
     console.log(key,rows.length,'visible',Math.max(...rows.map(x=>x.paint)),
       'ledger',outcome.records.filter(r=>r.total).length,'of',outcome.records.length);
     assert.deepEqual(errors,[]);
     return {key,...outcome}
   }
   if(mode==='brief'){
     // A second batch cannot replay the signal or manufacture a floor.
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots>=1&&c.received),null,{timeout:13500});
     await p.waitForTimeout(1000)
   }else if(scenario?.chart){
     await p.waitForFunction(()=>window.bench.background,null,{timeout:10800+(scenario.refLag||0)*1000}).catch(()=>{})
   }else if(touch==='repeat'){
     await p.waitForFunction(()=>window.bench.fastLine,null,{timeout:10800}).catch(()=>{})
   }else if(scenario?.limited&&incomplete){
     // Before the next batch can supply a right endpoint, silence from
     // an unchanged stock cannot prove uninterrupted strength.
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots===0&&c.received),null,{timeout:15000});
     await p.waitForTimeout(1450)
   }else if(incomplete){
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots>=1&&c.received>5200),null,{timeout:13000+(scenario?.refLag||0)*1000});
     await p.waitForTimeout(500)
   }else await p.waitForFunction(need=>window.bench.phaseState&&(!need||window.bench.fastLine),!!stock,{timeout:mode==='window'?14000:10800+(scenario?.refLag||0)*1000}).catch(()=>{});
   if(mode==='burst')await p.waitForFunction(()=>Object.keys(window.bench.simultaneous).length===15,null,{timeout:2000}).catch(()=>{});
   if(scenario?.path?.startsWith('second-anchor')){
     // Keep recording well beyond the old false strong confirmation at :36.
     await p.waitForFunction(()=>window.bench.calls.some(x=>x.slots>=5&&x.received),null,{timeout:22000});
     assert((await p.locator('#riskList [data-kind="核心回落"]').filter({hasText:'拓维信息'}).count())>0)
   }
   if(reopen)await p.waitForFunction(()=>Object.keys(window.bench.simultaneous).length===2,null,{timeout:2000}).catch(()=>{});
   if(intra){
     // Continue beyond 09:30:24, when the old code incorrectly confirmed
     // the rebound. Verify the risk still exists on the persistent rail.
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots>=2&&c.focus&&c.received),null,{timeout:13000});
     await p.waitForTimeout(450)
   }
   if(mode==='slow'||mode==='slowphase'||mode==='reserve'){
     // Keep the page open past the late snapshot. Check that the first
     // visible time, the lock, and the single delivery survive the race.
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots===0&&c.focus&&c.received),null,{timeout:12500});
     await p.waitForTimeout(750)
   }
   if(scenario?.paired){
     // Let another full quote batch re-evaluate the same slot.
     await p.waitForFunction(()=>window.bench.calls.some(c=>c.slots===1&&c.received),null,{timeout:10500});
     await p.waitForTimeout(750)
   }
   const result=await p.evaluate(()=>({...window.bench,phase:document.getElementById('phaseState').innerText,
     mode:document.getElementById('state').innerText}));
   // Cross-check the production ledger against the independent DOM timer.
   // Read it only after capturing the result, never in the critical path.
   const expected=touch==='repeat'?'触跌停已撬':kind;
   // Storage is debounced. Waiting for persistence never extends the
   // independent 5 s DOM deadline or changes the recorded paint time.
   if(!incomplete&&mode!=='brief')await p.waitForFunction(({time,expected,linked})=>{
     const rows=JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')||'{}').rows||[];
     const count=kind=>rows.filter(r=>r.time===time&&r.kind===kind&&r.total!=null).length;
     return count(expected)>0&&(!linked||count('退潮预警')>=2)
   },{time,expected,linked:linked||(mode==='seals'||scenario?.frozen)&&kind==='集体退潮'},{timeout:2200}).catch(()=>{});
   result.ledger=await p.evaluate(({time,kind})=>{
     const data=JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')||'{}');
     return (data.rows||[]).filter(r=>r.time===time&&[kind,'触跌停已撬','退潮预警','跌停','已在跌停'].includes(r.kind))
   },{time,kind});
   if((mode==='seals'||scenario?.frozen)&&kind==='集体退潮')
     result.notices=await p.locator('#riskList [data-kind="退潮预警"]').allInnerTexts();
   assert.deepEqual(errors,[]);
   console.log(day,time,kind,touch,JSON.stringify(result));
   const logged=result.ledger.filter(r=>r.kind===expected&&!r.observedOnly);
   if(scenario?.limited&&incomplete){
     assert.equal(logged.length,0);
     assert(!result.phaseState&&!result.strongShown);
     assert.match(result.phase,/行情待核[\s\S]*正在核对/);
     assert(result.repairs.some(r=>r.c==='600410'&&r.at>0&&r.received&&!r.hasTarget));
     return {day,time,kind,theme,withheld:true,...result}
   }
   if(mode==='brief'){
     const proof=result.repairs.find(r=>r.c===scenario.code&&r.hasTarget);
     assert(proof?.received&&result.calls.filter(q=>q.slots>=0).every(q=>q.source===-1));
     assert(!result.strongShown&&!result.ledger.some(r=>r.kind==='跌停'));
     assert.doesNotMatch(await p.locator('#cycleBar').innerText(),/当日锁定/);
     const control=scenario.variant==='conflict';
     assert.equal(logged.length,control?0:1);
     if(control)assert(!result.fastLine);
     else{
       assert(result.fastLine.submitted>=proof.received&&result.fastLine.paint<=8000);
       assert(logged[0].verified&&logged[0].total<=8000&&logged[0].input>=proof.received);
       assert(result.fastLine.caption.includes('补查 '+scenario.dip.toFixed(2)+' → 14:16:43 报 10.00'));
       assert(await p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:stock}).count()>0)
     }
     if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'brief-'+scenario.variant+'.png')});
     return {day,time,theme,kind,variant:scenario.variant,...result}
   }
   if(incomplete)assert.equal(logged.length,0,'unconfirmed signal must never count');
   else{
     assert.equal(logged.length,1,'one delivery per verified signal');
     const [row]=logged;
     if(mode==='seals'){
       const printsOnly=scenario.variant.includes('prints');
       const proof=printsOnly?result.repairs.find(r=>r.c===scenario.code&&r.hasTarget&&r.received):
         result.pool.find(r=>r.hit&&r.received);
       const alert=scenario.chart?result.background:result.phaseState;
       assert(proof&&proof.at>=(printsOnly?1000:2000)&&proof.received<8000);
       if(scenario.variant.includes('later')){
         const earlier=result.pool.find(r=>r.at>=2000&&r.at<4500&&!r.hit);
         assert(earlier&&proof.at>=4500&&proof.at-earlier.at>=3000)
       }
       if(/reset|server/.test(scenario.variant)){
         const failed=result.calls.filter(r=>r.focus&&r.slots>=0&&r.poll<alert.paint);
         assert(failed.length>=2&&failed.every(r=>r.failure&&r.failedAt-r.poll<1550))
       }
       assert(!result.strongShown);
       if(scenario.variant.includes('step')){
         const early=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows
           .filter(x=>x.kind==='逼近跌停'&&x.verified&&x.total>0));
         const first=result.repairs.find(x=>x.rows&&x.received);
         assert(first&&first.received<proof.received);
         assert.equal(early.length,1);
         result.early=early[0];
         assert.equal(early[0].time,Three.hms(Three.toSec(time)-1));
         assert(early[0].total<=8000&&early[0].total-1000<proof.received)
       }else if(printsOnly)assert(!result.pool.some(r=>r.hit));
       else assert(!result.repairs.length);
       if(/rapid|deep|step/.test(scenario.variant)){
         const {price,base,floor}=result.previous;
         assert(price-floor>base*.01);
         assert(scenario.variant.includes('deep')?price<base*.95:price>=base);
         if(scenario.variant.startsWith('quantum-rapid-later')){
           assert(result.quoteCaution.paint<proof.received);
           assert.match(result.quoteCaution.caption,/二六三[\s\S]*同组 2 只深水[\s\S]*关联计划 海能达/);
           assert.doesNotMatch(result.quoteCaution.caption,/跌停|整组禁做/)
         }
       }else if(scenario.gap){
         const before=result.lastBeforeGap;
         assert.equal(before.stamp,day.replaceAll('-','')+Three.hms(Three.toSec(time)-scenario.gap).replaceAll(':',''));
         assert(before.price>result.previous.floor);
         if(!printsOnly){
           assert.equal(proof.zdp,scenario.code==='000158'?-9.98:-9.96);
           assert(result.pool.some(r=>!r.hit&&r.received<proof.at))
         }
         assert(result.pool.slice(1).every((r,i)=>r.at-result.pool[i].at>=3000))
       }else assert(result.quoteCaution.paint<proof.received&&result.quoteCaution.caption.includes(stock));
       for(const item of [result.fastLine,alert]){
         assert(item.submitted>=proof.received&&item.paint<=8000);
         assert(item.caption.includes(time)&&item.caption.includes(stock))
       }
       assert.match(result.fastLine.caption,printsOnly?/成交核实/:/东财末封/);
       assert(row.input>=proof.received&&row.total<=8000);
       if(scenario.gap){
         // An old price from a restored session is not a prior live
         // observation. Only the current decision can be timed.
         assert.match(result.fastLine.caption,/已在跌停.*首触时刻待核/);
         const floor=result.ledger.filter(x=>x.kind==='已在跌停'||x.kind==='跌停');
         assert.equal(floor.length,1);
         assert(floor[0].observedOnly&&floor[0].verified===printsOnly&&floor[0].input>=proof.received)
       }else assert.equal(result.ledger.filter(x=>x.kind==='跌停'&&!x.verified&&x.total<=8000).length,1);
       if(kind==='集体退潮'){
         assert.equal(result.ledger.filter(x=>x.kind==='退潮预警'&&x.input>=proof.received&&x.total>0&&x.total<=8000).length,2);
         for(const name of ['海能达','电科网安'])assert(result.notices.some(s=>s.includes(name)&&s.includes(time)))
       }
       else assert(result.calls.filter(r=>r.focus&&r.received<=alert.paint).every(r=>r.source<0));
       assert.equal(await p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).filter({hasText:theme}).count(),1);
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'seals-'+scenario.variant+'.png')});
       return {day,time,kind,theme,chart:scenario.chart||theme,variant:scenario.variant,...result}
     }
     if(mode==='stuck'){
       const proof=result.reserve?.filter(r=>r.c===scenario.code&&r.received);
       const packets=result.calls.filter(r=>r.slots>=(scenario.outage?-3:0));
       const alert=scenario.chart?result.background:result.phaseState;
       assert.equal(proof?.length,1,'one dated backup');
       const [qt]=proof;
       if(scenario.outage){
         const prior=result.reserve.filter(r=>r.c===scenario.code&&r.at<0);
         assert(prior.some(r=>r.at>-8000&&r.secondary===qt.secondary&&!r.received),'first lookup must predate proof');
         assert(packets.length>=3&&packets.every(r=>r.clocks[scenario.code]===-12));
         assert(packets.some(r=>r.received>0&&r.received<qt.received));
         assert.equal(qt.secondary,scenario.outage==='outage-alt');
         assert(result.quoteCaution?.paint<0&&result.quoteCaution.caption.includes(stock));
         assert(qt.at>=500&&qt.received>=qt.at+495);
       }else if(scenario.secondary){
         assert(qt.secondary&&qt.at>=3500&&qt.received>=qt.at+495);
         assert(result.reserve.some(r=>r.c===scenario.code&&!r.secondary&&r.at>=2000&&r.at<qt.at));
         if(scenario.dayFault){
           const failed=result.reserve.find(r=>r.c===scenario.code&&r.failure===scenario.dayFault);
           assert(failed&&failed.at<qt.at);
           if(scenario.dayFault==='timeout')assert(qt.at-failed.at<2000&&(!failed.abort||failed.abort>qt.at))
         }
         assert(result.quoteCaution?.paint>=2000&&result.quoteCaution.paint<qt.received&&result.quoteCaution.caption.includes(stock),
            'the last pre-trigger quote must be visible before proof')
       }
       assert(qt.at>=(scenario.outage?500:2000)&&packets.length&&!result.strongShown&&!result.repairs.length);
       assert(packets.every(r=>r.focus===(scenario.loss==='repeat')));
       assert(packets[0].received<qt.received,'stale HTTP settlement cannot cancel independent proof');
       assert.equal(packets[0].rows<packets[0].requested,scenario.loss==='omit');
       for(const item of [result.fastLine,alert]){
         assert(item.submitted>=qt.received&&item.paint<=8000);
         assert(item.caption.includes(time)&&item.caption.includes(stock))
       }
       assert.match(result.fastLine.caption,/备用快照/);
       assert(row.input>=qt.received&&row.total<=8000);
       assert.equal(result.ledger.filter(x=>x.kind==='跌停'&&!x.verified&&x.total<=8000).length,1);
       if(kind==='集体退潮')assert.equal(result.ledger.filter(x=>x.kind==='退潮预警'&&x.input>=qt.received&&x.total>0&&x.total<=8000).length,2);
       const rail=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).filter({hasText:theme});
       await rail.first().waitFor({state:'attached',timeout:4000});
       assert.equal(await rail.count(),1);
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'stuck-'+scenario.variant+'.png')});
       return {day,time,kind,theme,chart:scenario.chart||theme,variant:scenario.variant,...result}
     }
     if(mode==='reserve'){
       const quote=result.calls.find(r=>r.focus&&r.slots===0);
       const backup=result.reserve?.filter(r=>r.c===scenario.code&&r.received);
       assert.equal(backup?.length,1);
       const alert=scenario.chart?result.background:result.phaseState;
       assert(!result.strongShown&&quote.received-quote.poll>=4590);
       assert(result.fastLine.paint<quote.received);
       if(scenario.variant==='early'){
         // Both notices must already be visible before the main request.
         // The subsequent full chart repaint can delay its timer.
         assert(result.fastLine.paint<quote.poll&&alert.paint<quote.poll)
       }else{
         // As in --window, keep layout delay in the end-to-end timing.
         assert(quote.poll>=1990&&quote.poll<3000);
         assert(backup[0].at>quote.poll+1900)
       }
       for(const item of [result.fastLine,alert]){
         assert(item.submitted>=backup[0].received&&item.paint<=8000);
         assert(item.caption.includes(time)&&item.caption.includes(stock))
       }
       assert.match(result.fastLine.caption,/备用快照/);
       assert.doesNotMatch(result.fastLine.caption,/成交核实/);
       assert(row.total<=8000&&row.input>=backup[0].received);
       assert.equal(result.ledger.filter(x=>x.kind==='跌停'&&!x.verified&&x.total<=8000).length,1);
       if(kind==='集体退潮'){
         // Peer quotes are six seconds old. Only the arriving group can
         // prove the retreat, even though the core floor is already known.
         assert(alert.submitted>=quote.received&&row.input>=quote.received);
         assert.equal(result.ledger.filter(x=>x.kind==='退潮预警'&&x.input>=quote.received&&x.total>0&&x.total<=8000).length,2)
       }else assert(alert.paint<quote.received);
       const rail=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).filter({hasText:theme});
       assert.equal(await rail.count(),1);
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'reserve-'+scenario.variant+'.png')});
       return {day,time,kind,theme,variant:scenario.variant,...result}
     }
     if(mode==='slowphase'||mode==='stalephase'){
       const late=result.calls.find(c=>c.slots===0&&c.focus);
       const shown=scenario.chart?result.background:result.phaseState;
       if(kind==='集体退潮'){
         for(const c of ['002467','000555','002017']){
           const frozen=scenario.frozen.includes(c);
           assert.equal(late.clocks[c],frozen?-9:0);
           if(frozen)assert(result.repairs.some(r=>r.c===c&&r.at>0&&r.rows>0&&r.received<=shown.submitted))
         }
         assert(shown.caption.includes(time)&&shown.caption.includes('二六三'));
         assert(!result.strongShown&&result.fastLine.paint<=8000&&shown.paint<=8000&&row.total<=8000);
         for(const name of ['海能达','电科网安'])
           assert.equal(result.notices.filter(s=>s.includes(name)&&s.includes(time)).length,1);
         const inputs=scenario.frozen.map(c=>result.repairs.find(r=>r.c===c&&r.at>0&&r.rows>0).received);
         assert.equal(result.ledger.filter(x=>x.kind==='退潮预警'&&x.input>=Math.max(...inputs)&&x.total>0&&x.total<=8000).length,2);
         if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,scenario.variant+'.png')});
         return {day,time,kind,theme,variant:scenario.variant,...result}
       }
       const details=['000158','002261','600410'].map(c=>result.repairs.find(x=>x.c===c&&x.hasTarget));
       assert(details.every(r=>r?.received<=shown.submitted));
       if(mode==='stalephase'){
         const chained=!!scenario.refLag,stale=result.calls.filter(c=>c.slots>=(chained?-2:0));
         assert(stale.length&&stale.every(c=>c.source===(chained?-3:-1)));
         if(scenario.frozen){
           const decisive=stale.find(x=>x.slots===0);
           for(const {c} of details)assert.equal(decisive.clocks[c],scenario.frozen.includes(c)?
             scenario.variant==='blank'?undefined:-9:0)
         }
         if(chained)for(const {c} of details)
           assert(result.repairs.some(r=>r.c===c&&r.rows>0&&!r.hasTarget&&r.received<details.find(x=>x.c===c).at));
         assert(stale.some(c=>c.received<=shown.submitted));
         assert(shown.paint<=8000&&row.total<=8000)
       }else{
         assert(late.received-late.poll>=4590);
         assert(shown.paint<=7000&&shown.paint<late.received&&row.total<=7000)
       }
       assert(shown.caption.includes(time));
       if(['回流启动','强回流'].includes(kind)){
         for(const c of ['000158','002261','600410'])assert(shown.caption.includes(names[c]));
         assert(row.verified&&row.input>=Math.max(...details.map(x=>x.received)))
       }
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,mode+'-'+scenario.variant+'.png')});
       return {day,time,kind,theme,variant:scenario.variant,...result}
     }
     if(mode==='slow'){
       const quote=result.calls.find(c=>c.slots===0&&c.focus);
       const proof=result.repairs.find(c=>c.c===scenario.code&&c.hasTarget);
       const target=scenario.chart?result.background:result.phaseState;
       assert(quote.received-quote.poll>=4590&&proof?.at>=quote.poll+1500&&proof.received<quote.received);
       assert(quote.poll>=790&&quote.poll<2300,'expected phase adjustment before the delayed packet');
       for(const item of [result.fastLine,target]){
         assert(item?.submitted>=proof.received&&item.paint<=7000&&item.paint<quote.received);
         assert(item.caption.includes(time)&&item.caption.includes(stock))
       }
       assert(!result.strongShown&&row.total>=proof.received&&row.total<=7000);
       const expected=scenario.variant==='opened'?'触跌停已撬':'跌停';
       const floors=result.ledger.filter(r=>r.kind===expected);
       assert(floors.length===1&&floors[0].verified&&floors[0].total<=7000);
       assert(result.fastLine.caption.includes(expected)&&result.fastLine.caption.includes('成交核实'));
       const all=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows);
       if(kind==='周期禁做'){
         assert.equal(all.filter(r=>r.kind==='周期禁做'&&r.time>=time).length,1);
         if(!scenario.chart)assert(result.phase.includes(kind)&&result.phase.includes(time));
       }else assert.equal(result.ledger.filter(r=>r.kind==='退潮预警'&&r.total!=null&&r.total<=7000).length,2);
       const rail=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).filter({hasText:theme});
       assert.equal(await rail.count(),1);
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'slow-'+scenario.variant+'.png')});
       return {day,time,kind,theme,chart:scenario.chart||theme,variant:scenario.variant,...result}
     }
     if(mode==='window'){
       // Keep the faster regression checks below. Separately verify the
       // 10 s target and that a known-late feed is never counted as a win.
       const quote=result.calls.find(r=>r.focus&&r.slots===0);
       const received=result.calls.find(r=>r.focus&&r.source===0)?.received;
       const late=scenario.cold==='extended',doubleSlow=scenario.cold==='pastDeadline';
       const settled=scenario.cold==='settled';
       const ten=scenario.cold==='tenWindow',third=late||ten||scenario.cold==='unpublished'||settled;
       const repeat=third||doubleSlow||['withheld','outage','nearDeadline'].includes(scenario.cold);
       assert(quote.received-quote.poll>=scenario.slowReply-10);
       const tight=repeat||['lock','late','cold'].includes(scenario.key);
       // Exact timer offsets are covered by test-floor-clock. In a real
       // browser, chart work can delay the callback. Keep all of that
       // delay in the 8 s timer and require the right exchange interval.
       assert(tight?quote.poll>=790&&quote.poll<2000:quote.poll>=1990&&quote.poll<3000,'unexpected quote phase');
       if(repeat){
         assert.equal(quote.source,-1);
         const second=result.calls.find(r=>r.focus&&r.slots===1);
         assert(second.poll>=3050&&second.poll>=quote.poll+1540&&second.poll<quote.received);
         assert.equal(second.source,third?-1:0);
         if(settled)assert(second.received<quote.received);
         else if(third||doubleSlow)assert(second.received-second.poll>=4590);
         if(third){
           const next=result.calls.filter(x=>x.focus&&x.slots===2);
           assert.equal(next.length,1);
           assert(next[0].poll-second.poll>=2998&&next[0].poll>=quote.received);
           if(settled)assert(next[0].poll>=6490&&next[0].poll<6750);
           else assert(next[0].poll<second.received);
           assert.equal(next[0].source,late?-1:0);
           assert(result.fastLine.submitted>=second.received&&result.phaseState.submitted>=second.received)
         }
         if(late)assert(received>10000&&received>second.received);
         if(ten)assert(received>8000&&received<=10000);
         assert.equal(result.calls.filter(x=>x.focus&&x.slots===1).length,1);
         const evidence=Math.max(received,quote.received);
         assert(result.fastLine.submitted>=evidence&&result.phaseState.submitted>=evidence);
         assert.match(result.quoteCaution.caption,/风险待核[\s\S]*常山北明[\s\S]*距跌停 0\.01 元/);
         assert(result.quoteCaution.submitted>=2000&&result.quoteCaution.paint<Math.min(received,7000));
         assert(!result.ledger.some(r=>r.kind==='风险待核'));
       }
       const fast=scenario.key==='lock';
       assert((Math.max(received,quote.received)>5000)!==fast&&row.input>=received&&row.total>=row.input);
       for(const ms of [row.total,result.fastLine?.paint,result.phaseState?.paint])
         assert(ms>0&&(ms>5000)!==fast&&(ms>8000)===(late||ten)&&(ms>10000)===late,JSON.stringify({ms,late,ten}));
       assert.match(result.fastLine.caption,fast?/即时风险/:/迟到报价/);
       assert(result.fastLine.caption.includes(stock)&&result.phaseState.caption.includes(time));
       await p.locator('#feedStatus').click();
       const report=await p.locator('#reportContent').innerText();
       assert.match(report,/10 秒内 \d+\/\d+/);
       assert.match(report,late?/到达已超时 [1-9]/:ten?/超过 8 秒至 10 秒 [1-9]/:fast?/5 秒内 [1-9]/:row.total>7000?/超过 7 秒至 8 秒 [1-9]/:/超过 5 秒至 7 秒 [1-9]/);
       if(scenario.cold==='withheld')assert(row.total>=6350&&row.total<=7000);
       if(doubleSlow)assert(row.total>=7640&&row.total<=8000);
       if(!late)assert.doesNotMatch(report,/到达已超时 [1-9]/);
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,
         'window-'+scenario.key+'.png')});
       return {day,time,theme,kind,late,key:scenario.key,delay:scenario.slowReply,...result}
     }
     assert(row.total!=null&&row.total<=5000&&row.total>=row.input,'invalid timing '+JSON.stringify(row));
     if(['强回流','回流启动'].includes(kind)){
       assert(row.input!=null,'missing observation or proof time');
       if(['align','hold'].includes(mode)||mode==='overflow'&&kind==='强回流'){
         const proof=result.repairs.filter(r=>r.hasTarget&&r.received<=row.total);
         assert.equal(new Set(proof.map(r=>r.c)).size,3);
         assert(row.verified&&row.input>=Math.max(...proof.map(p=>p.received)),'last required page was not timed')
       }
     }
     if(kind==='周期禁做'){
       const immediate=row.via==='即时'&&result.fastLine?.caption.includes('当日禁做');
       const paint=(touch==='repeat'||scenario?.chart||immediate?result.fastLine:result.phaseState)?.paint;
       assert(Math.abs(row.total-paint)<100,'measure the first visible lock, not a chart rebuild');
       if(touch==='repeat')assert(!result.ledger.some(r=>r.kind===kind),'a second touch cannot create another lock')
     }
   }
   if((mode==='slowphase'||mode==='stalephase')&&incomplete){
     assert(!result.strongShown&&!result.phaseState);
     assert(result.repairs.some(x=>x.c==='600410'&&x.at>=3500&&!x.rows));
     return {day,time,kind,theme,variant:scenario.variant,withheld:true,...result}
   }
   if(mode==='blackout'){
     const shown=scenario.chart?result.background:result.phaseState;
     const received=result.repairs.find(x=>x.c===scenario.code&&x.hasTarget)?.received;
     const failed=result.calls.filter(x=>x.slots>=0);
     if(['repeat','blank'].includes(scenario.variant)){
       assert(failed.length&&!failed.some(x=>x.requested===1));
       assert(failed.every(x=>x.focus===(scenario.variant==='repeat')))
     }else assert(failed.length>=2&&failed.every(x=>!x.focus)&&failed.some(x=>x.requested===1));
     assert(received>0&&result.fastLine?.submitted>=received&&shown?.submitted>=received);
     assert(result.fastLine.paint<=5000&&shown.paint<=5000);
     assert(result.fastLine.caption.includes(time)&&result.fastLine.caption.includes(stock));
     assert(!result.strongShown);
     const expectedFloor=scenario.variant==='opened'?'触跌停已撬':'跌停';
     const line=result.ledger.filter(r=>r.kind===expectedFloor&&!r.observedOnly);
     assert.equal(line.length,1);
     assert(line[0].input>=received&&line[0].total<=5000&&line[0].verified);
     assert(result.fastLine.caption.includes(expectedFloor)&&result.fastLine.caption.includes('成交核实'));
     if(scenario.variant==='opened')assert(!result.ledger.some(r=>r.kind==='跌停'));
     const rail=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).filter({hasText:theme});
     await rail.first().waitFor({state:'attached',timeout:4000});
     assert.equal(await rail.count(),1);
     if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,
       'blackout-'+scenario.variant+'.png')});
     return {day,time,kind,theme,chart:scenario.chart||theme,variant:scenario.variant,...result}
   }
   if(largeView){
     const shown=scenario.chart?result.background:result.phaseState;
     if(mode==='switch'){
       assert(Number.isFinite(result.click)&&result.switchPaint>=result.click);
       if(scenario.after)assert(result.click>=result.fastLine.paint);
       assert(result.switchPaint<=7000&&shown.paint<=7000);
       assert.match(await p.locator('#cycleBar').innerText(),/当日锁定/);
       assert.equal(result.ledger.filter(x=>x.kind==='周期禁做').length,1);
       assert(result.fastLine.paint<=5000&&result.fastLine.caption.includes('常山北明'));
       assert(result.failure===fault&&shown.caption.includes('常山北明'));
       return {day,time,kind,theme,variant:scenario.variant,...result}
     }
     assert(shown&&shown.paint<=5000&&shown.caption.includes('常山北明'));
     if(fault){
       assert.equal(result.failure,fault);
       const batch=result.calls.filter(x=>x.slots>=0&&x.requested===1);
       const [lost,retry]=batch;
       assert(result.calls.some(x=>x.slots===0&&x.requested===80&&!x.focus));
       assert.equal(lost.slots,0);
       assert(fault==='stall'?lost.aborted&&retry.poll>=lost.aborted:!lost.rows&&retry.poll>=lost.received);
       assert(retry.focus&&retry.received<=shown.submitted);
       assert(result.fastLine?.paint<=5000);
       assert(logged[0].input>=retry.received);
       assert(result.fastLine.caption.includes(time));
       if(fault==='stall'){
         const detail=result.repairs.find(x=>x.c==='000158'&&x.hasTarget);
         assert(detail?.received<=retry.received&&retry.slots>0);
         assert.match(result.fastLine.caption,/成交核实/)
       }
       if(scenario.chart)assert.match(result.fastLine.caption,/华为算力 当日禁做/);
       else assert.match(await p.locator('#cycleBar').innerText(),/当日锁定/);
       assert.equal(logged[0].time,'14:16:42')
     }else{
       const page=result.repairs.find(x=>x.c==='000158'&&x.hasTarget);
       assert(page&&page.received<=shown.submitted);
       assert(result.repairs.filter(x=>x.at>=2000).slice(0,5).includes(page));
       assert.equal(result.calls.find(x=>x.slots===0&&x.focus).requested,11);
       assert(!result.strongShown);
       assert.equal(await p.locator('#riskList [data-kind="核心回落"]').filter({hasText:time}).count(),1)
     }
     if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,
       'pressure-'+(fault?fault+(scenario.chart?'-away':''):(scenario.chart?'other':'own'))+'.png')});
     return {day,time,kind,theme,chart:scenario.chart||theme,synthetic:scenario.path||false,fault,...result}
   }
   if(mode==='overflow'){
     const focus=result.calls.find(r=>r.slots===0&&r.focus&&r.received);
     assert(focus&&focus.requested<80&&result.calls.some(c=>c.slots===0&&c.requested===80&&!c.focus),
       'the decisive stock must be in the second HTTP batch');
     const detail=result.repairs.find(r=>r.c==='000158'&&r.at>=focus.received);
     assert(detail?.received,'no verification of stock 81');
     if(incomplete){
       assert(!result.phaseState&&!result.strongShown&&result.pendingAt!=null);
       assert(!detail.rows)
     }else{
       const visible=scenario.chart?result.background:result.phaseState;
       assert(visible&&visible.submitted>=detail.received&&visible.paint<=5000);
       assert(visible.caption.includes('常山北明'));
       if(kind==='核心回落'){
         assert(!result.strongShown);
         assert.equal(await p.locator('#riskList [data-kind="核心回落"]').filter({hasText:time}).count(),1)
       }
     }
     if(process.env.RADAR_SHOTS&&scenario.chart&&kind==='核心回落')
       await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'stream-overflow.png')});
     return {day,time,kind,theme,chart:scenario.chart||theme,synthetic:scenario.path,withheld:incomplete,...result}
   }
   if(scenario?.chart){
     const {chart,lags}=scenario;
     assert.equal(await p.locator('[data-theme="'+chart+'"]').getAttribute('aria-pressed'),'true');
     assert.notEqual(chart,theme);
     assert(!result.phaseState,'the selected chart must not supply the target alarm');
     assert(result.background?.paint<=5000,'no visible off-chart notification within five seconds');
     const trigger=day==='2026-12-22'?'002467':time==='09:53:18'?'600410':'000158';
     const proof=result.repairs.find(r=>r.c===trigger&&r.hasTarget&&r.received<=result.background.submitted);
     assert(proof,'the dated trade must precede the notification');
     if(stock)assert(result.fastLine.paint<=5000);
     if(['题材分歧','核心回落','周期禁做','集体退潮'].includes(kind)){
       const rail=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).filter({hasText:theme});
       assert.equal(await rail.count(),1,'one named entry must persist in the negative rail')
     }
     if(['强回流','回流启动'].includes(kind))
       for(const c of ['000158','002261','600410'])assert(result.background.caption.includes(names[c]));
     if(process.env.RADAR_SHOTS&&time==='09:50:39')
       await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'stream-background.png')});
     return {day,time,kind,theme,chart,lags,...result}
   }
   if(mode==='burst'){
     if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'stream-burst.png')});
     assert.equal(Object.keys(result.simultaneous).length,15,'missing named notices');
     for(const [key,row] of Object.entries(result.simultaneous)){
       assert(row.paint>=2500&&row.paint<=5000,key+' '+row.paint+' ms');
       assert(row.text.includes(names[key.split('/')[0]])&&row.text.includes(key.split('/')[1]),key);
     }
     assert.equal(await p.locator('#flashes article').first().getAttribute('data-stock'),simultaneous[0])
   }
   const before=result.calls.find(x=>x.focus&&x.slots>=0&&x.received!=null);
   if(reopen){
     if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'stream-'+mode+'.png')});
     const proof=result.repairs.find(r=>r.hasTarget&&r.c==='002467'&&r.at>=before.received);
     assert(proof&&proof.received<=result.phaseState?.submitted);
     assert.match(result.phaseState.caption,linked?/二六三 跌停.*当日禁做/:/二六三跌停.*3\/6/);
     for(const [code,label] of [['002583','持仓处理计划'],['003029','交易计划']]){
       const alarm=result.simultaneous[code+'/退潮预警'];
       assert(alarm&&alarm.text.includes(names[code]),'missing named warning '+code);
       assert(alarm.text.includes(label)&&alarm.text.includes(time)&&alarm.text.includes('严重警告'));
       assert(alarm.paint>=proof.received&&alarm.paint<=5000);
     }
     assert.equal(await p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time}).count(),1);
     if(linked)assert.equal(result.ledger.filter(r=>r.kind==='退潮预警'&&r.total>=proof.received&&r.total<=5000).length,2);
     assert(!result.strongShown)
   }
   const evidence=touch?result.repairs.find(r=>r.c==='000158'&&r.hasTarget&&r.rows===2&&r.received>=2000):
     scenario?.phaseLag?result.repairs.find(r=>r.c===scenario.code&&r.hasTarget&&r.at>=0):before;
   const advanced=!fault&&!touch&&!scenario?.phaseLag&&
     (kind==='周期禁做'||kind==='集体退潮'&&stock==='二六三')&&evidence?.poll<2000;
   if(advanced&&kind==='集体退潮'){
     const {prints,saved,target}=fixture(day,time,scenario);
     const previous=prints['002467'].find(r=>r.t===target-3);
     assert(Math.abs(previous.price-saved.lines['002467'].down-.01)<1e-8);
     assert.equal(prints['002467'].find(r=>r.t===target).price,saved.lines['002467'].down)
   }
   if(advanced)assert(evidence.source===0&&evidence.poll>=790&&evidence.received-evidence.poll>=1240);
   const rephased=scenario?.limited&&evidence?.poll<2000;
   if(rephased){
     const calls=result.calls.filter(q=>q.focus&&q.poll<=evidence.poll);
     assert(calls.length>=3&&calls[0].poll< -3000&&evidence.poll>=800&&evidence.received-evidence.poll>=1240);
     for(let j=1;j<calls.length;j++)assert(calls[j].poll-calls[j-1].poll>=2090,'preserve proof cooldown')
   }
   assert(evidence&&evidence.received>=(touch?2000:scenario?.phaseLag?450:advanced||rephased?2030:2500),'expected the triggering evidence for '+kind);
   if(fault){
     assert.equal(result.failure,fault);
     const bad=result.calls.find(x=>x.slots===0);
     if(fault==='stall'){
       assert(bad.aborted-bad.poll>=840&&before.poll>=bad.aborted);
       if(mode!=='intra'&&mode!=='continuity')assert(before.slots>=1,'the replacement reads the newer market snapshot')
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
   if(mode==='continuity'&&incomplete){
     assert(result.repairs.some(x=>x.c==='000158'&&x.rows===0&&x.received>0));
     assert(!result.strongShown&&!result.phaseState&&result.pendingAt!=null);
     return {day,time,kind,theme,withheld:true,synthetic:scenario.path,...result}
   }
   if(mode==='skew'){
     if(incomplete){
       assert(!result.strongShown&&!result.phaseState&&result.pendingAt==null,'skew alone cannot create a strong candidate');
       return {day,time,kind,theme,lags:scenario.lags,withheld:true,...result}
     }
     const proof=result.repairs.find(x=>x.c==='002261'&&x.hasTarget&&x.at>=before.received);
     assert(proof&&proof.received<=result.phaseState?.submitted,'must use the real lagging print');
     assert.equal(await p.locator('#riskList [data-kind="题材分歧"]').filter({hasText:time}).count(),1);
     assert(result.phaseState.paint<=5000);
     return {day,time,kind,theme,lags:scenario.lags,...result}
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
     const limit=mode==='dated'&&scenario?.lags?8000:5000;
     assert(entry.paint<=limit,kind+' took '+entry.paint+' ms in the controlled feed benchmark')
   }
   if(intra){
     const proof=result.repairs.find(r=>r.c==='000158'&&r.hasTarget&&r.rows===2&&(mode!=='interval'||r.at>=before.received));
     assert(proof&&proof.received<=result.phaseState.submitted);
     if(mode==='interval'){
       assert.equal(result.failure,undefined);
       // Initial archive hydration can still be active before this quote
       // arrives. Count the checks initiated by the triggering batch.
       assert.deepEqual(result.repairs.filter(x=>x.at>=before.received&&x.at<5000).map(x=>x.c).sort(),
         ['000158','002261','600410']);
       // A second theme in the dated roster can start its own checks.
       assert(result.repairs.filter(x=>['000158','002261','600410'].includes(x.c))
         .every(x=>x.at<=5000),'stop checking these three leaders after the recoil')
     }
     assert.match(result.phaseState.caption,time==='09:30:35'?/常山北明 5 秒 -0\.89%/:/常山北明 1 秒 -1\.90%/);
     assert(!result.strongShown);
     assert.match(result.phase,/核心回落/);
     assert.equal(await p.locator('#riskList [data-kind="核心回落"]').filter({hasText:time}).count(),1);
     return {day,time,kind,theme,synthetic:'intra',...result}
   }
   if(mode==='align'){
     for(const c of ['000158','002261','600410']){
       const proof=result.repairs.find(x=>x.c===c&&x.at>=before.received&&x.hasTarget);
       assert(proof&&proof.received<=result.firstStrongAt,'wait for the last real execution '+c)
     }
     assert.match(result.phaseState.caption,/常山北明[\s\S]*华胜天成[\s\S]*拓维信息/);
     return {day,time,kind,theme,lags:scenario.lags,...result}
   }
   if(mode==='hold'){
     const checks=result.repairs.filter(x=>x.at>=before.received);
     assert.deepEqual(checks.map(x=>x.c).sort(),['000158','002261','600410']);
     assert(result.pendingAt>=before.received&&result.pendingAt<result.firstStrongAt,'show the pending check');
     assert(checks.every(x=>x.received<=result.firstStrongAt),'no positive before the final detail arrives');
     await p.locator('#reportOpen').click();
     await p.locator('[data-report="phases"]').click();
     await p.locator('#phaseKind').selectOption('强回流');
     const text=await p.locator('.proofTime').first().innerText();
     const [{input,total}]=logged;
     assert(text.includes('分笔核实')&&text.includes('到达 '+(input/1000).toFixed(3)+' 秒')&&
       text.includes('上屏 '+(total/1000).toFixed(3)+' 秒')&&
       text.includes('到达后用时 '+((total-input)/1000).toFixed(3)+' 秒'),text);
     if(process.env.RADAR_SHOTS)
       await p.screenshot({path:path.join(process.env.RADAR_SHOTS,'verified-receipt.png')})
   }
   if(mode==='continuity'){
     if(['handoff','partial-quorum'].includes(scenario.path)){
       assert(result.firstStrongAt>=before.received,'no early confirmation at :24');
       assert.equal(result.ledger.filter(r=>r.kind===kind&&r.time!==time).length,0,'no earlier strong signal in the log')
     }
     else assert(!result.strongShown,'a late correction must never follow a positive flash');
     if(scenario.path==='second-anchor-proof'){
       assert(result.repairs.some(x=>x.hasTarget&&x.received));
       assert(result.calls.some(x=>x.slots>=5&&x.received))
     }
     if(scenario.path==='retry'){
       const proof=result.repairs.find(x=>x.c==='000158'&&x.hasTarget);
       assert(proof.received>result.pendingAt&&proof.received<=result.phaseState.submitted)
     }
   }
   if(mode==='dated'){
     if(scenario?.limited){
       // Keep the same warmup and eight seconds of pre-event prints.
       // If proof takes an additional cell, charge that cell against
       // the original full-history timestamp in the eight-second test.
       const refLag=scenario.refLag||0,fromReference=result.phaseState.paint+refLag*1000;
       assert(fromReference<=8000);
       assert.equal(result.ledger.filter(e=>e.kind===kind).length,1);
       const history=await p.evaluate(k=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows
         .filter(e=>e.kind===k).map(e=>e.time),kind);
       assert.deepEqual(history,[time]);
       if(kind==='题材分歧'){
         const proof=result.repairs.find(x=>x.c==='000158'&&x.hasTarget&&x.received>=before.received);
         assert(proof&&proof.received<=result.phaseState.submitted);
         assert.match(result.phaseState.caption,/华胜天成 .*常山北明 -0\.84%.*拓维信息/);
         assert(result.phaseState.caption.includes(scenario.lags['000158']===1?'09:50:17':'09:50:16'));
       }else{
         for(const name of ['常山北明','拓维信息','华胜天成'])assert(result.phaseState.caption.includes(name));
         if(kind==='强回流')assert.match(result.phaseState.caption,/广度持续 9 秒/);
         else assert.match(result.phaseState.caption,/分流缓解后核心同步走强 · 较 10:28:51/)
       }
       return {day,time,theme,kind,lags:scenario.lags,fromReference,reference:Three.hms(Three.toSec(time)-refLag),...result}
     }
     if(scenario?.paired){
       const ledger=await p.evaluate(t=>JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')).rows
         .filter(e=>e.time===t&&['题材分歧','核心回落'].includes(e.kind)),time);
       result.pair=ledger;
       const upgrade=kind==='核心回落';
       assert.deepEqual(ledger.map(e=>e.kind),upgrade?['题材分歧','核心回落']:['题材分歧']);
       for(const x of ledger)assert(x.total>=x.input&&x.total>0&&x.total<=8000);
       const rail=p.locator('#riskList [data-kind="'+kind+'"]').filter({hasText:time});
       assert.equal(await rail.count(),1);
       const why=await rail.getAttribute('title');
       assert.match(why,/太极股份 [789] 秒 -1\.22%/);
       assert.doesNotMatch(why,/已更正/);
       if(upgrade){
         assert(ledger[1].verified&&ledger[1].input>ledger[0].input);
         assert.equal(await p.locator('#riskList [data-kind="题材分歧"]').filter({hasText:time}).count(),1)
       }
       const cards=p.locator('#flashes :is([data-kind="题材分歧"],[data-kind="核心回落"])').filter({hasText:time});
       assert.equal(await cards.count(),1,'the upgrade replaces its weaker card');
       assert.equal(await cards.getAttribute('data-risk'),'rush');
       if(process.env.RADAR_SHOTS)await p.screenshot({path:path.join(process.env.RADAR_SHOTS,
         'paired-'+(scenario.lags['002368']||0)+'.png')})
     }
     if(scenario?.lags&&(!scenario.paired||kind==='核心回落')){
       const recovery=result.repairs.find(r=>r.c===scenario.code&&r.hasTarget&&r.received>=before.received);
       assert(recovery&&recovery.received<=result.phaseState.submitted,'the deciding trade must precede the signal');
       assert.equal(result.ledger.filter(e=>e.kind===kind&&e.time===time).length,1,'one dated observation')
     }
     if(day==='2026-12-25'){
       // The last unchanged 18.93 snapshot is :42, or :44/:43 on a
       // one/two second offset. The snapshot clock determines the peak age.
       const lag=scenario?.lags?.['002368']||0,span=lag?6+lag:9;
       assert(result.phaseState.caption.includes('太极股份 '+span+' 秒 -1.22%'));
       assert(!result.strongShown);
       if(!scenario?.paired||kind==='核心回落')
         assert(await p.locator('#riskList [data-kind="核心回落"]').filter({hasText:time}).count()>0)
     }else if(day==='2026-12-29'){
       if(kind==='题材分歧'){
         assert.match(result.phaseState.caption,/7\/12 只走强，3 只走弱 .*东信和平、神州信息、二六三/);
         assert(await p.locator('#riskList [data-kind="题材分歧"]').filter({hasText:time}).count()>0)
       }else if(kind==='核心回落'){
         assert.match(result.phaseState.caption,/常山北明 15 秒 -0\.82%/);
         assert(await p.locator('#riskList [data-kind="核心回落"]').filter({hasText:time}).count()>0)
       }else{
         for(const name of ['常山北明','拓维信息','华胜天成'])assert(result.phaseState.caption.includes(name));
         if(kind==='回流启动')assert.match(result.phaseState.caption,/急涨核心 1 只，需 2 只.*分流缓解后核心同步走强/)
       }
       assert(!result.strongShown);
     }else if(kind==='回流启动'){
       for(const name of ['常山北明','拓维信息','华胜天成'])assert(result.phaseState.caption.includes(name));
       assert.match(result.phaseState.caption,/1\/3 只高于昨收/);
       assert(!result.strongShown)
     }else{
       assert.match(result.phaseState.caption,/二六三/);
       assert.match(await p.locator('#cycleBar').innerText(),/仓位＜2成/);
       assert.equal(await p.locator('#riskList [data-kind="集体退潮"]').filter({hasText:time}).count(),1)
     }
     return {day,time,kind,theme,lags:scenario?.lags,...result}
   }
   if(scenario&&mode!=='critical'&&mode!=='phase'){
     assert.match(result.phaseState.caption,scenario.expected);
     if(theme==='锂电池'&&time==='09:30:45')
       assert.match(result.phaseState.caption,/09:30:36 起题材分歧未解除/);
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
   return {day,time,kind,touch,synthetic:reopen?'reopen':false,...result}
 }finally{await p.close()}
}
module.exports={fixture,Three,Discipline,names,cases};
if(require.main===module)(async()=>{
 const {chromium}=require('playwright');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const results=[];
 try{
   if(mode==='brief'){
     for(const [variant,kind,dip] of [['rush','瞬时急杀',9.9],['deep','深水',9.44],['near','逼近跌停',9.08],['conflict','深水',9.44]]){
       if(selected&&selected!==variant)continue;
       results.push(await run(browser,[...cases.at(-1).slice(0,3),kind,'常山北明',{code:'000158',variant,dip}]))
     }
   }else if(mode==='seals'){
     for(const variant of ['lock','quantum','lock-away','quantum-away','lagged','lock-rapid','quantum-rapid','lock-rapid-away','quantum-deep',
         'lock-reset','lock-server','lock-rapid-reset-away','quantum-later','quantum-later-away','quantum-rapid-later','quantum-rapid-later-away',
         'lock-step-later','lock-step-later-away','quantum-step-later','quantum-step-later-away',
         'lock-gap','lock-gap-away','quantum-gap','quantum-gap-away',
         'lock-gap-prints','lock-gap-prints-away','quantum-gap-prints','quantum-gap-prints-away']){
       if(selected&&selected!==variant&&!(['gap','prints'].includes(selected)&&variant.includes('-'+selected)))continue;
       const quantum=variant.startsWith('quantum'),away=variant.endsWith('away');
       results.push(await run(browser,[...cases.at(quantum?0:-1),{variant,gap:variant.includes('-gap')?24:0,code:quantum?'002467':'000158',
         slowReply:quantum?0:4600,cold:quantum?false:'extended',chart:away?(quantum?'机器人':'量子科技与AI安全'):undefined}]))
     }
   }else if(mode==='stuck'){
     for(const name of ['lock','quantum'])for(const failure of ['repeat','blank','omit','late','secondary','expired','unavailable','timeout','outage','outage-alt']){
       const variant=name+'-'+failure,quantum=name==='quantum',late=failure==='late';
       if(selected&&selected!==variant)continue;
       const dayFault=['expired','unavailable','timeout'].includes(failure)?failure:null;
       const secondary=failure==='secondary'||!!dayFault,outage=failure.startsWith('outage')?failure:'';
       results.push(await run(browser,[...cases.at(quantum?0:-1),{variant,secondary,dayFault,outage,refLag:outage?9:0,
         loss:late||secondary||outage?'repeat':failure,
         slowReply:late?2350:0,code:quantum?'002467':'000158',chart:late?(quantum?'机器人':'量子科技与AI安全'):undefined}]))
     }
   }else if(mode==='reserve'){
     for(const variant of ['lock','quantum','lock-away','quantum-away','early']){
       if(selected&&selected!==variant)continue;
       const quantum=variant.startsWith('quantum'),away=variant.endsWith('away');
       results.push(await run(browser,[...cases.at(quantum?0:-1),{variant,slowReply:4600,cold:'stale',
         code:quantum?'002467':'000158',chart:away?(quantum?'机器人':'量子科技与AI安全'):undefined}]))
     }
   }else if(mode==='stalephase'&&selected==='depth'){
     for(const [variant,frozen] of [['depth-east',['002017']],['depth-shen',['000555']],
         ['depth-both',['002017','000555']],['depth-away',['002467','002017','000555']]]){
       results.push(await run(browser,[...cases[0],{variant,frozen,refLag:6,complete:true,
         chart:variant.endsWith('away')?'机器人':undefined}]))
     }
   }else if(mode==='slowphase'||mode==='stalephase'){
     const variants=[['split',4],['start',2],['strong',3],['fading',5],['split-away',4],['strong-away',3],['no-proof',3]];
     if(mode==='stalephase')variants.push(['blank',3]);
     const mixed=mode==='stalephase'&&selected==='mixed';
     const chain=mixed||mode==='stalephase'&&selected==='chain';
     const masks={split:1,start:2,strong:4,fading:5,'split-away':3,'strong-away':6,'no-proof':1,blank:2};
     for(const [variant,i] of variants){
       if(!chain&&selected&&selected!==variant)continue;
       const frozen=mixed?['000158','002261','600410'].filter((c,i)=>masks[variant]&(1<<i)):null;
       results.push(await run(browser,[...cases[i],null,{variant,refLag:chain?6:0,slowReply:mode==='slowphase'?4600:0,complete:true,
         frozen,
         chart:variant.endsWith('away')?'量子科技与AI安全':undefined}]))
     }
   }else if(mode==='slow'){
     for(const variant of ['lock','quantum','retouch','opened','fall','lock-away','quantum-away','last','lagged','cold']){
       if(selected&&selected!==variant)continue;
       const quantum=variant.startsWith('quantum'),away=variant.endsWith('away');
       results.push(await run(browser,[...cases.at(quantum?0:-1),{variant,slowReply:4600,large:variant==='last',cold:variant==='cold'?'sparse':false,
         code:quantum?'002467':'000158',chart:away?(quantum?'机器人':'量子科技与AI安全'):undefined}]))
     }
   }else if(mode==='window'){
     for(const [key,item,slowReply] of [['quantum',cases[0],3100],['lock',cases.at(-1),3350],['late',cases.at(-1),4600],
         ['quantum-long',cases[0],4600],['cold',cases.at(-1),4600],['stale',cases.at(-1),4600],['sparse',cases.at(-1),4600],
         ['outage',cases.at(-1),4600],['nearDeadline',cases.at(-1),4600],['withheld',cases.at(-1),4600],
         ['pastDeadline',cases.at(-1),4600],['unpublished',cases.at(-1),4600],['tenWindow',cases.at(-1),4600],['extended',cases.at(-1),4600],
         ['settled',cases.at(-1),4600]]){
       if(!selected||selected===key)results.push(await run(browser,[...item,{key,slowReply,cold:['stale','sparse','outage','withheld','nearDeadline','pastDeadline','unpublished','tenWindow','extended','settled'].includes(key)?key:key==='cold'}]))
     }
   }else if(mode==='blackout'){
     for(const variant of ['lock','quantum','lock-away','quantum-away','last','repeat','blank','opened']){
       if(selected&&selected!==variant)continue;
       const quantum=variant.startsWith('quantum'),away=variant.endsWith('away');
       results.push(await run(browser,[...cases.at(quantum?0:-1),{variant,fault:'partial',large:variant==='last',
         code:quantum?'002467':'000158',chart:away?(quantum?'机器人':'量子科技与AI安全'):undefined}]))
     }
   }else if(mode==='switch'){
     for(const variant of ['partial','stall','partial-after','stall-after']){
       if(selected&&selected!==variant)continue;
       results.push(await run(browser,[...cases.at(-1),{variant,code:'000158',fault:variant.split('-')[0],after:variant.endsWith('after')}]))
     }
   }else if(mode==='pressure'){
     for(const variant of ['partial','stall','partial-away','stall-away','own','other']){
       if(selected&&variant!==selected)continue;
       const [fault,away]=variant.split('-'),floor=['partial','stall'].includes(fault);
       results.push(await run(browser,floor?[...cases.at(-1),{code:'000158',fault,chart:away?'对照组':undefined}]:
         ['2026-12-25','09:30:16','华为算力','核心回落',null,{code:'000158',path:'crowded',
           offset:2,lags:{},chart:variant==='other'?'对照组':undefined}]))
     }
   }else if(mode==='overflow'){
     for(const variant of ['dip','clean','unproven'])for(const chart of [undefined,'对照组']){
       if(variant==='unproven'&&chart||selected&&selected!==variant)continue;
       const dip=variant==='dip';
       results.push(await run(browser,['2026-12-25',dip?'09:30:23':'09:30:24','华为算力',dip?'核心回落':'强回流',null,
         {code:'000158',path:variant,offset:dip?1:0,lags:{},chart}]))
     }
   }else if(mode==='dated'&&selected==='limited'){
     for(const d of [1,2])results.push(await run(browser,['2026-12-25','09:50:39','华为算力','题材分歧',null,
       {limited:true,lags:{'000158':d}}]));
     for(const complete of [true,false])
       results.push(await run(browser,['2026-12-25','09:50:09','华为算力','强回流',null,
         {limited:true,refLag:3,complete,clipped:true,variant:complete?'confirmed':'no-proof',lags:{'600410':2}}]));
     results.push(await run(browser,['2026-12-29','10:29:27','华为算力','回流启动',null,
       {limited:true,refLag:3,lags:{'600410':2,'002261':2}}]));
   }else if(mode==='dated'&&selected==='paired'){
     for(const delay of [1,2,0])results.push(await run(browser,['2026-12-25','09:30:51','量子科技与AI安全',
       delay?'核心回落':'题材分歧',null,{paired:true,code:'002368',lags:{'002368':delay,'002268':1}}]))
   }else if(mode==='dated'&&selected==='shifted'){
     for(const delay of [1,2])for(const [day,time,title,kind,code] of [
       ['2026-12-29','09:34:09','量子与网络安全','题材分歧','000555'],
       ['2026-12-29','10:29:24','华为算力','回流启动','002261'],
       ['2026-12-25','09:30:51','量子科技与AI安全','核心回落','002368']
     ])results.push(await run(browser,[day,time,title,kind,null,{code,lags:{[code]:delay},recentHistory:true}]))
   }else if(mode==='dated'){
     for(const item of [
       ['2026-12-25','09:30:51','量子科技与AI安全','核心回落',null,{code:'002368'}],
       ['2026-12-28','09:35:39','量子科技与网络安全','集体退潮','二六三'],
       ['2026-12-28','10:27:15','华为算力','回流启动'],
       ['2026-12-29','09:30:30','华为算力','题材启动'],
       ['2026-12-29','09:30:48','华为算力','核心回落'],
       ['2026-12-29','09:34:09','量子与网络安全','题材分歧'],
       ['2026-12-29','10:18:18','华为算力','题材启动'],
       ['2026-12-29','10:29:24','华为算力','回流启动']
     ])if(!selected||selected===item[1])results.push(await run(browser,item))
   }else if(mode==='background'){
     for(const item of cases){
       if(selected&&selected!==item[1])continue;
       const ids=item[0]==='2026-12-22'?['002467','002017','000555']:require('./core-prints.cjs').codes;
       const lags=Object.fromEntries(ids.map(c=>[c,2]));
       const chart=item[0]==='2026-12-22'?'网络安全':'机器人';
       try{results.push(await run(browser,[...item.slice(0,4),item[4],{chart,lags,complete:true}]))}
       catch(e){console.error(e);process.exitCode=1}
     }
   }else if(mode==='phase'){
     // All symbols share the offset. The first poll is 250 ms after
     // the shifted source stamp and all three polling slots are present.
     for(const item of cases)for(const phaseLag of [1,2]){
       if(selected&&selected!==item[1])continue;
       const ids=Object.keys(fixture(item[0],item[1]).saved.lines);
       const lags=Object.fromEntries(ids.map(c=>[c,phaseLag]));
       const code=item[0]==='2026-12-22'?'002467':item[1]==='09:53:18'?'600410':'000158';
       const scenario={lags,phaseLag,code,complete:true};
       const result=await run(browser,[...item.slice(0,4),item[4],scenario]);
       for(const slot of [-2,-1,0])assert(result.calls.some(c=>c.focus&&c.slots===slot&&c.received!=null));
       if(item[3]==='强回流')for(const c of require('./core-prints.cjs').codes)
         assert(result.repairs.some(r=>r.c===c&&r.hasTarget&&r.received<=result.firstStrongAt));
       results.push({...result,theme:item[2],phaseLag})
     }
   }else if(mode==='critical'){
     for(const item of cases)for(const lag of [1,2]){
       if(selected&&selected!==item[1])continue;
       const ids=item[0]==='2026-12-22'?['002467','002017','000555']:require('./core-prints.cjs').codes;
       const lags=Object.fromEntries(ids.map(c=>[c,lag]));
       const result=await run(browser,[...item.slice(0,4),item[4],{lags,complete:true}]);
       assert(result.phaseState?.paint<=5000&&result.phaseState.caption.includes(item[1]));
       const trigger=item[1]==='09:53:18'?'600410':ids[0];
       assert(result.repairs.some(p=>p.c===trigger&&p.hasTarget&&p.received<=result.phaseState.submitted),
         'missing causal trade for '+trigger);
       if(item[3]==='回流启动'||item[3]==='强回流')
         for(const c of ids)assert(result.phaseState.caption.includes(names[c]));
       results.push({...result,lags})
     }
   }else if(mode==='align'){
     for(let j=0;j<27;j++){
       const delays=[j%3,Math.floor(j/3)%3,Math.floor(j/9)];
       if(selected&&selected!==delays.join(''))continue;
       const lags=Object.fromEntries(require('./core-prints.cjs').codes.map((c,i)=>[c,delays[i]]));
       results.push(await run(browser,['2026-12-25','09:50:06','华为算力','强回流',null,{lags}]))
     }
   }else if(mode==='skew'){
     for(const lag of [1,2])results.push(await run(browser,['2026-12-25','09:50:39','华为算力','题材分歧',null,{lags:{'002261':lag}}]));
     results.push(await run(browser,['2026-12-25','09:51:39','华为算力','强回流',null,{lags:{'000158':1,'600410':1}}]))
   }else if(mode==='continuity'){
     if(selected==='carry'){
       // One anchor leads at :15. At :16 the other two qualify. The
       // leading print is still current and the :17 decline is real.
       for(const c of ['000158','002261','600410']){
         const test={path:'carry',code:c,offset:1,expected:new RegExp(names[c]+' 2 秒 -0\\.99%')};
         results.push(await run(browser,['2026-12-25','09:30:17','华为算力','核心回落',null,test]))
       }
     }
     for(const item of continuityCases)if(!selected||selected===item[1]||selected===item[5].path)results.push(await run(browser,item))
   }else if(intra){
     results.push(await run(browser,['2026-12-25','09:30:17','华为算力','核心回落']))
     if(mode==='interval')for(const time of ['09:30:23','09:30:35'])
       results.push(await run(browser,['2026-12-25',time,'华为算力','核心回落']))
   }else if(mode==='hold'){
     results.push(await run(browser,cases.find(x=>x[3]==='强回流')))
   }else if(linked){
     results.push(await run(browser,['2026-12-22','09:32:03','量子科技','周期禁做','二六三',
       {lags:{'002467':2},code:'002467',expected:/当日禁做/}]))
   }else if(reopen){
     results.push(await run(browser,['2026-12-22','09:32:02','量子科技','集体退潮']))
   }else if(smallBurst){
     for(const id of (selected==='screens'?['390x844','320x568','844x390','390x844-big','1024x768','1366x768']:selected.split(','))){
       const [width,height]=id.split('-')[0].split('x').map(Number);
       const row=await run(browser,[...cases[0].slice(0,4),null,{id,viewport:{width,height},zoom:id.endsWith('-big')}]);
       results.push(row);
       if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'burst-'+id+'.json'),JSON.stringify(row,null,2))
     }
     for(const row of results){
       assert.equal(Object.keys(row.entries).length,15,row.key+' named alerts');
       for(const [key,item] of Object.entries(row.entries)){
         const [c,k]=key.split('/');
         assert(item.paint>=2500&&item.paint<=8000&&item.text.includes(names[c])&&item.text.includes(k),row.key+'/'+key)
       }
       assert(row.records.length>=15&&row.records.every(x=>x.total>0&&x.total<=8000),row.key+' ledger')
     }
   }else if(mode==='burst'){
     results.push(await run(browser,cases[0].slice(0,4)))
   }else if(mode==='touch'){
     for(const type of ['first','repeat'])results.push(await run(browser,cases.at(-1),type))
   }else for(const item of mode==='breadth'?[...nextCoreCases,...breadthCases]:cases)if((!selected||selected===item[1])&&
       (batchFault!=='stall'||['回流启动','强回流'].includes(item[3])===(mode==='confirm'))){
     try{results.push(await run(browser,item))}catch(e){console.error(e);process.exitCode=1}
   }
   assert(results.length,'no benchmark scenarios ran');
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'stream'+(mode?'-'+mode:'')+'.json'),JSON.stringify(results,null,2))
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
