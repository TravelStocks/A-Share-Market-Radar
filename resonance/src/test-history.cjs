/* Offline end-to-end check of the same relative archive paths used by Pages. */
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {gunzipSync}=require('node:zlib');
const {chromium}=require('playwright');

const first='2026-12-17',next='2026-12-18';
const read=file=>readFileSync(join(__dirname,'..',file));
const archive=day=>read('history/'+day+'.json.gz');
const files=new Map([
  ['/', ['text/html; charset=utf-8', read('index.html')]],
  ['/history/index.json', ['application/json', read('history/index.json')]],
  ...[first,next].map(day=>['/history/'+day+'.json.gz',['application/gzip',archive(day)]])
]);
let wrongDay=false;
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=files.get(path);
  if(!file)return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':file[0],'Cache-Control':'no-store'});
  res.end(wrongDay&&path.endsWith(first+'.json.gz')?archive(next):file[1]);
});

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    const page=await browser.newPage({viewport:{width:1440,height:925}});
    // Use a working day to exercise the intraday poll/visibility handlers.
    await page.clock.install({time:new Date('2026-12-21T02:00:00Z')});
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?
      route.continue():route.abort());
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    const $=selector=>page.locator(selector);
    const dayButton=day=>$('#historyDialog button[data-day="'+day+'"]');
    async function historical(day){
      await $('#date').filter({hasText:day}).waitFor();
      await $('#state').filter({hasText:'历史回放'}).waitFor();
      await $('#backLive').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('date'),day);
    }
    async function switchDay(day){
      await $('#historyButton').click();
      await dayButton(day).click();
      await $('#historyDialog').waitFor({state:'hidden'});
      await historical(day);
    }

    await page.goto(origin+'/?view=market&date='+next);
    await historical(next);
    await $('[data-theme="机器人"]').click();
    assert.equal(await $('#track').getAttribute('max'),'4801');
    await $('#track').press('Home');await $('#nextSlot').click();
    assert.equal(await $('#moment').innerText(),'09:30:03');
    await $('[data-step="10"]').click();
    await $('#track').press('Home');
    const attrs=$('#tb tr[data-code="600376"] .stock-attr');
    assert.deepEqual(await attrs.allTextContents(),['昨封板']);
    await $('#nextSlot').click();
    assert.equal(await $('#moment').innerText(),'09:30:10');
    assert.deepEqual(await attrs.allTextContents(),['昨封板','今触板']);
    assert.equal(await $('#events [data-stock="600376"][data-kind="涨停"] time').first().innerText(),'09:30:08');
    await $('[data-step="60"]').click();
    assert.equal(await $('#track').getAttribute('max'),'241');
    await $('#latest').click();
    await historical(next);

    // The requested filename alone is insufficient proof of an archive's day.
    wrongDay=true;
    await $('#historyButton').click();
    const failed=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(first+'.json.gz'));
    await dayButton(first).click();
    await (await failed).finished();
    await page.waitForTimeout(400);
    assert.equal(await $('#date').innerText(),next);
    if(await $('#historyDialog').isVisible())await page.keyboard.press('Escape');
    wrongDay=false;
    await switchDay(first);
    assert.equal(await $('[data-step="10"]').isDisabled(),true);
    assert.equal(await $('[data-step="3"]').isDisabled(),true);
    assert.equal(await $('#track').getAttribute('max'),'241');
    await $('[data-theme="全市场"]').click();
    await $('[data-tab="0"]').click();
    const session=JSON.parse(gunzipSync(archive(first))).session;
    const expected=session.up.filter(r=>!/^(?:S?\*?ST|SST)/i.test(r.name)).map(r=>r.code).sort();
    assert(expected.length>0);
    assert.deepEqual(await $('#tb tr[data-code]').evaluateAll(rows=>rows.map(r=>r.dataset.code).sort()),expected);
    await switchDay(next);
    await page.goto(origin+'/?view=market&date='+first);
    await historical(first);
    await page.clock.fastForward(120000);
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.clock.runFor(600);
    await historical(first);
    assert.notEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('theme-radar.session.3'))?.day),first);

    for(const width of [768,390,320]){
      await page.setViewportSize({width,height:850});
      await $('#historyButton').click();
      await dayButton(next).waitFor();
      for(const selector of ['html','header','#historyDialog']){
        assert(await $(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),width+'px 溢出 '+selector);
      }
      await page.keyboard.press('Escape');
    }
    await $('#backLive').click();
    await $('#backLive').waitFor({state:'hidden'});
    await $('#date').filter({hasText:require('./session.json').day}).waitFor();
    assert.doesNotMatch(await $('#state').innerText(),/历史回放/);
    assert.equal(new URL(page.url()).searchParams.get('date'),null);
    // A browser record can be a partial session, even for a day with a full cloud tape.
    const observed={day:next,prevDay:first,stamp:'09:31',up:[],down:[],log:[],
      yest:[{code:'600376',name:'首开股份',tags:['机器人'],boards:4}],
      lines:{'600376':{base:10,open:10,p:[10,10.2],frames:[null,10.8],delays:[null,0]}}};
    await page.evaluate(record=>localStorage.setItem('theme-radar.session.3',JSON.stringify(record)),observed);
    await page.reload();
    await $('#historyButton').click();
    await $('#historyDialog button[data-source="local"]').click();
    await historical(next);
    assert.equal(await $('#track').getAttribute('max'),'6');
    assert.equal(await $('[data-step="3"]').isDisabled(),true);
    await $('#track').press('Home');
    await $('#nextSlot').click();
    assert.match(await $('#tb').innerText(),/\+8\.00%/);
    await page.reload();
    await historical(next);
    assert.match(await $('#archiveSummary').innerText(),/本机采样/);
    assert.deepEqual(errors,[]);
    console.log('历史回放通过，日期校验、分笔异动、跨日切换、实时隔离、移动端及返回最新均正常');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
