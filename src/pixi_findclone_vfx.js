/**
 * GAME 05（ぞろぞろニセモノかくれんぼ）専用 PixiJS v8 GPU VFX レイヤー
 *
 * 方針：
 * - 黒い縁取りなしの自然で明るい昼バラエティ風GPUエフェクト（既存ソフトVFX素材をゼロ追加容量で再利用）
 * - 案Aスタイルの「発見時ゴールドオーラリング＆スターバースト＋キラキラ星＋紙吹雪」を
 *   PixiSpritePool で 60fps / GCスパイクゼロ描画！
 */

export const FINDCLONE_PIXI_VFX_ASSETS = {
  shockRing: '/assets/vfx/ohajiki/shock_ring_soft.png',
  burstCore: '/assets/vfx/ohajiki/burst_core_soft.png',
  crossGlint: '/assets/vfx/ragdoll/vfx_cross_glint_soft.png',
  smokePuff: '/assets/vfx/tower/tower_land_puff_soft.png'
};

export function syncFindClonePixiCamera(pixiHost, view, camSample) {
  if (!pixiHost?.camera) return;
  const { viewContainer, zoomContainer, shakeContainer } = pixiHost.camera;
  viewContainer.position.set(view.originX || 0, view.originY || 0);
  viewContainer.scale.set(view.scale || 1, view.scale || 1);

  zoomContainer.position.set(0, 0);
  zoomContainer.scale.set(1, 1);
  zoomContainer.pivot.set(0, 0);

  if (camSample && camSample.active) {
    const cx = (view.worldW || 720) * 0.5;
    const cy = (view.worldH || 660) * 0.5;
    const invS = 1 / Math.max(0.1, view.scale || 1);
    shakeContainer.position.set(cx + (camSample.x || 0) * invS, cy + (camSample.y || 0) * invS);
    shakeContainer.rotation = camSample.rot || 0;
    shakeContainer.pivot.set(cx, cy);
  } else {
    shakeContainer.position.set(0, 0);
    shakeContainer.rotation = 0;
    shakeContainer.pivot.set(0, 0);
  }
}

export function renderFindClonePixiVfx(pixiHost, game, view, now) {
  if (!pixiHost?.ready || pixiHost.contextLost) return;
  const vfxPool = pixiHost.pools?.vfx;
  if (!vfxPool) return;

  const texRing = pixiHost.getTexture('shockRing');
  const texBurst = pixiHost.getTexture('burstCore');
  const texGlint = pixiHost.getTexture('crossGlint');
  const texPuff = pixiHost.getTexture('smokePuff');

  // 1. 案Aスタイル：本物発見時のゴールド波紋オーラ＆スターバースト＆周回キラ星
  const fx = game.foundFx;
  if (fx && now - fx.born < fx.dur) {
    const elapsed = now - fx.born;
    const p = Math.max(0, Math.min(1, elapsed / fx.dur));

    // (a) 温かなゴールドグロー拡散（黒縁なし・自然発光）
    if (texBurst) {
      const sp = vfxPool.acquire(texBurst);
      if (sp) {
        const pop = p < 0.2 ? (0.35 + (p / 0.2) * 0.75) : (1.1 + Math.sin(elapsed * 0.012) * 0.08);
        sp.position.set(fx.x, fx.y + 8);
        sp.scale.set(pop * 0.44, pop * 0.44);
        sp.tint = 0xffe066;
        sp.alpha = (p > 0.8 ? (1 - p) / 0.2 : 1) * 0.56;
        sp.blendMode = 'add';
      }
    }

    // (b) 2連ゴールド同心オーラリング（足元〜全身をふわっと包む案A演出）
    if (texRing) {
      for (let k = 0; k < 2; k++) {
        const rp = (elapsed / 680 + k * 0.5) % 1;
        const sp = vfxPool.acquire(texRing);
        if (sp) {
          const rScale = 0.22 + rp * 0.42;
          sp.position.set(fx.x, fx.y + 18);
          sp.scale.set(rScale * 1.18, rScale * 0.74);
          sp.tint = k === 0 ? 0xffd53d : 0xffaa1d;
          sp.alpha = (1 - rp) * (p > 0.85 ? (1 - p) / 0.15 : 1) * 0.82;
          sp.blendMode = 'add';
        }
      }
    }

    // (c) 周囲をキラキラ舞う4点スターグリス
    if (texGlint) {
      const glintCount = 6;
      for (let i = 0; i < glintCount; i++) {
        const ang = (Math.PI * 2 * i) / glintCount + elapsed * 0.0024;
        const dist = 54 + Math.sin(elapsed * 0.009 + i * 1.7) * 14 + p * 22;
        const sp = vfxPool.acquire(texGlint);
        if (sp) {
          const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.018 + i * 2.1);
          const sc = (0.14 + pulse * 0.14) * (p > 0.8 ? (1 - p) / 0.2 : 1);
          sp.position.set(fx.x + Math.cos(ang) * dist, fx.y + Math.sin(ang) * dist * 0.82);
          sp.scale.set(sc, sc);
          sp.rotation = ang * 0.5;
          sp.tint = i % 2 === 0 ? 0xfff59d : 0xffc107;
          sp.alpha = (0.55 + pulse * 0.45) * (p > 0.8 ? (1 - p) / 0.2 : 1);
          sp.blendMode = 'add';
        }
      }
    }
  }

  // 2. ニセモノお手つき時のふわっと煙パフ（黒縁なし）
  if (texPuff && Array.isArray(game.crowd)) {
    for (const c of game.crowd) {
      if (!c.poofAt) continue;
      const el = now - c.poofAt;
      if (el < 0 || el >= 520) continue;
      const p = el / 520;
      const sp = vfxPool.acquire(texPuff);
      if (sp) {
        const sc = 0.18 + p * 0.26;
        sp.position.set(c.x, c.y - p * 12);
        sp.scale.set(sc, sc);
        sp.tint = 0xffe4e8;
        sp.alpha = (1 - p) * 0.78;
      }
    }
  }

  // 3. ラウンド開始時の軽いスタジオ閃き（画面端のさりげないキラッ）
  if (texGlint && game.roundFlashAt && now - game.roundFlashAt < 540) {
    const p = (now - game.roundFlashAt) / 540;
    const ww = view.worldW || 720;
    const wh = view.worldH || 660;
    const spots = [
      [88, 72], [ww - 88, 72], [88, wh - 72], [ww - 88, wh - 72]
    ];
    for (let i = 0; i < spots.length; i++) {
      const sp = vfxPool.acquire(texGlint);
      if (sp) {
        const sc = Math.sin(p * Math.PI) * 0.22;
        sp.position.set(spots[i][0], spots[i][1]);
        sp.scale.set(sc, sc);
        sp.rotation = p * 1.4 + i;
        sp.tint = 0xfff6b0;
        sp.alpha = Math.sin(p * Math.PI) * 0.72;
        sp.blendMode = 'add';
      }
    }
  }
}
