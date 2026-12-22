# AGENTS.md

このリポジトリは、GitHub の記録から 1 年の開発を 3D で振り返る静的なページ（`index.html`・`app.js`）と、データを集めるスクリプト（`tools/`）でできている。

- 手順の本体は `.agents/skills/dev-year-3d/SKILL.md`（Claude Code 用の `.claude/skills/dev-year-3d/SKILL.md` と同じ内容）。「今年の開発を振り返りたい」と頼まれたら、その手順に沿う。
- ビルドは無い。表示の確認は `python3 tools/demo.py --data demo - ビルドは無い。表示の確認は `python3 tools/demo.py && python3 -m http.server 8000`。- ビルドは無い。表示の確認は `python3 tools/demo.py && python3 -m http.server 8000`。 python3 -m http.server 8000` で http://localhost:8000/?data=demo（data/ は作者の実データなので上書きしない）。
- `ledger/`・`raw/`・`cache/`・`config.json` はコミットしない（非公開リポジトリの名前や PR タイトルが入る）。公開用の `data/` は `bash tools/publish.sh` で作り、`tools/check_public.py` が通ったものだけをコミットする。
- 指標の名前と定義は `docs/metrics.md` に合わせる。特定の商用サービスの名前や数値は持ち込まない。
- 文章は日本語、です・ます調は字幕（`app.js` の `say`）だけ。字幕 1 枚は 30 字前後まで。
- 変更したら `node --check app.js` と、`python3 tools/demo.py --data demo` が終了コード 0 で終わること を確かめる。
