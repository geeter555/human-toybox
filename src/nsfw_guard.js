// =========================================================================
// クライアント完結 AI 不適切画像（NSFW）自動ブロックモジュール
// ・完全ローカル推論（画像はいっさい外部サーバーへ送信されない／維持費0円）
// ・最小限の TensorFlow.js サブパッケージ + 純バイナリ MobileNetV2 (/assets/models/nsfw/)
//   のみを動的チャンクで遅延ロード（初期ロード影響 0 KB / 0 ms・Base64膨張ゼロ）
// =========================================================================

export const NSFW_MODEL_URL = '/assets/models/nsfw/model.json';

export const NSFW_CLASSES = ['Drawing', 'Hentai', 'Neutral', 'Porn', 'Sexy'];

export const NSFW_THRESHOLDS = {
  porn: 0.72,
  hentai: 0.78,
  combined: 0.82
};

// 透過PNG（VTuber立ち絵・切り抜きイラスト）はMobileNetV2のアニメ肌面積過検出を避けるため
// Hentai閾値のみ 0.78→0.88（合計 0.82→0.90）へ緩和。Porn(0.72)は厳格維持。
export const NSFW_THRESHOLDS_TRANSPARENT_PNG = {
  porn: 0.72,
  hentai: 0.88,
  combined: 0.90
};

export const NSFW_BLOCK_MESSAGE =
  '不適切な可能性のある画像が検出されたため、登録をブロックしました（端末内AIチェック）。別の写真をお試しください。';

export const NSFW_BLOCK_MESSAGE_EN =
  'Blocked: potentially inappropriate image detected by on-device AI check. Please choose another photo.';

/**
 * 分類スコア配列から安全／ブロックを判定する純粋関数（誤検知防止のため Sexy 単独はブロックしない）
 * options.isTransparentCutout=true（VTuber立ち絵等の透過PNG）時はアニメ過検出防止の緩和閾値を適用
 */
export function evaluateNsfwScores(predictions = [], options = {}) {
  const scores = { Porn: 0, Hentai: 0, Sexy: 0, Neutral: 0, Drawing: 0 };
  if (Array.isArray(predictions)) {
    for (const p of predictions) {
      if (p && typeof p.className === 'string' && typeof p.probability === 'number') {
        scores[p.className] = p.probability;
      }
    }
  }
  const th = options?.isTransparentCutout ? NSFW_THRESHOLDS_TRANSPARENT_PNG : NSFW_THRESHOLDS;
  const combined = scores.Porn + scores.Hentai;
  const blocked =
    scores.Porn >= th.porn ||
    scores.Hentai >= th.hentai ||
    combined >= th.combined;

  let reason = 'ok';
  if (scores.Porn >= th.porn) reason = 'porn';
  else if (scores.Hentai >= th.hentai) reason = 'hentai';
  else if (combined >= th.combined) reason = 'combined';

  return { safe: !blocked, blocked, reason, scores, isTransparentCutout: Boolean(options?.isTransparentCutout) };
}

let cachedEngine = null; // { tf, model }
let loadingPromise = null;

async function ensureNsfwEngine() {
  if (cachedEngine) return cachedEngine;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    const [tf, tfl] = await Promise.all([
      import('@tensorflow/tfjs-core'),
      import('@tensorflow/tfjs-layers'),
      import('@tensorflow/tfjs-backend-webgl'),
      import('@tensorflow/tfjs-backend-cpu')
    ]);
    try { tf.enableProdMode(); } catch (_) {}
    let webglReady = false;
    try {
      const probe = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      const gl = probe && (probe.getContext('webgl2') || probe.getContext('webgl'));
      if (gl) {
        await tf.setBackend('webgl');
        await tf.ready();
        webglReady = tf.getBackend() === 'webgl';
      }
    } catch (_) {}
    if (!webglReady) {
      await tf.setBackend('cpu');
      await tf.ready();
    }
    const model = await tfl.loadLayersModel(NSFW_MODEL_URL);
    // 初回ウォームアップで推論時のスパイクを低減
    tf.tidy(() => {
      const dummy = tf.zeros([1, 224, 224, 3]);
      const out = model.predict(dummy);
      if (out && typeof out.dispose === 'function') out.dispose();
    });
    cachedEngine = { tf, model };
    return cachedEngine;
  })().catch((err) => {
    loadingPromise = null;
    throw err;
  });

  return loadingPromise;
}

