#!/usr/bin/env python3
"""Download counts shown next to the site's download buttons (runs hourly on rn, stats-report.timer).

    python3 scripts/download-counts.py <catalog.json> <out.json>

Per catalog item: downloads = Obsidian marketplace count + zips downloaded from this site.
  market  plugins listed in community-plugin-stats.json use Obsidian's own number (what the
          marketplace shows, auto-updates included). The theme and unlisted plugins have no such
          number, so they use the GitHub release download count of theme.css / main.js.
  site    GET .../<id>-<ver>.zip with status 200 in the site's access logs, minus crawlers and
          scripts, counted once per (address, file, day). A bundle zip counts for each member.
          Example-note zips are not counted.
Logs before 2026-11-20 sit in openresty's shared log; that part is counted once into BASELINE.
A source that can't be fetched keeps its last value from <out.json>.
"""
import glob, gzip, json, os, re, sys, urllib.request
from datetime import datetime, timezone

CATALOG, OUT = sys.argv[1], sys.argv[2]
LOG = "/var/log/openresty/obsidian.access.log"
LEGACY = "/usr/local/openresty/nginx/logs/access.log"
BASELINE = "/opt/stats/downloads-baseline.json"
STATS = "https://raw.githubusercontent.com/obsidianmd/obsidian-releases/master/community-plugin-stats.json"

LINE = re.compile(r'^(\S+) \S+ \S+ \[(\d+/\w+/\d+):[^\]]*\] "GET (/downloads/[^ "?]+\.zip)[^"]*" (\d{3}) \S+ "[^"]*" "([^"]*)"')
# Crawlers, scripts, and the Tencent Cloud scanner that poses as an iOS 13 iPhone.
NOT_PEOPLE = re.compile(r"bot|spider|crawl|slurp|curl|wget|python|go-http|java/|okhttp|axios|node-fetch|headless|iPhone OS 13_2_3", re.I)

catalog = json.load(open(CATALOG))
items = catalog["items"]
ids = {i["id"] for i in items}
bundle = catalog.get("bundle", [])


def item_of(path):
    """/downloads/<id>/<ver>/<id>-<ver>.zip -> [id]; /downloads/bundle/*.zip -> bundle members."""
    parts = path.split("/")
    if len(parts) == 4 and parts[2] == "bundle":
        return bundle
    if len(parts) == 5 and parts[2] in ids and parts[4] == f"{parts[2]}-{parts[3]}.zip":
        return [parts[2]]
    return []


def site_counts(lines, since=None):
    seen, counts = set(), {}
    for line in lines:
        m = LINE.match(line)
        if not m or m.group(4) != "200" or NOT_PEOPLE.search(m.group(5)):
            continue
        ip, day, path = m.group(1), m.group(2), m.group(3)
        if since and datetime.strptime(day, "%d/%b/%Y") < since:
            continue
        if (ip, path, day) in seen:
            continue
        seen.add((ip, path, day))
        for i in item_of(path):
            counts[i] = counts.get(i, 0) + 1
    return counts


def read_logs():
    files = sorted(glob.glob(LOG + "-*"), key=os.path.getmtime) + [LOG]
    for f in files:
        opener = gzip.open if f.endswith(".gz") else open
        with opener(f, "rt", errors="replace") as fh:
            yield from fh


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "gogoga-site", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def github_count(repo, asset):
    total, page = 0, 1
    while True:
        rels = fetch(f"https://api.github.com/repos/{catalog['owner']}/{repo}/releases?per_page=100&page={page}")
        total += sum(a["download_count"] for r in rels for a in r["assets"] if a["name"] == asset)
        if len(rels) < 100:
            return total
        page += 1


if not os.path.exists(BASELINE):
    with open(LEGACY, errors="replace") as fh:
        base = site_counts(fh, since=datetime(2026, 11, 12))  # site launch
    json.dump(base, open(BASELINE, "w"), indent=1)
base = json.load(open(BASELINE))
now = site_counts(read_logs())

try:
    prev = {k: v for k, v in json.load(open(OUT))["items"].items()}
except Exception:
    prev = {}

try:
    stats = fetch(STATS)
except Exception:
    stats = None

out = {}
for i in items:
    iid = i["id"]
    market, source = None, None
    if stats is not None and iid in stats:
        market, source = stats[iid]["downloads"], "obsidian"
    else:
        try:
            market, source = github_count(i["repo"], "theme.css" if i["type"] == "theme" else "main.js"), "github"
        except Exception:
            pass
    if market is None:  # keep the last known value
        market, source = prev.get(iid, {}).get("market", 0), prev.get(iid, {}).get("marketSource", "github")
    site = base.get(iid, 0) + now.get(iid, 0)
    out[iid] = {"total": market + site, "market": market, "marketSource": source, "site": site}

tmp = OUT + ".tmp"
json.dump({"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "items": out}, open(tmp, "w"), ensure_ascii=False)
os.replace(tmp, OUT)
