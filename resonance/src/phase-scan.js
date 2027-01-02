// Compare all participants against a common observation, never a collection
// of different intraday lows. Everything here uses the native 3-second clock.
const PhaseScan=(()=>{
 const eps=1e-9,windows=[1,2,5,10,20],hold=9,impulse=.8,minImpulse=.03;
 const launch='题材启动',split='题材分歧',returning='回流启动',strong='强回流',bounce='水下修复',pullback='核心回落';
 function scan(title,rows,cores,market,cycle,pressure,options,relay){
   const states=[],events=[],reversals=[],n=rows.length,c=cores.length,rear=n-c;
   if(!c||n<3)return {states,events,reversals};
   const ids=new Set(cores.map(r=>r.code)),tracks=rows.map(r=>({r,core:ids.has(r.code),
     monitor:r.priority==='risk'&&r.core!==false,last:-Infinity}));
   const breadth=Math.max(3,Math.floor(n/2)+1),confirmed=Math.max(3,Math.ceil(2*n/3));
   const side=Math.max(2,Math.ceil(n/4));
   const neededRear=Math.min(rear,Math.max(2,Math.ceil(rear/2)));
   const limit=Three.toSec(market.latest);
   const prior=options.priorSplit?.(title);
   let weak=prior?{i:0,at:34200,why:'前日分歧'}:null;
   let divided=null,splitBase=null,calm=null,wave=null,lastUp=-Infinity,opened=false,lastStart;
   let barrier=-1,warning=null,rising=null,rearRisk=null,recheck=null,afterSplit=null;
   const dispersed=(best,worst,lagging)=>best>=3-eps&&best-worst>=6-eps&&lagging>=Math.ceil(c/3);
   // A complete trade tape stores changes only. A minute bar or a price
   // extended for drawing must never fill in for a missing observation.
   function observe(i,start){
     let count=0,coreCount=0,green=0,corePositive=false,deep=false,latest=0,earliest=Infinity;
     let best=-Infinity,worst=Infinity,lagging=0,complete=true,fresh=false,missingMonitor=false;
     const boundary=Math.min(Three.at(i),limit);
     for(const x of tracks){
       const r=x.r;
       x.ok=r.base>0&&r.bucket[i]>=start&&Three.recent(r,i,boundary);
       if(!x.ok){if(x.monitor)missingMonitor=true;continue}
       const t=r.history?boundary:r.bucket[i],held=!r.history&&r.quality[i]===3;
       x.held=held;
       const extra=r.extra?.get(held?i-1:i);
       if(!held)fresh=true;
       // A second distinct print in the previous cell is evidence of
       // sampling jitter. An ordinary carry cannot bridge a positive move.
       const first=held||!extra?.jitter?t:extra.first;
       if(x.slot!==i-1||first-x.last>=6)x.continuous=i;
       if(held&&!extra?.jitter){x.continuous=i+1;complete=false;if(x.monitor)missingMonitor=true}
       if(first-x.last>6)x.since=i;
       x.slot=i;x.last=t;count++;
       if((x.core||x.monitor)&&(r.v[i]<=-5+eps||!held&&!extra?.unchangedQuote&&extra?.low<=r.base*.95+eps))deep=true;
       if(x.core){
         const v=r.v[i];
         coreCount++;
         if(v>0)corePositive=true;
         best=Math.max(best,v);worst=Math.min(worst,v);
         if(v<=-2+eps)lagging++
       }
       if(r.v[i]>0)green++;
       latest=Math.max(latest,t);earliest=Math.min(earliest,t)
     }
     // A sealed leader can stay flat for hours while the other anchors
     // diverge. A wide cross-sectional split requires losses as well as gains.
     const spread=dispersed(best,worst,lagging);
     return {enough:fresh&&count>=confirmed&&coreCount===c,full:complete&&count===n,green,corePositive,deep,missingMonitor,latest,earliest,spread}
   }
   // Negative k is exclusively the previous close. Only use it for an
   // opening gap or an already pronounced split between current core quotes.
   function compare(i,k,frame,baseline){
     const open=k<0,lead=open?1.5:impulse,follow=open ? .6 : .4;
     let up=0,down=0,cu=0,cd=0,fastUp=0,fastDown=0,max=0,count=0,known=0,gap=false;
     for(let idx=0;idx<tracks.length;idx++){
       const x=tracks[idx],r=x.r;
       x.rate=null;
       if(!(frame?frame[idx].ok:x.ok))continue;
       if(baseline?!baseline[idx].ok:!open&&(x.since>k||!Three.recent(r,k,Three.at(k))))continue;
       const base=baseline?baseline[idx].price:open?r.base:r.p[k];
       if(!(base>0))continue;
       if(open?x.continuous>i:x.continuous>k)gap=true;
       count++;if(x.core)known++;
       const p=frame?frame[idx].price:r.p[i],rate=Three.pct(p,base);
       if(Math.abs(rate)<follow-eps||Math.abs(p-base)<.02-eps)continue;
       const fast=Math.abs(rate)>=lead-eps&&Math.abs(p-base)>=minImpulse-eps;
       x.rate=rate;
       if(rate>0){
         up++;
         if(x.core){cu++;if(fast)fastUp++;max=Math.max(max,rate)}
       }else{
         down++;
         if(x.core){cd++;if(fast)fastDown++}
       }
     }
     const enough=known===c&&count>=confirmed;
     // The same shock can land in adjacent cells for different symbols.
     // Accept opposite core shocks even when a third anchor is flat.
     const opposed=!open&&i-k<=2&&fastUp&&fastDown||fastUp&&down>=side||fastDown&&up>=side;
     const clash=enough&&opposed;
     const rise=enough&&!gap&&k>=barrier&&!cd&&!clash&&fastUp>0&&cu>=Math.ceil(c/2)&&
       up>=breadth&&up-cu>=neededRear&&down*4<n;
     const fall=enough&&!clash&&fastDown>0&&down>=breadth;
     const decisive=rise&&count===n&&fastUp>=Math.min(c,2)&&max>=1-eps&&up>=confirmed&&!down;
     return {k,up,down,cu,max,clash,rise,fall,lead,decisive,count,fastUp,fastDown}
   }
   // At a staggered baseline a slightly older, lower quote can supply
   // the second fast leader by itself. Recheck with the first observation
   // just across that boundary, but never use the launch itself or later
   // quotes as a baseline. A complete change tape needs no such bracket.
   function leaderMoves(a,launchSlot,frame){
     if(a.k<0||a.k+1>launchSlot)return {fast:a.fastUp,top:a.max};
     const k=a.k,edge=Math.max(...tracks.map(({r})=>r.history?Three.at(k):r.bucket[k]));
     let fast=0,top=0;
     for(const [j,x] of tracks.entries()){
       if(!x.core||!(x.rate>0))continue;
       const r=x.r,at=r.bucket[k];
       let base=r.p[k];
       if(!r.history&&at<edge&&r.quality[k+1]===2){
         const first=r.extra?.get(k+1)?.points[0];
         const after=first?.[0]??r.bucket[k+1];
         // The first extra price can precede the launch even in its
         // own slot. Bracket only if no core had accelerated by then
         // and this stock has another observation in the slot.
         const prior=k+1<launchSlot||first&&after<r.bucket[k+1]&&!anchors.some(other=>{
           const q=Three.observedAt(other,k+1,after),p=other.p[k];
           return q&&p>0&&q.price-p>=minImpulse-eps&&Three.pct(q.price,p)>=a.lead-eps
         });
         if(prior&&after-at<=Three.step)base=Math.max(base,first?.[1]??r.p[k+1])
       }
       const p=frame?frame[j].price:r.p[x.slot],rate=Three.pct(p,base);
       if(rate>=a.lead-eps&&p-base>=.03-eps)fast++;
       top=Math.max(top,rate)
     }
     return {fast,top}
   }
   function verifyLeaders(a,launchSlot,frame){
     if(!a.decisive)return;
     const {fast,top}=leaderMoves(a,launchSlot,frame);
     if(fast<Math.min(2,c)||top<1-eps){a.decisive=false;a.skew=true}
   }
   // Explain the first unmet condition from the same comparison used
   // by the detector. Never advance a hold from a wall-clock timer.
   function pending(a,f,ready){
     if(a.skew)return '起点报价错时，等待核心涨幅再次达标';
     if(a.count<n)return '可比报价 '+a.count+'/'+n+'，等待补齐';
     if(a.down)return '仍有 '+a.down+' 只同窗走弱';
     const needed=Math.min(c,2);
     if(a.fastUp<needed)return '急涨核心 '+a.fastUp+' 只，需 '+needed+' 只';
     if(a.max<1-eps)return '核心领涨幅度不足 1%';
     if(a.up<confirmed)return '跟涨不足，需 '+confirmed+' 只同步走强';
     if(f.green*2<=n)return '仅 '+f.green+'/'+n+' 只高于昨收，需过半';
     return '广度守稳 '+Math.max(0,f.earliest-(ready??f.latest))+'/'+hold+' 秒'
   }
   function describe(kind,a,since,why,f,ready,frame){
     const bad=kind===split;
     const leaders=[];
     for(const {r,core,rate,monitor} of tracks){
       if(!bad&&monitor&&!core)continue;
       if(rate==null||!bad&&rate<0||!core&&(r.core===false||Math.abs(rate)<a.lead-eps))continue;
       leaders.push({code:r.code,name:r.name,rate,core})
     }
     leaders.sort((x,y)=>Number(y.core)-Number(x.core)||Math.abs(y.rate)-Math.abs(x.rate));
     const list=leaders.slice(0,3);
     const moves=list.map(x=>x.name+(x.rate>0?' +':' ')+x.rate.toFixed(2)+'%').join('、');
     const scope=a.k<0?'较昨收':'较 '+(a.from||Three.times[a.k]);
     const support=rear?'后排 '+(a.up-a.cu)+'/'+rear+' 跟涨':
       n===3?'三核心共振，后排未覆盖':'核心组共振，后排未覆盖';
     const recovering=!!warning&&!bad;
     const stage=recovering?'回落风险未解除，等待守稳 15 秒 · ':kind===bounce?'核心尚未翻红 · ':
       kind===returning?pending(a,f,ready)+' · ':'';
     // A risk can be visible with one anchor up to three seconds behind.
     // Identify these prices so a staggered comparison isn't read as simultaneous.
     const lag=[];
     if(bad)for(const [j,x] of tracks.entries()){
       const q=frame?frame[j]:x;
       if(x.core&&q.ok&&(frame?q.last<Three.toSec(since):q.held))lag.push(x.r.name+' '+Three.hms(q.last))
     }
     const reason=(lag.length?'沿用上次报价 '+lag.join('、')+'，等待更新 · ':'')+stage+why+' · '+scope+' '+moves+' · '+a.up+'/'+n+' 只走强，'+
       (bad?a.down+' 只走弱':support);
     return {kind,reason,since,leaders:list,focus:list[0]?.code,unknown:false,recovering,
       staggered:!!f&&f.earliest<f.latest}
   }
   function emit(i,state){
     events.push({...state,theme:title,time:state.since,i})
   }
   // Short windows stop at launch, so flat leaders can look neutral
   // when the rear suddenly turns against the original group move.
   // Check that same baseline before retiring the positive signal.
   function opposing(i,at,frame,ref){
     if(!ref||at-ref.at>90||ref.until!=null&&at>ref.until)return;
     const a=compare(i,ref.k,frame);
     // A single leader plunging against flat peers keeps the named
     // core warning. Require a group of actual decliners for this path.
     if(!a.clash||!a.fastUp||a.down<side)return;
     return a
   }
   function waveSplit(i,at,frame){
     // The first declining stock may already have cancelled strength.
     // The risk watch still has the group's original common reference.
     const ref=wave||rising,a=opposing(i,at,frame,ref);
     if(!a)return;
     splitBase={k:ref.k,at:ref.at};
     const state=describe(split,a,Three.hms(at),'本轮核心与同组个股分化',null,null,frame);
     const down=tracks.filter(x=>x.rate<0&&!state.leaders.some(v=>v.code===x.r.code));
     if(down.length)state.reason+=' · 走弱股 '+down.sort((x,y)=>x.rate-y.rate).slice(0,3).map(x=>x.r.name).join('、');
     return state
   }
   // A late follower cannot substitute for the leader that already
   // retraced. Seed each peak from the *same* comparison interval,
   // including the period before a theme first qualified as a group.
   function peaks(i,k,book){
     const first=!book;
     book??=tracks.map(({r})=>({base:k<0?r.base:r.p[k],peak:0}));
     for(const [idx,x] of tracks.entries()){
       const r=x.r,b=book[idx];
       b.lost=false;
       if(!(b.base>0)||!x.ok)continue;
       for(let j=first?k+1:i;j<=i;j++){
         if(!r.history&&r.quality[j]!==2)continue;
         const extra=r.extra?.get(j),peak=Math.max(r.p[j],extra?.high||0);
         if(peak>b.peak||peak===b.peak&&r.p[j]===peak){
           b.peak=peak;b.slot=j;
           b.at=extra?.high>r.p[j]?extra.highAt:r.history?Math.min(Three.at(j),limit):r.bucket[j]
         }
       }
       b.lost=Relay.gaveBack(r.p[i],b.base,b.peak)
     }
     return book
   }
   // A follower that gave back more than half its impulse no longer
   // contributes breadth, even if still green relative to the old base.
   function supported(a,book,frame){
     for(const [idx,x] of tracks.entries()){
       const b=book[idx];
       if(!b.lost||frame&&!frame[idx].ok)continue;
       if(x.core)return b.slot;
       if(x.rate>0){a.up--;x.rate=null}
     }
     a.rise&&=a.up>=breadth&&a.up-a.cu>=neededRear;
     a.decisive&&=a.rise&&a.up>=confirmed;
     return -1
   }
   // A quote a second before the comparison window can be so low that
   // it hides a leader giving back half the move. Check the next actual
   // quote inside the window, before the peak. Only accept a split when
   // the same core has reversed and the others moved against it from
   // a single observed instant. Never start a rally from this test.
   function staggeredLoss(i,t,k,book){
     if(k<0||book.some((b,j)=>tracks[j].core&&b.lost))return;
     const start=Three.at(k),span=Three.at(i)-start;
     let changed=false;
     for(const [j,x] of tracks.entries()){
       const {r}=x,b=book[j];
       if(!x.core||r.history||!x.ok||x.held||t-r.bucket[k]<=span||
          r.quality[k]!==2||r.quality[k+1]!==2||!(b.slot>k+1&&b.slot<i)||
          Three.pct(r.p[i],b.peak)>-impulse+eps)continue;
       const [at,price]=r.extra?.get(k+1)?.points[0]||[r.bucket[k+1],r.p[k+1]];
       if(at<=start||at-r.bucket[k]>Three.step||!Relay.gaveBack(r.p[i],price,b.peak))continue;
       // An earlier sell-off followed by a rebound is not a new low
       // against today's late starters. Require a fresh downside leg.
       let low=Infinity;
       for(let u=b.slot;u<=i;u++){
         if(u<i&&r.quality[u]===2)low=Math.min(low,r.p[u]);
         for(const [when,p] of r.extra?.get(u)?.points||[])
           if(when>b.at&&when<r.bucket[i])low=Math.min(low,p)
       }
       if(!(r.p[i]<low-eps))continue;
       const base=snapshot(b.slot,b.at);
       if(base.known!==n||base.frame[j].price!==b.peak)continue;
       const a=compare(i,b.slot,null,base.frame);
       changed=true;
       if(x.rate<=-impulse+eps&&a.clash&&a.fastUp&&a.fastDown){
         a.from=Three.hms(b.at);
         return a
       }
     }
     if(changed)compare(i,k)
   }
   function rearSplit(i,book,frame){
     if(rear<2)return;
     let fast=Infinity;
     const steady=[],losses=[];
     for(const [idx,x] of tracks.entries()){
       const r=x.r,b=book[idx];
       const q=frame?frame[idx]:x;
       if(!q.ok||q.held||!(b.base>0))continue;
       const p=frame?q.price:r.p[i];
       if(x.core){
         if(b.lost)return;
         const rate=Three.pct(p,b.base);
         if(rate>=Relay.follow-eps&&p-b.base>=.02-eps)steady.push(q.last);
         if(rate>=Relay.threshold-eps&&p-b.base>=.03-eps)fast=Math.min(fast,q.last)
       }else if(b.lost&&b.peak-p>=.03-eps){
         const rate=Three.pct(p,b.peak);
         if(rate<=-Relay.threshold+eps)losses.push({code:r.code,name:r.name,rate,core:false,time:q.last})
       }
     }
     if(!Number.isFinite(fast)||steady.length<Math.ceil(c/2)||losses.length<neededRear)return;
     // Later, unrelated quotes in this cell must not move the alarm clock.
     steady.sort((a,b)=>a-b);losses.sort((a,b)=>a.time-b.time);
     const at=Math.max(fast,steady[Math.ceil(c/2)-1],losses[neededRear-1].time);
     losses.sort((a,b)=>a.rate-b.rate);
     const leaders=losses.slice(0,3);
     const reason=steady.length+'/'+c+' 只核心仍走强 · 后排 '+losses.length+'/'+rear+' 只回吐过半 · 较本轮各自高点 '+
       leaders.map(x=>x.name+' '+x.rate.toFixed(2)+'%').join('、');
     return {kind:split,reason,leaders,focus:leaders[0].code,unknown:false,since:Three.hms(at)}
   }
   const anchors=tracks.filter(x=>x.core).map(x=>x.r);
   function possible(i,k){
     for(const r of anchors)if(Math.abs(r.p[i]-r.p[k])>=minImpulse-eps&&
        Math.abs(Three.pct(r.p[i],r.p[k]))>=impulse-eps)return true;
     return false
   }
   function rolling(i,start,frame){
     let previous=-1;
     for(const span of windows){
       const k=Math.max(start,i-span);
       if(k===i||k===previous||wave&&k<wave.i)break;
       previous=k;
       // Every rolling outcome needs a fast core. Intracell paths,
       // opening gaps and cross-sectional splits have their own prices.
       if(!frame&&!possible(i,k))continue;
       const x=compare(i,k,frame);
       // The final three seconds may move in unison even when the
       // same two anchors are still sharply opposed over six seconds.
       if(span===1&&!x.clash&&(x.fall||x.rise)&&k>start&&(!wave||k>wave.i)){
         const longer=compare(i,k-1,frame);
         if(longer.clash&&longer.fastUp&&longer.fastDown)return longer;
         compare(i,k,frame) // restore the short-window rates for describe()
       }
       if(x.clash||x.fall||x.rise&&!wave&&(!weak||k>=weak.i))return x
     }
   }
   function snapshot(i,at,book){
     let green=0,positive=false,known=0,coreCount=0,best=-Infinity,worst=Infinity,lagging=0;
     const frame=tracks.map(({r,core},idx)=>{
       const q=r.base>0&&Three.observedAt(r,i,at);
       if(!q)return {ok:false};
       known++;
       if(q.price>r.base){green++;if(core)positive=true}
       if(core){
         coreCount++;
         const v=Three.pct(q.price,r.base);
         best=Math.max(best,v);worst=Math.min(worst,v);
         if(v<=-2+eps)lagging++
       }
       if(book){
         const b=book[idx];
         b.peak=Math.max(b.peak,q.price);b.lost=Relay.gaveBack(q.price,b.base,b.peak)
       }
       return {ok:true,...q}
     });
     return {frame,green,positive,known,coreCount,enough:known>=confirmed&&coreCount===c,spread:dispersed(best,worst,lagging)}
   }
   // Retain actual off-grid core times for six seconds. A brief high
   // can be a starting price as well as an endpoint. Both anchors
   // must move against *one* common snapshot, not separate extrema.
   const offsets=[];
   function retainOffsets(i,start){
     const end=Three.at(i);
     if(i===start){offsets.length=0;return}
     while(offsets.length&&offsets[0].at<end-8)offsets.shift();
     if(c<2)return;
     for(const at of Relay.moments(anchors,i,end))if(at<end&&at<=limit)offsets.push({at,i})
   }
   function offsetSplit(i,at,frame){
     for(let j=offsets.length-1;j>=0;j--){
       const ref=offsets[j];
       if(ref.at>=at)continue;
       if(at-ref.at>6)break;
       const base=ref.sample??=snapshot(ref.i,ref.at);
       if(!base.enough)continue;
       const a=compare(i,ref.i,frame,base.frame);
       if(!a.clash||!a.fastDown||!a.fastUp)continue;
       // Do not extend an old split on a later unrelated refresh.
       const prev=snapshot(i,at-1);
       if(prev.enough){
         const old=compare(i,ref.i,prev.frame,base.frame);
         if(old.clash&&old.fastUp&&old.fastDown)continue;
         compare(i,ref.i,frame,base.frame)
       }
       a.from=Three.hms(ref.at);
       return describe(split,a,Three.hms(at),'核心同窗反向急动',null,null,frame)
     }
   }
   // A partial snapshot cannot start or confirm a hold. It can disprove
   // one if even the best possible missing quotes cannot restore it.
   // Check the same anchor, follower and give-back rules as a full frame.
   function disprovesHold(i,{frame,green,positive,known,coreCount},book){
     const missing=n-known,missingCore=c-coreCount;
     if((green+missing)*2<=n||!missingCore&&!positive)return true;
     const a=compare(i,wave.k,frame);
     if(a.down||supported(a,book,frame)>=0)return true;
     if(a.count!==known)return false; // Some comparison prices are absent too.
     // Missing followers must not waive the staggered baseline check
     // for leaders that *are* observable. Give missing cores full credit.
     const {fast,top}=leaderMoves(a,wave.i,frame);
     return fast+missingCore<Math.min(c,2)||!missingCore&&top<1-eps||
       a.cu+missingCore<Math.ceil(c/2)||a.up+missing<confirmed||
       a.up-a.cu+missing-missingCore<neededRear
   }
   // A new wave has no wave.ready yet. Recheck its earlier prints
   // against the closing signal's own baseline and the peaks known
   // at each instant. The close still decides whether to emit a signal.
   function firstHold(i,k,start,close){
     const book=peaks(i-1,k);
     let ready=null;
     for(const at of Relay.moments(rows,i,close)){
       if(at===close)break;
       const {frame,green,positive,known,spread}=snapshot(i,at,book);
       if(at<start||known<n||spread||!positive||green*2<=n||frame.some(q=>q.last<=Three.at(i)-Three.step)){
         ready=null;continue
       }
       const a=compare(i,k,frame),lost=supported(a,book,frame);
       verifyLeaders(a,i,frame);
       if(lost<0&&a.decisive)ready??=at;
       else ready=null
     }
     compare(i,k); // restore closing rates for the alert and its leader list
     return ready??close
   }
   // A lost leader can be observed one quote before a second follower.
   // Recheck the very same peak for one polling interval, using current
   // prices for everyone. Do not combine non-overlapping extremes.
   function fromPeak(i,at,frame){
     if(!recheck||recheck.i!==i-1||at>recheck.until)return;
     const {idx,peak,base,k}=recheck;
     const p=frame?frame[idx].price:tracks[idx].r.p[i];
     if(!Relay.gaveBack(p,base,peak))return;
     const a=compare(i,k,frame);
     if(a.clash)return describe(split,a,Three.hms(at),'前排回吐后同组分化',null,null,frame)
   }
   // Two different lows in the same chart cell need not be simultaneous.
   // Observe each earlier instant before updating the peaks. A qualifying
   // instant may start the hold. Only a complete close can confirm it.
   function between(i,start,now,opening){
     if(i===start||now<=Three.at(i)-2)return;
     const ordered=Relay.moments(rows,i,now);
     if(ordered.length===1)return;
     ordered.pop();
     let book=rising?.peaks.map(b=>({...b}));
     // After a split the rising wave has retired, but its rear peaks
     // still govern the quiet period. Check each real instant without
     // carrying its low into the close or emitting a duplicate split.
     const settling=divided&&calm!=null&&rearRisk?.map(b=>({...b}));
     for(const at of ordered){
       if(settling&&calm!=null){
         const sample=snapshot(i,at,settling);
         if(sample.enough&&rearSplit(i,settling,sample.frame))calm=null
       }
       const sampled=snapshot(i,at,book);
       const {frame,green,positive,known,enough,spread}=sampled;
       const recurring=divided&&enough&&opposing(i,at,frame,splitBase);
       if(recurring)calm=null;
       const opposition=enough&&waveSplit(i,at,frame);
       if(known<n&&wave?.ready!=null&&disprovesHold(i,sampled,book)){
         wave.ready=null;
         if(wave.state.kind===strong)wave=null
       }
       if(!enough)continue;
       const peakRisk=fromPeak(i,at,frame);
       if(peakRisk)return peakRisk;
       const retreat=book&&rearSplit(i,book,frame);
       if(retreat){rearRisk=book;return retreat}
       const conflict=offsetSplit(i,at,frame);
       if(conflict)return conflict;
       if(opposition)return opposition;
       // The first split can precede any rising wave. Only use prices
       // known at this instant, never independent highs and lows.
       let signal=spread||!opened&&at<=34206?compare(i,-1,frame):null;
       if(!spread&&!signal?.rise&&!signal?.fall&&!signal?.clash)signal=rolling(i,start,frame);
       // A group may first qualify and then reverse before this slot
       // closes. Record only the earliest verified starting instant.
       // This is a lower bound for risk comparisons, never a buy signal.
       if(opening&&opening.at==null&&!spread&&known===n&&positive&&signal?.rise&&
          (weak||at-lastUp>=90)){
         opening.at=at;opening.kind=weak?returning:launch;
         opening.participants=tracks.map(x=>x.core&&x.rate>0);
         // Start watching the actual participants now, even if a later
         // pullback will prevent a positive label at the close. Never
         // seed with the high or the closing price of the entire slot.
         if(rear>=2)book=opening.book=frame.map((q,j)=>{
           const r=tracks[j].r;
           return {base:signal.k<0?r.base:r.p[signal.k],peak:q.price,slot:i,at:q.last}
         })
       }
       if(spread||signal?.clash){
         // This recurrence has already reset the original split. A
         // complete, quiet close can now be the first sample of a new
         // hold, even if a rolling window also found the same dip.
         if(recurring&&!spread&&signal.k===splitBase.k)continue;
         // A shifted comparison baseline alone must not restart the
         // calm clock when an unrelated symbol refreshes mid-cell.
         const hit=describe(split,signal,Three.hms(at),spread?'核心强弱分化':'核心与同组个股分化',null,null,frame);
         const prev=snapshot(i,at-1);
         if(!prev.enough||!(spread?prev.spread:compare(i,signal.k,prev.frame).clash))return hit
       }
       if(wave&&known===n){
         const a=compare(i,wave.k,frame);
         const lost=supported(a,book);
         verifyLeaders(a,wave.i,frame);
         if(lost>=0||!a.decisive||!positive||green*2<=n){
           wave.ready=null;
           if(wave.state.kind===strong)wave=null
         }else if(wave.state.kind===returning)wave.ready??=at
       }
     }
     if(opening?.book&&now>opening.at){
       const close=snapshot(i,now,book);
       const retreat=close.enough&&rearSplit(i,book,close.frame);
       if(retreat){rearRisk=book;return retreat}
     }
   }
   // Compare each anchor with its own observations. Two flat winners
   // must not conceal a third anchor giving back its entire impulse.
   function losses(i,track,until=Infinity,following=false){
     const hits=[];
     for(const [idx,x] of tracks.entries()){
       if(!x.core||!x.ok||x.held)continue;
       if(following&&warning.hits.some(h=>h.r===x.r&&h.at>=track.at))continue;
       const r=x.r,now=x.last,extra=r.extra?.get(i);
       const close=r.bucket[i]>=Three.at(i)-2?r.bucket[i]:now;
       // Start with the price actually in force when the group rose.
       // A different anchor may complete the move one second later.
       // Ignore older prints already replaced in the launch cell.
       let since=track.at;
       if(r.bucket[track.i]<=since)since=r.bucket[track.i];
       else for(const [at] of r.extra?.get(track.i)?.points||[]){
         if(at>track.at)break;
         since=at
       }
       let hit;
       function check(peak,from,price,at){
         if(from<since||at>until)return;
         const minMove=at-from<=4 ? .02 : .03;
         if(!(peak>price)||at<=from||at-from>15||peak-price<minMove-eps)return;
         const rate=Three.pct(price,peak);
         if(rate>-Relay.threshold+eps)return;
         const half=(peak+price)/2;
         if(hit){
           hit.half=Math.max(hit.half,half);
           if(hit.at<at||hit.at===at&&hit.rate<=rate)return
         }
         hit={r,at,rate,span:at-from,half:hit?.half??half}
       }
       // Process points in timestamp order. A higher closing price must
       // not erase an earlier peak followed by a sharp drop in this cell.
       function fromPrice(price,at){
         if(extra)for(const [t,v] of extra.points)check(price,at,v,t);
         check(price,at,r.p[i],close)
       }
       // A peer completes the launch before this participant's first
       // update. Its dip can vanish before the close. Use only the price
       // still active at launch, never a previous high or a minute bar.
       const prev=track.i-1;
       const after=r.extra?.get(track.i)?.first??r.bucket[track.i];
       if(track.participants?.[idx]&&after>track.at&&
          prev>=0&&prev!==Three.mid&&Three.recent(r,prev,track.at)){
         since=r.history?Three.at(prev):r.bucket[prev];
         fromPrice(r.p[prev],since)
       }
       for(let k=i-1;k>=Math.max(track.i,i-5);k--){
         if(!r.history&&r.quality[k]!==2)continue;
         const old=r.extra?.get(k);
         // The highest print may have aged out of the rolling window
         // while a later price in the same slot is still eligible.
         fromPrice(r.p[k],r.history?Three.at(k):r.bucket[k]);
         if(old&&!old.unchangedQuote)for(const [at,price] of old.points)fromPrice(price,at)
       }
       if(extra)for(const [from,peak] of extra.points){
         for(const [at,v] of extra.points)if(at>from)check(peak,from,v,at);
         check(peak,from,r.p[i],r.bucket[i])
       }
       // Use the peak as it stood before this cell. A later rebound
       // cannot erase an earlier loss or supply a peak for it. After
       // a new high, any further fall in this cell is a rapid one.
       const b=track.peaks?.[idx];
       if(b&&now-b.at>15){
         for(const [at,price] of [...(extra?.points||[]),[close,r.p[i]]]){
           if(at>until||price>=b.peak||hit&&hit.at<=at)break;
           if(at-b.at<=15||b.peak-price<.03-eps||!Relay.gaveBack(price,b.base,b.peak))continue;
           const rate=Three.pct(price,b.peak);
           if(rate<=-Relay.threshold+eps){
             hit={r,at,span:at-b.at,rate,half:Math.max(hit?.half||0,(b.peak+price)/2),gradual:true};
             break
           }
         }
       }
       if(hit)hits.push(hit)
     }
     return hits
   }
   function reversal(i,monitor,tails){
     // A provisional rebound can run inside an earlier 15 s watch.
     // Check both baselines independently. A duplicate loss must keep
     // its earliest time, worst same-second rate and higher repair line.
     const hits=monitor?losses(i,monitor,monitor.until):[];
     const current=hits.length?Math.min(...hits.map(h=>h.at)):null;
     let first=current??Infinity,kind=monitor?.kind;
     for(const {track,until} of tails)for(const h of losses(i,track,until,true)){
       if(h.at<first){first=h.at;kind=track.kind}
       const index=hits.findIndex(v=>v.r===h.r);
       if(index<0){hits.push(h);continue}
       const old=hits[index];
       if(h.at<old.at||h.at===old.at&&h.rate<old.rate)hits[index]=h;
       hits[index].half=Math.max(old.half,h.half)
     }
     if(!hits.length)return null;
     hits.sort((a,b)=>a.rate-b.rate);
     const leaders=hits.map(h=>({code:h.r.code,name:h.r.name,rate:h.rate,core:true}));
     const reason=kind+'中断 · '+hits.length+'/'+c+' 只核心回落 · '+(hits.some(h=>h.gradual)?'累计回吐过半 · ':'')+
       hits.slice(0,3).map(h=>h.r.name+' '+h.span+' 秒 '+h.rate.toFixed(2)+'%').join('、');
     // One anchor suffices. A second fall in the same cell cannot
     // move the first warning forward and shorten the reported delay.
     const state={kind:pullback,since:Three.hms(first),reason,
       leaders:leaders.slice(0,3),focus:leaders[0].code,rate:leaders[0].rate,unknown:false};
     if(monitor)tails.push({track:monitor,until:(current??first)+15});
     return {hits,state,tails}
   }
   function stillWeak(i){
     let missing=false,ready=true;
     for(const h of warning.hits){
       const r=h.r,t=r.history?Math.min(limit,Three.at(i)):r.bucket[i];
       const valid=r.p[i]>0&&t>=(i>Three.mid?46800:34200)&&(r.history||r.quality[i]===2);
       if(!valid||t-h.last>5||r.p[i]<h.half-eps||r.extra?.get(i)?.low<h.half-eps)h.recovered=null;
       if(!valid)missing=true;
       else{
         if(r.p[i]>=h.half-eps)h.recovered??=t;
         h.last=t
       }
       if(h.recovered==null||t-h.recovered<15)ready=false
     }
     if(ready)return false;
     warning.testing=warning.hits.every(h=>h.recovered!=null);
     reversals[i]={...warning.state,unknown:missing,reason:warning.state.reason+
       (missing?' · 报价待核':' · 等待收复一半跌幅并保持 15 秒')};
     return true
   }
   const lagging=[];
   for(let i=0;i<=market.end;i++){
     // Lunch resets positive holds and comparison baselines, never an
     // unresolved split. The afternoon must supply its own recovery quotes.
     if(i===Three.mid+1){calm=wave=weak=rising=rearRisk=afterSplit=splitBase=null;barrier=i}
     const start=i<=Three.mid?0:Three.mid+1;
     // A peer's trade page can move the market to the next slot while
     // this group's HTTP batch still ends in the previous one. Assess
     // that slot with its own prices before observe() advances them.
     if(i===market.end&&i>start&&tracks.some(({r})=>!r.history&&r.quality[i]!==2&&
         r.quality[i-1]===2&&r.bucket[i-1]<Three.at(i-1)))alignment(i-1);
     const f=observe(i,Three.at(start)),t=f.latest;
     const a=cycle.native.state(title,i),q=a?.quality;
     const veto=options.locked?.(title,i)||a?.level||a?.retreat||a?.lock||q?.warning||q?.allBroken||q?.unknown?.length||
       a?.checks?.some(x=>x.risk||x.repaired&&(!x.known||!x.above))||pressure?.states[i]?.length;
     const gated=f.missingMonitor||veto;
     // Losing the positive label must not stop the fall detector one
     // sample before it crosses the alert threshold.
     const expires=rising&&t>rising.until;
     if(expires){wave=null;if(Three.at(i)-2>rising.until)rising=null}
     // A floor at the close of this cell must not erase a preceding
     // split. Inspect the earlier prints with their peak book intact,
     // then retire the wave and its book together before confirmation.
     const opening=!rising&&!wave&&!gated&&!warning&&!f.deep?{i}:null;
     retainOffsets(i,start);
     const inside=between(i,start,t,opening)||(f.enough&&(fromPeak(i,t)||offsetSplit(i,t)));
     if(a?.lock||a?.retreat||a?.level===2)wave=rising=afterSplit=null;
     recheck=null;
     // The first damaged core ends the positive wave immediately.
     // Other cores can fail on the following samples. Keep the original
     // baseline for them only, with a fixed 15 s expiry, no extension
     // for duplicate lows and no transfer across lunch.
     if(afterSplit&&(rising||Three.at(i)-2>afterSplit.until))afterSplit=null;
     const monitor=rising||(opening?.at!=null?opening:afterSplit);
     const tails=warning?.tails.filter(w=>Three.at(i)-2<=w.until);
     const watching=tails?.length;
     const turn=monitor||watching?reversal(i,monitor,tails||[]):null;
     if(expires)rising=null;
     if(rising)peaks(i,rising.k,rising.peaks);
     // A core reversal may coincide with a collective give-back at
     // the close. Save both pieces of evidence before clearing rising.
     const simultaneous=turn&&rising&&f.enough&&rearSplit(i,rising.peaks);
     if(simultaneous)rearRisk=rising.peaks;
     const opposition=!inside&&!simultaneous&&f.enough&&waveSplit(i,t);
     const unsettled=divided&&f.enough&&opposing(i,t,null,splitBase);
     if(turn){
       if(warning)for(const old of warning.hits){
         const repeat=turn.hits.find(h=>h.r===old.r);
         if(repeat)repeat.half=Math.max(repeat.half,old.half);
         else turn.hits.push(old)
       }
       if(turn.hits.length>1)turn.state.reason+=' · 逐只核对修复 '+turn.hits.map(h=>h.r.name).join('、');
       warning=turn;rising=wave=calm=afterSplit=null;barrier=i;
       weak={i,at:t,why:'核心回落后修复'};
       if(!f.enough&&(!inside||divided||inside.since!==turn.state.since))emit(i,turn.state)
     }
     // Keep the risk until the full 15-second hold. A fresh group
     // impulse after the half-recovery can start a provisional watch,
     // but cannot confirm strength while any hold is outstanding.
     if(warning&&!stillWeak(i))warning=null;
     const blocked=gated||f.deep||warning&&!warning.testing;
     // A rise completed under a veto is not a fresh move when it expires.
     // Leaving deep water itself requires a real price change, so that
     // rebound may still be measured from the preceding low.
     if(gated)barrier=i;
     if(!f.enough){
       if(inside&&!divided){
         divided={...inside,unknown:true};
         weak={i,at:Three.toSec(inside.since),why:'分歧后修复'};
         rising=null;barrier=i;emit(i,divided)
       }
       if(divided)states[i]={...divided,unknown:true};
       else if(warning)states[i]=reversals[i];
       // A different group's print can advance the page before the local
       // batch moves. Display the just-observed start at its original time
       // only. Never fill a cell or extend a strong confirmation clock.
       if(options.currentQuote&&i===market.end&&i>start&&!veto&&!f.deep&&!warning&&!divided&&
          wave?.i===i-1&&(wave.state.kind===returning||wave.state.kind===launch)&&!wave.state.recovering&&
          rows.every(r=>r.quality[i]===3&&r.quality[i-1]===2&&options.currentQuote(r,i-1)))
         lastStart=wave.state;
       wave=calm=null;
       continue
     }
     if(weak&&!warning&&t-weak.at>900)weak=null;
     if(divided&&!weak)weak={i,at:t,why:'分歧后修复'};
     let signal=null;
     if(f.spread){
       opened=true;
       signal=compare(i,-1);
       signal.clash=true
     }else if(!opened&&t<=34206){
       opened=true;
       const opening=compare(i,-1);
       if(opening.rise||opening.clash||opening.fall)signal=opening;
       else if(!weak&&opening.down>=breadth&&opening.down>opening.up&&opening.cu===0)
         weak={i,at:t,why:'开盘走弱'}
     }
     signal??=rolling(i,start);
     // The lead may already be inside every rolling window when a
     // genuine follower joins at second 60. Reuse the observed launch
     // baseline, still requiring a continuous, veto-free group move.
     const chain=rear&&relay?.states[i],lead=chain?.lead;
     const age=lead?t-Three.toSec(lead.time):Infinity;
     const follow=chain?.spread&&lead.dir>0&&age>0&&age<=Relay.windowSec&&
       chain.followers.some(r=>!ids.has(r.code));
     if(follow&&!wave&&!signal&&!blocked){
       const k=Three.index(Three.hms(Three.toSec(lead.time)-lead.span),true);
       if(k>=start&&(!weak||k>=weak.i)){
         const candidate=compare(i,k);
         if(candidate.rise)signal=candidate
       }
     }
     // Fixed windows can straddle a diversion veto. Use the first
     // complete, clear observation after it as a common baseline.
     // Require all anchors, a broad advance and no contrary moves.
     const cleared=barrier+1;
     if(!signal&&!wave&&weak&&!warning&&!divided&&!blocked&&f.full&&f.corePositive&&f.green*2>n&&
        barrier>=start&&barrier>=weak.i&&i>cleared&&t-Three.at(cleared)<=60&&
        pressure?.states[barrier]?.some(e=>e.kind==='疑似分流'&&!e.unknown)&&
        tracks.every(x=>x.r.history||x.r.quality[cleared]===2&&t-x.r.bucket[cleared]<=60)){
       const pulse=compare(i,cleared);
       if(pulse.rise&&pulse.count===n&&pulse.cu===c&&!pulse.down&&pulse.up>=confirmed&&
          leaderMoves(pulse,i).fast)signal={...pulse,afterDiversion:true}
     }
     let initial,qualifiedAt=t;
     if(signal?.rise&&!blocked){
       if(weak&&signal.decisive&&opening?.at!=null)qualifiedAt=firstHold(i,signal.k,opening.at,t);
       initial=peaks(i,signal.k);
       const skew=f.full&&staggeredLoss(i,t,signal.k,initial);
       const lost=skew?-1:supported(signal,initial);
       if(skew){signal=skew;barrier=i}
       else if(lost>=0){
         // When later starters oppose the first leader, use its actual
         // peak as the common reference, without waiting for a fixed window.
         const opposite=compare(i,lost);
         if(!opposite.clash&&opposite.fastUp&&opposite.fastDown&&f.earliest<t){
           const idx=initial.findIndex((b,j)=>tracks[j].core&&b.lost);
           const {base,peak}=initial[idx];
           recheck={i,k:lost,idx,base,peak,until:t+Three.step}
         }
         signal=opposite.clash?opposite:null;
         barrier=i
       }
     }
     // Preserve the original comparison while the split remains visible.
     // Flat prices after a collapse do not establish breadth again.
     // A split already on screen may still be present while participants
     // update in sequence. A complete new rise at the close can end it.
     let fading=divided&&signal?.rise&&!blocked?null:inside||simultaneous;
     if(!fading&&!signal?.clash&&!turn&&rear>=2){
       const book=rising?.peaks||initial;
       if(book)fading=rearSplit(i,book);
       if(fading)rearRisk=book;
       else if(rearRisk&&!signal?.rise)fading=rearSplit(i,peaks(i,null,rearRisk))
     }
     if(!signal?.clash)fading||=opposition;
     if(signal?.clash||fading){
       // The slowest quote may still be short of clearing the old risk
       // after six complete quiet cells. A new opposing move after the
       // full 15 s interval deserves its own warning, without ever
       // reporting an intervening recovery or resetting its original age.
       const at=fading?.since||Three.hms(t);
       const renewed=divided&&calm!=null&&f.full&&signal?.clash&&!f.spread&&
         Math.min(f.earliest,Three.toSec(at))-calm>=15&&i-Three.index(Three.hms(calm),true)>=6;
       // Cancel strength immediately. A second core can still turn on
       // the next sample. Retain only the original downside deadline.
       if(rising)afterSplit=rising;
       wave=calm=rising=null;
       const fresh=!divided;
       if(fading&&fresh)barrier=i;
       if(fresh)weak={i,at:t,why:'分歧后修复'};
       const since=divided?.since||fading?.since||Three.hms(t);
       divided=fading?{...fading,since,unknown:!f.full}:describe(split,signal,since,f.spread?'核心强弱分化':'核心与同组个股分化');
       if(turn&&(!fading||turn.state.since===fading.since)){
         // One alert for a simultaneous clash, focused on the falling
         // stock even when a different leader gained more than it lost.
         divided.focus=turn.state.focus;
         divided.reason='核心回落 · '+turn.state.reason+' · '+divided.reason;
         if(!fresh||turn.state.since<since)emit(i,turn.state)
       }else if(turn)emit(i,turn.state);
       // Do not repeat a continuous split or clear a risk on a clock alone.
       if(fresh){
         // One event when both facts arrive together. Keep the actual
         // drop for a live upgrade if an earlier scan knew only the split.
         const paired=turn&&turn.state.since===since&&(!fading||fading.since===since);
         emit(i,paired?{...divided,pairedDrop:turn.state}:divided)
       }
       else if(renewed)emit(i,{...divided,since:at,reason:'前次分歧未解除，再次分化 · '+divided.reason})
       states[i]=divided;
       continue
     }
     if(warning){
       if(turn)emit(i,turn.state);
       states[i]=reversals[i];
       if(!warning.testing){
         if(wave)barrier=i;
         // A hold on one anchor vetoes strength. Other risks still
         // need a fresh quiet interval and their own repeat warnings.
         wave=null
       }
     }
     if(signal?.fall){
       if(!weak||wave)weak={i,at:t,why:'同步回落后修复'};
       wave=null
     }
     if(divided){
       if(!f.full){
         states[i]={...divided,unknown:true};
         calm=null;continue
       }
       // A new simultaneous dip resets the quiet interval. Keep the
       // original timestamp and never count the dip itself as quiet.
       if(unsettled)calm=null;
       else calm??=t;
       if(calm!=null&&f.earliest-calm>=15)divided=rearRisk=splitBase=null;
       else if(!warning)states[i]=divided
     }
     if(blocked){
       // A recovering group can make a fresh impulse before every
       // injured core has repaired. Observe its peaks for downside
       // only. Do not issue a launch, start a hold or lift the veto.
       if(warning&&!gated&&!f.deep&&f.full&&f.corePositive&&!watching&&!turn){
         if(!rising&&signal?.rise){
           const book=peaks(i,signal.k);
           if(supported(signal,book)<0&&signal.rise)
             rising={i,at:t,kind:'组内反弹',until:t+15,k:signal.k,peaks:book}
         }else if(rising?.kind==='组内反弹'&&t-rising.at<=90){
           const again=compare(i,rising.k);
           if(supported(again,rising.peaks)<0&&again.rise)rising.until=t+15
         }
       }
       wave=null;continue
     }
     if(!wave&&signal?.rise&&(weak||t-lastUp>=90)){
       verifyLeaders(signal,i);
       const kind=!f.corePositive?bounce:weak?returning:launch;
       const why=(signal.afterDiversion?'分流缓解后核心同步走强':weak?.why||(signal.k<0?'开盘共振':'核心与同组个股同步走强'))+
         (follow?' · '+lead.time+' '+lead.name+'先动，'+chain.firstAge+' 秒后跟涨扩散':'');
       const ready=signal.decisive&&f.corePositive&&f.green*2>n?qualifiedAt:null;
       const state=describe(kind,signal,Three.hms(t),why,f,ready);
       emit(i,state);
       wave={i,at:t,k:signal.k,state,why,ready};
       if(kind===returning&&wave.ready!=null)state.qualifyingAt=wave.ready;
       rising={i,at:opening?.at??t,participants:opening?.participants,kind,until:t+15,k:signal.k,peaks:initial};
       divided=weak=calm=rearRisk=splitBase=null;lastUp=t;
       states[i]=state;
       continue
     }
     if(!wave)continue;
     const x=compare(i,wave.k);
     if(!x.rise||t-wave.at>90){wave=null;continue}
     if(supported(x,rising.peaks)>=0){wave=null;barrier=i;continue}
     verifyLeaders(x,wave.i);
     if(!x.rise){wave=null;barrier=i;continue}
     if(!f.corePositive&&wave.state.kind!==bounce){wave=null;continue}
     if(f.corePositive&&wave.state.kind===bounce){
       wave.state=describe(returning,x,Three.hms(t),'水下修复后核心翻红',f);
       emit(i,wave.state)
     }
     // At least three active participants, but a strict majority above
     // yesterday's close. The latter is two in a three-core group.
     const decisive=x.decisive&&f.corePositive&&f.green*2>n;
     if(!decisive)wave.ready=null;
     else wave.ready??=t;
     if(!warning&&wave.state.kind===returning&&decisive&&f.earliest-wave.ready>=hold){
       wave.state=describe(strong,x,Three.hms(t),wave.why+' · 广度持续 '+hold+' 秒');
       emit(i,wave.state)
     }else if(wave.state.kind===strong&&!decisive){wave=null;continue}
     else wave.state=describe(wave.state.kind,x,wave.state.since,wave.why,f,wave.ready);
     if(wave.state.kind===returning&&wave.ready!=null)wave.state.qualifyingAt=wave.ready;
     rising.kind=wave.state.kind;rising.until=t+15;
     states[i]=wave.state
   }
   // Only request evidence up to the observed group time. A print later
   // than this cannot prove two moves overlapped at the earlier instant.
   if(recheck&&!divided)for(const x of tracks){
     const at=recheck.until-Three.step;
     if(x.ok&&x.last<at&&at-x.last<=Three.step&&!lagging.some(r=>r.code===x.r.code))
       lagging.push({code:x.r.code,through:Three.hms(at)})
   }
   alignment(market.end);
   return {states,events,reversals,lagging,lastStart}
   function alignment(end){
     // A delayed anchor may be the only stock about to cross a
     // threshold. Seek a dated close while leaders are already moving.
     // These filters only allocate lookups — they never award a signal.
     const close=Three.at(end);
     const delayedHere=x=>(end===market.end||x.r.quality[market.end]!==2)&&
       close>x.last&&close-x.last<Three.step&&!lagging.some(r=>r.code===x.r.code);
     const eligible=tracks.filter(x=>(x.core||x.monitor)&&x.ok&&!x.held&&!x.r.history);
     const moving=eligible.some(({r})=>windows.some(k=>end>=k&&r.quality[end-k]===2&&
       close-Three.at(end-k)<=60&&Math.abs(Three.pct(r.p[end],r.p[end-k]))>=.5-eps));
     if(moving||wave||rising||afterSplit)for(const x of eligible){
       if(delayedHere(x))
         lagging.push({code:x.r.code,through:Three.hms(close),align:true})
     }
     // A follower a second behind can be the deciding vote on either
     // side of the split threshold. Ask for its dated execution only
     // when moving that one vote can change the result.
     if(rear&&eligible.length&&(moving||wave||rising||divided)){
       const delayed=tracks.filter(x=>!x.core&&!x.monitor&&x.ok&&!x.held&&!x.r.history&&delayedHere(x));
       if(!delayed.length)return;
       const candidates=new Map(),start=end<=Three.mid?0:Three.mid+1;
       const refs=new Set(windows.map(span=>end-span));
       if(wave||rising)refs.add((wave||rising).k);
       for(const k of refs){
         if(k<start||!possible(end,k))continue;
         const a=compare(end,k);
         if(!a.fastUp||a.count<confirmed||a.down!==side&&a.down!==side-1)continue;
         for(const {r,rate,since} of delayed){
           if((rate<0)!==(a.down===side)||since>k||!Three.recent(r,k,Three.at(k)))continue;
           const gap=Math.abs(Three.pct(r.p[end],r.p[k])+.4);
           if(gap<=impulse+eps&&gap<(candidates.get(r.code)??Infinity))candidates.set(r.code,gap)
         }
       }
       for(const [code] of [...candidates].sort((a,b)=>a[1]-b[1]).slice(0,2))
         lagging.push({code,through:Three.hms(close),align:true,follower:true})
     }
   }
 }
 function compile(market,flows,cycle,themes,options={}){
   const groups=new Map(),events=[];
   for(const [title,sets] of market.groups){
     if(!sets[3])continue;
     const flow=flows.groups.get(title);
     const g=scan(title,sets[3],flow?.cores||[],market,cycle,themes.groups.get(title),options,flow);
     groups.set(title,g);
     for(const e of g.events)events.push(e)
   }
   return {groups,events}
 }
 function checkpoint(group,at,latest=false){
   const state=group?.states[at]||(latest?group?.lastStart:undefined),drop=group?.reversals?.[at];
   // Keep both causes on the position pins. On the chart a new
   // damaged anchor should not disappear behind an older split.
   if(state?.kind==='题材分歧'&&drop?.since>state.since)
     return {...drop,unknown:state.unknown||drop.unknown,reason:drop.reason+
       ' · '+state.since+' 起题材分歧未解除'};
   return state
 }
 return {compile,checkpoint}
})();
