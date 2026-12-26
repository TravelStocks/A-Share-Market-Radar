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
 return {events,at:(i,title=source.title)=>output.get(title).states[start+i]||[]}
}
{
 const opposite=(j,i)=>i<100||i>=120?10:j<4?9.9:10.1;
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
 const {session:s,tape}=JSON.parse(z.gunzipSync(fs.readFileSync(path.join(__dirname,'../history/2026-12-22.json.gz'))));
 const r=require('./review-seed.json');
 const groups=r.groups.map(g=>({...g,stocks:g.stocks.filter(x=>!/^(30|68)/.test(x.code))}));
 const m=Three.compile(s,false,false,tape,groups),plans=new Map(r.plans.map(p=>[p.code,p]));
 const res=ThemeRisk.compile(m,Relay.compile(m,Three,plans));
 const e=res.events.find(e=>e.theme==='量子科技'&&e.kind==='疑似假修复');
 assert.equal(e.focus,'002268');assert.equal(e.time,'09:31:36');
 assert(res.groups.get('量子科技').states[e.i].some(s=>s.focus===e.focus))
}
console.log('Theme risk: independent breadth, confirmation, recovery, weak rebound, roles, gaps, replay and 12/22 tape passed.');
