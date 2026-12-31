import {
  generateStarterFighterAsync,
  deserializeFighter,
  STATS_VERSION,
  BORDER_STYLE_VERSION,
  STARTER_PHOTO_VERSION,
  STARTER_ROSTER
} from './cutout.js';

const DB_NAME = 'NingenBattleHD_DB';
const STORE_NAME = 'deck_store';
const RECORD_KEY = 'main_deck_v2';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSavedDeck() {
  try {
    const db = await openDB();
    const arr = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (!Array.isArray(arr) || arr.length === 0) return await createDefaultDeck();
    let needsMigration = arr.slice(0, 16).some(
      (item) => item?.statsVersion !== STATS_VERSION || item?.borderStyleVersion !== BORDER_STYLE_VERSION
    );
    const loaded = [];
    for (const item of arr.slice(0, 16)) {
      loaded.push(await deserializeFighter(item));
    }
    // 既存ユーザーの旧イラスト4プリセットを実写スタジオ写真版へ自動アップグレード！（自作キャラは完全保持）
    const starterTitleMap = new Map(STARTER_ROSTER.map((r) => [r.title, r.index]));
    for (let i = 0; i < loaded.length; i++) {
      const f = loaded[i];
      if (!f) continue;
      const sIdx = starterTitleMap.get(f.title);
      if (sIdx !== undefined && (f.starterPhotoVersion || 0) < STARTER_PHOTO_VERSION) {
        const upgraded = await generateStarterFighterAsync(sIdx);
        upgraded.id = f.id || upgraded.id;
        if (f.quips) upgraded.quips = f.quips;
        // v14.6: 公式プリセット（6種技ポーズ＋変顔）を優先適用し、プリセット側が空の枠だけ旧登録を引き継ぐ
        if (f.actionDataUrls) {
          for (const k of ['punch', 'kick', 'guard', 'upper', 'throw', 'sp']) {
            if (f.actionDataUrls[k] && !upgraded.actionDataUrls?.[k]) {
              if (!upgraded.actionDataUrls) upgraded.actionDataUrls = {};
              if (!upgraded.actionImgs) upgraded.actionImgs = {};
              upgraded.actionDataUrls[k] = f.actionDataUrls[k];
              if (f.actionImgs?.[k]) upgraded.actionImgs[k] = f.actionImgs[k];
            }
          }
        }
        loaded[i] = upgraded;
        needsMigration = true;
      }
    }

    // 既存ユーザーにも4体目デフォルト（SPEED最強：音速ピーン直立マン）を1回だけ自動追加！
    const SPEED_MIGRATION_KEY = 'nb_speed_starter_added_v1';
    let alreadyAddedSpeed = false;
    try { alreadyAddedSpeed = localStorage.getItem(SPEED_MIGRATION_KEY) === '1'; } catch (_) {}
    if (!alreadyAddedSpeed) {
      const hasSpeedSample = loaded.some((f) => f?.title === '音速ピーン直立マン');
      if (!hasSpeedSample && loaded.length < 16) {
        loaded.push(await generateStarterFighterAsync(3));
        needsMigration = true;
      }
      try { localStorage.setItem(SPEED_MIGRATION_KEY, '1'); } catch (_) {}
    }
    if (needsMigration) {
      await saveDeck(loaded);
    }
    return loaded;
  } catch (_) {
    return await createDefaultDeck();
  }
}

async function createDefaultDeck() {
  const list = await Promise.all([
    generateStarterFighterAsync(0),
    generateStarterFighterAsync(1),
    generateStarterFighterAsync(2),
    generateStarterFighterAsync(3)
  ]);
  try { localStorage.setItem('nb_speed_starter_added_v1', '1'); } catch (_) {}
  await saveDeck(list);
  return list;
}

export async function saveDeck(deck) {
  try {
    const serializable = deck.slice(0, 16).map((f) => ({
      id: f.id,
      title: f.title,
      stats: f.stats,
      statsVersion: STATS_VERSION,
      hull: f.hull,
      dataUrl: f.dataUrl,
      cleanDataUrl: f.cleanDataUrl || null,
      hurtDataUrl: f.hurtDataUrl || null,
      cleanHurtDataUrl: f.cleanHurtDataUrl || null,
      actionDataUrls: f.actionDataUrls || null,
      borderOpts: f.borderOpts || null,
      borderStyleVersion: BORDER_STYLE_VERSION,
      starterPhotoVersion: f.starterPhotoVersion || 0,
      poseReason: f.poseReason || '',
      quips: f.quips || null,
      faceBox: f.faceBox || null,
      censorMeta: f.censorMeta || null,
      allowShare: f.allowShare !== false
    }));
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(serializable, RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (_) {}
}

export function exportDeckAsPack(deck) {
  const payload = {
    app: 'ningen-battle-deck-pack',
    version: 22,
    exportedAt: new Date().toISOString(),
    fighters: deck.filter((f) => f.allowShare !== false).map((f) => ({
      id: f.id,
      title: f.title,
      stats: f.stats,
      statsVersion: STATS_VERSION,
      hull: f.hull,
      dataUrl: f.dataUrl,
      cleanDataUrl: f.cleanDataUrl || null,
      hurtDataUrl: f.hurtDataUrl || null,
      actionDataUrls: f.actionDataUrls || null,
      borderOpts: f.borderOpts || null,
      borderStyleVersion: BORDER_STYLE_VERSION,
      starterPhotoVersion: f.starterPhotoVersion || 0,
      poseReason: f.poseReason || '',
      quips: f.quips || null,
      faceBox: f.faceBox || null,
      censorMeta: f.censorMeta || null,
      allowShare: true
    }))
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `human-toybox-hd-pack-${Date.now()}.json`;
  a.click();
  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch (_) {}
  }, 1000);
}

export const MAX_DECK_SIZE = 16;
const MAX_PACK_FILE_BYTES = 32 * 1024 * 1024; // 32 MB上限（巨大JSON OOMクラッシュ防止）

export async function parsePackFileToFighters(file) {
  if (!file || (typeof file.size === 'number' && file.size > MAX_PACK_FILE_BYTES)) {
    throw new Error('パックファイルが大きすぎます（32MB上限）');
  }
  const text = await file.text();
  if (text.length > MAX_PACK_FILE_BYTES) {
    throw new Error('パックファイルが大きすぎます（32MB上限）');
  }
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object') return [];
  const rawIncoming = Array.isArray(parsed.fighters)
    ? parsed.fighters
    : (parsed.dataUrl ? [parsed] : []);
  const incoming = rawIncoming.slice(0, MAX_DECK_SIZE);
  const out = [];
  for (const item of incoming) {
    if (!item || typeof item !== 'object') continue;
    out.push(await deserializeFighter(item));
  }
  return out;
}

export async function importPackIntoDeck(file, currentDeck) {
  const incoming = await parsePackFileToFighters(file);
  const next = [...currentDeck];
  for (const fighter of incoming) {
    if (next.length >= MAX_DECK_SIZE) break;
    next.unshift(fighter);
  }
  await saveDeck(next);
  return next;
}
