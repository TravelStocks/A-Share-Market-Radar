const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),z=require('node:zlib');
const {Three,Ten,Model,Relay,ThemeRisk}=new Function(['model','relay','theme-risk'].map(name=>
 fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')).join('\n')+';return {Three,Ten,Model,Relay,ThemeRisk}')();
const stocks=Array.from({length:12},(_,i)=>({code:String(600000+i),name:'标的'+i,core:i===0}));
const source={title:'原组',stocks:stocks.slice(0,4)},peer={title:'对照',stocks:stocks.slice(4,8)};
const day='2026-12-22';
function scan(prices,{start=0,end=140,groups=[source,peer],config={},clock=Three,delay=0}={}){
 const lines={};
 for(const [j,r] of stocks.entries()){
   const frames3=[],delays3=[];
   for(let n=0;n<=end;n++){
     frames3[start+n]=prices(j,n);
     delays3[start+n]=n?delay:0
   }
   lines[r.code]={frames3,delays3,base:10}
 }
 const asof=Three.hms(Three.at(start+end)-delay);
 const s={day,lines,stamp:asof.slice(0,5),asof,up:[],down:[],yest:[]};
 const m=Three.compile(s,false,false,null,groups);
 const flows=Relay.compile(m,clock,new Map(),clock.index(asof,true));
 const {events,groups:output}=ThemeRisk.compile(m,flows,config);
 return {events,at:(i,title=source.title)=>output.get(title).states[start+i]||[],
   progress:(i,title=source.title)=>output.get(title).progress[start+i]}
}
const allSignals=scan;
{
 // A group-wide decline now also warns on core and rear selling. Isolate
 // this test's original independent 5-minute divergence clock.
 const scan=(...args)=>{
   const r=allSignals(...args),split=e=>e.kind==='疑似分流';
   return {events:r.events.filter(split),at:(...key)=>r.at(...key).filter(split)}
 };
 const opposite=(j,i)=>i<100||i>=120?10:j<4?9.9:10.1;
 assert.deepEqual(allSignals(opposite).events.map(e=>[e.kind,e.i]),[['退潮加速',100],['疑似分流',105]]);
 const x=scan(opposite);
 assert.equal(x.at(104).length,0);
 assert.equal(x.at(105)[0].kind,'疑似分流');
 assert.equal(x.at(105)[0].since,'09:35:15');
 assert.equal(x.at(105)[0].peer,'对照');
 assert.equal(x.at(105,'对照').length,0);
 assert.equal(x.at(129).length,1);assert.equal(x.at(130).length,0);
 assert.equal(x.events.length,1);
 assert.equal(scan(opposite,{config:{gap:2.1}}).events.length,0);
 assert.equal(scan(opposite,{config:{gap:2}}).events.length,1);
 assert.equal(scan(opposite,{end:105,delay:2}).events.length,0,'not 15 seconds yet');
 assert.equal(scan(opposite,{end:106,delay:2}).events.length,1);
 const noRise=(j,i)=>j<4?opposite(j,i):10;
 assert.equal(scan(noRise).events.length,0);
 assert.equal(scan((j,i)=>j<4||j===4?opposite(j,i):10).events.length,0);
 const missing=(j,i)=>i>=102&&i<=104&&j<2?null:opposite(j,i);
 assert.equal(scan(missing).events[0].i,110,'require a continuous confirmation');
 const outage=scan((j,i)=>i>=115&&i<=130&&j>=4?null:opposite(j,i),{end:145});
 assert(outage.at(130)[0].unknown);
 assert.equal(outage.at(140).length,1);assert.equal(outage.at(141).length,0);
 // Remove all common names before deciding. Three independent names per
 // side are still needed even when the raw roster looks broad enough.
 const mixed=peer.stocks.slice();
 assert.equal(scan(opposite,{groups:[source,{...peer,stocks:[stocks[0],stocks[1],...mixed]}]}).events.length,0);
 const shared=[source,{...peer,stocks:[stocks[0],...mixed]}];
 assert.equal(scan((j,i)=>!j?10:opposite(j,i),{groups:shared}).events.length,1);
 // A morning-to-afternoon gap must not supply either five-minute endpoint.
 assert.equal(scan(opposite,{start:Three.mid-99}).events.length,0);
 assert.equal(scan(opposite,{start:Three.mid-103}).events.length,0);
 for(const end of [104,105,110,119,130]){
   const part=scan(opposite,{end});
   assert.deepEqual(part.events,x.events.filter(e=>e.i<=end));
   assert.deepEqual(part.at(end),x.at(end))
 }
}
{
 // Core starts from -3%. Two names surge only after the alert.
 const path=(j,i)=>!j?(i<5?9.7:9.8):(i>=27&&j<3)?10.05:10;
 const x=scan(path);
 assert.equal(x.at(24).length,0);
 assert.equal(x.at(25)[0].kind,'疑似假修复');
 assert.equal(x.at(25)[0].since,'09:31:15');assert.equal(x.at(25)[0].focus,stocks[0].code);
 assert.equal(x.at(31).length,1);assert.equal(x.at(32).length,0);
 assert.equal(x.events.length,1);
 for(const end of [4,5,24,25,27,32]){
   const part=scan(path,{end});
   assert.deepEqual(part.events,x.events.filter(e=>e.i<=end));
   assert.deepEqual(part.at(end),x.at(end))
 }
 for(const clock of [Ten,Model])assert.deepEqual(scan(path,{clock}).events,x.events);
 assert.equal(scan(path,{config:{wait:30}}).events[0].i,15);
 assert.equal(scan(path,{config:{wait:90}}).events.length,0);
 const overlapping=scan((j,i)=>j?10:i<5?9.5:i<35?9.6:9.7,{config:{wait:180}});
 assert.deepEqual(overlapping.events.map(e=>e.i),[65],'later core move cannot delay an earlier check');
 assert.equal(scan((j,i)=>!j?path(j,i)+.3:10).events.length,0,'no weakness');
 const rebound=(j,i)=>!j?path(j,i):j<3&&i>=6?10.04:10;
 const fading=scan((j,i)=>!j?path(j,i):i<6?10:i===6?10.30:10.05);
 assert.equal(fading.progress(6).up,3);
 assert.equal(fading.progress(7).up,0);
 assert.equal(fading.events[0].kind,'疑似假修复');
 assert.equal(scan(rebound).events.length,0,'sufficient followers');
 assert.equal(scan((j,i)=>!j?path(j,i):j<3&&i>=5?10.05:10).events.length,0,'simultaneous breadth');
 const reversal=scan((j,i)=>!j&&i>=15?9.74:rebound(j,i));
 assert.match(reversal.events[0].reason,/回吐过半/);
 const sparse=(j,i)=>j>1&&i>=8?null:path(j,i);
 assert.equal(scan(sparse).events.length,0);
 const lost=(j,i)=>j>1&&i>=8&&i<=17?null:path(j,i);
 assert.equal(scan(lost).events.length,0,'outage cannot generate a failed follow');
 const active=scan((j,i)=>j>1&&i>=26&&i<=40?null:path(j,i));
 assert(active.at(40)[0].unknown);assert.equal(active.at(45).length,1);assert.equal(active.at(46).length,0);
 const roles=source.stocks.map((r,j)=>j===1?{...r,core:true}:r);
 const roleTest=scan(rebound,{groups:[{...source,stocks:roles}]});
 assert.match(roleTest.events[0].reason,/1\/2/,'other cores cannot count as followers');
 assert.equal(scan(path,{groups:[{...source,stocks:source.stocks.slice(0,2)}]}).events.length,0);
 assert.equal(scan(path,{start:Three.mid-12}).events.length,0,'no lunch confirmation');
 assert.equal(scan(path,{delay:2}).events[0].i,25);
}
{
 // The 15 and 30 second observations come from real, eligible rear
 // quotes. An isolated rise requires a sustained decline, not silence.
 const isolated=(j,i)=>!j&&i>=5?10.1:j>0&&j<3&&i>=7?9.96:10;
 const x=scan(isolated);
 assert.equal(x.progress(4),undefined);
 assert.equal(x.progress(9).stage,0);
 assert.equal(x.progress(10).stage,15);
 assert.equal(x.progress(10).kind,'孤立拉升');
 assert.equal(x.progress(15).stage,30);
 assert.equal(x.progress(15).age,30);
 assert.equal(x.progress(15).down,2);
 assert.equal(x.progress(15).up,0);
 assert.equal(x.progress(15).n,3);
 assert.equal(x.progress(15).needed,2);
 assert.equal(x.progress(15).name,stocks[0].name);
 assert.deepEqual(x.at(24),[]);
 assert.equal(x.progress(25).wait,60);
 assert.equal(x.progress(26),undefined);
 assert.deepEqual(x.events.map(e=>[e.kind,e.focus,e.i]),[['孤立拉升',stocks[0].code,25]]);
 assert.equal(x.at(60)[0].since,'09:31:15');
 assert.equal(scan(isolated,{config:{wait:30}}).events[0].time,'09:30:45');
 assert.equal(scan(isolated,{config:{wait:15}}).events.length,0,'12 seconds below is too short');
 const delayed=scan(isolated,{delay:2});
 assert.equal(delayed.events[0].time,'09:31:13');
 for(const end of [5,9,10,15,24,25,26]){
   const part=scan(isolated,{end,delay:2});
   assert.deepEqual(part.events,delayed.events.filter(e=>e.i<=end));
   assert.deepEqual(part.progress(end),delayed.progress(end))
 }
 for(const clock of [Ten,Model])assert.deepEqual(scan(isolated,{clock}).events,x.events);
 const fallingLate=scan((j,i)=>j>0&&i<21?10:isolated(j,i));
 assert.equal(fallingLate.events.length,0,'a last-second dip is not sustained weakness');
 const thin=scan((j,i)=>j===2?10:isolated(j,i));
 assert.equal(thin.events.length,0);
 const otherCore=source.stocks.map((s,j)=>j===2?{...s,core:true}:s);
 assert.equal(scan(isolated,{groups:[{...source,stocks:otherCore}]}).events.length,0);
 const weak=scan((j,i)=>j?isolated(j,i):isolated(j,i)-.3);
 assert.deepEqual(weak.events.map(e=>e.kind),['疑似假修复'],'do not alert twice');
 assert.equal(scan((j,i)=>j===1&&i>=10?10.05:j===2&&i>=10?null:j?10:i>=5?9.8:9.7).events.length,0,
   'a missing name that can make the quorum is inconclusive');
 const uncertain=scan((j,i)=>j>2?null:isolated(j,i),{groups:[{...source,stocks:stocks.slice(0,5)}]});
 assert.equal(uncertain.progress(25).unknown,true);
 assert.equal(uncertain.events.length,0,'half the roster falling with the other half unknown is not proven isolation');
 const gap=scan((j,i)=>j>1&&i>=8&&i<15?null:isolated(j,i));
 assert.equal(gap.progress(10).unknown,true);
 assert.equal(gap.progress(15).kind,'跟随待核');
 assert.equal(gap.events.length,0,'a late recovery cannot fill the gap');
 const lift=scan((j,i)=>j>0&&j<=2&&i>=27?10.05:isolated(j,i));
 assert.equal(lift.at(31)[0].kind,'孤立拉升');assert.equal(lift.at(32).length,0);
 const broad=scan((j,i)=>!j?isolated(j,i):j<=2&&i>=5?10.04:10);
 assert.equal(broad.progress(10).kind,'跟涨扩散');assert.equal(broad.events.length,0)
}
{
 // Simultaneous selling is excluded from Relay's lagging followers;
 // danger is still visible here at the original 3s timestamp.
 const selling=(j,i)=>i>=5&&i<20?(!j?9.9:j<=2?9.96:10):10;
 const x=scan(selling);
 assert.deepEqual(x.events.map(e=>[e.kind,e.time]),[['退潮加速','09:30:15']]);
 assert.equal(x.progress(5).down,2);
 assert.equal(x.progress(5).kind,'退潮加速');
 assert.equal(x.at(24)[0].kind,'退潮加速');
 assert.equal(x.at(25).length,0);
 const later=scan((j,i)=>j&&i<9?10:selling(j,i));
 assert.equal(later.events[0].i,9);
 assert.equal(scan((j,i)=>j===2?10:selling(j,i)).events.length,0);
 const recovered=scan((j,i)=>!j&&i>=7?10:j&&i<10?10:selling(j,i));
 assert.equal(recovered.events.length,0,'reversed core cannot sponsor a later drop');
 const outage=scan((j,i)=>j>1&&i>=8&&i<=25?null:selling(j,i));
 assert.equal(outage.at(25)[0].unknown,true);
 assert.equal(outage.at(30)[0].kind,'退潮加速');assert.equal(outage.at(31).length,0);
 const afternoon=scan((j,i)=>j&&i<11?10:selling(j,i),{start:Three.mid-9});
 assert.equal(afternoon.events.length,0,'no cross-lunch follow-through')
}
{
 const {session:s,tape}=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname,'../history/2026-12-22.json.gz'))));
 const r=require('./review-seed.json');
 const groups=r.groups.map(g=>({...g,stocks:g.stocks.filter(x=>!/^(30|68)/.test(x.code))}));
 const m=Three.compile(s,false,false,tape,groups),plans=new Map(r.plans.map(p=>[p.code,p]));
 const res=ThemeRisk.compile(m,Relay.compile(m,Three,plans));
 const e=res.events.find(e=>e.theme==='量子科技'&&e.kind==='疑似假修复');
 assert.equal(e.focus,'002268');assert.equal(e.time,'09:31:36');
 const progress=res.groups.get('量子科技').progress;
 assert.equal(progress[Three.index('09:30:51')].stage,15);
 assert.equal(progress[Three.index('09:31:06')].stage,30);
 assert.equal(progress[e.i].up,0);assert.equal(progress[e.i].n,4);
 assert(res.groups.get('量子科技').states[e.i].some(s=>s.focus===e.focus))
}
console.log('Theme risk: breadth, recovery, 15/30s progress, divergence, selling, gaps, replay and 12/22 tape passed.');
