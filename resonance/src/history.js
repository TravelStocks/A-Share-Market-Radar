/* The archive and the mutable live session never share an object or a data source. */
function startHistory(trail){
 const dialog=$('historyDialog'), status=$('historyStatus'), list=$('historyDays');
 const base=location.protocol==='file:'?'https://travelstocks.github.io/A-Share-Market-Radar/resonance/history/':'./history/';
 const validDay=day=>typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&day<=Model.clock().day;
 const sourceName={cloud:'收盘档案',local:'本机采样',seed:'内置收盘档案'};
 const focus=['000158','002261','600410','002467'];
 function focusCoverage(row){
   if(!row.focus||row.source!=='cloud')return '';
   const names={tape:'分笔',minute:'仅分钟',none:'缺行情'};
   return '<span class="focusCoverage">'+focus.map(c=>{
     const kind=Object.hasOwn(names,row.focus[c])?row.focus[c]:'none';
     return '<span class="'+kind+'">'+esc(STOCK_NAMES[c])+'<small>'+names[kind]+'</small></span>'
   }).join('')+'</span>'
 }
 let entries=[],request=0,listing=0,controller,loading=false;
 function route(day,source,replace=false){
   const url=new URL(location.href);
   if(!day||!replace||url.searchParams.get('date')!==day){
     url.searchParams.delete('at');url.searchParams.delete('focus');url.searchParams.delete('theme')
   }
   if(day)url.searchParams.set('date',day);else url.searchParams.delete('date');
   if(day&&source!=='cloud')url.searchParams.set('source',source);else url.searchParams.delete('source');
   if(url.href!==location.href)try{history[replace?'replaceState':'pushState'](null,'',url)}catch{}
 }
 async function get(path,signal){
   const r=await fetch(base+path,{cache:'no-cache',signal});
   if(!r.ok)throw Error('档案暂时无法读取');
   let bytes=new Uint8Array(await r.arrayBuffer());
   if(bytes[0]===31&&bytes[1]===139){
     if(typeof DecompressionStream==='undefined')throw Error('请使用支持解压的新版浏览器');
     const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
     return new Response(stream).json()
   }
   return JSON.parse(new TextDecoder().decode(bytes))
 }
 function check(day,data,source){
   const x=data?.session,tape=data?.tape,local=source==='local';
   if(!validDay(day)||x?.day!==day||!x.lines||!Object.keys(x.lines).length||
      !/^\d\d:\d\d$/.test(x.stamp)||x.stamp>'15:00'||
      !['up','down','yest'].every(k=>Array.isArray(x[k])&&x[k].every(r=>/^\d{6}$/.test(r.code)&&
       typeof r.name==='string'&&(!r.tags||Array.isArray(r.tags))))||
      (x.yest.length&&(!validDay(x.prevDay)||x.prevDay>=day))||
      (!local&&(data.version!==1||x.stamp!=='15:00'||tape?.day!==day||!tape.stocks)))
      throw Error('档案交易日或内容校验失败');
   const codes=new Set([...x.up,...x.down,...x.yest].map(r=>r.code));
   if(!local&&x.review){
     if(x.review.day!==x.prevDay||x.prevDay>=day||!ReviewSource.valid(x.review))throw Error('前日复盘名单校验失败');
     for(const g of x.review.groups)for(const r of g.stocks)if(!/^(30|68)/.test(r.code))codes.add(r.code)
   }
   for(const code of focus)if(x.focus?.includes(code))codes.add(code);
   if(HotSource.valid(x.hot,day))for(const r of x.hot.stocks)codes.add(r.code);
   if(!local){
     for(const [c,l] of Object.entries(x.lines)){
       if(!codes.has(c)||!(l.base>0)||l.p?.length!==242||!(l.p[241]>0))throw Error('收盘分时不完整')
     }
     for(const [c,rows] of Object.entries(tape.stocks)){
       if(!x.lines[c]||!Array.isArray(rows)||!rows.length||
          !rows.every(([t,p],i)=>Number.isInteger(t)&&t>=34200&&t<=54000&&p>0&&(!i||rows[i-1][0]<=t)))
         throw Error('分笔数据校验失败')
     }
   }
   let fine=0,three=0;
   if(local){
     for(const l of Object.values(x.lines)){
       if(l.frames3?.some(v=>v>0)){three++;fine++}
       else if(l.frames?.some(v=>v>0)||l.recentEdges?.length||l.alertSamples?.length)fine++
     }
   }else fine=three=Object.keys(tape.stocks).length;
   const parts=[sourceName[source],local?'记录至 '+x.stamp:'分时 '+Object.keys(x.lines).length+'/'+codes.size+' 只',
     fine?(local?'盘中采样 ':'分笔 ')+fine+' 只':local?'盘中日志':'仅分钟线',
     ...(three?[local?'3 秒采样 '+three+' 只':'可按 3 秒回放']:[]),
     x.prevDay&&x.yest.length?'昨封 '+x.yest.length+' 只':'缺昨封名单'];
   if(x.warnings?.length)parts.push('部分数据缺失');
   return {session:x,tape,source,fine:fine||local,three:three>0,summary:parts.join(' · ')}
 }
 function dayList(){
   return entries.filter(e=>e.source===historical?.source).map(e=>e.day)
 }
 function navigation(){
   const days=dayList(),i=days.indexOf(historical?.session.day);
   for(const [id,offset] of [['older',1],['newer',-1]]){
     const target=i<0?null:days[i+offset];
     $(id).disabled=!target||loading;
     $(id).title=target||'暂无更多档案';
     $(id).onclick=()=>{if(target)openDay(target,historical.source)}
   }
 }
 function draw(){
   list.innerHTML=entries.map(e=>{
     const local=e.source==='local',active=historical?.session.day===e.day&&historical?.source===e.source;
     const coverage=local?'至 '+e.stamp+' · 采样 '+e.frames+' 只':e.ten?'分笔 '+e.ten+'/'+e.total+' 只':'仅分钟线';
     const label=local?'本机采样':sourceName[e.source];
     const r=e.review;
     const detail=local?'监测 '+e.total+' 只'+(e.frames3?' · 3 秒采样 '+e.frames3+' 只':''):
       '分钟 '+e.minutes+'/'+e.total+' 只 · '+(e.yest?'昨封 '+e.yest+' 只':'无昨封档案');
     const review=!local&&r&&[r.ten,r.minutes,r.total].every(Number.isInteger)?
       '<br>复盘股 '+r.total+' 只 · 分笔 '+r.ten+' · 仅分钟 '+(r.minutes-r.ten)+' · 缺行情 '+(r.total-r.minutes):'';
     return '<button data-day="'+esc(e.day)+'" data-source="'+e.source+'" aria-current="'+active+'">'+
       '<span><b>'+esc(e.day)+'</b><small>'+label+'</small></span><span>'+esc(coverage)+
       '<small>'+esc(detail)+review+
       '</small></span>'+icon('right')+focusCoverage(e)+'</button>'
   }).join('');
   navigation()
 }
 async function catalog(onlyTrail=false){
   const ticket=++listing;
   const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),6500);
   // Show each source as soon as it is readable. A delayed cloud
   // catalog must not block local replay, or vice versa.
   function publish(rows,local){
     if(ticket!==listing)return;
     entries=entries.filter(e=>(e.source==='local')!==local).concat(rows);
     entries.sort((a,b)=>b.day.localeCompare(a.day)||Number(a.source==='local')-Number(b.source==='local'));
     draw()
   }
   // The live strip only needs the compact remote index. Never scan local
   // sessions or render the whole archive dialog on its behalf.
   if(!onlyTrail)localArchive.list().then(local=>publish(local.filter(e=>validDay(e.day))
     .map(e=>({...e,source:'local'})),true));
   const cloud=await get('index.json',ctrl.signal).catch(()=>null);
   clearTimeout(timeout);
   if(ticket!==listing)return;
   const rows=Array.isArray(cloud)?cloud.filter(e=>validDay(e?.day)&&Number.isInteger(e.total)&&e.total>0)
     .map(e=>({...e,source:'cloud'})):[];
   trail?.accept(rows);
   if(onlyTrail)return;
   if(!rows.length){
     const total=Object.keys(BUNDLED.lines).length;
     rows.push({source:'seed',day:BUNDLED.day,total,minutes:total,yest:BUNDLED.yest.length,ten:Object.keys(TRADE_TAPE?.stocks||{}).length});
     if(!loading)status.textContent='云端目录暂不可用，可查看内置档案和本机记录。'
   }else if(!loading&&status.textContent==='读取交易日…')status.textContent='';
   publish(rows,false)
 }
 function cancel(){
   ++request;controller?.abort();loading=false;navigation()
 }
 function back(replace=false){
   cancel();route(null,null,replace);
   if(dialog.open)dialog.close();
   if(historical||!s)viewArchive(null)
 }
 async function openDay(day,source='cloud',fromUrl=false){
   cancel();
   const id=request;
   loading=true;navigation();
   status.textContent='正在读取 '+day+'…';
   controller=new AbortController();
   const ctrl=controller,timeout=setTimeout(()=>ctrl.abort(),12500);
   try{
     if(!validDay(day)||!['cloud','local','seed'].includes(source))throw Error('交易日或来源无效');
     const data=source==='local'?{session:await localArchive.read(day),tape:null}:
       source==='seed'?{version:1,session:structuredClone(BUNDLED),tape:TRADE_TAPE}:
       await get(day+'.json.gz',ctrl.signal);
     if(id!==request)return;
     const record=check(day,data,source);
     if(dialog.open)dialog.close();
     if(fromUrl){
       const params=new URL(location.href).searchParams;
       const c=params.get('focus'),at=params.get('at');
       record.theme=params.get('theme');
       // The four coverage columns are not a replay allowlist. Only
       // focus an existing symbol, never add it to the archive or feed.
       if(/^\d{6}$/.test(c)&&(focus.includes(c)||Object.hasOwn(record.session.lines,c)))record.focus=c;
       if(/^(?:09|1[01345]):[0-5]\d:[0-5]\d$/.test(at)&&at>='09:30:00'&&at<='15:00:00'&&(at<='11:30:00'||at>='13:00:00'))record.at=at
     }
     viewArchive(record);
     $('archiveSummary').textContent=record.summary;
     $('archiveSummary').title=(record.session.warnings||[]).join(' · ');
     route(day,source,fromUrl);status.textContent='';draw()
   }catch(err){
     if(id!==request)return;
     const msg=day+' 读取失败。'+(err.name==='Error'?err.message:'请稍后重试。');
     if(fromUrl)route(historical?.session.day,historical?.source,true);
     if(!s)viewArchive(null);
     if(dialog.open)status.textContent=msg;else toast(msg)
   }finally{
     clearTimeout(timeout);
     if(id===request){loading=false;navigation()}
   }
 }
 $('historyButton').onclick=()=>{
   stop();status.textContent=entries.length?'':'读取交易日…';draw();dialog.showModal();catalog()
 };
 $('closeHistory').onclick=()=>dialog.close();
 dialog.addEventListener('close',()=>{if(loading)cancel()});
 list.onclick=e=>{
   const b=e.target.closest('button[data-day]');
   if(b)openDay(b.dataset.day,b.dataset.source)
 };
 $('backLive').onclick=()=>back();
 function restore(){
   const url=new URL(location.href),day=url.searchParams.get('date');
   if(!day){back(true);if(trail&&!listing)catalog(true);return}
   if(!s){$('date').textContent=day;$('state').textContent='读取中';dialog.showModal()}
   openDay(day,url.searchParams.get('source')||'cloud',true);catalog()
 }
 dialog.addEventListener('close',()=>{if(!s)back(true)});
 trail?.refreshWith(()=>catalog(!dialog.open&&!historical));
 window.addEventListener('popstate',restore);
 restore()
}
