// The same cursor drives the rail, the compact mobile control and the
// evidence dialog. A final market total is never used to backfill a replay.
const BoardPanel=(()=>{
 function draw(){
   $('limitScope').hidden=$('mobileLimits').hidden=!reviewMode;
   if(!reviewMode){set('specialFocus','');return}
   const state=cycle.state(theme,top),outside=state.outside,inside=state.firsts;
   const clock=Model.seconds(timeLabel(top)),source=s.marketLimits?.day===s.day?s.marketLimits:null;
   const aggregate=source&&/^\d\d:\d\d$/.test(source.stamp)&&Model.seconds(source.stamp)<=clock&&top===max?source:null;
   const auction=source?.auctionDown?.filter(r=>r.day===s.day&&r.time<=clock&&
     (cycle.groups.get(theme).monitors.some(c=>c.code===r.code)||BoardScope.match(theme,r)))||[];
   const core=state.checks.filter(c=>c.sealed);
   const group=compiled.groups.get(theme)[2].filter(visible);
   const floor=group.filter(r=>atLimit(r,top,max)===true);
   const total=outside.length+inside.length;
   const ready=state.ready||total>0;
   const seen=ready?total:'—';
   const spread=state.spread;
   const current=spread?'跌停扩散':core.length?'核心跌停':state.allKnown?'未见扩散':'核心待核';
   const caption=spread?spread.reason:core.length?core.map(c=>c.name).join('、')+' 跌停':
     state.checks.some(c=>c.risk)?(state.checks.some(c=>c.risk&&c.known)?'核心撬板 · 修复待核':'核心跌停未解除 · 待核'):state.allKnown?'未见核心跌停':'核心报价待核';
   const line=(label,v,style='')=>'<span><small>'+label+'</small><b class="'+style+'">'+v+'</b></span>';
   const extra=outside.map(x=>({...x,external:true}));
   const list=[...extra,...inside].sort((a,b)=>b.time.localeCompare(a.time));
   const badge=item=>!item.external?'组内':item.tag.length<=5?'外 · '+esc(item.tag):'名单外';
   const first=item=>'<span class="poolName"><em class="'+(item.external?'ext':'')+'">'+badge(item)+'</em>'+
     '<b>'+esc(item.name)+'</b><time>'+esc(item.time.slice(0,5))+'</time></span>';
   const down=state.allKnown||core.length?core.length:'—';
   const count=n=>Number.isInteger(n)?n:'—';
   const market=aggregate?'<span class="marketTotal"><span>短线侠 · 全市场</span><time>'+esc(aggregate.stamp)+'</time></span>'+
     '<span class="marketNumbers">涨停 <b class="pos">'+count(aggregate.up)+'</b>首板 <b>'+count(aggregate.first)+'</b>跌停 <b class="neg">'+count(aggregate.down)+'</b></span>':'';
   const hidden=source?.stamp&&clock<Model.seconds(source.stamp);
   const feed=hidden?'回放至 '+clock.slice(0,5):historical?'同日收盘档案':s.poolSources?.up?'涨停 '+s.poolSources.up:'涨停池待核';
   const noFirst=state.absent?'09:45 后未见后排首板':clock<'09:45:00'?'09:45 开始核查首板':!ready?'暂无完整首板证据':'尚未出现后排首板';
   set('limitScope','<button id="poolDetail" aria-haspopup="dialog" aria-label="首板与跌停扩散，查看题材纪律">'+
     '<span class="poolTop"><b>'+icon('pulse',15)+'涨跌停跟踪</b><small>当前题材 '+icon('right',12)+'</small></span>'+
     '<span class="poolCounts">'+line('后排首板',seen,total?'pos':'')+line('名单外',outside.length||'0')+line('核心跌停',down,core.length?'neg':'')+'</span>'+
     '<span class="poolRisk'+(spread||core.length?' hot':'')+'">'+esc(caption)+'</span>'+
     (list.length?list.slice(0,3).map(first).join(''):'<span class="poolEmpty">'+noFirst+'</span>')+
     (market||'<span class="poolFoot">'+esc(feed)+'</span>')+'</button>');
   $('mobileLimits').textContent='名单外首板 '+outside.length+'　'+current+'　›';
   if(!$('cycleDialog').open)return;
   const item=x=>'<div class="cycleLine"><b>'+esc(x.name)+' <small>'+esc(x.code)+'</small></b><span>'+esc(x.tag)+' · '+esc(x.time)+' · '+esc(x.source)+'</span></div>';
   const intro=spread?spread.reason:caption;
   const desc=s.poolSources;
   const byTag=new Map();
   for(const row of outside)byTag.set(row.tag,(byTag.get(row.tag)||0)+1);
   const summary=[...byTag].sort((a,b)=>b[1]-a[1]).map(([tag,n])=>esc(tag)+' '+n+' 只').join(' · ');
   const mapping=BoardScope.combined(theme)?'<p class="poolMapping">数字经济、量子科技、网络安全按同一主线核查。仅挂数字经济副标签的个股不计入。</p>':'';
   set('outsideBoards','<div class="poolProof"><h3>同题材名单外首板 · '+outside.length+'</h3>'+
     (summary?'<p class="poolOrigin">'+summary+' → '+esc(theme)+'</p>':'')+mapping+
     (list.filter(r=>r.external).map(item).join('')||'<p>当前时点无可核记录</p>')+
     '<p>计入 09:45 首板核查。首封后炸开仍保留记录。名单外个股不计入均线、同涨同跌或组内接力。</p>'+
     '<h3>'+esc(current)+' · 组内跌停 '+floor.length+' 只</h3><p>'+esc(intro)+(floor.length?'　'+esc(floor.map(r=>r.name).join('、')):'')+'</p>'+
     (auction.length?'<p>短线侠 09:25 竞价跌停　'+esc(auction.map(r=>r.name).join('、'))+'。盘中封板状态另行核对。</p>':'')+
     '<p>涨停明细　'+esc(desc?.up||(historical?'同日档案':'待核'))+'　跌停明细　'+esc(desc?.down||(historical?'同日档案':'待核'))+
     '　盘中价位由腾讯报价或同日成交核对。至少一只核心与另一只组内股同时跌停才提示扩散。</p></div>')
 }
 function init(){
   for(const id of ['limitScope','mobileLimits'])$(id).onclick=()=>{
     $('cycleBar').click();$('outsideBoards').scrollIntoView({block:'nearest'})
   }
 }
 return {draw,init}
})();
