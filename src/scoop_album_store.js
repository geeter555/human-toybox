// =========================================================================
// HUMAN TOYBOX — Match Scoop Album Store (Phase 1-B)
// ・独立 IndexedDB（HumanToyboxScoopAlbum_DB）を使用し既存デッキDBと完全分離
// ・最大24枚（無警告の自動削除は絶対に行わない）
// ・全データ URL スキーム厳格検証（ラスター base64 のみ許可・SVG/外部URL遮断）
// ・全テキストフィールドの長さ上限＆制御文字除去（XSSゼロ・textContent描画前提）
// ・顔モザイク焼き込み＆初回シルエット保護適用済みの描画JPEGをそのまま保存
// =========================================================================

const ALBUM_DB_NAME = 'HumanToyboxScoopAlbum_DB';
const ALBUM_STORE_NAME = 'scoops';

export const MAX_ALBUM_ITEMS = 24;
export const MAX_IMAGE_DATAURL_BYTES = 4 * 1024 * 1024;
export const VALID_ALBUM_TEMPLATES = ['news', 'podium', 'variety'];
export const VALID_ALBUM_MODES = ['ohajiki', 'bridge', 'ragdoll', 'wallhole', 'findclone', 'grandprix'];
export const VALID_ALBUM_RARITIES = ['bronze', 'silver', 'gold', 'legend'];

const RASTER_DATA_URL_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_ID_RE = /^sc_[a-z0-9_]{6,48}$/;
const SAFE_DEDUPE_RE = /^[a-z0-9:_-]{6,120}$/i;

function sanitizeText(val, maxLen = 80) {
  if (typeof val !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return val.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function isSafeRasterDataUrl(url) {
  return (
    typeof url === 'string' &&
    url.length > 40 &&
    url.length <= MAX_IMAGE_DATAURL_BYTES &&
    RASTER_DATA_URL_RE.test(url)
  );
}

export function sanitizeAlbumEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.id !== 'string' || !SAFE_ID_RE.test(raw.id)) return null;
  if (!isSafeRasterDataUrl(raw.dataUrl)) return null;

  const template = VALID_ALBUM_TEMPLATES.includes(raw.template) ? raw.template : 'news';
  const stageMode = VALID_ALBUM_MODES.includes(raw.stageMode) ? raw.stageMode : 'ohajiki';
  const titleRarity = VALID_ALBUM_RARITIES.includes(raw.titleRarity) ? raw.titleRarity : 'bronze';
  const thumbDataUrl = isSafeRasterDataUrl(raw.thumbDataUrl) ? raw.thumbDataUrl : raw.dataUrl;
  const createdAtNum = Number(raw.createdAt);
  const createdAt = Number.isFinite(createdAtNum) && createdAtNum > 0
    ? Math.min(createdAtNum, 4102444800000) // 2100-01-01 cap
    : Date.now();
  const dedupeKey = (typeof raw.dedupeKey === 'string' && SAFE_DEDUPE_RE.test(raw.dedupeKey))
    ? raw.dedupeKey
    : '';

  return {
    id: raw.id,
    createdAt,
    stageMode,
    template,
    headline: sanitizeText(raw.headline, 120),
    kicker: sanitizeText(raw.kicker, 48),
    winName: sanitizeText(raw.winName, 36),
    loseName: sanitizeText(raw.loseName, 36),
    didWin: Boolean(raw.didWin),
    titleBadge: sanitizeText(raw.titleBadge, 28),
    titleRarity,
    dedupeKey,
    dataUrl: raw.dataUrl,
    thumbDataUrl
  };
}

export function sanitizeAlbumList(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const clean = sanitizeAlbumEntry(item);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
  }
  out.sort((a, b) => b.createdAt - a.createdAt);
  return out.slice(0, MAX_ALBUM_ITEMS);
}

export function evaluateSaveCandidate(existingList, candidate, maxItems = MAX_ALBUM_ITEMS) {
  const cleanList = sanitizeAlbumList(existingList);
  const clean = sanitizeAlbumEntry(candidate);
  if (!clean) return { ok: false, reason: 'invalid', max: maxItems };
  if (clean.dedupeKey && cleanList.some((it) => it.dedupeKey && it.dedupeKey === clean.dedupeKey)) {
    return { ok: true, duplicate: true, reason: 'duplicate', entry: clean, max: maxItems };
  }
  if (cleanList.length >= maxItems) {
    return { ok: false, reason: 'full', count: cleanList.length, max: maxItems };
  }
  return { ok: true, duplicate: false, entry: clean, max: maxItems };
}

