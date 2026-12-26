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
const lead={code:'600001',name:'测试甲',role:'中军'},other={code:'600002',name:'测试乙',role:'后排'};
const stock={code:'600003',name:'持仓',theme:'组一',heldOnly:true,planLabel:'持仓处理计划'};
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
 assert(!Guard.at(book,60,null,{})[0].stale)
}
console.log('Persistent plan guard, isolated freshness, role overrides, threshold recovery, reseal and replay passed.');
