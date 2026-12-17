"""交易日内真实股票池、封单与板块排名的五分钟对照。"""
from functools import lru_cache
import json,datetime as dt

def idx(t):
    if not t or len(t)!=4 or not t.isdigit():return None
    if not ('0930'<=t<='1130' or '1300'<=t<='1500'):return None
    return int(t[:2])*60+int(t[2:])-(570 if t<'1300' else 660)

def shift(t,n):
    k=idx(t)
    if k is None or k<n:return ''
    v=k-n+(570 if k-n<=120 else 660)
    return f'{v//60:02}{v%60:02}'

def _pool(snapshot):
    return [[s['code'],s['group'],s.get('st',False),s.get('fund')] for s in snapshot['stocks'] if s['kind']=='up']

@lru_cache(maxsize=32)
def _at(folder,day,hhmm,codes):
    """Only complete same-day minute archives can serve as a price-based estimate."""
    stamp=hhmm[:2]+':'+hhmm[2:]
    result=[]
    for code,limit,group,st in codes:
        if not limit:return None
        try:
            line=json.loads((folder/f'{day}-{code}.json').read_bytes())
            if line['day']!=day or line['code']!=code:return None
            price=dict(line['points'])[stamp]
            if abs(price-limit)<0.0001:result.append([code,group,st,None])
        except (KeyError,TypeError,ValueError,OSError):return None
    return result

def _ranks(snap,before):
    rows=snap['sectors']
    snap['rankAt']=before
    snap['rankCovered']=False
    for s in rows:s['jump']=None
    if not before or not rows:return
    if not all(s['strength'] is not None and before in s['line'] for s in rows):return
    # Competition ranks: tied strengths have the same rank.
    def rank(fn):
        return {fn(s):len(rows)-i for i,s in enumerate(sorted(rows,key=fn))}
    old=rank(lambda s:s['line'][before])
    new=rank(lambda s:s['strength'])
    for s in rows:
        s['jump']=old[s['line'][before]]-new[s['strength']]
        s['position']=new[s['strength']]
    snap['rankCovered']=True

def record(snapshot,history,folder,now):
    """Return only a small set of actual five-minute reference frames for disk."""
    day=snapshot['day']
    if history.get('day')!=day:history={'day':day,'frames':{}}
    frames=history['frames']
    stamp=snapshot.get('stamp','')
    _ranks(snapshot,shift(stamp,5))
    live_day=day==now.date().isoformat()
    tm=now.strftime('%H%M')
    if not live_day or tm>='1500':tm='1500'
    elif '1130'<=tm<'1300':tm='1130'
    # The stock pool has its own observation clock, independent of the plate chart.
    active=live_day and ('0930'<=now.strftime('%H%M')<='1130' or '1300'<=now.strftime('%H%M')<='1500')
    if active and not (not snapshot['stocks'] and frames):
        frames[tm]=_pool(snapshot)
    if idx(tm)!=None:
        frames={k:v for k,v in frames.items() if idx(k)!=None and 0<=idx(tm)-idx(k)<=16}
        history['frames']=frames
    before=shift(tm,5)
    ref=frames.get(before)
    kind='observed' if ref is not None else 'none'
    # An archived minute ending at the price limit cannot prove a queued order.
    # Never use it for historical order money. The UI labels estimated counts.
    if ref is None and tm=='1500' and stamp=='1500' and snapshot['stocks']:
        codes=tuple((s['code'],s.get('limit'),s['group'],s['st']) for s in snapshot['stocks'] if s['kind'] in ('up','broken'))
        if codes:
            ref=_at(folder,day,before,codes)
            if ref is not None:kind='minute'
            else:_at.cache_clear()
    snapshot['pool5']={'at':before,'method':kind,'rows':ref or []}
    return history
