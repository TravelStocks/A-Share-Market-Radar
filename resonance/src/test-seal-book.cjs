// No live requests. Exercise the actual upstream field parser and archive merge.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=name=>fs.readFileSync(path.join(__dirname,name+'.js'),'utf8');
const {Model,SealBook,recordSeal,localArchive}=new Function(['model','live','local_archive','seal-book'].map(src).join('\n')+'\nreturn {Model,SealBook,recordSeal,localArchive}')();
const day='2025-12-30',code='002439',window={};
const fields=Array(50).fill('');
Object.assign(fields,{1:'Test',2:code,3:'21.30',4:'19.36',9:'21.30',10:'54366',19:'0.00',20:'0',30:'20251230100100',47:'21.30',48:'17.42'});
new Function('window','fetch',src('feeds'))(window,async()=>new Response('v_sz002439="'+fields.join('~')+'";'));
(async()=>{
 const get=async()=> (await window.Feeds.quotes([code],day))[code];
 const q=await get(),line={};
 assert.equal(q.bidLots,54366);assert.equal(q.bid,21.3);assert.equal(q.askLots,0);
 const quote=(time,bidLots,rest={})=>recordSeal(line,{...q,time,bidLots,...rest});
 const at=(t,sealed=true)=>SealBook.read(line.sealBook,t,sealed);
 recordSeal(line,q);recordSeal(line,q);assert.equal(line.sealBook.length,1);
 quote('10:00:59',3000);assert.equal(at('10:00:59'),null);
 quote('10:01:03',10000);
 assert.equal(at('10:01:02').qty,54366);assert.equal(at('10:01:03').diff,-44366);
 assert.equal(at('10:01:03').peak,54366);assert.equal(at('10:01:10').fresh,false);
 quote('10:01:06',8000,{ask:21.3,askLots:1});
 assert.equal(at('10:01:06').fresh,false);
 quote('10:01:09',4000);assert.equal(at('10:01:09').change,null);
 quote('10:01:12',100,{price:20,bid:20});assert.equal(at('10:01:12').fresh,false);
 quote('10:01:15',3000);assert.equal(at('10:01:15').diff,null);
 quote('10:01:18',1500);assert.equal(at('10:01:18').change,-50);
 quote('10:01:29',100);assert.equal(at('10:01:29').change,null);
 quote('11:30:00',555);assert.equal(at('12:59:59').qty,555);
 quote('13:00:00',777);assert.equal(at('13:00:00').change,null);
 quote('14:56:59',54366);quote('14:57:00',500);
 assert(!at('14:57:00').fresh);
 quote('15:00:00',500);quote('16:14:30',1100);
 assert.equal(at('15:00:00').qty,500);assert.equal(at('16:14:30').qty,1100);assert.equal(at('16:14:30').diff,null);
 const merged=localArchive.mergeLine({sealBook:line.sealBook.slice(0,7)},{sealBook:line.sealBook.slice(5)});
 assert.deepEqual(merged.sealBook,line.sealBook);
 for(const entry of [{bidLots:-1},{bidLots:0},{bidLots:2.3},{bid:21.29},{backup:true},{ask:null},{askLots:2},{up:null}]){
   const l={};recordSeal(l,{...q,...entry});assert.equal(l.sealBook,undefined)
 }
 fields[10]='';assert.equal((await get()).bidLots,null);
 fields[10]='not a number';assert.equal((await get()).bidLots,null);
 console.log('Quote fields, replay, gaps, breaks, reseal, auction, late snapshots, persistence and invalid depth passed.')
})().catch(e=>{console.error(e);process.exitCode=1})
