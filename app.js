/* dev-year-3d: 表示。データは data/index.json と data/YYYY-MM.json から読み、集計はすべてこのファイルで行う。
   期間・リポジトリ・定常運用の除外を切り替えるたびに、台帳（PR・Issue）から数え直す。
   立体は 2 種類。年表の盤（区画 = ISL）と、1 つの事実を 1 つの形で見せる舞台（氷山・時計盤・粒 = STG）。 */
(() => {
'use strict';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const el = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const k in (attrs || {})) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'cls') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); }
  for (const c of kids) if (c != null) e.append(c);
  return e;
};
const put = (p, ...kids) => { kids.forEach(c => { if (c != null) p.append(c); }); return p; };
const fmt = n => n == null || !isFinite(n) ? '—' : Math.round(n).toLocaleString('ja-JP');
const fm = m => m == null || !isFinite(m) ? '—' : m < 1 ? '1 分未満' : m < 90 ? Math.round(m) + ' 分' : m < 2880 ? (m / 60).toFixed(1) + ' 時間' : (m / 1440).toFixed(1) + ' 日';
const pc = v => v == null || !isFinite(v) ? '—' : (v > 0 && v < .01 ? '1% 未満' : Math.round(v * 100) + '%');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = t => 1 - Math.pow(1 - t, 3);
const quant = (sorted, q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : null;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const deskMQ = matchMedia('(min-width:1000px) and (min-height:540px)');
let storyMode = false;                 // 広い画面でも物語で見る
const isDesk = () => deskMQ.matches && !storyMode && !document.documentElement.classList.contains('no3d');

const DOW = ['月', '火', '水', '木', '金', '土', '日'];
const STATE = ['マージ済み', 'レビュー可', 'Draft', 'マージせずクローズ'], STATE_C = ['merged', 'open', 'draft', 'closed'];
const LEAD_E = [1, 5, 15, 60, 180, 540, 1440, 10080, 43200, Infinity], LEAD_L = ['〜1分', '〜5分', '〜15分', '〜1時間', '〜3時間', '〜9時間', '〜1日', '〜1週間', '〜1か月', '1か月〜'];
const SIZE_E = [10, 50, 200, 1000, Infinity], SIZE_L = ['〜10 行', '〜50 行', '〜200 行', '〜1000 行', '1000 行〜'];
const LC_E = [5, 60, 1440, 10080, Infinity], LC_L = ['〜5分', '〜1時間', '〜1日', '〜1週間', '1週間〜'];
const GR_E = [2, 11, 61, 1440, 10080, 43200, Infinity], GR_L = ['〜1分', '〜10分', '〜1時間', '〜1日', '〜1週間', '〜1か月', '1か月〜'], GR_T = ['1 分以内', '1〜10 分', '10 分〜1 時間', '1 時間〜1 日', '1 日〜1 週間', '1 週間〜1 か月', '1 か月以上'];   // 粒の山の区切り（分）
const BENCH = [24, 168, 720];   // DORA（2024 年の調査）の変更のリードタイムの区分: Elite 1 日未満・High 1 週間未満・Medium 1 か月未満（時間）。ここでは PR 作成→マージを代わりに当てる
const AI_AGENTS = ['claude', 'codex', 'cursor', 'copilot', 'other'];
const AGENT_C = { claude: 'c7', codex: 'c2', cursor: 'c3', copilot: 'c1', devin: 'c5', gemini: 'c4', bot: 'bot', unknown: 'closed' };
const KIND_C = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
const ISS_ST = [['マージ済みの PR に到達', 'merged', 1.9], ['PR はあるが未マージ', 'open', 1.3], ['PR なしで完了', 'closed', .9], ['見送り', 'none', .35], ['未クローズ・PR なし', 'draft', .14]];
const SECS = [
  { k: 'sky', t: '日ごとのマージ' }, { k: 'terrain', t: '稼働地形' }, { k: 'city', t: 'リポジトリ × 月' }, { k: 'lead', t: 'リードタイム' }, { k: 'kinds', t: '仕事の種類' },
  { k: 'agents', t: '作成者' }, { k: 'issue', t: 'Issue の行き先' }, { k: 'size', t: 'PR の大きさ' }, { k: 'week', t: '曜日と時刻' },
  { k: 'berg', t: 'コミットの氷山', stage: true }, { k: 'clock', t: 'マージの時計盤', stage: true }, { k: 'grain', t: 'マージまでの粒', stage: true }, { k: 'overview', t: '読み取れること' }];
const VIEW = { sky: { az: -.2, pol: 1.04, k: .88 }, terrain: { az: -.22, pol: .92, k: .88 }, city: { az: -.3, pol: .86, k: .94 }, lead: { az: -.28, pol: .9, k: .9 }, kinds: { az: -.22, pol: .98, k: .88 },
  agents: { az: -.22, pol: 1.0, k: .88 }, issue: { az: -.34, pol: .78, k: 1.05 }, size: { az: .5, pol: .9, k: 1.1 }, week: { az: -.5, pol: .86, k: 1.08 }, overview: { az: -.2, pol: .8, k: 1 } };

/* ================= データ ================= */
let idx = null, DB = null, A = null;
let EP = 0, endMin = 0, nDays = 0, span = 365, MON = [], dayMonth = null;
const SEL = { month: null, repo: null, noOps: false };
const dateOf = d => new Date(EP + d * 864e5 + TZO);            // JST の日付を UTC のゲッターで読む
const dstr = d => { const t = dateOf(d); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}（${DOW[(d + G0) % 7]}）`; };
const mstr = m => { const t = new Date(EP + m * 6e4 + TZO); return `${t.getUTCMonth() + 1}/${t.getUTCDate()} ${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')}`; };
let G0 = 0;   // 起点の日の曜日（月曜 = 0）
let TZO = 9 * 3600e3, TZL = 'JST', TZN = 'Asia/Tokyo';   // 表示するタイムゾーン（data/index.json の meta.tz_* で上書き）

function buildDB(files) {
  const prs = [], issues = [], cells = [], samples = [];
  files.forEach(f => {
    (f.prs || []).forEach(a => prs.push({ r: a[0], n: a[1], c: a[2], e: a[3], s: a[4], a: a[5], k: a[6], add: a[7], del: a[8], f: a[9], cm: a[10], t: a[11] }));
    (f.issues || []).forEach(a => issues.push({ r: a[0], n: a[1], c: a[2], x: a[3], rs: a[4], a: a[5], sp: a[6], lp: a[7], lm: a[8] }));
    (f.cells || []).forEach(a => cells.push(a));
    (f.samples || []).forEach(a => samples.push({ r: a[0], n: a[1], fc: a[2], nr: a[3], c: a[4], e: a[5], k: a[6] }));
  });
  prs.sort((a, b) => a.c - b.c);
  const m = idx.meta;
  TZO = (m.tz_offset_min == null ? 540 : m.tz_offset_min) * 6e4; TZL = m.tz_label || 'JST'; TZN = m.tz_name || 'Asia/Tokyo';
  EP = Date.parse(m.epoch + 'T00:00:00Z') - TZO; endMin = m.end_min; nDays = Math.floor(endMin / 1440) + 1;
  G0 = (new Date(EP + TZO).getUTCDay() + 6) % 7;
  MON = []; const e0 = new Date(EP + TZO); let y = e0.getUTCFullYear(), mo = e0.getUTCMonth();
  const dayAt = (yy, mm) => Math.round((Date.UTC(yy, mm, 1) - TZO - EP) / 864e5);
  while (dayAt(y, mo) < nDays) { MON.push({ key: `${y}-${String(mo + 1).padStart(2, '0')}`, label: `${mo + 1}月`, y, d0: dayAt(y, mo), d1: dayAt(y, mo + 1) }); mo++; if (mo > 11) { mo = 0; y++; } }
  span = MON[MON.length - 1].d1;
  dayMonth = new Int8Array(span + 1); MON.forEach((mm, i) => { for (let d = mm.d0; d < mm.d1; d++) dayMonth[d] = i; });
  return { prs, issues, cells, samples };
}

/* 選択（期間・リポジトリ・定常運用の除外）に合わせて数え直す */
function compute() {
  const R = SEL.repo, mo = SEL.month == null ? null : MON[SEL.month], nM = MON.length;
  const d0 = mo ? mo.d0 : 0, d1 = mo ? Math.min(mo.d1, nDays) : nDays, m0 = d0 * 1440, m1 = mo ? mo.d1 * 1440 : endMin + 1, mEnd = Math.min(m1, endMin + 1);
  const ops = idx.kinds.map(k => !!k.ops), inP = t => t >= m0 && t < m1;
  const okR = r => R == null || r === R;
  const day = { dev: new Float32Array(nDays), ops: new Float32Array(nDays), created: new Float32Array(nDays), closed: new Float32Array(nDays), issC: new Float32Array(nDays), issX: new Float32Array(nDays), commits: new Float32Array(nDays), nb: new Float32Array(nDays), bt: new Float32Array(nDays) };
  const act = new Float32Array(nDays * 24), bot = new Float32Array(nDays * 24), mergeH = new Float32Array(nDays * 24);
  const mHourTot = new Array(24).fill(0), mHourOps = new Array(24).fill(0), botHour = new Array(24).fill(0), grain = GR_E.map(() => [0, 0]);
  const hit = (arr, m) => { const h = Math.floor(m / 60); if (h >= 0 && h < arr.length) arr[h]++; };
  const repoM = new Map(), repoTot = new Map();
  const leadM = MON.map(() => new Array(LEAD_E.length).fill(0)), agentM = idx.agents.map(() => new Array(nM).fill(0)), kindM = idx.kinds.map(() => new Array(nM).fill(0));
  const sizeLead = SIZE_E.map(() => new Array(LC_E.length).fill(0));
  const k = { prCreated: 0, prMerged: 0, prClosed: 0, prOpen: 0, prDraft: 0, opsMerged: 0, opsCreated: 0, createdMerged: 0, sizeN: 0, lines: 0, add: 0, del: 0, agentKnown: 0, claude: 0, ai: 0, unknownN: 0, fixMerged: 0, revert: 0 };
  const leads = [], leadsDev = [], sizes = [], files = [], inScope = [];
  const band = (v, E) => { let i = 0; while (v >= E[i]) i++; return i; };
  for (const p of DB.prs) {
    if (!okR(p.r) || (SEL.noOps && ops[p.k])) continue;
    inScope.push(p);
    const dc = Math.floor(p.c / 1440);
    if (dc >= 0 && dc < nDays) { day.created[dc]++; hit(act, p.c); agentM[p.a][dayMonth[dc]]++; kindM[p.k][dayMonth[dc]]++; }
    if (inP(p.c)) { k.prCreated++; if (ops[p.k]) k.opsCreated++; if (p.s === 0) k.createdMerged++; const ag = idx.agents[p.a].key; if (ag !== 'unknown' && ag !== 'bot') k.agentKnown++; if (ag === 'claude') k.claude++; if (AI_AGENTS.includes(ag)) k.ai++; if (ag === 'unknown') k.unknownN++; }
    if (p.c < mEnd && (p.e === 0 || p.e >= mEnd)) { k.prOpen++; if (p.s === 2) k.prDraft++; }
    if (p.e <= 0) continue;
    const de = Math.floor(p.e / 1440); if (de < 0 || de >= nDays) continue;
    if (p.s === 0) {
      (ops[p.k] ? day.ops : day.dev)[de]++; hit(act, p.e);
      const me = dayMonth[de], lead = Math.max(0, p.e - p.c);
      if (!repoM.has(p.r)) repoM.set(p.r, new Array(nM).fill(0)); repoM.get(p.r)[me]++;
      leadM[me][band(lead, LEAD_E)]++; const hh = Math.floor(p.e / 60); mergeH[hh]++;
      if (inP(p.e)) {
        mHourTot[hh % 24]++; if (ops[p.k]) mHourOps[hh % 24]++; grain[band(lead, GR_E)][ops[p.k] ? 0 : 1]++;
        k.prMerged++; leads.push(lead); if (ops[p.k]) k.opsMerged++; else leadsDev.push(lead);
        repoTot.set(p.r, (repoTot.get(p.r) || 0) + 1);
        if (/^revert\b|^\[?hotfix|切り戻し|ロールバック/i.test(p.t)) k.revert++; if (idx.kinds[p.k].key === 'fix') k.fixMerged++;
        if (p.add >= 0) { const sz = p.add + p.del; k.sizeN++; k.lines += sz; k.add += p.add; k.del += p.del; sizes.push(sz); files.push(p.f); sizeLead[band(sz, SIZE_E)][band(lead, LC_E)]++; }
      }
    } else if (p.s === 3) { day.closed[de]++; if (inP(p.e)) k.prClosed++; }
  }
  /* Issue */
  const iss = { created: 0, closed: 0, backlog: 0, st: [0, 0, 0, 0, 0], withPR: 0, sp: 0, spN: 0 }, issLead = [], issToMerge = [];
  for (const i of DB.issues) {
    if (!okR(i.r)) continue;
    const dc = Math.floor(i.c / 1440);
    if (dc >= 0 && dc < nDays) { day.issC[dc]++; hit(act, i.c); }
    if (i.x > 0) { const dx = Math.floor(i.x / 1440); if (dx >= 0 && dx < nDays) { day.issX[dx]++; hit(act, i.x); } if (inP(i.x)) { iss.closed++; issLead.push(i.x - i.c); if (i.sp) { iss.sp += i.sp; iss.spN++; } } }
    if (i.c < mEnd && (i.x === 0 || i.x >= mEnd)) iss.backlog++;
    if (inP(i.c)) {
      iss.created++;
      const st = i.lp === 2 ? 0 : i.lp === 1 ? 1 : i.rs === 2 ? 3 : i.rs > 0 ? 2 : 4; iss.st[st]++;
      if (i.lp) iss.withPR++; if (i.lm > 0 && i.lm >= i.c) issToMerge.push(i.lm - i.c);
    }
  }
  /* コミット（PR を経ない直接コミット・ボットの状態記録・PR のスカッシュ） */
  const cm = { direct: 0, bot: 0, pr: 0 };
  for (const c of DB.cells) {
    if (!okR(c[0])) continue; const h = c[1]; if (h < 0 || h >= act.length) continue;
    act[h] += c[2]; bot[h] += c[3]; const dd = Math.floor(h / 24); day.commits[dd] += c[2] + c[3] + c[4]; day.nb[dd] += c[2] + c[4]; day.bt[dd] += c[3];
    if (inP(h * 60)) { cm.direct += c[2]; cm.bot += c[3]; cm.pr += c[4]; botHour[h % 24] += c[3]; }
  }
  /* 期間の断面 */
  const week = DOW.map(() => new Array(24).fill(0)); let off = 0, wk = 0, tot = 0, peakH = 0, peakHi = 0, activeDays = 0, streak = 0, streakE = d0, run = 0, peakDay = d0; const av = [];
  const hourTot = new Array(24).fill(0), dowTot = new Array(7).fill(0);
  for (let d = d0; d < d1; d++) {
    const w = (d + G0) % 7; let dsum = 0;
    for (let h = 0; h < 24; h++) { const v = act[d * 24 + h]; if (!v) continue; av.push(v); week[w][h] += v; hourTot[h] += v; dowTot[w] += v; tot += v; dsum += v; if (h < 9 || h >= 19) off += v; if (w >= 5) wk += v; if (v > peakH) { peakH = v; peakHi = d * 24 + h; } }
    const mg = day.dev[d] + day.ops[d]; if (dsum > 0) activeDays++;
    if (mg > 0) { run++; if (run > streak) { streak = run; streakE = d; } } else run = 0;
    if (mg > day.dev[peakDay] + day.ops[peakDay]) peakDay = d;
  }
  av.sort((a, b) => a - b); leads.sort((a, b) => a - b); leadsDev.sort((a, b) => a - b); sizes.sort((a, b) => a - b); files.sort((a, b) => a - b); issLead.sort((a, b) => a - b); issToMerge.sort((a, b) => a - b);
  const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
  const tierOf = h => h == null ? null : h < BENCH[0] ? 'Elite' : h < BENCH[1] ? 'High' : h < BENCH[2] ? 'Medium' : 'Low';
  const nd = Math.max(1, Math.min(d1, Math.floor(endMin / 1440) + 1) - d0);
  let mFirst = -1; for (let d = d0; d < d1; d++) if (day.dev[d] + day.ops[d] > 0) { mFirst = d; break; }
  /* リポジトリ × 月（全期間のマージ数で上位を選ぶ） */
  const rows = [...repoM.entries()].map(([r, m]) => ({ r, name: idx.repos[r].name, m, total: m.reduce((s, v) => s + v, 0) })).sort((a, b) => b.total - a.total);
  const TOPN = 14, top = rows.slice(0, TOPN), rest = rows.slice(TOPN);
  if (rest.length) top.push({ r: -1, name: `ほか ${rest.length} リポジトリ`, m: MON.map((_, i) => rest.reduce((s, x) => s + x.m[i], 0)), total: rest.reduce((s, x) => s + x.total, 0) });
  const repoRank = [...repoTot.entries()].map(([r, n]) => ({ r, name: idx.repos[r].name, n })).sort((a, b) => b.n - a.n);
  /* 標本（コミット→オープン、レビューの有無） */
  const smp = DB.samples.filter(s => okR(s.r) && inP(s.e) && !(SEL.noOps && ops[s.k])), c2o = smp.filter(s => s.fc != null).map(s => Math.max(0, s.c - s.fc)).sort((a, b) => a - b);
  /* 累計（再生の数字） */
  const cum = { merged: new Float64Array(nDays + 1), issues: new Float64Array(nDays + 1), commits: new Float64Array(nDays + 1) };
  for (let d = 0; d < nDays; d++) { cum.merged[d + 1] = cum.merged[d] + day.dev[d] + day.ops[d]; cum.issues[d + 1] = cum.issues[d] + day.issC[d]; cum.commits[d + 1] = cum.commits[d] + day.commits[d]; }
  Object.assign(k, {
    perDay: k.prMerged / nd, devMerged: k.prMerged - k.opsMerged, opsShare: k.prMerged ? k.opsMerged / k.prMerged : null, mergeRate: k.prCreated ? k.createdMerged / k.prCreated : null,
    leadMed: quant(leads, .5), leadP90: quant(leads, .9), leadMax: leads.length ? leads[leads.length - 1] : null, leadAvg: avg(leads), leadDevMed: quant(leadsDev, .5), leadDevAvg: avg(leadsDev), tier: tierOf(leads.length ? quant(leads, .5) / 60 : null), tierDev: tierOf(leadsDev.length ? quant(leadsDev, .5) / 60 : null),
    within: BENCH.map(b => leads.length ? leads.filter(v => v < b * 60).length / leads.length : null),
    sizeMed: quant(sizes, .5), sizeP90: quant(sizes, .9), filesMed: quant(files, .5),
    off: tot ? off / tot : null, weekend: tot ? wk / tot : null, peakH, peakHi, activeDays, streak, streakS: streakE - streak + 1, streakE, peakDay, nd, actTot: tot, actMed: quant(av, .5),
    overDay: leads.filter(v => v >= BENCH[0] * 60).length, overWeek: leads.filter(v => v >= BENCH[1] * 60).length,
    hourTop: hourTot.indexOf(Math.max(...hourTot)), dowTop: dowTot.indexOf(Math.max(...dowTot)), hourTot, dowTot,
    issLeadMed: quant(issLead, .5), issToMergeMed: quant(issToMerge, .5), issToMergeN: issToMerge.length,
    c2oMed: quant(c2o, .5), c2oN: c2o.length, smpN: smp.length, smpReviewed: smp.filter(s => s.nr > 0).length,
    top3: k.prMerged ? repoRank.slice(0, 3).reduce((s, x) => s + x.n, 0) / k.prMerged : null, reposActive: repoRank.length,
    mHourTot, mHourOps, botHour, mFirst, ringU: mFirst >= 0 && d1 - mFirst > 62 ? 7 : 1,
  });
  /* DORA の指標（GitHub だけで測れる代わりの値。本番のデプロイ記録ではない） */
  let mDays = 0, wk7 = 0, wkHit = 0; for (let d = d0; d < Math.min(d1, nDays); d++) { if (day.dev[d] + day.ops[d] > 0) mDays++; }
  for (let d = d0; d + 7 <= Math.min(d1, nDays); d += 7) { wk7++; let h = 0; for (let e = d; e < d + 7; e++) h += day.dev[e] + day.ops[e]; if (h) wkHit++; }
  const df = mDays / Math.max(1, k.nd), dfL = k.perDay >= 1 && df >= .5 ? 'オンデマンド（1 日に複数回）' : df >= 1 / 7 || (wk7 && wkHit / wk7 >= .8) ? '1 日〜1 週間に 1 回' : wk7 && wkHit / wk7 >= .25 ? '1 週間〜1 か月に 1 回' : '1 か月に 1 回未満';
  k.dora = { df, dfL, mDays, cfr: k.prMerged ? k.revert / k.prMerged : null, rework: k.prMerged ? k.fixMerged / k.prMerged : null, lt: k.leadMed, ltTier: k.tier };
  return { k, iss, cm, day, act, bot, mergeH, grain, leadM, agentM, kindM, sizeLead, week, cityRows: top, repoRank, cum, d0, d1, inScope, label: mo ? `${mo.y} 年 ${mo.label}` : '全期間' };
}

/* ================= 所見（集計値から同じ規則で毎回書き直す） ================= */
function makeFindings() {
  const k = A.k, i = A.iss, cm = A.cm, F = [], add = (anchor, tone, title, body) => F.push({ anchor, tone, title, body });
  if (!k.prCreated && !k.prMerged) { add('sky', 'info', 'この条件に当てはまる PR はない', '期間かリポジトリの絞り込みを変えると表示される。'); return F; }
  add('sky', 'info', `PR のマージは ${fmt(k.prMerged)} 件、1 日あたり ${k.perDay.toFixed(1)} 件`,
    `作成 ${fmt(k.prCreated)} 件のうち ${pc(k.mergeRate)} がマージ済み。期末時点で ${fmt(k.prOpen)} 件が開いたまま（うち Draft ${fmt(k.prDraft)} 件）、マージせずに閉じたのは ${fmt(k.prClosed)} 件。最も多い日は ${dstr(k.peakDay)}の ${fmt(A.day.dev[k.peakDay] + A.day.ops[k.peakDay])} 件、マージが続いた最長は ${k.streak} 日。`);
  if (!SEL.noOps && k.opsShare != null && k.opsMerged > 0)
    add('kinds', k.opsShare >= .3 ? 'warn' : 'info', `マージの ${pc(k.opsShare)} は定常運用の PR`,
      `毎時の状態更新や運用記録のように、定期実行が作ってそのままマージする PR が ${fmt(k.opsMerged)} 件ある。それ以外は ${fmt(k.devMerged)} 件で、1 日あたり ${(k.devMerged / k.nd).toFixed(1)} 件。件数をそのまま成果として読むと大きく見えすぎるため、右上の「定常運用の PR を除く」で切り替えて確かめられる。`);
  if (k.leadMed != null)
    add('lead', k.tier === 'Elite' || k.tier === 'High' ? 'good' : 'warn', `PR 作成からマージまで、中央値 ${fm(k.leadMed)}・平均 ${fm(k.leadAvg)}`,
      `${pc(k.within[0])} が 1 日以内、90% が ${fm(k.leadP90)} 以内にマージされている。中央値を DORA の変更のリードタイムの区分に当てると ${k.tier} 帯（PR 作成→マージで代用した参考値）。${!SEL.noOps && k.leadDevMed != null && k.opsMerged > 0 ? `定常運用を除くと中央値 ${fm(k.leadDevMed)}・平均 ${fm(k.leadDevAvg)}（${k.tierDev} 帯）。` : ''}${k.smpN && k.smpReviewed / k.smpN < .2 ? `標本ではレビューの記録がある PR が ${pc(k.smpReviewed / k.smpN)} しかなく、この速さは人のレビュー待ちが少ないことも映している。` : ''}`);
  if (k.prMerged && k.dora)
    add('lead', 'info', `DORA の指標に当てると: デプロイ頻度は「${k.dora.dfL}」、リードタイムは ${k.tier} 帯`,
      `既定ブランチへのマージをデプロイの代わりに数えた参考値。マージがあった日は ${k.nd} 日中 ${k.dora.mDays} 日。変更失敗率の代わりに切り戻し（revert・hotfix）の割合を見ると ${pc(k.dora.cfr)}、手戻りの割合の代わりに修正（fix）の PR の割合を見ると ${pc(k.dora.rework)}。復旧時間は本番の障害記録がないため測っていない。`);
  if (SEL.repo == null && k.top3 != null && A.repoRank.length > 3)
    add('city', k.top3 >= .8 ? 'warn' : 'info', `上位 3 リポジトリでマージの ${pc(k.top3)}`,
      `${A.repoRank.slice(0, 3).map(r => `${r.name} ${fmt(r.n)} 件`).join('、')}。期間中にマージがあったのは ${A.repoRank.length} リポジトリ。`);
  if (i.created)
    add('issue', i.st[4] / i.created >= .3 ? 'warn' : 'info', `起票した Issue ${fmt(i.created)} 件のうち ${pc(i.st[0] / i.created)} がマージ済みの PR に到達`,
      `PR はあるが未マージが ${fmt(i.st[1])} 件、PR なしで完了が ${fmt(i.st[2])} 件、見送りが ${fmt(i.st[3])} 件、手つかずで開いているのが ${fmt(i.st[4])} 件。期末時点の未クローズは ${fmt(i.backlog)} 件。${k.issLeadMed != null ? `起票からクローズまでの中央値は ${fm(k.issLeadMed)}。` : ''}Issue と PR の対応は番号の参照からの推定。`);
  if (k.actTot)
    add('terrain', k.off >= .5 ? 'warn' : 'info', `活動の ${pc(k.off)} が 9〜19 時の外、${pc(k.weekend)} が土日`,
      `最も多い時間帯は ${k.hourTop} 時台、曜日は${DOW[k.dowTop]}曜。活動があった日は ${k.nd} 日中 ${k.activeDays} 日。定期実行とエージェントが時刻を問わず動くため、人の稼働時間とは一致しない。`);
  const cAll = cm.direct + cm.bot + cm.pr;
  if (cAll && cm.bot / cAll >= .2)
    add('terrain', 'info', `既定ブランチのコミット ${fmt(cAll)} 件のうち ${pc(cm.bot / cAll)} は自動の状態記録`,
      `定期実行のボットなどが状態を書き込むコミットが ${fmt(cm.bot)} 件ある。PR のマージによるコミットは ${fmt(cm.pr)} 件、PR を経ない直接コミットは ${fmt(cm.direct)} 件。稼働地形では系列を分けている。`);
  if (k.prCreated)
    add('agents', 'info', `PR の ${pc(k.ai / k.prCreated)} に AI エージェントの署名`,
      `署名かブランチ名から作成元を判定できた PR は ${pc(k.agentKnown / k.prCreated)}。残りは署名のない PR で、手作業とは限らない。`);
  if (k.sizeN)
    add('size', 'info', `変更行数の中央値は ${fmt(k.sizeMed)} 行、90% が ${fmt(k.sizeP90)} 行以内`,
      `詳細を取得できたマージ済み PR ${fmt(k.sizeN)} 件（期間中のマージの ${pc(k.sizeN / Math.max(1, k.prMerged))}）での値。変更は合計 ${fmt(k.lines)} 行（追加 ${fmt(k.add)}・削除 ${fmt(k.del)}）。未取得の分は定期実行が順に埋める。`);
  return F;
}

/* ================= カード（数字と所見） ================= */
const num = (k, v, unit, s, sw) => { const d = el('div'); const kk = el('div', { cls: 'k' }); if (sw) kk.append(el('i', { style: `background:var(--${sw})` })); kk.append(k); const vv = el('div', { cls: String(v).length > 10 ? 'v sm' : 'v', text: String(v) }); if (unit) vv.append(el('small', { text: unit })); d.append(kk, vv); if (s) d.append(el('div', { cls: 's', text: s, title: s })); return d; };
const nums = (...a) => el('div', { cls: 'nums' }, ...a);
const row = (nm, val, aux, sw) => { const n = el('div', { cls: 'nm', title: nm }); if (sw) n.append(el('i', { style: `background:var(--${sw})` })); n.append(nm); const a = el('div', { cls: 'aux' }); if (aux instanceof Node) a.append(aux); else a.textContent = aux || ''; return el('div', null, n, el('div', { cls: 'val', text: val }), a); };
const TONE = { warn: '注意', good: '良好', info: '事実' };
let FIND = [];
function findingList(anchor, clickable) {
  const fs = FIND.map((f, i) => Object.assign({ i }, f)).filter(f => !anchor || f.anchor === anchor);
  if (!fs.length) return null;
  const ul = el('ul', { cls: 'find' });
  fs.forEach(f => ul.append(el('li', clickable ? { cls: 'go', 'data-go': f.anchor || '', tabindex: '0', title: 'この区画へ寄る' } : null, el('span', { cls: 'tone ' + f.tone, text: `${f.i + 1} ${TONE[f.tone] || ''}` }), el('h3', { text: f.title }), el('p', { text: f.body }))));
  return ul;
}
const seg = (attr, opts, cur, label) => el('div', { cls: 'seg', role: 'group', 'aria-label': label }, ...opts.map(([v, t]) => el('button', { type: 'button', [attr]: v, 'aria-pressed': String(v === cur), text: t })));

/* 更新が止まったら見出しの下に出す。毎日 1 回の更新なので、収集から 36 時間（公開用の伏せたデータは 72 時間）を超えたら「止まっている」とみなす。
   RUN は定期実行が毎回残す tools/last-run.json（無ければ null）。失敗の理由はそこから読む。 */
let RUN = null;
function staleNote() {
  const p = $('#period'); if (!p || !endMin) return; const { scope, stamp } = p.dataset;
  const ageH = (Date.now() - (EP + endMin * 60000)) / 36e5, at = RUN && Date.parse(RUN.at), failed = !!RUN && RUN.result === 'failed' && at > EP + endMin * 60000;
  const lim = idx.meta.redacted ? 72 : 36;   // 公開用（伏せたデータ）は 1 日抜けただけでは警告しない
  if (!(ageH > lim) && !failed) { p.textContent = `${scope}・${stamp}`; return; }
  const b = el('b', { cls: 'stale', text: ageH > lim ? `⚠ 更新停止 ${ageH >= 48 ? Math.floor(ageH / 24) + ' 日' : Math.round(ageH) + ' 時間'}` : '⚠ 自動更新に失敗' });
  if (failed && RUN.reason) b.title = String(RUN.reason).slice(0, 200);
  p.textContent = `${stamp}・${scope}`; p.prepend(b, ' ');   // 止まっているときは、いつの時点かを先に読ませる
}

function renderCards() {
  const k = A.k, i = A.iss, cm = A.cm, m = idx.meta, host = $('#steps'); host.textContent = '';
  const scope = [A.label, SEL.repo == null ? `${idx.repos.length} リポジトリ` : idx.repos[SEL.repo].name]; if (SEL.noOps) scope.push('定常運用を除く');
  Object.assign($('#period').dataset, { scope: scope.join('・'), stamp: `${mstr(endMin)} 時点` }); staleNote();
  $('#who').textContent = `${idx.meta.display_name || idx.meta.login} の開発`; document.title = `${idx.meta.display_name || idx.meta.login} の開発の 1 年 | dev-year-3d`;
  $('#yr').textContent = MON.length ? (MON[0].y === MON[MON.length - 1].y ? String(MON[0].y) : `${MON[0].y}–${MON[MON.length - 1].y}`) : '';
  const kindTot = A.kindM.map((r, ki) => ({ ki, n: SEL.month == null ? r.reduce((s, v) => s + v, 0) : r[SEL.month] })), agentTot = A.agentM.map((r, ai) => ({ ai, n: SEL.month == null ? r.reduce((s, v) => s + v, 0) : r[SEL.month] })).filter(x => x.n).sort((a, b) => b.n - a.n);
  const pd = k.peakDay, mgOf = d => A.day.dev[d] + A.day.ops[d];
  const cards = {
    sky: c => put(c, nums(num('PR マージ', fmt(k.prMerged), '件', `1 日あたり ${k.perDay.toFixed(1)} 件`, 'merged'), num('PR 作成', fmt(k.prCreated), '件', `うちマージ済み ${pc(k.mergeRate)}`), num('最も多い日', fmt(mgOf(pd)), '件', dstr(pd)), num('マージが続いた日数', fmt(k.streak), '日', `活動があった日 ${k.activeDays} / ${k.nd} 日`)), findingList('sky')),
    terrain: c => put(c, el('div', { cls: 'ctl' }, seg('data-metric', [['act', '開発の活動'], ['bot', '自動の状態記録']], G.userMetric, '系列')),
      nums(num('9〜19 時の外', pc(k.off), '', '活動件数の割合'), num('土日', pc(k.weekend), '', '活動件数の割合'), num('1 時間の最大', fmt(k.peakH), '件', k.peakH ? `${dstr(Math.floor(k.peakHi / 24))} ${k.peakHi % 24} 時台` : ''), num('直接コミット', fmt(cm.direct), '件', `自動の状態記録 ${fmt(cm.bot)} 件`, 'bot')), findingList('terrain')),
    city: c => { const l = el('div', { cls: 'list' }); A.repoRank.slice(0, 9).forEach(r => l.append(row(r.name, fmt(r.n), pc(r.n / Math.max(1, k.prMerged))))); put(c, el('div', { cls: 'ctl' }, seg('data-city', [['abs', '件数'], ['rel', 'リポジトリ内の比率']], G.cityMode, '高さ')), l, el('p', { cls: 'note', text: `マージがあったのは ${A.repoRank.length} リポジトリ。「リポジトリ内の比率」は、各リポジトリの最多月を同じ高さにそろえ、いつ動いていたかを見る表示。` }), findingList('city')); },
    lead: c => { const l = el('div', { cls: 'list' }); [['1 日以内', k.within[0], 'Elite'], ['1 週間以内', k.within[1], 'High'], ['1 か月以内', k.within[2], 'Medium']].forEach(([t, v, tr]) => l.append(row(t, pc(v), el('span', { cls: 'chip ' + tr, text: tr }))));
      put(c, nums(num('中央値', fm(k.leadMed), '', 'PR 作成→マージ', 'merged'), num('平均', fm(k.leadAvg), '', k.tier ? `中央値は DORA の ${k.tier} 帯（参考）` : ''), num('90% がこの時間以内', fm(k.leadP90), '', `${fmt(k.prMerged)} 件`), num('Issue 起票→クローズ', fm(k.issLeadMed), '', '中央値')), l);
      if (k.c2oN) c.append(el('p', { cls: 'note', text: `標本 ${fmt(k.smpN)} 件では、最初のコミットから PR 作成までの中央値は ${fm(k.c2oMed)}、レビューの記録があるのは ${pc(k.smpReviewed / k.smpN)}。` }));
      put(c, findingList('lead')); },
    kinds: c => { const l = el('div', { cls: 'list' }), tot = kindTot.reduce((s, x) => s + x.n, 0); kindTot.forEach(x => { if (x.n) l.append(row(idx.kinds[x.ki].label, fmt(x.n), pc(x.n / Math.max(1, tot)), kindColor(x.ki))); }); put(c, l, el('p', { cls: 'note', text: 'PR タイトルの接頭辞からの分類。作成した PR の件数。' }), findingList('kinds')); },
    agents: c => { const l = el('div', { cls: 'list' }), tot = agentTot.reduce((s, x) => s + x.n, 0); agentTot.forEach(x => l.append(row(idx.agents[x.ai].label, fmt(x.n), pc(x.n / Math.max(1, tot)), AGENT_C[idx.agents[x.ai].key] || 'closed'))); put(c, l, el('p', { cls: 'note', text: 'PR 本文の署名とブランチ名からの推定。作成した PR の件数。' }), findingList('agents')); },
    issue: c => { const l = el('div', { cls: 'list' }); ISS_ST.forEach(([t, sw], si) => l.append(row(t, fmt(i.st[si]), pc(i.st[si] / Math.max(1, i.created)), sw)));
      put(c, nums(num('起票', fmt(i.created), '件', `クローズ ${fmt(i.closed)} 件`), num('未クローズ（期末）', fmt(i.backlog), '件', '過去の起票分を含む', 'draft'), num('起票→クローズ', fm(k.issLeadMed), '', '中央値'), num('起票→PR マージ', fm(k.issToMergeMed), '', `中央値・${fmt(k.issToMergeN)} 件`)), l, i.spN ? el('p', { cls: 'note', text: `クローズした Issue のストーリーポイントは合計 ${fmt(i.sp)}（${fmt(i.spN)} 件に付与）。1 週あたり ${fmt(i.sp / Math.max(1, k.nd / 7))} ポイント。` }) : null, findingList('issue')); },
    size: c => put(c, nums(num('変更行数', fmt(k.sizeMed), '行', '中央値（追加＋削除）'), num('ファイル数', fmt(k.filesMed), '', '中央値'), num('合計', fmt(k.lines), '行', `追加 ${fmt(k.add)}・削除 ${fmt(k.del)}`), num('詳細の取得率', pc(k.sizeN / Math.max(1, k.prMerged)), '', `${fmt(k.sizeN)} / ${fmt(k.prMerged)} 件`)), el('p', { cls: 'note', text: '横が変更行数、奥行きがリードタイム、高さが件数。行数は PR 1 件ごとに API を呼ぶため、定期実行が新しい PR から順に取得している。' }), findingList('size')),
    week: c => { const l = el('div', { cls: 'list' }), mx = Math.max(1, ...k.dowTot); DOW.forEach((d, di) => l.append(row(d + '曜', fmt(k.dowTot[di]), pc(k.dowTot[di] / Math.max(1, k.actTot))))); put(c, nums(num('最も多い時間帯', k.actTot ? k.hourTop : '—', '時台', `${fmt(k.hourTot[k.hourTop])} 件`), num('最も多い曜日', k.actTot ? DOW[k.dowTop] : '—', '曜', `${fmt(k.dowTot[k.dowTop])} 件`)), l); },
    berg: c => { const bi = bergInfo(); put(c, nums(num('コミット', fmt(cm.direct + cm.bot + cm.pr), '件', '既定ブランチ'), num('水面の上', fmt(cm.direct + cm.pr), '件', `PR のマージ ${fmt(cm.pr)}・直接 ${fmt(cm.direct)}`, 'merged'), num('水面の下', fmt(cm.bot), '件', `全体の ${pc(cm.bot / Math.max(1, cm.direct + cm.bot + cm.pr))}`, 'hot'), num('水面の下の最大', fmt(bi.max), '件', bi.max ? dstr(bi.peak) : '')),
      el('p', { cls: 'note', text: `柱 1 本が 1 日で、横が週、奥行きが曜日。上へ伸びるのが PR のマージと直接コミット、下へ伸びるのが定期実行のボットなどの自動の状態記録。上下は同じ縮尺。${bi.first >= 0 && bi.first > A.d0 + 6 ? `自動の状態記録は ${md(bi.first)} から増える。` : ''}` })); },
    clock: c => { const l = el('div', { cls: 'list' }); k.mHourTot.map((v, h) => [v, h]).sort((a, b) => b[0] - a[0]).slice(0, 8).forEach(([v, h]) => { if (v) l.append(row(`${h} 時台`, fmt(v), SEL.noOps ? pc(v / Math.max(1, k.prMerged)) : `定常運用 ${pc(k.mHourOps[h] / v)}`)); });
      put(c, l, el('p', { cls: 'note', text: `角度が時刻（JST、上が 0 時で右回り）、内側から外側へ${k.ringU === 7 ? '週' : '日'}が進む。壁の高さはマージした PR の数、床の色は自動の状態記録の数。` })); },
    grain: c => { const l = el('div', { cls: 'list' }); A.grain.forEach((b, bi) => l.append(row(GR_T[bi], fmt(b[0] + b[1]), SEL.noOps ? pc((b[0] + b[1]) / Math.max(1, k.prMerged)) : `定常運用 ${fmt(b[0])}`, bi >= 4 ? 'hot' : 'merged')));
      put(c, nums(num('中央値', fm(k.leadMed), '', 'PR 作成→マージ'), num('1 分以内', pc((A.grain[0][0] + A.grain[0][1]) / Math.max(1, k.prMerged)), '', `${fmt(A.grain[0][0] + A.grain[0][1])} 件`)), l, el('p', { cls: 'note', text: '選んだ期間にマージした PR を、作成からマージまでの時間で分けた件数。' })); },
    overview: c => put(c, nums(num('PR 作成 / マージ', `${fmt(k.prCreated)} / ${fmt(k.prMerged)}`, '', `1 日あたりマージ ${k.perDay.toFixed(1)} 件`), num('リードタイム', fm(k.leadMed), '', `中央値・平均 ${fm(k.leadAvg)}`), num('Issue 起票 / クローズ', `${fmt(i.created)} / ${fmt(i.closed)}`, '', `未クローズ ${fmt(i.backlog)} 件`), num('定常運用の割合', pc(k.opsShare), '', `マージ ${fmt(k.opsMerged)} 件`, 'ops'), num('コミット', fmt(cm.direct + cm.bot + cm.pr), '件', `うち自動の状態記録 ${fmt(cm.bot)}`), num('リポジトリ', fmt(A.repoRank.length), '', 'マージがあった数')), el('h3', { cls: 'apx2', text: 'DORA の指標（GitHub で測れる代わりの値）' }), nums(num('デプロイ頻度', k.dora.dfL, '', '既定ブランチへのマージで代用'), num('変更のリードタイム', fm(k.leadMed), '', k.tier ? `${k.tier} 帯・PR 作成→マージ` : 'PR 作成→マージ'), num('変更失敗率', pc(k.dora.cfr), '', 'revert・hotfix の割合で代用'), num('手戻りの割合', pc(k.dora.rework), '', 'fix の PR の割合で代用')), findingList(null, true)),
  };
  const LEAD = {
    sky: '1 マスが 1 日。横が週、奥行きが曜日、高さがその日にマージした PR の数。下が開発、上の灰色が定常運用。柱を選ぶとその日の PR を表示する。',
    terrain: '横が日、奥行きが時刻（JST）、高さが 1 時間あたりの活動件数。1 年分をそのまま並べた地形。',
    city: '横が月、奥行きがリポジトリ、高さがマージした PR の数。',
    lead: '横が月、奥行きが PR 作成からマージまでの時間の帯、高さはその月のマージに占める割合。細い板は 1 日・1 週間・1 か月の境（DORA の区分）。',
    kinds: '横が月、奥行きが仕事の種類、高さが作成した PR の数。',
    agents: '横が月、奥行きが作成者、高さが作成した PR の数。',
    issue: `選んだ期間に起票した Issue の盤。高いマスほど先まで進んでいる。`,
    size: '選んだ期間にマージした PR を、変更行数とリードタイムで分けた盤。',
    week: '横が曜日、奥行きが時刻（JST）、高さが選んだ期間の活動件数。',
    berg: '既定ブランチのコミットを 1 日ずつ、水面の上と下に分けた立体。',
    clock: 'PR をマージした時刻を、24 時間の文字盤に並べた立体。',
    grain: 'マージした PR を 1 粒ずつ、作成からマージまでの時間ごとに積んだ立体。',
    overview: '集計値から同じ規則で毎回書き直す所見。番号は盤の上の札と対応している。',
  };
  SECS.forEach(s => {
    if (s.stage && !stageOK(s.k)) return;
    const c = el('div', { cls: 'card' });
    if (s.k !== 'overview') c.append(el('button', { cls: 'btn back', type: 'button', 'data-go': '', text: '← 俯瞰に戻る' }));
    c.append(el('h2', { text: s.t }), el('p', { cls: 'lead', text: LEAD[s.k] }));
    if (s.k === 'sky' || s.k === 'terrain') c.append(el('div', { cls: 'dayc', hidden: '' }));
    cards[s.k](c);
    host.append(el('section', { cls: 'step', 'data-sec': s.k }, c));
  });
  renderMethod();
  /* ナビ */
  const nav = $('#nav'); nav.textContent = '';
  nav.append(el('button', { type: 'button', 'data-go': '', 'aria-pressed': 'true', text: '俯瞰' }));
  SECS.forEach(s => { if (s.k !== 'overview' && !(s.stage && !stageOK(s.k))) nav.append(el('button', { type: 'button', 'data-go': s.k, 'aria-pressed': 'false', text: s.t })); });
}
const stageOK = key => key === 'berg' ? A.cm.bot > 0 : A.k.prMerged > 0;
const md = d => { const t = dateOf(d); return `${t.getUTCMonth() + 1}/${t.getUTCDate()}`; };
/* 自動の状態記録が増え始めた日と、最も多い日（選んだ期間の中） */
function bergInfo() { const bt = A.day.bt; let max = 0, peak = A.d0, first = -1; for (let d = A.d0; d < A.d1; d++) if (bt[d] > max) { max = bt[d]; peak = d; } for (let d = A.d0; d < A.d1; d++) if (bt[d] > Math.max(20, max * .005)) { first = d; break; } return { max, peak, first }; }
const kindColor = ki => idx.kinds[ki].ops ? 'ops' : idx.kinds[ki].key === 'other' ? 'none' : KIND_C[idx.kinds.slice(0, ki).filter(x => !x.ops && x.key !== 'other').length % KIND_C.length];

function renderMethod() {
  const m = idx.meta, k = A.k;
  $('#methLead').textContent = `GitHub REST API から ${new Date(m.collected_at).toLocaleString('ja-JP', { timeZone: TZN })} に収集。対象は ${m.login} 配下で ${m.epoch} 以降に push のあった ${idx.repos.length} リポジトリ${idx.meta.redacted ? '（非公開リポジトリの名前とタイトルは伏せてある）' : ''}。日付と時刻は ${TZL}。PR の詳細は ${fmt(m.details_have)} / ${fmt(m.details_total)} 件を取得済み。`;
  const th = (...a) => el('tr', null, ...a.map((t, i) => el('th', i ? { cls: 'n', text: t } : { text: t }))), td = (...a) => el('tr', null, ...a.map((t, i) => el('td', i ? { cls: 'n', text: t } : { text: t })));
  const vt = $('#verTbl'); vt.textContent = ''; vt.append(th('項目', 'このページの集計', 'GitHub 検索の件数'));
  (m.verify || []).forEach(v => vt.append(td(v.label, fmt(v.ours), fmt(v.github))));
  const mt = $('#monTbl'); mt.textContent = ''; mt.append(th('月', 'PR 作成', 'PR マージ', 'Issue 起票', 'Issue クローズ', '直接コミット', '自動の状態記録'));
  idx.months.forEach(x => mt.append(td(x.month + (x.complete ? '' : '（途中）'), fmt(x.kpi.pr_created), fmt(x.kpi.pr_merged), fmt(x.kpi.issues_created), fmt(x.kpi.issues_closed), fmt(x.kpi.commits_direct), fmt(x.kpi.commits_bot))));
  const rt = $('#repoTbl'); rt.textContent = ''; rt.append(th('リポジトリ', 'PR 作成', 'PR マージ', 'Issue 起票', 'コミット'));
  idx.repos.slice().sort((a, b) => b.pr_created - a.pr_created || b.commits - a.commits).forEach(r => rt.append(td(r.name + (r.private ? '' : '（公開）'), fmt(r.pr_created), fmt(r.pr_merged), fmt(r.issues_created), fmt(r.commits))));
  const list = A.inScope.filter(p => (p.c >= A.d0 * 1440 && p.c < A.d1 * 1440)).slice(-300).reverse();
  $('#prH').textContent = `PR 一覧（選んだ条件の新しい順 ${list.length} 件）`;
  const pt = $('#prTbl'); pt.textContent = ''; pt.append(th('PR', '状態', 'タイトル', '種類', '作成', '行数', '作成→マージ'));
  list.forEach(p => pt.append(el('tr', null, el('td', null, prLink(p, `${idx.repos[p.r].name}#${p.n}`)), el('td', { text: STATE[p.s] }), el('td', { cls: 't', text: p.t }), el('td', { text: idx.kinds[p.k].label }), el('td', { cls: 'n', text: mstr(p.c) }), el('td', { cls: 'n', text: p.add < 0 ? '—' : fmt(p.add + p.del) }), el('td', { cls: 'n', text: p.s === 0 ? fm(p.e - p.c) : '—' }))));
}
const prUrl = p => idx.repos[p.r].hidden ? null : `https://github.com/${idx.repos[p.r].owner || idx.meta.login}/${idx.repos[p.r].name}/pull/${p.n}`;
const prLink = (p, text) => { const u = prUrl(p); return u ? el('a', { href: u, target: '_blank', rel: 'noopener', text }) : el('span', { text }); };

/* 日を選んだときの内訳 */
function showDay(d) {
  const ops = idx.kinds.map(k => !!k.ops), a = d * 1440, b = a + 1440;
  const ps = A.inScope.filter(p => p.s === 0 && p.e >= a && p.e < b).sort((x, y) => (ops[x.k] - ops[y.k]) || ((y.add + y.del) - (x.add + x.del)));
  $$('.dayc').forEach(box => {
    box.textContent = ''; box.hidden = false;
    box.append(el('h3', null, `${dateOf(d).getUTCFullYear()} 年 ${dstr(d)}`, el('button', { type: 'button', 'data-dayclose': '', text: '閉じる ×' })));
    box.append(el('p', { cls: 'note', style: 'margin:2px 0 0', text: `マージ ${fmt(ps.length)} 件（定常運用 ${fmt(A.day.ops[d])}）・PR 作成 ${fmt(A.day.created[d])}・Issue 起票 ${fmt(A.day.issC[d])}・クローズ ${fmt(A.day.issX[d])}` }));
    const ol = el('ol'); ps.slice(0, 12).forEach(p => ol.append(el('li', null, prLink(p, `${idx.repos[p.r].name}#${p.n}`), el('span', { text: p.t, title: p.t }))));
    box.append(ol); if (ps.length > 12) box.append(el('p', { cls: 'note', style: 'margin:4px 0 0', text: `ほか ${fmt(ps.length - 12)} 件` }));
  });
  if (isDesk()) $('#panel').scrollTop = 0;
}

/* ================= 3D ================= */
const G = { ok: false, focus: null, metric: 'act', userMetric: 'act', scene: -1, sceneFr: 0, hl: null, capTop: 9999, cityMode: 'abs', playing: false, dirty: true, T: 0, Tt: 0, Tend: 1, drag: null, idle: 0,
  cur: { tx: 0, ty: 1.5, tz: 0, bw: 40, bd: 40, bh: 5, by: 0, az: -.2, pol: .8, k: 1, ov: 1, cy: .5, ah: .52 }, tgt: { tx: 0, ty: 1.5, tz: 0, bw: 40, bd: 40, bh: 5, by: 0, az: -.2, pol: .8, k: 1, ov: 1, cy: .5, ah: .52 } };
let renderer, scene, camera, ray, sun, hemi, rim, low, grid, ground, shadowMat, pedMesh, pedMat, barMat, BOX, curtain, slab, ISL = {}, LAB = [], BOARD = { w: 50, d: 44, x: 0, z: 0 };
const W = 36, HZ = .3, SZ = .62, COLS = {};
let DX = W / 365;
const X = d => (d - span / 2) * DX;                  // 日 d の左端の x
const col = n => new THREE.Color(css(n) || '#888');

function initGL() {
  if (!window.THREE) return false;
  try { renderer = new THREE.WebGLRenderer({ canvas: $('#gl'), antialias: true, alpha: true, powerPreference: 'high-performance' }); } catch (e) { return false; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(26, 1, 1, 900);
  hemi = new THREE.HemisphereLight(0xffffff, 0x8f9ba8, .72); scene.add(hemi);
  rim = new THREE.DirectionalLight(0xffffff, .2); rim.position.set(30, 18, -40); scene.add(rim);      // 奥からの縁取りの光。側面に色の差を付ける
  scene.fog = new THREE.Fog(0x000000, 100, 400);                                                       // 遠くを背景色へ溶かす（距離は placeCamera が毎回合わせる）
  grid = new THREE.GridHelper(900, 150, 0x888888, 0x888888); grid.position.y = -.305; grid.material.transparent = true; grid.material.opacity = .25; grid.material.depthWrite = false; scene.add(grid);
  sun = new THREE.DirectionalLight(0xffffff, .5); sun.position.set(-26, 46, 22); sun.castShadow = true;
  const sm = innerWidth < 1000 ? 1024 : 2048; sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 160 }); sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.0005; sun.shadow.normalBias = .04; sun.shadow.radius = 3;
  scene.add(sun);
  BOX = new THREE.BoxGeometry(1, 1, 1); barMat = new THREE.MeshLambertMaterial({ color: 0xffffff }); pedMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  shadowMat = new THREE.ShadowMaterial({ opacity: .2 });
  low = new THREE.DirectionalLight(0xffe2b0, 0); low.position.set(14, -40, 30); scene.add(low);                 // 水面の下を照らす光（氷山のときだけ点ける）
  ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), shadowMat); ground.rotation.x = -Math.PI / 2; ground.position.y = -.31; ground.receiveShadow = true; scene.add(ground);
  curtain = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: .16, depthWrite: false })); curtain.visible = false; scene.add(curtain);
  slab = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color: 0x888888, transparent: true, opacity: .09, depthWrite: false })); slab.visible = false; scene.add(slab);
  ray = new THREE.Raycaster();
  return true;
}

