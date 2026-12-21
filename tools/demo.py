#!/usr/bin/env python3
"""架空のデータで data/ を作る。GitHub に触らずに見た目を確かめたり、録画や登壇の素材にしたりするため。

    python3 tools/demo.py --data data            # 架空のアカウント octo-demo の 1 年
    python3 -m http.server 8000                  # http://localhost:8000/ を開く

collect.py と同じ形の生データ（raw/・cache/）を乱数で作り、aggregate.py を通して data/ を書く。
数字はそれらしく作っただけで、どの実在のアカウントとも関係がない。
"""
import argparse
import datetime as dt
import json
import math
import os
import random
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPOS = [("web-app", False, "TypeScript", 1.0), ("api-server", False, "Go", .8), ("mobile-app", False, "Kotlin", .45),
         ("infra", True, "HCL", .25), ("blog", False, "MDX", .3), ("ops-bot", True, "Python", .15),
         ("cli-tool", False, "Rust", .2), ("design-system", False, "TypeScript", .18), ("notes", True, None, .05)]
FEAT = ["add search filter", "support dark mode", "add CSV export", "paginate list view", "add retry to webhook", "new onboarding flow",
        "add audit log", "support SSO login", "add rate limiter", "cache user profile", "add i18n for settings", "batch import API"]
FIX = ["handle empty response", "fix timezone offset", "avoid double submit", "fix memory leak in worker", "null check on profile",
       "fix flaky test", "correct pagination total", "escape markdown in title"]
