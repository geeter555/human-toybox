import planck from 'planck';
import decomp from 'poly-decomp';
import { getFighterDrawable } from './cutout.js';

const { Vec2, Polygon, Box } = planck;

// 1メートル = 68ワールドpx（基準キャラ112px ≒ 実寸1.65mのリアル人体スケール）
export const PTM = 68;

// キャラ画像ごとの解析キャッシュ（同一画像なら2回目以降0ms）
const colliderProfileCache = new WeakMap();

/**
 * 2パス・チャンファー距離変換（3-4近似）：
 * シルエット内の各ピクセルから外周までの最短距離（内接円半径＝部位の太さ・厚み）を高速算出する。
 * - 太い胴体・お尻・頭は値が大きく（高密度・重い）
 * - 細い手首・足首・首・指先は値が小さく（低密度・軽い引っ掛けフック）
 */
function computeDistanceField(mask, w, h) {
  const INF = 1e6;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    dist[i] = mask[i] ? INF : 0;
  }

  // Forward pass
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (!mask[idx]) continue;
      let d = dist[idx];
      const up = dist[idx - w] + 1.0;
      const left = dist[idx - 1] + 1.0;
      const ul = dist[idx - w - 1] + 1.414;
      const ur = dist[idx - w + 1] + 1.414;
      if (up < d) d = up;
      if (left < d) d = left;
      if (ul < d) d = ul;
      if (ur < d) d = ur;
      dist[idx] = d;
    }
  }

  // Backward pass
  let maxDist = 1.0;
  for (let y = h - 2; y >= 1; y--) {
    const row = y * w;
    for (let x = w - 2; x >= 1; x--) {
      const idx = row + x;
      if (!mask[idx]) continue;
      let d = dist[idx];
      const dn = dist[idx + w] + 1.0;
      const rt = dist[idx + 1] + 1.0;
      const dr = dist[idx + w + 1] + 1.414;
      const dl = dist[idx + w - 1] + 1.414;
      if (dn < d) d = dn;
      if (rt < d) d = rt;
      if (dr < d) d = dr;
      if (dl < d) d = dl;
      dist[idx] = d;
      if (d > maxDist) maxDist = d;
    }
  }
  return { dist, maxDist };
}

/**
 * 連結成分を抽出し、メイン人体（＋大きめの分離パーツ）のみ残す。
 * 微小ゴミピクセル（3px以下の飛び散り等）を完全除去してコライダー破綻を防ぐ。
 */
function filterConnectedComponents(mask, w, h) {
  const labels = new Int32Array(w * h);
  const compSizes = [0];
  let nextLabel = 1;
  const qx = new Int32Array(w * h);
  const qy = new Int32Array(w * h);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const start = y * w + x;
      if (!mask[start] || labels[start]) continue;
      const lbl = nextLabel++;
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail++;
      labels[start] = lbl;

      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head++;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (let k = 0; k < 4; k++) {
          const nx = cx + dirs[k][0];
          const ny = cy + dirs[k][1];
          const nIdx = ny * w + nx;
          if (nx > 0 && nx < w - 1 && ny > 0 && ny < h - 1 && mask[nIdx] && !labels[nIdx]) {
            labels[nIdx] = lbl;
            qx[tail] = nx;
            qy[tail] = ny;
            tail++;
          }
        }
      }
      compSizes.push(tail);
    }
  }

  let maxComp = 0;
  let maxSize = 0;
  for (let i = 1; i < compSizes.length; i++) {
    if (compSizes[i] > maxSize) {
      maxSize = compSizes[i];
      maxComp = i;
    }
  }
  if (maxSize < 10) return [];

  const minKeep = Math.max(12, Math.floor(maxSize * 0.08));
  const components = [];
  for (let lbl = 1; lbl < compSizes.length; lbl++) {
    if (lbl !== maxComp && compSizes[lbl] < minKeep) continue;
    const subMask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (labels[i] === lbl) subMask[i] = 1;
    }
    components.push({ mask: subMask, size: compSizes[lbl] });
  }
  return components;
}

/**
 * Marching Squares による滑らかな外周輪郭抽出（斜めの腕・背中・脚を階段ではなく滑らかな斜辺で取得！）
 */