function buildWorld() {
  Object.values(ISL).forEach(i => { if (i.mesh) scene.remove(i.mesh); }); if (pedMesh) scene.remove(pedMesh); clearStages();
  $('#labels').textContent = ''; ISL = {}; LAB = [];
  DX = W / span; const nM = MON.length, k = A.k;
  const mk = (key, w, d, timed) => ISL[key] = { key, w, d, h: 1, x: 0, z: 0, items: [], labs: [], g: 0, gt: 1, fa: 0, dirty: true, timed: !!timed };
  const add = (isl, o) => { isl.items.push(Object.assign({ y0: 0, delay: 0 }, o)); };
  const lab = (isl, text, x, y, z, align, grp, row) => isl.labs.push({ text, x, y, z, align: align || 'c', grp: grp || '', row });
  const monX = i => ((MON[i].d0 + MON[i].d1) / 2 - span / 2) * DX, monW = i => (MON[i].d1 - MON[i].d0) * DX;
  const monLabs = isl => MON.forEach((m, i) => lab(isl, m.label, monX(i), 0, isl.d / 2 - .3, 'c', 'tick'));
  const ticks = isl => { for (let i = 1; i < nM; i++) add(isl, { x: X(MON[i].d0), z: 0, sx: .035, sy: .012, sz: isl.d - .5, c: 'line', flat: true }); };
  refreshCols();

  /* 稼働地形: 日 × 時刻。高さは setTerrain で入れる */
  const terr = mk('terrain', W + 2, 24 * HZ + 1.4, true); ticks(terr);
  for (let d = 0; d < nDays; d++) for (let h = 0; h < 24; h++) add(terr, { x: X(d) + DX / 2, z: (h + .5 - 12) * HZ, sx: DX * 1.02, sy: 0, sz: HZ * .86, c: null, t0: d, t1: d + 2.5, m: dayMonth[d], hi: d * 24 + h, day: d, delay: d / nDays * .7,
    tip: () => [`${dstr(d)} ${h} 時台`, G.metric === 'act' ? `活動 ${fmt(A.act[d * 24 + h])} 件` : `自動の状態記録 ${fmt(A.bot[d * 24 + h])} 件`, 'クリックでこの日の PR'] });
  monLabs(terr); [0, 6, 12, 18].forEach(h => lab(terr, h + ' 時', -W / 2 - .35, 0, (h + .5 - 12) * HZ, 'r', 'nm'));

  /* 日ごとのマージ: 週 × 曜日 */
  const sky = mk('sky', W + 2, 7 * SZ + 1.4, true); ticks(sky);
  let mxDay = 1; for (let d = 0; d < nDays; d++) mxDay = Math.max(mxDay, A.day.dev[d] + A.day.ops[d]);
  const us = 6.2 / mxDay; sky.us = us;
  for (let d = 0; d < nDays; d++) {
    const w = (d + G0) % 7, x = X(d - w) + 3.5 * DX, z = (w + .5 - 3.5) * SZ, dv = A.day.dev[d], op = A.day.ops[d], base = { x, z, sx: 7 * DX * .82, sz: SZ * .8, t0: d, t1: d + 2.5, m: dayMonth[d], day: d, delay: d / nDays * .7,
      tip: () => [dstr(d), `マージ ${fmt(dv + op)} 件（開発 ${fmt(dv)}・定常運用 ${fmt(op)}）`, `PR 作成 ${fmt(A.day.created[d])}・Issue 起票 ${fmt(A.day.issC[d])}`, 'クリックでこの日の PR'] };
    if (dv) add(sky, Object.assign({ sy: dv * us, c: 'merged' }, base));
    if (op) add(sky, Object.assign({ sy: op * us, y0: dv * us, c: 'ops' }, base));
    if (!dv && !op) add(sky, Object.assign({ sy: .02, c: 'none' }, base));
  }
  const peaks = []; [...Array(nDays).keys()].sort((a, b) => (A.day.dev[b] + A.day.ops[b]) - (A.day.dev[a] + A.day.ops[a])).forEach(d => { if (peaks.length < 3 && peaks.every(p => Math.abs(p - d) >= 70)) peaks.push(d); });
  peaks.forEach(d => { const v = A.day.dev[d] + A.day.ops[d], w = (d + G0) % 7; if (v) lab(sky, `${dstr(d)} ${fmt(v)} 件`, X(d - w) + 3.5 * DX, v * us + .45, (w + .5 - 3.5) * SZ, 'c', 'peak'); });
  monLabs(sky); DOW.forEach((t, w) => { if (w % 2 === 0 || w === 6) lab(sky, t, -W / 2 - .35, 0, (w + .5 - 3.5) * SZ, 'r', 'nm'); });

  /* 月 × 行 の行列（リポジトリ・リードタイム・種類・作成者） */
  const matrix = (key, rowsDef, valOf, opts) => {
    const RZ = opts.RZ || .82, n = Math.max(1, rowsDef.length), isl = mk(key, W + 2, n * RZ + 1.4, true); ticks(isl);
    const mx = Math.max(1e-9, ...rowsDef.flatMap((r, ri) => MON.map((_, mi) => valOf(r, ri, mi).h)));
    rowsDef.forEach((r, ri) => {
      const z = (ri + .5 - n / 2) * RZ;
      MON.forEach((m, mi) => { const v = valOf(r, ri, mi); if (v.h > 0) add(isl, { x: monX(mi), z, sx: monW(mi) * .86, sy: Math.max(.03, v.h / mx * (opts.H || 4)), sz: RZ * .78, c: v.c, col: v.col ? v.col(v.h / mx) : null, ri, mi, rk: r.key, t0: m.d0, t1: Math.min(m.d1, nDays), lin: true, m: mi, delay: (mi + ri * .4) / (nM + n), tip: () => v.tip }); });
      lab(isl, r.val ? `${r.label}  ${r.val}` : r.label, -W / 2 - .35, 0, z, 'r', 'row', { ri, rk: r.key, mi: nM - 1 });
    });
    monLabs(isl); return isl;
  };
  const rel = G.cityMode === 'rel';
  matrix('city', A.cityRows.map(r => ({ label: r.name, r, val: fmt(SEL.month == null ? r.total : r.m[SEL.month]) })), (r, ri, mi) => { const v = r.r.m[mi], rm = Math.max(1, ...r.r.m); return { h: rel ? v / rm : v, col: seqCol, tip: [`${r.r.name}・${MON[mi].label}`, `マージ ${fmt(v)} 件`, `全期間 ${fmt(r.r.total)} 件`] }; }, { H: rel ? 2.4 : 5, RZ: 1 });
  const monTot = A.leadM.map(r => r.reduce((s, v) => s + v, 0));
  const lsum = LEAD_L.map((_, bi) => SEL.month == null ? A.leadM.reduce((s, r) => s + r[bi], 0) : A.leadM[SEL.month][bi]), ltot = Math.max(1, lsum.reduce((s, v) => s + v, 0));
  const leadIsl = matrix('lead', LEAD_L.map((l, bi) => ({ label: l, val: pc(lsum[bi] / ltot) })), (r, ri, mi) => { const v = A.leadM[mi][ri], t = monTot[mi]; return { h: t ? v / t : 0, col: () => COLS.seq2.clone().lerp(COLS.seq0, ri / (LEAD_L.length - 1) * .85), tip: [`${MON[mi].label}・${LEAD_L[ri]}`, `${fmt(v)} 件（その月のマージの ${pc(t ? v / t : 0)}）`] }; }, { H: 4.2 });
  [[7, 'Elite 1 日'], [8, 'High 1 週間'], [9, 'Medium 1 か月']].forEach(([bi, t]) => { const z = (bi - LEAD_L.length / 2) * .82; add(leadIsl, { x: 0, z, sx: W, sy: .1, sz: .028, c: 'ink2', flat: true, tip: () => [t + ' の境', 'DORA（2024 年）の変更のリードタイムの区分（参考）'] }); lab(leadIsl, t, W / 2 + .3, .1, z, 'l', 'nm'); });
  const psum = r => fmt(SEL.month == null ? r.reduce((s, v) => s + v, 0) : r[SEL.month]);
  const kRows = idx.kinds.map((x, ki) => ({ label: x.label, ki, key: x.key, val: psum(A.kindM[ki]) })).filter(r => A.kindM[r.ki].some(v => v));
  matrix('kinds', kRows.length ? kRows : [{ label: '—', ki: 0 }], (r, ri, mi) => { const v = A.kindM[r.ki][mi]; return { h: v, c: kindColor(r.ki), tip: [`${idx.kinds[r.ki].label}・${MON[mi].label}`, `作成 ${fmt(v)} 件`] }; }, { H: 4 });
  const aRows = idx.agents.map((x, ai) => ({ label: x.label, ai, key: x.key, val: psum(A.agentM[ai]) })).filter(r => A.agentM[r.ai].some(v => v));
  matrix('agents', aRows.length ? aRows : [{ label: '—', ai: 0 }], (r, ri, mi) => { const v = A.agentM[r.ai][mi]; return { h: v, c: AGENT_C[idx.agents[r.ai].key] || 'closed', tip: [`${idx.agents[r.ai].label}・${MON[mi].label}`, `作成 ${fmt(v)} 件`] }; }, { H: 4 });

  /* Issue の行き先: 1 マス = n 件 */
  const Nf = A.iss.created, unit = Math.max(1, Math.ceil(Nf / 1400)), cells = Math.max(1, Math.ceil(Nf / unit)), cols = Math.max(6, Math.ceil(Math.sqrt(cells * 1.9))), rws = Math.max(1, Math.ceil(cells / cols)), pit = 11 / cols;
  const fun = mk('issue', 13.4, rws * pit + 2.2); let ci = 0;
  A.iss.st.forEach((n, si) => { const c = Math.round(n / unit); for (let j = 0; j < c && ci < cols * rws; j++, ci++) add(fun, { x: (ci % cols + .5 - cols / 2) * pit, z: (rws / 2 - Math.floor(ci / cols) - .5) * pit, sx: pit * .82, sy: ISS_ST[si][2], sz: pit * .82, c: ISS_ST[si][1], st: si, delay: ci / (cols * rws), tip: () => [ISS_ST[si][0], `${fmt(n)} 件（起票の ${pc(n / Math.max(1, Nf))}）`, unit > 1 ? `1 マス = ${unit} 件` : '1 マス = Issue 1 件'] }); });
  ISS_ST.forEach(([t], si) => lab(fun, `${t} ${fmt(A.iss.st[si])}`, -5.5 - .35, 0, fun.d / 2 - 1.1 - si * .85, 'r', 'nm'));

  /* PR の大きさ × リードタイム */
  const szI = mk('size', SIZE_L.length * 1.5 + 2.6, LC_L.length * 1.15 + 2.2), mxS = Math.max(1, ...A.sizeLead.flat());
  A.sizeLead.forEach((r, si) => r.forEach((v, li) => { if (v) add(szI, { x: (si + .5 - SIZE_L.length / 2) * 1.5, z: (li + .5 - LC_L.length / 2) * 1.15 - .2, sx: 1.1, sy: Math.max(.04, v / mxS * 4.6), sz: .86, col: seqCol(v / mxS), delay: (si + li) / 10, tip: () => [`${SIZE_L[si]}・${LC_L[li]}`, `${fmt(v)} 件`] }); }));
  SIZE_L.forEach((t, si) => lab(szI, t, (si + .5 - SIZE_L.length / 2) * 1.5, 0, szI.d / 2 - .35, 'c', 'tick'));
  LC_L.forEach((t, li) => lab(szI, t, -SIZE_L.length * .75 - .35, 0, (li + .5 - LC_L.length / 2) * 1.15 - .2, 'r', 'nm'));
  if (!A.k.sizeN) lab(szI, 'この条件では PR の詳細が未取得', 0, .3, 0, 'c', 'nm');

  /* 曜日 × 時刻 */
  const wkI = mk('week', 7 * 1.05 + 2.6, 24 * HZ + 1.8), mxW = Math.max(1, ...A.week.flat()); wkI.u = 4.4 / mxW;
  A.week.forEach((r, w) => r.forEach((v, h) => { if (v) add(wkI, { x: (w + .5 - 3.5) * 1.05, z: (h + .5 - 12) * HZ - .2, sx: .86, sy: Math.max(.03, v / mxW * 4.4), sz: HZ * .84, col: seqCol(v / mxW), w, h, delay: (w * 24 + h) / 168 * .8, tip: () => [`${DOW[w]}曜 ${h} 時台`, `活動 ${fmt(v)} 件`] }); }));
  DOW.forEach((t, w) => lab(wkI, t, (w + .5 - 3.5) * 1.05, 0, wkI.d / 2 - .35, 'c', 'tick'));
  [0, 6, 12, 18].forEach(h => lab(wkI, h + ' 時', -3.5 * 1.05 - .35, 0, (h + .5 - 12) * HZ - .2, 'r', 'nm'));

  /* 盤への配置: 時間を持つ帯は横軸を共有して奥から手前へ、断面は右の列 */
  const GZ = 2.6, strips = ['terrain', 'sky', 'city', 'lead', 'kinds', 'agents'], side = ['week', 'size', 'issue'];
  const depth = strips.reduce((a, s) => a + ISL[s].d, 0) + GZ * (strips.length - 1), sideW = Math.max(...side.map(s => ISL[s].w)), sideGap = 5.2;
  const totalW = (W + 2) + sideGap + sideW, left = -totalW / 2; let z = -depth / 2;
  strips.forEach(s => { const i = ISL[s]; i.x = left + (W + 2) / 2; i.z = z + i.d / 2; z += i.d + GZ; });
  z = -depth / 2; side.forEach(s => { const i = ISL[s]; i.x = left + (W + 2) + sideGap + i.w / 2; i.z = z + i.d / 2; z += i.d + GZ + 1.2; });
  BOARD = { w: totalW, d: Math.max(depth, z + depth / 2 - GZ - 1.2), x: 0, z: 0, tx: left + (W + 2) / 2, tdepth: depth };

  /* メッシュ */
  const keys = Object.keys(ISL), M = new THREE.Matrix4(), Q = new THREE.Quaternion();
  pedMesh = new THREE.InstancedMesh(BOX, pedMat, keys.length); pedMesh.receiveShadow = true; pedMesh.castShadow = true; pedMesh.frustumCulled = false; pedMesh.userData.ped = keys;
  keys.forEach((key, i) => { const isl = ISL[key]; M.compose(new THREE.Vector3(isl.x, -.15, isl.z), Q, new THREE.Vector3(isl.w, .3, isl.d)); pedMesh.setMatrixAt(i, M);
    isl.mesh = new THREE.InstancedMesh(BOX, barMat, Math.max(1, isl.items.length)); isl.mesh.count = isl.items.length; isl.mesh.visible = isl.items.length > 0; isl.mesh.position.set(isl.x, 0, isl.z); isl.mesh.castShadow = isl.mesh.receiveShadow = true; isl.mesh.frustumCulled = false; isl.mesh.userData.key = key; isl.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(isl.mesh);
    const oi = SECS.findIndex(s => s.k === key); isl.g = G.booted ? .35 : (isDesk() ? (reduce ? 1 : -.06 * oi) : 0); });
  scene.add(pedMesh); pedMask = ''; setTerrain(true);
  keys.forEach(key => { if (key !== 'terrain') ISL[key].h = Math.max(1, ...ISL[key].items.map(o => o.y0 + (o.sy || 0))); });
  curtain.scale.set(.05, 7.5, depth + 1); slab.visible = SEL.month != null;
  if (SEL.month != null) { slab.scale.set(monW(SEL.month), .02, depth + 1.6); slab.position.set(BOARD.tx + monX(SEL.month), -.29, 0); }

  /* ラベル */
  const L = $('#labels');
  const HEAD = { sky: `${fmt(k.prMerged)} 件`, terrain: `時間外 ${pc(k.off)}`, city: `${A.repoRank.length} リポジトリ`, lead: `中央値 ${fm(k.leadMed)}`, kinds: `定常運用 ${pc(k.opsShare)}`, agents: `Claude ${pc(k.prCreated ? k.claude / k.prCreated : null)}`, issue: `${fmt(A.iss.created)} 件`, size: `中央値 ${fmt(k.sizeMed)} 行`, week: k.actTot ? `${DOW[k.dowTop]}曜 ${k.hourTop} 時台` : '' };
  SECS.forEach(s => { const isl = ISL[s.k]; if (!isl) return;
    const b = el('button', { type: 'button', cls: 'ttl', 'data-go': s.k }, s.t, el('small', { text: HEAD[s.k] || '' })); L.append(b); LAB.push({ e: b, v: new THREE.Vector3(isl.x - isl.w / 2 + .1, 0, isl.z + isl.d / 2 + .95), kind: 't', align: 'l' });
    isl.labs.forEach(o => { const e = el('span', { cls: o.grp === 'nm' || o.grp === 'row' || o.grp === 'peak' ? 'nm' : '', text: o.text }); L.append(e); LAB.push({ e, v: new THREE.Vector3(isl.x + o.x, o.y, isl.z + o.z), kind: 'd', isl, align: o.align, grp: o.grp, row: o.row }); }); });
  MON.forEach((m, i) => { const e = el('span', { cls: 'ax', text: m.label }); L.append(e); LAB.push({ e, v: new THREE.Vector3(BOARD.tx + monX(i), 0, -depth / 2 - 1.2), kind: 'a', align: 'c' }); });
  const seen = {}; FIND.forEach((fd, i) => { const isl = ISL[fd.anchor]; if (!isl) return; const n = seen[fd.anchor] = (seen[fd.anchor] || 0) + 1;
    const b = el('button', { type: 'button', cls: 'bcn ' + (fd.tone === 'warn' ? 'warn' : ''), 'data-go': fd.anchor, title: fd.title, text: String(i + 1) }); L.append(b); LAB.push({ e: b, v: new THREE.Vector3(isl.x + isl.w / 2 - 1.2 - (n - 1) * 1.6, Math.min(isl.h, 4) + .6, isl.z), kind: 'b', align: 'b' }); });
  buildStages();
  LAB.forEach(l => { l.e.style.display = 'none'; l.on = 0; });
  G.booted = true; paint(); G.dirty = true;
}

