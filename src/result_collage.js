// =========================================================================
// HUMAN TOYBOX — Rich Result-Share Single-Image Collage Engine (v20.19)
// ・3構図対応：
//   1) 'news'   : 本物新聞フォント（極太角ゴシック長体×縦89%新聞扁平明朝×網点×折り目紙面乗算）『東トイスポ 号外』
//   2) 'podium' : 王者両手バンザイ表彰台 ＆ 敗者クレーター逆さ突き刺さり（上半身100%地下埋没の犬神家状態＋地中透視KO顔カメラ）
//   3) 'variety': ゴールデン特番バラエティ番組放送画面（豪華スタジオ・2連リアクションワイプ・爆発吹っ飛び・多層座布団テロップ）
// ・全5種目（ohajiki / bridge / ragdoll / wallhole / findclone）＋ grandprix の戦績・専用構図・専用記事に完全対応
// ・顔モザイク焼き込み（censorMeta）および初回シルエット保護（isSilhouetteMasked）を100%維持
// =========================================================================

import { DEFAULT_PUBLIC_URL, buildXShareUrl } from './share_qr.js';
import { isEn, t } from './i18n.js';
import { getFighterDrawable } from './cutout.js';

export const COLLAGE_TEMPLATES = ['news', 'podium', 'variety'];

const NEWS_FONTS_LINK_ID = 'htb-newspaper-fonts-stylesheet';
const NEWS_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@800;900&family=Noto+Serif+JP:wght@700;900&family=Shippori+Mincho+B1:wght@700;800&display=swap';

const KAKU_GOTHIC = '"Noto Sans JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", sans-serif';
const NEWS_MINCHO = '"Shippori Mincho B1", "Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", serif';
const HEAVY_MINCHO = '"Noto Serif JP", "Shippori Mincho B1", "Hiragino Mincho ProN", serif';
const POP_ROUND = '"M PLUS Rounded 1c", "RocknRoll One", sans-serif';
const POP_DISPLAY = '"Dela Gothic One", "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
const EN_DISPLAY = '"Lilita One", "Noto Sans JP", sans-serif';

const imgCache = new Map();

function loadStaticImage(src) {
  if (imgCache.has(src)) return imgCache.get(src);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      imgCache.delete(src);
      resolve(null);
    };
    img.src = src;
  });
  imgCache.set(src, p);
  return p;
}

let fontsReadyPromise = null;
async function ensureCollageFontsLoaded() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById(NEWS_FONTS_LINK_ID)) {
    const link = document.createElement('link');
    link.id = NEWS_FONTS_LINK_ID;
    link.rel = 'stylesheet';
    link.href = NEWS_FONTS_HREF;
    document.head.appendChild(link);
  }
  if (!fontsReadyPromise) {
    fontsReadyPromise = (async () => {
      if (!document.fonts?.load) return;
      const timeout = new Promise((r) => setTimeout(r, 1800));
      try {
        await Promise.race([
          Promise.all([
            document.fonts.load('900 48px "Noto Sans JP"'),
            document.fonts.load('700 20px "Shippori Mincho B1"'),
            document.fonts.load('900 48px "Noto Serif JP"')
          ]),
          timeout
        ]);
      } catch (_) {}
    })();
  }
  await fontsReadyPromise;
}

function applySafeStrokeGuard(ctx) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.miterLimit = 2;
}

