#!/bin/bash
# One-command refresh of the Global Talent Matcher listings. No AI involved.
# 1) collect every listing id, 2) fetch and parse each listing page, 3) check, 4) copy into app/.
# Writes a one-line result to data/refresh_status.txt (read that; the full log is data/refresh.log).
# Exit 0 only when app/listings.json was replaced with a complete, checked snapshot.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
STAMP="$(date -u +%Y%m%d-%H%M)"
WORK="data/run-$STAMP"
mkdir -p "$WORK"
LOG="data/refresh.log"
status() { echo "$(date -u +%FT%TZ) $1" | tee data/refresh_status.txt; }

{
  echo "== refresh $STAMP"
  node tools/collect_ids.mjs "$WORK/ids.txt"; rc=$?
  if [ $rc -ne 0 ]; then status "FAIL collect_ids exit $rc"; exit 1; fi
  /usr/bin/python3 -I tools/fetch_listings.py "$WORK/ids.txt" "$WORK/listings.json" "$WORK/raw"; rc=$?
  if [ $rc -ne 0 ]; then status "FAIL fetch exit $rc"; exit 1; fi
  CHECK=$(/usr/bin/python3 -I - "$WORK/listings.json" app/listings.json <<'EOF'
import json, sys
new = json.load(open(sys.argv[1]))
m, n = new["meta"], len(new["listings"])
try:
    old = len(json.load(open(sys.argv[2]))["listings"])
except Exception:
    old = 0
ok = n > 0 and m["fetched"] == m["ids_listed"] - len(m["failed"]) and len(m["failed"]) <= max(5, m["ids_listed"] // 50)
# Guard against a broken run that suddenly finds far fewer listings than last time.
if old and n < old * 0.5:
    ok = False
print(("OK" if ok else "BAD"), f"listed={m['ids_listed']} fetched={n} failed={len(m['failed'])} previous={old}")
EOF
)
  echo "$CHECK"
  case "$CHECK" in
    OK*) CHANGES=$(/usr/bin/python3 -I tools/diff_snapshots.py app/listings.json "$WORK/listings.json" data/daily_changes.csv)
         CHECK="$CHECK $CHANGES"
         cp "$WORK/listings.json" app/listings.json
         rm -rf "$WORK/raw"
         node tools/build_ship.mjs || echo "WARN ship build failed (app/ is still updated)"
         ls -dt data/run-* 2>/dev/null | tail -n +5 | xargs rm -rf
         status "OK $CHECK" ;;
    *)   status "FAIL check: $CHECK"; exit 1 ;;
  esac
} >> "$LOG" 2>&1
