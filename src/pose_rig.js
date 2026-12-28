/**
 * MediaPipe PoseLandmarker による1枚写真からのリアルタイム2D関節ポーズ自動変形エンジン
 *
 * - 既存の `@mediapipe/tasks-vision` を利用し、完全クライアント完結・0円・プライバシー保護のまま
 *   1枚の実写切り抜き写真から33関節（肩・肘・手首・腰・膝・足首）を検出。
 * - 各部位（胴体＋頭／右腕／左腕／右脚／左脚）を滑らかソフトウェイトで自動分離し、
 *   「殴る」「蹴る」「ガード」「必殺」などのポーズへ60fpsリアルタイム変形する！
 * - カスタム技ポーズ写真（fighter.actionImgs.punch / kick / guard）が登録済みの枠は、
 *   ユーザー本人の実写技ポーズ写真を優先表示するハイブリッド設計。
 */

import { getFighterDrawable, getFighterActionDrawable } from './cutout.js';

const RIG_SIZE = 256;
const rigCache = new WeakMap();
const rigPending = new WeakSet();

let mpVisionCache = null;
let mpPoseLandmarker = null;
let mpPoseInitPromise = null;
let mpPoseInitFailed = false;

async function getPoseLandmarkerAI() {
  if (mpPoseLandmarker) return mpPoseLandmarker;
  if (mpPoseInitFailed) return null;
  if (mpPoseInitPromise) return mpPoseInitPromise;
  mpPoseInitPromise = (async () => {
    try {
      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
      if (!mpVisionCache) {
        mpVisionCache = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
        );
      }
      const modelUrl =
        'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
      for (const delegate of ['GPU', 'CPU']) {
        try {
          mpPoseLandmarker = await PoseLandmarker.createFromOptions(mpVisionCache, {
            baseOptions: { modelAssetPath: modelUrl, delegate },
            runningMode: 'IMAGE',
            numPoses: 1,
            minPoseDetectionConfidence: 0.35,
            minPosePresenceConfidence: 0.35
          });
          return mpPoseLandmarker;
        } catch (_) {
          mpPoseLandmarker = null;
        }
      }
    } catch (_) {}
    mpPoseInitFailed = true;
    return null;
  })();
  try {
    return await mpPoseInitPromise;
  } finally {
    if (!mpPoseLandmarker) mpPoseInitPromise = null;
  }
}

function distToSegmentSq(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-4) return wx * wx + wy * wy;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const cx = ax + t * vx;
  const cy = ay + t * vy;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/**
 * 検出された33関節から、切り抜き画像を5つの可動パーツ（胴頭・左腕・右腕・左脚・右脚）へソフト分割する。
 * 関節付近はフェザー合成でつなぎ目が裂けにくい！
 */
