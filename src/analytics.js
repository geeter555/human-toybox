// =========================================================================
// HUMAN TOYBOX — Cookieレス・プライバシー最優先 軽量アクセス解析モジュール
// ・2層分離設計:
//   1) 全体PV・流入元・国・Core Web Vitals → Cloudflare Web Analytics（Pages標準有効化 / Workers枠消費 0）
//   2) ゲーム内ファネル＆種目人気 → Umami Cloud Free（Cookieレス・GDPR準拠・Workers枠消費 0）
// ・個人情報（プレイヤー名・キャラ名・4桁ルーム番号・写真・IP等）はホワイトリスト制御で物理的に送信不可
// ・広告ブロッカー／オフライン／ID未設定時でも例外ゼロ＆ゲーム描画に 0ms 影響
// =========================================================================

const DEFAULT_UMAMI_WEBSITE_ID = '8134bba3-8ad5-4228-b8f0-49253dc7cabc';
const DEFAULT_UMAMI_SCRIPT_SRC = 'https://cloud.umami.is/script.js';
const DEFAULT_UMAMI_DOMAINS = 'human-toybox.pages.dev';
const CF_BEACON_SCRIPT_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

export const ALLOWED_ANALYTICS_EVENTS = new Set([
  'title_view',
  'lobby_enter',
  'cutout_open',
  'cutout_save',
  'match_start',
  'match_finish',
  'result_share',
  'online_room_action',
  'streamer_pack_action',
  'lang_switch'
]);

const ALLOWED_PROP_KEYS = new Set([
  'lang',
  'device',
  'pwa',
  'ref_host',
  'game',
  'mode',
  'custom_fighter',
  'duration_bucket',
  'action',
  'has_hurt_face',
  'has_censor',
  'fighter_type',
  'is_new',
  'to_lang',
  'enabled',
  'count'
]);

const SESSION_ONCE_EVENTS = new Set([
  'title_view',
  'lobby_enter',
  'cutout_open'
]);

const MAX_HISTORY = 50;
const MAX_PENDING_QUEUE = 30;
const DEDUPE_WINDOW_MS = 1500;
const MAX_STR_LEN = 32;

const analyticsHistory = [];
const pendingQueue = [];
const firedSessionOnce = new Set();
const recentEventTimes = new Map();

let initialized = false;
let externalScriptsAllowed = false;
let umamiWebsiteId = '';
let umamiScriptSrc = DEFAULT_UMAMI_SCRIPT_SRC;
let cfBeaconToken = '';
let flushTimerId = 0;

function readEnvValue(key) {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[key]) {
      return String(import.meta.env[key]).trim();
    }
  } catch (_) {}
  try {
    if (typeof window !== 'undefined' && window.__HTB_ANALYTICS_CONFIG__?.[key]) {
      return String(window.__HTB_ANALYTICS_CONFIG__[key]).trim();
    }
  } catch (_) {}
  return '';
}

function sanitizeStringVal(raw) {
  const s = String(raw || '').trim().toLowerCase();
  // 英数字・ハイフン・アンダースコア・ドット・プラスのみ許可（日本語名前・URLクエリ・自由入力を物理遮断）
  const cleaned = s.replace(/[^a-z0-9._+-]/g, '').slice(0, MAX_STR_LEN);
  return cleaned;
}

/**
 * プライバシー保護サニタイザ（ユニットテスト対象）
 * - 許可リスト外のイベント名・キー・個人識別情報はすべて落とす
 */
export function sanitizeAnalyticsPayload(eventName, props = {}) {
  const name = typeof eventName === 'string' ? eventName.trim() : '';
  if (!ALLOWED_ANALYTICS_EVENTS.has(name)) return null;

  const clean = {};
  if (props && typeof props === 'object') {
    for (const [k, v] of Object.entries(props)) {
      if (!ALLOWED_PROP_KEYS.has(k)) continue;
      if (v === undefined || v === null) continue;
      if (typeof v === 'boolean') {
        clean[k] = v;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        clean[k] = Math.max(0, Math.min(9999, Math.round(v)));
      } else if (typeof v === 'string') {
        const sv = sanitizeStringVal(v);
        if (sv) clean[k] = sv;
      }
    }
  }
  return { name, props: clean };
}

export function bucketDurationSec(sec) {
  const s = Number(sec);
  if (!Number.isFinite(s) || s < 0) return 'unknown';
  if (s < 30) return '0-30s';
  if (s < 90) return '30-90s';
  if (s < 180) return '90-180s';
  return '180s+';
}

export function detectDeviceCategory() {
  if (typeof window === 'undefined') return 'desktop';
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  if (coarse || window.innerWidth <= 820) return 'mobile';
  return 'desktop';
}

export function detectStandalonePwa() {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true
    );
  } catch (_) {
    return false;
  }
}

export function extractSafeReferrerHost() {
  if (typeof document === 'undefined' || !document.referrer) return 'direct';
  try {
    const u = new URL(document.referrer);
    if (typeof location !== 'undefined' && u.hostname === location.hostname) return 'self';
    return sanitizeStringVal(u.hostname) || 'other';
  } catch (_) {
    return 'other';
  }
}

function flushQueueToUmami() {
  if (typeof window === 'undefined') return false;
  const umami = window.umami;
  if (!umami || typeof umami.track !== 'function') return false;
  while (pendingQueue.length > 0) {
    const item = pendingQueue.shift();
    try {
      umami.track(item.name, item.props);
    } catch (_) {}
  }
  return true;
}

