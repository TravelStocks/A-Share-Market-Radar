// The published ladder and private per-theme edits have different lifetimes.
// Keep exclusions even when a stock is missing from the next day's publication.
const Watch = (()=>{
 const cacheKey='theme-radar.review.v1',editKey='theme-radar.edits.v1';
 const key=s=>s.replace(/\s+/g,'').toUpperCase();
 function read(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}}
 function write(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
 const cached=read(cacheKey);
 const localDay=new Date(Date.now()+28800000).toISOString().slice(0,10);
 const fallback=Object.values(REVIEW_HISTORY).reduce((best,next)=>
   next.day>best.day&&next.day<localDay&&ReviewSource.valid(next)?next:best,REVIEW_SEED);
 let source=ReviewSource.valid(cached)&&(cached.day>fallback.day||cached.day===fallback.day&&cached.plans)?cached:fallback;
 // Keep the full publication and personal edits intact. Filter before compiling
 // the review universe so hidden stocks cannot affect breadth, events or exports.
 const eligible=r=>!/^(30|68)/.test(r.code);
 function align(rows){
   const titles=source.groups.slice(0,4).map(g=>g.title);
   return rows.filter(eligible).map(p=>{
     let theme=BoardScope.resolve(p.theme,titles);
     // Accept a review's alternate security label only with a unique stock
     // match. This does not broaden matching for outside first-board names.
     if(!titles.includes(theme)&&/^(AI安全|数字安全|网络安全|网安|数字经济)$/i.test(theme)){
       const listed=source.groups.slice(0,4).filter(g=>g.stocks.some(r=>r.code===p.code));
       if(listed.length===1&&/量子|网安|网络安全|数字经济|数字安全|AI安全/i.test(listed[0].title))theme=listed[0].title
     }
     return theme===p.theme?p:{...p,theme,sourceTheme:p.theme}
   })
 }
 const plans=()=>align(ReviewSource.plans(source,STOCK_NAMES));
 const holdings=()=>align(ReviewSource.holdings(source,STOCK_NAMES));
 let liveSource=source,archiveDay='',archiveTicket=0,editsKey=editKey;
 const edits=new Map();
 function loadEdits(k){
 editsKey=k;edits.clear();
 for(const e of [].concat(read(k)||[])){
   if(typeof e?.id!=='string'||!Array.isArray(e.add)||!Array.isArray(e.hide))continue;
   const add=e.add.filter(r=>typeof r?.name==='string'&&typeof r.code==='string'&&/^\d{6}$/.test(r.code));
   const core=Object.fromEntries(Object.entries(e.core||{}).filter(([code,b])=>/^\d{6}$/.test(code)&&[true,false,'lead','catch','front','capacity','middle','rear'].includes(b)));
   edits.set(e.id,{id:e.id,add,hide:e.hide.filter(c=>/^\d{6}$/.test(c)),core})
 }
 }
 loadEdits(editKey);
 // Preserve the complete publication for later dates and user edits. Only
 // the first four ladders are subscribed. A direct replay link may also
 // select one named basket outside that list, never all remaining baskets.
 let focusCode=new URL(location.href).searchParams.get('focus')||'';
 function published(){
   const names=source.groups.slice(0,4),titles=new Set(names.map(g=>g.title));
   const ordered=Discipline.roster(names,STOCK_NAMES);
   const shown=ordered.filter(g=>titles.has(g.title));
   if(!shown.length)return ordered;
   if(focusCode){
     const all=Discipline.roster(source.groups,STOCK_NAMES);
     const has=r=>r.code===focusCode;
     const match=all.find(g=>g.stocks.some(r=>r.priority&&has(r)))||all.find(g=>g.stocks.some(has));
     if(match&&!titles.has(match.title))shown.push({...match,special:true})
   }
   return shown
 }
 const original=title=>published().find(g=>g.title===title).stocks.filter(eligible);
 const changes=title=>edits.get(key(title))||{id:key(title),add:[],hide:[],core:{}};
 const manual={lead:'总龙',catch:'补涨龙',front:'前排',capacity:'容量',middle:'中位',rear:'后排',true:'核心',false:'跟随'};
 const stages={rise:'主升期',range:'高位震荡',shock:'强制退潮',fall:'退潮期',start:'启动期',split:'分歧期',back:'回流期',repair:'修复期'};
 function originalStage(title){
   return source.groups.find(g=>g.title===title)?.stage||''
 }
 function stage(title){
   const choice=Discipline.get(s.day,title,!!historical),own=choice.stage;
   const climax=Rhythm.climax(choice,originalStage(title),source.day,s.day,s.prevDay);
   const label=stages[own]||originalStage(title);
   return {label:label||'阶段待核',from:stages[own]?'手动标注':label?'复盘标注':'未标注',manual:!!stages[own],climax}
 }
 // Only explicit cycle stages can trigger a day lock. Descriptions such
 // as "分歧中修复" and "退潮后回流" remain labels, never inferred locks.
 function policy(title,day,prevDay){
   if(!source.day||source.day!==prevDay||source.day>=day)return '';
   const name=originalStage(title).replace(/^高位震荡[，,]内部轮动$/,'高位震荡');
   return ({'主升':'rise','主升期':'rise','高位震荡':'range','高位震荡期':'range','退潮':'fall','退潮期':'fall','主升期 · 外力强制退潮':'shock'})[name]||''
 }
 function position(r){
   if(!r)return '';
   const v=r.position||r.role||'';
   return v&&v.length<=12&&!/^(?:待填|待定|未填|—|-)$/.test(v)?v:''
 }
 function classify(r,setting,plan){
   if(Object.hasOwn(manual,setting))return manual[setting];
   const role=r.role||'';
   if(/^(?:龙头|前排|容量|中军|核心|中位|后排|旧龙|总龙|补涨龙|情绪|跟随|弹性|趋势|助攻|高位|人气)$/.test(role))return role;
   if(/前轮|旧龙|旧核心|昔日/.test(role))return '旧核心';
   if(/非核心|后排/.test(role))return '后排';
   if(/补涨龙/.test(role))return '补涨龙';
   if(/总龙/.test(role))return '总龙';
   if(/龙头|领涨|空间龙/.test(role))return '龙头';
   if(/容量/.test(role))return /核心/.test(role)?'容量核心':'容量';
   if(/中军|核心|前排|中位|助攻/.test(role))return role.match(/中军|核心|前排|中位|助攻/)[0];
   if(role==='重点跟踪'&&r.priority)return r.priority==='leader'?'重点核心':'重点风控';
   if(role&&role.length<=6&&!/手动添加|待填|未填/.test(role))return role;
   return position(plan)||'待标注'
 }
 function members(title,list=plans()){
   const {add,hide,core}=changes(title);
   const rows=new Map(original(title).map(r=>[r.code,r]));
   for(const r of add)if(!rows.has(r.code))rows.set(r.code,{code:r.code,name:r.name,role:'手动添加'});
   return [...rows.values()].filter(r=>eligible(r)&&!hide.includes(r.code)).map(r=>{
     const setting=core[r.code];
     const plan=list.find(p=>p.code===r.code&&(!p.theme||key(p.theme)===key(title)));
     const rankLabel=classify(r,setting,plan);
     const planNote=position(plan);
     const detail=[setting!=null?'手动 · '+rankLabel:'',planNote?'计划 · '+planNote:'',plan?.sourceTheme&&'原题材 · '+plan.sourceTheme,r.role&&'梯队 · '+r.role,r.position].filter(Boolean).join('　');
     const monitor=setting==='capacity'?undefined:typeof setting==='string'?!['middle','rear'].includes(setting):setting;
     return {...r,rankLabel,planNote,detail,setting,core:monitor,positionRole:['lead','catch'].includes(setting)?setting:null,
       priority:monitor===false?null:r.priority}
   })
 }
 function groups(){
   const list=plans();
   return published().map(({title,special})=>({title,special,stocks:members(title,list)}))
 }
 function planRole(p){
   const baskets=watchGroups||[];
   const row=(baskets.find(g=>g.title===p.theme)||baskets.find(g=>g.stocks.some(r=>r.code===p.code)))?.stocks.find(r=>r.code===p.code);
   return position(p)||(row?.setting!=null?manual[row.setting]:row?.rankLabel)||'待标注'
 }
 function edit(title,action,stock){
   const e=changes(title);
   if(action==='reset')edits.delete(e.id);
   else if(action==='core'){
     if(['lead','catch'].includes(stock.core))for(const c of Object.keys(e.core))if(e.core[c]===stock.core)delete e.core[c];
     if(stock.core==null)delete e.core[stock.code];else e.core[stock.code]=stock.core;
     if(e.add.length||e.hide.length||Object.keys(e.core).length)edits.set(e.id,e);else edits.delete(e.id)
   }else{
     const c=stock.code,fromSource=original(title).some(r=>r.code===c);
     e.add=e.add.filter(r=>r.code!==c);
     e.hide=e.hide.filter(code=>code!==c);
     if(action==='remove'){e.hide.push(c);delete e.core[c]}
     if(action==='add'&&!fromSource)e.add.push({code:c,name:stock.name});
     if(e.add.length||e.hide.length||Object.keys(e.core).length)edits.set(e.id,e);else edits.delete(e.id)
   }
   return write(editsKey,[...edits.values()])
 }
 let busy=false,checked=0,failures=0,retry;
 function scheduleSync(wait){
   clearTimeout(retry);
   checked=Date.now()+wait;
   retry=setTimeout(()=>{if(!document.hidden)sync()},wait+1)
 }
 function status(text,detail=''){
   $('reviewLink').href=$('mobileReview').href=source.url;
   const date=source.day.slice(5).replace('-','/');
   $('reviewLink').innerHTML=date+' 复盘 '+icon('link',13);
   $('mobileReview').textContent=date+' 复盘'+(text==='同步失败'?' · 缓存':'');
   $('reviewLink').title=$('mobileReview').title=source.day+' 地利与题材 · 查看题材梯队';
   const btn=$('syncReview');
   btn.disabled=busy||!!archiveDay;btn.querySelector('span').textContent=text;
   btn.classList.toggle('failed',text==='同步失败');
   btn.title=detail||'重新同步最新复盘'
 }
 function useArchive(record){
   const ticket=++archiveTicket;
   focusCode=record?.focus||'';
   const day=record?.session?.prevDay;
   archiveDay=record?.session.day||'';
   loadEdits(archiveDay?editKey+'.archive.'+archiveDay:editKey);
   source=liveSource;
   if(!record){status(busy?'同步中':'最新名单');return}
   const prior=[liveSource,REVIEW_SEED,REVIEW_HISTORY[day]].find(r=>r?.day===day&&ReviewSource.valid(r));
   const saved=record.session.review;
   const fixed=saved?.day===day&&day<archiveDay&&ReviewSource.valid(saved)?saved:null;
   const show=r=>{
     // Supplement an exact-day public ladder with same-day plans only. Never
     // score an older archive with a newer day's themes while fetching it.
     source=fixed?{...r,day,url:fixed.url,groups:fixed.groups.map(g=>{
       const same=r?.groups.find(x=>x.title===g.title);
       if(!same)return g;
       return {...g,stage:g.stage||same.stage,stocks:g.stocks.map(x=>{
         const old=same.stocks.find(y=>y.code===x.code);
         return old?{...x,position:x.position||old.position,stage:x.stage||old.stage}:x
       })}
     })}:
       r||{day:day||'',groups:[],url:'https://travelstocks.github.io/daily-trading-review/'};
     const label=r||fixed?'前日复盘':'名单待核';
     const detail=label+' '+source.day+(r||fixed?'':'，只显示固定观察组');
     status(label,detail);
     record.summary=record.summaryBase+' · '+detail
   };
   record.summaryBase=record.summary;
   show(prior);
   if(!prior&&day&&day<archiveDay){
     ReviewSource.latest(day).then(r=>{
       if(ticket!==archiveTicket||r.day!==day||$('watchEditor').open)return;
       show(r);$('archiveSummary').textContent=record.summary;
       updateWatch();rebuild(record.session)
     }).catch(()=>{})
   }
 }
 async function sync(force=false){
   if(archiveDay||$('observeDialog').open)return;
   if(!reviewMode&&(historical||!Model.clock().active)||busy||$('watchEditor').open||!force&&Date.now()<checked)return;
   clearTimeout(retry);
   busy=true;checked=0;status('同步中');
   try{
     const next=await ReviewSource.latest();
     if(archiveDay){busy=false;checked=0;return}
     if(next.day<source.day)throw Error('复盘目录尚未更新');
     if($('watchEditor').open||$('observeDialog').open){
       checked=0;busy=false;status('等待同步');return
     }
     const changed=JSON.stringify(next)!==JSON.stringify(source);
     source=liveSource=next;
     const saved=(!changed&&read(cacheKey)?.day===next.day)||write(cacheKey,next);
     failures=0;scheduleSync(900000);
     busy=false;status(saved?'已同步':'仅本次',saved?'重新同步最新复盘':'浏览器未保存，下次打开将重新读取');
     if(changed){
       if(reviewMode&&!published().some(g=>g.title===theme))theme=next.groups[0].title;
       updateWatch();if(s)rebuild(s);
       if(reviewMode)toast('已同步 '+next.day+' 复盘 · '+Math.min(4,next.groups.length)+' 个题材')
     }
   }catch(err){
     busy=false;if(archiveDay){checked=0;return}
     const delay=Math.min(300,15*2**Math.min(failures++,5));
     scheduleSync(delay*1000);
     status('同步失败',err.message+'，'+delay+' 秒后自动重试，可点击立即重试。当前名单来自 '+source.day);
     if(force)toast('同步失败，保留 '+source.day+' 复盘名单')
   }
 }
 // Build the same coverage-gated mean as the chart, once per roster
 // snapshot. Only send values through the cursor to the tiny plot.
 const averages=new WeakMap();
 function mini(rows){
   if(!rows.length)return '';
   let curve=averages.get(rows);
   if(!curve){
     const avg=[],n=[];
     for(let i=0;i<=max;i++){
       let sum=0,count=0;
       for(const r of rows)if(r.first<=i&&num(r.v[i])){sum+=r.v[i];count++}
       avg.push(count?sum/count:null);n.push(count)
     }
     curve=themeCurve({avg,n},rows);
     averages.set(rows,curve)
   }
   const color=curve[top]>0?'var(--red)':curve[top]<0?'var(--green)':'var(--muted)';
   return '<span class="themeMini" aria-hidden="true">'+miniature(curve,rows,color)+'</span>'
 }
 function railRows(q){
   const rows=[],quick=[],codes=new Set();
   let shown=0,special='';
   for(const [title,sets] of compiled.groups){
     const stocks=sets[3],match=q&&stocks.find(r=>(r.name+r.code).toLowerCase().includes(q));
     if(watchGroups.find(g=>g.title===title)?.special){
       special='<button class="directFocus" data-theme="'+esc(title)+'" aria-pressed="'+(theme===title)+'">指定回看 · '+esc(title)+'</button>';
       continue
     }
     shown++;
     stocks.forEach(r=>codes.add(r.code));
     const {avg,n,same:{a,b,c},flag}=timeline.breadth(stocks,top,max);
     const selected=theme===title;
     const attrs='data-theme="'+esc(title)+'" aria-pressed="'+selected+'"';
     const period=stage(title),closeBadge=RhythmPanel.badge(title);
     const value='<b class="num '+sign(avg)+'">'+pct(avg)+'</b>';
     quick.push('<button data-quick="'+esc(title)+'" aria-pressed="'+selected+'"><span>'+esc(title)+'</span>'+value+'</button>');
     if(q&&!title.toLowerCase().includes(q)&&!match&&!BoardScope.search(title,q))continue;
     const relay=flows.state(title,top);
     const state=cycle.state(title,top);
     const pressure=RiskWatch.forChart(title,top);
     const phase=RiskWatch.phase(title,top);
     const paused=RiskReport.expired(title).length>0;
     const warning=state.level===2?'退潮 · 禁做':state.retreat?'集体退潮':state.level?'仓位＜2成':
       state.quality.warning||state.quality.allBroken?state.label:pressure[0]?.kind||phase?.kind||
       (paused&&(!relay||relay.lead.dir>0)?'行情待核':state.deepWatch?'重点股深水':state.returning?'回流观察':'');
     const pulse=relay?(relay.spread?(relay.lead.dir<0?'跟跌':'跟涨')+relay.followers.length+' 只':relay.lead.kind):'';
     const caption=match?match.name:pulse||flag||(c?'可比 '+c+'/'+stocks.length:n?'等待可比样本':'暂无报价');
     rows.push('<button class="theme ladderRow '+(selected?'active':'')+'" '+attrs+' title="'+esc(title)+' · '+n+'/'+stocks.length+' 只有报价">'+
       '<span><i class="themeIndex">'+String(shown).padStart(2,'0')+'</i><strong'+(title.length>7?' class="longName"':'')+'>'+esc(title)+'</strong>'+value+'</span>'+
       '<span class="ladderPhase"><em>'+esc(period.label)+'</em>'+(period.climax?'<small class="noChase">不接力</small>':closeBadge?'':'<small>'+stocks.length+' 只</small>')+closeBadge+mini(stocks)+'</span>'+
       '<span class="ratio"><i style="width:'+(c?100*a/c:0)+'%"></i><i style="width:'+(c?100*b/c:0)+'%"></i></span>'+
       '<span class="ladderDetail"><span class="pos">'+a+' 涨</span><span class="neg">'+b+' 跌</span><span class="'+(warning?'cycleMark c'+(state.level||(signalStyle(warning).risk||phase?.recovering?1:0)):match?'':pulse?'pulsing '+sign(relay.lead.dir):flag?sign(a-b):'')+'">'+esc(warning||caption)+'</span></span></button>')
   }
   set('quickThemes',quick.join(''));set('market','');set('specialFocus',special);
   set('themes',rows.join('')||'<div class="empty">暂无匹配题材</div>');
   $('numTheme').textContent=shown+' 个题材 · 去重 '+codes.size+' 只'
 }
 function stockCatalog(){
   const catalog=new Map(Object.entries(STOCK_NAMES));
   for(const r of [...BUNDLED.up,...BUNDLED.down,...BUNDLED.yest,...s.up,...s.down,...s.yest,
     ...source.groups.flatMap(g=>g.stocks),...groups().flatMap(g=>g.stocks)])catalog.set(r.code,r.name);
   return catalog
 }
 async function lookup(catalog,query,checking){
   const q=key(query);
   if(!q)return [];
   const list=[...catalog].filter(([c,name])=>c.includes(q)||key(name).includes(q))
     .map(([code,name])=>({code,name})).sort((a,b)=>Number(b.code===q||key(b.name)===q)-Number(a.code===q||key(a.name)===q)).slice(0,16);
   if(!list.length&&/^(?:00[0-3]|30[0-2]|60[0135]|68[89]|92\d|[48]\d\d)\d{3}$/.test(q)){
     checking();
     const quote=await Feeds.quotes([q],s.day).catch(()=>null);
     if(quote?.[q]?.name)list.push({code:q,name:quote[q].name})
   }
   return list
 }
 function init(){
   const dialog=$('watchEditor'),input=$('stockQuery');
   let catalog,results=[],ticket=0;
   function coreSetting(r){
     const auto=Relay.isCore({...r,core:undefined},PlanMonitor.current);
     return '<select data-core="'+r.code+'" aria-label="'+esc(r.name)+'核心设置" class="'+(r.core??auto?'isCore':'')+'">'+
       '<option value="">自动 · '+(auto?'核心':'跟随')+'</option><option value="yes" '+(r.setting===true?'selected':'')+'>设为核心</option>'+
       '<option value="lead" '+(r.positionRole==='lead'?'selected':'')+'>总龙</option><option value="catch" '+(r.positionRole==='catch'?'selected':'')+'>补涨龙</option>'+
        ['front','capacity','middle','rear'].map(k=>'<option value="'+k+'" '+(r.setting===k?'selected':'')+'>'+manual[k]+'</option>').join('')+
       '<option value="no" '+(r.setting===false?'selected':'')+'>仅作跟随</option></select>'
   }
   const row=(r,action,label,note)=>'<div class="watchStock"><strong>'+esc(r.name)+'</strong><span class="num">'+r.code+'</span><small>'+esc(note)+'</small>'+(action==='remove'?coreSetting(r):'')+'<button data-edit="'+action+'" data-stock="'+r.code+'" aria-label="'+label+esc(r.name)+'" '+(!action?'disabled':'')+'>'+label+'</button></div>';
   function draw(){
     const stocks=members(theme),removed=original(theme).filter(r=>!stocks.some(x=>x.code===r.code));
     $('watchTitle').textContent=theme+' · 管理个股';
     $('editCount').textContent='当前 '+stocks.length+' 只 · 已排除 20cm';
     $('resetStocks').disabled=!edits.has(key(theme));
     set('editStocks',stocks.map(r=>row(r,'remove','移除',r.rankLabel+(r.planNote&&r.planNote!==r.rankLabel?' · '+r.planNote:''))).join('')||'<div class="empty">暂无个股，可搜索添加或恢复复盘名单</div>');
     set('editRemoved',removed.length?'<h3>已从本题材移除</h3>'+removed.map(r=>row(r,'add','加回',r.role)).join(''):'')
   }
   async function search(){
     const q=key(input.value),id=++ticket;
     results=[];set('stockResults','');
     if(!q)return;
     results=await lookup(catalog,q,()=>set('stockResults','<p>正在核对代码…</p>'));
     if(id!==ticket)return;
     if(results.length&&!results.some(eligible)||/^(30|68)\d{4}$/.test(q)){
       results=[];set('stockResults','<p>复盘题材已排除创业板、科创板个股。</p>');return
     }
     results=results.filter(eligible);
     const have=new Set(members(theme).map(r=>r.code));
     set('stockResults',results.map(r=>have.has(r.code)?row(r,'','已在组内',''):row(r,'add','添加','')).join('')||'<p>未找到匹配股票，请核对名称或输入完整代码。</p>')
   }
   $('manage').onclick=()=>{
     stop();catalog=stockCatalog();
     input.value='';search();draw();
     $('editStatus').textContent=archiveDay?'演练改动仅用于本日回放，不影响实时名单。':'改动仅保存在本浏览器，同名题材下次同步时保留。';
     dialog.showModal();input.focus()
   };
   const change=(action,r)=>{
     const saved=edit(theme,action,r);
     if(r)catalog.set(r.code,r.name);
     updateWatch();tab=ALL;on[3]=true;pin='';scope=3;rebuild(s);draw();
     input.value='';search();
     $('editStatus').textContent=saved?(action==='reset'?'已恢复复盘名单':(action==='core'?'已更新核心设置 · ':action==='add'?'已添加 ':'已移除 ')+r.name)+' · 仅在本浏览器保存':'浏览器存储不可用，改动仅本次有效'
   };
   $('editStocks').onchange=e=>{
     const r=members(theme).find(x=>x.code===e.target.dataset.core);
     const value=e.target.value;
     if(r)change('core',{...r,core:value==='yes'?true:value==='no'?false:value||undefined})
   };
   dialog.addEventListener('click',e=>{
     const button=e.target.closest('button[data-edit]');
     if(!button?.dataset.edit)return;
     const {edit,stock}=button.dataset;
     const r=[...results,...members(theme),...original(theme)].find(x=>x.code===stock);
     if(r)change(edit,r)
   });
   input.oninput=search;
   input.onkeydown=e=>{
     if(e.key==='Enter'&&!e.isComposing&&results.length===1)$('stockResults').querySelector('button:not(:disabled)')?.click()
   };
   $('resetStocks').onclick=()=>change('reset');
   $('closeWatch').onclick=$('doneWatch').onclick=()=>dialog.close();
   dialog.onclose=()=>{ticket++;sync()};
   $('syncReview').onclick=()=>sync(true);
   window.addEventListener('storage',event=>{
     if(event.key===null||event.key==='a-share-operation-plan-'+source.day+'-v2'||event.key===ReviewSource.holdingKey(source.day)||event.key===ReviewSource.notesKey(source.day)){
       updateWatch();if(s)rebuild(s)
     }
   });
   $('reviewView').onclick=()=>switchView(true);
   $('marketView').onclick=()=>switchView(false);
   status('待同步');
   window.addEventListener('online',()=>{
     if(!failures)return;
     checked=0;
     if(!document.hidden)sync()
   });
   // Covers a timer that expired while an editor or archive was open.
   setInterval(()=>{if(!document.hidden)sync()},900000);
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()})
 }
 return {init,groups,plans,holdings,stockCatalog,lookup,eligible,stage,originalStage,policy,planRole,excluded:title=>changes(title).hide,railRows,sync,useArchive,get day(){return source.day},
   get brief(){return source.brief||{}},
   get holdingDay(){return source.holdingDay||''},
   get holdingURL(){return source.url.split('#')[0]+'#holding-handling-table'}}
})();
