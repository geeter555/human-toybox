// =========================================================================
// HUMAN TOYBOX — H-1 Grand Prix Solo Rank & Certificate Store (Phase 1-C)
// ・1人プレイ（シングル vs CPU）専用のやり込み累積ポイント昇段システム
// ・独立 localStorage キー（human_toybox_gp_rank_v1）で既存データと完全分離
// ・全10段階（未認定 → 初段〜五段 → 師範 → 名人 → 達人 → 皆伝）
// ・準ガチ査定：三段まで減点なし／四段以上は総合敗北時に減点あり（ただし一度到達した段位からの降段は絶対にしないフロア保護）
// ・Canvas 2D (1280x720) による豪華ポップ段位認定証カード生成（シルエット保護・モザイク焼き込み完全維持）
// =========================================================================

import { isEn, formatPlayerDisplayName, translateDynamicText } from './i18n.js';
import { getFighterDrawable } from './cutout.js';
import { DEFAULT_PUBLIC_URL, buildXShareUrl } from './share_qr.js';

const GP_RANK_STORAGE_KEY = 'human_toybox_gp_rank_v1';
const MAX_SAFE_POINTS = 1_000_000;

export const GP_RANK_TIERS = [
  { idx: 0, id: 'unranked', minPt: 0,    rarity: 'bronze', ja: '未認定', en: 'Unranked',    stampJa: '挑戦者', stampEn: 'CHALLENGER', titleId: '' },
  { idx: 1, id: 'dan_1',    minPt: 120,  rarity: 'bronze', ja: '初段',   en: '1st Dan',     stampJa: '初段認許', stampEn: '1ST DAN',    titleId: 'gp_dan_shodan' },
  { idx: 2, id: 'dan_2',    minPt: 350,  rarity: 'bronze', ja: '二段',   en: '2nd Dan',     stampJa: '二段認許', stampEn: '2ND DAN',    titleId: '' },
  { idx: 3, id: 'dan_3',    minPt: 700,  rarity: 'silver', ja: '三段',   en: '3rd Dan',     stampJa: '三段認許', stampEn: '3RD DAN',    titleId: '' },
  { idx: 4, id: 'dan_4',    minPt: 1150, rarity: 'silver', ja: '四段',   en: '4th Dan',     stampJa: '四段認許', stampEn: '4TH DAN',    titleId: '' },
  { idx: 5, id: 'dan_5',    minPt: 1750, rarity: 'silver', ja: '五段',   en: '5th Dan',     stampJa: '五段認許', stampEn: '5TH DAN',    titleId: 'gp_dan_godan' },
  { idx: 6, id: 'shihan',   minPt: 2550, rarity: 'gold',   ja: '師範',   en: 'Master',      stampJa: '師範免許', stampEn: 'MASTER',     titleId: '' },
  { idx: 7, id: 'meijin',   minPt: 3600, rarity: 'gold',   ja: '名人',   en: 'Grandmaster', stampJa: '名人推戴', stampEn: 'GRANDMASTER',titleId: 'gp_dan_meijin' },
  { idx: 8, id: 'tatsujin', minPt: 4900, rarity: 'gold',   ja: '達人',   en: 'Virtuoso',    stampJa: '達人極意', stampEn: 'VIRTUOSO',   titleId: '' },
  { idx: 9, id: 'kaiden',   minPt: 6400, rarity: 'legend', ja: '皆伝',   en: 'Kaiden',      stampJa: '免許皆伝', stampEn: 'KAIDEN',     titleId: 'gp_dan_kaiden' }
];

const DIFF_MULTIPLIERS = {
  weak: 0.70,
  normal: 1.00,
  strong: 1.45
};

// 四段以上の総合敗北ペナルティ基準値（降段は絶対にしない）
const LOSS_PENALTY_BY_TIER = {
  4: 35,
  5: 45,
  6: 60,
  7: 75,
  8: 90,
  9: 90
};

function clampInt(v, lo = 0, hi = MAX_SAFE_POINTS) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