function scheduleFlushPoll() {
  if (!umamiWebsiteId || flushTimerId || typeof window === 'undefined') return;
  let attempts = 0;
  flushTimerId = window.setInterval(() => {
    attempts++;
    if (flushQueueToUmami() || attempts >= 30) {
      window.clearInterval(flushTimerId);
      flushTimerId = 0;
      if (attempts >= 30 && pendingQueue.length > 0) {
        pendingQueue.length = 0;
      }
    }
  }, 400);
}

function injectScriptOnce(id, attrs) {
  if (typeof document === 'undefined') return;
  if (document.getElementById(id)) return;
  try {
    const sc = document.createElement('script');
    sc.id = id;
    sc.defer = true;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'src') sc.src = v;
      else sc.setAttribute(k, v);
    }
    sc.addEventListener('load', () => {
      flushQueueToUmami();
    });
    (document.head || document.body || document.documentElement).appendChild(sc);
  } catch (_) {}
}

/**
 * アクセス解析の初期化（アプリ起動時に1回呼ぶ）
 * - localhost / file:// では外部送信スクリプトを自動抑止（テスト・開発ノイズ混入防止）
 */
export function initAnalytics(opts = {}) {
  if (initialized) return getAnalyticsStatus();
  initialized = true;

  umamiWebsiteId = String(opts.umamiWebsiteId ?? (readEnvValue('VITE_UMAMI_WEBSITE_ID') || DEFAULT_UMAMI_WEBSITE_ID)).trim();
  umamiScriptSrc = String(opts.umamiSrc ?? readEnvValue('VITE_UMAMI_SRC') ?? DEFAULT_UMAMI_SCRIPT_SRC).trim() || DEFAULT_UMAMI_SCRIPT_SRC;
  cfBeaconToken = String(opts.cfBeaconToken ?? readEnvValue('VITE_CF_BEACON_TOKEN') ?? '').trim();

  const isLocalHost = typeof location !== 'undefined' && (
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1' ||
    location.protocol === 'file:'
  );
  const allowExternal = Boolean(opts.forceExternal) || !isLocalHost;
  externalScriptsAllowed = allowExternal;

  if (allowExternal && umamiWebsiteId) {
    injectScriptOnce('htb-umami-script', {
      src: umamiScriptSrc,
      'data-website-id': umamiWebsiteId,
      'data-domains': DEFAULT_UMAMI_DOMAINS,
      'data-do-not-track': 'true',
      'data-auto-track': 'true'
    });
  }

  // Pages管理画面での自動有効化を推奨するが、手動トークン指定時にも対応（SPA仮想パス計測はOFF）
  if (allowExternal && cfBeaconToken) {
    injectScriptOnce('htb-cf-beacon-script', {
      src: CF_BEACON_SCRIPT_SRC,
      'data-cf-beacon': JSON.stringify({ token: cfBeaconToken, spa: false })
    });
  }

  if (typeof window !== 'undefined') {
    window.__HTB_ANALYTICS__ = {
      getStatus: getAnalyticsStatus,
      getHistory: getAnalyticsHistory
    };
  }
  return getAnalyticsStatus();
}

export function trackAnalyticsEvent(eventName, props = {}) {
  const sanitized = sanitizeAnalyticsPayload(eventName, props);
  if (!sanitized) return false;

  if (SESSION_ONCE_EVENTS.has(sanitized.name)) {
    if (firedSessionOnce.has(sanitized.name)) return false;
    firedSessionOnce.add(sanitized.name);
  }

  const now = Date.now();
  const dedupeKey = `${sanitized.name}:${JSON.stringify(sanitized.props)}`;
  const prevAt = recentEventTimes.get(dedupeKey) || 0;
  if (now - prevAt < DEDUPE_WINDOW_MS) return false;
  recentEventTimes.set(dedupeKey, now);
  if (recentEventTimes.size > 80) {
    const oldestKey = recentEventTimes.keys().next().value;
    if (oldestKey) recentEventTimes.delete(oldestKey);
  }

  analyticsHistory.push({
    name: sanitized.name,
    props: sanitized.props,
    at: now
  });
  if (analyticsHistory.length > MAX_HISTORY) {
    analyticsHistory.splice(0, analyticsHistory.length - MAX_HISTORY);
  }

  if (typeof window !== 'undefined' && window.umami && typeof window.umami.track === 'function') {
    try {
      window.umami.track(sanitized.name, sanitized.props);
      return true;
    } catch (_) {
      return false;
    }
  }

  if (externalScriptsAllowed && umamiWebsiteId) {
    if (pendingQueue.length >= MAX_PENDING_QUEUE) pendingQueue.shift();
    pendingQueue.push(sanitized);
    scheduleFlushPoll();
  }
  return true;
}

export function getAnalyticsHistory() {
  return analyticsHistory.map((e) => ({ ...e, props: { ...e.props } }));
}

export function getAnalyticsStatus() {
  return {
    initialized,
    cookieless: true,
    umamiConfigured: Boolean(umamiWebsiteId),
    cfBeaconManualConfigured: Boolean(cfBeaconToken),
    eventCount: analyticsHistory.length
  };
}

export function __resetAnalyticsForTest() {
  analyticsHistory.length = 0;
  pendingQueue.length = 0;
  firedSessionOnce.clear();
  recentEventTimes.clear();
  initialized = false;
  externalScriptsAllowed = false;
  umamiWebsiteId = '';
  cfBeaconToken = '';
}
