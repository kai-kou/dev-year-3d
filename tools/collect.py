#!/usr/bin/env python3
"""GitHub のアカウント（ユーザーか Organization）配下の全リポジトリから、開発生産性の生データを収集する。
対象アカウントや起点は config.json（tools/config.py）で決める。gh CLI でログインしたトークンで読める範囲が対象になる。

    python3 collect.py items   --since 2026-01-01            # PR・Issue を検索 API で全件（読み取りの有効化は不要）
    python3 collect.py items   --updated-since 2026-12-17    # 差分だけ（定期実行）
    python3 collect.py status                                # REST で読めるリポジトリと、詳細が未取得の PR 数
    python3 collect.py commits --since 2026-12-01            # 既定ブランチのコミット
    python3 collect.py details --budget 3000                 # PR の詳細（行数など）を新しい順に、予算の範囲で
    python3 collect.py verify                                # 検索 API の件数と突き合わせる数字を取る
    python3 collect.py daily --data ledger                   # 定期実行: 前回の収集日の前日から items・commits・verify をまとめて

設計:
    - GraphQL は使わない。REST と search のみ。通信は gh CLI（gh api -i）。
    - PR・Issue の一覧は search/issues（`user:` か `org:`）。トークンが読める非公開リポジトリも含む。
      1 クエリ 1000 件までなので、時間の窓を自動で二分して取り切る。
    - コミットは、読めるリポジトリは REST（repos/…/commits）、読めないリポジトリは search/commits。
    - PR の詳細（追加・削除行数、ファイル数、コミット数、ブランチ名）は pulls/{n}。1 件 1 リクエストかかるので
      cache/details.json に溜め、未取得分だけを新しい順に取る。1/7 の標本では最初のコミット時刻とレビューも取る。
    - コア API の残り回数が FLOOR を切ったら詳細の取得を止める（ほかの作業の分を残すため）。

出力（--out、既定 raw/）:
    items.json     PR・Issue の一覧（本文は持たず、署名と紐づく Issue 番号だけを抜き出す）
    commits/<repo>.json  [時刻(UTC 秒), 種別, PR 番号] の配列
    meta.json      期間・収集時刻・リポジトリ一覧・読めなかったリポジトリ
"""
import argparse
import concurrent.futures as cf
import datetime as dt
import json
import os
import re
import subprocess
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from config import load_config, qualifier, tzinfo  # noqa: E402

CONFIG = load_config()
JST = tzinfo(CONFIG)          # 名前は互換のため。中身は config の時刻帯
Q = qualifier(CONFIG)
UTC = dt.timezone.utc
FLOOR = 3000                  # コア API の残りがこれを切ったら詳細の取得を止める
SAMPLE_MOD = 7                # PR 番号 % 7 == 0 を標本にして、最初のコミットとレビューも取る

AGENT_PATTERNS = [
    ("claude", re.compile(r"Generated (by|with) \[?Claude Code|Co-Authored-By: Claude|claude\.ai/code|noreply@anthropic\.com", re.I)),
    ("codex", re.compile(r"chatgpt\.com/codex|Co-Authored-By: [^\n]*codex|\bCodex\b", re.I)),
    ("cursor", re.compile(r"cursor\.com/|Co-Authored-By: Cursor|cursoragent", re.I)),
    ("copilot", re.compile(r"copilot-swe-agent|Co-Authored-By: Copilot|GitHub Copilot", re.I)),
    ("devin", re.compile(r"devin\.ai|Devin AI", re.I)),
    ("gemini", re.compile(r"jules\.google|Co-Authored-By: [^\n]*(gemini|jules)", re.I)),
]
LINK_RE = re.compile(r"(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?|related to|issue|対応|関連)[\s:：]*#(\d+)", re.I)
PRNUM_RE = re.compile(r"\(#(\d+)\)\s*$|^Merge pull request #(\d+)")


