'use strict';
const $=id=>document.getElementById(id), all=q=>[...document.querySelectorAll(q)];
const icons={rise:'M3 18l7-7 4 4 7-9m-7 0h7v7',fall:'M3 6l7 7 4-4 7 9m-7 0h7v-7',pulse:'M2 12h5l3-9 4 18 3-9h5',bolt:'M14 2 4 14h7l-1 8 10-12h-7z',bars:'M4 20v-6m5 6V8m5 12V4m5 16V10',flow:'M3 7h17l-4-4M21 17H4l4 4',refresh:'M21 4v6h-6M3 20v-6h6M4 9A8.5 8.5 0 0 1 19 6l2 4M3 14l2 4a8.5 8.5 0 0 0 15-3',expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.25',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',layers:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',x:'M6 6l12 12M18 6 6 18',radio:'M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M7 6a8 8 0 0 0 0 12M17 6a8 8 0 0 1 0 12M4 3a12 12 0 0 0 0 18M20 3a12 12 0 0 1 0 18'};
const svgIcon=n=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[n]+'"/></svg>';
all('[data-icon]').forEach(e=>e.innerHTML=svgIcon(e.dataset.icon));
const h=x=>String(x??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
const key=x=>String(x||'').trim().replace(/概念$/,'').toLowerCase();
const ok=v=>v!==null&&v!==''&&Number.isFinite(+v), num=(v,n=0)=>ok(v)?Number(v).toFixed(n):'—', sign=(v,n=0)=>ok(v)?(+v>0?'+':'')+num(v,n):'—', col=n=>n>0?'red':n<0?'green':'dim';
const money=v=>!ok(v)?'—':Math.abs(v)>=1e8?num(v/1e8,2)+'亿':Math.abs(v)>=1e4?num(v/1e4,0)+'万':num(v)+'元';
const yi=v=>ok(v)?num(v/1e8,v>=1e11?0:v>=1e10?1:2)+'亿':'—', pct=n=>ok(n)?sign(n,2)+'%':'—';
const timeStr=t=>t?t.slice(0,2)+':'+t.slice(2,4):'—';
const empty=t=>'<div class="empty">'+t+'</div>';
const online=document.documentElement.hasAttribute('data-online');
const replay=online&&window.RadarHistory.requested;
let local=window.SNAPSHOT||(replay?{minutes:{}}:null);
const minCache=new Map(),pending=new Map(),folded=new Set(),flashes=new Map();
const colors=['#4ed9cc','#689fff','#ffc368','#c498fe'];
const ranks={theme:['ups',-1],up:['first',1],down:['last',-1],monitor:['event',-1],sector:['strength',-1]};
let data,base=[],shown=[],mon=[],sectors=[],selected='',selectedKind='',st=false,filter='',query='',upGroup=true,downGroup=false;
let tab='all',mode='money',span=0,toastId,refreshId,loading=false,revision=0,minuteRev=0,pinned='',nextAt=0;
const idStock=s=>s.code+'-'+s.kind, current=()=>base.find(s=>s.code===selected&&s.kind===selectedKind)||base.find(s=>s.code===selected);
const state=s=>s.kind==='down'?'跌停':s.kind==='broken'?'未回封':s.count?'已回封':'涨停';
const theme=s=>[s.group,...s.tags].some(t=>key(t)===key(filter));
const sel=s=>s.code===selected&&s.kind===current()?.kind?' chosen':'';
const gap=s=>s.limit&&s.price?Math.max(0,(s.limit/s.price-1)*100):null;

const chip=(v,cls)=>'<span class="tag '+cls+'">'+h(v)+'</span>';
const toast=t=>{clearTimeout(toastId);$('toast').textContent=t;$('toast').hidden=false;toastId=setTimeout(()=>$('toast').hidden=true,2600)};
function hint(msg,x,y){
 const t=$('tip');t.textContent=msg;t.hidden=false;t.style.left=Math.max(6,Math.min(x+12,innerWidth-t.offsetWidth-10))+'px';t.style.top=Math.max(6,Math.min(y+14,innerHeight-t.offsetHeight-10))+'px'
}
function unhint(){ $('tip').hidden=true;all('.crosshair').forEach(e=>e.remove()) }
function sorted(a,section){
 let [k,dir]=ranks[section];
 const val=s=>k==='event'?(s.last||s.first):k==='gap'?gap(s):k==='delta'?difference(s.line,5):s[k];
 return [...a].sort((s,t)=>{let x=val(s),y=val(t);if(x==null||y==null)return (x==null)-(y==null);
 return dir*(typeof x==='string'?x.localeCompare(y,'zh-Hans-CN'):x-y)||s.code?.localeCompare(t.code)||0})
}
function head(id,cols){
 $(id+'Head').innerHTML=cols.map(([k,v,info])=>k?'<button data-sort="'+id+'" data-key="'+k+'" title="'+h(info||'点击排序')+'" '+(ranks[id][0]===k?'class="active" data-arrow="'+(ranks[id][1]>0?'↑':'↓')+'"':'')+'>'+v+'</button>':'<span>'+v+'</span>').join('')
}
function spark(a,color,fill=false,cap=null){
 a=a.filter(ok).map(Number);
 if(a.length<2)return '';
 let lo=Math.min(...a),hi=Math.max(...a,cap??-Infinity),range=hi-lo||1;
 const path=a.map((v,i)=>(i?'L':'M')+(i*100/(a.length-1)).toFixed(1)+','+(hi===lo?14:26-(v-lo)*23/range).toFixed(1)).join('');
 return '<svg viewBox="0 0 100 29" preserveAspectRatio="none" aria-hidden="true" style="color:'+color+'">'+(cap?'<path stroke="#778697" stroke-width=".7" stroke-dasharray="3 3" d="M0 3H100"/>':'')+(fill?'<path fill="currentColor" opacity=".09" d="'+path+' L100 29H0Z"/>':'')+'<path d="'+path+'" fill="none" stroke="currentColor" stroke-width="'+(fill?1.5:1.2)+'" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>'
}
function metrics(){
 const count=k=>base.filter(s=>s.kind===k).length, u=count('up'),d=count('down'),b=count('broken'),r=base.filter(s=>s.kind==='up'&&s.count).length;
 const tr=data.trend,cmp=data.comparison||{},last=k=>tr[k]?.filter(ok).at(-1),amt=last('DPLN'),flow=last('ZHULI'),fb=u+b?100*u/(u+b):null;
 const ev=base.filter(s=>s.kind==='up'&&s.count&&s.last).map(s=>minutes(s.last));
 const hist=ev.length?Array.from({length:Math.min(241,(data.stamp?minutes(data.stamp):240)+1)},(_,i)=>ev.filter(t=>t<=i).length):[];
 const items=[
 ['涨停',u,'','red','ZT'],['跌停',data.downMissing?'—':d,'','green','DT'],['未回封',b,'','amber','ZBJS'],
 ['已回封',r,'','mint','',hist],['封板率',num(fb,1),'%','blue','FB'],
 ['主力净流入',ok(flow)?sign(flow/10000,2):'—','亿',col(flow),'ZHULI'],['两市成交额',ok(amt)?(+amt).toLocaleString('en-US'):'—','亿','','DPLN']];
 $('metrics').innerHTML=items.map(([name,v,unit,c,k,line])=>{
   const change=!st&&['ZT','DT','ZBJS'].includes(k)&&ok(cmp[k])&&ok(v)?v-cmp[k]:null;
   const sub=change===null?'':'<span class="diff '+col(change)+'">'+sign(change)+'</span>';
   const label=k==='FB'?'涨停 ÷（涨停 + 未回封）':!k?'当前已回封个股按末次封板时间累计，已计入涨停家数':change!==null?'较上一交易日同期 '+sign(change)+' 家。折线为短线侠市场汇总':'短线侠市场汇总分时';
   return '<div class="metric" title="'+h(label)+'"><div><div class="desc">'+name+sub+'</div><strong class="'+c+'">'+v+(unit?'<small>'+unit+'</small>':'')+'</strong></div>'+spark(line||tr[k]?.slice(10)||[],'var(--'+(c||'soft')+')',true)+'</div>'
 }).join('')
}
function member(s){
 return 'data-stock="'+idStock(s)+'" class="row '+(s.kind==='down'?'down':'up')+sel(s)+(flashes.get(s.code)>Date.now()?' new':'')+'"';
}
function row(s){
 const is=s.kind==='up',groups=downGroup?'<span class="concept">'+(s.boards?num(s.boards)+'天':'—')+'</span>':'<span class="concept">'+h(s.group)+'</span>';
 return '<button '+member(s)+'><span class="company">'+h(s.name)+(is&&isLeader(s)?'<small class="flag">龙</small>':'')+'</span>'+(is?'<span><span class="badge '+(s.boards>1?'hot':'')+'">'+(s.boards>1?s.boards+'板':'首板')+'</span></span>':groups)+'<span>'+h((is?s.first:s.last)||'—')+'</span><span>'+yi(s.cap)+'</span><span class="'+(is?'red':'green')+'">'+money(s.fund)+'</span></button>'
}
function list(kind,rows,group){
 const up=kind==='up';
 head(kind,[['name','个股'],up?['boards','连板']:group?['boards','连跌']:['group','所属概念'],up?['first','首封时间']:['last','末封时间'],['cap','总市值'],['fund','封单额']]);
 $(kind+'N').textContent=!up&&data.downMissing?'—':rows.length;
 const view=$(kind+'List');
 if(up){
   $('themes').classList.toggle('on',themeView);$('themes').setAttribute('aria-pressed',themeView);
   $('group').hidden=themeView;
   $('upHead').className='thead '+(themeView?'themegrid':'up');
   if(themeView){showThemes();return}
 }
 if(!rows.length){view.innerHTML=empty(!up&&data.downMissing?'跌停池暂不可用':(filter||query)?'无匹配个股':'暂无'+(up?'涨停':'跌停')+'个股');return}
 rows=sorted(rows,kind);
 if(!group){view.innerHTML=rows.map(row).join('');return}
 const m=new Map();
 rows.forEach(s=>{if(!m.has(s.group))m.set(s.group,[]);m.get(s.group).push(s)});
 view.innerHTML=[...m].sort((a,b)=>b[1].length-a[1].length).map(([g,ss])=>{
  let id=kind+g,fold=folded.has(id),sub=up?base.filter(s=>s.kind==='broken'&&s.group===g).length:0;
  let fund=ss.map(s=>s.fund).every(ok)?money(ss.reduce((a,b)=>a+b.fund,0)):'—';
  return '<div class="groupbar"><button class="icon '+(fold?'fold':'')+'" data-fold="'+h(id)+'" aria-label="展开或收起'+h(g)+'" aria-expanded="'+!fold+'"><i>'+svgIcon('down')+'</i></button><button class="groupName" data-theme="'+h(g)+'">'+h(g)+'</button><span class="count">'+ss.length+' 家</span>'+(sub?'<span class="tiny">· 未封 '+sub+'</span>':'')+'<span class="sp"></span><span class="tiny">封单 '+fund+'</span></div>'+(fold?'':(up?groupSummary(g):'')+ss.map(row).join(''))
 }).join('')
}
function monitoring(){
 const broken=shown.filter(s=>s.kind==='broken'), recovered=shown.filter(s=>s.kind==='up'&&s.count);
 const watch=watchlist(broken,recovered);
 mon=tab==='watch'?watch:sorted(tab==='broken'?broken:tab==='back'?recovered:broken.concat(recovered),'monitor');
 $('tabs').innerHTML=[['all','全部',broken.length+recovered.length],['broken','未回封',broken.length],['back','已回封',recovered.length]].map(([k,n,v])=>'<button data-tab="'+k+'" class="'+(tab===k?'on':'')+'">'+n+' '+v+'</button>').join('');
 if(tab==='watch'){showWatch();return}
 $('monitorHead').className='thead monitor';
 head('monitor',[['name','个股'],['group','所属概念'],[null,'分时'],['pct','涨幅'],[tab==='broken'?'gap':'event',tab==='broken'?'距板':'距板 / 回封','未回封显示还需上涨百分比，已回封显示最后封板时刻。默认按首封或回封时间排序']]);
 $('monitorList').innerHTML=mon.map(s=>{
  let b=s.kind==='broken',g=gap(s);
  return '<button data-stock="'+idStock(s)+'" class="row monitor'+sel(s)+(flashes.get(s.code)>Date.now()?' new':'')+'"><span class="company">'+h(s.name)+'</span><span class="concept">'+h(s.group)+'</span><span class="mini" data-mini="'+s.code+'"></span><span class="'+col(s.pct)+'">'+pct(s.pct)+'</span><span class="result '+(b?'amber':'mint')+'"><i></i>'+(b?(ok(g)?num(g,2)+'%':'未封'):h(s.last?.slice(0,5)))+'</span></button>'
 }).join('')||empty('暂无匹配的炸板记录');
 minis()
}
function minutes(s){
 const t=(s||'').replaceAll(':',''),m=Number(t.slice(0,2))*60+Number(t.slice(2,4));return Math.min(240,Math.max(0,m-570-(m>=780?90:0)))
}
function difference(line,n){
 const pts=Object.keys(line).filter(t=>t>='0930').sort(),last=pts.at(-1);if(!last)return null;
 const before=pts.findLast(t=>minutes(t)===minutes(last)-n);
 return before&&ok(line[last])&&ok(line[before])?line[last]-line[before]:null
}
function sect(){
 head('sector',[['name','板块'],['ups','涨 / 炸','按短线侠主概念计数。涨停含回封，炸板只计未回封'],['strength','强度'],['delta','5分强度','相对于五个交易分钟前的强度增减'],['jump','升降','强度全榜排名较五个交易分钟前的变化，正值为上升'],['pct','涨幅'],['net','净额 / 亿']]);
 let sectorsShown=sectors.filter(s=>!query||s.name.toLowerCase().includes(query)||shown.some(x=>key(x.group)===key(s.name)));
 const arr=sorted(sectorsShown,'sector');
 $('sectorList').innerHTML=arr.map((s,i)=>{
  let diff=difference(s.line,5);
  return '<button title="'+h(sectorTip(s))+'" data-theme="'+h(s.name)+'" class="row sectors '+(key(filter)===key(s.name)?'chosen':'')+'"><span class="company"><span class="rank" '+(ranks.sector[0]==='strength'&&ranks.sector[1]===-1&&i<3?'style="color:'+colors[i]+'"':'')+'>'+String(s.position||sectors.indexOf(s)+1).padStart(2,'0')+'</span>'+h(s.name)+'</span><span class="breadth" title="主概念涨停 '+s.ups+' 家，未回封 '+s.opens+' 家"><b class="'+(s.ups?'red':'dim')+'">'+s.ups+'</b><em>/</em><b class="'+(s.opens?'amber':'dim')+'">'+s.opens+'</b></span><span>'+num(s.strength)+'</span><span class="'+col(diff)+'">'+sign(diff)+'</span><span class="'+col(s.jump)+'">'+jumpText(s.jump)+'</span><span class="'+col(s.pct)+'">'+pct(s.pct)+'</span><span class="'+col(s.net)+'">'+(ok(s.net)?sign(s.net/1e8,2):'—')+'</span></button>'
 }).join('')||empty('暂无板块数据');
 sectorChart();
}
function flows(){
 const x=sectors.map(s=>[s.name,span?difference(s.money,span):s.net]).filter(s=>ok(s[1])).sort((a,b)=>b[1]-a[1]);
 const pos=x.filter(s=>s[1]>0),neg=x.filter(s=>s[1]<0).reverse(),max=Math.max(pos[0]?.[1]||0,-neg[0]?.[1]||0);
 $('flowScope').textContent=span?'有可比分时的 '+x.length+' 个板块':'';
 const cell=(s,left)=>{
  if(!s)return '<span></span>';
  const [n,v]=s,amount='<b class="'+col(v)+'">'+sign(v/1e8,2)+'</b>',name='<span class="ell">'+h(n)+'</span>';
  return '<button class="flowcell '+(key(n)===key(filter)?'chosen':'')+'" data-theme="'+h(n)+'" title="'+h(n)+' '+sign(v/1e8,2)+' 亿"><i class="bar" style="width:'+Math.abs(v)*94/max+'%"></i>'+(left?name+amount:amount+name)+'</button>'
 };
 $('flowList').innerHTML=Array.from({length:Math.max(pos.length,neg.length)},(_,i)=>'<div class="pair">'+cell(pos[i],true)+cell(neg[i],false)+'</div>').join('')||empty('暂无可比资金数据')
}

// Charts keep the two trading sessions adjacent. Missing future observations are never filled.
const chartMap=new Map();
function plot(el,lines,opt={}){
 const W=el.clientWidth,H=el.clientHeight;
 if(W<50||H<30)return;
 const stock=opt.stock,sz=W>640?13:11.5,L=stock?46:40,R=stock?54:12,T=stock?24:10,B=22;
 let values=lines.flatMap(l=>l.pts.map(p=>p[1])).filter(ok);
 if(!values.length){el.innerHTML=empty('分时数据暂未发布');chartMap.delete(el);return}
 if(ok(stock?.limit))values.push(stock.limit);
 let high=Math.max(...values),low=Math.min(...values);
 if(low===high){low-=low*.01||1;high+=high*.01||1}
 if(!stock){let delta=high-low,base=Math.pow(10,Math.floor(Math.log10(delta/4)));let step=[1,1.5,2,2.5,3,4,5,6,8,10].find(m=>base*m>=delta/4)*base;high=Math.ceil(high/step)*step;low=Math.floor(low/step)*step}
 const x=t=>L+minutes(t)/240*(W-L-R), y=v=>T+(high-v)/(high-low)*Math.max(5,H-T-B), end=W-R;
 const path=(d,c,w=1,dash='')=>'<path d="'+d+'" stroke="'+c+'" stroke-width="'+w+'" fill="none" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="'+dash+'"/>';
 const text=(x,y,t,c='#94a5b9',anchor='start',size=sz)=>'<text x="'+x+'" y="'+y+'" fill="'+c+'" font-size="'+size+'" text-anchor="'+anchor+'">'+h(t)+'</text>';
 let svg='',n=stock?(H<144?2:3):(H<125?2:4);
 for(let j=0;j<=n;j++){
   let v=high-(high-low)*j/n,Y=y(v);
   svg+=path('M'+L+' '+Y+'H'+end,'#2a3747',.85,'3 4');
   svg+=text(L-6,Y+3.5,stock?num(v,2):opt.money?num(v,1):num(v),'#97a9bf','end');
   if(stock){let p=(v/opt.prev-1)*100;svg+=text(W-1,Y+3.5,pct(p),p<0?'var(--green)':'var(--red)','end')}
 }
 const ticks=['0930','1030','1130','1400','1500'];
 ticks.forEach((t,i)=>{
   if(i%2&&W<335)return;
   let X=x(t);if(i>0&&i<4)svg+=path('M'+X+' '+T+' V'+(H-B),'#253444',.85,'3 4');
   svg+=text(X,H-4,i===2&&W>430?'11:30/13:00':timeStr(t),'#93a4b9',!stock&&i===4?'end':i===0&&!stock?'middle':'middle')
 });
 if(stock?.limit)svg+=path('M'+L+' '+y(stock.limit)+' H'+end,stock.kind==='down'?'#25bd88':'#e06474',1.15,'5 4');
 lines.forEach((l,i)=>{
   const cmd=l.pts.map(([t,v],j)=>(j&&(stock||minutes(t)-minutes(l.pts[j-1][0])<=1)?'L':'M')+x(t).toFixed(2)+' '+y(v).toFixed(2)).join(' ');
   if(!cmd)return;
   const [t,v]=l.pts.at(-1);
   if(stock)svg+='<defs><linearGradient id="under" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="'+l.c+'" stop-opacity=".21"/><stop offset="1" stop-color="'+l.c+'" stop-opacity="0"/></linearGradient></defs><path fill="url(#under)" d="'+cmd+' L'+x(t)+' '+(H-B)+'H'+x(l.pts[0][0])+'Z"/>';
   svg+=path(cmd,l.c,stock?1.8:1.65)+'<circle cx="'+x(t)+'" cy="'+y(v)+'" r="2.6" fill="'+l.c+'"/>';
 });
 if(stock&&stock.limit){
   const markers=stock.kind==='down'?[[stock.last,'跌停','#34d89b']]:[[stock.first,'首封','#ffbc5e'],...(stock.count&&stock.last?[[stock.last,'回封','#43dcc8']]:[])];
   let prevX=-60;
   markers.forEach(([t,name,c],i)=>{
     if(!t)return;
     let X=x(t),Y=y(stock.limit),labelX=Math.min(end-2,Math.max(L+2,X));
     if(i&&labelX-prevX<39)labelX=Math.min(end+10,prevX+39);
     if(!i&&markers.length>1)labelX=Math.min(labelX,end-44);
     prevX=labelX;
     svg+=path('M'+X+' '+Y+'V'+(H-B),c+'77',1,'2 4')+'<circle cx="'+X+'" cy="'+Y+'" r="3.2" fill="'+c+'" stroke="#142333" stroke-width="1"/>';
     svg+=text(labelX,13,name,c,'middle',sz+.5);
   });
 }
 el.innerHTML='<svg viewBox="0 0 '+W+' '+H+'" aria-hidden="true">'+svg+'</svg>';
 const pts=lines[0].pts;
 chartMap.set(el,{idx:pts.length-1,pts,select(j){
   const p=pts[j];if(!p)return;this.idx=j;
   const [t,v]=p, X=x(t),Y=y(v);unhint();const bounds=el.getBoundingClientRect();
   el.querySelector('svg')?.insertAdjacentHTML('beforeend','<g class="crosshair">'+path('M'+X+' '+T+'V'+(H-B),'#98a5b7',1,'4 3')+path('M'+L+' '+Y+'H'+end,'#98a5b7',.7,'4 3')+'<circle cx="'+X+'" cy="'+Y+'" r="3.6" fill="'+lines[0].c+'" stroke="#fff"/></g>');
   hint(timeStr(t)+'\n'+lines.map(l=>{
    let val=l.pts.find(a=>a[0]===t)?.[1];return l.name+'   '+(stock?num(val,2)+'   '+pct((val/opt.prev-1)*100):opt.money?sign(val,2)+' 亿':num(val))
   }).join('\n'),bounds.left+X,bounds.top+Y)
 },move(xx){
   let j=0;pts.forEach(([t],i)=>{if(Math.abs(x(t)-xx)<Math.abs(x(pts[j][0])-xx))j=i});this.select(j)
 }});
}
function sectorChart(){
 $('versus').hidden=!dual;$('legend').hidden=dual;
 if(dual){drawDual();return}
 const list=sectors.filter(s=>Object.keys(s[mode]).length>1);
 const focus=filter||pinned, selectedPlate=sectors.find(s=>key(s.name)===key(focus));
 let lead=selectedPlate&&list.includes(selectedPlate)?selectedPlate:null;
 const best=(mode==='money'?[...list].sort((a,b)=>Math.abs(b.net)-Math.abs(a.net)):list);
 let lines=[...new Set([lead,...best].filter(Boolean))].slice(0,3).map((s,i)=>({name:s.name,c:colors[i],value:mode==='money'?sign(s.net/1e8,2):num(s.strength),pts:Object.entries(s[mode]).filter(([k,v])=>k>='0930'&&ok(v)).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,mode==='money'?v/1e8:v])})).filter(l=>l.pts.length);
 $('legend').innerHTML=lines.map(l=>'<button class="legenditem" data-theme="'+h(l.name)+'" style="--hue:'+l.c+'">'+h(l.name)+' <b>'+l.value+'</b></button>').join('');
 $('sectorPlot').setAttribute('aria-label',(mode==='money'?'主力净流入，单位亿':'板块强度')+lines.map(l=>l.name+l.value).join('，'));
 plot($('sectorPlot'),lines,{money:mode==='money'})
}
async function getMinutes(s){
 if(!s)return;
 const day=data.day,c=s.code,k=day+c;
 if(local){if(local.minutes[c])minCache.set(c,local.minutes[c]);return}
 let d=minCache.get(c);
 if(pending.has(k)){await pending.get(k);return}
 if(d&&d.day===day&&(d.points.at(-1)[0]==='15:00'||Date.now()-d.seen<24000))return;
 let done;pending.set(k,new Promise(resolve=>{done=resolve}));
 try{
   let r=online?null:await fetch('/minutes?code='+c+'&day='+day,{signal:AbortSignal.timeout(12000)});
   let a=online?await window.RadarWeb.minutes(c,day):await r.json();
   if((r&&!r.ok)||a.day!==day||a.code!==c||!a.points?.length)throw Error();
   if(data.day===day)minCache.set(c,{...a,seen:Date.now()})
 }catch{if(d)d.stale=true}
 finally{pending.delete(k);done()}
}
function miniDraw(el,s){
 const m=minCache.get(s.code);
 el.innerHTML=m?spark(m.points.map(a=>a[1]),s.kind==='broken'?'var(--amber)':'var(--mint)',false,s.limit):'—'
}
let miniTimer;
function minis(){
 clearTimeout(miniTimer);
 const area=$('monitorList'),visible=all('[data-mini]').filter(e=>{let r=e.getBoundingClientRect(),b=area.getBoundingClientRect();return r.bottom>=b.top-20&&r.top<=b.bottom+20});
 const jobs=visible.map(e=>[e,mon.find(s=>s.code===e.dataset.mini)]).filter(([,s])=>s);
 for(const [e,s] of jobs){if(local&&local.minutes[s.code])minCache.set(s.code,local.minutes[s.code]);miniDraw(e,s)}
 if(local)return;
 miniTimer=setTimeout(async()=>{
  const pass=revision;
  while(jobs.length&&pass===revision){
   await Promise.all(jobs.splice(0,3).map(async([e,s])=>{await getMinutes(s);if(e.isConnected)miniDraw(e,s)}))
  }
 },140)
}
function quoteChart(){
 const s=current(),m=minCache.get(s?.code);
 if(!s||!m)return;
 let color='#62b2ff';
 $('minuteSource').textContent='1 分钟 · '+m.points.at(-1)[0]+(m.stale?' 缓存':'');
 $('quotePlot').setAttribute('aria-label',s.name+'分时，'+state(s)+'，'+pct(s.pct));
 plot($('quotePlot'),[{name:s.name,c:color,pts:m.points.map(([t,p])=>[t.replace(':',''),p])}],{stock:s,prev:m.prev});
}
async function stock(){
 const s=current(),el=$('quotePlot'),seq=++minuteRev;
 if(!s){$('stock').innerHTML=$('details').innerHTML=$('minuteSource').textContent='';el.innerHTML=empty('当前条件下暂无个股');chartMap.delete(el);return}
 let broken=s.kind==='broken',down=s.kind==='down',color=col(s.pct);
 $('stock').innerHTML='<div class="stockline"><strong>'+h(s.name)+'</strong><span class="dim">'+s.code+'</span>'+chip(state(s),down?'green':broken?'amber':s.count?'mint':'red')+'<span class="sp"></span><span class="price '+color+'">'+num(s.price,2)+'</span><span class="change '+color+'">'+pct(s.pct)+'</span></div><div class="subline"><button data-theme="'+h(s.group)+'">'+h(s.group)+'</button><span class="ell">'+h(s.tags.filter(t=>key(t)!==key(s.group)).slice(0,2).join(' · ')||(key(s.reason)!==key(s.group)?s.reason:'')||s.industry)+'</span><button class="extra" data-detail="'+s.code+'">个股详情</button></div>';
 const fields=down?[['末封',s.last],['开板次数',num(s.count)],['总市值',yi(s.cap)],['成交额',money(s.amount)],['封单额',money(s.fund),'green']]:
 [['首封',s.first],['炸板次数',num(s.count)],broken?['距涨停',ok(gap(s))?num(gap(s),2)+'%':'—','amber']:['最后封板',s.last,s.count?'mint':''],['涨停价',num(s.limit,2)],broken?['成交额',money(s.amount)]:['封单额',money(s.fund),'red']];
 $('details').innerHTML=fields.map(([k,v,c])=>'<div>'+k+'<b class="'+(c||'')+'">'+h(v||'—')+'</b></div>').join('');
 if(!minCache.has(s.code)){el.innerHTML=empty('正在读取分时…');$('minuteSource').textContent='';chartMap.delete(el)}
 else quoteChart();
 await getMinutes(s);
 if(seq!==minuteRev)return;
 if(current()?.code===s.code&&minCache.has(s.code))quoteChart();
 else{el.innerHTML=empty('暂无同日分时 <button data-retry="1">重试</button>');$('minuteSource').textContent=''}
}
function render(){
 if(!data)return;revision++;unhint();
 base=data.stocks.filter(s=>st||!s.st);
 shown=base.filter(s=>(!filter||theme(s))&&(!query||[s.name,s.code,s.group,...s.tags,s.industry,s.reason].some(v=>v?.toLowerCase().includes(query))));
 const counts=new Map();
 base.forEach(s=>{let k=key(s.group),v=counts.get(k)||[0,0];if(s.kind==='up')v[0]++;else if(s.kind==='broken')v[1]++;counts.set(k,v)});
 sectors=data.sectors.map(s=>{const [ups,opens]=counts.get(key(s.name))||[0,0];return {...s,ups,opens}}).sort((a,b)=>b.strength-a.strength);
 makeTopics();
 const ups=shown.filter(s=>s.kind==='up'),dns=shown.filter(s=>s.kind==='down');
 if(!shown.some(s=>s.code===selected&&s.kind===selectedKind)){
   const s=shown.find(x=>x.code===selected)||[...ups].filter(x=>x.count).sort((a,b)=>b.last.localeCompare(a.last))[0]||shown.find(x=>x.kind==='broken')||shown[0];
   selected=s?.code||'';selectedKind=s?.kind||''
 }
 let d=new Date(data.day+'T12:00:00+08:00');
 $('date').textContent=data.day+'  周'+'日一二三四五六'[d.getUTCDay()];
 $('session').textContent=replay?'历史收盘':local?'离线快照':data.stale?'快照':data.status;
 $('session').className='session '+(data.stale?'warn':!local&&data.active?'live':'');
 $('markettime').textContent=(replay?'收盘 ':'行情 ')+timeStr(data.stamp);
 const warnings=[data.stale,...data.warnings].filter(Boolean);
 $('warning').textContent=warnings.join(' · ');$('warning').hidden=!warnings.length;
 $('st').setAttribute('aria-pressed',st);
 $('filter').hidden=!filter&&!query;
 const related=sectors.find(s=>key(s.name)===key(filter));
 $('filter').innerHTML='<strong>'+h([filter,query].filter(Boolean).join(' / '))+'</strong><span>'+shown.length+' 条匹配</span>'+(related?'<span>强度 '+num(related.strength)+'　净流入 '+sign(related.net/1e8,2)+' 亿</span>':'')+(!dual&&related&&Object.keys(related[mode]).length<=1?'<span class="nohist">该板块暂无可比分时，图中保留市场前三</span>':'')+'<span class="sp"></span><button data-clear="yes">清除筛选 ×</button>';
 $('group').classList.toggle('on',upGroup);$('dtgroup').classList.toggle('on',downGroup);
 metrics();list('up',ups,upGroup);list('down',dns,downGroup);stock();monitoring();sect();flows();
 $('feed').innerHTML=data.events.filter(e=>base.some(s=>s.code===e.code)).map(e=>'<button data-event="'+e.code+'">'+h(e.time)+' <span>'+h(e.name)+'</span><b class="'+({跌停:'green',回封:'mint',涨停:'red',炸板:'amber',翘板:'blue'}[e.type]||'dim')+'">'+h(e.type)+'</b></button>').join('')||'暂无可核实的盘面变化';
}

