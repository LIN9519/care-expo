#!/usr/bin/env python3
"""每日自動更新展覽資料。

由 GitHub Actions 每天執行一次（見 .github/workflows/update.yml），不需人工介入：

1. 逐一連到每個展覽的官方網站，擷取網頁中的日期，
   和資料庫中的展期比對：
     - 官網日期與資料相符  → 標記為「官方確認」
     - 官網出現不同日期    → 標記「官網日期有變動」並保留偵測到的日期供核對
     - 日期待公布的展覽，若官網只出現一組未來展期 → 自動填入並標記「自動擷取」
2. 每年舉辦的展覽結束後，自動建立「下一屆（日期待公布）」項目，
   之後每天檢查官網，公布後自動填入日期。
3. 結束超過 120 天的展覽移到 data/archive.json。
4. 從 Google 新聞 RSS 抓取輔具／長照／遠距醫療／智慧醫療展覽的最新新聞，寫入 data/news.json。

只使用 Python 標準函式庫，方便在任何環境執行。
"""
from __future__ import annotations

import datetime as dt
import html
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
EVENTS_FILE = DATA / "events.json"
ARCHIVE_FILE = DATA / "archive.json"
NEWS_FILE = DATA / "news.json"
LOG_FILE = DATA / "update-log.json"

TZ = dt.timezone(dt.timedelta(hours=8))  # 台灣時間
UA = "Mozilla/5.0 (compatible; ExpoBoardBot/1.0; +https://github.com/)"
ARCHIVE_AFTER_DAYS = 120

MONTHS = {
    m.lower(): i
    for i, names in enumerate(
        [
            ("january", "jan", "januar", "janeiro", "enero"),
            ("february", "feb", "februar", "fevereiro", "febrero"),
            ("march", "mar", "märz", "marz", "março", "marzo"),
            ("april", "apr", "abril"),
            ("may", "mai", "maio", "mayo"),
            ("june", "jun", "juni", "junho", "junio"),
            ("july", "jul", "juli", "julho", "julio"),
            ("august", "aug", "agosto"),
            ("september", "sep", "sept", "setembro", "septiembre"),
            ("october", "oct", "oktober", "okt", "outubro", "octubre"),
            ("november", "nov", "novembro", "noviembre"),
            ("december", "dec", "dezember", "dez", "dezembro", "diciembre"),
        ],
        start=1,
    )
    for m in names
}
MON = "(" + "|".join(sorted(map(re.escape, MONTHS), key=len, reverse=True)) + r")\.?"
DASH = r"\s*(?:-|–|—|~|～|〜|至|to|bis|a|al|through|until)\s*"
WD = r"(?:\s*[\(（][^)）]{1,4}[\)）])?"  # 選擇性的星期，如 (四)、（Thu）


def _d(y, m, d):
    try:
        return dt.date(int(y), int(m), int(d))
    except ValueError:
        return None


