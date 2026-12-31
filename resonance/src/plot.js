function graphView(goto){
 const plot=$('plot'),cross=$('cross'),tip=$('tip'),el=$('graph');
 let w,h,left,right,low,high,zero,base,bottom,X,Y,S,timeLabels=[],hover=-1,hoverY=-1,px=1;
 let cursorFrame=0,lastPointer,tipMarkup='';
 function ctx(canvas){
  const a=Math.round(w*px),b=Math.round(h*px);
  if(canvas.width!==a||canvas.height!==b){canvas.width=a;canvas.height=b}
  const c=canvas.getContext('2d');c.setTransform(px,0,0,px,0,0);c.clearRect(0,0,w,h);return c
 }
 // Set canvas fonts outside the document's layout tree. This avoids
 // forcing layout of the entire desk half-way through every quote update.
 let buffer=null;
 if(typeof OffscreenCanvas==='function'){
   const surface=new OffscreenCanvas(1,1);
   if(surface.getContext('2d'))buffer=surface
 }
 const mono='"Cascadia Mono",Consolas,monospace';
 function draw(data,resize=false){
  if(S&&(S.day!==data.day||S.step!==data.step||S.theme!==data.theme)){
    cancelPointer();hover=-1;hoverY=-1
  }
  S=data;
  // ResizeObserver delivers layout changes before paint. Do not force
  // a full layout between updating the overview and drawing the table.
  if(resize||!w||!h){w=el.clientWidth;h=el.clientHeight}
  if(!w||!h)return;
  const small=w<600;
  px=Math.min(window.devicePixelRatio||1,2.5);
  const g=ctx(buffer||plot),n=S.end,{start,span}=S;
  const caption=$('traceCaption'),showName=!!caption&&w<600&&h>=196;
  if(caption)caption.hidden=!showName;
  left=small?37:50;right=w-(small?48:67);bottom=h-78;zero=h-50;base=showName?38:14;
  const wide=right-left;
  X=i=>left+wide*(i-start)/span;
  let min=0,max=0,visible=false;
  const ext=v=>{for(let i=start;i<=n;i++)if(num(v[i])){visible=true;min=Math.min(min,v[i]);max=Math.max(max,v[i])}};
  S.stats.forEach((st,j)=>{if(S.on[j])ext(st.curve||st.avg)});
  S.lines.forEach(r=>ext(r.v));
  const gridRows=Math.max(2,Math.min(6.5,(bottom-base)/14-1));
  let step=[.2,.5,1,2,2.5,5,10,20].find(v=>(max-min)/v<=gridRows)||20;
  if(max===min){step=2;max=4;min=-4}
  high=Math.max(step,Math.ceil(max/step)*step);low=Math.min(-step,Math.floor(min/step)*step);
  // Rounded limit prices often read ±10.02%. Leave headroom without adding
  // another five-point grid interval. Larger moves still expand the scale.
  if(reviewMode&&step>=2&&max<=10.5&&min>=-10.5){
    high=Math.min(high,10.65);low=Math.max(low,-10.65)
  }
  Y=v=>base+(high-v)/(high-low)*(bottom-base);
  const line=(x1,y1,x2,y2,color,width=1,dash=[])=>{
    g.beginPath();g.lineWidth=width;g.strokeStyle=color;g.setLineDash(dash);g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();g.setLineDash([])
  };
  function label(txt,x,y,color,align='left',size=12,font=mono){
   g.font=size+'px '+font;g.fillStyle=color;g.textAlign=align;g.textBaseline='middle';g.fillText(txt,x,y)
  }
  const bg=g.createLinearGradient(0,base,0,bottom);
  bg.addColorStop(0,'#f5737607');bg.addColorStop(.5,'#12161f00');bg.addColorStop(1,'#2edb9906');
  g.fillStyle=bg;g.fillRect(left,base,wide,bottom-base);
  for(let k=Math.ceil(low/step);k<=Math.floor(high/step);k++){
    const v=Math.round(k*step*100)/100,y=Y(v);
    line(left,Math.round(y)+.5,right,Math.round(y)+.5,v===0?'#586574':'#29303b',1,v===0?[5,4]:[2,5]);
    label((v>0?'+':'')+v+'%',left-7,y,v===0?'#e6edf9':'#a1afc4','right',small?10:12);
  }
  const split=timeline.mid+.5,zoom=S.zoom;
  const opening=!zoom&&span<timeline.mid;
  const divisions=zoom?(small?3:5):opening?(small||span*timeline.step===900?3:6):(small?4:8);
  const ticks=Array.from({length:divisions+1},(_,i)=>{
    if(zoom||opening)return start+Math.round(i*span/divisions);
    if(span===timeline.mid)return i*span/divisions;
    // Keep the two distinct observations at 11:30 and 13:00.
    const slot=i*2*timeline.mid/divisions;
    return slot===timeline.mid?split:slot+(slot>timeline.mid?1:0)
  });
  if(zoom&&split>start&&split<start+span)line(X(split),base,X(split),zero+17,'#486176',1,[5,5]);
  timeLabels=[];
  for(const i of ticks){
   const x=X(i);line(x,base,x,zero+17,i===split?'#434f61':'#242b36',1,i===split?[5,5]:[]);
   const text=i===split?(small?'午休':'11:30 / 13:00'):zoom?times[i]:times[i].slice(0,5);
   label(text,x,h-13,'#90a4ba','center',small?10:12);
   timeLabels.push({x,half:g.measureText(text).width/2+2});
  }
  const bars=(S.stats[3]||S.stats[0]).same;
  line(left,zero,right,zero,'#364753');
  label('同涨',left-8,zero-10,'#ed8889','right',11,'Microsoft YaHei');
  label('同跌',left-8,zero+10,'#53cba3','right',11,'Microsoft YaHei');
  label('100%',right+7,zero-12,'#8297ac','left',10);label('100%',right+7,zero+12,'#8297ac','left',10);
  const bw=Math.max(.7,wide/span*.76);
  // The two halves never overlap. Keep individual translucent strokes
  // but change the drawing state twice, not once per observation.
  g.fillStyle='#ff787aa8';
  for(let i=start;i<=n;i++){
    const {a,c}=bars[i];if(a&&c)g.fillRect(X(i)-bw/2,zero-1,bw,-17*a/c)
  }
  g.fillStyle='#37c89caa';
  for(let i=start;i<=n;i++){
    const {b,c}=bars[i];if(b&&c)g.fillRect(X(i)-bw/2,zero+1,bw,17*b/c)
  }
  function curve(v,color,width,alpha=1,from=start,until=n,dash=[]){
    g.strokeStyle=color;g.globalAlpha=alpha;g.lineWidth=width;g.lineJoin='round';g.lineCap='round';g.setLineDash(dash);
    g.beginPath();let pen=false;
    for(let i=from;i<=Math.min(until,n);i++){
      if(Number.isNaN(v[i]))continue;
      if(!num(v[i])){pen=false;continue}
      if(pen&&i<until&&i<n&&v[i]===v[i-1]&&v[i]===v[i+1])continue;
      if(pen)g.lineTo(X(i),Y(v[i]));else{g.moveTo(X(i),Y(v[i]));g.lineTo(X(i)+.04,Y(v[i]))}
      pen=true;
    }g.stroke();g.setLineDash([]);g.globalAlpha=1;
  }
  function dot(x,y,color,r=3){
    g.beginPath();g.fillStyle=color;g.arc(x,y,r,0,Math.PI*2);g.fill();g.strokeStyle='#0c1621';g.lineWidth=1.15;g.stroke();
  }
  const path=r=>reviewMode?Trend.trace(r.v,[r],timeline,n):r.v;
  const compared=S.lines.filter(r=>r.compared),highlight=S.pin||compared.length;
  for(const r of S.lines){
    if(r.code===S.pin||r.compared)continue;
    const opacity=highlight ? .15:S.lines.length>40?.19:S.lines.length>12?.38:.68;
    curve(path(r),r.color,1.2,opacity);
    if(n===0&&num(r.v[0])&&!highlight)dot(X(0),Y(r.v[0]),r.color,2.6);
    if(S.lines.length<20&&r.j!==1&&num(r.v[r.first])&&r.first>=start&&r.first<=n&&!highlight)dot(X(r.first),Y(r.v[r.first]),r.color,2.8)
  }
  const tags=[];
  for(const j of [2,0,1,3]){
    if(!S.on[j])continue;
    const raw=S.stats[j].curve||S.stats[j].avg,col=tones[j];
    const a=reviewMode?Trend.trace(raw,S.sets[j],timeline,n):raw;
    const solo=reviewMode&&j===3&&!S.lines.length&&S.on.filter(Boolean).length===1;
    if(solo){
      // Fill individual runs only. Missing prices must remain visible gaps.
      const fade=g.createLinearGradient(0,base,0,bottom);
      fade.addColorStop(0,col+'48');fade.addColorStop(1,col+'02');
      g.fillStyle=fade;g.beginPath();
      let prev=-1;
      for(let i=start;i<=n;i++){
        if(Number.isNaN(a[i]))continue;
        if(!num(a[i])){
          if(prev>=0){g.lineTo(X(prev),bottom);g.closePath();prev=-1}
          continue
        }
        if(prev<0)g.moveTo(X(i),bottom);
        g.lineTo(X(i),Y(a[i]));prev=i
      }
      if(prev>=0){g.lineTo(X(prev),bottom);g.closePath()}
      g.fill()
    }
    curve(a,'#121822',3.8,.8);curve(a,col,solo?2.5:2,highlight ? .65:1);
    if(solo&&num(a[n]))line(X(n),Y(a[n]),right,Y(a[n]),col+'80',1,[3,4]);
    if(num(a[n]))tags.push({y:Y(a[n]),color:col,value:a[n]});
  }
  for(const r of compared){
    const v=path(r);curve(v,'#0c1621',4,.78);curve(v,r.color,r.code===S.pin?3:2.2);
    if(num(r.v[n]))dot(X(n),Y(r.v[n]),r.color,r.code===S.pin?5:3.7)
  }
  for(const e of S.signals){
    if(e.i>n||e.i<start)continue;
    const j=signalLayer(e),st=S.stats[j],a=(st.curve||st.avg)[e.i];
    if(!S.on[j]||!num(a))continue;
    const x=X(e.i),y=Y(a),up=!signalStyle(e.kind).risk,dy=up?1:-1;
    if(e.type==='relay'&&!e.followers){
      g.beginPath();g.arc(x,y,3.2,0,2*Math.PI);g.strokeStyle=up?'#ff777e':'#47d4ac';g.lineWidth=1.8;g.stroke();continue
    }
    g.beginPath();g.moveTo(x,y+dy*4);g.lineTo(x+4.6,y+dy*12);g.lineTo(x-4.6,y+dy*12);g.closePath();
    g.fillStyle=e.kind==='集中触板'?'#ffcf74':up?'#ff777e':'#47d4ac';g.fill();
    g.strokeStyle='#101924';g.lineWidth=1;g.stroke()
  }
  const focus=S.lines.find(r=>r.code===S.pin);
  if(focus&&!focus.compared){
    const v=path(focus);curve(v,'#111b27',4.4);curve(v,'#ffe293',2.3);
    if(num(focus.v[n]))tags.push({y:Y(focus.v[n]),color:'#ffe293',value:focus.v[n]})
  }
  const gap=Math.min(21,Math.floor((bottom-base)/Math.max(1,tags.length-1)));
  tags.sort((a,b)=>a.y-b.y);let p=base-gap;
  for(const t of tags){t.top=Math.max(p+gap,t.y);p=t.top}
  p=bottom+gap;
  for(const t of tags.reverse()){
    t.top=Math.min(t.top,p-gap);p=t.top;
    const x=X(n);
    dot(x,t.y,t.color,3.7);
    if(Math.abs(t.top-t.y)>2)line(right,t.y,right+6,t.top,t.color);
    const solo=reviewMode&&tags.length===1&&!S.lines.length;
    g.fillStyle=solo?t.color:t.color+'24';g.beginPath();g.roundRect(right+5,t.top-(gap-1)/2,w-right-7,gap-1,4);g.fill();
    label(pct(t.value,small?1:2),right+(w-right)/2+1,t.top,solo?'#08192d':t.color,'center',small?10:12)
  }
  if(n<timeline.last)line(X(n),base,X(n),zero+17,'#8ba7c3',1,[3,4]);
  $('noChart').hidden=visible;
  const clock=Model.clock();
  $('noChart').textContent=!historical&&seek==null&&s.day===clock.day&&clock.hm<'09:30'?
    '开盘前 · 等待 09:30 分时行情':'当前时点暂无可画分时，可切换题材、图层或时间';
  if(buffer){
    const screen=ctx(plot);
    screen.setTransform(1,0,0,1,0,0);screen.drawImage(buffer,0,0)
  }
  inspect(hover,hoverY)
 }
 function inspect(i,y){
  if(!S||!w||!h)return;
  const g=ctx(cross);hover=i;hoverY=y;
  if(i<S.start||i>S.end||!w){hover=-1;tip.hidden=true;return}
  const x=X(i);
  g.strokeStyle='#829eb5';g.setLineDash([4,4]);g.beginPath();g.moveTo(x,base);g.lineTo(x,zero+20);
  if(y>=base&&y<=bottom){g.moveTo(left,y);g.lineTo(right,y)}g.stroke();g.setLineDash([]);
  // Keep the hovered time legible against any density of price lines.
  const stamp=timeLabel(i),tagW=stamp.length>5?70:50;
  const tagX=Math.min(w-tagW-2,Math.max(2,x-tagW/2));
  // Mask the entire underlying tick, including any partially covered digits.
  g.fillStyle='#0c1420';
  for(const tick of timeLabels)if(tick.x+tick.half>tagX-3&&tick.x-tick.half<tagX+tagW+3)
    g.fillRect(tick.x-tick.half,h-22,tick.half*2,18);
  g.fillStyle='#294d77';g.beginPath();g.roundRect(tagX,h-25,tagW,21,4);g.fill();
  g.fillStyle='#f2f8ff';g.font='600 12px '+mono;g.textAlign='center';g.textBaseline='middle';
  g.fillText(stamp,tagX+tagW/2,h-14);
  const mark=(v,c)=>{
    if(!num(v))return;g.beginPath();g.fillStyle=c;g.arc(x,Y(v),3.5,0,Math.PI*2);g.fill();g.strokeStyle='#0e1b25';g.stroke()
  };
  let html='<div><b>'+timeLabel(i)+'</b><span class="muted">较昨收</span></div>';
  for(const e of S.signals.filter(e=>e.i===i))html+='<div style="color:#ffcf74">'+e.kind+'　'+esc(e.name)+'</div>';
  displayOrder.forEach(j=>{
    const s=S.stats[j];
    if(!S.on[j])return;
    const value=(s.curve||s.avg)[i];
    mark(value,tones[j]);html+='<div style="color:'+tones[j]+'"><span>'+(globalPool(j)?(j===1?'全市昨封':'全市跌停'):names[j])+' · '+s.n[i]+'</span><b class="num">'+(s.curve&&!num(value)&&s.n[i]?'样本不足':pct(value))+'</b></div>'
  });
  const rank=r=>r.code===S.pin?0:r.compared?1:2;
  // Keep a highlighted security in the readout even on a real gap.
  // Its missing price must not be replaced by a neighbour's quote.
  const stocks=S.lines.filter(r=>r.code===S.pin||num(r.v[i])).sort((a,b)=>rank(a)-rank(b)||Math.abs(Y(a.v[i])-y)-Math.abs(Y(b.v[i])-y));
  stocks.slice(0,w<550?4:6).forEach((r,k)=>{
    const color=r.code===S.pin&&!r.compared?'#ffe293':r.color;
    if(!k||r.compared)mark(r.v[i],color);
    const asof=timeline.step<60&&r.quality[i]===3?' · 沿用 '+timeline.hms(r.bucket[i]):'';
    const value=num(r.v[i])?pct(r.v[i]):'缺报价';
    html+='<div class="'+(!k?'sep':'')+'"><span><i class="dot" style="--tone:'+color+'"></i>'+esc(r.name)+asof+'</span><b class="num '+sign(r.v[i])+'">'+value+'</b></div>'
  });
  const {a,b,c}=(S.stats[3]||S.stats[0]).same[i];
  if(c)html+='<div class="sep">5 分钟 <span>'+a+' 涨 · '+b+' 跌 / '+c+'</span></div>';
  if(tipMarkup!==html){tip.innerHTML=html;tipMarkup=html}
  tip.hidden=false;
  // Resolve % against the rendered tooltip. No width read or forced
  // layout after changing its contents, even for long names on mobile.
  const side=x<w/2?(x+12)+'px':'calc('+(x-12)+'px - 100%)';
  tip.style.transform='translateX(clamp(0px,'+side+',calc('+w+'px - 100%)))'
 }
 // Price tags, axes and untouched future time are not replay controls.
 function point(e){
  const box=el.getBoundingClientRect(),x=e.clientX-box.left-(el.clientLeft||0),y=e.clientY-box.top-(el.clientTop||0);
  if(x<left||x>X(S.end)||y<base||y>zero+20)return [-1,0];
  return [S.start+Math.round((x-left)/(right-left)*S.span),y]
 }
 function locate(i){
  if(i>=S.start&&i<=S.end&&(!S.live||i<S.end))goto(i)
 }
 function cancelPointer(){
  if(cursorFrame)cancelAnimationFrame(cursorFrame);
  cursorFrame=0;lastPointer=null
 }
 el.addEventListener('pointermove',e=>{
  if(!S||!w)return;
  lastPointer=e;
  if(!cursorFrame)cursorFrame=requestAnimationFrame(()=>{
   cursorFrame=0;inspect(...point(lastPointer));lastPointer=null
  })
 },{passive:true});
 function clearPreview(){cancelPointer();inspect(-1,0)}
 el.addEventListener('pointerleave',clearPreview);
 el.addEventListener('blur',clearPreview);
 el.addEventListener('pointercancel',clearPreview);
 el.addEventListener('click',e=>{cancelPointer();if(S&&w){locate(point(e)[0]);inspect(-1,0)}});
 el.addEventListener('keydown',e=>{
  if(!S||!w)return;
  cancelPointer();
  if(['ArrowRight','ArrowLeft','Home','End','PageUp','PageDown'].includes(e.key)){
    e.preventDefault();
    const from=hover<S.start?S.end:hover;
    let i=from;
    if(e.key==='Home')i=S.start;
    else if(e.key==='End')i=S.end;
    else if(e.key==='PageUp')i=timeline.back(from,5);
    else if(e.key==='PageDown'){
      i+=300/timeline.step;
      if(from<=timeline.mid&&i>timeline.mid)i++
    }else i+=e.key==='ArrowLeft'?-1:1;
    inspect(Math.min(S.end,Math.max(S.start,i)),h/2)
  }
  if(e.key==='Enter'&&hover>=0)locate(hover);
  if(e.key==='Escape'&&hover>=0){e.preventDefault();e.stopPropagation?.();inspect(-1,0)}
 });
 new ResizeObserver(()=>{if(S)draw(S,true)}).observe(el);
 return draw
}
