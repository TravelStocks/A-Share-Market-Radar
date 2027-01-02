// User watch preferences only. The detector never awards a signal by name.
const Discipline=(()=>{
 const trio=['000158','002261','600410'],quantum=['002467'];
 function roster(groups,names){
   // Keep non-Huawei compute and unrelated mixed baskets separate.
   const tech=groups.find(g=>/^华为[\s／/·与和+]*算力/.test(g.title))||
     groups.find(g=>/华为/.test(g.title)&&g.stocks.filter(r=>trio.includes(r.code)).length>=2);
   const q=groups.find(g=>/量子/.test(g.title));
   const all=groups.slice();
   if(!tech)all.push({title:'华为算力',stocks:[]});
   return all.map(g=>{
     const pins=g===(tech||all.at(-1))?trio:g===q?quantum:null;
     if(!pins)return g;
     const map=new Map(g.stocks.map(r=>[r.code,r]));
     for(const code of pins){
       const p=map.get(code)||{code,name:names[code],role:'重点跟踪'};
       if(p.name)map.set(code,{...p,priority:pins===trio?'leader':'risk'})
     }
     return {...g,stocks:[...map.values()]}
   })
 }
 const memory=new Map();
 const key=(day,title,archive)=>'theme-radar.cycle.'+(archive?'archive.':'')+'v1.'+JSON.stringify([day,title]);
 function read(k){
   try{return memory.get(k)||JSON.parse(localStorage.getItem(k))||{}}catch{return memory.get(k)||{}}
 }
 function write(k,value){
   try{localStorage.setItem(k,JSON.stringify(value));memory.delete(k);return true}
   catch{memory.set(k,value);return false}
 }
 function get(day,title,archive){
   const own=read(key(day,title,archive));
   return {stage:own.stage||'',rival:own.rival||'',priorSplit:!!own.priorSplit,...(own.climax?{climax:own.climax}:{}),
     lock:own.lock?.day===day?own.lock:null}
 }
 function set(day,title,archive,value){
   const current=get(day,title,archive);
   const row={...current,...value,lock:current.lock||value.lock||null};
   return write(key(day,title,archive),row)
 }
 function options(day,archive,active,defaults,excluded){
   return {
     excluded,
     read(title){
       const pref=get(day,title,archive);
       return pref.stage||!defaults?pref:{...pref,stage:defaults(title)}
     },
     remember(title,lock){
       if(!archive&&!active)return;
       const settings=get(day,title,archive);
       if(!settings.lock)set(day,title,archive,{lock});
       else if(settings.lock.observedOnly&&settings.lock.code===lock.code&&lock.day===day&&
          !lock.observedOnly&&lock.time<=settings.lock.time)
         write(key(day,title,archive),{...settings,lock:{...settings.lock,time:lock.time,observedOnly:false}})
     }
   }
 }
 return {roster,get,set,options}
})();
