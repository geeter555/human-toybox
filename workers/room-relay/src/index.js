// =========================================================================
// HUMAN TOYBOX — Cloudflare Workers + SQLite Durable Object Room Relay
// ・Workers Free Plan（0円枠）完全対応：SQLite DO + WebSocket Hibernation API
// ・無通信ハートビート（ping/pong）は AutoResponse により DO を起動せず消費 0 GB-s
// ・入口防御（WAF相当）：機密パス探索遮断 / スキャナUA遮断 / Originホワイトリスト / IP接続レート制限
// ・1ルーム2名ロック / 同一clientId瞬断復帰 / 2MB上限 / メッセージレート制限 / 5種目100%互換
// =========================================================================

import { DurableObject } from 'cloudflare:workers';
import {
  POPULAR_GAME_KEYS,
  DEFAULT_POPULAR_GAME,
  POPULAR_MIN_TOTAL_PLAYS,
  computePopularGamePayload
} from './popular_stats.js';

export { POPULAR_GAME_KEYS, DEFAULT_POPULAR_GAME, POPULAR_MIN_TOTAL_PLAYS, computePopularGamePayload };

const MAX_MSG_BYTES = 2 * 1024 * 1024; // 2 MB（512×512 PNGキャラ＋変顔一括送信を余裕で収容）
const ALLOWED_RELAY_TYPES = new Set([
  'hello_fighter',
  'update_name',
  'lobby_poke',
  'sync_lobby_state',
  'guest_ready',
  'start_match',
  'game_action'
]);
const HOST_ONLY_RELAY_TYPES = new Set(['start_match', 'sync_lobby_state']);
const GUEST_ONLY_RELAY_TYPES = new Set(['guest_ready']);
const RATE_WINDOW_MS = 1000;
const RATE_MAX_MSGS = 45;
const TOKEN_BUCKET_CAPACITY = 45;
const TOKEN_REFILL_PER_MS = RATE_MAX_MSGS / RATE_WINDOW_MS;

// Worker入口（DO起動前）の同一IP WebSocket接続試行レート制限（4桁ルーム総当たりスキャン＆枠枯渇防止）
// 企業Wi-Fi・学校・配信イベント等の同一IP同時接続（数名〜十数名）は余裕で通しつつボット連打を遮断
const IP_UPGRADE_WINDOW_MS = 10000;
const IP_UPGRADE_MAX_ATTEMPTS = 25;
const ipUpgradeBuckets = new Map();

// 人気No.1種目集計用の独立IPレート制限（WebSocket接続枠と分離し、ボット連打によるランキング汚染を防止）
const IP_STATS_WINDOW_MS = 60000;
const IP_STATS_MAX_REPORTS = 15;
const ipStatsBuckets = new Map();

const POPULAR_DO_NAME = 'global-popular-stats-v1';
const POPULAR_EDGE_CACHE_URL = 'https://human-toybox-relay.geeteru-games.workers.dev/__edge_cache/popular_stats_v1';

const SENSITIVE_SCAN_RE = /(?:\/\.env|\/\.git|\/wp-login\.php|\/xmlrpc\.php|\/phpinfo|\/admin|\/ops)/i;
const BLOCKED_SCANNER_UA_RE = /(?:sqlmap|nikto|masscan|nuclei|zgrab|dirbuster|gobuster)/i;

/**
 * WebSocket / CORS 接続を許可する正規オリジン判定（外部サイトのタダ乗り・CSWSH・枠消費を遮断）
 */
export function isAllowedRelayOrigin(origin, env = null) {
  if (!origin || typeof origin !== 'string') return false;
  const norm = origin.trim().replace(/\/+$/, '');
  if (norm === 'https://human-toybox.pages.dev') return true;
  if (/^https:\/\/[a-z0-9-]+\.human-toybox\.pages\.dev$/i.test(norm)) return true;
  if (norm === 'https://html-classic.itch.zone' || norm === 'https://html.itch.zone') return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(norm)) return true;
  if (norm === 'capacitor://localhost' || norm === 'ionic://localhost') return true;

  const extra = env && typeof env.EXTRA_ALLOWED_ORIGINS === 'string' ? env.EXTRA_ALLOWED_ORIGINS : '';
  if (extra) {
    const allowedExtra = extra
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    if (allowedExtra.includes(norm)) return true;
  }
  return false;
}

export function isBlockedScannerRequest(request, pathname = '') {
  if (pathname && SENSITIVE_SCAN_RE.test(pathname)) return true;
  const ua = (request.headers.get('User-Agent') || '').trim();
  if (!ua || BLOCKED_SCANNER_UA_RE.test(ua)) return true;
  return false;
}

