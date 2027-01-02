// A read-only view over the native 3 s grid. All comparisons use the
// same stocks at both ends, independent of chart filters and chart step.
const Rhythm=(()=>{
 const BID=33900,OPEN=34200,FIRST=34260,FIVE=34500,PM=46800,CLOSE=54000;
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
   if(!expected||!k||2*k<expected||n<Math.max(3,Math.ceil(total*.6))||!tail.length&&expected<total){
     return {...r,label:'待核',note:!expected?'未指定核心':!k||2*k<expected?'核心报价不足':'可比样本不足'}
   }
   // Core impulse, breadth and the rest of the group are separate
   // witnesses. A single large move cannot certify a strong return.
   const gate=auction ? .5 : .25;
   const side=(v,cut)=>v+1e-8>=cut?1:v-1e-8<=-cut?-1:0;
   const thrust=side(core,gate),breadth=side((up-down)/n,.2),follow=side(rear??avg,gate*.5);
   if(thrust&&follow===-thrust)
     return {...r,dir:-1,level:1,label:'分歧',note:'弱',opposed:true};
   const dir=Math.sign(2*thrust+breadth+follow);
   if(!dir||(!thrust&&!breadth)||dir===1&&core< -1e-7||dir===-1&&core>1e-7)
     return {...r,label:thrust||breadth||follow?'分化':'平衡',note:thrust||breadth||follow?'核心与队形未共振':'方向不明显'};
   const agree=dir>0?up:down;
   const aligned=cores.filter(p=>p.delta*dir>1e-7).length;
   const decisive=cores.filter(p=>p.delta*dir+1e-8>=gate).length;
   const strong=decisive*2>k&&thrust===dir&&dir*core+1e-8>=gate*3&&follow===dir&&
     agree*3>=n*2&&aligned*3>=k*2&&k===expected&&n>=.8*total&&!partial&&tail.length>0&&(!auction||!pairs.some(p=>p.reference));
   const medium=thrust===dir&&agree*2>n&&follow===dir&&aligned*2>k;
   if(dir>0&&(!medium&&(!thrust||dir*avg<=0||agree*2<n)))
     return {...r,label:thrust===1?'核心先动':'分化',note:'等待板块跟随'};
   const level=strong?3:medium?2:1;
   return {...r,dir,level,label:(dir>0?'回流':'分歧'),note:level===3?'强':level===2?'中':'弱'}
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
   if(!phase||v.label==='待核'||!v.points.length)return v;
   const split=phase.kind==='题材分歧'||phase.kind==='核心回落';
   const flow=phase.kind==='回流启动'||phase.kind==='强回流';
   if(!split&&!flow&&phase.kind!=='行情待核')return v;
   if(flow&&(phase.recovering||v.quick&&v.dir<0))return v;
   const proof={event:phase.kind,reason:phase.reason,since:phase.since};
   if(phase.unknown||phase.kind==='行情待核')
     return {...v,...proof,dir:0,label:'待核',level:0,note:split?'分歧待核':'行情待核'};
   const dir=split?-1:1;
   // A short pullback and a broad move from the open can coexist.
   // Keep a strongly confirmed checkpoint, name the opposing event next
   // to it, and give the immediate event priority on the live readout.
   if(checkpoint&&v.level===3&&v.dir!==dir)
     return {...v,...proof,concurrent:true};
   const level=v.dir===dir?v.level:1;
   return {...v,...proof,dir,level,label:split?'分歧':'回流',note:['','弱','中','强'][level],
     contrast:v.dir!==dir?v.label:''}
 }
 function scan(market,session,title,cores,until,stale=false,phase=()=>null){
   const basket=market.groups.get(title)?.[3]||[];
   const ids=new Set(cores.map(r=>r.code));
   const rows=basket.map(r=>({r,core:ids.has(r.code),line:session.lines[r.code]||{}}));
   const t=Math.min(Three.toSec(market.latest),until,CLOSE);
   let areas=evidence.get(market);
   if(!areas)evidence.set(market,areas=new Map());
   const key=title+'|'+[...ids].join(',');
   if(!areas.has(key))areas.set(key,{});
   const cache=areas.get(key);
   const saved=(name,time,make)=>t<time?make():cache[name]??=make();
   const bid=t<BID?pending('待竞价','09:25'):saved('bid',OPEN,()=>{
     const witnessed=measure(rows,'base',Math.min(t,OPEN-1),'bid','昨收');
     // Once there is a sufficient sample, later open prices are not
     // allowed to change either its direction or its coverage.
     if(t<OPEN||witnessed.label!=='待核')return witnessed;
     return measure(rows,'base',OPEN,'bid','昨收')
   });
   const openingWindow=t<OPEN?pending('待开盘','09:30'):saved('first',FIRST,
     ()=>measure(rows,'bid',Math.min(t,FIRST),'move','开盘价',true));
   const first=t<OPEN?openingWindow:trend(reconcile(openingWindow,phase(Math.min(t,FIRST),t<FIRST),true),bid);
   const five=t<FIVE?pending('未到','09:35'):trend(reconcile(saved('five',FIVE,
     ()=>measure(rows,FIRST,FIVE,'move','09:31',true)),phase(FIVE,false),true),first);
   let live=pending('待开盘','09:30');
   if(t>=OPEN){
     const start=t>=PM?PM:OPEN;
     const base=Math.max(start,t-300);
     live=measure(rows,base===OPEN?'bid':base,t,'move',base===OPEN?'开盘价':Three.hms(base),true);
     if(t-start>=30){
       const fast=measure(rows,t-30,t,'move','近30秒',false);
       // A short, broad reversal takes precedence over the trailing
       // window. Do not carry it forward without continuing evidence.
       if(fast.level>=2&&fast.dir!==live.dir&&fast.k===fast.expected&&fast.n>=live.n*.75)
         live={...fast,quick:true,slower:live}
     }
     live=trend(reconcile(live,phase(t,true)),t>=FIVE?five:t>=FIRST?first:bid);
     if(stale)live={...pending('待核','报价停更'),to:t,ref:'缺新报价'}
   }
   return {slots:[bid,first,five,live],t}
 }
 function climax(choice,stage,reviewDay,day,previous){
   if(choice.climax==='yes')return '手动标记';
   if(choice.climax==='no'||!reviewDay||reviewDay!==previous||reviewDay>=day)return '';
   // Never infer a climax from a return, a hypothetical or tomorrow's plan.
   return /^(?:(?:题材|板块|集体|一致|加速|全面|主升|情绪|日内)[ ·，,、]*|大|小)*高潮(?:期)?$/.test(String(stage||'').trim())?'昨日复盘':''
 }
 return {scan,judge,auction,at,climax,reconcile,BID,OPEN,FIRST,FIVE,PM}
})();
