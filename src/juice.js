/**
 * HUMAN TOYBOX 共通ゲームフィール（Juice）エンジン
 * - Robert Penner 標準イージング曲線（easings.net 準拠）
 * - GDC「Math for Game Programmers」「The Art of Screenshake」準拠の
 *   Trauma² 減衰＋衝突方向キックバック式カメラシェイク
 */

export const EASINGS = {
  easeOutCubic(x) {
    const t = Math.max(0, Math.min(1, x));
    return 1 - Math.pow(1 - t, 3);
  },
  easeOutExpo(x) {
    const t = Math.max(0, Math.min(1, x));
    return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
  },
  easeOutBack(x) {
    const t = Math.max(0, Math.min(1, x));
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  easeInBack(x) {
    const t = Math.max(0, Math.min(1, x));
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return c3 * t * t * t - c1 * t * t;
  },
  easeOutElastic(x) {
    const t = Math.max(0, Math.min(1, x));
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const c4 = (2 * Math.PI) / 3;
    return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
  }
};

/**
 * 滑らかな1D擬似パーリン風マルチ正弦波ノイズ（ガタガタした画面酔いノイズを防ぐ）
 */
function smoothNoise(t, seed) {
  return (
    Math.sin(t * 1.0 + seed) * 0.56 +
    Math.sin(t * 2.317 + seed * 1.7) * 0.28 +
    Math.sin(t * 4.193 + seed * 2.9) * 0.16
  );
}

/**
 * Trauma² 減衰＋方向性キックバック・カメラシェイク
 * - trauma (0..1) を2乗して振幅を決めることで、強打の瞬間だけガツンと揺れてスッと収まる
 * - 攻撃方向ベクトルへの瞬間キックバックで「手応え・重み」を大幅アップ
 */
export class TraumaCamera {
  constructor(opts = {}) {
    this.maxPx = opts.maxPx ?? 24;
    this.maxRot = opts.maxRot ?? 0.018;
    this.decayPerSec = opts.decayPerSec ?? 1.85;
    this.kickDecayPerSec = opts.kickDecayPerSec ?? 14.0;
    this.freq = opts.freq ?? 44.0;
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.lastTime = 0;
  }

  /**
   * 衝撃を加算する
   * @param {number} amount 0.0〜1.0（例: 軽ヒット0.22 / 壁破壊0.45 / 必殺0.85 / KO1.0）
   * @param {number} dirX 衝撃方向の単位ベクトルX（任意）
   * @param {number} dirY 衝撃方向の単位ベクトルY（任意）
   * @param {number} kickPx 方向キックバック量（px）
   */
  add(amount, dirX = 0, dirY = 0, kickPx = 0) {
    this.trauma = Math.min(1.0, this.trauma + Math.max(0, amount));
    if (kickPx > 0 && (dirX !== 0 || dirY !== 0)) {
      const len = Math.hypot(dirX, dirY) || 1;
      this.kickX = Math.max(-this.maxPx, Math.min(this.maxPx, this.kickX + (dirX / len) * kickPx));
      this.kickY = Math.max(-this.maxPx, Math.min(this.maxPx, this.kickY + (dirY / len) * kickPx));
    }
  }

  /**
   * 既存の数値shake(0..32)からのスムーズ変換ヘルパー
   */
  addFromLegacyShake(shakePx, dirX = 0, dirY = 0) {
    const norm = Math.max(0, Math.min(1, shakePx / 26));
    this.add(norm * 0.78, dirX, dirY, Math.min(14, shakePx * 0.45));
  }

  reset() {
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
  }

  /**
   * 毎フレームの揺れオフセットを返す（設定の screenShake / reduceFlash を自動尊重）
   */
  sample(nowMs, settings = {}) {
    const dt = this.lastTime > 0 ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastTime) / 1000)) : 1 / 60;
    this.lastTime = nowMs;

    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - this.decayPerSec * dt);
    }
    const kickMult = Math.exp(-this.kickDecayPerSec * dt);
    this.kickX *= kickMult;
    this.kickY *= kickMult;
    if (Math.abs(this.kickX) < 0.05) this.kickX = 0;
    if (Math.abs(this.kickY) < 0.05) this.kickY = 0;

    if (settings.screenShake === false) {
      return { x: 0, y: 0, rot: 0, active: false };
    }

    const scaleMult = settings.reduceFlash ? 0.45 : 1.0;
    const shakeSq = this.trauma * this.trauma;
    if (shakeSq < 0.0005 && this.kickX === 0 && this.kickY === 0) {
      return { x: 0, y: 0, rot: 0, active: false };
    }

    const t = (nowMs / 1000) * this.freq;
    const x = (smoothNoise(t, 1.3) * this.maxPx * shakeSq + this.kickX) * scaleMult;
    const y = (smoothNoise(t, 7.9) * this.maxPx * shakeSq + this.kickY) * scaleMult;
    const rot = smoothNoise(t * 0.72, 13.7) * this.maxRot * shakeSq * scaleMult;
    return { x, y, rot, active: true };
  }
}
