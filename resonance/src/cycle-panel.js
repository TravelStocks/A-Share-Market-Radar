// The personal interpretation stays separate from the observable two signals.
const CyclePanel=(()=>{
 let active='',choice={},saved=true;
 const key=()=>JSON.stringify([s.day,theme]);
 const storage=()=> 'theme-radar.cycle.v1.'+active;
 function load(){
   active=key();saved=true;
   try{choice=JSON.parse(localStorage.getItem(storage()))||{}}catch{choice={}}
   $('cycleStage').value=choice.stage||'';$('cycleRival').value=choice.rival||''
 }
 function change(){
   choice={stage:$('cycleStage').value,rival:$('cycleRival').value};
   try{localStorage.setItem(storage(),JSON.stringify(choice));saved=true}catch{saved=false}
   draw()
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
   bar.hidden=!reviewMode;
   if(!reviewMode){if(dialog.open)dialog.close();return}
   if(active!==key())load();
   const g=cycle.groups.get(theme),st=cycle.state(theme,top),{level,checks,firsts,ready,absent}=st;
   const pressure=RiskWatch.forChart(theme,top);
   const progressNow=RiskWatch.progress(theme,top),q=st.quality;
   const checkpoint=progressNow&&progressNow.stage&&progressNow.age<progressNow.wait?
     '<span class="followCheck" title="'+esc(progressNow.reason)+'">'+esc(progressNow.name)+' · '+progressNow.stage+' 秒观察　'+
       (progressNow.unknown?'跟随待核':'后排 '+progressNow.up+' 涨 / '+progressNow.down+' 跌 · 可比 '+progressNow.n+' 只')+
       '　'+Math.max(0,progressNow.wait-progressNow.age)+' 秒后核查</span>':'';
   const {lead,other,note,exit}=leaders(g);
   const danger=checks.filter(c=>c.risk),fixed=checks.filter(c=>c.repaired);
   const current=danger.find(c=>c.sealed)||danger[0];
   const progress=current&&(!current.known?'未修复 · 待核':current.sealed?'跌停':
     current.holding?'修复还需 '+(60-current.elapsed)+' 秒':'撬板未达标');
   const core=current?current.name+' '+progress+(danger.length>1?' · 共 '+danger.length+' 只未修复':''):
     fixed.some(c=>c.known&&!c.above)?'修复后回落':
     !checks.length?'未指定':!st.allKnown?'待核':fixed.length?fixed.length+' 已修复':'未见跌停';
   const early=Three.toSec(timeLabel(top))<35100;
   const rear=firsts.length?firsts.length+' 只'+(st.relay?' · 接力':''):absent?'未见'+(ready?'':' · 待复核'):
     early?'09:45 核查':'待核';
   const board=firsts.length?' · 在封 '+q.sealed.length+' / 炸开 '+q.broken.length+
     (q.resealed.length?' · 回封 '+q.resealed.length:'')+(q.unknown.length?' · 待核 '+q.unknown.length:''):'';
   const rising=progressNow?.dir===1&&progressNow.held&&!progressNow.unknown;
   const expanding=rising&&st.relay&&firsts.filter(f=>f.dated&&Three.toSec(timeLabel(top))-Three.toSec(f.time)<=60).length>=2;
   const decision=level===2?'退潮 · 整组禁做':level?'超级警惕 · 仓位＜2成':
     q.allBroken||q.warning?(rising?'核心拉升 · ':'')+st.label:pressure.length?'修复待核':
     st.returning||!expanding?st.label:'题材扩散';
   const personal=choice.stage==='fall'?'退潮禁做':choice.stage==='range'?'反弹不追':choice.stage==='shock'?'不做套利':'';
   const reminder=exit?other.name+' · 三进四退出':personal;
   bar.dataset.level=level;
   bar.classList.toggle('underReview',!!pressure.length||q.allBroken||q.warning||!!q.unknown.length);
   set('cycleBar','<strong>'+icon(level?'warning':'pulse',15)+decision+'</strong>'+
     '<span class="'+(danger.length?'warn':'')+'">核心 <b>'+esc(core)+'</b></span>'+
     '<span class="'+(absent||q.warning||q.allBroken?'warn':'')+'">后排首板 <b>'+rear+board+'</b></span>'+checkpoint+
     pressure.map(r=>'<span class="cycleReminder">'+r.kind+(r.peer?' → '+esc(r.peer):'')+(r.unknown?' · 待核':'')+'</span>').join('')+
     (reminder?'<span class="cycleReminder">'+esc(reminder)+'</span>':'')+'<small>题材纪律 '+icon('right',13)+'</small>');
   if(!dialog.open)return;
   $('cycleTitle').textContent=theme+' · 题材纪律';
   const where=s.day+'　'+timeLabel(top)+(historical||seek!=null?' 回放':'');
   $('cycleDecision').dataset.level=level;
   set('cycleDecision','<strong>'+decision+'</strong><span>'+where+'</span><div>'+esc(st.reason||'依据当前复盘组监测，未覆盖题材外其他个股。')+'</div>');
   const item=(name,status,cls='')=>'<div class="cycleLine"><b>'+esc(name)+'</b><span class="'+cls+'">'+esc(status)+'</span></div>';
   set('cycleChecks',checks.map(c=>item(c.name,c.risk?(!c.known?'未修复 · 待报价':c.sealed?'跌停未撬':c.holding?'修复计时 '+c.elapsed+' / 60 秒':'撬板 · 未达 1 个百分点'):!c.known?'待核':c.repaired?(c.above?'已修复':'修复后回落'):'未见跌停',c.risk||c.repaired&&!c.above?'warn':'')).join('')||'请在管理个股中指定核心');
   const hint=!g.yesterday?'等待昨封名单':!g.rear.length?'没有可核实的新首板候选':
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
   $('cyclePersonal').textContent=pressure.length&&choice.stage!=='fall'&&choice.stage!=='range'?
     '价格联动仍有风险，先核对核心和后排。手动选择的题材阶段和分流判断保留。':explain(st);
   $('cycleSave').textContent=saved?'阶段和资金分流按交易日、题材保存在本浏览器。角色在「管理个股」设置，沿用至同名题材。':'存储不可用，本次修改仅在当前页面有效。'
 }
 function init(){
   const dialog=$('cycleDialog');
   $('cycleBar').onclick=()=>{stop();dialog.showModal();draw();dialog.scrollTop=0};
   $('cycleManage').onclick=()=>{dialog.close();$('manage').click()};
   $('closeCycle').onclick=()=>dialog.close();
   $('cycleStage').onchange=$('cycleRival').onchange=change
 }
 return {draw,init}
})();
