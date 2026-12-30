// A fresh high/low on the first quote after a long gap needs its own
// trade check. No one-second price is derived from the session low.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {rig}=require('./test-priority-stream.cjs');
const day='2026-12-25',code='600001',rows=[{code,name:'样本甲'}],results=[];
const time=t=>'10:00:'+String(t).padStart(2,'0');
async function test({at=18,dip=9.34,mode='resume',role='core',control='',feed='repeat',lag=0}={}){
 const noQuote=mode==='trades',delayed=at*1000;
 const wake=t=>t>=delayed&&!noQuote,stuck=t=>t>=6000&&!wake(t);
 const requests=[],turns=[];
 const x=rig({rows,wait:90000,stamp:t=>wake(t)?t:Math.min(t,3000),delay:()=>850,
   blank:(_,t)=>stuck(t)&&feed==='blank',omit:(_,t)=>stuck(t)&&feed==='omit',
   status:(_,t)=>stuck(t)&&feed==='503'?503:200,
   high:()=>10,low:t=>mode==='priorLow'?9.2:wake(t)?dip:10,
   onTurn:(s,c,from,to,base,path,received,end)=>{
     turns.push({c,from,to,base,path,ms:received-Date.parse(day+'T'+time(at-1)+'+08:00'),end});return true
   }});
 const plan=['held','plan'].includes(role),guarded=role!=='other';
 x.stream.guard(day,new Map(plan?[[code,{code,planLabel:role==='held'?'持仓':''}]]:[]),!plan&&guarded?[code]:[]);
 x.useTrades((c,q,t)=>{
   requests.push(t);
   if(t<delayed+lag||control==='missing')return [];
   const data=['1/10:00:03/10','2/'+time(at-2)+'/10',
     '3/'+time(at-1)+'/'+dip,'4/'+time(at)+'/10'];
   if(control==='anchor')data[0]='1/10:00:03/9.90';
   if(control==='broken')data[1]='bad';
   if(control==='skip')data[1]=data[1].replace('2/','1/');
   if(control==='future')data.push('5/'+time(at+14)+'/10');
   if(control==='ambiguous')data.push('5/'+time(at-1)+'/9.42');
   if(control==='collision')data.push('5/'+time(at)+'/10.02');
   if(control==='wrongEnd')data[3]='4/'+time(at)+'/9.97';
   if(control==='older')return ['4/'+time(at)+'/10','3/10:00:06/9.34','2/10:00:05/10','1/10:00:03/10'];
   if(control==='noEntry')return ['4/'+time(at)+'/10','3/'+time(at-1)+'/9.34','2/10:00:03/10'];
   if(control==='stale')return ['3/10:00:06/10','2/10:00:05/9.34','1/10:00:03/10'];
   if(control==='flat')return ['3/'+time(at)+'/10','2/'+time(at-1)+'/10','1/10:00:03/10'];
   return data.reverse()
 });
 await x.until(delayed-50);
 const l=x.stream.session.lines[code];
 if(control==='removed')x.stream.guard(day,new Map(),[]);
 if(control==='stop')x.stream.stop();
 if(control==='stored')l.recentEdges=[[time(at-1),9.36]];
 // The low is one second before the recovery quote. Observe only
 // through +7.99 seconds from the low, including the floor callback.
 await x.until(delayed+6990);
 const signals=x.signals(),rebounds=x.recovered,edges=l.recentEdges||[],locked=x.scan().state(delayed)?.lock?.time;
 const desc={at,dip,mode,role,control,feed,lag,turns,rebounds,signals,requests,edges,locked};
 results.push(desc);
 x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 return desc
}
async function main(){
 for(const at of [15,18,21,24,27,42])for(const mode of ['resume','trades'])for(const dip of [9.34,9.9,9])
   await test({at,mode,dip});
 for(const feed of ['repeat','503','blank','omit'])for(const role of ['held','plan','core'])
   if(feed!=='repeat'||role!=='core')for(const mode of ['resume','trades'])await test({feed,role,mode,at:24});
 for(const control of ['missing','anchor','broken','skip','future','ambiguous','collision','removed','stop','stored','older','noEntry','stale','flat'])
    for(const mode of ['resume','trades'])await test({control,mode});
 for(const mode of ['priorLow','resume','trades'])for(const lag of [0,1750])for(const dip of [9.34,9.9])
   if(lag||mode==='priorLow')await test({at:21,mode,lag,dip});
 await test({control:'wrongEnd'});
 await test({role:'other'});
 const positives=results.filter(r=>!r.control&&r.role!=='other'),negative=results.filter(r=>!positives.includes(r));
 assert.equal(new Set(results.map(({at,dip,mode,role,control,feed,lag})=>
   [at,dip,mode,role,control,feed,lag].join('/'))).size,results.length);
 const matches=r=>r.dip===9?r.rebounds.length===1&&r.rebounds[0].time===time(r.at-1)&&r.locked===time(r.at-1):
   (r.at===15?r.turns.length>0:r.turns.length===1)&&r.turns[0].path.some(([t,v])=>t===time(r.at-1)&&v===r.dip)&&r.turns[0].ms<=8000;
 const lost=positives.filter(r=>!matches(r));
 console.log('Positive',positives.length-lost.length,'/',positives.length,'negative',negative.length,
   'non-floor worst callback ms',Math.max(...positives.flatMap(r=>r.turns.map(t=>t.ms))));
 assert(!lost.length,JSON.stringify(lost.slice(0,1)));
 for(const r of positives){
   if(r.at<=15)continue;
   if(r.dip!==9)assert.equal(r.turns[0].from,time(r.at-2),JSON.stringify(r));
   if(r.dip===9.34)assert(r.signals.includes('持仓回撤 '+time(r.at-1)),JSON.stringify(r));
   assert(!r.edges.some(([t])=>t>time(3)&&t<time(r.at-2)),JSON.stringify(r));
   if(r.dip!==9)assert(!r.rebounds.length&&!r.locked,JSON.stringify(r))
 }
 for(const r of negative){
   assert(!r.turns.length&&!r.rebounds.length&&(r.control==='stored'||!r.signals.length),JSON.stringify(r));
   assert.deepEqual(r.edges,r.control==='stored'?[[time(r.at-1),9.36]]:[],JSON.stringify(r))
 }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'tail.json'),JSON.stringify(results))
});
