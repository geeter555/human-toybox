import { generateSamplePoseCanvas, deserializeFighter, STATS_VERSION, BORDER_STYLE_VERSION } from './cutout.js';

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
    const needsMigration = arr.slice(0, 16).some(
      (item) => item?.statsVersion !== STATS_VERSION || item?.borderStyleVersion !== BORDER_STYLE_VERSION
    );
    const loaded = [];
    for (const item of arr.slice(0, 16)) {
      loaded.push(await deserializeFighter(item));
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
  const list = [
    generateSamplePoseCanvas(0),
    generateSamplePoseCanvas(1),
    generateSamplePoseCanvas(2)
  ];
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
      borderOpts: f.borderOpts || null,
      borderStyleVersion: BORDER_STYLE_VERSION,
      poseReason: f.poseReason || '',
      quips: f.quips || null,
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
      borderOpts: f.borderOpts || null,
      borderStyleVersion: BORDER_STYLE_VERSION,
      poseReason: f.poseReason || '',
      quips: f.quips || null,
      allowShare: true
    }))
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `human-toybox-hd-pack-${Date.now()}.json`;
  a.click();
}

export async function importPackIntoDeck(file, currentDeck) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const incoming = Array.isArray(parsed.fighters) ? parsed.fighters : (parsed.dataUrl ? [parsed] : []);
  const next = [...currentDeck];
  for (const item of incoming) {
    if (next.length >= 16) break;
    next.unshift(await deserializeFighter(item));
  }
  await saveDeck(next);
  return next;
}