function makeFallbackFighterCanvas(label = '?') {
  const cv = document.createElement('canvas');
  cv.width = 320;
  cv.height = 480;
  const c = cv.getContext('2d');
  applySafeStrokeGuard(c);
  c.fillStyle = '#312e81';
  c.beginPath();
  c.arc(160, 105, 58, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.roundRect(92, 170, 136, 175, 42);
  c.fill();
  c.fillRect(104, 330, 42, 125);
  c.fillRect(174, 330, 42, 125);
  c.font = `900 72px ${EN_DISPLAY}`;
  c.fillStyle = '#ffe047';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(label, 160, 245);
  return cv;
}

function trimTransparentSprite(drawable) {
  if (!drawable) return makeFallbackFighterCanvas();
  const sw = drawable.naturalWidth || drawable.width || 256;
  const sh = drawable.naturalHeight || drawable.height || 256;
  const c = document.createElement('canvas');
  c.width = sw;
  c.height = sh;
  const x = c.getContext('2d');
  x.drawImage(drawable, 0, 0, sw, sh);
  const d = x.getImageData(0, 0, sw, sh).data;
  let minX = sw, minY = sh, maxX = 0, maxY = 0;
  for (let py = 0; py < sh; py++) {
    for (let px = 0; px < sw; px++) {
      if (d[(py * sw + px) * 4 + 3] > 16) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return c;
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext('2d').drawImage(c, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function makeStickerCanvas(trimmed, targetH, borderW = 6, shadowAlpha = 0.42) {
  const sc = targetH / Math.max(1, trimmed.height);
  const nw = Math.max(1, Math.round(trimmed.width * sc));
  const nh = Math.max(1, Math.round(targetH));
  const pad = borderW + 16;
  const cv = document.createElement('canvas');
  cv.width = nw + pad * 2;
  cv.height = nh + pad * 2;
  const ctx = cv.getContext('2d');
  applySafeStrokeGuard(ctx);

  ctx.save();
  ctx.shadowColor = `rgba(18, 12, 42, ${shadowAlpha})`;
  ctx.shadowBlur = 12;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 7;
  for (let a = 0; a < 14; a++) {
    const ang = (a / 14) * Math.PI * 2;
    ctx.drawImage(trimmed, pad + Math.cos(ang) * borderW, pad + Math.sin(ang) * borderW, nw, nh);
  }
  ctx.restore();

  if (borderW > 0) {
    const sil = document.createElement('canvas');
    sil.width = nw;
    sil.height = nh;
    const sctx = sil.getContext('2d');
    sctx.drawImage(trimmed, 0, 0, nw, nh);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(0, 0, nw, nh);
    for (let a = 0; a < 18; a++) {
      const ang = (a / 18) * Math.PI * 2;
      ctx.drawImage(sil, pad + Math.cos(ang) * borderW, pad + Math.sin(ang) * borderW);
    }
  }
  ctx.drawImage(trimmed, pad, pad, nw, nh);
  return cv;
}

// 頭部水平重心（0.0〜1.0）を算出（横蹴り等の非対称ポーズでも王冠や顔切り抜きを正確に頭上へ合わせる）
function findHeadCenterRatioX(trimmed) {
  const w = trimmed.width;
  const h = trimmed.height;
  if (w < 8 || h < 8) return 0.5;
  const d = trimmed.getContext('2d').getImageData(0, 0, w, h).data;
  let sumX = 0, cnt = 0;
  const y0 = Math.floor(h * 0.02);
  const y1 = Math.max(y0 + 1, Math.floor(h * 0.17));
  for (let py = y0; py < y1; py++) {
    for (let px = 0; px < w; px++) {
      if (d[(py * w + px) * 4 + 3] > 55) {
        sumX += px;
        cnt++;
      }
    }
  }
  return cnt > 0 ? Math.max(0.18, Math.min(0.82, (sumX / cnt) / w)) : 0.5;
}

// 直立立ち絵（細身シルエット w/h <= 0.54）のみ両腕を空へ突き上げる「両手バンザイポーズ」へ自動関節可動
// 横蹴り・四股・ジャンプ等のダイナミックポーズ（w/h > 0.54）は足や手首の誤切断を防ぐため元の全力ポーズをそのまま活かす！
function buildBanzaiVictoryTrimmed(trimmedBody) {
  const w = trimmedBody.width;
  const h = trimmedBody.height;
  if (w < 32 || h < 48 || (w / h) > 0.54) return trimmedBody;

  const body = document.createElement('canvas');
  body.width = w;
  body.height = h;
  const bctx = body.getContext('2d');
  bctx.drawImage(trimmedBody, 0, 0);

  const armL = document.createElement('canvas');
  armL.width = w;
  armL.height = h;
  const alCtx = armL.getContext('2d');

  const armR = document.createElement('canvas');
  armR.width = w;
  armR.height = h;
  const arCtx = armR.getContext('2d');

  const bImg = bctx.getImageData(0, 0, w, h);
  const alImg = alCtx.createImageData(w, h);
  const arImg = arCtx.createImageData(w, h);
  const bd = bImg.data;
  const ald = alImg.data;
  const ard = arImg.data;

  const yStart = Math.floor(h * 0.25);
  const yEnd = Math.floor(h * 0.56);
  const cutL = Math.floor(w * 0.245);
  const cutR = Math.ceil(w * 0.755);
  let movedL = 0;
  let movedR = 0;

  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < cutL; x++) {
      const idx = (y * w + x) * 4;
      if (bd[idx + 3] > 0) {
        ald[idx] = bd[idx]; ald[idx + 1] = bd[idx + 1]; ald[idx + 2] = bd[idx + 2]; ald[idx + 3] = bd[idx + 3];
        bd[idx + 3] = 0;
        movedL++;
      }
    }
    for (let x = cutR; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (bd[idx + 3] > 0) {
        ard[idx] = bd[idx]; ard[idx + 1] = bd[idx + 1]; ard[idx + 2] = bd[idx + 2]; ard[idx + 3] = bd[idx + 3];
        bd[idx + 3] = 0;
        movedR++;
      }
    }
  }
  if (movedL < 60 && movedR < 60) return trimmedBody;

  bctx.putImageData(bImg, 0, 0);
  alCtx.putImageData(alImg, 0, 0);
  arCtx.putImageData(arImg, 0, 0);

  const out = document.createElement('canvas');
  out.width = w + Math.round(w * 0.65);
  out.height = h + Math.round(h * 0.28);
  const octx = out.getContext('2d');
  const ox = Math.round(w * 0.32);
  const oy = Math.round(h * 0.20);

  if (movedL >= 60) {
    const shLX = w * 0.235, shLY = h * 0.275;
    octx.save();
    octx.translate(ox + shLX, oy + shLY);
    octx.rotate((132 * Math.PI) / 180);
    octx.drawImage(armL, -shLX, -shLY);
    octx.restore();
  }
  if (movedR >= 60) {
    const shRX = w * 0.765, shRY = h * 0.275;
    octx.save();
    octx.translate(ox + shRX, oy + shRY);
    octx.rotate((-132 * Math.PI) / 180);
    octx.drawImage(armR, -shRX, -shRY);
    octx.restore();
  }
  octx.drawImage(body, ox, oy);
  return trimTransparentSprite(out);
}

// 顔クローズアップ自動切り出し（faceBox優先＋頭部不透明重心フォールバック・シルエット保護完全維持）
function cropFighterFaceSquare(fighter, drawable, sz, { bg = '#fff5f7', halftone = false } = {}) {
  const cv = document.createElement('canvas');
  cv.width = sz;
  cv.height = sz;
  const c = cv.getContext('2d');
  applySafeStrokeGuard(c);
  c.fillStyle = bg;
  c.fillRect(0, 0, sz, sz);

  if (!drawable) return cv;
  const sw = drawable.naturalWidth || drawable.width || 256;
  const sh = drawable.naturalHeight || drawable.height || 256;

  // 正規化 faceBox があれば元 drawable 座標系で最優先使用（シルエットマスク時は除く）
  const fb = !fighter?.isSilhouetteMasked ? fighter?.faceBox : null;
  if (fb && fb.normalized && Number.isFinite(fb.x) && Number.isFinite(fb.y) && Number.isFinite(fb.r) && fb.r > 0.03) {
    const cx = sw * fb.x;
    const cy = sh * fb.y;
    const rad = Math.max(sw, sh) * Math.max(0.13, Math.min(0.32, fb.r * 1.48));
    c.drawImage(drawable, cx - rad, cy - rad, rad * 2, rad * 2, 0, 0, sz, sz);
  } else {
    const tr = trimTransparentSprite(drawable);
    const td = tr.getContext('2d').getImageData(0, 0, tr.width, tr.height).data;
    let sumX = 0, cnt = 0;
    const y0 = Math.floor(tr.height * 0.04);
    const y1 = Math.max(y0 + 1, Math.floor(tr.height * 0.18));
    const x0 = Math.floor(tr.width * 0.16);
    const x1 = Math.max(x0 + 1, Math.floor(tr.width * 0.84));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        if (td[(py * tr.width + px) * 4 + 3] > 55) {
          sumX += px;
          cnt++;
        }
      }
    }
    const fx = cnt > 0 ? (sumX / cnt) / tr.width : 0.5;
    const cx = tr.width * fx;
    const cy = tr.height * 0.155;
    const rad = Math.max(tr.width, tr.height) * 0.185;
    c.drawImage(tr, cx - rad, cy - rad, rad * 2, rad * 2, 0, 0, sz, sz);
  }

  if (halftone) {
    c.fillStyle = 'rgba(20, 18, 16, 0.11)';
    for (let dy = 2; dy < sz; dy += 4) {
      for (let dx = 2; dx < sz; dx += 4) c.fillRect(dx, dy, 1.6, 1.6);
    }
  }
  return cv;
}

function getWinnerAttackDrawable(fighter) {
  if (!fighter) return null;
  if (!fighter.isSilhouetteMasked && fighter.actionImgs) {
    for (const key of ['sp', 'kick', 'upper', 'punch', 'throw']) {
      const im = fighter.actionImgs[key];
      if (im && im.complete && im.naturalWidth > 0) return im;
    }
  }
  return getFighterDrawable(fighter, false);
}

function getLoserHurtDrawable(fighter) {
  if (!fighter) return null;
  const hasHurt = Boolean(fighter.hurtDataUrl || fighter.hurtImg || fighter.hurtCanvas);
  return getFighterDrawable(fighter, hasHurt);
}

function makeTintedCloneCanvas(trimmed, mode = 'mono') {
  const cv = document.createElement('canvas');
  cv.width = trimmed.width;
  cv.height = trimmed.height;
  const c = cv.getContext('2d');
  if (mode === 'ghost') c.globalAlpha = 0.45;
  c.drawImage(trimmed, 0, 0);
  if (mode === 'mono' || mode === 'gold') {
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = mode === 'gold' ? 'rgba(245, 158, 11, 0.62)' : 'rgba(51, 65, 85, 0.72)';
    c.fillRect(0, 0, cv.width, cv.height);
  }
  return cv;
}

function extractMatchContext(summary = {}, variantIdx = 0) {
  const en = isEn();
  const stageMode = summary.stageMode || 'ohajiki';
  const p1Won = typeof summary.p1Won === 'boolean'
    ? summary.p1Won
    : (summary.p1Wins || 0) >= (summary.p2Wins || 0);

  const winPlayer = (p1Won ? summary.p1Name : summary.p2Name) || (en ? 'Player 1' : 'プレイヤー1');
  const losePlayer = (p1Won ? summary.p2Name : summary.p1Name) || 'CPU';
  const winScore = Number(p1Won ? summary.p1Wins : summary.p2Wins) || 0;
  const loseScore = Number(p1Won ? summary.p2Wins : summary.p1Wins) || 0;
  const winFighter = p1Won ? summary.p1Fighter : summary.p2Fighter;
  const loseFighter = p1Won ? summary.p2Fighter : summary.p1Fighter;

  const winTitle = winFighter?.isSilhouetteMasked
    ? (en ? 'Mystery Rival' : '謎のチャレンジャー')
    : (winFighter?.title || winPlayer);
  const loseTitle = loseFighter?.isSilhouetteMasked
    ? (en ? 'Mystery Rival' : '謎のチャレンジャー')
    : (loseFighter?.title || losePlayer);

  const rawWinQuip = !winFighter?.isSilhouetteMasked ? (winFighter?.quips?.attack || '') : '';
  const rawLoseQuip = !loseFighter?.isSilhouetteMasked ? (loseFighter?.quips?.fall || loseFighter?.quips?.hit || '') : '';
  const winQuip = rawWinQuip.trim() || (en ? 'Too easy!!' : 'よっ余裕〜♪');
  const loseQuip = rawLoseQuip.trim() || (en ? 'Wait, time out!!' : '覚えてろよ…!!');

  const stackCount = Math.max(2, Number(summary.stackCount) || 8);
  const maxHeightMeters = Number.isFinite(summary.maxHeightMeters) && summary.maxHeightMeters > 0
    ? Number(summary.maxHeightMeters).toFixed(1)
    : (stackCount * 1.28).toFixed(1);
  const maxKmh = Math.max(96, Math.round(Number(summary.maxKmh) || 168));
  const wallsPassed = Math.max(1, Number(summary.wallsPassed) || Number(summary.targetWins) || 6);
  const targetWins = Math.max(1, Number(summary.targetWins) || 3);
  const v = Math.abs(Math.floor(variantIdx)) % 3;

  const now = new Date();
  const dateStr = en
    ? `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`
    : `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`;

  // 種目ごとの見出し・戦評記事・バラエティテロップ・地中カメラ深度を生成
  let spec;
  if (stageMode === 'bridge') {
    const headlinesJa = [
      `${loseTitle} ${stackCount}段目で大自爆!!`,
      `人間違法建築${maxHeightMeters}m 無残に大崩落!!`,
      `${winTitle} 奇跡のバランス完勝!!`
    ];
    const telopsJa = [
      `高さ${maxHeightMeters}mで欲張り投下→大惨事ｗｗ`,
      `${stackCount}段積んだ人間タワー、1秒で更地にｗｗ`,
      `物理法則をナメた結果がこちらですｗｗ`
    ];
    spec = en ? {
      issueNo: `TOWER EXTRA #${stackCount}`,
      kickerBadge: 'COLLAPSE SCOOP',
      kickerText: `Wobble Tower Finale! ${stackCount}-Fighter ${maxHeightMeters}m Illegal Human Tower Crashes Down`,
      mainHeadline: `${loseTitle} Topples ${stackCount}-Stack!!`,
      vertSub1: ` collapsed at ${maxHeightMeters}m!`,
      vertSub2: 'Greedy 15° tilt seals doom',
      photoBadge: 'COLLAPSE MOMENT',
      photoCaption: `▲ ${loseTitle} (right) tumbling down with the ${stackCount}-fighter tower while ${winTitle} survives.`,
      faceBoxTitle: 'EXCLUSIVE: CULPRIT FACE',
      faceCaption1: '▲ Instant regret mid-collapse',
      faceCaption2: `"${loseQuip}"`,
      articleTag: 'REPORT',
      articleLines: [
        `A historic ${stackCount}-fighter (${maxHeightMeters}m) collapse rocked the Wobble Tower arena today.`,
        `The tower held steady until ${loseTitle} dropped at a reckless angle, hooking an ankle at the summit`,
        `and sending everyone crashing into the abyss. Winner ${winTitle} laughed: "${winQuip}"`,
        `while ${loseTitle}'s camp blamed "a sudden gust of wind and slippery fingers."`
      ],
      weeklyAdText: 'Monthly "Illegal Human Architecture": Secret 15-degree traps that ruin your friend’s turn! (Fake)',
      podiumBanner: `Wobble Tower ${stackCount}-Stack (${maxHeightMeters}m) Champion!!`,
      podiumDepth: `(Fell from ${maxHeightMeters}m / Buried 2.4m deep)`,
      tvCornerPill1: 'PRIME SPECIAL!',
      tvCornerPill2: `TOWER ${maxHeightMeters}m`,
      tvCornerTitle: 'Human Tower Collapse GP',
      tvLiveMetric: `HEIGHT ${maxHeightMeters}m CRASH`,
      tvArrowTag: `Culprit falling from ${stackCount}th floor`,
      tvStampBadge: '[BREAKING] ARCHITECTURAL FAIL',
      tvMainTelop: `${stackCount}-Stack Tower Destroyed in 1 Sec lol`
    } : {
      issueNo: `建築惨事号外 ${stackCount}号`,
      kickerBadge: '大崩落スクープ',
      kickerText: `ぐらぐらバランスタワー決着！${stackCount}体積み・高さ${maxHeightMeters}mの人間違法建築が轟音倒壊`,
      mainHeadline: headlinesJa[v],
      vertSub1: `記録${maxHeightMeters}mで無残崩壊！`,
      vertSub2: '欲張り15度回転が命取り',
      photoBadge: '倒壊決定的瞬間',
      photoCaption: `▲${stackCount}体目を強引にねじ込みタワーごと崩れ落ちる${loseTitle}（右）と、無傷の${winTitle}（左）＝特設台座`,
      faceBoxTitle: '本紙独占！戦犯の顔面',
      faceCaption1: '▲崩した瞬間の絶望的な表情',
      faceCaption2: `談話「${loseQuip}」`,
      articleTag: '崩落検証',
      articleLines: [
        `交互に人間を積み上げる「ぐらぐらバランスタワー」で${stackCount}体積み（${maxHeightMeters}m）の歴史的大崩落が発生した。`,
        `絶妙なバランスで耐えていた人間タワーだったが、${loseTitle}が無謀な角度で頂上へ投下。手足が引っかかった瞬間に`,
        `重心限界を突破し、全員が雪崩のように場外へ転落した。勝利した${winTitle}は「${winQuip}」と余裕の高笑い。`,
        `一方、戦犯となった${loseTitle}陣営は「指が滑っただけ。台座が傾いていた」と苦しい言い訳を残している。`
      ],
      weeklyAdText: '別冊『人間違法建築ガイド』！「絶対に崩れない脇締めポーズ」「相手の足場を悪くする嫌がらせ投下術」(嘘)',
      podiumBanner: `ぐらぐらタワー ${stackCount}体積み(${maxHeightMeters}m) 制覇記念!!`,
      podiumDepth: `（${maxHeightMeters}m頂上から落下・地下2.4m）`,
      tvCornerPill1: '金曜ゴールデン特番！',
      tvCornerPill2: `${stackCount}体積み決着`,
      tvCornerTitle: '人間タワー大崩落グランプリ',
      tvLiveMetric: `崩壊高度 ${maxHeightMeters}m 記録`,
      tvArrowTag: `${stackCount}段目から真っ逆さまの戦犯`,
      tvStampBadge: '【悲報】違法建築崩壊',
      tvMainTelop: telopsJa[v]
    };
  } else if (stageMode === 'ragdoll') {
    const headlinesJa = [
      `${winTitle} 顔面粉砕K.O.劇勝!!`,
      `${loseTitle} ガード崩壊で白目沈没!!`,
      `3すくみ完全掌握！${winTitle}圧勝!!`
    ];
    const telopsJa = [
      `容赦ゼロの顔面ラッシュで営業終了ｗｗ`,
      `読み合い全敗でサンドバッグ状態にｗｗ`,
      `必殺フルコンボ直撃！意識が成層圏へｗｗ`
    ];
    spec = en ? {
      issueNo: '1V1 FIGHT EXTRA',
      kickerBadge: 'RINGSIDE SCOOP',
      kickerText: `Slapstick 1v1 ${winScore}-${loseScore} Finale! Relentless Combo Leaves Rival Speechless`,
      mainHeadline: `${winTitle} Scores Brutal KO!!`,
      vertSub1: 'Guard shattered in seconds!',
      vertSub2: 'Zero mercy full-combo finish',
      photoBadge: 'RINGSIDE SNAP',
      photoCaption: `▲ ${winTitle} unleashing the decisive blow as ${loseTitle} goes flying across the ring.`,
      faceBoxTitle: 'EXCLUSIVE: KO FACE',
      faceCaption1: '▲ Soul leaving body on impact',
      faceCaption2: `"${loseQuip}"`,
      articleTag: 'BOUT LOG',
      articleLines: [
        `${winTitle} dominated today's Slapstick 1v1 showdown with a decisive ${winScore}-${loseScore} victory.`,
        `Reading every guard and charge attempt cleanly, ${winTitle} landed a devastating special rush that sent`,
        `${loseTitle} crashing to the canvas. "${winQuip}" boasted the champ in the post-fight interview,`,
        `while a dazed ${loseTitle} muttered "${loseQuip}" from the stretcher.`
      ],
      weeklyAdText: 'Weekly "Frame-Trap Bible": How to bait guard breaks with hilarious poses! On sale now (Fake)',
      podiumBanner: `Slapstick 1v1 (${winScore}-${loseScore}) Undisputed Champ!!`,
      podiumDepth: '(Uppercut through ring floor: -1.9m)',
      tvCornerPill1: 'FIGHT SPECIAL!',
      tvCornerPill2: `1V1 ${winScore}-${loseScore} KO`,
      tvCornerTitle: 'No-Mercy Slapstick Brawl SP',
      tvLiveMetric: 'COMBO DAMAGE 999%',
      tvArrowTag: 'Rival regretting every life choice',
      tvStampBadge: '[BROADCAST ACCIDENT] KO',
      tvMainTelop: 'Zero-Mercy Combo Ends Career in 3s lol'
    } : {
      issueNo: '格闘特報 第89号',
      kickerBadge: 'リング緊急特報',
      kickerText: `ぼこすかタイマンバトル ${winScore}-${loseScore} 決着！無慈悲なフルコンボで相手が原型喪失`,
      mainHeadline: headlinesJa[v],
      vertSub1: 'ガード粉砕ピヨり直撃！',
      vertSub2: '三すくみ完全掌握の圧勝劇',
      photoBadge: 'リング決定的瞬間',
      photoCaption: `▲渾身の決め技を叩き込む${winTitle}（左）と、白目を剥いて宙を舞う${loseTitle}（右）＝特設コロシアム`,
      faceBoxTitle: '本紙独占！KO瞬間の顔面',
      faceCaption1: '▲魂が完全に抜けた決定的瞬間',
      faceCaption2: `談話「${loseQuip}」`,
      articleTag: '格闘戦評',
      articleLines: [
        `実写格闘「ぼこすかタイマンバトル」頂上決戦は、${winTitle}がスコア${winScore}―${loseScore}で豪快なKO勝利を収めた。`,
        `相手のガードと溜め攻撃を完璧に読み切った${winTitle}は、隙を見逃さず怒涛の必殺ラッシュを顔面へ直撃させた。`,
        `勝利インタビューでは「${winQuip}」と仁王立ちで勝利宣言。一方、マットに沈んだ${loseTitle}陣営は`,
        `「ボタン連打で親指がつっただけ。次は6技ポーズを全部変顔にして撹乱する」と再戦を誓った。`
      ],
      weeklyAdText: '週刊『実写格ゲー攻略』特大号！「見た目だけで相手を笑わせてガードを解く禁断ポーズ集」発売中(嘘)',
      podiumBanner: `ぼこすかタイマン ${winScore}-${loseScore} 完全決着!! 王者記念`,
      podiumDepth: '（必殺ラッシュで床貫通・地下1.9m）',
      tvCornerPill1: '格闘ゴールデン特番！',
      tvCornerPill2: `タイマン ${winScore}-${loseScore}`,
      tvCornerTitle: '顔面崩壊タイマン選手権SP',
      tvLiveMetric: '顔面ヒット率 999%',
      tvArrowTag: '読み合い全敗で吹っ飛ぶ被害者',
      tvStampBadge: '【悲報】サンドバッグ化',
      tvMainTelop: telopsJa[v]
    };
  } else if (stageMode === 'wallhole') {
    const headlinesJa = [
      `${loseTitle} カベ穴激突で水没消滅!!`,
      `${wallsPassed}枚突破の死闘！${winTitle}生還!!`,
      `無慈悲なカベ穴＆サメの餌食に!!`
    ];
    const telopsJa = [
      `カベ穴に顔面激突→サメの餌食で終了ｗｗ`,
      `ポーズがデカすぎて穴に1ミリも入らずｗｗ`,
      `45度回転ミスって豪快に水プール直行ｗｗ`
    ];
    spec = en ? {
      issueNo: `PANIC EXTRA #${wallsPassed}`,
      kickerBadge: 'POOL CRASH SCOOP',
      kickerText: `Panic Obstacle Run! ${wallsPassed} Waves Cleared Before Hilarious Wall-Slam Splashdown`,
      mainHeadline: `${loseTitle} Slams Wall & Sinks!!`,
      vertSub1: `${wallsPassed} obstacles cleared!`,
      vertSub2: 'Shark pool claims another victim',
      photoBadge: 'SPLASH SNAP',
      photoCaption: `▲ ${winTitle} clears the cutout wall cleanly while ${loseTitle} bounces straight toward the shark pool.`,
      faceBoxTitle: 'EXCLUSIVE: SPLASH FACE',
      faceCaption1: '▲ 0.1s before hitting the water',
      faceCaption2: `"${loseQuip}"`,
      articleTag: 'CRASH LOG',
      articleLines: [
        `Chaos erupted at the Panic Obstacle Run pool as ${winTitle} outlasted ${loseTitle} past ${wallsPassed} waves.`,
        `Faced with a high-speed angled wall and leaping shark combo, ${loseTitle} rotated 45° the wrong way and`,
        `slammed full-body into the wall, splashing straight into the pool. "${winQuip}" cheered ${winTitle},`,
        `while a soaking-wet ${loseTitle} insisted "my pose hitbox was just too muscular for that hole!"`
      ],
      weeklyAdText: 'Monthly "Shark & Wall Survival": Why wide star-poses always get stuck in narrow gates! (Fake)',
      podiumBanner: `Panic Obstacle Run (${wallsPassed} Waves) Survivor!!`,
      podiumDepth: '(Launched off wall into crater: -2.0m)',
      tvCornerPill1: 'ATHLETIC GP!',
      tvCornerPill2: `${wallsPassed} WAVES`,
      tvCornerTitle: ' Extreme Cutout Wall Panic SP',
      tvLiveMetric: `WAVE ${wallsPassed} SPLASHDOWN`,
      tvArrowTag: 'Pose way too wide for the hole',
      tvStampBadge: '[SPLASH] SHARK BAIT',
      tvMainTelop: 'Rotated Wrong Way -> Instant Shark Bait lol'
    } : {
      issueNo: `水没特報 第${wallsPassed}号`,
      kickerBadge: 'プール大惨事特報',
      kickerText: `ドキドキしょうがいパニック決着！${wallsPassed}枚突破の猛スピード死闘で豪快ドボン事故`,
      mainHeadline: headlinesJa[v],
      vertSub1: `激走${wallsPassed}枚突破の死闘！`,
      vertSub2: '手足引っかかりサメ池へ直行',
      photoBadge: '水没決定的瞬間',
      photoCaption: `▲カベ穴を華麗に抜ける${winTitle}（左）と、壁に激突しサメプールへ吹っ飛ぶ${loseTitle}（右）＝水上特設会場`,
      faceBoxTitle: '本紙独占！水没直前の顔面',
      faceCaption1: '▲壁に引っかかった絶望の瞬間',
      faceCaption2: `談話「${loseQuip}」`,
      articleTag: '水没検証',
      articleLines: [
        `迫る壁穴とサメをかわす「ドキドキしょうがいパニック」は、${wallsPassed}枚に及ぶ高速サバイバルの末${winTitle}が勝利した。`,
        `斜めゲートとハードルの複合コンボに対し、${loseTitle}は45度回転の向きを痛恨の逆入力。自慢の手足がカベに`,
        `豪快に引っかかり、水しぶきを上げてサメプールへと消えた。生き残った${winTitle}は「${winQuip}」とガッツポーズ。`,
        `ずぶ濡れで救出された${loseTitle}は「穴の方が自分のポーズより狭かった。設計ミスだ」と抗議している。`
      ],
      weeklyAdText: '月刊『人間カベ穴測量』！「大の字ポーズで後悔しないための45度回転ドリル」全国のプールで発売中(嘘)',
      podiumBanner: `しょうがいパニック ${wallsPassed}枚突破サバイバル王者!!`,
      podiumDepth: '（カベ穴激突から床めり込み・地下2.0m）',
      tvCornerPill1: '水上アスレチック特番',
      tvCornerPill2: `突破 ${wallsPassed}枚`,
      tvCornerTitle: '激突！人間カベ穴サバイバルSP',
      tvLiveMetric: '水没インパクト 999%',
      tvArrowTag: '穴に1ミリも入らず弾かれる被害者',
      tvStampBadge: '【悲報】サメ池へ直行',
      tvMainTelop: telopsJa[v]
    };
  } else if (stageMode === 'findclone') {
    const headlinesJa = [
      `${winTitle} 変装大群衆から秒速確保!!`,
      `${loseTitle} お手つきフリーズ大自滅!!`,
      `34人のニセモノ完全看破！神の動体視力!!`
    ];
    const telopsJa = [
      `34人のニセモノ大群衆から0.8秒で確保ｗｗ`,
      `グラサン偽物に騙されお手つきフリーズｗｗ`,
      `自分のキャラなのに本物を見失う放送事故ｗｗ`
    ];
    spec = en ? {
      issueNo: 'SPOTTER EXTRA #34',
      kickerBadge: 'EYEWITNESS SCOOP',
      kickerText: `Clone Hide & Seek ${winScore}-${loseScore}! Eagle-Eyed Winner Spots Real Target in Chaotic Crowd`,
      mainHeadline: `${winTitle} Nails Instant Spot!!`,
      vertSub1: '34 fake clones exposed!',
      vertSub2: 'Rival frozen by fake disguise',
      photoBadge: 'CAPTURE MOMENT',
      photoCaption: `▲ Disguised fake clones scatter as ${winTitle}'s spotlight locks straight onto ${loseTitle}!`,
      faceBoxTitle: 'EXCLUSIVE: CAUGHT FACE',
      faceCaption1: '▲ Busted hiding in the crowd',
      faceCaption2: `"${loseQuip}"`,
      articleTag: 'ANALYSIS',
      articleLines: [
        `${winTitle} clinched Clone Hide & Seek ${winScore}-${loseScore} with superhuman observation skills today.`,
        `Despite dozens of golden, monochrome, and party-hat impostors swarming the stage, ${winTitle} pinpointed`,
        `the lone genuine target in a split second. Meanwhile, ${loseTitle} tapped a sunglasses decoy and froze`,
        `for 1.0s in shame. "${winQuip}" grinned ${winTitle}, while ${loseTitle} asked for an eye exam.`
      ],
      weeklyAdText: 'New Book "How to Spot Fake Friends": Don’t get fooled by a fake mustache & clown nose! (Fake)',
      podiumBanner: `Clone Hide & Seek (${winScore}-${loseScore}) Master Detective!!`,
      podiumDepth: '(Tackled on capture & buried: -1.7m)',
      tvCornerPill1: 'QUIZ SPECIAL!',
      tvCornerPill2: `SCORE ${winScore}-${loseScore}`,
      tvCornerTitle: '34-Clone Impostor Hunt GP',
      tvLiveMetric: 'SPOT SPEED 0.82 SEC',
      tvArrowTag: 'Instantly busted in the crowd',
      tvStampBadge: '[BUSTED] ZERO STEALTH',
      tvMainTelop: 'Fooled by Fake Mustache -> Instant Loss lol'
    } : {
      issueNo: '捜査特報 第34号',
      kickerBadge: '神眼スクープ',
      kickerText: `ぞろぞろニセモノかくれんぼ ${winScore}-${loseScore} 決着！変装大群衆から本物1体を秒速捕獲`,
      mainHeadline: headlinesJa[v],
      vertSub1: 'ニセモノ34体を完全看破！',
      vertSub2: '偽ヒゲに騙され痛恨フリーズ',
      photoBadge: '確保の決定的瞬間',
      photoCaption: `▲白黒・金・変装ニセモノ軍団が逃げ惑う中、スポットライトで一発確保される${loseTitle}（中央）＝特設スタジオ`,
      faceBoxTitle: '本紙独占！確保瞬間の顔面',
      faceCaption1: '▲群衆の中でバレた瞬間の顔',
      faceCaption2: `談話「${loseQuip}」`,
      articleTag: '捜査戦評',
      articleLines: [
        `変装大群衆から本物を探す「ぞろぞろニセモノかくれんぼ」は、${winTitle}が${winScore}―${loseScore}の早押し圧勝を飾った。`,
        `グラサンや赤鼻を付けた大量のニセモノが画面中を埋め尽くす中、${winTitle}は開幕わずかコンマ数秒で本物を一発捕獲。`,
        `対する${loseTitle}は金ピカ偽物を連打して1秒フリーズする自滅ぶりを見せた。勝者は「${winQuip}」とドヤ顔、`,
        `敗れた${loseTitle}は「自分がどれか自分でも分からなくなった」と深刻なアイデンティティ崩壊を語っている。`
      ],
      weeklyAdText: '新刊『ニセモノ見破り検定1級』！「ピエロ鼻とサングラスだけで人はここまで騙される」好評発売中(嘘)',
      podiumBanner: `ニセモノかくれんぼ ${winScore}-${loseScore} 神の動体視力王者!!`,
      podiumDepth: '（確保タックルで床貫通・地下1.7m）',
      tvCornerPill1: 'クイズ超人特番！',
      tvCornerPill2: `早押し ${winScore}-${loseScore}`,
      tvCornerTitle: 'ニセモノ大群衆一斉摘発SP',
      tvLiveMetric: '発見スピード 0.8秒!!',
      tvArrowTag: '開始0.8秒で確保されたターゲット',
      tvStampBadge: '【悲報】潜伏0秒バレ',
      tvMainTelop: telopsJa[v]
    };
  } else if (stageMode === 'grandprix') {
    const totalEv = Math.max(3, winScore + loseScore);
    spec = en ? {
      issueNo: 'H-1 GP CHAMPION EXTRA',
      kickerBadge: 'GRAND CHAMPION',
      kickerText: `H-1 Grand Prix Tour Complete! ${winTitle} Claims Overall Crown (${winScore}/${totalEv} Events Won)`,
      mainHeadline: `${winTitle} Crowned H-1 King!!`,
      vertSub1: `${winScore} victories in ${totalEv}-event tour!`,
      vertSub2: 'Total domination across physics',
      photoBadge: 'GRAND FINALE',
      photoCaption: `▲ Grand Champion ${winTitle} hoisting victory while runner-up ${loseTitle} goes flying in the finale.`,
      faceBoxTitle: 'RUNNER-UP REGRET FACE',
      faceCaption1: '▲ Crushed in the final tour event',
      faceCaption2: `"${loseQuip}"`,
      articleTag: 'GP FINALE',
      articleLines: [
        `${winTitle} conquered the grueling ${totalEv}-event H-1 Grand Prix tour today with ${winScore} total stage wins.`,
        `Adapting seamlessly across sling physics, tower stacking, brawling, obstacles, and crowd spotting,`,
        `${winTitle} left runner-up ${loseTitle} in the dust. "${winQuip}" declared the newly crowned H-1 King,`,
        `while ${loseTitle} demanded a 10-event rematch tour immediately.`
      ],
      weeklyAdText: 'Official H-1 Yearbook: "100 Legendary Poses That Ruled the Toybox Tour" — Collector Edition (Fake)',
      podiumBanner: `H-1 GRAND PRIX OVERALL CHAMPION (${winScore} Wins)!!`,
      podiumDepth: '(Crushed by GP trophy weight: -2.5m)',
      tvCornerPill1: 'H-1 GRAND PRIX!',
      tvCornerPill2: `${winScore}/${totalEv} WINS`,
      tvCornerTitle: 'H-1 Toybox Championship Finale',
      tvLiveMetric: 'OVERALL GRAND CHAMP',
      tvArrowTag: 'Runner-up blown away in finale',
      tvStampBadge: '[CROWNED] H-1 KING',
      tvMainTelop: `Conquered ${totalEv}-Game Tour! True Toybox King lol`
    } : {
      issueNo: 'H-1総合優勝 特別号外',
      kickerBadge: '総合優勝スクープ',
      kickerText: `H-1グランプリ全${totalEv}種目ツアー決着！${winTitle}が通算${winScore}勝で総合王座を戴冠`,
      mainHeadline: `${winTitle} H-1総合王者に君臨!!`,
      vertSub1: `全${totalEv}戦${winScore}勝の完全制覇！`,
      vertSub2: '人間おもちゃ界の頂点へ到達',
      photoBadge: '総合決着の瞬間',
      photoCaption: `▲全${totalEv}種目の激闘を制した絶対王者${winTitle}（左）と、最終戦で力尽きた${loseTitle}（右）＝H-1決勝会場`,
      faceBoxTitle: '本紙独占！準優勝の顔面',
      faceCaption1: '▲総合王座を逃した無念の表情',
      faceCaption2: `談話「${loseQuip}」`,
      articleTag: 'GP総括',
      articleLines: [
        `多種目連戦ツアー「H-1グランプリ」決勝が盛大に開催され、${winTitle}が${totalEv}戦${winScore}勝で総合優勝を果たした。`,
        `物理・反射神経・観察力のすべてが問われる過酷な連戦を圧倒的なポーズ性能で駆け抜け、ライバルの${loseTitle}を`,
        `退けた。表彰式で新王者は「${winQuip}」と黄金トロフィーを高々と掲げ、敗れた${loseTitle}陣営は`,
        `「次は全身写真を撮り直してリベンジする」と涙ながらに会場を後にした。`
      ],
      weeklyAdText: '永久保存版『H-1グランプリ歴代名勝負録』！「伝説の逆転ポーズ100選」特別付録ハリセン付き発売中(嘘)',
      podiumBanner: `H-1グランプリ 総合チャンピオン戴冠記念 (${totalEv}戦${winScore}勝)!!`,
      podiumDepth: '（連戦疲労で地面へ直滑降・地下2.5m）',
      tvCornerPill1: 'H-1決勝ゴールデンスペシャル',
      tvCornerPill2: `${totalEv}戦${winScore}勝制覇`,
      tvCornerTitle: '人間おもちゃ王決定戦ファイナル',
      tvLiveMetric: 'H-1総合チャンピオン誕生',
      tvArrowTag: '連戦の果てに力尽きた準優勝者',
      tvStampBadge: '【速報】初代H-1王者爆誕',
      tvMainTelop: `全${totalEv}種目ツアー完全制覇！圧倒的王者ｗｗ`
    };
  } else {
    // Default: GAME 01 おはじきスマッシュ (ohajiki)
    const headlinesJa = [
      `${loseTitle} 顔面崩壊で場外消滅!!`,
      `時速${maxKmh}km衝撃！${winTitle}圧勝!!`,
      `クッション壁粉砕！成層圏へ射出!!`
    ];
    const telopsJa = [
      `開幕フルスイングで場外ホームランｗｗ`,
      `時速${maxKmh}kmで壁ごと成層圏へ消滅ｗｗ`,
      `当たり判定デカすぎて逃げ場ゼロｗｗ`
    ];
    spec = en ? {
      issueNo: `SMASH EXTRA #${maxKmh}`,
      kickerBadge: 'BREAKING SCOOP',
      kickerText: `Ohajiki Smash ${winScore}-${loseScore} Finale! ${maxKmh}km/h Full-Power Launch Obliterates Ring Wall`,
      mainHeadline: `${loseTitle} Blasted Out at ${maxKmh}km/h!!`,
      vertSub1: `Shocking ${maxKmh}km/h ring-out!`,
      vertSub2: 'Gravity and dignity completely lost',
      photoBadge: 'IMPACT SCOOP',
      photoCaption: `▲ ${loseTitle} (right) launched into orbit by ${winTitle}'s ruthless ${maxKmh}km/h smash.`,
      faceBoxTitle: 'EXCLUSIVE: IMPACT FACE',
      faceCaption1: '▲ Exact moment consciousness left',
      faceCaption2: `"${loseQuip}"`,
      articleTag: 'RINGSIDE',
      articleLines: [
        `${winTitle} crushed ${loseTitle} ${winScore}-${loseScore} in today's Ohajiki Smash championship bout.`,
        `Unleashing a ${maxKmh}km/h meteor bank-shot, ${winTitle} shattered the outer cushion walls and blasted`,
        `${loseTitle} clean out of the stadium. "${winQuip}" laughed the victorious striker afterward,`,
        `while ${loseTitle}'s team claimed "it was just a tailwind — next time we’re equipping Face Mask!"`
      ],
      weeklyAdText: 'Monthly "Hitbox Violence": Unstoppable Dogeza poses & how to taunt friends safely! (Fake)',
      podiumBanner: `Ohajiki Smash (${winScore}-${loseScore}) Ring-Out Champion!!`,
      podiumDepth: `(Blasted at ${maxKmh}km/h / Buried 1.8m deep)`,
      tvCornerPill1: 'PRIME VARIETY!',
      tvCornerPill2: `SMASH ${winScore}-${loseScore}`,
      tvCornerTitle: 'Broadcast Accident Impact GP',
      tvLiveMetric: `TOP SPEED ${maxKmh} km/h`,
      tvArrowTag: `Launched at ${maxKmh}km/h into orbit`,
      tvStampBadge: '[BREAKING] RING-OUT FAIL',
      tvMainTelop: `Blasted at ${maxKmh}km/h in 3 Seconds Flat lol`
    } : {
      issueNo: `特別号外 第${maxKmh}号`,
      kickerBadge: '緊急スクープ',
      kickerText: `おはじきスマッシュ ${winScore}-${loseScore} 決着！最高時速${maxKmh}kmの大激突で場外大惨事`,
      mainHeadline: headlinesJa[v],
      vertSub1: `衝撃${maxKmh}km吹っ飛び！`,
      vertSub2: '重力と尊厳を完全紛失',
      photoBadge: '本紙スクープ撮',
      photoCaption: `▲無慈悲なスマッシュで場外へ射出される${loseTitle}（右）。審判も「綺麗な白目だ」と絶句＝特設土俵`,
      faceBoxTitle: '本紙独占！問題の顔面',
      faceCaption1: '▲完全に意識が飛んだ決定的瞬間',
      faceCaption2: `談話「${loseQuip}」`,
      articleTag: '本紙戦評',
      articleLines: [
        `本日行われた「おはじきスマッシュ」頂上決戦は、${winTitle}がスコア${winScore}―${loseScore}で圧勝した。`,
        `渾身のフルパワースマッシュを正面から浴びた${loseTitle}は、クッション壁を道連れに最高時速${maxKmh}キロで`,
        `音速の場外消滅。試合後、勝利した${winTitle}は「${winQuip}」と豪快に高笑い。`,
        `一方、担架で運ばれた${loseTitle}陣営は「風が強かっただけ。次はポーズを撮り直して出直す」と言い訳を残した。`
      ],
      weeklyAdText: '月刊『当たり判定の暴力』特大号！「絶対に落ちない土下座ポーズ」「友達を失わない煽り術」発売中(嘘)',
      podiumBanner: `おはじきスマッシュ ${winScore}-${loseScore} 完全決着!! 王者記念`,
      podiumDepth: `（時速${maxKmh}kmで地面直撃・地下1.8m）`,
      tvCornerPill1: '金曜ゴールデン特番！',
      tvCornerPill2: `おはじき ${winScore}-${loseScore}`,
      tvCornerTitle: '顔面崩壊グランプリSP',
      tvLiveMetric: `最高時速 ${maxKmh}km 記録!!`,
      tvArrowTag: `時速${maxKmh}kmで射出される被害者`,
      tvStampBadge: '【悲報】場外ホームラン',
      tvMainTelop: telopsJa[v]
    };
  }

  const rawWinnerTitleBadge = !winFighter?.isSilhouetteMasked && typeof summary.winnerTitleBadge === 'string'
    ? summary.winnerTitleBadge.trim().slice(0, 28)
    : '';
  const winnerTitleRarity = ['bronze', 'silver', 'gold', 'legend'].includes(summary.winnerTitleRarity)
    ? summary.winnerTitleRarity
    : 'bronze';

  return {
    en,
    stageMode,
    dateStr,
    winPlayer,
    losePlayer,
    winTitle,
    loseTitle,
    winnerTitleBadge: rawWinnerTitleBadge,
    winnerTitleRarity,
    winQuip,
    loseQuip,
    winScore,
    loseScore,
    winFighter,
    loseFighter,
    stackCount,
    maxHeightMeters,
    maxKmh,
    wallsPassed,
    targetWins,
    spec
  };
}

// 種目ごとの専用アクションシーン描画（新聞のメイン写真＆特番バラエティの中央シーン共用）
function drawModeSpecificScene(pc, pw, ph, mc, winTrim, loseHurtTrim, { isNewspaper = true } = {}) {
  applySafeStrokeGuard(pc);
  const mode = mc.stageMode;

  if (mode === 'bridge') {
    if (isNewspaper) {
      pc.fillStyle = '#ded8c8';
      pc.fillRect(0, 0, pw, ph);
      pc.strokeStyle = 'rgba(40,36,30,0.14)';
      pc.lineWidth = 1;
      for (let gy = 24; gy < ph; gy += 28) {
        pc.beginPath(); pc.moveTo(0, gy); pc.lineTo(pw, gy); pc.stroke();
      }
    }
    // 高さ目盛りバー
    const rx = isNewspaper ? pw - 46 : pw - 190;
    const ryTop = isNewspaper ? 22 : 155;
    const ryBot = isNewspaper ? ph - 20 : ph - 185;
    pc.save();
    pc.strokeStyle = isNewspaper ? '#181615' : '#ffe047';
    pc.lineWidth = 3;
    pc.beginPath(); pc.moveTo(rx, ryTop); pc.lineTo(rx, ryBot); pc.stroke();
    for (let ry = ryTop + 14; ry < ryBot; ry += 32) {
      pc.beginPath(); pc.moveTo(rx - 10, ry); pc.lineTo(rx, ry); pc.stroke();
    }
    pc.fillStyle = '#d41424';
    pc.fillRect(rx - 96, ryTop - 2, 90, 28);
    pc.fillStyle = '#ffe81c';
    pc.font = `900 15px ${KAKU_GOTHIC}`;
    pc.textAlign = 'center';
    pc.textBaseline = 'middle';
    pc.fillText(`${mc.maxHeightMeters}m`, rx - 51, ryTop + 12);
    pc.restore();

    // 台座＋崩れ落ちるタワー
    const baseCx = isNewspaper ? pw * 0.48 : pw * 0.54;
    const baseY = isNewspaper ? ph - 44 : ph - 192;
    pc.fillStyle = isNewspaper ? '#5c5346' : '#f59e0b';
    pc.strokeStyle = '#181615';
    pc.lineWidth = 3.5;
    pc.fillRect(baseCx - 98, baseY, 196, 40);
    pc.strokeRect(baseCx - 98, baseY, 196, 40);

    const towerUnits = [
      { img: winTrim, dx: -12, dy: -42, h: isNewspaper ? 105 : 132, rot: 0.14 },
      { img: loseHurtTrim, dx: 10, dy: -102, h: isNewspaper ? 102 : 128, rot: -0.38 },
      { img: winTrim, dx: 34, dy: -162, h: isNewspaper ? 104 : 130, rot: 0.48 }
    ];
    for (const u of towerUnits) {
      pc.save();
      pc.translate(baseCx + u.dx, baseY + u.dy);
      pc.rotate(u.rot);
      const uw = u.img.width * (u.h / Math.max(1, u.img.height));
      pc.drawImage(u.img, -uw / 2, -u.h / 2, uw, u.h);
      pc.restore();
    }

    // 逆さに落下する戦犯（敗者）＋左で勝利ポーズの勝者
    const winSt = isNewspaper ? winTrim : makeStickerCanvas(winTrim, 280, 6, 0.45);
    const wh = isNewspaper ? 218 : winSt.height;
    const ww = isNewspaper ? winTrim.width * (wh / Math.max(1, winTrim.height)) : winSt.width;
    pc.drawImage(winSt, isNewspaper ? 46 : 225, baseY + 34 - wh, ww, wh);

    const loseSt = isNewspaper ? loseHurtTrim : makeStickerCanvas(loseHurtTrim, 248, 6, 0.45);
    pc.save();
    pc.translate(baseCx + (isNewspaper ? 168 : 220), baseY - (isNewspaper ? 108 : 135));
    pc.rotate(2.25);
    const lh = isNewspaper ? 188 : loseSt.height;
    const lw = isNewspaper ? loseHurtTrim.width * (lh / Math.max(1, loseHurtTrim.height)) : loseSt.width;
    pc.drawImage(loseSt, -lw / 2, -lh / 2, lw, lh);
    pc.restore();
    return;
  }

  if (mode === 'wallhole') {
    if (isNewspaper) {
      pc.fillStyle = '#d9e3e8';
      pc.fillRect(0, 0, pw, ph);
    }
    // 迫る赤い巨大カベ穴ブロック＋下部プール水面＆サメ背びれ
    const wallX = isNewspaper ? pw * 0.44 : pw * 0.50;
    const wallY = isNewspaper ? 42 : 178;
    const wallW = isNewspaper ? 176 : 210;
    const wallH = isNewspaper ? 215 : 275;
    pc.save();
    pc.fillStyle = isNewspaper ? '#b83227' : '#ef233c';
    pc.strokeStyle = '#181615';
    pc.lineWidth = 4;
    pc.fillRect(wallX - wallW / 2, wallY, wallW, wallH);
    pc.strokeRect(wallX - wallW / 2, wallY, wallW, wallH);
    // カベの中央くり抜き穴
    pc.fillStyle = isNewspaper ? '#f0ead8' : 'rgba(20, 14, 48, 0.68)';
    pc.fillRect(wallX - 38, wallY + 56, 76, wallH - 56);
    pc.strokeStyle = '#ffe047';
    pc.lineWidth = 3.5;
    pc.strokeRect(wallX - 38, wallY + 56, 76, wallH - 56);

    // 水面＋サメのヒレ
    const poolY = wallY + wallH;
    pc.fillStyle = isNewspaper ? '#7c98ad' : 'rgba(0, 180, 255, 0.82)';
    pc.fillRect(isNewspaper ? 0 : 180, poolY, isNewspaper ? pw : pw - 320, isNewspaper ? ph - poolY : 68);
    // Shark fin
    pc.fillStyle = '#334155';
    pc.beginPath();
    const fx = wallX + (isNewspaper ? 182 : 250);
    pc.moveTo(fx - 24, poolY + 10);
    pc.quadraticCurveTo(fx + 6, poolY - 34, fx + 22, poolY - 32);
    pc.quadraticCurveTo(fx + 10, poolY - 6, fx + 20, poolY + 10);
    pc.closePath();
    pc.fill();
    pc.stroke();
    pc.restore();

    // 左：華麗に突破した勝者 ／ 右：壁に激突しサメ池へ吹っ飛ぶ敗者
    const winSt = isNewspaper ? winTrim : makeStickerCanvas(winTrim, 305, 6, 0.45);
    const wh = isNewspaper ? 236 : winSt.height;
    const ww = isNewspaper ? winTrim.width * (wh / Math.max(1, winTrim.height)) : winSt.width;
    pc.drawImage(winSt, isNewspaper ? 52 : 235, poolY - wh + 14, ww, wh);

    const loseSt = isNewspaper ? loseHurtTrim : makeStickerCanvas(loseHurtTrim, 275, 6, 0.45);
    pc.save();
    pc.translate(wallX + (isNewspaper ? 145 : 235), wallY + wallH * 0.56);
    pc.rotate(1.05);
    const lh = isNewspaper ? 220 : loseSt.height;
    const lw = isNewspaper ? loseHurtTrim.width * (lh / Math.max(1, loseHurtTrim.height)) : loseSt.width;
    pc.drawImage(loseSt, -lw / 2, -lh / 2, lw, lh);
    pc.restore();
    return;
  }

  if (mode === 'findclone') {
    if (isNewspaper) {
      pc.fillStyle = '#e5decb';
      pc.fillRect(0, 0, pw, ph);
    }
    // 周囲に白黒・金・半透明のニセモノ群衆を配置し、中央ターゲットを金リングで一発確保！
    const monoClone = makeTintedCloneCanvas(loseHurtTrim, 'mono');
    const goldClone = makeTintedCloneCanvas(winTrim, 'gold');
    const ghostClone = makeTintedCloneCanvas(loseHurtTrim, 'ghost');
    const crowdCoords = isNewspaper
      ? [[225, 130, monoClone, -0.15], [320, 210, goldClone, 0.12], [595, 125, ghostClone, 0.25], [615, 238, monoClone, -0.2], [405, 108, ghostClone, 0.08]]
      : [[485, 330, monoClone, -0.15], [580, 415, goldClone, 0.14], [935, 295, ghostClone, 0.22], [960, 445, monoClone, -0.18], [670, 295, ghostClone, 0.08]];
    for (const [cx, cy, cImg, rot] of crowdCoords) {
      pc.save();
      pc.translate(cx, cy);
      pc.rotate(rot);
      const ch = isNewspaper ? 132 : 165;
      const cw = cImg.width * (ch / Math.max(1, cImg.height));
      pc.drawImage(cImg, -cw / 2, -ch / 2, cw, ch);
      pc.restore();
    }

    // 左に指差し確保した勝者
    const winSt = isNewspaper ? winTrim : makeStickerCanvas(winTrim, 325, 6, 0.45);
    const wh = isNewspaper ? 248 : winSt.height;
    const ww = isNewspaper ? winTrim.width * (wh / Math.max(1, winTrim.height)) : winSt.width;
    pc.drawImage(winSt, isNewspaper ? 36 : 225, isNewspaper ? 44 : 196, ww, wh);

    // ターゲット金リング＋確保された敗者
    const tx = isNewspaper ? 476 : 790;
    const ty = isNewspaper ? 174 : 385;
    const rRing = isNewspaper ? 98 : 122;
    pc.save();
    pc.fillStyle = 'rgba(255, 224, 71, 0.30)';
    pc.beginPath(); pc.arc(tx, ty, rRing, 0, Math.PI * 2); pc.fill();
    pc.lineWidth = 8;
    pc.strokeStyle = '#d90429';
    pc.stroke();
    pc.setLineDash([12, 8]);
    pc.lineWidth = 4;
    pc.strokeStyle = '#ffe047';
    pc.beginPath(); pc.arc(tx, ty, rRing + 11, 0, Math.PI * 2); pc.stroke();
    pc.setLineDash([]);
    pc.restore();

    const loseSt = isNewspaper ? loseHurtTrim : makeStickerCanvas(loseHurtTrim, 255, 6, 0.45);
    const lh = isNewspaper ? 215 : loseSt.height;
    const lw = isNewspaper ? loseHurtTrim.width * (lh / Math.max(1, loseHurtTrim.height)) : loseSt.width;
    pc.drawImage(loseSt, tx - lw / 2, ty - lh / 2, lw, lh);
    return;
  }

  // ohajiki / ragdoll / grandprix 共通：ダイナミック激突＆吹っ飛び構図（GPは巨大優勝カップ追加、ragdollはリングロープ追加）
  if (isNewspaper) {
    pc.fillStyle = '#d8d1c1';
    pc.fillRect(0, 0, pw, ph);
    const cxP = pw * 0.44, cyP = ph * 0.52;
    for (let i = 0; i < 32; i++) {
      const a0 = (i / 32) * Math.PI * 2, a1 = ((i + 0.5) / 32) * Math.PI * 2;
      pc.fillStyle = i % 2 === 0 ? '#efe7cf' : '#cbba9c';
      pc.beginPath(); pc.moveTo(cxP, cyP);
      pc.lineTo(cxP + Math.cos(a0) * 600, cyP + Math.sin(a0) * 600);
      pc.lineTo(cxP + Math.cos(a1) * 600, cyP + Math.sin(a1) * 600);
      pc.closePath(); pc.fill();
    }
    if (mode === 'ragdoll') {
      // リングロープ3本
      pc.strokeStyle = 'rgba(180, 24, 36, 0.45)';
      pc.lineWidth = 4;
      for (const ry of [ph - 96, ph - 64, ph - 32]) {
        pc.beginPath(); pc.moveTo(0, ry); pc.lineTo(pw, ry); pc.stroke();
      }
    }
  }

  if (mode === 'grandprix') {
    // 中央に黄金の巨大H-1優勝トロフィー
    const tx = isNewspaper ? pw * 0.46 : 605;
    const ty = isNewspaper ? ph * 0.56 : 365;
    pc.save();
    pc.translate(tx, ty);
    pc.fillStyle = '#fbbf24';
    pc.strokeStyle = '#1c103b';
    pc.lineWidth = 5;
    pc.beginPath();
    pc.moveTo(-42, -52); pc.lineTo(42, -52);
    pc.quadraticCurveTo(36, 16, 0, 28);
    pc.quadraticCurveTo(-36, 16, -42, -52);
    pc.closePath();
    pc.fill(); pc.stroke();
    pc.fillRect(-10, 26, 20, 26); pc.strokeRect(-10, 26, 20, 26);
    pc.fillRect(-30, 50, 60, 16); pc.strokeRect(-30, 50, 60, 16);
    pc.restore();
  }

  const winDraw = isNewspaper ? winTrim : makeStickerCanvas(winTrim, 356, 7, 0.5);
  const stH = isNewspaper ? 262 : winDraw.height;
  const stW = isNewspaper ? winTrim.width * (stH / Math.max(1, winTrim.height)) : winDraw.width;
  pc.drawImage(winDraw, isNewspaper ? 44 : 246, isNewspaper ? 34 : 172, stW, stH);

  const loseDraw = isNewspaper ? loseHurtTrim : makeStickerCanvas(loseHurtTrim, 304, 7, 0.5);
  pc.save();
  pc.translate(isNewspaper ? 506 : 822, isNewspaper ? 160 : 386);
  pc.rotate(isNewspaper ? -0.72 : 0.62);
  if (!isNewspaper) pc.scale(1.10, 0.90);
  const vh = isNewspaper ? 266 : loseDraw.height;
  const vw = isNewspaper ? loseHurtTrim.width * (vh / Math.max(1, loseHurtTrim.height)) : loseDraw.width;
  pc.drawImage(loseDraw, -vw / 2, -vh / 2, vw, vh);
  pc.restore();
}

function drawVerticalNewsText(ctx, text, x, topY, fontSize, fontFam, fill, stroke = null, strokeW = 0, stepRatio = 0.98) {
  ctx.save();
  applySafeStrokeGuard(ctx);
  ctx.font = `900 ${fontSize}px ${fontFam}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  let cy = topY;
  for (const ch of [...text]) {
    ctx.save();
    ctx.translate(x, cy + fontSize * 0.46);
    if (ch === 'ー' || ch === '〜' || ch === '…' || ch === '-' || ch === '—') {
      ctx.rotate(Math.PI / 2);
    } else {
      ctx.scale(0.98, 0.92);
    }
    if (stroke && strokeW > 0) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = strokeW;
      ctx.strokeText(ch, 0, -fontSize * 0.46);
    }
    ctx.fillStyle = fill;
    ctx.fillText(ch, 0, -fontSize * 0.46);
    ctx.restore();
    cy += fontSize * stepRatio;
  }
  ctx.restore();
}

function drawFlattenedMinchoLine(ctx, text, x, y, fontSize, maxW, weight = '700') {
  ctx.save();
  applySafeStrokeGuard(ctx);
  ctx.translate(x, y);
  ctx.scale(1.0, 0.89); // 新聞扁平明朝（縦89%圧縮）
  ctx.font = `${weight} ${fontSize}px ${NEWS_MINCHO}`;
  ctx.fillStyle = '#1f1c1a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 0, 0, maxW);
  ctx.restore();
}

// =========================================================================
// 構図A：本物新聞フォント『東トイスポ 号外』レンダラー
// =========================================================================
async function renderTemplateNews(ctx, W, H, mc, winTrim, loseHurtTrim) {
  const bgNews = await loadStaticImage('/assets/share/bg_tabloid_newsprint.jpg');
  if (bgNews) {
    ctx.drawImage(bgNews, 0, 0, W, H);
  } else {
    ctx.fillStyle = '#ebe5d8';
    ctx.fillRect(0, 0, W, H);
  }

  const ink = document.createElement('canvas');
  ink.width = W;
  ink.height = H;
  const ic = ink.getContext('2d');
  applySafeStrokeGuard(ic);
  const s = mc.spec;

  // 外周二重新聞罫線
  ic.strokeStyle = '#1c1a18';
  ic.lineWidth = 4;
  ic.strokeRect(18, 16, W - 36, H - 32);
  ic.lineWidth = 1.4;
  ic.strokeRect(24, 22, W - 48, H - 44);

  // 右端題字ボックス『東トイスポ 号外』
  const mx = 1138, my = 28, mw = 110, mh = 492;
  ic.fillStyle = '#161413';
  ic.fillRect(mx, my, mw, mh);

  ic.fillStyle = '#d41424';
  ic.fillRect(mx + 8, my + 8, mw - 16, 54);
  ic.font = `900 ${mc.en ? 25 : 35}px ${KAKU_GOTHIC}`;
  ic.fillStyle = '#fff8dc';
  ic.textAlign = 'center';
  ic.textBaseline = 'middle';
  ic.fillText(mc.en ? 'EXTRA' : '号外', mx + mw / 2, my + 36, mw - 20);

  ic.strokeStyle = 'rgba(255,255,255,0.14)';
  ic.lineWidth = 1;
  for (let sy = my + 68; sy < my + 364; sy += 4) {
    ic.beginPath(); ic.moveTo(mx + 6, sy); ic.lineTo(mx + mw - 6, sy); ic.stroke();
  }
  drawVerticalNewsText(ic, mc.en ? 'TOYSPO' : '東トイスポ', mx + mw / 2, my + (mc.en ? 76 : 70), mc.en ? 46 : 56, HEAVY_MINCHO, '#ffffff', '#d41424', 5, mc.en ? 0.96 : 1.01);

  ic.fillStyle = '#f2ede1';
  ic.fillRect(mx + 7, my + 368, mw - 14, 116);
  ic.strokeStyle = '#161413';
  ic.lineWidth = 1.5;
  ic.strokeRect(mx + 10, my + 371, mw - 20, 110);
  ic.fillStyle = '#161413';
  ic.font = `700 11.5px ${NEWS_MINCHO}`;
  ic.fillText(mc.dateStr, mx + mw / 2, my + 389, 84);
  ic.fillText(s.issueNo, mx + mw / 2, my + 409, 84);
  ic.fillStyle = '#c91422';
  ic.font = `900 13.5px ${KAKU_GOTHIC}`;
  ic.fillText(mc.en ? 'PRICE: FREE ($0)' : '定価0円(タダ)', mx + mw / 2, my + 434, 84);
  ic.fillStyle = '#161413';
  ic.font = `700 11px ${NEWS_MINCHO}`;
  ic.fillText(mc.en ? 'TOYBOX PRESS' : '東トイ新聞社', mx + mw / 2, my + 462, 84);

  // 上部赤帯スクープ見出し
  ic.fillStyle = '#d41424';
  ic.fillRect(30, 28, 1098, 46);
  ic.fillStyle = '#ffea28';
  ic.fillRect(36, 33, 186, 36);
  ic.fillStyle = '#161413';
  ic.font = `900 22px ${KAKU_GOTHIC}`;
  ic.textAlign = 'center';
  ic.fillText(s.kickerBadge, 129, 52, 174);
  ic.fillStyle = '#ffffff';
  ic.font = `900 23px ${KAKU_GOTHIC}`;
  ic.textAlign = 'left';
  const kickerWithTitle = mc.winnerTitleBadge
    ? `${s.kickerText}  ｜ ${mc.winnerTitleBadge}`
    : s.kickerText;
  ic.fillText(kickerWithTitle, 236, 52, 880);

  // 極太角ゴシック長体・斜体袋文字メイン大見出し
  ic.save();
  ic.translate(34, 134);
  ic.transform(0.88, -0.015, -0.12, 1.04, 0, 0);
  ic.font = `900 76px ${KAKU_GOTHIC}`;
  ic.textAlign = 'left';
  ic.textBaseline = 'middle';
  ic.lineWidth = 24;
  ic.strokeStyle = '#141210';
  ic.strokeText(s.mainHeadline, 7, 7, 1075);
  ic.lineWidth = 18;
  ic.strokeStyle = '#ffe81c';
  ic.strokeText(s.mainHeadline, 0, 0, 1075);
  ic.lineWidth = 7;
  ic.strokeStyle = '#ffffff';
  ic.strokeText(s.mainHeadline, 0, 0, 1075);
  const hg = ic.createLinearGradient(0, -38, 0, 38);
  hg.addColorStop(0, '#e60f20');
  hg.addColorStop(0.6, '#c80c1c');
  hg.addColorStop(1, '#ef3b00');
  ic.fillStyle = hg;
  ic.fillText(s.mainHeadline, 0, 0, 1075);
  ic.restore();

  // 青地縦組みサブ見出し（英語モード時は読みやすい2段縦パネル）
  ic.fillStyle = '#0f3373';
  ic.fillRect(1002, 84, 124, 436);
  ic.strokeStyle = '#d41424';
  ic.lineWidth = 3.5;
  ic.strokeRect(1006, 88, 116, 428);
  if (mc.en) {
    ic.save();
    ic.translate(1064, 302);
    ic.rotate(Math.PI / 2);
    ic.textAlign = 'center';
    ic.textBaseline = 'middle';
    ic.font = `900 25px ${KAKU_GOTHIC}`;
    ic.strokeStyle = '#141210'; ic.lineWidth = 5;
    ic.strokeText(s.vertSub1.trim().toUpperCase(), 0, -20, 396);
    ic.fillStyle = '#ffe81c';
    ic.fillText(s.vertSub1.trim().toUpperCase(), 0, -20, 396);
    ic.font = `700 20px ${HEAVY_MINCHO}`;
    ic.fillStyle = '#ffffff';
    ic.fillText(s.vertSub2.trim(), 0, 20, 396);
    ic.restore();
  } else {
    const vLen1 = Math.max(1, [...s.vertSub1].length);
    const vLen2 = Math.max(1, [...s.vertSub2].length);
    const vSize1 = Math.min(35, Math.floor(404 / vLen1));
    const vSize2 = Math.min(31, Math.floor(404 / vLen2));
    drawVerticalNewsText(ic, s.vertSub1, 1090, 98, vSize1, KAKU_GOTHIC, '#ffe81c', '#141210', 6, 0.98);
    drawVerticalNewsText(ic, s.vertSub2, 1038, 100, vSize2, HEAVY_MINCHO, '#ffffff', '#141210', 5, 1.00);
  }

  // メイン網点報道写真（種目専用構図）
  const px = 34, py = 182, pw = 684, ph = 318;
  const pCv = document.createElement('canvas');
  pCv.width = pw;
  pCv.height = ph;
  const pc = pCv.getContext('2d');
  drawModeSpecificScene(pc, pw, ph, mc, winTrim, loseHurtTrim, { isNewspaper: true });

  // CMYK網点ハーフトーンオーバーレイ＋スクープ赤印
  pc.fillStyle = 'rgba(22, 20, 18, 0.12)';
  for (let dy = 2; dy < ph; dy += 4) {
    for (let dx = (dy % 8 === 2 ? 2 : 0); dx < pw; dx += 4) {
      pc.fillRect(dx, dy, 1.7, 1.7);
    }
  }
  pc.fillStyle = '#d41424';
  pc.fillRect(10, 10, 152, 30);
  pc.fillStyle = '#ffe81c';
  pc.font = `900 16px ${KAKU_GOTHIC}`;
  pc.textAlign = 'center';
  pc.textBaseline = 'middle';
  pc.fillText(s.photoBadge, 86, 25, 142);

  ic.drawImage(pCv, px, py);
  ic.lineWidth = 2.5;
  ic.strokeStyle = '#161413';
  ic.strokeRect(px, py, pw, ph);

  drawFlattenedMinchoLine(ic, s.photoCaption, px, 518, 14.5, pw, '800');

  // 本紙独占！問題の顔面スクープ拡大枠
  const fx = 730, fy = 182, fw = 260, fh = 338;
  ic.fillStyle = '#f6f1e3';
  ic.fillRect(fx, fy, fw, fh);
  ic.lineWidth = 3;
  ic.strokeStyle = '#d41424';
  ic.strokeRect(fx, fy, fw, fh);
  ic.fillStyle = '#d41424';
  ic.fillRect(fx, fy, fw, 38);
  ic.fillStyle = '#ffe81c';
  ic.font = `900 18px ${KAKU_GOTHIC}`;
  ic.textAlign = 'center';
  ic.textBaseline = 'middle';
  ic.fillText(s.faceBoxTitle, fx + fw / 2, fy + 19, fw - 16);

  const loseDrawable = getLoserHurtDrawable(mc.loseFighter);
  const faceCv = cropFighterFaceSquare(mc.loseFighter, loseDrawable, 224, { bg: '#f3eee2', halftone: true });
  ic.drawImage(faceCv, fx + 18, fy + 48);
  ic.strokeStyle = '#161413';
  ic.lineWidth = 2;
  ic.strokeRect(fx + 18, fy + 48, 224, 224);

  ic.strokeStyle = '#d41424';
  ic.lineWidth = 4;
  ic.setLineDash([10, 5]);
  ic.beginPath();
  ic.arc(fx + 130, fy + 156, 88, 0, Math.PI * 2);
  ic.stroke();
  ic.setLineDash([]);

  ic.fillStyle = '#161413';
  ic.font = `800 13.5px ${NEWS_MINCHO}`;
  ic.fillText(s.faceCaption1, fx + fw / 2, fy + 291, 240);
  ic.fillStyle = '#c91422';
  ic.font = `900 15px ${KAKU_GOTHIC}`;
  ic.fillText(s.faceCaption2, fx + fw / 2, fy + 316, 240);

  // 下段：黒白反転【戦評】＋新聞扁平明朝4行記事＋嘘週刊誌広告
  ic.strokeStyle = '#161413';
  ic.lineWidth = 2;
  ic.beginPath(); ic.moveTo(30, 530); ic.lineTo(1248, 530); ic.stroke();

  ic.fillStyle = '#161413';
  ic.fillRect(34, 538, 70, 21);
  ic.fillStyle = '#ffffff';
  ic.font = `900 13px ${KAKU_GOTHIC}`;
  ic.textAlign = 'center';
  ic.textBaseline = 'middle';
  ic.fillText(s.articleTag, 69, 548.5, 64);

  s.articleLines.forEach((ln, idx) => {
    const x0 = idx === 0 ? 112 : 36;
    const maxW = idx === 0 ? 704 : 780;
    drawFlattenedMinchoLine(ic, ln, x0, 554 + idx * 23, 15.2, maxW, '700');
  });

  ic.fillStyle = '#eae2d0';
  ic.fillRect(34, 646, 782, 44);
  ic.strokeStyle = '#161413';
  ic.lineWidth = 2;
  ic.strokeRect(34, 646, 782, 44);
  ic.fillStyle = '#161413';
  ic.fillRect(34, 646, 94, 44);
  ic.fillStyle = '#ffe81c';
  ic.font = `900 14.5px ${KAKU_GOTHIC}`;
  ic.textAlign = 'center';
  ic.textBaseline = 'middle';
  ic.fillText(mc.en ? 'TABLOID AD' : '週刊広告', 81, 668, 86);
  ic.fillStyle = '#161413';
  ic.font = `900 15px ${HEAVY_MINCHO}`;
  ic.textAlign = 'left';
  ic.fillText(s.weeklyAdText, 138, 669, 668);

  // 右下：公式ゲーム検索スタンプ広告枠
  ic.fillStyle = '#161413';
  ic.fillRect(830, 538, 416, 152);
  ic.fillStyle = '#ffe81c';
  ic.font = `900 22px ${KAKU_GOTHIC}`;
  ic.textAlign = 'center';
  ic.fillText(mc.en ? 'Search "HUMAN TOYBOX"!' : 'HUMAN TOYBOX で検索！', 1038, 571, 396);
  ic.fillStyle = '#ffffff';
  ic.font = `700 14.5px ${NEWS_MINCHO}`;
  ic.fillText(mc.en ? 'Turn Your Photos & PNGs into Physics Chaos!' : '自分の写真・立ち絵が2秒で暴れる無料バカゲー', 1038, 603, 396);
  ic.fillText(mc.en ? 'Free in Browser / Solo CPU & 4-Digit Online' : '登録・DL不要 ／ 1人CPU戦＆4桁オンライン対戦', 1038, 628, 396);
  ic.fillStyle = '#ffe81c';
  ic.fillRect(872, 647, 332, 30);
  ic.fillStyle = '#161413';
  ic.font = `900 15.5px ${KAKU_GOTHIC}`;
  ic.fillText(mc.en ? `${DEFAULT_PUBLIC_URL}/en/` : `${DEFAULT_PUBLIC_URL}/`, 1038, 662, 320);

  // 紙面テクスチャへインク乗算合成＋折り目ハイライト
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(ink, 0, 0);
  ctx.restore();
  if (bgNews) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.08;
    ctx.drawImage(bgNews, 0, 0, W, H);
    ctx.restore();
  }
}

// =========================================================================
// 構図B：王者両手バンザイ表彰台 ＆ 敗者クレーター逆さ突き刺さり（犬神家状態）
// =========================================================================
async function renderTemplatePodium(ctx, W, H, mc, winNormTrim, loseHurtTrim) {
  applySafeStrokeGuard(ctx);
  const [bgPodium, logo] = await Promise.all([
    loadStaticImage('/assets/share/bg_podium_crater.jpg'),
    loadStaticImage('/assets/ui/logo_title.png')
  ]);
  if (bgPodium) {
    ctx.drawImage(bgPodium, 0, 0, W, H);
  } else {
    ctx.fillStyle = '#5bb8ff';
    ctx.fillRect(0, 0, W, H);
  }

  // 金表彰台プレートに「1st」＋勝者キャラ名を立体刻印
  ctx.save();
  ctx.translate(428, 488);
  ctx.transform(1, -0.09, 0, 1, 0, 0);
  ctx.font = `900 66px ${EN_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#5c3804';
  ctx.strokeText('1st', 0, -10);
  ctx.fillStyle = '#fff5b8';
  ctx.fillText('1st', 0, -10);
  ctx.font = `900 25px ${POP_ROUND}`;
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#4a2c02';
  ctx.strokeText(mc.winTitle, 0, 42, 195);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(mc.winTitle, 0, 42, 195);
  if (mc.winnerTitleBadge) {
    const r = mc.winnerTitleRarity || 'bronze';
    const rStyle = r === 'legend'
      ? { bg: '#2e1065', stroke: '#f472b6', text: '#fff5b8' }
      : r === 'gold'
        ? { bg: '#451a03', stroke: '#fde047', text: '#fef08a' }
        : r === 'silver'
          ? { bg: '#0f172a', stroke: '#cbd5e1', text: '#f1f5f9' }
          : { bg: '#1c103b', stroke: '#f59e0b', text: '#fde68a' };
    ctx.beginPath();
    ctx.roundRect(-96, 59, 192, 24, 12);
    ctx.fillStyle = rStyle.bg;
    ctx.fill();
    ctx.lineWidth = r === 'legend' ? 2.6 : 2;
    ctx.strokeStyle = rStyle.stroke;
    ctx.stroke();
    ctx.font = `900 13px ${POP_ROUND}`;
    ctx.fillStyle = rStyle.text;
    ctx.fillText(mc.winnerTitleBadge, 0, 71, 178);
  }
  ctx.restore();

  // 勝者：直立立ち絵は両手バンザイ、全力アクションポーズはそのまま赤いクッション上に堂々仁王立ち
  const banzaiTrim = buildBanzaiVictoryTrimmed(winNormTrim);
  const headRatioX = findHeadCenterRatioX(banzaiTrim);
  const winSticker = makeStickerCanvas(banzaiTrim, 236, 6, 0.45);
  const winDrawX = 382 - winSticker.width / 2;
  const winDrawY = 404 - winSticker.height;
  ctx.drawImage(winSticker, winDrawX, winDrawY);
  const crownX = Math.round(winDrawX + 22 + (winSticker.width - 44) * headRatioX);

  // 勝者横に輝く優勝トロフィー（キャラ右端の外側へ安全配置）
  const trophyX = Math.max(474, Math.min(542, Math.round(winDrawX + winSticker.width + 12)));
  ctx.save();
  ctx.translate(trophyX, 248);
  ctx.rotate(0.14);
  const trG = ctx.createLinearGradient(-20, -26, 20, 26);
  trG.addColorStop(0, '#fff799');
  trG.addColorStop(0.5, '#fbbf24');
  trG.addColorStop(1, '#b45309');
  ctx.fillStyle = trG;
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-22, -26);
  ctx.lineTo(22, -26);
  ctx.quadraticCurveTo(20, 8, 0, 14);
  ctx.quadraticCurveTo(-20, 8, -22, -26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.arc(-21, -12, 9, Math.PI * 0.5, Math.PI * 1.5); ctx.stroke();
  ctx.beginPath(); ctx.arc(21, -12, 9, -Math.PI * 0.5, Math.PI * 0.5); ctx.stroke();
  ctx.fillRect(-5, 13, 10, 14); ctx.strokeRect(-5, 13, 10, 14);
  ctx.fillRect(-16, 26, 32, 9); ctx.strokeRect(-16, 26, 32, 9);
  ctx.restore();

  // 頭部の実重心（crownX）に合わせて重ならず載る王冠
  ctx.save();
  ctx.translate(crownX, 132);
  ctx.rotate(-0.06);
  ctx.scale(0.86, 0.86);
  ctx.beginPath();
  ctx.moveTo(-34, 18); ctx.lineTo(-42, -16); ctx.lineTo(-17, 2);
  ctx.lineTo(0, -25); ctx.lineTo(17, 2); ctx.lineTo(42, -16); ctx.lineTo(34, 18);
  ctx.closePath();
  const crG = ctx.createLinearGradient(0, -25, 0, 18);
  crG.addColorStop(0, '#fff380');
  crG.addColorStop(0.5, '#f59e0b');
  crG.addColorStop(1, '#b45309');
  ctx.fillStyle = crG;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#1c103b';
  ctx.stroke();
  for (const [jx, jy, jc] of [[0, 3, '#ff1e56'], [-19, 7, '#00e5ff'], [19, 7, '#00e5ff']]) {
    ctx.beginPath(); ctx.arc(jx, jy, 5, 0, Math.PI * 2);
    ctx.fillStyle = jc; ctx.fill(); ctx.lineWidth = 2.5; ctx.stroke();
  }
  ctx.restore();

  // 左：勝者のドヤ顔マウント吹き出し
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(28, 184, 264, 112, 28);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#1c103b';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(288, 226); ctx.lineTo(328, 232); ctx.lineTo(288, 254);
  ctx.closePath();
  ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.stroke();
  ctx.fillRect(282, 220, 10, 38);

  ctx.font = `900 21px ${POP_ROUND}`;
  ctx.fillStyle = '#1c103b';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`「${mc.winQuip}」`, 160, 224, 238);
  ctx.font = `900 17px ${POP_ROUND}`;
  ctx.fillStyle = '#e11d48';
  ctx.fillText(mc.en ? '"How does the floor taste?"' : '「地面の居心地どう？」', 160, 262, 238);
  ctx.restore();

  // 右クレーター：上半身100%地下埋没の犬神家（スケキヨ）状態クリップ！
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(680, 120);
  ctx.lineTo(1140, 120);
  ctx.lineTo(1140, 576);
  ctx.lineTo(1030, 578);
  ctx.lineTo(988, 590);
  ctx.lineTo(938, 595);
  ctx.lineTo(885, 594);
  ctx.lineTo(835, 586);
  ctx.lineTo(790, 576);
  ctx.lineTo(680, 576);
  ctx.closePath();
  ctx.clip();

  const legsSticker = makeStickerCanvas(loseHurtTrim, 425, 6, 0.45);
  ctx.save();
  // y=628 中心で上下180°回転 → 頭〜胸〜腕の上半身はすべて y > 588 となり完全に地中へ埋没！足だけ逆さに突き出る！
  ctx.translate(894, 628);
  ctx.rotate(Math.PI + 0.05);
  ctx.drawImage(legsSticker, -legsSticker.width / 2, -legsSticker.height / 2);
  ctx.restore();

  const holeShade = ctx.createLinearGradient(0, 548, 0, 600);
  holeShade.addColorStop(0, 'rgba(38, 22, 12, 0)');
  holeShade.addColorStop(0.68, 'rgba(38, 22, 12, 0.48)');
  holeShade.addColorStop(1, 'rgba(20, 11, 6, 0.90)');
  ctx.fillStyle = holeShade;
  ctx.fillRect(765, 548, 275, 58);
  ctx.restore();

  // 足元の痙攣エフェクト「ピクピク…」「ズボォッ!!」
  ctx.save();
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 4.5;
  for (const [tx, ty, r0] of [[744, 438, -0.4], [730, 445, -0.4], [1028, 426, 0.4], [1042, 433, 0.4]]) {
    ctx.beginPath();
    ctx.arc(tx, ty, 20, r0 - 0.6, r0 + 0.6);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(778, 376);
  ctx.rotate(-0.10);
  ctx.font = `900 25px ${POP_ROUND}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 7;
  const twitchTxt = mc.en ? '*twitch twitch*' : 'ピクピク…';
  ctx.strokeText(twitchTxt, 0, 0);
  ctx.fillText(twitchTxt, 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(722, 548);
  ctx.rotate(-0.14);
  ctx.font = `900 27px ${POP_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#1c103b';
  const crashTxt = mc.en ? 'THUD!!' : 'ズボォッ!!';
  ctx.strokeText(crashTxt, 0, 0);
  ctx.fillStyle = '#ffe047';
  ctx.fillText(crashTxt, 0, 0);
  ctx.restore();
  ctx.restore();

  // 右上：地中透視カメラ（KO瞬間の顔面）吹き出し（足の右外側を通してクレーター内を指す非干渉レイアウト）
  {
    const bx = 862, by = 108, bw = 394, bh = 232;
    ctx.save();
    ctx.beginPath();
    ctx.arc(1016, 566, 15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(225, 29, 72, 0.35)';
    ctx.fill();
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#ffe047';
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(1102, by + bh - 6);
    ctx.lineTo(1018, 562);
    ctx.lineTo(1152, by + bh - 6);
    ctx.closePath();
    ctx.fillStyle = '#ffe047';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#1c103b';
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 26);
    ctx.fillStyle = '#fff5f7';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#e11d48';
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(bx + 12, by + 10, bw - 24, 38, 18);
    ctx.fillStyle = '#e11d48';
    ctx.fill();
    ctx.font = `900 17.5px ${POP_ROUND}`;
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mc.en ? '▼ UNDERGROUND KO FACE CAM' : '▼ 地中透視カメラ（KO瞬間の顔面）', bx + bw / 2, by + 29, bw - 36);

    const loseDrawable = getLoserHurtDrawable(mc.loseFighter);
    const koFace = cropFighterFaceSquare(mc.loseFighter, loseDrawable, 156);
    ctx.drawImage(koFace, bx + 18, by + 60);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#1c103b';
    ctx.strokeRect(bx + 18, by + 60, 156, 156);

    ctx.textAlign = 'center';
    ctx.font = `900 19px ${POP_ROUND}`;
    ctx.fillStyle = '#1c103b';
    ctx.fillText(mc.en ? `Loser: ${mc.loseTitle}` : `敗者：${mc.loseTitle}`, bx + 282, by + 90, 198);
    ctx.fillStyle = '#e11d48';
    ctx.font = `900 20px ${POP_ROUND}`;
    ctx.fillText(mc.en ? '"It’s dark down here!!"' : '「暗い！狭い！」', bx + 282, by + 132, 198);
    ctx.fillText(`「${mc.loseQuip}」`, bx + 282, by + 165, 198);
    ctx.fillStyle = '#475569';
    ctx.font = `800 13px ${POP_ROUND}`;
    ctx.fillText(mc.spec.podiumDepth, bx + 282, by + 202, 204);
    ctx.restore();
  }

  // 上部タイトル帯＋ロゴ＋下部検索ピル
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(22, 14, 616, 54, 27);
  ctx.fillStyle = '#1c103b';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#ffe047';
  ctx.stroke();
  ctx.font = `900 23px ${POP_ROUND}`;
  ctx.fillStyle = '#ffe047';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(mc.spec.podiumBanner, 330, 41, 580);

  if (logo) {
    const lw = 186;
    const lh = lw * (logo.height / logo.width);
    ctx.drawImage(logo, 654, 6, lw, lh);
  }

  ctx.beginPath();
  ctx.roundRect(175, 658, 930, 48, 24);
  ctx.fillStyle = 'rgba(28, 16, 59, 0.92)';
  ctx.fill();
  ctx.font = `900 18.5px ${POP_ROUND}`;
  ctx.fillStyle = '#ffe047';
  ctx.fillText(
    mc.en
      ? 'Search "HUMAN TOYBOX" | Free Browser Cutout-Photo Physics Party Game'
      : 'HUMAN TOYBOX で検索 ｜ 写真・立ち絵が2秒で暴れる無料パーティゲーム',
    W / 2,
    682,
    890
  );
  ctx.restore();
}

// =========================================================================
// 構図C：ゴールデン特番バラエティ番組放送画面レンダラー
// =========================================================================
async function renderTemplateVariety(ctx, W, H, mc, winAtkTrim, loseHurtTrim) {
  applySafeStrokeGuard(ctx);
  const [bgTv, logo] = await Promise.all([
    loadStaticImage('/assets/share/bg_variety_studio.jpg'),
    loadStaticImage('/assets/ui/logo_title.png')
  ]);
  if (bgTv) {
    ctx.drawImage(bgTv, 0, 0, W, H);
  } else {
    ctx.fillStyle = '#2d1259';
    ctx.fillRect(0, 0, W, H);
  }

  const s = mc.spec;

  // 放射マンガ集中線
  ctx.save();
  for (let i = 0; i < 64; i++) {
    if (i % 2 === 0) continue;
    const a = (i / 64) * Math.PI * 2;
    const rIn = 235 + (i % 5) * 28;
    const rOut = 920;
    ctx.beginPath();
    ctx.moveTo(680 + Math.cos(a) * rIn, 365 + Math.sin(a) * rIn);
    ctx.lineTo(680 + Math.cos(a - 0.014) * rOut, 365 + Math.sin(a - 0.014) * rOut);
    ctx.lineTo(680 + Math.cos(a + 0.014) * rOut, 365 + Math.sin(a + 0.014) * rOut);
    ctx.closePath();
    ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 234, 56, 0.24)' : 'rgba(255, 255, 255, 0.20)';
    ctx.fill();
  }
  ctx.restore();

  // 中央ステージ：種目別専用アクション演出！
  drawModeSpecificScene(ctx, W, H, mc, winAtkTrim, loseHurtTrim, { isNewspaper: false });

  // 黄色バラエティ解説矢印フリップ
  ctx.save();
  ctx.translate(690, 194);
  ctx.rotate(-0.06);
  ctx.beginPath();
  ctx.roundRect(-172, -24, 344, 48, 24);
  ctx.fillStyle = '#ffe047';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#1c103b';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(45, 22); ctx.lineTo(84, 56); ctx.lineTo(78, 22);
  ctx.closePath();
  ctx.fillStyle = '#ffe047'; ctx.fill(); ctx.stroke();
  ctx.font = `900 18.5px ${POP_ROUND}`;
  ctx.fillStyle = '#d90429';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.tvArrowTag, 0, 0, 322);
  ctx.restore();

  // 右側爆発上の効果音「ドカァン!!」
  ctx.save();
  ctx.translate(1042, 304);
  ctx.rotate(0.14);
  ctx.font = `900 44px ${POP_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 14;
  ctx.strokeStyle = '#1c103b';
  const boomTxt = mc.en ? 'KABOOM!!' : 'ドカァン!!';
  ctx.strokeText(boomTxt, 0, 0, 230);
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(boomTxt, 0, 0, 230);
  ctx.fillStyle = '#ff2442';
  ctx.fillText(boomTxt, 0, 0, 230);
  ctx.restore();

  // 左上：王道バラエティ番組コーナー枠
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.roundRect(20, 16, 464, 110, 22);
  const cBg = ctx.createLinearGradient(0, 16, 0, 126);
  cBg.addColorStop(0, '#ff1e56');
  cBg.addColorStop(0.5, '#e11d48');
  cBg.addColorStop(1, '#881337');
  ctx.fillStyle = cBg;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#ffd43b';
  ctx.beginPath(); ctx.roundRect(20, 16, 464, 110, 22); ctx.stroke();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath(); ctx.roundRect(28, 24, 448, 94, 16); ctx.stroke();

  ctx.fillStyle = '#ffe047';
  ctx.beginPath(); ctx.roundRect(36, 31, 212, 30, 15); ctx.fill();
  ctx.fillStyle = '#1c103b';
  ctx.font = `900 15.5px ${POP_ROUND}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.tvCornerPill1, 142, 46, 198);

  ctx.fillStyle = '#00e5ff';
  ctx.beginPath(); ctx.roundRect(256, 31, 206, 30, 15); ctx.fill();
  ctx.fillStyle = '#1c103b';
  ctx.font = `900 15px ${POP_ROUND}`;
  ctx.fillText(s.tvCornerPill2, 359, 46, 192);

  ctx.font = `900 25px ${POP_ROUND}`;
  ctx.textAlign = 'center';
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 8;
  ctx.strokeText(s.tvCornerTitle, 252, 92, 426);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(s.tvCornerTitle, 252, 92, 426);
  ctx.restore();

  // 中央上：LIVE衝撃度インジケータ＋公式ロゴ
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(500, 20, 226, 42, 21);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#ff4d6d';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(522, 41, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = '#ff1e56';
  ctx.fill();
  ctx.font = `900 15.5px ${POP_ROUND}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.tvLiveMetric, 536, 41, 180);

  if (logo) {
    const tvLw = 148;
    const tvLh = tvLw * (logo.height / logo.width);
    ctx.drawImage(logo, 738, 12, tvLw, tvLh);
  }
  ctx.restore();

  // 右上：スタジオ勝者／LIVE被害者の2連リアクションワイプ
  function drawTvWipe(wx, wy, frameColor, labelTxt, faceCanvas, subCaption) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.roundRect(wx, wy, 170, 198, 14);
    ctx.fillStyle = frameColor;
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = `900 14.5px ${POP_ROUND}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 4.5;
    ctx.strokeText(labelTxt, wx + 85, wy + 18, 154);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(labelTxt, wx + 85, wy + 18, 154);

    ctx.drawImage(faceCanvas, wx + 12, wy + 32, 146, 134);
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(wx + 12, wy + 32, 146, 134);

    ctx.fillStyle = '#1c103b';
    ctx.fillRect(wx + 8, wy + 168, 154, 23);
    ctx.fillStyle = '#ffe047';
    ctx.font = `900 13px ${POP_ROUND}`;
    ctx.fillText(subCaption, wx + 85, wy + 180, 146);
    ctx.restore();
  }

  const winFace = cropFighterFaceSquare(mc.winFighter, getFighterDrawable(mc.winFighter, false), 150);
  const loseFace = cropFighterFaceSquare(mc.loseFighter, getLoserHurtDrawable(mc.loseFighter), 150);
  drawTvWipe(900, 16, '#16a34a', mc.en ? 'STUDIO WINNER' : 'スタジオ勝者', winFace, `「${mc.winQuip}」`);
  drawTvWipe(1084, 16, '#e11d48', mc.en ? 'LIVE VICTIM' : 'LIVE 被害者', loseFace, `「${mc.loseQuip}」`);

  // 下部：王道バラエティ多層座布団テロップ
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.68)';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.roundRect(54, 544, 1172, 156, 28);
  const outerG = ctx.createLinearGradient(0, 544, 0, 700);
  outerG.addColorStop(0, '#ffe047');
  outerG.addColorStop(0.5, '#f59e0b');
  outerG.addColorStop(1, '#d97706');
  ctx.fillStyle = outerG;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(65, 554, 1150, 136, 21);
  const innerG = ctx.createLinearGradient(0, 554, 0, 690);
  innerG.addColorStop(0, '#fffdf5');
  innerG.addColorStop(0.72, '#fff3d1');
  innerG.addColorStop(1, '#ffe299');
  ctx.fillStyle = innerG;
  ctx.fill();
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = '#d90429';
  ctx.stroke();

  ctx.save();
  ctx.translate(194, 546);
  ctx.rotate(-0.04);
  ctx.beginPath();
  ctx.roundRect(-122, -20, 244, 40, 20);
  ctx.fillStyle = '#e11d48';
  ctx.fill();
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.font = `900 18px ${POP_ROUND}`;
  ctx.fillStyle = '#ffe047';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s.tvStampBadge, 0, 0, 224);
  ctx.restore();

  if (mc.winnerTitleBadge) {
    const r = mc.winnerTitleRarity || 'bronze';
    const rStyle = r === 'legend'
      ? { bg: '#2e1065', stroke: '#f472b6', text: '#fff5b8' }
      : r === 'gold'
        ? { bg: '#451a03', stroke: '#fde047', text: '#fef08a' }
        : r === 'silver'
          ? { bg: '#0f172a', stroke: '#cbd5e1', text: '#f1f5f9' }
          : { bg: '#1c103b', stroke: '#f59e0b', text: '#fde68a' };
    ctx.save();
    ctx.translate(1062, 546);
    ctx.rotate(0.03);
    ctx.beginPath();
    ctx.roundRect(-144, -19, 288, 38, 19);
    ctx.fillStyle = rStyle.bg;
    ctx.fill();
    ctx.lineWidth = r === 'legend' ? 4 : 3.5;
    ctx.strokeStyle = rStyle.stroke;
    ctx.stroke();
    ctx.font = `900 16px ${POP_ROUND}`;
    ctx.fillStyle = rStyle.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mc.winnerTitleBadge, 0, 0, 264);
    ctx.restore();
  }

  const tx = W / 2, ty = 606;
  ctx.font = `900 52px ${POP_ROUND}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 20;
  ctx.strokeStyle = '#1c103b';
  ctx.strokeText(s.tvMainTelop, tx, ty + 4, 1080);
  ctx.lineWidth = 13;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(s.tvMainTelop, tx, ty, 1080);
  const tg = ctx.createLinearGradient(0, ty - 28, 0, ty + 28);
  tg.addColorStop(0, '#ff0a3c');
  tg.addColorStop(0.52, '#d90429');
  tg.addColorStop(1, '#7f0019');
  ctx.fillStyle = tg;
  ctx.fillText(s.tvMainTelop, tx, ty, 1080);

  ctx.beginPath();
  ctx.roundRect(170, 648, 940, 34, 17);
  ctx.fillStyle = '#1c103b';
  ctx.fill();
  ctx.font = `900 17px ${POP_ROUND}`;
  ctx.fillStyle = '#ffe047';
  ctx.fillText(
    mc.en
      ? 'Auto-generated from your actual fighters | Search "HUMAN TOYBOX" to play free!'
      : '※実際の対戦キャラから自動生成 ｜ 無料バカゲー『HUMAN TOYBOX』で検索！',
    W / 2,
    665,
    900
  );
  ctx.restore();
}

/**
 * 決着瞬間1枚シェア画像（1280×720）を指定構図でレンダリングし、Blob と DataURL を返す
 */
export async function renderResultCollage(summary, template = 'news', variantIdx = 0) {
  await ensureCollageFontsLoaded();
  const tpl = COLLAGE_TEMPLATES.includes(template) ? template : 'news';
  const W = 1280;
  const H = 720;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  applySafeStrokeGuard(ctx);

  const mc = extractMatchContext(summary || {}, variantIdx);
  const winAtkTrim = trimTransparentSprite(getWinnerAttackDrawable(mc.winFighter));
  const winNormTrim = trimTransparentSprite(getFighterDrawable(mc.winFighter, false));
  const loseHurtTrim = trimTransparentSprite(getLoserHurtDrawable(mc.loseFighter));

  if (tpl === 'podium') {
    await renderTemplatePodium(ctx, W, H, mc, winNormTrim, loseHurtTrim);
  } else if (tpl === 'variety') {
    await renderTemplateVariety(ctx, W, H, mc, winAtkTrim, loseHurtTrim);
  } else {
    await renderTemplateNews(ctx, W, H, mc, winAtkTrim, loseHurtTrim);
  }

  const dataUrl = cv.toDataURL('image/jpeg', 0.93);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.93));
  cv.width = 0;
  cv.height = 0;
  return { blob, dataUrl, template: tpl, context: mc };
}

export function triggerCollageDownload(blob, template = 'news', stageMode = 'ohajiki') {
  if (!blob) return false;
  const fname = `human-toybox-${stageMode}-${template}-${Date.now()}.jpg`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 6000);
  return true;
}

export async function shareOrDownloadCollage(blob, summary, template = 'news') {
  if (!blob) return { ok: false, mode: 'none' };
  const mc = extractMatchContext(summary || {}, 0);
  const file = new File([blob], `human-toybox-${mc.stageMode}-${template}.jpg`, { type: 'image/jpeg' });
  const shareUrl = mc.en ? `${DEFAULT_PUBLIC_URL}/en/` : `${DEFAULT_PUBLIC_URL}/`;
  const text = mc.en
    ? `${mc.spec.mainHeadline} Play free in browser!`
    : `${mc.spec.mainHeadline} 写真・立ち絵が2秒で暴れる無料バカゲー『HUMAN TOYBOX』！`;

  try {
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        title: 'HUMAN TOYBOX',
        text,
        url: shareUrl,
        files: [file]
      });
      return { ok: true, mode: 'native_share' };
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return { ok: false, mode: 'aborted' };
  }
  const ok = triggerCollageDownload(blob, template, mc.stageMode);
  return { ok, mode: 'download' };
}

export function buildCollageXPostUrl(summary, lang = 'ja') {
  const mc = extractMatchContext(summary || {}, 0);
  const shareUrl = lang === 'en' ? `${DEFAULT_PUBLIC_URL}/en/` : `${DEFAULT_PUBLIC_URL}/`;
  const msg = lang === 'en'
    ? `【${mc.spec.kickerBadge}】${mc.spec.mainHeadline}\nTurn any photo or PNG into a chaotic physics fighter in 2s!`
    : `【${mc.spec.kickerBadge}】${mc.spec.mainHeadline}\n自分の写真・立ち絵が2秒で物理大乱闘する無料バカゲー『HUMAN TOYBOX』！`;
  return buildXShareUrl(msg, shareUrl, lang);
}