function traceMarchingSquaresOuterLoop(mask, w, h) {
  // エッジID: 0=上(x+0.5, y), 1=右(x+1, y+0.5), 2=下(x+0.5, y+1), 3=左(x, y+0.5)
  const edgePt = (cx, cy, e) => {
    if (e === 0) return [cx + 0.5, cy];
    if (e === 1) return [cx + 1.0, cy + 0.5];
    if (e === 2) return [cx + 0.5, cy + 1.0];
    return [cx, cy + 0.5];
  };

  // 各セルの有向辺セグメントを収集（内側が右手側＝Y下向き画面で時計回り＝数学座標でCCW）
  const segMap = new Map();
  const keyOf = (pt) => `${Math.round(pt[0] * 2)},${Math.round(pt[1] * 2)}`;
  const addSeg = (a, b) => {
    const ka = keyOf(a);
    let list = segMap.get(ka);
    if (!list) {
      list = [];
      segMap.set(ka, list);
    }
    list.push({ a, b, used: false });
  };

  // 標準 Marching Squares テーブル（bit0=TL, bit1=TR, bit2=BR, bit3=BL）
  const TABLE = {
    1: [[3, 0]],
    2: [[0, 1]],
    3: [[3, 1]],
    4: [[1, 2]],
    5: [[3, 2], [1, 0]],
    6: [[0, 2]],
    7: [[3, 2]],
    8: [[2, 3]],
    9: [[2, 0]],
    10: [[0, 3], [2, 1]],
    11: [[2, 1]],
    12: [[1, 3]],
    13: [[1, 0]],
    14: [[0, 3]]
  };

  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const tl = mask[y * w + x] ? 1 : 0;
      const tr = mask[y * w + (x + 1)] ? 2 : 0;
      const br = mask[(y + 1) * w + (x + 1)] ? 4 : 0;
      const bl = mask[(y + 1) * w + x] ? 8 : 0;
      const code = tl | tr | br | bl;
      const pairs = TABLE[code];
      if (!pairs) continue;
      for (let i = 0; i < pairs.length; i++) {
        addSeg(edgePt(x, y, pairs[i][0]), edgePt(x, y, pairs[i][1]));
      }
    }
  }

  // 最長閉ループ（＝外周輪郭）を追跡
  let bestLoop = null;
  let bestAbsArea = 0;

  for (const [, list] of segMap) {
    for (const seg of list) {
      if (seg.used) continue;
      const loop = [];
      let cur = seg;
      let guard = 0;
      while (cur && !cur.used && guard < 20000) {
        guard++;
        cur.used = true;
        loop.push(cur.a);
        const nextList = segMap.get(keyOf(cur.b));
        if (!nextList) break;
        let nextSeg = null;
        for (let i = 0; i < nextList.length; i++) {
          if (!nextList[i].used) {
            nextSeg = nextList[i];
            break;
          }
        }
        cur = nextSeg;
      }
      if (loop.length >= 4) {
        const area = Math.abs(signedPolygonArea(loop));
        if (area > bestAbsArea) {
          bestAbsArea = area;
          bestLoop = loop;
        }
      }
    }
  }
  return bestLoop;
}

function signedPolygonArea(pts) {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

function pointSegDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return (p[0] - px) ** 2 + (p[1] - py) ** 2;
}

/**
 * 閉ループ用 Ramer-Douglas-Peucker 簡略化（滑らかな斜辺を保ちつつ不要頂点を削減）
 */