def log(msg):
    print(time.strftime("%H:%M:%S ") + msg, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- 通信
class AccessError(RuntimeError):
    pass


class Limiter:
    """スレッド間で共有する送信間隔の制御。"""

    def __init__(self, rps):
        self.gap = 1.0 / rps
        self.lock = threading.Lock()
        self.next = 0.0

    def wait(self):
        with self.lock:
            now = time.monotonic()
            t = max(now, self.next)
            self.next = t + self.gap
        if t > now:
            time.sleep(t - now)


CORE = Limiter(8)
SEARCH = Limiter(1 / 2.2)        # search は 30 回/分
STATE = {"remaining": None, "calls": 0, "search_calls": 0}


def api(path, params=None, retries=5, search=False):
    """GET して (JSON, ヘッダー) を返す。失敗は指数バックオフ、レート制限は 70 秒単位で待つ。"""
    cmd = ["gh", "api", "-i", "-X", "GET", path]
    for k, v in (params or {}).items():
        cmd += ["-f", f"{k}={v}"]
    last = ""
    for i in range(retries):
        (SEARCH if search else CORE).wait()
        p = subprocess.run(cmd, capture_output=True, text=True)
        STATE["search_calls" if search else "calls"] += 1
        head, _, body = p.stdout.replace("\r\n", "\n").partition("\n\n")
        lines = head.split("\n")
        status = int(lines[0].split()[1]) if lines and lines[0].startswith("HTTP/") and len(lines[0].split()) > 1 else 0
        hdr = {}
        for ln in lines[1:]:
            k, _, v = ln.partition(":")
            hdr[k.strip().lower()] = v.strip()
        if not search and hdr.get("x-ratelimit-resource") == "core" and hdr.get("x-ratelimit-remaining", "").isdigit():
            STATE["remaining"] = int(hdr["x-ratelimit-remaining"])
        if status == 200:
            return (json.loads(body) if body.strip() else None), hdr
        last = f"HTTP {status} {(body or p.stderr)[:240]}"
        low = last.lower()
        if status in (202,):               # stats 系の計算待ち
            time.sleep(3)
            continue
        if status == 409 or (status == 404 and "empty" in low):
            return [], hdr                 # 空のリポジトリ
        if "rate limit" in low or status == 429:
            time.sleep(70 * (i + 1))
            continue
        if status == 403 and "not enabled for this session" in low:   # 一部の実行環境で、リポジトリごとの許可が無いとき
            raise AccessError(path)
        if status in (403, 404, 410, 422, 451):
            raise RuntimeError(f"{path}: {last}")
        time.sleep(2 ** i * 2)
    raise RuntimeError(f"{path}: {last}")


def last_page(hdr):
    m = re.search(r'<([^>]*)>; rel="last"', hdr.get("link", ""))
    p = re.search(r"[?&]page=(\d+)", m.group(1)) if m else None
    return int(p.group(1)) if p else 1


def paged(path, params, workers=6, max_pages=4000):
    """1 ページ目の Link ヘッダーから総ページ数を読み、残りを並列で取る。"""
    first, hdr = api(path, dict(params, per_page=100, page=1))
    out = list(first or [])
    n = min(last_page(hdr), max_pages)
    if n > 1:
        with cf.ThreadPoolExecutor(workers) as ex:
            for res in ex.map(lambda p: api(path, dict(params, per_page=100, page=p))[0], range(2, n + 1)):
                out.extend(res or [])
    return out


def iso(d):
    return d.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse(s):
    return dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC) if s else None


def ts(s):
    """ISO 8601（Z またはオフセット付き）→ UTC の秒。"""
    return int(dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())


def jst_day(s):
    """YYYY-MM-DD（JST の日付）→ その日の 0 時（JST）の datetime。"""
    y, m, d = map(int, s.split("-"))
    return dt.datetime(y, m, d, tzinfo=JST)


def detect_agent(*texts):
    blob = "\n".join(t or "" for t in texts)
    for name, pat in AGENT_PATTERNS:
        if pat.search(blob):
            return name
    return None


def load(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path, obj):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


# ---------------------------------------------------------------- リポジトリ
def discover(since_day):
    """期間中に push のあったリポジトリ（検索。読み取りの有効化は不要）。"""
    out, page = [], 1
    while True:
        res, _ = api("search/repositories", {"q": f"{Q} pushed:>={since_day}", "per_page": 100, "page": page}, search=True)
        for r in res["items"]:
            out.append({"name": r["name"], "private": r["private"], "fork": r["fork"], "archived": r["archived"],
                        "default_branch": r["default_branch"], "created_at": r["created_at"], "pushed_at": r["pushed_at"],
                        "language": r.get("language")})
        if len(res["items"]) < 100:
            break
        page += 1
    return out


def readable(names):
    """REST を読めるリポジトリ（このセッションで読み取りが有効なもの）を返す。"""
    def probe(n):
        try:
            api(f"repos/{CONFIG['login']}/{n}", retries=2)
            return n, True
        except (AccessError, RuntimeError):
            return n, False
    with cf.ThreadPoolExecutor(8) as ex:
        return {n for n, ok in ex.map(probe, names) if ok}


