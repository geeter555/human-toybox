/**
 * GAME 04 カベ穴シルエット抜け専用：PixiJS v8 GPU VFX レンダラー
 *
 * GAME 01〜03 承認済みの「縁なし・ソフトフェザー・自然な発光」GPUスプライト表現を統一適用：
 * - 通過クリア：エメラルド×ゴールドの衝撃リング＆クロス閃光
 * - 壁激突：インパクトフラッシュ＆衝撃波リング
 * - プール落下ドボン：大型ウォータースプラッシュクラウン＆水面波紋
 */

export const WALLHOLE_PIXI_VFX_ASSETS = {
  burst_outer: '/assets/vfx/ohajiki/burst_outer_soft.png',
  burst_core: '/assets/vfx/ohajiki/burst_core_soft.png',
  shock_ring: '/assets/vfx/ohajiki/shock_ring_soft.png',
  cross_glint: '/assets/vfx/ragdoll/vfx_cross_glint_soft.png',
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

export function syncWallHolePixiCamera(pixiHost, view, camSample) {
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

  shakeContainer.position.set(0, 0);
  shakeContainer.rotation = 0;
  shakeContainer.scale.set(1, 1);
}

export function renderWallHolePixiVfx(pixiHost, game, view, now) {
  if (!pixiHost || !pixiHost.ready || pixiHost.contextLost) return false;
  const vfxPool = pixiHost.pools?.vfx;
  if (!vfxPool) return false;

  const texShockRing = pixiHost.getTexture('shock_ring');
  const texBurstOuter = pixiHost.getTexture('burst_outer');
  const texBurstCore = pixiHost.getTexture('burst_core');
  const texGlint = pixiHost.getTexture('cross_glint') || texBurstCore;
  const texWaterSplash = pixiHost.getTexture('water_splash') || texBurstOuter;
  if (!texShockRing || !texBurstOuter || !texBurstCore) return false;

  // 1. 通過クリア演出（爽快エメラルド×ゴールド衝撃リング＋閃光スター）
  if (Array.isArray(game.passFx) && game.passFx.length > 0) {
    game.passFx = game.passFx.filter((fx) => now - fx.born < fx.dur);
    for (const fx of game.passFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const e = easeOutCubic(p);
      const sp = game.project(fx.worldX, fx.worldH, 0, view);

      const ring = vfxPool.acquire(texShockRing);
      if (ring) {
        ring.position.set(sp.x, sp.y);
        const diam = (62 + e * 145) * sp.p;
        const s = diam / Math.max(1, texShockRing.width);
        ring.scale.set(s, s);
        ring.tint = 0x2ee6b8;
        ring.alpha = (1 - p) * 0.85;
      }

      const glint = vfxPool.acquire(texGlint);
      if (glint) {
        glint.position.set(sp.x, sp.y - 12 * sp.p);
        const pop = p < 0.28 ? easeOutBack(p / 0.28) : 1;
        const diam = (84 + e * 44) * pop * sp.p;
        const s = diam / Math.max(1, texGlint.width);
        glint.scale.set(s, s);
        glint.rotation = p * 0.85;
        glint.tint = 0xffe66d;
        glint.alpha = (1 - p) * 0.92;
      }
    }
  }

  // 2. 壁激突インパクト演出（ビビッドレッド×ゴールド衝撃波＋コア閃光）
  if (Array.isArray(game.crashFx) && game.crashFx.length > 0) {
    game.crashFx = game.crashFx.filter((fx) => now - fx.born < fx.dur);
    for (const fx of game.crashFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const e = easeOutCubic(p);
      const sp = game.project(fx.worldX, fx.worldH, 0, view);

      const outer = vfxPool.acquire(texBurstOuter);
      if (outer) {
        outer.position.set(sp.x, sp.y);
        const diam = (78 + e * 150) * sp.p;
        const s = diam / Math.max(1, texBurstOuter.width);
        outer.scale.set(s, s);
        outer.rotation = e * 0.6;
        outer.tint = 0xff3d6e;
        outer.alpha = (1 - p) * 0.88;
      }

      const core = vfxPool.acquire(texBurstCore);
      if (core) {
        core.position.set(sp.x, sp.y);
        const diam = (54 + e * 68) * sp.p;
        const s = diam / Math.max(1, texBurstCore.width);
        core.scale.set(s, s);
        core.tint = 0xfff099;
        core.alpha = Math.max(0, 1 - p * 1.35) * 0.92;
      }
    }
  }

  // 3. プール落下「ドボン!!」大型ウォータースプラッシュクラウン＋波紋
  if (Array.isArray(game.splashFx) && game.splashFx.length > 0) {
    game.splashFx = game.splashFx.filter((fx) => now - fx.born < fx.dur);
    for (const fx of game.splashFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const e = easeOutCubic(p);
      const pop = p < 0.22 ? easeOutBack(p / 0.22) : 1;
      const sx = fx.screenX;
      const sy = fx.screenY;

      const crown = vfxPool.acquire(texWaterSplash);
      if (crown) {
        crown.position.set(sx, sy - 26 - e * 46);
        const sw = ((150 + e * 110) * pop) / Math.max(1, texWaterSplash.width);
        const sh = ((136 + e * 96) * pop) / Math.max(1, texWaterSplash.height);
        crown.scale.set(sw, sh);
        crown.tint = 0xdff8ff;
        crown.alpha = (1 - p) * 0.94;
      }

      const ripple = vfxPool.acquire(texShockRing);
      if (ripple) {
        ripple.position.set(sx, sy + 6);
        const rw = (96 + e * 195) / Math.max(1, texShockRing.width);
        const rh = (28 + e * 56) / Math.max(1, texShockRing.height);
        ripple.scale.set(rw, rh);
        ripple.tint = 0x7ae8ff;
        ripple.alpha = (1 - p) * 0.80;
      }
    }
  }

  return true;
}