function simplifyClosedLoop(pts, epsilon) {
  if (!pts || pts.length <= 6) return pts;
  // 最も離れた2点を見つけて2本の開折れ線に分割して簡略化
  let idxA = 0;
  let idxB = Math.floor(pts.length / 2);
  let maxD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > maxD) {
      maxD = d;
      idxB = i;
    }
  }
  maxD = -1;
  for (let i = 0; i < pts.length; i++) {
    const d = (pts[i][0] - pts[idxB][0]) ** 2 + (pts[i][1] - pts[idxB][1]) ** 2;
    if (d > maxD) {
      maxD = d;
      idxA = i;
    }
  }
  const epsSq = epsilon * epsilon;
  const rdp = (arr) => {
    if (arr.length <= 2) return arr;
    let bestI = 0;
    let bestD = -1;
    const first = arr[0];
    const last = arr[arr.length - 1];
    for (let i = 1; i < arr.length - 1; i++) {
      const d = pointSegDistSq(arr[i], first, last);
      if (d > bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestD > epsSq) {
      const left = rdp(arr.slice(0, bestI + 1));
      const right = rdp(arr.slice(bestI));
      return left.slice(0, -1).concat(right);
    }
    return [first, last];
  };

  const part1 = [];
  for (let i = idxA; ; i = (i + 1) % pts.length) {
    part1.push(pts[i]);
    if (i === idxB) break;
  }
  const part2 = [];
  for (let i = idxB; ; i = (i + 1) % pts.length) {
    part2.push(pts[i]);
    if (i === idxA) break;
  }

  const s1 = rdp(part1);
  const s2 = rdp(part2);
  const merged = s1.slice(0, -1).concat(s2.slice(0, -1));

  // 近接頂点を整理
  const clean = [];
  const minDistSq = 0.55 * 0.55;
  for (let i = 0; i < merged.length; i++) {
    const cur = merged[i];
    const prev = clean[clean.length - 1];
    if (!prev || (cur[0] - prev[0]) ** 2 + (cur[1] - prev[1]) ** 2 > minDistSq) {
      clean.push(cur);
    }
  }
  if (clean.length > 2) {
    const f = clean[0];
    const l = clean[clean.length - 1];
    if ((f[0] - l[0]) ** 2 + (f[1] - l[1]) ** 2 <= minDistSq) {
      clean.pop();
    }
  }
  return clean;
}

/**
 * 凸ポリゴンが Box2D の制約（頂点数3〜8、CCW、極小辺なし、正の面積）を満たすよう分割・整形する
 */
function sanitizeConvexPiecesForBox2D(rawPolys) {
  const out = [];
  const pushValidPiece = (verts) => {
    if (!verts || verts.length < 3) return;
    // 正の面積（CCW）へ統一
    let pts = verts.map((p) => [p[0], p[1]]);
    if (signedPolygonArea(pts) < 0) pts.reverse();

    // 近接頂点＆共線頂点を除去
    const dedup = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const prev = dedup[dedup.length - 1];
      if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.35) {
        dedup.push(p);
      }
    }
    if (dedup.length >= 3 && Math.hypot(dedup[0][0] - dedup[dedup.length - 1][0], dedup[0][1] - dedup[dedup.length - 1][1]) <= 0.35) {
      dedup.pop();
    }
    if (dedup.length < 3) return;

    // 凸性保証（角度が反転した凹頂点があれば除外）
    const convex = [];
    for (let i = 0; i < dedup.length; i++) {
      const a = dedup[(i - 1 + dedup.length) % dedup.length];
      const b = dedup[i];
      const c = dedup[(i + 1) % dedup.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (cross > 1e-4) convex.push(b);
    }
    if (convex.length < 3) return;

    // 8頂点超えはファン分割でBox2D上限（8頂点）以内へ安全分割
    if (convex.length > 8) {
      for (let i = 1; i < convex.length - 1; i += 6) {
        const chunk = [convex[0]];
        for (let k = i; k <= Math.min(convex.length - 1, i + 6); k++) {
          chunk.push(convex[k]);
        }
        if (chunk.length >= 3) pushValidPiece(chunk);
      }
      return;
    }

    const area = signedPolygonArea(convex);
    if (area < 1.2) return; // 極小ゴミ片は除外

    // 細長すぎる退化ポリゴンを回避
    let perim = 0;
    for (let i = 0; i < convex.length; i++) {
      const a = convex[i];
      const b = convex[(i + 1) % convex.length];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d < 0.25) return;
      perim += d;
    }
    if (area / Math.max(1, perim) < 0.14) return;
    out.push(convex);
  };

  for (const poly of rawPolys) {
    pushValidPiece(poly);
  }
  return out;
}

function pointInConvexCCW(px, py, poly) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const cross = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
    if (cross < -0.05) return false;
  }
  return true;
}

/**
 * ポリゴン内部のピクセルから「3D厚み＆人体解剖学的重量分布」を積分し、
 * パーツごとの個別密度・摩擦係数を算出する！
 */
