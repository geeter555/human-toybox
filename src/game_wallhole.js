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

// 3Dランウェイ空間定数（横幅480 / 壁高さ270 / 奥行 z: 1.0(遠方) → 0.0(プレイヤー面) → -0.34(カメラ通過)）
const RUNWAY_HALF_W = 240;
const PLAYER_MIN_X = -196;
const PLAYER_MAX_X = 196;
const WALL_HEIGHT = 270;
const WALL_THICK_Z = 0.088;
const CHAR_RADIUS = 48;
const CHAR_STAND_H = 54;
const JUMP_INIT_VY = 14.8;
const JUMP_GRAVITY = 0.72;

// 動画（DODGE WALL / モジモジくん脳カベ）準拠のビビッドカラー＆影色パレット
const WALL_PALETTES = [
  { front: '#ff47a3', side: '#c2186a', top: '#ff8cc8', rim: '#ffe047', label: '縦スリット壁' },
  { front: '#ff4d4d', side: '#b81d24', top: '#ff8a80', rim: '#ffe047', label: 'ジャンプバー壁' },
  { front: '#f2f6ff', side: '#b4c4e0', top: '#ffffff', rim: '#00d2ff', label: '天空アーチ壁' },
  { front: '#ff9214', side: '#c45b00', top: '#ffc166', rim: '#fff275', label: '隅っこ穴壁' },
  { front: '#9b5de5', side: '#6528b5', top: '#c79dff', rim: '#2ee6b8', label: '斜め脳カベ' },
  { front: '#22d86e', side: '#0f9447', top: '#78f5ab', rim: '#ffe047', label: '天空アーチ壁' }
];

