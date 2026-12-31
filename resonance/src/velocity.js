// Price returns over actual elapsed seconds, independent of yesterday's close.
// An archived tape is complete (unchanged prices are implicit). Live frames
// and minute bars are sparse. Never turn the chart's carried prices into ticks.
const Velocity=(()=>{
 const short=1,long=2,minTickMove=.02,epsilon=1e-9;
 const qualifies=(v,limit)=>v&&Math.abs(v.rate)+epsilon>=limit&&v.distance+epsilon>=minTickMove;
 // The review list, plans and popularity list share a lot of history.
 // Only keep one generation. Verify the entire normalized input prefix
 // (including intra-cell observations) before continuing its two cursors.
 let previous=new Map();
 function scan(row,line,clock,end,latest,first=0,archive,memo,listedAt=Infinity){
   let rates=[],events=[],samples=[],cursor={10:0,60:0};
   let lastTime=-Infinity,lastDirection=0,armed=true;
   const cutoff=Ten.toSec(latest);
   const tape=row.history&&row.raw?.length?row.raw:archive;
   // All observations arrive in time order. Each reference walks forward at
   // most once through the day, even at 4,802 points per stock.
   function measure(t,price,seconds,tolerance){
     const target=t-seconds;
     let k=cursor[seconds];
     // A complete change tape tells us the exact prevailing price.
     // Do not use a later trade as the reference or extend across lunch.
     if(tape){
       while(k+1<samples.length&&samples[k+1].t<=target)k++;
       cursor[seconds]=k;
       const ref=samples[k];
       if(!ref||ref.t>target||ref.t<(t>=46800?46800:34200))return null;
       return {span:seconds,rate:Ten.pct(price,ref.price),distance:Math.abs(price-ref.price),from:ref.price}
     }
     while(k+1<samples.length&&samples[k].t+samples[k+1].t<2*target)k++;
     cursor[seconds]=k;
     const ref=samples[k];
     if(!ref||Math.abs(target-ref.t)>tolerance)return null;
     return {span:t-ref.t,rate:Ten.pct(price,ref.price),distance:Math.abs(price-ref.price),from:ref.price}
   }
   let prior=null,matched=0;
   function observe(t,price,grid,slot){
     if(!(price>0)||t<34200||t>54000||t>cutoff||t>41400&&t<46800)return;
     if(prior){
       const q=prior.samples[matched];
       if(q&&q.t===t&&q.price===price&&q.slot===slot){matched++;return}
       resume()
     }
     const previous=samples[samples.length-1];
     if(!previous||t-previous.t>65)armed=true;
     const fast=measure(t,price,10,4),minute=measure(t,price,60,5);
     samples.push({t,price,slot});
     const i=grid===clock?slot:Math.min(end,clock.index(Ten.hms(t),true));
     rates[i]={fast,minute,t};
     // Pre-capture quotes can be a reference, but an ineligible event
     // must not arm the cooldown of a later popularity-list warning.
     if(i<first&&t<listedAt)return;
     const move=qualifies(fast,short)?fast:qualifies(minute,long)?minute:null;
     if(!move){
       if((fast||minute)&&(!fast||Math.abs(fast.rate)<short*.65)&&(!minute||Math.abs(minute.rate)<long*.65))armed=true;
       return
     }
     const direction=Math.sign(move.rate);
     // Do not call a lingering one-minute gain a fresh rally just after a dump.
     if((price-previous.price)*direction<=0)return;
     if(direction===lastDirection&&(!armed||t-lastTime<60))return;
     lastTime=t;lastDirection=direction;armed=false;
     const {span,rate}=move;
     events.push({i,time:Ten.hms(t),type:'velocity',kind:direction<0?'快速下杀':'快速拉升',
       name:row.name,c:row.code,change:Ten.pct(price,row.base),span,rate,
       source:span+' 秒涨速 '+(rate>0?'+':'')+rate.toFixed(2)+'% · '+move.from.toFixed(2)+' → '+price.toFixed(2)})
   }
   function resume(){
     const old=prior;prior=null;
     if(matched===old.samples.length){
       // Copy array shells so old chart snapshots remain immutable.
       samples=old.samples.slice();rates=old.rates.slice();events=old.events.slice();
       cursor={...old.cursor};({armed,lastTime,lastDirection}=old)
     }else{
       // Corrections, backfills and truncated feeds invalidate the state.
       // Replay only the already verified samples, then process the new tail.
       for(let i=0;i<matched;i++){
         const {t,price,slot}=old.samples[i];
         observe(t,price,clock,slot)
       }
     }
   }
   if(tape){
     // Iterate the actual changes, including a dip and recovery inside
     // the same cell. Only the table's displayed rate uses the last price.
     let k=0,last=-1,value;
     for(let i=0;i<=end;i++){
       const close=Math.min(clock.at(i),cutoff);
       while(k<tape.length){
         const q=tape[k],t=q.time?Ten.toSec(q.time):q[0];
         if(t>close)break;
         k++;
         if(t<34200||t>41400&&t<46800||t>54000)continue;
         last=t;value=q.price??q[1];
         observe(t,value,clock,i)
       }
       if(last>=0&&last<close&&!(last<=41400&&close>=46800))observe(close,value,clock,i)
     }
   }else if(row.history){
     for(let i=0;i<=end;i++){
       if(i>clock.mid&&row.bucket?.[i]<46800)continue;
       observe(clock.at(i),row.p[i],clock,i)
     }
   }else{
     // Sample on the source clock first. A 10-second or minute display may
     // contain multiple real reversals. Only the displayed rate is aggregated.
     const tick=line.tick?.time?Ten.toSec(line.tick.time):-1;
     const grid=line.frames3?.length||line.recentEdges?.length||line.extra3?.length?Three:Ten;
     const frames=grid===Three?line.frames3:line.frames,delays=grid===Three?line.delays3:line.delays;
     if(memo&&grid===Three&&clock===grid){
       const old=previous.get(line);
       if(old&&old.code===row.code&&old.name===row.name&&old.base===row.base&&
         old.first===first&&old.listedAt===listedAt)prior=old
     }
     const perMinute=60/grid.step;
     // Do not infer an order for conflicting prices in one second.
     const extra=new Map();
     function retain(slot,t,value){
       if(!extra.has(slot))extra.set(slot,new Map());
       const cell=extra.get(slot);
       cell.set(t,cell.has(t)&&cell.get(t)!==value?null:value)
     }
     for(const rows of [line.recentEdges,line.extra3])if(rows)for(const [time,value] of rows){
       const t=Ten.toSec(time);
       if(t>cutoff||t<34200||t>41400&&t<46800||t>54000||!(value>0))continue;
       retain(grid.index(time,true),t,value)
     }
     // A browser upgrade can leave both kinds of samples in one session.
     // Rebucket the legacy quotes by their true seconds, never by array index.
     if(grid===Three&&line.frames)line.frames.forEach((price,j)=>{
       if(!(price>0))return;
       const t=Ten.at(j)-(line.delays?.[j]||0);
       if(t>=34200&&t<=cutoff&&(t<=41400||t>=46800))retain(Three.index(Ten.hms(t),true),t,price)
     });
     if(tick>=34200&&tick<=cutoff&&(tick<=41400||tick>=46800)&&line.tick.price>0)
       retain(grid.index(line.tick.time,true),tick,line.tick.price);
     for(let i=0,n=grid.index(latest,true);i<=n;i++){
       const close=grid.at(i),offset=i<=grid.mid?i:i-grid.mid-1;
       let t=close,price=frames?.[i];
       if(price>0)t-=delays?.[i]||0;
       const cell=extra.get(i);
       if(!price&&!cell&&offset%perMinute===0)price=line.p?.[(i<=grid.mid?0:121)+offset/perMinute];
       if(cell){
         if(price>0)retain(i,t,price);
         for(const [at,v] of [...cell].sort(([a],[b])=>a-b))if(v>0)observe(at,v,grid,i)
       }else if(price>0)observe(t,price,grid,i)
     }
     // A last poll at 14:59:58 shares a slot with the official closing quote.
     // Preserve the earlier observation, but finish the slot at its true close.
     if(prior)resume();
     if(cutoff>=54000&&line.p?.[241]>0&&samples[samples.length-1]?.t!==54000)
       observe(54000,line.p[241],grid,grid.last);
     if(memo&&grid===Three&&clock===grid&&samples.length)
       memo.set(line,{code:row.code,name:row.name,base:row.base,first,listedAt,samples,rates,events,cursor,armed,lastTime,lastDirection})
   }
   return {rates,events}
 }
 function compile(sets,market,session,clock,plans,ranked,hotRow,archive){
   const stocks=new Map(),rates=new Map(),events=[],memo=new Map();
   for(const r of sets.flat()){
     const old=stocks.get(r.code);
     if(!old||r.first<old.first)stocks.set(r.code,{row:r,first:r.first,j:r.j})
   }
   for(const [code,p] of plans){
     if(!stocks.has(code))stocks.set(code,{row:market.byCode.get(code),j:3});
     Object.assign(stocks.get(code),{planLabel:p.planLabel||'交易计划',theme:p.theme})
   }
   for(const r of ranked){
     if(!stocks.has(r.code))stocks.set(r.code,{row:hotRow(r.code),j:3});
     Object.assign(stocks.get(r.code),{hot:true,rank:r.rank,captured:r.captured})
   }
   const latest=session.asof>market.latest?session.asof:market.latest;
   for(const [code,{row,first,captured,...meta}] of stocks){
     if(!row)continue;
     const line=session.lines[code]||{};
     let tape;
     if(!row.history&&archive?.day===session.day&&archive.stocks?.[code]?.length){
       tape=archive.stocks[code].slice();
       if(tape[0][0]>34200&&(line.open||line.p?.[0]))tape.unshift([34200,line.open||line.p[0]]);
       if(line.p?.[241]>0&&tape.at(-1)[0]<54000)tape.push([54000,line.p[241]])
     }
     const listedAt=meta.hot?(captured?clock.toSec(captured):0):Infinity;
     const start=meta.planLabel?0:first??(meta.hot?Infinity:0);
     const result=scan(row,line,clock,market.end,latest,start,tape,memo,listedAt);
     rates.set(code,result.rates);
     for(const e of result.events){
       const inTheme=first!=null&&e.i>=first;
       if(captured&&clock.seconds(e.time)<captured){
         // A late ranking cannot retroactively create a speed alert.
         // A concurrent position or theme keeps its own notification.
         if(inTheme||meta.planLabel){
           const {rank,hot,...independent}=meta;
           events.push({...e,...independent,inTheme})
         }
       }else events.push({...e,...meta,inTheme})
     }
   }
   previous=memo;
   return {rates,events}
 }
 return {scan,compile,qualifies,short,long}
})();
