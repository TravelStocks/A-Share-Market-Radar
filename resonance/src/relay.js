// A leader starts a watch, not a prediction. Only subsequent moves from
// that watch's baseline count. All views consume the same 3-second scan.
const Relay=(()=>{
 const windowSec=60,threshold=.8,follow=.4,epsilon=1e-9;
 const quorum=count=>Math.max(2,Math.ceil((count-1)/3));
 function gaveBack(price,base,peak){
   const gain=peak-base;
   return base>0&&gain>=.03-epsilon&&Three.pct(peak,base)>=threshold-epsilon&&price-base+epsilon<gain*.5
 }
 function isCore(r,plans){
   if(typeof r.core==='boolean')return r.core;
   if(r.priority==='leader')return true;
   const role=r.role||'';
   return plans.has(r.code)&&!plans.get(r.code).heldOnly||
     !/旧|前轮|过气|后排|非核心/.test(role)&&
     /核心|总龙|龙头|补涨龙|中军|情绪候选|前排|领涨|空间龙|^(高度|身位|高位|连板|情绪)$/.test(role)
 }
 // Complete tapes record changes only. A real-time endpoint must instead
 // have a timestamped observation, never a minute bar extended by the chart.
 // Only visit actual additional seconds within a cell. The chart still
 // has one state per cell, while events retain their exchange seconds.
 function moments(rows,i,now){
   const end=Three.at(i);
   let first=false,second=false;
   for(const r of rows){
     const t=r.bucket[i];
     if(r.history||r.quality[i]===2){
       if(t===end-2)first=true;
       if(t===end-1)second=true
     }
     const points=r.extra?.get(i)?.points;
     if(points)for(const [at] of points){
       if(at===end-2)first=true;
       if(at===end-1)second=true
     }
     if(first&&second)break
   }
   return first&&end-2<now?second&&end-1<now?[end-2,end-1,now]:[end-2,now]:
     second&&end-1<now?[end-1,now]:[now]
 }
 function sample(r,i,slack=0,until=Three.at(i)){
   if(i<0)return null;
   const t=Three.at(i),start=i>Three.mid?46800:34200;
   if(until<t){
     const q=Three.observedAt(r,i,until);
     if(q&&(r.history||slack||q.last>t-3))return {t:q.last,p:q.price};
     return null
   }
   if(r.history)return r.bucket[i]>=start&&r.p[i]>0?{t,p:r.p[i]}:null;
   for(let k=i;k>=0&&Three.at(k)>=start&&t-Three.at(k)<=slack;k--){
     if(r.quality[k]===2&&t-r.bucket[k]<=slack+2)return {t:r.bucket[k],p:r.p[k]}
   }
   return null
 }
 function scan(title,rows,plans,end,latest){
   const cores=rows.filter(r=>isCore(r,plans)),events=[],states=[];
   const needed=quorum(rows.length),cutoff=Three.toSec(latest);
   const last=new Map(),armed=new Map();
   const follows=(value,from,dir)=>dir*Three.pct(value,from)>=follow-epsilon&&Math.abs(value-from)>=.02-epsilon;
   let watch=null;
   if(!cores.length)return {cores,events,states,needed};
   function advance(i,now){
     // A 3s cell's closing time can be up to two seconds after the
     // actual quote. Expire on evidence time inside that last cell.
     if(watch&&now-watch.start>=windowSec+Three.step)watch=null;
     let best;
     for(const row of cores){
       const cur=sample(row,i,0,now);
       if(!cur||cur.t!==now||row.history&&row.bucket[i]!==now&&
         !row.extra?.get(i)?.points.some(([t])=>t===now))continue;
       const base=sample(row,i-5,3);
       // Use the preceding real second in this cell when available.
       const before=row.extra?.get(i)?.points.findLast(([t])=>t<now);
       const prev=before?{t:before[0],p:before[1]}:sample(row,i-1,3);
       if(!cur||!base||!prev||cur.t-base.t<12||cur.t-base.t>18||cur.t-prev.t>6)continue;
       const rate=Three.pct(cur.p,base.p),dir=Math.sign(rate),size=Math.abs(rate);
       if(size<threshold*.6)armed.delete(row.code);
       if(size<threshold-epsilon||Math.abs(cur.p-base.p)<.03-epsilon||
          (cur.p-prev.p)*dir<=0||armed.get(row.code)===dir||
          now-(last.get(dir)??-Infinity)<90||watch?.dir===dir)continue;
       if(!best||size>Math.abs(best.rate))best={row,rate,dir,cur,base}
     }
     if(best){
       const {row,rate,dir,cur,base}=best;
       // Exclude a member already moving by the follow threshold during
       // the leader's run. A simultaneous surge is not evidence of a lag.
       const peers=[];
       for(const r of rows){
         if(r.code===row.code)continue;
         const prior=sample(r,i-5,3),ref=sample(r,i,3,now);
         if(prior&&ref&&Math.abs(prior.t-base.t)<=3&&Math.abs(ref.t-cur.t)<=3&&
           !follows(ref.p,prior.p,dir))peers.push({row:r,ref,peak:ref.p})
       }
       const span=cur.t-base.t,kind=dir<0?'核心急跌':'核心急涨';
       const lead={type:'relay',time:Three.hms(cur.t),kind,j:3,theme:title,name:row.name,c:row.code,
         rate,span,dir,triggerPrice:cur.p,basePrice:base.p,change:Three.pct(cur.p,row.base),
         source:title+' · '+span+' 秒变动 '+rate.toFixed(2)+'% · 观察后续 60 秒'};
       events.push(lead);
       watch={row,start:cur.t,dir,base:base.p,price:cur.p,peak:cur.p,peers,lead};
       last.set(dir,now);armed.set(row.code,dir)
     }
     if(!watch)return;
     const {row,start,dir,base,price,peers,lead}=watch;
     const cur=sample(row,i,3,now);
     // The comparison baseline tolerates a neighbouring chart cell.
     // Simultaneous participants must be within one real sampling step.
     const stale=!cur||now-cur.t>Three.step;
     if(stale){
       if(now===Three.at(i)&&!sample(row,i,6,now)){watch=null;return}
     }else{
       if(dir>0)watch.peak=Math.max(watch.peak,cur.p);
       if(cur.t-start>windowSec||(cur.p-base)*dir+epsilon<Math.abs(price-base)*.5){watch=null;return}
     }
     // A later peak can lose support while the original launch still
     // holds. Keep observing, but only resume after regaining half.
     const paused=stale||dir>0&&gaveBack(cur.p,base,watch.peak);
     const followers=[];
     let comparable=0,latest=cur?.t;
     for(const peer of peers){
       const {row:r,ref}=peer;
       const q=sample(r,i,3,now);
       if(!q||now-q.t>Three.step||q.t<=start||q.t<=ref.t||q.t-start>windowSec)continue;
       // Leader gaps pause alerts, not the observation of peer highs.
       if(dir>0)peer.peak=Math.max(peer.peak,q.p);
       if(paused)continue;
       comparable++;latest=Math.max(latest,q.t);
       if(follows(q.p,ref.p,dir)&&!(dir>0&&gaveBack(q.p,ref.p,peer.peak)))
         followers.push({name:r.name,code:r.code,rate:Three.pct(q.p,ref.p),time:Three.hms(q.t)})
     }
     if(paused||now-start>windowSec&&latest<=Three.at(i)-Three.step)return;
     const spread=followers.length>=needed,age=latest-start;
     if(spread&&!watch.sent){
       const names=followers.map(f=>f.name).join('、');
       const kind=dir<0?'跟跌扩散':'跟涨扩散';
       const at=Math.max(cur.t,...followers.map(f=>Three.toSec(f.time)));
       events.push({...lead,kind,time:Three.hms(at),age:at-start,followers,comparable,
         change:Three.pct(cur.p,row.base),source:title+' · '+lead.name+' '+lead.time+' '+lead.kind+
           '后 '+(at-start)+' 秒，'+names+' 同向变动至少 '+follow+'%（可比 '+comparable+' 只）'});
       watch.sent=true;watch.firstAge=at-start
     }
     return {lead,followers,comparable,age,spread,firstAge:watch.firstAge}
   }
   for(let i=0;i<=end;i++){
     if(i===Three.mid+1){watch=null;last.clear();armed.clear()}
     for(const t of moments(rows,i,Math.min(Three.at(i),cutoff)))states[i]=advance(i,t)
   }
   return {cores,events,states,needed}
 }
 function compile(market,clock,plans,end=market.end){
   const groups=new Map(),events=[];
   for(const [title,sets] of market.groups){
     if(!sets[3])continue;
     const group=scan(title,sets[3],plans,market.end,market.latest);
     for(const e of group.events){
       e.i=Math.min(end,clock.index(e.time,true));
       events.push(e)
     }
     groups.set(title,group)
   }
   const slot=i=>i===end?market.end:Three.index(clock.times[i]);
   const state=(title,i)=>groups.get(title)?.states[slot(i)];
   // Count the same live evidence used for a spread. The extra slack
   // allowed when looking up a comparison baseline is not freshness.
   function quoted(title,i){
     const k=slot(i),now=i===end?Three.toSec(market.latest):Three.at(k);
     let n=0;
     for(const row of groups.get(title).cores)if(Three.observedAt(row,k,now))n++;
     return n
   }
   return {groups,events,state,quoted}
 }
 return {compile,scan,isCore,threshold,follow,windowSec,gaveBack,moments,quorum}
})();