function samplePolygonMassProperties(poly, weightMap, normRMap, w, h) {
  let minX = w, maxX = 0, minY = h, maxY = 0;
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const x = poly[i][0];
    const y = poly[i][1];
    cx += x;
    cy += y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  cx /= poly.length;
  cy /= poly.length;

  const x0 = Math.max(0, Math.floor(minX));
  const x1 = Math.min(w - 1, Math.ceil(maxX));
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(h - 1, Math.ceil(maxY));

  let wSum = 0;
  let rSum = 0;
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      if (weightMap[row + x] <= 0) continue;
      if (pointInConvexCCW(x + 0.5, y + 0.5, poly)) {
        wSum += weightMap[row + x];
        rSum += normRMap[row + x];
        count++;
      }
    }
  }

  if (count === 0) {
    const gx = Math.max(0, Math.min(w - 1, Math.round(cx)));
    const gy = Math.max(0, Math.min(h - 1, Math.round(cy)));
    const idx = gy * w + gx;
    const fallbackW = weightMap[idx] > 0 ? weightMap[idx] : 0.9;
    const fallbackR = normRMap[idx] || 0.35;
    return {
      densityFactor: fallbackW,
      thicknessRatio: fallbackR,
      friction: 0.68 + fallbackR * 0.18
    };
  }

  const avgW = wSum / count;
  const avgR = rSum / count;
  // 太い胴体・お尻・足裏はしっかりグリップ(0.84〜0.88)、細い腕・斜め部位は自然に滑って引っ掛かる(0.68〜0.75)
  const friction = 0.66 + Math.min(1, avgR) * 0.22;
  return {
    densityFactor: avgW,
    thicknessRatio: avgR,
    friction
  };
}

/**
 * 輪郭ポリゴン分解が極端なノイズ画像で失敗した場合のフェイルセーフ（厚み重み付き結合矩形）
 */
function buildFallbackWeightedBoxes(mask, weightMap, normRMap, grid, pad) {
  const W = grid + pad * 2;
  const polys = [];
  const step = 2; // 32x32相当へ集約
  for (let y = pad; y < pad + grid; y += step) {
    let x = pad;
    while (x < pad + grid) {
      if (mask[y * W + x]) {
        const startX = x;
        let wSum = 0;
        let rSum = 0;
        let cnt = 0;
        while (x < pad + grid && mask[y * W + x]) {
          wSum += weightMap[y * W + x] || 1;
          rSum += normRMap[y * W + x] || 0.4;
          cnt++;
          x += step;
        }
        const x0 = (startX - pad) / grid - 0.5;
        const x1 = (x - pad) / grid - 0.5;
        const y0 = (y - pad) / grid - 0.5;
        const y1 = Math.min(grid, y - pad + step) / grid - 0.5;
        const avgW = wSum / Math.max(1, cnt);
        const avgR = rSum / Math.max(1, cnt);
        polys.push({
          verts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
          densityFactor: avgW,
          thicknessRatio: avgR,
          friction: 0.68 + avgR * 0.18
        });
      } else {
        x += step;
      }
    }
  }
  return polys;
}

/**
 * 切り抜き画像から「滑らか凸ポリゴン群＋部位別3D厚み＆人体質量分布」を抽出する。
 * - すべての頂点はスプライト正規化座標 [-0.5, +0.5] で返却（描画サイズ倍するだけで即Box2D化）
 */
