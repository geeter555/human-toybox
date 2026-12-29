import { playSE, playComboChime, playComicFoley, setBgmIntensity, playJingle, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';
import { PixiStageHost } from './pixi_stage.js';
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

const WORLD_W = 720;
const WORLD_H = 620;
const CONFETTI_COLORS = ['#ff5c8a', '#ffd23f', '#2ec4b6', '#38bdf8', '#ff8c42', '#a78bfa'];

// マーキー電球の座標を丸角ステージ外周に沿って等間隔計算（初回のみ生成）
function buildStageBulbs(x, y, w, h, r, count = 42) {
  const straightW = Math.max(0, w - r * 2);
  const straightH = Math.max(0, h - r * 2);
  const arcLen = (Math.PI / 2) * r;
  const total = 2 * straightW + 2 * straightH + 4 * arcLen;
  const pts = [];
  for (let i = 0; i < count; i++) {
    let d = (i / count) * total;
    let px = x + r;
    let py = y;
    if (d < straightW) {
      px = x + r + d;
      py = y;
    } else if ((d -= straightW) < arcLen) {
      const a = -Math.PI / 2 + (d / arcLen) * (Math.PI / 2);
      px = x + w - r + Math.cos(a) * r;
      py = y + r + Math.sin(a) * r;
    } else if ((d -= arcLen) < straightH) {
      px = x + w;
      py = y + r + d;
    } else if ((d -= straightH) < arcLen) {
      const a = (d / arcLen) * (Math.PI / 2);
      px = x + w - r + Math.cos(a) * r;
      py = y + h - r + Math.sin(a) * r;
    } else if ((d -= arcLen) < straightW) {
      px = x + w - r - d;
      py = y + h;
    } else if ((d -= straightW) < arcLen) {
      const a = Math.PI / 2 + (d / arcLen) * (Math.PI / 2);
      px = x + r + Math.cos(a) * r;
      py = y + h - r + Math.sin(a) * r;
    } else if ((d -= arcLen) < straightH) {
      px = x;
      py = y + h - r - d;
    } else {
      d -= straightH;
      const a = Math.PI + (d / Math.max(1, arcLen)) * (Math.PI / 2);
      px = x + r + Math.cos(a) * r;
      py = y + r + Math.sin(a) * r;
    }
    pts.push({ x: px, y: py, idx: i });
  }
  return pts;
}

const STAGE_MARQUEE_BULBS = buildStageBulbs(16, 16, WORLD_W - 32, WORLD_H - 32, 46, 44);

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

    this.p1Wins = 0;
    this.p2Wins = 0;
    this.roundNum = 0;
    this.readyLocked = true;
    this.finished = false;
    this.inRoundReveal = false;
    this.roundRevealUntil = 0;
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
    this.tintedTargetCanvas = null;
    this.tintedTargetSource = null;

    // PixiJS v8 GPU 描画ホスト＋HUD専用オーバーレイキャンバス
    this.overlayCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    this.overlayCtx = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;
    this.pixiHost = new PixiStageHost(canvas, { preloadAssets: FINDCLONE_PIXI_VFX_ASSETS });

    // 昼バラエティスタジオの浮遊コンフェッティ（背景装飾・軽量固定数）
    this.ambientConfetti = Array.from({ length: 18 }, (_, i) => ({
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
    this.targetFighter = this.p1Fighter;
    this.roundWinnerText = '';
    this.cpuSpotTimer = null;
    this.pendingTimers = [];
    this.lastView = null;
    this.lastFrameAt = performance.now();
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();

    this.setupRound();
    this.bindInput();
  }

  isDrawableReady(src) {
    if (!src) return false;
    if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) {
      return Boolean(src.complete && src.naturalWidth > 0);
    }
    return (src.width || 0) > 0 && (src.height || 0) > 0;
  }

  buildPurpleTintedSprite(src) {
    if (!this.isDrawableReady(src)) return null;
    if (this.tintedTargetSource === src && this.tintedTargetCanvas) {
      return this.tintedTargetCanvas;
    }
    try {
      const sz = 128;
      const cv = document.createElement('canvas');
      cv.width = sz;
      cv.height = sz;
      const c = cv.getContext('2d');
      c.drawImage(src, 0, 0, sz, sz);
      // iOS Safari / 旧WebView でも100%動作するピクセル色相シフト（紫〜シアン反転で本物と明確に差別化！）
      const imgData = c.getImageData(0, 0, sz, sz);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 10) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        d[i] = Math.min(255, Math.round(b * 0.72 + r * 0.45 + 48));
        d[i + 1] = Math.max(0, Math.round(g * 0.42 + b * 0.25));
        d[i + 2] = Math.min(255, Math.round(r * 0.65 + g * 0.45 + 88));
      }
      c.putImageData(imgData, 0, 0);
      if (this.tintedTargetCanvas) {
        this.tintedTargetCanvas.width = 0;
        this.tintedTargetCanvas.height = 0;
      }
      this.tintedTargetCanvas = cv;
      this.tintedTargetSource = src;
      return cv;
    } catch (_) {
      return null;
    }
  }

  setupRound() {
    const now = performance.now();
    this.roundNum++;
    this.inRoundReveal = false;
    this.roundRevealUntil = 0;
    this.foundFx = null;
    this.foundEntity = null;
    this.roundStartedAt = this.readyLocked ? 0 : now;
    this.roundElapsedFrozenSec = 0;
    this.roundFlashAt = this.readyLocked ? 0 : now;
    this.crowd = [];
    this.roundWinnerText = '';
    this.targetFighter = (this.roundNum % 2 === 1) ? this.p1Fighter : this.p2Fighter;
    const otherFighter = (this.roundNum % 2 === 1) ? this.p2Fighter : this.p1Fighter;
    const hasDistinctOther = Boolean(otherFighter && otherFighter.id !== this.targetFighter?.id);

    const baseCount = this.crowdMode === 'chaos' ? 28 : 18;
    const decoyCount = Math.min(44, baseCount + this.roundNum * 5);
    const fakeTypes = hasDistinctOther
      ? ['upside_down', 'mirror', 'squished', 'purple_ninja', 'other_char']
      : ['upside_down', 'mirror', 'squished', 'purple_ninja'];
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

    const buildBandCrowd = (ownerKey, minY, maxY, count) => {
      const bandList = [];
      const padY = 52;
      const ySpan = Math.max(40, (maxY - minY) - padY * 2);
      for (let i = 0; i < count; i++) {
        const fType = fakeTypes[i % fakeTypes.length];
        const v = makeVel(spdBase + this.roundNum * 0.42);
        bandList.push({
          id: `${ownerKey}_fake_${i}`,
          lane: ownerKey,
          isReal: false,
          fakeType: fType,
          fighter: fType === 'other_char' ? otherFighter : this.targetFighter,
          x: 84 + this.rng() * (WORLD_W - 168),
          y: minY + padY + this.rng() * ySpan,
          minY: minY + padY,
          maxY: maxY - padY,
          vx: v.vx,
          vy: v.vy,
          phase: this.rng() * Math.PI * 2
        });
      }
      const rv = makeVel(spdBase + 0.2 + this.roundNum * 0.42);
      const realEnt = {
        id: `${ownerKey}_real_target`,
        lane: ownerKey,
        isReal: true,
        fakeType: 'none',
        fighter: this.targetFighter,
        x: 118 + this.rng() * (WORLD_W - 236),
        y: minY + padY + this.rng() * ySpan,
        minY: minY + padY,
        maxY: maxY - padY,
        vx: rv.vx,
        vy: rv.vy,
        phase: this.rng() * Math.PI * 2
      };
      bandList.push(realEnt);
      bandList.sort(() => this.rng() - 0.5);
      return { bandList, realEnt };
    };

    if (this.isLocal2P) {
      // ローカル2P対戦：上半分＝1Pエリア／下半分＝2Pエリアの公平な同時早押し対決！
      const halfCount = Math.max(10, Math.round(decoyCount * 0.55));
      const top = buildBandCrowd('p1', 26, WORLD_H / 2 - 14, halfCount);
      const bot = buildBandCrowd('p2', WORLD_H / 2 + 14, WORLD_H - 26, halfCount);
      this.crowd = [...top.bandList, ...bot.bandList];
      this.realEntity = top.realEnt;
      this.realEntityP2 = bot.realEnt;
    } else {
      const full = buildBandCrowd('all', 26, WORLD_H - 26, decoyCount);
      this.crowd = full.bandList;
      this.realEntity = full.realEnt;
      this.realEntityP2 = null;
    }

    // 色違いスプライトをラウンド開始時に1回だけプリレンダ（iOS対応＆爆速描画）
    const tSrc = getFighterDrawable(this.targetFighter, false);
    if (tSrc) this.buildPurpleTintedSprite(tSrc);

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
    const thinkMs = range.min + this.rng() * range.span;
    this.cpuSpotTimer = this.timers.setTimeout(() => {
      if (this.finished || !this.running || performance.now() < this.roundRevealUntil) return;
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
    if (this.cpuSpotTimer) this.timers.clearTimeout(this.cpuSpotTimer);

    if (this.roundStartedAt > 0) {
      this.roundElapsedFrozenSec = Math.max(0, (now - this.roundStartedAt) / 1000);
    }

    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'fc_found', actor: winnerKey });
    }

    if (winnerKey === 'p1') this.p1Wins++;
    else this.p2Wins++;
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
      this.foundFx = { x: spotEnt.x, y: spotEnt.y, born: now, dur: 1480, winnerKey };
      this.spawnFoundConfetti(spotEnt.x, spotEnt.y, 28);
      this.pixiHost?.triggerImpactFlash(now, 100, 1.14);
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.1, Math.min(0.9, spotEnt.x / WORLD_W)),
        normY: Math.max(0.15, Math.min(0.88, spotEnt.y / WORLD_H)),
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
    if (data?.kind === 'fc_found') this.claimRealTarget(data.actor, true);
    if (data?.kind === 'emote') this.triggerEmote(data.actor, data.icon, data.text, true);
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
      if (this.paused || this.readyLocked || this.finished || this.inRoundReveal || now < this.roundRevealUntil) return;

      const rect = this.canvas.getBoundingClientRect();
      const pts = e.touches
        ? Array.from(e.changedTouches || [e.touches[0]]).map((t) => ({ clientX: t.clientX, clientY: t.clientY }))
        : [{ clientX: e.clientX, clientY: e.clientY }];
      const v = this.lastView || { originX: 0, originY: 0, scale: Math.max(1, rect.width) / WORLD_W };

      for (const raw of pts) {
        if (!raw) continue;
        const cx = raw.clientX - rect.left;
        const cy = raw.clientY - rect.top;
        const px = (cx - v.originX) / Math.max(0.1, v.scale);
        const py = (cy - v.originY) / Math.max(0.1, v.scale);

        // ステージ外（上部HUD等）タップは無視
        if (px < 12 || px > WORLD_W - 12 || py < 12 || py > WORLD_H - 12) continue;

        const tapOwner = this.isLocal2P ? (py >= WORLD_H / 2 ? 'p2' : 'p1') : this.myKey;
        const ownerFreeze = this.isLocal2P
          ? (tapOwner === 'p2' ? this.p2FreezeUntil : this.p1FreezeUntil)
          : this.freezeUntil;
        if (now < ownerFreeze) continue;

        const targetEnt = (this.isLocal2P && tapOwner === 'p2') ? this.realEntityP2 : this.realEntity;
        if (targetEnt && Math.hypot(px - targetEnt.x, py - targetEnt.y) <= (this.isLocal2P ? 50 : 58)) {
          this.claimRealTarget(tapOwner);
          return;
        }

        const hitFake = this.crowd.find((c) => {
          if (c.isReal) return false;
          if (this.isLocal2P && c.lane !== tapOwner) return false;
          return Math.hypot(px - c.x, py - c.y) <= (this.isLocal2P ? 40 : 46);
        });
        if (hitFake) {
          this.wrongAttempts++;
          if (this.isLocal2P) {
            if (tapOwner === 'p2') this.p2FreezeUntil = now + 1050;
            else this.p1FreezeUntil = now + 1050;
          } else {
            this.freezeUntil = now + 1050;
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
    this.roundStartedAt = now;
    this.roundFlashAt = now;
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    // WarioWare風 0.85秒の1単語キャッチフラッシュ！
    this.verbFlash = { text: '本物を探せ！', born: now, dur: 860 };
    this.callbacks.onTurn('上のお題と同じ「向き・形・色」の本物を早押しタップ！');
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
    if (this.freezeUntil > 0) this.freezeUntil += delta;
    if (this.p1FreezeUntil > 0) this.p1FreezeUntil += delta;
    if (this.p2FreezeUntil > 0) this.p2FreezeUntil += delta;
    if (this.verbFlash?.born) this.verbFlash.born += delta;
    if (this.foundFx?.born) this.foundFx.born += delta;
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

      if (!this.readyLocked && !this.finished && !this.inRoundReveal && now >= this.roundRevealUntil) {
        this.crowd.forEach((c) => {
          c.x += c.vx * dtScale;
          c.y += c.vy * dtScale;
          const minY = c.minY ?? 68;
          const maxY = c.maxY ?? (WORLD_H - 68);
          if (c.x < 68 || c.x > WORLD_W - 68) {
            c.x = Math.max(68, Math.min(WORLD_W - 68, c.x));
            c.vx *= -1;
          }
          if (c.y < minY || c.y > maxY) {
            c.y = Math.max(minY, Math.min(maxY, c.y));
            c.vy *= -1;
          }
        });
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
    const hudTopY = isCompact ? 42 : (isLandscapePhone ? 10 : 16);
    const hudCardH = isCompact ? 62 : (isLandscapePhone ? 56 : 74);
    const tvMonitorH = isCompact ? 80 : (isLandscapePhone ? 70 : 96);
    const hudSafeBottomPx = hudTopY + Math.max(hudCardH, tvMonitorH) + (isLandscapePhone ? 8 : 12);

    const sidePad = isCompact ? 10 : 20;
    // 下部フローティングスタンプドックと被らない安全余白（横画面スマホは右端配置のため縦スペース全開放！）
    const bottomPad = isLandscapePhone ? 10 : (isCompact ? 68 : 70);
    const playH = Math.max(160, cssH - hudSafeBottomPx - bottomPad);
    const scale = Math.min((cssW - sidePad * 2) / WORLD_W, playH / WORLD_H);
    const originX = (cssW - WORLD_W * scale) / 2;
    const originY = hudSafeBottomPx + (playH - WORLD_H * scale) / 2;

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
      scale,
      originX,
      originY
    };
    this.lastView = view;
    return view;
  }

  /**
   * 案Bベース：明るく爽やかな昼バラエティクイズスタジオ背景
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
    const rayCy = view.hudSafeBottomPx + (cssH - view.hudSafeBottomPx) * 0.36;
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

    // 3. ふわふわ昼の白いスタジオ雲（画面左右の余白を楽しく彩る）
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
    drawCloud(cssW * 0.11 + drift, view.hudSafeBottomPx + 24, view.isCompact ? 0.65 : 0.95);
    drawCloud(cssW * 0.89 - drift * 0.8, view.hudSafeBottomPx + 36, view.isCompact ? 0.62 : 0.92);
    if (!view.isCompact) {
      drawCloud(cssW * 0.07 - drift * 0.5, cssH * 0.78, 0.82);
      drawCloud(cssW * 0.93 + drift * 0.6, cssH * 0.74, 0.85);
    }

    // 4. 左右トップ隅のパステル三角ガーランド（HUDの背面に控えめ配置）
    const drawGarland = (x0, y0, x1, y1, count) => {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, Math.max(y0, y1) + 20, x1, y1);
      ctx.stroke();
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const gx = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * ((x0 + x1) * 0.5) + t * t * x1;
        const gy = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (Math.max(y0, y1) + 20) + t * t * y1;
        ctx.fillStyle = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
        ctx.beginPath();
        ctx.moveTo(gx - 8, gy);
        ctx.lineTo(gx + 8, gy);
        ctx.lineTo(gx, gy + 15);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };
    const gSpan = view.isCompact ? Math.min(110, cssW * 0.30) : Math.min(230, cssW * 0.22);
    drawGarland(-4, 6, gSpan, 24, view.isCompact ? 5 : 8);
    drawGarland(cssW + 4, 6, cssW - gSpan, 24, view.isCompact ? 5 : 8);

    // 5. さりげない昼バラエティ浮遊紙吹雪
    if (!appSt.reduceFlash) {
      ctx.save();
      for (const cf of this.ambientConfetti) {
        const yNorm = (cf.ny + now * 0.000018 * (1 + cf.speed * 40)) % 1;
        const xPx = cf.nx * cssW + Math.sin(now * 0.0012 * cf.sway + cf.phase) * 14;
        const yPx = yNorm * cssH;
        ctx.save();
        ctx.translate(xPx, yPx);
        ctx.rotate(now * 0.0015 + cf.phase);
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = cf.color;
        ctx.fillRect(-cf.size * 0.5, -cf.size * 0.32, cf.size, cf.size * 0.64);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  /**
   * 案Bベース：ゴールド電球マーキー枠＋温かみのあるクリーム・クイズスタジオステージ床
   */
  drawStudioStageDeck(ctx, now) {
    const appSt = getAppSettings();

    // 1. 立体フロアのドロップシャドウ
    ctx.save();
    ctx.fillStyle = 'rgba(24, 92, 148, 0.22)';
    ctx.beginPath();
    ctx.roundRect(6, 16, WORLD_W - 12, WORLD_H - 10, 54);
    ctx.fill();
    ctx.restore();

    // 2. ステージ下部の立体厚みベゼル（温かなアンバーゴールド）
    const rimSideGrad = ctx.createLinearGradient(0, 6, 0, WORLD_H);
    rimSideGrad.addColorStop(0, '#ffd859');
    rimSideGrad.addColorStop(0.55, '#e89c17');
    rimSideGrad.addColorStop(1, '#bd720a');
    ctx.fillStyle = rimSideGrad;
    ctx.beginPath();
    ctx.roundRect(4, 10, WORLD_W - 8, WORLD_H - 12, 54);
    ctx.fill();

    // 3. ゴールド・マーキー外枠（上面ハイライト付き・黒縁なしの清潔仕上げ）
    const rimTopGrad = ctx.createLinearGradient(0, 4, 0, WORLD_H - 8);
    rimTopGrad.addColorStop(0, '#ffe885');
    rimTopGrad.addColorStop(0.35, '#ffca3a');
    rimTopGrad.addColorStop(1, '#e09114');
    ctx.fillStyle = rimTopGrad;
    ctx.beginPath();
    ctx.roundRect(4, 4, WORLD_W - 8, WORLD_H - 16, 52);
    ctx.fill();

    // 外周ソフト白ハイライト
    ctx.strokeStyle = 'rgba(255, 252, 232, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(6, 6, WORLD_W - 12, WORLD_H - 20, 50);
    ctx.stroke();

    // 4. 明るいクリーム・スタジオ床パネル（実写キャラの視認性最優先の柔らかトーン）
    const pad = 28;
    const floorGrad = ctx.createRadialGradient(
      WORLD_W * 0.5, WORLD_H * 0.44, 30,
      WORLD_W * 0.5, WORLD_H * 0.5, WORLD_W * 0.56
    );
    floorGrad.addColorStop(0, '#fffdf5');
    floorGrad.addColorStop(0.62, '#fff5de');
    floorGrad.addColorStop(1, '#f3e1bc');
    ctx.fillStyle = floorGrad;
    ctx.beginPath();
    ctx.roundRect(pad, pad, WORLD_W - pad * 2, WORLD_H - pad * 2 - 4, 36);
    ctx.fill();

    // 内側ゴールド段差トリム
    ctx.strokeStyle = 'rgba(214, 150, 38, 0.45)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(pad + 1, pad + 1, WORLD_W - pad * 2 - 2, WORLD_H - pad * 2 - 6, 35);
    ctx.stroke();

    // さりげないスタジオ床の同心スポット円（キャラを邪魔しない極薄ライン）
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad + 3, pad + 3, WORLD_W - pad * 2 - 6, WORLD_H - pad * 2 - 10, 33);
    ctx.clip();
    ctx.strokeStyle = 'rgba(232, 184, 96, 0.22)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(WORLD_W * 0.5, WORLD_H * 0.5, 250, 200, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(WORLD_W * 0.5, WORLD_H * 0.5, 145, 115, 0, 0, Math.PI * 2);
    ctx.stroke();
    // 上方からの昼スタジオ・ソフトスポットライト
    const spot = ctx.createRadialGradient(WORLD_W * 0.5, 90, 12, WORLD_W * 0.5, WORLD_H * 0.45, 340);
    spot.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    spot.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(pad, pad, WORLD_W - pad * 2, WORLD_H - pad * 2);
    ctx.restore();

    // 5. マーキー電球（交互にふわっと明滅する昼バラエティ演出）
    const phaseStep = appSt.reduceFlash ? 0 : Math.floor(now / 360) % 2;
    for (const b of STAGE_MARQUEE_BULBS) {
      const lit = (b.idx % 2) === phaseStep;
      // 電球ソケット陰影
      ctx.fillStyle = 'rgba(156, 92, 6, 0.38)';
      ctx.beginPath();
      ctx.arc(b.x, b.y + 1.2, 6.2, 0, Math.PI * 2);
      ctx.fill();
      // 点灯ソフトグロー
      if (lit) {
        ctx.fillStyle = 'rgba(255, 249, 196, 0.55)';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 9.2, 0, Math.PI * 2);
        ctx.fill();
      }
      // 電球本体
      ctx.fillStyle = lit ? '#fffef0' : '#ffe28a';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 4.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * 案AプレイヤーHUD（左右バッジカード）＋ 案B中央ゴールドTV「TARGET」モニター（HUMAN TOYBOX文字なし！）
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

    // --- 案Aスタイル：明るく清潔な角丸カラープレイヤーカード ---
    const drawPlayerCard = (x, dispName, wins, isP1) => {
      const y = hudTopY + Math.round((tvMonitorH - hudCardH) * 0.35);
      ctx.save();

      // 柔らかいドロップシャドウ（黒ベタ縁なし）
      ctx.fillStyle = isP1 ? 'rgba(10, 74, 150, 0.28)' : 'rgba(155, 16, 70, 0.28)';
      ctx.beginPath();
      ctx.roundRect(x, y + 4, cardW, hudCardH, 18);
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

      // 清潔な太め白フレーム
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isCompact ? 2.6 : 3.2;
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, hudCardH, 18);
      ctx.stroke();

      // 丸アバター（白リング付き・黒トゲなし）
      const avSz = isCompact ? (cssW <= 340 ? 30 : 34) : (isLandscapePhone ? 34 : 46);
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
      const ny = y + (isCompact ? 22 : (isLandscapePhone ? 21 : 27));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
      ctx.fillText(labelName, nx, ny + 1.6, textW);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(labelName, nx, ny, textW);

      // 案A風の勝利スターピル（枠内に確実に収容・5本先取×320pxでも干渉ゼロ）
      const pillH = isCompact ? 20 : (isLandscapePhone ? 19 : 24);
      const pillY = y + hudCardH - pillH - (isCompact ? 7 : 9);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.beginPath();
      ctx.roundRect(textX, pillY, textW, pillH, pillH / 2);
      ctx.fill();

      const baseStarR = isCompact ? 5.6 : (isLandscapePhone ? 5.8 : 7.6);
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
        ctx.save();
        ctx.translate(sx, sy);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? starR : starR * 0.46;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = filled ? '#ffe047' : 'rgba(255, 255, 255, 0.26)';
        ctx.fill();
        if (filled) {
          ctx.strokeStyle = '#c27803';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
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
    const scrY = my + (isCompact ? 12 : 14);
    const scrW = centerW - inset * 2;
    const scrH = mh - (isCompact ? 22 : 26);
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
    const pillW = Math.min(centerW - 14, isCompact ? 76 : 92);
    const pillH = isCompact ? 16 : 18;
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
    ctx.font = `900 ${isCompact ? 9.5 : 11}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TARGET', cssW / 2, pillY + pillH / 2 + 0.5);

    // 下部コンパクト経過タイマーバッジ（案Bのストップウォッチ風）
    const elapsedSec = this.readyLocked
      ? 0
      : (this.inRoundReveal ? this.roundElapsedFrozenSec : Math.max(0, (now - (this.roundStartedAt || now)) / 1000));
    const secInt = Math.min(599, Math.floor(elapsedSec));
    const mm = Math.floor(secInt / 60);
    const ss = String(secInt % 60).padStart(2, '0');
    const timeStr = `R${Math.max(1, this.roundNum)}  ${mm}:${ss}`;
    const tPillW = Math.min(centerW - 12, isCompact ? 76 : 92);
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
    ctx.font = `900 ${isCompact ? 9 : 10.5}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#7c4700';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeStr, cssW / 2, tPillY + tPillH / 2 + 0.5);

    ctx.restore();
  }

  /**
   * 案Aスタイル：本物発見時の温かなゴールド同心オーラ＆「FOUND!」バースト文字
   */
  drawFoundCallout(ctx, spotEnt, now) {
    if (!spotEnt) return;
    const fx = this.foundFx;
    const elapsed = fx ? Math.max(0, now - fx.born) : 250;
    const popT = Math.min(1, elapsed / 260);
    const scalePop = 0.55 + EASINGS.easeOutBack(popT) * 0.48;
    const calloutY = Math.max(54, spotEnt.y - 68);

    ctx.save();
    ctx.translate(spotEnt.x, calloutY);
    ctx.scale(scalePop, scalePop);

    // 放射状の温かなアクセント線（案Aの「FOUND!」周囲のポップ線）
    const tickAngles = [-2.45, -1.95, -1.57, -1.18, -0.68];
    ctx.strokeStyle = '#ff9f1c';
    ctx.lineWidth = 3.2;
    for (const a of tickAngles) {
      const r0 = 26;
      const r1 = 36 + Math.sin(elapsed * 0.014 + a) * 2.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.55 - 4);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1 * 0.55 - 4);
      ctx.stroke();
    }

    // ポップな「FOUND!」ロゴ（白縁＋温かなオレンジゴールド、黒ベタ縁なし）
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
   * オーバーレイ層（HUD・FOUND!文字・勝者リボン・お手つきバナー・スタンプ・キャッチフラッシュ）
   */
  renderOverlayContent(ctx, view, now, camSample, isRevealing, activeSpotEnt) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    // ワールド座標系の前面テキスト＆リボン
    ctx.save();
    if (camSample.active) {
      ctx.translate(view.cssW / 2 + camSample.x, view.cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-view.cssW / 2, -view.cssH / 2);
    }
    ctx.translate(view.originX, view.originY);
    ctx.scale(view.scale, view.scale);

    // 案A「FOUND!」呼び出し＋勝者リボン（発見キャラと絶対に被らない反対側へ自動配置！）
    if (isRevealing && activeSpotEnt) {
      this.drawFoundCallout(ctx, activeSpotEnt, now);

      const bannerY = activeSpotEnt.y > WORLD_H * 0.5 ? WORLD_H * 0.22 : WORLD_H * 0.80;
      ctx.save();
      ctx.fillStyle = 'rgba(24, 92, 148, 0.22)';
      ctx.beginPath();
      ctx.roundRect(104, bannerY - 24, WORLD_W - 208, 54, 27);
      ctx.fill();

      const rbGrad = ctx.createLinearGradient(0, bannerY - 28, 0, bannerY + 26);
      rbGrad.addColorStop(0, '#fff7b2');
      rbGrad.addColorStop(1, '#ffd43b');
      ctx.fillStyle = rbGrad;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(104, bannerY - 28, WORLD_W - 208, 52, 26);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(106, bannerY - 26, WORLD_W - 212, 48, 24);
      ctx.stroke();

      ctx.font = '900 19.5px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#5c2d00';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.roundWinnerText, WORLD_W / 2, bannerY - 1, WORLD_W - 240);
      ctx.restore();
    }

    // お手つきフリーズピル（1P/2Pそれぞれ対応）
    const drawFreezeBanner = (yPos, labelText) => {
      ctx.save();
      ctx.fillStyle = 'rgba(225, 29, 72, 0.92)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(174, yPos - 22, WORLD_W - 348, 44, 22);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 16.5px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#fff9db';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, WORLD_W / 2, yPos + 0.5);
      ctx.restore();
    };
    if (this.isLocal2P) {
      if (now < this.p1FreezeUntil) drawFreezeBanner(76, `${this.p1Name} お手つきフリーズ中!!`);
      if (now < this.p2FreezeUntil) drawFreezeBanner(WORLD_H - 64, `${this.p2Name} お手つきフリーズ中!!`);
    } else if (now < this.freezeUntil) {
      drawFreezeBanner(WORLD_H - 62, 'お手つきフリーズ中!!');
    }

    // リアクションスタンプ吹き出し
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    this.emoteBubbles.forEach((b) => {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const isP1 = b.actor === 'p1';
      const who = isP1 ? this.p1Name : this.p2Name;
      const col = isP1 ? '#127be2' : '#d82564';
      const bx = isP1 ? 174 : WORLD_W - 174;
      const by = WORLD_H - 52 - Math.min(16, p * 22);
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

    // 上部 案AプレイヤーHUD ＋ 案BゴールドTV TARGETモニター
    this.drawArcadeHUD(ctx, view, now);

    // WarioWare風 0.85秒キャッチフラッシュ
    if (this.verbFlash) {
      const el = now - this.verbFlash.born;
      if (el < this.verbFlash.dur) {
        const p = el / this.verbFlash.dur;
        const sc = p < 0.22 ? 0.4 + EASINGS.easeOutBack(p / 0.22) * 0.64 : (p > 0.78 ? 1 + (p - 0.78) * 0.9 : 1.0);
        const alpha = p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
        const cy = view.hudSafeBottomPx + (view.cssH - view.hudSafeBottomPx) * 0.46;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(view.cssW / 2, cy);
        ctx.scale(sc, sc);
        ctx.font = `900 ${view.isCompact ? 34 : 48}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = view.isCompact ? 12 : 16;
        ctx.strokeText(this.verbFlash.text, 0, 0);
        ctx.strokeStyle = '#d96b00';
        ctx.lineWidth = view.isCompact ? 5 : 7;
        ctx.strokeText(this.verbFlash.text, 0, 0);
        ctx.fillStyle = '#ffe047';
        ctx.fillText(this.verbFlash.text, 0, 0);
        ctx.restore();
      } else {
        this.verbFlash = null;
      }
    }
  }

  render(now = 0) {
    const view = this.computeViewLayout();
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

    // 案B ゴールドマーキー電球ステージ床
    this.drawStudioStageDeck(ctx, now);

    const isRevealing = this.inRoundReveal || now < this.roundRevealUntil;
    const appSt = getAppSettings();
    const activeSpotEnt = this.foundEntity || this.realEntity;

    // ローカル2P対戦のエリア区切りバー（上1P／下2P）
    if (this.isLocal2P) {
      ctx.save();
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.42)';
      ctx.lineWidth = 3.5;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.moveTo(34, WORLD_H / 2);
      ctx.lineTo(WORLD_W - 34, WORLD_H / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff9e6';
      ctx.strokeStyle = '#e59916';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(WORLD_W / 2 - 114, WORLD_H / 2 - 13, 228, 26, 13);
      ctx.fill();
      ctx.stroke();
      ctx.font = '900 12px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#7c4700';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`▲ ${this.p1Name} ／ ▼ ${this.p2Name}`, WORLD_W / 2, WORLD_H / 2 + 0.5);
      ctx.restore();
    }

    // READY/GO 中は群衆を伏せて開始前の先探しフライングを防止！
    if (this.readyLocked) {
      ctx.save();
      ctx.fillStyle = 'rgba(245, 184, 46, 0.08)';
      ctx.beginPath();
      ctx.roundRect(34, 34, WORLD_W - 68, WORLD_H - 72, 30);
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

      const tintedImg = this.buildPurpleTintedSprite(getFighterDrawable(this.targetFighter, false));
      const baseSz = this.isLocal2P ? 72 : 88;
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
        ctx.globalAlpha = (isRevealing && !isFoundTarget) ? 0.24 : 1.0;
        const src = (c.fakeType === 'purple_ninja' && tintedImg)
          ? tintedImg
          : getFighterDrawable(c.fighter, false);
        if (!this.isDrawableReady(src)) return;

        // 足元のやわらかい接地影（スタジオ床にキャラがしっかり立って見える！）
        ctx.save();
        ctx.fillStyle = isFoundTarget ? 'rgba(217, 119, 6, 0.26)' : 'rgba(120, 82, 32, 0.17)';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + baseSz * 0.40, baseSz * (isFoundTarget ? 0.36 : 0.28), baseSz * 0.11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.save();
        const bob = appSt.reduceFlash ? 0 : Math.sin(now * 0.008 + c.phase) * 3.0;
        const foundBounce = isFoundTarget && this.foundFx
          ? -Math.abs(Math.sin(((now - this.foundFx.born) / 360) * Math.PI)) * 12
          : 0;
        ctx.translate(c.x, c.y + bob + foundBounce);
        if (c.fakeType === 'upside_down') ctx.rotate(Math.PI);
        else if (c.fakeType === 'mirror') { ctx.scale(-1, 1); ctx.rotate(0.22); }
        else if (c.fakeType === 'squished') ctx.scale(1.36, 0.62);

        const sz = isFoundTarget ? (baseSz + 24) : baseSz;
        ctx.drawImage(src, -sz / 2, -sz / 2, sz, sz);

        if (c.fakeType === 'purple_ninja' && appSt.colorblindAssist) {
          ctx.strokeStyle = '#7c3aed';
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
          ctx.strokeText('✕ ニセモノ!', c.x, c.y - 44 - pp * 10);
          ctx.fillText('✕ ニセモノ!', c.x, c.y - 44 - pp * 10);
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
    if (this.tintedTargetCanvas) {
      this.tintedTargetCanvas.width = 0;
      this.tintedTargetCanvas.height = 0;
      this.tintedTargetCanvas = null;
    }
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
