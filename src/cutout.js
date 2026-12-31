let _visionModulePromise = null;
async function loadVisionTasks() {
  if (!_visionModulePromise) {
    _visionModulePromise = import('@mediapipe/tasks-vision');
  }
  return await _visionModulePromise;
}

export const WORK_SIZE = 1024;
export const STICKER_SIZE = 768;

export const DEFAULT_BORDER_OPTS = {
  whiteWidth: 2.5,      // ポーズ輪郭を損なわない極薄白フチ（768px基準）
  outlineMode: 'thin'   // 'none' | 'thin' | 'bold'
};
export const BORDER_STYLE_VERSION = 2;
export const STARTER_PHOTO_VERSION = 7;

export const QUIP_ICON_OPTIONS = ['💢', '🔥', '😱', '😎', '👑', '💀', '🤣', '⚡'];

export const PRO_WRESTLING_PRESETS = {
  heel: {
    id: 'heel',
    label: '🔥 悪役ヒール',
    attack: '邪魔ァ！！',
    hit: 'チッ…効かねぇ！',
    fall: '覚えてろよ…！',
    icon: '💢'
  },
  comedian: {
    id: 'comedian',
    label: '🤣 芸人リアクション',
    attack: 'どけオラァ！',
    hit: '顔だけはやめて！',
    fall: '押すなよ！？絶対！',
    icon: '😱'
  },
  king: {
    id: 'king',
    label: '👑 王者ドヤ系',
    attack: 'そこをどけェ！',
    hit: 'いいパンチだな！',
    fall: 'まさかこの俺が…！',
    icon: '👑'
  },
  listener: {
    id: 'listener',
    label: '📺 配信リスナー刺客',
    attack: '配信枠もらうぜ！',
    hit: 'ちょ待て待て！',
    fall: 'スパチャ代返せー！',
    icon: '🔥'
  }
};

const RANDOM_ATTACK_QUIPS = [
  '邪魔ァ！！', 'どけオラァ！', 'そこをどけェ！', '配信枠もらうぜ！',
  '吹っ飛べェ！', '主役交代だ！', 'おらおらァ！', '当たり判定の暴力！'
];
const RANDOM_HIT_QUIPS = [
  '痛ってぇ！？', '顔だけはやめて！', 'ちょ待て待て！', 'チッ…効かねぇ！',
  'あばばばっ！', '反則だろ今の！', 'ぐわぁぁっ！', '聞いてないぞ！'
];
const RANDOM_FALL_QUIPS = [
  '覚えてろよ…！', '押すなよ！？絶対！', 'なんで俺だけー！', 'スパチャ代返せー！',
  'まさかこの俺が…！', 'お母さーーん！', '重力バグってる！', 'また来るからな！'
];

export function sanitizeFighterQuips(raw, seedIdx = 0) {
  const presets = [
    PRO_WRESTLING_PRESETS.heel,
    PRO_WRESTLING_PRESETS.comedian,
    PRO_WRESTLING_PRESETS.king,
    PRO_WRESTLING_PRESETS.listener
  ];
  const fb = presets[Math.abs(seedIdx) % presets.length];
  if (!raw || typeof raw !== 'object') {
    return { attack: fb.attack, hit: fb.hit, fall: fb.fall, icon: fb.icon };
  }
  const cleanLine = (val, defVal) => {
    const s = String(val ?? '').trim().slice(0, 12);
    return s || defVal;
  };
  const icon = QUIP_ICON_OPTIONS.includes(raw.icon) ? raw.icon : fb.icon;
  return {
    attack: cleanLine(raw.attack, fb.attack),
    hit: cleanLine(raw.hit, fb.hit),
    fall: cleanLine(raw.fall, fb.fall),
    icon
  };
}

export function rollRandomFighterQuips() {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  return {
    attack: pick(RANDOM_ATTACK_QUIPS),
    hit: pick(RANDOM_HIT_QUIPS),
    fall: pick(RANDOM_FALL_QUIPS),
    icon: pick(QUIP_ICON_OPTIONS)
  };
}

let mpSegmenter = null;
let mpMulticlassSegmenter = null;
let modnetCache = null;
let mpFaceDetector = null;
let mpPoseLandmarker = null;
let mpFaceLandmarker = null;

export function loadSavedStylePrefs() {
  return { ...DEFAULT_BORDER_OPTS };
}

export function saveStylePrefs(prefs) {
  try {
    localStorage.setItem('nb_style_prefs_v22', JSON.stringify(prefs));
  } catch (_) {}
}

async function getVisionFileset() {
  const { FilesetResolver } = await loadVisionTasks();
  return await FilesetResolver.forVisionTasks(
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
  );
}

async function getHumanSegmenter() {
  if (mpSegmenter) return mpSegmenter;
  const [{ ImageSegmenter }, vision] = await Promise.all([loadVisionTasks(), getVisionFileset()]);
  mpSegmenter = await ImageSegmenter.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
      delegate: 'GPU'
    },
    runningMode: 'IMAGE',
    outputCategoryMask: false,
    outputConfidenceMasks: true
  });
  return mpSegmenter;
}

async function getMulticlassHumanSegmenter() {
  if (mpMulticlassSegmenter) return mpMulticlassSegmenter;
  const [{ ImageSegmenter }, vision] = await Promise.all([loadVisionTasks(), getVisionFileset()]);
  mpMulticlassSegmenter = await ImageSegmenter.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
      delegate: 'GPU'
    },
    runningMode: 'IMAGE',
    outputCategoryMask: false,
    outputConfidenceMasks: true
  });
  return mpMulticlassSegmenter;
}

export async function getFaceDetectorAI() {
  if (mpFaceDetector) return mpFaceDetector;
  const [{ FaceDetector }, vision] = await Promise.all([loadVisionTasks(), getVisionFileset()]);
  const modelUrl =
    'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
  // GPU初期化が失敗・コンテキスト枯渇する端末（一部スマホ／WebGL併用時）は自動でCPUへフォールバック！
  for (const delegate of ['GPU', 'CPU']) {
    try {
      mpFaceDetector = await FaceDetector.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.25
      });
      return mpFaceDetector;
    } catch (err) {
      console.warn(`[FaceDetector] ${delegate} init failed:`, err);
      mpFaceDetector = null;
    }
  }
  throw new Error('FaceDetector unavailable');
}

export async function getPoseLandmarkerAI() {
  if (mpPoseLandmarker) return mpPoseLandmarker;
  const [{ PoseLandmarker }, vision] = await Promise.all([loadVisionTasks(), getVisionFileset()]);
  if (!PoseLandmarker) throw new Error('PoseLandmarker export unavailable');
  const modelUrl =
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
  for (const delegate of ['GPU', 'CPU']) {
    try {
      mpPoseLandmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'IMAGE',
        numPoses: 1,
        minPoseDetectionConfidence: 0.30,
        minPosePresenceConfidence: 0.30
      });
      return mpPoseLandmarker;
    } catch (err) {
      console.warn(`[PoseLandmarker] ${delegate} init failed:`, err);
      mpPoseLandmarker = null;
    }
  }
  throw new Error('PoseLandmarker unavailable');
}

export async function getFaceLandmarkerAI() {
  if (mpFaceLandmarker) return mpFaceLandmarker;
  const [{ FaceLandmarker }, vision] = await Promise.all([loadVisionTasks(), getVisionFileset()]);
  if (!FaceLandmarker) throw new Error('FaceLandmarker export unavailable');
  const modelUrl =
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  for (const delegate of ['GPU', 'CPU']) {
    try {
      mpFaceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'IMAGE',
        numFaces: 1,
        minFaceDetectionConfidence: 0.30,
        minFacePresenceConfidence: 0.30,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false
      });
      return mpFaceLandmarker;
    } catch (err) {
      console.warn(`[FaceLandmarker] ${delegate} init failed:`, err);
      mpFaceLandmarker = null;
    }
  }
  throw new Error('FaceLandmarker unavailable');
}

export async function loadPhotoToHighResCanvas(file) {
  const bitmap = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = WORK_SIZE;
  c.height = WORK_SIZE;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const pad = WORK_SIZE * 0.88;
  const scale = Math.min(pad / bitmap.width, pad / bitmap.height);
  const dw = Math.max(16, Math.round(bitmap.width * scale));
  const dh = Math.max(16, Math.round(bitmap.height * scale));
  const dx0 = Math.round((WORK_SIZE - dw) / 2);
  const dy0 = Math.round((WORK_SIZE - dh) / 2);
  ctx.drawImage(bitmap, dx0, dy0, dw, dh);
  try { bitmap.close?.(); } catch (_) {}

  // Inspect the uploaded bitmap region itself (excluding outer 6% padding) for pre-cut transparency & solid chroma key!
  const imgData = ctx.getImageData(dx0, dy0, dw, dh).data;
  let transCount = 0;
  let opaqueCount = 0;
  const stepX = Math.max(1, Math.floor(dw / 48));
  const stepY = Math.max(1, Math.floor(dh / 48));
  for (let y = 2; y < dh - 2; y += stepY) {
    for (let x = 2; x < dw - 2; x += stepX) {
      const a = imgData[(y * dw + x) * 4 + 3];
      if (a < 45) transCount++;
      else if (a > 210) opaqueCount++;
    }
  }
  const totalSamples = Math.max(1, transCount + opaqueCount);
  const cornerCoords = [
    [Math.min(6, dw - 1), Math.min(6, dh - 1)],
    [Math.max(0, dw - 7), Math.min(6, dh - 1)],
    [Math.min(6, dw - 1), Math.max(0, dh - 7)],
    [Math.max(0, dw - 7), Math.max(0, dh - 7)]
  ];
  let transparentCorners = 0;
  const cornerRGBs = [];
  for (const [cx, cy] of cornerCoords) {
    const p = (cy * dw + cx) * 4;
    if (imgData[p + 3] < 50) transparentCorners++;
    cornerRGBs.push([imgData[p], imgData[p + 1], imgData[p + 2], imgData[p + 3]]);
  }

  // Pre-transparent VTuber PNG / illustration if >=2 inner corners are transparent and >=10% of inner area is transparent (while having real opaque content)
  c._contentBounds = { x: dx0, y: dy0, w: dw, h: dh };
  c._isPreTransparent = (transparentCorners >= 2 && (transCount / totalSamples) >= 0.08 && opaqueCount >= 12);
  c._cornerRGBs = cornerRGBs;
  return c;
}

/**
 * VTuber・配信スクショ向け：グリーンバック（GB）／ブルーバック（BB）／単色背景のクロマキー一発透過＋緑かぶり（スピル）除去！
 */
export function applyChromaKeyCutout(originalCanvas, mode = 'auto', tolerance = 48) {
  const out = document.createElement('canvas');
  out.width = WORK_SIZE;
  out.height = WORK_SIZE;
  const octx = out.getContext('2d');
  octx.drawImage(originalCanvas, 0, 0);

  const bounds = originalCanvas._contentBounds || { x: 62, y: 62, w: WORK_SIZE - 124, h: WORK_SIZE - 124 };
  const img = octx.getImageData(0, 0, WORK_SIZE, WORK_SIZE);
  const d = img.data;

  // Determine key color (kr, kg, kb)
  let kr = 0, kg = 255, kb = 0;
  if (mode === 'green') {
    kr = 20; kg = 235; kb = 35;
  } else if (mode === 'blue') {
    kr = 20; kg = 50; kb = 235;
  } else if (mode === 'white') {
    kr = 248; kg = 248; kb = 248;
  } else {
    // 'auto': average opaque corners inside _contentBounds
    const corners = originalCanvas._cornerRGBs || [];
    const valid = corners.filter((c) => c[3] > 120);
    if (valid.length > 0) {
      kr = Math.round(valid.reduce((s, c) => s + c[0], 0) / valid.length);
      kg = Math.round(valid.reduce((s, c) => s + c[1], 0) / valid.length);
      kb = Math.round(valid.reduce((s, c) => s + c[2], 0) / valid.length);
    } else {
      const px = (bounds.y + 6) * WORK_SIZE * 4 + (bounds.x + 6) * 4;
      kr = d[px]; kg = d[px + 1]; kb = d[px + 2];
    }
  }

  const isGreenishKey = (kg > kr + 45 && kg > kb + 35);
  const tolLo = Math.max(10, tolerance * 1.45);
  const tolHi = tolLo + 38;

  for (let i = 0; i < WORK_SIZE * WORK_SIZE; i++) {
    const p = i * 4;
    const a = d[p + 3];
    if (a === 0) continue;
    const r = d[p], g = d[p + 1], b = d[p + 2];
    const dist = Math.hypot(r - kr, (g - kg) * 1.08, b - kb);

    if (dist <= tolLo) {
      d[p + 3] = 0;
    } else if (dist < tolHi) {
      const ratio = (dist - tolLo) / (tolHi - tolLo);
      d[p + 3] = Math.round(a * ratio * ratio);
      // Despill neon green halo on semi-transparent VTuber hair edges
      if (isGreenishKey && g > Math.max(r, b)) {
        d[p + 1] = Math.round((g * 0.35) + (Math.max(r, b) * 0.65));
      }
    } else if (isGreenishKey && dist < tolHi + 26 && g > Math.max(r, b) + 18) {
      d[p + 1] = Math.round((g * 0.6) + (Math.max(r, b) * 0.4));
    }
  }

  octx.putImageData(img, 0, 0);
  return out;
}

/**
 * 顔出しNG一般プレイヤー向け：AI顔検出（全身向けマルチスケール2パス）＋ 体幹中心ベースのシルエット頭部フォールバック
 */
function findOpaqueBBox(sourceCanvas, probe = 256) {
  const cv = document.createElement('canvas');
  cv.width = probe;
  cv.height = probe;
  const c = cv.getContext('2d');
  c.drawImage(sourceCanvas, 0, 0, probe, probe);
  const d = c.getImageData(0, 0, probe, probe).data;
  cv.width = 0; cv.height = 0;

  let minY = probe, maxY = -1, minX = probe, maxX = -1, cnt = 0;
  for (let y = 0; y < probe; y += 2) {
    for (let x = 0; x < probe; x += 2) {
      if (d[(y * probe + x) * 4 + 3] > 42) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        cnt++;
      }
    }
  }
  return { d, probe, minX, maxX, minY, maxY, cnt };
}

function isLikelySkinRgb(r, g, b) {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  return (
    r > 85 &&
    g > 35 &&
    b > 20 &&
    r > g &&
    r > b &&
    (maxC - minC) > 12 &&
    Math.abs(r - g) > 8 &&
    r < 252
  );
}

