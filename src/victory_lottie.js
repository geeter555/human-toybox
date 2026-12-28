import lottie from 'lottie-web/build/player/lottie_light.js';

let activeAnims = [];
let delayTimers = [];
let currentSessionId = 0;

const rawJsonCache = new Map();

function resolveLottiePath(fileName) {
  const base = (import.meta.env && import.meta.env.BASE_URL) ? import.meta.env.BASE_URL : '/';
  return `${base.replace(/\/$/, '')}/assets/lottie/${fileName}`;
}

async function getClonedAnimationData(fileName) {
  let rawText = rawJsonCache.get(fileName);
  if (!rawText) {
    const res = await fetch(resolveLottiePath(fileName));
    if (!res.ok) throw new Error(`Failed to load ${fileName}: ${res.status}`);
    rawText = await res.text();
    rawJsonCache.set(fileName, rawText);
  }
  return JSON.parse(rawText);
}

/**
 * アプリ起動時に3つのLottie JSONをバックグラウンドで先読みキャッシュ（決着時のラグを0msにする）
 */
export function preloadVictoryLottie() {
  ['Confetti.json', 'trophy.json', 'Crown.json'].forEach((file) => {
    getClonedAnimationData(file).catch(() => {});
  });
}

/**
 * 切り抜き画像（Canvas または Image）の不透明ピクセルから
 * 頭頂部の中心座標（0〜100%）を自動算出して王冠の位置を合わせる
 */
export function detectHeadCrownAnchor(drawable) {
  const fallback = { xPct: 50, yPct: 10 };
  if (!drawable) return fallback;

  try {
    const probe = 128;
    const cv = document.createElement('canvas');
    cv.width = probe;
    cv.height = probe;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(drawable, 0, 0, probe, probe);
    const { data } = ctx.getImageData(0, 0, probe, probe);

    let minY = probe;
    let maxY = 0;
    for (let y = 0; y < probe; y++) {
      for (let x = 0; x < probe; x++) {
        if (data[(y * probe + x) * 4 + 3] > 40) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    cv.width = 0;
    cv.height = 0;
    if (minY >= maxY) return fallback;

    const headBandEnd = Math.min(probe - 1, Math.round(minY + Math.max(4, (maxY - minY) * 0.16)));
    let sumX = 0;
    let count = 0;
    for (let y = minY; y <= headBandEnd; y++) {
      for (let x = 0; x < probe; x++) {
        if (data[(y * probe + x) * 4 + 3] > 40) {
          sumX += x;
          count++;
        }
      }
    }

    const xPct = count > 0 ? ((sumX / count) / probe) * 100 : 50;
    const yPct = (minY / probe) * 100;

    return {
      xPct: Math.max(20, Math.min(80, xPct)),
      yPct: Math.max(3, Math.min(45, yPct))
    };
  } catch (_) {
    return fallback;
  }
}

/**
 * 勝利時の3連Lottie（全面ベクター紙吹雪 ＋ 勝者キャラ頭上の金色王冠 ＋ 残るトロフィー）を再生
 */
export async function playVictoryLottie({
  winnerDrawable = null,
  winnerImgSrc = ''
} = {}) {
  stopVictoryLottie();
  const sessionId = ++currentSessionId;

  const confettiEl = document.getElementById('lottie-confetti');
  const stageEl = document.getElementById('ko-winner-stage');
  const avatarImg = document.getElementById('ko-winner-img');
  const crownEl = document.getElementById('lottie-crown');
  const trophyEl = document.getElementById('lottie-trophy');

  if (stageEl) stageEl.classList.remove('hidden');

  if (avatarImg && winnerImgSrc) {
    avatarImg.src = winnerImgSrc;
    avatarImg.classList.remove('hidden');
  } else if (avatarImg) {
    avatarImg.classList.add('hidden');
  }

  if (crownEl) {
    const { xPct, yPct } = detectHeadCrownAnchor(winnerDrawable);
    crownEl.style.left = `${xPct}%`;
    crownEl.style.top = `${yPct}%`;
  }

  try {
    const [confettiData, trophyData, crownData] = await Promise.all([
      getClonedAnimationData('Confetti.json'),
      getClonedAnimationData('trophy.json'),
      getClonedAnimationData('Crown.json')
    ]);

    if (sessionId !== currentSessionId) return;

    // ① 全面ベクター紙吹雪（即時再生・縦横どちらの比率でもsliceで全面展開）
    if (confettiEl) {
      const confettiAnim = lottie.loadAnimation({
        container: confettiEl,
        renderer: 'svg',
        loop: false,
        autoplay: true,
        animationData: confettiData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid slice'
        }
      });
      activeAnims.push(confettiAnim);
    }

    // ② トロフィー（120ms後に再生 → 内蔵紙吹雪が弾けたあと正面で静止して画面に残る）
    if (trophyEl) {
      const trophyAnim = lottie.loadAnimation({
        container: trophyEl,
        renderer: 'svg',
        loop: false,
        autoplay: false,
        animationData: trophyData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet'
        }
      });
      activeAnims.push(trophyAnim);
      delayTimers.push(setTimeout(() => {
        if (sessionId === currentSessionId) trophyAnim.play();
      }, 120));
    }

    // ③ 王冠（220ms後に再生 → 勝者キャラの頭上で金色の王冠が描かれて残る）
    if (crownEl) {
      const crownAnim = lottie.loadAnimation({
        container: crownEl,
        renderer: 'svg',
        loop: false,
        autoplay: false,
        animationData: crownData,
        rendererSettings: {
          preserveAspectRatio: 'xMidYMid meet'
        }
      });
      activeAnims.push(crownAnim);
      delayTimers.push(setTimeout(() => {
        if (sessionId === currentSessionId) crownAnim.play();
      }, 220));
    }
  } catch (err) {
    console.warn('[victory_lottie] fallback:', err);
  }
}

/**
 * 敗北時・再戦時・画面遷移時に全Lottieを破棄して非表示にする
 */
export function stopVictoryLottie() {
  currentSessionId++;
  delayTimers.forEach((id) => clearTimeout(id));
  delayTimers = [];

  activeAnims.forEach((anim) => {
    try {
      anim.destroy();
    } catch (_) {}
  });
  activeAnims = [];

  const stageEl = document.getElementById('ko-winner-stage');
  if (stageEl) stageEl.classList.add('hidden');

  ['lottie-confetti', 'lottie-crown', 'lottie-trophy'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
}
