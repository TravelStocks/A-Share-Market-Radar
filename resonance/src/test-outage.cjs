// Keep absolute risk evidence available after a prolonged quote outage.
// Real adapter, virtual exchange clock. No network or day-end event time.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const assert=require('node:assert/strict'),{rig}=require('./test-priority-stream.cjs');
const day='2026-12-25',code='600001',rows=[{code,name:'样本甲'}];
const time=s=>'10:00:'+String(s).padStart(2,'0');
const packet=pool=>({ok:true,json:async()=>({rc:0,data:{qdate:20261225,tc:pool.length,pool}})});
const result=[],percentages=[];
async function outage(source,transport,sec,price,control='',snapshotDelay=250){
 const calls=[],pages=[],snapshots=[],t=sec*1000;
 const second=source==='alternate',isSnapshot=source==='snapshot'||second;
 const active=at=>at>=t&&control!=='missing';
 const quote=alt=>async(sym,at,sleep)=>{
   snapshots.push({at,alt});
   const key='20261225',qt=Array(49).fill('');
   Object.assign(qt,{2:code,3:'9',4:'10',30:key+'1000'+(control==='expired'?sec-9:sec),33:'10',34:'9',47:'11',48:'9'});
   await sleep(snapshotDelay);
   const data=alt?{date:key,data:[]}:[{date:key,data:[]}];
   return {ok:true,json:async()=>({code:0,data:active(at)&&alt===second?{[sym]:{qt:{[sym]:qt},data}}:{}})}
 };
 const x=rig({rows,wait:90000,price:()=>price,high:()=>11,low:()=>Math.min(price,10),
   stamp:at=>Math.min(3000,at),delay:(_,at)=>at>=6000&&transport==='slow'?4600:850,
   omit:(_,at)=>at>=6000&&transport==='omit',blank:(_,at)=>at>=6000&&transport==='blank',
   status:(_,at)=>at>=6000&&transport==='503'?503:200,
   dayQuote:isSnapshot?quote(false):null,minuteQuote:isSnapshot?quote(true):null,
   downPool:async(url,at,sleep)=>{
     calls.push(at);
     await sleep(540);
     if(control==='limited')return {ok:false,status:429};
     const lbt=100000+(control==='expired'?sec-9:control==='future'?sec+20:sec);
     return packet(active(at)&&source==='pool'?[{c:code,n:'样本甲',m:1,p:9000,zdp:-10,lbt,oc:0,fba:4000}]:[])
   }});
 x.stream.guard(day,new Map(),[code]);
 x.useTrades((c,q,at)=>{
   pages.push(at);
   if(source==='pool'||isSnapshot||!active(at)||source==='open'&&at<t+1000)return [];
   const value=source==='near'?9.06:source==='deep'?9.43:source==='flat'?10:9;
   const data=['1/10:00:03/'+price,'2/'+time(sec-3)+'/'+price,'3/'+time(sec)+'/'+value];
   if(control==='damaged')data[1]='bad';
   if(control==='expired')return ['1/'+time(sec-8)+'/9'];
   if(control==='future')data.push('4/'+time(sec+12)+'/9');
   if(control==='conflict')data.push('4/'+time(sec)+'/9.01');
   if(source==='open')data.push('4/'+time(sec+1)+'/9.14');
   return data.reverse()
 });
 await x.until(t-50);
 if(control==='removed')x.stream.guard(day,new Map(),[]);
 if(control==='stop')x.stream.stop();
 if(control==='collision')x.stream.session.lines[code].recentEdges=[[time(sec),9.02]];
 await x.until(t+8100);
 x.stream.stop();
 const l=x.stream.session.lines[code],events=x.observed.filter(e=>e.price<price),open=x.recovered[0];
 const hit=events[0]||open,seen=hit?.time,arrival=events[0]?.at??(open?l.repair.received-Date.parse(day+'T10:00:00+08:00'):null);
 const lock=hit&&x.scan().state(t)?.lock?.time;
 const r={source,transport,sec,price,control,snapshotDelay,seen,lock,ms:arrival==null?null:arrival-t,calls,pages,snapshots};
 result.push(r);
 const trace=JSON.stringify(r);
 assert.deepEqual(x.exceptions,[],trace);
 assert(calls.every((v,i)=>!i||v-calls[i-1]>=3000),trace);
 if(control==='limited')assert.equal(calls.length,1,trace);
 if(control||source==='flat'){
   assert(!hit&&!l.downSeenAt&&!l.confirmedPrint,trace);
   return
 }
 assert.equal(events.length+x.recovered.length,1,trace);
 assert.equal(seen,time(sec),trace);
 assert(r.ms>=0&&r.ms<=8000,trace);
 if(source==='open')assert.equal(open?.time,time(sec),trace);
 if(source==='deep'||source==='near'){
   assert.equal(events[0].price,source==='near'?9.06:9.43,trace);
   assert(!l.downSeenAt&&!lock,trace)
 }else assert.equal(lock,time(sec),trace);
 if(!isSnapshot)assert.equal(l.time,'10:00:03',trace);
 assert(!l.recentEdges?.some(([t])=>t>time(3)&&t<time(sec-5)),trace)
}
// Replay archived prices and percentages through the independent pool.
// The delivery time is synthetic. The archive has no network timestamps.
async function precision(file,change){
 const {session:s}=JSON.parse(z.gunzipSync(fs.readFileSync(file)));
 const items=s.down.filter(r=>/^[036]/.test(r.code)&&r.pct<0&&s.lines[r.code]?.down===r.price);
 if(!items.length)return;
 const x=rig({session:s.day,rows:items,wait:90000,delay:()=>850,
   replay:{day:s.day,quote:(at,sym,c,f)=>{
     const l=s.lines[c];
     Object.assign(f,{2:c,3:l.base,4:l.base,5:l.base,30:s.day.replaceAll('-','')+'100003',
       33:l.base,34:l.base,47:l.up,48:l.down});
     return 'v_'+sym+'="'+f.join('~')+'";'
   }},
   downPool:async(url,at,sleep)=>{
     const pool=items.map(({code:c,name:n,price,pct})=>({c,n,m:c.startsWith('6')?1:0,
       p:Math.round(price*1000),zdp:pct+change,lbt:100006,oc:0,fba:4000}));
     await sleep(250);
     return {ok:true,json:async()=>({rc:0,data:{qdate:Number(s.day.replaceAll('-','')),tc:pool.length,pool}})}
   }});
 x.stream.guard(s.day,new Map(),items.map(r=>r.code));x.useTrades(()=>[]);
 await x.until(13300);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 for(const item of items){
   const {code:c,pct,price}=item,base=s.lines[c].base,exact=(price/base-1)*100;
   const hits=x.observed.filter(e=>e.c===c&&e.price===price);
   const row={day:s.day,c,base,price,pct,exact,change,hits:hits.length};
   percentages.push(row);
   assert.equal(hits.length,change?0:1,JSON.stringify(row))
 }
}
async function main(){
 for(const transport of ['repeat','blank','omit','503','slow']){
   for(const sec of [6,14,15,16,21,27,30])for(const price of [10.22,9.01])await outage('pool',transport,sec,price);
   for(const sec of [21,26,42])for(const type of ['trade','open','deep','near'])await outage(type,transport,sec,10);
 }
 for(const source of ['pool','trade','snapshot','alternate']){
   // Sweep the trigger second rather than aligning an outage to one
   // convenient backup lookup. Neither endpoint has the other's proof.
   if(['snapshot','alternate'].includes(source)){
     for(const transport of ['repeat','slow','blank','omit','503'])
       for(let sec=10;sec<=45;sec++)await outage(source,transport,sec,9.01);
     for(const transport of ['repeat','slow'])for(const ms of [1250,1900])
       for(let sec=10;sec<=27;sec++)await outage(source,transport,sec,9.01,'',ms)
   }
   for(const mode of ['expired','missing','collision','removed','stop'])
     await outage(source,'repeat',20,9.01,mode)
 }
 for(const mode of ['damaged','future','conflict'])await outage('trade','repeat',21,10,mode);
 for(const mode of ['limited','future'])await outage('pool','repeat',21,10,mode);
 await outage('flat','repeat',21,10);
 const passed=result.filter(r=>r.seen);
 console.log('Outages',passed.length,'positive,',result.length-passed.length,'negative. Max ms',Math.max(...passed.map(r=>r.ms)));
 const dir=path.join(__dirname,'../history');
 for(const file of fs.readdirSync(dir).filter(f=>/^2026-12-(17|18|21|22|23|24|25|28|29)\.json\.gz$/.test(f)))
   for(const change of [0,.01,-.01])await precision(path.join(dir,file),change);
 const rounded=percentages.filter(r=>!r.change);
 assert(rounded.some(r=>r.c==='002467')&&rounded.some(r=>r.c==='000158'));
 console.log('Dated percentage checks',rounded.length,'including',rounded.filter(r=>Math.abs(r.exact-r.pct)>.001).length,'rounded beyond 0.001; rejected',percentages.length-rounded.length,'mismatches')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'outage-checks.json'),JSON.stringify({result,percentages}))
});
