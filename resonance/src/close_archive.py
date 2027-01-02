"""Archive the resonance viewer's inputs without changing the original radar's history."""
import argparse
import datetime as dt
import gzip
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urlencode

SRC = Path(__file__).resolve().parent
ROOT = SRC.parents[1]
DEST = SRC.parent / 'history'
sys.path.insert(0, str(ROOT))
from online import archive as radar
from market import clock, request
from minutes import fetch_minutes
from review_archive import get_review, normalize

TIMES = [f'{i//60:02}:{i%60:02}' for start in (570, 780) for i in range(start, start+121)]
FOCUS = ('000158', '002261', '600410', '002467')


def review_codes(s):
    review = s.get('review')
    if not review:
        return set()
    if review.get('day') != s.get('prevDay') or not s['prevDay'] < s['day']:
        raise ValueError('复盘梯队不属于上一交易日')
    # Match the browser's review filter, without altering the public market pools.
    return {r['code'] for g in review['groups'] for r in g['stocks']
            if not r['code'].startswith(('30', '68'))}


def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))


def closing(day):
    radar.verify_day(day, clock())
    raw = read(ROOT / 'history' / (day + '.json.gz'))
    if raw['data']['day'] != day:
        raise ValueError('收盘档案交易日不匹配')
    radar.closing_prices(raw['data'])
    return raw


def trade_dates():
    """Require both indices to agree when available. Never skip a missing trading day."""
    results = set()
    for sym in ('sh000001', 'sz399001'):
        try:
            d = request('https://web.ifzq.gtimg.cn/appstock/app/day/query?code=' + sym)['data'][sym]
            days = sorted({dt.datetime.strptime(str(s['date']), '%Y%m%d').date().isoformat()
                           for s in d['data'] if s.get('data')})
            if len(days) >= 2:
                results.add(tuple(days))
        except Exception as exc:
            print('交易日历暂缺', sym, str(exc)[:80])
    return next(iter(results)) if len(results) == 1 else ()


def prior_day(day, calendar, known):
    if day in calendar and calendar.index(day):
        return calendar[calendar.index(day)-1]
    # Only infer a direct predecessor if there is no intervening weekday.
    d = dt.date.fromisoformat(day) - dt.timedelta(days=1)
    while d.weekday() > 4:
        d -= dt.timedelta(days=1)
    return d.isoformat() if d.isoformat() in known else ''


def east_prior(day, prev, anchor):
    """Fallback only for a missing close file. Cross-check two independently dated pools."""
    def pool(path, date, order):
        args = dict(ut='7eea3edcaed734bea9cbfc24409ed989', dpt='wz.ztzt', Pageindex=0,
                    pagesize=200, sort=order, date=date.replace('-', ''))
        data = request('https://push2ex.eastmoney.com/'+path+'?'+urlencode(args))['data']
        rows = {r['c']: r for r in data['pool']}
        if (not rows or len(rows) != int(data['tc']) or
                str(data['qdate']) not in {anchor.replace('-', ''), args['date']}):
            raise ValueError('东财日期或分页异常')
        return rows
    zt = pool('getTopicZTPool', prev, 'fbt:asc')
    yz = pool('getYesterdayZTPool', day, 'zdp:desc')
    if set(zt) != set(yz):
        raise ValueError('昨涨停名单不一致')
    result = []
    for c, s in zt.items():
        if (not re.fullmatch('[0-9]{6}', c) or s['lbc'] != yz[c]['ylbc']
                or not s['n'] or not s['lbc'] or s['p'] <= 0):
            raise ValueError('昨封代码或连板数不一致')
        result.append(dict(code=c, name=s['n'], tags=[s.get('hybk') or '未分类'],
                           price=s['p']/1000, sealed=True, boards=s['lbc']))
    return result


def rows(raw, kinds):
    result = []
    for s in raw['data']['stocks']:
        if s['kind'] not in kinds:
            continue
        row = {k:s[k] for k in ('code','name','first','last','count','limit','price','pct','boards')}
        down = s['kind'] == 'down'
        row.update(sealed=s['kind']=='up', tags=s['tags'] or [s['group']],
                   source='东方财富' if down else '短线侠', poolDay=raw['data']['day'],
                   plate='' if down or s['group']=='未分类' else s['group'],
                   reason=s.get('reason') or '')
        result.append(row)
    return result


