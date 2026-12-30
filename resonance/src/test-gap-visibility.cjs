// Test the built app with an independent view of the risk banner.
// All responses are local. A complete, stale quote is not a new trade.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const large=process.argv.includes('--large');
const codes=['600519','600036','601398','601288','000001','600030','600000','002583','002268','002467'];
const names=['贵州茅台','招商银行','工商银行','农业银行','平安银行','中信证券','浦发银行','海能达','电科网安','二六三'];
if(large){
 codes.splice(-1,0,'000158','002261','600410','000555','002017','002101','000573','002368');
 names.splice(-1,0,'常山北明','拓维信息','华胜天成','神州信息','东信和平','广东鸿图','粤宏远A','太极股份')
}
async function run(b,size){
 const [width,height]=size.split('-')[0].split('x').map(Number);
 const p=await b.newPage({viewport:{width,height}}),errors=[];
 p.setDefaultTimeout(6000);p.on('pageerror',e=>errors.push(e.message));
 const app=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 await p.clock.install({time:new Date('2026-12-22T01:34:40Z')});
 await p.clock.pauseAt(new Date('2026-12-22T01:34:41Z'));
 await p.route('**/*',r=>r.request().url()==='https://radar.test/resonance/'?
    r.fulfill({contentType:'text/html; charset=utf-8',body:app}):r.abort());
 await p.addInitScript(({names,codes})=>{
    const day='2026-12-22',hours=()=>new Date(Date.now()+28800000).toISOString().slice(11,19);
    const split=codes.length===10?4:8,asPlan=stock=>({stock,entryDay:'12/22'});
    localStorage.setItem('a-share-holding-plan-2026-12-21-v1',JSON.stringify(names.slice(0,split).map(asPlan)));
    localStorage.setItem('a-share-operation-plan-2026-12-21-v2',JSON.stringify(names.slice(split,-1).map(asPlan)));
    window.stalled=false;window.level=9.06;window.stamps={};
    const feeds={pools:async()=>({day,stamp:hours().slice(0,5),up:[],down:[]}),
      yesterday:async()=>({day:'2026-12-21',rows:[{code:'002583',name:'海能达',boards:3}]}),
      quotes:async list=>Object.fromEntries(list.map(c=>{
        const selected=codes.includes(c),price=selected?level:10;
        if(!selected||!stalled)stamps[c]=hours();
        return [c,{price,prev:10,open:10,up:11,down:9,high:10,low:Math.min(10,price),time:stamps[c]}]
      })),
      minute:async code=>({day,code,prev:10,points:[['09:30',10],['09:34',10]]})};
    Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
 },{codes,names});
 try{
   await p.goto('https://radar.test/resonance/');
   if(size.endsWith('-drop'))await p.evaluate(()=>window.level=10);
   await p.clock.runFor(7100);
   if(size.endsWith('-drop')){
     await p.evaluate(()=>window.level=9.06);
     await p.clock.runFor(3000)
   }
   await p.evaluate(({codes,names})=>{
     window.stalled=true;
     const times=new Set(codes.map(c=>stamps[c]));
     if(times.size!==1||times.has(undefined))throw Error('quote times '+JSON.stringify(stamps));
     const stamp=stamps[codes[0]],origin=Date.parse('2026-12-22T'+stamp+'+08:00');
     const seen=window.seen={};
     const visible=el=>{
       if(!el?.isConnected||!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false;
       const b=el.getBoundingClientRect(),spot=document.querySelector('#spotlight').getBoundingClientRect();
       if(b.top<0||b.bottom>innerHeight||b.left<0||b.right>innerWidth||b.width<1||b.height<1)return false;
       for(const y of [b.top+3,b.bottom-3])for(const x of [b.left+3,(b.left+b.right)/2,b.right-3]){
         if(!el.contains(document.elementFromPoint(x,y))||x>spot.left&&x<spot.right&&y>spot.top&&y<spot.bottom)return false
       }
       return true
     };
     let previous=new Set();
     function read(){
       const age=Date.now()-origin,frame=new Set(),bar=document.querySelector('#quoteCaution');
       if(visible(bar.querySelector('b')))for(const el of bar.querySelectorAll('[data-gap]')){
         const c=el.dataset.gap;
         if(el.dataset.at!==stamp||!el.innerText.includes(names[codes.indexOf(c)])||!visible(el))continue;
         frame.add(c);if(previous.has(c)&&!seen[c])seen[c]=age
       }
       previous=frame;
       if(age<8050&&Object.keys(seen).length<codes.length)requestAnimationFrame(read)
     }
     requestAnimationFrame(read)
   },{codes,names});
   await p.clock.runFor(5900);
   const bar=p.locator('#quoteCaution');
   const list=await bar.locator('[data-gap]').evaluateAll(a=>a.map(x=>x.dataset.gap));
   const shot=process.env.RADAR_SHOTS;
   if(shot)await p.screenshot({path:path.join(shot,'gap-'+size+'.png')});
   await p.clock.runFor(2350);
   const seen=await p.evaluate(()=>window.seen);
   await bar.evaluate(el=>el.click());await p.clock.runFor(60);
   const report=(await p.locator('#reportContent').innerText()).split('待核提醒上屏')[1]?.split('信号上屏')[0];
   await p.locator('#closeReport').evaluate(el=>el.click());
   await p.evaluate(()=>{window.stalled=false;window.level=10});await p.clock.runFor(3700);
   assert(!await bar.isVisible(),'fresh quote must clear the pending warning');
   await p.evaluate(()=>window.stalled=true);await p.clock.runFor(7800);
   assert(!await bar.isVisible(),'a stale flat price alone is not evidence of a fall');
   assert.deepEqual(errors,[]);
   return {size,list,seen,report}
 }finally{await p.close()}
}
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true}),out=[];
 try{
   const sizes=process.argv.slice(2).find(x=>x!=='--large')||
     (large?'320x568-drop,390x844,568x320-drop,667x375-drop,1366x768':'320x568,390x844,667x375,844x390,1366x768');
   for(const size of sizes.split(',')){
     const x=await run(b,size);out.push(x);
     console.log(size,x.list.length,Object.keys(x.seen).length,Math.max(...Object.values(x.seen)),x.report?.slice(0,43));
     if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'gap-results.json'),JSON.stringify(out,null,2))
   }
   for(const {size,list,seen,report} of out){
     assert.deepEqual([...list].sort(),codes.slice().sort(),size+' roster');
     for(const c of codes)assert(seen[c]>=5000&&seen[c]<=8000,size+' '+c+' '+seen[c]);
     assert(report.includes('10 秒内 '+codes.length+' 条')&&report.includes('超时 0 条 · 未测 0 条'),size)
   }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
