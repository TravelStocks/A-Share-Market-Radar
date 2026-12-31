// A separate model keeps the literal top 30, including 20cm stocks, out of
// review group membership, plan signals, market pools and CSV exports.
const HotCore=(()=>{
 let snapshot,market,records,previous,target='',timer,serial=0,loading=false,preopen='';
 const title='市场情绪核心标的';
 const auctionTimes=new Map();
 let auctionDay='';
 const ranked=()=>snapshot.stocks.map(r=>({...r,captured:snapshot.asof,rankDay:snapshot.day}));
 const watch=()=>!historical&&snapshot?ranked():[];
 function requestedDay(){
   const now=Model.clock();
   return historical||now.hm<'09:15'?s.day:now.day
 }
 function schedule(){
   clearTimeout(timer);
   const now=new Date(QuoteClock.now()+28800000);
   let next=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate(),9,15)-now.getTime();
   if(next<=0)next+=86400000;
   if(!historical&&!snapshot)next=Math.min(next,60000);
   timer=setTimeout(async()=>{
     if(!historical)return sync(true);
     // Keep the day's local roster even when reviewing another date.
     // Never attach it to the displayed archive.
     const current=Model.clock();
     if(current.hm>='09:15'&&current.hm<'09:30')await HotSource.load(current.day,false);
     if(historical)schedule()
   },next+50)
 }
 function sync(force=false){
   if(!s)return;
   const day=requestedDay(),id=(historical?'archive/':'live/')+day;
   if(!historical&&Model.clock().hm<'09:25')preopen=Model.clock().day;
   if(target===id&&(loading||snapshot||!force))return;
   const ticket=++serial,hadRoster=!!snapshot;
   target=id;previous=null;market=records=snapshot=null;loading=true;
   const stored=HotSource.valid(s.hot,day)?s.hot:null;
   if(!historical&&hadRoster)refreshWatched();
   draw();
   HotSource.load(day,!!historical,stored).then(data=>{
     if(ticket!==serial)return;
     snapshot=data;loading=false;schedule();
     if(!data){draw();return}
     if(!historical)refreshWatched();
     rebuild(s)
   })
 }
 function init(){
   $('hotToggle').onclick=()=>{
     const expand=$('hotDetails').hidden;
     $('hotDetails').hidden=!expand;$('hotToggle').setAttribute('aria-expanded',expand);
     $('hotAction').textContent=expand?'收起':'展开';
     if(expand)sync(true);
     draw()
   };
   Sentiment.init();
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync(true)})
 }
 function compile(){
   sync();
   market=records=null;
   if(!snapshot||snapshot.day!==s.day)return;
   if(!historical)s.hot=snapshot;
   market=timeline.compile(s,false,false,historical?historical.tape:TRADE_TAPE,[{title,stocks:snapshot.stocks}]);
   // The live minute chart can already include a timed quote from
   // inside this minute. Its roster is valid only from capture onward.
   if(!historical&&timeline.step===60&&s.asof>market.latest&&s.asof.slice(0,5)===timeline.times[market.end])
     market.latest=s.asof;
   const now=Model.clock(),today=!historical&&s.day===now.day;
   if(today&&auctionDay!==s.day){auctionDay=s.day;auctionTimes.clear()}
   const auctionStamp=(code,kind)=>{
     const id=[snapshot.asof,code,kind].join('/');
     if(!auctionTimes.has(id)&&now.time>=snapshot.asof&&now.time<'09:30:00')auctionTimes.set(id,now.time);
     return auctionTimes.get(id)
   };
   records=HotRisk.compile(market,timeline,snapshot.stocks,snapshot.asof,today?auctionStamp:null)
 }
 function live(){
   if(!records)return [];
   const now=Model.clock(),opening=preopen===s.day&&max===0&&now.hm<='09:30';
   const last=previous||(opening?{day:s.day,step:timeline.step,i:-1}:null),current=records.states[max];
   if(!current)return [];
   preopen='';
   const continuing=last&&last.day===s.day&&last.step===timeline.step&&last.i<=max;
   // Keep the actual exchange watermark even on a minute chart. The last
   // state can be sealed both before and after a genuine open / reseal.
   // Before the open, 09:30 is only the chart's placeholder.
   const through=now.time<'09:30:00'?now.time:[market.latest,s.asof||'',continuing&&last.through||''].sort().pop();
   // Events are ordered by slot. Keep only the open cell's seal keys.
   const seals=new Set();
   for(let k=records.events.length-1;k>=0&&records.events[k].i===max;k--){
     const e=records.events[k];
     if(e.kind==='跌停'||e.kind==='再跌停')seals.add(e.c+'/'+e.kind+'/'+e.time)
   }
   previous={day:s.day,step:timeline.step,i:max,state:current,through,seals};
   if(!continuing)return [];
   return records.events.filter(e=>{
     if(e.i<last.i||e.i<max-1)return false;
     if(e.timedFloor&&e.kind==='再跌停'&&last.through)return e.time>last.through&&e.time<=through;
     if(e.i>last.i)return true;
     // An intrabucket release removes the seal from the current state,
     // not from the events already processed (including pool-only hits).
     if((e.kind==='跌停'||e.kind==='再跌停')&&last.seals?.has(e.c+'/'+e.kind+'/'+e.time))return false;
     if(!e.c)return !last.state.collective;
     return !(e.kind==='深水'?last.state.deep:last.state.floors).includes(e.c)
   }).map(e=>({...e,time:e.time===times[max]?(max===0&&now.time<'09:30:00'?now.time:timeLabel(max)):e.time}))
 }
 function draw(){
   const later=!!(snapshot&&(historical||seek!=null?snapshot.asof>Three.seconds(timeLabel(top)):
     market&&snapshot.asof<='15:00:00'&&snapshot.asof>market.latest));
   const state=later?null:records?.states[top],stocks=later?[]:snapshot?.stocks||[];
   const now=Model.clock(),before=!historical&&s.day===now.day&&now.hm<'09:15'&&!snapshot;
   const stamp=before?'09:15 采集':snapshot?snapshot.day.slice(5).replace('-','/')+' '+snapshot.asof.slice(0,5)+(snapshot.asof>='09:16:00'?' 补采榜':' 采集'):
     loading?'读取榜单…':historical?'当日无榜单':'暂未取到榜单';
   $('hotStamp').textContent=stamp;
   $('hotToggle').title=snapshot?snapshot.day+' '+snapshot.asof+' 北京时间采集，每天 09:15 更新':'每天北京时间 09:15 更新';
   $('hotCore').classList.toggle('hotAlarm',!!state?.collective);
   $('hotCore').classList.toggle('hotPending',!!state?.pending);
   Sentiment.draw(state,stocks,snapshot?.asof,market);
   // A ranking captured after this cursor must not leak later prices.
   $('hotCore').classList.toggle('awaiting',!state);
   const wait=$('hotWait');
   const postClose=snapshot?.asof>'15:00:00';
   const opening=!!state&&!state.n&&!historical&&seek==null&&s.day===now.day&&now.hm<'09:25';
   wait.hidden=!!state&&!opening;
   if(opening)wait.textContent='人气榜已就绪，等待同日报价后判断情绪传导。';
   if(!state)wait.textContent=before?'开盘前自动读取同花顺人气榜前 30 名。':later?'榜单采集晚于当前行情时刻，暂不计算情绪传导。':
     postClose?'仅供查看名单，盘后榜不参与当天的情绪传导和预警。':
     snapshot?'有同日行情后显示涨跌分布和传导关系。':historical?'该交易日没有可用榜单，暂不计算情绪传导。':
     loading?'正在读取同日人气榜。':'暂未收到同日榜单，可点击上方重试。';
   const chip=(name,n,cls)=>'<span class="'+(n?cls:'')+'">'+name+' <b>'+n+'</b></span>';
   const empty=before?'等待采集':later?'该时点未采集':postClose?'盘后补采':snapshot?'等待同日行情':loading?'':'点击重试';
   set('hotSummary',state?
     (state.collective?'<strong>'+icon('warning',15)+'集体负反馈</strong>':state.pending?'<strong>'+icon('warning',15)+'负反馈待核</strong>':'')+
     '<span class="hotAverage">均幅 <b class="num '+sign(state.avg)+'">'+pct(state.avg)+'</b></span>'+
     '<span class="hotRatio">'+chip('涨',state.up,'pos')+
       '<i aria-hidden="true"><i style="width:'+state.up/30*100+'%"></i><i style="width:'+state.down/30*100+'%"></i></i>'+chip('跌',state.down,'neg')+'</span>'+
     chip('深水',state.deep.length,'deepCount')+chip('其中跌停',state.floors.length,'floorCount')+
     '<small class="'+(state.n<30?'missing':'')+'">'+state.n+'/30 有价</small>':(historical&&!snapshot?'':empty));
   if($('hotDetails').hidden)return;
   $('hotInfo').textContent=later?'本次榜单采集晚于行情时刻，暂不显示排名及预警':!snapshot?'仅使用对应日期的榜单':postClose?'收盘后采集 · 名次不代表盘中排名':[
     state?.collective?.reason,snapshot.asof>='09:30:00'?'补采名单，仅从实际采集时刻起判断':'按采集名次排列，深水含跌停'
   ].filter(Boolean).join(' · ');
   const captured=snapshot?Three.toSec(snapshot.asof):0;
   const asof=market&&top===market.end?Three.toSec(market.latest):timeline.at(top);
   set('hotStocks',stocks.map(r=>{
     const series=market?.byCode.get(r.code),expired=HotRisk.stale(series,top,timeline,captured,asof);
     const value=expired?null:series?.v[top],floor=state?.floors.includes(r.code),deep=state?.deep.includes(r.code);
     return '<button data-hot-stock="'+r.code+'" aria-pressed="'+(pin===r.code)+'" class="'+(floor?'floor':deep?'deep':'')+'" title="'+esc(r.name)+' '+r.code+' · 点击叠加分时">'+
       '<small>'+String(r.rank).padStart(2,'0')+'</small><strong>'+esc(r.name)+'</strong><small>'+r.code+'</small>'+
       '<span>'+(floor?'跌停':deep?'深水':expired||state?.unverified.includes(r.code)?'待核':'')+'</span><b class="num '+sign(value)+'">'+(num(value)?pct(value):'—')+'</b></button>'
   }).join(''));
   const log=(later?[]:records?.events||[]).map((e,i)=>({...e,id:i})).filter(e=>e.i<=top).reverse();
   set('hotLog',log.length?'<b>预警回放</b>'+log.map(e=>'<button data-hot-event="'+e.id+'" title="'+esc(e.reason)+'">'+esc(e.time)+'　'+esc(e.name)+' · '+e.kind+'</button>').join(''):'')
 }
 function refreshSentiment(){
   if(!historical&&seek==null&&records&&Sentiment.needsRefresh())draw()
 }
 function select(d){
   const e=d.hotEvent!=null?records?.events[+d.hotEvent]:null;
   if(!records)return toast('暂无同日行情');
   if(e){
     pin=e.c;jump(e.i);presentAlerts([e],true,true)
   }else{
     pin=pin===d.hotStock?'':d.hotStock;render()
   }
   if(!$('hotDetails').hidden)$('hotToggle').click();
   rail(false);revealTrace()
 }
 return {init,sync,watch,compile,draw,live,select,refreshSentiment,reset(){previous=null},get events(){return records?.events||[]},
   get ranked(){return market?ranked():[]},
   focus:code=>market?.memberships.get(code)?.[3],at:i=>records?.events.filter(e=>e.i===i)||[]}
})();
