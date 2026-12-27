// Real browser DOM, deterministic clock. Test the exact element that was
// shown, including time queued behind other risk cards.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const src=['model','fast-risk','spotlight'].map(f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8')).join('\n');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
   const p=await browser.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(String(e)));
   await p.clock.install({time:new Date('2026-12-25T01:30:09Z')});
   await p.clock.pauseAt(new Date('2026-12-25T01:30:10Z'));
   await p.setContent('<dialog></dialog><div id="fastLine" hidden></div><div id="phaseState"></div>'+
     '<button id="largeAlerts"></button><button id="clearFlash"></button><div id="spotlight">'+
     '<span id="flashCount"></span><div id="flashes"></div></div>');
   await p.addScriptTag({content:src+`
     const $=id=>document.getElementById(id),theme='甲',s={day:'2026-12-25'};
     const historical=null,seek=null,PlanMonitor={guarded:new Map()},Relay={isCore:()=>true};
     const alertSound={notify(){}},icon=()=>'',esc=v=>v||'';
     const stocks=['甲一','甲二','甲三','甲四'].map((name,i)=>({code:String(600000+i),name}));
     FastRisk.configure([{title:theme,stocks}],[]);
     window.quote=(i,second,price)=>FastRisk.sample(s,stocks[i].code,
       {time:Three.hms(34200+second),price,prev:10,down:9});
     window.stats=()=>FastRisk.stats();
     window.cards=createSpotlight(FastRisk.mounted);
     window.fire=events=>{FastRisk.announced(events);cards.show(events.map(e=>({...e})))};
   `});
   const stats=()=>p.evaluate(()=>window.stats()),tick=t=>p.clock.runFor(t);
   // A six-second-old quote cannot meet the target even if a dialog
   // makes it impossible to measure the actual render time.
   await p.evaluate(()=>{
     document.querySelector('dialog').showModal();
     quote(0,3,10);quote(0,4,9);
   });
   await tick(50);
   let r=await stats();
   assert.deepEqual([r.met,r.count,r.missing,r.lateInput,r.unseenLate,r.p95],[0,1,0,1,1,null]);
   await p.evaluate(()=>{
     document.querySelector('dialog').close();
     quote(0,5,10);quote(0,6,9);
     requestAnimationFrame(()=>document.getElementById('fastLine').hidden=true)
   });
   await tick(60);
   assert.equal((await stats()).rows.at(-1).total,null,'hidden between animation frames');
   await p.evaluate(()=>{
     for(let i=0;i<4;i++){quote(i,7,10);quote(i,8,9)}
   });
   await tick(60);
   r=await stats();
   assert.deepEqual(r.rows.slice(-4).map(x=>x.total!==null),[false,true,true,true]);
   assert.equal(r.met,3);
   await p.evaluate(()=>{
     quote(1,8,10);quote(1,9,9);
     quote(1,9,10);quote(1,10,9);
   });
   await tick(60);
   r=await stats();
   assert.equal(r.rows.at(-2).total,null,'an identical replacement must not count twice');
   assert(r.rows.at(-1).total>0);
   assert.match(await p.locator('#fastLine').innerText(),/09:30:10.*甲二/);
   await p.evaluate(()=>{
     document.getElementById('phaseState').innerHTML='<b>强回流 · 待核</b><time>09:30:10</time>';
     FastRisk.announced([{kind:'强回流',theme:'甲',time:'09:30:10'}]);
     fire(['乙','丙','丁','戊'].map(theme=>({type:'watch',kind:'核心急跌',theme,name:theme,time:'09:30:10',repairedAt:Date.now()})));
   });
   await tick(80);
   r=await stats();
   assert.equal(r.rows.at(-5).total,null,'pending marker cannot prove a confirmed return');
   assert.equal(r.rows.at(-1).total,null);
   assert.equal(await p.locator('#flashes article').count(),3);
   await tick(6100);
   const after=await stats();
   assert.equal(await p.locator('#flashes article').count(),1);
   assert(after.rows.at(-1).total>=6000,'preserve time waiting in queue');
   assert.equal(after.latePaint,1);
   assert.equal(after.count,r.count+1);
   const safeguards=await p.evaluate(()=>{
     const am={time:'11:30:00',price:9.45,prev:10,down:9,low:9.1};
     const pm={...am,time:'13:00:00',price:9.2,low:9};
     return [FastRisk.detect(undefined,{...am,price:9,low:9}),FastRisk.detect(am,pm),
       FastRisk.detect(am,{...pm,low:9.1})??null]
   });
   assert.deepEqual(safeguards,[{kind:'已在跌停',rank:4,observedOnly:true},
     {kind:'触跌停已撬',rank:4,observedOnly:true},null]);
   assert.deepEqual(errors,[]);
   console.log('Occluded, replaced, pending, late, repeated and queued alerts passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