export function makeAlbumEntryId() {
  const ts = Date.now().toString(36);
  let rand = '';
  try {
    const buf = new Uint8Array(4);
    crypto.getRandomValues(buf);
    rand = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    rand = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  }
  return `sc_${ts}_${rand}`;
}

export function dataUrlToBlob(dataUrl) {
  if (!isSafeRasterDataUrl(dataUrl)) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:(image\/(?:jpeg|png|webp));base64$/);
  if (!mimeMatch) return null;
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeMatch[1] });
}

export function createScoopFilename(entry) {
  const mode = VALID_ALBUM_MODES.includes(entry?.stageMode) ? entry.stageMode : 'match';
  const tpl = VALID_ALBUM_TEMPLATES.includes(entry?.template) ? entry.template : 'news';
  const ts = Number.isFinite(Number(entry?.createdAt)) ? Math.floor(Number(entry.createdAt)) : Date.now();
  return `human-toybox-scoop-${mode}-${tpl}-${ts}.jpg`;
}

async function createThumbnailDataUrl(sourceDataUrl, maxW = 384, maxH = 216) {
  if (!isSafeRasterDataUrl(sourceDataUrl) || typeof document === 'undefined' || typeof Image === 'undefined') {
    return sourceDataUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = maxW;
        cv.height = maxH;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#1c103b';
        ctx.fillRect(0, 0, maxW, maxH);
        const scale = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height));
        const dw = Math.round(img.width * scale);
        const dh = Math.round(img.height * scale);
        const dx = Math.round((maxW - dw) / 2);
        const dy = Math.round((maxH - dh) / 2);
        ctx.drawImage(img, dx, dy, dw, dh);
        const thumb = cv.toDataURL('image/jpeg', 0.78);
        cv.width = 0;
        cv.height = 0;
        resolve(isSafeRasterDataUrl(thumb) ? thumb : sourceDataUrl);
      } catch (_) {
        resolve(sourceDataUrl);
      }
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}

function openAlbumDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(ALBUM_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ALBUM_STORE_NAME)) {
        db.createObjectStore(ALBUM_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listScoops() {
  let db = null;
  try {
    db = await openAlbumDB();
    const raw = await new Promise((resolve, reject) => {
      const tx = db.transaction(ALBUM_STORE_NAME, 'readonly');
      const req = tx.objectStore(ALBUM_STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return sanitizeAlbumList(raw);
  } catch (_) {
    return [];
  } finally {
    try { db?.close(); } catch (_) {}
  }
}

export async function getScoopCount() {
  const list = await listScoops();
  return list.length;
}

export async function saveScoopEntry(payload = {}) {
  try {
    const existing = await listScoops();
    const thumbDataUrl = await createThumbnailDataUrl(payload.dataUrl);
    const candidate = {
      id: makeAlbumEntryId(),
      createdAt: Date.now(),
      stageMode: payload.stageMode,
      template: payload.template,
      headline: payload.headline,
      kicker: payload.kicker,
      winName: payload.winName,
      loseName: payload.loseName,
      didWin: payload.didWin,
      titleBadge: payload.titleBadge,
      titleRarity: payload.titleRarity,
      dedupeKey: payload.dedupeKey,
      dataUrl: payload.dataUrl,
      thumbDataUrl
    };
    const verdict = evaluateSaveCandidate(existing, candidate, MAX_ALBUM_ITEMS);
    if (!verdict.ok || verdict.duplicate) {
      return { ...verdict, count: existing.length };
    }
    let writeDb = null;
    try {
      writeDb = await openAlbumDB();
      await new Promise((resolve, reject) => {
        const tx = writeDb.transaction(ALBUM_STORE_NAME, 'readwrite');
        tx.objectStore(ALBUM_STORE_NAME).put(verdict.entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      try { writeDb?.close(); } catch (_) {}
    }
    return { ok: true, duplicate: false, entry: verdict.entry, count: existing.length + 1, max: MAX_ALBUM_ITEMS };
  } catch (_) {
    return { ok: false, reason: 'storage_error', max: MAX_ALBUM_ITEMS };
  }
}

export async function deleteScoopEntry(id) {
  if (typeof id !== 'string' || !SAFE_ID_RE.test(id)) return false;
  let db = null;
  try {
    db = await openAlbumDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(ALBUM_STORE_NAME, 'readwrite');
      tx.objectStore(ALBUM_STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch (_) {
    return false;
  } finally {
    try { db?.close(); } catch (_) {}
  }
}
