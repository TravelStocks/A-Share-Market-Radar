/* 腾讯财经分时、盘口与开板后封单。接口响应始终按数据读取。 */
(() => {
  'use strict';

  const positive = n => Number.isFinite(n) && n > 0;
  const price = x => positive(Number(x)) ? Number(x) : null;

  function symbol(code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('请传入六位股票代码');
    return (/^(4|8|92)/.test(code) ? 'bj' : code[0] === '6' ? 'sh' : 'sz') + code;
  }

  function dayKey(day) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
      throw new Error('请传入有效交易日 YYYY-MM-DD');
    }
    return day.replace(/-/g, '');
  }

  async function read(url, encoding, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {
        mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        signal: controller.signal
      });
      if (!response.ok) throw new Error('腾讯财经行情请求失败');
      return new TextDecoder(encoding).decode(await response.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  }

  async function minutes(code, day) {
    const sym = symbol(code), key = dayKey(day);
    if (!/^(?:[03468]\d|92)\d{4}$/.test(code)) throw new Error('请传入六位 A 股代码');
    let data;
    for (const api of ['day', 'minute']) {
      try {
        const url = 'https://web.ifzq.gtimg.cn/appstock/app/' + api + '/query?code=' + sym;
        data = JSON.parse(await read(url, 'utf-8', 4000)).data?.[sym];
        if (data?.data) break;
      } catch {
        data = null;
      }
    }
    if (!data?.data) throw new Error('腾讯财经分时服务暂时不可用');
    const sessions = Array.isArray(data.data) ? data.data : [data.data];
    const session = sessions.find(s => String(s?.date) === key);
    if (!session) throw new Error('腾讯财经近五个交易日中没有 ' + code + ' 在 ' + day + ' 的分时数据');
    // qt 始终是最新行情，不能当作历史交易日的昨收或涨跌停价。
    const qt = data.qt?.[sym] || [];
    const current = qt[2] === code && String(qt[30]).slice(0, 8) === key;
    const prev = price(session.prec) ?? (current ? price(qt[4]) : null);
    if (!prev) throw new Error(code + ' 在 ' + day + ' 的昨收价缺失');
    const byTime = new Map();
    for (const row of session.data || []) {
      const [t, value] = String(row).trim().split(/\s+/);
      const p = price(value);
      if (!p || !/^\d{2}[0-5]\d$/.test(t)) continue;
      if ((t >= '0930' && t <= '1130') || (t >= '1300' && t <= '1500')) {
        byTime.set(t.slice(0, 2) + ':' + t.slice(2), p);
      }
    }
    if (!byTime.size) throw new Error(code + ' 在 ' + day + ' 暂无有效日盘分时');
    const points = Array.from(byTime).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
    return {day, code, prev, source: '腾讯财经', points,
      limitUp: current ? price(qt[47]) : null, limitDown: current ? price(qt[48]) : null};
  }

  async function quotes(codes, day) {
    const key = dayKey(day), symbols = [...new Set(codes.map(symbol))], result = {};
    for (let i = 0; i < symbols.length; i += 100) {
      const batch = symbols.slice(i, i + 100);
      const text = await read('https://qt.gtimg.cn/q=' + batch.join(','), 'gbk', 5000);
      for (const [, sym, raw] of text.matchAll(/v_([a-z]{2}\d{6})="([^"]*)"/g)) {
        const data = raw.split('~'), code = data[2];
        if (!batch.includes(sym) || data.length < 49 || sym.slice(2) !== code ||
            data[30].slice(0, 8) !== key) continue;
        const get = (index, scale) => {
          if (!data[index]?.trim()) return null;
          const n = Number(data[index]);
          if (!positive(n) && !(scale === 100 && n === 0)) return null;
          return scale ? Math.round(n * scale) : n;
        };
        result[code] = {
          day, time: data[30].length === 14 ? data[30].slice(8) : null, code,
          price: get(3), prev: get(4), cap: get(45, 1e8), float_cap: get(44, 1e8),
          up: get(47), down: get(48), bid1: get(9), ask1: get(19),
          bid_qty: get(10, 100), ask_qty: get(20, 100), source: '腾讯行情'
        };
      }
    }
    return result;
  }

  // 以北京时间核验时刻，不依赖访问者的系统时区。
  function observed(snapshot) {
    const t = snapshot?.updated;
    if (typeof t !== 'string' || !t) return NaN;
    return Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(t) ? t : t + '+08:00');
  }

  const continuous = t => (t >= '09:30:00' && t <= '11:30:00') || (t >= '13:00:00' && t < '14:57:00');
  const timely = (now, tick) => tick <= now && now - tick <= 30000;

  function reseal(snapshot, previous, quoteMap, nowMs = Date.now()) {
    const stocks = snapshot.stocks || [];
    snapshot.bidFeed = 'off';
    for (const s of stocks) {
      if (s.kind === 'up' || s.kind === 'broken') s.rebid = s.bidTime = null;
    }
    const cn = new Date(nowMs + 8 * 3600000);
    if (!Number.isFinite(cn.getTime())) return snapshot;
    const iso = cn.toISOString(), day = iso.slice(0, 10);
    if (snapshot.day !== day || cn.getUTCDay() % 6 === 0 || !continuous(iso.slice(11, 19)) ||
        snapshot.stale || snapshot.active === false || snapshot.status === '已收盘') return snapshot;
    const current = observed(snapshot), prior = observed(previous);
    if (Number.isFinite(current) && !timely(nowMs, current)) return snapshot;
    const earlier = new Map();
    if (previous?.day === day && !previous.stale && prior >= Date.parse(day + 'T00:00:00+08:00') &&
        prior < (Number.isFinite(current) ? current : nowMs)) {
      for (const s of previous.stocks || []) if (s.kind === 'broken') earlier.set(s.code, s);
    }
    snapshot.bidFeed = 'ok';
    for (const s of stocks) {
      const old = earlier.get(s.code);
      let openAt;
      if (s.kind === 'broken') openAt = old && old.count === s.count ? prior : current;
      else if (s.kind === 'up' && (positive(s.count) || old)) openAt = old ? prior : NaN;
      else continue;
      const q = quoteMap?.[s.code];
      const stamp = q?.time;
      if (q?.day !== day || q.code !== s.code || typeof stamp !== 'string' || !/^\d{2}[0-5]\d[0-5]\d$/.test(stamp)) {
        snapshot.bidFeed = 'missing';
        continue;
      }
      const at = stamp.slice(0, 2) + ':' + stamp.slice(2, 4) + ':' + stamp.slice(4);
      const tick = Date.parse(day + 'T' + at + '+08:00');
      if (!continuous(at) || !timely(nowMs, tick)) {
        snapshot.bidFeed = 'missing';
        continue;
      }
      if (!positive(q.up) || !positive(q.bid_qty) || q.up !== q.bid1 || q.up !== q.price ||
          (s.limit != null && s.limit !== q.up) || q.ask1 || q.ask_qty ||
          (s.first && at < s.first) || (s.last && at < s.last)) continue;
      // 尚未确认回封时，只认严格晚于实见开板时刻的买单。
      const confirmed = s.kind === 'up' && positive(s.count) && s.last;
      if (!confirmed && !(tick > openAt)) continue;
      s.rebid = Math.round(q.up * q.bid_qty * 100) / 100;
      s.bidTime = at;
    }
    return snapshot;
  }

  window.RadarTencent = {minutes, quotes, reseal};
})();
