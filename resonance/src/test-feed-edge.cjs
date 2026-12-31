// Run with node test-feed-edge.cjs. No live requests or personal storage.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {rig}=require('./test-priority-stream.cjs');
const src=name=>fs.readFileSync(path.join(__dirname,name+'.js'),'utf8');
const day='2026-12-25',prior='2026-12-24',code='600001',rows=[{code,name:'样本甲'}];

test('08 A rejected opening quote cannot discard yesterday before a valid one arrives',async()=>{
 const x=rig({session:prior,rows,wait:90000,delay:()=>180,price:t=>t?10:11.01});
 await x.until(500);
 assert.equal(x.stream.session.day,prior);
 assert.equal(x.stream.session.yest.length,1);
 await x.until(3500);
 assert.equal(x.stream.session.day,day);
 assert.equal(x.stream.session.lines[code].tick.price,10);
 assert.deepEqual(x.calls.map(r=>r.at),[0,3000]);
 x.stream.stop();
 // Do not infer a nominal limit where the provider has no band.
 const y=rig({session:prior,rows,wait:90000,delay:()=>180,replay:{day,quote:(t,sym,c,f)=>{
   Object.assign(f,{2:c,3:12,4:10,30:'20261225100000'});
   return 'v_'+sym+'="'+f.join('~')+'";'
 }}});
 await y.until(500);
 assert.equal(y.stream.session.day,day);
 assert.equal(y.stream.session.lines[code].tick.price,12);
 y.stream.stop()
});

test('09 Ignore unobserved plate minutes even while the server publishes placeholders',async()=>{
 const window={},DateAtLunch=class extends Date{static now(){return Date.parse(day+'T12:30:00+08:00')}};
 const fetch=async url=>{
   if(url.includes('platelive_1'))return Response.json({date:day,series:{a:{value:{1130:2,1300:0,1500:0}}}});
   if(url.includes('ztlive_all'))return Response.json({date:day,result:'success',list:[]});
   return new Response('',{status:503})
 };
 vm.runInNewContext(src('feeds'),{window,Date:DateAtLunch,fetch,URLSearchParams,AbortController,setTimeout,clearTimeout});
 assert.equal((await window.Feeds.pools()).stamp,'11:30')
});

test('10 Late minute backfill cannot introduce out-of-band prices or rewind coverage',async()=>{
 const x=rig({wait:90000,rows,delay:()=>180});
 x.stream.prefer(rows,true);
 const l=x.stream.session.lines[code]={base:10,up:11,down:9,p:Array(242).fill(null),filled:20};
 l.p[5]=10.2;l.p[20]=10.3;
 x.feeds.minute=async c=>({code:c,day,prev:10,points:[
   ['09:30',9],['09:31',11],['09:35',11.01],['09:36',8.99],['09:37',10.4],['10:01',10.6]
 ]});
 await x.until(1000);
 assert.deepEqual([l.p[0],l.p[1],l.p[5],l.p[6],l.p[7],l.p[20],l.p[31]],[9,11,10.2,null,10.4,10.3,null]);
 assert.equal(l.filled,20);
 assert.equal(l.tick.time,'10:00:00');
 x.stream.stop()
});

test('11 A late detail contradicting an earlier second cannot hide that actual snapshot',async()=>{
 const x=rig({rows,wait:7000,delay:()=>1250,stamp:t=>t||1000});
 await x.until(4500);
 const l=x.stream.session.lines[code],i=x.Three.index('10:00:03');
 assert.equal(l.extra3[0][0],'10:00:01');
 x.useTrades(()=>['3/10:00:03/10','2/10:00:02/10.1','1/10:00:01/9']);
 await x.until(8700);
 assert(!l.recentEdges.some(([t,p])=>t==='10:00:01'&&p===9));
 const cell=x.scan().m.byCode.get(code).extra.get(i);
 assert.deepEqual(Array.from(cell.points,p=>Array.from(p)),[[36001,10],[36002,10.1]]);
 assert.equal(l.frames3[i],10);
 assert.deepEqual(x.recovered,[]);
 x.stream.stop()
});

test('12 A verified off-limit backup breaks queue continuity but never supplies depth',()=>{
 const {recordSeal,SealBook}=new Function(['model','live','seal-book'].map(src).join('\n')+
   '\nreturn {recordSeal,SealBook}')();
 const l={},q={up:11,down:9,price:11,bid:11,bidLots:500,ask:0,askLots:0};
 recordSeal(l,{...q,time:'10:00:00'});
 recordSeal(l,{...q,time:'10:00:03',price:9,backup:true});
 recordSeal(l,{...q,time:'10:00:06',bidLots:1000});
 assert.equal(SealBook.read(l.sealBook,'10:00:02',true).qty,500);
 assert.equal(SealBook.read(l.sealBook,'10:00:03',true).fresh,false);
 const resealed=SealBook.read(l.sealBook,'10:00:06',true);
 assert.equal(resealed.qty,1000);
 assert.equal(resealed.diff,null)
});

test('13 Either history source can arrive first without blocking the other',async()=>{
 const nodes=new Map(),$=id=>{
   if(!nodes.has(id))nodes.set(id,{addEventListener(){},showModal(){this.open=true}});
   return nodes.get(id)
 };
 for(const first of ['local','cloud']){
   nodes.clear();
   // Defer the two sources independently without relying on launch order.
   const release={};
   const defer=(key,value)=>new Promise(resolve=>{release[key]=()=>resolve(value)});
   const controls={$,window:{addEventListener(){}},location:new URL('https://radar.test/resonance/'),
     Model:{clock:()=>({day})},URL,AbortController,TextDecoder,setTimeout:()=>0,clearTimeout(){},
     historical:null,s:{},stop(){},esc:String,icon:()=>'',
     fetch:()=>defer('cloud',Response.json([{day:prior,total:1,minutes:1,ten:1}])),
     localArchive:{list:()=>defer('local',[{day,stamp:'10:00',frames:1,frames3:1,total:1}])}};
   vm.runInNewContext(src('history')+'\nstartHistory()',controls);
   $('historyButton').onclick();
   release[first]();
   await new Promise(resolve=>setImmediate(resolve));
   assert.match($('historyDays').innerHTML||'',new RegExp('data-source="'+first+'"'));
   release[first==='local'?'cloud':'local']();
   await new Promise(resolve=>setImmediate(resolve));
   assert.match($('historyDays').innerHTML,/data-source="local".*data-source="cloud"/)
 }
});

test('14 A late yesterday response cannot restart network work while replay is active',async()=>{
 const x=rig({session:prior,wait:500,rows,delay:()=>100});
 let labels=0,requests=0;
 x.feeds.yesterday=async()=>{requests++;await x.sleep(1500);return {day:prior,rows}};
 x.feeds.labels=async()=>{labels++;return new Map()};
 await x.until(600);
 assert.equal(requests,1);
 x.stream.stop();
 await x.until(2500);
 assert.equal(labels,0);
 assert.equal(x.stream.session.yest.length,0);
 x.stream.start();await x.until(4800);
 assert.equal(x.stream.session.yest.length,1);
 assert.equal(labels,1);
 assert.deepEqual(x.exceptions,[]);
 x.stream.stop();
 const y=rig({rows,wait:500,delay:()=>100});
 let started=false;
 y.feeds.labels=async codes=>{
   started=true;await y.sleep(1000);
   return new Map(codes.map(c=>[c,['late']]))
 };
 await y.until(600);
 assert(started);
 y.stream.stop();await y.until(1700);
 assert.equal(y.stream.session.yest[0].concepts,undefined)
});
