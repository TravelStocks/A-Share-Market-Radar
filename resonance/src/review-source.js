/* Published review ladder adapter. No HTML is ever inserted into a live document. */
const ReviewSource = (() => {
  const BASE = 'https://travelstocks.github.io/daily-trading-review/';
  const fail = message => { throw new Error('复盘读取失败：' + message); };
  const clean = s => typeof s === 'string' && s.trim().length > 0 && s.length <= 160 && !/[<>\u0000-\u001f\ufffd]/.test(s);
  const optional = s => s === undefined || s === '' || clean(s);
  const label = value => clean(value) && !/^(?:待填|待核|待定|未填写|[-—]+)$/.test(value.trim()) ? value.trim() : '';
  const dayOK = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
  const today = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
  const validStock = s => typeof s.code === 'string' && /^(?:[03468]\d|92)\d{4}$/.test(s.code) &&
    clean(s.name) && clean(s.role) && optional(s.position) && optional(s.stage);
  const validGroup = g => clean(g.title) && optional(g.stage) && Array.isArray(g.stocks) && g.stocks.length > 0 &&
    g.stocks.length <= 500 && new Set(g.stocks.map(s=>s.code)).size === g.stocks.length &&
    g.stocks.every(validStock);
  const holdingFields = ['theme','positionSize','position','nextOpen','nextIntraday','nextStrategy','themeNext','stopLoss'];
  const holdingKey = day => 'a-share-holding-plan-' + day + '-v1';
  const notesKey = day => 'recap:' + day + ':plan-notes-v1';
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
  // Keep an exact link to the same stock row in the published plan. These
  // are the author's notes, never predicates for automated market alerts.
  const conditions = {
    confirm: /^(确认依据|确认条件|触发条件)$/, cancel: /^(取消条件|失效条件|放弃条件)$/,
    entry: /^买点(?:[（(].*[）)])?$/, exit: /^卖点(?:[（(].*[）)])?$/, method: /^模式$/
  };
  const conditionKeys = Object.keys(conditions);
  const cell = value => typeof value === 'string' && value.length<=600 && !/[\u0000-\u0008\u000b-\u001f\ufffd]/.test(value)
    ? value.replace(/\s+/g,' ').trim() : '';
  const extra = row => Object.fromEntries(conditionKeys.flatMap(k=>cell(row[k])?[[k,cell(row[k])]]:[]));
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
        position:label(row.position),role:label(row.role),stage:label(row.stage),
        failureAction:safe('failureAction'),nextStrategy:safe('nextStrategy'),...extra({...row,method:row.method??row.mode})}];
    });
  }
  function plans(source, names = {}) {
    if (!source || !dayOK(source.day)) return [];
    const defaults = normalizePlans(source.plans,source.day,names);
    try {
      // Recent reports save a flat array of edits across the whole document.
      // Overlay only the labelled cells of the original dated plan. Never
      // attach private drafts to the publication cache, history or exports.
      if (source.planNotes) {
        const values = JSON.parse(localStorage.getItem(notesKey(source.day)));
        if (Array.isArray(values) && validNotes(source) && values.length === source.planNotes.length &&
            values.every(v=>typeof v==='string')) {
          for (const row of source.planNotes.rows) {
            const plan = defaults.find(p=>p.code===row.code);
            if (!plan) continue;
            const changed = row.stock !== undefined && !isOwner(values[row.stock],plan) ||
              row.theme !== undefined && values[row.theme].trim() !== row.themeName;
            for (const key of ['position','stage']) if (row[key] !== undefined)
              plan[key] = changed ? '' : label(values[row[key]]);
            for (const key of conditionKeys) {
              if (changed) delete plan[key];
              else if (row[key] !== undefined) plan[key] = cell(values[row[key]]);
            }
          }
          return defaults;
        }
      }
    } catch {}
    try {
      const raw = localStorage.getItem('a-share-operation-plan-' + source.day + '-v2');
      if (raw !== null) {
        const rows = JSON.parse(raw);
        if (Array.isArray(rows)) {
          const dates = [...new Set(defaults.map(p=>p.executionDay).filter(Boolean))];
          return normalizePlans(rows,source.day,names).map(p=>({...p,executionDay:p.executionDay || defaults.find(d=>d.code===p.code)?.executionDay || (dates.length===1?dates[0]:'')}));
        }
      }
    } catch {}
    return defaults;
  }
  function validNotes(source) {
    const layout = source.planNotes;
    if (!layout) return layout === undefined;
    const index = i => Number.isInteger(i) && i >= 0 && i < layout.length;
    return Number.isInteger(layout.length) && layout.length > 0 && layout.length <= 5000 &&
      Array.isArray(layout.rows) && layout.rows.length <= source.plans.length &&
      new Set(layout.rows.map(r=>r.code)).size === layout.rows.length &&
      layout.rows.every(r=>source.plans.some(p=>p.code===r.code) && index(r.position) &&
        conditionKeys.every(k=>r[k] === undefined || index(r[k])) &&
        (r.stock === undefined || index(r.stock)) && (r.stage === undefined || index(r.stage)) &&
        (r.theme === undefined || index(r.theme) && clean(r.themeName)));
  }
  function isOwner(value, plan) {
    // Some reports prefix the stock name with a plan letter, e.g. A 电科网安.
    const canonical = value => value.normalize('NFKC').replace(/\s+/g,'').toUpperCase();
    const actual = canonical(value.trim().replace(/^[A-Z]\s+/i,''));
    const name = canonical(plan.name);
    return actual === name || actual === plan.code || actual === name+plan.code || actual === name+'('+plan.code+')';
  }
  function planTable(doc, plans) {
    const edits = new Map([...doc.querySelectorAll('[contenteditable]')].map((el,i)=>[el,i]));
    if (!edits.size || edits.size > 5000 || !plans.length) return;
    const rows = new Map(), details = new Map();
    for (const el of edits.keys()) {
      if (!['定位','地位','个股地位'].includes(el.dataset.key)) continue;
      const tr = el.closest('tr');
      if (!tr) continue;
      const owner = tr.querySelector('[data-key="标的"],[data-key="个股"],[data-key="观察顺序"]');
      if (!owner) continue;
      const matches = plans.filter(p=>isOwner(owner.textContent,p));
      if (matches.length !== 1) continue;
      const {code} = matches[0];
      // If a stock occurs in multiple plan rows, do not guess which one wins.
      if (rows.has(code)) { rows.set(code,null); continue; }
      const stage = tr.querySelector('[data-key="阶段"],[data-key="题材阶段"]');
      const theme = tr.querySelector('[data-key="题材"]');
      const row = {code,position:edits.get(el)};
      if (edits.has(owner)) row.stock = edits.get(owner);
      if (edits.has(stage)) row.stage = edits.get(stage);
      if (edits.has(theme) && clean(theme.textContent)) {
        row.theme = edits.get(theme); row.themeName = theme.textContent.trim();
      }
      const metadata = {};
      const letter = [owner,theme].map(e=>e?.textContent.trim().match(/^([A-Z])\s+/)?.[1]).find(Boolean);
      if (letter) metadata.type = 'Plan '+letter;
      const cells = [...tr.querySelectorAll('[data-key]')];
      for (const [key, pattern] of Object.entries(conditions)) {
        const matches = cells.filter(e=>pattern.test(e.dataset.key.trim()));
        if (matches.length!==1) continue;
        const node=matches[0];
        if (edits.has(node)) row[key]=edits.get(node);
        if (cell(node.textContent)) metadata[key]=cell(node.textContent);
      }
      details.set(code,metadata);
      rows.set(code,row);
    }
    const linked = [...rows.values()].filter(Boolean);
    if (!linked.length) return;
    const fields = [...edits.keys()];
    for (const row of linked) {
      const plan = plans.find(p=>p.code===row.code);
      for (const [key,value] of Object.entries(details.get(row.code))) {
        if (key!=='type'||!plan.type) plan[key]=value;
      }
      for (const key of ['position','stage']) if (row[key] !== undefined)
        plan[key] = label(fields[row[key]].textContent);
    }
    return {length:fields.length,rows:linked};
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
        (!d.brief || ['line','focus','risk'].every(k=>optional(d.brief[k]))) &&
        validNotes(d) && (d.plans === undefined || Array.isArray(d.plans) && d.plans.length <= 500 &&
          new Set(d.plans.map(p=>p.code)).size === d.plans.length && d.plans.every(p=>
            typeof p.code === 'string' && /^(?:[03468]\d|92)\d{4}$/.test(p.code) && clean(p.name) &&
            ['type','theme','entryDay','failureAction','nextStrategy','position','role','stage'].every(k=>optional(p[k])) &&
            conditionKeys.every(k=>p[k] === undefined || cell(p[k])===p[k]) &&
            (p.executionDay === '' || dayOK(p.executionDay))));
    } catch { return false; }
  }
  // HTTP revalidation lets an unchanged directory and a ~300 KB report use
  // 304s. Only share in-flight reads. Recheck the URL and date on every load.
  const pending = new Map();
  function read(url) {
    if (!pending.has(url)) pending.set(url,request(url).finally(()=>pending.delete(url)));
    return pending.get(url);
  }
  async function request(url) {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),8500);
    try {
      const r = await fetch(url, {signal:controller.signal,credentials:'omit',cache:'no-cache',priority:'low',redirect:'error'});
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
    const fullDate = v => v.replace(/\s+/g,'').match(/(\d{4})[.年\/-](\d{1,2})[.月\/-](\d{1,2})/);
    const match = m => m && [m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')===day;
    const date = fullDate(title);
    if (date) {
      if (!match(date)) fail('页面日期与目录不一致');
    } else {
      // A shortened document title has two month/day pairs (review and
      // execution). Only accept the review pair with an independent full H1.
      const heading=doc.querySelectorAll('h1');
      const md=title.replace(/\s+/g,'').match(/^(\d{1,2})月(\d{1,2})日复盘/);
      if (!md || md[1].padStart(2,'0')+'-'+md[2].padStart(2,'0')!==day.slice(5) ||
          heading.length!==1 || !match(fullDate(heading[0].textContent))) fail('页面日期与目录不一致');
    }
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
      const column = pattern => {
        if (heads.filter(h=>pattern.test(h)).length > 1) fail('分组表头重复：' + title);
        return heads.findIndex(h=>pattern.test(h));
      };
      const positionIndex = column(/^(个股地位|地位|定位)$/);
      const roleIndex = heads.includes('角色') ? column(/^角色$/) : positionIndex;
      const stageIndex = column(/^(题材阶段|阶段)$/);
      const stockIndex = column(/^(核心标的|标的|个股|股票|名称与代码|股票名称及代码)$/);
      if (roleIndex < 0 || stockIndex < 0) fail('分组表头发生变化：' + title);
      const seen = new Set(); const stocks = [];
      for (const row of table.querySelectorAll('tbody tr')) {
        const cells = row.querySelectorAll('td');
        if (cells.length !== heads.length) fail('梯队数据列不完整：' + title);
        const raw = text(cells[stockIndex]);
        const match = raw.match(/^(.+?)\s*[（(]?\s*(\d{6})\s*[）)]?$/);
        if (!match) fail('股票名称或代码缺失：' + title);
        const stock = {code:match[2],name:match[1].trim(),role:text(cells[roleIndex])};
        const position = label(text(cells[positionIndex])), stage = label(text(cells[stageIndex]));
        if (position) stock.position = position;
        if (stage) stock.stage = stage;
        if (!clean(stock.name) || !clean(stock.role)) fail('股票数据异常：' + title);
        if (!seen.has(stock.code)) { seen.add(stock.code); stocks.push(stock); }
      }
      const stage = stocks[0]?.stage;
      return stage && stocks.every(r=>r.stage===stage) ? {title,stocks,stage} : {title,stocks};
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
    const notes = planTable(doc,data.plans);
    if (notes) data.planNotes = notes;
    if (!valid(data)) fail('分组或股票数据校验未通过');
    return data;
  }
  let lastPage;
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
    const html = await read(url.split('#')[0]);
    if (!lastPage || lastPage.url!==url || lastPage.day!==row.date_iso || lastPage.html!==html) {
      const parsed = parse(html,row.date_iso,url);
      lastPage = {html,url,day:row.date_iso,parsed};
    }
    const first = (...values) => label(values.find(v=>clean(v)));
    const brief = {
      line:first(row.main_line_focus,Array.isArray(row.main_line_summary) ? row.main_line_summary[0] : ''),
      focus:first(row.tomorrow_focus_note,Array.isArray(row.next_focus_lines) ? row.next_focus_lines[0] : ''),
      risk:first(row.risk_focus_note,row.risk_summary)
    };
    return {...lastPage.parsed,brief};
  }
  // Keep the archived constituents fixed, enriching only from the same review.
  function archiveSource(day,fixed,r) {
    if (r?.day !== day) r = null;
    return fixed?{...r,day,url:fixed.url,groups:fixed.groups.map(g=>{
      const same=r?.groups.find(x=>x.title===g.title);
      if(!same)return g;
      return {...g,stage:g.stage||same.stage,stocks:g.stocks.map(x=>{
        const old=same.stocks.find(y=>y.code===x.code);
        return old?{...x,position:x.position||old.position,stage:x.stage||old.stage}:x
      })}
    })}:
      r||{day:day||'',groups:[],url:'https://travelstocks.github.io/daily-trading-review/'};
  }
  return Object.freeze({latest,valid,plans,holdings,holdingKey,notesKey,archiveSource});
})();
