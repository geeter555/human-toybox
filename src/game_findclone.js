import { playSE, playComboChime, playComicFoley, setBgmIntensity, playJingle, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';
import { PixiStageHost } from './pixi_stage.js';
import { t } from './i18n.js';
import { FINDCLONE_PIXI_VFX_ASSETS, syncFindClonePixiCamera, renderFindClonePixiVfx } from './pixi_findclone_vfx.js';

function mulberry32(seed) {
  let a = (seed >>> 0) || 5551234;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORLD_W_BASE = 720;
const WORLD_W_MAX_PC = 1120;
const WORLD_W_MAX_LANDSCAPE = 920;
const WORLD_H_MIN = 660;
const WORLD_H_MAX = 1140;
const ROUND_INTRO_DUR_MS = 2500;
const FREEZE_DUR_MS = 1000;
const CONFETTI_COLORS = ['#ff5c8a', '#ffd23f', '#2ec4b6', '#38bdf8', '#ff8c42', '#a78bfa'];

export class FindCloneGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.p1Fighter = p1Fighter;
    this.p2Fighter = p2Fighter;
    this.callbacks = callbacks;
    this.net = opts.net || null;
    this.isOnline = Boolean(this.net);
    this.isLocal2P = Boolean(opts.isLocal2P && !this.isOnline);
    this.myKey = (!this.isOnline || this.net.role === 'host') ? 'p1' : 'p2';

    this.p1Name = String(opts.p1Name || 'プレイヤー1').slice(0, 6);
    this.p2Name = String(opts.p2Name || (this.isOnline ? 'ゲスト2P' : this.isLocal2P ? 'プレイヤー2' : 'CPU')).slice(0, 6);
    this.p1AvatarImg = opts.p1AvatarImg || null;
    this.p2AvatarImg = opts.p2AvatarImg || null;
    this.cpuDifficulty = (opts.cpuDifficulty === 'weak' || opts.cpuDifficulty === 'strong') ? opts.cpuDifficulty : 'normal';
    this.rng = mulberry32(Number(opts.matchSeed) || 7772026);

    this.targetWins = Math.max(2, Math.min(5, Number(opts.findcloneTargetWins) || 3));
    this.crowdMode = opts.findcloneCrowd === 'chaos' ? 'chaos' : 'normal';

    // バランスタワーと統一したロスター選出プール（おまかせ全キャラ or 1〜5体自由ピック）
    const rawPool = Array.isArray(opts.rosterPool) && opts.rosterPool.length > 0
      ? opts.rosterPool.filter(Boolean)
      : [p1Fighter, p2Fighter].filter(Boolean);
    const seenIds = new Set();
    this.roster = [];
    for (const f of rawPool) {
      const fid = f?.id || `f_${this.roster.length}`;
      if (seenIds.has(fid)) continue;
      seenIds.add(fid);
      this.roster.push(f);
    }
    if (this.roster.length === 0 && p1Fighter) this.roster.push(p1Fighter);
    this.targetBag = [];
    this.lastTargetId = null;

    this.worldW = WORLD_W_BASE;
    this.worldH = WORLD_H_MIN;

    this.p1Wins = 0;
    this.p2Wins = 0;
    this.roundNum = 0;
    this.readyLocked = true;
    this.finished = false;
    this.inRoundReveal = false;
    this.roundRevealUntil = 0;
    this.roundIntro = null; // { born, dur, roundNum, fighter }
    this.roundStartedAt = 0;
    this.roundElapsedFrozenSec = 0;
    this.roundFlashAt = 0;
    this.freezeUntil = 0;
    this.p1FreezeUntil = 0;
    this.p2FreezeUntil = 0;
    this.wrongAttempts = 0;
    this.verbFlash = null;
    this.foundFx = null;
    this.foundEntity = null;
    this.scorePopFx = null; // { winnerKey, starIndex, born, dur }
    this.tintedSpriteCache = new Map();

    // PixiJS v8 GPU 描画ホスト＋HUD専用オーバーレイキャンバス
    this.overlayCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.overlayCtx = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;
    this.pixiHost = new PixiStageHost(canvas, { preloadAssets: FINDCLONE_PIXI_VFX_ASSETS });

    // 昼バラエティスタジオの浮遊コンフェッティ（背景装飾・軽量固定数）
    this.ambientConfetti = Array.from({ length: 16 }, (_, i) => ({
      nx: ((i * 73 + 19) % 100) / 100,
      ny: ((i * 41 + 7) % 100) / 100,
      size: 4.5 + (i % 4) * 1.4,
      speed: 0.008 + (i % 5) * 0.003,
      sway: 0.6 + (i % 3) * 0.4,
      phase: i * 1.17,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]
    }));

    this.camShake = new TraumaCamera({ maxPx: 14, maxRot: 0.009, decayPerSec: 2.6 });
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('findclone', Number(opts.matchSeed) || 0);

    this.crowd = [];
    this.particles = [];
    this.emoteBubbles = [];
    this.targetFighter = this.roster[0] || this.p1Fighter;
    this.roundWinnerText = '';
    this.cpuSpotTimer = null;
    this.pendingTimers = [];
    this.lastView = null;
    this.lastFrameAt = performance.now();
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();

    // 初回レイアウトから縦横幅を確定したうえでラウンド構築
    this.computeViewLayout();
    this.setupRound();
    this.bindInput();
  }

  /**
   * シャッフルバッグ選出：ロスター全員が偏りなくランダムにお題へ選ばれる（連続同一回避）
   */
  pickNextTargetFighter() {
    if (this.roster.length === 0) return this.p1Fighter;
    if (this.roster.length === 1) return this.roster[0];
    if (this.targetBag.length === 0) {
      const fresh = this.roster.slice();
      for (let i = fresh.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
      }
      // 先頭が直前ラウンドと同一なら末尾と入れ替えて連続被りを防止
      if (this.lastTargetId && fresh.length >= 2 && fresh[0]?.id === this.lastTargetId) {
        [fresh[0], fresh[fresh.length - 1]] = [fresh[fresh.length - 1], fresh[0]];
      }
      this.targetBag = fresh;
    }
    const chosen = this.targetBag.shift() || this.roster[0];
    this.lastTargetId = chosen?.id || null;
    return chosen;
  }

  isRoundIntroActive(now = performance.now()) {
    return Boolean(this.roundIntro && now < this.roundIntro.born + this.roundIntro.dur);
  }

  startRoundTargetIntro(now = performance.now()) {
    this.roundIntro = {
      born: now,
      dur: ROUND_INTRO_DUR_MS,
      roundNum: this.roundNum,
      fighter: this.targetFighter
    };
    this.roundStartedAt = now + ROUND_INTRO_DUR_MS;
    this.roundElapsedFrozenSec = 0;
    this.roundFlashAt = now + ROUND_INTRO_DUR_MS;
    playSE('confirm_big', 0.45);
  }

  isDrawableReady(src) {
    if (!src) return false;
    if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
      return Boolean(src.complete && src.naturalWidth > 0);
    }
    return (src.width || 0) > 0 && (src.height || 0) > 0;
  }

  /**
   * 案③ 色違いバリエーション2系統（mono / gold ※紫廃止）を iOS Safari 完全対応ピクセル処理でキャッシュ生成
   */
  getTintedSprite(src, variant) {
    if (!this.isDrawableReady(src)) return null;
    const key = `${this.targetFighter?.id || 't'}_${variant}`;
    const cached = this.tintedSpriteCache.get(key);
    if (cached && cached.src === src && cached.canvas) {
      return cached.canvas;
    }
    try {
      const sz = 128;
      const cv = document.createElement('canvas');
      cv.width = sz;
      cv.height = sz;
      const c = cv.getContext('2d');
      c.drawImage(src, 0, 0, sz, sz);
      const imgData = c.getImageData(0, 0, sz, sz);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 10) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (variant === 'mono') {
          // 昭和モノクロ写真（ややコントラスト強調で鮮明！）
          const lum = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
          const ctr = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.18 + 128)));
          d[i] = ctr;
          d[i + 1] = ctr;
          d[i + 2] = Math.min(255, ctr + 6);
        } else {
          // ゴールデン銅像（温かな金属ゴールド）
          const lum = r * 0.299 + g * 0.587 + b * 0.114;
          d[i] = Math.min(255, Math.round(lum * 1.16 + 44));
          d[i + 1] = Math.min(255, Math.round(lum * 0.90 + 18));
          d[i + 2] = Math.max(0, Math.round(lum * 0.26));
        }
      }
      c.putImageData(imgData, 0, 0);
      if (cached?.canvas) {
        cached.canvas.width = 0;
        cached.canvas.height = 0;
      }
      this.tintedSpriteCache.set(key, { src, canvas: cv });
      return cv;
    } catch (_) {
      return null;
    }
  }

  /**
   * 案① バラエティ変装オーバーレイ（パーティ帽＋サングラス＋ヒゲ ／ ピエロ鼻＋サングラス）
   * 顔座標(faceBox)の半径に1:1で合わせ、おおよそ顔と同じ自然なサイズ感でフィット！
   */
  drawDisguiseAccessories(ctx, fighter, sz, fakeType) {
    let fx = 0;
    let fy = -sz * 0.30;
    let faceR = sz * 0.075;
    const fb = fighter?.faceBox;
    if (fb && typeof fb.x === 'number' && typeof fb.y === 'number') {
      if (fb.normalized) {
        fx = (fb.x - 0.5) * sz;
        fy = (fb.y - 0.5) * sz;
        if (typeof fb.r === 'number' && fb.r > 0.03 && fb.r < 0.30) {
          faceR = Math.max(sz * 0.056, Math.min(sz * 0.112, fb.r * sz));
        }
      }
    }
    ctx.save();
    ctx.translate(fx, fy);
    if (fb && typeof fb.angleDeg === 'number' && Math.abs(fb.angleDeg) > 1.5) {
      ctx.rotate((Math.max(-35, Math.min(35, fb.angleDeg)) * Math.PI) / 180);
    }

    if (fakeType === 'disguise_party') {
      // パーティ三角帽（頭頂に自然な顔幅サイズで乗せる）
      ctx.fillStyle = '#ff477e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -faceR * 2.15);
      ctx.lineTo(-faceR * 0.72, -faceR * 0.78);
      ctx.lineTo(faceR * 0.72, -faceR * 0.78);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 帽子の水玉＆ポンポン
      ctx.fillStyle = '#ffe047';
      ctx.beginPath();
      ctx.arc(0, -faceR * 2.22, faceR * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -faceR * 1.32, faceR * 0.14, 0, Math.PI * 2);
      ctx.fill();

      // 黒サングラス（顔幅にぴったり収まるサイズ）
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(-faceR * 0.94, -faceR * 0.32, faceR * 0.82, faceR * 0.48, 2.5);
      ctx.roundRect(faceR * 0.12, -faceR * 0.32, faceR * 0.82, faceR * 0.48, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-faceR * 0.12, -faceR * 0.10);
      ctx.lineTo(faceR * 0.12, -faceR * 0.10);
      ctx.stroke();

      // カイゼルひげ（口元にコンパクト配置）
      ctx.fillStyle = '#432818';
      ctx.beginPath();
      ctx.ellipse(-faceR * 0.34, faceR * 0.42, faceR * 0.38, faceR * 0.16, -0.18, 0, Math.PI * 2);
      ctx.ellipse(faceR * 0.34, faceR * 0.42, faceR * 0.38, faceR * 0.16, 0.18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // disguise_shades: ネオン枠サングラス＋赤いピエロ鼻＋ちょびヒゲ（顔サイズ準拠！）
      ctx.fillStyle = '#1e1b4b';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(-faceR * 0.98, -faceR * 0.36, faceR * 0.86, faceR * 0.50, 3);
      ctx.roundRect(faceR * 0.12, -faceR * 0.36, faceR * 0.86, faceR * 0.50, 3);
      ctx.fill();
      ctx.stroke();
      // レンズ光沢
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-faceR * 0.74, -faceR * 0.24);
      ctx.lineTo(-faceR * 0.42, 0);
      ctx.moveTo(faceR * 0.36, -faceR * 0.24);
      ctx.lineTo(faceR * 0.68, 0);
      ctx.stroke();
      // 真っ赤な丸いピエロ鼻
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, faceR * 0.18, faceR * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // ちょびヒゲ
      ctx.fillStyle = '#29170b';
      ctx.beginPath();
      ctx.ellipse(-faceR * 0.34, faceR * 0.52, faceR * 0.36, faceR * 0.14, -0.15, 0, Math.PI * 2);
      ctx.ellipse(faceR * 0.34, faceR * 0.52, faceR * 0.36, faceR * 0.14, 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  rescaleCrowdForWorldSize(oldW, oldH, newW, newH) {
    if (!oldW || !oldH || !newW || !newH) return;
    if (Math.abs(oldW - newW) < 2 && Math.abs(oldH - newH) < 2) return;
    const rx = newW / oldW;
    const ry = newH / oldH;
    const padY = 62;
    const padX = 74;
    for (const c of this.crowd) {
      if (!c) continue;
      if (this.isLocal2P) {
        if (c.lane === 'p1') {
          c.minY = 24 + padY;
          c.maxY = Math.max(c.minY + 24, newH / 2 - 16 - padY);
        } else {
          c.minY = newH / 2 + 16 + padY;
          c.maxY = Math.max(c.minY + 24, newH - 24 - padY);
        }
      } else {
        c.minY = 24 + padY;
        c.maxY = Math.max(c.minY + 40, newH - 24 - padY);
      }
      c.x = Math.max(padX, Math.min(newW - padX, c.x * rx));
      c.y = Math.max(c.minY, Math.min(c.maxY, c.y * ry));
    }
    if (this.foundFx) {
      this.foundFx.x = Math.max(70, Math.min(newW - 70, this.foundFx.x * rx));
      this.foundFx.y = Math.max(70, Math.min(newH - 70, this.foundFx.y * ry));
    }
  }

  setupRound() {
    const now = performance.now();
    this.roundNum++;
    this.inRoundReveal = false;
    this.roundRevealUntil = 0;
    this.foundFx = null;
    this.foundEntity = null;
    this.scorePopFx = null;
    this.roundElapsedFrozenSec = 0;
    this.crowd = [];
    this.roundWinnerText = '';

    // バランスタワーと同じシャッフル選出でロスターからお題キャラをランダム決定！
    this.targetFighter = this.pickNextTargetFighter();
    const otherPool = this.roster.filter((f) => f && f.id !== this.targetFighter?.id);
    const hasDistinctOthers = otherPool.length > 0;

    // スマホ視認性(124px大型)と程よい難易度を両立する群衆数（通常：1R目23体→26→29→32→最大35体）
    const baseCount = this.crowdMode === 'chaos' ? 25 : 19;
    const decoyCount = Math.min(34, baseCount + this.roundNum * 3);

    // 採用案1・3（白黒/金※紫廃止）・5・6で83%を構成し、旧ポーズ変形（上下逆・つぶれ）は17%の控えめアクセントに調整！
    const fakeTypes = hasDistinctOthers
      ? [
        'disguise_party', // 案1：パーティ帽＋サングラス＋ヒゲ
        'other_char',     // 案5：ロスター全員オールスター乱入
        'tint_mono',      // 案3：昭和モノクロ写真
        'disguise_shades',// 案1：ネオンサングラス＋ピエロ鼻
        'other_char',     // 案5
        'ghost_fade',     // 案6：半透明おばけ
        'tint_gold',      // 案3：ゴールデン銅像
        'other_char',     // 案5
        'upside_down',    // 旧ポーズ変形（控えめ1/12）
        'spin_top',       // 案6：クルクル高速コマ回転
        'disguise_party', // 案1（紫廃止分を人気の変装へ）
        'squished'        // 旧ポーズ変形（控えめ1/12）
      ]
      : [
        'disguise_party',
        'tint_mono',
        'disguise_shades',
        'ghost_fade',
        'tint_gold',
        'upside_down',
        'spin_top',
        'disguise_shades',
        'squished'
      ];
    const spdBase = this.crowdMode === 'chaos' ? 2.8 : 2.1;

    const makeVel = (maxSpd) => {
      let vx = (this.rng() - 0.5) * maxSpd;
      let vy = (this.rng() - 0.5) * maxSpd;
      const spd = Math.hypot(vx, vy);
      if (spd < 0.75) {
        const ang = this.rng() * Math.PI * 2;
        vx = Math.cos(ang) * 0.85;
        vy = Math.sin(ang) * 0.85;
      }
      return { vx, vy };
    };

    const ww = this.worldW || WORLD_W_BASE;
    let otherCursor = Math.floor(this.rng() * Math.max(1, otherPool.length));
    const buildBandCrowd = (ownerKey, minY, maxY, count) => {
      const bandList = [];
      const padY = 62;
      const ySpan = Math.max(40, (maxY - minY) - padY * 2);
      const startOffset = Math.floor(this.rng() * fakeTypes.length);
      const pickDispersedCoord = (padX, targetMinDist) => {
        const xSpan = Math.max(120, ww - padX * 2);
        let bestX = padX + this.rng() * xSpan;
        let bestY = minY + padY + this.rng() * ySpan;
        if (bandList.length === 0) return { x: bestX, y: bestY };
        let bestMinD = -1;
        const maxAttempts = 10;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          const cx = attempt === 0 ? bestX : (padX + this.rng() * xSpan);
          const cy = attempt === 0 ? bestY : (minY + padY + this.rng() * ySpan);
          let minD = Infinity;
          for (let k = 0; k < bandList.length; k++) {
            const d = Math.hypot(cx - bandList[k].x, cy - bandList[k].y);
            if (d < minD) minD = d;
          }
          if (minD > bestMinD) {
            bestMinD = minD;
            bestX = cx;
            bestY = cy;
          }
          if (minD >= targetMinDist) break;
        }
        return { x: bestX, y: bestY };
      };
      for (let i = 0; i < count; i++) {
        const fType = fakeTypes[(startOffset + i) % fakeTypes.length];
        const v = makeVel(spdBase + this.roundNum * 0.42);
        const assignedFighter = (fType === 'other_char' && hasDistinctOthers)
          ? otherPool[(otherCursor++) % otherPool.length]
          : this.targetFighter;
        const pt = pickDispersedCoord(88, 86);
        bandList.push({
          id: `${ownerKey}_fake_${i}`,
          lane: ownerKey,
          isReal: false,
          fakeType: fType,
          fighter: assignedFighter,
          x: pt.x,
          y: pt.y,
          minY: minY + padY,
          maxY: maxY - padY,
          vx: v.vx,
          vy: v.vy,
          spinDir: (i % 2 === 0) ? 1 : -1,
          phase: this.rng() * Math.PI * 2
        });
      }
      const rv = makeVel(spdBase + 0.2 + this.roundNum * 0.42);
      const realPt = pickDispersedCoord(118, 96);
      const realEnt = {
        id: `${ownerKey}_real_target`,
        lane: ownerKey,
        isReal: true,
        fakeType: 'none',
        fighter: this.targetFighter,
        x: realPt.x,
        y: realPt.y,
        minY: minY + padY,
        maxY: maxY - padY,
        vx: rv.vx,
        vy: rv.vy,
        spinDir: 1,
        phase: this.rng() * Math.PI * 2
      };
      bandList.push(realEnt);
      bandList.sort(() => this.rng() - 0.5);
      return { bandList, realEnt };
    };

    const wh = this.worldH || WORLD_H_MIN;
    if (this.isLocal2P) {
      // ローカル2P対戦：上半分＝1Pエリア／下半分＝2Pエリアの公平な同時早押し対決！
      const halfCount = Math.max(11, Math.round(decoyCount * 0.55));
      const top = buildBandCrowd('p1', 24, wh / 2 - 16, halfCount);
      const bot = buildBandCrowd('p2', wh / 2 + 16, wh - 24, halfCount);
      this.crowd = [...top.bandList, ...bot.bandList];
      this.realEntity = top.realEnt;
      this.realEntityP2 = bot.realEnt;
    } else {
      const full = buildBandCrowd('all', 24, wh - 24, decoyCount);
      this.crowd = full.bandList;
      this.realEntity = full.realEnt;
      this.realEntityP2 = null;
    }

    // 色違い2種（mono / gold ※紫廃止）をラウンド開始時に1回だけプリレンダ（iOS対応＆60fps維持）
    const tSrc = getFighterDrawable(this.targetFighter, false);
    if (tSrc) {
      this.getTintedSprite(tSrc, 'mono');
      this.getTintedSprite(tSrc, 'gold');
    }

    // 2ラウンド目以降は即座に「次のお題はコレ!!」全面ポップ演出を直列起動（1R目はREADY/GO直後のunlockAfterGoで起動）
    if (!this.readyLocked) {
      this.startRoundTargetIntro(now);
    } else {
      this.roundStartedAt = 0;
      this.roundFlashAt = 0;
    }

    this.syncDynamicBgm();
    this.scheduleCpuSearch();
  }

  syncDynamicBgm() {
    if (this.finished) {
      setBgmIntensity('normal');
      return;
    }
    const mp = this.p1Wins >= this.targetWins - 1 || this.p2Wins >= this.targetWins - 1;
    if (mp && this.p1Wins === this.p2Wins) setBgmIntensity('climax');
    else if (mp) setBgmIntensity('tension');
    else setBgmIntensity('normal');
  }

  getCpuSearchRangeMs() {
    const isChaos = this.crowdMode === 'chaos';
    if (this.cpuDifficulty === 'weak') {
      return isChaos ? { min: 7600, span: 3600 } : { min: 6500, span: 3300 };
    }
    if (this.cpuDifficulty === 'strong') {
      return isChaos ? { min: 3100, span: 1800 } : { min: 2500, span: 1600 };
    }
    return isChaos ? { min: 5400, span: 2800 } : { min: 4600, span: 2800 };
  }

  scheduleCpuSearch() {
    if (this.cpuSpotTimer) this.timers.clearTimeout(this.cpuSpotTimer);
    if (this.isOnline || this.isLocal2P || this.readyLocked || this.finished) return;
    const range = this.getCpuSearchRangeMs();
    const now = performance.now();
    const introRemain = this.roundIntro ? Math.max(0, (this.roundIntro.born + this.roundIntro.dur) - now) : 0;
    const thinkMs = introRemain + range.min + this.rng() * range.span;
    this.cpuSpotTimer = this.timers.setTimeout(() => {
      const cur = performance.now();
      if (this.finished || !this.running || cur < this.roundRevealUntil || this.isRoundIntroActive(cur)) return;
      this.claimRealTarget('p2');
    }, thinkMs);
  }

  spawnFoundConfetti(x, y, count = 26) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
      const sp = 2.8 + Math.random() * 6.8;
      this.particles.push({
        kind: i % 3 === 0 ? 'star' : 'confetti',
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 2.2,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.24,
        w: 6 + Math.random() * 5,
        h: 4 + Math.random() * 3.5,
        r: 4.5 + Math.random() * 3.2,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        born: now,
        dur: 920 + Math.random() * 320
      });
    }
  }

  claimRealTarget(winnerKey, fromRemote = false) {
    const now = performance.now();
    if (this.finished || this.inRoundReveal || now < this.roundRevealUntil) return;
    this.inRoundReveal = true;
    this.roundIntro = null;
    if (this.cpuSpotTimer) this.timers.clearTimeout(this.cpuSpotTimer);

    if (this.roundStartedAt > 0) {
      this.roundElapsedFrozenSec = Math.max(0, (now - this.roundStartedAt) / 1000);
    }

    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'fc_found', actor: winnerKey });
    }

    if (winnerKey === 'p1') this.p1Wins++;
    else this.p2Wins++;
    const earnedStarIdx = (winnerKey === 'p1' ? this.p1Wins : this.p2Wins) - 1;
    this.scorePopFx = { winnerKey, starIndex: Math.max(0, earnedStarIdx), born: now, dur: 1450 };

    this.commandLog.record('SPOT_REAL', winnerKey, { round: this.roundNum });

    const wName = winnerKey === 'p1' ? this.p1Name : this.p2Name;
    const q = sanitizeFighterQuips(this.targetFighter?.quips, 0);
    this.roundWinnerText = `${wName} が本物を捕獲!! 「${q.attack}」`;
    this.roundRevealUntil = now + 1500;

    const spotEnt = (this.isLocal2P && winnerKey === 'p2' && this.realEntityP2)
      ? this.realEntityP2
      : this.realEntity;
    this.foundEntity = spotEnt;

    playSE('confirm_big', 0.95);
    playComboChime(this.p1Wins + this.p2Wins, 0.46);
    if (spotEnt) {
      this.foundFx = { x: spotEnt.x, y: spotEnt.y, born: now, dur: 1480, winnerKey, winnerName: wName };
      this.spawnFoundConfetti(spotEnt.x, spotEnt.y, 28);
      this.pixiHost?.triggerImpactFlash(now, 100, 1.14);
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.1, Math.min(0.9, spotEnt.x / (this.worldW || WORLD_W_BASE))),
        normY: Math.max(0.15, Math.min(0.88, spotEnt.y / (this.worldH || WORLD_H_MIN))),
        strength: 0.72,
        chroma: 0.45,
        rainbow: 0.55,
        durationMs: 320
      });
    }
    this.callbacks.onHighlight?.('clash', `② ${wName}がニセモノ大群衆から本物を発見!!`, 200);

    if (this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins) {
      this.timers.setTimeout(() => {
        if (!this.running || this.finished) return;
        this.finished = true;
        setBgmIntensity('normal');
        this.phaseMachine.transition(MATCH_PHASES.FINISH_ANIM);
        const p1Won = this.p1Wins >= this.targetWins;
        const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
        this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
      }, 1150);
    } else {
      playSE('cheer_round', 0.82);
      playJingle('milestone', 0.42);
      announceAction('clone_found', `${wName}が本物発見だァ！\n次の群衆が来るゾォ！`);
      this.timers.setTimeout(() => {
        if (!this.finished && this.running) this.setupRound();
      }, 1500);
    }
  }

  onNetworkAction(data) {
    if (!data || typeof data !== 'object') return;
    const validActor = data.actor === 'p1' || data.actor === 'p2' ? data.actor : null;
    if (data.kind === 'fc_found' && validActor) this.claimRealTarget(validActor, true);
    if (data.kind === 'emote' && validActor) this.triggerEmote(validActor, String(data.icon || '').slice(0, 8), data.text, true);
  }

  triggerEmote(actorLabel, icon, text, fromRemote = false) {
    if (this.finished) return;
    const cleanText = String(text || 'ナイス!').slice(0, 16);
    const now = performance.now();
    this.emoteBubbles = this.emoteBubbles.filter((b) => b.actor !== actorLabel);
    this.emoteBubbles.push({ actor: actorLabel, text: cleanText, born: now, dur: 1950 });
    playComicFoley('stamp_pop', 0.58);
    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'emote', actor: actorLabel, icon, text: cleanText });
    }
  }

  bindInput() {
    this.onDown = (e) => {
      // K-17: PC右クリック等の誤爆タップを防止
      if (e.button !== undefined && e.button !== 0) return;
      if (e.touches && e.cancelable) e.preventDefault();
      const now = performance.now();
      if (
        this.paused ||
        this.readyLocked ||
        this.finished ||
        this.inRoundReveal ||
        now < this.roundRevealUntil ||
        this.isRoundIntroActive(now)
      ) {
        return;
      }

      const rect = this.canvas.getBoundingClientRect();
      const pts = e.touches
        ? Array.from(e.changedTouches || [e.touches[0]]).map((t) => ({ clientX: t.clientX, clientY: t.clientY }))
        : [{ clientX: e.clientX, clientY: e.clientY }];
      const v = this.lastView || { originX: 0, originY: 0, scale: Math.max(1, rect.width) / (this.worldW || WORLD_W_BASE), worldW: this.worldW, worldH: this.worldH };
      const ww = v.worldW || this.worldW || WORLD_W_BASE;
      const wh = v.worldH || this.worldH || WORLD_H_MIN;

      for (const raw of pts) {
        if (!raw) continue;
        const cx = raw.clientX - rect.left;
        const cy = raw.clientY - rect.top;
        const px = (cx - v.originX) / Math.max(0.1, v.scale);
        const py = (cy - v.originY) / Math.max(0.1, v.scale);

        // ステージ外（上部HUD等）タップは無視
        if (px < 12 || px > ww - 12 || py < 12 || py > wh - 12) continue;

        const tapOwner = this.isLocal2P ? (py >= wh / 2 ? 'p2' : 'p1') : this.myKey;
        const ownerFreeze = this.isLocal2P
          ? (tapOwner === 'p2' ? this.p2FreezeUntil : this.p1FreezeUntil)
          : this.freezeUntil;
        if (now < ownerFreeze) continue;

        const targetEnt = (this.isLocal2P && tapOwner === 'p2') ? this.realEntityP2 : this.realEntity;
        if (targetEnt && Math.hypot(px - targetEnt.x, py - targetEnt.y) <= (this.isLocal2P ? 62 : 74)) {
          this.claimRealTarget(tapOwner);
          return;
        }

        const hitFake = this.crowd.find((c) => {
          if (c.isReal) return false;
          if (this.isLocal2P && c.lane !== tapOwner) return false;
          return Math.hypot(px - c.x, py - c.y) <= (this.isLocal2P ? 50 : 60);
        });
        if (hitFake) {
          this.wrongAttempts++;
          if (this.isLocal2P) {
            if (tapOwner === 'p2') this.p2FreezeUntil = now + FREEZE_DUR_MS;
            else this.p1FreezeUntil = now + FREEZE_DUR_MS;
          } else {
            this.freezeUntil = now + FREEZE_DUR_MS;
          }
          hitFake.poofAt = now;
          this.camShake?.add(0.42, 1, 0, 7);
          playSE('chiin', 0.85);
        }
      }
    };

    this.canvas.addEventListener('mousedown', this.onDown);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
  }

  unlockAfterGo() {
    const now = performance.now();
    this.readyLocked = false;
    this.lastFrameAt = now;
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    // READY/GO 完全消滅後に直列で「ROUND 1 お題はコレ!!」全面ポップ演出を起動！
    this.startRoundTargetIntro(now);
    this.callbacks.onTurn('お題と同じ「向き・形・色」の本物を早押しタップ！');
    this.scheduleCpuSearch();
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    const now = performance.now();
    if (next) {
      this.paused = true;
      this.pausedAt = now;
      this.timers.pause(now);
      return;
    }
    const delta = Math.max(0, now - (this.pausedAt || now));
    this.paused = false;
    this.lastFrameAt = now;
    if (this.roundRevealUntil > 0) this.roundRevealUntil += delta;
    if (this.roundStartedAt > 0) this.roundStartedAt += delta;
    if (this.roundFlashAt > 0) this.roundFlashAt += delta;
    if (this.roundIntro?.born) this.roundIntro.born += delta;
    if (this.freezeUntil > 0) this.freezeUntil += delta;
    if (this.p1FreezeUntil > 0) this.p1FreezeUntil += delta;
    if (this.p2FreezeUntil > 0) this.p2FreezeUntil += delta;
    if (this.verbFlash?.born) this.verbFlash.born += delta;
    if (this.foundFx?.born) this.foundFx.born += delta;
    if (this.scorePopFx?.born) this.scorePopFx.born += delta;
    for (const c of this.crowd) {
      if (c && c.poofAt > 0) c.poofAt += delta;
    }
    for (const arr of [this.particles, this.emoteBubbles]) {
      for (const item of arr) {
        if (item && typeof item.born === 'number') item.born += delta;
      }
    }
    this.timers.resume(now);
  }

  start() {
    this.running = true;
    this.lastFrameAt = performance.now();
    const step = () => {
      if (!this.running) return;
      if (this.paused) {
        this.lastFrameAt = performance.now();
        requestAnimationFrame(step);
        return;
      }
      const now = performance.now();
      const dtScale = Math.min(2.2, Math.max(0.5, (now - this.lastFrameAt) / 16.667));
      this.lastFrameAt = now;

      if (
        !this.readyLocked &&
        !this.finished &&
        !this.inRoundReveal &&
        now >= this.roundRevealUntil &&
        !this.isRoundIntroActive(now)
      ) {
        const ww = this.worldW || WORLD_W_BASE;
        const wh = this.worldH || WORLD_H_MIN;
        this.crowd.forEach((c) => {
          c.x += c.vx * dtScale;
          c.y += c.vy * dtScale;
          const minY = c.minY ?? 74;
          const maxY = c.maxY ?? (wh - 74);
          if (c.x < 74 || c.x > ww - 74) {
            c.x = Math.max(74, Math.min(ww - 74, c.x));
            c.vx *= -1;
          }
          if (c.y < minY || c.y > maxY) {
            c.y = Math.max(minY, Math.min(maxY, c.y));
            c.vy *= -1;
          }
        });
        // 全キャラ均等のソフト分散反発（大きくなったキャラ同士でも団子・完全隠れを防ぎつつ本物だけ浮くバレもゼロ！）
        const n = this.crowd.length;
        const sepDist = this.isLocal2P ? 54 : 66;
        for (let i = 0; i < n; i++) {
          const a = this.crowd[i];
          for (let j = i + 1; j < n; j++) {
            const b = this.crowd[j];
            if (a.lane !== b.lane) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const d2 = dx * dx + dy * dy;
            if (d2 > 0.04 && d2 < sepDist * sepDist) {
              const d = Math.sqrt(d2);
              const push = (sepDist - d) * 0.055 * dtScale;
              const nx = (dx / d) * push;
              const ny = (dy / d) * push;
              a.x = Math.max(74, Math.min(ww - 74, a.x - nx));
              a.y = Math.max(a.minY ?? 74, Math.min(a.maxY ?? (wh - 74), a.y - ny));
              b.x = Math.max(74, Math.min(ww - 74, b.x + nx));
              b.y = Math.max(b.minY ?? 74, Math.min(b.maxY ?? (wh - 74), b.y + ny));
            }
          }
        }
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  getMatchResultSummary() {
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      targetWins: this.targetWins,
      turnMode: 'turn',
      funnyAward: this.wrongAttempts >= 2
        ? `ニセモノに騙されすぎ賞：お手つき ${this.wrongAttempts}回！`
        : `神の動体視力マスター賞：ニセモノ軍団から本物を瞬殺捕獲！`,
      wrongAttempts: Math.max(0, Number(this.wrongAttempts) || 0),
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  computeViewLayout() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(300, Math.round(rect.width || window.innerWidth || 720));
    const cssH = Math.max(280, Math.round(rect.height || window.innerHeight || 600));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    if (this.overlayCanvas && (this.overlayCanvas.width !== targetW || this.overlayCanvas.height !== targetH)) {
      this.overlayCanvas.width = targetW;
      this.overlayCanvas.height = targetH;
    }

    const isCompact = cssW < 720;
    const isLandscapePhone = cssW >= 640 && cssH <= 440;
    // 上部設定ボタン(右上に常駐)と絶対に被らない安全余白
    const hudTopY = isCompact ? 42 : (isLandscapePhone ? 8 : 12);
    const hudCardH = isCompact ? 60 : (isLandscapePhone ? 54 : 70);
    const tvMonitorH = isCompact ? 76 : (isLandscapePhone ? 68 : 90);
    const hudSafeBottomPx = hudTopY + Math.max(hudCardH, tvMonitorH) + (isLandscapePhone ? 6 : 8);

    const sidePad = isCompact ? 8 : (isLandscapePhone ? 14 : 26);
    // 下部フローティングスタンプドック（実測高さ約76〜84px）と絶対に被らない安全クリアランス確保！
    const bottomPad = isLandscapePhone ? 12 : (isCompact ? 98 : 94);
    const availW = Math.max(260, cssW - sidePad * 2);
    const playH = Math.max(160, cssH - hudSafeBottomPx - bottomPad);

    // 縦長画面（スマホ縦）は横幅720固定で縦を大幅拡充、横長画面（PC・スマホ横）は縦660固定で横幅を大幅拡充！
    const prevWorldW = this.worldW || WORLD_W_BASE;
    const prevWorldH = this.worldH || WORLD_H_MIN;
    const baseAspect = WORLD_W_BASE / WORLD_H_MIN;
    const availAspect = availW / playH;
    let targetWorldW = WORLD_W_BASE;
    let targetWorldH = WORLD_H_MIN;
    if (availAspect < baseAspect) {
      targetWorldW = WORLD_W_BASE;
      targetWorldH = Math.round(Math.max(WORLD_H_MIN, Math.min(WORLD_H_MAX, WORLD_W_BASE * (playH / availW))));
    } else {
      targetWorldH = WORLD_H_MIN;
      const maxW = isLandscapePhone ? WORLD_W_MAX_LANDSCAPE : WORLD_W_MAX_PC;
      targetWorldW = Math.round(Math.max(WORLD_W_BASE, Math.min(maxW, WORLD_H_MIN * availAspect)));
    }
    if (Math.abs(targetWorldW - prevWorldW) >= 4 || Math.abs(targetWorldH - prevWorldH) >= 4) {
      this.worldW = targetWorldW;
      this.worldH = targetWorldH;
      if (this.crowd && this.crowd.length > 0) {
        this.rescaleCrowdForWorldSize(prevWorldW, prevWorldH, targetWorldW, targetWorldH);
      }
    }
    const worldW = this.worldW;
    const worldH = this.worldH;

    const scale = Math.min(availW / worldW, playH / worldH);
    const originX = (cssW - worldW * scale) / 2;
    const originY = hudSafeBottomPx + (playH - worldH * scale) / 2;

    const view = {
      cssW,
      cssH,
      dpr,
      isCompact,
      isLandscapePhone,
      hudTopY,
      hudCardH,
      tvMonitorH,
      hudSafeBottomPx,
      worldW,
      worldH,
      scale,
      originX,
      originY
    };
    this.lastView = view;
    return view;
  }

  /**
   * 案Bベース：明るく爽やかな昼バラエティクイズスタジオ背景（上部ガーランド装飾なし・スッキリ仕様）
   */
  drawStudioBackdrop(ctx, view, now) {
    const { cssW, cssH } = view;
    const appSt = getAppSettings();

    // 1. 晴天スカイブルー・スタジオグラデーション
    const bg = ctx.createLinearGradient(0, 0, 0, cssH);
    bg.addColorStop(0, '#58c4ff');
    bg.addColorStop(0.45, '#96e0ff');
    bg.addColorStop(1, '#d8f4ff');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. 昼の公開収録サンバースト光線（ゆっくり回転・目に優しい低コントラスト）
    ctx.save();
    const rayCx = cssW * 0.5;
    const rayCy = view.hudSafeBottomPx + (cssH - view.hudSafeBottomPx) * 0.38;
    const maxR = Math.hypot(cssW, cssH) * 0.92;
    const rot = appSt.reduceFlash ? 0 : (now * 0.00009);
    const rays = 14;
    ctx.translate(rayCx, rayCy);
    ctx.rotate(rot);
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = a0 + (Math.PI / rays) * 0.92;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, maxR, a0, a1);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 245, 196, 0.09)';
      ctx.fill();
    }
    ctx.restore();

    // 3. ふわふわ昼の白いスタジオ雲（画面左右の余白を控えめに彩る）
    const drawCloud = (cx, cy, sc) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(-28, 6, 18, 0, Math.PI * 2);
      ctx.arc(-4, -4, 24, 0, Math.PI * 2);
      ctx.arc(24, 4, 19, 0, Math.PI * 2);
      ctx.arc(0, 12, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    const drift = appSt.reduceFlash ? 0 : Math.sin(now * 0.00045) * 14;
    if (!view.isCompact) {
      drawCloud(cssW * 0.09 + drift, view.hudSafeBottomPx + 42, 0.92);
      drawCloud(cssW * 0.91 - drift * 0.8, view.hudSafeBottomPx + 56, 0.90);
      drawCloud(cssW * 0.07 - drift * 0.5, cssH * 0.78, 0.82);
      drawCloud(cssW * 0.93 + drift * 0.6, cssH * 0.74, 0.85);
    }

    // 4. さりげない昼バラエティ浮遊紙吹雪
    if (!appSt.reduceFlash) {
      ctx.save();
      for (const cf of this.ambientConfetti) {
        const yNorm = (cf.ny + now * 0.000018 * (1 + cf.speed * 40)) % 1;
        const xPx = cf.nx * cssW + Math.sin(now * 0.0012 * cf.sway + cf.phase) * 14;
        const yPx = yNorm * cssH;
        ctx.save();
        ctx.translate(xPx, yPx);
        ctx.rotate(now * 0.0015 + cf.phase);
        ctx.globalAlpha = 0.36;
        ctx.fillStyle = cf.color;
        ctx.fillRect(-cf.size * 0.5, -cf.size * 0.32, cf.size, cf.size * 0.64);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  /**
   * 案Bベース：シンプル＆上品なゴールド枠＋温かみのあるクリーム・スタジオステージ床（点滅ランプ廃止で目に優しい！）
   */
  drawStudioStageDeck(ctx, worldW, worldH) {
    const ww = worldW || WORLD_W_BASE;
    const wh = worldH || WORLD_H_MIN;

    // 1. 立体フロアのドロップシャドウ
    ctx.save();
    ctx.fillStyle = 'rgba(24, 92, 148, 0.22)';
    ctx.beginPath();
    ctx.roundRect(6, 14, ww - 12, wh - 8, 44);
    ctx.fill();
    ctx.restore();

    // 2. ステージ下部の立体厚みベゼル（温かなアンバーゴールド）
    const rimSideGrad = ctx.createLinearGradient(0, 6, 0, wh);
    rimSideGrad.addColorStop(0, '#ffd859');
    rimSideGrad.addColorStop(0.55, '#e89c17');
    rimSideGrad.addColorStop(1, '#bd720a');
    ctx.fillStyle = rimSideGrad;
    ctx.beginPath();
    ctx.roundRect(4, 10, ww - 8, wh - 12, 44);
    ctx.fill();

    // 3. すっきりしたゴールド外枠（点滅ランプなし・光沢ハイライト付き）
    const rimTopGrad = ctx.createLinearGradient(0, 4, 0, wh - 8);
    rimTopGrad.addColorStop(0, '#ffe885');
    rimTopGrad.addColorStop(0.35, '#ffca3a');
    rimTopGrad.addColorStop(1, '#e09114');
    ctx.fillStyle = rimTopGrad;
    ctx.beginPath();
    ctx.roundRect(4, 4, ww - 8, wh - 14, 42);
    ctx.fill();

    // 外周ソフト白ハイライト
    ctx.strokeStyle = 'rgba(255, 252, 232, 0.88)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(6, 6, ww - 12, wh - 18, 40);
    ctx.stroke();

    // 4. 明るいクリーム・スタジオ床パネル（枠幅をスリム化してプレイ可能面積も拡大！）
    const pad = 20;
    const floorGrad = ctx.createRadialGradient(
      ww * 0.5, wh * 0.44, 30,
      ww * 0.5, wh * 0.5, Math.max(ww, wh) * 0.58
    );
    floorGrad.addColorStop(0, '#fffdf5');
    floorGrad.addColorStop(0.62, '#fff5de');
    floorGrad.addColorStop(1, '#f3e1bc');
    ctx.fillStyle = floorGrad;
    ctx.beginPath();
    ctx.roundRect(pad, pad, ww - pad * 2, wh - pad * 2 - 4, 30);
    ctx.fill();

    // 内側ゴールド段差トリム
    ctx.strokeStyle = 'rgba(214, 150, 38, 0.42)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(pad + 1, pad + 1, ww - pad * 2 - 2, wh - pad * 2 - 6, 29);
    ctx.stroke();

    // さりげないスタジオ床の同心スポット円（キャラを邪魔しない極薄ライン）
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad + 3, pad + 3, ww - pad * 2 - 6, wh - pad * 2 - 10, 27);
    ctx.clip();
    ctx.strokeStyle = 'rgba(232, 184, 96, 0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(ww * 0.5, wh * 0.5, Math.min(390, ww * 0.35), Math.min(340, wh * 0.34), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(ww * 0.5, wh * 0.5, Math.min(230, ww * 0.21), Math.min(200, wh * 0.20), 0, 0, Math.PI * 2);
    ctx.stroke();
    // 上方からの昼スタジオ・ソフトスポットライト
    const spot = ctx.createRadialGradient(ww * 0.5, 90, 12, ww * 0.5, wh * 0.45, Math.max(360, Math.max(ww, wh) * 0.52));
    spot.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    spot.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(pad, pad, ww - pad * 2, wh - pad * 2);
    ctx.restore();
  }

  /**
   * 案AプレイヤーHUD（★キラッと光る獲得演出＋「★ +1!!」ポップ付き）＋ 案B中央ゴールドTV「TARGET」モニター
   */
  drawArcadeHUD(ctx, view, now) {
    const { cssW, isCompact, isLandscapePhone, hudTopY, hudCardH, tvMonitorH } = view;
    const appSt = getAppSettings();

    const centerW = isCompact ? (cssW <= 340 ? 92 : 102) : (isLandscapePhone ? 116 : 146);
    const sideOuterMargin = isCompact ? 6 : Math.max(88, Math.floor(cssW * 0.08));
    const maxCardW = Math.floor((cssW - centerW - sideOuterMargin * 2 - (isCompact ? 12 : 36)) / 2);
    const cardW = isCompact
      ? Math.max(96, Math.min(134, maxCardW))
      : Math.max(150, Math.min(244, maxCardW));
    const leftX = isCompact
      ? Math.max(6, Math.floor(cssW / 2 - centerW / 2 - 6 - cardW))
      : Math.max(sideOuterMargin, Math.floor(cssW / 2 - centerW / 2 - 22 - cardW));
    const rightX = cssW - leftX - cardW;

    const scoreFx = (this.scorePopFx && now - this.scorePopFx.born < this.scorePopFx.dur)
      ? this.scorePopFx
      : null;

    // --- 案Aスタイル：明るく清潔な角丸カラープレイヤーカード ---
    const drawPlayerCard = (x, dispName, wins, isP1) => {
      const y = hudTopY + Math.round((tvMonitorH - hudCardH) * 0.35);
      const isWinnerCard = Boolean(scoreFx && ((isP1 && scoreFx.winnerKey === 'p1') || (!isP1 && scoreFx.winnerKey === 'p2')));
      const fxP = isWinnerCard ? Math.max(0, Math.min(1, (now - scoreFx.born) / scoreFx.dur)) : 0;

      ctx.save();

      // 柔らかいドロップシャドウ（獲得時は温かなゴールド光彩をうっすら添える）
      ctx.fillStyle = isWinnerCard
        ? `rgba(255, 210, 56, ${(0.55 * (1 - fxP * 0.65)).toFixed(3)})`
        : (isP1 ? 'rgba(10, 74, 150, 0.28)' : 'rgba(155, 16, 70, 0.28)');
      ctx.beginPath();
      ctx.roundRect(x - (isWinnerCard ? 3 : 0), y + (isWinnerCard ? 0 : 4), cardW + (isWinnerCard ? 6 : 0), hudCardH + (isWinnerCard ? 6 : 0), 19);
      ctx.fill();

      // カード本体グラデーション
      const grad = ctx.createLinearGradient(x, y, x, y + hudCardH);
      if (isP1) {
        grad.addColorStop(0, '#38b6ff');
        grad.addColorStop(1, '#127be2');
      } else {
        grad.addColorStop(0, '#ff5c93');
        grad.addColorStop(1, '#d82564');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, hudCardH, 18);
      ctx.fill();

      // 上部グロスハイライト
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.beginPath();
      ctx.roundRect(x + 4, y + 3, cardW - 8, hudCardH * 0.36, [14, 14, 8, 8]);
      ctx.fill();

      // 清潔な太め白フレーム（獲得直後はゴールド枠フラッシュ）
      ctx.strokeStyle = (isWinnerCard && fxP < 0.55) ? '#ffe047' : '#ffffff';
      ctx.lineWidth = isCompact ? 2.6 : 3.2;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, hudCardH, 18);
      ctx.stroke();

      // 丸アバター（白リング付き・黒トゲなし）
      const avSz = isCompact ? (cssW <= 340 ? 30 : 34) : (isLandscapePhone ? 34 : 44);
      const avPad = isCompact ? 5 : 9;
      const avX = isP1 ? (x + avPad) : (x + cardW - avSz - avPad);
      const avY = y + (hudCardH - avSz) / 2;
      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        isP1 ? this.p1Fighter : this.p2Fighter,
        false
      );
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(avX + avSz / 2, avY + avSz / 2, avSz / 2 + 1.5, 0, Math.PI * 2);
      ctx.fill();
      if (this.isDrawableReady(avInfo.img)) {
        drawAvatarInsideRect(ctx, avInfo, avX + 1, avY + 1, avSz - 2, avSz - 2, avSz);
      }
      ctx.strokeStyle = isP1 ? '#0e62ba' : '#a8184d';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(avX + avSz / 2, avY + avSz / 2, avSz / 2 + 1, 0, Math.PI * 2);
      ctx.stroke();

      // プレイヤー名（読みやすいソフトドロップシャドウ付き白文字）
      const textX = isP1 ? (avX + avSz + (isCompact ? 6 : 10)) : (x + (isCompact ? 7 : 10));
      const textW = Math.max(28, cardW - avSz - avPad - (isCompact ? 13 : 20));
      const labelName = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      const nameFontPx = isCompact ? 11.5 : (isLandscapePhone ? 12.5 : 15);
      ctx.font = `900 ${nameFontPx}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.textBaseline = 'alphabetic';
      const nx = isP1 ? textX : (textX + textW);
      const ny = y + (isCompact ? 21 : (isLandscapePhone ? 20 : 26));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
      ctx.fillText(labelName, nx, ny + 1.6, textW);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(labelName, nx, ny, textW);

      // 案A風の勝利スターピル（枠内に確実に収容・5本先取×320pxでも干渉ゼロ）
      const pillH = isCompact ? 19 : (isLandscapePhone ? 18 : 23);
      const pillY = y + hudCardH - pillH - (isCompact ? 7 : 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.beginPath();
      ctx.roundRect(textX, pillY, textW, pillH, pillH / 2);
      ctx.fill();

      const baseStarR = isCompact ? 5.6 : (isLandscapePhone ? 5.6 : 7.4);
      const baseStarGap = isCompact ? 13 : (isLandscapePhone ? 14 : 18);
      const innerPad = isCompact ? 4 : 6;
      const availSpan = Math.max(18, textW - innerPad * 2);
      const starGap = this.targetWins > 1
        ? Math.min(baseStarGap, Math.floor((availSpan - baseStarR * 1.8) / (this.targetWins - 1)))
        : baseStarGap;
      const starR = Math.min(baseStarR, Math.max(3.6, starGap * 0.45));
      const sy = pillY + pillH / 2;

      for (let i = 0; i < this.targetWins; i++) {
        const sx = isP1
          ? textX + innerPad + starR + i * starGap
          : (textX + textW - innerPad) - starR - (this.targetWins - 1 - i) * starGap;
        const filled = i < wins;
        const isJustEarned = isWinnerCard && i === scoreFx.starIndex;

        ctx.save();
        ctx.translate(sx, sy);

        // 案B採用：獲得した☆がキラッと光るゴールド閃き＆拡大ポップ演出！
        if (isJustEarned) {
          const glowFade = Math.max(0, 1 - fxP);
          const popScale = fxP < 0.25
            ? (0.55 + EASINGS.easeOutBack(fxP / 0.25) * 1.20)
            : (1.75 - Math.min(1, (fxP - 0.25) / 0.35) * 0.75);

          // ソフトゴールド光輪
          const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, starR * 3.4);
          rg.addColorStop(0, `rgba(255, 250, 175, ${(0.95 * glowFade).toFixed(3)})`);
          rg.addColorStop(0.55, `rgba(255, 206, 48, ${(0.55 * glowFade).toFixed(3)})`);
          rg.addColorStop(1, 'rgba(255, 206, 48, 0)');
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(0, 0, starR * 3.4, 0, Math.PI * 2);
          ctx.fill();

          // 8方向キラッと光線（回転しながらシュッと広がる！）
          ctx.save();
          ctx.rotate(fxP * 1.2);
          ctx.strokeStyle = `rgba(255, 252, 210, ${(0.95 * glowFade).toFixed(3)})`;
          ctx.lineWidth = isCompact ? 1.8 : 2.3;
          for (let rIdx = 0; rIdx < 8; rIdx++) {
            const ang = (rIdx * Math.PI) / 4;
            const len0 = starR * (0.9 + fxP * 0.6);
            const len1 = starR * ((rIdx % 2 === 0 ? 2.8 : 1.9) + fxP * 1.4);
            ctx.beginPath();
            ctx.moveTo(Math.cos(ang) * len0, Math.sin(ang) * len0);
            ctx.lineTo(Math.cos(ang) * len1, Math.sin(ang) * len1);
            ctx.stroke();
          }
          ctx.restore();

          ctx.scale(popScale, popScale);
        }

        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? starR : starR * 0.46;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = isJustEarned && fxP < 0.22 ? '#ffffff' : (filled ? '#ffe047' : 'rgba(255, 255, 255, 0.26)');
        ctx.fill();
        if (filled) {
          ctx.strokeStyle = '#c27803';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 案B採用：勝者HUD直下の「★ +1!!」ポップバッジ（スター飛行なし・スッキリ直感加点表示！）
      if (isWinnerCard) {
        const badgeAlpha = fxP > 0.78 ? Math.max(0, (1 - fxP) / 0.22) : Math.min(1, fxP / 0.14);
        const badgeScale = fxP < 0.22 ? (0.45 + EASINGS.easeOutBack(fxP / 0.22) * 0.58) : 1.0;
        const floatY = (y + hudCardH + (isCompact ? 6 : 8)) - Math.min(6, fxP * 8);
        const bw = isCompact ? 66 : 82;
        const bh = isCompact ? 22 : 26;
        const bx = x + cardW / 2;

        ctx.save();
        ctx.globalAlpha = badgeAlpha;
        ctx.translate(bx, floatY);
        ctx.scale(badgeScale, badgeScale);
        ctx.fillStyle = isP1 ? '#0e7be0' : '#d82564';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2);
        ctx.fill();
        ctx.stroke();

        ctx.font = `900 ${isCompact ? 12 : 14.5}px "M PLUS Rounded 1c", sans-serif`;
        ctx.fillStyle = '#ffe047';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★ +1!!', 0, 0.5);
        ctx.restore();
      }

      ctx.restore();
    };

    drawPlayerCard(leftX, this.p1Name, this.p1Wins, true);
    drawPlayerCard(rightX, this.p2Name, this.p2Wins, false);

    // --- 案Bスタイル：中央ゴールドTV「TARGET」モニター（HUMAN TOYBOX文字なし！） ---
    const mx = cssW / 2 - centerW / 2;
    const my = hudTopY;
    const mh = tvMonitorH;
    ctx.save();

    // モニター下のドロップシャドウ
    ctx.fillStyle = 'rgba(24, 92, 148, 0.26)';
    ctx.beginPath();
    ctx.roundRect(mx, my + 4, centerW, mh, 18);
    ctx.fill();

    // 立体ゴールドTVフレーム
    const tvGrad = ctx.createLinearGradient(mx, my, mx, my + mh);
    tvGrad.addColorStop(0, '#ffe474');
    tvGrad.addColorStop(0.5, '#f6b823');
    tvGrad.addColorStop(1, '#d3840e');
    ctx.fillStyle = tvGrad;
    ctx.beginPath();
    ctx.roundRect(mx, my, centerW, mh, 18);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(mx, my, centerW, mh, 18);
    ctx.stroke();

    // 内側の明るいモニター画面（キャラがパッと見分けやすいクリームホワイト）
    const inset = isCompact ? 6 : 8;
    const scrX = mx + inset;
    const scrY = my + (isCompact ? 11 : 13);
    const scrW = centerW - inset * 2;
    const scrH = mh - (isCompact ? 20 : 24);
    const scrGrad = ctx.createLinearGradient(scrX, scrY, scrX, scrY + scrH);
    scrGrad.addColorStop(0, '#ffffff');
    scrGrad.addColorStop(1, '#eef9ff');
    ctx.fillStyle = scrGrad;
    ctx.beginPath();
    ctx.roundRect(scrX, scrY, scrW, scrH, 11);
    ctx.fill();
    ctx.strokeStyle = 'rgba(180, 110, 10, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // ターゲットキャラ本体を中央画面に鮮明表示
    const tSrc = getFighterDrawable(this.targetFighter, false);
    if (this.isDrawableReady(tSrc)) {
      const imgSz = Math.min(scrW - 8, scrH - 4);
      ctx.drawImage(tSrc, cssW / 2 - imgSz / 2, scrY + (scrH - imgSz) / 2, imgSz, imgSz);
    }

    // さりげないTVガラス光沢
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(scrX, scrY, scrW, scrH, 11);
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    ctx.moveTo(scrX, scrY);
    ctx.lineTo(scrX + scrW * 0.48, scrY);
    ctx.lineTo(scrX + scrW * 0.18, scrY + scrH);
    ctx.lineTo(scrX, scrY + scrH);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 上部「TARGET」バッジピル（案Bデザイン）
    const pillW = Math.min(centerW - 14, isCompact ? 74 : 90);
    const pillH = isCompact ? 15 : 17;
    const pillX = cssW / 2 - pillW / 2;
    const pillY = my - 4;
    const badgeGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
    badgeGrad.addColorStop(0, '#ff5b6c');
    badgeGrad.addColorStop(1, '#e02840');
    ctx.fillStyle = badgeGrad;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = `900 ${isCompact ? 9 : 10.5}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TARGET', cssW / 2, pillY + pillH / 2 + 0.5);

    // 下部コンパクト経過タイマーバッジ（お題ポップ中・READY中は 0:00 停止）
    const introActive = this.isRoundIntroActive(now);
    const elapsedSec = (this.readyLocked || introActive)
      ? 0
      : (this.inRoundReveal ? this.roundElapsedFrozenSec : Math.max(0, (now - (this.roundStartedAt || now)) / 1000));
    const secInt = Math.min(599, Math.floor(elapsedSec));
    const mm = Math.floor(secInt / 60);
    const ss = String(secInt % 60).padStart(2, '0');
    const timeStr = `R${Math.max(1, this.roundNum)}  ${mm}:${ss}`;
    const tPillW = Math.min(centerW - 12, isCompact ? 74 : 90);
    const tPillH = isCompact ? 15 : 17;
    const tPillX = cssW / 2 - tPillW / 2;
    const tPillY = my + mh - tPillH + 3;
    ctx.fillStyle = '#fff9e6';
    ctx.strokeStyle = '#d3840e';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(tPillX, tPillY, tPillW, tPillH, tPillH / 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = `900 ${isCompact ? 8.8 : 10.2}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#7c4700';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeStr, cssW / 2, tPillY + tPillH / 2 + 0.5);

    ctx.restore();
  }

  /**
   * ラウンドごとのお題全面ポップ演出（「ROUND X / 次のお題はコレ!!」＋巨大ターゲット表示）
   */
  drawRoundIntroPop(ctx, view, now) {
    const intro = this.roundIntro;
    if (!intro) return;
    const el = now - intro.born;
    if (el < 0 || el >= intro.dur) {
      if (el >= intro.dur) this.roundIntro = null;
      return;
    }

    const p = el / intro.dur;
    let sc = 1.0;
    let alpha = 1.0;
    if (p < 0.14) {
      sc = 0.48 + EASINGS.easeOutBack(p / 0.14) * 0.52;
      alpha = Math.min(1, p / 0.08);
    } else if (p > 0.88) {
      const outP = (p - 0.88) / 0.12;
      sc = 1.0 + outP * 0.08;
      alpha = Math.max(0, 1 - outP);
    }

    const stageCx = view.originX + (view.worldW * view.scale) * 0.5;
    const stageCy = view.originY + (view.worldH * view.scale) * 0.5;
    const cardW = view.isLandscapePhone
      ? Math.min(view.cssW * 0.54, 330)
      : (view.isCompact ? Math.min(view.cssW - 36, 290) : Math.min(view.cssW * 0.52, 400));
    const cardH = view.isLandscapePhone
      ? Math.min(view.cssH - view.hudSafeBottomPx - 20, 238)
      : (view.isCompact ? 310 : 356);

    ctx.save();
    // ステージ内側に丸角フォーカスベール（上空やHUDに横切れ線を出さず、お題カードがパッと主役に！）
    const sx = view.originX + 18 * view.scale;
    const sy = view.originY + 18 * view.scale;
    const sw = (view.worldW - 36) * view.scale;
    const sh = (view.worldH - 40) * view.scale;
    ctx.fillStyle = `rgba(15, 41, 74, ${(0.34 * alpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.roundRect(sx, sy, sw, sh, Math.max(12, 28 * view.scale));
    ctx.fill();

    ctx.globalAlpha = alpha;
    ctx.translate(stageCx, stageCy);
    ctx.scale(sc, sc);

    // ドロップシャドウ
    ctx.fillStyle = 'rgba(15, 41, 74, 0.28)';
    ctx.beginPath();
    ctx.roundRect(-cardW / 2, -cardH / 2 + 8, cardW, cardH, 28);
    ctx.fill();

    // ゴールド外枠カード
    const frameGrad = ctx.createLinearGradient(0, -cardH / 2, 0, cardH / 2);
    frameGrad.addColorStop(0, '#ffe885');
    frameGrad.addColorStop(0.5, '#ffca3a');
    frameGrad.addColorStop(1, '#e09114');
    ctx.fillStyle = frameGrad;
    ctx.beginPath();
    ctx.roundRect(-cardW / 2, -cardH / 2, cardW, cardH, 28);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.stroke();

    // 内側の明るいホワイトステージ
    const pad = 12;
    const innerW = cardW - pad * 2;
    const innerH = cardH - pad * 2;
    const inGrad = ctx.createLinearGradient(0, -innerH / 2, 0, innerH / 2);
    inGrad.addColorStop(0, '#ffffff');
    inGrad.addColorStop(1, '#fff6df');
    ctx.fillStyle = inGrad;
    ctx.beginPath();
    ctx.roundRect(-innerW / 2, -innerH / 2, innerW, innerH, 20);
    ctx.fill();

    // 上部「ROUND X」コーラルレッドバッジ
    const rBadgeW = view.isCompact ? 124 : 152;
    const rBadgeH = view.isLandscapePhone ? 26 : 32;
    const rBadgeY = -cardH / 2 - rBadgeH * 0.42;
    const rbGrad = ctx.createLinearGradient(0, rBadgeY, 0, rBadgeY + rBadgeH);
    rbGrad.addColorStop(0, '#ff5b6c');
    rbGrad.addColorStop(1, '#e02840');
    ctx.fillStyle = rbGrad;
    ctx.beginPath();
    ctx.roundRect(-rBadgeW / 2, rBadgeY, rBadgeW, rBadgeH, rBadgeH / 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.font = `900 ${view.isLandscapePhone ? 13 : 15}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`ROUND ${intro.roundNum}`, 0, rBadgeY + rBadgeH / 2 + 0.5);

    // メイン見出し：「今回のお題はコレ!!」／「次のお題はコレ!!」
    const headTxt = intro.roundNum <= 1 ? t('今回のお題はコレ!!', 'FIND THIS TARGET!!') : t('次のお題はコレ!!', 'NEXT TARGET!!');
    const headY = -innerH / 2 + (view.isLandscapePhone ? 28 : 38);
    ctx.font = `900 ${view.isLandscapePhone ? 19 : (view.isCompact ? 20 : 25)}px "M PLUS Rounded 1c", sans-serif`;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeText(headTxt, 0, headY);
    ctx.fillStyle = '#d95b00';
    ctx.fillText(headTxt, 0, headY);

    // 中央スポット円＋巨大ターゲットキャラ
    const circleY = view.isLandscapePhone ? 6 : 8;
    const circleR = view.isLandscapePhone ? 66 : (view.isCompact ? 86 : 102);
    const spotG = ctx.createRadialGradient(0, circleY, 10, 0, circleY, circleR);
    spotG.addColorStop(0, '#fffdf0');
    spotG.addColorStop(0.65, '#ffeaa0');
    spotG.addColorStop(1, 'rgba(255, 224, 118, 0.15)');
    ctx.fillStyle = spotG;
    ctx.beginPath();
    ctx.arc(0, circleY, circleR, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 176, 36, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const tSrc = getFighterDrawable(intro.fighter || this.targetFighter, false);
    if (this.isDrawableReady(tSrc)) {
      const imgSz = circleR * 1.72;
      ctx.drawImage(tSrc, -imgSz / 2, circleY - imgSz / 2, imgSz, imgSz);
    }

    // 下部サブヒントピル
    const footY = innerH / 2 - (view.isLandscapePhone ? 18 : 24);
    const footW = innerW - 24;
    const footH = view.isLandscapePhone ? 24 : 30;
    ctx.fillStyle = '#0ea5e9';
    ctx.beginPath();
    ctx.roundRect(-footW / 2, footY - footH / 2, footW, footH, footH / 2);
    ctx.fill();
    ctx.font = `900 ${view.isLandscapePhone ? 11.5 : (view.isCompact ? 12 : 14)}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(t('同じ向き・色・形の1体を早押しタップ！', 'TAP THE EXACT MATCH FAST!'), 0, footY + 0.5, footW - 16);

    ctx.restore();
  }

  /**
   * 案Aスタイル：発見キャラ上部の「勝者プレイヤー名バッジ ＋ FOUND!」ポップ演出
   */
  drawFoundCallout(ctx, spotEnt, now) {
    if (!spotEnt) return;
    const fx = this.foundFx;
    const elapsed = fx ? Math.max(0, now - fx.born) : 250;
    const popT = Math.min(1, elapsed / 260);
    const scalePop = 0.55 + EASINGS.easeOutBack(popT) * 0.48;
    const ww = this.worldW || WORLD_W_BASE;
    const calloutX = Math.max(96, Math.min(ww - 96, spotEnt.x));
    const calloutY = Math.max(88, spotEnt.y - 68);
    const isP1Win = (fx?.winnerKey || 'p1') === 'p1';
    const winnerName = fx?.winnerName || (isP1Win ? this.p1Name : this.p2Name);

    ctx.save();
    ctx.translate(calloutX, calloutY);
    ctx.scale(scalePop, scalePop);

    // 1. FOUND! の真上に勝者プレイヤー名バッジ（青1P / ピンクCPU・2P）
    ctx.font = '900 16px "M PLUS Rounded 1c", sans-serif';
    const nameW = Math.max(86, Math.min(168, ctx.measureText(winnerName).width + 26));
    const nameH = 26;
    const nameY = -36;
    ctx.fillStyle = isP1Win ? '#0e82e8' : '#e02464';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-nameW / 2, nameY - nameH / 2, nameW, nameH, nameH / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(winnerName, 0, nameY + 0.5, nameW - 14);

    // 2. 放射状の温かなアクセント線（左右斜め）
    const tickAngles = [-2.65, -2.25, -0.89, -0.49];
    ctx.strokeStyle = '#ff9f1c';
    ctx.lineWidth = 3.2;
    for (const a of tickAngles) {
      const r0 = 56;
      const r1 = 68 + Math.sin(elapsed * 0.014 + a) * 2.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.45);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1 * 0.45);
      ctx.stroke();
    }

    // 3. ポップな「FOUND!」ロゴ（白縁＋温かなオレンジゴールド、黒ベタ縁なし）
    ctx.font = '900 30px "Lilita One", "M PLUS Rounded 1c", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8.5;
    ctx.strokeText('FOUND!', 0, 0);
    ctx.strokeStyle = '#d96b00';
    ctx.lineWidth = 3.5;
    ctx.strokeText('FOUND!', 0, 0);
    const fg = ctx.createLinearGradient(0, -14, 0, 14);
    fg.addColorStop(0, '#fff49c');
    fg.addColorStop(0.5, '#ffc82e');
    fg.addColorStop(1, '#ff8811');
    ctx.fillStyle = fg;
    ctx.fillText('FOUND!', 0, 0);
    ctx.restore();
  }

  /**
   * オーバーレイ層（HUD・お題全面ポップ・FOUND!＋勝者名・お手つき残り秒数バナー・スタンプ）
   */
  renderOverlayContent(ctx, view, now, camSample, isRevealing, activeSpotEnt) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    const ww = view.worldW || WORLD_W_BASE;
    const wh = view.worldH || WORLD_H_MIN;

    // ワールド座標系の前面テキスト＆ピル
    ctx.save();
    if (camSample.active) {
      ctx.translate(view.cssW / 2 + camSample.x, view.cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-view.cssW / 2, -view.cssH / 2);
    }
    ctx.translate(view.originX, view.originY);
    ctx.scale(view.scale, view.scale);

    // 案A「勝者プレイヤー名 ＋ FOUND!」呼び出し（実況と被る文章リボンなし！）
    if (isRevealing && activeSpotEnt) {
      this.drawFoundCallout(ctx, activeSpotEnt, now);
    }

    // お手つきフリーズピル（厳密1.0秒カウントダウン＋進捗バー付き！）
    const drawFreezeBanner = (yPos, prefixText, untilMs) => {
      const remainMs = Math.max(0, untilMs - now);
      const remainSec = Math.max(0.1, remainMs / 1000).toFixed(1);
      const ratio = Math.max(0, Math.min(1, remainMs / FREEZE_DUR_MS));
      const boxW = Math.min(480, ww - 220);
      const boxX = (ww - boxW) / 2;
      const boxH = 52;
      const boxY = yPos - boxH / 2;
      ctx.save();
      ctx.fillStyle = 'rgba(225, 29, 72, 0.94)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 26);
      ctx.fill();
      ctx.stroke();

      ctx.font = '900 17.5px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#fff9db';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t(`${prefixText} 残り ${remainSec}秒`, `${prefixText} ${remainSec}s LEFT`), ww / 2, boxY + 21, boxW - 28);

      // 下部の残り時間バー
      const barW = boxW - 52;
      const barX = (ww - barW) / 2;
      const barY = boxY + boxH - 12;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, 5.5, 3);
      ctx.fill();
      ctx.fillStyle = '#ffe047';
      ctx.beginPath();
      ctx.roundRect(barX, barY, Math.max(6, barW * ratio), 5.5, 3);
      ctx.fill();
      ctx.restore();
    };
    if (this.isLocal2P) {
      if (now < this.p1FreezeUntil) drawFreezeBanner(76, t(`${this.p1Name} お手つき!!`, `${this.p1Name} WRONG TAP!`), this.p1FreezeUntil);
      if (now < this.p2FreezeUntil) drawFreezeBanner(wh - 64, t(`${this.p2Name} お手つき!!`, `${this.p2Name} WRONG TAP!`), this.p2FreezeUntil);
    } else if (now < this.freezeUntil) {
      drawFreezeBanner(wh - 66, t('お手つきフリーズ中!!', 'WRONG TAP! FROZEN'), this.freezeUntil);
    }

    // リアクションスタンプ吹き出し
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    this.emoteBubbles.forEach((b) => {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const isP1 = b.actor === 'p1';
      const who = isP1 ? this.p1Name : this.p2Name;
      const col = isP1 ? '#127be2' : '#d82564';
      const bx = isP1 ? 174 : ww - 174;
      const by = wh - 52 - Math.min(16, p * 22);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 16.5px "M PLUS Rounded 1c", sans-serif';
      const label = `${who}：${b.text}`;
      const tw = Math.min(280, Math.max(120, ctx.measureText(label).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -20, tw, 40, 20);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1, tw - 18);
      ctx.restore();
    });

    ctx.restore();

    // 上部 案AプレイヤーHUD（★キラッ＆「★+1!!」付き） ＋ 案BゴールドTV TARGETモニター
    this.drawArcadeHUD(ctx, view, now);

    // ラウンドごとの「次のお題はコレ!!」全面ポップ演出
    if (!this.readyLocked && !this.finished && this.isRoundIntroActive(now)) {
      this.drawRoundIntroPop(ctx, view, now);
    }
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const ww = view.worldW || WORLD_W_BASE;
    const wh = view.worldH || WORLD_H_MIN;
    const ctx = this.ctx;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    // 1. 案B 昼バラエティスタジオ背景
    this.drawStudioBackdrop(ctx, view, now);

    // 2. 群衆ステージ（ワールド座標系）
    ctx.save();
    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(view.cssW / 2 + camSample.x, view.cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-view.cssW / 2, -view.cssH / 2);
    }
    ctx.translate(view.originX, view.originY);
    ctx.scale(view.scale, view.scale);

    // 案B すっきりゴールド枠スタジオステージ床（ランプ点滅なし！）
    this.drawStudioStageDeck(ctx, ww, wh);

    const isRevealing = this.inRoundReveal || now < this.roundRevealUntil;
    const isIntroPop = this.isRoundIntroActive(now);
    const appSt = getAppSettings();
    const activeSpotEnt = this.foundEntity || this.realEntity;

    // ローカル2P対戦のエリア区切りバー（上1P／下2P）
    if (this.isLocal2P) {
      ctx.save();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.42)';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.moveTo(28, wh / 2);
      ctx.lineTo(ww - 28, wh / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff9e6';
      ctx.strokeStyle = '#e59916';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(ww / 2 - 114, wh / 2 - 13, 228, 26, 13);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 12px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#7c4700';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`▲ ${this.p1Name} ／ ▼ ${this.p2Name}`, ww / 2, wh / 2 + 0.5);
      ctx.restore();
    }

    // READY/GO 中 ＆ お題全面ポップ中は群衆を伏せてフライング先探しを完全防止！
    if (this.readyLocked || isIntroPop) {
      ctx.save();
      ctx.fillStyle = 'rgba(245, 184, 46, 0.06)';
      ctx.beginPath();
      ctx.roundRect(26, 26, ww - 52, wh - 56, 26);
      ctx.fill();
      ctx.restore();
    } else {
      // 案Aスタイル：発見時の足元ゴールドオーラリング（2Dフォールバック＋PixiJS下地としても機能）
      if (isRevealing && activeSpotEnt) {
        const el = this.foundFx ? Math.max(0, now - this.foundFx.born) : 250;
        const pulse = 1 + Math.sin(el * 0.014) * 0.08;
        ctx.save();
        ctx.translate(activeSpotEnt.x, activeSpotEnt.y + 18);
        const auraG = ctx.createRadialGradient(0, 0, 8, 0, 0, 66 * pulse);
        auraG.addColorStop(0, 'rgba(255, 232, 102, 0.65)');
        auraG.addColorStop(0.55, 'rgba(255, 190, 40, 0.32)');
        auraG.addColorStop(1, 'rgba(255, 190, 40, 0)');
        ctx.fillStyle = auraG;
        ctx.beginPath();
        ctx.ellipse(0, 0, 68 * pulse, 44 * pulse, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255, 212, 59, 0.92)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(0, 0, 50 * pulse, 30 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 248, 196, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 0, 36 * pulse, 21 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const targetDrawable = getFighterDrawable(this.targetFighter, false);
      const tintedMono = this.getTintedSprite(targetDrawable, 'mono');
      const tintedGold = this.getTintedSprite(targetDrawable, 'gold');
      // スマホでも表情や変装がクッキリ判別できる大サイズ（旧 74 / 90 → 96 / 124）
      const baseSz = this.isLocal2P ? 96 : 124;

      // Y座標ソートで奥→手前へ自然に重なり（発見キャラは最前面！）
      const drawOrder = [...this.crowd].sort((a, b) => {
        if (isRevealing) {
          if (a === activeSpotEnt) return 1;
          if (b === activeSpotEnt) return -1;
        }
        return a.y - b.y;
      });

      drawOrder.forEach((c) => {
        const isFoundTarget = isRevealing && c === activeSpotEnt;
        const isGhost = c.fakeType === 'ghost_fade';
        const baseAlpha = (isRevealing && !isFoundTarget) ? 0.22 : (isGhost ? 0.44 : 1.0);
        ctx.globalAlpha = baseAlpha;

        let src = getFighterDrawable(c.fighter, false);
        if (c.fakeType === 'tint_mono' && tintedMono) src = tintedMono;
        else if (c.fakeType === 'tint_gold' && tintedGold) src = tintedGold;
        if (!this.isDrawableReady(src)) return;

        // 足元のやわらかい接地影（おばけは薄水色オーラ、通常は接地影）
        ctx.save();
        if (isGhost) {
          const gHalo = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, baseSz * 0.48);
          gHalo.addColorStop(0, 'rgba(186, 230, 253, 0.55)');
          gHalo.addColorStop(1, 'rgba(186, 230, 253, 0)');
          ctx.fillStyle = gHalo;
          ctx.beginPath();
          ctx.arc(c.x, c.y, baseSz * 0.48, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = isFoundTarget ? 'rgba(217, 119, 6, 0.26)' : 'rgba(120, 82, 32, 0.17)';
          ctx.beginPath();
          ctx.ellipse(c.x, c.y + baseSz * 0.40, baseSz * (isFoundTarget ? 0.36 : 0.28), baseSz * 0.11, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        ctx.save();
        const bobAmp = isGhost ? 5.5 : 3.0;
        const bob = appSt.reduceFlash ? 0 : Math.sin(now * (isGhost ? 0.005 : 0.008) + c.phase) * bobAmp;
        const foundBounce = isFoundTarget && this.foundFx
          ? -Math.abs(Math.sin(((now - this.foundFx.born) / 360) * Math.PI)) * 12
          : 0;
        ctx.translate(c.x, c.y + bob + foundBounce);

        if (c.fakeType === 'upside_down') {
          ctx.rotate(Math.PI);
        } else if (c.fakeType === 'squished') {
          ctx.scale(1.36, 0.62);
        } else if (c.fakeType === 'spin_top') {
          const rotSpd = appSt.reduceFlash ? 0.65 : (now * 0.0082 * (c.spinDir || 1) + c.phase);
          ctx.rotate(rotSpd);
        }

        const sz = isFoundTarget ? (baseSz + 24) : baseSz;
        ctx.drawImage(src, -sz / 2, -sz / 2, sz, sz);

        // 案① バラエティ変装小物（パーティ帽＋サングラス＋ヒゲ ／ ピエロ鼻＋サングラス）
        if (c.fakeType === 'disguise_party' || c.fakeType === 'disguise_shades') {
          this.drawDisguiseAccessories(ctx, c.fighter, sz, c.fakeType);
        }

        // 色覚サポートモード：色違い系に判別用破線リングを添える
        if ((c.fakeType === 'tint_mono' || c.fakeType === 'tint_gold') && appSt.colorblindAssist) {
          ctx.strokeStyle = c.fakeType === 'tint_gold' ? '#ca8a04' : '#475569';
          ctx.lineWidth = 3;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, sz * 0.44, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();

        if (c.poofAt && now - c.poofAt < 700) {
          const pp = (now - c.poofAt) / 700;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - pp * 0.85);
          ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 4.5;
          ctx.fillStyle = '#e11d48';
          ctx.textAlign = 'center';
          ctx.strokeText(t('✕ ニセモノ!', '✕ FAKE!'), c.x, c.y - 44 - pp * 10);
          ctx.fillText(t('✕ ニセモノ!', '✕ FAKE!'), c.x, c.y - 44 - pp * 10);
          ctx.restore();
        }
      });
    }
    ctx.globalAlpha = 1.0;

    // 案A 発見コンフェッティ＆キラ星パーティクル
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    for (const pt of this.particles) {
      const p = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.14;
      pt.vx *= 0.985;
      pt.rot = (pt.rot || 0) + (pt.vRot || 0.12);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - Math.pow(p, 1.8));
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      if (pt.kind === 'star') {
        const sr = pt.r || 5.5;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = k % 2 === 0 ? sr : sr * 0.42;
          const a = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-(pt.w || 7) * 0.5, -(pt.h || 4.5) * 0.5, pt.w || 7, pt.h || 4.5);
      }
      ctx.restore();
    }

    ctx.restore();

    // 3. PixiJS v8 GPU 合成パイプライン（WebGL利用可能時） or Canvas 2Dフォールバック
    const usePixi = Boolean(
      this.pixiHost &&
      this.pixiHost.ready &&
      !this.pixiHost.contextLost &&
      this.overlayCanvas &&
      this.overlayCtx
    );

    if (usePixi) {
      this.overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
      this.overlayCtx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
      this.renderOverlayContent(this.overlayCtx, view, now, camSample, isRevealing, activeSpotEnt);

      this.pixiHost.syncSize(view.cssW, view.cssH, view.dpr);
      if (this.pixiHost.beginFrame(now)) {
        const baseSp = this.pixiHost.syncCanvasBridge('baseStage', this.canvas, this.pixiHost.layers.bgLayer, 0);
        if (baseSp) baseSp.scale.set(1 / view.dpr, 1 / view.dpr);

        syncFindClonePixiCamera(this.pixiHost, view, camSample);
        renderFindClonePixiVfx(this.pixiHost, this, view, now);

        const hudSp = this.pixiHost.syncCanvasBridge('topOverlay', this.overlayCanvas, this.pixiHost.layers.overlayLayer, 0);
        if (hudSp) hudSp.scale.set(1 / view.dpr, 1 / view.dpr);

        if (this.pixiHost.pixiCanvas && this.pixiHost.pixiCanvas.style.display === 'none') {
          this.pixiHost.pixiCanvas.style.display = 'block';
        }
        this.pixiHost.endAndRender();
      }
    } else {
      if (this.pixiHost?.pixiCanvas && this.pixiHost.pixiCanvas.style.display !== 'none') {
        this.pixiHost.pixiCanvas.style.display = 'none';
      }
      this.renderOverlayContent(ctx, view, now, camSample, isRevealing, activeSpotEnt);
      battleShaderFX.renderFrom2D(this.canvas, now);
    }
  }

  getCaptureCanvas() {
    return this.pixiHost?.getOutputCanvas() || this.canvas;
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    this.pixiHost?.destroy();
    this.pixiHost = null;
    this.timers?.clearAll();
    this.pendingTimers = [];
    this.canvas.removeEventListener('mousedown', this.onDown);
    this.canvas.removeEventListener('touchstart', this.onDown);
    if (this.overlayCanvas) {
      this.overlayCanvas.width = 0;
      this.overlayCanvas.height = 0;
      this.overlayCanvas = null;
      this.overlayCtx = null;
    }
    if (this.tintedSpriteCache) {
      for (const entry of this.tintedSpriteCache.values()) {
        if (entry?.canvas) {
          entry.canvas.width = 0;
          entry.canvas.height = 0;
        }
      }
      this.tintedSpriteCache.clear();
    }
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
