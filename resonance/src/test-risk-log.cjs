// Exercise the actual log collector, renderer and click handlers. Count
// formatted records, not wall time or browser layout on a shared machine.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'risk-rail.js'),'utf8');
const stocks=20,signals=Array.from({length:240},(_,i)=>({
 i,c:String(600001+i%stocks),kind:'深水',type:'move',name:'样本'+i,change:-5,
 time:new Date((34200+3*i)*1000).toISOString().slice(11,19)
}));
const records=html=>Array.from(html.matchAll(/data-record="(\d+)"/g),m=>+m[1]);
function rig(data,guarded=new Map()){
 const elements={},empty={events:[]};
 const $=id=>elements[id]??={handlers:{},setAttribute(){},querySelector(){return null},
   addEventListener(k,fn){this.handlers[k]=fn},children:[],scrollTop:0};
 let formatted=0,html,jumped,selected;
 const env={localStorage:{getItem:()=>'1',setItem(){}},document:{getElementById:$},$,
   Model:{seconds:t=>t},theme:'测试组',reviewMode:true,historical:{source:'本地'},s:{day:'2026-12-25'},
   cache:{sets:[[]],signals:data,velocity:empty},compiled:{...empty,groups:new Map()},
   FastRisk:empty,HotCore:empty,RiskWatch:{...empty,rail(){},linkedCycles:[]},
   PlanMonitor:{...empty,guarded},cycle:empty,flows:empty,signalStyle:k=>({risk:k==='跌停'?'limit':'drop'}),
   signalValue:e=>{formatted++;return e.change+'%'},sign:()=>'',esc:s=>s,icon:()=>'',deskStamp:()=>'',
   setLog(id,rows){assert.equal(id,'riskList');html=Array.from(rows)},top:data.at(-1).i,
   ALL:3,on:[],jump(i){jumped=i},presentAlerts([e]){selected=e},revealTrace(){}};
 const rail=vm.runInNewContext(source+'\nRiskRail',env);
 rail.draw();
 function toggle(id){
   assert(html.some(r=>r.includes('data-times="'+id+'"')));
   const button={dataset:{times:String(id)},getBoundingClientRect:()=>({top:0})};
   $('riskList').handlers.click({target:{closest:()=>button}})
 }
 function choose(id,expected){
   jumped=selected=undefined;
   rail.select({record:String(id)});
   assert.equal(jumped,expected.i);assert.equal(selected,expected);assert.equal(env.pin,expected.c)
 }
 return {toggle,choose,$,fold:()=>$('riskFold').handlers.click(),channel:channel=>rail.select({channel}),
   move(i){env.top=i;rail.draw()},replace(signals){env.cache={...env.cache,signals};rail.draw()},
   get rows(){return html},get formatted(){return formatted}}
}
function rewind(open){
 const log=rig(signals);
 assert.equal(log.rows.length,stocks);
 assert.equal(log.formatted,stocks);
 if(open)log.toggle(239);
 const start=log.formatted;
 for(let top=238;top>=119;top--){
   log.move(top);
   const heads=log.rows.map(row=>records(row)[0]);
   assert.deepEqual(heads,Array.from({length:stocks},(_,j)=>top-j));
   const latest=heads.find(i=>i%stocks===19),batch=log.rows[heads.indexOf(latest)];
   const ids=Array.from({length:1+Math.floor(latest/stocks)},(_,j)=>latest-j*stocks);
   assert.deepEqual(records(batch),open?ids:[latest]);
   assert(batch.includes('data-times="'+latest+'"'));
   assert(batch.includes('aria-expanded="'+open+'"'));
   assert(batch.includes(ids.length+' 次'));
   assert.equal((batch.match(/class="riskRepeat"/g)||[]).length,open?ids.length-1:0);
   if(open)log.choose(ids[1],signals[ids[1]])
 }
 const work=log.formatted-start;
 log.move(239);
 if(open){
   const corrected=signals.map(e=>e.i===239||e.i===219?{...e,name:'更正'+e.i}:e);
   log.replace(corrected);
   assert(log.rows[0].includes('更正239')&&log.rows[0].includes('更正219'));
   log.choose(219,corrected[219]);
   log.toggle(239);assert.deepEqual(records(log.rows[0]),[239]);
   log.fold();assert.equal(log.rows.length,240);
   assert(!log.rows[20].includes('riskRepeat'),'standalone row cannot reuse detail markup');
   log.fold();assert.deepEqual(records(log.rows[0]),[239])
 }
 return work
}
{
 // Equal-length channels deliberately share record numbers. Opening a
 // group in one must never reveal the old details in another.
 const data=signals.slice(0,6).map((e,i)=>({...e,c:'600001',
   ...[{}, {planLabel:'持仓'}, {hot:true,rank:3}][i%3]}));
 const log=rig(data);
 for(const [i,channel] of ['theme','plan','hot','theme'].entries()){
   log.channel(channel);
   assert.equal(log.rows.length,1);assert.deepEqual(records(log.rows[0]),[1]);
   assert(log.rows[0].includes(data[3+i%3].name));
   log.toggle(1);assert.deepEqual(records(log.rows[0]),[1,0]);log.choose(0,data[i%3])
 }
 log.channel('all');assert.equal(log.rows.length,3);
 log.replace(data.map(e=>({...e,kind:'跌停'})));
 assert.equal(log.rows.length,6,'distinct floor hits stay separate')
}
{
 // One stock, two facts at the same second. A record number is a
 // position in the ordered log and need not equal a chart index.
 const data=signals.slice(0,2).flatMap(e=>['深水','跌停'].map(kind=>({...e,c:'600001',kind})));
 const log=rig(data);
 assert.deepEqual(log.rows.map(records),[[3],[2],[1]]);
 log.toggle(2);assert.deepEqual(records(log.rows[1]),[2,0]);
 log.choose(0,data[0]);log.choose(1,data[1]);
 log.move(0);assert.deepEqual(log.rows.map(records),[[1],[0]]);
 assert(!log.rows.join('').includes('data-times='));
 log.move(1);assert.deepEqual(records(log.rows[1]),[2,0]);
 // A same-size correction can change the grouping key as well as text.
 const revised=data.map((e,i)=>i===0?{...e,c:'600002'}:e);
 log.replace(revised);assert.deepEqual(log.rows.map(records),[[3],[2],[1],[0]]);
 log.choose(0,revised[0])
}
const folded=rewind(false),expanded=rewind(true);
console.log('240 risk records / 120 backward steps, formatted rows',{folded,expanded});
assert(folded<=120&&expanded<=120,'only the newly exposed group head should need formatting');

{
 const held={...signals[0],planLabel:'持仓及交易计划'},other={...signals[1],planLabel:'交易计划'};
 const linked={...signals[2],c:'',planLabel:'关联持仓',kind:'集体退潮'};
 const hot={...signals[3],hot:true};
 const guards=new Map([[held.c,held],[hot.c,{planLabel:'持仓处理计划'}]]);
 const rail=rig([held,other,linked,hot],guards);
 rail.channel('held');
 assert.equal(rail.rows.length,3);
 rail.choose(0,held);rail.choose(2,hot);
 rail.channel('plan');assert.equal(rail.rows.length,3);
 rail.channel('held');guards.clear();rail.move(3);assert.equal(rail.rows.length,4);
}
{
 const rail=rig(signals.slice(0,12)),list=rail.$('riskList'),counter=rail.$('riskCount');
 rail.move(6);assert(counter.disabled);
 list.scrollTop=64;list.handlers.scroll();assert.equal(counter.textContent,'↑ 最新');
 rail.move(10);assert.equal(counter.textContent,'↑ 新 4');
 assert.equal(list.scrollTop,64);
 counter.handlers.click();assert.equal(list.scrollTop,0);assert(counter.disabled);
 assert.equal(counter.textContent,'11 条');
}
