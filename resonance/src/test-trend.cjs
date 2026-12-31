// Cursor and data-gap rules of the enlarged stock chart and compact traces.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const src=f=>fs.readFileSync(path.join(__dirname,f+'.js'),'utf8');
const {Trend,Three,Ten,Model}=new Function(src('model')+'\n'+src('trend')+';return {Trend,Three,Ten,Model}')();
for(const clock of [Three,Ten,Model]){
 const {mid,last}=clock;
 const m=60/clock.step,view=(i,zoom=false)=>Trend.windowRange(clock,Trend.session(clock,i),zoom);
 for(const minutes of [15,30,60,90,120]){
   assert.deepEqual(view(minutes*m),{start:0,span:minutes*m});
   assert.ok(view(minutes*m+1).span>minutes*m);
 }
 assert.equal(view(6*m).span,15*m);
 assert.equal(view(4*m,true).span,5*m);
 assert.equal(view(6*m,true).span,10*m);
 assert.equal(view(14*m,true).span,15*m);
 assert.deepEqual(view(mid+1),{start:0,span:last});
 assert.deepEqual(view(mid+1,true),{start:mid-15*m,span:15*m+1});
 assert.deepEqual(view(last,true),{start:last-15*m,span:15*m});
 for(const t of ['09:30','10:30','11:30','11:30:01','12:59:59']){
   const i=clock.index(t,true);
   assert.deepEqual(Trend.session(clock,i,t),{morning:true,end:Math.min(i,mid),span:mid,slots:24});
 }
 for(const i of [mid+1,last])assert.deepEqual(Trend.session(clock,i),{morning:false,end:i,span:last,slots:48});
}
const text=src('app');
const spark=new Function('num',text.slice(text.indexOf('function spark('),text.indexOf('let s,compiled'))+';return spark')(Number.isFinite);
const row=points=>({raw:points.map(([t,price])=>({sec:Three.toSec(t),price}))});
const trade=row([['09:33',11],['09:30',10],['09:35',9],['09:36:02',10.5],['09:36:03',12],['11:30',10.2],['12:30',77],['13:00',9.9],['15:00',11]]);
const open=Trend.bars(trade,Three.toSec('09:36:02'));
assert.deepEqual(open[0],{open:10,high:11,low:9,close:9,end:34500});
assert.deepEqual(open[1],{open:10.5,high:10.5,low:10.5,close:10.5,end:34562});
assert(!open[2]);
const scrambled=row([['09:35',9],['09:30',10],['09:32',13],['09:35',8],['09:30',11],
  ['09:35:01',500],['09:34',Infinity],['09:30',0]]);
assert.deepEqual(Trend.bars(scrambled,34500)[0],{open:10,high:13,low:8,close:8,end:34500});
const full=Trend.bars(trade,54000);
assert.equal(full.length,48);assert(!full[2]);assert.equal(full[1].high,12);
assert.equal(full[23].close,10.2);assert.equal(full[24].open,9.9);assert.equal(full[47].close,11);
assert(!full.some(x=>x?.high===77));
const tape=Trend.bars({...trade,history:true},34562);
assert.equal(tape[1].high,10.5);assert(!tape[2]);
assert.equal(Trend.bars({...trade,history:true},54000)[3].close,12);
const late={...row([['11:30',10],['13:05:03',10]]),history:true};
assert(!Trend.bars(late,46800)[24],'morning close does not open the afternoon');
assert(!Trend.bars(late,47103)[24],'no afternoon candle before a trade');
assert.equal(Trend.bars(late,47103)[25].open,10);
assert(!Trend.bars(late,47400)[26],'no new empty candle at a closing boundary');
for(const clock of [Three,Ten]){
 const k=60/clock.step,values=Array(4*k+1).fill(null),quality=new Uint8Array(values.length);
 for(const i of [0,k,2*k,4*k]){values[i]=i/k;quality[i]=1}
 const r={quality};
 const draw=Trend.trace(values,[r],clock,4*k);
 assert.deepEqual(draw.filter(Number.isFinite),[0,1,2,4]);
 assert(Number.isNaN(draw[1]));
 assert.equal(draw[3*k],null);
 assert.equal(Trend.trace(values,[r],clock,k-1)[1],null,'no next quote at the cursor');
 assert.equal(values[1],null,'no writes into analysis arrays');
 const svg=spark(draw,'#ccc',false,null,true);
 assert(!/NaN|undefined/.test(svg));
 assert.deepEqual(svg.split('<path d="')[1].split('"')[0].match(/[LM]/g),['M','L','L','M']);
 const q=quality.slice(),v=values.slice();v[2]=-6;q[2]=2;
 assert.equal(Trend.trace(v,[r,{quality:q}],clock,4*k)[2],-6);
 assert.equal(Trend.trace(v,[r,{quality:q}],clock,4*k)[1],null);
 const midday=Array(clock.last+1).fill(null),all=new Uint8Array(midday.length);
 for(const i of [clock.mid,clock.mid+1,clock.mid+1+k]){midday[i]=9;all[i]=1}
 const m=Trend.trace(midday,[{quality:all}],clock,clock.last);
 assert.equal(m[clock.mid+1],9);assert(Number.isNaN(m[clock.mid+2]));
}
console.log('Minute trace continuity, real gaps, fast moves, morning/afternoon sessions and 5-minute OHLC cursor bounds passed.');

// A last live 1-minute cell can contain a timed :32 quote. The header,
// K close and plotted marker must agree on its price and trading second.
{
 const code='600000',s={day:'2026-12-30',stamp:'09:31',asof:'09:31:32',yest:[],up:[],down:[],lines:{
   [code]:{base:10,p:[10,10],tick:{i:1,time:'09:31:32',price:10.8}}
 }};
 const stock={code,name:'样本'},m=Model.compile(s,false,false,null,[{title:'题材',stocks:[stock]}]),row=m.byCode.get(code);
 const time=text.slice(text.indexOf('function timeLabel('),text.indexOf('const esc='));
 const nodes={},$=id=>nodes[id]??={children:[],attrs:{},clientWidth:620,showModal(){this.open=true},
   setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]}};
 const viewer=new Function('Model','compiled','s','tableRows','$',time+
   'const top=compiled.end,max=top,timeline=Model,times=Model.times,reviewMode=true,historical=false,window={addEventListener(){}},'+
   'stop=()=>{},sign=()=>"",esc=String,fmtPrice=x=>x.toFixed(2),pct=String,num=Number.isFinite,set=(id,html)=>$(id).textContent=html;'+
   src('trend')+';return Trend;')(Model,m,s,[row],$);
 viewer.init();viewer.open(row);
 assert.match($('trendPoint').textContent,/09:31:32/);
 assert.match($('trendPoint').textContent,/10\.80/);
 assert(+$('trendMark').attrs.cy>=14&&+$('trendMark').attrs.cy<=246);
 $('trendSwitch').onclick({target:{dataset:{chart:'k'}}});
 assert.match($('trendPoint').textContent,/09:31:32.*形成中.*收 <b>10\.80/);
}
