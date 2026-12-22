// A trading plan belongs to a particular session, independently of which
// ladder the user is viewing. An undated plan needs a verified prior day.
const PlanMonitor=(()=>{
 let plans=[],risks=new Map(),events=[],lastLive=null;
 function roster(){
   lastLive=null;
   plans=reviewMode?Watch.plans():[];
   return plans
 }
 function compile(){
   const current=plans.filter(p=>p.executionDay?p.executionDay===s.day:s.prevDay===Watch.day);
   risks=PlanRisk.compile(compiled,timeline,current);
   events=[...risks.values()].flatMap(r=>r.events).sort((a,b)=>a.i-b.i)
 }
 function live(){
   const previous=lastLive;
   const levels=new Map([...risks].map(([code,r])=>[code,r.states[max]?.severity||0]));
   lastLive={day:s.day,step:timeline.step,i:max,levels};
   if(!previous||previous.day!==s.day||previous.step!==timeline.step||max<previous.i)return [];
   // A warning may arrive within the same ten-second bucket, or on the
   // previous bucket when a quote lands just before its right boundary.
   const fresh=[];
   for(const [code,r] of risks){
     if(levels.get(code)<=(previous.levels.get(code)||0))continue;
     const e=r.events.at(-1);
     if(!e||e.i<previous.i||e.i<max-1)continue;
     fresh.push({...e,time:e.i===0&&s.asof<'09:30:00'?s.asof:timeLabel(e.i)})
   }
   return fresh
 }
 function draw(){
   const pending=!historical&&s.day===Watch.day;
   const rows=plans.filter(p=>risks.has(p.code)||pending&&(!p.executionDay||p.executionDay>s.day));
   $('plans').hidden=!rows.length;
   if(!rows.length){set('plans','');return}
   const date=rows[0].executionDay||(!pending?s.day:'');
   const cards=rows.map((p,index)=>{
     const {code,name,theme:area,type}=p,risk=risks.get(code);
     const warning=risk?.states[top],latest=risk?.events.findLast(e=>e.i<=top);
     const val=risk?compiled.byCode.get(code)?.v[top]:null;
     const price=risk?(num(val)?pct(val):'缺价'):'待开盘';
     const label=type?.match(/^Plan\s*([A-Z0-9])$/i)?.[1]||String(index+1);
     const reason=warning?warning.theme+' · '+warning.reason:area||'交易计划';
     const title=[type,name,code,reason,'点击定位分时'].filter(Boolean).join(' · ');
     const status=warning?'严重警告':latest?'曾预警 '+latest.time.slice(0,5):'';
     return '<div class="planStock'+(warning?' alarm':'')+(pin===code?' pinned':'')+'">'+
       '<button data-plan="'+code+'" aria-pressed="'+(pin===code)+'" title="'+esc(title)+'">'+
       '<span class="planKey">'+esc(label)+'</span><strong>'+esc(name)+'</strong>'+
       '<b class="num '+sign(val)+'">'+price+'</b></button>'+
       '<div class="planMeta"><span>'+esc(warning?.theme||area||code)+'</span>'+
       (latest?'<button data-plan-alert="'+code+'" aria-label="'+esc(name)+' · '+status+'，回放预警" title="'+esc(latest.source)+' · 回放预警">'+icon('warning',13)+status+'</button>':
        '<small>'+(area?code:'')+'</small>')+'</div></div>'
   }).join('');
   set('plans','<div class="planHeading">'+icon('focus',20)+'<h2>交易计划</h2><small>'+
     (date?date.slice(5).replace('-','/'):'下一交易日')+(historical||seek!=null?' 回放':'')+'</small></div>'+
     '<div class="planList">'+cards+'</div>')
 }
 function select(code,replay){
   const p=plans.find(x=>x.code===code);
   if(!p)return;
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
 return {roster,compile,live,render:draw,select,has:code=>risks.has(code),
   get events(){return events},reset(){lastLive=null}}
})();
