// Generate small public closing summaries alongside the archive. No browser,
// live requests, private edits or user storage is involved. Reuse the same
// roster, native 3 s observations and closing rules as a clean replay.
'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const data=f=>JSON.parse(read(f));
const names=data('stock-names.json'),seed=data('review-seed.json'),reviews=data('review-history.json');
const ReviewSource=new Function(read('review-source.js')+';return ReviewSource')();
const modules=['model','relay','discipline','cycle','theme-risk','phase-scan','watch','rhythm'];
const engine=new Function('ReviewSource','REVIEW_SEED','REVIEW_HISTORY','STOCK_NAMES','localStorage','location',
  modules.map(name=>read(name+'.js')).join('\n')+
  '\nreturn {Watch,Three,Relay,Cycle,ThemeRisk,PhaseScan,Rhythm}');
function summarize({version,session:s,tape},day){
  if(version!==1||s?.day!==day||s.stamp!=='15:00'||tape?.day!==day||
     !s.prevDay||s.prevDay>=day||s.review?.day!==s.prevDay)throw Error('Mismatched archive '+day);
  const prior=s.prevDay===seed.day?seed:reviews[s.prevDay];
  if(!ReviewSource.valid(s.review))throw Error('Invalid public roster '+day);
  const source=ReviewSource.archiveSource(s.prevDay,s.review,ReviewSource.valid(prior)?prior:null);
  const {Watch,Three,Relay,Cycle,ThemeRisk,PhaseScan,Rhythm}=engine(
    ReviewSource,source,{},names,{getItem:()=>null},{href:'https://radar.invalid/'});
  const groups=Watch.groups();
  const trades=Watch.plans().filter(p=>!p.executionDay||p.executionDay===day);
  const plans=new Map(trades.map(p=>[p.code,p]));
  const market=Three.compile(s,false,false,tape,groups,trades);
  const flows=Relay.compile(market,Three,plans,market.end);
  const cycle=Cycle.compile(market,s,flows,Three,market.end,{
    read:title=>({stage:Watch.policy(title,s.day,s.prevDay)})
  });
  const themes=ThemeRisk.compile(market,flows);
  const phases=PhaseScan.compile(market,flows,cycle,themes,{
    locked:(title,i)=>!!cycle.native.state(title,i)?.retreat||cycle.groups.get(title).policy.stage==='fall'
  });
  return groups.map(({title})=>{
    const phase=t=>PhaseScan.checkpoint(phases.groups.get(title),Three.index(Three.hms(t)));
    const {today:v}=Rhythm.scan(market,s,title,flows.groups.get(title).cores,Rhythm.CLOSE,false,phase,true);
    const {label,level,n,total}=v;
    return {title,label,level,n,total,avg:v.avg==null?null:+v.avg.toFixed(2),...(v.groupOnly?{groupOnly:true}:{})}
  })
}
if(require.main===module){
  for(const filename of process.argv.slice(2)){
    const day=path.basename(filename,'.json.gz');
    try{
      const entry=JSON.parse(zlib.gunzipSync(fs.readFileSync(filename)));
      console.log(JSON.stringify({day,rows:summarize(entry,day)}))
    }catch(e){console.error(day,e.message);process.exitCode=1}
  }
}
module.exports={summarize};
