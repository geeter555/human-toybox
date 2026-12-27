/**
 * GAME 01 おはじきスマッシュ専用：PixiJS v8 実画像パーツ分解・60fps GPU VFX レンダラー
 *
 * Nano Banana 生成の高精細透過PNGパーツ（public/assets/vfx/ohajiki/*.png）を、
 * PixiSpritePool（ゼロGC）＋3ビート時間曲線（予備→1〜3F衝撃ポップ→逆回転＆指数減衰）で
 * 60fps滑らかに合成アニメーションさせます。
 */

export const OHAJIKI_PIXI_VFX_ASSETS = {
  burst_outer: '/assets/vfx/ohajiki/burst_outer_soft.png',
  burst_core: '/assets/vfx/ohajiki/burst_core_soft.png',
  shock_ring: '/assets/vfx/ohajiki/shock_ring_soft.png',
  weight_hex_dome: '/assets/vfx/ohajiki/weight_hex_dome_soft.png',
  weight_crystal: '/assets/vfx/ohajiki/weight_crystal_soft.png',
  power_meteor_aura: '/assets/vfx/ohajiki/power_meteor_aura_soft.png',
  speed_ricochet_spark: '/assets/vfx/ohajiki/speed_ricochet_spark_soft.png',
  roll_vortex_swirl: '/assets/vfx/ohajiki/roll_vortex_swirl_soft.png'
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
  const texPowerAura = pixiHost.getTexture('power_meteor_aura');
  const texSpeedSpark = pixiHost.getTexture('speed_ricochet_spark');
  const texRollVortex = pixiHost.getTexture('roll_vortex_swirl');
  const vfxPool = pixiHost.pools?.vfx;
  if (!vfxPool) return false;

  const hasAllCoreTex = Boolean(texBurstOuter && texBurstCore && texShockRing && texHexDome && texCrystal);
  if (!hasAllCoreTex) return false;

  const getBodySpType = (b) => {
    if (!b) return 'power';
    if (b.spType) return b.spType;
    const st = b.fighter?.stats;
    if (!st) return 'power';
    const entries = [
      ['power', Number(st.power) || 0],
      ['weight', Number(st.weight) || 0],
      ['speed', Number(st.speed) || 0],
      ['spin', Number(st.spin) || 0]
    ];
    entries.sort((a, b2) => b2[1] - a[1]);
    return entries[0][0];
  };

  // =========================================================================
  // 0. 全4タイプ共通：必殺発動中＆構え中＆SP満タン待機＆ターボ待機の縁なし自然GPUオーラ
  // =========================================================================
  for (const b of [game.p1, game.p2]) {
    if (!b || b._isFallenOut) continue;
    const label = b === game.p1 ? 'p1' : 'p2';
    if (game.koSequence && !game.koSequence.respawnInitialized && game.koSequence.fallenLabel === label) continue;
    const isSpFull = (b.spGauge || 0) >= 100;
    const isTurbo = Boolean(b.turboReady);
    if (!b.spArmed && !b.spActiveShot && !isSpFull && !isTurbo) continue;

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
    const cx = b.position.x;
    const cy = b.position.y + dropOffsetY;

    // 0-a) SP満タン待機（未構え時）またはターボ待機時の柔らかな縁なし足元リング（旧黒縁円弧を完全撤廃！）
    if (!b.spArmed && !b.spActiveShot) {
      if (isSpFull) {
        const spPulse = 1 + 0.045 * Math.sin(now * 0.009);
        const diam = drawHalf * 2.18 * spPulse;
        const sp = vfxPool.acquire(texShockRing);
        if (sp) {
          sp.position.set(cx, cy);
          const s = diam / Math.max(1, texShockRing.width);
          sp.scale.set(s, s);
          sp.rotation = now * 0.0020;
          sp.tint = 0xffe46b;
          sp.alpha = 0.48 + 0.14 * Math.sin(now * 0.008);
        }
      } else if (isTurbo) {
        const tPulse = 1 + 0.04 * Math.sin(now * 0.013);
        const diam = drawHalf * 2.16 * tPulse;
        const sp = vfxPool.acquire(texShockRing);
        if (sp) {
          sp.position.set(cx, cy);
          const s = diam / Math.max(1, texShockRing.width);
          sp.scale.set(s, s);
          sp.rotation = now * 0.0052;
          sp.tint = 0x38e8ff;
          sp.alpha = 0.56;
        }
      }
      continue;
    }

    const spType = getBodySpType(b);
    const isFlying = Boolean(b.spActiveShot);
    const pulse = 1 + (isFlying ? 0.05 : 0.035) * Math.sin(now * (isFlying ? 0.018 : 0.011));

    if (spType === 'power' && texPowerAura) {
      // POWER（メテオ粉砕スマッシュ）：縁なし黄金〜オレンジの炎メテオリング
      const diam = drawHalf * (isFlying ? 2.66 : 2.38) * pulse;
      const sp = vfxPool.acquire(texPowerAura);
      if (sp) {
        sp.position.set(cx, cy);
        const s = diam / Math.max(1, texPowerAura.width);
        sp.scale.set(s, s);
        sp.rotation = now * (isFlying ? 0.0075 : 0.0028);
        sp.alpha = isFlying ? 0.84 : 0.68;
      }
      if (isFlying) {
        const outerSp = vfxPool.acquire(texPowerAura);
        if (outerSp) {
          outerSp.position.set(cx, cy);
          const s2 = (diam * 1.18) / Math.max(1, texPowerAura.width);
          outerSp.scale.set(s2, s2);
          outerSp.rotation = -now * 0.0042;
          outerSp.tint = 0xffd166;
          outerSp.alpha = 0.36;
        }
      }
    } else if (spType === 'speed') {
      // SPEED（ソニック・リコシェ）：縁なし軽やかシアン高速リング＋進行方向フラッシュ
      const diam = drawHalf * (isFlying ? 2.48 : 2.26) * pulse;
      const sp = vfxPool.acquire(texShockRing);
      if (sp) {
        sp.position.set(cx, cy);
        const s = diam / Math.max(1, texShockRing.width);
        sp.scale.set(s, s);
        sp.rotation = now * (isFlying ? 0.012 : 0.0042);
        sp.tint = 0x38e8ff;
        sp.alpha = isFlying ? 0.72 : 0.56;
      }
      if (isFlying && texSpeedSpark) {
        const vx = b.velocity?.x || 0;
        const vy = b.velocity?.y || 0;
        if (Math.hypot(vx, vy) > 4.5) {
          const ang = Math.atan2(vy, vx);
          const headSp = vfxPool.acquire(texSpeedSpark);
          if (headSp) {
            headSp.position.set(cx + Math.cos(ang) * (drawHalf * 0.42), cy + Math.sin(ang) * (drawHalf * 0.42));
            const hs = (drawHalf * 2.15) / Math.max(1, texSpeedSpark.width);
            headSp.scale.set(hs, hs);
            headSp.rotation = ang;
            headSp.alpha = 0.66;
          }
        }
      }
    } else if (spType === 'spin' && texRollVortex) {
      // ROLL（大回転ジャイアントスイング）：縁なし紫×シアンの旋風オーラ
      const diam = drawHalf * (isFlying ? 2.58 : 2.34) * pulse;
      const sp = vfxPool.acquire(texRollVortex);
      if (sp) {
        sp.position.set(cx, cy);
        const s = diam / Math.max(1, texRollVortex.width);
        sp.scale.set(s, s);
        sp.rotation = now * (isFlying ? 0.011 : 0.0040);
        sp.alpha = isFlying ? 0.78 : 0.62;
      }
    } else if (spType === 'weight' && (b.armorTurns || 0) <= 0) {
      // WEIGHT 構え中（アーマー展開前）：エメラルド黄金の柔らかな待機オーラ
      const diam = drawHalf * 2.32 * pulse;
      const sp = vfxPool.acquire(texShockRing);
      if (sp) {
        sp.position.set(cx, cy);
        const s = diam / Math.max(1, texShockRing.width);
        sp.scale.set(s, s);
        sp.rotation = now * 0.0032;
        sp.tint = 0x34d399;
        sp.alpha = 0.58;
      }
    }
  }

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

    // 1a) 高精細エメラルド×金ハニカムドーム（縁なし自然透過・キャラ視認性最優先）
    const domeSp = vfxPool.acquire(texHexDome);
    if (domeSp) {
      domeSp.position.set(cx, cy);
      const s = domeDiameter / Math.max(1, texHexDome.width);
      domeSp.scale.set(s, s);
      domeSp.rotation = now * 0.00075;
      domeSp.alpha = 0.78;
    }

    // 1b) 外周を優雅に周回する4個のエメラルド×金結晶菱形（縁なし・控えめサイズ）
    const orbitR = domeDiameter * 0.51;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + now * 0.0022 + 0.4;
      const rr = orbitR + Math.sin(now * 0.006 + i * 2) * 3.0;
      const crSp = vfxPool.acquire(texCrystal);
      if (crSp) {
        crSp.position.set(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        const cSz = Math.max(18, drawHalf * 0.38);
        const cs = cSz / Math.max(1, texCrystal.width);
        const shimmer = 0.94 + 0.08 * Math.sin(now * 0.01 + i * 1.7);
        crSp.scale.set(cs * shimmer, cs * shimmer);
        crSp.rotation = a + Math.PI / 2;
        crSp.alpha = 0.86;
      }
    }

    // 1c) 被弾時リアクション：ふわりと広がる縁なし黄金ショックリング波紋
    const ripAge = b.armorHitRippleAt ? (now - b.armorHitRippleAt) : 9999;
    if (ripAge >= 0 && ripAge < 360) {
      const rp = ripAge / 360;
      const ripSp = vfxPool.acquire(texShockRing);
      if (ripSp) {
        ripSp.position.set(cx, cy);
        const ripDiam = domeDiameter * (0.94 + easeOutCubic(rp) * 0.72);
        const rs = ripDiam / Math.max(1, texShockRing.width);
        ripSp.scale.set(rs, rs);
        ripSp.rotation = rp * 1.3;
        ripSp.tint = 0xffe866;
        ripSp.alpha = Math.max(0, 1 - Math.pow(rp, 1.3)) * 0.82;
      }
    }
  }

  // =========================================================================
  // 2. 縁なし2重クレセント衝撃波リング（視界を塞がない軽やかな回転膨張）
  // =========================================================================
  if (game.shockRings?.length) {
    game.shockRings = game.shockRings.filter((sr) => now >= sr.born - 5 && now - sr.born < sr.dur);
    for (const sr of game.shockRings) {
      const dur = sr.dur || 300;
      const elapsed = now - sr.born;
      if (elapsed < 0 || elapsed >= dur) continue;
      const p = elapsed / dur;
      const eased = easeOutCubic(p);
      const curDiam = Math.max(24, (28 + ((sr.maxR || 80) * 1.92 - 28) * eased));
      const sp = vfxPool.acquire(texShockRing);
      if (!sp) continue;
      sp.position.set(sr.x, sr.y);
      const s = curDiam / Math.max(1, texShockRing.width);
      sp.scale.set(s, s);
      sp.rotation = (sr.rot || 0) + p * 1.1;
      const col = (sr.color || '').toLowerCase();
      if (!col || col === '#ffe047' || col === '#ff9f1c' || col === '#ffd034' || col === '#ff6a00') {
        sp.tint = 0xffffff;
      } else {
        sp.tint = hexStringToTint(col, 0xffffff);
      }
      sp.alpha = Math.max(0, 1 - Math.pow(p, 1.38)) * 0.80;
    }
  }

  // =========================================================================
  // 3. 縁なし自然コミック爆裂インパクト（控えめサイズ＆透明感で重なり時の視認性100%！）
  // =========================================================================
  if (game.hitFlashes?.length) {
    game.hitFlashes = game.hitFlashes.filter((hf) => now >= hf.born - 5 && now - hf.born < hf.dur);
    for (const hf of game.hitFlashes) {
      const dur = hf.dur || 320;
      const elapsed = now - hf.born;
      if (elapsed < 0 || elapsed >= dur) continue;
      const p = elapsed / dur;
      const baseSize = Math.max(66, (hf.size || 155) * 0.96);
      const baseRot = hf.rot || 0;

      // 3a) 外側ソフト発光バースト（burst_outer_soft.png）
      if (p < 0.88) {
        const bp = Math.min(1, p / 0.34);
        const fadeOut = p > 0.50 ? Math.max(0, 1 - (p - 0.50) / 0.38) : 1.0;
        const scMult = (0.36 + easeOutBack(bp) * 0.68) * (p > 0.50 ? (1 + (p - 0.50) * 0.24) : 1.0);
        const outerSp = vfxPool.acquire(texBurstOuter);
        if (outerSp) {
          outerSp.position.set(hf.x, hf.y);
          const s = (baseSize * scMult) / Math.max(1, texBurstOuter.width);
          outerSp.scale.set(s, s);
          outerSp.rotation = baseRot + p * 0.38;
          outerSp.alpha = fadeOut * 0.84;
        }
      }

      // 3b) 内側白熱コア＆繊細星スパーク（burst_core_soft.png：逆回転＆キレあるフェード）
      {
        const cp = Math.min(1, p / 0.22);
        const coreScale = p < 0.22
          ? (0.48 + easeOutCubic(cp) * 0.64)
          : (1.12 + easeOutCubic((p - 0.22) / 0.78) * 0.38);
        const coreAlpha = p < 0.16
          ? 0.90
          : Math.max(0, 1 - Math.pow((p - 0.16) / 0.84, 1.35)) * 0.88;
        const coreSp = vfxPool.acquire(texBurstCore);
        if (coreSp) {
          coreSp.position.set(hf.x, hf.y);
          const s = (baseSize * 0.94 * coreScale) / Math.max(1, texBurstCore.width);
          coreSp.scale.set(s, s);
          coreSp.rotation = baseRot * 0.6 - p * 0.58;
          coreSp.alpha = coreAlpha;
        }
      }
    }
  }

  // =========================================================================
  // 4. SPEED ソニック・リコシェ：壁跳ね返りV字ソニック閃光＆シアン波紋（縁なしGPU描画）
  // =========================================================================
  if (texSpeedSpark && game.ricochetFlashes?.length) {
    game.ricochetFlashes = game.ricochetFlashes.filter((rf) => now >= rf.born - 5 && now - rf.born < (rf.dur || 280));
    for (const rf of game.ricochetFlashes) {
      const dur = rf.dur || 280;
      const elapsed = now - rf.born;
      if (elapsed < 0 || elapsed >= dur) continue;
      const p = elapsed / dur;
      const eased = easeOutCubic(p);
      const alpha = Math.max(0, 1 - Math.pow(p, 1.35));

      const sp = vfxPool.acquire(texSpeedSpark);
      if (sp) {
        sp.position.set(rf.x, rf.y);
        const diam = 128 * (0.64 + eased * 0.72);
        const s = diam / Math.max(1, texSpeedSpark.width);
        sp.scale.set(s, s);
        sp.rotation = rf.angle || 0;
        sp.alpha = alpha * 0.90;
      }

      const ringSp = vfxPool.acquire(texShockRing);
      if (ringSp) {
        ringSp.position.set(rf.x, rf.y);
        const rDiam = 48 + eased * 108;
        const rs = rDiam / Math.max(1, texShockRing.width);
        ringSp.scale.set(rs, rs);
        ringSp.rotation = (rf.angle || 0) + p * 1.4;
        ringSp.tint = 0x38e8ff;
        ringSp.alpha = alpha * 0.66;
      }
    }
  }

  // =========================================================================
  // 5. ROLL 大回転ジャイアントスイング：2重逆回転・縁なし紫×シアン旋風渦巻き
  // =========================================================================
  if (texRollVortex && game.activeSwing) {
    const sw = game.activeSwing;
    const p = Math.max(0, Math.min(1, (now - sw.startAt) / Math.max(1, sw.dur || 1200)));
    const baseDiam = ((sw.orbitRadius || 72) + 42) * 2.24 * (0.94 + p * 0.14);

    // メイン高速回転渦（中央くり抜きでキャラ100%視認！）
    const mainSw = vfxPool.acquire(texRollVortex);
    if (mainSw) {
      mainSw.position.set(sw.cx, sw.cy);
      const s = baseDiam / Math.max(1, texRollVortex.width);
      mainSw.scale.set(s, s);
      mainSw.rotation = now * 0.0115;
      mainSw.alpha = 0.78;
    }

    // 外周の淡い逆回転ソフト風エコー
    const echoSw = vfxPool.acquire(texRollVortex);
    if (echoSw) {
      echoSw.position.set(sw.cx, sw.cy);
      const s2 = (baseDiam * 1.24) / Math.max(1, texRollVortex.width);
      echoSw.scale.set(s2, s2);
      echoSw.rotation = -now * 0.0055;
      echoSw.tint = 0x7dd3fc;
      echoSw.alpha = 0.36;
    }
  }

  return true;
}
