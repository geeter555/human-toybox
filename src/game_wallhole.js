import { playSE, playComboChime, playComicFoley, setBgmIntensity, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, getFighterInkStamp, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { extractSmoothHumanColliders } from './tower_physics.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';
import { PixiStageHost } from './pixi_stage.js';
import { WALLHOLE_PIXI_VFX_ASSETS, syncWallHolePixiCamera, renderWallHolePixiVfx } from './pixi_wallhole_vfx.js';

const WALLHOLE_STAGE_ASSETS = {
  bg_water: '/assets/stage/wallhole/bg_wallhole_water.jpg',
  hud_emblem: '/assets/ui/hud_round_emblem_3d.png',
  shark_fin: '/assets/stage/wallhole/shark_fin_3d.png'
};
const _wallholeAssetCache = new Map();
let _wallholeAssetsBooted = false;

function ensureWallHoleAssetsLoaded() {
  if (_wallholeAssetsBooted) return;
  _wallholeAssetsBooted = true;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const [k, url] of Object.entries(WALLHOLE_STAGE_ASSETS)) {
    const im = new Image();
    im.decoding = 'async';
    im.src = url;
    _wallholeAssetCache.set(k, im);
  }
}

function getWallHoleAsset(key) {
  const im = _wallholeAssetCache.get(key);
  if (im && im.complete && im.naturalWidth > 0) return im;
  return null;
}

function normalizeAngleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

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
// 低空バー回避専用のキレのある低めジャンプ（到達高度 約86px：barH=55..66を爽快に飛び越える）
const JUMP_INIT_VY = 11.6;
const JUMP_GRAVITY = 0.82;
const ROTATE_STEP_RAD = Math.PI / 6; // 30°刻み（全シルエット・斜め壁・回転ボタンで厳密統一）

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
    this.cpuDifficulty = (opts.cpuDifficulty === 'weak' || opts.cpuDifficulty === 'strong') ? opts.cpuDifficulty : 'normal';
    this.rng = mulberry32(Number(opts.matchSeed) || 202604);

    this.totalWalls = 0; // v13.1: 無限耐久ルール（0 = 無限／3回ミスで即決着）
    this.speedMode = opts.wallholeSpeed === 'fast' ? 'fast' : 'normal';
    this.speedMult = this.speedMode === 'fast' ? 1.28 : 1.0;

    this.readyLocked = true;
    this.finished = false;
    this.verbFlash = null;
    this.suddenDeathSeq = null;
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
    this.passFx = [];
    this.crashFx = [];
    this.splashFx = [];
    this.speedLines = [];
    this.dragging = false;
    this.finishTimer = null;
    this.lastView = null;
    this.lastFrameAt = performance.now();
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();
    this._silhouetteWallCache = new Map();

    ensureWallHoleAssetsLoaded();
    this.pixiHost = null;
    if (typeof window !== 'undefined' && typeof document !== 'undefined' && this.canvas?.parentElement) {
      try {
        this.pixiHost = new PixiStageHost(this.canvas, {
          gameId: 'wallhole',
          maxDpr: 2,
          vfxAssets: WALLHOLE_PIXI_VFX_ASSETS
        });
        this.pixiHost.init().catch(() => {});
      } catch (_) {
        this.pixiHost = null;
      }
    }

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

    if (wall.type === 'low_bar' || wall.type === 'double_hurdle' || wall.type === 'shark_fin') {
      // 低空ジャンプバー・2連ハードル・サメの背ビレハザード：barH より上なら全面通過OK！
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

    if (wall.type === 'photo_silhouette') {
      // 実写シルエット脳カベ：シルエット穴の楕円包含＋本体 evaluateFighterFitsWall 側で角度＆位置も総合評価
      const dx = px - wall.holeX;
      const dh = ph - wall.holeCenterH;
      const c = Math.cos(-wall.tiltRad);
      const s = Math.sin(-wall.tiltRad);
      const rx = dx * c - dh * s;
      const rh = dx * s + dh * c;
      return Math.abs(rx) <= (wall.holeW * 0.52) + pad && Math.abs(rh) <= (wall.holeH * 0.52) + pad;
    }

    return true;
  }

  evaluateFighterFitsWall(fighter, lane, wall) {
    if (!wall || !lane) return true;
    const ch = CHAR_STAND_H + (lane.jumpY || 0);
    if (wall.type === 'photo_silhouette') {
      // 実写シルエット壁：位置（X・高さ）とポーズ角度（±24°の納得ある許容幅）が一致すれば気持ちよくフィット通過！
      const dx = Math.abs((lane.x || 0) - wall.holeX);
      const dh = Math.abs(ch - wall.holeCenterH);
      const angDiff = Math.abs(normalizeAngleDiff(lane.angle || 0, wall.tiltRad || 0));
      const tolX = wall.fitToleranceX || 44;
      const tolH = wall.fitToleranceH || 44;
      const tolAng = wall.fitToleranceAng || 0.44;
      return dx <= tolX && dh <= tolH && angDiff <= tolAng;
    }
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
    this._silhouetteWallCache?.clear();
    const slim1 = this.findSlimmestAngle(this.p1Fighter);
    const slim2 = this.findSlimmestAngle(this.p2Fighter);
    const reqW = Math.max(74, Math.max(slim1.minWidth, slim2.minWidth));

    // v13.2 無限耐久：地上系カベ＋低空バー＋「2連ハードル」リズム跳び＋「おもちゃのサメの背ビレ」ハザードを展開！
    // 1枚目＝分かりやすい縦スリット/低空バー、2枚目＝必ず目玉の「実写シルエット壁」！
    let type;
    if (this.wallIndex === 1) {
      type = this.rng() < 0.5 ? 'tall_slot' : 'low_bar';
    } else if (this.wallIndex === 2) {
      type = 'photo_silhouette';
    } else {
      const seqPool = [
        'photo_silhouette', 'photo_silhouette',
        'low_bar', 'double_hurdle', 'shark_fin',
        'tall_slot', 'corner_gap', 'tilted_slot'
      ];
      type = seqPool[Math.floor(this.rng() * seqPool.length)];
    }
    const palIndex = (this.wallIndex - 1) % WALL_PALETTES.length;
    const pal = WALL_PALETTES[palIndex];

    // 無限耐久向けスピードカーブ（徐々に加速し、上限0.0112で爽快な限界スピードを維持）
    const baseSpeedZ = Math.min(0.0112, 0.0052 + (this.wallIndex - 1) * 0.00038) * this.speedMult;
    const tighten = Math.min(20, (this.wallIndex - 1) * 2.2);

    const wall = {
      num: this.wallIndex,
      type,
      z: 1.0,
      speedZ: baseSpeedZ,
      palette: pal,
      resolved: false,
      resolved2: false,
      hurdleGapZ: 0,
      sharkMode: 'sweep',
      sharkDir: 1,
      splatsOnWall: [],
      // 穴パラメータ（タイプ別）
      holeX: 0,
      holeW: 132,
      holeTop: 215,
      barH: 58,
      archBaseH: 48,
      archCenterH: 108,
      archR: 84,
      holeCenterH: 96,
      holeH: 184,
      tiltRad: 0,
      silhouetteFighter: null,
      fitToleranceX: 44,
      fitToleranceH: 44,
      fitToleranceAng: 0.44,
      // CPU目標
      cpuTargetX: 0,
      cpuTargetAng: 0,
      cpuNeedsJump: false,
      cpuJumpZ: 0.16,
      cpuJumped: false,
      cpuJumped2: false,
      hintText: ''
    };

    if (type === 'photo_silhouette') {
      // 目玉ギミック：実写ポーズそのものをくり抜いた「実写シルエット脳カベ」（地上固定・30°刻み厳密一致！）
      const snapAngles = [-Math.PI / 3, -Math.PI / 6, 0, Math.PI / 6, Math.PI / 3];
      wall.silhouetteFighter = (this.isLocal2P && this.wallIndex % 2 === 1) ? this.p2Fighter : this.p1Fighter;
      wall.tiltRad = snapAngles[Math.floor(this.rng() * snapAngles.length)];
      wall.holeX = Math.round((this.rng() - 0.5) * 190);
      wall.holeCenterH = CHAR_STAND_H + 4; // 常に地上配置（ジャンプ必須シルエットなし！）
      wall.holeW = Math.max(108, Math.round(reqW + 34));
      wall.holeH = 136;
      wall.fitToleranceX = Math.max(38, 48 - tighten * 0.45);
      wall.fitToleranceH = 44;
      wall.fitToleranceAng = 0.44;
      wall.hintText = '実写ポーズ壁！左右ドラッグ＆30°回転でフィット！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 16;
      wall.cpuTargetAng = wall.tiltRad + (this.rng() - 0.5) * 0.16;
      wall.cpuNeedsJump = false;
      wall.cpuJumpZ = 0.16;
    } else if (type === 'tall_slot') {
      wall.holeW = Math.max(106, Math.min(156, Math.round(reqW + 46 - tighten)));
      wall.holeX = Math.round((this.rng() - 0.5) * 250);
      wall.holeTop = 222;
      wall.hintText = '左右ドラッグでスリットを通れ！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.18;
    } else if (type === 'low_bar') {
      // 低めジャンプ（到達高度約86px）で気持ちよく飛び越えられるバー高さ（55〜66px）
      wall.barH = Math.round(54 + Math.min(12, this.wallIndex * 1.4));
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = 'タイミングよくジャンプでバーを飛び越えろ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 160);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.06;
    } else if (type === 'double_hurdle') {
      // v13.2 「2連ハードル」リズム跳び（1本目を着地してトン・トン！と2本目を飛び越える爽快2連バー！）
      wall.barH = Math.round(52 + Math.min(10, this.wallIndex * 1.1));
      wall.hurdleGapZ = Math.max(0.38, Math.min(0.58, baseSpeedZ * 50));
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = '2連ハードル！トン・トンとリズムよく2回ジャンプ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 140);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.05;
    } else if (type === 'shark_fin') {
      // v13.2 「おもちゃのサメの背ビレ」ハザード（床スレスレを横切る／手前へ滑ってくる3Dサメ背ビレをジャンプ回避！）
      wall.barH = Math.round(52 + Math.min(10, this.wallIndex * 1.0));
      wall.sharkMode = this.rng() < 0.55 ? 'sweep' : 'rush';
      wall.sharkDir = this.rng() < 0.5 ? 1 : -1;
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = wall.sharkMode === 'sweep'
        ? 'おもちゃのサメが床を横切る！タイミングよくジャンプ回避！'
        : 'おもちゃのサメ軍団が迫る！足元をジャンプで飛び越えろ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 150);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.06;
    } else if (type === 'corner_gap') {
      const side = this.rng() > 0.5 ? 1 : -1;
      wall.holeW = Math.max(114, Math.min(158, Math.round(reqW + 48 - tighten)));
      wall.holeX = side * Math.round(RUNWAY_HALF_W - wall.holeW * 0.5 - 12);
      wall.holeTop = 148;
      wall.hintText = side < 0 ? '左端の穴へ急いで駆け込め！' : '右端の穴へ急いで駆け込め！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.2;
    } else {
      // tilted_slot（モジモジくん斜め脳カベ：こちらも30°刻み(-60°, -30°, +30°, +60°)で統一！）
      const tiltedSnapAngles = [-Math.PI / 3, -Math.PI / 6, Math.PI / 6, Math.PI / 3];
      wall.tiltRad = tiltedSnapAngles[Math.floor(this.rng() * tiltedSnapAngles.length)];
      wall.holeW = Math.max(108, Math.min(148, Math.round(reqW + 44 - tighten)));
      wall.holeH = 194;
      wall.holeX = Math.round((this.rng() - 0.5) * 190);
      wall.holeCenterH = 96;
      wall.hintText = '30°回転で斜めの脳カベにフィット！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 24;
      wall.cpuTargetAng = wall.tiltRad + (this.rng() - 0.5) * 0.22;
    }

    // CPU難易度（weak/normal/strong）に応じたミス率カーブ＆移動追従精度！
    const cpuProf = this.getCpuDifficultyProfile();
    const cpuMissChance = Math.min(cpuProf.maxMiss, cpuProf.baseMiss + Math.max(0, this.wallIndex - 2) * cpuProf.rampMiss);
    if (this.rng() < cpuMissChance) {
      if (wall.cpuNeedsJump) {
        wall.cpuJumpZ = 0.03; // ジャンプ遅れで激突
      } else {
        wall.cpuTargetX += (this.rng() > 0.5 ? 1 : -1) * 82;
      }
    }

    this.currentWall = wall;
    this.syncDynamicBgm();
  }

  getCpuDifficultyProfile() {
    if (this.cpuDifficulty === 'weak') {
      return { baseMiss: 0.34, rampMiss: 0.042, maxMiss: 0.62, moveLerp: 0.048, angLerp: 0.060 };
    }
    if (this.cpuDifficulty === 'strong') {
      return { baseMiss: 0.05, rampMiss: 0.015, maxMiss: 0.20, moveLerp: 0.115, angLerp: 0.145 };
    }
    return { baseMiss: 0.16, rampMiss: 0.028, maxMiss: 0.42, moveLerp: 0.068, angLerp: 0.085 };
  }

  syncDynamicBgm() {
    if (this.finished) {
      setBgmIntensity('normal');
      return;
    }
    const lowHeart = this.lanes.p1.hearts <= 1 || this.lanes.p2.hearts <= 1;
    const highWave = this.wallIndex >= 8;
    if (lowHeart && highWave) setBgmIntensity('climax');
    else if (lowHeart || highWave) setBgmIntensity('tension');
    else setBgmIntensity('normal');
  }

  // 操作API（左右ドラッグ／キーボード移動 ＋ 双方向30°スナップ回転 ＋ 低空ジャンプ）
  moveLeft(key = this.myKey) { this.adjustLane(key, -24, 0); }
  moveRight(key = this.myKey) { this.adjustLane(key, 24, 0); }
  rotateByStep(dir, key = this.myKey) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln || ln.knockback) return;
    const step = ROTATE_STEP_RAD; // 30°刻み厳密スナップ
    let nextAng = Math.round((ln.angle + dir * step) / step) * step;
    while (nextAng > Math.PI) nextAng -= Math.PI * 2;
    while (nextAng <= -Math.PI) nextAng += Math.PI * 2;
    ln.angle = nextAng;
    playSE('cursor', 0.46);
    this.sendOnlinePose(key, true);
  }
  rotateLeft(key = this.myKey) { this.rotateByStep(-1, key); }
  rotateRight(key = this.myKey) { this.rotateByStep(1, key); }
  rotateSnap(key = this.myKey) { this.rotateRight(key); }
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

  evaluateWallPass(key, fighter, now, opts = {}) {
    const ln = this.lanes[key];
    const w = this.currentWall;
    // 2連ハードル2本目：1本目でプールへ吹っ飛び中（knockback中）なら2重ハート減少させない公正ガード！
    if (opts.isSecondHurdle && ln.knockback) return;
    const cleanFit = this.evaluateFighterFitsWall(fighter, ln, w);
    const q = sanitizeFighterQuips(fighter.quips, key === 'p1' ? 0 : 1);

    if (cleanFit) {
      if (!opts.isFirstOfDouble) {
        ln.passed++;
      }
      ln.passPopAt = now;
      playSE('confirm_big', 0.88);
      playComboChime(ln.passed + (opts.isFirstOfDouble ? 1 : 0), 0.45);
      this.passFx.push({ worldX: ln.x, worldH: CHAR_STAND_H + ln.jumpY, born: now, dur: 480 });
      this.spawnWorldBurst(ln.x, CHAR_STAND_H + ln.jumpY, '#2ee6b8', 16);
      const passLabel = opts.isFirstOfDouble ? '1本目OK!' : (opts.isSecondHurdle ? '2連クリア!!' : `クリア!「${q.attack}」`);
      ln.balloon = { text: passLabel, col: '#1fd173', born: now };
      this.commandLog.record('WALL_PASS', key, { wall: w.num, type: w.type, step: opts.isSecondHurdle ? 2 : 1 });
    } else {
      ln.hearts = Math.max(0, ln.hearts - 1);
      ln.hurtUntil = now + 980;
      // 壁・サメに吹き飛ばされ、木製デッキから下のきらめく水プールへ豪快にドボン！
      const pushSide = ln.x >= 0 ? 1 : -1;
      ln.knockback = {
        x: ln.x,
        h: CHAR_STAND_H + ln.jumpY,
        z: 0,
        vx: pushSide * (5.6 + Math.random() * 3.4),
        vh: 7.4,
        vz: -0.022,
        rot: ln.angle,
        vrot: pushSide * 0.24,
        splashed: false,
        born: now,
        dur: 820
      };
      this.camShake?.add(0.68, 0, 1, 13);
      playSE('wall_break', 0.96);
      this.crashFx.push({ worldX: ln.x, worldH: CHAR_STAND_H + ln.jumpY, born: now, dur: 420 });
      this.spawnWorldBurst(ln.x, CHAR_STAND_H + ln.jumpY, w.type === 'shark_fin' ? '#38c9ff' : (w.palette?.front || '#ff47a3'), 20);
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.15, Math.min(0.85, 0.5 + (ln.x / RUNWAY_HALF_W) * 0.36)),
        normY: 0.68,
        strength: 0.85,
        chroma: 0.92,
        rainbow: 0.55,
        durationMs: 360
      });
      if (w.type !== 'shark_fin') {
        const stamp = getFighterInkStamp(fighter);
        if (stamp) {
          w.splatsOnWall.push({
            stamp,
            x: ln.x,
            h: CHAR_STAND_H + ln.jumpY,
            angle: ln.angle
          });
        }
      }
      ln.balloon = { text: w.type === 'shark_fin' ? `ガブッ!「${q.hit}」` : `ドボン!「${q.hit}」`, col: '#0096e6', born: now };
      this.callbacks.onHighlight?.('clash', w.type === 'shark_fin' ? '② サメの背ビレに直撃!! プールへドボン!!' : '② 3Dカベに顔面激突!! プールへドボン!!', 190);
      this.commandLog.record('WALL_CRASH', key, { wall: w.num, hearts: ln.hearts });
    }
    this.syncDynamicBgm();
  }

  // v13.2 サドンデス延長戦シーケンス（同時3ミス ⇒ サドンデス演出 ⇒ 仕切り直し READY... GO! 完全直列化！）
  startSuddenDeathExtension(now = performance.now()) {
    if (this.finished || this.suddenDeathSeq) return;
    this.readyLocked = true;
    this.dragging = false;
    this.activeDrags?.clear();
    if (this.finishTimer) {
      this.timers.clearTimeout(this.finishTimer);
      this.finishTimer = null;
    }
    this.suddenDeathSeq = {
      startAt: now,
      bannerEnd: 1500,
      readyStart: 1750,
      readyEnd: 2550,
      goStart: 2700,
      dur: 3350,
      revived: false,
      readySfx: false,
      goTriggered: false
    };
    this.camShake?.add(0.8, 0, 1, 14);
    playSE('confirm_big', 0.98);
    this.callbacks.onTurn?.('同時ミス!! サドンデス延長戦（♡1）仕切り直し!!');
    this.commandLog.record('SUDDEN_DEATH_EXT', 'both', { wall: this.wallIndex });
  }

  updateSuddenDeathExtension(now) {
    const seq = this.suddenDeathSeq;
    if (!seq) return;
    const el = now - seq.startAt;
    // Phase 1中盤（0.45s）で両者♡1復活＆ランウェイ中央整列＆旧壁クリア
    if (!seq.revived && el >= 450) {
      seq.revived = true;
      this.currentWall = null;
      this.lanes.p1.hearts = 1;
      this.lanes.p2.hearts = 1;
      this.lanes.p1.x = -72; this.lanes.p1.y = -72; this.lanes.p1.angle = 0; this.lanes.p1.jumpY = 0; this.lanes.p1.jumpVy = 0; this.lanes.p1.knockback = null;
      this.lanes.p2.x = 72;  this.lanes.p2.y = 72;  this.lanes.p2.angle = 0; this.lanes.p2.jumpY = 0; this.lanes.p2.jumpVy = 0; this.lanes.p2.knockback = null;
      this.syncDynamicBgm();
    }
    // Phase 3: 仕切り直し READY...
    if (!seq.readySfx && el >= seq.readyStart) {
      seq.readySfx = true;
      playSE('cursor', 0.88);
    }
    // Phase 5: GO!! で操作解禁＆次の延長カベ出現！
    if (!seq.goTriggered && el >= seq.goStart) {
      seq.goTriggered = true;
      this.readyLocked = false;
      playSE('confirm_big', 1.0);
      this.spawnNextWall();
      this.callbacks.onTurn?.('サドンデス再開!! ラスト♡1、絶対にミスするな！');
    }
    if (el >= seq.dur) {
      this.suddenDeathSeq = null;
    }
  }

  finishMatch() {
    if (this.finished) return;
    this.finished = true;
    setBgmIntensity('normal');
    this.phaseMachine.transition(MATCH_PHASES.FINISH_ANIM);
    const l1 = this.lanes.p1;
    const l2 = this.lanes.p2;
    // 無限耐久（3回ミスで負け）：残りハートが多い方が勝ち！同数なら突破数で決着！
    const p1Won = l1.hearts !== l2.hearts ? (l1.hearts > l2.hearts) : (l1.passed >= l2.passed);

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
    if (this.suddenDeathSeq?.startAt) this.suddenDeathSeq.startAt += delta;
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
    for (const arr of [this.passFx, this.crashFx, this.splashFx]) {
      if (!Array.isArray(arr)) continue;
      for (const fx of arr) {
        if (fx && typeof fx.born === 'number') fx.born += delta;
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

      if (this.suddenDeathSeq && !this.finished) {
        this.updateSuddenDeathExtension(now);
      }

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
            // 水面高さまで落ちたら大型ウォータースプラッシュを発火！（プールの見える水面高さへ安全クランプ）
            if (!kb.splashed && kb.h <= -12) {
              kb.splashed = true;
              const vNow = this.lastView || this.computeViewLayout();
              const sp = this.project(kb.x, -12, Math.max(-0.12, kb.z), vNow);
              const splashX = Math.max(48, Math.min(vNow.cssW - 48, sp.x));
              const splashY = Math.min(vNow.cssH - 64, Math.max(vNow.vpY + 90, sp.y));
              this.splashFx.push({ screenX: splashX, screenY: splashY, born: now, dur: 760 });
              playComicFoley('mochi_squelch', 0.74);
              this.spawnWorldBurst(kb.x, 8, '#b8f3ff', 18);
            }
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

          // CPU AI（ランウェイ上で実際に左右移動・回転・ジャンプして見せる！難易度別スピード）
          if (!this.isOnline && !this.isLocal2P && !this.lanes.p2.knockback) {
            const l2 = this.lanes.p2;
            const cpuProf = this.getCpuDifficultyProfile();
            const dx = w.cpuTargetX - l2.x;
            l2.x += dx * Math.min(0.24, cpuProf.moveLerp * dtScale);
            l2.x = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, l2.x));
            l2.y = l2.x;
            l2.angle += (w.cpuTargetAng - l2.angle) * Math.min(0.28, cpuProf.angLerp * dtScale);
            if (w.cpuNeedsJump && !w.cpuJumped && w.z <= w.cpuJumpZ && l2.jumpY <= 2) {
              w.cpuJumped = true;
              this.jump('p2');
            }
            if (w.type === 'double_hurdle' && w.resolved && !w.cpuJumped2 && (w.z + w.hurdleGapZ) <= w.cpuJumpZ && l2.jumpY <= 2) {
              w.cpuJumped2 = true;
              this.jump('p2');
            }
          }

          const checkHeartOutcome = () => {
            const p1Dead = this.lanes.p1.hearts <= 0;
            const p2Dead = this.lanes.p2.hearts <= 0;
            if (p1Dead && p2Dead) {
              // 同時3ミス → サドンデス延長演出 ⇒ 仕切り直し READY... GO!
              this.startSuddenDeathExtension(now);
            } else if (p1Dead || p2Dead) {
              if (!this.finishTimer) {
                this.finishTimer = this.timers.setTimeout(() => {
                  if (this.running) this.finishMatch();
                }, 760);
              }
            }
          };

          // 壁（または2連ハードル1本目）がプレイヤー面（z = 0）へ到達した瞬間に判定！
          if (!w.resolved && w.z <= 0.015) {
            w.resolved = true;
            const isFirstDbl = w.type === 'double_hurdle';
            this.evaluateWallPass('p1', this.p1Fighter, now, { isFirstOfDouble: isFirstDbl });
            this.evaluateWallPass('p2', this.p2Fighter, now, { isFirstOfDouble: isFirstDbl });
            checkHeartOutcome();
          }

          // 2連ハードル2本目がプレイヤー面（z2 = 0）へ到達した瞬間に判定！
          if (w.type === 'double_hurdle' && !w.resolved2 && !this.suddenDeathSeq && (w.z + w.hurdleGapZ) <= 0.015) {
            w.resolved2 = true;
            this.evaluateWallPass('p1', this.p1Fighter, now, { isSecondHurdle: true });
            this.evaluateWallPass('p2', this.p2Fighter, now, { isSecondHurdle: true });
            checkHeartOutcome();
          }

          // カメラを勢いよく通り過ぎたら次の壁へ！（無限耐久：どちらかが3回ミスするまで終わらない！）
          const tailZ = w.type === 'double_hurdle' ? (w.z + w.hurdleGapZ) : w.z;
          if (tailZ < -0.32 && !this.finished && !this.suddenDeathSeq) {
            if (this.lanes.p1.hearts <= 0 || this.lanes.p2.hearts <= 0) {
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
    const p1Won = l1.hearts !== l2.hearts ? (l1.hearts > l2.hearts) : (l1.passed >= l2.passed);
    const winnerName = p1Won ? this.p1Name : this.p2Name;
    const winnerHearts = p1Won ? l1.hearts : l2.hearts;
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: l1.passed,
      p2Wins: l2.passed,
      p1Won,
      targetWins: Math.max(1, l1.passed, l2.passed),
      turnMode: 'turn',
      funnyAward: `3D脳カベ耐久王：${winnerName}（突破 ${Math.max(l1.passed, l2.passed)}枚 / 残♡${winnerHearts}）`,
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
    let toolsReserveRight = isCompact ? 82 : 112;
    let toolsBottomY = 0;
    if (typeof document !== 'undefined') {
      const stageBox = this.canvas?.parentElement;
      const tools = stageBox?.querySelector?.('.battle-float-tools');
      if (tools && typeof tools.getBoundingClientRect === 'function') {
        const tr = tools.getBoundingClientRect();
        if (tr.width > 0 && tr.height > 0) {
          toolsReserveRight = Math.max(toolsReserveRight, Math.ceil((rect.right || cssW) - tr.left + 8));
          toolsBottomY = Math.max(0, Math.ceil(tr.bottom - (rect.top || 0)));
        }
      }
    }

    const hudTopY = isCompact ? Math.max(46, toolsBottomY + 4) : 10;
    const hudCardH = isCompact ? 58 : 68;
    const hudSafeBottomPx = hudTopY + hudCardH + (isCompact ? 6 : 8);

    const playH = Math.max(180, cssH - hudSafeBottomPx);
    const vpX = cssW * 0.5;
    const vpY = hudSafeBottomPx + playH * 0.25;
    const deckY0 = hudSafeBottomPx + playH * 0.88;
    const deckHalfPx0 = Math.min(cssW * 0.43, playH * 0.56);
    const wallPxH0 = (deckY0 - vpY) * 1.06;

    const view = {
      cssW, cssH, dpr, isCompact, toolsReserveRight,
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
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.78);
    ctx.bezierCurveTo(-r * 1.28, -r * 0.14, -r * 0.88, -r * 1.06, 0, -r * 0.34);
    ctx.bezierCurveTo(r * 0.88, -r * 1.06, r * 1.28, -r * 0.14, 0, r * 0.78);
    ctx.closePath();
    if (filled) {
      const hg = ctx.createLinearGradient(0, -r * 0.9, 0, r * 0.8);
      hg.addColorStop(0, '#ff6b8b');
      hg.addColorStop(0.55, '#ff244e');
      hg.addColorStop(1, '#c70a32');
      ctx.fillStyle = hg;
    } else {
      ctx.fillStyle = 'rgba(20, 11, 46, 0.48)';
    }
    ctx.fill();
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 1.9;
    ctx.stroke();
    if (filled) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.36, -r * 0.32, r * 0.24, r * 0.14, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 昼の爽やか3Dウォータープール特設スタジオ＋木製トイランウェイを描画！
  draw3DRunwayStage(ctx, view, now) {
    const { cssW, cssH, vpX, vpY } = view;
    const bgImg = getWallHoleAsset('bg_water');

    if (bgImg) {
      // 3Dウォータープール背景（水平線 y=52% を vpY+14 へ厳密同期し、PC横・スマホ縦とも歪みゼロで全面カバー！）
      const horizonY = vpY + 14;
      const srcH = bgImg.naturalHeight || 720;
      const srcW = bgImg.naturalWidth || 1280;
      const needTopScale = horizonY / (srcH * 0.52);
      const needBotScale = (cssH - horizonY) / (srcH * 0.48);
      const needWScale = cssW / srcW;
      const scale = Math.max(needTopScale, needBotScale, needWScale);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const drawX = (cssW - drawW) * 0.5;
      const drawY = horizonY - drawH * 0.52;
      ctx.drawImage(bgImg, drawX, drawY, drawW, drawH);

      // きらめく水面のさざなみハイライト（生き生きしたプールの動き）
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
      ctx.lineWidth = 2.0;
      const drift = (now * 0.018) % 80;
      for (let i = 1; i <= 5; i++) {
        const t = i / 5;
        const gy = horizonY + 18 + (cssH - horizonY - 22) * (t * t);
        const segW = 36 + t * 54;
        const ox = ((i * 173 + drift * (0.6 + t)) % (cssW + 140)) - 70;
        ctx.beginPath();
        ctx.moveTo(ox, gy);
        ctx.lineTo(ox + segW, gy);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // フォールバック（Nodeテスト・画像読込中）：明るい昼空＋きらめくターコイズプール
      const sky = ctx.createLinearGradient(0, 0, 0, vpY + 80);
      sky.addColorStop(0, '#5ec6ff');
      sky.addColorStop(0.65, '#b8e8ff');
      sky.addColorStop(1, '#eaf8ff');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, cssW, cssH);

      const poolGrad = ctx.createLinearGradient(0, vpY + 12, 0, cssH);
      poolGrad.addColorStop(0, '#5ad8f8');
      poolGrad.addColorStop(0.45, '#19b6eb');
      poolGrad.addColorStop(1, '#0082cc');
      ctx.fillStyle = poolGrad;
      ctx.fillRect(0, vpY + 14, cssW, cssH - (vpY + 14));
    }

    // 3. 木製デッキの厚み側面＆水面へ落ちるソフトな水影（浮遊プラットフォーム感！）
    const farL = this.project(-RUNWAY_HALF_W, 0, 1.05, view);
    const farR = this.project(RUNWAY_HALF_W, 0, 1.05, view);
    const nearL = this.project(-RUNWAY_HALF_W, 0, -0.22, view);
    const nearR = this.project(RUNWAY_HALF_W, 0, -0.22, view);
    const nearLBot = this.project(-RUNWAY_HALF_W, -32, -0.22, view);
    const nearRBot = this.project(RUNWAY_HALF_W, -32, -0.22, view);
    const farLBot = this.project(-RUNWAY_HALF_W, -32, 1.05, view);
    const farRBot = this.project(RUNWAY_HALF_W, -32, 1.05, view);

    // プール水面へのソフト反射影
    ctx.save();
    ctx.fillStyle = 'rgba(0, 56, 112, 0.28)';
    ctx.beginPath();
    ctx.moveTo(farLBot.x - 10, farLBot.y + 4);
    ctx.lineTo(farRBot.x + 10, farRBot.y + 4);
    ctx.lineTo(nearRBot.x + 28, nearRBot.y + 18);
    ctx.lineTo(nearLBot.x - 28, nearLBot.y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#8b5732';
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

    // 4. 明るい木製トイ・ランウェイ本体
    const deckGrad = ctx.createLinearGradient(0, farL.y, 0, cssH);
    deckGrad.addColorStop(0, '#d8aa78');
    deckGrad.addColorStop(0.42, '#ecc596');
    deckGrad.addColorStop(1, '#f7dbb2');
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
    ctx.strokeStyle = 'rgba(138, 86, 42, 0.26)';
    ctx.lineWidth = 1.5;
    const plankCount = 10;
    for (let i = 1; i < plankCount; i++) {
      const wx = -RUNWAY_HALF_W + (RUNWAY_HALF_W * 2 * i) / plankCount;
      const pFar = this.project(wx, 0, 1.05, view);
      const pNear = this.project(wx, 0, -0.22, view);
      ctx.beginPath();
      ctx.moveTo(pFar.x, pFar.y);
      ctx.lineTo(pNear.x, pNear.y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(138, 86, 42, 0.14)';
    for (const zMark of [0.80, 0.56, 0.34, 0.14]) {
      const ml = this.project(-RUNWAY_HALF_W, 0, zMark, view);
      const mr = this.project(RUNWAY_HALF_W, 0, zMark, view);
      ctx.beginPath();
      ctx.moveTo(ml.x, ml.y);
      ctx.lineTo(mr.x, mr.y);
      ctx.stroke();
    }

    // プレイヤー立ち位置ライン（z = 0）をクリーンな白＋ゴールドの光沢ラインで控えめに表示
    const plL = this.project(-RUNWAY_HALF_W + 4, 0, 0, view);
    const plR = this.project(RUNWAY_HALF_W - 4, 0, 0, view);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(plL.x, plL.y);
    ctx.lineTo(plR.x, plR.y);
    ctx.stroke();
    ctx.restore();

    // 5. 左右の清潔感あるホワイト＆アクア3Dトイ・サイドバンパー
    for (const side of [-1, 1]) {
      const wx = side * (RUNWAY_HALF_W + 4);
      const bFar = this.project(wx, 0, 1.05, view);
      const bNear = this.project(wx, 0, -0.22, view);
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bFar.x, bFar.y);
      ctx.lineTo(bNear.x, bNear.y);
      ctx.stroke();
      ctx.strokeStyle = '#38d8ff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bFar.x, bFar.y);
      ctx.lineTo(bNear.x, bNear.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  /**
   * 実写シルエット壁用の高精細くり抜きキャンバスをキャッシュ生成する。
   * プレイヤーの実写切り抜きポーズをそのまま穴としてくり抜き、フィット判定色のネオン輪郭を付与！
   */
  getPhotoSilhouetteWallCanvases(wall, fitsNow, view) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const aspectBucket = view ? Math.round((view.wallPxH0 / Math.max(1, view.deckHalfPx0 * 2)) * 100) : 100;
    const cacheKey = `${wall.num}:${fitsNow ? 'fit' : 'unfit'}:${aspectBucket}`;
    if (this._silhouetteWallCache?.has(cacheKey)) {
      return this._silhouetteWallCache.get(cacheKey);
    }

    const W = 512;
    const H = 288;
    const pal = wall.palette;
    const fighter = wall.silhouetteFighter || this.p1Fighter;
    const drawable = getFighterDrawable(fighter, false);
    const cx = ((wall.holeX + RUNWAY_HALF_W) / (RUNWAY_HALF_W * 2)) * W;
    const cy = (1 - wall.holeCenterH / WALL_HEIGHT) * H;
    // 縦長スマホでもPC横でも「キャラと完全1:1正方形比率」になるよう壁アスペクト比で横スケールを厳密補正！
    const wallHOverW = view ? (view.wallPxH0 / Math.max(1, view.deckHalfPx0 * 2)) : (H / W);
    const silH = ((CHAR_RADIUS * 2.1 * 1.26) / WALL_HEIGHT) * H;
    const silW = silH * wallHOverW * (W / H);

    const drawCutoutShape = (g, scaleMul = 1.0) => {
      g.save();
      g.translate(cx, cy);
      // 画面投影で縦横比が戻るよう、先にスケール補正空間へ入ってから回転！
      g.scale(silW / silH, 1);
      g.rotate(wall.tiltRad || 0);
      const sz = silH * scaleMul;
      if (drawable && (drawable.naturalWidth || drawable.width) > 0) {
        g.drawImage(drawable, -sz / 2, -sz / 2, sz, sz);
      } else {
        g.beginPath();
        g.ellipse(0, 0, sz * 0.34, sz * 0.48, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    };

    const buildPlate = (fillStyle, isFront) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');

      if (isFront) {
        const grad = g.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, pal.top || pal.front);
        grad.addColorStop(0.45, pal.front);
        grad.addColorStop(1, pal.side || pal.front);
        g.fillStyle = grad;
      } else {
        g.fillStyle = fillStyle;
      }
      g.fillRect(0, 0, W, H);

      if (isFront) {
        g.save();
        g.fillStyle = 'rgba(255, 255, 255, 0.16)';
        g.beginPath();
        g.moveTo(W * 0.08, 0); g.lineTo(W * 0.30, 0);
        g.lineTo(W * 0.14, H); g.lineTo(-W * 0.06, H);
        g.closePath();
        g.fill();
        g.restore();
      }

      // 実写シルエットを destination-out でそのままくり抜く！（背面スライスも同穴で抜くため背景のプール＆床がくっきり透ける！）
      g.save();
      g.globalCompositeOperation = 'destination-out';
      drawCutoutShape(g, 1.0);
      g.restore();

      if (isFront) {
        const rimCol = fitsNow ? '#2ee6b8' : '#ffe047';
        const rimC = document.createElement('canvas');
        rimC.width = W;
        rimC.height = H;
        const rg = rimC.getContext('2d');
        drawCutoutShape(rg, 1.08);
        rg.globalCompositeOperation = 'source-in';
        rg.fillStyle = rimCol;
        rg.fillRect(0, 0, W, H);
        rg.globalCompositeOperation = 'destination-out';
        drawCutoutShape(rg, 1.0);
        g.drawImage(rimC, 0, 0);

        g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        g.lineWidth = 4;
        g.strokeRect(3, 3, W - 6, H - 6);
        g.strokeStyle = '#1c103b';
        g.lineWidth = 6;
        g.strokeRect(1, 1, W - 2, H - 2);
      }

      return c;
    };

    const bundle = {
      front: buildPlate(pal.front, true),
      side: buildPlate(pal.side, false)
    };
    this._silhouetteWallCache?.set(cacheKey, bundle);
    return bundle;
  }

  // 厚みのある3Dカラー壁（動画のピンク/オレンジ/白/赤/緑の立体スラブ＋穴の内壁シャドウ！）を描画
  draw3DWall(ctx, view, wall, now) {
    if (!wall) return;
    const zF = wall.z;
    const zB = wall.z + WALL_THICK_Z;
    const effTailZ = wall.type === 'double_hurdle' ? (zF + (wall.hurdleGapZ || 0)) : zF;
    if (effTailZ < -0.33) return;

    const pal = wall.palette;
    // プレイヤー面(z=0)を通り過ぎたら素早くフェードアウトし、後ろのクリア演出・プール水しぶきを絶対に遮らない！
    // ※double_hurdle は1本目・2本目それぞれが独自フェードを持つため全体alphaは1を維持
    const alpha = wall.type === 'double_hurdle' ? 1 : (zF < -0.01 ? Math.max(0, 1 - (-0.01 - zF) / 0.10) : 1);
    if (alpha <= 0.01) return;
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

      // 5) 手前正面（3D光沢発泡トイ壁グラデーション＋立体縁取り！）
      const fg = ctx.createLinearGradient(fTL.x, fTL.y, fBR.x, fBR.y);
      fg.addColorStop(0, pal.top || pal.front);
      fg.addColorStop(0.42, pal.front);
      fg.addColorStop(1, pal.side || pal.front);
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(fBL.x, fBL.y);
      ctx.lineTo(fBR.x, fBR.y);
      ctx.lineTo(fTR.x, fTR.y);
      ctx.lineTo(fTL.x, fTL.y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = Math.max(1.5, 3.4 * fBL.p);
      ctx.stroke();
    };

    const L = -RUNWAY_HALF_W;
    const R = RUNWAY_HALF_W;
    const H = WALL_HEIGHT;

    if (wall.type === 'photo_silhouette') {
      // 実写シルエット脳カベ：自分の写真ポーズがそのままくり抜かれた3D発泡スチロール壁！
      const fitsP1 = this.evaluateFighterFitsWall(this.p1Fighter, this.lanes.p1, wall);
      const bundle = this.getPhotoSilhouetteWallCanvases(wall, fitsP1, view);
      if (bundle) {
        // 1) 奥行き3層スライス（抜け穴を塞がない絶妙な立体厚みでプール＆ランウェイがくっきり透ける！）
        for (let layer = 3; layer >= 1; layer--) {
          const lz = zF + (WALL_THICK_Z * 0.42 * layer) / 3;
          const pTL = this.project(L, H, lz, view);
          const pBR = this.project(R, 0, lz, view);
          ctx.drawImage(bundle.side, pTL.x, pTL.y, pBR.x - pTL.x, pBR.y - pTL.y);
        }
        // 2) 手前正面（光沢トイ壁＋実写シルエットくり抜き＋ネオン発光枠）
        const fTL = this.project(L, H, zF, view);
        const fBR = this.project(R, 0, zF, view);
        ctx.drawImage(bundle.front, fTL.x, fTL.y, fBR.x - fTL.x, fBR.y - fTL.y);
      }

      // 角度ズレがある時は壁上に控えめな「↻」回転ガイド、空中実写シルエットなら「▲ JUMP!」を表示
      if (zF > 0.05) {
        const angDiff = Math.abs(normalizeAngleDiff(this.lanes.p1.angle || 0, wall.tiltRad || 0));
        const needsJump = wall.holeCenterH > CHAR_STAND_H + 24;
        const badgeTxt = needsJump ? '▲ JUMP!' : (angDiff > 0.35 ? '↻ 回転フィット!' : (fitsP1 ? 'OK!' : ''));
        if (badgeTxt) {
          const tagPos = this.project(wall.holeX, Math.min(H - 22, wall.holeCenterH + 92), zF, view);
          const fs = Math.max(11, Math.round(21 * tagPos.p));
          ctx.save();
          ctx.translate(tagPos.x, tagPos.y);
          ctx.font = `900 ${fs}px "M PLUS Rounded 1c", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = Math.max(3, 5.5 * tagPos.p);
          ctx.fillStyle = fitsP1 ? '#2ee6b8' : '#ffe047';
          ctx.strokeText(badgeTxt, 0, 0);
          ctx.fillText(badgeTxt, 0, 0);
          ctx.restore();
        }
      }
    } else if (wall.type === 'low_bar') {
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
    } else if (wall.type === 'double_hurdle') {
      // v13.2 「2連ハードル」：奥の2本目→手前の1本目の順にZソート描画！
      const drawOneHurdle = (hz, tagStr, tintFront, tintTop, tintSide) => {
        if (hz > 1.25 || hz < -0.14) return;
        const hAlpha = hz < -0.01 ? Math.max(0, 1 - (-0.01 - hz) / 0.10) : (hz > 1.0 ? Math.max(0, 1 - (hz - 1.0) / 0.25) : 1);
        if (hAlpha <= 0.02) return;
        const hB = hz + WALL_THICK_Z * 0.72;
        const fBL = this.project(L, 0, hz, view);
        const fBR = this.project(R, 0, hz, view);
        const fTL = this.project(L, wall.barH, hz, view);
        const fTR = this.project(R, wall.barH, hz, view);
        const bTL = this.project(L, wall.barH, hB, view);
        const bTR = this.project(R, wall.barH, hB, view);
        ctx.save();
        ctx.globalAlpha = hAlpha;
        // 上面
        ctx.fillStyle = tintTop;
        ctx.beginPath();
        ctx.moveTo(fTL.x, fTL.y); ctx.lineTo(fTR.x, fTR.y);
        ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bTL.x, bTL.y);
        ctx.closePath();
        ctx.fill();
        // 正面
        const fg = ctx.createLinearGradient(fTL.x, fTL.y, fBR.x, fBR.y);
        fg.addColorStop(0, tintTop);
        fg.addColorStop(0.45, tintFront);
        fg.addColorStop(1, tintSide);
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(fBL.x, fBL.y); ctx.lineTo(fBR.x, fBR.y);
        ctx.lineTo(fTR.x, fTR.y); ctx.lineTo(fTL.x, fTL.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = Math.max(1.5, 3.4 * fBL.p);
        ctx.stroke();
        // 警告ライン
        ctx.strokeStyle = '#ffe047';
        ctx.lineWidth = Math.max(2, 5 * fTL.p);
        ctx.setLineDash([12 * fTL.p, 10 * fTL.p]);
        ctx.beginPath();
        ctx.moveTo(fTL.x, fTL.y);
        ctx.lineTo(fTR.x, fTR.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (hz > 0.04) {
          const tp = this.project(0, wall.barH + 40, hz, view);
          const pulse = 1 + Math.sin(now * 0.015) * 0.08;
          ctx.translate(tp.x, tp.y);
          ctx.scale(pulse, pulse);
          const fs = Math.max(10, Math.round(22 * tp.p));
          ctx.font = `900 ${fs}px "M PLUS Rounded 1c", "Lilita One", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = Math.max(3, 5.5 * tp.p);
          ctx.fillStyle = '#ffe047';
          ctx.strokeText(tagStr, 0, 0);
          ctx.fillText(tagStr, 0, 0);
        }
        ctx.restore();
      };
      drawOneHurdle(zF + wall.hurdleGapZ, '▲ 2/2 JUMP!', '#ff9214', '#ffd066', '#c45b00');
      drawOneHurdle(zF, '▲ 2連 JUMP! (1/2)', '#ff4d4d', '#ff8a80', '#b81d24');
    } else if (wall.type === 'shark_fin') {
      // v13.2 「おもちゃのサメの背ビレ」ハザード：床スレスレの水波リボン＋3Dおもちゃサメ背ビレ！
      const sharkImg = getWallHoleAsset('shark_fin');
      const fBL = this.project(L, 0, zF, view);
      const fBR = this.project(R, 0, zF, view);
      const fTL = this.project(L, wall.barH * 0.56, zF, view);
      const fTR = this.project(R, wall.barH * 0.56, zF, view);

      // 1) 床スレスレのシアン水しぶきウェーブ帯（横幅いっぱいの足元危険エリアを直感表示！）
      ctx.save();
      const waveGrad = ctx.createLinearGradient(0, fTL.y, 0, fBL.y);
      waveGrad.addColorStop(0, 'rgba(130, 238, 255, 0.88)');
      waveGrad.addColorStop(0.55, 'rgba(14, 174, 240, 0.86)');
      waveGrad.addColorStop(1, 'rgba(0, 118, 200, 0.82)');
      ctx.fillStyle = waveGrad;
      ctx.beginPath();
      ctx.moveTo(fBL.x, fBL.y);
      const waveSegs = 14;
      for (let i = 0; i <= waveSegs; i++) {
        const u = i / waveSegs;
        const wx = L + (R - L) * u;
        const crest = wall.barH * (0.46 + 0.14 * Math.sin(u * Math.PI * 5 + now * 0.012));
        const wp = this.project(wx, crest, zF, view);
        ctx.lineTo(wp.x, wp.y);
      }
      ctx.lineTo(fBR.x, fBR.y);
      ctx.closePath();
      ctx.fill();
      // 白い泡の波頭ライン
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = Math.max(2, 4.5 * fBL.p);
      ctx.beginPath();
      for (let i = 0; i <= waveSegs; i++) {
        const u = i / waveSegs;
        const wx = L + (R - L) * u;
        const crest = wall.barH * (0.46 + 0.14 * Math.sin(u * Math.PI * 5 + now * 0.012));
        const wp = this.project(wx, crest, zF, view);
        if (i === 0) ctx.moveTo(wp.x, wp.y);
        else ctx.lineTo(wp.x, wp.y);
      }
      ctx.stroke();
      ctx.restore();

      // 2) 3Dおもちゃサメ背ビレ配置（sweep: 床を横切る大背ビレ / rush: 3体並んで手前へ滑走！）
      const drawOneSharkFin = (sx, finScale, flipX, bobPhase) => {
        const bob = Math.sin(now * 0.014 + bobPhase) * 4;
        const basePos = this.project(sx, 2, zF, view);
        const topPos = this.project(sx, wall.barH * 1.48 * finScale + bob, zF, view);
        const finH = Math.max(24, basePos.y - topPos.y);
        const finW = finH * 1.08;
        ctx.save();
        ctx.translate(basePos.x, basePos.y + finH * 0.08);
        if (flipX < 0) ctx.scale(-1, 1);
        ctx.rotate(Math.sin(now * 0.012 + bobPhase) * 0.07);
        if (sharkImg) {
          ctx.drawImage(sharkImg, -finW * 0.5, -finH, finW, finH);
        } else {
          // ロード前フォールバック用3D風シアン背ビレ
          ctx.fillStyle = '#2ec4ff';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(-finW * 0.38, 0);
          ctx.quadraticCurveTo(-finW * 0.12, -finH * 0.95, finW * 0.36, -finH * 0.92);
          ctx.quadraticCurveTo(finW * 0.14, -finH * 0.35, finW * 0.34, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      };

      if (wall.sharkMode === 'sweep') {
        const sweepPhase = (1 - zF) * Math.PI * 3.0 * (wall.sharkDir || 1);
        const mainX = Math.sin(sweepPhase) * 168;
        const velX = Math.cos(sweepPhase) * (wall.sharkDir || 1);
        const subX = -Math.sin(sweepPhase + 0.9) * 135;
        drawOneSharkFin(subX, 0.78, -velX >= 0 ? 1 : -1, 1.8);
        drawOneSharkFin(mainX, 1.12, velX >= 0 ? 1 : -1, 0);
      } else {
        drawOneSharkFin(-138, 0.86, 1, 0.6);
        drawOneSharkFin(0, 1.12, 1, 0);
        drawOneSharkFin(138, 0.86, -1, 1.2);
      }

      if (zF > 0.04) {
        const tagPos = this.project(0, wall.barH + 62, zF, view);
        const pulse = 1 + Math.sin(now * 0.015) * 0.08;
        ctx.save();
        ctx.translate(tagPos.x, tagPos.y);
        ctx.scale(pulse, pulse);
        const fs = Math.max(11, Math.round(23 * tagPos.p));
        ctx.font = `900 ${fs}px "M PLUS Rounded 1c", "Lilita One", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = Math.max(3, 5.8 * tagPos.p);
        ctx.fillStyle = '#7bf0ff';
        ctx.strokeText('▲ サメ回避 JUMP!', 0, 0);
        ctx.fillText('▲ サメ回避 JUMP!', 0, 0);
        ctx.restore();
      }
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

    // 1. 足元の自然な接地影のみ（重ならないスマートサイズ）
    if (!ln.knockback) {
      const jumpRatio = Math.max(0.32, 1 - ln.jumpY / 190);
      ctx.save();
      ctx.fillStyle = 'rgba(28, 16, 59, 0.24)';
      ctx.beginPath();
      ctx.ellipse(footPos.x, footPos.y, spritePx * 0.26 * jumpRatio, spritePx * 0.072 * jumpRatio, 0, 0, Math.PI * 2);
      ctx.fill();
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
    const { cssW, isCompact, hudTopY, hudCardH, toolsReserveRight } = view;
    const appSt = getAppSettings();
    const emblemImg = getWallHoleAsset('hud_emblem');
    const emblemW = isCompact ? 104 : 148;
    const emblemH = isCompact ? 54 : 74;
    const sideSafe = isCompact ? 6 : Math.max(114, toolsReserveRight || 114);
    const cardGap = isCompact ? 6 : 16;
    const maxCardW = isCompact
      ? Math.floor((cssW - sideSafe * 2 - emblemW - cardGap * 2) / 2)
      : Math.min(268, Math.floor((cssW / 2 - sideSafe) - emblemW / 2 - cardGap));
    const cardW = Math.max(106, maxCardW);
    const leftX = cssW / 2 - emblemW / 2 - cardGap - cardW;
    const rightX = cssW / 2 + emblemW / 2 + cardGap;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    const drawCard = (x, key, dispName, fighter, isP1) => {
      const ln = this.lanes[key];
      const tilt = isCompact ? 5 : 9;
      ctx.save();
      ctx.shadowColor = 'rgba(18, 10, 44, 0.36)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;

      const grad = ctx.createLinearGradient(x, hudTopY, x, hudTopY + hudCardH);
      grad.addColorStop(0, isP1 ? '#30c7ff' : '#ff4d94');
      grad.addColorStop(0.55, isP1 ? '#0095e8' : '#e61968');
      grad.addColorStop(1, isP1 ? '#0068b8' : '#b30e4d');

      ctx.beginPath();
      if (isP1) {
        ctx.moveTo(x, hudTopY);
        ctx.lineTo(x + cardW, hudTopY + 3);
        ctx.lineTo(x + cardW - tilt, hudTopY + hudCardH);
        ctx.lineTo(x + tilt * 0.5, hudTopY + hudCardH - 2);
      } else {
        ctx.moveTo(x, hudTopY + 3);
        ctx.lineTo(x + cardW, hudTopY);
        ctx.lineTo(x + cardW - tilt * 0.5, hudTopY + hudCardH - 2);
        ctx.lineTo(x + tilt, hudTopY + hudCardH);
      }
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      const avSz = isCompact ? 34 : 46;
      const avX = isP1 ? x + 8 : x + cardW - avSz - 8;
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

      const textX = isP1 ? avX + avSz + 8 : x + 10;
      const textW = Math.max(44, cardW - avSz - 24);
      const nameStr = appSt.colorblindAssist ? `${isP1 ? '★' : '◆'}${dispName}` : dispName;
      ctx.font = `900 ${isCompact ? 11.5 : 15}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isP1 ? 'left' : 'right';
      ctx.textBaseline = 'alphabetic';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.4;
      ctx.fillStyle = '#ffffff';
      const nx = isP1 ? textX : textX + textW;
      ctx.strokeText(nameStr, nx, hudTopY + (isCompact ? 19 : 23), textW);
      ctx.fillText(nameStr, nx, hudTopY + (isCompact ? 19 : 23), textW);

      // v13.1: プレイヤーHUDは「3つのハート」のみを大きくくっきり表示！（突破数0/6表記を廃止）
      const hr = isCompact ? Math.min(6.6, Math.max(5.0, textW / 12.5)) : 9.2;
      const hGap = isCompact ? hr * 2.55 : 23.5;
      const hy = hudTopY + (isCompact ? 40 : 47);
      for (let i = 0; i < 3; i++) {
        const hx = isP1 ? textX + hr + 2 + i * hGap : textX + textW - hr - 2 - (2 - i) * hGap;
        this.drawHeart(ctx, hx, hy, hr, i < ln.hearts);
      }
      ctx.restore();
    };

    drawCard(leftX, 'p1', this.p1Name, this.p1Fighter, true);
    drawCard(rightX, 'p2', this.p2Name, this.p2Fighter, false);

    // 中央 3D光沢ゴールド WALL エンブレム（v13.1: 2段構成「WALL」＋ウェーブ数字のみ／トゲ0保証！）
    const ex = cssW / 2 - emblemW / 2;
    const ey = hudTopY + (hudCardH - emblemH) / 2;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;
    if (emblemImg) {
      ctx.drawImage(emblemImg, ex, ey, emblemW, emblemH);
    } else {
      ctx.fillStyle = '#d62839';
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(ex + 6, ey + 6, emblemW - 12, emblemH - 12, 14);
      ctx.fill();
      ctx.stroke();
    }
    const cx = cssW / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 1段目：WALL ラベル
    ctx.font = `900 ${isCompact ? 10 : 12.5}px "M PLUS Rounded 1c", "Lilita One", sans-serif`;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = isCompact ? 3.2 : 3.8;
    ctx.fillStyle = '#ffffff';
    ctx.strokeText('WALL', cx, ey + emblemH * 0.30);
    ctx.fillText('WALL', cx, ey + emblemH * 0.30);

    // 2段目：何回目かのウェーブ数字のみ（将来のスコアアタック対応）
    ctx.font = `900 ${isCompact ? 20 : 28}px "Lilita One", "M PLUS Rounded 1c", sans-serif`;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = isCompact ? 4.4 : 5.4;
    ctx.fillStyle = '#fff5a8';
    ctx.strokeText(`${this.wallIndex}`, cx, ey + emblemH * 0.66, emblemW - 24);
    ctx.fillText(`${this.wallIndex}`, cx, ey + emblemH * 0.66, emblemW - 24);
    ctx.restore();
    ctx.restore();
  }

  // v13.2 サドンデス延長演出（同時ミス ⇒ SUDDEN DEATH演出 ⇒ 余白 ⇒ READY... ⇒ 余白 ⇒ GO!! 完全直列化！）
  drawSuddenDeathOverlay(ctx, view, now) {
    const seq = this.suddenDeathSeq;
    if (!seq) return;
    const el = now - seq.startAt;
    if (el < 0 || el >= seq.dur) return;
    const { cssW, cssH, isCompact, hudSafeBottomPx } = view;
    const cx = cssW * 0.5;
    const cy = hudSafeBottomPx + (cssH - hudSafeBottomPx) * 0.44;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    if (el < seq.bannerEnd) {
      // Phase 1: SUDDEN DEATH!! 延長戦カットイン（0..1500ms）
      const p = el / seq.bannerEnd;
      const enter = Math.min(1, el / 220);
      const exit = el > seq.bannerEnd - 240 ? Math.max(0, (seq.bannerEnd - el) / 240) : 1;
      const alpha = Math.min(enter, exit);
      const sc = 0.52 + EASINGS.easeOutBack(enter) * 0.48;

      ctx.globalAlpha = 0.48 * alpha;
      ctx.fillStyle = '#18082b';
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.globalAlpha = alpha;
      // 斜めクリムゾン＆ゴールド帯
      const bandH = isCompact ? 116 : 148;
      const grad = ctx.createLinearGradient(0, cy - bandH * 0.5, 0, cy + bandH * 0.5);
      grad.addColorStop(0, '#ff2d68');
      grad.addColorStop(0.5, '#d9043d');
      grad.addColorStop(1, '#7a002b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, cy - bandH * 0.5, cssW, bandH);
      ctx.fillStyle = '#ffe047';
      ctx.fillRect(0, cy - bandH * 0.5 - 5, cssW, 6);
      ctx.fillRect(0, cy + bandH * 0.5 - 1, cssW, 6);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const mainFs = isCompact ? 34 : 54;
      ctx.font = `900 ${mainFs}px "Luckiest Guy", "Lilita One", sans-serif`;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isCompact ? 9 : 13;
      ctx.strokeText('SUDDEN DEATH!!', 0, isCompact ? -16 : -22);
      ctx.fillStyle = '#ffe047';
      ctx.fillText('SUDDEN DEATH!!', 0, isCompact ? -16 : -22);

      const subFs = isCompact ? 15 : 22;
      ctx.font = `900 ${subFs}px "M PLUS Rounded 1c", sans-serif`;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isCompact ? 5 : 6.5;
      ctx.fillStyle = '#ffffff';
      ctx.strokeText('同時ミス延長戦！♡1で仕切り直し!!', 0, isCompact ? 24 : 32);
      ctx.fillText('同時ミス延長戦！♡1で仕切り直し!!', 0, isCompact ? 24 : 32);
      ctx.restore();
    } else if (el >= seq.readyStart && el < seq.readyEnd) {
      // Phase 3: 仕切り直し READY...（1750..2550ms・前後に完全ブランク余白あり！）
      const rEl = el - seq.readyStart;
      const rDur = seq.readyEnd - seq.readyStart;
      const enter = Math.min(1, rEl / 180);
      const exit = rEl > rDur - 180 ? Math.max(0, (rDur - rEl) / 180) : 1;
      const sc = 0.55 + EASINGS.easeOutBack(enter) * 0.45;
      ctx.globalAlpha = Math.min(enter, exit);
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${isCompact ? 46 : 68}px "Luckiest Guy", "Lilita One", sans-serif`;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isCompact ? 14 : 18;
      ctx.strokeText('READY...', 0, 0);
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isCompact ? 8 : 11;
      ctx.strokeText('READY...', 0, 0);
      ctx.fillStyle = '#38d8ff';
      ctx.fillText('READY...', 0, 0);
    } else if (el >= seq.goStart && el < seq.dur) {
      // Phase 5: GO!!（2700..3350ms・操作解禁＆延長カベ発進！）
      const gEl = el - seq.goStart;
      const gDur = seq.dur - seq.goStart;
      const enter = Math.min(1, gEl / 150);
      const exit = gEl > gDur - 200 ? Math.max(0, (gDur - gEl) / 200) : 1;
      const sc = 0.45 + EASINGS.easeOutBack(enter) * 0.65;
      ctx.globalAlpha = Math.min(enter, exit);
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${isCompact ? 56 : 82}px "Luckiest Guy", "Lilita One", sans-serif`;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = isCompact ? 16 : 22;
      ctx.strokeText('GO!!', 0, 0);
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isCompact ? 9 : 13;
      ctx.strokeText('GO!!', 0, 0);
      ctx.fillStyle = '#ffe047';
      ctx.fillText('GO!!', 0, 0);
    }
    ctx.restore();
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
    const effSortZ = w ? (w.type === 'double_hurdle' ? (w.z + w.hurdleGapZ) : w.z) : 1;
    const wallBehindPlayers = Boolean(w && effSortZ > 0.015);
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

    // 5. 上部コミックHUD ＆ 1単語キャッチフラッシュ ＆ サドンデス延長→READY/GO直列演出
    this.drawArcadeHUD(ctx, view, now);
    if (this.suddenDeathSeq) {
      this.drawSuddenDeathOverlay(ctx, view, now);
    }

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

    // 6. PixiJS v8 GPU VFX レイヤー（通過クリア閃光・壁激突・プール水しぶきスプラッシュ）
    let pixiRendered = false;
    if (this.pixiHost && this.pixiHost.ready && !this.pixiHost.contextLost) {
      this.pixiHost.resize(view.cssW, view.cssH, view.dpr);
      syncWallHolePixiCamera(this.pixiHost, view, camSample);
      this.pixiHost.beginFrame();
      pixiRendered = renderWallHolePixiVfx(this.pixiHost, this, view, now);
      this.pixiHost.endFrame();
    }
    // WebGL非対応端末・初期ロード直後の安全な2Dフォールバック水面スプラッシュ描画
    if (!pixiRendered && this.splashFx.length > 0) {
      this.splashFx = this.splashFx.filter((fx) => now - fx.born < fx.dur);
      for (const fx of this.splashFx) {
        const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.85;
        ctx.strokeStyle = '#d8f8ff';
        ctx.lineWidth = 4 * (1 - p) + 1.5;
        ctx.beginPath();
        ctx.ellipse(fx.screenX, fx.screenY, 34 + p * 78, 12 + p * 26, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    if (this.pixiHost) {
      try { this.pixiHost.destroy(); } catch (_) {}
      this.pixiHost = null;
    }
    this._silhouetteWallCache?.clear();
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
