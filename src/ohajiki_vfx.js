/**
 * GAME 01 おはじきスマッシュ専用：G01-03 コミック質感統一VFXレンダラー
 *
 * デザインDNA統一ルール：
 * - くっきり濃暗縁（#1c103b / #4a0d12）＋パキッと多層グラデーション＋白熱コア＋4芒星＆先細りスピード線
 * - Tier S（主役5種）：太縁＋ハーフトーン＋3フェーズ連続アニメ
 * - Tier A（洗練6種）：細縁（1.8〜2.8px）＋ぼかし無しのパキッとグラデ（明るい木目・氷・石床で視認性100%）
 * - Tier B（控えめ2種）＆ 追加A〜G（7種）：プレイ視界を塞がず自然な動きで手触りを底上げ
 */

const INK_DARK = '#1c103b';
const INK_WARM = '#4a0d12';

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

// G01-03 共通モチーフ：くっきり濃暗縁付き4芒星スパーク
export function drawComicStar4(ctx, x, y, r, fillCol = '#ffe047', strokeCol = INK_DARK, lw = 2.0) {
  if (r <= 0.6) return;
  const inner = r * 0.30;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(inner, -inner);
  ctx.lineTo(r, 0);
  ctx.lineTo(inner, inner);
  ctx.lineTo(0, r);
  ctx.lineTo(-inner, inner);
  ctx.lineTo(-r, 0);
  ctx.lineTo(-inner, -inner);
  ctx.closePath();
  ctx.fillStyle = fillCol;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

// G01-03 共通モチーフ：先細りの涙型コミック閃光ストリーク
function drawTaperedStreak(ctx, x1, y1, x2, y2, headW, fillCol, strokeCol = INK_DARK, lw = 1.6) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const nx = -dy / len;
  const ny = dx / len;
  const midX = x1 + dx * 0.78;
  const midY = y1 + dy * 0.78;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(midX + nx * headW, midY + ny * headW);
  ctx.lineTo(x2, y2);
  ctx.lineTo(midX - nx * headW, midY - ny * headW);
  ctx.closePath();
  ctx.fillStyle = fillCol;
  ctx.fill();
  if (lw > 0) {
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

// =========================================================================
// Tier S-①：新・コミック爆裂インパクト（G01-01 & G01-03 統合・3フェーズ連続アニメ）
// =========================================================================
export function drawComicBurstImpact(ctx, hf, now) {
  const dur = hf.dur || 320;
  const elapsed = now - hf.born;
  if (elapsed < 0 || elapsed >= dur) return;
  const p = elapsed / dur;
  const baseR = Math.max(24, (hf.size || 150) * 0.50);
  const tier = hf.tier || (baseR >= 95 ? 'sp' : (baseR >= 75 ? 'heavy' : 'light'));
  const spikes = tier === 'sp' ? 16 : (tier === 'heavy' ? 14 : 10);
  const accent = hf.color || (tier === 'sp' ? '#ff2a5f' : '#ff5500');

  ctx.save();
  ctx.translate(hf.x, hf.y);

  // フェーズ1（0〜16%）：白熱コアの瞬間スパイク閃光
  if (p < 0.20) {
    const fp = p / 0.20;
    const coreR = baseR * (0.42 + easeOutCubic(fp) * 0.62);
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - fp * 0.35);
    const cg = ctx.createRadialGradient(0, 0, 2, 0, 0, coreR);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.55, '#fff59d');
    cg.addColorStop(1, 'rgba(255, 160, 0, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, coreR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // フェーズ2（8〜78%）：G01-03調の多層ギザギザ爆裂＋回転スナップ＋ハーフトーン点
  if (p < 0.84) {
    const bp = Math.min(1, Math.max(0, (p - 0.04) / 0.36));
    const fadeOut = p > 0.56 ? Math.max(0, 1 - (p - 0.56) / 0.28) : 1;
    const scale = (0.36 + easeOutBack(bp) * 0.70) * (p > 0.56 ? (1 + (p - 0.56) * 0.22) : 1);
    const rot = (hf.rot || 0) + p * 0.38;

    ctx.save();
    ctx.globalAlpha = fadeOut;
    ctx.rotate(rot);
    ctx.scale(scale, scale);

    // 外層：濃暗縁＋朱赤〜鮮烈オレンジ爆裂スター
    const outerGrad = ctx.createRadialGradient(0, 0, baseR * 0.15, 0, 0, baseR);
    outerGrad.addColorStop(0, '#fff9c4');
    outerGrad.addColorStop(0.45, '#ff9f1c');
    outerGrad.addColorStop(0.82, accent);
    outerGrad.addColorStop(1, '#d91e36');

    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i * Math.PI) / spikes;
      const isLong = i % 4 === 0;
      const r = i % 2 === 0
        ? baseR * (isLong ? 1.12 : 0.86)
        : baseR * (isLong ? 0.50 : 0.44);
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = outerGrad;
    ctx.fill();
    ctx.strokeStyle = INK_WARM;
    ctx.lineWidth = tier === 'sp' ? 4.4 : 3.4;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 中層：黄金イエローのジグザグ内爆裂＋コミックハーフトーン粒
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i * Math.PI) / spikes + (Math.PI / spikes) * 0.25;
      const r = i % 2 === 0 ? baseR * 0.72 : baseR * 0.36;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffe047';
    ctx.fill();
    ctx.strokeStyle = '#ff6a00';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // ハーフトーン風コミックドットリング（G01-03の特徴的な粒感！）
    ctx.fillStyle = 'rgba(255, 85, 0, 0.38)';
    for (let d = 0; d < spikes; d++) {
      const da = (d * Math.PI * 2) / spikes + 0.12;
      const dr = baseR * 0.58;
      ctx.beginPath();
      ctx.arc(Math.cos(da) * dr, Math.sin(da) * dr, tier === 'sp' ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 中心：白熱ホワイトコアスター
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i * Math.PI) / spikes;
      const r = i % 2 === 0 ? baseR * 0.44 : baseR * 0.22;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  // フェーズ3（18〜100%）：先細り閃光線＆4芒星スパークが外周へ弾け飛びながら消滅！
  if (p >= 0.14) {
    const sp = Math.min(1, (p - 0.14) / 0.86);
    const sAlpha = Math.max(0, 1 - Math.pow(sp, 1.5));
    const spread = baseR * (0.72 + easeOutCubic(sp) * 0.78);
    ctx.save();
    ctx.globalAlpha = sAlpha;
    const rayCount = tier === 'sp' ? 8 : (tier === 'heavy' ? 6 : 4);
    for (let i = 0; i < rayCount; i++) {
      const a = (hf.rot || 0) + (i * Math.PI * 2) / rayCount + 0.3;
      const r1 = spread * 0.76;
      const r2 = spread * (1.16 + (i % 2) * 0.16);
      drawTaperedStreak(
        ctx,
        Math.cos(a) * r1, Math.sin(a) * r1,
        Math.cos(a) * r2, Math.sin(a) * r2,
        tier === 'sp' ? 4.2 : 3.0,
        i % 2 === 0 ? '#ffe047' : accent,
        INK_WARM,
        1.5
      );
      if (i % 2 === 0) {
        const starR = spread * 1.06;
        const sa = a + Math.PI / rayCount;
        drawComicStar4(
          ctx,
          Math.cos(sa) * starR,
          Math.sin(sa) * starR,
          (tier === 'sp' ? 11 : 8) * (1 - sp * 0.45),
          '#ffe047',
          INK_WARM,
          1.8
        );
      }
    }
    ctx.restore();
  }

  ctx.restore();
}

// =========================================================================
// Tier S-②：SP極太コメット＆3重残像トレイル（軌道中心追従＋炎ハーフトーン尾＋4芒星）
// =========================================================================
export function drawComicSpCometAndTrail(ctx, b, sprite, spSkillTypes, now) {
  if (!b?.trail || !b.trail.length || !sprite) return;
  const hasSpTrail = b.trail.some((tr) => tr.isSp);
  const scaleMult = b.scaleMult || 1.0;

  if (hasSpTrail && b.trail.length >= 2) {
    const prof = spSkillTypes[b.trail[b.trail.length - 1].spType || b.spType] || spSkillTypes.power;
    const tail = b.trail[0];
    const head = { x: b.position.x, y: b.position.y };
    const dx = head.x - tail.x;
    const dy = head.y - tail.y;
    const len = Math.hypot(dx, dy);
    if (len > 6) {
      const ang = Math.atan2(dy, dx);
      const headW = 46 * scaleMult;
      const midW = 28 * scaleMult;

      ctx.save();
      ctx.translate(head.x, head.y);
      ctx.rotate(ang);

      // 外側：濃暗縁付き先細り炎コメット本体
      const cGrad = ctx.createLinearGradient(-len * 1.15, 0, 12, 0);
      cGrad.addColorStop(0, 'rgba(255, 42, 95, 0)');
      cGrad.addColorStop(0.28, prof.color + 'cc');
      cGrad.addColorStop(0.72, prof.subColor + 'f0');
      cGrad.addColorStop(1, '#ffffff');

      ctx.beginPath();
      ctx.moveTo(-len * 1.12, 0);
      ctx.quadraticCurveTo(-len * 0.45, -midW * 1.18, 8, -headW * 0.85);
      ctx.quadraticCurveTo(22, 0, 8, headW * 0.85);
      ctx.quadraticCurveTo(-len * 0.45, midW * 1.18, -len * 1.12, 0);
      ctx.closePath();
      ctx.fillStyle = cGrad;
      ctx.fill();
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // 内側：白熱コア彗星ストリーク
      ctx.beginPath();
      ctx.moveTo(-len * 0.72, 0);
      ctx.quadraticCurveTo(-len * 0.25, -headW * 0.42, 10, 0);
      ctx.quadraticCurveTo(-len * 0.25, headW * 0.42, -len * 0.72, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 224, 0.88)';
      ctx.fill();

      // コメット尾内のハーフトーン粒＆周囲を舞う4芒星スパーク
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      for (let i = 1; i <= 5; i++) {
        const tx = -len * (i * 0.16);
        const ty = (i % 2 === 0 ? 1 : -1) * headW * (0.34 - i * 0.04);
        ctx.beginPath();
        ctx.arc(tx, ty, Math.max(2, 5 - i * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      for (let s = 0; s < 3; s++) {
        const sx = -len * (0.22 + s * 0.26);
        const sy = (s % 2 === 0 ? -1 : 1) * (headW * 0.92 + Math.sin(now * 0.02 + s * 2) * 8);
        drawComicStar4(ctx, sx, sy, 8.5 - s * 1.6, s === 1 ? '#ffffff' : '#ffe047', INK_DARK, 1.8);
      }
      ctx.restore();
    }
  }

  // 軌道中心に沿う3重残像トレイル（SP時はコミック縁リング付き、通常時は軽やかな透明残像）
  const stepSkip = hasSpTrail ? Math.max(1, Math.floor(b.trail.length / 4)) : 1;
  b.trail.forEach((tr, ti) => {
    if (hasSpTrail && ti % stepSkip !== 0 && ti !== b.trail.length - 1) return;
    const life = tr.isSp ? 280 : 190;
    const age = Math.max(0, now - tr.born) / life;
    if (age >= 1) return;
    const th = Math.max(4, 54 * (tr.scaleMult || 1.0) * (1 - age * 0.24));
    ctx.save();
    if (tr.isSp) {
      const prof = spSkillTypes[tr.spType] || spSkillTypes.power;
      const ringCol = ti % 3 === 0 ? '#00e5ff' : (ti % 3 === 1 ? '#ffe047' : prof.color);
      ctx.globalAlpha = (1 - age) * 0.48;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, th * 0.76, 0, Math.PI * 2);
      ctx.fillStyle = ringCol;
      ctx.fill();
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
    ctx.globalAlpha = (1 - age) * (tr.isSp ? 0.64 : 0.28);
    ctx.translate(tr.x, tr.y);
    ctx.rotate(tr.angle);
    ctx.drawImage(sprite, -th, -th, th * 2, th * 2);
    ctx.restore();
  });
}

// =========================================================================
// Tier S-③：SP発動 斜め帯カットイン（ギザギザ稲妻エッジ＋スクロールハーフトーン）
// =========================================================================
export function drawComicSpCutin(ctx, ci, sprite, spSkillTypes, center, arenaY, now) {
  if (!ci) return;
  const p = Math.max(0, Math.min(1, (now - ci.startAt) / ci.dur));
  const prof = ci.profile || spSkillTypes.power;
  const slideIn = p < 0.20 ? easeOutBack(p / 0.20) : 1;
  const exitSlide = p > 0.82 ? Math.pow((p - 0.82) / 0.18, 2) : 0;
  const fadeOut = 1 - exitSlide;

  ctx.save();
  // 背景暗転
  ctx.fillStyle = `rgba(14, 7, 34, ${0.74 * fadeOut})`;
  ctx.fillRect(-1200, -1200, 3400, 3400);

  ctx.translate(center, arenaY - 12);
  ctx.rotate(-0.135);
  const bandH = 266 * Math.min(1, slideIn) * (1 - exitSlide * 0.28);
  ctx.globalAlpha = fadeOut;

  // ギザギザ稲妻エッジ付き斜めスピード帯パス
  const buildJaggedBand = (yOff, h) => {
    const topY = -h / 2 + yOff;
    const botY = h / 2 + yOff;
    ctx.beginPath();
    ctx.moveTo(-1600, topY);
    for (let x = -720; x <= 720; x += 180) {
      ctx.lineTo(x - 30, topY);
      ctx.lineTo(x + 12, topY - 16);
      ctx.lineTo(x + 28, topY + 6);
    }
    ctx.lineTo(1600, topY);
    ctx.lineTo(1600, botY);
    for (let x = 720; x >= -720; x -= 180) {
      ctx.lineTo(x + 30, botY);
      ctx.lineTo(x - 12, botY + 16);
      ctx.lineTo(x - 28, botY - 6);
    }
    ctx.lineTo(-1600, botY);
    ctx.closePath();
  };

  // ドロップシャドウ
  buildJaggedBand(14, bandH + 12);
  ctx.fillStyle = '#120826';
  ctx.fill();

  // メイン2色グラデ帯（左：プレイヤー色 / 右：必殺タイプ色）
  buildJaggedBand(0, bandH);
  const grad = ctx.createLinearGradient(-520, 0, 520, 0);
  grad.addColorStop(0, ci.actorLabel === 'p1' ? '#0077ff' : '#e0115f');
  grad.addColorStop(0.42, ci.actorLabel === 'p1' ? '#00d2ff' : '#ff5e9c');
  grad.addColorStop(0.44, prof.subColor);
  grad.addColorStop(1, prof.color);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // 帯内：高速スクロールするスピード線＋G01-03調コミックハーフトーン帯
  ctx.save();
  buildJaggedBand(0, bandH - 6);
  ctx.clip();
  const shift = ((now * 1.9) % 110);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.30)';
  ctx.lineWidth = 4.5;
  for (let x = -1100 + shift; x < 1100; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x, -bandH);
    ctx.lineTo(x + 135, bandH);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(28, 16, 59, 0.16)';
  for (let x = -540 + (shift % 26); x < 540; x += 26) {
    for (const y of [-bandH * 0.38, bandH * 0.38]) {
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 帯上のアクセント4芒星スパーク
  drawComicStar4(ctx, -430, -bandH * 0.36, 16, '#ffe047', INK_DARK, 2.4);
  drawComicStar4(ctx, 430, -bandH * 0.34, 18, '#ffffff', INK_DARK, 2.4);
  drawComicStar4(ctx, 395, bandH * 0.34, 14, '#ffe047', INK_DARK, 2.2);

  // 左側：自キャラ実写ドアップ（スライドイン＆抜け）
  if (sprite) {
    ctx.save();
    const charX = -245 - (1 - slideIn) * 260 - exitSlide * 220;
    ctx.translate(charX, 6);
    ctx.rotate(0.135);
    ctx.shadowColor = '#120826';
    ctx.shadowOffsetX = 10;
    ctx.shadowOffsetY = 10;
    ctx.shadowBlur = 0;
    ctx.drawImage(sprite, -126, -126, 252, 252);
    ctx.restore();
  }

  // 右側：SP SMASH!! ＋ 必殺技名
  const textX = 155 + (1 - slideIn) * 260 + exitSlide * 220;
  ctx.save();
  ctx.translate(textX, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#120826';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(-122, -84, 244, 44, 10);
  ctx.fill();
  ctx.stroke();
  ctx.font = '400 26px "Luckiest Guy", sans-serif';
  ctx.fillStyle = '#ffe047';
  ctx.fillText('SP SMASH!!', 0, -61);

  ctx.font = '400 50px "Dela Gothic One", "RocknRoll One", sans-serif';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#120826';
  ctx.lineWidth = 13;
  ctx.strokeText(prof.name, 0, 22, 540);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(prof.name, 0, 22, 540);
  ctx.restore();

  ctx.restore();
}

// =========================================================================
// Tier S-④：WEIGHT 金剛アーマー（見下ろし版 透過エメラルド×金ハニカム輪＋4結晶菱形）
// =========================================================================
export function drawComicWeightHexArmor(ctx, x, y, drawHalf, hitRippleAt, now) {
  const pulse = 1 + 0.03 * Math.sin(now * 0.012);
  const r = Math.max(24, drawHalf * 1.15 * pulse);

  ctx.save();
  ctx.translate(x, y);

  // 1) 薄透過エメラルド×金の六角ハニカム球面（キャラがクッキリ見える軽やか透過！）
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.clip();

  const dg = ctx.createRadialGradient(-r * 0.22, -r * 0.22, r * 0.12, 0, 0, r);
  dg.addColorStop(0, 'rgba(255, 250, 200, 0.04)');
  dg.addColorStop(0.58, 'rgba(74, 222, 128, 0.14)');
  dg.addColorStop(0.86, 'rgba(250, 204, 21, 0.30)');
  dg.addColorStop(1, 'rgba(255, 240, 120, 0.52)');
  ctx.fillStyle = dg;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  // 回転する六角ハニカム格子
  ctx.save();
  ctx.rotate(now * 0.0007);
  const hexR = Math.max(12, r * 0.27);
  const hexW = hexR * 1.5;
  const hexH = hexR * Math.sqrt(3);
  ctx.lineWidth = 1.6;
  for (let col = -4; col <= 4; col++) {
    for (let row = -4; row <= 4; row++) {
      const hx = col * hexW;
      const hy = row * hexH + (col % 2 !== 0 ? hexH * 0.5 : 0);
      const distRatio = Math.hypot(hx, hy) / r;
      if (distRatio > 1.15) continue;
      ctx.beginPath();
      for (let v = 0; v < 6; v++) {
        const va = (v * Math.PI) / 3;
        const vx = hx + Math.cos(va) * (hexR - 1.2);
        const vy = hy + Math.sin(va) * (hexR - 1.2);
        if (v === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.strokeStyle = distRatio > 0.62
        ? 'rgba(255, 234, 112, 0.68)'
        : 'rgba(74, 222, 128, 0.42)';
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.restore();

  // 2) 外周：濃暗縁＋エメラルド→ゴールドグラデリム＋白光沢アーク
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 6.0;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  const rimGrad = ctx.createLinearGradient(-r, -r, r, r);
  rimGrad.addColorStop(0, '#fff9c4');
  rimGrad.addColorStop(0.5, '#4ade80');
  rimGrad.addColorStop(1, '#facc15');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, r - 5, -Math.PI * 0.82, -Math.PI * 0.44);
  ctx.stroke();

  // 3) 周囲を優雅に周回する4個の結晶菱形
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + now * 0.0020 + 0.4;
    const cr = r + 9 + Math.sin(now * 0.006 + i * 2) * 3;
    const cx = Math.cos(a) * cr;
    const cy = Math.sin(a) * cr;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a + Math.PI / 4);
    ctx.fillStyle = i % 2 === 0 ? '#4ade80' : '#ffe047';
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(5.5, 0); ctx.lineTo(0, 8.5); ctx.lineTo(-5.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 4) 被弾時リアクション：カキン！と広がる黄金リップル波紋
  const ripAge = hitRippleAt ? (now - hitRippleAt) : 9999;
  if (ripAge >= 0 && ripAge < 340) {
    const rp = ripAge / 340;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - rp);
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 5 * (1 - rp * 0.6);
    ctx.beginPath();
    ctx.arc(0, 0, r + rp * 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

// =========================================================================
// Tier S-⑤：フィニッシュズーム集中線＆G01-03調爆裂コア（フリーズ微振動→弾け飛び）
// =========================================================================
export function drawComicFinishZoomLines(ctx, fz, center, arenaY, now) {
  if (!fz) return false;
  const elapsed = now - fz.startAt;
  if (elapsed < 0 || elapsed > fz.dur) return elapsed > fz.dur;

  const inMs = fz.zoomInMs || 110;
  const freezeMs = fz.freezeMs || 700;
  const relMs = fz.releaseMs || 370;
  const freezeEnd = inMs + freezeMs;

  let intensity = 1.0;
  if (elapsed < inMs) intensity = Math.min(1, elapsed / inMs);
  else if (elapsed > freezeEnd) {
    const rp = Math.min(1, (elapsed - freezeEnd) / relMs);
    intensity = Math.max(0, 1 - rp * rp);
  }
  const p = elapsed / fz.dur;
  const accentCol = fz.accentCol || '#ff2442';
  const impactAng = fz.impactAng || 0;
  const inFreeze = elapsed >= inMs && elapsed <= freezeEnd;
  const jitter = inFreeze ? Math.sin(now * 0.09) * 4 : 0;

  ctx.save();

  // ① 瞬間の白→真紅コミックフラッシュ
  if (elapsed < 145) {
    const fp = 1 - elapsed / 145;
    ctx.fillStyle = fp > 0.55
      ? `rgba(255, 255, 255, ${fp * 0.78})`
      : `rgba(255, 36, 66, ${fp * 0.54})`;
    ctx.fillRect(-1600, -1600, 4200, 4200);
  }

  // ② 深紅〜濃紺ドラマチックビネット
  const vig = ctx.createRadialGradient(center, arenaY, 170, center, arenaY, 760);
  vig.addColorStop(0, 'rgba(255, 24, 60, 0)');
  vig.addColorStop(0.56, `rgba(255, 42, 68, ${0.26 * intensity})`);
  vig.addColorStop(1, `rgba(18, 6, 36, ${0.78 * intensity})`);
  ctx.fillStyle = vig;
  ctx.fillRect(-1600, -1600, 4200, 4200);

  // ③ 先細り楔型のコミック集中線（深紅→オレンジ→黄金グラデ＋黒アクセント）
  ctx.save();
  ctx.translate(center + jitter * 0.4, arenaY - jitter * 0.3);
  const pulse = Math.sin(now * 0.05) * 18;
  const rayCount = 44;
  for (let i = 0; i < rayCount; i++) {
    const a = (i * Math.PI * 2) / rayCount + p * 0.14;
    const rIn = 205 + (i % 4) * 32 + pulse * ((i % 2 === 0) ? 1 : -1);
    const rOut = 860;
    const halfAng = (i % 4 === 0 ? 0.030 : (i % 2 === 0 ? 0.018 : 0.010));
    ctx.save();
    ctx.globalAlpha = (i % 3 === 0 ? 0.88 : 0.74) * intensity;
    ctx.fillStyle = i % 4 === 0 ? '#ffe047' : (i % 3 === 0 ? '#ffffff' : (i % 2 === 0 ? '#ff6a00' : accentCol));
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    ctx.lineTo(Math.cos(a - halfAng) * rOut, Math.sin(a - halfAng) * rOut);
    ctx.lineTo(Math.cos(a + halfAng) * rOut, Math.sin(a + halfAng) * rOut);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ④ 激突方向へ走る鋭利な白熱クロススラッシュ＋周囲の4芒星スパーク（キャラ視界を塞がない外周リング配置）
  const releasePush = elapsed > freezeEnd ? ((elapsed - freezeEnd) / relMs) * 140 : 0;
  for (let s = 0; s < 8; s++) {
    const sa = (s * Math.PI * 2) / 8 + 0.25 + p * 0.3;
    const sr = 248 + (s % 2) * 58 + releasePush + jitter;
    ctx.save();
    ctx.globalAlpha = 0.92 * intensity;
    drawComicStar4(ctx, Math.cos(sa) * sr, Math.sin(sa) * sr, s % 2 === 0 ? 18 : 13, s % 2 === 0 ? '#ffe047' : '#ffffff', INK_WARM, 2.6);
    ctx.restore();
  }

  // ⑤ 外へ広がる細縁付き2重コミック衝撃輪
  for (let ringIdx = 0; ringIdx < 2; ringIdx++) {
    const rp = Math.min(1, Math.max(0, (elapsed - ringIdx * 140) / 620));
    if (rp > 0 && rp < 1) {
      const rr = 140 + easeOutCubic(rp) * 440;
      ctx.save();
      ctx.globalAlpha = (1 - rp) * 0.82 * intensity;
      ctx.strokeStyle = INK_DARK;
      ctx.lineWidth = (13 - ringIdx * 3) * (1 - rp * 0.45);
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = ringIdx === 0 ? '#ffe047' : '#ffffff';
      ctx.lineWidth = (8 - ringIdx * 2) * (1 - rp * 0.45);
      ctx.beginPath();
      ctx.arc(0, 0, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ⑥ 激突軸に沿うキレのある稲妻フラッシュライン
  ctx.save();
  ctx.rotate(impactAng);
  ctx.globalAlpha = 0.85 * intensity;
  drawTaperedStreak(ctx, -420, 0, -210, 0, 9, '#ffe047', INK_WARM, 2.2);
  drawTaperedStreak(ctx, 420, 0, 210, 0, 9, '#ffffff', INK_WARM, 2.2);
  ctx.restore();

  ctx.restore();
  ctx.restore();
  return false;
}

// =========================================================================
// Tier A-⑥：ショックリング＆星スパーク（コミック質感統一・細縁先細り2重弧＋3種ミックス粒子）
// =========================================================================
export function drawComicShockRing(ctx, sr, now) {
  const dur = sr.dur || 300;
  const elapsed = now - sr.born;
  if (elapsed < 0 || elapsed >= dur) return;
  const p = elapsed / dur;
  const eased = easeOutCubic(p);
  const curR = Math.max(6, 16 + ((sr.maxR || 80) - 16) * eased);
  const alpha = Math.max(0, 1 - Math.pow(p, 1.35));
  const mainCol = sr.color || '#ffe047';
  const subCol = mainCol === '#ffe047' ? '#ff9f1c' : '#ffffff';
  const baseRot = (sr.rot || 0) + p * 0.85;

  ctx.save();
  ctx.translate(sr.x, sr.y);
  ctx.globalAlpha = alpha;

  // 2本の対向する先細りコミック衝撃弧（濃紺細縁＋鮮烈グラデ塗り！）
  const drawCrescentArc = (startA, sweepA, radius, thick, fillC) => {
    const midA = startA + sweepA * 0.5;
    const endA = startA + sweepA;
    const rOut = radius + thick * 0.5;
    const rIn = Math.max(2, radius - thick * 0.5);
    ctx.beginPath();
    ctx.moveTo(Math.cos(startA) * radius, Math.sin(startA) * radius);
    ctx.quadraticCurveTo(Math.cos(midA) * (rOut + thick * 0.25), Math.sin(midA) * (rOut + thick * 0.25), Math.cos(endA) * radius, Math.sin(endA) * radius);
    ctx.quadraticCurveTo(Math.cos(midA) * (rIn - thick * 0.1), Math.sin(midA) * (rIn - thick * 0.1), Math.cos(startA) * radius, Math.sin(startA) * radius);
    ctx.closePath();
    ctx.fillStyle = fillC;
    ctx.fill();
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = Math.max(1.2, 2.2 * (1 - p * 0.4));
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  const thick = Math.max(3, 10.5 * (1 - p * 0.65));
  drawCrescentArc(baseRot, 2.25, curR, thick, mainCol);
  drawCrescentArc(baseRot + Math.PI, 2.25, curR, thick, subCol === '#ffffff' ? mainCol : subCol);

  // 内側に逆回転する細い白ハイライト弧
  if (curR > 22) {
    drawCrescentArc(-baseRot * 1.1 + 0.6, 1.55, curR * 0.72, Math.max(2, thick * 0.55), '#ffffff');
    drawCrescentArc(-baseRot * 1.1 + Math.PI + 0.6, 1.55, curR * 0.72, Math.max(2, thick * 0.55), '#ffffff');
  }

  // 外周に弾けるミニ4芒星（2個）
  if (p < 0.78) {
    const starSz = Math.max(3.5, 7.5 * (1 - p));
    drawComicStar4(ctx, Math.cos(baseRot + 1.1) * (curR + 7), Math.sin(baseRot + 1.1) * (curR + 7), starSz, '#ffe047', INK_DARK, 1.4);
    drawComicStar4(ctx, Math.cos(baseRot + Math.PI + 1.1) * (curR + 7), Math.sin(baseRot + Math.PI + 1.1) * (curR + 7), starSz * 0.85, '#ffffff', INK_DARK, 1.4);
  }

  ctx.restore();
}

// 3種ミックス粒子（4芒星・涙型スピード粒・角張り石ポリゴン／小ドット）
export function drawComicParticle(ctx, pt, now) {
  const dur = pt.dur || 460;
  const age = Math.max(0, now - pt.born);
  if (age >= dur) return;
  const p = age / dur;
  const alpha = Math.max(0, 1 - Math.pow(p, 1.45));

  // 初速強・急減速でキレよく散る！
  pt.x += pt.vx;
  pt.y += pt.vy;
  const damp = pt.kind === 'stone' ? 0.91 : 0.93;
  pt.vx *= damp;
  pt.vy *= damp;

  ctx.save();
  ctx.globalAlpha = alpha;

  if (pt.kind === 'stone') {
    // Tier B-⑬：ゴツゴツ石床の角張り小石ポリゴン＆柔らかな砂煙パフ
    if (pt.isPuff) {
      const pr = (pt.size || 8) * (0.7 + p * 0.9);
      const pg = ctx.createRadialGradient(pt.x, pt.y, 1, pt.x, pt.y, pr);
      pg.addColorStop(0, 'rgba(218, 208, 192, 0.72)');
      pg.addColorStop(1, 'rgba(155, 144, 128, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pr, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const sz = (pt.size || 5) * (1 - p * 0.3);
      ctx.translate(pt.x, pt.y);
      ctx.rotate((pt.rot || 0) + p * 4.5);
      ctx.fillStyle = pt.color || '#a89f91';
      ctx.strokeStyle = '#3b332b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-sz, -sz * 0.35);
      ctx.lineTo(-sz * 0.2, -sz);
      ctx.lineTo(sz, -sz * 0.25);
      ctx.lineTo(sz * 0.5, sz * 0.85);
      ctx.lineTo(-sz * 0.75, sz * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else if (pt.kind === 'star') {
    const r = (pt.size || 8) * (1 - p * 0.45);
    drawComicStar4(ctx, pt.x, pt.y, r, pt.color || '#ffe047', INK_DARK, 1.5);
  } else if (pt.kind === 'streak') {
    const spd = Math.hypot(pt.vx, pt.vy);
    const tailMult = Math.max(2.2, Math.min(4.8, spd * 0.85));
    drawTaperedStreak(
      ctx,
      pt.x - pt.vx * tailMult,
      pt.y - pt.vy * tailMult,
      pt.x + pt.vx * 0.8,
      pt.y + pt.vy * 0.8,
      Math.max(1.8, (pt.size || 3.4) * (1 - p * 0.5)),
      pt.color || '#ffe047',
      INK_DARK,
      1.2
    );
  } else {
    const r = Math.max(2, (pt.size || 4.8) * (1 - p * 0.45));
    ctx.fillStyle = pt.color || '#ffe047';
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// =========================================================================
// Tier A-⑦：SPEED 照準ロック＆反射閃光（細縁4隅ブラケット＋V字リコシェ星）
// =========================================================================
export function drawComicSpeedLock(ctx, target, startedAt, now) {
  if (!target) return;
  const elapsed = Math.max(0, now - (startedAt || now));
  const lockP = Math.min(1, elapsed / 180);
  const half = 68 - easeOutBack(lockP) * 14 + Math.sin(now * 0.024) * 3;
  const arm = 22;
  const thick = 6.5;

  ctx.save();
  ctx.translate(target.position.x, target.position.y);

  // 4隅のコミック細縁シャープブラケット（左列シアン／右列マゼンタ）
  const corners = [
    [-1, -1, '#00d2ff', '#7ce8ff'],
    [1, -1, '#ff47b8', '#ff9ee0'],
    [-1, 1, '#00b4ff', '#7ce8ff'],
    [1, 1, '#e0115f', '#ff80c4']
  ];
  for (const [sx, sy, c1, c2] of corners) {
    ctx.save();
    ctx.scale(sx, sy);
    const g = ctx.createLinearGradient(half - arm, half - arm, half, half);
    g.addColorStop(0, c2);
    g.addColorStop(1, c1);
    ctx.beginPath();
    ctx.moveTo(half - arm, half - thick);
    ctx.lineTo(half - thick, half - thick);
    ctx.lineTo(half - thick, half - arm);
    ctx.lineTo(half, half - arm);
    ctx.lineTo(half, half);
    ctx.lineTo(half - arm, half);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // 4辺のシャープ十字ティック
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 3.0;
  ctx.lineCap = 'round';
  const tickIn = half - 6;
  const tickOut = half + 8;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * tickIn, Math.sin(a) * tickIn);
    ctx.lineTo(Math.cos(a) * tickOut, Math.sin(a) * tickOut);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawComicRicochetFlash(ctx, rf, now) {
  const dur = rf.dur || 280;
  const elapsed = now - rf.born;
  if (elapsed < 0 || elapsed >= dur) return;
  const p = elapsed / dur;
  const alpha = Math.max(0, 1 - Math.pow(p, 1.4));
  const scale = 0.55 + easeOutCubic(p) * 0.65;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(rf.x, rf.y);
  ctx.rotate(rf.angle || 0);
  ctx.scale(scale, scale);

  // 鋭いV字リコシェ閃光線（濃暗縁＋黄金→白）
  drawTaperedStreak(ctx, 0, 0, -54, -42, 5.5, rf.color || '#00e5ff', INK_DARK, 1.8);
  drawTaperedStreak(ctx, 0, 0, -54, 42, 5.5, '#ffe047', INK_DARK, 1.8);
  drawComicStar4(ctx, 0, 0, 18 * (1 - p * 0.3), '#ffffff', INK_WARM, 2.2);
  ctx.restore();
}

// =========================================================================
// Tier A-⑧：ROLL 渦巻き回転軌跡（細縁付き紫→シアン→白の先細りスリップストリーム帯）
// =========================================================================
export function drawComicRollVortex(ctx, sw, now) {
  if (!sw) return;
  const p = Math.max(0, Math.min(1, (now - sw.startAt) / Math.max(1, sw.dur)));
  const baseR = (sw.orbitRadius || 72) + 14;
  const spinRot = now * 0.022;

  ctx.save();
  ctx.translate(sw.cx, sw.cy);

  // 3本の先細りコミック渦巻きリボン（紫→シアン→白）
  const ribbonColors = ['#a855f7', '#38bdf8', '#c084fc'];
  for (let i = 0; i < 3; i++) {
    const startA = spinRot + (i * Math.PI * 2) / 3;
    const sweep = 2.35 + p * 0.55;
    const rStart = baseR * (0.62 + i * 0.14);
    const rEnd = baseR * (1.06 + i * 0.10);
    const segs = 14;
    const outerPts = [];
    const innerPts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const a = startA + t * sweep;
      const r = rStart + (rEnd - rStart) * t;
      const w = Math.sin(t * Math.PI) * (11 + p * 4);
      outerPts.push([Math.cos(a) * (r + w * 0.5), Math.sin(a) * (r + w * 0.5)]);
      innerPts.push([Math.cos(a) * (r - w * 0.5), Math.sin(a) * (r - w * 0.5)]);
    }
    ctx.beginPath();
    ctx.moveTo(outerPts[0][0], outerPts[0][1]);
    for (let s = 1; s <= segs; s++) ctx.lineTo(outerPts[s][0], outerPts[s][1]);
    for (let s = segs; s >= 0; s--) ctx.lineTo(innerPts[s][0], innerPts[s][1]);
    ctx.closePath();
    const g = ctx.createLinearGradient(outerPts[0][0], outerPts[0][1], outerPts[segs][0], outerPts[segs][1]);
    g.addColorStop(0, ribbonColors[i]);
    g.addColorStop(0.65, '#38bdf8');
    g.addColorStop(1, '#ffffff');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // ターゲット方向（穴／壁）へのスタイリッシュな細縁ロックオン赤矢印
  const arrowLen = 195 + p * 55;
  const ax = Math.cos(sw.targetAngle) * arrowLen;
  const ay = Math.sin(sw.targetAngle) * arrowLen;
  drawTaperedStreak(
    ctx,
    Math.cos(sw.targetAngle) * 58,
    Math.sin(sw.targetAngle) * 58,
    ax - Math.cos(sw.targetAngle) * 14,
    ay - Math.sin(sw.targetAngle) * 14,
    6.5,
    '#ff477e',
    INK_DARK,
    2.2
  );
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(sw.targetAngle);
  ctx.fillStyle = '#ffe047';
  ctx.strokeStyle = INK_DARK;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.lineTo(-14, -16);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-14, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

// =========================================================================
// Tier A-⑨：加速スピードバースト（細縁付き針状ストリーク＋3連シェブロン >>>）
// =========================================================================
export function drawComicSpeedBurst(ctx, sb, now) {
  const dur = sb.dur || 320;
  const elapsed = now - sb.born;
  if (elapsed < 0 || elapsed >= dur) return;
  const p = elapsed / dur;
  const alpha = Math.max(0, 1 - Math.pow(p, 1.4));
  const scale = sb.scale || 1.0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(sb.x, sb.y);
  ctx.rotate(sb.angle || 0);
  ctx.scale(scale, scale);

  const shift = -18 + easeOutCubic(p) * 76;
  const c1 = sb.color || '#00d2ff';
  const c2 = sb.subColor || '#ffe047';

  // 先細り針状スピードストリーク（3本）
  drawTaperedStreak(ctx, shift - 48, -24, shift + 22, -24, 3.6, c1, INK_DARK, 1.5);
  drawTaperedStreak(ctx, shift - 56, 0, shift + 34, 0, 5.2, c2, INK_DARK, 1.7);
  drawTaperedStreak(ctx, shift - 48, 24, shift + 22, 24, 3.6, c1, INK_DARK, 1.5);

  // 時間差で駆け抜けるコミック細縁シェブロン（>>>）
  const chevCount = sb.mini ? 2 : 3;
  for (let i = 0; i < chevCount; i++) {
    const cx = shift + 22 + i * 20;
    const ch = (sb.mini ? 14 : 20) - i * 1.5;
    const cw = sb.mini ? 10 : 13;
    ctx.beginPath();
    ctx.moveTo(cx - cw, -ch);
    ctx.lineTo(cx, -ch);
    ctx.lineTo(cx + cw, 0);
    ctx.lineTo(cx, ch);
    ctx.lineTo(cx - cw, ch);
    ctx.lineTo(cx, 0);
    ctx.closePath();
    ctx.fillStyle = i === chevCount - 1 ? c2 : (i === 0 ? c1 : '#7ce8ff');
    ctx.fill();
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.0;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  ctx.restore();
}

// =========================================================================
// Tier A-⑩：奇跡の生還ビーム（柔らかな黄金光柱＋細縁2重波紋リング＋舞い上がる4芒星）
// =========================================================================
export function drawComicMiracleBeam(ctx, mb, now) {
  const dur = mb.dur || 680;
  const elapsed = now - mb.born;
  if (elapsed < 0 || elapsed >= dur) return;
  const p = elapsed / dur;
  const alpha = p < 0.18 ? p / 0.18 : Math.max(0, (1 - p) / 0.82);
  const colW = 74 * (1 - p * 0.32);

  ctx.save();
  ctx.translate(mb.x, mb.y);

  // 足元の2重細縁波紋リング
  for (let r = 0; r < 2; r++) {
    const rp = Math.min(1, Math.max(0, (p - r * 0.14) / 0.86));
    if (rp > 0) {
      const rx = 28 + easeOutCubic(rp) * 56;
      const ry = rx * 0.42;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - rp) * 0.88);
      ctx.strokeStyle = INK_WARM;
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.ellipse(0, 12, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = r === 0 ? '#ffe047' : '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 12, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 下から立ち昇る柔らかな黄金光柱（プレイ視界を塞がない透過）
  ctx.save();
  ctx.globalAlpha = alpha * 0.62;
  const grad = ctx.createLinearGradient(0, 20, 0, -230);
  grad.addColorStop(0, 'rgba(255, 232, 96, 0.92)');
  grad.addColorStop(0.45, 'rgba(255, 245, 160, 0.55)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-colW * 0.55, 14);
  ctx.lineTo(-colW * 0.38, -230);
  ctx.lineTo(colW * 0.38, -230);
  ctx.lineTo(colW * 0.55, 14);
  ctx.closePath();
  ctx.fill();

  // 内側の白光筋
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.fillRect(-colW * 0.12, -190, colW * 0.24, 204);
  ctx.restore();

  // くるくる舞い上がる4芒星キラキラ（5個）
  ctx.save();
  ctx.globalAlpha = alpha;
  for (let i = 0; i < 5; i++) {
    const sy = 6 - p * (110 + i * 24) - i * 18;
    const sx = Math.sin(p * 7 + i * 1.9) * (24 + i * 5);
    drawComicStar4(ctx, sx, sy, (8.5 - i * 0.8) * (1 - p * 0.3), i % 2 === 0 ? '#ffe047' : '#ffffff', INK_WARM, 1.5);
  }
  ctx.restore();

  ctx.restore();
}

// =========================================================================
// Tier A-⑪：サドンデス危険リング（コミック質感統一・境界集中オーラ＋回転警告シェブロン）
// =========================================================================
export function drawComicSuddenDeathRing(ctx, center, arenaY, safeR, stageSize, now) {
  const pulse = 0.78 + 0.22 * Math.sin(now * 0.008);
  const bandW = 24;
  const rInner = Math.max(100, safeR);
  const rOuter = rInner + bandW;

  ctx.save();
  // 外側をうっすら暗赤にしてリング内の明るさを完全維持！
  ctx.beginPath();
  ctx.rect(0, 0, stageSize, stageSize);
  ctx.arc(center, arenaY, rOuter, 0, Math.PI * 2, true);
  ctx.fillStyle = `rgba(215, 20, 54, ${0.18 + 0.07 * pulse})`;
  ctx.fill();

  // 境界縁のコミック危険オーラ帯（深紅→鮮烈オレンジグラデ＋濃暗縁）
  ctx.beginPath();
  ctx.arc(center, arenaY, rOuter, 0, Math.PI * 2, false);
  ctx.arc(center, arenaY, rInner, 0, Math.PI * 2, true);
  ctx.closePath();
  const rg = ctx.createRadialGradient(center, arenaY, rInner, center, arenaY, rOuter);
  rg.addColorStop(0, 'rgba(255, 36, 66, 0.90)');
  rg.addColorStop(0.55, 'rgba(255, 110, 24, 0.82)');
  rg.addColorStop(1, 'rgba(255, 36, 66, 0.72)');
  ctx.fillStyle = rg;
  ctx.fill();

  ctx.strokeStyle = INK_WARM;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(center, arenaY, rInner, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(center, arenaY, rOuter, 0, Math.PI * 2);
  ctx.stroke();

  // 帯上を一定速で回転する黄色コミック警告シェブロン矢印（24個）
  const chevCount = 24;
  const spin = now * 0.00055;
  const rMid = rInner + bandW * 0.5;
  for (let i = 0; i < chevCount; i++) {
    const a = (i * Math.PI * 2) / chevCount + spin;
    ctx.save();
    ctx.translate(center + Math.cos(a) * rMid, arenaY + Math.sin(a) * rMid);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillStyle = '#ffe047';
    ctx.strokeStyle = INK_WARM;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-6, -6);
    ctx.lineTo(1, -6);
    ctx.lineTo(7, 0);
    ctx.lineTo(1, 6);
    ctx.lineTo(-6, 6);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 境界周囲に時々パチッと走る小さなコミック電撃ティック（6箇所）
  for (let k = 0; k < 6; k++) {
    const ka = (k * Math.PI * 2) / 6 - spin * 1.6;
    const flick = Math.sin(now * 0.022 + k * 2.1);
    if (flick < 0.25) continue;
    ctx.save();
    ctx.translate(center + Math.cos(ka) * (rOuter + 5), arenaY + Math.sin(ka) * (rOuter + 5));
    ctx.rotate(ka);
    ctx.strokeStyle = INK_WARM;
    ctx.lineWidth = 4.0;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(9, -2); ctx.lineTo(4, 4); ctx.lineTo(12, 9);
    ctx.stroke();
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

// =========================================================================
// Tier B-⑫：煙パフ（自然な膨張・進行方向ドリフト・回転フェード＋分身薄紫＆小星）
// =========================================================================
export function drawComicSmokePuff(ctx, sp, smokeSheetImg, now) {
  const dur = sp.dur || 380;
  const elapsed = now - sp.born;
  if (elapsed < 0 || elapsed >= dur) return;
  const p = Math.max(0, Math.min(0.999, elapsed / dur));
  const frameIdx = Math.min(7, Math.floor(p * 8));
  const scale = 0.65 + easeOutCubic(p) * 0.55;
  const sz = Math.max(10, (sp.size || 110) * scale);
  const alpha = p < 0.15 ? (p / 0.15) : Math.max(0, 1 - Math.pow((p - 0.15) / 0.85, 1.4));
  const ox = (sp.vx || 0) * p * 26;
  const oy = (sp.vy || 0) * p * 26;

  ctx.save();
  ctx.globalAlpha = alpha * 0.92;
  ctx.translate(sp.x + ox, sp.y + oy);
  ctx.rotate((sp.rot || 0) + p * 0.45);
  if (smokeSheetImg && smokeSheetImg.complete && smokeSheetImg.naturalWidth >= 2048) {
    ctx.drawImage(smokeSheetImg, frameIdx * 256, 0, 256, 256, -sz / 2, -sz / 2, sz, sz);
  } else {
    ctx.fillStyle = sp.tint || 'rgba(255, 255, 255, 0.78)';
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(0, 0, sz * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (sp.isClone && p < 0.75) {
    drawComicStar4(ctx, sz * 0.32, -sz * 0.24, 7 * (1 - p), '#e9d5ff', INK_DARK, 1.4);
    drawComicStar4(ctx, -sz * 0.28, sz * 0.26, 6 * (1 - p), '#ffe047', INK_DARK, 1.3);
  }
  ctx.restore();
}

// =========================================================================
// 追加E：SP待機中／ターボ待機中のスタイリッシュ足元オーラ（単色丸輪1本を卒業！）
// =========================================================================
export function drawComicStatusAura(ctx, x, y, drawHalf, mode, now) {
  // mode: 'sp_armed' | 'sp_full' | 'turbo'
  const pulse = 1 + 0.06 * Math.sin(now * 0.014);
  const r = Math.max(16, drawHalf * 0.98 * pulse);
  const rot = now * (mode === 'turbo' ? 0.0045 : (mode === 'sp_armed' ? 0.0038 : 0.0022));

  ctx.save();
  ctx.translate(x, y);

  // 柔らかい背景グラデ輪（主張しすぎない透過度）
  const g = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.12);
  if (mode === 'sp_armed') {
    g.addColorStop(0, 'rgba(255, 240, 120, 0.38)');
    g.addColorStop(0.7, 'rgba(255, 72, 24, 0.24)');
    g.addColorStop(1, 'rgba(255, 36, 66, 0)');
  } else if (mode === 'sp_full') {
    g.addColorStop(0, 'rgba(255, 248, 160, 0.34)');
    g.addColorStop(0.72, 'rgba(255, 200, 0, 0.20)');
    g.addColorStop(1, 'rgba(255, 200, 0, 0)');
  } else {
    g.addColorStop(0, 'rgba(124, 232, 255, 0.26)');
    g.addColorStop(0.72, 'rgba(0, 180, 255, 0.16)');
    g.addColorStop(1, 'rgba(0, 180, 255, 0)');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.12, 0, Math.PI * 2);
  ctx.fill();

  // 回転する細縁付きスピード弧（2〜3本）
  const mainCol = mode === 'sp_armed' ? '#ff2a5f' : (mode === 'sp_full' ? '#ffe047' : '#00d2ff');
  const subCol = mode === 'sp_armed' ? '#ffe047' : '#ffffff';
  const arcCnt = mode === 'turbo' ? 3 : 2;
  for (let i = 0; i < arcCnt; i++) {
    const a0 = rot + (i * Math.PI * 2) / arcCnt;
    const sweep = mode === 'turbo' ? 1.15 : 1.95;
    ctx.strokeStyle = INK_DARK;
    ctx.lineWidth = 6.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a0 + sweep);
    ctx.stroke();
    ctx.strokeStyle = i % 2 === 0 ? mainCol : subCol;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a0 + sweep);
    ctx.stroke();
  }

  // 軽やかに周回するミニ4芒星（2個）
  for (let s = 0; s < 2; s++) {
    const sa = -rot * 1.2 + s * Math.PI + 0.5;
    drawComicStar4(ctx, Math.cos(sa) * (r + 5), Math.sin(sa) * (r + 5), mode === 'sp_armed' ? 7.5 : 6.0, subCol, INK_DARK, 1.4);
  }

  ctx.restore();
}
