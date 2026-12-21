#!/usr/bin/env bash
# 2 回目から: 前回の収集日の前日以降に動いた分だけを取り込む。
set -euo pipefail
cd "$(dirname "$0")/.."
python3 tools/collect.py daily --data ledger --out raw
python3 tools/aggregate.py --raw raw --data ledger --cache cache/details.json >/dev/null || true
python3 tools/collect.py details --out raw --cache cache/details.json --budget 3000 --rps 5 --workers 6 --max-minutes 15
python3 tools/aggregate.py --raw raw --data ledger --cache cache/details.json
