#!/usr/bin/env python3
"""収集した生データを台帳に取り込み、表示用の data/ を書き出す。

    python3 aggregate.py --raw raw --data data --cache cache/details.json

data/ が台帳そのもの（PR・Issue の 1 件 1 行と、時間ごとのコミット数）で、毎回ここに差分を取り込む。
    1. data/ にある既存の月別ファイルを読む（無ければ空から始める）
    2. raw/items.json の PR・Issue で上書きする（差分収集なら更新分だけが入っている）
    3. raw/commits/<repo>.json のコミットを時間ごとに数え直す（各ファイルの since 以降だけを置き換える）
    4. cache/details.json の PR 詳細（行数・ファイル数・ブランチ名・標本のレビュー）を反映する
    5. Issue と PR を番号の参照で結び直し、月別ファイルと index.json を書く
    6. 詳細が未取得の PR を raw/pending.json に書く（collect.py details が読む）

表示側（app.js）は台帳から数え直すので、ここで作る集計値は index.json の月次の表と検算用だけ。

data/ には非公開リポジトリの名前と PR タイトルも入る。外へ出すときは tools/redact.py で伏せた写しを作り、
tools/check_public.py で確かめてから出す。

月別ファイルの行（配列）:
    prs     [repo, 番号, 作成, 終了, 状態, 作成者, 種類, 追加行, 削除行, ファイル数, コミット数, タイトル, 参照 Issue, フラグ, 詳細]
            時刻は起点（JST 0 時）からの分。状態 0 マージ済み / 1 レビュー可 / 2 Draft / 3 マージせずクローズ。
            行数などは未取得なら -1。フラグ 1 = レビュー通過のラベルあり。詳細 0 未取得 / 1 オープン中に取得 / 2 確定
    issues  [repo, 番号, 作成, クローズ, 理由, 作成者, ストーリーポイント, PR との対応, 最初のマージ時刻]
            理由 0 オープン / 1 完了 / 2 見送り / 3 その他。対応 0 なし / 1 PR あり / 2 マージ済みの PR あり
    cells   [repo, 起点からの時間, 直接コミット, ボットの状態記録, PR のマージコミット]
    samples [repo, 番号, 最初のコミット（分・無ければ null）, レビュー数, 作成, マージ, 種類]
"""
import argparse
import datetime as dt
import glob
import hashlib
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from config import load_config, tzinfo  # noqa: E402

CFG = load_config()
JST = tzinfo(CFG)              # 名前は互換のため。中身は config の時刻帯
SAMPLE_MOD = 7
AGENTS = [("claude", "Claude"), ("codex", "Codex"), ("cursor", "Cursor"), ("copilot", "Copilot"), ("other", "ほかのエージェント"),
          ("bot", "ボット（依存更新など）"), ("unknown", "署名なし")]
KINDS = [("feat", "機能", False), ("fix", "修正", False), ("improve", "改善・リファクタ", False), ("docs", "ドキュメント", False),
         ("content", "コンテンツ制作", False), ("ops", "定常運用・雑務", True), ("other", "その他", False)]
AIDX = {k: i for i, (k, _) in enumerate(AGENTS)}
KIDX = {k: i for i, (k, _, _) in enumerate(KINDS)}

# PR タイトルの接頭辞 → 仕事の種類。角括弧のタグを先に見て、無ければ Conventional Commits の型を見る。
# タグの振り分けは config.json の ops_tags・content_tags（正規表現のリスト）で足せる。
TAG_OPS = re.compile("^(" + "|".join(CFG["ops_tags"]) + ")$", re.I)
TAG_CONTENT = re.compile("^(" + "|".join(CFG["content_tags"]) + ")$", re.I)
CONV = re.compile(r"^([A-Za-z]+)(\([^)]*\))?!?[:：]")
CONV_MAP = {
    "feat": "feat", "feature": "feat",
    "fix": "fix", "hotfix": "fix", "bugfix": "fix", "bug": "fix", "revert": "fix",
    "improvement": "improve", "improve": "improve", "refactor": "improve", "perf": "improve", "test": "improve", "tests": "improve", "style": "improve", "revisit": "improve",
    "docs": "docs", "doc": "docs",
    "content": "content", "research": "content", "publish": "content", "discussion": "content",
    "chore": "ops", "ci": "ops", "build": "ops", "ops": "ops", "routine": "ops", "state": "ops", "dashboard": "ops", "deps": "ops", "record": "ops",
}
JP_OPS = re.compile(r"^(記録|ダッシュボード|運用|定常)[:：]")
REVIEW_LABEL = re.compile(r"review", re.I)


