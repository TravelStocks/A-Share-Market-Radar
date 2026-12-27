/* Published review ladder adapter. No HTML is ever inserted into a live document. */
const ReviewSource = (() => {
  const BASE = 'https://travelstocks.github.io/daily-trading-review/';
  const fail = message => { throw new Error('复盘读取失败：' + message); };
  const clean = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 160 && !/[<>\u0000-\u001f\ufffd]/.test(s);
  const dayOK = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
  const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
  const validStock = s => typeof s.code === 'string' && /^(?:[03468]\d|92)\d{4}$/.test(s.code) &&
    clean(s.name) && clean(s.role);
  const validGroup = g => clean(g.title) && Array.isArray(g.stocks) && g.stocks.length > 0 &&
    g.stocks.length <= 500 && new Set(g.stocks.map(s=>s.code)).size === g.stocks.length &&
    g.stocks.every(validStock);
  const holdingFields = ['theme','positionSize','position','nextOpen','nextIntraday','nextStrategy','themeNext','stopLoss'];
  const holdingKey = day => 'a-share-holding-plan-' + day + '-v1';
  function normalizeHoldings(rows, day, names) {
    if (!Array.isArray(rows) || rows.length > 500) return [];
    const seen = new Set(), result = [];
    for (const row of rows) {
      const [stock] = normalizePlans([row], day, names);
      if (!stock || seen.has(stock.code)) continue;
      seen.add(stock.code);
      const fields = holdingFields.map(k=>{
        const value = typeof row[k] === 'string' ? row[k].trim() : '';
        return [k, value === '待填' ? '' : value.slice(0,4000)];
      });
      result.push({code:stock.code,name:stock.name,...Object.fromEntries(fields)});
    }
    return result;
  }
  // Keep private edits in the review's own per-day store. Never merge them
  // into the publication cache. An explicitly cleared array is authoritative.
  function holdings(source, names = {}) {
    if (!source || !dayOK(source.day)) return [];
    try {
      const rows = JSON.parse(localStorage.getItem(holdingKey(source.day)));
      if (Array.isArray(rows)) {
        const ladder = Object.fromEntries(source.groups.flatMap(g=>g.stocks.map(s=>[s.code,s.name])));
        return normalizeHoldings(rows,source.day,{...names,...ladder});
      }
    } catch {}
    return source.holdings || [];
  }
  function normalizePlans(rows, day, names = {}) {
    if (!Array.isArray(rows) || rows.length > 500) return [];
    const seen = new Set();
    return rows.flatMap(row => {
      if (!row || typeof row !== 'object') return [];
      let name = String(row.stock || row.name || '').trim();
      let code = String(row.stockCode || row.code || '').trim();
      const typed = name.match(/^(.*?)\s*[（(]?\s*(\d{6})\s*[）)]?$/);
      if (typed) {
        code = typed[2];
        name = typed[1].trim() || names[code] || '';
      }
      const resolved = names[code] === name ? code : Object.keys(names).find(c=>names[c] === name);
      if (resolved) code = resolved;
      else if (names[code] && names[code] !== name) return [];
      if (!/^(?:[03468]\d|92)\d{4}$/.test(code) || !clean(name) || seen.has(code)) return [];
      seen.add(code);
      const safe = key => clean(row[key]) ? row[key].trim() : '';
      const entryDay = safe('entryDay');
      const date = entryDay.match(/(?:(\d{4})\s*[年./-]\s*)?(\d{1,2})\s*[月./-]\s*(\d{1,2})/);
      let executionDay = '';
      if (date) {
        let year = Number(date[1] || day.slice(0,4));
        if (!date[1] && day.slice(5,7) === '12' && +date[2] === 1) year++;
        const candidate = `${year}-${date[2].padStart(2,'0')}-${date[3].padStart(2,'0')}`;
        if (dayOK(candidate)) executionDay = candidate;
      } else if (dayOK(row.executionDay)) executionDay = row.executionDay;
      return [{code,name,type:safe('type'),theme:safe('theme'),entryDay,executionDay,
        failureAction:safe('failureAction'),nextStrategy:safe('nextStrategy')}];
    });
  }
  function plans(source, names = {}) {
    if (!source || !dayOK(source.day)) return [];
    try {
      const raw = localStorage.getItem('a-share-operation-plan-' + source.day + '-v2');
      if (raw !== null) {
        const rows = JSON.parse(raw);
        if (Array.isArray(rows)) {
          const defaults = normalizePlans(source.plans,source.day,names);
          const dates = [...new Set(defaults.map(p=>p.executionDay).filter(Boolean))];
          return normalizePlans(rows,source.day,names).map(p=>({...p,executionDay:p.executionDay || defaults.find(d=>d.code===p.code)?.executionDay || (dates.length===1?dates[0]:'')}));
        }
      }
    } catch {}
    return normalizePlans(source.plans,source.day,names);
  }
  function valid(d) {
    try {
      const u = new URL(d.url);
      return dayOK(d.day) && d.day <= today() && u.origin === new URL(BASE).origin &&
        u.pathname.startsWith('/daily-trading-review/pages/') && u.pathname.endsWith('.html') &&
        u.hash === '#review-ladders' && !u.search && !u.username && !u.password &&
        Array.isArray(d.groups) && d.groups.length > 0 && d.groups.length <= 100 &&
        new Set(d.groups.map(g=>g.title)).size === d.groups.length && d.groups.every(validGroup) &&
        (!d.holdingDay || dayOK(d.holdingDay) && d.holdingDay > d.day) &&
        (d.holdings === undefined || Array.isArray(d.holdings) && d.holdings.length <= 500 &&
          new Set(d.holdings.map(p=>p.code)).size === d.holdings.length && d.holdings.every(p=>
            typeof p.code === 'string' && /^(?:[03468]\d|92)\d{4}$/.test(p.code) && clean(p.name) &&
            holdingFields.every(k=>typeof p[k] === 'string' && p[k].length <= 4000))) &&
        (d.plans === undefined || Array.isArray(d.plans) && d.plans.length <= 500 &&
          new Set(d.plans.map(p=>p.code)).size === d.plans.length && d.plans.every(p=>
            typeof p.code === 'string' && /^(?:[03468]\d|92)\d{4}$/.test(p.code) && clean(p.name) &&
            ['type','theme','entryDay','failureAction','nextStrategy'].every(k=>p[k] === undefined || p[k] === '' || clean(p[k])) &&
            (p.executionDay === '' || dayOK(p.executionDay))));
    } catch { return false; }
  }
  async function read(url) {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),15000);
    try {
      const r = await fetch(url, {signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'});
      if (!r.ok) fail('服务器返回 HTTP ' + r.status);
      const text = await r.text();
      if (text.length > 5000000) fail('页面过大，请检查来源');
      return text;
    } catch(e) { fail(e.name === 'AbortError' ? '请求超时，请稍后重试' : '无法访问发布站，请检查网络后重试（' + e.message + '）'); }
    finally { clearTimeout(timer); }
  }
  function parse(html, day, url) {
    // A detached template is inert: scripts do not execute and images/iframes do not fetch.
    const template = document.createElement('template');
    template.innerHTML = html;
    const doc = template.content;
    const title = doc.querySelector('title')?.textContent || '';
    const date = title.match(/(\d{4})[.年\/-](\d{1,2})[.月\/-](\d{1,2})/);
    if (!date || `${date[1]}-${date[2].padStart(2,'0')}-${date[3].padStart(2,'0')}` !== day) fail('页面日期与目录不一致');
    const roots = doc.querySelectorAll('#review-ladders');
    if (roots.length !== 1) fail('没有找到唯一的题材梯队图表');
    const ladders = [...roots[0].querySelectorAll('.rx-ladder')];
    if (!ladders.length) fail('题材梯队分组缺失');
    const text = e => (e?.textContent || '').replace(/\s+/g,' ').trim();
    const groups = ladders.map(el => {
      const title = text(el.querySelector('h3,h4,summary')).replace(/\s*·\s*\d+\s*只(?:个股)?$/,'');
      const table = el.querySelector('table');
      if (!table) fail('分组表格缺失：' + title);
      const heads = [...table.querySelectorAll('thead th')].map(text);
      const roleIndex = heads.findIndex(h=>/^(角色|定位|地位)$/.test(h));
      const stockIndex = heads.findIndex(h=>/^(核心标的|标的|个股|股票|名称与代码|股票名称及代码)$/.test(h));
      if (roleIndex < 0 || stockIndex < 0) fail('分组表头发生变化：' + title);
      const seen = new Set(); const stocks = [];
      for (const row of table.querySelectorAll('tbody tr')) {
        const cells = row.querySelectorAll('td');
        const raw = text(cells[stockIndex]);
        const match = raw.match(/^(.+?)\s*[（(]?\s*(\d{6})\s*[）)]?$/);
        if (!match) fail('股票名称或代码缺失：' + title);
        const stock = {code:match[2],name:match[1].trim(),role:text(cells[roleIndex])};
        if (!clean(stock.name) || !clean(stock.role)) fail('股票数据异常：' + title);
        if (!seen.has(stock.code)) { seen.add(stock.code); stocks.push(stock); }
      }
      return {title,stocks};
    });
    const summary = text(roots[0].querySelector('h2,h3'));
    const total = summary.match(/(\d+)\s*组/), unique = summary.match(/(\d+)\s*只个股/);
    if (total && +total[1] !== groups.length ||
        unique && +unique[1] !== new Set(groups.flatMap(g=>g.stocks.map(s=>s.code))).size)
      fail('题材或个股数量与复盘汇总不符');
    function defaults(selector) {
      const nodes = doc.querySelectorAll(selector);
      if (nodes.length !== 1) return [];
      const raw = nodes[0].textContent || '';
      try { return JSON.parse(raw); } catch {
        // Published JSON may have HTML entities. Decode inert text only.
        const decoder = document.createElement('textarea');
        decoder.innerHTML = raw;
        try { return JSON.parse(decoder.value); } catch { return []; }
      }
    }
    const names = Object.fromEntries(groups.flatMap(g=>g.stocks.map(r=>[r.code,r.name])));
    const target = text(doc.querySelector('#five-line-plan-title')).match(/\d{4}-\d{2}-\d{2}/)?.[0];
    const data = {day,url,groups,plans:normalizePlans(defaults('[data-plan-defaults]'),day,names),
      holdingDay:dayOK(target) && target>day ? target : '',
      holdings:normalizeHoldings(defaults('[data-holding-defaults]'),day,{...STOCK_NAMES,...names})};
    if (!valid(data)) fail('分组或股票数据校验未通过');
    return data;
  }
  async function latest(day) {
    let rows;
    try { rows = JSON.parse(await read(BASE + 'site-data.json')); } catch(e) { fail('发布目录不可用（' + e.message + '）'); }
    if (!Array.isArray(rows) || !rows.length) fail('发布目录日期格式异常');
    const candidates = rows.filter(r=>dayOK(r?.date_iso) && r.date_iso <= today() && (!day || day===r.date_iso)).sort((a,b)=>b.date_iso.localeCompare(a.date_iso));
    if (!candidates.length) fail('没有已发布的复盘');
    const row = candidates[0];
    if (candidates.filter(r=>r.date_iso === row.date_iso).length !== 1) fail('最新日期存在重复目录');
    const path = String(row.page_path || '').replace(/\\/g,'/');
    if (!/^pages\/[^/]+\.html$/.test(path) || /[?#]/.test(path)) fail('发布页面路径异常');
    const url = BASE + path.split('/').map(encodeURIComponent).join('/') + '#review-ladders';
    return parse(await read(url.split('#')[0]),row.date_iso,url);
  }
  return Object.freeze({latest,valid,plans,holdings,holdingKey});
})();
