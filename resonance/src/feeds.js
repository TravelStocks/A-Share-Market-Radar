/* Browser-only public feeds. Derived from TravelStocks/A-Share-Market-Radar online adapters.
   A missing pool is null, not an empty pool. Do not infer limit prices from nominal percentages. */
(() => {
  "use strict";
  const soft = p => p.catch(() => null);
  const txt = x => typeof x === 'string' ? x.trim() : '';
  const unique = a => [...new Set(a.map(txt).filter(s => s && !/^-+$/.test(s)))];
  const num = v => (typeof v === 'number' || txt(v)) && Number.isFinite(+v) ? +v : null;
  const pos = x => num(x)>0 ? +x : null;
  const count = x => Number.isSafeInteger(num(x)) && +x>=0 ? +x : 0;
  const yuan = x => pos(x) ? +x/1000 : null;
  const validCode = c => typeof c==='string' && /^(?:[03468]\d|92)\d{4}$/.test(c);
  const today = () => new Date(Date.now()+28800000).toISOString().slice(0,10);
  function dayKey(day) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0,10)!==day || day>today() || new Date(day).getUTCDay()%6===0)
      throw Error('无效交易日');
    return day.replace(/-/g,'');
  }
  function symbol(code) {
    if (!validCode(code)) throw Error('无效股票代码');
    return (/^(4|8|92)/.test(code)?'bj': code[0]==='6'?'sh':'sz')+code;
  }
  function hms(raw) {
    let t = String(raw||'');
    if (/^\d{5,6}$/.test(t)) t = t.padStart(6,'0').replace(/(..)(..)(..)/,'$1:$2:$3');
    return /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(t) && t!=='00:00:00'?t:'';
  }
  async function read(url, ms=4800, mode='json') {
    if (ms<=0) throw Error('请求超时');
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, {credentials:'omit', mode:'cors', cache:'no-store',
        referrerPolicy:'no-referrer', signal:ctl.signal});
      if (!r.ok) throw Object.assign(Error('HTTP '+r.status),{status:r.status});
      if (mode==='json') return await r.json();
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (mode==='gbk') return new TextDecoder('gbk').decode(bytes);
      if (bytes[0]===31 && bytes[1]===139) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return await new Response(stream).json();
      }
      return JSON.parse(new TextDecoder().decode(bytes));
    } finally { clearTimeout(timer); }
  }
  const chunks = (arr,n) => Array.from({length:Math.ceil(arr.length/n)},(_,i)=>arr.slice(i*n,i*n+n));
  async function parallel(items, workers, task) {
    let next=0;
    await Promise.all(Array.from({length:Math.min(items.length,workers)},async()=>{
      while (next<items.length) await task(items[next++]);
    }));
  }
  // Tencent session dates are exchange dates. Quote timestamps may be after 15:00.
  const tape = (sym,api='day',ms=4300) => read('https://web.ifzq.gtimg.cn/appstock/app/'+api+'/query?code='+sym,ms)
    .then(x=>x?.code===0?x.data?.[sym]:undefined);
  // The intraday endpoint includes a separate, exchange-timed snapshot.
  // A minute close, chart low or previous session is never a floor quote.
  function floorSnapshot(stock,code,day,sym,key,minute=false) {
    const qt=stock?.qt?.[sym];
    const session=minute?stock?.data:Array.isArray(stock?.data)?stock.data[0]:null;
    if(!Array.isArray(qt)||qt[2]!==code||typeof qt[30]!=='string'||!/^\d{14}$/.test(qt[30])||
       ![3,4,33,34,47,48].every(i=>/^\d+(?:\.\d+)?$/.test(qt[i]))||
       qt[30].slice(0,8)!==key||session?.date!==key||!Array.isArray(session?.data))return;
    const time=hms(qt[30].slice(8)),price=pos(qt[3]),prev=pos(qt[4]),up=pos(qt[47]),down=pos(qt[48]);
    if(!time||!down||price!==down||!(up>prev&&prev>down)||pos(qt[34])!==down||
       pos(qt[33])<price||pos(qt[33])>up)return;
    return {day,code,time,price,prev,up,down,low:price,backup:true}
  }
  async function floorQuote(code,day) {
    const key=dayKey(day),sym=symbol(code);
    return floorSnapshot(await tape(sym,'day',2000),code,day,sym,key)
  }
  async function minuteFloor(code,day) {
    // The other envelope uses one session object. Only its timestamped
    // qt vector is evidence. It can be present even with no chart bars.
    const key=dayKey(day),sym=symbol(code);
    return floorSnapshot(await tape(sym,'minute',2000),code,day,sym,key,true)
  }
  // Only swap today's chart readers after two different symbols actually
  // time out and return dated bars from the alternate endpoint. Neither
  // floor verification nor historical requests use this short preference.
  let minuteDelay;
  async function minute(code,day,onFloor) {
    const key=dayKey(day),sym=symbol(code);
    const current=day===today(),alternate=current&&minuteDelay?.day===day&&Date.now()<minuteDelay.until;
    let timedOut=false,transient=0;
    for (const api of alternate?['minute','day']:['day','minute']) {
      const start=Date.now();
      let stock;
      try{stock=await tape(sym,api)}
      catch(error){
        if([401,403,429].includes(error?.status))throw error;
        const timeout=!error?.status&&(error?.name==='AbortError'||Date.now()-start>=4300);
        if(timeout||error?.name==='TypeError'||[502,503,504].includes(error?.status))transient++;
        if(current&&api==='day'&&!alternate&&timeout)timedOut=true;
        continue
      }
      if(onFloor){
        const q=floorSnapshot(stock,code,day,sym,key,api==='minute');
        if(q)onFloor(q)
      }
      const rows=Array.isArray(stock?.data)?stock.data:[stock?.data];
      const s=rows.find(x=>String(x?.date)===key);
      if (!Array.isArray(s?.data)) continue;
      const qt=stock.qt?.[sym]||[];
      const live=qt[2]===code && String(qt[30]).slice(0,8)===key;
      const prev=pos(s.prec)||(live?pos(qt[4]):null);
      if (!prev) continue;
      const byMinute=new Map();
      for (const row of s.data) {
        const [t,p]=String(row).trim().split(/\s+/);
        if (/^\d\d[0-5]\d$/.test(t) && pos(p) &&
           ((t>='0930' && t<='1130') || (t>='1300' && t<='1500')))
          byMinute.set(t.slice(0,2)+':'+t.slice(2),+p);
      }
      const points=[...byMinute].sort(([a],[b])=>a<b?-1:a>b?1:0);
      if (points.length) {
        if(current&&api==='day'&&minuteDelay?.day===day)minuteDelay=null;
        if(timedOut&&api==='minute'&&day===today()){
          const now=Date.now(),last=minuteDelay;
          const repeated=last?.day===day&&last.code!==code&&now-last.at<15000;
          minuteDelay={day,code,at:now,until:repeated?now+30000:0}
        }
        return {code,day,prev,limitUp:live?pos(qt[47]):null,limitDown:live?pos(qt[48]):null,points}
      }
    }
    // Empty or wrong-date charts are not a network outage. Neither is a
    // single failed endpoint followed by a valid but empty response.
    throw Object.assign(Error(code+' 缺少 '+day+' 同日分时'),{transient:transient===2});
  }
  // One page only. Tencent reports newest first and usually echoes the date
  // but not the symbol. Retain sequence order for trades sharing a second.
  async function recent(code,day) {
    const key=dayKey(day),sym=symbol(code);
    const params=new URLSearchParams({code:sym,limit:100,direction:1});
    const res=await read('https://web.ifzq.gtimg.cn/appstock/app/dealinfo/getMingxiV2?'+params,4300);
    const d=res?.data;
    if (res?.code!==0 || String(d?.date)!==key || !Array.isArray(d?.data) || d.data.length>100 ||
        [d.symbol,d.code].some(c=>c!=null && c!==sym && c!==code))
      throw Error(code+' 成交明细交易日、代码或格式异常');
    const trades=[],page=[];
    for (const row of d.data) {
      const [seq,time,price]=txt(row).split('/');
      if (!/^\d+$/.test(seq) || !Number.isSafeInteger(+seq) || !time || hms(time)!==time ||
          !/^\d+(?:\.\d+)?$/.test(price) || !pos(price)) continue;
      page.push([+seq,time]);
      if ((time>='09:30:00'&&time<='11:30:00') || (time>='13:00:00'&&time<='14:57:00'))
        trades.push([time,+price,+seq]);
    }
    trades.sort((a,b)=>a[0]===b[0]?a[2]-b[2]:a[0]<b[0]?-1:1);
    // A known adverse trade is still useful on a damaged page. Such a
    // page cannot certify the absence of a dip between two snapshots.
    page.sort((a,b)=>a[0]-b[0]);
    const count=d.data.length,complete=page.length===count&&page.every(([seq,time],i)=>
      !i||seq===page[i-1][0]+1&&time>=page[i-1][1]);
    return {code,day,count,complete,points:trades.map(([time,price])=>[time,price])};
  }
  async function quotes(codes,day,{workers=3,onBatch,recovery,onSettled,onDenied,onMissing,markOmitted=false}={}) {
    const key=dayKey(day),syms=[...new Set(codes.map(symbol))],out={};
    async function fetchBatch(batch,timeout,replacement=false) {
      let body;
      try {body=await read('https://qt.gtimg.cn/q='+batch.join(','),timeout,'gbk')}
      catch(error){
        // Never retry rate limits, access denials or other client errors.
        if(error.status&&error.status<500){onDenied?.(error.status);return []}
        // A reset or early 5xx settles before the slow-request timer.
        // The caller may still verify the last known quote independently.
        if(!replacement)onMissing?.(batch.map(sym=>sym.slice(2)));
        return batch
      }
      finally{if(!replacement&&onSettled)onSettled(batch.map(sym=>sym.slice(2)))}
      recovery?.arrived?.();
      const part={},seen=new Set(),blank=[];
      for (const [,sym,row] of body.matchAll(/v_([a-z]{2}\d{6})="([^"]*)"/g)) {
        // An explicit but old, suspended or malformed record is not a
        // dropped symbol. Do not retry it or use it to advance the clock.
        seen.add(sym);
        if(!row&&batch.includes(sym)){blank.push(sym.slice(2));continue}
        const f=row.split('~'), code=f[2], stamp=f[30]||'', time=hms(stamp.slice(8));
        if (f.length<49 || !batch.includes(sym) || code!==sym.slice(2) || stamp.slice(0,8)!==key ||
            stamp.length!==14 || !time || !pos(f[3]) || !pos(f[4])) continue;
        part[code]={code,day,name:txt(f[1]),price:+f[3],prev:+f[4],open:pos(f[5]),high:pos(f[33]),low:pos(f[34]),
          up:pos(f[47]),down:pos(f[48]),time,
          bid:pos(f[9]),bidLots:num(f[10]),ask:num(f[19]),askLots:num(f[20])};
      }
      const missing=batch.filter(sym=>!seen.has(sym));
      if(missing.length&&!replacement)onMissing?.(missing.map(sym=>sym.slice(2)));
      // A scheduled batch queued behind another one has no retry. Let
      // the trade checker know about blanks and genuinely absent rows,
      // but never promote a rejected date or a denied request to a blank.
      if(markOmitted&&Object.keys(part).length)blank.push(...missing.map(sym=>sym.slice(2)));
      Object.assign(out,part);
      if(onBatch&&(Object.keys(part).length||blank.length))onBatch(part,replacement,blank);
      return missing
    }
    await parallel(chunks(syms,80),Math.min(3,Math.max(1,workers)),async batch=>{
      const missing=await fetchBatch(batch,recovery?.timeout||4800);
      if(!missing.length||!recovery)return;
      // The first request has settled. Valid rows already reached the
      // detector. A single retry can use only the rest of this poll.
      const remaining=recovery.reserve(missing.map(sym=>sym.slice(2)));
      if(remaining>0)await fetchBatch(missing,remaining,true)
    });
    return out;
  }

  // qdate is the provider's latest trading date even when requesting a historical ZT list.
  async function east(kind,day,anchor=day) {
    const date=dayKey(day), latest=dayKey(anchor);
    const path=kind==='YZ'?'getYesterdayZTPool':'getTopic'+kind+'Pool';
    const rows=new Map(), until=Date.now()+5600;
    let expected;
    for (let page=0; page<20; ++page) {
      const params=new URLSearchParams({ut:'7eea3edcaed734bea9cbfc24409ed989',dpt:'wz.ztzt',
        Pageindex:page,pagesize:200,sort:kind==='DT'?'lbt:asc':kind==='YZ'?'zdp:desc':'fbt:asc',date});
      const res=await read('https://push2ex.eastmoney.com/'+path+'?'+params,Math.min(4000,until-Date.now()));
      const d=res?.data;
      if (res?.rc!==0 || !d || ![latest,date].includes(String(d.qdate)) ||
          !Array.isArray(d.pool) || !/^\d+$/.test(String(d.tc))) throw Error('东财交易日或数据格式异常');
      if (!page) expected=+d.tc;
      if (expected!==+d.tc) throw Error('东财股池分页总数变化');
      for (const s of d.pool) {
        if (!validCode(s?.c) || !txt(s.n) || !pos(s.p)) throw Error('东财股池明细异常');
        if (kind==='DT'&&rows.has(s.c))throw Error('东财跌停池重复记录');
        rows.set(s.c,s);
      }
      if (rows.size===expected) return rows;
      if (!d.pool.length) break;
    }
    throw Error('东财股池分页不全');
  }
  // One market-wide request, shared by the ordinary pool refresh and
  // both priority lanes. No watchlist is sent. Never retry a denial.
  const poolInterval=3000;
  let downRead,downPause=0;
  const floorRefreshAt=day=>downRead?.day===day?downRead.refreshAt:undefined;
  function floorPool(day){
    const start=Date.now();
    if(day!==today()||start<downPause)return Promise.resolve(null);
    if(downRead?.day===day&&(downRead.busy||start-downRead.start<poolInterval))return downRead.task;
    const request={day,start,busy:true};
    request.task=east('DT',day).then(rows=>{
      const seals=new Map();
      for(const [code,r] of rows){
        // lbt is the last seal only. Price units are thousandths of
        // yuan. Never infer a timestamp or use the pool as a trade tape.
        const time=Number.isSafeInteger(r.lbt)&&hms(r.lbt);
        if(!time||!/^([03]|6)/.test(code)||r.m!==(code[0]==='6'?1:0)||
           !Number.isSafeInteger(r.p)||!Number.isFinite(r.zdp)||!(r.zdp<0)||
           !Number.isSafeInteger(r.oc)||r.oc<0||!Number.isFinite(r.fba)||r.fba<=0)continue;
        seals.set(code,{time,price:r.p/1000,pct:r.zdp})
      }
      request.refreshAt=start+poolInterval;
      return {day,rows,seals,received:Date.now()}
    }).catch(e=>{
      if(e?.status===403||e?.status===429)downPause=Date.now()+100000;
      // Only a transport failure or a server error permits a scheduled
      // recheck. Invalid data is not an empty pool or a permission to retry.
      if(e?.status>=500||e?.name==='TypeError'||e?.name==='AbortError')request.refreshAt=start+poolInterval;
      return null
    }).finally(()=>{request.busy=false});
    downRead=request;
    return request.task
  }
  // F10 returns current memberships, never the reason for a move. All batches share one deadline.
  const conceptCache=new Map();
  async function labels(codes,day) {
    const now=Date.now(),deadline=now+3350, key=c=>day+'/'+c;
    for (const [k,v] of conceptCache) if (v.until<=now) conceptCache.delete(k);
    const pending=codes.filter(c=>!conceptCache.has(key(c)));
    const save=(c,list)=>conceptCache.set(key(c),{tags:list,until:now+(list.length?1800000:90000)});
    await parallel(chunks(pending,15),3,async batch=>{
      if (Date.now()>=deadline) return;
      const sets=new Map(batch.map(c=>[c,new Set()]));
      for (let page=1; page<=8; ++page) {
        const qs=new URLSearchParams({reportName:'RPT_F10_CORETHEME_BOARDTYPE',
          columns:'SECURITY_CODE,BOARD_NAME,BOARD_RANK,BOARD_TYPE,IS_PRECISE',
          filter:'(SECURITY_CODE in ("'+batch.join('","')+'"))(IS_PRECISE="1")',
          pageSize:500,sortColumns:'BOARD_RANK',sortTypes:'-1',pageNumber:page});
        const d=await soft(read('https://datacenter-web.eastmoney.com/api/data/v1/get?'+qs,
          Math.min(2100,deadline-Date.now())));
        if (!d?.success || !Array.isArray(d.result?.data)) return;
        for (const r of d.result.data)
          if (String(r.IS_PRECISE)==='1' && !r.BOARD_TYPE && txt(r.BOARD_NAME)) sets.get(r.SECURITY_CODE)?.add(txt(r.BOARD_NAME));
        if (page>=+d.result.pages) {
          for (const [c,set] of sets) if (set.size) save(c,[...set]);
          return;
        }
      }
    });
    await parallel(pending.filter(c=>!conceptCache.has(key(c))),3,async c=>{
      if (Date.now()>=deadline) return;
      const q=new URLSearchParams({fltt:2,secid:(c[0]==='6'?'1.':'0.')+c,fields:'f57,f58,f86,f129'});
      const d=(await soft(read('https://push2.eastmoney.com/api/qt/stock/get?'+q,deadline-Date.now())))?.data;
      const ms=+d?.f86*1000+28800000;
      if (d?.f57===c && Number.isFinite(ms) && Math.abs(ms)<8.64e15 && new Date(ms).toISOString().slice(0,10)===day)
        save(c,unique(txt(d.f129).split(/[,，]/)));
    });
    for (const c of pending) if (!conceptCache.has(key(c))) save(c,[]);
    return new Map(codes.map(c=>[c,conceptCache.get(key(c))?.tags||[]]));
  }

  async function previousDay(day) {
    const k=dayKey(day);
    const candidates=await Promise.all(['sh000001','sz399001'].map(async sym=>{
      const d=await soft(tape(sym));
      if (!Array.isArray(d?.data)) return null;
      const dates=[...new Set(d.data.filter(s=>Array.isArray(s?.data) && s.data.length)
        .map(s=>String(s.date)).filter(t=>/^\d{8}$/.test(t)))].sort().reverse();
      if (dates[0]!==k || !dates[1]) return null;
      const prev=dates[1].replace(/(....)(..)(..)/,'$1-$2-$3');
      dayKey(prev);
      return prev;
    }));
    const days=new Set(candidates.filter(Boolean));
    if (days.size!==1) throw Error('无法确认上一交易日');
    return [...days][0];
  }
  async function archive(day) {
    const snap=await read('https://travelstocks.github.io/A-Share-Market-Radar/history/'+day+'.json.gz',13500,'gzip');
    const d=snap?.data;
    if (d?.day!==day || d.stamp!=='1500' || d.stale || !Array.isArray(d.stocks))
      throw Error('盘面雷达昨日收盘档案不完整');
    const closed=new Map();
    for (const s of d.stocks) if (s?.kind==='up') {
      if (!validCode(s.code) || !txt(s.name) || !pos(s.price)) throw Error('收盘档案数据异常');
      closed.set(s.code,{code:s.code,name:txt(s.name),
        tags:unique([s.group,...(Array.isArray(s.tags)?s.tags:[])]),boards:count(s.boards)});
    }
    return closed;
  }
  async function yesterday(day,localClose) {
    const prev=await previousDay(day);
    const [historical,confirmed,saved]=await Promise.all([soft(east('ZT',prev,day)),soft(east('YZ',day)),soft(archive(prev))]);
    // YesterdayZT uses today's quotes but yesterday's membership and ylbc. The archive can also contain ST.
    const pool=new Map([...(confirmed||[]),...(historical||[])]);
    if (historical?.size && confirmed?.size && ![...historical.keys()].some(c=>confirmed.has(c)))
      throw Error('昨封名单校验未通过');
    const rows=new Map(saved||[]);
    // The bundled close is usable only after the trading calendar confirms its date.
    if(localClose?.day===prev && localClose.stamp==='15:00'){
      for(const r of localClose.up)if(r.sealed){
        const old=rows.get(r.code);
        rows.set(r.code,{code:r.code,name:old?.name||r.name,
          tags:unique([...(old?.tags||[]),...(r.tags||[])]),boards:old?.boards||count(r.boards)});
      }
    }
    if (!pool.size && !rows.size) throw Error('缺少昨日封板名单');
    // The historical ZT response carries lbc. Today's YesterdayZT uses ylbc for yesterday.
    const previousCount=c=>count(historical?.get(c)?.lbc)||count(confirmed?.get(c)?.ylbc);
    for(const [code,r] of rows)if(!r.boards)r.boards=previousCount(code);
    const missing=[...pool.keys()].filter(c=>!rows.has(c));
    const byStock=await labels(missing,day);
    for (const c of missing) {
      const s=pool.get(c);
      rows.set(c,{code:c,name:txt(s.n),tags:unique([s.hybk,...(byStock.get(c)||[])]),boards:previousCount(c)});
    }
    const origin=historical?.size&&confirmed?.size?'东财昨日收盘和昨涨停池':historical?.size?'东财昨日收盘涨停池':'东财今日昨涨停池';
    const source=rows.size>missing.length
      ? (saved?.size?'盘面雷达收盘档案':'本地收盘档案')+' · 短线侠题材'+(missing.length?'，'+origin+'补充 '+missing.length+' 家（行业及最新概念）':'')
      : origin+' · 行业及最新概念';
    return {day:prev,rows:[...rows.values()],source};
  }
  function plateStamp(plate,day,until) {
    if (!plate || plate.date!==day) return '';
    const cut=until.slice(0,5).replace(':','');
    let latest='';
    for (const s of Object.values(plate.series||{})) for (const [t,v] of Object.entries(s?.value||{}))
      if (/^\d\d[0-5]\d$/.test(t) && t<=cut && t>latest && num(v)!==null &&
          ((t>='0915' && t<='1130') || (t>='1300' && t<='1500'))) latest=t;
    return latest?latest.slice(0,2)+':'+latest.slice(2):'';
  }
  const shortRoot='https://ds.duanxianxia.com/vendor/stockdata/';
  const shortName='短线侠', eastName='东方财富';
  const identity=name=>txt(name).normalize('NFKC').replace(/\s+/g,'').toUpperCase();
  const population=v=>typeof v==='number'||typeof v==='string'&&/^\d+$/.test(v)
    ? Number.isSafeInteger(+v)&&+v>=0&&+v<=20000?+v:null : null;
  function exchangeTime(day){
    const now=new Date(Date.now()+28800000).toISOString();
    return day<now.slice(0,10)?'15:00:00':now.slice(11,19)
  }
  function boardTime(raw,until){
    const t=hms(raw);
    return t&&t<=until&&((t>='09:25:00'&&t<='11:30:00')||(t>='13:00:00'&&t<='15:00:00'))?t:''
  }
  // The public PM file contains today's minute counts, not a stock list.
  // Keep the two sides of the same minute together, ignore yesterday's
  // last_now, and never attach a future minute to a real-time panel.
  function marketCounts(data,day,until){
    const {ZT:up,DT:down,SBJS:first,LBJS:multi}=data?.now||{};
    if(data?.date!==day||!Array.isArray(up)||!Array.isArray(down)||
       up.length!==down.length||up.length>257)return null;
    for(let i=up.length-1;i>=10;i--){
      // 09:15 .. 11:30 and 13:00 .. 15:00 inclusive (257 observations).
      const min=i<136?555+i:780+i-136;
      const stamp=String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0');
      if(stamp>until.slice(0,5))continue;
      const z=population(up[i]),d=population(down[i]);
      if(z===null||d===null)continue;
      const f=population(first?.[i]),b=population(multi?.[i]);
      return {day,source:shortName,stamp,up:z,down:d,first:f!==null&&f<=z&&(b===null||b+f===z)?f:null}
    }
    return null
  }
  // jjlive_dlimit includes non-sealed candidates and yesterday's losers.
  // Only 09:25 orders explicitly labelled as today's limits are evidence.
  // kdata[0] is the opening price. It says nothing about the current seal.
  function openingLimits(data,day,until){
    const n=population(data?.yzcount);
    if(data?.date!==day||until<'09:25:00'||!Array.isArray(data.list)||n===null)return null;
    const found=new Map();
    for(const r of data.list){
      if(!pos(r?.t25)||!/^跌停(?:首板|[1-9]\d*连?板)$/.test(txt(r.lbinfo)))continue;
      if(!validCode(r.code)||!txt(r.name)||found.has(r.code)||!Array.isArray(r.kdata))return null;
      const price=pos(r.kdata[0]),prev=pos(r.kdata[4]);
      if(!price||price>=prev)return null;
      found.set(r.code,{code:r.code,name:txt(r.name),day,source:shortName,time:'09:25:00',
        price,tags:unique(Array.isArray(r.reason)?r.reason:[])})
    }
    return found.size===n?[...found.values()]:null
  }
  // Shared across background and manual pool updates. No watchlist is sent.
  const summaries=new Map();
  function summaryFile(file,day,once=false){
    const start=Date.now(),prior=summaries.get(file);
    if(prior?.day===day&&prior.next>start)return prior.task;
    const entry={day,next:start+30000};
    entry.task=read(shortRoot+file+'.json',2600).then(data=>{
      if(once&&exchangeTime(day)>='09:31:00'&&openingLimits(data,day,exchangeTime(day)))entry.next=Infinity;
      return data
    }).catch(e=>{
      if(e?.status===403||e?.status===429)entry.next=Date.now()+100000;
      return null
    });
    summaries.set(file,entry);
    return entry.task
  }
  function dailyBoard(live,current,weekday,hm){
    if(live?.result!=='success'||!Array.isArray(live.list))return false;
    try{dayKey(live.date)}catch{return false}
    // A previous session is relevant over the weekend and before the open.
    if(weekday&&hm>='09:25'&&live.date!==current)return false;
    const seen=new Set();
    for(const row of live.list){
      if(!validCode(row?.code)||!txt(row.name)||seen.has(row.code))return false;
      seen.add(row.code)
    }
    return true
  }
  function supplements(day,current,onSeals){
    const downReq=day===current?floorPool(day).then(packet=>{
      if(packet&&packet.day===today())onSeals?.(packet);
      return packet?.rows||null
    }):soft(east('DT',day));
    const tagReq=downReq.then(dt=>dt?soft(labels([...dt.keys()],day)):null);
    return Promise.all([soft(east('ZT',day)),soft(east('ZB',day)),downReq,tagReq,
      summaryFile('pmlive',day),exchangeTime(day)>='09:25:00'?summaryFile('jjlive_dlimit',day,true):null])
  }
  async function pools(onSeals) {
    const plates=soft(read('https://api.duanxianxia.com/vendor/stockdata/platelive_1.json',3800));
    const board=soft(read(shortRoot+'ztlive_all.json'));
    // Once dailyBoard requires today's date, a slow upper-limit feed
    // must not hold up independent floor evidence. Before the open and
    // on weekends, resolve the actual session first as before.
    const start=today();
    const early=new Date(start).getUTCDay()%6!==0&&exchangeTime(start)>='09:25:00'
      ?supplements(start,start,onSeals):null;
    const live=await board;
    const current=today(),weekday=new Date(current).getUTCDay()%6!==0;
    const hm=exchangeTime(current).slice(0,5);
    const ok=dailyBoard(live,current,weekday,hm);
    const day=ok?live.date:current, warnings=[];
    if(!ok)warnings.push('短线侠触板明细暂缺，暂用东财同日股池');
    dayKey(day);
    const [[zt,zb,dt,tags,pm,bid],plate]=await Promise.all([
      early&&start===day&&current===start?early:supplements(day,current,onSeals),plates]);
    if(!ok&&!dt&&!zt&&!zb)throw Error('无法取得同日股池');
    const until=exchangeTime(day),stamp=plateStamp(plate,day,until);
    const counts=marketCounts(pm,day,until),auctionDown=openingLimits(bid,day,until);
    const opening=new Map((auctionDown||[]).map(r=>[r.code,r]));
    const marketLimits=counts||auctionDown?{
      day,source:shortName,up:null,down:null,first:null,stamp:'',...counts,auctionDown
    }:null;
    if (!stamp) warnings.push('短线侠同日板块时标暂缺');
    if (!zt || !zb) warnings.push('东财部分涨停、炸板明细暂缺');
    if (!dt) warnings.push('东财跌停池暂缺');
    const up=new Map();
    let rejected=0,extra=0;
    for (const row of ok?live.list:[]) {
      const c=row.code,on=zt?.get(c),off=zb?.get(c),below=dt?.get(c);
      const first=boardTime(row.ftime,until),last=boardTime(row.etime,until);
      if(!first||row.etime&&(!last||last<first)||
         [on,off,below].some(r=>r&&identity(r.n)!==identity(row.name))){
        rejected++;continue
      }
      // lianban and bannum describe the ladder. A broken board can still
      // say "首板". Require a dated seal, suppress contradictory open/DT
      // states, and retain the first touch for the day's first-board test.
      const sealed=!!last&&!off&&!below;
      const e=sealed?on:off;
      const price=pos(row.price)||yuan(e?.p);
      if(!price||sealed&&num(row.zf)!==null&&num(row.zf)<=0){rejected++;continue}
      const plate=txt(row.plate),reason=txt(row.ztyy);
      const names=unique([plate,...txt(row.concept).split('+')]);
      up.set(c,{code:c,name:txt(row.name),tags:names.length?names:unique([e?.hybk]),
        source:shortName,poolDay:day,plate,reason,industryOnly:!names.length,first,last:sealed?last:'',sealed,
        count:Math.max(count(row.zhaban),count(e?.zbc),sealed?0:1),
        limit:sealed?price:yuan(e?.ztp),price,pct:num(row.zf)??num(e?.zdp),
        boards:sealed?count(row.lianban)||count(e?.lbc):0});
    }
    if(rejected)warnings.push('短线侠 '+rejected+' 条时标或个股待核');
    for (const [pool,sealed] of [[zb,false],[zt,true]]) for (const [code,e] of pool||[]) {
      if (up.has(code)||sealed&&dt?.has(code)) continue;
      const price=yuan(e.p),first=boardTime(e.fbt,until),last=sealed?boardTime(e.lbt,until):'';
      if(!first||sealed&&(!last||last<first||!(num(e.zdp)>0)))continue;
      up.set(code,{code,name:txt(e.n),tags:unique([e.hybk]),industryOnly:true,first,last,sealed,
        source:eastName,poolDay:day,plate:'',reason:'',
        count:Math.max(count(e.zbc),sealed?0:1),limit:sealed?price:yuan(e.ztp),price,pct:num(e.zdp),
        boards:sealed?count(e.lbc):0});
      extra++;
    }
    if (extra) warnings.push('东财补充 '+extra+' 家触板股，按行业归类');
    const strength=new Map();
    const clean=s=>txt(s).replace(/概念$/,'');
    if (plate?.date===day && Array.isArray(plate.plates)) for (const row of plate.plates)
      if (Array.isArray(row)) strength.set(clean(row[1]),Math.abs(num(row[2])||0));
    const weight=s=>strength.get(clean(s))??-1;
    const down=dt?[...dt].flatMap(([code,e])=>{
      const last=boardTime(e.lbt,until);
      if(!last||!(num(e.zdp)<0)||!pos(e.fba)||e.m!==(code[0]==='6'?1:0))return [];
      const names=(tags?.get(code)||[]).slice().sort((a,b)=>weight(b)-weight(a));
      const bid=opening.get(code);
      return [{code,name:txt(e.n),tags:names.length?names:unique([e.hybk]),last,count:count(e.oc),
        source:eastName,poolDay:day,plate:'',reason:'',boards:count(e.days),
        auctionDown:!!bid&&identity(bid.name)===identity(e.n)&&bid.price===yuan(e.p),
        limit:yuan(e.p),price:yuan(e.p),pct:num(e.zdp)}];
    }):null;
    if(down&&down.length!==dt.size)warnings.push('部分跌停价或时标待核');
    if (down?.some(s=>!tags?.get(s.code)?.length)) warnings.push('部分跌停股暂按行业归类');
    const poolSources={up:ok?(extra?shortName+'、'+eastName:shortName):zt||zb?eastName:'',down:dt?eastName:''};
    return {day,stamp,up:[...up.values()],down,warnings,poolSources,marketLimits};
  }
  window.Feeds={pools,yesterday,quotes,minute,labels,recent,floorQuote,minuteFloor,floorPool,floorRefreshAt};
})();
