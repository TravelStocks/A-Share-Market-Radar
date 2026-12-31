// Page-only clock. A delayed quote is never a time reference. Estimate
// the server offset from separate, same-origin HTTP responses.
// Keep the later edge of the intersection for conservative latency.
const QuoteClock=(()=>{
 let anchor=null,started=false,busy=false,last=0;
 function bounds(samples){
   if(samples.length<3||new Set(samples.map(r=>r.stamp)).size<2)return;
   let low=-Infinity,high=Infinity;
   for(const {sent,received,stamp} of samples){
     if(![sent,received,stamp].every(Number.isFinite)||stamp%1000||received<sent||received-sent>1500)return;
     low=Math.max(low,stamp-received);
     high=Math.min(high,stamp+1000-sent)
   }
   if(high<low||high-low>1250||Math.max(Math.abs(high),Math.abs(low))>30000)return;
   return {low,high,shift:high< -1500||low>1500?high:0}
 }
 function shift(){
   if(!anchor)return 0;
   const ms=Date.now()-anchor.local;
   if(ms<0||ms>600000||Math.abs(ms-(performance.now()-anchor.mono))>500){
     anchor=null;return 0
   }
   return anchor.shift
 }
 const now=()=>Date.now()+shift();
 async function sync(){
   if(busy||document.hidden)return;
   shift();
   const elapsed=performance.now()-last;
   if(last&&elapsed>=0&&elapsed<(anchor?300000:60000))return;
   last=performance.now();busy=true;
   const samples=[],requests=new Set(),local=Date.now(),mono=performance.now();
   try{
     for(let i=0;i<5&&!document.hidden;i++){
       const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),1600);
       const sent=Date.now();
       try{
         const r=await fetch('history/index.json?clock='+sent+'-'+i,{method:'HEAD',mode:'same-origin',
           credentials:'omit',cache:'no-store',redirect:'error',signal:ctrl.signal});
         const received=Date.now(),stamp=Date.parse(r.headers.get('Date'));
         if(!r.ok||r.redirected||r.status!==200)return;
         // A cached file can still have a fresh response date. Require
         // a distinct CDN request timestamp close to Date on cache hits.
         // Never add Age (the age of the stored file) to a wall clock.
         const edge=/^S(\d{10}\.\d{1,6}),/.exec(r.headers.get('X-Timer')||'')?.[1];
         const fresh=edge&&!requests.has(edge)&&Math.abs(Number(edge)*1000-stamp)<2000;
         if(edge)requests.add(edge);
         if((edge?fresh:r.headers.get('Age')==='0')&&Number.isFinite(stamp)&&received-sent<=1500)
           samples.push({sent,received,stamp})
       }catch(error){
         // Allow a slow cold connection, never retry an access denial.
         if(error.name!=='AbortError')return
       }finally{clearTimeout(timeout)}
       if(Math.abs(Date.now()-local-(performance.now()-mono))>300)return;
       const ok=bounds(samples);
       if(ok){anchor={...ok,local,mono};return}
       if(samples.length+4-i<3)return;
       if(i<4)await new Promise(resolve=>setTimeout(resolve,320))
     }
   }catch{}finally{busy=false}
 }
 function start(){
   if(started||location.origin!=='https://travelstocks.github.io')return;
   started=true;sync();setInterval(sync,60000);
   document.addEventListener('visibilitychange',sync)
 }
 function label(){
   const delta=shift();
   return delta?'网页核时 '+(delta>0?'+':'−')+(Math.abs(delta)/1000).toFixed(2)+' 秒':
     anchor?'本机时间已核对':busy?'正在核时':'本机时间未核对'
 }
 // Gate only the stale-quote chime during the first clock probes. Never
 // hold a price signal, visual caution or the actual latency timer.
 function calibrating(){return busy&&!anchor&&performance.now()-last<2000}
 return {start,now,shift,label,bounds,calibrating}
})();
/* Keep the minute feed intact. Build a separate, right-closed trading clock for display. */
function createModel(step=60){
const fine=step<60,perMinute=60/step,mid=120*perMinute,N=2*(mid+1),last=N-1;
const pad=n=>String(n).padStart(2,'0');
const hms=x=>pad(Math.floor(x/3600))+':'+pad(Math.floor(x/60)%60)+':'+pad(x%60);
const toSec=t=>+t.slice(0,2)*3600+(+t.slice(3,5))*60+(+t.slice(6,8)||0);
const at=i=>i<=mid?34200+i*step:46800+(i-mid-1)*step;
const times=Array.from({length:N},(_,i)=>hms(at(i)).slice(0,fine?8:5));
const idx=new Map(times.map((t,i)=>[t,i]));
function index(t,ceil=false){
 return t?indexSec(toSec(t),ceil):-1
}
function indexSec(x,ceil){
 if(x<=34200)return 0;
 if(x>=54000)return last;
 if(x>41400&&x<46800)return ceil?mid+1:mid;
 const offset=x<46800?x-34200:x-46800;
 return (x<46800?0:mid+1)+(ceil?Math.ceil(offset/step):Math.floor(offset/step));
}
const back=(i,n=5)=>i-n*perMinute-(i>mid&&i-n*perMinute<=mid?1:0);
const fromMinute=i=>i*perMinute-(i>120?perMinute-1:0);
const num=Number.isFinite;
const eq=(a,b)=>num(a)&&num(b)&&b>0&&Math.abs(a-b)<.0001;
const pct=(x,b)=>x>0&&b>0?(x/b-1)*100:null;
// A quote exactly at 5% must stay inside, even if floating point division rounds up.
const band=v=>!num(v)?null:v>5+1e-9?1:v< -5-1e-9?-1:0;
const seconds=t=>t.length===5?t+':00':t;
const mean=a=>a.length?a.reduce((v,x)=>v+x,0)/a.length:null;
const norm=x=>String(x||'').trim().replace(/概念$/,'').replace(/\s+/g,'')||'未分类';
// For risk comparisons only, a real observation in the adjacent cell
// remains evidence within three seconds. Never admit a carried minute.
function recent(r,i,t){
 const at=r.bucket[i];
 return r.p[i]>0&&at>=(i>mid?46800:34200)&&at<=t&&(r.history||
   t-at<=3&&(r.quality[i]===2||r.quality[i]===3&&r.quality[i-1]===2))
}
// Reconstruct a single instant inside a 3-second cell. Never look ahead
// to its close, across the lunch break, or through a missing quote.
// A verified execution can close the current 3 s cell while the snapshot
// is still one or two seconds behind. Never carry it onto a new quote.
function observedTick(line){
 const proof=line?.confirmedPrint;
 return proof&&proof.source===line.tick&&proof.time>line.time?proof:line?.tick
}
function observedAt(r,i,t){
 if(recent(r,i,t))return {price:r.p[i],last:r.history?t:r.bucket[i]};
 const points=r.extra?.get(i)?.points;
 if(points)for(let j=points.length-1;j>=0;j--){
   const [at,price]=points[j];
   if(at<=t&&t-at<=3)return {price,last:r.history?t:at}
 }
 if(i>0&&i!==mid+1&&recent(r,i-1,t))return {price:r.p[i-1],last:r.history?t:r.bucket[i-1]};
 return null
}
const clock=()=>{const d=new Date(QuoteClock.now()+28800000),s=d.toISOString(),time=s.slice(11,19),hm=time.slice(0,5);
 return {day:s.slice(0,10),time,hm,active:d.getUTCDay()%6!==0&&((hm>='09:25'&&hm<='11:31')||(hm>='12:59'&&hm<='15:03'))}}
// A live frame array usually appends one price per poll. Reuse only
// the immutable raw print, never its computed status or grid validity.
// A changed second or price replaces that slot without mutating history.
const rawFrames=new WeakMap();
function compile(s,allowST=false,primary=false,archive=null,watch=null,plans=[]){
 const minuteStamp=seconds(s.stamp||'09:30');
 const latest=fine&&s.asof>minuteStamp?s.asof:minuteStamp;
 const cutoff=toSec(latest);
 const byCode=new Map(),groups=new Map(),memberships=new Map(),events=[],end=index(latest,fine);
 const eventIndex=t=>fine?index(t,true):Math.min(index(t,true),t?.slice(0,5)===times[end]?end:last);
 const tape=fine&&archive?.day===s.day?archive.stocks:null;
 const sourceEnd=fine?[Ten.index(latest,true),Three.index(latest,true)]:null;
 function series(code,name,L){
   const p=Array(N).fill(null),raw=[],quality=new Uint8Array(N),bucket=new Int32Array(N);
   let extra;
   // At most two earlier seconds can share a right-closed 3s cell. Keep
   // their actual order for risk checks, independently of the chart close.
   function remember(i,t,value,snapshot){
     if(t<34200||t>41400&&t<46800||t>54000)return;
     extra??=new Map();
     const cell=extra.get(i)||{points:new Map()};
     const old=cell.points.get(t);
     cell.points.set(t,old===undefined||old===value?value:null);
     if(snapshot)cell.jitter=true;
     extra.set(i,cell)
   }
   // 1 minute source, 2 live or trade observation, 3 last known price, 4 dated trade tape.
   function sample(time,price,qualityCode,source,snapshot=false,x=toSec(time),saved,slot){
     if(!(price>0))return;
     const i=fine?indexSec(x,true):eventIndex(time);
     if(i<0||i>end||fine&&x>cutoff)return;
     const prior=saved?.[slot];
     if(prior&&prior.sec===x&&prior.price===price&&prior.source===source)raw.push(prior);
     else{
       const print={i,time,price,source,sec:x};
       if(saved)saved[slot]=print;
       raw.push(print)
     }
     const old=bucket[i];
     if(step===3&&quality[i]>=2&&qualityCode>=2&&old!==x&&Math.abs(old-x)<3)
       remember(i,Math.min(old,x),old<x?p[i]:price,snapshot);
     // A delayed minute backfill must not erase an observed quote at
     // :58 or :59. The original minute series remains independent.
     if(x>=old||step===3&&qualityCode===2&&quality[i]===1){
       bucket[i]=x;p[i]=price;quality[i]=qualityCode
     }
   }
   const history=tape?.[code];
   if(history){
     if(history[0]?.[0]!==34200)sample('09:30:00',L.open||L.p?.[0],4,'开盘价');
     for(const [t,price] of history){
       if(t>cutoff)break;
       if(t>=34200&&(t<=41400||t>=46800)&&t<=54000)sample(hms(t),price,4,'腾讯成交明细',false,t)
     }
     sample('15:00:00',L.p?.[241],4,'收盘价');
   }else{
     for(let i=0;i<242;i++){
       const v=L.p?.[i]??(fine?undefined:L.samples?.[i]);
       if(v>0)sample(times[fromMinute(i)],v,1,L.p?.[i]?'分钟价':'盘中采样')
     }
     if(fine){
       // The source grid and the selected chart need not match. Rebucket
       // using the actual quote second, never the latest display interval.
       for(const [source,frames,delays] of [[Ten,L.frames,L.delays],[Three,L.frames3,L.delays3]]){
         if(!frames)continue;
         const n=Math.min(sourceEnd[source===Ten?0:1],frames.length-1),label=source.step+' 秒采样';
         let saved=rawFrames.get(frames);
         if(!saved){saved=[];rawFrames.set(frames,saved)}
         for(let i=0;i<=n;i++){
           const price=frames[i];
           if(!(price>0))continue;
           const delay=delays?.[i]||0,x=source.at(i)-delay;
           const time=delay?(saved[i]?.sec===x?saved[i].time:hms(x)):source.times[i];
           sample(time,price,2,label,false,x,saved,i)
         }
       }
       for(const [t,v] of L.extra3||[]){
         const x=toSec(t);
         if(!(v>0)||x>cutoff||x<34200||x>41400&&x<46800||x>54000)continue;
         sample(t,v,2,'实时采样',true)
       }
       for(const [t,v] of L.recentEdges||[])sample(t,v,2,'腾讯成交明细');
       for(const [t,v] of L.alertSamples||[])sample(t,v,2,'实时采样')
     }
     if(L.tick?.time&&end<last&&(fine||L.tick.i===end))sample(L.tick.time,L.tick.price,2,'最新报价')
   }
   if(extra)for(const [i,cell] of extra){
     cell.points=[...cell.points].filter(([,v])=>v>0).sort(([a],[b])=>a-b);
     if(!cell.points.length){extra.delete(i);continue}
     cell.first=cell.points[0][0];
     cell.low=Infinity;cell.high=-Infinity;
     for(const [t,v] of cell.points){
       if(v<cell.low){cell.low=v;cell.lowAt=t}
       if(v>cell.high){cell.high=v;cell.highAt=t}
     }
     if(step===3&&L.flatQuotes&&quality[i]===2&&quality[i-1]===2&&bucket[i]-bucket[i-1]===step){
       const proof=L.flatQuotes[hms(bucket[i])];
       if(proof&&proof[0]===p[i-1]&&proof[1]===p[i]&&cell.low===cell.high&&cell.low===p[i-1])
         cell.unchangedQuote=true
     }
   }
   if(fine){
     let prev=-1;
     for(let i=0;i<=end;i++){
       if(p[i]!=null){prev=i;continue}
       // A verified full tape is stored as price changes. With a partial feed,
       // carry only a known prior price for up to 50s, never interpolate a future trade.
       // Archived price-change tapes keep the first afternoon trade even
       // at an unchanged price. No morning print can open the new session.
       if(prev>=0&&!(prev<=mid&&i>mid)&&(history||at(i)-bucket[prev]<=50)){
         p[i]=p[prev];quality[i]=history?4:3;bucket[i]=bucket[prev]
       }
     }
   }
   const v=Array(N).fill(null);
   if(L.base>0)for(let i=0;i<=end;i++)if(p[i]>0)v[i]=pct(p[i],L.base);
   return {code,name,p,quality,bucket,raw,extra,history:!!history,open:pct(L.open,L.base),v,base:L.base}
 }
 // Review membership is explicit and fixed from the open. It is independent
 // of concept labels and of the first intraday touch of either price limit.
 const watched=watch&&new Set(watch.flatMap(g=>g.stocks.map(r=>r.code)));
 // A locally edited plan may be absent from every ladder. Track its individual
 // prices and limit events without silently adding it to the theme averages.
 const extra=watched?plans.filter(r=>!watched.has(r.code)):[];
 for(const r of extra)watched.add(r.code);
 const add=(key,j,a)=>{if(!groups.has(key))groups.set(key,[[],[],[]]);groups.get(key)[j].push(a)};
 [s.up,s.yest,s.down].forEach((pool,j)=>{
  for(const row of pool){
   if(watched?!watched.has(row.code):!allowST && /^(?:S?\*?ST|SST)/i.test(row.name))continue;
   const code=row.code,L=s.lines[code]||{};
   if(!byCode.has(code))byCode.set(code,series(code,row.name,L));
   const data=byCode.get(code);
   const limit=(j===0?L.up:j===2?L.down:null)||row.limit;
   let first=0,at='',how='';
   if(j!==1){
    const evidence=[],dated=j===0?row.first:row.last;
    if(dated)evidence.push([eventIndex(dated),dated,j===0?(row.source||'短线侠或东财')+'首封':(row.source||'东财')+'末封']);
    const hit=data.raw.reduce((a,x)=>eq(x.price,limit)&&(!a||x.time<a.time)?x:a,null);
    // The down pool gives the LAST seal. An earlier floor in the same
    // cell matters. The up pool's dated first seal keeps its precedence.
    if(hit&&(!dated||hit.i<eventIndex(dated)||j===2&&seconds(hit.time)<seconds(dated)))
      evidence.push([hit.i,seconds(hit.time),hit.source]);
    if(row.observed)evidence.push([eventIndex(row.observed),row.observed,'盘中采样']);
    if(!evidence.length)evidence.push([index(s.stamp||'15:00'),s.stamp||'15:00','本次股池']);
    [first,at,how]=evidence.sort((a,b)=>a[0]-b[0]||a[1].localeCompare(b[1]))[0];
   }
   const labels=primary?(row.tags||[]).slice(0,1):[...(row.tags||[]),...(row.concepts||[])];
   const tags=[...new Set((labels.length?labels:['未分类']).map(norm))];
   const r={...row,...data,limit,tags,j,first,at,how,firstReported:row.first};
   // A change of theme does not change a stock's history across the three pools.
   if(!memberships.has(code))memberships.set(code,[]);
   memberships.get(code)[j]=r;
   if(!watched){
     add('全市场',j,r);for(const tag of tags)if(tag!=='全市场')add(tag,j,r);
   }
  }
 });
 if(watch)for(const {title,stocks} of (extra.length?[...watch,{title:null,stocks:extra}]:watch)){
   const sets=[[],[],[],[]];
   if(title!==null)groups.set(title,sets);
   for(const {code,name,role,core,positionRole,priority,rankLabel,planNote,detail} of stocks){
     if(!byCode.has(code))byCode.set(code,series(code,name,s.lines[code]||{}));
     if(!memberships.has(code))memberships.set(code,[]);
     const rows=memberships.get(code);
     const r={...byCode.get(code),tags:[title],role,core,positionRole,priority,rankLabel,planNote,detail,j:3,first:0,at:'',how:'复盘题材'};
     rows[3]=r;sets[3].push(r);
     // A watched name can reach its limit before the public pools catch up.
     // Only a dated observation can place a touch on the replay timeline.
     const line=s.lines[code]||{};
     for(const j of [0,2]){
       const limit=j===0?line.up:line.down;
       if(rows[j]||!limit)continue;
       const hit=r.raw.reduce((a,x)=>eq(x.price,limit)&&(!a||x.time<a.time)?x:a,null);
       if(!hit)continue;
       rows[j]={...r,j,limit,first:hit.i,at:seconds(hit.time),how:hit.source,unknown:!num(r.p[end])}
     }
     for(const j of [0,1,2])if(rows[j])sets[j].push({...rows[j],tags:[title],role,rankLabel,planNote,detail})
   }
 }
 // Market view only. A newly known theme adds yesterday's winner from the open.
 if(!watch)for(const [up,prev,down] of memberships.values()){
   if(!prev)continue;
   for(const tag of [...(up?.tags||[]),...(down?.tags||[])]){
     if(tag==='全市场'||tag==='未分类'||prev.tags.includes(tag))continue;
     prev.tags.push(tag);
     add(tag,1,prev);
   }
 }
 // Replay actual observations in time order. A later minute bar cannot replace two
 // distinct changes of state within that minute. Each stock has just one ±5% history.
 const logs=new Map();
 for(const e of s.log||[]){
   if(!logs.has(e.c))logs.set(e.c,[]);
   logs.get(e.c).push(e);
 }
 for(const [c,stock] of byCode){
   const rows=memberships.get(c),L=s.lines[c]||{},points=stock.raw.slice(),{name,base}=stock;
   const entry=rows.filter(Boolean).sort((a,b)=>a.first-b.first||a.at.localeCompare(b.at))[0];
   const point=(time,price,source,extra={})=>{
     if(!time)return;
     const i=eventIndex(time);
     if(i>=0&&i<=end&&(!fine||toSec(time)<=cutoff))points.push({time,i,price,source,...extra})
   };
   if(!fine)for(const [time,price] of L.alertSamples||[])point(time,price,'实时采样');
   for(const j of [0,2]){
     const r=rows[j];if(!r)continue;
     point(r.at,r.limit,r.how,{j,hit:true,priority:-1});
     if(r.last&&r.last>r.at&&r.last!==r.firstReported)
       point(r.last,r.limit,'股池末封',{j,hit:true,lastSeal:true});
     if(r.firstOpen)point(r.firstOpen,undefined,'股池首次观测到离板',{j,hit:false,priority:1});
     // If the pool already shows a break and quotes are missing, record the
     // observation without pretending we know the exact second of the break.
     const state=atLimit(r,end,end);
     if(state!=null&&r.first<=end&&(!num(stock.p[end])||!r.limit||r.liveState!=null)){
       const t=[r.at,L.tick?.time||'',fine?latest:times[end],...(logs.get(c)||[]).filter(e=>e.j===j).map(e=>e.time)].filter(Boolean).sort().pop();
       point(t,state?r.limit:stock.p[end],'最新股池或报价',{j,hit:state,priority:2})
     }
   }
   for(const e of logs.get(c)||[])point(e.time,e.price,'实时采样',{j:e.j,hit:e.kind==='回封'||e.kind==='再跌停',priority:1});
   points.sort((a,b)=>(a.sec??toSec(a.time))-(b.sec??toSec(b.time))||(a.priority||0)-(b.priority||0));
   // A last seal from the pool can coincide with a genuine first print.
   // Check the raw series before interpreting that pool timestamp.
   const floorQuotes=new Set();
   if(rows[2])for(const q of stock.raw)if(q.source!=='分钟价'&&q.source!=='开盘价'&&eq(q.price,rows[2].limit))
     floorQuotes.add(seconds(q.time));
   let zone=0;
   const sides=rows[0]?(rows[2]?[0,2]:[0]):rows[2]?[2]:[];
   const state=[],breaks=[0,0,0],sealedAt=[];
   for(const x of points){
     const {time,i,source,price}=x,delta=pct(price,base);
     if(i<entry.first)continue;
     const note=(j,kind,change,type)=>{
       const indirect=j===2&&(kind==='跌停'||kind==='再跌停')&&
         !floorQuotes.has(seconds(time))&&source!=='实时采样';
       events.push({c,name,i,j,time,source,kind,change,type,...(indirect?{observedOnly:true}:{})})
     };
     for(const j of sides){
       const r=rows[j];
       if(i<r.first||seconds(time)<seconds(r.at))continue;
       const hit=x.j===j?x.hit:x.j==null&&price>0&&r.limit>0?eq(price,r.limit):null;
       if(hit==null||state[j]==null&&!hit)continue;
       // A timestamped final reseal can survive a break shorter than a sample.
       // Counts alone never create a timestamp. Keep a same-minute observation once.
       const confirmedReseal=x.j===j&&x.lastSeal&&r.count>breaks[j]&&sealedAt[j]<i;
       if(hit===state[j]&&!confirmedReseal)continue;
       // The auction open and a 09:30:00 first seal can coexist. An opening price
       // recorded at that same second is not evidence of a subsequent break.
       if(!hit&&x.j==null&&seconds(time)===seconds(r.at))continue;
       const kind=j===0?(hit?(state[j]==null?'涨停':'回封'):'炸板'):(hit?(state[j]==null?'跌停':'再跌停'):'撬板');
       note(j,kind,hit?pct(r.limit,base):delta,'board');
       if(hit)sealedAt[j]=i;else breaks[j]++;
       state[j]=hit
     }
     if(entry.at&&seconds(time)<seconds(entry.at))continue;
     const next=band(delta);
     if(next==null||next===zone)continue;
     zone=next;
     if(zone)note(entry.j,zone>0?'涨超5%':'跌超5%',delta,'move')
   }
 }
 if(!watch&&!groups.size)groups.set('全市场',[[],[],[]]);
 return {groups,events,byCode,memberships,end,latest,hasYesterday:s.yest.length>0};
}
function visible(r,i,top){return r.first<=i||(!fine&&i===top&&i<last&&r.first===i+1&&r.at.slice(0,5)===times[i])}
function breadth(rows,i,end){
 const k=back(i),review=rows[0]?.j===3;
 let total=0,n=0,sum=0,c=0,a=0,b=0,min=Infinity,max=-Infinity;
 // A line may hold a price for drawing. A 5-minute pair cannot use that
 // hold as a new quote. Allow up to two live polls of clock skew.
 const usable=(r,t)=>!review||r.quality?.[t]!==3||at(t)-r.bucket[t]<=6;
 for(const r of rows){
   if(!visible(r,i,end)||!num(r.v[i]))continue;
   total+=r.v[i];n++;
   if(k>=r.first&&num(r.v[k])&&usable(r,i)&&usable(r,k)){
     const delta=r.v[i]-r.v[k];
     sum+=delta;c++;
     if(delta>.0001)a++;else if(delta<-.0001)b++;
     min=Math.min(min,delta);max=Math.max(max,delta)
   }
 }
 const d=c?sum/c:null;
 const insufficient=c<3||review&&c*2<rows.length;
 const dir=insufficient?0:a/c>=2/3&&d>=.5-1e-9?1:b/c>=2/3&&d<=-.5+1e-9?-1:0;
 // One leader and several tiny ticks are not yet a broad move.
 let dominant=false;
 if(review&&dir){
   const extreme=dir>0?max:min;
   dominant=dir*(d*c-extreme)/(c-1)<.2-1e-9
 }
 const flag=dominant?'':dir>0?'同步走强':dir<0?'同步回落':'';
 return {avg:n?total/n:null,n,same:{a,b,c,d,dominant},flag,insufficient}
}
function stat(rows,end){
 const avg=[],n=[],same=[],moves=[],events=[]; let state='',neutral=null;
 for(let i=0;i<=end;i++){
  const point=breadth(rows,i,end),{flag,same:{a,b,c,d}}=point;
  avg.push(point.avg);n.push(point.n);same.push(point.same);
  moves.push(flag);
  if(flag&&flag!==state)events.push({i,time:times[i],kind:flag,source:'5 分钟同样本',j:3,name:(flag==='同步走强'?a:b)+' / '+c+' 家',d});
  if(flag||rows[0]?.j!==3){state=flag;neutral=null}
  else if(!point.insufficient&&state){
    neutral??=i;
    if(at(i)-at(neutral)>=30)state=''
  }
 }
 return {avg,n,same,moves,events}
}
function signals(sets,stats,end){
 const out=[...(stats[3]||stats[0]).events],y=stats[1];
 let burst=false,confirmed=0;
 for(let i=0;i<=end;i++){
   const k=back(i),n=sets[0].filter(r=>r.first>k&&r.first<=i).length;
   if(n>=3&&!burst)out.push({i,time:times[i],j:3,kind:'集中触板',name:n+' 家首触',source:'近 5 个交易分钟至少 3 家首次触板'});
   burst=n>=3;
   // Going through zero is confirmed on the second observation, with unchanged constituents.
   if(i<perMinute||!num(y.avg[i])||y.n[i]!==sets[1].length||y.n[i]<3)continue;
   const sign=Math.sign(y.avg[i]);
   if(!sign||Math.sign(y.avg[i-perMinute])!==sign||y.n[i-perMinute]!==y.n[i])continue;
   // Minute-only series have empty slots at :51–:57 on the 3s grid.
   // Require both endpoints and reject any observed reversal in between.
   if(!y.avg.slice(i-perMinute,i).every((v,k)=>y.n[i-perMinute+k]!==y.n[i]||Math.sign(v)===sign))continue;
   if(confirmed&&confirmed!==sign)out.push({i,time:times[i],j:3,kind:sign>0?'溢价回正':'溢价转负',name:(y.avg[i]>0?'+':'')+y.avg[i].toFixed(Math.abs(y.avg[i])<.005?4:2)+'%',source:'昨封股等权溢价连续两分钟在零轴另一侧'});
   confirmed=sign
 }
 return out.sort((a,b)=>a.i-b.i)
}
const atLimit=(r,i,latest)=>{
 if(r.j===1)return null;
 if(i===latest&&r.unknown)return null;
 if(i===latest&&r.liveState!=null)return r.liveState;
 if(num(r.p[i])&&r.limit>0)return eq(r.p[i],r.limit);
 if(i===latest)return r.j===0?r.sealed:!r.opened;
 return null
};
function stockInfo(market,code,i,latest){
 const [up,prev,down]=market.memberships.get(code)||[];
 const touched=up&&visible(up,i,latest),fell=down&&visible(down,i,latest);
 const attrs=[];
 if(prev)attrs.push('昨封板');
 if(touched)attrs.push('今触板');
 if(fell)attrs.push('触跌停');
 const count=n=>Number.isSafeInteger(n)&&n>0?n:null;
 const yesterdayHeight=count(prev?.boards);
 // A DT record's boards field counts consecutive limit-downs. Never use it here.
 // In replay, never look ahead to the closing streak or final sealing state.
 const atUp=touched&&atLimit(up,i,latest)===true;
 let todayHeight=null;
 if(atUp){
   const reported=i===latest&&up.sealed?count(up.boards):null;
   todayHeight=reported||(yesterdayHeight?yesterdayHeight+1:
     !prev&&market.hasYesterday?1:null);
 }
 const height=todayHeight||yesterdayHeight;
 const boardLabel=(prefix,n)=>n?prefix+(n===1?'首板':n+'连板'):'';
 const prevLabel=boardLabel('昨',yesterdayHeight),nowLabel=boardLabel('今',todayHeight);
 return {attrs,yesterdayHeight,todayHeight,height,prevLabel,nowLabel,heightText:nowLabel||prevLabel};
}
return {step,last,mid,at,hms,toSec,times,index,idx,back,mean,eq,pct,band,seconds,clock,compile,breadth,stat,signals,visible,atLimit,num,norm,stockInfo,recent,observedAt,observedTick}
}
const Model=createModel(60),Ten=createModel(10),Three=createModel(3);
