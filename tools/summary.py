#!/usr/bin/env python3
"""data/ から 1 年の要約を作る。生成 AI に振り返りの文章を書かせるときの入力にする（PR タイトルは含めない）。

    python3 tools/summary.py                          # ledger/（無ければ data/）を読み、JSON を標準出力へ
    python3 tools/summary.py --md                     # Markdown の表で

指標の読み方は docs/metrics.md。DORA の指標は GitHub の記録で代用した参考値。
"""
import argparse
import datetime as dt
import json
import os
import statistics as st

BENCH_H = [24, 168, 720]          # DORA（2024 年の調査）の変更のリードタイムの区分: Elite / High / Medium の上限（時間）
AI = {"claude", "codex", "cursor", "copilot", "other"}
REVERT = ("revert", "hotfix", "切り戻し", "ロールバック")


def q(a, p):
    return sorted(a)[min(len(a) - 1, int(len(a) * p))] if a else None


def tier(h):
    if h is None:
        return None
    return "Elite" if h < BENCH_H[0] else "High" if h < BENCH_H[1] else "Medium" if h < BENCH_H[2] else "Low"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="ledger" if os.path.isdir("ledger") else "data")
    ap.add_argument("--md", action="store_true")
    args = ap.parse_args()
    idx = json.load(open(os.path.join(args.data, "index.json"), encoding="utf-8"))
    m = idx["meta"]
    tz = dt.timezone(dt.timedelta(minutes=m.get("tz_offset_min", 540)))
    ep = dt.datetime.fromisoformat(m["epoch"]).replace(tzinfo=tz)
    kinds = [k["key"] for k in idx["kinds"]]
    ops = [bool(k["ops"]) for k in idx["kinds"]]
    agents = [a["key"] for a in idx["agents"]]
    prs, issues, cells = [], [], []
    for mm in idx["months"]:
        f = json.load(open(os.path.join(args.data, f"{mm['month']}.json"), encoding="utf-8"))
        prs += f["prs"]
        issues += f["issues"]
        cells += f["cells"]
    days = m["end_min"] // 1440 + 1
    merged = [p for p in prs if p[4] == 0 and p[3] > 0]
    dev = [p for p in merged if not ops[p[6]]]
    lead = [p[3] - p[2] for p in merged]
    lead_dev = [p[3] - p[2] for p in dev]
    merge_days = {p[3] // 1440 for p in merged}
    weeks = max(1, days // 7)
    week_hit = len({d // 7 for d in merge_days if d // 7 < weeks})
    per_day = len(merged) / days
    df = len(merge_days) / days
    df_label = ("オンデマンド（1 日に複数回）" if per_day >= 1 and df >= .5 else "1 日〜1 週間に 1 回" if df >= 1 / 7 or week_hit / weeks >= .8
                else "1 週間〜1 か月に 1 回" if week_hit / weeks >= .25 else "1 か月に 1 回未満")
    revert = sum(1 for p in merged if p[11].lower().startswith(REVERT[:2]) or any(w in p[11] for w in REVERT[2:]))
    fix = sum(1 for p in merged if kinds[p[6]] == "fix")
    sized = [p[7] + p[8] for p in merged if p[7] >= 0]
    created = [p for p in prs if p[2] >= 0]
    ai_n = sum(1 for p in created if agents[p[5]] in AI)
    by_agent = {}
    for p in created:
        by_agent[agents[p[5]]] = by_agent.get(agents[p[5]], 0) + 1
    by_kind = {}
    for p in created:
        by_kind[kinds[p[6]]] = by_kind.get(kinds[p[6]], 0) + 1
    # 活動の時間帯（PR 作成・マージ、Issue 起票・クローズ、直接コミット）
    hours = [0] * 24
    dows = [0] * 7
    g0 = ep.weekday()
    def hit(minute):
        hours[(minute // 60) % 24] += 1
        dows[(minute // 1440 + g0) % 7] += 1
    for p in prs:
        hit(p[2])
        if p[3] > 0:
            hit(p[3])
    for i in issues:
        hit(i[2])
        if i[3] > 0:
            hit(i[3])
    off = sum(hours[h] for h in range(24) if h < 9 or h >= 19) / max(1, sum(hours))
    weekend = (dows[5] + dows[6]) / max(1, sum(dows))
    iss_reach = sum(1 for i in issues if i[7] == 2) / max(1, len(issues))
    open_prs = sum(1 for p in prs if p[4] in (1, 2))
    # 月ごとの推移
    months = [{"month": x["month"], "pr_merged": x["kpi"]["pr_merged"], "pr_created": x["kpi"]["pr_created"]} for x in idx["months"]]
    lt_med_h = q(lead, .5) / 60 if lead else None
    out = {
        "account": m.get("display_name") or m["login"], "period": {"from": m["epoch"], "to": m["collected_at"], "days": days},
        "repos_with_merges": len({p[0] for p in merged}),
        "activity": {"prs_created": len(created), "prs_merged": len(merged), "merged_per_day": round(per_day, 2),
                     "issues_created": sum(1 for i in issues if i[2] >= 0), "issues_closed": sum(1 for i in issues if i[4] and i[3] > 0),
                     "commits_default_branch": sum(c[2] + c[3] + c[4] for c in cells), "commits_bot_status": sum(c[3] for c in cells),
                     "active_days_with_merge": len(merge_days)},
        "dora_proxy": {
            "deployment_frequency": {"label": df_label, "days_with_merge_ratio": round(df, 3), "note": "既定ブランチへの PR マージで代用"},
            "change_lead_time": {"median_hours": round(lt_med_h, 2) if lt_med_h is not None else None, "p90_hours": round(q(lead, .9) / 60, 1) if lead else None,
                                 "tier_2024": tier(lt_med_h), "within_1day": round(sum(1 for v in lead if v < 1440) / max(1, len(lead)), 3),
                                 "note": "PR 作成→マージで代用。DORA は commit→本番デプロイ"},
            "change_fail_rate": {"value": round(revert / max(1, len(merged)), 4), "note": "revert・hotfix の PR の割合で代用"},
            "deployment_rework_rate": {"value": round(fix / max(1, len(merged)), 4), "note": "fix の PR の割合で代用"},
            "failed_deployment_recovery_time": None,
        },
        "space": {
            "activity": "上の activity",
            "efficiency_and_flow": {"lead_median_hours_excluding_ops": round(q(lead_dev, .5) / 60, 2) if lead_dev else None,
                                    "pr_size_median_lines": q(sized, .5), "pr_size_p90_lines": q(sized, .9), "open_prs_now": open_prs,
                                    "ops_share_of_merges": round(1 - len(dev) / max(1, len(merged)), 3)},
            "performance": {"issues_reaching_merged_pr": round(iss_reach, 3)},
            "satisfaction_and_wellbeing": {"note": "データからは測れない。代わりに時間外と週末の活動の割合", "off_hours_share": round(off, 3), "weekend_share": round(weekend, 3)},
            "communication_and_collaboration": {"note": "個人の記録ではレビューが残りにくく、測っていない"},
        },
        "ai_agents": {"share_of_prs_with_ai_signature": round(ai_n / max(1, len(created)), 3), "by_author": dict(sorted(by_agent.items(), key=lambda x: -x[1]))},
        "flow_distribution": dict(sorted(by_kind.items(), key=lambda x: -x[1])),
        "peak": {"hour": hours.index(max(hours)), "dow": "月火水木金土日"[dows.index(max(dows))]},
        "monthly": months,
    }
    if not args.md:
        print(json.dumps(out, ensure_ascii=False, indent=1))
        return
    d = out["dora_proxy"]
    pc = lambda v: "—" if v is None else f"{v * 100:.1f}%"
    print(f"# {out['account']} の開発の 1 年（{m['epoch']} 〜 {m['collected_at'][:10]}）\n")
    print("| 指標 | 値 | 読み方 |\n|---|---|---|")
    print(f"| PR マージ | {out['activity']['prs_merged']:,} 件（1 日 {out['activity']['merged_per_day']} 件） | Activity |")
    print(f"| デプロイ頻度（代用） | {d['deployment_frequency']['label']} | DORA |")
    print(f"| 変更のリードタイム（代用） | 中央値 {d['change_lead_time']['median_hours']} 時間・{d['change_lead_time']['tier_2024']} 帯 | DORA |")
    print(f"| 変更失敗率（代用） | {pc(d['change_fail_rate']['value'])} | DORA |")
    print(f"| 手戻りの割合（代用） | {pc(d['deployment_rework_rate']['value'])} | DORA |")
    print(f"| PR の大きさ | 中央値 {out['space']['efficiency_and_flow']['pr_size_median_lines']} 行 | SPACE: Efficiency and flow |")
    print(f"| Issue がマージに届いた割合 | {pc(out['space']['performance']['issues_reaching_merged_pr'])} | SPACE: Performance |")
    print(f"| 時間外・週末の活動 | {pc(off)}・{pc(weekend)} | SPACE: Satisfaction の手がかり |")
    print(f"| AI エージェントの署名がある PR | {pc(out['ai_agents']['share_of_prs_with_ai_signature'])} | 作成者 |")


if __name__ == "__main__":
    main()
