// =========================================================================
// HUMAN TOYBOX — Cloudflare Workers + SQLite Durable Object Room Relay
// ・Workers Free Plan（0円枠）完全対応：SQLite DO + WebSocket Hibernation API
// ・無通信ハートビート（ping/pong）は AutoResponse により DO を起動せず消費 0 GB-s
// ・1ルーム2名ロック / 同一clientId瞬断復帰 / 2MB上限 / レート制限 / 既存5種目プロトコル100%互換
// =========================================================================

import { DurableObject } from 'cloudflare:workers';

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

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...extra
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({ ok: true, service: 'human-toybox-relay', protocol: 1 }),
        { status: 200, headers: corsHeaders({ 'Content-Type': 'application/json' }) }
      );
    }
    if (url.pathname === '/ws') {
      const upgrade = (request.headers.get('Upgrade') || '').toLowerCase();
      if (upgrade !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426, headers: corsHeaders() });
      }
      const room = (url.searchParams.get('room') || '').replace(/[^0-9]/g, '').slice(0, 4);
      if (room.length !== 4) {
        return new Response('Invalid 4-digit room code', { status: 400, headers: corsHeaders() });
      }
      const id = env.ROOMS.idFromName(`room-${room}`);
      const stub = env.ROOMS.get(id);
      return stub.fetch(request);
    }
    return new Response('HUMAN TOYBOX Relay Worker', { status: 200, headers: corsHeaders() });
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

  async fetch(request) {
    const url = new URL(request.url);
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

    // 軽量レート制限（スパムによる無料枠消費防止）
    const now = Date.now();
    let bucket = this.rateBuckets.get(ws);
    if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
      bucket = { start: now, count: 0 };
      this.rateBuckets.set(ws, bucket);
    }
    bucket.count++;
    if (bucket.count > RATE_MAX_MSGS) return;

    let msg;
    try {
      msg = JSON.parse(rawStr);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') {
      this.safeSend(ws, { type: 'pong', ts: now });
      return;
    }
    if (!ALLOWED_RELAY_TYPES.has(msg.type)) return;

    let senderMeta = null;
    try { senderMeta = ws.deserializeAttachment(); } catch (_) {}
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
