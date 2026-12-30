import { DEFAULT_PUBLIC_URL } from './share_qr.js';
import { isEn, t, translateDynamicText } from './i18n.js';
import { getFighterDrawable } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawStarPolygon(ctx, cx, cy, outerR, innerR, points = 5, fill = '#ffe047', stroke = '#1c103b') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 4;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCrown(ctx, cx, cy, scale = 1.0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffd700';
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-44, 24);
  ctx.lineTo(-54, -22);
  ctx.lineTo(-22, 2);
  ctx.lineTo(0, -34);
  ctx.lineTo(22, 2);
  ctx.lineTo(54, -22);
  ctx.lineTo(44, 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ff2442';
  ctx.beginPath(); ctx.arc(0, 4, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#00b4ff';
  ctx.beginPath(); ctx.arc(-27, 8, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(27, 8, 5.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export async function generateAndDownloadResultCard(summary) {
  const W = 1200;
  const H = 675;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const [bgImg, logoImg] = await Promise.all([
    loadImage('/assets/ui/bg_studio_pop.jpg'),
    loadImage('/assets/ui/logo_title.png')
  ]);

  // 1. Pop Variety Studio Background + Radial Sunburst Rays
  if (bgImg) {
    const sc = Math.max(W / bgImg.width, H / bgImg.height);
    const dw = bgImg.width * sc;
    const dh = bgImg.height * sc;
    ctx.drawImage(bgImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = '#7ad8ff';
    ctx.fillRect(0, 0, W, H);
  }

  ctx.save();
  ctx.translate(W / 2, H / 2);
  for (let i = 0; i < 24; i++) {
    if (i % 2 === 0) continue;
    const a0 = (i * Math.PI * 2) / 24;
    const a1 = ((i + 1) * Math.PI * 2) / 24;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 900, a0, a1);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 250, 215, 0.24)';
    ctx.fill();
  }
  ctx.restore();

  // 【A1】コミック網点（Ben-Day Halftone）四隅アクセント＋SSRホログラム虹色箔押しフレーム！
  ctx.save();
  ctx.fillStyle = 'rgba(28, 16, 59, 0.09)';
  for (let gy = 26; gy < H - 26; gy += 18) {
    for (let gx = 26; gx < W - 26; gx += 18) {
      const edgeDist = Math.min(gx, W - gx, gy, H - gy);
      if (edgeDist < 120) {
        const dotR = Math.max(1.2, (1 - edgeDist / 120) * 4.4);
        ctx.beginPath();
        ctx.arc(gx, gy, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // 斜めプリズムホログラム光沢バンド（トレーディングカードSSRキラ加工風！）
  const holoSheen = ctx.createLinearGradient(0, 0, W, H);
  holoSheen.addColorStop(0.00, 'rgba(255, 84, 158, 0.10)');
  holoSheen.addColorStop(0.22, 'rgba(255, 224, 71, 0.16)');
  holoSheen.addColorStop(0.45, 'rgba(72, 239, 255, 0.15)');
  holoSheen.addColorStop(0.68, 'rgba(167, 139, 250, 0.14)');
  holoSheen.addColorStop(0.88, 'rgba(255, 240, 120, 0.16)');
  holoSheen.addColorStop(1.00, 'rgba(255, 71, 126, 0.10)');
  ctx.fillStyle = holoSheen;
  ctx.fillRect(24, 24, W - 48, H - 48);
  ctx.restore();

  // Outer SSR Hologram Foil Frame
  const foilFrame = ctx.createLinearGradient(0, 0, W, H);
  foilFrame.addColorStop(0.0, '#ffe047');
  foilFrame.addColorStop(0.25, '#ff64a8');
  foilFrame.addColorStop(0.50, '#4be8ff');
  foilFrame.addColorStop(0.75, '#b68cff');
  foilFrame.addColorStop(1.0, '#ffe047');
  ctx.strokeStyle = foilFrame;
  ctx.lineWidth = 16;
  ctx.beginPath(); ctx.roundRect(16, 16, W - 32, H - 32, 34); ctx.stroke();
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.roundRect(22, 22, W - 44, H - 44, 28); ctx.stroke();

  // Determine Winner & Loser (明示的な p1Won が渡されていれば最優先で反映！GAME 04ハート差・GP総合優勝の逆転防止)
  const p1Won = typeof summary.p1Won === 'boolean'
    ? summary.p1Won
    : (summary.p1Wins || 0) >= (summary.p2Wins || 0);
  const winName = p1Won ? summary.p1Name : summary.p2Name;
  const loseName = p1Won ? summary.p2Name : summary.p1Name;
  const winScore = p1Won ? summary.p1Wins : summary.p2Wins;
  const loseScore = p1Won ? summary.p2Wins : summary.p1Wins;
  const winFighter = p1Won ? summary.p1Fighter : summary.p2Fighter;
  const loseFighter = p1Won ? summary.p2Fighter : summary.p1Fighter;
  const winAvatar = resolvePlayerAvatar(p1Won ? summary.p1AvatarImg : summary.p2AvatarImg, winFighter, false);
  const loseAvatar = resolvePlayerAvatar(p1Won ? summary.p2AvatarImg : summary.p1AvatarImg, loseFighter, false);

  // 2. Top Header: Logo + Mode Pill
  if (logoImg) {
    const lh = 112;
    const lw = (logoImg.width / logoImg.height) * lh;
    ctx.drawImage(logoImg, 48, 36, lw, lh);
  }
  ctx.fillStyle = '#1c103b';
  ctx.strokeStyle = '#ffe047';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(W - 440, 44, 388, 54, 27); ctx.fill(); ctx.stroke();
  ctx.font = '400 21px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = '#ffe047';
  ctx.textAlign = 'center';
  const modeTitleTxt = isEn()
    ? translateDynamicText(summary.modeTitle || 'Ohajiki Smash Result')
    : (summary.modeTitle || 'おはじきスマッシュ 対戦結果');
  ctx.fillText(modeTitleTxt, W - 246, 79, 360);

  // 3. Left Showcase: WINNER Pose + Golden Spotlight + Crown!
  const winX = 290, winY = 365;
  const winGrad = ctx.createRadialGradient(winX, winY, 30, winX, winY, 210);
  winGrad.addColorStop(0, 'rgba(255, 230, 80, 0.92)');
  winGrad.addColorStop(0.65, 'rgba(255, 140, 0, 0.35)');
  winGrad.addColorStop(1, 'rgba(255, 140, 0, 0)');
  ctx.fillStyle = winGrad;
  ctx.beginPath(); ctx.arc(winX, winY, 210, 0, Math.PI * 2); ctx.fill();

  const winSrc = getFighterDrawable(winFighter, false);
  if (winSrc) {
    ctx.save();
    ctx.translate(winX, winY + 12);
    ctx.drawImage(winSrc, -165, -165, 330, 330);
    ctx.restore();
  }
  drawCrown(ctx, winX, winY - 166, 1.05);

  // WINNER Ribbon & Name (+ Player Profile Avatar)
  ctx.fillStyle = '#ff2442';
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.roundRect(winX - 156, 528, 312, 68, 22); ctx.fill(); ctx.stroke();
  if (winAvatar.img) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(winX - 122, 562, 24, 0, Math.PI * 2); ctx.fill();
    drawAvatarInsideRect(ctx, winAvatar, winX - 144, 540, 44, 44, 24);
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(winX - 122, 562, 24, 0, Math.PI * 2); ctx.stroke();
  }
  const winTxtCx = winAvatar.img ? (winX + 22) : winX;
  ctx.font = 'bold 20px Lilita One, sans-serif';
  ctx.fillStyle = '#ffe047';
  ctx.textAlign = 'center';
  ctx.fillText('👑 WINNER!!', winTxtCx, 553);
  ctx.font = '400 24px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(
    isEn()
      ? `${winName} (${winFighter?.title || 'My Fighter'})`
      : `${winName}（${winFighter?.title || 'マイキャラ'}）`,
    winTxtCx, 584, winAvatar.img ? 228 : 276
  );

  // 4. Right Showcase: LOSER Flying Hurt-Face Cutout + Dizzy Stars!
  const loseX = 915, loseY = 360;
  const loseGrad = ctx.createRadialGradient(loseX, loseY, 20, loseX, loseY, 175);
  loseGrad.addColorStop(0, 'rgba(70, 170, 255, 0.55)');
  loseGrad.addColorStop(1, 'rgba(70, 170, 255, 0)');
  ctx.fillStyle = loseGrad;
  ctx.beginPath(); ctx.arc(loseX, loseY, 175, 0, Math.PI * 2); ctx.fill();

  if (loseFighter) {
    const hasHurt = Boolean(loseFighter.hurtDataUrl || loseFighter.hurtImg || loseFighter.hurtCanvas);
    const hurtSrc = getFighterDrawable(loseFighter, hasHurt);
    if (hurtSrc) {
      ctx.save();
      ctx.translate(loseX + 10, loseY - 8);
      ctx.rotate(0.46);
      ctx.drawImage(hurtSrc, -132, -132, 264, 264);
      ctx.restore();
    }
  }
  drawStarPolygon(ctx, loseX - 92, loseY - 122, 20, 9, 5, '#ffe047');
  drawStarPolygon(ctx, loseX + 98, loseY - 108, 17, 8, 5, '#ff6ea8');
  drawStarPolygon(ctx, loseX + 6, loseY - 144, 15, 7, 5, '#5ce1ff');

  ctx.fillStyle = '#2979ff';
  ctx.strokeStyle = '#1c103b';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.roundRect(loseX - 146, 528, 292, 68, 22); ctx.fill(); ctx.stroke();
  if (loseAvatar.img) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(loseX - 112, 562, 24, 0, Math.PI * 2); ctx.fill();
    drawAvatarInsideRect(ctx, loseAvatar, loseX - 134, 540, 44, 44, 24);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(loseX - 112, 562, 24, 0, Math.PI * 2); ctx.stroke();
  }
  const loseTxtCx = loseAvatar.img ? (loseX + 22) : loseX;
  ctx.font = 'bold 18px Lilita One, sans-serif';
  ctx.fillStyle = '#dbeafe';
  ctx.textAlign = 'center';
  const loseTagByMode = {
    ohajiki: 'RING OUT...',
    bridge: 'TOWER FALL...',
    ragdoll: 'K.O.!!',
    wallhole: 'CRASH...',
    findclone: 'TIME UP...',
    grandprix: 'RUNNER UP'
  };
  ctx.fillText(loseTagByMode[summary.stageMode] || 'DEFEAT...', loseTxtCx, 552);
  ctx.font = '400 22px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(
    isEn()
      ? `${loseName} (${loseFighter?.title || 'Opponent'})`
      : `${loseName}（${loseFighter?.title || '相手キャラ'}）`,
    loseTxtCx, 583, loseAvatar.img ? 210 : 258
  );

  // 5. Center Scoreboard Plaque
  ctx.fillStyle = 'rgba(28, 16, 59, 0.95)';
  ctx.strokeStyle = '#ffe047';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.roundRect(W / 2 - 142, 272, 284, 156, 30); ctx.fill(); ctx.stroke();

  ctx.font = '400 20px Lilita One, "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = '#ffe047';
  ctx.textAlign = 'center';
  ctx.fillText('FINAL SCORE', W / 2, 308);

  ctx.font = 'bold 74px Lilita One, sans-serif';
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 7;
  ctx.fillStyle = '#ffffff';
  const scTxt = summary.chaosMode === 'hundred_slash'
    ? t(`${summary.p1Wins}人斬`, `${summary.p1Wins} KOs`)
    : (summary.stageMode === 'bridge' && typeof summary.stackCount === 'number'
      ? t(`${summary.stackCount}体積み`, `${summary.stackCount} STACK`)
      : `${winScore} - ${loseScore}`);
  ctx.strokeText(scTxt, W / 2, 388);
  ctx.fillText(scTxt, W / 2, 388);

  ctx.font = '400 14px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = '#9be7ff';
  const defaultSubLabel =
    summary.stageMode === 'bridge'
      ? t(`最高 ${Number(summary.maxHeightMeters || 0).toFixed(1)}m バランスタワー`, `Peak ${Number(summary.maxHeightMeters || 0).toFixed(1)}m Wobble Tower`)
      : summary.stageMode === 'wallhole'
        ? t(`全${summary.targetWins || 6}枚 カベ穴チャレンジ`, `${summary.targetWins || 6}-Wall Obstacle Run`)
        : summary.stageMode === 'grandprix'
          ? t('H-1グランプリ 総合結果', 'H-1 Grand Prix Final')
          : t(`★${summary.targetWins || 3}勝先取ラウンドマッチ`, `First to ★${summary.targetWins || 3} Match`);
  ctx.fillText(
    (summary.chaosMode && summary.chaosMode !== 'standard' && summary.chaosBadge)
      ? summary.chaosBadge
      : defaultSubLabel,
    W / 2,
    414,
    264
  );

  // Confetti accents & Footer URL
  const confCols = ['#ff2442', '#ffe047', '#00b4ff', '#38ef7d', '#ff9f1c'];
  for (let i = 0; i < 32; i++) {
    ctx.save();
    ctx.translate(45 + ((i * 137) % (W - 90)), 38 + ((i * 97) % (H - 90)));
    ctx.rotate(i * 0.7);
    ctx.fillStyle = confCols[i % confCols.length];
    ctx.fillRect(-7, -4, 14, 8);
    ctx.restore();
  }

  if (summary.funnyAward) {
    ctx.fillStyle = '#ffe047';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(W / 2 - 410, 444, 820, 56, 28); ctx.fill(); ctx.stroke();
    ctx.font = '400 21px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#b80038';
    ctx.textAlign = 'center';
    ctx.fillText(summary.funnyAward, W / 2, 479, 780);
  }

  ctx.font = '400 15px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
  ctx.fillStyle = '#1c103b';
  ctx.textAlign = 'center';
  ctx.fillText(
    isEn()
      ? `Play Free in Browser ▶ ${DEFAULT_PUBLIC_URL.replace('https://', '')}/en/`
      : `ブラウザですぐ遊べる ▶ ${DEFAULT_PUBLIC_URL.replace('https://', '')}`,
    W / 2,
    H - 30
  );

  // Export PNG Blob -> Download & optional Mobile Share
  const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
  cv.width = 0;
  cv.height = 0;
  if (!blob) return false;

  const fname = `human-toybox-result-${Date.now()}.png`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
