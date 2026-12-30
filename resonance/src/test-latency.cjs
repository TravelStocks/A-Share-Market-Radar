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
   await p.clock.pauseAt(new Date('2026-12-25T01:30:12Z'));
   await p.setContent('<dialog></dialog><div id="fastLine" hidden></div><div id="phaseState"></div>'+
     '<div id="burstLine" hidden><b id="burstCount"></b><div id="burstItems"></div></div>'+
     '<button id="largeAlerts"></button><button id="clearFlash"></button><div id="spotlight">'+
     '<span id="flashCount"></span><div id="flashes"></div></div>');
   await p.addScriptTag({content:src+`
     const $=id=>document.getElementById(id),theme='甲',s={day:'2026-12-25'};
     const historical=null,seek=null,PlanMonitor={guarded:new Map()},Relay={isCore:()=>true};
     window.sounds=[];
     const alertSound={notify(list){sounds.push(...list.map(e=>e.kind))}},icon=()=>'',esc=v=>v||'',toast=()=>{};
     const stocks=['甲一','甲二','甲三','甲四'].map((name,i)=>({code:String(600000+i),name}));
     FastRisk.configure([{title:theme,stocks}],[]);
     window.quote=(i,second,price)=>FastRisk.sample(s,stocks[i].code,
       {time:Three.hms(34200+second),price,prev:10,down:9});
     window.stats=()=>FastRisk.stats();
     window.cards=createSpotlight(FastRisk.mounted);
     window.fire=events=>{FastRisk.announced(events);cards.show(events.map(e=>({...e})))};
   `});
   const stats=()=>p.evaluate(()=>window.stats()),tick=t=>p.clock.runFor(t);
   // A quote over ten seconds old cannot meet the target even if a dialog
   // makes it impossible to measure the actual render time.
   await p.evaluate(()=>{
     document.querySelector('dialog').showModal();
     quote(0,0,10);quote(0,1,9);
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
   assert.deepEqual(r.rows.slice(-4).map(x=>x.via),['摘要','即时','即时','即时']);
   assert.equal(r.met,4);
   assert.match(await p.locator('#burstItems').innerText(),/甲一 跌停/);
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
     fire(['乙','丙','丁','戊','己','庚','辛'].map(theme=>({type:'watch',kind:'题材退潮',theme,name:theme,time:'09:30:10',repairedAt:Date.now()})));
   });
   await tick(80);
   r=await stats();
   assert.equal(r.rows.at(-8).total,null,'pending marker cannot prove a confirmed return');
   assert.equal(r.rows.slice(-7).filter(x=>x.via==='卡片').length,3);
   assert.equal(r.rows.slice(-7).filter(x=>x.via==='摘要').length,4);
   assert(r.rows.slice(-7).every(x=>x.total>0&&x.total<=5000));
   assert.match(await p.locator('#burstItems').innerText(),/辛 题材退潮/);
   assert.equal(await p.locator('#flashes article').count(),3);
   await tick(8100);
   const after=await stats();
   assert.equal(after.missed,3,'hidden before paint, replaced, unconfirmed are not wins');
   assert.equal(after.count,after.met+after.missed+after.unseenLate);
   // Short viewport. A name clipped by a scroll box is not on screen.
   await p.evaluate(()=>{
     cards.clear();
     document.getElementById('burstItems').style.cssText='height:1px;overflow:auto';
     fire(['子','丑','寅','卯'].map(theme=>({type:'watch',kind:'核心急跌',theme,name:theme,time:'09:30:15',repairedAt:Date.now()})));
   });
   await tick(5000);
   assert.equal((await stats()).rows.at(-1).missed,true);
   await tick(1100);
   const late=await stats();
   assert(late.rows.at(-1).total>10000,'preserve time waiting in queue');
   assert.equal(late.latePaint,1);
   assert.equal(late.missed,after.missed,'replace one timeout with its eventual paint, no double count');
   await p.evaluate(()=>{
     cards.clear();
     document.getElementById('largeAlerts').click();
     fire([{type:'watch',theme:'壬',name:'壬',kind:'题材退潮',time:'09:30:21'}]);
   });
   await tick(8100);
   const disabled=await stats();
   assert.equal(disabled.count,late.count,'explicitly disabled alerts remain unmeasured');
   assert.equal(disabled.missing,late.missing+1);
   assert(!await p.locator('#burstLine').isVisible());
   // The phase bar can be outside the viewport. The later full alert
   // must still supply the first confirmed paint, without a second row.
   await p.clock.setSystemTime(new Date('2026-12-25T01:30:30.200Z'));
   await p.evaluate(()=>{
     document.getElementById('largeAlerts').click();
     window.lockEvent={type:'cycle',kind:'周期禁做',theme:'甲',name:'甲',time:'09:30:30',repairedAt:Date.now()};
     FastRisk.announced([{...lockEvent,instantLock:true}])
   });
   await tick(100);
   assert.equal((await stats()).rows.at(-1).total,null,'no visible phase or chip');
   await p.evaluate(()=>fire([lockEvent]));
   await tick(80);
   const locks=(await stats()).rows.filter(r=>r.kind==='周期禁做');
   assert.equal(locks.length,1);
   assert.equal(locks[0].via,'卡片');
   assert(locks[0].total>100&&locks[0].total<2000);
   const safeguards=await p.evaluate(()=>{
     const am={time:'11:30:00',price:9.45,prev:10,down:9,low:9.1};
     const pm={...am,time:'13:00:00',price:9.2,low:9};
     return [FastRisk.detect(undefined,{...am,price:9,low:9}),FastRisk.detect(am,pm),
       FastRisk.detect(am,{...pm,low:9.1})??null]
   });
   assert.deepEqual(safeguards,[{kind:'已在跌停',rank:4,observedOnly:true},
     {kind:'触跌停已撬',rank:4,observedOnly:true},null]);
    // The exchange timestamp and this computer's clock can move apart
    // during a system time correction. A late input cannot turn into a win.
    await p.clock.setSystemTime(new Date('2026-12-25T01:30:40.001Z'));
    await p.evaluate(()=>{quote(0,29,10);quote(0,30,9)});
    const arrived=await stats();
    assert.equal(arrived.rows.at(-1).input,10001);
    await p.clock.setSystemTime(new Date('2026-12-25T01:30:31Z'));
    await tick(80);
    const corrected=await stats();
    assert.equal(corrected.met,arrived.met);
    assert.equal(corrected.count,arrived.count);
    assert(corrected.rows.at(-1).total>=10001&&corrected.rows.at(-1).total<10100);
    await p.evaluate(()=>{quote(0,30,10);quote(0,31,9)});
    await p.clock.setSystemTime(new Date('2026-12-25T01:30:50Z'));
    await tick(80);
    assert((await stats()).rows.at(-1).total<250,'a forward clock correction is not a render stall');
    await p.evaluate(()=>{
      quote(0,48,10);quote(0,49,9);
      window.dispatchEvent(new Event('pagehide'))
    });
    await tick(80);
    const resumed=await stats();
    assert.equal(resumed.rows.at(-1).total,null,'a suspended measurement cannot be credited after resuming');
    assert.equal(resumed.rows.at(-1).missed,undefined);
    // First two names arrive at +180 ms. The final participant's quote
    // is a second older, but arrives at +1250 ms. A repeat, a future
    // tick and a quote outside the group must not move the input time.
    await p.clock.setSystemTime(new Date('2026-12-25T01:31:00.180Z'));
    await p.evaluate(()=>{quote(0,60,10);quote(1,60,10)});
    await tick(1070);
    await p.evaluate(()=>quote(2,59,10));
    await tick(200);
    await p.evaluate(()=>{
      quote(0,60,10);quote(1,61,10);quote(3,60,10);
      const rows=stocks.slice(0,3).map(({code},i)=>({code,bucket:{20:i===2?34259:34260},
        p:{20:10},quality:{20:2}}));
      FastRisk.announced([{kind:'回流启动',theme:'甲',time:'09:31:00'}],null,null,
        {groups:new Map([['甲',{3:rows}]])})
    });
    assert.equal((await stats()).rows.at(-1).input,1250);
    // Restoring a five-, seven- or eight-second ledger may use actual durations, but an
    // old timeout without a paint time does not establish a ten-second miss.
    for(const legacy of [0,7000,8000,10000]){
      const day=legacy===10000?'2026-12-24':legacy===8000?'2026-12-30':legacy===7000?'2026-12-29':'2026-12-28';
      await p.clock.setSystemTime(new Date(day+'T01:31:00Z'));
      const check=await p.evaluate(({day,legacy})=>{
        s.day=day;
        const rows=[5000,5001,7000,7001,8000,8001,9999,10000,10001,null].map(total=>({
          time:'09:30:00',kind:'跌停',input:3000,total,missed:total==null
        }));
        Object.defineProperty(window,'sessionStorage',{configurable:true,value:{
          getItem:()=>JSON.stringify({day,rows,...(legacy?{deadline:legacy}:{})}),setItem(){}
        }});
        quote(0,60,10);
        return stats()
      },{day,legacy});
      assert.deepEqual([check.within5,check.within7,check.within8,check.met,check.count,check.latePaint,check.missed,check.missing],
        legacy===10000?[1,3,5,8,10,1,1,0]:[1,3,5,8,9,1,0,1])
    }
   // A seal visible when opening the dashboard is never a timed hit.
   // A stale first record is followed by a fresh seal or a genuine reopen.
   await p.clock.setSystemTime(new Date('2026-12-31T01:31:10.001Z'));
   await p.evaluate(()=>{s.day='2026-12-31';sounds.length=0;quote(0,65,9);quote(1,60,9);quote(2,60,9)});
   assert.match(await p.locator('#fastLine').innerText(),/迟到报价.*已在跌停.*首触时刻待核/);
   assert.deepEqual(await p.evaluate(()=>sounds),['已在跌停']);
   await p.evaluate(()=>{quote(1,68,9);quote(1,69,9);quote(2,68,9.1);quote(2,69,9.2)});
   assert.deepEqual(await p.evaluate(()=>sounds),['已在跌停','已在跌停']);
   await p.clock.setSystemTime(new Date('2026-12-31T01:31:11Z'));
   await p.evaluate(()=>quote(3,61,9));
   await tick(50);
   assert.deepEqual(await p.evaluate(()=>sounds),['已在跌停','已在跌停','已在跌停']);
   const first=(await stats()).rows.filter(r=>r.kind==='已在跌停');
   assert.deepEqual(first.map(r=>r.input),[5001,2001,10000]);
   assert(first.every(r=>r.observedOnly&&r.total==null));
   // The plan's own price arrived first. A named trigger, the whole
   // group and an independent stock-only event have distinct clocks.
   await p.clock.setSystemTime(new Date('2026-12-31T01:31:12Z'));
   await p.evaluate(()=>quote(0,72,10));await tick(250);
   await p.evaluate(()=>quote(1,72,10));await tick(250);
   await p.evaluate(()=>{
     quote(2,72,10);
     const entry={kind:'退潮预警',time:'09:31:12',theme:'甲',name:'甲一',c:'600000',planLabel:'交易计划'};
     FastRisk.announced([{...entry,groupRetreat:true},{...entry,c:'600002',triggerCode:'600001'},
       {...entry,c:'600001',boardKind:'跌停'}]);
   });
   assert.deepEqual((await stats()).rows.filter(r=>r.time==='09:31:12'&&r.kind==='退潮预警').map(r=>r.input),[500,250,250]);
   // Frozen snapshot, complete page with a transient deep dip. The
   // rebound is labelled with its execution time and does not change
   // the snapshot against which the next quote is checked.
   await p.clock.setSystemTime(new Date('2026-12-31T01:31:30Z'));
   await p.evaluate(()=>{
     sounds.length=0;
     quote(0,84,10);
     const path=[['09:31:25',10.04],['09:31:26',9.44],['09:31:27',10]];
     const offer=(price=10,end=10)=>FastRisk.turn(s,'600000','09:31:24','09:31:27',price,path,Date.now(),end);
     offer(10,9.98);offer(9.96);if(sounds.length)throw Error('bad endpoint');
     offer();offer();
   });
   await tick(60);
   assert.match(await p.locator('#fastLine').innerText(),/09:31:26.*甲一 深水.*补查 9\.44 → 09:31:27 报 10\.00/);
   const turn=(await stats()).rows.filter(r=>r.kind==='深水'&&r.time==='09:31:26');
   assert.equal(turn.length,1);assert(turn[0].verified&&turn[0].total>=4000&&turn[0].total<4200);
   assert.deepEqual(await p.evaluate(()=>sounds),['深水']);
   await p.evaluate(()=>quote(0,86,9));
   assert.match(await p.locator('#fastLine').innerText(),/09:31:26.*甲一 跌停/);
   // An outside scroll container can hide the summary while leaving
   // every DOM rectangle inside the viewport. Opening it later must
   // count from the original quote, once, after two visible frames.
   await p.evaluate(()=>{
     cards.clear();
     const bar=document.getElementById('burstLine');
     bar.style.cssText='height:1px;overflow:hidden';
     document.getElementById('burstItems').style.cssText='';
     fire(['甲组','乙组','丙组','丁组'].map(theme=>({type:'watch',kind:'题材退潮',theme,name:theme,
       time:'09:31:30',repairedAt:Date.now()})));
   });
   await tick(200);
   const clipped=await stats();
   assert.equal(clipped.rows.at(-1).total,null,'clipped by outer scroll container');
   await p.evaluate(()=>document.getElementById('burstLine').style.height='auto');
   await tick(100);
   await p.waitForTimeout(60);
   await tick(100);
   const revealed=await stats();
   assert.equal(revealed.rows.at(-1).via,'摘要');
   assert(revealed.rows.at(-1).total>=200&&revealed.rows.length===clipped.rows.length);
   assert.deepEqual(errors,[]);
   console.log('Occluded, replaced, pending, late, repeated and queued alerts passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