# ---------------------------------------------------------------- PR・Issue（search）
def slim(it):
    body = it.get("body") or ""
    is_pr = "pull_request" in it
    title = it["title"] or ""
    links = sorted({int(m) for m in LINK_RE.findall(body + "\n" + title)} - {it["number"]})[:6]
    return {
        "repo": it["repository_url"].rsplit("/", 1)[1],
        "n": it["number"],
        "pr": is_pr,
        "title": title[:140],
        "user": (it.get("user") or {}).get("login"),
        "state": it["state"],
        "reason": it.get("state_reason"),
        "draft": bool(it.get("draft")),
        "created": it["created_at"],
        "updated": it["updated_at"],
        "closed": it.get("closed_at"),
        "merged": (it.get("pull_request") or {}).get("merged_at"),
        "labels": [l["name"] for l in it.get("labels", [])][:12],
        "comments": it.get("comments", 0),
        "agent": detect_agent(body),
        "links": links,
        "body_len": len(body),
    }


def search_window(base, field, a, b, sink, depth=0):
    """[a, b) の窓を取り切る。1000 件を超える窓は二分する。"""
    q = f"{base} {field}:{iso(a)}..{iso(b - dt.timedelta(seconds=1))}"
    res, _ = api("search/issues", {"q": q, "per_page": 100, "page": 1, "sort": "created", "order": "asc"}, search=True)
    total = res["total_count"]
    if total > 1000 and (b - a) > dt.timedelta(minutes=2):
        mid = a + (b - a) / 2
        mid = mid.replace(microsecond=0)
        search_window(base, field, a, mid, sink, depth + 1)
        search_window(base, field, mid, b, sink, depth + 1)
        return
    items = list(res["items"])
    page = 2
    while len(items) < min(total, 1000) and page <= 10:
        r, _ = api("search/issues", {"q": q, "per_page": 100, "page": page, "sort": "created", "order": "asc"}, search=True)
        if not r["items"]:
            break
        items.extend(r["items"])
        page += 1
    for it in items:
        s = slim(it)
        sink[f"{s['repo']}#{s['n']}"] = s
    log(f"  {field} {iso(a)[:16]}〜{iso(b)[:16]}: {len(items)}/{total} 件（累計 {len(sink)}）")


def cmd_items(args):
    out = args.out
    now = dt.datetime.now(UTC).replace(microsecond=0)
    prev = {f"{x['repo']}#{x['n']}": x for x in load(os.path.join(out, "items.json"), [])}
    sink = {}
    base = Q
    if args.updated_since:
        a = jst_day(args.updated_since)
        log(f"差分: {args.updated_since}（JST）以降に更新された PR・Issue")
        for kind in ("is:pr", "is:issue"):
            search_window(f"{base} {kind}", "updated", a, now + dt.timedelta(minutes=1), sink)
    else:
        a = jst_day(args.since)
        log(f"全件: {args.since}（JST）以降に作成された PR・Issue")
        cur = a
        while cur < now:
            nxt = min((cur.astimezone(JST).replace(day=1) + dt.timedelta(days=32)).replace(day=1, hour=0, minute=0, second=0), now + dt.timedelta(minutes=1))
            for kind in ("is:pr", "is:issue"):
                search_window(f"{base} {kind}", "created", cur, nxt, sink)
            cur = nxt
        # 期間より前に作られ、期間中に動いたもの（クローズやマージが期間内に入る）
        for kind in ("is:pr", "is:issue"):
            q = f"{base} {kind} created:<{iso(a)} updated:>={iso(a)}"
            page = 1
            while page <= 10:
                r, _ = api("search/issues", {"q": q, "per_page": 100, "page": page}, search=True)
                for it in r["items"]:
                    s = slim(it)
                    sink[f"{s['repo']}#{s['n']}"] = s
                if len(r["items"]) < 100:
                    break
                page += 1
    prev.update(sink)
    items = sorted(prev.values(), key=lambda x: (x["created"], x["repo"], x["n"]))
    save(os.path.join(out, "items.json"), items)
    meta = load(os.path.join(out, "meta.json"), {})
    meta.update({"login": CONFIG["login"], "epoch": CONFIG["epoch"], "items_collected_at": iso(now),
                 "items_mode": "updated" if args.updated_since else "full", "items_changed": len(sink)})
    save(os.path.join(out, "meta.json"), meta)
    log(f"items.json: {len(items)} 件（今回 {len(sink)} 件を取得・更新）")
    print(json.dumps({"items": len(items), "changed": len(sink), "prs": sum(1 for x in items if x["pr"]), "issues": sum(1 for x in items if not x["pr"])}))


