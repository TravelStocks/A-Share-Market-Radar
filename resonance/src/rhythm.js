// A read-only view over the native 3 s grid. All comparisons use the
// same stocks at both ends, independent of chart filters and chart step.
const Rhythm=(()=>{
 const BID=33900,OPEN=34200,AM=41400,PM=46800,CLOSE=54000;
 const valid=(p,l)=>Number.isFinite(p)&&p>0&&(!l.up||p<=l.up+.00001)&&(!l.down||p>=l.down-.00001);
 const evidence=new WeakMap();
 function auction(line,until){
   const pair=line.auction;
   if(!Array.isArray(pair)||!/^09:2[5-9]:[0-5]\d$/.test(pair[0])||Three.toSec(pair[0])>until||
      !valid(pair[1],line)||line.open>0&&!Three.eq(line.open,pair[1]))return null;
   return {price:pair[1],source:'竞价',stamp:pair[0]}
 }
 function at(row,line,t,minute){
   if(t<OPEN||t>41400&&t<PM||t>CLOSE)return null;
   const i=Three.index(Three.hms(t),true);
   const q=Three.observedAt(row,i,t);
   if(q&&valid(q.price,line))return {price:q.price,source:row.history?'分笔':'采样'};
   // Only a real minute close at the requested minute counts. Never
   // interpolate a minute or use a stale carry to infer a live reversal.
   if(minute&&t%60===0&&row.quality[i]===1&&valid(row.p[i],line))
     return {price:row.p[i],source:'分钟'};
   return null
 }
 function judge(points,auction=false){
   const pairs=points.filter(p=>p.delta!=null);
   const cores=pairs.filter(p=>p.core),tail=pairs.filter(p=>!p.core);
   const n=pairs.length,k=cores.length,total=points.length,expected=points.filter(p=>p.core).length;
   const mean=rows=>rows.length?rows.reduce((v,p)=>v+p.delta,0)/rows.length:null;
   const avg=mean(pairs),core=mean(cores),rear=mean(tail);
   const up=pairs.filter(p=>p.delta>1e-7).length,down=pairs.filter(p=>p.delta< -1e-7).length;
   const partial=pairs.some(p=>p.minute);
   const r={points,n,k,total,expected,up,down,avg,core,rear,partial,dir:0,level:0};
   if(2*k<expected)return {...r,label:'待核',note:'核心报价不足'};
   if(n<Math.max(3,Math.ceil(total*.6))||!tail.length&&expected<total)
     return {...r,label:'待核',note:'可比样本不足'};
   if(!up&&!down)return {...r,label:'持平',note:'可比价格尚无变化'};
   // An unassigned roster can show breadth at low confidence. Never
   // apply that fallback if a named core is missing its quote.
   if(!expected){
     const dir=avg>1e-7&&up*2>n?1:-1;
     return {...r,dir,level:1,label:dir>0?'回流':'分歧',note:'弱',groupOnly:true}
   }
   // Core impulse, breadth and the rest of the group are separate
   // witnesses. A single large move cannot certify a strong return.
   const gate=auction ? .5 : .25;
   const side=(v,cut)=>v+1e-8>=cut?1:v-1e-8<=-cut?-1:0;
   const thrust=side(core,gate),breadth=side((up-down)/n,.2),follow=side(rear??avg,gate*.5);
   if(thrust&&follow===-thrust)
     return {...r,dir:-1,level:1,label:'分歧',note:'弱',opposed:true};
   // Dispersion is itself a weak split. Do not let a stock moving alone
   // count as a group return, or silently hide the direction as "mixed".
   const returning=core>1e-7&&avg>1e-7&&up*2>n&&(rear==null||rear>1e-7);
   const dir=returning?1:-1;
   const leading=thrust===1&&!returning;
   const mixed=dir<0&&(thrust>0||breadth>0||follow>0||core>=0||down*2<=n);
   const agree=dir>0?up:down;
   const aligned=cores.filter(p=>p.delta*dir>1e-7).length;
   const decisive=cores.filter(p=>p.delta*dir+1e-8>=gate).length;
   const strong=decisive*2>k&&thrust===dir&&dir*core+1e-8>=gate*3&&follow===dir&&
     agree*3>=n*2&&aligned*3>=k*2&&k===expected&&n>=.8*total&&!partial&&tail.length>0&&(!auction||!pairs.some(p=>p.reference));
   const medium=thrust===dir&&agree*2>n&&follow===dir&&aligned*2>k;
   const level=strong?3:medium?2:1;
   return {...r,dir,level,leading,mixed,label:(dir>0?'回流':'分歧'),note:level===3?'强':level===2?'中':'弱'}
 }
 function measure(rows,from,to,basis,ref,minute=false){
   const points=rows.map(({r,core,line})=>{
     const base=from==='base'?(r.base>0?{price:r.base,source:'昨收'}:null):from==='bid'?opening(line,to):at(r,line,from,minute);
     const end=basis==='bid'?opening(line,to):at(r,line,to,minute);
     const delta=base&&end?Three.pct(end.price,base.price):null;
     return {code:r.code,name:r.name,core,role:r.rankLabel,delta,
       rate:end?Three.pct(end.price,r.base):null,source:end?.source,stamp:end?.stamp,
       minute:end?.source==='分钟'||base?.source==='分钟',reference:end?.source==='开价'||base?.source==='开价'}
   });
   const m=judge(points,basis==='bid');
   return {...m,ref,from,to,estimated:points.some(p=>p.delta!=null&&p.reference),verified:points.filter(p=>p.source==='竞价').length}
 }
 function opening(l,until){
   return auction(l,until)||(until>=OPEN&&valid(l.open,l)?{price:l.open,source:'开价'}:null)
 }
 function pending(label='未到',note=''){return {label,note,dir:0,points:[],level:0}}
 function trend(v,prior){
   if(!v||!v.dir||!prior?.dir)return v;
   return {...v,turn:v.dir===prior.dir?'延续':'转向'}
 }
 // Never let an average mask an already detected split or a core
 // reversal. Use only the phase known at that checkpoint, not today's
 // final state. Weak means the price window doesn't confirm the impulse.
 function reconcile(v,phase,checkpoint=false){
   if(!phase||v.label==='待核'||!v.points.length||v.groupOnly)return v;
   const split=phase.kind==='题材分歧'||phase.kind==='核心回落';
   const flow=phase.kind==='回流启动'||phase.kind==='强回流';
   if(!split&&!flow&&phase.kind!=='行情待核')return v;
   if(flow&&(phase.recovering||v.quick&&v.dir<0))return v;
   const proof={event:phase.kind,reason:phase.reason,since:phase.since};
   if(phase.unknown&&v.dir&&(checkpoint||v.minuteAsOf))return {...v,...proof,uncertain:true};
   if(phase.unknown||phase.kind==='行情待核')
     return {...v,...proof,dir:0,label:'待核',level:0,note:split?'分歧待核':'行情待核'};
   const dir=split?-1:1;
   // A short pullback and a broad move from the open can coexist.
   // Keep a strongly confirmed checkpoint, name the opposing event next
   // to it, and give the immediate event priority on the live readout.
   if(checkpoint&&v.level>=2&&v.dir!==dir)
     return {...v,...proof,concurrent:true};
   const level=v.dir===dir?v.level:1;
   return {...v,...proof,dir,level,label:split?'分歧':'回流',note:['','弱','中','强'][level],
     contrast:v.dir!==dir?v.label:''}
 }
 // The final price must be the actual close, never a chart carry or
 // a last trade from the closing auction. Use the same roster as the grid.
 function closing(rows,slots){
   const points=rows.map(({r,core,line})=>{
     const close=line.p?.[241],start=opening(line,CLOSE);
     const delta=valid(close,line)&&r.base>0?Three.pct(close,r.base):null;
     return {code:r.code,name:r.name,role:r.rankLabel,core,delta,
       sinceOpen:delta!=null&&start?Three.pct(close,start.price):null,source:delta!=null?'收盘':'待核'}
   });
   // Use the same breadth test for direction. Daily strength below
   // depends on the full basket, not a single short-term impulse.
   const net=judge(points,true);
   const move=judge(points.map(p=>({...p,delta:p.sinceOpen})),true);
   const path=slots.slice(1).filter(v=>v.label!=='待核'&&v.points.length);
   const rises=path.filter(v=>v.dir>0).length,splits=path.filter(v=>v.dir<0).length;
   const summary={...net,points,move,rises,splits,count:path.length,to:CLOSE,ref:'昨收'};
   if(net.k<net.expected||net.label==='待核')
     return {...summary,dir:0,level:0,label:'待核',note:net.k<net.expected?'核心收盘价未齐':'可比收盘价不足'};
   if(!net.dir)return summary;
   const known=move.label!=='待核'&&move.k===net.expected;
   const coreLosses=points.filter(p=>p.core&&p.sinceOpen< -1e-7).length;
   const faded=net.dir>0&&known&&move.k>0&&move.core< -1e-7&&move.avg< -1e-7&&coreLosses*2>=move.k;
   const dir=faded?-1:net.dir;
   const aligned=dir>0?rises:splits;
   const breadth=dir>0?net.up:net.down;
   const spread=net.rear!=null&&net.core!=null&&net.core*net.rear<0&&Math.abs(net.core-net.rear)>=3;
   // Broad losses can be severe even when a leader holds up.
   const broad=dir*net.avg>=2&&3*breadth>=2*net.n&&net.n>=net.total*.8;
   const medium=dir*net.avg>=1&&2*breadth>net.n;
   let level=broad?3:medium||dir<0&&spread?2:1,why='';
   if(faded){
     level=1;why='虽较昨收走高，但核心和全组均低于开盘，至少半数核心回落'
   }else if(net.groupOnly){
     level=1;why='未指定核心，仅参考组内收盘表现'
   }else if(!known||path.length<4){
     level=1;why='开盘或盘中证据不足，强度上限为弱'
   }else if(level===3&&(path.length<6||aligned<3||dir*move.avg<.5)){
     level=2;why='开盘至收盘走势或盘中同向时段不足，强度上限为中'
   }else if(dir<0&&spread){
     why='核心与其余成分股方向相反，平均涨跌幅相差 '+Math.abs(net.core-net.rear).toFixed(2)+' 个百分点'
   }else if(net.opposed||net.mixed||net.leading){
     why='核心与其余成分股走势不一致，或上涨家数不足'
   }
   return {...summary,dir,level,faded,why,label:dir>0?'回流':'分歧',note:['','弱','中','强'][level]}
 }
 // The auction is shared by the whole morning. Each subsequent
 // reading compares adjacent boundaries, never a future close.
 const stages=[
   ['竞价',BID,OPEN],['开盘10分',OPEN,34800],['开盘30分',34800,36000],
   ['开盘1小时',36000,37800],['早盘',37800,AM],
   ['午盘半小时',PM,48600],['午盘1小时',48600,50400],
   ['午盘1.5小时',50400,52200],['尾盘',52200,CLOSE]
 ].map(([name,start,end])=>({name,start,end,stamp:Three.hms(start===BID?BID:end).slice(0,5)}));
 function scan(market,session,title,cores,until,stale=false,phase=()=>null,replay=false){
   const basket=market.groups.get(title)?.[3]||[];
   const ids=new Set(cores.map(r=>r.code));
   const rows=basket.map(r=>({r,core:ids.has(r.code),line:session.lines[r.code]||{}}));
   const cursor=Math.min(Three.toSec(market.latest),until,CLOSE);
   const t=cursor>AM&&cursor<PM?AM:cursor;
   let areas=evidence.get(market);
   if(!areas)evidence.set(market,areas=new Map());
   const key=JSON.stringify([title,[...ids]]);
   if(!areas.has(key))areas.set(key,{});
   const cache=areas.get(key);
   const saved=(name,time,make)=>t<time?make():cache[name]??=make();
   const bid=t<BID?pending('待竞价','09:25'):saved('bid',OPEN,()=>{
     const witnessed=measure(rows,'base',Math.min(t,OPEN-1),'bid','昨收');
     if(t<OPEN||witnessed.label!=='待核')return witnessed;
     return measure(rows,'base',OPEN,'bid','昨收')
   });
   // Afternoon prints do not necessarily arrive exactly at 13:00.
   // Choose the earliest comparable grid point, stopping at the cursor.
   function startPM(to){
     if(cache.pm!=null)return cache.pm<=to?cache.pm:PM;
     for(let sec=PM;sec<=Math.min(to,PM+60);sec+=Three.step){
       const anchor=measure(rows,sec,sec,'move','',true);
       if(anchor.label!=='待核')return cache.pm=sec
     }
     if(to>=PM+60)cache.pm=Infinity;
     return PM
   }
   function windowAt(start,to){
     const from=start===PM?startPM(to):start;
     return measure(rows,from===OPEN?'bid':from,to,'move',from===OPEN?'开盘价':Three.hms(from),true)
   }
   // A minute-only archive cannot substantiate a new three-second move.
   // Use the most recent closed minute for the entire comparison and
   // label its actual as-of time. Do not carry it across a boundary.
   function readWindow(start,to,rolling=false){
     const read=sec=>windowAt(rolling?Math.max(start,sec-300):start,sec);
     const v=read(to),minute=to-to%60;
     if(replay&&v.label==='待核'&&minute>start&&minute<to){
       const older=read(minute);
       if(older.label!=='待核'&&older.partial)return {...older,minuteAsOf:true}
     }
     return v
   }
   const stopped=()=>({...pending('待核','报价停更'),to:t});
   const slots=[bid];
   let current=t<BID?-1:0;
   for(let i=1;i<stages.length;i++){
     const {start,end,stamp}=stages[i];
     if(t<start||t===start&&start!==OPEN&&start!==PM){
       slots.push(pending(i===1?'待开盘':'未到',stamp));
       continue
     }
     current=i;
     const to=Math.min(t,end);
     const v=saved(i,end,()=>readWindow(start,to));
     const state=stale&&t<end?stopped():reconcile(v,phase(v.to,t<end&&!v.minuteAsOf),true);
     slots.push(trend(state,slots[i-1]))
   }
   let live=bid;
   if(t>=OPEN){
     const start=t>=PM?PM:OPEN;
     live=readWindow(start,t,true);
     if(t-start>=30&&!live.minuteAsOf){
       const fast=measure(rows,t-30,t,'move','近30秒',false);
       if(fast.level>=2&&fast.dir!==live.dir&&fast.k===fast.expected&&fast.n>=live.n*.75)
         live={...fast,quick:true,slower:live}
     }
     const prior=t>=stages[current].end?current:current-1;
     live=stale?stopped():trend(reconcile(live,phase(live.to,!live.minuteAsOf)),slots[prior])
   }
   const today=t===CLOSE&&!stale?closing(rows,slots):null;
   return {slots,t,current,live,today}
 }
 function climax(choice,stage,reviewDay,day,previous){
   if(choice.climax==='yes')return '手动标记';
   if(choice.climax==='no'||!reviewDay||reviewDay!==previous||reviewDay>=day)return '';
   // Never infer a climax from a return, a hypothetical or tomorrow's plan.
   return /^(?:(?:题材|板块|集体|一致|加速|全面|主升|情绪|日内)[ ·，,、]*|大|小)*高潮(?:期)?$/.test(String(stage||'').trim())?'昨日复盘':''
 }
 return {scan,judge,auction,at,climax,reconcile,stages,BID,OPEN,AM,PM,CLOSE}
})();
