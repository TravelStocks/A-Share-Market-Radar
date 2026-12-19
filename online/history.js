/* A dated URL is a frozen view. Never substitute a different trading day. */
window.RadarHistory = (() => {
  'use strict';
  const requested = new URLSearchParams(location.search).get('date');
  const valid = s => /^\d{4}-\d\d-\d\d$/.test(s);
  const weekday = day => '周' + '日一二三四五六'[new Date(day + 'T12:00:00+08:00').getUTCDay()];
  const path = day => day ? '?date=' + day : './';

  async function get(name) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 18000);
    try {
      const r = await fetch('./history/' + name, {cache:'no-store', signal:ctl.signal});
      if (!r.ok) throw Error('HTTP ' + r.status);
      return new Uint8Array(await r.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  }

  async function list() {
    const days = JSON.parse(new TextDecoder().decode(await get('index.json')));
    if (!Array.isArray(days) || !days.length || days.some(d => !valid(d.day))) throw Error('历史目录异常');
    return days.sort((a,b) => b.day.localeCompare(a.day));
  }

  async function read(day) {
    if (!valid(day)) throw Error('无效日期');
    const bytes = await get(day + '.json.gz');
    let str;
    // Some hosts decompress on the wire, others deliver the original gzip file.
    if (bytes[0] === 31 && bytes[1] === 139) {
      if (!window.DecompressionStream) throw Error('请更新浏览器后重试');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      str = await new Response(stream).text();
    } else str = new TextDecoder().decode(bytes);
    const x = JSON.parse(str);
    if (x?.data?.day !== day || x.data.stamp !== '1500' || !x.data.stocks?.length ||
        !x.minutes || Object.entries(x.minutes).some(([c,m]) => m.code !== c || m.day !== day))
      throw Error('交易日期与档案不一致');
    return x;
  }

  async function latest() {
    return read((await list())[0].day);
  }

  const calendar = '<i><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m-7 3h2"/></svg></i>';
  function install() {
    if (innerWidth <= 440) $('query').placeholder = '股票 / 代码 / 概念';
    const clock = document.querySelector('header .clock');
    clock.insertAdjacentHTML('beforeend','<button id="archiveOpen" aria-haspopup="dialog" aria-label="历史回看">' +
      calendar + '<span>历史<span class="wide">回看</span></span></button>');
    $('archiveOpen').onclick = picker;
    if (!requested) return;
    document.documentElement.classList.add('replay');
    $('refresh').insertAdjacentHTML('beforebegin','<a href="./" class="backLive" aria-label="返回实时行情">' +
      '<i>' + svgIcon('radio') + '</i><span>返回<span class="wide">实时</span></span></a>');
    $('refresh').hidden = true;
    $('loader').innerHTML = '<div class="spinner"></div>正在读取收盘档案…';
    $('session').textContent = '历史回看';
    if (valid(requested)) {
      $('date').textContent = requested;
      document.title = requested + ' 收盘回看 · 盘面雷达';
    }
  }

  async function picker() {
    modal('历史回看', '<div id="archivePicker">正在读取交易日…</div>');
    const box = $('archivePicker');
    try {
      const days = await list();
      const months = [...new Set(days.map(d => d.day.slice(0,7)))];
      const selected = days.find(d => d.day === requested) || days[0];
      const values = {up:'涨停',down:'跌停',broken:'未回封',resealed:'已回封'};
      const header = Object.values(values).map(s=>'<span>'+s+'</span>').join('');
      box.innerHTML = '<div class="historyTools"><label>月份<select aria-label="选择月份">' +
        months.map(m => '<option value="'+m+'">'+m.replace('-',' 年 ')+' 月</option>').join('') +
        '</select></label><a href="./">返回实时行情 ↗</a></div>' +
        '<div class="historyHead"><span>交易日</span>' + header + '<i></i></div><div class="historyRows"></div>' +
        '<div class="historyInfo"></div>';
      const month = box.querySelector('select');
      month.value = selected.day.slice(0,7);
      function renderDays() {
        const rows = days.filter(d => d.day.startsWith(month.value));
        const items = box.querySelector('.historyRows');
        items.innerHTML = rows.map(d => {
          const stats = Object.keys(values).map(key => '<b>'+(Number.isInteger(d[key]) ? d[key] : '—')+'</b>').join('');
          const flag = d.complete ? '' : '<em title="部分数据缺失">*</em>';
          return '<a href="'+path(d.day)+'" title="'+d.day+' 收盘回看" ' +
            (d.day === requested ? 'aria-current="date"' : '') + '><span>' + d.day.slice(5) + ' <small>' +
            weekday(d.day) + '</small>' + flag + '</span>' + stats + '<i>'+svgIcon('right')+'</i></a>';
        }).join('');
        const marked = items.querySelector('[aria-current]');
        if (marked) items.scrollTop = marked.offsetTop - items.offsetTop - items.clientHeight / 2;
        box.querySelector('.historyInfo').textContent = '已保存 ' + days.length + ' 个交易日 · 家数不含 ST，已回封计入涨停。' +
          (rows.some(d=>!d.complete) ? ' * 表示部分数据缺失。' : '');
      }
      month.onchange = renderDays;
      renderDays();
    } catch {
      box.innerHTML = '历史目录暂不可用。<button class="mint">重新加载</button>';
      box.querySelector('button').onclick = () => { $('dialog').close(); picker(); };
    }
  }

  function unavailable(error) {
    const msg = error.message === '请更新浏览器后重试' ? error.message :
      !valid(requested) || error.message === 'HTTP 404' ? '该日期暂无收盘档案' : '未能读取该日档案，请稍后重试';
    $('loader').innerHTML = '<div class="historyError">' + msg +
      '<div><button class="outline mint">选择交易日</button><a href="./">返回实时行情</a></div></div>';
    $('loader').querySelector('button').onclick = picker;
  }

  return {install, requested, read, latest, unavailable};
})();
