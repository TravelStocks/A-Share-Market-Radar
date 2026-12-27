// Follow-up uses exact endpoint evidence and cannot see past the cursor.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {Three,PhaseReview}=new Function(['model','phase-review'].map(name=>
 fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')).join('\n')+';return {Three,PhaseReview}')();
const title='甲',stocks=['000158','002261','600410','002467'].map(code=>({code,name:code}));
const day='2026-12-25',at=t=>Three.hms(34200+t);
const event=(kind,t)=>({kind,theme:title,time:at(t)});
function run(times,events,asof=900){
 const lines={};
 for(const [n,{code}] of stocks.entries()){
   const line=lines[code]={base:10,down:9,up:11,frames3:[],p:[],recentEdges:[]};
   for(const [time,p] of times[n]||[]){
     if(time%3===0)line.frames3[Three.index(at(time))]=p;
     else line.recentEdges.push([at(time),p])
   }
   line.p[1]=10.99;line.p[5]=10.99
 }
 const s={day,asof:'15:00:00',stamp:'15:00',lines,up:[],down:[],yest:[]};
 const m=Three.compile(s,false,false,null,[{title,stocks}]);
 const cycle={groups:new Map([[title,{monitors:stocks.slice(0,3)}]])};
 return PhaseReview.compile(m,cycle,events,at(asof))
}
const phases=[event('回流启动',0),event('强回流',9),event('题材分歧',15),event('题材分歧',15)];
const input=[[[0,10],[60,10.1],[300,10.2],[900,10.4]],[[0,10],[57,10.2],[300,10.1],[900,10]],
 [[0,10],[56,10.4],[300,9.9],[900,9.8]],[[0,10],[60,9.9],[300,10.3]]];
const early=run(input,phases,8);
assert.equal(early.length,1);
assert(!early[0].next);
assert(early[0].windows.every(x=>x.status==='pending'));
const full=run(input,phases);
assert.equal(full.length,3);
const start=full.at(-1);
assert.equal(start.next.seconds,9);
assert.equal(start.windows[0].n,2);
assert.equal(start.windows[0].status,'missing');
assert.equal(start.windows[0].mean,null);
assert.equal(start.stocks[2].changes[0],null,'four-second-old quote or the minute fill cannot complete a group');
assert.equal(start.windows[1].advancing,1);
assert(Math.abs(start.windows[1].mean-2/3)<1e-7);
assert.deepEqual(PhaseReview.summary(full),{n:1,up:1,down:0});
const late=run(stocks.map(()=>[[1,9.5],[3,10],[61,9.6],[63,10.1]]),[event('题材分歧',1)],61)[0];
assert.equal(late.stocks[0].base,9.5);
assert(Math.abs(late.windows[0].mean-100*.1/9.5)<1e-7);
const lunch=run(stocks.map(()=>[[7197,9.8],[12600,10],[12660,10.3]]),
 [event('集体退潮',7197),event('回流启动',12600)],12660);
assert(!lunch[1].next);
assert(lunch[1].windows.every(x=>x.status==='short'));
assert.equal(lunch[0].windows[0].status,'ready');
assert.equal(lunch[0].windows[1].status,'pending');
const closing=run(stocks.map(()=>[[19797,10]]),[event('核心跌停',19797)],19800)[0];
assert(closing.windows.every(x=>x.status==='short'));
console.log('Theme review: partial samples, cursor, exact endpoints, duplicate events, lunch and close passed.');
