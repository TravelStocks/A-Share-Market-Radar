// Descriptive follow-up only. The live detectors never consume this report.
// Measure each original core against its own price at the signal, without
// substituting a later starter or an end-of-day winner.
const PhaseReview=(()=>{
 const spans=[1,5,15];
 const kinds=['强回流','回流启动','题材启动','水下修复','题材分歧','核心回落','核心跌停','集体退潮','题材退潮','周期禁做'];
 function compile(market,cycle,events,asof){
   const cutoff=Math.min(Three.toSec(asof),Three.toSec(market.latest));
   const rows=[],seen=new Set(),last=new Map();
   const price=(r,t)=>Three.observedAt(r,Three.index(Three.hms(t),true),t)?.price??null;
   for(const e of events){
     if(!kinds.includes(e.kind)||!e.time||!e.theme||!cycle.groups.has(e.theme))continue;
     const t=Three.toSec(e.time);
     if(t>cutoff||t<34200||t>41400&&t<46800||t>54000)continue;
     const id=JSON.stringify([e.theme,e.time,e.kind]);
     if(seen.has(id))continue;
     seen.add(id);
     const source=market.groups.get(e.theme)[3],core=cycle.groups.get(e.theme).monitors;
     const codes=new Set(core.map(r=>r.code)),end=t<=41400?41400:54000;
     const stocks=source.map(r=>({code:r.code,name:r.name,core:codes.has(r.code),base:price(r,t),
       source:r.history?'分笔':'采样',changes:[]}));
     const windows=spans.map(minutes=>{
       const at=t+60*minutes;
       const status=at>end?'short':at>cutoff?'pending':'ready';
       let n=0,up=0,down=0,sum=0,follow=0,advancing=0;
       for(let k=0;k<stocks.length;k++){
         const stock=stocks[k];
         const current=status==='ready'&&stock.base?price(source[k],at):null;
         const change=current?Three.pct(current,stock.base):null;
         stock.changes.push(change);
         if(change==null)continue;
         if(stock.core){
           n++;sum+=change;
           if(change>1e-8)up++;else if(change< -1e-8)down++
         }else{
           follow++;
           if(change>1e-8)advancing++
         }
       }
       const mean=n>0&&n===codes.size?sum/n:null;
       return {minutes,status:status==='ready'&&mean==null?'missing':status,mean,n,up,down,follow,advancing}
     });
     rows.push({id,kind:e.kind,time:e.time,t,theme:e.theme,focus:e.focus,reason:e.reason,
       observedOnly:!!e.observedOnly,recovering:!!e.recovering,core:codes.size,rear:source.length-codes.size,stocks,windows})
   }
   rows.sort((a,b)=>b.t-a.t);
   // Events in the same second are simultaneous. Do not claim one
   // preceded another or use later events beyond the replay cursor.
   for(const row of rows){
     const next=last.get(row.theme);
     if(next?.t===row.t)row.next=next.next;
     else if(next&&!(row.t<=41400&&next.t>=46800))
       row.next={kind:next.kind,time:next.time,seconds:next.t-row.t};
     last.set(row.theme,row)
   }
   return rows
 }
 function summary(rows){
   const full=rows.map(r=>r.windows[1]).filter(w=>w.status==='ready');
   return {n:full.length,up:full.filter(w=>2*w.up>w.n).length,down:full.filter(w=>2*w.down>w.n).length}
 }
 return {compile,kinds,summary}
})();
