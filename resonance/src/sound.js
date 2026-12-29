// The saved choice and the browser's playback permission are independent.
function createAlertSound(){
 const key='theme-radar.sound.v1',button=$('sound');
 let enabled=false,context,unlocking,lastLevel=0,busyUntil=0,request=0,preview=2;
 const patterns=[null,
   {name:'正面提示',notes:[660],length:.18,gap:.08,gain:.10},
   {name:'一般走弱',notes:[620,460],length:.24,gap:.18,gain:.16},
   {name:'深水风险',notes:[780,520,780,520],length:.18,gap:.10,gain:.19},
   {name:'跌停风险',notes:[940,560,940,560,940,560],length:.14,gap:.055,gain:.22},
   {name:'严重警告',notes:[1100,640,1100,640,1100,640,1100,640,1100,640],length:.11,gap:.025,gain:.24}
 ];
 const playing=new Set();
 try{enabled=localStorage.getItem(key)==='on'}catch{}
 const running=()=>context?.state==='running';
 function draw(){
   const on=enabled&&running(),blocked=enabled&&!on;
   button.classList.toggle('on',on);
   button.classList.toggle('blocked',blocked);
   button.setAttribute('aria-pressed',String(on));
   button.title=on?'关闭实时和回放提示音':blocked?'浏览器暂停了音频，点击恢复':'开启实时和回放提示音';
   set('sound',icon(on?'sound':'mute')+(on?'声音开':blocked?'恢复声音':'声音关'))
 }
 function stop(){
   for(const o of playing){o.stop();o.disconnect()}
   playing.clear();busyUntil=0;lastLevel=0
 }
 function prepare(){
   if(context&&context.state!=='closed')return;
   context=new AudioContext();
   context.onstatechange=()=>{if(!running())stop();draw()}
 }
 // Call resume synchronously within the user gesture, then verify that the
 // context actually started. A blocked resume can remain pending forever.
 async function unlock(){
   let timer;
   try{
     prepare();
     if(!running()){
       await Promise.race([context.resume(),new Promise(resolve=>{timer=setTimeout(resolve,1800)})])
     }
     return running()
   }catch{return false}
   finally{clearTimeout(timer);draw()}
 }
 function ready(){
   if(!unlocking)unlocking=unlock().finally(()=>{unlocking=null});
   return unlocking
 }
 function play(level,manual=false){
   if(!running())return;
   const now=context.currentTime;
   if(!manual&&now<busyUntil&&level<=lastLevel)return;
   stop();
   // Urgency comes from accelerating alternating pulses, with bounded volume.
   const {notes,length,gap,gain}=patterns[level];
   notes.forEach((hz,i)=>{
     const at=now+.012+i*(length+gap),o=context.createOscillator(),g=context.createGain();
     o.type=level===1?'sine':'triangle';o.frequency.value=hz;
     g.gain.setValueAtTime(0,at);
     g.gain.linearRampToValueAtTime(gain,at+.012);
     g.gain.exponentialRampToValueAtTime(.065,at+length*.70);
     g.gain.linearRampToValueAtTime(0,at+length);
     o.connect(g);g.connect(context.destination);playing.add(o);
     o.onended=()=>{playing.delete(o);o.disconnect();g.disconnect()};
     o.start(at);o.stop(at+length+.01)
   });
   lastLevel=level;busyUntil=now+.012+notes.length*(length+gap)
 }
 function save(value){
   enabled=value;draw();
   try{localStorage.setItem(key,value?'on':'off')}catch{}
 }
 async function control(test){
   const id=++request;
   if(!test&&enabled&&running()){
     stop();save(false);toast('声音已关闭');return
   }
   const ok=await ready();
   if(id!==request)return;
   if(!ok){toast('声音未启动，请允许此网站播放声音后重试');return}
   if(!test)save(true);
   const level=test?preview:1;
   play(level,true);
   if(test){
     preview=preview===5?2:preview+1;
     $('testSound').title='下次试听 · '+patterns[preview].name;
     toast('试听 · '+patterns[level].name+' · '+patterns[level].notes.length+' 声，下一档为'+patterns[preview].name+(enabled?'':'，日常提醒仍关闭'))
   }else toast('声音已开启 · 风险越高，警报越急')
 }
 button.onclick=()=>control(false);
 $('testSound').onclick=()=>control(true);
 $('testSound').title='依次试听一般走弱、深水、跌停、严重警告';
 // Reuse a prior opt-in where allowed. Otherwise unlock on the first gesture.
 if(enabled)try{prepare()}catch{}
 draw();
 for(const type of ['click','keydown'])document.addEventListener(type,e=>{
   if(enabled&&!running()&&e.isTrusted&&!e.target.closest?.('.soundTools'))ready()
 },true);
 async function notify(events,manual=false){
   if(!enabled||!events.length)return;
   const id=request;
   if(!running()&&(!unlocking||!await unlocking))return;
   if(id!==request||!enabled)return;
   let level=1;
   for(const e of events){
     const signal=e.pairedDrop||e,risk=signalStyle(signal.kind).risk;
     const value=risk==='critical'?5:risk==='limit'?4:risk==='drop'||risk==='rush'&&signal.rate<=-2+1e-9?3:risk?2:1;
     level=Math.max(level,value,e.drawdown||e.kind==='跟跌扩散'||e.burst?.rate<=-2+1e-9?3:1)
   }
   play(level,manual)
 }
 return {notify}
}
