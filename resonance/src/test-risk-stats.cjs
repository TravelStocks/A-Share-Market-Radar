const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const localStorage={getItem(){return this.value},setItem(k,v){this.value=v}};
const {RiskStats,Three}=vm.runInNewContext(['model.js','risk-stats.js']
  .map(f=>fs.readFileSync(__dirname+'/'+f,'utf8')).join('\n')+'\n;({RiskStats,Three})',{localStorage});
const day='2026-12-25',code='600001',time='09:30:00',kind='快速下杀';
const event={kind,time,c:code};
const at=offset=>Three.hms(34200+offset);
const atSec=(t,price,source='3 秒采样')=>({time:Three.hms(t),price,source});
const market=(raw,history=false,latest='15:00:00')=>({
 latest,byCode:new Map([[code,{name:'测试标的',history,raw}]])
});
const stats=(m,ev=[event],opts={})=>RiskStats.compile(m,ev,{day,...opts});
const near=(x,y)=>assert(Math.abs(x-y)<1e-8,x+' should be '+y);
const changes=[[34200,100],[34203,110],[34235,101],[34261,99],[34381,98],[34501,50]];
const m=Three.compile({day,stamp:'15:00',up:[],down:[],yest:[],lines:{
 [code]:{base:99,open:100,p:[]}
}},false,false,{day,stocks:{[code]:changes}},[{title:'复盘',stocks:[{code,name:'测试标的'}]}]);
const report=stats(m);
assert.equal(report.unique,1);
assert.equal(report.closed,true);
assert.equal(report.windows[0].minutes,1);
near(report.windows[0].avg,100*9/110);
near(report.windows[1].avg,10);
near(report.windows[2].worst,100*12/110);
assert.equal(report.lead.avg,61,'from signal price, not later peak');
assert.equal(report.lead.n,1);
assert.equal(report.lead.hits,1);
assert.equal(report.rows[0].windows[0].seconds,null);
assert.equal(report.rows[0].windows[1].seconds,61);
assert.equal(report.rows[0].price,100);

// Rewind: later alerts and prices must not appear. An unfinished window
// cannot contribute even if its threshold has already been crossed.
const rewound=stats(m,[event,{...event,time:'09:31:20'}],{asof:'09:31:01'});
assert.equal(rewound.total,1);
assert.equal(rewound.windows[0].n,1);
assert.equal(rewound.windows[1].pending,1);
assert.equal(rewound.windows[2].avg,null);
assert.equal(rewound.lead.avg,null);
assert.equal(rewound.lead.n,0);
assert.equal(rewound.rows[0].windows[1].seconds,null);
assert.equal(rewound.closed,false);
assert.equal(stats({...m,latest:'09:31:00'},[event],{asof:'15:00:00'}).asof,'09:31:00');
assert.equal(stats(m,[event,{...event,static:true},{...event,time:'bad'},{...event,day:'2026-12-24'}]).total,1);

const fake={kind:'疑似假修复',focus:code,time,theme:'主题甲'};
const together=stats(m,[{...fake,time:at(59)},fake,{...fake,theme:'主题乙'},event,
  {...fake,time:at(60)},{...fake,time:at(61)}, {kind:'疑似分流',theme:'主题甲',time}],{missing:3});
assert.equal(together.total,7);
assert.equal(together.duplicates,3);
assert.equal(together.repeatKinds[0].count,3);
assert.equal(together.repeatKinds[0].kind,fake.kind);
assert.equal(together.unique,4);
assert.equal(together.unpriced,1);
assert.equal(together.gaps,3);
assert.equal(together.fake.n,2);
assert.equal(together.fake.hits,2);
assert.equal(together.windows[2].n,3);
assert.equal(together.rows[0].name,'测试标的');

