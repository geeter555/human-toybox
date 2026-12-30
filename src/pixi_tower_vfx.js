/**
 * GAME 02 ぐらぐらバランスタワー専用：PixiJS v8 GPU VFX レンダラー
 *
 * 設計原則（GAME 01 承認済みアートディレクションと完全統一）：
 * - 実写の積み上げ人間たちが常に主役！
 * - 全VFXは「縁なし・ソフトフェザー・自然な発光」の GPU スプライトを PixiSpritePool（ゼロGC）で描画し、
 *   キャラの輪郭やバランス判断を絶対に邪魔しない。
 * - カメラ変換（縦スクロール cameraY / 全体ズーム zoomLerp / camShake）を
 *   Canvas 2D と 0.000px 誤差ゼロで行列一致させる。
 */

export const TOWER_PIXI_VFX_ASSETS = {
  burst_outer: '/assets/vfx/ohajiki/burst_outer_soft.png',
  burst_core: '/assets/vfx/ohajiki/burst_core_soft.png',
  shock_ring: '/assets/vfx/ohajiki/shock_ring_soft.png',
  land_puff: '/assets/vfx/tower/tower_land_puff_soft.png',
  water_splash: '/assets/vfx/tower/tower_splash_soft.png'
};

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBack(t) {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function hexToTint(hexStr, fallback = 0xffffff) {
  if (typeof hexStr === 'number') return hexStr;
  if (typeof hexStr !== 'string') return fallback;
  const m = hexStr.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return fallback;
  return parseInt(m[1], 16);
}

/**
 * GAME 02 専用のカメラ行列同期（Canvas 2D の ctx.translate / rotate / scale と数学的に完全一致）
 */
export function syncTowerPixiCamera(pixiHost, view, cameraY, camSample) {
  if (!pixiHost?.camera) return;
  const { viewContainer, zoomContainer, shakeContainer } = pixiHost.camera;
  const sx = camSample?.active ? (camSample.x || 0) : 0;
  const sy = camSample?.active ? (camSample.y || 0) : 0;
  const srot = camSample?.active ? (camSample.rot || 0) : 0;

  viewContainer.position.set(view.cssW / 2 + sx, view.cssH / 2 + sy);
  viewContainer.rotation = srot;
  viewContainer.scale.set(1, 1);

  zoomContainer.position.set(-view.cssW / 2, -view.cssH / 2);
  zoomContainer.rotation = 0;
  zoomContainer.scale.set(1, 1);

  shakeContainer.position.set(view.originX, view.originY - cameraY * view.scale);
  shakeContainer.rotation = 0;
  shakeContainer.scale.set(view.scale, view.scale);
}

/**
 * 1フレーム分の GAME 02 GPU VFX を PixiJS v8 の vfxLayer へ描画
 * 戻り値: GPU描画が有効だった場合 true
 */
export function renderTowerPixiVfx(pixiHost, game, view, now) {
  if (!pixiHost || !pixiHost.ready || pixiHost.contextLost) return false;
  const vfxPool = pixiHost.pools?.vfx;
  if (!vfxPool) return false;

  const texShockRing = pixiHost.getTexture('shock_ring');
  const texBurstOuter = pixiHost.getTexture('burst_outer');
  const texBurstCore = pixiHost.getTexture('burst_core');
  const texLandPuff = pixiHost.getTexture('land_puff') || texBurstCore;
  const texWaterSplash = pixiHost.getTexture('water_splash') || texBurstOuter;

  if (!texShockRing || !texBurstOuter || !texBurstCore) return false;

  // =========================================================================
  // 1. 高負荷きしみ接点のソフト発光（Box2D 実接触反力）
  //    ※回転リング・着地パフ・耐えたスパーク・着地ガイド動的リングは視認性最優先で廃止済み
  // =========================================================================
  if (Array.isArray(game.stressContacts) && game.stressContacts.length > 0) {
    for (const sc of game.stressContacts) {
      const age = (now - sc.born) / 220;
      if (age < 0 || age >= 1) continue;
      const isHigh = sc.intensity > 0.72;
      const tint = isHigh ? 0xff4d7d : 0xffb340;

      const glow = vfxPool.acquire(texBurstCore);
      if (glow) {
        glow.position.set(sc.x, sc.y);
        const diam = (18 + age * 20) * (0.85 + sc.intensity * 0.45);
        const s = diam / Math.max(1, texBurstCore.width);
        glow.scale.set(s, s);
        glow.rotation = age * 1.4;
        glow.tint = tint;
        glow.alpha = (1 - age) * Math.min(0.68, 0.28 + sc.intensity * 0.4);
      }
    }
  }

  // =========================================================================
  // 2. ドボン！熱湯／トイ海スプラッシュ GPU 演出（towerSplashFx）
  // =========================================================================
  if (Array.isArray(game.towerSplashFx) && game.towerSplashFx.length > 0) {
    game.towerSplashFx = game.towerSplashFx.filter((fx) => now - fx.born < fx.dur);
    for (const fx of game.towerSplashFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const e = easeOutCubic(p);
      const pop = p < 0.20 ? easeOutBack(p / 0.20) : 1;

      // 水面から吹き上がるクラウン飛沫（ドボンの爽快ピークをしっかり強調！）
      const crown = vfxPool.acquire(texWaterSplash);
      if (crown) {
        crown.position.set(fx.x, fx.y - 32 - e * 54);
        const sw = (168 + e * 116) * pop / Math.max(1, texWaterSplash.width);
        const sh = (154 + e * 102) * pop / Math.max(1, texWaterSplash.height);
        crown.scale.set(sw, sh);
        crown.alpha = Math.pow(1 - p, 1.05) * 0.96;
      }

      // 水面の広がる波紋リング
      const ripple = vfxPool.acquire(texShockRing);
      if (ripple) {
        ripple.position.set(fx.x, fx.y + 4);
        const rw = (118 + e * 210) / Math.max(1, texShockRing.width);
        ripple.scale.set(rw, rw * 0.30);
        ripple.tint = 0xffeed0;
        ripple.alpha = Math.pow(1 - p, 1.25) * 0.86;
      }

      // 弾ける中心フラッシュ
      if (p < 0.45) {
        const fp = p / 0.45;
        const flash = vfxPool.acquire(texBurstCore);
        if (flash) {
          flash.position.set(fx.x, fx.y - 12);
          const fs = (96 + fp * 54) / Math.max(1, texBurstCore.width);
          flash.scale.set(fs, fs * 0.72);
          flash.tint = 0xffc66e;
          flash.alpha = (1 - fp) * 0.72;
        }
      }
    }
  }

  return true;
}
