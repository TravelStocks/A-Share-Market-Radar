"""Eastmoney memberships, never a claim about what caused a limit-down.

Prefer date-checked f129, then latest F10 precise memberships for the live
dashboard. Pass allow_latest=False for strictly dated data. concept_source()
returns the source used per code. The optional local seed is date-specific.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
import gzip
from http.client import HTTPException
import json
from pathlib import Path
import re
from threading import Lock
from time import monotonic
from urllib.parse import urlencode
from urllib.request import Request, urlopen

_CST = timezone(timedelta(hours=8))
_CACHE = {}
_LOCK = Lock()
_ENDPOINT = "https://push2.eastmoney.com/api/qt/stock/get"
_F10 = "https://datacenter-web.eastmoney.com/api/data/v1/get"
_HEADERS = {"User-Agent": "Mozilla/5.0", "Referer": "https://quote.eastmoney.com/"}
_ERRORS = (HTTPException, OSError, TypeError, ValueError, KeyError, OverflowError, AttributeError, EOFError)
_DATED = "东方财富 · 同日概念"
_LATEST = "东方财富 F10 · 最新所属"


def _seed():
    try:
        data = json.loads(Path(__file__).with_name("concepts_seed.json").read_text(encoding="utf-8"))
        return data["day"], {code: tuple(v) for code, v in data["concepts"].items()
                             if isinstance(v, list) and v and all(isinstance(s, str) for s in v)}
    except _ERRORS:
        return None, {}


_SEED_DAY, _SEED = _seed()


def _load(url):
    with urlopen(Request(url, headers=_HEADERS), timeout=3) as response:
        raw = response.read(1024 * 1024)
    return json.loads(gzip.decompress(raw) if raw.startswith(b"\x1f\x8b") else raw)


def _read(code, day):
    market = 1 if code.startswith("6") else 0
    url = f"{_ENDPOINT}?fltt=2&secid={market}.{code}&fields=f57,f58,f86,f127,f128,f129"
    try:
        data = _load(url)
        row = data.get("data") or {}
        if data.get("rc") != 0 or row.get("f57") != code:
            return ()
        if datetime.fromtimestamp(int(row["f86"]), _CST).date().isoformat() != day:
            return ()
        labels = row.get("f129")
        if not isinstance(labels, str):
            return ()
        return tuple(dict.fromkeys(label.strip() for label in re.split("[,，]", labels)
                                   if label.strip() not in ("", "-", "--")))
    except _ERRORS:
        return ()


def _latest(codes):
    # No historical selection is available for this F10 report. IS_PRECISE
    # avoids exchange membership, listing status and valuation tags.
    params = {
        "reportName": "RPT_F10_CORETHEME_BOARDTYPE",
        "columns": "SECURITY_CODE,BOARD_NAME,BOARD_RANK,BOARD_TYPE,IS_PRECISE",
        "filter": '(SECURITY_CODE in ("' + '","'.join(codes) + '"))(IS_PRECISE="1")',
        "pageSize": 500, "sortColumns": "BOARD_RANK", "sortTypes": "-1",
    }
    result = {c: [] for c in codes}
    for page in range(1, 10):
        params["pageNumber"] = page
        data = _load(_F10 + "?" + urlencode(params))
        if not data.get("success") or not data.get("result"):
            return {}
        for row in data["result"]["data"]:
            code = row["SECURITY_CODE"]
            name = row["BOARD_NAME"]
            if (code in result and str(row["IS_PRECISE"]) == "1"
                    and not row.get("BOARD_TYPE") and isinstance(name, str) and name):
                result[code].append(name)
        if page >= int(data["result"]["pages"]):
            return {k: tuple(dict.fromkeys(v)) for k, v in result.items() if v}
    return {}


def concept_source(code, day):
    """Source of the last fetch for one security, or None on missing data."""
    if day == _SEED_DAY and code in _SEED:
        return _DATED
    with _LOCK:
        return _CACHE.get((day, code), (0, (), None))[2]


def fetch_concepts(codes, day, *, allow_latest=True):
    """Map six-digit codes to labels, omitting unknown memberships."""
    wanted = date.fromisoformat(day)
    if wanted.isoformat() != day:
        raise ValueError("day must be YYYY-MM-DD")
    codes = list(dict.fromkeys(c for c in codes if isinstance(c, str)
                               and re.fullmatch(r"[0-9]{6}", c)))
    can_use_f10 = allow_latest and 0 <= (datetime.now(_CST).date() - wanted).days <= 1
    with _LOCK:
        now = monotonic()
        for key in [k for k in _CACHE if _CACHE[k][0] <= now]:
            del _CACHE[key]
        cached = {c: _CACHE[(day, c)] for c in codes if (day, c) in _CACHE}
    if day == _SEED_DAY:
        cached.update({c: (None, _SEED[c], _DATED) for c in codes if c in _SEED})

    pending = [code for code in codes if code not in cached]
    if pending:
        with ThreadPoolExecutor(max_workers=4) as pool:
            dated = dict(zip(pending, pool.map(lambda c: _read(c, day), pending)))
        missing = [code for code in pending if not dated[code]]
        latest = {}
        if can_use_f10:
            for i in range(0, len(missing), 12):
                try:
                    latest.update(_latest(missing[i:i+12]))
                except _ERRORS:
                    continue
        with _LOCK:
            for code in pending:
                labels = dated[code] or latest.get(code, ())
                src = _DATED if dated[code] else _LATEST if labels else None
                ttl = 86400 if dated[code] else 1800 if labels else 120
                cached[code] = _CACHE[(day, code)] = (monotonic() + ttl, labels, src)
    return {code: list(cached[code][1]) for code in codes
            if cached[code][1] and (can_use_f10 or cached[code][2] == _DATED)}
