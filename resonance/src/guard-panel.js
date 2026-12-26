// A plan's clock is independent of chart granularity. On an intraday seek
// the pinned guard still follows the live feed. Dated archives use the cursor.
const GuardPanel=(()=>{
 let book=null,items=[],stale=new Set(),open=false,alerts=[];
 const source=p=>p.heldOnly?'持仓':p.planLabel?'持仓＋计划':'交易计划';
 function compile(native){
   const plans=PlanMonitor.guarded,prior=book;
   book=null;alerts=[];
   if(!plans.size){items=[];open=false;stale.clear();return}
   let nativeCycle=cycle?.native;
   if(!native){
     // Never use the full-market pools as a substitute for a review theme.
     native=Three.compile(s,false,false,historical?historical.tape:TRADE_TAPE,Watch.groups(),planStocks);
     const groups=new Map();
     for(const [title,sets] of native.groups)groups.set(title,{cores:sets[3].filter(r=>Relay.isCore(r,plans))});
     nativeCycle=Cycle.compile(native,s,{groups},Three,native.end).native
   }
   const risks=native===compiled?PlanMonitor.risks:PlanRisk.compile(native,Three,[...plans.values()],nativeCycle);
   book=Guard.compile(native,s,plans,nativeCycle,risks);
   book.archived=!!historical;
   book.latestEvents=new Set();
   for(const {events} of risks.values())for(const e of events){
     if(e.i===book.end)book.latestEvents.add([e.c,e.kind,e.theme,e.severity,e.time].join('/'))
   }
   if(!prior||prior.day!==book.day||prior.archived!==book.archived){stale.clear();open=false;return}
   if(historical||!info.network||book.latest<=prior.latest)return;
   // Cover plan alarms even when the user is inspecting the market or
   // looking back on today's chart. Regular live alerts go through announce.
   if(!reviewMode||seek!=null)for(const {events} of risks.values())for(const e of events){
     if(prior.latestEvents.has([e.c,e.kind,e.theme,e.severity,e.time].join('/')))continue;
     const time=e.time>book.latest&&e.i===book.end?book.latest:e.time;
     if(time>prior.latest&&time<=book.latest&&Three.toSec(book.latest)-Three.toSec(time)<=15)alerts.push({...e,time})
   }
 }
 function extra(){
   const now=Model.clock(),batch=alerts;
   alerts=[];
   if(!historical&&now.active&&s.day===now.day&&batch.length)
     presentAlerts(batch.filter(e=>Math.abs(Three.toSec(now.time)-Three.toSec(e.time))<=20))
 }
 function place(big){
   if(big)$('mainchart').prepend($('guard'));else $('mainchart').before($('guard'))
 }
 function chip(x){
   const a=x.causes[0],p=x.plan;
   const status=x.quoteMissing?'行情待核':'题材待核';
   return '<button data-guard-pin="'+p.code+'" data-rank="'+x.rank+'" title="'+esc(p.name+' · '+(a?.reason||x.checks[0]||status))+'">'+
     '<small>'+source(p)+'</small><b>'+esc(p.name)+'</b><strong>'+esc(a?.label||status)+'</strong>'+
     (x.missing&&a?'<em>待核</em>':'')+'</button>'
 }
 function detail(x){
   const {plan:p,time,stale:late,missing,price,causes}=x;
   const quote=late?(Number.isFinite(x.age)?'停更 '+x.age+' 秒':'等待本时段报价'):x.quoteMissing?'报价待核':pct(price);
   const reasons=causes.map(a=>'<div><strong>'+esc(a.label)+'</strong><time>'+esc(a.since)+'</time>'+
     '<span>'+esc((a.area?a.area+' · ':'')+(a.unknown?'上次确认 · ':'')+a.reason)+'</span></div>').join('');
   const note=x.unlinked?'未匹配复盘题材，仅监测个股':!causes.length&&!missing?'未见持续风险信号':'';
   return '<article data-guard-row="'+p.code+'" data-rank="'+x.rank+'">'+
     '<div class="guardWho"><small>'+source(p)+'</small><b>'+esc(p.name)+'</b><span>'+p.code+'</span></div>'+
     '<div class="guardWhy">'+reasons+(note?'<p>'+note+'</p>':'')+
     x.checks.map(msg=>'<p>'+esc(msg)+'</p>').join('')+
     (p.stopLoss?'<p>止损预案　'+esc(p.stopLoss)+'</p>':'')+
     (p.failureAction?'<p>计划失效　'+esc(p.failureAction)+'</p>':'')+'</div>'+
     '<div class="guardQuote"><b class="'+(x.quoteMissing?'lag':sign(price))+'">'+quote+'</b><time>'+esc(time||'暂无报价')+'</time></div>'+
     '<button class="tool" data-guard-view="'+p.code+'">看分时 '+icon('right',12)+'</button></article>'
 }
 function draw(){
   const el=$('guard');
   const now=Model.clock(),today=!historical&&s.day===now.day;
   const paused=!historical&&now.active&&(!today||!info.network);
   const mode=historical?'档案回放 · 实时已暂停':paused?(today?'等待实时行情':'非今日行情 · 待核'):!today?'历史快照':
     now.active?(seek!=null?'风控跟随实时 · 图表回看':'实时监测'):now.hm>='11:30'&&now.hm<'13:00'?'午休':'非交易时段';
   $('guardLatest').hidden=!historical&&seek==null;
   $('guardToggle').disabled=!book;
   $('guardToggle').setAttribute('aria-expanded',String(open));
   $('guardRows').hidden=!open;
   el.hidden=!book&&!historical&&!reviewMode;
   if(!book){
     const next=historical?[]:PlanMonitor.upcoming();
     el.dataset.band=paused?'warn':'observe';
     $('guardCount').textContent=next.length?next.length+' 只待执行':'无匹配计划';
     $('guardMode').textContent=historical||paused?mode:'未开始监测';
     set('guardPins','<span>'+esc(next.length?next.join('、'):s.day+' 暂无对应持仓或交易计划')+'</span>');
     set('guardRows','');
     return
   }
   const slot=historical&&top<max?Three.index(times[top]):book.end;
   items=Guard.at(book,slot,today?now:null,s.lines);
   const unresolved=items.filter(x=>x.rank),unknown=items.filter(x=>x.missing);
   const pins=items.filter(x=>x.rank||x.missing);
   const late=items.filter(x=>x.stale),next=new Set(late.map(x=>x.plan.code));
   $('guardMode').textContent=late.length?(late.length===items.length?'全部报价停更':'部分报价停更')+(seek!=null?' · 图表回看':''):mode;
   el.dataset.band=items[0]?.rank>=3?'severe':pins.length||paused?'warn':'observe';
   $('guardCount').textContent=[items.length+' 只',unresolved.length?unresolved.length+' 未解除':'',unknown.length?unknown.length+' 待核':''].filter(Boolean).join(' · ');
   set('guardPins',pins.map(chip).join('')||'<span>'+(paused?'行情待核':'未见持续风险信号')+'</span>');
   if(open)set('guardRows',items.map(detail).join(''));
   // Never use request-start time or another security's quote as a heartbeat.
   const lost=late.filter(x=>x.time&&!stale.has(x.plan.code));
   stale=next;
   if(today&&lost.length&&info.network){
     const p=lost[0].plan;
     presentAlerts([{kind:'报价停更',time:now.time,name:p.name+(lost.length>1?'等 '+lost.length+' 只':''),planLabel:'持仓风控',
       type:'guard',reason:'最近报价 '+lost[0].time+' · 风险待核'}])
   }
 }
 function init(){
   $('guardToggle').onclick=()=>{open=!open;draw()};
   $('guardLatest').onclick=()=>$(historical?'backLive':'latest').click();
   $('guard').addEventListener('click',event=>{
     const d=event.target.closest('button')?.dataset;
     if(d?.guardPin){
       open=true;draw();
       const row=$('guardRows').querySelector('[data-guard-row="'+d.guardPin+'"]');
       row?.scrollIntoView({block:'nearest'});row?.querySelector('button')?.focus({preventScroll:true})
     }
     if(!d?.guardView)return;
     const x=items.find(r=>r.plan.code===d.guardView);
     if(!x)return;
     open=false;
     if(!reviewMode)switchView(true);
     const area=x.causes.find(a=>a.area)?.area||x.plan.theme;
     if(area&&area!==theme&&compiled.groups.has(area))choose(area);
     stop();if(!historical)seek=null;
     pin=d.guardView;tab=ALL;on[3]=true;render();
     $('graph').scrollIntoView({block:'nearest'})
   });
   setInterval(()=>{if(book&&!historical)draw()},1000);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden&&book)draw()})
 }
 return {init,compile,place,draw,extra}
})();
