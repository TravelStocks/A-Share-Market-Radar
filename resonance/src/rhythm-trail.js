// Follow verified trading-day links, not weekdays or the last five
// appearances of a theme. A missing day must break a run.
const RhythmTrail=(()=>{
 const date=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&
   new Date(x).toISOString().slice(0,10)===x;
 const clean=x=>x.trim().replace(/\s+/g,'').toUpperCase();
 const family=x=>/^(?:量子(?:科技|通信|安全|计算)?|网安|网络(?:信息)?安全|数字经济|数字安全|AI安全)$/.test(x);
 function digital(title){
   const tokens=clean(title).split(/[与和及、+＋／/·]/);
   return tokens.every(family)
 }
 function matches(title,rows){
   const exact=rows.filter(r=>clean(r.title)===clean(title));
   if(exact.length===1)return exact;
   // Prefer the same basket over a broad family. Keep independently
   // published quantum and network groups on separate lines.
   const names=rows.map(r=>r.title);
   const resolved=BoardScope.resolve(title,names);
   const same=rows.find(r=>r.title===resolved);
   if(same)return [same];
   if(!digital(title))return [];
   const possible=rows.filter(r=>digital(r.title));
   if(possible.length===1){
     const candidate=possible[0].title;
     if(!BoardScope.combined(title)&&!BoardScope.combined(candidate)&&
        family(clean(title))&&family(clean(candidate)))return [];
     return possible
   }
   if(!BoardScope.combined(title)&&family(clean(title))){
     const quantum=clean(title).includes('量子');
     return possible.filter(r=>r.title.includes('量子')===quantum)
   }
   return possible
 }
 // A joint ladder (e.g. 机器人与稀土) is a reference, not another
 // standalone observation. Require a named theme, never a substring.
 function related(title,rows){
   const key=t=>clean(t).split(/[与和及、+＋／/·]/).find(x=>['机器人','消费','AI应用'].includes(x));
   const k=key(title);
   return k?rows.filter(r=>key(r.title)===k):[]
 }
 function valid(r){
   return r&&typeof r.title==='string'&&r.title.trim()&&r.title.length<=120&&
     (['分歧','回流'].includes(r.label)&&[1,2,3].includes(r.level)||
      ['持平','待核'].includes(r.label)&&r.level===0)&&
     Number.isInteger(r.n)&&Number.isInteger(r.total)&&r.n>=0&&r.n<=r.total&&
     (r.avg===null&&r.label==='待核'||Number.isFinite(r.avg))&&
     (!r.level||r.n>=3&&r.n>=.6*r.total&&(!r.groupOnly||r.level===1))
 }
 function series(catalog,day,previous,title){
   const cells=[];
   let cursor=previous||catalog.get(day)?.prevDay,limit=day;
   for(let i=0;i<5;i++){
     if(!date(cursor)||cursor>=limit){
       cells.unshift({day:'',rows:[],missing:'缺档'});cursor=null;continue
     }
     const e=catalog.get(cursor),list=e?.rhythm;
     const ready=Array.isArray(list)&&list.length>0&&list.length<=4&&list.every(valid)&&
       new Set(list.map(r=>r.title)).size===list.length;
     const same=ready?matches(title,list):[];
     const rows=ready&&!same.length?related(title,list):same;
     cells.unshift({day:cursor,rows,joint:rows.length>0&&!same.length,missing:!e?'缺档':!ready?'待核':!rows.length?'未列入':''});
     limit=cursor;cursor=e?.prevDay
   }
   let count=0,kind='';
   for(let i=4;i>=0;i--){
     const rows=cells[i].rows,r=rows[0];
     if(cells[i].joint||rows.length!==1||!r.level||kind&&kind!==r.label)break;
     kind=r.label;count++
   }
   return {cells,count,kind}
 }
 const makeMap=entries=>new Map(entries.filter(e=>date(e?.day)).map(e=>[e.day,e]));
 let catalog=makeMap(RHYTHM_DAYS),painted='',update,openedDay='',fallback=true;
 function accept(entries){
   if(entries.some(e=>Array.isArray(e.rhythm))){catalog=makeMap(entries);fallback=false}
   painted='';
   if(s&&reviewMode)draw()
 }
 function draw(){
   const day=s.day,previous=s.prevDay||catalog.get(day)?.prevDay;
   const key=JSON.stringify([day,previous,theme]);
   if(key===painted)return;
   painted=key;
   if(!historical){
     if(openedDay&&openedDay!==day)update?.();
     openedDay=day
   }
   const {cells,count,kind}=series(catalog,day,previous,theme);
   const last=cells[4];
   const latest=last.missing||(last.joint?'合组':last.rows.length>1?'分列':last.rows[0].label);
   const run=count>=2?'连续'+count+'日'+kind:'上日'+latest;
   const hint=count<2?'':kind==='回流'?' · 留意盘中转分歧':' · 观察核心能否带动回流';
   const label=r=>(['','弱','中','强'][r.level])+r.label;
   const direction=r=>r?.label==='分歧'?-1:r?.label==='回流'?1:0;
   const short=d=>d?d.slice(5).replace('-','/'):'—';
   let bars='<span class="trailLead"><b>近5日 '+icon('right',12)+'</b><small>'+run+'</small></span>';
   let details='<p>'+esc(theme)+' · '+run+hint+'</p>';
   for(const {day:d,rows,joint,missing} of cells){
     const r=rows.length===1?rows[0]:null;
     const text=missing||(r?label(r)+(joint?'*':''):rows.length+'组分列');
     const info=(joint?'合组参考 · ':'')+rows.map(x=>x.title+' '+label(x)+' '+pct(x.avg)).join(' / ');
     bars+='<span class="trailDay" data-dir="'+direction(r)+'" title="'+esc(d+' '+(info||missing))+'">'+
       '<time>'+short(d)+'</time><b>'+text+'</b></span>';
     if(!rows.length)details+='<div class="trailMissing">'+esc(d||'日期未知')+'　'+
       (missing==='未列入'?'该日复盘前四未列此题材':missing==='待核'?'收盘定调待核':'缺少交易日档案')+'</div>';
     for(const row of rows){
       const href='?date='+d+'&amp;at=15:00:00&amp;'+new URLSearchParams({theme:row.title});
       details+='<a href="'+href+'" target="_blank" rel="noopener" data-dir="'+direction(row)+'" title="新标签页查看当日收盘">'+
         '<time>'+short(d)+'</time><span>'+esc(row.title)+(joint?'（合组）':'')+'</span><b>'+label(row)+'</b><strong class="'+sign(row.avg)+'">'+pct(row.avg)+'</strong>'+
         '<small>'+(row.groupOnly?'仅组内 · ':'')+row.n+'/'+row.total+' 只</small><span>回放 ↗</span></a>'
     }
   }
   set('trailSummary',bars);
   const note=cells.some(c=>c.joint)?'* 合组仅供对照，不计入连续天数。':'';
   set('trailDetails',details+'<small>'+note+'按当日复盘前四的原名单计算，涨跌幅为等权均值，不含本机编辑。分列、缺档或待核会中断计数。'+
     (fallback?'当前显示内置归档。':'')+'</small>')
 }
 return {draw,accept,series,matches,refreshWith:fn=>{update=fn}}
})();
