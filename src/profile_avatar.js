/**
 * プレイヤープロフィール画像（アバター）管理モジュール
 * - カスタマイズ画面から任意の写真を登録し、256x256 正方形クロップで localStorage に保存
 * - 未登録時は各試合で使用しているキャラ画像へ自動フォールバック
 */

import { getFighterDrawable } from './cutout.js';

const PROFILE_AVATAR_KEY = 'nb_player_profile_avatar_v1';
const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;

function isSafeAvatarDataUrl(val) {
  return typeof val === 'string' && SAFE_AVATAR_DATA_URL_RE.test(val);
}

let cachedDataUrl = null;
let cachedImg = null;
let initialized = false;

function initCache() {
  if (initialized) return;
  initialized = true;
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(PROFILE_AVATAR_KEY);
      if (isSafeAvatarDataUrl(saved)) {
        cachedDataUrl = saved;
        if (typeof Image !== 'undefined') {
          const im = new Image();
          im.src = saved;
          cachedImg = im;
        }
      }
    }
  } catch (_) {}
}

export function loadProfileAvatarDataUrl() {
  initCache();
  if (!cachedDataUrl && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(PROFILE_AVATAR_KEY);
      if (isSafeAvatarDataUrl(saved)) {
        cachedDataUrl = saved;
      }
    } catch (_) {}
  }
  return cachedDataUrl;
}

export function getProfileAvatarImage() {
  initCache();
  if (!cachedDataUrl) return null;
  if (!cachedImg && typeof Image !== 'undefined') {
    const im = new Image();
    im.src = cachedDataUrl;
    cachedImg = im;
  }
  return cachedImg;
}

export function isAvatarReady(img) {
  return Boolean(img && (img.complete !== false) && ((img.naturalWidth || img.width || 0) > 0));
}

export function clearProfileAvatar() {
  initialized = true;
  cachedDataUrl = null;
  cachedImg = null;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PROFILE_AVATAR_KEY);
    }
  } catch (_) {}
}

export async function saveProfileAvatarDataUrl(dataUrl) {
  if (!isSafeAvatarDataUrl(dataUrl)) {
    throw new Error('無効な画像データです');
  }
  const readyImg = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      if ((im.naturalWidth || 0) > 0) resolve(im);
      else reject(new Error('画像の読み込みに失敗しました'));
    };
    im.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
    im.src = dataUrl;
  });
  initialized = true;
  cachedDataUrl = dataUrl;
  cachedImg = readyImg;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROFILE_AVATAR_KEY, dataUrl);
    }
  } catch (err) {
    console.warn('[ProfileAvatar] localStorage save failed:', err);
  }
  return { dataUrl, img: readyImg };
}

export async function saveProfileAvatarFromFile(file) {
  if (!file) throw new Error('ファイルが選択されていません');
  const rawUrl = await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
  const srcImg = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = rawUrl;
  });

  // 256x256 中央正方形クロップ（顔が上に寄りやすい写真向けにやや上寄せ 0.42）
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sw = srcImg.naturalWidth || srcImg.width || 256;
  const sh = srcImg.naturalHeight || srcImg.height || 256;
  const cropSide = Math.min(sw, sh);
  const sx = (sw - cropSide) * 0.5;
  const sy = (sh - cropSide) * (sh > sw ? 0.28 : 0.5);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(srcImg, sx, sy, cropSide, cropSide, 0, 0, size, size);

  const dataUrl = cv.toDataURL('image/jpeg', 0.88);
  cv.width = 0;
  cv.height = 0;

  const readyImg = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      if ((im.naturalWidth || 0) > 0) resolve(im);
      else reject(new Error('画像の読み込みに失敗しました'));
    };
    im.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
    im.src = dataUrl;
  });
  initialized = true;
  cachedDataUrl = dataUrl;
  cachedImg = readyImg;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROFILE_AVATAR_KEY, dataUrl);
    }
  } catch (err) {
    console.warn('[ProfileAvatar] localStorage save failed:', err);
  }
  return { dataUrl, img: readyImg };
}

/**
 * プロフィール画像が登録されていればプロフィール画像を、未登録なら使用中キャラ画像を返す
 */
export function resolvePlayerAvatar(profileImg, fighter, hurt = false) {
  if (isAvatarReady(profileImg)) {
    return { img: profileImg, isProfile: true };
  }
  const sprite = fighter ? getFighterDrawable(fighter, hurt) : null;
  if (isAvatarReady(sprite)) {
    return { img: sprite, isProfile: false };
  }
  return { img: null, isProfile: false };
}

/**
 * 共通円形・角丸アバター描画（プロフィール写真は綺麗に全面カバー、キャラ画像は顔〜上半身が見やすく配置）
 */
export function drawAvatarInsideRect(ctx, avatarInfo, x, y, w, h, radius = 8) {
  const { img, isProfile } = avatarInfo || {};
  if (!img || w <= 0 || h <= 0) return;
  if (img instanceof HTMLImageElement && (!img.complete || img.naturalWidth <= 0)) return;
  const sw = img.naturalWidth || img.width || 0;
  const sh = img.naturalHeight || img.height || 0;
  if (sw <= 0 || sh <= 0) return;
  ctx.save();
  ctx.beginPath();
  if (radius >= Math.min(w, h) * 0.49) {
    ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
  } else {
    ctx.roundRect(x, y, w, h, radius);
  }
  ctx.clip();
  if (isProfile) {
    const sc = Math.max(w / sw, h / sh);
    const dw = sw * sc;
    const dh = sh * sc;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const sc = Math.max(w / sw, h / sh) * 1.06;
    const dw = sw * sc;
    const dh = sh * sc;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) * 0.36, dw, dh);
  }
  ctx.restore();
}
