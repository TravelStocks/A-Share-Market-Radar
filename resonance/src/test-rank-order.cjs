// Exercise the table's real comparator without starting the quote stream.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
function extract(name){
 const i=src.indexOf('function '+name+'(');assert(i>=0);
 return src.slice(i,src.indexOf('\n}',i)+2)
}
const comparator=new Function('reviewMode','override','direction','tab',`
 const ALL=3,document={querySelector:()=>({})};
 let sort,desc;
 ${['resetTableSort','reviewTier','compareRows'].map(extract).join('\n')}
 resetTableSort();
 if(override){sort=override;desc=direction}
 return compareRows`);
const row=(rankLabel,extra={})=>({rankLabel,code:rankLabel,downNow:false,wasSealed:false,...extra});
const rows=[
 row('后排',{downNow:true,latest:-10,wasSealed:true,height:7,yesterdayHeight:7}),
 row('首板',{latest:10}),row('中位'),row('容量',{planNote:'首板对照'}),row('中军'),
 row('前排'),row('容量核心'),row('旧核心'),row('龙头',{height:1}),
 row('总龙',{planNote:'趋势核心'}),row('补涨龙'),row('核心',{downNow:true,latest:-9.9}),
 row('趋势',{planNote:'趋势核心'}),row('待标注',{height:1}),row('跟随',{planNote:'龙头'})
];
const order=(list,...args)=>[...list].sort(comparator(...args)).map(r=>r.rankLabel);
for(const tab of [0,1,2,3]){
 const sorted=order(rows,true,null,null,tab);
 assert.deepEqual(sorted,['龙头','总龙','补涨龙','核心','容量核心','趋势','前排','中位','容量','中军','旧核心','后排','首板','待标注','跟随']);
}
assert.equal(order(rows,true,'rankLabel',true,3)[0],'后排');
assert.equal(order(rows,true,'latest',true,3)[0],'首板');
assert.equal(order(rows,true,'latest',false,3)[0],'后排');
assert.equal(order(rows,true,'height',true,3)[0],'后排');
const market=[row('普通',{height:9}),row('昨二',{wasSealed:true,yesterdayHeight:2,height:3,todayHeight:3}),
 row('昨三',{wasSealed:true,yesterdayHeight:3,height:3}),row('跌停',{downNow:true})];
assert.deepEqual(order(market,false,null,null,3),['跌停','昨三','昨二','普通']);
const group=require('./review-history.json')['2026-12-29'].groups.find(g=>g.title==='量子与网络安全');
const actual=group.stocks.map(r=>row(r.role,{code:r.code,name:r.name}));
assert.deepEqual(actual.sort(comparator(true,null,null,3)).slice(0,4).map(r=>r.name),['电科网安','天融信','中新赛克','启明星辰']);
console.log('Review role tiers, equal-role floor risk, stable ties, column overrides and market order passed.');
