/**
 * GAME 03「ぼこすかタイマンバトル」透過丸ボタン配置カスタマイズ管理モジュール
 * - 4つの透過丸ボタン（殴る／蹴る／ガード／必殺SP）の自由ドラッグ座標・サイズ・透過度を localStorage へ保存
 * - プリセット3種（標準：左ガード＋右3技 ／ 右利き集中 ／ 左利き反転）を搭載
 */

const RAGDOLL_LAYOUT_KEY = 'nb_ragdoll_btn_layout_v1';

export const RAGDOLL_BUTTON_KEYS = ['guard', 'punch', 'kick', 'sp'];

export const RAGDOLL_LAYOUT_PRESETS = {
  standard: {
    label: '標準（左ガード＋右3技）',
    scale: 1.0,
    opacity: 0.78,
    buttons: {
      guard: { x: 11, y: 78 },
      punch: { x: 75, y: 80 },
      kick:  { x: 89, y: 71 },
      sp:    { x: 83, y: 47 }
    }
  },
  right_cluster: {
    label: '右利き集中（右下4ボタン）',
    scale: 0.96,
    opacity: 0.78,
    buttons: {
      guard: { x: 62, y: 82 },
      punch: { x: 76, y: 80 },
      kick:  { x: 90, y: 71 },
      sp:    { x: 82, y: 47 }
    }
  },
  left_handed: {
    label: '左利き反転（右ガード＋左3技）',
    scale: 1.0,
    opacity: 0.78,
    buttons: {
      guard: { x: 89, y: 78 },
      punch: { x: 25, y: 80 },
      kick:  { x: 11, y: 71 },
      sp:    { x: 17, y: 47 }
    }
  }
};

export function getDefaultRagdollLayout() {
  const p = RAGDOLL_LAYOUT_PRESETS.standard;
  return {
    scale: p.scale,
    opacity: p.opacity,
    buttons: {
      guard: { ...p.buttons.guard },
      punch: { ...p.buttons.punch },
      kick:  { ...p.buttons.kick },
      sp:    { ...p.buttons.sp }
    }
  };
}

function clamp(v, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo;
}

export function sanitizeRagdollLayout(raw = {}) {
  const def = getDefaultRagdollLayout();
  const out = {
    scale: Number(clamp(raw.scale ?? def.scale, 0.70, 1.35).toFixed(2)),
    opacity: Number(clamp(raw.opacity ?? def.opacity, 0.35, 0.96).toFixed(2)),
    buttons: {}
  };
  for (const key of RAGDOLL_BUTTON_KEYS) {
    const src = raw.buttons?.[key] || def.buttons[key];
    out.buttons[key] = {
      x: Math.round(clamp(src.x, 7, 93)),
      y: Math.round(clamp(src.y, 20, 88))
    };
  }
  return out;
}

export function loadRagdollLayout() {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(RAGDOLL_LAYOUT_KEY);
      if (saved) return sanitizeRagdollLayout(JSON.parse(saved));
    }
  } catch (_) {}
  return getDefaultRagdollLayout();
}

export function saveRagdollLayout(layout) {
  const clean = sanitizeRagdollLayout(layout);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RAGDOLL_LAYOUT_KEY, JSON.stringify(clean));
    }
  } catch (_) {}
  return clean;
}

export function applyRagdollLayoutToDom(layout) {
  const clean = sanitizeRagdollLayout(layout || loadRagdollLayout());
  const dock = typeof document !== 'undefined' ? document.getElementById('ragdoll-controls') : null;
  if (!dock) return clean;
  dock.style.setProperty('--rag-btn-scale', String(clean.scale));
  dock.style.setProperty('--rag-btn-opacity', String(clean.opacity));
  for (const key of RAGDOLL_BUTTON_KEYS) {
    const btn = document.getElementById(`btn-rag-${key}`);
    if (!btn) continue;
    btn.style.left = `${clean.buttons[key].x}%`;
    btn.style.top = `${clean.buttons[key].y}%`;
  }
  return clean;
}
