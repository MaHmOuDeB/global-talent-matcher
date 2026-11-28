#!/usr/bin/env python3
"""Compare two listings snapshots and append one row to a daily change log (CSV).

Usage: python3 -I diff_snapshots.py OLD_JSON NEW_JSON LOG_CSV
Row: date_utc,total,added,removed,changed,new_ids,removed_ids
"changed" = same id, but title, pay, skills, languages or any slot (deadline, dates, openings, status) differs.
"""
import csv
import datetime as dt
import json
import os
import sys

FIELDS = ("title", "salary", "currency", "skills", "languages", "backgrounds", "slots", "studyLevels")


def load(p):
    try:
        return {r["id"]: r for r in json.load(open(p, encoding="utf-8"))["listings"]}
    except Exception:
        return {}


old, new = load(sys.argv[1]), load(sys.argv[2])
log = sys.argv[3]
added = sorted(set(new) - set(old))
removed = sorted(set(old) - set(new))
changed = [i for i in set(new) & set(old) if any(new[i].get(f) != old[i].get(f) for f in FIELDS)]
row = [dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"), len(new), len(added), len(removed),
       len(changed), " ".join(added[:200]), " ".join(removed[:200])]
first = not os.path.exists(log)
with open(log, "a", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    if first:
        w.writerow(["date_utc", "total", "added", "removed", "changed", "new_ids", "removed_ids"])
    w.writerow(row)
print(f"total={len(new)} added={len(added)} removed={len(removed)} changed={len(changed)}")
