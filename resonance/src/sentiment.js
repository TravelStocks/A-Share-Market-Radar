// Read only the selected time. Membership describes exposure, only Relay
// can establish that a second price move followed the first one.
const Sentiment=(()=>{
 // A partially filled minute may carry a newer 3s observation. Bound
 // the summary, details and personal badges to the same evidence.
 function visibleRelay(relay,codes,stamp){
   const start=Three.toSec(relay.lead.time),elapsed=Three.toSec(stamp)-start;
   const seen=new Set([relay.lead.c]);
   const followers=relay.followers.filter(f=>{
     if(!codes.has(f.code)||seen.has(f.code)||f.time<=relay.lead.time||f.time>stamp||
       Three.toSec(f.time)-start>Relay.windowSec)return false;
     seen.add(f.code);return true
   });
   const firstAge=relay.firstAge<=elapsed?relay.firstAge:undefined;
   const spread=relay.spread&&firstAge!=null&&followers.length>=Relay.quorum(codes.size);
   return {...relay,followers,age:Math.min(relay.age??elapsed,elapsed),firstAge,spread}
 }
 function trace({state,roster,captured,stamp,read,areas,plans}){
   if(!state||stamp<captured)return null;
   const byCode=new Map(roster.map(r=>[r.code,r]));
   const direct=new Map(),paths=[],links=[];
   const atRisk=new Set([...state.floors,...state.deep]);
   const add=(code,kind,weight)=>{
     const stock=byCode.get(code);
     if(stock&&!(direct.get(code)?.weight>=weight)){
       const q=read(code);
       direct.set(code,{...stock,kind,weight,...q,held:!!plans.get(code)?.planLabel,planned:plans.has(code)})
     }
   };
   for(const code of atRisk)add(code,state.floors.includes(code)?'跌停':'深水',state.floors.includes(code)?5:3);
   for(const code of state.unverified||[])if(!atRisk.has(code))add(code,'待核',1);
   const order=(a,b)=>b.weight-a.weight||Number(b.held)-Number(a.held)||Number(b.planned)-Number(a.planned)||a.rank-b.rank;
   for(const {title,rows,relay,expired} of areas){
     const codes=new Set(rows.map(r=>r.code));
     const lead=relay?.lead;
     // Do not combine an upside relay with an active downside chain.
     const eligible=lead&&(lead.dir<0||!expired&&!atRisk.size&&!state.collective&&!state.pending)&&
       codes.has(lead.c)&&byCode.has(lead.c)&&lead.time>=captured&&lead.time<=stamp;
     const active=eligible?visibleRelay(relay,codes,stamp):null;
     if(active)add(lead.c,lead.kind,lead.dir<0?4:2);
     const sources=[...codes].filter(c=>atRisk.has(c)||active&&c===lead.c);
     if(!sources.length)continue;
     paths.push({title,sources,relay:active})
   }
   const stocks=[...direct.values()].sort(order);
   for(const p of plans.values()){
     const own=direct.get(p.code),matched=paths.filter(path=>p.themes.includes(path.title));
     if(!own&&!matched.length)continue;
     const hits=matched.filter(path=>path.relay?.followers.some(f=>f.code===p.code));
     const q=read(p.code);
     links.push({...p,...q,own,matched,hits,held:!!p.planLabel,planned:!p.heldOnly})
   }
   links.sort((a,b)=>Number(b.held)-Number(a.held)||(b.own?.weight||0)-(a.own?.weight||0)||b.hits.length-a.hits.length);
   for(const p of paths){
     p.names=p.sources.map(code=>direct.get(code)).sort(order);
     const members=links.filter(l=>l.matched.includes(p));
     p.targets=members.map(l=>({code:l.code,name:l.name,held:l.held,planned:l.planned,
       label:l.own?.kind==='待核'?'待核':p.sources.includes(l.code)?l.own.kind:l.hits.includes(p)?'已'+direction(p.relay):'同题材'}));
     const personal=p.targets.filter(l=>l.label!=='同题材');
     p.score=(p.relay?.lead.dir<0?50:0)+(p.relay?.spread?5:0)+
       (personal.some(l=>l.held)?40:personal.length?20:p.targets.some(l=>l.held)?10:p.targets.length?3:0)+p.names[0].weight
   }
   paths.sort((a,b)=>b.score-a.score||b.names.length-a.names.length);
   const risk=stocks.some(s=>s.weight>=3);
   const outside=links.find(l=>l.own?.weight>=3&&!l.matched.length);
   const route=paths.find(p=>(!risk||p.names.some(s=>s.weight>=3))&&
     (!outside||p.targets.some(t=>t.label!=='同题材'&&(!outside.held||t.held))));
   return {stocks,paths,links,route}
 }
 const relation=r=>r.held?(r.planned?'持仓兼计划':'持仓'):'计划';
 const price=r=>r.stale||!num(r.value)?'<em>待核</em>':'<b class="num '+sign(r.value)+'">'+pct(r.value)+'</b>';
 const direction=r=>r.lead.dir<0?'跟跌':'跟涨';
 const feedback=r=>direction(r)+' '+r.followers.length+' 只'+(r.spread?' · 已扩散':'');
 const level=r=>r.own?r.own.kind:r.hits.length?'已'+direction(r.hits[0].relay):'同题材';
 const mark=r=>'<span class="pathKind" data-weight="'+r.weight+'">'+r.kind+'</span>';
 let liveRises=[];
 const needsRefresh=()=>liveRises.some(title=>RiskReport.expired(title).length);
 function draw(state,roster,captured,market){
   liveRises=[];
   const root=$('pathStrip'),side=$('hotLeaders'),detail=$('pathPanel');
   function clear(){
     root.hidden=side.hidden=detail.hidden=true;
     set('pathStrip','');set('pathPanel','');set('hotLeaders','');
     root.setAttribute('aria-expanded','false')
   }
   if(!state||!reviewMode||!compiled||!flows)return clear();
   const live=!historical&&seek==null;
   const stamp=live?market.latest:timeline.seconds(timeLabel(top));
   const areas=watchGroups.filter(g=>!g.special&&compiled.groups.has(g.title)).map(({title})=>{
     const relay=flows.state(title,top);
     const expired=live&&relay?.lead.dir>0&&RiskReport.expired(title).length>0;
     return {title,rows:compiled.groups.get(title)[3],relay,expired}
   });
   const plans=new Map([...PlanMonitor.current].map(([code,p])=>[code,{...p,themes:PlanMonitor.risks.get(code)?.themes||[]}]));
   const since=Three.toSec(captured),asof=Three.toSec(stamp);
   const read=code=>{
     const ranked=market.byCode.get(code),row=ranked||compiled.byCode.get(code);
     return {value:row?.v[top],stale:HotRisk.stale(row,top,timeline,ranked?since:0,asof)}
   };
   const view=trace({state,roster,captured,stamp,areas,plans,read});
   if(!view)return clear();
   const {stocks,paths,links,route}=view;
   if(live)liveRises=paths.filter(p=>p.relay?.lead.dir>0).map(p=>p.title);
   const worries=stocks.filter(r=>r.weight!==2);
   side.hidden=!worries.length;
   set('hotLeaders',worries.length?'<div class="leaderHead"><b>'+icon('pulse',15)+'人气榜风险</b><small>显示 '+Math.min(4,worries.length)+' / '+worries.length+' 只</small></div>'+
     worries.slice(0,4).map(r=>'<button data-path-stock="'+r.code+'" title="人气第 '+r.rank+' 名 · '+esc(r.name)+' · 点击查看分时" aria-pressed="'+(r.code===pin)+'">'+
       '<small>'+String(r.rank).padStart(2,'0')+'</small><strong>'+esc(r.name)+'</strong>'+mark(r)+price(r)+'</button>').join(''):'');
   if(!stocks.length&&!state.collective&&!state.pending)return clear();
   root.hidden=false;
   root.dataset.tone=state.collective||worries.some(r=>r.weight>=3)?'alarm':state.pending||worries.length?'check':'rise';
   // Summarise one route end to end. Never join the market's worst names
   // in one group to the user's plans in a different group.
   const move=route?.relay,first=move?.lead;
   const sources=route?.names||stocks;
   const own=route?.targets||links.filter(l=>l.own).map(l=>({...l,label:level(l)}));
   const target=own.find(l=>l.held&&l.label!=='同题材')||own.find(l=>l.label.startsWith('已跟'))||
     own.find(l=>l.label!=='同题材')||own[0];
   const hero=route?sources[0]:target?.own||sources[0];
   const source=first?esc(first.name)+' '+first.span+' 秒'+(first.dir<0?'急跌':'急涨')+' '+pct(first.rate):
     hero?esc(hero.name)+' '+(hero.kind==='待核'?'上次出险 · 待核':hero.kind+' '+price(hero)):
     state.pending?'样本不足 · 待核':esc(state.collective?.reason||'榜单整体走弱');
   const area=route?esc(route.title)+' · '+(move?(move.followers.length?feedback(move):'观察中 '+move.age+' 秒'):
     route.names.length+' 只异动'):target?'人气股直接命中':'暂无题材对应';
   const label=own.length?'持仓 '+own.filter(p=>p.held).length+' · 计划 '+own.filter(p=>p.planned).length:'持仓与计划';
   const cell=(head,body)=>'<span class="pathStep"><small>'+head+'</small><strong>'+body+'</strong></span>';
   const impact=target?esc(target.name)+' '+target.label+(own.length>1?' <small>另 '+(own.length-1)+' 只</small>':''):
     plans.size?'无对应持仓或计划':'当日无执行标的';
   set('pathStrip',cell(icon('pulse',14)+'情绪传导'+(first?' · '+esc(first.time):''),
     source)+icon('right',17)+cell(move?(move.spread?move.firstAge+' 秒后扩散':'核心先动 · 60 秒跟随'):'同组关联'+(paths.length>1?' · 共 '+paths.length+' 组':''),area)+
     icon('right',17)+cell(label,impact)+'<span class="pathAction">'+(detail.hidden?'查明细':'收起')+icon('chev',14)+'</span>');
   if(detail.hidden)return;
   const stock=r=>'<button data-path-stock="'+r.code+'"><small>第 '+r.rank+' 名</small><strong>'+esc(r.name)+'</strong>'+mark(r)+price(r)+'</button>';
   const card=r=>{
     const m=r.relay;
     const note=m?'<span class="pathProof">'+esc(m.lead.time)+' '+esc(m.lead.name)+' '+m.lead.span+' 秒 '+pct(m.lead.rate)+'　'+
       (m.followers.length?feedback(m)+'　'+m.followers.map(f=>esc(f.name)+' '+pct(f.rate)+' ('+esc(f.time)+')').join('、'):'等待后续报价 · '+m.age+' / 60 秒')+'</span>':'';
     return '<article><button class="pathTheme" data-path-theme="'+esc(r.title)+'">'+esc(r.title)+icon('right',14)+'</button>'+
       '<div><strong>'+r.names.map(a=>esc(a.name)+' '+a.kind).join('、')+'</strong>'+note+'</div>'+
       '<span>'+(r.targets.length?r.targets.map(p=>esc(p.name)+' · '+relation(p)+' / '+p.label).join('、'):'无关联持仓或计划')+'</span></article>'
   };
   const stampNote=(historical||seek!=null?'回放 ':'截至 ')+stamp;
   set('pathPanel','<div class="pathIntro"><b>'+stampNote+'</b>　'+esc(state.collective?.reason||(state.pending?'此前集体负反馈，当前样本不足，解除待核':'按本日人气榜与复盘名单核对'))+
     '。同题材只表示名单关联。仅当核心先动、其他个股在 60 秒内随后同向变化时标为跟随。</div>'+
     (links.length?'<h3>持仓与计划 · 去重 '+links.length+' 只</h3><div class="pathChips">'+
      links.map(p=>'<button data-path-plan="'+p.code+'"><small>'+relation(p)+'</small><strong>'+esc(p.name)+'</strong><em>'+level(p)+'</em>'+price(p)+'</button>').join('')+'</div>':'')+
     (paths.length?'<h3>题材与跟随记录</h3>'+paths.map(card).join(''):'')+
     (stocks.length?'<h3>人气榜异动 · '+stocks.length+' 只</h3><div class="pathChips">'+stocks.map(stock).join('')+'</div>':''))
 }
 function init(){
   const toggle=$('pathStrip'),detail=$('pathPanel');
   const close=()=>{detail.hidden=true;toggle.setAttribute('aria-expanded','false')};
   toggle.onclick=()=>{
     if(!$('hotDetails').hidden)$('hotToggle').click();
     detail.hidden=!detail.hidden;
     toggle.setAttribute('aria-expanded',!detail.hidden);
     HotCore.draw()
   };
   $('hotToggle').addEventListener('click',close,true);
   $('pathPanel').onclick=e=>{
     const data=e.target.closest('button')?.dataset;
     if(!data)return;
     close();
     if(data.pathTheme)choose(data.pathTheme);
     if(data.pathPlan)PlanMonitor.select(data.pathPlan,false,!!PlanMonitor.current.get(data.pathPlan)?.planLabel);
     if(!data.pathStock)revealTrace()
   }
 }
 return {init,draw,trace,needsRefresh}
})();
