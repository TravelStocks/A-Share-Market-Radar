// Chart comparisons have their own storage and quotes. They never enter
// the published roster, risk scans or the cross-sectional statistics.
const Observe=(()=>{
 const memory=new Map(),colors=['#53e4d0','#cb9aff','#ff97ae','#7eb9ff','#ffb35e','#c0e276','#ff80df','#8bdfef','#e0cdff'];
 let rows=[],extraSeries,revision=0,lastLayout='';
 const storageKey=title=>'theme-radar.compare.v1.'+JSON.stringify([historical?.session.day||'live',title]);
 function get(title){
   const key=storageKey(title);
   if(!memory.has(key)){
     let obj;
     try{obj=JSON.parse(localStorage.getItem(key))}catch{}
     const added=new Map(),selected=new Set();
     const valid=code=>typeof code==='string'&&/^(?:[06]\d|[48]\d|92)\d{4}$/.test(code)&&Watch.eligible({code});
     for(const row of [].concat(obj?.added||[]))if(valid(row?.code)&&typeof row.name==='string'&&row.name.trim())
       added.set(row.code,{code:row.code,name:row.name});
     for(const code of [].concat(obj?.selected||[]))if(valid(code))selected.add(code);
     memory.set(key,{added,selected})
   }
   return memory.get(key)
 }
 function subscriptions(){
   return (watchGroups||[]).flatMap(g=>[...get(g.title).added.values()])
 }
 function persist(changed=false){
   const {added,selected}=get(theme);
   try{localStorage.setItem(storageKey(theme),JSON.stringify({added:[...added.values()],selected:[...selected]}))}
   catch{toast('浏览器未能保存，观察设置仅本次有效')}
   if(changed){
     extraSeries=null;
     if(!historical)subscribeQuotes()
   }
   if(mode===2&&selected.size){mode=4;on=[false,false,false,true]}
   pin='';render()
 }
 function series(added){
   // Reuse existing series whenever possible. Compile only missing codes
   // and never mix a current quote into a historical session.
   const find=code=>compiled.memberships.get(code)?.[3]||HotCore.focus(code);
   const stocks=[...added.values()].filter(r=>!find(r.code));
   const id=stocks.map(r=>r.code).join(',');
   if(stocks.length&&(extraSeries?.source!==compiled||extraSeries.id!==id)){
     const market=timeline.compile({...s,up:[],yest:[],down:[]},false,false,historical?historical.tape:TRADE_TAPE,
       [{title:'仅观察',stocks}]);
     extraSeries={source:compiled,id,market}
   }
   if(!stocks.length)extraSeries=null;
   return code=>find(code)||extraSeries?.market.memberships.get(code)?.[3]
 }
 function draw(cores,tip){
   const {added,selected}=get(theme),find=series(added);
   const auto=new Set(cores.map(r=>r.code)),picked=new Map();
   rows=[...cores,...[...added.values()].filter(r=>!auto.has(r.code))];
   // Live refreshes must leave keyboard focus, scroll and the compare
   // selection alone. Only a different roster needs new controls.
   const nodes=$('observeList'),layout=JSON.stringify(rows.map(r=>[r.code,r.name,auto.has(r.code)]));
   if(layout!==lastLayout){
     const old=document.activeElement;
     const before=nodes.contains(old)?[old.dataset.observe,old.dataset.unobserve]:null;
     nodes.innerHTML=rows.map(({name,code},i)=>{
       const color=colors[i]||'hsl('+Math.round(i*137.508%360)+',77%,74%)';
       return '<span class="obsItem" style="--obs:'+color+'"><button data-observe="'+code+'" data-code="'+code+'">'+
         '<i></i><span>'+esc(name)+'</span><em></em></button>'+
         (auto.has(code)?'':'<button data-unobserve="'+code+'" aria-label="移除观察股'+esc(name)+'" title="移出观察栏">'+icon('close',12)+'</button>')+'</span>'
     }).join('');
     lastLayout=layout;
     if(before)nodes.querySelector(before[0]?'[data-observe="'+before[0]+'"]':'[data-unobserve="'+before[1]+'"]')?.focus({preventScroll:true})
   }
   const health=!historical&&seek==null&&RiskReport.status;
   rows.forEach(({name,code},i)=>{
     const node=nodes.children[i],btn=node.firstElementChild,price=btn.lastElementChild;
     const active=mode!==2&&selected.has(code),r=find(code),value=r?.v[top];
     if(active&&r)picked.set(code,{...r,color:node.style.getPropertyValue('--obs'),compared:true});
     const status=health&&health.get(code);
     const stale=status?.overdue;
     const change=stale?(status.delayed?'停更':status.age===Infinity?'待报价':'延迟'):
       num(value)?pct(value):historical||seek!=null?'缺数据':'待报价';
     const hint=[name+' '+code,auto.has(code)?'题材核心':'手动观察',active?'点击取消对比':'点击叠加分时',
       stale?status.why+(num(value)?' · 上次 '+pct(value):''):
       r?.quality[top]===3?'沿用 '+timeline.hms(r.bucket[top]):change].join(' · ');
     const cls='num '+(stale?'lateQuote':sign(value));
     if(price.className!==cls)price.className=cls;
     if(price.textContent!==change)price.textContent=change;
     if(btn.title!==hint)btn.title=hint;
     if(btn.getAttribute('aria-pressed')!==String(active))btn.setAttribute('aria-pressed',String(active))
   });
   const count=mode===2?0:rows.filter(r=>selected.has(r.code)).length;
   $('observeAll').hidden=!rows.length||count===rows.length;
   $('observeClear').hidden=!count;
   $('observeTip').textContent=count?'对比 '+count+' 只':tip;
   $('observeBar').title=tip;
   return picked
 }
 function init(){
   const dialog=$('observeDialog'),input=$('observeQuery'),done=$('observeDone');
   let catalog,pending,results,title;
   const finish=()=>dialog.close();
   function paint(){
     const have=new Set(rows.map(r=>r.code));
     const active=get(theme).selected;
     const group=new Set(compiled.groups.get(theme)[3].map(r=>r.code));
     set('observePending',[...pending.values()].map(r=>'<button data-pick="'+r.code+'" aria-label="取消选择'+esc(r.name)+'">'+esc(r.name)+icon('close',12)+'</button>').join(''));
     set('observeResults',results.map(r=>{
       const used=have.has(r.code)&&active.has(r.code),yes=pending.has(r.code);
       return '<button data-pick="'+r.code+'" aria-pressed="'+yes+'" '+(used?'disabled':'')+'><b>'+esc(r.name)+'</b><span class="num">'+r.code+
         '</span><small>'+(have.has(r.code)?'观察栏':group.has(r.code)?'组内':'组外')+'</small><em>'+(used?'已选':yes?'✓ 已选':'＋ 选择')+'</em></button>'
     }).join('')||'<p>未找到匹配股票，请核对名称或代码。已排除 20cm 个股。</p>');
     done.disabled=!pending.size;
     $('observeCount').textContent='已选 '+pending.size+' 只';
   }
   async function search(){
     const seq=++revision,q=input.value.trim();
     $('observeSource').textContent=q?'搜索结果':'题材成分股';
     if(q){
       const data=await Watch.lookup(catalog,q,()=>set('observeResults','<p>正在核对代码…</p>'));
       if(revision!==seq||!dialog.open)return;
       results=data.filter(Watch.eligible)
     }else results=compiled.groups.get(theme)[3];
     paint()
   }
   $('observeAdd').onclick=()=>{
     stop();title=storageKey(theme);catalog=Watch.stockCatalog();
     pending=new Map();input.value='';
     $('observeTitle').textContent=theme+' · 添加观察股';
     $('observeHint').textContent='可多选。仅对比分时，不改变题材成分、均线和风控。'+(historical?'回放仅用当日档案。':'');
     dialog.showModal();search();input.focus()
   };
   $('observeClose').onclick=finish;
   dialog.onclose=()=>{revision++;Watch.sync()};
   input.oninput=search;
   input.onkeydown=e=>{
     if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('observeResults').querySelector('button:not(:disabled)')?.click()}
   };
   dialog.addEventListener('click',e=>{
     const code=e.target.closest('[data-pick]')?.dataset.pick;
     if(!code)return;
     const r=results.find(x=>x.code===code);
     if(pending.has(code))pending.delete(code);
     else if(r)pending.set(code,{code,name:r.name});
     paint()
   });
   done.onclick=()=>{
     if(storageKey(theme)!==title||!reviewMode){finish();return}
     const {added,selected}=get(theme);
     let changed=false;
     for(const [code,row] of pending){
       if(!rows.some(r=>r.code===code)){added.set(code,row);changed=true}
       selected.add(code)
     }
     finish();persist(changed)
   };
   $('observeBar').addEventListener('click',e=>{
     const b=e.target.closest('button');
     if(!b||b.id==='observeAdd')return;
     e.stopPropagation();
     const {added,selected}=get(theme),{observe,unobserve}=b.dataset;
     if(unobserve){added.delete(unobserve);selected.delete(unobserve);persist(true);return}
     if(observe){if(mode===2)selected.clear();if(!selected.delete(observe))selected.add(observe)}
     else if(b.id==='observeAll')for(const r of rows)selected.add(r.code);
     else if(b.id==='observeClear')selected.clear();
     persist()
   })
 }
 return {draw,init,subscriptions}
})();
