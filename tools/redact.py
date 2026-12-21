#!/usr/bin/env python3
"""公開用の写しを作る。data/（台帳）はそのままにして、伏せた内容を別のディレクトリに書く。

    python3 tools/redact.py --src data --dst public/data
    python3 tools/redact.py --src data --dst public/data --no-titles   # タイトルは全部空にする（おすすめ）
    python3 tools/redact.py --src data --dst public/data --all         # 公開リポジトリの名前も伏せる

伏せるもの:
    - 非公開リポジトリの名前 → private-01 のような通し番号（PR が多い順）
    - 非公開リポジトリの PR タイトル → 空
    - --all のときは公開リポジトリも repo-01 のような番号にし、タイトルを空にする
数値（件数・時刻・行数）はそのまま残す。書いたあと tools/check_public.py で確かめること。
"""
import argparse
import json
import os
import shutil


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="data")
    ap.add_argument("--dst", default="public/data")
    ap.add_argument("--all", action="store_true", help="公開リポジトリも伏せる")
    ap.add_argument("--no-titles", action="store_true", help="公開リポジトリの PR タイトルも空にする（タイトルに非公開の名前が出ることがあるため）")
    ap.add_argument("--name", default=None, help="見出しに出す名前を差し替える（例: someone）")
    args = ap.parse_args()

    idx = json.load(open(os.path.join(args.src, "index.json"), encoding="utf-8"))
    repos = idx["repos"]
    hide = [i for i, r in enumerate(repos) if args.all or r.get("private", True)]
    order = sorted(hide, key=lambda i: (-repos[i].get("pr_created", 0), -repos[i].get("commits", 0), i))
    width = max(2, len(str(len(order))))
    for no, i in enumerate(order, 1):
        repos[i]["name"] = f"{'repo' if args.all else 'private'}-{no:0{width}d}"
        repos[i]["hidden"] = True
        repos[i]["lang"] = None
    hidden = set(hide)
    idx["meta"]["redacted"] = True
    idx["meta"]["skipped"] = []
    if args.name:
        idx["meta"]["display_name"] = args.name
    if args.all and args.name:
        idx["meta"]["login"] = args.name

    if os.path.isdir(args.dst):
        shutil.rmtree(args.dst)
    os.makedirs(args.dst)
    for m in idx["months"]:
        f = json.load(open(os.path.join(args.src, f"{m['month']}.json"), encoding="utf-8"))
        for p in f.get("prs", []):
            if p[0] in hidden or args.no_titles:
                p[11] = ""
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
