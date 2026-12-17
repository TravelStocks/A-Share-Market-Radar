"""当天公开行情聚合。保留来源的股票分类、交易日期、时间和原始金额单位。"""
import datetime as dt
import json, math, re, time, gzip, logging
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from concurrent.futures import ThreadPoolExecutor
from quotes import fetch_quotes
from concepts import fetch_concepts,concept_source

CN = dt.timezone(dt.timedelta(hours=8))
def clock(): return dt.datetime.now(CN)
def trading(now):
    return now.weekday() < 5 and ('09:15' <= now.strftime('%H:%M') <= '11:31'
                                  or '12:59' <= now.strftime('%H:%M') <= '15:02')

def request(url, data=None):
    req = Request(url, urlencode(data).encode() if data else None,
                  headers={'User-Agent':'Mozilla/5.0','Accept':'application/json','Accept-Encoding':'gzip'})
    with urlopen(req, timeout=4) as r:
        raw = r.read(6000000)
        if raw.startswith(b'\x1f\x8b'): raw = gzip.decompress(raw)
        return json.loads(raw)

def dx(name):
    host = 'api' if name.startswith('plate') else 'ds'
    d = request(f'https://{host}.duanxianxia.com/vendor/stockdata/{name}.json')
    dt.date.fromisoformat(d['date'])
    return d

def pool(kind,day):
    date = day.replace('-','')
    order = 'lbt:asc' if kind=='DT' else 'fbt:asc'
    rows = {}
    for p in range(20):
        args = dict(ut='7eea3edcaed734bea9cbfc24409ed989',dpt='wz.ztzt',
                    Pageindex=p,pagesize=200,sort=order,date=date)
        obj = request('https://push2ex.eastmoney.com/getTopic'+kind+'Pool?'+urlencode(args))['data']
        if not obj or str(obj['qdate']) != date: raise ValueError('交易日未匹配')
        rows.update((s['c'],s) for s in obj['pool'])
        if len(rows)==int(obj['tc']):return rows
        if not obj['pool']:break
    raise ValueError('股票池分页不完整')

def safe(fn,*args):
    try:return fn(*args)
    except Exception as e:
        logging.warning('%s %s: %s',fn.__name__,str(args)[:60],e)
        return None

def hm(v):
    if v is None or not v:return ''
    s=str(v).zfill(6)
    return s[:2]+':'+s[2:4]+':'+s[4:]

def num(v):
    try:
        n=float(v)
        if math.isfinite(n):return round(n,4)
    except (ValueError,TypeError):pass

def concept_key(s):
    return re.sub('概念$','',s or '').strip().lower()

def is_st(name):
    return bool(re.match(r'^\*?ST',name,re.I))

def series(vals):
    return {k:v for k,x in vals.items() if re.fullmatch(r'\d{4}',k) and (v:=num(x)) is not None
            and ('0915'<=k<='1130' or '1300'<=k<='1500')}

def get_more(keys,mode):
    return request('https://api.duanxianxia.com/req/getPlateChdata',
                   {'type':mode,'plates':','.join(keys)})['series']

def _extend_history(rows, dated, stamp, kind):
    """Check undated chart batches against dated overlapping intraday traces.
    Keep only older samples. Last observations always come from the dated table.
    """
    ids=[r[0] for r in rows]
    raw=get_more(ids,kind)
    if len(raw)<1: return {}
    aligned=0
    for code,ref in dated.items():
        if code not in raw:continue
        received=series(raw[code]['value'])
        common=[t for t in sorted(ref) if '0930'<=t<stamp and t in received]
        if len(common)<2:continue
        # Some responses round current capital flows to 10,000 yuan.
        tol=0 if kind==1 else 10001
        sample=common[-4:]
        if any(ref[t] for t in sample) and all(abs(received[t]-ref[t])<=tol for t in sample):
            aligned+=1
    if aligned<min(3,len(dated)) or not aligned:return {}
    return {c:{t:v for t,v in series(raw[c]['value']).items() if t<stamp}
            for c in ids if c in raw}

_history_attempt={}
def plates(data,flow,old):
    rows=data['plates']
    sources=[{c:series(r['value']) for c,r in obj.get('series',{}).items()} for obj in (data,flow)]
    prior={x['id']:x for x in old.get('sectors',[])}
    stamp=max((max(v,default='') for v in sources[0].values()),default='')
    if not stamp or not rows:raise ValueError('板块缺少时标')
    if old.get('stamp','')>stamp:raise ValueError('板块时标回退')
    extra=[{},{}]
    # One catch-up per series type when opening mid-session. Subsequent ticks
    # are accumulated locally and do not require a new batch query.
    with ThreadPoolExecutor(2) as ex:
        jobs=[]
        for j,key in enumerate(('line','money')):
            src=sources[j]
            if not src:continue
            ref=max(src.values(),key=len)
            ticks=[t for t in sorted(ref) if '0930'<=t<stamp]
            if len(ticks)<2:continue
            need=any(not set(ticks[-16:]).issubset((prior.get(r[0],{}).get(key) or {}).keys()) for r in rows)
            marker=(data['date'],j)
            if need and time.monotonic()-_history_attempt.get(marker,-1e6)>120:
                _history_attempt[marker]=time.monotonic()
                jobs.append((j,ex.submit(safe,_extend_history,rows,src,stamp,j+1)))
        for j,f in jobs:extra[j]=f.result() or {}
    out=[]
    for code,name,strength,net,count,pct,*_ in rows:
        row=dict(id=code,name=name,strength=num(strength),net=num(net),pct=num(pct))
        for j,key in enumerate(('line','money')):
            vals=extra[j].get(code,{}).copy()
            vals.update(prior.get(code,{}).get(key,{}))
            vals.update({t:v for t,v in sources[j].get(code,{}).items() if t<=stamp})
            now=row[('strength','net')[j]]
            if now is not None:vals[stamp]=now
            row[key]=vals
        out.append(row)
    return out,stamp


