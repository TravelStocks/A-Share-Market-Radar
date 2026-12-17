/* Public Eastmoney data. Monetary fields are in yuan, p/ztp in 0.001 yuan.
   F10 lists current memberships, not the cause of a limit move. */
(() => {
  "use strict";

  const F10 = "东方财富 F10 · 最新所属";
  const SAME_DAY = "东方财富 · 同日概念";
  const DAY = 86400000;
  const cache = new Map();
  const validCode = code => typeof code === "string" && /^\d{6}$/.test(code);
  const cnDay = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);

  function checkDay(day) {
    if (!/^\d{4}-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
      throw new Error("交易日期格式无效");
    }
  }

  async function get(url, query, deadline) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("东方财富请求超时");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(3500, remaining));
    try {
      const response = await fetch(url + "?" + new URLSearchParams(query), {
        mode: "cors", credentials: "omit", cache: "no-store", signal: controller.signal
      });
      if (!response.ok) throw new Error("东方财富 HTTP " + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function pool(kind, day) {
    checkDay(day);
    if (!["ZT", "DT", "ZB"].includes(kind)) throw new Error("股票池类型无效");
    const url = "https://push2ex.eastmoney.com/getTopic" + kind + "Pool";
    const date = day.replace(/-/g, "");
    const rows = {};
    const deadline = Date.now() + 6000;
    let expected;
    for (let page = 0; page < 20; page++) {
      const {data} = await get(url, {
        ut: "7eea3edcaed734bea9cbfc24409ed989", dpt: "wz.ztzt",
        Pageindex: page, pagesize: 200, sort: kind === "DT" ? "lbt:asc" : "fbt:asc", date
      }, deadline);
      if (!data || String(data.qdate) !== date) throw new Error("东方财富交易日未匹配");
      if (!Array.isArray(data.pool) || !/^\d+$/.test(String(data.tc))) {
        throw new Error("东方财富股票池格式异常");
      }
      if (page === 0) expected = Number(data.tc);
      if (expected !== Number(data.tc)) throw new Error("东方财富股票池分页期间总数变化");
      for (const row of data.pool) {
        if (!validCode(row?.c)) throw new Error("东方财富股票代码异常");
        rows[row.c] = row;
      }
      if (Object.keys(rows).length === expected) return rows;
      if (!data.pool.length) break;
    }
    throw new Error("东方财富股票池分页不完整");
  }

  async function latest(codes, deadline) {
    const result = new Map(codes.map(code => [code, new Set()]));
    for (let page = 1; page <= 9; page++) {
      const data = await get("https://datacenter-web.eastmoney.com/api/data/v1/get", {
        reportName: "RPT_F10_CORETHEME_BOARDTYPE",
        columns: "SECURITY_CODE,BOARD_NAME,BOARD_RANK,BOARD_TYPE,IS_PRECISE",
        filter: '(SECURITY_CODE in ("' + codes.join('","') + '"))(IS_PRECISE="1")',
        pageSize: 500, sortColumns: "BOARD_RANK", sortTypes: "-1", pageNumber: page
      }, deadline);
      if (!data?.success || !Array.isArray(data.result?.data)) break;
      for (const row of data.result.data) {
        if (String(row.IS_PRECISE) === "1" && !row.BOARD_TYPE &&
            typeof row.BOARD_NAME === "string" && row.BOARD_NAME.trim()) {
          result.get(row.SECURITY_CODE)?.add(row.BOARD_NAME.trim());
        }
      }
      if (page >= Number(data.result.pages)) return result;
    }
    throw new Error("东方财富 F10 响应不完整");
  }

  async function dated(code, day, deadline) {
    const info = await get("https://push2.eastmoney.com/api/qt/stock/get", {
      fltt: 2, secid: (code[0] === "6" ? "1." : "0.") + code, fields: "f57,f58,f86,f129"
    }, deadline);
    const row = info?.data;
    if (info?.rc !== 0 || row?.f57 !== code || typeof row.f129 !== "string" ||
        !Number.isFinite(Number(row.f86)) || cnDay(Number(row.f86) * 1000) !== day) return [];
    return [...new Set(row.f129.split(/[,，]/).map(t => t.trim()).filter(t => t && !/^-+$/.test(t)))];
  }

  async function runLimited(items, deadline, task) {
    let index = 0;
    async function worker() {
      while (index < items.length && Date.now() < deadline) {
        const item = items[index++];
        try { await task(item); } catch { /* Leave failed codes for fallback or retry. */ }
      }
    }
    await Promise.all(Array.from({length: Math.min(3, items.length)}, worker));
  }

  function tagSource(code, day) {
    return cache.get(day + "/" + code)?.source ?? null;
  }

  async function concepts(codes, day) {
    checkDay(day);
    const now = Date.now();
    const age = Date.parse(cnDay(now)) - Date.parse(day);
    if (age < 0) return {};
    const requested = [...new Set(codes.filter(validCode))];
    const key = code => day + "/" + code;
    // F10 is undated and must not be presented as historical memberships.
    for (const [id, entry] of cache) {
      if (entry.expires <= now || (entry.source === F10 && id.startsWith(day + "/") && age > DAY)) {
        cache.delete(id);
      }
    }
    const pending = requested.filter(code => !cache.has(key(code)));
    const store = (code, labels, source, ttl) =>
      cache.set(key(code), {labels, source, expires: Date.now() + ttl});

    if (age <= DAY && pending.length) {
      const batches = [];
      for (let i = 0; i < pending.length; i += 12) batches.push(pending.slice(i, i + 12));
      const until = now + 4000;
      await runLimited(batches, until, async batch => {
        for (const [code, names] of await latest(batch, until)) {
          if (names.size) store(code, [...names], F10, 1800000);
        }
      });
    }
    const missing = pending.filter(code => !cache.has(key(code)));
    const deadline = now + 6000;
    await runLimited(missing, deadline, async code => {
      const labels = await dated(code, day, deadline);
      if (labels.length) store(code, labels, SAME_DAY, DAY);
    });
    for (const code of missing) {
      if (!cache.has(key(code))) store(code, [], null, 120000);
    }
    const result = {};
    for (const code of requested) {
      const labels = cache.get(key(code))?.labels;
      if (labels?.length) result[code] = labels.slice();
    }
    return result;
  }

  window.RadarEast = {pool, concepts, tagSource};
})();
