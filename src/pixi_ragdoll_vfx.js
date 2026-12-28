/**
 * GAME 03 ぼこすかタイマンバトル専用：PixiJS v8 GPU VFX レンダラー
 *
 * 設計原則（GAME 01・02 承認済みアートディレクションと完全統一）：
 * - 実写の巨大ファイター2体が常に主役！
 * - 全VFX／オーラは「縁なし・ソフトフェザー・自然な発光」の GPU スプライトを PixiSpritePool（ゼロGC）で描画し、
 *   キャラの輪郭や読み合い視認性を絶対に邪魔しない。
 * - カメラ変換（finishZoom 敗者追尾ズーム / camShake / originX・originY・scale）を
 *   Canvas 2D と 0.000px 誤差ゼロで行列一致させる。
 */

export const RAGDOLL_PIXI_VFX_ASSETS = {
  sonic_punch: '/assets/vfx/ragdoll/vfx_sonic_punch_soft.png',
  crescent_slash: '/assets/vfx/ragdoll/vfx_crescent_slash_soft.png',
  double_claw: '/assets/vfx/ragdoll/vfx_double_claw_soft.png',
  cross_glint: '/assets/vfx/ragdoll/vfx_cross_glint_soft.png',
  diamond_flash: '/assets/vfx/ragdoll/vfx_diamond_flash_soft.png',
  burst_outer: '/assets/vfx/ohajiki/burst_outer_soft.png',
  burst_core: '/assets/vfx/ohajiki/burst_core_soft.png',
  shock_ring: '/assets/vfx/ohajiki/shock_ring_soft.png',
  weight_hex_dome: '/assets/vfx/ohajiki/weight_hex_dome_soft.png',
  weight_crystal: '/assets/vfx/ohajiki/weight_crystal_soft.png',
  power_meteor_aura: '/assets/vfx/ohajiki/power_meteor_aura_soft.png',
  speed_ricochet_spark: '/assets/vfx/ohajiki/speed_ricochet_spark_soft.png',
  roll_vortex_swirl: '/assets/vfx/ohajiki/roll_vortex_swirl_soft.png',
  guard_shield: '/assets/vfx/vfx_guard_shield.png'
};

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t) {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function hexToTint(hexStr, fallback = 0xffffff) {
  if (typeof hexStr === 'number') return hexStr;
  if (typeof hexStr !== 'string') return fallback;
  const m = hexStr.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return fallback;
  return parseInt(m[1], 16);
}

/**
 * GAME 03 専用のカメラ行列同期（Canvas 2D render() の finishZoom + camSample + origin/scale と 0.000px 完全一致）
 *
 * Canvas 2D の適用順：
 *   1. zoomFactor > 1.001: translate(cssW/2, cssH/2) -> scale(zoomFactor) -> translate(-zoomFocusX, -zoomFocusY)
 *   2. camSample.active:   translate(camX, camY)
 *   3. world fit:          translate(originX, originY) -> scale(scale, scale)
 */
export function syncRagdollPixiCamera(pixiHost, view, zoomState, camSample) {
  if (!pixiHost?.camera) return;
  const { viewContainer, zoomContainer, shakeContainer } = pixiHost.camera;
  const zf = zoomState && zoomState.zoomFactor > 1.001 ? zoomState.zoomFactor : 1;
  const cx = camSample?.active ? (camSample.x || 0) : 0;
  const cy = camSample?.active ? (camSample.y || 0) : 0;

  if (zf > 1.001) {
    viewContainer.position.set(view.cssW * 0.5, view.cssH * 0.5);
    viewContainer.rotation = 0;
    viewContainer.scale.set(zf, zf);

    zoomContainer.position.set(-zoomState.zoomFocusX + cx, -zoomState.zoomFocusY + cy);
    zoomContainer.rotation = 0;
    zoomContainer.scale.set(1, 1);
  } else {
    viewContainer.position.set(0, 0);
    viewContainer.rotation = 0;
    viewContainer.scale.set(1, 1);

    zoomContainer.position.set(cx, cy);
    zoomContainer.rotation = 0;
    zoomContainer.scale.set(1, 1);
  }

  shakeContainer.position.set(view.originX, view.originY);
  shakeContainer.rotation = 0;
  shakeContainer.scale.set(view.scale, view.scale);
}

/**
 * 1フレーム分の GAME 03 GPU VFX を PixiJS v8 の underActorLayer / vfxLayer へ描画
 * 戻り値: GPU描画が有効だった場合 true
 */
export function renderRagdollPixiVfx(pixiHost, game, view, now) {
  if (!pixiHost || !pixiHost.ready || pixiHost.contextLost) return false;
  const underPool = pixiHost.pools?.underActor;
  const vfxPool = pixiHost.pools?.vfx;
  if (!underPool || !vfxPool) return false;

  const texSonic = pixiHost.getTexture('sonic_punch');
  const texCrescent = pixiHost.getTexture('crescent_slash');
  const texClaw = pixiHost.getTexture('double_claw');
  const texCrossGlint = pixiHost.getTexture('cross_glint');
  const texDiamondFlash = pixiHost.getTexture('diamond_flash');
  const texBurstOuter = pixiHost.getTexture('burst_outer');
  const texBurstCore = pixiHost.getTexture('burst_core');
  const texShockRing = pixiHost.getTexture('shock_ring');
  const texHexDome = pixiHost.getTexture('weight_hex_dome');
  const texCrystal = pixiHost.getTexture('weight_crystal');
  const texPowerAura = pixiHost.getTexture('power_meteor_aura');
  const texSpeedSpark = pixiHost.getTexture('speed_ricochet_spark');
  const texRollSwirl = pixiHost.getTexture('roll_vortex_swirl');
  const texShield = pixiHost.getTexture('guard_shield');

  if (!texBurstOuter || !texBurstCore || !texShockRing) return false;

  const fighters = [game.p1, game.p2].filter(Boolean);
  const drawSize = 280;
  const floorY = 442;

  // =========================================================================
  // 1. キャラ背後オーラ・予備動作テレグラフ・スーパーアーマー（underActorLayer）
  // =========================================================================
  for (const f of fighters) {
    const act = f.action;
    const ph = game.getActionPhase(f, now);
    const isHurt = now < f.hurtUntil || f.hp <= 0;

    // (A) 3すくみ予備動作テレグラフ：
    //     ・強攻撃（キック／投げ）：案Aひし形フラッシュ × 動き案2（ギュッと溜め⇒ドパッ閃光・コンパクトサイズ！）＋全身リム発光
    //     ・弱攻撃（パンチ／アッパー）：弱・案2（ローズピンク全身リム発光のみ！ひし形フラッシュは出さず明確区別！）
    if (act && ph.phase === 'startup' && (act.kind === 'kick' || act.kind === 'throw')) {
      const prog = clamp01(ph.progress);
      const tx = f.x + f.facing * 28;
      const ty = f.y - 16;
      const diaTex = texDiamondFlash || texCrossGlint || texBurstCore;
      const baseDiam = 148; // 少し小さめ＆くっきり視認できるコンパクト黄金サイズ！
      const easeOutBack = (t) => {
        const x = clamp01(t);
        const c1 = 1.70158;
        const c3 = c1 + 1;
        return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
      };

      const dia = vfxPool.acquire(diaTex);
      if (dia) {
        dia.position.set(tx, ty);
        let sc = 1.0;
        let rot = 0;
        let al = 1.0;
        if (prog < 0.52) {
          // Phase 1: 外側から一点へギュッと収束タメ！
          const u = easeOutCubic(prog / 0.52);
          sc = 1.12 - 0.68 * u; // 1.12 -> 0.44
          rot = 0.32 * (1 - u) * f.facing;
          al = 0.34 + 0.56 * u;
        } else if (prog < 0.84) {
          // Phase 2: 臨界点で「ドパッ！」と一気に弾け光る2段階フラッシュ！
          const u = (prog - 0.52) / 0.32;
          sc = 0.44 + easeOutBack(Math.min(1, u * 1.32)) * 0.62; // 0.44 -> ~1.06
          rot = 0;
          al = 0.98;
        } else {
          // Phase 3: 攻撃発生直前にキレよくフェードアウト
          const u = (prog - 0.84) / 0.16;
          sc = 1.06 + 0.12 * u;
          rot = 0;
          al = Math.max(0, 1 - u);
        }
        const gs = (baseDiam * sc) / Math.max(1, diaTex.width);
        dia.scale.set(gs, gs);
        dia.rotation = rot;
        dia.tint = prog >= 0.52 ? 0xffffff : 0xffe48a;
        dia.alpha = al;
        dia.blendMode = 'normal';
      }

      // 2段階フラッシュ頂点（52%〜84%）のキラッと白熱コア閃光！
      if (prog >= 0.50 && prog <= 0.90) {
        const fu = (prog - 0.50) / 0.40;
        const core = vfxPool.acquire(texBurstCore);
        if (core) {
          core.position.set(tx, ty);
          const cs = (72 * (0.65 + 0.55 * Math.sin(fu * Math.PI))) / Math.max(1, texBurstCore.width);
          core.scale.set(cs, cs);
          core.tint = 0xfff4a8;
          core.alpha = 0.68 * Math.sin(fu * Math.PI);
          core.blendMode = 'add';
        }
      }
    }

    // (B) ピンチ逆転オーラ（RAGE：HP25%以下の柔らかい赤熱エネルギー）
    if (game.isInRage(f)) {
      const pulse = 1 + 0.07 * Math.sin(now * 0.020);
      const rage = underPool.acquire(texPowerAura || texBurstOuter);
      if (rage) {
        rage.position.set(f.x, f.y - 12);
        const s = (drawSize * 1.08 * pulse) / Math.max(1, (texPowerAura || texBurstOuter).width);
        rage.scale.set(s, s * 1.06);
        rage.rotation = Math.sin(now * 0.005) * 0.14;
        rage.tint = 0xff6229;
        rage.alpha = 0.42 + 0.10 * Math.sin(now * 0.024);
        rage.blendMode = 'add';
      }
    }

    // (C) 長押しタメ中（無防備アピール：ソフトな集中リング＋光点）
    if (f.chargingMove && !isHurt) {
      const isUp = f.chargingMove.kind === 'upper';
      const pulse = 1 + 0.08 * Math.sin(now * 0.026);
      const ring = underPool.acquire(texShockRing);
      if (ring) {
        ring.position.set(f.x, f.y - 10);
        const s = (drawSize * 0.94 * pulse) / Math.max(1, texShockRing.width);
        ring.scale.set(s, s);
        ring.rotation = now * 0.004 * f.facing;
        ring.tint = isUp ? 0xffe047 : 0xff9f1c;
        ring.alpha = 0.72;
        ring.blendMode = 'add';
      }
      const core = underPool.acquire(texBurstCore);
      if (core) {
        core.position.set(f.x, f.y - 10);
        const cs = (drawSize * 0.62 * pulse) / Math.max(1, texBurstCore.width);
        core.scale.set(cs, cs);
        core.tint = isUp ? 0xff7eb3 : 0xd946ef;
        core.alpha = 0.36;
        core.blendMode = 'add';
      }
    }

    // (D) SP完全無敵中の白金フラッシュ光輪
    if (game.isSpInvulnerable(f, now)) {
      const pulse = 1 + 0.06 * Math.sin(now * 0.036);
      const halo = underPool.acquire(texShockRing);
      if (halo) {
        halo.position.set(f.x, f.y - 10);
        const s = (drawSize * 1.06 * pulse) / Math.max(1, texShockRing.width);
        halo.scale.set(s, s);
        halo.rotation = -now * 0.006;
        halo.tint = 0xfff08a;
        halo.alpha = 0.88;
        halo.blendMode = 'add';
      }
      const flash = underPool.acquire(texBurstOuter);
      if (flash) {
        flash.position.set(f.x, f.y - 10);
        const fs = (drawSize * 1.02 * pulse) / Math.max(1, texBurstOuter.width);
        flash.scale.set(fs, fs);
        flash.tint = 0xffe875;
        flash.alpha = 0.42;
        flash.blendMode = 'add';
      }
    }

    // (E) WEIGHT 必殺後 防御アップ — 縁なし黄金エメラルド・ハニカム要塞（GAME 01 承認済みソフト素材統一！）
    if (now < (f.armorUntil || 0)) {
      const pulse = 1 + 0.035 * Math.sin(now * 0.014);
      const domeDiam = drawSize * 1.06 * pulse;
      const footY = floorY - 4;

      // 足元の黄金エネルギーリング
      const footRing = underPool.acquire(texShockRing);
      if (footRing) {
        footRing.position.set(f.x, footY);
        const fw = (domeDiam * 0.96) / Math.max(1, texShockRing.width);
        footRing.scale.set(fw, fw * 0.24);
        footRing.tint = 0xffc81a;
        footRing.alpha = 0.76;
        footRing.blendMode = 'normal';
      }

      // ハニカムドーム本体（昼背景でもエメラルド×ゴールドの六角格子が白飛びせずくっきり映える通常透過合成！）
      if (texHexDome) {
        const dome = vfxPool.acquire(texHexDome);
        if (dome) {
          dome.position.set(f.x, f.y - 6);
          const ds = domeDiam / Math.max(1, texHexDome.width);
          dome.scale.set(ds, ds);
          dome.rotation = Math.sin(now * 0.0018) * 0.08;
          dome.tint = 0x9ef7bf;
          dome.alpha = 0.66;
          dome.blendMode = 'normal';
        }
      }

      // 周囲をゆっくり公転するエメラルド×ゴールド結晶破片（4個・縁なし！）
      if (texCrystal) {
        const orbitR = domeDiam * 0.52;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + now * 0.002 + 0.4;
          const r = orbitR + Math.sin(now * 0.006 + i * 2) * 5;
          const cr = vfxPool.acquire(texCrystal);
          if (cr) {
            cr.position.set(f.x + Math.cos(a) * r, f.y - 8 + Math.sin(a) * r * 0.84);
            const cs = 30 / Math.max(1, texCrystal.width);
            cr.scale.set(cs, cs);
            cr.rotation = a + Math.PI * 0.5;
            cr.tint = i % 2 === 0 ? 0x7efcb0 : 0xffe76e;
            cr.alpha = 0.88;
          }
        }
      }
    }
  }

  // =========================================================================
  // 2. キャラ前面の攻撃エフェクト＆ガードシールド（vfxLayer）
  // =========================================================================
  for (const f of fighters) {
    const act = f.action;
    const ph = game.getActionPhase(f, now);
    if (!act || ph.phase !== 'active') continue;

    const p = Math.sin(clamp01(ph.progress) * Math.PI);

    if (act.kind === 'punch') {
      // 弱単押し（3連コンボ対応）：縁なしローズピンク・ソニックパンチ衝撃波（通常合成で鮮烈発色！）
      const step = act.comboStep || 0;
      const spTex = texSonic || texBurstOuter;
      const sp = vfxPool.acquire(spTex);
      if (sp) {
        const reachX = 86 + p * 66 + step * 14;
        sp.position.set(f.x + f.facing * reachX, f.y - 18 + (step === 1 ? -14 : step === 2 ? 6 : 0));
        const baseW = (214 + p * 76 + step * 26);
        const sx = (baseW / Math.max(1, spTex.width)) * f.facing;
        const sy = (baseW * (0.80 + step * 0.06)) / Math.max(1, spTex.height);
        sp.scale.set(sx, sy);
        sp.rotation = (step === 1 ? -0.10 : step === 2 ? 0.08 : 0) * f.facing;
        sp.tint = 0xff7eb6;
        sp.alpha = Math.min(0.95, 0.56 + p * 0.42);
        sp.blendMode = 'normal';
      }
      // 先端のほのかな発光ハイライト
      const core = vfxPool.acquire(texBurstCore);
      if (core) {
        core.position.set(f.x + f.facing * (126 + p * 60 + step * 16), f.y - 18);
        const cs = (68 + p * 40) / Math.max(1, texBurstCore.width);
        core.scale.set(cs, cs);
        core.tint = 0xff5a9d;
        core.alpha = p * 0.42;
        core.blendMode = 'add';
      }
    } else if (act.kind === 'upper') {
      // 弱長押し（跳びアッパー）：ピンク×ゴールドの上昇クレセント軌道！
      const upTex = texCrescent || texBurstOuter;
      const sp = vfxPool.acquire(upTex);
      if (sp) {
        sp.position.set(f.x + f.facing * (54 + p * 26), f.y - 38 - p * 48);
        const sz = 235 + p * 70;
        const sx = (sz / Math.max(1, upTex.width)) * f.facing;
        const sy = sz / Math.max(1, upTex.height);
        sp.scale.set(sx, sy);
        sp.rotation = (-0.82 - ph.progress * 0.35) * f.facing;
        sp.tint = 0xff5ca8;
        sp.alpha = Math.min(0.96, 0.56 + p * 0.42);
        sp.blendMode = 'normal';
      }
      const core = vfxPool.acquire(texBurstCore);
      if (core) {
        core.position.set(f.x + f.facing * 72, f.y - 68 - p * 52);
        const cs = (78 + p * 42) / Math.max(1, texBurstCore.width);
        core.scale.set(cs, cs);
        core.tint = 0xffe46b;
        core.alpha = p * 0.42;
        core.blendMode = 'add';
      }
    } else if (act.kind === 'kick') {
      // 強単押し（キック）：縁なし炎の黄金クレセントウェーブ（昼背景でも黄金オレンジがクッキリ映える！）
      const kTex = texCrescent || texBurstOuter;
      const sp = vfxPool.acquire(kTex);
      if (sp) {
        sp.position.set(f.x + f.facing * (76 + p * 68), f.y - 12);
        const sz = 248 + p * 96;
        const sx = (sz / Math.max(1, kTex.width)) * f.facing;
        const sy = (sz * 1.04) / Math.max(1, kTex.height);
        sp.scale.set(sx, sy);
        sp.rotation = (-0.18 + ph.progress * 0.42) * f.facing;
        sp.tint = 0xffb347;
        sp.alpha = Math.min(0.98, 0.62 + p * 0.38);
        sp.blendMode = 'normal';
      }
      const trail = vfxPool.acquire(texBurstOuter);
      if (trail) {
        trail.position.set(f.x + f.facing * (112 + p * 64), f.y - 8);
        const ts = (118 + p * 58) / Math.max(1, texBurstOuter.width);
        trail.scale.set(ts, ts * 0.72);
        trail.tint = 0xff7a12;
        trail.alpha = p * 0.32;
        trail.blendMode = 'add';
      }
    } else if (act.kind === 'throw') {
      // 強長押し（投げ）：縁なしオレンジ×パープルのX字ダブルクロー（通常合成で2色コントラストMAX！）
      const cTex = texClaw || texBurstOuter;
      const sp = vfxPool.acquire(cTex);
      if (sp) {
        sp.position.set(f.x + f.facing * 106, f.y - 16);
        const sz = 204 + p * 98;
        const sx = (sz / Math.max(1, cTex.width)) * f.facing;
        const sy = sz / Math.max(1, cTex.height);
        sp.scale.set(sx, sy);
        sp.rotation = (ph.progress - 0.5) * 0.24 * f.facing;
        sp.alpha = Math.min(0.98, 0.62 + p * 0.38);
        sp.blendMode = 'normal';
      }
    } else if (act.kind === 'sp') {
      // タイプ別必殺技（昼背景でもタイプ色が鮮やかに抜ける通常合成＋ソフトコア加算！）
      const spCol = hexToTint(f.typeProfile?.color || '#ff2d55', 0xff2d55);
      const reach = 92 + p * 124;
      const typeKey = f.typeKey || 'power';
      const waveTex =
        typeKey === 'speed' ? (texSonic || texSpeedSpark || texBurstOuter) :
        typeKey === 'weight' ? (texHexDome || texShockRing) :
        typeKey === 'roll' ? (texRollSwirl || texBurstOuter) :
        (texCrescent || texPowerAura || texBurstOuter);

      const wave = vfxPool.acquire(waveTex);
      if (wave) {
        wave.position.set(f.x + f.facing * reach, f.y - 18);
        const sz = 285 + p * 126;
        const sx = (sz / Math.max(1, waveTex.width)) * f.facing;
        const sy = sz / Math.max(1, waveTex.height);
        wave.scale.set(sx, sy);
        wave.rotation = typeKey === 'roll' ? (now * 0.018 * f.facing) : 0;
        wave.tint = typeKey === 'power' ? 0xff6238 : spCol;
        wave.alpha = Math.min(0.96, 0.62 + p * 0.36);
        wave.blendMode = 'normal';
      }
      const aura = vfxPool.acquire(texBurstOuter);
      if (aura) {
        aura.position.set(f.x + f.facing * (reach * 0.72), f.y - 18);
        const as = (210 + p * 95) / Math.max(1, texBurstOuter.width);
        aura.scale.set(as, as);
        aura.rotation = -now * 0.008;
        aura.tint = spCol;
        aura.alpha = p * 0.40;
        aura.blendMode = 'add';
      }
    } else if (act.kind === 'guard') {
      // ガードシールド（細い青外線なし！ヒビ残り1でシールド自体が鮮やかな赤点滅！）
      const pulse = 1 + 0.03 * Math.sin(now * 0.025);
      const isCracked = (f.guardHp ?? 2) <= 1;
      const shieldSz = 266 * pulse;
      if (texShield) {
        const sh = vfxPool.acquire(texShield);
        if (sh) {
          sh.position.set(f.x + f.facing * 16, f.y - 6);
          const s = shieldSz / Math.max(1, texShield.width);
          sh.scale.set(s * f.facing, s);
          if (isCracked) {
            const blink = 0.5 + 0.5 * Math.sin(now * 0.026);
            // シアン(0x88eeff) と 鮮烈レッド(0xff2a48) を滑らかに点滅切替
            sh.tint = blink > 0.42 ? 0xff3654 : 0x99e8ff;
            sh.alpha = 0.84 + blink * 0.14;
          } else {
            sh.tint = 0xffffff;
            sh.alpha = 0.88;
          }
        }
      }
    }
  }

  // =========================================================================
  // 3. ヒットフラッシュ（flashes）— 縁なしソフト発光＆タイプ別演出
  // =========================================================================
  if (Array.isArray(game.flashes) && game.flashes.length > 0) {
    for (const fl of game.flashes) {
      const p = (now - fl.born) / 290;
      if (p < 0 || p >= 1) continue;
      const e = easeOutCubic(p);
      const alpha = p > 0.52 ? Math.max(0, (1 - p) / 0.48) : 1;
      const sz = fl.size * (0.62 + e * 0.68);
      const style = fl.style || 'punch';

      const tintOuter =
        style === 'parry' ? 0x38bdf8 :
        (style === 'break' || style === 'kick') ? 0xff8c1a :
        (style === 'sp' || style === 'clash') ? 0xffe047 : 0xff5a9d;

      const outer = vfxPool.acquire(texBurstOuter);
      if (outer) {
        outer.position.set(fl.x, fl.y);
        const s = (sz * 0.94) / Math.max(1, texBurstOuter.width);
        outer.scale.set(s, s);
        outer.rotation = (fl.rot || 0) + e * 0.35;
        outer.tint = tintOuter;
        outer.alpha = alpha * 0.80;
        outer.blendMode = 'normal';
      }

      const core = vfxPool.acquire(texBurstCore);
      if (core) {
        core.position.set(fl.x, fl.y);
        const cs = (sz * 0.52) / Math.max(1, texBurstCore.width);
        core.scale.set(cs, cs);
        core.rotation = -(fl.rot || 0) - e * 0.5;
        core.tint = 0xfff5c0;
        core.alpha = alpha * 0.62;
        core.blendMode = 'add';
      }

      if ((style === 'break' || style === 'kick') && texCrescent) {
        const cr = vfxPool.acquire(texCrescent);
        if (cr) {
          cr.position.set(fl.x, fl.y);
          const s = (sz * 0.84) / Math.max(1, texCrescent.width);
          cr.scale.set(s * (fl.facing || 1), s);
          cr.rotation = (e * 0.35) * (fl.facing || 1);
          cr.alpha = alpha * 0.82;
          cr.blendMode = 'normal';
        }
      } else if ((style === 'sp' || style === 'clash') && texShockRing) {
        const sr = vfxPool.acquire(texShockRing);
        if (sr) {
          sr.position.set(fl.x, fl.y);
          const s = (sz * (0.7 + e * 0.72)) / Math.max(1, texShockRing.width);
          sr.scale.set(s, s);
          sr.tint = style === 'clash' ? 0xffcc22 : 0xff5a9d;
          sr.alpha = (1 - p) * 0.82;
          sr.blendMode = 'normal';
        }
      }
    }
  }

  // =========================================================================
  // 4. 衝撃リング（shockRings）— ソフトGPUリング
  // =========================================================================
  if (Array.isArray(game.shockRings) && game.shockRings.length > 0) {
    for (const r of game.shockRings) {
      const p = (now - r.born) / r.dur;
      if (p < 0 || p >= 1) continue;
      const e = easeOutCubic(p);
      const ring = vfxPool.acquire(texShockRing);
      if (ring) {
        ring.position.set(r.x, r.y);
        const diam = (34 + r.maxR * 2.0 * e);
        const s = diam / Math.max(1, texShockRing.width);
        ring.scale.set(s, s);
        ring.tint = hexToTint(r.color, 0xffcc22);
        ring.alpha = Math.pow(1 - p, 1.15) * 0.78;
        ring.blendMode = 'normal';
      }
    }
  }

  // =========================================================================
  // 5. 壁バウンド衝撃フラッシュ（wallImpacts）— ソフト光柱＋縦楕円波紋
  // =========================================================================
  if (Array.isArray(game.wallImpacts) && game.wallImpacts.length > 0) {
    for (const wi of game.wallImpacts) {
      const p = (now - wi.born) / wi.dur;
      if (p < 0 || p >= 1) continue;
      const e = easeOutCubic(p);
      const flare = vfxPool.acquire(texBurstCore);
      if (flare) {
        flare.position.set(wi.x, wi.y);
        const sw = (56 * (1 - p * 0.35)) / Math.max(1, texBurstCore.width);
        const sh = (240 + e * 95) / Math.max(1, texBurstCore.height);
        flare.scale.set(sw, sh);
        flare.tint = 0xffe047;
        flare.alpha = (1 - p) * 0.92;
        flare.blendMode = 'add';
      }
      const ring = vfxPool.acquire(texShockRing);
      if (ring) {
        ring.position.set(wi.x, wi.y);
        const sw = (42 + e * 68) / Math.max(1, texShockRing.width);
        const sh = (140 + e * 130) / Math.max(1, texShockRing.height);
        ring.scale.set(sw, sh);
        ring.tint = 0xfff5b8;
        ring.alpha = (1 - p) * 0.78;
        ring.blendMode = 'add';
      }
    }
  }

  // =========================================================================
  // 6. KO敗者ハイライトリング（ソフト発光レッド＆ゴールド）
  // =========================================================================
  if (game.koSequence && game.koSequence.loser) {
    const ks = game.koSequence;
    const el = Math.max(0, now - ks.startAt);
    const fadeOut = el > 1250 ? Math.max(0, 1 - (el - 1250) / 450) : 1;
    if (fadeOut > 0.02) {
      const pulse = 1 + 0.06 * Math.sin(now * 0.025);
      const koRing = vfxPool.acquire(texShockRing);
      if (koRing) {
        koRing.position.set(ks.loser.x, ks.loser.y - 14);
        const s = (268 * pulse) / Math.max(1, texShockRing.width);
        koRing.scale.set(s, s);
        koRing.rotation = el * 0.002;
        koRing.tint = 0xff2a55;
        koRing.alpha = 0.85 * fadeOut;
        koRing.blendMode = 'add';
      }
    }
  }

  return true;
}
