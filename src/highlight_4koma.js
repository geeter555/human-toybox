// =========================================================================
// HUMAN TOYBOX — Auto-Captured 4-Koma Comedy Highlight Strip Generator
// Captures 4 key battle frames cleanly without slowing down Matter.js physics
// =========================================================================

const PANEL_CAPTURE_SIZE = 440;

export class FourKomaRecorder {
  constructor() {
    this.reset();
  }

  reset() {
    this.panels = [null, null, null, null];
    this.captions = [
      '① 開幕！全力ポーズで入場！',
      '② 激突ッ!! 変顔不可避の衝撃！',
      '③ うわぁぁ!! 決定的瞬間！',
      '④ 決着!! 本日のハイライト！'
    ];
    this.clashScore = -1;
    this.lastPeriodicAt = 0;
  }

  _snapFromCanvas(sourceCanvas) {
    if (!sourceCanvas || !sourceCanvas.width || !sourceCanvas.height) return null;
    try {
      const c = document.createElement('canvas');
      c.width = PANEL_CAPTURE_SIZE;
      c.height = PANEL_CAPTURE_SIZE;
      const ctx = c.getContext('2d');
      ctx.drawImage(sourceCanvas, 0, 0, PANEL_CAPTURE_SIZE, PANEL_CAPTURE_SIZE);
      return c;
    } catch {
      return null;
    }
  }

  /**
   * Capture a frame into one of the 4 comic panels:
   * - 'opening' (slot 0)
   * - 'clash'   (slot 1 — keeps highest intensity impact!)
   * - 'climax'  (slot 2 — KO / collapse / crash moment)
   * - 'finish'  (slot 3 — final frame)
   */
  capture(sourceCanvas, kind, captionText = '', intensity = 1) {
    const snap = this._snapFromCanvas(sourceCanvas);
    if (!snap) return;

    if (kind === 'opening') {
      if (!this.panels[0]) {
        this.panels[0] = snap;
        if (captionText) this.captions[0] = captionText;
      }
    } else if (kind === 'clash') {
      if (intensity >= this.clashScore || !this.panels[1]) {
        this.clashScore = intensity;
        this.panels[1] = snap;
        if (captionText) this.captions[1] = captionText;
      }
    } else if (kind === 'climax') {
      this.panels[2] = snap;
      if (captionText) this.captions[2] = captionText;
    } else if (kind === 'finish') {
      this.panels[3] = snap;
      if (captionText) this.captions[3] = captionText;
    }
  }

  /**
   * Lightweight periodic safety backup so even very short or quiet matches always have 4 lively panels.
   */
  capturePeriodicIfNeeded(sourceCanvas, elapsedMs) {
    const now = performance.now();
    if (now - this.lastPeriodicAt < 1800) return;
    this.lastPeriodicAt = now;

    if (!this.panels[0] && elapsedMs >= 600) {
      this.capture(sourceCanvas, 'opening', '① 開幕！全力ポーズでいざ出陣！');
    } else if (!this.panels[1] && elapsedMs >= 2600) {
      this.capture(sourceCanvas, 'clash', '② 白熱の攻防！ポーズが暴れる！', 0.2);
    } else if (!this.panels[2] && elapsedMs >= 4600) {
      this.capture(sourceCanvas, 'climax', '③ クライマックス突入！', 0.2);
    }
  }

  ensureAllPanelsFilled(sourceCanvas, finishCaption) {
    const fallback = this._snapFromCanvas(sourceCanvas);
    if (!this.panels[3] && fallback) {
      this.panels[3] = fallback;
      if (finishCaption) this.captions[3] = finishCaption;
    }
    // Fill any missing intermediate panels with nearest available snapshot
    const firstValid = this.panels.find(Boolean) || fallback;
    if (!firstValid) return false;
    for (let i = 0; i < 4; i++) {
      if (!this.panels[i]) {
        this.panels[i] = this.panels[Math.max(0, i - 1)] || firstValid;
      }
    }
    return true;
  }