# ---------------------------------------------------------------- コミット
def commit_kind(c):
    """0: PR のスカッシュ／マージ、1: 本人名義の直接コミット、2: 自動の状態記録（ボット）、3: エージェント名義の直接コミット"""
    msg = c["commit"]["message"] or ""
    first = msg.split("\n", 1)[0]
    m = PRNUM_RE.search(first)
    login = (c.get("author") or {}).get("login")
    name = (c["commit"].get("author") or {}).get("name") or ""
    if m:
        return 0, int(m.group(1) or m.group(2))
    if login is None or login == "bot" or login.endswith("[bot]") or re.search(r"(^|[-_ ])bot$|\[bot\]|github-actions", name, re.I):
        return 2, 0
    if login != CONFIG["login"] or detect_agent(msg):
        return 3, 0
    return 1, 0


def month_windows(a, b):
    cur = a
    while cur < b:
        nxt = min((cur.astimezone(JST).replace(day=1) + dt.timedelta(days=32)).replace(day=1, hour=0, minute=0, second=0, microsecond=0), b)
        yield cur, nxt
        cur = nxt


def commits_rest(repo, a, b):
    out = []
    for wa, wb in month_windows(a, b):
        for c in paged(f"repos/{CONFIG['login']}/{repo}/commits", {"since": iso(wa), "until": iso(wb - dt.timedelta(seconds=1))}):
            k, n = commit_kind(c)
            out.append([ts(c["commit"]["author"]["date"]), k, n])
    return out


def commits_search(repo, a, b):
    """読み取りが無効なリポジトリ用。search/commits は 1000 件までなので窓を二分する。"""
    out = {}

    def window(wa, wb):
        q = f"repo:{CONFIG['login']}/{repo} committer-date:{iso(wa)}..{iso(wb - dt.timedelta(seconds=1))}"
        res, _ = api("search/commits", {"q": q, "per_page": 100, "page": 1}, search=True)
        if res["total_count"] > 1000 and (wb - wa) > dt.timedelta(hours=1):
            mid = (wa + (wb - wa) / 2).replace(microsecond=0)
            window(wa, mid)
            window(mid, wb)
            return
        items, page = list(res["items"]), 2
        while len(items) < min(res["total_count"], 1000) and page <= 10:
            r, _ = api("search/commits", {"q": q, "per_page": 100, "page": page}, search=True)
            if not r["items"]:
                break
            items.extend(r["items"])
            page += 1
        for c in items:
            k, n = commit_kind(c)
            out[c["sha"]] = [ts(c["commit"]["author"]["date"]), k, n]

    window(a, b)
    return list(out.values())


def cmd_commits(args):
    out = args.out
    a = jst_day(args.since)
    now = dt.datetime.now(UTC).replace(microsecond=0)
    repos = discover(args.since)
    names = [r["name"] for r in repos]
    if args.repos:
        names = [n for n in names if n in args.repos]
    ok = readable(names)
    if args.rest_only:
        names = [n for n in names if n in ok]
    if args.search_only:
        names = [n for n in names if n not in ok]
    log(f"コミット: {len(names)} リポジトリ（REST {len(ok)}・search {len(names) - len(ok)}）")
    done = {}
    for n in names:
        path = os.path.join(out, "commits", f"{n}.json")
        prev = load(path, {"rows": []})
        keep = [r for r in prev.get("rows", []) if r[0] < a.timestamp()]   # 取り直す期間より前は残す
        try:
            rows = commits_rest(n, a, now) if n in ok else commits_search(n, a, now)
        except RuntimeError as e:
            log(f"  {n}: 取得不可 {str(e)[:120]}")
            done[n] = None
            continue
        rows = keep + rows
        rows.sort()
        save(path, {"repo": n, "via": "rest" if n in ok else "search", "since": iso(a), "until": iso(now), "rows": rows})
        done[n] = len(rows)
        log(f"  {n}: {len(rows)} 件（{'REST' if n in ok else 'search'}）残り {STATE['remaining']}")
    meta = load(os.path.join(out, "meta.json"), {})
    meta.update({"repos": repos, "readable": sorted(ok), "commits_collected_at": iso(now), "commits_since": iso(a),
                 "commit_failed": sorted(k for k, v in done.items() if v is None)})
    save(os.path.join(out, "meta.json"), meta)
    print(json.dumps({"repos": len(names), "commits": sum(v or 0 for v in done.values()), "failed": meta["commit_failed"], "calls": STATE["calls"], "search_calls": STATE["search_calls"]}))


