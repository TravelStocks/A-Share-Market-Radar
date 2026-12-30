// Evaluate negative events on their source clock, independent of chart zoom.
// A complete tape stores changes only. Sparse quotes need continuous coverage.
const RiskStats=(()=>{
 const spans=[1,3,5],storageKey='theme-radar.risk-stats.v1',retention=60;
 const seconds=t=>typeof t==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(t)?Three.toSec(t):NaN;
 const session=t=>t>=34200&&t<=41400?[34200,41400]:t>=46800&&t<=54000?[46800,54000]:null;
 const mean=(sum,n)=>n?sum/n:null;
 function quotes(row,cutoff){
   const points=[];
   for(const q of row?.raw||[]){
     if(q.source==='分钟价'||q.source==='盘中采样'||!Number.isFinite(q.price)||q.price<=0)continue;
     const t=seconds(q.time);
     if(t<=cutoff&&session(t))points.push({t,p:q.price})
   }
   points.sort((a,b)=>a.t-b.t);
   return {points,complete:!!row?.history}
 }
 // Last observation at or before the alert. Do not substitute a future price,
 // the carried chart line or the last trade of the morning for an afternoon quote.
 function startIndex(points,t){
   let lo=0,hi=points.length;
   while(lo<hi){
     const mid=(lo+hi)>>1;
     if(points[mid].t<=t)lo=mid+1;else hi=mid
   }
   return lo-1
 }
 const blank=(minutes,status)=>({minutes,status,drawdown:null,seconds:null});
 function measure(data,t,cutoff,row){
   const bounds=session(t);
   if(!bounds)return spans.map(m=>blank(m,'short'));
   const {points,complete}=data,index=startIndex(points,t),start=points[index];
   if(start&&start.t>=bounds[0]&&(complete||t-start.t<=3))row.price=start.p;
   let peak=row.price,dd=0,hit=null,k=index+1,last=start?.t,gap=false;
   return spans.map(minutes=>{
     const end=t+minutes*60;
     if(end>bounds[1])return blank(minutes,'short');
     if(row.price==null)return blank(minutes,'missing');
     while(k<points.length&&points[k].t<=end){
       const {t:at,p}=points[k++];
       if(!complete&&at-last>6)gap=true;
       last=at;
       peak=Math.max(peak,p);
       dd=Math.max(dd,100*(peak-p)/peak);
       // A further 1% decline is measured from the alert price, not a
       // subsequent high. Only fully observed five-minute tests count.
       if(hit==null&&p<=row.price*.99+1e-9)hit=at-t
     }
     if(gap||!complete&&Math.min(cutoff,end)-last>(end<=cutoff?3:6))return blank(minutes,'missing');
     if(end>cutoff)return blank(minutes,'pending');
     return {minutes,status:'ok',drawdown:dd,seconds:hit}
   })
 }
 function compile(market,events,{day,asof=market.latest,missing=0}={}){
   const cutoff=Math.min(seconds(asof),seconds(market.latest),54000);
   const windows=spans.map(minutes=>({minutes,n:0,avg:null,worst:null,missing:0,pending:0,short:0}));
   const lead={n:0,hits:0,avg:null},fake={n:0,hits:0},rows=[];
   const times=new Map(),repeats=new Map(),cache=new Map();
   let duplicates=0,unpriced=0,elapsed=0;
   const sorted=[];
   for(const e of events){
     const t=seconds(e.time);
     if(!e.static&&e.kind&&t>=33900&&t<=cutoff&&(!e.day||e.day===day))sorted.push({e,t})
   }
   sorted.sort((a,b)=>a.t-b.t);
   for(const {e,t} of sorted){
     const kind=e.kind,code=e.c||e.focus||'',theme=e.theme||'';
     // The same stock may appear in different themes. Measure it once per
     // fixed 60-second window; keep every distinct category and escalation.
     const key=kind+'/'+(code||theme||e.name||'');
     const duplicate=t-times.get(key)<60;
     const stock=code&&market.byCode.get(code);
     const row={kind,code,theme,name:stock?.name||e.name||'',time:Three.hms(t),duplicate,price:null};
     rows.push(row);
     if(duplicate){
       duplicates++;
       repeats.set(kind,(repeats.get(kind)||0)+1);
       row.windows=spans.map(m=>blank(m,'duplicate'));
       continue
     }
     times.set(key,t);
     if(!code){
       unpriced++;
       row.windows=spans.map(m=>blank(m,'unpriced'));
       continue
     }
     if(!cache.has(code))cache.set(code,quotes(stock,cutoff));
     row.windows=measure(cache.get(code),t,cutoff,row);
     row.windows.forEach(({status,drawdown,seconds},i)=>{
       const w=windows[i];
       if(status!=='ok'){w[status]++;return}
       w.n++;w.avg=(w.avg||0)+drawdown;w.worst=Math.max(w.worst||0,drawdown);
       if(w.minutes!==5)return;
       if(kind==='快速下杀'){
         lead.n++;
         if(seconds!=null){lead.hits++;elapsed+=seconds}
       }else if(kind==='疑似假修复'){
         fake.n++;
         if(seconds!=null)fake.hits++
       }
     })
   }
   for(const w of windows)w.avg=mean(w.avg,w.n);
   lead.avg=mean(elapsed,lead.hits);
   const repeatKinds=Array.from(repeats,([kind,count])=>({kind,count})).sort((a,b)=>b.count-a.count);
   return {day,asof:Number.isFinite(cutoff)?Three.hms(cutoff):'',closed:cutoff===54000,total:rows.length,
     unique:rows.length-duplicates,duplicates,repeatKinds,windows,lead,fake,unpriced,
     missing:windows[2].missing,pending:windows[2].pending,short:windows[2].short,gaps:missing,rows}
 }
 const count=n=>Number.isSafeInteger(n)&&n>=0;
 const metric=n=>n===null||Number.isFinite(n)&&n>=0;
 // Keep each stored close on its original target. Unknown intervals
 // cannot be reconstructed from old aggregate counts.
 function validTiming({deadline,within5,within7,within8,met}){
   if(deadline==null)return within5==null&&within7==null&&within8==null;
   if(!count(within5)||within5>met)return false;
   if(deadline===7000)return within7==null&&within8==null;
   if(!count(within7)||within7<within5||within7>met)return false;
   if(deadline===8000)return within8==null;
   return deadline===10000&&count(within8)&&within7<=within8&&within8<=met
 }
 function valid(r){
   return !!r&&r.closed===true&&r.asof==='15:00:00'&&/^\d{4}-\d\d-\d\d$/.test(r.day)&&
     Number.isFinite(Date.parse(r.day))&&new Date(r.day).toISOString().startsWith(r.day)&&
     (r.latency==null||[r.latency.met,r.latency.count,r.latency.missing].every(count)&&r.latency.met<=r.latency.count&&
       validTiming(r.latency))&&
     [r.total,r.unique,r.duplicates,r.missing,r.pending,r.short,r.gaps,r.unpriced,
       r.lead?.n,r.lead?.hits,r.fake?.n,r.fake?.hits].every(count)&&metric(r.lead.avg)&&
     Array.isArray(r.windows)&&r.windows.length===3&&r.windows.every((w,i)=>w?.minutes===spans[i]&&
       [w.n,w.missing,w.pending,w.short].every(count)&&metric(w.avg)&&metric(w.worst))&&
     Array.isArray(r.repeatKinds)&&r.repeatKinds.every(v=>typeof v?.kind==='string'&&count(v.count))
 }
 function history(){
   try{
     const list=JSON.parse(localStorage.getItem(storageKey)||'[]');
     return list.filter(valid).sort((a,b)=>b.day.localeCompare(a.day)).slice(0,retention)
   }catch{return []}
 }
 // Persist only aggregate numbers, dates and repeated signal categories.
 // The caller must opt in on a completed live session, never on an archive.
 function save(report){
   if(!valid(report))return false;
   try{
     const {rows,...summary}=report;
     if(!summary.latency){
       const old=history().find(r=>r.day===summary.day);
       if(old?.latency)summary.latency=old.latency
     }
     const list=history().filter(r=>r.day!==summary.day);
     list.push(summary);
     const data=JSON.stringify(list.sort((a,b)=>b.day.localeCompare(a.day)).slice(0,retention));
     if(localStorage.getItem(storageKey)!==data)localStorage.setItem(storageKey,data);
     return true
   }catch{return false}
 }
 return {compile,save,history}
})();