function modal(title,body){
 unhint();$('dialogTitle').textContent=title;$('content').innerHTML=body;$('dialog').showModal()
}
function explain(){
 modal('行情来源与口径',methodNotes()+(online?'<p><strong>网页版</strong>　浏览器直接获取行情，电脑可以关机。云端在收盘后保存股票池、个股分时、板块强度和资金曲线。盘中封单对比依赖当前标签页采样，关闭页面后停止逐次观测。请保持设备时间准确。</p>':'')+'<p>交易日 <strong>'+h(data.day)+'</strong>　板块时标 '+timeStr(data.stamp)+'<br>最近采集 '+h(data.updated.slice(0,19).replace('T',' '))+'（北京时间）</p>'+
 '<p><strong>短线侠</strong>　<a target="_blank" rel="noopener" href="https://duanxianxia.com/#/">查看原页面 ↗</a><br>涨停播报提供个股主概念、首封、末封和封单额。板块“涨 / 炸”按当前显示范围内的主概念统计涨停与未回封，点击概念会同时匹配次要标签。板块表采用短线侠强度原值与主力净流入，5 分变化为当前值减去五个交易分钟前的值。流入和流出按净额分别排名，概念有交叉，无法追踪同一笔钱的去向。缺少可比样本时显示 —。</p>'+
 '<p><strong>东方财富</strong>　<a target="_blank" rel="noopener" href="https://quote.eastmoney.com/ztb/">查看股票池 ↗</a><br>补充市值、涨停价、炸板次数和跌停池。跌停时间为最后封板，跌停概念来自个股所属，优先展示匹配的板块中强度绝对值最大者。行情标签缺失时使用 F10 最新所属。概念并不表示跌停原因，点击个股详情可看全部标签。</p>'+
 '<p><strong>腾讯财经</strong>　<a target="_blank" rel="noopener" href="https://gu.qq.com/">查看行情 ↗</a><br>分时为同交易日分钟价，昼间休市已压缩，虚线标记涨跌停价。首封和回封按明细时间定位，分钟价可能漏掉分钟内的触板过程。缺失的市值也从同日行情补充。</p>'+
 '<p><strong>家数与金额</strong><br>已回封计入涨停。未回封指曾触及涨停、当前已打开。距板为涨停价除以现价再减一。封板率按涨停数除以涨停与未回封合计。封单额为当前封单资金，成交额为全天累计。顶部增减数字对照前一交易日同期，趋势线来自市场汇总，已回封线按当前回封股的末封时间累计。显示 ST 仅切换可用的个股明细。</p>'+
 '<p><strong>刷新与联动</strong><br>'+(replay?'这是历史收盘档案，分时与股票池均来自所选交易日。点击返回实时可恢复自动刷新。':local?'这是离线快照。使用启动脚本打开实时看板。':'页面打开时，交易期间每 10 秒请求更新，个股分钟价约 30 秒更新，休市时降低频率。上游延迟和刷新时点可能不同。')+'盘面异动采用已知封板记录，运行中检测到的炸板、翘板使用观测时刻。点击概念筛选相关股票，点击表头排序，按 Esc 退出放大或清除筛选。</p>')
}
function detail(){
 const s=current();if(!s)return;
 const entries=[['状态',state(s)],['主概念内角色',role(s)],['总市值 / 流通市值',yi(s.cap)+' / '+yi(s.floatCap)],['成交额 / 封单额',money(s.amount)+' / '+money(s.fund)],['首封 / 末封',(s.first||'—')+' / '+(s.last||'—')],[s.kind==='down'?'开板次数':'炸板次数',num(s.count)],['涨跌幅',pct(s.pct)],['行业',s.industry||'—'],['题材说明',s.reason||'—']];
 if(liveBid(s))entries.unshift(['涨停买一估算 · '+s.bidTime,money(s.rebid)]);
 modal(s.name+' · '+s.code,entries.map(([k,v])=>'<div class="pairinfo"><span>'+k+'</span><strong>'+h(v)+'</strong></div>').join('')+'<p style="margin-top:12px">所属概念 · '+h(s.tagSource||(s.kind==='down'?'东方财富':'短线侠'))+'</p><div class="seg">'+s.tags.map(t=>'<button data-theme="'+h(t)+'">'+h(t)+'</button>').join('')+'</div>')
}
function choose(s,scroll=true){
 if(!s)return;
 if(!shown.includes(s)){filter='';query='';$('query').value=''}
 selected=s.code;selectedKind=s.kind;pinned=s.group;
 render();if(scroll&&window.innerWidth<=820)$('focus').scrollIntoView({block:'center'})
}
function step(n){
 const l=mon.some(s=>s.code===selected)?mon:shown;
 if(!l.length)return;choose(l[(l.findIndex(s=>s.code===selected)+n+l.length)%l.length],false)
}
function resetScroll(){['upList','downList','monitorList'].forEach(id=>$(id).scrollTop=0)}
function clearFilter(){
 filter=query=pinned='';$('query').value='';resetScroll();render()
}
function applyFilter(v){
 filter=key(v)===key(filter)?'':v;pinned='';query='';$('query').value='';
 resetScroll();folded.clear();tab='all';render()
}
function expand(e){
 const was=e?.classList.contains('zoom');
 all('.zoom').forEach(x=>x.classList.remove('zoom'));
 if(e&&!was)e.classList.add('zoom');
 unhint();requestAnimationFrame(()=>{quoteChart();sectorChart();minis()})
}
function initActions(){
 $('query').oninput=e=>{query=e.target.value.trim().toLowerCase();filter='';pinned='';resetScroll();tab='all';render()};
 $('st').onclick=()=>{st=!st;render()};
 $('refresh').onclick=()=>sync(true);
 $('previous').onclick=()=>step(-1);$('next').onclick=()=>step(1);
 $('help').onclick=$('sources').onclick=explain;
 $('group').onclick=()=>{upGroup=!upGroup;$('upList').scrollTop=0;render()};
 $('dtgroup').onclick=()=>{downGroup=!downGroup;$('downList').scrollTop=0;render()};
 $('closeDialog').onclick=()=>$('dialog').close();
 $('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{toast('浏览器暂不支持全屏，可按 F11 查看')}};
 $('monitorList').addEventListener('scroll',minis,{passive:true});
 document.addEventListener('click',e=>{
   let b=e.target.closest('button');if(!b)return;
   let d=b.dataset;
   if(d.stock){
    if($('dialog').open)$('dialog').close();
    const s=base.find(s=>idStock(s)===d.stock);
    if(document.querySelector('.zoom'))expand();
    choose(s)
   }
   if(d.event)choose(base.find(s=>s.code===d.event));
   if(d.topic){themeView=false;applyFilter(d.topic)}
   if(d.picker!==undefined)pickSector(+d.picker);
   if(d.pairChoice)selectSector(d.pairChoice);
   if(d.profile)profile(d.profile);
   if(d.theme){$('dialog').close();if(document.querySelector('.zoom'))expand();applyFilter(d.theme)}
   if(d.clear)clearFilter();
   if(d.sort){
    const [k,dir]=ranks[d.sort];
    ranks[d.sort]=[d.key,k===d.key?-dir:['name','group','gap'].includes(d.key)?1:-1];
    $(d.sort==='theme'?'upList':d.sort+'List').scrollTop=0;render()
   }
   if(d.fold){folded.has(d.fold)?folded.delete(d.fold):folded.add(d.fold);render()}
   if(d.expand)expand($(d.expand));
   if(d.detail)detail();
   if(d.tab){tab=d.tab;$('monitorList').scrollTop=0;monitoring();if(mon.length&&!mon.includes(current()))choose(mon[0],false)}
   if(d.mode){mode=d.mode;all('[data-mode]').forEach(k=>k.classList.toggle('on',k===b));render()}
   if(d.span){span=+d.span;all('[data-span]').forEach(k=>k.classList.toggle('on',k===b));$('flowList').scrollTop=0;flows()}
   if(d.retry)stock()
 });
 document.addEventListener('keydown',e=>{
   if($('dialog').open)return;
   if(e.key==='Escape'){if(document.querySelector('.zoom'))expand();else clearFilter();$('query').blur()}
   if(e.key==='/'&&e.target!==$('query')){e.preventDefault();$('query').focus()}
 });
 document.addEventListener('pointerover',e=>{
   const b=e.target.closest('[data-stock]');if(!b||e.pointerType!=='mouse')return;
   const s=base.find(s=>idStock(s)===b.dataset.stock);if(!s)return;
   hint((isLeader(s)?'题材龙头 · 连板优先，同板数取首封较早者\n':'')+s.name+'  '+s.code+'   '+state(s)+'   '+pct(s.pct)+'\n'+(s.tags.slice(0,6).join(' · ')||s.group)+'\n总市值 '+yi(s.cap)+'   流通 '+yi(s.floatCap)+'   成交 '+money(s.amount)+'\n'+(s.first?'首封 '+s.first+'    ':'')+(s.last?'末封 '+s.last+'    ':'')+'开板 '+num(s.count)+' 次'+bidNote(s),e.clientX,e.clientY)
 });
 document.addEventListener('pointerout',e=>{if(e.target.closest('[data-stock]'))unhint()});
 document.addEventListener('scroll',unhint,true);
 for(let el of [$('sectorPlot'),$('quotePlot')]){
  el.onpointermove=e=>chartMap.get(el)?.move(e.clientX-el.getBoundingClientRect().left);
  el.onpointerdown=el.onpointermove;el.onpointerleave=el.onblur=unhint;
  el.onkeydown=e=>{const m=chartMap.get(el);if(!m||!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();m.select(Math.min(m.pts.length-1,Math.max(0,m.idx+(e.key==='ArrowLeft'?-1:1))))}
 }
 let resize=setTimeout(()=>{},0);window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(()=>{if(data){quoteChart();sectorChart();minis()}},90)});
 document.addEventListener('visibilitychange',()=>{if(!local&&!document.hidden&&Date.now()>nextAt)sync()});
}
async function sync(force=false){
 if(loading)return;
 const started=Date.now();
 clearTimeout(refreshId);loading=true;$('refresh').classList.add('busy');$('refresh').disabled=true;
 try{
  let incoming;
  if(replay&&!local.data)local=await window.RadarHistory.read(replay);
  if(local)incoming=local.data;
  else if(online)incoming=await window.RadarWeb.market(data);
  else{let r=await fetch('/market'+(force?'?now=1':''),{signal:AbortSignal.timeout(25000)});incoming=await r.json();if(!r.ok)throw Error(incoming.error)}
  if(data?.day!==incoming.day){minCache.clear();flashes.clear();selected='';filter=pinned='';folded.clear()}
  else for(let s of incoming.stocks){
   let p=data.stocks.find(x=>x.code===s.code&&x.kind===s.kind);
   if(!p||s.count!==p.count||s.last!==p.last)flashes.set(s.code,Date.now()+3500)
  }
  data=incoming;networkOK=true;
  $('loader').hidden=true;render();
  $('freq').textContent=data.active?'刷新 10s':'刷新';
  $('refresh').title='最近采集 '+data.updated.slice(11,19)+' · '+data.next+' 秒轮询';
  if(force)toast(data.stale||'已更新至 '+data.day+' '+timeStr(data.stamp));
 }catch(e){
  networkOK=false;console.warn(e);
  if(replay){$('loader').hidden=false;window.RadarHistory.unavailable(e);return}
  if(data)monitoring();
  if(data){$('warning').hidden=false;$('warning').textContent='连接中断，保留 '+data.day+' 最近快照，正在重试。';$('session').textContent='连接中断';$('session').className='session warn'}
  else{$('loader').innerHTML=empty('暂未获取行情，请检查网络连接。<button id="restart">重新连接</button>');$('restart').onclick=()=>sync(true)}
 }finally{
  loading=false;$('refresh').classList.remove('busy');$('refresh').disabled=false;
  if(!local){const delay=Math.max(2000,(data?.next||10)*1000-(online&&data?.active?Date.now()-started:0));nextAt=Date.now()+delay;refreshId=setTimeout(()=>sync(),delay)}
 }
}
if(online)window.RadarHistory.install();
if(local&&!replay){$('refresh').hidden=true;$('markettime').title='双击启动脚本可连接盘中行情'}
