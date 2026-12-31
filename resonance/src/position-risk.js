// Position sizes come from the dated holdings table only. A drawdown is
// measured from an observed intraday high, independent of cost or P&L.
const PositionRisk=(()=>{
 const epsilon=1e-9;
 const positive=(v,fallback)=>Number.isFinite(v)&&v>0?v:fallback;
 function drawdown(row,market,config={}){
   const limit=positive(config.drop,1.5),window=positive(config.minutes,1)*60;
   const states=Array(market.end+1).fill(null),events=[];
   if(!row)return {states,events};
   const cutoff=Three.toSec(market.latest);
   // Keep intra-slot highs and reversals. The model appends different
   // sources in batches; sort a copy, never reorder the shared tape.
   const points=(row.raw||[]).filter(q=>q.source!=='分钟价'&&q.source!=='盘中采样')
     .map(q=>({t:Three.toSec(q.time),price:q.price})).sort((a,b)=>a.t-b.t);
   let peak=0,highAt=null,last=null,price=null,since=null,k=0,conflict=false;
   const depth=()=>100*(peak-price)/peak;
   const reason=()=>'日内观测高点 '+peak.toFixed(2)+' → '+price.toFixed(2)+'，回撤 '+depth().toFixed(2)+'%';
   function observe(t,value,i){
     if(!(value>0)||!Number.isFinite(value)||t<34200||t>54000||t>41400&&t<46800)return;
     if(!row.history&&last!=null&&t-last>6)highAt=null;
     conflict=false;last=t;price=value;
     if(price>=peak){peak=price;highAt=t}
     const drop=depth();
     if(since&&drop<=limit/2+epsilon)since=null;
     if(since||highAt==null||t<=highAt||t-highAt>window||drop+epsilon<limit)return;
     since=Three.hms(t);
     events.push({i,time:since,reason:reason()+'（'+(t-highAt)+' 秒）',drop,peak,price,change:Three.pct(price,row.base)})
   }
   for(let i=0;i<=market.end;i++){
     const now=Math.min(Three.at(i),cutoff);
     // The observation window cannot cross lunch. Keep the morning high
     // and any open alarm until the next real quote proves a recovery.
     if(i===Three.mid+1){highAt=last=null}
     while(k<points.length&&points[k].t<=now){
       // Sources are appended in batches, so their order cannot settle a
       // disputed second. Hold the last verified price and alarm instead.
       const q=points[k++];
       let disputed=false;
       while(k<points.length&&points[k].t===q.t){
         if(points[k++].price!==q.price)disputed=true
       }
       if(disputed)conflict=true;
       else observe(q.t,q.price,i)
     }
     // The complete archived tape stores changes only. A live carried
     // price (quality 3) never acts as a fresh high or a recovery.
     if(row.history&&!conflict&&row.bucket[i]>=(i>Three.mid?46800:34200)&&now!==last)observe(now,row.p[i],i);
     if(since)states[i]={since,reason:reason(),unknown:conflict||last==null||now-last>6,drop:depth(),peak,price}
   }
   return {states,events}
 }
 // Unitless numbers, ranges and conditional instructions are ambiguous.
 function size(text){
   const raw=String(text??'').normalize('NFKC');
   if(/\d\s+\d/.test(raw))return null;
   const s=raw.replace(/\s+/g,'').replace(/^仓位:?/,'');
   if(s==='满仓')return 100;
   if(s==='半仓')return 50;
   if(s==='空仓')return 0;
   const pct=s.match(/^(\d+(?:\.\d+)?)%$/);
   if(pct)return +pct[1]<=100?+pct[1]:null;
   if(s==='半成'||s==='半成仓')return 5;
   const parts=s.match(/^(\d+(?:\.\d+)?|[零一二两三四五六七八九十])成(半)?(?:仓位?)?$/);
   if(!parts||parts[2]&&parts[1].includes('.'))return null;
   const n='零一二三四五六七八九十'.indexOf(parts[1].replace('两','二'));
   const value=(n<0?Number(parts[1]):n)*10+(parts[2]?5:0);
   return value<=100?value:null
 }
 function exposure(plans,membership,config={}){
   const cap=positive(config.cap,30),unknown=[],unlinked=[],byTheme=new Map(),seen=new Set();
   // A published title may itself contain a slash or enumeration comma.
   // Recognize it even when this holding is not a basket constituent.
   const titles=new Set();
   for(const names of membership.values())for(const name of names||[])if(name)titles.add(name.trim());
   let total=0;
   for(const [key,p] of plans){
     const code=p.code||key;
     if(!p.planLabel||seen.has(code))continue;
     seen.add(code);
     const value=size(p.positionSize),themes=new Set();
     const add=s=>{
       const name=s?.trim();
       if(name&&!/^(?:[-—/]+|暂无|待填|待定|待核|无|未知|其他|未分类|未匹配|全市场|持仓|交易计划)$/.test(name))themes.add(name)
     };
     for(const name of membership.get(code)||[])add(name);
     const specified=p.theme?.trim();
     if(specified&&titles.has(specified))add(specified);
     else if(specified)specified.split(/[、,，/／;；|｜]+/).forEach(add);
     if(!themes.size)unlinked.push(code);
     if(value==null){unknown.push(code);continue}
     if(!value)continue;
     total+=value;
     for(const theme of themes){
       if(!byTheme.has(theme))byTheme.set(theme,{theme,codes:[],percent:0});
       const g=byTheme.get(theme);g.codes.push(code);g.percent+=value
     }
   }
   const invalid=total>100+epsilon;
   const groups=[...byTheme.values()].sort((a,b)=>b.percent-a.percent);
   for(const g of groups){
     g.active=!invalid&&g.codes.length>=2&&g.percent+epsilon>=cap;
     g.percent=+g.percent.toFixed(6);
     g.reason=g.codes.length+' 只持仓合计 '+g.percent+'%'+(invalid?' · 总仓位异常，待核':g.active?' · 达到 '+cap+'% 提醒线':'')
   }
   return {groups,unknown,unlinked,total:+total.toFixed(6),invalid,count:seen.size,known:seen.size-unknown.length}
 }
 return {drawdown,exposure,size}
})();
