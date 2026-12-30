from pathlib import Path
import re
root=Path(__file__).resolve().parent
read=lambda name:(root/name).read_text(encoding="utf8")
page=read('page.html')
parts=[read(f+'.js') for f in ('feeds','model','velocity','relay','discipline','cycle','board-panel','cycle-panel','local_archive','live','plot','help','history','review-source','watch','observe','trend','seal-book','plan-risk','plans','position-risk','theme-risk','phase-scan','risk-link','risk-stats','phase-review','phase-panel','risk-report','risk-watch','guard','guard-panel','hot-source','hot-risk','sentiment','hot-core','spotlight','sound','risk-rail','fast-risk','app')]
for var,source in [('REVIEW_SEED','review-seed.json'),('REVIEW_HISTORY','review-history.json'),('STOCK_NAMES','stock-names.json')]:
    parts.insert(0,'const '+var+'='+read(source).strip().replace('<','\\u003c')+';')
parts.insert(0,"const TRADE_TAPE="+(read('ten-sec.json').strip() if (root/'ten-sec.json').exists() else 'null')+";")
src=page.replace('/*STYLE*/',read('style.css')+read('sentiment.css')+read('desk.css')).replace('/*DATA*/',read('session.json').strip().replace('<','\\u003c')).replace('/*JS*/','(()=>{\n'+'\n'.join(parts)+'\n})();')
assert src.count('</script>')==2
out=root.parent/'index.html'
out.write_bytes(src.encode('utf8'))
print(out.stat().st_size)