IMP = ["refactor auth middleware", "speed up build", "split large component", "remove dead code", "tighten types", "upgrade test runner"]
DOCS = ["update README", "add architecture notes", "document release steps", "add API examples"]
CONTENT = ["new post: year in review", "draft: migration story", "publish: tips for small PRs", "new post: release notes"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=os.path.join(ROOT, "data"))
    ap.add_argument("--year", type=int, default=2026)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--until", default=None, help="YYYY-MM-DD（既定は今日か年末の早いほう）")
    args = ap.parse_args()
    rnd = random.Random(args.seed)
    tz = dt.timezone(dt.timedelta(hours=9))
    start = dt.datetime(args.year, 1, 1, tzinfo=tz)
    until = dt.datetime.fromisoformat(args.until).replace(tzinfo=tz) if args.until else min(dt.datetime.now(tz), dt.datetime(args.year, 12, 31, 23, 0, tzinfo=tz))
    days = max(1, (until - start).days)
    iso = lambda t: t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    items, cache, commits = [], {}, {r[0]: [] for r in REPOS}
    num = {r[0]: 0 for r in REPOS}

    def nxt(repo):
        num[repo] += 1
        return num[repo]

    def hour_of_day():
        # 平日の昼と夜にふくらむ。エージェントは夜も動く
        return rnd.choices(range(24), weights=[2, 1, 1, 1, 1, 1, 2, 3, 5, 8, 9, 8, 6, 8, 9, 9, 8, 7, 6, 6, 7, 7, 5, 3])[0]

    open_issues = {r[0]: [] for r in REPOS}
    for d in range(days):
        day = start + dt.timedelta(days=d)
        frac = d / 365
        ai = min(.92, .15 + 1.1 * frac)            # 年の後半ほどエージェントの PR が増える
        weekend = day.weekday() >= 5
        base = (3 + 9 * frac) * (.45 if weekend else 1)
        for name, private, lang, w in REPOS:
            if name == "ops-bot":
                if d > 120:                         # 5 月から定期実行の PR と状態記録が始まる
                    for h in (6, 12, 18):
                        c = day.replace(hour=h, minute=rnd.randint(0, 5))
                        n = nxt(name)
                        items.append(dict(repo=name, n=n, pr=True, title=f"[daily] status report {c:%m-%d %H:%M}", user="ops-bot[bot]", state="closed",
                                          reason=None, draft=False, created=iso(c), updated=iso(c + dt.timedelta(minutes=2)), closed=iso(c + dt.timedelta(minutes=2)),
                                          merged=iso(c + dt.timedelta(minutes=2)), labels=[], comments=0, agent=None, links=[], body_len=40))
                        cache[f"{name}#{n}"] = {"a": 12, "d": 3, "f": 1, "c": 1, "rc": 0, "br": "bot/status", "fin": 1}
                        commits[name].append([int((c + dt.timedelta(minutes=2)).timestamp()), 0, n])
                    for h in range(24):
                        if rnd.random() < .8:
                            commits[name].append([int(day.replace(hour=h, minute=rnd.randint(0, 59)).timestamp()), 2, 0])
                continue
            lam = base * w
            for _ in range(int(lam) + (1 if rnd.random() < lam - int(lam) else 0)):
                c = day.replace(hour=hour_of_day(), minute=rnd.randint(0, 59))
                if c > until:
                    continue
                agent = rnd.choices(["claude", "codex", "cursor", "copilot", None], weights=[50, 25, 10, 5, 10])[0] if rnd.random() < ai else None
                kind = rnd.choices(["feat", "fix", "refactor", "docs", "content", "chore"], weights=[34, 26, 16, 8, 6 if name == "blog" else 0, 10])[0]
                if name == "blog":
                    kind = "content" if rnd.random() < .8 else "docs"
                title = {"feat": "feat: " + rnd.choice(FEAT), "fix": "fix: " + rnd.choice(FIX), "refactor": "refactor: " + rnd.choice(IMP),
                         "docs": "docs: " + rnd.choice(DOCS), "content": "content: " + rnd.choice(CONTENT), "chore": "chore: bump dependencies"}[kind]
                if kind == "fix" and rnd.random() < .04:
                    title = "Revert \"" + rnd.choice(FEAT) + "\""
                # 作成からマージまで（分）。エージェントの PR は短く、人の PR は長い尾を持つ
                mu = math.log(35 if agent else 240)
                lead = max(1, int(rnd.lognormvariate(mu, 1.7)))
                merged = c + dt.timedelta(minutes=lead)
                state, merged_s, closed_s = "closed", None, None
                r = rnd.random()
                if merged > until or r < .04:
                    state = "open"
                elif r < .1:
                    closed_s = iso(merged)
                else:
                    merged_s = closed_s = iso(merged)
                links = []
                if open_issues[name] and rnd.random() < .55:
                    links = [open_issues[name].pop(0)]
                n = nxt(name)
                sig = agent
                items.append(dict(repo=name, n=n, pr=True, title=title, user="claude[bot]" if agent == "claude" and rnd.random() < .3 else "octo-demo",
                                  state=state, reason=None, draft=state == "open" and rnd.random() < .3, created=iso(c), updated=closed_s or iso(c),
                                  closed=closed_s, merged=merged_s, labels=[], comments=rnd.randint(0, 3), agent=sig, links=links, body_len=300))
                size = int(rnd.lognormvariate(math.log(60 if agent else 120), 1.2))
                add = int(size * rnd.uniform(.55, .9))
                cache[f"{name}#{n}"] = {"a": add, "d": size - add, "f": max(1, size // 40), "c": rnd.randint(1, 6), "rc": 0,
                                        "br": f"{agent or 'feature'}/{kind}-{n}", "fin": 0 if state == "open" else 1}
                if merged_s:
                    commits[name].append([int(merged.timestamp()), 0, n])
            # Issue
            for _ in range(int(lam * .45) + (1 if rnd.random() < .3 else 0)):
                c = day.replace(hour=hour_of_day(), minute=rnd.randint(0, 59))
                if c > until:
                    continue
                n = nxt(name)
                r = rnd.random()
                closed = None if r < .25 else iso(c + dt.timedelta(minutes=int(rnd.lognormvariate(math.log(2880), 1.5))))
                if closed and closed > iso(until):
                    closed = None
                reason = None if not closed else ("not_planned" if r > .9 else "completed")
                items.append(dict(repo=name, n=n, pr=False, title="issue", user="octo-demo", state="closed" if closed else "open", reason=reason,
                                  draft=False, created=iso(c), updated=closed or iso(c), closed=closed, merged=None,
                                  labels=[f"sp:{rnd.choice([1, 2, 3, 5])}"] if rnd.random() < .3 else [], comments=0, agent=None, links=[], body_len=200))
                if rnd.random() < .7:
                    open_issues[name].append(n)
            # 直接コミット
            for _ in range(rnd.randint(0, 2) if not weekend else rnd.randint(0, 1)):
                commits[name].append([int(day.replace(hour=hour_of_day(), minute=rnd.randint(0, 59)).timestamp()), 1, 0])

    tmp = tempfile.mkdtemp(prefix="devyear-demo-")
    raw, cdir = os.path.join(tmp, "raw"), os.path.join(tmp, "cache")
    os.makedirs(os.path.join(raw, "commits"))
    os.makedirs(cdir)
    items.sort(key=lambda x: (x["created"], x["repo"], x["n"]))
    json.dump(items, open(os.path.join(raw, "items.json"), "w"))
    for name, rows in commits.items():
        rows.sort()
        json.dump({"repo": name, "via": "demo", "since": iso(start), "until": iso(until), "rows": rows}, open(os.path.join(raw, "commits", f"{name}.json"), "w"))
    repos = [{"name": n, "private": p, "fork": False, "archived": False, "default_branch": "main", "created_at": iso(start), "pushed_at": iso(until), "language": l}
             for n, p, l, _ in REPOS]
    json.dump({"login": "octo-demo", "epoch": f"{args.year}-01-01", "items_collected_at": iso(until), "commits_collected_at": iso(until), "repos": repos},
              open(os.path.join(raw, "meta.json"), "w"))
    prs = [x for x in items if x["pr"]]
    json.dump({"prs_created": len(prs), "prs_merged": sum(1 for x in prs if x["merged"]), "issues_created": len(items) - len(prs),
               "issues_closed": sum(1 for x in items if not x["pr"] and x["closed"]), "commits": sum(len(v) for v in commits.values())},
              open(os.path.join(raw, "verify.json"), "w"))
    json.dump(cache, open(os.path.join(cdir, "details.json"), "w"))
    if os.path.isdir(args.data):
        for f in os.listdir(args.data):
            if f.endswith(".json"):
                os.remove(os.path.join(args.data, f))
    env = dict(os.environ, DEVYEAR_LOGIN="octo-demo")
    r = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "aggregate.py"), "--raw", raw, "--data", args.data, "--cache", os.path.join(cdir, "details.json")],
                       env=env, capture_output=True, text=True)
    sys.stdout.write(r.stdout[-600:])
    sys.stderr.write(r.stderr[-600:])
    # 架空のデータであることを見出しに出す
    ip = os.path.join(args.data, "index.json")
    idx = json.load(open(ip, encoding="utf-8"))
    idx["meta"]["display_name"] = "octo-demo（架空のデータ）"
    idx["meta"]["demo"] = True
    open(ip, "w", encoding="utf-8").write(json.dumps(idx, ensure_ascii=False, indent=1) + "\n")
    sys.exit(r.returncode)


if __name__ == "__main__":
    main()