def extract_ranges(text: str) -> list[tuple[str, str]]:
    """從網頁文字中擷取所有展期（起日, 迄日），回傳 ISO 字串。"""
    found: list[tuple[dt.date, dt.date]] = []
    t = html.unescape(text)
    t = re.sub(r"\s+", " ", t)

    # 2027/5/13(四) - 5/16(日)、2026.12.03 - 12.06、2027-04-07 ~ 2027-04-10
    for m in re.finditer(
        r"(20\d\d)\s*[./\-年]\s*(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?" + WD + DASH
        + r"(?:(20\d\d)\s*[./\-年]\s*)?(?:(\d{1,2})\s*[./\-月]\s*)?(\d{1,2})\s*日?",
        t,
    ):
        y1, m1, d1, y2, m2, d2 = m.groups()
        a = _d(y1, m1, d1)
        b = _d(y2 or y1, m2 or m1, d2)
        found.append((a, b))

    # 16 to 19 November 2026 / 15.–18. September 2027
    for m in re.finditer(r"\b(\d{1,2})\.?" + DASH + r"(\d{1,2})\.?\s+" + MON + r",?\s+(20\d\d)", t, re.I):
        d1, d2, mon, y = m.groups()
        mo = MONTHS[mon.lower()]
        found.append((_d(y, mo, d1), _d(y, mo, d2)))

    # 30 March – 2 April 2027
    for m in re.finditer(r"\b(\d{1,2})\.?\s+" + MON + DASH + r"(\d{1,2})\.?\s+" + MON + r",?\s+(20\d\d)", t, re.I):
        d1, mon1, d2, mon2, y = m.groups()
        found.append((_d(y, MONTHS[mon1.lower()], d1), _d(y, MONTHS[mon2.lower()], d2)))

    # April 5-8, 2027 / April 5–8 2027
    for m in re.finditer(r"\b" + MON + r"\s+(\d{1,2})(?:st|nd|rd|th)?" + DASH + r"(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)", t, re.I):
        mon, d1, d2, y = m.groups()
        mo = MONTHS[mon.lower()]
        found.append((_d(y, mo, d1), _d(y, mo, d2)))

    # March 30 – April 2, 2027
    for m in re.finditer(r"\b" + MON + r"\s+(\d{1,2})" + DASH + MON + r"\s+(\d{1,2}),?\s+(20\d\d)", t, re.I):
        mon1, d1, mon2, d2, y = m.groups()
        found.append((_d(y, MONTHS[mon1.lower()], d1), _d(y, MONTHS[mon2.lower()], d2)))

    # 15.09.-18.09.2027 / 15.–18.09.2027
    for m in re.finditer(r"\b(\d{1,2})\.(?:(\d{1,2})\.)?" + DASH + r"(\d{1,2})\.(\d{1,2})\.(20\d\d)", t):
        d1, m1, d2, m2, y = m.groups()
        found.append((_d(y, m1 or m2, d1), _d(y, m2, d2)))

    # 中文：12月3日至6日（年份取自前文最近出現的年份）
    for m in re.finditer(r"(\d{1,2})月(\d{1,2})日" + WD + DASH + r"(?:(\d{1,2})月)?(\d{1,2})日", t):
        before = t[max(0, m.start() - 40): m.start()]
        ys = re.findall(r"(20\d\d)\s*年?", before)
        if not ys:
            continue
        m1, d1, m2, d2 = m.groups()
        found.append((_d(ys[-1], m1, d1), _d(ys[-1], m2 or m1, d2)))

    out, seen = [], set()
    for a, b in found:
        if not a or not b or b < a or (b - a).days > 14:
            continue
        key = (a.isoformat(), b.isoformat())
        if key not in seen:
            seen.add(key)
            out.append(key)
    return out


def fetch(url: str, timeout: int = 25) -> tuple[int, str]:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "zh-TW,en;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read(3_000_000)
            charset = r.headers.get_content_charset() or "utf-8"
            return r.status, raw.decode(charset, errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception as e:  # 連線失敗、逾時等
        print(f"  ! {url}: {e}", file=sys.stderr)
        return 0, ""


def strip_tags(s: str) -> str:
    s = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", s)
    return re.sub(r"<[^>]+>", " ", s)


def check_event(ev: dict, today: dt.date, fetcher=fetch) -> dict:
    """連到官網比對日期，回傳檢查紀錄並視情況更新 ev。"""
    urls = [ev["url"]] + [u for u in ev.get("sources", []) if urllib.parse.urlparse(u).netloc == urllib.parse.urlparse(ev["url"]).netloc]
    status, ranges = 0, []
    for u in dict.fromkeys(urls):
        st, body = fetcher(u)
        status = status or st
        if body:
            ranges += [r for r in extract_ranges(strip_tags(body)) if r not in ranges]
    rec = {"checked_at": dt.datetime.now(TZ).isoformat(timespec="minutes"), "http_status": status, "detected": ranges[:8]}

    if ev.get("start"):
        if (ev["start"], ev["end"]) in ranges:
            rec["result"] = "match"
            if ev.get("verification") in ("tbc", "auto", "changed"):
                ev["verification"] = "official"
        else:
            # 同年度、起日接近但不一致 → 可能改期
            year = ev["start"][:4]
            near = [r for r in ranges if r[0][:4] == year and abs((dt.date.fromisoformat(r[0]) - dt.date.fromisoformat(ev["start"])).days) <= 60]
            if near:
                rec["result"] = "mismatch"
                ev["verification"] = "changed"
                ev["detected_dates"] = near[0]
            else:
                rec["result"] = "not_found"
    else:
        horizon = today + dt.timedelta(days=550)
        future = [r for r in ranges if today <= dt.date.fromisoformat(r[0]) <= horizon]
        if len(future) == 1:
            ev["start"], ev["end"] = future[0]
            ev["verification"] = "auto"
            rec["result"] = "auto_filled"
        else:
            rec["result"] = "pending" if not future else "ambiguous"
    ev["check"] = rec
    return rec


def roll_series(events: list[dict], today: dt.date) -> list[dict]:
    """年度展覽結束後，若尚無下一屆資料，建立「日期待公布」的下一屆。"""
    added = []
    by_series: dict[str, list[dict]] = {}
    for e in events:
        if e.get("series"):
            by_series.setdefault(e["series"], []).append(e)
    for series, items in by_series.items():
        if any(not e.get("end") or dt.date.fromisoformat(e["end"]) >= today for e in items):
            continue  # 仍有未結束或待公布的屆次
        last = max(items, key=lambda e: e["end"])
        nxt_year = int(last["end"][:4]) + 1
        new = {k: v for k, v in last.items() if k not in ("check", "detected_dates", "hours")}
        new.update(
            id=re.sub(r"20\d\d", str(nxt_year), last["id"]) if re.search(r"20\d\d", last["id"]) else f"{last['id']}-{nxt_year}",
            name=re.sub(r"20\d\d", str(nxt_year), last["name"]),
            name_en=re.sub(r"20\d\d", str(nxt_year), last.get("name_en", "")),
            start=None, end=None, verification="tba", hours="",
            notes=f"下一屆日期主辦單位尚未公布；上一屆為 {last['start']} 至 {last['end']}。系統每日檢查官網，公布後自動更新。",
        )
        if not any(e["id"] == new["id"] for e in events):
            added.append(new)
    events.extend(added)
    return added


NEWS_QUERIES = {
    "at": "輔具 展",
    "ltc": "長照 展覽",
    "telehealth": "遠距醫療 展",
    "smart": "智慧醫療 展",
}


def fetch_news(fetcher=fetch, limit_per_cat: int = 8) -> list[dict]:
    items, seen = [], set()
    for cat, q in NEWS_QUERIES.items():
        url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
            {"q": f"{q} when:60d", "hl": "zh-TW", "gl": "TW", "ceid": "TW:zh-Hant"}
        )
        st, body = fetcher(url)
        if not body:
            continue
        try:
            root = ET.fromstring(body)
        except ET.ParseError:
            continue
        n = 0
        for it in root.iter("item"):
            title = (it.findtext("title") or "").strip()
            if not re.search(r"展|博覽會|Expo|EXPO", title):
                continue
            key = re.sub(r"\s+-\s+[^-]+$", "", title)
            if key in seen:
                continue
            seen.add(key)
            pub = it.findtext("pubDate") or ""
            try:
                date = dt.datetime.strptime(pub, "%a, %d %b %Y %H:%M:%S %Z").date().isoformat()
            except ValueError:
                date = ""
            items.append({
                "title": key,
                "source": (it.findtext("source") or "").strip(),
                "link": it.findtext("link"),
                "date": date,
                "category": cat,
            })
            n += 1
            if n >= limit_per_cat:
                break
    items.sort(key=lambda x: x["date"], reverse=True)
    return items


