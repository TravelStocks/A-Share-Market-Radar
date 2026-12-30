// A trading plan belongs to a particular session, independently of which
// ladder the user is viewing. An undated plan needs a verified prior day.
const PlanMonitor=(()=>{
 let plans=[],holdings=[],current=new Map(),guarded=new Map(),risks=new Map(),events=[],lastLive=null,details='',holdingActive=false;
 function roster(){
   lastLive=null;
   plans=Watch.plans();
   holdings=Watch.holdings();
   if(!holdings.some(p=>p.code===details))details='';
   return [...new Map([...plans,...holdings].map(p=>[p.code,p])).values()]
 }
 const applies=day=>day?day===s.day:s.prevDay===Watch.day;
 function upcoming(){
   const next=new Map();
   const add=(p,day)=>{
     if(day?day>s.day:s.day<=Watch.day)next.set(p.code,p.name)
   };
   for(const p of holdings)add(p,Watch.holdingDay);
   for(const p of plans)add(p,p.executionDay);
   return [...next.values()]
 }
 function compile(prepare){
   // Two independent lists can refer to the same security, with different
   // execution dates. Resolve dates first, then monitor each code once.
   guarded=new Map(plans.filter(p=>applies(p.executionDay)).map(p=>[p.code,p]));
   holdingActive=applies(Watch.holdingDay);
   if(holdingActive)for(const p of holdings){
     const trade=guarded.get(p.code);
     guarded.set(p.code,{...p,otherTheme:trade?.theme,failureAction:trade?.failureAction,heldOnly:!trade,
       planLabel:trade?'持仓及交易计划':'持仓处理计划'})
   }
   current=reviewMode?guarded:new Map();
   const cycle=prepare?.(current);
   risks=PlanRisk.compile(compiled,timeline,[...current.values()],cycle);
   events=[...risks.values()].flatMap(r=>r.events).sort((a,b)=>a.i-b.i)
 }
 // Always called on the 3-second roster in the page. Match the timestamp
 // of a late security to its own last quote, not the fastest market clock.
 function live(market=compiled,source=risks,clock=timeline){
   const previous=lastLive,end=market.end,latest=market.latest;
   const continuing=previous&&previous.day===s.day&&previous.step===clock.step&&latest>=previous.latest;
   const seen=new Set(),fresh=[],quotes=new Map(),repairs=new Map();
   for(const code of market.byCode.keys()){
     const line=s.lines[code];
     if(line?.repair)repairs.set(code,line.repair);
     if(line?.time)quotes.set(code,{time:line.time,price:line.tick?.price})
   }
   const ageLimit=20;
   for(const [code,r] of source){
     for(const e of r.events){
       if(clock.toSec(latest)-clock.toSec(e.time)>ageLimit)continue;
       const key=[code,e.i,e.planRank??e.severity,e.theme,e.boardKind?e.time:''].join('/');
       seen.add(key);
       if(!continuing||previous.seen.has(key))continue;
       const time=e.boardKind?e.time:e.i===0&&s.asof<'09:30:00'?s.asof:
         e.i===end&&e.time>latest?latest:e.time;
       const proof=repairs.get(e.triggerCode||code);
       const repairedAt=clock===Three&&(e.groupRetreat?RiskLink.repairedAt({theme:e.theme,time,kind:'集体退潮',focus:e.retreatFocus},market,previous,repairs):
         (e.boardKind||e.triggerCode)&&proof&&proof!==previous.repairs?.get(e.triggerCode||code)&&proof.times.includes(time)&&proof.received);
       if(!repairedAt&&time<=previous.latest){
         const group=(market.groups.get(e.theme)?.[3]||[]).map(x=>x.code);
         const members=e.boardKind?[code]:e.triggerCode?[e.triggerCode]:e.groupRetreat?group:[code,...group];
         const advanced=members.some(c=>{
           const last=previous.quotes.get(c),now=quotes.get(c);
           if(clock===Three&&(e.groupRetreat||e.triggerCode)&&RiskLink.filled(previous,e,c,s))return true;
           if(!last||!now)return false;
           // A manual refresh and an automatic poll can share a quoted
           // second. Accept the second price only for a newly observed hit.
           if((e.boardKind||e.triggerCode)&&now.time===last.time&&now.time===time)
             return now.price!==last.price&&clock.eq(now.price,s.lines[c]?.down);
           // A same-second downward revision can complete the breadth
           // threshold even if the linked holding is outside the group.
           if((e.groupRetreat||e.severity<=2)&&now.time===last.time&&now.time===time)
             return now.price>0&&now.price<last.price;
           return now.time>last.time&&now.time>=(e.boardKind?time:clock.hms(clock.at(e.i)-clock.step+1))&&last.time<time
         });
         if(!advanced)continue
       }
       fresh.push(repairedAt?{...e,time,repairedAt}:{...e,time})
     }
   }
   lastLive={day:s.day,step:clock.step,latest,seen,quotes,repairs,gaps:clock===Three?RiskLink.gaps(market,s):null};
   return fresh
 }
 function tag(e){
   const p=guarded.get(e.c);
   if(!p||!['炸板','跌超5%'].includes(e.kind))return e;
   return {...e,planLabel:p.planLabel||'交易计划',theme:p.theme||p.otherTheme}
 }
 function drawHoldings(pending){
   const pane=$('holdings');
   pane.hidden=!reviewMode||!holdingActive&&!pending;
   const filter=document.querySelector('#riskChannels [data-channel="plan"]');
   filter.textContent=holdingActive&&holdings.length?'持仓 / 交易':'交易计划';
   if(pane.hidden){set('holdings','');return}
   const day=Watch.holdingDay||(pending?'':s.day);
   const stamp=(day?day.slice(5).replace('-','/'):'下一交易日')+(historical||seek!=null?' 回放':'');
   const cards=holdings.map(p=>{
     const {code,name,theme:area,positionSize,nextStrategy}=p;
     const risk=holdingActive?risks.get(code):null;
     const linked=risk&&RiskWatch.transmission(code,top);
     const unknown=risk?.pending?.[top],warning=unknown||risk?.states[top]||linked,latest=risk?.events.findLast(e=>e.i<=top);
     const v=risk?compiled.byCode.get(code)?.v[top]:null;
     const price=risk?(num(v)?pct(v):'缺价'):'待开盘';
     const status=unknown?'风险待核':warning?'严重警告':latest?'曾预警 '+latest.time.slice(0,5):'';
     const note=nextStrategy||area||p.position||code;
     return '<div class="heldStock'+(warning?' alarm':'')+(pin===code?' pinned':'')+'">'+
       '<button data-holding="'+code+'" aria-pressed="'+(pin===code)+'" title="'+esc(name+' '+code+' · '+(area||'持仓处理计划')+' · 点击定位分时')+'">'+
       '<strong>'+esc(name)+'</strong><em class="planRole" title="'+esc(Watch.planRole(p))+'">'+esc(Watch.planRole(p))+'</em>'+(positionSize?'<small><span>仓位 </span>'+esc(positionSize)+'</small>':'')+
       '<b class="num '+sign(v)+'">'+price+'</b></button>'+
       '<div class="heldMeta">'+(warning===linked&&linked?linkButton(code,linked):latest?'<button data-holding-alert="'+code+'" title="'+esc(latest.source)+'">'+icon('warning',13)+status+'</button>':'')+
       '<button data-holding-info="'+code+'" aria-expanded="'+(details===code)+'" aria-label="'+esc(name)+'处理策略" title="'+esc(note)+'"><span>'+esc(note)+'</span>'+icon('chev',14)+'</button></div></div>'
   }).join('');
   const selected=holdings.find(p=>p.code===details);
   const fields=[['theme','题材'],['position','预期定位'],['nextOpen','开盘预期'],['nextIntraday','分时预期'],['nextStrategy','操作策略'],['stopLoss','止损条件'],['themeNext','题材预期']];
   const notes=selected&&fields.filter(([k])=>selected[k]).map(([k,label])=>
     '<div><dt>'+label+'</dt><dd>'+esc(selected[k])+'</dd></div>').join('');
   const offset=$('heldList')?.scrollLeft||0;
   set('holdings','<div class="heldRow"><div class="planHeading">'+icon('briefcase',18)+'<h2>持仓处理计划</h2><small>'+stamp+'</small></div>'+
     (cards?'<div id="heldList">'+cards+'</div>':'<span class="heldEmpty">暂无持仓记录</span>')+
     '<a href="'+esc(Watch.holdingURL)+'" target="_blank" rel="noopener" title="打开 '+Watch.day+' 复盘的持仓处理计划表">'+(cards?'编辑持仓':'填写持仓')+icon('link',13)+'</a></div>'+
     (selected?'<div class="heldNotes"><b>'+esc(selected.name)+' · '+selected.code+'</b>'+
       (notes?'<dl>'+notes+'</dl>':'<span>暂未填写处理策略</span>')+'</div>':''));
   if(offset&&$('heldList'))$('heldList').scrollLeft=offset
 }
 function linkButton(code,signal){
   return '<button data-transmission="'+code+'" title="'+esc(signal.theme+' · '+signal.reason)+'">'+
     icon('warning',13)+(signal.unknown?'风险待核':'风险传导')+'</button>'
 }
 function draw(){
   const pending=!historical&&s.day===Watch.day;
   drawHoldings(pending);
   const rows=reviewMode?plans.filter(p=>applies(p.executionDay)||pending&&(!p.executionDay||p.executionDay>s.day)):[];
   $('plans').hidden=!rows.length;
   if(!rows.length){set('plans','');return}
   const date=rows[0].executionDay||(!pending?s.day:'');
   const cards=rows.map((p,index)=>{
     const {code,name,theme:area,type}=p,risk=applies(p.executionDay)?risks.get(code):null;
     const linked=risk&&RiskWatch.transmission(code,top);
     const unknown=risk?.pending?.[top],warning=unknown||risk?.states[top]||linked,latest=risk?.events.findLast(e=>e.i<=top);
     const val=risk?compiled.byCode.get(code)?.v[top]:null;
     const price=risk?(num(val)?pct(val):'缺价'):'待开盘';
     const label=type?.match(/^Plan\s*([A-Z0-9])$/i)?.[1]||String(index+1);
     const reason=warning?warning.theme+' · '+(unknown?'风险待核 · 上次为':'')+warning.reason:area||'交易计划';
     const rank=Watch.planRole(p);
     const title=[type,name,code,rank,reason,'点击定位分时'].filter(Boolean).join(' · ');
     const status=unknown?'风险待核':warning?'严重警告':latest?'曾预警 '+latest.time.slice(0,5):'';
     return '<div class="planStock'+(warning?' alarm':'')+(pin===code?' pinned':'')+'">'+
       '<button data-plan="'+code+'" aria-pressed="'+(pin===code)+'" title="'+esc(title)+'">'+
       '<span class="planKey">'+esc(label)+'</span><strong>'+esc(name)+'</strong><em class="planRole" title="'+esc(rank)+'">'+esc(rank)+'</em>'+
       '<b class="num '+sign(val)+'">'+price+'</b></button>'+
       '<div class="planMeta"><em class="miniPosition" title="'+esc(rank)+'">'+esc(rank)+'</em><span>'+esc(warning?.theme||area||code)+'</span>'+
       (warning===linked&&linked?linkButton(code,linked):latest?'<button data-plan-alert="'+code+'" aria-label="'+esc(name)+' · '+status+'，回放预警" title="'+esc(latest.source)+' · 回放预警">'+icon('warning',13)+status+'</button>':
        '<small>'+(area?code:'')+'</small>')+'</div></div>'
   }).join('');
   set('plans','<div class="planHeading">'+icon('focus',20)+'<h2>交易计划</h2><small>'+
     (date?date.slice(5).replace('-','/'):'下一交易日')+(historical||seek!=null?' 回放':'')+'</small></div>'+
     '<div class="planList">'+cards+'</div>')
 }
 function select(code,replay,held=false){
   const p=(held?holdings:plans).find(x=>x.code===code);
   if(!p)return;
   if(held?!holdingActive:!applies(p.executionDay))return toast('计划尚未到执行日');
   const risk=risks.get(code);
   const e=replay?risk?.events.findLast(x=>x.i<=top):risk?.states[top];
   const area=[replay&&e?.theme,p.theme].find(t=>compiled.groups.has(t))||
     [...compiled.groups].find(([,sets])=>sets[3].some(r=>r.code===code))?.[0];
   if(area&&area!==theme)choose(area);
   if(!risk)return toast('计划尚未到执行日');
   pin=pin===code&&!replay?'':code;tab=ALL;on[3]=true;
   if(replay&&e)jump(e.i);else render();
   if(e&&pin)presentAlerts([e],replay||!!historical||seek!=null||!Model.clock().active,true);
   if(!compiled.groups.get(theme)[3].some(r=>r.code===code))toast(p.name+' 单独叠加，不计入题材均值')
 }
 return {roster,compile,live,tag,render:draw,select,upcoming,has:code=>risks.has(code),get current(){return current},
   get guarded(){return guarded},get risks(){return risks},
   get nextHoldings(){
     if(historical||holdingActive||(Watch.holdingDay?Watch.holdingDay<=s.day:s.day>Watch.day))return [];
     return holdings.map(p=>({...p,heldOnly:true,planLabel:'持仓处理计划'}))
   },
   toggleDetails(code){details=details===code?'':code;drawHoldings(!historical&&s.day===Watch.day)},
   get events(){return events},reset(){lastLive=null}}
})();
