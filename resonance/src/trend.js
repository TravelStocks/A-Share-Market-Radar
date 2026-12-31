// The larger stock view reads the row at the current cursor. Quotes do
// not become trades: only a dated full tape may supply a flat interval.
const Trend=(()=>{
 let active='',kind='line',day='',info,heldSlot=null,peers=[],anchor=null;
 // A comparison follows the visible table order at open, even when
 // live quotes change a price sort. Always read the current row by code.
 function browse(step){
   const ids=peerList(),pos=ids.indexOf(active);
   if(pos<0||ids.length<2)return;
   active=ids[(pos+step+ids.length)%ids.length];refresh()
 }
 function peerList(){
   const current=new Set(tableRows.map(r=>r.code));
   return peers.filter(code=>current.has(code))
 }
 // NaN skips a sub-minute drawing vertex. Null still breaks the line.
 // No derived prices enter the model, signals, cursor or tooltip.
 const visual=new WeakMap();
 function trace(values,rows,clock,end){
   const step=60/clock.step;
   if(step<=1||!rows.length||rows.some(r=>r.history))return values;
   let runs=visual.get(values);
   if(!runs){
     runs=[];
     for(let a=0;a+step<values.length;a=a===clock.mid?a+1:a+step){
       const b=a+step;
       if(!Number.isFinite(values[a])||!Number.isFinite(values[b]))continue;
       let ok=true;
       for(const r of rows){
         if(!r.quality||r.quality[a]!==1||![1,2].includes(r.quality[b])){ok=false;break}
         for(let i=a+1;i<b;i++)if(r.quality[i]&&r.quality[i]!==3){ok=false;break}
         if(!ok)break
       }
       if(ok)runs.push(a)
     }
     visual.set(values,runs)
   }
   if(!runs.length||runs[0]+step>end)return values;
   const v=values.slice(0,end+1);
   for(const a of runs){
     if(a+step>end)break;
     v.fill(NaN,a+1,a+step)
   }
   return v
 }
 // Use the displayed quote/replay time. A lunch snapshot can round up
 // to the first afternoon bucket on the 3s and 10s clocks.
 // Use fixed trading-minute landmarks so the scale stays
 // steady between transitions and never includes the afternoon before 13:00.
 function windowRange(clock,axis,zoom){
   const {end,morning}=axis,m=60/clock.step;
   if(zoom){
     const start=Math.max(0,clock.back(end,15)),length=end-start;
     return {start,span:length<=5*m?5*m:length<=10*m?10*m:Math.max(15*m,length)}
   }
   const span=morning?[15,30,60,90,120].find(n=>n*m>=end)*m:axis.span;
   return {start:0,span}
 }
 function session(clock,cursor,stamp=clock.times[cursor]){
   const morning=stamp<'13:00',span=morning?clock.mid:clock.last;
   return {morning,span,end:Math.min(cursor,span),slots:morning?24:48}
 }
 const barIndex=sec=>sec>=34200&&sec<=41400?Math.max(0,Math.ceil((sec-34200)/300)-1):
     sec>=46800&&sec<=54000?24+Math.max(0,Math.ceil((sec-46800)/300)-1):-1;
 function bars(row,end){
   const out=Array(48).fill(null);
   const stamp=i=>(i<24?34200:46800)+i%24*300;
   // First/last by exchange time. Equal seconds keep input order just as
   // in a stable sort. Late ticks need no copy or sort of a full day's tape.
   const first=new Int32Array(48),lastTime=new Int32Array(48);
   for(const {sec,price:v} of row.raw){
     if(sec>end||!Number.isFinite(v)||v<=0)continue;
     const i=barIndex(sec);
     if(i<0)continue;
     const r=out[i]??={open:v,low:v,high:v};
     if(!first[i]||sec<first[i]){first[i]=sec;r.open=v}
     if(sec>=lastTime[i]){lastTime[i]=sec;r.close=v}
     r.high=Math.max(r.high,v);r.low=Math.min(r.low,v)
   }
   let last;
   for(let i=0;i<48&&stamp(i)<=end;i++){
     if(i===24)last=null;
     if(row.history&&last&&!out[i]&&stamp(i)<end)out[i]={open:last,high:last,low:last,close:last};
     const r=out[i];if(!r)continue;
     r.end=Math.min(end,stamp(i)+300);last=r.close
   }
   return out
 }
 function close(){if($('trendDialog').open)$('trendDialog').close()}
 function open(row){
   if(!row)return;
   stop();active=row.code;day=s.day;kind='line';heldSlot=anchor=null;peers=tableRows.map(r=>r.code);
   $('trendDialog').showModal();refresh()
 }
 function refresh(){
   if(!$('trendDialog').open)return;
   const r=tableRows.find(x=>x.code===active);
   if(!r||day!==s.day||!reviewMode){close();return}
   const stamp=timeLabel(top),end=timeline.toSec(stamp),candles=kind==='k',data=bars(r,end);
   const sessionNow=session(timeline,top,stamp),{morning,end:cursor}=sessionNow;
   const {span}=windowRange(timeline,sessionNow,false);
   const slots=morning?span*timeline.step/300:48;
   const price=r.p[cursor],rate=r.v[cursor];
   const ids=peerList(),idx=ids.indexOf(active);
   $('trendPeers').hidden=ids.length<2;
   $('trendIndex').textContent=(idx+1)+' / '+ids.length;
   $('trendName').textContent=r.name+'　'+r.code;
   $('trendReturn').textContent=pct(rate);
   $('trendReturn').className='num '+sign(rate);
   $('trendPrice').textContent=fmtPrice(price);
   $('trendSource').textContent=s.day+'  '+stamp+'　'+(r.history?'同日成交明细':candles?'采样 K 线 · 按已收到的报价汇总，可能遗漏区间高低点':'分时采样 · 断线处缺少报价')+
     (r.quality[cursor]===3?'　末价沿用 '+timeline.hms(r.bucket[cursor]):'');
   for(const btn of $('trendSwitch').children)btn.setAttribute('aria-pressed',btn.dataset.chart===kind);
   const values=data.filter(Boolean);
   if(!values.length||!r.base){
     info=null;
     for(const a of ['aria-valuemax','aria-valuenow','aria-valuetext','role','tabindex'])$('trendPlot').removeAttribute(a);
     set('trendPlot','<p class="empty">当前时点暂无走势数据</p>');set('trendPoint','');return
   }
   const w=Math.max(256,Math.floor($('trendPlot').clientWidth)),h=w<440?222:278;
   const a=w<440?47:60,b=w-(w<440?12:66),y0=14,y1=h-32,cw=(b-a)/slots;
   let low=Math.min(...values.map(v=>v.low)),high=Math.max(...values.map(v=>v.high));
   if(!candles)for(let i=0;i<=cursor;i++)if(num(r.p[i])){
     low=Math.min(low,r.p[i]);high=Math.max(high,r.p[i])
   }
   const margin=Math.max(.02,(high-low)*.09,r.base*.001);
   const y=value=>y1-(value-low+margin)/(high-low+2*margin)*(y1-y0);
   const x=i=>a+(b-a)*i/span;
   const label=(v,x,y,pos='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+pos+'">'+v+'</text>';
   const line=(x,y,x2,y2,col,extra='')=>'<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" stroke="'+col+'" '+extra+'/>';
   let html='<svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(r.name)+(candles?'五分钟K线':'分时走势')+'">';
   for(let j=0;j<=4;j++){
     const price=low-margin+(high-low+2*margin)*j/4;
     html+=line(a,y(price),b,y(price),'#263949')+label(fmtPrice(price),a-6,y(price)+4,'end');
     if(w>=440)html+=label(pct(Model.pct(price,r.base)),w-2,y(price)+4,'end')
   }
   const parts=morning&&slots<24&&slots!==12?3:4;
   const ticks=morning?Array.from({length:parts+1},(_,i)=>timeline.times[i*span/parts].slice(0,5)):['09:30','10:30','午休','14:00','15:00'];
   ticks.forEach((t,j)=>{
     if(w<365&&parts===4&&j%2)return;
     const pos=a+(b-a)*j/parts;
     html+=line(pos,y0,pos,y1,'#27394a')+label(t,pos,h-9,j===0?'start':j===parts?'end':'middle')
   });
   if(y(r.base)>y0&&y(r.base)<y1)html+=line(a,y(r.base),b,y(r.base),'#8191a3','stroke-dasharray="4 4"');
   const path=candles?null:trace(r.p,[r],timeline,cursor);
   if(candles){
     data.forEach((p,i)=>{
       if(!p)return;
       const col=p.close===p.open?'#afbfcc':p.close>p.open?'#ff6f78':'#41ddb2';
       const mid=a+cw*(i+.5),u=y(p.open),v=y(p.close),body=Math.min(cw*.64,w<440?26:44);
       html+=line(mid,y(p.low),mid,y(p.high),col)+'<rect x="'+(mid-body/2)+'" y="'+Math.min(u,v)+'" width="'+body+'" height="'+Math.max(1.45,Math.abs(v-u))+'" fill="'+col+'"/>'
     })
   }else{
     let d='',pen=false;
     for(let i=0;i<=cursor;i++){
       const p=path[i];
       if(Number.isNaN(p))continue;
       if(!num(p)){pen=false;continue}
       if(pen&&i<cursor&&p===path[i-1]&&p===path[i+1])continue;
       d+=(pen?'L':'M')+x(i).toFixed(2)+' '+y(p).toFixed(2);
       if(!pen)d+='h0.01';
       pen=true
     }
     html+='<path d="'+d+'" stroke="#61cfff" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'
   }
   set('trendPlot',html+'<line id="trendGuide" y1="'+y0+'" y2="'+y1+'" stroke="#9bb4cb" stroke-dasharray="4 3"/><circle id="trendMark" r="3.8" fill="#fff" stroke="#1b3960" stroke-width="1.3"/></svg>');
   const el=$('trendPlot');
   el.tabIndex=0;el.setAttribute('role','slider');
   el.setAttribute('aria-label',r.name+(candles?' 5 分 K':' 分时')+'，左右键逐点查看，End 返回最新点');
   info={r,a,b,cw,x,y,data,candles,path,span,cursor};inspect(null,heldSlot)
 }
 function inspect(clientX,slot){
   if(!info)return;
   const {r,a,b,cw,x,y,data,candles,path,span,cursor}=info;
   const seconds=timeline.toSec(timeLabel(cursor)),bar=barIndex(seconds);
   const plot=$('trendPlot'),limit=candles?Math.min(47,bar):cursor;
   let i=slot??limit;
   if(clientX!=null){
     const offset=clientX-plot.getBoundingClientRect().left-a;
     i=candles?Math.floor(offset/cw):Math.round(offset/(b-a)*span)
   }
   i=Math.min(limit,Math.max(0,i));
   // Skip only sub-minute vertices that were omitted from the trace.
   // Real gaps remain selectable and show no price.
   if(path&&Number.isNaN(path[i])){
     let left=i,right=i;
     while(left>0&&Number.isNaN(path[left]))left--;
     while(right<cursor&&Number.isNaN(path[right]))right++;
     i=i-left<=right-i?left:right
   }
   info.picked=i;
   const coord=candles?a+(i+.5)*cw:x(i);
   for(const key of ['x1','x2'])$('trendGuide').setAttribute(key,coord);
   const p=data[i],price=candles?p?.close:r.p[i];
   const dot=$('trendMark');
   dot.setAttribute('visibility',num(price)?'visible':'hidden');
   if(num(price)){dot.setAttribute('cx',coord);dot.setAttribute('cy',y(price))}
   const stamp=candles?(p?timeline.hms(p.end):timeline.hms(Math.min(seconds,(i<24?34200:46800)+(i%24+1)*300))):timeLabel(i);
   const partial=candles&&p&&p.end!==(i<24?34200:46800)+(i%24+1)*300;
   const pctValue=candles?Model.pct(price,r.base):r.v[i];
   const details=candles?['开','高','低','收'].map((key,j)=>'<span>'+key+' <b>'+fmtPrice([p?.open,p?.high,p?.low,p?.close][j])+'</b></span>').join(''):
     '<span>价格 <b>'+fmtPrice(price)+'</b></span>';
   const held=!candles&&r.quality[i]===3;
   const meta=partial?' · 形成中':held?' · 沿用 '+timeline.hms(r.bucket[i]):'';
   const html='<div><time>'+stamp+meta+'</time>'+(num(price)?'<span>较昨收 <b class="'+sign(pctValue)+'">'+pct(pctValue)+'</b></span>':'<span>暂无报价</span>')+'</div>'+
     (num(price)?'<div class="trendValues">'+details+'</div>':'');
   set('trendPoint',html);
   info.stamp=stamp;
   plot.setAttribute('aria-valuemax',limit);plot.setAttribute('aria-valuenow',i);
   plot.setAttribute('aria-valuetext',$('trendPoint').textContent)
 }
 function move(e){
   if(!info||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();
   const step=e.key==='ArrowLeft'?-1:1;
   let i=e.key==='Home'?0:e.key==='End'?null:info.picked+step;
   while(i!=null&&Number.isNaN(info.path?.[i]))i+=step;
   inspect(null,i);hold(e.key==='End')
 }
 function hold(latest=false){
   heldSlot=latest||!info?null:info.picked;
   anchor=heldSlot==null?null:info.stamp
 }
 function change(next){
   if(!next||kind===next)return;
   kind=next;
   heldSlot=anchor==null?null:kind==='k'?barIndex(timeline.toSec(anchor)):timeline.index(anchor);
   refresh()
 }
 function init(){
   $('closeTrend').onclick=close;
   $('trendPrev').onclick=()=>browse(-1);
   $('trendNext').onclick=()=>browse(1);
   $('trendDialog').onkeydown=e=>{
     if(!['PageUp','PageDown'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return;
     e.preventDefault();browse(e.key==='PageUp'?-1:1)
   };
   $('trendSwitch').onclick=e=>change(e.target.dataset.chart);
   const plot=$('trendPlot');
   plot.onkeydown=move;
   plot.onpointermove=e=>{inspect(e.clientX);if(e.pointerType!=='mouse')hold()};
   plot.onpointerdown=e=>{inspect(e.clientX);hold()};
   plot.onpointerleave=()=>inspect(null,heldSlot);
   $('trendDialog').onclose=()=>{info=null;active='';peers=[]};
   window.addEventListener('resize',refresh)
 }
 return {init,open,refresh,bars,trace,session,windowRange}
})();