def main(today: dt.date | None = None) -> int:
    today = today or dt.datetime.now(TZ).date()
    db = json.loads(EVENTS_FILE.read_text("utf-8"))
    events = db["events"]
    log = {"run_at": dt.datetime.now(TZ).isoformat(timespec="minutes"), "changes": []}

    added = roll_series(events, today)
    for a in added:
        log["changes"].append(f"新增下一屆：{a['name']}")

    for ev in events:
        if ev.get("end") and dt.date.fromisoformat(ev["end"]) < today:
            continue  # 已結束的不再檢查
        before = (ev.get("start"), ev.get("end"), ev.get("verification"))
        print(f"檢查 {ev['id']} …")
        rec = check_event(ev, today)
        after = (ev.get("start"), ev.get("end"), ev.get("verification"))
        if before != after:
            log["changes"].append(f"{ev['name']}：{before} → {after}（{rec['result']}）")

    # 封存
    archive = json.loads(ARCHIVE_FILE.read_text("utf-8")) if ARCHIVE_FILE.exists() else {"events": []}
    keep = []
    for ev in events:
        if ev.get("end") and (today - dt.date.fromisoformat(ev["end"])).days > ARCHIVE_AFTER_DAYS:
            archive["events"].append(ev)
            log["changes"].append(f"封存：{ev['name']}")
        else:
            keep.append(ev)
    events[:] = sorted(keep, key=lambda e: (e.get("start") or "9999", e["id"]))
    db["updated_at"] = dt.datetime.now(TZ).isoformat(timespec="minutes")

    EVENTS_FILE.write_text(json.dumps(db, ensure_ascii=False, indent=2) + "\n", "utf-8")
    ARCHIVE_FILE.write_text(json.dumps(archive, ensure_ascii=False, indent=2) + "\n", "utf-8")

    news = fetch_news()
    if news:  # 抓不到時保留舊資料，不清空
        NEWS_FILE.write_text(json.dumps({"updated_at": db["updated_at"], "items": news}, ensure_ascii=False, indent=2) + "\n", "utf-8")
    log["news_count"] = len(news)
    LOG_FILE.write_text(json.dumps(log, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print("\n".join(log["changes"]) or "沒有資料變動")
    return 0


if __name__ == "__main__":
    sys.exit(main())
