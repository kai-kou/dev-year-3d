#!/usr/bin/env bash
# 初回（または取り直し）: 起点から全部集めて ledger/（台帳）を作る。config.json の login と epoch を使う。
set -euo pipefail
cd "$(dirname "$0")/.."
EPOCH=$(python3 -c 'import sys; sys.path.insert(0,"tools"); from config import load_config; print(load_config()["epoch"])')
python3 tools/collect.py items   --since "$EPOCH" --out raw
python3 tools/collect.py commits --since "$EPOCH" --out raw
python3 tools/collect.py verify  --since "$EPOCH" --out raw
python3 tools/aggregate.py --raw raw --data ledger --cache cache/details.json >/dev/null || true
python3 tools/collect.py details --out raw --cache cache/details.json --budget 4000 --rps 5 --workers 6 --max-minutes 30
python3 tools/aggregate.py --raw raw --data ledger --cache cache/details.json