def kind_of(title, user):
    t = (title or "").strip()
    m = re.match(r"^\[([^\]]{1,30})\]\s*(.*)$", t)
    if m:
        tag, rest = m.group(1).strip(), m.group(2)
        if TAG_OPS.match(tag):
            return "ops"
        if TAG_CONTENT.match(tag):
            return "content"
        if tag.lower() in CONV_MAP:
            return CONV_MAP[tag.lower()]
        t = rest or t
    t = re.sub(r"^#\d+\s*[:：]?\s*", "", t)
    c = CONV.match(t)
    if c and c.group(1).lower() in CONV_MAP:
        return CONV_MAP[c.group(1).lower()]
    if JP_OPS.match(t) or (user or "").endswith("[bot]") and not (user or "").startswith("claude"):
        return "ops"
    return "other"


def agent_of(user, sig, branch=None):
    u = user or ""
    if u.startswith("claude"):
        return "claude"
    if u.lower().startswith("copilot"):
        return "copilot"
    if u.endswith("[bot]"):
        return "bot"
    if sig in ("claude", "codex", "cursor", "copilot"):
        return sig
    if sig:
        return "other"
    b = (branch or "").split("/", 1)[0].lower()
    if b in ("claude", "codex", "cursor", "copilot"):
        return b
    return "unknown"


