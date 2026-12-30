// Replay every nonempty strict subset of the three cores. A mixed
// poll must not certify a stock from an undated or contradictory print.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {exercise}=require('./test-clock-matrix.cjs'),{cases}=require('./benchmark-stream.cjs');
const {codes}=require('./core-prints.cjs');
async function archive(){
 const all=[];
 for(const i of [2,3,4,5,6,1,7,0])for(const background of [false,true])for(let mask=1;mask<7;mask++){
   const ids=i?codes:['002467','002017','000555'];
   const frozen=ids.filter((c,j)=>mask&(1<<j));
   const r=await exercise(cases[i],[0,0,0],'frozen',background,0,1250,null,{frozenCodes:frozen});
   const [e]=r.matches;
   assert(r.matches.length===1&&e.time===r.time&&e.detected>0&&e.detected<=8000,JSON.stringify({mask,background,r}));
   if(i===2||i===3)assert(codes.every(c=>e.leaders.includes(c)));
   if(i===0||i===7)assert.equal(e.focus,ids[0]);
   all.push({mask,frozen,background,...r})
 }
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'mixed.json'),JSON.stringify(all));
 console.log(all.length,'archived mixed polls, worst simulated ms',Math.max(...all.map(x=>x.matches[0].detected)))
}

async function controls(){
 const c='002017';
 for(const background of [false,true])for(const mode of ['empty','old','recovered','conflict','future','broken']){
   const r=await exercise(cases[0],[0,0,0],'frozen',background,0,1250,null,{
     frozenCodes:[c],trades(code,page){
       if(code!==c)return page;
       const edge='0/09:32:00/17.99';
       if(mode==='broken')return [edge,'broken'];
       if(mode==='old')return ['0/09:31:57/17.95'];
       if(mode==='recovered')return ['1/09:32:03/19.20',edge];
       if(mode==='conflict')return ['1/09:32:00/18.80',edge];
       if(mode==='future')return ['1/09:32:39/17.94',edge];
       return []
     }
   });
   assert(r.probes.some(([code])=>code===c),mode);
   assert.equal(r.matches.length,0,mode+' '+JSON.stringify(r.matches))
 }
}
const {rig,watchRig}=require('./test-priority-stream.cjs');
const h=n=>'09:30:'+String(n).padStart(2,'0');
async function sample(mode,frozen,n=3){
 const rows=Array.from({length:n},(_,i)=>({code:String(600001+i),core:true,name:'样本'+i}));
 const stocks=rows.slice(-3),groups=[{title:'甲',stocks}],ids=stocks.map(r=>r.code);
 const {RiskWatch,run}=watchRig(),seen=[],states=[],turns=[];
 const p=t=>t<15?9.8:10.15;
 const stamp=(t,c)=>frozen&&(ids.indexOf(c)===2||mode==='restart'&&ids.indexOf(c)===0&&t<24000)?Math.min(frozen*1000,t):t;
 const x=rig({rows,offset:-1800000,wait:90000,
   delay:()=>1250,stamp,price:(t,c)=>p(stamp(t,c)/1000),
   low:(t,c)=>['low','restart'].includes(mode)&&t>=24000&&c===ids[0]?9.4:9.8,
   high:(t,c)=>mode==='new-high'&&t>=24000&&c===ids[0]?10.7:p(stamp(t,c)/1000),
   onTurn(s,c,from,to,price,path){turns.push([c,from,to,path])},
   onPaint(s,stream,at){
     for(const e of run(s,stream,groups))seen.push([e.kind,e.time,at]);
     states.push([at,RiskWatch.phase('甲',Math.round((at-1500)/3000))?.kind]);
     stream.guard(s.day,new Map(),ids,[stocks])
   }});
 await x.until(1500);
 x.feeds.recent=async(c,day)=>{
   const i=ids.indexOf(c);
   const poll=x.calls.filter(k=>k.codes.includes(c)).at(-1).at/1000;
   const points=[];
   for(let t=0;t<=poll;t+=3){
     if(i===0&&poll>=24){
       if(mode==='revised'&&t===18){points.push([h(t),9.81]);continue}
       if(['floor','late'].includes(mode)&&t===21)points.push([h(20),mode==='floor'?9:9.87]);
       if(mode==='dip'&&t===24)points.push([h(23),9.87]);
       if(mode==='missing'&&t===24)continue;
     }
     points.push([h(t),p(t)])
   }
   await x.sleep(i===0?1000:450);
   return {day,code:c,count:points.length,points,complete:!(mode==='broken'&&i===0&&poll>=24)}
 };
 await x.until(32900);
 const info=JSON.stringify({mode,frozen,n,seen,turns});
 assert.deepEqual(x.exceptions,[]);
 const live=mode==='ok'||mode==='missing'&&!frozen;
 const strong=seen.filter(([kind])=>kind==='强回流');
 assert.equal(strong.length,Number(live),info);
 if(live){
   assert.equal(strong[0][1],h(24));
   assert(strong[0][2]>=26250&&strong[0][2]<32000,info)
 }else assert(!states.some(([,kind])=>kind==='强回流'),info);
 assert.equal(x.recovered.length,mode==='floor'?1:0,info);
 if(mode==='floor')assert.equal(x.recovered[0].time,h(20));
 if(mode==='late'||mode==='dip')assert(turns.some(([c,,,path])=>c===ids[0]&&path.some(([t])=>t===h(mode==='dip'?23:20))),info);
 x.stream.stop()
}

(async()=>{
 for(const m of ['ok','floor','late','dip','revised','restart','low','new-high','missing','broken'])
   for(const f of [0,12])for(const n of [3,81])await sample(m,f,n);
 await controls();
 console.log('40 overlap, quote recovery and lane checks plus 12 retreat controls passed.');
 await archive()
})().catch(e=>{console.error(e);process.exitCode=1});
