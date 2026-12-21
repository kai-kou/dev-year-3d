#!/usr/bin/env python3
"""公開する前の確認。伏せた写し（--dir）に、元の台帳（--src）の非公開リポジトリ名やタイトル、秘密らしい文字列が残っていないかを調べる。

    python3 tools/check_public.py --src data --dir public/data

見つかったら終了コード 1 で一覧を出す。見つからなくても、最後は人の目で確かめること。
"""
import argparse
import glob
import json
import os
import re
import sys

SECRET = re.compile(r"(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="data", help="元の台帳")
    ap.add_argument("--dir", default="public/data", help="公開する写し")
    ap.add_argument("--extra", nargs="*", default=[], help="ほかに出てきてはいけない語")
    args = ap.parse_args()

    src = json.load(open(os.path.join(args.src, "index.json"), encoding="utf-8"))
    private = [r["name"] for r in src["repos"] if r.get("private", True)]
    titles = set()
    pidx = {i for i, r in enumerate(src["repos"]) if r.get("private", True)}
    for path in glob.glob(os.path.join(args.src, "20*.json")):
        for p in json.load(open(path, encoding="utf-8")).get("prs", []):
            if p[0] in pidx and len(p[11]) >= 12:
                titles.add(p[11])
    words = [w for w in private if len(w) >= 3] + list(args.extra)
    found = []
    for path in sorted(glob.glob(os.path.join(args.dir, "**", "*"), recursive=True)):
        if not os.path.isfile(path):
            continue
        text = open(path, encoding="utf-8", errors="replace").read()
        for w in words:
            if re.search(r"(?<![A-Za-z0-9_-])" + re.escape(w) + r"(?![A-Za-z0-9_-])", text):
                found.append((path, "非公開リポジトリ名", w))
        for t in titles:
            if t in text:
                found.append((path, "非公開リポジトリの PR タイトル", t[:40]))
        for m in SECRET.findall(text):
            found.append((path, "秘密らしい文字列", m[:12] + "…"))
        for m in set(EMAIL.findall(text)):
            found.append((path, "メールアドレス", m))
    if found:
        for f in found[:200]:
            print("\t".join(f))
        print(f"見つかった: {len(found)} 件", file=sys.stderr)
        sys.exit(1)
    print(json.dumps({"ok": True, "checked_words": len(words), "checked_titles": len(titles)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