export function estimateHeadFromSilhouette(sourceCanvas) {
  const { d, probe, minX, maxX, minY, maxY, cnt } = findOpaqueBBox(sourceCanvas, 256);
  if (cnt < 20 || maxY <= minY) return { x: WORK_SIZE / 2, y: WORK_SIZE * 0.24, r: 78, detectedBy: 'default' };

  const bodyH = maxY - minY;
  const bodyW = Math.max(1, maxX - minX);
  const scale = WORK_SIZE / probe;

  // 1) 上部32%の横連続クラスターを走査し、横蹴り(POWER等)・バンザイ・傾きポーズでも
  //    手足に引っ張られず「最上部かつコンパクトで肌色密度の高い頭部の塊」を直接特定！
  const topBandEnd = Math.min(maxY, Math.round(minY + bodyH * 0.30));
  const rowRuns = [];
  for (let y = minY; y <= topBandEnd; y += 2) {
    let runStart = -1;
    for (let x = minX; x <= maxX + 1; x++) {
      const opaque = x <= maxX && d[(y * probe + x) * 4 + 3] > 50;
      if (opaque && runStart < 0) {
        runStart = x;
      } else if (!opaque && runStart >= 0) {
        const w = x - runStart;
        if (w >= 4) rowRuns.push({ y, x0: runStart, x1: x - 1, cx: (runStart + x - 1) * 0.5, w });
        runStart = -1;
      }
    }
  }

  // 横位置が近い連続ランを縦にグループ化（頭クラスター vs 挙げた左右の手クラスターを分離！）
  const clusters = [];
  const mergeGapX = Math.max(12, bodyH * 0.10);
  for (const run of rowRuns) {
    let bestC = null;
    let bestDist = Infinity;
    for (const cl of clusters) {
      if (run.y - cl.maxY > 10) continue;
      const dist = Math.abs(run.cx - cl.cx);
      const overlaps = run.x0 <= cl.maxX + 4 && run.x1 >= cl.minX - 4;
      if ((overlaps || dist < mergeGapX) && dist < bestDist) {
        bestDist = dist;
        bestC = cl;
      }
    }
    if (!bestC) {
      clusters.push({
        minX: run.x0, maxX: run.x1, minY: run.y, maxY: run.y,
        sumX: run.cx * run.w, sumY: run.y * run.w, weight: run.w, cx: run.cx
      });
    } else {
      bestC.minX = Math.min(bestC.minX, run.x0);
      bestC.maxX = Math.max(bestC.maxX, run.x1);
      bestC.maxY = Math.max(bestC.maxY, run.y);
      bestC.sumX += run.cx * run.w;
      bestC.sumY += run.y * run.w;
      bestC.weight += run.w;
      bestC.cx = bestC.sumX / bestC.weight;
    }
  }

  const headTargetH = Math.max(14, bodyH * 0.17);
  let bestHead = null;
  let bestScore = -1e9;

  for (const cl of clusters) {
    // 頭として妥当な上部窓（クラスター頂点から身長の18%まで）に絞って肌色率＆中心を計測
    const wY0 = cl.minY;
    const wY1 = Math.min(cl.maxY, Math.round(cl.minY + headTargetH));
    let oxSum = 0, oySum = 0, oCnt = 0;
    let sxSum = 0, sySum = 0, sCnt = 0;
    for (let y = wY0; y <= wY1; y += 2) {
      for (let x = cl.minX; x <= cl.maxX; x += 2) {
        const idx = (y * probe + x) * 4;
        if (d[idx + 3] <= 50) continue;
        oxSum += x;
        oySum += y;
        oCnt++;
        if (isLikelySkinRgb(d[idx], d[idx + 1], d[idx + 2])) {
          sxSum += x;
          sySum += y;
          sCnt++;
        }
      }
    }
    if (oCnt < 8) continue;
    const clW = Math.max(1, cl.maxX - cl.minX);
    const clH = Math.max(1, wY1 - wY0);
    const skinRatio = sCnt / oCnt;
    // 頭は直下（首〜肩ゾーン）に胴体の不透明ピクセルが連続して支えている（バンザイで高く挙げた手先は直下が空洞になりやすい！）
    const neckY0 = Math.min(maxY, wY1 + 2);
    const neckY1 = Math.min(maxY, Math.round(wY1 + bodyH * 0.14));
    const neckX0 = Math.max(minX, Math.round(cl.cx - Math.max(6, clW * 0.45)));
    const neckX1 = Math.min(maxX, Math.round(cl.cx + Math.max(6, clW * 0.45)));
    let neckHits = 0, neckTot = 0;
    for (let y = neckY0; y <= neckY1; y += 2) {
      for (let x = neckX0; x <= neckX1; x += 2) {
        neckTot++;
        if (d[(y * probe + x) * 4 + 3] > 50) neckHits++;
      }
    }
    const neckSupport = neckTot > 0 ? (neckHits / neckTot) : 0;
    const neckBonus = neckSupport >= 0.45 ? 2.4 : (neckSupport >= 0.25 ? 0.9 : -1.4);
    // 最上部寄りボーナス ＋ 首・肩連続支持ボーナス ＋ 肌色存在ボーナス ＋ 頭らしい幅ボーナス
    const topBonus = (1 - Math.min(1, (cl.minY - minY) / Math.max(1, bodyH * 0.30))) * 1.8;
    const widthRatio = clW / Math.max(1, bodyH);
    const shapeBonus = (widthRatio >= 0.08 && widthRatio <= 0.34) ? 1.4 : (widthRatio < 0.06 ? -0.8 : 0.3);
    const skinBonus = skinRatio >= 0.14 ? (1.6 + Math.min(1.8, skinRatio * 3.0)) : 0;
    const areaBonus = Math.min(1.2, oCnt / 60);
    const score = topBonus + neckBonus + shapeBonus + skinBonus + areaBonus;

    if (score > bestScore) {
      bestScore = score;
      // 肌色ピクセルが十分にあれば肌色重心（＝髪を除いた正味の顔中心！）を優先採用！
      const fx = sCnt >= 8 ? (sxSum / sCnt) : (oxSum / oCnt);
      const fy = sCnt >= 8 ? (sySum / sCnt) : (oySum / oCnt);
      const estR = Math.max(
        52,
        Math.min(138, Math.max(clW * 0.48, clH * 0.56, bodyH * 0.082) * scale)
      );
      bestHead = {
        x: Math.round(fx * scale),
        y: Math.round(fy * scale),
        r: Math.round(estR),
        detectedBy: sCnt >= 8 ? 'silhouette-skin' : 'silhouette'
      };
    }
  }

  if (bestHead) return bestHead;

  // フォールバック（極端に細いシルエット等）
  const fallbackCx = (minX + maxX) * 0.5;
  const fallbackY = minY + Math.min(bodyH * 0.14, bodyW * 0.18);
  return {
    x: Math.round(fallbackCx * scale),
    y: Math.round(fallbackY * scale),
    r: Math.round(Math.max(54, Math.min(128, bodyH * 0.09 * scale))),
    detectedBy: 'bbox'
  };
}

function compositeOnNeutralBg(sourceCanvas, outW, outH, sx = 0, sy = 0, sw = sourceCanvas.width, sh = sourceCanvas.height, rotateDeg = 0) {
  const cv = document.createElement('canvas');
  cv.width = outW;
  cv.height = outH;
  const ctx = cv.getContext('2d');
  // 透過PNGの背景が黒(0,0,0)に潰れてAI顔検出が失敗するのを防ぐため明るいニュートラル背景へ合成！
  ctx.fillStyle = '#f2f4f8';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (Math.abs(rotateDeg) > 0.01) {
    ctx.save();
    ctx.translate(outW * 0.5, outH * 0.5);
    ctx.rotate((rotateDeg * Math.PI) / 180);
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, -outW * 0.5, -outH * 0.5, outW, outH);
    ctx.restore();
  } else {
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, outW, outH);
  }
  return cv;
}

/**
 * 3段ハイブリッドAI顔検出（v15.11）：
 *   Stage 1: MediaPipe FaceDetector（頭部クローズアップ＋左右分割＋±18°回転）
 *   Stage 2: MediaPipe PoseLandmarker（全身骨格の鼻・両目・両耳ランドマーク → 横顔・極小顔・逆立ち・横蹴り完全救済！）
 *   Stage 3: MediaPipe FaceLandmarker（478点3D顔メッシュ精査 → 厳密な顔輪郭・目の高さ・傾き角度 angleDeg を抽出！）
 *   Fallback: オフライン時は肌色＆首・肩支持スコアリングのシルエット推定へ安全フォールバック
 */
export async function detectFaceRegionSmart(originalCanvas, cutoutCanvas, options = {}) {
  const portraitMode = Boolean(options?.portraitMode);
  const srcForAI = originalCanvas || cutoutCanvas;
  // 透過切り抜き済みキャンバスがある時だけシルエット推定を使う（背景付き生カメラ写真に使うと画面上端の天井を頭と誤認するため厳禁！）
  const silSource = cutoutCanvas || null;
  if (!srcForAI) return { x: WORK_SIZE / 2, y: Math.round(WORK_SIZE * (portraitMode ? 0.42 : 0.24)), r: portraitMode ? 200 : 78, angleDeg: 0, detectedBy: 'default' };

  const maxFaceRadius = portraitMode ? 460 : 210;
  const silEst = silSource ? estimateHeadFromSilhouette(silSource) : null;
  const box = silSource ? findOpaqueBBox(silSource, 256) : null;
  const hasBox = Boolean(box && box.cnt >= 20 && box.maxY > box.minY);
  const toWork = hasBox ? (WORK_SIZE / box.probe) : 1;
  const bx = hasBox ? box.minX * toWork : 0;
  const by = hasBox ? box.minY * toWork : 0;
  const bw = hasBox ? (box.maxX - box.minX) * toWork : WORK_SIZE;
  const bh = hasBox ? (box.maxY - box.minY) * toWork : WORK_SIZE;

  const isOnPerson = (wx, wy) => {
    if (!cutoutCanvas) return true;
    const cutCtx = cutoutCanvas.getContext('2d');
    const sx = Math.max(0, Math.min(cutoutCanvas.width - 1, Math.round((wx / WORK_SIZE) * cutoutCanvas.width)));
    const sy = Math.max(0, Math.min(cutoutCanvas.height - 1, Math.round((wy / WORK_SIZE) * cutoutCanvas.height)));
    return cutCtx.getImageData(sx, sy, 1, 1).data[3] > 30;
  };

  let coarse = null;

  // --- Stage 1: MediaPipe FaceDetector（高速・正面〜斜め顔） ---
  try {
    const detector = await getFaceDetectorAI();
    const candidates = [];

    const collectFromDetection = (res, mapX, mapY, mapScaleX, mapScaleY, bonusWeight = 1.0, rotateDeg = 0) => {
      if (!res || !Array.isArray(res.detections)) return;
      for (const det of res.detections) {
        const bb = det.boundingBox;
        if (!bb || bb.width < 10 || bb.height < 10) continue;
        const score = (det.categories?.[0]?.score ?? 0.5) * bonusWeight;
        let lx = bb.originX + bb.width * 0.5;
        let ly = bb.originY + bb.height * 0.48;
        if (Math.abs(rotateDeg) > 0.01) {
          const rad = (-rotateDeg * Math.PI) / 180;
          const dx = lx - 256;
          const dy = ly - 256;
          lx = 256 + dx * Math.cos(rad) - dy * Math.sin(rad);
          ly = 256 + dx * Math.sin(rad) + dy * Math.cos(rad);
        }
        const x = mapX + lx * mapScaleX;
        const y = mapY + ly * mapScaleY;
        const w = bb.width * mapScaleX;
        const h = bb.height * mapScaleY;
        if (x < 0 || x > WORK_SIZE || y < 0 || y > WORK_SIZE) continue;
        candidates.push({
          x: Math.round(x),
          y: Math.round(y),
          r: Math.round(Math.max(44, Math.min(maxFaceRadius, Math.max(w, h) * 0.58))),
          score
        });
      }
    };

    const runCropPass = (cx, cy, cropSide, weight, rotateDeg = 0) => {
      const side = Math.max(220, Math.min(WORK_SIZE, Math.round(cropSide)));
      const cropX = Math.max(0, Math.min(WORK_SIZE - side, Math.round(cx - side * 0.5)));
      const cropY = Math.max(0, Math.min(WORK_SIZE - side, Math.round(cy - side * 0.42)));
      const sx = (cropX / WORK_SIZE) * srcForAI.width;
      const sy = (cropY / WORK_SIZE) * srcForAI.height;
      const sw = (side / WORK_SIZE) * srcForAI.width;
      const sh = (side / WORK_SIZE) * srcForAI.height;
      const cropCv = compositeOnNeutralBg(srcForAI, 512, 512, sx, sy, sw, sh, rotateDeg);
      try {
        const resCrop = detector.detect(cropCv);
        collectFromDetection(resCrop, cropX, cropY, side / 512, side / 512, weight, rotateDeg);
      } finally {
        cropCv.width = 0; cropCv.height = 0;
      }
    };

    if (silEst && hasBox) {
      const tightSide = Math.max(250, Math.min(540, bh * 0.45));
      runCropPass(silEst.x, silEst.y + tightSide * 0.08, tightSide, 1.22, 0);
    }

    if (hasBox && bw / Math.max(1, bh) > 0.60) {
      const tileSide = Math.max(280, Math.min(560, bh * 0.50));
      const upperY = by + tileSide * 0.36;
      runCropPass(bx + bw * 0.28, upperY, tileSide, 1.15, 0);
      runCropPass(bx + bw * 0.72, upperY, tileSide, 1.15, 0);
    } else if (hasBox) {
      const upperSide = Math.max(260, Math.min(WORK_SIZE, Math.max(bh * 0.56, bw * 0.64) + 70));
      runCropPass(bx + bw * 0.5, by + upperSide * 0.38, upperSide, 1.12, 0);
    }

    const fullCv = compositeOnNeutralBg(srcForAI, 512, 512, 0, 0, srcForAI.width, srcForAI.height, 0);
    try {
      const resFull = detector.detect(fullCv);
      collectFromDetection(resFull, 0, 0, WORK_SIZE / 512, WORK_SIZE / 512, 1.0, 0);
    } finally {
      fullCv.width = 0; fullCv.height = 0;
    }

    if (candidates.length === 0 && silEst && hasBox) {
      const rotSide = Math.max(280, Math.min(560, bh * 0.48));
      runCropPass(silEst.x, silEst.y + rotSide * 0.06, rotSide, 1.05, -18);
      runCropPass(silEst.x, silEst.y + rotSide * 0.06, rotSide, 1.05, 18);
    } else if (candidates.length === 0 && portraitMode) {
      // バストアップ・首傾げ変顔でも確実に拾うための左右チルト探索
      runCropPass(WORK_SIZE * 0.5, WORK_SIZE * 0.44, WORK_SIZE * 0.92, 1.02, -16);
      runCropPass(WORK_SIZE * 0.5, WORK_SIZE * 0.44, WORK_SIZE * 0.92, 1.02, 16);
    }

    if (candidates.length > 0) {
      let best = null;
      let bestRank = -1;
      for (const c of candidates) {
        const onPerson = isOnPerson(c.x, c.y) ? 1.55 : 0.30;
        const upperBonus = hasBox && c.y <= by + bh * 0.62 ? 1.25 : 0.72;
        const sizeBonus = portraitMode ? (1 + Math.min(0.6, c.r / 420)) : 1;
        const rank = c.score * onPerson * upperBonus * sizeBonus;
        if (rank > bestRank) {
          bestRank = rank;
          best = c;
        }
      }
      if (best) {
        coarse = { x: best.x, y: best.y, r: best.r, score: best.score, angleDeg: 0, detectedBy: 'ai-face' };
      }
    }
  } catch (err) {
    console.warn('[FaceDetector] detect failed:', err);
  }

  // --- Stage 2: MediaPipe PoseLandmarker（全身骨格AI：横顔・極小顔・逆立ち・横蹴り救済！） ---
  // ※バストアップ/ポートレートモードでStage 1が十分な信頼度で顔を捉えた場合は全身モデルで上書きしない！
  const needPose = portraitMode
    ? (!coarse || coarse.score < 0.42)
    : (
      !coarse ||
      coarse.score < 0.58 ||
      (silEst && Math.hypot(coarse.x - silEst.x, coarse.y - silEst.y) > Math.max(120, coarse.r * 2.2))
    );
  if (needPose) {
    try {
      const poseAI = await getPoseLandmarkerAI();
      const poseCv = compositeOnNeutralBg(srcForAI, 512, 512, 0, 0, srcForAI.width, srcForAI.height, 0);
      try {
        const poseRes = poseAI.detect(poseCv);
        const lm = poseRes?.landmarks?.[0];
        if (Array.isArray(lm) && lm.length >= 13) {
          // 頭部ランドマーク：0=鼻, 2=左目, 5=右目, 7=左耳, 8=右耳, 9/10=口角
          const headIdxs = [0, 2, 5, 7, 8, 9, 10];
          const pts = headIdxs
            .map((idx) => lm[idx])
            .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && (p.visibility ?? 1) >= 0.25);
          if (pts.length >= 3) {
            const nose = lm[0];
            const lEye = lm[2];
            const rEye = lm[5];
            const lEar = lm[7];
            const rEar = lm[8];
            const lSh = lm[11];
            const rSh = lm[12];
            const avgX = pts.reduce((s, p) => s + p.x, 0) / pts.length;
            const avgY = pts.reduce((s, p) => s + p.y, 0) / pts.length;
            // 鼻＋両目＋両耳の重心からわずかに上（額を含めた頭顔中心）へ補正
            const px = Math.round(((nose ? nose.x * 0.45 + avgX * 0.55 : avgX)) * WORK_SIZE);
            const py = Math.round(((nose ? nose.y * 0.45 + avgY * 0.55 : avgY)) * WORK_SIZE);

            // 顔半径：両耳幅・両目幅・肩幅から自然に算出
            const earDist = (lEar && rEar) ? Math.hypot(lEar.x - rEar.x, lEar.y - rEar.y) * WORK_SIZE : 0;
            const eyeDist = (lEye && rEye) ? Math.hypot(lEye.x - rEye.x, lEye.y - rEye.y) * WORK_SIZE : 0;
            const shDist = (lSh && rSh) ? Math.hypot(lSh.x - rSh.x, lSh.y - rSh.y) * WORK_SIZE : 0;
            const estR = Math.round(Math.max(46, Math.min(portraitMode ? 360 : 185, Math.max(earDist * 0.68, eyeDist * 1.35, shDist * 0.34, 62))));

            let poseAngleDeg = 0;
            if (lEye && rEye && Math.hypot(lEye.x - rEye.x, lEye.y - rEye.y) > 0.008) {
              // 画像座標上で左目(画面右側)・右目(画面左側)の傾きからロール角を算出
              const dx = (lEye.x - rEye.x);
              const dy = (lEye.y - rEye.y);
              const rawDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
              poseAngleDeg = Math.max(-42, Math.min(42, Math.round(rawDeg * 10) / 10));
            }

            if (px >= 10 && px <= WORK_SIZE - 10 && py >= 10 && py <= WORK_SIZE - 10) {
              if (!coarse || isOnPerson(px, py)) {
                coarse = {
                  x: px,
                  y: py,
                  r: estR,
                  score: 0.86,
                  angleDeg: poseAngleDeg,
                  detectedBy: 'ai-pose'
                };
              }
            }
          }
        }
      } finally {
        poseCv.width = 0; poseCv.height = 0;
      }
    } catch (err) {
      console.warn('[PoseLandmarker] detect failed:', err);
    }
  }

  // --- Stage 3: MediaPipe FaceLandmarker（478点顔メッシュ精査：厳密な輪郭・目線・傾き角 angleDeg！） ---
  const refineAnchor = coarse || silEst || (portraitMode ? { x: WORK_SIZE * 0.5, y: WORK_SIZE * 0.44, r: 300 } : null);
  if (refineAnchor) {
    try {
      const faceMeshAI = await getFaceLandmarkerAI();
      const side = portraitMode && !coarse
        ? WORK_SIZE
        : Math.max(200, Math.min(WORK_SIZE, Math.round((refineAnchor.r || 78) * (portraitMode ? 3.8 : 3.4))));
      const cropX = Math.max(0, Math.min(WORK_SIZE - side, Math.round(refineAnchor.x - side * 0.5)));
      const cropY = Math.max(0, Math.min(WORK_SIZE - side, Math.round(refineAnchor.y - side * 0.48)));
      const sx = (cropX / WORK_SIZE) * srcForAI.width;
      const sy = (cropY / WORK_SIZE) * srcForAI.height;
      const sw = (side / WORK_SIZE) * srcForAI.width;
      const sh = (side / WORK_SIZE) * srcForAI.height;
      const meshSize = portraitMode ? 448 : 320;
      const meshCv = compositeOnNeutralBg(srcForAI, meshSize, meshSize, sx, sy, sw, sh, 0);
      try {
        const meshRes = faceMeshAI.detect(meshCv);
        const flm = meshRes?.faceLandmarks?.[0];
        if (Array.isArray(flm) && flm.length >= 468) {
          let minX = 1, maxX = 0, minY = 1, maxY = 0;
          for (let i = 0; i < 468; i++) {
            const p = flm[i];
            if (!p) continue;
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
          if (maxX > minX + 0.06 && maxY > minY + 0.06) {
            const fx = Math.round(cropX + ((minX + maxX) * 0.5) * side);
            const fy = Math.round(cropY + ((minY + maxY) * 0.5) * side);
            const fw = (maxX - minX) * side;
            const fh = (maxY - minY) * side;
            const fr = Math.round(Math.max(42, Math.min(maxFaceRadius, Math.max(fw * 0.56, fh * 0.54))));

            // 両目外端 (#33 = 画面左側の目尻, #263 = 画面右側の目尻) から厳密な目の高さ＆頭傾き角度を算出！
            const eyeL = flm[33];
            const eyeR = flm[263];
            let angleDeg = refineAnchor.angleDeg || 0;
            let eyeOffsetY = -0.10;
            let eyeSpan = fr * 1.05;
            if (eyeL && eyeR) {
              const exL = cropX + eyeL.x * side;
              const eyL = cropY + eyeL.y * side;
              const exR = cropX + eyeR.x * side;
              const eyR = cropY + eyeR.y * side;
              const edx = exR - exL;
              const edy = eyR - eyL;
              if (Math.hypot(edx, edy) > 8) {
                const rawDeg = (Math.atan2(edy, edx) * 180) / Math.PI;
                angleDeg = Math.max(-42, Math.min(42, Math.round(rawDeg * 10) / 10));
                eyeSpan = Math.round(Math.hypot(edx, edy));
              }
              const eyeCenterY = (eyL + eyR) * 0.5;
              eyeOffsetY = Math.max(-0.36, Math.min(0.18, Math.round(((eyeCenterY - fy) / Math.max(1, fr)) * 100) / 100));
            }
            if (fx >= 8 && fx <= WORK_SIZE - 8 && fy >= 8 && fy <= WORK_SIZE - 8) {
              return {
                x: fx,
                y: fy,
                r: fr,
                angleDeg,
                eyeOffsetY,
                eyeSpan,
                landmarkCount: flm.length,
                detectedBy: 'ai-face-mesh'
              };
            }
          }
        }
      } finally {
        meshCv.width = 0; meshCv.height = 0;
      }
    } catch (err) {
      console.warn('[FaceLandmarker] refine failed:', err);
    }
  }

  if (coarse) {
    return {
      x: coarse.x,
      y: coarse.y,
      r: coarse.r,
      angleDeg: coarse.angleDeg || 0,
      eyeOffsetY: -0.10,
      detectedBy: coarse.detectedBy
    };
  }
  const fb = silEst || (silSource ? estimateHeadFromSilhouette(silSource) : { x: WORK_SIZE * 0.5, y: Math.round(WORK_SIZE * (portraitMode ? 0.42 : 0.24)), r: portraitMode ? 200 : 78, detectedBy: 'default' });
  return { ...fb, angleDeg: 0, eyeOffsetY: -0.10 };
}

