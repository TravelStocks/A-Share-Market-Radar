"""Build an optional, dated intraday trade tape. Backfill only fully verified stocks."""
import argparse, concurrent.futures, gzip, json, pathlib, time, urllib.request
from datetime import datetime
root=pathlib.Path(__file__).resolve().parent
session=json.loads((root/'session.json').read_text('utf8'))
day=session['day']
cache=root/'tick_cache'/day
cache.mkdir(parents=True,exist_ok=True)
def query(sym,page=None):
    action='pagecount' if page is None else 'data'
    url='https://stock.gtimg.cn/data/index.php?appn=detail&action='+action+'&c='+sym
    if page is not None:url+='&p='+str(page)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url,timeout=8) as r:
                body=r.read().decode('ascii').strip().rstrip(';')
            key,payload=body.split('=',1)
            assert key=='v_detail_'+('time_' if action=='pagecount' else 'data_')+sym,key
            return json.loads(payload)
        except Exception:
            if attempt==2: raise
            time.sleep(.8+attempt)
def seconds(hms):
    h,m,s=map(int,hms.split(':'))
    assert 0<=h<24 and 0<=m<60 and 0<=s<60
    return 3600*h+60*m+s
def dated_details(sym):
    url='https://web.ifzq.gtimg.cn/appstock/app/dealinfo/getMingxiV2?code='+sym+'&limit=100&direction=1'
    seq=None
    records={}
    while seq is None or seq>=0:
        with urllib.request.urlopen(url+('' if seq is None else '&id='+str(seq)),timeout=8) as r:
            d=json.load(r)['data']
        assert str(d['date'])==day.replace('-','') and d['data'],'wrong or empty day'
        topseq=int(d['data'][0].split('/')[0])
        for line in d['data']:
            i,t,v,*rest=line.split('/')
            if seq is None:seq=int(i)
            assert int(i)==seq and 0<=seq<50000 and float(v)>0,(seq,i)
            stamp=seconds(t)
            assert records.setdefault(stamp,float(v))==float(v),('conflicting prices',t)
            seq-=1
        # Different servers may assign different running sequence numbers. Use
        # overlapping time windows and accept a repeated instant only if prices agree.
        if seq>=0:seq=topseq-50
        time.sleep(.14)
    return [[t,records[t]] for t in sorted(records)]
def paged_details(sym):
    def index():
        stamp,raw=query(sym)
        assert str(stamp)==day.replace('-',''),stamp
        return raw.split('|')
    ranges=index()
    records=[]
    for i,span in enumerate(ranges):
        if span[:8]>'15:00:10':break
        time.sleep(.14)
        page,raw=query(sym,i)
        rows=[v.split('/') for v in raw.split('|')]
        start,finish=span.split('~')
        # The vendor updates after-hours trades independently of its page directory.
        # Require the exact start, then either a matching end or a complete close.
        assert page==i and rows[0][1]==start and (rows[-1][1]==finish or
            (finish>='15:00:00' and any('15:00:00'<=r[1]<='15:00:10' for r in rows))), (i,span)
        for r in rows:
            assert int(r[0])==len(records) and float(r[2])>0,(i,r)
            records.append([seconds(r[1]),float(r[2])])
    assert ranges==index(),'date or page index changed'
    return records
def load(code):
    sym=('sh' if code[0]=='6' else 'bj' if code[:2]=='92' else 'sz')+code
    path=cache/(code+('.dated' if sym.startswith('bj') else '')+'.json.gz')
    if path.exists():
        with gzip.open(path,'rt') as f: return json.load(f)
    records=dated_details(sym) if sym.startswith('bj') else paged_details(sym)
    with gzip.open(path,'wt') as f: json.dump(records,f,separators=(',',':'))
    return records
def validate(code):
    quotes=load(code)
    l=session['lines'][code]
    assert all(a[0]<=b[0] for a,b in zip(quotes,quotes[1:])), 'unordered'
    auction=[v for t,v in quotes if 33900<=t<34200]
    close=[v for t,v in quotes if 54000<=t<=54010]
    assert not auction or auction[-1]==l['open'],('open',auction[-1:],l['open'])
    assert not close or close[0]==l['p'][-1],('close',close[:1],l['p'][-1])
    prev=None
    result=[]
    for t,v in quotes:
        if not (34200<=t<=41405 or 46800<=t<=53825):continue
        if l.get('up'):assert v<=l['up'] and v>=l['down'],v
        if v!=prev:result.append([t,v])
        prev=v
    assert result and (auction or close),'no aligned trades'
    return result
def write(stocks):
    out=root/'ten-sec.json'
    tmp=out.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(day=day,stocks=dict(sorted(stocks.items()))),separators=(',',':')),'utf8')
    tmp.replace(out)
def fetch(c):
    try:return c,validate(c)
    except Exception as err:return c,str(err) or repr(err)
if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--cached',action='store_true')
    cfg=args.parse_args()
    codes=sorted(session['lines'])
    if cfg.cached:
        codes=[c for c in codes if (cache/(c+('.dated' if c.startswith('92') else '')+'.json.gz')).exists()]
    existing=root/'ten-sec.json'
    old=json.loads(existing.read_text('utf8')) if existing.exists() else {}
    stocks=old.get('stocks',{}) if old.get('day')==day else {}
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for c,prices in pool.map(fetch,codes):
            if isinstance(prices,list):
                stocks[c]=prices
            print(datetime.now().strftime('%T'),c,len(prices) if isinstance(prices,list) else prices,len(stocks),flush=True)
    if stocks:write(stocks)
