#!/usr/bin/env bash
# 公開用の data/ を作る: 台帳 ledger/ から非公開リポジトリの名前と PR タイトルを伏せた写しを作り、残っていないか確かめる。
# 公開リポジトリの名前も伏せたいときは: bash tools/publish.sh --all
set -euo pipefail
cd "$(dirname "$0")/.."
python3 tools/redact.py --src ledger --dst data --no-titles "$@"
python3 tools/check_public.py --src ledger --dir data
echo "data/ を確かめてからコミットしてください（http://localhost:8000/ で表示、伏せる前は ?data=ledger）"
