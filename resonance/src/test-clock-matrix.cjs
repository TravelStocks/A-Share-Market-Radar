// Feed the dated tape to the real stream and its HTTP decoder. Different
// exchange clocks per stock, fixed response costs, no browser paint timing.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture,Three,Discipline,names,cases}=require('./benchmark-stream.cjs');
const {rig,watchRig}=require('./test-priority-stream.cjs');
const {codes}=require('./core-prints.cjs');
async function exercise([day,time,title,kind],offsets,variant,background=false,phaseLag=0,delay=1250,participants,options={}){
 const ids=participants||(day==='2026-12-25'?codes:['002467','002017','000555']);
 const lags=Object.fromEntries(ids.map((c,i)=>[c,offsets[i]]));
 const frozen=variant==='frozen';
 const lead=frozen?5600:phaseLag?5750+phaseLag*1000:3400;
 if(phaseLag)for(const c of Object.keys(fixture(day,time).saved.lines))lags[c]=phaseLag;
 const brief=variant==='short'||variant==='noTarget';
 const data=fixture(day,time,{lags,complete:!brief||kind==='强回流',clipped:brief,
   recentHistory:!!participants&&!brief}),{target,saved}=data;
 const groups=Discipline.roster(data.review.groups,names);
 for(const group of groups)group.stocks=group.stocks.filter(r=>!/^(30|68)/.test(r.code));
 const group=groups.find(g=>g.title===title);
 const plans=new Map((phaseLag||participants?data.review.plans:[]).filter(p=>!/^(30|68)/.test(p.code)&&
   (!p.executionDay||p.executionDay===day)).map(p=>[p.code,p]));
 const chart=background?groups.find(g=>g.title!==title).title:title;
 const rows=Object.keys(saved.lines).map(code=>({code,name:names[code]}));
 const events=[],probes=[],w=watchRig(),stage=kind==='周期禁做'?'range':'';
 const replay={day,saved,quote(at,sym,c,f){
   let t=target+3*Math.floor((at-lead+phaseLag*1000)/3000);
   if(frozen&&(options.frozenCodes||ids).includes(c))t=Math.min(t,target-6);
   const x=data.prints[c]?.find(p=>p.t===t),l=saved.lines[c];
   if(!x)return '';
   const stamp=day.replaceAll('-','')+Three.hms(t-(lags[c]||0)).replaceAll(':','');
   Object.assign(f,{2:c,3:x.price,4:l.base,5:l.open,30:stamp,33:x.high,34:x.low,47:l.up,48:l.down});
   return 'v_'+sym+'="'+f.join('~')+'";'
 }};
 const x=rig({rows,replay,offset:(target-36000)*1000-lead,wait:90000,delay:()=>delay,
   onPaint(s,stream,at){
     if(!at)return;
     for(const e of w.run(s,stream,background||phaseLag||participants?groups:[group],chart,stage,plans))if(e.theme===title)
       events.push({time:e.time,kind:e.kind,detected:at-lead,focus:e.focus,leaders:e.leaders?.map(r=>r.code),
         ...(brief?{paired:e.pairedDrop?.kind,upgrade:e.upgrade,reason:e.reason,plan:e.planLabel,
           repaired:!!e.repairedAt,discard:w.RiskWatch.discard(e)}:{})})
   }});
 x.useTrades((c,tick,now)=>{
   probes.push([c,now-lead]);
   const rows=data.trades[c].filter(([u])=>u<=target+Math.floor((now-lead)/1000)&&
     !(variant==='noTarget'&&c==='002368'&&u===target));
   if(variant&&c==='000158'){
     if(variant==='deepTrade')rows.push([target-1,'09:49:47',17.50]);
     if(variant==='conflict')rows.push([target,'09:49:48',17.51]);
     rows.sort((a,b)=>a[0]-b[0])
   }
   const page=rows.filter(([u])=>!(variant==='missing'&&c==='000158'&&u===target))
     .map(([,t,p],i)=>[i,t,p].join('/')).reverse();
   if(variant==='broken'&&c==='000158')page.push('broken');
   return options.trades?options.trades(c,page,target,now-lead):page
 });
 await x.until(lead+7600);x.stream.stop();
 assert.deepEqual(x.exceptions,[]);
 const matches=events.filter(e=>e.kind===kind&&Math.abs(Three.toSec(e.time)-target)<6);
 return {day,time,title,kind,lags,matches,probes,chart,phaseLag,delay,plans:[...plans.keys()],...(participants?{events}:{})}
}
async function main(){
 const details=[],misses=[],shifted=[];
 const background=process.env.CHECK_OTHER==='1';
 for(const item of cases){
   if(process.env.CHECK_TIME&&item[1]!==process.env.CHECK_TIME)continue;
   const results=[];
   for(let j=process.env.ONLY_PHASE?27:0;j<31;j++){
     const delays=[j%3,Math.floor(j/3)%3,Math.floor(j/9)];
     const phaseLag=j<27?0:1+(j-27)%2;
     const r=await exercise(item,delays,null,background,phaseLag,j<29?1250:90);
     assert.equal(r.chart!==r.title,background);
     const [e]=r.matches;
     results.push((e?.time||'-')+'/'+(e?.detected||'-'));
     if(r.matches.length!==1||e.time!==item[1]||e.detected<0||e.detected>5000||
        r.kind==='集体退潮'&&e.focus!=='002467'||
        ['强回流','回流启动'].includes(r.kind)&&!codes.every(c=>e.leaders?.includes(c)))misses.push(r);
     if(phaseLag)shifted.push(r);else details.push(r)
   }
   console.log(item[1],item[3],results.reduce((acc,k)=>({...acc,[k]:(acc[k]||0)+1}),{}))
 }
 // Only an independently verified repeated quote may stop counting
 // as a second deep-water trade. A real print at :47 still blocks.
 for(const mode of ['deepTrade','conflict','missing','broken']){
   const test=await exercise(cases[2],[1,0,0],mode,background);
   assert(!test.matches.some(e=>e.time===test.time||e.detected<=5000),mode)
 }
 if(!process.env.CHECK_TIME&&!process.env.ONLY_PHASE){
   const frozen=[];
   for(const i of [2,3,4,6]){
     const item=cases[i],r=await exercise(item,[0,0,0],'frozen',background);
     const [e]=r.matches;
     assert(r.matches.length===1&&e.time===item[1]&&e.detected>0&&e.detected<8000,JSON.stringify(r));
     if(i<4)assert(codes.every(c=>e.leaders.includes(c)));
     frozen.push(r)
   }
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,
     background?'frozen-background.json':'frozen.json'),JSON.stringify(frozen));
   assert.equal(details.length,216);
   assert.equal(shifted.length,32);
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,
     background?'clock-phase-background.json':'clock-phase.json'),JSON.stringify(shifted));
   if(process.env.RADAR_SHOTS)fs.writeFileSync(path.join(process.env.RADAR_SHOTS,
     background?'clock-background.json':'clock-matrix.json'),JSON.stringify(details))
 }
 assert.equal(misses.length,0,JSON.stringify(misses.slice(0,2)));
}
module.exports={exercise};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