function refreshCols() { ['merged', 'open', 'draft', 'closed', 'ops', 'bot', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'ink', 'ink2', 'none', 'ped', 'line', 'bg', 'seq0', 'seq1', 'seq2', 'hot'].forEach(n => COLS[n] = col('--' + n)); }
const seqCol = t => t < .5 ? COLS.seq0.clone().lerp(COLS.seq1, Math.sqrt(t * 2)) : COLS.seq1.clone().lerp(COLS.seq2, (t - .5) * 2);
function setTerrain(skipPaint) {
  const isl = ISL.terrain; if (!isl) return; const src = G.metric === 'bot' ? A.bot : A.act;
  let mx = 1; for (let i = 0; i < src.length; i++) if (src[i] > mx) mx = src[i];
  const TH = 5.4, c0 = COLS.seq0, c1 = COLS.seq1, c2 = COLS.seq2, bc = G.metric === 'bot';
  isl.items.forEach(o => { if (o.hi == null) return; const v = src[o.hi] || 0, t = v / mx; o.sy = v ? Math.max(.05, t * TH) : 0; o.col = bc ? COLS.none.clone().lerp(COLS.bot, Math.sqrt(t)) : (t < .5 ? c0.clone().lerp(c1, Math.sqrt(t * 2)) : c1.clone().lerp(c2, (t - .5) * 2)); });
  isl.h = TH; isl.dirty = true; if (!skipPaint) paint();
}
function paint() {
  if (!G.ok || !A) return;
  refreshCols();
  const c = new THREE.Color(), sm = SEL.month, hl = G.hl;
  Object.values(ISL).forEach(isl => { isl.items.forEach((o, i) => { c.copy(o.col || COLS[o.c] || COLS.closed); if (sm != null && o.m != null && o.m !== sm) c.lerp(COLS.ped, .86); if (hl && hl.key === isl.key && !o.flat && !hl.fn(o)) c.lerp(COLS.ped, .84); isl.mesh.setColorAt(i, c); }); if (isl.mesh.instanceColor) isl.mesh.instanceColor.needsUpdate = true; });
  pedMat.color.copy(COLS.ped);
  const dark = COLS.bg.getHSL({ h: 0, s: 0, l: 0 }).l < .3;
  if (dark) { hemi.color.set(0xdfe8ff); hemi.groundColor.set(0x1a2638); hemi.intensity = .6; sun.intensity = .66; rim.color.set(0x5aa9ff); rim.intensity = .42; grid.material.opacity = .22; }
  else { hemi.color.set(0xffffff); hemi.groundColor.set(0x8d9aab); hemi.intensity = .68; sun.intensity = .54; rim.color.set(0xcfe2ff); rim.intensity = .16; grid.material.opacity = .3; }
  scene.fog.color.copy(COLS.bg); grid.material.color.copy(COLS.line);
  shadowMat.opacity = parseFloat(css('--shadow')) || .2; curtain.material.color.copy(COLS.ink); slab.material.color.copy(COLS.merged); G.dirty = true;
}
/* ================= 舞台: 盤とは別の形で 1 つの事実を見せる立体 =================
   氷山（コミットを水面の上下に分ける）・時計盤（マージの時刻）・粒（作成からマージまでの時間）。
   物語では場面が舞台を選び、俯瞰ではナビから寄る。進み具合 p（0→1）が現れ方を決める */
