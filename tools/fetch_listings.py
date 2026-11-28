#!/usr/bin/env python3
"""Fetch AIESEC Global Talent listing pages and extract one compact record per listing.

Usage: python3 -I fetch_listings.py IDS_FILE OUT_JSON [CACHE_DIR]
IDS_FILE: one numeric opportunity id per line (collected from aiesec.org/search?programmes=8).
Reads only the public listing pages (robots.txt allows all). Polite: 4 workers, small delay.
"""
import concurrent.futures as cf
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.request

UA = "Mozilla/5.0 (AIESEC listing matcher demo)"
BASE = "https://aiesec.org/opportunity/global-talent/"
PUSH = re.compile(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)</script>', re.S)
DEC = json.JSONDecoder()


def get(oid, cache):
    path = os.path.join(cache, f"{oid}.html") if cache else None
    if path and os.path.exists(path) and os.path.getsize(path) > 1000:
        return open(path, encoding="utf-8").read()
    for attempt in range(3):
        try:
            req = urllib.request.Request(BASE + oid, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                body = r.read().decode("utf-8", "replace")
            if path:
                open(path, "w", encoding="utf-8").write(body)
            time.sleep(0.3)
            return body
        except Exception:
            time.sleep(2 * (attempt + 1))
    return None


def rsc_text(page):
    parts = []
    for m in PUSH.finditer(page):
        try:
            parts.append(json.loads('"' + m.group(1) + '"'))
        except Exception:
            pass
    return "".join(parts)


def resolver(all_text):
    raw = all_text.encode("utf-8")

    def resolve(v):
        if not (isinstance(v, str) and re.fullmatch(r"\$[0-9a-f]+", v)):
            return v
        ref = v[1:].encode()
        m = re.search(rb"(?:^|\n)" + re.escape(ref) + rb":T([0-9a-f]+),", raw)
        if m:
            n = int(m.group(1), 16)
            return raw[m.end():m.end() + n].decode("utf-8", "replace")
        m = re.search(rb"(?:^|\n)" + re.escape(ref) + rb":([\[{])", raw)
        if m:
            s = raw[m.start(1):].decode("utf-8", "replace")
            try:
                return DEC.raw_decode(s)[0]
            except Exception:
                return None
        return None

    return resolve


def find_opp(all_text):
    anchor = all_text.find('"eligibilityData"')
    if anchor < 0:
        return None
    pos = anchor
    for _ in range(3000):
        pos = all_text.rfind("{", 0, pos)
        if pos < 0:
            return None
        try:
            obj, end = DEC.raw_decode(all_text, pos)
        except Exception:
            continue
        if pos + end > anchor if False else True:
            if isinstance(obj, dict) and "eligibilityData" in obj and "title" in obj:
                return obj
    return None


COUNTRY_ALIASES = {
    "brasil": "Brazil", "panamá": "Panama", "românia": "Romania", "romania": "Romania", "tunisie": "Tunisia",
    "bizerte": "Tunisia", "turkey": "Türkiye", "türkiye": "Türkiye", "việt nam": "Vietnam", "viet nam": "Vietnam",
    "ελλάδα": "Greece", "uk": "United Kingdom", "united kingdom": "United Kingdom", "españa": "Spain",
    "deutschland": "Germany", "italia": "Italy", "méxico": "Mexico", "perú": "Peru", "日本": "Japan",
    "polska": "Poland", "česko": "Czechia", "magyarország": "Hungary", "srbija": "Serbia", "egypt": "Egypt",
    "taiwan": "Taiwan", "india": "India", "sri lanka": "Sri Lanka", "pakistan": "Pakistan",
}


def country_of(location):
    """Clean country name from AIESEC's free-text location (last part, aliases, then any known name inside)."""
    loc = (location or "").strip()
    if not loc:
        return "Not stated"
    last = re.split(r"[,、]", loc)[-1].strip()
    key = re.sub(r"\s*\d+$", "", last).strip().lower()
    if key in COUNTRY_ALIASES:
        return COUNTRY_ALIASES[key]
    low = loc.lower()
    for alias, name in COUNTRY_ALIASES.items():
        if alias in low:
            return name
    return last or "Not stated"


def strip_html(s):
    if not isinstance(s, str):
        return ""
    s = re.sub(r"<\s*(br|/p|/li|/h\d)\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"<li[^>]*>", "- ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t]+", " ", s)
    return re.sub(r"\n\s*\n+", "\n", s).strip()


def names(lst, resolve):
    lst = resolve(lst)
    out = []
    for x in lst or []:
        if isinstance(x, dict):
            n = x.get("constant_name") or x.get("name")
            if n:
                out.append({"name": n.strip(), "req": (x.get("option") == "required")})
    return out


def record(oid, page):
    all_text = rsc_text(page)
    o = find_opp(all_text)
    if not o:
        return None
    R = resolver(all_text)
    ds = R(o.get("detailsSummary")) or {}
    el = R(o.get("eligibilityData")) or {}
    role = R(o.get("role")) or {}
    ri = R(role.get("roleInfo")) or {}
    spec = R(ds.get("specificsInfo")) or {}
    comp = R(o.get("company")) or {}
    slots_obj = R(o.get("availableSlots")) or {}
    slots = []
    for s in R(slots_obj.get("availableSlots")) or []:
        if isinstance(s, dict):
            slots.append({k: s.get(k) for k in ("applications_close_date", "start_date", "end_date", "available_openings", "status")})
    lp = R(ri.get("learning_points"))
    lpl = [strip_html(R(x)) for x in (R(ri.get("learning_points_list")) or [])]
    proc = R(o.get("processInfo")) or {}
    steps = [p.get("title", "").strip() for p in (R(proc.get("processSteps")) or []) if isinstance(p, dict)]
    logi = R(o.get("logisticsInfo")) or {}
    cur = R(spec.get("salary_currency")) or {}
    loc = o.get("location") or ds.get("location") or ""
    text_blob = " ".join([strip_html(R(role.get("description"))), strip_html(lp), " ".join(lpl)])
    return {
        "id": oid,
        "url": BASE + oid,
        "title": (o.get("title") or "").strip(),
        "company": (comp.get("name") or ds.get("companyName") or "").strip(),
        "location": loc,
        "country": country_of(loc),
        "type": o.get("opportunityType"),
        "salary": spec.get("salary"),
        "currency": cur.get("alphabetic_code"),
        "period": spec.get("salary_periodicity"),
        "languages": names(ds.get("languages") or el.get("languages"), R),
        "backgrounds": names(ds.get("backgrounds") or el.get("backgrounds"), R),
        "skills": names(el.get("skills"), R),
        "studyLevels": [x.get("name") for x in (R(el.get("studyLevels")) or []) if isinstance(x, dict)],
        "nationalities": [x.get("constant_name") or x.get("name") for x in (R(el.get("nationalities")) or []) if isinstance(x, dict)],
        "slots": slots,
        "steps": steps,
        "covered": sorted(k.replace("_covered", "") for k, v in logi.items() if k.endswith("_covered") and v not in (None, "not_covered")),
        "description": text_blob[:2500],
    }


def main():
    ids_file, out = sys.argv[1], sys.argv[2]
    cache = sys.argv[3] if len(sys.argv) > 3 else None
    if cache:
        os.makedirs(cache, exist_ok=True)
    ids = [l.strip() for l in open(ids_file) if l.strip().isdigit()]
    recs, failed = [], []

    def work(oid):
        page = get(oid, cache)
        if not page:
            return oid, None
        try:
            return oid, record(oid, page)
        except Exception:
            return oid, None

    with cf.ThreadPoolExecutor(4) as ex:
        for oid, rec in ex.map(work, ids):
            (recs.append(rec) if rec else failed.append(oid))
    recs.sort(key=lambda r: int(r["id"]))
    meta = {
        "source": "https://aiesec.org/search?programmes=8 (AIESEC Global Talent)",
        "fetched_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "ids_listed": len(ids),
        "fetched": len(recs),
        "failed": failed,
    }
    json.dump({"meta": meta, "listings": recs}, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(json.dumps(meta)[:500])


if __name__ == "__main__":
    main()