def load(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def dump_rows(key, rows):
    return f'"{key}":[\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n]"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="raw")
    ap.add_argument("--data", default="data")
    ap.add_argument("--cache", default="cache/details.json")
    args = ap.parse_args()

    meta_raw = load(os.path.join(args.raw, "meta.json"), {})
    old = load(os.path.join(args.data, "index.json"), None)
    login = meta_raw.get("login") or (old or {}).get("meta", {}).get("login") or CFG["login"]
    epoch = meta_raw.get("epoch") or (old or {}).get("meta", {}).get("epoch") or CFG["epoch"]
    EP = dt.datetime.strptime(epoch, "%Y-%m-%d").replace(tzinfo=JST).timestamp()
    to_min = lambda s: int((dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() - EP) // 60) if s else 0

    # ---- 1. 既存の台帳を読む
    repos = [dict(r) for r in (old or {}).get("repos", [])]
    ridx = {r["name"]: i for i, r in enumerate(repos)}

    def rid(name, info=None):
        if name not in ridx:
            ridx[name] = len(repos)
            repos.append({"name": name, "private": True, "lang": None})
        if info:
            repos[ridx[name]].update({"private": info.get("private", True), "lang": info.get("language")})
        return ridx[name]

    prs, issues, cells, samples = {}, {}, {}, {}
    for m in (old or {}).get("months", []):
        f = load(os.path.join(args.data, f"{m['month']}.json"), None)
        if not f:
            sys.exit(f"既存の data/{m['month']}.json を読めません。data/ を丸ごと取得してから実行してください。")
        for a in f.get("prs", []):
            prs[(a[0], a[1])] = a
        for a in f.get("issues", []):
            issues[(a[0], a[1])] = a
        for a in f.get("cells", []):
            cells[(a[0], a[1])] = a[2:5]
        for a in f.get("samples", []):
            samples[(a[0], a[1])] = [a[2], a[3]]
    n_old = len(prs)

    for r in meta_raw.get("repos", []):
        rid(r["name"], r)

    # ---- 2. PR・Issue を取り込む
    items = load(os.path.join(args.raw, "items.json"), [])
    for x in items:
        r = rid(x["repo"])
        key = (r, x["n"])
        if x["pr"]:
            prev = prs.get(key)
            state = 0 if x["merged"] else (3 if x["state"] == "closed" else (2 if x["draft"] else 1))
            end = to_min(x["merged"] or x["closed"]) if state in (0, 3) else 0
            ag = agent_of(x["user"], x["agent"])
            if ag == "unknown" and prev:
                ag = AGENTS[prev[5]][0]            # ブランチ名から判定済みならそれを残す
            fl = 1 if any(REVIEW_LABEL.search(l) for l in x["labels"]) else 0
            det = prev[7:11] if prev else [-1, -1, -1, -1]
            v = prev[14] if prev else 0
            prs[key] = [r, x["n"], to_min(x["created"]), end, state, AIDX[ag], KIDX[kind_of(x["title"], x["user"])],
                        *det, (x["title"] or "")[:72], x["links"][:3] or 0, fl, v]
        else:
            rs = 0 if x["state"] == "open" else {"completed": 1, "not_planned": 2, None: 1}.get(x["reason"], 3)
            sp = next((int(l[3:]) for l in x["labels"] if re.fullmatch(r"sp:\d+", l)), 0)
            issues[key] = [r, x["n"], to_min(x["created"]), to_min(x["closed"]) if rs else 0, rs, AIDX[agent_of(x["user"], x["agent"])], sp, 0, 0]

    # ---- 3. コミット（リポジトリごとに since 以降を置き換える）
    for path in sorted(glob.glob(os.path.join(args.raw, "commits", "*.json"))):
        c = load(path, None)
        if not c:
            continue
        r = rid(c["repo"])
        h0 = to_min(c["since"]) // 60
        for key in [k for k in cells if k[0] == r and k[1] >= h0]:
            del cells[key]
        for ts, kind, _n in c["rows"]:
            h = int((ts - EP) // 3600)
            if h < h0:
                continue
            cell = cells.setdefault((r, h), [0, 0, 0])
            cell[1 if kind == 2 else 2 if kind == 0 else 0] += 1

    # ---- 4. PR の詳細
    cache = load(args.cache, {})
    for key, d in cache.items():
        name, _, num = key.rpartition("#")
        if name not in ridx or (ridx[name], int(num)) not in prs:
            continue
        p = prs[(ridx[name], int(num))]
        if "err" in d:                           # 取得できない PR（削除済みなど）は再試行しない
            p[14] = 2
            samples.setdefault((p[0], p[1]), [None, 0])
            continue
        p[7:11] = [d["a"], d["d"], d["f"], d["c"]]
        p[14] = 2 if d.get("fin") else 1
        if AGENTS[p[5]][0] == "unknown":
            p[5] = AIDX[agent_of(None, None, d.get("br"))]
        if "rv" in d:
            samples[(p[0], p[1])] = [to_min(d["fc"]) if d.get("fc") else None, len(d["rv"])]

    # ---- 5. Issue と PR の対応（同じリポジトリで番号を参照している PR）
    for i in issues.values():
        i[7], i[8] = 0, 0
    for p in prs.values():
        for n in (p[12] or []):
            i = issues.get((p[0], n))
            if not i:
                continue
            if p[4] == 0:
                i[7] = 2
                if p[3] > 0 and (i[8] == 0 or p[3] < i[8]):
                    i[8] = p[3]
            elif i[7] == 0:
                i[7] = 1

    # ---- 月別に書き出す
    stamps = [meta_raw.get(k) for k in ("items_collected_at", "commits_collected_at") if meta_raw.get(k)]
    end_min = max([to_min(s) for s in stamps] + [(old or {}).get("meta", {}).get("end_min", 0)])
    end_dt = dt.datetime.fromtimestamp(EP + end_min * 60, JST)
    e0 = dt.datetime.fromtimestamp(EP, JST)
    months, y, m = [], e0.year, e0.month
    while (y, m) <= (end_dt.year, end_dt.month):
        a = dt.datetime(y, m, 1, tzinfo=JST)
        b = dt.datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=JST)
        months.append({"month": f"{y}-{m:02d}", "m0": int((a.timestamp() - EP) // 60), "m1": int((b.timestamp() - EP) // 60)})
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)

    def month_of(minute):
        for i, mm in enumerate(months):
            if minute < mm["m1"]:
                return i
        return len(months) - 1

    buckets = [{"prs": [], "issues": [], "cells": [], "samples": []} for _ in months]
    for p in prs.values():
        buckets[month_of(p[2])]["prs"].append(p)
    for i in issues.values():
        buckets[month_of(i[2])]["issues"].append(i)
    for (r, h), v in cells.items():
        if h >= 0:
            buckets[month_of(h * 60)]["cells"].append([r, h, *v])
    for (r, n), s in samples.items():
        p = prs.get((r, n))
        if p and p[4] == 0:
            buckets[month_of(p[2])]["samples"].append([r, n, s[0], s[1], p[2], p[3], p[6]])

    os.makedirs(args.data, exist_ok=True)
    changed, idx_months = [], []
    for mm, b in zip(months, buckets):
        b["prs"].sort(key=lambda a: (a[2], a[0], a[1]))
        b["issues"].sort(key=lambda a: (a[2], a[0], a[1]))
        b["cells"].sort(key=lambda a: (a[1], a[0]))
        b["samples"].sort(key=lambda a: (a[4], a[0], a[1]))
        text = '{"month":"%s",\n%s,\n%s,\n%s,\n%s}\n' % (mm["month"], dump_rows("prs", b["prs"]), dump_rows("issues", b["issues"]), dump_rows("cells", b["cells"]), dump_rows("samples", b["samples"]))
        path = os.path.join(args.data, f"{mm['month']}.json")
        before = open(path).read() if os.path.exists(path) else None
        if before != text:
            with open(path, "w") as f:
                f.write(text)
            changed.append(f"{mm['month']}.json")
        inm = lambda t: max(0, mm["m0"]) <= t < mm["m1"]   # 起点が月の途中でも、起点より前は数えない
        kpi = {
            "pr_created": sum(1 for p in prs.values() if inm(p[2])),
            "pr_merged": sum(1 for p in prs.values() if p[4] == 0 and inm(p[3])),
            "pr_closed": sum(1 for p in prs.values() if p[4] == 3 and inm(p[3])),
            "issues_created": sum(1 for i in issues.values() if inm(i[2])),
            "issues_closed": sum(1 for i in issues.values() if i[4] and inm(i[3])),
            "commits_direct": sum(v[0] for (r, h), v in cells.items() if inm(h * 60)),
            "commits_bot": sum(v[1] for (r, h), v in cells.items() if inm(h * 60)),
            "commits_pr": sum(v[2] for (r, h), v in cells.items() if inm(h * 60)),
        }
        idx_months.append({"month": mm["month"], "complete": end_min >= mm["m1"], "kpi": kpi, "bytes": len(text.encode()),
                           "sha1": hashlib.sha1(text.encode()).hexdigest()[:12]})

    # ---- index.json
    for i, r in enumerate(repos):
        r.update({"pr_created": 0, "pr_merged": 0, "issues_created": 0, "commits": 0})
    for p in prs.values():
        if p[2] >= 0:
            repos[p[0]]["pr_created"] += 1
        if p[4] == 0 and p[3] >= 0:
            repos[p[0]]["pr_merged"] += 1
    for i in issues.values():
        if i[2] >= 0:
            repos[i[0]]["issues_created"] += 1
    for (r, h), v in cells.items():
        if h >= 0:
            repos[r]["commits"] += sum(v)

    ours = {
        "prs_created": sum(1 for p in prs.values() if p[2] >= 0),
        "prs_merged": sum(1 for p in prs.values() if p[4] == 0 and p[3] >= 0),
        "issues_created": sum(1 for i in issues.values() if i[2] >= 0),
        "issues_closed": sum(1 for i in issues.values() if i[4] and i[3] >= 0),
        "prs_open": sum(1 for p in prs.values() if p[4] in (1, 2)),
        "issues_open": sum(1 for i in issues.values() if i[4] == 0),
        "commits": sum(sum(v) for (r, h), v in cells.items() if h >= 0),
    }
    gh = load(os.path.join(args.raw, "verify.json"), None)
    labels = {"prs_created": "PR 作成（起点以降）", "prs_merged": "PR マージ（起点以降）", "issues_created": "Issue 起票（起点以降）", "issues_closed": "Issue クローズ（起点以降）",
              "commits": "既定ブランチのコミット（起点以降）"}
    verify = [{"key": k, "label": labels[k], "ours": ours[k], "github": (gh or {}).get(k)} for k in labels] if gh else (old or {}).get("meta", {}).get("verify", [])
    if not gh:
        for v in verify:
            v["ours"] = ours.get(v["key"], v.get("ours"))

    pending = []
    for p in prs.values():
        sample_due = p[4] == 0 and p[1] % SAMPLE_MOD == 0 and (p[0], p[1]) not in samples
        if p[14] < 2 or sample_due:
            pending.append([p[2], repos[p[0]]["name"], p[1], 1 if sample_due else 0])
    pending.sort(reverse=True)
    os.makedirs(args.raw, exist_ok=True)
    with open(os.path.join(args.raw, "pending.json"), "w") as f:
        json.dump([x[1:] for x in pending], f)

    have = sum(1 for p in prs.values() if p[7] >= 0)
    index = {
        "meta": {"login": login, "display_name": CFG.get("display_name") or login, "redacted": False,
                 "tz_offset_min": CFG["tz_offset_min"], "tz_label": CFG["tz_label"], "tz_name": CFG["tz_name"],
                 "epoch": epoch, "end_min": end_min, "collected_at": end_dt.isoformat(timespec="seconds"),
                 "details_have": have, "details_total": len(prs), "details_pending": len(pending), "verify": verify,
                 "skipped": meta_raw.get("commit_failed", [])},
        "agents": [{"key": k, "label": l} for k, l in AGENTS],
        "kinds": [{"key": k, "label": l, "ops": o} for k, l, o in KINDS],
        "repos": repos,
        "months": idx_months,
    }
    text = json.dumps(index, ensure_ascii=False, indent=1) + "\n"
    with open(os.path.join(args.data, "index.json"), "w") as f:
        f.write(text)

    # ---- 検算
    errs = []
    if sum(m["kpi"]["pr_created"] for m in idx_months) != ours["prs_created"]:
        errs.append("月次の PR 作成の合計が台帳と合わない")
    if sum(len(b["prs"]) for b in buckets) != len(prs) or sum(len(b["issues"]) for b in buckets) != len(issues):
        errs.append("月別ファイルの行数が台帳と合わない")
    if len(prs) < n_old:
        errs.append("PR の件数が前回より減った")
    for v in verify:
        if v.get("github") is not None and v["key"] in ("prs_created", "issues_created") and abs(v["ours"] - v["github"]) > max(30, v["github"] * .01):
            errs.append(f"{v['label']}: 集計 {v['ours']} と GitHub 検索 {v['github']} の差が大きい")
    print(json.dumps({"ok": not errs, "errors": errs, "changed": changed + ["index.json"], "prs": len(prs), "issues": len(issues),
                      "cells": len(cells), "details_have": have, "details_pending": len(pending), "ours": ours,
                      "github": {v["key"]: v.get("github") for v in verify}, "end": end_dt.isoformat(timespec="minutes")}, ensure_ascii=False, indent=1))
    sys.exit(0 if not errs else 2)


if __name__ == "__main__":
    main()