export function extractSmoothHumanColliders(drawable) {
  if (!drawable) return null;
  const cached = colliderProfileCache.get(drawable);
  if (cached) return cached;

  const sw = drawable.naturalWidth || drawable.width || 0;
  const sh = drawable.naturalHeight || drawable.height || 0;
  if (sw <= 0 || sh <= 0) return null;

  const GRID = 64;
  const PAD = 1;
  const W = GRID + PAD * 2;
  const H = GRID + PAD * 2;

  const cv = document.createElement('canvas');
  cv.width = GRID;
  cv.height = GRID;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, GRID, GRID);
  c.drawImage(drawable, 0, 0, GRID, GRID);
  const imgData = c.getImageData(0, 0, GRID, GRID).data;
  cv.width = 0;
  cv.height = 0;

  const mask = new Uint8Array(W * H);
  let solidCount = 0;
  let minY = H, maxY = 0;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const a = imgData[(y * GRID + x) * 4 + 3];
      if (a > 70) {
        const gx = x + PAD;
        const gy = y + PAD;
        mask[gy * W + gx] = 1;
        solidCount++;
        if (gy < minY) minY = gy;
        if (gy > maxY) maxY = gy;
      }
    }
  }
  if (solidCount < 16) return null;

  // 1. 距離変換（3D奥行き厚みの推定：胴体・お尻・頭が太く、手足・首が細い）
  const { dist, maxDist } = computeDistanceField(mask, W, H);
  const weightMap = new Float32Array(W * H);
  const normRMap = new Float32Array(W * H);
  const bodySpanY = Math.max(1, maxY - minY);

  for (let y = PAD; y < H - PAD; y++) {
    const vNorm = (y - minY) / bodySpanY; // 0=頭頂付近 〜 1=足先付近
    for (let x = PAD; x < W - PAD; x++) {
      const idx = y * W + x;
      if (!mask[idx]) continue;
      const normR = Math.min(1, dist[idx] / Math.max(1.2, maxDist));
      normRMap[idx] = normR;

      // 立体断面モデル：丸い胴体・お尻ほど奥行きが厚いため質量密度が急上昇（最大約4倍差！）
      const thickVolume = Math.pow(normR, 1.32);

      // 人体解剖学的コア補正（太さ normR > 0.36 の部位のみに適用するため動物・逆立ち・変顔でも破綻ゼロ！）
      let anatomicalBonus = 0;
      if (normR > 0.36) {
        // 腰・お尻・体幹コア（現実の人体の約50%の質量が集中）
        if (vNorm >= 0.30 && vNorm <= 0.68) {
          anatomicalBonus = 0.58 * normR;
        } else if (vNorm >= 0.02 && vNorm < 0.30) {
          // 頭・胸まわり
          anatomicalBonus = 0.22 * normR;
        } else if (vNorm > 0.68 && vNorm <= 0.84) {
          // 太もも付近
          anatomicalBonus = 0.24 * normR;
        }
      }

      // 末端の手足・首(0.30) 〜 分厚い胴体・お尻(3.95) のリアル質量勾配！
      weightMap[idx] = Math.max(0.30, Math.min(4.0, 0.30 + thickVolume * 3.10 + anatomicalBonus));
    }
  }

  // 2. 連結成分ごとに Marching Squares 滑らか輪郭抽出 → 凸ポリゴン分割
  const components = filterConnectedComponents(mask, W, H);
  const fixtures = [];

  for (const comp of components) {
    const rawLoop = traceMarchingSquaresOuterLoop(comp.mask, W, H);
    if (!rawLoop || rawLoop.length < 4) continue;

    // 滑らかさを保ちつつ適度に簡略化（細かいガタつきを消して斜辺をスッと通す）
    const simp = simplifyClosedLoop(rawLoop, 1.08);
    if (!simp || simp.length < 3) continue;

    let convexPieces = [];
    try {
      const polyCopy = simp.map((p) => [p[0], p[1]]);
      decomp.makeCCW(polyCopy);
      decomp.removeCollinearPoints(polyCopy, 0.04);
      if (polyCopy.length >= 3) {
        const decomposed = decomp.quickDecomp(polyCopy);
        if (Array.isArray(decomposed) && decomposed.length > 0) {
          convexPieces = sanitizeConvexPiecesForBox2D(decomposed);
        }
      }
    } catch (_) {
      convexPieces = [];
    }

    for (const piece of convexPieces) {
      const props = samplePolygonMassProperties(piece, weightMap, normRMap, W, H);
      const normVerts = piece.map(([gx, gy]) => [
        (gx - PAD) / GRID - 0.5,
        (gy - PAD) / GRID - 0.5
      ]);
      fixtures.push({
        verts: normVerts,
        densityFactor: props.densityFactor,
        thicknessRatio: props.thicknessRatio,
        friction: props.friction
      });
    }
  }

  // 万一ポリゴン分解が空になった場合の安全フォールバック
  const finalFixtures = fixtures.length > 0
    ? fixtures
    : buildFallbackWeightedBoxes(mask, weightMap, normRMap, GRID, PAD);

  // 全凸ポリゴンの面積×部位密度から厳密な正規化重心 (comNormX, comNormY) を算出（Box2D重心と完全一致！）
  let totalW = 0;
  let comX = 0;
  let comY = 0;
  for (const fx of finalFixtures) {
    const pts = fx.verts;
    if (!pts || pts.length < 3) continue;
    let sArea = 0;
    let pcx = 0;
    let pcy = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const cross = a[0] * b[1] - b[0] * a[1];
      sArea += cross;
      pcx += (a[0] + b[0]) * cross;
      pcy += (a[1] + b[1]) * cross;
    }
    if (Math.abs(sArea) < 1e-7) continue;
    const area = Math.abs(sArea) * 0.5;
    const wMass = area * (fx.densityFactor || 1);
    comX += (pcx / (3 * sArea)) * wMass;
    comY += (pcy / (3 * sArea)) * wMass;
    totalW += wMass;
  }

  const profile = {
    fixtures: finalFixtures,
    fixtureCount: finalFixtures.length,
    comNorm: totalW > 0 ? { x: comX / totalW, y: comY / totalW } : { x: 0, y: 0 }
  };
  colliderProfileCache.set(drawable, profile);
  return profile;
}

