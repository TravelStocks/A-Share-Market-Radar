// Compare the built-in sample, including every timestamp, with its source.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const text=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
const html=text('../index.html'),match=html.match(/const TRADE_TAPE=localTape\((.*)\);/);
assert(match);
const localTape=new Function(text('archive-tape.js')+'\nreturn localTape')();
assert.equal(localTape(null),null);
assert.deepEqual(localTape({stocks:{test:[[1,1.234]]}}).stocks.test,[[1,1.234]]);
const tape=localTape(JSON.parse(match[1])),source=JSON.parse(text('ten-sec.json'));
const list=Object.keys(tape.stocks);assert.deepEqual(list,Object.keys(source.stocks));
assert(Object.getOwnPropertyDescriptor(tape.stocks,list[0]).get);
let n=0;
for(const code of list){
 const rows=tape.stocks[code];assert.strictEqual(rows,tape.stocks[code]);
 assert.deepEqual(rows,source.stocks[code]);n+=rows.length
}
assert.deepEqual(tape,source);console.log(list.length,'symbols and',n,'timestamp/price pairs match');
