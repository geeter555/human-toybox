import { playSE, playComboChime, playComicFoley, setBgmIntensity, playJingle, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';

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
    this.rng = mulberry32(Number(opts.matchSeed) || 7772026);

    this.targetWins = Math.max(2, Math.min(5, Number(opts.findcloneTargetWins) || 3));
    this.crowdMode = opts.findcloneCrowd === 'chaos' ? 'chaos' : 'normal';

    this.p1Wins = 0;
    this.p2Wins = 0;
    this.roundNum = 0;
    this.readyLocked = true;
    this.finished = false;
    this.roundRevealUntil = 0;
    this.freezeUntil = 0;
    this.wrongAttempts = 0;
    this.verbFlash = null;

    this.camShake = new TraumaCamera({ maxPx: 16, maxRot: 0.011, decayPerSec: 2.5 });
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

  setupRound() {
    this.roundNum++;
    this.crowd = [];
    this.roundWinnerText = '';
    this.targetFighter = (this.roundNum % 2 === 1) ? this.p1Fighter : this.p2Fighter;
    const otherFighter = (this.roundNum % 2 === 1) ? this.p2Fighter : this.p1Fighter;

    const baseCount = this.crowdMode === 'chaos' ? 28 : 18;
    const decoyCount = Math.min(44, baseCount + this.roundNum * 5);
    const fakeTypes = ['upside_down', 'mirror', 'squished', 'purple_ninja', 'other_char'];
    const spdBase = this.crowdMode === 'chaos' ? 2.8 : 2.1;

    for (let i = 0; i < decoyCount; i++) {
      const fType = fakeTypes[i % fakeTypes.length];
      this.crowd.push({
        id: `fake_${i}`,
        isReal: false,
        fakeType: fType,
        fighter: fType === 'other_char' ? otherFighter : this.targetFighter,
        x: 78 + this.rng() * (WORLD_W - 156),
        y: 68 + this.rng() * (WORLD_H - 136),
        vx: (this.rng() - 0.5) * (spdBase + this.roundNum * 0.42),
        vy: (this.rng() - 0.5) * (spdBase + this.roundNum * 0.42),
        phase: this.rng() * Math.PI * 2
      });
    }

    this.realEntity = {
      id: 'real_target',
      isReal: true,
      fakeType: 'none',
      fighter: this.targetFighter,
      x: 110 + this.rng() * (WORLD_W - 220),
      y: 90 + this.rng() * (WORLD_H - 180),
      vx: (this.rng() - 0.5) * (spdBase + 0.2 + this.roundNum * 0.42),
      vy: (this.rng() - 0.5) * (spdBase + 0.2 + this.roundNum * 0.42),
      phase: this.rng() * Math.PI * 2
    };
    this.crowd.push(this.realEntity);
    this.crowd.sort(() => this.rng() - 0.5);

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

  scheduleCpuSearch() {
    if (this.cpuSpotTimer) this.timers.clearTimeout(this.cpuSpotTimer);
    if (this.isOnline || this.isLocal2P || this.readyLocked || this.finished) return;
    const thinkMs = (this.crowdMode === 'chaos' ? 5400 : 4600) + this.rng() * 2800;
    this.cpuSpotTimer = this.timers.setTimeout(() => {
      if (this.finished || !this.running || performance.now() < this.roundRevealUntil) return;
      this.claimRealTarget('p2');
    }, thinkMs);
  }

  spawnBurst(x, y, color, count = 16) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.6 + Math.random() * 6.4;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: 4.5 + Math.random() * 3.5, color, born: now, dur: 460
      });
    }
  }

  claimRealTarget(winnerKey, fromRemote = false) {
    const now = performance.now();
    if (this.finished || now < this.roundRevealUntil) return;
    if (this.cpuSpotTimer) this.timers.clearTimeout(this.cpuSpotTimer);

    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'fc_found', actor: winnerKey });
    }

    if (winnerKey === 'p1') this.p1Wins++;
    else this.p2Wins++;
    this.commandLog.record('SPOT_REAL', winnerKey, { round: this.roundNum });

    const wName = winnerKey === 'p1' ? this.p1Name : this.p2Name;
    const q = sanitizeFighterQuips(this.targetFighter.quips, 0);
    this.roundWinnerText = `${wName} が本物を捕獲!! 「${q.attack}」`;
    this.roundRevealUntil = now + 1500;

    playSE('confirm_big', 0.95);
    playComboChime(this.p1Wins + this.p2Wins, 0.46);
    if (this.realEntity) {
      this.spawnBurst(this.realEntity.x, this.realEntity.y, '#ffe047', 18);
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.1, Math.min(0.9, this.realEntity.x / WORLD_W)),
        normY: Math.max(0.15, Math.min(0.88, this.realEntity.y / WORLD_H)),
        strength: 0.85,
        chroma: 0.85,
        rainbow: 0.72,
        durationMs: 360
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
      if (e.touches && e.cancelable) e.preventDefault();
      const now = performance.now();
      if (this.paused || this.readyLocked || this.finished || now < this.roundRevealUntil || now < this.freezeUntil) return;

      const rect = this.canvas.getBoundingClientRect();
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      const cx = (t ? t.clientX : e.clientX) - rect.left;
      const cy = (t ? t.clientY : e.clientY) - rect.top;
      const v = this.lastView || { originX: 0, originY: 0, scale: Math.max(1, rect.width) / WORLD_W };
      const px = (cx - v.originX) / Math.max(0.1, v.scale);
      const py = (cy - v.originY) / Math.max(0.1, v.scale);

      const distReal = Math.hypot(px - this.realEntity.x, py - this.realEntity.y);
      if (distReal <= 58) {
        this.claimRealTarget(this.myKey);
        return;
      }

      const hitFake = this.crowd.find((c) => !c.isReal && Math.hypot(px - c.x, py - c.y) <= 46);
      if (hitFake) {
        this.wrongAttempts++;
        this.freezeUntil = now + 1050;
        hitFake.poofAt = now;
        this.camShake?.add(0.45, 1, 0, 8);
        playSE('chiin', 0.85);
      }
    };

    this.canvas.addEventListener('mousedown', this.onDown);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.lastFrameAt = performance.now();
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    // WarioWare風 0.85秒の1単語キャッチフラッシュ！
    this.verbFlash = { text: '本物を探せ！', born: performance.now(), dur: 860 };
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
    if (this.freezeUntil > 0) this.freezeUntil += delta;
    if (this.verbFlash?.born) this.verbFlash.born += delta;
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

      if (!this.readyLocked && !this.finished && now >= this.roundRevealUntil) {
        this.crowd.forEach((c) => {
          c.x += c.vx * dtScale;
          c.y += c.vy * dtScale;
          if (c.x < 56 || c.x > WORLD_W - 56) {
            c.x = Math.max(56, Math.min(WORLD_W - 56, c.x));
            c.vx *= -1;
          }
          if (c.y < 56 || c.y > WORLD_H - 56) {
            c.y = Math.max(56, Math.min(WORLD_H - 56, c.y));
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

    const isCompact = cssW < 720;
    const hudTopY = isCompact ? 38 : 18;
    const hudCardH = isCompact ? 62 : 70;
    const hudSafeBottomPx = hudTopY + hudCardH + (isCompact ? 10 : 12);

    const playH = Math.max(180, cssH - hudSafeBottomPx - 10);
    const scale = Math.min((cssW - 16) / WORLD_W, playH / WORLD_H);
    const originX = (cssW - WORLD_W * scale) / 2;
    const originY = hudSafeBottomPx + (playH - WORLD_H * scale) / 2;

    const view = { cssW, cssH, dpr, isCompact, hudTopY, hudCardH, hudSafeBottomPx, scale, originX, originY };
    this.lastView = view;
    return view;
  }

  drawArcadeHUD(ctx, view) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const appSt = getAppSettings();
    const centerW = isCompact ? 100 : 144;
    const cardW = isCompact
      ? Math.min(126, Math.floor((cssW - centerW - 32) / 2))
      : Math.min(252, Math.floor((cssW - centerW - 230) / 2));
    const leftX = isCompact ? 8 : Math.max(96, Math.floor(cssW * 0.085));
    const rightX = cssW - leftX - cardW;

    const drawSide = (x, dispName, wins, isP1) => {
      const grad = ctx.createLinearGradient(x, hudTopY, x, hudTopY + hudCardH);
      grad.addColorStop(0, isP1 ? '#00b4ff' : '#ff2d78');
      grad.addColorStop(1, isP1 ? '#0077cc' : '#c81458');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.roundRect(x, hudTopY, cardW, hudCardH, 14);
      ctx.fill();
      ctx.stroke();

      // プレイヤープロフィール丸アイコン（未登録時は出場キャラ）
      const avSz = isCompact ? 34 : 42;
      const avX = isP1 ? (x + 6) : (x + cardW - avSz - 6);
      const avY = hudTopY + (hudCardH - avSz) / 2;
      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        isP1 ? this.p1Fighter : this.p2Fighter,
        false
      );
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(avX + avSz / 2, avY + avSz / 2, avSz / 2, 0, Math.PI * 2);
      ctx.fill();
      if (avInfo.img) {
        drawAvatarInsideRect(ctx, avInfo, avX + 1.5, avY + 1.5, avSz - 3, avSz - 3, avSz);
      }
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(avX + avSz / 2, avY + avSz / 2, avSz / 2, 0, Math.PI * 2);
      ctx.stroke();

      const textX = isP1 ? (avX + avSz + 6) : (x + 8);
      const textW = Math.max(28, cardW - avSz - 20);
      const labelName = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      ctx.font = `900 ${isCompact ? 11.5 : 14.5}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.5;
      ctx.fillStyle = '#ffffff';
      const nx = isP1 ? textX : (textX + textW);
      ctx.strokeText(labelName, nx, hudTopY + (isCompact ? 20 : 24), textW);
      ctx.fillText(labelName, nx, hudTopY + (isCompact ? 20 : 24), textW);

      // 勝利★マーク
      const starR = isCompact ? 6.0 : 8.0;
      const starGap = isCompact ? 14 : 18;
      const sy = hudTopY + hudCardH - (isCompact ? 18 : 20);
      for (let i = 0; i < this.targetWins; i++) {
        const sx = isP1
          ? textX + starR + i * starGap
          : (textX + textW) - starR - (this.targetWins - 1 - i) * starGap;
        const filled = i < wins;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const r = k % 2 === 0 ? starR : starR * 0.45;
          const a = -Math.PI / 2 + (k * Math.PI) / 5;
          if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = filled ? '#ffe047' : 'rgba(20, 11, 46, 0.45)';
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    };

    drawSide(leftX, this.p1Name, this.p1Wins, true);
    drawSide(rightX, this.p2Name, this.p2Wins, false);

    // 中央「お題キャラ」手配書カード（向き・形・色の正解が一目でわかる！）
    const cx = cssW / 2 - centerW / 2;
    const cy = hudTopY - 2;
    const ch = hudCardH + 4;
    ctx.save();
    ctx.fillStyle = '#fffdf2';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(cx, cy, centerW, ch, 14);
    ctx.fill();
    ctx.stroke();

    // 上部ミニ「お題」ラベル
    ctx.fillStyle = '#ff2442';
    ctx.beginPath();
    ctx.roundRect(cx + 10, cy - 8, centerW - 20, 18, 9);
    ctx.fill();
    ctx.font = `900 ${isCompact ? 10 : 11.5}px "M PLUS Rounded 1c", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('本物のお題', cssW / 2, cy + 1);

    const tSrc = getFighterDrawable(this.targetFighter, false);
    const imgSz = ch - 14;
    if (tSrc) {
      ctx.drawImage(tSrc, cssW / 2 - imgSz / 2, cy + 11, imgSz, imgSz);
    }
    ctx.restore();
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const ctx = this.ctx;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. 全面背景
    const bg = ctx.createLinearGradient(0, 0, 0, view.cssH);
    bg.addColorStop(0, '#1d1442');
    bg.addColorStop(0.55, '#2b1e60');
    bg.addColorStop(1, '#191038');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, view.cssW, view.cssH);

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

    // 明るいクリーム広場パネル
    ctx.fillStyle = '#fff9ec';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(6, 6, WORLD_W - 12, WORLD_H - 12, 26);
    ctx.fill();
    ctx.stroke();

    const isRevealing = now < this.roundRevealUntil;
    const appSt = getAppSettings();

    this.crowd.forEach((c) => {
      ctx.globalAlpha = (isRevealing && !c.isReal) ? 0.20 : 1.0;
      const src = getFighterDrawable(c.fighter, false);
      if (!src) return;

      ctx.save();
      const bob = appSt.reduceFlash ? 0 : Math.sin(now * 0.008 + c.phase) * 3.2;
      ctx.translate(c.x, c.y + bob);
      if (c.fakeType === 'upside_down') ctx.rotate(Math.PI);
      else if (c.fakeType === 'mirror') { ctx.scale(-1, 1); ctx.rotate(0.22); }
      else if (c.fakeType === 'squished') ctx.scale(1.36, 0.62);
      else if (c.fakeType === 'purple_ninja') ctx.filter = 'hue-rotate(145deg) saturate(160%)';

      const sz = (isRevealing && c.isReal) ? 118 : 88;
      ctx.drawImage(src, -sz / 2, -sz / 2, sz, sz);

      if (c.fakeType === 'purple_ninja' && appSt.colorblindAssist) {
        ctx.filter = 'none';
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
        ctx.save();
        ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 4;
        ctx.fillStyle = '#ff2442';
        ctx.textAlign = 'center';
        ctx.strokeText('✕ ニセモノ!!', c.x, c.y - 48);
        ctx.fillText('✕ ニセモノ!!', c.x, c.y - 48);
        ctx.restore();
      }
    });
    ctx.globalAlpha = 1.0;

    // パーティクル
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    for (const pt of this.particles) {
      const p = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    if (isRevealing && this.realEntity) {
      ctx.save();
      ctx.strokeStyle = '#ff2442';
      ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.arc(this.realEntity.x, this.realEntity.y, 64, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#ffe047';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(110, WORLD_H / 2 - 28, WORLD_W - 220, 56, 28); ctx.fill(); ctx.stroke();
      ctx.font = '900 20px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.roundWinnerText, WORLD_W / 2, WORLD_H / 2 + 1, WORLD_W - 250);
      ctx.restore();
    }

    if (now < this.freezeUntil) {
      ctx.save();
      ctx.fillStyle = 'rgba(89, 13, 34, 0.90)';
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(170, WORLD_H - 64, WORLD_W - 340, 46, 23); ctx.fill(); ctx.stroke();
      ctx.font = '900 17px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#ffe047';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('お手つきフリーズ中!!', WORLD_W / 2, WORLD_H - 40);
      ctx.restore();
    }

    // リアクションスタンプ吹き出し
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    this.emoteBubbles.forEach((b) => {
      const p = (now - b.born) / b.dur;
      const alpha = p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;
      const isP1 = b.actor === 'p1';
      const who = isP1 ? this.p1Name : this.p2Name;
      const col = isP1 ? '#0088ff' : '#ff2d78';
      const bx = isP1 ? 172 : WORLD_W - 172;
      const by = WORLD_H - 42 - Math.min(16, p * 22);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx, by);
      ctx.font = '900 17px "M PLUS Rounded 1c", sans-serif';
      const label = `${who}：${b.text}`;
      const tw = Math.min(280, Math.max(120, ctx.measureText(label).width + 30));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(-tw / 2, -21, tw, 42, 21); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1, tw - 18);
      ctx.restore();
    });

    ctx.restore();

    // 3. 上部コミックHUD ＆ WarioWare風1単語キャッチフラッシュ
    this.drawArcadeHUD(ctx, view);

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
        ctx.font = `400 ${view.isCompact ? 34 : 48}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = view.isCompact ? 13 : 17;
        ctx.strokeText(this.verbFlash.text, 0, 0);
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = view.isCompact ? 7 : 10;
        ctx.strokeText(this.verbFlash.text, 0, 0);
        ctx.fillStyle = '#ffe047';
        ctx.fillText(this.verbFlash.text, 0, 0);
        ctx.restore();
      } else {
        this.verbFlash = null;
      }
    }

    battleShaderFX.renderFrom2D(this.canvas, now);
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    this.timers?.clearAll();
    this.pendingTimers = [];
    this.canvas.removeEventListener('mousedown', this.onDown);
    this.canvas.removeEventListener('touchstart', this.onDown);
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
