// Re-run the production detectors against every dated archive. Requiring
// historical phase labels is a controlled scenario, never a claim about the
// user's discretionary classification of that day.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8'),data=f=>JSON.parse(read(f));
const code=['model','relay','discipline','cycle','theme-risk','phase-scan','phase-review','review-source','rhythm'].map(f=>read(f+'.js')).join('\n');
const mem=new Map(),localStorage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
const names=data('stock-names.json'),seed=data('review-seed.json'),reviews=data('review-history.json');
const {Three,Relay,Discipline,Cycle,ThemeRisk,PhaseScan,PhaseReview,ReviewSource,Rhythm}=new Function('localStorage','STOCK_NAMES','Date',code+
  ';return {Three,Relay,Discipline,Cycle,ThemeRisk,PhaseScan,PhaseReview,ReviewSource,Rhythm}')(localStorage,names,class extends Date{static now(){return Date.parse('2099-01-01')}});
const proofs=[],leaderProofs=[],rhythms=[];
const focus=['000158','002261','600410','002467'],cases=[];
const days=data('../history/index.json');
for(const item of days){
 const {day,prevDay}=item;
 const {session:s,tape}=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname,'../history',day+'.json.gz'))));
 assert.equal(s.day,day);assert.equal(tape.day,day);
 const published=prevDay===seed.day?seed:reviews[prevDay];
 const roster=s.review?{...published,...s.review}:published;
 if(roster)assert(ReviewSource.valid(roster),prevDay);
 if(s.review){
   assert.equal(s.review.day,prevDay);
   assert.deepEqual(Object.keys(s.review).sort(),['day','groups','url']);
   if(published){
     assert(ReviewSource.valid(published),prevDay);
     // Pre-migration archives carry every ladder member, name and role but
     // predate the separate stage and position columns. Compare the exact
     // archived schema, including order. New archives must match in full.
     const legacy=s.review.groups.every(g=>!('stage' in g)&&g.stocks.every(r=>!('stage' in r)&&!('position' in r)));
     const expected=legacy?published.groups.map(({title,stocks})=>({title,
       stocks:stocks.map(({code,name,role})=>({code,name,role}))})):published.groups;
     assert.deepEqual(s.review.groups,expected);
     for(const group of published.groups)if(group.stage)assert(group.stocks.every(r=>r.stage===group.stage));
   }
   const selected=[...new Set(s.review.groups.flatMap(g=>g.stocks.map(r=>r.code)).filter(c=>!/^(30|68)/.test(c)))];
   assert.deepEqual(item.review,{total:selected.length,ten:selected.filter(c=>tape.stocks[c]).length,
     minutes:selected.filter(c=>s.lines[c]).length});
 }
 const groups=Discipline.roster(roster?.groups||[],names).map(g=>({...g,stocks:g.stocks.filter(p=>!/^(30|68)/.test(p.code))}));
 const trades=ReviewSource.plans(roster,names).filter(p=>(!p.executionDay||p.executionDay===day)&&!/^(30|68)/.test(p.code));
 const status=focus.map(c=>tape.stocks[c]?.length?'tape':s.lines[c]?'minute':'none');
 assert.deepEqual(item.focus,Object.fromEntries(focus.map((c,i)=>[c,status[i]])));
 const m=Three.compile(s,false,false,tape,groups,trades),flows=Relay.compile(m,Three,new Map(trades.map(p=>[p.code,p])),m.end);
 for(const {title} of groups.slice(0,4)){
   const view=at=>Rhythm.scan(m,s,title,flows.groups.get(title).cores,at);
   const scan=at=>view(at).slots;
   const {slots:closed,today}=view(54000);
   assert.equal(view(53997).today,null);
   assert(today&&today.to===54000);
   if(today.dir)assert(today.n>=3&&today.k===today.expected);
   if(!today.expected)assert(today.level<=1);
   if(today.level===3)assert(today.count>=6&&today.dir*today.avg>=2&&today.dir*today.move.avg>=.5);
   if(day==='2026-12-29'&&title==='量子与网络安全')assert.deepEqual([today.dir,today.level],[1,3]);
   if(day==='2026-12-30'&&title==='量子与网络安全')assert.deepEqual([today.dir,today.level],[-1,1]);
   assert.equal(closed.length,9);
   for(let i=1;i<closed.length;i++){
     const {end}=Rhythm.stages[i];
     const atEnd=scan(end);
     assert.deepEqual(atEnd[i],closed[i],day+' / '+title+' / '+end);
     assert(atEnd.slice(i+1).every(v=>v.label==='未到'&&!v.points.length));
     assert.equal(scan(end-3)[i].to,end-3)
   }
   const checkpoints=closed;
   assert.equal(scan(34259)[2].label,'未到');
   assert.equal(scan(33899)[0].label,'待竞价');
   for(const v of checkpoints){
     if(v.level===3)assert(!v.partial&&v.k===v.expected&&v.n>=.8*v.total);
     if(v.dir)assert(v.n>=3&&2*v.k>=v.expected);
   }
   if(!checkpoints[0].verified&&checkpoints[0].dir)assert(checkpoints[0].estimated);
   rhythms.push({day,title,today:[today.label,today.level,today.n,today.total,today.count],slots:checkpoints.map(v=>[v.label,v.level,v.n,v.total,v.estimated,v.partial])})
 }
 const hw=groups.find(g=>g.stocks.some(p=>p.priority==='leader')).title;
 const normal=Cycle.compile(m,s,flows,Three,m.end);
 const pressure=ThemeRisk.compile(m,flows),phases=PhaseScan.compile(m,flows,normal,pressure);
 // Independent oracle over the raw dated tape, without using the grid,
 // chart sampling or PhaseReview's own observation lookup.
 function rawPrice(code,t){
   const changes=tape.stocks[code],l=s.lines[code];
   if(!changes?.length)return null;
   if(t===54000&&l.p?.[241]>0)return l.p[241];
   const prev=changes.findLast(([at])=>at<=t);
   if(t>=46800&&!(prev?.[0]>=46800))return null;
   return prev?.[1]??l.open??l.p?.[0]??null
 }
 for(const e of flows.events){
   if(!['核心急涨','核心急跌'].includes(e.kind)||!tape.stocks[e.c]?.length)continue;
   const at=Three.toSec(e.time),start=at-e.span,from=rawPrice(e.c,start),to=rawPrice(e.c,at);
   assert.equal(from,e.basePrice);
   assert.equal(to,e.triggerPrice);
   assert(e.span>=12&&e.span<=18);
   assert(tape.stocks[e.c].some(([t,p])=>t===at&&p===to)||at===54000&&s.lines[e.c].p?.[241]===to,
     'signal without an actual trade at '+day+' '+e.c+' '+e.time);
   assert(Math.abs(e.rate-100*(to-from)/from)<1e-8);
   assert(Math.abs(e.rate)>=.8-1e-8&&Math.abs(to-from)>=.03-1e-8);
   leaderProofs.push({day,theme:e.theme,code:e.c,name:e.name,kind:e.kind,time:e.time,start:Three.hms(start),
     from,to,rate:e.rate,span:e.span,grid:Three.hms(Three.at(Three.index(e.time,true)))})
 }
 const follow=PhaseReview.compile(m,normal,phases.events.concat(normal.events),'15:00:00');
 for(const entry of follow){
   for(const row of entry.stocks){
     const start=rawPrice(row.code,entry.t);
     assert.equal(row.base,start,day+'/'+entry.time+'/'+row.code);
     for(const [i,minutes] of [1,5,15].entries()){
       const t=entry.t+60*minutes;
       const end=t>(entry.t<=41400?41400:54000)?null:rawPrice(row.code,t);
       const expected=start&&end?100*(end-start)/start:null;
       const actual=row.changes[i];
       if(expected==null)assert.equal(actual,null);
       else assert(Number.isFinite(actual)&&Math.abs(expected-actual)<1e-8,day+'/'+entry.time+'/'+row.code+'/'+minutes)
     }
   }
   proofs.push({day,...entry})
 }
 const trio=phases.groups.get(hw).events;
 if(day==='2026-12-25'){
   const first=phases.groups.get('量子科技与AI安全').events;
   assert(first.some(e=>e.kind==='题材分歧'&&e.time==='09:30:48'));
   assert.match(first.find(e=>e.time==='09:30:51'&&e.kind==='核心回落')?.reason,/太极股份 9 秒 -1\.22%/)
 }
 if(status.slice(0,3).some(x=>x!=='tape'))assert.equal(trio.length,0,'No reconstructed ticks '+day);
 if(day==='2026-12-29'){
   const split=phases.groups.get('量子与网络安全').events.find(e=>e.time==='09:34:09'&&e.kind==='题材分歧');
   assert.match(split?.reason,/较 09:33:06 .*7\/12 只走强，3 只走弱 .*东信和平、神州信息、二六三/);
   assert.deepEqual(status,['tape','tape','tape','tape']);
   assert.deepEqual(trio.map(e=>[e.kind,e.time,e.focus]),[
     ['题材启动','09:30:30','600410'],['核心回落','09:30:48','000158'],
     ['题材启动','10:18:18','600410'],['回流启动','10:29:24','600410']
   ]);
   for(const e of [trio[0],trio[2],trio[3]])
     assert.deepEqual(new Set(e.leaders.map(r=>r.code)),new Set(focus.slice(0,3)));
   assert.match(trio[1].reason,/常山北明 15 秒 -0\.82%/);
   assert.match(trio[3].reason,/急涨核心 1 只，需 2 只/);
   const base=Three.toSec('10:28:45'),k=Three.index('10:28:45');
   assert(pressure.groups.get(hw).states[k-1].some(e=>e.kind==='疑似分流'));
   assert(!pressure.groups.get(hw).states.slice(k,trio[3].i+1).some(a=>a?.length));
   assert.match(trio[3].reason,/分流缓解后核心同步走强 · 较 10:28:45/);
   const change=(code,t)=>rawPrice(code,t)/rawPrice(code,base)-1;
   const at=Three.toSec(trio[3].time);
   for(let t=base;t<at;t++)assert(focus.slice(0,3).some(c=>change(c,t)<.004));
   for(const c of focus.slice(0,3))assert(change(c,at)>=.004);
   assert.deepEqual(focus.slice(0,3).filter(c=>change(c,at)>=.008),['600410']);
   assert(!phases.groups.get(hw).states.some(x=>x?.kind==='强回流'))
 }
 const events=normal.events.filter(e=>e.theme.includes('量子')&&['集体退潮','题材退潮','核心跌停'].includes(e.kind));
 const hits=focus.map(c=>{
   const line=s.lines[c];if(!line?.down)return null;
   const row=m.byCode.get(c);
   if(!row)return null;
   return row.raw.find(q=>Three.eq(q.price,line.down))?.time||null
 });
 const lockTimes=[];
 // Real, fully covered groups with a delayed rear. Audit the first
 // follower quorum separately from the later group qualification.
 function checkChain(title,code,first,spread,followers,start,drop){
   const relay=flows.groups.get(title),ph=phases.groups.get(title);
   assert(m.groups.get(title)[3].every(r=>r.history));
   const lead=relay.events.find(e=>e.kind==='核心急涨'&&e.c===code&&e.time===first);
   const step=relay.events.find(e=>e.kind==='跟涨扩散'&&e.c===code&&e.time===spread);
   assert(lead&&step);
   assert.deepEqual(step.followers.map(x=>x.code),followers);
   assert.equal(step.age,Three.toSec(spread)-Three.toSec(first));
   const begun=ph.events.find(e=>e.kind==='回流启动'&&e.time===start);
   assert(begun.reason.includes(first+' '+lead.name+'先动，'+step.age+' 秒后跟涨扩散'));
   assert.equal(ph.states[Three.index(drop)].kind,'核心回落');
   assert.equal(ph.states[Three.index(drop)].focus,code);
   assert(!ph.events.some(e=>e.kind==='强回流'&&e.time>=first&&e.time<=drop));
 }
 if(day==='2026-12-25'||day==='2026-12-28'){
   const quantum=day==='2026-12-25';
   const [area,code,peak,from,drop,to]=quantum?
     ['量子科技与AI安全','002268','09:33:54',27.53,'09:34:06',27.29]:
     ['锂电池','600293','09:30:39',3.44,'09:30:45',3.41];
   const g=phases.groups.get(area);
   for(const [time,price] of [[peak,from],[drop,to]])assert(tape.stocks[code].some(([t,p])=>t===Three.toSec(time)&&p===price));
   const hit=g.events.find(e=>e.kind==='核心回落'&&e.time===drop);
   assert.equal(hit.focus,code);
   assert(hit.reason.includes(((to/from-1)*100).toFixed(2)+'%'));
   if(quantum){
     for(const time of ['09:37:15','09:38:06'])assert(g.events.some(e=>e.kind==='题材分歧'&&e.time===time))
   }else{
     assert(!g.events.some(e=>e.kind==='回流启动'&&e.time==='09:31:39'));
     assert(g.events.some(e=>e.kind==='核心回落'&&e.time==='09:31:57'&&e.focus==='002882'));
     assert(g.events.some(e=>e.kind==='题材分歧'&&e.time==='09:32:00'))
   }
 }
 if(day==='2026-12-21'){
   // The :37 off-grid update in 海汽集团 cannot, on its own, restart
   // an older split by shifting the common comparison to :39.
   const distinct=phases.groups.get('海南自贸港').events.filter(e=>e.kind==='题材分歧').map(e=>e.time);
   for(const at of ['09:31:48','09:32:15'])assert(distinct.includes(at),at+' must remain a separate warning');
   checkChain('海南自贸港','002163','09:32:12','09:33:03',['002320','000566','002693','000955'],'09:33:09','09:33:21');
   const row=m.byCode.get('002163');
   assert.deepEqual([row.p[66],row.p[67]],[7.33,7.26]);
   assert(!flows.groups.get('海南自贸港').states[56],'the lead was below half of its new peak')
 }
 if(day==='2026-12-25'){
   // Verified via the dated page directory and every underlying print.
   // A price unchanged since morning must still have an afternoon anchor.
   for(const [code,price] of Object.entries({'002101':10.66,'002212':8.47,'002104':13.43,'002242':30})){
     const changes=tape.stocks[code];
     assert.deepEqual(changes.at(-1),[46800,price]);
     assert(changes.at(-2)[0]<46800&&changes.at(-2)[1]===price);
     assert.equal(m.byCode.get(code).bucket[Three.mid+1],46800)
   }
   // These five executions were flat at the reopen, before an actual
   // change three seconds later. Do not carry forward a morning price.
   for(const [c,v] of Object.entries({'002261':23.4,'002086':7.14,'002432':64.4,'603122':11.69,'000559':11.85})){
     const tapeRows=tape.stocks[c],i=tapeRows.findIndex(([t])=>t>=46800);
     assert.deepEqual(tapeRows[i],[46800,v]);
     assert.equal(tapeRows[i-1][1],v);
     assert.equal(tapeRows[i+1][0],46803);
     if(m.byCode.has(c))assert.equal(m.byCode.get(c).bucket[Three.mid+1],46800)
   }
   for(const [area,when] of [['机器人','14:51:45'],['量子科技与AI安全','13:25:36']]){
     const group=phases.groups.get(area);
     assert(group.events.some(e=>e.kind==='题材分歧'&&e.time===when),area+' afternoon split')
   }
   checkChain('消费与老周期','000888','09:30:18','09:30:39',['002086','002242'],'09:30:45','09:30:54');
   assert.deepEqual(m.groups.get('消费与老周期')[3].map(r=>[r.p[15],r.p[18]]),[[7.48,7.61],[30.59,30.73],[19.58,19.34]])
 }
 // Audit each core independently. One unrepaired peer can suppress a
 // theme-level recovery even after this particular name has recovered.
 function checkRepair(code,first,start,finish){
   const group=[...normal.groups.values()].find(g=>g.monitors.some(r=>r.code===code));
   const at=t=>group.states[Three.index(t)].checks.find(c=>c.code===code);
   assert(at(first).sealed&&at(first).risk);
   assert.equal(at(start).elapsed,0);assert(at(start).holding);
   for(let i=Three.index(first);i<Three.index(finish);i++){
     const item=at(Three.times[i]);assert(item.risk&&!item.repaired,day+' '+code+' '+Three.times[i])
   }
   assert.equal(at(Three.hms(Three.toSec(finish)-3)).elapsed,57);
   assert(at(finish).repaired&&!at(finish).risk)
 }
 for(const stage of ['range','fall']){
   const opts={read:title=>({stage:title===hw?stage:''})};
   const late=Cycle.compile(m,s,flows,Three,m.end,opts),states=late.groups.get(hw).states;
   const first=states.findIndex(x=>x.lock);
   if(first>=0){
     assert(!states.slice(0,first).some(x=>x.lock));
     assert(states.slice(first).every(x=>x.level===2&&x.lock&&!x.returning),'day lock '+day);
     lockTimes.push(states[first].lock.time);
      if(day==='2026-12-17'){
        const lock=states[first].lock,record=follow.find(e=>e.focus===lock.code&&e.kind==='核心跌停');
        assert.equal(lock.code,'600797');
        assert.equal(lock.time,'14:33:19');
        assert(!tape.stocks[lock.code]&&s.down.some(r=>r.code===lock.code&&r.last===lock.time));
        assert(lock.observedOnly&&record.observedOnly,'a last seal is not a first-touch timestamp')
      }
      if(day==='2026-12-25')assert.equal(states[first].lock.observedOnly,false);
     if(day==='2026-12-22'){
       assert.equal(states[first].lock.code,'600410');
       assert.equal(states[first].lock.time,'10:33:00');
       assert(states[first].lock.observedOnly,'minute-only floor has no exact first print')
     }
     const after=PhaseScan.compile(m,flows,late,ThemeRisk.compile(m,flows)).groups.get(hw);
     assert(!after.events.some(x=>x.i>=first&&x.kind!=='题材分歧'));
   }
 }
 if(day==='2026-12-22'){
   checkRepair('000158','13:02:57','13:09:36','13:10:36');
   assert.equal(hits[3],'09:32:03');
   assert(events.some(e=>e.time==='09:32:03'&&e.kind==='集体退潮'&&e.focus==='002467'&&e.level===1));
   assert(events.some(e=>e.time==='09:45:00'&&e.kind==='题材退潮'&&e.level===2));
   assert.equal(hits[0],'13:02:57');
   assert.equal(lockTimes.length,2)
 }
 if(day==='2026-12-24')checkRepair('000721','09:30:57','09:32:09','09:33:09');
 if(day==='2026-12-28'){
   assert.deepEqual(status,['tape','tape','tape','tape']);
   assert.equal(item.review.total,29);assert.equal(item.review.ten,item.review.total);
   const q='量子科技与网络安全';
   assert.equal(hits[3],'09:35:39');
   assert(events.some(e=>e.theme===q&&e.time==='09:35:39'&&e.kind==='集体退潮'&&e.focus==='002467'&&e.level===1));
   assert(events.some(e=>e.theme===q&&e.time==='09:51:09'&&e.kind==='题材退潮'&&e.level===2));
   const restart=trio.find(e=>e.kind==='回流启动'&&e.time==='10:27:15');
   assert.deepEqual(new Set(restart.leaders.map(r=>r.code)),new Set(focus.slice(0,3)));
   assert.match(restart.reason,/仅 1\/3 只高于昨收/);
   assert(!trio.some(e=>e.kind==='强回流'))
 }
 if(day==='2026-12-25'){
   checkRepair('002467','09:35:54','09:37:21','09:38:21');
   assert(normal.groups.get(hw).states.slice(Three.index('14:16:42')).every(x=>x.checks.find(c=>c.code==='000158').risk));
   assert(tape.stocks['000559']?.length);
   assert.equal(item.review.ten,item.review.total);
   assert(phases.events.some(e=>e.theme==='机器人'&&e.kind==='题材分歧'&&e.time==='09:30:12'));
   const q='量子科技与AI安全',slot=Three.index('09:38:42'),state=normal.native.state(q,slot);
   assert(state.checks.some(c=>c.code==='002467'&&c.repaired&&!c.risk));
   assert.equal(state.deepWatch.code,'002467');
   assert.equal(state.deepWatch.rate.toFixed(2),'-6.56');
   assert(!phases.groups.get(q).events.some(e=>e.i===slot&&e.kind==='回流启动'));
   assert(phases.groups.get(q).events.some(e=>e.time==='09:30:39'&&e.kind==='回流启动'));
   assert.deepEqual(status,['tape','tape','tape','tape']);
   assert.equal(hits[0],'14:16:42');assert.deepEqual(lockTimes,['14:16:42','14:16:42'])
   assert.deepEqual(trio.slice(0,5).map(e=>[e.kind,e.time]),[['水下修复','09:34:27'],['核心回落','09:34:51'],
     ['回流启动','09:49:48'],['强回流','09:50:06'],['题材分歧','09:50:39']]);
   const [bounce,firstDrop,restart,strong,split]=trio;
   assert.equal(firstDrop.focus,'000158');
   assert.match(firstDrop.reason,/常山北明 9 秒 -1\.36%/);
   assert.match(split.reason,/华胜天成 \+1\.70%、常山北明 -0\.84%/);
   const hwPhase=phases.groups.get(hw);
   assert(restart.recovering&&!strong.recovering);
   assert(hwPhase.reversals[Three.index('09:50:00')]);
   assert(!hwPhase.reversals[Three.index('09:50:03')]);
   assert.match(hwPhase.states[Three.index('09:50:03')].reason,/广度守稳 6\/9 秒/);
   assert.match(hwPhase.states[Three.index('09:51:27')].reason,/急涨核心 1 只，需 2 只/);
   assert(trio.some(e=>e.kind==='题材分歧'&&e.time==='09:53:18'));
   const turn=trio.find(e=>e.kind==='核心回落'&&e.time==='09:51:48');
   assert.equal(turn?.focus,'000158');
   assert.equal(m.byCode.get(turn.focus).p[turn.i-5],17.98);
   assert.equal(m.byCode.get(turn.focus).p[turn.i],17.83);
   assert.match(turn.reason,/常山北明 15 秒 -0\.83%/);
   assert.deepEqual(new Set(strong.leaders.map(r=>r.code)),new Set(focus.slice(0,3)));
   // Assertions below use later observations only for evaluation.
   // They must never enter the trigger criteria.
   assert(focus.slice(0,3).every(c=>m.byCode.get(c).p[bounce.i+20]<m.byCode.get(c).p[bounce.i]));
   assert(focus.slice(0,3).every(c=>m.byCode.get(c).p[restart.i+20]>m.byCode.get(c).p[restart.i]));
 }
 const row={day,groups:groups.length,hw,status,hits,lock:lockTimes[0],quantum:events.map(e=>[e.kind,e.time]),
   signals:trio.map(e=>[e.kind,e.time]),phases:phases.events.map(e=>[e.theme,e.kind,e.time])};
 cases.push(row);console.log(day,status.join('/'),hits.join('/'),row.lock||'-',JSON.stringify(row.signals),JSON.stringify(row.quantum),row.phases.length)
}
const title='华为算力',day='2026-12-25';
Discipline.set(day,title,false,{stage:'range'});
Discipline.options(day,false,true).remember(title,{day,time:'14:16:42',code:'000158',stage:'range'});
Discipline.set(day,title,false,{stage:'rise',lock:null});
assert.equal(Discipline.get(day,title,false).lock.code,'000158');
assert.equal(Discipline.get(day,title,true).lock,null);
assert.equal(Discipline.get('2026-12-28',title,false).lock,null);
assert.equal(Discipline.get('2026-12-28',title,false).stage,'');
const opt=Discipline.options(day,false,true);
opt.remember('分笔核对',{day,time:'10:00:03',code:'000158',stage:'fall',observedOnly:true});
opt.remember('分笔核对',{day,time:'10:00:01',code:'000158',stage:'fall',observedOnly:false});
opt.remember('分笔核对',{day,time:'10:00:05',code:'000158',stage:'rise',observedOnly:false});
assert.deepEqual(Discipline.get(day,'分笔核对',false).lock,{day,time:'10:00:01',code:'000158',stage:'fall',observedOnly:false});
if(process.env.RADAR_SHOTS){
 fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'rhythm-evidence.json'),JSON.stringify(rhythms,null,2));
 fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'leader-evidence.json'),JSON.stringify(leaderProofs,null,2));
 fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'dated-cases.json'),JSON.stringify(cases,null,2));
 fs.writeFileSync(path.join(process.env.RADAR_SHOTS,'phase-evidence.json'),JSON.stringify(proofs,null,2))
}
console.log('Leader times verified against real dated trades',leaderProofs.length,'off grid',leaderProofs.filter(x=>x.time!==x.grid).length);
console.log('Date-bounded theme signals verified against raw price changes',proofs.length);
console.log('Dated coverage, replay, limit timestamps, same-day lock, next session and archive isolation passed.');