def build(old):
    warnings=[]
    with ThreadPoolExecutor(9) as ex:
        futures={k:ex.submit(safe,dx,k) for k in ('ztlive_all','platelive_1','platelive_2','pmlive')}
        z=futures['ztlive_all'].result()
        if not z or z.get('result')!='success' or not isinstance(z.get('list'),list):
            raise ValueError('短线侠涨停播报暂不可用')
        day=z['date']
        if day>clock().date().isoformat() or day<old.get('day',''):raise ValueError('行情日期异常')
        old=old if day==old.get('day') else {}
        prior={x['code']:x for x in old.get('stocks',[])}
        east={k:ex.submit(safe,pool,k,day) for k in ('DT','ZT','ZB')}
        ps,fs,pm=(futures[n].result() or {} for n in ('platelive_1','platelive_2','pmlive'))
        if ps.get('date')!=day:ps={}
        if fs.get('date')!=day:fs={}
        if pm.get('date')!=day:pm={}
        pj=ex.submit(safe,plates,ps,fs,old) if ps else None
        dxrows={s['code']:s for s in z['list'] if re.fullmatch('[0-9]{6}',s['code'])}
        dtp=east['DT'].result()
        cj=ex.submit(safe,fetch_concepts,list(dtp),day) if dtp else None
        zt,zb=[east[k].result() for k in ('ZT','ZB')]
        if zt is None or zb is None:warnings.append('东方财富部分字段暂缺，市值由同日腾讯行情补充')
        zt,zb=zt or {},zb or {}
        if dtp is None:warnings.append('跌停池请求失败，保留同日上次结果')
        dtp=dtp or {}
        supplement=[c for c in dxrows if c not in zt and c not in zb]
        quotes=safe(fetch_quotes,supplement,day) or {} if supplement else {}
        cs=cj.result() or {} if cj else {}
        result=pj.result() if pj else None
    sectors,stamp=result if result else (old.get('sectors',[]),old.get('stamp',''))
    if not result:warnings.append('板块行情暂缺，保留同日上次结果')
    trend={k:[num(v) for v in pm['now'][k]] for k in ('ZT','DT','ZBJS','FB','DPLN','ZHULI','SZ','XD') if k in pm.get('now',{})}
    if not trend:
        warnings.append('盘面汇总暂缺')
        trend=old.get('trend',{})
    comparison=pm.get('last_now',{})
    stocks=[]
    for c,d in dxrows.items():
        sealed=bool(d.get('etime') or d.get('lianban'))
        kind='up' if sealed else 'broken'
        ext=(zt if sealed else zb).get(c,{})
        q=quotes.get(c,{})
        prev=prior.get(c,{})
        tags=list(dict.fromkeys(filter(None,[d.get('plate'),*(d.get('concept') or '').split('+')])))
        count=max(int(d.get('zhaban') or 0),int(ext.get('zbc') or 0))
        if not sealed:count=max(1,count)
        stocks.append(dict(code=c,name=d['name'],kind=kind,st=is_st(d['name']),tags=tags,
              group=tags[0] if tags else '未分类',reason=d.get('ztyy') or '',price=num(d['price']),
              pct=num(d['zf']),first=d.get('ftime',''),last=d.get('etime',''),count=count,
              limit=num(d['price']) if sealed else (ext.get('ztp') or 0)/1000 or q.get('up'),
              cap=ext.get('tshare') or q.get('cap') or prev.get('cap'),
              floatCap=ext.get('ltsz') or q.get('float_cap') or prev.get('floatCap'),
              amount=ext.get('amount') or d.get('amount'),fund=d.get('fund',ext.get('fund')),
              boards=int(d.get('lianban') or 0),industry=ext.get('hybk','')))
    # A share can hit the upper limit and finish limit-down. Both observations matter.
    strengths={concept_key(s['name']):abs(s['strength'] or 0) for s in sectors}
    for c,d in dtp.items():
        prev=prior.get(c,{})
        tags=cs.get(c) or (prev.get('tags',[]) if prev.get('kind')=='down' else [])
        group=max(tags,key=lambda t:strengths.get(concept_key(t),-1),default='')
        industry=d.get('hybk','')
        stocks.append(dict(code=c,name=d['n'],kind='down',st=is_st(d['n']),tags=tags,
             tagSource=concept_source(c,day),group=group or (industry+' · 行业' if industry else '未分类'),reason='',price=d['p']/1000,
             pct=round(d['zdp'],2),first='',last=hm(d.get('lbt')),count=d.get('oc'),limit=d['p']/1000,
             cap=d.get('tshare'),floatCap=d.get('ltsz'),amount=d.get('amount'),fund=d.get('fund'),
             boards=d.get('days'),industry=industry))
    if not dtp and any('跌停池请求失败' in w for w in warnings):
        stocks.extend(s for s in old.get('stocks',[]) if s['kind']=='down')
    if any(s['kind']=='down' and not s['tags'] for s in stocks):
        warnings.append('部分跌停股缺少概念，已注明所属行业')
    now=clock()
    if not stocks and old.get('stocks') and now.strftime('%H:%M')>'09:32':
        raise ValueError('股票池意外为空')
    return dict(day=day,stamp=stamp,updated=now.isoformat(timespec='seconds'),stocks=stocks,
                sectors=sectors,trend=trend,comparison=comparison,warnings=warnings,
                downMissing=any('跌停池请求失败' in w for w in warnings) and not any(s['kind']=='down' for s in stocks))
