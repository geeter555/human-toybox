import { deserializeFighter, computeFighterFingerprint, getFighterDrawable } from './cutout.js';
import { t } from './i18n.js';

const ROOM_PREFIX = 'nb2026v2-room-';
const BLOCKLIST_STORAGE_KEY = 'nb_blocked_users_v35';
const RELAY_URL_STORAGE_KEY = 'htb_relay_ws_url';
// Cloudflare Workers Free Plan + SQLite Durable Objects 本番中継URL（WebSocket Hibernation対応）
export const DEFAULT_RELAY_WS_URL = 'wss://human-toybox-relay.geeteru-games.workers.dev/ws';
export const DEFAULT_RELAY_HTTP_URL = 'https://human-toybox-relay.geeteru-games.workers.dev';
const HEARTBEAT_MS = 25000;
const RECONNECT_MAX_ATTEMPTS = 3;

function cleanName(name, fallback = 'ゲスト') {
  const s = String(name || '').trim().slice(0, 6);
  return s || fallback;
}

function cleanTitleId(id) {
  const s = String(id || '').trim();
  return /^[a-z0-9_]{3,28}$/.test(s) ? s : '';
}

function makeClientId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    }
  } catch (_) {}
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * ローカル開発・自動E2E検証環境（localhost / 127.0.0.1）でのみカスタム中継URL上書きを許可
 * 本番ドメイン上で悪意ある `?relay=wss://attacker.example/ws` 罠リンクを踏まされた際の
 * 実写切り抜きキャラ画像・プレイヤー名の外部漏洩を物理遮断する
 */
export function isCustomRelayOverrideAllowed(loc = (typeof window !== 'undefined' ? window.location : null)) {
  if (!loc || !loc.hostname) return false;
  const host = String(loc.hostname).toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function isValidWsUrl(candidate) {
  if (!candidate || typeof candidate !== 'string' || !/^wss?:\/\//i.test(candidate)) return false;
  try {
    const u = new URL(candidate);
    return u.protocol === 'ws:' || u.protocol === 'wss:';
  } catch (_) {
    return false;
  }
}

/**
 * Cloudflare Workers + Durable Objects WebSocket中継URLを解決
 * ・ローカル検証時のみ: URL ?relay=ws(s)://... ＞ 環境変数 VITE_RELAY_WS_URL ＞ localStorage ＞ 本番既定URL
 * ・本番公開ドメイン時: 環境変数 VITE_RELAY_WS_URL ＞ 本番既定URL（任意外部URLへの誘導を完全遮断）
 */
export function resolveRelayWsUrl(locOverride = undefined) {
  const loc = locOverride !== undefined
    ? locOverride
    : (typeof window !== 'undefined' ? window.location : null);
  const allowCustom = isCustomRelayOverrideAllowed(loc);

  if (allowCustom) {
    try {
      if (loc?.search) {
        const q = new URLSearchParams(loc.search).get('relay');
        if (isValidWsUrl(q)) return q;
      }
    } catch (_) {}
  }
  try {
    const envUrl = import.meta.env?.VITE_RELAY_WS_URL;
    if (isValidWsUrl(envUrl)) return envUrl;
  } catch (_) {}
  if (allowCustom) {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(RELAY_URL_STORAGE_KEY);
        if (isValidWsUrl(saved)) return saved;
      }
    } catch (_) {}
  }
  return DEFAULT_RELAY_WS_URL;
}

