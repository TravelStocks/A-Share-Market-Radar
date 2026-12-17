'use strict';
// Per-theme breadth is based on the primary tag only, irrespective of the search filter.
let themeView=false,topics=new Map(),sectorMap=new Map(),networkOK=true;
let dual=true,pairIds=['801159','801807'],pairRequest=0,picking=0;
const rates=n=>ok(n)?num(n,1)+'%':'—';
const jumpText=n=>!ok(n)?'—':n>0?'↑'+n:n<0?'↓'+Math.abs(n):'0';
const signedMoney=v=>ok(v)?(v>0?'+':'')+money(v):'—';
const sumFunds=values=>values.every(ok)?values.reduce((a,b)=>a+Number(b),0):null;
const isLeader=s=>s.kind==='up'&&topics.get(key(s.group))?.leader?.code===s.code;
const role=s=>s.kind==='down'?'跌停':isLeader(s)?'规则龙头':topics.get(key(s.group))?.leader?'跟风股':s.kind==='up'?'单股涨停':'未回封';
function makeTopics(){
 topics=new Map();sectorMap=new Map(sectors.map(s=>[key(s.name),s]));
 for(const s of base){
  if(s.kind==='down')continue;
  const k=key(s.group);
  if(!topics.has(k))topics.set(k,{name:s.group,members:[],sector:sectorMap.get(k)});
  topics.get(k).members.push(s)
 }
 const back=data.pool5||{method:'none',rows:[]};
 for(const [k,g] of topics){
  const ups=g.members.filter(s=>s.kind==='up').sort((a,b)=>b.boards-a.boards||(a.first||'99').localeCompare(b.first||'99')||b.fund-a.fund||a.code.localeCompare(b.code));
  const opened=g.members.filter(s=>s.kind==='broken'),resealed=ups.filter(s=>s.count>0);
  const before=back.rows.filter(r=>key(r[1])===k&&(st||!r[2]));
  const leader=g.members.length>1?ups[0]:null;
  const followers=leader?g.members.filter(s=>s.code!==leader.code):[];
  const valid=back.method!=='none',fund=sumFunds(ups.map(s=>s.fund)),prevFund=back.method==='observed'?sumFunds(before.map(r=>r[3])):null;
  const netCount=valid?ups.length-before.length:null;
  const speed=valid&&before.length?netCount/before.length*100:null;
  Object.assign(g,{ups:ups.length,opens:opened.length,back:resealed.length,
   breakRate:100*opened.length/g.members.length,
   sealRate:opened.length+resealed.length?100*resealed.length/(opened.length+resealed.length):null,
   netCount,speed,before:before.length,estimate:back.method==='minute',fund,
   deltaFund:ok(fund)&&ok(prevFund)?fund-prevFund:null,leader,followers,
   followUp:followers.filter(s=>s.kind==='up').length,
   followBack:followers.filter(s=>s.kind==='up'&&s.count).length,
   followAvg:followers.length&&followers.every(s=>ok(s.pct))?followers.reduce((v,s)=>v+s.pct,0)/followers.length:null})
 }
}
function sectorTip(s){
 return s.name+' · 涨幅 '+pct(s.pct)+' · 排名 '+(s.position||'—')+' · 5分钟排名变化 '+jumpText(s.jump)+'\n点击联动所属个股'
}
function countText(g){
 return ok(g.netCount)?(g.estimate?'≈':'')+sign(g.netCount)+'家':'—'
}
function growth(g){
 return !ok(g.netCount)?'—':(g.estimate?'≈':'')+(g.before?sign(g.speed,1)+'%':g.ups?'新增':'—')
}
function groupSummary(name){
 const g=topics.get(key(name));if(!g)return '';
 return '<button class="brief" data-profile="'+h(name)+'" title="查看题材龙头与跟风股表现。5 分为涨停家数净变化，≈ 表示按分钟价估算"><span>5分 <b class="'+col(g.netCount)+'">'+countText(g)+'</b></span><span>炸板率 <b class="amber">'+rates(g.breakRate)+'</b></span><span>回封率 <b class="mint">'+rates(g.sealRate)+'</b></span><span>封单变化 <b class="'+col(g.deltaFund)+'">'+signedMoney(g.deltaFund)+'</b></span><i>'+svgIcon('right')+'</i></button>'
}
function showThemes(){
 const cols=[['name','主概念'],['ups','涨 / 炸'],['speed','5分增速'],['breakRate','炸板率'],['sealRate','回封率'],['deltaFund','封单增减']];
 const [by,dir]=ranks.theme;
 $('upHead').innerHTML=cols.map(([k,label])=>'<button data-sort="theme" data-key="'+k+'" '+(by===k?'class="active" data-arrow="'+(dir>0?'↑':'↓')+'"':'')+'>'+label+'</button>').join('');
 const visible=new Set(shown.filter(s=>s.kind!=='down').map(s=>key(s.group)));
 const items=sorted([...topics.values()].filter(g=>visible.has(key(g.name))),'theme');
 $('upList').innerHTML=items.map(g=>{
   const leader=g.leader;
   const groupText=leader?'<span class="amber">龙头 '+h(leader.name)+' · '+leader.boards+'板</span><span>跟风封板 '+g.followUp+'/'+g.followers.length+'</span>':'<span>'+(g.ups?'单股涨停':'暂无封板')+'</span>';
   return '<div class="themeblock"><button class="row themegrid" data-topic="'+h(g.name)+'" title="联动个股 · 涨停家数变化 '+countText(g)+'"><span class="company">'+h(g.name)+'</span><span><b class="red">'+g.ups+'</b> / <b class="amber">'+g.opens+'</b></span><span class="'+col(g.netCount)+'">'+growth(g)+'</span><span class="amber">'+rates(g.breakRate)+'</span><span class="mint">'+rates(g.sealRate)+'</span><span class="'+col(g.deltaFund)+'">'+signedMoney(g.deltaFund)+'</span></button><button class="follow" data-profile="'+h(g.name)+'" title="查看龙头与跟风股表现">'+groupText+'<span class="sp"></span><span>封单 '+money(g.fund)+'</span><i>'+svgIcon('right')+'</i></button></div>'
 }).join('')||empty('暂无相关题材');
 if(items.length&&data.pool5?.method!=='observed'){
  $('upList').insertAdjacentHTML('afterbegin','<div class="caveat">'+(data.pool5?.method==='minute'?'≈ 按分钟价估算家数，未采集历史封单':'需同日 5 分钟样本，缺失值显示为 —')+'</div>')
 }
}
function profile(name){
 const g=topics.get(key(name));if(!g)return;
 const lead=g.leader;
 const pair=(k,v)=>'<div class="pairinfo"><span>'+k+'</span><strong>'+v+'</strong></div>';
 const rows=(lead?[lead,...g.followers]:g.members).map(s=>'<button class="match" data-stock="'+idStock(s)+'"><span class="'+(isLeader(s)?'amber':'dim')+'">'+role(s)+'</span><strong>'+h(s.name)+'</strong><span class="'+col(s.pct)+'">'+pct(s.pct)+'</span><span>'+state(s)+'</span><span>'+money(s.fund)+'</span></button>').join('');
 modal(name+' · 题材表现',pair('涨停 / 未回封 / 已回封',g.ups+' / '+g.opens+' / '+g.back+' 家')+
  pair('5 分钟涨停净增 / 增速',countText(g)+' / '+growth(g))+
  pair('炸板率 / 回封率',rates(g.breakRate)+' / '+rates(g.sealRate))+
  pair('封单合计 / 5 分钟变化',money(g.fund)+' / '+signedMoney(g.deltaFund))+
  pair('强度 / 5 分钟排名变化',num(g.sector?.strength)+' / '+jumpText(g.sector?.jump))+
  (lead?pair('规则龙头',h(lead.name)+'　'+lead.boards+' 板　'+h(lead.first)+' 首封')+
    pair('跟风封板 / 跟风回封 / 平均涨幅',g.followUp+'/'+g.followers.length+' 家　'+g.followBack+' 家　'+pct(g.followAvg)):'')+
  '<div class="micro">按涨停主概念统计。多股触板时，在现有涨停股中按连板数、首封时间、封单额依次选出龙头，其余触板股归为跟风。'+(data.pool5?.method==='minute'?'≈ 采用分钟末涨停价估算。':'')+(ok(g.deltaFund)?'':'缺少同日可比封单。')+'</div>'+rows)
}
function strongOf(s){
 const p=sectorMap.get(key(s.group));
 if(!p||!data.stamp||!ok(p.line[data.stamp])||data.stale||data.warnings.some(w=>w.startsWith('板块行情')))return null;
 const d5=difference(p.line,5),d10=difference(p.line,10);
 if(!ok(d5)||!ok(d10))return null;
 return d10>d5&&d5>0
}
function liveBid(s){
 if(local||!networkOK||!data.active||data.stale||!s.bidTime||!(s.rebid>0))return false;
 const at=Date.parse(data.day+'T'+s.bidTime+'+08:00');
 if(s.kind==='up'){
  const last=Date.parse(data.day+'T'+s.last+'+08:00');
  if(!Number.isFinite(last)||at-last>300000||at<last)return false
 }
 const elapsed=Date.now()-at;
 return elapsed>=-1000&&elapsed<=30000
}
function bidNote(s){
 return liveBid(s)?'\n涨停买一约 '+money(s.rebid)+' · 盘口 '+s.bidTime:''
}
function watchlist(broken,recovered){
 const rows=[...broken,...recovered.filter(liveBid)].map(s=>{
   const dist=gap(s),near=s.kind==='broken'&&ok(dist)&&s.price<=s.limit&&s.limit*100<s.price*101-1e-8;
   const strong=strongOf(s),bid=liveBid(s);
   return {...s,dist,near,strong,bid,priority:(bid?4:0)+(near?2:0)+(strong?1:0)}
 });
 const bar=$('watch'),n=rows.filter(s=>s.near).length,strong=rows.filter(s=>s.strong&&s.kind==='broken').length;
 const count=rows.filter(s=>s.bid).length;
 const status=!networkOK||data.stale?'待更新':!data.active?'休市':data.bidFeed==='off'?'暂停':data.bidFeed==='ok'?count+' 只':count?'≥'+count:'待核';
 bar.setAttribute('aria-pressed',tab==='watch');bar.classList.toggle('selected',tab==='watch');
 bar.innerHTML='<strong>回封观察</strong><span>距板 &lt;1% <b class="amber">'+n+'</b></span><span>题材走强 <b class="red">'+strong+'</b></span><span>封单再现 <b class="mint">'+status+'</b></span><i>'+svgIcon('right')+'</i>';
 return rows.sort((a,b)=>b.priority-a.priority||(a.dist??999)-(b.dist??999)||(a.code.localeCompare(b.code)))
}
function showWatch(){
 $('monitorHead').className='thead monitor watchgrid';
 $('monitorHead').innerHTML='<span>个股</span><span>所属概念</span><span>分时</span><span>距板</span><span>观察依据</span>';
 $('monitorList').innerHTML=mon.map(s=>{
  const tag=s.bid?'再封 '+money(s.rebid):s.near&&s.strong?'近板 · 走强':s.near?'近板':s.strong?'题材走强':s.strong===null?'样本不足':'观察中';
  return '<button class="row monitor watchgrid'+sel(s)+'" data-stock="'+idStock(s)+'"><span class="company">'+h(s.name)+'</span><span class="concept">'+h(s.group)+'</span><span class="mini" data-mini="'+s.code+'"></span><span class="'+(s.near?'amber':'')+'">'+(s.kind==='up'?'已回封':ok(s.dist)?num(s.dist,2)+'%':'—')+'</span><span class="'+(s.bid?'mint':s.near?'amber':s.strong?'red':'dim')+'">'+tag+'</span></button>'
 }).join('')||empty('暂无未回封个股或新封单');
 minis()
}

