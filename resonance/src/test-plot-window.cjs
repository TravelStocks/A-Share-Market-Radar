// Exercise the real chart input handlers with deterministic canvas geometry.
// A chart click can put the whole desk into replay and silence live notices.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=['model','trend','plot'].map(name=>fs.readFileSync(path.join(__dirname,name+'.js'),'utf8')).join('\n');
function chart(width,clock){
 const handlers={},calls=[],frames=new Map(),ticks=[];
 let serial=0;
 const canvas={
   createLinearGradient:()=>({addColorStop(){}}),measureText:text=>({width:text.length*6}),
   fillText(text,x){if(/^\d\d:\d\d/.test(text))ticks.push(x)}
 };
 for(const fn of ['setTransform','clearRect','beginPath','setLineDash','moveTo','lineTo','stroke',
   'fillRect','roundRect','fill','arc','closePath'])canvas[fn]=()=>{};
 const rect={left:27,top:85};
 const graph={clientWidth:width,clientHeight:196,clientLeft:1,clientTop:1,getBoundingClientRect:()=>rect,
   addEventListener:(name,fn)=>handlers[name]=fn};
 const elements={graph,plot:{getContext:()=>canvas},cross:{getContext:()=>({...canvas,fillText(){}})},
   tip:{hidden:true,style:{}},noChart:{}};
 const ctx={window:{devicePixelRatio:1},ResizeObserver:class{observe(){}},$:key=>elements[key],
   seek:null,historical:false,s:{day:'2026-12-25'},reviewMode:true,tones:['#abcdef'],displayOrder:[0],
   names:['题材'],globalPool:()=>false,pct:String,num:Number.isFinite,sign:()=>'',esc:String,
   goto:i=>calls.push(i),requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial},
   cancelAnimationFrame:key=>frames.delete(key)};
 const {draw,t}=vm.runInNewContext(source+'\nconst timeline='+clock+',times=timeline.times,timeLabel=i=>times[i];'+
   '({draw:graphView(goto),t:timeline})',ctx);
 const values=t.times.map(()=>1),stats=[{avg:values,n:values,same:values.map(()=>({a:0,b:0,c:0}))}];
 const state={start:0,end:t.mid/20,span:t.mid,stats,sets:[[]],lines:[],on:[true],signals:[],live:true};
 function render(changes={}){
   Object.assign(state,changes);
   ticks.length=0;draw({...state});
   assert(ticks.length>=2,'a labelled trading window');
   return i=>ticks[0]+(ticks.at(-1)-ticks[0])*(i-state.start)/state.span
 }
 const point=(x,y=73)=>({clientX:x+rect.left+graph.clientLeft,clientY:y+rect.top+graph.clientTop});
 const move=x=>{
   handlers.pointermove(point(x));
   for(const [id,fn] of frames){frames.delete(id);fn()}
 };
 const click=(x,y)=>handlers.click(point(x,y)),key=key=>handlers.keydown({key,preventDefault(){}});
 return {render,click,key,move,calls,state,t,tip:elements.tip,empty:elements.noChart,handlers}
}
function verify(width,clock){
 const {render,click,key,move,calls,state,t,tip,empty,handlers}=chart(width,clock);
 const x=render(),end=state.end,earlier=end/2;
 // At 09:36 only 5% of the morning axis contains prices. Neither the
 // remaining 95% nor the value badges and left scale should enter replay.
 for(const blank of [x(t.mid/2),width-9,8])click(blank);
 click(x(earlier),2);click(x(earlier),184);
 assert.deepEqual(calls,[],'ignore unobserved time and chart margins');
 move(x(earlier));assert.equal(tip.hidden,false);
 move(x(t.mid/2));assert.equal(tip.hidden,true,'clear the old tooltip over future time');
 key('Enter');click(x(end));key('ArrowRight');key('Enter');
 assert.deepEqual(calls,[],'Enter and click keep the live last point following');
 key('ArrowLeft');key('Enter');key('Escape');key('Enter');
 click(x(earlier));
 assert.deepEqual(calls,[end-1,earlier],'earlier samples remain selectable, Escape clears focus');
 // Counterexample to suppressing every last point: an archive can select
 // its own end. A zoomed left edge is relative to start, never day zero.
 key('ArrowLeft');assert(!tip.hidden);handlers.blur();assert(tip.hidden);
 let stopped=false;
 key('ArrowLeft');handlers.keydown({key:'Escape',preventDefault(){},stopPropagation(){stopped=true}});
 assert(stopped&&tip.hidden,'Esc on a crosshair must not reset the replay');
 move(x(earlier));render({theme:'changed'});assert(tip.hidden,'no carry between themes');
 key('ArrowLeft');render({step:60});assert(tip.hidden,'clear the old slot on a different clock');
 const start=900/t.step,stop=2*start;
 const zoom=render({start,end:stop,span:stop-start,zoom:true,live:false});
 click(zoom(start));click(zoom(stop));
 assert.deepEqual(calls.slice(-2),[start,stop]);
 // Old or future values outside 09:45–10:00 cannot hide a missing window.
 const missing=t.times.map((_,i)=>i===start-1||i===stop+1?1:null);
 const row={v:missing,code:'600001',first:0,color:'#abcdef',quality:[]};
 state.stats[0].curve=missing;
 row.name='已选标的';
 render({lines:[row],pin:row.code});assert.equal(empty.hidden,false,'no visible stock or mean');
 key('Home');assert(tip.innerHTML.includes(row.name)&&tip.innerHTML.includes('缺报价'));
 key('Enter');key('PageDown');key('Enter');key('End');key('Enter');key('PageUp');key('Enter');
 assert.deepEqual(calls.slice(-4),[start,start+300/t.step,stop,stop-300/t.step]);
 key('Escape');
 render({lines:[]});assert.equal(empty.hidden,false,'outside mean alone is not visible');
 row.v=missing.slice();row.v[start]=1;
 render({lines:[row]});assert.equal(empty.hidden,true,'the first visible stock point counts');
 state.stats[0].curve=missing.slice();state.stats[0].curve[stop-1]=1;
 render({lines:[]});assert.equal(empty.hidden,true,'a mean inside the window counts');
 render({start:0,end:t.last,span:t.last,zoom:false});key('End');
 for(let j=0;j<25;j++)key('PageUp');
 key('Enter');key('PageDown');key('Enter');
 assert.deepEqual(calls.slice(-2),[t.mid-300/t.step,t.mid]);
}
for(const width of [1017,320])for(const clock of ['Three','Ten','Model'])verify(width,clock);
console.log('Chart click, keyboard, replay edges and empty windows passed at 2 widths × 3 clocks');
