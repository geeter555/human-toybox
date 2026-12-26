import { playSE, playComboChime, playComicFoley, setBgmIntensity, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, getFighterInkStamp, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { extractSmoothHumanColliders } from './tower_physics.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';

function mulberry32(seed) {
  let a = (seed >>> 0) || 987654321;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORLD_W = 720;
const WORLD_H = 660;
const LANE_H = 296;
const P1_LANE_TOP = 24;
const P2_LANE_TOP = 340;
const PLAYER_X = 166;

export class WallHoleGame {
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
    this.rng = mulberry32(Number(opts.matchSeed) || 202604);

    this.totalWalls = Math.max(4, Math.min(8, Number(opts.wallholeWalls) || 6));
    this.speedMode = opts.wallholeSpeed === 'fast' ? 'fast' : 'normal';
    this.speedMult = this.speedMode === 'fast' ? 1.32 : 1.0;

    this.readyLocked = true;
    this.finished = false;
    this.verbFlash = null;
    this.camShake = new TraumaCamera({ maxPx: 20, maxRot: 0.013, decayPerSec: 2.3 });
    this._shakeLegacy = 0;
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('wallhole', Number(opts.matchSeed) || 0);

    const p1Center = P1_LANE_TOP + LANE_H / 2;
    const p2Center = P2_LANE_TOP + LANE_H / 2;
    this.lanes = {
      p1: {
        topY: P1_LANE_TOP, centerY: p1Center, minY: P1_LANE_TOP + 54, maxY: P1_LANE_TOP + LANE_H - 54,
        y: p1Center, angle: 0, hearts: 3, passed: 0, passPopAt: 0, hurtUntil: 0, splats: [], balloon: null, emote: null
      },
      p2: {
        topY: P2_LANE_TOP, centerY: p2Center, minY: P2_LANE_TOP + 54, maxY: P2_LANE_TOP + LANE_H - 54,
        y: p2Center, angle: 0, hearts: 3, passed: 0, passPopAt: 0, hurtUntil: 0, splats: [], balloon: null, emote: null
      }
    };

    this.wallIndex = 0;
    this.currentWall = null;
    this.particles = [];
    this.dragging = false;
    this.lastDragPt = null;
    this.finishTimer = null;
    this.lastView = null;
    this.lastFrameAt = performance.now();
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();

    this.spawnNextWall();
    this.bindInput();
  }

  get shake() {
    return this._shakeLegacy || 0;
  }

  set shake(val) {
    const v = Number(val) || 0;
    this._shakeLegacy = v;
    if (v > 0.4 && this.camShake) this.camShake.addFromLegacyShake(v, -1, 0);
  }

  computeProjectedSpanY(fighter, angleRad, radius = 48) {
    let minY = 999, maxY = -999;
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const drawable = getFighterDrawable(fighter, false);
    const profile = extractSmoothHumanColliders(drawable);
    if (profile && profile.fixtures && profile.fixtures.length > 0) {
      const spriteSize = 108;
      for (const fx of profile.fixtures) {
        if (!fx.verts) continue;
        for (let i = 0; i < fx.verts.length; i++) {
          const px = fx.verts[i][0] * spriteSize;
          const py = fx.verts[i][1] * spriteSize;
          const rotY = px * sinA + py * cosA;
          if (rotY < minY) minY = rotY;
          if (rotY > maxY) maxY = rotY;
        }
      }
    } else {
      (fighter.hull || []).forEach((pt) => {
        const py = (pt.x * sinA + pt.y * cosA) * radius;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      });
    }
    if (minY > maxY) return { minY: -36, maxY: 36 };
    return { minY, maxY };
  }

  findBestAngleForFighter(fighter) {
    let bestAng = 0;
    let bestH = 9999;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const sp = this.computeProjectedSpanY(fighter, a, 48);
      if (sp.maxY - sp.minY < bestH) {
        bestH = sp.maxY - sp.minY;
        bestAng = a;
      }
    }
    return { bestAng, minHeight: bestH };
  }

  spawnNextWall() {
    this.wallIndex++;
    const f1Best = this.findBestAngleForFighter(this.p1Fighter);
    const f2Best = this.findBestAngleForFighter(this.p2Fighter);
    const reqH = Math.max(68, Math.max(f1Best.minHeight, f2Best.minHeight));
    const margin = Math.max(16, 42 - this.wallIndex * 3.6);
    const gapH = Math.min(148, reqH + margin);
    const offsetFromCenter = Math.round((this.rng() - 0.5) * 92);

    const wallColors = ['#ff5e9c', '#ff9f1c', '#9b5de5', '#00b4ff', '#ff4d4d', '#2ec4b6'];
    this.currentWall = {
      num: this.wallIndex,
      x: WORLD_W + 40,
      w: 58,
      speed: (3.1 + this.wallIndex * 0.42) * this.speedMult,
      gapOffset: offsetFromCenter,
      gapH,
      color: wallColors[(this.wallIndex - 1) % wallColors.length],
      resolvedP1: false,
      cpuTargetAng: f2Best.bestAng + (this.rng() - 0.5) * 0.24,
      cpuTargetOff: offsetFromCenter + (this.rng() - 0.5) * 18
    };
    this.syncDynamicBgm();
  }

  syncDynamicBgm() {
    if (this.finished) {
      setBgmIntensity('normal');
      return;
    }
    const lowHeart = this.lanes.p1.hearts <= 1 || this.lanes.p2.hearts <= 1;
    const nearEnd = this.wallIndex >= this.totalWalls - 1;
    if (lowHeart && nearEnd) setBgmIntensity('climax');
    else if (lowHeart || nearEnd) setBgmIntensity('tension');
    else setBgmIntensity('normal');
  }

  rotateLeft() { this.adjustLane(this.myKey, 0, -0.28); }
  rotateRight() { this.adjustLane(this.myKey, 0, 0.28); }
  moveUp() { this.adjustLane(this.myKey, -22, 0); }
  moveDown() { this.adjustLane(this.myKey, 22, 0); }

  local2PMove(dir) {
    if (!this.isLocal2P) return;
    if (dir === 'left') this.adjustLane('p2', 0, -0.28);
    if (dir === 'right') this.adjustLane('p2', 0, 0.28);
    if (dir === 'up') this.adjustLane('p2', -22, 0);
    if (dir === 'down') this.adjustLane('p2', 22, 0);
  }

  adjustLane(key, dy, dAng) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln) return;
    ln.y = Math.max(ln.minY, Math.min(ln.maxY, ln.y + dy));
    ln.angle += dAng;
    if (Math.abs(dAng) > 0.05) playSE('cursor', 0.45);
    if (this.isOnline && key === this.myKey) {
      const nowTs = performance.now();
      if (nowTs - (this.lastPoseSentAt || 0) >= 33 || Math.abs(dAng) >= 0.2) {
        this.lastPoseSentAt = nowTs;
        this.net.send({ kind: 'wh_pose', actor: key, y: ln.y, angle: ln.angle });
      }
    }
  }

  onNetworkAction(data) {
    if (data?.kind === 'wh_pose' && this.lanes[data.actor]) {
      this.lanes[data.actor].y = data.y;
      this.lanes[data.actor].angle = data.angle;
    }
    if (data?.kind === 'emote') {
      this.triggerEmote(data.actor, data.icon, data.text, true);
    }
  }

  triggerEmote(actorLabel, icon, text, fromRemote = false) {
    if (this.finished) return;
    const ln = this.lanes[actorLabel];
    if (!ln) return;
    const cleanText = String(text || 'ナイス!').slice(0, 16);
    ln.emote = { text: cleanText, born: performance.now(), dur: 1950 };
    playComicFoley('stamp_pop', 0.58);
    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'emote', actor: actorLabel, icon, text: cleanText });
    }
  }

  bindInput() {
    this.activeDrags = new Map();
    const toWorldPt = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      const cx = clientX - rect.left;
      const cy = clientY - rect.top;
      const v = this.lastView || { originX: 0, originY: 0, scale: Math.max(1, rect.width) / WORLD_W };
      return {
        x: (cx - v.originX) / Math.max(0.1, v.scale),
        y: (cy - v.originY) / Math.max(0.1, v.scale)
      };
    };
    this.onDown = (e) => {
      if (this.paused || this.readyLocked || this.finished) return;
      if (e.touches) {
        if (e.cancelable) e.preventDefault();
        for (const t of Array.from(e.changedTouches || [])) {
          const pt = toWorldPt(t.clientX, t.clientY);
          const targetKey = (this.isLocal2P && pt.y > P2_LANE_TOP - 10) ? 'p2' : this.myKey;
          this.activeDrags.set(t.identifier, { pt, targetKey });
        }
      } else {
        const pt = toWorldPt(e.clientX, e.clientY);
        const targetKey = (this.isLocal2P && pt.y > P2_LANE_TOP - 10) ? 'p2' : this.myKey;
        this.activeDrags.set('mouse', { pt, targetKey });
      }
      this.dragging = this.activeDrags.size > 0;
    };
    this.onMove = (e) => {
      if (this.paused || !this.activeDrags.size || this.readyLocked || this.finished) return;
      if (e.cancelable) e.preventDefault();
      if (e.touches) {
        for (const t of Array.from(e.changedTouches || [])) {
          const st = this.activeDrags.get(t.identifier);
          if (!st) continue;
          const pt = toWorldPt(t.clientX, t.clientY);
          const dx = pt.x - st.pt.x;
          const dy = pt.y - st.pt.y;
          st.pt = pt;
          this.adjustLane(st.targetKey, dy * 1.15, dx * 0.018);
        }
      } else {
        const st = this.activeDrags.get('mouse');
        if (!st) return;
        const pt = toWorldPt(e.clientX, e.clientY);
        const dx = pt.x - st.pt.x;
        const dy = pt.y - st.pt.y;
        st.pt = pt;
        this.adjustLane(st.targetKey, dy * 1.15, dx * 0.018);
      }
    };
    this.onUp = (e) => {
      if (e?.changedTouches) {
        for (const t of Array.from(e.changedTouches)) {
          this.activeDrags.delete(t.identifier);
        }
      } else {
        this.activeDrags.delete('mouse');
      }
      this.dragging = this.activeDrags.size > 0;
    };

    this.canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
    window.addEventListener('touchmove', this.onMove, { passive: false });
    window.addEventListener('touchend', this.onUp);
    window.addEventListener('touchcancel', this.onUp);
  }

  unlockAfterGo() {
    this.readyLocked = false;
    this.lastFrameAt = performance.now();
    this.phaseMachine.transition(MATCH_PHASES.PLAYER_AIM);
    // WarioWare風 0.85秒の1単語キャッチフラッシュ！
    this.verbFlash = { text: 'くぐり抜けろ！', born: performance.now(), dur: 860 };
    this.callbacks.onTurn('カベの隙間に回転＆上下フィットで通り抜けろ！');
  }

  spawnBurst(x, y, color, count = 12) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.2 + Math.random() * 5.8;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: 4 + Math.random() * 3.5, color, born: now, dur: 440
      });
    }
  }

  evaluateWallPass(key, fighter, now) {
    const ln = this.lanes[key];
    const w = this.currentWall;
    const span = this.computeProjectedSpanY(fighter, ln.angle, 46);
    const charTop = ln.y + span.minY;
    const charBot = ln.y + span.maxY;
    const holeTop = ln.centerY + w.gapOffset - w.gapH / 2;
    const holeBot = ln.centerY + w.gapOffset + w.gapH / 2;

    const cleanFit = (charTop >= holeTop - 6) && (charBot <= holeBot + 6);
    const q = sanitizeFighterQuips(fighter.quips, key === 'p1' ? 0 : 1);

    if (cleanFit) {
      ln.passed++;
      ln.passPopAt = now;
      playSE('confirm_big', 0.86);
      playComboChime(ln.passed, 0.45);
      this.spawnBurst(PLAYER_X + 20, ln.y, '#2ee6b8', 12);
      ln.balloon = { text: `フィット!「${q.attack}」`, col: '#1fd173', born: now };
      this.commandLog.record('WALL_PASS', key, { wall: w.num });
    } else {
      ln.hearts = Math.max(0, ln.hearts - 1);
      ln.hurtUntil = now + 900;
      this.camShake?.add(0.58, -1, 0, 10);
      playSE('wall_break', 0.95);
      this.spawnBurst(PLAYER_X, ln.y, '#ff2a5f', 16);
      battleShaderFX.triggerShockwave({
        normX: 0.3,
        normY: key === 'p1' ? 0.36 : 0.72,
        strength: 0.78,
        chroma: 0.85,
        rainbow: 0.55,
        durationMs: 320
      });
      const stamp = getFighterInkStamp(fighter);
      if (stamp) ln.splats.push({ stamp, y: ln.y, angle: ln.angle, born: now });
      ln.balloon = { text: `激突!「${q.hit}」`, col: '#ff2442', born: now };
      this.callbacks.onHighlight?.('clash', '② カベに顔面激突!! キャラ魚拓が残った！', 180);
      this.commandLog.record('WALL_CRASH', key, { wall: w.num, hearts: ln.hearts });
    }
    this.syncDynamicBgm();
  }

  finishMatch() {
    if (this.finished) return;
    this.finished = true;
    setBgmIntensity('normal');
    this.phaseMachine.transition(MATCH_PHASES.FINISH_ANIM);
    const l1 = this.lanes.p1;
    const l2 = this.lanes.p2;
    const p1Score = l1.passed * 10 + l1.hearts * 3;
    const p2Score = l2.passed * 10 + l2.hearts * 3;
    const p1Won = p1Score >= p2Score;

    const didIWin = this.isLocal2P ? p1Won : ((this.myKey === 'p1' && p1Won) || (this.myKey === 'p2' && !p1Won));
    this.callbacks.onFinish(didIWin ? 'YOU WIN!' : 'YOU LOSE...', didIWin);
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    const now = performance.now();
    if (next) {
      this.paused = true;
      this.pausedAt = now;
      this.dragging = false;
      this.activeDrags?.clear();
      this.timers.pause(now);
      return;
    }
    const delta = Math.max(0, now - (this.pausedAt || now));
    this.paused = false;
    this.lastFrameAt = now;
    if (this.verbFlash?.born) this.verbFlash.born += delta;
    for (const ln of [this.lanes.p1, this.lanes.p2]) {
      if (!ln) continue;
      if (ln.hurtUntil > 0) ln.hurtUntil += delta;
      if (ln.passPopAt > 0) ln.passPopAt += delta;
      if (ln.balloon?.born) ln.balloon.born += delta;
      if (ln.emote?.born) ln.emote.born += delta;
    }
    for (const pt of this.particles) {
      if (pt && typeof pt.born === 'number') pt.born += delta;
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

      if (!this.readyLocked && !this.finished && this.currentWall) {
        const w = this.currentWall;
        w.x -= w.speed * dtScale;

        if (!this.isOnline && !this.isLocal2P) {
          const l2 = this.lanes.p2;
          const desiredY = l2.centerY + w.cpuTargetOff;
          l2.y += (desiredY - l2.y) * Math.min(0.2, 0.068 * dtScale);
          l2.angle += (w.cpuTargetAng - l2.angle) * Math.min(0.22, 0.078 * dtScale);
        }

        if (!w.resolvedP1 && w.x <= PLAYER_X + 24) {
          w.resolvedP1 = true;
          this.evaluateWallPass('p1', this.p1Fighter, now);
          this.evaluateWallPass('p2', this.p2Fighter, now);

          if (this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
            this.finishTimer = this.timers.setTimeout(() => {
              if (this.running) this.finishMatch();
            }, 620);
          }
        }

        if (w.x < -80 && !this.finished) {
          if (this.wallIndex >= this.totalWalls || this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
            this.finishMatch();
          } else {
            this.spawnNextWall();
          }
        }
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  getMatchResultSummary() {
    const l1 = this.lanes.p1;
    const l2 = this.lanes.p2;
    const p1Score = l1.passed * 10 + l1.hearts * 3;
    const p2Score = l2.passed * 10 + l2.hearts * 3;
    const p1Won = p1Score >= p2Score;
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: l1.passed,
      p2Wins: l2.passed,
      p1Won,
      targetWins: this.totalWalls,
      turnMode: 'turn',
      funnyAward: `カベ穴フィット賞：${p1Won ? this.p1Name : this.p2Name}（突破 ${Math.max(l1.passed, l2.passed)}/${this.totalWalls}枚）`,
      wallsPassed: this.lanes[this.myKey]?.passed || l1.passed,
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
    const hudTopY = isCompact ? 38 : 12;
    const hudCardH = isCompact ? 58 : 66;
    const hudSafeBottomPx = hudTopY + hudCardH + (isCompact ? 8 : 10);

    const playH = Math.max(180, cssH - hudSafeBottomPx - 6);
    const scale = Math.min((cssW - 12) / WORLD_W, playH / WORLD_H);
    const originX = (cssW - WORLD_W * scale) / 2;
    const originY = hudSafeBottomPx + (playH - WORLD_H * scale) / 2;

    const view = { cssW, cssH, dpr, isCompact, hudTopY, hudCardH, hudSafeBottomPx, scale, originX, originY };
    this.lastView = view;
    return view;
  }

  drawHeart(ctx, cx, cy, r, filled) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.72);
    ctx.bezierCurveTo(-r * 1.25, -r * 0.15, -r * 0.85, -r * 1.05, 0, -r * 0.35);
    ctx.bezierCurveTo(r * 0.85, -r * 1.05, r * 1.25, -r * 0.15, 0, r * 0.72);
    ctx.closePath();
    ctx.fillStyle = filled ? '#ff2d55' : 'rgba(20, 11, 46, 0.45)';
    ctx.fill();
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
  }

  drawArcadeHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const appSt = getAppSettings();
    const cardW = isCompact
      ? Math.min(142, Math.floor((cssW - 102) / 2))
      : Math.min(260, Math.floor((cssW - 350) / 2));
    const leftX = isCompact ? 8 : Math.max(96, Math.floor(cssW * 0.085));
    const rightX = cssW - leftX - cardW;

    const drawCard = (x, key, dispName, fighter, isP1) => {
      const ln = this.lanes[key];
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

      const avSz = isCompact ? 36 : 44;
      const avX = isP1 ? x + 6 : x + cardW - avSz - 6;
      const avY = hudTopY + (hudCardH - avSz) / 2;
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(avX, avY, avSz, avSz, 8);
      ctx.fill();
      ctx.stroke();
      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        fighter,
        now < ln.hurtUntil
      );
      if (avInfo.img) {
        drawAvatarInsideRect(ctx, avInfo, avX + 2, avY + 2, avSz - 4, avSz - 4, 6);
      }

      const textX = isP1 ? avX + avSz + 6 : x + 6;
      const textW = cardW - avSz - 18;
      const nameStr = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      ctx.font = `900 ${isCompact ? 11.5 : 14}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.4;
      ctx.fillStyle = '#ffffff';
      const nx = isP1 ? textX : textX + textW;
      ctx.strokeText(nameStr, nx, hudTopY + (isCompact ? 17 : 20), textW);
      ctx.fillText(nameStr, nx, hudTopY + (isCompact ? 17 : 20), textW);

      // ハートライフ3個 ＆ 突破カウント（狭幅320pxでも絶対に重ならない2ゾーン分離配置！）
      const hr = isCompact ? Math.min(5.0, Math.max(3.8, textW / 18)) : 7;
      const hGap = isCompact ? hr * 2.35 : 17;
      const hy = hudTopY + (isCompact ? 34 : 38);
      for (let i = 0; i < 3; i++) {
        const hx = isP1 ? textX + hr + i * hGap : textX + textW - hr - (2 - i) * hGap;
        this.drawHeart(ctx, hx, hy, hr, i < ln.hearts);
      }

      // 突破カウント（狭幅時はハートの下段に配置して1pxも被らせない！）
      let popSc = 1.0;
      if (ln.passPopAt > 0 && !appSt.reduceFlash) {
        const age = (now - ln.passPopAt) / 340;
        if (age >= 0 && age < 1) popSc = 1 + (1 - EASINGS.easeOutElastic(age)) * (isCompact ? 0.22 : 0.36);
      }
      const scoreX = isP1 ? textX + textW : textX;
      const scoreY = isCompact ? (hudTopY + hudCardH - 7) : (hudTopY + hudCardH - 12);
      ctx.save();
      ctx.translate(scoreX, scoreY);
      ctx.scale(popSc, popSc);
      ctx.font = `900 ${isCompact ? 14.5 : 23}px "Lilita One", sans-serif`;
      ctx.textAlign = isP1 ? 'right' : 'left';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isCompact ? 3.8 : 4.6;
      ctx.fillStyle = '#ffe047';
      ctx.strokeText(`${ln.passed}/${this.totalWalls}`, 0, 0);
      ctx.fillText(`${ln.passed}/${this.totalWalls}`, 0, 0);
      ctx.restore();
      ctx.restore();
    };

    drawCard(leftX, 'p1', this.p1Name, this.p1Fighter, true);
    drawCard(rightX, 'p2', this.p2Name, this.p2Fighter, false);

    // 中央 WALL バッジ
    const bw = isCompact ? 82 : 122;
    const bh = isCompact ? 34 : 42;
    const bx = cssW / 2 - bw / 2;
    const by = hudTopY + (hudCardH - bh) / 2;
    ctx.save();
    ctx.fillStyle = '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();
    ctx.font = `900 ${isCompact ? 14 : 18}px "Luckiest Guy", "Lilita One", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe047';
    ctx.fillText(`WALL ${this.wallIndex}/${this.totalWalls}`, cssW / 2, by + bh / 2 + 1, bw - 10);
    ctx.restore();
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const ctx = this.ctx;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // 1. 昼バラエティ調・爽やか背景（余白ゼロ！）
    const bg = ctx.createLinearGradient(0, 0, 0, view.cssH);
    bg.addColorStop(0, '#1e1344');
    bg.addColorStop(0.5, '#2b1d5e');
    bg.addColorStop(1, '#1a1038');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, view.cssW, view.cssH);

    // 2. ワールド座標系
    ctx.save();
    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(view.cssW / 2 + camSample.x, view.cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-view.cssW / 2, -view.cssH / 2);
    }
    this._shakeLegacy = 0;

    ctx.translate(view.originX, view.originY);
    ctx.scale(view.scale, view.scale);

    const drawLaneTrack = (key, bgCol, accentCol, labelTxt, fighter) => {
      const ln = this.lanes[key];
      const topY = ln.topY;
      ctx.save();
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.roundRect(10, topY, WORLD_W - 20, LANE_H, 24); ctx.fill(); ctx.stroke();

      ctx.save();
      ctx.beginPath(); ctx.roundRect(12, topY + 2, WORLD_W - 24, LANE_H - 4, 22); ctx.clip();

      // レーン背景のうっすら進行矢印帯
      ctx.fillStyle = key === 'p1' ? 'rgba(0, 180, 255, 0.06)' : 'rgba(255, 45, 120, 0.06)';
      for (let gx = 40; gx < WORLD_W; gx += 120) {
        ctx.fillRect(gx, topY, 44, LANE_H);
      }

      // 魚拓スタンプ履歴
      ln.splats.forEach((sp) => {
        ctx.save();
        ctx.globalAlpha = 0.18;
        ctx.translate(PLAYER_X, sp.y);
        ctx.rotate(sp.angle);
        ctx.drawImage(sp.stamp, -48, -48, 96, 96);
        ctx.restore();
      });

      const w = this.currentWall;
      const span = this.computeProjectedSpanY(fighter, ln.angle, 46);
      const charTop = ln.y + span.minY;
      const charBot = ln.y + span.maxY;
      let fitsNow = false;

      if (w) {
        const holeTop = ln.centerY + w.gapOffset - w.gapH / 2;
        const holeBot = ln.centerY + w.gapOffset + w.gapH / 2;
        fitsNow = (charTop >= holeTop - 6) && (charBot <= holeBot + 6);

        ctx.fillStyle = w.color;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.5;

        if (holeTop > topY + 6) {
          ctx.beginPath();
          ctx.roundRect(w.x - w.w / 2, topY + 4, w.w, holeTop - (topY + 4), 10);
          ctx.fill(); ctx.stroke();
        }
        const laneBot = topY + LANE_H - 4;
        if (holeBot < laneBot - 6) {
          ctx.beginPath();
          ctx.roundRect(w.x - w.w / 2, holeBot, w.w, laneBot - holeBot, 10);
          ctx.fill(); ctx.stroke();
        }
        ctx.strokeStyle = fitsNow ? '#1fd173' : '#ffe047';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(106, holeTop); ctx.lineTo(w.x, holeTop);
        ctx.moveTo(106, holeBot); ctx.lineTo(w.x, holeBot);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // フィット判定ブラケット（緑＝通過OK！／赤＝はみ出し注意！）
      const isHurt = now < ln.hurtUntil;
      ctx.strokeStyle = isHurt ? '#ff2442' : (fitsNow ? '#1fd173' : '#ff6b35');
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(108, charTop);
      ctx.lineTo(108, charBot);
      ctx.moveTo(101, charTop); ctx.lineTo(116, charTop);
      ctx.moveTo(101, charBot); ctx.lineTo(116, charBot);
      ctx.stroke();

      ctx.save();
      ctx.translate(PLAYER_X, ln.y);
      if (isHurt) ctx.scale(0.66, 1.3);
      ctx.rotate(ln.angle);
      const hasHurt = Boolean(fighter.hurtDataUrl || fighter.hurtImg);
      const src = getFighterDrawable(fighter, isHurt && hasHurt);
      if (src) ctx.drawImage(src, -54, -54, 108, 108);
      ctx.restore();

      // 左上ミニレーンラベル
      ctx.fillStyle = accentCol;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.roundRect(22, topY + 10, 92, 26, 13); ctx.fill(); ctx.stroke();
      ctx.font = '900 13px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelTxt, 68, topY + 23, 82);

      if (ln.balloon && now - ln.balloon.born < 1100) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ln.balloon.col;
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.roundRect(206, ln.y - 52, 200, 34, 17); ctx.fill(); ctx.stroke();
        ctx.font = '800 13.5px "M PLUS Rounded 1c", sans-serif';
        ctx.fillStyle = '#1c103b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ln.balloon.text, 306, ln.y - 35, 184);
      }

      if (ln.emote && now - ln.emote.born < ln.emote.dur) {
        const ep = (now - ln.emote.born) / ln.emote.dur;
        const eAlpha = ep > 0.76 ? Math.max(0, (1 - ep) / 0.24) : 1;
        const ex = 290;
        const ey = Math.max(topY + 58, Math.min(topY + LANE_H - 30, ln.y - 44 - Math.min(12, ep * 18)));
        ctx.save();
        ctx.globalAlpha = eAlpha;
        ctx.font = '900 16px "M PLUS Rounded 1c", sans-serif';
        const tw = Math.min(200, Math.max(82, ctx.measureText(ln.emote.text).width + 26));
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = accentCol;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.roundRect(ex - tw / 2, ey - 19, tw, 38, 19); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#1c103b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ln.emote.text, ex, ey + 1, tw - 16);
        ctx.restore();
      }

      ctx.restore();
      ctx.restore();
    };

    drawLaneTrack('p1', '#fff8eb', '#00b4ff', this.p1Name, this.p1Fighter);
    drawLaneTrack('p2', '#eaf7ff', '#ff2d78', this.p2Name, this.p2Fighter);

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

    ctx.restore();

    // 3. 上部コミックHUD ＆ WarioWare風1単語キャッチフラッシュ
    this.drawArcadeHUD(ctx, view, now);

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
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.canvas.removeEventListener('touchstart', this.onDown);
    window.removeEventListener('touchmove', this.onMove);
    window.removeEventListener('touchend', this.onUp);
    window.removeEventListener('touchcancel', this.onUp);
    this.activeDrags?.clear();
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
