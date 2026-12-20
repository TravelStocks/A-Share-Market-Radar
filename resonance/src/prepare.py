"""Build the bundled verified trading session from the radar's close archives."""
import sys,json,gzip,urllib.request as web,concurrent.futures as cf,time,math
from pathlib import Path
root=Path(sys.argv[1])
sys.path.insert(0,str(root/'盘面雷达'))
from minutes import fetch_minutes
from quotes import _symbol
BASE=Path(__file__).resolve().parent
def archive(date):
    with gzip.open(root/'history'/(date+'.json.gz')) as f: return json.load(f)
day='2026-12-18'
prev='2026-12-17'
a,b=map(archive,[prev,day])
def rows(data,kinds):
    return [dict(code=s['code'],name=s['name'],tags=s['tags'] or [s['group']],first=s['first'],last=s['last'],sealed=s['kind']=='up',count=s['count'],limit=s['limit'],price=s['price'],pct=s['pct'],boards=s['boards']) for s in data['data']['stocks'] if s['kind'] in kinds]
s=dict(day=day,prevDay=prev,stamp='15:00',up=rows(b,{'up','broken'}),down=rows(b,{'down'}),yest=rows(a,{'up'}),lines={})
current={x['code']:x for x in s['up']+s['down']}
yesterday={x['code']:x for x in s['yest']}
codes=sorted(set(current)|set(yesterday))
def get(c):
    path=BASE/('min-'+c+'.json')
    if c in b['minutes']: return b['minutes'][c]
    if path.exists(): return json.loads(path.read_bytes())
    for i in range(3):
        try:
            obj=fetch_minutes(c,day)
            path.write_text(json.dumps(obj))
            return obj
        except Exception as err:
            print(c,err)
            time.sleep(i+.5)
    raise RuntimeError(c)
with cf.ThreadPoolExecutor(4) as ex:
    mm=dict(zip(codes,ex.map(get,codes)))
quotes={}
for i in range(0,len(codes),60):
    query=','.join(_symbol(c) for c in codes[i:i+60])
    path=BASE/f'q{i}.txt'
    if not path.exists():
        req=web.Request('https://qt.gtimg.cn/q='+query,headers={'User-Agent':'Mozilla/5.0','Referer':'https://gu.qq.com/'})
        path.write_bytes(web.urlopen(req,timeout=8).read())
    for row in path.read_bytes().decode('gbk',errors='replace').splitlines():
        f=row.split('~')
        if len(f)>48 and f[30].startswith(day.replace('-','')): quotes[f[2]]=f
def grid(start):
    return [f'{t//60:02}:{t%60:02}' for t in range(start,start+121)]
times=grid(570)+grid(780)
for c,m in mm.items():
    pts=dict(m['points'])
    assert m['day']==day and m['code']==c and m['prev']>0 and pts.get('15:00') and set(pts)<=set(times)
    if c in current: assert abs(pts['15:00']-current[c]['price'])<.005
    if c in yesterday and abs(m['prev']-yesterday[c]['price'])>.005:print('EX?',c,m['prev'],yesterday[c]['price'])
    q=quotes.get(c)
    if q: assert abs(float(q[3])-pts['15:00'])<.005 and abs(float(q[4])-m['prev'])<.005
    if q and float(q[5])!=pts.get('09:30'):print('open differs',c,q[5],pts.get('09:30'))
    s['lines'][c]=dict(base=m['prev'],open=float(q[5]) if q else None,up=m.get('limitUp'),down=m.get('limitDown'),p=[pts.get(t) for t in times])
    if q and float(q[34])==float(q[48]) and not any(x['code']==c for x in s['down']):
        print('intraday hit',c, q[34],q[3])
        s['down'].append(dict(code=c,name=q[1],tags=(current.get(c) or yesterday[c])['tags'],last='',limit=float(q[48]),opened=True,price=float(q[3]),pct=float(q[32]),observed='15:00:00'))
print(len(codes),len(quotes),sum(len(m['points']) for m in mm.values()))
(BASE/'session.json').write_text(json.dumps(s,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf8')
