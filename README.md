# dev-year-3d

**GitHub の 1 年を、3D の年表と字幕で振り返る。**

PR・Issue・コミットを 1 年分集めて、1 月から今までを 1 枚の盤に並べ、数字を 1 つずつ字幕で読み上げるダッシュボードを作る。スマホの縦画面いっぱいで「物語」として流れ、そのまま画面録画すれば振り返り動画になる。
指標は DORA（デプロイ頻度・変更のリードタイム・変更失敗率・手戻りの割合）と SPACE の観点で読めるようにしてある。

- 自分の GitHub アカウント（または Organization）で、誰でも手元で再現できる
- Claude Code・Codex 用のスキル定義付き。「今年の開発を振り返りたい」と頼めば、集計から振り返りの文章まで進む
- サーバーもビルドも不要。静的なファイルだけなので GitHub Pages などにそのまま置ける
- 非公開リポジトリの名前や PR タイトルを伏せた公開用データを作る道具と、出す前の確認の道具がある

> 同梱の `data/` は作者（kai-kou）の 2026 年の実データ。リポジトリ名と PR・Issue の番号は振り直し、PR タイトルは空にしてある。`python3 -m http.server 8000` で http://localhost:8000/ を開くと見られる（末尾に `#play` で自動再生）。架空のデータで試すなら `python3 tools/demo.py`。

## 何が見えるか

| 場面 | 見えること |
|---|---|
| コミットの氷山 | 既定ブランチのコミットを水面の上（PR のマージ・直接コミット）と下（ボットの自動記録）に分ける |
| 日ごとのマージ | 1 マス 1 日の盤。最も多い日、マージが途切れなかった最長の日数 |
| マージまでの粒 | マージした PR を 1 粒ずつ、作成からマージまでの時間で積んだ山。DORA の区分（1 日・1 週間・1 か月）を境に色を変える |
| マージの時計盤 | マージした時刻を 24 時間の文字盤に並べる |
| 稼働地形・曜日と時刻 | 1 年 × 24 時間の活動の地形。時間外と週末の割合 |
| リポジトリ × 月 | どこにいつ力を入れたか |
| 仕事の種類 | 機能・修正・改善・ドキュメント・定常運用などの内訳 |
| 作成者 | AI エージェント（Claude・Codex・Cursor・Copilot など）の署名がある PR の割合 |
| Issue の行き先 | 起票した Issue がマージ済みの PR に届いた割合 |
| PR の大きさ | 変更行数とリードタイムの関係 |

所見（「マージの 18% は定常運用の PR」など）は、集計値から毎回同じ規則で書き直される。指標の定義と、元の枠組みとの違いは [docs/metrics.md](docs/metrics.md)。

## 使い方

必要なもの: Python 3.9 以上、[GitHub CLI](https://cli.github.com/)（`gh auth login` 済み）。追加のライブラリは要らない。

```bash
git clone https://github.com/kai-kou/dev-year-3d.git
cd dev-year-3d
cp config.example.json config.json      # login を自分のアカウントに書き換える
bash tools/full.sh                       # 初回は 20〜60 分（PR の数による）
python3 -m http.server 8000              # http://localhost:8000/?data=ledger を開く
```

- 2 回目からは `bash tools/daily.sh` で差分だけを取り込む
- 集めたデータは `ledger/` に入る。非公開リポジトリの名前と PR タイトルを含むので、**コミットしない**（.gitignore 済み）
- 1 回で取り切れなかった PR の詳細（変更行数）は、次の実行で新しい順に埋まる
- Organization を対象にするときは `config.json` の `owner_type` を `org` にする

### Claude Code・Codex で

このリポジトリを開いて「今年の開発を振り返りたい」と頼む。スキル定義（`.claude/skills/dev-year-3d/SKILL.md`、Codex は `.agents/skills/dev-year-3d/SKILL.md`）に沿って、設定・集計・表示・振り返りの文章までを進める。

### ChatGPT など、チャットだけで

`python3 tools/summary.py` が 1 年の要約を JSON で出す（PR タイトルやリポジトリ名は入らない）。それを [prompts/retrospective.md](prompts/retrospective.md) のプロンプトと一緒に渡すと、DORA と SPACE の観点で振り返りを書いてくれる。

### 公開する

```bash
bash tools/publish.sh          # ledger/ から、非公開リポジトリ名を private-01 などに、PR タイトルを空にした data/ を作り、確認する
bash tools/publish.sh --all    # 公開リポジトリの名前も伏せる
```

`tools/check_public.py` は、非公開リポジトリの名前・その PR タイトル・トークンらしい文字列・メールアドレスが残っていないかを調べる。通ったあとも、公開する前に自分の目で確かめること。
GitHub Pages なら、リポジトリの Settings → Pages で main ブランチの `/`（root）を選ぶ。

## 読み方の注意

- DORA の値は、本番へのデプロイではなく **GitHub の記録で代用した参考値**。他人やチームと比べるためではなく、自分の 1 年の傾向を見るための目安
- エージェントや定期実行が作ってすぐマージする PR が多いと、件数は大きく、リードタイムは極端に短く見える。「定常運用の PR を除く」で切り替えて確かめる
- 作成者（AI エージェント）の判定は署名とブランチ名からの推定
- 公開用データ（`tools/redact.py`）は PR タイトルを空にするが、revert・hotfix にあたる PR だけは印を残すので、変更失敗率の代わりの値はそのまま出る。伏せたリポジトリの PR・Issue の番号は、元の番号とも順番とも対応しないように無作為に振り直す。時刻は分単位で残るので、公開リポジトリは時刻からたどれることがある

## 構成

| パス | 役割 |
|---|---|
| `index.html`・`app.js` | 表示（three.js を CDN から読む）。集計は画面側で行う |
| `data/` | 公開用のデータ（同梱は作者の実データを伏せたもの） |
| `tools/collect.py` | GitHub の REST と検索 API から集める（GraphQL は使わない） |
| `tools/aggregate.py` | 集めたものを月ごとの台帳にまとめ、件数を GitHub の検索と突き合わせる |
| `tools/summary.py` | 1 年の要約（DORA・SPACE の指標）を JSON か Markdown で出す |
| `tools/redact.py`・`tools/check_public.py`・`tools/publish.sh` | 公開用に伏せる・確かめる |
| `tools/demo.py` | 架空のデータを作る |
| `docs/metrics.md` | 指標の定義と出典 |

## English

dev-year-3d turns a year of your GitHub activity (PRs, issues, commits) into a 3D timeline with captions, readable through DORA metrics and the SPACE framework. Run `python3 tools/demo.py && python3 -m http.server 8000` to see a demo, or follow the steps above with `gh` authenticated. The UI is in Japanese for now.

## License

MIT
