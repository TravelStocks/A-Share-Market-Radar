"""Read one exact public review date for archive membership.

The caller supplies the previous trading day's ISO date. Only public ladder
fields leave this module. It neither reads browser edits nor persists HTML.
"""
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from http.client import HTTPException
import json
from pathlib import Path
import re
import time
from urllib.parse import quote, unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


SRC = Path(__file__).resolve().parent
BASE = 'https://travelstocks.github.io/daily-trading-review/'
MAX_BYTES = 5_000_000
CN = timezone(timedelta(hours=8))
CODE = re.compile(r'(?:[03468]\d|92)\d{4}', re.ASCII)


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _day(value):
    return (isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value, re.ASCII)
            and date.fromisoformat(value).isoformat() == value
            and value <= datetime.now(CN).date().isoformat())


def _clean(value):
    return (isinstance(value, str) and 0 < len(value.strip()) <= 160 and len(value) <= 160
            and not re.search(r'[<>\x00-\x1f\ufffd]', value))


def _label(value):
    """Do not turn a placeholder or an unsafe optional label into evidence."""
    if _clean(value) and not re.fullmatch(r'待填|待核|待定|未填写|[-—]+', value.strip()):
        return value.strip()
    return ''


def _page_url(url):
    """Accept a single HTML file on the designated publication origin."""
    if not isinstance(url, str):
        return False
    p = urlsplit(url)
    path = unquote(p.path)
    return (p.scheme == 'https' and p.netloc == 'travelstocks.github.io'
            and p.fragment == 'review-ladders' and not p.query
            and re.fullmatch(r'/daily-trading-review/pages/[^/\\?#]+\.html', path)
            and not re.search(r'[\x00-\x20]', path.replace(' ', '')))


def normalize(raw, day):
    """Validate and project public fields. Raises ValueError for incomplete data."""
    _require(_day(day) and isinstance(raw, dict) and raw.get('day') == day,
             'review date mismatch')
    _require(_page_url(raw.get('url')), 'invalid public review URL')
    groups = raw.get('groups')
    _require(isinstance(groups, list) and 0 < len(groups) <= 100, 'missing review groups')
    result, titles = [], set()
    for group in groups:
        _require(isinstance(group, dict) and _clean(group.get('title')), 'invalid group title')
        title = group['title'].strip()
        _require(title not in titles, 'duplicate review group')
        titles.add(title)
        rows = group.get('stocks')
        _require(isinstance(rows, list) and 0 < len(rows) <= 500, 'empty or excessive group')
        stocks, codes = [], set()
        for row in rows:
            _require(isinstance(row, dict) and isinstance(row.get('code'), str)
                     and CODE.fullmatch(row['code']) and _clean(row.get('name'))
                     and _clean(row.get('role')), 'invalid public stock row')
            _require(row['code'] not in codes, 'duplicate stock in group')
            codes.add(row['code'])
            stock = {k: row[k].strip() for k in ('code', 'name', 'role')}
            for key in ('stage', 'position'):
                value = _label(row.get(key))
                if value:
                    stock[key] = value
            stocks.append(stock)
        # Member rows are the sole evidence for a shared ladder stage. A
        # plan's individual stage is not a stage for every stock in its group.
        item = dict(title=title, stocks=stocks)
        stage = stocks[0].get('stage')
        if stage and all(s.get('stage') == stage for s in stocks):
            item['stage'] = stage
        result.append(item)
    return dict(day=day, url=raw['url'], groups=result)


class _Node:
    def __init__(self, tag='', attrs=()):
        self.tag, self.attrs, self.children, self.closed = tag, dict(attrs), [], False

    def find(self, predicate):
        stack = list(reversed(self.children))
        while stack:
            item = stack.pop()
            if isinstance(item, _Node):
                if predicate(item):
                    yield item
                if item.tag not in ('script', 'style', 'template'):
                    stack.extend(reversed(item.children))

    def text(self):
        parts, stack = [], list(reversed(self.children))
        while stack:
            item = stack.pop()
            if isinstance(item, str):
                parts.append(item)
            elif item.tag not in ('script', 'style', 'template'):
                stack.extend(reversed(item.children))
        return re.sub(r'\s+', ' ', ''.join(parts)).strip()


