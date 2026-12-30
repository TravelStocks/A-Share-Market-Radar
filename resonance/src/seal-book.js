// Each entry is an observed queue at the daily upper limit, in lots.
// Use exchange times, never fetch time. Quotes beyond the cursor stay hidden.
const SealBook=(()=>{
 const maxGap=6;
 const lots=n=>n.toLocaleString('zh-CN')+' 手';
 const compact=n=>n<10000?n+'手':+(n/10000).toFixed(2)+'万手';
 const pctChange=n=>(n>0?'+':'')+n.toFixed(1)+'%';
 const phase=t=>t<='11:30:00'?0:t<'13:00:00'?1:t<'14:57:00'?2:t<'15:00:00'?3:4;
 function read(book,cut,sealed){
   let lo=0,hi=book?.length||0;
   while(lo<hi){
     const m=(lo+hi)>>1;
     if(book[m][0]<=cut)lo=m+1;else hi=m
   }
   let i=lo-1;
   while(i>=0&&!(book[i][1]>0))i--;
   if(i<0)return null;
   const [time,qty]=book[i],anchor=Model.toSec(time),session=phase(time);
   const ref=cut>'11:30:00'&&cut<'13:00:00'?'11:30:00':cut;
   const fresh=sealed&&i===lo-1&&phase(ref)===session&&(session===4||Model.toSec(ref)-anchor<=maxGap);
   // Walk back only through continuous samples. Never bridge an open,
   // missing depth, lunch, the closing auction or an old quote.
   const points=[];
   for(let j=i;j>=0;j--){
     const [stamp,n]=book[j],sec=Model.toSec(stamp);
     if(!(n>0)||phase(stamp)!==session||anchor-sec>60||
       (points.length&&(session===4||points.at(-1).sec-sec>maxGap)))break;
     points.push({stamp,sec,n})
   }
   const prev=points[1]?.n,diff=prev?qty-prev:null;
   return {time,qty,points,fresh,close:session===4,diff,change:prev?100*diff/prev:null,
     peak:Math.max(...points.map(p=>p.n))}
 }
 function cutoff(){
   const now=Model.clock(),live=!historical&&seek==null&&now.day===s.day;
   return live?now.time:Model.seconds(timeLabel(top))
 }
 const sealed=r=>r.status==='封板'||r.status==='回封';
 function inspect(r,cut){
   if(!sealed(r)&&r.status!=='炸板'&&r.status!=='待核')return null;
   return read(s.lines[r.code]?.sealBook,cut,sealed(r))
 }
 function chip(r,cut){
   const b=inspect(r,cut);
   if(!b)return sealed(r)?'<span class="sealNone" title="该时点无可核实的涨停买一快照">封单 —</span>':'';
   const head=b.fresh?'封 '+compact(b.qty):r.status==='炸板'?'封单回看':'封单待核';
   const diff=b.change==null?'':b.change===0?'较前持平':'较前 '+pctChange(b.change);
   // Keep a drop visible when a new quote repeats the smaller queue.
   const belowPeak=b.diff===0&&b.qty<b.peak;
   const sub=!b.fresh?'':b.close?(b.time>'15:00:00'?'盘后':'收盘'):
     belowPeak?'较峰 '+pctChange(100*(b.qty/b.peak-1)):diff||'首个样本';
   const hint=(b.fresh?'':'上次有效 ')+b.time+' · 封单 '+lots(b.qty)+(diff?' · '+diff:'')+(belowPeak?' · '+sub:'')+' · 查看封单变化';
   return '<button class="sealChip '+(!b.fresh?'past':b.diff<0||belowPeak?'thinner':b.diff>0?'thicker':'')+'" data-seal="'+r.code+'" title="'+esc(hint)+'" aria-label="'+esc(r.name+' '+hint)+'">'+
     '<span>'+head+'</span>'+(sub?'<small>'+sub+'</small>':'')+'</button>'
 }
 function graph(b){
   if(b.points.length<2)return '';
   const pts=[...b.points].reverse(),start=pts[0].sec,end=pts.at(-1).sec;
   const coords=pts.map(p=>[(4+492*(p.sec-start)/(end-start)).toFixed(1),(84-78*p.n/b.peak).toFixed(1)].join(',')).join(' ');
   return '<div class="sealScale"><span>买一量 · 手</span><span>近 60 秒内连续快照 · '+(end-start)+' 秒</span></div>'+
     '<svg viewBox="0 0 500 88" role="img" aria-label="涨停价买一量，纵轴从零到峰值"><path d="M4 6H496M4 45H496M4 84H496" stroke="#384452" stroke-dasharray="4 4"/>'+
     '<polygon points="4,84 '+coords+' 496,84" fill="#73b4ff18"/><polyline points="'+coords+'" fill="none" stroke="#83bfff" stroke-width="2.5" stroke-linejoin="round"/></svg>'+
     '<div class="sealScale"><span>'+pts[0].stamp+'</span><span>'+b.time+'</span></div>'
 }
 let active='',day='',expiry;
 function detail(cut){
   if(!$('sealDialog').open)return;
   const r=tableRows.find(x=>x.code===active);
   if(!r||s.day!==day){$('sealDialog').close();return}
   const b=inspect(r,cut);
   if(!b){set('sealDetail','<p>当前时点没有可核实的封单快照。</p>');return}
   const state=!b.fresh?(r.status==='炸板'?'已炸板 · 上次有效':'待核 · 上次有效'):b.close?(b.time>'15:00:00'?'盘后快照':'收盘快照'):historical||seek!=null?'回放快照':'盘口快照';
   const price=s.lines[r.code].up,delta=b.diff==null?'—':(b.diff>0?'+':'')+lots(b.diff);
   const change=b.diff==null?'':pctChange(b.change)+' · '+(b.points[0].sec-b.points[1].sec)+'秒';
   const yuan=Math.round(price*b.qty*100);
   const amount=yuan.toLocaleString('zh-CN');
   const short=yuan>=1e8?(yuan/1e8).toFixed(2)+' 亿元':yuan>=1e4?(yuan/1e4).toFixed(2)+' 万元':amount+' 元';
   const rows=b.points.slice(0,6).map((p,i)=>{
     const before=b.points[i+1]?.n,d=before?p.n-before:null;
     return '<div><span>'+p.stamp+'</span><b>'+lots(p.n)+'</b><span class="'+(d<0?'sealDrop':d>0?'pos':'')+'">'+(d==null?'—':(d>0?'+':'')+lots(d))+'</span></div>'
   }).join('');
   set('sealDetail','<div class="sealScale"><b>'+state+' · '+b.time+'</b><span>涨停价 '+fmtPrice(price)+'</span></div>'+
     '<div class="sealGrid"><div>封单量<strong>'+lots(b.qty)+'</strong><span title="'+amount+' 元">约 '+short+'</span></div>'+
     '<div>较上次<strong class="'+(b.diff<0?'sealDrop':'')+'">'+delta+'</strong>'+change+'</div>'+
     '<div>本段峰值<strong>'+lots(b.peak)+'</strong>'+(b.points.length>1?'较峰值 '+pctChange(100*(b.qty/b.peak-1)):'暂无连续对比')+'</div></div>'+
     graph(b)+'<div class="sealSamples"><div><span>快照时间</span><span>封单量</span><span>较前变化</span></div>'+rows+'</div>')
 }
 function open(code){
   const r=tableRows.find(x=>x.code===code);if(!r)return;
   stop();active=code;day=s.day;
   $('sealName').textContent=r.name+' · 封单变化';
   $('closeSeal').onclick=()=>$('sealDialog').close();
   $('sealDialog').showModal();detail(cutoff())
 }
 // If the whole feed stalls, retire displayed quantities without waiting
 // for another quote. Do not refresh the model or trigger alerts here.
 function refresh(cut){
   clearTimeout(expiry);detail(cut);
   if(historical||seek!=null||cut>='15:00:00'||!$('tb').querySelector('.sealChip:not(.past)'))return;
   expiry=setTimeout(()=>{
     const t=cutoff();
     for(const btn of $('tb').querySelectorAll('.sealChip:not(.past)')){
       const r=tableRows.find(x=>x.code===btn.dataset.seal);
       if(r&&!inspect(r,t)?.fresh){invalidatePane('tb');btn.outerHTML=chip(r,t)}
     }
     refresh(t)
   },1000)
 }
 return {read,cutoff,inspect,chip,open,refresh}
})();
