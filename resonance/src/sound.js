// The saved choice and the browser's playback permission are independent.
function createAlertSound(){
 const key='theme-radar.sound.v1',button=$('sound');
 let enabled=false,context,unlocking,lastLevel=0,busyUntil=0,request=0;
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
   // One gentle note, a descending double note, or three clear alarm notes.
   const notes=level===3?[880,590,880]:level===2?[740,494]:[660];
   const length=level===3 ? .30 : level===2 ? .23 : .18;
   notes.forEach((hz,i)=>{
     const at=now+.012+i*(length+.08),o=context.createOscillator(),g=context.createGain();
     o.type=level===1?'sine':'triangle';o.frequency.value=hz;
     g.gain.setValueAtTime(0,at);
     g.gain.linearRampToValueAtTime([0,.10,.20,.26][level],at+.012);
     g.gain.exponentialRampToValueAtTime(.065,at+length*.70);
     g.gain.linearRampToValueAtTime(0,at+length);
     o.connect(g);g.connect(context.destination);playing.add(o);
     o.onended=()=>{playing.delete(o);o.disconnect();g.disconnect()};
     o.start(at);o.stop(at+length+.01)
   });
   lastLevel=level;busyUntil=now+notes.length*(length+.08)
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
   play(test?3:2,true);
   toast(test?'试听退潮预警 · 三声'+(enabled?'':'，日常提醒仍关闭'):'声音已开启 · 实时和回放均有提示音')
 }
 button.onclick=()=>control(false);
 $('testSound').onclick=()=>control(true);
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
     const risk=signalStyle(e.kind).risk;
     if(risk==='critical'){level=3;break}
     if(risk)level=2
   }
   play(level,manual)
 }
 return {notify}
}
