import Peer from 'peerjs';
import { deserializeFighter, computeFighterFingerprint, getFighterDrawable } from './cutout.js';

const ROOM_PREFIX = 'nb2026v2-room-';
const BLOCKLIST_STORAGE_KEY = 'nb_blocked_users_v35';

function cleanName(name, fallback = 'ゲスト') {
  const s = String(name || '').trim().slice(0, 6);
  return s || fallback;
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
    this.role = null;
    this.roomCode = null;
    this.remoteFighter = null;
    this.remotePeerId = '';
    this.remoteFingerprint = '';
    this.remotePlayerName = 'ゲスト2P';
    this.myPlayerName = 'プレイヤー1';
    this.gameEventHandler = null;
    this.joinRetryTimer = null;
  }

  clearRetry() {
    if (this.joinRetryTimer) {
      clearTimeout(this.joinRetryTimer);
      this.joinRetryTimer = null;
    }
  }

  disconnect() {
    this.clearRetry();
    if (this.conn) { try { this.conn.close(); } catch (_) {} }
    if (this.peer) { try { this.peer.destroy(); } catch (_) {} }
    this.conn = null;
    this.peer = null;
    this.role = null;
    this.roomCode = null;
    this.remoteFighter = null;
    this.remotePeerId = '';
    this.remoteFingerprint = '';
    this.remotePlayerName = 'ゲスト2P';
    this.cb.onStatus('未接続（同じ端末での2P対戦、またはワンボタン招待でオンライン対戦）');
    this.cb.onDisconnected?.();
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

  createRoom(myFighter, myName = 'プレイヤー1', attempt = 0) {
    this.disconnect();
    this.myPlayerName = cleanName(myName, 'プレイヤー1');
    const code = String(Math.floor(1000 + Math.random() * 9000));
    this.roomCode = code;
    this.role = 'host';
    this.cb.onStatus(`4桁ルーム【 ${code} 】を準備しています...`);
    this.cb.onRoomCodeReady?.(code);

    this.peer = new Peer(`${ROOM_PREFIX}${code}`);
    this.peer.on('open', () => {
      this.cb.onStatus(`ルーム【 ${code} 】待機中！下の控え室でキャラをつつきながら友達を待とう！`);
      this.cb.onRoomCodeReady?.(code);
    });
    this.peer.on('connection', (conn) => {
      if (isPeerOrImageBlocked(conn.peer, '')) {
        try { conn.close(); } catch (_) {}
        return;
      }
      this.setupConnection(conn, myFighter);
    });
    this.peer.on('error', (err) => {
      if (err?.type === 'unavailable-id' && attempt < 4) {
        this.createRoom(myFighter, this.myPlayerName, attempt + 1);
        return;
      }
      this.cb.onStatus(`通信エラー: ${err.type || '再試行してください'}`);
    });
    return code;
  }

  joinRoom(code, myFighter, myName = 'プレイヤー2', retryLeft = 3) {
    const clean = String(code).replace(/[^0-9]/g, '').slice(0, 4);
    if (clean.length !== 4) {
      this.cb.onStatus('4桁の数字を入力してください（例: 4649）');
      return false;
    }
    this.disconnect();
    this.myPlayerName = cleanName(myName, 'プレイヤー2');
    this.roomCode = clean;
    this.role = 'guest';
    this.cb.onStatus(`招待ルーム【 ${clean} 】へ自動接続中...`);
    this.cb.onRoomCodeReady?.(clean);

    this.peer = new Peer();
    this.peer.on('open', () => {
      const conn = this.peer.connect(`${ROOM_PREFIX}${clean}`, { reliable: true });
      this.setupConnection(conn, myFighter);
    });
    this.peer.on('error', (err) => {
      if (retryLeft > 0 && !this.isOnline()) {
        this.cb.onStatus(`ルーム【 ${clean} 】のホストを探しています...（自動再接続 残り${retryLeft}回）`);
        this.joinRetryTimer = setTimeout(() => {
          this.joinRoom(clean, myFighter, this.myPlayerName, retryLeft - 1);
        }, 1400);
        return;
      }
      this.cb.onStatus(`ルーム【 ${clean} 】が見つかりません（エラー: ${err?.type || '未検出'}）。ホストが画面を開いているか確認してください`);
    });
    return true;
  }

  setupConnection(conn, myFighter) {
    this.clearRetry();
    const prevConn = this.conn;
    this.conn = conn;
    if (prevConn && prevConn !== conn) {
      try { prevConn.close(); } catch (_) {}
    }
    this.remotePeerId = conn.peer || '';
    conn.on('open', () => {
      if (this.conn !== conn) return;
      this.cb.onStatus(`ルーム【 ${this.roomCode} 】オンライン合流完了！（${this.role === 'host' ? 'ホスト1P' : 'ゲスト2P'}）`);
      this.sendFighter(myFighter, this.myPlayerName);
    });
    conn.on('data', async (msg) => {
      if (this.conn !== conn || !msg || typeof msg !== 'object') return;
      if (msg.type === 'hello_fighter') {
        const fp = computeFighterFingerprint(msg.fighter?.dataUrl || '');
        if (isPeerOrImageBlocked(conn.peer, fp)) {
          this.cb.onStatus('ブロック済みのユーザーからの接続を自動遮断しました');
          try { conn.close(); } catch (_) {}
          if (this.conn === conn) this.conn = null;
          return;
        }
        this.remoteFingerprint = fp;
        this.remotePlayerName = cleanName(msg.playerName, this.role === 'host' ? 'ゲスト2P' : 'ホスト1P');
        const decoded = await deserializeFighter(msg.fighter);
        if (this.conn !== conn) return;
        this.remoteFighter = decoded;
        this.cb.onRemoteFighter?.(this.remoteFighter, this.remotePlayerName);
      } else if (msg.type === 'update_name') {
        this.remotePlayerName = cleanName(msg.playerName, this.remotePlayerName);
        this.cb.onRemoteNameChanged?.(this.remotePlayerName);
      } else if (msg.type === 'lobby_poke') {
        this.cb.onRemotePoke?.(msg.text || '', msg.icon || '🔥');
      } else if (msg.type === 'start_match') {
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
    });
    conn.on('close', () => {
      if (this.conn !== conn) return;
      this.cb.onStatus('相手との通信が切断されました');
      this.remoteFighter = null;
      this.conn = null;
      this.cb.onDisconnected?.();
    });
  }

  sendPlayerName(newName) {
    this.myPlayerName = cleanName(newName, 'プレイヤー');
    if (this.conn?.open) {
      this.conn.send({ type: 'update_name', playerName: this.myPlayerName });
    }
  }

  sendLobbyPoke(text, icon = '🔥') {
    if (this.conn?.open) {
      this.conn.send({ type: 'lobby_poke', text: String(text || '').slice(0, 14), icon });
    }
  }

  sendFighter(f, myName = null) {
    if (myName) this.myPlayerName = cleanName(myName, this.myPlayerName);
    if (!this.conn || !this.conn.open || !f) return;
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

    this.conn.send({
      type: 'hello_fighter',
      playerName: this.myPlayerName,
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

  sendStartMatch(mode, targetWins = 3, matchSeed = 12345, gimmickDensity = 'normal', turnMode = 'turn', happeningOn = false, chaosMode = 'standard', gpCourse = '3', stageTheme = 'standard', sizeMode = 'normal', extraRules = null) {
    const resolvedSize = (sizeMode === 'mini' || sizeMode === 'big') ? sizeMode : 'normal';
    if (this.conn?.open) {
      this.conn.send({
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
  }

  sendGameAction(payload) {
    if (this.conn?.open) this.conn.send({ type: 'game_action', payload });
  }

  isOnline() {
    return Boolean(this.conn && this.conn.open && this.remoteFighter);
  }
}
