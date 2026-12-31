// Independent of chart building. Quotes are validated by marketStream
// before this path is called. A newly reported low proves a past touch,
// but gives neither its exact time nor evidence of a current seal.
const FastRisk=(()=>{
 const quotes=new Map(),members=new Map(),last=new Map(),records=[],rendered=new Set(),journal=[];
 let day='',expires,active=null,midnight=0;
 const cacheKey='theme-radar.tab-delay.v1';
 const deadline=10000;
 const onMount=Symbol('noticePaint'),burst=new Set(),pending=new Set(),earlyLocks=new Map();
 let saveTimer,visibilityEpoch=0;
 function persist(){
   clearTimeout(saveTimer);saveTimer=null;
   if(!day||!records.length)return;
   // A tab refresh should not erase slow samples. Keep only anonymous
   // measurements in this tab. Never serialize names, codes or positions.
   const rows=records.map(({time,kind,input,total,observedOnly,missed,via,verified})=>({time,kind,input,total,observedOnly,missed,via,verified}));
   try{sessionStorage.setItem(cacheKey,JSON.stringify({day,deadline,rows}))}catch{}
 }
 function queueSave(){if(!saveTimer)saveTimer=setTimeout(persist,250)}
 function suspend(){visibilityEpoch++;pending.clear();earlyLocks.clear();pruneBurst(()=>true)}
 window.addEventListener('pagehide',()=>{suspend();persist()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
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
   for(const {code,name,rank,captured,rankDay} of hot){
     if(!members.has(code))members.set(code,{name,areas:[],core:false});
     Object.assign(members.get(code),{rank,captured,rankDay})
   }
   for(const c of quotes.keys())if(!members.has(c))quotes.delete(c);
   const codes=[...members.keys()];
   return [...new Set([...plans.filter(p=>p.planLabel).map(p=>p.code),...planMap.keys(),
     ...codes.filter(c=>members.get(c).core),...hot.map(r=>r.code),...codes])]
 }
 // Late polls and recovered prints use the exchange time, never the
 // arrival time. The other monitoring roles are independent of the list.
 const rankAt=(m,time)=>m.rankDay&&m.rankDay!==day||m.captured&&time<m.captured?undefined:m.rank;
 function detect(prior,q){
   if(!q||!(q.prev>0&&q.price>0)||!q.time)return;
   if(!prior)return Three.eq(q.price,q.down)?{kind:'已在跌停',rank:4,observedOnly:true}:undefined;
   if(prior.time>q.time||prior.prev!==q.prev)return;
   if(Three.eq(q.price,q.down)&&!Three.eq(prior.price,q.down))return {kind:'跌停',rank:4};
   const t=Three.toSec(q.time),elapsed=t-Three.toSec(prior.time);
   if(t<34200||t>41400&&t<46800)return;
   if(!prior.floorSeen&&Three.eq(q.down,prior.down)&&Three.eq(q.low,q.down)&&q.price>q.down&&
      prior.low>q.down&&prior.low<=prior.price)return {kind:'触跌停已撬',rank:4,observedOnly:true};
   if(t>=46800&&t-elapsed<46800||t-elapsed<34200)return;
   if(q.down>0&&q.price>q.down&&q.price-q.down<=q.prev*.01+1e-8&&prior.price-q.down>q.prev*.01+1e-8)
     return {kind:'逼近跌停',rank:3};
   if(q.price<=q.prev*.95+1e-8&&prior.price>q.prev*.95+1e-8)return {kind:'深水',rank:2};
   const rate=Three.pct(q.price,prior.price);
   if(elapsed>=1&&elapsed<=4&&rate<=-.8+1e-8&&prior.price-q.price>=.02-1e-8)
     return {kind:'瞬时急杀',rank:1,rate,span:elapsed}
 }
 function reset(next){
   suspend();
   day=next;midnight=Date.parse(day+'T00:00:00+08:00');
   quotes.clear();last.clear();rendered.clear();records.length=0;journal.length=0;active=null;
   try{
     const prior=JSON.parse(sessionStorage.getItem(cacheKey));
     const ms=t=>t===null||Number.isFinite(t)&&t>=0;
     if(prior?.day===day&&Array.isArray(prior.rows))for(const r of prior.rows.slice(-500)){
       if(!r||!/^\d{2}:\d\d:\d\d$/.test(r.time)||typeof r.kind!=='string'||r.kind.length>16||!ms(r.input)||!ms(r.total))continue;
       const via=['即时','摘要','卡片','题材'].includes(r.via)?r.via:undefined;
       // Older measurements could use two different wall-clock offsets.
       // An impossible total cannot certify a timely display after reload.
       const total=r.observedOnly||r.input!=null&&r.total<r.input?null:r.total;
       records.push({time:r.time,kind:r.kind,name:'刷新前',input:r.input,total,observedOnly:!!r.observedOnly,
         // An earlier five-, seven- or eight-second timeout cannot prove a ten-second
         // miss. Actual arrival and paint times remain usable across versions.
         missed:r.missed===true&&prior.deadline===deadline,via,verified:r.verified===true&&r.input!=null})
     }
   }catch{}
   clearTimeout(expires);$('fastLine').hidden=true
 }
 // Keep the three large notices. A simultaneous overflow must name the
 // stock/theme and the actual signal before it can count as delivered.
 // Advance only the summary, once through any rows below the fold.
 // A manual interaction leaves the reader in control for this burst.
 const pendingChips=new WeakMap();
 let turnPage,chipObserver,manualPage=false;
 function recheckBurst(){
   for(const item of burst)pendingChips.get(item.node)?.()
 }
 function nextPage(){
   const list=$('burstItems');
   if(!burst.size||manualPage||list.scrollTop+list.clientHeight>=list.scrollHeight-1)return;
   const edge=list.getBoundingClientRect();
   const next=[...list.children].find(el=>el.getBoundingClientRect().bottom>edge.bottom+.5);
   if(!next)return;
   const delta=next.getBoundingClientRect().top-edge.top;
   if(delta<1)return;
   list.scrollTop+=Math.ceil(delta);
   turnPage=setTimeout(nextPage,1250)
 }
 function drawBurst(restart=false){
   const box=$('burstLine');
   if(!box)return;
   box.hidden=!burst.size;
   const groups=new Map();
   for(const x of [...burst].sort((a,b)=>b.priority-a.priority||b.at-a.at)){
     const key=[x.event.c||x.event.theme,x.name,x.time,!!x.risk].join('/');
     let chip=groups.get(key);
     if(!chip){
       chip=document.createElement('span');
       if(!x.risk)chip.dataset.rebound='';
       else if(x.role==='持仓')chip.dataset.held='';
       const stamp=document.createElement('time');
       stamp.textContent=x.time;
       const who=document.createElement('b');
       who.textContent=x.name;
       chip.append(x.role?x.role+' · ':'',who,' ',stamp);
       groups.set(key,chip)
     }else chip.lastChild.before(' / ');
     chip.lastChild.before(x.node)
   }
   $('burstCount').textContent=groups.size;
   const common=$('burstTime');
   if(common){
     const times=new Set([...burst].map(item=>item.time));
     common.hidden=groups.size<2||times.size!==1;
     common.textContent=common.hidden?'':times.values().next().value
   }
   const list=$('burstItems');
   if(!list.dataset.paging){
     list.dataset.paging='1';
     list.addEventListener('scroll',recheckBurst);
     if(typeof IntersectionObserver==='function')
       chipObserver=new IntersectionObserver(recheckBurst,{threshold:[0,.98,1]});
     else window.addEventListener('resize',recheckBurst);
     for(const type of ['wheel','pointerdown','keydown'])list.addEventListener(type,()=>{manualPage=true},{passive:true})
   }
   list.replaceChildren(...groups.values());
   // Scrolling and reflow are independent. A status bar can appear
   // above a row, then leave without a second scroll event.
   chipObserver?.disconnect();
   for(const chip of groups.values())chipObserver?.observe(chip);
   if(!groups.size){clearTimeout(turnPage);manualPage=false}
   else if(restart&&!manualPage){
     clearTimeout(turnPage);list.scrollTop=0;
     turnPage=setTimeout(nextPage,1250)
   }
 }
 function pruneBurst(discard){
   let changed=false;
   for(const item of burst)if(discard(item.event)){
     clearTimeout(item.timer);burst.delete(item);changed=true
   }
   if(changed)drawBurst()
 }
 function compact(event,name,kind,time){
   if(!$('burstLine'))return;
   const {planLabel,theme:area,c}=event;
   const role=planLabel?.includes('持仓')?'持仓':planLabel?'计划':'';
   const {risk,rank,ms}=signalStyle(event.pairedDrop?.kind||kind);
   const node=document.createElement('span');
   node.dataset.kind=kind;
   if(c)node.dataset.stock=c;
   node.textContent=kind;
   const priority=!risk?0:(role==='持仓'?30:role?20:10)+rank;
   const item={event,node,priority,at:Date.now(),role,name,time,risk};
   // Update a repeated observation in place. Do not attribute its new
   // rendering to an older quote which disappeared before paint.
   pruneBurst(e=>(e.kind===kind||event.upgrade&&e.kind==='题材分歧'&&e.time===time)&&
     (c?e.c===c:!e.c&&e.theme===area));
   burst.add(item);drawBurst(true);
   item.timer=setTimeout(()=>{burst.delete(item);drawBurst()},Math.max(ms,6000));
   return node
 }
 function visible(el){
   if(!el?.isConnected||el.hidden||el.checkVisibility&&!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false;
   const chip=el.parentElement?.parentElement?.id==='burstItems'?el.parentElement:null;
   const b=(chip||el).getBoundingClientRect();
   if(!b.height||!b.width||b.top<-.5||b.bottom>innerHeight+.5||b.left<-.5||b.right>innerWidth+.5)return false;
   if(chip){
     const clip=chip.parentElement.getBoundingClientRect();
     if(b.top<clip.top-.5||b.bottom>clip.bottom+.5||b.left<clip.left-.5||b.right>clip.right+.5)return false
   }
   const spot=$('spotlight'),target=chip||el;
   if(spot?.contains(target))return true;
   const overlay=spot?.getBoundingClientRect();
   // Rectangles alone include content behind a sticky header or outside
   // a scrolling parent. Probe each wrapped line separately.
   for(const rect of target.getClientRects()){
     const x=rect.left+rect.width/2;
     for(const y of [rect.top+2,rect.bottom-2]){
       if(!target.contains(document.elementFromPoint(x,y)))return false;
       if(overlay&&x>=overlay.left&&x<=overlay.right&&y>=overlay.top&&y<=overlay.bottom)return false
     }
   }
   return true
 }
 function measure(time,kind,name,received,line,observedOnly=false,event,verified=false){
   // Only the exchange-to-browser interval needs the wall clock. After
   // submission measure with the monotonic clock even across a clock sync.
   const origin=midnight+Three.toSec(time)*1000-QuoteClock.shift(),submitted=Date.now(),start=performance.now();
   const dayAt=day,epoch=visibilityEpoch,input=received>=origin?received-origin:null;
   if(origin>submitted&&input==null)return;
   const age=Math.max(submitted-origin,input??0);
   const r={time,kind,name,input,compute:input==null?0:age-input,total:null,observedOnly,verified:verified&&input!=null};
   records.push(r);queueSave();
   if(records.length>500)records.shift();
   // Observe the next paint opportunity. A hidden tab, obscuring modal,
   // or a clock mismatch must not count toward the ten-second success rate.
   const eligible=()=>dayAt===day&&epoch===visibilityEpoch&&r.total==null&&!historical&&!document.hidden&&!document.querySelector('dialog[open]');
   if(!eligible())return;
   const decision=event?.decisionNode;
   const decisionVisible=()=>decision&&visible(decision)&&decision.textContent.includes(name)&&
     decision.textContent.includes('当日禁做');
   const enabled=()=>!!line||!!decision||$('largeAlerts').getAttribute('aria-pressed')!=='false';
   if(!observedOnly&&enabled()&&!(r.input>deadline)){
     pending.add(r);
     setTimeout(()=>{
       if(pending.delete(r)&&eligible()&&enabled()){r.missed=true;queueSave()}
     },Math.max(0,deadline+1-age))
   }
   const phase=$('phaseState');
   const matches=()=>!line&&!event?.c&&theme===name&&phase?.querySelector('b')?.textContent===kind&&
     phase.querySelector('time')?.textContent===time;
   let card,detail,chip,started=false;
   function watch(node,extra){
     if(!eligible())return;
     if(node){card=node;detail=extra}
     if(started&&node)requestAnimationFrame(()=>probe(false))
   }
   function probe(first){
     if(!eligible())return;
     started=true;
     let target,via;
     if(line&&visible(line)){target=line;via='即时'}
     else if(decisionVisible()){target=decision;via='即时'}
     else if(matches()&&visible(phase)){target=phase;via='题材'}
     else if(card&&visible(card)&&(!detail||visible(detail))){target=card;via='卡片'}
     else if(chip){target=chip;via='摘要'}
     else if(first&&enabled()&&event&&
       (line?active?.items.some(x=>x.node===line)&&!$('fastLine').hidden:
         event.type&&!event.recovering&&(signalStyle(kind).risk||!RiskWatch.discard(event)))){
       target=chip=compact(event,name,kind,time);via='摘要';
       if(chip&&!observedOnly)pendingChips.set(chip,()=>probe(false))
     }
     if(observedOnly||!target||!visible(target))return;
     requestAnimationFrame(()=>{
       if(!eligible())return;
       // A second quote packet can move the first line into overflow
       // between frames. Give it the same fallback as a single packet.
       if(target===line&&!visible(line)&&!chip)return probe(true);
       if(!visible(target)||target===decision&&!decisionVisible()||
          via==='题材'&&!matches()||via==='卡片'&&detail&&!visible(detail))return;
       const elapsed=age+Math.max(0,Math.ceil(performance.now()-start));
       if(chip)pendingChips.delete(chip);
       pending.delete(r);r.total=elapsed;r.via=via;r.missed=false;queueSave()
     })
   }
   // Attach before presentAlerts merges same-stock cards. A later real
   // mount can still supply a late paint time for an unverified notice.
   if(event&&!line)event[onMount]=watch;
   requestAnimationFrame(()=>probe(true))
 }
 function mounted(e,el){
   e[onMount]?.(el);
   if(e.burst)e.burst[onMount]?.(el,el.querySelector('.burstMetric'));
   if(e.drawdownEvent)e.drawdownEvent[onMount]?.(el,el.querySelector('.drawdownMetric'))
 }
 function sample(session,c,q,seal,tradeAt){
   if(historical||!members.has(c))return;
   const received=tradeAt??Date.now(),now=Model.clock();
   if(session.day!==now.day||!now.active)return;
   if(day!==session.day)reset(session.day);
   const member=members.get(c);
   if(member.rank&&!rankAt(member,q.time)&&!member.core&&!member.areas.includes(theme)&&
      !PlanMonitor.guarded.get(c))return;
   const prev=quotes.get(c);
   if(prev&&prev.time>q.time)return;
   const first=prev?.time===q.time&&prev.price===q.price?prev.received:received;
   const atFloor=Three.eq(q.price,q.down);
   const repeat=prev?.time===q.time&&prev.price===q.price&&prev.prev===q.prev;
   const next={...q,received:first,shock:repeat?prev.shock:null,floorSeen:prev?.floorSeen||Three.eq(q.low,q.down)||atFloor};
   quotes.set(c,next);
   // Joining a session with an old seal is not a newly timed touch.
   // A stale first snapshot must not swallow the next fresh observation.
   const firstFloor=atFloor&&(!prev||prev.awaitingFloor);
   if(firstFloor){
     const age=received+QuoteClock.shift()-midnight-Three.toSec(q.time)*1000;
     if(age<0||age>deadline){next.awaitingFloor=true;return}
   }
   const signal=detect(firstFloor?null:prev,q);
   if(!signal)return;
   if(signal.kind==='瞬时急杀')next.shock=signal;
   if(signal.kind==='跌停'&&seal&&seal>prev.time&&seal<q.time)
     return display(session,c,{...q,time:seal},{...signal,confirmedSeal:true},received);
   if(tradeAt&&!q.poolSeal){
     if(signal.kind==='跌停')signal.confirmedSeal=true;
     else signal.verified=true
   }
   return display(session,c,q,signal,received)
 }
 function recovered(session,c,time,to,proof){
   if(historical||day!==session.day||!members.has(c))return;
   CyclePanel.recover(session,c,time);
   const prior=quotes.get(c);
   if(!prior||time>=to||journal.some(e=>e.c===c&&e.time===time&&e.kind==='触跌停已撬'&&!e.observedOnly))return;
   const q=proof&&prior.time<time?{...prior,...proof}:prior;
   if(q.time!==to||!(q.price>q.down&&q.down>0))return;
   prior.floorSeen=true;
   // Only the event is backdated. Do not roll the live quote or its low
   // backwards, or replay the sound already delivered for this observation.
   const previous=journal.findIndex(e=>e.c===c&&e.time===to&&e.kind==='触跌停已撬'&&e.observedOnly);
   if(previous!==-1)journal.splice(previous,1);
   return display(session,c,{...q,time},{kind:'触跌停已撬',rank:4,verified:!proof?.snapshot,
     snapshot:!!proof?.snapshot,quiet:previous!==-1},proof?.received??Date.now())
 }
 function turn(session,c,from,to,price,prints,received,endPrice,owner){
   const known=quotes.get(c);
   if(historical||day!==session.day||!members.has(c)||!known)return;
   // For a complete trade page ahead of the frozen quote, show the
   // actual rebound without updating the live quote or its risk state.
   let latest=known;
   if(endPrice!=null){
     // The stale quote still owns the lookup, but a recovered tail
     // measures the fall only from its independently verified first trade.
     if(known.time!==(owner?.time??from)||!Three.eq(known.price,owner?.price??price)||
        owner&&owner.time>=from||from>=to||!(endPrice>0)||
        prints.at(-1)?.[0]!==to||!Three.eq(prints.at(-1)[1],endPrice))return;
     latest={...known,time:to,price:endPrice,received}
   }else if(known.time!==to)return;
   let prior={...latest,time:from,price},best;
   for(const [time,value] of prints){
     const q={...latest,time,price:value};
     const signal=detect(prior,q);
     if(value<latest.price&&signal&&signal.rank<4&&(!best||signal.rank>best.signal.rank))
       best={q,signal};
     prior=q
   }
   if(best)return display(session,c,best.q,{...best.signal,later:latest,verified:true},received)
 }
 function display(session,c,q,signal,received){
   const member=members.get(c),{name,core,areas}=member,rank=rankAt(member,q.time);
   const plan=PlanMonitor.guarded.get(c);
   if(!plan&&!core&&!areas.includes(theme)&&(!rank||signal.rank===1))return;
   const eventTime=Three.toSec(q.time),id=c+'/'+signal.kind;
   if(signal.rank<4&&eventTime-(last.get(id)??-Infinity)<30)return;
   last.set(id,eventTime);
   const source=plan?.planLabel|| (plan?'交易计划':core?'题材核心':rank?'情绪核心':theme);
   const size=signal.rate==null?Three.pct(q.price,q.prev):signal.rate;
   const locked=signal.rank===4&&typeof cycle!=='undefined'&&s===session?areas.filter(area=>{
     const g=(cycle||GuardPanel.monitorCycle)?.groups.get(area);
     return g?.monitors.some(r=>r.code===c)&&['range','fall'].includes(g.policy.stage)
   }):[];
   const reason=source+' · '+name+' '+(signal.span?signal.span+' 秒 ':'')+signal.kind+(q.poolSeal?' · 东财末封 ':signal.snapshot?' · 报价核实 · 现 ':q.backup?' · 备用快照 · 现 ':signal.confirmedSeal||signal.verified&&!signal.later?' · 成交核实 · 现 ':' ')+size.toFixed(2)+'%'+
     (signal.later?' · 补查 '+q.price.toFixed(2)+' → '+signal.later.time+' 报 '+signal.later.price.toFixed(2):'')+
     (signal.observedOnly?' · 首触时刻待核':'')+(locked.length?' · '+locked.join('、')+' 当日禁做':'');
   const age=received+QuoteClock.shift()-midnight-eventTime*1000;
   if(age<0)return;
   const label=age>5000?'迟到报价':'即时风险';
   const bar=$('fastLine');
   if(!active||received-active.at>=5000)active={at:received,items:[]};
   const weight=signal.rank*10+(plan?.planLabel?3:plan?2:core?1:0);
   const node=document.createElement('span');
   node.dataset.stock=c;node.dataset.kind=signal.kind;
   if(!active.items.some(x=>x.c===c&&x.weight>weight)){
     active.items=active.items.filter(x=>x.c!==c);
     active.items.unshift({c,weight,reason,time:q.time,label,node});
     active.items.sort((a,b)=>b.weight-a.weight);
   }
   const head=active.items[0],shown=active.items.slice(0,3);
   bar.replaceChildren(...shown.map((x,i)=>{
     const title=i===0?x.label+'　'+x.time+'　':x.label===head.label&&x.time===head.time?'':' '+x.label+' '+x.time+' ';
     x.node.textContent=(i?'　':'')+title+x.reason;
     return x.node
   }));
   bar.classList?.toggle('many',active.items.length>3);
   if(active.items.length>3)bar.append(' 等 '+active.items.length+' 只');
   bar.hidden=false;
   if(locked.includes(theme)&&reviewMode)CyclePanel.floor(theme,c,name,q.time,signal.observedOnly,signal.kind,received);
   clearTimeout(expires);
   expires=setTimeout(()=>{bar.hidden=true;active=null},12000);
   measure(q.time,signal.kind,name,received,node,signal.observedOnly,{kind:signal.kind,c,planLabel:plan?.planLabel||(plan?'交易计划':''),fast:true},!!(signal.confirmedSeal||signal.verified));
   // An off-chart ban is already visible on the urgent line. Credit
   // only an explicit, visible decision. The later card shares its id.
   if(locked.length&&!signal.observedOnly&&reviewMode&&seek==null&&age<=deadline){
     const notices=[];
     for(const area of locked){
       if(area===theme||cycle.state(area,max)?.lock||rendered.has([area,'','周期禁做',q.time].join('/')))continue;
       const stage=cycle.groups.get(area).policy.stage==='range'?'高位震荡':'退潮期';
       notices.push({type:'cycle',kind:'周期禁做',theme:area,name:area,time:q.time,focus:c,
         reason:stage+' · '+name+'触跌停，当日禁做，下一交易日重评',rule:'整组禁做',
         repairedAt:received,instantLock:true,decisionNode:node})
     }
     if(notices.length){announced(notices);presentAlerts(notices)}
   }
   // Price-limit and 5% transitions have their own full board notices.
   if(signal.rank===3||signal.rank===1||signal.observedOnly||signal.verified||signal.snapshot){
     const e={kind:signal.kind,c,name,j:3,time:q.time,theme:areas.includes(theme)?theme:areas[0],planLabel:plan?.planLabel||(plan?'交易计划':''),
       type:'watch',rate:signal.rate,span:signal.span,reason,source:reason,drop:signal.observedOnly||signal.verified&&!signal.later?null:-size,
       fast:true,hot:!!rank,rank,observedOnly:!!signal.observedOnly};
     journal.push(e);
     if(age<=deadline&&!signal.quiet)alertSound.notify([e]);
   }
   return true
 }
 function announced(events,evidence,flows,native){
   if(!day||day!==s.day||historical)return;
   for(const e of events){
     if(seek!=null&&!e.planLabel)continue;
     if(!['集体退潮','周期禁做','题材分歧','核心回落','水下修复','回流启动','强回流','题材启动','退潮加速','风险传导','核心跌停','首板集体炸板',
       '退潮预警','持仓回撤','核心急跌','跟跌扩散','快速下杀','题材退潮','集体负反馈','后排无板','炸板'].includes(e.kind))continue;
     const id=[e.theme,e.c,e.kind,e.time].join('/')+(e.planRank?'/'+e.planRank:'');
     if(rendered.has(id)){
       // A later full alert can supply a visible card if the first
       // phase banner was off screen. Do not time a second delivery.
       if(!e.instantLock&&earlyLocks.has(id)){
         e[onMount]=earlyLocks.get(id);earlyLocks.delete(id)
       }
       continue
     }
     rendered.add(id);
     // A plan's symbol is the recipient, not necessarily the evidence.
     // In a collective retreat the final same-time quote can be the
     // leader's backup, even if the held stock was quoted much earlier.
     // A relay names its leader, but a peer may be the last observation
     // that completes the spread. Ignore unrelated or later peer quotes.
     const joining=e.kind==='跟跌扩散'&&new Set(e.followers?.filter(f=>f.time===e.time).map(f=>f.code));
     const belongs=c=>e.triggerCode?c===e.triggerCode:e.c&&!e.groupRetreat?c===e.c||joining&&joining.has(c):
       members.get(c)?.areas.includes(e.theme)||e.hot&&members.get(c)?.rank;
     const phase=['强回流','回流启动','题材启动','水下修复','核心回落','题材分歧'].includes(e.kind);
     // A later batch can finish a group with an earlier exchange stamp.
     // Attribute only observations in the original decision, never the
     // newer price of a peer when revisiting a delayed signal.
     const rows=phase&&native?.groups.get(e.theme)?.[3],observed=rows?new Map():null;
     if(rows){
       const at=Three.toSec(e.time),i=Three.index(e.time,true);
       for(const r of rows){
         const q=Three.observedAt(r,i,at);
         if(q)observed.set(r.code,{time:Three.hms(q.last),price:q.price})
       }
     }
     const arrivals=[];
     for(const [c,q] of quotes){
       const used=observed?.get(c);
       if(observed?used?.time===q.time&&Three.eq(q.price,used.price):q.time===e.time&&belongs(c))
         arrivals.push(q.received)
     }
     // Receipt data only explains an already approved signal. It cannot
     // authorize a positive, promote an old fill or reset its deadline.
     const proof=evidence&&phase?
       evidence(e.time,e.kind,observed?observed.keys():[...members.keys()].filter(belongs),
         flows?.groups.get(e.theme)?.cores,observed):0;
     if(proof)arrivals.push(proof);
     if(e.repairedAt)arrivals.push(e.repairedAt);
     const received=arrivals.length?Math.max(...arrivals):null;
     measure(e.time,e.kind,e.c?e.name:e.theme||e.name,received,null,e.observedOnly,e,!!proof&&proof===received);
     if(e.instantLock&&e[onMount])earlyLocks.set(id,e[onMount])
   }
 }
 function stats(){
   if(!day||historical||day!==s?.day)return {rows:[],text:''};
   const valid=records.filter(r=>r.total!=null);
   const within=ms=>valid.filter(r=>r.total<=ms&&!(r.input>ms)).length;
   const within5=within(5000),within7=within(7000),within8=within(8000);
   const met=within(deadline);
   const unseenLate=records.filter(r=>!r.observedOnly&&r.input>deadline&&r.total==null).length;
   const missed=records.filter(r=>!r.observedOnly&&r.missed&&!(r.input>deadline)&&r.total==null).length;
   const count=valid.length+unseenLate+missed,missing=records.length-count;
   const totals=valid.map(r=>r.total).sort((a,b)=>a-b);
   const p95=totals[Math.ceil(totals.length*.95)-1]??null;
   const lateInput=valid.filter(r=>r.input>deadline).length+unseenLate;
   const latePaint=valid.filter(r=>r.total>deadline&&r.input!=null&&r.input<=deadline).length;
   const text=[count?deadline/1000+' 秒内 '+met+'/'+count:'',missing?'未测 '+missing:''].filter(Boolean).join(' · ');
   return {rows:records,met,within5,within7,within8,count,missing,p95,lateInput,latePaint,unseenLate,missed,text}
 }
 function shock(c){
   const q=quotes.get(c);
   if(q?.shock&&!historical&&day===s.day)return q
 }
 function clear(){suspend();active=null;quotes.clear();$('fastLine').hidden=true}
 return {deadline,configure,detect,sample,recovered,turn,stats,announced,mounted,pruneBurst,clear,shock,get events(){return !historical&&day===s.day?journal:[]}}
})();