  /**
   * Render a crisp 1080x1260 manga 4-koma strip canvas ready for preview, download, or Web Share!
   */
  async renderMangaStrip(meta = {}) {
    const W = 1080;
    const H = 1260;
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');

    // Bright daytime-variety halftone backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#78d8ff');
    bgGrad.addColorStop(0.55, '#fff7cc');
    bgGrad.addColorStop(1, '#ffd4e8');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle pop comic dots
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    for (let y = 16; y < H; y += 28) {
      for (let x = 16; x < W; x += 28) {
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Outer white comic sheet card
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.roundRect(26, 24, W - 52, H - 48, 30);
    ctx.fill();
    ctx.stroke();

    // Header banner
    const headGrad = ctx.createLinearGradient(44, 40, W - 44, 130);
    headGrad.addColorStop(0, '#ff6a00');
    headGrad.addColorStop(0.5, '#ff2a6d');
    headGrad.addColorStop(1, '#6c2bd9');
    ctx.fillStyle = headGrad;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(44, 42, W - 88, 96, 22);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '900 38px "M PLUS Rounded 1c", "Mochiy Pop One", sans-serif';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#1c103b';
    ctx.fillStyle = '#ffe047';
    const headerTitle = '🎞️ HUMAN TOYBOX 爆笑4コマハイライト';
    ctx.strokeText(headerTitle, W / 2, 90, W - 120);
    ctx.fillText(headerTitle, W / 2, 90, W - 120);

    ctx.font = '800 22px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#ffffff';
    const subLine = `${meta.modeTitle || '実写パーティ対戦'} ｜ ${meta.p1Name || '1P'} vs ${meta.p2Name || '2P'}`;
    ctx.fillText(subLine, W / 2, 124, W - 130);

    // 2x2 Manga Panels Grid
    const panelSize = 468;
    const gapX = 28;
    const gapY = 30;
    const startX = (W - (panelSize * 2 + gapX)) / 2;
    const startY = 160;
    const badgeColors = ['#0088ff', '#ff6a00', '#e0115f', '#0ba360'];
    const numLabels = ['①', '②', '③', '④'];

    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const px = startX + col * (panelSize + gapX);
      const py = startY + row * (panelSize + gapY);

      // Panel shadow
      ctx.fillStyle = '#1c103b';
      ctx.beginPath();
      ctx.roundRect(px + 6, py + 7, panelSize, panelSize, 20);
      ctx.fill();

      // Clipped panel image
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(px, py, panelSize, panelSize, 20);
      ctx.clip();

      if (this.panels[i]) {
        // Dramatic manga monochrome tint on panel 3 if finish knockout!
        if (i === 2 && meta.monochromeClimax) {
          ctx.filter = 'grayscale(100%) contrast(125%)';
        }
        ctx.drawImage(this.panels[i], px, py, panelSize, panelSize);
        ctx.filter = 'none';
      } else {
        ctx.fillStyle = '#eef8ff';
        ctx.fillRect(px, py, panelSize, panelSize);
      }

      // Bottom manga caption ribbon inside panel
      ctx.fillStyle = 'rgba(28, 16, 59, 0.88)';
      ctx.fillRect(px, py + panelSize - 58, panelSize, 58);

      ctx.textAlign = 'center';
      ctx.font = '800 22px "M PLUS Rounded 1c", "Mochiy Pop One", sans-serif';
      ctx.fillStyle = '#ffe047';
      const cap = this.captions[i] || `${numLabels[i]} ハイライト`;
      ctx.fillText(cap, px + panelSize / 2, py + panelSize - 21, panelSize - 24);
      ctx.restore();

      // Thick comic border
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(px, py, panelSize, panelSize, 20);
      ctx.stroke();

      // Top-left panel number badge
      ctx.fillStyle = badgeColors[i];
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(px + 28, py + 28, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = '900 24px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(i + 1), px + 28, py + 37);
    }

    // Footer bar (MVP / funny award + URL)
    const footY = startY + panelSize * 2 + gapY + 20;
    ctx.fillStyle = '#fff8d6';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.roundRect(44, footY, W - 88, 80, 18);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '800 23px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#1c103b';
    const awardLine = meta.funnyAward || `${meta.didWin ? '🏆 YOU WIN!' : '💥 次はリベンジ！'} #HUMANTOYBOX`;
    ctx.fillText(awardLine, W / 2, footY + 36, W - 124);

    ctx.font = '800 18px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#0969a8';
    ctx.fillText('▶ スマホ＆PCで今すぐ無料プレイ： https://human-toy-box.netlify.app', W / 2, footY + 66, W - 124);

    return out;
  }
}

export async function downloadCanvasPng(canvas, filename) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(false);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      resolve(true);
    }, 'image/png');
  });
}

export async function shareCanvasImageNative(canvas, shareText) {
  if (!navigator.share || !navigator.canShare) return false;
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  if (!blob) return false;
  const file = new File([blob], 'human_toybox_4koma.png', { type: 'image/png' });
  if (!navigator.canShare({ files: [file] })) return false;
  try {
    await navigator.share({
      title: 'HUMAN TOYBOX 爆笑4コマ！',
      text: shareText,
      files: [file]
    });
    return true;
  } catch {
    return false;
  }
}
