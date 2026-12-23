const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const dir = __dirname;
const seed = JSON.parse(fs.readFileSync(path.join(dir,'review-seed.json'),'utf8'));
const code = fs.readFileSync(path.join(dir,'review-source.js'),'utf8');
const replies = [];
const calls = [];
const ctx = vm.createContext({URL,Date,AbortController,setTimeout,clearTimeout,fetch:async(url,opts)=>{
  calls.push({url,opts});
  const next = replies.shift();
  if (next instanceof Error) throw next;
  return {ok:true,text:async()=>next};
}});
vm.runInContext(code+';globalThis.source=ReviewSource',ctx);
const api = ctx.source;
const store = new Map();
ctx.localStorage = {getItem:key=>store.get(key)??null};
const names = {'002583':'海能达','002268':'电科网安','000573':'粤宏远A'};
assert.equal(api.plans(seed,names).length,3);
assert.equal(api.plans(seed,names)[0].executionDay,'2026-12-22');
const key = 'a-share-operation-plan-' + seed.day + '-v2';
const holdKey = 'a-share-holding-plan-' + seed.day + '-v1';
assert.equal(api.holdingKey(seed.day),holdKey);
const holdingSource={...seed,holdings:[{code:'002583',name:'海能达'}]};
store.set(holdKey,'[]');assert.equal(api.holdings(holdingSource,names).length,0);
store.set(holdKey,'bad json');assert.equal(api.holdings(holdingSource,names)[0].code,'002583');
const longNote='独立记录 < 5% & 观察'.repeat(30);
store.set(holdKey,JSON.stringify([{stock:'待填'},{stock:'电科网安',positionSize:'10%',position:'前排',nextStrategy:longNote},
  {stock:'002268'},{stock:'海能达（002583）'},{stock:'未知'}]));
const held=api.holdings(seed,names);
assert.equal(held.map(s=>s.code).join(','),'002268,002583');
assert.equal(held[0].nextStrategy,longNote);assert.equal(held[0].positionSize,'10%');
assert.equal(api.plans(seed,names).length,3);
store.set(key,'[]');assert.equal(api.plans(seed,names).length,0);
store.set(key,JSON.stringify([{stock:'电科网安',stockCode:'002583',type:'Plan A',theme:'网络安全'}]));
assert.equal(api.plans(seed,names)[0].code,'002268');
assert.equal(api.plans(seed,names)[0].executionDay,'2026-12-22');
store.set(key,JSON.stringify([{stock:'不认识的名称',stockCode:'002583'}]));
assert.equal(api.plans(seed,names).length,0);
store.set(key,JSON.stringify([{stock:'002583'},{stock:'电科网安（002268）'}]));
assert.equal(api.plans(seed,names).map(p=>p.code).join(','),'002583,002268');
store.set(key,'bad json');assert.equal(api.plans(seed,names).length,3);
store.clear();
assert.equal(api.valid(seed),true);
assert.equal(seed.groups.length,4);
assert.equal(seed.groups.reduce((n,g)=>n+g.stocks.length,0),30);
assert.equal(seed.groups[0].stocks[0].code,'002268');
assert.equal(new Set(seed.groups.flatMap(g=>g.stocks.map(s=>s.code))).size,27);
for (const mutate of [d=>d.day='2026-02-30',d=>d.url='https://evil.test/pages/a.html#review-ladders',d=>d.groups=[],d=>d.groups[0].stocks[0].code=2268,d=>d.groups[0].stocks.push(d.groups[0].stocks[0]),d=>d.groups[0].stocks[0].name='<img src=x>',d=>d.groups[0].stocks[0].role='']) {
  const d=structuredClone(seed);mutate(d);assert.equal(api.valid(d),false);
}
(async()=>{
  for(const [reply,pattern] of [['{}',/目录/],['[]',/目录/],['bad json',/目录/],[JSON.stringify([{date_iso:'2026-12-21',page_path:'https://evil.test/a.html'}]),/路径/],[new Error('offline'),/网络/]]) {
    replies.push(reply);await assert.rejects(api.latest(),pattern);
  }
  assert(calls.every(c=>c.opts.credentials==='omit' && c.opts.signal && c.opts.redirect==='error'));
  console.log('ReviewSource: seed, validation, malformed directory, path safety and network failures passed. Browser DOM extraction requires integration test.');
})().catch(e=>{console.error(e);process.exitCode=1;});
