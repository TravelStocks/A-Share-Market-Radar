// One shared clock and core list with the discipline panel. This readout
// never writes to the event stream, releases a lock or changes chart filters.
const RhythmPanel=(()=>{
 let market,view,selected=0;
 const labels=['竞价','开盘','开盘5分','盘中实时'];
 const bind=m=>{market=m;view=null};
 const verdict=v=>(v.turn==='转向'?'转':'')+v.label+(v.level?' · '+v.note:'');
 const rate=v=>'<b class="'+sign(v)+'">'+pct(v)+'</b>';
 function hide(){
   $('rhythm').hidden=true;
   if($('rhythmDialog').open)$('rhythmDialog').close()
 }
 function detail(){
   if(!view||!$('rhythmDialog').open)return;
   const {slots,t,names,climax,warning}=view,v=slots[selected];
   $('rhythmTitle').textContent=theme+' · 分歧与回流';
   Array.from($('rhythmSwitch').children).forEach((b,i)=>{
     b.setAttribute('aria-pressed',String(i===selected));b.textContent=names[i]
   });
   const note=(!v.level?v.note:'')||'';
   const alert=[climax?'昨日高潮 · 今日不接力（'+climax+'）':'',warning].filter(Boolean).join('　');
   let html=(alert?'<div class="rhWarning">'+esc(alert)+'</div>':'')+
    '<div class="rhVerdict" data-dir="'+v.dir+'"><strong>'+verdict(v)+'</strong><span>'+
    esc(note||[v.turn==='延续'?'方向延续':'',v.quick?'短时转向':'',v.ref?'对比 '+v.ref:''].filter(Boolean).join(' · '))+
    '</span><time>'+esc(s.day)+' '+(selected===0&&v.points.length?'竞价结果':Three.hms(v.to??t))+'</time></div>';
   if(v.points.length){
     const prior=selected===3?(t>=Rhythm.FIVE?2:t>=Rhythm.FIRST?1:0):selected-1;
     if(v.turn&&prior>=0)html+='<div class="rhPath">'+names[prior]+' '+slots[prior].label+' → '+names[selected]+' '+v.label+' · '+v.turn+'</div>';
     html+='<div class="rhStats"><span>核心均动 '+rate(v.core)+'</span><span>其余均动 '+rate(v.rear)+'</span>'+
       '<span>同涨 / 同跌 <b>'+v.up+' / '+v.down+'</b></span><span>可比 <b>'+v.n+' / '+v.total+'</b></span></div>';
     const hints=[selected===0?'独立竞价记录 '+v.verified+' / '+v.total+' 只':'',
       v.opposed?'核心与其余成分股方向相反':'',
       v.event?[v.since,v.event,v.reason].filter(Boolean).join(' · '):'',
       v.concurrent?'区间走势已获多数核心支持，同时有反向的短时信号':'',
       v.contrast?'该时点的联动信号优先，区间单独判断为'+v.contrast:'',
       v.estimated?'部分股票无独立竞价记录，开价仅作参考':'',v.partial?'含分钟价，强度上限为中':'',
       v.quick?'近 30 秒变化优先，较 '+v.slower.ref+' 为'+verdict(v.slower):'',
       selected===1&&t<Rhythm.FIRST?'首分钟滚动中，09:31 固定':''].filter(Boolean);
     if(hints.length)html+='<p class="rhHint">'+esc(hints.join(' · '))+'</p>';
     html+='<div class="rhList"><div><span>成分股</span><span>地位</span><span>'+(selected===0?'涨幅':'变动')+'</span><span>'+(selected===0?'记录时间':'日涨幅')+'</span><span>来源</span></div>'+
       [...v.points].sort((a,b)=>b.core-a.core).map(p=>'<div><strong>'+esc(p.name)+'</strong><span title="'+esc(p.role)+'">'+
       esc(p.core?(p.role==='龙头'?'龙头':'核心'):p.role||'组内')+'</span>'+rate(p.delta)+(selected===0?'<b>'+esc(p.stamp||'—')+'</b>':rate(p.rate))+
       '<span>'+esc(p.source||'待核')+'</span></div>').join('')+'</div>'
   }
   set('rhythmBody',html)
 }
 function draw(g,st,choice){
   if(!market){hide();return ''}
   const now=Model.clock(),live=!historical&&seek==null&&s.day===now.day;
   const wall=Three.toSec(now.time),cut=Three.toSec(timeLabel(top));
   const within=wall>=Rhythm.OPEN&&wall<41400||wall>=Rhythm.PM&&wall<54000;
   const stale=live&&within&&(wall-Three.toSec(market.latest)>=5||RiskReport.expired(theme).some(r=>g.cores.some(c=>c.code===r.code)));
   const phase=(sec,current)=>current?RiskWatch.phase(theme,top):RiskWatch.checkpoint(theme,Three.index(Three.hms(sec)));
   const {slots,t}=Rhythm.scan(market,s,theme,g.cores,live?wall:cut,stale,phase);
   const climax=Rhythm.climax(choice,Watch.originalStage(theme),Watch.day,s.day,s.prevDay);
   const warning=st.lock?'当日禁做仍有效':st.level||st.retreat?'题材风险未解除，按原纪律处理':'';
   const names=[...labels];
   if(historical||seek!=null)names[3]='盘中回放';
   else if(!live||wall>=54000)names[3]=t>=54000?'收盘快照':'盘中快照';
   else if(wall>=41400&&wall<Rhythm.PM)names[3]='午间休市';
   view={slots,t,names,climax,warning};
   $('rhythm').hidden=false;
   const notice=$('climaxNotice');
   notice.hidden=!climax;
   if(climax)set('climaxNotice','昨日高潮 · 今日不接力　'+climax+'　›');
   set('climaxHint',climax?climax+' · 今日不接力，盘中回流不解除。':
     choice.climax==='no'?'已手动排除。':'只认上一交易日明确标注的高潮。');
   const stamps=['09:25',t>=Rhythm.FIRST?'09:31':t>=Rhythm.OPEN?'滚动中':'09:30','09:35',t<Rhythm.OPEN?'—':Three.hms(t)];
   Array.from($('rhythmTrack').children).forEach((b,i)=>{
     const v=slots[i],mark=v.estimated&&i===0?'开价参考':v.quick?'近30秒':v.partial?'含分钟':v.turn==='延续'?'延续':'';
     const sub=v.label==='待核'?v.note:i===3&&warning&&v.dir>0?'风险未解':v.contrast||v.concurrent?v.event:mark;
     const title=names[i]+' '+stamps[i]+' · '+verdict(v)+(sub?' · '+sub:'')+
       (v.points.length?' · 可比 '+v.n+'/'+v.total+' · 核心 '+pct(v.core):'')+' · 查看依据';
     b.classList.toggle('rhOpposed',!!v.concurrent&&v.dir>0);
     b.title=title;b.setAttribute('aria-label',title);b.dataset.dir=v.dir;b.dataset.strength=v.level;
     const bars=v.level?'<i aria-hidden="true"><em></em><em></em><em></em></i>':'';
     const html='<span>'+names[i]+'<time>'+stamps[i]+'</time></span><strong>'+bars+verdict(v)+
       (sub?'<small>'+esc(sub)+'</small>':'')+'</strong>';
     if(b.innerHTML!==html)b.innerHTML=html
   });
   detail();
   return climax
 }
 function init(){
   const dialog=$('rhythmDialog');
   for(const id of ['rhythmTrack','rhythmSwitch'])labels.forEach((name,i)=>{
     const b=document.createElement('button');
     b.textContent=name;
     if(id==='rhythmTrack')b.setAttribute('aria-haspopup','dialog');
     b.onclick=()=>{
       selected=i;
       if(!dialog.open){stop();dialog.showModal()}
       detail();dialog.scrollTop=0
     };
     $(id).append(b)
   });
   $('closeRhythm').onclick=()=>dialog.close();
   $('climaxNotice').onclick=$('markClimax').onclick=()=>{
     if(dialog.open)dialog.close();
     $('cycleBar').click();$('priorClimax').focus()
   }
 }
 return {init,draw,bind,hide}
})();
