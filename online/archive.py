"""Save one dated closing dashboard. Pure Python, no browser or personal token."""
import argparse
import datetime as dt
import gzip
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '盘面雷达'))
import market
import minutes
import tracking

DEST = ROOT / 'history'


def encoded(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def verify_day(day, now):
    d = dt.date.fromisoformat(day)
    if d.isoformat() != day or d.weekday() >= 5 or d > now.date():
        raise ValueError('无效交易日')
    if d == now.date() and now.time() < dt.time(15, 5):
        raise ValueError('尚未到收盘归档时间')


def closing_prices(d):
    if d.get('stamp') != '1500' or not d.get('sectors') or not d.get('stocks') or d.get('stale'):
        raise ValueError('缺少可靠的 15:00 收盘行情')
    prices = {}
    for s in d['stocks']:
        c, p = s['code'], s.get('price')
        if not re.fullmatch('[0-9]{6}', c) or s['kind'] not in ('up','broken','down'):
            raise ValueError('股票池格式错误')
        if not p or not math.isfinite(p) or p <= 0 or abs(prices.get(c, p) - p) >= .005:
            raise ValueError('收盘价异常 ' + c)
        prices[c] = p
    return prices


def valid_line(m, code, price, day):
    try:
        pts = m['points']
        return (m['day'] == day and m['code'] == code and m['prev'] > 0 and
                pts[-1][0] == '15:00' and abs(pts[-1][1] - price) < .005 and
                all(math.isfinite(p) and p > 0 and re.fullmatch('[01][0-9]:[0-5][0-9]', t) and
                    ('09:30' <= t <= '11:30' or '13:00' <= t <= '15:00') and
                    (i == 0 or t > pts[i-1][0]) for i, (t,p) in enumerate(pts)))
    except (KeyError, TypeError, ValueError, IndexError):
        return False


def fetch_lines(day, prices, previous):
    result = {c:m for c,m in previous.items()
              if c in prices and valid_line(m, c, prices[c], day)}

    def fetch(c):
        try:
            m = minutes.fetch_minutes(c, day)
            if valid_line(m, c, prices[c], day):
                return c, m
        except (OSError, ValueError, LookupError, RuntimeError) as error:
            print(c, str(error)[:100])
        return c, None

    with ThreadPoolExecutor(5) as pool:
        for attempt in range(3):
            missing = sorted(prices.keys() - result.keys())
            if not missing:
                break
            if attempt:
                time.sleep(attempt * 3)
            result.update((c,m) for c,m in pool.map(fetch, missing) if m)
    return result


def prepare(d, lines):
    # Actual observed events/queues, if available, take priority over reconstruction.
    if 'events' not in d:
        events = []
        for s in d['stocks']:
            if s['kind'] == 'broken' or not s['last']:
                continue
            kind = '跌停' if s['kind'] == 'down' else '回封' if s['count'] else '涨停'
            events.append(dict(code=s['code'], name=s['name'], group=s['group'], time=s['last'], type=kind))
        d['events'] = sorted(events, key=lambda e:e['time'], reverse=True)[:90]
    if d.get('pool5', {}).get('method') != 'observed':
        with tempfile.TemporaryDirectory() as folder:
            for code, m in lines.items():
                (Path(folder) / f"{d['day']}-{code}.json").write_bytes(encoded(m))
            tracking.record(d, {}, Path(folder), market.clock())
    for s in d['stocks']:
        s.update(rebid=None, bidTime=None)
    d.update(active=False, status='历史收盘', stale='', bidFeed='off', next=90)


def summary(d, lines):
    rows = [s for s in d['stocks'] if not s['st']]
    total = len({s['code'] for s in d['stocks']})
    gaps = sum(len(s.get('line', {})) < 240 or len(s.get('money', {})) < 240 for s in d['sectors'])
    notes = d['warnings']
    if total != len(lines):
        notes.append(f'个股分时已保存 {len(lines)}/{total} 只，缺失项留空')
    if gaps:
        notes.append(f'{gaps} 个板块的分时记录不完整')
    return dict(day=d['day'], up=sum(s['kind']=='up' for s in rows),
                down=None if d.get('downMissing') else sum(s['kind']=='down' for s in rows),
                broken=sum(s['kind']=='broken' for s in rows),
                resealed=sum(s['kind']=='up' and bool(s['count']) for s in rows),
                total=total, minutes=len(lines), sectors=len(d['sectors']),
                gaps=gaps, warnings=len(notes), complete=not notes)


def write_atomic(path, content):
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_bytes(content)
    os.replace(tmp, path)


def store(payload, dest=DEST, trial=False):
    d, lines = payload['data'], payload['minutes']
    day = d['day']
    verify_day(day, market.clock())
    prices = closing_prices(d)
    if any(c not in prices or not valid_line(m, c, prices[c], day) for c,m in lines.items()):
        raise ValueError('分时的交易日、代码或收盘价不符')
    prepare(d, lines)
    item = summary(d, lines)
    print(json.dumps(item, ensure_ascii=False))
    if trial:
        return
    path, index = dest / f'{day}.json.gz', dest / 'index.json'
    entries = json.loads(index.read_bytes()) if index.exists() else []
    prior = next((e for e in entries if e['day'] == day), None)
    if path.exists():
        if prior is None:
            raise ValueError('归档与目录不一致')
        old = json.loads(gzip.decompress(path.read_bytes()))
        if prior['complete']:
            print('完整归档已存在，跳过')
            return
        if (not old['minutes'].keys() <= lines.keys() or
            item['total'] < prior['total'] or item['sectors'] < prior['sectors'] or
            (prior['down'] is not None and item['down'] is None) or
            item['gaps'] > prior['gaps'] or item['warnings'] > prior['warnings'] or item == prior):
            print('没有更完整的同日数据，保留原档')
            return
    dest.mkdir(parents=True, exist_ok=True)
    blob = gzip.compress(encoded(payload), compresslevel=9, mtime=0)
    entries = [item] + [e for e in entries if e['day'] != day]
    entries.sort(key=lambda e:e['day'], reverse=True)
    write_atomic(path, blob)
    write_atomic(index, encoded(entries) + b'\n')
    print(f'保存 {day}，{len(blob):,} 字节')


def collect(trial=False):
    now = market.clock()
    if dt.time(9, 0) <= now.time() < dt.time(15, 5) and now.weekday() < 5:
        print('交易时段暂不归档')
        return
    for attempt in range(3):
        try:
            day = market.dx('ztlive_all')['date']
            verify_day(day, now)
            index = DEST / 'index.json'
            path = DEST / f'{day}.json.gz'
            if not trial and path.exists() and index.exists():
                if any(e['day']==day and e['complete'] for e in json.loads(index.read_bytes())):
                    print(day, '已完整归档，不重复写入')
                    return
            d = market.build({})
            if d['day'] != day:
                raise ValueError('交易日发生变化')
            prices = closing_prices(d)
            if not d['warnings'] or attempt == 2:
                break
            print(d['warnings'])
        except Exception as err:
            if attempt == 2:
                raise
            print('重试', str(err)[:160])
        time.sleep(8 * (attempt + 1))
        market._history_attempt.clear()
    old = {} if trial or not path.exists() else json.loads(gzip.decompress(path.read_bytes()))['minutes']
    lines = fetch_lines(day, prices, old)
    store(dict(data=d, minutes=lines), trial=trial)
    if d['warnings']:
        print('::warning::' + '，'.join(d['warnings']))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--import-file', type=Path, help='Import a verified closing snapshot JSON or HTML')
    parser.add_argument('--trial', action='store_true', help='Fetch and validate without changing files')
    args = parser.parse_args()
    if args.import_file:
        raw = args.import_file.read_text(encoding='utf-8')
        if args.import_file.suffix == '.html':
            raw = raw.split('<script>window.SNAPSHOT=', 1)[1].split('</script>', 1)[0]
        store(json.loads(raw), trial=args.trial)
    else:
        collect(args.trial)