# ---------------------------------------------------------------- PR の詳細
def fetch_detail(repo, n, sample):
    full = f"repos/{CONFIG['login']}/{repo}"
    d, _ = api(f"{full}/pulls/{n}", retries=3)
    rec = {"a": d["additions"], "d": d["deletions"], "f": d["changed_files"], "c": d["commits"], "rc": d["review_comments"],
           "br": (d["head"]["ref"] or "")[:60], "fin": 1 if d["state"] == "closed" else 0}
    if sample and d.get("merged_at"):
        cs, _ = api(f"{full}/pulls/{n}/commits", {"per_page": 100}, retries=3)
        ds = [c["commit"]["author"]["date"] for c in cs or [] if c.get("commit")]
        if ds:
            rec["fc"] = min(ds)
            rec["ca"] = sorted({(c.get("author") or {}).get("login") or "-" for c in cs})[:4]
        rv, _ = api(f"{full}/pulls/{n}/reviews", {"per_page": 100}, retries=3)
        rec["rv"] = [[(r.get("user") or {}).get("login") or "-", r["state"], r.get("submitted_at")] for r in (rv or [])][:20]
    return rec


def pending_details(out, cache):
    pj = load(os.path.join(out, "pending.json"), None)
    if pj is not None:                           # aggregate.py が台帳から作った一覧（新しい順）
        done = lambda c, sample: c is not None and (not sample or "rv" in c or "err" in c)
        return [(0, repo, n, bool(sample), None) for repo, n, sample in pj if not done(cache.get(f"{repo}#{n}"), sample)]
    items = load(os.path.join(out, "items.json"), [])
    todo = []
    for x in items:
        if not x["pr"]:
            continue
        key = f"{x['repo']}#{x['n']}"
        c = cache.get(key)
        sample = x["n"] % SAMPLE_MOD == 0
        if c and c.get("fin") and (not sample or not x["merged"] or "rv" in c):
            continue
        if c and not c.get("fin") and x["state"] == "open" and c.get("u") == x["updated"]:
            continue
        todo.append((x["created"], x["repo"], x["n"], sample, x["updated"]))
    todo.sort(reverse=True)
    return todo


def cmd_status(args):
    cache = load(args.cache, {})
    todo = pending_details(args.out, cache)
    names = sorted({t[1] for t in todo})
    ok = readable(names)
    by = {}
    for _, repo, *_ in todo:
        by[repo] = by.get(repo, 0) + 1
    need = sorted(((v, k) for k, v in by.items() if k not in ok), reverse=True)
    priv = {r["name"]: r.get("private", True) for r in (load(os.path.join(args.data, "index.json"), {}) or {}).get("repos", [])}
    print(json.dumps({
        "repos": len(names), "readable": sorted(ok),
        "details_cached": len(cache), "details_pending": len(todo),
        "pending_readable": sum(v for k, v in by.items() if k in ok),
        "enable_read_for": [{"repo": k, "pending": v, "private": priv.get(k, True)} for v, k in need][:40],
    }, ensure_ascii=False, indent=1))


def cmd_details(args):
    cache = load(args.cache, {})
    names = sorted({r for _, r, *_ in pending_details(args.out, cache)})
    ok = readable(names)
    todo = [t for t in pending_details(args.out, cache) if t[1] in ok]
    CORE.gap = 1.0 / args.rps
    log(f"詳細: 未取得 {len(todo)} 件（読めるリポジトリ {len(ok)}）。予算 {args.budget} リクエスト、{args.rps} 回/秒")
    spent, got, stop = 0, 0, False
    lock = threading.Lock()
    t0 = time.time()

    def work(t):
        nonlocal spent, got, stop
        _, repo, n, sample, upd = t
        with lock:
            if stop or spent >= args.budget or (STATE["remaining"] is not None and STATE["remaining"] < FLOOR) or (time.time() - t0) > args.max_minutes * 60:
                stop = True
                return
            spent += 3 if sample else 1
        try:
            rec = fetch_detail(repo, n, sample)
        except (RuntimeError, AccessError) as e:
            rec = {"err": str(e)[:80], "fin": 1} if "HTTP 404" in str(e) else None
        if rec is None:
            return
        rec["u"] = upd
        with lock:
            cache[f"{repo}#{n}"] = rec
            got += 1
            if got % 500 == 0:
                save(args.cache, cache)
                log(f"  {got} 件取得（残り {STATE['remaining']}）")

    with cf.ThreadPoolExecutor(args.workers) as ex:
        list(ex.map(work, todo))
    save(args.cache, cache)
    left = len(pending_details(args.out, cache))
    meta = load(os.path.join(args.out, "meta.json"), {})
    meta.update({"details_cached": len(cache), "details_pending": left, "details_collected_at": iso(dt.datetime.now(UTC))})
    save(os.path.join(args.out, "meta.json"), meta)
    print(json.dumps({"fetched": got, "cached": len(cache), "pending": left, "core_remaining": STATE["remaining"], "stopped_early": stop}))


