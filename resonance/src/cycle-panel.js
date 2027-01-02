// The personal interpretation stays separate from the observable two signals.
const CyclePanel=(()=>{
 let active='',choice={},saved=true,instant=null;
 // A verified floor in a range/fall group is sufficient on its own.
 // Time the first visible decision. The full rebuild still owns the
 // trading state and can attach a card to this same measurement.
 function showLock(repairedAt){
   draw();
   if(!instant.observedOnly)FastRisk.announced([{type:'cycle',kind:'周期禁做',theme:instant.title,
     time:instant.time,focus:instant.code,repairedAt,instantLock:true}])
 }
 function floor(title,code,name,time,observedOnly,kind,received){
   if(historical||!reviewMode||seek!=null||theme!==title||!cycle||cycle.state(title,max)?.lock)return;
   if(instant?.book===cycle&&instant.title===title)return;
   const reason=name+' '+(kind||'跌停')+(observedOnly?'，首触时刻待核':'')+' · 当日禁做，下一交易日重评';
   instant={book:cycle,day:s.day,title,code,name,time,observedOnly,reason};
   showLock(received)
 }
 function recover(session,c,time){
   if(!instant||instant.book!==cycle||session!==s||instant.day!==s.day||instant.code!==c||time>=instant.time||
      historical||seek!=null||!reviewMode||instant.title!==theme)return;
   instant.time=time;instant.observedOnly=false;
   instant.reason=instant.name+' '+time+' 触跌停 · 当日禁做，下一交易日重评';
   showLock(Date.now())
 }
 const key=()=>JSON.stringify([s.day,theme,!!historical]);
 function load(){
   active=key();saved=true;
   choice=Discipline.get(s.day,theme,!!historical);
   $('cycleStage').value=choice.stage||'';$('cycleRival').value=choice.rival||'';
   $('priorClimax').value=choice.climax||'';
   $('priorSplit').checked=choice.priorSplit
 }
 function change(){
   choice={stage:$('cycleStage').value,rival:$('cycleRival').value,climax:$('priorClimax').value,priorSplit:$('priorSplit').checked};
   saved=Discipline.set(s.day,theme,!!historical,choice);
   rebuild(s)
 }
 function leaders(g){
   const pick=(role,re)=>g.cores.find(r=>r.positionRole===role)||g.cores.find(r=>!r.positionRole&&re.test(r.role));
   const lead=pick('lead',/总龙|^龙头$/),other=pick('catch',/补涨龙/);
   const prev=other&&compiled.memberships.get(other.code)?.[1]?.boards;
   const note=!other?'管理个股中可指定补涨龙':prev===3?'三进四日 · 不论成败按计划退出':
     prev>3?'已过三板 · 不追补涨':!lead?'先确认总龙':prev===2?'二进三日 · 仅复核打板条件':'不在已核实的二进三窗口';
   return {lead,other,note,exit:prev===3}
 }
 function explain(phase){
   const {stage,rival}=choice;
   if(stage==='range')return '高位震荡时先排查出货和下降波段，反弹不追。';
   if(stage==='fall')return '手动标记为退潮期，暂停参与，等重新评估阶段。';
   if(stage==='shock')return (rival==='none'?'未见资金分流，观察超跌后的修复。':rival==='yes'?'已有其他题材分流，回流假设要重新评估。':'先核查有没有其他题材争夺资金。')+'已有持仓复核退出预案，不新增套利。';
   if(phase.returning)return '观察到核心修复和后排接力。按个人纪律可重新评估出手条件，先核对环境、题材与个股，优先看总龙。';
   return stage==='rise'?'核查总龙能否稳在高位、带动后排，再看补涨的身位。':'题材阶段、公告影响和资金分流由你判断。行情信号单独计算。'
 }
 function draw(){
   const bar=$('cycleBar'),dialog=$('cycleDialog');
   bar.hidden=$('stageBadge').hidden=!reviewMode;
   if(reviewMode){
     const current=Watch.stage(theme);
     $('stageBadge').textContent=current.label;
     $('stageBadge').title=current.from+' · 点击核对或修改题材阶段';
     $('stageBadge').dataset.risk=['range','fall'].includes(cycle.groups.get(theme)?.policy.stage)?'1':'0';
     $('cycleStage').options[0].textContent='跟随复盘 · '+(Watch.originalStage(theme)||'阶段待核')
   }
   $('phaseState').hidden=true;
   if(!reviewMode){RhythmPanel.hide();if(dialog.open)dialog.close();return}
   if(active!==key())load();
   if(instant&&(instant.book!==cycle||instant.day!==s.day))instant=null;
   const g=cycle.groups.get(theme),currentState=cycle.state(theme,top);
   const quick=instant?.title===theme&&!historical&&seek==null;
   const st=quick?{...currentState,lock:instant,reason:instant.reason,level:2}:currentState;
   const climax=RhythmPanel.draw(g,st,choice);
   const {level,checks,firsts,ready,absent}=st;
   const pressure=RiskWatch.forChart(theme,top);
   const phase=RiskWatch.phase(theme,top),split=phase?.kind==='题材分歧'||phase?.kind==='核心回落';
   const focus=g.monitors.filter(r=>r.priority);
   if(phase||focus.length||st.retreat||st.lock){
     const weak=!phase&&!level&&!st.retreat&&st.deepWatch;
     const names=st.lock||st.retreat?focus:phase?.leaders||focus;
     const kind=st.lock?'周期禁做':st.retreat?'集体退潮':weak?'重点股深水':phase?.kind||'重点跟踪';
     const pending=!st.lock&&(st.retreat?.unknown||phase?.unknown);
     const note=st.lock?st.reason+(st.retreat?' · 集体退潮'+(st.retreat.unknown?'待核':'')+' · '+st.retreat.reason:''):
       st.retreat?st.retreat.reason:weak?
       weak.name+' '+weak.rate.toFixed(2)+'% · 仍在深水区，暂停确认题材走强':phase?.reason||
       (g.monitors.length===g.cores.length?'只按已核报价判断领涨':'重点风控股跌停也计入题材纪律');
     const box=$('phaseState');
     box.hidden=false;box.dataset.tone=st.lock||st.retreat||weak||split||phase?.recovering||kind==='行情待核'?'risk':phase&&phase.kind!=='水下修复'?'rise':'idle';
     const button=r=>'<button data-code="'+r.code+'" aria-pressed="'+(r.code===pin)+'">'+esc(r.name)+'</button>';
     const subject=names.length===1&&names[0].name&&note.startsWith(names[0].name)?names[0]:null;
     set('phaseState','<b>'+kind+(pending?' · 待核':'')+'</b>'+
       '<time>'+esc(st.lock?.time||st.retreat?.since||phase?.since||'')+'</time>'+
       (subject?'<span>'+button(subject)+esc(note.slice(subject.name.length))+'</span>':
         names.map(button).join('')+'<span>'+esc(note)+'</span>'))
   }
   const progressNow=RiskWatch.progress(theme,top),q=st.quality;
   const checkpoint=progressNow&&progressNow.stage&&progressNow.age<progressNow.wait?
     '<span class="followCheck" title="'+esc(progressNow.reason)+'">'+esc(progressNow.name)+' · '+progressNow.stage+' 秒观察　'+
       (progressNow.unknown?'跟随待核':'后排 '+progressNow.up+' 涨 / '+progressNow.down+' 跌 · 可比 '+progressNow.n+' 只')+
       '　'+Math.max(0,progressNow.wait-progressNow.age)+' 秒后核查</span>':'';
   const {lead,other,note,exit}=leaders(g);
   const danger=checks.filter(c=>c.risk),fixed=checks.filter(c=>c.repaired);
   const current=danger.find(c=>c.sealed)||danger[0];
   // A priority name already printed in the discipline line does not
   // need a second idle reminder. Keep the full warning and all live phases.
   const combined=!!(current&&focus.length===1&&focus[0].code===current.code&&!phase&&!st.retreat&&!st.lock);
   if(combined)$('phaseState').hidden=true;
   const progress=current&&(!current.known?'未修复 · 待核':current.sealed?'跌停':
     current.holding?'修复还需 '+(60-current.elapsed)+' 秒':'撬板未达标');
   const core=quick?instant.name+(instant.observedOnly?' 曾触跌停':' 跌停'):current?current.name+' '+progress+(danger.length>1?' · 共 '+danger.length+' 只未修复':''):
     fixed.some(c=>c.known&&!c.above)?'修复后回落':
     !checks.length?'未指定':!st.allKnown?'待核':fixed.length?fixed.length+' 已修复':'未见跌停';
   const early=Three.toSec(timeLabel(top))<35100;
   const touched=firsts.length+st.outside.length;
   const rear=touched?touched+' 只'+(st.outside.length?' · 外 '+st.outside.length:'')+(st.relay?' · 接力':''):absent?'未见'+(ready?'':' · 待复核'):
     early?'09:45 核查':'待核';
   const board=firsts.length?' · 组内在封 '+q.sealed.length+' / 炸开 '+q.broken.length+
     (q.resealed.length?' · 回封 '+q.resealed.length:'')+(q.unknown.length?' · 待核 '+q.unknown.length:''):'';
   const rising=progressNow?.dir===1&&progressNow.held&&!progressNow.unknown;
   const expanding=rising&&st.relay&&firsts.filter(f=>f.dated&&Three.toSec(timeLabel(top))-Three.toSec(f.time)<=60).length>=2;
   const decision=st.lock?'当日锁定 · 整组禁做':level===2?'退潮 · 整组禁做':level?'超级警惕 · 仓位＜2成':
     q.allBroken||q.warning?(rising?'核心拉升 · ':'')+st.label:pressure.length||split||st.retreat||phase?.recovering?'修复待核':
     RiskReport.expired(theme).length?'核心待核':
     st.returning||!expanding?st.label:'题材扩散';
   const personal=choice.stage==='fall'?'退潮禁做':choice.stage==='range'?'反弹不追':choice.stage==='shock'?'不做套利':'';
   const reminder=exit?other.name+' · 三进四退出':personal;
   bar.dataset.level=level;
   bar.classList.toggle('underReview',!!pressure.length||q.allBroken||q.warning||!!q.unknown.length);
   set('cycleBar','<strong>'+icon(level?'warning':'pulse',15)+decision+'</strong>'+
     '<span class="'+(danger.length?'warn':'')+'">'+(combined?'重点跟踪':'核心')+' <b>'+esc(core)+'</b></span>'+
     '<span class="'+(absent||q.warning||q.allBroken?'warn':'')+'">后排首板 <b>'+rear+board+'</b></span>'+checkpoint+
     pressure.map(r=>'<span class="cycleReminder">'+r.kind+(r.peer?' → '+esc(r.peer):'')+(r.unknown?' · 待核':'')+'</span>').join('')+
     (reminder?'<span class="cycleReminder">'+esc(reminder)+'</span>':'')+'<small>题材纪律 '+icon('right',13)+'</small>');
   if(!dialog.open)return;
   BoardPanel.draw();
   $('cycleTitle').textContent=theme+' · 题材纪律';
   const where=s.day+'　'+timeLabel(top)+(historical||seek!=null?' 回放':'');
   $('cycleDecision').dataset.level=level;
   set('cycleDecision','<strong>'+decision+'</strong><span>'+where+'</span><div>'+esc(st.reason||'同题材名单外首板单列。风险与共振按组内实时价格核对。')+'</div>');
   const item=(name,status,cls='')=>'<div class="cycleLine"><b>'+esc(name)+'</b><span class="'+cls+'">'+esc(status)+'</span></div>';
   set('cycleChecks',checks.map(c=>item(c.name,c.risk?(!c.known?'未修复 · 待报价':c.sealed?'跌停未撬':c.holding?'修复计时 '+c.elapsed+' / 60 秒':'撬板 · 未达 1 个百分点'):!c.known?'待核':c.repaired?(c.above?'已修复':'修复后回落'):'未见跌停',c.risk||c.repaired&&!c.above?'warn':'')).join('')||'请在管理个股中指定核心');
   const hint=st.outside.length?'组内暂未见首板 · 名单外已核实 '+st.outside.length+' 只':!g.yesterday?'等待昨封名单':!g.rear.length?'没有可核实的新首板候选':
     '可核 '+st.covered+' / '+g.rear.length+' 只 · '+rear;
   const rate=n=>n==null?'—':Number(n.toFixed(1))+'%';
   const label=f=>q.unknown.includes(f)?'待核':q.broken.includes(f)?'炸开':q.resealed.includes(f)?'已回封':'在封';
   set('cycleFirsts',firsts.length?'<p>封板率 '+rate(q.sealRate)+'　炸板率 '+rate(q.breakRate)+'</p>'+
     firsts.map(f=>item(f.name,(f.dated?'':'观测于 ')+f.time+' · '+label(f),q.sealed.includes(f)?'':'warn')).join(''):
     '<p>'+esc(hint)+'</p>'+(g.yesterday&&g.rear.length?'<p>'+esc(g.rear.map(r=>r.name).join('、'))+'</p>':''));
   set('cycleLeaders',item('总龙',lead?.name||'待指定')+item('补涨龙',other?.name||'待指定')+
     '<p class="'+(exit?'warn':'')+'">'+esc(note)+'</p>');
   $('cyclePressure').hidden=!pressure.length&&!progressNow&&!q.warning;
   set('cyclePressure',(q.warning?'<div>'+esc(q.reason)+'</div>':'')+(progressNow?'<div>'+esc(progressNow.reason)+'</div>':'')+
     pressure.map(r=>'<div><b>'+r.kind+'　'+esc(r.since)+'</b>　'+esc(r.reason)+(r.unknown?' · 待核':'')+'</div>').join(''));
   $('cyclePersonal').textContent=st.lock?'核心触跌停，全天禁做，反弹不追。盘中修复或调整阶段均不解除，下一交易日重新评估。':
     (pressure.length||split||st.retreat)&&choice.stage!=='fall'&&choice.stage!=='range'?
     '价格联动仍有风险，先核对核心和后排。手动选择的题材阶段和分流判断保留。':explain(st);
   if(climax)$('cyclePersonal').textContent='昨日高潮，今日不接力。'+$('cyclePersonal').textContent;
   $('cycleSave').textContent=saved?(historical?'档案演练单独保存，不影响实盘。':'手动标记和禁做仅对本浏览器的本交易日生效。'):'存储不可用，本次修改仅在当前页面有效。'
 }
 function init(){
   const dialog=$('cycleDialog');
   $('cycleBar').onclick=()=>{stop();dialog.showModal();draw();dialog.scrollTop=0};
   $('stageBadge').onclick=()=>{$('cycleBar').click();$('cycleStage').focus()};
   $('cycleManage').onclick=()=>{dialog.close();$('manage').click()};
   $('closeCycle').onclick=()=>dialog.close();
   $('cycleStage').onchange=$('cycleRival').onchange=$('priorClimax').onchange=$('priorSplit').onchange=change;
 }
 return {draw,init,floor,recover}
})();