export function loadBlockedList() {
  try {
    const arr = JSON.parse(localStorage.getItem(BLOCKLIST_STORAGE_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

export function clearBlockedList() {
  try {
    localStorage.removeItem(BLOCKLIST_STORAGE_KEY);
  } catch (_) {}
}

export function addBlockedEntry(entry) {
  const cur = loadBlockedList();
  cur.unshift({
    peerId: entry.peerId || '',
    fingerprint: entry.fingerprint || '',
    name: entry.name || '不明',
    blockedAt: Date.now()
  });
  try {
    localStorage.setItem(BLOCKLIST_STORAGE_KEY, JSON.stringify(cur.slice(0, 50)));
  } catch (_) {}
}

export function isPeerOrImageBlocked(peerId, fingerprint) {
  const list = loadBlockedList();
  return list.some((b) =>
    (peerId && b.peerId && b.peerId === peerId) ||
    (fingerprint && b.fingerprint && b.fingerprint === fingerprint)
  );
}

export class P2PRoomManager {
  constructor(callbacks) {
    this.cb = callbacks;
    this.peer = null;
    this.conn = null;
    this.ws = null;
    this.wsPeerJoined = false;
    this.transport = 'none'; // 'ws' | 'peerjs' | 'none'
    this.clientId = makeClientId();
    this.role = null;
    this.roomCode = null;
    this.myFighterCache = null;
    this.remoteFighter = null;
    this.remotePeerId = '';
    this.remoteFingerprint = '';
    this.remotePlayerName = 'ゲスト2P';
    this.myPlayerName = 'プレイヤー1';
    this.myTitleId = '';
    this.remoteTitleId = '';
    this.gameEventHandler = null;
    this.joinRetryTimer = null;
    this.heartbeatTimer = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.manualDisconnect = false;
  }

  clearTimers() {
    if (this.joinRetryTimer) {
      clearTimeout(this.joinRetryTimer);
      this.joinRetryTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  clearRetry() {
    this.clearTimers();
  }

  disconnect(silent = false) {
    this.manualDisconnect = true;
    this.clearTimers();
    if (this.ws) {
      const oldWs = this.ws;
      this.ws = null;
      try { oldWs.onopen = oldWs.onmessage = oldWs.onclose = oldWs.onerror = null; } catch (_) {}
      try { oldWs.close(1000, 'CLIENT_DISCONNECT'); } catch (_) {}
    }
    if (this.conn) { try { this.conn.close(); } catch (_) {} }
    if (this.peer) { try { this.peer.destroy(); } catch (_) {} }
    this.conn = null;
    this.peer = null;
    this.wsPeerJoined = false;
    this.transport = 'none';
    this.role = null;
    this.roomCode = null;
    this.remoteFighter = null;
    this.remotePeerId = '';
    this.remoteFingerprint = '';
    this.remotePlayerName = 'ゲスト2P';
    this.remoteTitleId = '';
    this.reconnectAttempts = 0;
    if (!silent) {
      this.cb.onStatus(t(
        '未接続（ワンボタン招待でルームを作るか、4桁番号で参加してね）',
        'Offline (Create a room or enter a 4-digit code to battle online)'
      ));
      this.cb.onDisconnected?.();
    }
  }

  blockCurrentRemoteAndDisconnect() {
    if (this.remotePeerId || this.remoteFingerprint) {
      addBlockedEntry({
        peerId: this.remotePeerId,
        fingerprint: this.remoteFingerprint,
        name: this.remotePlayerName
      });
    }
    this.disconnect();
  }

  // =========================================================================
  // 共通ペイロードハンドラ（Cloudflare WebSocket中継 / PeerJS 両方で100%同一処理）
  // =========================================================================
  async handleIncomingMessage(msg, senderId = '') {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'hello_fighter') {
      if (!msg.fighter || typeof msg.fighter !== 'object' || Array.isArray(msg.fighter)) return;
      const fp = computeFighterFingerprint(typeof msg.fighter.dataUrl === 'string' ? msg.fighter.dataUrl : '');
      const pid = senderId || msg._fromClientId || '';
      if (isPeerOrImageBlocked(pid, fp)) {
        this.cb.onStatus(t(
          'ブロック済みのユーザーからの接続を自動遮断しました',
          'Automatically blocked connection from a blocked user'
        ));
        this.disconnect(true);
        this.cb.onDisconnected?.();
        return;
      }
      this.remotePeerId = pid;
      this.remoteFingerprint = fp;
      this.remotePlayerName = cleanName(
        msg.playerName,
        this.role === 'host' ? t('ゲスト2P', 'Guest 2P') : t('ホスト1P', 'Host 1P')
      );
      if (typeof msg.titleId === 'string') {
        this.remoteTitleId = cleanTitleId(msg.titleId);
      }
      const decoded = await deserializeFighter(msg.fighter);
      if (!this.isTransportOpen()) return;
      this.remoteFighter = decoded;
      this.cb.onRemoteFighter?.(this.remoteFighter, this.remotePlayerName);
    } else if (msg.type === 'update_name') {
      if (typeof msg.playerName === 'string' && msg.playerName.trim()) {
        this.remotePlayerName = cleanName(msg.playerName, this.remotePlayerName);
      }
      if (typeof msg.titleId === 'string') {
        this.remoteTitleId = cleanTitleId(msg.titleId);
      }
      this.cb.onRemoteNameChanged?.(this.remotePlayerName, this.remoteTitleId);
    } else if (msg.type === 'lobby_poke') {
      this.cb.onRemotePoke?.(String(msg.text || '').slice(0, 16), String(msg.icon || '🔥').slice(0, 8));
    } else if (msg.type === 'sync_lobby_state') {
      if (this.role !== 'guest') return;
      if (msg.state && typeof msg.state === 'object') {
        this.cb.onRemoteLobbyState?.(msg.state);
      }
    } else if (msg.type === 'guest_ready') {
      if (this.role !== 'host') return;
      this.cb.onRemoteGuestReady?.(Boolean(msg.ready));
    } else if (msg.type === 'start_match') {
      if (this.role !== 'guest') return;
      const resolvedSizeMode = (msg.sizeMode === 'mini' || msg.sizeMode === 'big' || msg.sizeMode === 'normal')
        ? msg.sizeMode
        : (msg.bigEveryone ? 'big' : 'normal');
      this.cb.onRemoteStartMatch?.(
        msg.mode,
        msg.targetWins ?? msg.maxStocks,
        msg.matchSeed,
        msg.gimmickDensity,
        msg.turnMode || 'turn',
        msg.happeningOn === true,
        msg.chaosMode || 'standard',
        msg.gpCourse || '3',
        msg.stageTheme || 'standard',
        resolvedSizeMode,
        msg.extraRules || null
      );
    } else if (msg.type === 'game_action') {
      this.gameEventHandler?.(msg.payload);
    }
  }

  // =========================================================================
  // Cloudflare Workers + Durable Objects WebSocket 中継トランスポート
  // =========================================================================
  openWebSocketRelay(relayBaseUrl, code, role, myFighter, retryLeft = 3, createAttempt = 0) {
    this.clearTimers();
    this.manualDisconnect = false;
    this.transport = 'ws';
    this.myFighterCache = myFighter;

    const sep = relayBaseUrl.includes('?') ? '&' : '?';
    const wsUrl = `${relayBaseUrl}${sep}room=${encodeURIComponent(code)}&role=${encodeURIComponent(role)}&cid=${encodeURIComponent(this.clientId)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;
    let fatalErrorCode = null;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;
      // 25秒ごとの軽量ping（Durable Object WebSocket Hibernation AutoResponseにより計算消費0！）
      this.heartbeatTimer = setInterval(() => {
        if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send('{"type":"ping"}'); } catch (_) {}
        }
      }, HEARTBEAT_MS);
    };

    ws.onmessage = async (ev) => {
      if (this.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'pong') return;

      if (msg.type === 'room_error') {
        fatalErrorCode = msg.code || 'UNKNOWN';
        if (msg.code === 'ROOM_TAKEN' && role === 'host' && createAttempt < 4) {
          this.createRoom(this.myFighterCache, this.myPlayerName, createAttempt + 1);
          return;
        }
        if (msg.code === 'ROOM_NOT_FOUND' && role === 'guest' && retryLeft > 0) {
          this.cb.onStatus(t(
            `ルーム【 ${code} 】のホストを探しています...（自動再接続 残り${retryLeft}回）`,
            `Searching for Room [${code}] host... (${retryLeft} retries left)`
          ));
          this.joinRetryTimer = setTimeout(() => {
            this.openWebSocketRelay(relayBaseUrl, code, 'guest', this.myFighterCache, retryLeft - 1, 0);
          }, 1200);
          return;
        }
        if (msg.code === 'ROOM_FULL') {
          this.cb.onStatus(t(`ルーム【 ${code} 】は満員です`, `Room [${code}] is full`));
        } else if (msg.code === 'ROOM_NOT_FOUND') {
          this.cb.onStatus(t(
            `ルーム【 ${code} 】が見つかりません。ホストが画面を開いているか確認してください`,
            `Room [${code}] not found. Check if the host has opened the room.`
          ));
        } else {
          this.cb.onStatus(t(`通信エラー: ${msg.code}`, `Connection error: ${msg.code}`));
        }
        return;
      }

      if (msg.type === 'room_joined') {
        this.cb.onRoomCodeReady?.(code);
        if (msg.peerPresent) {
          this.wsPeerJoined = true;
          this.remotePeerId = msg.peerClientId || '';
          this.cb.onStatus(t(
            `ルーム【 ${code} 】オンライン合流完了！（${role === 'host' ? 'ホスト1P' : 'ゲスト2P'}）`,
            `Connected to Room [${code}]! (${role === 'host' ? 'Host 1P' : 'Guest 2P'})`
          ));
          this.sendFighter(this.myFighterCache, this.myPlayerName);
        } else {
          this.wsPeerJoined = false;
          this.cb.onStatus(t(
            `ルーム【 ${code} 】待機中！下の控え室でキャラをつつきながら友達を待とう！`,
            `Room [${code}] ready! Poke your fighter while waiting for your friend!`
          ));
        }
        return;
      }

      if (msg.type === 'peer_joined') {
        if (isPeerOrImageBlocked(msg.clientId || '', '')) {
          this.cb.onStatus(t(
            'ブロック済みのユーザーからの接続を自動遮断しました',
            'Automatically blocked connection from a blocked user'
          ));
          return;
        }
        this.wsPeerJoined = true;
        this.remotePeerId = msg.clientId || '';
        this.cb.onStatus(t(
          `ルーム【 ${code} 】オンライン合流完了！（${role === 'host' ? 'ホスト1P' : 'ゲスト2P'}）`,
          `Connected to Room [${code}]! (${role === 'host' ? 'Host 1P' : 'Guest 2P'})`
        ));
        this.sendFighter(this.myFighterCache, this.myPlayerName);
        return;
      }

      if (msg.type === 'peer_left') {
        this.wsPeerJoined = false;
        this.remoteFighter = null;
        this.cb.onStatus(t('相手との通信が切断されました', 'Opponent disconnected'));
        this.cb.onDisconnected?.();
        return;
      }

      await this.handleIncomingMessage(msg, msg._fromClientId || this.remotePeerId);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearTimers();
      if (this.manualDisconnect || fatalErrorCode) return;

      // スマホ画面ロックや一瞬の回線瞬断から自動再接続（同一 clientId で枠を復帰！）
      if (this.reconnectAttempts < RECONNECT_MAX_ATTEMPTS && this.roomCode && this.role) {
        this.reconnectAttempts++;
        const delayMs = 900 * this.reconnectAttempts;
        this.cb.onStatus(t(
          `通信を再接続中...（${this.reconnectAttempts}/${RECONNECT_MAX_ATTEMPTS}）`,
          `Reconnecting... (${this.reconnectAttempts}/${RECONNECT_MAX_ATTEMPTS})`
        ));
        this.reconnectTimer = setTimeout(() => {
          if (!this.manualDisconnect && this.roomCode && this.role) {
            this.openWebSocketRelay(relayBaseUrl, this.roomCode, this.role, this.myFighterCache, 1, 0);
          }
        }, delayMs);
        return;
      }

      this.wsPeerJoined = false;
      this.remoteFighter = null;
      this.cb.onStatus(t('相手との通信が切断されました', 'Connection closed'));
      this.cb.onDisconnected?.();
    };

    ws.onerror = () => {
      // onclose 側で再接続またはエラー通知を統一処理
    };
  }

  // =========================================================================
  // 公開API: createRoom / joinRoom（WebSocket優先、未設定時はPeerJSフォールバック）
  // =========================================================================
  createRoom(myFighter, myName = 'プレイヤー1', attempt = 0) {
    this.disconnect(true);
    this.manualDisconnect = false;
    this.myPlayerName = cleanName(myName, 'プレイヤー1');
    this.myFighterCache = myFighter;
    const code = String(Math.floor(1000 + Math.random() * 9000));
    this.roomCode = code;
    this.role = 'host';
    this.cb.onStatus(t(`4桁ルーム【 ${code} 】を準備しています...`, `Preparing Room [${code}]...`));
    this.cb.onRoomCodeReady?.(code);

    const relayUrl = resolveRelayWsUrl();
    if (relayUrl) {
      this.openWebSocketRelay(relayUrl, code, 'host', myFighter, 0, attempt);
      return code;
    }

    // フォールバック：PeerJS 遅延ロード（初期バンドル非圧迫）
    this.transport = 'peerjs';
    import('peerjs').then(({ default: Peer }) => {
      if (this.roomCode !== code || this.role !== 'host' || this.manualDisconnect) return;
      this.peer = new Peer(`${ROOM_PREFIX}${code}`);
      this.peer.on('open', () => {
        this.cb.onStatus(t(
          `ルーム【 ${code} 】待機中！下の控え室でキャラをつつきながら友達を待とう！`,
          `Room [${code}] ready! Poke your fighter while waiting!`
        ));
        this.cb.onRoomCodeReady?.(code);
      });
      this.peer.on('connection', (conn) => {
        if (isPeerOrImageBlocked(conn.peer, '')) {
          try { conn.close(); } catch (_) {}
          return;
        }
        this.setupPeerConnection(conn, myFighter);
      });
      this.peer.on('error', (err) => {
        if (err?.type === 'unavailable-id' && attempt < 4) {
          this.createRoom(myFighter, this.myPlayerName, attempt + 1);
          return;
        }
        this.cb.onStatus(t(`通信エラー: ${err.type || '再試行してください'}`, `Connection error: ${err.type || 'Please retry'}`));
      });
    }).catch(() => {
      this.cb.onStatus(t('通信モジュールの読み込みに失敗しました', 'Failed to load networking module'));
    });
    return code;
  }

  joinRoom(code, myFighter, myName = 'プレイヤー2', retryLeft = 3) {
    const clean = String(code).replace(/[^0-9]/g, '').slice(0, 4);
    if (clean.length !== 4) {
      this.cb.onStatus(t('4桁の数字を入力してください（例: 4649）', 'Enter a 4-digit room code (e.g. 4649)'));
      return false;
    }
    this.disconnect(true);
    this.manualDisconnect = false;
    this.myPlayerName = cleanName(myName, 'プレイヤー2');
    this.myFighterCache = myFighter;
    this.roomCode = clean;
    this.role = 'guest';
    this.cb.onStatus(t(`招待ルーム【 ${clean} 】へ自動接続中...`, `Connecting to Room [${clean}]...`));
    this.cb.onRoomCodeReady?.(clean);

    const relayUrl = resolveRelayWsUrl();
    if (relayUrl) {
      this.openWebSocketRelay(relayUrl, clean, 'guest', myFighter, retryLeft, 0);
      return true;
    }

    // フォールバック：PeerJS 遅延ロード
    this.transport = 'peerjs';
    import('peerjs').then(({ default: Peer }) => {
      if (this.roomCode !== clean || this.role !== 'guest' || this.manualDisconnect) return;
      this.peer = new Peer();
      this.peer.on('open', () => {
        const conn = this.peer.connect(`${ROOM_PREFIX}${clean}`, { reliable: true });
        this.setupPeerConnection(conn, myFighter);
      });
      this.peer.on('error', (err) => {
        if (retryLeft > 0 && !this.isOnline()) {
          this.cb.onStatus(t(
            `ルーム【 ${clean} 】のホストを探しています...（自動再接続 残り${retryLeft}回）`,
            `Searching for Room [${clean}] host... (${retryLeft} retries left)`
          ));
          this.joinRetryTimer = setTimeout(() => {
            this.joinRoom(clean, myFighter, this.myPlayerName, retryLeft - 1);
          }, 1400);
          return;
        }
        this.cb.onStatus(t(
          `ルーム【 ${clean} 】が見つかりません（エラー: ${err?.type || '未検出'}）。ホストが画面を開いているか確認してください`,
          `Room [${clean}] not found (${err?.type || 'not found'}). Check if host is open.`
        ));
      });
    }).catch(() => {
      this.cb.onStatus(t('通信モジュールの読み込みに失敗しました', 'Failed to load networking module'));
    });
    return true;
  }

  setupPeerConnection(conn, myFighter) {
    this.clearTimers();
    const prevConn = this.conn;
    this.conn = conn;
    if (prevConn && prevConn !== conn) {
      try { prevConn.close(); } catch (_) {}
    }
    this.remotePeerId = conn.peer || '';
    conn.on('open', () => {
      if (this.conn !== conn) return;
      this.cb.onStatus(t(
        `ルーム【 ${this.roomCode} 】オンライン合流完了！（${this.role === 'host' ? 'ホスト1P' : 'ゲスト2P'}）`,
        `Connected to Room [${this.roomCode}]! (${this.role === 'host' ? 'Host 1P' : 'Guest 2P'})`
      ));
      this.sendFighter(myFighter, this.myPlayerName);
    });
    conn.on('data', async (msg) => {
      if (this.conn !== conn) return;
      await this.handleIncomingMessage(msg, conn.peer || '');
    });
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.cb.onStatus(t('相手との通信が切断されました', 'Opponent disconnected'));
      this.remoteFighter = null;
      this.conn = null;
      this.cb.onDisconnected?.();
    });
  }

  isTransportOpen() {
    if (this.transport === 'ws') {
      return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN && this.wsPeerJoined);
    }
    return Boolean(this.conn && this.conn.open);
  }

  sendRaw(obj) {
    if (this.transport === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN && this.wsPeerJoined) {
        try { this.ws.send(JSON.stringify(obj)); } catch (_) {}
      }
      return;
    }
    if (this.conn?.open) {
      this.conn.send(obj);
    }
  }

  sendPlayerName(newName, titleId = undefined) {
    this.myPlayerName = cleanName(newName, 'プレイヤー');
    if (titleId !== undefined) this.myTitleId = cleanTitleId(titleId);
    this.sendRaw({ type: 'update_name', playerName: this.myPlayerName, titleId: this.myTitleId });
  }

  sendPlayerTitle(titleId) {
    this.myTitleId = cleanTitleId(titleId);
    this.sendRaw({ type: 'update_name', playerName: this.myPlayerName, titleId: this.myTitleId });
  }

  sendLobbyPoke(text, icon = '🔥') {
    this.sendRaw({ type: 'lobby_poke', text: String(text || '').slice(0, 14), icon });
  }

  sendFighter(f, myName = null, myTitleId = undefined) {
    if (myName) this.myPlayerName = cleanName(myName, this.myPlayerName);
    if (myTitleId !== undefined) this.myTitleId = cleanTitleId(myTitleId);
    if (f) this.myFighterCache = f;
    if (!this.isTransportOpen() || !f) return;
    const rawImg = getFighterDrawable(f, false) || f.img || f.canvas;
    const sendCanvas = document.createElement('canvas');
    sendCanvas.width = 512;
    sendCanvas.height = 512;
    const sctx = sendCanvas.getContext('2d');
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    if (rawImg) sctx.drawImage(rawImg, 0, 0, 512, 512);
    const compressedUrl = sendCanvas.toDataURL('image/png');
    sendCanvas.width = 0;
    sendCanvas.height = 0;

    this.sendRaw({
      type: 'hello_fighter',
      playerName: this.myPlayerName,
      titleId: this.myTitleId,
      fighter: {
        id: f.id,
        title: f.title,
        stats: f.stats,
        hull: f.hull,
        dataUrl: compressedUrl,
        hurtDataUrl: f.hurtDataUrl || null,
        quips: f.quips || null,
        allowShare: f.allowShare !== false
      }
    });
  }

  sendLobbyState(state) {
    if (this.role !== 'host' || !state || typeof state !== 'object') return;
    this.sendRaw({ type: 'sync_lobby_state', state });
  }

  sendGuestReady(ready) {
    if (this.role !== 'guest') return;
    this.sendRaw({ type: 'guest_ready', ready: Boolean(ready) });
  }

  sendStartMatch(mode, targetWins = 3, matchSeed = 12345, gimmickDensity = 'normal', turnMode = 'turn', happeningOn = false, chaosMode = 'standard', gpCourse = '3', stageTheme = 'standard', sizeMode = 'normal', extraRules = null) {
    if (this.role !== 'host') return;
    const resolvedSize = (sizeMode === 'mini' || sizeMode === 'big') ? sizeMode : 'normal';
    this.sendRaw({
      type: 'start_match',
      mode,
      targetWins,
      maxStocks: targetWins,
      matchSeed,
      gimmickDensity,
      turnMode,
      happeningOn,
      chaosMode,
      gpCourse,
      stageTheme,
      sizeMode: resolvedSize,
      bigEveryone: resolvedSize === 'big',
      extraRules
    });
  }

  sendGameAction(payload) {
    this.sendRaw({ type: 'game_action', payload });
  }

  isOnline() {
    return Boolean(this.isTransportOpen() && this.remoteFighter);
  }
}
