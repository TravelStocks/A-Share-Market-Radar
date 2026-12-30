// Offline public-provider contract tests. No subscription, external or personal data.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'feeds.js'),'utf8');
const day='2026-12-30',old='2026-12-29';
const first={code:'600001',name:'样本甲',ftime:'09:25:00',etime:'09:39:12',price:11,zf:10,
  zhaban:1,lianban:'1',plate:'机器人',concept:'人形机器人+工业母机',ztyy:'样本原因'};
const broken={...first,code:'600002',name:'样本乙',etime:'',price:10.42,zf:4.2,zhaban:2,
  lianban:null,bannum:'首板',ftime:'09:37:10'};
const dt={c:'000333',m:0,n:'样本丙',p:9000,zdp:-10,lbt:92500,fba:8000000,days:2,oc:0};
const zt={c:first.code,n:first.name,p:11000,zdp:10,fbt:92500,lbt:93912,lbc:1,hybk:'设备'};
const zb={c:broken.code,n:broken.name,p:10420,zdp:4.2,ztp:11000,fbt:93710,zbc:2};
const live={date:day,result:'success',list:[first,broken]};
const opening={code:dt.c,name:dt.n,reason:['机器人'],lbinfo:'跌停2连板',t25:690,kdata:[9,9,9.42,9,10]};
const bid={date:day,yzcount:1,list:[opening,{...opening,code:'000334',lbinfo:'昨跌停首板',t25:0}]};
const count=n=>Array.from({length:257},(_,i)=>i<10?null:i===256?'95':String(n));
const pm={date:day,now:{ZT:count(37),DT:count(8),SBJS:count(31),LBJS:count(6)},last_now:{ZT:900}};
function mock(overrides={}){
  let now=Date.parse(day+'T10:00:00+08:00');
  const plans={ztlive_all:live,pmlive:pm,jjlive_dlimit:bid,ZT:[zt],ZB:[zb],DT:[dt],
    platelive_1:{date:day,series:{x:{value:{1000:3}}}},...overrides};
  const calls=[];
  const fetch=async(url,opts)=>{
    const u=new URL(url),file=u.pathname.split('/').at(-1).split('.')[0],kind=file.match(/^getTopic([A-Z]+)Pool$/)?.[1];
    calls.push(kind||file);
    assert.equal(opts.credentials,'omit');
    if(u.hostname==='datacenter-web.eastmoney.com')return Response.json({success:true,result:{pages:1,
      data:[{SECURITY_CODE:dt.c,BOARD_NAME:'机器人',IS_PRECISE:'1'}]}});
    const value=await plans[kind||file];
    if(!value)return new Response('',{status:503});
    if(kind)return Response.json({rc:0,data:{qdate:'20261230',tc:value.length,pool:value}});
    return Response.json(value);
  };
  const window={};
  vm.runInNewContext(src,{window,fetch,URLSearchParams,AbortController,setTimeout,clearTimeout,
    Date:class extends Date{static now(){return now}}});
  return {calls,get:async onSeals=>JSON.parse(JSON.stringify(await window.Feeds.pools(onSeals))),
    set:t=>{now=Date.parse(day+'T'+t+'+08:00')}};
}
(async()=>{
  for(const intraday of [true,false]){
    let release,notified=false;
    const slow=mock({ztlive_all:new Promise(resolve=>{release=resolve})});
    if(!intraday)slow.set('09:24:00');
    const result=slow.get(packet=>{notified=packet.seals.has(dt.c)});
    await new Promise(resolve=>setImmediate(resolve));
    const early=notified,started=slow.calls.includes('DT');
    release(live);await result;
    assert.equal(started,intraday,'before 09:25 the board fixes the session first');
    assert.equal(early,intraday,'independent intraday floor arrives before a blocked upper-limit feed');
    assert.equal(slow.calls.filter(k=>k==='DT').length,1)
  }
  const x=mock(),q=await x.get();
  assert.deepEqual(q.poolSources,{up:'短线侠',down:'东方财富'});
  assert.equal(q.day,day);assert.equal(q.up.length,2);
  const [a,b]=q.up;
  assert.equal(a.source,'短线侠');assert.equal(a.poolDay,day);
  assert.equal(a.plate,first.plate);assert.equal(a.reason,first.ztyy);
  assert.equal(a.first,first.ftime);assert.equal(a.last,first.etime);assert(a.sealed);assert.equal(a.boards,1);
  assert(!b.sealed);assert.equal(b.first,broken.ftime);assert.equal(b.boards,0);assert.equal(b.last,'');
  assert.equal(q.down[0].source,'东方财富');assert(q.down[0].auctionDown);
  assert.equal(q.marketLimits.stamp,'10:00');assert.equal(q.marketLimits.up,37);
  assert.equal(q.marketLimits.down,8);assert.equal(q.marketLimits.first,31);
  assert.deepEqual(q.marketLimits.auctionDown,[{code:dt.c,name:dt.n,day,source:'短线侠',
    time:'09:25:00',price:9,tags:['机器人']}]);
  await x.get();
  assert.equal(x.calls.filter(k=>k==='jjlive_dlimit').length,1);
  assert.equal(x.calls.filter(k=>k==='pmlive').length,1);
  x.set('13:00:01');assert.equal((await x.get()).marketLimits.stamp,'13:00');
  x.set('15:32:00');const last=(await x.get()).marketLimits;
  assert.equal(last.stamp,'15:00');assert.equal(last.up,95);assert.equal(last.first,null);
  assert.equal(x.calls.filter(k=>k==='jjlive_dlimit').length,1);
  const missing=await mock({DT:null}).get();
  assert.equal(missing.down,null);assert.equal(missing.marketLimits.down,8);
  assert.equal(missing.poolSources.down,'');
  const opened=await mock({DT:[]}).get();
  assert.equal(opened.marketLimits.auctionDown.length,1);assert.deepEqual(opened.down,[]);
  for(const bad of [{...dt,fba:0},{...dt,m:1},{...dt,lbt:110000},{...dt,zdp:1}]){
    const p=await mock({DT:[bad]}).get();
    assert.equal(p.down.length,0);assert(p.warnings.some(x=>x.includes('待核')));
  }
  const stale=await mock({ztlive_all:{...live,date:old},pmlive:{...pm,date:old},jjlive_dlimit:{...bid,date:old}}).get();
  assert.equal(stale.marketLimits,null);assert.equal(stale.day,day);
  assert(!stale.down[0].auctionDown);assert(stale.up.every(r=>r.source==='东方财富'&&r.industryOnly));
  for(const row of [{...first,ftime:'10:00:01'},{...first,ftime:'09:52:00'},{...first,name:'错误名称'},
                    {...first,code:'错误代码'},{...first,ftime:''}]){
    const p=await mock({ztlive_all:{...live,list:[row]}}).get();
    assert(!p.up.some(r=>r.source==='短线侠'));
  }
  const conflict=await mock({ZB:[zb,{...zb,c:first.code,n:first.name}]}).get();
  assert(!conflict.up[0].sealed);assert.equal(conflict.up[0].first,first.ftime);
  const uncertain=await mock({ztlive_all:{...live,list:[{...first,etime:''}]}}).get();
  assert(!uncertain.up[0].sealed);
  for(const row of [{...opening,t25:0},{...opening,lbinfo:'昨跌停首板'},{...opening,kdata:[10,9,9,9,10]}]){
    const p=await mock({jjlive_dlimit:{...bid,list:[row]}}).get();
    assert.equal(p.marketLimits.auctionDown,null);assert(!p.down[0].auctionDown);
  }
  const none=await mock({pmlive:null,jjlive_dlimit:null}).get();
  assert.equal(none.marketLimits,null);
  const pre=mock();pre.set('09:24:56');const early=await pre.get();
  assert.equal(early.marketLimits,null);assert(!pre.calls.includes('jjlive_dlimit'));
  assert(!early.up.length&&!early.down.length);
  console.log('DXX current day, auction separation, timed counts, first seal, broken boards, stale feeds, conflicts and fallback passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
