(() => {
  'use strict';

  const HELP_HTML = `<style>
.rh-doc{container-type:inline-size;box-sizing:border-box;width:100%;max-width:620px;min-width:280px;margin:0 auto;padding:16px;background:#101820;color:#dce7f2;font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
.rh-doc *,.rh-doc *::before,.rh-doc *::after{box-sizing:border-box}
.rh-doc .rh-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;padding-bottom:12px;margin-bottom:14px;border-bottom:1px solid rgba(45,212,191,.2)}
.rh-doc .rh-brand{display:flex;align-items:center;gap:8px;min-width:0}
.rh-doc .rh-dot{width:8px;height:8px;border-radius:50%;background:#2dd4bf;box-shadow:0 0 0 3px rgba(45,212,191,.18);flex:none}
.rh-doc .rh-title{margin:0;font-size:15px;font-weight:600;color:#f1f7fc;letter-spacing:.2px}
.rh-doc .rh-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:11px}
.rh-doc .rh-pill{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;font-weight:500;line-height:1.35;white-space:nowrap}
.rh-doc .rh-pill-up{background:rgba(255,107,107,.14);color:#ff6b6b;border:1px solid rgba(255,107,107,.28)}
.rh-doc .rh-pill-dn{background:rgba(52,211,117,.14);color:#34d375;border:1px solid rgba(52,211,117,.28)}
.rh-doc .rh-pill-ac{background:rgba(45,212,191,.13);color:#2dd4bf;border:1px solid rgba(45,212,191,.28)}
.rh-doc .rh-sec{margin-bottom:14px}
.rh-doc .rh-sec:last-child{margin-bottom:0}
.rh-doc .rh-sec-hd{display:flex;align-items:center;gap:7px;margin:0 0 8px;font-size:12px;font-weight:600;color:#5eead4;letter-spacing:.4px}
.rh-doc .rh-sec-hd::before{content:"";width:3px;height:12px;border-radius:2px;background:#2dd4bf;flex:none}
.rh-doc .rh-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:9px}
.rh-doc .rh-card{padding:10px 11px;border-radius:8px;background:#15202b;border:1px solid rgba(148,163,184,.14)}
.rh-doc .rh-card-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;margin:0 0 4px;font-size:12.5px;font-weight:600;color:#eef5fb}
.rh-doc .rh-tag{font-size:10.5px;font-weight:500;padding:1px 6px;border-radius:4px;background:rgba(45,212,191,.12);color:#2dd4bf;white-space:nowrap}
.rh-doc .rh-tag-up{background:rgba(255,107,107,.13);color:#ff6b6b}
.rh-doc .rh-tag-dn{background:rgba(52,211,117,.13);color:#34d375}
.rh-doc .rh-p{margin:0;font-size:12px;color:#9fb2c4}
.rh-doc .rh-list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.rh-doc .rh-item{padding:9px 11px;border-radius:8px;background:#15202b;border:1px solid rgba(148,163,184,.14)}
.rh-doc .rh-item-warn{background:rgba(45,212,191,.06);border-color:rgba(45,212,191,.22)}
.rh-doc .rh-item b{color:#eef5fb;font-weight:600}
.rh-doc .rh-up{color:#ff6b6b;font-weight:600}
.rh-doc .rh-dn{color:#34d375;font-weight:600}
.rh-doc .rh-ac{color:#2dd4bf;font-weight:600}
.rh-doc .rh-note{padding:9px 11px;border-radius:8px;background:#0c131a;border:1px solid rgba(148,163,184,.16);font-size:11.5px;color:#8297ab;line-height:1.55}
.rh-doc .rh-note strong{color:#c5d5e4;font-weight:600}
@container (max-width:400px){
  .rh-doc{padding:12px}
  .rh-doc .rh-title{font-size:14px}
  .rh-doc .rh-grid{grid-template-columns:1fr;gap:8px}
  .rh-doc .rh-card,.rh-doc .rh-item{padding:9px 10px}
}
@media (max-width:440px){
  .rh-doc{padding:12px}
  .rh-doc .rh-title{font-size:14px}
  .rh-doc .rh-grid{grid-template-columns:1fr;gap:8px}
}
</style>
<div class="rh-doc" role="region" aria-label="盘面雷达分时操作口径说明">
  <div class="rh-head">
    <div class="rh-brand">
      <span class="rh-dot" aria-hidden="true"></span>
      <h2 class="rh-title">分时雷达 · 口径与说明</h2>
    </div>
    <div class="rh-legend">
      <span class="rh-pill rh-pill-up">+ 正红</span>
      <span class="rh-pill rh-pill-dn">- 负绿</span>
      <span class="rh-pill rh-pill-ac">昨收 0%</span>
    </div>
  </div>

  <div class="rh-sec">
    <h3 class="rh-sec-hd">核心指标口径</h3>
    <div class="rh-grid">
      <div class="rh-card">
        <div class="rh-card-hd"><span>叠加涨幅基准</span><span class="rh-tag">昨收归零</span></div>
        <p class="rh-p">所有分时叠加线统一以<span class="rh-ac">前收盘价（昨收）</span>为 0% 计算涨跌幅，便于跨股横向比较。涨跌停价取当日行情，不同股票的涨跌幅限制可能不同。</p>
      </div>
      <div class="rh-card">
        <div class="rh-card-hd"><span>今触板（含炸板）</span><span class="rh-tag rh-tag-up">进攻强度</span></div>
        <p class="rh-p">当日触板组同时纳入<span class="rh-up">封板股与曾触板后炸板股</span>，用于观察盘中真实承接与分歧，避免仅统计收盘涨停带来的幸存者偏差。</p>
      </div>
      <div class="rh-card">
        <div class="rh-card-hd"><span>昨日收盘封板溢价</span><span class="rh-tag rh-tag-up">接力反馈</span></div>
        <p class="rh-p">锁定<span class="rh-ac">上一交易日收盘封板全池</span>，追踪次日<span class="rh-up">开盘溢价</span>与盘中<span class="rh-ac">动态溢价</span>（相对昨收），区分高开兑现与盘中强化。</p>
      </div>
      <div class="rh-card">
        <div class="rh-card-hd"><span>跌停与撬板</span><span class="rh-tag rh-tag-dn">亏钱效应</span></div>
        <p class="rh-p">在跟踪期间见过跌停的个股会保留到当日结束。盘后首次打开时，已撬开的股票可能未被收录。</p>
      </div>
    </div>
  </div>

  <div class="rh-sec">
    <h3 class="rh-sec-hd">对照与时间轴</h3>
    <ul class="rh-list">
      <li class="rh-item">
        <p class="rh-p"><b>自选题材对照全市场　</b>点选全市场可切换观察范围。个股常跨多个概念，各题材组存在重叠，不可相加推算全市场总量。</p>
      </li>
      <li class="rh-item">
        <p class="rh-p"><b>成分股地位　</b>复盘题材默认按龙头、核心、前排、中位与容量排序，后排与首板排在最后。同档跌停优先，点击其他表头可切换排序。</p>
        <p class="rh-p"><b>涨停封单　</b>涨跌幅下方显示涨停价买一量。点击查看快照时间、较前变化及近一分钟内连续采样的峰值。封单减少可能来自成交或撤单。报价间隔超过 6 秒、开板、午休或盘口缺失时停止连续比较。「—」表示未采集到可核实的封单。盘后快照按真实时间单列，旧档案不补算。</p>
        <p class="rh-p"><b>分时横轴　</b>主图从 09:30 开始，按 15、30、60、90、120 分钟逐段展开。点“近 15 分”可放大最近走势，开盘最初 10 分钟进一步放大。午休仍显示上午，13:00 起切换到全天。个股分时与 5 分钟 K 线同步展开。点图或用左右键逐点读价，End 回到最后一笔。点曲线所在时间区间可回放，点空白、价格标签和实时末点仍跟随行情。全天横轴由 <span class="rh-ac">09:30–11:30</span> 与 <span class="rh-ac">13:00–15:00</span>（3 秒视图 4,802 个时点，10 秒视图 1,442 个时点，分钟视图 242 个时点）直接拼接，中间 90 分钟午休已压缩。09:25 集合竞价首末封并入 09:30 起点。</p>
      </li>
    </ul>
  </div>

  <div class="rh-sec">
    <h3 class="rh-sec-hd">数据边界与回放须知</h3>
    <ul class="rh-list">
      <li class="rh-item rh-item-warn">
        <p class="rh-p"><b>按日期回看　</b>点击顶部交易日选择收盘档案或当前浏览器的本机记录。回看期间本页暂停采样，点「回到实时」恢复。收盘档案按日保留，可在其他设备上打开。本机记录仅存于当前浏览器，清除网站数据会删除它。</p>
        <p class="rh-p"><b>采样覆盖范围　</b>优先使用成交明细，盘中约每 3 秒请求报价。仅有分钟价或采样不连续时，可能漏掉<span class="rh-ac">瞬时触板、秒炸板、秒回封与快速撬板</span>。状态结合涨跌停价和股池判断。</p>
      </li>
      <li class="rh-item rh-item-warn">
        <p class="rh-p"><b>回放按首次可见纳入 · 题材有事后信息　</b>回放时仅在个股<span class="rh-ac">首次可见时刻</span>起纳入组均线，尽量避免提前透视。但所属题材、主概念归组与涨停原因多取自收盘汇总或 F10 归类，包含事后信息，复盘时请留意。</p>
      </li>
    </ul>
  </div>

  <div class="rh-note">
    <strong>风险提示　</strong>本看板所有曲线、溢价、强弱对照与状态信号均为客观行情数据整理，<strong>不构成任何投资或买卖建议</strong>。多数据源可能存在延迟、缺失或短时不同步，交易决策请以交易所与券商实盘为准。
  </div>
</div>`;

  window.radarHelp = () => HELP_HTML;
})();
