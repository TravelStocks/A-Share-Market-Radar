// Run the built HTML on an exchange clock. Only the monitored stock
// uses archived change prices. Delivery gaps and peer quotes are synthetic.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f));
const url='https://radar.test/resonance/',out=process.env.RADAR_SHOTS;
const cases=[
 ['25','000158','常山北明','09:34:51','深水'],
 ['24','002467','二六三','09:31:21','瞬时急杀'],
 ['28','002268','电科网安','09:31:45','瞬时急杀'],
 ['28','600410','华胜天成','13:28:07','深水']
];
const results=[];
async function check(b,[dd,code,name,time,kind],mode){
 const day='2026-12-'+dd,goal=Date.parse(day+'T'+time+'+08:00'),at=(goal+28800000)%86400000/1000;
 const {session:s,tape}=JSON.parse(z.gunzipSync(read('history/'+day+'.json.gz')));
 const {base:prev,up,down}=s.lines[code],data=tape.stocks[code].filter(([t])=>t<=at+9);
 assert.equal(tape.day,day);
 const low=data.find(([t])=>t===at)[1],end=data.find(([t])=>t===at+3)[1];
 assert(low<end);
 const review=s.review;
 assert.equal(review.day,s.prevDay);
 const p=await b.newPage({viewport:{width:1512,height:982}}),errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 try{
   await p.clock.install({time:new Date(goal-22000)});
   await p.clock.pauseAt(new Date(goal-21000));
   // Explicit focus is required for a named case outside the daily top four.
   const entry=url+'?focus='+code;
   await p.route('**/*',r=>r.request().url()===entry?r.fulfill({contentType:'text/html; charset=utf-8',body:read('index.html')}):r.abort());
   await p.addInitScript(({day,goal,at,prev,up,down,review,data,code,mode})=>{
     localStorage.setItem('theme-radar.review.v1',JSON.stringify(review));
     const h=sec=>new Date(sec*1000).toISOString().slice(11,19);
     const now=()=>at+Math.floor((Date.now()-goal)/1000);
     const delay=n=>new Promise(resolve=>setTimeout(resolve,n));
     window.trace=[];
     const feeds={pools:async()=>({day,stamp:h(now()).slice(0,5),up:[],down:[]}),
       yesterday:async()=>({day:review.day,rows:[{code:'600519',name:'贵州茅台',boards:1}]}),
       quotes:async codes=>{
         const n=now(),dt=Date.now()-goal;
         const t=dt>=3000&&mode!=='trades'?n:Math.min(n,at-18);
         const values=data.filter(([sec])=>sec<=t).map(([,v])=>v);
         if(codes.includes(code))trace.push(['quote',dt,t-at]);
         await delay(400);
         return Object.fromEntries(codes.map(c=>[c,c===code?
           {price:values.at(-1),prev,open:values[0],high:Math.max(...values),low:Math.min(...values),up,down,time:h(t)}:
           {price:10,prev:10,open:10,high:10,low:10,down:9,up:11,time:h(n)}]))
       },
       recent:async c=>{
         const dt=Date.now()-goal;
         const points=c===code&&dt>=(mode==='late'?4750:3000)?
           data.filter(([sec])=>sec<=now()&&sec>=at-24).map(([sec,v])=>[h(sec),v]):[];
         if(c===code)trace.push(['page',dt,points.length]);
         await delay(450);
         return {day,code:c,count:points.length,complete:true,points}
       },
       minute:async c=>({code:c,day,prev:c===code?prev:10,points:[]})};
     Object.defineProperty(window,'Feeds',{get:()=>feeds,set:()=>{}})
   },{day,goal,at,prev,up,down,review,data,code,mode});
   await p.goto(entry);
   await p.clock.runFor(20800);
   await p.evaluate(({code,time,goal})=>{
     let consecutive=0;
     function read(){
       const el=document.querySelector('#fastLine [data-stock="'+code+'"]'),box=el?.getBoundingClientRect();
       const visible=box&&box.top>=0&&box.bottom<=innerHeight&&el.innerText.includes(time)&&
          el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
       consecutive=visible?consecutive+1:0;
       if(consecutive>=2){window.confirmed={delay:Date.now()-goal,text:el.innerText};return}
       if(Date.now()-goal<8100)requestAnimationFrame(read)
     }
     requestAnimationFrame(read)
   },{code,time,goal});
   await p.clock.runFor(8600);
   const view=await p.evaluate(()=>({confirmed:window.confirmed,trace,rows:JSON.parse(sessionStorage.getItem('theme-radar.tab-delay.v1')||'{}').rows||[],
     current:document.getElementById('fastLine').innerText}));
   const record={day,code,name,time,kind,mode,low,end,...view,errors};results.push(record);
   if(out){
     fs.writeFileSync(path.join(out,'tail-page.json'),JSON.stringify(results,null,2));
     if(mode==='late'||!view.confirmed)await p.screenshot({path:path.join(out,'tail-'+code+'-'+mode+'.png')})
   }
   console.log(day,name,time,mode,view.confirmed?.delay,view.current.slice(0,88));
   const hits=view.rows.filter(x=>x.time===time&&x.kind===kind);
   const msg=JSON.stringify(record);
   assert.deepEqual(errors,[]);
   assert(view.confirmed?.delay>=3000&&view.confirmed.delay<=8000,msg);
   assert(view.confirmed.text.includes(kind)&&view.confirmed.text.includes(name)&&
     view.confirmed.text.includes(low.toFixed(2))&&view.confirmed.text.includes(end.toFixed(2)),msg);
   assert.equal(hits.length,1,msg);assert(hits[0].verified&&hits[0].total>0&&hits[0].total<=8000,msg);
   assert(!view.rows.some(x=>['强回流','回流启动','周期禁做'].includes(x.kind)),msg)
 }finally{await p.close()}
}
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
   for(const item of cases)for(const mode of ['resume','late','trades'])await check(b,item,mode)
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
