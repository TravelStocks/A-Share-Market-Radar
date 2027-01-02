// One clock and one roster with the discipline panel. Checkpoints never
// write to the alert stream or change a risk lock.
const RhythmPanel=(()=>{
 let market,view,dayTab,selected=0;
 const finals=new Map();
 const {stages}=Rhythm,nowIndex=stages.length,dayIndex=nowIndex+1;
 const labels=[...stages.map(x=>x.name),'即时'];
 const bind=m=>{market=m;view=null;finals.clear()};
 const verdict=v=>(v.turn==='转向'?'转':'')+v.label+(v.level?' · '+v.note:'');
 const rate=v=>'<b class="'+sign(v)+'">'+pct(v)+'</b>';
 const time=t=>Three.hms(t).slice(0,5);
 const period=i=>i===0?'09:25 竞价':time(stages[i].start)+'–'+stages[i].stamp;
 function hide(){
   $('rhythm').hidden=true;
   if($('rhythmDialog').open)$('rhythmDialog').close()
 }
 // The rail and the chart must agree, including during replay.
 // Keep closed results only for the lifetime of this compiled roster.
 function closed(title){
   if(!market||!cycle||Three.toSec(timeLabel(top))<Rhythm.CLOSE||
      Three.toSec(market.latest)<Rhythm.CLOSE)return null;
   const now=Model.clock();
   if(s.day>now.day||s.day===now.day&&now.time<'15:00:00')return null;
   const group=cycle.groups.get(title);
   if(!group)return null;
   if(!finals.has(title)){
     const phase=sec=>RiskWatch.checkpoint(title,Three.index(Three.hms(sec)));
     finals.set(title,Rhythm.scan(market,s,title,group.cores,Rhythm.CLOSE,false,phase,true))
   }
   return finals.get(title)
 }
 function dayLabel(v){return v.level?v.note+v.label:v.label}
 function badge(title){
   const day=closed(title)?.today;
   return day?'<small class="rhBadge" data-dir="'+day.dir+'" title="今日定调 · '+dayLabel(day)+'">今日 '+dayLabel(day)+'</small>':''
 }
 function dayBar(v){
   const button=$('rhythmDay');
   button.hidden=!v;
   if(!v){
     if(selected===dayIndex)selected=nowIndex;
     if(dayTab.isConnected)dayTab.remove();
     if(button.innerHTML)button.replaceChildren();
     return
   }
   if(!dayTab.isConnected)$('rhythmSwitch').append(dayTab);
   button.dataset.dir=v.dir;
   const evidence=v.label==='待核'?v.note:v.groupOnly?'仅组内':v.faded?'高开回落':v.count<4?'时段不足':'';
   const body='<span>今日定调</span><strong>'+dayLabel(v)+'</strong>'+
     (evidence?'<small>'+esc(evidence)+'</small>':'')+
     '<span class="rhDailyStats">题材 '+rate(v.avg)+(v.expected?'　核心 '+rate(v.core):'')+
     '　'+v.up+' 涨 / '+v.down+' 跌</span><span class="rhMore">看依据 '+icon('right',13)+'</span>';
   if(button.innerHTML!==body)button.innerHTML=body
 }
 function dayEvidence(v){
   return '<div class="rhDailyReason">收盘较昨收 '+rate(v.avg)+'　较开盘 '+rate(v.move.avg)+
     '<br>盘中 8 段 · '+v.rises+' 段回流 · '+v.splits+' 段分歧'+
     (v.count>v.rises+v.splits?' · '+(v.count-v.rises-v.splits)+' 段持平':'')+
     (v.count<8?' · '+(8-v.count)+' 段待核':'')+(v.why?'<br>'+esc(v.why):'')+'</div>'
 }
 function detail(){
   if(!view||!$('rhythmDialog').open)return;
   const {slots,t,current,live,climax,warning,mode}=view;
   const daily=selected===dayIndex,immediate=selected===nowIndex,v=daily?view.today:immediate?live:slots[selected];
   const auction=selected===0||immediate&&t<Rhythm.OPEN;
   const running=selected===current&&t<stages[current].end;
   $('rhythmTitle').textContent=theme+' · 分歧与回流';
   Array.from($('rhythmSwitch').children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)));
   const alert=[climax?'昨日高潮 · 今日不接力（'+climax+'）':'',warning].filter(Boolean).join('　');
   const explanation=[daily?'今日定调':immediate?mode:period(selected),running?'进行中':'',!v.level?v.note:'',
     v.ref?'对比 '+v.ref:''].filter(Boolean).join(' · ');
   let html=(alert?'<div class="rhWarning">'+esc(alert)+'</div>':'')+
    '<div class="rhVerdict" data-dir="'+v.dir+'"><strong>'+verdict(v)+'</strong><span>'+
    esc(explanation)+'</span><time>'+esc(s.day)+' '+(auction?'竞价':Three.hms(v.to??t))+'</time></div>';
   if(v.points.length){
     const prior=immediate?(t>=stages[current].end?current:current-1):selected-1;
     if(v.turn&&prior>=0)html+='<div class="rhPath">'+labels[prior]+' '+slots[prior].label+' → '+labels[selected]+' '+v.label+' · '+v.turn+'</div>';
     if(daily)html+=dayEvidence(v);
     html+='<div class="rhStats"><span>核心均动 '+rate(v.core)+'</span><span>其余均动 '+rate(v.rear)+'</span>'+
       '<span>同涨 / 同跌 <b>'+v.up+' / '+v.down+'</b></span><span>可比 <b>'+v.n+' / '+v.total+'</b></span></div>';
     const hints=[auction?'独立竞价记录 '+v.verified+' / '+v.total+' 只':'',
       !daily&&v.groupOnly?'未指定核心，仅参考组内等权变化和上涨家数，最高标弱':'',
       daily?'':v.opposed?'核心与其余成分股方向相反':v.leading?'核心先动，跟随不足':v.mixed?'组内走势不一致':'',
       v.event?[v.since,v.event,v.reason].filter(Boolean).join(' · '):'',
       v.concurrent?'区间走势已获多数核心支持，同时有反向的短时信号':'',
       v.uncertain?'短时异动待核，仅展示区间方向':'',
       v.contrast?'该时点的联动信号优先，区间单独判断为'+v.contrast:'',
       v.estimated?'部分股票无独立竞价记录，开价仅作参考':'',
       v.minuteAsOf?'最近完整分钟 '+time(v.to)+'，不推算后续秒价':v.partial?'含分钟价，强度上限为中':'',
       v.quick?'近 30 秒变化优先，较 '+v.slower.ref+' 为'+verdict(v.slower):''].filter(Boolean);
     if(hints.length)html+='<p class="rhHint">'+esc(hints.join(' · '))+'</p>';
     html+='<div class="rhList"><div><span>成分股</span><span>地位</span><span>'+(auction?'涨幅':'变动')+'</span><span>'+(daily?'较开盘':auction?'记录时间':'日涨幅')+'</span><span>来源</span></div>'+
       [...v.points].sort((a,b)=>b.core-a.core).map(p=>'<div><strong>'+esc(p.name)+'</strong><span title="'+esc(p.role)+'">'+
       esc(p.core?(p.role==='龙头'?'龙头':'核心'):p.role||'组内')+'</span>'+rate(p.delta)+(auction?'<b>'+esc(p.stamp||'—')+'</b>':rate(daily?p.sinceOpen:p.rate))+
       '<span>'+esc(p.source||'待核')+'</span></div>').join('')+'</div>'
   }
   set('rhythmBody',html)
 }
 function paint(){
   const {slots,t,current,live,mode,warning}=view;
   dayBar(view.today);
   const horizon=t<Rhythm.OPEN?'竞价':live.minuteAsOf?'分钟 '+time(live.to):live.contrast?'短时':live.quick?'近30秒':
     t-(t>=Rhythm.PM?Rhythm.PM:Rhythm.OPEN)<300?'开盘以来':'近5分';
   const now=$('rhythmNow');
   now.dataset.dir=live.dir;
   const message=!live.points.length||live.label==='待核'?live.note:live.groupOnly?'仅组内':live.uncertain?'短线待核':live.event||
     (live.leading?'核心先动':live.partial?'含分钟':warning&&live.dir>0?'风险未解':'');
   set('rhythmNow','<span>'+mode+'</span><time>'+Three.hms(t)+'</time><span>'+horizon+'</span>'+
     '<strong>'+verdict(live)+'</strong>'+(message?'<small>'+esc(message)+'</small>':'')+
     (live.n?'<span class="rhNumbers">'+(live.contrast?(live.quick?'近30秒':'区间')+' ':'')+
       (live.groupOnly?'组内 '+rate(live.avg):'核心 '+rate(live.core))+'　'+live.up+' 涨 / '+live.down+' 跌</span>':'')+icon('right',13));
   Array.from($('rhythmTrack').children).forEach((b,i)=>{
     const v=slots[i],stage=stages[i],future=i>current;
     const running=i===current&&t<stage.end;
     const note=i===0&&v.estimated?'开价参考':v.minuteAsOf?'分 '+time(v.to):v.groupOnly?'仅组内':
       v.uncertain?'短线待核':v.concurrent||v.contrast?v.event:v.leading?'核心先动':v.partial?'含分钟':'';
     const caption=note||(running&&i>0?Three.hms(t):stage.stamp);
     const status=future?'未到':running?'进行中 '+Three.hms(t):'已固定';
     const title=stage.name+' '+period(i)+' · '+status+' · '+verdict(v)+(note?' · '+note:'')+
       (v.points.length?' · 可比 '+v.n+'/'+v.total+(v.groupOnly?' · 仅组内 '+pct(v.avg):' · 核心 '+pct(v.core)):' · '+v.note)+' · 查看依据';
     const html='<span>'+stage.name+'</span><strong>'+verdict(v)+'</strong><small>'+esc(caption)+'</small>';
     const state=future?'future':running?'active':'done';
     if(b.title===title&&b.dataset.state===state)return;
     b.title=title;b.setAttribute('aria-label',title);b.setAttribute('aria-current',running?'step':'false');
     b.dataset.dir=v.dir;b.dataset.state=state;b.classList.toggle('rhOpposed',!!v.concurrent&&v.dir>0);
     if(b.innerHTML!==html)b.innerHTML=html
   });
   detail()
 }
 function draw(g,st,choice){
   if(!market){hide();return ''}
   const now=Model.clock(),replay=!!historical||seek!=null,streaming=!replay&&s.day===now.day;
   const wall=Three.toSec(now.time),cut=Three.toSec(timeLabel(top));
   const within=wall>=Rhythm.OPEN&&wall<Rhythm.AM||wall>=Rhythm.PM&&wall<Rhythm.CLOSE;
   const stale=streaming&&within&&(wall-Three.toSec(market.latest)>=5||RiskReport.expired(theme).some(r=>g.cores.some(c=>c.code===r.code)));
   const phase=(sec,current)=>current?RiskWatch.phase(theme,top):RiskWatch.checkpoint(theme,Three.index(Three.hms(sec)));
   const until=streaming?wall:s.day===now.day?Math.min(wall,cut):cut;
   const final=closed(theme);
   const result=final||Rhythm.scan(market,s,theme,g.cores,until,stale,phase,replay);
   const climax=Rhythm.climax(choice,Watch.originalStage(theme),Watch.day,s.day,s.prevDay);
   const warning=st.lock?'当日禁做仍有效':st.level||st.retreat?'题材风险未解除，按原纪律处理':'';
   const mode=replay?'盘中回放':result.t>=Rhythm.CLOSE?'收盘快照':!streaming?'盘中快照':
     wall>=Rhythm.AM&&wall<Rhythm.PM?'午间休市':'盘中实时';
   view={...result,today:final?.today,climax,warning,mode};
   $('rhythm').hidden=false;
   RhythmTrail.draw();
   $('climaxNotice').hidden=!climax;
   if(climax)set('climaxNotice','昨日高潮 · 今日不接力　'+climax+'　›');
   set('climaxHint',climax?climax+' · 今日不接力，盘中回流不解除。':
     choice.climax==='no'?'已手动排除。':'只认上一交易日明确标注的高潮。');
   paint();
   return climax
 }
 function init(){
   const dialog=$('rhythmDialog');
   function open(i){
     selected=i;
     if(!dialog.open){stop();dialog.showModal()}
     detail();dialog.scrollTop=0
   }
   for(const id of ['rhythmTrack','rhythmSwitch'])labels.forEach((name,i)=>{
     if(id==='rhythmTrack'&&i===nowIndex)return;
     const b=document.createElement('button');
     b.textContent=name;
     if(id==='rhythmTrack')b.setAttribute('aria-haspopup','dialog');
     b.onclick=()=>open(i);
     $(id).append(b)
   });
   dayTab=document.createElement('button');
   dayTab.className='rhDayTab';dayTab.textContent='今日定调';
   dayTab.onclick=$('rhythmDay').onclick=()=>open(dayIndex);
   $('rhythmNow').onclick=()=>open(nowIndex);
   $('closeRhythm').onclick=()=>dialog.close();
   $('climaxNotice').onclick=$('markClimax').onclick=()=>{
     if(dialog.open)dialog.close();
     $('cycleBar').click();$('priorClimax').focus()
   }
 }
 return {init,draw,bind,hide,badge}
})();
