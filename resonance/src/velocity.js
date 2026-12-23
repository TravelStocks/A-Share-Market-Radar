// Price returns over actual elapsed seconds, independent of yesterday's close.
// An archived tape is complete (unchanged prices are implicit). Live frames
// and minute bars are sparse. Never turn the chart's carried prices into ticks.
const Velocity=(()=>{
 const short=1,long=2,minTickMove=.02,epsilon=1e-9;
 const qualifies=(v,limit)=>v&&Math.abs(v.rate)+epsilon>=limit&&v.distance+epsilon>=minTickMove;
 function scan(row,line,clock,end,latest,first=0){
   const rates=[],events=[],samples=[];
   let start=0,lastTime=-Infinity,lastDirection=0,armed=true,previous=0;
   const cutoff=Ten.toSec(latest);
   function observe(t,price){
     if(!(price>0)||t<34200||t>54000||t>cutoff||t>41400&&t<46800)return;
     while(start<samples.length&&samples[start].t<t-65)start++;
     const measure=(seconds,tolerance)=>{
       let ref=null,error=tolerance+1;
       for(let k=start;k<samples.length;k++){
         const d=Math.abs(t-samples[k].t-seconds);
         if(d<error){ref=samples[k];error=d}
       }
       if(!ref)return null;
       return {span:t-ref.t,rate:Ten.pct(price,ref.price),distance:Math.abs(price-ref.price),from:ref.price}
     };
     const fast=measure(10,4),minute=measure(60,5);
     if(t-(samples.at(-1)?.t??0)>65)armed=true;
     const step=price-previous;
     previous=price;samples.push({t,price});
     const time=Ten.hms(t),i=Math.min(end,clock.index(time,true));
     rates[i]={fast,minute,t};
     if(i<first)return;
     const move=qualifies(fast,short)?fast:qualifies(minute,long)?minute:null;
     if(!move){
       if((fast||minute)&&(!fast||Math.abs(fast.rate)<short*.65)&&(!minute||Math.abs(minute.rate)<long*.65))armed=true;
       return
     }
     const direction=Math.sign(move.rate);
     // Do not call a lingering one-minute gain a fresh rally just after a dump.
     if(step*direction<=0)return;
     if(direction===lastDirection&&(!armed||t-lastTime<60))return;
     lastTime=t;lastDirection=direction;armed=false;
     const {span,rate}=move;
     events.push({i,time,type:'velocity',kind:direction<0?'快速下杀':'快速拉升',
       name:row.name,c:row.code,change:Ten.pct(price,row.base),span,rate,
       source:span+' 秒涨速 '+(rate>0?'+':'')+rate.toFixed(2)+'% · '+move.from.toFixed(2)+' → '+price.toFixed(2)})
   }
   if(row.history){
     for(let i=0;i<=end;i++){
       if(i>clock.mid&&row.bucket?.[i]<46800)continue;
       observe(clock.at(i),row.p[i])
     }
   }else{
     // Use timestamped frames in both display modes. A minute-only archive
     // produces only minute returns. Ignore undated samples and auction prices.
     const tick=line.tick?.time?Ten.toSec(line.tick.time):-1;
     for(let i=0,n=Ten.index(latest,true);i<=n;i++){
       const close=Ten.at(i),offset=i<=Ten.mid?i:i-Ten.mid-1;
       let t=close,price=null;
       if(line.frames?.[i]>0){
         t-=line.delays?.[i]||0;price=line.frames[i]
       }else if(offset%6===0)price=line.p?.[(i<=Ten.mid?0:121)+offset/6];
       if(tick>close-10&&tick<=close&&tick>=34200&&(!price||tick>=t)){
         t=tick;price=line.tick.price
       }
       if(price>0)observe(t,price)
     }
   }
   return {rates,events}
 }
 function compile(sets,market,session,clock,plans,ranked,hotRow){
   const stocks=new Map(),rates=new Map(),events=[];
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
     Object.assign(stocks.get(r.code),{hot:true,rank:r.rank})
   }
   const latest=session.asof>market.latest?session.asof:market.latest;
   for(const [code,{row,first,...meta}] of stocks){
     if(!row)continue;
     const result=scan(row,session.lines[code]||{},clock,market.end,latest,meta.hot||meta.planLabel?0:first);
     rates.set(code,result.rates);
     for(const e of result.events)events.push({...e,...meta,inTheme:first!=null&&e.i>=first})
   }
   return {rates,events}
 }
 return {scan,compile,qualifies,short,long}
})();
