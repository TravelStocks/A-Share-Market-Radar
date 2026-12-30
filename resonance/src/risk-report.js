// Health follows the exchange timestamp, even while the chart is rewound.
// Historical reports are cursor-bounded and never write the live ledger.
const RiskReport=(()=>{
 let data=null,health=null,stale=new Set(),key='',tab='feed',saved=null;
 const waiting=new Map(),warned=new Set(),chimes=new Map();
 const gaps=new Map(),samples=[];
 let sampleDay='';
 // A risk with a missing next quote has no known trigger price. Time
 // its own warning from the last verified exchange second. Keep this
 // ledger in memory, separate from the confirmed signal counters.
 function timeGaps(rows){
   if(sampleDay!==s.day){sampleDay=s.day;samples.length=0;gaps.clear()}
   for(const [code,r] of gaps)if(!rows.some(x=>x.code===code&&x.time===r.time))gaps.delete(code);
   if(!rows.length||QuoteClock.calibrating())return;
   const active=()=>!historical&&!document.hidden&&!document.querySelector('dialog[open]');
   const now=performance.now(),todo=[];
   for(const x of rows){
     let r=gaps.get(x.code);
     if(!r){
       const age=QuoteClock.now()-Date.parse(s.day+'T'+x.time+'+08:00');
       if(!Number.isFinite(age)||age<5000)continue;
       r={time:x.time,name:x.name,code:x.code,start:now-age,total:null};
       gaps.set(x.code,r);samples.push(r);
       if(samples.length>200)samples.shift()
     }
     if(r.total==null&&!r.checking){r.checking=true;todo.push(r)}
   }
   if(!todo.length)return;
   function exposed(el){
     if(!el||el.checkVisibility&&!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))return false;
     const b=el.getBoundingClientRect(),overlay=$('spotlight')?.getBoundingClientRect();
     if(overlay&&b.left<overlay.right&&b.right>overlay.left&&b.top<overlay.bottom&&b.bottom>overlay.top)return false;
     if(!b.height||!b.width||b.top<0||b.left<0||b.bottom>innerHeight||b.right>innerWidth)return false;
     // Fractional text edges may hit adjacent whitespace in Chromium.
     // Probe inside the glyph area, including the middle of the name.
     return [b.top+3,b.bottom-3].every(y=>[b.left+3,b.left+b.width/2,b.right-3].every(x=>el.contains(document.elementFromPoint(x,y))))
   }
   function probe(list,second){
     const banner=$('quoteCaution'),front=active(),title=front&&exposed(banner.querySelector('b')),again=[];
     for(const r of list){
       r.checking=false;
       if(gaps.get(r.code)!==r||r.total!=null)continue;
       const el=title&&banner.querySelector('[data-gap="'+r.code+'"]');
       if(!el||el.dataset.at!==r.time||!exposed(el))continue;
       if(second)r.total=Math.ceil(performance.now()-r.start);
       else{r.checking=true;again.push(r)}
     }
     if(again.length)requestAnimationFrame(()=>probe(again,true))
   }
   requestAnimationFrame(()=>probe(todo,false))
 }
 const unique=rows=>[...new Map(rows.map(r=>[r.code,r])).values()];
 function update(input){
   data=input;
   if(!data){health=null;gaps.clear();$('feedAlert').hidden=$('quoteCaution').hidden=true;return}
   const {market,plans,flows}=input;
   const people=[...plans.values()];
   data.pools=[['持仓',people.filter(p=>p.planLabel)],['计划',people.filter(p=>!p.heldOnly)],
     ['核心',unique([...data.cycle.groups.values()].flatMap(g=>g.monitors))]];
   data.roster=unique([...data.pools.flatMap(x=>x[1]),...[...market.groups.values()].flatMap(g=>g[3])]);
   const session=s.day+'/'+!!historical;
   if(key!==session){key=session;stale.clear();waiting.clear();warned.clear();chimes.clear();saved=null}
   // Use the plan monitor's actual memberships, including secondary
   // themes. Never infer a position from a core's popularity or name.
   data.related=new Map();
   for(const p of unique([...data.pools[0][1],...data.pools[1][1]])){
     for(const area of data.risks.get(p.code)?.themes||[]){
       for(const r of data.cycle.groups.get(area)?.monitors||[]){
         if(r.code===p.code)continue;
         if(!data.related.has(r.code))data.related.set(r.code,new Map());
         data.related.get(r.code).set(p.code,p)
       }
     }
   }
 }
 function check(now,i){
   const {market,pools,cycle}=data;
   const live=!historical&&s.day===now.day&&now.active;
   const time=Three.hms(Math.min(Three.at(i),Three.toSec(market.latest)));
   const status=new Map(),lost=[];
   for(const r of data.roster){
     const line=s.lines[r.code],row=market.byCode.get(r.code);
     const observation=Guard.quote(live?now:null,s.day,line,live&&FastRisk.shock(r.code)),{age}=observation;
     if(age!==Infinity)waiting.delete(r.code);
     else if(!waiting.has(r.code))waiting.set(r.code,Date.now());
     const overdue=age!=null&&age>=5&&(age!==Infinity||Date.now()-waiting.get(r.code)>=5000);
     const delayed=age!=null&&age>=Guard.staleAfter&&
       (age!==Infinity||Date.now()-waiting.get(r.code)>=Guard.staleAfter*1000);
     const quoted=row?.p[i]>0&&(row.history&&row.bucket[i]>=(i>Three.mid?46800:34200)||row.quality[i]===2);
     const usable=age!=null?age<5&&line?.time&&!!row?.base:quoted;
     const why=age===Infinity?'等待本时段报价':delayed?'停更 '+age+' 秒':
       usable?'可核':age!=null?'延迟 '+age+' 秒':row?.p[i]>0?'缺秒级报价':'缺价';
     status.set(r.code,{...observation,name:r.name,code:r.code,usable,delayed,overdue,why})
   }
   const calibrating=live&&QuoteClock.calibrating();
   const buckets=pools.map(([label,list])=>{
     const rows=list.map(p=>status.get(p.code));
     for(const r of rows)if(r.delayed&&!calibrating&&!stale.has(r.code)){
       stale.add(r.code);lost.push({...r,label})
     }
     return {label,rows,good:rows.filter(r=>r.usable).length}
   });
   for(const c of stale)if(!status.get(c)?.delayed)stale.delete(c);
   if(lost.length){
     const first=lost[0],name=first.name+(lost.length>1?'等 '+lost.length+' 只':'');
     presentAlerts([{kind:'报价停更',time:now.time,name,planLabel:first.label+'监测',type:'guard',
       reason:first.why+' · 已有风险保留，点行情完整度核查'}])
   }
   const groups=[...cycle.groups].map(([title,g])=>{
     const a=g.states[i],known=g.rear.length&&g.yesterday;
     const board=a.outside?.length?'已触 '+(a.firsts.length+a.outside.length)+' 只 · 名单外 '+a.outside.length:!known?'无可核候选':a.firsts.length?'已触 '+a.firsts.length+' 只':
       a.absent?'未见首板':time<'09:45:00'?'09:45 核查':'首板待核';
     const pending=(!known||!a.ready&&!a.firsts.length)&&!a.outside?.length||a.quality.unknown.length>0;
     return {title,board,pending,detail:a.covered+'/'+g.rear.length+' 后排可核',
       missing:data.market.groups.get(title)[3].map(r=>status.get(r.code)).filter(r=>!r.usable)}
   });
   const important=unique(buckets.flatMap(b=>b.rows));
   const late=important.filter(r=>r.delayed),overdue=important.filter(r=>r.overdue);
   // Even a positive last print may be frozen as the rest of the group
   // sells off. Annotate the gap on this heartbeat only. A recovered
   // quote, stale peers or missing breadth must not latch a new risk.
   const waitingForPrice=live?overdue.filter(r=>!r.risk&&r.price>0):[];
   if(waitingForPrice.length)for(const [title,sets] of market.groups){
     const affected=waitingForPrice.filter(r=>!r.risk&&sets[3].some(x=>x.code===r.code));
     if(!affected.length)continue;
     const deep=Guard.peerPressure(sets[3],status,s.lines);
     if(deep)for(const r of affected){
       r.risk=title+' · 同组 '+deep.length+' 只深水';
       r.peers=deep
     }
   }
   const gapsAtRisk=overdue.filter(r=>r.risk).map(r=>{
     const p=data.plans.get(r.code),related=[...data.related.get(r.code)?.values()||[]];
     const label=p?.planLabel?p.heldOnly?'持仓':'持仓＋计划':p?'交易计划':'核心';
     const role=p?.planLabel?0:p?1:related.length?2:3;
     const link=related.map(x=>(x.planLabel?'持仓 ':'计划 ')+x.name);
     const detail=r.time+' 报 '+r.price.toFixed(2)+' 元 · '+r.risk+' · '+r.age+' 秒无新报价';
     // A healthy holding quote says nothing about a stalled leader.
     // Carry the evidence to every linked pin, including off-chart
     // themes. Rebuild on each heartbeat, without changing risk rank.
     for(const plan of related){
       const target=status.get(plan.code);
       if(target)(target.coreGaps??=[]).push({code:r.code,name:r.name,detail})
     }
     return {...r,label,role,link,detail}
   }).sort((a,b)=>a.role-b.role||Number(b.near)-Number(a.near)||b.age-a.age);
   // A data gap is never a floor event. Use the lower urgency sound
   // only once on a sustained gap. Do not restart on each 3 s poll.
   for(const code of warned)if(!status.get(code)?.overdue)warned.delete(code);
   let sound=false;
   for(const r of gapsAtRisk){
     if(r.age<6||calibrating||warned.has(r.code))continue;
     warned.add(r.code);
     if(!r.delayed&&Date.now()-(chimes.get(r.code)??-Infinity)>=60000){
       chimes.set(r.code,Date.now());sound=true
     }
   }
   if(sound&&!lost.length)alertSound.notify([{kind:'报价停更'}]);
   return {buckets,groups,time,gaps:[...status.values()].filter(r=>!r.usable).length,
     late,delayed:late.length,overdue,gapsAtRisk,status}
 }
 function report(){
   if(data.cached?.asof===health.time)return data.cached;
   const {market,flows,cycle,risks,log}=data;
   if(!data.events){
     const moves=[];
     for(const r of data.roster){
       const row=market.byCode.get(r.code);
       if(row)moves.push(...Velocity.scan(row,s.lines[r.code]||{},Three,market.end,market.latest).events)
     }
     const all=[...market.events,...moves,...flows.events,...cycle.events,...log,...[...risks.values()].flatMap(r=>r.events)];
     const members=new Set(data.roster.map(r=>r.code));
     data.events=all.filter(e=>signalStyle(e.kind).risk&&(!e.c||members.has(e.c)))
   }
   return data.cached=RiskStats.compile(market,data.events,{day:s.day,asof:health.time,missing:health.gaps})
 }
 const percent=v=>v==null?'—':v.toFixed(2)+'%';
 const ratio=(n,d)=>d?n+'/'+d:'—';
 const line=(label,val,alarm=false)=>'<div class="reportLine'+(alarm?' incomplete':'')+'"><span>'+esc(label)+'</span><b>'+esc(val)+'</b></div>';
 function feed(){
   const metrics=FastRisk.stats();
   const timer=x=>x==null?'未测':(x/1000).toFixed(x%10&&[5000,7000,8000,FastRisk.deadline].some(t=>Math.abs(x-t)<5)?3:2)+' 秒';
   const seen=samples.filter(r=>r.total!=null),late=seen.filter(r=>r.total>FastRisk.deadline);
   const pending=!historical&&samples.length?'<h3>待核提醒上屏 · 单独计时</h3>'+
     line(FastRisk.deadline/1000+' 秒内 '+(seen.length-late.length)+' 条','超时 '+late.length+' 条 · 未测 '+(samples.length-seen.length)+' 条',seen.length<samples.length||!!late.length)+
     '<p>从最后一笔有效报价算起，满 5 秒仍无新价才提示。连续两帧看到“风险待核”和股票名才计时。仅保留本页当日最近 200 条，不计入下方已确认信号。</p>'+
     samples.slice(-6).reverse().map(r=>line(r.time+'　'+r.name,timer(r.total),r.total==null||r.total>FastRisk.deadline)).join(''):'';
   const cover=historical?.source==='cloud'?'<h3>重点股 · 档案覆盖</h3>'+
     ['000158','002261','600410','002467'].map(c=>{
       const tape=!!historical.tape?.stocks[c]?.length;
       return line(STOCK_NAMES[c]+'　'+c,tape?'分笔':s.lines[c]?'仅分钟，无法确认秒级时点':'缺行情',!tape)
     }).join(''):'';
   const gap=health.gapsAtRisk.length?'<h3>高风险报价待核</h3>'+
     health.gapsAtRisk.map(r=>line(r.label+' · '+r.name,r.detail,true)+
        (r.peers?'<p>最近 3 秒有报价且跌幅达到 5% 的同组股　'+esc(r.peers.join('、'))+'</p>':'')+
       (r.link.length?'<p>关联'+esc(r.link.join('、'))+'</p>':'')).join('')+
       '<p>以上为最后一次可核实的报价，不推断当前封板或修复。原有风险继续保留。</p>':'';
   return cover+gap+pending+(historical?'':('<h3>信号上屏　'+(metrics.text||'等待实时信号')+'</h3>'+
     line('当前计时依据',QuoteClock.label())+
     '<p>官网用本站多次响应的时间核对电脑时钟，偏差明显时按较晚的时间估计延迟。核时不会修改系统时间，也不会按报价延迟倒推。未核对时按本机计时。</p>'+
     (metrics.count?line('5 秒内 '+metrics.within5+' 条','超过 5 秒至 7 秒 '+(metrics.within7-metrics.within5)+' 条')+
       line('超过 7 秒至 8 秒 '+(metrics.within8-metrics.within7)+' 条',
       '超过 8 秒至 10 秒 '+(metrics.met-metrics.within8)+' 条'):'')+
     '<p>从满足条件的行情时标算到页面连续两帧可见。提交显示后用浏览器计时，核时不会改写旧记录。到达超过 10 秒，或前台开启提醒且超过 10 秒仍未确认显示，计入超时。后台、弹窗遮挡等无法核实时单列未测。刷新后保留本标签页当日最近 500 条匿名耗时。风险待核不计为已确认。</p>'+
     (metrics.rows.some(r=>r.verified)?'<p>标有“分笔核实”的信号，到达用时包含等待成交明细的时间。上屏用时从行情触发时刻起算，含到达用时。</p>':'')+
     (metrics.rows.length?line('超过 10 秒 '+(metrics.count-metrics.met)+' 条 · 时标或上屏待核','未测 '+metrics.missing+' 条',metrics.met<metrics.count||metrics.missing>0):'')+
     (metrics.p95!=null?line('95% 的已测信号用时不超过',timer(metrics.p95),metrics.p95>FastRisk.deadline):'')+
     (metrics.unseenLate?line('到达已超时且上屏待核',metrics.unseenLate+' 条',true):'')+
     (metrics.missed?line('前台超过 10 秒未确认上屏',metrics.missed+' 条',true):'')+
     (metrics.count>metrics.met?line('已知延迟','到达已超时 '+metrics.lateInput+' · 上屏超时 '+metrics.latePaint+' · 到达待核 '+(metrics.count-metrics.met-metrics.lateInput-metrics.latePaint-metrics.missed),true):'')+
     metrics.rows.slice(-8).reverse().map(r=>line(r.time+' '+r.name+' · '+r.kind+(r.observedOnly?'（首触时刻待核）':
       '（'+(r.verified?'分笔核实 · ':'')+'到达 '+timer(r.input)+'）'),r.missed?'未确认上屏':timer(r.total)+(r.via?' · '+r.via:''),r.total>FastRisk.deadline||r.total==null)).join('')))+
     '<p>个股报价满 5 秒未更新即提示待核，暂停过期的走强提示。满 15 秒单独提醒停更。午休和非交易时段不报停更。</p>'+
     health.buckets.map(({label,rows,good})=>'<h3>'+label+'　'+(rows.length?good+' / '+rows.length+' 可核':'暂无标的')+'</h3>'+
       rows.map(r=>line(r.name+'　'+r.code,r.why,!r.usable)).join('')).join('')+
     '<h3>后排首板核查</h3><p>核对日内最高价用于判断是否触板。下方另列当前缺秒级报价的组内股票，含核心。</p>'+
     health.groups.map(g=>line(g.title+' · '+g.detail,g.board,g.pending)+
       (g.missing.length?'<p class="incomplete">秒级待核　'+esc(g.missing.map(r=>r.name).join('、'))+'</p>':'')).join('')+
     '<p>已确认的风险在缺数时保留。分钟收盘价和图表延长线不能替代秒级数据。</p>'
 }
 function summary(r){
   const lead=r.lead,fake=r.fake;
   return '<h3>'+r.total+' 条负面信号　·　去重后 '+r.unique+' 条</h3>'+
     (r.latency?line((r.latency.deadline||5000)/1000+' 秒内上屏 / 可判定 · 未测 '+r.latency.missing+' 条',
       r.latency.met+'/'+r.latency.count,r.latency.count>r.latency.met):'')+
     (r.latency?.within7!=null?line('超过 7 秒至 8 秒上屏',((r.latency.within8??r.latency.met)-r.latency.within7)+' 条'):'')+
     (r.latency?.within8!=null?line('超过 8 秒至 10 秒上屏',(r.latency.met-r.latency.within8)+' 条'):'')+
     (r.latency?.within5!=null?line('其中 5 秒内上屏',r.latency.within5+' 条'):'')+
     '<div class="reportGrid"><span>预警后</span><span>可核</span><span>平均回撤</span><span>最深回撤</span>'+
     r.windows.map(w=>'<b>'+w.minutes+' 分钟</b><span>'+w.n+' 条</span><b>'+percent(w.avg)+'</b><b>'+percent(w.worst)+'</b>').join('')+'</div>'+
     line('急杀后再跌 ≥1%　命中 / 可核',ratio(lead.hits,lead.n))+
     line('急杀预警平均提前量',lead.avg==null?'—':lead.avg.toFixed(1)+' 秒')+
     line('疑似假修复后再跌 ≥1%',ratio(fake.hits,fake.n))+
     line('60 秒内重复',r.duplicates+' 条')+
     (r.repeatKinds.length?'<p>'+esc(r.repeatKinds.map(v=>v.kind+' '+v.count).join('　'))+'</p>':'')+
     '<p>5 分钟窗口中，缺报价 '+r.missing+' 条，待满时 '+r.pending+' 条，交易时段不足 '+r.short+' 条。另有 '+r.unpriced+' 条未指定个股。截点缺秒级报价 '+r.gaps+' 只。</p>'
 }
 function stats(){
   const r=report();
   const label={missing:'缺数',pending:'待满时',short:'时段不足',unpriced:'无个股',duplicate:'重复'};
   return summary(r)+'<p>复盘组及关联持仓、计划的负面信号，按数据重算。同股同类 60 秒内只计首条。回撤为窗口内从高点到随后低点的最大跌幅。再跌按预警价起算，限随后 5 分钟，平均用时只统计命中样本。</p>'+
     '<h3>信号明细　·　5 分钟最大回撤</h3>'+
     (r.rows.slice().reverse().map(x=>line(x.time+'　'+(x.name||x.theme)+' · '+x.kind,
       label[x.windows[2].status]||percent(x.windows[2].drawdown))).join('')||'<p>当前时点尚无负面记录。</p>')
 }
 function render(){
   if(!health)return;
   const history=tab==='history';
   $('reportDate').textContent=history?'本机汇总 · 最近 60 个交易日':
     s.day+'　'+health.time+(historical?'　档案回放 · 复盘名单 '+Watch.day:seek!=null?'　风控跟随最新行情':'　最新可用行情');
   $('phaseFilters').hidden=tab!=='phases';
   if(tab==='phases'){PhasePanel.draw(data,health.time);return}
   const list=history?RiskStats.history():[];
   set('reportContent',history?'<p>当日收盘数据到达时，本页在浏览器保存汇总。回放不写入，个股明细不上传。</p>'+
     (saved===false?'<p class="incomplete">本机存储不可用，本次未保存。</p>':'')+
     (list.map(r=>'<details><summary>'+esc(r.day)+'　'+r.unique+' 条 · 5 分钟可核 '+r.windows[2].n+' 条</summary>'+summary(r)+'</details>').join('')||'<p>还没有收盘记录。</p>'):tab==='feed'?feed():stats())
 }
 function caution(rows){
   const first=rows[0],focus=reviewMode&&data.cycle.groups.get(theme)?.monitors;
   const selected=focus&&rows.find(r=>focus.some(x=>x.code===r.code));
   const details=selected&&selected!==first?[first,selected]:[first];
   const tag=(r,brief)=>'<strong data-gap="'+esc(r.code)+'" data-at="'+esc(r.time)+'" title="'+esc(r.detail)+'">'+
     esc(brief?r.name:r.label+' · '+r.name)+'</strong>';
   const note=r=>esc(r.detail)+(r.link.length?'　关联'+esc(r.link[0])+(r.link.length>1?'等 '+r.link.length+' 只':''):'');
   const count=rows.length>1?'共 '+rows.length+' 只':'';
   if(rows.length<4)return '<b>风险待核</b>'+rows.map(r=>!details.includes(r)?tag(r):'<span>'+tag(r)+'　'+note(r)+'</span>').join('')+
      '<em>'+(count?count+' · ':'')+'核查 ↗</em>';
   // Names first. A long quote or a link to a plan must never push the
   // following names behind the fold on a small screen.
   const groups=new Map();
   for(const r of rows){
     if(!groups.has(r.label))groups.set(r.label,[]);
     groups.get(r.label).push(tag(r,true))
   }
   const names=[...groups].map(([role,tags])=>'<span class="gapGroup"><span class="gapRole">'+
      esc(role==='交易计划'?'计划':role)+'</span>'+tags.join('')+'</span>').join('');
   const oldest=Math.max(...rows.map(r=>r.age));
   return '<b>风险待核</b><span>'+count+' · 最久 '+oldest+' 秒无新报价</span><em>核查 ↗</em>'+
     '<span class="gapNames">'+names+'</span><span class="gapDetails">'+
     details.map(r=>'<span>'+esc(r.name)+'　'+note(r)+'</span>').join('')+'</span>'
 }
 function draw(now){
   $('riskTools').hidden=!data;
   if(!data)return;
   const i=historical&&top<max?Three.index(times[top]):data.market.end;
   health=check(now,i);
   const banner=$('feedAlert'),gap=$('quoteCaution'),atRisk=health.gapsAtRisk,first=atRisk[0];
   gap.hidden=!first;
   if(first)set('quoteCaution',caution(atRisk));
   if(historical)gaps.clear();else timeGaps(atRisk);
   const describe=(title,list)=>list.length?title+' · '+list.slice(0,2).map(r=>r.name).join('、')+
     (list.length>2?'等 '+list.length+' 只':''):'';
   banner.hidden=!health.overdue.length;
   if(!banner.hidden)banner.textContent=[describe('报价停更',health.late),
     describe('5 秒无新报价',health.overdue.filter(r=>!r.delayed))].filter(Boolean).join('　')+'　待核 ↗';
   const el=$('feedStatus'),pending=health.groups.filter(g=>g.pending).length;
   el.classList.toggle('incomplete',!!(health.gaps||pending));
   const metrics=FastRisk.stats();
   set('feedStatus','<b>行情完整度</b>'+health.buckets.map(b=>'<span>'+b.label+' '+ratio(b.good,b.rows.length)+'</span>').join('')+
     (health.delayed?'<strong>停更 '+health.delayed+' 只</strong>':health.gaps?'<strong>秒级待核 '+health.gaps+' 只</strong>':'')+
     (pending?'<span>首板待核 '+pending+' 组</span>':'')+
     (metrics.text?'<span>'+metrics.text+'</span>':'')+
     (!historical&&QuoteClock.shift()?'<span>'+QuoteClock.label()+'</span>':''));
   const {met,count,missing,within5,within7,within8}=metrics,signature=[met,count,missing,within5,within7,within8].join('/');
   if(!historical&&s.day===now.day&&now.hm>='15:00'&&health.time>='15:00:00'&&
       s.day>Watch.day&&data.stored!==signature){
     data.stored=signature;
     saved=RiskStats.save({...report(),latency:count||missing?{met,count,missing,within5,within7,within8,deadline:FastRisk.deadline}:null})
   }
   if($('riskReport').open&&tab!=='history')render();
   return health.status
 }
 function open(section){
   if(section==='phases'&&tab!==section)PhasePanel.start();
   tab=section;
   for(const b of $('reportTabs').children)b.setAttribute('aria-pressed',b.dataset.report===tab);
   render();
   if(!$('riskReport').open)$('riskReport').showModal();
   $('reportBody').scrollTop=0
 }
 function init(){
   PhasePanel.init(render);
   $('coverage').onclick=$('feedStatus').onclick=$('feedAlert').onclick=$('quoteCaution').onclick=()=>open('feed');
   $('reportOpen').onclick=()=>open('stats');
   $('closeReport').onclick=()=>$('riskReport').close();
   for(const b of $('reportTabs').children)b.onclick=()=>open(b.dataset.report)
 }
 // The price grid can stop advancing when the entire provider stalls.
 // Use the independent heartbeat and keep confirmed negative events intact.
 function expired(title,full=false){
   if(!data||!health||historical||seek!=null)return [];
   const g=data.cycle.groups.get(title);
   if(!g)return [];
   const list=full?data.market.groups.get(title)[3]:g.monitors;
   return list.filter(r=>{
     const x=health.status.get(r.code);
     return x?.overdue||x?.age===Infinity
   })
 }
 return {update,draw,init,expired,get status(){return data&&health?.status}}
})();
