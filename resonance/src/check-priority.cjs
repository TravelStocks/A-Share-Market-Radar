// Offline regression against the archived 2026-12-18 pools. Run with Node + Playwright.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const source = require('./session.json');
const url = pathToFileURL(path.resolve(__dirname, '../index.html')).href+'?view=market';
const yesterday = new Set(source.yest.map(r => r.code));
const previousBoards = new Map(source.yest.map(r=>[r.code,r.boards]));
// Compare the display with the recorded minute prices, independently of app.js and model.js.
const floors = new Map(source.down.map(x=>[x.code,x.limit]));
const atFloor = (code,minute) => floors.has(code) && source.lines[code].p[minute]===floors.get(code);
const pool = (theme, rows) => rows.filter(r => !/^(?:S?\*?ST|SST)/i.test(r.name) &&
  (theme === '全市场' || r.tags.some(t => t.replace(/概念$/, '') === theme)));
const closing = theme => [...new Set(pool(theme, [...source.up, ...source.yest, ...source.down]).map(r => r.code))];

(async () => {
  assert.equal(source.day, '2026-12-18');
  const browser = await chromium.launch({channel:'chrome', headless:true});
  try {
    const page = await browser.newPage({offline:true, viewport:{width:1500,height:940}});
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const loc = s => page.locator(s);
    const byTab = name => loc('#tabs button').filter({hasText:name}).first().click();
    const rows = () => loc('#tb tr[data-code]').evaluateAll(list => list.map(tr => {
      const num = tr.cells[1].querySelector('.height-chip')?.textContent || '';
      return {
        code:tr.dataset.code,
        attrs:[...tr.cells[2].querySelectorAll('.stock-attr')].map(t=>t.textContent),
        status:tr.cells[3].textContent.trim(),
        rank:num.includes('首板') ? 1 : Number(num.match(/\d+/)?.[0] || 0)
      };
    }));
    async function verify(title, expected, byHeight=true) {
      const headings = (await loc('#th th').allTextContents()).slice(0,4).map(s=>s.replace(/\s*[↑↓]$/,''));
      assert.deepEqual(headings,['股票','连板','属性','状态'],title+' 列顺序');
      const minute = Number(await loc('#track').inputValue());
      const info = await rows(), codes = info.map(r => r.code);
      assert.equal(new Set(codes).size, codes.length, title+' 重复股票');
      assert.deepEqual([...codes].sort(), [...expected].sort(), title+' 股票名单');
      const group = code=>atFloor(code,minute) ? 0 : yesterday.has(code) ? 1 : 2;
      const falling = expected.filter(c=>atFloor(c,minute));
      assert.deepEqual(new Set(codes.slice(0,falling.length)),new Set(falling),title+' 跌停优先');
      info.forEach((r, i) => {
        const wasDown = floors.has(r.code) && source.lines[r.code].p.slice(0,minute+1).includes(floors.get(r.code));
        assert.equal(r.attrs.includes('昨封板'), yesterday.has(r.code), title+' 昨封属性 '+r.code);
        assert.equal(r.attrs.includes('触跌停'), wasDown, title+' 触跌停属性 '+r.code);
        assert.equal(r.status==='跌停', atFloor(r.code,minute), title+' 实时跌停状态 '+r.code);
        if(wasDown&&!atFloor(r.code,minute))assert.equal(r.status,'已撬开',title+' 撬开 '+r.code);
        if(yesterday.has(r.code))assert.equal(r.rank,previousBoards.get(r.code),title+' 昨日高度 '+r.code);
        if(i)assert.ok(group(codes[i-1])<=group(r.code),title+' 跌停、昨封、其他排序 '+r.code);
        if (byHeight && i && group(r.code)>0 && group(codes[i-1])===group(r.code))
          assert.ok(info[i-1].rank >= r.rank, title+' 组内高标顺序 '+r.code);
      });
      console.log(title, '跌停置顶', falling.length, '昨封', codes.filter(c=>yesterday.has(c)).length, '总数', info.length, '首行', codes[0]);
      return codes;
    }
    await page.goto(url);
    await loc('#tb tr[data-code]').first().waitFor();
    // Reference prices below are indexed by the two 121-point minute sessions.
    await loc('#granularity [data-step="60"]').click();
    assert.equal(await loc('#track').getAttribute('max'),'241');
    assert.equal(await loc('#subject').innerText(), '机器人');
    const robot = closing('机器人');
    const closeCodes = await verify('默认全部',robot);
    assert.equal(closeCodes[4], '600376');
    assert.equal(closeCodes.filter(c => yesterday.has(c)).length,13);
    const opening = robot.filter(code=>yesterday.has(code));
    assert.equal(opening.length,13);
    await byTab('昨封板');
    assert.deepEqual((await verify('收盘昨封板',opening)).slice(0,2),['603009','600376']);
    await byTab('触跌停');
    await verify('收盘触跌停',pool('机器人',source.down).map(r=>r.code));
    await byTab('全部');
    await loc('#track').press('Home');
    assert.equal(await loc('#moment').innerText(),'09:30');
    const opened = await verify('开盘回放',[...opening,'002146']);
    assert.equal(opened.filter(c => c === '603266').length,1);
    assert.deepEqual(new Set(opened.slice(1)),new Set(opening));
    assert.deepEqual(opened.slice(0,4),['002146','600376','603728','603266']);
    await byTab('昨封板');
    assert.deepEqual(await verify('开盘昨封板',opening),opened.slice(1));
    await byTab('全部');
    const seek = async (minute,hm)=>{
      await loc('#track').evaluate((input,n)=>{
        input.value=String(n);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      },minute);
      assert.equal(await loc('#moment').innerText(),hm);
    };
    await seek(6,'09:36');
    const lifted=await verify('荣盛发展撬开',opened);
    assert.equal(lifted[0],'600376');
    assert.equal(lifted.at(-1),'002146');
    await seek(12,'09:42');
    assert.equal((await verify('荣盛发展再跌停',opened))[0],'002146');
    const afternoon=robot.filter(c=>c!=='600567');
    await seek(162,'13:41');
    assert.equal((await verify('北特科技跌停前',afternoon))[2],'600376');
    await seek(163,'13:42');
    assert.equal((await verify('北特科技跌停后',afternoon))[3],'600376');
    await loc('#latest').click();
    await verify('回到收盘',robot);
    await loc('#th [data-sort="latest"]').click();
    await verify('收盘按涨幅排序',robot,false);
    await loc('#th [data-sort="latest"]').click();
    await verify('收盘按涨幅反向排序',robot,false);
    await byTab('今触板');
    const today = pool('机器人',source.up).map(r => r.code);
    await verify('今触板',today);
    await loc('#th [data-sort="latest"]').click();
    await verify('今触板按涨幅排序',today,false);
    await byTab('全部');
    for(const theme of ['数字经济','芯片','海南','全市场']){
      await loc('[data-theme="'+theme+'"]').click();
      await verify(theme,closing(theme));
    }
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1});
