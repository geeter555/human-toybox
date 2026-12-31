import { playSE, playComboChime, playComicFoley, setBgmIntensity, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, getFighterInkStamp, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { extractSmoothHumanColliders } from './tower_physics.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, PausableTimers } from './game_core.js';
import { PixiStageHost } from './pixi_stage.js';
import { t } from './i18n.js';
import { WALLHOLE_PIXI_VFX_ASSETS, syncWallHolePixiCamera, renderWallHolePixiVfx } from './pixi_wallhole_vfx.js';

const WALLHOLE_STAGE_ASSETS = {
  bg_water: '/assets/stage/wallhole/bg_wallhole_water.jpg',
  hud_emblem: '/assets/ui/hud_round_emblem_3d.png',
  shark_fin: '/assets/stage/wallhole/shark_fin_realistic_3d.png',
  tunnel_gate: '/assets/stage/wallhole/tunnel_gate_toyblock.png',
  tunnel_gate_fg: '/assets/stage/wallhole/tunnel_gate_toyblock_fg.png',
  hurdle_red: '/assets/stage/wallhole/hurdle_red.png',
  hurdle_yellow: '/assets/stage/wallhole/hurdle_yellow.png',
  hurdle_blue: '/assets/stage/wallhole/hurdle_blue.png'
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

// 3Dランウェイ空間定数（横幅480 / 壁高さ270 / 奥行 z: 1.65(トンネル奥) → 1.38(トンネル出口) → 0.0(プレイヤー面) → -0.34(通過)）
const RUNWAY_HALF_W = 240;
const RUNWAY_FAR_Z = 1.44;
const TUNNEL_Z = 1.38;
const WALL_SPAWN_Z = 1.65;
const PLAYER_MIN_X = -196;
const PLAYER_MAX_X = 196;
const WALL_HEIGHT = 270;
const WALL_THICK_Z = 0.092;
const CHAR_RADIUS = 48;
const CHAR_STAND_H = 54;
// 低空バー回避専用のキレのある低めジャンプ（到達高度 約86px：barH=54..64を爽快に飛び越える）
const JUMP_INIT_VY = 11.6;
const JUMP_GRAVITY = 0.82;
const ROTATE_STEP_RAD = Math.PI / 4; // v14.7: 45°刻み（全シルエット・斜め壁・回転ボタンで厳密統一）
// v14.7: 人型シルエット全360°ランダム回転（45°×8方向：-180°〜+135°）
const FULL_360_SNAP_ANGLES = Array.from({ length: 8 }, (_, i) => ((i - 4) * Math.PI) / 4);
// v14.7: 画面タップジャンプ誤操作防止しきい値（ドラッグ移動と厳密分離！）
const TAP_DRAG_DEADZONE_PX = 10;
const TAP_MAX_MOVE_PX = 12;
const TAP_MAX_TRAVEL_PX = 14;
const TAP_MAX_DURATION_MS = 230;

// v14.1 案B準拠：光沢なしマット立体3D・赤黄水色3色パレット（つなぎ目ゼロ＋太線白縁取り！）
const WALL_PALETTES = [
  { id: 'red',    front: '#ef3e4a', side: '#b82532', top: '#ff6b76', rim: '#ffffff', hurdleAsset: 'hurdle_red',    label: 'レッドウォール' },
  { id: 'yellow', front: '#f5bd1f', side: '#bc8408', top: '#ffd85e', rim: '#ffffff', hurdleAsset: 'hurdle_yellow', label: 'イエローウォール' },
  { id: 'blue',   front: '#29a8e8', side: '#1574ad', top: '#63c6f7', rim: '#ffffff', hurdleAsset: 'hurdle_blue',   label: 'スカイウォール' }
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

    this.totalWalls = 0; // v13.1: 無限耐久ルール（0 = 無限／設定ライフ分ミスで決着）
    this.speedMode = 'default'; // v14.1: 旧「爆速」水準をデフォルト固定（ユーザー選択廃止）
    this.speedMult = 1.0;
    // v14.2: 新ルール案1（出題コース: mix / silhouette / action）＆案2（ライフ数: 1 / 3 / 5）
    this.courseMode = (opts.wallholeCourse === 'silhouette' || opts.wallholeCourse === 'action') ? opts.wallholeCourse : 'mix';
    this.maxHearts = [1, 3, 5].includes(Number(opts.wallholeLives)) ? Number(opts.wallholeLives) : 3;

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
      jumpBufferUntil: 0,
      jumpBufferTapPt: null,
      angle: 0,
      hearts: this.maxHearts,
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
    this.speedLevel = 0; // v14.0: 5回成功ごとに1段階ずつスピードアップ！
    this.speedUpFlashAt = 0;
    this.currentWall = null;
    this.passedWalls = [];
    this.particles = [];
    this.passFx = [];
    this.crashFx = [];
    this.splashFx = [];
    this.tapJumpFx = [];
    this.speedLines = [];
    this.dragging = false;
    this._lastTouchAt = 0;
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

    if (wall.type === 'low_bar' || wall.type === 'double_hurdle' || wall.type === 'triple_hurdle' || wall.type === 'shark_hurdle_combo' || wall.type === 'shark_fin') {
      // 低空ジャンプバー・2/3連ハードル・サメ＆ハードル複合・サメ背ビレ：barH より上なら全面通過OK！
      return ph >= wall.barH - pad;
    }

    if (wall.type === 'tall_slot') {
      // v14.5 地上四角穴（縦スリット）：ジャンプ無しで越えられるキャラ身長サイズ（holeTop ≈ 132）
      return (
        px >= wall.holeX - wall.holeW / 2 - pad &&
        px <= wall.holeX + wall.holeW / 2 + pad &&
        ph <= wall.holeTop + pad
      );
    }

    if (wall.type === 'jump_slot') {
      // v14.6 天井四角穴（ジャンプで抜ける四角穴）：地上四角穴と同サイズ（幅holeW × 高さ132）をジャンプ頂点付近に配置！
      const hBot = Number.isFinite(wall.holeBottom) ? wall.holeBottom : 74;
      const hTop = Number.isFinite(wall.holeTop) ? wall.holeTop : (hBot + 132);
      return (
        px >= wall.holeX - wall.holeW / 2 - pad &&
        px <= wall.holeX + wall.holeW / 2 + pad &&
        ph >= hBot - pad &&
        ph <= hTop + pad
      );
    }

    if (wall.type === 'corner_gap') {
      // v14.5 地上四角穴（隅っこ穴）：ジャンプ無しで越えられるキャラ身長サイズ（holeTop ≈ 132）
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
      // v14.8 地上接地面を削った床貫通45°斜めゲート（drawFighterOnDeckのctx.rotateと回転符号を厳密一致！）
      const dx = px - wall.holeX;
      const dh = ph - wall.holeCenterH;
      const c = Math.cos(wall.tiltRad);
      const s = Math.sin(wall.tiltRad);
      const rx = dx * c - dh * s;
      const rh = dx * s + dh * c;
      // 2本の斜め平行壁の間かつ天井ライン以下なら床(h=0)まで丸ごと通過可能！
      return ph >= -pad && Math.abs(rx) <= wall.holeW / 2 + pad && rh <= wall.holeH / 2 + pad;
    }

    if (wall.type === 'photo_silhouette') {
      // v14.4 ツイン並列シルエット壁：地上版・ジャンプ版ともに閉じたフルシルエット形状（形をくっきり判別！）
      const holes = (Array.isArray(wall.twinHoles) && wall.twinHoles.length > 0)
        ? wall.twinHoles
        : [{ holeX: wall.holeX, holeCenterH: wall.holeCenterH, tiltRad: wall.tiltRad }];
      for (const sl of holes) {
        const dx = px - sl.holeX;
        const baseH = sl.holeCenterH ?? wall.holeCenterH;
        const dh = ph - baseH;
        const c = Math.cos(-(sl.tiltRad || 0));
        const s = Math.sin(-(sl.tiltRad || 0));
        const rx = dx * c - dh * s;
        const rh = dx * s + dh * c;
        if (Math.abs(rx) <= (wall.holeW * 0.52) + pad && Math.abs(rh) <= (wall.holeH * 0.52) + pad) {
          return true;
        }
      }
      return false;
    }

    return true;
  }

  isSameFighterSilhouette(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (a.id && b.id && a.id === b.id) return true;
    if (a.img && b.img && a.img === b.img) return true;
    if (a.imgDataUrl && b.imgDataUrl && a.imgDataUrl === b.imgDataUrl) return true;
    return false;
  }

  evaluateFighterFitsWall(fighter, lane, wall) {
    if (!wall || !lane) return true;
    const ch = CHAR_STAND_H + (lane.jumpY || 0);
    if (wall.type === 'photo_silhouette') {
      // v14.3 ツイン並列実写シルエット壁：地上版＋天井無しジャンプ穴（上方向制限ゼロで多少ジャンプが遅れても抜けられる！）
      const tolX = wall.fitToleranceX || 54;
      const tolH = wall.fitToleranceH || 52;
      const tolAng = wall.fitToleranceAng || 0.50;
      const holes = (Array.isArray(wall.twinHoles) && wall.twinHoles.length > 0)
        ? wall.twinHoles
        : [{ fighter: wall.silhouetteFighter || this.p1Fighter, holeX: wall.holeX, holeCenterH: wall.holeCenterH, tiltRad: wall.tiltRad }];
      const matchedSlots = holes.filter((sl) => this.isSameFighterSilhouette(sl.fighter, fighter));
      const candidates = matchedSlots.length > 0 ? matchedSlots : holes;
      for (const sl of candidates) {
        const dx = Math.abs((lane.x || 0) - sl.holeX);
        const targetH = sl.holeCenterH ?? wall.holeCenterH;
        const angDiff = Math.abs(normalizeAngleDiff(lane.angle || 0, sl.tiltRad || 0));
        // ジャンプシルエット：天井ありフルシルエットで形を判別しつつ、ジャンプ頂点〜多少遅め(jumpY>=32)まで幅広く通過OK！
        const heightOk = wall.isJumpSilhouette
          ? (ch >= targetH - 42 && ch <= targetH + 54)
          : (Math.abs(ch - targetH) <= tolH);
        if (dx <= tolX && heightOk && angDiff <= tolAng) return true;
      }
      return false;
    }
    const pts = this.getFighterWorldPoints(fighter, lane.x, ch, lane.angle || 0, CHAR_RADIUS);
    let insideCount = 0;
    for (const pt of pts) {
      if (this.isPointInsideCutout(pt.x, pt.h, wall, 16)) {
        insideCount++;
      }
    }
    // 88%以上の頂点が穴に収まっていれば「気持ちよくフィット通過！」（シビアすぎない難易度）
    return insideCount >= Math.ceil(pts.length * 0.88);
  }

  getCurrentSpeedLevel() {
    const bestPassed = Math.max(this.lanes.p1.passed || 0, this.lanes.p2.passed || 0);
    return Math.min(6, Math.floor(bestPassed / 5));
  }

  computeStepSpeedZ(level = this.getCurrentSpeedLevel()) {
    // v14.1: 旧「爆速」水準(0.00795)をデフォルト基準とし、5回成功ごとに一定間隔(+0.00160ずつ)で段階スピードアップ！
    const clampedLv = Math.max(0, Math.min(6, level));
    return 0.00795 + clampedLv * 0.00160;
  }

  spawnNextWall() {
    this.wallIndex++;
    this._silhouetteWallCache?.clear();
    const slim1 = this.findSlimmestAngle(this.p1Fighter);
    const slim2 = this.findSlimmestAngle(this.p2Fighter);
    const reqW = Math.max(76, Math.max(slim1.minWidth, slim2.minWidth));

    // v14.0: 5回成功ごとの段階スピードアップを検知して演出＆速度更新！
    const nextLv = this.getCurrentSpeedLevel();
    if (nextLv > this.speedLevel) {
      this.speedLevel = nextLv;
      const nowMs = performance.now();
      this.speedUpFlashAt = nowMs;
      this.verbFlash = { text: `SPEED UP! Lv.${nextLv + 1}`, born: nowMs, dur: 1180 };
      playSE('confirm_big', 0.92);
      playComboChime(nextLv + 3, 0.55);
      this.callbacks.onTurn?.(`スピードアップ!! Lv.${nextLv + 1} 突入!!`);
    }

    // v14.5 出題コース（ミックス段階複合化 / シルエット祭り / ハードル＆サメ）に応じたプール！
    let type;
    if (this.courseMode === 'silhouette') {
      type = 'photo_silhouette';
    } else if (this.courseMode === 'action') {
      if (this.wallIndex === 1) {
        type = this.rng() < 0.5 ? 'double_hurdle' : 'shark_hurdle_combo';
      } else {
        // ハードル＆サメ祭り：3連続ハードル＆サメ×ハードル複合コンボが高密度に出現！
        const actionPool = [
          'triple_hurdle', 'triple_hurdle',
          'shark_hurdle_combo', 'shark_hurdle_combo',
          'double_hurdle', 'shark_fin', 'low_bar'
        ];
        type = actionPool[Math.floor(this.rng() * actionPool.length)];
      }
    } else if (this.wallIndex === 1) {
      type = this.rng() < 0.5 ? 'tall_slot' : 'low_bar';
    } else if (this.wallIndex === 2) {
      type = 'photo_silhouette';
    } else {
      // v15.0 ミックス完全ランダム連続生成（クリア不可除外バリデータ付き！）
      // 全7種ギミック（人型シルエット地上＆ジャンプ・地上四角穴・天井四角穴・端スリム穴・床貫通斜めゲート・ハードル・サメ）
      // をスピードLvに応じて単発〜3連コンボまで完全ランダムに組み合わせる！
      const allSingles = [
        'photo_silhouette', 'tall_slot', 'jump_slot', 'corner_gap', 'tilted_slot', 'low_bar', 'shark_fin'
      ];
      const rRoll = this.rng();
      const comboChance = this.speedLevel === 0 ? 0.30 : (this.speedLevel === 1 ? 0.58 : (this.speedLevel === 2 ? 0.80 : 0.90));
      if (rRoll < comboChance) {
        type = 'wall_action_combo';
      } else {
        type = allSingles[Math.floor(this.rng() * allSingles.length)];
      }
    }

    // v14.0: 赤・黄・水色の3色からランダム選択！（キャンディロールハードルも3色ランダム！）
    const pickRandomPalette = () => WALL_PALETTES[Math.floor(this.rng() * WALL_PALETTES.length)];
    const pal = pickRandomPalette();
    const pal2 = pickRandomPalette();

    const baseSpeedZ = this.computeStepSpeedZ(this.speedLevel);
    const tighten = Math.min(12, this.speedLevel * 2.0);
    // v14.5: ミックスもLv上昇で段階的に出現距離を短縮しテンポUP！
    const spawnZ = this.courseMode === 'silhouette'
      ? 1.46
      : (this.courseMode === 'action'
          ? 1.48
          : Math.max(1.46, WALL_SPAWN_Z - this.speedLevel * 0.06));

    const wall = {
      num: this.wallIndex,
      type,
      z: spawnZ,
      speedZ: baseSpeedZ,
      speedLevel: this.speedLevel,
      palette: pal,
      palette2: pal2,
      resolved: false,
      resolved2: false,
      hurdleGapZ: 0,
      seqItems: null,
      isJumpSilhouette: false,
      sharkMode: 'patrol',
      sharkDir: this.rng() < 0.5 ? 1 : -1,
      sharkPhase0: this.rng() * Math.PI * 2,
      splatsOnWall: [],
      // 穴パラメータ（タイプ別：少し大きめの穴でシビアすぎない難易度）
      holeX: 0,
      holeW: 150,
      holeTop: 224,
      barH: 56,
      archBaseH: 48,
      archCenterH: 108,
      archR: 92,
      holeCenterH: 96,
      holeH: 196,
      tiltRad: 0,
      silhouetteFighter: null,
      fitToleranceX: 54,
      fitToleranceH: 52,
      fitToleranceAng: 0.50,
      // CPU目標
      cpuTargetX: 0,
      cpuTargetAng: 0,
      cpuNeedsJump: false,
      cpuJumpZ: 0.16,
      cpuJumped: false,
      cpuJumped2: false,
      hintText: ''
    };

    // リズムよく着地→即再ジャンプできる安全な連発間隔（actionコースは少しタイトに高密度化！）
    const rhythmFrames = this.courseMode === 'action'
      ? Math.max(38, 41 - this.speedLevel * 0.4)
      : Math.max(41, 45 - this.speedLevel * 0.5);
    const safeComboGapZ = Math.max(0.35, Math.min(0.60, baseSpeedZ * rhythmFrames));

    if (type === 'photo_silhouette') {
      // v14.7 ツイン並列シルエット壁：360°全方向（45°×8）ランダム＋ジャンプシルエット穴！
      const p1OnLeft = this.rng() < 0.5;
      const leftX = Math.round(-115 + (this.rng() - 0.5) * 22);
      const rightX = Math.round(115 + (this.rng() - 0.5) * 22);
      const p1Tilt = FULL_360_SNAP_ANGLES[Math.floor(this.rng() * FULL_360_SNAP_ANGLES.length)];
      const p2Tilt = FULL_360_SNAP_ANGLES[Math.floor(this.rng() * FULL_360_SNAP_ANGLES.length)];
      // 天井無しジャンプ穴の出現率：シルエット祭りは50%、ミックスは38%
      const jumpProb = this.courseMode === 'silhouette' ? 0.50 : 0.38;
      const isJumpSil = (this.wallIndex >= 2) && (this.rng() < jumpProb);
      const targetCenterH = isJumpSil ? (CHAR_STAND_H + 74) : (CHAR_STAND_H + 4);
      wall.isJumpSilhouette = isJumpSil;

      const p1Slot = {
        owner: 'p1',
        fighter: this.p1Fighter,
        holeX: p1OnLeft ? leftX : rightX,
        holeCenterH: targetCenterH,
        tiltRad: p1Tilt
      };
      const p2Slot = {
        owner: 'p2',
        fighter: this.p2Fighter,
        holeX: p1OnLeft ? rightX : leftX,
        holeCenterH: targetCenterH,
        tiltRad: p2Tilt
      };
      wall.twinHoles = p1OnLeft ? [p1Slot, p2Slot] : [p2Slot, p1Slot];
      wall.silhouetteFighter = this.p1Fighter;
      wall.tiltRad = p1Slot.tiltRad;
      wall.holeX = p1Slot.holeX;
      wall.holeCenterH = targetCenterH;
      wall.holeW = Math.max(122, Math.round(reqW + 46));
      wall.holeH = 148;
      wall.fitToleranceX = Math.max(46, 56 - tighten * 0.4);
      wall.fitToleranceH = 52;
      wall.fitToleranceAng = 0.48;
      wall.hintText = isJumpSil
        ? 'ジャンプシルエット！45°回転＆タップジャンプで飛び込め！'
        : '2つの白枠シルエットから自分のポーズを見極めてフィット！';
      wall.cpuTargetX = p2Slot.holeX + (this.rng() - 0.5) * 14;
      wall.cpuTargetAng = p2Slot.tiltRad + (this.rng() - 0.5) * 0.14;
      wall.cpuNeedsJump = isJumpSil;
      wall.cpuJumpZ = isJumpSil ? Math.max(0.14, baseSpeedZ * 19) : 0.16;
    } else if (type === 'tall_slot') {
      wall.holeW = Math.max(126, Math.min(176, Math.round(reqW + 66 - tighten)));
      wall.holeX = Math.round((this.rng() - 0.5) * 236);
      wall.holeTop = 132; // v14.5 地上四角穴：ジャンプ無しで越えられるキャラ身長フィット高さ！
      wall.hintText = '左右ドラッグでスリットを通れ！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.18;
    } else if (type === 'jump_slot') {
      // v14.6 天井四角穴：地上四角穴と完全に同じサイズ（幅holeW × 高さ132）をジャンプ頂点付近（74..206）に配置！
      wall.holeW = Math.max(126, Math.min(176, Math.round(reqW + 66 - tighten)));
      wall.holeX = Math.round((this.rng() - 0.5) * 224);
      wall.holeBottom = 74;
      wall.holeTop = 74 + 132; // 206（地上四角穴と完全同一高さ132！）
      wall.hintText = 'ジャンプで天井四角穴へ飛び込め！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 20;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.15;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = Math.max(0.14, baseSpeedZ * 19);
    } else if (type === 'low_bar') {
      wall.barH = Math.round(54 + Math.min(10, this.speedLevel * 1.8));
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = 'タイミングよくジャンプでハードルを飛び越えろ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 160);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.06;
    } else if (type === 'double_hurdle') {
      wall.barH = Math.round(52 + Math.min(9, this.speedLevel * 1.6));
      wall.hurdleGapZ = safeComboGapZ;
      wall.seqItems = [
        { kind: 'hurdle', offsetZ: 0, palette: pal, resolved: false, cpuJumped: false },
        { kind: 'hurdle', offsetZ: safeComboGapZ, palette: pal2, resolved: false, cpuJumped: false }
      ];
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = '2連ハードル！リズムよくジャンプ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 140);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.05;
    } else if (type === 'triple_hurdle') {
      // v14.3 ハードル＆サメ祭り専用：3連続キャンディロールハードル！
      const pal3 = pickRandomPalette();
      wall.barH = Math.round(52 + Math.min(9, this.speedLevel * 1.5));
      wall.hurdleGapZ = safeComboGapZ;
      wall.seqItems = [
        { kind: 'hurdle', offsetZ: 0, palette: pal, resolved: false, cpuJumped: false },
        { kind: 'hurdle', offsetZ: safeComboGapZ, palette: pal2, resolved: false, cpuJumped: false },
        { kind: 'hurdle', offsetZ: safeComboGapZ * 2, palette: pal3, resolved: false, cpuJumped: false }
      ];
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = '3連ハードル！テンポよく3連続ジャンプ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 140);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.05;
    } else if (type === 'shark_hurdle_combo') {
      // v14.3 ハードル＆サメ祭り専用：サメ＆ハードル2連続（5枚目以降は確率で3連続ハイブリッドも出現！）
      const sharkFirst = this.rng() < 0.5;
      const isTripleHybrid = this.wallIndex >= 5 && this.rng() < 0.35;
      const pal3 = pickRandomPalette();
      wall.barH = Math.round(52 + Math.min(9, this.speedLevel * 1.5));
      wall.hurdleGapZ = safeComboGapZ;
      const mkShark = (offZ) => ({
        kind: 'shark',
        offsetZ: offZ,
        palette: pal,
        sharkDir: this.rng() < 0.5 ? 1 : -1,
        sharkPhase0: this.rng() * Math.PI * 2,
        resolved: false,
        cpuJumped: false
      });
      const mkHurdle = (offZ, p) => ({
        kind: 'hurdle',
        offsetZ: offZ,
        palette: p,
        resolved: false,
        cpuJumped: false
      });
      if (isTripleHybrid) {
        wall.seqItems = sharkFirst
          ? [mkShark(0), mkHurdle(safeComboGapZ, pal2), mkShark(safeComboGapZ * 2)]
          : [mkHurdle(0, pal), mkShark(safeComboGapZ), mkHurdle(safeComboGapZ * 2, pal3)];
      } else {
        wall.seqItems = sharkFirst
          ? [mkShark(0), mkHurdle(safeComboGapZ, pal2)]
          : [mkHurdle(0, pal), mkShark(safeComboGapZ)];
      }
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = 'サメ＆ハードル連続コンボ！リズムよく飛び越えろ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 140);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.05;
    } else if (type === 'wall_action_combo') {
      // v15.0 完全ランダム複合コンボ生成器（全ギミック横断＋クリア不可組み合わせ自動除外＆安全間隔計算！）
      const comboLen = (this.speedLevel >= 2 && this.rng() < (this.speedLevel >= 3 ? 0.52 : 0.34)) ? 3 : 2;
      const wallSubKinds = ['photo_silhouette', 'photo_silhouette_jump', 'tall_slot', 'jump_slot', 'corner_gap', 'tilted_slot'];
      const actionSubKinds = ['hurdle', 'shark'];
      const allPartKinds = [...actionSubKinds, ...wallSubKinds];

      // クリア不可除外ルール：
      // 1) 「壁 → 壁」の直結は後ろの穴が視認困難＆回転2連で理不尽になりやすいため禁止（必ず間にポール/サメを挟むか、壁は最大1枚！）
      // 2) 少なくとも1つは特徴的な組み合わせにし、完全ランダムで多彩な並びを生成！
      const chosenKinds = [];
      let wallCount = 0;
      for (let idx = 0; idx < comboLen; idx++) {
        const prev = idx > 0 ? chosenKinds[idx - 1] : null;
        const prevIsWall = prev && wallSubKinds.includes(prev);
        const allowWall = !prevIsWall && wallCount < 1;
        const pool = allowWall ? allPartKinds : actionSubKinds;
        const picked = pool[Math.floor(this.rng() * pool.length)];
        chosenKinds.push(picked);
        if (wallSubKinds.includes(picked)) wallCount++;
      }

      wall.barH = Math.round(52 + Math.min(9, this.speedLevel * 1.5));

      const buildSubWallSpec = (subKindRaw, seqIdx) => {
        const isJumpSil = subKindRaw === 'photo_silhouette_jump';
        const subKind = isJumpSil ? 'photo_silhouette' : subKindRaw;
        const subPal = pickRandomPalette();
        const subWall = {
          num: this.wallIndex * 100 + seqIdx + 1,
          type: subKind,
          palette: subPal,
          holeX: 0,
          holeW: Math.max(128, Math.min(174, Math.round(reqW + 66 - tighten))),
          holeBottom: 0,
          holeTop: 132,
          holeCenterH: 58,
          holeH: 148,
          tiltRad: 0,
          isJumpSilhouette: isJumpSil,
          twinHoles: null,
          fitToleranceX: Math.max(46, 56 - tighten * 0.4),
          fitToleranceH: 52,
          fitToleranceAng: 0.48,
          splatsOnWall: []
        };
        let subCpuX = 0;
        let subCpuAng = 0;
        let subCpuJump = false;
        if (subKind === 'photo_silhouette') {
          const p1OnLeft = this.rng() < 0.5;
          const leftX = Math.round(-115 + (this.rng() - 0.5) * 22);
          const rightX = Math.round(115 + (this.rng() - 0.5) * 22);
          const p1Tilt = FULL_360_SNAP_ANGLES[Math.floor(this.rng() * FULL_360_SNAP_ANGLES.length)];
          const p2Tilt = FULL_360_SNAP_ANGLES[Math.floor(this.rng() * FULL_360_SNAP_ANGLES.length)];
          const cH = isJumpSil ? (CHAR_STAND_H + 74) : (CHAR_STAND_H + 4);
          const p1Slot = { owner: 'p1', fighter: this.p1Fighter, holeX: p1OnLeft ? leftX : rightX, holeCenterH: cH, tiltRad: p1Tilt };
          const p2Slot = { owner: 'p2', fighter: this.p2Fighter, holeX: p1OnLeft ? rightX : leftX, holeCenterH: cH, tiltRad: p2Tilt };
          subWall.twinHoles = p1OnLeft ? [p1Slot, p2Slot] : [p2Slot, p1Slot];
          subWall.silhouetteFighter = this.p1Fighter;
          subWall.holeX = p1Slot.holeX;
          subWall.tiltRad = p1Slot.tiltRad;
          subWall.holeCenterH = cH;
          subWall.holeW = Math.max(122, Math.round(reqW + 46));
          subWall.holeH = 148;
          subCpuX = p2Slot.holeX + (this.rng() - 0.5) * 14;
          subCpuAng = p2Slot.tiltRad + (this.rng() - 0.5) * 0.14;
          subCpuJump = isJumpSil;
        } else if (subKind === 'jump_slot') {
          subWall.holeW = Math.max(126, Math.min(176, Math.round(reqW + 66 - tighten)));
          subWall.holeX = Math.round((this.rng() - 0.5) * 220);
          subWall.holeBottom = 74;
          subWall.holeTop = 206;
          subCpuX = subWall.holeX + (this.rng() - 0.5) * 20;
          subCpuAng = slim2.bestAng;
          subCpuJump = true;
        } else if (subKind === 'tilted_slot') {
          const tiltedSnapAngles = [-Math.PI / 4, Math.PI / 4];
          subWall.tiltRad = tiltedSnapAngles[Math.floor(this.rng() * tiltedSnapAngles.length)];
          subWall.holeW = Math.max(118, Math.min(136, Math.round(reqW + 50 - tighten * 0.5)));
          subWall.holeH = 148;
          subWall.holeCenterH = 58;
          const minX = subWall.tiltRad < 0 ? -125 : -85;
          const maxX = subWall.tiltRad < 0 ? 85 : 125;
          subWall.holeX = Math.round(minX + this.rng() * (maxX - minX));
          subCpuX = subWall.holeX + (this.rng() - 0.5) * 20;
          subCpuAng = subWall.tiltRad + (this.rng() - 0.5) * 0.14;
        } else if (subKind === 'corner_gap') {
          const side = this.rng() > 0.5 ? 1 : -1;
          subWall.holeX = side * Math.round(RUNWAY_HALF_W - subWall.holeW * 0.5 - 10);
          subWall.holeTop = 132;
          subCpuX = subWall.holeX + (this.rng() - 0.5) * 18;
          subCpuAng = slim2.bestAng;
        } else {
          subWall.holeX = Math.round((this.rng() - 0.5) * 224);
          subWall.holeTop = 132;
          subCpuX = subWall.holeX + (this.rng() - 0.5) * 18;
          subCpuAng = slim2.bestAng;
        }
        return { subWall, subCpuX, subCpuAng, subCpuJump };
      };

      const isAirborneKind = (k) => k === 'hurdle' || k === 'shark' || k === 'jump_slot' || k === 'photo_silhouette_jump';
      const computeSafeGapZ = (prevK, nextK) => {
        if (wallSubKinds.includes(nextK)) {
          // 後ろが壁（特に回転やジャンプを伴う壁）なら着地＋位置・角度合わせに十分な安全猶予を確保！
          const isComplex = nextK === 'photo_silhouette' || nextK === 'photo_silhouette_jump' || nextK === 'tilted_slot';
          return Math.max(0.72, Math.min(1.06, baseSpeedZ * (isComplex ? 88 : 74)));
        }
        if (wallSubKinds.includes(prevK)) {
          // 壁の直後にポール／サメ：後ろが透けて見える＆壁抜け直後に着地→再ジャンプできる適正距離！
          const prevAir = isAirborneKind(prevK);
          return Math.max(prevAir ? 0.54 : 0.48, Math.min(0.76, baseSpeedZ * (prevAir ? 58 : 50)));
        }
        // ポール／サメ連続：着地＋再ジャンプできる爽快リズム間隔（最低0.55秒以上のクリア保証）
        return Math.max(0.36, Math.min(0.62, safeComboGapZ));
      };

      const seqItems = [];
      let accZ = 0;
      let firstWallSpec = null;
      let firstWallCpuX = Math.round((this.rng() - 0.5) * 140);
      let firstWallCpuAng = 0;
      for (let idx = 0; idx < chosenKinds.length; idx++) {
        const k = chosenKinds[idx];
        if (idx > 0) accZ += computeSafeGapZ(chosenKinds[idx - 1], k);
        if (k === 'shark') {
          seqItems.push({
            kind: 'shark',
            offsetZ: accZ,
            palette: pickRandomPalette(),
            sharkDir: this.rng() < 0.5 ? 1 : -1,
            sharkPhase0: this.rng() * Math.PI * 2,
            resolved: false,
            cpuJumped: false
          });
        } else if (k === 'hurdle') {
          seqItems.push({
            kind: 'hurdle',
            offsetZ: accZ,
            palette: pickRandomPalette(),
            resolved: false,
            cpuJumped: false
          });
        } else {
          const built = buildSubWallSpec(k, idx);
          if (!firstWallSpec) {
            firstWallSpec = built.subWall;
            firstWallCpuX = built.subCpuX;
            firstWallCpuAng = built.subCpuAng;
          }
          seqItems.push({
            kind: 'wall',
            offsetZ: accZ,
            wallSpec: built.subWall,
            cpuTargetX: built.subCpuX,
            cpuTargetAng: built.subCpuAng,
            cpuNeedsJump: built.subCpuJump,
            resolved: false,
            cpuJumped: false
          });
        }
      }

      wall.seqItems = seqItems;
      wall.hurdleGapZ = seqItems.length > 1 ? seqItems[1].offsetZ : 0.48;
      wall.cpuTargetX = firstWallCpuX;
      wall.cpuTargetAng = firstWallCpuAng;
      if (firstWallSpec) {
        wall.holeX = firstWallSpec.holeX;
        wall.holeW = firstWallSpec.holeW;
        wall.holeTop = firstWallSpec.holeTop;
        wall.tiltRad = firstWallSpec.tiltRad;
      } else {
        wall.holeX = 0;
        wall.holeW = RUNWAY_HALF_W * 2;
      }
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.15 + this.rng() * 0.04;
      wall.hintText = '複合ランダムコンボ！カベ抜け＆ジャンプを連続で決めろ！';
    } else if (type === 'shark_fin') {
      // v14.0 左右に動き続ける暗めリアルカラー3Dサメ背ビレハザード！
      wall.barH = Math.round(52 + Math.min(9, this.speedLevel * 1.5));
      wall.sharkMode = 'patrol';
      wall.sharkDir = this.rng() < 0.5 ? 1 : -1;
      wall.holeX = 0;
      wall.holeW = RUNWAY_HALF_W * 2;
      wall.hintText = 'サメが左右に動きながら迫る！ジャンプで飛び越えろ！';
      wall.cpuTargetX = Math.round((this.rng() - 0.5) * 150);
      wall.cpuTargetAng = 0;
      wall.cpuNeedsJump = true;
      wall.cpuJumpZ = 0.14 + this.rng() * 0.06;
    } else if (type === 'corner_gap') {
      const side = this.rng() > 0.5 ? 1 : -1;
      wall.holeW = Math.max(132, Math.min(176, Math.round(reqW + 68 - tighten)));
      wall.holeX = side * Math.round(RUNWAY_HALF_W - wall.holeW * 0.5 - 10);
      wall.holeTop = 132; // v14.5 地上四角穴：ジャンプ無しで越えられるキャラ身長フィット高さ！
      wall.hintText = side < 0 ? '左端の穴へ急いで駆け込め！' : '右端の穴へ急いで駆け込め！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = slim2.bestAng + (this.rng() - 0.5) * 0.2;
    } else {
      // v14.8 tilted_slot（地上接地面オープン斜めゲート）：床まで貫通して足元が引っかからない45°斜めトンネル！
      const tiltedSnapAngles = [-Math.PI / 4, Math.PI / 4];
      wall.tiltRad = tiltedSnapAngles[Math.floor(this.rng() * tiltedSnapAngles.length)];
      wall.holeW = Math.max(118, Math.min(136, Math.round(reqW + 50 - tighten * 0.5)));
      wall.holeH = 148;
      wall.holeCenterH = 58;
      const minX = wall.tiltRad < 0 ? -125 : -85;
      const maxX = wall.tiltRad < 0 ? 85 : 125;
      wall.holeX = Math.round(minX + this.rng() * (maxX - minX));
      wall.hintText = '45°回転で斜めゲートにフィット！';
      wall.cpuTargetX = wall.holeX + (this.rng() - 0.5) * 22;
      wall.cpuTargetAng = wall.tiltRad + (this.rng() - 0.5) * 0.16;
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
    const lowHeart = (this.lanes.p1.hearts <= 1 || this.lanes.p2.hearts <= 1) && (this.maxHearts > 1 || this.wallIndex >= 3);
    const highWave = this.wallIndex >= 8;
    if (lowHeart && highWave) setBgmIntensity('climax');
    else if (lowHeart || highWave) setBgmIntensity('tension');
    else setBgmIntensity('normal');
  }

  // 操作API（左右ドラッグ／キーボード移動 ＋ 双方向45°スナップ回転 ＋ 画面タップ／ボタン低空ジャンプ）
  moveLeft(key = this.myKey) { this.adjustLane(key, -24, 0); }
  moveRight(key = this.myKey) { this.adjustLane(key, 24, 0); }
  rotateByStep(dir, key = this.myKey) {
    if (this.paused || this.readyLocked || this.finished) return;
    const ln = this.lanes[key];
    if (!ln || ln.knockback) return;
    const step = ROTATE_STEP_RAD; // 45°刻み厳密スナップ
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

  jump(key = this.myKey, tapPt = null) {
    if (this.paused || this.readyLocked || this.finished) return false;
    const ln = this.lanes[key];
    if (!ln || ln.knockback) return false;
    const now = performance.now();
    if (ln.jumpY <= 4) {
      ln.jumpBufferUntil = 0;
      ln.jumpBufferTapPt = null;
      ln.jumpVy = JUMP_INIT_VY;
      ln.jumpY = Math.max(ln.jumpY, 1);
      playSE('jump', 0.72);
      this.spawnDeckDust(ln.x, 8);
      if (tapPt && Number.isFinite(tapPt.x) && Number.isFinite(tapPt.y)) {
        this.spawnTapJumpFx(tapPt.x, tapPt.y, key);
      }
      this.sendOnlinePose(key, true);
      return true;
    }
    // 3連ハードル＆複合コンボの爽快操作：着地直前120ms以内の入力を先行予約し、着地フレームで即ジャンプ！
    ln.jumpBufferUntil = now + 120;
    ln.jumpBufferTapPt = (tapPt && Number.isFinite(tapPt.x) && Number.isFinite(tapPt.y)) ? { x: tapPt.x, y: tapPt.y } : null;
    return false;
  }

  spawnTapJumpFx(screenX, screenY, key = 'p1') {
    const now = performance.now();
    this.tapJumpFx.push({
      x: screenX,
      y: screenY,
      color: key === 'p2' ? '#ff5ca8' : '#38d8ff',
      coreColor: '#ffffff',
      accentColor: '#ffe047',
      born: now,
      dur: 380
    });
    if (this.tapJumpFx.length > 8) this.tapJumpFx.shift();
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
    // Cloudflare Workers 無料枠最適化: 15Hz(66ms)へ間引きつつ回転・ジャンプ等の離散操作は即時送信
    if (force || nowTs - (this.lastPoseSentAt || 0) >= 66) {
      this.lastPoseSentAt = nowTs;
      this.net.send({
        kind: 'wh_pose',
        actor: key,
        x: Math.round(ln.x),
        y: Math.round(ln.x),
        jumpY: Math.round(ln.jumpY),
        angle: Number(ln.angle.toFixed(3))
      });
    }
  }

  onNetworkAction(data) {
    if (!data || typeof data !== 'object') return;
    const validActor = data.actor === 'p1' || data.actor === 'p2' ? data.actor : null;
    if (data.kind === 'wh_pose' && validActor && this.lanes[validActor]) {
      const ln = this.lanes[validActor];
      if (typeof data.x === 'number' && Number.isFinite(data.x)) {
        ln.x = Math.max(PLAYER_MIN_X - 40, Math.min(PLAYER_MAX_X + 40, data.x));
      } else if (typeof data.y === 'number' && Number.isFinite(data.y)) {
        ln.x = Math.max(PLAYER_MIN_X - 40, Math.min(PLAYER_MAX_X + 40, data.y));
      }
      ln.y = ln.x;
      if (typeof data.jumpY === 'number' && Number.isFinite(data.jumpY)) {
        ln.jumpY = Math.max(-420, Math.min(260, data.jumpY));
      }
      if (typeof data.angle === 'number' && Number.isFinite(data.angle)) {
        ln.angle = Math.max(-Math.PI * 8, Math.min(Math.PI * 8, data.angle));
      }
    }
    if (data.kind === 'emote' && validActor) {
      this.triggerEmote(validActor, String(data.icon || '').slice(0, 8), data.text, true);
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
      const now = performance.now();
      const makeDragEntry = (pt, targetKey) => ({
        pt,
        startPt: pt,
        startTime: now,
        targetKey,
        maxMovePx: 0,
        totalTravelPx: 0,
        hasDragged: false
      });
      if (e.touches) {
        this._lastTouchAt = now;
        if (e.cancelable) e.preventDefault();
        for (const t of Array.from(e.changedTouches || [])) {
          const pt = toLocalPt(t.clientX, t.clientY);
          const targetKey = pickTargetKey(pt);
          this.activeDrags.set(t.identifier, makeDragEntry(pt, targetKey));
        }
      } else {
        // PC右クリック（45°回転）や中クリックでドラッグ／ジャンプ誤爆しないよう左ボタンのみ受付
        if (e.button !== undefined && e.button !== 0) return;
        // スマホのタッチ直後にブラウザが発火する合成mousedownの二重判定を完全防止
        if (now - this._lastTouchAt < 420) return;
        const pt = toLocalPt(e.clientX, e.clientY);
        const targetKey = pickTargetKey(pt);
        this.activeDrags.set('mouse', makeDragEntry(pt, targetKey));
      }
      this.dragging = this.activeDrags.size > 0;
    };

    this.onMove = (e) => {
      if (this.paused || !this.activeDrags.size || this.readyLocked || this.finished) return;
      if (e.cancelable) e.preventDefault();
      const applyDrag = (st, pt) => {
        const stepDx = pt.x - st.pt.x;
        const stepDy = pt.y - st.pt.y;
        const stepDist = Math.hypot(stepDx, stepDy);
        st.totalTravelPx += stepDist;
        const distFromStart = Math.hypot(pt.x - st.startPt.x, pt.y - st.startPt.y);
        if (distFromStart > st.maxMovePx) st.maxMovePx = distFromStart;

        // v14.7 誤ジャンプ＆微ブレ防止：10px以内はタップ候補デッドゾーン（キャラ位置をズラさない）。
        // 10px超または累積移動14px超で即ドラッグモードへロックし、以降どれだけ戻しても絶対に誤ジャンプしない！
        if (!st.hasDragged) {
          if (st.maxMovePx <= TAP_DRAG_DEADZONE_PX && st.totalTravelPx <= TAP_MAX_TRAVEL_PX) {
            st.pt = pt;
            return;
          }
          st.hasDragged = true;
          const initDx = pt.x - st.startPt.x;
          st.pt = pt;
          const deckPxW = Math.max(160, (this.lastView?.deckHalfPx0 || 180) * 2);
          const worldDx = (initDx / deckPxW) * (RUNWAY_HALF_W * 2) * 1.15;
          this.adjustLane(st.targetKey, worldDx, 0);
          return;
        }

        st.pt = pt;
        const deckPxW = Math.max(160, (this.lastView?.deckHalfPx0 || 180) * 2);
        const worldDx = (stepDx / deckPxW) * (RUNWAY_HALF_W * 2) * 1.15;
        this.adjustLane(st.targetKey, worldDx, 0);
      };

      if (e.touches) {
        this._lastTouchAt = performance.now();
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

    const finishDrag = (idKey, isCancel = false) => {
      const st = this.activeDrags.get(idKey);
      this.activeDrags.delete(idKey);
      if (!st || isCancel || this.paused || this.readyLocked || this.finished) return;
      const elapsed = performance.now() - st.startTime;
      const hudGuardY = this.lastView?.hudSafeBottomPx || 84;
      // 厳格タップ判定：一度もドラッグ化せず・移動<=12px・累積<=14px・短時間<=230ms・HUD領域外のみジャンプ発動！
      const isCleanTap =
        !st.hasDragged &&
        st.maxMovePx <= TAP_MAX_MOVE_PX &&
        st.totalTravelPx <= TAP_MAX_TRAVEL_PX &&
        elapsed <= TAP_MAX_DURATION_MS &&
        st.startPt.y >= hudGuardY;
      if (isCleanTap) {
        this.jump(st.targetKey, st.startPt);
      }
    };

    this.onUp = (e) => {
      if (e?.changedTouches) {
        this._lastTouchAt = performance.now();
        for (const t of Array.from(e.changedTouches)) {
          finishDrag(t.identifier, false);
        }
      } else {
        finishDrag('mouse', false);
      }
      this.dragging = this.activeDrags.size > 0;
    };

    this.onCancel = (e) => {
      if (e?.changedTouches) {
        for (const t of Array.from(e.changedTouches)) {
          finishDrag(t.identifier, true);
        }
      } else {
        this.activeDrags.clear();
      }
      this.dragging = this.activeDrags.size > 0;
    };

    this.onWheel = (e) => {
      if (this.paused || this.readyLocked || this.finished) return;
      if (e.cancelable) e.preventDefault();
      if ((e.deltaY || 0) < 0) this.rotateLeft();
      else if ((e.deltaY || 0) > 0) this.rotateRight();
    };
    this.onContextMenu = (e) => {
      if (this.paused || this.readyLocked || this.finished) return;
      e.preventDefault();
      this.rotateRight();
    };

    this.canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
    window.addEventListener('touchmove', this.onMove, { passive: false });
    window.addEventListener('touchend', this.onUp);
    window.addEventListener('touchcancel', this.onCancel);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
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
    // 連発コンボ（2連・3連ハードル／サメ複合／壁複合）の2本目以降：直前ヒットで吹き飛び中なら2重ハート減少させない公正ガード！
    if (opts.isFollowupCombo && ln.knockback) return;
    const evalTarget = opts.evalWall || w;
    const cleanFit = this.evaluateFighterFitsWall(fighter, ln, evalTarget);
    const q = sanitizeFighterQuips(fighter.quips, key === 'p1' ? 0 : 1);
    const isSharkHit = opts.itemKind === 'shark' || w.type === 'shark_fin';

    if (cleanFit) {
      if (!opts.isIntermediateCombo) {
        ln.passed++;
      }
      ln.passPopAt = now;
      playSE('confirm_big', 0.88);
      playComboChime(ln.passed + (opts.comboStep || 0), 0.45);
      this.passFx.push({ worldX: ln.x, worldH: CHAR_STAND_H + ln.jumpY, born: now, dur: 480 });
      this.spawnWorldBurst(ln.x, CHAR_STAND_H + ln.jumpY, '#2ee6b8', 16);
      const passLabel = opts.isIntermediateCombo
        ? `${opts.comboStep || 1}本目OK!`
        : (opts.comboTotal >= 3 ? '3連クリア!!' : (opts.comboTotal === 2 ? '2連クリア!!' : `クリア!「${q.attack}」`));
      ln.balloon = { text: passLabel, col: '#1fd173', born: now };
      this.commandLog.record('WALL_PASS', key, { wall: w.num, type: w.type, step: opts.comboStep || 1 });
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
      this.spawnWorldBurst(ln.x, CHAR_STAND_H + ln.jumpY, isSharkHit ? '#38c9ff' : (w.palette?.front || '#ff47a3'), 20);
      battleShaderFX.triggerShockwave({
        normX: Math.max(0.15, Math.min(0.85, 0.5 + (ln.x / RUNWAY_HALF_W) * 0.36)),
        normY: 0.68,
        strength: 0.85,
        chroma: 0.92,
        rainbow: 0.55,
        durationMs: 360
      });
      if (!isSharkHit && !Array.isArray(w.seqItems)) {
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
      ln.balloon = { text: isSharkHit ? `ガブッ!「${q.hit}」` : `ドボン!「${q.hit}」`, col: '#0096e6', born: now };
      this.callbacks.onHighlight?.('clash', isSharkHit ? '② サメの背ビレに直撃!! プールへドボン!!' : '② 3Dカベに顔面激突!! プールへドボン!!', 190);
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
      if (ln.jumpBufferUntil > 0) ln.jumpBufferUntil += delta;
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
              ln.jumpBufferUntil = 0;
              ln.jumpBufferTapPt = null;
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
              if (ln.jumpBufferUntil > 0 && now <= ln.jumpBufferUntil && !this.readyLocked && !this.finished && !ln.knockback) {
                const bufTapPt = ln.jumpBufferTapPt;
                ln.jumpBufferUntil = 0;
                ln.jumpBufferTapPt = null;
                this.jump(key, bufTapPt);
              } else if (now > (ln.jumpBufferUntil || 0)) {
                ln.jumpBufferUntil = 0;
                ln.jumpBufferTapPt = null;
              }
            }
          }
        }

        // 迫り来る3D壁の進行
        if (this.currentWall) {
          const w = this.currentWall;
          w.z -= w.speedZ * dtScale;

          // CPU AI（ランウェイ上で実際に左右移動・360°最短回転・連発ジャンプして見せる！難易度別スピード）
          if (!this.isOnline && !this.isLocal2P && !this.lanes.p2.knockback) {
            const l2 = this.lanes.p2;
            const cpuProf = this.getCpuDifficultyProfile();
            const activeSeq = (Array.isArray(w.seqItems) && w.seqItems.length > 0)
              ? (w.seqItems.find((it) => !it.resolved) || w.seqItems[w.seqItems.length - 1])
              : null;
            const desiredX = (activeSeq && activeSeq.kind === 'wall' && typeof activeSeq.cpuTargetX === 'number')
              ? activeSeq.cpuTargetX
              : w.cpuTargetX;
            const desiredAng = (activeSeq && activeSeq.kind === 'wall' && typeof activeSeq.cpuTargetAng === 'number')
              ? activeSeq.cpuTargetAng
              : w.cpuTargetAng;
            const dx = desiredX - l2.x;
            l2.x += dx * Math.min(0.24, cpuProf.moveLerp * dtScale);
            l2.x = Math.max(PLAYER_MIN_X, Math.min(PLAYER_MAX_X, l2.x));
            l2.y = l2.x;
            const angDelta = normalizeAngleDiff(desiredAng, l2.angle);
            l2.angle += angDelta * Math.min(0.32, cpuProf.angLerp * 1.15 * dtScale);
            if (Array.isArray(w.seqItems) && w.seqItems.length > 0) {
              for (const it of w.seqItems) {
                const iz = w.z + it.offsetZ;
                const needsJ = it.kind === 'wall' ? Boolean(it.cpuNeedsJump) : true;
                if (needsJ && !it.cpuJumped && iz <= w.cpuJumpZ && iz > -0.02 && l2.jumpY <= 2) {
                  it.cpuJumped = true;
                  this.jump('p2');
                  break;
                }
              }
            } else if (w.cpuNeedsJump && !w.cpuJumped && w.z <= w.cpuJumpZ && l2.jumpY <= 2) {
              w.cpuJumped = true;
              this.jump('p2');
            }
          }

          const checkHeartOutcome = () => {
            const p1Dead = this.lanes.p1.hearts <= 0;
            const p2Dead = this.lanes.p2.hearts <= 0;
            if (p1Dead && p2Dead) {
              // 同時ミス → サドンデス延長演出 ⇒ 仕切り直し READY... GO!
              this.startSuddenDeathExtension(now);
            } else if (p1Dead || p2Dead) {
              if (!this.finishTimer) {
                this.finishTimer = this.timers.setTimeout(() => {
                  if (this.running) this.finishMatch();
                }, 760);
              }
            }
          };

          // 連発コンボ（2連・3連ハードル／サメ複合／壁＋アクション複合）は各アイテムの到達ごとに順次判定！
          if (Array.isArray(w.seqItems) && w.seqItems.length > 0) {
            const totalItems = w.seqItems.length;
            for (let idx = 0; idx < totalItems; idx++) {
              const it = w.seqItems[idx];
              if (it.resolved || this.suddenDeathSeq) continue;
              if ((w.z + it.offsetZ) <= 0.015) {
                it.resolved = true;
                if (idx === 0) w.resolved = true;
                if (idx === 1) w.resolved2 = true;
                const evalWall = it.kind === 'wall'
                  ? it.wallSpec
                  : { type: it.kind === 'shark' ? 'shark_fin' : 'low_bar', barH: w.barH };
                const passOpts = {
                  isIntermediateCombo: idx < totalItems - 1,
                  isFollowupCombo: idx > 0,
                  comboStep: idx + 1,
                  comboTotal: totalItems,
                  itemKind: it.kind,
                  evalWall
                };
                this.evaluateWallPass('p1', this.p1Fighter, now, passOpts);
                this.evaluateWallPass('p2', this.p2Fighter, now, passOpts);
                checkHeartOutcome();
              }
            }
          } else if (!w.resolved && w.z <= 0.015) {
            w.resolved = true;
            this.evaluateWallPass('p1', this.p1Fighter, now);
            this.evaluateWallPass('p2', this.p2Fighter, now);
            checkHeartOutcome();
          }

          // カメラを通り過ぎたら次の壁へ！（ミックスもLv上昇に応じて徐々に間隔を詰めて高密度化！）
          const maxOffZ = (Array.isArray(w.seqItems) && w.seqItems.length > 0)
            ? w.seqItems[w.seqItems.length - 1].offsetZ
            : (w.type === 'double_hurdle' ? w.hurdleGapZ : 0);
          const tailZ = w.z + maxOffZ;
          const nextTriggerZ = (this.courseMode === 'silhouette' || this.courseMode === 'action')
            ? -0.11
            : Math.min(-0.12, -0.32 + this.speedLevel * 0.07);
          if (tailZ < nextTriggerZ && !this.finished && !this.suddenDeathSeq) {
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
      funnyAward: `しょうがいパニック耐久王：${winnerName}（突破 ${Math.max(l1.passed, l2.passed)}枚 / 残♡${winnerHearts}）`,
      wallsPassed: this.lanes[this.myKey]?.passed || l1.passed,
      myHearts: this.lanes[this.myKey]?.hearts ?? l1.hearts,
      maxHearts: this.maxHearts || 3,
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

    // 3. 木製デッキの厚み側面＆水面へ落ちるソフトな水影（奥のトイブロック・トンネルまでしっかり伸びる！）
    const farL = this.project(-RUNWAY_HALF_W, 0, RUNWAY_FAR_Z, view);
    const farR = this.project(RUNWAY_HALF_W, 0, RUNWAY_FAR_Z, view);
    const nearL = this.project(-RUNWAY_HALF_W, 0, -0.22, view);
    const nearR = this.project(RUNWAY_HALF_W, 0, -0.22, view);
    const nearLBot = this.project(-RUNWAY_HALF_W, -32, -0.22, view);
    const nearRBot = this.project(RUNWAY_HALF_W, -32, -0.22, view);
    const farLBot = this.project(-RUNWAY_HALF_W, -32, RUNWAY_FAR_Z, view);
    const farRBot = this.project(RUNWAY_HALF_W, -32, RUNWAY_FAR_Z, view);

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
      const pFar = this.project(wx, 0, RUNWAY_FAR_Z, view);
      const pNear = this.project(wx, 0, -0.22, view);
      ctx.beginPath();
      ctx.moveTo(pFar.x, pFar.y);
      ctx.lineTo(pNear.x, pNear.y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(138, 86, 42, 0.14)';
    for (const zMark of [1.18, 0.90, 0.62, 0.34, 0.14]) {
      const ml = this.project(-RUNWAY_HALF_W, 0, zMark, view);
      const mr = this.project(RUNWAY_HALF_W, 0, zMark, view);
      ctx.beginPath();
      ctx.moveTo(ml.x, ml.y);
      ctx.lineTo(mr.x, mr.y);
      ctx.stroke();
    }

    // プレイヤー立ち位置ライン（z = 0）をクリーンな白ラインで控えめに表示
    const plL = this.project(-RUNWAY_HALF_W + 4, 0, 0, view);
    const plR = this.project(RUNWAY_HALF_W - 4, 0, 0, view);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.86)';
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(plL.x, plL.y);
    ctx.lineTo(plR.x, plR.y);
    ctx.stroke();
    ctx.restore();

    // 5. 案Bトイボックス風・カラフルな両脇ガイドレール（赤・黄・水色の3Dパイプ＆支柱！）
    const railColors = ['#ff6b7a', '#ffd54f', '#4fc3f7'];
    const railSegs = 6;
    for (const side of [-1, 1]) {
      const wx = side * (RUNWAY_HALF_W + 5);
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < railSegs; i++) {
        const z0 = RUNWAY_FAR_Z - (RUNWAY_FAR_Z + 0.22) * (i / railSegs);
        const z1 = RUNWAY_FAR_Z - (RUNWAY_FAR_Z + 0.22) * ((i + 1) / railSegs);
        const p0 = this.project(wx, 12, z0, view);
        const p1 = this.project(wx, 12, z1, view);
        const avgP = (p0.p + p1.p) * 0.5;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(4, 10.5 * avgP);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
        ctx.strokeStyle = railColors[(i + (side > 0 ? 1 : 0)) % railColors.length];
        ctx.lineWidth = Math.max(2.5, 6.8 * avgP);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. 奥の番組セット「案B トイブロック星アーチトンネルゲート」（背面・暗いトンネル穴込み）
    this.drawTunnelGate(ctx, view, now, false);
  }

  getTunnelGateRect(view) {
    const tL = this.project(-RUNWAY_HALF_W, 0, TUNNEL_Z, view);
    const tR = this.project(RUNWAY_HALF_W, 0, TUNNEL_Z, view);
    const runwayW = Math.max(96, tR.x - tL.x);
    const gateImg = getWallHoleAsset('tunnel_gate');
    const aspect = gateImg && gateImg.naturalWidth > 0 ? (gateImg.naturalHeight / gateImg.naturalWidth) : 0.72;
    // 画像内のトンネル穴幅（約48%）がランウェイ幅とピタッと一致するサイズに自動フィット！
    const gateW = runwayW / 0.48;
    const gateH = gateW * aspect;
    const gateX = view.vpX - gateW * 0.5;
    const gateY = tL.y - gateH + Math.max(3, gateH * 0.025);
    return { x: gateX, y: gateY, w: gateW, h: gateH, baseY: tL.y, innerLeft: tL.x, innerRight: tR.x };
  }

  drawTunnelGate(ctx, view, now, foregroundOnly = false) {
    const rect = this.getTunnelGateRect(view);
    const img = getWallHoleAsset(foregroundOnly ? 'tunnel_gate_fg' : 'tunnel_gate');
    ctx.save();
    if (img) {
      ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
    } else if (!foregroundOnly) {
      // Nodeテスト／画像ロード前フォールバック：赤黄水トイブロック星アーチトンネル
      ctx.fillStyle = '#ff4757';
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.fillStyle = '#140c24';
      ctx.beginPath();
      ctx.arc(view.vpX, rect.baseY, (rect.innerRight - rect.innerLeft) * 0.5, Math.PI, 0);
      ctx.lineTo(rect.innerRight, rect.baseY);
      ctx.lineTo(rect.innerLeft, rect.baseY);
      ctx.closePath();
      ctx.fill();
    }
    // 5回成功ごとのスピードアップ時：トンネルの星アーチ周りがキラキラ祝福発光！
    if (foregroundOnly && this.speedUpFlashAt && now - this.speedUpFlashAt < 1100) {
      const p = (now - this.speedUpFlashAt) / 1100;
      const glowAlpha = Math.sin(p * Math.PI) * 0.65;
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(255, 232, 92, ${glowAlpha.toFixed(3)})`;
      ctx.lineWidth = Math.max(4, rect.w * 0.028);
      ctx.beginPath();
      ctx.arc(view.vpX, rect.baseY - rect.h * 0.14, (rect.innerRight - rect.innerLeft) * 0.56, Math.PI, 0);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 実写シルエット壁用の高精細くり抜きキャンバスをキャッシュ生成する。
   * v14.2 案A：1P・2Pの実写ポーズ穴を左右並列にくり抜き、両方とも純白の太線縁取り（白枠固定）で仕上げる！
   */
  getPhotoSilhouetteWallCanvases(wall, _fitsNow, view) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const aspectBucket = view ? Math.round((view.wallPxH0 / Math.max(1, view.deckHalfPx0 * 2)) * 100) : 100;
    const cacheKey = `${wall.num}:${aspectBucket}`;
    if (this._silhouetteWallCache?.has(cacheKey)) {
      return this._silhouetteWallCache.get(cacheKey);
    }

    const W = 512;
    const H = 288;
    const pal = wall.palette;
    const holes = (Array.isArray(wall.twinHoles) && wall.twinHoles.length > 0)
      ? wall.twinHoles
      : [{ fighter: wall.silhouetteFighter || this.p1Fighter, holeX: wall.holeX, holeCenterH: wall.holeCenterH, tiltRad: wall.tiltRad }];

    // 縦長スマホでもPC横でも「キャラと完全1:1正方形比率」になるよう壁アスペクト比で横スケールを厳密補正！
    // v14.0/v14.2: 実写シルエットより少し大きめ（全周均等膨張）＆全周均一の太線白縁取り（白枠固定）！
    const wallHOverW = view ? (view.wallPxH0 / Math.max(1, view.deckHalfPx0 * 2)) : (H / W);
    const silH = ((CHAR_RADIUS * 2.1 * 1.38) / WALL_HEIGHT) * H;
    const silW = silH * wallHOverW * (W / H);

    const drawSingleCutout = (g, slot, ox = 0, oy = 0) => {
      const drawable = getFighterDrawable(slot.fighter || this.p1Fighter, false);
      const cx = ((slot.holeX + RUNWAY_HALF_W) / (RUNWAY_HALF_W * 2)) * W;
      const cy = (1 - (slot.holeCenterH ?? wall.holeCenterH) / WALL_HEIGHT) * H;
      g.save();
      g.translate(cx + ox, cy + oy);
      g.scale(silW / silH, 1);
      g.rotate(slot.tiltRad || 0);
      const sz = silH;
      if (drawable && (drawable.naturalWidth || drawable.width) > 0) {
        g.drawImage(drawable, -sz / 2, -sz / 2, sz, sz);
      } else {
        g.beginPath();
        g.ellipse(0, 0, sz * 0.34, sz * 0.48, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    };

    // 全周均等膨張マスク（2つの穴すべてを足先・腕先までムラなく少し大きめ＆均一極太白縁にする！）
    // v14.4: ジャンプ人型穴も天井を抜かずフルシルエットのままくり抜くことでポーズ判別性を100%維持！
    const drawAllDilatedShapes = (g, radiusPx) => {
      const steps = 14;
      for (const sl of holes) {
        drawSingleCutout(g, sl, 0, 0);
        if (radiusPx <= 0.5) continue;
        for (let i = 0; i < steps; i++) {
          const a = (Math.PI * 2 * i) / steps;
          drawSingleCutout(g, sl, Math.cos(a) * radiusPx, Math.sin(a) * radiusPx);
        }
      }
    };

    const HOLE_EXPAND_PX = 5.5;
    const WHITE_RIM_THICK_PX = 7.5;

    const buildPlate = (fillStyle, isFront) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d');

      // v14.1: 光沢・継ぎ目なしのクリーンなマット立体3Dカラー（正面・側面ともに均一マット仕上げ）
      g.fillStyle = isFront ? pal.front : fillStyle;
      g.fillRect(0, 0, W, H);
      if (isFront) {
        // 外枠は主張しすぎないマット立体エッジのみ（くり抜き前に描くことで天井無し穴の上端にゴミ線が残らない！）
        g.strokeStyle = 'rgba(28, 16, 59, 0.24)';
        g.lineWidth = 3;
        g.strokeRect(1.5, 1.5, W - 3, H - 3);
      }

      // 1P・2Pの実写シルエット穴をどちらも全周均等に少し大きめ（+5.5px膨張）でくり抜く！
      g.save();
      g.globalCompositeOperation = 'destination-out';
      drawAllDilatedShapes(g, HOLE_EXPAND_PX);
      g.restore();

      if (isFront) {
        // v14.2/v14.3: 2つの穴どちらも「純白の太線縁取り（白枠固定）」で統一（色分けしないことでポーズ見極めゲーム性を最大化！）
        const rimC = document.createElement('canvas');
        rimC.width = W;
        rimC.height = H;
        const rg = rimC.getContext('2d');
        drawAllDilatedShapes(rg, HOLE_EXPAND_PX + WHITE_RIM_THICK_PX);
        rg.globalCompositeOperation = 'source-in';
        rg.fillStyle = '#ffffff';
        rg.fillRect(0, 0, W, H);
        rg.globalCompositeOperation = 'destination-out';
        drawAllDilatedShapes(rg, HOLE_EXPAND_PX);
        g.drawImage(rimC, 0, 0);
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

  // 厚みのある3Dカラー壁（案B：継ぎ目なし赤・黄・水色ソフトクッション壁＋太線白縁取り＋3色キャンディロールハードル＋左右往復サメ！）
  draw3DWall(ctx, view, wall, now) {
    if (!wall) return;
    const zF = wall.z;
    const zB = wall.z + WALL_THICK_Z;
    const maxSeqOffZ = (Array.isArray(wall.seqItems) && wall.seqItems.length > 0)
      ? wall.seqItems[wall.seqItems.length - 1].offsetZ
      : (wall.type === 'double_hurdle' ? (wall.hurdleGapZ || 0) : 0);
    const effTailZ = zF + maxSeqOffZ;
    if (effTailZ < -0.33) return;

    const pal = wall.palette;
    // トンネル奥（z = 1.65）から暗い穴の中を滑らかにせり出してくるフェードイン ＋ 通過後フェードアウト！
    const tunnelFadeIn = (z) => (z > TUNNEL_Z ? Math.max(0.18, 1 - (z - TUNNEL_Z) / (WALL_SPAWN_Z - TUNNEL_Z + 0.08)) : 1);
    const isSeqWall = Boolean(Array.isArray(wall.seqItems) && wall.seqItems.length > 0) || wall.type === 'double_hurdle';
    const alpha = isSeqWall
      ? 1
      : (zF < -0.01 ? Math.max(0, 1 - (-0.01 - zF) / 0.10) : tunnelFadeIn(zF));
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;

    // ユーティリティ：3D立体直方体（光沢なしマット3D・単一パーツ用）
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

      if (bTL.y < fTL.y) {
        ctx.fillStyle = pal.top;
        ctx.beginPath();
        ctx.moveTo(fTL.x, fTL.y); ctx.lineTo(fTR.x, fTR.y);
        ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bTL.x, bTL.y);
        ctx.closePath();
        ctx.fill();
      }
      if (bBL.y > fBL.y) {
        ctx.fillStyle = pal.side;
        ctx.beginPath();
        ctx.moveTo(fBL.x, fBL.y); ctx.lineTo(fBR.x, fBR.y);
        ctx.lineTo(bBR.x, bBR.y); ctx.lineTo(bBL.x, bBL.y);
        ctx.closePath();
        ctx.fill();
      }
      if (x1 > -RUNWAY_HALF_W + 2 && bBL.x > fBL.x) {
        ctx.fillStyle = pal.side;
        ctx.beginPath();
        ctx.moveTo(fBL.x, fBL.y); ctx.lineTo(fTL.x, fTL.y);
        ctx.lineTo(bTL.x, bTL.y); ctx.lineTo(bBL.x, bBL.y);
        ctx.closePath();
        ctx.fill();
      }
      if (x2 < RUNWAY_HALF_W - 2 && bBR.x < fBR.x) {
        ctx.fillStyle = pal.side;
        ctx.beginPath();
        ctx.moveTo(fBR.x, fBR.y); ctx.lineTo(fTR.x, fTR.y);
        ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bBR.x, bBR.y);
        ctx.closePath();
        ctx.fill();
      }

      // 手前正面（光沢なしクリーンマット塗り！）
      ctx.fillStyle = pal.front;
      ctx.beginPath();
      ctx.moveTo(fBL.x, fBL.y);
      ctx.lineTo(fBR.x, fBR.y);
      ctx.lineTo(fTR.x, fTR.y);
      ctx.lineTo(fTL.x, fTL.y);
      ctx.closePath();
      ctx.fill();
    };

    // 共通ヘルパー：3色キャンディロールハードル（赤・黄・水色PNG）を3D透視座標へリッチ描画（v14.3: 「JUMP」文字なし！）
    const drawCandyHurdleAtZ = (hz, hurdlePal) => {
      if (hz > WALL_SPAWN_Z + 0.12 || hz < -0.14) return;
      const hAlpha = hz < -0.01 ? Math.max(0, 1 - (-0.01 - hz) / 0.10) : tunnelFadeIn(hz);
      if (hAlpha <= 0.02) return;
      const fBL = this.project(-RUNWAY_HALF_W + 8, 0, hz, view);
      const fBR = this.project(RUNWAY_HALF_W - 8, 0, hz, view);
      const fTL = this.project(-RUNWAY_HALF_W + 8, wall.barH * 1.18, hz, view);
      const drawW = Math.max(24, fBR.x - fBL.x);
      const drawH = Math.max(16, fBL.y - fTL.y);
      const hurdleImg = getWallHoleAsset(hurdlePal?.hurdleAsset || 'hurdle_red');

      ctx.save();
      ctx.globalAlpha = hAlpha;
      // ランウェイ床への柔らかい接地影
      ctx.fillStyle = 'rgba(65, 36, 12, 0.28)';
      ctx.beginPath();
      ctx.ellipse((fBL.x + fBR.x) * 0.5, fBL.y + Math.max(2, 4 * fBL.p), drawW * 0.49, Math.max(3, 8 * fBL.p), 0, 0, Math.PI * 2);
      ctx.fill();

      if (hurdleImg) {
        // キャンディロールハードル透過PNGを幅いっぱい・自然な高さで描画！
        const targetH = Math.max(drawH, drawW * (hurdleImg.naturalHeight / Math.max(1, hurdleImg.naturalWidth)) * 0.88);
        ctx.drawImage(hurdleImg, fBL.x, fBL.y - targetH + Math.max(2, 4 * fBL.p), drawW, targetH);
      } else {
        // Nodeテスト／画像ロード前フォールバック：キャンディストライプ3Dハードル
        const fg = ctx.createLinearGradient(0, fTL.y, 0, fBL.y);
        fg.addColorStop(0, hurdlePal?.top || '#ff8a96');
        fg.addColorStop(0.5, hurdlePal?.front || '#ff4757');
        fg.addColorStop(1, hurdlePal?.side || '#c71f37');
        ctx.fillStyle = fg;
        ctx.fillRect(fBL.x, fTL.y, drawW, drawH);
      }
      ctx.restore();
    };

    // 共通ヘルパー：暗めリアルカラー3Dサメ背ビレ（任意Z描画対応・v14.3: 「JUMP」文字なし！）
    const drawSharkHazardAtZ = (sz, sDir = 1, sPhase0 = 0) => {
      if (sz > WALL_SPAWN_Z + 0.12 || sz < -0.14) return;
      const sAlpha = sz < -0.01 ? Math.max(0, 1 - (-0.01 - sz) / 0.10) : tunnelFadeIn(sz);
      if (sAlpha <= 0.02) return;
      const sharkImg = getWallHoleAsset('shark_fin');
      const fBL = this.project(-RUNWAY_HALF_W, 0, sz, view);
      const fBR = this.project(RUNWAY_HALF_W, 0, sz, view);
      const fTL = this.project(-RUNWAY_HALF_W, wall.barH * 0.44, sz, view);

      ctx.save();
      ctx.globalAlpha = sAlpha;
      const waveGrad = ctx.createLinearGradient(0, fTL.y, 0, fBL.y);
      waveGrad.addColorStop(0, 'rgba(122, 224, 248, 0.86)');
      waveGrad.addColorStop(0.5, 'rgba(56, 194, 236, 0.86)');
      waveGrad.addColorStop(1, 'rgba(26, 152, 214, 0.84)');
      ctx.fillStyle = waveGrad;
      ctx.beginPath();
      ctx.moveTo(fBL.x, fBL.y);
      const waveSegs = 16;
      for (let i = 0; i <= waveSegs; i++) {
        const u = i / waveSegs;
        const wx = -RUNWAY_HALF_W + (RUNWAY_HALF_W * 2) * u;
        const crest = wall.barH * (0.34 + 0.12 * Math.sin(u * Math.PI * 5 + now * 0.013));
        const wp = this.project(wx, crest, sz, view);
        ctx.lineTo(wp.x, wp.y);
      }
      ctx.lineTo(fBR.x, fBR.y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = Math.max(1.8, 3.8 * fBL.p);
      ctx.beginPath();
      for (let i = 0; i <= waveSegs; i++) {
        const u = i / waveSegs;
        const wx = -RUNWAY_HALF_W + (RUNWAY_HALF_W * 2) * u;
        const crest = wall.barH * (0.34 + 0.12 * Math.sin(u * Math.PI * 5 + now * 0.013));
        const wp = this.project(wx, crest, sz, view);
        if (i === 0) ctx.moveTo(wp.x, wp.y);
        else ctx.lineTo(wp.x, wp.y);
      }
      ctx.stroke();

      const patrolOmega = 0.0044 * (1 + this.speedLevel * 0.08);
      const phase = now * patrolOmega * (sDir || 1) + (sPhase0 || 0);
      const mainX = Math.sin(phase) * 176;
      const mainVel = Math.cos(phase) * (sDir || 1);
      const subX = Math.sin(phase + Math.PI) * 145;
      const subVel = Math.cos(phase + Math.PI) * (sDir || 1);

      const drawPatrolShark = (sx, velX, finScale, bobPhase) => {
        const bob = Math.sin(now * 0.015 + bobPhase) * 3.5;
        const basePos = this.project(sx, 2, sz, view);
        const topPos = this.project(sx, wall.barH * 1.56 * finScale + bob, sz, view);
        const finH = Math.max(24, basePos.y - topPos.y);
        const finW = finH * 1.06;

        const wakeDir = velX >= 0 ? -1 : 1;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = Math.max(1.8, 4 * basePos.p);
        ctx.beginPath();
        ctx.moveTo(basePos.x + wakeDir * finW * 0.25, basePos.y - finH * 0.08);
        ctx.lineTo(basePos.x + wakeDir * finW * 0.82, basePos.y - finH * 0.04);
        ctx.stroke();
        ctx.restore();

        ctx.save();
        ctx.translate(basePos.x, basePos.y + finH * 0.12);
        if (velX > 0) ctx.scale(-1, 1);
        ctx.rotate(Math.sin(now * 0.013 + bobPhase) * 0.06);
        if (sharkImg) {
          ctx.drawImage(sharkImg, -finW * 0.5, -finH, finW, finH);
        } else {
          ctx.fillStyle = '#3c5064';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(finW * 0.34, 0);
          ctx.quadraticCurveTo(finW * 0.12, -finH * 0.95, -finW * 0.36, -finH * 0.90);
          ctx.quadraticCurveTo(-finW * 0.12, -finH * 0.35, -finW * 0.34, 0);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      };

      drawPatrolShark(subX, subVel, 0.76, 1.9);
      drawPatrolShark(mainX, mainVel, 1.12, 0);
      ctx.restore();
    };

    const L = -RUNWAY_HALF_W;
    const R = RUNWAY_HALF_W;
    const H = WALL_HEIGHT;

    // 共通ヘルパー：立体マット3D壁本体（後ろに障害物がある壁だけほんのり半透過で透け表示し、白縁取りはクッキリ維持！）
    const drawWallBodyAtZ = (subW, wz, bodyAlphaScale = 1.0) => {
      if (wz > WALL_SPAWN_Z + 0.14 || wz < -0.14) return;
      const wAlpha = wz < -0.01 ? Math.max(0, 1 - (-0.01 - wz) / 0.10) : tunnelFadeIn(wz);
      if (wAlpha <= 0.02) return;
      const wPal = subW.palette || pal;
      const wzB = wz + WALL_THICK_Z;
      const bodyAlpha = wAlpha * bodyAlphaScale;

      ctx.save();
      ctx.globalAlpha = bodyAlpha;
      // 立体壁の足元ソフト接地影
      const shL = this.project(L, 0, wz, view);
      const shR = this.project(R, 0, wz, view);
      ctx.fillStyle = 'rgba(58, 32, 10, 0.24)';
      ctx.beginPath();
      ctx.ellipse((shL.x + shR.x) * 0.5, shL.y + Math.max(2, 5 * shL.p), (shR.x - shL.x) * 0.50, Math.max(3, 10 * shL.p), 0, 0, Math.PI * 2);
      ctx.fill();

      if (subW.type === 'photo_silhouette') {
        const bundle = this.getPhotoSilhouetteWallCanvases(subW, false, view);
        if (bundle) {
          for (let layer = 3; layer >= 1; layer--) {
            const lz = wz + (WALL_THICK_Z * 0.44 * layer) / 3;
            const pTL = this.project(L, H, lz, view);
            const pBR = this.project(R, 0, lz, view);
            ctx.drawImage(bundle.side, pTL.x, pTL.y, pBR.x - pTL.x, pBR.y - pTL.y);
          }
          const fTL = this.project(L, H, wz, view);
          const fBR = this.project(R, 0, wz, view);
          ctx.drawImage(bundle.front, fTL.x, fTL.y, fBR.x - fTL.x, fBR.y - fTL.y);
        }
      } else if (subW.type === 'tall_slot' || subW.type === 'corner_gap') {
        // v14.5 地上四角穴：ジャンプ無しで越えられるキャラ身長サイズ（holeTop ≈ 132）＆つなぎ目ゼロの一枚板マット3D壁！
        const hL = Math.max(L, subW.holeX - subW.holeW / 2);
        const hR = Math.min(R, subW.holeX + subW.holeW / 2);
        const doorTop = Math.min(H - 12, Math.max(96, subW.holeTop || 132));
        const fBL = this.project(L, 0, wz, view);
        const fTL = this.project(L, H, wz, view);
        const fTR = this.project(R, H, wz, view);
        const fBR = this.project(R, 0, wz, view);
        const oBL = this.project(hL, 0, wz, view);
        const oTL = this.project(hL, doorTop, wz, view);
        const oTR = this.project(hR, doorTop, wz, view);
        const oBR = this.project(hR, 0, wz, view);

        const bTL = this.project(L, H, wzB, view);
        const bTR = this.project(R, H, wzB, view);
        const boBL = this.project(hL, 0, wzB, view);
        const boTL = this.project(hL, doorTop, wzB, view);
        const boTR = this.project(hR, doorTop, wzB, view);
        const boBR = this.project(hR, 0, wzB, view);

        if (bTL.y < fTL.y) {
          ctx.fillStyle = wPal.top;
          ctx.beginPath();
          ctx.moveTo(fTL.x, fTL.y); ctx.lineTo(fTR.x, fTR.y);
          ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bTL.x, bTL.y);
          ctx.closePath();
          ctx.fill();
        }
        if (boTL.y > oTL.y) {
          ctx.fillStyle = wPal.side;
          ctx.beginPath();
          ctx.moveTo(oTL.x, oTL.y); ctx.lineTo(oTR.x, oTR.y);
          ctx.lineTo(boTR.x, boTR.y); ctx.lineTo(boTL.x, boTL.y);
          ctx.closePath();
          ctx.fill();
        }
        if (hL > L + 2 && boBL.x < oBL.x) {
          ctx.fillStyle = wPal.side;
          ctx.beginPath();
          ctx.moveTo(oBL.x, oBL.y); ctx.lineTo(oTL.x, oTL.y);
          ctx.lineTo(boTL.x, boTL.y); ctx.lineTo(boBL.x, boBL.y);
          ctx.closePath();
          ctx.fill();
        }
        if (hR < R - 2 && boBR.x > oBR.x) {
          ctx.fillStyle = wPal.side;
          ctx.beginPath();
          ctx.moveTo(oBR.x, oBR.y); ctx.lineTo(oTR.x, oTR.y);
          ctx.lineTo(boTR.x, boTR.y); ctx.lineTo(boBR.x, boBR.y);
          ctx.closePath();
          ctx.fill();
        }
        ctx.fillStyle = wPal.front;
        ctx.beginPath();
        ctx.moveTo(fBL.x, fBL.y);
        ctx.lineTo(fTL.x, fTL.y);
        ctx.lineTo(fTR.x, fTR.y);
        ctx.lineTo(fBR.x, fBR.y);
        ctx.lineTo(oBR.x, oBR.y);
        ctx.lineTo(oTR.x, oTR.y);
        ctx.lineTo(oTL.x, oTL.y);
        ctx.lineTo(oBL.x, oBL.y);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(28, 16, 59, 0.22)';
        ctx.lineWidth = Math.max(1.2, 2.2 * fBL.p);
        ctx.stroke();

        ctx.globalAlpha = wAlpha;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3.8, 8.6 * oBL.p);
        ctx.beginPath();
        ctx.moveTo(oBL.x, oBL.y); ctx.lineTo(oTL.x, oTL.y);
        ctx.lineTo(oTR.x, oTR.y); ctx.lineTo(oBR.x, oBR.y);
        ctx.stroke();
      } else if (subW.type === 'jump_slot') {
        // v14.6 天井四角穴（ジャンプで抜ける四角穴）：地上四角穴と完全同サイズ（幅holeW × 高さ132）を空中にくっきり抜くマット3D壁！
        const hL = Math.max(L + 8, subW.holeX - subW.holeW / 2);
        const hR = Math.min(R - 8, subW.holeX + subW.holeW / 2);
        const hBot = Number.isFinite(subW.holeBottom) ? subW.holeBottom : 74;
        const hTop = Math.min(H - 12, Number.isFinite(subW.holeTop) ? subW.holeTop : (hBot + 132));
        const buildJumpRectPath = (zPlane) => {
          const pBL = this.project(L, 0, zPlane, view);
          const pBR = this.project(R, 0, zPlane, view);
          const pTR = this.project(R, H, zPlane, view);
          const pTL = this.project(L, H, zPlane, view);
          const oBL = this.project(hL, hBot, zPlane, view);
          const oBR = this.project(hR, hBot, zPlane, view);
          const oTR = this.project(hR, hTop, zPlane, view);
          const oTL = this.project(hL, hTop, zPlane, view);
          ctx.beginPath();
          ctx.moveTo(pBL.x, pBL.y); ctx.lineTo(pTL.x, pTL.y);
          ctx.lineTo(pTR.x, pTR.y); ctx.lineTo(pBR.x, pBR.y);
          ctx.closePath();
          ctx.moveTo(oBL.x, oBL.y); ctx.lineTo(oBR.x, oBR.y);
          ctx.lineTo(oTR.x, oTR.y); ctx.lineTo(oTL.x, oTL.y);
          ctx.closePath();
        };
        const fTL = this.project(L, H, wz, view);
        const fTR = this.project(R, H, wz, view);
        const bTL = this.project(L, H, wzB, view);
        const bTR = this.project(R, H, wzB, view);
        if (bTL.y < fTL.y) {
          ctx.fillStyle = wPal.top;
          ctx.beginPath();
          ctx.moveTo(fTL.x, fTL.y); ctx.lineTo(fTR.x, fTR.y);
          ctx.lineTo(bTR.x, bTR.y); ctx.lineTo(bTL.x, bTL.y);
          ctx.closePath();
          ctx.fill();
        }
        for (let layer = 4; layer >= 1; layer--) {
          buildJumpRectPath(wz + (WALL_THICK_Z * layer) / 4);
          ctx.fillStyle = wPal.side;
          ctx.fill('evenodd');
        }
        buildJumpRectPath(wz);
        const botP = this.project(0, 0, wz, view);
        ctx.fillStyle = wPal.front;
        ctx.fill('evenodd');
        ctx.strokeStyle = 'rgba(28, 16, 59, 0.22)';
        ctx.lineWidth = Math.max(1.2, 2.2 * botP.p);
        ctx.stroke();

        // 通り抜ける天井四角穴の全周4辺に太線白縁取り！（透け壁でも穴の形は100%くっきり！）
        ctx.globalAlpha = wAlpha;
        const oBL = this.project(hL, hBot, wz, view);
        const oTL = this.project(hL, hTop, wz, view);
        const oTR = this.project(hR, hTop, wz, view);
        const oBR = this.project(hR, hBot, wz, view);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3.8, 8.6 * oBL.p);
        ctx.beginPath();
        ctx.moveTo(oBL.x, oBL.y); ctx.lineTo(oTL.x, oTL.y);
        ctx.lineTo(oTR.x, oTR.y); ctx.lineTo(oBR.x, oBR.y);
        ctx.closePath();
        ctx.stroke();
      } else if (subW.type === 'sky_arch') {
        const buildWallWithArchPath = (zPlane) => {
          const pBL = this.project(L, 0, zPlane, view);
          const pBR = this.project(R, 0, zPlane, view);
          const pTR = this.project(R, H, zPlane, view);
          const pTL = this.project(L, H, zPlane, view);
          ctx.beginPath();
          ctx.moveTo(pBL.x, pBL.y); ctx.lineTo(pTL.x, pTL.y);
          ctx.lineTo(pTR.x, pTR.y); ctx.lineTo(pBR.x, pBR.y);
          ctx.closePath();
          const aL = subW.holeX - subW.archR;
          const aR = subW.holeX + subW.archR;
          const abL = this.project(aL, subW.archBaseH, zPlane, view);
          const abR = this.project(aR, subW.archBaseH, zPlane, view);
          ctx.moveTo(abL.x, abL.y); ctx.lineTo(abR.x, abR.y);
          for (let i = 0; i <= 16; i++) {
            const ang = (Math.PI * i) / 16;
            const ap = this.project(subW.holeX + Math.cos(ang) * subW.archR, subW.archCenterH + Math.sin(ang) * subW.archR, zPlane, view);
            ctx.lineTo(ap.x, ap.y);
          }
          ctx.closePath();
        };
        for (let layer = 4; layer >= 1; layer--) {
          buildWallWithArchPath(wz + (WALL_THICK_Z * layer) / 4);
          ctx.fillStyle = wPal.side;
          ctx.fill('evenodd');
        }
        buildWallWithArchPath(wz);
        const botP = this.project(0, 0, wz, view);
        ctx.fillStyle = wPal.front;
        ctx.fill('evenodd');
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3.8, 8.6 * botP.p);
        ctx.beginPath();
        const abL = this.project(subW.holeX - subW.archR, subW.archBaseH, wz, view);
        const abR = this.project(subW.holeX + subW.archR, subW.archBaseH, wz, view);
        ctx.moveTo(abL.x, abL.y); ctx.lineTo(abR.x, abR.y);
        for (let i = 0; i <= 16; i++) {
          const ang = (Math.PI * i) / 16;
          const ap = this.project(subW.holeX + Math.cos(ang) * subW.archR, subW.archCenterH + Math.sin(ang) * subW.archR, wz, view);
          ctx.lineTo(ap.x, ap.y);
        }
        ctx.closePath();
        ctx.stroke();
      } else {
        // v14.8 地上接地面オープン斜めゲート（床ラインh=0で厳密クリップした45°斜めトンネル・左右平行＆屋根90°直角！）
        const getTiltedGatePoints = (zPlane) => {
          const hw = subW.holeW * 0.5;
          const hh = subW.holeH * 0.5;
          const ch = subW.holeCenterH || 58;
          const c = Math.cos(subW.tiltRad);
          const s = Math.sin(subW.tiltRad);
          const toWorld = (lx, lh) => ({
            x: subW.holeX + lx * c + lh * s,
            h: ch - lx * s + lh * c
          });
          // 左右斜め辺が床(h=0)と交わる厳密な交点（lh = (lx*s - ch) / c）
          const safeC = Math.abs(c) < 0.2 ? 0.2 : c;
          const lhFloorL = (-hw * s - ch) / safeC;
          const lhFloorR = (hw * s - ch) / safeC;
          const pFL = toWorld(-hw, lhFloorL);
          const pTL = toWorld(-hw, hh);
          const pTR = toWorld(hw, hh);
          const pFR = toWorld(hw, lhFloorR);
          const clampX = (wx) => Math.max(L + 8, Math.min(R - 8, wx));
          return [
            this.project(clampX(pFL.x), 0, zPlane, view),
            this.project(clampX(pTL.x), Math.max(4, Math.min(H - 6, pTL.h)), zPlane, view),
            this.project(clampX(pTR.x), Math.max(4, Math.min(H - 6, pTR.h)), zPlane, view),
            this.project(clampX(pFR.x), 0, zPlane, view)
          ];
        };
        const buildWallWithTiltedGatePath = (zPlane) => {
          const pBL = this.project(L, 0, zPlane, view);
          const pBR = this.project(R, 0, zPlane, view);
          const pTR = this.project(R, H, zPlane, view);
          const pTL = this.project(L, H, zPlane, view);
          const [gFL, gTL, gTR, gFR] = getTiltedGatePoints(zPlane);
          ctx.beginPath();
          ctx.moveTo(pBL.x, pBL.y);
          ctx.lineTo(pTL.x, pTL.y);
          ctx.lineTo(pTR.x, pTR.y);
          ctx.lineTo(pBR.x, pBR.y);
          ctx.lineTo(gFR.x, gFR.y);
          ctx.lineTo(gTR.x, gTR.y);
          ctx.lineTo(gTL.x, gTL.y);
          ctx.lineTo(gFL.x, gFL.y);
          ctx.closePath();
        };
        for (let layer = 4; layer >= 1; layer--) {
          buildWallWithTiltedGatePath(wz + (WALL_THICK_Z * layer) / 4);
          ctx.fillStyle = wPal.side;
          ctx.fill();
        }
        buildWallWithTiltedGatePath(wz);
        const botP = this.project(0, 0, wz, view);
        ctx.fillStyle = wPal.front;
        ctx.fill();
        ctx.strokeStyle = 'rgba(28, 16, 59, 0.22)';
        ctx.lineWidth = Math.max(1.2, 2.2 * botP.p);
        ctx.stroke();

        // 床面は開け、斜めゲートの3辺（左斜め→屋根→右斜め）のみ太線白縁取り！
        ctx.globalAlpha = wAlpha;
        const [gFL, gTL, gTR, gFR] = getTiltedGatePoints(wz);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(3.8, 8.6 * botP.p);
        ctx.beginPath();
        ctx.moveTo(gFL.x, gFL.y);
        ctx.lineTo(gTL.x, gTL.y);
        ctx.lineTo(gTR.x, gTR.y);
        ctx.lineTo(gFR.x, gFR.y);
        ctx.stroke();
      }
      ctx.restore();
    };

    if (wall.type === 'low_bar') {
      drawCandyHurdleAtZ(zF, pal);
    } else if (wall.type === 'double_hurdle' || wall.type === 'triple_hurdle' || wall.type === 'shark_hurdle_combo' || wall.type === 'wall_action_combo') {
      // v14.5 全ギミック連続コンボ（2/3連ハードル・サメ複合・壁＋ハードル/サメ複合）：奥→手前へZソート＆トンネル前景アーチ自動挿入！
      const items = (Array.isArray(wall.seqItems) && wall.seqItems.length > 0)
        ? wall.seqItems
        : [
            { kind: 'hurdle', offsetZ: 0, palette: pal },
            { kind: 'hurdle', offsetZ: wall.hurdleGapZ || 0.42, palette: wall.palette2 || pal }
          ];
      let fgInserted = false;
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        const iz = zF + it.offsetZ;
        if (!fgInserted && iz <= TUNNEL_Z - 0.04) {
          const anyBehind = items.some((other) => (zF + other.offsetZ) > TUNNEL_Z - 0.04);
          if (anyBehind) {
            this.drawTunnelGate(ctx, view, now, true);
          }
          fgInserted = true;
        }
        if (it.kind === 'shark') {
          drawSharkHazardAtZ(iz, it.sharkDir, it.sharkPhase0);
        } else if (it.kind === 'wall' && it.wallSpec) {
          // v15.0: 後ろに未解決のポール／サメ等の障害物がある壁だけほんのり半透過（透け表示）して後ろを見やすくする！
          const hasObstacleBehind = items.some((other, otherIdx) => otherIdx > i && !other.resolved);
          const alphaScale = hasObstacleBehind ? (it.wallSpec.type === 'photo_silhouette' ? 0.68 : 0.60) : 1.0;
          drawWallBodyAtZ(it.wallSpec, iz, alphaScale);
        } else {
          drawCandyHurdleAtZ(iz, it.palette || pal);
        }
      }
    } else if (wall.type === 'shark_fin') {
      drawSharkHazardAtZ(zF, wall.sharkDir, wall.sharkPhase0);
    } else {
      drawWallBodyAtZ(wall, zF);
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

    ctx.restore();
  }

  // ランウェイ手前に立つ1P / CPU(2P)キャラを描画（接地影・マーカー・フィット光輪・吹き飛ばし対応！）
  /**
   * 狭幅（320px）やスマホ横（844x390）・キャラすれ違い時に頭上名前ラベル同士が絶対に重ならない座標を計算
   */
  computeFighterLabelLayout(view, key, posX, headY, labelTxt, otherPosX, otherLabelTxt, measureWidth) {
    const fontSize = view.isCompact ? 10.5 : 12;
    const myW = Math.max(24, Number(measureWidth?.(labelTxt)) || String(labelTxt || '').length * fontSize);
    const otherW = Math.max(24, Number(measureWidth?.(otherLabelTxt)) || String(otherLabelTxt || '').length * fontSize);
    let labelX = posX;
    let labelY = headY - 5;
    if (Number.isFinite(otherPosX)) {
      const minGap = (myW + otherW) * 0.5 + 10;
      const dx = posX - otherPosX;
      if (Math.abs(dx) < minGap) {
        const deficit = minGap - Math.abs(dx);
        const dir = dx < 0 ? -1 : (dx > 0 ? 1 : (key === 'p1' ? -1 : 1));
        labelX = posX + dir * (deficit * 0.5 + 2);
        // 横幅が極めて狭い／同X近接時はY段差も付与して干渉0pxを完全保証
        if (Math.abs(dx) < Math.min(myW, otherW) * 0.55 && key === 'p2') {
          labelY = headY - 5 - (fontSize + 4);
        }
      }
    }
    const halfPad = myW * 0.5 + 6;
    labelX = Math.max(halfPad, Math.min(view.cssW - halfPad, labelX));
    labelY = Math.max((view.hudSafeBottomPx || 60) + fontSize + 2, labelY);
    return { x: labelX, y: labelY, fontSize };
  }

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

    const otherLn = this.lanes[key === 'p1' ? 'p2' : 'p1'];
    const otherPos = otherLn ? this.project(otherLn.knockback ? otherLn.knockback.x : otherLn.x, CHAR_STAND_H + (otherLn.jumpY || 0), 0, view) : null;
    const otherLabelTxt = key === 'p1' ? this.p2Name : this.p1Name;

    // 3. 頭上プレイヤー識別三角形＆ミニタグ（狭幅320px・横画面・接近時も重なり0px！）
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

      const lblFontPx = view.isCompact ? 10.5 : 12;
      ctx.font = `900 ${lblFontPx}px "M PLUS Rounded 1c", sans-serif`;
      const lblLay = this.computeFighterLabelLayout(
        view, key, pos.x, headY, labelTxt,
        otherLn && !otherLn.knockback ? otherPos?.x : NaN,
        otherLabelTxt,
        (t) => ctx.measureText(t).width
      );
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3.2;
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(labelTxt, lblLay.x, lblLay.y);
      ctx.fillText(labelTxt, lblLay.x, lblLay.y);
      ctx.restore();
    }

    // 4. セリフ＆スタンプ吹き出し（1Pと2Pが隣り合っても絶対に被らないようX方向＆Y段差を自動分離！）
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

      // v14.2: プレイヤーHUDは設定ライフ数（♡1 / ♡3 / ♡5）のハートのみを幅内干渉ゼロでくっきり表示！
      const totalHearts = Math.max(1, Math.min(5, this.maxHearts || 3));
      const baseHr = isCompact ? (totalHearts >= 5 ? 4.5 : 6.6) : (totalHearts >= 5 ? 7.8 : 9.2);
      const maxHrByWidth = totalHearts > 1 ? ((textW - 4) / (totalHearts * 2.38)) : baseHr;
      const hr = Math.max(3.6, Math.min(baseHr, maxHrByWidth));
      const maxGap = totalHearts > 1 ? ((textW - hr * 2 - 4) / (totalHearts - 1)) : 0;
      const hGap = Math.min(isCompact ? hr * 2.45 : (totalHearts >= 5 ? 19.5 : 23.5), maxGap);
      const hy = hudTopY + (isCompact ? 40 : 47);
      for (let i = 0; i < totalHearts; i++) {
        const hx = isP1
          ? textX + hr + 2 + i * hGap
          : textX + textW - hr - 2 - (totalHearts - 1 - i) * hGap;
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
      ctx.strokeText(t('同時ミス延長戦！♡1で仕切り直し!!', 'DOUBLE MISS! SUDDEN DEATH ♡1!!'), 0, isCompact ? 24 : 32);
      ctx.fillText(t('同時ミス延長戦！♡1で仕切り直し!!', 'DOUBLE MISS! SUDDEN DEATH ♡1!!'), 0, isCompact ? 24 : 32);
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

  drawTapJumpFx(ctx, view, now) {
    if (!Array.isArray(this.tapJumpFx) || this.tapJumpFx.length === 0) return;
    this.tapJumpFx = this.tapJumpFx.filter((fx) => now - fx.born < fx.dur);
    if (this.tapJumpFx.length === 0) return;
    const sc = view?.isCompact ? 0.86 : 1.0;
    for (const fx of this.tapJumpFx) {
      const p = Math.max(0, Math.min(1, (now - fx.born) / fx.dur));
      const easeOut = 1 - Math.pow(1 - p, 3);
      const fade = Math.max(0, 1 - Math.pow(p, 1.55));
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.miterLimit = 2;

      // 1) 外側リップル波紋（爽やかシアン／ピンク＋白コア）
      const rOuter = (18 + easeOut * 44) * sc;
      ctx.globalAlpha = fade * 0.88;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = (7.5 * (1 - p * 0.55)) * sc;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = fx.color;
      ctx.lineWidth = (4.2 * (1 - p * 0.55)) * sc;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      // 2) 内側の瞬間フラッシュリング
      if (p < 0.55) {
        const ip = p / 0.55;
        ctx.globalAlpha = (1 - ip) * 0.42;
        ctx.fillStyle = fx.color;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, (14 + ip * 22) * sc, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3) タップ地点からスッと上昇するダブル上向きシェブロン矢印＋上昇スピード線（ジャンプ認知100%！）
      const riseY = easeOut * 56 * sc;
      const chevHalfW = 19 * sc;
      const chevH = 12 * sc;
      for (let i = 0; i < 2; i++) {
        const yOff = fx.y - 16 * sc - riseY + i * 16 * sc;
        const cAlpha = fade * (i === 0 ? 1.0 : 0.80);
        ctx.globalAlpha = cAlpha;
        ctx.beginPath();
        ctx.moveTo(fx.x - chevHalfW, yOff + chevH);
        ctx.lineTo(fx.x, yOff);
        ctx.lineTo(fx.x + chevHalfW, yOff + chevH);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 8.5 * sc;
        ctx.stroke();
        ctx.strokeStyle = i === 0 ? fx.accentColor : fx.color;
        ctx.lineWidth = 4.4 * sc;
        ctx.stroke();
      }

      // 左右の短い上昇スピードライン2本
      ctx.globalAlpha = fade * 0.78;
      for (const sgn of [-1, 1]) {
        const lx = fx.x + sgn * (22 + easeOut * 8) * sc;
        const lyBot = fx.y + 4 * sc - riseY * 0.65;
        const lyTop = lyBot - (22 * (1 - p * 0.45)) * sc;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 5 * sc;
        ctx.beginPath();
        ctx.moveTo(lx, lyBot);
        ctx.lineTo(lx, lyTop);
        ctx.stroke();
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 2.4 * sc;
        ctx.stroke();
      }

      // 4) 小さなポップスパークル4粒
      const sparkR = (16 + easeOut * 36) * sc;
      const angles = [-Math.PI * 0.78, -Math.PI * 0.22, Math.PI * 0.15, Math.PI * 0.85];
      ctx.globalAlpha = fade * 0.92;
      for (let i = 0; i < angles.length; i++) {
        const a = angles[i];
        const sx = fx.x + Math.cos(a) * sparkR;
        const sy = fx.y + Math.sin(a) * sparkR - riseY * 0.35;
        const sr = Math.max(1.5, (4.2 * (1 - p * 0.7)) * sc);
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : fx.accentColor;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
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

    // 3. 奥行ソート（Zバッファ）：壁が奥（z > 0）なら「壁 → （トンネル前景アーチ） → プレイヤー」、壁が手前へ抜けたら「プレイヤー → 壁」！
    const w = this.currentWall;
    const maxSortOffZ = (w && Array.isArray(w.seqItems) && w.seqItems.length > 0)
      ? w.seqItems[w.seqItems.length - 1].offsetZ
      : (w && w.type === 'double_hurdle' ? w.hurdleGapZ : 0);
    const effSortZ = w ? (w.z + maxSortOffZ) : 1;
    const wallBehindPlayers = Boolean(w && effSortZ > 0.015);
    const wallInsideTunnel = Boolean(w && w.z > TUNNEL_Z - 0.04);
    if (wallBehindPlayers) {
      this.draw3DWall(ctx, view, w, now);
      // 壁や2本目ハードルがまだトンネル出口より奥にいる間は、前景の星アーチ枠を手前に重ねて「トンネルをくぐって出てくる」立体感を演出！
      if (wallInsideTunnel) {
        this.drawTunnelGate(ctx, view, now, true);
      }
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

    // 5. タップジャンプ専用エフェクト（リップル＋上向きダブルシェブロン＋スパークル）
    this.drawTapJumpFx(ctx, view, now);

    // 6. 上部コミックHUD ＆ 1単語キャッチフラッシュ ＆ サドンデス延長→READY/GO直列演出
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
    window.removeEventListener('touchcancel', this.onCancel);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.activeDrags?.clear();
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
