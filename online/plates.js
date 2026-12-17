// 短线侠板块强度、净额分时与五个交易分钟前的全榜排名变化。
(() => {
  'use strict';

  const endpoint = 'https://api.duanxianxia.com/req/getPlateChdata';
  const attempts = new Map();
  const timeOK = t => /^\d\d[0-5]\d$/.test(t) &&
    ((t >= '0915' && t <= '1130') || (t >= '1300' && t <= '1500'));

  function number(x) {
    if (typeof x === 'string' && x.trim()) x = Number(x);
    return Number.isFinite(x) ? Number(x.toFixed(4)) : null;
  }

  function series(raw, until = '1500') {
    const points = {};
    for (const t of Object.keys(raw || {})) {
      if (t > until || !timeOK(t)) continue;
      const v = number(raw[t]);
      if (v !== null) points[t] = v;
    }
    return points;
  }

  function datedSeries(obj) {
    const src = new Map();
    for (const [id, trace] of Object.entries(obj?.series || {})) {
      const line = series(trace?.value);
      if (Object.keys(line).length) src.set(id, line);
    }
    return src;
  }

  async function getMore(ids, type, day) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5500);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        body: new URLSearchParams({type: String(type), plates: ids.join(',')}),
        signal: controller.signal
      });
      if (!response.ok) return {};
      const result = await response.json();
      if (result?.date && result.date !== day) return {};
      return result?.series || {};
    } finally {
      clearTimeout(timeout);
    }
  }

  // 批量接口通常没有日期。用带日期的板块分时交叉核对已结束的分钟，
  // 排除还在变化的最新一分钟和全零样本。净额在批量接口中可能取整到万元。
  async function extendHistory(ids, dated, stamp, type, day) {
    const raw = await getMore(ids, type, day);
    const extra = new Map();
    const tolerance = type === 1 ? 0 : 10001;
    let aligned = 0;
    for (const [id, ref] of dated) {
      const received = series(raw[id]?.value, stamp);
      const common = Object.keys(ref).filter(t => t >= '0930' && t < stamp && t in received)
        .sort().slice(-4);
      if (common.length >= 2 && common.some(t => ref[t] !== 0) &&
          common.every(t => Math.abs(received[t] - ref[t]) <= tolerance)) aligned++;
    }
    if (!aligned || aligned < Math.min(3, dated.size)) return extra;
    for (const id of ids) {
      if (!raw[id]?.value) continue;
      const history = series(raw[id].value, stamp);
      delete history[stamp];
      extra.set(id, history);
    }
    return extra;
  }

  async function backfill(ids, dated, prior, stamp, type, day) {
    const key = type === 1 ? 'line' : 'money';
    let ticks = [];
    for (const ref of dated.values()) {
      const ts = Object.keys(ref).filter(t => t >= '0930' && t < stamp);
      if (ts.length > ticks.length) ticks = ts;
    }
    if (ticks.length < 2) return new Map();
    const recent = ticks.sort().slice(-16);
    const gap = ids.some(id => recent.some(t => !Number.isFinite(dated.get(id)?.[t]) &&
      !Number.isFinite(prior.get(id)?.[key]?.[t])));
    if (!gap) return new Map();

    // 正常刷新只追加当前时点。刚打开、挂起后恢复或有缺口时才补全。
    const last = attempts.get(type);
    if (last?.day === day && performance.now() - last.at < 120000) {
      return last.pending && last.stamp === stamp ? last.pending : new Map();
    }
    const entry = {day, stamp, at: performance.now()};
    attempts.set(type, entry);
    entry.pending = extendHistory(ids, dated, stamp, type, day).catch(() => new Map());
    try {
      return await entry.pending;
    } finally {
      entry.pending = null;
    }
  }

  function fiveMinutesBefore(t) {
    if (!timeOK(t) || t < '0935') return '';
    let m = Number(t.slice(0, 2)) * 60 + Number(t.slice(2)) - 5;
    // 11:30 和 13:00 是同一交易分钟边界，回看该边界时取早盘收尾。
    if (t >= '1300' && m <= 13 * 60) m -= 90;
    return String(Math.floor(m / 60) * 100 + m % 60).padStart(4, '0');
  }

  function ranks(sectors, stamp) {
    const rankAt = fiveMinutesBefore(stamp);
    const complete = sectors.length > 0 && sectors.every(s => s.strength !== null);
    const rankCovered = Boolean(complete && rankAt && sectors.every(s => rankAt in s.line));
    // 竞争排名，相同强度并列。例如 10、10、8 分别为第 1、1、3 名。
    function positions(value) {
      const map = new Map();
      sectors.map(value).sort((a, b) => b - a).forEach((v, i) => {
        if (!map.has(v)) map.set(v, i + 1);
      });
      return map;
    }
    const current = complete ? positions(s => s.strength) : new Map();
    const earlier = rankCovered ? positions(s => s.line[rankAt]) : null;
    for (const s of sectors) {
      s.position = current.get(s.strength) ?? null;
      s.jump = earlier ? earlier.get(s.line[rankAt]) - s.position : null;
    }
    return {rankAt, rankCovered};
  }

  async function plates(data, flow, old = {}) {
    const day = data?.date;
    const rows = data?.plates;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Array.isArray(rows) || !rows.length)
      throw new Error('板块缺少交易日或行情');
    if (old?.day > day) throw new Error('板块交易日回退');
    if (old?.day !== day) old = {};
    const ids = rows.map(row => String(row[0]));
    if (new Set(ids).size !== ids.length || ids.some(id => !/^\d+$/.test(id)))
      throw new Error('板块代码异常');
    const sources = [datedSeries(data), datedSeries(flow?.date === day ? flow : null)];
    let stamp = '';
    for (const line of sources[0].values()) {
      for (const t of Object.keys(line)) if (t > stamp) stamp = t;
    }
    if (!stamp) throw new Error('板块缺少时标');
    if (old.stamp > stamp) throw new Error('板块时标回退');
    const prior = new Map((old.sectors || []).map(s => [String(s.id), s]));
    const extra = await Promise.all(sources.map((src, i) =>
      backfill(ids, src, prior, stamp, i + 1, day)));
    const sectors = rows.map(([code, name, strength, net, , pct], i) => {
      const id = ids[i];
      const row = {id, name, strength: number(strength), net: number(net), pct: number(pct)};
      for (const [j, key] of ['line', 'money'].entries()) {
        const values = extra[j].get(id) || {};
        const points = {...values, ...series(prior.get(id)?.[key], stamp),
          ...series(sources[j].get(id), stamp)};
        // 最新时点始终以带日期的板块全表为准。
        const latest = j === 0 ? row.strength : row.net;
        if (latest !== null) points[stamp] = latest;
        row[key] = points;
      }
      return row;
    });
    return {sectors, stamp, ...ranks(sectors, stamp)};
  }

  window.RadarPlates = {plates};
})();
