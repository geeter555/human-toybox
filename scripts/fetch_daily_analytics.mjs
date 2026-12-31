// =========================================================================
// HUMAN TOYBOX — 日次アクセス解析＆ファネル・人気種目スナップショット自動収集スクリプト
// ・Umami Cloud 閲覧専用 Share URL（.env.local の UMAMI_READONLY_SHARE_URL）
//   および Worker 人気No.1集計 API（/stats/popular）から最新実測値を一括取得
// ・公開リポジトリには Share URL / トークンを一切ハードコードしない（Rule 18厳守）
// ・使い方:
//   node scripts/fetch_daily_analytics.mjs            (標準Markdown+JSONサマリ出力)
//   node scripts/fetch_daily_analytics.mjs --record   (reports/analytics/daily_snapshots.jsonl に日次記録＆前日比算出)
//   node scripts/fetch_daily_analytics.mjs --json     (機械可読JSONのみ出力)
// =========================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const ENV_LOCAL_PATH = path.join(ROOT, '.env.local');
const SNAPSHOT_DIR = path.join(ROOT, 'reports', 'analytics');
const SNAPSHOT_FILE = path.join(SNAPSHOT_DIR, 'daily_snapshots.jsonl');
const POPULAR_STATS_URL = 'https://human-toybox-relay.geeteru-games.workers.dev/stats/popular';

/**
 * .env.local 形式のテキストを安全にパースする（純粋関数・ユニットテスト対象）
 */
export function parseEnvLocal(rawText = '') {
  const out = {};
  for (const rawLine of String(rawText).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1).trim();
    }
    if (key) out[key] = val;
  }
  return out;
}

/**
 * リダイレクト後のUmami Share URLからリージョン別APIベースURLとshareSlugを抽出する
 */
export function resolveUmamiShareEndpoints(finalShareUrl) {
  const u = new URL(String(finalShareUrl).trim());
  const m = u.pathname.match(/^(.*?)\/share\/([A-Za-z0-9_-]+)/);
  if (!m) {
    throw new Error(`Invalid Umami share URL path: ${u.pathname}`);
  }
  const regionPrefix = m[1] || '';
  const slug = m[2];
  const apiBase = `${u.origin}${regionPrefix}/api`;
  return { origin: u.origin, regionPrefix, slug, apiBase };
}

function toCountMap(items = []) {
  const map = {};
  if (!Array.isArray(items)) return map;
  for (const it of items) {
    const k = String(it?.x ?? it?.value ?? '').trim() || '(direct/none)';
    const n = Number(it?.y ?? it?.total ?? 0);
    if (Number.isFinite(n)) {
      map[k] = (map[k] || 0) + n;
    }
  }
  return map;
}

function pct(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return 0;
  return Math.round((num / den) * 1000) / 10;
}

/**
 * 収集したメトリクスからファネル転換率・クローラー混入率・横長PV制作適期シグナルを算出する（ユニットテスト対象）
 */