/**
 * 顔だけモザイク・黒目線・サングラス・ニコニコお面の描画／ピクセル焼き込み共通レンダラ
 */
export function drawFaceCensorEffect(targetCtx, sourceCutCanvas, censor) {
  if (!censor || !censor.mode || censor.mode === 'none') return;
  const cx = Number(censor.x) || WORK_SIZE / 2;
  const cy = Number(censor.y) || WORK_SIZE * 0.25;
  const r = Math.max(24, Number(censor.r) || 92);
  const angleRad = ((Number(censor.angleDeg) || 0) * Math.PI) / 180;
  const blockPx = Math.max(8, Number(censor.blockSize) || 24);

  if (censor.mode === 'mosaic') {
    // Pixelate only the opaque character pixels inside the face circle so transparent background stays 100% clean!
    const x0 = Math.max(0, Math.floor(cx - r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const w = Math.min(WORK_SIZE - x0, Math.ceil(r * 2));
    const h = Math.min(WORK_SIZE - y0, Math.ceil(r * 2));
    if (w <= 2 || h <= 2) return;

    const srcCtx = sourceCutCanvas.getContext('2d');
    const patch = srcCtx.getImageData(x0, y0, w, h);
    const pd = patch.data;

    const outPatch = targetCtx.createImageData(w, h);
    const od = outPatch.data;

    for (let by = 0; by < h; by += blockPx) {
      for (let bx = 0; bx < w; bx += blockPx) {
        let sr = 0, sg = 0, sb = 0, sa = 0, cnt = 0;
        const maxY = Math.min(h, by + blockPx);
        const maxX = Math.min(w, bx + blockPx);
        for (let py = by; py < maxY; py++) {
          for (let px = bx; px < maxX; px++) {
            const p = (py * w + px) * 4;
            if (pd[p + 3] > 25) {
              sr += pd[p]; sg += pd[p + 1]; sb += pd[p + 2]; sa += pd[p + 3];
              cnt++;
            }
          }
        }
        if (cnt === 0) continue;
        const mr = Math.round(sr / cnt);
        const mg = Math.round(sg / cnt);
        const mb = Math.round(sb / cnt);

        for (let py = by; py < maxY; py++) {
          for (let px = bx; px < maxX; px++) {
            const dx = (x0 + px) - cx;
            const dy = (y0 + py) - cy;
            if (dx * dx + dy * dy <= r * r) {
              const p = (py * w + px) * 4;
              if (pd[p + 3] > 10) {
                od[p] = mr;
                od[p + 1] = mg;
                od[p + 2] = mb;
                od[p + 3] = pd[p + 3];
              }
            }
          }
        }
      }
    }

    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    tmp.getContext('2d').putImageData(outPatch, 0, 0);

    // If writing onto cutoutCanvas itself, clear circular RGB under opaque mask first then stamp mosaic
    if (targetCtx.canvas === sourceCutCanvas) {
      const keepAlpha = document.createElement('canvas');
      keepAlpha.width = w; keepAlpha.height = h;
      keepAlpha.getContext('2d').drawImage(sourceCutCanvas, x0, y0, w, h, 0, 0, w, h);

      targetCtx.save();
      targetCtx.beginPath();
      targetCtx.arc(cx, cy, r, 0, Math.PI * 2);
      targetCtx.clip();
      targetCtx.clearRect(x0, y0, w, h);
      targetCtx.drawImage(tmp, x0, y0);
      targetCtx.restore();
      keepAlpha.width = 0; keepAlpha.height = 0;
    } else {
      targetCtx.drawImage(tmp, x0, y0);
    }
    tmp.width = 0; tmp.height = 0;
    return;
  }

  targetCtx.save();
  targetCtx.translate(cx, cy);
  targetCtx.rotate(angleRad);
  // FaceLandmarker(478点)の目の高さオフセットがあれば、黒目線・サングラスを瞳中心へジャストフィット！
  const eyeDy = (typeof censor.eyeOffsetY === 'number' && Number.isFinite(censor.eyeOffsetY))
    ? ((censor.eyeOffsetY + 0.08) * r)
    : 0;

  if (censor.mode === 'bar') {
    // テレビの密着取材風「極太黒目線バー」
    const bw = r * 2.15;
    const bh = r * 0.68;
    targetCtx.fillStyle = '#0b0914';
    targetCtx.strokeStyle = '#ffffff';
    targetCtx.lineWidth = Math.max(3, r * 0.055);
    targetCtx.beginPath();
    targetCtx.roundRect(-bw / 2, eyeDy - bh / 2, bw, bh, bh * 0.22);
    targetCtx.fill();
    targetCtx.stroke();
  } else if (censor.mode === 'sunglasses') {
    // パリピ黒サングラススタンプ
    const gw = r * 1.02;
    const gh = r * 0.70;
    targetCtx.fillStyle = '#110e1c';
    targetCtx.strokeStyle = '#ffe047';
    targetCtx.lineWidth = Math.max(3, r * 0.06);
    // Bridge
    targetCtx.beginPath();
    targetCtx.roundRect(-r * 1.15, eyeDy - gh * 0.48, r * 2.30, gh * 0.22, 6);
    targetCtx.fill();
    // Left & Right lenses
    for (const sx of [-r * 0.56, r * 0.56]) {
      targetCtx.beginPath();
      targetCtx.roundRect(sx - gw * 0.46, eyeDy - gh * 0.45, gw * 0.92, gh, gh * 0.28);
      targetCtx.fill();
      targetCtx.stroke();
      // Glossy diagonal shine
      targetCtx.fillStyle = 'rgba(255,255,255,0.38)';
      targetCtx.beginPath();
      targetCtx.moveTo(sx - gw * 0.28, eyeDy - gh * 0.34);
      targetCtx.lineTo(sx - gw * 0.06, eyeDy - gh * 0.34);
      targetCtx.lineTo(sx - gw * 0.24, eyeDy + gh * 0.34);
      targetCtx.lineTo(sx - gw * 0.38, eyeDy + gh * 0.34);
      targetCtx.closePath();
      targetCtx.fill();
      targetCtx.fillStyle = '#110e1c';
    }
  } else if (censor.mode === 'smile') {
    // 謎のニコニコお面スタンプ
    targetCtx.fillStyle = '#ffd60a';
    targetCtx.strokeStyle = '#1c103b';
    targetCtx.lineWidth = Math.max(4, r * 0.08);
    targetCtx.beginPath();
    targetCtx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.stroke();

    // Cute curved eyes & big grin
    targetCtx.fillStyle = '#1c103b';
    for (const ex of [-r * 0.33, r * 0.33]) {
      targetCtx.beginPath();
      targetCtx.ellipse(ex, -r * 0.20, r * 0.11, r * 0.18, 0, 0, Math.PI * 2);
      targetCtx.fill();
    }
    targetCtx.fillStyle = '#ff5e9c';
    for (const cxOff of [-r * 0.54, r * 0.54]) {
      targetCtx.beginPath();
      targetCtx.arc(cxOff, r * 0.05, r * 0.14, 0, Math.PI * 2);
      targetCtx.fill();
    }
    targetCtx.strokeStyle = '#1c103b';
    targetCtx.lineWidth = Math.max(4, r * 0.085);
    targetCtx.lineCap = 'round';
    targetCtx.beginPath();
    targetCtx.arc(0, r * 0.06, r * 0.48, 0.22, Math.PI - 0.22);
    targetCtx.stroke();
  }
  targetCtx.restore();
}

export function bakeFaceCensorToNewCanvas(cutoutCanvas, censor) {
  const baked = document.createElement('canvas');
  baked.width = WORK_SIZE;
  baked.height = WORK_SIZE;
  const bctx = baked.getContext('2d');
  bctx.drawImage(cutoutCanvas, 0, 0);
  if (censor && censor.mode && censor.mode !== 'none') {
    drawFaceCensorEffect(bctx, baked, censor);
  }
  return baked;
}

/**
 * v14.9 変顔「顔だけ登録」用：FileオブジェクトをHTMLImageElementとして安全に読み込みデコード（ObjectURLは必ず解放）
 */
async function loadImageFromFile(file) {
  if (!file) throw new Error('Image file missing');
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await decodeImageFromUrl(objUrl);
    if (!img || (img.naturalWidth || 0) <= 0 || (img.naturalHeight || 0) <= 0) {
      throw new Error('Image decode failed');
    }
    return img;
  } finally {
    try { URL.revokeObjectURL(objUrl); } catch (_) {}
  }
}

/**
 * v14.9 変顔「顔だけ登録」用：画像/Canvasから顔部分だけを滑らかな楕円フェザー付きで切り出す
 * @param {HTMLImageElement|HTMLCanvasElement} source - 元画像（顔アップでも全身でもOK）
 * @param {{x:number, y:number, r:number, normalized?:boolean}|null} faceRegion - 顔座標（省略時は中央フォールバック）
 * @param {number} outSize - 出力サイズ（既定 256）
 * @returns {HTMLCanvasElement} 楕円フェザー済みの顔パーツCanvas
 */
export const HEAD_CROP_HALF_RATIO = 1.80;

/**
 * 頭部全体（髪の毛・耳・顔〜顎の首から上）を顔中心基準の正方形へ水平補正＆切り抜きする。
 * - `segmentedBg=true`（人物AIで背景透過済み）：上側＆左右の髪の毛を1pxも削らず丸ごと残し、顎下（首・肩・服）だけを滑らかにカット！
 * - `segmentedBg=false`（オフライン等フォールバック）：髪を含めた大きめの頭部楕円フェザーで切り抜き。
 *
 * @param {HTMLImageElement|HTMLCanvasElement} source - 元画像（顔アップ・バストアップ・全身いずれもOK）
 * @param {{x:number, y:number, r:number, normalized?:boolean, angleDeg?:number}|null} faceRegion - 顔座標
 * @param {number} outSize - 出力サイズ（既定 256）
 * @param {{segmentedBg?:boolean}} options - オプション
 * @returns {HTMLCanvasElement} 首から上（髪込み）の頭部パーツCanvas
 */
export function extractFaceOvalCanvas(source, faceRegion = null, outSize = 256, options = {}) {
  const segmentedBg = Boolean(options?.segmentedBg);
  const sw = source?.naturalWidth || source?.width || 512;
  const sh = source?.naturalHeight || source?.height || 512;
  let cx = sw * 0.5;
  let cy = sh * 0.46;
  let rad = Math.min(sw, sh) * 0.28;
  if (faceRegion) {
    if (faceRegion.normalized) {
      cx = faceRegion.x * sw;
      cy = faceRegion.y * sh;
      rad = faceRegion.r * Math.min(sw, sh);
    } else {
      cx = faceRegion.x;
      cy = faceRegion.y;
      rad = faceRegion.r;
    }
  }
  // 髪の毛のトップ・両耳まで余裕を持って収まるクロップ半幅（顔中心は常に出力キャンバスど真ん中！）
  const cropHalf = Math.max(20, rad * HEAD_CROP_HALF_RATIO);
  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sx = cx - cropHalf;
  const sy = cy - cropHalf;
  const sSide = cropHalf * 2;
  // 顔の傾き(angleDeg)が検出されていれば、切り出し時に自動で水平補正して自然な正面パーツを生成！
  const srcAngleDeg = (faceRegion && typeof faceRegion.angleDeg === 'number' && Number.isFinite(faceRegion.angleDeg))
    ? Math.max(-35, Math.min(35, faceRegion.angleDeg))
    : 0;
  if (Math.abs(srcAngleDeg) > 1.5) {
    ctx.save();
    ctx.translate(outSize * 0.5, outSize * 0.5);
    ctx.rotate((-srcAngleDeg * Math.PI) / 180);
    ctx.drawImage(source, sx, sy, sSide, sSide, -outSize * 0.5, -outSize * 0.5, outSize, outSize);
    ctx.restore();
  } else {
    ctx.drawImage(source, sx, sy, sSide, sSide, 0, 0, outSize, outSize);
  }

  const maskCv = document.createElement('canvas');
  maskCv.width = outSize;
  maskCv.height = outSize;
  const mctx = maskCv.getContext('2d');
  const half = outSize * 0.5;
  const rPx = outSize / (HEAD_CROP_HALF_RATIO * 2); // 1.0 * faceRadius in output px

  if (segmentedBg) {
    // 背景はすでにAI透過済み！
    // 1) 上側（頭頂・前髪・横髪・耳）：全幅をそのまま残して髪を一切カットしない！
    const jawSplitY = half + rPx * 0.28;
    mctx.fillStyle = '#000000';
    mctx.fillRect(0, 0, outSize, jawSplitY);

    // 2) 下側（頬〜顎先）：首・襟・肩だけを顎下カーブで滑らかにカット！
    mctx.save();
    mctx.translate(half, half + rPx * 0.16);
    mctx.scale(1.30, 0.96);
    const chinG = mctx.createRadialGradient(0, 0, rPx * 0.66, 0, 0, rPx * 1.06);
    chinG.addColorStop(0, 'rgba(0,0,0,1)');
    chinG.addColorStop(0.76, 'rgba(0,0,0,1)');
    chinG.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = chinG;
    mctx.beginPath();
    mctx.arc(0, 0, rPx * 1.08, 0, Math.PI * 2);
    mctx.fill();
    mctx.restore();

    // 3) キャンバス四辺のごく外側（端4%）だけ微フェザーして角張り防止
    const edgeG = mctx.createRadialGradient(half, half, outSize * 0.44, half, half, outSize * 0.51);
    edgeG.addColorStop(0, 'rgba(0,0,0,1)');
    edgeG.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.globalCompositeOperation = 'destination-in';
    mctx.fillStyle = edgeG;
    mctx.fillRect(0, 0, outSize, outSize);
    mctx.globalCompositeOperation = 'source-over';
  } else {
    // オフライン／背景未透過フォールバック：髪の毛・頭頂部まで広く包む頭部楕円フェザー
    mctx.save();
    mctx.translate(half, half - rPx * 0.18);
    mctx.scale(1.26, 1.42);
    const g = mctx.createRadialGradient(0, 0, rPx * 0.62, 0, 0, rPx * 1.02);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.74, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    mctx.fillStyle = g;
    mctx.beginPath();
    mctx.arc(0, 0, rPx * 1.04, 0, Math.PI * 2);
    mctx.fill();
    mctx.restore();
  }

  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(maskCv, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  maskCv.width = 0;
  maskCv.height = 0;
  out._cropHalfRatio = HEAD_CROP_HALF_RATIO;
  out._hasFullHead = true;
  return out;
}

/**
 * v17.3 変顔写真（顔アップ・バストアップ・全身いずれも対応）から
 * 「髪の毛も含めた首から上の頭部全体」をAI背景透過＋AI顔検出で自動切り抜きする！
 */
export async function extractHurtFaceFromFile(file, outSize = 256) {
  const img = await loadImageFromFile(file);
  const sw = img.naturalWidth || img.width || 512;
  const sh = img.naturalHeight || img.height || 512;
  // WORK_SIZE キャンバスへアスペクト比維持フィットしてAI顔検出＆背景透過を実行
  const work = document.createElement('canvas');
  work.width = WORK_SIZE;
  work.height = WORK_SIZE;
  const wctx = work.getContext('2d');
  const scale = Math.min(WORK_SIZE / sw, WORK_SIZE / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const ox = (WORK_SIZE - dw) * 0.5;
  const oy = (WORK_SIZE - dh) * 0.5;
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(img, ox, oy, dw, dh);

  let faceWork = null;
  let detectedBy = 'center-fallback';
  try {
    // 顔アップ・バストアップ両対応のポートレートモードでAI顔検出
    const det = await detectFaceRegionSmart(work, null, { portraitMode: true });
    if (det && typeof det.detectedBy === 'string' && det.detectedBy.startsWith('ai-')) {
      faceWork = {
        x: det.x,
        y: det.y,
        r: det.r,
        angleDeg: det.angleDeg || 0,
        normalized: false
      };
      detectedBy = det.detectedBy;
    }
  } catch (_) {
    // フォールバックへ
  }

  if (!faceWork) {
    faceWork = {
      x: ox + dw * 0.5,
      y: oy + dh * 0.42,
      r: Math.min(dw, dh) * 0.28,
      angleDeg: 0,
      normalized: false
    };
  }

  // 髪の毛の輪郭をそのまま残すため、背景が不透明なら人物セグメンテーションAIで背景透過！
  let sourceForCrop = work;
  let segmentedBg = false;
  try {
    const sample = wctx.getImageData(0, 0, WORK_SIZE, WORK_SIZE).data;
    const cornerIdxs = [
      (Math.round(oy + 4) * WORK_SIZE + Math.round(ox + 4)) * 4 + 3,
      (Math.round(oy + 4) * WORK_SIZE + Math.round(ox + dw - 5)) * 4 + 3,
      (Math.round(oy + dh - 5) * WORK_SIZE + Math.round(ox + 4)) * 4 + 3,
      (Math.round(oy + dh - 5) * WORK_SIZE + Math.round(ox + dw - 5)) * 4 + 3
    ];
    const alreadyTransparent = cornerIdxs.filter((idx) => (sample[idx] ?? 255) < 40).length >= 3;
    if (alreadyTransparent) {
      segmentedBg = true;
    } else {
      const maskObj = await segmentHumanFast(work);
      const segCv = renderConfidenceMaskToCanvas(work, maskObj, 36, true);
      // 顔中心付近がちゃんと不透明に残っているか健全性チェック（誤消去防止）
      const sctx = segCv.getContext('2d');
      const pr = Math.max(24, Math.round(faceWork.r * 0.6));
      const px0 = Math.max(0, Math.round(faceWork.x - pr));
      const py0 = Math.max(0, Math.round(faceWork.y - pr));
      const pw = Math.min(WORK_SIZE - px0, pr * 2);
      const ph = Math.min(WORK_SIZE - py0, pr * 2);
      if (pw > 8 && ph > 8) {
        const pd = sctx.getImageData(px0, py0, pw, ph).data;
        let opaque = 0;
        let total = 0;
        for (let i = 3; i < pd.length; i += 16) {
          total++;
          if (pd[i] > 120) opaque++;
        }
        if (total > 0 && opaque / total >= 0.35) {
          sourceForCrop = segCv;
          segmentedBg = true;
        } else {
          segCv.width = 0;
          segCv.height = 0;
        }
      } else {
        segCv.width = 0;
        segCv.height = 0;
      }
    }
  } catch (_) {
    // セグメンテーション不可時は安全に頭部楕円フォールバック
  }

  const faceCanvas = extractFaceOvalCanvas(sourceForCrop, faceWork, outSize, { segmentedBg });
  // 詳細編集スタジオの「復元ブラシ」用に、未透過の元写真も全く同じ位置・角度・縮尺で切り出しておく！
  const faceOrigCanvas = document.createElement('canvas');
  faceOrigCanvas.width = WORK_SIZE;
  faceOrigCanvas.height = WORK_SIZE;
  {
    const octx = faceOrigCanvas.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    const cropHalf = Math.max(20, faceWork.r * HEAD_CROP_HALF_RATIO);
    const sx = faceWork.x - cropHalf;
    const sy = faceWork.y - cropHalf;
    const sSide = cropHalf * 2;
    const ang = (typeof faceWork.angleDeg === 'number' && Number.isFinite(faceWork.angleDeg))
      ? Math.max(-35, Math.min(35, faceWork.angleDeg))
      : 0;
    if (Math.abs(ang) > 1.5) {
      octx.save();
      octx.translate(WORK_SIZE * 0.5, WORK_SIZE * 0.5);
      octx.rotate((-ang * Math.PI) / 180);
      octx.drawImage(work, sx, sy, sSide, sSide, -WORK_SIZE * 0.5, -WORK_SIZE * 0.5, WORK_SIZE, WORK_SIZE);
      octx.restore();
    } else {
      octx.drawImage(work, sx, sy, sSide, sSide, 0, 0, WORK_SIZE, WORK_SIZE);
    }
  }
  if (sourceForCrop !== work) {
    sourceForCrop.width = 0;
    sourceForCrop.height = 0;
  }
  work.width = 0;
  work.height = 0;

  const faceDataUrl = faceCanvas.toDataURL('image/png');
  return { faceCanvas, faceOrigCanvas, faceDataUrl, detectedBy, segmentedBg };
}

/**
 * v17.3 元の全身ボディCanvasの「首から上（髪＋顔）」を変顔パーツCanvasへ自然差し替え合成する
 * 体のポーズ・シルエット・当たり判定は維持しつつ、元の髪が後ろからはみ出ないよう頭部を入れ替え！
 */
export function composeBodyWithHurtFace(bodyCanvas, hurtFaceCanvas, bodyFaceRegion) {
  const bw = bodyCanvas?.naturalWidth || bodyCanvas?.width || WORK_SIZE;
  const bh = bodyCanvas?.naturalHeight || bodyCanvas?.height || WORK_SIZE;
  const out = document.createElement('canvas');
  out.width = bw;
  out.height = bh;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bodyCanvas, 0, 0, bw, bh);

  if (!hurtFaceCanvas || !bodyFaceRegion) return out;

  let fx = bw * 0.5;
  let fy = bh * 0.22;
  let fr = Math.min(bw, bh) * 0.085;
  if (bodyFaceRegion.normalized) {
    fx = bodyFaceRegion.x * bw;
    fy = bodyFaceRegion.y * bh;
    fr = bodyFaceRegion.r * Math.min(bw, bh);
  } else {
    // detectFaceRegionSmart は WORK_SIZE (1024) 座標を返すので bw/bh へ自動スケール
    const scaleToBody = bw / WORK_SIZE;
    fx = bodyFaceRegion.x * scaleToBody;
    fy = bodyFaceRegion.y * scaleToBody;
    fr = bodyFaceRegion.r * scaleToBody;
  }

  const cropHalfRatio = Number(hurtFaceCanvas._cropHalfRatio) || HEAD_CROP_HALF_RATIO;
  const drawSize = Math.max(24, fr * cropHalfRatio * 2);
  const bodyAngleDeg = (bodyFaceRegion && typeof bodyFaceRegion.angleDeg === 'number' && Number.isFinite(bodyFaceRegion.angleDeg))
    ? Math.max(-35, Math.min(35, bodyFaceRegion.angleDeg))
    : 0;

  ctx.save();
  ctx.translate(fx, fy);
  if (Math.abs(bodyAngleDeg) > 1.5) {
    ctx.rotate((bodyAngleDeg * Math.PI) / 180);
  }
  // 髪込み頭部パーツで差し替える際は、元の頭・髪が後ろからはみ出ないよう首から上を綺麗にクリア！
  if (hurtFaceCanvas._hasFullHead) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    const clearG = ctx.createRadialGradient(0, -fr * 0.22, fr * 0.88, 0, -fr * 0.22, fr * 1.48);
    clearG.addColorStop(0, 'rgba(0,0,0,1)');
    clearG.addColorStop(0.76, 'rgba(0,0,0,1)');
    clearG.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = clearG;
    ctx.beginPath();
    ctx.arc(0, -fr * 0.22, fr * 1.50, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.drawImage(hurtFaceCanvas, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
  ctx.restore();
  return out;
}

/**
 * 手動「部分モザイクブラシ」スタンプ（なぞった部分のアルファ輪郭を保ったままピクセルモザイク化！）
 */
export function stampMosaicBrushOnCanvas(canvas, cx, cy, radius, blockPx = 22) {
  const r = Math.max(12, Math.round(radius));
  const x0 = Math.max(0, Math.floor(cx - r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const w = Math.min(WORK_SIZE - x0, Math.ceil(r * 2));
  const h = Math.min(WORK_SIZE - y0, Math.ceil(r * 2));
  if (w <= 2 || h <= 2) return;

  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(x0, y0, w, h);
  const d = img.data;

  // Align grid to global WORK_SIZE coordinates so continuous strokes lock onto a clean mosaic grid!
  const startGX = Math.floor(x0 / blockPx) * blockPx;
  const startGY = Math.floor(y0 / blockPx) * blockPx;

  for (let gy = startGY; gy < y0 + h; gy += blockPx) {
    for (let gx = startGX; gx < x0 + w; gx += blockPx) {
      const bx0 = Math.max(0, gx - x0);
      const by0 = Math.max(0, gy - y0);
      const bx1 = Math.min(w, gx + blockPx - x0);
      const by1 = Math.min(h, gy + blockPx - y0);

      let sr = 0, sg = 0, sb = 0, cnt = 0;
      for (let py = by0; py < by1; py++) {
        for (let px = bx0; px < bx1; px++) {
          const p = (py * w + px) * 4;
          if (d[p + 3] > 20) {
            sr += d[p]; sg += d[p + 1]; sb += d[p + 2];
            cnt++;
          }
        }
      }
      if (cnt === 0) continue;
      const mr = Math.round(sr / cnt);
      const mg = Math.round(sg / cnt);
      const mb = Math.round(sb / cnt);

      for (let py = by0; py < by1; py++) {
        for (let px = bx0; px < bx1; px++) {
          const dx = (x0 + px) - cx;
          const dy = (y0 + py) - cy;
          if (dx * dx + dy * dy <= r * r) {
            const p = (py * w + px) * 4;
            if (d[p + 3] > 10) {
              d[p] = mr; d[p + 1] = mg; d[p + 2] = mb;
            }
          }
        }
      }
    }
  }
  ctx.putImageData(img, x0, y0);
}

const JB_OFFSETS = [
  [-4, 0], [4, 0], [0, -4], [0, 4],
  [-8, -8], [8, -8], [-8, 8], [8, 8],
  [-14, 0], [14, 0], [0, -14], [0, 14],
  [-11, -11], [11, -11], [-11, 11], [11, 11]
];

export function refineCanvasEdgesWithRGB(originalCanvas, maskedCanvas, passes = 1, sharpness = 0.34) {
  const w = WORK_SIZE;
  const h = WORK_SIZE;
  const origData = originalCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const mCtx = maskedCanvas.getContext('2d');
  const mImg = mCtx.getImageData(0, 0, w, h);
  const mData = mImg.data;

  let alpha = new Float32Array(w * h);
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = mData[i * 4 + 3] / 255;
  }

  const inv2SigC = 1.0 / (2.0 * 30.0 * 30.0);

  for (let pass = 0; pass < passes; pass++) {
    const nextAlpha = new Float32Array(alpha);
    for (let y = 14; y < h - 14; y++) {
      const rowOff = y * w;
      for (let x = 14; x < w - 14; x++) {
        const idx = rowOff + x;
        const a0 = alpha[idx];
        if (a0 <= 0.025 || a0 >= 0.975) continue;

        const p4 = idx * 4;
        const r0 = origData[p4];
        const g0 = origData[p4 + 1];
        const b0 = origData[p4 + 2];

        let num = a0 * 0.25;
        let den = 0.25;

        for (let k = 0; k < JB_OFFSETS.length; k++) {
          const nx = x + JB_OFFSETS[k][0];
          const ny = y + JB_OFFSETS[k][1];
          const nIdx = ny * w + nx;
          const an = alpha[nIdx];
          const np4 = nIdx * 4;
          const dr = r0 - origData[np4];
          const dg = g0 - origData[np4 + 1];
          const db = b0 - origData[np4 + 2];
          const dist2 = dr * dr + dg * dg + db * db;
          const confBoost = (an > 0.85 || an < 0.15) ? 3.4 : 1.0;
          const weight = Math.exp(-dist2 * inv2SigC) * confBoost;
          num += weight * an;
          den += weight;
        }

        let v = num / den;
        const low = 0.5 - sharpness * 0.5;
        v = Math.max(0, Math.min(1, (v - low) / sharpness));
        nextAlpha[idx] = v * v * (3 - 2 * v);
      }
    }
    alpha = nextAlpha;
  }

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d');
  const outImg = octx.createImageData(w, h);
  const od = outImg.data;
  for (let i = 0; i < alpha.length; i++) {
    const p4 = i * 4;
    od[p4] = origData[p4];
    od[p4 + 1] = origData[p4 + 1];
    od[p4 + 2] = origData[p4 + 2];
    od[p4 + 3] = Math.round(alpha[i] * 255);
  }
  octx.putImageData(outImg, 0, 0);
  return out;
}

export async function segmentHumanFast(originalCanvas, onProgress) {
  if (onProgress) onProgress('人物認識AIがキャラと背景を分離しています...');
  const segmenter = await getHumanSegmenter();
  const result = segmenter.segment(originalCanvas);
  const masks = result.confidenceMasks;
  if (!masks || masks.length === 0) {
    throw new Error('No confidence mask returned');
  }

  const m0 = masks[0];
  const mw = m0.width;
  const mh = m0.height;
  const raw0 = new Float32Array(m0.getAsFloat32Array());

  const corners = [raw0[0], raw0[mw - 1], raw0[(mh - 1) * mw], raw0[mh * mw - 1]];
  const cornerAvg = (corners[0] + corners[1] + corners[2] + corners[3]) / 4;
  const personConf = new Float32Array(mw * mh);
  if (masks.length >= 2 && cornerAvg > 0.5) {
    const raw1 = masks[1].getAsFloat32Array();
    for (let i = 0; i < personConf.length; i++) personConf[i] = raw1[i];
  } else if (cornerAvg > 0.5) {
    for (let i = 0; i < personConf.length; i++) personConf[i] = 1.0 - raw0[i];
  } else {
    personConf.set(raw0);
  }

  result.close();
  return { maskData: personConf, maskW: mw, maskH: mh };
}

export function renderConfidenceMaskToCanvas(originalCanvas, maskObj, thresholdPercent = 40, refineEdges = true) {
  const { maskData, maskW, maskH } = maskObj;
  const small = document.createElement('canvas');
  small.width = maskW;
  small.height = maskH;
  const sctx = small.getContext('2d');
  const simg = sctx.createImageData(maskW, maskH);
  const sd = simg.data;

  const thresh = thresholdPercent / 100;
  const feather = 0.16;
  for (let i = 0; i < maskData.length; i++) {
    const c = maskData[i];
    const alpha = Math.max(0, Math.min(1, (c - (thresh - feather * 0.5)) / feather));
    const idx = i * 4;
    sd[idx] = 255;
    sd[idx + 1] = 255;
    sd[idx + 2] = 255;
    sd[idx + 3] = Math.round(alpha * 255);
  }
  sctx.putImageData(simg, 0, 0);

  const out = document.createElement('canvas');
  out.width = WORK_SIZE;
  out.height = WORK_SIZE;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(originalCanvas, 0, 0, WORK_SIZE, WORK_SIZE);
  octx.globalCompositeOperation = 'destination-in';
  octx.drawImage(small, 0, 0, WORK_SIZE, WORK_SIZE);
  octx.globalCompositeOperation = 'source-over';

  if (refineEdges) {
    return refineCanvasEdgesWithRGB(originalCanvas, out, 1, 0.38);
  }
  return out;
}

async function tryImglyCdnISNet(inputBlob, onProgress) {
  const esmUrl = 'https://esm.sh/@imgly/background-removal@1.5.8';
  const mod = await import(/* @vite-ignore */ esmUrl);
  const fn = mod.removeBackground || mod.default;
  if (typeof fn !== 'function') throw new Error('imgly esm export missing');

  return await fn(inputBlob, {
    publicPath: 'https://staticimgly.com/@imgly/background-removal-data/1.5.8/dist/',
    model: 'isnet_fp16',
    device: 'cpu',
    output: { format: 'image/png', quality: 1 },
    progress: (_key, current, total) => {
      if (total > 0 && onProgress) {
        const pct = Math.min(99, Math.round((current / total) * 100));
        onProgress(`超高精細AI (IS-Net) で細部まで切り抜き中... (${pct}%)`);
      }
    }
  });
}

async function tryModnetPortraitAI(originalCanvas, inputBlob, onProgress) {
  if (onProgress) onProgress('超高精細人物マッティングAI (MODNet) を読み込み中...');
  if (!modnetCache) {
    const tfUrl = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.3.3';
    const { AutoModel, AutoProcessor, RawImage, env } = await import(/* @vite-ignore */ tfUrl);
    env.allowLocalModels = false;
    const model = await AutoModel.from_pretrained('Xenova/modnet', {
      progress_callback: (p) => {
        if (p && typeof p.progress === 'number' && onProgress) {
          onProgress(`超高精細AIモデル取得中... (${Math.round(p.progress)}%)`);
        }
      }
    });
    const processor = await AutoProcessor.from_pretrained('Xenova/modnet');
    modnetCache = { model, processor, RawImage };
  }

  if (onProgress) onProgress('超高精細AIで指先・髪の毛の輪郭を推論中...');
  const { model, processor, RawImage } = modnetCache;
  const image = await RawImage.fromBlob(inputBlob);
  const { pixel_values } = await processor(image);
  const { output } = await model({ input: pixel_values });
  const maskImg = await RawImage.fromTensor(output[0].mul(255).to('uint8')).resize(WORK_SIZE, WORK_SIZE);

  const out = document.createElement('canvas');
  out.width = WORK_SIZE;
  out.height = WORK_SIZE;
  const octx = out.getContext('2d');
  const origImg = originalCanvas.getContext('2d').getImageData(0, 0, WORK_SIZE, WORK_SIZE);
  const od = origImg.data;
  const md = maskImg.data;
  const ch = maskImg.channels || 1;

  for (let i = 0; i < WORK_SIZE * WORK_SIZE; i++) {
    od[i * 4 + 3] = md[i * ch];
  }
  octx.putImageData(origImg, 0, 0);
  return refineCanvasEdgesWithRGB(originalCanvas, out, 1, 0.42);
}

async function tryImglyJsdelivrISNet(inputBlob, onProgress) {
  // Cloudflare Pages 25MiB制限回避のためローカルWASM(22.8MB)は同梱せず、CDNミラー遅延読込でフォールバック
  const mirrorUrl = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.5.8/+esm';
  const mod = await import(/* @vite-ignore */ mirrorUrl);
  const fn = mod.removeBackground || mod.default;
  if (typeof fn !== 'function') throw new Error('imgly jsdelivr export missing');
  return await fn(inputBlob, {
    publicPath: 'https://staticimgly.com/@imgly/background-removal-data/1.5.8/dist/',
    model: 'isnet_fp16',
    device: 'cpu',
    output: { format: 'image/png', quality: 1 },
    progress: (_key, current, total) => {
      if (total > 0 && onProgress) {
        const pct = Math.min(99, Math.round((current / total) * 100));
        onProgress(`超高精細AIで細部を切り抜き中... (${pct}%)`);
      }
    }
  });
}

async function tryMulticlassEdgeMatting(originalCanvas, onProgress) {
  if (onProgress) onProgress('マルチクラス人物部位AI＋高解像度エッジ吸着を実行中...');
  const seg = await getMulticlassHumanSegmenter();
  const res = seg.segment(originalCanvas);
  const masks = res.confidenceMasks;
  if (!masks || masks.length === 0) throw new Error('multiclass failed');

  const bgMask = masks[0];
  const mw = bgMask.width;
  const mh = bgMask.height;
  const bgArr = bgMask.getAsFloat32Array();
  const personConf = new Float32Array(mw * mh);
  for (let i = 0; i < personConf.length; i++) {
    personConf[i] = Math.max(0, Math.min(1, 1.0 - bgArr[i]));
  }
  res.close();

  const coarse = renderConfidenceMaskToCanvas(
    originalCanvas,
    { maskData: personConf, maskW: mw, maskH: mh },
    44,
    false
  );
  return refineCanvasEdgesWithRGB(originalCanvas, coarse, 2, 0.28);
}

function blobToWorkCanvas(resultBlob) {
  return createImageBitmap(resultBlob).then((bmp) => {
    const out = document.createElement('canvas');
    out.width = WORK_SIZE;
    out.height = WORK_SIZE;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, WORK_SIZE, WORK_SIZE);
    try { bmp.close?.(); } catch (_) {}
    return out;
  });
}

export async function segmentHighDetailAI(originalCanvas, onProgress) {
  if (onProgress) onProgress('超高精細AIエンジンを起動しています...（初回のみモデル読込に数秒〜十数秒かかります）');
  const inputBlob = await new Promise((res) => originalCanvas.toBlob(res, 'image/png'));

  try {
    const blob1 = await tryImglyCdnISNet(inputBlob, onProgress);
    const c1 = await blobToWorkCanvas(blob1);
    return refineCanvasEdgesWithRGB(originalCanvas, c1, 1, 0.45);
  } catch (e1) {
    console.warn('[HD Cutout] Tier 1 fallback:', e1);
  }

  try {
    return await tryModnetPortraitAI(originalCanvas, inputBlob, onProgress);
  } catch (e2) {
    console.warn('[HD Cutout] Tier 2 fallback:', e2);
  }

  try {
    const blob3 = await tryImglyJsdelivrISNet(inputBlob, onProgress);
    const c3 = await blobToWorkCanvas(blob3);
    return refineCanvasEdgesWithRGB(originalCanvas, c3, 1, 0.45);
  } catch (e3) {
    console.warn('[HD Cutout] Tier 3 fallback:', e3);
  }

  return await tryMulticlassEdgeMatting(originalCanvas, onProgress);
}

/**
 * 切り抜き結果に「切り抜ける素材（人物等）」がちゃんと写っているか検証する。
 * - 背景しか写っていない／暗すぎて真っ白・透明になった／背景と全く分離できなかったケースを検出して
 *   再撮影・再アップロードを促す明確なエラーメッセージを返す。
 */
export function validateCutoutHasSubject(cutCanvas, engine = 'human-ai') {
  if (!cutCanvas || !cutCanvas.width || !cutCanvas.height) {
    return {
      ok: false,
      reason: 'empty',
      message: '写真の読み込みに失敗しました。別の写真でもう一度お試しください。'
    };
  }
  const w = cutCanvas.width;
  const h = cutCanvas.height;
  const data = cutCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const step = Math.max(2, Math.floor(Math.min(w, h) / 128));
  let total = 0;
  let fg = 0;
  let edgeTotal = 0;
  let edgeFg = 0;
  let minX = w, maxX = -1, minY = h, maxY = -1;

  for (let y = 0; y < h; y += step) {
    const isEdgeY = y < step * 2 || y >= h - step * 2;
    for (let x = 0; x < w; x += step) {
      const a = data[(y * w + x) * 4 + 3];
      total++;
      const isEdge = isEdgeY || x < step * 2 || x >= w - step * 2;
      if (isEdge) edgeTotal++;
      if (a >= 48) {
        fg++;
        if (isEdge) edgeFg++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const fillRatio = total > 0 ? fg / total : 0;
  const edgeRatio = edgeTotal > 0 ? edgeFg / edgeTotal : 0;
  const spanW = maxX >= minX ? (maxX - minX + step) / w : 0;
  const spanH = maxY >= minY ? (maxY - minY + step) / h : 0;

  // 人物・被写体が全く見つからなかった（真っ白／ほぼ透明／ゴミ粒のみ）
  if (fillRatio < 0.015 || (spanW < 0.09 && spanH < 0.09)) {
    return {
      ok: false,
      reason: 'no_subject',
      fillRatio,
      message: '写真から人物（切り抜ける素材）が見つかりませんでした。明るい場所で全身が写った写真をもう一度取り込んでください！'
    };
  }

  // 非透過画像なのに背景分離が全く働かず全面ベタ四角のまま残ってしまったケース
  if (engine !== 'passthrough-png' && fillRatio > 0.94 && edgeRatio > 0.92) {
    return {
      ok: false,
      reason: 'unseparated_bg',
      fillRatio,
      message: '人物と背景をうまく判別できませんでした。人物がはっきり写った写真をもう一度取り込んでください！'
    };
  }

  return { ok: true, fillRatio, spanW, spanH };
}

export async function autoCutoutHuman(file, onProgress) {
  const originalCanvas = await loadPhotoToHighResCanvas(file);

  // VTuberの透過立ち絵PNG・透過イラストは実写AIで削らず、アホ毛・ケモ耳・装飾まで100%無劣化でそのまま保護！
  if (originalCanvas._isPreTransparent) {
    if (onProgress) onProgress('✨ 背景透過PNG（VTuber立ち絵／透過素材）を検出！装飾を削らずそのまま取り込みました！');
    const passthrough = document.createElement('canvas');
    passthrough.width = WORK_SIZE;
    passthrough.height = WORK_SIZE;
    passthrough.getContext('2d').drawImage(originalCanvas, 0, 0);
    return { originalCanvas, cutCanvas: passthrough, maskObj: null, engine: 'passthrough-png' };
  }

  try {
    const maskObj = await segmentHumanFast(originalCanvas, onProgress);
    const cutCanvas = renderConfidenceMaskToCanvas(originalCanvas, maskObj, 40, true);
    return { originalCanvas, cutCanvas, maskObj, engine: 'human-ai' };
  } catch (_) {
    const cutCanvas = await segmentHighDetailAI(originalCanvas, onProgress);
    return { originalCanvas, cutCanvas, maskObj: null, engine: 'hd-ai' };
  }
}

// =========================================================
// 方針A：なめらかマルチリング可変ステッカー白フチ＆黒外枠描画
// =========================================================
function drawDilatedSilhouette(targetCtx, cleanCanvas, radiusPx, fillColor, size) {
  if (radiusPx <= 0.4) return;
  const layer = document.createElement('canvas');
  layer.width = size;
  layer.height = size;
  const lctx = layer.getContext('2d');
  lctx.imageSmoothingEnabled = true;
  lctx.imageSmoothingQuality = 'high';

  const rings = radiusPx > 12 ? [0.42, 0.72, 1.0] : radiusPx > 5 ? [0.55, 1.0] : [1.0];
  for (const ratio of rings) {
    const r = radiusPx * ratio;
    const steps = r > 10 ? 32 : 20;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      lctx.drawImage(cleanCanvas, Math.cos(a) * r, Math.sin(a) * r);
    }
  }
  lctx.drawImage(cleanCanvas, 0, 0);
  lctx.globalCompositeOperation = 'source-in';
  lctx.fillStyle = fillColor;
  lctx.fillRect(0, 0, size, size);
  lctx.globalCompositeOperation = 'source-over';

  targetCtx.drawImage(layer, 0, 0);
  layer.width = 0;
  layer.height = 0;
}

export function addHighResStickerBorder(sourceCanvas, size = STICKER_SIZE, borderOpts = DEFAULT_BORDER_OPTS, options = {}) {
  const normalizeBounds = options?.normalizeBounds !== false;
  const clean = document.createElement('canvas');
  clean.width = size;
  clean.height = size;
  const cctx = clean.getContext('2d');
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = 'high';
  cctx.drawImage(sourceCanvas, 0, 0, size, size);

  // 全5ゲームの公平性＆見切れ防止ガード：
  // 遠すぎる写真や「サイズ・回転」での縮小しすぎ（極小当たり判定）・拡大しすぎ（頭や足の見切れ）を自動補正！
  const probe = cctx.getImageData(0, 0, size, size).data;
  const step = Math.max(2, Math.floor(size / 192));
  let minX = size, minY = size, maxX = -1, maxY = -1;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      if (probe[(y * size + x) * 4 + 3] > 36) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  let normTransform = null;
  if (maxX > minX && maxY > minY) {
    const bw = Math.min(size - minX, maxX - minX + step);
    const bh = Math.min(size - minY, maxY - minY + step);
    const maxSpan = Math.max(bw, bh);
    const minMargin = Math.min(minX, minY, size - 1 - maxX, size - 1 - maxY);
    const tooSmall = maxSpan < size * 0.56;
    const tooEdgeClose = minMargin < size * 0.025 || maxSpan > size * 0.93;
    if (normalizeBounds && (tooSmall || tooEdgeClose)) {
      const targetSpan = tooSmall ? size * 0.64 : size * 0.88;
      const normScale = targetSpan / Math.max(1, maxSpan);
      const dw = bw * normScale;
      const dh = bh * normScale;
      const dx = (size - dw) * 0.5;
      const dy = (size - dh) * 0.5;
      normTransform = { minX, minY, normScale, dx, dy, size };
      const tmp = document.createElement('canvas');
      tmp.width = size;
      tmp.height = size;
      const tctx = tmp.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(clean, minX, minY, bw, bh, dx, dy, dw, dh);
      cctx.clearRect(0, 0, size, size);
      cctx.drawImage(tmp, 0, 0);
      tmp.width = 0;
      tmp.height = 0;
    }
  }

  const scale = size / STICKER_SIZE;
  const whitePx = Math.max(0, Number(borderOpts?.whiteWidth ?? DEFAULT_BORDER_OPTS.whiteWidth)) * scale;
  const outlineMode = borderOpts?.outlineMode || 'thin';
  const darkExtraPx =
    outlineMode === 'bold' ? 5.0 * scale :
    outlineMode === 'thin' ? 1.6 * scale : 0;

  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';

  const totalOuterPx = whitePx + darkExtraPx;
  if (darkExtraPx > 0.2 && totalOuterPx > 0.2) {
    drawDilatedSilhouette(octx, clean, totalOuterPx, '#160d2e', size);
  }
  if (whitePx > 0.2) {
    drawDilatedSilhouette(octx, clean, whitePx, '#ffffff', size);
  }
  octx.drawImage(clean, 0, 0);
  return { out, clean, normTransform };
}

export function renderLiveBorderBackdrop(sourceCanvas, backdropCanvas, borderOpts = DEFAULT_BORDER_OPTS) {
  const bctx = backdropCanvas.getContext('2d');
  bctx.clearRect(0, 0, backdropCanvas.width, backdropCanvas.height);

  const whiteW = Math.max(0, Number(borderOpts?.whiteWidth ?? DEFAULT_BORDER_OPTS.whiteWidth));
  const outlineMode = borderOpts?.outlineMode || 'thin';
  if (whiteW <= 0 && outlineMode === 'none') return;

  const previewSize = 480;
  // ライブプレビュー＆詳細編集スタジオでは cutoutCanvas と厳密に 1:1 の座標へ白フチを重ねる必要があるため、
  // 自動拡大・中央寄せ正規化（normalizeBounds）を無効化して「小さい／端寄り写真の二重重なり」を永久防止！
  const { out, clean } = addHighResStickerBorder(sourceCanvas, previewSize, borderOpts, { normalizeBounds: false });
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = 'high';
  bctx.drawImage(out, 0, 0, backdropCanvas.width, backdropCanvas.height);
  out.width = 0;
  out.height = 0;
  if (clean) {
    clean.width = 0;
    clean.height = 0;
  }
}

// =========================================================
// 標準バランス（合計270pt・各最大100トレードオフ型）ポーズ骨格診断エンジン
// =========================================================
export const STATS_TOTAL_TARGET = 270;
export const STATS_VERSION = 23;

export function analyzePoseStats(cleanSourceCanvas) {
  const probeSize = 220;
  const probe = document.createElement('canvas');
  probe.width = probeSize;
  probe.height = probeSize;
  const pctx = probe.getContext('2d');
  pctx.drawImage(cleanSourceCanvas, 0, 0, probeSize, probeSize);
  const imgData = pctx.getImageData(0, 0, probeSize, probeSize).data;
  probe.width = 0;
  probe.height = 0;

  const xs = [];
  const ys = [];
  let minX = probeSize, maxX = 0, minY = probeSize, maxY = 0;

  for (let y = 0; y < probeSize; y += 2) {
    for (let x = 0; x < probeSize; x += 2) {
      if (imgData[(y * probeSize + x) * 4 + 3] > 40) {
        xs.push(x);
        ys.push(y);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const count = xs.length;
  if (count < 25) {
    const defaultHull = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return { x: Math.cos(a) * 0.5, y: Math.sin(a) * 0.5 };
    });
    return {
      stats: { weight: 68, power: 68, speed: 67, spin: 67 },
      total: STATS_TOTAL_TARGET,
      autoTitle: 'バランスキャラ',
      reason: 'ポーズ骨格から自動計算（バランス型）',
      hull: defaultHull
    };
  }

  let sumX = 0, sumY = 0;
  for (let i = 0; i < count; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const cx = sumX / count;
  const cy = sumY / count;

  const areaPx = count * 4;
  const bw = Math.max(16, maxX - minX + 2);
  const bh = Math.max(16, maxY - minY + 2);
  const rEq = Math.sqrt(areaPx / Math.PI);

  const bboxFill = areaPx / (bw * bh);
  const midY = (minY + maxY) * 0.5;
  let coreHits = 0;
  let lowerHits = 0;
  let inertiaAcc = 0;

  for (let i = 0; i < count; i++) {
    const d = Math.hypot(xs[i] - cx, ys[i] - cy);
    if (d <= rEq * 1.05) coreHits++;
    if (ys[i] >= midY) lowerHits++;
    const dn = d / Math.max(1, rEq);
    inertiaAcc += dn * dn;
  }
  const coreRatio = coreHits / count;
  const lowerMassRatio = lowerHits / count;
  const normInertia = inertiaAcc / count;

  const hull = [];
  const hullRays = 24;
  for (let i = 0; i < hullRays; i++) {
    const ang = (i / hullRays) * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    let bestR = 14;
    for (let r = 14; r < 106; r += 3) {
      const px = Math.round(cx + ca * r);
      const py = Math.round(cy + sa * r);
      if (px >= 0 && px < probeSize && py >= 0 && py < probeSize) {
        if (imgData[(py * probeSize + px) * 4 + 3] > 40) bestR = r;
      }
    }
    hull.push({ x: (ca * bestR) / 110, y: (sa * bestR) / 110 });
  }

  const statRays = 36;
  const rNorm = new Float32Array(statRays);
  let maxSpike = 0;
  for (let i = 0; i < statRays; i++) {
    const ang = (i / statRays) * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    let bestR = 4;
    for (let r = 4; r < 148; r += 2) {
      const px = Math.round(cx + ca * r);
      const py = Math.round(cy + sa * r);
      if (px >= 0 && px < probeSize && py >= 0 && py < probeSize) {
        if (imgData[(py * probeSize + px) * 4 + 3] > 40) bestR = r;
      }
    }
    const rn = bestR / Math.max(1, rEq);
    rNorm[i] = rn;
    if (rn > maxSpike) maxSpike = rn;
  }

  const sortedSpikes = Array.from(rNorm).sort((a, b) => b - a);
  const top3Spike = (sortedSpikes[0] + sortedSpikes[1] + sortedSpikes[2]) / 3;

  let jaggedAcc = 0;
  for (let i = 0; i < statRays; i++) {
    jaggedAcc += Math.abs(rNorm[i] - rNorm[(i + 1) % statRays]);
  }
  const jagged = jaggedAcc / statRays;

  const half = statRays / 2;
  let asymAcc = 0;
  for (let i = 0; i < half; i++) {
    asymAcc += Math.abs(rNorm[i] - rNorm[i + half]);
  }
  const asym = asymAcc / half;

  const aspect = Math.max(bw / bh, bh / bw);
  const widthRatio = bw / bh;

  const rawWeight =
    (bboxFill - 0.25) * 120 +
    (lowerMassRatio - 0.46) * 170 +
    Math.min(1.25, widthRatio) * 32 +
    (coreRatio - 0.55) * 65;

  const rawPower =
    (top3Spike - 1.30) * 58 +
    asym * 88 +
    (maxSpike - 1.45) * 30;

  const isCannonball = Math.max(0, 0.88 - Math.abs(aspect - 1.0)) * Math.max(0, coreRatio - 0.72) * 210;
  const slenderStream = Math.max(0, aspect - 1.25) * 62;
  const wideDragPenalty = Math.max(0, widthRatio - 0.72) * Math.max(0, lowerMassRatio - 0.50) * 240;
  const rawSpeed = 38 + slenderStream + isCannonball - jagged * 55 - wideDragPenalty;

  const rawSpin =
    (normInertia - 0.52) * 76 +
    jagged * 175 -
    Math.max(0, coreRatio - 0.75) * 60;

  const raws = [rawWeight, rawPower, rawSpeed, rawSpin];
  const mean = (raws[0] + raws[1] + raws[2] + raws[3]) / 4;
  const variance = raws.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / 4;
  const std = Math.max(7.0, Math.sqrt(variance));

  // 個性重視バランス (spread 24.5, range 22..100, exact sum 270)
  const baseMean = STATS_TOTAL_TARGET / 4; // 67.5
  const spread = 24.5;
  const lo = 22, hi = 100;

  const zScores = raws.map((r) => (r - mean) / std);
  let vals = zScores.map((z) => {
    const s = baseMean + z * spread;
    return Math.round(Math.max(lo, Math.min(hi, s)));
  });

  // 上限100・下限22を守りながら合計を厳密に STATS_TOTAL_TARGET (270) へ揃える
  const orderAsc = [0, 1, 2, 3].sort((a, b) => zScores[a] - zScores[b]);
  const orderDesc = [...orderAsc].reverse();
  for (let guard = 0; guard < 120; guard++) {
    const curSum = vals[0] + vals[1] + vals[2] + vals[3];
    const diff = STATS_TOTAL_TARGET - curSum;
    if (diff === 0) break;
    const step = diff > 0 ? 1 : -1;
    const order = diff > 0 ? orderDesc : orderAsc;
    let moved = false;
    for (const idx of order) {
      const next = vals[idx] + step;
      if (next >= lo && next <= hi) {
        vals[idx] = next;
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }

  const stats = {
    weight: vals[0],
    power: vals[1],
    speed: vals[2],
    spin: vals[3]
  };
  const total = stats.weight + stats.power + stats.speed + stats.spin;

  let domIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (vals[i] > vals[domIdx]) domIdx = i;
  }

  // バカゲー感満載の「クセ強二つ名＆バラエティ番組風ツッコミ寸評」（姿勢の数値シードから決定的に選出）
  const seedHash = Math.abs(Math.round(vals[0] * 7 + vals[1] * 13 + vals[2] * 19 + vals[3] * 29));
  const funnyTitlePools = [
    ['腰に爆弾を抱える重戦車', '動かざること冷蔵庫のごとし', '重力に愛されすぎたキャラ', '四股踏み横綱モンスター'],
    ['当たり判定だけ一人前', '歩く凶器（物理）', 'リーチの暴力・関節無視', 'タンスの角より痛いキャラ'],
    ['絶妙にダサい音速弾丸', '空気抵抗ゼロのペラキャラ', 'ブレーキ壊れた突撃魚雷', '作画崩壊スピードスター'],
    ['歩く放送事故スピナー', '手足バタバタ扇風機キャラ', '遠心力で脳みそシェイク', '目が回る大車輪ポーズ']
  ];
  const funnyReasons = [
    '【バラエティ骨格診断】下半身の圧が異常！ちょっとやそっとじゃ吹っ飛ばないWEIGHT特化の重戦車ボディ！',
    '【バラエティ骨格診断】突き出た手足が完全に凶器！触れた相手を無理やり弾き飛ばすPOWER特化シルエット！',
    '【バラエティ骨格診断】無駄のない（？）シュールな流線型！摩擦を無視してカッ飛ぶSPEED特化フォルム！',
    '【バラエティ骨格診断】手足の広がりが扇風機レベル！ぶつかるたびゴロゴロ巻き込むROLL特化の遠心力お化け！'
  ];
  const pool = funnyTitlePools[domIdx] || funnyTitlePools[0];
  const pickedTitle = pool[seedHash % pool.length];

  return {
    stats,
    total,
    autoTitle: pickedTitle,
    reason: funnyReasons[domIdx],
    hull
  };
}

function releaseTempCanvas(cv) {
  if (cv && typeof cv.getContext === 'function') {
    cv.width = 0;
    cv.height = 0;
  }
}

const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i;
const MAX_SAFE_IMAGE_DIM = 4096;

export function isSafeImageSource(src) {
  if (typeof src !== 'string') return false;
  const s = src.trim();
  if (!s) return false;
  if (RASTER_DATA_URL_RE.test(s)) return true;
  if (s.startsWith('blob:')) return true;
  // 同一オリジン相対パスのみ許可（プロトコル相対 //evil.example や外部 http(s):// トラッカーを遮断）
  if (s.startsWith('/') && !s.startsWith('//') && !s.includes('\\')) return true;
  return false;
}

function sanitizeShortText(val, fallback = '', maxLen = 24) {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizeFighterStats(rawStats, fallback = { weight: 68, power: 68, speed: 67, spin: 67 }) {
  if (!rawStats || typeof rawStats !== 'object') return fallback;
  const clampStat = (v, fb) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fb;
    return Math.max(1, Math.min(100, Math.round(n)));
  };
  return {
    weight: clampStat(rawStats.weight, fallback.weight),
    power: clampStat(rawStats.power, fallback.power),
    speed: clampStat(rawStats.speed, fallback.speed),
    spin: clampStat(rawStats.spin, fallback.spin)
  };
}

export function sanitizeFighterHull(rawHull) {
  if (!Array.isArray(rawHull) || rawHull.length < 3) return null;
  const out = [];
  const cap = Math.min(64, rawHull.length);
  for (let i = 0; i < cap; i++) {
    const pt = rawHull[i];
    if (!pt || typeof pt !== 'object') continue;
    const x = Number(pt.x);
    const y = Number(pt.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({
      x: Math.max(-2048, Math.min(2048, x)),
      y: Math.max(-2048, Math.min(2048, y))
    });
  }
  return out.length >= 3 ? out : null;
}

export function createPersistentImage(dataUrl) {
  if (!isSafeImageSource(dataUrl)) return null;
  const img = new Image();
  img.decoding = 'sync';
  img.src = dataUrl;
  return img;
}

async function decodeImageFromUrl(dataUrl) {
  if (!isSafeImageSource(dataUrl)) return null;
  const img = new Image();
  img.src = dataUrl;
  try {
    await img.decode();
  } catch (_) {
    await new Promise((resolve) => {
      if (img.complete) return resolve();
      img.onload = resolve;
      img.onerror = resolve;
    });
  }
  if ((img.naturalWidth || 0) > MAX_SAFE_IMAGE_DIM || (img.naturalHeight || 0) > MAX_SAFE_IMAGE_DIM) {
    console.warn('[Cutout] Rejected oversized image dimensions:', img.naturalWidth, img.naturalHeight);
    return null;
  }
  return img;
}

export function getFighterDrawable(fighter, useHurt = false) {
  if (!fighter) return null;
  if (fighter.isSilhouetteMasked) {
    return buildMysterySilhouetteCanvas(fighter);
  }
  if (useHurt) {
    if (fighter.hurtImg && fighter.hurtImg.complete && fighter.hurtImg.naturalWidth > 0) {
      return fighter.hurtImg;
    }
    if (fighter.hurtDataUrl && !fighter.hurtImg) {
      fighter.hurtImg = createPersistentImage(fighter.hurtDataUrl);
      if (fighter.hurtImg.complete && fighter.hurtImg.naturalWidth > 0) return fighter.hurtImg;
    }
    if (fighter.hurtCanvas && fighter.hurtCanvas.width > 0) {
      return fighter.hurtCanvas;
    }
  }
  if (fighter.img && fighter.img.complete && fighter.img.naturalWidth > 0) {
    return fighter.img;
  }
  if (fighter.dataUrl && !fighter.img) {
    fighter.img = createPersistentImage(fighter.dataUrl);
    if (fighter.img.complete && fighter.img.naturalWidth > 0) return fighter.img;
  }
  if (fighter.canvas && fighter.canvas.width > 0) {
    return fighter.canvas;
  }
  return fighter.img || fighter.canvas || null;
}

export function getFighterCleanDrawable(fighter) {
  if (!fighter) return null;
  if (fighter.isSilhouetteMasked) return getFighterDrawable(fighter, false);
  if (fighter.cleanImg && fighter.cleanImg.complete && fighter.cleanImg.naturalWidth > 0) {
    return fighter.cleanImg;
  }
  if (fighter.cleanDataUrl && !fighter.cleanImg) {
    fighter.cleanImg = createPersistentImage(fighter.cleanDataUrl);
    if (fighter.cleanImg.complete && fighter.cleanImg.naturalWidth > 0) return fighter.cleanImg;
  }
  if (fighter.cleanCanvas && fighter.cleanCanvas.width > 0) {
    return fighter.cleanCanvas;
  }
  return getFighterDrawable(fighter, false);
}

function attachDecodedImageSwap(fighter, keyImg, keyCanvas, tempCanvas) {
  const img = fighter[keyImg];
  if (!img) return;
  const swap = () => {
    if (img.naturalWidth > 0) {
      fighter[keyCanvas] = img;
      if (tempCanvas && tempCanvas !== img) releaseTempCanvas(tempCanvas);
    }
  };
  if (img.complete && img.naturalWidth > 0) {
    swap();
  } else {
    img.onload = swap;
  }
}

export function normalizeFaceBoxForSticker(rawFace, normTransform = null, cleanCanvas = null) {
  let nx = null;
  let ny = null;
  let nr = null;
  if (rawFace && typeof rawFace.x === 'number' && typeof rawFace.y === 'number') {
    if (rawFace.normalized) {
      nx = rawFace.x;
      ny = rawFace.y;
      nr = typeof rawFace.r === 'number' ? rawFace.r : 0.075;
    } else {
      nx = rawFace.x / WORK_SIZE;
      ny = rawFace.y / WORK_SIZE;
      nr = (typeof rawFace.r === 'number' ? rawFace.r : 78) / WORK_SIZE;
    }
    if (normTransform && normTransform.size > 0) {
      const sz = normTransform.size;
      nx = (normTransform.dx + (nx * sz - normTransform.minX) * normTransform.normScale) / sz;
      ny = (normTransform.dy + (ny * sz - normTransform.minY) * normTransform.normScale) / sz;
      nr = nr * normTransform.normScale;
    }
  } else if (cleanCanvas) {
    const est = estimateHeadFromSilhouette(cleanCanvas);
    if (est) {
      nx = est.x / WORK_SIZE;
      ny = est.y / WORK_SIZE;
      nr = est.r / WORK_SIZE;
    }
  }
  if (nx === null || ny === null) return null;
  const outBox = {
    x: Math.round(Math.max(0.05, Math.min(0.95, nx)) * 1000) / 1000,
    y: Math.round(Math.max(0.05, Math.min(0.85, ny)) * 1000) / 1000,
    r: Math.round(Math.max(0.045, Math.min(0.20, nr || 0.075)) * 1000) / 1000,
    normalized: true
  };
  if (rawFace && typeof rawFace.angleDeg === 'number' && Number.isFinite(rawFace.angleDeg)) {
    outBox.angleDeg = Math.round(Math.max(-35, Math.min(35, rawFace.angleDeg)) * 10) / 10;
  }
  if (rawFace && typeof rawFace.eyeOffsetY === 'number' && Number.isFinite(rawFace.eyeOffsetY)) {
    outBox.eyeOffsetY = Math.round(Math.max(-0.36, Math.min(0.18, rawFace.eyeOffsetY)) * 100) / 100;
  }
  return outBox;
}

export function buildStickerAndStats(sourceCanvas, opts = {}) {
  const prefs = loadSavedStylePrefs();
  const borderOpts = opts.borderOpts || {
    whiteWidth: prefs.whiteWidth,
    outlineMode: prefs.outlineMode
  };

  const { out, clean, normTransform } = addHighResStickerBorder(sourceCanvas, STICKER_SIZE, borderOpts);
  const faceBox = normalizeFaceBoxForSticker(opts.faceBox || null, normTransform, clean);
  const dataUrl = out.toDataURL('image/png');
  const cleanDataUrl = clean.toDataURL('image/png');
  const analysis = analyzePoseStats(clean);

  let hurtTemp = null;
  let hurtDataUrl = null;
  let cleanHurtTemp = null;
  let cleanHurtDataUrl = null;

  if (opts.hurtSourceCanvas) {
    const hRes = addHighResStickerBorder(opts.hurtSourceCanvas, STICKER_SIZE, borderOpts);
    hurtTemp = hRes.out;
    hurtDataUrl = hurtTemp.toDataURL('image/png');
    cleanHurtTemp = hRes.clean;
    cleanHurtDataUrl = cleanHurtTemp.toDataURL('image/png');
  }

  const title = (opts.customTitle && opts.customTitle.trim()) ? opts.customTitle.trim() : analysis.autoTitle;

  const fighter = {
    id: opts.id || `f_${Date.now()}_${Math.floor(Math.random() * 9999)}`,
    img: createPersistentImage(dataUrl),
    canvas: out,
    dataUrl,
    cleanImg: createPersistentImage(cleanDataUrl),
    cleanCanvas: clean,
    cleanDataUrl,
    hurtImg: hurtDataUrl ? createPersistentImage(hurtDataUrl) : null,
    hurtCanvas: hurtTemp,
    hurtDataUrl,
    cleanHurtImg: cleanHurtDataUrl ? createPersistentImage(cleanHurtDataUrl) : null,
    cleanHurtCanvas: cleanHurtTemp,
    cleanHurtDataUrl,
    borderOpts,
    borderStyleVersion: BORDER_STYLE_VERSION,
    poseReason: analysis.reason,
    hull: analysis.hull,
    stats: analysis.stats,
    statsVersion: STATS_VERSION,
    title,
    quips: sanitizeFighterQuips(opts.quips, Math.floor(Math.random() * 100)),
    faceBox: faceBox || null,
    censorMeta: opts.censorMeta ? { ...opts.censorMeta } : null,
    allowShare: opts.allowShare !== false
  };

  attachDecodedImageSwap(fighter, 'img', 'canvas', out);
  attachDecodedImageSwap(fighter, 'cleanImg', 'cleanCanvas', clean);
  if (hurtTemp) attachDecodedImageSwap(fighter, 'hurtImg', 'hurtCanvas', hurtTemp);
  if (cleanHurtTemp) attachDecodedImageSwap(fighter, 'cleanHurtImg', 'cleanHurtCanvas', cleanHurtTemp);

  return fighter;
}

export function restyleExistingFighter(fighter, newBorderOpts) {
  const borderOpts = newBorderOpts || fighter.borderOpts || DEFAULT_BORDER_OPTS;
  const cleanSrc = getFighterCleanDrawable(fighter);

  if (cleanSrc) {
    const { out, clean } = addHighResStickerBorder(cleanSrc, STICKER_SIZE, borderOpts);
    const nextUrl = out.toDataURL('image/png');
    fighter.dataUrl = nextUrl;
    fighter.img = createPersistentImage(nextUrl);
    fighter.canvas = out;
    attachDecodedImageSwap(fighter, 'img', 'canvas', out);

    const analysis = analyzePoseStats(clean);
    fighter.stats = analysis.stats;
    fighter.statsVersion = STATS_VERSION;
    fighter.hull = analysis.hull;
    fighter.poseReason = analysis.reason;
    releaseTempCanvas(clean);

    const cleanHurtSrc =
      (fighter.cleanHurtImg && fighter.cleanHurtImg.complete && fighter.cleanHurtImg.naturalWidth > 0)
        ? fighter.cleanHurtImg
        : fighter.cleanHurtCanvas;
    if (cleanHurtSrc) {
      const hRes = addHighResStickerBorder(cleanHurtSrc, STICKER_SIZE, borderOpts);
      const nextHurtUrl = hRes.out.toDataURL('image/png');
      fighter.hurtDataUrl = nextHurtUrl;
      fighter.hurtImg = createPersistentImage(nextHurtUrl);
      fighter.hurtCanvas = hRes.out;
      attachDecodedImageSwap(fighter, 'hurtImg', 'hurtCanvas', hRes.out);
      releaseTempCanvas(hRes.clean);
    }
  }

  fighter.borderOpts = { ...borderOpts };
  fighter.borderStyleVersion = BORDER_STYLE_VERSION;
  return fighter;
}

const POSES = [
  {
    title: '手足バタバタ風車',
    draw: (ctx) => {
      ctx.scale(3.49, 3.49);
      ctx.fillStyle = '#ffcf99'; ctx.beginPath(); ctx.arc(110, 44, 21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#39c5ff';
      ctx.fillRect(92, 66, 36, 64);
      ctx.beginPath(); ctx.moveTo(92, 72); ctx.lineTo(20, 30); ctx.lineTo(30, 48); ctx.lineTo(92, 88); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(128, 72); ctx.lineTo(200, 30); ctx.lineTo(190, 48); ctx.lineTo(128, 88); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(95, 126); ctx.lineTo(42, 202); ctx.lineTo(60, 208); ctx.lineTo(108, 130); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(125, 126); ctx.lineTo(178, 202); ctx.lineTo(160, 208); ctx.lineTo(112, 130); ctx.closePath(); ctx.fill();
    }
  },
  {
    title: '四股踏み重戦車',
    draw: (ctx) => {
      ctx.scale(3.49, 3.49);
      ctx.fillStyle = '#ffcf99'; ctx.beginPath(); ctx.arc(110, 56, 23, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff6b4a';
      ctx.beginPath(); ctx.ellipse(110, 118, 48, 42, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(42, 92, 136, 24);
      ctx.fillRect(46, 138, 38, 58);
      ctx.fillRect(136, 138, 38, 58);
    }
  },
  {
    title: '必殺ストライカー',
    draw: (ctx) => {
      ctx.scale(3.49, 3.49);
      ctx.fillStyle = '#ffcf99'; ctx.beginPath(); ctx.arc(82, 56, 21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#6be875';
      ctx.save(); ctx.translate(92, 110); ctx.rotate(-0.25); ctx.fillRect(-18, -32, 36, 64); ctx.restore();
      ctx.beginPath(); ctx.moveTo(102, 112); ctx.lineTo(212, 86); ctx.lineTo(215, 108); ctx.lineTo(104, 136); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(76, 136); ctx.lineTo(50, 178); ctx.lineTo(68, 184); ctx.lineTo(92, 142); ctx.closePath(); ctx.fill();
    }
  },
  {
    title: '音速ピーン直立マン',
    eyeY: 36,
    draw: (ctx) => {
      ctx.scale(3.49, 3.49);
      // 超スリム＆左右対称の直立ロケットポーズ（SPEED 100特化 → S-3 超加速ミラージュ反射弾！）
      ctx.fillStyle = '#ffcf99'; ctx.beginPath(); ctx.arc(110, 34, 18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffe047';
      ctx.beginPath();
      ctx.roundRect(91, 52, 38, 78, 14);
      ctx.fill();
      // ピタッと体に閉じた両腕
      ctx.fillStyle = '#00d2ff';
      ctx.beginPath();
      ctx.roundRect(84, 58, 10, 56, 5);
      ctx.roundRect(126, 58, 10, 56, 5);
      ctx.fill();
      // ピーンと揃えた細長い両脚
      ctx.fillStyle = '#0095ff';
      ctx.beginPath();
      ctx.roundRect(94, 126, 14, 84, 6);
      ctx.roundRect(112, 126, 14, 84, 6);
      ctx.fill();
    }
  }
];

export const STARTER_ROSTER = [
  {
    index: 0,
    title: '手足バタバタ風車',
    imgUrl: '/assets/starters/starter_roll.png',
    hurtImgUrl: '/assets/starters/presets/roll_hurt.png',
    bodyFace: { x: 0.495, y: 0.195, r: 0.068, normalized: true },
    hurtFace: { x: 0.498, y: 0.148, r: 0.072, normalized: true },
    actionImgUrls: {
      punch: '/assets/starters/presets/roll_punch.png',
      kick: '/assets/starters/presets/roll_kick.png',
      guard: '/assets/starters/presets/roll_guard.png',
      upper: '/assets/starters/presets/roll_upper.png',
      throw: '/assets/starters/presets/roll_throw.png',
      sp: '/assets/starters/presets/roll_sp.png'
    },
    dominantStat: 'spin',
    reason: '【バラエティ骨格診断】大の字ジャンプの広がりが扇風機レベル！ぶつかるたびゴロゴロ巻き込むROLL特化の遠心力お化け！',
    quips: PRO_WRESTLING_PRESETS.heel
  },
  {
    index: 1,
    title: '四股踏み重戦車',
    imgUrl: '/assets/starters/starter_weight.png',
    hurtImgUrl: '/assets/starters/presets/weight_hurt.png',
    bodyFace: { x: 0.500, y: 0.180, r: 0.088, normalized: true },
    hurtFace: { x: 0.556, y: 0.152, r: 0.082, normalized: true },
    actionImgUrls: {
      punch: '/assets/starters/presets/weight_punch.png',
      kick: '/assets/starters/presets/weight_kick.png',
      guard: '/assets/starters/presets/weight_guard.png',
      upper: '/assets/starters/presets/weight_upper.png',
      throw: '/assets/starters/presets/weight_throw.png',
      sp: '/assets/starters/presets/weight_sp.png'
    },
    dominantStat: 'weight',
    reason: '【バラエティ骨格診断】どっしり四股踏みの圧が異常！ちょっとやそっとじゃ吹っ飛ばないWEIGHT特化の重戦車ボディ！',
    quips: PRO_WRESTLING_PRESETS.king
  },
  {
    index: 2,
    title: '必殺ストライカー',
    imgUrl: '/assets/starters/starter_power.png',
    hurtImgUrl: '/assets/starters/presets/power_hurt.png',
    bodyFace: { x: 0.260, y: 0.145, r: 0.072, normalized: true },
    hurtFace: { x: 0.460, y: 0.140, r: 0.072, normalized: true },
    actionImgUrls: {
      punch: '/assets/starters/presets/power_punch.png',
      kick: '/assets/starters/presets/power_kick.png',
      guard: '/assets/starters/presets/power_guard.png',
      upper: '/assets/starters/presets/power_upper.png',
      throw: '/assets/starters/presets/power_throw.png',
      sp: '/assets/starters/presets/power_sp.png'
    },
    dominantStat: 'power',
    reason: '【バラエティ骨格診断】突き出た横蹴りが完全に凶器！触れた相手をギミックごと弾き飛ばすPOWER特化シルエット！',
    quips: PRO_WRESTLING_PRESETS.comedian
  },
  {
    index: 3,
    title: '音速ピーン直立マン',
    imgUrl: '/assets/starters/starter_speed.png',
    hurtImgUrl: '/assets/starters/presets/speed_hurt.png',
    bodyFace: { x: 0.500, y: 0.145, r: 0.068, normalized: true },
    hurtFace: { x: 0.468, y: 0.145, r: 0.070, normalized: true },
    actionImgUrls: {
      punch: '/assets/starters/presets/speed_punch.png',
      kick: '/assets/starters/presets/speed_kick.png',
      guard: '/assets/starters/presets/speed_guard.png',
      upper: '/assets/starters/presets/speed_upper.png',
      throw: '/assets/starters/presets/speed_throw.png',
      sp: '/assets/starters/presets/speed_sp.png'
    },
    dominantStat: 'speed',
    reason: '【バラエティ骨格診断】空気抵抗ゼロの真顔ピーン直立！壁反射でカッ飛ぶSPEED特化の超音速フォルム！',
    quips: PRO_WRESTLING_PRESETS.listener
  }
];

function ensureDominantStarterStat(stats, domKey) {
  if (!stats || !domKey) return stats;
  const keys = ['weight', 'power', 'speed', 'spin'];
  const s = {
    weight: Number(stats.weight) || 65,
    power: Number(stats.power) || 65,
    speed: Number(stats.speed) || 65,
    spin: Number(stats.spin) || 65
  };
  const others = keys.filter((k) => k !== domKey);
  const maxOther = Math.max(...others.map((k) => s[k]));
  if (s[domKey] > maxOther + 4) return s;

  const targetTotal = s.weight + s.power + s.speed + s.spin;
  const desiredDom = Math.min(98, Math.max(86, maxOther + 8));
  let diff = desiredDom - s[domKey];
  s[domKey] = desiredDom;
  while (diff > 0) {
    others.sort((a, b) => s[b] - s[a]);
    let took = false;
    for (const k of others) {
      if (s[k] > 38) {
        s[k]--;
        diff--;
        took = true;
        break;
      }
    }
    if (!took) break;
  }
  const finalSum = s.weight + s.power + s.speed + s.spin;
  if (finalSum !== targetTotal) {
    const k = others[0];
    s[k] = Math.max(38, Math.min(95, s[k] + (targetTotal - finalSum)));
  }
  return s;
}

export async function generateStarterFighterAsync(index = 0) {
  const entry = STARTER_ROSTER[Math.abs(index) % STARTER_ROSTER.length];
  try {
    const [loadedImg, loadedHurtImg] = await Promise.all([
      decodeImageFromUrl(entry.imgUrl),
      entry.hurtImgUrl ? decodeImageFromUrl(entry.hurtImgUrl).catch(() => null) : Promise.resolve(null)
    ]);
    if (!loadedImg || (loadedImg.naturalWidth || 0) < 32) {
      throw new Error('Starter image decode failed');
    }
    const raw = document.createElement('canvas');
    raw.width = STICKER_SIZE;
    raw.height = STICKER_SIZE;
    const rctx = raw.getContext('2d');
    rctx.imageSmoothingEnabled = true;
    rctx.imageSmoothingQuality = 'high';
    rctx.drawImage(loadedImg, 0, 0, STICKER_SIZE, STICKER_SIZE);

    let hurtRaw = null;
    if (loadedHurtImg && (loadedHurtImg.naturalWidth || 0) >= 32) {
      if (entry.bodyFace && entry.hurtFace) {
        // v14.9 顔だけ変顔仕様：元の立ち絵ボディの顔の位置だけに変顔パーツを滑らかに合成！
        const faceOval = extractFaceOvalCanvas(loadedHurtImg, entry.hurtFace, 256);
        hurtRaw = composeBodyWithHurtFace(raw, faceOval, entry.bodyFace);
        releaseTempCanvas(faceOval);
      } else {
        hurtRaw = document.createElement('canvas');
        hurtRaw.width = STICKER_SIZE;
        hurtRaw.height = STICKER_SIZE;
        const hctx = hurtRaw.getContext('2d');
        hctx.imageSmoothingEnabled = true;
        hctx.imageSmoothingQuality = 'high';
        hctx.drawImage(loadedHurtImg, 0, 0, STICKER_SIZE, STICKER_SIZE);
      }
    }

    const built = buildStickerAndStats(raw, {
      customTitle: entry.title,
      quips: entry.quips,
      hurtSourceCanvas: hurtRaw,
      faceBox: entry.bodyFace || null
    });
    releaseTempCanvas(raw);
    if (hurtRaw) releaseTempCanvas(hurtRaw);
    built.stats = ensureDominantStarterStat(built.stats, entry.dominantStat);
    built.poseReason = entry.reason;
    built.starterPhotoVersion = STARTER_PHOTO_VERSION;

    // プリセット4体すべてに公式カスタム技ポーズ6種（GAME 03 格ゲー用）を並列プリロード＆ステッカー化！
    if (entry.actionImgUrls) {
      built.actionDataUrls = {};
      built.actionImgs = {};
      await Promise.all(ACTION_POSE_KEYS.map(async (actKey) => {
        const url = entry.actionImgUrls[actKey];
        if (!url) return;
        try {
          const actImg = await decodeImageFromUrl(url);
          if (actImg && (actImg.naturalWidth || 0) >= 32) {
            const actRaw = document.createElement('canvas');
            actRaw.width = 512;
            actRaw.height = 512;
            const actx = actRaw.getContext('2d');
            actx.imageSmoothingEnabled = true;
            actx.imageSmoothingQuality = 'high';
            actx.drawImage(actImg, 0, 0, 512, 512);
            const st = await buildActionPoseSticker(actRaw);
            releaseTempCanvas(actRaw);
            built.actionDataUrls[actKey] = st.dataUrl;
            built.actionImgs[actKey] = st.img;
          }
        } catch (_) { /* ignore */ }
      }));
    }
    return built;
  } catch (_) {
    const fb = generateSamplePoseCanvas(index);
    fb.stats = ensureDominantStarterStat(fb.stats, entry.dominantStat);
    fb.poseReason = entry.reason;
    return fb;
  }
}

export function generateSamplePoseCanvas(index = 0) {
  const pose = POSES[index % POSES.length];
  const raw = document.createElement('canvas');
  raw.width = STICKER_SIZE;
  raw.height = STICKER_SIZE;
  const rctx = raw.getContext('2d');
  rctx.save();
  pose.draw(rctx);
  const ey = pose.eyeY ?? 48;
  rctx.fillStyle = '#160d2e';
  rctx.beginPath(); rctx.arc(103, ey, 3.5, 0, Math.PI * 2); rctx.arc(117, ey, 3.5, 0, Math.PI * 2); rctx.fill();
  rctx.restore();
  const samplePresetOrder = [
    PRO_WRESTLING_PRESETS.heel,
    PRO_WRESTLING_PRESETS.king,
    PRO_WRESTLING_PRESETS.comedian,
    PRO_WRESTLING_PRESETS.listener
  ];
  const built = buildStickerAndStats(raw, { customTitle: pose.title, quips: samplePresetOrder[index % samplePresetOrder.length] });
  releaseTempCanvas(raw);
  return built;
}

export const ACTION_POSE_KEYS = ['punch', 'kick', 'guard', 'upper', 'throw', 'sp'];

export async function buildActionPoseSticker(sourceCanvas, borderOpts = DEFAULT_BORDER_OPTS) {
  const { out, clean } = addHighResStickerBorder(sourceCanvas, 512, borderOpts);
  const dataUrl = out.toDataURL('image/png');
  releaseTempCanvas(out);
  if (clean) releaseTempCanvas(clean);
  const img = await decodeImageFromUrl(dataUrl);
  return { dataUrl, img };
}

export function getFighterActionDrawable(fighter, actionKey) {
  if (!fighter || !actionKey) return null;
  if (fighter.isSilhouetteMasked) return null;
  const img = fighter.actionImgs?.[actionKey];
  if (img && img.complete && img.naturalWidth > 0) return img;
  return null;
}

export async function deserializeFighter(rawObj) {
  const obj = (rawObj && typeof rawObj === 'object') ? rawObj : {};
  const rawActions = (obj.actionDataUrls && typeof obj.actionDataUrls === 'object') ? obj.actionDataUrls : {};
  const safeDataUrl = isSafeImageSource(obj.dataUrl) ? obj.dataUrl : null;
  const safeCleanDataUrl = isSafeImageSource(obj.cleanDataUrl) ? obj.cleanDataUrl : null;
  const safeHurtDataUrl = isSafeImageSource(obj.hurtDataUrl) ? obj.hurtDataUrl : null;
  const safeCleanHurtDataUrl = isSafeImageSource(obj.cleanHurtDataUrl) ? obj.cleanHurtDataUrl : null;
  const [img, cleanImg, hurtImg, cleanHurtImg, ...decodedActionImgs] = await Promise.all([
    decodeImageFromUrl(safeDataUrl),
    safeCleanDataUrl ? decodeImageFromUrl(safeCleanDataUrl) : Promise.resolve(null),
    safeHurtDataUrl ? decodeImageFromUrl(safeHurtDataUrl) : Promise.resolve(null),
    safeCleanHurtDataUrl ? decodeImageFromUrl(safeCleanHurtDataUrl) : Promise.resolve(null),
    ...ACTION_POSE_KEYS.map((k) => (isSafeImageSource(rawActions[k]) ? decodeImageFromUrl(rawActions[k]) : Promise.resolve(null)))
  ]);
  const actionDataUrls = {};
  const actionImgs = {};
  ACTION_POSE_KEYS.forEach((k, idx) => {
    const okUrl = isSafeImageSource(rawActions[k]) && decodedActionImgs[idx] ? rawActions[k] : null;
    actionDataUrls[k] = okUrl;
    actionImgs[k] = decodedActionImgs[idx] || null;
  });

  let stats = obj.stats ? sanitizeFighterStats(obj.stats, null) : null;
  let hull = sanitizeFighterHull(obj.hull);
  let poseReason = sanitizeShortText(obj.poseReason, '', 120);
  let autoTitle = sanitizeShortText(obj.title, '', 24);

  if (obj.statsVersion !== STATS_VERSION || !stats || !hull || !poseReason) {
    const analysis = analyzePoseStats(cleanImg || img);
    if (obj.statsVersion !== STATS_VERSION || !stats) stats = sanitizeFighterStats(analysis.stats);
    if (!hull) hull = sanitizeFighterHull(analysis.hull) || analysis.hull;
    if (!poseReason) poseReason = analysis.reason;
    if (!autoTitle) autoTitle = analysis.autoTitle;
  }

  let resolvedFaceBox = (
    obj.faceBox &&
    typeof obj.faceBox === 'object' &&
    Number.isFinite(obj.faceBox.x) &&
    Number.isFinite(obj.faceBox.y) &&
    Number.isFinite(obj.faceBox.r)
  )
    ? {
        x: Math.max(0, Math.min(1, Number(obj.faceBox.x))),
        y: Math.max(0, Math.min(1, Number(obj.faceBox.y))),
        r: Math.max(0.02, Math.min(0.6, Number(obj.faceBox.r))),
        normalized: true
      }
    : null;
  if (!resolvedFaceBox && (cleanImg || img)) {
    resolvedFaceBox = normalizeFaceBoxForSticker(null, null, cleanImg || img);
  }

  const fighter = {
    id: sanitizeShortText(obj.id, `f_${Date.now()}`, 64),
    img,
    canvas: img,
    dataUrl: img ? safeDataUrl : null,
    cleanImg,
    cleanCanvas: cleanImg,
    cleanDataUrl: cleanImg ? safeCleanDataUrl : null,
    hurtImg,
    hurtCanvas: hurtImg,
    hurtDataUrl: hurtImg ? safeHurtDataUrl : null,
    cleanHurtImg,
    cleanHurtCanvas: cleanHurtImg,
    cleanHurtDataUrl: cleanHurtImg ? safeCleanHurtDataUrl : null,
    actionDataUrls,
    actionImgs,
    borderOpts: (obj.borderOpts && typeof obj.borderOpts === 'object') ? { ...obj.borderOpts } : { ...DEFAULT_BORDER_OPTS },
    borderStyleVersion: Number.isFinite(Number(obj.borderStyleVersion)) ? Number(obj.borderStyleVersion) : 1,
    starterPhotoVersion: Number.isFinite(Number(obj.starterPhotoVersion)) ? Math.max(0, Math.floor(Number(obj.starterPhotoVersion))) : 0,
    poseReason: poseReason || 'ポーズ骨格から自動計算（バランス型）',
    hull,
    stats,
    statsVersion: STATS_VERSION,
    title: autoTitle || 'マイキャラ',
    quips: sanitizeFighterQuips(obj.quips, (stats?.power || 60) + (stats?.spin || 60)),
    faceBox: resolvedFaceBox,
    censorMeta: (obj.censorMeta && typeof obj.censorMeta === 'object' && !Array.isArray(obj.censorMeta)) ? { ...obj.censorMeta } : null,
    allowShare: obj.allowShare !== false
  };

  // 旧太め白フチで保存されたキャラは、元画像(cleanImg)から最新の極薄白フチへ自動更新！
  if (cleanImg && fighter.borderStyleVersion !== BORDER_STYLE_VERSION) {
    restyleExistingFighter(fighter, DEFAULT_BORDER_OPTS);
  }
  return fighter;
}

export function getFighterInkStamp(fighter) {
  if (!fighter) return null;
  if (fighter._inkStampCanvas && fighter._inkStampCanvas.width > 0) {
    return fighter._inkStampCanvas;
  }
  const src = getFighterCleanDrawable(fighter) || getFighterDrawable(fighter, false);
  if (!src) return null;
  const sw = src.naturalWidth || src.width || 0;
  if (sw <= 0) return null;

  const sz = 144;
  const cv = document.createElement('canvas');
  cv.width = sz;
  cv.height = sz;
  const c = cv.getContext('2d');
  c.drawImage(src, 0, 0, sz, sz);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = '#2b2347'; // 魚拓・墨スタンプ風カラー
  c.fillRect(0, 0, sz, sz);
  c.globalCompositeOperation = 'source-over';
  fighter._inkStampCanvas = cv;
  return cv;
}

export function buildMysterySilhouetteCanvas(fighter) {
  if (!fighter) return null;
  if (fighter._silhouetteImg && fighter._silhouetteImg.complete && fighter._silhouetteImg.naturalWidth > 0) {
    return fighter._silhouetteImg;
  }
  if (fighter._silhouetteCanvas && fighter._silhouetteCanvas.width > 0) {
    return fighter._silhouetteCanvas;
  }
  const baseSrc = fighter.img || fighter.canvas;
  if (!baseSrc) return null;
  const sw = baseSrc.naturalWidth || baseSrc.width || 0;
  if (sw <= 0) return null;

  const sz = 384;
  const shape = document.createElement('canvas');
  shape.width = sz;
  shape.height = sz;
  const sctx = shape.getContext('2d');
  sctx.drawImage(baseSrc, 0, 0, sz, sz);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = '#1c103b';
  sctx.fillRect(0, 0, sz, sz);
  sctx.globalCompositeOperation = 'source-over';

  const out = document.createElement('canvas');
  out.width = sz;
  out.height = sz;
  const octx = out.getContext('2d');
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    octx.drawImage(shape, Math.cos(a) * 8, Math.sin(a) * 8);
  }
  octx.globalCompositeOperation = 'source-in';
  octx.fillStyle = '#ffe047';
  octx.fillRect(0, 0, sz, sz);
  octx.globalCompositeOperation = 'source-over';
  octx.drawImage(shape, 0, 0);

  octx.font = 'bold 126px Lilita One, sans-serif';
  octx.textAlign = 'center';
  octx.textBaseline = 'middle';
  octx.strokeStyle = '#1c103b';
  octx.lineWidth = 12;
  octx.fillStyle = '#ffe047';
  octx.strokeText('?', sz / 2, sz / 2 + 6);
  octx.fillText('?', sz / 2, sz / 2 + 6);

  shape.width = 0;
  shape.height = 0;

  const silUrl = out.toDataURL('image/png');
  fighter._silhouetteDataUrl = silUrl;
  fighter._silhouetteCanvas = out;
  const silImg = createPersistentImage(silUrl);
  silImg.onload = () => {
    if (silImg.naturalWidth > 0) {
      fighter._silhouetteImg = silImg;
      out.width = 0;
      out.height = 0;
    }
  };
  return fighter._silhouetteImg || out;
}

export function getFighterSilhouetteDataUrl(fighter) {
  if (!fighter) return '';
  if (!fighter._silhouetteDataUrl) {
    buildMysterySilhouetteCanvas(fighter);
  }
  return fighter._silhouetteDataUrl || '';
}

export function computeFighterFingerprint(dataUrl = '') {
  const s = String(dataUrl || '');
  let h = 2166136261;
  const step = Math.max(1, Math.floor(s.length / 240));
  for (let i = 0; i < s.length; i += step) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fp_${(h >>> 0).toString(16)}_${s.length}`;
}
