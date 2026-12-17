"""腾讯财经近五个交易日的 A 股分钟价。仅返回与请求日期吻合的日盘数据。"""

import json
import math
import re
from datetime import date
from http.client import HTTPException
from urllib.request import Request, urlopen


def _positive(value):
    try:
        value = float(value)
        return value if math.isfinite(value) and value > 0 else None
    except (TypeError, ValueError):
        return None


def _parse(payload, symbol, day):
    data = payload["data"][symbol]
    key = day.replace("-", "")
    days = data["data"]
    if isinstance(days, dict):
        days = [days]
    session = next((s for s in days if str(s.get("date")) == key), None)
    if not session:
        raise LookupError(f"腾讯财经近五个交易日中没有 {symbol[2:]} 在 {day} 的分时数据")

    # qt is a current quote even when reading an earlier session.
    qt = data.get("qt", {}).get(symbol, [])
    current = len(qt) > 30 and qt[2] == symbol[2:] and str(qt[30])[:8] == key
    prev = _positive(session.get("prec")) or (_positive(qt[4]) if current else None)
    if prev is None:
        raise RuntimeError(f"{symbol[2:]} 在 {day} 的昨收价缺失")

    points = {}
    for row in session["data"]:
        fields = row.split()
        if len(fields) < 2:
            continue
        time, price = fields[0], _positive(fields[1])
        if not price or not re.fullmatch(r"[0-9]{2}[0-5][0-9]", time):
            continue
        # Some equities have a separate fixed-price session until 15:30.
        if "0930" <= time <= "1130" or "1300" <= time <= "1500":
            points[time[:2] + ":" + time[2:]] = price
    if not points:
        raise RuntimeError(f"{symbol[2:]} 在 {day} 暂无有效日盘分时")
    return {
        "day": day, "code": symbol[2:], "prev": prev, "source": "腾讯财经",
        "points": [[t, points[t]] for t in sorted(points)],
        "limitUp": _positive(qt[47]) if current and len(qt) > 47 else None,
        "limitDown": _positive(qt[48]) if current and len(qt) > 48 else None,
    }


def fetch_minutes(code, day):
    """Return [[HH:MM, yuan], ...] and that session's own previous close."""
    if not isinstance(code, str) or not re.fullmatch(r"(?:[03468][0-9]|92)[0-9]{4}", code):
        raise ValueError("请传入六位 A 股代码")
    if not isinstance(day, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
        raise ValueError("交易日格式应为 YYYY-MM-DD")
    date.fromisoformat(day)
    market = "sh" if code.startswith("6") else "sz" if code[0] in "03" else "bj"
    symbol = market + code
    for api in ("day", "minute"):
        url = f"https://web.ifzq.gtimg.cn/appstock/app/{api}/query?code={symbol}"
        try:
            with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=4) as resp:
                return _parse(json.load(resp), symbol, day)
        except (OSError, HTTPException, KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
            if api == "minute":
                raise RuntimeError("腾讯财经分时服务暂时不可用") from exc
