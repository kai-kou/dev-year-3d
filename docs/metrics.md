# 指標の定義と、業界標準の枠組みとの対応

dev-year-3d は GitHub の記録（PR・Issue・既定ブランチのコミット）だけで集計する。業界で広く使われる枠組みのうち、GitHub の記録から近い値を出せるものを、元の定義との違いを明記したうえで当てている。
数値は **自分の 1 年の傾向を見るための目安** で、他人やチーム、ほかのサービスの数値と比べるためのものではない。

## DORA の指標（Software delivery performance）

DORA（DevOps Research and Assessment）の調査は、ソフトウェアのデリバリーを 5 つの指標で測る。2024 年の調査から、手戻りの割合（deployment rework rate）が 5 つ目として加わった。

| DORA の指標 | 元の定義 | dev-year-3d での代わりの値 | 違い |
|---|---|---|---|
| デプロイ頻度（Deployment frequency） | 変更が本番に届く頻度 | 既定ブランチへの PR のマージの頻度 | マージ ≠ 本番デプロイ。継続的デプロイなら近い |
| 変更のリードタイム（Change lead time） | コミットから本番デプロイ成功まで | PR 作成からマージまで（中央値） | コミット→PR 作成と、マージ→デプロイの時間を含まない。コミット→PR 作成は 1/7 の標本で別に測る |
| 変更失敗率（Change fail rate） | デプロイのうち本番の障害を起こした割合 | マージした PR のうち revert・hotfix の割合 | 障害の記録ではなく、切り戻しの痕跡で見る |
| 手戻りの割合（Deployment rework rate） | デプロイのうち、バグを直すための計画外のもの | マージした PR のうち fix（修正）の割合 | タイトルの接頭辞からの分類 |
| 障害からの復旧時間（Failed deployment recovery time） | 失敗したデプロイから復旧するまで | 測っていない | 本番の障害記録が GitHub にないため |

### 区分（参考）

変更のリードタイムは、DORA の 2024 年の調査の性能の分け方に当てている。

| 区分 | 変更のリードタイム |
|---|---|
| Elite | 1 日未満 |
| High | 1 日〜1 週間 |
| Medium | 1 週間〜1 か月 |
| Low | 1 か月以上 |

デプロイ頻度は、DORA の調査の選択肢（オンデマンド／1 日〜1 週間に 1 回／1 週間〜1 か月に 1 回／それ未満）にそろえて言い表す。
エージェントや定期実行が作ってすぐマージする PR が多いと、リードタイムは極端に短くなる。「定常運用の PR を除く」に切り替えると、人の判断が入る PR に近い値になる。

## SPACE（開発者の生産性の 5 つの観点）

SPACE は、開発者の生産性を 1 つの数字で測らず、5 つの観点を組み合わせて見るための枠組み（Forsgren ほか, 2021）。GitHub の記録で測れるのは一部だけなので、測れない観点は測れないと書く。

| 観点 | dev-year-3d で見るもの |
|---|---|
| Satisfaction and well-being（満足と健康） | データからは測れない。手がかりとして、9〜19 時の外と土日の活動の割合を出す |
| Performance（成果） | 起票した Issue がマージ済みの PR に届いた割合 |
| Activity（活動） | PR・Issue・コミットの件数、日ごとのマージ、稼働地形 |
| Communication and collaboration（協働） | 個人の記録ではレビューが残りにくいため測っていない（標本でレビューの有無だけ見る） |
| Efficiency and flow（効率と流れ） | リードタイム、PR の大きさ（変更行数）、期末に開いている PR（仕掛かり） |

Activity の件数だけで成果を語らないこと。SPACE は、少なくとも 3 つの観点を組み合わせて読むことを勧めている。

## フローの見方（仕事の種類の内訳）

PR タイトルの接頭辞（Conventional Commits の `feat:`・`fix:` など）から、仕事を「機能・修正・改善・ドキュメント・コンテンツ制作・定常運用・その他」に分ける。新しい価値・不具合の修正・負債の返済のどこに時間を使ったかの内訳として読む。
定常運用（定期実行が作る PR）は件数を大きく見せるので、成果の量を見るときは除く。

## 作成者（AI エージェントの署名）

PR 本文の署名（例: `Generated with Claude Code`、`Co-Authored-By: Claude`、Codex のリンク）とブランチ名（`claude/`・`codex/` など）から、作成元を推定する。署名のない PR は「署名なし」で、手作業とは限らない。判定の規則は `tools/collect.py` の `AGENT_PATTERNS` と `tools/aggregate.py` の `agent_of`。

## 測っていないもの

- レビューとアプルーブの区間（個人アカウントでは作成もレビューも同じ名義になり、承認が記録されないことが多い）
- 本番へのデプロイの記録と障害からの復旧時間
- 既定ブランチに入っていないコミット、コメントの時刻

## 出典

- DORA: [DORA's software delivery performance metrics](https://dora.dev/guides/dora-metrics/)、[A history of DORA's software delivery metrics](https://dora.dev/guides/dora-metrics/history/)
- DORA: Accelerate State of DevOps Report 2024（Google Cloud）
- SPACE: Nicole Forsgren, Margaret-Anne Storey, Chandra Maddila, Thomas Zimmermann, Brian Houck, Jenna Butler. "The SPACE of Developer Productivity." ACM Queue 19(1), 2021
