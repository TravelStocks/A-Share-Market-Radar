// Real WebAudio samples are measured before a muted output. No network or speaker output.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'../index.html'));
const base='https://radar.test/resonance/';
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(6000);
  await p.clock.setFixedTime(new Date('2026-12-22T02:00:01Z'));
  await p.route('**/*',r=>r.request().url()===base?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort());
  await p.addInitScript(()=>{
   const raw=AudioNode.prototype.connect,analysers=new Map();
   window.audioProbe={peak:0,connections:0};
   AudioNode.prototype.connect=function(destination,...rest){
    if(destination===this.context.destination){
     let a=analysers.get(this.context);
     if(!a){
      a=this.context.createAnalyser();a.fftSize=2048;
      const mute=this.context.createGain();mute.gain.value=0;
      raw.call(a,mute);raw.call(mute,destination);analysers.set(this.context,a);
     }
     window.audioProbe.connections++;return raw.call(this,a,...rest)
    }
    return raw.call(this,destination,...rest)
   };
   setInterval(()=>{
    for(const a of analysers.values()){
     const data=new Float32Array(a.fftSize);a.getFloatTimeDomainData(data);
     for(const value of data)window.audioProbe.peak=Math.max(window.audioProbe.peak,Math.abs(value))
    }
   },8);
   const day='2026-12-22',time=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
   window.prices={};
   const feeds={pools:async()=>({day,stamp:time().slice(0,5),up:[],down:[]}),
    yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3,tags:['量子科技']}]}),
    quotes:async codes=>Object.fromEntries(codes.map(c=>[c,{price:prices[c]??10,prev:10,open:10,up:11,down:9,time:time(),high:prices[c]||10,low:prices[c]||10}])),
    minute:async code=>({code,day,prev:10,points:[['09:30',10],['09:55',10],['09:56',10],['10:00',10]]})};
   Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
  });
  const $=s=>p.locator(s),click=s=>$(s).click();
  const clear=async()=>{await p.waitForTimeout(1700);await p.evaluate(()=>audioProbe.peak=0)};
  const audible=async action=>{await clear();await action();await p.waitForFunction(()=>audioProbe.peak>.001);return p.evaluate(()=>audioProbe.peak)};
  const silent=async action=>{await clear();await action();await p.waitForTimeout(1200);assert((await p.evaluate(()=>audioProbe.peak))<.0001)};
  const fresh=async prices=>{
   await p.clock.setFixedTime(new Date('2026-12-22T02:00:21Z'));
   await p.evaluate(x=>window.prices=x,prices);await click('#refresh')
  };
  await p.goto(base);await p.waitForTimeout(1800);
  assert.equal(await $('#sound').getAttribute('aria-pressed'),'false');
  console.log('enable peak',await audible(()=>click('#sound')));
  assert.equal(await $('#sound').getAttribute('aria-pressed'),'true');
  assert.equal(await $('#testSound').isDisabled(),false);
  console.log('preview peak',await audible(()=>click('#testSound')));
  console.log('live peak',await audible(()=>fresh({'002583':9})));
  await $('#events [data-kind="跌停"][data-stock="002583"]').first().waitFor();
  console.log('history peak',await audible(()=>$('#events [data-kind="跌停"][data-stock="002583"]').first().click()));
  console.log('plan peak',await audible(()=>click('[data-plan-alert="002583"]')));
  await click('#prevSlot');
  console.log('automatic replay peak',await audible(()=>click('#play')));
  await click('#sound');assert.equal(await $('#sound').getAttribute('aria-pressed'),'false');
  await silent(()=>click('[data-plan-alert="002583"]'));
  await audible(()=>click('#sound'));
  await p.reload();await p.waitForTimeout(1500);
  assert.match(await $('#sound').innerText(),/声音开|恢复声音/,'enabled preference survives reload');
  if(await $('#sound').getAttribute('aria-pressed')!=='true')await audible(()=>click('#sound'));
  await audible(()=>click('#testSound'));
  await click('#sound');await p.reload();await p.waitForTimeout(1200);
  assert.equal(await $('#sound').getAttribute('aria-pressed'),'false','disabled preference survives reload');
  await p.evaluate(()=>{
   Object.defineProperty(AudioContext.prototype,'state',{configurable:true,get:()=> 'suspended'});
   AudioContext.prototype.resume=()=>Promise.reject(new Error('blocked by test'))
  });
  await click('#sound');await p.waitForTimeout(400);
  assert.equal(await $('#sound').getAttribute('aria-pressed'),'false','resume failure must not claim sound is on');
  assert.deepEqual(errors,[]);
  console.log('Real audio output, preview, live/history/plan alerts, mute, persisted state and blocked resume passed.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