/**
 * 投下待機中のキャラの「真の重心オフセット（スプライト中心基準のpx）」を返す。
 * 回転させても重心がどこにあるかを正確に表示・着地ガイドへ反映できる！
 */
export function getHumanLocalComPx(fighter, spriteSize) {
  const drawable = getFighterDrawable(fighter, false);
  const profile = extractSmoothHumanColliders(drawable);
  if (!profile || !profile.comNorm) return { x: 0, y: 0 };
  return {
    x: profile.comNorm.x * spriteSize,
    y: profile.comNorm.y * spriteSize
  };
}

/**
 * Planck.js (Box2D) ワールドへ、部位別質量・慣性モーメント・滑らか輪郭を持つ剛体キャラを生成する！
 */
export function createPlanckHumanBody(world, spriteCenterX, spriteCenterY, angle, spriteSize, fighter, ownerLabel) {
  const drawable = getFighterDrawable(fighter, false);
  const profile = extractSmoothHumanColliders(drawable);
  const sizeM = spriteSize / PTM;

  // キャラの WEIGHT ステータス（0..100）をリアルな基本比重へ反映（約 40kg〜95kg 相当の体格差）
  const weightStat = Number(fighter?.stats?.weight ?? 65);
  const baseDensity = 0.72 + (weightStat / 100) * 0.78;

  const body = world.createDynamicBody({
    position: Vec2(spriteCenterX / PTM, spriteCenterY / PTM),
    angle,
    linearDamping: 0.14,
    angularDamping: 0.24,
    allowSleep: false,
    bullet: false
  });

  let attachedCount = 0;
  if (profile && profile.fixtures.length > 0) {
    for (const fx of profile.fixtures) {
      const vecs = fx.verts.map(([nx, ny]) => Vec2(nx * sizeM, ny * sizeM));
      if (vecs.length < 3 || vecs.length > 8) continue;
      try {
        const shape = Polygon(vecs);
        body.createFixture(shape, {
          density: baseDensity * fx.densityFactor,
          friction: fx.friction,
          restitution: 0.0
        });
        attachedCount++;
      } catch (_) {
        // 退化ポリゴンは安全にスキップ
      }
    }
  }

  // フォールバック：有効フィクスチャが0件だった場合
  if (attachedCount === 0) {
    body.createFixture(Box(sizeM * 0.34, sizeM * 0.44), {
      density: baseDensity * 1.4,
      friction: 0.80,
      restitution: 0.0
    });
  }

  // 全フィクスチャの合算から厳密な総質量・重心・慣性モーメントを確定
  body.resetMassData();
  return {
    body,
    fixtureCount: attachedCount,
    mass: body.getMass(),
    localCenterPx: {
      x: body.getLocalCenter().x * PTM,
      y: body.getLocalCenter().y * PTM
    }
  };
}

/**
 * Box2D 剛体の全フィクスチャから、回転済みワールドピクセルAABBを厳密算出する
 */
export function computeBodyWorldBoundsPx(body) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let f = body.getFixtureList(); f; f = f.getNext()) {
    const aabb = f.getAABB(0);
    if (!aabb) continue;
    if (aabb.lowerBound.x < minX) minX = aabb.lowerBound.x;
    if (aabb.lowerBound.y < minY) minY = aabb.lowerBound.y;
    if (aabb.upperBound.x > maxX) maxX = aabb.upperBound.x;
    if (aabb.upperBound.y > maxY) maxY = aabb.upperBound.y;
  }
  if (!Number.isFinite(minX)) {
    const p = body.getPosition();
    return {
      min: { x: p.x * PTM - 30, y: p.y * PTM - 30 },
      max: { x: p.x * PTM + 30, y: p.y * PTM + 30 }
    };
  }
  return {
    min: { x: minX * PTM, y: minY * PTM },
    max: { x: maxX * PTM, y: maxY * PTM }
  };
}