def closing_limits(data):
    """Archive the PM closing point, never an estimate from a partial series."""
    if any('盘面汇总暂缺' in x for x in data.get('warnings', [])):
        return None
    trend = data.get('trend') or {}
    def count(key):
        series = trend.get(key)
        if isinstance(series, list) and len(series) == 257:
            value = series[-1]
            if type(value) in (int, float) and 0 <= value <= 20000 and int(value) == value:
                return int(value)
    up, down = count('ZT'), count('DT')
    if up is None or down is None:
        return None
    sealed = [r for r in data['stocks'] if r['kind'] == 'up']
    first = None
    if len(sealed) == up and all((r.get('boards') or 0) > 0 for r in sealed):
        first = sum(r['boards'] == 1 for r in sealed)
    return dict(day=data['day'], source='短线侠', stamp='15:00', up=up, down=down,
                first=first, auctionDown=None)


def line(m, day, code, price=None):
    if not radar.valid_line(m, code, price or m['points'][-1][1], day):
        raise ValueError('分时交易日、时序或收盘价不匹配 ' + code)
    p = dict(m['points'])
    return dict(base=m['prev'], open=p.get('09:30'), up=m.get('limitUp'),
                down=m.get('limitDown'), p=[p.get(t) for t in TIMES])


def prepare(day, raw, prev, known, calendar, old, network):
    current = raw['data']
    s = dict(day=day, prevDay='', stamp='15:00', up=rows(raw, {'up','broken'}),
             down=rows(raw, {'down'}), yest=[], lines={})
    s['poolSources'] = dict(up='短线侠', down='' if current.get('downMissing') else '东方财富')
    limits = closing_limits(current)
    if limits:
        s['marketLimits'] = limits
    if old:
        s['prevDay'], s['yest'] = old['prevDay'], old['yest']
        s['prevSource'] = old.get('prevSource', '盘面雷达收盘存档 · 短线侠题材')
        if prev and s['prevDay'] and s['prevDay'] != prev:
            raise ValueError('已存昨封池与交易日历不一致')
    if prev in known:
        s.update(prevDay=prev, yest=rows(closing(prev), {'up'}),
                 prevSource='盘面雷达收盘存档 · 短线侠题材')
    elif not s['yest'] and network and prev and day in calendar:
        try:
            s.update(prevDay=prev, yest=east_prior(day, prev, calendar[-1]),
                     prevSource='东财收盘涨停与次日昨涨停交叉核对 · 行业标签')
        except Exception as exc:
            print(day, '缺昨封归档', str(exc)[:100])
    prices = radar.closing_prices(current)
    # Store prices for the dated popularity list even if a name never
    # appears in an exchange limit pool. Do not label it as a market touch.
    rank_file = SRC.parent/'hot'/(day+'.json')
    hot = (old or {}).get('hot')
    if not hot and rank_file.is_file():
        hot = json.loads(rank_file.read_bytes())
    if hot and hot.get('day') == day and len(hot.get('stocks', [])) == 30 and all(
            re.fullmatch('[0-9]{6}', r.get('code', '')) for r in hot['stocks']):
        s['hot'] = hot
    yesterday = {r['code']: r for r in s['yest']}
    codes = set(prices) | set(yesterday) | {r['code'] for r in s.get('hot', {}).get('stocks', [])}
    # A focus name need not have hit a limit. Record its history separately
    # so an ordinary trading day never makes it a market-pool member.
    s['focus'] = list(FOCUS)
    codes.update(FOCUS)
    # Keep the first verified publication for this session. A later revision
    # or a missing page must not change the constituency of a replay.
    if s['prevDay']:
        review = (old or {}).get('review') or get_review(s['prevDay'], network=network)
        if review:
            s['review'] = normalize(review, s['prevDay'])
        elif network:
            print('::warning::', day, '缺少上一交易日的复盘梯队', s['prevDay'])
    reviewed = review_codes(s)
    codes.update(reviewed)
    for c in sorted(codes):
        prior = old and old['lines'].get(c)
        if prior and c in prices and abs(prior['p'][-1]-prices[c]) >= .005:
            raise ValueError('收盘价格发生变化 ' + c)
        if c in raw['minutes']:
            fresh = line(raw['minutes'][c], day, c, prices.get(c))
            if prior and abs(fresh['base']-prior['base']) >= .005:
                raise ValueError('昨收参考价发生变化 ' + c)
            s['lines'][c] = fresh if not prior or sum(map(bool,fresh['p'])) > sum(map(bool,prior['p'])) else prior
            if prior and prior.get('auction') and fresh.get('open') == prior.get('open'):
                s['lines'][c]['auction'] = prior['auction']
        elif prior:
            s['lines'][c] = prior
    if network and (day in calendar or not calendar and day == max(known)):
        deadline = time.monotonic()+115
        def fetch(c):
            if time.monotonic() < deadline:
                try:
                    m = fetch_minutes(c, day)
                    if c in yesterday and c not in prices and '东财收盘' in s.get('prevSource', ''):
                        y = yesterday[c]
                        if abs(y['price']-m['prev']) >= .005:
                            return None
                    return line(m, day, c, prices.get(c))
                except Exception as exc:
                    print('缺分时', day, c, str(exc)[:80])
        missing = sorted(codes - s['lines'].keys(), key=lambda c: (c not in FOCUS, c not in reviewed, c))
        with ThreadPoolExecutor(4) as pool:
            for c, item in zip(missing, pool.map(fetch, missing)):
                if item:
                    s['lines'][c] = item
    if current.get('warnings'):
        s['warnings'] = current['warnings']
    return s


