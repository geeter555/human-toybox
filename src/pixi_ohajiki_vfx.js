/**
 * GAME 01 おはじきスマッシュ専用：PixiJS v8 実画像パーツ分解・60fps GPU VFX レンダラー
 *
 * Nano Banana 生成の高精細透過PNGパーツ（public/assets/vfx/ohajiki/*.png）を、
 * PixiSpritePool（ゼロGC）＋3ビート時間曲線（予備→1〜3F衝撃ポップ→逆回転＆指数減衰）で
 * 60fps滑らかに合成アニメーションさせます。
 */

export const OHAJIKI_PIXI_VFX_ASSETS = {
  burst_outer: '/assets/vfx/ohajiki/burst_outer.png',
  burst_core: '/assets/vfx/ohajiki/burst_core.png',
  shock_ring: '/assets/vfx/ohajiki/shock_ring.png',
  weight_hex_dome: '/assets/vfx/ohajiki/weight_hex_dome.png',
  weight_crystal: '/assets/vfx/ohajiki/weight_crystal.png'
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

function hexStringToTint(hexStr, fallback = 0xffffff) {
  if (typeof hexStr !== 'string') return fallback;
  const m = hexStr.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return fallback;
  return parseInt(m[1], 16);
}

/**
 * 1フレーム分の Phase 1 実画像 GPU VFX をすべて PixiJS v8 の vfxLayer へ描画！
 * 戻り値：GPU描画が有効だった場合 true（呼び出し側でCanvas 2Dフォールバックをスキップ可能）
 */
export function renderOhajikiPixiVfx(pixiHost, game, now) {
  if (!pixiHost || !pixiHost.ready || pixiHost.contextLost) return false;

  const texBurstOuter = pixiHost.getTexture('burst_outer');
  const texBurstCore = pixiHost.getTexture('burst_core');
  const texShockRing = pixiHost.getTexture('shock_ring');
  const texHexDome = pixiHost.getTexture('weight_hex_dome');
  const texCrystal = pixiHost.getTexture('weight_crystal');
  const vfxPool = pixiHost.pools?.vfx;
  if (!vfxPool) return false;

  const hasAllCoreTex = Boolean(texBurstOuter && texBurstCore && texShockRing && texHexDome && texCrystal);
  if (!hasAllCoreTex) return false;

  // =========================================================================
  // 1. WEIGHT 金剛ハニカムアーマー（透過ハニカムドーム＋4結晶菱形周回＋被弾黄金リップル）
  // =========================================================================
  for (const b of [game.p1, game.p2]) {
    if (!b || b._isFallenOut || (b.armorTurns || 0) <= 0) continue;
    const label = b === game.p1 ? 'p1' : 'p2';
    if (game.koSequence && !game.koSequence.respawnInitialized && game.koSequence.fallenLabel === label) continue;

    let dropOffsetY = 0;
    let respawnScale = 1.0;
    if (game.koSequence && game.koSequence.respawnInitialized) {
      const rp = Math.max(0, Math.min(1, (now - game.koSequence.startAt - 2350) / 760));
      const eased = easeOutBack(rp);
      dropOffsetY = -160 * (1 - eased);
      respawnScale = 0.55 + 0.45 * eased;
    }

    const sc = Math.max(0.2, (b.scaleMult || 1.0) * respawnScale);
    const drawHalf = 54 * sc;
    const pulse = 1 + 0.03 * Math.sin(now * 0.011);
    const domeDiameter = drawHalf * 2.46 * pulse;
    const cx = b.position.x;
    const cy = b.position.y + dropOffsetY;

    // 1a) 高精細エメラルド×金ハニカムドーム（ゆるやか回転）
    const domeSp = vfxPool.acquire(texHexDome);
    if (domeSp) {
      domeSp.position.set(cx, cy);
      const s = domeDiameter / Math.max(1, texHexDome.width);
      domeSp.scale.set(s, s);
      domeSp.rotation = now * 0.00075;
      domeSp.alpha = 0.90;
    }

    // 1b) 外周を優雅に周回する4個のエメラルド×金結晶菱形（高精細実画像パーツ！）
    const orbitR = domeDiameter * 0.52;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + now * 0.0022 + 0.4;
      const rr = orbitR + Math.sin(now * 0.006 + i * 2) * 3.5;
      const crSp = vfxPool.acquire(texCrystal);
      if (crSp) {
        crSp.position.set(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        const cSz = Math.max(20, drawHalf * 0.46);
        const cs = cSz / Math.max(1, texCrystal.width);
        const shimmer = 0.92 + 0.12 * Math.sin(now * 0.01 + i * 1.7);
        crSp.scale.set(cs * shimmer, cs * shimmer);
        crSp.rotation = a + Math.PI / 2;
        crSp.alpha = 0.96;
      }
    }

    // 1c) 被弾時リアクション：カキン！と広がる高精細黄金ショックリング波紋
    const ripAge = b.armorHitRippleAt ? (now - b.armorHitRippleAt) : 9999;
    if (ripAge >= 0 && ripAge < 380) {
      const rp = ripAge / 380;
      const ripSp = vfxPool.acquire(texShockRing);
      if (ripSp) {
        ripSp.position.set(cx, cy);
        const ripDiam = domeDiameter * (0.95 + easeOutCubic(rp) * 0.82);
        const rs = ripDiam / Math.max(1, texShockRing.width);
        ripSp.scale.set(rs, rs);
        ripSp.rotation = rp * 1.4;
        ripSp.tint = 0xffe866;
        ripSp.alpha = Math.max(0, 1 - Math.pow(rp, 1.3));
      }
    }
  }

  // =========================================================================
  // 2. コミック2重クレセント衝撃波リング（Nano Banana実画像 60fps回転膨張！）
  // =========================================================================
  if (game.shockRings?.length) {
    game.shockRings = game.shockRings.filter((sr) => now >= sr.born - 5 && now - sr.born < sr.dur);
    for (const sr of game.shockRings) {
      const dur = sr.dur || 300;
      const elapsed = now - sr.born;
      if (elapsed < 0 || elapsed >= dur) continue;
      const p = elapsed / dur;
      const eased = easeOutCubic(p);
      const curDiam = Math.max(28, (32 + ((sr.maxR || 80) * 2.15 - 32) * eased));
      const sp = vfxPool.acquire(texShockRing);
      if (!sp) continue;
      sp.position.set(sr.x, sr.y);
      const s = curDiam / Math.max(1, texShockRing.width);
      sp.scale.set(s, s);
      sp.rotation = (sr.rot || 0) + p * 1.15;
      // デフォルト黄金オレンジ画像は白ティントで原色維持、シアン／紫／ピンク等は色調乗算で鮮やかに変化！
      const col = (sr.color || '').toLowerCase();
      if (!col || col === '#ffe047' || col === '#ff9f1c' || col === '#ffd034' || col === '#ff6a00') {
        sp.tint = 0xffffff;
      } else {
        sp.tint = hexStringToTint(col, 0xffffff);
      }
      sp.alpha = Math.max(0, 1 - Math.pow(p, 1.38));
    }
  }

  // =========================================================================
  // 3. 新・コミック爆裂インパクト（Nano Banana 2パーツ分解 × 3ビート60fps合成アニメ！）
  //    Beat 1 (0-16%): 瞬間白熱コア閃光ポップ
  //    Beat 2 (6-75%): 外側ギザギザ爆裂がバネ拡大＆正回転 ＋ 内側コア閃光が逆回転
  //    Beat 3 (55-100%): 外側＆星スパークが勢いよく膨張しながらキレよく消滅！
  // =========================================================================
  if (game.hitFlashes?.length) {
    game.hitFlashes = game.hitFlashes.filter((hf) => now >= hf.born - 5 && now - hf.born < hf.dur);
    for (const hf of game.hitFlashes) {
      const dur = hf.dur || 340;
      const elapsed = now - hf.born;
      if (elapsed < 0 || elapsed >= dur) continue;
      const p = elapsed / dur;
      const baseSize = Math.max(76, (hf.size || 155) * 1.24);
      const baseRot = hf.rot || 0;

      // 3a) 外側ギザギザ爆裂リング（burst_outer.png）
      if (p < 0.90) {
        const bp = Math.min(1, p / 0.36);
        const fadeOut = p > 0.54 ? Math.max(0, 1 - (p - 0.54) / 0.36) : 1.0;
        const scMult = (0.34 + easeOutBack(bp) * 0.72) * (p > 0.54 ? (1 + (p - 0.54) * 0.28) : 1.0);
        const outerSp = vfxPool.acquire(texBurstOuter);
        if (outerSp) {
          outerSp.position.set(hf.x, hf.y);
          const s = (baseSize * scMult) / Math.max(1, texBurstOuter.width);
          outerSp.scale.set(s, s);
          outerSp.rotation = baseRot + p * 0.42;
          outerSp.alpha = fadeOut;
        }
      }

      // 3b) 内側白熱8芒星＋雷閃光＋6星スパーク（burst_core.png：逆回転＆瞬間ポップ！）
      {
        const cp = Math.min(1, p / 0.24);
        const coreScale = p < 0.24
          ? (0.48 + easeOutCubic(cp) * 0.68)
          : (1.16 + easeOutCubic((p - 0.24) / 0.76) * 0.46);
        const coreAlpha = p < 0.18
          ? 1.0
          : Math.max(0, 1 - Math.pow((p - 0.18) / 0.82, 1.35));
        const coreSp = vfxPool.acquire(texBurstCore);
        if (coreSp) {
          coreSp.position.set(hf.x, hf.y);
          const s = (baseSize * 0.96 * coreScale) / Math.max(1, texBurstCore.width);
          coreSp.scale.set(s, s);
          coreSp.rotation = baseRot * 0.6 - p * 0.65;
          coreSp.alpha = coreAlpha;
        }
      }
    }
  }

  return true;
}
