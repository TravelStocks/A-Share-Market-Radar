// Compare all participants against a common observation, never a collection
// of different intraday lows. Everything here uses the native 3-second clock.
const PhaseScan=(()=>{
 const eps=1e-9,windows=[1,2,5,10,20],hold=9;
 const launch='题材启动',split='题材分歧',returning='回流启动',strong='强回流',bounce='水下修复',pullback='核心回落';
 function scan(title,rows,cores,market,cycle,pressure,options){
   const states=[],events=[],reversals=[],n=rows.length,c=cores.length,rear=n-c;
   if(!c||n<3)return {states,events,reversals};
   const ids=new Set(cores.map(r=>r.code)),tracks=rows.map(r=>({r,core:ids.has(r.code),
     monitor:r.priority==='risk'&&r.core!==false,last:-Infinity}));
   const breadth=Math.max(3,Math.floor(n/2)+1),confirmed=Math.max(3,Math.ceil(2*n/3));
   const neededRear=Math.min(rear,Math.max(2,Math.ceil(rear/2)));
   const limit=Three.toSec(market.latest);
   const prior=options.priorSplit?.(title);
   let weak=prior?{i:0,at:34200,why:'前日分歧'}:null;
   let divided=null,calm=null,wave=null,lastUp=-Infinity,opened=false;
   let barrier=-1,warning=null,rising=null;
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
       const first=held?t:extra?.first??t;
       if(x.slot!==i-1||first-x.last>=6)x.continuous=i;
       if(held&&!extra){x.continuous=i+1;complete=false;if(x.monitor)missingMonitor=true}
       if(first-x.last>6)x.since=i;
       x.slot=i;x.last=t;count++;
       if((x.core||x.monitor)&&(r.v[i]<=-5+eps||!held&&extra?.low<=r.base*.95+eps))deep=true;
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
     const spread=best>=3-eps&&best-worst>=6-eps&&lagging>=Math.ceil(c/3);
     return {enough:fresh&&count>=confirmed&&coreCount===c,full:complete&&count===n,green,corePositive,deep,missingMonitor,latest,earliest,spread}
   }
   // Negative k is exclusively the previous close. Only use it for an
   // opening gap or an already pronounced split between current core quotes.
   function compare(i,k){
     const open=k<0,lead=open?1.5:.8,follow=open ? .6 : .4;
     let up=0,down=0,cu=0,cd=0,fastUp=0,fastDown=0,max=0,count=0,known=0,gap=false;
     for(const x of tracks){
       const r=x.r;
       x.rate=null;
       if(!x.ok||!open&&(x.since>k||!Three.recent(r,k,Three.at(k))))continue;
       const base=open?r.base:r.p[k];
       if(!(base>0))continue;
       if(open?x.continuous>i:x.continuous>k)gap=true;
       count++;if(x.core)known++;
       const p=r.p[i],rate=Three.pct(p,base);
       if(Math.abs(rate)<follow-eps||Math.abs(p-base)<.02-eps)continue;
       const fast=Math.abs(rate)>=lead-eps&&Math.abs(p-base)>=.03-eps;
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
     const side=Math.max(2,Math.ceil(n/4));
     // The same shock can land in adjacent cells for different symbols.
     // Accept opposite core shocks even when a third anchor is flat.
     const opposed=!open&&i-k<=2&&fastUp&&fastDown||fastUp&&down>=side||fastDown&&up>=side;
     const clash=enough&&opposed;
     const rise=enough&&!gap&&k>=barrier&&!cd&&!clash&&fastUp>0&&cu>=Math.ceil(c/2)&&
       up>=breadth&&up-cu>=neededRear&&down*4<n;
     const fall=enough&&!clash&&fastDown>0&&down>=breadth;
     const decisive=rise&&count===n&&fastUp>=Math.min(c,2)&&max>=1-eps&&up>=confirmed&&!down;
     return {k,up,down,cu,max,clash,rise,fall,lead,decisive}
   }
   function describe(kind,a,since,why){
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
     const scope=a.k<0?'较昨收':'较 '+Three.times[a.k];
     const support=rear?'后排 '+(a.up-a.cu)+'/'+rear+' 跟涨':
       n===3?'三核心共振，后排未覆盖':'核心组共振，后排未覆盖';
     const recovering=!!warning&&!bad;
     const stage=recovering?'回落风险未解除，等待守稳 15 秒 · ':kind===bounce?'核心尚未翻红 · ':kind===returning?'强度待确认 · ':'';
     // A risk can be visible with one anchor up to three seconds behind.
     // Identify these prices so a staggered comparison isn't read as simultaneous.
     const lag=bad?tracks.filter(x=>x.ok&&x.held&&x.core).map(x=>x.r.name+' '+Three.hms(x.last)):[];
     const reason=(lag.length?'沿用上次报价 '+lag.join('、')+'，等待更新 · ':'')+stage+why+' · '+scope+' '+moves+' · '+a.up+'/'+n+' 只走强，'+
       (bad?a.down+' 只走弱':support);
     return {kind,reason,since,leaders:list,focus:list[0]?.code,unknown:false,recovering}
   }
   function emit(i,state){
     events.push({...state,theme:title,time:state.since,i})
   }
   // A late follower cannot substitute for the leader that already
   // retraced. Seed each peak from the *same* comparison interval,
   // including the period before a theme first qualified as a group.
   function lostPeak(i,k,starting){
     for(const x of tracks){
       if(!x.core)continue;
       const r=x.r,base=k<0?r.base:r.p[k];
       if(starting){x.peak=base;x.peakSlot=k}
       for(let j=starting?k+1:i;j<=i;j++){
         if(!r.history&&r.quality[j]!==2)continue;
         const peak=Math.max(r.p[j],r.extra?.get(j)?.high||0);
         if(peak>=x.peak){x.peak=peak;x.peakSlot=j}
       }
       const gain=x.peak-base;
       if(gain>=.03-eps&&Three.pct(x.peak,base)>=Relay.threshold-eps&&r.p[i]-base+eps<gain*.5)return x.peakSlot
     }
     return -1
   }
   // Compare each anchor with its own observations. Two flat winners
   // must not conceal a third anchor giving back its entire impulse.
   function reversal(i){
     const hits=[];
     for(const x of tracks){
       if(!x.core||!x.ok||x.held)continue;
       const r=x.r,now=x.last,extra=r.extra?.get(i);
       let hit;
       function check(peak,from,price,at){
         const minMove=at-from<=4 ? .02 : .03;
         if(!(peak>price)||at<=from||at-from>15||peak-price<minMove-eps)return;
         const rate=Three.pct(price,peak);
         if(rate>-Relay.threshold+eps||hit&&hit.rate<=rate)return;
         hit={r,at,rate,span:at-from,half:(peak+price)/2}
       }
       for(let k=i;k>=Math.max(rising.i,i-5);k--){
         if(k!==i&&!r.history&&r.quality[k]!==2)continue;
         const old=r.extra?.get(k);
         const price=old?.high>r.p[k]?old.high:r.p[k];
         const at=old?.high>r.p[k]?old.highAt:r.history?Three.at(k):r.bucket[k];
         if(extra)check(price,at,extra.low,extra.lowAt);
         check(price,at,r.p[i],now)
       }
       if(hit)hits.push(hit)
     }
     if(!hits.length)return null;
     hits.sort((a,b)=>a.rate-b.rate);
     const leaders=hits.map(h=>({code:h.r.code,name:h.r.name,rate:h.rate,core:true}));
     const reason=rising.kind+'中断 · '+hits.length+'/'+c+' 只核心回落 · '+
       hits.slice(0,3).map(h=>h.r.name+' '+h.span+' 秒 '+h.rate.toFixed(2)+'%').join('、');
     const state={kind:pullback,since:Three.hms(Math.max(...hits.map(h=>h.at))),reason,
       leaders:leaders.slice(0,3),focus:leaders[0].code,rate:leaders[0].rate,unknown:false};
     return {hits,state}
   }
   function stillWeak(i){
     let missing=false,ready=true;
     for(const h of warning.hits){
       const r=h.r,t=r.history?Math.min(limit,Three.at(i)):r.bucket[i];
       const valid=r.p[i]>0&&t>=(i>Three.mid?46800:34200)&&(r.history||r.quality[i]===2);
       if(!valid||t-h.last>5||r.p[i]<h.half-eps)h.recovered=null;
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
   for(let i=0;i<=market.end;i++){
     // Lunch resets positive holds and comparison baselines, never an
     // unresolved split. The afternoon must supply its own recovery quotes.
     if(i===Three.mid+1){calm=wave=weak=rising=null;barrier=i}
     const start=i<=Three.mid?0:Three.mid+1;
     const f=observe(i,Three.at(start)),t=f.latest;
     const a=cycle.native.state(title,i),q=a?.quality;
     const gated=f.missingMonitor||options.locked?.(title,i)||a?.level||a?.retreat||a?.lock||q?.warning||q?.allBroken||q?.unknown?.length||
       a?.checks?.some(x=>x.risk||x.repaired&&(!x.known||!x.above))||pressure?.states[i]?.length;
     // Losing the positive label must not stop the fall detector one
     // sample before it crosses the alert threshold.
     if(rising&&(t>rising.until||a?.lock||a?.retreat||a?.level===2))rising=null;
     const turn=rising?reversal(i):null;
     if(turn){
       if(warning)for(const old of warning.hits){
         const repeat=turn.hits.find(h=>h.r===old.r);
         if(repeat)repeat.half=Math.max(repeat.half,old.half);
         else turn.hits.push(old)
       }
       warning=turn;rising=wave=calm=null;barrier=i;
       weak={i,at:t,why:'核心回落后修复'};
       if(!f.enough)emit(i,turn.state)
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
       if(divided)states[i]={...divided,unknown:true};
       else if(warning)states[i]=reversals[i];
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
     let previous=-1;
     for(const span of windows){
       if(signal)break;
       const k=Math.max(start,i-span);
       if(k===i||k===previous||wave&&k<wave.i)break;
       previous=k;
       const x=compare(i,k);
       if(x.clash||x.fall||x.rise&&!wave&&(!weak||k>=weak.i))signal=x
     }
     if(signal?.rise&&!blocked){
       const lost=lostPeak(i,signal.k,true);
       if(lost>=0){
         // When later starters oppose the first leader, use its actual
         // peak as the common reference, without waiting for a fixed window.
         const opposite=compare(i,lost);
         signal=opposite.clash?opposite:null;
         barrier=i
       }
     }
     if(signal?.clash){
       wave=calm=rising=null;
       const fresh=!divided;
       if(fresh)weak={i,at:t,why:'分歧后修复'};
       const since=divided?.since||Three.hms(t);
       divided=describe(split,signal,since,f.spread?'核心强弱分化':'核心与同组个股分化');
       // One alert per uninterrupted split. Re-arm only after a genuine
       // recovery or 15 seconds of complete, calm observations.
       if(fresh)emit(i,divided);
       states[i]=divided;
       continue
     }
     if(warning){
       if(turn)emit(i,turn.state);
       states[i]=reversals[i];
       if(!warning.testing){
         if(wave)barrier=i;
         wave=null;continue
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
       calm??=t;
       if(f.earliest-calm>=15)divided=null;
       else states[i]=divided
     }
     if(blocked){wave=null;continue}
     if(!wave&&signal?.rise&&(weak||t-lastUp>=90)){
       const kind=!f.corePositive?bounce:weak?returning:launch;
       const why=weak?.why||(signal.k<0?'开盘共振':'核心与同组个股同步走强');
       const state=describe(kind,signal,Three.hms(t),why);
       emit(i,state);
       wave={i,at:t,k:signal.k,state,why,ready:signal.decisive&&f.corePositive&&f.green*2>n?t:null};
       rising={i,kind,until:t+15};
       divided=weak=calm=null;lastUp=t;
       states[i]=state;
       continue
     }
     if(!wave)continue;
     const x=compare(i,wave.k);
     if(!x.rise||t-wave.at>90){wave=null;continue}
     if(lostPeak(i,wave.k,false)>=0){wave=null;barrier=i;continue}
     if(!f.corePositive&&wave.state.kind!==bounce){wave=null;continue}
     if(f.corePositive&&wave.state.kind===bounce){
       wave.state=describe(returning,x,Three.hms(t),'水下修复后核心翻红');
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
     else wave.state=describe(wave.state.kind,x,wave.state.since,wave.why);
     rising={i:wave.i,kind:wave.state.kind,until:t+15};
     states[i]=wave.state
   }
   return {states,events,reversals}
 }
 function compile(market,flows,cycle,themes,options={}){
   const groups=new Map(),events=[];
   for(const [title,sets] of market.groups){
     if(!sets[3])continue;
     const g=scan(title,sets[3],flows.groups.get(title)?.cores||[],market,cycle,themes.groups.get(title),options);
     groups.set(title,g);
     for(const e of g.events)events.push(e)
   }
   return {groups,events}
 }
 return {compile}
})();
