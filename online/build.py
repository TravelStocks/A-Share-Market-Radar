"""Generate the Pages entry point from the shared dashboard template."""
from hashlib import sha256
from pathlib import Path

root = Path(__file__).resolve().parent.parent
ui = root / '盘面雷达'


def asset(name):
    version = sha256((root / name).read_bytes().replace(b'\r\n', b'\n')).hexdigest()[:12]
    return f'./{name}?v={version}'


template = (ui / 'index.html').read_text(encoding='utf-8')
scripts = ['online/plates.js', 'online/east.js', 'online/tencent.js', 'online/market.js', 'online/history.js',
           '盘面雷达/app.js', '盘面雷达/insights.js']
policy = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
          "img-src 'self' data:; base-uri 'none'; form-action 'none'; connect-src 'self' "
          "https://api.duanxianxia.com https://ds.duanxianxia.com https://qt.gtimg.cn "
          "https://web.ifzq.gtimg.cn https://push2ex.eastmoney.com https://push2.eastmoney.com "
          "https://datacenter-web.eastmoney.com")
html = template.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-online>')
html = html.replace('<title>', f'<meta http-equiv="Content-Security-Policy" content="{policy}">\n<title>')
html = html.replace('href="style.css"', f'href="{asset("盘面雷达/style.css")}"')
html = html.replace('</head>', f'<link rel="stylesheet" href="{asset("online/history.css")}">\n</head>')
html = html.replace('<script src="app.js"></script><script src="insights.js"></script>',
                    '\n'.join(f'<script src="{asset(p)}"></script>' for p in scripts))
if html.count('<script ') != len(scripts) or 'data-online' not in html or '?v=' not in html:
    raise ValueError('Dashboard template changed. Review online/build.py.')
(root / 'index.html').write_text(html, encoding='utf-8')