def include_touches(s, stocks):
    """Keep pried-open limit downs (and breaks) evidenced by a timed price."""
    names = {r['code']: r for r in s['yest']+s['up']+s['down']}
    for group, side in (('down','down'), ('up','up')):
        found = {r['code'] for r in s[group]}
        for c, l in s['lines'].items():
            limit = l.get(side)
            if c not in names or c in found or not limit:
                continue
            if limit in l['p'] or any(p == limit for _, p in stocks.get(c, ())):
                r = names[c]
                s[group].append(dict(code=c, name=r['name'], tags=r['tags'], limit=limit,
                                     source='腾讯行情', poolDay=s['day'],
                                     sealed=l['p'][-1]==limit, opened=l['p'][-1]!=limit,
                                     price=l['p'][-1]))


def describe(s, stocks):
    codes = {r['code'] for k in ('up','down','yest') for r in s[k]}
    codes.update(r['code'] for r in s.get('hot', {}).get('stocks', []))
    codes.update(s.get('focus', []))
    reviewed = review_codes(s)
    codes.update(reviewed)
    coverage = {c: 'tape' if c in stocks else 'minute' if c in s['lines'] else 'none' for c in FOCUS}
    detail = {'review': dict(total=len(reviewed), ten=len(reviewed & stocks.keys()),
                             minutes=len(reviewed & s['lines'].keys()))} if reviewed else {}
    return dict(day=s['day'], prevDay=s['prevDay'], total=len(codes), minutes=len(s['lines']),
                ten=len(stocks), yest=len(s['yest']), up=len(s['up']), down=len(s['down']),
                warnings=len(s.get('warnings', [])), focus=coverage, **detail)


def restore_resume(s, stocks, cache):
    """Restore only a missing same-price afternoon opener from dated raw trades."""
    import ten_archive
    restored = dict(stocks)
    for code, old in stocks.items():
        if not old:
            continue
        at = next((i for i, row in enumerate(old) if row[0] >= 46800), len(old))
        if not at or (at < len(old) and old[at][0] == 46800):
            continue
        path = cache / s['day'] / (code + '.json.gz')
        if not path.is_file():
            continue
        fresh = ten_archive.validate(read(path), s['lines'][code])
        if fresh == old:
            continue
        # A later price change does not prove when trading resumed.
        # Require exactly one additional, unchanged execution before it.
        if (len(fresh) != len(old) + 1 or fresh[:at] + fresh[at+1:] != old
                or fresh[at][0] < 46800 or fresh[at][1] != old[at-1][1]
                or (at < len(old) and fresh[at][0] >= old[at][0])):
            raise ValueError('午后首笔核对未通过 ' + code)
        restored[code] = fresh
    return restored