export function computeFunnelAndDiagnostics({ stats24h = {}, stats7d = {}, stats30d = {}, events24h = {}, events7d = {}, popular = {} } = {}) {
  const calcWindow = (stats, ev) => {
    const visitors = Number(stats.visitors || 0);
    const visits = Number(stats.visits || 0);
    const pageviews = Number(stats.pageviews || 0);
    const bounces = Number(stats.bounces || 0);
    const totaltime = Number(stats.totaltime || 0);

    const titleView = Number(ev.title_view || 0);
    const lobbyEnter = Number(ev.lobby_enter || 0);
    const matchStart = Number(ev.match_start || 0);
    const matchFinish = Number(ev.match_finish || 0);
    const cutoutOpen = Number(ev.cutout_open || 0);
    const cutoutSave = Number(ev.cutout_save || 0);
    const onlineAction = Number(ev.online_room_action || 0);
    const resultShare = Number(ev.result_share || 0);
    const packAction = Number(ev.streamer_pack_action || 0);
    const langSwitch = Number(ev.lang_switch || 0);

    const activePlayersEst = Math.max(lobbyEnter, matchStart > 0 ? 1 : 0);
    const titleOnlyCount = Math.max(0, titleView - Math.max(lobbyEnter, matchStart));

    return {
      visitors,
      visits,
      pageviews,
      bounceRatePct: pct(bounces, visits || visitors),
      avgVisitSec: visits > 0 ? Math.round(totaltime / visits) : 0,
      events: {
        title_view: titleView,
        lobby_enter: lobbyEnter,
        match_start: matchStart,
        match_finish: matchFinish,
        cutout_open: cutoutOpen,
        cutout_save: cutoutSave,
        online_room_action: onlineAction,
        result_share: resultShare,
        streamer_pack_action: packAction,
        lang_switch: langSwitch
      },
      rates: {
        titleToLobbyPct: pct(lobbyEnter, titleView),
        titleToMatchPct: pct(matchStart, titleView),
        matchFinishRatePct: pct(matchFinish, matchStart),
        matchesPerActivePlayer: activePlayersEst > 0 ? Math.round((matchStart / activePlayersEst) * 100) / 100 : 0,
        cutoutSaveRatePct: pct(cutoutSave, cutoutOpen),
        sharePerFinishPct: pct(resultShare, matchFinish),
        onlinePerPlayerPct: pct(onlineAction, activePlayersEst),
        titleOnlyRatioPct: pct(titleOnlyCount, titleView)
      }
    };
  };

  const w24 = calcWindow(stats24h, events24h);
  const w7 = calcWindow(stats7d, events7d);
  const visitors30d = Number(stats30d.visitors || w7.visitors || 0);
  const totalRecordedPlays = Number(popular.totalPlays || 0);

  // 横長PV（30〜45秒通常動画）制作適期シグナル判定:
  // 目安: 累計訪問150人以上 または 通算プレイ数50試合到達（人気No.1自動切替到達）
  const pvReady = visitors30d >= 150 || totalRecordedPlays >= 50 || w7.events.match_start >= 80;
  const pvReadinessReason = pvReady
    ? `適期到達（30日訪問=${visitors30d}人 / 通算記録試合=${totalRecordedPlays}戦 / 7日試合開始=${w7.events.match_start}回）— ウケている種目・流入切り口のデータが揃ったため30〜45秒横長PV制作を提案すること`
    : `データ蓄積フェーズ（30日訪問=${visitors30d}/150人, 通算記録試合=${totalRecordedPlays}/50戦）— ショート動画3〜5本の反応蓄積＆次期アプデ実装を優先`;

  return {
    window24h: w24,
    window7d: w7,
    visitors30d,
    popularStats: {
      totalPlays: totalRecordedPlays,
      minThreshold: Number(popular.minThreshold || 50),
      thresholdReached: Boolean(popular.thresholdReached),
      topGame: popular.topGame || 'bridge',
      counts: popular.counts || {}
    },
    pvTimingSignal: {
      ready: pvReady,
      summary: pvReadinessReason
    }
  };
}

function getJstDateString(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 3600 * 1000);
  return jst.toISOString().slice(0, 10);
}

