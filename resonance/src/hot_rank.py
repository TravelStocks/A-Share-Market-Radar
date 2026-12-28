"""Capture the official THS daily popularity list once per Beijing day."""
import argparse
import json
import re
import time
import urllib.request
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path

CN = timezone(timedelta(hours=8))
URL = 'https://dq.10jqka.com.cn/fuyao/hot_list_data/out/hot_list/v1/stock?stock_type=a&type=day&list_type=normal'
ROOT = Path(__file__).resolve().parents[1] / 'hot'


def normalize(payload, now, server_date, age=0, initial=False):
    # The provider does not publish a generation timestamp. Preserve the HTTP
    # timestamp and explicitly identify our capture time rather than inventing it.
    if payload.get('status_code') != 0:
        raise ValueError('THS returned an error')
    stamp = parsedate_to_datetime(server_date).astimezone(CN)
    if abs((now-stamp).total_seconds()) > 300 or int(age) > 300:
        raise ValueError('Response is stale or has an invalid server clock')
    rows = sorted(payload['data']['stock_list'], key=lambda r: int(r['order']))[:30]
    stocks = [{'code': str(r['code']), 'name': r['name'].strip(), 'rank': int(r['order'])} for r in rows]
    if [r['rank'] for r in stocks] != list(range(1,31)) or len({r['code'] for r in stocks}) != 30:
        raise ValueError('Ranking is incomplete or duplicated')
    if any(not re.fullmatch(r'\d{6}', r['code']) or not r['name'] or len(r['name'])>40 or
           re.search(r'[<>\x00-\x1f\ufffd]',r['name']) for r in stocks):
        raise ValueError('Stock identity is invalid')
    return dict(day=now.date().isoformat(), asof=now.strftime('%H:%M:%S'),
                fetchedAt=now.isoformat(timespec='seconds'), sourceDate=stamp.isoformat(timespec='seconds'),
                timeBasis='captured', captureMode='initial' if initial else (
                    'morning' if now.strftime('%H:%M') == '09:15' else 'supplement'),
                provider='同花顺', rankingType='day', source=URL, stocks=stocks)


def save(snapshot, root=ROOT):
    root.mkdir(parents=True,exist_ok=True)
    target=root/(snapshot['day']+'.json')
    if target.exists():
        return False
    latest=root/'latest.json'
    if latest.exists() and json.loads(latest.read_text(encoding='utf8'))['day'] > snapshot['day']:
        raise ValueError('Refusing to move the latest ranking backwards')
    text=json.dumps(snapshot,ensure_ascii=False,indent=2)+'\n'
    target.write_text(text,encoding='utf8')
    temporary=root/'latest.tmp'
    temporary.write_text(text,encoding='utf8')
    temporary.replace(latest)
    return True


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--initial',action='store_true',help='Capture current public list for first setup')
    args=parser.parse_args()
    now=datetime.now(CN)
    if not args.initial and now.strftime('%H:%M')<'09:15':
        raise ValueError('Morning capture must be at or after 09:15 Beijing time')
    if (ROOT/(now.date().isoformat()+'.json')).exists():
        print('Ranking already captured for',now.date());return
    for attempt in range(4):
        try:
            request=urllib.request.Request(URL,headers={'User-Agent':'Mozilla/5.0','Origin':'https://travelstocks.github.io','Cache-Control':'no-cache'})
            with urllib.request.urlopen(request,timeout=25) as response:
                payload=json.loads(response.read(5000000).decode('utf8'))
                snapshot=normalize(payload,datetime.now(CN),response.headers['Date'],response.headers.get('Age',0),args.initial)
            save(snapshot)
            print('Captured',snapshot['day'],snapshot['asof'],len(snapshot['stocks']));return
        except Exception:
            if attempt==3:raise
            time.sleep(15)


if __name__=='__main__':main()