class _Document(HTMLParser):
    void = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
            'meta', 'param', 'source', 'track', 'wbr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = _Node()
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        _require(len(self.stack) < 256, 'excessive HTML nesting')
        node = _Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in self.void:
            self.stack.append(node)
        else:
            node.closed = True

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.void:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack)-1, 0, -1):
            if self.stack[i].tag == tag:
                self.stack[i].closed = True
                del self.stack[i:]
                return

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def parse(html, day, url):
    """Extract the ladder table only. Scripts and other page sections are inert."""
    _require(isinstance(html, str) and len(html.encode('utf8')) <= MAX_BYTES, 'review too large')
    doc = _Document()
    doc.feed(html)
    doc.close()
    titles = list(doc.root.find(lambda n: n.tag == 'title'))
    _require(len(titles) == 1, 'missing or ambiguous page title')
    match = re.search(r'(\d{4})[.年/-](\d{1,2})[.月/-](\d{1,2})', titles[0].text())
    _require(match and '-'.join([match[1], match[2].zfill(2), match[3].zfill(2)]) == day,
             'page date mismatch')
    roots = list(doc.root.find(lambda n: n.attrs.get('id') == 'review-ladders'))
    _require(len(roots) == 1 and roots[0].closed, 'missing or incomplete review ladder')
    root = roots[0]
    groups = []
    for group in root.find(lambda n: 'rx-ladder' in n.attrs.get('class', '').split()):
        heading = next(group.find(lambda n: n.tag in ('h3', 'h4', 'summary')), None)
        tables = list(group.find(lambda n: n.tag == 'table'))
        _require(heading and len(tables) == 1 and tables[0].closed, 'incomplete group table')
        text = heading.text()
        count = re.search(r'\s*·\s*(\d+)\s*只(?:个股)?$', text)
        title = text[:count.start()].strip() if count else text
        table = tables[0]
        heads = [n.text() for head in table.find(lambda n: n.tag == 'thead')
                 for n in head.find(lambda n: n.tag == 'th')]
        positions = [i for i, text in enumerate(heads) if text in ('个股地位', '地位', '定位')]
        stages = [i for i, text in enumerate(heads) if text in ('题材阶段', '阶段')]
        roles = [i for i, text in enumerate(heads) if text == '角色'] or positions
        symbols = [i for i, text in enumerate(heads)
                   if text in ('核心标的', '标的', '个股', '股票', '名称与代码', '股票名称及代码')]
        _require(len(roles) == len(symbols) == 1 and len(positions) <= 1 and len(stages) <= 1,
                 'ambiguous group headers')
        stocks = []
        bodies = list(table.find(lambda n: n.tag == 'tbody'))
        _require(len(bodies) == 1 and bodies[0].closed, 'incomplete stock body')
        for row in bodies[0].find(lambda n: n.tag == 'tr'):
            cells = [c for c in row.children if isinstance(c, _Node) and c.tag == 'td']
            _require(row.closed and len(cells) == len(heads), 'incomplete stock row')
            match = re.fullmatch(r'(.+?)\s*[（(]?\s*(\d{6})\s*[）)]?', cells[symbols[0]].text())
            _require(match, 'missing stock identity')
            stock = dict(code=match[2], name=match[1].strip(), role=cells[roles[0]].text())
            if positions:
                stock['position'] = cells[positions[0]].text()
            if stages:
                stock['stage'] = cells[stages[0]].text()
            stocks.append(stock)
        _require(not count or len(stocks) == int(count[1]), 'group count mismatch')
        groups.append(dict(title=title, stocks=stocks))
    summary = next(root.find(lambda n: n.tag in ('h2', 'h3')), None)
    text = summary.text() if summary else ''
    count, unique = re.search(r'(\d+)\s*组', text), re.search(r'(\d+)\s*只个股', text)
    _require(not count or int(count[1]) == len(groups), 'review group count mismatch')
    _require(not unique or int(unique[1]) == len({s['code'] for g in groups for s in g['stocks']}),
             'review stock count mismatch')
    return normalize(dict(day=day, url=url, groups=groups), day)


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError('review redirects are not accepted')


def _read(url, deadline):
    _require(url == BASE+'site-data.json' or _page_url(url+'#review-ladders'), 'invalid source')
    remaining = deadline-time.monotonic()
    _require(remaining > 0, 'review fetch deadline exceeded')
    request = Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html,application/json'})
    with build_opener(_NoRedirect()).open(request, timeout=min(8, remaining)) as response:
        _require(response.geturl() == url and response.status == 200, 'review source changed')
        raw = response.read(MAX_BYTES+1)
        _require(len(raw) <= MAX_BYTES and time.monotonic() <= deadline, 'review fetch limit exceeded')
        return raw.decode('utf8')


def get_review(day, network=False):
    """Return the requested review date, or None. Never choose an adjacent date.

    The caller determines the preceding trading day. Network access is opt-in.
    Local cache data is projected into day, URL and public ladder fields only.
    """
    try:
        if not _day(day):
            return None
        for filename in ('review-history.json', 'review-seed.json'):
            path = SRC/filename
            if not path.is_file():
                continue
            raw = json.loads(path.read_text('utf8'))
            candidate = raw.get(day) if filename == 'review-history.json' else raw
            if candidate and candidate.get('day') == day:
                return normalize(candidate, day)
        if not network:
            return None
        deadline = time.monotonic()+16
        rows = json.loads(_read(BASE+'site-data.json', deadline))
        _require(isinstance(rows, list), 'invalid review directory')
        matches = [r for r in rows if isinstance(r, dict) and r.get('date_iso') == day]
        _require(len(matches) == 1, 'missing or ambiguous review date')
        path = matches[0].get('page_path')
        # Older directories in this publication use a Windows separator
        # and a dotted date in the exact report filename.
        if isinstance(path, str) and day.replace('-', '.') in path:
            path = path.replace('\\', '/')
        _require(isinstance(path, str) and re.fullmatch(r'pages/[^/\\?#]+\.html', path),
                 'invalid review path')
        url = BASE+'/'.join(quote(part, safe='') for part in path.split('/'))
        return parse(_read(url, deadline), day, url+'#review-ladders')
    except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError):
        return None
