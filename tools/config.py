"""設定の読み込み。リポジトリ直下の config.json（無ければ config.example.json の既定値）を読む。

    {
      "login": "your-github-login",      # 対象のアカウント（ユーザーか Organization）
      "owner_type": "user",              # "user" か "org"
      "epoch": "2026-01-01",             # 集計の起点（下の時刻帯での日付）
      "tz_offset_min": 540, "tz_label": "JST", "tz_name": "Asia/Tokyo",
      "display_name": "",                # 画面の見出しに出す名前（空ならログイン名）
      "ops_tags": [...], "content_tags": [...]   # PR タイトルの [タグ] を定常運用・コンテンツ制作に振り分ける正規表現
    }
"""
import datetime as dt
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULTS = {
    "login": "",
    "owner_type": "user",
    "epoch": "2026-01-01",
    "tz_offset_min": 540,
    "tz_label": "JST",
    "tz_name": "Asia/Tokyo",
    "display_name": "",
    "ops_tags": [r"hourly.*", "daily", "weekly", "ops", "routine", "chore", "state", "cron", "heartbeat", "metrics",
                 "dashboard", "deps", "release", r"\d{1,2}:\d{2}.*", "記録", "運用", "定常"],
    "content_tags": ["content", "blog", "post", "article", "video", "book", "docs-content", "記事", "動画"],
}


def load_config(path=None):
    cfg = dict(DEFAULTS)
    for p in ([path] if path else [os.path.join(ROOT, "config.json"), os.path.join(ROOT, "config.example.json")]):
        if p and os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                cfg.update({k: v for k, v in json.load(f).items() if not k.startswith("_")})
            break
    if os.environ.get("DEVYEAR_LOGIN"):
        cfg["login"] = os.environ["DEVYEAR_LOGIN"]
    return cfg


def tzinfo(cfg):
    return dt.timezone(dt.timedelta(minutes=int(cfg.get("tz_offset_min", 540))))


def qualifier(cfg):
    """検索 API の対象指定。ユーザーなら user:、Organization なら org:。"""
    return f"{'org' if cfg.get('owner_type') == 'org' else 'user'}:{cfg['login']}"
