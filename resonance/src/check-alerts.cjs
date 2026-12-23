// Offline browser regression. Read prices from the archive, independently of the app's event builder.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const data = require('./session.json');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href+'?view=market';
const pools = [...data.yest, ...data.up, ...data.down];
const names = new Map(pools.map(x => [x.code, x.name]));
const robot = new Set(pools.filter(x => x.tags.some(t => t.replace(/概念$/, '') === '机器人')).map(x => x.code));
const move = new Set(['涨超5%', '跌超5%']);
const board = new Set(['涨停', '回封', '炸板', '跌停', '撬板', '再跌停']);
const key = e => [e.code, e.kind, e.time].join('/');
function minute(time) {
  const [h,m,s=0] = time.split(':').map(Number);
  const t = h*60+m;
  if(t<570)return 0;
  return Math.min(241, (t<780 ? t-570 : t-780+121)+(s>0?1:0));
}
// Integer fen comparisons avoid treating exactly 5.00% as a breach.
function crossings(code, last) {
  const {base, p} = data.lines[code], ref = Math.round(base*100);
  const rows = [];
  let state = 0;
  for(let i=0;i<=last;i++){
    if(!p[i])continue;
    const delta = (Math.round(p[i]*100)-ref)*100;
    const side = Math.abs(delta)>5*ref ? Math.sign(delta) : 0;
    if(side&&side!==state)rows.push([i,side>0?'涨超5%':'跌超5%']);
    state=side;
  }
  return rows;
}
(async()=>{
  assert.equal(data.day,'2026-12-18');
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    const page=await browser.newPage({offline:true,viewport:{width:1600,height:1060}});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.setDefaultTimeout(5000);
    const $=selector=>page.locator(selector);
    const scope=n=>$('#scope [data-scope="'+n+'"]').click();
    const list=async()=>$('#events .evt').evaluateAll(nodes=>nodes.map(node=>({
      code:node.dataset.stock||'',kind:node.dataset.kind,time:node.querySelector('time').textContent.trim(),
      badge:node.querySelector('.badge').textContent.trim(), name:node.querySelector('.ename').textContent.trim()
    })));
    const seek=async hm=>{
      await $('#track').evaluate((el,n)=>{el.value=String(n);el.dispatchEvent(new Event('input',{bubbles:true}))},minute(hm));
      assert.equal(await $('#moment').innerText(),hm);
    };
    const check=async hm=>{
      await seek(hm);
      const rows=await list(),last=minute(hm);
      assert.equal(new Set(rows.map(key)).size,rows.length,hm+' 重播');
      const displayed=new Set(await $('#tb tr[data-code]').evaluateAll(trs=>trs.map(tr=>tr.dataset.code)));
      for(const e of rows){
        assert(e.kind&&e.badge&&e.name,hm+' 缺少异动内容');
        assert(minute(e.time)<=last,hm+' 异动穿越 '+key(e));
        if(e.code){
          assert(displayed.has(e.code),hm+' 非当前成分股 '+key(e));
          assert(e.name.includes(names.get(e.code)),key(e)+' 股票名');
        }
      }
      // Yesterday's members with complete price histories and no intraminute limit-up events.
      for(const c of ['603009','301210','000678','603400','603728','301602','603758']){
        const records=rows.filter(e=>e.code===c&&move.has(e.kind)).map(e=>[minute(e.time),e.kind]);
        assert.deepEqual(records.sort((a,b)=>a[0]-b[0]),crossings(c,last),hm+' 阈值穿越 '+c);
      }
      console.log(hm,'全部',rows.length,'涨跌停及开板',rows.filter(e=>board.has(e.kind)).length,'±5%',rows.filter(e=>move.has(e.kind)).length);
      return rows;
    };
    const has=(rows,c,kind,hm)=>rows.some(e=>e.code===c&&kind===e.kind&&minute(e.time)===minute(hm));
    await page.goto(url);
    await $('#events .evt').first().waitFor();
    // These independent crossing checks use the archive's original minute prices.
    await $('#granularity [data-step="60"]').click();
    assert.equal(await $('#track').getAttribute('max'),'241');
    assert.equal(await $('#subject').innerText(),'机器人');
    assert.equal(await $('#scope .active').getAttribute('data-scope'),'3');
    const open=await check('09:30');
    assert(has(open,'002146','跌停','09:30'));
    assert(has(open,'603266','涨停','09:30'));
    assert(has(open,'600376','涨超5%','09:30'));
    assert(!open.some(e=>e.code==='600376'&&board.has(e.kind)));
    const first=await check('09:31');
    assert(has(first,'600376','涨停','09:31'));
    assert(has(first,'600376','炸板','09:31'));
    const morning=await check('11:25');
    assert.deepEqual(await $('#moveCounts b').allTextContents(),['7','3']);
    assert.equal(await $('#untimed').isVisible(),false);
    await page.setViewportSize({width:1920,height:1440});
    const useSeconds=async seconds=>$('#granularity [data-step="'+seconds+'"]').click();
    await useSeconds(10);
    assert.equal(await $('#moment').innerText(),'11:25:00');
    assert.match(await $('#resolution').innerText(),/分笔 19/);
    assert((await list()).some(e=>e.code==='000048'&&e.kind==='跌停'&&e.time==='11:23:12'));
    await $('.monitor').screenshot({path:'broadcast-1125.png'});
    await $('.lower').screenshot({path:'panels-1125.png'});
    await useSeconds(60);
    for(const [kind,hm] of [['回封','09:35'],['炸板','09:57'],['回封','09:58'],['炸板','10:00'],['回封','10:05'],['炸板','10:08']])
      assert(has(morning,'600376',kind,hm),'首开股份 '+hm+kind);
    assert(has(morning,'002146','撬板','09:36'));
    assert(has(morning,'002146','再跌停','09:42'));
    assert(morning.some(e=>e.kind==='同步走强'));
    assert.equal(morning.filter(e=>e.code==='603009'&&e.kind==='跌超5%').length,3);
    assert.equal(morning.filter(e=>e.code==='301210'&&e.kind==='跌超5%').length,1);
    await scope(4);
    const moves=await list();
    await useSeconds(10);
    await $('.monitor').screenshot({path:'moves-1125.png'});
    await useSeconds(60);
    await scope(0);
    const boards=await list();
    await scope(2);
    const signals=await list();
    await scope(6);
    const rapid=await list();
    for(const kind of ['快速下杀','快速拉升'])assert(rapid.some(e=>e.kind===kind));
    assert(rapid.every(e=>e.kind==='快速下杀'||e.kind==='快速拉升'));
    assert(moves.length&&moves.every(e=>move.has(e.kind)));
    assert(boards.length&&boards.every(e=>board.has(e.kind)));
    assert(signals.length&&signals.every(e=>!e.code));
    assert.deepEqual([...moves,...boards,...signals,...rapid].map(key).sort(),morning.map(key).sort(),'分组应完整覆盖默认播报');
    await scope(3);
    await $('#events .evt[data-stock="603009"][data-kind="跌超5%"]').filter({hasText:'10:08'}).click();
    assert.equal(await $('#moment').innerText(),'10:08');
    assert.match(await $('#pin').innerText(),/北特科技/);
    assert(!(await check('13:41')).some(e=>e.code==='603009'&&e.kind==='跌停'));
    assert(has(await check('13:42'),'603009','跌停','13:42'));
    const close=await check('15:00');
    const negative=new Set(['跌停','再跌停','炸板','跌超5%','同步回落','溢价转负','快速下杀']);
    const riskKeys=close.filter(e=>negative.has(e.kind)).map(key);
    assert(riskKeys.length>0&&riskKeys.length<close.length);
    await scope(5);
    assert.deepEqual((await list()).map(key),riskKeys,'风险按事件种类筛选并保留时间顺序');
    assert.equal(await $('#events .evt:not([data-risk])').count(),0);
    await scope(3);
    assert.deepEqual((await list()).map(key),close.map(key),'退出风险筛选不丢记录');
    assert.equal(await $('#events .evt[data-risk]').count(),riskKeys.length);
    assert(await $('#events [data-kind="炸板"][data-risk="break"] .pos').count()>0);
    assert(await $('#events [data-kind="撬板"]:not([data-risk]) .neg').count()>0);
    assert(await $('#untimed').isVisible());
    for(const [kind,pool] of [['涨停',data.up],['跌停',data.down]]){
      const expected=pool.filter(x=>robot.has(x.code)).map(x=>x.code).sort();
      assert.deepEqual(close.filter(e=>e.kind===kind).map(e=>e.code).sort(),expected,'每股首次'+kind);
    }
    await scope(1);
    const market=await list();
    assert(market.every(e=>['跌停','撬板','再跌停'].includes(e.kind)));
    assert.deepEqual(market.filter(e=>e.kind==='跌停').map(e=>e.code).sort(),data.down.map(e=>e.code).sort());
    await scope(3);
    for(const width of [1600,1280,1161,768,390,320]){
      await page.setViewportSize({width,height:940});
      if(width===320||width===1161)await $('.monitor').screenshot({path:'events-'+width+'.png'});
      const overflow=await $('.monitor,.monitor .head,#scope,#events,#events .evt').evaluateAll(nodes=>
        nodes.filter(n=>n.scrollWidth>n.clientWidth+1).slice(0,3).map(n=>[n.id||n.className,n.scrollWidth,n.clientWidth]));
      assert.deepEqual(overflow,[],width+'px 盘中异动超宽');
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1});
