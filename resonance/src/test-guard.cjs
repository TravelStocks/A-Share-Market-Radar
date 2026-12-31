const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Three,Guard,PlanRisk,Cycle,Relay}=new Function(['model','relay','cycle','plan-risk','guard'].map(f=>
 fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n')+';return {Three,Guard,PlanRisk,Cycle,Relay}')();
const day='2026-12-22',clock=time=>({day,time,active:true});
const age=(time,last)=>Guard.quoteAge(clock(time),day,last);
assert.equal(age('10:00:15','10:00:00'),15);
assert.equal(age('09:25:04','09:25:01'),null);
assert.equal(age('11:35:00','11:29:58'),null);
assert.equal(age('13:00:12','11:29:58'),null);
assert.equal(age('13:00:20','11:29:58'),Infinity);
assert.equal(age('15:00:03','14:59:12'),null);
{
 const tick={time:'10:00:00',price:9.01},line={tick,time:tick.time,base:10,down:9};
 const read=t=>Guard.quote(clock(t),day,line);
 assert(!read('10:00:04').risk);
 assert.match(read('10:00:05').risk,/距跌停 0\.01 元/);
 assert(!read('11:30:01').risk&&!read('13:00:07').risk&&!read('15:00:01').risk);
 assert(!Guard.quote(clock('10:00:30'),'2026-12-21',line).risk);
 assert(!Guard.quote(clock('10:00:30'),day,{...line,tick:null,p:[9]}).risk);
 line.confirmedPrint={source:tick,time:'10:00:12',price:9.42};
 assert.equal(read('10:00:16').age,4);
 assert(!read('10:00:16').risk);
 assert.match(read('10:00:17').risk,/跌幅 5\.80%/);
 line.tick={time:'10:00:19',price:9.6};line.time=line.tick.time;
 assert(!read('10:00:28').risk);
 const fall={time:'10:00:19',price:9.6,prev:10,shock:{span:3,rate:-1.24}};
 const danger=(changes={})=>Guard.quote(clock('10:00:24'),day,line,{...fall,...changes}).risk;
 assert.match(danger(),/急杀 3 秒 -1\.24%/);
 for(const change of [{time:'10:00:18'},{price:9.59},{prev:9.9},{shock:null}])assert(!danger(change));
 assert(!Guard.quote(clock('10:00:23'),day,line,fall).risk);
 assert(!Guard.quote(clock('13:00:40'),day,line,fall).risk);
}
// Show a peer-stress caution only while a protected quote is frozen.
// Never invent the missing stock's price or count it in breadth.
{
 const names=['焦点','甲','乙','丙','丁','戊','己'].map((name,k)=>({code:'60000'+k,name}));
 function check({focus=10,age=5,prices=[9.5,9.4,9.9,10,11,null],times=[],duplicate=false,usable=true}={}){
   const lines={},state=new Map();
   for(const [i,{name,code}] of names.entries()){
     const sec=i?(times[i-1]??1):age,price=i?prices[i-1]:focus;
     const time=Three.hms(36010-sec);
     const tick=price==null?null:{time,price};
     const line=lines[code]={time,tick,base:10,down:9};
     const q=Guard.quote(clock('10:00:10'),day,line);
     state.set(code,{...q,code,name,overdue:q.age>=5,usable:usable&&q.age<5})
   }
   const all=duplicate?[...names,names[1]]:names;
   const before=JSON.stringify([...state]);
   const result=Guard.peerPressure(all,state,lines);
   assert.equal(JSON.stringify([...state]),before);
   return result
 }
 assert.deepEqual(check(),['甲','乙']);
 assert.deepEqual(check({focus:10.7,duplicate:true}),['甲','乙']);
 for(const options of [
   {prices:[9.5,9.4,10,10,10,null]}, // no red majority
   {prices:[9.5,9.4,9.9,10,null,null]}, // too few verified quotes
   {prices:[9.5,9.51,9.9,9.99,10,null]}, // only one deep-water stock
   {times:[4]},{times:[-1]},{usable:false},
   {prices:[9.5,9.4,10,10.05,null,null],duplicate:true}
 ])assert.equal(check(options),null);
}
const lead={code:'600001',name:'测试甲',role:'中军'},other={code:'600002',name:'测试乙',role:'后排'};
const stock={code:'600003',name:'持仓',theme:'组一',heldOnly:true,planLabel:'持仓处理计划'};
{
 // A cell may close above -5% while its earlier observed dip has not
 // recovered past -4.5%. Rebuilding later must preserve that warning.
 const points=[[0,10],[15,10],[16,9.49],[17,9.53],[18,9.53],[19,9.55],
   [20,9.56],[21,9.49],[22,9.53],[23,9.56]];
 const query=(mode,second,entries=points)=>{
   const line={base:10,open:10,up:11,down:9,frames3:[]};
   let tape;
   if(mode==='archive')tape={day,stocks:{[stock.code]:entries.map(([at,p])=>[34200+at,p])}};
   else if(mode==='detail')line.recentEdges=entries.map(([at,p])=>[Three.hms(34200+at),p]);
   else{
     for(const [at,p] of entries)if(at%3===0)line.frames3[at/3]=p;
     line.extra3=entries.filter(([at])=>at%3!==0).map(([at,p])=>[Three.hms(34200+at),p])
   }
   const asof=Three.hms(34200+second),s={day,stamp:asof.slice(0,5),asof,up:[],down:[],yest:[],lines:{[stock.code]:line}};
   const plans=new Map([[stock.code,stock]]),m=Three.compile(s,false,false,tape,[{title:'组一',stocks:[stock]}],[stock]);
   const cycle=Cycle.compile(m,s,Relay.compile(m,Three,plans),Three,m.end);
   const book=Guard.compile(m,s,plans,cycle,PlanRisk.compile(m,Three,[stock],cycle));
   return Guard.at(book,m.end,null,s.lines)[0].causes.find(x=>x.id==='deep')
 };
 for(const mode of ['snapshot','detail','archive']){
   assert(!query(mode,15),mode+' never reads a future dip');
   for(const second of [16,17,18,19]){
     const alarm=query(mode,second);
     assert(alarm,mode+' retains the risk at '+second);
     assert.equal(alarm.since,'09:30:16');
     assert(!alarm.unknown)
   }
   assert(!query(mode,20),mode+' clears after a verified recovery above -4.5%');
   for(const second of [21,22])assert.equal(query(mode,second).since,'09:30:21');
   assert(!query(mode,23),mode+' clears a second same-cell recovery');
   assert(query(mode,17,[[0,10],[16,9.49],[16,9.8],[17,9.53]]),mode+' conflicting same-second prices cannot prove recovery')
 }
}
{
 // A full change tape can lack the first afternoon print. The open
 // warning survives, but the last verified time stays in the morning.
 const code=stock.code,asof='13:00:03';
 const s={day,asof,stamp:'13:00',up:[],down:[],yest:[],lines:{[code]:{base:10,down:9}}};
 const tape={day,stocks:{[code]:[[41397,9.4],[46803,9.6]]}};
 const plans=new Map([[code,stock]]),m=Three.compile(s,false,false,tape,[{title:'组一',stocks:[stock]}],[stock]);
 const cycle=Cycle.compile(m,s,Relay.compile(m,Three,plans),Three,m.end);
 const book=Guard.compile(m,s,plans,cycle,PlanRisk.compile(m,Three,[stock],cycle));
 const at=i=>Guard.at(book,Three.mid+i,null,s.lines)[0];
 assert.equal(at(0).causes.find(c=>c.id==='deep').since,'11:29:57');
 assert(at(1).quoteMissing&&at(1).causes.find(c=>c.id==='deep')?.unknown,'waiting for first afternoon trade');
 assert.equal(at(1).lastQuote,'11:30:00');
 assert(!at(2).quoteMissing&&!at(2).causes.some(c=>c.id==='deep'));
 assert.equal(at(2).lastQuote,'13:00:03')
}
{
 // No seconds observed from 09:30:06 through 09:31:00. A minute-only
 // recovery must not rewrite the clock or silently clear a holding risk.
 for(const [initial,loss,minute,id] of [[10,9.4,9.6,'deep'],[11,10.8,11,'broken']]){
   const line={base:10,up:11,down:9,p:[initial,minute],frames3:[initial,loss]};
   line.frames3[21]=minute;
   const s={day,stamp:'09:31',asof:'09:31:03',up:[],down:[],yest:[],lines:{[stock.code]:line}};
   const plans=new Map([[stock.code,stock]]),m=Three.compile(s,false,false,null,[{title:'组一',stocks:[stock]}],[stock]);
   const cycle=Cycle.compile(m,s,Relay.compile(m,Three,plans),Three,m.end);
   const book=Guard.compile(m,s,plans,cycle,PlanRisk.compile(m,Three,[stock],cycle));
   const at=i=>Guard.at(book,i,null,s.lines)[0];
   const alarm=i=>at(i).causes.find(x=>x.id===id);
   assert(alarm(1)&&alarm(2).unknown&&alarm(19).unknown);
   assert(alarm(20).unknown&&at(20).missing);
   assert.equal(at(20).lastQuote,'09:30:03');
   assert.equal(alarm(20).since,'09:30:03');
   assert(!alarm(21));
   assert.equal(at(21).lastQuote,'09:31:03')
 }
}
function build(lines,stocks=[lead,other],plans=[stock]){
 const titles=[{title:'组一',stocks}],roster=new Map(plans.map(p=>[p.code,p]));
 const s={day,prevDay:'2026-12-21',stamp:'09:33',up:[],down:[],yest:[],lines:{}};
 for(const [code,raw] of Object.entries(lines))s.lines[code]={base:10,up:11,down:9,frames3:Array.from({length:61},(_,i)=>raw(i))};
 const m=Three.compile(s,false,false,null,titles,plans),flows=Relay.compile(m,Three,roster);
 const cycle=Cycle.compile(m,s,flows,Three,m.end),risks=PlanRisk.compile(m,Three,plans,cycle);
 const book=Guard.compile(m,s,roster,cycle,risks);
 return {risk:risks.get(stock.code),book,at:i=>Guard.at(book,i,null,s.lines)[0]}
}
{
 const {at,risk}=build({600003:i=>i===1?9:i<25?null:9.2});
 assert.equal(at(0).rank,0);
 assert.equal(at(1).rank,4);
 assert.equal(risk.states[22],null);
 assert.equal(risk.pending[22].severity,3);
 assert(at(22).missing&&at(22).causes[0].unknown);
 assert.equal(at(22).causes[0].since,'09:30:03');
 assert.equal(at(44).rank,4);
 assert.equal(at(45).causes[0].id,'deep','a repaired floor can still be deep');
}
{
 const {at}=build({600003:i=>i<1?10:i<5?9.50:i<7?9.55:i<9?9.56:i===9||i>13?11:10.8});
 assert.equal(at(1).causes[0].id,'deep');
 assert.equal(at(6).rank,2);assert.equal(at(7).rank,0);
 assert.equal(at(9).rank,0);assert.equal(at(10).causes[0].id,'broken');
 assert.equal(at(13).causes[0].since,'09:30:30');assert.equal(at(14).rank,0);
}
{
 const lines={600001:i=>i===0?10:9.4,600002:i=>i===0||i>=30?10:i===1?9:null,600003:()=>10.5};
 const {at}=build(lines,[{...lead,role:'后排',core:true},other]);
 assert.equal(at(1).rank,3);assert(at(20).causes.some(x=>x.unknown));
 assert.equal(at(20).price.toFixed(1),'5.0','positive stock does not hide a theme warning');
 assert(!at(30).causes.some(x=>x.id.startsWith('plan/')));
 const manual=build(lines,[{...lead,core:false},other]);
 assert.equal(manual.at(1).rank,0,'manual follow overrides a core role');
 const inactive=build(lines,[{...lead,role:'旧核心'},other]);
 assert.equal(inactive.at(1).rank,0)
}
{
 const b={code:'600004',name:'另一后排',core:false},a={...stock,otherTheme:'组二'};
 const s={day,prevDay:'2026-12-21',stamp:'09:31',up:[],down:[],yest:[],lines:{}};
 for(const [code,fn] of Object.entries({600001:i=>9.4,600002:i=>i>=1&&i<10?9:10,
   600003:i=>i===3?9:10.5,600004:i=>i<2||i>16?10:i<4?9:null})){
   s.lines[code]={base:10,up:11,down:9,frames3:Array.from({length:21},(_,i)=>fn(i))}
 }
 const titles=[{title:'组一',stocks:[lead,other]},{title:'组二',stocks:[lead,b]}];
 const plans=new Map([[a.code,a]]),m=Three.compile(s,false,false,null,titles,[a]);
 const cycle=Cycle.compile(m,s,Relay.compile(m,Three,plans),Three,m.end);
 const book=Guard.compile(m,s,plans,cycle,PlanRisk.compile(m,Three,[a],cycle));
 const at=i=>Guard.at(book,i,null,s.lines)[0],themes=i=>at(i).causes.filter(x=>x.area);
 assert.equal(at(3).causes[0].id,'floor');
 assert.deepEqual(themes(3).map(x=>x.area),['组一','组二']);
 assert.equal(themes(12).length,1);
 assert.equal(themes(12)[0].area,'组二');assert(themes(12)[0].unknown);
 assert.equal(themes(12)[0].since,'09:30:06');
 assert.equal(themes(17).length,0);
}
{
 const {at}=build({600001:i=>i<4||i>20?10:null,600002:()=>10,600003:()=>10});
 assert.equal(at(10).rank,0);
 assert(at(10).missing&&!at(10).quoteMissing);
 assert.match(at(10).checks[0],/核心报价待核/);
 assert(!at(21).missing);
}
{
 const plans=[{...lead,theme:'组一'},stock];
 const {book}=build({600001:()=>9.4,600003:()=>9.4},[lead,other],plans);
 const list=Guard.at(book,60,clock('09:33:16'),{600001:{time:'09:33:16'},600003:{time:'09:33:00'}});
 assert.equal(list[0].plan.code,stock.code);
 assert(list[0].stale&&!list[1].stale);
 const tick={time:'09:33:00',price:9.4},lines={600003:{tick,time:tick.time,confirmedPrint:{source:tick,time:'09:33:12',price:9.3}}};
 const live=t=>Guard.at(book,60,clock(t),lines).find(r=>r.held);
 assert.equal(live('09:33:16').time,'09:33:12');
 assert(!live('09:33:16').stale&&!live('09:33:16').overdue);
 assert(live('09:33:17').overdue&&live('09:33:17').quoteMissing&&!live('09:33:17').stale);
 assert.equal(live('09:33:17').causes[0].id,'deep');
 const pending=new Map([[stock.code,{time:tick.time,age:Infinity,overdue:false,delayed:false}]]);
 const afternoon=Guard.at(book,60,clock('13:05:00'),lines,null,pending).find(r=>r.held);
 assert(afternoon.quoteMissing&&afternoon.missing&&!afternoon.stale&&!afternoon.overdue);
 assert(!Guard.at(book,60,null,{})[0].stale)
}
{
 // Freeze membership at the 12/21 review, never today's online roster.
 const review=require('./review-seed.json');
 const {session:s,tape}=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(path.join(__dirname,'../history/2026-12-22.json.gz'))));
 const groups=review.groups.map(g=>({...g,stocks:g.stocks.filter(p=>!/^(30|68)/.test(p.code))}));
 const plans=new Map(review.plans.map(p=>[p.code,p])),m=Three.compile(s,false,false,tape,groups,review.plans);
 const cycle=Cycle.compile(m,s,Relay.compile(m,Three,plans),Three,m.end);
 const book=Guard.compile(m,s,plans,cycle,PlanRisk.compile(m,Three,review.plans,cycle));
 const check=time=>Guard.at(book,Three.index(time),null,s.lines).find(r=>r.plan.code==='002583').causes;
 assert.deepEqual(check('09:35:00').map(x=>x.area).sort(),['网络安全','量子科技']);
 const later=check('09:45:00');
 assert(!later.some(x=>x.area==='网络安全'));
 assert(later.some(x=>x.area==='量子科技'&&x.label==='仓位＜2成'));
 assert(later.some(x=>x.id==='broken'))
}
console.log('Persistent plan guard, isolated freshness, role overrides, multi-theme replay and recovery passed.');
