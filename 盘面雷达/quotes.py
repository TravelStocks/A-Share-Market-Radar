"""腾讯 A 股盘口快照。仅采用同交易日数据，市值为元，报价为元/股，委托数量为股。

原始委托数量以手计，不足一手的余量可能被舍入，计算封单金额时优先使用
交易日一致的股池封单资金。盘口缺失和停牌价均不转换为假行情。
"""
import datetime
import math
import re
from urllib.request import Request, urlopen


def _symbol(code):
    if not re.fullmatch(r"[0-9]{6}", code):
        raise ValueError(f"股票代码必须为六位数字，收到 {code!r}")
    if code.startswith(("4", "8", "92")):
        return "bj" + code
    return ("sh" if code.startswith("6") else "sz") + code


def _parse(payload, symbols, day):
    quotes = {}
    wanted_date = day.replace("-", "")
    for symbol, raw in re.findall(r'v_([a-z]{2}[0-9]{6})="([^"]*)"', payload):
        data = raw.split("~")
        if symbol not in symbols or len(data) < 49 or symbol[2:] != data[2]:
            continue
        if data[30][:8] != wanted_date:
            continue

        def get(index, scale=None):
            try:
                val = float(data[index])
            except ValueError:
                return None
            if not math.isfinite(val) or val < 0 or (val == 0 and scale != 100):
                return None
            return round(val * scale) if scale else val

        code = data[2]
        quotes[code] = {
            "day": day, "time": data[30][8:14] if len(data[30]) == 14 else None, "code": code, "price": get(3), "prev": get(4),
            "cap": get(45, 100_000_000), "float_cap": get(44, 100_000_000),
            "up": get(47), "down": get(48),
            "bid1": get(9), "ask1": get(19),
            "bid_qty": get(10, 100), "ask_qty": get(20, 100),
            "source": "腾讯行情",
        }
    return quotes


def fetch_quotes(codes, day):
    """查询股票列表的当前盘口，跳过交易日期不符或未返回的证券，网络错误抛给调用方。"""
    day = datetime.date.fromisoformat(day).isoformat()
    symbols = list(dict.fromkeys(_symbol(code) for code in codes))
    out = {}
    for i in range(0, len(symbols), 100):
        batch = symbols[i:i+100]
        req = Request("https://qt.gtimg.cn/q=" + ",".join(batch),
                      headers={"User-Agent": "Mozilla/5.0", "Referer": "https://gu.qq.com/"})
        with urlopen(req, timeout=5) as response:
            text = response.read().decode("gbk", errors="replace")
        out.update(_parse(text, set(batch), day))
    return out
