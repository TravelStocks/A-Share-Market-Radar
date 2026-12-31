const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const data=JSON.parse(fs.readFileSync('session.json','utf8'));
let now=Date.parse('2026-12-18T10:00:41+08:00');
class FakeDate extends Date {static now(){return now}}
const raw={},session=new Map(),ctx={Date:FakeDate,console,setTimeout,clearTimeout,localStorage:{getItem:k=>session.get(k),setItem:(k,v)=>session.set(k,v)},Feeds:raw};
vm.runInNewContext(fs.readFileSync('model.js','utf8')+'\n'+fs.readFileSync('live.js','utf8')+'\nthis.M=Model;',ctx);
const M=ctx.M,I=M.index,compiled=M.compile(data);
const T=vm.runInNewContext('Ten',ctx),tape=JSON.parse(fs.readFileSync('ten-sec.json','utf8'));
const fine=T.compile(data,true,false,tape);
assert.equal(T.times.length,1442);
assert.equal(T.times[720],'11:30:00');assert.equal(T.times[721],'13:00:00');
assert.equal(T.times[1441],'15:00:00');
assert.equal(T.index('09:30:08',true),1);
assert.equal(T.index('09:30:10',true),1);
assert.equal(T.index('09:30:11',true),2);
assert.equal(T.times[T.back(T.index('13:00:10'))],'11:25:10');
assert.equal(T.times[T.back(T.index('13:05:00'))],'13:00:00');
assert.equal(T.times[T.back(T.index('09:35:00'))],'09:30:00');
assert.equal(T.index('11:50:00'),720);assert.equal(T.index('11:50:00',true),721);
for(const [i,t] of T.times.entries())assert.equal(T.index(t,true),i,t);
const first=fine.byCode.get('600376');
assert.deepEqual([...first.p.slice(0,7)],[3.80,3.84,3.84,3.83,3.79,3.84,3.8]);
assert.deepEqual(Array.from(fine.events.filter(e=>e.type==='board'&&e.c==='600376'&&e.i<=6),e=>[e.kind,e.i,e.time]),[
 ['涨停',1,'09:30:08'],['炸板',3,'09:30:29'],['回封',5,'09:30:44'],['炸板',6,'09:30:59']
]);
assert(fine.groups.get('机器人').flat().every(r=>r.history));
for(const [c,history] of Object.entries(tape.stocks)){
 const line=fine.byCode.get(c);
 assert.equal(line.p[1441],data.lines[c].p[241]);
 let k=0,price=data.lines[c].open;
 for(let i=0;i<1441;i++){
   const t=i<=720?34200+i*10:46800+(i-721)*10;
   if(i===721)price=null;
   while(k<history.length&&history[k][0]<=t){
     const [sec,value]=history[k++];
     if(sec<=41400||sec>=46800)price=value
   }
   assert.equal(line.p[i],price,c+' '+T.times[i]);
 }
}
const fallback=T.compile(data,false,false,{day:'2026-12-17',stocks:tape.stocks}).byCode.get('600376');
assert(!fallback.history);assert.equal(fallback.quality[1],3);
assert.equal(fallback.p[1],data.lines['600376'].p[0]);
console.log('10s quote grid checked',Object.keys(tape.stocks).length,'stocks ×',T.times.length);
const m=compiled.groups.get('全市场'),r=compiled.groups.get('机器人');
assert.equal(M.times.length,242);
assert.equal(M.times[M.back(I('13:01'))],'11:26');
assert.equal(M.times[M.back(I('13:05'))],'13:00');
assert.equal(M.times[M.back(I('13:06'))],'13:01');
assert.deepEqual([...r.map(x=>x.length)],[8,13,3]);
assert.deepEqual([...m.map(x=>x.length)],[67,48,12]);
// Build the expected stock universe independently from the two days of raw labels.
for(const primary of [false,true]){
 const expected=new Map(),codes=new Set(data.yest.map(x=>x.code));
 for(const x of [...data.yest,...data.up,...data.down]){
   if(!codes.has(x.code))continue;
   const labels=primary?x.tags.slice(0,1):x.tags;
   for(const name of ['全市场',...labels.map(t=>t.replace(/概念$/,'').replace(/\s+/g,''))]){
     if(!expected.has(name))expected.set(name,new Set());
     expected.get(name).add(x.code);
   }
 }
 const testMarket=primary?M.compile(data,false,true):compiled;
 for(const [theme,group] of expected){
   const rows=testMarket.groups.get(theme)[1];
   assert.equal(rows.length,group.size,theme);
   assert.deepEqual(new Set(rows.map(r=>r.code)),group,theme);
   for(let i=0;i<242;i++)assert(rows.every(x=>M.visible(x,i,241)),theme+' '+M.times[i]);
 }
}
assert.deepEqual(data.yest.find(x=>x.code==='600376').tags,['地产链','房地产']);
// No touch, no quote, and a current concept that differs from yesterday's closing label.
const quiet=M.compile({...data,up:[],down:[],lines:{},yest:[{...data.yest[0],concepts:['机器人概念','机器人']}]});
assert.equal(quiet.groups.get('机器人')[1].length,1);
assert.equal(M.stat(quiet.groups.get('机器人')[1],0).n[0],0);
assert.equal(m[0].find(x=>x.code==='603357').first,I('11:30'));
assert.equal(m[2].find(x=>x.code==='000926').first,I('09:31'));
const st=M.compile(data,true).groups.get('全市场')[0].find(x=>x.code==='301030');
assert.equal(M.atLimit(st,241,241),true);
assert.equal(r[0].filter(x=>M.visible(x,I('09:40'),241)).length,3);
// Inspect each code across all pools, even when today's theme differs from yesterday's.
const facts=(code,hm='15:00',market=compiled)=>M.stockInfo(market,code,I(hm),241);
assert.equal(r[0].filter(x=>facts(x.code).attrs.length===2).length,4);
assert.deepEqual([...facts('600376','09:30').attrs],['昨封板']);
assert.equal(facts('600376','09:30').heightText,'昨4连板');
assert.deepEqual([...facts('600376','09:31').attrs],['昨封板','今触板']);
assert.deepEqual([...facts('600376').attrs],['昨封板','今触板']);
assert.equal(facts('600376','09:35').heightText,'今5连板');
assert.equal(facts('600376','10:08').heightText,'昨4连板');
assert.equal(facts('600376').todayHeight,null);
assert.equal(facts('000573').heightText,'今2连板');
assert.equal(facts('603266','10:17').heightText,'今2连板');
assert.equal(facts('603266','10:18').heightText,'昨首板');
assert.deepEqual([...facts('603051','09:44').attrs],['昨封板']);
assert.deepEqual([...facts('603051','09:45').attrs],['昨封板','今触板']);
assert.deepEqual([...facts('603009','13:41').attrs],['昨封板']);
assert.deepEqual([...facts('603009','13:42').attrs],['昨封板','触跌停']);
assert.equal(facts('603009').heightText,'昨首板');
assert.equal(facts('000656').height,null); // 5 consecutive limit-downs, not a 5-board winner
assert.equal(facts('600376','09:35',M.compile({...data,yest:[]})).height,null);
assert.equal(facts('000573','15:00',M.compile({...data,yest:[]})).heightText,'今2连板');
assert.equal(facts('000573','09:45',M.compile({...data,yest:[]})).height,null);
for(const row of m[0])if(row.sealed)assert.equal(facts(row.code).todayHeight,row.boards);
const stats=r.map(rows=>M.stat(rows,241));
assert.deepEqual([...stats.map(x=>x.avg[241].toFixed(2))],['6.31','0.81','-9.59']);
assert.equal(stats[1].avg[0].toFixed(2),'4.33');
assert(stats[1].n.every(n=>n===13));
console.log('archive',stats[0].events.map(e=>e.time+' '+e.kind), 'last',stats[0].same[241]);
const code='600123',name='测试标的',day='2026-12-18',prev='2026-12-17',empty={day:prev,up:[],down:[],yest:[],lines:{},stamp:'15:00'};
assert.deepEqual([10.5,9.5,10.51,9.49,10].map(price=>M.band(M.pct(price,10))),[0,0,1,-1,0]);
const onlyYest={...empty,day,yest:[{code,name,boards:2,tags:['昨天']}]};
const observations={base:10,p:[10.5,10.51,null,10.8,10.5,10.7,9.49,9.5,9.46]};
const moves=M.compile({...onlyYest,lines:{[code]:observations}}).events;
assert.deepEqual(Array.from(moves,e=>[e.i,e.kind]),[[1,'涨超5%'],[5,'涨超5%'],[6,'跌超5%'],[8,'跌超5%']]);
assert(!compiled.events.some(e=>e.c==='002660'&&['炸板','回封'].includes(e.kind)&&e.i<=1));
assert.equal(compiled.events.filter(e=>e.c==='603009'&&e.kind==='跌超5%').length,3);
assert(compiled.events.some(e=>e.c==='603109'&&e.kind==='回封'&&e.time==='14:19:15'));
const u={code,name,tags:['当日主题'],first:'10:00:35',last:'10:00:35',sealed:true,count:0,limit:11,price:11};
const dn={code,name,tags:['跌停标签'],last:'10:02:05',limit:9,price:9};
let p={day,stamp:'10:00',up:[u],down:[],warnings:[]}, quote={code,name,price:11,up:11,down:9,open:10,prev:10,time:'10:00:40',high:11,low:10};
let notices=[],report={};
const downAlerts=()=>notices.filter(e=>e.j===2).map(e=>e.kind);
const sleep=t=>new Promise(r=>setTimeout(r,t));
raw.pools=async()=>p;raw.yesterday=async()=>({day:prev,rows:[{code,name,tags:['昨天','标签2','标签3'],boards:1}]});raw.quotes=async()=>quote?{[code]:quote}:{};
raw.minute=async()=>({code,day,prev:10,points:[['09:30',10],['10:00',10.92]],limitUp:11,limitDown:9});
raw.labels=async codes=>new Map(codes.map(c=>[c,['新概念','当日主题']]));
const stream=ctx.marketStream(empty,()=>{},e=>report=e,e=>notices.push(e));
(async()=>{
 await stream.refresh();await sleep(160);
 let s=stream.session;assert.equal(s.day,day);assert.equal(s.yest.length,1);assert.equal(s.lines[code].p[30],10.92);
 assert.equal(M.compile(s).groups.get('新')[1][0].code,code);
 assert.equal(M.compile(s).groups.get('当日主题')[1].length,1);
 const all=()=>M.compile(s).groups.get('全市场');
 assert.equal(all()[0][0].p[30],11);assert.equal(all()[0][0].at,'10:00:35');
 assert.deepEqual(notices,[]); // No catch-up audio or toast on first sync.
 now=Date.parse('2026-12-18T10:01:09+08:00');
 p={...p,stamp:'10:01',up:[{...u,sealed:false,last:''}]};quote={...quote,price:10.5,time:'10:01:07'};
 await stream.refresh();
 assert.equal(all()[0][0].first,31);assert.equal(all()[0][0].p[30],10.92);assert.equal(all()[0][0].p[31],10.5);
 assert.equal(all()[0][0].liveState,false);assert.equal(all()[0].length,1);
 assert.deepEqual(notices.map(e=>e.kind),['炸板']);
 now=Date.parse('2026-12-18T10:02:09+08:00');p={...p,stamp:'10:02',down:[dn]};quote={...quote,price:9,low:9,time:'10:02:06'};
 await stream.refresh();assert.equal(all()[2].length,1);assert.equal(all()[2][0].liveState,true);assert.deepEqual(downAlerts(),['跌停']);
 assert(notices.some(e=>e.kind==='跌超5%'));
 assert.deepEqual([...M.stockInfo(M.compile(s),code,32,32).attrs],['昨封板','今触板','触跌停']);
 assert.deepEqual([...M.stockInfo(M.compile(s),code,31,32).attrs],['昨封板','今触板']);
 assert.deepEqual([...M.stockInfo(M.compile(s),code,30,32).attrs],['昨封板']);
 assert.equal(M.stockInfo(M.compile(s),code,32,32).heightText,'昨首板');
 now+=11000;p={...p,down:null};let q=quote;quote=null;await stream.refresh();
 assert.equal(downAlerts().length,1);assert.equal(all()[2][0].liveState,true);assert(report.failures.length);
 now+=11000;p={...p,down:[]};await stream.refresh();
 assert.equal(M.atLimit(all()[2][0],32,32),null);assert.equal(downAlerts().length,1);
 now+=11000;quote={...q,time:'10:02:40',price:9.13};await stream.refresh();
 assert.equal(all()[2].length,1);assert.equal(all()[2][0].liveState,false);assert.equal(downAlerts()[1],'撬板');
 assert.deepEqual([...M.stockInfo(M.compile(s),code,32,32).attrs],['昨封板','今触板','触跌停']);
 now+=11000;quote={...quote,price:9,time:'10:02:51'};p={...p,down:[dn]};await stream.refresh();
 assert.deepEqual(downAlerts(),['跌停','撬板','再跌停']);
 assert.equal(notices.filter(e=>e.kind==='跌超5%').length,1);
 assert.deepEqual(Array.from(M.compile(s).events.filter(e=>e.type==='board'&&e.j===2),e=>e.kind),downAlerts());
 assert.equal(all()[0].length,1);assert.equal(all()[1].length,1);assert.equal(all()[2].length,1);
 assert.equal(M.compile(s).events.filter(e=>e.kind==='撬板').length,1);
 // Multiple state changes in one minute must remain separate after a new tick
 // or a cache reload. The 5% boundary itself is not a new breach.
 const fastCode='600888',shortName='快速测试';
 s.yest.push({code:fastCode,name:shortName,tags:['昨天'],boards:2});
 const fastPrices=[10,10.5,10.55,10.6,10.5,11,10.7,11,10.4,10.51];
 for(const [i,price] of fastPrices.entries()){
   const time='10:03:'+String(i*5).padStart(2,'0');
   now=Date.parse(day+'T'+time+'+08:00');
   p={...p,stamp:'10:03',down:null};
   raw.quotes=async()=>({[fastCode]:{...q,code:fastCode,name:shortName,price,high:i<5?price:11,low:10,time}});
   await stream.refresh();
 }
 const fastEvents=market=>M.compile(market).events.filter(e=>e.c===fastCode);
 assert.deepEqual(Array.from(fastEvents(s).filter(e=>e.type==='move'),e=>e.time),['10:03:10','10:03:25','10:03:45']);
 assert.deepEqual(Array.from(fastEvents(s).filter(e=>e.type==='board'),e=>e.kind),['涨停','炸板','回封','炸板']);
 assert.deepEqual(notices.filter(e=>e.c===fastCode&&e.type!=='move').map(e=>e.kind),['涨停','炸板','回封','炸板']);
 assert.deepEqual(fastEvents(JSON.parse(session.get('theme-radar.session.3'))),fastEvents(s));
 const restored=JSON.parse(session.get('theme-radar.session.3'));
 const fineFast=T.compile(restored).byCode.get(fastCode);
 assert.deepEqual([...fineFast.p.slice(T.index('10:03:10'),T.index('10:03:50')+1)],[10.55,10.5,10.7,10.4,10.51]);
 assert.equal(T.compile(restored).latest,'10:03:45');
 assert.deepEqual(Array.from(T.compile(restored).events.filter(e=>e.c===fastCode&&e.type==='board'),e=>e.kind),['涨停','炸板','回封','炸板']);
 p={...p,day:prev};await stream.refresh();assert.equal(stream.session.day,day);assert(report.failures.length);
 now=Date.parse('2026-12-21T09:32:00+08:00');p={day:'2026-12-21',stamp:'09:32',up:[],down:[],warnings:[]};
 raw.yesterday=async()=>({day,rows:[]});quote=null;await stream.refresh();assert.equal(stream.session.down.length,0);assert.equal(stream.session.up.length,0);assert.equal(stream.session.log.length,0);
 console.log('stream + day rollover ok',notices.map(e=>e.kind));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>stream.stop());
