// The larger stock view reads the row at the current cursor. Quotes do
// not become trades: only a dated full tape may supply a flat interval.
const Trend=(()=>{
 let active='',kind='line',day='',info;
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
 // Main chart only. Use fixed trading-minute landmarks so the scale stays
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
 function bars(row,end){
   const out=Array(48).fill(null);
   const slot=sec=>sec>=34200&&sec<=41400?Math.max(0,Math.ceil((sec-34200)/300)-1):
     sec>=46800&&sec<=54000?24+Math.max(0,Math.ceil((sec-46800)/300)-1):-1;
   const stamp=i=>(i<24?34200:46800)+i%24*300;
   for(const p of row.raw.filter(p=>p.sec<=end&&p.price>0).sort((a,b)=>a.sec-b.sec)){
     const i=slot(p.sec);
     if(i<0)continue;
     const v=p.price,r=out[i]??={open:v,low:v,high:v};
     r.close=v;r.high=Math.max(r.high,v);r.low=Math.min(r.low,v)
   }
   let last;
   for(let i=0;i<48&&stamp(i)<=end;i++){
     if(row.history&&last&&!out[i])out[i]={open:last,high:last,low:last,close:last};
     const r=out[i];if(!r)continue;
     r.end=Math.min(end,stamp(i)+300);last=r.close
   }
   return out
 }
 function close(){if($('trendDialog').open)$('trendDialog').close()}
 function open(row){
   if(!row)return;
   stop();active=row.code;day=s.day;kind='line';
   $('trendDialog').showModal();refresh()
 }
 function refresh(){
   if(!$('trendDialog').open)return;
   const r=tableRows.find(x=>x.code===active);
   if(!r||day!==s.day||!reviewMode){close();return}
   const stamp=timeLabel(top),end=timeline.toSec(stamp),candles=kind==='k',data=bars(r,end);
   const {morning,span,end:cursor,slots}=session(timeline,top,stamp);
   const price=r.p[cursor],rate=r.v[cursor];
   $('trendName').textContent=r.name+'　'+r.code;
   $('trendReturn').textContent=pct(rate);
   $('trendReturn').className='num '+sign(rate);
   $('trendPrice').textContent=fmtPrice(price);
   $('trendSource').textContent=s.day+'  '+stamp+'　'+(r.history?'同日成交明细':candles?'采样 K 线 · 按已收到的报价汇总，可能遗漏区间高低点':'分时采样 · 断线处缺少报价')+
     (r.quality[cursor]===3?'　末价沿用 '+timeline.hms(r.bucket[cursor]):'');
   for(const btn of $('trendSwitch').children)btn.setAttribute('aria-pressed',btn.dataset.chart===kind);
   const values=data.filter(Boolean);
   if(!values.length||!r.base){
     info=null;set('trendPlot','<p class="empty">当前时点暂无走势数据</p>');set('trendPoint','');return
   }
   const w=Math.max(256,Math.floor($('trendPlot').clientWidth)),h=w<440?222:278;
   const a=w<440?47:60,b=w-12,y0=14,y1=h-32,cw=(b-a)/slots;
   const low=Math.min(...values.map(v=>v.low)),high=Math.max(...values.map(v=>v.high));
   const margin=Math.max(.02,(high-low)*.09,r.base*.001);
   const y=value=>y1-(value-low+margin)/(high-low+2*margin)*(y1-y0);
   const x=i=>a+(b-a)*i/span;
   const label=(v,x,y,pos='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+pos+'">'+v+'</text>';
   const line=(x,y,x2,y2,col,extra='')=>'<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" stroke="'+col+'" '+extra+'/>';
   let html='<svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+esc(r.name)+(candles?'五分钟K线':'分时走势')+'">';
   for(let j=0;j<=4;j++){
     const price=low-margin+(high-low+2*margin)*j/4;
     html+=line(a,y(price),b,y(price),'#263949')+label(fmtPrice(price),a-6,y(price)+4,'end')
   }
   const ticks=morning?['09:30','10:00','10:30','11:00','11:30']:['09:30','10:30','午休','14:00','15:00'];
   ticks.forEach((t,j)=>{
     if(w<365&&j%2)return;
     const pos=a+(b-a)*j/4;
     html+=line(pos,y0,pos,y1,'#27394a')+label(t,pos,h-9,j===0?'start':j===4?'end':'middle')
   });
   if(y(r.base)>y0&&y(r.base)<y1)html+=line(a,y(r.base),b,y(r.base),'#8191a3','stroke-dasharray="4 4"');
   const path=candles?null:trace(r.p,[r],timeline,cursor);
   if(candles){
     data.forEach((p,i)=>{
       if(!p)return;
       const col=p.close===p.open?'#afbfcc':p.close>p.open?'#ff6f78':'#41ddb2';
       const mid=a+cw*(i+.5),u=y(p.open),v=y(p.close);
       html+=line(mid,y(p.low),mid,y(p.high),col)+'<rect x="'+(mid-cw*.32)+'" y="'+Math.min(u,v)+'" width="'+cw*.64+'" height="'+Math.max(1.45,Math.abs(v-u))+'" fill="'+col+'"/>'
     })
   }else{
     let d='',pen=false;
     for(let i=0;i<=cursor;i++){
       const p=path[i];
       if(Number.isNaN(p))continue;
       if(!num(p)){pen=false;continue}
       if(pen&&i<cursor&&p===path[i-1]&&p===path[i+1])continue;
       d+=(pen?'L':'M')+x(i).toFixed(2)+' '+y(p).toFixed(2);pen=true
     }
     html+='<path d="'+d+'" stroke="#61cfff" stroke-width="2" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'
   }
   set('trendPlot',html+'<line id="trendGuide" y1="'+y0+'" y2="'+y1+'" stroke="#9bb4cb" stroke-dasharray="4 3"/></svg>');
   info={r,a,b,cw,x,data,candles,path,span,slots,cursor};inspect()
 }
 function inspect(clientX){
   if(!info)return;
   const {r,a,b,cw,x,data,candles,path,span,slots,cursor}=info;
   const frac=clientX==null?1:Math.max(0,Math.min(1,(clientX-$('trendPlot').getBoundingClientRect().left-a)/(b-a)));
   let i=candles?Math.min(Math.floor(frac*slots),data.findLastIndex(Boolean)):Math.min(cursor,Math.round(frac*span));
   // Between two minute observations, snap to the nearest quoted vertex.
   if(path&&Number.isNaN(path[i])){
     let left=i,right=i;
     while(left>0&&Number.isNaN(path[left]))left--;
     while(right<cursor&&Number.isNaN(path[right]))right++;
     i=i-left<=right-i?left:right
   }
   const coord=candles?a+(i+.5)*cw:x(i);
   for(const key of ['x1','x2'])$('trendGuide').setAttribute(key,coord);
   const p=data[i];
   $('trendPoint').textContent=candles?(p?timeline.hms(p.end)+'　开 '+fmtPrice(p.open)+'　高 '+fmtPrice(p.high)+'　低 '+fmtPrice(p.low)+'　收 '+fmtPrice(p.close):'此区间无报价'):
     timeLabel(i)+'　价格 '+fmtPrice(r.p[i])+'　涨跌幅 '+pct(r.v[i])
 }
 function init(){
   $('closeTrend').onclick=close;
   $('trendSwitch').onclick=e=>{if(e.target.dataset.chart){kind=e.target.dataset.chart;refresh()}};
   $('trendPlot').onpointermove=e=>inspect(e.clientX);
   $('trendPlot').onpointerdown=e=>inspect(e.clientX);
   $('trendPlot').onpointerleave=()=>inspect();
   $('trendDialog').onclose=()=>{info=null;active=''};
   window.addEventListener('resize',refresh)
 }
 return {init,open,refresh,bars,trace,session,windowRange}
})();
