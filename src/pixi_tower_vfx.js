/**
 * GAME 02 ぐらぐらタワーバトル専用：PixiJS v8 GPU VFX レンダラー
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
  // 1. 投下待機中：真の重心（COM）着地予測ソフトリング＆15°回転フィードバックリング
  // =========================================================================
  if (game._aimGuideState && !game.finished && !game.waitingSettle && !game.readyLocked && !game.coinToss) {
    const { comWorldX, landY, cursorX, dropY, halfSz, teamHex } = game._aimGuideState;
    const teamTint = hexToTint(teamHex, 0x0088ff);
    const pulse = 1 + 0.08 * Math.sin(now * 0.009);

    // 着地予測位置の柔らかな楕円リング（薄く上品に）
    const landRing = vfxPool.acquire(texShockRing);
    if (landRing) {
      landRing.position.set(comWorldX, landY);
      const sx = (46 * (game.sizeScale || 1) * pulse) / Math.max(1, texShockRing.width);
      landRing.scale.set(sx, sx * 0.34);
      landRing.tint = teamTint;
      landRing.alpha = 0.52;
    }

    // 15°回転直後の柔らかな黄金フラッシュリング（明るい昼背景でも視認しやすい上品な存在感）
    const rotAge = now - (game.rotateFlashAt || 0);
    if (rotAge >= 0 && rotAge < 560) {
      const rp = rotAge / 560;
      const e = easeOutCubic(rp);
      const ringSp = vfxPool.acquire(texShockRing);
      if (ringSp) {
        ringSp.position.set(cursorX, dropY);
        const diam = (halfSz * 2.35) * (0.86 + e * 0.28);
        const s = diam / Math.max(1, texShockRing.width);
        ringSp.scale.set(s, s);
        ringSp.rotation = rp * 0.9;
        ringSp.tint = 0xffa62b;
        ringSp.alpha = (1 - rp) * 0.84;
      }
      const coreSp = vfxPool.acquire(texBurstCore);
      if (coreSp) {
        coreSp.position.set(cursorX, dropY);
        const diam = (halfSz * 1.9) * (0.78 + e * 0.24);
        const s = diam / Math.max(1, texBurstCore.width);
        coreSp.scale.set(s, s);
        coreSp.tint = 0xffe047;
        coreSp.alpha = (1 - rp) * 0.36;
      }
    }
  }

  // =========================================================================
  // 2. 着地時のふんわりトイダストパフ＆ソフト衝撃リング（towerLandFx）
  // =========================================================================
  if (Array.isArray(game.towerLandFx) && game.towerLandFx.length > 0) {
    game.towerLandFx = game.towerLandFx.filter((fx) => now - fx.born < fx.dur);
    for (const fx of game.towerLandFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const e = easeOutCubic(p);
      const tint = hexToTint(fx.color, 0xfff4d6);

      // 水平にふんわり広がる衝撃リング
      const ring = vfxPool.acquire(texShockRing);
      if (ring) {
        ring.position.set(fx.x, fx.y);
        const w = (48 + e * 74 * (fx.power || 1)) / Math.max(1, texShockRing.width);
        ring.scale.set(w, w * 0.44);
        ring.tint = 0xffb84d;
        ring.alpha = Math.pow(1 - p, 1.25) * 0.78;
      }

      // 左右にふわっと広がる2枚の柔らかダストパフ（黒縁ゼロ・明るい昼背景でもふんわり視認！）
      for (const dir of [-1, 1]) {
        const puff = vfxPool.acquire(texLandPuff);
        if (puff) {
          const driftX = dir * (12 + e * 38 * (fx.power || 1));
          const driftY = -6 - e * 18;
          puff.position.set(fx.x + driftX, fx.y + driftY);
          const sz = (40 + e * 44 * (fx.power || 1)) / Math.max(1, texLandPuff.width);
          puff.scale.set(sz * (dir < 0 ? -1 : 1), sz * 0.88);
          puff.rotation = dir * (0.18 + e * 0.42);
          puff.tint = tint;
          puff.alpha = Math.pow(1 - p, 1.3) * 0.86;
        }
      }
    }
  }

  // =========================================================================
  // 3. 高負荷きしみ接点のソフト発光（Box2D 実接触反力）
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
  // 4. 神バランス / ナイス水平 / 5m突破 / 自己ベスト更新のお祝いGPUスパーク
  // =========================================================================
  if (Array.isArray(game.towerCelebrateFx) && game.towerCelebrateFx.length > 0) {
    game.towerCelebrateFx = game.towerCelebrateFx.filter((fx) => now - fx.born < fx.dur);
    for (const fx of game.towerCelebrateFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const e = easeOutCubic(p);
      const pop = p < 0.22 ? easeOutBack(p / 0.22) : 1;
      const tint = hexToTint(fx.color, 0xffe047);

      const outer = vfxPool.acquire(texBurstOuter);
      if (outer) {
        outer.position.set(fx.x, fx.y);
        const diam = (112 + e * 124) * pop;
        const s = diam / Math.max(1, texBurstOuter.width);
        outer.scale.set(s, s);
        outer.rotation = p * 0.85;
        outer.tint = tint;
        outer.alpha = Math.pow(1 - p, 1.2) * 0.88;
      }

      const ring = vfxPool.acquire(texShockRing);
      if (ring) {
        ring.position.set(fx.x, fx.y);
        const diam = 68 + e * 174;
        const s = diam / Math.max(1, texShockRing.width);
        ring.scale.set(s, s);
        ring.tint = tint;
        ring.alpha = Math.pow(1 - p, 1.35) * 0.82;
      }
    }
  }

  // =========================================================================
  // 5. ドボン！熱湯／トイ海スプラッシュ GPU 演出（towerSplashFx）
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