/**
 * キャラ作成画面を開いた際などに裏で軽量モデルを先読みキャッシュする（失敗しても無視）
 */
export function preloadNsfwGuard() {
  ensureNsfwEngine().catch(() => {});
}

async function sourceTo224Canvas(source) {
  let drawable = null;
  let revokeUrl = null;

  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    drawable = source;
  } else if (typeof HTMLImageElement !== 'undefined' && source instanceof HTMLImageElement) {
    drawable = source;
  } else if (typeof Blob !== 'undefined' && source instanceof Blob) {
    revokeUrl = URL.createObjectURL(source);
    drawable = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = revokeUrl;
    });
  } else if (typeof source === 'string' && source.length > 0) {
    drawable = await new Promise((resolve, reject) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = source;
    });
  }

  try {
    if (!drawable) return null;
    const sw = drawable.naturalWidth || drawable.width || 0;
    const sh = drawable.naturalHeight || drawable.height || 0;
    if (sw <= 0 || sh <= 0) return null;

    const size = 224;
    const cv = document.createElement('canvas');
    cv.width = size;
    cv.height = size;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, size, size);
    const sc = Math.min(size / sw, size / sh);
    const dw = sw * sc;
    const dh = sh * sc;
    const dx = (size - dw) * 0.5;
    const dy = (size - dh) * 0.5;
    ctx.drawImage(drawable, dx, dy, dw, dh);

    // 描画領域内のアルファチャンネルを軽量サンプリングし、透過PNG（VTuber立ち絵等）かを判定
    let isTransparentCutout = false;
    try {
      const ix = Math.max(0, Math.floor(dx));
      const iy = Math.max(0, Math.floor(dy));
      const iw = Math.max(1, Math.min(size - ix, Math.floor(dw)));
      const ih = Math.max(1, Math.min(size - iy, Math.floor(dh)));
      const data = ctx.getImageData(ix, iy, iw, ih).data;
      let transparentCount = 0;
      let totalSamples = 0;
      const stepX = Math.max(1, Math.floor(iw / 16));
      const stepY = Math.max(1, Math.floor(ih / 16));
      for (let y = 0; y < ih; y += stepY) {
        for (let x = 0; x < iw; x += stepX) {
          totalSamples++;
          if (data[(y * iw + x) * 4 + 3] < 24) transparentCount++;
        }
      }
      isTransparentCutout = totalSamples > 0 && (transparentCount / totalSamples) >= 0.15;
    } catch (_) {}

    // 透過PNGの透明背景が黒扱いされて誤判定しないよう、背面へ白背景を合成
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
    return { canvas: cv, isTransparentCutout };
  } finally {
    if (revokeUrl) {
      try { URL.revokeObjectURL(revokeUrl); } catch (_) {}
    }
  }
}

/**
 * ユーザー選択画像（File / Blob / Image / Canvas / dataUrl）を端末内AIで安全チェック
 */
export async function checkImageSafeForRegistration(source) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let cv = null;
  try {
    const prepped = await sourceTo224Canvas(source);
    cv = prepped?.canvas || null;
    const isTransparentCutout = Boolean(prepped?.isTransparentCutout);
    if (!cv) {
      return { safe: true, blocked: false, skipped: true, reason: 'empty', scores: null, elapsedMs: 0 };
    }
    const { tf, model } = await ensureNsfwEngine();
    const logits = tf.tidy(() => {
      const pixels = tf.browser.fromPixels(cv);
      const normalized = tf.div(tf.cast(pixels, 'float32'), 255);
      const batched = tf.reshape(normalized, [1, 224, 224, 3]);
      return model.predict(batched);
    });
    const probs = await logits.data();
    logits.dispose();
    const predictions = NSFW_CLASSES.map((className, idx) => ({
      className,
      probability: Number(probs[idx] || 0)
    }));
    const verdict = evaluateNsfwScores(predictions, { isTransparentCutout });
    const elapsedMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return { ...verdict, skipped: false, elapsedMs };
  } catch (err) {
    console.warn('[NSFWGuard] fallback skip:', err?.message || err);
    const elapsedMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
    return { safe: true, blocked: false, skipped: true, reason: 'error', error: err?.message || String(err), scores: null, elapsedMs };
  } finally {
    if (cv) {
      cv.width = 0;
      cv.height = 0;
    }
  }
}
