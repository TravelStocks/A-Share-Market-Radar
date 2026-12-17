"""对比任意两个短线侠题材。无日期的补充分时只能在同批校验通过后使用。"""
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from market import clock, concept_key, dx, get_more, num, safe, series


_TIMES = tuple(f"{m // 60:02}{m % 60:02}" for m in
               (*range(9 * 60 + 15, 11 * 60 + 31), *range(13 * 60, 15 * 60 + 1)))
_INDEX = {t: i for i, t in enumerate(_TIMES)}
_LOCKS = {1: threading.Lock(), 2: threading.Lock()}
_CACHE = {1: {}, 2: {}}


def _matches(values, known, tolerance):
    return bool(known) and all(t in values and abs(values[t] - v) <= tolerance
                               for t, v in known.items())


def _local(row, key, field, stamp):
    values = {t: v for t, v in series(row.get(key) or {}).items()
              if t in _INDEX and (not stamp or t <= stamp)}
    latest = num(row.get(field))
    if stamp and latest is not None:
        values[stamp] = latest
    return values


def _anchors(day, stamp, mode, sectors, key, field, size):
    # The public checkbox response has no date. Include known complete series
    # in the same request and check every sample, including the open and close.
    anchors = {}
    for row in sectors:
        if len(row.get(key) or {}) < size:
            continue
        values = _local(row, key, field, stamp)
        if len(values) == size and any(values.values()):
            anchors[row["id"]] = values
            if len(anchors) == 3:
                break
    if anchors:
        return anchors
    # A partial snapshot may lack reference curves. Never infer a trading
    # day from the machine clock or the HTTP timestamp.
    dated = dx(f"platelive_{mode}")
    if dated.get("date") != day:
        return {}
    for code, row in dated.get("series", {}).items():
        values = series(row.get("value", {}))
        if len(values) == size and max(values) == stamp and any(values.values()):
            anchors[code] = values
    return anchors


def _extra(day, stamp, sectors, need, known, mode, key, field, size, tolerance):
    anchors = _anchors(day, stamp, mode, sectors, key, field, size)
    if not anchors:
        return {}
    raw = get_more(list(dict.fromkeys([*need, *anchors])), mode)
    curves, expected = {}, set(_TIMES[:size])
    for code, item in raw.items():
        if item.get("date", day) != day:
            continue
        values = series(item.get("value", {}))
        if values.keys() == expected:
            curves[code] = values
    if not any(_matches(curves.get(c, {}), v, tolerance) for c, v in anchors.items()):
        return {}
    # Check each target independently against its own dated points. The
    # supplemental money feed rounds to 10,000 yuan; keep exact local values.
    return {c: curves[c] for c in need if c in curves and stamp in known[c]
            and concept_key(raw[c].get("name")) == concept_key(need[c]["name"])
            and _matches(curves[c], known[c], tolerance)}


def _collect(day, stamp, sectors, selected, mode):
    key, field, tolerance = ("line", "strength", 0) if mode == 1 else ("money", "net", 10001)
    size = _INDEX.get(stamp, -1) + 1
    result = {c: _local(row, key, field, stamp) for c, row in selected.items()}
    if all(len(v) >= size for v in result.values()):
        return result

    # One in-flight batch per metric, including concurrent browser tabs.
    with _LOCKS[mode]:
        cache = _CACHE[mode]
        now = time.monotonic()
        need = {}
        for c, values in result.items():
            if len(values) >= size:
                continue
            expires, cached = cache.get((day, c), (0, {}))
            if cached and max(cached) <= stamp:
                overlap = {t: v for t, v in values.items() if t in cached}
                if not overlap or _matches(cached, overlap, tolerance):
                    result[c] = {**cached, **values}
            if len(result[c]) < size and now >= expires:
                need[c] = selected[c]
        if need:
            more = safe(_extra, day, stamp, sectors, need, result, mode, key, field, size, tolerance) or {}
            for c in need:
                if c in more:
                    result[c] = {**more[c], **result[c]}
                cache[day, c] = (time.monotonic() + 25, result[c].copy())
            while len(cache) > 256:
                cache.pop(next(iter(cache)))
    return result


def get_comparison(snapshot, codes):
    """Return the requested pair in caller order, with unfilled gaps when unavailable."""
    sectors = snapshot.get("sectors", [])
    rows = {r["id"]: r for r in sectors}
    if (not isinstance(codes, (list, tuple)) or len(codes) != 2 or codes[0] == codes[1]
            or not all(isinstance(c, str) and c in rows for c in codes)):
        raise ValueError("请选择两个不同且在当前行情中的板块")
    day, stamp = snapshot.get("day", ""), snapshot.get("stamp", "")
    if date.fromisoformat(day) > clock().date() or (stamp and stamp not in _INDEX):
        raise ValueError("板块行情日期或时刻异常，请刷新")
    selected = {c: rows[c] for c in codes}
    with ThreadPoolExecutor(2) as pool:
        line, money = pool.map(lambda m: _collect(day, stamp, sectors, selected, m), (1, 2))
    return [dict(id=c, name=rows[c]["name"], line=line[c], money=money[c]) for c in codes]
