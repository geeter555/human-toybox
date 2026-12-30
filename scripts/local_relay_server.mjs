// =========================================================================
// HUMAN TOYBOX — ローカル自動検証用 WebSocket 4桁ルーム中継サーバー（依存ゼロ）
// ・workers/room-relay/src/index.js (RoomRelayDO) と100%同一プロトコルを実装
// ・Cloudflare アカウント不要で、2ブラウザ実機 E2E テストや開発中テストを即実行可能
// =========================================================================

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.RELAY_PORT || 8787);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MSG_BYTES = 2 * 1024 * 1024;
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

// Minimal RFC 6455 text/close frame encoder & decoder
function encodeWsFrame(payloadBuf, opcode = 0x1) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendJson(socket, obj) {
  if (!socket || socket.destroyed) return;
  try {
    socket.write(encodeWsFrame(Buffer.from(JSON.stringify(obj), 'utf8'), 0x1));
  } catch (_) {}
}

function closeWs(socket, code = 1000, reason = '') {
  if (!socket || socket.destroyed) return;
  try {
    const rBuf = Buffer.from(reason, 'utf8');
    const p = Buffer.alloc(2 + rBuf.length);
    p.writeUInt16BE(code, 0);
    rBuf.copy(p, 2);
    socket.write(encodeWsFrame(p, 0x8));
  } catch (_) {}
  try { socket.end(); } catch (_) {}
}

const rooms = new Map(); // roomCode -> { host: peer|null, guest: peer|null }

function getRoom(code) {
  if (!rooms.has(code)) rooms.set(code, { host: null, guest: null });
  return rooms.get(code);
}

function cleanupRoomIfEmpty(code) {
  const r = rooms.get(code);
  if (r && !r.host && !r.guest) rooms.delete(code);
}

function attachFrameParser(peer, onText, onClose) {
  let buf = Buffer.alloc(0);
  let fragChunks = [];
  let fragActive = false;
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    onClose();
  };

  peer.socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = Boolean(b0 & 0x80);
      const opcode = b0 & 0x0f;
      const masked = Boolean(b1 & 0x80);
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      if (len > MAX_MSG_BYTES + 64) {
        sendJson(peer.socket, { type: 'room_error', code: 'MSG_TOO_LARGE' });
        closeWs(peer.socket, 1009, 'MSG_TOO_LARGE');
        return;
      }
      const maskBytes = masked ? 4 : 0;
      if (buf.length < offset + maskBytes + len) return;

      const payload = Buffer.allocUnsafe(len);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const dataStart = offset + 4;
        for (let i = 0; i < len; i++) {
          payload[i] = buf[dataStart + i] ^ mask[i & 3];
        }
      } else {
        buf.copy(payload, 0, offset, offset + len);
      }
      buf = buf.subarray(offset + maskBytes + len);

      if (opcode === 0x8) {
        finish();
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        try { peer.socket.write(encodeWsFrame(payload, 0xa)); } catch (_) {}
      } else if (opcode === 0x1) {
        if (fin) {
          onText(payload.toString('utf8'));
        } else {
          fragActive = true;
          fragChunks = [payload];
        }
      } else if (opcode === 0x0 && fragActive) {
        fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragChunks);
          fragChunks = [];
          fragActive = false;
          onText(full.toString('utf8'));
        }
      }
    }
  });
  peer.socket.on('close', finish);
  peer.socket.on('error', finish);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'human-toybox-local-relay', protocol: 1, rooms: rooms.size }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('HUMAN TOYBOX Local Relay');
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  const roomCode = (url.searchParams.get('room') || '').replace(/[^0-9]/g, '').slice(0, 4);
  const role = url.searchParams.get('role') === 'guest' ? 'guest' : 'host';
  const clientId = String(url.searchParams.get('cid') || crypto.randomUUID()).slice(0, 48);

  if (roomCode.length !== 4) {
    sendJson(socket, { type: 'room_error', code: 'INVALID_ROOM' });
    closeWs(socket, 4000, 'INVALID_ROOM');
    return;
  }

  const room = getRoom(roomCode);
  const sameSlot = room[role];
  const otherRole = role === 'host' ? 'guest' : 'host';
  const otherPeer = room[otherRole];

  if (role === 'host' && sameSlot && sameSlot.clientId !== clientId) {
    sendJson(socket, { type: 'room_error', code: 'ROOM_TAKEN' });
    closeWs(socket, 4001, 'ROOM_TAKEN');
    return;
  }
  if (role === 'guest') {
    if (!otherPeer) {
      sendJson(socket, { type: 'room_error', code: 'ROOM_NOT_FOUND' });
      closeWs(socket, 4004, 'ROOM_NOT_FOUND');
      return;
    }
    if (sameSlot && sameSlot.clientId !== clientId) {
      sendJson(socket, { type: 'room_error', code: 'ROOM_FULL' });
      closeWs(socket, 4002, 'ROOM_FULL');
      return;
    }
  }

  if (sameSlot && sameSlot.clientId === clientId) {
    sameSlot.replaced = true;
    closeWs(sameSlot.socket, 4000, 'REPLACED');
  }

  const peer = { socket, role, roomCode, clientId, replaced: false };
  room[role] = peer;

  sendJson(socket, {
    type: 'room_joined',
    room: roomCode,
    role,
    clientId,
    peerPresent: Boolean(otherPeer),
    peerClientId: otherPeer?.clientId || ''
  });
  if (otherPeer) {
    sendJson(otherPeer.socket, { type: 'peer_joined', room: roomCode, role, clientId });
  }

  attachFrameParser(
    peer,
    (text) => {
      if (text.length > MAX_MSG_BYTES) {
        sendJson(socket, { type: 'room_error', code: 'MSG_TOO_LARGE' });
        return;
      }
      let msg;
      try { msg = JSON.parse(text); } catch (_) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ping') {
        sendJson(socket, { type: 'pong', ts: Date.now() });
        return;
      }
      if (!ALLOWED_RELAY_TYPES.has(msg.type)) return;
      if (HOST_ONLY_RELAY_TYPES.has(msg.type) && role !== 'host') return;
      if (GUEST_ONLY_RELAY_TYPES.has(msg.type) && role !== 'guest') return;
      const target = room[otherRole];
      if (target) {
        sendJson(target.socket, { ...msg, _fromRole: role, _fromClientId: clientId });
      }
    },
    () => {
      if (peer.replaced) return;
      if (room[role] === peer) {
        room[role] = null;
        const target = room[otherRole];
        if (target) {
          sendJson(target.socket, { type: 'peer_left', role, clientId });
        }
        cleanupRoomIfEmpty(roomCode);
      }
    }
  );
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[LocalRelay] listening on ws://127.0.0.1:${PORT}/ws (health: http://127.0.0.1:${PORT}/health)`);
});
