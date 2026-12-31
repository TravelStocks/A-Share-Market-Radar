// Mini charts may omit intermediate points, never a column's extremes,
// the order of a sudden fall and bounce, or the boundaries of a gap.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'app.js'),'utf8');
const spark=new Function('num',src.slice(src.indexOf('function spark('),src.indexOf('let s,compiled'))+';return spark')(Number.isFinite);
const themeCurve=new Function(src.slice(src.indexOf('function themeCurve('),src.indexOf('function spark('))+';return themeCurve')();
const sample={n:[8,1,1,8,7,8],avg:[4.18,10.02,10.02,4.04,9.97,3.78]};
const members=n=>Array.from({length:n},()=>({first:0}));
const curve=themeCurve(sample,members(8));
assert.deepEqual(curve,[4.18,null,null,4.04,9.97,3.78]);
assert.deepEqual(sample.avg,[4.18,10.02,10.02,4.04,9.97,3.78]);
assert.deepEqual(themeCurve({n:[0,1],avg:[null,9]},members(1)),[null,9]);
assert.deepEqual(themeCurve({n:[4,5],avg:[-1,-3]},members(9)),[null,-3]);
// A genuine one-stock pool remains visible before the other three join.
// After admission, the same one-stock quote must not stand for all four.
assert.deepEqual(themeCurve({n:[1,1,2,3,4],avg:[10,9,8,7,6]},
 [{first:0},{first:1},{first:2},{first:2},{first:9}]),[10,null,null,7,6]);
assert.deepEqual(trace(curve,true).map(p=>p[0]),['M','M','L','L']);
function trace(values,fill=false){
 const svg=spark(values,'#fff',fill,'test');
 assert.equal(svg.includes('linearGradient'),fill&&values.length>1&&values.every(Number.isFinite));
 return [...(svg.split('<path d="').at(-1)||'').matchAll(/([ML])([\d.]+) ([\d.]+)/g)]
   .map(([,k,x,y])=>[k,+x,+y])
}
assert.deepEqual(trace([null,null]),[]);
assert.deepEqual(trace([10]),[['M',0,20]]);
assert.deepEqual(trace(Array(4802).fill(9)),[['M',0,20],['L',100,20]]);
const day=Array.from({length:4802},(_,i)=>10+i%11/100);
for(const fill of [false,true])for(const reversed of [true,false]){
 const v=day.slice();
 v[105]=reversed?9:11;v[106]=reversed?11:9;
 const pts=trace(v,fill);
 assert(pts.length<=4*(fill?240:120));
 assert.equal(pts[0][1],0);assert.equal(pts.at(-1)[1],100);
 assert.deepEqual(pts.filter(p=>[3,37].includes(p[2])).map(p=>p[2]),reversed?[37,3]:[3,37]);
 for(let j=1;j<pts.length;j++)assert(pts[j][1]>pts[j-1][1]);
 v[105]=null;v[107]=null;
 const gaps=trace(v,fill);
 const starts=gaps.filter(p=>p[0]==='M').map(p=>p[1]);
 assert.deepEqual(starts,[0,106,108].map(i=>Math.round(i*10000/4801)/100))
}
console.log('Full-day mini charts preserve intrabucket swings, endpoints and gaps.');

// Reading a shorter prefix in-place must be identical to rendering a
// standalone array. There can be no marker or axis range from the future.
for(const sample of [[1,19],[null,3,null,4,null],[-1,0,0,3,1],[0,NaN,NaN,2,null,4],[null,1,null,NaN,-12]]){
 for(let n=1;n<sample.length;n++)for(const fill of [true,false])
   assert.equal(spark(sample,'#abc',fill,'x',true,n),spark(sample.slice(0,n),'#abc',fill,'x',true))
}
assert.match(spark([3],'#fff',false,'a'),/<circle cx="0" cy="20"/);
assert.equal((spark([1,null,2,null,3],'#fff',false,'a').match(/<circle/g)||[]).length,3);