const STG = { cur: null, fade: false, list: {} };
function clearStages() {
  Object.values(STG.list).forEach(st => { scene.remove(st.group); st.group.traverse(o => { if (o.geometry && o.geometry !== BOX) o.geometry.dispose(); if (o.material && o.material !== barMat) o.material.dispose(); }); });
  STG.list = {}; STG.cur = null; STG.fade = false;
}
function setStage(key, dur) {
  key = key && STG.list[key] ? key : null; if (STG.cur === key) return; STG.cur = key; STG.fade = false; G.dirty = true;
  const st = STG.list[key]; if (st) { st.p = reduce ? 1 : 0; st.dur = dur || st.dur0; st.update(st.p); }
}
function buildStages() {
  const L = $('#labels'), Qy = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), k = A.k;
  const mk = (key, dur) => { const g = new THREE.Group(); g.visible = false; scene.add(g); return STG.list[key] = { key, group: g, p: 1, vis: 0, dur, dur0: dur, update() {}, hl() {} }; };
  const inst = (st, n, mat) => { const m = new THREE.InstancedMesh(BOX, mat || barMat, Math.max(1, n)); m.count = n; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); st.group.add(m); return m; };
  /* 立体に添える札。奇数番目の要素は数字として強める */
  const tag = (st, parts, x, y, z, align, cls, vis) => { const e = el('span', { cls: 'sg ' + (cls || '') }); parts.forEach((t, i) => { if (t) e.append(i % 2 ? el('b', { text: t }) : t); }); L.append(e); LAB.push({ e, v: new THREE.Vector3(x, y, z), kind: 's', stage: st.key, align: align || 'c', vis }); };

  /* ---- 氷山: 柱 1 本 = 1 日。上が PR のマージと直接コミット、下が自動の状態記録。上下は同じ縮尺 ---- */
  if (stageOK('berg')) {
    const d0 = A.d0, d1 = A.d1, n = d1 - d0, nb = A.day.nb, bt = A.day.bt, bi = bergInfo(); let nbMax = 1, nbTot = 0, btTot = 0;
    for (let d = d0; d < d1; d++) { nbMax = Math.max(nbMax, nb[d]); nbTot += nb[d]; btTot += bt[d]; }
    const w0 = Math.floor((d0 + G0) / 7), nW = Math.floor((d1 - 1 + G0) / 7) - w0 + 1, PX = Math.min(1.6, 36 / nW), wd = nW * PX;
    const U = Math.min(2.6 / nbMax, 47 / Math.max(1, bi.max)), depth = Math.max(1, bi.max * U), top = Math.max(.4, nbMax * U), fi = Math.max(0, bi.first - d0);
    const st = mk('berg', 2.8), up = inst(st, n), dn = inst(st, n), cells = [];
    for (let d = d0; d < d1; d++) cells.push({ x: (Math.floor((d + G0) / 7) - w0 + .5) * PX - wd / 2, z: ((d + G0) % 7 - 3) * PX, a: nb[d] * U, b: bt[d] * U });
    cells.forEach((q, i) => { up.setColorAt(i, c.copy(nb[d0 + i] >= nbMax * .62 ? COLS.seq2 : COLS.merged)); dn.setColorAt(i, c.copy(COLS.hot).lerp(COLS.bg, clamp(q.b / depth, 0, 1) * .42)); });
    const pg = new THREE.PlaneGeometry(wd + 1.6, 7 * PX + 1.6), sheet = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: COLS.merged, transparent: true, opacity: .14, side: THREE.DoubleSide, depthWrite: false }));
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(pg), new THREE.LineBasicMaterial({ color: COLS.merged, transparent: true, opacity: .6 }));
    sheet.rotation.x = edge.rotation.x = -Math.PI / 2; st.group.add(sheet, edge);
    const kUp = p => ease(clamp(p / .34, 0, 1)), kDn = p => ease(clamp((p - .36) / .5, 0, 1)), kCam = () => ease(clamp((st.p - .34) / .5, 0, 1));
    st.update = p => { const k1 = kUp(p), k2 = kDn(p);
      cells.forEach((q, i) => { const a = Math.max(.02, q.a * ease(clamp(k1 * 1.6 - i / n * .6, 0, 1))), b = Math.max(1e-4, q.b * ease(clamp(k2 * 1.5 - (i - fi) / Math.max(1, n - fi) * .5, 0, 1)));
        V1.set(q.x, a / 2, q.z); V2.set(PX * .8, a, PX * .8); M4.compose(V1, Q0, V2); up.setMatrixAt(i, M4);
        V1.set(q.x, -b / 2, q.z); V2.set(PX * .8, b, PX * .8); M4.compose(V1, Q0, V2); dn.setMatrixAt(i, M4); });
      up.instanceMatrix.needsUpdate = dn.instanceMatrix.needsUpdate = true; };
    /* はじめは水面の上の街（最もにぎやかな週のあたり）に寄り、引くと水面の下が現れる */
    let bx = 0, bs = -1; for (let w = 0; w < nW; w++) { const x = (w + .5) * PX - wd / 2; let s = 0; cells.forEach(q => { if (Math.abs(q.x - x) < PX * 2.5) s += q.a; }); if (s > bs) { bs = s; bx = x; } }
    const far = { tx: 0, ty: (top - depth) / 2, tz: 0, bw: wd + 3.5, bd: 7 * PX + 2, by: -depth - 1, bh: depth + top + 2.4, az: .16, pol: 1.47, k: 1 };
    const near = { tx: clamp(bx, -wd / 2 + 5, wd / 2 - 5), ty: top * .4, tz: 0, bw: Math.min(13, wd + 2), bd: 7 * PX, by: -.5, bh: top + 1.2, az: .42, pol: 1.2, k: .92 };
    st.view = reveal => { const v = {}, kc = reveal ? kCam() : 1; for (const key in far) v[key] = lerp(near[key], far[key], kc); v.kc = kc; return v; };
    st.front = [0, -depth - .6, 0]; st.info = { depth, top, mx: (cells[fi].x + wd / 2) / 2 };
    let mxs = 0, mxn = 0; cells.forEach(q => { mxs += q.x * q.b; mxn += q.b; }); if (mxn) st.info.mx = mxs / mxn;
    const lx = Math.min(-wd * .1, cells[fi].x - 7);
    tag(st, ['水面の上 ', fmt(nbTot), ' 件'], Math.min(-wd * .2, lx), top + 1.5, 0, 'c', '', () => kCam() > .9);
    tag(st, ['水面の下 ', fmt(btTot), ' 件'], lx, -depth * .4, 0, 'c', 'h', () => kDn(st.p) > .7);
    if (bi.first > d0 + 6) tag(st, [`${md(bi.first)} から`], cells[fi].x - .9, -depth * .08 - .8, 0, 'r', 'ax', () => kDn(st.p) > .4);
    tag(st, ['最大 1 日 ', fmt(bi.max), ' 件'], cells[bi.peak - d0].x - .9, -depth + .8, 0, 'r', '', () => kDn(st.p) > .97);
    tag(st, [md(d0)], -wd / 2 - .6, .1, 0, 'r', 'ax', () => kCam() > .9); tag(st, [md(d1 - 1)], wd / 2 + .6, .1, 0, 'l', 'ax', () => kCam() > .9);
  }

  /* ---- 時計盤: 角度 = 時刻（上が 0 時、右回り）、内から外へ週（短い期間は日）。壁 = マージした PR、床 = 自動の状態記録 ---- */
  if (stageOK('clock') && k.mFirst >= 0) {
    const dS = k.mFirst, d1 = A.d1, ru = k.ringU, nR = Math.ceil((d1 - dS) / ru), R0 = 3.2, R1 = 17, DR = (R1 - R0) / nR, mh = A.mergeH, bt = A.bot, ag = new Float32Array(nR * 24), ab = new Float32Array(nR * 24);
    for (let d = dS; d < d1; d++) { const r = Math.floor((d - dS) / ru); for (let h = 0; h < 24; h++) { ag[r * 24 + h] += mh[d * 24 + h]; ab[r * 24 + h] += bt[d * 24 + h]; } }
    let mx = 1, bmx = 0, nBar = 0, nTile = 0; for (let i = 0; i < ag.length; i++) { if (ag[i] > mx) mx = ag[i]; if (ab[i] > bmx) bmx = ab[i]; if (ag[i]) nBar++; if (ab[i]) nTile++; }
    const st = mk('clock', 4.2), tile = inst(st, nTile, new THREE.MeshBasicMaterial({ color: 0xffffff })), bars = inst(st, nBar), ang = h => (h + .5) / 24 * Math.PI * 2, items = []; let ti = 0, bi = 0;
    for (let r = 0; r < nR; r++) for (let h = 0; h < 24; h++) {
      const a = ang(h), R = R0 + (r + .5) * DR, x = Math.sin(a) * R, z = -Math.cos(a) * R, v = ag[r * 24 + h], b = ab[r * 24 + h];
      if (b) { Qy.setFromAxisAngle(UP, -a); V1.set(x, .03, z); V2.set(R * .2618 * .96, .06, DR * .94); M4.compose(V1, Qy, V2); tile.setMatrixAt(ti, M4); tile.setColorAt(ti++, c.copy(COLS.ped).lerp(COLS.hot, .14 + .62 * Math.sqrt(b / bmx))); }
      if (v) { items.push({ x, z, a, R, r, h, hgt: Math.max(.04, v / mx * 3.4) }); bars.setColorAt(bi++, seqCol(Math.pow(v / mx, .6))); }
    }
    tile.instanceMatrix.needsUpdate = true;
    const rimR = R1 + .5, rim = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 96 }, (_, i) => { const a = i / 96 * Math.PI * 2; return new THREE.Vector3(Math.sin(a) * rimR, .02, -Math.cos(a) * rimR); })), new THREE.LineBasicMaterial({ color: COLS.ink2, transparent: true, opacity: .5 }));
    st.group.add(rim);
    st.update = p => { const kk = ease(clamp(p / .7, 0, 1));
      items.forEach((o, i) => { const hg = Math.max(.01, o.hgt * ease(clamp(kk * 1.8 - o.r / nR * .8, 0, 1))); Qy.setFromAxisAngle(UP, -o.a); V1.set(o.x, .07 + hg / 2, o.z); V2.set(o.R * .2618 * .72, hg, DR * .8); M4.compose(V1, Qy, V2); bars.setMatrixAt(i, M4); });
      bars.instanceMatrix.needsUpdate = true; tile.count = Math.floor(nTile * ease(clamp((p - .4) / .5, 0, 1))); };
    st.view = () => ({ tx: 0, ty: 1, tz: 0, bw: 2 * R1 + 5.4, bd: 2 * R1 + 5.4, by: 0, bh: 3.6, az: 0, pol: lerp(.3, isTall() ? .5 : .7, ease(clamp(st.p * 1.4, 0, 1))), k: 1 });
    st.cyTall = .52; st.top = [0, 3.6, -R1 - 1];
    const top3 = k.mHourTot.map((v, h) => [v, h]).sort((a, b) => b[0] - a[0]).slice(0, 3).filter(x => x[0] > 0);
    st.info = { head: h => { let b = null; items.forEach(o => { if (o.h === h && (!b || o.hgt > b.hgt)) b = o; }); return b ? { key: null, x: b.x, y: b.hgt + .1, z: b.z } : null; } };
    for (let h = 0; h < 24; h += 3) { const a = h / 24 * Math.PI * 2; tag(st, [`${h}時`], Math.sin(a) * (R1 + 1.5), 0, -Math.cos(a) * (R1 + 1.5), 'c', 'ax', () => st.p > .3); }
    top3.forEach(([v, h], i) => { const a = ang(h); tag(st, [`${h} 時台 `, fmt(v), ' 件'], Math.sin(a) * R1 * .8, 3.9, -Math.cos(a) * R1 * .8, 'c', '', () => st.p > .8 && (i > 0 || isDesk())); });   // 物語では、最多の時刻は見出しが指す
    tag(st, [md(dS)], 0, .1, 0, 'c', 'ax', () => st.p > .3);
  }

  /* ---- 粒: 1 粒 = PR 1 件（多いときは数件）。作成からマージまでの時間ごとに積む。下の灰が定常運用、上の青が開発・制作 ---- */
  if (stageOK('grain')) {
    const bins = A.grain, N = bins.reduce((s, b) => s + b[0] + b[1], 0), unit = Math.max(1, Math.ceil(N / 20000));
    const cnt = bins.map(b => [b[0] ? Math.max(1, Math.round(b[0] / unit)) : 0, b[1] ? Math.max(1, Math.round(b[1] / unit)) : 0]), mxB = Math.max(1, ...cnt.map(b => b[0] + b[1])), tot = cnt.reduce((s, b) => s + b[0] + b[1], 0);
    const tallM = isTall(), BW = 3, GAP = tallM ? 1.2 : 1.9, SIDE = tallM ? clamp(Math.round(Math.cbrt(mxB * BW / (1.55 * (7 * BW + 6 * GAP)))), 3, 12) : clamp(Math.round(Math.sqrt(mxB / 78)), 3, 12), P = BW / SIDE, per = SIDE * SIDE,   // 縦長の画面では底を小さくして塔を高くする
      H = Math.ceil(mxB / per) * P, x0 = bi => (bi - 3) * (BW + GAP);
    const st = mk('grain', 4.6), mesh = inst(st, tot), gr = [], tops = []; let i = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    cnt.forEach((b, bi) => { const t = b[0] + b[1];
      for (let j = 0; j < t; j++, i++) { const ly = Math.floor(j / per), r = j % per, y = (ly + .5) * P; gr.push({ y, s: rnd() * .62 + y / H * .2, bi, ops: j < b[0] });
        V1.set(x0(bi) + (r % SIDE - SIDE / 2 + .5) * P, y, (Math.floor(r / SIDE) - SIDE / 2 + .5) * P); V2.set(P * .82, P * .82, P * .82); M4.compose(V1, Q0, V2); mesh.setMatrixAt(i, M4); }
      tops.push(Math.ceil(t / per) * P); });
    st.hl = fn => { st.hlFn = fn; gr.forEach((q, j) => { c.copy(q.bi >= 4 ? COLS.hot : q.ops ? COLS.ops : COLS.merged); if (fn && !fn(q.bi)) c.lerp(COLS.ped, .84); mesh.setColorAt(j, c); }); mesh.instanceColor.needsUpdate = true; G.dirty = true; };
    st.hl(null);
    const base = new THREE.Mesh(BOX, new THREE.MeshLambertMaterial({ color: COLS.ped })); base.scale.set(7 * BW + 6 * GAP + 1.6, .14, BW + 1.4); base.position.y = -.08; st.group.add(base);
    /* 落ちてくる粒は、位置の y だけを書き換える */
    const arr = mesh.instanceMatrix.array; let settled = false;
    st.update = p => { if (p >= 1 && settled) return; for (let j = 0; j < gr.length; j++) { const q = gr[j], f = clamp((p - q.s) / .16, 0, 1); arr[j * 16 + 13] = f <= 0 ? -1e4 : q.y + (1 - f * f) * (H * 1.2 + 6); } mesh.instanceMatrix.needsUpdate = true; settled = p >= 1; };
    st.view = () => ({ tx: 0, ty: H * .46, tz: 0, bw: 7 * BW + 6 * GAP + 2.8, bd: BW + 2, by: -1.9, bh: H + 7.5, az: -.22, pol: 1.34, k: 1 });
    st.cy = .51; st.cyTall = .47; st.info = { x0, tops, unit };
    bins.forEach((b, bi) => { const v = b[0] + b[1];
      tag(st, [GR_L[bi]], x0(bi), bi % 2 ? -1.55 : -.7, BW / 2 + .2, 'c', 'ax', () => st.p > .08);
      tag(st, ['', fmt(v), bi === 0 ? ' 件' : ''], x0(bi), tops[bi] + .7, 0, 'c', bi >= 4 && v ? 'h' : '', () => st.p > .97 && (!st.hlFn || st.hlFn(bi))); });
  }
}

