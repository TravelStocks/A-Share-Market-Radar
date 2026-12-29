// Compute follow-up on demand. Evidence stays in the current page.
const PhasePanel=(()=>{
 let area='',kind='',id='',selected,session;
 const status={short:'时段不足',pending:'待满时',missing:'缺数'};
 const option=(key,text)=>'<option value="'+esc(key)+'">'+esc(text)+'</option>';
 const amount=(v,w)=>'<span class="'+sign(v)+'">'+(v==null?(status[w.status]||'缺数'):pct(v))+'</span>';
 const tone=r=>signalStyle(r.kind).risk||r.recovering?'caution':'move';
 function start(){
   session=s.day+'/'+!!historical;area=reviewMode?theme:'';kind=id='';selected=null
 }
 function delivery(row){
   if(historical)return '';
   const r=FastRisk.stats().rows.find(x=>x.kind===row.kind&&x.name===row.theme&&x.time===row.time);
   if(!r)return '<div class="proofTime">本页无匹配的实时上屏记录</div>';
   if(r.observedOnly)return '<div class="proofTime">原始时刻待核，未计上屏用时</div>';
   const late=r.missed||r.input>FastRisk.deadline||r.total>FastRisk.deadline;
   const ms=v=>v==null?'未测':(v/1000).toFixed(3)+' 秒';
   return '<div class="proofTime'+(late?' incomplete':'')+'">'+(late?'超过 '+FastRisk.deadline/1000+' 秒':'实时记录')+
     (r.verified?'　分笔核实':'')+'　到达 '+ms(r.input)+'　上屏 '+(r.missed?'未确认':ms(r.total))+
     (r.total!=null&&r.input!=null?'　到达后用时 '+ms(r.total-r.input):'')+'</div>'
 }
 function detail(r){
   const cores=r.stocks.filter(x=>x.core);
   const grid='<div class="proofGrid"><b>核心 / 触发价</b><b>1 分钟</b><b>5 分钟</b><b>15 分钟</b>'+
     cores.map(x=>'<div><strong>'+esc(x.name)+'</strong><small>'+(x.base?x.base.toFixed(2)+' · '+x.source:'缺秒级价')+'</small></div>'+
       x.changes.map((v,i)=>amount(v,r.windows[i])).join('')).join('')+
     '<b>核心等权</b>'+r.windows.map(w=>amount(w.mean,w)).join('')+
     (r.rear?'<b>后排上涨</b>'+r.windows.map(w=>'<span title="上涨 / 可核">'+
       (w.follow?w.advancing+'/'+w.follow:status[w.status]||'缺数')+'</span>').join(''):'')+'</div>';
   const next=r.next;
   const elapsed=next&&(next.seconds<60?next.seconds+' 秒':Math.floor(next.seconds/60)+' 分 '+next.seconds%60+' 秒');
   return '<div class="proofTitle '+tone(r)+'"><time>'+esc(r.time)+'</time><b>'+esc(r.kind)+'</b><strong>'+esc(r.theme)+
     '</strong><button data-revisit>回看分时 ↗</button></div>'+
     (r.observedOnly?'<div class="incomplete">首触时刻待核，以下从首次观测起算</div>':'')+
     '<p class="proofWhy">'+esc(r.reason)+'</p>'+delivery(r)+grid+
     (r.rear?'<div class="proofTime">后排共 '+r.rear+' 只，显示上涨数 / 可核数</div>':'')+
     (next?'<div class="proofNext">同题材下一信号　<time>'+next.time+'</time>　<b>'+esc(next.kind)+'</b>　间隔 '+elapsed+'</div>':'')+
     '<p>涨跌幅相对信号时点。含重点风控股，核心报价齐全才算等权。仅用两端的分笔或 3 秒内报价，午休和收盘不跨段。</p>'
 }
 function draw(data,time){
   if(session!==s.day+'/'+!!historical)start();
   const {market,cycle,phases,verifying}=data;
   if(data.proof?.time!==time){
     const events=phases.events.filter(e=>e.kind!=='强回流'||verifying.get(e.theme)!==e.time);
     data.proof={time,rows:PhaseReview.compile(market,cycle,events.concat(cycle.events),time)}
   }
   const all=data.proof.rows;
   if(!cycle.groups.has(area))area='';
   const scoped=area?all.filter(x=>x.theme===area):all;
   const counts=new Map();
   for(const r of scoped)counts.set(r.kind,(counts.get(r.kind)||0)+1);
   set('phaseArea',option('','全部复盘题材')+[...cycle.groups.keys()].map(k=>option(k,k)).join(''));
   set('phaseKind',option('','全部信号 · '+scoped.length)+PhaseReview.kinds.map(k=>option(k,k+' · '+(counts.get(k)||0))).join(''));
   $('phaseArea').value=area;$('phaseKind').value=kind;
   const rows=kind?scoped.filter(x=>x.kind===kind):scoped;
   selected=rows.find(r=>r.id===id)||rows[0];
   if(!selected){
     set('reportContent','<p class="proofEmpty">截至 '+time+'，当前筛选下暂无信号。</p><p>可切换题材或信号类型。仅有分钟价的股票无法验证秒级共振。</p>');
     return
   }
   const tally=PhaseReview.summary(rows);
   const summary='<div class="proofCount">5 分钟可核 <b>'+tally.n+'/'+rows.length+'</b>　多数核心上涨 <b>'+tally.up+
     '</b> 次　下跌 <b>'+tally.down+'</b> 次</div>';
   const list=rows.length<=1?'':'<div class="proofLabel">选择信号查看明细<span>5 分钟核心等权</span></div>'+
     rows.map(r=>'<button class="proofRow '+tone(r)+'" data-proof="'+esc(r.id)+'" aria-pressed="'+(selected===r)+'">'+
       '<time>'+r.time+'</time><b>'+esc(r.kind)+'</b><span>'+esc(r.theme)+'</span>'+amount(r.windows[1].mean,r.windows[1])+'</button>').join('');
   set('reportContent',summary+detail(selected)+list)
 }
 function init(render){
   $('phaseArea').onchange=e=>{area=e.target.value;id='';render()};
   $('phaseKind').onchange=e=>{kind=e.target.value;id='';render()};
   $('reportContent').addEventListener('click',event=>{
     const item=event.target.closest('[data-proof]');
     if(item){
       id=item.dataset.proof;render();$('reportBody').scrollTop=0;
       $('reportContent').querySelector('[data-revisit]')?.focus({preventScroll:true});
       return
     }
     if(!event.target.closest('[data-revisit]')||!selected)return;
     const r=selected;
     $('riskReport').close();
     if(!reviewMode)switchView(true);
     if(!compiled.groups.has(r.theme))return;
     if(theme!==r.theme)choose(r.theme);
     pin=r.focus||'';on[3]=true;
     jump(index(r.time,true));
     $('graph').scrollIntoView({block:'nearest'})
   })
 }
 return {start,init,draw}
})();