function checkIpUpgradeRateLimit(ip) {
  const key = ip || 'unknown';
  const now = Date.now();
  if (ipUpgradeBuckets.size > 2000) {
    for (const [k, v] of ipUpgradeBuckets.entries()) {
      if (now - v.start > IP_UPGRADE_WINDOW_MS) ipUpgradeBuckets.delete(k);
    }
  }
  let bucket = ipUpgradeBuckets.get(key);
  if (!bucket || now - bucket.start > IP_UPGRADE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    ipUpgradeBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count <= IP_UPGRADE_MAX_ATTEMPTS;
}

function checkIpStatsRateLimit(ip) {
  const key = ip || 'unknown';
  const now = Date.now();
  if (ipStatsBuckets.size > 2000) {
    for (const [k, v] of ipStatsBuckets.entries()) {
      if (now - v.start > IP_STATS_WINDOW_MS) ipStatsBuckets.delete(k);
    }
  }
  let bucket = ipStatsBuckets.get(key);
  if (!bucket || now - bucket.start > IP_STATS_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    ipStatsBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count <= IP_STATS_MAX_REPORTS;
}

function securityAndCorsHeaders(request, env, extra = {}) {
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    Vary: 'Origin',
    ...extra
  };
  if (origin && isAllowedRelayOrigin(origin, env)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return headers;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // 1) 機密パス探索（/.env, /.git, /wp-login.php 等）および空UA・既知スキャナをDO起動前に即遮断
    if (isBlockedScannerRequest(request, url.pathname)) {
      return new Response('Forbidden', {
        status: 403,
        headers: securityAndCorsHeaders(request, env)
      });
    }

    if (request.method === 'OPTIONS') {
      const origin = request.headers.get('Origin') || '';
      if (!isAllowedRelayOrigin(origin, env)) {
        return new Response('Forbidden origin', {
          status: 403,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      return new Response(null, { status: 204, headers: securityAndCorsHeaders(request, env) });
    }

    if (url.pathname === '/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', {
          status: 405,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      return new Response(
        JSON.stringify({ ok: true, service: 'human-toybox-relay', protocol: 1 }),
        { status: 200, headers: securityAndCorsHeaders(request, env, { 'Content-Type': 'application/json' }) }
      );
    }

    if (url.pathname === '/stats/popular') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', {
          status: 405,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const origin = request.headers.get('Origin') || '';
      if (origin && !isAllowedRelayOrigin(origin, env)) {
        return new Response('Forbidden origin', {
          status: 403,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const cache = typeof caches !== 'undefined' ? caches.default : null;
      const cacheKey = new Request(POPULAR_EDGE_CACHE_URL, { method: 'GET' });
      if (cache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const bodyText = await hit.text();
          return new Response(bodyText, {
            status: 200,
            headers: securityAndCorsHeaders(request, env, {
              'Content-Type': 'application/json',
              'Cache-Control': 'public, max-age=3600, s-maxage=3600',
              'X-Popular-Cache': 'HIT'
            })
          });
        }
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(POPULAR_DO_NAME));
      const doRes = await stub.fetch(new Request('https://internal/__stats/popular', { method: 'GET' }));
      const bodyText = await doRes.text();
      if (cache && doRes.ok) {
        const toCache = new Response(bodyText, {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'public, max-age=3600, s-maxage=3600'
          }
        });
        const putPromise = cache.put(cacheKey, toCache).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(putPromise);
        else await putPromise;
      }
      return new Response(bodyText, {
        status: 200,
        headers: securityAndCorsHeaders(request, env, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600, s-maxage=3600',
          'X-Popular-Cache': 'MISS'
        })
      });
    }

    if (url.pathname === '/stats/play') {
      if (request.method !== 'POST') {
        return new Response('Method Not Allowed', {
          status: 405,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const origin = request.headers.get('Origin') || '';
      if (!isAllowedRelayOrigin(origin, env)) {
        return new Response('Forbidden origin', {
          status: 403,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const clientIp = request.headers.get('CF-Connecting-IP') || 'local';
      if (!checkIpStatsRateLimit(clientIp)) {
        return new Response('Too Many Requests', {
          status: 429,
          headers: securityAndCorsHeaders(request, env, { 'Retry-After': '60' })
        });
      }
      const declaredLen = Number(request.headers.get('Content-Length') || 0);
      if (Number.isFinite(declaredLen) && declaredLen > 512) {
        return new Response('Payload Too Large', { status: 413, headers: securityAndCorsHeaders(request, env) });
      }
      let rawBody = '';
      try {
        rawBody = await request.text();
      } catch (_) {
        return new Response('Bad Request', { status: 400, headers: securityAndCorsHeaders(request, env) });
      }
      if (!rawBody || rawBody.length > 256) {
        return new Response('Payload Too Large', { status: 400, headers: securityAndCorsHeaders(request, env) });
      }
      let parsed = null;
      try {
        parsed = JSON.parse(rawBody);
      } catch (_) {
        return new Response('Invalid JSON', { status: 400, headers: securityAndCorsHeaders(request, env) });
      }
      const game = typeof parsed?.game === 'string' ? parsed.game.trim() : '';
      if (!POPULAR_GAME_KEYS.includes(game)) {
        return new Response('Invalid game key', { status: 400, headers: securityAndCorsHeaders(request, env) });
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(POPULAR_DO_NAME));
      const doRes = await stub.fetch(new Request('https://internal/__stats/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ game })
      }));
      const bodyText = await doRes.text();
      return new Response(bodyText, {
        status: doRes.status,
        headers: securityAndCorsHeaders(request, env, { 'Content-Type': 'application/json' })
      });
    }

    if (url.pathname === '/ws') {
      const origin = request.headers.get('Origin') || '';
      if (!isAllowedRelayOrigin(origin, env)) {
        return new Response('Forbidden origin', {
          status: 403,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const upgrade = (request.headers.get('Upgrade') || '').toLowerCase();
      if (upgrade !== 'websocket') {
        return new Response('Expected WebSocket upgrade', {
          status: 426,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const clientIp = request.headers.get('CF-Connecting-IP') || 'local';
      if (!checkIpUpgradeRateLimit(clientIp)) {
        return new Response('Too Many Requests', {
          status: 429,
          headers: securityAndCorsHeaders(request, env, { 'Retry-After': '10' })
        });
      }
      const room = (url.searchParams.get('room') || '').replace(/[^0-9]/g, '').slice(0, 4);
      if (room.length !== 4) {
        return new Response('Invalid 4-digit room code', {
          status: 400,
          headers: securityAndCorsHeaders(request, env)
        });
      }
      const id = env.ROOMS.idFromName(`room-${room}`);
      const stub = env.ROOMS.get(id);
      return stub.fetch(request);
    }

    // 未知パスはすべて 404 で最小応答（不要な表面積を公開しない）
    return new Response('Not Found', {
      status: 404,
      headers: securityAndCorsHeaders(request, env)
    });
  }
};

export class RoomRelayDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.rateBuckets = new WeakMap();
    // WebSocket Hibernation AutoResponse: ping/pong 待機中は DO を起こさず計算時間 0 GB-s！
    try {
      this.ctx.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}')
      );
    } catch (_) {}
  }

  getActivePeers() {
    const sockets = this.ctx.getWebSockets();
    const list = [];
    for (const ws of sockets) {
      let meta = null;
      try { meta = ws.deserializeAttachment(); } catch (_) {}
      if (meta && (meta.role === 'host' || meta.role === 'guest')) {
        list.push({ ws, meta });
      }
    }
    return list;
  }

  safeSend(ws, obj) {
    try {
      ws.send(JSON.stringify(obj));
    } catch (_) {}
  }

  async loadPopularCounts() {
    if (this.popularCountsCache) return this.popularCountsCache;
    if (!this.popularCountsPromise) {
      this.popularCountsPromise = this.ctx.storage.get('popular_counts_v1').then((stored) => {
        this.popularCountsCache = (stored && typeof stored === 'object' && !Array.isArray(stored)) ? { ...stored } : {};
        return this.popularCountsCache;
      });
    }
    return this.popularCountsPromise;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/__stats/popular') {
      const counts = await this.loadPopularCounts();
      return new Response(JSON.stringify(computePopularGamePayload(counts)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (url.pathname === '/__stats/play' && request.method === 'POST') {
      let body = null;
      try { body = await request.json(); } catch (_) {}
      const game = typeof body?.game === 'string' ? body.game : '';
      if (!POPULAR_GAME_KEYS.includes(game)) {
        return new Response(JSON.stringify({ ok: false }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
      const counts = await this.loadPopularCounts();
      counts[game] = (Number(counts[game]) || 0) + 1;
      await this.ctx.storage.put('popular_counts_v1', counts);
      return new Response(JSON.stringify(computePopularGamePayload(counts)), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const room = (url.searchParams.get('room') || '').replace(/[^0-9]/g, '').slice(0, 4);
    const role = url.searchParams.get('role') === 'guest' ? 'guest' : 'host';
    const clientId = String(url.searchParams.get('cid') || crypto.randomUUID()).slice(0, 48);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const peers = this.getActivePeers();
    const sameRole = peers.find((p) => p.meta.role === role);
    const otherRole = peers.find((p) => p.meta.role !== role);

    // 1) ホスト作成時：別人がすでにホスト中なら ROOM_TAKEN を返して別4桁コードを再抽選させる
    if (role === 'host' && sameRole && sameRole.meta.clientId !== clientId) {
      this.ctx.acceptWebSocket(server);
      this.safeSend(server, { type: 'room_error', code: 'ROOM_TAKEN', message: 'Room code already in use' });
      try { server.close(4001, 'ROOM_TAKEN'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }

    // 2) ゲスト参加時：ホスト不在なら ROOM_NOT_FOUND、別ゲスト在席中なら ROOM_FULL
    if (role === 'guest') {
      if (!otherRole) {
        this.ctx.acceptWebSocket(server);
        this.safeSend(server, { type: 'room_error', code: 'ROOM_NOT_FOUND', message: 'Host not found' });
        try { server.close(4004, 'ROOM_NOT_FOUND'); } catch (_) {}
        return new Response(null, { status: 101, webSocket: client });
      }
      if (sameRole && sameRole.meta.clientId !== clientId) {
        this.ctx.acceptWebSocket(server);
        this.safeSend(server, { type: 'room_error', code: 'ROOM_FULL', message: 'Room is full' });
        try { server.close(4002, 'ROOM_FULL'); } catch (_) {}
        return new Response(null, { status: 101, webSocket: client });
      }
    }

    // 同一 clientId の瞬断再接続なら旧ソケットを静かに差し替え
    if (sameRole && sameRole.meta.clientId === clientId) {
      try { sameRole.ws.serializeAttachment({ role: 'replaced', clientId }); } catch (_) {}
      try { sameRole.ws.close(4000, 'REPLACED'); } catch (_) {}
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      room,
      role,
      clientId,
      joinedAt: Date.now()
    });

    const peerPresent = Boolean(otherRole);
    this.safeSend(server, {
      type: 'room_joined',
      room,
      role,
      clientId,
      peerPresent,
      peerClientId: otherRole?.meta?.clientId || ''
    });

    if (otherRole) {
      this.safeSend(otherRole.ws, {
        type: 'peer_joined',
        room,
        role,
        clientId
      });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    const rawStr = typeof message === 'string'
      ? message
      : new TextDecoder().decode(message);

    if (rawStr.length > MAX_MSG_BYTES) {
      this.safeSend(ws, { type: 'room_error', code: 'MSG_TOO_LARGE' });
      return;
    }

    // Hibernation横断トークンバケット（ws.serializeAttachment へ保持しDOスリープ復帰後もバイパス不可・SQLite消費0）
    const now = Date.now();
    let senderMeta = null;
    try { senderMeta = ws.deserializeAttachment(); } catch (_) {}
    if (senderMeta && (senderMeta.role === 'host' || senderMeta.role === 'guest')) {
      const prevTokens = Number.isFinite(senderMeta.rlTokens) ? senderMeta.rlTokens : TOKEN_BUCKET_CAPACITY;
      const prevAt = Number.isFinite(senderMeta.rlAt) ? senderMeta.rlAt : now;
      const refilled = Math.min(TOKEN_BUCKET_CAPACITY, prevTokens + Math.max(0, now - prevAt) * TOKEN_REFILL_PER_MS);
      if (refilled < 1) {
        try { ws.serializeAttachment({ ...senderMeta, rlTokens: 0, rlAt: now }); } catch (_) {}
        return;
      }
      senderMeta = { ...senderMeta, rlTokens: refilled - 1, rlAt: now };
      try { ws.serializeAttachment(senderMeta); } catch (_) {}
    }

    let msg;
    try {
      msg = JSON.parse(rawStr);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    if (msg.type === 'ping') {
      this.safeSend(ws, { type: 'pong', ts: now });
      return;
    }
    if (!ALLOWED_RELAY_TYPES.has(msg.type)) return;

    if (!senderMeta || (senderMeta.role !== 'host' && senderMeta.role !== 'guest')) return;
    if (HOST_ONLY_RELAY_TYPES.has(msg.type) && senderMeta.role !== 'host') return;
    if (GUEST_ONLY_RELAY_TYPES.has(msg.type) && senderMeta.role !== 'guest') return;

    const envelope = JSON.stringify({
      ...msg,
      _fromRole: senderMeta.role,
      _fromClientId: senderMeta.clientId
    });

    for (const peer of this.getActivePeers()) {
      if (peer.ws !== ws) {
        try { peer.ws.send(envelope); } catch (_) {}
      }
    }
  }

  async webSocketClose(ws) {
    let meta = null;
    try { meta = ws.deserializeAttachment(); } catch (_) {}
    if (!meta || meta.role === 'replaced') return;
    for (const peer of this.getActivePeers()) {
      if (peer.ws !== ws) {
        this.safeSend(peer.ws, {
          type: 'peer_left',
          role: meta.role,
          clientId: meta.clientId
        });
      }
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}