function buildArticulatedRigFromLandmarks(drawable, lm) {
  const S = RIG_SIZE;
  const pt = (idx) => {
    const rawX = lm[idx]?.x;
    const rawY = lm[idx]?.y;
    const rawV = lm[idx]?.visibility;
    return {
      x: (Number.isFinite(rawX) ? Math.max(-0.1, Math.min(1.1, rawX)) : 0.5) * S,
      y: (Number.isFinite(rawY) ? Math.max(-0.1, Math.min(1.1, rawY)) : 0.5) * S,
      v: Number.isFinite(rawV) ? rawV : 0.5
    };
  };

  const nose = pt(0);
  const lSh = pt(11), rSh = pt(12);
  const lEl = pt(13), rEl = pt(14);
  const lWr = pt(15), rWr = pt(16);
  const lHp = pt(23), rHp = pt(24);
  const lKn = pt(25), rKn = pt(26);
  const lAn = pt(27), rAn = pt(28);

  // 最低限「両肩と両腰」が妥当な有限位置に取れているかバリデーション
  const shSpan = Math.hypot(lSh.x - rSh.x, lSh.y - rSh.y);
  const torsoLen = Math.hypot((lSh.x + rSh.x) * 0.5 - (lHp.x + rHp.x) * 0.5, (lSh.y + rSh.y) * 0.5 - (lHp.y + rHp.y) * 0.5);
  if (!Number.isFinite(shSpan) || !Number.isFinite(torsoLen) || shSpan < 10 || torsoLen < 16) return null;

  const srcCv = document.createElement('canvas');
  srcCv.width = S;
  srcCv.height = S;
  const sctx = srcCv.getContext('2d', { willReadFrequently: true });
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  sctx.drawImage(drawable, 0, 0, S, S);
  const srcImg = sctx.getImageData(0, 0, S, S);
  const sd = srcImg.data;
  srcCv.width = 0;
  srcCv.height = 0;

  const makePartCanvas = () => {
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = S;
    const ctx = cv.getContext('2d');
    return { cv, ctx, img: ctx.createImageData(S, S) };
  };

  const parts = {
    torso: makePartCanvas(),
    lArm: makePartCanvas(),
    rArm: makePartCanvas(),
    lLeg: makePartCanvas(),
    rLeg: makePartCanvas()
  };

  const midShX = (lSh.x + rSh.x) * 0.5;
  const midShY = (lSh.y + rSh.y) * 0.5;
  const midHpX = (lHp.x + rHp.x) * 0.5;
  const midHpY = (lHp.y + rHp.y) * 0.5;
  // 手先・足先までカバーするよう末端を少し延長したボーン線分
  const extendPt = (a, b, mul = 1.28) => ({ x: a.x + (b.x - a.x) * mul, y: a.y + (b.y - a.y) * mul });
  const lHand = extendPt(lEl, lWr, 1.35);
  const rHand = extendPt(rEl, rWr, 1.35);
  const lFoot = extendPt(lKn, lAn, 1.26);
  const rFoot = extendPt(rKn, rAn, 1.26);

  const lArmStart = { x: lSh.x + (lEl.x - lSh.x) * 0.14, y: lSh.y + (lEl.y - lSh.y) * 0.14 };
  const rArmStart = { x: rSh.x + (rEl.x - rSh.x) * 0.14, y: rSh.y + (rEl.y - rSh.y) * 0.14 };
  const lLegStart = { x: lHp.x + (lKn.x - lHp.x) * 0.10, y: lHp.y + (lKn.y - lHp.y) * 0.10 };
  const rLegStart = { x: rHp.x + (rKn.x - rHp.x) * 0.10, y: rHp.y + (rKn.y - rHp.y) * 0.10 };

  const td = parts.torso.img.data;
  const lad = parts.lArm.img.data;
  const rad = parts.rArm.img.data;
  const lld = parts.lLeg.img.data;
  const rld = parts.rLeg.img.data;

  // 各ピクセルを最も近いボーンへ割り当て（関節境界はオーバーラップを持たせて隙間ゼロに！）
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const p4 = (y * S + x) * 4;
      const a = sd[p4 + 3];
      if (a < 18) continue;

      const dHead = distToSegmentSq(x, y, nose.x, Math.max(4, nose.y - shSpan * 0.42), midShX, midShY);
      const dSpine = distToSegmentSq(x, y, midShX, midShY, midHpX, midHpY);
      const dTorso = Math.min(dHead, dSpine) * 0.88;

      const dLArm = Math.min(
        distToSegmentSq(x, y, lArmStart.x, lArmStart.y, lEl.x, lEl.y),
        distToSegmentSq(x, y, lEl.x, lEl.y, lHand.x, lHand.y)
      );
      const dRArm = Math.min(
        distToSegmentSq(x, y, rArmStart.x, rArmStart.y, rEl.x, rEl.y),
        distToSegmentSq(x, y, rEl.x, rEl.y, rHand.x, rHand.y)
      );
      const dLLeg = Math.min(
        distToSegmentSq(x, y, lLegStart.x, lLegStart.y, lKn.x, lKn.y),
        distToSegmentSq(x, y, lKn.x, lKn.y, lFoot.x, lFoot.y)
      );
      const dRLeg = Math.min(
        distToSegmentSq(x, y, rLegStart.x, rLegStart.y, rKn.x, rKn.y),
        distToSegmentSq(x, y, rKn.x, rKn.y, rFoot.x, rFoot.y)
      );

      let minD = dTorso;
      let owner = 0; // 0=torso, 1=lArm, 2=rArm, 3=lLeg, 4=rLeg
      if (dLArm < minD) { minD = dLArm; owner = 1; }
      if (dRArm < minD) { minD = dRArm; owner = 2; }
      if (dLLeg < minD) { minD = dLLeg; owner = 3; }
      if (dRLeg < minD) { minD = dRLeg; owner = 4; }

      const dst = owner === 0 ? td : (owner === 1 ? lad : (owner === 2 ? rad : (owner === 3 ? lld : rld)));
      dst[p4] = sd[p4];
      dst[p4 + 1] = sd[p4 + 1];
      dst[p4 + 2] = sd[p4 + 2];
      dst[p4 + 3] = a;

      // 関節根元（肩・腰まわり）は胴体側にも薄く残して回転時の白い隙間を防止！
      if (owner !== 0 && dTorso < minD * 1.65) {
        td[p4] = sd[p4];
        td[p4 + 1] = sd[p4 + 1];
        td[p4 + 2] = sd[p4 + 2];
        td[p4 + 3] = Math.round(a * 0.85);
      }
    }
  }

  Object.values(parts).forEach((p) => p.ctx.putImageData(p.img, 0, 0));

  // 画像内での左右（画像右側の腕＝前腕、左側の腕＝後腕として扱う）
  const frontArmKey = lSh.x >= rSh.x ? 'lArm' : 'rArm';
  const backArmKey = frontArmKey === 'lArm' ? 'rArm' : 'lArm';
  const frontLegKey = lHp.x >= rHp.x ? 'lLeg' : 'rLeg';
  const backLegKey = frontLegKey === 'lLeg' ? 'rLeg' : 'lLeg';

  // 各腕・脚の初期角度（水平右向き=0rad基準）を記憶しておき、任意のポーズ角へ正確に回せるようにする！
  const angleOf = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const pivots = {
    torso: { x: midHpX / S, y: midHpY / S },
    lArm: { x: lSh.x / S, y: lSh.y / S, baseAng: angleOf(lSh, lWr) },
    rArm: { x: rSh.x / S, y: rSh.y / S, baseAng: angleOf(rSh, rWr) },
    lLeg: { x: lHp.x / S, y: lHp.y / S, baseAng: angleOf(lHp, lAn) },
    rLeg: { x: rHp.x / S, y: rHp.y / S, baseAng: angleOf(rHp, rAn) }
  };

  return {
    size: S,
    canvases: {
      torso: parts.torso.cv,
      lArm: parts.lArm.cv,
      rArm: parts.rArm.cv,
      lLeg: parts.lLeg.cv,
      rLeg: parts.rLeg.cv
    },
    pivots,
    frontArmKey,
    backArmKey,
    frontLegKey,
    backLegKey
  };
}