function ensurePair(){
 if(sectors.length<2)return [];
 let a=sectors.find(s=>s.id===pairIds[0])||sectors[0];
 let b=sectors.find(s=>s.id===pairIds[1]&&s!==a)||sectors.find(s=>s!==a);
 pairIds=[a.id,b.id];
 return [a,b]
}
function pickSector(i){
 picking=i;
 modal('选择对比题材','<label class="search sectorSearch"><i>'+svgIcon('search')+'</i><input id="topicInput" type="search" autocomplete="off" placeholder="输入名称或板块代码" aria-label="搜索对比题材"></label><div id="choices"></div>');
 const update=()=>{
  const q=$('topicInput').value.trim().toLowerCase();
  $('choices').innerHTML=sectors.filter(s=>s.name.toLowerCase().includes(q)||s.id.includes(q)||key(s.name)===key(q)).map(s=>'<button class="choice" data-pair-choice="'+h(s.id)+'" '+(s.id===pairIds[1-picking]?'disabled':'')+'><span>'+h(s.name)+'</span><span class="dim">'+(s.id===pairIds[picking]?'当前选中':s.id===pairIds[1-picking]?'已在对比':s.id)+'</span><span>强度 '+num(s.strength)+'</span><span class="'+col(s.net)+'">'+(ok(s.net)?sign(s.net/1e8,2)+' 亿':'—')+'</span></button>').join('')||empty('没有匹配的题材')
 };
 update();$('topicInput').oninput=update;$('topicInput').focus();
 $('topicInput').onkeydown=e=>{if(e.key==='Enter')$('choices')?.querySelector('button:not(:disabled)')?.click()}
}
function savePair(){try{localStorage.setItem('market-pair-2',JSON.stringify(pairIds))}catch{}}
function selectSector(c){
 if(c===pairIds[1-picking])return;
 pairIds[picking]=c;savePair();$('dialog').close();sectorChart()
}
function drawDual(){
 const pair=ensurePair(),seq=++pairRequest;
 if(pair.length<2){
  $('legA').textContent=$('legB').textContent='暂无板块';$('sectorPlot').innerHTML=empty('暂无同日板块数据');chartMap.delete($('sectorPlot'));return
 }
 pair.forEach((s,i)=>{
  const value=mode==='money'?ok(s.net)?sign(s.net/1e8,2)+'亿':'—':num(s.strength);
  const node=$(i?'legB':'legA');
  node.innerHTML='<button style="--hue:'+colors[i]+'" data-picker="'+i+'" title="选择题材 · '+h(s.name)+'" aria-label="选择第'+(i+1)+'个题材，当前'+h(s.name)+'"><i class="swatch"></i><strong class="ell">'+h(s.name)+'</strong><i>'+svgIcon('down')+'</i><b>'+value+'</b></button>'
 });
 const draw=arr=>{
  const traces=arr.map((s,i)=>({name:s.name,c:colors[i],pts:Object.entries(s[mode]).filter(([k,v])=>k>='0930'&&k<=data.stamp&&ok(v)).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,mode==='money'?v/1e8:v])}));
  const el=$('sectorPlot');
  el.setAttribute('aria-label',pair.map(s=>s.name).join('与')+(mode==='money'?'主力净流入分时对比，单位亿元':'强度分时对比'));
  const gaps=traces.filter(l=>l.pts.length<2);
  if(gaps.length){el.innerHTML=empty(h(gaps.map(g=>g.name).join('、'))+' 暂无可比分时');chartMap.delete(el);return}
  plot(el,traces,{money:mode==='money'})
 };
 draw(pair);
 if(local||online||!data.stamp||data.stamp<='0930'||pair.every(s=>Object.keys(s[mode]).length>=minutes(data.stamp)+1))return;
 const day=data.day,stamp=data.stamp,ids=pairIds.join(',');
 fetch('/compare?day='+day+'&ids='+ids,{signal:AbortSignal.timeout(11000)}).then(r=>r.ok?r.json():null).then(r=>{
  if(!r||!dual||seq!==pairRequest||r.day!==day||r.stamp!==stamp||r.rows.map(x=>x.id).join(',')!==ids)return;
  draw(r.rows)
 }).catch(()=>{})
}
function methodNotes(){
 return '<p><strong>题材表现</strong><br>主概念口径，每只股票仅计一次。炸板率 = 未回封 / 全部触板。回封率 = 已回封 / 曾开板，分母为零时留空。5 分增速取涨停家数相对五个交易分钟前的变化率，同时显示净增家数。封单增减取板块内当前涨停股封单总额与五个交易分钟前的差值。≈ 表示按同日分钟末价估算家数，不估算封单额。</p>'+
 '<p><strong>题材内龙头和跟风</strong><br>同题材至少两股触板时，按当前涨停股中连板数最高、首封最早、封单最大依次选出一只规则龙头，其他触板股列为跟风。点击分组下的指标行查看表现。强度升降取五个交易分钟前的名次减当前名次，同分并列，历史不全不计算。</p>'+
 '<p><strong>回封观察</strong><br>近板指未回封股回到涨停所需涨幅小于 1%。主概念强度连续两个 5 分钟区间净增加记作走强。封单再现要求当日开板证据及 30 秒内腾讯盘口，最新价和买一同为涨停价、买量为正且无卖一。已回封股只跟踪最近 5 分钟的回封，持续显示代表最近盘口仍有挂单。标记“待核”时，部分盘口缺失或已过期。按封单再现、近板、题材走强优先，随后按距板由小到大。未回封与已回封状态以短线侠为准。仅作行情观察。</p>'
}
function bootInsights(){
 try{const chosen=JSON.parse(localStorage.getItem('market-pair-2'));if(Array.isArray(chosen)&&chosen.length===2)pairIds=chosen}catch{}
 $('themes').onclick=()=>{themeView=!themeView;$('upList').scrollTop=0;render()};
 $('watch').onclick=()=>{tab=tab==='watch'?'all':'watch';$('monitorList').scrollTop=0;monitoring();if(tab==='watch'&&mon.length)choose(mon[0],false)};
 $('compare').onclick=()=>{
  dual=!dual;$('compare').classList.toggle('on',dual);$('compare').setAttribute('aria-pressed',dual);render()
 };
 $('swap').onclick=()=>{pairIds.reverse();savePair();sectorChart()};
 setInterval(()=>{
  if(!data||local)return;
  if(base.some(s=>s.rebid&&!liveBid(s))){for(const s of base)if(s.rebid&&!liveBid(s)){s.rebid=null;s.bidTime=null}monitoring()}
 },1500)
}
initActions();bootInsights();sync();
