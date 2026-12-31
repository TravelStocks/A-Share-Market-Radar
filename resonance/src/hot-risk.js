// Evaluate the fixed morning roster using only the current and prior samples.
const HotRisk=(()=>{
 const num=Number.isFinite,epsilon=1e-9;
 // A carried chart value is usable for at most two live polls. Complete
 // historical change tapes (quality 4) intentionally hold a settled price.
 function stale(row,i,clock,captured=0,asof=clock.at(i)){
   const quality=row?.quality?.[i];
   if(!quality||quality===4)return false;
   const at=row.bucket?.[i];
   return at<captured||quality===3&&!(asof-at<=6)
 }
 function compile(market,clock,stocks,asof='',auctionStamp){
  const captured=asof?clock.toSec(asof):0;
  const roster=[...new Map(stocks.map(s=>[s.code,s])).values()];
  const events=[],states=[],memory=new Map(roster.map(s=>[s.code,{deep:false,floor:false,seen:false}]));
  const members=roster.map(s=>({s,r:market.byCode.get(s.code),m:memory.get(s.code),down:market.memberships.get(s.code)?.[2]}));
  const bySlot=new Map();
  for(const e of market.events||[]){
   if(!memory.has(e.c)||!['跌停','再跌停','撬板'].includes(e.kind)||e.i>market.end||
      asof&&clock.seconds(e.time||clock.times[e.i])<asof)continue;
   if(!bySlot.has(e.i))bySlot.set(e.i,[]);
   bySlot.get(e.i).push(e)
  }
  // The latest quote can precede a 3s / 10s close or be inside the
  // last live minute. Use the actual cutoff for both capture and alerts.
  const stamp=i=>i===market.end&&market.latest&&market.latest!==clock.seconds(clock.times[i])?
    market.latest:clock.times[i];
  let collectiveOn=false,broadHeld=false,rollingHeld=false;
  const note=(s,i,kind,change,reason,time)=>{
   // 09:30 is a chart coordinate. Only events lacking a vendor timestamp
   // may use the first time this tab actually observed them at auction.
   const seen=!i&&!time&&auctionStamp?.(s?.code||'',kind);
   if(seen)reason+=' · 竞价首次观测';
   return {hot:true,c:s?.code||'',name:s?.name||'',rank:s?.rank??null,i,
     time:time||seen||stamp(i),kind,change,reason,source:'同花顺人气前30 · '+reason}
  };
  for(let i=0;i<=market.end;i++){
   // The group cannot have signalled before its constituents were known.
   if(asof&&clock.seconds(stamp(i))<asof)continue;
   // An open chart cell has not yet reached its closing second.
   const now=i===market.end&&market.latest?clock.toSec(market.latest):clock.at(i);
   const snapshot={n:0,up:0,down:0,avg:null,deep:[],floors:[],unverified:[],collective:null};
   const at=bySlot.get(i),board=at?new Map():null;
   // Preserve verified seal/open/reseal changes even within one chart bucket.
   if(at)for(const e of at.slice().sort((a,b)=>clock.seconds(a.time).localeCompare(clock.seconds(b.time)))){
    const m=memory.get(e.c),s=roster.find(r=>r.code===e.c);
    if(e.kind==='撬板'){m.floor=false;board.set(e.c,e);continue}
    if(!m.floor){
     const hit=note(s,i,m.seen?'再跌停':'跌停',e.change,'已核实触及跌停价',e.time);
     // A chart coordinate or a pool-only observation cannot establish a
     // second live seal within the same bucket.
     if(!e.observedOnly&&/^\d\d:\d\d:\d\d$/.test(e.time))hit.timedFloor=true;
     events.push(hit);m.seen=true
    }
    m.floor=true;m.deep=true;board.set(e.c,e)
   }
   const k=clock.back(i);
   let sum=0,count=0,changeSum=0,changes=0,falling=0,missingDeep=0,missingFloors=0;
   let absentDown=0,absentFall=0,absentLoss=0,absentDelta=0;
   for(const {s,r,m,down} of members){
    const expired=stale(r,i,clock,captured,now),v=expired?null:r?.v[i];
    let floor=null;
    if(down&&down.first<=i){
     if(i===market.end&&down.unknown)floor=null;
     else if(expired||r?.quality?.[i]===0){
      if(board?.has(s.code))floor=board.get(s.code).kind!=='撬板'
     }
     else if(i===market.end&&typeof down.liveState==='boolean')floor=down.liveState;
     else if(num(down.p[i])&&down.limit>0)floor=clock.eq(down.p[i],down.limit);
     else if(board?.has(s.code))floor=board.get(s.code).kind!=='撬板';
    }else if(num(v))floor=false;
    if(floor===true){
     snapshot.floors.push(s.code);
     if(!m.floor){events.push(note(s,i,m.seen?'再跌停':'跌停',num(v)?v:null,'报价仍在跌停价'));m.seen=true}
     m.floor=true;m.deep=true
    }else if(floor===false)m.floor=false;
    if(floor===true||num(v)&&v<=-5+epsilon)snapshot.deep.push(s.code);
    // Unknown prices never count towards a warning. They also cannot prove
    // that a previously reported cluster of six/three has cleared.
    if(!num(v)&&floor!==true&&m.deep)missingDeep++;
    if(floor==null&&m.floor)missingFloors++;
    if((!num(v)&&floor!==true&&m.deep)||(floor==null&&m.floor))snapshot.unverified.push(s.code);
    if(num(v)){
     sum+=v;count++;snapshot.up+=v>epsilon?1:0;snapshot.down+=v<-epsilon?1:0;
     if(v>-4.5+epsilon)m.deep=false;
     if(v<=-5+epsilon&&!m.deep&&!board?.has(s.code)){
      events.push(note(s,i,'深水',v,'跌幅达到5%'));m.deep=true
     }
     m.last=v
    }else if(m.last<-epsilon){absentDown++;absentLoss+=m.last}
    const prior=k>=0&&num(v)&&!stale(r,k,clock)?r.v[k]:null;
    if(num(prior)){
     m.delta=v-prior;changeSum+=m.delta;changes++;if(m.delta<-epsilon)falling++
    }else if(m.delta<-epsilon){absentFall++;absentDelta+=m.delta}
   }
   snapshot.n=count;snapshot.avg=count?sum/count:null;
   const delta=changes?changeSum/changes:null;
   const broad=snapshot.down>=20&&snapshot.avg<=-2+epsilon;
   const rolling=falling>=20&&delta<=-1+epsilon;
   const cluster=snapshot.deep.length>=6||snapshot.floors.length>=3;
   if(broad||rolling||cluster){
    const reason=cluster?snapshot.deep.length+' 家深水，其中 '+snapshot.floors.length+' 家跌停':
     broad?snapshot.down+'/'+snapshot.n+'家下跌，均跌'+Math.abs(snapshot.avg).toFixed(2)+'%':
     '近5分'+falling+'/'+changes+'家回落，均降'+Math.abs(delta).toFixed(2)+'个百分点';
    const e=note(null,i,'集体负反馈',snapshot.avg,reason);
    e.name=(cluster?snapshot.deep.length:broad?snapshot.down:falling)+'/30 家';snapshot.collective=e;
    if(!collectiveOn)events.push(e)
   }
   // Only retain an existing episode if the lost negative contributors
   // could explain the change. Never include them in new alarms or averages.
   broadHeld=broad||broadHeld&&absentDown>0&&snapshot.down+absentDown>=20&&
     (sum+absentLoss)/(count+absentDown)<=-2+epsilon;
   rollingHeld=rolling||rollingHeld&&(changes<20||absentFall>0&&falling+absentFall>=20&&
     (changeSum+absentDelta)/(changes+absentFall)<=-1+epsilon);
   if(broad||rolling||cluster)collectiveOn=true;
   else if(snapshot.n>=20&&!broadHeld&&!rollingHeld&&
     snapshot.deep.length+missingDeep<6&&snapshot.floors.length+missingFloors<3)collectiveOn=false;
   snapshot.pending=collectiveOn&&!snapshot.collective;
   states[i]=snapshot
  }
  events.sort((a,b)=>a.i-b.i||clock.seconds(a.time).localeCompare(clock.seconds(b.time))||
   Number(b.kind==='集体负反馈')-Number(a.kind==='集体负反馈')||(a.rank??0)-(b.rank??0));
  return {events,states}
 }
 return Object.freeze({compile,stale})
})();
