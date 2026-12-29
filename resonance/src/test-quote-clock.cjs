// Do not use a stock's timestamp to estimate its own delivery delay.
// All clocks here are synthetic. Actual feed probes are kept separate.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'model.js'),'utf8');
const base=Date.parse('2026-12-29T09:40:00+08:00');
async function simulate(skew,mode='ok'){
 let elapsed=0,jump=0,reads=0;
 class MockDate extends Date{static now(){return base+elapsed+skew+jump}}
 const context={
   location:{origin:mode==='local'?'null':'https://travelstocks.github.io'},
   document:{hidden:false,addEventListener(){}},Date:MockDate,performance:{now:()=>elapsed},
   AbortController,setInterval(){},clearTimeout(){},
   setTimeout(fn,delay){if(delay===320){elapsed+=delay;queueMicrotask(fn)}},
   async fetch(url,opts){
     assert.match(url,/^history\/index\.json\?clock=\d+-\d+$/);
     assert.equal(opts.method,'HEAD');assert.equal(opts.credentials,'omit');
     assert.equal(opts.mode,'same-origin');assert.equal(opts.cache,'no-store');
     reads++;
     if(mode==='timeout'&&reads===1){elapsed+=1600;throw Object.assign(Error('slow'),{name:'AbortError'})}
     const stamp=base+elapsed+50+(mode==='conflict'&&reads===2?3000:0);
     elapsed+=mode==='slow'?1510:100;
     if(mode==='sync'&&reads===2)jump-=5000;
     const date=new Date(mode==='stuck'?base:stamp).toUTCString();
     const headers=new Headers({Date:mode==='invalid'?'':date,Age:mode==='cached'||mode.startsWith('cdn')?'90':'0'});
     if(mode.startsWith('cdn')){
       const at=mode==='cdnReplay'?base:mode==='cdnOld'?stamp-90000:stamp;
       headers.set('X-Timer','S'+(at/1000).toFixed(6)+',VS0,VE1')
     }
     return {ok:mode!=='denied',status:mode==='denied'?429:200,redirected:mode==='redirect',headers}
   }
 };
 const api=vm.runInNewContext(code+';({QuoteClock,Model})',context);
 api.QuoteClock.start();
 await new Promise(resolve=>setImmediate(resolve));
 const {QuoteClock:clock,Model}=api;
 assert.equal(clock.label().includes('正在'),false);
 assert.equal(MockDate.now(),base+elapsed+skew+jump);
 return {clock,Model,reads,local:MockDate.now(),server:base+elapsed,
   correct(){jump=-skew},expire(){elapsed+=600001}}
}
(async()=>{
 for(const mode of ['ok','timeout','cdn'])for(const skew of [-6600,6600]){
   const r=await simulate(skew,mode);
   assert(r.reads>=3&&r.reads<=5);
   assert.match(r.clock.label(),/网页核时/);
   assert(r.clock.now()>=r.server&&r.clock.now()-r.server<=1250);
   assert.equal(r.clock.now(),r.local+r.clock.shift());
   assert.equal(r.Model.clock().time,new Date(r.clock.now()+28800000).toISOString().slice(11,19));
   r.correct();assert.equal(r.clock.shift(),0,'never apply an old adjustment after a system clock change')
 }
 for(const mode of ['local','conflict','cached','cdnReplay','cdnOld','redirect','invalid','slow','denied','stuck','sync']){
   const r=await simulate(6600,mode);
   assert.equal(r.clock.shift(),0,mode);
   if(mode==='local')assert.equal(r.reads,0);
   if(mode==='denied')assert.equal(r.reads,1)
 }
 for(const skew of [-40000,-1200,0,1200,40000])assert.equal((await simulate(skew)).clock.shift(),0);
 const r=await simulate(6000);
 r.expire();assert.equal(r.clock.shift(),0);
 console.log('Independent clock, conservative offset, cache, drift, sleep and denial checks passed.')
})().catch(e=>{console.error(e);process.exitCode=1});
