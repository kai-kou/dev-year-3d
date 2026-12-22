#!/usr/bin/env python3
"""公開用の写しを作る。data/（台帳）はそのままにして、伏せた内容を別のディレクトリに書く。

    python3 tools/redact.py --src data --dst public/data
    python3 tools/redact.py --src data --dst public/data --no-titles   # タイトルは全部空にする（おすすめ）
    python3 tools/redact.py --src data --dst public/data --all         # 公開リポジトリの名前も伏せる

伏せるもの:
    - 非公開リポジトリの名前 → private-01 のような通し番号（PR が多い順）
    - 非公開リポジトリの PR タイトル → 空（revert・hotfix の PR だけ "revert" を残し、変更失敗率の代わりの値を出せるようにする）
    - 伏せたリポジトリの PR・Issue の番号 → リポジトリごとに無作為に振り直した番号（元の番号・順番とは対応しない。--keep-numbers で元のまま）
--state を付けると、リポジトリの番号の割り当てと番号を振り直す鍵をそのディレクトリに保存し、毎日更新しても同じ番号になる。
そのディレクトリは公開しない場所（台帳と同じ非公開の側）に置くこと。
    - --all のときは公開リポジトリも repo-01 のような番号にし、タイトルを空にする
数値（件数・時刻・行数）はそのまま残す。書いたあと tools/check_public.py で確かめること。
"""
import argparse
import hashlib
import hmac
import json
import os
import random
import re
import shutil

# 変更失敗率の代わりの値に使う判定（app.js・summary.py と同じ）。タイトルを空にする前に判定し、当てはまる PR だけ "revert" を残す
REVERT = re.compile(r"^revert\b|^\[?hotfix|切り戻し|ロールバック", re.I)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="data")
    ap.add_argument("--dst", default="public/data")
    ap.add_argument("--all", action="store_true", help="公開リポジトリも伏せる")
    ap.add_argument("--no-titles", action="store_true", help="公開リポジトリの PR タイトルも空にする（タイトルに非公開の名前が出ることがあるため）")
    ap.add_argument("--keep-numbers", action="store_true", help="PR・Issue の番号を元のままにする（既定は、伏せたリポジトリごとに無作為に振り直す）")
    ap.add_argument("--state", default=None, help="日をまたいで伏せ方をそろえるための状態を置くディレクトリ（公開しない場所）。"
                    "repo-map.json（元の名前→番号）と number-key.txt（番号を振り直す鍵）を読み書きする")
    ap.add_argument("--name", default=None, help="見出しに出す名前を差し替える（例: someone）")
    args = ap.parse_args()

    idx = json.load(open(os.path.join(args.src, "index.json"), encoding="utf-8"))
    repos = idx["repos"]
    hide = [i for i, r in enumerate(repos) if args.all or r.get("private", True)]
    order = sorted(hide, key=lambda i: (-repos[i].get("pr_created", 0), -repos[i].get("commits", 0), i))
    orig = {i: repos[i]["name"] for i in hide}
    prefix = "repo" if args.all else "private"
    key = None
    if args.state:
        # 番号の割り当てを保存して、毎日の更新で repo-NN が入れ替わらないようにする。新しいリポジトリは末尾に足す
        os.makedirs(args.state, exist_ok=True)
        mp_path, key_path = os.path.join(args.state, "repo-map.json"), os.path.join(args.state, "number-key.txt")
        amap = json.load(open(mp_path, encoding="utf-8")) if os.path.exists(mp_path) else {}
        nxt = max([int(v.rsplit("-", 1)[1]) for v in amap.values()] + [0]) + 1
        for i in order:
            if orig[i] not in amap:
                amap[orig[i]] = f"{prefix}-{nxt:02d}"
                nxt += 1
        with open(mp_path, "w", encoding="utf-8") as w:
            w.write(json.dumps(amap, ensure_ascii=False, indent=1, sort_keys=True) + "\n")
        if not os.path.exists(key_path):
            with open(key_path, "w") as w:
                w.write(os.urandom(32).hex() + "\n")
        key = bytes.fromhex(open(key_path).read().strip())
        for i in order:
            repos[i]["name"] = amap[orig[i]]
    else:
        width = max(2, len(str(len(order))))
        for no, i in enumerate(order, 1):
            repos[i]["name"] = f"{prefix}-{no:0{width}d}"
    for i in order:
        repos[i]["hidden"] = True
        repos[i]["lang"] = None
    hidden = set(hide)
    idx["meta"]["redacted"] = True
    idx["meta"]["skipped"] = []
    if args.name:
        idx["meta"]["display_name"] = args.name
    if args.all and args.name:
        idx["meta"]["login"] = args.name

    files = {m["month"]: json.load(open(os.path.join(args.src, f"{m['month']}.json"), encoding="utf-8")) for m in idx["months"]}
    # 伏せたリポジトリの PR・Issue の番号を、作成順の通し番号に振り直す（元の番号から公開リポジトリを突き合わせにくくするため）
    renum = {}
    if not args.keep_numbers:
        seen = {}
        for f in files.values():
            for p in f.get("prs", []):
                if p[0] in hidden:
                    seen.setdefault(p[0], set()).add(p[1])
            for i in f.get("issues", []):
                if i[0] in hidden:
                    seen.setdefault(i[0], set()).add(i[1])
        # 元の番号の順番が残らないよう、リポジトリごとに無作為に並べ替えてから 1 から振る。乱数の種や対応表は保存しない
        rng = random.SystemRandom()
        renum = {}
        for r, ns in seen.items():
            if key is not None:
                # 鍵付きのハッシュで 7 桁の番号にする。同じ PR は毎日同じ番号になり、元の番号や順番とは対応しない
                used, mp = set(), {}
                for n in sorted(ns):
                    salt = 0
                    while True:
                        h = hmac.new(key, f"{orig[r]}#{n}#{salt}".encode(), hashlib.sha256).digest()
                        v = 1_000_000 + int.from_bytes(h[:8], "big") % 9_000_000
                        if v not in used:
                            break
                        salt += 1
                    used.add(v)
                    mp[n] = v
                renum[r] = mp
            else:
                order = sorted(ns)
                rng.shuffle(order)
                renum[r] = {n: k for k, n in enumerate(order, 1)}
    if os.path.isdir(args.dst):
        shutil.rmtree(args.dst)
    os.makedirs(args.dst)
    for m in idx["months"]:
        f = files[m["month"]]
        for p in f.get("prs", []):
            if p[0] in hidden or args.no_titles:
                p[11] = "revert" if REVERT.search(p[11] or "") else ""
            if p[0] in renum:
                mp = renum[p[0]]
                p[1] = mp[p[1]]
                p[12] = [mp[n] for n in (p[12] or []) if n in mp] or 0
        for i in f.get("issues", []):
            if i[0] in renum:
                i[1] = renum[i[0]][i[1]]
        for s in f.get("samples", []):
            if s[0] in renum and s[1] in renum[s[0]]:
                s[1] = renum[s[0]][s[1]]
        text = '{"month":"%s",\n%s}\n' % (m["month"], ",\n".join(
            f'"{k}":[\n' + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in f.get(k, [])) + "\n]"
            for k in ("prs", "issues", "cells", "samples")))
        with open(os.path.join(args.dst, f"{m['month']}.json"), "w", encoding="utf-8") as w:
            w.write(text)
    with open(os.path.join(args.dst, "index.json"), "w", encoding="utf-8") as w:
        w.write(json.dumps(idx, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({"repos": len(repos), "hidden": len(hide), "dst": args.dst}, ensure_ascii=False))


if __name__ == "__main__":
    main()