function sanitizeShortText(val, maxLen = 64) {
  if (typeof val !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return val.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function getTierByPoints(points) {
  const pt = clampInt(points, 0, MAX_SAFE_POINTS);
  let cur = GP_RANK_TIERS[0];
  for (const tier of GP_RANK_TIERS) {
    if (pt >= tier.minPt) cur = tier;
  }
  return cur;
}

export function getTierByIdx(idx) {
  const i = clampInt(idx, 0, GP_RANK_TIERS.length - 1);
  return GP_RANK_TIERS[i] || GP_RANK_TIERS[0];
}

export function getNextTier(tierIdx) {
  const nextIdx = clampInt(tierIdx, 0, GP_RANK_TIERS.length - 1) + 1;
  return nextIdx < GP_RANK_TIERS.length ? GP_RANK_TIERS[nextIdx] : null;
}

function createDefaultRankState() {
  return {
    points: 0,
    tierIdx: 0,
    totalRuns: 0,
    totalChampionships: 0,
    fullCourseChamps: 0,
    perfectSweeps: 0,
    certifiedAt: 0,
    lastAssessment: null
  };
}

export function sanitizeGpRankState(raw) {
  const base = createDefaultRankState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const savedTierIdx = clampInt(raw.tierIdx, 0, GP_RANK_TIERS.length - 1);
  const floorPt = getTierByIdx(savedTierIdx).minPt;
  const points = Math.max(floorPt, clampInt(raw.points, 0, MAX_SAFE_POINTS));
  const computedTier = getTierByPoints(points);
  const tierIdx = Math.max(savedTierIdx, computedTier.idx);
  const enforcedPoints = Math.max(points, getTierByIdx(tierIdx).minPt);

  let lastAssessment = null;
  if (raw.lastAssessment && typeof raw.lastAssessment === 'object' && !Array.isArray(raw.lastAssessment)) {
    const la = raw.lastAssessment;
    lastAssessment = {
      course: la.course === '5' ? '5' : '3',
      difficulty: ['weak', 'normal', 'strong'].includes(la.difficulty) ? la.difficulty : 'normal',
      didWinGp: Boolean(la.didWinGp),
      wins: clampInt(la.wins, 0, 5),
      totalStages: la.course === '5' ? 5 : 3,
      basePt: clampInt(la.basePt, 0, 5000),
      perfPt: clampInt(la.perfPt, 0, 5000),
      diffMult: Number.isFinite(Number(la.diffMult)) ? Math.max(0.5, Math.min(3, Number(la.diffMult))) : 1,
      deltaPt: Math.max(-500, Math.min(5000, Math.trunc(Number(la.deltaPt) || 0))),
      floorProtected: Boolean(la.floorProtected),
      promoted: Boolean(la.promoted),
      prevTierIdx: clampInt(la.prevTierIdx, 0, GP_RANK_TIERS.length - 1),
      newTierIdx: clampInt(la.newTierIdx, 0, GP_RANK_TIERS.length - 1),
      at: clampInt(la.at, 0, 4102444800000)
    };
  }

  return {
    points: enforcedPoints,
    tierIdx,
    totalRuns: clampInt(raw.totalRuns, 0, MAX_SAFE_POINTS),
    totalChampionships: clampInt(raw.totalChampionships, 0, MAX_SAFE_POINTS),
    fullCourseChamps: clampInt(raw.fullCourseChamps, 0, MAX_SAFE_POINTS),
    perfectSweeps: clampInt(raw.perfectSweeps, 0, MAX_SAFE_POINTS),
    certifiedAt: clampInt(raw.certifiedAt, 0, 4102444800000),
    lastAssessment
  };
}

export function loadGpRankState() {
  try {
    const raw = localStorage.getItem(GP_RANK_STORAGE_KEY);
    if (!raw) return createDefaultRankState();
    return sanitizeGpRankState(JSON.parse(raw));
  } catch {
    return createDefaultRankState();
  }
}

export function saveGpRankState(state) {
  const clean = sanitizeGpRankState(state);
  try {
    localStorage.setItem(GP_RANK_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
  return clean;
}

/**
 * 各ステージ1戦ごとのパフォーマンスボーナス採点（勝敗とは別に戦いぶりを評価）
 */
export function scoreGpStagePerformance(stageLog = {}) {
  const mode = stageLog.stageMode;
  const won = Boolean(stageLog.didWin);
  const dur = Math.max(0, Number(stageLog.durationSec) || 0);
  let pt = 0;

  if (mode === 'ohajiki') {
    const kmh = Number(stageLog.maxKmh) || 0;
    if (kmh >= 150) pt += 20;
    else if (kmh >= 100) pt += 10;
    const myLosses = Number(stageLog.myLosses);
    const myWins = Number(stageLog.myWins) || 0;
    if (won && myWins >= 2 && myLosses === 0) pt += 15;
  } else if (mode === 'bridge') {
    const sc = Number(stageLog.stackCount) || 0;
    if (sc >= 8) pt += 22;
    else if (sc >= 5) pt += 12;
    else if (won) pt += 6;
  } else if (mode === 'ragdoll') {
    if (won && dur > 0.4 && dur <= 20) pt += 15;
    if ((Number(stageLog.myCounters) || 0) >= 2) pt += 15;
    else if ((Number(stageLog.myHits) || 0) >= 8) pt += 8;
  } else if (mode === 'wallhole') {
    const mh = Number(stageLog.myHearts);
    const maxH = Number(stageLog.maxHearts) || 0;
    const wp = Number(stageLog.wallsPassed) || 0;
    if (won && maxH >= 3 && mh === maxH) pt += 20;
    if (wp >= 5) pt += 10;
  } else if (mode === 'findclone') {
    const wa = Number(stageLog.wrongAttempts);
    if (won && Number.isFinite(wa) && wa === 0) pt += 18;
    if (won && dur > 0.4 && dur <= 20) pt += 12;
  }

  return Math.min(35, pt);
}

/**
 * H-1グランプリ完走時のポイント計算（純粋関数・テスト可能）
 */
export function computeGpRunAssessment(currentState, runInput = {}) {
  const st = sanitizeGpRankState(currentState);
  const course = String(runInput.course) === '5' ? '5' : '3';
  const totalStages = course === '5' ? 5 : 3;
  const neededWins = Math.ceil(totalStages / 2);
  const wins = clampInt(runInput.wins, 0, totalStages);
  const didWinGp = typeof runInput.didWinGp === 'boolean' ? runInput.didWinGp : wins >= neededWins;
  const isSweep = didWinGp && wins >= totalStages;
  const difficulty = ['weak', 'normal', 'strong'].includes(runInput.difficulty) ? runInput.difficulty : 'normal';
  const diffMult = DIFF_MULTIPLIERS[difficulty] || 1.0;

  const logs = Array.isArray(runInput.stageLogs) ? runInput.stageLogs.slice(0, totalStages) : [];
  const rawPerfPt = logs.reduce((acc, lg) => acc + scoreGpStagePerformance(lg), 0);

  let basePt = 0;
  let perfPt = rawPerfPt;
  let rawDelta = 0;

  if (didWinGp) {
    const winStagePt = wins * 25;
    const champBonus = course === '5' ? 90 : 80;
    const sweepBonus = isSweep ? (course === '5' ? 60 : 45) : 0;
    basePt = winStagePt + champBonus + sweepBonus;
    rawDelta = Math.max(25, Math.round((basePt + perfPt) * diffMult));
  } else if (st.tierIdx <= 3) {
    // 三段までは総合敗北でも減点なし（勝利ステージ分＋内容分の努力ポイント加算）
    basePt = Math.max(10, wins * 15);
    perfPt = Math.round(rawPerfPt * 0.5);
    rawDelta = Math.max(10, Math.round((basePt + perfPt) * Math.min(1.0, diffMult)));
  } else {
    // 四段以上の総合敗北：ポイント減点（惜敗時は軽減、よわい敗北は少し重め）
    const basePenalty = LOSS_PENALTY_BY_TIER[st.tierIdx] || 60;
    const closeLossFactor = (course === '5' && wins >= 2) || (course === '3' && wins >= 1) ? 0.65 : 1.0;
    const diffPenaltyFactor = difficulty === 'weak' ? 1.15 : (difficulty === 'strong' ? 0.85 : 1.0);
    basePt = 0;
    perfPt = 0;
    rawDelta = -Math.max(15, Math.round(basePenalty * closeLossFactor * diffPenaltyFactor));
  }

  // 降段ゼロ保護（現在の段位フロア minPt を絶対に割らない）
  const currentFloor = getTierByIdx(st.tierIdx).minPt;
  const unclampedNext = st.points + rawDelta;
  const floorProtected = rawDelta < 0 && unclampedNext < currentFloor;
  const nextPoints = Math.min(MAX_SAFE_POINTS, Math.max(currentFloor, unclampedNext));
  const actualDelta = nextPoints - st.points;
  const nextTier = getTierByPoints(nextPoints);
  const newTierIdx = Math.max(st.tierIdx, nextTier.idx);
  const promoted = newTierIdx > st.tierIdx;
  const now = Date.now();

  const assessment = {
    course,
    difficulty,
    didWinGp,
    isSweep,
    wins,
    totalStages,
    basePt,
    perfPt,
    diffMult,
    rawDelta,
    deltaPt: actualDelta,
    floorProtected,
    promoted,
    prevTierIdx: st.tierIdx,
    newTierIdx,
    at: now
  };

  const nextState = sanitizeGpRankState({
    ...st,
    points: nextPoints,
    tierIdx: newTierIdx,
    totalRuns: st.totalRuns + 1,
    totalChampionships: st.totalChampionships + (didWinGp ? 1 : 0),
    fullCourseChamps: st.fullCourseChamps + (didWinGp && course === '5' ? 1 : 0),
    perfectSweeps: st.perfectSweeps + (isSweep ? 1 : 0),
    certifiedAt: (promoted || (st.certifiedAt === 0 && newTierIdx >= 1)) ? now : st.certifiedAt,
    lastAssessment: assessment
  });

  return { state: nextState, assessment };
}

export function recordSoloGpRun(runInput = {}) {
  const cur = loadGpRankState();
  const { state, assessment } = computeGpRunAssessment(cur, runInput);
  saveGpRankState(state);
  return { state, assessment };
}

export function getGpRankViewInfo(langOverride = null, stateOverride = null) {
  const st = stateOverride ? sanitizeGpRankState(stateOverride) : loadGpRankState();
  const useEn = langOverride ? langOverride === 'en' : isEn();
  const curTier = getTierByIdx(st.tierIdx);
  const nextTier = getNextTier(st.tierIdx);

  let progressPct = 100;
  let remainPt = 0;
  if (nextTier) {
    const span = Math.max(1, nextTier.minPt - curTier.minPt);
    progressPct = Math.max(0, Math.min(100, Math.round(((st.points - curTier.minPt) / span) * 100)));
    remainPt = Math.max(0, nextTier.minPt - st.points);
  }

  return {
    points: st.points,
    tierIdx: st.tierIdx,
    tierId: curTier.id,
    rarity: curTier.rarity,
    rankName: useEn ? curTier.en : curTier.ja,
    stampText: useEn ? curTier.stampEn : curTier.stampJa,
    nextRankName: nextTier ? (useEn ? nextTier.en : nextTier.ja) : '',
    nextMinPt: nextTier ? nextTier.minPt : curTier.minPt,
    remainPt,
    progressPct,
    isMaxRank: !nextTier,
    totalRuns: st.totalRuns,
    totalChampionships: st.totalChampionships,
    fullCourseChamps: st.fullCourseChamps,
    perfectSweeps: st.perfectSweeps,
    certifiedAt: st.certifiedAt,
    lastAssessment: st.lastAssessment
  };
}

export function getUnlockedGpTitleIds(tierIdx = loadGpRankState().tierIdx) {
  const idx = clampInt(tierIdx, 0, GP_RANK_TIERS.length - 1);
  return GP_RANK_TIERS
    .filter((tItem) => tItem.idx <= idx && Boolean(tItem.titleId))
    .map((tItem) => tItem.titleId);
}

// =========================================================================
// Canvas 2D 豪華ポップ『H-1グランプリ 段位認定証』（1280×720 JPEG）レンダラー
// =========================================================================
const POP_ROUND = '"M PLUS Rounded 1c", "RocknRoll One", sans-serif';
const POP_DISPLAY = '"Dela Gothic One", "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
const SERIF_CERT = '"Shippori Mincho B1", "Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';
const EN_NUM = '"Lilita One", "Dela Gothic One", sans-serif';

function applySafeStroke(ctx) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.miterLimit = 2;
}

function getTierPalette(rarity) {
  if (rarity === 'legend') {
    return {
      frameA: '#ec4899', frameB: '#8b5cf6', frameC: '#0ea5e9',
      badgeBg: '#2e1065', badgeBorder: '#f472b6', badgeText: '#fff5b8',
      rankTop: '#ff2a85', rankMid: '#7c3aed', rankBot: '#0284c7'
    };
  }
  if (rarity === 'gold') {
    return {
      frameA: '#fde047', frameB: '#f59e0b', frameC: '#b45309',
      badgeBg: '#451a03', badgeBorder: '#fde047', badgeText: '#fef08a',
      rankTop: '#fff36b', rankMid: '#f59e0b', rankBot: '#b45309'
    };
  }
  if (rarity === 'silver') {
    return {
      frameA: '#e2e8f0', frameB: '#94a3b8', frameC: '#475569',
      badgeBg: '#0f172a', badgeBorder: '#cbd5e1', badgeText: '#f8fafc',
      rankTop: '#f8fafc', rankMid: '#94a3b8', rankBot: '#334155'
    };
  }
  return {
    frameA: '#fcd34d', frameB: '#d97706', frameC: '#92400e',
    badgeBg: '#1c103b', badgeBorder: '#f59e0b', badgeText: '#fde68a',
    rankTop: '#fbbf24', rankMid: '#d97706', rankBot: '#78350f'
  };
}

function drawFighterStickerPreview(ctx, fighter, cx, cy, maxW, maxH) {
  const drawable = fighter ? getFighterDrawable(fighter, false) : null;
  if (!drawable) return;
  const sw = drawable.naturalWidth || drawable.width || 256;
  const sh = drawable.naturalHeight || drawable.height || 256;
  if (sw < 4 || sh < 4) return;

  // Trim transparent bounds
  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const tctx = tmp.getContext('2d');
  tctx.drawImage(drawable, 0, 0, sw, sh);
  const d = tctx.getImageData(0, 0, sw, sh).data;
  let minX = sw, minY = sh, maxX = 0, maxY = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (d[(y * sw + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const tw = maxX > minX ? (maxX - minX + 1) : sw;
  const th = maxY > minY ? (maxY - minY + 1) : sh;
  const sx = maxX > minX ? minX : 0;
  const sy = maxY > minY ? minY : 0;

  const scale = Math.min(maxW / tw, maxH / th);
  const dw = Math.round(tw * scale);
  const dh = Math.round(th * scale);
  const dx = Math.round(cx - dw / 2);
  const dy = Math.round(cy - dh / 2);

  ctx.save();
  ctx.shadowColor = 'rgba(28, 16, 59, 0.32)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 8;
  ctx.drawImage(tmp, sx, sy, tw, th, dx, dy, dw, dh);
  ctx.restore();
  tmp.width = 0;
  tmp.height = 0;
}

export async function renderGpCertificate({
  playerName = '',
  fighter = null,
  equippedTitle = '',
  stateOverride = null
} = {}) {
  const en = isEn();
  const info = getGpRankViewInfo(en ? 'en' : 'ja', stateOverride);
  const pal = getTierPalette(info.rarity);

  const W = 1280;
  const H = 720;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  applySafeStroke(ctx);

  // 1. 外周ダークコミック枠 ＋ 豪華グラデーション金縁
  ctx.fillStyle = '#1c103b';
  ctx.fillRect(0, 0, W, H);

  const frameGrad = ctx.createLinearGradient(0, 0, W, H);
  frameGrad.addColorStop(0, pal.frameA);
  frameGrad.addColorStop(0.5, pal.frameB);
  frameGrad.addColorStop(1, pal.frameC);
  ctx.fillStyle = frameGrad;
  ctx.beginPath();
  ctx.roundRect(18, 18, W - 36, H - 36, 28);
  ctx.fill();

  // 2. 内側クリーム和紙スタジオ面
  const paperGrad = ctx.createLinearGradient(0, 36, 0, H - 36);
  paperGrad.addColorStop(0, '#fffef9');
  paperGrad.addColorStop(0.65, '#fff9e6');
  paperGrad.addColorStop(1, '#fef0c7');
  ctx.fillStyle = paperGrad;
  ctx.beginPath();
  ctx.roundRect(36, 36, W - 72, H - 72, 20);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#1c103b';
  ctx.stroke();

  // 控えめな二重飾り内枠＋四隅コーナー装飾
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = pal.frameB;
  ctx.beginPath();
  ctx.roundRect(50, 50, W - 100, H - 100, 14);
  ctx.stroke();

  // 放射サンバースト（背景に極薄く）
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(52, 52, W - 104, H - 104, 12);
  ctx.clip();
  ctx.translate(820, 340);
  ctx.fillStyle = 'rgba(255, 204, 0, 0.08)';
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const a0 = (i / 18) * Math.PI * 2;
    const a1 = a0 + Math.PI / 18;
    ctx.arc(0, 0, 900, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 3. 上部リボンヘッダー
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(270, 62, 740, 66, 33);
  ctx.fillStyle = '#1c103b';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = pal.frameA;
  ctx.stroke();

  ctx.font = `900 28px ${POP_ROUND}`;
  ctx.fillStyle = '#ffe047';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    en ? 'H-1 GRAND PRIX RANK CERTIFICATE' : 'H-1 グランプリ 段位認定証',
    W / 2,
    95,
    700
  );
  ctx.restore();

  // 4. 左側：代表ファイター額縁ステージ
  ctx.save();
  const stageX = 82, stageY = 154, stageW = 356, stageH = 474;
  const stGrad = ctx.createRadialGradient(
    stageX + stageW / 2, stageY + stageH * 0.48, 20,
    stageX + stageW / 2, stageY + stageH * 0.5, 260
  );
  stGrad.addColorStop(0, '#3b2d7a');
  stGrad.addColorStop(1, '#120b2c');
  ctx.fillStyle = stGrad;
  ctx.beginPath();
  ctx.roundRect(stageX, stageY, stageW, stageH, 22);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#1c103b';
  ctx.stroke();

  // スポットライト床楕円
  ctx.fillStyle = 'rgba(255, 224, 71, 0.20)';
  ctx.beginPath();
  ctx.ellipse(stageX + stageW / 2, stageY + stageH - 56, 118, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  drawFighterStickerPreview(ctx, fighter, stageX + stageW / 2, stageY + stageH * 0.47, 286, 368);

  // キャラ名プレート
  const starterEnMap = {
    '手足バタバタ風車': 'Windmill Flailer',
    '四股踏み重戦車': 'Sumo Stomp Tank',
    'ハイキック旋風': 'High-Kick Cyclone',
    '音速ピーン直立マン': 'Sonic Straight-Pin'
  };
  const rawTitleIn = sanitizeShortText(fighter?.title || '', 22);
  const rawFighterTitle = fighter?.isSilhouetteMasked
    ? (en ? 'Mystery Fighter' : 'シルエット選手')
    : (en
      ? (starterEnMap[rawTitleIn] || translateDynamicText(rawTitleIn) || 'Main Fighter')
      : (rawTitleIn || '代表ファイター'));
  ctx.fillStyle = '#ffe047';
  ctx.beginPath();
  ctx.roundRect(stageX + 24, stageY + stageH - 52, stageW - 48, 36, 18);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#1c103b';
  ctx.stroke();
  ctx.font = `900 18px ${POP_ROUND}`;
  ctx.fillStyle = '#1c103b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rawFighterTitle, stageX + stageW / 2, stageY + stageH - 34, stageW - 68);
  ctx.restore();

  // 5. 右側：プレイヤー名・肩書き・巨大段位文字・朱肉ハンコ
  const rightCx = 828;
  const formattedPlayer = formatPlayerDisplayName(playerName, en ? 'Player 1' : 'プレイヤー1');
  const cleanPlayer = sanitizeShortText(formattedPlayer, 18) || (en ? 'Player 1' : 'プレイヤー1');

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `900 28px ${POP_ROUND}`;
  ctx.fillStyle = '#1c103b';
  const honorific = en ? `Presented to: ${cleanPlayer}` : `${cleanPlayer}  殿`;
  ctx.fillText(honorific, 482, 184, 470);

  if (equippedTitle) {
    const cleanEq = sanitizeShortText(equippedTitle, 24);
    ctx.fillStyle = pal.badgeBg;
    ctx.beginPath();
    ctx.roundRect(964, 165, 224, 38, 19);
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = pal.badgeBorder;
    ctx.stroke();
    ctx.font = `900 15px ${POP_ROUND}`;
    ctx.fillStyle = pal.badgeText;
    ctx.textAlign = 'center';
    ctx.fillText(cleanEq, 1076, 184, 204);
  }

  ctx.strokeStyle = 'rgba(28, 16, 59, 0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(482, 212);
  ctx.lineTo(1188, 212);
  ctx.stroke();
  ctx.restore();

  // 巨大段位文字（右側朱肉ハンコ印 x≈1060〜1184 と絶対に干渉しない左寄せ中央 x=754 / maxWidth=496 に厳密配置）
  ctx.save();
  const rankLabel = info.rankName;
  const rankFontPx = en
    ? (rankLabel.length >= 10 ? 74 : rankLabel.length >= 8 ? 82 : 94)
    : (rankLabel.length >= 3 ? 112 : 130);
  const rankCx = 754;
  const rankMaxW = 496;
  ctx.font = `900 ${rankFontPx}px ${en ? POP_DISPLAY : SERIF_CERT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rankY = 322;

  ctx.lineWidth = 20;
  ctx.strokeStyle = '#1c103b';
  ctx.strokeText(rankLabel, rankCx, rankY + 5, rankMaxW);
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(rankLabel, rankCx, rankY, rankMaxW);

  const rGrad = ctx.createLinearGradient(0, rankY - 68, 0, rankY + 68);
  rGrad.addColorStop(0, pal.rankTop);
  rGrad.addColorStop(0.52, pal.rankMid);
  rGrad.addColorStop(1, pal.rankBot);
  ctx.fillStyle = rGrad;
  ctx.fillText(rankLabel, rankCx, rankY, rankMaxW);
  ctx.restore();

  // 朱肉風ハンコ印（右上横）
  ctx.save();
  ctx.translate(1122, 322);
  ctx.rotate(0.11);
  ctx.beginPath();
  ctx.roundRect(-56, -56, 112, 112, 16);
  ctx.fillStyle = 'rgba(220, 38, 38, 0.12)';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#dc2626';
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-48, -48, 96, 96, 11);
  ctx.stroke();

  ctx.fillStyle = '#dc2626';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 18px ${POP_DISPLAY}`;
  ctx.fillText('H-1 GP', 0, -20, 86);
  ctx.font = `900 ${en ? '15px' : '22px'} ${POP_ROUND}`;
  ctx.fillText(info.stampText, 0, 16, 88);
  ctx.restore();

  // 認定本文
  ctx.save();
  ctx.font = `800 20px ${POP_ROUND}`;
  ctx.fillStyle = '#312359';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const citation = info.tierIdx === 0
    ? (en
      ? 'Challenge the Solo H-1 Grand Prix tour to earn your official rank!'
      : '1人用 H-1グランプリに挑戦し、勝利と好成績で段位を昇段しよう！')
    : (en
      ? `Certified for outstanding physics mastery in the Solo H-1 Grand Prix.`
      : `貴殿は H-1グランプリ連戦において頭書の段位の実力を示されました`);
  ctx.fillText(citation, rightCx, 430, 690);
  ctx.restore();

  // 6. 戦績スタッツ4連カプセル
  const stats = [
    {
      lbl: en ? 'RANK POINTS' : '累積段位pt',
      val: `${info.points} pt`
    },
    {
      lbl: en ? 'GP CROWNS' : 'GP総合優勝',
      val: en ? `${info.totalChampionships} Wins` : `${info.totalChampionships} 回`
    },
    {
      lbl: en ? '5-EVENT CROWNS' : '全5種目制覇',
      val: en ? `${info.fullCourseChamps} Wins` : `${info.fullCourseChamps} 回`
    },
    {
      lbl: en ? 'CLEAN SWEEPS' : '全勝ストレート',
      val: en ? `${info.perfectSweeps} Runs` : `${info.perfectSweeps} 回`
    }
  ];
  const boxW = 166, boxH = 82, gap = 14, startBx = 482, boxY = 474;
  stats.forEach((s, idx) => {
    const bx = startBx + idx * (boxW + gap);
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(bx, boxY, boxW, boxH, 16);
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#1c103b';
    ctx.stroke();

    ctx.font = `800 13.5px ${POP_ROUND}`;
    ctx.fillStyle = '#5b4b8a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.lbl, bx + boxW / 2, boxY + 24, boxW - 14);

    ctx.font = `900 23px ${en ? EN_NUM : POP_ROUND}`;
    ctx.fillStyle = '#1c103b';
    ctx.fillText(s.val, bx + boxW / 2, boxY + 56, boxW - 14);
    ctx.restore();
  });

  // 7. 下部認定日＆ブランドフッター
  const certDate = info.certifiedAt > 0 ? new Date(info.certifiedAt) : new Date();
  const yyyy = certDate.getFullYear();
  const mm = String(certDate.getMonth() + 1).padStart(2, '0');
  const dd = String(certDate.getDate()).padStart(2, '0');
  const dateLabel = en ? `Issued: ${yyyy}-${mm}-${dd}` : `認定日: ${yyyy}年${mm}月${dd}日`;

  ctx.save();
  ctx.font = `800 16px ${POP_ROUND}`;
  ctx.fillStyle = '#4b3a6e';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(dateLabel, 486, 598, 280);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#1c103b';
  ctx.fillText(
    en ? 'HUMAN TOYBOX — Official H-1 Federation' : 'HUMAN TOYBOX — H-1グランプリ認定委員会',
    1186,
    598,
    430
  );
  ctx.restore();

  const dataUrl = cv.toDataURL('image/jpeg', 0.93);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.93));
  cv.width = 0;
  cv.height = 0;
  return { blob, dataUrl, info };
}

export function buildGpCertXPostUrl(info = getGpRankViewInfo()) {
  const en = isEn();
  const shareUrl = en ? `${DEFAULT_PUBLIC_URL}/en/` : `${DEFAULT_PUBLIC_URL}/`;
  const msg = en
    ? `Certified as 【${info.rankName}】 (${info.points} pt) in the HUMAN TOYBOX Solo H-1 Grand Prix!\nTurn any photo or PNG into a physics fighter in 2s!`
    : `『HUMAN TOYBOX』1人用H-1グランプリ段位認定で【${info.rankName}】（${info.points}pt）に到達！\n写真・立ち絵が2秒で暴れる無料バカゲー！`;
  return buildXShareUrl(msg, shareUrl, en ? 'en' : 'ja');
}
