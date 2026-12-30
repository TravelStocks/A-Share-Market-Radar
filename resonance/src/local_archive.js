// Browser-only observations. The daily catalog stays small even after many sessions.
const localArchive=(()=>{
 let opening;
 function database(){
   if(!opening)opening=new Promise((resolve,reject)=>{
     const request=indexedDB.open('theme-radar.history',1);
     request.onupgradeneeded=()=>{
       for(const key of ['catalog','sessions'])request.result.createObjectStore(key,{keyPath:'day'})
     };
     request.onerror=()=>reject(request.error);
     request.onblocked=()=>reject(Error('本机存档暂不可用'));
     request.onsuccess=()=>{
       const db=request.result;
       db.onversionchange=()=>{db.close();opening=null};
       resolve(db)
     }
   }).catch(error=>{opening=null;throw error});
   return opening
 }
 const dayOK=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&new Date(d+'T00:00Z').toISOString().slice(0,10)===d;
 const hasThree=l=>l.frames3?.some(v=>v>0);
 const hasFrames=l=>hasThree(l)||l.frames?.some(v=>v>0);
 const observed=s=>s.log?.length||Object.values(s.lines).some(l=>hasFrames(l)||l.alertSamples?.length||
   l.recentEdges?.length||l.samples&&Object.values(l.samples).some(v=>v>0));
 const time=s=>s.asof>s.stamp+':00'?s.asof:s.stamp+':00';
 const earliest=(a,b)=>a&&b?(a<b?a:b):a||b;
 function mergePool(old,latest){
   const rows=new Map(old.map(r=>[r.code,r]));
   for(const r of latest){
     const before=rows.get(r.code);
     if(!before){rows.set(r.code,r);continue}
     const row={...before,...r};
     for(const key of ['first','observed','firstOpen'])row[key]=earliest(before[key],r[key]);
     for(const key of ['tags','concepts'])if(before[key]?.length)row[key]=[...new Set([...(r[key]||[]),...before[key]])];
     rows.set(r.code,row)
   }
   return [...rows.values()]
 }
 function mergeLine(a,b){
   if(a.time&&(!b.time||a.time>b.time))[a,b]=[b,a];
   const l={...a,...b,p:[...(b.p||[])]};
   for(const key of ['highFrom','upSeenAt','downSeenAt'])if(a[key])l[key]=earliest(a[key],b[key]);
   if(a.noHigh?.length)l.noHigh=[...new Set([...a.noHigh,...(b.noHigh||[])])].sort();
   a.p?.forEach((v,i)=>{if(v>0&&!l.p[i])l.p[i]=v});
   if(a.samples)l.samples={...a.samples,...b.samples};
   // Keep each grid in its native slots. A smaller delay means a more
   // recent observation, even when it came from the older tab.
   for(const [prices,ages] of [['frames','delays'],['frames3','delays3']]){
     if(!a[prices])continue;
     l[prices]=(b[prices]||[]).slice();l[ages]=(b[ages]||[]).slice();
     a[prices].forEach((v,i)=>{
       const delay=a[ages]?.[i]??0;
       if(v>0&&(!l[prices][i]||delay<(l[ages][i]??0))){
         l[prices][i]=v;l[ages][i]=delay
       }
     })
   }
   for(const key of ['recentEdges','alertSamples','extra3','sealBook'])if(a[key]?.length){
     l[key]=[...new Map([...a[key],...(b[key]||[])])].sort(([x],[y])=>x.localeCompare(y))
   }
   return l
 }
 function combine(old,s){
   if(!old)return s;
   if(old.day!==s.day||old.prevDay&&s.prevDay&&old.prevDay!==s.prevDay)throw Error('交易日不匹配');
   const [a,b]=time(old)>time(s)?[s,old]:[old,s];
   const result={...a,...b,prevDay:b.prevDay||a.prevDay,lines:{...a.lines,...b.lines}};
   for(const k of ['up','down','yest'])result[k]=mergePool(a[k],b[k]);
   for(const [code,l] of Object.entries(a.lines)){
     const other=b.lines[code];
     if(other)result.lines[code]=l.base===other.base?mergeLine(l,other):old.lines[code]
   }
   const events=new Map();
   for(const e of [...(a.log||[]),...(b.log||[])])events.set([e.c,e.time,e.kind].join('/'),e);
   result.log=[...events.values()].sort((x,y)=>x.time.localeCompare(y.time));
   return result
 }
 async function persist(s){
   const day=s.day,db=await database();
   return new Promise(resolve=>{
     // A single transaction serializes merges across tabs and rolls both stores back on quota errors.
     const tx=db.transaction(['catalog','sessions'],'readwrite');
     tx.oncomplete=()=>resolve(true);
     tx.onabort=()=>resolve(false);
     const store=tx.objectStore('sessions'),request=store.get(day);
     request.onsuccess=()=>{
       try{
         if(s.day!==day)throw Error('交易日发生变化');
         const data=combine(request.result,s);
         const codes=new Set([...data.up,...data.down,...data.yest].map(r=>r.code));
         // Review-only names, holdings and popularity picks may be absent
         // from all three public pools, but have their own sampled lines.
         let frames=0,frames3=0;
         for(const [code,line] of Object.entries(data.lines)){
           codes.add(code);
           if(hasThree(line)){frames3++;frames++}
           else if(line.frames?.some(v=>v>0))frames++
         }
         store.put(data);
         tx.objectStore('catalog').put({day:data.day,stamp:data.stamp,total:codes.size,frames,frames3})
       }catch{tx.abort()}
     }
   })
 }
 // live.js updates a mutable session on each poll. Checkpoint once a minute,
 // flushing the latest state before opening history, changing day or leaving.
 let recent,minute,dirty,timer,lastOK=true;
 async function save(s){
   try{
     if(!s||!dayOK(s.day)||s.prevDay&&(!dayOK(s.prevDay)||s.prevDay>=s.day)||
        !/^\d\d:[0-5]\d$/.test(s.stamp)||s.stamp<'09:25'||s.stamp>'15:00'||!observed(s))return true;
     if(s===recent&&minute===s.stamp&&timer){dirty=s;return lastOK}
     if(dirty&&dirty!==s)void flush();
     dirty=null;clearTimeout(timer);recent=s;minute=s.stamp;
     timer=setTimeout(flush,60000);
     return lastOK=await persist(s)
   }catch{lastOK=false;return false}
 }
 async function flush(){
   clearTimeout(timer);timer=0;
   if(dirty){const s=dirty;dirty=null;await save(s)}
 }
 globalThis.document?.addEventListener('visibilitychange',()=>{if(document.hidden)void flush()});
 async function load(store,day,fallback){
   try{
     await flush();
     const table=(await database()).transaction(store).objectStore(store);
     const req=day?table.get(day):table.getAll();
     return await new Promise(resolve=>{
       req.onsuccess=()=>resolve(req.result??fallback);
       req.onerror=()=>resolve(fallback)
     })
   }catch{return fallback}
 }
 return {
   save,mergeLine,
   async list(){return (await load('catalog',null,[])).reverse()},
   async read(day){return day?load('sessions',day,null):null}
 }
})();
