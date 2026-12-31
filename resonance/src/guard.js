// A dated inventory of unresolved conditions, separate from notification
// timers, the selected chart group and the historical event log.
const Guard=(()=>{
 const staleAfter=15;
 function quoteAge(now,day,time,grace=staleAfter){
   if(!now.active||day!==now.day)return null;
   const t=Three.toSec(now.time),start=t>=46800?46800:34200;
   if(t<start+grace||t>41400&&t<46800||t>=54000)return null;
   if(!time||Three.toSec(time)<start)return Infinity;
   const age=t-Three.toSec(time);
   return age<0?Infinity:age
 }
 // Consult the same exchange-timed print as the phase detector. If both
 // clocks stop, keep the last price explicitly in the past tense. Never
 // use a minute close, a prior session or a nominal board limit here.
 function quote(now,day,line,fall){
   const tick=Three.observedTick(line),time=tick?.time||line?.time;
   const age=now?quoteAge(now,day,time,0):null;
   const out={time,age};
   if(!Number.isFinite(age)||age<5||!(tick?.price>0&&line.base>0))return out;
   const price=tick.price,delta=price-line.down;
   out.price=price;
   const near=line.down>0&&line.down<line.base&&delta>=0&&delta<=line.base*.01+1e-8;
   if(near||price<=line.base*.95+1e-8){
     out.risk=near?delta===0?'上次在跌停价':'距跌停 '+delta.toFixed(2)+' 元':
       '跌幅 '+(-Three.pct(price,line.base)).toFixed(2)+'%';
     out.near=near
   }else if(fall?.shock&&fall.time===time&&fall.price===price&&fall.prev===line.base){
     // Only the final, unreplaced print can support a stalled shock.
     out.risk='急杀 '+fall.shock.span+' 秒 '+fall.shock.rate.toFixed(2)+'%'
   }
   return out
 }
 // Context for a missing quote, never evidence of its own price.
 // Use only the most recent three seconds from the same review group.
 function peerPressure(rows,status,lines){
   let valid=0,red=0;
   const deep=[],seen=new Set();
   for(const {code,name} of rows){
     if(seen.has(code))continue;
     seen.add(code);
     const q=status.get(code),line=lines[code],tick=Three.observedTick(line);
     if(!q?.usable||!Number.isFinite(q.age)||q.age<0||q.age>Three.step||
        !tick||tick.time!==q.time||!(tick.price>0&&line.base>0))continue;
     valid++;
     if(tick.price<line.base)red++;
     if(tick.price<=.95*line.base+1e-8)deep.push(name)
   }
   return valid>=3&&valid*3>=seen.size*2&&red*2>valid&&deep.length>=2?deep:null
 }
 function scan(market,s,plan,cycle,risk){
   const {code}=plan,row=market.byCode.get(code),states=[],line=s.lines[code]||{};
   const track=Cycle.tracker(row,market,s);
   const board=new Map();
   for(const e of market.events)if(e.c===code&&e.type==='board'&&Cycle.trading(Three.toSec(e.time))){
     if(!board.has(e.i))board.set(e.i,[]);
     board.get(e.i).push(e)
   }
   const end=Three.toSec(market.latest);
   const observations=row.raw.filter(q=>q.price>0&&row.base>0)
     .map(q=>({at:q.sec??Three.toSec(q.time),price:q.price,tick:q.source!=='分钟价'&&q.source!=='盘中采样'}))
     .filter(q=>Cycle.trading(q.at))
     .sort((a,b)=>a.at-b.at);
   let deep=false,deepAt='',point=0,broken=false,previous=new Map(),lastQuote='';
   for(let i=0;i<=market.end;i++){
     const time=Math.min(Three.at(i),end),stamp=Three.hms(time),floor=track(i,time);
     // An invalid lunch print maps to the 13:00 cell. It cannot establish
     // an afternoon quote or clear an outstanding warning.
     const at=row.bucket[i],price=Cycle.trading(at)&&at<=time&&(i<=Three.mid||at>=46800)?row.v[i]:null;
     const quoted=Three.num(price)&&(row.quality[i]===2||row.history&&row.quality[i]===4);
     // Replay all observed seconds, including a dip hidden by the cell's
     // closing price. Minute fills may expose a loss but cannot clear it.
     while(point<observations.length&&observations[point].at<=time){
       const at=observations[point].at;
       let tick=Infinity,bar=Infinity;
       while(point<observations.length&&observations[point].at===at){
         const q=observations[point++];
         if(q.tick)tick=Math.min(tick,q.price);
         else bar=Math.min(bar,q.price)
       }
       // Prefer real quotes. Conflicting observations in the same
       // second must all be above the release line to prove recovery.
       const value=Three.pct(tick===Infinity?bar:tick,row.base);
       if(value<=-5+1e-9){
         if(!deep)deepAt=Three.hms(at);
         deep=true
       }else if(tick!==Infinity&&value>-4.5+1e-9){
         deep=false;deepAt='';previous.delete('deep')
       }
     }
     if(quoted)lastQuote=row.history?stamp:Three.hms(row.bucket[i]);
     const causes=[],checks=[],next=new Map();
     function add(id,rank,label,reason,area,unknown=false,at=stamp){
       const since=previous.get(id)||Three.seconds(at);
       next.set(id,since);causes.push({id,rank,label,reason,area,unknown,since})
     }
     let hit,breakAt;
     for(const e of board.get(i)||[]){
       if(e.kind==='跌停'||e.kind==='再跌停')hit=e.time;
       if(e.kind==='炸板'){broken=true;breakAt=e.time}
       if((e.kind==='回封'||e.kind==='涨停')&&e.source!=='分钟价')broken=false
     }
     if(broken&&quoted&&Three.eq(row.p[i],line.up||market.memberships.get(code)?.[0]?.limit))broken=false;
     if(floor.risk){
       const reason=!floor.known?'曾触跌停，等待新报价核实':floor.sealed?'最新有效报价处于跌停价':
         floor.holding?'已离开跌停 1 个百分点，修复还需 '+(60-floor.elapsed)+' 秒':'日内曾触跌停，尚未确认修复';
       add('floor',4,floor.sealed?'自身跌停':'跌停未修复',reason,null,!floor.known,hit)
     }
     for(const alarm of risk.related[i]||[]){
       add('plan/'+alarm.theme+'/'+alarm.severity,3,'退潮预警',alarm.reason,alarm.theme,alarm.unknown)
     }
     for(const area of risk.themes){
       const a=cycle.state(area,i);
       if(a){
         const missing=a.checks.filter(c=>!c.known).map(c=>c.name);
         if(missing.length)checks.push(area+' · 核心报价待核（'+missing.join('、')+'）');
         if(time>=Cycle.cutoff&&!a.firsts.length&&!a.outside?.length&&!a.ready)checks.push(area+' · 后排首板待核')
         if(a.retreat)add('retreat/'+area,3,'集体退潮',a.retreat.reason,area,a.retreat.unknown,a.retreat.since)
       }
       if(!a?.level)continue;
       const unknown=a.absent&&!a.ready||a.checks.some(c=>c.risk&&!c.known);
       const start=a.riskStart?.time;
       add('cycle/'+area+'/'+a.level+'/'+(start||''),a.level===2?5:2,a.rule,a.reason,area,unknown,start)
     }
     if(deep)add('deep',2,'深水','日内涨跌幅曾达 −5%，秒级报价回升至 −4.5% 以上解除',null,!quoted,deepAt);
     if(broken)add('broken',1,'炸板未回封','触及涨停后开板，等待回封',null,!quoted,breakAt);
     previous=next;
     causes.sort((a,b)=>b.rank-a.rank||a.since.localeCompare(b.since));
     states.push({causes,checks,lastQuote,price,missing:!Three.num(price)})
   }
   return {plan,states,themes:risk.themes}
 }
 function compile(market,s,plans,cycle,risks){
   const rows=[];
   for(const [code,plan] of plans){
     const risk=risks.get(code);
     if(risk&&market.byCode.has(code))rows.push(scan(market,s,plan,cycle,risk))
   }
   return {rows,day:s.day,end:market.end,latest:market.latest}
 }
 function at(book,i,now,lines,extra,health){
   const items=book.rows.map(({plan,states,themes})=>{
     const state=states[i],held=!!plan.planLabel;
     // Existing floor, discipline and deep-water warnings keep precedence
     // over supplementary warnings of the same rank.
     const causes=extra?state.causes.concat(extra(plan.code,themes,i)).sort((a,b)=>b.rank-a.rank):state.causes;
     const observation=now?health?.get(plan.code)||quote(now,book.day,lines[plan.code]):{time:state.lastQuote,age:null};
     const {time,age}=observation;
     const stale=observation.delayed??(age!=null&&age>=staleAfter&&quoteAge(now,book.day,time)!=null);
     const overdue=observation.overdue??(Number.isFinite(age)&&age>=5);
     // The notification grace period is not permission to show a price
     // from before lunch (or a future timestamp) as a live observation.
     const quoteMissing=age===Infinity||stale||overdue||state.missing;
     const coreGaps=observation.coreGaps||[];
     const checks=coreGaps.length?coreGaps.map(g=>'关联核心待核 · '+g.name+'　'+g.detail).concat(state.checks):state.checks;
     const missing=quoteMissing||checks.length>0||causes.some(c=>c.unknown);
     return {...state,causes,checks,coreGaps,plan,held,stale,overdue,time,age,missing,quoteMissing,rank:causes[0]?.rank||0,unlinked:!themes.length}
   });
   return items.sort((a,b)=>b.rank-a.rank||Number(b.held)-Number(a.held)||Number(b.missing)-Number(a.missing))
 }
 return {compile,at,quote,quoteAge,staleAfter,peerPressure}
})();