/**
 * キャラの2D骨格リグをバックグラウンドで非同期生成してキャッシュする（同一キャラは2回目以降0ms）
 */
export async function ensureFighterPoseRig(fighter) {
  if (!fighter || fighter.isSilhouetteMasked) return null;
  if (rigCache.has(fighter)) return rigCache.get(fighter);
  if (rigPending.has(fighter)) return null;
  const drawable = getFighterDrawable(fighter, false);
  if (!drawable) return null;
  const sw = drawable.naturalWidth || drawable.width || 0;
  if (sw < 32) return null;

  rigPending.add(fighter);
  try {
    const landmarker = await getPoseLandmarkerAI();
    if (!landmarker) {
      rigCache.set(fighter, null);
      return null;
    }
    const probe = document.createElement('canvas');
    probe.width = 384;
    probe.height = 384;
    const pctx = probe.getContext('2d');
    pctx.fillStyle = '#f2f4f8';
    pctx.fillRect(0, 0, 384, 384);
    pctx.drawImage(drawable, 0, 0, 384, 384);
    const res = landmarker.detect(probe);
    probe.width = 0;
    probe.height = 0;

    const lm = res?.landmarks?.[0];
    if (!lm || lm.length < 29) {
      rigCache.set(fighter, null);
      return null;
    }
    const rig = buildArticulatedRigFromLandmarks(drawable, lm);
    rigCache.set(fighter, rig);
    return rig;
  } catch (_) {
    rigCache.set(fighter, null);
    return null;
  } finally {
    rigPending.delete(fighter);
  }
}

export function getCachedFighterPoseRig(fighter) {
  return fighter ? (rigCache.get(fighter) || null) : null;
}

function clampDeltaAngle(target, base, maxDelta = 1.65) {
  if (!Number.isFinite(target) || !Number.isFinite(base)) return 0;
  let d = target - base;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.max(-maxDelta, Math.min(maxDelta, d));
}

/**
 * GAME 03「ぼこすかタイマンバトル」専用：ハイブリッドポーズ描画
 * 1) ユーザーがその技のカスタムポーズ写真を登録していれば最優先で実写切替！
 * 2) 未登録かつMediaPipe骨格リグ準備完了なら、1枚写真から腕・脚をリアルタイム関節変形！
 * 3) 非人型・未検出時は全体チルト＆ぷよ伸縮へ安全フォールバック！
 */