# ---------------------------------------------------------------- 定期実行（差分）
def cmd_daily(args):
    """前回の収集日の前日（JST）から取り直す。data/index.json の collected_at を読む。"""
    idx = load(os.path.join(args.data, "index.json"), None)
    if not idx:
        sys.exit("data/index.json がありません。初回は tools/full.sh（または items・commits・verify・aggregate を順に）実行してください。")
    last = dt.datetime.fromisoformat(idx["meta"]["collected_at"]).astimezone(JST)
    since = (last - dt.timedelta(days=1)).strftime("%Y-%m-%d")
    log(f"前回の収集は {last.isoformat(timespec='minutes')}。{since}（JST）以降を取り直す")
    args.updated_since, args.since, args.repos, args.rest_only, args.search_only = since, since, None, False, False
    cmd_items(args)
    cmd_commits(args)
    args.since = idx["meta"]["epoch"]
    cmd_verify(args)


# ---------------------------------------------------------------- 検算用の件数
def count(path, q):
    """検索の件数。検索が時間切れで途中までの数を返したとき（incomplete_results）は取り直す。"""
    best = 0
    for _ in range(4):
        res, _ = api(path, {"q": q, "per_page": 1}, search=True)
        best = max(best, res["total_count"])
        if not res.get("incomplete_results"):
            return res["total_count"]
    return best


def cmd_verify(args):
    a = iso(jst_day(args.since))
    cnt = {}
    for key, q in (("prs_created", f"{Q} is:pr created:>={a}"),
                   ("prs_merged", f"{Q} is:pr merged:>={a}"),
                   ("issues_created", f"{Q} is:issue created:>={a}"),
                   ("issues_closed", f"{Q} is:issue closed:>={a}"),
                   ("prs_open", f"{Q} is:pr is:open"),
                   ("issues_open", f"{Q} is:issue is:open")):
        cnt[key] = count("search/issues", q)
    cnt["commits"] = count("search/commits", f"{Q} committer-date:>={a}")
    cnt["at"] = iso(dt.datetime.now(UTC))
    save(os.path.join(args.out, "verify.json"), cnt)
    print(json.dumps(cnt))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("items", "commits", "details", "status", "verify", "daily"):
        p = sub.add_parser(name)
        p.add_argument("--out", default="raw")
        p.add_argument("--since", default=CONFIG["epoch"], help="YYYY-MM-DD（JST）")
        p.add_argument("--cache", default="cache/details.json")
        if name in ("daily", "status"):
            p.add_argument("--data", default="ledger")
        if name == "items":
            p.add_argument("--updated-since", help="YYYY-MM-DD（JST）。指定すると、その日以降に更新された分だけ取る")
        if name == "commits":
            p.add_argument("--repos", nargs="*")
            p.add_argument("--rest-only", action="store_true", help="REST を読めるリポジトリだけ")
            p.add_argument("--search-only", action="store_true", help="REST を読めないリポジトリだけ（search/commits）")
        if name == "details":
            p.add_argument("--budget", type=int, default=3000, help="使ってよいリクエスト数")
            p.add_argument("--rps", type=float, default=2.5)
            p.add_argument("--workers", type=int, default=4)
            p.add_argument("--max-minutes", type=float, default=25)
    args = ap.parse_args()
    {"items": cmd_items, "commits": cmd_commits, "details": cmd_details, "status": cmd_status, "verify": cmd_verify, "daily": cmd_daily}[args.cmd](args)


if __name__ == "__main__":
    main()