/* 台座は、区画が沈みきったら隠す（寄ったときにほかの区画の台座が残らないように） */
let pedMask = '';
function layoutPeds() {
  const keys = pedMesh.userData.ped, mask = keys.map(k => ISL[k].gt === 1 || ISL[k].g > .02 ? '1' : '0').join('');
  if (mask === pedMask) return false; pedMask = mask;
  keys.forEach((k, i) => { const isl = ISL[k], on = mask[i] === '1'; V1.set(isl.x, -.15, isl.z); if (on) V2.set(isl.w, .3, isl.d); else V2.set(1e-4, 1e-4, 1e-4); M4.compose(V1, Q0, V2); pedMesh.setMatrixAt(i, M4); });
  pedMesh.instanceMatrix.needsUpdate = true; return true;
}
const M4 = window.THREE ? new THREE.Matrix4() : null, Q0 = window.THREE ? new THREE.Quaternion() : null, V1 = window.THREE ? new THREE.Vector3() : null, V2 = window.THREE ? new THREE.Vector3() : null;
function layout(isl) {
  const g = isl.g, T = G.T, full = T >= G.Tend - 1e-3;      // 再生が終端にあるときは全部立てる
  isl.items.forEach((o, i) => {
    let gi = o.flat ? clamp(g * 2 - .8, 0, 1) : ease(clamp(g * 1.6 - o.delay * .6, 0, 1));
    if (!full && o.t1 !== undefined && !o.flat) gi *= T >= o.t1 ? 1 : T <= o.t0 ? 0 : (o.lin ? (T - o.t0) / (o.t1 - o.t0) : ease((T - o.t0) / (o.t1 - o.t0)));
    const sy = o.sy * gi;
    if (sy < .0008) { V1.set(o.x, -60, o.z); V2.set(1e-4, 1e-4, 1e-4); } else { V1.set(o.x, o.y0 * gi + sy / 2, o.z); V2.set(o.sx, sy, o.sz); }
    M4.compose(V1, Q0, V2); isl.mesh.setMatrixAt(i, M4);
  });
  isl.mesh.instanceMatrix.needsUpdate = true; isl.dirty = false;
}
/* 縦長の画面（スマホの縦持ち）。時間の軸を画面の縦に向け、立体を縦に伸ばして、上下の余白を使い切る */
const isTall = () => !isDesk() && innerWidth < 760 && innerHeight > innerWidth * 1.35;
function metrics() {
  const c = $('#gl'), w = c.clientWidth, h = c.clientHeight; G.w = w; G.h = h;
  if (isDesk()) { const top = $('#nav').getBoundingClientRect().bottom + 14, bot = $('.hud').getBoundingClientRect().top - 14;   // ナビの下から再生バーの上までが見える領域
    G.aw = w - 440; G.ah = Math.max(200, bot - top); G.ox = 196; G.oy = h / 2 - (top + bot) / 2; G.vh = h; }
  else { const big = w >= 760; G.vh = Math.min(h, innerHeight); G.aw = Math.min(w * .94, w - 24); G.ah = G.vh * (big ? .6 : .52); G.ox = 0; G.oy = h / 2 - G.vh * .46; }   // 物語: 3D を中ほどに置き、下の帯に字幕
  G.tall = isTall(); document.documentElement.classList.toggle('tall', G.tall);
}
function resize() { if (!G.ok) return; metrics(); if (!G.w || !G.h) return; renderer.setSize(G.w, G.h, false); camera.aspect = G.w / G.h; camera.updateProjectionMatrix(); G.dirty = true; }
function viewOf(key) {
  const v = VIEW[key] || VIEW.overview, isl = ISL[key];
  if (STG.list[key]) return STG.list[key].view();
  /* 横に長い帯は、左の行ラベルの分だけ箱を左へ広げて合わせる */
  return isl ? { tx: isl.x - (isl.timed ? 2.4 : 0), ty: Math.min(isl.h, 5) * .4, tz: isl.z, bw: isl.w + (isl.timed ? 7.6 : 3.5), bd: isl.d + 1.5, bh: Math.min(isl.h, 6), by: 0, az: v.az, pol: v.pol, k: v.k }
    : { tx: BOARD.x, ty: 1.5, tz: BOARD.z, bw: BOARD.w + 3, bd: BOARD.d + 2, bh: 5, by: 0, az: v.az, pol: v.pol, k: v.k };
}
/* 箱（幅・奥行き・高さ）の 8 隅が見える領域に収まる距離を求めてカメラを置く */
function placeCamera(driftAz) {
  const c = G.cur, az = c.az + driftAz, sp = Math.sin(c.pol), cp = Math.cos(c.pol), sa = Math.sin(az), ca = Math.cos(az);
  const ux = sp * sa, uy = cp, uz = sp * ca;                       // 注視点からカメラへの向き
  let rx = ca, rz = -sa;                                            // 右
  const vx = -cp * sa, vy = sp, vz = -cp * ca;                      // 上
  const tv = Math.tan(camera.fov * Math.PI / 360), tH = tv * G.aw / G.h, tV = tv * (isDesk() ? G.ah : G.vh * c.ah) / G.h;   // 物語では、3D を収める高さを場面が決める
  let dist = 1;
  for (let i = 0; i < 8; i++) {
    const px = (i & 1 ? .5 : -.5) * c.bw, py = c.by + (i & 2 ? 1 : 0) * c.bh - c.ty, pz = (i & 4 ? .5 : -.5) * c.bd;
    const cx = px * rx + pz * rz, cy = px * vx + py * vy + pz * vz, cz = px * ux + py * uy + pz * uz;
    dist = Math.max(dist, Math.abs(cx) / tH + cz, Math.abs(cy) / tV + cz);
  }
  dist *= c.k;
  if (!isDesk()) G.oy = G.h / 2 - G.vh * c.cy;                      // 物語: 3D の中心の高さは場面が決める
  scene.fog.near = dist * 1.25; scene.fog.far = dist * (isDesk() ? 5 : 3.4);
  camera.setViewOffset(G.w, G.h, G.ox, G.oy, G.w, G.h);
  camera.position.set(c.tx + dist * ux, c.ty + dist * uy, c.tz + dist * uz);
  camera.lookAt(c.tx, c.ty, c.tz); camera.updateMatrixWorld();
}
const PV = window.THREE ? new THREE.Vector3() : null, SV = window.THREE ? new THREE.Vector3() : null;
function placeLabels() {
  const w = G.w, h = G.h, desk = isDesk(), ov = G.cur.ov, steps = new Map();
  const px = v => { PV.copy(v).project(camera); return [(PV.x * .5 + .5) * w, (-PV.y * .5 + .5) * h, PV.z]; };
  const off = l => { if (l.on !== 0) { l.e.style.display = 'none'; l.on = 0; } };
  LAB.forEach(l => {
    let o = l.kind === 's' ? (STG.cur === l.stage && !STG.fade && l.vis() ? STG.list[l.stage].vis : 0) : l.kind === 'd' ? l.isl.fa * clamp(l.isl.g * 2 - .6, 0, 1) : (desk ? ov : (l.kind === 't' && SC[G.scene] && SC[G.scene].map && G.sceneFr < .8 ? 1 : 0));
    if (o < .03 || (!desk && (l.grp === 'peak' || (l.kind === 'd' && l.isl.key === 'issue')))) return off(l);
    let [x, y, z] = px(l.v), stick = false; if (z > 1) return off(l);
    /* 物語では、行の名前と数字を見えている範囲の左端に寄せて、棒のすぐ横で読めるようにする */
    const far = q => { SV.set(Math.max(q.v.x, G.cur.tx - G.cur.bw / 2), q.v.y, q.v.z); return px(SV); };   // 見えている範囲の奥（左）の端での位置
    if (!desk && G.tall && l.grp === 'row') { const q = far(l); x = q[0]; y = q[1] - 4; stick = 'v'; }   // 縦長: 行は画面では列になるので、名前を奥の端に縦書きで立てる
    else if (!desk && l.grp === 'row' && x - (l.wd || 90) < 6) { y = far(l)[1]; x = 6; stick = true; }
    if (l.stick !== stick) { l.stick = stick; l.e.classList.toggle('stk', !!stick); l.e.classList.toggle('vt', stick === 'v'); l.wd = 0; }
    if (l.kind === 'a' || (l.kind === 'd' && (l.grp === 'tick' || l.grp === 'row'))) {
      const key = l.kind === 'a' ? 'axis' : l.isl.key + l.grp; let st = steps.get(key);
      if (!st) { const g = l.kind === 'a' ? LAB.filter(q => q.kind === 'a') : LAB.filter(q => q.isl === l.isl && q.grp === l.grp); let sp = 99; const vt = stick === 'v'; if (g.length > 1) { const a = vt ? far(g[0]).slice() : px(g[0].v), b = vt ? far(g[1]) : px(g[1].v); sp = Math.hypot(b[0] - a[0], b[1] - a[1]); } st = { n: Math.max(1, Math.ceil((vt ? 14 : l.grp === 'row' ? 11 : 34) / Math.max(1, sp))), i: 0 }; steps.set(key, st); }
      if (st.i++ % st.n) return off(l);
    }
    if (!desk && l.kind === 't') x = Math.max(6, x);                 // 盤の全景では区画の名前を左端に寄せてでも出す
    if (!desk && (y > G.vh - 118 || y < 48 || x < 4 || x > w - 6)) return off(l);
    if (desk && l.kind !== 't' && l.kind !== 'b' && (x > w - 400 || y < 4 || y > h - 4)) return off(l);
    if (l.on !== 1) { l.e.style.display = ''; l.on = 1; if (!l.wd) l.wd = l.e.offsetWidth; }
    if (!stick && l.align === 'r' && x - l.wd < 3) { l.e.style.opacity = 0; return; }
    const tx = stick === 'v' ? '-50%' : stick || l.align === 'l' ? '0' : l.align === 'r' ? '-100%' : '-50%', ty = stick === 'v' ? '-100%' : l.align === 'b' ? '-160%' : '-50%';
    l.e.style.opacity = o.toFixed(2); l.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(${tx},${ty})`;
  });
}
/* 物語: 見出しの数字は指している箱の真上に線でつなぐ。解説は画面の下の字幕（#caps）に 1 枚ずつ出す */
function placeOverlay() {
  const hl = $('#hl'), s = SC[G.scene];
  if (isDesk() || !s || s.end || s.noCap) { hl.style.opacity = 0; return; }
  const w = G.w, h = G.h, proj = (x, y, z) => { PV.set(x, y, z).project(camera); return [(PV.x * .5 + .5) * w, (-PV.y * .5 + .5) * h]; };
  const a = s.head && s.head();
  if (a) {
    const isl = a.key ? ISL[a.key] : null, [ax, ay] = proj((isl ? isl.x : 0) + a.x, a.y * (isl ? clamp(isl.g, 0, 1) : 1), (isl ? isl.z : 0) + a.z);
    const bw = hl.offsetWidth, bh = hl.offsetHeight, bx = clamp(ax - bw * .5, 8, w - bw - 8), up = s.hlTop && G.tall ? s.hlTop() : null, by = clamp(Math.min(ay, up ? proj(up[0], up[1], up[2])[1] : ay) - bh - 26, 64, G.vh - bh - 150);
    hl.style.transform = `translate(${bx.toFixed(1)}px,${by.toFixed(1)}px)`; hl.style.setProperty('--lx', clamp(ax - bx, 12, bw - 12).toFixed(1) + 'px'); hl.style.setProperty('--lh', clamp(ay - by - bh, 0, 400).toFixed(1) + 'px'); hl.style.opacity = 1;
  } else hl.style.opacity = 0;
}
let lastT = 0, lastClock = -1;
function syncClock(force) {
  const T = G.T; if (!force && Math.abs(T - lastClock) < .02) return; lastClock = T;
  const end = T >= G.Tend - 1e-3, d = clamp(Math.floor(T), 0, nDays - 1), fr = clamp(T - d, 0, 1), t = dateOf(Math.min(d, nDays - 1)), at = a => end ? a[nDays] : a[d] + (a[d + 1] - a[d]) * fr;
  $('#clockDate').textContent = `${t.getUTCFullYear()}.${String(t.getUTCMonth() + 1).padStart(2, '0')}.${String(t.getUTCDate()).padStart(2, '0')}`;
  $('#cM').textContent = fmt(at(A.cum.merged)); $('#cI').textContent = fmt(at(A.cum.issues)); $('#cC').textContent = fmt(at(A.cum.commits));
  const i = $('#time'); if (document.activeElement !== i) i.value = T / G.Tend;
}
function frame(t) {
  requestAnimationFrame(frame);
  if (!G.ok || !A || document.hidden) return;
  const dt = Math.min(.05, (t - lastT) / 1000 || .016); lastT = t; let moving = false, geo = false, tch = false;
  if (G.playing) { G.T = G.Tt = Math.min(G.Tend, G.T + dt * G.Tend / (G.playDur || 24)); tch = true; if (G.T >= G.Tend) { G.playing = false; G.playDur = 0; $('#play').textContent = '▶'; } }
  else if (Math.abs(G.Tt - G.T) > 1e-3) { G.T += (G.Tt - G.T) * (reduce ? 1 : 1 - Math.exp(-dt * 7)); if (Math.abs(G.Tt - G.T) <= 1e-3) G.T = G.Tt; tch = true; }
  if (tch) { syncClock(); updLive(); const on = isDesk() && G.T < G.Tend - .01; if (curtain.visible !== on) curtain.visible = on; curtain.position.set(BOARD.tx + X(G.T), 3.6, 0); }
  const kk = reduce ? 1 : 1 - Math.exp(-dt * 4.2);
  if (!isDesk() && SC[G.scene] && SC[G.scene].timed) { G.cueT = (G.cueT || 0) + dt; setSub(SC[G.scene], cueAt(SC[G.scene], 0)); }
  for (const key in G.tgt) { const d = G.tgt[key] - G.cur[key]; if (Math.abs(d) > 1e-4) { G.cur[key] += d * kk; moving = true; } else G.cur[key] = G.tgt[key]; }
  Object.values(ISL).forEach(isl => {
    if (isl.g !== isl.gt) { isl.g = reduce ? isl.gt : (isl.g < isl.gt ? Math.min(isl.gt, isl.g + dt * 1.7) : Math.max(isl.gt, isl.g - dt * 2.6)); isl.dirty = true; }
    const ft = G.focus === isl.key ? 1 : 0; if (Math.abs(ft - isl.fa) > .01) { isl.fa += (ft - isl.fa) * Math.min(1, kk * 1.4); moving = true; } else isl.fa = ft;
    if (tch && isl.timed) isl.dirty = true;
    if (isl.dirty) { layout(isl); geo = true; }
  });
  if (layoutPeds()) geo = true;
  /* 舞台: 現れ方と進み具合を進める。進み具合で絵もカメラも決まる */
  let stg = false, sv = 0;
  for (const key in STG.list) { const st = STG.list[key], vt = STG.cur === key && !STG.fade ? 1 : 0;
    if (st.vis !== vt) { st.vis = reduce ? vt : st.vis < vt ? Math.min(1, st.vis + dt * 3) : Math.max(0, st.vis - dt * 4); st.group.visible = st.vis > .01; st.group.scale.y = Math.max(.001, ease(st.vis)); stg = true; }
    if (STG.cur === key && st.p < 1) { st.p = reduce ? 1 : Math.min(1, st.p + dt / st.dur); st.update(st.p); stg = true; if (!isDesk()) story(); }
    sv = Math.max(sv, st.vis); }
  if (grid.visible === sv > .3) { grid.visible = ground.visible = !(sv > .3); slab.visible = SEL.month != null && !(sv > .3); stg = true; }
  low.intensity = STG.list.berg ? STG.list.berg.vis * .55 : 0;
  let drift = 0; if (!isDesk() && !reduce) { G.sway = (G.sway || 0) + dt; drift = Math.sin(G.sway * .32) * (SC[G.scene] && SC[G.scene].hero ? .09 : .035); moving = true; }
  if (isDesk() && !reduce && !G.focus && !G.drag) { G.idle += dt; if (G.playing) { drift = Math.sin(G.T / G.Tend * Math.PI) * .12; moving = true; } else if (G.idle > 3) { drift = Math.sin((G.idle - 3) * .16) * .06; moving = true; } }
  if (!moving && !geo && !G.dirty && !tch && !stg) return;
  if (geo || G.dirty) renderer.shadowMap.needsUpdate = true;
  G.dirty = false; placeCamera(drift); renderer.render(scene, camera); placeLabels(); placeOverlay();
}

/* ---------- 操作 ---------- */
function setFocus(key) {
  key = key && (ISL[key] || STG.list[key]) ? key : null; G.focus = key; G.idle = 0; G.tgt.ov = key ? 0 : 1; setStage(STG.list[key] ? key : null);
  Object.assign(G.tgt, viewOf(key || 'overview'));
  Object.values(ISL).forEach(i => { i.gt = !key || i.key === key ? 1 : 0; });
  $$('#nav [data-go]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.go || null) === key)));
  $$('.step').forEach(s => s.classList.toggle('on', s.dataset.sec === (key || 'overview')));
  $('#hint').textContent = key ? 'ドラッグで回転・ホイールで拡大・Esc で俯瞰に戻る' : 'ドラッグで回転・ホイールで拡大・区画をクリックで寄る・スペースで再生';
  hideTip(); if (isDesk()) $('#panel').scrollTop = 0;
}
const tip = $('#tip');
function hideTip() { tip.classList.remove('on'); }
function showTip(x, y, lines) {
  tip.textContent = ''; tip.append(el('b', { text: lines[0] })); lines.slice(1).forEach((s, i) => { if (i) tip.append(el('br')); tip.append(s); });
  tip.classList.add('on'); const w = tip.offsetWidth, hh = tip.offsetHeight; tip.style.transform = `translate(${clamp(x + 14, 6, innerWidth - w - 6)}px,${clamp(y - hh - 10, 6, innerHeight - hh - 6)}px)`;
}
function pick(e) {
  const r = $('#gl').getBoundingClientRect(), x = (e.clientX - r.left + G.ox) / G.w * 2 - 1, y = -((e.clientY - r.top + G.oy) / G.h) * 2 + 1;
  camera.clearViewOffset(); ray.setFromCamera({ x, y }, camera); camera.setViewOffset(G.w, G.h, G.ox, G.oy, G.w, G.h);
  const hit = ray.intersectObjects([...Object.values(ISL).filter(i => i.g > .5 && i.items.length).map(i => i.mesh), pedMesh])[0]; if (!hit) return null;
  if (hit.object === pedMesh) return { key: pedMesh.userData.ped[hit.instanceId] };
  const isl = ISL[hit.object.userData.key]; return { key: isl.key, item: isl.items[hit.instanceId] };
}
function applySel() {
  A = compute(); FIND = makeFindings(); renderCards(); SC = makeScenes(); renderStory(); G.scene = -1; G.hl = null;
  if (G.ok) { const f = G.focus; buildWorld(); resize(); if (isDesk()) setFocus(f); else story(); syncClock(true); }
  else $$('.step').forEach(s => s.classList.add('on'));
  $$('.fMonth').forEach(s => { s.value = SEL.month == null ? '' : String(SEL.month); }); $('#fRepo').value = SEL.repo == null ? '' : String(SEL.repo); $('#fOps').setAttribute('aria-pressed', String(SEL.noOps));
}
function bind() {
  const cv = $('#gl');
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-go],[data-metric],[data-city],[data-def],[data-dayclose],#play,#fOps,#auto,#toStory,#toExplore'); if (!t || !A) return;
    if (t.matches('[data-def]')) { const mth = $('#p-method'); if (isDesk() && G.ok) mth.classList.toggle('on'); else mth.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); return; }
    if (t.matches('[data-dayclose]')) { $$('.dayc').forEach(b => { b.hidden = true; }); return; }
    if (t.id === 'fOps') { SEL.noOps = !SEL.noOps; applySel(); return; }
    if (t.id === 'auto') { setAuto(!AUTO.on); return; }
    if (t.id === 'toStory' || t.id === 'toExplore') { storyMode = t.id === 'toStory'; if (AUTO.on) setAuto(false); scrollTo(0, 0); G.focus = null; relayout(); return; }
    if (!G.ok) return;
    if (t.matches('[data-metric]')) { G.metric = G.userMetric = t.dataset.metric; $$('[data-metric]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.metric === G.metric))); ISL.terrain.g = .3; setTerrain(); return; }
    if (t.matches('[data-city]')) { G.cityMode = t.dataset.city; const f = G.focus; renderCards(); buildWorld(); setFocus(f); return; }
    if (t.id === 'play') { if (G.playing) { G.playing = false; t.textContent = '▶'; } else { if (G.focus && !(ISL[G.focus] || {}).timed) setFocus(null); G.T = G.Tt = 0; G.playing = true; t.textContent = '■'; } return; }
    if (t.matches('[data-go]') && isDesk()) setFocus(t.dataset.go || null);
    else if (t.matches('[data-go]')) { const si = SC.findIndex(x => x.sec === t.dataset.go), st = $$('#story .scene')[si]; if (st) scrollTo({ top: st.offsetTop + 8, behavior: reduce ? 'auto' : 'smooth' }); }
  });
  document.addEventListener('change', e => {
    if (e.target.matches('.fMonth')) { SEL.month = e.target.value === '' ? null : +e.target.value; applySel(); }
    if (e.target.id === 'fRepo') { SEL.repo = e.target.value === '' ? null : +e.target.value; applySel(); }
  });
  document.addEventListener('input', e => { if (e.target.id === 'time') { G.playing = false; $('#play').textContent = '▶'; G.T = G.Tt = +e.target.value * G.Tend; syncClock(true); Object.values(ISL).forEach(i => { if (i.timed) i.dirty = true; }); curtain.visible = isDesk() && G.T < G.Tend - .01; curtain.position.set(BOARD.tx + X(G.T), 3.6, 0); G.dirty = true; } });
  cv.addEventListener('pointerdown', e => { if (!isDesk()) return; G.drag = { x: e.clientX, y: e.clientY, az: G.tgt.az, pol: G.tgt.pol, moved: false }; G.idle = 0; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!isDesk() || !A) return; G.idle = 0;
    if (G.drag) { const dx = e.clientX - G.drag.x, dy = e.clientY - G.drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) { G.drag.moved = true; hideTip(); } G.tgt.az = G.drag.az - dx * .005; G.tgt.pol = clamp(G.drag.pol - dy * .004, .15, 1.5); return; }
    const h = pick(e);
    if (h && h.item && h.item.tip && G.focus === h.key) showTip(e.clientX, e.clientY, h.item.tip());
    else if (h && G.focus !== h.key) showTip(e.clientX, e.clientY, [SECS.find(s => s.k === h.key).t, 'クリックで寄る']); else hideTip();
  });
  cv.addEventListener('pointerup', e => { const d = G.drag; G.drag = null; if (!d || d.moved || !isDesk()) return; const h = pick(e);
    if (!h) { hideTip(); return; } if (G.focus !== h.key) { setFocus(h.key); return; }
    if (h.item && h.item.day != null) showDay(h.item.day); });
  cv.addEventListener('pointerleave', hideTip);
  cv.addEventListener('wheel', e => { if (!isDesk()) return; e.preventDefault(); G.idle = 0; G.tgt.k = clamp(G.tgt.k * (1 + Math.sign(e.deltaY) * .08), .25, 1.8); }, { passive: false });
  cv.addEventListener('dblclick', () => { if (isDesk()) setFocus(G.focus); });
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { if ($('#p-method').classList.contains('on')) $('#p-method').classList.remove('on'); else if (isDesk()) setFocus(null); }
    if (!isDesk() || (e.target.closest && e.target.closest('input,select,textarea'))) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const ks = [null, ...SECS.filter(s => s.k !== 'overview').map(s => s.k)], i = ks.indexOf(G.focus); setFocus(ks[(i + (e.key === 'ArrowRight' ? 1 : ks.length - 1)) % ks.length]); }
    if (e.key === 'Enter' && e.target.matches && e.target.matches('li.go')) setFocus(e.target.dataset.go || null);
    if (e.key === ' ' && !(e.target.closest && e.target.closest('button,a'))) { e.preventDefault(); $('#play').click(); }
  });
}

/* ================= 物語: 数字ごとに 1 場面。スクロール位置がカメラ・再生位置・強調を決める ================= */
let SC = [];
function makeScenes() {
  const k = A.k, i = A.iss, cm = A.cm, day = A.day, S = [], mg = d => day.dev[d] + day.ops[d], cAll = cm.direct + cm.bot + cm.pr, Tend = endMin / 1440;
  const wide = () => G.aw > 700;                                           // 広い画面では帯の全体が入る
  const BWN = 12;                                                          // 狭い画面で帯を見るときの幅（月 4 つ分ほど）
  const strip = (key, p, bw) => wide() ? {} : { bw, tx: ISL[key].x + lerp(-W / 2 + bw / 2 - 1.2, W / 2 - bw / 2 + 1, clamp(p, 0, 1)) };
  const zoom = (key, x, bw, extra) => Object.assign({ bw: wide() ? bw * 1.9 : bw, tx: ISL[key].x + clamp(x, -W / 2 + 2, W / 2 - 2), k: 1 }, extra);
  /* 見出しが指している箱を画面の中ほどに置いたまま、少しだけ横へ流す */
  const around = (key, head, fr, bw) => { if (wide()) return {}; const a = head(), b = bw || BWN; return { bw: b, tx: ISL[key].x + clamp((a ? a.x : 0) - b * .2 + lerp(-1.2, 1.2, fr), -W / 2 + b / 2 - 1.2, W / 2 - b / 2 + 1) }; };
  const dayX = d => X(d) + DX / 2, recent = Math.max(.5, (nDays - 20) / span);
  /* 見出しをつなぐ位置（区画の中の座標）。bar は条件に合う箱のうち最も高いもの、mid は条件に合う箱の中央 */
  const bar = (key, pred) => () => { let b = null; ISL[key].items.forEach(o => { if (!o.flat && o.sy > 0 && pred(o) && (!b || o.y0 + o.sy > b.y0 + b.sy)) b = o; }); return b ? { key, x: b.x, y: b.y0 + b.sy, z: b.z } : { key, x: 0, y: 1, z: 0 }; };
  const mid = (key, pred) => () => { let n = 0, x = 0, z = 0, y = 0; ISL[key].items.forEach(o => { if (!o.flat && o.sy > 0 && pred(o)) { n++; x += o.x; z += o.z; y = Math.max(y, o.y0 + o.sy); } }); return n ? { key, x: x / n, y, z: z / n } : { key, x: 0, y: 1, z: 0 }; };
  const skyAt = (d, yv) => () => { const w = (d + G0) % 7; return { key: 'sky', x: X(d - w) + 3.5 * DX, y: (yv == null ? mg(d) : yv) * ISL.sky.us, z: (w + .5 - 3.5) * SZ }; };
  const argmax = arr => { let b = A.d0; for (let d = A.d0; d < A.d1; d++) if (arr[d] > arr[b]) b = d; return b; };
  /* 舞台（氷山・時計盤・粒）の場面: カメラは舞台が決め、見出しは舞台の中の点を指す */
  const stg = key => STG.list[key], stageCam = key => () => { const st = stg(key); return st ? Object.assign(st.view(), { cy: wide() ? .46 : st.cy || .45 }, G.tall ? { ah: .66, cy: st.cyTall || .47 } : null) : {}; };
  const whenWho = `${SEL.month == null ? `${MON[0].y} 年` : A.label}${SEL.repo == null ? 'に' : `、${idx.repos[SEL.repo].name} に`}`;   // 字幕の書き出し（いつ・どこに）
  const bergOK = cAll > 0 && cm.bot / cAll >= .2, tKick = `${idx.meta.display_name || idx.meta.login}${SEL.repo == null ? '' : '／' + idx.repos[SEL.repo].name}・${A.label === '全期間' ? `${MON[0].y}.01 → ${mstr(endMin).split(' ')[0]}` : A.label}`;
  if (!k.prCreated && !k.prMerged && !i.created) return [{ id: 'empty', sec: null, end: true, kick: A.label, big: '該当なし', txt: true, text: 'この条件に当てはまる PR と Issue はない。期間かリポジトリの絞り込みを変えると表示される。' }];

  /* 冒頭: 自動の状態記録が多いときは氷山。水面の上の街に寄った画から引くと、水面の下が現れる。それ以外は 12 月の角から低く寄った盤 */
  if (bergOK) S.push({ id: 'title', sec: null, stage: 'berg', stageDur: 12, hero: true, noCap: true, kick: '', big: '', say: [`${whenWho}積まれたコミットは ${fmt(cAll)} 件。`, `でも、水面の上に見えているのは ${pc((cm.direct + cm.pr) / cAll)} だけです。`, '水面の下は、ボットが自動で書き込んだ記録です。', k.prMerged ? `人とエージェントの仕事は、PR ${fmt(k.prMerged)} 件。その中身を見ていきます。` : 'その中身を見ていきます。'], timed: true,
    title: { kick: tKick, n: cAll, sub: '件のコミット',
      teasers: [`水面の上に見えているのは ${pc((cm.direct + cm.pr) / cAll)}`, k.prMerged ? `PR のマージは ${fmt(k.prMerged)} 件、1 日あたり ${k.perDay.toFixed(1)} 件` : null, k.leadMed != null ? `作成からマージまで中央値 ${fm(k.leadMed)}` : null, !SEL.noOps && k.opsMerged ? `ただし ${pc(k.opsShare)} は定常運用` : null].filter(Boolean) },
    live: () => { const st = stg('berg'); return [fmt(cAll * ease(clamp((st ? st.p : 1) / .3, 0, 1))), '']; },
    cam: () => { const st = stg('berg'); if (!st) return {}; const v = st.view(true); v.cy = wide() ? lerp(.5, .52, v.kc) : lerp(.54, .585, v.kc); if (G.tall) { v.ah = lerp(.5, .57, v.kc); v.cy = lerp(.57, .605, v.kc); } return v; } });
  else S.push({ id: 'title', sec: null, hero: true, noCap: true, kick: '', big: '', say: [`${whenWho}マージした PR は ${fmt(k.prMerged)} 件。`, mg(k.peakDay) ? `1 日あたり ${k.perDay.toFixed(1)} 件。最も多い日は ${fmt(mg(k.peakDay))} 件でした。` : null, 'その中身を見ていきます。'], timed: true,
    title: { kick: tKick, n: k.prMerged, sub: '件の PR をマージ',
      teasers: [`1 日あたり ${k.perDay.toFixed(1)} 件`, mg(k.peakDay) ? `最も多い日は ${fmt(mg(k.peakDay))} 件` : null, k.leadMed != null ? `作成からマージまで中央値 ${fm(k.leadMed)}` : null, !SEL.noOps && k.opsMerged ? `ただし ${pc(k.opsShare)} は定常運用` : null, cAll && cm.bot ? `コミットの ${pc(cm.bot / cAll)} はボット` : null].filter(Boolean) },
    live: () => [fmt(G.T >= G.Tend - .01 ? A.cum.merged[nDays] : A.cum.merged[clamp(Math.floor(G.T), 0, nDays - 1)]), ''],
    cam: fr => { const e2 = smooth(.35, 1, fr); return { tx: BOARD.tx + lerp(W / 2 - (wide() ? 12 : 7), 0, e2 * .4), tz: lerp(-7, 0, e2), ty: 1.4, bw: wide() ? 30 : 15, bd: 14, bh: 6, az: lerp(.78, .5, e2), pol: lerp(1.2, 1.02, e2), k: lerp(.74, .85, e2), cy: wide() ? .56 : .6 }; } });
  S.push({ id: 'map', sec: null, map: true, kick: '1 年を左（1 月）から右（今）へ並べた盤', big: '', txt: true, unit: 'を順に見る',
    say: [`左が ${MON[0].label}、右が今。時間の順に並べた盤です。`, 'ここから、区画ごとに数字を 1 つずつ見ていきます。', '区画の名前を押すと、その場面へ飛べます。'],
    head: () => ({ key: null, x: BOARD.tx, y: 6, z: -BOARD.tdepth / 2 + 2 }),
    cam: fr => wide() ? { az: -.2 - fr * .25 } : { tx: BOARD.tx, bw: W + 5, bd: BOARD.tdepth + 2, az: -.34 + fr * .3, pol: .86 } });

  if (SEL.month == null) S.push({ id: 'play', sec: 'sky', kick: '日ごとのマージ（累計）', big: fmt(k.prMerged), unit: '件',
    say: [isTall() ? '奥が古く、手前が今。1 マスが 1 日です。' : null, isTall() ? '高さは、その日にマージした PR の数です。' : '1 マスが 1 日。高さは、その日にマージした PR の数です。', '青が開発・制作、灰色が定常運用です。', `積み上げると ${fmt(k.prMerged)} 件。1 日あたり ${k.perDay.toFixed(1)} 件です。`],
    T: fr => lerp(Tend * .1, Tend, smooth(.04, .8, fr)), cam: fr => strip('sky', lerp(.1, recent, smooth(.04, .8, fr)), 15),
    head: () => { const d = clamp(Math.floor(G.T), 0, nDays - 1); let y = 0; for (let e = Math.max(0, d - 9); e <= d; e++) y = Math.max(y, mg(e)); return skyAt(d, y)(); },
    live: () => { const d = clamp(Math.floor(G.T), 0, nDays - 1), t = dateOf(d); return [fmt(G.T >= G.Tend - .01 ? A.cum.merged[nDays] : A.cum.merged[d]), `件（${t.getUTCMonth() + 1}/${t.getUTCDate()} まで）`]; } });
  else S.push({ id: 'play', sec: 'sky', kick: `${A.label}のマージ`, big: fmt(k.prMerged), unit: '件', say: [`${A.label}のマージは ${fmt(k.prMerged)} 件。1 日あたり ${k.perDay.toFixed(1)} 件です。`, isTall() ? '奥が古く、手前が今。1 マスが 1 日です。' : null, isTall() ? '青が開発・制作、灰色が定常運用です。' : '1 マスが 1 日。青が開発・制作、灰色が定常運用です。'], head: skyAt(k.peakDay), cam: () => zoom('sky', dayX((A.d0 + A.d1) / 2), 12) });

  const pd = k.peakDay, pw = (pd + G0) % 7;
  if (mg(pd)) S.push({ id: 'peak', sec: 'sky', kick: `最も多い日 ${dstr(pd)}`, big: fmt(mg(pd)), unit: '件', say: [`最も多かったのは ${dstr(pd)}。${fmt(mg(pd))} 件をマージしました。`, `開発・制作が ${fmt(day.dev[pd])} 件、定常運用が ${fmt(day.ops[pd])} 件です。`],
    hl: o => o.day === pd, head: skyAt(pd), cam: fr => zoom('sky', X(pd - pw) + 3.5 * DX, 8, { az: -.5 + fr * .3, pol: 1.0 }) });

  if (k.streak > 1) { const sm = Math.round((k.streakS + k.streakE) / 2); let sy = 0; for (let d = Math.max(k.streakS, sm - 10); d <= Math.min(k.streakE, sm + 10); d++) sy = Math.max(sy, mg(d));
    S.push({ id: 'streak', sec: 'sky', kick: 'マージが途切れなかった最長', big: fmt(k.streak), unit: '日連続', say: [`マージが途切れなかった最長は ${fmt(k.streak)} 日。`, `${md(k.streakS)} から ${md(k.streakE)} まで、毎日どこかでマージがありました。`],
      hl: o => o.day >= k.streakS && o.day <= k.streakE, head: skyAt(sm, sy), cam: fr => strip('sky', lerp(dayX(k.streakS) / W + .5, dayX(k.streakE) / W + .5, smooth(.1, .8, fr)), 15) }); }

  if (!SEL.noOps && k.opsMerged > 0) {
    const dO = argmax(day.ops), dD = argmax(day.dev), hO = skyAt(dO), hD = skyAt(dD, day.dev[dD]);
    S.push({ id: 'ops', sec: 'sky', kick: '定常運用（灰色）がマージに占める割合', big: pc(k.opsShare), say: [`ただし、マージの ${pc(k.opsShare)} は定常運用です。`, '毎時の状態更新のように、定期実行が作ってそのままマージします。', '件数をそのまま成果と読むと、大きく見えすぎます。'],
      hl: o => o.c === 'ops', head: hO, cam: fr => around('sky', hO, fr, 15) });
    S.push({ id: 'dev', sec: 'sky', kick: '定常運用を除いたマージ（青）', big: fmt(k.devMerged), unit: '件', say: [`定常運用を除くと ${fmt(k.devMerged)} 件。1 日あたり ${(k.devMerged / k.nd).toFixed(1)} 件です。`, '成果の量として読むなら、こちらの数字です。'],
      hl: o => o.c === 'merged', head: hD, cam: fr => around('sky', hD, fr, 15) });
  }

  const kt = A.kindM.map((r, ki) => ({ ki, n: SEL.month == null ? r.reduce((s, v) => s + v, 0) : r[SEL.month] })).filter(x => x.n).sort((a, b) => b.n - a.n);
  const kTop = kt.find(x => !idx.kinds[x.ki].ops);
  if (kTop) { const hd = bar('kinds', o => o.rk === idx.kinds[kTop.ki].key);
    S.push({ id: 'kinds', sec: 'kinds', kick: `定常運用を除いて最も多い種類`, big: idx.kinds[kTop.ki].label, txt: true, unit: `${fmt(kTop.n)} 件`,
      say: [`最も多い種類は「${idx.kinds[kTop.ki].label}」、${fmt(kTop.n)} 件です。`, '定常運用を除き、PR タイトルの接頭辞で分けています。'],
      head: hd, cam: fr => around('kinds', hd, fr) }); }

  if (SEL.repo == null && A.repoRank.length > 3) {
    const r3 = A.repoRank.slice(0, 3), rest = A.repoRank.slice(3), restN = rest.reduce((s, x) => s + x.n, 0), h3 = bar('city', o => o.ri === 0), hr = bar('city', o => o.ri >= 3);
    S.push({ id: 'top3', sec: 'city', kick: '上位 3 リポジトリがマージに占める割合', big: pc(k.top3), say: [`マージの ${pc(k.top3)} は、上位 3 つのリポジトリに集まっています。`, `${r3.map(r => r.name).join('、')} です。`],
      hl: o => o.ri < 3, head: h3, cam: fr => around('city', h3, fr) });
    S.push({ id: 'rest', sec: 'city', kick: `ほかの ${fmt(rest.length)} リポジトリ`, big: pc(restN / Math.max(1, k.prMerged)), unit: `${fmt(restN)} 件`, say: [`残りの ${fmt(rest.length)} リポジトリで ${pc(restN / Math.max(1, k.prMerged))}、${fmt(restN)} 件。`, `マージがあったのは、全部で ${fmt(A.repoRank.length)} リポジトリです。`],
      hl: o => o.ri >= 3, head: hr, cam: fr => around('city', hr, fr) });
  }

  if (k.leadMed != null) {
    const gb = A.grain.map(b => b[0] + b[1]), gN = Math.max(1, gb.reduce((a, v) => a + v, 0)), gTop = gb.indexOf(Math.max(...gb)), gUnit = Math.max(1, Math.ceil(gN / 20000));
    const gAt = bis => () => { const st = stg('grain'); if (!st) return null; let b = bis[0]; bis.forEach(x => { if (st.info.tops[x] > st.info.tops[b]) b = x; }); return { key: null, x: st.info.x0(b), y: st.info.tops[b] + 1.9, z: 0 }; };
    const gLgd = [SEL.noOps ? null : ['ops', '定常運用'], ['merged', '開発・制作'], ['hot', '1 日以上']].filter(Boolean), gCam = stageCam('grain');
    S.push({ id: 'lead', sec: 'lead', stage: 'grain', kick: 'PR 作成からマージまで（中央値）', big: fm(k.leadMed), txt: true, lgd: gLgd,
      say: ['マージした PR を 1 粒ずつ、かかった時間ごとに積みました。', gUnit > 1 ? `1 粒は PR ${gUnit} 件です。` : null, gTop === 6 ? `${pc(gb[gTop] / gN)} が 1 か月以上かかっています。中央値は ${fm(k.leadMed)} です。` : `最も多いのは ${GR_T[gTop]}の山で、${pc(gb[gTop] / gN)}。中央値は ${fm(k.leadMed)} です。`, k.smpN && k.smpReviewed / k.smpN < .2 ? 'レビューの記録がある PR は少なく、待ち時間はほとんどありません。' : null],
      head: gAt([gTop]), cam: gCam });
    S.push({ id: 'elite', sec: 'lead', stage: 'grain', kick: '1 日以内にマージ', big: pc(k.within[0]), say: [`1 日以内にマージされたのは ${pc(k.within[0])}。左の 4 つの山です。`, `DORA の区分に当てると、中央値は ${k.tier} 帯です。`, !SEL.noOps && k.leadDevMed != null && k.opsMerged > 0 ? `定常運用を除いても、中央値は ${fm(k.leadDevMed)} です。` : null],
      shl: b => b <= 3, head: gAt([0, 1, 2, 3]), cam: gCam });
    if (k.overDay) S.push({ id: 'tail', sec: 'lead', stage: 'grain', kick: '1 日を超えた PR（右の 3 つの山）', big: fmt(k.overDay), unit: '件', say: [`1 日を超えたのは ${fmt(k.overDay)} 件。全体の ${pc(k.overDay / Math.max(1, k.prMerged))} です。`, `1 週間を超えたのは ${fmt(k.overWeek)} 件。最長は ${fm(k.leadMax)} でした。`],
      shl: b => b >= 4, head: gAt([4, 5, 6]), cam: gCam });
  }

  if (k.prCreated) { const aTop = A.agentM.map((r, ai) => ({ ai, n: r.reduce((x, v) => x + v, 0) })).filter(x => AI_AGENTS.includes(idx.agents[x.ai].key)).sort((a, b) => b.n - a.n)[0], aKey = aTop ? idx.agents[aTop.ai].key : 'claude', hc = bar('agents', o => o.rk === aKey);
    S.push({ id: 'agents', sec: 'agents', kick: 'AI エージェントの署名がある PR', big: pc(k.ai / k.prCreated), say: [`PR の ${pc(k.ai / k.prCreated)} に、AI エージェントの署名があります。`, aTop && aTop.n ? `最も多いのは ${idx.agents[aTop.ai].label}、${fmt(aTop.n)} 件です。` : null, `署名のない PR は ${fmt(k.unknownN)} 件。手作業とは限りません。`],
      hl: o => o.rk === aKey, head: hc, cam: fr => around('agents', hc, fr) }); }

  if (k.actTot) {
    const ht = () => ({ key: 'terrain', x: dayX(Math.max(A.d0, A.d1 - 40)), y: 1.6, z: (21.5 - 12) * HZ });
    S.push({ id: 'terrain', sec: 'terrain', kick: '9〜19 時の外に起きた活動', big: pc(k.off), say: [isTall() ? '奥から手前へ日が進み、横が時刻。高さは活動の量です。' : '横が日、奥行きが時刻。高さは 1 時間ごとの活動の量です。', `活動の ${pc(k.off)} は、9 時から 19 時の外で起きています。`, `土日は ${pc(k.weekend)}。定期実行とエージェントは、時刻を問わず動きます。`],
      head: ht, cam: fr => strip('terrain', lerp(.3, recent, smooth(.05, .9, fr)), 13) });
    const ph = k.peakHi, phd = Math.floor(ph / 24), phh = ph % 24;
    S.push({ id: 'peakh', sec: 'terrain', kick: `1 時間の最大 ${dstr(phd)} ${phh} 時台`, big: fmt(k.peakH), unit: '件', say: [`1 時間の最大は ${dstr(phd)} ${phh} 時台、${fmt(k.peakH)} 件。`, `ふだんの中央値 ${fmt(k.actMed)} 件の、${Math.round(k.peakH / Math.max(1, k.actMed))} 倍です。`],
      hl: o => o.day === phd, head: () => ({ key: 'terrain', x: dayX(phd), y: 5.4, z: (phh + .5 - 12) * HZ }), cam: fr => zoom('terrain', dayX(phd), 7, { az: -.45 + fr * .3, pol: .95 }) });
  }
  if (k.prMerged) { const ord = k.mHourTot.map((v, h) => [v, h]).sort((a, b) => b[0] - a[0]), [t1, t2, t3] = ord, bmin = Math.min(...k.botHour), bmax = Math.max(...k.botHour);
    S.push({ id: 'clock', sec: null, stage: 'clock', kick: 'PR のマージが最も多い時刻', big: `${t1[1]} 時台`, txt: true, unit: `${fmt(t1[0])} 件`,
      say: ['マージした時刻を、24 時間の文字盤に並べました。上が 0 時です。', `最も多いのは ${t1[1]} 時台、${fmt(t1[0])} 件。`, t2[0] && t3[0] ? `${t2[1]} 時台と ${t3[1]} 時台が続きます。` : null, !SEL.noOps && k.mHourOps[t1[1]] ? `${t1[1]} 時台の ${pc(k.mHourOps[t1[1]] / t1[0])} は、定期実行による定常運用です。` : null, bmax > 0 ? (bmin / bmax >= .5 ? '床の色は自動の状態記録。こちらは時刻を問わず続きます。' : '床の色は自動の状態記録です。') : null],
      lgd: bmax > 0 ? [['merged', 'マージした PR'], ['hot', '自動の状態記録']] : null,
      head: () => { const st = stg('clock'); return st ? st.info.head(t1[1]) : null; }, hlTop: () => { const st = stg('clock'); return st ? st.top : null; }, cam: stageCam('clock') }); }
  if (cAll && cm.bot > 0) { const bi = bergInfo();
    S.push({ id: 'bot', sec: null, stage: 'berg', kick: 'コミットに占める自動の状態記録', big: pc(cm.bot / cAll), lgd: [['merged', 'PR のマージと直接コミット'], ['hot', '自動の状態記録']],
      say: [`コミットの ${pc(cm.bot / cAll)} は、自動の状態記録です。`, `定期実行のボットなどが状態を書き込むコミットで、${fmt(cm.bot)} 件あります。`, '柱 1 本が 1 日。水面の上と下は同じ縮尺です。', `${bi.first > A.d0 + 6 ? `${md(bi.first)} から増え、` : ''}最も多い日は ${fmt(bi.max)} 件でした。`],
      head: () => { const st = stg('berg'); return st ? { key: null, x: st.info.mx, y: -st.info.depth * .32, z: 0 } : null; }, cam: stageCam('berg') }); }

  if (k.actTot) { const dmin = k.dowTot.indexOf(Math.min(...k.dowTot)), hw = bar('week', o => o.w === k.dowTop && o.h === k.hourTop);
    S.push({ id: 'week', sec: 'week', kick: `最も活動が多い ${DOW[k.dowTop]}曜 ${k.hourTop} 時台`, big: fmt(A.week[k.dowTop][k.hourTop]), unit: '件', say: [`曜日と時刻で見ると、最も多いのは${DOW[k.dowTop]}曜の ${k.hourTop} 時台です。`, `曜日の差は小さく、最も少ない${DOW[dmin]}曜でも${DOW[k.dowTop]}曜の ${pc(k.dowTot[dmin] / Math.max(1, k.dowTot[k.dowTop]))} あります。`],
      hl: o => o.w === k.dowTop && o.h === k.hourTop, head: hw, cam: fr => ({ az: -.5 + fr * .25 }) }); }

  if (i.created) {
    S.push({ id: 'issue', sec: 'issue', kick: 'マージ済みの PR に到達した Issue（青）', big: pc(i.st[0] / i.created), unit: `${fmt(i.st[0])} 件`, say: [`起票した Issue は ${fmt(i.created)} 件。`, `そのうち ${pc(i.st[0] / i.created)}、${fmt(i.st[0])} 件がマージ済みの PR に届きました。`, k.issToMergeMed != null ? `起票から PR のマージまで、中央値は ${fm(k.issToMergeMed)} です。` : null],
      hl: o => o.st === 0, head: mid('issue', o => o.st === 0), cam: fr => ({ az: -.34 + fr * .2 }) });
    S.push({ id: 'backlog', sec: 'issue', kick: '期末時点で未クローズの Issue', big: fmt(i.backlog), unit: '件', say: [`期末の時点で、未クローズの Issue は ${fmt(i.backlog)} 件。`, `手つかずが ${fmt(i.st[4])} 件、PR はあるが未マージが ${fmt(i.st[1])} 件です。`],
      hl: o => o.st !== 0, head: mid('issue', o => o.st === 4 || (!i.st[4] && o.st !== 0)), cam: fr => ({ az: -.14 - fr * .2 }), lgd: ISS_ST.slice(1).map(([t, sw]) => [sw, t]) });
  }

  if (k.sizeN) S.push({ id: 'size', sec: 'size', kick: '変更行数の中央値', big: fmt(k.sizeMed), unit: '行', say: [`変更行数の中央値は ${fmt(k.sizeMed)} 行。`, `90% が ${fmt(k.sizeP90)} 行以内に収まっています。`, `詳細を取得できた ${fmt(k.sizeN)} 件での値です。`],
    head: bar('size', () => true), cam: fr => ({ az: .5 - fr * .25 }) });

  const mapS = S.find(x => x.map); if (mapS) mapS.big = `${S.length - 1} の数字`;
  S.push({ id: 'end', sec: null, end: true, kick: 'まとめ', big: '読み取れること', txt: true, text: '集計値から同じ規則で毎回書き直す所見。この下に、区画ごとの数字と定義が続く。',
    cam: fr => wide() ? { az: -.45 + fr * .2 } : { tx: BOARD.tx, bw: W + 5, bd: BOARD.tdepth + 2, az: -.1, pol: .8 } });
  return S;
}
/* 文の中の数字を数字の書体で強める */
function rich(p, text) { text.split(/(\d[\d,.]*\s?(?:%|件|日|分|時間|行|倍|リポジトリ|ポイント)?)/).forEach((t, i) => { if (t) p.append(i % 2 ? el('b', { text: t }) : t); }); return p; }
/* 字幕: 1 枚は 2 行までの短い文。読む時間（文字数 ÷ 7 秒 + 0.9 秒）に合わせて、場面の長さ（スクロール量）を決める */
const SVH_PER_SEC = 10, TAIL = 1.5;                      // 1 秒あたりのスクロール量（svh）と、次の場面へ移る時間（秒）
const cueDur = t => clamp(t.replace(/\s/g, '').length / 7 + .9, 2.2, 6);
function renderStory() {
  const host = $('#story'); host.textContent = ''; G.subKey = null;
  SC.forEach((s, si) => {
    const sec = el('section', { cls: s.end ? 'scene end' : 'scene', 'data-scene': s.id });
    if (s.end) { const c = el('div', { cls: 'cap' }), big = el('div', { cls: s.txt ? 'big txt' : 'big', text: s.big }); put(c, el('div', { cls: 'kick' }, el('span', { text: s.kick }), el('span', { text: `${si + 1} / ${SC.length}` })), big, el('p', { text: s.text }), findingList(null, false)); sec.append(c); }   // 最後の場面だけはページの流れに置く
    else {
      s.cues = (s.say || []).filter(Boolean).map(t => t.replace(/(未満|分|時間|日) (です|でした|だけです|あります)/g, '$1$2')); s.durs = s.cues.map(cueDur); const sum = s.durs.reduce((a, v) => a + v, 0);
      /* 時間で進む場面（冒頭）は、最後の字幕のぶんだけスクロールの長さを持つ */
      s.dur = (s.timed ? (s.durs[s.durs.length - 1] || 2) : sum) + TAIL; s.tail = TAIL / s.dur; s.hold = s.timed ? sum - (s.durs[s.durs.length - 1] || 0) : 0;
      const h = Math.max(60, s.dur * SVH_PER_SEC).toFixed(1); sec.style.height = h + 'vh'; if (window.CSS && CSS.supports('height', '1svh')) sec.style.height = h + 'svh';
      sec.append(el('p', { cls: 'vh', text: `${s.kick} ${s.big}${s.unit || ''} ${s.cues.join('')}` }));
    }
    host.append(sec);
  });
  /* 冒頭のタイトル */
  const t = SC[0] && SC[0].title, box = $('#title'); box.textContent = '';
  if (t) put(box, el('p', { cls: 'tk', text: t.kick }), el('p', { cls: 'tn' }, el('span', { id: 'tN', text: fmt(t.n) })), el('p', { cls: 'ts', text: t.sub }),
    el('p', { cls: 'tc' }, `${SC.length - 1} の場面で見る`, el('i', { text: '↓' })));
}
/* いま出す字幕の番号。スクロールで進む場面は場面の中の位置から、時間で進む場面は経過時間から決める */
function cueAt(s, fr) {
  if (!s || !s.cues || !s.cues.length) return -1;
  let t = s.timed ? (G.cueT || 0) : clamp(fr / (1 - s.tail), 0, 1) * (s.dur - TAIL), i = 0;
  while (i < s.durs.length - 1 && t >= s.durs[i]) t -= s.durs[i++];
  return i;
}
function setSub(s, ci) {
  const box = $('#caps'), on = !!s && !s.end && ci >= 0, key = on ? s.id + ':' + ci : '';
  if (G.subKey === key) return; G.subKey = key; box.classList.toggle('on', on); if (!on) return;
  const p = $('#subT'), lg = $('#subL'), dots = $('#subD'); p.textContent = ''; const line = el('span'); s.cues[ci].split(/(?<=[、。])/).forEach(part => line.append(rich(el('span', { cls: 'cl' }), part))); p.append(line); if (line.offsetHeight > parseFloat(getComputedStyle(p).lineHeight) * 2.4) line.classList.add('flow'); p.classList.remove('in');   // 句読点の後ろでだけ折り返す。3 行になるときは普通に流す void p.offsetWidth; p.classList.add('in');
  lg.textContent = ''; (s.lgd || []).forEach(([sw, t]) => lg.append(el('span', null, el('i', { style: `background:var(--${sw})` }), t)));
  dots.textContent = ''; if (s.cues.length > 1) s.cues.forEach((_, j) => dots.append(el('i', j === ci ? { cls: 'on' } : null)));
}
function updLive() { const s = SC[G.scene]; if (!s || !s.live || isDesk()) return; const [v, u] = s.live(); if (s.title) { const n = $('#tN'); if (n) n.textContent = v; } else { $('#hlV').textContent = v; $('#hlU').textContent = u; } }
function sceneView(s, fr) {
  const v = viewOf(s.sec || 'overview'); if (s.cam) Object.assign(v, s.cam(fr));
  if (!G.tall || (s.stage && STG.list[s.stage]) || s.hero) return v;
  /* 縦長の画面: 横に長い区画は、時間の軸が画面の縦に来るように回す（奥が古く、手前が今）。箱は縦横の比に合わせて取り直す */
  const isl = s.sec ? ISL[s.sec] : null, turn = 1.3 + (v.az + .2) * .4, rows = !!isl && isl.labs.some(o => o.grp === 'row');
  if (!isl) Object.assign(v, { pol: .55, ah: .66, cy: .47 });                    // 盤の全景は奥行きのほうが長いので、回さずに真上寄りから見る
  else if (isl.timed) Object.assign(v, { az: turn, pol: Math.min(v.pol, .84), bw: clamp(Math.max(v.bw, v.bd * 1.9), 8, 26), k: 1, ah: rows ? .56 : .64, cy: rows ? .52 : .47 });
  else Object.assign(v, { tx: isl.x, bw: isl.w + 1.6, bd: isl.d + 1.2, az: isl.w > isl.d * 1.15 ? turn : v.az * .4, pol: .62, k: .8, ah: .62, cy: .47 });
  return v;
}
function story() {
  if (isDesk() || !A || !G.ok || !SC.length) return;
  const steps = $$('#story .scene'), y = scrollY, n = steps.length; let i = 0; steps.forEach((s, j) => { if (s.offsetTop <= y + 1) i = j; });
  const top = steps[i].offsetTop, next = i < n - 1 ? steps[i + 1].offsetTop : top + steps[i].offsetHeight, fr = clamp((y - top) / Math.max(1, next - top), 0, 1);
  const sA = SC[i], sB = SC[Math.min(n - 1, i + 1)], a = sceneView(sA, fr), b = sceneView(sB, 0), e = i < n - 1 ? smooth(1 - (sA.tail || .22), 1, fr) : 0;
  for (const key of ['tx', 'ty', 'tz', 'bw', 'bd', 'bh', 'by', 'az', 'pol', 'k']) G.tgt[key] = lerp(a[key], b[key], e);
  const dAh = G.tall ? .64 : G.w >= 760 ? .6 : .52; G.tgt.ah = lerp(a.ah || dAh, b.ah || dAh, e);
  G.tgt.cy = lerp(a.cy || .46, b.cy || .46, e); G.tgt.ov = 0;
  const act = e < .5 ? i : i + 1, s = SC[act], changed = G.scene !== act; G.scene = act; G.sceneFr = act === i ? fr : 0;
  /* 舞台の場面では盤を沈め、舞台を出す。次が盤の場面なら、切り替わる手前で舞台を先に畳む */
  const onStage = x => x.stage && STG.list[x.stage] ? x.stage : null, stKey = onStage(s), aSt = onStage(sA), bSt = onStage(sB);
  if (STG.cur !== stKey) setStage(stKey, s.stageDur);
  STG.fade = !!stKey && act === i && e > .12 && bSt !== stKey;
  G.focus = !stKey && s.sec && ISL[s.sec] ? s.sec : null;
  Object.values(ISL).forEach(isl => { isl.gt = (!aSt && (!sA.sec || isl.key === sA.sec)) || (!bSt && e > (aSt ? .25 : .02) && (!sB.sec || isl.key === sB.sec)) ? 1 : 0; });
  if (!G.playing) G.Tt = s.T ? s.T(G.sceneFr) : G.Tend;
  if (changed) {
    const m = s.metric || 'act'; if (m !== G.metric) { G.metric = m; setTerrain(true); }
    G.hl = s.hl && !stKey ? { key: s.sec, fn: s.hl } : null; paint(); if (stKey) STG.list[stKey].hl(s.shl || null);
    LAB.forEach(l => { if (l.row) l.e.classList.toggle('dim', !!(G.hl && G.hl.key === l.isl.key && !G.hl.fn(l.row))); });
  }
  if (changed && s.timed) G.cueT = 0;
  setSub(s, cueAt(s, G.sceneFr));
  const tb = $('#title'); tb.style.opacity = s.title ? clamp(1 - (G.sceneFr - .3) / .3, 0, 1).toFixed(2) : 0; tb.style.transform = `translateY(${s.title ? (-G.sceneFr * 40).toFixed(1) : -40}px)`;
  if (changed) { $('#hlK').textContent = s.kick || ''; $('#hlV').textContent = s.big || ''; $('#hlU').textContent = s.unit || ''; $('#hl').classList.toggle('txt', !!s.txt); }
  updLive();
  const max = document.documentElement.scrollHeight - innerHeight, endY = steps[n - 1].offsetTop;
  $('#prog').style.width = (clamp(y / Math.max(1, Math.min(max, endY)), 0, 1) * 100).toFixed(1) + '%';
}
/* 自動再生: 一定の速さでスクロールする。画面を録画すればそのまま動画になる */
const AUTO = { on: false, y: 0, last: 0 };
function setAuto(on) {
  if (on && isDesk()) { storyMode = true; relayout(); }
  AUTO.on = on; document.documentElement.classList.toggle('auto', on);
  const b = $('#auto'); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '■ 停止' : '▶ 自動再生';
  if (on) { const end = $('#story .scene.end'); if (end && scrollY >= end.offsetTop - 4) scrollTo(0, 0); AUTO.y = scrollY; AUTO.last = 0; AUTO.hold = 0;
    if (scrollY < 40 && !reduce) { const t0 = SC[0]; G.cueT = 0; AUTO.hold = t0 ? t0.hold : 0; if (t0 && t0.stage && STG.list[t0.stage]) { STG.cur = null; setStage(t0.stage, t0.stageDur); } else { G.T = G.Tt = 0; G.playDur = 4.2; G.playing = true; } }      // 先頭からなら、1 年が立ち上がるタイトルを見せてから動き出す
    requestAnimationFrame(autoStep); }
}
function autoStep(t) {
  if (!AUTO.on) return;
  const steps = $$('#story .scene'), end = steps[steps.length - 1]; if (!end) return setAuto(false);
  const dt = AUTO.last ? Math.min(.1, (t - AUTO.last) / 1000) : 0; AUTO.last = t;
  if (AUTO.hold > 0) { AUTO.hold -= dt; return requestAnimationFrame(autoStep); }
  AUTO.y += dt * (steps[0].offsetHeight / SC[0].dur);
  const stop = end.offsetTop - innerHeight * .34;
  if (AUTO.y >= stop) { scrollTo(0, stop); return setAuto(false); }
  scrollTo(0, AUTO.y); requestAnimationFrame(autoStep);
}
function relayout() {
  const desk = isDesk(); document.documentElement.classList.toggle('desk', desk);
  $('#toExplore').hidden = !(deskMQ.matches && storyMode);
  if (!G.ok) return; const was = G.tall; resize();
  if (!desk && was !== G.tall && A) { SC = makeScenes(); renderStory(); buildWorld(); resize(); }   // 縦長かどうかで場面の文と立体の比が変わる
  if (desk) { G.Tt = G.Tend; G.hl = null; G.scene = -1; if (G.metric !== G.userMetric) { G.metric = G.userMetric; setTerrain(true); } setFocus(G.focus && (ISL[G.focus] || STG.list[G.focus]) ? G.focus : null); paint(); }
  else { $$('.step').forEach(s => s.classList.remove('on')); G.scene = -1; story(); }
}

/* ---------- 読み込み ---------- */
/* 読むデータの場所。既定は data/（公開用）。手元で伏せる前の台帳を見るときは ?data=ledger */
const DATA = (q => /^[A-Za-z0-9_\-/]{1,40}$/.test(q || '') && !/\.\./.test(q) ? q.replace(/\/+$/, '') : 'data')(new URLSearchParams(location.search).get('data'));
async function boot() {
  try {
    const r = await fetch(`${DATA}/index.json`, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${DATA}/index.json を読めません（${r.status}）`);
    idx = await r.json();
    fetch('tools/last-run.json', { cache: 'no-cache' }).then(q => q.ok ? q.json() : null).then(j => { if (j && typeof j === 'object') { RUN = j; staleNote(); } }).catch(() => {});
    const files = await Promise.all(idx.months.map(async m => { const q = await fetch(`${DATA}/${m.month}.json`, { cache: 'no-cache' }); if (!q.ok) throw new Error(`${DATA}/${m.month}.json を読めません（${q.status}）`); return q.json(); }));
    DB = buildDB(files); G.Tend = endMin / 1440; G.T = G.Tt = G.Tend;
    $$('.fMonth').forEach(sel => { sel.append(el('option', { value: '', text: '全期間' })); MON.forEach((m, i) => sel.append(el('option', { value: String(i), text: `${m.y} 年 ${m.label}${i === MON.length - 1 && !idx.months[idx.months.length - 1].complete ? '（途中）' : ''}` }))); });
    const fr = $('#fRepo'); fr.append(el('option', { value: '', text: `すべて（${idx.repos.length}）` }));
    idx.repos.map((x, i) => ({ x, i })).filter(o => o.x.pr_created + o.x.issues_created + o.x.commits > 0).sort((a, b) => b.x.pr_created - a.x.pr_created || b.x.commits - a.x.commits).forEach(o => fr.append(el('option', { value: String(o.i), text: `${o.x.name}（PR ${fmt(o.x.pr_created)}）` })));
    G.ok = initGL(); if (!G.ok) document.documentElement.classList.add('no3d');
    document.documentElement.classList.toggle('desk', isDesk());
    A = compute(); FIND = makeFindings(); renderCards(); SC = makeScenes(); renderStory(); bind();
    if (G.ok) { buildWorld(); resize(); if (isDesk()) { setFocus(null); Object.assign(G.cur, viewOf('overview'), { k: 1.25, az: -.75, ov: 0 }); } else { story(); Object.assign(G.cur, G.tgt, { k: G.tgt.k * 1.25, az: G.tgt.az + .25 }); if (!reduce && scrollY < 40 && !(SC[0] && SC[0].stage)) { G.T = G.Tt = 0; G.playDur = 4.2; G.playing = true; } } syncClock(true); requestAnimationFrame(frame); if (location.hash === '#play') setTimeout(() => setAuto(true), 1200); }
    else $$('.step').forEach(s => s.classList.add('on'));
  } catch (e) { fail(e); }
}
function fail(e) { const b = $('#err'); b.style.display = 'block'; b.textContent = 'データを表示できませんでした。' + (e && e.message ? e.message : '') + ' ページを再読み込みしてください。'; console.error(e); }
$('#defClose').addEventListener('click', () => $('#p-method').classList.remove('on'));
['wheel', 'touchstart', 'keydown'].forEach(ev => addEventListener(ev, e => { if (AUTO.on && !(e.target.closest && e.target.closest('#auto'))) setAuto(false); }, { passive: true }));
addEventListener('scroll', story, { passive: true });
addEventListener('resize', relayout);
deskMQ.addEventListener('change', relayout);
new MutationObserver(() => { if (G.ok && A) { refreshCols(); const f = G.focus; buildWorld(); G.scene = -1; if (isDesk()) setFocus(f); else story(); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (G.ok && A) { const f = G.focus; buildWorld(); G.scene = -1; if (isDesk()) setFocus(f); else story(); } });
addEventListener('claude:export', e => { if (A && e.detail && e.detail.setRows) e.detail.setRows('#prTbl', A.inScope.slice(-5000).reverse().map(p => ({ PR: `${idx.repos[p.r].name}#${p.n}`, 状態: STATE[p.s], タイトル: p.t, 種類: idx.kinds[p.k].label, 作成者: idx.agents[p.a].label, 作成: mstr(p.c), 行数: p.add < 0 ? '' : String(p.add + p.del), '作成→マージ': p.s === 0 ? fm(p.e - p.c) : '', URL: prUrl(p) || '' }))); });
boot();
})();
