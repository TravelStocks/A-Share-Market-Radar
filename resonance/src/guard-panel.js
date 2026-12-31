// A plan's clock is independent of chart granularity. On an intraday seek
// the pinned guard still follows the live feed. Dated archives use the cursor.
const GuardPanel=(()=>{
 let book=null,items=[],open=false,alerts=[],monitorCycle=null;
 const source=p=>p.heldOnly?'持仓':p.planLabel?'持仓＋计划':'交易计划';
 function compile(native,checking){
   const plans=PlanMonitor.guarded,prior=book;
   book=null;alerts=[];
   let fullCycle=cycle,nativeFlows=flows;
   if(!native&&plans.size){
     // Never use the full-market pools as a substitute for a review theme.
     native=Three.compile(s,false,false,historical?historical.tape:TRADE_TAPE,Watch.groups(),planStocks);
     nativeFlows=Relay.compile(native,Three,plans,native.end);
     fullCycle=Cycle.compile(native,s,nativeFlows,Three,native.end,Discipline.options(s.day,!!historical,s.day===Model.clock().day,title=>Watch.policy(title,s.day,s.prevDay),Watch.excluded))
   }
   // Market charts do not own the plan's review roster. Keep its leader
   // probes and synchronized team checks on the independent 3 s clock.
   monitorCycle=fullCycle;
   if(!historical){
     const groups=fullCycle?[...fullCycle.groups]:[];
     const teams=groups.map(([,g])=>g.monitors);
     stream.guard(s.day,plans,teams.flat().map(r=>r.code),teams,groups.map(([title])=>native.groups.get(title)[3]))
   }
   if(!plans.size){
     items=[];open=false;RiskWatch.compile(native,nativeFlows,plans,new Map(),fullCycle,checking);return
   }
   const nativeCycle=fullCycle.native;
   const risks=native===compiled?PlanMonitor.risks:PlanRisk.compile(native,Three,[...plans.values()],nativeCycle);
   RiskWatch.compile(native,nativeFlows,plans,risks,fullCycle,checking);
   book=Guard.compile(native,s,plans,nativeCycle,risks);
   book.archived=!!historical;
   if(!prior||prior.day!==book.day||prior.archived!==book.archived){
     open=false;PlanMonitor.reset()
   }
   if(!historical&&info.network)alerts=PlanMonitor.live(native,risks,Three)
 }
 function take(){
   const batch=alerts;
   alerts=[];
   return batch
 }
 function place(big){
   if(big)$('mainchart').prepend($('guard'));else $('mainchart').before($('guard'))
 }
 function chip(x){
   const a=x.causes[0],p=x.plan;
   const gap=x.coreGaps[0],pending=gap&&gap.name+(x.coreGaps.length>1?'等 '+x.coreGaps.length+' 只':'')+'待核';
   const status=x.quoteMissing?'行情待核':pending||'题材待核';
   const rule=x.causes.find(c=>c.id.startsWith('cycle/'));
   const areas=[...new Set(x.causes.map(c=>c.area).filter(Boolean))];
   const title=[p.name,...areas,a?.reason||x.checks[0]||status].join(' · ');
   return '<button data-guard-pin="'+p.code+'" data-rank="'+x.rank+'" title="'+esc(title)+'">'+
     '<small class="guardSource">'+source(p)+'</small><b>'+esc(p.name)+'</b><strong>'+esc(a?.label||status)+'</strong>'+
     (rule&&rule!==a?'<em>'+esc(rule.label)+'</em>':'')+
     (areas.length>1?'<small class="guardAreas">'+areas.length+' 个题材</small>':'')+
     (pending&&(a||x.quoteMissing)?'<em>'+esc(pending)+'</em>':x.missing&&a?'<em class="guardPending">待核</em>':'')+'</button>'
 }
 function detail(x){
   const {plan:p,time,stale:late,missing,price,causes}=x;
   const quote=x.age===Infinity?'等待本时段报价':late||x.overdue?(late?'停更 ':'延迟 ')+x.age+' 秒':x.quoteMissing?'报价待核':pct(price);
   const shown=new Set();
   const reasons=causes.map(a=>{
     const area=!a.area?'':shown.has(a.area)?esc(a.area)+'　':'<button data-guard-view="'+p.code+'" data-guard-area="'+esc(a.area)+'" title="查看该题材分时">'+esc(a.area)+' ↗</button>　';
     if(a.area)shown.add(a.area);
     return '<div><strong>'+esc(a.label)+'</strong><time>'+esc(a.since)+'</time>'+
       '<span>'+area+esc((a.unknown?'上次确认 · ':'')+a.reason)+'</span></div>'
   }).join('');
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
     now.active?(seek!=null?'风控跟随实时 · 图表回看':'实时监测'):now.hm>='11:30'&&now.hm<'13:00'?'午休':now.hm<'09:15'?'开盘前':now.hm<'09:25'?'竞价待报价':'非交易时段';
   $('guardLatest').hidden=!historical&&seek==null;
   $('guardToggle').disabled=!book;
   $('guardToggle').setAttribute('aria-expanded',String(open));
   $('guardRows').hidden=!open;
   el.hidden=!book&&!historical&&!reviewMode;
   RiskWatch.draw();
   const health=RiskReport.draw(now);
   if(!book){
     const notice=PlanMonitor.syncNote(now.day);
     const next=historical||notice?[]:PlanMonitor.upcoming();
     el.dataset.band=paused||notice?'warn':'observe';
     $('guardCount').textContent=notice||(next.length?next.length+' 只待执行':'无匹配计划');
     $('guardMode').textContent=historical||paused?mode:today&&now.active?'题材监测中':'未开始监测';
     set('guardPins','<span>'+esc(notice?'复盘 '+Watch.day+' · 尚未确认当日持仓与计划':next.length?next.join('、'):s.day+' 暂无对应持仓或交易计划')+'</span>');
     set('guardRows','');
     syncDialog();return
   }
   const slot=historical&&top<max?Three.index(times[top]):book.end;
   items=Guard.at(book,slot,today?now:null,s.lines,RiskWatch.extra,health);
   const unresolved=items.filter(x=>x.rank),unknown=items.filter(x=>x.missing);
   const pins=items.filter(x=>x.rank||x.missing);
   const late=items.filter(x=>x.stale);
   $('guardMode').textContent=late.length?(late.length===items.length?'全部报价停更':'部分报价停更')+(seek!=null?' · 图表回看':''):mode;
   el.dataset.band=items[0]?.rank>=3?'severe':pins.length||paused?'warn':'observe';
   $('guardCount').textContent=[items.length+' 只',unresolved.length?unresolved.length+' 未解除':'',unknown.length?unknown.length+' 待核':''].filter(Boolean).join(' · ');
   const sources=new Set(pins.map(x=>source(x.plan)));
   const common=sources.size===1&&pins.length>1?[...sources][0]:'';
   set('guardPins',(common?'<span class="guardCommon" aria-hidden="true">'+common+'</span>':'')+pins.map(chip).join('')||'<span>'+(paused?'行情待核':'未见持续风险信号')+'</span>');
   if(open)set('guardRows',items.map(detail).join(''));
   syncDialog()
 }
 // Native modal dialogs make the dashboard inert. Mirror the live risk
 // inventory in the dialog header without firing any sound or moving focus.
 let dialogs=[];
 function syncDialog(){
   const shown=dialogs.filter(d=>d.open);
   if(!shown.length)return;
   const now=Model.clock(),today=s&&!historical&&s.day===now.day;
   const live=today&&now.active;
   const risks=live&&book?items.filter(x=>x.rank||x.stale):[];
   const summary=risks.slice(0,2).map(x=>x.plan.name+' '+(x.causes[0]?.label||'停更待核'));
   if(risks.length>2)summary.push('另 '+(risks.length-2)+' 只');
   const fast=$('fastLine');
   if(live&&!fast.hidden){
     for(const flash of fast.children){
       const same=risks.slice(0,2).findIndex(x=>x.plan.code===flash.dataset.stock);
       if(same<0)summary.push(flash.textContent.trim());
       else if(flash.dataset.kind&&!summary[same].includes(flash.dataset.kind))summary[same]+=' · '+flash.dataset.kind
     }
   }
   const text=summary.length?'实时风控　'+summary.join(' · '):'';
   for(const d of shown){
     const badge=d.querySelector('.dialogGuard');
     if(badge.textContent!==text){badge.textContent=text;badge.title=text}
     badge.hidden=!text
   }
 }
 function initDialogs(){
   dialogs=[...document.querySelectorAll('dialog')].filter(d=>d.querySelector('.head'));
   const observer=new MutationObserver(syncDialog);
   for(const d of dialogs){
     const badge=document.createElement('div');
     badge.hidden=true;badge.className='dialogGuard';badge.setAttribute('role','alert');
     d.querySelector('.head').append(badge);
     observer.observe(d,{attributeFilter:['open']})
   }
   observer.observe($('fastLine'),{childList:true,attributeFilter:['hidden']})
 }
 function init(){
   initDialogs();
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
     const area=d.guardArea||x.causes.find(a=>a.area)?.area||x.plan.theme;
     if(area&&area!==theme&&compiled.groups.has(area))choose(area);
     stop();if(!historical)seek=null;
     pin=d.guardView;tab=ALL;on[3]=true;render();
     revealTrace()
   });
   RiskReport.init();
   function heartbeat(){
     if(historical||!s||!compiled||!book&&!reviewMode)return;
     draw();
     if(reviewMode&&seek==null){CyclePanel.draw();drawRelay();HotCore.refreshSentiment?.();themes();quoteCoverage()}
     spotlight.prune(RiskWatch.discard)
   }
   // Quote timestamps have second precision. Check at the exchange clock
   // boundary, independently of poll callbacks, even if a request hangs.
   function pulse(){
     setTimeout(pulse,1000-QuoteClock.now()%1000);
     heartbeat()
   }
   setTimeout(pulse,1000-QuoteClock.now()%1000);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)heartbeat()})
 }
 return {init,compile,place,draw,take,get monitorCycle(){return monitorCycle}}
})();