export function drawHybridActionFighter(ctx, fighter, opts = {}) {
  const {
    drawSize = 152,
    facing = 1,          // 1 = 右向き, -1 = 左向き
    pose = 'idle',       // 'idle' | 'windup_punch' | 'punch' | 'windup_kick' | 'kick' | 'guard' | 'hurt' | 'sp_windup' | 'sp'
    poseProgress = 0,    // 0..1
    isHurt = false,
    timeSec = 0
  } = opts;

  // v14.5: カスタム技ポーズ6枠（弱攻撃・強攻撃・ガード・弱タメ・強タメ・SP必殺）を1対1マッピング！
  const customActionKey =
    (pose === 'punch' || pose === 'windup_punch') ? 'punch' :
    (pose === 'kick' || pose === 'windup_kick') ? 'kick' :
    pose === 'guard' ? 'guard' :
    (pose === 'upper' || pose === 'windup_upper' || pose === 'charge_upper') ? 'upper' :
    (pose === 'throw' || pose === 'windup_throw' || pose === 'charge_throw') ? 'throw' :
    (pose === 'sp' || pose === 'sp_windup') ? 'sp' : null;

  const customSprite = (!isHurt && !fighter?.isSilhouetteMasked && customActionKey) ? getFighterActionDrawable(fighter, customActionKey) : null;
  const baseSprite = getFighterDrawable(fighter, isHurt);
  const rig = (!isHurt && !customSprite && !fighter?.isSilhouetteMasked) ? getCachedFighterPoseRig(fighter) : null;

  ctx.save();
  ctx.scale(facing, 1);

  const breathe = Math.sin(timeSec * 5.2) * 0.025;
  const half = drawSize * 0.5;

  // --- ケース1: ユーザー登録のカスタム技ポーズ写真がある場合（そのまま豪快に差し替え！） ---
  if (customSprite) {
    let tilt = 0;
    let sx = 1;
    let sy = 1;
    let ox = 0;
    let oy = 0;
    if (pose === 'windup_punch' || pose === 'sp_windup') {
      tilt = -0.14 * poseProgress; ox = -10 * poseProgress; sx = 0.94; sy = 1.05;
    } else if (pose === 'charge_upper' || pose === 'windup_upper') {
      tilt = -0.18; ox = -8; oy = 14; sx = 1.08; sy = 0.88;
    } else if (pose === 'upper') {
      tilt = 0.16; ox = 14; oy = -18; sx = 0.92; sy = 1.14;
    } else if (pose === 'charge_throw' || pose === 'windup_throw') {
      tilt = 0.10; ox = -10; oy = 8; sx = 1.06; sy = 0.92;
    } else if (pose === 'throw') {
      tilt = 0.22; ox = 20; oy = -6; sx = 1.12; sy = 0.94;
    } else if (pose === 'punch' || pose === 'sp') {
      tilt = 0.14; ox = 18; sx = 1.12; sy = 0.92;
    } else if (pose === 'windup_kick') {
      tilt = -0.22 * poseProgress; oy = -8 * poseProgress;
    } else if (pose === 'kick') {
      tilt = -0.18; ox = 22; oy = -14; sx = 1.12; sy = 0.94;
    } else if (pose === 'guard') {
      tilt = -0.06; sx = 1.06; sy = 0.94; oy = 4;
    }
    ctx.translate(ox, oy);
    ctx.rotate(tilt);
    ctx.scale(sx, sy);
    ctx.drawImage(customSprite, -half, -half, drawSize, drawSize);
    ctx.restore();
    return { usedCustomPhoto: true, usedRig: false };
  }

  // --- ケース2: MediaPipe 33関節リグによる1枚写真のリアルタイムポーズ自動変形！ ---
  if (rig) {
    const pv = rig.pivots;
    const fArm = rig.frontArmKey;
    const bArm = rig.backArmKey;
    const fLeg = rig.frontLegKey;
    const bLeg = rig.backLegKey;

    let bodyTilt = Math.sin(timeSec * 4.5) * 0.03;
    let bodyOx = 0;
    let bodyOy = Math.abs(Math.sin(timeSec * 4.5)) * -3;
    let fArmDelta = Math.sin(timeSec * 5.2) * 0.10;
    let bArmDelta = -Math.sin(timeSec * 5.2) * 0.08;
    let fLegDelta = 0;
    let bLegDelta = 0;
    let fArmStretch = 1.0;
    let fLegStretch = 1.0;

    if (pose === 'windup_punch' || pose === 'sp_windup') {
      const k = Math.min(1, poseProgress);
      bodyTilt = -0.18 * k;
      bodyOx = -14 * k;
      fArmDelta = clampDeltaAngle(-2.35, pv[fArm].baseAng, 1.9) * k;
      bArmDelta = clampDeltaAngle(-0.6, pv[bArm].baseAng, 1.2) * k;
    } else if (pose === 'charge_upper' || pose === 'windup_upper') {
      const k = pose === 'charge_upper' ? 1 : Math.min(1, poseProgress);
      bodyTilt = -0.16 * k;
      bodyOx = -10 * k;
      bodyOy = 16 * k;
      fArmDelta = clampDeltaAngle(1.35, pv[fArm].baseAng, 1.8) * k;
      bArmDelta = clampDeltaAngle(2.2, pv[bArm].baseAng, 1.4) * k;
    } else if (pose === 'upper') {
      const snap = Math.sin(Math.min(1, poseProgress) * Math.PI);
      bodyTilt = 0.14 * (0.4 + 0.6 * snap);
      bodyOx = 16 * (0.4 + 0.6 * snap);
      bodyOy = -20 * (0.4 + 0.6 * snap);
      // 真上やや前方（-1.25rad）へ拳を突き上げる昇龍アッパー！
      fArmDelta = clampDeltaAngle(-1.25, pv[fArm].baseAng, 2.2);
      fArmStretch = 1.24;
      bArmDelta = clampDeltaAngle(1.9, pv[bArm].baseAng, 1.4);
      fLegDelta = clampDeltaAngle(1.1, pv[fLeg].baseAng, 0.7);
      bLegDelta = clampDeltaAngle(2.15, pv[bLeg].baseAng, 0.7);
    } else if (pose === 'charge_throw' || pose === 'windup_throw') {
      const k = pose === 'charge_throw' ? 1 : Math.min(1, poseProgress);
      bodyTilt = 0.08 * k;
      bodyOx = -10 * k;
      bodyOy = 10 * k;
      fArmDelta = clampDeltaAngle(-0.35, pv[fArm].baseAng, 1.6) * k;
      bArmDelta = clampDeltaAngle(0.35, pv[bArm].baseAng, 1.6) * k;
    } else if (pose === 'throw') {
      const snap = Math.sin(Math.min(1, poseProgress) * Math.PI);
      bodyTilt = 0.24 * (0.4 + 0.6 * snap);
      bodyOx = 22 * (0.4 + 0.6 * snap);
      fArmDelta = clampDeltaAngle(-0.18, pv[fArm].baseAng, 2.0);
      bArmDelta = clampDeltaAngle(0.22, pv[bArm].baseAng, 2.0);
      fArmStretch = 1.16;
    } else if (pose === 'punch' || pose === 'sp') {
      const snap = Math.sin(Math.min(1, poseProgress) * Math.PI);
      bodyTilt = 0.18 * (0.4 + 0.6 * snap);
      bodyOx = 22 * (0.35 + 0.65 * snap);
      fArmDelta = clampDeltaAngle(-0.08, pv[fArm].baseAng, 2.0);
      fArmStretch = pose === 'sp' ? 1.28 : 1.16;
      bArmDelta = clampDeltaAngle(2.4, pv[bArm].baseAng, 1.4);
      fLegDelta = clampDeltaAngle(1.18, pv[fLeg].baseAng, 0.55);
      bLegDelta = clampDeltaAngle(2.05, pv[bLeg].baseAng, 0.55);
    } else if (pose === 'windup_kick') {
      const k = Math.min(1, poseProgress);
      bodyTilt = -0.26 * k;
      bodyOy = -10 * k;
      fLegDelta = clampDeltaAngle(0.75, pv[fLeg].baseAng, 1.4) * k;
      fArmDelta = clampDeltaAngle(-0.9, pv[fArm].baseAng, 1.2) * k;
    } else if (pose === 'kick') {
      const snap = Math.sin(Math.min(1, poseProgress) * Math.PI);
      bodyTilt = -0.34 * (0.5 + 0.5 * snap);
      bodyOx = 24 * (0.4 + 0.6 * snap);
      bodyOy = -16 * snap;
      fLegDelta = clampDeltaAngle(-0.22, pv[fLeg].baseAng, 1.95);
      fLegStretch = 1.18;
      bLegDelta = clampDeltaAngle(2.15, pv[bLeg].baseAng, 0.8);
      fArmDelta = clampDeltaAngle(-2.2, pv[fArm].baseAng, 1.3);
      bArmDelta = clampDeltaAngle(0.5, pv[bArm].baseAng, 1.1);
    } else if (pose === 'guard') {
      bodyTilt = -0.10;
      bodyOx = -6;
      bodyOy = 5;
      fArmDelta = clampDeltaAngle(-0.62, pv[fArm].baseAng, 1.85);
      bArmDelta = clampDeltaAngle(-0.45, pv[bArm].baseAng, 1.85);
      fLegDelta = clampDeltaAngle(1.25, pv[fLeg].baseAng, 0.45);
      bLegDelta = clampDeltaAngle(1.92, pv[bLeg].baseAng, 0.45);
    }

    const drawPart = (partKey, deltaAng, stretch = 1.0) => {
      const cv = rig.canvases[partKey];
      const p = pv[partKey];
      if (!cv || !p) return;
      const px = -half + p.x * drawSize;
      const py = -half + p.y * drawSize;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(deltaAng);
      // ボーン固有の向き（baseAng）に沿って正しく長手方向へ伸ばす（横太り歪みを防止！）
      if (stretch !== 1.0 && Number.isFinite(p.baseAng)) {
        ctx.rotate(p.baseAng);
        ctx.scale(stretch, 1.0);
        ctx.rotate(-p.baseAng);
      }
      ctx.translate(-px, -py);
      ctx.drawImage(cv, -half, -half, drawSize, drawSize);
      ctx.restore();
    };

    ctx.translate(bodyOx, bodyOy);
    ctx.rotate(bodyTilt);
    ctx.scale(1 + breathe, 1 - breathe);

    // 背面パーツ → 胴頭 → 前面パーツの順に描画して立体感を出す
    drawPart(bLeg, bLegDelta, 1.0);
    drawPart(bArm, bArmDelta, 1.0);
    ctx.drawImage(rig.canvases.torso, -half, -half, drawSize, drawSize);
    drawPart(fLeg, fLegDelta, fLegStretch);
    drawPart(fArm, fArmDelta, fArmStretch);

    ctx.restore();
    return { usedCustomPhoto: false, usedRig: true };
  }

  // --- ケース3: ダメージ中・非人型キャラ・リグ解析前のフォールバック（ダイナミック全身演出） ---
  if (baseSprite) {
    let tilt = Math.sin(timeSec * 4.5) * 0.03;
    let ox = 0;
    let oy = Math.abs(Math.sin(timeSec * 4.5)) * -3;
    let sx = 1 + breathe;
    let sy = 1 - breathe;
    if (isHurt || pose === 'hurt') {
      tilt = -0.35; ox = -14; sx = 0.90; sy = 1.10;
    } else if (pose === 'windup_punch' || pose === 'sp_windup') {
      tilt = -0.22 * poseProgress; ox = -14 * poseProgress; sx = 0.92; sy = 1.08;
    } else if (pose === 'charge_upper' || pose === 'windup_upper') {
      tilt = -0.18; ox = -10; oy = 14; sx = 1.10; sy = 0.86;
    } else if (pose === 'upper') {
      tilt = 0.16; ox = 16; oy = -18; sx = 0.92; sy = 1.16;
    } else if (pose === 'charge_throw' || pose === 'windup_throw') {
      tilt = 0.10; ox = -10; oy = 8; sx = 1.08; sy = 0.90;
    } else if (pose === 'throw') {
      tilt = 0.24; ox = 22; oy = -6; sx = 1.14; sy = 0.92;
    } else if (pose === 'punch' || pose === 'sp') {
      tilt = 0.24; ox = 22; sx = 1.14; sy = 0.90;
    } else if (pose === 'windup_kick') {
      tilt = -0.28 * poseProgress; oy = -10 * poseProgress;
    } else if (pose === 'kick') {
      tilt = -0.36; ox = 24; oy = -16; sx = 1.14; sy = 0.92;
    } else if (pose === 'guard') {
      tilt = -0.10; sx = 1.08; sy = 0.92; oy = 5;
    }
    ctx.translate(ox, oy);
    ctx.rotate(tilt);
    ctx.scale(sx, sy);
    ctx.drawImage(baseSprite, -half, -half, drawSize, drawSize);
  }
  ctx.restore();
  return { usedCustomPhoto: false, usedRig: false };
}