function getJstTimestamp(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * 3600 * 1000);
  return jst.toISOString().replace('T', ' ').slice(0, 19) + ' JST';
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'HumanToybox-DailyAnalytics/1.0',
      Accept: 'application/json',
      ...headers
    }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${url}`);
  }
  return res.json();
}

export async function collectDailyAnalytics({ recordSnapshot = false } = {}) {
  let envVars = {};
  if (fs.existsSync(ENV_LOCAL_PATH)) {
    envVars = parseEnvLocal(fs.readFileSync(ENV_LOCAL_PATH, 'utf8'));
  }
  const shareUrl = (process.env.UMAMI_READONLY_SHARE_URL || envVars.UMAMI_READONLY_SHARE_URL || '').trim();
  if (!shareUrl) {
    throw new Error('UMAMI_READONLY_SHARE_URL is not configured in .env.local');
  }

  // Follow redirect to discover regional Umami Cloud path (e.g. /analytics/us/share/<slug>)
  const redirectProbe = await fetch(shareUrl, { redirect: 'follow' });
  const { slug, apiBase } = resolveUmamiShareEndpoints(redirectProbe.url || shareUrl);

  const shareInfo = await fetchJson(`${apiBase}/share/${slug}`);
  const { websiteId, shareId, token } = shareInfo;
  const shareCtx = Buffer.from(JSON.stringify({ shareId })).toString('base64');
  const authHeaders = {
    'x-umami-share-token': token,
    'x-umami-share-context': shareCtx
  };

  const endAt = Date.now();
  const start24h = endAt - 24 * 3600 * 1000;
  const start7d = endAt - 7 * 86400 * 1000;
  const start30d = endAt - 30 * 86400 * 1000;

  const qStats = (s) => fetchJson(`${apiBase}/websites/${websiteId}/stats?startAt=${s}&endAt=${endAt}`, authHeaders);
  const qMetric = (s, type) => fetchJson(`${apiBase}/websites/${websiteId}/metrics?startAt=${s}&endAt=${endAt}&type=${type}`, authHeaders);

  const [
    stats24h,
    stats7d,
    stats30d,
    ev24Raw,
    ev7Raw,
    ref24Raw,
    ref7Raw,
    country24Raw,
    country7Raw,
    device24Raw,
    device7Raw,
    browser7Raw,
    path7Raw,
    popular
  ] = await Promise.all([
    qStats(start24h),
    qStats(start7d),
    qStats(start30d),
    qMetric(start24h, 'event'),
    qMetric(start7d, 'event'),
    qMetric(start24h, 'referrer'),
    qMetric(start7d, 'referrer'),
    qMetric(start24h, 'country'),
    qMetric(start7d, 'country'),
    qMetric(start24h, 'device'),
    qMetric(start7d, 'device'),
    qMetric(start7d, 'browser'),
    qMetric(start7d, 'path'),
    fetchJson(POPULAR_STATS_URL).catch((err) => ({ ok: false, error: String(err?.message || err) }))
  ]);

  // Event property values (7d) for deeper game/mode/share diagnosis
  const targetProps = [
    ['match_start', 'game'],
    ['match_start', 'mode'],
    ['match_start', 'custom_fighter'],
    ['match_finish', 'duration_bucket'],
    ['cutout_save', 'fighter_type'],
    ['cutout_save', 'has_hurt_face'],
    ['cutout_save', 'has_censor'],
    ['online_room_action', 'action'],
    ['result_share', 'action'],
    ['lobby_enter', 'lang']
  ];
  const propBreakdowns7d = {};
  await Promise.all(
    targetProps.map(async ([evName, propName]) => {
      try {
        const rows = await fetchJson(
          `${apiBase}/websites/${websiteId}/event-data/values?startAt=${start7d}&endAt=${endAt}&event=${encodeURIComponent(evName)}&propertyName=${encodeURIComponent(propName)}`,
          authHeaders
        );
        const mapped = toCountMap(rows);
        if (Object.keys(mapped).length > 0) {
          propBreakdowns7d[`${evName}.${propName}`] = mapped;
        }
      } catch (_) {}
    })
  );

  const events24h = toCountMap(ev24Raw);
  const events7d = toCountMap(ev7Raw);
  const diag = computeFunnelAndDiagnostics({
    stats24h,
    stats7d,
    stats30d,
    events24h,
    events7d,
    popular
  });

  const todayJst = getJstDateString();
  const capturedAtJst = getJstTimestamp();

  let previousSnapshot = null;
  let existingLines = [];
  if (fs.existsSync(SNAPSHOT_FILE)) {
    existingLines = fs
      .readFileSync(SNAPSHOT_FILE, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch (_) {
          return null;
        }
      })
      .filter(Boolean);
    const priorDays = existingLines.filter((x) => x.dateJst && x.dateJst < todayJst);
    if (priorDays.length > 0) {
      previousSnapshot = priorDays[priorDays.length - 1];
    }
  }

  const snapshotEntry = {
    dateJst: todayJst,
    capturedAtJst,
    visitors24h: diag.window24h.visitors,
    pageviews24h: diag.window24h.pageviews,
    avgVisitSec24h: diag.window24h.avgVisitSec,
    events24h: diag.window24h.events,
    visitors7d: diag.window7d.visitors,
    events7d: diag.window7d.events,
    popularTotalPlays: diag.popularStats.totalPlays,
    popularCounts: diag.popularStats.counts
  };

  if (recordSnapshot) {
    fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    const kept = existingLines.filter((x) => x.dateJst !== todayJst);
    kept.push(snapshotEntry);
    // Keep last 180 days max
    const trimmed = kept.slice(-180);
    fs.writeFileSync(SNAPSHOT_FILE, trimmed.map((x) => JSON.stringify(x)).join('\n') + '\n', 'utf8');
  }

  const dayOverDay = previousSnapshot
    ? {
        prevDateJst: previousSnapshot.dateJst,
        visitors24hDiff: snapshotEntry.visitors24h - Number(previousSnapshot.visitors24h || 0),
        pageviews24hDiff: snapshotEntry.pageviews24h - Number(previousSnapshot.pageviews24h || 0),
        matchStart24hDiff: snapshotEntry.events24h.match_start - Number(previousSnapshot.events24h?.match_start || 0),
        popularTotalPlaysDiff: snapshotEntry.popularTotalPlays - Number(previousSnapshot.popularTotalPlays || 0)
      }
    : null;

  return {
    capturedAtJst,
    dateJst: todayJst,
    diagnostics: diag,
    breakdowns24h: {
      referrers: toCountMap(ref24Raw),
      countries: toCountMap(country24Raw),
      devices: toCountMap(device24Raw)
    },
    breakdowns7d: {
      referrers: toCountMap(ref7Raw),
      countries: toCountMap(country7Raw),
      devices: toCountMap(device7Raw),
      browsers: toCountMap(browser7Raw),
      paths: toCountMap(path7Raw),
      eventProperties: propBreakdowns7d
    },
    dayOverDay
  };
}

function fmtMapInline(obj = {}) {
  const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return 'なし';
  return entries.map(([k, v]) => `${k}: ${v}`).join(' / ');
}

function fmtSigned(n) {
  const v = Number(n || 0);
  return v >= 0 ? `+${v}` : `${v}`;
}

export function formatAnalyticsMarkdown(report) {
  const w24 = report.diagnostics.window24h;
  const w7 = report.diagnostics.window7d;
  const pop = report.diagnostics.popularStats;
  const dod = report.dayOverDay;

  const lines = [
    `## HUMAN TOYBOX 日次アクセス解析スナップショット（${report.capturedAtJst}）`,
    '',
    '### 1. トラフィック＆エンゲージメント概要',
    '| 指標 | 過去24時間 (24h) | 過去7日間 (7d) | 前回日次記録比 |',
    '|---|---:|---:|---:|',
    `| 訪問者数 (Visitors) | **${w24.visitors}人** | **${w7.visitors}人** | ${dod ? `${fmtSigned(dod.visitors24hDiff)}人 (vs ${dod.prevDateJst})` : '初回記録'} |`,
    `| ページ閲覧数 (Views) | **${w24.pageviews} PV** | **${w7.pageviews} PV** | ${dod ? `${fmtSigned(dod.pageviews24hDiff)} PV` : '初回記録'} |`,
    `| 直帰率 (Bounce Rate) | ${w24.bounceRatePct}% | ${w7.bounceRatePct}% | - |`,
    `| 平均滞在時間 | ${w24.avgVisitSec}秒 | ${w7.avgVisitSec}秒 | - |`,
    '',
    '### 2. 流入元・国・デバイス内訳',
    `- **流入元 (24h)**: ${fmtMapInline(report.breakdowns24h.referrers)}`,
    `- **流入元 (7d)**: ${fmtMapInline(report.breakdowns7d.referrers)}`,
    `- **国別 (24h)**: ${fmtMapInline(report.breakdowns24h.countries)}`,
    `- **国別 (7d)**: ${fmtMapInline(report.breakdowns7d.countries)}`,
    `- **デバイス (24h)**: ${fmtMapInline(report.breakdowns24h.devices)} ／ **(7d)**: ${fmtMapInline(report.breakdowns7d.devices)}`,
    `- **ブラウザ/WebView (7d)**: ${fmtMapInline(report.breakdowns7d.browsers)}`,
    `- **ランディングURL (7d)**: ${fmtMapInline(report.breakdowns7d.paths)}`,
    '',
    '### 3. ゲーム内10イベント転換ファネル',
    '| ファネル段階 / イベント | 24h 回数 | 7d 回数 | 転換率・健全性指標 (24h / 7d) |',
    '|---|---:|---:|---|',
    `| \`title_view\`（タイトル表示） | ${w24.events.title_view} | ${w7.events.title_view} | タイトルのみ離脱比: ${w24.rates.titleOnlyRatioPct}% / ${w7.rates.titleOnlyRatioPct}% |`,
    `| \`lobby_enter\`（ロビー突入） | ${w24.events.lobby_enter} | ${w7.events.lobby_enter} | タイトル→ロビー率: ${w24.rates.titleToLobbyPct}% / ${w7.rates.titleToLobbyPct}% |`,
    `| \`match_start\`（試合開始） | **${w24.events.match_start}** | **${w7.events.match_start}** | 1アクティブ人あたり平均 ${w24.rates.matchesPerActivePlayer}戦 / ${w7.rates.matchesPerActivePlayer}戦 |`,
    `| \`match_finish\`（試合完走） | **${w24.events.match_finish}** | **${w7.events.match_finish}** | **試合完走率: ${w24.rates.matchFinishRatePct}% / ${w7.rates.matchFinishRatePct}%** |`,
    `| \`cutout_open\` → \`cutout_save\` | ${w24.events.cutout_open} → ${w24.events.cutout_save} | ${w7.events.cutout_open} → ${w7.events.cutout_save} | キャラ保存完了率: ${w24.rates.cutoutSaveRatePct}% / ${w7.rates.cutoutSaveRatePct}% |`,
    `| \`online_room_action\`（4桁ルーム） | ${w24.events.online_room_action} | ${w7.events.online_room_action} | オンライン利用率: ${w24.rates.onlinePerPlayerPct}% / ${w7.rates.onlinePerPlayerPct}% |`,
    `| \`result_share\`（決着画像保存/共有） | ${w24.events.result_share} | ${w7.events.result_share} | 完走後シェア率: ${w24.rates.sharePerFinishPct}% / ${w7.rates.sharePerFinishPct}% |`,
    `| \`streamer_pack_action\` / \`lang_switch\` | ${w24.events.streamer_pack_action} / ${w24.events.lang_switch} | ${w7.events.streamer_pack_action} / ${w7.events.lang_switch} | - |`,
    '',
    '### 4. 種目別人気＆イベント詳細プロパティ (7d / Worker累積)',
    `- **Worker本番累積プレイ集計 (\`/stats/popular\`)**: 通算 **${pop.totalPlays} / ${pop.minThreshold}試合**（自動切替有効=${pop.thresholdReached}・現在バッジ表示=\`${pop.topGame}\`）｜内訳: ${fmtMapInline(pop.counts)}`,
    ...Object.entries(report.breakdowns7d.eventProperties).map(([k, v]) => `- **\`${k}\` (7d)**: ${fmtMapInline(v)}`),
    '',
    '### 5. 横長PV（通常動画）制作タイミング自動判定シグナル',
    `- **判定**: **${report.diagnostics.pvTimingSignal.ready ? '🟢 制作適期到達！' : '🟡 データ蓄積フェーズ'}** — ${report.diagnostics.pvTimingSignal.summary}`
  ];
  return lines.join('\n');
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCli) {
  const args = new Set(process.argv.slice(2));
  const recordSnapshot = args.has('--record');
  const jsonOnly = args.has('--json');
  collectDailyAnalytics({ recordSnapshot })
    .then((report) => {
      if (jsonOnly) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatAnalyticsMarkdown(report));
      }
    })
    .catch((err) => {
      console.error(`[fetch_daily_analytics] ERROR: ${err?.message || err}`);
      process.exit(1);
    });
}
