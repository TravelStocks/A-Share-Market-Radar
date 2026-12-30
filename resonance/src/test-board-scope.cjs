// Freeze the review basket. Market evidence must change discipline only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {Three,BoardScope,Cycle,Relay}=new Function(['model','relay','cycle'].map(n=>
 fs.readFileSync(path.join(__dirname,n+'.js'),'utf8')).join('\n')+';return {Three,BoardScope,Cycle,Relay}')();
const day='2026-12-30',prevDay='2026-12-29',title='量子与网络安全';
const stocks=['核心甲','后排乙','后排丙'].map((name,i)=>({code:'60000'+i,name,core:i===0}));
const outside={source:'短线侠',poolDay:day,first:'09:45:07',name:'同题材丁',code:'600004',plate:'网络安全',tags:['网络安全'],boards:1,sealed:true};
const other={...outside,code:'600005',plate:'机器人',tags:['网络安全设备']};
const yest=[{code:'600006',boards:1,name:'昨日封板'}];
const session={day,prevDay,yest,up:[other,outside],down:[],stamp:'09:46',asof:'09:46:00'};
function run({up=session.up,stage='',times=()=>10,hide=[]}={}){
 const lines={};
 for(const [n,stock] of stocks.entries()){
   const frames3=[];
   for(let i=Three.index('09:44:00');i<=Three.index(session.asof);i++)frames3[i]=times(n,Three.times[i]);
   lines[stock.code]={frames3,up:11,down:9,base:10,highFrom:'09:44:00'}
 }
 const s={...session,up,lines};
 const market=Three.compile(s,false,false,null,[{title,stocks}]);
 const flows=Relay.compile(market,Three,new Map());
 const scan=Cycle.compile(market,s,flows,Three,market.end,{read:()=>({stage}),excluded:()=>hide});
 return {market,state:t=>scan.state(title,Three.index(t,true)),events:scan.events}
}
for(const row of [other,{...outside,poolDay:prevDay},{...outside,code:'600006'}, {...outside,boards:2},
  {...outside,first:'12:31:00'},{...outside,first:''},{...outside,code:'300100'},{...outside,code:'688100'},
  {...outside,source:'东方财富',industryOnly:true},{...outside,code:stocks[2].code}]){
 assert.equal(BoardScope.external(title,stocks,{...session,up:[row]}).length,0,JSON.stringify(row))
}
assert.equal(BoardScope.external(title,stocks,{...session,up:[outside,{...outside,first:'10:30:00'}]}).length,1);
assert.equal(BoardScope.external(title,stocks,{...session,up:[{...outside,boards:0,sealed:false}]}).length,1);
assert.equal(BoardScope.external(title,stocks,{...session,yest:[],up:[{...outside,boards:0,sealed:false}]}).length,0);
assert.equal(BoardScope.external(title,stocks,{...session,up:[{...outside,plate:'量子科技',tags:[]}]}).length,1);
assert(!BoardScope.match('机器人',{tags:['机器人零部件']}));
const hit=run(),missing=run({up:[]});
assert.equal(hit.state('09:45:00').level,1);
assert.equal(hit.state('09:45:06').outside.length,0);
assert.equal(hit.state('09:45:09').outside.length,1);
assert.equal(hit.state('09:45:09').level,0);
assert.equal(hit.state('09:45:09').relay,false);
assert.equal(hit.state('09:45:09').firsts.length,0);
assert.equal(run({hide:[outside.code]}).state('09:46:00').level,1);
assert.equal(hit.market.byCode.size,3);
assert(!hit.market.memberships.has(outside.code));
const data=market=>Three.stat(market.groups.get(title)[3],market.end);
assert.deepEqual(data(hit.market),data(missing.market));
const early=run({up:[{...outside,first:'09:30:00'}]});
assert(!early.events.some(e=>e.kind==='后排无板'));
const times=(n,t)=>n===0||n===1&&t>='09:45:12'&&t<'09:45:30'?9:10;
const falling=run({times});
assert.equal(falling.state('09:45:00').level,2);
assert.equal(falling.state('09:45:09').level,1);
assert(!falling.state('09:45:09').spread);
assert.equal(falling.state('09:45:12').spread.count,2);
assert.equal(falling.state('09:45:30').spread,null);
assert.deepEqual(falling.events.filter(e=>e.kind==='跌停扩散').map(e=>e.time),['09:45:12']);
assert(!falling.events.some(e=>e.kind==='集体退潮'));
for(const stage of ['range','fall'])assert(run({times,stage}).state('09:46:00').lock);
assert(!run({times:(n,t)=>n===0?(t<'09:45:12'?9:10):n===1&&t>='09:45:12'?9:10}).events.some(e=>e.kind==='跌停扩散'));
console.log('External first boards, cursor isolation, averages, stale evidence, excluded names and simultaneous floor risks passed.');