export class WallHoleGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.p1Fighter = p1Fighter;
    this.p2Fighter = p2Fighter;
    this.callbacks = callbacks || {};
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
    this.speedMult = this.speedMode === 'fast' ? 1.28 : 1.0;

    this.readyLocked = true;
    this.finished = false;
    this.verbFlash = null;
    this.camShake = new TraumaCamera({ maxPx: 22, maxRot: 0.014, decayPerSec: 2.3 });
    this._shakeLegacy = 0;
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('wallhole', Number(opts.matchSeed) || 0);

    // 同じ3D木製ランウェイ上に1PとCPU/2Pが並んで挑戦！（動画「DODGE WALL」形式）
    const makeLaneState = (startX) => ({
      x: startX,
      y: startX, // 互換用エイリアス
      jumpY: 0,
      jumpVy: 0,
      angle: 0,
      hearts: 3,
      passed: 0,
      passPopAt: 0,
      hurtUntil: 0,
      knockback: null,
      splats: [],
      balloon: null,
      emote: null,
      moveInput: 0,
      lastMoveAt: 0
    });
    this.lanes = {
      p1: makeLaneState(-72),
      p2: makeLaneState(72)
    };

    this.wallIndex = 0;
    this.currentWall = null;
    this.passedWalls = [];
    this.particles = [];
    this.speedLines = [];
    this.dragging = false;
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
    if (v > 0.4 && this.camShake) this.camShake.addFromLegacyShake(v, 0, 1);
  }

  // 実写切り抜きポリゴン（なければ凸包）を取得して2Dワールド点群へ変換
  getFighterWorldPoints(fighter, cx, ch, angleRad, radius = CHAR_RADIUS) {
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const pts = [];
    const drawable = getFighterDrawable(fighter, false);
    const profile = extractSmoothHumanColliders(drawable);
    if (profile && profile.fixtures && profile.fixtures.length > 0) {
      const spriteSize = radius * 2.02;
      for (const fx of profile.fixtures) {
        if (!fx.verts) continue;
        for (let i = 0; i < fx.verts.length; i++) {
          // 少しだけ内側へ丸めて「納得感のある通り抜け」を実現
          const lx = fx.verts[i][0] * spriteSize * 0.84;
          const ly = fx.verts[i][1] * spriteSize * 0.84;
          const rx = lx * cosA - ly * sinA;
          const ry = lx * sinA + ly * cosA;
          pts.push({ x: cx + rx, h: ch - ry });
        }
      }
    }
    if (pts.length === 0) {
      const hull = fighter?.hull?.length
        ? fighter.hull
        : [{ x: 0, y: -0.82 }, { x: 0.48, y: 0 }, { x: 0.42, y: 0.82 }, { x: -0.42, y: 0.82 }, { x: -0.48, y: 0 }];
      for (const pt of hull) {
        const lx = pt.x * radius * 0.84;
        const ly = pt.y * radius * 0.84;
        const rx = lx * cosA - ly * sinA;
        const ry = lx * sinA + ly * cosA;
        pts.push({ x: cx + rx, h: ch - ry });
      }
    }
    return pts;
  }

  computeProjectedSpanX(fighter, angleRad, radius = CHAR_RADIUS) {
    const pts = this.getFighterWorldPoints(fighter, 0, 0, angleRad, radius);
    let minX = 999;
    let maxX = -999;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
    if (minX > maxX) return { minX: -32, maxX: 32 };
    return { minX, maxX };
  }

  findSlimmestAngle(fighter) {
    let bestAng = 0;
    let bestW = 9999;
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const sp = this.computeProjectedSpanX(fighter, a);
      if (sp.maxX - sp.minX < bestW) {
        bestW = sp.maxX - sp.minX;
        bestAng = a;
      }
    }
    return { bestAng, minWidth: bestW };
  }

  // ある点(x, h)が壁の「穴（通過可能領域）」の中にあるかを厳密判定
  isPointInsideCutout(px, ph, wall, pad = 10) {
    if (!wall) return true;
    // 壁より完全に上は通過OK
    if (ph > WALL_HEIGHT + 24) return true;

    if (wall.type === 'low_bar') {
      // 低空ジャンプバー：barH より上なら全面通過OK！
      return ph >= wall.barH - pad;
    }

    if (wall.type === 'tall_slot') {
      // 縦スリット扉：holeX ± holeW/2、高さ 0..holeTop
      return (
        px >= wall.holeX - wall.holeW / 2 - pad &&
        px <= wall.holeX + wall.holeW / 2 + pad &&
        ph <= wall.holeTop + pad
      );
    }

    if (wall.type === 'corner_gap') {
      // 隅っこ穴：端寄りの矩形穴
      return (
        px >= wall.holeX - wall.holeW / 2 - pad &&
        px <= wall.holeX + wall.holeW / 2 + pad &&
        ph <= wall.holeTop + pad
      );
    }

    if (wall.type === 'sky_arch') {
      // 天空アーチ穴：床から archBaseH 浮いた半円＋矩形アーチ
      const dx = px - wall.holeX;
      const archR = wall.archR + pad;
      if (ph < wall.archBaseH - pad) return false;
      if (ph <= wall.archCenterH) {
        return Math.abs(dx) <= archR;
      }
      return Math.hypot(dx, ph - wall.archCenterH) <= archR;
    }

    if (wall.type === 'tilted_slot') {
      // 斜め脳カベ穴：回転長方形の穴
      const dx = px - wall.holeX;
      const dh = ph - wall.holeCenterH;
      const c = Math.cos(-wall.tiltRad);
      const s = Math.sin(-wall.tiltRad);
      const rx = dx * c - dh * s;
      const rh = dx * s + dh * c;
      return Math.abs(rx) <= wall.holeW / 2 + pad && Math.abs(rh) <= wall.holeH / 2 + pad;
    }

    return true;
  }

  evaluateFighterFitsWall(fighter, lane, wall) {
    if (!wall || !lane) return true;
    const ch = CHAR_STAND_H + (lane.jumpY || 0);
    const pts = this.getFighterWorldPoints(fighter, lane.x, ch, lane.angle || 0, CHAR_RADIUS);
    let insideCount = 0;
    for (const pt of pts) {
      if (this.isPointInsideCutout(pt.x, pt.h, wall, 12)) {
        insideCount++;
      }
    }
    // 92%以上の頂点が穴に収まっていれば「気持ちよくフィット通過！」
    return insideCount >= Math.ceil(pts.length * 0.92);
  }

  spawnNextWall() {
    this.wallIndex++;
    const slim1 = this.findSlimmestAngle(this.p1Fighter);
    const slim2 = this.findSlimmestAngle(this.p2Fighter);
    const reqW = Math.max(74, Math.max(slim1.minWidth, slim2.minWidth));

    // 5タイプの壁をバランスよくローテーション＆ランダム抽選（最初は分かりやすい縦スリットor低空バー！）
    const seqPool = this.wallIndex === 1
      ? ['tall_slot', 'low_bar']
      : ['tall_slot', 'low_bar', 'sky_arch', 'corner_gap', 'tilted_slot'];
    const type = seqPool[Math.floor(this.rng() * seqPool.length)];
    const palIndex = (this.wallIndex - 1) % WALL_PALETTES.length;
    const pal = WALL_PALETTES[palIndex];

    // 徐々に迫り来るスピードがアップ（z=1.0 → 0.0 を約3.4秒→2.3秒で駆け抜ける爽快テンポ）
    const baseSpeedZ = (0.0052 + this.wallIndex * 0.00052) * this.speedMult;
    const tighten = Math.min(18, (this.wallIndex - 1) * 2.8);

    const wall = {
      num: this.wallIndex,
      type,
      z: 1.0,
      speedZ: baseSpeedZ,
      palette: pal,
      resolved: false,
      splatsOnWall: [],
      // 穴パラメータ（タイプ別）
      holeX: 0,
      holeW: 132,
      holeTop: 215,
      barH: 76,
      archBaseH: 48,
      archCenterH: 108,
      archR: 84,
      holeCenterH: 96,
      holeH: 184,
      tiltRad: 0,
      // CPU目標
      cpuTargetX: 0,
      cpuTargetAng: 0,
      cpuNeedsJump: false,
      cpuJumpZ: 0.22,
      cpuJumped: false,
      hintText: ''
    };

    if (type === 'tall_slot') {
      wall.holeW = Math.max(106, Math.min(156, Math.round(reqW + 46 - tighten)));
      wall.holeX = Math.round((this.rng() - 0.5) * 250);
      wall.holeTop = 222;
      wall.hintText = '左右に移動してスリットを通れ！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.18;
    } else if (type === 'low_bar') {
      wall.barH = Math.round(64 + Math.min(20, this.wallIndex * 2.8));
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = 'タイミングよくジャンプで飛び越えろ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 160);
      wall.cpuTargetAng = (this.rng() > 0.5 ? 1 : -1) * 0.25;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.20 + this.rng() * 0.08;
    } else if (type === 'sky_arch') {
      wall.archR = Math.max(72, Math.round(92 - tighten * 0.45));
      wall.archBaseH = 44;
      wall.archCenterH = 98;
      wall.holeX = Math.round((this.rng() - 0.5) * 200);
      wall.holeW = wall.archR * 2;
      wall.hintText = 'アーチの下へ移動してジャンプ！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 24;
      wall.cpuTargetAng = slim2.bestAng * 0.5;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.20 + this.rng() * 0.09;
    } else if (type === 'corner_gap') {
      const side = this.rng() > 0.5 ? 1 : -1;
      wall.holeW = Math.max(114, Math.min(158, Math.round(reqW + 48 - tighten)));
      wall.holeX = side * Math.round(RUNWAY_HALF_W - wall.holeW * 0.5 - 12);
      wall.holeTop = 148;
      wall.hintText = side < 0 ? '左端の穴へ急いで駆け込め！' : '右端の穴へ急いで駆け込め！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.2;
    } else {
      // tilted_slot（モジモジくん斜め脳カベ！）
      const tiltSign = this.rng() > 0.5 ? 1 : -1;
      wall.tiltRad = tiltSign * (0.48 + this.rng() * 0.34); // 約27°〜47°
      wall.holeW = Math.max(108, Math.min(148, Math.round(reqW + 44 - tighten)));
      wall.holeH = 194;
      wall.holeX = Math.round((this.rng() - 0.5) * 190);
      wall.holeCenterH = 96;
      wall.hintText = '回転して斜めの脳カベにフィット！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 24;
      wall.cpuTargetAng = wall.tiltRad + (this.rng() - 0.5) * 0.28;
    }

    // CPUもたまにミスして赤ピットへ吹き飛ぶ人間味を演出（約22%でズレる）
    if (this.rng() < 0.22) {
      if (wall.cpuNeedsJump) {
        wall.cpuJumpZ = 0.04; // ジャンプ遅れで激突
      } else {
        wall.cpuTargetX += (this.rng() > 0.5 ? 1 : -1) * 78;
      }
    }

    this.currentWall = wall;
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

  // 操作API（ボタン・キーボード・タッチ共通）
  moveLeft(key = this.myKey) { this.adjustLane(key, -24, 0); }
  moveRight(key = this.myKey) { this.adjustLane(key, 24, 0); }
  rotateLeft(key = this.myKey) { this.adjustLane(key, 0, -0.26); }
  rotateRight(key = this.myKey) { this.adjustLane(key, 0, 0.26); }
  moveUp(key = this.myKey) { this.jump(key); }
  moveDown(key = this.myKey) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln) return;
    if (ln.jumpY > 0) {
      ln.jumpVy = Math.min(ln.jumpVy, -12);
    } else {
      ln.angle *= 0.4;
    }
  }

  jump(key = this.myKey) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln || ln.knockback) return;
    if (ln.jumpY <= 4) {
      ln.jumpVy = JUMP_INIT_VY;
      ln.jumpY = Math.max(ln.jumpY, 1);
      playSE('jump', 0.72);
      this.spawnDeckDust(ln.x, 8);
      this.sendOnlinePose(key, true);
    }
  }

  setMoveInput(dir, key = this.myKey) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln) return;
    ln.moveInput = Math.max(-1, Math.min(1, Number(dir) || 0));
    ln.lastMoveAt = performance.now();
  }

  local2PMove(dir) {
    if (!this.isLocal2P) return;
    if (dir === 'left') this.moveLeft('p2');
    else if (dir === 'right') this.moveRight('p2');
    else if (dir === 'up') this.jump('p2');
    else if (dir === 'down') this.rotateRight('p2');
    else if (dir === 'harisen') this.rotateLeft('p2');
    else if (dir === 'kick') this.rotateRight('p2');
  }

  adjustLane(key, dx, dAng) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln || ln.knockback) return;
    ln.x = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, ln.x + dx));
    ln.y = ln.x;
    ln.angle += dAng;
    if (Math.abs(dAng) > 0.05) playSE('cursor', 0.42);
    this.sendOnlinePose(key, Math.abs(dAng) >= 0.2);
  }

  sendOnlinePose(key, force = false) {
    if (!this.isOnline || key !== this.myKey) return;
    const ln = this.lanes[key];
    const nowTs = performance.now();
    if (force || nowTs - (this.lastPoseSentAt || 0) >= 33) {
      this.lastPoseSentAt = nowTs;
      this.net.send({
        kind: 'wh_pose',
        actor: key,
        x: ln.x,
        y: ln.x,
        jumpY: ln.jumpY,
        angle: ln.angle
      });
    }
  }

  onNetworkAction(data) {
    if (data?.kind === 'wh_pose' && this.lanes[data.actor]) {
      const ln = this.lanes[data.actor];
      if (typeof data.x === 'number') ln.x = data.x;
      else if (typeof data.y === 'number') ln.x = data.y;
      ln.y = ln.x;
      if (typeof data.jumpY === 'number') ln.jumpY = data.jumpY;
      if (typeof data.angle === 'number') ln.angle = data.angle;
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
    const toLocalPt = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
        w: Math.max(1, rect.width),
        h: Math.max(1, rect.height)
      };
    };
    const pickTargetKey = (pt) => {
      if (!this.isLocal2P) return this.myKey;
      return pt.x >= pt.w * 0.5 ? 'p2' : 'p1';
    };

    this.onDown = (e) => {
      if (this.paused || this.readyLocked || this.finished) return;
      if (e.touches) {
        if (e.cancelable) e.preventDefault();
        for (const t of Array.from(e.changedTouches || [])) {
          const pt = toLocalPt(t.clientX, t.clientY);
          const targetKey = pickTargetKey(pt);
          this.activeDrags.set(t.identifier, { pt, startPt: pt, targetKey, jumped: false });
        }
      } else {
        const pt = toLocalPt(e.clientX, e.clientY);
        const targetKey = pickTargetKey(pt);
        this.activeDrags.set('mouse', { pt, startPt: pt, targetKey, jumped: false });
      }
      this.dragging = this.activeDrags.size > 0;
    };

    this.onMove = (e) => {
      if (this.paused || !this.activeDrags.size || this.readyLocked || this.finished) return;
      if (e.cancelable) e.preventDefault();
      const applyDrag = (st, pt) => {
        const dxPx = pt.x - st.pt.x;
        const dyFromStart = pt.y - st.startPt.y;
        st.pt = pt;
        const deckPxW = Math.max(160, (this.lastView?.deckHalfPx0 || 180) * 2);
        const worldDx = (dxPx / deckPxW) * (RUNWAY_HALF_W * 2) * 1.15;
        this.adjustLane(st.targetKey, worldDx, 0);
        // 上方向へスッとフリックでジャンプ！
        if (!st.jumped && dyFromStart <= -28) {
          st.jumped = true;
          this.jump(st.targetKey);
        }
      };

      if (e.touches) {
        for (const t of Array.from(e.changedTouches || [])) {
          const st = this.activeDrags.get(t.identifier);
          if (!st) continue;
          applyDrag(st, toLocalPt(t.clientX, t.clientY));
        }
      } else {
        const st = this.activeDrags.get('mouse');
        if (!st) return;
        applyDrag(st, toLocalPt(e.clientX, e.clientY));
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
    this.verbFlash = { text: 'カベを抜けろ！', born: performance.now(), dur: 880 };
    this.callbacks.onTurn('奥から迫る3Dカベの穴に横移動・ジャンプ・回転でフィットせよ！');
  }

  spawnDeckDust(worldX, count = 8) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      this.particles.push({
        worldX: worldX + (Math.random() - 0.5) * 34,
        worldH: 4 + Math.random() * 14,
        worldZ: 0,
        vx: (Math.random() - 0.5) * 5.2,
        vh: 1.5 + Math.random() * 3.8,
        vz: (Math.random() - 0.5) * 0.012,
        r: 4 + Math.random() * 3.5,
        color: '#fff6d6',
        born: now,
        dur: 380
      });
    }
  }

  spawnWorldBurst(worldX, worldH, color, count = 16) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3.2 + Math.random() * 7.5;
      this.particles.push({
        worldX,
        worldH,
        worldZ: 0.01,
        vx: Math.cos(a) * sp,
        vh: Math.sin(a) * sp + 2.2,
        vz: -0.008 - Math.random() * 0.015,
        r: 4.5 + Math.random() * 4.5,
        color,
        born: now,
        dur: 520
      });
    }
  }

  evaluateWallPass(key, fighter, now) {
    const ln = this.lanes[key];
    const w = this.currentWall;
    const cleanFit = this.evaluateFighterFitsWall(fighter, ln, w);
    const q = sanitizeFighterQuips(fighter.quips, key === 'p1' ? 0 : 1);

    if (cleanFit) {
      ln.passed++;
      ln.passPopAt = now;
      playSE('confirm_big', 0.88);
      playComboChime(ln.passed, 0.45);
      this.spawnWorldBurst(ln.x, CHAR_STAND_H + ln.jumpY, '#2ee6b8', 16);
      ln.balloon = { text: `クリア!「${q.attack}」`, col: '#1fd173', born: now };
      this.commandLog.record('WALL_PASS', key, { wall: w.num, type: w.type });
    } else {
      ln.hearts = Math.max(0, ln.hearts - 1);
      ln.hurtUntil = now + 980;
      // 動画のように壁に吹き飛ばされ、木製デッキから下の赤ピットへ豪快に吹っ飛ぶ！
      const pushSide = ln.x >= 0 ? 1 : -1;
      ln.knockback = {
        x: ln.x,
        h: CHAR_STAND_H + ln.jumpY,
        z: 0,
        vx: pushSide * (5.2 + Math.random() * 3.4),
        vh: 7.4,
        vz: -0.024,
        rot: ln.angle,
        vrot: pushSide * 0.24,
        born: now,
        dur: 760
      };
      this.camShake?.add(0.68, 0, 1, 13);
      playSE('wall_break', 0.96);
      this.spawnWorldBurst(ln.x, CHAR_STAND_H + ln.jumpY, '#ff2a5f', 22);
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.15, Math.min(0.85, 0.5 + (ln.x / RUNWAY_HALF_W) * 0.36)),
        normY: 0.68,
        strength: 0.85,
        chroma: 0.92,
        rainbow: 0.55,
        durationMs: 360
      });
      const stamp = getFighterInkStamp(fighter);
      if (stamp) {
        w.splatsOnWall.push({
          stamp,
          x: ln.x,
          h: CHAR_STAND_H + ln.jumpY,
          angle: ln.angle
        });
      }
      ln.balloon = { text: `激突!「${q.hit}」`, col: '#ff2442', born: now };
      this.callbacks.onHighlight?.('clash', '② 3Dカベに顔面激突!! 赤ピットへ吹き飛んだ！', 190);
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
      if (ln.knockback?.born) ln.knockback.born += delta;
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

      if (!this.readyLocked && !this.finished) {
        // プレイヤー物理（連続移動入力・ジャンプ重力・ノックバック吹き飛び更新）
        for (const key of ['p1', 'p2']) {
          const ln = this.lanes[key];
          if (ln.knockback) {
            const kb = ln.knockback;
            kb.x += kb.vx * dtScale;
            kb.h += kb.vh * dtScale;
            kb.vh -= 0.78 * dtScale;
            kb.z += kb.vz * dtScale;
            kb.rot += kb.vrot * dtScale;
            if (now - kb.born >= kb.dur) {
              ln.knockback = null;
              ln.jumpY = 0;
              ln.jumpVy = 0;
            }
            continue;
          }
          if (ln.moveInput !== 0 && now - (ln.lastMoveAt || 0) < 220) {
            ln.x = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, ln.x + ln.moveInput * 7.8 * dtScale));
            ln.y = ln.x;
          } else {
            ln.moveInput = 0;
          }
          if (ln.jumpY > 0 || ln.jumpVy !== 0) {
            ln.jumpY += ln.jumpVy * dtScale;
            // 頂点付近でわずかに滞空感を出すと天空アーチ＆低空バーが最高に気持ちいい！
            const grav = Math.abs(ln.jumpVy) < 2.4 ? JUMP_GRAVITY * 0.68 : JUMP_GRAVITY;
            ln.jumpVy -= grav * dtScale;
            if (ln.jumpY <= 0) {
              ln.jumpY = 0;
              ln.jumpVy = 0;
            }
          }
        }

        // 迫り来る3D壁の進行
        if (this.currentWall) {
          const w = this.currentWall;
          w.z -= w.speedZ * dtScale;

          // CPU AI（ランウェイ上で実際に左右移動・回転・ジャンプして見せる！）
          if (!this.isOnline && !this.isLocal2P && !this.lanes.p2.knockback) {
            const l2 = this.lanes.p2;
            const dx = w.cpuTargetX - l2.x;
            l2.x += dx * Math.min(0.18, 0.068 * dtScale);
            l2.x = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, l2.x));
            l2.y = l2.x;
            l2.angle += (w.cpuTargetAng - l2.angle) * Math.min(0.22, 0.085 * dtScale);
            if (w.cpuNeedsJump && !w.cpuJumped && w.z <= w.cpuJumpZ && l2.jumpY <= 2) {
              w.cpuJumped = true;
              this.jump('p2');
            }
          }

          // 壁がプレイヤー面（z = 0）へ到達した瞬間に判定！
          if (!w.resolved && w.z <= 0.015) {
            w.resolved = true;
            this.evaluateWallPass('p1', this.p1Fighter, now);
            this.evaluateWallPass('p2', this.p2Fighter, now);

            if (this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
              this.finishTimer = this.timers.setTimeout(() => {
                if (this.running) this.finishMatch();
              }, 760);
            }
          }

          // カメラを勢いよく通り過ぎたら次の壁へ！
          if (w.z < -0.32 && !this.finished) {
            if (this.wallIndex >= this.totalWalls || this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
              this.finishMatch();
            } else {
              this.spawnNextWall();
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
      funnyAward: `3D脳カベ突破賞：${p1Won ? this.p1Name : this.p2Name}（突破 ${Math.max(l1.passed, l2.passed)}/${this.totalWalls}枚）`,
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
    const hudCardH = isCompact ? 56 : 64;
    const hudSafeBottomPx = hudTopY + hudCardH + (isCompact ? 6 : 8);

    const playH = Math.max(180, cssH - hudSafeBottomPx);
    const vpX = cssW * 0.5;
    const vpY = hudSafeBottomPx + playH * 0.25;
    const deckY0 = hudSafeBottomPx + playH * 0.88;
    const deckHalfPx0 = Math.min(cssW * 0.43, playH * 0.56);
    const wallPxH0 = (deckY0 - vpY) * 1.06;

    const view = {
      cssW, cssH, dpr, isCompact,
      hudTopY, hudCardH, hudSafeBottomPx, playH,
      vpX, vpY, deckY0, deckHalfPx0, wallPxH0
    };
    this.lastView = view;
    return view;
  }

  // 3D→2D透視投影（z=0がプレイヤー面、z=1が最奥）
  project(x, h, z, view) {
    const clampedZ = Math.max(-0.34, z);
    const p = 1 / (1 + clampedZ * 2.55);
    const sx = view.vpX + (x / RUNWAY_HALF_W) * view.deckHalfPx0 * p;
    const sy = view.vpY + ((view.deckY0 - view.vpY) - (h / WALL_HEIGHT) * view.wallPxH0) * p;
    return { x: sx, y: sy, p };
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

  // 昼の爽やか空＋赤落下ゾーン＋遠近感あふれる木製ランウェイ＋シアン光の左右柵を描画！
  draw3DRunwayStage(ctx, view, now) {
    const { cssW, cssH, vpX, vpY } = view;

    // 1. 明るい昼バラエティ空グラデーション
    const sky = ctx.createLinearGradient(0, 0, 0, vpY + 80);
    sky.addColorStop(0, '#6ecbff');
    sky.addColorStop(0.58, '#b8e8ff');
    sky.addColorStop(1, '#eaf8ff');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, cssW, cssH);

    // ふわふわ雲（昼の開放感）
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    const cloudDrift = ((now * 0.006) % (cssW + 180)) - 90;
    const clouds = [
      { x: (cloudDrift + cssW * 0.15) % (cssW + 140) - 70, y: vpY * 0.52, r: 26 },
      { x: (cloudDrift * 0.7 + cssW * 0.78) % (cssW + 140) - 70, y: vpY * 0.68, r: 22 }
    ];
    for (const cl of clouds) {
      ctx.beginPath();
      ctx.arc(cl.x, cl.y, cl.r, 0, Math.PI * 2);
      ctx.arc(cl.x + cl.r * 0.9, cl.y - 4, cl.r * 0.82, 0, Math.PI * 2);
      ctx.arc(cl.x - cl.r * 0.85, cl.y + 2, cl.r * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 2. 下層の赤色エリミネーション・ピット（動画の赤い落下ゾーン！）
    const pitGrad = ctx.createLinearGradient(0, vpY + 12, 0, cssH);
    pitGrad.addColorStop(0, '#5a1428');
    pitGrad.addColorStop(0.32, '#a31538');
    pitGrad.addColorStop(0.75, '#e01e4a');
    pitGrad.addColorStop(1, '#850b26');
    ctx.fillStyle = pitGrad;
    ctx.fillRect(0, vpY + 18, cssW, cssH - (vpY + 18));

    // 赤ピット内のうっすら警戒グリッド光
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 130, 160, 0.22)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i <= 6; i++) {
      const gy = vpY + 26 + ((cssH - vpY - 26) * (i * i)) / 36;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(cssW, gy);
      ctx.stroke();
    }
    ctx.restore();

    // 3. 木製デッキの厚み側面（浮遊プラットフォーム感！）
    const farL = this.project(-RUNWAY_HALF_W, 0, 1.05, view);
    const farR = this.project(RUNWAY_HALF_W, 0, 1.05, view);
    const nearL = this.project(-RUNWAY_HALF_W, 0, -0.22, view);
    const nearR = this.project(RUNWAY_HALF_W, 0, -0.22, view);
    const nearLBot = this.project(-RUNWAY_HALF_W, -32, -0.22, view);
    const nearRBot = this.project(RUNWAY_HALF_W, -32, -0.22, view);
    const farLBot = this.project(-RUNWAY_HALF_W, -32, 1.05, view);
    const farRBot = this.project(RUNWAY_HALF_W, -32, 1.05, view);

    ctx.fillStyle = '#754b2c';
    ctx.beginPath();
    ctx.moveTo(farL.x, farL.y); ctx.lineTo(nearL.x, nearL.y);
    ctx.lineTo(nearLBot.x, nearLBot.y); ctx.lineTo(farLBot.x, farLBot.y);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(farR.x, farR.y); ctx.lineTo(nearR.x, nearR.y);
    ctx.lineTo(nearRBot.x, nearRBot.y); ctx.lineTo(farRBot.x, farRBot.y);
    ctx.closePath();
    ctx.fill();

    // 4. 温かみのある木製プランク・ランウェイ本体（動画と同じ縦板パース！）
    const deckGrad = ctx.createLinearGradient(0, farL.y, 0, cssH);
    deckGrad.addColorStop(0, '#c29268');
    deckGrad.addColorStop(0.35, '#d6aa82');
    deckGrad.addColorStop(1, '#e7c29e');
    ctx.fillStyle = deckGrad;
    ctx.beginPath();
    ctx.moveTo(farL.x, farL.y);
    ctx.lineTo(farR.x, farR.y);
    ctx.lineTo(nearR.x, nearR.y);
    ctx.lineTo(nearL.x, nearL.y);
    ctx.closePath();
    ctx.fill();

    // 縦方向の木板目（自然なガイドラインとして奥行き＆位置合わせを直感化！）
    ctx.save();
    ctx.strokeStyle = 'rgba(116, 72, 36, 0.34)';
    ctx.lineWidth = 1.6;
    const plankCount = 12;
    for (let i = 1; i < plankCount; i++) {
      const wx = -RUNWAY_HALF_W + (RUNWAY_HALF_W * 2 * i) / plankCount;
      const pFar = this.project(wx, 0, 1.05, view);
      const pNear = this.project(wx, 0, -0.22, view);
      ctx.beginPath();
      ctx.moveTo(pFar.x, pFar.y);
      ctx.lineTo(pNear.x, pNear.y);
      ctx.stroke();
    }
    // 横方向の板継ぎ目（奥から手前へうっすら距離感を刻む）
    ctx.strokeStyle = 'rgba(116, 72, 36, 0.16)';
    for (const zMark of [0.82, 0.62, 0.44, 0.28, 0.14]) {
      const ml = this.project(-RUNWAY_HALF_W, 0, zMark, view);
      const mr = this.project(RUNWAY_HALF_W, 0, zMark, view);
      ctx.beginPath();
      ctx.moveTo(ml.x, ml.y);
      ctx.lineTo(mr.x, mr.y);
      ctx.stroke();
    }

    // プレイヤー立ち位置ライン（z = 0）をクリーンな白ラインで強調
    const plL = this.project(-RUNWAY_HALF_W, 0, 0, view);
    const plR = this.project(RUNWAY_HALF_W, 0, 0, view);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(plL.x, plL.y);
    ctx.lineTo(plR.x, plR.y);
    ctx.stroke();
    ctx.restore();

    // 5. 左右の光るシアン・ブルー半透明サイドピラー＆バリア（動画 step_18 / step_28 準拠！）
    const pillarZs = [1.0, 0.66, 0.36, 0.10];
    for (const side of [-1, 1]) {
      const wx = side * (RUNWAY_HALF_W + 6);
      // サイドの光のレール帯
      const bFar = this.project(wx, 0, 1.05, view);
      const bNear = this.project(wx, 0, -0.22, view);
      const tFar = this.project(wx, 230, 1.05, view);
      const tNear = this.project(wx, 230, -0.22, view);

      ctx.save();
      const railGrad = ctx.createLinearGradient(0, tNear.y, 0, bNear.y);
      railGrad.addColorStop(0, 'rgba(0, 212, 255, 0.04)');
      railGrad.addColorStop(1, 'rgba(0, 212, 255, 0.24)');
      ctx.fillStyle = railGrad;
      ctx.beginPath();
      ctx.moveTo(bFar.x, bFar.y);
      ctx.lineTo(bNear.x, bNear.y);
      ctx.lineTo(tNear.x, tNear.y);
      ctx.lineTo(tFar.x, tFar.y);
      ctx.closePath();
      ctx.fill();

      // 発光するシアン柱（遠近サイズ付き）
      for (const pz of pillarZs) {
        const pb = this.project(wx, 0, pz, view);
        const pt = this.project(wx, 260, pz, view);
        const pw = Math.max(4, 18 * pb.p);
        const pGrad = ctx.createLinearGradient(pb.x - pw / 2, 0, pb.x + pw / 2, 0);
        pGrad.addColorStop(0, 'rgba(0, 195, 255, 0.32)');
        pGrad.addColorStop(0.5, 'rgba(180, 248, 255, 0.92)');
        pGrad.addColorStop(1, 'rgba(0, 195, 255, 0.32)');
        ctx.fillStyle = pGrad;
        ctx.fillRect(pb.x - pw / 2, pt.y, pw, pb.y - pt.y);
      }

      // デッキ縁のシアン発光エッジライン
      ctx.strokeStyle = '#38e8ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bFar.x, bFar.y);
      ctx.lineTo(bNear.x, bNear.y);
      ctx.stroke();
      ctx.restore();
    }

    // 6. 迫る壁の「通過目標ガイド」を床(z=0)にうっすら投影（直感的に穴位置とジャンプ必要性がわかる！）
    const w = this.currentWall;
    if (w && w.z > -0.05) {
      const p1Fits = this.evaluateFighterFitsWall(this.p1Fighter, this.lanes.p1, w);
      const guideCol = p1Fits ? 'rgba(31, 209, 115, 0.38)' : 'rgba(255, 224, 71, 0.34)';
      const borderCol = p1Fits ? '#1fd173' : '#ffe047';
      ctx.save();
      if (w.type === 'low_bar') {
        const gL = this.project(-RUNWAY_HALF_W + 8, 0, 0.04, view);
        const gR = this.project(RUNWAY_HALF_W - 8, 0, 0.04, view);
        const gL2 = this.project(-RUNWAY_HALF_W + 8, 0, -0.04, view);
        const gR2 = this.project(RUNWAY_HALF_W - 8, 0, -0.04, view);
        ctx.fillStyle = guideCol;
        ctx.beginPath();
        ctx.moveTo(gL.x, gL.y); ctx.lineTo(gR.x, gR.y);
        ctx.lineTo(gR2.x, gR2.y); ctx.lineTo(gL2.x, gL2.y);
        ctx.closePath();
        ctx.fill();
      } else {
        const hw = Math.max(36, (w.holeW || 120) * 0.5);
        const gx1 = Math.max(-RUNWAY_HALF_W + 4, w.holeX - hw);
        const gx2 = Math.min(RUNWAY_HALF_W - 4, w.holeX + hw);
        const bL = this.project(gx1, 0, Math.min(0.95, Math.max(0.05, w.z)), view);
        const bR = this.project(gx2, 0, Math.min(0.95, Math.max(0.05, w.z)), view);
        const fL = this.project(gx1, 0, -0.04, view);
        const fR = this.project(gx2, 0, -0.04, view);
        ctx.fillStyle = guideCol;
        ctx.beginPath();
        ctx.moveTo(bL.x, bL.y); ctx.lineTo(bR.x, bR.y);
        ctx.lineTo(fR.x, fR.y); ctx.lineTo(fL.x, fL.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = borderCol;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([7, 6]);
        ctx.beginPath();
        ctx.moveTo(bL.x, bL.y); ctx.lineTo(fL.x, fL.y);
        ctx.moveTo(bR.x, bR.y); ctx.lineTo(fR.x, fR.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  }

  // 厚みのある3Dカラー壁（動画のピンク/オレンジ/白/赤/緑の立体スラブ＋穴の内壁シャドウ！）を描画
  draw3DWall(ctx, view, wall, now) {
    if (!wall) return;
    const zF = wall.z;
    const zB = wall.z + WALL_THICK_Z;
    if (zF < -0.33) return;

    const pal = wall.palette;
    const alpha = zF < -0.14 ? Math.max(0, 1 - (-0.14 - zF) / 0.19) : 1;
    ctx.save();
    ctx.globalAlpha = alpha;

    // ユーティリティ：3D立体直方体（x1..x2, h1..h2, zF..zB）を奥行き面込みで描画
    const drawSlab3D = (x1, x2, h1, h2) => {
      if (x2 <= x1 + 1 || h2 <= h1 + 1) return;
      const fBL = this.project(x1, h1, zF, view);
      const fBR = this.project(x2, h1, zF, view);
      const fTR = this.project(x2, h2, zF, view);
      const fTL = this.project(x1, h2, zF, view);

      const bBL = this.project(x1, h1, zB, view);
      const bBR = this.project(x2, h1, zB, view);
      const bTR = this.project(x2, h2, zB, view);
      const bTL = this.project(x1, h2, zB, view);

      // 1) 上面（カメラより低い高さなら見える！低空ジャンプバーや穴下辺の厚み表現）
      if (bTL.y < fTL.y) {
        ctx.fillStyle = pal.top;
        ctx.beginPath();
        ctx.moveTo(fTL.x, fTL.y); ctx.lineTo(fTR.x, fTR.y);
        ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bTL.x, bTL.y);
        ctx.closePath();
        ctx.fill();
      }
      // 2) 下面（頭上の梁・アーチ上の裏側厚み！）
      if (bBL.y > fBL.y) {
        ctx.fillStyle = pal.side;
        ctx.beginPath();
        ctx.moveTo(fBL.x, fBL.y); ctx.lineTo(fBR.x, fBR.y);
        ctx.lineTo(bBR.x, bBR.y); ctx.lineTo(bBL.x, bBL.y);
        ctx.closePath();
        ctx.fill();
      }
      // 3) 内向き左側面（穴の右壁の内側厚み！）
      if (x1 > -RUNWAY_HALF_W + 2 && bBL.x > fBL.x) {
        ctx.fillStyle = pal.side;
        ctx.beginPath();
        ctx.moveTo(fBL.x, fBL.y); ctx.lineTo(fTL.x, fTL.y);
        ctx.lineTo(bTL.x, bTL.y); ctx.lineTo(bBL.x, bBL.y);
        ctx.closePath();
        ctx.fill();
      }
      // 4) 内向き右側面（穴の左壁の内側厚み！）
      if (x2 < RUNWAY_HALF_W - 2 && bBR.x < fBR.x) {
        ctx.fillStyle = pal.side;
        ctx.beginPath();
        ctx.moveTo(fBR.x, fBR.y); ctx.lineTo(fTR.x, fTR.y);
        ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bBR.x, bBR.y);
        ctx.closePath();
        ctx.fill();
      }

      // 5) 手前正面（ビビッドカラー＋黒縁のポップな立体壁！）
      ctx.fillStyle = pal.front;
      ctx.beginPath();
      ctx.moveTo(fBL.x, fBL.y);
      ctx.lineTo(fBR.x, fBR.y);
      ctx.lineTo(fTR.x, fTR.y);
      ctx.lineTo(fTL.x, fTL.y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = Math.max(1.5, 3.6 * fBL.p);
      ctx.stroke();
    };

    const L = -RUNWAY_HALF_W;
    const R = RUNWAY_HALF_W;
    const H = WALL_HEIGHT;

    if (wall.type === 'low_bar') {
      drawSlab3D(L, R, 0, wall.barH);
      // 上辺に「▲ JUMP!」ストライプ警告ライン
      const fTL = this.project(L, wall.barH, zF, view);
      const fTR = this.project(R, wall.barH, zF, view);
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = Math.max(2, 5 * fTL.p);
      ctx.setLineDash([12 * fTL.p, 10 * fTL.p]);
      ctx.beginPath();
      ctx.moveTo(fTL.x, fTL.y);
      ctx.lineTo(fTR.x, fTR.y);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (wall.type === 'tall_slot' || wall.type === 'corner_gap') {
      const hL = Math.max(L, wall.holeX - wall.holeW / 2);
      const hR = Math.min(R, wall.holeX + wall.holeW / 2);
      // 上部の梁＋左壁＋右壁
      drawSlab3D(L, R, wall.holeTop, H);
      drawSlab3D(L, hL, 0, wall.holeTop);
      drawSlab3D(hR, R, 0, wall.holeTop);

      // 穴の縁を明るく縁取り（フィット判定連動！）
      const fitsP1 = this.evaluateFighterFitsWall(this.p1Fighter, this.lanes.p1, wall);
      const oBL = this.project(hL, 0, zF, view);
      const oTL = this.project(hL, wall.holeTop, zF, view);
      const oTR = this.project(hR, wall.holeTop, zF, view);
      const oBR = this.project(hR, 0, zF, view);
      ctx.strokeStyle = fitsP1 ? '#2ee6b8' : pal.rim;
      ctx.lineWidth = Math.max(2, 4.2 * oBL.p);
      ctx.beginPath();
      ctx.moveTo(oBL.x, oBL.y); ctx.lineTo(oTL.x, oTL.y);
      ctx.lineTo(oTR.x, oTR.y); ctx.lineTo(oBR.x, oBR.y);
      ctx.stroke();
    } else if (wall.type === 'sky_arch') {
      // 天空アーチ穴（動画 step_34 の巨大白壁アーチをeven-oddパス＋3D内壁厚みで完全再現！）
      const buildWallWithArchPath = (zPlane) => {
        const pBL = this.project(L, 0, zPlane, view);
        const pBR = this.project(R, 0, zPlane, view);
        const pTR = this.project(R, H, zPlane, view);
        const pTL = this.project(L, H, zPlane, view);
        ctx.beginPath();
        // 外枠（時計回り）
        ctx.moveTo(pBL.x, pBL.y);
        ctx.lineTo(pTL.x, pTL.y);
        ctx.lineTo(pTR.x, pTR.y);
        ctx.lineTo(pBR.x, pBR.y);
        ctx.closePath();

        // アーチ穴（くり抜きサブパス）
        const aL = wall.holeX - wall.archR;
        const aR = wall.holeX + wall.archR;
        const abL = this.project(aL, wall.archBaseH, zPlane, view);
        const abR = this.project(aR, wall.archBaseH, zPlane, view);
        ctx.moveTo(abL.x, abL.y);
        ctx.lineTo(abR.x, abR.y);
        const segs = 16;
        for (let i = 0; i <= segs; i++) {
          const ang = (Math.PI * i) / segs;
          const ax = wall.holeX + Math.cos(ang) * wall.archR;
          const ah = wall.archCenterH + Math.sin(ang) * wall.archR;
          const ap = this.project(ax, ah, zPlane, view);
          ctx.lineTo(ap.x, ap.y);
        }
        ctx.closePath();
      };

      // 1) 奥側スライス（厚みシルエットのシャドウ層）
      for (let layer = 4; layer >= 1; layer--) {
        const lz = zF + (WALL_THICK_Z * layer) / 4;
        buildWallWithArchPath(lz);
        ctx.fillStyle = pal.side;
        ctx.fill('evenodd');
      }
      // 2) 手前正面
      buildWallWithArchPath(zF);
      ctx.fillStyle = pal.front;
      ctx.fill('evenodd');
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = Math.max(1.5, 3.6 * this.project(0, 0, zF, view).p);
      ctx.stroke();

      // 3) アーチの縁をフィット判定色でハイライト！
      const fitsP1 = this.evaluateFighterFitsWall(this.p1Fighter, this.lanes.p1, wall);
      ctx.strokeStyle = fitsP1 ? '#2ee6b8' : pal.rim;
      ctx.lineWidth = Math.max(2, 4.4 * this.project(0, 0, zF, view).p);
      ctx.beginPath();
      const abL = this.project(wall.holeX - wall.archR, wall.archBaseH, zF, view);
      const abR = this.project(wall.holeX + wall.archR, wall.archBaseH, zF, view);
      ctx.moveTo(abL.x, abL.y);
      ctx.lineTo(abR.x, abR.y);
      for (let i = 0; i <= 16; i++) {
        const ang = (Math.PI * i) / 16;
        const ap = this.project(
          wall.holeX + Math.cos(ang) * wall.archR,
          wall.archCenterH + Math.sin(ang) * wall.archR,
          zF,
          view
        );
        ctx.lineTo(ap.x, ap.y);
      }
      ctx.closePath();
      ctx.stroke();
    } else {
      // tilted_slot（斜め脳カベ穴！）
      const getTiltedHoleCorners = (zPlane) => {
        const hw = wall.holeW * 0.5;
        const hh = wall.holeH * 0.5;
        const c = Math.cos(wall.tiltRad);
        const s = Math.sin(wall.tiltRad);
        const local = [
          { x: -hw, h: -hh },
          { x: hw, h: -hh },
          { x: hw, h: hh },
          { x: -hw, h: hh }
        ];
        return local.map((pt) => {
          const wx = wall.holeX + pt.x * c - pt.h * s;
          const wh = Math.max(4, wall.holeCenterH + pt.x * s + pt.h * c);
          return this.project(wx, wh, zPlane, view);
        });
      };
      const buildWallWithTiltedPath = (zPlane) => {
        const pBL = this.project(L, 0, zPlane, view);
        const pBR = this.project(R, 0, zPlane, view);
        const pTR = this.project(R, H, zPlane, view);
        const pTL = this.project(L, H, zPlane, view);
        const hc = getTiltedHoleCorners(zPlane);
        ctx.beginPath();
        ctx.moveTo(pBL.x, pBL.y); ctx.lineTo(pTL.x, pTL.y);
        ctx.lineTo(pTR.x, pTR.y); ctx.lineTo(pBR.x, pBR.y);
        ctx.closePath();
        ctx.moveTo(hc[0].x, hc[0].y);
        ctx.lineTo(hc[1].x, hc[1].y);
        ctx.lineTo(hc[2].x, hc[2].y);
        ctx.lineTo(hc[3].x, hc[3].y);
        ctx.closePath();
      };

      for (let layer = 4; layer >= 1; layer--) {
        const lz = zF + (WALL_THICK_Z * layer) / 4;
        buildWallWithTiltedPath(lz);
        ctx.fillStyle = pal.side;
        ctx.fill('evenodd');
      }
      buildWallWithTiltedPath(zF);
      ctx.fillStyle = pal.front;
      ctx.fill('evenodd');
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = Math.max(1.5, 3.6 * this.project(0, 0, zF, view).p);
      ctx.stroke();

      const fitsP1 = this.evaluateFighterFitsWall(this.p1Fighter, this.lanes.p1, wall);
      const hc = getTiltedHoleCorners(zF);
      ctx.strokeStyle = fitsP1 ? '#2ee6b8' : pal.rim;
      ctx.lineWidth = Math.max(2, 4.4 * this.project(0, 0, zF, view).p);
      ctx.beginPath();
      ctx.moveTo(hc[0].x, hc[0].y);
      ctx.lineTo(hc[1].x, hc[1].y);
      ctx.lineTo(hc[2].x, hc[2].y);
      ctx.lineTo(hc[3].x, hc[3].y);
      ctx.closePath();
      ctx.stroke();
    }

    // 激突したキャラの「魚拓スタンプ」を壁正面に貼り付けたまま手前へ流す！
    for (const sp of wall.splatsOnWall || []) {
      const spPos = this.project(sp.x, sp.h, zF - 0.004, view);
      const sz = Math.max(24, (CHAR_RADIUS * 2.15 / WALL_HEIGHT) * view.wallPxH0 * spPos.p);
      ctx.save();
      ctx.globalAlpha = alpha * 0.58;
      ctx.translate(spPos.x, spPos.y);
      ctx.rotate(sp.angle);
      ctx.drawImage(sp.stamp, -sz / 2, -sz / 2, sz, sz);
      ctx.restore();
    }

    // ジャンプ必須壁のときだけ、壁上部に分かりやすい「▲ JUMP!」アイコンを表示
    if ((wall.type === 'low_bar' || wall.type === 'sky_arch') && zF > 0.04) {
      const tagH = wall.type === 'low_bar' ? wall.barH + 42 : Math.min(H - 18, wall.archCenterH + wall.archR + 22);
      const tagPos = this.project(wall.holeX, tagH, zF, view);
      const pulse = 1 + Math.sin(now * 0.014) * 0.08;
      ctx.save();
      ctx.translate(tagPos.x, tagPos.y);
      ctx.scale(pulse, pulse);
      const fs = Math.max(11, Math.round(24 * tagPos.p));
      ctx.font = `900 ${fs}px "Lilita One", "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = Math.max(3, 6 * tagPos.p);
      ctx.fillStyle = '#ffe047';
      ctx.strokeText('▲ JUMP!', 0, 0);
      ctx.fillText('▲ JUMP!', 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  // ランウェイ手前に立つ1P / CPU(2P)キャラを描画（接地影・マーカー・フィット光輪・吹き飛ばし対応！）
  drawFighterOnDeck(ctx, view, key, fighter, labelTxt, accentCol, now) {
    const ln = this.lanes[key];
    const isHurt = now < ln.hurtUntil;
    const drawX = ln.knockback ? ln.knockback.x : ln.x;
    const drawH = ln.knockback ? ln.knockback.h : (CHAR_STAND_H + ln.jumpY);
    const drawZ = ln.knockback ? ln.knockback.z : 0;
    const drawAng = ln.knockback ? ln.knockback.rot : ln.angle;

    const pos = this.project(drawX, drawH, drawZ, view);
    const footPos = this.project(drawX, 0, drawZ, view);
    const spritePx = Math.max(46, (CHAR_RADIUS * 2.1 / WALL_HEIGHT) * view.wallPxH0 * pos.p);

    // 1. 足元の接地影（ジャンプ高さに応じて縮小＆薄くなるリアル影！）
    if (!ln.knockback) {
      const jumpRatio = Math.max(0.32, 1 - ln.jumpY / 190);
      const fitsNow = this.currentWall ? this.evaluateFighterFitsWall(fighter, ln, this.currentWall) : true;
      ctx.save();
      ctx.fillStyle = 'rgba(28, 16, 59, 0.34)';
      ctx.beginPath();
      ctx.ellipse(footPos.x, footPos.y, spritePx * 0.38 * jumpRatio, spritePx * 0.11 * jumpRatio, 0, 0, Math.PI * 2);
      ctx.fill();
      // フィット状態の足元リング（緑＝通過OK / オレンジ＝調整して！）
      if (this.currentWall && this.currentWall.z > 0 && !this.readyLocked) {
        ctx.strokeStyle = fitsNow ? '#1fd173' : '#ff6b35';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.ellipse(footPos.x, footPos.y, spritePx * 0.44 * jumpRatio, spritePx * 0.14 * jumpRatio, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. 実写ポーズキャラ本体
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (isHurt && !ln.knockback) ctx.scale(0.76, 1.24);
    ctx.rotate(drawAng);
    const hasHurt = Boolean(fighter.hurtDataUrl || fighter.hurtImg);
    const src = getFighterDrawable(fighter, isHurt && hasHurt);
    if (src) {
      ctx.drawImage(src, -spritePx / 2, -spritePx / 2, spritePx, spritePx);
    }
    ctx.restore();

    // 3. 頭上プレイヤー識別三角形＆ミニタグ（他キャラと重なっても一目瞭然！）
    if (!ln.knockback) {
      const headY = pos.y - spritePx * 0.56;
      ctx.save();
      ctx.fillStyle = accentCol;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(pos.x, headY + 9);
      ctx.lineTo(pos.x - 8, headY - 3);
      ctx.lineTo(pos.x + 8, headY - 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = `900 ${view.isCompact ? 10.5 : 12}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.2;
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(labelTxt, pos.x, headY - 5);
      ctx.fillText(labelTxt, pos.x, headY - 5);
      ctx.restore();
    }

    // 4. セリフ＆スタンプ吹き出し（1Pと2Pが隣り合っても絶対に被らないようX方向＆Y段差を自動分離！）
    const otherLn = this.lanes[key === 'p1' ? 'p2' : 'p1'];
    const otherPos = otherLn ? this.project(otherLn.knockback ? otherLn.knockback.x : otherLn.x, CHAR_STAND_H + (otherLn.jumpY || 0), 0, view) : null;
    const isNearOther = Boolean(otherPos && Math.abs(pos.x - otherPos.x) < 190);
    const sepDir = isNearOther ? (pos.x <= otherPos.x ? -1 : 1) : 0;

    if (ln.balloon && now - ln.balloon.born < 1050) {
      ctx.save();
      ctx.font = '800 12.5px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(185, Math.max(92, ctx.measureText(ln.balloon.text).width + 22));
      const baseShiftX = isNearOther ? sepDir * (tw * 0.42) : 0;
      const bx = Math.max(tw / 2 + 8, Math.min(view.cssW - tw / 2 - 8, pos.x + baseShiftX));
      const tierY = (isNearOther && key === 'p2') ? 36 : 0;
      const by = Math.max(view.hudSafeBottomPx + 24 + tierY, pos.y - spritePx * 0.85 - tierY);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = ln.balloon.col;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(bx - tw / 2, by - 16, tw, 30, 15);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ln.balloon.text, bx, by - 1, tw - 14);
      ctx.restore();
    }

    if (ln.emote && now - ln.emote.born < ln.emote.dur) {
      const ep = (now - ln.emote.born) / ln.emote.dur;
      const eAlpha = ep > 0.76 ? Math.max(0, (1 - ep) / 0.24) : 1;
      ctx.save();
      ctx.globalAlpha = eAlpha;
      ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
      const tw = Math.min(180, Math.max(78, ctx.measureText(ln.emote.text).width + 24));
      const baseShiftX = isNearOther ? sepDir * (tw * 0.44) : 0;
      const ex = Math.max(tw / 2 + 8, Math.min(view.cssW - tw / 2 - 8, pos.x + baseShiftX));
      const tierY = (isNearOther && key === 'p2') ? 40 : 0;
      const ey = Math.max(view.hudSafeBottomPx + 36 + tierY, pos.y - spritePx * 0.92 - tierY - Math.min(14, ep * 20));
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = accentCol;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.roundRect(ex - tw / 2, ey - 17, tw, 34, 17);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ln.emote.text, ex, ey, tw - 14);
      ctx.restore();
    }
  }

  drawArcadeHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudCardH } = view;
    const appSt = getAppSettings();
    const cardW = isCompact
      ? Math.min(142, Math.floor((cssW - 102) / 2))
      : Math.min(256, Math.floor((cssW - 350) / 2));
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

      const avSz = isCompact ? 34 : 42;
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
      ctx.strokeText(nameStr, nx, hudTopY + (isCompact ? 16 : 19), textW);
      ctx.fillText(nameStr, nx, hudTopY + (isCompact ? 16 : 19), textW);

      const hr = isCompact ? Math.min(4.8, Math.max(3.6, textW / 18)) : 6.8;
      const hGap = isCompact ? hr * 2.35 : 16.5;
      const hy = hudTopY + (isCompact ? 33 : 37);
      for (let i = 0; i < 3; i++) {
        const hx = isP1 ? textX + hr + i * hGap : textX + textW - hr - (2 - i) * hGap;
        this.drawHeart(ctx, hx, hy, hr, i < ln.hearts);
      }

      let popSc = 1.0;
      if (ln.passPopAt > 0 && !appSt.reduceFlash) {
        const age = (now - ln.passPopAt) / 340;
        if (age >= 0 && age < 1) popSc = 1 + (1 - EASINGS.easeOutElastic(age)) * (isCompact ? 0.22 : 0.36);
      }
      const scoreX = isP1 ? textX + textW : textX;
      const scoreY = isCompact ? (hudTopY + hudCardH - 6) : (hudTopY + hudCardH - 11);
      ctx.save();
      ctx.translate(scoreX, scoreY);
      ctx.scale(popSc, popSc);
      ctx.font = `900 ${isCompact ? 14 : 22}px "Lilita One", sans-serif`;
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

    // 1. カメラシェイク適用
    ctx.save();
    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(view.cssW / 2 + camSample.x, view.cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-view.cssW / 2, -view.cssH / 2);
    }
    this._shakeLegacy = 0;

    // 2. 3D木製ランウェイ＋赤ピット＋シアン光柵
    this.draw3DRunwayStage(ctx, view, now);

    // 3. 奥行ソート（Zバッファ）：壁が奥（z > 0）なら「壁 → プレイヤー」、壁が手前へ抜けたら「プレイヤー → 壁」！
    const w = this.currentWall;
    const wallBehindPlayers = Boolean(w && w.z > 0.015);
    if (wallBehindPlayers) {
      this.draw3DWall(ctx, view, w, now);
    }

    // 両プレイヤーを描画（ノックバック中のキャラは少し手前/後ろに飛ぶ）
    this.drawFighterOnDeck(ctx, view, 'p2', this.p2Fighter, this.p2Name, '#ff2d78', now);
    this.drawFighterOnDeck(ctx, view, 'p1', this.p1Fighter, this.p1Name, '#00b4ff', now);

    if (w && !wallBehindPlayers) {
      this.draw3DWall(ctx, view, w, now);
    }

    // 4. 3Dパーティクル
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    for (const pt of this.particles) {
      const p = (now - pt.born) / pt.dur;
      pt.worldX += pt.vx;
      pt.worldH += pt.vh;
      pt.vh -= 0.28;
      pt.worldZ += pt.vz;
      const sp = this.project(pt.worldX, Math.max(-60, pt.worldH), pt.worldZ, view);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, Math.max(1.5, pt.r * sp.p), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // 5. 上部コミックHUD ＆ 1単語キャッチフラッシュ
    this.drawArcadeHUD(ctx, view, now);

    if (this.verbFlash) {
      const el = now - this.verbFlash.born;
      if (el < this.verbFlash.dur) {
        const p = el / this.verbFlash.dur;
        const sc = p < 0.22 ? 0.4 + EASINGS.easeOutBack(p / 0.22) * 0.64 : (p > 0.78 ? 1 + (p - 0.78) * 0.9 : 1.0);
        const alpha = p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
        const cy = view.hudSafeBottomPx + (view.cssH - view.hudSafeBottomPx) * 0.44;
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
