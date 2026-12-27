// Compare every verifiable core's touches and repairs with the normal detector
// under all three integer polling offsets. Input is a sequence of snapshots,
// never the final day's limit pools or prices from a missing tape.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.join(__dirname,file));
const load=file=>JSON.parse(read(file));
const names=load('stock-names.json'),pub=load('review-history.json');
pub['2026-12-21']=load('review-seed.json');
const src=['model','relay','discipline','cycle','theme-risk','phase-scan','review-source'].map(f=>read(f+'.js')).join('\n');
const {Three,Relay,Discipline,Cycle,ThemeRisk,PhaseScan,ReviewSource}=new Function(src+
  ';return {Three,Relay,Discipline,Cycle,ThemeRisk,PhaseScan,ReviewSource}')();
const summary=[],failures=[];
function sample(line,rows,offset){
 const {base,open,down,up}=line,out={base,open,down,up,frames3:[],delays3:[],highFrom:'09:30:00'};
 let k=0,p=open||line.p[0],lo=p,hi=p;
 for(let i=0;i<=Three.last;i++){
   const delay=i===0||i===Three.mid+1||i===Three.mid||i===Three.last?0:offset;
   const t=Three.at(i)-delay;
   while(k<rows.length&&rows[k][0]<=t){
     p=rows[k++][1];lo=Math.min(lo,p);hi=Math.max(hi,p)
   }
   if(i===Three.last){
     p=line.p[241];lo=Math.min(lo,p);hi=Math.max(hi,p)
   }
   out.frames3[i]=p;out.delays3[i]=delay;
   if(down&&lo===down)out.downSeenAt??=Three.hms(t);
   if(up&&hi===up)out.upSeenAt??=Three.hms(t)
 }
 return out
}
// Independent reference on the generated quote stream. Use integer cents
// and a trailing minute of evidence, including the starting observation.
function verifyCore(result,g,c,line,m){
 const {day,offset}=result,down=Math.round(100*line.down),base=Math.round(100*line.base);
 let active=false,closed=false,seen=false;
 const segment=[],expected=[];
 for(let i=0;i<=Three.last;i++){
   const t=Three.at(i)-line.delays3[i],price=Math.round(100*line.frames3[i]),floor=price===down;
   const state=g.states[i].checks.find(r=>r.code===c);
   if(floor!==closed){
     expected.push([Three.hms(t),floor?seen?'再跌停':'跌停':'撬板']);
     if(floor){result[seen?'retouches':'firsts']++;active=seen=true}
     else result.breaks++;
     closed=floor
   }
   if(i===Three.mid+1||!active||100*(price-down)<base)segment.length=0;
   else segment.push(t);
   if(segment.length&&t-segment[0]>=60){result.repairs++;active=false}
   if(state.sealed!==floor||state.risk!==active||state.repaired!==(seen&&!active)){
     failures.push({day,offset,c,time:Three.hms(t),state,active,floor});break
   }
 }
 const observed=m.events.filter(e=>e.c===c&&e.j===2&&e.type==='board').map(e=>[e.time,e.kind]);
 assert.deepEqual(observed,expected,day+' '+c+' offset '+offset)
}
function audit(entry){
 const {day,prevDay}=entry;
 const {session:s,tape}=JSON.parse(z.gunzipSync(read('../history/'+day+'.json.gz')));
 const source=s.review||pub[prevDay];
 if(!source)return;
 assert.equal(source.day,prevDay);
 const groups=Discipline.roster(source.groups,names).map(g=>({...g,stocks:g.stocks.filter(r=>!/^(30|68)/.test(r.code))}));
 const plans=ReviewSource.plans(pub[prevDay],names).filter(p=>!p.executionDay||p.executionDay===day);
 const planMap=new Map(plans.map(r=>[r.code,r]));
 const eligible=new Set(groups.flatMap(g=>g.stocks.map(r=>r.code)));
 const tested=[...eligible].filter(c=>tape.stocks[c]?.length&&s.lines[c]?.open);
 if(!tested.length)return;
 const ref=new Map();
 for(const c of tested){
   const l=s.lines[c];
   if(!(l.down>0))continue;
   const t=l.open===l.down?34200:tape.stocks[c].find(([,v])=>v===l.down)?.[0]??(l.p[241]===l.down?54000:null);
   ref.set(c,t)
 }
 for(const offset of [0,1,2]){
   const lines=Object.fromEntries(tested.map(c=>[c,sample(s.lines[c],tape.stocks[c],offset)]));
   const replay={day,prevDay,stamp:'15:00',asof:'15:00:00',lines,yest:s.yest,up:[],down:[]};
   const m=Three.compile(replay,false,false,null,groups,plans),flows=Relay.compile(m,Three,planMap,m.end);
   const normal=Cycle.compile(m,replay,flows,Three,m.end);
   const late=Cycle.compile(m,replay,flows,Three,m.end,{read:()=>({stage:'range'})});
   const phases=PhaseScan.compile(m,flows,normal,ThemeRisk.compile(m,flows));
   const result={day,offset,eligible:eligible.size,tested:tested.length,firsts:0,retouches:0,breaks:0,repairs:0,
     full:{touch:0,clear:0},partial:{touch:0,unknown:0},unavailable:0,hits:[],phases:[]};
   const verified=new Set();
   for(const [theme,g] of late.groups){
     const monitored=g.monitors.filter(r=>ref.has(r.code));
     for(const {code} of monitored)if(!verified.has(code)){
       verified.add(code);verifyCore(result,normal.groups.get(theme),code,lines[code],m)
     }
     if(!monitored.length){result.unavailable++;continue}
     const full=monitored.length===g.monitors.length;
     const first=Math.min(...monitored.map(r=>ref.get(r.code)??Infinity));
     const i=g.states.findIndex(x=>x.lock);
     if(!Number.isFinite(first)){
       if(full)result.full.clear++;else result.partial.unknown++;
       if(i!==-1)failures.push({day,theme,offset,unexpected:g.states[i].lock});
       continue
     }
     (full?result.full:result.partial).touch++;
     const lock=g.states[i]?.lock,at=lock?Three.toSec(lock.time):null;
     const hit={theme,full,code:lock?.code,actual:Three.hms(first),seen:lock?.time,lag:at==null?null:at-first,indirect:!!lock?.observedOnly};
     result.hits.push(hit);
     if(i<0||at<first||at-first>5||ref.get(lock.code)==null||ref.get(lock.code)>at||
        !g.states.slice(i).every(x=>x.lock&&x.level===2&&!x.returning))
       failures.push({day,offset,...hit})
   }
   result.phases=phases.events.map(e=>[e.theme,e.kind,e.time]);
   if(day==='2026-12-22'||day==='2026-12-25'){
     const expected=day==='2026-12-22'?[['集体退潮','09:32:03','量子科技']]:
       [['核心回落','09:34:51','华为算力'],['回流启动','09:49:48','华为算力'],['强回流','09:50:06','华为算力'],
        ['题材分歧','09:50:39','华为算力'],['核心回落','09:51:48','华为算力'],['题材分歧','09:53:18','华为算力']];
     for(const [kind,time,theme] of expected){
       const found=(kind==='集体退潮'?normal.events:phases.events).find(e=>e.theme===theme&&e.kind===kind&&
         Three.toSec(e.time)-Three.toSec(time)===(3-offset)%3);
       (result.cases??=[]).push([kind,found?.time||'未检出']);
       if(!found)failures.push({day,offset,theme,kind,time});
       if(found&&kind==='强回流')assert.deepEqual(new Set(found.leaders.map(r=>r.code)),new Set(['000158','002261','600410']))
     }
   }
   summary.push(result)
 }
}
for(const item of load('../history/index.json'))audit(item);
for(const r of summary)console.log(r.day,r.offset,'verified',r.tested+'/'+r.eligible,'floor / retouch / open / repair',
  [r.firsts,r.retouches,r.breaks,r.repairs].join('/'),'full',r.full,'partial',r.partial,
  'lag',r.hits.map(x=>x.lag).join(','),'cases',JSON.stringify(r.cases||[]));
if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'stream-sweep.json'),JSON.stringify(summary,null,2));
assert(summary.length>=18);
assert(summary.some(r=>r.full.touch>0)&&summary.some(r=>r.full.clear>0));
assert.deepEqual(failures,[]);