def save(dest, s, stocks, old=None, *, resume_cache=None):
    day = s['day']
    if s.get('review') and s['review'] != normalize(s['review'], s['prevDay']):
        raise ValueError('复盘归档只能包含公开题材字段')
    if old and (old['session']['day'] != day or old['tape']['day'] != day):
        raise ValueError('拒绝合并不同交易日')
    if not s['lines'] or not stocks.keys() <= s['lines'].keys():
        raise ValueError('缺分时或分笔代码不符')
    include_touches(s, stocks)
    if old:
        if old['session'].get('review') and old['session']['review'] != s.get('review'):
            raise ValueError('拒绝改变已存的复盘梯队')
        for k in ('up', 'down', 'yest'):
            if not {r['code'] for r in old['session'][k]} <= {r['code'] for r in s[k]}:
                raise ValueError('拒绝缩减已有股池')
        if (not old['session']['lines'].keys() <= s['lines'].keys()
                or not old['tape']['stocks'].items() <= stocks.items()):
            raise ValueError('拒绝缩减已有分时或分笔')
    if resume_cache is not None:
        stocks = restore_resume(s, stocks, resume_cache)
    item = describe(s, stocks)
    print(item)
    dest.mkdir(exist_ok=True, parents=True)
    path, index = dest/(day+'.json.gz'), dest/'index.json'
    entries = json.loads(index.read_bytes()) if index.exists() else []
    payload = dict(version=1, session=s, tape=dict(day=day, stocks=stocks))
    if payload != old:
        radar.write_atomic(path, gzip.compress(radar.encoded(payload), compresslevel=9, mtime=0))
    elif old:
        # Keep the compact result until either the roster or prices change.
        previous = next((e for e in entries if e['day'] == day), {})
        if previous.get('rhythm') and previous.get('prevDay') == s.get('prevDay'):
            item['rhythm'] = previous['rhythm']
    entries = [item]+[e for e in entries if e['day']!=day]
    entries.sort(key=lambda e:e['day'], reverse=True)
    radar.write_atomic(index, radar.encoded(entries)+b'\n')
    return payload


def refresh_rhythm(dest=DEST):
    """Backfill missing public summaries without blocking the price archive."""
    index = dest / 'index.json'
    if not index.exists():
        return
    entries = json.loads(index.read_bytes())
    todo = {e['day']: e for e in entries if e.get('review') and not e.get('rhythm')
            and re.fullmatch(r'\d{4}-\d\d-\d\d', e['day'])}
    if not todo:
        return
    paths = [str(dest / (day + '.json.gz')) for day in todo]
    try:
        result = subprocess.run(['node', str(SRC / 'rhythm-index.cjs'), *paths],
                                capture_output=True, encoding='utf8', timeout=120)
    except (OSError, subprocess.TimeoutExpired) as exc:
        print('::warning::收盘定调暂缺，保留原始行情', exc)
        return
    if result.returncode:
        print('::warning::部分题材定调暂缺', result.stderr[:300])
    changed = False
    for line in result.stdout.splitlines():
        try:
            summary = json.loads(line)
            entry = todo[summary['day']]
            rows = summary['rows']
            if not isinstance(rows, list) or not 1 <= len(rows) <= 4:
                raise ValueError('题材数量不符')
            entry['rhythm'] = rows
            changed = True
        except (TypeError, KeyError, ValueError) as exc:
            print('::warning::跳过异常定调', exc)
    if changed:
        radar.write_atomic(index, radar.encoded(entries)+b'\n')


def run(offline, budget):
    entries = json.loads((ROOT/'history/index.json').read_bytes())
    known = {e['day'] for e in entries}
    calendar = () if offline else trade_dates()
    seed = json.loads((SRC/'session.json').read_bytes())
    latest = max(known)
    for day in sorted(known):
        radar.verify_day(day, clock())
        path = DEST/(day+'.json.gz')
        if path.exists() and day != latest and day not in calendar:
            continue
        raw = closing(day)
        old = read(path) if path.exists() else None
        if not old and day == seed['day']:
            old = dict(session=seed, tape=json.loads((SRC/'ten-sec.json').read_bytes()))
        if old and (old['session']['day'] != day or old['tape']['day'] != day):
            raise ValueError('历史分时与分笔日期不符')
        prev = prior_day(day, calendar, known)
        stocks = old['tape']['stocks'] if old else {}
        try:
            s = prepare(day, raw, prev, known, calendar, old and old['session'], not offline)
            stored = save(DEST, s, stocks, old if path.exists() else None)
        except ValueError as exc:
            if day == latest:
                raise
            print('::warning::', day, str(exc))
            continue
        # Persist the minute fallback before any long-running tape requests.
        if day == latest and budget and not offline and (not calendar or day == calendar[-1]):
            import ten_archive
            auctions = {}
            merged = ten_archive.collect(s, dict(stocks), budget_seconds=budget,
                                         reviewed=review_codes(s), auctions=auctions)
            if merged != stocks:
                for code, pair in auctions.items():
                    s['lines'][code]['auction'] = pair
                save(DEST, s, merged, stored)
            if len(merged) < len(s['lines']):
                print(f'::warning::{day} 通过分笔核验 {len(merged)}/{len(s["lines"])} 只，其他股票保留分钟线')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--offline', action='store_true', help='Only use the checked-in close files and seed')
    p.add_argument('--budget', type=int, default=600, help='Seconds for optional latest-day trades')
    cfg = p.parse_args()
    try:
        run(cfg.offline, cfg.budget)
    finally:
        refresh_rhythm()