// Live samples are sparse observations. One missed 3-second poll is
// tolerated, but a missing stretch, a minute bar or drawn value is not.
const raw=Array.from({length:101},(_,i)=>atSec(34200+3*i,100));
const steady=stats(market(raw));
assert.equal(steady.lead.hits,0);
assert.equal(steady.lead.n,1);
assert.equal(steady.lead.avg,null,'no hit must not count as zero seconds');
assert.equal(steady.windows[2].avg,0);
const one=raw.filter((_,i)=>i!==30);
assert.equal(stats(market(one)).windows[2].n,1);
const hole=one.filter(q=>q.time!==at(93));
hole.push(atSec(34290,90,'分钟价'),atSec(34293,90,'盘中采样'));
const sparse=stats(market(hole));
assert.equal(sparse.windows[0].n,1);
assert.equal(sparse.missing,1);
assert.equal(sparse.windows[2].worst,null);
assert.equal(sparse.lead.n,0);
assert.equal(stats(market(raw.slice(1))).missing,1,'no future baseline');
assert.equal(stats(market(raw.slice(0,99))).missing,1,'last quote stale');
assert.equal(stats(market([])).missing,1);
assert.equal(stats(market(raw),[{...event,c:'600002'}]).missing,1);
const reverse=[...raw].reverse();
assert.equal(stats(market(reverse)).missing,0);
assert.equal(reverse[0].time,'09:35:00','never mutate original input');
const last=raw.map((q,i)=>i===100?{...q,price:99}:q);
assert.equal(stats(market(last)).lead.avg,300,'include exact endpoint');
assert.equal(stats(market(last),[fake]).fake.hits,1);
assert.equal(stats(market(raw),[fake]).fake.hits,0);
const breaks=market([atSec(41100,100),atSec(41400,99),atSec(46806,50),atSec(53940,98)],true);
const edge=stats(breaks,['09:25:00','11:25:00','11:29:00','13:00:00','14:59:00'].map(time=>({...event,time})));
assert.equal(edge.short,3);
assert.equal(edge.windows[0].n,3);
assert.equal(edge.lead.avg,300);
assert.equal(edge.missing,1,'no morning carry at lunch');
assert.equal(edge.rows[0].windows[0].status,'short');
assert.equal(edge.rows[2].windows[1].status,'short');
assert.equal(edge.rows[3].price,null);
assert.equal(edge.rows[4].windows[0].status,'ok');

assert.equal(RiskStats.save(rewound),false);
assert.equal(RiskStats.history().length,0);
assert.equal(RiskStats.save(together),true);
assert.equal(RiskStats.history()[0].lead.avg,61);
assert.equal(RiskStats.save({...together,latency:{met:3,count:2,missing:0}}),false);
assert.equal(RiskStats.save({...together,latency:{met:3,count:4,missing:1}}),true);
assert(!/测试标的|主题甲|600001|rows/.test(localStorage.value),'aggregate only');
assert.equal(RiskStats.save(report),true);
assert.equal(RiskStats.history().length,1);
assert.equal(RiskStats.history()[0].unique,1);
assert.equal(RiskStats.history()[0].latency.met,3);
assert.equal(RiskStats.history()[0].latency.deadline,undefined,'legacy close remains a five-second summary');
const latency={met:4,within5:3,count:5,missing:1,deadline:7000};
assert.equal(RiskStats.save({...together,latency:{...latency,within5:5}}),false);
assert.equal(RiskStats.save({...together,latency:{...latency,deadline:6000}}),false);
assert.equal(RiskStats.save({...together,latency}),true);
assert.deepEqual({...RiskStats.history()[0].latency},latency);
const next={...latency,deadline:8000,within7:3};
for(const within7 of [null,2,5,3.5])assert.equal(RiskStats.save({...together,latency:{...next,within7}}),false);
assert.equal(RiskStats.save({...together,day:'2026-03-01',latency:next}),true);
assert.deepEqual({...RiskStats.history().find(r=>r.day==='2026-03-01').latency},next);
assert.deepEqual({...RiskStats.history().find(r=>r.day===day).latency},latency);
const ten={...next,deadline:10000,within8:4};
for(const within8 of [null,2,5,3.5])assert.equal(RiskStats.save({...together,latency:{...ten,within8}}),false);
assert.equal(RiskStats.save({...together,latency:{...next,within8:4}}),false);
assert.equal(RiskStats.save({...together,day:'2026-03-02',latency:ten}),true);
assert.deepEqual({...RiskStats.history().find(r=>r.day==='2026-03-02').latency},ten);
assert.deepEqual({...RiskStats.history().find(r=>r.day==='2026-03-01').latency},next);
assert.equal(RiskStats.save({...report,day:'2026-02-30'}),false);
for(let i=0;i<62;i++)RiskStats.save({...report,day:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10)});
assert.equal(RiskStats.history().length,60);
assert.equal(RiskStats.history()[0].day,day);
localStorage.value='broken';
assert.equal(RiskStats.history().length,0);
localStorage.setItem=()=>{throw Error('storage denied')};
assert.equal(RiskStats.save(report),false);
console.log('Risk statistics: drawdown, remaining decline, duplicates, replay, gaps and local history passed.');
