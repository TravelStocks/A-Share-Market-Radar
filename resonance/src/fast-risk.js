// Independent of chart building. Quotes are validated by marketStream
// before this path is called. No inference from a day low or minute high.
const FastRisk=(()=>{
 const quotes=new Map(),members=new Map(),last=new Map(),records=[],rendered=new Set(),journal=[];
 let day='',expires,active=null,midnight=0;
 function configure(groups,plans,hot=[]){
   members.clear();
   const planMap=new Map(plans.map(p=>[p.code,p]));
   for(const g of groups)for(const r of g.stocks){
     const item=members.get(r.code)||{name:r.name,areas:[],core:false};
     item.areas.push(g.title);
     if(r.priority||Relay.isCore(r,new Map()))item.core=true;
     members.set(r.code,item)
   }
   for(const [c,p] of planMap)if(!members.has(c))members.set(c,{name:p.name,areas:[p.theme],core:false});
   for(const {code,name,rank} of hot){
     if(!members.has(code))members.set(code,{name,areas:[],core:false});
     members.get(code).rank=rank
   }
   for(const c of quotes.keys())if(!members.has(c))quotes.delete(c);
   const codes=[...members.keys()];
   return [...new Set([...plans.filter(p=>p.planLabel).map(p=>p.code),...planMap.keys(),
     ...codes.filter(c=>members.get(c).core),...hot.map(r=>r.code),...codes])]
 }
 function detect(prior,q){
   if(!q||!(q.prev>0&&q.price>0)||!q.time)return;
   if(!prior||prior.time>q.time||prior.prev!==q.prev)return;
   if(Three.eq(q.price,q.down)&&!Three.eq(prior.price,q.down))return {kind:'跌停',rank:4};
   const t=Three.toSec(q.time),elapsed=t-Three.toSec(prior.time);
   if(t<34200||t>41400&&t<46800||t>=46800&&t-elapsed<46800||t-elapsed<34200)return;
   if(q.down>0&&q.price>q.down&&q.price-q.down<=q.prev*.01+1e-8&&prior.price-q.down>q.prev*.01+1e-8)
     return {kind:'逼近跌停',rank:3};
   if(q.price<=q.prev*.95+1e-8&&prior.price>q.prev*.95+1e-8)return {kind:'深水',rank:2};
   const rate=Three.pct(q.price,prior.price);
   if(elapsed>=1&&elapsed<=4&&rate<=-.8+1e-8&&prior.price-q.price>=.02-1e-8)
     return {kind:'瞬时急杀',rank:1,rate,span:elapsed}
 }
 function reset(next){
   day=next;midnight=Date.parse(day+'T00:00:00+08:00');
   quotes.clear();last.clear();rendered.clear();records.length=0;journal.length=0;active=null;
   clearTimeout(expires);$('fastLine').hidden=true
 }
 function visible(el){
   if(!el||el.hidden)return false;
   const b=el.getBoundingClientRect();
   return b.height>0&&b.width>0&&b.top<innerHeight&&b.bottom>0&&b.left<innerWidth&&b.right>0
 }
 function measure(time,kind,name,received,line){
   const origin=midnight+Three.toSec(time)*1000,submitted=Date.now(),dayAt=day;
   if(origin>submitted)return;
   const r={time,kind,name,input:received?received-origin:null,compute:submitted-(received||submitted),total:null};
   records.push(r);
   if(records.length>500)records.shift();
   // Observe the next paint opportunity. A hidden tab, obscuring modal,
   // or a clock mismatch must not count toward the five-second success rate.
   if(document.hidden||document.querySelector('dialog[open]'))return;
   requestAnimationFrame(()=>{
     const shown=line?visible($('fastLine'))&&$('fastLine').textContent.includes(line):
       (theme===name&&visible($('phaseState'))&&$('phaseState').textContent.includes(kind))||
       [...$('flashes').children].some(node=>node.dataset.kind===kind&&node.textContent.includes(name)&&visible(node));
     if(!shown||document.hidden||historical||document.querySelector('dialog[open]'))return;
     requestAnimationFrame(()=>{
       if(dayAt===day&&!document.hidden&&!historical&&!document.querySelector('dialog[open]'))r.total=Date.now()-origin
     })
   })
 }
 function sample(session,c,q){
   if(historical||!members.has(c))return;
   const received=Date.now(),now=Model.clock();
   if(session.day!==now.day||!now.active)return;
   if(day!==session.day)reset(session.day);
   const prev=quotes.get(c);
   if(prev&&prev.time>q.time)return;
   quotes.set(c,{...q,received});
   const signal=detect(prev,q);
   if(!signal)return;
   const {name,core,areas,rank}=members.get(c);
   const plan=PlanMonitor.guarded.get(c);
   if(!plan&&!core&&!areas.includes(theme)&&(!rank||signal.rank===1))return;
   const eventTime=Three.toSec(q.time),id=c+'/'+signal.kind;
   if(signal.rank<4&&eventTime-(last.get(id)??-Infinity)<30)return;
   last.set(id,eventTime);
   const source=plan?.planLabel|| (plan?'交易计划':core?'题材核心':rank?'情绪核心':theme);
   const size=signal.rate==null?Three.pct(q.price,q.prev):signal.rate;
   const reason=source+' · '+name+' '+(signal.span?signal.span+' 秒 ':'')+signal.kind+' '+size.toFixed(2)+'%';
   const age=received-midnight-eventTime*1000;
   if(age<0)return;
   const label=age>5000?'迟到报价':'即时风险';
   const bar=$('fastLine');
   if(!active||received-active.at>=5000)active={at:received,items:[]};
   const weight=signal.rank*10+(plan?.planLabel?3:plan?2:core?1:0);
   active.items.push({c,weight,reason,time:q.time,label});
   active.items.sort((a,b)=>b.weight-a.weight);
   const head=active.items[0],shown=active.items.slice(0,3);
   const line=shown.map(x=>(x.label===head.label&&x.time===head.time?'':x.label+' '+x.time+' ')+x.reason).join('　');
   bar.textContent=head.label+'　'+head.time+'　'+line+(active.items.length>3?' 等 '+active.items.length+' 项':'');
   bar.hidden=false;
   clearTimeout(expires);
   expires=setTimeout(()=>{bar.hidden=true;active=null},12000);
   measure(q.time,signal.kind,name,received,reason);
   // Price-limit and 5% transitions have their own full board notices.
   if(signal.rank===3||signal.rank===1){
     const e={kind:signal.kind,c,name,j:3,time:q.time,theme:areas.includes(theme)?theme:areas[0],planLabel:plan?.planLabel||(plan?'交易计划':''),
       type:'watch',rate:signal.rate,span:signal.span,reason,source:reason,drop:-size,fast:true,hot:!!rank,rank};
     journal.push(e);
     if(age<=5000)alertSound.notify([e]);
   }
 }
 function announced(events){
   if(!day||day!==s.day||historical||seek!=null)return;
   for(const e of events){
     if(!['集体退潮','周期禁做','题材分歧','水下修复','回流启动','强回流','题材启动','退潮加速','风险传导','核心跌停','首板集体炸板'].includes(e.kind))continue;
     const id=[e.theme,e.kind,e.time].join('/');
     if(rendered.has(id))continue;
     rendered.add(id);
     const arrivals=[...quotes].filter(([c,q])=>q.time===e.time&&members.get(c)?.areas.includes(e.theme)).map(([,q])=>q.received);
     measure(e.time,e.kind,e.theme,arrivals.length?Math.max(...arrivals):null)
   }
 }
 function stats(){
   if(!day||historical||day!==s?.day)return {rows:[],text:''};
   const valid=records.filter(r=>r.total!=null);
   const met=valid.filter(r=>r.total<=5000).length;
   const missing=records.length-valid.length;
   const totals=valid.map(r=>r.total).sort((a,b)=>a-b);
   const p95=totals[Math.ceil(totals.length*.95)-1]??null;
   return {rows:records,met,count:valid.length,missing,p95,text:valid.length?'5 秒内 '+met+'/'+valid.length:''}
 }
 function clear(){active=null;quotes.clear();$('fastLine').hidden=true}
 return {configure,detect,sample,stats,announced,clear,get events(){return !historical&&day===s.day?journal:[]}}
})();
