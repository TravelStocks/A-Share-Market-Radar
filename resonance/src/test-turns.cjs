// Intracell leader and follower observations. Every fixture is exercised
// both as a partial live feed and as a complete change tape.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {Three,Relay,ThemeRisk,Velocity,RiskLink}=new Function(['model','relay','theme-risk','velocity','risk-link']
 .map(f=>fs.readFileSync(__dirname+'/'+f+'.js','utf8')).join('\n')+';return {Three,Relay,ThemeRisk,Velocity,RiskLink}')();
const title='甲',stocks=[0,1,2].map(i=>({name:'样本'+i,code:String(600000+i),core:i===0}));
const day='2026-12-25',h=t=>Three.hms(34200+t);
function run(path,source,end=48){
 const lines={},tape={day,stocks:{}};
 for(const [j,r] of stocks.entries()){
   const l=lines[r.code]={base:10,open:10,frames3:[],extra3:[],recentEdges:[]},changes=tape.stocks[r.code]=[];
   let p=10;
   for(let t=0;t<=end;t++){
     const v=path[j]?.[t];
     if(t===0||v!=null&&p!==v)changes.push([34200+t,v??p]);
     p=v??p;
     if(t%3===0)l.frames3[t/3]=p;
     else if(v!=null)l[source==='jitter'?'extra3':'recentEdges'].push([h(t),p])
   }
 }
 const s={day,lines,asof:h(end),stamp:'09:30',up:[],down:[],yest:[]};
 const m=Three.compile(s,false,false,source==='tape'?tape:null,[{title,stocks}]),plans=new Map();
 const flows=Relay.compile(m,Three,plans),theme=ThemeRisk.compile(m,flows);
 const held={code:'600010',name:'持仓',planLabel:'持仓处理计划'};
 const linked=RiskLink.scan(m,flows,{native:{state:()=>({level:0,checks:[]})}},theme,new Map([[held.code,held]]),new Map([[held.code,{themes:[title]}]]));
 const v=Velocity.scan(m.byCode.get(stocks[0].code),lines[stocks[0].code],Three,m.end,m.latest);
 return {leads:flows.events.map(e=>[e.kind,e.time]),speed:v.events.map(e=>[e.kind,e.time]),
   risks:theme.events.map(e=>[e.kind,e.time]),active:t=>theme.groups.get(title).states[t/3]?.some(x=>x.kind==='退潮加速')||false,
   spread:t=>flows.groups.get(title).states[t/3]?.spread||false,linked}
}
for(const source of ['live','jitter','tape']){
 const path=[{16:9.8,17:10}];
 for(const end of [16,17,18,48]){
   const x=run(path,source,end);
   assert.deepEqual(x.speed,[['快速下杀',h(16)]],source+' velocity '+end);
   assert.deepEqual(x.leads,[['核心急跌',h(16)]],source+' leader '+end)
 }
 const rise=run([{16:10.2,17:10}],source);
 assert.deepEqual(rise.speed,[['快速拉升',h(16)]]);
 assert.deepEqual(rise.leads,[['核心急涨',h(16)]]);
 for(const dir of [-1,1]){
   const lead=dir<0?'核心急跌':'核心急涨',spread=dir<0?'跟跌扩散':'跟涨扩散';
   const price=10+.1*dir,half=10+.01*dir,f=10+.06*dir;
   const interrupted=run([{15:price,16:half,17:price},{18:f},{18:f}],source);
   assert.deepEqual(interrupted.leads,[[lead,h(15)]]);
   assert(!interrupted.risks.length,'do not inherit a broken impulse');
   const lag=run([{16:price},{17:f},{18:f}],source);
   assert.deepEqual(lag.leads,[[lead,h(16)],[spread,h(18)]]);
   const brief=run([{15:price},{16:f,17:10},{16:f,17:10}],source);
   assert.deepEqual(brief.leads,[[lead,h(15)],[spread,h(16)]]);
   assert(!brief.spread(18));
   if(dir<0){
     assert.deepEqual(brief.risks,[['退潮加速',h(16)]]);
     assert.deepEqual(brief.linked.events.map(e=>e.time),[h(16)])
   }
   const staggered=run([{15:price},{16:f,17:10},{17:f,18:10}],source);
   assert.deepEqual(staggered.leads,[[lead,h(15)]]);
   assert(!staggered.risks.length);
   const sync=run([{16:price},{16:f},{18:f}],source);
   assert.deepEqual(sync.leads,[[lead,h(16)]],'already moving at the same second')
 }
 const reset=run([{15:9.90,18:10,29:9.90,30:10},...Array(2).fill({15:9.94,18:10,29:9.94,30:10})],source);
 assert(reset.active(33)&&reset.active(42)&&!reset.active(45),'15 seconds must restart');
 const reverse=run([{16:9.80,18:9.94},{18:9.94},{18:9.94}],source);
 assert(!reverse.risks.length,'do not calculate the half threshold from the later price')
 const active=(test,t)=>test.linked.groups.get(title).states[t/3]?.some(x=>x.kind==='核心急跌')||false;
 assert(active(reverse,30)&&!active(reverse,33),'half of 10 to 9.80 was recovered at second 18');
 const notBack=run([{16:9.80,18:9.65,21:9.80}],source);
 assert(active(notBack,48),'do not lower the recovery line after another fall');
 const twice=run([{16:9.80,17:9.94,29:9.85,30:9.93}],source);
 assert(active(twice,42)&&!active(twice,45),'intervening low resets the recovery hold')
}
console.log('Verified trigger seconds, reversals, brief simultaneous moves and continuous repair across three data sources.');
