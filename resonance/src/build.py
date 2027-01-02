from pathlib import Path
import base64
import json
import re
root=Path(__file__).resolve().parent
read=lambda name:(root/name).read_text(encoding="utf8")
page=read('page.html')
parts=[read(f+'.js') for f in ('feeds','model','velocity','relay','discipline','cycle','board-panel','cycle-panel','local_archive','live','plot','help','history','review-source','watch','observe','trend','seal-book','plan-risk','plans','position-risk','theme-risk','phase-scan','risk-link','risk-stats','phase-review','phase-panel','risk-report','risk-watch','guard','guard-panel','hot-source','hot-risk','sentiment','hot-core','spotlight','sound','risk-rail','fast-risk','rhythm','rhythm-trail','rhythm-panel','app')]
# A small offline fallback. The live archive catalog supersedes it.
recent=json.loads((root.parent/'history/index.json').read_bytes())[:12]
recent=[{k:e.get(k) for k in ('day','prevDay','rhythm')} for e in recent]
parts.insert(0,'const RHYTHM_DAYS='+json.dumps(recent,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+';')
for var,source in [('REVIEW_SEED','review-seed.json'),('REVIEW_HISTORY','review-history.json'),('STOCK_NAMES','stock-names.json')]:
    parts.insert(0,'const '+var+'='+read(source).strip().replace('<','\\u003c')+';')
# The offline sample repeats both the preceding second and the preceding
# price very often. Only pack exact integer seconds and cent prices.
def packed(rows):
    buf=bytearray()
    def uint(x):
        while x>=128:
            buf.append(128 | (x & 127))
            x >>= 7
        buf.append(x)
    second=price=0
    for pair in rows:
        if len(pair)!=2:
            return rows
        t,p=pair
        if not isinstance(t,int) or not second<=t<=86400 or not isinstance(p,(int,float)):
            return rows
        cents=round(p*100)
        if cents/100!=p or not 0<cents<100000000:
            return rows
        uint(t-second)
        delta=cents-price
        uint(delta*2 if delta>=0 else -2*delta-1)
        second,price=t,cents
    return base64.b64encode(buf).decode('ascii')

tape=None
if (root/'ten-sec.json').exists():
    tape=json.loads(read('ten-sec.json'))
    tape['stocks']={code:packed(rows) for code,rows in tape['stocks'].items()}
encoded=json.dumps(tape,separators=(',',':')).replace('<',r'\u003c')
parts.insert(0,read('archive-tape.js')+'\nconst TRADE_TAPE=localTape('+encoded+');')
src=page.replace('/*STYLE*/',read('style.css')+read('sentiment.css')+read('desk.css')+read('rhythm.css')).replace('/*DATA*/',read('session.json').strip().replace('<','\\u003c')).replace('/*JS*/','(()=>{\n'+'\n'.join(parts)+'\n})();')
assert src.count('</script>')==2
out=root.parent/'index.html'
out.write_bytes(src.encode('utf8'))
print(out.stat().st_size)
