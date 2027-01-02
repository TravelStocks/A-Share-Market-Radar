'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const {summarize}=require('./rhythm-index.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,f));
const {matches,series}=new Function('RHYTHM_DAYS',
  read('cycle.js')+'\n'+read('rhythm-trail.js')+';return RhythmTrail')([]);
const title='量子与网络安全',day='2026-12-29';
const row=(title,label='分歧',level=2)=>({title,label,level,n:6,total:7,avg:-1.2});
const dates=['2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-28'];
function calendar(){
  const datesWithFuture=[...dates,day,'2026-12-30'];
  return new Map(datesWithFuture.map((d,i)=>[d,{day:d,prevDay:datesWithFuture[i-1],rhythm:[row(title)]}]))
}
test('five preceding sessions only, in order across weekends and with a live anchor',()=>{
  const catalog=calendar();
  const result=series(catalog,day,'',title);
  assert.deepEqual(result.cells.map(c=>c.day),dates);
  assert.equal(result.count,5);
  catalog.delete(day);
  assert.deepEqual(series(catalog,day,dates[4],title),result);
  for(const prev of [day,'2026-12-30','2026-11-31',''])
    assert(series(catalog,day,prev,title).cells.every(c=>c.missing==='缺档'))
});
test('do not skip missing, malformed or unconfirmed records to extend a streak',()=>{
  const catalog=calendar();
  const at=()=>series(catalog,day,'',title);
  for(const [rhythm,expected] of [
    [[], '待核'],[[row('AI应用')],'未列入'],[[row(title,'待核',0)],''],
    [[row(title,'持平',0)],''],[[{...row(title),n:2}],'待核'],
    [[{...row(title),groupOnly:true}],'待核'],[[row(title),row(title)],'待核']
  ]){
    catalog.get(dates[2]).rhythm=rhythm;
    assert.equal(at().count,2);
    assert.equal(at().cells[2].missing,expected)
  }
  catalog.delete(dates[2]);
  assert.deepEqual(at().cells.map(c=>c.day),['','',...dates.slice(2)]);
  catalog.get(dates[4]).prevDay=day;
  assert.equal(at().count,1)
});
test('same name first, digital aliases together, independent groups never averaged',()=>{
  const split=[row('量子科技'),row('网络安全')];
  assert.deepEqual(matches('数字经济',split),split);
  assert.deepEqual(matches('量子安全',split),split.slice(0,1));
  assert.deepEqual(matches('网络安全',split.slice(0,1)),[]);
  assert.deepEqual(matches('量子与网络安全',[row('数字经济与网络安全'),row(title)]),[row(title)]);
  const catalog=calendar();
  catalog.get(dates[4]).rhythm=split;
  catalog.get(dates[3]).rhythm=[row('量子科技与AI安全')];
  const r=series(catalog,day,'','数字经济与网络安全');
  assert.equal(r.count,0);
  assert.equal(r.cells[4].rows.length,2);
  assert.equal(r.cells[3].rows.length,1);
  catalog.get(dates[4]).rhythm=[row('机器人与稀土')];
  const mixed=series(catalog,day,'','机器人');
  assert(mixed.cells[4].joint);
  assert.equal(mixed.count,0);
  assert.equal(series(catalog,day,'','机器人设备').cells[4].missing,'未列入')
});
test('regenerate the stored summaries from public closes, reject a wrong date',()=>{
  const index=JSON.parse(read('../history/index.json'));
  for(const entry of index.filter(e=>e.rhythm&&e.day.startsWith('2026-12-'))){
    const data=JSON.parse(zlib.gunzipSync(read('../history/'+entry.day+'.json.gz')));
    assert.throws(()=>summarize(data,entry.prevDay),/Mismatched/);
    assert.deepEqual(summarize(data,entry.day),entry.rhythm,entry.day)
  }
});
