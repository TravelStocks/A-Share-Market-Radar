"""用同日连续竞价盘口确认开板后重现的涨停买单。金额为盘口估算值，时间为报价时刻。"""
import datetime as dt
import logging
import math
import re
import time

from quotes import fetch_quotes


_CN = dt.timezone(dt.timedelta(hours=8))
_MAX_AGE = 30


def _local(t):
    return t.astimezone(_CN) if t.tzinfo else t.replace(tzinfo=_CN)


def _observed(snapshot):
    try:
        return _local(dt.datetime.fromisoformat(snapshot["updated"]))
    except (TypeError, KeyError, ValueError):
        return None


def _continuous(t):
    hm = t.strftime("%H%M%S")
    return t.weekday() < 5 and ("093000" <= hm <= "113000" or "130000" <= hm < "145700")


def _positive(x):
    return isinstance(x, (float, int)) and math.isfinite(x) and x > 0


def _confirmed(s, q, now, observed):
    if q.get("day") != now.date().isoformat() or q.get("code") != s["code"]:
        return None
    stamp = q.get("time") or ""
    if not isinstance(stamp, str) or not re.fullmatch(r"[0-9]{6}", stamp):
        return None
    try:
        tick = now.replace(hour=int(stamp[:2]), minute=int(stamp[2:4]),
                           second=int(stamp[4:]), microsecond=0)
    except ValueError:
        return None
    if not _continuous(tick) or not 0 <= (now - tick).total_seconds() <= _MAX_AGE:
        return None
    up, qty = q.get("up"), q.get("bid_qty")
    if not _positive(up) or not _positive(qty) or up != q.get("bid1") or up != q.get("price"):
        return None
    if s.get("limit") not in (None, up) or q.get("ask1") or q.get("ask_qty"):
        return None

    at = tick.strftime("%H:%M:%S")
    if s.get("first") and at < s["first"]:
        return None
    if s.get("last") and at < s["last"]:
        return None
    # 股池尚未确认回封时，仅用严格晚于实见开板快照的盘口，防止倒序。
    confirmed = s["kind"] == "up" and _positive(s.get("count")) and s.get("last")
    if not confirmed and (not observed or tick <= observed):
        return None
    return round(up * qty, 2), at


def enrich_reseal(snapshot, previous, now):
    """就地写入 rebid（元）和 bidTime（北京时间），无实时证据时两者均为空。"""
    snapshot["bidFeed"]="off"
    stocks = snapshot.get("stocks", [])
    for s in stocks:
        if s["kind"] in ("up", "broken"):
            s.update(rebid=None, bidTime=None)
    now = _local(now)
    day = now.date().isoformat()
    if (snapshot.get("day") != day or not _continuous(now) or snapshot.get("stale")
            or snapshot.get("active") is False or snapshot.get("status") == "已收盘"):
        return
    current = _observed(snapshot)
    if current and not 0 <= (now - current).total_seconds() <= _MAX_AGE:
        return
    previous = previous or {}
    prior = _observed(previous)
    broken = {}
    if (prior and prior.date() == now.date() and previous.get("day") == day
            and prior < (current or now) and not previous.get("stale")):
        broken = {s["code"]: s for s in previous.get("stocks", []) if s["kind"] == "broken"}
    candidates = {}
    for s in stocks:
        c = s["code"]
        earlier = broken.get(c)
        if s["kind"] == "broken":
            observed = prior if earlier and earlier.get("count") == s.get("count") else current
        elif s["kind"] == "up" and (_positive(s.get("count")) or earlier):
            observed = prior if earlier else None
        else:
            continue
        candidates[c] = s, observed
    snapshot["bidFeed"]="ok" if not candidates else "missing"
    if not candidates:
        return
    start = time.monotonic()
    try:
        quotes = fetch_quotes(list(candidates), day)
    except Exception as exc:
        logging.warning("回封盘口暂缺：%s", exc)
        return
    now += dt.timedelta(seconds=time.monotonic() - start)
    if now.date().isoformat() != day or not _continuous(now):
        return
    def timely(q):
        try:
            t=dt.datetime.strptime(day+q["time"],"%Y-%m-%d%H%M%S").replace(tzinfo=_CN)
            return q["day"]==day and _continuous(t) and 0<=(now-t).total_seconds()<=_MAX_AGE
        except (KeyError,TypeError,ValueError):return False
    if len(quotes)==len(candidates) and all(timely(q) for q in quotes.values()):
        snapshot["bidFeed"]="ok"
    for code, (s, observed) in candidates.items():
        hit = _confirmed(s, quotes.get(code, {}), now, observed)
        if hit:
            s["rebid"], s["bidTime"] = hit
