// The API has no creation timestamp. All times below are capture times in Beijing.
const HotSource=(()=>{
 const base=location.protocol==='file:'?'https://travelstocks.github.io/A-Share-Market-Radar/resonance/hot/':'./hot/';
 const url='https://dq.10jqka.com.cn/fuyao/hot_list_data/out/hot_list/v1/stock?stock_type=a&type=day&list_type=normal';
 const key='theme-radar.hot.v1';
 function valid(x,day){
   return x?.day===day&&x.provider==='同花顺'&&x.rankingType==='day'&&
     /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(x.asof)&&x.asof>='09:15:00'&&
     Array.isArray(x.stocks)&&x.stocks.length===30&&x.stocks.every((r,i)=>
       r?.rank===i+1&&typeof r.code==='string'&&/^(?:[03468]\d|92)\d{4}$/.test(r.code)&&
       typeof r.name==='string'&&r.name.trim()&&r.name.length<=40&&!/[<>\u0000-\u001f\ufffd]/.test(r.name))&&
     new Set(x.stocks.map(r=>r.code)).size===30
 }
 function cached(day){
   try{const r=JSON.parse(localStorage.getItem(key));if(valid(r,day))return r}catch{}
 }
 // The publisher can run after close. Preserve the earliest verified local
 // observation when tomorrow's roster replaces the single live cache.
 const historyKey='theme-radar.hot.days.v1';
 function history(){
   try{
     const rows=JSON.parse(localStorage.getItem(historyKey));
     if(Array.isArray(rows))return rows.filter(x=>/^\d{4}-\d\d-\d\d$/.test(x?.day)&&valid(x,x.day))
   }catch{}
   return []
 }
 function retain(data){
   const at=Model.clock(),rows=history();
   if(at.day!==data.day||data.asof>at.time)return data;
   let old;
   try{old=JSON.parse(localStorage.getItem(key))}catch{}
   const daily=new Map();
   for(const item of [data,old,...rows]){
     if(!/^\d{4}-\d\d-\d\d$/.test(item?.day)||!valid(item,item.day)||item.day>at.day||
       item.day===at.day&&item.asof>at.time)continue;
     if(!daily.has(item.day)||daily.get(item.day).asof>item.asof)daily.set(item.day,item)
   }
   const first=daily.get(data.day);
   const days=[...daily.values()].sort((a,b)=>b.day.localeCompare(a.day)).slice(0,30);
   try{
     const value=JSON.stringify(days);
     if(localStorage.getItem(historyKey)!==value)localStorage.setItem(historyKey,value)
   }catch{}
   try{if(!valid(old,at.day)||old.asof!==first.asof)localStorage.setItem(key,JSON.stringify(first))}catch{}
   return first
 }
 const pending=new Map();
 function read(path){
   if(!pending.has(path))pending.set(path,request(path).finally(()=>pending.delete(path)));
   return pending.get(path)
 }
 async function request(path){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8500);
   try{
     const res=await fetch(path,{signal:controller.signal,credentials:'omit',cache:path===url?'no-store':'no-cache',redirect:'error'});
     if(!res.ok)throw Error('榜单暂缺');
     return await res.json()
   }finally{clearTimeout(timer)}
 }
 async function capture(day){
   const raw=await read(url),now=Model.clock();
   if(raw.status_code!==0||now.day!==day||now.hm<'09:15')throw Error('同花顺时间或内容异常');
   const stocks=raw.data.stock_list.slice().sort((a,b)=>a.order-b.order).slice(0,30)
     .map(r=>({code:String(r.code),name:r.name.trim(),rank:Number(r.order)}));
   return {day,asof:now.time,provider:'同花顺',rankingType:'day',captureMode:'browser',stocks}
 }
 async function load(day,archive,embedded){
   const clock=Model.clock(),current=!archive&&clock.day===day&&clock.hm>='09:15';
   const eligible=x=>{
     const at=Model.clock();
     return valid(x,day)&&(day<at.day||day===at.day&&x.asof<=at.time)
   };
   const saved=[cached(day),embedded,...history().filter(x=>x.day===day)].filter(eligible).sort((a,b)=>a.asof.localeCompare(b.asof))[0];
   if(saved&&(current||saved.asof<'09:16:00'))return current?retain(saved):saved;
   // At 09:15 an open tab can capture before the scheduled Pages job deploys.
   // Later visits prefer the saved morning file instead of a changing rank.
   const published=()=>read(base+(current?'latest':day)+'.json');
   const direct=()=>capture(day);
   const sources=!current?[published]:clock.hm==='09:15'?[direct,published]:[published,direct];
   for(const request of sources){
     try{
       const data=await request();
       if(!eligible(data))continue;
       if(saved&&saved.asof<=data.asof)return saved;
       return current?retain(data):data
     }catch{}
   }
   return saved||null
 }
 return {valid,load}
})();
