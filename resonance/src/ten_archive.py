"""Collect verified price changes for one closed session. Missing tapes stay missing."""
import argparse
import concurrent.futures as futures
from datetime import date
import gzip
import json
import math
from pathlib import Path
import re
import time
import urllib.request


def require(condition, message):
    if not condition:
        raise ValueError(message)


def seconds(hms):
    h, m, s = map(int, hms.split(':'))
    require(0 <= h < 24 and 0 <= m < 60 and 0 <= s < 60, 'invalid time')
    return 3600*h + 60*m + s


class Source:
    def __init__(self, day, deadline):
        require(date.fromisoformat(day).isoformat() == day, 'invalid trade date')
        self.day = day.replace('-', '')
        self.deadline = deadline

    def read(self, url):
        for attempt in range(2):
            remaining = self.deadline - time.monotonic()
            if remaining < .25:
                raise TimeoutError('time budget reached')
            try:
                with urllib.request.urlopen(url, timeout=min(8, remaining)) as response:
                    return response.read()
            except OSError:
                if attempt or self.deadline - time.monotonic() < 1:
                    raise
                time.sleep(.5)

    def query(self, sym, page=None):
        action = 'pagecount' if page is None else 'data'
        url = 'https://stock.gtimg.cn/data/index.php?appn=detail&action=' + action + '&c=' + sym
        if page is not None:
            url += '&p=' + str(page)
        body = self.read(url).decode('ascii').strip().rstrip(';')
        key, payload = body.split('=', 1)
        require(key == 'v_detail_' + ('time_' if page is None else 'data_') + sym, 'wrong symbol')
        return json.loads(payload)

    def paged_details(self, sym):
        def index():
            stamp, raw = self.query(sym)
            require(str(stamp) == self.day, 'wrong trade date')
            return raw.split('|')

        # The individual pages are undated. Check the dated directory on both
        # sides of the fetch and match each page to its quoted time window.
        ranges = index()
        records = []
        for i, span in enumerate(ranges):
            start, finish = span.split('~')
            if start > '15:00:10':
                break
            time.sleep(.14)
            page, raw = self.query(sym, i)
            rows = [v.split('/') for v in raw.split('|')]
            # After-hours trades may change the end time on the closing page.
            has_close = finish >= '15:00:00' and any('15:00:00' <= r[1] <= '15:00:10' for r in rows)
            require(page == i and rows[0][1] == start and (rows[-1][1] == finish or has_close),
                    'page window mismatch')
            for row in rows:
                require(int(row[0]) == len(records), 'missing trade')
                records.append([seconds(row[1]), float(row[2])])
        require(ranges == index(), 'page directory changed')
        return records

    def dated_details(self, sym):
        url = 'https://web.ifzq.gtimg.cn/appstock/app/dealinfo/getMingxiV2?code=' + sym + '&limit=100&direction=1'
        seq = None
        records = {}
        while True:
            obj = json.loads(self.read(url + ('' if seq is None else '&id=' + str(seq))))['data']
            require(str(obj['date']) == self.day and obj['data'], 'wrong or empty trading day')
            top = int(obj['data'][0].split('/')[0])
            if seq is None:
                seq = top
            for row in obj['data']:
                number, stamp, value, *_ = row.split('/')
                require(int(number) == seq and 0 <= seq < 50000, 'missing trade')
                price = float(value)
                require(records.setdefault(seconds(stamp), price) == price, 'conflicting trade prices')
                seq -= 1
            if seq < 0:
                break
            # Overlap windows to catch conflicting prices across servers.
            seq = top - max(1, len(obj['data']) // 2)
            time.sleep(.14)
        return [[t, records[t]] for t in sorted(records)]


def validate(quotes, line):
    require(all(math.isfinite(v) and v > 0 for _, v in quotes), 'invalid price')
    require(all(a[0] <= b[0] for a, b in zip(quotes, quotes[1:])), 'unordered trades')
    auction = [v for t, v in quotes if 33900 <= t < 34200]
    close = [v for t, v in quotes if 54000 <= t <= 54010]
    require(auction and auction[-1] == (line.get('open') or line['p'][0]), 'missing or mismatched open')
    require(close and close[0] == line['p'][-1], 'missing or mismatched close')
    changes = []
    morning = afternoon = False
    for t, value in quotes:
        if 34200 <= t <= 41405:
            morning = True
        elif 46800 <= t <= 53825:
            afternoon = True
        else:
            continue
        if line.get('up'):
            require(value <= line['up'], 'price above limit')
        if line.get('down'):
            require(value >= line['down'], 'price below limit')
        # A flat price can span the lunch break. Preserve the first
        # actual afternoon print so playback never needs to carry the
        # morning price across sessions or assume a 13:00 transaction.
        if not changes or value != changes[-1][1] or changes[-1][0] < 46800 <= t:
            changes.append([t, value])
    require(morning and afternoon, 'incomplete trading day')
    return changes


def collect(session, existing, budget_seconds=600, *, cache=None, cached_only=False, reviewed=(), auctions=None):
    """Extend already verified stocks for this day, without changing the input.

    The scheduler passes only this day's existing stocks, never an undated cache.
    The standalone CLI can also cache original trades under a date-specific path.
    """
    stocks = dict(existing)
    source = Source(session['day'], time.monotonic() + budget_seconds)
    lines = session['lines']

    def verified(code, quotes):
        changes = validate(quotes, lines[code])
        # validate checks the last auction print against the opening price.
        t, value = next(pair for pair in reversed(quotes) if 33900 <= pair[0] < 34200)
        return changes, [time.strftime('%H:%M:%S', time.gmtime(t)), value]

    def fetch(code):
        require(re.fullmatch('[0-9]{6}', code), 'invalid stock code')
        market = 'sh' if code.startswith('6') else 'bj' if code.startswith('92') else 'sz'
        suffix = '.dated.json.gz' if market == 'bj' else '.json.gz'
        path = cache / session['day'] / (code + suffix) if cache else None
        if path and path.is_file():
            with gzip.open(path, 'rt') as f:
                return verified(code, json.load(f))
        if cached_only:
            return None, None
        retrieve = source.dated_details if market == 'bj' else source.paged_details
        quotes = retrieve(market + code)
        result = verified(code, quotes)
        if path:
            path.parent.mkdir(exist_ok=True, parents=True)
            tmp = path.with_suffix('.tmp')
            with gzip.open(tmp, 'wt') as f:
                json.dump(quotes, f, separators=(',', ':'))
            tmp.replace(path)
        return result

    priority = set(session.get('focus', []))
    codes = iter(sorted(lines.keys() - stocks.keys(), key=lambda c: (c not in priority, c not in reviewed, c)))
    failures = 0
    pending = {}
    pool = futures.ThreadPoolExecutor(max_workers=3)
    try:
        while True:
            # Do not queue an entire market when a vendor is offline or has
            # already rolled over. Finish every stock that is still in flight.
            while len(pending) < 3 and failures < 6 and time.monotonic() < source.deadline:
                code = next(codes, None)
                if code is None:
                    break
                pending[pool.submit(fetch, code)] = code
            if not pending:
                break
            remaining = max(0, source.deadline - time.monotonic())
            finished, _ = futures.wait(pending, timeout=remaining, return_when=futures.FIRST_COMPLETED)
            if not finished:
                break
            for job in finished:
                code = pending.pop(job)
                try:
                    changes, auction = job.result()
                except Exception as error:
                    failures += 1
                    print('Tape unavailable', code, str(error)[:120], flush=True)
                else:
                    if changes:
                        stocks[code] = changes
                        if auctions is not None:
                            auctions[code] = auction
                        failures = 0
    finally:
        # A slow DNS lookup can outlast the socket timeout. Return the completed
        # tapes to the caller for persistence before waiting on such a lookup.
        pool.shutdown(wait=not pending, cancel_futures=True)
    return stocks


def main():
    args = argparse.ArgumentParser()
    args.add_argument('--cached', action='store_true')
    args.add_argument('--budget', type=int, default=1800)
    cfg = args.parse_args()
    root = Path(__file__).resolve().parent
    session = json.loads((root / 'session.json').read_text('utf8'))
    out = root / 'ten-sec.json'
    old = json.loads(out.read_text('utf8')) if out.exists() else {}
    existing = old.get('stocks', {}) if old.get('day') == session['day'] else {}
    stocks = collect(session, existing, cfg.budget, cache=root / 'tick_cache', cached_only=cfg.cached)
    print(session['day'], len(stocks), 'of', len(session['lines']), 'verified')
    if stocks:
        data = dict(day=session['day'], stocks=dict(sorted(stocks.items())))
        tmp = out.with_suffix('.tmp')
        tmp.write_text(json.dumps(data, separators=(',', ':'), allow_nan=False), 'utf8')
        tmp.replace(out)


if __name__ == '__main__':
    main()
