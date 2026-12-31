import Matter from 'matter-js';
import decomp from 'poly-decomp';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { playSE, playComboChime, playComicFoley, setBgmIntensity, playJingle, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable, sanitizeFighterQuips } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { extractSmoothHumanColliders } from './tower_physics.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { getOhajikiStageSpec } from './stage_loader.js';
import { t } from './i18n.js';
import { PixiStageHost } from './pixi_stage.js';
import { OHAJIKI_PIXI_VFX_ASSETS, renderOhajikiPixiVfx } from './pixi_ohajiki_vfx.js';
import {
  MATCH_PHASES,
  MatchPhaseMachine,
  CommandLog,
  GameEventQueue,
  ObjectPool,
  buildVoronoiRectShards,
  PausableTimers
} from './game_core.js';
import {
  drawComicBurstImpact,
  drawComicSpCometAndTrail,
  drawComicSpCutin,
  drawComicWeightHexArmor,
  drawComicFinishZoomLines,
  drawComicShockRing,
  drawComicParticle,
  drawComicSpeedLock,
  drawComicRicochetFlash,
  drawComicRollVortex,
  drawComicSpeedBurst,
  drawComicMiracleBeam,
  drawComicSuddenDeathRing,
  drawComicSmokePuff,
  drawComicStatusAura
} from './ohajiki_vfx.js';

Matter.Common.setDecomp(decomp);

const DEFAULT_STAGE_SPEC = getOhajikiStageSpec('standard');
const STAGE_SIZE = 1000;
const CENTER = DEFAULT_STAGE_SPEC.arena.centerX;
const ARENA_Y = DEFAULT_STAGE_SPEC.arena.centerY;
const WALL_RADIUS = DEFAULT_STAGE_SPEC.arena.wallRadius;
const RING_OUT_RADIUS = DEFAULT_STAGE_SPEC.arena.ringOutRadius;
const P1_SPAWN_Y = DEFAULT_STAGE_SPEC.spawns.p1.y;
const P2_SPAWN_Y = DEFAULT_STAGE_SPEC.spawns.p2.y;
const WALL_BASE_COLOR = '#3ec6ff';
const WALL_CRACKED_COLOR = '#ff7b29';
const WALL_REPAIRED_COLOR = '#ff9f1c';
const MAX_PULL_DIST = 124; // 100%発射基準レンジ（物理API＆既存テスト完全互換）
const DRAG_MAX_DIST = 172; // 指・マウスの実引っ張り半径（+39%広域化でミリ単位の微調整を快適に！）
const BASE_PULL_SCALE = 90; // 100%引っ張り時の基準出力レンジ（既存バランス完全互換）
const MIN_PULL_DIST = 22;
const CANCEL_PULL_DIST = 22; // スマホ指ブレ誤発射（ターン喪失→CPU連続に見える現象）を防ぎつつ0%からミリ微調整可能！
const MAX_STAGE_ITEMS = 4; // フィールド同時出現アイテム上限（出現中でも追加出現！）
const FIXED_DT = 1000 / 60;
const CAT_FIGHTER = 0x0001;
const CAT_GIMMICK = 0x0002;
const CAT_WALL = 0x0004;
const MASK_NORMAL = 0xFFFFFFFF;
const MASK_SP_PASS_GIMMICK = 0xFFFFFFFF & ~CAT_GIMMICK; // ギミック貫通（壁とは衝突する：SPEED反射＆POWER被弾相手）
const MASK_SP_PASS = 0xFFFFFFFF & ~(CAT_GIMMICK | CAT_WALL); // ギミック＋壁の両方を貫通粉砕
const SUDDEN_DEATH_TURNS = 20; // 20ショット（各自10手）経過で全壁崩壊＋外周リング縮小サドンデス！
const SUDDEN_DEATH_WARN_TURNS = 5; // 残り5ターン以下で画面警告＋カウントダウン強調表示！
const ROLL_MAX_HOLE_AIM_DIST = 520; // ROLL必殺の開いた穴／ヒビ壁ロックオン射程（端から端スナイプを防止！）
const ONLINE_TURN_SEC = 12.0;  // オンライン通信対戦のみ1手12秒
const SIMUL_AIM_SEC = 6.0;     // 同時発射モードの狙いカウントダウン6秒

// 落下＆ラウンド開始演出の表示時間（ミリ秒）
const KO_SPOTLIGHT_MS = 2350;      // 落下〜スコア加算カウントアップを見せる時間
const KO_FINAL_MATCH_MS = 560;     // 最終決着時は落下アニメ直後に勝利数カウント無しで共通「FINISH!!」へ直行！
const RESPAWN_PREP_MS = 1050;      // ROUND X 横スライドカットイン時間
const RESPAWN_FIGHT_MS = 850;      // FIGHT!! 横スライドカットイン時間
const KO_TOTAL_SEQUENCE_MS = KO_SPOTLIGHT_MS + RESPAWN_PREP_MS + RESPAWN_FIGHT_MS; // 合計 4.25秒

export const CPU_DIFFICULTIES = {
  weak: { id: 'weak', label: 'よわい', desc: 'ミス多め・のんびり対戦' },
  normal: { id: 'normal', label: 'ふつう', desc: 'ちょうどいい白熱バランス' },
  strong: { id: 'strong', label: 'つよい', desc: '物理予測＆穴狙いガチCPU' }
};

export const SP_SKILL_TYPES = {
  power: {
    id: 'power',
    code: 'P-1',
    name: 'メテオ粉砕スマッシュ',
    short: 'メテオ粉砕',
    statLabel: 'POWER最強',
    color: '#ff2a5f',
    subColor: '#ff8800',
    desc: '超高威力＆当たった敵もギミック＆壁を粉砕！42%以上で貫通KO！'
  },
  weight: {
    id: 'weight',
    code: 'W-3',
    name: '横綱ヨロイ張り手',
    short: '横綱ヨロイ',
    statLabel: 'WEIGHT最強',
    color: '#f59e0b',
    subColor: '#ffe047',
    desc: '強力打撃＋次の相手ターン吹っ飛び率35%アーマー！'
  },
  speed: {
    id: 'speed',
    code: 'S-3',
    name: '超加速ミラージュ反射弾',
    short: 'ミラージュ反射',
    statLabel: 'SPEED最強',
    color: '#00b4ff',
    subColor: '#00f0ff',
    desc: '最速スピード＆壁2回まで無傷鏡面反射！加速するほど威力UP！'
  },
  spin: {
    id: 'spin',
    code: 'R-3',
    name: '大回転ジャイアントスイング',
    short: '大回転スイング',
    statLabel: 'ROLL最強',
    color: '#a855f7',
    subColor: '#38bdf8',
    desc: '1.2秒以上グルグル回して一番近い穴方向へ豪快投げ！'
  }
};

export function getFighterSpProfile(fighter) {
  const st = fighter?.stats || { power: 68, weight: 68, speed: 67, spin: 67 };
  const entries = [
    ['power', Number(st.power) || 0],
    ['weight', Number(st.weight) || 0],
    ['speed', Number(st.speed) || 0],
    ['spin', Number(st.spin) || 0]
  ];
  let bestKey = 'power';
  let bestVal = -1;
  for (const [k, v] of entries) {
    if (v > bestVal) {
      bestVal = v;
      bestKey = k;
    }
  }
  return SP_SKILL_TYPES[bestKey] || SP_SKILL_TYPES.power;
}

export const CHAOS_MODES = {
  standard: {
    id: 'standard',
    badge: '🎯 通常カスタム',
    short: '通常ルール',
    desc: '勝利数・ステージ・サイズ・罠数を自由に選べる標準バトル！'
  },
  one_hit: {
    id: 'one_hit',
    badge: '💥 全員超吹っ飛び（一撃必殺）',
    short: '一撃必殺 300%',
    desc: '全員開幕300%＆吹っ飛び2.35倍＆全壁ヒビ割れ！かすったら壁ごと吹っ飛ぶワンパン決着！'
  },
  gimmick_hell: {
    id: 'gimmick_hell',
    badge: '💥 ギミック地獄モード',
    short: '罠18個地獄',
    desc: '特盛18個の罠ギミックが密集＆毎ターンアイテム出現のピンボール大惨事！'
  },
  hundred_slash: {
    id: 'hundred_slash',
    badge: '⚔️ 100人斬りサバイバル',
    short: '100人斬り耐久',
    desc: '敵を落とすたび次の刺客が即乱入！1回落ちたら即終了のノンストップ百人組手サバイバル！'
  }
};

const HELL_GIMMICK_CONFIG = {
  id: 'hell',
  label: '地獄',
  total: 18,
  desc: '特盛ランダム18個（全5種からランダム分散）'
};

export const GIMMICK_PRESETS = {
  low: {
    id: 'low',
    label: '少',
    total: 5,
    desc: 'ランダム5個（読み合い重視）'
  },
  normal: {
    id: 'normal',
    label: '普通',
    total: 8,
    desc: 'ランダム8個（王道バランス）'
  },
  high: {
    id: 'high',
    label: '多',
    total: 12,
    desc: 'ランダム12個（カオス大乱闘）'
  }
};

const TRAP_TYPE_POOL = ['bumper', 'mini_pillar', 'mochi_pad', 'roulette_pad', 'harisen'];

const ITEM_TYPES = [
  { id: 'big', tag: 'どすこい太り!', color: '#ff5429', rim: '#ffe047', badgeBg: '#fff3e0', weight: 23 },
  { id: 'bunshin', tag: '分身の術!', color: '#9b5de5', rim: '#ffe047', badgeBg: '#f5ebff', weight: 23 },
  { id: 'turbo', tag: '超スピード!', color: '#00b4ff', rim: '#ffe047', badgeBg: '#e6f9ff', weight: 23 },
  { id: 'heal', tag: '回復 -35%', color: '#1fd173', rim: '#ffffff', badgeBg: '#e9fff2', weight: 23 },
  { id: 'sp_max', tag: 'SP MAX!', color: '#ff9500', rim: '#ffe047', badgeBg: '#fff8d6', weight: 8 }
];

const HAPPENING_EVENTS = [
  { id: 'ice_floor', badge: 'ツルツル氷の床ラウンド!!', floorCol: '#dff5ff', voice: 'ツルツル氷の床ラウンド！止まれないぞォ！' },
  { id: 'big_everyone', badge: 'デカキャラバルーンラウンド!!', floorCol: '#efe9dc', voice: 'デカキャララウンド！土俵が狭いぞォ！' },
  { id: 'hyper_pinball', badge: '超反発ピンボールラウンド!!', floorCol: '#fff3dc', voice: '超反発ピンボールラウンド！跳ねまくるぞォ！' },
  { id: 'normal', badge: '', floorCol: '#efe9dc', voice: '' }
];

function mulberry32(seed) {
  let a = (seed >>> 0) || 123456789;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function easeOutBack(x) {
  const t = Math.max(0, Math.min(1, x));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function sanitizeTag(raw, fallback) {
  const s = String(raw || '').trim().slice(0, 6);
  return s || fallback;
}

export class OhajikiGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();
    this.net = opts.net || null;
    this.isOnline = Boolean(this.net);
    this.isLocal2P = Boolean(opts.isLocal2P && !this.isOnline);
    this.myLabel = (!this.isOnline || this.net.role === 'host') ? 'p1' : 'p2';

    // カスタムユーザーネーム（最大6文字）＆プロフィール画像（未設定時は使用キャラ画像）
    this.p1Name = sanitizeTag(opts.p1Name, 'プレイヤー1');
    this.p2Name = sanitizeTag(
      opts.p2Name,
      this.isOnline ? 'ゲスト2P' : this.isLocal2P ? 'プレイヤー2' : 'CPU'
    );
    this.p1AvatarImg = opts.p1AvatarImg || null;
    this.p2AvatarImg = opts.p2AvatarImg || null;

    const cmKey = opts.chaosMode || 'standard';
    this.chaosMode = CHAOS_MODES[cmKey] ? cmKey : 'standard';
    this.rosterPool = Array.isArray(opts.rosterPool) && opts.rosterPool.length > 0
      ? opts.rosterPool
      : [p2Fighter, p1Fighter];
    this.streamerStreakBase = Number(opts.streamerStreak) || 0;
    this.streamerCounterOn = Boolean(opts.streamerCounterOn);

    this.targetWins = this.chaosMode === 'hundred_slash'
      ? 100
      : Math.max(1, Math.min(5, Number(opts.targetWins ?? opts.maxStocks) || 3));
    // 必殺SPの使用回数は完全無制限！（ゲージ100%で何度でも発動可能）
    this.spMaxUses = Infinity;
    this.turnMode = opts.turnMode === 'simul' ? 'simul' : 'turn';
    this.p1Wins = 0;
    this.p2Wins = 0;
    this.currentRound = 1;
    this.slashWaveFlash = null;
    this.quickWavePauseUntil = 0;

    const densityKey = opts.gimmickDensity || 'normal';
    this.gimmickDensity = GIMMICK_PRESETS[densityKey] ? densityKey : 'normal';
    this.gimmickConfig = this.chaosMode === 'gimmick_hell'
      ? HELL_GIMMICK_CONFIG
      : GIMMICK_PRESETS[this.gimmickDensity];
    this.cpuDifficulty = (opts.cpuDifficulty === 'weak' || opts.cpuDifficulty === 'strong')
      ? opts.cpuDifficulty
      : 'normal';
    this._selfWallSaveUsed = false;

    // 試合全体の制限時間なし！ターン経過でサドンデス＆外周リング縮小
    this.climaxTriggered = false;
    this.sdWarningBanner = null;
    this.lastSdWarnedRem = null;
    this.currentRingOutRadius = RING_OUT_RADIUS;
    this.shotTimer = null;
    this.hurryWarned = false;

    this.baseSeed = Number(opts.matchSeed) || Math.floor(Math.random() * 899999 + 100000);
    this.roundIndex = 0;

    // 試合開始時の先攻をランダム決定（シード連動なのでオンラインP2Pでも両者完全一致！）
    const coinRng = mulberry32(this.baseSeed ^ 0x5f3759df);
    this.initialStarter = this.turnMode === 'simul'
      ? 'simul_aim'
      : (this.chaosMode === 'hundred_slash' ? 'p1' : (coinRng() < 0.5 ? 'p1' : 'p2'));
    this.coinToss = null;
    this.spCutin = null;
    this.activeSwing = null;
    this.spMaxItemPicked = false;

    this.readyLocked = true;
    this.koSequence = null;
    this.turn = this.initialStarter;
    this.turnSeqId = 0; // 単調増加ターントークン（CPU遅延タイマー重複・連続ターンを構造的に根絶！）
    this.lastTouchAt = 0; // スマホ touch→合成mouse 二重発火ガード
    this.simulLocalStep = 'p1'; // 同端末2Pの同時発射モード用（p1ロック → p2ロック → 同時発射）
    this.pendingShots = { p1: null, p2: null };
    this.cpuSimulTimer = null;

    this.turnCount = 0;
    this.roundTurnCount = 0;
    this.shotMovedAt = 0;
    this.comboHits = 0;
    this.turnBankBounces = 0; // v15.7 ピンボール壁/バンパー/柱/角ポール反射カウント（最大2・BANK HIT!報酬）
    this.turnLastBankAt = -9999;
    this.turnLastBankTarget = null;

    // どこでも引っ張り操作 ＆ 中心戻しキャンセル用ステート
    this.dragging = false;
    this.activeDragBody = null;
    this.dragAnchor = { x: 0, y: 0 };
    this.dragPos = { x: 0, y: 0 };
    this.dragPeakDist = 0;
    this.dragHitMax = false;
    this.trajectoryCache = null;
    this.lastTrajCalcAt = 0;

    this.camShake = new TraumaCamera({ maxPx: 26, maxRot: 0.015, decayPerSec: 2.0 });
    this._shakeLegacy = 0;
    this.hitStopUntil = 0;
    this.finishZoom = null; // スマブラ風 王手フィニッシュズーム演出
    this.impactZoomPunch = null; // 強ヒット時の軽快スプリング・マイクロズームパンチ（爽快感アップ！）
    this.finishZoomTriggeredThisTurn = false; // 1ショット内でフィニッシュズームが2回以上重複発動するバグを完全防止
    this.finished = false;

    // ステージ選択（Tiled互換JSON駆動：標準土俵 / ツルツル氷の床 / ゴツゴツ石の床）＆統一パレット
    this.stageTheme = (opts.stageTheme === 'ice' || opts.stageTheme === 'stone') ? opts.stageTheme : 'standard';
    this.stageSpec = getOhajikiStageSpec(this.stageTheme);
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('ohajiki', this.baseSeed);
    this.events = new GameEventQueue();
    this.wallShardPool = new ObjectPool(96, () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      angle: 0,
      vAngle: 0,
      pts: [],
      color: '#3ec6ff',
      highlight: 'rgba(255, 255, 255, 0.55)',
      born: 0,
      dur: 680
    }));
    this.events.on('WALL_BREAK', ({ wall, vel, isSp, wasIntact }) => {
      this.spawnWallVoronoiShards(wall, vel, isSp, wasIntact);
    });
    this.sizeMode = (opts.sizeMode === 'mini' || opts.sizeMode === 'big')
      ? opts.sizeMode
      : (opts.bigEveryone ? 'big' : 'normal');
    this.bigEveryone = this.sizeMode === 'big';
    this.happeningEnabled = false;
    this.activeHappening = this.stageTheme === 'ice'
      ? HAPPENING_EVENTS[0]
      : HAPPENING_EVENTS[HAPPENING_EVENTS.length - 1];

    this.activeShotTurnShooter = null;
    this.fighterTouchedDuringTurn = false;

    this.matchStats = {
      p1: { spinsRad: 0, wallHits: 0, harisenHits: 0, selfDestructs: 0, clonesSpawned: 0 },
      p2: { spinsRad: 0, wallHits: 0, harisenHits: 0, selfDestructs: 0, clonesSpawned: 0 }
    };

    this.popups = [];
    this.particles = [];
    this.hitFlashes = [];
    this.smokePuffs = [];
    this.shockRings = [];
    this.emotes = [];
    this.proBalloons = [];
    this.clones = [];
    this.raidAllies = [];
    this.activeItems = [];

    this.walls = [];
    this.cornerPosts = [];
    this.bumpers = [];
    this.miniPillars = [];
    this.dashPads = [];
    this.mochiPads = [];
    this.roulettePads = [];
    this.rouletteSpinSeq = 0;
    this.flyingDestroyedProps = [];
    this.pendingBodyRemovals = [];
    this.speedBursts = [];
    this.miracleBeams = [];
    this.ricochetFlashes = [];
    this.spMaxCutin = null;
    this.turnCutin = null;
    this.turnInputUnlockAt = 0;
    this.harisens = [];

    this.hitFlashImg = new Image(); this.hitFlashImg.src = '/assets/ui/hit_flash.png';
    this.impactSheetImg = new Image(); this.impactSheetImg.src = '/assets/ui/vfx_impact_sheet.png';
    this.smokeSheetImg = new Image(); this.smokeSheetImg.src = '/assets/ui/vfx_smoke_sheet.png';
    this.hudWingP1Img = new Image(); this.hudWingP1Img.src = '/assets/ui/hud_wing_p1.png';
    this.hudWingP2Img = new Image(); this.hudWingP2Img.src = '/assets/ui/hud_wing_p2.png';
    this.hudRoundBurstImg = new Image(); this.hudRoundBurstImg.src = '/assets/ui/hud_round_burst.png';
    this.hudRoundEmblem3dImg = (typeof Image !== 'undefined') ? Object.assign(new Image(), { src: '/assets/ui/hud_round_emblem_3d.png' }) : null;
    this._legacyHudRender = false;

    // Phase 2 高精細ステージ基盤アセット（床3種・クッション壁2種・コーナーポスト）＋オフスクリーンキャッシュ
    this._floorCacheCanvas = null;
    this._floorCacheKey = '';
    this._legacyStageRender = false;
    const mkImg = (src) => {
      if (typeof Image === 'undefined') return null;
      const im = new Image();
      im.src = src;
      return im;
    };
    this.stageFloorImgs = {
      standard: mkImg('/assets/stage/ohajiki/floor_standard.jpg'),
      ice: mkImg('/assets/stage/ohajiki/floor_ice.jpg?v=1232'),
      stone: mkImg('/assets/stage/ohajiki/floor_stone.jpg?v=1232')
    };
    this.wallIntactImg = mkImg('/assets/stage/ohajiki/wall_intact.png');
    this.wallCrackedImg = mkImg('/assets/stage/ohajiki/wall_cracked.png');
    this.cornerPostImg = mkImg('/assets/stage/ohajiki/corner_post.png');

    // Phase 3 高精細3Dトイ罠5種＆アイテム5種（薄め黒縁・透過PNG）
    this._legacyPropsRender = false;
    this.propImgs = {
      trap_star_bumper: mkImg('/assets/props/ohajiki/trap_star_bumper.png'),
      trap_mini_pillar: mkImg('/assets/props/ohajiki/trap_mini_pillar.png'),
      trap_mochi_pad: mkImg('/assets/props/ohajiki/trap_mochi_pad.png'),
      trap_roulette_base: mkImg('/assets/props/ohajiki/trap_roulette_base.png'),
      trap_roulette_arrow: mkImg('/assets/props/ohajiki/trap_roulette_arrow.png'),
      trap_harisen: mkImg('/assets/props/ohajiki/trap_harisen.png'),
      item_big: mkImg('/assets/props/ohajiki/item_big.png'),
      item_bunshin: mkImg('/assets/props/ohajiki/item_bunshin.png'),
      item_turbo: mkImg('/assets/props/ohajiki/item_turbo.png'),
      item_heal: mkImg('/assets/props/ohajiki/item_heal.png'),
      item_sp_max: mkImg('/assets/props/ohajiki/item_sp_max.png')
    };

    // PixiJS v8 共通GPU描画ステージ（Nano Banana実画像パーツ60fps VFX＆単一WebGL統合）
    this.pixiHost = new PixiStageHost(canvas, { preloadAssets: OHAJIKI_PIXI_VFX_ASSETS });
    this.overlayCanvas = (typeof document !== 'undefined' && typeof document.createElement === 'function')
      ? document.createElement('canvas')
      : null;
    this.overlayCtx = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;

    this.engine = Matter.Engine.create({ gravity: { x: 0, y: 0 } });
    this.setupWorld(p1Fighter, p2Fighter);
    this.bindInput();
  }

  getNaturalBaseScale(_label) {
    if (this.sizeMode === 'big') return 1.44;
    if (this.sizeMode === 'mini') return 0.74;
    return 1.14;
  }

  getFatScale(label) {
    return Math.min(1.85, Math.max(1.26, this.getNaturalBaseScale(label) * 1.32));
  }

  getStageDragMult() {
    return this.stageSpec?.frictionAirMult || 1.0;
  }

  getStageRestitution(isFatRound, isClone) {
    if (isFatRound) return 0.32;
    if (isClone) return 1.02;
    const specRest = this.stageSpec?.restitutionMult ?? 1.0;
    return specRest < 0.999 ? specRest : 0.91;
  }

  createBody(x, y, fighter, label, scaleMult = 1.0, isClone = false, isFatRound = false) {
    const r = 45 * scaleMult;
    const drawSize = 108 * scaleMult;
    // 通常/石床で高SPEED型が低摩擦すぎて被弾・自爆滑りするペナルティを防止（氷床は本来の滑走感を維持）
    const rawDrag = 0.024 - ((fighter.stats.speed || 60) / 100) * 0.010;
    const baseDrag = this.stageTheme === 'ice' ? rawDrag : Math.max(0.0172, rawDrag);
    const airDrag = baseDrag * this.getStageDragMult();
    const isRaidAlly = label === 'raid_ally';
    const miniDensityMult = (this.sizeMode === 'mini' && !isClone && !isFatRound) ? 0.84 : 1.0;
    const bodyDensity = isClone
      ? 0.00075
      : isRaidAlly
        ? 0.0016
        : (0.0014 + ((fighter.stats.weight || 60) / 100) * 0.0026) * scaleMult * miniDensityMult;
    const rest = this.getStageRestitution(isFatRound, isClone);

    let body = null;
    let spriteOffsetX = 0;
    let spriteOffsetY = 0;

    if (isFatRound) {
      // どすこい太り中：丸い○形コライダーでドシッと低反発に転がる
      body = Matter.Bodies.circle(x, y, 47 * scaleMult, {
        restitution: rest,
        frictionAir: airDrag * 1.18,
        density: bodyDensity * 1.18,
        collisionFilter: { category: CAT_FIGHTER, mask: MASK_NORMAL },
        label
      });
    } else {
      // バランスタワー共通の「64x64 滑らか凹輪郭＋3D厚み・人体質量分布」で高精度剛体を生成！
      // 脇・股・手足の凹凸と「胴体ヘビー／手足ライト」の重心・慣性モーメントがそのままおはじき挙動に活きる！
      const drawable = getFighterDrawable(fighter, false);
      const profile = extractSmoothHumanColliders(drawable);
      if (profile && profile.fixtures && profile.fixtures.length > 0) {
        const subParts = [];
        for (const fx of profile.fixtures) {
          if (!fx.verts || fx.verts.length < 3) continue;
          const pts = fx.verts.map(([nx, ny]) => ({ x: nx * drawSize, y: ny * drawSize }));
          // ポリゴンの厳密な面積重心を算出し、スプライト中心(0,0)基準の正しい座標へ配置
          let sArea = 0;
          let pcx = 0;
          let pcy = 0;
          for (let i = 0; i < pts.length; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % pts.length];
            const cross = a.x * b.y - b.x * a.y;
            sArea += cross;
            pcx += (a.x + b.x) * cross;
            pcy += (a.y + b.y) * cross;
          }
          if (Math.abs(sArea) < 4) continue;
          const cx = pcx / (3 * sArea);
          const cy = pcy / (3 * sArea);
          const sub = Matter.Bodies.fromVertices(cx, cy, [pts], {
            restitution: rest,
            friction: Math.max(0.18, (fx.friction || 0.72) * 0.44),
            density: bodyDensity * Math.max(0.35, fx.densityFactor || 1.0),
            collisionFilter: { category: CAT_FIGHTER, mask: MASK_NORMAL },
            label
          }, true);
          if (sub) {
            const flatSubs = (sub.parts && sub.parts.length > 1) ? sub.parts.slice(1) : [sub];
            for (const sp of flatSubs) {
              sp.thicknessRatio = fx.thicknessRatio ?? 0.5;
              sp.densityFactor = fx.densityFactor ?? 1.0;
              sp.collisionFilter.category = CAT_FIGHTER;
              sp.collisionFilter.mask = MASK_NORMAL;
              subParts.push(sp);
            }
          }
        }
        if (subParts.length > 0) {
          body = Matter.Body.create({
            parts: subParts,
            restitution: rest,
            frictionAir: airDrag,
            collisionFilter: { category: CAT_FIGHTER, mask: MASK_NORMAL },
            label
          });
          // Matter.Body.create が算出した真の重心(body.position)から描画オフセットを厳密同期！
          spriteOffsetX = -body.position.x;
          spriteOffsetY = -body.position.y;
          Matter.Body.setPosition(body, { x, y });
        }
      }

      if (!body) {
        const verts = fighter.hull.map((p) => ({ x: p.x * r, y: p.y * r }));
        body = Matter.Bodies.fromVertices(x, y, [verts], {
          restitution: rest,
          frictionAir: airDrag,
          density: bodyDensity,
          collisionFilter: { category: CAT_FIGHTER, mask: MASK_NORMAL },
          label
        });
      }
    }
    if (!body) {
      body = Matter.Bodies.circle(x, y, 38 * scaleMult, {
        restitution: rest,
        frictionAir: airDrag,
        density: bodyDensity,
        collisionFilter: { category: CAT_FIGHTER, mask: MASK_NORMAL },
        label
      });
    }
    if (body.parts) {
      body.parts.forEach((pt) => {
        pt.collisionFilter.category = CAT_FIGHTER;
        pt.collisionFilter.mask = MASK_NORMAL;
      });
    }
    body.fighter = fighter;
    body.isClone = isClone;
    body.isFatRound = Boolean(isFatRound);
    body.spriteOffsetX = spriteOffsetX;
    body.spriteOffsetY = spriteOffsetY;
    body.hurtUntil = 0;
    body.damage = 0;
    body.scaleMult = scaleMult;
    body.bigTurns = 0;
    body.turboReady = false;
    body.spGauge = 0;
    body.spUsedCount = 0;
    body.spArmed = false;
    body.spActiveShot = false;
    body.spType = null;
    body.spMirageReflected = false;
    body.spMirageBounceCount = 0;
    body.spMirageTargetUntil = 0;
    body.spVictim = null;
    body.armorTurns = 0;
    body.lastDashAt = 0;
    body.lastMochiAt = 0;
    body.lastRouletteAt = 0;
    body.rouletteHold = null;
    body.lastHarisenAt = 0;
    body.squashAt = 0;
    body.squashAng = 0;
    body.squashPower = 0.75;
    body.trail = [];
    body.lastTrailAt = 0;
    return body;
  }

  refreshBodyPhysicsForHappening(body) {
    if (!body) return;
    const isFat = (body.bigTurns || 0) > 0;
    const rawDrag = 0.024 - ((body.fighter.stats.speed || 60) / 100) * 0.010;
    const baseDrag = this.stageTheme === 'ice' ? rawDrag : Math.max(0.0172, rawDrag);
    body.frictionAir = baseDrag * this.getStageDragMult() * (isFat ? 1.18 : 1.0);
    // 太り中は跳ね返り（反発）を大幅に弱くし、石の床では重く鈍いバウンドにする
    body.restitution = this.getStageRestitution(isFat, Boolean(body.isClone));
  }

  triggerJellySquash(body, worldImpactAng, power = 0.8) {
    if (!body) return;
    body.squashAt = performance.now();
    body.squashAng = worldImpactAng;
    body.squashPower = Math.max(0.48, Math.min(1.32, power * 1.12));
  }

  clearAllClones(withSmoke = false) {
    this.clones.forEach((cl) => {
      if (withSmoke) {
        this.spawnBurst(cl.position.x, cl.position.y, '#e2d4ff', 10);
      }
      try { Matter.Composite.remove(this.engine.world, cl); } catch (_) {}
    });
    this.clones = [];
  }

  spawnBunshinClones(ownerLabel) {
    const owner = ownerLabel === 'p1' ? this.p1 : this.p2;
    if (!owner) return;
    // 同じプレイヤーの古い分身があれば入れ替え（分身は1体だけ召喚し、本物と見分けがつかない心理戦に！）
    this.clones = this.clones.filter((cl) => {
      if (cl.ownerLabel === ownerLabel) {
        try { Matter.Composite.remove(this.engine.world, cl); } catch (_) {}
        return false;
      }
      return true;
    });

    const baseAng = Math.atan2(ARENA_Y - owner.position.y, CENTER - owner.position.x);
    const side = Math.random() > 0.5 ? 1 : -1;
    const a = baseAng + side * 0.85;
    const cx = Math.max(150, Math.min(STAGE_SIZE - 150, owner.position.x + Math.cos(a) * 92));
    const cy = Math.max(ARENA_Y - 300, Math.min(ARENA_Y + 300, owner.position.y + Math.sin(a) * 92));
    const ownerScale = owner.scaleMult || this.getNaturalBaseScale(ownerLabel);
    const ownerFat = (owner.bigTurns || 0) > 0;
    const cl = this.createBody(cx, cy, owner.fighter, 'clone', ownerScale, true, ownerFat);
    cl.ownerLabel = ownerLabel;
    cl.turnsLeft = 3;
    cl.damage = owner.damage || 0;
    cl.bigTurns = owner.bigTurns || 0;
    Matter.Body.setAngle(cl, owner.angle);
    Matter.Body.setVelocity(cl, { x: Math.cos(a) * 5.8, y: Math.sin(a) * 5.8 });
    Matter.Body.setAngularVelocity(cl, side * 0.16);
    Matter.Composite.add(this.engine.world, cl);
    this.clones.push(cl);

    // 本物と分身の両方から煙パフを出して「どっちが本物!?」の駆け引きを演出！
    this.spawnBurst(cx, cy, '#d0a8ff', 14);
    this.spawnSmokePuff(cx, cy, 130, { isClone: true, tint: 'rgba(233, 213, 255, 0.80)' });
    this.spawnSmokePuff(owner.position.x, owner.position.y, 130, { isClone: true, tint: 'rgba(233, 213, 255, 0.80)' });
    this.matchStats[ownerLabel].clonesSpawned += 1;
  }

  spawnProQuipBalloon(fighter, slotKey, kind, x, y, offsetSide = 0) {
    if (!fighter) return;
    const now = performance.now();
    const quips = sanitizeFighterQuips(fighter.quips, slotKey === 'p1' ? 0 : 1);
    const line = kind === 'attack' ? quips.attack : kind === 'fall' ? quips.fall : quips.hit;
    if (!line) return;

    this.proBalloons = this.proBalloons.filter((b) => b.slotKey !== slotKey);
    if (this.proBalloons.length >= 3) this.proBalloons.shift();

    const ox = offsetSide * 88;
    const oy = kind === 'attack' ? -92 : kind === 'hit' ? -144 : -68;
    this.proBalloons.push({
      slotKey,
      fighter,
      kind,
      icon: quips.icon || '💢',
      text: line,
      useHurt: kind !== 'attack',
      x: Math.max(162, Math.min(STAGE_SIZE - 162, x + ox)),
      y: Math.max(128, Math.min(STAGE_SIZE - 82, y + oy)),
      born: now,
      dur: kind === 'fall' ? 2400 : 1650
    });
  }

  clearRaidAllies() {
    this.raidAllies.forEach((al) => {
      try { Matter.Composite.remove(this.engine.world, al); } catch (_) {}
    });
    this.raidAllies = [];
  }

  spawnRaidAllySquad(waveNum = 0) {
    this.clearRaidAllies();
    if (this.chaosMode !== 'boss_raid') return;
    const spots = [
      { x: CENTER - 148, y: P2_SPAWN_Y + 26 },
      { x: CENTER + 148, y: P2_SPAWN_Y + 26 }
    ];
    spots.forEach((pt, idx) => {
      const pickF = (!this.isOnline)
        ? (this.pickNextRosterChallenger(waveNum * 3 + idx + 1) || this.p2.fighter)
        : this.p2.fighter;
      const ally = this.createBody(pt.x, pt.y, pickF, 'raid_ally', 0.88, false);
      ally.damage = 0;
      ally.allyName = sanitizeTag(pickF.title, `護衛${idx + 1}`);
      Matter.Composite.add(this.engine.world, ally);
      this.raidAllies.push(ally);
      this.spawnBurst(pt.x, pt.y, '#ff5e9c', 14);
    });
  }

  pickNextRosterChallenger(indexSeed) {
    if (!this.rosterPool || this.rosterPool.length === 0) return this.p2?.fighter;
    if (this.rosterPool.length === 1) return this.rosterPool[0];
    const candidates = this.rosterPool.filter((f) => f.id !== this.p1?.fighter?.id);
    const pool = candidates.length > 0 ? candidates : this.rosterPool;
    return pool[Math.abs(indexSeed) % pool.length];
  }

  applyFighterScale(label, newScale) {
    const oldBody = label === 'p1' ? this.p1 : this.p2;
    const wantFatRound = (oldBody.bigTurns || 0) > 0;
    if (Math.abs((oldBody.scaleMult || 1) - newScale) < 0.02 && Boolean(oldBody.isFatRound) === wantFatRound) return;
    const pos = { x: oldBody.position.x, y: oldBody.position.y };
    const vel = { x: oldBody.velocity.x, y: oldBody.velocity.y };
    const ang = oldBody.angle;
    const angVel = oldBody.angularVelocity;

    Matter.Composite.remove(this.engine.world, oldBody);
    const rebuilt = this.createBody(pos.x, pos.y, oldBody.fighter, label, newScale, false, wantFatRound);
    rebuilt.damage = oldBody.damage;
    rebuilt.bigTurns = oldBody.bigTurns;
    rebuilt.turboReady = oldBody.turboReady;
    rebuilt.spGauge = oldBody.spGauge || 0;
    rebuilt.spUsedCount = oldBody.spUsedCount || 0;
    rebuilt.spArmed = Boolean(oldBody.spArmed);
    rebuilt.spActiveShot = Boolean(oldBody.spActiveShot);
    rebuilt.spType = oldBody.spType || null;
    rebuilt.spMirageReflected = Boolean(oldBody.spMirageReflected);
    rebuilt.spMirageBounceCount = oldBody.spMirageBounceCount || 0;
    rebuilt.spMirageTargetUntil = oldBody.spMirageTargetUntil || 0;
    rebuilt.spVictim = oldBody.spVictim || null;
    rebuilt.armorTurns = oldBody.armorTurns || 0;
    const passMode = rebuilt.spActiveShot
      ? ((rebuilt.spType === 'speed' && rebuilt.spMirageBounceCount < 2) ? 'gimmick_only' : 'all')
      : (rebuilt.spVictim && rebuilt.spVictim.spType === 'power' ? 'gimmick_only' : false);
    this.setSpPassThrough(rebuilt, passMode);
    rebuilt.hurtUntil = oldBody.hurtUntil;
    rebuilt.lastDashAt = oldBody.lastDashAt || 0;
    rebuilt.trail = oldBody.trail || [];
    Matter.Body.setAngle(rebuilt, ang);
    Matter.Body.setVelocity(rebuilt, vel);
    Matter.Body.setAngularVelocity(rebuilt, angVel);
    Matter.Composite.add(this.engine.world, rebuilt);

    if (label === 'p1') this.p1 = rebuilt;
    else this.p2 = rebuilt;
    if (this.activeShotTurnShooter === oldBody) this.activeShotTurnShooter = rebuilt;
    if (this.activeDragBody === oldBody) this.activeDragBody = rebuilt;
  }

  // 単一参照互換（既存テスト・外部スクリプトとの100%互換を維持しつつ複数同時出現をサポート）
  get activeItem() {
    return this.activeItems && this.activeItems.length > 0 ? this.activeItems[0] : null;
  }

  set activeItem(val) {
    if (!val) this.activeItems = [];
    else if (Array.isArray(val)) this.activeItems = val.filter(Boolean);
    else this.activeItems = [val];
  }

  getSpRemainingUses(body) {
    if (!body) return 0;
    return Infinity;
  }

  setSpPassThrough(body, mode) {
    if (!body) return;
    let mask = MASK_NORMAL;
    if (mode === 'gimmick_only') mask = MASK_SP_PASS_GIMMICK;
    else if (mode === 'all' || mode === true) mask = MASK_SP_PASS;
    body.collisionFilter.mask = mask;
    if (Array.isArray(body.parts)) {
      body.parts.forEach((pt) => {
        pt.collisionFilter.mask = mask;
      });
    }
  }

  get shake() {
    return this._shakeLegacy || 0;
  }

  set shake(val) {
    const v = Number(val) || 0;
    this._shakeLegacy = v;
    if (v > 0.5 && this.camShake) {
      this.camShake.addFromLegacyShake(v);
    }
  }

  addSpGauge(body, gain) {
    if (!body) return;
    if (this.getSpRemainingUses(body) <= 0) {
      body.spGauge = 0;
      body.spArmed = false;
      this.notifySpUI();
      return;
    }
    const prev = body.spGauge || 0;
    body.spGauge = Math.max(0, Math.min(100, Math.round(prev + gain)));
    const actorLabel = body === this.p1 ? 'p1' : 'p2';
    if (prev < 100 && body.spGauge >= 100) {
      const now = performance.now();
      this.spMaxCutin = {
        born: now,
        dur: 980,
        ownerName: this.getPlayerDisplayTag(actorLabel),
        label: actorLabel
      };
      this.spawnBurst(body.position.x, body.position.y, '#ffe047', 22);
      if (this.isLocal2P || actorLabel === this.myLabel) {
        playSE('confirm_big', 0.92);
        playComicFoley('sp_charge_max', 0.62);
        announceAction('sp_ready', `${this.getPlayerDisplayTag(actorLabel)}、\n必殺SP MAXだァ！`, { minGapMs: 700 });
      }
    }
    this.notifySpUI();
  }

  getSpTargetBody() {
    if (this.isLocal2P) {
      if (this.turnMode === 'simul') {
        return this.simulLocalStep === 'p2' ? this.p2 : this.p1;
      }
      return this.turn === 'p2' ? this.p2 : this.p1;
    }
    return this.myLabel === 'p1' ? this.p1 : this.p2;
  }

  notifySpUI() {
    const b = this.getSpTargetBody();
    if (!b) return;
    const label = b === this.p1 ? 'p1' : 'p2';
    const rem = this.getSpRemainingUses(b);
    const exhausted = rem <= 0;
    this.callbacks.onSpUpdate?.({
      gauge: exhausted ? 0 : (b.spGauge || 0),
      armed: !exhausted && Boolean(b.spArmed),
      ready: !exhausted && (b.spGauge || 0) >= 100,
      remainingUses: rem,
      maxUses: this.spMaxUses,
      exhausted,
      ownerName: this.getPlayerDisplayTag(label),
      spProfile: getFighterSpProfile(b.fighter)
    });
  }

  toggleSpArmed() {
    if (this.finished || this.koSequence || this.readyLocked) return false;
    const b = this.getSpTargetBody();
    if (!b || this.getSpRemainingUses(b) <= 0 || (b.spGauge || 0) < 100) return false;
    b.spArmed = !b.spArmed;
    playSE(b.spArmed ? 'confirm_big' : 'cancel', 0.88);
    if (b.spArmed) {
      this.spawnBurst(b.position.x, b.position.y, '#ffe047', 18);
      this.shockRings.push({ x: b.position.x, y: b.position.y, maxR: 88, color: '#ffe047', born: performance.now(), dur: 300 });
    }
    this.notifySpUI();
    return b.spArmed;
  }

  triggerEmote(actorLabel, icon, text, fromRemote = false) {
    const cleanLabel = actorLabel === 'p2' ? 'p2' : 'p1';
    const now = performance.now();
    this.emotes = this.emotes.filter((e) => e.label !== cleanLabel);
    this.emotes.push({
      label: cleanLabel,
      icon: String(icon || '🔥'),
      text: String(text || 'ナイス!').slice(0, 10),
      born: now,
      dur: 2200
    });
    playComicFoley('stamp_pop', 0.58);
    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'emote', actor: cleanLabel, icon, text });
    }
  }

  computeFunnyMatchAward() {
    const s1 = this.matchStats.p1;
    const s2 = this.matchStats.p2;
    const rot1 = Math.max(1, Math.round(s1.spinsRad / (Math.PI * 2)));
    const rot2 = Math.max(1, Math.round(s2.spinsRad / (Math.PI * 2)));

    if (s1.selfDestructs > 0 || s2.selfDestructs > 0) {
      const who = s1.selfDestructs >= s2.selfDestructs ? this.p1Name : this.p2Name;
      const cnt = Math.max(s1.selfDestructs, s2.selfDestructs);
      return `🏆 本日の芸術的自爆王：${who}（誰も触らずオウンゴール ${cnt}回）`;
    }
    if (s1.harisenHits + s2.harisenHits >= 2) {
      const who = s1.harisenHits >= s2.harisenHits ? this.p1Name : this.p2Name;
      const cnt = Math.max(s1.harisenHits, s2.harisenHits);
      return `💥 ハリセンツッコミ被害者賞：${who}（スパーン被弾 ${cnt}回）`;
    }
    if (s1.clonesSpawned + s2.clonesSpawned >= 4) {
      const who = s1.clonesSpawned >= s2.clonesSpawned ? this.p1Name : this.p2Name;
      const cnt = Math.max(s1.clonesSpawned, s2.clonesSpawned);
      return `✨ 自分の顔面増殖させすぎ賞：${who}（分身召喚 ${cnt}体）`;
    }
    if (Math.max(rot1, rot2) >= 4) {
      const who = rot1 >= rot2 ? this.p1Name : this.p2Name;
      return `🌀 目が回る扇風機キャラで賞：${who}（試合中に合計 ${Math.max(rot1, rot2)}大回転！）`;
    }
    const who = s1.wallHits >= s2.wallHits ? this.p1Name : this.p2Name;
    const wCnt = Math.max(1, s1.wallHits, s2.wallHits);
    return `💥 全力顔面クラッシャー賞：${who}（クッション壁へ顔面激突 ${wCnt}回）`;
  }

  getMatchResultSummary() {
    let award = this.computeFunnyMatchAward();
    if (this.chaosMode === 'hundred_slash') {
      award = this.p1Wins >= 100
        ? `👑 伝説達成！リスナー100人斬り完全制覇（${this.p1Name}）`
        : `⚔️ 百人組手チャレンジ記録：連続 ${this.p1Wins} 人斬り達成！（${this.p1Name}）`;
    } else if (this.chaosMode === 'boss_raid') {
      award = this.p2Wins >= 1
        ? `👹 巨大レイドボス討伐達成！リスナー軍団の大金星！（ボス最終蓄積 ${this.p1.damage}%）`
        : `👑 魔王ボス防衛成功！リスナー軍団 ${this.p1Wins} ウェーブ完全返り討ち！`;
    }
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      targetWins: this.targetWins,
      roundsPlayed: this.currentRound,
      turnMode: this.turnMode,
      chaosMode: this.chaosMode,
      chaosBadge: CHAOS_MODES[this.chaosMode]?.badge || '',
      funnyAward: award,
      maxKmh: Math.round(this.maxHitKmh || 0),
      p1Fighter: this.p1?.fighter,
      p2Fighter: this.p2?.fighter
    };
  }

  createSingleWallBody(i, hpValue, isRepaired = false) {
    const segCount = 10;
    const segLen = 230;
    const segThick = 28;
    const theta = (i * Math.PI * 2) / segCount;
    const wx = CENTER + Math.cos(theta) * WALL_RADIUS;
    const wy = ARENA_Y + Math.sin(theta) * WALL_RADIUS;
    const wBody = Matter.Bodies.rectangle(wx, wy, segLen, segThick, {
      isStatic: true,
      angle: theta + Math.PI / 2,
      restitution: 1.08,
      friction: 0.04,
      collisionFilter: { category: CAT_WALL, mask: MASK_NORMAL },
      label: 'cushion_wall'
    });
    wBody.wallIndex = i;
    wBody.theta = theta;
    wBody.segLen = segLen;
    wBody.segThick = segThick;
    wBody.maxHp = 2;
    wBody.hp = hpValue;
    wBody.repairTurns = 0;
    wBody.isRepaired = isRepaired;
    wBody.baseColor = isRepaired ? WALL_REPAIRED_COLOR : WALL_BASE_COLOR;
    wBody.lastHitAt = -1000;
    return wBody;
  }

  buildRingCushionWalls() {
    this.walls.forEach((w) => {
      try { Matter.Composite.remove(this.engine.world, w); } catch (_) {}
    });
    this.cornerPosts.forEach((cp) => {
      try { Matter.Composite.remove(this.engine.world, cp); } catch (_) {}
    });

    this.walls = [];
    this.cornerPosts = [];
    const segCount = 10;

    const initWallHp = this.chaosMode === 'one_hit' ? 1 : 2;
    for (let i = 0; i < segCount; i++) {
      const wBody = this.createSingleWallBody(i, initWallHp, false);
      this.walls.push(wBody);

      const jointTheta = ((i + 0.5) * Math.PI * 2) / segCount;
      const px = CENTER + Math.cos(jointTheta) * WALL_RADIUS;
      const py = ARENA_Y + Math.sin(jointTheta) * WALL_RADIUS;
      const post = Matter.Bodies.circle(px, py, 14, {
        isStatic: true,
        restitution: 1.18,
        friction: 0.02,
        collisionFilter: { category: CAT_GIMMICK, mask: MASK_NORMAL },
        label: 'corner_post'
      });
      this.cornerPosts.push(post);
    }
    Matter.Composite.add(this.engine.world, [...this.walls, ...this.cornerPosts]);
  }

  restoreAllWallsFull() {
    for (let i = 0; i < this.walls.length; i++) {
      const oldW = this.walls[i];
      const targetHp = this.chaosMode === 'one_hit' ? 1 : 2;
      if (oldW.hp <= 0) {
        const fresh = this.createSingleWallBody(i, targetHp, false);
        this.walls[i] = fresh;
        Matter.Composite.add(this.engine.world, fresh);
      } else {
        oldW.hp = targetHp;
        oldW.maxHp = 2;
        oldW.repairTurns = 0;
        oldW.isRepaired = false;
        oldW.baseColor = WALL_BASE_COLOR;
      }
    }
    // POWER必殺で吹き飛ばされた壁間ポールも次ラウンドで全10本復元！
    this.cornerPosts.forEach((cp) => {
      try { Matter.Composite.remove(this.engine.world, cp); } catch (_) {}
    });
    this.cornerPosts = [];
    const segCount = Math.max(1, this.walls.length || 10);
    for (let i = 0; i < segCount; i++) {
      const jointTheta = ((i + 0.5) * Math.PI * 2) / segCount;
      const px = CENTER + Math.cos(jointTheta) * WALL_RADIUS;
      const py = ARENA_Y + Math.sin(jointTheta) * WALL_RADIUS;
      const post = Matter.Bodies.circle(px, py, 14, {
        isStatic: true,
        restitution: 1.18,
        friction: 0.02,
        collisionFilter: { category: CAT_GIMMICK, mask: MASK_NORMAL },
        label: 'corner_post'
      });
      this.cornerPosts.push(post);
    }
    Matter.Composite.add(this.engine.world, this.cornerPosts);
  }

  processWallAutoRepairs() {
    if (this.climaxTriggered) return;
    let repairedCount = 0;
    for (let i = 0; i < this.walls.length; i++) {
      const w = this.walls[i];
      if (w.hp <= 0 && w.repairTurns > 0) {
        w.repairTurns--;
        if (w.repairTurns <= 0) {
          const rebuilt = this.createSingleWallBody(i, 1, true);
          // 修復セーフティ：穴のフチにキャラ・分身・護衛が居座っていたら、壁に挟まれないようそっと内側へ退避！
          const allMovers = [this.p1, this.p2, ...this.clones, ...this.raidAllies].filter(Boolean);
          for (const mb of allMovers) {
            const distToWall = Math.hypot(mb.position.x - rebuilt.position.x, mb.position.y - rebuilt.position.y);
            if (distToWall < 74 * (mb.scaleMult || 1.0)) {
              const inAng = Math.atan2(ARENA_Y - mb.position.y, CENTER - mb.position.x);
              const safeR = Math.max(120, WALL_RADIUS - 68 * (mb.scaleMult || 1.0));
              const curR = Math.hypot(mb.position.x - CENTER, mb.position.y - ARENA_Y);
              if (curR > safeR) {
                const fromC = Math.atan2(mb.position.y - ARENA_Y, mb.position.x - CENTER);
                Matter.Body.setPosition(mb, {
                  x: CENTER + Math.cos(fromC) * safeR,
                  y: ARENA_Y + Math.sin(fromC) * safeR
                });
              } else {
                Matter.Body.setPosition(mb, {
                  x: mb.position.x + Math.cos(inAng) * 28,
                  y: mb.position.y + Math.sin(inAng) * 28
                });
              }
              Matter.Body.setVelocity(mb, { x: 0, y: 0 });
              this.spawnBurst(mb.position.x, mb.position.y, '#2ee6b8', 8);
            }
          }
          this.walls[i] = rebuilt;
          Matter.Composite.add(this.engine.world, rebuilt);
          this.spawnBurst(rebuilt.position.x, rebuilt.position.y, '#2ee6b8', 14);
          this.shockRings.push({ x: rebuilt.position.x, y: rebuilt.position.y, maxR: 74, color: '#2ee6b8', born: performance.now(), dur: 320 });
          repairedCount++;
        }
      }
    }
    if (repairedCount > 0) {
      playSE('glue', 0.85);
    }
  }

  clearRandomObstacles() {
    [...this.bumpers, ...this.miniPillars].forEach((b) => {
      try { Matter.Composite.remove(this.engine.world, b); } catch (_) {}
    });
    this.bumpers = [];
    this.miniPillars = [];
    this.dashPads = [];
    this.mochiPads = [];
    this.roulettePads = [];
    this.rouletteSpinSeq = 0;
    this.flyingDestroyedProps = [];
    this.pendingBodyRemovals = [];
    this.speedBursts = [];
    this.miracleBeams = [];
    this.ricochetFlashes = [];
    this.spMaxCutin = null;
    this.turnCutin = null;
    this.turnInputUnlockAt = 0;
    this.harisens = [];
  }

  generateRandomObstacles(seedVal, avoidPoints = null) {
    this.clearRandomObstacles();
    const rng = mulberry32(seedVal);
    const totalCount = Math.max(0, Number(this.gimmickConfig?.total) || 8);
    const safeSpots = avoidPoints || [
      { x: CENTER, y: P1_SPAWN_Y, r: 108 },
      { x: CENTER, y: P2_SPAWN_Y, r: 108 },
      { x: CENTER, y: P1_SPAWN_Y - 78, r: 58 },
      { x: CENTER, y: P2_SPAWN_Y - 78, r: 58 }
    ];
    const placed = [];

    // 全5種から重複OKでランダムに総数分ピックアップ！
    const pickedKinds = [];
    for (let i = 0; i < totalCount; i++) {
      pickedKinds.push(TRAP_TYPE_POOL[Math.floor(rng() * TRAP_TYPE_POOL.length)]);
    }

    const radiusForKind = (kind) => {
      if (kind === 'bumper') return 32;
      if (kind === 'mini_pillar') return 18;
      if (kind === 'mochi_pad') return 40;
      if (kind === 'roulette_pad') return 40;
      return 34; // harisen
    };

    // 最大最小距離サンプリング（Blue-Noise分散配置）：一か所に固まらずステージ全体へ均等にバラける！
    const pickDispersedPoint = (itemR) => {
      let bestPt = null;
      let bestScore = -1e9;
      const sampleCount = 54;

      for (let s = 0; s < sampleCount; s++) {
        const ang = rng() * Math.PI * 2;
        const minR = 46;
        const maxR = Math.max(120, 344 - itemR);
        const rad = minR + Math.sqrt(rng()) * (maxR - minR);
        const x = Math.round(CENTER + Math.cos(ang) * rad);
        const y = Math.round(ARENA_Y + Math.sin(ang) * rad);

        // 初期スポーン位置（1P/2P）とは絶対に干渉しない
        let safeOk = true;
        for (const sp of safeSpots) {
          if (Math.hypot(x - sp.x, y - sp.y) < sp.r + itemR + 8) {
            safeOk = false;
            break;
          }
        }
        if (!safeOk) continue;

        // 既に配置済みの罠との最小クリアランスを計算（遠いほど高スコア！）
        let minClearance = 999;
        for (const p of placed) {
          const clearance = Math.hypot(x - p.x, y - p.y) - (p.r + itemR);
          if (clearance < minClearance) minClearance = clearance;
        }
        // スポーン付近や外周ギリギリより、全体へバランスよく散らばる座標を優先
        const edgeBonus = Math.min(36, (344 - itemR - rad) * 0.25);
        const score = minClearance + edgeBonus;
        if (score > bestScore) {
          bestScore = score;
          bestPt = { x, y, angle: rng() * Math.PI * 2 };
        }
      }

      if (bestPt && (placed.length === 0 || bestScore > 8)) {
        placed.push({ x: bestPt.x, y: bestPt.y, r: itemR });
        return bestPt;
      }
      return bestPt ? (placed.push({ x: bestPt.x, y: bestPt.y, r: itemR }), bestPt) : null;
    };

    this.dashPads = [];
    let rouletteIdx = 0;
    for (const kind of pickedKinds) {
      const itemR = radiusForKind(kind);
      const pt = pickDispersedPoint(itemR);
      if (!pt) continue;

      if (kind === 'bumper') {
        const b = Matter.Bodies.circle(pt.x, pt.y, 31, {
          isStatic: true,
          restitution: 1.26,
          collisionFilter: { category: CAT_GIMMICK, mask: MASK_NORMAL },
          label: 'bumper'
        });
        this.bumpers.push(b);
      } else if (kind === 'mini_pillar') {
        const p = Matter.Bodies.circle(pt.x, pt.y, 17, {
          isStatic: true,
          restitution: 1.18,
          collisionFilter: { category: CAT_GIMMICK, mask: MASK_NORMAL },
          label: 'mini_pillar'
        });
        p.pillarColor = '#ffd034';
        this.miniPillars.push(p);
      } else if (kind === 'mochi_pad') {
        this.mochiPads.push({ x: pt.x, y: pt.y, r: 40, squishAt: 0 });
      } else if (kind === 'roulette_pad') {
        this.roulettePads.push({ x: pt.x, y: pt.y, r: 40, idx: rouletteIdx++, displayAngle: pt.angle, launchFlashAt: 0 });
      } else if (kind === 'harisen') {
        this.harisens.push({ x: pt.x, y: pt.y, r: 44, restAngle: pt.angle, swingAt: 0 });
      }
    }

    Matter.Composite.add(this.engine.world, [...this.bumpers, ...this.miniPillars]);
  }

  computeMirageBounceVel(vx, vy, wallTheta, nextBounce) {
    const spd = Math.hypot(vx, vy);
    const nx = Math.cos(wallTheta);
    const ny = Math.sin(wallTheta);
    const dot = vx * nx + vy * ny;
    let rx = vx;
    let ry = vy;
    if (dot > 0) {
      rx = vx - 2 * dot * nx;
      ry = vy - 2 * dot * ny;
    }
    const rLen = Math.max(0.001, Math.hypot(rx, ry));
    // 超音速1.8倍仕様：壁反射ごとにさらにブースト（1壁目64〜82 / 2壁目74〜90）
    const boostSpd = nextBounce === 1
      ? Math.min(82, Math.max(64, spd * 1.26))
      : Math.min(90, Math.max(74, spd * 1.18));
    return {
      x: (rx / rLen) * boostSpd,
      y: (ry / rLen) * boostSpd
    };
  }

  /**
   * v15.7 軽めピンボール再加速の倍率算出（実機＆軌道ガイドで100%完全共有！）
   * - 無傷壁(HP2→1)＆星バンパー：1回目×1.06 / 2回目×1.10
   * - ミニ柱＆角ポール：1回目×1.04 / 2回目×1.06（急曲面での暴走を防止）
   * - ヒビ壁(HP1→0)：×1.00（速度維持のみ・自爆暴走ゼロでBANKチャージ付与）
   */
  getBankBoostMult(sourceKind, bounceNum) {
    if (bounceNum <= 0 || bounceNum > 2) return 1.0;
    if (sourceKind === 'wall_cracked') return 1.0;
    if (sourceKind === 'mini_pillar' || sourceKind === 'corner_post') {
      return bounceNum === 1 ? 1.04 : 1.06;
    }
    return bounceNum === 1 ? 1.06 : 1.10;
  }

  /**
   * v15.7 攻撃側キャラが敵に当たる前に壁・バンパー・ミニ柱・角ポールで跳ね返った際の
   * 「軽めピンボール再加速＆BANKチャージ」登録（防御側・SP・敵接触後には発動しない！）
   */
  registerActiveBankBounce(actor, targetObj, sourceKind, fxX, fxY, now) {
    if (this.turnMode !== 'turn' || !actor || actor.spActiveShot) return null;
    if (actor.label !== this.activeShotTurnShooter || this.fighterTouchedDuringTurn) return null;
    const minSpd = this.stageTheme === 'stone' ? 3.8 : 5.2;
    const curSpd = Matter.Body.getSpeed(actor);
    if (curSpd < minSpd) return null;
    if (targetObj === this.turnLastBankTarget && now - (this.turnLastBankAt || -9999) < 140) return null;
    if (now - (this.turnLastBankAt || -9999) < 55) return null;
    if ((this.turnBankBounces || 0) >= 2) return null;

    this.turnLastBankTarget = targetObj;
    this.turnLastBankAt = now;
    this.turnBankBounces = (this.turnBankBounces || 0) + 1;
    const bounceNum = this.turnBankBounces;
    const mult = this.getBankBoostMult(sourceKind, bounceNum);
    if (mult > 1.001) {
      actor._pendingBankBoost = { mult, maxCap: 26.5 };
    }

    const fxCol = bounceNum === 1 ? '#38bdf8' : '#ffe047';
    const popTxt = bounceNum === 1 ? 'BANK ×1!' : 'BANK ×2!!';
    const outAng = Math.atan2(actor.velocity.y || 0, actor.velocity.x || 1);
    playComboChime(bounceNum === 1 ? 2 : 4, bounceNum === 1 ? 0.44 : 0.56);
    this.ricochetFlashes.push({
      x: fxX,
      y: fxY,
      angle: outAng,
      color: fxCol,
      born: now,
      dur: 250
    });
    this.shockRings.push({
      x: fxX,
      y: fxY,
      maxR: bounceNum === 1 ? 74 : 96,
      color: fxCol,
      born: now,
      dur: 260
    });
    this.spawnBurst(fxX, fxY, fxCol, bounceNum === 1 ? 10 : 16);
    this.addPopup(popTxt, actor.position.x, actor.position.y - 36, fxCol);
    return { bounceNum, mult };
  }

  damageWall(wall, fighterBody, now) {
    if (!wall || wall.hp <= 0) return;
    if (now - wall.lastHitAt < 180) return;
    const speed = fighterBody ? Matter.Body.getSpeed(fighterBody) : 10;
    if (fighterBody) {
      this.triggerJellySquash(fighterBody, wall.theta, 0.55 + speed * 0.035);
      if (fighterBody.label === 'p1' || fighterBody.label === 'p2') {
        this.matchStats[fighterBody.label].wallHits++;
      }
    }
    const isSp = Boolean(fighterBody?.spActiveShot);
    const isSpVictim = Boolean(fighterBody?.spVictim && now <= fighterBody.spVictim.until);

    // S-3（SPEED最強：超加速ミラージュ反射弾）
    // ホーミング無しの純粋な鏡面反射！2回までクッション壁を割らずに超音速リコシェ！
    if (isSp && fighterBody.spType === 'speed' && (fighterBody.spMirageBounceCount || 0) < 2) {
      // 同一壁マルチパート重複衝突は100msガード、別壁への高速連続反射は25msで即発火！
      const minGap = wall === fighterBody._lastMirageWall ? 100 : 25;
      if (now - (fighterBody._lastMirageAt || 0) < minGap) return;
      const nextBounce = (fighterBody.spMirageBounceCount || 0) + 1;
      fighterBody.spMirageBounceCount = nextBounce;
      fighterBody.spMirageReflected = true;
      fighterBody.spMirageStartedAt = now;
      fighterBody.spMirageTargetUntil = now + 920;
      fighterBody._lastMirageAt = now;
      fighterBody._lastMirageWall = wall;
      const nextVel = this.computeMirageBounceVel(fighterBody.velocity.x, fighterBody.velocity.y, wall.theta, nextBounce);
      Matter.Body.setVelocity(fighterBody, nextVel);
      // Matter.jsの壁反発ソルバーに上書きされないよう、サブステップ直後にも反射速度を確定適用！
      fighterBody._pendingPostStepVel = nextVel;
      // 2回反射し終えたら3回目以降は通常処理へ（ただし直後に今跳ね返った壁を割らないよう保護）
      if (nextBounce >= 2) {
        this.setSpPassThrough(fighterBody, 'all');
      }
      wall.lastHitAt = now;
      playSE('confirm_big', 0.96);
      this.shake = 12;
      const fxCol = nextBounce === 1 ? '#00f0ff' : '#ff47d6';
      this.ricochetFlashes.push({
        x: wall.position.x,
        y: wall.position.y,
        angle: Math.atan2(nextVel.y, nextVel.x),
        color: fxCol,
        born: now,
        dur: 280
      });
      this.spawnBurst(wall.position.x, wall.position.y, fxCol, 22);
      this.spawnHitFlash(wall.position.x, wall.position.y, 155, fxCol);
      this.shockRings.push({ x: fighterBody.position.x, y: fighterBody.position.y, maxR: 135, color: fxCol, born: now, dur: 360 });
      this.addPopup(nextBounce === 1 ? 'MIRAGE 1st!!' : 'MIRAGE 2nd!!', fighterBody.position.x, fighterBody.position.y - 34, fxCol);
      return;
    }

    if (!isSp && !isSpVictim && this.chaosMode !== 'one_hit' && speed < 5.5 && (!fighterBody || fighterBody.damage < 65)) {
      playSE('bumper', 0.45);
      return;
    }

    wall.lastHitAt = now;
    const wasIntactWall = wall.hp >= 2;
    const heavyBreak = isSp || isSpVictim || this.chaosMode === 'one_hit' || (fighterBody && fighterBody.damage >= 90 && speed >= 14.0);
    wall.hp -= (isSp || isSpVictim) ? 99 : (heavyBreak ? 2 : 1);

    if (wall.hp <= 0) {
      wall.hp = 0;
      wall.repairTurns = this.climaxTriggered ? 0 : 5;
      // 同サブステップ内のMatter.jsソルバーが内向き反発しないよう即座にセンサー化！
      wall.isSensor = true;
      if (!wall._removed) {
        wall._removed = true;
        this.pendingBodyRemovals.push(wall);
      }
      if (isSp || isSpVictim) {
        this.smashPropOut('wall', wall.position.x, wall.position.y, Math.cos(wall.theta) * 28, Math.sin(wall.theta) * 28, 36, wall.angle);
        this.events.emit('WALL_BREAK', {
          wall,
          vel: { x: Math.cos(wall.theta) * 14, y: Math.sin(wall.theta) * 14 },
          isSp: true,
          wasIntact: wasIntactWall
        }, { priority: 10 });
      } else {
        playSE('wall_break', 0.96);
        this.shake = 15;
        this.spawnBurst(wall.position.x, wall.position.y, wall.baseColor, 20);
        this.spawnHitFlash(wall.position.x, wall.position.y, 136, '#ff477e');
        this.events.emit('WALL_BREAK', {
          wall,
          vel: fighterBody ? { x: fighterBody.velocity.x * 0.55, y: fighterBody.velocity.y * 0.55 } : { x: Math.cos(wall.theta) * 8, y: Math.sin(wall.theta) * 8 },
          isSp: false,
          wasIntact: wasIntactWall
        }, { priority: 8 });
      }
      announceAction('wall_break', '壁壊れちゃったヨォー！', { minGapMs: 900 });

      if (isSpVictim && fighterBody) {
        const canPierce = Boolean(fighterBody.spVictim?.canPierceIntactWall) || !wasIntactWall;
        const outX = Math.cos(wall.theta);
        const outY = Math.sin(wall.theta);
        if (canPierce) {
          // 中終盤（50%以上／POWERは35%以上）またはヒビ壁：壁ごと豪快にブチ抜いて場外へ！
          // 隣壁の角にカスって止まらないよう260msの貫通継続猶予を残し、サブステップ直後にも外向き速度を確定適用！
          fighterBody.spVictim.until = Math.min(fighterBody.spVictim.until, now + 260);
          fighterBody.spVictim.canPierceIntactWall = true;
          const pierceSpd = Math.max(22.0, speed * 0.96);
          const pVel = { x: outX * pierceSpd, y: outY * pierceSpd };
          Matter.Body.setVelocity(fighterBody, pVel);
          fighterBody._pendingPostStepVel = pVel;
          this.addPopup('壁ブチ抜き!!', wall.position.x, wall.position.y - 26, '#ff2a5f');
        } else {
          // 黄金バランス（序盤0〜49%、POWERは0〜34%＆無傷壁）：壁は一撃粉砕して穴を開けるが、相手は崖際でギリギリ踏みとどまる！
          fighterBody.spVictim = null;
          this.setSpPassThrough(fighterBody, false);
          const safeR = WALL_RADIUS - 32;
          const curAng = Math.atan2(fighterBody.position.y - ARENA_Y, fighterBody.position.x - CENTER);
          Matter.Body.setPosition(fighterBody, {
            x: CENTER + Math.cos(curAng) * safeR,
            y: ARENA_Y + Math.sin(curAng) * safeR
          });
          const saveVel = { x: -outX * 2.8, y: -outY * 2.8 };
          Matter.Body.setVelocity(fighterBody, saveVel);
          fighterBody._pendingPostStepVel = saveVel;
          Matter.Body.setAngularVelocity(fighterBody, fighterBody.angularVelocity * 0.35);
          this.addPopup('壁粉砕! 崖際セーフ!', fighterBody.position.x, fighterBody.position.y - 34, '#ffe047');
          this.spawnBurst(fighterBody.position.x, fighterBody.position.y, '#ffe047', 12);
          this.spawnSmokePuff(fighterBody.position.x, fighterBody.position.y, 92, { vx: outX * 1.1, vy: outY * 1.1 });
          this.shockRings.push({ x: fighterBody.position.x, y: fighterBody.position.y, maxR: 78, color: '#ffe047', born: now, dur: 260 });
          playComicFoley('crowd_gasp', 0.65);
        }
      } else if (heavyBreak && fighterBody) {
        const outX = Math.cos(wall.theta);
        const outY = Math.sin(wall.theta);
        // 撃った本人（攻撃側）が壁を壊して外へ吸い込まれる理不尽自爆を防止：
        // ・敵未接触時は常に安全バウンド
        // ・敵接触後の反動による壁割れも1ターンに1回だけ内側へ安全バウンド（すでに開いた穴へのダイブは通常落下）
        const isActiveShooter =
          this.turnMode === 'turn' &&
          fighterBody.label === this.activeShotTurnShooter;
        const isUntouchedSelfShooter = isActiveShooter && !this.fighterTouchedDuringTurn;
        const isReboundSelfSave = isActiveShooter && this.fighterTouchedDuringTurn && !this._selfWallSaveUsed;
        if (isUntouchedSelfShooter || isReboundSelfSave) {
          if (isReboundSelfSave) this._selfWallSaveUsed = true;
          const safeR = WALL_RADIUS - 36;
          const curAng = Math.atan2(fighterBody.position.y - ARENA_Y, fighterBody.position.x - CENTER);
          Matter.Body.setPosition(fighterBody, {
            x: CENTER + Math.cos(curAng) * safeR,
            y: ARENA_Y + Math.sin(curAng) * safeR
          });
          const saveVel = { x: -outX * 4.2, y: -outY * 4.2 };
          Matter.Body.setVelocity(fighterBody, saveVel);
          fighterBody._pendingPostStepVel = saveVel;
          this.addPopup(isReboundSelfSave ? '壁セーフ!' : '壁粉砕!!', wall.position.x, wall.position.y - 26, '#ffe047');
        } else {
          const pVel = { x: outX * Math.max(15, speed * 0.88), y: outY * Math.max(15, speed * 0.88) };
          Matter.Body.setVelocity(fighterBody, pVel);
          fighterBody._pendingPostStepVel = pVel;
        }
      } else {
        // ヒビ壁(HP1→0)割れ時も攻撃側の敵接触前ならBANKチャージ付与（暴走防止のため追加加速は×1.00）
        if (fighterBody && !isSp && !isSpVictim) {
          this.registerActiveBankBounce(fighterBody, wall, 'wall_cracked', wall.position.x, wall.position.y, now);
        }
      }
    } else {
      playSE('bumper', 0.7);
      this.shake = 6;
      this.spawnBurst(wall.position.x, wall.position.y, '#ffd034', 10);
      this.shockRings.push({ x: wall.position.x, y: wall.position.y, maxR: 56, color: '#ffd034', born: now, dur: 220 });
      // 無傷壁(HP2→1)反射：カキンッ！と軽めピンボール再加速＋BANKチャージ！
      if (fighterBody && !isSp && !isSpVictim) {
        this.registerActiveBankBounce(fighterBody, wall, 'wall_intact', wall.position.x, wall.position.y, now);
      }
    }
  }

  collapseAllRemainingWalls() {
    let brokeAny = false;
    this.walls.forEach((w) => {
      w.repairTurns = 0;
      if (w.hp > 0) {
        const wasIntact = w.hp >= 2;
        w.hp = 0;
        brokeAny = true;
        Matter.Composite.remove(this.engine.world, w);
        this.spawnBurst(w.position.x, w.position.y, w.baseColor, 8);
        this.events.emit('WALL_BREAK', {
          wall: w,
          vel: { x: Math.cos(w.theta) * 11, y: Math.sin(w.theta) * 11 },
          isSp: false,
          wasIntact
        }, { priority: 6 });
      }
    });
    if (brokeAny) {
      playSE('wall_break', 1.0);
      this.spawnHitFlash(CENTER, ARENA_Y, 180, '#ff2a5f');
      this.shake = 18;
    }
    announceAction('climax_open', 'サドンデス突入ゥ！\n全クッション崩壊＆\nリング縮小だァ！');
    this.addPopup('🔥 SUDDEN DEATH!! 全壁崩壊 & リング縮小!', CENTER, ARENA_Y, '#ff2a5f');
  }

  setupWorld(f1, f2) {
    const p1StartScale = this.getNaturalBaseScale('p1');
    const p2StartF = (this.chaosMode === 'hundred_slash' && !this.isOnline && !this.isLocal2P)
      ? this.pickNextRosterChallenger(0)
      : f2;
    this.p1 = this.createBody(CENTER, P1_SPAWN_Y, f1, 'p1', p1StartScale);
    this.p2 = this.createBody(CENTER, P2_SPAWN_Y, p2StartF, 'p2', this.getNaturalBaseScale('p2'));

    if (this.chaosMode === 'one_hit') {
      this.p1.damage = 300;
      this.p2.damage = 300;
    } else if (this.chaosMode === 'boss_raid') {
      this.p1.spGauge = 50;
    }
    if (this.chaosMode === 'hundred_slash' && !this.isOnline && !this.isLocal2P) {
      this.p2Name = sanitizeTag(p2StartF.title, '刺客1号');
    }
    Matter.Composite.add(this.engine.world, [this.p1, this.p2]);

    this.buildRingCushionWalls();
    this.generateRandomObstacles(this.baseSeed);
    if (this.chaosMode === 'boss_raid') {
      this.spawnRaidAllySquad(0);
    }

    Matter.Events.on(this.engine, 'collisionStart', (ev) => {
      if (this.koSequence) return;
      const now = performance.now();
      ev.pairs.forEach((pair) => {
        const rootA = pair.bodyA.parent || pair.bodyA;
        const rootB = pair.bodyB.parent || pair.bodyB;
        const labels = [rootA.label, rootB.label];

        if (labels.includes('cushion_wall')) {
          const wall = rootA.label === 'cushion_wall' ? rootA : rootB;
          const fighter = rootA.label === 'cushion_wall' ? rootB : rootA;
          if (fighter.label === 'p1' || fighter.label === 'p2' || fighter.label === 'raid_ally') {
            this.damageWall(wall, fighter, now);
          } else if (fighter.label === 'clone') {
            this.triggerJellySquash(fighter, wall.theta, 0.75);
          }
          return;
        }

        if (labels.includes('bumper') || labels.includes('mini_pillar') || labels.includes('corner_post')) {
          const isAFighter = rootA.label === 'p1' || rootA.label === 'p2' || rootA.label === 'clone';
          const gim = isAFighter ? rootB : rootA;
          const actor = isAFighter ? rootA : rootB;

          // 必殺ショット中は設置物（星バンパー・柱）を一撃粉砕して画面外へ吹っ飛ばす！
          if (actor && actor.spActiveShot && (gim.label === 'bumper' || gim.label === 'mini_pillar')) {
            if (gim._smashed) return;
            gim._smashed = true;
            const gx = gim.position.x;
            const gy = gim.position.y;
            const flyAng = Math.atan2(gy - actor.position.y, gx - actor.position.x) + (Math.random() - 0.5) * 0.35;
            this.smashPropOut(gim.label, gx, gy, Math.cos(flyAng) * 28, Math.sin(flyAng) * 28, gim.circleRadius || 28);
            this.pendingBodyRemovals.push(gim);
            this.bumpers = this.bumpers.filter((x) => x !== gim);
            this.miniPillars = this.miniPillars.filter((x) => x !== gim);
            // 設置物破壊で止まらず突き抜ける
            const aSpd = Math.max(16, Matter.Body.getSpeed(actor));
            const aAng = Math.atan2(actor.velocity.y, actor.velocity.x);
            Matter.Body.setVelocity(actor, { x: Math.cos(aAng) * aSpd * 0.96, y: Math.sin(aAng) * aSpd * 0.96 });
            return;
          }

          gim.bounceAt = now;
          if (actor && actor.position && gim && gim.position) {
            this.triggerJellySquash(
              actor,
              Math.atan2(gim.position.y - actor.position.y, gim.position.x - actor.position.x),
              0.78
            );
            // 実写ポーズ端かすり大回転：バンパー・柱に腕や足先がオフセンター接触した時のリアルな回転モーメント！
            if (actor.label === 'p1' || actor.label === 'p2') {
              const rx = gim.position.x - actor.position.x;
              const ry = gim.position.y - actor.position.y;
              const cross = rx * actor.velocity.y - ry * actor.velocity.x;
              const spinStat = (actor.fighter?.stats?.spin || 60) / 100;
              if (Math.abs(cross) > 40) {
                const glanceSpin = Math.sign(cross) * Math.min(0.32, (Math.abs(cross) / 2400) * (0.24 + spinStat * 0.28));
                Matter.Body.setAngularVelocity(actor, Math.max(-0.62, Math.min(0.62, actor.angularVelocity + glanceSpin)));
              }
            }
          }
          playSE('bumper', 0.76);
          this.shake = 6;
          const mx = (rootA.position.x + rootB.position.x) / 2;
          const my = (rootA.position.y + rootB.position.y) / 2;
          this.shockRings.push({ x: mx, y: my, maxR: 68, color: labels.includes('bumper') ? '#ffe047' : '#2ec4ff', born: now, dur: 260 });
          this.spawnBurst(mx, my, labels.includes('bumper') ? '#ffe047' : '#2ec4ff', 9);
          // v15.7 星バンパー／ミニ柱／角ポール反射でも軽めピンボール再加速＆BANKチャージ！
          if (actor && (actor.label === 'p1' || actor.label === 'p2') && !actor.spActiveShot) {
            const srcKind = gim.label === 'bumper'
              ? 'bumper'
              : (gim.label === 'mini_pillar' ? 'mini_pillar' : 'corner_post');
            this.registerActiveBankBounce(actor, gim, srcKind, mx, my, now);
          }
          return;
        }

        if (labels.includes('raid_ally') && labels.includes('p1')) {
          const ally = rootA.label === 'raid_ally' ? rootA : rootB;
          const boss = this.p1;
          this.fighterTouchedDuringTurn = true;
          if (now - (ally.lastBossHitAt || 0) > 160) {
            ally.lastBossHitAt = now;
            const spdB = Matter.Body.getSpeed(boss);
            const spdA = Matter.Body.getSpeed(ally);
            playSE('hit', 0.9);
            const angAB = Math.atan2(ally.position.y - boss.position.y, ally.position.x - boss.position.x);
            this.triggerJellySquash(ally, angAB, 0.95);
            this.triggerJellySquash(boss, angAB, 0.65);

            if (spdB >= spdA) {
              ally.damage = Math.min(300, (ally.damage || 0) + 38);
              const knock = 16 + (ally.damage / 100) * 11;
              Matter.Body.setVelocity(ally, { x: Math.cos(angAB) * knock, y: Math.sin(angAB) * knock });
              this.spawnProQuipBalloon(ally.fighter, `ally_${ally.id}`, 'hit', ally.position.x, ally.position.y, 0.6);
            } else {
              boss.damage = Math.min(300, boss.damage + 10);
              boss.hurtUntil = now + 650;
              Matter.Body.setVelocity(boss, {
                x: boss.velocity.x - Math.cos(angAB) * 4.4,
                y: boss.velocity.y - Math.sin(angAB) * 4.4
              });
              this.spawnProQuipBalloon(ally.fighter, `ally_${ally.id}`, 'attack', ally.position.x, ally.position.y, -0.6);
              this.addPopup('レイド援護!! +10%', boss.position.x, boss.position.y - 24, '#ff5e9c');
            }
          }
          return;
        }

        // ハリボテ分身ダミーとの衝突（ポヨンと弾いて相手をかく乱！）
        if (labels.includes('clone') && (labels.includes('p1') || labels.includes('p2'))) {
          const cloneBody = rootA.label === 'clone' ? rootA : rootB;
          const realBody = rootA.label === 'clone' ? rootB : rootA;
          if (cloneBody.ownerLabel !== realBody.label) {
            this.fighterTouchedDuringTurn = true;
          }
          // W-3 金剛アーマー中は分身衝突でも吹っ飛ばされない！
          if ((realBody.armorTurns || 0) > 0) {
            realBody._pendingPostStepVel = { x: realBody.velocity.x * 0.35, y: realBody.velocity.y * 0.35 };
            realBody._pendingPostStepAngVel = (realBody.angularVelocity || 0) * 0.35;
          }
          const cAng = Math.atan2(realBody.position.y - cloneBody.position.y, realBody.position.x - cloneBody.position.x);
          this.triggerJellySquash(cloneBody, cAng, 0.95);
          this.triggerJellySquash(realBody, cAng, 0.70);
          playSE('clone_poof', 0.68);
          this.spawnSmokePuff(cloneBody.position.x, cloneBody.position.y, 110, { isClone: true, tint: 'rgba(233, 213, 255, 0.80)' });
          this.spawnBurst(cloneBody.position.x, cloneBody.position.y, '#c084fc', 12);
          return;
        }

        if (labels.includes('p1') && labels.includes('p2')) {
          const spd1 = Matter.Body.getSpeed(this.p1);
          const spd2 = Matter.Body.getSpeed(this.p2);
          const relSpd = Math.hypot(
            (this.p1.velocity.x || 0) - (this.p2.velocity.x || 0),
            (this.p1.velocity.y || 0) - (this.p2.velocity.y || 0)
          );
          const p1IsSp = Boolean(this.p1.spActiveShot);
          const p2IsSp = Boolean(this.p2.spActiveShot);
          const anySpShot = p1IsSp || p2IsSp;

          // ゆっくり接触＆低速多段ヒット完全防止：
          // ・1撃目：標準/氷は relSpd<1.8（石床は高摩擦を考慮し<1.1）の超低速カスりではダメージ・吹っ飛び・コンボ一切ゼロ！
          // ・2撃目以降：全ステージ共通で relSpd<4.5 の低速擦れ多段ヒットを完全遮断（高速壁リコシェ連続ヒットのみ許可）！
          const firstHitMinRelSpd = this.stageTheme === 'stone' ? 1.1 : 1.8;
          if (!anySpShot && this.comboHits === 0 && relSpd < firstHitMinRelSpd) return;
          if (!anySpShot && this.comboHits >= 1 && relSpd < 4.5) return;
          if (now - (this.lastFighterClash || 0) < 320) return;

          this.fighterTouchedDuringTurn = true;
          this.lastFighterClash = now;
          this.comboHits++;
          // ルーレット回転拘束中に相手と激突した場合は即座に拘束解除＋1.2秒再吸着クールダウン（同フレーム再捕獲を完全防止！）
          if (this.p1.rouletteHold) { this.p1.rouletteHold = null; this.p1.lastRouletteAt = now; }
          if (this.p2.rouletteHold) { this.p2.rouletteHold = null; this.p2.lastRouletteAt = now; }

          let attacker = spd1 >= spd2 ? this.p1 : this.p2;
          // ターン制では現在ショット中のプレイヤーが常に攻撃側（2回目接触や跳ね返りで攻撃側の%が増えない！）
          if (this.turnMode === 'turn' && (this.activeShotTurnShooter === 'p1' || this.activeShotTurnShooter === 'p2')) {
            attacker = this.activeShotTurnShooter === 'p1' ? this.p1 : this.p2;
          }
          if (p1IsSp && !p2IsSp) attacker = this.p1;
          else if (p2IsSp && !p1IsSp) attacker = this.p2;
          const defender = attacker === this.p1 ? this.p2 : this.p1;

          const impactSpd = Math.max(spd1, spd2);
          const minSpd = Math.min(spd1, spd2);
          const isSpHit = Boolean(attacker.spActiveShot);
          const spType = isSpHit ? (attacker.spType || getFighterSpProfile(attacker.fighter).id) : null;
          // 低速カスり域の過大ダメージ＆吹っ飛びを抑え、通常の意図的ヒット（石床含む）は100%フル手応え！
          const fullImpactRelSpd = this.stageTheme === 'stone' ? 2.6 : 4.2;
          const speedImpactFactor = isSpHit
            ? 1.0
            : Math.min(1.0, Math.max(0.45, (relSpd - firstHitMinRelSpd * 0.7) / Math.max(1.2, fullImpactRelSpd - firstHitMinRelSpd * 0.7)));

          // R-3（SPIN最強：大回転ジャイアントスイング）
          // 接触した瞬間、0.62秒間グルグル振り回してから一番近い穴方向へ豪快ぶん投げ！
          if (isSpHit && spType === 'spin' && !this.activeSwing) {
            this.startGiantSwing(attacker, defender, now);
            return;
          }

          // 追加要素①：ジャスト正面相殺クラッシュ（両者が高速で真っ向激突！）
          const isClashParry = !isSpHit && minSpd >= 7.8 && (minSpd / Math.max(0.01, impactSpd)) >= 0.56;
          if (isClashParry) {
            const mx = (this.p1.position.x + this.p2.position.x) / 2;
            const my = (this.p1.position.y + this.p2.position.y) / 2;
            const pAng = Math.atan2(this.p2.position.y - this.p1.position.y, this.p2.position.x - this.p1.position.x);
            const rep = Math.min(22, Math.max(12, impactSpd * 0.95));
            Matter.Body.setVelocity(this.p1, { x: -Math.cos(pAng) * rep, y: -Math.sin(pAng) * rep });
            Matter.Body.setVelocity(this.p2, { x: Math.cos(pAng) * rep, y: Math.sin(pAng) * rep });
            this.triggerJellySquash(this.p1, pAng, 1.25);
            this.triggerJellySquash(this.p2, pAng, 1.25);
            this.p1.hurtUntil = now + 900;
            this.p2.hurtUntil = now + 900;
            this.addSpGauge(this.p1, 12);
            this.addSpGauge(this.p2, 12);
            this.hitStopUntil = now + 185;
            this.shake = 26;
            playSE('hit_heavy', 1.0);
            this.spawnHitFlash(mx, my, 240, '#ffe047');
            this.shockRings.push({ x: mx, y: my, maxR: 155, color: '#00e5ff', born: now, dur: 380 });
            this.shockRings.push({ x: mx, y: my, maxR: 115, color: '#ff2a5f', born: now + 60, dur: 340 });
            this.spawnBurst(mx, my, '#ffe047', 26);
            this.addPopup('相殺!!', mx, my - 18, '#ffe047');
            battleShaderFX.triggerShockwave({ normX: mx / STAGE_SIZE, normY: my / STAGE_SIZE, strength: 1.05, chroma: 1.15, rainbow: 0.95, durationMs: 420 });
            announceAction('clash_cancel', 'ウォォォ！\n正面衝突で相殺クラッシュだァ！', { minGapMs: 350 });
            this.callbacks.onHighlight?.('clash', '② 魂の正面相殺クラッシュ!! 両者SPチャージ！', 320);
            return;
          }

          const atkScale = attacker.scaleMult || 1.14;
          const defScale = defender.scaleMult || 1.14;
          const atkScaleMult = atkScale >= 1.32 ? 1.42 : (atkScale <= 0.85 ? 1.05 : 1.25);
          const defScaleMult = defScale >= 1.32 ? 1.52 : (defScale <= 0.85 ? 0.90 : 1.25);
          const atkPow = (attacker.fighter.stats.power || 60) * atkScaleMult;
          const defWgt = (defender.fighter.stats.weight || 60) * defScaleMult;

          // 高速回転アタック判定（ポーズの端が引っ掛かって大回転ヒットした時の追加ボーナス＆演出！）
          const preHitDamage = defender.damage || 0;
          const isHighSpinCrush = !isSpHit && Math.abs(attacker.angularVelocity || 0) >= 0.24;
          const isAtkSpeedType = getFighterSpProfile(attacker.fighter).id === 'speed';
          // SPEED特化キャラ限定の運動エネルギー還元：他タイプ(POWER/WEIGHT/ROLL/バランス型)は完全不変のまま、SPEED型の高速突進力をダメージ＆吹っ飛びへ還元！
          const atkSpd = (attacker.fighter.stats.speed || 60) * atkScaleMult;
          const effectiveAtkPow = isAtkSpeedType
            ? Math.max(atkPow, atkPow * 0.62 + atkSpd * 0.52)
            : atkPow;
          // SPEED必殺は見た目スピードを1.8倍化しているため、威力設計は現行バランスを保つよう1/1.8換算で計算！
          const speedCalcSpd = (isSpHit && spType === 'speed') ? (impactSpd / 1.8) : impactSpd;
          // 程よいテンポで白熱する基礎%（通常1撃18〜26%前後）＋多段ヒット減衰（2撃目55%・3撃目以降32%）
          const baseDmg = Math.round(8 + (effectiveAtkPow / 100) * 8.0 + Math.min(8.5, speedCalcSpd * 0.26) + (isHighSpinCrush ? 3.5 : 0));
          const speedBounces = (isSpHit && spType === 'speed') ? (attacker.spMirageBounceCount || 0) : 0;
          const speedVelDmgBonus = (isSpHit && spType === 'speed') ? Math.round(Math.max(0, speedCalcSpd - 22) * 0.18) : 0;
          let spBonusDmg = 22;
          if (spType === 'power') spBonusDmg = 28;
          // SPEEDは最大2壁反射でPOWER(+28%)に迫る+27%上限（ハイリスクに見合うリターン）
          else if (spType === 'speed') spBonusDmg = Math.min(27, 22 + speedVelDmgBonus + speedBounces * 3);
          const hasArmor = (defender.armorTurns || 0) > 0;
          const armorMult = hasArmor ? 0.35 : 1.0;
          const multiHitDmgScale = isSpHit ? 1.0 : (this.comboHits <= 1 ? 1.0 : (this.comboHits === 2 ? 0.55 : 0.32));
          // v15.7 BANK HIT! / DOUBLE BANK! 報酬（壁・バンパー・柱・角ポール反射からの直撃！）
          const bankHitsCount = (!isSpHit && this.turnMode === 'turn' && attacker.label === this.activeShotTurnShooter && this.comboHits === 1)
            ? Math.min(2, this.turnBankBounces || 0)
            : 0;
          const bankDmgMult = bankHitsCount >= 2 ? 1.22 : (bankHitsCount === 1 ? 1.12 : 1.0);
          const bankKnockMult = bankHitsCount >= 2 ? 1.18 : (bankHitsCount === 1 ? 1.10 : 1.0);
          const dmgGain = Math.max(1, Math.round((isSpHit ? baseDmg + spBonusDmg : baseDmg * speedImpactFactor * bankDmgMult) * multiHitDmgScale * armorMult));
          defender.damage = Math.min(300, defender.damage + dmgGain);
          defender.dmgPopAt = now;
          // 仕様：自分から敵キャラへぶつかった攻撃側は%が増えない（ギミック被弾時は通常通り増加）
          playComboChime(this.comboHits, 0.42);
          if (hasArmor) {
            defender.armorHitRippleAt = now;
            this.shockRings.push({ x: defender.position.x, y: defender.position.y, maxR: 118, color: '#ffe047', born: now, dur: 380 });
            this.addPopup('ヨロイ35%軽減!!', defender.position.x, defender.position.y - 38, '#ffe047');
          }
          // 衝突方向への方向性キックバック付き Trauma² シェイク！
          this.camShake?.add(
            isSpHit ? 0.88 : Math.min(0.68, 0.24 + impactSpd * 0.022),
            defender.position.x - attacker.position.x,
            defender.position.y - attacker.position.y,
            isSpHit ? 15 : Math.min(11, 4 + impactSpd * 0.35)
          );

          // SPゲージ蓄積（早すぎず遅すぎない、1〜2ラウンドで気持ちよく必殺が回る黄金テンポ！SPEED型は機動力ヒットで+3、BANK HITで+4/+8ボーナス）
          if (!defender.spActiveShot) this.addSpGauge(defender, Math.max(2, Math.round(dmgGain * 0.54)));
          const bankSpBonus = bankHitsCount >= 2 ? 8 : (bankHitsCount === 1 ? 4 : 0);
          if (!attacker.spActiveShot) this.addSpGauge(attacker, Math.max(2, Math.round((6 + (isAtkSpeedType ? 3 : 0)) * multiHitDmgScale)) + bankSpBonus);

          const nx = defender.position.x - attacker.position.x;
          const ny = defender.position.y - attacker.position.y;
          const nLen = Math.max(1, Math.hypot(nx, ny));
          const powerWeightRatio = effectiveAtkPow / Math.max(32, defWgt);
          const suddenBoost = this.roundTurnCount > SUDDEN_DEATH_TURNS
            ? 1 + Math.min(0.45, (this.roundTurnCount - SUDDEN_DEATH_TURNS) * 0.05)
            : 1.0;
          let spKnockMult = 1.0;
          if (isSpHit) {
            if (spType === 'power') {
              spKnockMult = 2.55;
            } else if (spType === 'speed') {
              // SPEED必殺：速度が乗るほど強化され、1〜2反射でPOWER(2.55x)に肉薄する2.50x上限！（ベース2.10→2.24へ微アッパー）
              const speedVelKnockScale = 1 + Math.min(0.22, Math.max(0, speedCalcSpd - 22) * 0.0065);
              spKnockMult = Math.min(2.50, 2.24 * speedVelKnockScale);
            } else {
              spKnockMult = 2.22;
            }
          }
          const oneHitMult = this.chaosMode === 'one_hit' ? 2.35 : 1.0;
          const bossArmorMult = (this.chaosMode === 'boss_raid' && defender === this.p1) ? 0.44 : 1.0;
          const bossStrikeMult = (this.chaosMode === 'boss_raid' && attacker === this.p1) ? 1.32 : 1.0;
          // 部位別衝突特性（体幹・お尻の芯直撃＝重ヒット / 手足先端カス当たり＝てこ大回転スピン！）
          const atkPart = rootA === attacker ? pair.bodyA : pair.bodyB;
          const defPart = rootA === defender ? pair.bodyA : pair.bodyB;
          const atkThick = atkPart?.thicknessRatio ?? 0.55;
          const defThick = defPart?.thicknessRatio ?? 0.55;
          const contactPt = pair.collision?.supports?.[0] || null;
          const leverDist = contactPt
            ? Math.hypot(contactPt.x - defender.position.x, contactPt.y - defender.position.y)
            : 0;
          const isCoreSmash = !isSpHit && atkThick >= 0.52 && defThick >= 0.52 && leverDist < 28 * defScale;
          const isLimbClip = !isSpHit && (defThick < 0.44 || leverDist >= 30 * defScale);

          const spinKnockBonus = (isHighSpinCrush ? 1.12 : 1.0) * (isCoreSmash ? 1.09 : (isLimbClip ? 0.94 : 1.0));
          const dmgMultRaw = (0.78 + (defender.damage / 100) * 1.10) * suddenBoost * spKnockMult * oneHitMult * bossArmorMult * bossStrikeMult * spinKnockBonus;
          const dmgMultiplier = dmgMultRaw * armorMult;
          const maxCap = isSpHit ? 50.0 : (this.chaosMode === 'one_hit' ? 42.0 : 28.5);
          const spFlatRaw = isSpHit ? (spType === 'power' ? 12.0 : 9.5) : 0;
          const minSpFloorRaw = isSpHit ? (spType === 'power' ? 25.0 : 21.5) : 0;
          const multiHitKnockScale = isSpHit ? 1.0 : (this.comboHits <= 1 ? 1.0 : (this.comboHits === 2 ? 0.58 : 0.34));
          const rawNormalKnock = 3.1 * powerWeightRatio * dmgMultRaw * speedImpactFactor * bankKnockMult * multiHitKnockScale;
          const bonusKnockRaw = Math.min(maxCap, Math.max(minSpFloorRaw, (isSpHit ? 3.1 * powerWeightRatio * dmgMultRaw : rawNormalKnock) + spFlatRaw));
          const bonusKnock = bonusKnockRaw * armorMult;

          let nextDefVx;
          let nextDefVy;
          if (hasArmor) {
            // W-3 金剛アーマー完全保証：Matter.jsの弾性反発ソルバーによる上書きを完全に遮断し、
            // 通常ショット・必殺ショット問わず「真の吹っ飛び35%（重戦車アーマー挙動）」を確定適用する！
            const estUnarmoredSpd = isSpHit
              ? bonusKnockRaw
              : Math.min(maxCap, impactSpd * 0.80 + bonusKnockRaw);
            const armoredSpd = Math.min(isSpHit ? 12.4 : 7.6, Math.max(2.0, estUnarmoredSpd * 0.30));
            nextDefVx = defender.velocity.x * 0.30 + (nx / nLen) * armoredSpd;
            nextDefVy = defender.velocity.y * 0.30 + (ny / nLen) * armoredSpd;
            Matter.Body.setVelocity(defender, { x: nextDefVx, y: nextDefVy });
            defender._pendingPostStepVel = { x: nextDefVx, y: nextDefVy };
            // 攻撃側が通常弾きで鉄壁アーマーにぶつかった時は、硬い壁に跳ね返る手応えを演出（自爆しにくい速度上限クランプ付き）
            if (!isSpHit) {
              const bounceBack = Math.min(11.5, Math.max(4.5, impactSpd * 0.38));
              const atkReb = { x: -(nx / nLen) * bounceBack, y: -(ny / nLen) * bounceBack };
              Matter.Body.setVelocity(attacker, atkReb);
              attacker._pendingPostStepVel = atkReb;
            }
          } else {
            nextDefVx = defender.velocity.x + (nx / nLen) * bonusKnock;
            nextDefVy = defender.velocity.y + (ny / nLen) * bonusKnock;
            Matter.Body.setVelocity(defender, { x: nextDefVx, y: nextDefVy });
            // 必殺ヒット時はMatter.jsの衝突ソルバーに吹っ飛び速度が減衰されないようサブステップ直後にも確定適用！
            if (isSpHit) {
              defender._pendingPostStepVel = { x: nextDefVx, y: nextDefVy };
            } else if (this.turnMode === 'turn' && attacker.label === this.activeShotTurnShooter) {
              // 通常ヒット時の理不尽ピンボール自爆を抑制：攻撃側の衝突直後リバウンド速度を適正上限へクランプ！
              attacker._capReboundSpeed = this.stageTheme === 'ice' ? 11.5 : 13.0;
            }
          }

          // 黄金バランス：必殺被弾相手に壁破壊属性を付与（POWERは42%以上、SPEEDは反射数に応じ44/38/34%以上、他は50%以上で無傷壁貫通！）
          // ※ただしWEIGHT金剛アーマー発動中は吹っ飛び軽減で耐え切る仕様のため、強制壁ブチ抜き属性を付与しない！
          if (isSpHit && !hasArmor) {
            let pierceThreshold = 50;
            if (spType === 'power') pierceThreshold = 42;
            else if (spType === 'speed') pierceThreshold = speedBounces >= 2 ? 34 : (speedBounces >= 1 ? 38 : 44);
            defender.spVictim = {
              until: now + 2600,
              canPierceIntactWall: preHitDamage >= pierceThreshold,
              spType
            };
            if (spType === 'power') {
              this.setSpPassThrough(defender, 'gimmick_only');
            }
          }
          // 実写ポーズ端かすりトルク：接触点（手足先端ほど大きいテコ腕）×速度の外積でリアルな大回転を生む！
          const rx = contactPt ? (contactPt.x - defender.position.x) : nx;
          const ry = contactPt ? (contactPt.y - defender.position.y) : ny;
          const crossClash = rx * attacker.velocity.y - ry * attacker.velocity.x;
          const spinDir = Math.abs(crossClash) > 25 ? Math.sign(crossClash) : (Math.random() > 0.5 ? 1 : -1);
          const limbWhipBoost = isLimbClip ? 1.38 : 1.0;
          const glanceFactor = (1.0 + Math.min(0.95, Math.abs(crossClash) / 1100)) * limbWhipBoost;
          const spinTorque = ((attacker.fighter.stats.spin || 60) / 100) * 0.36 * glanceFactor * spinDir * armorMult;
          const nextDefAngVel = Math.max(-0.72, Math.min(0.72, defender.angularVelocity * armorMult + spinTorque));
          Matter.Body.setAngularVelocity(defender, nextDefAngVel);
          if (hasArmor) {
            defender._pendingPostStepAngVel = nextDefAngVel;
          }
          if (!isSpHit) {
            Matter.Body.setAngularVelocity(attacker, Math.max(-0.62, Math.min(0.62, attacker.angularVelocity - spinTorque * 0.45)));
          }
          if (isHighSpinCrush) {
            const hitCx = (attacker.position.x + defender.position.x) / 2;
            const hitCy = (attacker.position.y + defender.position.y) / 2;
            this.shockRings.push({ x: hitCx, y: hitCy, maxR: 114, color: '#00e5ff', born: now, dur: 320 });
            this.speedBursts.push({ x: hitCx, y: hitCy, angle: Math.atan2(ny, nx), color: '#00e5ff', subColor: '#ffffff', mini: true, scale: 0.85, born: now, dur: 260 });
            this.addPopup('大回転ヒット!', hitCx, hitCy - 44, '#00e5ff');
          }
          if (isCoreSmash) {
            const hitCx = (attacker.position.x + defender.position.x) / 2;
            const hitCy = (attacker.position.y + defender.position.y) / 2;
            this.spawnBurst(hitCx, hitCy, '#ffffff', 12);
            this.shockRings.push({ x: hitCx, y: hitCy, maxR: 92, color: '#ffe047', born: now, dur: 260 });
          }

          // 必殺ショット命中時はWebGL衝撃波ゆがみ＋色収差＋虹色プリズムを発動！
          if (isSpHit) {
            const hitX = (attacker.position.x + defender.position.x) * 0.5;
            const hitY = (attacker.position.y + defender.position.y) * 0.5;
            battleShaderFX.triggerShockwave({
              normX: hitX / STAGE_SIZE,
              normY: hitY / STAGE_SIZE,
              strength: 1.25,
              chroma: 1.35,
              rainbow: 1.0,
              durationMs: 480
            });
          }

          // 必殺ショット命中時：ビリヤードのストップショットのように、打ったキャラはその場で推進をピタッと止める！
          if (isSpHit) {
            attacker._spStopAtImpact = true;
            Matter.Body.setVelocity(attacker, { x: 0, y: 0 });
            Matter.Body.setAngularVelocity(attacker, 0);
          }

          const midX = (this.p1.position.x + this.p2.position.x) / 2;
          const midY = (this.p1.position.y + this.p2.position.y) / 2;

          const isHeavySmash = isSpHit || bankHitsCount >= 1 || relSpd >= 13.5 || dmgGain >= 19 || (defender.damage >= 85 && relSpd >= 8.0) || this.comboHits >= 2;
          // スマブラ／モンスト風「芯を食った！」＆ BANK HIT! 方向性スパーク＆軽快マイクロズームパンチ！
          if (!isSpHit && (relSpd >= 9.0 || bankHitsCount >= 1)) {
            const smashAng = Math.atan2(ny, nx);
            const burstMainCol = bankHitsCount >= 2 ? '#ffe047' : (bankHitsCount === 1 ? '#ffb703' : (isHeavySmash ? '#ff5400' : '#ffe047'));
            this.speedBursts.push({
              x: midX,
              y: midY,
              angle: smashAng,
              color: burstMainCol,
              subColor: bankHitsCount >= 2 ? '#ff5e9c' : '#ffffff',
              mini: !isHeavySmash && bankHitsCount === 0,
              scale: bankHitsCount >= 2 ? 1.32 : (bankHitsCount === 1 ? 1.18 : (isHeavySmash ? 1.15 : 0.85)),
              born: now,
              dur: (isHeavySmash || bankHitsCount >= 1) ? 320 : 230
            });
            this.shockRings.push({
              x: midX,
              y: midY,
              maxR: bankHitsCount >= 2 ? 156 : (bankHitsCount === 1 ? 136 : (isHeavySmash ? 132 : 92)),
              color: burstMainCol,
              born: now,
              dur: (isHeavySmash || bankHitsCount >= 1) ? 340 : 250
            });
            if (bankHitsCount >= 2) {
              this.shockRings.push({ x: midX, y: midY, maxR: 112, color: '#ff5e9c', born: now + 45, dur: 300 });
            }
            if (bankHitsCount >= 1) {
              playComboChime(bankHitsCount >= 2 ? 5 : 3, bankHitsCount >= 2 ? 0.66 : 0.54);
              this.spawnBurst(midX, midY, '#ffe047', bankHitsCount >= 2 ? 22 : 14);
            }
          }
          if (!this.finishZoom && (isSpHit || relSpd >= 11.5 || bankHitsCount >= 1)) {
            this.impactZoomPunch = {
              x: midX,
              y: midY,
              born: now,
              dur: isSpHit ? 210 : (bankHitsCount >= 2 ? 200 : 175),
              amp: isSpHit ? 0.062 : (bankHitsCount >= 2 ? 0.056 : (bankHitsCount === 1 ? 0.046 : (isHeavySmash ? 0.044 : 0.028)))
            };
          }
          // シンプル＆確実なフィニッシュズーム：
          // ターン制では「撃った本人が敵キャラを弾いた瞬間」のみ即時判定（自爆や障害物多段バウンドは対象外！）
          const isValidZoomStrike =
            this.turnMode !== 'turn' ||
            !this.activeShotTurnShooter ||
            attacker.label === this.activeShotTurnShooter;
          if (isValidZoomStrike && !this.finishZoomTriggeredThisTurn && (!this.finishZoom || now - this.finishZoom.startAt > 1800)) {
            this._pendingFinishZoomCheck = {
              attacker,
              defender,
              isSpHit,
              isHeavySmash,
              relSpd,
              midX,
              midY,
              impactAng: Math.atan2(ny, nx),
              // 必殺は0フレーム即時、通常激突も1フレーム(16ms)だけMatter.js重なり解消後の真の速度で即判定（体感完全瞬間＆詐欺ズーム0！）
              waitFrames: isSpHit ? 0 : 1,
              now
            };
          } else {
            playSE(isHeavySmash ? 'hit_heavy' : 'hit', relSpd < 5.5 ? 0.72 : 1.0);
            if (isSpHit) {
              this.hitStopUntil = now + 130;
              this.shake = 24;
              announceAction('sp_hit', '必殺スマッシュ炸裂ゥ！', { minGapMs: 350 });
            } else {
              const hsMs = isHeavySmash ? 102 : (relSpd >= 7.0 ? 72 : 38);
              this.hitStopUntil = now + hsMs;
              this.shake = isHeavySmash ? 22 : (relSpd >= 7.0 ? 15 : 8);
            }
          }

          this.p1.hurtUntil = now + 1150;
          this.p2.hurtUntil = now + 1150;
          const impactAng = Math.atan2(ny, nx);
          this.triggerJellySquash(attacker, impactAng, isHeavySmash ? 1.15 : 0.92);
          this.triggerJellySquash(defender, impactAng, isHeavySmash ? 1.28 : 1.02);

          const blowKmh = Math.round(Math.max(impactSpd, bonusKnock) * 11.4);
          this.maxHitKmh = Math.max(this.maxHitKmh || 0, blowKmh);
          this.callbacks.onHighlight?.(
            'clash',
            isSpHit
              ? `② 必殺SP炸裂!! 時速${blowKmh}km/hの激突！`
              : `② ドゴォ!! 時速${blowKmh}km/h 変顔クラッシュ！`,
            blowKmh + (isSpHit ? 200 : 0)
          );

          this.spawnBurst(midX, midY, isSpHit ? '#ff2a5f' : (isHeavySmash ? '#ff5400' : '#ffe047'), isSpHit ? 26 : 16);
          this.spawnHitFlash(midX, midY, isSpHit ? 220 : (isHeavySmash ? 176 : 132), isSpHit ? '#ff2a5f' : '#ffe047');

          const atkSlot = attacker === this.p1 ? 'p1' : 'p2';
          const defSlot = defender === this.p1 ? 'p1' : 'p2';
          const sideSign = attacker.position.x <= defender.position.x ? -1 : 1;
          this.spawnProQuipBalloon(attacker.fighter, atkSlot, 'attack', attacker.position.x, attacker.position.y, sideSign * 0.55);
          if (isHeavySmash || dmgGain >= 14 || Math.random() < 0.75) {
            this.spawnProQuipBalloon(defender.fighter, defSlot, 'hit', defender.position.x, defender.position.y, -sideSign * 0.55);
          }

          if (isSpHit) {
            this.addPopup(`+${dmgGain}%`, midX, midY - 18, '#ff2a5f');
          } else if (bankHitsCount >= 2) {
            this.addPopup(`★★ DOUBLE BANK!! +${dmgGain}%`, midX, midY - 24, '#ffe047');
          } else if (bankHitsCount === 1) {
            this.addPopup(`★ BANK HIT!! +${dmgGain}%`, midX, midY - 20, '#ffe047');
          } else if (this.comboHits >= 2) {
            this.addPopup(`${this.comboHits} HIT! +${dmgGain}%`, midX, midY - 16, '#ff6a00');
          } else if (defender.damage >= 90) {
            this.addPopup(`+${dmgGain}%`, midX, midY, '#ff3864');
          } else {
            this.addPopup(`+${dmgGain}%`, midX, midY, '#ffe047');
          }

          // CPU戦ではCPUが大ダメージを受けた時に時々スタンプでリアクション！
          if (!this.isOnline && !this.isLocal2P && defender === this.p2 && defender.damage >= 95 && Math.random() < 0.42) {
            this.triggerEmote('p2', '😱', 'やばい!', true);
          }

          Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {});
        }
      });
    });
  }

  smashPropOut(kind, x, y, vx, vy, r = 30, angle = 0) {
    const now = performance.now();
    this.flyingDestroyedProps.push({
      kind,
      x,
      y,
      vx,
      vy,
      r,
      angle,
      vRot: (Math.random() > 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.22),
      born: now,
      dur: 680
    });
    playSE('wall_break', 0.94);
    this.shake = Math.max(this.shake, 16);
    this.spawnHitFlash(x, y, 165, '#ffe047');
    this.spawnBurst(x, y, '#ff6a00', 20);
  }

  triggerFinishZoomFX(x, y, impactAng, now, accentCol = '#ff2442', isSpHit = false) {
    if (this.finishZoomTriggeredThisTurn) return false;
    this.finishZoomTriggeredThisTurn = true;
    const zoomInMs = 110;
    const freezeMs = 700;
    const releaseMs = 370;
    this.finishZoom = {
      x,
      y,
      impactAng,
      startAt: now,
      zoomInMs,
      freezeMs,
      releaseMs,
      dur: zoomInMs + freezeMs + releaseMs,
      accentCol
    };
    this.hitStopUntil = now + zoomInMs + freezeMs;
    // 演出フリーズ(810ms)中に物理クールダウンやSP貫通タイマーが消化されて「解凍直後に同じハリセン/ルーレットが二重発動する詐欺ズーム」を根絶！
    const freezeShift = zoomInMs + freezeMs;
    if (this.shotMovedAt > 0) this.shotMovedAt += freezeShift;
    for (const f of [this.p1, this.p2]) {
      if (!f) continue;
      if (f.lastHarisenAt > 0) f.lastHarisenAt += freezeShift;
      if (f.lastRouletteAt > 0) f.lastRouletteAt += freezeShift;
      if (f.lastMochiAt > 0) f.lastMochiAt += freezeShift;
      if (f.lastDashAt > 0) f.lastDashAt += freezeShift;
      if (f.spVictim && f.spVictim.until > now) f.spVictim.until += freezeShift;
    }
    if (this.walls?.length) {
      for (const w of this.walls) {
        if (w && w.lastHitAt > 0) w.lastHitAt += freezeShift;
      }
    }
    if (this.harisens?.length) {
      for (const hr of this.harisens) {
        if (hr && hr.swingAt > 0) hr.swingAt += freezeShift;
      }
    }
    this.shake = 22;
    playComicFoley('finish_zoom', 1.0);
    battleShaderFX.triggerShockwave({
      normX: Math.max(0.08, Math.min(0.92, x / STAGE_SIZE)),
      normY: Math.max(0.08, Math.min(0.92, y / STAGE_SIZE)),
      strength: 1.2,
      chroma: 1.3,
      rainbow: isSpHit ? 1.0 : 0.72,
      durationMs: 480
    });
    announceAction('finish_blow', '渾身のフィニッシュブロォォー！', { minGapMs: 300 });
    return true;
  }

  tryTriggerSecondaryFinishZoom() {
    // v12.11: シンプル設計のため、障害物反射後や壁バウンド後の二次ズームは廃止（直接弾いた瞬間のみ発動！）
    return false;
  }

  flushPendingFinishZoom(now) {
    const chk = this._pendingFinishZoomCheck;
    if (!chk) return;
    if ((chk.waitFrames || 0) > 0) {
      const dDef = Math.hypot(chk.defender.position.x - CENTER, chk.defender.position.y - ARENA_Y);
      const radV = dDef > 0.1
        ? ((chk.defender.position.x - CENTER) * chk.defender.velocity.x + (chk.defender.position.y - ARENA_Y) * chk.defender.velocity.y) / dDef
        : 0;
      if (dDef + Math.max(0, radV) < this.currentRingOutRadius - 14) {
        chk.waitFrames--;
        return;
      }
    }
    this._pendingFinishZoomCheck = null;
    this._pendingSecondaryZoomBody = null;
    const { attacker, defender, isSpHit, isHeavySmash, relSpd = 10, midX, midY, impactAng } = chk;
    const realVx = defender.velocity.x;
    const realVy = defender.velocity.y;
    const isLethalKO = !this.finishZoomTriggeredThisTurn && this.predictDefenderRingOut(defender, realVx, realVy, attacker);
    const isMatchPointBlow =
      isLethalKO &&
      (!this.finishZoom || now - this.finishZoom.startAt > 1800);

    playSE((isHeavySmash || isMatchPointBlow) ? 'hit_heavy' : 'hit', isMatchPointBlow ? 0.42 : (relSpd < 5.5 ? 0.72 : 1.0));

    if (isMatchPointBlow) {
      this.triggerFinishZoomFX(midX, midY, impactAng, now, isSpHit ? '#ff0044' : '#ff2442', isSpHit);
    } else if (isSpHit) {
      this.hitStopUntil = now + 130;
      this.shake = 24;
      announceAction('sp_hit', '必殺スマッシュ炸裂ゥ！', { minGapMs: 350 });
    } else {
      const hsMs = isHeavySmash ? 102 : (relSpd >= 7.0 ? 72 : 38);
      this.hitStopUntil = now + hsMs;
      this.shake = isHeavySmash ? 22 : (relSpd >= 7.0 ? 15 : 8);
    }
  }

  // 必殺ショット中（およびPOWER必殺・ROLLジャイアントスイングで吹っ飛んだ相手）：設置物と物理干渉せず画面外へ粉砕！
  checkSpGimmickSmash(now) {
    for (const actor of [this.p1, this.p2]) {
      const isPowerOrSpinVictim = Boolean(
        actor?.spVictim && now <= actor.spVictim.until &&
        (actor.spVictim.spType === 'power' || actor.spVictim.spType === 'spin')
      );
      if (!actor || (!actor.spActiveShot && !isPowerOrSpinVictim)) continue;
      const spd = Matter.Body.getSpeed(actor);
      if (spd < 0.8) continue;
      const ax = actor.position.x;
      const ay = actor.position.y;
      const fR = 46 * (actor.scaleMult || 1.0);

      // 星バンパー・黄柱を接触干渉ゼロで吹き飛ばす
      const smashCircleList = (list) => {
        for (let i = list.length - 1; i >= 0; i--) {
          const gim = list[i];
          if (!gim || gim._smashed) continue;
          const gR = gim.circleRadius || 24;
          if (Math.hypot(ax - gim.position.x, ay - gim.position.y) <= fR + gR + 8) {
            gim._smashed = true;
            const flyAng = Math.atan2(gim.position.y - ay, gim.position.x - ax) + (Math.random() - 0.5) * 0.35;
            this.smashPropOut(gim.label, gim.position.x, gim.position.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, gR);
            this.pendingBodyRemovals.push(gim);
            list.splice(i, 1);
          }
        }
      };
      smashCircleList(this.bumpers);
      smashCircleList(this.miniPillars);
      // POWER必殺（発射本人＋吹っ飛んだ敵）＆ ROLL大回転投げの相手は、壁間のポールも豪快に吹っ飛ばす！
      if (actor.spType === 'power' || isPowerOrSpinVictim) {
        smashCircleList(this.cornerPosts);
      }

      // 必殺時はネバネバ床・ルーレット・ダッシュ床・ハリセンもサブステップ中に即座に弾き飛ばし、一切の影響を受けない！
      const padReach = Math.max(30, fR);
      if (this.mochiPads?.length) {
        for (let i = this.mochiPads.length - 1; i >= 0; i--) {
          const pad = this.mochiPads[i];
          if (Math.hypot(ax - pad.x, ay - pad.y) <= pad.r + padReach) {
            const flyAng = Math.atan2(pad.y - ay, pad.x - ax);
            this.smashPropOut('mochi_pad', pad.x, pad.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, pad.r);
            this.mochiPads.splice(i, 1);
          }
        }
      }
      if (this.roulettePads?.length) {
        for (let i = this.roulettePads.length - 1; i >= 0; i--) {
          const pad = this.roulettePads[i];
          if (Math.hypot(ax - pad.x, ay - pad.y) <= pad.r + padReach) {
            const flyAng = Math.atan2(pad.y - ay, pad.x - ax);
            this.smashPropOut('roulette_pad', pad.x, pad.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, pad.r, pad.displayAngle || 0);
            this.roulettePads.splice(i, 1);
          }
        }
      }
      if (this.dashPads?.length) {
        for (let i = this.dashPads.length - 1; i >= 0; i--) {
          const pad = this.dashPads[i];
          if (Math.hypot(ax - pad.x, ay - pad.y) <= pad.r + padReach) {
            const flyAng = Math.atan2(pad.y - ay, pad.x - ax);
            this.smashPropOut('dash_pad', pad.x, pad.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, pad.r, pad.angle || 0);
            this.dashPads.splice(i, 1);
          }
        }
      }
      if (this.harisens?.length) {
        for (let i = this.harisens.length - 1; i >= 0; i--) {
          const hr = this.harisens[i];
          if (Math.hypot(ax - hr.x, ay - hr.y) <= hr.r + padReach) {
            const flyAng = Math.atan2(hr.y - ay, hr.x - ax);
            this.smashPropOut('harisen', hr.x, hr.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, hr.r, hr.angle || 0);
            this.harisens.splice(i, 1);
          }
        }
      }

      // 外周クッション壁の直接粉砕：
      // - S-3(SPEED)は2回とも壁破壊無し反射の技。2回目反射直後の同一壁・隣接角(90ms以内)のみ保護し、対面の壁へ到達した時は確実に粉砕！
      // - POWER被弾相手は damageWall 側で「黄金バランス（崖際セーフ／貫通KO）」を正確に処理する
      if (!actor.spActiveShot) continue;
      if (actor.spType === 'speed' && ((actor.spMirageBounceCount || 0) < 2 || now - (actor._lastMirageAt || 0) < 90)) continue;
      for (const wall of this.walls) {
        if (!wall || wall.hp <= 0 || wall._removed) continue;
        if (actor.spType === 'speed' && wall === actor._lastMirageWall) continue;
        const tx = Math.cos(wall.angle);
        const ty = Math.sin(wall.angle);
        const nx = Math.cos(wall.theta);
        const ny = Math.sin(wall.theta);
        const vx = ax - wall.position.x;
        const vy = ay - wall.position.y;
        const along = vx * tx + vy * ty;
        const perp = vx * nx + vy * ny;
        const halfL = (wall.segLen || 230) * 0.5;
        const halfT = (wall.segThick || 28) * 0.5;
        const cx = Math.max(0, Math.abs(along) - halfL);
        const cy = Math.max(0, Math.abs(perp) - halfT);
        if (Math.hypot(cx, cy) <= fR + 4) {
          const wasIntact = wall.hp >= 2;
          wall.hp = 0;
          wall.repairTurns = this.climaxTriggered ? 0 : 5;
          wall.isSensor = true;
          wall._removed = true;
          this.pendingBodyRemovals.push(wall);
          this.smashPropOut('wall', wall.position.x, wall.position.y, Math.cos(wall.theta) * 30, Math.sin(wall.theta) * 30, 36, wall.angle);
          this.events.emit('WALL_BREAK', {
            wall,
            vel: { x: Math.cos(wall.theta) * 14, y: Math.sin(wall.theta) * 14 },
            isSp: true,
            wasIntact
          }, { priority: 10 });
          announceAction('wall_break', '壁壊れちゃったヨォー！', { minGapMs: 850 });

          // バグ修正：必殺ショット本人が壁を破壊した際にそのまま突き抜けて自爆場外しないよう、
          // 壁の衝撃で土俵内へ安全に踏みとどまり＆内側へバウンドさせる！（POWER/WEIGHT/ROLL/3壁目SPEED共通）
          const outX = Math.cos(wall.theta);
          const outY = Math.sin(wall.theta);
          const safeR = WALL_RADIUS - 38;
          const curAng = Math.atan2(actor.position.y - ARENA_Y, actor.position.x - CENTER);
          Matter.Body.setPosition(actor, {
            x: CENTER + Math.cos(curAng) * safeR,
            y: ARENA_Y + Math.sin(curAng) * safeR
          });
          const saveVel = { x: -outX * 4.8, y: -outY * 4.8 };
          Matter.Body.setVelocity(actor, saveVel);
          actor._pendingPostStepVel = saveVel;
          Matter.Body.setAngularVelocity(actor, actor.angularVelocity * 0.35);
          actor.spActiveShot = false;
          actor.spType = null;
          this.setSpPassThrough(actor, false);
          this.addPopup('壁粉砕!!', wall.position.x, wall.position.y - 26, '#ffe047');
          this.spawnBurst(actor.position.x, actor.position.y, '#ffe047', 12);
          this.spawnSmokePuff(actor.position.x, actor.position.y, 92, { vx: outX * 1.1, vy: outY * 1.1 });
          break;
        }
      }
    }
  }

  // ネバネバもちもち床：踏むと急ブレーキで減速（必殺ショット中は接触干渉なしで粉砕！）
  checkMochiPads(now) {
    if (!this.mochiPads?.length) return;
    const targets = [this.p1, this.p2, ...this.clones];
    for (const b of targets) {
      if (!b || b.rouletteHold) continue;
      const spd = Matter.Body.getSpeed(b);
      if (spd < 0.5) continue;
      for (let i = this.mochiPads.length - 1; i >= 0; i--) {
        const pad = this.mochiPads[i];
        if (Math.hypot(b.position.x - pad.x, b.position.y - pad.y) < pad.r + 22) {
          const isCrushVictim = Boolean(b.spVictim && now <= b.spVictim.until && (b.spVictim.spType === 'power' || b.spVictim.spType === 'spin'));
          if (b.spActiveShot || isCrushVictim) {
            const flyAng = Math.atan2(pad.y - b.position.y, pad.x - b.position.x);
            this.smashPropOut('mochi_pad', pad.x, pad.y, Math.cos(flyAng) * 30, Math.sin(flyAng) * 30, pad.r);
            this.mochiPads.splice(i, 1);
            continue;
          }
          Matter.Body.setVelocity(b, {
            x: b.velocity.x * 0.80,
            y: b.velocity.y * 0.80
          });
          Matter.Body.setAngularVelocity(b, b.angularVelocity * 0.82);
          pad.squishAt = now;
          if (now - (b.lastMochiAt || 0) > 420) {
            b.lastMochiAt = now;
            playComicFoley('mochi_squelch', 0.64);
            this.spawnBurst(b.position.x, b.position.y, '#ff9ecd', 7);
            this.shockRings.push({ x: pad.x, y: pad.y, maxR: pad.r + 24, color: '#ff85c0', born: now, dur: 260 });
          }
          break;
        }
      }
    }
  }

  // ルーレットマス：踏んだらルーレットが回り、ランダム方向へ踏んだ時の速度で発射！（必殺ショット中は貫通粉砕！）
  checkRoulettePads(now) {
    if (!this.roulettePads?.length) return;
    for (const b of [this.p1, this.p2]) {
      if (!b || b.rouletteHold) continue;
      const spd = Matter.Body.getSpeed(b);
      if (spd < 1.0) continue;
      for (let i = this.roulettePads.length - 1; i >= 0; i--) {
        const pad = this.roulettePads[i];
        // サドンデスでリング縮小して外に出たルーレットには吸着しない（瞬間場外バグ防止）
        if (Math.hypot(pad.x - CENTER, pad.y - ARENA_Y) > this.currentRingOutRadius - 24) continue;
        if (Math.hypot(b.position.x - pad.x, b.position.y - pad.y) < pad.r + 20) {
          const isCrushVictim = Boolean(b.spVictim && now <= b.spVictim.until && (b.spVictim.spType === 'power' || b.spVictim.spType === 'spin'));
          if (b.spActiveShot || isCrushVictim) {
            const flyAng = Math.atan2(pad.y - b.position.y, pad.x - b.position.x);
            this.smashPropOut('roulette_pad', pad.x, pad.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, pad.r, pad.displayAngle || 0);
            this.roulettePads.splice(i, 1);
            continue;
          }
          if (now - (b.lastRouletteAt || 0) < 1200) continue;
          const otherHold = (b === this.p1 ? this.p2 : this.p1)?.rouletteHold;
          if (otherHold && otherHold.pad === pad) continue;

          // P2Pオンラインでも両端末で一致する疑似ランダム方向を抽選（開いた穴も含む完全360°で一発逆転のハラハラ！）
          this.rouletteSpinSeq = (this.rouletteSpinSeq || 0) + 1;
          const rRng = mulberry32(
            this.baseSeed + this.roundIndex * 4099 + this.turnCount * 313 + this.rouletteSpinSeq * 97 + (pad.idx || 0) * 19
          );
          const targetAng = rRng() * Math.PI * 2;
          const startAng = ((pad.displayAngle || 0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          const diff = ((targetAng - startAng) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          // 乗ったらゆっくり2周回転してハラハラ演出し、速度上限20でランダム方向へ発射！
          const totalSweep = Math.PI * 2 * 2 + diff;
          const savedSpeed = Math.max(6.5, Math.min(20, spd));

          Matter.Body.setPosition(b, { x: pad.x, y: pad.y });
          Matter.Body.setVelocity(b, { x: 0, y: 0 });
          Matter.Body.setAngularVelocity(b, 0);

          b.rouletteHold = {
            pad,
            startAt: now,
            dur: 1180,
            startAng,
            targetAng,
            totalSweep,
            savedSpeed,
            lastTickStep: -1
          };
          playSE('pop', 0.72);
          this.spawnBurst(pad.x, pad.y, '#ffe047', 12);
          this.shockRings.push({ x: pad.x, y: pad.y, maxR: pad.r + 30, color: '#ffe047', born: now, dur: 300 });
          break;
        }
      }
    }
  }

  updateRouletteHolds(now) {
    for (const b of [this.p1, this.p2]) {
      if (!b || !b.rouletteHold) continue;
      const h = b.rouletteHold;
      const elapsed = Math.max(0, now - h.startAt);
      const t = Math.min(1, elapsed / h.dur);
      const ease = 1 - Math.pow(1 - t, 3.6);
      const curAng = h.startAng + h.totalSweep * ease;
      h.pad.displayAngle = curAng;

      // 回転中のチッチッチッ音（約60度ごと・コミカルなルーレット木片クリック！）
      const tickStep = Math.floor((h.totalSweep * ease) / (Math.PI / 3));
      if (tickStep > h.lastTickStep && t < 0.96) {
        h.lastTickStep = tickStep;
        playComicFoley('roulette_tick', 0.48);
      }

      if (t < 1) {
        Matter.Body.setPosition(b, { x: h.pad.x, y: h.pad.y });
        Matter.Body.setVelocity(b, { x: 0, y: 0 });
        Matter.Body.setAngularVelocity(b, 0);
      } else {
        // 決定したランダム方向へ、踏んだ時の速度そのまま発射！
        Matter.Body.setPosition(b, { x: h.pad.x, y: h.pad.y });
        Matter.Body.setVelocity(b, {
          x: Math.cos(h.targetAng) * h.savedSpeed,
          y: Math.sin(h.targetAng) * h.savedSpeed
        });
        Matter.Body.setAngularVelocity(b, (h.targetAng > Math.PI ? 1 : -1) * 0.26);
        b.lastRouletteAt = now;
        b.rouletteHold = null;
        h.pad.launchFlashAt = now;
        playSE('confirm_big', 0.88);
        this.spawnBurst(h.pad.x, h.pad.y, '#ffe047', 16);
        this.shockRings.push({ x: h.pad.x, y: h.pad.y, maxR: 88, color: '#ff477e', born: now, dur: 300 });
        this.speedBursts.push({ x: h.pad.x, y: h.pad.y, angle: h.targetAng, born: now, dur: 320 });
        const otherB = b === this.p1 ? this.p2 : this.p1;
        this.tryTriggerSecondaryFinishZoom(b, otherB, now, '#ff2442');
      }
    }
  }

  checkDashPads(now) {
    if (!this.dashPads.length) return;
    for (const b of [this.p1, this.p2]) {
      const spd = Matter.Body.getSpeed(b);
      if (spd < 1.2) continue;
      for (let i = this.dashPads.length - 1; i >= 0; i--) {
        const pad = this.dashPads[i];
        if (Math.hypot(b.position.x - pad.x, b.position.y - pad.y) < pad.r + 24) {
          const isPowerVictim = Boolean(b.spVictim && now <= b.spVictim.until && b.spVictim.spType === 'power');
          if (b.spActiveShot || isPowerVictim) {
            const flyAng = Math.atan2(pad.y - b.position.y, pad.x - b.position.x);
            this.smashPropOut('dash_pad', pad.x, pad.y, Math.cos(flyAng) * 30, Math.sin(flyAng) * 30, pad.r, pad.angle);
            this.dashPads.splice(i, 1);
            continue;
          }
          if (now - (b.lastDashAt || 0) < 480) continue;
          b.lastDashAt = now;
          pad.boostAt = now;
          const moveAng = Math.atan2(b.velocity.y, b.velocity.x);
          const boostSpd = Math.min(39, Math.max(22, spd * 1.42));
          const vx = Math.cos(moveAng) * 0.65 + Math.cos(pad.angle) * 0.35;
          const vy = Math.sin(moveAng) * 0.65 + Math.sin(pad.angle) * 0.35;
          const vLen = Math.max(0.01, Math.hypot(vx, vy));
          Matter.Body.setVelocity(b, {
            x: (vx / vLen) * boostSpd,
            y: (vy / vLen) * boostSpd
          });
          playSE('confirm_big', 0.82);
          this.spawnBurst(pad.x, pad.y, '#00e5ff', 16);
          this.spawnSmokePuff(pad.x, pad.y, 124);
          this.shockRings.push({ x: pad.x, y: pad.y, maxR: 88, color: '#00e5ff', born: now, dur: 290 });
          this.speedBursts.push({ x: pad.x, y: pad.y, angle: Math.atan2(vy, vx), born: now, dur: 340 });
          break;
        }
      }
    }
  }

  checkHarisens(now) {
    if (!this.harisens.length) return;
    const targets = [this.p1, this.p2, ...this.clones];
    for (const b of targets) {
      if (!b) continue;
      const spd = Matter.Body.getSpeed(b);

      // 巨大ハリセン張り飛ばし判定（必殺ショット中はハリセンを粉砕して吹っ飛ばす！）
      if (spd > 0.6) {
        for (let i = this.harisens.length - 1; i >= 0; i--) {
          const hr = this.harisens[i];
          if (Math.hypot(b.position.x - hr.x, b.position.y - hr.y) < hr.r + 26) {
            const isCrushVictim = Boolean(b.spVictim && now <= b.spVictim.until && (b.spVictim.spType === 'power' || b.spVictim.spType === 'spin'));
            if (b.spActiveShot || isCrushVictim) {
              const flyAng = Math.atan2(hr.y - b.position.y, hr.x - b.position.x);
              this.smashPropOut('harisen', hr.x, hr.y, Math.cos(flyAng) * 32, Math.sin(flyAng) * 32, hr.r, hr.angle || 0);
              this.harisens.splice(i, 1);
              continue;
            }
            if (now - (b.lastHarisenAt || 0) <= 680 || now - (hr.swingAt || 0) < 550) continue;
            hr.swingAt = now;
            b.lastHarisenAt = now;
            this.fighterTouchedDuringTurn = true;

            const hasHarisenArmor = (b.armorTurns || 0) > 0;
            const harisenArmorMult = hasHarisenArmor ? 0.35 : 1.0;
            const slapAng = Math.atan2(b.position.y - hr.y, b.position.x - hr.x) + 0.35;
            const slapSpd = Math.min(21, Math.max(12, spd * 0.85 + 6)) * harisenArmorMult;
            Matter.Body.setVelocity(b, {
              x: Math.cos(slapAng) * slapSpd,
              y: Math.sin(slapAng) * slapSpd
            });
            Matter.Body.setAngularVelocity(b, 0.65 * harisenArmorMult);
            const hDmg = Math.max(1, Math.round(8 * harisenArmorMult));
            b.damage = Math.min(300, (b.damage || 0) + hDmg);
            b.hurtUntil = now + 1100;
            this.triggerJellySquash(b, slapAng, 1.12);

            if (b.label === 'p1' || b.label === 'p2') {
              this.matchStats[b.label].harisenHits++;
            }
            this.shake = 16;
            playSE('harisen', 1.0);
            this.spawnHitFlash(b.position.x, b.position.y, 158, '#ffe047');
            this.addPopup(hasHarisenArmor ? `ヨロイ +${hDmg}%` : `+${hDmg}%`, hr.x, hr.y - 16, hasHarisenArmor ? '#ffe047' : '#ff2a5f');
            if (b.label === 'p1' || b.label === 'p2') {
              const otherB = b === this.p1 ? this.p2 : this.p1;
              this.tryTriggerSecondaryFinishZoom(b, otherB, now, '#ff2442');
            }
            break;
          }
        }
      }
    }
  }

  spawnSmokePuff(x, y, size = 115, opts = null) {
    this.smokePuffs.push({
      x,
      y,
      size,
      rot: Math.random() * Math.PI * 2,
      vx: opts?.vx || (Math.random() - 0.5) * 0.5,
      vy: opts?.vy || -0.35,
      tint: opts?.tint || null,
      isClone: Boolean(opts?.isClone),
      born: performance.now(),
      dur: opts?.dur || 380
    });
  }

  spawnHitFlash(x, y, size = 155, ringCol = '#ffe047', opts = null) {
    const now = performance.now();
    const tier = opts?.tier || (size >= 200 ? 'sp' : (size >= 150 ? 'heavy' : 'light'));
    this.hitFlashes.push({
      x,
      y,
      size: size * 1.12,
      color: ringCol,
      tier,
      rot: (Math.random() - 0.5) * 1.2,
      born: now,
      dur: tier === 'sp' ? 380 : 320
    });
    this.smokePuffs.push({
      x,
      y,
      size: size * 0.92,
      rot: Math.random() * Math.PI * 2,
      vx: (Math.random() - 0.5) * 0.6,
      vy: -0.3,
      born: now,
      dur: 410
    });
    this.shockRings.push({ x, y, maxR: size * 0.72, color: ringCol, rot: Math.random() * Math.PI * 2, born: now, dur: 310 });
  }

  updateFighterTrails(now) {
    for (const b of [this.p1, this.p2]) {
      if (!b.trail) b.trail = [];
      const spd = Matter.Body.getSpeed(b);
      // ゴツゴツ石の床：擦れブレーキ時に角張り小石ポリゴン＆砂煙パフを散らして重摩擦の手触りを演出！
      if (this.stageTheme === 'stone' && spd >= 3.2 && now - (b.lastStoneDustAt || 0) >= 48) {
        b.lastStoneDustAt = now;
        const backAng = Math.atan2(-b.velocity.y, -b.velocity.x) + (Math.random() - 0.5) * 0.9;
        const isPuff = Math.random() > 0.52;
        this.particles.push({
          x: b.position.x + (Math.random() - 0.5) * 24,
          y: b.position.y + (Math.random() - 0.5) * 24,
          vx: Math.cos(backAng) * (1.2 + Math.random() * 1.8),
          vy: Math.sin(backAng) * (1.2 + Math.random() * 1.8),
          color: Math.random() > 0.45 ? '#b7afa1' : '#857d70',
          kind: 'stone',
          isPuff,
          size: isPuff ? (7 + Math.random() * 5) : (4.2 + Math.random() * 3.4),
          rot: Math.random() * Math.PI * 2,
          dur: 420,
          born: now
        });
      }

      const trailMinGap = b.spActiveShot ? 14 : 25;
      const trailMaxLen = b.spActiveShot ? 10 : 7;
      const trailLife = b.spActiveShot ? 280 : 190;
      if (spd >= (b.spActiveShot ? 5.5 : 10.5) && now - (b.lastTrailAt || 0) >= trailMinGap) {
        b.lastTrailAt = now;
        b.trail.push({
          x: b.position.x,
          y: b.position.y,
          angle: b.angle,
          scaleMult: b.scaleMult || 1.0,
          isSp: Boolean(b.spActiveShot),
          spType: b.spType || null,
          born: now
        });
        if (b.trail.length > trailMaxLen) b.trail.shift();

        if (b.spActiveShot) {
          const prof = SP_SKILL_TYPES[b.spType] || SP_SKILL_TYPES.power;
          this.particles.push({
            x: b.position.x + (Math.random() - 0.5) * 32,
            y: b.position.y + (Math.random() - 0.5) * 32,
            vx: (Math.random() - 0.5) * 2.6,
            vy: (Math.random() - 0.5) * 2.6,
            color: Math.random() > 0.45 ? prof.subColor : prof.color,
            kind: Math.random() > 0.45 ? 'star' : 'streak',
            size: 5.5 + Math.random() * 3.2,
            dur: 380,
            born: now
          });
        }
      }
      b.trail = b.trail.filter((t) => now - t.born < (t.isSp ? 280 : 190));
    }
  }

  spawnBurst(x, y, color, count = 10) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 2.8 + Math.random() * 5.6;
      const mod = i % 3;
      const kind = mod === 0 ? 'star' : (mod === 1 ? 'streak' : 'dot');
      this.particles.push({
        x, y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        color: (mod === 0 && Math.random() > 0.45) ? '#ffe047' : color,
        kind,
        size: kind === 'star' ? (6.5 + Math.random() * 3.5) : (kind === 'streak' ? (2.8 + Math.random() * 1.6) : (3.6 + Math.random() * 2.2)),
        dur: 420 + Math.random() * 90,
        born: now
      });
    }
  }

  addPopup(text, x, y, color) {
    this.popups.push({ text, x, y, color, born: performance.now() });
  }

  maybeSpawnStageItem(forcedItem = null) {
    if (!Array.isArray(this.activeItems)) this.activeItems = [];
    if (forcedItem) {
      this.activeItems.push(forcedItem);
      return;
    }
    const spawnEveryTurn = this.chaosMode === 'gimmick_hell';
    if (this.activeItems.length >= MAX_STAGE_ITEMS) return;
    if (!spawnEveryTurn && (this.roundTurnCount < 2 || this.roundTurnCount % 2 !== 0)) return;

    // 全ステージギミック＆既存アイテム＆キャラ＆分身と絶対に重ならない安全位置を厳選！
    const itemR = 30;
    const safeRingR = Math.max(150, (this.currentRingOutRadius || RING_OUT_RADIUS) - 108);
    const blockers = [];
    this.activeItems.forEach((it) => blockers.push({ x: it.x, y: it.y, r: (it.r || itemR) + 22 }));
    this.bumpers.forEach((b) => blockers.push({ x: b.position.x, y: b.position.y, r: 34 }));
    this.miniPillars.forEach((p) => blockers.push({ x: p.position.x, y: p.position.y, r: 20 }));
    this.mochiPads.forEach((m) => blockers.push({ x: m.x, y: m.y, r: m.r || 42 }));
    this.roulettePads.forEach((rp) => blockers.push({ x: rp.x, y: rp.y, r: rp.r || 42 }));
    this.harisens.forEach((h) => blockers.push({ x: h.x, y: h.y, r: h.r || 46 }));
    if (this.p1) blockers.push({ x: this.p1.position.x, y: this.p1.position.y, r: 62 });
    if (this.p2) blockers.push({ x: this.p2.position.x, y: this.p2.position.y, r: 62 });
    this.clones.forEach((cl) => blockers.push({ x: cl.position.x, y: cl.position.y, r: 54 }));
    this.raidAllies.forEach((al) => blockers.push({ x: al.position.x, y: al.position.y, r: 54 }));

    let bestSpot = null;
    let bestClearance = -Infinity;
    for (let tries = 0; tries < 56; tries++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 54 + Math.sqrt(Math.random()) * Math.max(40, safeRingR - 54);
      const ix = Math.round(CENTER + Math.cos(ang) * rad);
      const iy = Math.round(ARENA_Y + Math.sin(ang) * rad);
      let minClear = Infinity;
      for (let i = 0; i < blockers.length; i++) {
        const bl = blockers[i];
        const cl = Math.hypot(bl.x - ix, bl.y - iy) - (bl.r + itemR);
        if (cl < minClear) minClear = cl;
      }
      if (minClear > bestClearance) {
        bestClearance = minClear;
        bestSpot = { x: ix, y: iy };
      }
    }

    // ギミック・既存アイテム・キャラとの間に最低18px以上の明確な隙間がある位置のみ追加出現させる
    if (bestSpot && bestClearance >= 18) {
      // SP MAXはレア枠（出現率8%・他4種は各23%）。両者すでにSP100%満タン時は候補から外す
      const bothSpFull = (this.p1?.spGauge || 0) >= 100 && (this.p2?.spGauge || 0) >= 100;
      const pool = ITEM_TYPES.filter((it) => it.id !== 'sp_max' || !bothSpFull);
      const totalWeight = pool.reduce((sum, it) => sum + (it.weight || 20), 0);
      let roll = Math.random() * totalWeight;
      let typeObj = pool[0];
      for (const it of pool) {
        roll -= (it.weight || 20);
        if (roll <= 0) {
          typeObj = it;
          break;
        }
      }
      this.activeItems.push({ x: bestSpot.x, y: bestSpot.y, r: itemR, typeId: typeObj.id });
      const popNow = performance.now();
      this.shockRings.push({ x: bestSpot.x, y: bestSpot.y, maxR: 64, color: '#ffe047', born: popNow, dur: 300 });
      this.spawnBurst(bestSpot.x, bestSpot.y, '#ffe047', 10);
    }
  }

  checkItemPickup() {
    if (!this.activeItems || this.activeItems.length === 0) return;

    const pointToSegDist = (px, py, x1, y1, x2, y2) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len2 = dx * dx + dy * dy;
      if (len2 <= 1e-6) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };

    for (const label of ['p1', 'p2']) {
      let b = label === 'p1' ? this.p1 : this.p2;
      if (!b || b._isFallenOut) continue;
      const curX = b.position.x;
      const curY = b.position.y;
      const prev = b._lastItemCheckPos || { x: curX, y: curY };
      const pickupR = Math.max(54, 62 * (b.scaleMult || 1));

      // 高速必殺通過（SPEED 3.45倍等）でも絶対にすり抜けない連続線分判定＋複数同時回収対応！
      for (let idx = this.activeItems.length - 1; idx >= 0; idx--) {
        const it = this.activeItems[idx];
        const dist = pointToSegDist(it.x, it.y, prev.x, prev.y, curX, curY);
        if (dist < pickupR) {
          const pickedId = it.typeId;
          const px = it.x, py = it.y;
          this.activeItems.splice(idx, 1);
          playSE('glue', 0.9);

          const actorName = this.getPlayerDisplayTag(label);
          if (pickedId === 'big') {
            b.bigTurns = 3;
            playComicFoley('balloon_inflate', 0.72);
            const bigScale = this.getFatScale(label);
            this.applyFighterScale(label, bigScale);
            b = label === 'p1' ? this.p1 : this.p2;
            this.refreshBodyPhysicsForHappening(b);
            announceAction('item_big', `${actorName}でかすぎィ！`, { minGapMs: 550 });
            this.addPopup('どすこい!!', px, py, '#ff5429');
            this.shockRings.push({ x: px, y: py, maxR: 98, color: '#ff6a00', born: performance.now(), dur: 340 });
            this.spawnSmokePuff(px, py, 132);
          } else if (pickedId === 'turbo') {
            b.turboReady = true;
            announceAction('item_speed', `${actorName}、\n次の発射が爆速ゥ！`, { minGapMs: 550 });
            this.shockRings.push({ x: px, y: py, maxR: 85, color: '#00b4ff', born: performance.now(), dur: 320 });
            this.speedBursts.push({ x: px, y: py, angle: -Math.PI / 2, born: performance.now(), dur: 360 });
          } else if (pickedId === 'bunshin') {
            playSE('clone_poof', 0.95);
            this.spawnBunshinClones(label);
            announceAction('bunshin_cast', `${actorName}が分身だァ！`, { minGapMs: 550 });
            this.addPopup('分身!!', px, py, '#9b5de5');
          } else if (pickedId === 'heal') {
            b.damage = 0;
            announceAction('item_heal', `${actorName}、完全回復\n元気ハツラツゥ！`, { minGapMs: 550 });
            this.shockRings.push({ x: px, y: py, maxR: 88, color: '#1fd173', born: performance.now(), dur: 340 });
            this.addPopup('全回復 0%!', px, py, '#1fd173');
          } else if (pickedId === 'sp_max') {
            this.spMaxItemPicked = true;
            this.addSpGauge(b, 100);
            playSE('confirm_big', 0.96);
            announceAction('item_sp_max', `${actorName}が\n必殺ゲージ満タンだぜェェ！`, { minGapMs: 350 });
            this.addPopup('SP MAX!!', px, py, '#ffe047');
            this.shockRings.push({ x: px, y: py, maxR: 122, color: '#ffe047', born: performance.now(), dur: 400 });
            this.spawnBurst(px, py, '#ffe047', 22);
          }
          this.spawnBurst(px, py, '#ffffff', 14);
        }
      }
      b._lastItemCheckPos = { x: b.position.x, y: b.position.y };
    }
  }

  exportSyncSnapshot(nextTurn) {
    return {
      roundIndex: this.roundIndex,
      currentRound: this.currentRound,
      p1Wins: this.p1Wins,
      p2Wins: this.p2Wins,
      p1Pos: { x: this.p1.position.x, y: this.p1.position.y },
      p1Ang: this.p1.angle,
      p1Dmg: this.p1.damage,
      p1Big: this.p1.bigTurns,
      p1Turbo: this.p1.turboReady,
      p1Sp: this.p1.spGauge || 0,
      p1SpUsed: this.p1.spUsedCount || 0,
      p2Pos: { x: this.p2.position.x, y: this.p2.position.y },
      p2Ang: this.p2.angle,
      p2Dmg: this.p2.damage,
      p2Big: this.p2.bigTurns,
      p2Turbo: this.p2.turboReady,
      p2Sp: this.p2.spGauge || 0,
      p2SpUsed: this.p2.spUsedCount || 0,
      wallStates: this.walls.map((w) => ({ hp: w.hp, repairTurns: w.repairTurns || 0, isRepaired: Boolean(w.isRepaired) })),
      activeItem: this.activeItems[0] || null,
      activeItems: this.activeItems.map((it) => ({ ...it })),
      spMaxItemPicked: this.spMaxItemPicked,
      happeningId: this.activeHappening?.id || 'normal',
      climaxTriggered: this.climaxTriggered,
      currentRingOutRadius: this.currentRingOutRadius,
      turnCount: this.turnCount,
      roundTurnCount: this.roundTurnCount,
      nextTurn
    };
  }

  applySyncSnapshot(snap) {
    if (!snap) return;
    if (typeof snap.p1Wins === 'number') this.p1Wins = snap.p1Wins;
    if (typeof snap.p2Wins === 'number') this.p2Wins = snap.p2Wins;
    if (typeof snap.currentRound === 'number') this.currentRound = snap.currentRound;
    if (snap.happeningId) {
      this.activeHappening = HAPPENING_EVENTS.find((h) => h.id === snap.happeningId) || HAPPENING_EVENTS[HAPPENING_EVENTS.length - 1];
    }
    if (typeof snap.climaxTriggered === 'boolean') this.climaxTriggered = snap.climaxTriggered;
    if (typeof snap.spMaxItemPicked === 'boolean') this.spMaxItemPicked = snap.spMaxItemPicked;
    if (typeof snap.currentRingOutRadius === 'number') this.currentRingOutRadius = snap.currentRingOutRadius;

    if (typeof snap.roundIndex === 'number' && snap.roundIndex !== this.roundIndex) {
      this.roundIndex = snap.roundIndex;
      this.generateRandomObstacles(this.baseSeed + this.roundIndex * 7919);
      if (this.chaosMode === 'boss_raid') {
        this.spawnRaidAllySquad(this.roundIndex);
      }
    }

    const nat1 = this.getNaturalBaseScale('p1');
    const nat2 = this.getNaturalBaseScale('p2');
    this.p1.bigTurns = snap.p1Big;
    this.p2.bigTurns = snap.p2Big;
    this.applyFighterScale('p1', snap.p1Big > 0 ? this.getFatScale('p1') : nat1);
    this.applyFighterScale('p2', snap.p2Big > 0 ? this.getFatScale('p2') : nat2);
    Matter.Body.setPosition(this.p1, snap.p1Pos);
    Matter.Body.setAngle(this.p1, snap.p1Ang);
    Matter.Body.setVelocity(this.p1, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(this.p1, 0);
    this.p1.damage = snap.p1Dmg;
    this.p1.bigTurns = snap.p1Big;
    this.p1.turboReady = snap.p1Turbo;
    if (typeof snap.p1Sp === 'number') this.p1.spGauge = snap.p1Sp;
    if (typeof snap.p1SpUsed === 'number') this.p1.spUsedCount = snap.p1SpUsed;
    this.p1.spActiveShot = false;
    this.p1.rouletteHold = null;
    this.setSpPassThrough(this.p1, false);

    Matter.Body.setPosition(this.p2, snap.p2Pos);
    Matter.Body.setAngle(this.p2, snap.p2Ang);
    Matter.Body.setVelocity(this.p2, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(this.p2, 0);
    this.p2.damage = snap.p2Dmg;
    this.p2.bigTurns = snap.p2Big;
    this.p2.turboReady = snap.p2Turbo;
    if (typeof snap.p2Sp === 'number') this.p2.spGauge = snap.p2Sp;
    if (typeof snap.p2SpUsed === 'number') this.p2.spUsedCount = snap.p2SpUsed;
    this.p2.spActiveShot = false;
    this.p2.rouletteHold = null;
    this.setSpPassThrough(this.p2, false);

    if (Array.isArray(snap.wallStates)) {
      snap.wallStates.forEach((ws, idx) => {
        const cur = this.walls[idx];
        if (!cur) return;
        if (cur.hp > 0 && ws.hp <= 0) {
          Matter.Composite.remove(this.engine.world, cur);
          cur.hp = 0;
          cur.repairTurns = ws.repairTurns;
        } else if (cur.hp <= 0 && ws.hp > 0) {
          const rebuilt = this.createSingleWallBody(idx, ws.hp, ws.isRepaired);
          this.walls[idx] = rebuilt;
          Matter.Composite.add(this.engine.world, rebuilt);
        } else {
          cur.hp = ws.hp;
          cur.repairTurns = ws.repairTurns;
        }
      });
    }
    if (Array.isArray(snap.activeItems)) {
      this.activeItems = snap.activeItems.filter(Boolean).map((it) => ({ ...it }));
    } else {
      this.activeItems = snap.activeItem ? [{ ...snap.activeItem }] : [];
    }
    if (typeof snap.turnCount === 'number') this.turnCount = snap.turnCount;
    if (typeof snap.roundTurnCount === 'number') this.roundTurnCount = snap.roundTurnCount;

    this.pendingShots = { p1: null, p2: null };
    this.turn = snap.nextTurn;
    this.resetTurnShotTimer();
    this.notifySpUI();
    this.updateTurnBanner();
    this.triggerTurnCutin(snap.nextTurn);
  }

  onNetworkAction(data) {
    if (!data || typeof data !== 'object') return;
    const validActor = data.actor === 'p1' || data.actor === 'p2' ? data.actor : null;
    const clampNum = (v, lo, hi, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback);
    if (data.kind === 'emote' && validActor) {
      this.triggerEmote(validActor, String(data.icon || '').slice(0, 8), data.text, true);
      return;
    }
    if (data.kind === 'simul_lock' && validActor && data.shot && typeof data.shot === 'object') {
      const sv = data.shot.vel;
      if (!sv || !Number.isFinite(sv.x) || !Number.isFinite(sv.y)) return;
      this.pendingShots[validActor] = {
        vel: { x: clampNum(sv.x, -85, 85, 0), y: clampNum(sv.y, -85, 85, 0) },
        angVel: clampNum(data.shot.angVel, -2, 2, 0),
        spUsed: Boolean(data.shot.spUsed)
      };
      if (this.pendingShots.p1 && this.pendingShots.p2 && this.turn === 'simul_aim') {
        this.launchSimultaneousVolley();
      } else {
        this.callbacks.onTurn?.(`${this.getPlayerDisplayTag(validActor)} が狙いロック完了！`);
      }
      return;
    }
    if (data.kind === 'shot' && validActor) {
      if (!Number.isFinite(data.pos?.x) || !Number.isFinite(data.pos?.y) || !Number.isFinite(data.vel?.x) || !Number.isFinite(data.vel?.y)) {
        return;
      }
      const safePos = { x: clampNum(data.pos.x, -240, 1240, 500), y: clampNum(data.pos.y, -240, 1340, 544) };
      const safeVel = { x: clampNum(data.vel.x, -85, 85, 0), y: clampNum(data.vel.y, -85, 85, 0) };
      const safeAngVel = clampNum(data.angVel, -2, 2, 0);
      const target = validActor === 'p1' ? this.p1 : this.p2;
      this.comboHits = 0;
      this.finishZoomTriggeredThisTurn = false;
      this.activeShotTurnShooter = validActor;
      this.fighterTouchedDuringTurn = false;
      this.shotMovedAt = performance.now();
      Matter.Body.setPosition(target, safePos);
      Matter.Body.setVelocity(target, safeVel);
      Matter.Body.setAngularVelocity(target, safeAngVel);
      target.turboReady = false;
      const remoteSp = Boolean(data.spUsed);
      const remoteProf = getFighterSpProfile(target.fighter);
      target.spActiveShot = remoteSp;
      target.spType = remoteSp ? remoteProf.id : null;
      target.spMirageReflected = false;
      target.spMirageBounceCount = 0;
      this.setSpPassThrough(target, remoteSp ? (remoteProf.id === 'speed' ? 'gimmick_only' : 'all') : false);
      if (remoteSp) {
        target.spUsedCount = (target.spUsedCount || 0) + 1;
        target.spGauge = 0;
        target.spArmed = false;
        if (remoteProf.id === 'weight') target.armorTurns = 1;
        this.spawnBurst(target.position.x, target.position.y, remoteProf.color, 22);
      }
      playSE(data.spUsed ? 'confirm_big' : 'pop', 0.88);
      announceAction(data.spUsed ? 'sp_fire' : 'shot', data.spUsed ? '必殺スマッシュ発射ァ！' : '発射ァ！', { minGapMs: 350 });
      this.turn = validActor === 'p1' ? 'wait_p2' : 'wait_p1';
      this.shotTimer = null;
      this.lastShooter = validActor;
      this.notifySpUI();
      this.callbacks.onTurn?.('激突だァ！！');
    } else if (data.kind === 'sync_state') {
      this.applySyncSnapshot(data.snap);
    }
  }

  controllableBody() {
    if (this.coinToss || this.spCutin || this.activeSwing) return null;
    if (performance.now() < (this.turnInputUnlockAt || 0)) return null;
    if (this.turnMode === 'simul') {
      if (this.turn !== 'simul_aim') return null;
      if (this.isLocal2P) {
        return this.simulLocalStep === 'p2' ? this.p2 : this.p1;
      }
      return this.myLabel === 'p1' ? this.p1 : this.p2;
    }
    if (this.isLocal2P) {
      if (this.turn === 'p1') return this.p1;
      if (this.turn === 'p2') return this.p2;
      return null;
    }
    if (this.turn === this.myLabel) {
      return this.myLabel === 'p1' ? this.p1 : this.p2;
    }
    return null;
  }

  mapDragDistToShotPull(rawDist) {
    if (rawDist < CANCEL_PULL_DIST) return 0;
    const u = Math.max(0, Math.min(1, (rawDist - CANCEL_PULL_DIST) / Math.max(1, DRAG_MAX_DIST - CANCEL_PULL_DIST)));
    return Math.max(0.5, u * MAX_PULL_DIST);
  }

  computeEffectivePull(clampedDist) {
    const ratio = Math.max(0, Math.min(1, clampedDist / MAX_PULL_DIST));
    if (ratio <= 0) return 0;
    // モンスト／スマブラ参考の2ゾーン爽快カーブ：
    // 0〜22%＝数mmの精密微調整ゾーン ／ 22〜100%＝中引きからキレよく飛び出す爽快リニア寄りカーブ（100%は既存と完全同一90）！
    const microCut = 0.22;
    const microTop = 12.0;
    if (ratio <= microCut) {
      const t = ratio / microCut;
      return 0.95 + Math.pow(t, 1.55) * (microTop - 0.95);
    }
    const t = (ratio - microCut) / (1 - microCut);
    return microTop + Math.pow(t, 1.26) * (BASE_PULL_SCALE - microTop);
  }

  computeVelocityForShot(actor, dx, dy, clampedDist, useSp = false) {
    const ang = Math.atan2(dy, dx);
    const st = actor.fighter.stats;
    const turboBoost = actor.turboReady ? 1.38 : 1.0;
    const spProf = useSp ? getFighterSpProfile(actor.fighter) : null;
    // SPEED必殺は他必殺より圧倒的に速い超音速（1.92 * 1.8 = 3.45倍）！
    const spBoost = useSp
      ? (spProf.id === 'speed' ? 3.45 : (spProf.id === 'power' ? 1.62 : 1.52))
      : 1.0;
    // Tiledステージ定義のショット倍率補正（ゴツゴツ石の床など） ／ ミニ人間：軽快な俊敏ボーナス
    const stageShotMult = useSp
      ? (this.stageSpec?.spShotSpeedMult ?? 1.0)
      : (this.stageSpec?.shotSpeedMult ?? 1.0);
    const sizeShotMult = this.sizeMode === 'mini' ? 1.10 : 1.0;
    const speedExtraBoost = (!useSp && (st.speed || 60) > 72) ? ((st.speed - 72) / 100) * 0.07 : 0;
    const mult = (0.31 + ((st.speed || 60) / 100) * 0.13 + speedExtraBoost + ((st.power || 60) / 100) * 0.075) * turboBoost * spBoost * stageShotMult * sizeShotMult;
    const effectivePull = this.computeEffectivePull(clampedDist);
    const vel = { x: Math.cos(ang) * effectivePull * mult, y: Math.sin(ang) * effectivePull * mult };
    // 発射時はガイドラインと100%完全一致させるため無回転で直進し、衝突時の物理トルクで回転させる
    const angVel = 0;
    return { vel, angVel };
  }

  /**
   * スマブラ式「撃墜確定フィニッシュズーム」軌道予測：
  /**
   * 高忠実シャドウ物理ロールアウト（Matter.js実機と完全同一のボディ・壁HP/180msクールダウン・
   * バンパー回転トルク・動的サブステップ・氷床長距離・もち床・急ブレーキを最大460ステップ再現し、
   * 「詐欺ズーム（誤発動）」も「撃墜時の未発動」も根本からゼロにする！）
   */
  runRingOutShadowRollout(defender, postVx, postVy, attacker = null, speedScale = 1.0) {
    const vx0 = postVx * speedScale;
    const vy0 = postVy * speedScale;
    const startSpd = Math.hypot(vx0, vy0);
    if (startSpd < 1.2) return { ko: false, bounces: 0, exitSpd: 0, margin: 0 };

    const nowTs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const shotAgeAtStart = this.shotMovedAt ? Math.max(0, nowTs - this.shotMovedAt) : 500;
    let simSpVictim = (defender.spVictim && nowTs <= defender.spVictim.until)
      ? { ...defender.spVictim }
      : null;
    let simSpVictimUntilMs = simSpVictim ? Math.max(0, simSpVictim.until - nowTs) : -1;
    const skipGimmicksForSpVictim = Boolean(
      simSpVictim && (simSpVictim.spType === 'power' || simSpVictim.spType === 'spin')
    );

    const simEngine = Matter.Engine.create({ gravity: { x: 0, y: 0 } });
    const simWalls = [];
    this.walls.forEach((w) => {
      if (!w || w.hp <= 0 || w._removed) return;
      const wBody = Matter.Bodies.rectangle(w.position.x, w.position.y, w.segLen || 230, w.segThick || 28, {
        isStatic: true,
        angle: w.angle,
        restitution: w.restitution,
        friction: w.friction,
        label: 'pred_wall'
      });
      wBody.simHp = w.hp;
      wBody.theta = w.theta;
      // 既存の壁ヒットクールダウン（180ms）を正確に引き継ぐ
      const hitAgo = w.lastHitAt ? (nowTs - w.lastHitAt) : 9999;
      wBody.simLastHitMs = hitAgo < 180 ? -hitAgo : -9999;
      simWalls.push(wBody);
    });

    const statics = [...simWalls];
    if (!skipGimmicksForSpVictim) {
      this.cornerPosts.forEach((cp) => {
        if (!cp || cp._smashed) return;
        statics.push(Matter.Bodies.circle(cp.position.x, cp.position.y, 14, {
          isStatic: true,
          restitution: cp.restitution,
          label: 'pred_post'
        }));
      });
      this.bumpers.forEach((b) => {
        if (!b || b._smashed) return;
        statics.push(Matter.Bodies.circle(b.position.x, b.position.y, 31, {
          isStatic: true,
          restitution: b.restitution,
          label: 'pred_bumper'
        }));
      });
      this.miniPillars.forEach((p) => {
        if (!p || p._smashed) return;
        statics.push(Matter.Bodies.circle(p.position.x, p.position.y, 17, {
          isStatic: true,
          restitution: p.restitution,
          label: 'pred_pillar'
        }));
      });
    }

    const simDef = this.createBody(
      defender.position.x,
      defender.position.y,
      defender.fighter,
      'pred_def',
      defender.scaleMult || 1.0,
      false,
      Boolean(defender.isFatRound)
    );
    simDef.damage = defender.damage || 0;
    simDef.frictionAir = defender.frictionAir;
    simDef.restitution = defender.restitution;
    Matter.Body.setAngle(simDef, defender.angle);
    Matter.Body.setVelocity(simDef, { x: vx0, y: vy0 });
    Matter.Body.setAngularVelocity(simDef, defender.angularVelocity || 0);

    // 攻撃者本体も実機と同一の動的複合ボディで再現
    // 重要：呼出し時点で defender は既に「衝突後速度(postVx, postVy)」を与えられているため、
    // 初期重なり状態のまま simDef と simAtk を衝突させると Step 0 で二重反発（架空の加速）が起きて詐欺ズームの原因になる！
    // そのため、初期分離が完了するまでは負の collisionFilter.group (-777) で同士衝突のみ一時無効化し、
    // 分離後に通常衝突へ復帰させることで「Step 0 二重加速ゼロ」と「1バウンド後の攻撃者再衝突検知」を完全両立する！
    let simAtk = null;
    let atkOverlapProtected = false;
    const dynamicBodies = [simDef];
    const extraBodies = [];
    if (attacker && attacker !== defender) {
      const atkSpd = Matter.Body.getSpeed(attacker);
      const atkIsStopped = Boolean(attacker._spStopAtImpact || atkSpd < 0.25);
      simAtk = this.createBody(
        attacker.position.x,
        attacker.position.y,
        attacker.fighter,
        'pred_atk',
        attacker.scaleMult || 1.0,
        false,
        Boolean(attacker.isFatRound)
      );
      simAtk.frictionAir = attacker.frictionAir;
      simAtk.restitution = attacker.restitution;
      Matter.Body.setAngle(simAtk, attacker.angle);
      if (!atkIsStopped) {
        Matter.Body.setVelocity(simAtk, { x: attacker.velocity.x, y: attacker.velocity.y });
        Matter.Body.setAngularVelocity(simAtk, attacker.angularVelocity || 0);
      }
      const initDistAD = Math.hypot(defender.position.x - attacker.position.x, defender.position.y - attacker.position.y);
      if (initDistAD < 165) {
        atkOverlapProtected = true;
        simDef.parts.forEach((pt) => { pt.collisionFilter.group = -777; });
        simAtk.parts.forEach((pt) => { pt.collisionFilter.group = -777; });
      }
      dynamicBodies.push(simAtk);
      extraBodies.push(simAtk);
    }

    // 分身ダミー・レイド護衛も進路上の実体として考慮
    if (!skipGimmicksForSpVictim && this.clones?.length) {
      this.clones.forEach((cl) => {
        const sc = this.createBody(
          cl.position.x,
          cl.position.y,
          cl.fighter,
          'pred_clone',
          cl.scaleMult || 1.0,
          false,
          Boolean(cl.isFatRound)
        );
        sc.frictionAir = cl.frictionAir || 0.015;
        sc.restitution = cl.restitution || 0.9;
        Matter.Body.setAngle(sc, cl.angle || 0);
        Matter.Body.setVelocity(sc, { x: cl.velocity?.x || 0, y: cl.velocity?.y || 0 });
        extraBodies.push(sc);
        dynamicBodies.push(sc);
      });
    }
    Matter.Composite.add(simEngine.world, [...statics, ...extraBodies, simDef]);

    const pendingRem = [];
    let pendingSimDefVel = null;
    let simTimeMs = 0;
    let simStepIdx = 0;
    let bounceCount = 0;
    let lastBounceOtherId = null;
    let lastBounceTimeMs = -9999;
    let hitAtkAfterStart = false;
    let piercedWall = false;
    let abortedByObstacleOrBounce = false;

    const registerBounce = (other) => {
      if (other.id !== lastBounceOtherId || simTimeMs - lastBounceTimeMs >= 90) {
        bounceCount++;
        lastBounceOtherId = other.id;
        lastBounceTimeMs = simTimeMs;
      }
      if (bounceCount >= 2) {
        abortedByObstacleOrBounce = true;
        return false;
      }
      return true;
    };

    Matter.Events.on(simEngine, 'collisionStart', (ev) => {
      if (abortedByObstacleOrBounce) return;
      for (const pair of ev.pairs) {
        const a = pair.bodyA.parent || pair.bodyA;
        const b = pair.bodyB.parent || pair.bodyB;
        const other = a === simDef ? b : (b === simDef ? a : null);
        if (!other) continue;
        if (other.label === 'pred_atk') {
          if (simStepIdx >= 1) {
            hitAtkAfterStart = true;
            abortedByObstacleOrBounce = true;
          }
          continue;
        }
        // 分身は動的ボディかつ衝突時ブーストが絡むため即除外
        if (other.label === 'pred_clone') {
          bounceCount++;
          abortedByObstacleOrBounce = true;
          return;
        }
        // v12.29: 角ポール・バンパー・ミニ柱への「1回反射後落下」は許可（2回目で即除外！）
        if (other.label === 'pred_post' || other.label === 'pred_bumper' || other.label === 'pred_pillar') {
          const isNewBounce = (other.id !== lastBounceOtherId || simTimeMs - lastBounceTimeMs >= 90);
          if (!registerBounce(other)) return;
          // 実機と同一のオフセンター接触スピン（glanceSpin）をバンパー・ミニ柱で再現
          if (isNewBounce && (other.label === 'pred_bumper' || other.label === 'pred_pillar')) {
            const rx = other.position.x - simDef.position.x;
            const ry = other.position.y - simDef.position.y;
            const cross = rx * simDef.velocity.y - ry * simDef.velocity.x;
            const spinStat = (defender.fighter?.stats?.spin || 60) / 100;
            if (Math.abs(cross) > 40) {
              const glanceSpin = Math.sign(cross) * Math.min(0.32, (Math.abs(cross) / 2400) * (0.24 + spinStat * 0.28));
              Matter.Body.setAngularVelocity(simDef, Math.max(-0.62, Math.min(0.62, simDef.angularVelocity + glanceSpin)));
            }
          }
          continue;
        }
        if (other.label === 'pred_wall') {
          const w = other;
          if (w.simHp <= 0 || w._predRemoved) continue;
          if (simTimeMs - (w.simLastHitMs ?? -9999) < 180) {
            if (!registerBounce(w)) return;
            continue;
          }
          const spd = Matter.Body.getSpeed(simDef);

          if (simSpVictim && simTimeMs <= simSpVictimUntilMs) {
            w.simLastHitMs = simTimeMs;
            const wasIntactWall = w.simHp >= 2;
            const canPierce = Boolean(simSpVictim.canPierceIntactWall) || !wasIntactWall;
            w.simHp = 0;
            w.isSensor = true;
            w._predRemoved = true;
            pendingRem.push(w);
            const outX = Math.cos(w.theta);
            const outY = Math.sin(w.theta);
            if (canPierce) {
              piercedWall = true;
              simSpVictimUntilMs = Math.min(simSpVictimUntilMs, simTimeMs + 260);
              simSpVictim.canPierceIntactWall = true;
              const pierceSpd = Math.max(22.0, spd * 0.96);
              const pv = { x: outX * pierceSpd, y: outY * pierceSpd };
              Matter.Body.setVelocity(simDef, pv);
              pendingSimDefVel = pv;
            } else {
              abortedByObstacleOrBounce = true;
              return;
            }
            continue;
          }

          if (this.chaosMode !== 'one_hit' && spd < 5.5 && simDef.damage < 65) {
            if (!registerBounce(w)) return;
            continue;
          }

          // 通常ヒット：
          // ・heavyBreak(一撃貫通)時は壁を即消去し外向き速度を上書き（0バウンド貫通）
          // ・通常破壊(!heavyBreakでヒビ壁hp=1→0)や耐久残存時は、Matter.jsの現サブステップのpair.isSensor=falseにより
          //   実機でも1回跳ね返るため、必ず1バウンドとしてカウントする（詐欺ズーム完全防止！）
          w.simLastHitMs = simTimeMs;
          const baseHeavyThr = bounceCount >= 1 ? 16.5 : 14.0;
          const heavyThreshold = speedScale < 0.99 ? (baseHeavyThr + 1.4) : baseHeavyThr;
          const heavyBreak = this.chaosMode === 'one_hit' || (simDef.damage >= 90 && spd >= heavyThreshold);
          w.simHp -= heavyBreak ? 2 : 1;
          if (w.simHp <= 0 && heavyBreak) {
            piercedWall = true;
            w.simHp = 0;
            w.isSensor = true;
            w._predRemoved = true;
            pendingRem.push(w);
            const outX = Math.cos(w.theta);
            const outY = Math.sin(w.theta);
            const pv = { x: outX * Math.max(15, spd * 0.88), y: outY * Math.max(15, spd * 0.88) };
            Matter.Body.setVelocity(simDef, pv);
            pendingSimDefVel = pv;
          } else {
            if (w.simHp <= 0) {
              w.simHp = 0;
              w.isSensor = true;
              w._predRemoved = true;
              pendingRem.push(w);
            }
            if (!registerBounce(w)) return;
          }
        }
      }
    });

    // 氷床のロングスライド（最大7.6秒＝460ステップ）まで完全追跡！
    const maxSteps = 460;
    for (let step = 0; step < maxSteps; step++) {
      if (abortedByObstacleOrBounce) {
        return { ko: false, bounces: bounceCount, hitAtk: hitAtkAfterStart, exitSpd: 0, margin: 0 };
      }
      simStepIdx = step;
      simTimeMs = step * FIXED_DT;
      if (atkOverlapProtected && simAtk && (bounceCount > 0 || step >= 2)) {
        const sepDist = Math.hypot(simDef.position.x - simAtk.position.x, simDef.position.y - simAtk.position.y);
        if (bounceCount > 0 || sepDist > 142 || step >= 10) {
          atkOverlapProtected = false;
          simDef.parts.forEach((pt) => { pt.collisionFilter.group = 0; });
          simAtk.parts.forEach((pt) => { pt.collisionFilter.group = 0; });
        }
      }
      let maxDynSpd = 0;
      for (const db of dynamicBodies) {
        const s = Matter.Body.getSpeed(db);
        if (s > maxDynSpd) maxDynSpd = s;
      }
      const subDiv = Math.max(2, Math.min(10, Math.ceil(maxDynSpd / 10)));
      const subDt = FIXED_DT / subDiv;
      for (let sd = 0; sd < subDiv; sd++) {
        Matter.Engine.update(simEngine, subDt);
        if (abortedByObstacleOrBounce) {
          return { ko: false, bounces: bounceCount, hitAtk: hitAtkAfterStart, exitSpd: 0, margin: 0 };
        }
        if (pendingSimDefVel) {
          Matter.Body.setVelocity(simDef, pendingSimDefVel);
          pendingSimDefVel = null;
        }
        if (pendingRem.length > 0) {
          pendingRem.splice(0).forEach((rm) => {
            try { Matter.Composite.remove(simEngine.world, rm); } catch (_) {}
          });
        }
      }

      // 実機 applyQuickBrakingIfSlow と100%同一（260ms猶予・7500ms長時間減衰・0.72未満急減速）！
      const shotAgeMs = shotAgeAtStart + simTimeMs;
      if (shotAgeMs >= 260) {
        const longShotDamp = shotAgeMs > 7500;
        for (const db of dynamicBodies) {
          const s = Matter.Body.getSpeed(db);
          if (longShotDamp && s >= 0.72) {
            Matter.Body.setVelocity(db, { x: db.velocity.x * 0.88, y: db.velocity.y * 0.88 });
            Matter.Body.setAngularVelocity(db, db.angularVelocity * 0.88);
          } else if (s > 0 && s < 0.72) {
            Matter.Body.setVelocity(db, { x: db.velocity.x * 0.80, y: db.velocity.y * 0.80 });
            Matter.Body.setAngularVelocity(db, db.angularVelocity * 0.80);
            if (s < 0.26) {
              Matter.Body.setVelocity(db, { x: 0, y: 0 });
              Matter.Body.setAngularVelocity(db, 0);
            }
          }
        }
      }

      const curSpd = Matter.Body.getSpeed(simDef);
      if (!skipGimmicksForSpVictim) {
        // ルーレット（ランダム方向発射）に吸われる場合は事前予測不可のためスキップ（発射直後に二次判定！）
        if (this.roulettePads?.length && curSpd >= 1.0 && (nowTs - (defender.lastRouletteAt || -9999) + simTimeMs) >= 1200) {
          for (const pad of this.roulettePads) {
            if (Math.hypot(pad.x - CENTER, pad.y - ARENA_Y) > this.currentRingOutRadius - 24) continue;
            if (Math.hypot(simDef.position.x - pad.x, simDef.position.y - pad.y) < pad.r + 22) {
              return { ko: false, bounces: bounceCount, exitSpd: 0, margin: 0 };
            }
          }
        }
        // ハリセン（実機と同一の680ms/550msクールダウンを考慮し、ハリセン発動直後のStep 0誤除外を解消！）
        if (this.harisens?.length && curSpd > 0.6 && (nowTs - (defender.lastHarisenAt || -9999) + simTimeMs) > 680) {
          for (const hr of this.harisens) {
            if ((nowTs - (hr.swingAt || -9999) + simTimeMs) < 550) continue;
            if (Math.hypot(simDef.position.x - hr.x, simDef.position.y - hr.y) < hr.r + 26) {
              return { ko: false, bounces: bounceCount, exitSpd: 0, margin: 0 };
            }
          }
        }
        // もち床の速度＆回転減衰を実機と完全一致させる！
        if (this.mochiPads?.length && curSpd >= 0.5) {
          for (const pad of this.mochiPads) {
            if (Math.hypot(simDef.position.x - pad.x, simDef.position.y - pad.y) < pad.r + 22) {
              Matter.Body.setVelocity(simDef, { x: simDef.velocity.x * 0.80, y: simDef.velocity.y * 0.80 });
              Matter.Body.setAngularVelocity(simDef, simDef.angularVelocity * 0.82);
              break;
            }
          }
        }
      }

      // 攻撃側が防御側より先に場外へ落ちる（自爆先決着）ケースは防御側KOのズームを出さない！
      const dDef = Math.hypot(simDef.position.x - CENTER, simDef.position.y - ARENA_Y);
      const dAtk = simAtk ? Math.hypot(simAtk.position.x - CENTER, simAtk.position.y - ARENA_Y) : 0;
      if (dAtk > this.currentRingOutRadius && dDef <= this.currentRingOutRadius) {
        return { ko: false, bounces: bounceCount, exitSpd: 0, margin: 0 };
      }
      if (dDef > this.currentRingOutRadius) {
        if (dAtk > this.currentRingOutRadius && dAtk > dDef) {
          return { ko: false, bounces: bounceCount, exitSpd: 0, margin: 0 };
        }
        return {
          ko: true,
          bounces: bounceCount,
          hitAtk: hitAtkAfterStart,
          exitSpd: curSpd,
          margin: dDef - this.currentRingOutRadius,
          koTimeMs: simTimeMs,
          piercedWall
        };
      }
      if (curSpd < 0.26 && shotAgeMs >= 260) {
        return { ko: false, bounces: bounceCount, exitSpd: 0, margin: 0, koTimeMs: simTimeMs, piercedWall };
      }
    }
    return { ko: false, bounces: bounceCount, exitSpd: 0, margin: 0, koTimeMs: simTimeMs, piercedWall };
  }

  getFinishZoomProfile() {
    return this.stageSpec?.finishZoomProfile || {
      zeroBounce: { slowScale: 0.97, angleScale: 0.98, angleRad: 0.015, minExitSpd: 0.35, maxKoTimeMs: 2600 },
      oneBounce: { enabled: true, minStartSpd: 7.0, slowScale: 0.94, angleScale: 0.96, angleRad: 0.032, minExitSpd: 1.2, minAngleExitSpd: 0.9, maxKoTimeMs: 2300 },
      spPierce: { slowScale: 0.98, angleScale: 0.985, angleRad: 0.014, minExitSpd: 0.4, maxKoTimeMs: 2600 }
    };
  }

  predictDefenderRingOut(defender, postVx, postVy, attacker = null) {
    // v12.30: 統一物理シャドウ × ステージ別(standard/ice/stone)＆ケース別(spPierce/0バウンド/1バウンド)プロファイル分離判定！
    // ・石床(高摩擦2.85): 穴際ギリ落下まで爽快にキャッチ（0B 速度98.5% / 脱出0.15）
    // ・氷床(超低摩擦0.38): 2.2秒超のノロノロ長距離ドリフトを除外＆1B厳格化で詐欺ズーム＆気まずい間を同時解消
    // ・標準土俵: 現行の黄金バランス（0B緩和＋1B厳格）を維持
    // ・必殺壁貫通／ROLL投げ: 専用一直線プロファイル(spPierce)で取りこぼしゼロ
    const profile = this.getFinishZoomProfile();
    const base = this.runRingOutShadowRollout(defender, postVx, postVy, attacker, 1.0);
    if (!base.ko || base.hitAtk || base.bounces > 1) return false;

    const ang = Math.atan2(postVy, postVx);
    const spd = Math.hypot(postVx, postVy);
    const nowTs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const isSpVictimActive = Boolean(defender.spVictim && nowTs <= defender.spVictim.until);

    if (base.bounces === 0) {
      const cfg = (isSpVictimActive || base.piercedWall)
        ? profile.spPierce
        : profile.zeroBounce;
      if (base.koTimeMs > cfg.maxKoTimeMs) return false;

      const safeSlow = this.runRingOutShadowRollout(defender, postVx, postVy, attacker, cfg.slowScale);
      if (
        !safeSlow.ko ||
        safeSlow.hitAtk ||
        safeSlow.bounces > 0 ||
        safeSlow.exitSpd < cfg.minExitSpd ||
        safeSlow.koTimeMs > cfg.maxKoTimeMs + 350
      ) {
        return false;
      }
      for (const da of [-cfg.angleRad, cfg.angleRad]) {
        const chk = this.runRingOutShadowRollout(
          defender,
          Math.cos(ang + da) * spd,
          Math.sin(ang + da) * spd,
          attacker,
          cfg.angleScale
        );
        if (!chk.ko || chk.hitAtk || chk.bounces > 0) return false;
      }
      return true;
    }

    // 1バウンド反射KO（ステージ別の反射リスクに応じた専用厳格プロファイル）
    const cfg1 = profile.oneBounce;
    if (!cfg1 || !cfg1.enabled) return false;
    if (spd < cfg1.minStartSpd || base.koTimeMs > cfg1.maxKoTimeMs) return false;

    const safeSlow1 = this.runRingOutShadowRollout(defender, postVx, postVy, attacker, cfg1.slowScale);
    if (
      !safeSlow1.ko ||
      safeSlow1.hitAtk ||
      safeSlow1.bounces > 1 ||
      safeSlow1.exitSpd < cfg1.minExitSpd ||
      safeSlow1.koTimeMs > cfg1.maxKoTimeMs + 350
    ) {
      return false;
    }
    for (const da of [-cfg1.angleRad, cfg1.angleRad]) {
      const chk = this.runRingOutShadowRollout(
        defender,
        Math.cos(ang + da) * spd,
        Math.sin(ang + da) * spd,
        attacker,
        cfg1.angleScale
      );
      if (!chk.ko || chk.hitAtk || chk.bounces > 1 || chk.exitSpd < cfg1.minAngleExitSpd) return false;
    }
    return true;
  }

  checkFinalEdgeFinishZoom() {
    // v12.11: シンプル設計のため、飛翔中・リング際での事後フィニッシュズームは廃止（弾いた瞬間のみ発動！）
    return false;
  }

  /**
   * 実際のMatter.js物理ボディ（ポーズ輪郭・サイズ・反発係数・壁・柱・バンパー・相手位置）を
   * 実機と同一サブステップの軽量シャドウワールドでシミュレートし、完全一致する軌道ガイドを算出！
   * （スマホ60fps維持のため、量子化キャッシュ＋28ms間引き付き）
   */
  simulateShotTrajectory(actor, dx, dy, clampedDist, useSp, bypassThrottle = false) {
    const wallSig = this.walls.map((w) => w.hp).join('');
    const opp = actor === this.p1 ? this.p2 : this.p1;
    // ミニ柱・角ポール等の急曲面でもポーズの腕・足先が1〜2pxズレないよう高精細キャッシュ量子化！
    const cacheKey = [
      actor.label,
      Math.round(actor.position.x),
      Math.round(actor.position.y),
      Math.round(actor.angle * 32),
      Math.round(dx / 1.5),
      Math.round(dy / 1.5),
      Math.round(clampedDist / 1.5),
      Math.round(actor.damage || 0),
      useSp ? 1 : 0,
      this.turnMode,
      wallSig,
      opp ? `${Math.round(opp.position.x)},${Math.round(opp.position.y)}` : ''
    ].join('|');

    const nowMs = performance.now();
    if (this.trajectoryCache) {
      if (this.trajectoryCache.key === cacheKey) {
        return this.trajectoryCache.result;
      }
      if (!bypassThrottle && nowMs - (this.lastTrajCalcAt || 0) < 16 && this.trajectoryCache.actorLabel === actor.label) {
        return this.trajectoryCache.result;
      }
    }
    this.lastTrajCalcAt = nowMs;

    const { vel, angVel } = this.computeVelocityForShot(actor, dx, dy, clampedDist, useSp);
    const simEngine = Matter.Engine.create({ gravity: { x: 0, y: 0 } });
    const statics = [];

    const spProf = useSp ? getFighterSpProfile(actor.fighter) : null;
    const isSpeedSp = Boolean(useSp && spProf?.id === 'speed');

    // 必殺ショット中は設置物を接触干渉なしで突き抜ける。
    // ただし S-3（SPEED必殺）は最大2回まで外周クッション壁で鏡面反射するため壁をシミュレーションに含める！
    if (!useSp || isSpeedSp) {
      this.walls.forEach((w) => {
        if (w.hp <= 0) return;
        const wb = Matter.Bodies.rectangle(w.position.x, w.position.y, w.segLen || 230, w.segThick || 28, {
          isStatic: true,
          angle: w.angle,
          restitution: w.restitution,
          friction: w.friction,
          label: 'sim_wall'
        });
        wb.theta = w.theta;
        wb.simWallHp = w.hp;
        wb.realRef = w;
        statics.push(wb);
      });
    }
    if (!useSp) {
      this.cornerPosts.forEach((cp) => {
        const cb = Matter.Bodies.circle(cp.position.x, cp.position.y, 14, {
          isStatic: true,
          restitution: cp.restitution,
          friction: cp.friction,
          label: 'sim_post'
        });
        cb.realRef = cp;
        statics.push(cb);
      });
      this.bumpers.forEach((b) => {
        const bb = Matter.Bodies.circle(b.position.x, b.position.y, 31, {
          isStatic: true,
          restitution: b.restitution,
          label: 'sim_bumper'
        });
        bb.realRef = b;
        statics.push(bb);
      });
      this.miniPillars.forEach((p) => {
        const pb = Matter.Bodies.circle(p.position.x, p.position.y, 17, {
          isStatic: true,
          restitution: p.restitution,
          label: 'sim_pillar'
        });
        pb.realRef = p;
        statics.push(pb);
      });
    }

    const simMe = this.createBody(actor.position.x, actor.position.y, actor.fighter, 'sim_me', actor.scaleMult || 1.0, false, Boolean(actor.isFatRound));
    Matter.Body.setAngle(simMe, actor.angle);
    Matter.Body.setVelocity(simMe, vel);
    Matter.Body.setAngularVelocity(simMe, angVel);

    const bodiesToAdd = [...statics, simMe];
    if (this.turnMode === 'turn' && opp) {
      const simOpp = this.createBody(opp.position.x, opp.position.y, opp.fighter, 'sim_opp', opp.scaleMult || 1.0);
      Matter.Body.setAngle(simOpp, opp.angle);
      bodiesToAdd.push(simOpp);
    }
    Matter.Composite.add(simEngine.world, bodiesToAdd);

    let firstHit = false;
    let hitLabel = '';
    let isBankBounce = false;
    let bankHitsOpp = false;
    let bankCountOnOpp = 0;
    let simBankCount = 0;
    let lastSimBankStep = -99;
    let lastSimBankOther = null;
    let pendingSimBankBoost = null;
    let pendingSimSafeVel = null;
    let pendingSimRemovals = [];
    const highlightTargets = []; // 反射対象（壁・バンパー・ミニ柱・角ポール）のハイライト＆壁破壊予測
    const bankBouncePoints = [];
    const bankSegments = [];
    let speedBounceCount = 0;
    let speedHitOpp = false;
    let lastSimWallHitStep = -99;
    let lastSimWall = null;
    let currentStep = 0;
    let pendingSimSpeedVel = null;
    const speedSegments = [[{ x: simMe.position.x, y: simMe.position.y }]];
    const speedBouncePoints = [];
    let speedOppHitPoint = null;
    const actorDmg = actor.damage || 0;

    Matter.Events.on(simEngine, 'collisionStart', (ev) => {
      for (const pair of ev.pairs) {
        const a = pair.bodyA.parent || pair.bodyA;
        const b = pair.bodyB.parent || pair.bodyB;
        if (a.label !== 'sim_me' && b.label !== 'sim_me') continue;
        const other = a.label === 'sim_me' ? b : a;

        if (isSpeedSp) {
          if (other.label === 'sim_opp') {
            speedHitOpp = true;
            speedOppHitPoint = { x: simMe.position.x, y: simMe.position.y };
            break;
          }
          const minStepGap = other === lastSimWall ? 4 : 1;
          if (other.label === 'sim_wall' && currentStep - lastSimWallHitStep >= minStepGap) {
            if (speedBounceCount < 2) {
              lastSimWallHitStep = currentStep;
              lastSimWall = other;
              speedBounceCount++;
              const bp = { x: simMe.position.x, y: simMe.position.y, bounceNum: speedBounceCount };
              speedBouncePoints.push(bp);
              speedSegments[speedSegments.length - 1].push(bp);
              speedSegments.push([bp]);
              if (other.realRef) {
                highlightTargets.push({
                  kind: 'wall',
                  ref: other.realRef,
                  bounceIdx: speedBounceCount,
                  hitPoint: bp,
                  outcome: 'bounce_safe'
                });
              }
              // 実機と100%完全同一の鏡面反射＆超音速ブースト計算（ホーミング無し）！
              const nv = this.computeMirageBounceVel(simMe.velocity.x, simMe.velocity.y, other.theta, speedBounceCount);
              Matter.Body.setVelocity(simMe, nv);
              pendingSimSpeedVel = nv;
            } else {
              if (other.realRef) {
                highlightTargets.push({
                  kind: 'wall',
                  ref: other.realRef,
                  bounceIdx: 3,
                  hitPoint: { x: simMe.position.x, y: simMe.position.y },
                  outcome: 'wall_break'
                });
              }
              // 3回目の壁到達でガイドをスッキリ終了（2回反射まで明確に表示）
              speedHitOpp = true;
            }
            break;
          }
          continue;
        }

        // 通常ショット：実機と100%同一の glanceSpin・壁HP消費／破壊判定・軽めピンボール再加速を完全同期！
        if (!useSp) {
          if (other.label === 'sim_opp') {
            if (!firstHit) {
              firstHit = true;
              hitLabel = 'sim_opp';
            } else if (isBankBounce && !bankHitsOpp) {
              bankHitsOpp = true;
              bankCountOnOpp = Math.max(1, Math.min(2, simBankCount || bankBouncePoints.length || 1));
            }
            break;
          }
          if (other.label === 'sim_bumper' || other.label === 'sim_pillar') {
            const rx = other.position.x - simMe.position.x;
            const ry = other.position.y - simMe.position.y;
            const cross = rx * simMe.velocity.y - ry * simMe.velocity.x;
            const spinStat = (actor.fighter?.stats?.spin || 60) / 100;
            if (Math.abs(cross) > 40) {
              const glanceSpin = Math.sign(cross) * Math.min(0.32, (Math.abs(cross) / 2400) * (0.24 + spinStat * 0.28));
              Matter.Body.setAngularVelocity(simMe, Math.max(-0.62, Math.min(0.62, simMe.angularVelocity + glanceSpin)));
            }
          }
          const isBankSurface = other.label === 'sim_wall' || other.label === 'sim_bumper' || other.label === 'sim_pillar' || other.label === 'sim_post';
          if (isBankSurface && !bankHitsOpp) {
            const curS = Matter.Body.getSpeed(simMe);
            const minS = this.stageTheme === 'stone' ? 3.8 : 5.2;
            const stepGap = other === lastSimBankOther ? 8 : 3;
            const isNewBounce = currentStep - lastSimBankStep >= stepGap;

            // 壁の場合は実機 damageWall() と100%同一の威力判定で「割れる／ヒビ／無傷」を算出！
            let wallOutcome = 'bounce_gimmick';
            let wallBrokeNow = false;
            let wallWasHeavySave = false;
            if (other.label === 'sim_wall' && isNewBounce && (other.simWallHp ?? 2) > 0) {
              const prevHp = other.simWallHp ?? 2;
              const isLightNoDmg = this.chaosMode !== 'one_hit' && curS < 5.5 && actorDmg < 65;
              const heavyBreak = this.chaosMode === 'one_hit' || (actorDmg >= 90 && curS >= 14.0);
              const dmgDealt = isLightNoDmg ? 0 : (heavyBreak ? 2 : 1);
              const nextHp = Math.max(0, prevHp - dmgDealt);
              other.simWallHp = nextHp;
              if (nextHp <= 0) {
                wallOutcome = 'wall_break';
                wallBrokeNow = true;
                other.isSensor = true;
                pendingSimRemovals.push(other);
                if (heavyBreak && this.turnMode === 'turn') {
                  // 実機 damageWall() の isUntouchedSelfShooter セーフバウンドと一致させる！
                  wallWasHeavySave = true;
                  const outX = Math.cos(other.theta);
                  const outY = Math.sin(other.theta);
                  pendingSimSafeVel = { x: -outX * 4.2, y: -outY * 4.2 };
                }
              } else if (dmgDealt >= 1) {
                wallOutcome = 'wall_crack';
              } else {
                wallOutcome = 'bounce_safe';
              }
            }

            if (isNewBounce && highlightTargets.length < 2 && other.realRef) {
              const kindMap = { sim_wall: 'wall', sim_bumper: 'bumper', sim_pillar: 'pillar', sim_post: 'post' };
              const bp = { x: simMe.position.x, y: simMe.position.y, bounceIdx: highlightTargets.length + 1, outcome: wallOutcome };
              highlightTargets.push({
                kind: kindMap[other.label] || 'wall',
                ref: other.realRef,
                bounceIdx: highlightTargets.length + 1,
                hitPoint: bp,
                outcome: wallOutcome
              });
              bankBouncePoints.push(bp);
              if (bankSegments.length > 0) {
                bankSegments[bankSegments.length - 1].push(bp);
              }
              bankSegments.push([bp]);
            }

            if (simBankCount < 2 && curS >= minS && isNewBounce) {
              simBankCount++;
              lastSimBankStep = currentStep;
              lastSimBankOther = other;
              if (!wallWasHeavySave) {
                const srcKind = other.label === 'sim_wall'
                  ? (wallBrokeNow ? 'wall_cracked' : 'wall_intact')
                  : (other.label === 'sim_bumper' ? 'bumper' : (other.label === 'sim_pillar' ? 'mini_pillar' : 'corner_post'));
                const mult = this.getBankBoostMult(srcKind, simBankCount);
                if (mult > 1.001) {
                  pendingSimBankBoost = { mult, maxCap: 26.5 };
                }
              }
            } else if (isNewBounce) {
              lastSimBankStep = currentStep;
              lastSimBankOther = other;
            }
          }
        }

        if (firstHit) return;
        firstHit = true;
        hitLabel = other.label;
        isBankBounce = Boolean(
          !useSp &&
          (other.label === 'sim_wall' || other.label === 'sim_bumper' || other.label === 'sim_pillar' || other.label === 'sim_post')
        );
        break;
      }
    });

    const prePoints = [{ x: simMe.position.x, y: simMe.position.y }];
    const postPoints = [];
    let hitPoint = null;
    let preDist = 0;
    let postDist = 0;
    let wentRingOut = false;
    let ringOutPoint = null;
    let exitHoleWall = null;
    const maxPreDist = isSpeedSp ? 1150 : (360 + (clampedDist / MAX_PULL_DIST) * 260);
    const maxPostDist = isSpeedSp ? 1150 : 340;
    const totalSteps = isSpeedSp ? 120 : 66;
    const initVelSpd = Math.hypot(vel.x, vel.y);
    const baseSimSubDiv = Math.max(2, Math.min(10, Math.ceil(initVelSpd / 10)));

    for (let step = 0; step < totalSteps; step++) {
      currentStep = step;
      const prevX = simMe.position.x;
      const prevY = simMe.position.y;
      const curSimSpd = Matter.Body.getSpeed(simMe);
      const simSubDiv = Math.max(baseSimSubDiv, Math.min(10, Math.ceil(curSimSpd / 10)));
      const simSubDt = FIXED_DT / simSubDiv;
      for (let sub = 0; sub < simSubDiv; sub++) {
        Matter.Engine.update(simEngine, simSubDt);
        if (pendingSimRemovals.length > 0) {
          const rms = pendingSimRemovals.splice(0);
          rms.forEach((rm) => { try { Matter.Composite.remove(simEngine.world, rm); } catch (_) {} });
        }
        if (pendingSimSafeVel) {
          Matter.Body.setVelocity(simMe, pendingSimSafeVel);
          pendingSimSafeVel = null;
        }
        if (pendingSimSpeedVel) {
          Matter.Body.setVelocity(simMe, pendingSimSpeedVel);
          pendingSimSpeedVel = null;
        }
        if (pendingSimBankBoost) {
          const bSpd = Matter.Body.getSpeed(simMe);
          if (bSpd > 0.5) {
            const targetSpd = Math.max(bSpd, Math.min(pendingSimBankBoost.maxCap, bSpd * pendingSimBankBoost.mult));
            const sc = targetSpd / bSpd;
            Matter.Body.setVelocity(simMe, { x: simMe.velocity.x * sc, y: simMe.velocity.y * sc });
          }
          pendingSimBankBoost = null;
        }
      }

      // ネバネバもちもち床の上を通過する場合は実機と同じブレーキ減速を反映
      if (!useSp && this.mochiPads?.length) {
        const spd = Matter.Body.getSpeed(simMe);
        if (spd >= 0.5) {
          for (const pad of this.mochiPads) {
            if (Math.hypot(simMe.position.x - pad.x, simMe.position.y - pad.y) < pad.r + 22) {
              Matter.Body.setVelocity(simMe, { x: simMe.velocity.x * 0.80, y: simMe.velocity.y * 0.80 });
              break;
            }
          }
        }
      }

      const nx = simMe.position.x;
      const ny = simMe.position.y;
      const outDist = Math.hypot(nx - CENTER, ny - ARENA_Y);
      if (!wentRingOut && outDist > this.currentRingOutRadius - 10) {
        wentRingOut = true;
        const exitAng = Math.atan2(ny - ARENA_Y, nx - CENTER);
        ringOutPoint = {
          x: CENTER + Math.cos(exitAng) * WALL_RADIUS,
          y: ARENA_Y + Math.sin(exitAng) * WALL_RADIUS,
          angle: exitAng
        };
        // 通過した穴（最も角度の近い崩壊済み壁スロット）を特定！
        let bestHole = null;
        let bestAngDiff = Infinity;
        for (const w of this.walls) {
          if (w.hp > 0) continue;
          const diff = Math.abs(Math.atan2(Math.sin(exitAng - w.theta), Math.cos(exitAng - w.theta)));
          if (diff < bestAngDiff) {
            bestAngDiff = diff;
            bestHole = w;
          }
        }
        if (bestHole && bestAngDiff < 0.65) {
          exitHoleWall = bestHole;
        }
      }
      const segD = Math.hypot(nx - prevX, ny - prevY);

      if (isSpeedSp) {
        speedSegments[speedSegments.length - 1].push({ x: nx, y: ny });
        preDist += segD;
        if (speedHitOpp || outDist > this.currentRingOutRadius + 16 || preDist >= 3000 || segD < 0.25) {
          break;
        }
        continue;
      }

      if (!firstHit) {
        prePoints.push({ x: nx, y: ny });
        preDist += segD;
        if (wentRingOut || preDist >= maxPreDist || segD < 0.25) break;
      } else {
        if (!hitPoint) {
          hitPoint = { x: prevX, y: prevY };
          prePoints.push(hitPoint);
          postPoints.push(hitPoint);
        }
        postPoints.push({ x: nx, y: ny });
        if (bankSegments.length > 0) {
          bankSegments[bankSegments.length - 1].push({ x: nx, y: ny });
        }
        postDist += segD;
        const postCap = isBankBounce ? maxPostDist : 220;
        const postMaxPts = isBankBounce ? 36 : 24;
        if (bankHitsOpp || wentRingOut || postDist >= postCap || postPoints.length >= postMaxPts || segD < 0.25) break;
      }
    }

    // 必殺(POWER/WEIGHT/ROLL)で敵を素通りして壊れていない壁へ直撃する場合の壁破壊ハイライトも補完！
    if (useSp && !isSpeedSp && !wentRingOut && prePoints.length >= 2) {
      const lastP = prePoints[prePoints.length - 1];
      const dLast = Math.hypot(lastP.x - CENTER, lastP.y - ARENA_Y);
      if (dLast >= WALL_RADIUS - 42) {
        const angL = Math.atan2(lastP.y - ARENA_Y, lastP.x - CENTER);
        let nearW = null;
        let nearD = Infinity;
        for (const w of this.walls) {
          if (w.hp <= 0) continue;
          const diff = Math.abs(Math.atan2(Math.sin(angL - w.theta), Math.cos(angL - w.theta)));
          if (diff < nearD) { nearD = diff; nearW = w; }
        }
        if (nearW && nearD < 0.42) {
          highlightTargets.push({
            kind: 'wall',
            ref: nearW,
            bounceIdx: 1,
            hitPoint: { x: CENTER + Math.cos(angL) * WALL_RADIUS, y: ARENA_Y + Math.sin(angL) * WALL_RADIUS },
            outcome: 'wall_break'
          });
        }
      }
    }

    const result = {
      prePoints,
      hitPoint,
      postPoints,
      bounced: Boolean(hitPoint && postPoints.length >= 2),
      hitLabel,
      isBankBounce,
      bankHitsOpp,
      bankCountOnOpp,
      highlightTargets,
      bankBouncePoints,
      bankSegments,
      wentRingOut,
      ringOutPoint,
      exitHoleWall,
      endPos: { x: simMe.position.x, y: simMe.position.y },
      isSpeedSp,
      speedSegments: isSpeedSp ? speedSegments : null,
      speedBouncePoints: isSpeedSp ? speedBouncePoints : null,
      speedOppHitPoint: isSpeedSp ? speedOppHitPoint : null
    };
    if (!bypassThrottle) {
      this.trajectoryCache = { key: cacheKey, actorLabel: actor.label, result };
    }
    return result;
  }

  applyShotToActor(actor, shot) {
    const now = performance.now();
    this.shotMovedAt = now;
    this.finishZoomTriggeredThisTurn = false;
    if (this.turnMode === 'turn' && (actor.label === 'p1' || actor.label === 'p2')) {
      this.activeShotTurnShooter = actor.label;
    }
    const useSp = Boolean(shot.spUsed && this.getSpRemainingUses(actor) > 0 && (actor.spGauge || 0) >= 100);
    const profile = getFighterSpProfile(actor.fighter);
    actor.turboReady = false;
    actor.spArmed = false;
    actor.spActiveShot = useSp;
    actor.spType = useSp ? profile.id : null;
    actor.spMirageReflected = false;
    actor.spMirageBounceCount = 0;
    actor.spMirageTargetUntil = 0;
    actor._lastMirageAt = 0;
    actor._lastMirageWall = null;
    actor._pendingPostStepVel = null;
    this.setSpPassThrough(actor, useSp ? (profile.id === 'speed' ? 'gimmick_only' : 'all') : false);
    if (useSp) {
      actor.spUsedCount = (actor.spUsedCount || 0) + 1;
      actor.spGauge = 0;
      this.spawnBurst(actor.position.x, actor.position.y, profile.color, 22);
      this.shockRings.push({ x: actor.position.x, y: actor.position.y, maxR: 118, color: profile.subColor, born: performance.now(), dur: 320 });
      // W-3（WEIGHT最強：横綱ヨロイ張り手）次の相手ターン終了まで吹っ飛び25%＆ダメージ軽減アーマー付与！
      if (profile.id === 'weight') {
        actor.armorTurns = this.turnMode === 'simul' ? 2 : 1;
        this.addPopup('金剛アーマーON!!', actor.position.x, actor.position.y - 46, '#ffe047');
      }
    } else if (shot?.vel) {
      // 通常ショット発射瞬間の弾力スナップ＋足元衝撃輪＋後方ジェット＆スピード線（爽快な弾き手応え！）
      const launchSpd = Math.hypot(shot.vel.x || 0, shot.vel.y || 0);
      if (launchSpd >= 4.0) {
        const lNow = performance.now();
        const lAng = Math.atan2(shot.vel.y, shot.vel.x);
        const sideCol = actor === this.p1 ? '#00d2ff' : '#ff477e';
        const isBigPull = launchSpd >= 18;
        this.triggerJellySquash(actor, lAng + Math.PI * 0.5, 0.36 + Math.min(0.54, launchSpd * 0.022));
        this.shockRings.push({ x: actor.position.x, y: actor.position.y, maxR: isBigPull ? 76 : 54, color: sideCol, born: lNow, dur: 240 });
        this.speedBursts.push({
          x: actor.position.x - Math.cos(lAng) * 26,
          y: actor.position.y - Math.sin(lAng) * 26,
          angle: lAng,
          color: sideCol,
          subColor: '#ffe047',
          mini: !isBigPull,
          scale: isBigPull ? 0.92 : 0.72,
          born: lNow,
          dur: 230
        });
        if (isBigPull) {
          this.spawnBurst(actor.position.x - Math.cos(lAng) * 18, actor.position.y - Math.sin(lAng) * 18, sideCol, 8);
        }
      }
    }
    if (actor.bigTurns > 0) actor.bigTurns--;
    Matter.Body.setVelocity(actor, shot.vel);
    Matter.Body.setAngularVelocity(actor, shot.angVel);
  }

  startSpCutin(actor, actorLabel, shot) {
    const now = performance.now();
    const profile = getFighterSpProfile(actor.fighter);
    actor.spArmed = false;
    this.spCutin = {
      actor,
      actorLabel,
      profile,
      shot,
      startAt: now,
      dur: 550
    };
    playSE('confirm_big', 0.72);
    playComicFoley('sp_cutin', 0.95);
    this.shake = 10;
  }

  updateSpCutin(now) {
    if (!this.spCutin) return;
    const elapsed = now - this.spCutin.startAt;
    if (elapsed >= this.spCutin.dur) {
      const { actor, shot } = this.spCutin;
      this.spCutin = null;
      this.shotMovedAt = now;
      this.applyShotToActor(actor, shot);
      this.notifySpUI();
      playComicFoley('sp_launch', 0.95);
    }
  }

  startGiantSwing(attacker, defender, now) {
    // 回転半径(78px)を含めても外周壁(426px)に絶対干渉しないよう、中心から半径240pxの円内へ安全クランプ！
    const rawCx = (attacker.position.x + defender.position.x) * 0.5;
    const rawCy = (attacker.position.y + defender.position.y) * 0.5;
    const dxC = rawCx - CENTER;
    const dyC = rawCy - ARENA_Y;
    const distC = Math.hypot(dxC, dyC);
    const maxSwingCenterR = 240;
    const clampRatio = distC > maxSwingCenterR ? (maxSwingCenterR / distC) : 1;
    const cx = CENTER + dxC * clampRatio;
    const cy = ARENA_Y + dyC * clampRatio;
    const preHitDamage = defender.damage || 0;
    if (attacker.rouletteHold) { attacker.rouletteHold = null; attacker.lastRouletteAt = now; }
    if (defender.rouletteHold) { defender.rouletteHold = null; defender.lastRouletteAt = now; }

    // ターゲット方向選定：射程内（ROLL_MAX_HOLE_AIM_DIST=540px以内）の開いた穴 ＞ 射程内のヒビ壁 ＞ 一番近い壁
    // ※端から反対側の端（650px超）への過剰スナイプを防止しつつ、中距離〜中央からの穴狙い撃ちは確実に成立させる！
    const findBestWallAngle = (filterFn, preferCleanEntry = false, maxDist = Infinity) => {
      let bestScore = Infinity;
      let bestAng = null;
      for (const w of this.walls) {
        if (!filterFn(w)) continue;
        // 穴の中央より少し外側（+18px）を狙うことで、斜め位置からでも隣の壁角にカスらずド真ん中を抜ける！
        const aimR = WALL_RADIUS + (preferCleanEntry ? 18 : 0);
        const wx = CENTER + Math.cos(w.theta) * aimR;
        const wy = ARENA_Y + Math.sin(w.theta) * aimR;
        const vx = wx - cx;
        const vy = wy - cy;
        const d = Math.hypot(vx, vy);
        if (d > maxDist) continue;
        const nx = Math.cos(w.theta);
        const ny = Math.sin(w.theta);
        // 投擲ベクトルと穴の外向き法線の整合度（1.0=真正面、小さいほど浅い角度で隣壁に引っ掛かりやすい）
        const align = d > 1 ? (vx * nx + vy * ny) / d : 1;
        const score = preferCleanEntry
          ? d - align * 420 + (align < 0.55 ? 500 : 0)
          : d;
        if (score < bestScore) {
          bestScore = score;
          bestAng = Math.atan2(vy, vx);
        }
      }
      return bestAng;
    };
    let targetAngle = findBestWallAngle((w) => w.hp <= 0, true, ROLL_MAX_HOLE_AIM_DIST);
    let targetKind = 'hole';
    if (targetAngle === null) {
      targetAngle = findBestWallAngle((w) => w.hp === 1, true, ROLL_MAX_HOLE_AIM_DIST);
      targetKind = 'cracked';
    }
    if (targetAngle === null) {
      targetAngle = findBestWallAngle(() => true, false, Infinity) ?? Math.atan2(defender.position.y - ARENA_Y, defender.position.x - CENTER);
      targetKind = 'wall';
    }

    const baseAngle = Math.atan2(defender.position.y - cy, defender.position.x - cx);
    Matter.Body.setPosition(attacker, { x: cx, y: cy });
    Matter.Body.setVelocity(attacker, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(attacker, 0);
    Matter.Body.setVelocity(defender, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(defender, 0);

    this.activeSwing = {
      attacker,
      defender,
      cx,
      cy,
      baseAngle,
      curAng: baseAngle,
      targetAngle,
      targetKind,
      preHitDamage,
      orbitRadius: 78,
      startAt: now,
      lastAt: now,
      minDur: 1200, // 最低1.2秒しっかりグルグル回し、穴の位置が合わなければ合うまで追加回転！
      dur: 1200,
      lastSparkAt: 0
    };
    playSE('confirm_big', 0.96);
    this.shake = 12;
    this.addPopup('大回転スイング!!', cx, cy - 58, '#38bdf8');
    announceAction('sp_hit', '必殺スマッシュ炸裂ゥ！', { minGapMs: 350 });
  }

  updateGiantSwing(now) {
    const sw = this.activeSwing;
    if (!sw) return;
    const elapsed = now - sw.startAt;
    const dt = Math.max(0, Math.min(48, now - (sw.lastAt || now)));
    sw.lastAt = now;

    // 0〜1.2秒かけて滑らかに最高速へ加速し、1.2秒経過後も穴方向と合うまで同速で追加グルグル！
    const ramp = Math.max(0, Math.min(1, elapsed / sw.minDur));
    const angSpeed = 0.0085 + 0.0155 * Math.pow(ramp, 1.15); // rad/ms（終盤は1周約260msの迫力大回転！）
    const prevAng = sw.curAng;
    const nextAng = prevAng + angSpeed * dt;
    sw.curAng = nextAng;

    const TWO_PI = Math.PI * 2;
    const normAng = (a) => ((a % TWO_PI) + TWO_PI) % TWO_PI;

    let shouldRelease = false;
    if (elapsed >= sw.minDur) {
      const targetNorm = normAng(sw.targetAngle);
      const prevNorm = normAng(prevAng);
      const stepDelta = nextAng - prevAng;
      const distToTarget = normAng(targetNorm - prevNorm);
      // 現在の回転ステップでターゲット穴方向をピッタリ通過した瞬間（または安全上限1.85秒）に豪快リリース！
      if (distToTarget <= stepDelta + 0.06 || elapsed >= sw.minDur + 650) {
        sw.curAng = sw.targetAngle;
        shouldRelease = true;
      }
    }

    const curAng = sw.curAng;
    Matter.Body.setPosition(sw.attacker, { x: sw.cx, y: sw.cy });
    Matter.Body.setAngle(sw.attacker, curAng);
    Matter.Body.setPosition(sw.defender, {
      x: sw.cx + Math.cos(curAng) * sw.orbitRadius,
      y: sw.cy + Math.sin(curAng) * sw.orbitRadius
    });
    Matter.Body.setAngle(sw.defender, curAng * 2.2);
    sw.defender.hurtUntil = now + 900;

    if (now - sw.lastSparkAt >= 55) {
      sw.lastSparkAt = now;
      this.particles.push({
        x: sw.defender.position.x,
        y: sw.defender.position.y,
        vx: -Math.sin(curAng) * 4.5,
        vy: Math.cos(curAng) * 4.5,
        color: Math.random() > 0.5 ? '#38bdf8' : '#ffe047',
        born: now
      });
    }

    if (shouldRelease) {
      this.releaseGiantSwing(now);
    }
  }

  releaseGiantSwing(now) {
    const sw = this.activeSwing;
    this.activeSwing = null;
    if (!sw) return;
    this.shotMovedAt = now;
    const { attacker, defender, targetAngle, targetKind, preHitDamage, cx, cy } = sw;

    const hasArmor = (defender.armorTurns || 0) > 0;
    const armorMult = hasArmor ? 0.35 : 1.0;
    const dmgGain = Math.max(1, Math.round(28 * armorMult));
    defender.damage = Math.min(300, defender.damage + dmgGain);
    defender.dmgPopAt = now;
    defender.hurtUntil = now + 1200;
    this.addSpGauge(defender, Math.max(2, Math.round(dmgGain * 0.54)));
    if (hasArmor) {
      defender.armorHitRippleAt = now;
      this.addPopup('ヨロイ35%軽減!!', defender.position.x, defender.position.y - 38, '#ffe047');
    }

    // ゴツゴツ石床など摩擦が強いステージでも射程内の開いた穴へしっかり放り込みつつ、端から端への過剰飛距離を抑えた適正バランス！
    const dragComp = Math.sqrt(Math.max(1.0, this.getStageDragMult()));
    const rawThrowSpd = Math.max(
      targetKind === 'hole' ? 24.5 * dragComp : 23.0 * dragComp,
      (22.5 + (defender.damage / 100) * 13.5) * dragComp
    );
    const throwSpd = Math.min(hasArmor ? 8.8 : 37.5, rawThrowSpd * (hasArmor ? 0.26 : 1.0));
    const throwVx = Math.cos(targetAngle) * throwSpd;
    const throwVy = Math.sin(targetAngle) * throwSpd;
    Matter.Body.setPosition(defender, {
      x: cx + Math.cos(targetAngle) * 74,
      y: cy + Math.sin(targetAngle) * 74
    });
    Matter.Body.setVelocity(defender, { x: throwVx, y: throwVy });
    defender._pendingPostStepVel = { x: throwVx, y: throwVy };
    const throwAngVel = 0.72 * armorMult;
    Matter.Body.setAngularVelocity(defender, throwAngVel);
    if (hasArmor) {
      defender._pendingPostStepAngVel = throwAngVel;
    }

    // 黄金バランス付与（50%以上or穴・ヒビ壁なら場外KO、序盤無傷壁は壁破壊＋崖際セーフ）
    // 進路上のバンパー・柱・角ポール・もち床・ルーレット・ハリセンに弾かれて穴を外すミスを防ぐため、
    // 投げ飛ばされた相手は設置物を粉砕貫通する！（※WEIGHT金剛アーマー中は除く）
    if (!hasArmor) {
      defender.spVictim = {
        until: now + 2600,
        canPierceIntactWall: preHitDamage >= 50 || targetKind === 'hole',
        spType: 'spin'
      };
      this.setSpPassThrough(defender, 'gimmick_only');
    }

    // 軸の攻撃者はその場ストップ＆必殺終了
    Matter.Body.setVelocity(attacker, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(attacker, 0);
    attacker._spStopAtImpact = false;
    attacker.spActiveShot = false;
    attacker.spType = null;
    this.setSpPassThrough(attacker, false);

    const isSwingLethalKO =
      !this.finishZoomTriggeredThisTurn &&
      this.predictDefenderRingOut(defender, throwVx, throwVy, attacker) &&
      (!this.finishZoom || now - this.finishZoom.startAt > 1800);

    playSE('hit_heavy', isSwingLethalKO ? 0.42 : 1.0);
    if (isSwingLethalKO) {
      // ジャイアントスイング撃墜確定時も共通の triggerFinishZoomFX を経由（1ショット1回制限＋フリーズ時クールダウン補正を完全統一！）
      this.triggerFinishZoomFX(defender.position.x, defender.position.y, targetAngle, now, '#a855f7', true);
    } else {
      this.hitStopUntil = now + 115;
    }
    this.shake = 24;
    this.spawnHitFlash(defender.position.x, defender.position.y, 240, '#38bdf8');
    this.shockRings.push({ x: cx, y: cy, maxR: 165, color: '#a855f7', born: now, dur: 420 });
    this.shockRings.push({ x: cx, y: cy, maxR: 115, color: '#38bdf8', born: now + 50, dur: 360 });
    this.addPopup('GIANT SWING!!', defender.position.x, defender.position.y - 34, '#38bdf8');
    battleShaderFX.triggerShockwave({
      normX: cx / STAGE_SIZE,
      normY: cy / STAGE_SIZE,
      strength: 1.25,
      chroma: 1.35,
      rainbow: 1.0,
      durationMs: 480
    });
  }

  fireFighter(actor, dx, dy, clampedDist) {
    const actorLabel = actor === this.p1 ? 'p1' : 'p2';
    // 二重発射＆不正ターン発射を構造的に完全遮断！（CPU2連続ターン永久再発防止）
    if (this.turnMode === 'turn') {
      const allowed =
        (actorLabel === 'p1' && this.turn === 'p1') ||
        (actorLabel === 'p2' && (this.turn === 'p2' || this.turn === 'cpu_thinking'));
      if (!allowed) return;
    }
    if (this.cpuTurnTimer) {
      this.timers.clearTimeout(this.cpuTurnTimer);
      this.cpuTurnTimer = null;
    }
    this.turnSeqId = (this.turnSeqId || 0) + 1;

    const useSp = Boolean(actor.spArmed && this.getSpRemainingUses(actor) > 0 && (actor.spGauge || 0) >= 100);
    const { vel, angVel } = this.computeVelocityForShot(actor, dx, dy, clampedDist, useSp);

    // 同時発射モードの場合はまずロックインし、両者揃ったら一斉発射！
    if (this.turnMode === 'simul') {
      const lockedShot = { vel, angVel, spUsed: useSp };
      this.pendingShots[actorLabel] = lockedShot;
      playSE('confirm_big', 0.78);

      if (this.isOnline && actorLabel === this.myLabel) {
        this.net.send({ kind: 'simul_lock', actor: actorLabel, shot: lockedShot });
      }

      if (this.isLocal2P && this.simulLocalStep === 'p1') {
        this.simulLocalStep = 'p2';
        this.notifySpUI();
        this.updateTurnBanner();
        return;
      }

      if (this.pendingShots.p1 && this.pendingShots.p2) {
        this.launchSimultaneousVolley();
      } else {
        this.callbacks.onTurn?.('発射ロック完了！相手のロックを待機中...');
      }
      return;
    }

    // 通常（交互ターン制）発射
    this.comboHits = 0;
    this.turnBankBounces = 0;
    this.turnLastBankAt = -9999;
    this.turnLastBankTarget = null;
    this.finishZoomTriggeredThisTurn = false;
    this._selfWallSaveUsed = false;
    this.activeShotTurnShooter = actorLabel;
    this.fighterTouchedDuringTurn = false;
    this.shotMovedAt = performance.now();
    this.lastShooter = actorLabel;
    this.shotTimer = null;

    if (useSp) {
      this.startSpCutin(actor, actorLabel, { vel, angVel, spUsed: true });
    } else {
      this.applyShotToActor(actor, { vel, angVel, spUsed: false });
    }
    this.commandLog.record('SHOOT', actorLabel, {
      vx: Number(vel.x.toFixed(2)),
      vy: Number(vel.y.toFixed(2)),
      spUsed: useSp
    });
    this.phaseMachine.transition(MATCH_PHASES.PHYSICS_RESOLVE, { actor: actorLabel, spUsed: useSp });
    if (!useSp) playSE('pop', 0.88);
    announceAction(
      useSp ? 'sp_fire' : 'shot',
      useSp ? '必殺スマッシュ発射ァ！' : '発射ァ！',
      { minGapMs: 300 }
    );

    if (this.isOnline) {
      this.net.send({
        kind: 'shot',
        actor: actorLabel,
        pos: { x: actor.position.x, y: actor.position.y },
        vel,
        angVel,
        spUsed: useSp
      });
    }
    if (this.chaosMode === 'boss_raid' && actorLabel === 'p2' && this.raidAllies.length > 0) {
      this.raidAllies.forEach((ally, idx) => {
        const ax = this.p1.position.x - ally.position.x;
        const ay = this.p1.position.y - ally.position.y;
        const aAng = Math.atan2(ay, ax) + (idx === 0 ? -0.14 : 0.14);
        const aSpd = 17.5;
        Matter.Body.setVelocity(ally, { x: Math.cos(aAng) * aSpd, y: Math.sin(aAng) * aSpd });
        Matter.Body.setAngularVelocity(ally, (idx % 2 === 0 ? 1 : -1) * 0.35);
      });
    }
    this.turn = actorLabel === 'p1' ? 'wait_p2' : 'wait_p1';
    this.notifySpUI();
    this.callbacks.onTurn?.('バンパーと壁を使って吹き飛ばせ！');
  }

  launchSimultaneousVolley() {
    if (this.turn !== 'simul_aim') return;
    if (this.cpuSimulTimer) {
      this.timers.clearTimeout(this.cpuSimulTimer);
      this.cpuSimulTimer = null;
    }

    // 未ロック側がいた場合（時間切れ時）は相手方向への標準ショットを自動生成
    for (const label of ['p1', 'p2']) {
      if (!this.pendingShots[label]) {
        const me = label === 'p1' ? this.p1 : this.p2;
        const opp = label === 'p1' ? this.p2 : this.p1;
        const dx = opp.position.x - me.position.x;
        const dy = opp.position.y - me.position.y;
        const useSp = Boolean(me.spArmed && this.getSpRemainingUses(me) > 0 && (me.spGauge || 0) >= 100);
        this.pendingShots[label] = {
          ...this.computeVelocityForShot(me, dx, dy, MAX_PULL_DIST * 0.75, useSp),
          spUsed: useSp
        };
      }
    }

    this.comboHits = 0;
    this.turnBankBounces = 0;
    this.turnLastBankAt = -9999;
    this.turnLastBankTarget = null;
    this.finishZoomTriggeredThisTurn = false;
    this.activeShotTurnShooter = null;
    this.fighterTouchedDuringTurn = true;
    this.shotMovedAt = performance.now();
    this.shotTimer = null;
    this.lastShooter = this.myLabel;

    const anySp = Boolean(this.pendingShots.p1?.spUsed || this.pendingShots.p2?.spUsed);
    this.applyShotToActor(this.p1, this.pendingShots.p1);
    this.applyShotToActor(this.p2, this.pendingShots.p2);
    if (this.chaosMode === 'boss_raid' && this.raidAllies.length > 0) {
      this.raidAllies.forEach((ally, idx) => {
        const aAng = Math.atan2(this.p1.position.y - ally.position.y, this.p1.position.x - ally.position.x) + (idx === 0 ? -0.15 : 0.15);
        Matter.Body.setVelocity(ally, { x: Math.cos(aAng) * 16.5, y: Math.sin(aAng) * 16.5 });
      });
    }
    this.pendingShots = { p1: null, p2: null };
    this.simulLocalStep = 'p1';

    playSE(anySp ? 'confirm_big' : 'pop', 0.94);
    announceAction('shot', '発射ァ！', { minGapMs: 280 });
    this.turn = 'wait_simul';
    this.notifySpUI();
    this.callbacks.onTurn?.('正面激突！！どっちが吹き飛ぶ！？');
  }

  /**
   * 画面全体フル活用レイアウト算出（PC横長／スマホ縦長それぞれの解像度に合わせ、
   * プレイヤーカード・ROUND・丸型土俵を最大限大きく＆完全非干渉で配置し、入力座標とも完全一致！）
   */
  computeViewLayout() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(280, Math.round(rect.width || 1000));
    const cssH = Math.max(280, Math.round(rect.height || 1000));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const isPortrait = cssH >= cssW * 1.05;
    let roundRect, p1Card, p2Card, arenaCx, arenaCy, arenaDiameter, subPillY;

    // 右上フローティング「設定」ボタン（＆GPバッジ）の実測幅・下端を取得し、PC/スマホ問わず絶対非干渉を数学的に保証！
    let toolsReserveRight = 0;
    let toolsBottomY = 0;
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
      const toolsEl = document.querySelector('.battle-floating-tools');
      if (toolsEl) {
        const tr = toolsEl.getBoundingClientRect();
        if (tr.width > 12 && tr.height > 12) {
          const vpW = window.innerWidth || cssW;
          const rightGap = Math.max(8, vpW - tr.right);
          toolsReserveRight = Math.ceil(tr.width + rightGap + 14);
          toolsBottomY = Math.ceil(tr.bottom);
        }
      }
    }

    if (isPortrait) {
      // スマホ縦画面：上段中央に3D光沢ROUNDエンブレム（右上設定ボタンと完全非干渉）、その下にフル幅1P/2Pカード＆中央丸型土俵！
      const roundY = 4;
      const rightSafe = Math.max(96, toolsReserveRight);
      const maxRoundW = Math.max(138, cssW - rightSafe * 2);
      const roundW = Math.min(226, maxRoundW, cssH * 0.125 * 2.28);
      const roundH = roundW / 2.28;
      roundRect = { x: (cssW - roundW) / 2, y: roundY, w: roundW, h: roundH };

      const cardGap = 6;
      const sidePad = 5;
      const cardW = Math.min((cssW - sidePad * 2 - cardGap) / 2, 244);
      const cardH = Math.min(cardW / 2.52, cssH * 0.118);
      const cardY = Math.max(roundY + roundH + 6, toolsBottomY > 0 ? (toolsBottomY + 6) : 0);
      p1Card = { x: cssW / 2 - cardGap / 2 - cardW, y: cardY, w: cardW, h: cardH };
      p2Card = { x: cssW / 2 + cardGap / 2, y: cardY, w: cardW, h: cardH };

      const arenaMinTop = cardY + cardH + 10;
      const arenaAvailH = Math.max(200, cssH - arenaMinTop - 4);
      arenaDiameter = Math.min(cssW - 4, arenaAvailH);
      arenaCx = cssW / 2;
      // 縦に余裕のある縦長スマホでは土俵を上下均等バランスで中央配置し、下部の無駄余白を解消！
      const extraV = Math.max(0, arenaAvailH - arenaDiameter);
      arenaCy = arenaMinTop + extraV * 0.54 + arenaDiameter / 2;
      subPillY = cardY + cardH + Math.min(18, Math.max(6, (arenaCy - arenaDiameter / 2 - (cardY + cardH)) * 0.45));
    } else {
      // PC・横画面：中央に3D光沢ROUNDエンブレム＋最大サイズの丸型土俵、左右に1P/2Pカード（右上設定ボタンと全解像度で完全非干渉！）
      const roundY = 4;
      const roundH = Math.min(84, Math.max(54, cssH * 0.122));
      const roundW = roundH * 2.28;
      roundRect = { x: (cssW - roundW) / 2, y: roundY, w: roundW, h: roundH };

      const arenaMinTop = roundY + roundH + 6;
      const arenaAvailH = Math.max(240, cssH - arenaMinTop - 4);
      arenaDiameter = Math.min(cssW - 12, arenaAvailH);
      const arenaR = arenaDiameter / 2;
      arenaCx = cssW / 2;
      arenaCy = arenaMinTop + arenaAvailH / 2;

      const cardY = 10;
      const settingsReserve = (cssW >= 640) ? Math.max(116, toolsReserveRight) : 8;
      let cardH = Math.min(118, Math.max(66, cssH * 0.172));
      const cardBot = cardY + cardH;
      const dy = Math.max(0, arenaCy - cardBot);
      const ringHalfX = dy < arenaR ? Math.sqrt(Math.max(0, arenaR * arenaR - dy * dy)) : 0;
      const innerClearX = Math.max(ringHalfX + 18, roundW / 2 + 14);
      const availWingW = (cssW / 2 - settingsReserve) - innerClearX;

      if (availWingW >= 200) {
        const cardW = Math.min(372, availWingW);
        cardH = Math.min(cardH, cardW / 3.02);
        p1Card = { x: arenaCx - innerClearX - cardW, y: cardY, w: cardW, h: cardH };
        p2Card = { x: arenaCx + innerClearX, y: cardY, w: cardW, h: cardH };
      } else {
        // 1280x860などの中幅PC横画面：ROUND左右に対称配置しつつ、右端は settingsReserve 手前で確実に止めて設定ボタンと0px干渉！
        const outerSafe = settingsReserve;
        const maxSideW = Math.max(120, Math.min(roundRect.x - 14 - outerSafe, cssW - outerSafe - (roundRect.x + roundRect.w + 14)));
        const cardW = Math.min(maxSideW, 304);
        cardH = Math.min(cardW / 3.02, Math.max(54, arenaMinTop - 4));
        const topCardY = Math.max(4, roundY + (roundH - cardH) * 0.5);
        p1Card = { x: roundRect.x - 14 - cardW, y: topCardY, w: cardW, h: cardH };
        p2Card = { x: roundRect.x + roundRect.w + 14, y: topCardY, w: cardW, h: cardH };
      }
      subPillY = roundY + roundH + 14;
    }

    const viewScale = arenaDiameter / 912;
    const viewOx = arenaCx - CENTER * viewScale;
    const viewOy = arenaCy - ARENA_Y * viewScale;

    // 実況吹き出しがROUNDやプレイヤーカードと絶対に被らないよう土俵上端位置をCSS変数へ同期！
    const stageBox = this.canvas.parentElement;
    if (stageBox) {
      const desiredTop = Math.round(Math.max(roundRect.y + roundRect.h + 6, arenaCy - arenaDiameter / 2 + 8));
      if (this._lastCommentaryTop !== desiredTop) {
        this._lastCommentaryTop = desiredTop;
        stageBox.style.setProperty('--ohajiki-commentary-top', `${desiredTop}px`);
      }
    }

    const layout = {
      cssW,
      cssH,
      dpr,
      isPortrait,
      roundRect,
      p1Card,
      p2Card,
      arenaCx,
      arenaCy,
      arenaR: arenaDiameter / 2,
      arenaDiameter,
      subPillY,
      viewScale,
      viewOx,
      viewOy
    };
    this.lastViewLayout = layout;
    return layout;
  }

  /**
   * モンスト式「画面のどこを触っても引っ張れる」入力 ＋ 中心戻しキャンセル判定
   */
  bindInput() {
    const getPt = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      const cx = touch ? touch.clientX : e.clientX;
      const cy = touch ? touch.clientY : e.clientY;
      const layout = this.lastViewLayout || this.computeViewLayout();
      return {
        x: (cx - rect.left - layout.viewOx) / Math.max(0.001, layout.viewScale),
        y: (cy - rect.top - layout.viewOy) / Math.max(0.001, layout.viewScale)
      };
    };

    this.onDown = (e) => {
      const nowDown = performance.now();
      if (e.type === 'touchstart') {
        this.lastTouchAt = nowDown;
      } else if (e.type === 'mousedown') {
        if (e.button !== undefined && e.button !== 0) return;
        if (nowDown - (this.lastTouchAt || 0) < 420) return;
      }
      if (this.paused || this.readyLocked || this.finished || this.koSequence || this.coinToss || nowDown < this.quickWavePauseUntil) return;
      if (this.turnMode === 'turn' && !this.isSettled()) return;
      const actor = this.controllableBody();
      if (!actor) return;
      const actorLabel = actor === this.p1 ? 'p1' : 'p2';
      if (this.turnMode === 'simul' && !this.isLocal2P && this.pendingShots[actorLabel]) return;

      const pt = getPt(e);
      if (e.cancelable) e.preventDefault();
      this.dragging = true;
      this.activeDragBody = actor;
      this.dragAnchor = { x: pt.x, y: pt.y };
      this.dragPos = { x: pt.x, y: pt.y };
      this.dragPeakDist = 0;
      this.dragHitMax = false;
    };

    this.onMove = (e) => {
      if (!this.dragging || !this.activeDragBody) return;
      if (e.cancelable) e.preventDefault();
      this.dragPos = getPt(e);
      const d = Math.hypot(this.dragAnchor.x - this.dragPos.x, this.dragAnchor.y - this.dragPos.y);
      if (d > this.dragPeakDist) this.dragPeakDist = d;
      const pullRatio = Math.max(0, Math.min(1, (d - CANCEL_PULL_DIST) / Math.max(1, DRAG_MAX_DIST - CANCEL_PULL_DIST)));
      if (pullRatio >= 0.96 && !this.dragHitMax) {
        this.dragHitMax = true;
        playSE('cursor', 0.34);
        Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
        const mNow = performance.now();
        this.shockRings.push({ x: this.activeDragBody.position.x, y: this.activeDragBody.position.y, maxR: 54, color: '#ffe047', born: mNow, dur: 210 });
        this.spawnBurst(this.activeDragBody.position.x, this.activeDragBody.position.y, '#ffe047', 6);
      } else if (pullRatio < 0.86) {
        this.dragHitMax = false;
      }
    };

    this.onUp = () => {
      if (!this.dragging || !this.activeDragBody) return;
      this.dragging = false;
      const actor = this.activeDragBody;
      this.activeDragBody = null;

      const dx = this.dragAnchor.x - this.dragPos.x;
      const dy = this.dragAnchor.y - this.dragPos.y;
      const rawDist = Math.hypot(dx, dy);

      if (rawDist < CANCEL_PULL_DIST) {
        if (this.dragPeakDist >= MIN_PULL_DIST) {
          playSE('cancel', 0.65);
        }
        return;
      }

      const shotPull = this.mapDragDistToShotPull(rawDist);
      if (shotPull > 0) {
        this.fireFighter(actor, dx, dy, shotPull);
      }
    };

    this.canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('mouseup', this.onUp);
    this.canvas.addEventListener('touchstart', this.onDown, { passive: false });
    window.addEventListener('touchmove', this.onMove, { passive: false });
    window.addEventListener('touchend', this.onUp);
    window.addEventListener('touchcancel', this.onUp);
  }

  applyQuickBrakingIfSlow(now) {
    if (!this.shotMovedAt || now - this.shotMovedAt < 260) return;
    // 氷床・バンパー連打等で7.5秒以上動き続けた場合は緩やかに減衰させ、ターン永久停止・膠着を完全防止！
    const longShotDamp =
      !this.activeSwing && !this.p1?.rouletteHold && !this.p2?.rouletteHold && (now - this.shotMovedAt > 7500);
    [this.p1, this.p2, ...this.clones, ...this.raidAllies].forEach((b) => {
      if (!b || b.rouletteHold) return;
      const spd = Matter.Body.getSpeed(b);
      if (longShotDamp && spd >= 0.72) {
        Matter.Body.setVelocity(b, { x: b.velocity.x * 0.88, y: b.velocity.y * 0.88 });
        Matter.Body.setAngularVelocity(b, b.angularVelocity * 0.88);
      } else if (spd > 0 && spd < 0.72) {
        Matter.Body.setVelocity(b, { x: b.velocity.x * 0.82, y: b.velocity.y * 0.82 });
        Matter.Body.setAngularVelocity(b, b.angularVelocity * 0.82);
        if (spd < 0.18) {
          Matter.Body.setVelocity(b, { x: 0, y: 0 });
          Matter.Body.setAngularVelocity(b, 0);
        }
      }
    });
  }

  isSettled() {
    if (this.spCutin || this.activeSwing) return false;
    if (this.p1?.rouletteHold || this.p2?.rouletteHold) return false;
    const clonesStopped = this.clones.every((c) => Matter.Body.getSpeed(c) < 0.30);
    const alliesStopped = this.raidAllies.every((a) => Matter.Body.getSpeed(a) < 0.30);
    return Matter.Body.getSpeed(this.p1) < 0.20 && Matter.Body.getSpeed(this.p2) < 0.20 && clonesStopped && alliesStopped && performance.now() >= this.quickWavePauseUntil;
  }

  getPlayerDisplayTag(label) {
    return label === 'p1' ? this.p1Name : this.p2Name;
  }

  resetTurnShotTimer() {
    this.hurryWarned = false;
    if (this.turnMode === 'simul' && this.turn === 'simul_aim') {
      // 同端末2Pは1画面で順番ロックするためカウントダウンなし、シングル＆オンラインは6秒カウント
      this.shotTimer = this.isLocal2P ? null : SIMUL_AIM_SEC;
      if (!this.isOnline && !this.isLocal2P) {
        this.scheduleCpuSimulLock();
      }
      return;
    }
    if (this.isOnline && (this.turn === 'p1' || this.turn === 'p2')) {
      this.shotTimer = ONLINE_TURN_SEC;
    } else {
      this.shotTimer = null;
    }
  }

  scheduleCpuSimulLock() {
    if (this.cpuSimulTimer) this.timers.clearTimeout(this.cpuSimulTimer);
    if (this.cpuTurnTimer) this.timers.clearTimeout(this.cpuTurnTimer);
    this.cpuSimulTimer = this.timers.setTimeout(() => {
      if (this.finished || !this.running || this.koSequence || this.turn !== 'simul_aim') return;
      if (this.getSpRemainingUses(this.p2) > 0 && (this.p2.spGauge || 0) >= 100) this.p2.spArmed = true;
      const aim = this.computeCpuAimVector();
      const useSp = Boolean(this.p2.spArmed && this.getSpRemainingUses(this.p2) > 0 && (this.p2.spGauge || 0) >= 100);
      this.pendingShots.p2 = {
        ...this.computeVelocityForShot(this.p2, aim.dx, aim.dy, aim.pullDist, useSp),
        spUsed: useSp
      };
      if (this.pendingShots.p1 && this.pendingShots.p2) {
        this.launchSimultaneousVolley();
      }
    }, 650 + Math.random() * 550);
  }

  updateShotTimer(dtSec) {
    if (this.shotTimer === null || this.readyLocked || this.finished || this.koSequence) return;
    if (performance.now() < (this.turnInputUnlockAt || 0)) return;
    this.shotTimer = Math.max(0, this.shotTimer - dtSec);

    if (!this.hurryWarned && this.shotTimer <= 3.0 && this.shotTimer > 0) {
      const myTurnActive =
        this.turnMode === 'simul'
          ? !this.pendingShots[this.myLabel]
          : this.turn === this.myLabel;
      if (myTurnActive) {
        this.hurryWarned = true;
        playSE('cursor', 0.8);
        announceAction('hurry_up', '急げ！\n残り3秒だァ！', { minGapMs: 800 });
      }
    }

    if (this.shotTimer <= 0) {
      this.shotTimer = null;
      this.dragging = false;
      this.activeDragBody = null;

      if (this.turnMode === 'simul' && this.turn === 'simul_aim') {
        if (!this.isOnline || this.myLabel === 'p1') {
          if (this.isOnline && !this.pendingShots[this.myLabel]) {
            const me = this.myLabel === 'p1' ? this.p1 : this.p2;
            const opp = this.myLabel === 'p1' ? this.p2 : this.p1;
            const shot = {
              ...this.computeVelocityForShot(me, opp.position.x - me.position.x, opp.position.y - me.position.y, MAX_PULL_DIST * 0.72, false),
              spUsed: false
            };
            this.pendingShots[this.myLabel] = shot;
            this.net.send({ kind: 'simul_lock', actor: this.myLabel, shot });
          }
          this.launchSimultaneousVolley();
        } else if (!this.pendingShots[this.myLabel]) {
          const me = this.p2;
          const opp = this.p1;
          const shot = {
            ...this.computeVelocityForShot(me, opp.position.x - me.position.x, opp.position.y - me.position.y, MAX_PULL_DIST * 0.72, false),
            spUsed: false
          };
          this.pendingShots.p2 = shot;
          this.net.send({ kind: 'simul_lock', actor: 'p2', shot });
          if (this.pendingShots.p1) this.launchSimultaneousVolley();
        }
      } else if (this.isOnline && this.turn === this.myLabel) {
        // オンライン通信で放置された場合のみ自動ショットで進行保護
        const me = this.myLabel === 'p1' ? this.p1 : this.p2;
        const opp = this.myLabel === 'p1' ? this.p2 : this.p1;
        this.fireFighter(me, opp.position.x - me.position.x, opp.position.y - me.position.y, MAX_PULL_DIST * 0.7);
      }
    }
  }

  updateTurnBanner() {
    if (this.turnMode === 'simul') {
      if (this.isLocal2P) {
        const who = this.simulLocalStep === 'p1' ? this.p1Name : this.p2Name;
        this.callbacks.onTurn?.(`ROUND ${this.currentRound}【同時発射】${who} が引っ張って狙いをロック！`);
      } else {
        this.callbacks.onTurn?.(`ROUND ${this.currentRound}【せーので同時発射！】画面のどこでも引いてロックしよう！`);
      }
      return;
    }
    if (this.isLocal2P) {
      this.callbacks.onTurn?.(
        this.turn === 'p1'
          ? `ROUND ${this.currentRound}：${this.p1Name} のターン！画面どこでも引っ張って弾こう！`
          : `ROUND ${this.currentRound}：${this.p2Name} のターン！画面どこでも引っ張って弾こう！`
      );
      return;
    }
    if (this.turn === this.myLabel) {
      this.callbacks.onTurn?.(`ROUND ${this.currentRound}：${this.getPlayerDisplayTag(this.myLabel)} のターン！画面どこでも引いて発射しよう！`);
    } else {
      this.callbacks.onTurn?.(`${this.p2Name} がコースを狙っている...`);
    }
  }

  triggerTurnCutin(turnLabel) {
    if (this.finished || !this.running || this.koSequence) return;
    if (this.turnMode !== 'turn') return;
    if (turnLabel !== 'p1' && turnLabel !== 'p2') return;
    const now = performance.now();
    this.turnCutin = {
      born: now,
      dur: 960,
      label: turnLabel,
      name: this.getPlayerDisplayTag(turnLabel)
    };
    playComicFoley('turn_switch', 0.76);
    // 「〇〇 のターン！」が完全に消滅してから操作解禁（演出非重複の徹底！）
    this.turnInputUnlockAt = now + 980;
    this.phaseMachine.transition(MATCH_PHASES.TURN_CUTIN, { turn: turnLabel });
  }

  unlockAfterGo() {
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;

    // 交互ターン対戦（100人斬り除く）では「レディーファイト」完全終了後に自動コイントスを開始！
    if (this.turnMode === 'turn' && this.chaosMode !== 'hundred_slash') {
      this.readyLocked = true;
      this.phaseMachine.transition(MATCH_PHASES.COIN_TOSS, { starter: this.initialStarter });
      this.coinToss = {
        winner: this.initialStarter,
        startAt: performance.now() + 40,
        flipDur: 1150,     // 1.15秒：3Dコイン回転
        holdDur: 1950,     // 1.95秒：着地＆「先攻：〇〇！」をしっかり見せる！
        postGapDur: 240,   // 0.24秒：コイントス完全消滅後のクリーンな間（ターン表示と絶対非重複）
        lastSfxStep: -1,
        landed: false
      };
      this.notifySpUI();
      return;
    }

    this.readyLocked = false;
    this.resetTurnShotTimer();
    this.notifySpUI();
    this.updateTurnBanner();
    this.triggerTurnCutin(this.turn);
  }

  /**
   * ターン遷移の一元ステートマシン（コイントス後・通常ターン交代・ラウンド切替すべてここを通す！）
   * 単調増加トークン(turnSeqId)とタイマー完全破棄により、CPUの2回連続ターンを構造的に100%根絶する！
   */
  enterTurn(nextTurn, { sendSync = false } = {}) {
    if (this.cpuTurnTimer) {
      this.timers.clearTimeout(this.cpuTurnTimer);
      this.cpuTurnTimer = null;
    }
    if (this.cpuSimulTimer) {
      this.timers.clearTimeout(this.cpuSimulTimer);
      this.cpuSimulTimer = null;
    }
    this.turnSeqId = (this.turnSeqId || 0) + 1;
    const mySeq = this.turnSeqId;

    this.turn = nextTurn;
    this.resetTurnShotTimer();
    this.notifySpUI();
    this.updateTurnBanner();
    this.triggerTurnCutin(nextTurn);

    if (sendSync && this.isOnline && this.lastShooter === this.myLabel) {
      this.net.send({ kind: 'sync_state', snap: this.exportSyncSnapshot(nextTurn) });
    }

    if (nextTurn === 'p2' && !this.isOnline && !this.isLocal2P) {
      this.turn = 'cpu_thinking';
      this.cpuTurnTimer = this.timers.setTimeout(() => {
        if (this.finished || !this.running || this.koSequence || this.coinToss) return;
        if (this.turnSeqId !== mySeq || this.turn !== 'cpu_thinking') return;
        this.computeSmartCpuShot(mySeq);
      }, 1260);
    }
  }

  updateCoinToss(now) {
    const ct = this.coinToss;
    if (!ct) return;
    const elapsed = now - ct.startAt;
    if (elapsed < 0) return;

    if (elapsed < ct.flipDur) {
      const flipP = elapsed / ct.flipDur;
      const stepIdx = Math.floor(flipP * 6);
      if (stepIdx > ct.lastSfxStep) {
        ct.lastSfxStep = stepIdx;
        playSE('pop', 0.55);
      }
      return;
    }

    if (!ct.landed) {
      ct.landed = true;
      playSE('confirm_big', 0.92);
      playJingle('cointoss_win', 0.52);
      const winCol = ct.winner === 'p1' ? '#00b4ff' : '#ff2d78';
      this.spawnBurst(CENTER, ARENA_Y - 12, '#ffe047', 22);
      this.spawnBurst(CENTER, ARENA_Y - 12, winCol, 14);
      this.shockRings.push({ x: CENTER, y: ARENA_Y - 12, maxR: 155, color: '#ffe047', born: now, dur: 440 });
    }

    // コイントス結果が完全にフェードアウトして postGapDur を終えてから、初めて「〇〇のターン！」へ遷移！
    if (elapsed >= ct.flipDur + ct.holdDur + (ct.postGapDur || 0)) {
      const starter = ct.winner;
      this.coinToss = null;
      this.readyLocked = false;
      this.enterTurn(starter);
    }
  }

  drawCoinTossOverlay(ctx, now) {
    const ct = this.coinToss;
    if (!ct) return;
    const elapsed = now - ct.startAt;
    const totalVisibleDur = ct.flipDur + ct.holdDur;
    // 開始前・完全消滅後のクリーンな間（postGapDur）は何も描かない
    if (elapsed < 0 || elapsed >= totalVisibleDur) return;

    const isFlipping = elapsed < ct.flipDur;
    const exitFade = elapsed > totalVisibleDur - 260 ? Math.max(0, (totalVisibleDur - elapsed) / 260) : 1;
    const enterFade = Math.min(1, elapsed / 140);
    const alpha = Math.min(enterFade, exitFade);

    // 画面全体をほんのり暗くしてコイントスを主役に
    ctx.save();
    ctx.globalAlpha = 0.38 * alpha;
    ctx.fillStyle = '#120b29';
    ctx.fillRect(-1600, -1600, 4200, 4200);
    ctx.restore();

    let coinY = ARENA_Y - 26;
    let coinScale = 1.0;
    let flipCos = 1.0;
    let showFace = ct.winner;

    if (isFlipping) {
      const p = elapsed / ct.flipDur;
      // 美しい放物線ジャンプ＋滑らか減速スピン
      const easeOut = 1 - Math.pow(1 - p, 2.1);
      const totalHalfSpins = 7 + (ct.winner === 'p2' ? 1 : 0); // p1なら偶数π(表)、p2なら奇数π(裏)に着地！
      const spinAngle = easeOut * Math.PI * totalHalfSpins;
      flipCos = Math.cos(spinAngle);
      showFace = flipCos >= 0 ? 'p1' : 'p2';
      coinY = ARENA_Y - 20 - Math.sin(p * Math.PI) * 115;
      coinScale = 1.0 + Math.sin(p * Math.PI) * 0.18;
    } else {
      const hp = Math.min(1, (elapsed - ct.flipDur) / 300);
      coinScale = 0.88 + 0.22 * easeOutBack(hp);
      flipCos = 1.0;
      showFace = ct.winner;
    }

    const coinR = 86;
    const scaleY = Math.max(0.08, Math.abs(flipCos));
    const isP1Face = showFace === 'p1';
    const facePrimary = isP1Face ? '#00a8ff' : '#ff2d78';
    const faceLight = isP1Face ? '#67e8ff' : '#ff85b8';
    const faceBody = isP1Face ? this.p1 : this.p2;
    const faceAvatar = resolvePlayerAvatar(
      isP1Face ? this.p1AvatarImg : this.p2AvatarImg,
      faceBody?.fighter,
      false
    );

    ctx.save();
    ctx.globalAlpha = alpha;

    // 上部見出し「先攻コイントス！」（最高点コイン上端と65px以上離して完全非干渉！）
    if (isFlipping) {
      ctx.save();
      ctx.translate(CENTER, ARENA_Y - 318);
      ctx.font = '400 38px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#1c103b';
      ctx.fillStyle = '#ffe047';
      ctx.strokeText(t('先攻コイントス!!', 'FIRST TURN COIN TOSS!!'), 0, 0);
      ctx.fillText(t('先攻コイントス!!', 'FIRST TURN COIN TOSS!!'), 0, 0);
      ctx.restore();
    }

    // 土俵上のコイン影（高く飛ぶほど薄く小さくなる）
    const heightRatio = Math.max(0, (ARENA_Y - 20 - coinY) / 115);
    ctx.save();
    ctx.fillStyle = `rgba(12, 6, 30, ${0.38 * (1 - heightRatio * 0.55)})`;
    ctx.beginPath();
    ctx.ellipse(CENTER, ARENA_Y + 84, 72 * (1 - heightRatio * 0.35), 18 * (1 - heightRatio * 0.35), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3D回転ゴールドコイン本体
    ctx.save();
    ctx.translate(CENTER, coinY);
    ctx.scale(coinScale, coinScale * scaleY);

    // 立体エッジ（回転して真横に近い時に厚みを見せる）
    const edgeThick = (1 - scaleY) * 20 + 6;
    ctx.fillStyle = '#c88000';
    ctx.beginPath();
    ctx.arc(0, edgeThick / scaleY * 0.32, coinR + 4, 0, Math.PI * 2);
    ctx.fill();

    // 外周ゴールドリム
    const rimGrad = ctx.createLinearGradient(-coinR, -coinR, coinR, coinR);
    rimGrad.addColorStop(0, '#fff799');
    rimGrad.addColorStop(0.5, '#ffd034');
    rimGrad.addColorStop(1, '#e68a00');
    ctx.fillStyle = rimGrad;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, coinR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 内面プレイヤーカラー盤面
    const innerR = coinR - 12;
    const faceGrad = ctx.createRadialGradient(-18, -22, 8, 0, 0, innerR);
    faceGrad.addColorStop(0, faceLight);
    faceGrad.addColorStop(1, facePrimary);
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    // プレイヤープロフィール画像（未登録時は使用キャラ・丸型クリップ）
    if (faceAvatar.img) {
      drawAvatarInsideRect(ctx, faceAvatar, -(innerR - 4), -(innerR - 4), (innerR - 4) * 2, (innerR - 4) * 2, innerR);
    }

    // プレイヤー識別ラベル（下縁に1P / 2P）
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(28, 16, 59, 0.85)';
    ctx.beginPath();
    ctx.roundRect(-34, innerR - 26, 68, 24, 12);
    ctx.fill();
    ctx.font = 'bold 16px Lilita One, sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isP1Face ? '1P' : '2P', 0, innerR - 14);
    ctx.restore();

    // 着地後の結果発表バナー「先攻：〇〇！」（〇〇のターン！と完全統一スタイル）
    if (!isFlipping) {
      const hp = Math.min(1, (elapsed - ct.flipDur) / 220);
      const popSc = easeOutBack(hp);
      const winName = this.getPlayerDisplayTag(ct.winner);
      const winCol = ct.winner === 'p1' ? '#00b4ff' : '#ff477e';

      ctx.save();
      ctx.translate(CENTER, ARENA_Y + 132);
      ctx.scale(popSc, popSc);

      ctx.fillStyle = 'rgba(20, 11, 46, 0.48)';
      ctx.fillRect(-2000, -52, 4000, 104);

      ctx.font = '400 60px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 12;
      ctx.fillStyle = winCol;
      const resTxt = t(`先攻：${winName}！`, `FIRST: ${winName}!`);
      ctx.strokeText(resTxt, 0, 2, 840);
      ctx.fillText(resTxt, 0, 2, 840);
      ctx.restore();
    }

    ctx.restore();
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    const now = performance.now();
    if (next) {
      this.paused = true;
      this.pausedAt = now;
      this.dragging = false;
      this.activeDragBody = null;
      this.timers.pause(now);
      return;
    }
    const delta = Math.max(0, now - (this.pausedAt || now));
    this.paused = false;
    this.lastFrameAt = now;
    this.physicsAccum = 0;
    const shiftVal = (key) => {
      if (typeof this[key] === 'number' && this[key] > 0) this[key] += delta;
    };
    shiftVal('hitStopUntil');
    shiftVal('turnInputUnlockAt');
    shiftVal('quickWavePauseUntil');
    if (this.koSequence?.startAt) this.koSequence.startAt += delta;
    if (this.coinToss?.startAt) this.coinToss.startAt += delta;
    if (this.spCutin?.startAt) this.spCutin.startAt += delta;
    if (this.activeSwing?.startAt) this.activeSwing.startAt += delta;
    if (this.activeSwing?.lastTickAt) this.activeSwing.lastTickAt += delta;
    if (this.turnCutin?.born) this.turnCutin.born += delta;
    if (this.sdWarningBanner?.born) this.sdWarningBanner.born += delta;
    if (this.finishZoom?.startAt) this.finishZoom.startAt += delta;
    if (this.impactZoomPunch?.born) this.impactZoomPunch.born += delta;
    for (const f of [this.p1, this.p2]) {
      if (!f) continue;
      if (f.hurtUntil > 0) f.hurtUntil += delta;
      if (f.spPopAt > 0) f.spPopAt += delta;
      if (f.armorHitRippleAt > 0) f.armorHitRippleAt += delta;
      if (f.spMirageTargetUntil > 0) f.spMirageTargetUntil += delta;
      if (f.spMirageStartedAt > 0) f.spMirageStartedAt += delta;
    }
    const shiftArr = (arr, field) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (item && typeof item[field] === 'number' && item[field] > 0) item[field] += delta;
      }
    };
    shiftArr(this.rouletteHolds, 'until');
    shiftArr(this.flashes, 'born');
    shiftArr(this.hitFlashes, 'born');
    shiftArr(this.smokePuffs, 'born');
    shiftArr(this.speedBursts, 'born');
    shiftArr(this.miracleBeams, 'born');
    shiftArr(this.ricochetFlashes, 'born');
    shiftArr(this.shockRings, 'born');
    shiftArr(this.particles, 'born');
    shiftArr(this.trails, 'born');
    shiftArr(this.popups, 'born');
    shiftArr(this.balloons, 'born');
    shiftArr(this.emoteBubbles, 'born');
    this.timers.resume(now);
  }

  start() {
    this.running = true;
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;

    const step = (now) => {
      if (!this.running) return;
      if (this.paused) {
        this.lastFrameAt = now;
        requestAnimationFrame(step);
        return;
      }
      const frameDelta = Math.min(64, Math.max(0, now - this.lastFrameAt));
      this.lastFrameAt = now;
      const realNow = performance.now();

      if (this.koSequence) {
        this.updateKoAndRespawnSequence(realNow);
        this.render();
        requestAnimationFrame(step);
        return;
      }

      if (this.coinToss) {
        this.updateCoinToss(realNow);
        this.render();
        requestAnimationFrame(step);
        return;
      }

      if (this.spCutin) {
        this.updateSpCutin(realNow);
        this.render();
        requestAnimationFrame(step);
        return;
      }

      if (this.activeSwing) {
        this.updateGiantSwing(realNow);
        this.render();
        requestAnimationFrame(step);
        return;
      }

      if (!this.readyLocked && !this.finished) {
        this.updateShotTimer(frameDelta / 1000);
      }

      if (!this.readyLocked && !this.finished && !this.koSequence) {
        if (realNow <= this.hitStopUntil) {
          // 静止演出（ヒットストップ／フィニッシュズーム静止）中は物理をピタッと止め、解除直後の飛びを防止
          this.physicsAccum = 0;
        } else {
          this.physicsAccum += frameDelta;
          let subSteps = 0;
          while (this.physicsAccum >= FIXED_DT && subSteps < 3) {
            // トンネリング完全防止：速度に応じて1サブステップ移動量を10px以下に抑える動的サブステップ（最大10分割）！
            const maxDynSpd = Math.max(
              Matter.Body.getSpeed(this.p1),
              Matter.Body.getSpeed(this.p2),
              ...this.clones.map((c) => Matter.Body.getSpeed(c)),
              ...this.raidAllies.map((a) => Matter.Body.getSpeed(a))
            );
            const subDiv = Math.max(2, Math.min(10, Math.ceil(maxDynSpd / 10)));
            const subDt = FIXED_DT / subDiv;
            for (let sd = 0; sd < subDiv; sd++) {
              Matter.Engine.update(this.engine, subDt);
              // 必殺ショット命中後のビリヤード式ストップショット ＆ 必殺速度（反射・壁貫通・吹っ飛び）のソルバー上書き防止！
              for (const f of [this.p1, this.p2]) {
                if (!f) continue;
                if (f._spStopAtImpact) {
                  f._spStopAtImpact = false;
                  f._pendingPostStepVel = null;
                  Matter.Body.setVelocity(f, { x: 0, y: 0 });
                  Matter.Body.setAngularVelocity(f, 0);
                  // 必殺命中ストップ時に壁際から外へはみ出していた場合も安全に土俵内へ収める！
                  const dStop = Math.hypot(f.position.x - CENTER, f.position.y - ARENA_Y);
                  if (dStop > WALL_RADIUS - 34) {
                    const aStop = Math.atan2(f.position.y - ARENA_Y, f.position.x - CENTER);
                    Matter.Body.setPosition(f, {
                      x: CENTER + Math.cos(aStop) * (WALL_RADIUS - 34),
                      y: ARENA_Y + Math.sin(aStop) * (WALL_RADIUS - 34)
                    });
                  }
                  f.spActiveShot = false;
                  this.setSpPassThrough(f, false);
                } else if (f._pendingPostStepVel) {
                  Matter.Body.setVelocity(f, f._pendingPostStepVel);
                  f._pendingPostStepVel = null;
                }
                if (f._pendingBankBoost) {
                  const bSpd = Matter.Body.getSpeed(f);
                  if (bSpd > 0.5) {
                    const targetSpd = Math.max(bSpd, Math.min(f._pendingBankBoost.maxCap, bSpd * f._pendingBankBoost.mult));
                    const sc = targetSpd / bSpd;
                    Matter.Body.setVelocity(f, { x: f.velocity.x * sc, y: f.velocity.y * sc });
                  }
                  f._pendingBankBoost = null;
                }
                if (typeof f._capReboundSpeed === 'number') {
                  const curSpd = Matter.Body.getSpeed(f);
                  if (curSpd > f._capReboundSpeed && curSpd > 0.01) {
                    const ratio = f._capReboundSpeed / curSpd;
                    Matter.Body.setVelocity(f, { x: f.velocity.x * ratio, y: f.velocity.y * ratio });
                  }
                  f._capReboundSpeed = null;
                }
                if (typeof f._pendingPostStepAngVel === 'number') {
                  Matter.Body.setAngularVelocity(f, f._pendingPostStepAngVel);
                  f._pendingPostStepAngVel = null;
                }
              }
              this.checkSpGimmickSmash(realNow);
              // 必殺通過中でも高速すり抜けゼロでアイテム効果を即座に取得！
              this.checkItemPickup();
              if (this.pendingBodyRemovals.length > 0) {
                const toRem = this.pendingBodyRemovals.splice(0);
                toRem.forEach((rmBody) => {
                  try { Matter.Composite.remove(this.engine.world, rmBody); } catch (_) {}
                });
              }
              if (this.finished || this.koSequence || performance.now() <= this.hitStopUntil) break;
            }
            // 全サブステップ完了後（衝突重なり解消・壁削除・速度確定後）に厳密フィニッシュズーム判定！
            this.flushPendingFinishZoom(realNow);
            // フィニッシュズーム等の静止演出が発動した場合は、
            // もち床減速やハリセン等が静止前フレームに1回だけ暴発しないよう即座にwhileを抜ける！
            if (this.finished || this.koSequence || performance.now() <= this.hitStopUntil) {
              if (performance.now() <= this.hitStopUntil) this.physicsAccum = 0;
              break;
            }
            this.matchStats.p1.spinsRad += Math.abs(this.p1.angularVelocity) * (FIXED_DT / 1000) * 60 * 0.0167;
            this.matchStats.p2.spinsRad += Math.abs(this.p2.angularVelocity) * (FIXED_DT / 1000) * 60 * 0.0167;
            this.applyQuickBrakingIfSlow(realNow);
            this.updateFighterTrails(realNow);
            this.checkMochiPads(realNow);
            this.checkRoulettePads(realNow);
            this.updateRouletteHolds(realNow);
            this.checkHarisens(realNow);
            this.checkItemPickup();
            this.checkLogic(realNow);
            this.events.flush();
            this.physicsAccum -= FIXED_DT;
            subSteps++;
            if (this.finished || this.koSequence) break;
          }
        }
      }
      this.render();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  handleHundredSlashChallengerKO(now) {
    this.dragging = false;
    this.activeDragBody = null;
    this.shotTimer = null;
    if (this.cpuTurnTimer) {
      this.timers.clearTimeout(this.cpuTurnTimer);
      this.cpuTurnTimer = null;
    }
    if (this.cpuSimulTimer) {
      this.timers.clearTimeout(this.cpuSimulTimer);
      this.cpuSimulTimer = null;
    }
    this.p1Wins++;

    const exitAng = Math.atan2(this.p2.position.y - ARENA_Y, this.p2.position.x - CENTER);
    const beaconR = Math.min(WALL_RADIUS + 4, this.currentRingOutRadius - 12);
    const exitX = CENTER + Math.cos(exitAng) * beaconR;
    const exitY = ARENA_Y + Math.sin(exitAng) * beaconR;

    this.spawnBurst(exitX, exitY, '#ff477e', 24);
    this.spawnHitFlash(exitX, exitY, 165, '#ffe047');
    this.spawnProQuipBalloon(this.p2.fighter, 'p2_fall', 'fall', exitX, exitY, 0);

    if (this.p1Wins >= 100) {
      this.p1Wins--;
      this.triggerRoundDecision('p2', now);
      return;
    }

    playSE('hit_heavy', 0.96);
    if (this.p1Wins % 10 === 0) {
      playSE('cheer_win', 0.88);
      announceAction('slash_milestone', `スゲェェ！\n${this.p1Wins}人斬り達成だァ！`);
    } else {
      playSE('cheer_round', 0.78);
      announceAction('slash_next', `${this.p1Wins}人斬り！\n次の刺客が来るゾォ！`, { minGapMs: 500 });
    }

    Matter.Body.setVelocity(this.p1, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(this.p1, 0);
    const d1 = Math.hypot(this.p1.position.x - CENTER, this.p1.position.y - ARENA_Y);
    if (d1 > 250) {
      const a1 = Math.atan2(this.p1.position.y - ARENA_Y, this.p1.position.x - CENTER);
      Matter.Body.setPosition(this.p1, { x: CENTER + Math.cos(a1) * 200, y: ARENA_Y + Math.sin(a1) * 200 });
    }
    this.addSpGauge(this.p1, 15);
    if (this.p1Wins % 5 === 0) {
      this.p1.damage = Math.max(0, this.p1.damage - 25);
      this.addPopup('💚 5人斬りボーナス -25%回復!', this.p1.position.x, this.p1.position.y - 30, '#1fd173');
    }
    if (this.p1Wins % 3 === 0) {
      this.climaxTriggered = false;
      this.sdWarningBanner = null;
      this.lastSdWarnedRem = null;
      this.currentRingOutRadius = RING_OUT_RADIUS;
      this.roundTurnCount = 0;
      this.restoreAllWallsFull();
    }

    this.currentRound = this.p1Wins + 1;
    const nextF = (!this.isOnline && !this.isLocal2P)
      ? this.pickNextRosterChallenger(this.p1Wins)
      : this.p2.fighter;
    const isMiniBoss = (this.p1Wins + 1) % 10 === 0;
    const nextScale = isMiniBoss ? 1.48 : 1.14;

    const oppAng = Math.atan2(ARENA_Y - this.p1.position.y, CENTER - this.p1.position.x);
    const sx = CENTER + Math.cos(oppAng) * 195;
    const sy = ARENA_Y + Math.sin(oppAng) * 195;

    Matter.Composite.remove(this.engine.world, this.p2);
    this.p2 = this.createBody(sx, sy, nextF, 'p2', nextScale, false);
    Matter.Composite.add(this.engine.world, this.p2);
    if (!this.isOnline && !this.isLocal2P) {
      this.p2Name = sanitizeTag(isMiniBoss ? `鬼${nextF.title}` : nextF.title, `刺客${this.p1Wins + 1}`);
    }
    this.spawnBurst(sx, sy, '#ff5e9c', 18);

    this.quickWavePauseUntil = now + 820;
    this.slashWaveFlash = {
      kills: this.p1Wins,
      nextName: this.p2Name,
      isMiniBoss,
      spawnX: sx,
      spawnY: sy,
      born: now,
      dur: 1150
    };
    this.turn = this.turnMode === 'simul' ? 'simul_aim' : 'p1';
    this.resetTurnShotTimer();
    this.notifySpUI();
    this.callbacks.onTurn?.(`⚔️ ${this.p1Wins}人斬り達成！第${this.p1Wins + 1}の刺客「${this.p2Name}」を弾き飛ばせ！`);
  }

  triggerRoundDecision(fallenLabel, now) {
    if (this.finished || this.koSequence) return;

    if (this.chaosMode === 'hundred_slash' && fallenLabel === 'p2' && this.p1Wins + 1 < 100) {
      this.handleHundredSlashChallengerKO(now);
      return;
    }

    this.dragging = false;
    this.activeDragBody = null;
    this.shotTimer = null;
    this.finishZoom = null;
    this.finishZoomTriggeredThisTurn = false;
    this.spCutin = null;
    this.turnCutin = null;
    this.activeSwing = null;
    if (this.cpuTurnTimer) {
      this.timers.clearTimeout(this.cpuTurnTimer);
      this.cpuTurnTimer = null;
    }
    if (this.cpuSimulTimer) {
      this.timers.clearTimeout(this.cpuSimulTimer);
      this.cpuSimulTimer = null;
    }

    const fallen = fallenLabel === 'p1' ? this.p1 : this.p2;
    const winnerLabel = fallenLabel === 'p1' ? 'p2' : 'p1';

    const prevP1Wins = this.p1Wins;
    const prevP2Wins = this.p2Wins;

    if (winnerLabel === 'p1') {
      this.p1Wins++;
    } else {
      if (this.chaosMode === 'boss_raid' || this.chaosMode === 'hundred_slash') {
        this.p2Wins = this.targetWins;
      } else {
        this.p2Wins++;
      }
    }

    // ラウンドを落とした側に逆転SPゲージ +22% ボーナス（気持ちよく必殺が回る黄金バランス）
    this.addSpGauge(fallen, 22);

    const exitAng = Math.atan2(fallen.position.y - ARENA_Y, fallen.position.x - CENTER);
    const beaconR = Math.min(WALL_RADIUS + 4, this.currentRingOutRadius - 12);
    const exitX = CENTER + Math.cos(exitAng) * beaconR;
    const exitY = ARENA_Y + Math.sin(exitAng) * beaconR;

    const fallStartPos = { x: fallen.position.x, y: fallen.position.y };
    const fallStartAngle = fallen.angle || 0;
    const fallScaleMult = fallen.scaleMult || 1.0;

    // 撃墜されたキャラが場外や穴のフチに絶対に居残らないよう、落下フラグを立ててトレイル＆分身も即消去！
    fallen._isFallenOut = true;
    fallen.trail = [];
    if (this.clones?.length) {
      this.clearAllClones(false);
    }

    const burstCol = fallenLabel === 'p1' ? '#2bb8ff' : '#ff477e';
    this.spawnBurst(exitX, exitY, burstCol, 28);
    this.spawnBurst(exitX, exitY, '#ffe047', 14);

    Matter.Body.setVelocity(this.p1, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(this.p1, 0);
    Matter.Body.setVelocity(this.p2, { x: 0, y: 0 });
    Matter.Body.setAngularVelocity(this.p2, 0);

    const isMatchOver = this.p1Wins >= this.targetWins || this.p2Wins >= this.targetWins;
    const fallenTag = this.getPlayerDisplayTag(fallenLabel);
    const winnerTag = this.getPlayerDisplayTag(winnerLabel);

    // 誰も触らず自分で撃って自分で穴に落ちた「芸術的自爆（オウンゴール）」判定！
    const isSelfDestruct =
      this.turnMode === 'turn' &&
      this.activeShotTurnShooter === fallenLabel &&
      !this.fighterTouchedDuringTurn;

    if (isSelfDestruct) {
      this.matchStats[fallenLabel].selfDestructs++;
    }

    const selfTelops = [
      `【放送事故】${fallenTag}、誰も触ってないのに自爆`,
      `【悲報】${fallenTag}、芸術的オウンゴール達成!!`,
      `※最大の敵は自分自身でした（チーン…）`,
      `【珍プレー】${fallenTag}、自ら場外へダイブ！`
    ];
    const normalTelops = [
      `【悲報】${fallenTag}、物理法則に敗北`,
      `※${fallenTag}はただいま成層圏を飛行中です`,
      `きれいな顔して吹っ飛んでいった…`,
      `【速報】${fallenTag}、場外の星になる`,
      `親が見たら泣く吹っ飛び軌道!!`
    ];
    const tPool = isSelfDestruct ? selfTelops : normalTelops;
    const varietyTelop = tPool[(this.currentRound + this.turnCount) % tPool.length];

    this.shake = 24;
    Haptics.impact({ style: ImpactStyle.Heavy }).catch(() => {});

    this.spawnHitFlash(exitX, exitY, 175, burstCol);
    this.spawnProQuipBalloon(fallen.fighter, `${fallenLabel}_fall`, 'fall', exitX, exitY, 0);
    this.callbacks.onHighlight?.(
      'climax',
      isSelfDestruct
        ? `③ ${fallenTag} 自爆落下ァ!! 誰も触ってないのに!?`
        : `③ ${fallenTag} 場外へ大回転吹っ飛び!!`,
      500
    );
    if (isSelfDestruct) {
      playSE('chiin', 1.0);
      playComicFoley('slide_whistle_fall', 0.68);
      announceAction(
        'self_destruct',
        `${fallenTag}\nこれは恥ずかしィィーー！`
      );
    } else if (isMatchOver) {
      // 最終決着時のゴング＆歓声は全ゲーム共通「FINISH!!」カットインと完全同期再生する！
      playSE('hit_heavy', 1.0);
    } else {
      playSE('hit_heavy', 0.95);
      playSE('cheer_round', 0.84);
    }

    this.koSequence = {
      startAt: now,
      fallenLabel,
      winnerLabel,
      fallenTag,
      winnerTag,
      fallenFighter: fallen.fighter,
      prevP1Wins,
      prevP2Wins,
      scorePopped: false,
      isSelfDestruct,
      exitAng,
      exitX,
      exitY,
      fallStartPos,
      fallStartAngle,
      fallScaleMult,
      decidedRound: this.currentRound,
      isMatchOver,
      respawnInitialized: false,
      fightBellRang: false
    };
  }

  updateKoAndRespawnSequence(now) {
    const seq = this.koSequence;
    if (!seq) return;
    const elapsed = Math.max(0, now - seq.startAt);

    // 最終決着（FINISH）時は勝利数カウントアップを出さず、落下アニメ直後に共通「FINISH!!」へ直行！
    if (seq.isMatchOver) {
      if (elapsed >= KO_FINAL_MATCH_MS && !this.finished) {
        this.finished = true;
        this.koSequence = null;
        const p1WonMatch = this.p1Wins >= this.targetWins;
        const didWin = this.isLocal2P
          ? p1WonMatch
          : ((this.myLabel === 'p1' && p1WonMatch) || (this.myLabel === 'p2' && !p1WonMatch));
        this.callbacks.onFinish?.(didWin ? 'YOU WIN!' : 'YOU LOSE...', didWin);
      }
      return;
    }

    // 途中ラウンド決着のみ Phase 1 中盤（650ms）でスコア＋1カウントアップ効果音を鳴らす！
    if (!seq.scorePopped && elapsed >= 650) {
      seq.scorePopped = true;
      playSE('confirm_big', 0.82);
      const sx = seq.winnerLabel === 'p1' ? CENTER - 72 : CENTER + 72;
      this.spawnBurst(sx, ARENA_Y + 64, '#ffe047', 16);
    }

    // Phase 2a (2650ms〜): 壁＆ギミック再配置 ＋ スカイビーム降下リスポーン ＋ 「ROUND X」予告表示
    if (elapsed >= KO_SPOTLIGHT_MS && !seq.respawnInitialized) {
      seq.respawnInitialized = true;
      this.currentRound++;
      this.roundIndex++;
      this.roundTurnCount = 0;
      this.climaxTriggered = false;
      this.sdWarningBanner = null;
      this.lastSdWarnedRem = null;
      this.currentRingOutRadius = RING_OUT_RADIUS;
      this.activeItems = [];
      if (this.p1) this.p1._lastItemCheckPos = null;
      if (this.p2) this.p2._lastItemCheckPos = null;
      this.clearAllClones(false);
      this.pendingShots = { p1: null, p2: null };
      this.simulLocalStep = 'p1';

      // 気まぐれハプニングは廃止：選択されたステージ（標準土俵 / 氷の床）と全員デカ人間ルールを毎ラウンド維持！
      this.activeHappening = this.stageTheme === 'ice'
        ? HAPPENING_EVENTS[0]
        : HAPPENING_EVENTS[HAPPENING_EVENTS.length - 1];

      this.restoreAllWallsFull();

      const isOneHit = this.chaosMode === 'one_hit';
      const isRaid = this.chaosMode === 'boss_raid';

      // 勝った側の吹っ飛び%は次ラウンドへ50%半減で引継ぎ！負けて落ちた側のみ0%復活（一撃必殺は全員300%維持）
      if (!isRaid) {
        if (isOneHit) this.p1.damage = 300;
        else if (seq.fallenLabel === 'p1') this.p1.damage = 0;
        else this.p1.damage = Math.round((this.p1.damage || 0) * 0.5);
      }
      this.p1._isFallenOut = false;
      this.p1.bigTurns = 0;
      this.p1.turboReady = false;
      this.p1.spActiveShot = false;
      this.p1.spType = null;
      this.p1.spMirageReflected = false;
      this.p1.spMirageBounceCount = 0;
      this.p1.spMirageTargetUntil = 0;
      this.p1.spVictim = null;
      this.p1.armorTurns = 0;
      this.p1.rouletteHold = null;
      this.setSpPassThrough(this.p1, false);
      this.p1.trail = [];

      if (isRaid && !this.isOnline && !this.isLocal2P && this.rosterPool.length > 1) {
        const nextRaidF = this.pickNextRosterChallenger(this.roundIndex);
        this.p2.fighter = nextRaidF;
        this.p2Name = sanitizeTag(nextRaidF.title, `挑戦者${this.currentRound}`);
      }

      if (isOneHit) this.p2.damage = 300;
      else if (seq.fallenLabel === 'p2' || isRaid) this.p2.damage = 0;
      else this.p2.damage = Math.round((this.p2.damage || 0) * 0.5);
      this.p2._isFallenOut = false;
      this.p2.bigTurns = 0;
      this.p2.turboReady = false;
      this.p2.spActiveShot = false;
      this.p2.spType = null;
      this.p2.spMirageReflected = false;
      this.p2.spMirageBounceCount = 0;
      this.p2.spMirageTargetUntil = 0;
      this.p2.spVictim = null;
      this.p2.armorTurns = 0;
      this.p2.rouletteHold = null;
      this.setSpPassThrough(this.p2, false);
      this.p2.trail = [];

      this.applyFighterScale('p1', this.getNaturalBaseScale('p1'));
      this.applyFighterScale('p2', this.getNaturalBaseScale('p2'));
      this.refreshBodyPhysicsForHappening(this.p1);
      this.refreshBodyPhysicsForHappening(this.p2);

      Matter.Body.setPosition(this.p1, { x: CENTER, y: P1_SPAWN_Y });
      Matter.Body.setAngle(this.p1, 0);
      Matter.Body.setVelocity(this.p1, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(this.p1, 0);

      Matter.Body.setPosition(this.p2, { x: CENTER, y: P2_SPAWN_Y });
      Matter.Body.setAngle(this.p2, 0);
      Matter.Body.setVelocity(this.p2, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(this.p2, 0);

      this.generateRandomObstacles(this.baseSeed + this.roundIndex * 7919);
      if (this.chaosMode === 'boss_raid') {
        this.spawnRaidAllySquad(this.roundIndex);
      }

      this.spawnBurst(CENTER, P1_SPAWN_Y, '#2bb8ff', 16);
      this.spawnBurst(CENTER, P2_SPAWN_Y, '#ff5e9c', 16);
      playSE('glue', 0.78);
    }

    // Phase 2b (4000ms〜): 着地完了後にゴングを鳴らして「ROUND X FIGHT!!」を力強く表示
    if (elapsed >= KO_SPOTLIGHT_MS + RESPAWN_PREP_MS && !seq.fightBellRang) {
      seq.fightBellRang = true;
      playSE('gong_start', 0.94);
    }

    // ROUND X FIGHT!! が完全に消えたあと200msの間をおいてから次ラウンドのターン表示へ遷移！
    if (elapsed >= KO_TOTAL_SEQUENCE_MS + 200) {
      // ユーザー確定ルール（v15.9）：通常KO・自爆・反動落ちを問わず、次ラウンドは常に「負けた側（落ちた側）」が先攻！
      const nextStarter = this.turnMode === 'simul' ? 'simul_aim' : seq.fallenLabel;
      this.koSequence = null;
      this.enterTurn(nextStarter, { sendSync: true });
    }
  }

  computeCpuAimVector() {
    const diff = this.cpuDifficulty || 'normal';
    const useSp = Boolean(this.p2.spArmed && this.getSpRemainingUses(this.p2) > 0 && (this.p2.spGauge || 0) >= 100);
    const openWalls = this.walls.filter((w) => w.hp <= 0);

    // 【よわい】直感ショットのみ（物理予測なし・穴狙い押し出しなし・ブレ大きめ・出力控えめで初心者向け）
    if (diff === 'weak') {
      const baseAng = Math.atan2(this.p1.position.y - this.p2.position.y, this.p1.position.x - this.p2.position.x);
      const finalAng = baseAng + (Math.random() - 0.5) * 0.68; // ±0.34 rad (約±19.5°)
      const finalPull = MAX_PULL_DIST * (0.48 + Math.random() * 0.24);
      return { dx: Math.cos(finalAng) * finalPull, dy: Math.sin(finalAng) * finalPull, pullDist: finalPull };
    }

    const isStrong = diff === 'strong';
    const candidates = [];

    // 1. 相手を狙う本命ルート（つよい：壊れた穴へのピンポイント押し出し ／ ふつう：緩めの穴意識）
    let aimX = this.p1.position.x;
    let aimY = this.p1.position.y;
    if (openWalls.length > 0 && (isStrong || Math.random() < 0.55)) {
      let bestGap = openWalls[0];
      let bestD = 99999;
      openWalls.forEach((w) => {
        const gx = CENTER + Math.cos(w.theta) * WALL_RADIUS;
        const gy = ARENA_Y + Math.sin(w.theta) * WALL_RADIUS;
        const d = Math.hypot(gx - this.p1.position.x, gy - this.p1.position.y);
        if (d < bestD) { bestD = d; bestGap = w; }
      });
      const gx = CENTER + Math.cos(bestGap.theta) * (WALL_RADIUS + 20);
      const gy = ARENA_Y + Math.sin(bestGap.theta) * (WALL_RADIUS + 20);
      const pushAng = Math.atan2(gy - this.p1.position.y, gx - this.p1.position.x);
      const pushOffset = isStrong ? 18 : 10;
      aimX = this.p1.position.x - Math.cos(pushAng) * pushOffset;
      aimY = this.p1.position.y - Math.sin(pushAng) * pushOffset;
    }
    const baseOppAng = Math.atan2(aimY - this.p2.position.y, aimX - this.p2.position.x);
    candidates.push({ ang: baseOppAng, power: isStrong ? 0.94 : 0.86, kind: 'opp_direct' });
    candidates.push({ ang: baseOppAng + 0.14, power: isStrong ? 0.88 : 0.80, kind: 'opp_side' });
    candidates.push({ ang: baseOppAng - 0.14, power: isStrong ? 0.88 : 0.80, kind: 'opp_side' });

    // 2. アイテム回収ルート
    if (this.activeItems && this.activeItems.length > 0) {
      const sortedItems = [...this.activeItems].sort((a, b2) => {
        if (a.typeId === 'sp_max' && b2.typeId !== 'sp_max') return -1;
        if (b2.typeId === 'sp_max' && a.typeId !== 'sp_max') return 1;
        const da = Math.hypot(a.x - this.p2.position.x, a.y - this.p2.position.y);
        const db = Math.hypot(b2.x - this.p2.position.x, b2.y - this.p2.position.y);
        return da - db;
      });
      const targetIt = sortedItems[0];
      const itAng = Math.atan2(targetIt.y - this.p2.position.y, targetIt.x - this.p2.position.x);
      const itDist = Math.hypot(targetIt.x - this.p2.position.x, targetIt.y - this.p2.position.y);
      const itPower = Math.max(0.42, Math.min(0.88, Math.sqrt(Math.max(0.05, itDist / 420))));
      candidates.push({ ang: itAng, power: itPower, kind: targetIt.typeId === 'sp_max' ? 'item_sp_max' : 'item' });
    }

    // 3. 崖際セーフティ回避ルート
    const p2FromC = Math.hypot(this.p2.position.x - CENTER, this.p2.position.y - ARENA_Y);
    if (p2FromC > 265 && openWalls.length > 0) {
      const centerAng = Math.atan2(ARENA_Y - this.p2.position.y, CENTER - this.p2.position.x);
      candidates.push({ ang: centerAng, power: 0.65, kind: 'recover' });
    }

    // 物理予測エンジンで各候補を評価（つよい：厳密自爆回避 ／ ふつう：人間味のある揺らぎ多め）
    let bestCand = candidates[0];
    let bestScore = -1e9;
    const selfPenalty = isStrong ? 180 : 95;
    const noiseAmp = isStrong ? 18 : 42;
    for (const c of candidates) {
      const pullDist = MAX_PULL_DIST * c.power;
      const dx = Math.cos(c.ang) * pullDist;
      const dy = Math.sin(c.ang) * pullDist;
      const sim = this.simulateShotTrajectory(this.p2, dx, dy, pullDist, useSp, true);

      let score = 0;
      if (sim.wentRingOut) {
        score -= selfPenalty;
      }
      if (sim.hitLabel === 'sim_opp') {
        score += (c.kind === 'opp_direct' ? 115 : 95);
        if (useSp) score += (isStrong ? 60 : 35);
      }
      if (c.kind === 'item_sp_max' && this.getSpRemainingUses(this.p2) > 0 && (this.p2.spGauge || 0) < 100) {
        score += (isStrong ? 125 : 75);
      } else if (c.kind === 'item') {
        score += (this.p2.damage >= 55 ? 82 : 42);
      } else if (c.kind === 'recover') {
        score += 36;
      }
      const endDistC = Math.hypot((sim.endPos?.x ?? CENTER) - CENTER, (sim.endPos?.y ?? ARENA_Y) - ARENA_Y);
      score += Math.max(-40, (320 - endDistC) * 0.12);
      score += (Math.random() - 0.5) * noiseAmp;

      if (score > bestScore) {
        bestScore = score;
        bestCand = c;
      }
    }

    const jitterSpan = isStrong ? 0.08 : 0.14; // つよい: ±2.3°, ふつう: ±4.0°
    const powerJitter = isStrong ? 0.06 : 0.10;
    const maxP = isStrong ? 1.0 : 0.95;
    const finalAng = bestCand.ang + (Math.random() - 0.5) * jitterSpan;
    const finalPull = MAX_PULL_DIST * Math.max(0.45, Math.min(maxP, bestCand.power + (Math.random() - 0.5) * powerJitter));
    return { dx: Math.cos(finalAng) * finalPull, dy: Math.sin(finalAng) * finalPull, pullDist: finalPull };
  }

  computeSmartCpuShot(expectedSeqId = null) {
    // 決着・リスポーン・自ターン外・旧トークンへの遅延CPUタイマー誤発火を完全遮断！
    if (this.turn !== 'cpu_thinking' || this.finished || this.koSequence || this.coinToss || this.readyLocked) return;
    if (expectedSeqId !== null && expectedSeqId !== this.turnSeqId) return;
    const diff = this.cpuDifficulty || 'normal';
    const isR2Opening = this.currentRound >= 2 && this.roundTurnCount === 0;
    const spChance = diff === 'strong'
      ? 1.0
      : diff === 'weak'
        ? (isR2Opening ? 0.10 : 0.40)
        : (isR2Opening ? 0.35 : 0.80);
    if (this.getSpRemainingUses(this.p2) > 0 && (this.p2.spGauge || 0) >= 100 && Math.random() < spChance) {
      this.p2.spArmed = true;
      this.triggerEmote('p2', '🔥', '必殺いくぞ!', true);
    }
    const aim = this.computeCpuAimVector();
    this.fireFighter(this.p2, aim.dx, aim.dy, aim.pullDist);
  }

  advanceSuddenDeathState() {
    const remToSd = Math.max(0, SUDDEN_DEATH_TURNS - this.roundTurnCount);
    // 残り5ターン以下（5〜1ターン）に入ったら画面警告バナー＆警戒SEを発火！
    if (
      !this.climaxTriggered &&
      this.chaosMode !== 'hundred_slash' &&
      this.chaosMode !== 'giant_raid' &&
      remToSd >= 1 &&
      remToSd <= SUDDEN_DEATH_WARN_TURNS &&
      this.lastSdWarnedRem !== remToSd
    ) {
      this.lastSdWarnedRem = remToSd;
      const now = performance.now();
      this.sdWarningBanner = {
        rem: remToSd,
        born: now,
        dur: remToSd === SUDDEN_DEATH_WARN_TURNS ? 1650 : 1250
      };
      playSE(remToSd <= 2 ? 'bumper' : 'cursor', remToSd <= 2 ? 0.85 : 0.78);
    }

    if (this.roundTurnCount >= SUDDEN_DEATH_TURNS) {
      this.sdWarningBanner = null;
      if (!this.climaxTriggered) {
        this.climaxTriggered = true;
        this.collapseAllRemainingWalls();
        setBgmIntensity('climax');
        playJingle('sudden_death', 0.62);
      }
      // 20ターン目はまず全壁崩壊のみ（リング急縮小による理不尽な即死を防止！）
      // 22ターン目以降、2ターンごとに穏やかに -16px ずつ縮小する
      const overSteps = Math.max(0, Math.floor((this.roundTurnCount - SUDDEN_DEATH_TURNS) / 2));
      const nextR = Math.max(255, RING_OUT_RADIUS - overSteps * 16);
      this.currentRingOutRadius = nextR;

      // 縮小セーフティ：ターン切替時点で土俵上に無事残っていた静止キャラが、リング縮小だけで
      // 「まだ落ちてないのに即負け」にならないよう安全圏へそっと内側退避させる！
      const safeInR = Math.max(120, nextR - 26);
      for (const f of [this.p1, this.p2]) {
        if (!f) continue;
        const d = Math.hypot(f.position.x - CENTER, f.position.y - ARENA_Y);
        if (d > safeInR) {
          const ang = Math.atan2(f.position.y - ARENA_Y, f.position.x - CENTER);
          Matter.Body.setPosition(f, {
            x: CENTER + Math.cos(ang) * safeInR,
            y: ARENA_Y + Math.sin(ang) * safeInR
          });
          Matter.Body.setVelocity(f, { x: 0, y: 0 });
          this.spawnBurst(f.position.x, f.position.y, '#ffe047', 10);
        }
      }
    }
  }

  checkLogic(now) {
    if (this.finished || this.koSequence) return;

    if (this.raidAllies.length > 0) {
      this.raidAllies = this.raidAllies.filter((al) => {
        const da = Math.hypot(al.position.x - CENTER, al.position.y - ARENA_Y);
        if (da > this.currentRingOutRadius) {
          playSE('hit_heavy', 0.85);
          this.spawnBurst(al.position.x, al.position.y, '#ff5e9c', 18);
          this.spawnProQuipBalloon(al.fighter, `ally_fall_${al.id}`, 'fall', al.position.x, al.position.y, 0);
          this.addPopup(`💥 ${al.allyName || '護衛'} 撃破!!`, Math.max(130, Math.min(870, al.position.x)), Math.max(170, Math.min(920, al.position.y)), '#ffe047');
          try { Matter.Composite.remove(this.engine.world, al); } catch (_) {}
          return false;
        }
        return true;
      });
    }

    // 分身ダミーが場外に出た場合はラウンド決着にせず「ボフッ！」と煙になって消滅！
    if (this.clones.length > 0) {
      this.clones = this.clones.filter((cl) => {
        const dc = Math.hypot(cl.position.x - CENTER, cl.position.y - ARENA_Y);
        if (dc > this.currentRingOutRadius) {
          playSE('clone_poof', 0.72);
          this.spawnSmokePuff(Math.max(120, Math.min(880, cl.position.x)), Math.max(170, Math.min(920, cl.position.y)), 120, { isClone: true, tint: 'rgba(233, 213, 255, 0.80)' });
          this.spawnBurst(cl.position.x, cl.position.y, '#c084fc', 16);
          try { Matter.Composite.remove(this.engine.world, cl); } catch (_) {}
          return false;
        }
        return true;
      });
    }

    const d1 = Math.hypot(this.p1.position.x - CENTER, this.p1.position.y - ARENA_Y);
    const d2 = Math.hypot(this.p2.position.x - CENTER, this.p2.position.y - ARENA_Y);

    if (d1 > this.currentRingOutRadius || d2 > this.currentRingOutRadius) {
      // 公正な同時場外判定：両者同時に出た場合は、より大きくリング外へ飛び出した（先に落ちた）側を敗者とする！
      let fallenLabel;
      if (d1 > this.currentRingOutRadius && d2 > this.currentRingOutRadius) {
        fallenLabel = d1 > d2 ? 'p1' : 'p2';
      } else {
        fallenLabel = d2 > this.currentRingOutRadius ? 'p2' : 'p1';
      }
      this.triggerRoundDecision(fallenLabel, now);
      return;
    }

    if ((this.turn === 'wait_p2' || this.turn === 'wait_p1' || this.turn === 'wait_simul') && this.isSettled()) {
      // 追加要素②：崖際ギリギリ生存ボーナス（通常状態で外周から42px以内でピタッと生還！）
      const miracleMinR = Math.max(160, this.currentRingOutRadius - 42);
      for (const label of ['p1', 'p2']) {
        const b = label === 'p1' ? this.p1 : this.p2;
        if (!b || b.spActiveShot) continue;
        const db = Math.hypot(b.position.x - CENTER, b.position.y - ARENA_Y);
        if (db >= miracleMinR && db <= this.currentRingOutRadius && now - (b.lastMiracleAt || 0) > 2500) {
          b.lastMiracleAt = now;
          this.addSpGauge(b, 11);
          playSE('confirm_big', 0.88);
          this.spawnBurst(b.position.x, b.position.y, '#ffe047', 20);
          this.shockRings.push({ x: b.position.x, y: b.position.y, maxR: 96, color: '#ffe047', born: now, dur: 380 });
          this.miracleBeams.push({ x: b.position.x, y: b.position.y, born: now, dur: 650 });
          this.addPopup('奇跡の生還!!', b.position.x, b.position.y - 26, '#ffe047');
          playComicFoley('crowd_gasp', 0.65);
          announceAction('miracle_save', `${this.getPlayerDisplayTag(label)}、崖際ギリギリ\n奇跡の生還だァ！`, { minGapMs: 750 });
        }
      }

      this.p1.spActiveShot = false;
      this.p2.spActiveShot = false;
      this.p1.spType = null;
      this.p2.spType = null;
      this.p1.spMirageReflected = false;
      this.p2.spMirageReflected = false;
      this.p1.spMirageBounceCount = 0;
      this.p2.spMirageBounceCount = 0;
      this.p1._lastMirageAt = 0;
      this.p2._lastMirageAt = 0;
      this.p1._lastMirageWall = null;
      this.p2._lastMirageWall = null;
      this.p1._pendingPostStepVel = null;
      this.p2._pendingPostStepVel = null;
      this.p1._pendingPostStepAngVel = null;
      this.p2._pendingPostStepAngVel = null;
      this.p1.spVictim = null;
      this.p2.spVictim = null;
      this.setSpPassThrough(this.p1, false);
      this.setSpPassThrough(this.p2, false);
      const nat1 = this.getNaturalBaseScale('p1');
      const nat2 = this.getNaturalBaseScale('p2');
      if (this.p1.bigTurns <= 0 && (Math.abs((this.p1.scaleMult || 1) - nat1) > 0.05 || this.p1.isFatRound)) this.applyFighterScale('p1', nat1);
      if (this.p2.bigTurns <= 0 && (Math.abs((this.p2.scaleMult || 1) - nat2) > 0.05 || this.p2.isFatRound)) this.applyFighterScale('p2', nat2);
      this.refreshBodyPhysicsForHappening(this.p1);
      this.refreshBodyPhysicsForHappening(this.p2);
      // 分身ダミーの寿命ターン経過
      this.clones = this.clones.filter((cl) => {
        cl.turnsLeft = (cl.turnsLeft || 1) - 1;
        if (cl.turnsLeft <= 0) {
          this.spawnBurst(cl.position.x, cl.position.y, '#e2d4ff', 10);
          try { Matter.Composite.remove(this.engine.world, cl); } catch (_) {}
          return false;
        }
        return true;
      });

      const stepInc = this.turn === 'wait_simul' ? 2 : 1;
      this.turnCount += stepInc;
      this.roundTurnCount += stepInc;

      if (!this.isOnline || this.lastShooter === this.myLabel) {
        this.advanceSuddenDeathState();
        this.processWallAutoRepairs();
        this.maybeSpawnStageItem();
      }

      const nextTurn = this.turnMode === 'simul'
        ? 'simul_aim'
        : (this.turn === 'wait_p2' ? 'p2' : 'p1');

      // W-3 金剛アーマー：相手の1ターンを守り抜いて自分のターンが戻ってきたら解除（同時発射モードも1ターン後に解除）
      if (nextTurn === 'simul_aim') {
        if (this.p1.armorTurns > 0) this.p1.armorTurns = Math.max(0, this.p1.armorTurns - 1);
        if (this.p2.armorTurns > 0) this.p2.armorTurns = Math.max(0, this.p2.armorTurns - 1);
      } else {
        if (nextTurn === 'p1' && this.p1.armorTurns > 0) this.p1.armorTurns = 0;
        if (nextTurn === 'p2' && this.p2.armorTurns > 0) this.p2.armorTurns = 0;
      }

      this.enterTurn(nextTurn, { sendSync: true });
    }
  }

  /**
   * 反射予測ガイド用の軽量レイキャスト（最初の壁・バンパー・柱との反射角を計算）
   */
  computeReflectionRay(startX, startY, dirX, dirY, maxDist, ignoreBody) {
    let bestT = maxDist;
    let hitNormal = null;

    const testCircle = (cx, cy, radius) => {
      const fx = startX - cx;
      const fy = startY - cy;
      const b = 2 * (fx * dirX + fy * dirY);
      const c = fx * fx + fy * fy - radius * radius;
      const disc = b * b - 4 * c;
      if (disc < 0) return;
      const t = (-b - Math.sqrt(disc)) / 2;
      if (t > 12 && t < bestT) {
        bestT = t;
        const hx = startX + dirX * t;
        const hy = startY + dirY * t;
        const nl = Math.max(0.001, Math.hypot(hx - cx, hy - cy));
        hitNormal = { x: (hx - cx) / nl, y: (hy - cy) / nl };
      }
    };

    this.bumpers.forEach((b) => testCircle(b.position.x, b.position.y, 31 + 22));
    this.miniPillars.forEach((p) => testCircle(p.position.x, p.position.y, 17 + 22));
    this.cornerPosts.forEach((cp) => testCircle(cp.position.x, cp.position.y, 14 + 20));

    // 交互ターン制では相手人間へのヒット反射も予測可能に
    if (this.turnMode === 'turn') {
      const opp = ignoreBody === this.p1 ? this.p2 : this.p1;
      if (opp) testCircle(opp.position.x, opp.position.y, 40 * (opp.scaleMult || 1));
    }

    // 有効な外周クッション壁（回転矩形）との交差判定
    this.walls.forEach((w) => {
      if (w.hp <= 0) return;
      const cosA = Math.cos(-w.angle);
      const sinA = Math.sin(-w.angle);
      const lx = (startX - w.position.x) * cosA - (startY - w.position.y) * sinA;
      const ly = (startX - w.position.x) * sinA + (startY - w.position.y) * cosA;
      const ldx = dirX * cosA - dirY * sinA;
      const ldy = dirX * sinA + dirY * cosA;
      const hw = (w.segLen || 208) / 2 + 18;
      const hh = (w.segThick || 28) / 2 + 20;

      let tMin = -Infinity, tMax = Infinity;
      let nLocal = { x: 0, y: 0 };

      if (Math.abs(ldx) < 1e-6) {
        if (lx < -hw || lx > hw) return;
      } else {
        const tx1 = (-hw - lx) / ldx;
        const tx2 = (hw - lx) / ldx;
        const tNear = Math.min(tx1, tx2);
        const tFar = Math.max(tx1, tx2);
        if (tNear > tMin) {
          tMin = tNear;
          nLocal = { x: tx1 < tx2 ? -1 : 1, y: 0 };
        }
        tMax = Math.min(tMax, tFar);
      }

      if (Math.abs(ldy) < 1e-6) {
        if (ly < -hh || ly > hh) return;
      } else {
        const ty1 = (-hh - ly) / ldy;
        const ty2 = (hh - ly) / ldy;
        const tNear = Math.min(ty1, ty2);
        const tFar = Math.max(ty1, ty2);
        if (tNear > tMin) {
          tMin = tNear;
          nLocal = { x: 0, y: ty1 < ty2 ? -1 : 1 };
        }
        tMax = Math.min(tMax, tFar);
      }

      if (tMax >= Math.max(12, tMin) && tMin > 12 && tMin < bestT) {
        bestT = tMin;
        const c2 = Math.cos(w.angle);
        const s2 = Math.sin(w.angle);
        hitNormal = {
          x: nLocal.x * c2 - nLocal.y * s2,
          y: nLocal.x * s2 + nLocal.y * c2
        };
      }
    });

    const endX = startX + dirX * bestT;
    const endY = startY + dirY * bestT;
    if (!hitNormal) {
      return { endX, endY, bounced: false };
    }
    const dot = dirX * hitNormal.x + dirY * hitNormal.y;
    const rx = dirX - 2 * dot * hitNormal.x;
    const ry = dirY - 2 * dot * hitNormal.y;
    return {
      endX,
      endY,
      bounced: true,
      refX: endX + rx * 86,
      refY: endY + ry * 86
    };
  }

  drawShrinkingSuddenDeathRing(ctx, now) {
    if (!this.climaxTriggered && this.currentRingOutRadius >= RING_OUT_RADIUS) return;
    const safeR = Math.max(120, this.currentRingOutRadius);
    drawComicSuddenDeathRing(ctx, CENTER, ARENA_Y, safeR, STAGE_SIZE, now);
  }

  getOrBuildStageFloorCache() {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
    const theme = this.stageTheme || 'standard';
    const floorImg = this.stageFloorImgs?.[theme] || this.stageFloorImgs?.standard || null;
    const imgReady = Boolean(floorImg && floorImg.complete && floorImg.naturalWidth > 0);
    const cacheKey = `${theme}:${imgReady ? 'img' : 'grad'}`;
    if (this._floorCacheCanvas && this._floorCacheKey === cacheKey) {
      return this._floorCacheCanvas;
    }

    const cvs = this._floorCacheCanvas || document.createElement('canvas');
    if (cvs.width !== STAGE_SIZE || cvs.height !== STAGE_SIZE) {
      cvs.width = STAGE_SIZE;
      cvs.height = STAGE_SIZE;
    }
    const fctx = cvs.getContext('2d');
    fctx.clearRect(0, 0, STAGE_SIZE, STAGE_SIZE);
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';

    const stagePal = this.stageSpec?.palette;
    const outerR = WALL_RADIUS + 23;
    const rimInnerR = WALL_RADIUS - 2;
    const floorR = WALL_RADIUS - 12;

    // 1. 盤面下のやわらかな立体スタジオドロップシャドウ（重い黒ベタではなく自然な奥行き）
    fctx.save();
    const shGrad = fctx.createRadialGradient(CENTER, ARENA_Y + 14, floorR * 0.85, CENTER, ARENA_Y + 14, outerR + 30);
    shGrad.addColorStop(0, 'rgba(8, 4, 24, 0.54)');
    shGrad.addColorStop(0.76, 'rgba(8, 4, 24, 0.34)');
    shGrad.addColorStop(1, 'rgba(8, 4, 24, 0)');
    fctx.fillStyle = shGrad;
    fctx.beginPath();
    fctx.arc(CENTER, ARENA_Y + 14, outerR + 30, 0, Math.PI * 2);
    fctx.fill();
    fctx.restore();

    // 2. 壁・ポール下の土台リムを単色（落ち着いたロイヤルインディゴ）で統一し、壁・ポール・穴の視認性を最大化！
    fctx.save();
    fctx.fillStyle = '#1b133d';
    fctx.beginPath();
    fctx.arc(CENTER, ARENA_Y, outerR + 3, 0, Math.PI * 2);
    fctx.fill();

    // 単色ベースリング（自然な立体ベベル感だけを残し、20色縞による視覚ノイズを完全撤廃）
    const rimBaseGrad = fctx.createRadialGradient(CENTER, ARENA_Y - 14, floorR, CENTER, ARENA_Y, outerR);
    rimBaseGrad.addColorStop(0, '#231a4a');
    rimBaseGrad.addColorStop(0.55, '#2d225c');
    rimBaseGrad.addColorStop(0.88, '#261c50');
    rimBaseGrad.addColorStop(1, '#1d1542');
    fctx.fillStyle = rimBaseGrad;
    fctx.beginPath();
    fctx.arc(CENTER, ARENA_Y, outerR, 0, Math.PI * 2);
    fctx.fill();

    // 外周縁の繊細な1px光沢ハイライト（スタジオ背景から盤面シルエットをすっきり浮き上がらせる）
    fctx.strokeStyle = 'rgba(196, 181, 253, 0.28)';
    fctx.lineWidth = 2.0;
    fctx.beginPath();
    fctx.arc(CENTER, ARENA_Y, outerR - 1, 0, Math.PI * 2);
    fctx.stroke();
    fctx.restore();

    // 3. 高精細ステージ床テクスチャ（木目／氷／石畳）を丸クリップで描画
    fctx.save();
    fctx.beginPath();
    fctx.arc(CENTER, ARENA_Y, floorR, 0, Math.PI * 2);
    fctx.clip();

    if (imgReady) {
      fctx.drawImage(floorImg, CENTER - floorR, ARENA_Y - floorR, floorR * 2, floorR * 2);
    } else {
      const floorGrad = fctx.createRadialGradient(CENTER, ARENA_Y - 30, 40, CENTER, ARENA_Y, floorR);
      const stops = stagePal?.floorStops || ['#fffaf0', '#f6e6c4', '#e7cb93'];
      floorGrad.addColorStop(0, stops[0]);
      floorGrad.addColorStop(0.72, stops[1]);
      floorGrad.addColorStop(1, stops[2]);
      fctx.fillStyle = floorGrad;
      fctx.fillRect(CENTER - floorR, ARENA_Y - floorR, floorR * 2, floorR * 2);
    }

    // 盤面外周の自然な環境オクルージョン（壁際の立体接地感）
    const aoGrad = fctx.createRadialGradient(CENTER, ARENA_Y, floorR - 42, CENTER, ARENA_Y, floorR);
    aoGrad.addColorStop(0, 'rgba(28, 16, 59, 0)');
    aoGrad.addColorStop(0.72, 'rgba(28, 16, 59, 0.06)');
    aoGrad.addColorStop(1, 'rgba(28, 16, 59, 0.22)');
    fctx.fillStyle = aoGrad;
    fctx.fillRect(CENTER - floorR, ARENA_Y - floorR, floorR * 2, floorR * 2);
    // v12.31: 全3ステージ（通常・氷・ゴツゴツ石）とも外周の点線サークル＆キャラ対峙目印線を廃止し、床デザインをスッキリ見せる
    fctx.restore();

    // 盤面内縁の繊細なクリームハイライトライン
    fctx.save();
    fctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    fctx.lineWidth = 2.2;
    fctx.beginPath();
    fctx.arc(CENTER, ARENA_Y, floorR, 0, Math.PI * 2);
    fctx.stroke();
    fctx.restore();

    this._floorCacheCanvas = cvs;
    this._floorCacheKey = cacheKey;
    return cvs;
  }

  drawWallsAndBreachZones(ctx, now) {
    const useRichWalls = !this._legacyStageRender
      && Boolean(this.wallIntactImg && this.wallIntactImg.complete && this.wallIntactImg.naturalWidth > 0)
      && Boolean(this.wallCrackedImg && this.wallCrackedImg.complete && this.wallCrackedImg.naturalWidth > 0);
    const useRichPosts = !this._legacyStageRender
      && Boolean(this.cornerPostImg && this.cornerPostImg.complete && this.cornerPostImg.naturalWidth > 0);

    this.walls.forEach((w) => {
      if (w.hp <= 0) {
        const pulse = 0.62 + 0.34 * Math.sin(now * 0.0085);
        const wx = CENTER + Math.cos(w.theta) * WALL_RADIUS;
        const wy = ARENA_Y + Math.sin(w.theta) * WALL_RADIUS;
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(w.theta + Math.PI / 2);

        if (!this._legacyStageRender) {
          // 立体感のある陥没奈落スロット＋外側への警告シェブロン発光
          const abyssGrad = ctx.createLinearGradient(0, -16, 0, 16);
          abyssGrad.addColorStop(0, 'rgba(10, 6, 26, 0.94)');
          abyssGrad.addColorStop(0.55, 'rgba(26, 14, 56, 0.90)');
          abyssGrad.addColorStop(1, 'rgba(56, 16, 62, 0.88)');
          ctx.fillStyle = abyssGrad;
          ctx.beginPath();
          ctx.roundRect(-108, -16, 216, 32, 14);
          ctx.fill();

          // 内側の微細ハイライトと脈動コーラル警告エッジ
          ctx.strokeStyle = `rgba(255, 77, 136, ${pulse})`;
          ctx.lineWidth = 3.2;
          ctx.stroke();

          // 落下方向（リング外＝-Y方向）を示すソフトな発光シェブロン
          const drift = Math.sin(now * 0.009) * 2.2;
          ctx.strokeStyle = `rgba(255, 224, 71, ${pulse})`;
          ctx.lineWidth = 3.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const ox of [-66, 66]) {
            ctx.beginPath();
            ctx.moveTo(ox - 10, 5 + drift);
            ctx.lineTo(ox, -5 + drift);
            ctx.lineTo(ox + 10, 5 + drift);
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = 'rgba(28, 20, 56, 0.85)';
          ctx.strokeStyle = `rgba(255, 71, 126, ${pulse})`;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(-104, -15, 208, 30, 12);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = `rgba(255, 224, 71, ${pulse})`;
          for (const ox of [-62, 62]) {
            ctx.beginPath();
            ctx.moveTo(ox - 10, 6);
            ctx.lineTo(ox + 10, 6);
            ctx.lineTo(ox, -10);
            ctx.closePath();
            ctx.fill();
          }
        }
        ctx.restore();

        if (w.repairTurns > 0 && !this.climaxTriggered) {
          ctx.save();
          ctx.font = 'bold 14px "M PLUS Rounded 1c", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(26, 16, 56, 0.92)';
          ctx.beginPath(); ctx.roundRect(wx - 48, wy - 13, 96, 26, 13); ctx.fill();
          ctx.strokeStyle = '#ffb703'; ctx.lineWidth = 2.2; ctx.stroke();
          ctx.fillStyle = '#ffe047';
          ctx.fillText(`修復 ${w.repairTurns}T`, wx, wy + 5);
          ctx.restore();
        }
        return;
      }

      ctx.save();
      ctx.translate(w.position.x, w.position.y);
      ctx.rotate(w.angle);
      const halfW = 110, halfH = 14;
      const isCracked = w.hp === 1;

      if (useRichWalls) {
        const wallImg = isCracked ? this.wallCrackedImg : this.wallIntactImg;
        // 盤面への柔らかな接地シャドウ
        ctx.fillStyle = 'rgba(18, 10, 44, 0.28)';
        ctx.beginPath();
        ctx.roundRect(-112, -13, 224, 33, 15);
        ctx.fill();

        // 光沢3Dトイバンパークッション本体（黒縁なし）
        ctx.drawImage(wallImg, -113, -17, 226, 34);

        // 修復された耐久1の仮設壁はほのかな黄金ツヤ脈動で判別しやすく
        if (isCracked && w.isRepaired) {
          const repPulse = 0.14 + 0.12 * Math.sin(now * 0.008);
          ctx.fillStyle = `rgba(255, 224, 71, ${repPulse})`;
          ctx.beginPath();
          ctx.roundRect(-110, -14, 220, 28, 13);
          ctx.fill();
        }
      } else {
        const fillCol = isCracked ? (w.isRepaired ? WALL_REPAIRED_COLOR : WALL_CRACKED_COLOR) : WALL_BASE_COLOR;

        ctx.fillStyle = '#1c103b';
        ctx.beginPath();
        ctx.roundRect(-halfW - 3.5, -halfH - 3.5, (halfW + 3.5) * 2, (halfH + 3.5) * 2, 13);
        ctx.fill();

        ctx.fillStyle = fillCol;
        ctx.beginPath();
        ctx.roundRect(-halfW, -halfH, halfW * 2, halfH * 2, 10);
        ctx.fill();

        ctx.fillStyle = 'rgba(255,255,255,0.44)';
        ctx.beginPath();
        ctx.roundRect(-halfW + 10, -halfH + 3, (halfW - 10) * 2, 5.5, 4);
        ctx.fill();

        if (isCracked) {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const drawCrackSet = (offsetX, offsetY, strokeStyle, width) => {
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(-48 + offsetX, -halfH + offsetY);
            ctx.lineTo(-42 + offsetX, -4 + offsetY);
            ctx.lineTo(-50 + offsetX, 3 + offsetY);
            ctx.lineTo(-40 + offsetX, halfH + offsetY);
            ctx.moveTo(-42 + offsetX, -4 + offsetY);
            ctx.lineTo(-27 + offsetX, -1 + offsetY);
            ctx.lineTo(-20 + offsetX, 6 + offsetY);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(-4 + offsetX, -halfH + offsetY);
            ctx.lineTo(2 + offsetX, -3 + offsetY);
            ctx.lineTo(-6 + offsetX, 6 + offsetY);
            ctx.lineTo(4 + offsetX, halfH + offsetY);
            ctx.moveTo(2 + offsetX, -3 + offsetY);
            ctx.lineTo(14 + offsetX, -7 + offsetY);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(46 + offsetX, -halfH + offsetY);
            ctx.lineTo(39 + offsetX, -2 + offsetY);
            ctx.lineTo(49 + offsetX, 4 + offsetY);
            ctx.lineTo(42 + offsetX, halfH + offsetY);
            ctx.moveTo(39 + offsetX, -2 + offsetY);
            ctx.lineTo(28 + offsetX, 4 + offsetY);
            ctx.stroke();
          };

          drawCrackSet(1.5, 0.8, 'rgba(255, 245, 210, 0.85)', 2.4);
          drawCrackSet(0, 0, '#1c103b', 3.4);

          ctx.fillStyle = '#1c103b';
          for (const [nx, ny, dir] of [[-48, -halfH, 1], [4, halfH, -1], [46, -halfH, 1]]) {
            ctx.beginPath();
            ctx.moveTo(nx - 5, ny);
            ctx.lineTo(nx + 5, ny);
            ctx.lineTo(nx, ny + dir * 6);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
      ctx.restore();
    });

    this.cornerPosts.forEach((cp) => {
      ctx.save();
      ctx.translate(cp.position.x, cp.position.y);
      if (useRichPosts) {
        ctx.fillStyle = 'rgba(18, 10, 44, 0.30)';
        ctx.beginPath(); ctx.arc(0, 2.5, 16.5, 0, Math.PI * 2); ctx.fill();
        ctx.drawImage(this.cornerPostImg, -17, -17, 34, 34);
      } else {
        ctx.fillStyle = '#1c103b';
        ctx.beginPath(); ctx.arc(0, 0, 15.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffe047';
        ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(-3.5, -3.5, 4, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    });
  }

  getSpringScale(bounceAt, now) {
    if (!bounceAt) return 1.0;
    const diff = now - bounceAt;
    if (diff < 0 || diff > 280) return 1.0;
    const t = diff / 1000;
    return 1 + 0.30 * Math.exp(-t * 10) * Math.cos(t * 34);
  }

  getReadyPropImg(key) {
    if (this._legacyStageRender || this._legacyPropsRender) return null;
    const im = this.propImgs?.[key];
    return (im && im.complete && im.naturalWidth > 0) ? im : null;
  }

  drawRandomGimmicks(ctx, now) {
    // 1a. ネバネバもちもち床（ピンククリームのもちもち粘着マット・踏むとムニュッと反応）
    const mochiImg = this.getReadyPropImg('trap_mochi_pad');
    (this.mochiPads || []).forEach((pad) => {
      const sq = pad.squishAt && now >= pad.squishAt && now - pad.squishAt < 260
        ? 1 + 0.14 * Math.sin(((now - pad.squishAt) / 260) * Math.PI)
        : 1.0 + 0.02 * Math.sin(now * 0.0042 + (pad.x || 0) * 0.02);
      const r = pad.r;
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.scale(sq, 2 - sq);

      if (mochiImg) {
        const d = r * 2.34;
        ctx.fillStyle = 'rgba(20, 12, 46, 0.20)';
        ctx.beginPath(); ctx.ellipse(0, 4, r * 1.04, r * 0.98, 0, 0, Math.PI * 2); ctx.fill();
        ctx.drawImage(mochiImg, -d / 2, -d / 2, d, d);
      } else {
        const drawBlob = (rad) => {
          ctx.beginPath();
          const pts = 16;
          for (let i = 0; i <= pts; i++) {
            const a = (i / pts) * Math.PI * 2;
            const wave = 1 + 0.085 * Math.sin(a * 6);
            const bx = Math.cos(a) * rad * wave;
            const by = Math.sin(a) * rad * wave;
            if (i === 0) ctx.moveTo(bx, by);
            else ctx.lineTo(bx, by);
          }
          ctx.closePath();
        };

        ctx.fillStyle = '#1c103b';
        drawBlob(r + 3.5);
        ctx.fill();

        ctx.fillStyle = '#ff85c0';
        drawBlob(r);
        ctx.fill();

        ctx.fillStyle = '#ffc8e3';
        drawBlob(r - 7);
        ctx.fill();

        ctx.fillStyle = '#fff0f7';
        ctx.beginPath(); ctx.arc(0, 0, r * 0.44, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff66b2';
        for (const [dx, dy, dr] of [[-14, 12, 4.5], [16, -9, 3.8], [11, 14, 3.2]]) {
          ctx.beginPath(); ctx.arc(dx, dy, dr, 0, Math.PI * 2); ctx.fill();
        }

        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.beginPath();
        ctx.ellipse(-9, -r * 0.42, 10, 4.8, -0.38, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 1b. ルーレットマス（高精細3Dパーティルーレット盤＋60fps回転矢印！）
    const rouBaseImg = this.getReadyPropImg('trap_roulette_base');
    const rouArrowImg = this.getReadyPropImg('trap_roulette_arrow');
    (this.roulettePads || []).forEach((pad) => {
      const flashAge = pad.launchFlashAt ? (now - pad.launchFlashAt) : 9999;
      const flashBump = (flashAge >= 0 && flashAge < 260)
        ? 1 + 0.20 * Math.sin((flashAge / 260) * Math.PI)
        : 1.0;
      const r = pad.r;
      ctx.save();
      ctx.translate(pad.x, pad.y);
      if (flashBump !== 1.0) ctx.scale(flashBump, flashBump);

      if (rouBaseImg && rouArrowImg) {
        const d = r * 2.28;
        ctx.fillStyle = 'rgba(20, 12, 46, 0.24)';
        ctx.beginPath(); ctx.arc(0, 3.5, r * 1.04, 0, Math.PI * 2); ctx.fill();
        ctx.drawImage(rouBaseImg, -d / 2, -d / 2, d, d);

        ctx.save();
        ctx.rotate(pad.displayAngle || 0);
        const aw = r * 1.62;
        const ah = aw * 0.5;
        // 回転矢印の立体シャドウ（赤いウェッジ上でも針の向きが100%際立つ！）
        ctx.save();
        ctx.globalAlpha = 0.34;
        ctx.translate(0, 3);
        ctx.drawImage(rouArrowImg, -aw * 0.22, -ah * 0.5, aw, ah);
        ctx.restore();
        ctx.drawImage(rouArrowImg, -aw * 0.22, -ah * 0.5, aw, ah);
        ctx.restore();
      } else {
        ctx.fillStyle = '#1c103b';
        ctx.beginPath(); ctx.arc(0, 0, r + 4, 0, Math.PI * 2); ctx.fill();

        const wedgeCols = ['#ff477e', '#ffe047', '#00c8ff', '#2ee6b8'];
        for (let w = 0; w < 8; w++) {
          const a0 = (w * Math.PI) / 4;
          const a1 = ((w + 1) * Math.PI) / 4;
          ctx.fillStyle = wedgeCols[w % wedgeCols.length];
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.arc(0, 0, r, a0, a1);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        ctx.save();
        ctx.rotate(pad.displayAngle || 0);
        ctx.fillStyle = '#ff2442';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.moveTo(r - 4, 0);
        ctx.lineTo(4, -10);
        ctx.lineTo(4, -4);
        ctx.lineTo(-15, -4);
        ctx.lineTo(-15, 4);
        ctx.lineTo(4, 4);
        ctx.lineTo(4, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffe047';
        ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    });

    // 2. ミニ柱（3Dピンボールペグ＋衝突バウンス弾力アニメ！）
    const miniImg = this.getReadyPropImg('trap_mini_pillar');
    this.miniPillars.forEach((p) => {
      const bScale = this.getSpringScale(p.bounceAt, now);
      ctx.save();
      ctx.translate(p.position.x, p.position.y);
      ctx.scale(bScale, bScale);

      if (miniImg) {
        const d = 46;
        ctx.fillStyle = 'rgba(20, 12, 46, 0.25)';
        ctx.beginPath(); ctx.arc(0, 3, 20.5, 0, Math.PI * 2); ctx.fill();
        ctx.drawImage(miniImg, -d / 2, -d / 2, d, d);
      } else {
        ctx.fillStyle = '#1c103b';
        ctx.beginPath(); ctx.arc(0, 0, 21, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#ffb703';
        ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#ffe047';
        ctx.beginPath(); ctx.arc(0, 0, 13.5, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#fffdf0';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        ctx.fillStyle = '#ffb703';
        ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.ellipse(-6, -11, 5.2, 2.8, -0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 3. 星柱・星バンパー（3Dピンボールスターバンパー＋衝突スプリング発光アニメ！）
    const starImg = this.getReadyPropImg('trap_star_bumper');
    this.bumpers.forEach((b) => {
      const bScale = this.getSpringScale(b.bounceAt, now);
      const bounceAge = b.bounceAt ? (now - b.bounceAt) : 9999;
      ctx.save();
      ctx.translate(b.position.x, b.position.y);
      ctx.scale(bScale, bScale);

      if (starImg) {
        const d = 76;
        ctx.fillStyle = 'rgba(20, 12, 46, 0.26)';
        ctx.beginPath(); ctx.arc(0, 4, 34, 0, Math.PI * 2); ctx.fill();
        ctx.drawImage(starImg, -d / 2, -d / 2, d, d);
        if (bounceAge >= 0 && bounceAge < 220) {
          const fp = bounceAge / 220;
          ctx.strokeStyle = `rgba(255, 245, 160, ${(1 - fp) * 0.85})`;
          ctx.lineWidth = 5 * (1 - fp * 0.5);
          ctx.beginPath(); ctx.arc(0, 0, 34 + fp * 16, 0, Math.PI * 2); ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#1c103b';
        ctx.beginPath(); ctx.arc(0, 0, 35, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#ffb703';
        ctx.beginPath(); ctx.arc(0, 0, 31, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#ffe047';
        ctx.beginPath(); ctx.arc(0, 0, 27, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = '#fffdf0';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

        ctx.fillStyle = '#ffd034';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const sr = i % 2 === 0 ? 15.5 : 6.8;
          const sa = -Math.PI / 2 + (i * Math.PI) / 5;
          if (i === 0) ctx.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
          else ctx.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(-12, -21, 8.5, 4.2, -0.45, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 4. 巨大ハリセン（3D蛇腹紙ハリセン・待機時は完全静止・ヒット時のみスパーンと高速回転！）
    const harisenImg = this.getReadyPropImg('trap_harisen');
    this.harisens.forEach((hr) => {
      const swingAge = hr.swingAt ? (now - hr.swingAt) : 9999;
      const isSwinging = swingAge >= 0 && swingAge < 440;
      const swingRot = isSwinging ? Math.sin((swingAge / 440) * Math.PI) * 3.8 : 0;
      const swingPop = isSwinging ? 1 + 0.14 * Math.sin((swingAge / 440) * Math.PI) : 1.0;
      ctx.save();
      ctx.translate(hr.x, hr.y);
      ctx.rotate(hr.restAngle + swingRot);
      if (swingPop !== 1.0) ctx.scale(swingPop, swingPop);

      if (harisenImg) {
        const hw = 88;
        const hh = 66;
        ctx.save();
        ctx.globalAlpha = 0.24;
        ctx.translate(0, 4);
        ctx.drawImage(harisenImg, -hw * 0.30, -hh * 0.5, hw, hh);
        ctx.restore();
        ctx.drawImage(harisenImg, -hw * 0.30, -hh * 0.5, hw, hh);
      } else {
        ctx.fillStyle = '#ff2a5f';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(-14, -5, 16, 10, 4); ctx.fill(); ctx.stroke();

        ctx.fillStyle = '#fffdf5';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(46, -21);
        ctx.lineTo(46, 21);
        ctx.lineTo(0, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#d4a373';
        ctx.lineWidth = 2;
        for (const fy of [-11, 0, 11]) {
          ctx.beginPath(); ctx.moveTo(3, fy * 0.35); ctx.lineTo(43, fy); ctx.stroke();
        }
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    });
  }

  drawStageItem(ctx, now) {
    if (!this.activeItems || this.activeItems.length === 0) return;
    this.activeItems.forEach((it, itemIdx) => {
      if (!it) return;
      const meta = ITEM_TYPES.find((t) => t.id === it.typeId) || ITEM_TYPES[0];
      const phase = itemIdx * 1.55;
      const bobNorm = Math.sin(now * 0.006 + phase);
      const bob = bobNorm * 5.2;
      const boxR = it.r;
      const itemKey = `item_${it.typeId}`;
      const itemImg = this.getReadyPropImg(itemKey);

      if (itemImg) {
        ctx.save();
        ctx.translate(it.x, it.y);
        const shScale = 1.0 - bobNorm * 0.11;
        const haloPulse = 0.24 + 0.14 * Math.sin(now * 0.009 + phase);
        ctx.fillStyle = meta.color;
        ctx.globalAlpha = haloPulse;
        ctx.beginPath();
        ctx.ellipse(0, boxR * 0.88, boxR * 1.15 * shScale, boxR * 0.42 * shScale, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.28;
        ctx.fillStyle = '#180d38';
        ctx.beginPath();
        ctx.ellipse(0, boxR * 0.90, boxR * 0.86 * shScale, boxR * 0.30 * shScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.translate(it.x, it.y + bob);
        const sway = Math.sin(now * 0.0045 + phase) * 0.06;
        const spPulse = it.typeId === 'sp_max' ? (1 + 0.06 * Math.sin(now * 0.013 + phase)) : 1.0;
        ctx.rotate(sway);
        ctx.scale(spPulse, spPulse);
        if (it.typeId === 'turbo') {
          const tw = boxR * 3.24;
          const th = boxR * 2.43;
          ctx.drawImage(itemImg, -tw / 2, -th / 2, tw, th);
        } else {
          const sz = boxR * 2.34;
          ctx.drawImage(itemImg, -sz / 2, -sz / 2, sz, sz);
        }
        ctx.restore();
        return;
      }

      ctx.save();
      ctx.translate(it.x, it.y + bob);

      if (it.typeId === 'turbo') {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3;
        for (const dir of [-1, 1]) {
          ctx.save();
          ctx.scale(dir, 1);
          ctx.beginPath();
          ctx.moveTo(22, -4);
          ctx.quadraticCurveTo(44, -20, 46, -6);
          ctx.quadraticCurveTo(38, 2, 42, 6);
          ctx.quadraticCurveTo(32, 12, 22, 8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.fillStyle = '#1c103b';
      ctx.beginPath(); ctx.roundRect(-boxR - 3, -boxR - 1, (boxR + 3) * 2, (boxR + 3) * 2, 18); ctx.fill();

      ctx.fillStyle = meta.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(-boxR, -boxR, boxR * 2, boxR * 2, 15); ctx.fill(); ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
      ctx.beginPath(); ctx.roundRect(-boxR + 5, -boxR + 4, (boxR - 5) * 2, 14, 8); ctx.fill();

      if (it.typeId === 'bunshin') {
        for (const [ox, col] of [[-11, '#ffffff'], [10, '#ffe047']]) {
          ctx.fillStyle = col;
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.arc(ox, -9, 6.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.beginPath(); ctx.roundRect(ox - 7.5, -1, 15, 13, 5); ctx.fill(); ctx.stroke();
        }
        ctx.font = '900 13px Lilita One, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3.8;
        ctx.fillStyle = '#ffe047';
        ctx.strokeText('×2', 0, 17);
        ctx.fillText('×2', 0, 17);
      } else if (it.typeId === 'big') {
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 6, 17, 14, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -11, 7.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        for (const sx of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(sx * 14, 6);
          ctx.lineTo(sx * 23, 6);
          ctx.moveTo(sx * 19, 1);
          ctx.lineTo(sx * 23, 6);
          ctx.lineTo(sx * 19, 11);
          ctx.stroke();
        }
      } else if (it.typeId === 'sp_max') {
        const spPulse = 1 + 0.08 * Math.sin(now * 0.015);
        ctx.save();
        ctx.scale(spPulse, spPulse);
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        for (let k = 0; k < 16; k++) {
          const sr = k % 2 === 0 ? 22 : 11;
          const sa = (k * Math.PI) / 8 + now * 0.0025;
          if (k === 0) ctx.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
          else ctx.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.font = '900 15px Lilita One, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#1c103b';
        ctx.fillStyle = '#ff2442';
        ctx.strokeText('SP', 0, 1);
        ctx.fillText('SP', 0, 1);
        ctx.restore();
      } else if (it.typeId === 'turbo') {
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(5, -21);
        ctx.lineTo(-13, 3);
        ctx.lineTo(-1, 3);
        ctx.lineTo(-6, 21);
        ctx.lineTo(14, -4);
        ctx.lineTo(2, -4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = '#ff477e';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, 18);
        ctx.bezierCurveTo(-24, 3, -24, -15, -10, -15);
        ctx.bezierCurveTo(-3, -15, 0, -8, 0, -8);
        ctx.bezierCurveTo(0, -8, 3, -15, 10, -15);
        ctx.bezierCurveTo(24, -15, 24, 3, 0, 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.roundRect(-3.5, -8, 7, 16, 2);
        ctx.roundRect(-8, -3.5, 16, 7, 2);
        ctx.fill();
      }
      ctx.restore();
    });
  }

  /**
   * v15.8 反射対象ハイライト（壁・星バンパー・ミニ柱・角ポール）＋ 壁破壊＆穴落下危険ガイド描画
   */
  drawAimTargetHighlights(ctx, traj, now) {
    if (!traj) return;
    const appSt = getAppSettings();
    const pulse = appSt.reduceFlash ? 0.5 : (0.5 + 0.5 * Math.sin(now * 0.014));
    const placedBadges = [];
    const drawSmartPill = (rawX, rawY, text, bgCol, textCol, borderCol = '#ffffff', minW = 104) => {
      ctx.save();
      ctx.font = '900 15px "M PLUS Rounded 1c", sans-serif';
      const w = Math.max(minW, Math.min(172, ctx.measureText(text).width + 26));
      const h = 30;
      let bx = Math.max(100, Math.min(STAGE_SIZE - 100, rawX));
      let by = Math.max(138, Math.min(STAGE_SIZE - 56, rawY));
      // 既存バッジと絶対被らないよう縦方向へ自動退避（要素干渉ゼロ！）
      for (const prev of placedBadges) {
        if (Math.abs(bx - prev.x) < (w + prev.w) * 0.5 + 10 && Math.abs(by - prev.y) < 34) {
          by = by < ARENA_Y ? (prev.y + 36) : (prev.y - 36);
          by = Math.max(138, Math.min(STAGE_SIZE - 56, by));
        }
      }
      placedBadges.push({ x: bx, y: by, w, h });
      ctx.shadowColor = 'rgba(16, 8, 40, 0.50)';
      ctx.shadowBlur = 9;
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.roundRect(bx - w / 2, by - h / 2, w, h, h / 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = textCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx, by + 0.5, w - 14);
      ctx.restore();
    };

    // 1. 反射対象（壁・星バンパー・ミニ柱・角ポール）の鮮やかな輪郭ハイライト！
    const targets = Array.isArray(traj.highlightTargets) ? traj.highlightTargets : [];
    for (const ht of targets) {
      if (!ht || !ht.ref) continue;
      if (ht.kind === 'wall') {
        const w = ht.ref;
        const isBreak = ht.outcome === 'wall_break';
        const glowCol = isBreak ? '#ff3b1f' : (ht.bounceIdx >= 2 ? '#ff5e9c' : '#ffe047');
        const fillAlpha = isBreak ? (0.28 + pulse * 0.22) : (0.24 + pulse * 0.18);
        const segLen = (w.segLen || 230) + 14;
        const segThick = (w.segThick || 28) + 14;

        ctx.save();
        ctx.translate(w.position.x, w.position.y);
        ctx.rotate(w.angle);
        if (!appSt.reduceFlash) {
          ctx.shadowColor = glowCol;
          ctx.shadowBlur = 16 + pulse * 10;
        }
        ctx.fillStyle = isBreak
          ? `rgba(255, 59, 31, ${fillAlpha.toFixed(2)})`
          : (ht.bounceIdx >= 2
            ? `rgba(255, 94, 156, ${fillAlpha.toFixed(2)})`
            : `rgba(255, 224, 71, ${fillAlpha.toFixed(2)})`);
        ctx.strokeStyle = glowCol;
        ctx.lineWidth = isBreak ? (5.6 + pulse * 1.6) : (5.4 + pulse * 1.4);
        ctx.beginPath();
        ctx.roundRect(-segLen / 2, -segThick / 2, segLen, segThick, segThick / 2);
        ctx.fill();
        ctx.stroke();

        // 内側白ハイライトライン（くっきり視認！）
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.roundRect(-(segLen - 8) / 2, -(segThick - 8) / 2, segLen - 8, segThick - 8, (segThick - 8) / 2);
        ctx.stroke();
        ctx.restore();

        // 壁破壊予告ピル（壁から土俵中心方向へ74px寄せて壁本体と完全非重複！）
        if (isBreak) {
          const inX = Math.cos(w.theta);
          const inY = Math.sin(w.theta);
          const px = w.position.x - inX * 74;
          const py = w.position.y - inY * 74;
          drawSmartPill(px, py, t('💥 壁破壊!', '💥 WALL BREAK!'), '#ea580c', '#fffbeb', '#ffffff', 112);
        }
      } else {
        // 星バンパー / ミニ柱 / 角ポール の円形ターゲットロック・ハイライト！
        const obj = ht.ref;
        const baseR = ht.kind === 'bumper' ? 31 : (ht.kind === 'pillar' ? 17 : 14);
        const ringR = baseR + 7 + pulse * 4;
        const col = ht.bounceIdx >= 2 ? '#ff5e9c' : '#ffe047';

        ctx.save();
        ctx.translate(obj.position.x, obj.position.y);
        if (!appSt.reduceFlash) {
          ctx.shadowColor = col;
          ctx.shadowBlur = 12 + pulse * 8;
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(0, 0, baseR + 3, 0, Math.PI * 2);
        ctx.stroke();

        // 4方向ロックオン目盛り（どのバンパー／柱／角ポールに当たるか一目で判明！）
        ctx.strokeStyle = col;
        ctx.lineWidth = 3.2;
        const tick0 = ringR + 2;
        const tick1 = ringR + 9;
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * tick0, Math.sin(a) * tick0);
          ctx.lineTo(Math.cos(a) * tick1, Math.sin(a) * tick1);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 2. 壁を越えて穴から場外落下する危険ルート予告！（⚠ 落下キケン!）
    if (traj.wentRingOut && traj.ringOutPoint) {
      const rp = traj.ringOutPoint;
      const holeAng = traj.exitHoleWall ? traj.exitHoleWall.theta : rp.angle;
      const halfArc = 0.28;

      ctx.save();
      if (!appSt.reduceFlash) {
        ctx.shadowColor = '#ff1e42';
        ctx.shadowBlur = 16 + pulse * 10;
      }
      ctx.strokeStyle = `rgba(255, 30, 66, ${(0.72 + pulse * 0.28).toFixed(2)})`;
      ctx.lineWidth = 10 + pulse * 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(CENTER, ARENA_Y, WALL_RADIUS + 4, holeAng - halfArc, holeAng + halfArc);
      ctx.stroke();

      // 外向きの赤警告シェブロン（>>> 落ちる方向を直感表示！）
      ctx.shadowBlur = 0;
      ctx.translate(rp.x, rp.y);
      ctx.rotate(rp.angle);
      const slide = appSt.reduceFlash ? 0 : ((now * 0.03) % 14);
      ctx.strokeStyle = '#ff1e42';
      ctx.lineWidth = 4.2;
      for (let c = 0; c < 2; c++) {
        const ox = 8 + c * 13 + slide * 0.55;
        ctx.beginPath();
        ctx.moveTo(ox - 7, -11);
        ctx.lineTo(ox + 4, 0);
        ctx.lineTo(ox - 7, 11);
        ctx.stroke();
      }
      ctx.restore();

      const warnX = rp.x - Math.cos(rp.angle) * 82;
      const warnY = rp.y - Math.sin(rp.angle) * 82;
      drawSmartPill(warnX, warnY, t('⚠ 落下キケン!', '⚠ DROP RISK!'), '#e11d48', '#fffbeb', '#ffe047', 128);
    }

    // 3. BANK HIT! / DOUBLE BANK! 予告ピル（反射後に敵に当たる時のみ表示！）
    if (traj.isBankBounce && traj.bankHitsOpp && traj.hitPoint) {
      const lbl = (traj.bankCountOnOpp || 1) >= 2 ? '★★ DOUBLE BANK!' : '★ BANK HIT!';
      const bx = traj.hitPoint.x;
      const by = traj.hitPoint.y - 36;
      drawSmartPill(bx, by, lbl, '#e11d48', '#ffe047', '#ffffff', (traj.bankCountOnOpp || 1) >= 2 ? 158 : 122);
    }
  }

  /**
   * どこでも引っ張りスリングUI（広域微調整対応・立体光沢モダンガイド＋中心戻しキャンセル）
   */
  drawClampedSlingshotUI(ctx, now) {
    if (!this.dragging || !this.activeDragBody) return;
    const me = this.activeDragBody;
    const rawDx = this.dragAnchor.x - this.dragPos.x;
    const rawDy = this.dragAnchor.y - this.dragPos.y;
    const rawDist = Math.hypot(rawDx, rawDy);
    const isCancelZone = rawDist < CANCEL_PULL_DIST;
    const visualPullDist = Math.min(DRAG_MAX_DIST, rawDist);
    const clampedDist = this.mapDragDistToShotPull(rawDist);
    const ratio = isCancelZone ? 0 : Math.max(0, Math.min(1, clampedDist / MAX_PULL_DIST));

    ctx.save();
    const anchorPulse = 1 + 0.06 * Math.sin(now * 0.012);
    const isSpArmedReady = Boolean(me.spArmed && this.getSpRemainingUses(me) > 0 && (me.spGauge || 0) >= 100);
    const pullLineCol = isCancelZone
      ? '#94a3b8'
      : (isSpArmedReady
        ? '#ff2a78'
        : (ratio >= 0.94 ? '#ff2442' : ratio >= 0.45 ? '#ff9f1c' : '#0ea5e9'));

    const fieldRgb = isCancelZone
      ? '148, 163, 184'
      : (isSpArmedReady
        ? '255, 42, 120'
        : (ratio >= 0.94 ? '255, 36, 66' : ratio >= 0.45 ? '255, 159, 28' : '14, 165, 233'));

    // 0) 広域微調整対応（DRAG_MAX_DIST）の柔らかな透過フィールド円＆25%/50%/75%微調整メモリリング
    const fieldGrad = ctx.createRadialGradient(
      this.dragAnchor.x, this.dragAnchor.y, CANCEL_PULL_DIST * 0.5,
      this.dragAnchor.x, this.dragAnchor.y, DRAG_MAX_DIST
    );
    fieldGrad.addColorStop(0, 'rgba(28, 16, 59, 0.12)');
    fieldGrad.addColorStop(0.70, `rgba(${fieldRgb}, 0.12)`);
    fieldGrad.addColorStop(1, `rgba(${fieldRgb}, 0.22)`);
    ctx.fillStyle = fieldGrad;
    ctx.beginPath();
    ctx.arc(this.dragAnchor.x, this.dragAnchor.y, DRAG_MAX_DIST, 0, Math.PI * 2);
    ctx.fill();

    // 25%・50%・75% の繊細な同心メモリ点線（数mmの弱ショット距離が直感的に分かる！）
    for (const frac of [0.25, 0.50, 0.75]) {
      const mr = CANCEL_PULL_DIST + (DRAG_MAX_DIST - CANCEL_PULL_DIST) * frac;
      ctx.strokeStyle = frac === 0.50 ? 'rgba(255, 255, 255, 0.44)' : 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = frac === 0.50 ? 1.8 : 1.2;
      ctx.setLineDash(frac === 0.50 ? [5, 6] : [3, 7]);
      ctx.beginPath();
      ctx.arc(this.dragAnchor.x, this.dragAnchor.y, mr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // 外周MAX範囲リング（ソフト光彩＋繊細リム）
    ctx.save();
    ctx.shadowColor = `rgba(${fieldRgb}, 0.55)`;
    ctx.shadowBlur = 8;
    ctx.strokeStyle = `rgba(${fieldRgb}, 0.82)`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(this.dragAnchor.x, this.dragAnchor.y, DRAG_MAX_DIST, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 1) 起点キャンセルリング＆立体ターゲットアンカー
    ctx.strokeStyle = isCancelZone ? 'rgba(255, 71, 126, 0.92)' : 'rgba(255, 255, 255, 0.80)';
    ctx.lineWidth = isCancelZone ? 3.0 : 2.0;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(this.dragAnchor.x, this.dragAnchor.y, CANCEL_PULL_DIST * anchorPulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.save();
    ctx.shadowColor = 'rgba(20, 12, 48, 0.35)';
    ctx.shadowBlur = 6;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(this.dragAnchor.x, this.dragAnchor.y, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pullLineCol;
    ctx.beginPath();
    ctx.arc(this.dragAnchor.x, this.dragAnchor.y, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2) 起点 → 引っ張り先端の立体光沢ガイドライン＋3Dオーブノブ＆ロイヤルインディゴ％ピル
    if (!isCancelZone) {
      const aAng = Math.atan2(rawDy, rawDx);
      const fx = this.dragAnchor.x - Math.cos(aAng) * visualPullDist;
      const fy = this.dragAnchor.y - Math.sin(aAng) * visualPullDist;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(20, 12, 48, 0.36)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 8.5;
      ctx.beginPath(); ctx.moveTo(this.dragAnchor.x, this.dragAnchor.y); ctx.lineTo(fx, fy); ctx.stroke();

      const lineGrad = ctx.createLinearGradient(this.dragAnchor.x, this.dragAnchor.y, fx, fy);
      lineGrad.addColorStop(0, '#ffffff');
      lineGrad.addColorStop(0.35, pullLineCol);
      lineGrad.addColorStop(1, pullLineCol);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 4.6;
      ctx.beginPath(); ctx.moveTo(this.dragAnchor.x, this.dragAnchor.y); ctx.lineTo(fx, fy); ctx.stroke();

      // 立体3Dオーブハンドルノブ
      const knobGrad = ctx.createRadialGradient(fx - 4, fy - 4, 2, fx, fy, 14);
      knobGrad.addColorStop(0, '#ffffff');
      knobGrad.addColorStop(0.35, pullLineCol);
      knobGrad.addColorStop(1, '#1c103b');
      ctx.shadowColor = 'rgba(16, 8, 40, 0.42)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = knobGrad;
      ctx.beginPath(); ctx.arc(fx, fy, 13.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();

      // ロイヤルインディゴ×光沢枠のパワー％ピル（1%刻みの微調整がハッキリ読める！）
      const dispPct = Math.max(1, Math.min(100, Math.round(ratio * 100)));
      const pctLabel = ratio >= 0.96 ? 'MAX!!' : `${dispPct}%`;
      const pillX = Math.max(54, Math.min(STAGE_SIZE - 54, this.dragAnchor.x));
      const pillY = Math.max(36, this.dragAnchor.y - 30);
      ctx.save();
      ctx.shadowColor = 'rgba(12, 6, 36, 0.42)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = 'rgba(30, 20, 68, 0.92)';
      ctx.beginPath(); ctx.roundRect(pillX - 36, pillY - 14, 72, 28, 14); ctx.fill();
      ctx.strokeStyle = ratio >= 0.96 ? '#ffe047' : pullLineCol;
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.font = '900 13px "Lilita One", "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = ratio >= 0.96 ? '#ffe047' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pctLabel, pillX, pillY + 0.5);
      ctx.restore();
    }
    ctx.restore();

    // 中心へ指を戻した時の明確な「✕ キャンセル」バッジ（頭上の名前と被らないようキャラの下に表示！）
    if (isCancelZone) {
      if (this.dragPeakDist >= MIN_PULL_DIST) {
        const cancelY = Math.min(STAGE_SIZE - 26, me.position.y + 78);
        const cancelX = Math.max(88, Math.min(STAGE_SIZE - 88, me.position.x));
        ctx.save();
        ctx.translate(cancelX, cancelY);
        ctx.fillStyle = '#1c103b';
        ctx.beginPath(); ctx.roundRect(-78, -18, 156, 36, 18); ctx.fill();
        ctx.strokeStyle = '#ff477e';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.font = 'bold 15px "M PLUS Rounded 1c", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText('✕ ショットキャンセル', 0, 5);
        ctx.restore();
      }
      return;
    }

    // 同端末2Pの同時発射モードでは、相手に位置バレしないようパワー量だけ表示して角度を隠す！
    if (this.turnMode === 'simul' && this.isLocal2P) {
      ctx.save();
      ctx.translate(me.position.x, me.position.y - 78);
      ctx.fillStyle = '#1c103b';
      ctx.beginPath(); ctx.roundRect(-84, -18, 168, 36, 18); ctx.fill();
      ctx.strokeStyle = '#ffe047'; ctx.lineWidth = 3; ctx.stroke();
      ctx.font = 'bold 14px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#ffe047';
      ctx.textAlign = 'center';
      ctx.fillText(`秘密ロック ${Math.round(ratio * 100)}% (離して決定)`, 0, 5);
      ctx.restore();
      return;
    }

    const ang = Math.atan2(rawDy, rawDx);
    const dirX = Math.cos(ang);
    const dirY = Math.sin(ang);
    const pullX = me.position.x - dirX * clampedDist;
    const pullY = me.position.y - dirY * clampedDist;
    const isSp = Boolean(me.spArmed && this.getSpRemainingUses(me) > 0 && (me.spGauge || 0) >= 100);
    const arrowCol = isSp ? '#ff0055' : (ratio >= 0.94 ? '#ff2442' : ratio >= 0.45 ? '#ff9f1c' : '#00b4ff');

    // 1. Matter.js実物理シャドウシミュレーションによる完全一致・反射予測ガイド線！（3段階パワー色分け）
    const traj = this.simulateShotTrajectory(me, rawDx, rawDy, clampedDist, isSp);
    // 反射対象ハイライト（壁・星バンパー・ミニ柱・角ポール）＆壁破壊／穴落下警告をガイド直下へ描画！
    this.drawAimTargetHighlights(ctx, traj, now);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([9, 9]);
    ctx.lineDashOffset = -(now * 0.045) % 18;
    ctx.strokeStyle = traj.wentRingOut && !traj.bounced
      ? 'rgba(255, 30, 66, 0.90)'
      : isSp
        ? 'rgba(255, 0, 85, 0.85)'
        : ratio >= 0.94
          ? 'rgba(255, 36, 66, 0.78)'
          : ratio >= 0.45
            ? 'rgba(230, 120, 0, 0.74)'
            : 'rgba(0, 136, 224, 0.74)';
    ctx.lineWidth = ratio >= 0.94 ? 5.0 : 4.4;
    if (traj.isSpeedSp && Array.isArray(traj.speedSegments)) {
      const segColors = ['rgba(0, 195, 255, 0.90)', 'rgba(0, 240, 255, 0.96)', 'rgba(255, 71, 214, 0.95)'];
      traj.speedSegments.forEach((pts, sIdx) => {
        if (!pts || pts.length < 2) return;
        ctx.strokeStyle = segColors[Math.min(sIdx, segColors.length - 1)];
        ctx.lineWidth = sIdx === 0 ? 4.8 : 5.4;
        ctx.setLineDash(sIdx === 0 ? [10, 8] : [14, 7]);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);
      if (Array.isArray(traj.speedBouncePoints)) {
        traj.speedBouncePoints.forEach((bp, bIdx) => {
          const col = bIdx === 0 ? '#00f0ff' : '#ff47d6';
          ctx.fillStyle = col;
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, 9.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.font = 'bold 11px "M PLUS Rounded 1c", sans-serif';
          ctx.fillStyle = '#1c103b';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(bIdx + 1), bp.x, bp.y + 0.5);
        });
      }
      if (traj.speedOppHitPoint) {
        const hp = traj.speedOppHitPoint;
        ctx.strokeStyle = '#ff2a5f';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(hp.x, hp.y, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(hp.x - 22, hp.y); ctx.lineTo(hp.x - 9, hp.y);
        ctx.moveTo(hp.x + 9, hp.y); ctx.lineTo(hp.x + 22, hp.y);
        ctx.moveTo(hp.x, hp.y - 22); ctx.lineTo(hp.x, hp.y - 9);
        ctx.moveTo(hp.x, hp.y + 9); ctx.lineTo(hp.x, hp.y + 22);
        ctx.stroke();
      }
    } else {
      if (traj.prePoints.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(traj.prePoints[0].x, traj.prePoints[0].y);
        for (let i = 1; i < traj.prePoints.length; i++) {
          ctx.lineTo(traj.prePoints[i].x, traj.prePoints[i].y);
        }
        ctx.stroke();
      }

      if (traj.bounced && traj.hitPoint && traj.postPoints.length >= 2) {
        const isBankGold = Boolean(traj.isBankBounce && !isSp);
        const segs = (isBankGold && Array.isArray(traj.bankSegments) && traj.bankSegments.length > 0)
          ? traj.bankSegments
          : [traj.postPoints];
        segs.forEach((pts, sIdx) => {
          if (!pts || pts.length < 2) return;
          const isDangerTail = Boolean(traj.wentRingOut && sIdx === segs.length - 1);
          if (isDangerTail) {
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 30, 66, 0.92)';
            ctx.lineWidth = 5.4;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
            ctx.restore();
          } else if (isBankGold) {
            // v15.7/v15.8 BANK狙いガイド：1バウンド＝ゴールド、2バウンド＝虹ピンクゴールド二重ライン！
            ctx.save();
            ctx.strokeStyle = sIdx >= 1 ? 'rgba(255, 94, 156, 0.58)' : 'rgba(245, 158, 11, 0.55)';
            ctx.lineWidth = 8.5;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
            ctx.strokeStyle = sIdx >= 1 ? '#ff70a6' : (traj.bankHitsOpp ? '#ffe047' : '#fbbf24');
            ctx.lineWidth = 4.6;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
            ctx.restore();
          } else {
            ctx.strokeStyle = '#ff2a5f';
            ctx.lineWidth = 4.2;
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.stroke();
          }
        });
        ctx.setLineDash([]);

        // 反射点マーカー（1バウンド目＝金、2バウンド目＝ピンク金、壁破壊時は赤枠！）
        const ptsToMark = (Array.isArray(traj.bankBouncePoints) && traj.bankBouncePoints.length > 0)
          ? traj.bankBouncePoints
          : [{ x: traj.hitPoint.x, y: traj.hitPoint.y, bounceIdx: 1, outcome: 'bounce_safe' }];
        ptsToMark.forEach((bp) => {
          const isBrk = bp.outcome === 'wall_break';
          ctx.fillStyle = isBrk ? '#ff4d00' : (bp.bounceIdx >= 2 ? '#ff5e9c' : '#ffe047');
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(bp.x, bp.y, isBankGold ? 9.5 : 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (isBankGold && ptsToMark.length >= 2) {
            ctx.font = '900 10.5px "M PLUS Rounded 1c", sans-serif';
            ctx.fillStyle = '#1c103b';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(bp.bounceIdx), bp.x, bp.y + 0.5);
          }
        });
      }
    }
    ctx.restore();

    // 2. スリングゴムひも ＆ 前方パワー矢印
    ctx.save();
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(me.position.x, me.position.y); ctx.lineTo(pullX, pullY); ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(me.position.x, me.position.y); ctx.lineTo(pullX, pullY); ctx.stroke();

    ctx.fillStyle = arrowCol;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(pullX, pullY, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    const aimLen = 40 + ratio * 102;
    const tipX = me.position.x + dirX * aimLen;
    const tipY = me.position.y + dirY * aimLen;

    ctx.translate(me.position.x, me.position.y);
    ctx.rotate(ang);

    ctx.fillStyle = arrowCol;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(16, -8);
    ctx.lineTo(aimLen - 24, -11);
    ctx.lineTo(aimLen - 24, -22);
    ctx.lineTo(aimLen, 0);
    ctx.lineTo(aimLen - 24, 22);
    ctx.lineTo(aimLen - 24, 11);
    ctx.lineTo(16, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 3段階パワー表記（弱 / 中 / MAX POWER! / SP MAX SMASH!!）を矢印先端へスッキリ表示
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;
    ctx.font = (isSp || ratio >= 0.94)
      ? 'bold 18px Lilita One, sans-serif'
      : 'bold 14px "M PLUS Rounded 1c", sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = (isSp || ratio >= 0.94) ? 5 : 4;
    ctx.fillStyle = isSp ? '#ff3864' : (ratio >= 0.94 ? '#ffe047' : ratio >= 0.45 ? '#ffd166' : '#7ae7ff');
    const powerPct = Math.round(Math.pow(ratio, 1.24) * 100);
    const pTxt = isSp
      ? 'SP MAX SMASH!!'
      : ratio >= 0.94
        ? 'MAX POWER!'
        : ratio >= 0.45
          ? `中パワー ${powerPct}%`
          : `微調整 ${powerPct}%`;
    const safeTipX = Math.max(95, Math.min(STAGE_SIZE - 95, tipX + dirX * 18));
    const safeTipY = Math.max(132, Math.min(STAGE_SIZE - 22, tipY + (dirY < 0 ? -20 : 26)));
    ctx.strokeText(pTxt, safeTipX, safeTipY);
    ctx.fillText(pTxt, safeTipX, safeTipY);
    ctx.restore();
  }

  drawWinStar(ctx, x, y, won, outerR = 12) {
    ctx.save();
    ctx.translate(x, y);
    const innerR = outerR * 0.50;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();

    if (won) {
      // 獲得済み：細い白縁を外側に描き、上から鮮烈な黄色グラデを塗って黄色がパッと目立つように！
      ctx.save();
      ctx.shadowColor = '#ffe047';
      ctx.shadowBlur = Math.max(5, outerR * 0.85);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2.0, outerR * 0.24);
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      const yGrad = ctx.createLinearGradient(0, -outerR, 0, outerR);
      yGrad.addColorStop(0, '#fff98a');
      yGrad.addColorStop(0.5, '#ffe01b');
      yGrad.addColorStop(1, '#ffb000');
      ctx.fillStyle = yGrad;
      ctx.fill();
    } else {
      // 未獲得：濃い半透明ダーク＋細い白枠で獲得済み黄色スターとのコントラストを最大化！
      ctx.fillStyle = 'rgba(18, 10, 46, 0.50)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = Math.max(1.2, outerR * 0.13);
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * 改良版HUD：PC＆スマホ実画面サイズに最適化された大迫力＆完全非干渉ベクターHUD！
   * （ガビガビしない高精細ベクター＋細い白縁取りで、名前・黄色☆・SPゲージ・ROUNDがくっきり！）
   */
  drawArcadeHUD(ctx, layout) {
    const is100 = this.chaosMode === 'hundred_slash';
    const isRaid = this.chaosMode === 'boss_raid';
    const hideNewScoreYet = Boolean(this.koSequence && !this.koSequence.respawnInitialized && !this.koSequence.scorePopped);
    const dispP1Wins = hideNewScoreYet ? this.koSequence.prevP1Wins : this.p1Wins;
    const dispP2Wins = hideNewScoreYet ? this.koSequence.prevP2Wins : this.p2Wins;
    const nowMs = performance.now();

    const drawPlayerCard = (isLeft, nameStr, wins, body, box) => {
      const spRem = this.getSpRemainingUses(body);
      const spExhausted = spRem <= 0;
      const spVal = spExhausted ? 0 : Math.max(0, Math.min(100, Math.round(body?.spGauge || 0)));
      const isSpMax = !spExhausted && spVal >= 100;

      const wx = box.x;
      const wy = box.y;
      const ww = box.w;
      const wh = box.h;
      const thinWhite = Math.max(1.6, Math.min(2.6, wh * 0.024));

      // 斜めウィング4隅の座標（1P左 / 2P右で完全対称！）
      const wingPts = isLeft
        ? [
            [wx + ww * 0.015, wy + wh * 0.04],
            [wx + ww * 0.995, wy + wh * 0.11],
            [wx + ww * 0.925, wy + wh * 0.91],
            [wx + ww * 0.055, wy + wh * 0.96]
          ]
        : [
            [wx + ww * 0.005, wy + wh * 0.11],
            [wx + ww * 0.985, wy + wh * 0.04],
            [wx + ww * 0.945, wy + wh * 0.96],
            [wx + ww * 0.075, wy + wh * 0.91]
          ];

      const tracePoly = (pts) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
      };

      const useRichHud = !this._legacyHudRender && !this._legacyStageRender;

      ctx.save();
      // 1. 高精細3D光沢ウィングパネル本体（Phase 4：滑らかな光沢ベベル＆濃紺リム＋白内縁で立体トイ仕上げ！）
      ctx.save();
      ctx.shadowColor = isSpMax ? 'rgba(255, 224, 71, 0.85)' : 'rgba(8, 4, 24, 0.50)';
      ctx.shadowBlur = isSpMax ? (18 + Math.sin(nowMs * 0.016) * 5) : 12;
      ctx.shadowOffsetY = isSpMax ? 0 : 4;
      tracePoly(wingPts);
      const wingGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      if (isLeft) {
        wingGrad.addColorStop(0, useRichHud ? '#56e6ff' : '#4be4ff');
        wingGrad.addColorStop(0.48, useRichHud ? '#0ea5e9' : '#09a8ff');
        wingGrad.addColorStop(1, useRichHud ? '#0369a1' : '#0075e6');
      } else {
        wingGrad.addColorStop(0, useRichHud ? '#ff7ec4' : '#ff77bd');
        wingGrad.addColorStop(0.48, useRichHud ? '#f43f8e' : '#ff2d84');
        wingGrad.addColorStop(1, useRichHud ? '#be125c' : '#d90b60');
      }
      ctx.fillStyle = wingGrad;
      ctx.fill();
      ctx.restore();

      // ウィング内側クリップ：商用3Dガラス光沢ハイライト＆下部シェード（旧ドット網点を廃止してスッキリ高級感！）
      ctx.save();
      tracePoly(wingPts);
      ctx.clip();
      if (useRichHud) {
        const glossGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh * 0.44);
        glossGrad.addColorStop(0, 'rgba(255, 255, 255, 0.40)');
        glossGrad.addColorStop(0.65, 'rgba(255, 255, 255, 0.14)');
        glossGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glossGrad;
        ctx.fillRect(wx, wy, ww, wh * 0.44);

        // 下端の柔らかな立体厚みシェード
        const botGrad = ctx.createLinearGradient(wx, wy + wh * 0.72, wx, wy + wh);
        botGrad.addColorStop(0, 'rgba(20, 10, 48, 0)');
        botGrad.addColorStop(1, 'rgba(20, 10, 48, 0.28)');
        ctx.fillStyle = botGrad;
        ctx.fillRect(wx, wy + wh * 0.72, ww, wh * 0.28);
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(wx, wy, ww, wh * 0.34);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        const dotStep = Math.max(8, wh * 0.125);
        const dotR = Math.max(1.2, dotStep * 0.19);
        for (let gy = wy + dotStep * 0.6; gy < wy + wh; gy += dotStep) {
          const rowShift = (Math.floor(gy / dotStep) % 2) * (dotStep * 0.5);
          for (let gx = wx + rowShift; gx < wx + ww; gx += dotStep) {
            ctx.beginPath();
            ctx.arc(gx, gy, dotR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();

      // ウィング外周：Phase 4 は濃紺外リム＋内側の白光沢エッジの2層でくっきり3D玩具カード化！
      if (useRichHud) {
        tracePoly(wingPts);
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = Math.max(3.6, thinWhite * 1.9);
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
      tracePoly(wingPts);
      ctx.strokeStyle = isSpMax ? '#ffe866' : 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = thinWhite;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 2. 傾いたポートレート枠（細い白枠＋鮮明な出場ファイター切り抜き！）
      const pX0 = isLeft ? (wx + ww * 0.088) : (wx + ww * 0.722);
      const pY0 = wy + wh * 0.19;
      const pW = ww * 0.190;
      const pH = wh * 0.61;
      const pCx = pX0 + pW / 2;
      const pCy = pY0 + pH / 2;
      const pRot = isLeft ? -0.05 : 0.05;
      const avatarInfo = resolvePlayerAvatar(
        isLeft ? this.p1AvatarImg : this.p2AvatarImg,
        body?.fighter,
        false
      );

      ctx.save();
      ctx.translate(pCx, pCy);
      ctx.rotate(pRot);
      ctx.fillStyle = isLeft ? '#dcf6ff' : '#ffe3ef';
      ctx.beginPath();
      ctx.roundRect(-pW / 2, -pH / 2, pW, pH, Math.max(4, pW * 0.10));
      ctx.fill();

      if (avatarInfo.img) {
        drawAvatarInsideRect(ctx, avatarInfo, -pW / 2, -pH / 2, pW, pH, Math.max(4, pW * 0.10));
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, thinWhite * 0.92);
      ctx.beginPath();
      ctx.roundRect(-pW / 2, -pH / 2, pW, pH, Math.max(4, pW * 0.10));
      ctx.stroke();
      ctx.restore();

      // 3. 上段左（2Pは右）：プレイヤー名
      const nameAreaX = isLeft ? (wx + ww * 0.31) : (wx + ww * 0.69);
      const rowMidY = wy + wh * 0.36;
      const nameFontPx = Math.max(11.5, Math.min(20, wh * 0.205));
      ctx.save();
      ctx.font = `900 ${nameFontPx}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = isLeft ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(28, 16, 59, 0.85)';
      ctx.lineWidth = Math.max(2.8, nameFontPx * 0.24);
      ctx.fillStyle = '#ffffff';
      const dispTitle = (isRaid && isLeft) ? `BOSS ${nameStr}` : nameStr;
      ctx.strokeText(dispTitle, nameAreaX, rowMidY, ww * 0.30);
      ctx.fillText(dispTitle, nameAreaX, rowMidY, ww * 0.30);
      ctx.restore();

      // 4. 上段右（2Pは左）：目立つ鮮やかな黄色勝利スター！
      if (is100) {
        ctx.save();
        ctx.font = `bold ${Math.max(12, wh * 0.22)}px Lilita One, sans-serif`;
        ctx.textAlign = isLeft ? 'right' : 'left';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(28, 16, 59, 0.85)';
        ctx.lineWidth = Math.max(2.6, wh * 0.045);
        ctx.fillStyle = '#ffe047';
        const scoreX = isLeft ? (wx + ww * 0.91) : (wx + ww * 0.09);
        ctx.strokeText(isLeft ? `${dispP1Wins}/100` : `#${dispP1Wins + 1}`, scoreX, rowMidY);
        ctx.fillText(isLeft ? `${dispP1Wins}/100` : `#${dispP1Wins + 1}`, scoreX, rowMidY);
        ctx.restore();
      } else if (isRaid && isLeft) {
        ctx.save();
        ctx.font = `400 ${Math.max(10, wh * 0.14)}px "Reggae One", sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.strokeStyle = 'rgba(28, 16, 59, 0.85)';
        ctx.lineWidth = Math.max(2.2, wh * 0.036);
        ctx.fillStyle = '#ffe047';
        ctx.strokeText('1落ち討伐', wx + ww * 0.91, rowMidY, ww * 0.27);
        ctx.fillText('1落ち討伐', wx + ww * 0.91, rowMidY, ww * 0.27);
        ctx.restore();
      } else {
        const starCount = Math.min(5, this.targetWins);
        const starR = Math.min(wh * 0.135, ww * (starCount >= 4 ? 0.034 : 0.042));
        const sGap = ww * (starCount >= 5 ? 0.056 : (starCount === 4 ? 0.066 : 0.078));
        const rightEdgeX = wx + ww * 0.895;
        const leftEdgeX = wx + ww * 0.105;
        for (let i = 0; i < starCount; i++) {
          const filled = (isRaid && !isLeft) ? (i < (this.targetWins - dispP1Wins)) : (i < wins);
          const sx = isLeft
            ? (rightEdgeX - (starCount - 1 - i) * sGap)
            : (leftEdgeX + (starCount - 1 - i) * sGap);
          this.drawWinStar(ctx, sx, wy + wh * 0.365, filled, starR);
        }
      }

      // 状態チップ（どすこい! / 必殺準備! / 加速中!）：ウィング直下の空きスペースに表示して完全非干渉！
      const actorKey = isLeft ? 'p1' : 'p2';
      let statusTxt = '';
      if (this.turnMode === 'simul' && this.turn === 'simul_aim' && this.pendingShots[actorKey]) {
        statusTxt = 'ロックOK!';
      } else if (body.spArmed) {
        statusTxt = '必殺準備!';
      } else if (body.turboReady) {
        statusTxt = '加速中!';
      } else if (body.bigTurns > 0 && !isRaid) {
        statusTxt = 'どすこい!';
      }
      if (statusTxt) {
        const chipW = Math.max(58, Math.min(84, ww * 0.28));
        const chipH = Math.max(18, Math.min(24, wh * 0.26));
        const chipX = isLeft ? (wx + 8) : (wx + ww - chipW - 8);
        const chipY = wy + wh + 4;
        ctx.save();
        ctx.fillStyle = '#ffe047';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.roundRect(chipX, chipY, chipW, chipH, chipH / 2); ctx.fill(); ctx.stroke();
        ctx.font = `bold ${Math.max(9.5, chipH * 0.52)}px "M PLUS Rounded 1c", sans-serif`;
        ctx.fillStyle = '#1c103b';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(statusTxt, chipX + chipW / 2, chipY + chipH / 2 + 0.5, chipW - 8);
        ctx.restore();
      }

      // 5. スリムでクッキリしたベクターSPゲージ溝（細い白枠・残数表記なし！）
      const gTop = wy + wh * 0.605;
      const gBot = wy + wh * 0.785;
      const gH = gBot - gTop;
      const xTL = isLeft ? (wx + ww * 0.320) : (wx + ww * 0.088);
      const xTR = isLeft ? (wx + ww * 0.912) : (wx + ww * 0.680);
      const xBR = isLeft ? (wx + ww * 0.892) : (wx + ww * 0.692);
      const xBL = isLeft ? (wx + ww * 0.308) : (wx + ww * 0.108);
      const minX = Math.min(xTL, xBL);
      const maxX = Math.max(xTR, xBR);
      const spanW = maxX - minX;

      const gaugePts = [
        [xTL, gTop],
        [xTR, gTop],
        [xBR, gBot],
        [xBL, gBot]
      ];

      ctx.save();
      tracePoly(gaugePts);
      ctx.fillStyle = 'rgba(18, 11, 44, 0.82)';
      ctx.fill();
      ctx.clip();

      if (spVal > 0) {
        const fillPx = Math.max(4, spanW * (spVal / 100));
        const fillStartX = isLeft ? minX : (maxX - fillPx);
        const spGrad = ctx.createLinearGradient(minX, gTop, maxX, gTop);
        if (isSpMax) {
          const shift = (nowMs * 0.25) % 360;
          spGrad.addColorStop(0, `hsl(${shift}, 100%, 58%)`);
          spGrad.addColorStop(0.25, `hsl(${(shift + 70) % 360}, 100%, 58%)`);
          spGrad.addColorStop(0.5, `hsl(${(shift + 140) % 360}, 100%, 58%)`);
          spGrad.addColorStop(0.75, `hsl(${(shift + 220) % 360}, 100%, 58%)`);
          spGrad.addColorStop(1, `hsl(${(shift + 300) % 360}, 100%, 58%)`);
        } else if (isLeft) {
          spGrad.addColorStop(0, '#ff3864');
          spGrad.addColorStop(0.32, '#ffe047');
          spGrad.addColorStop(0.66, '#2ee6b8');
          spGrad.addColorStop(1, '#38bdf8');
        } else {
          spGrad.addColorStop(0, '#38bdf8');
          spGrad.addColorStop(0.34, '#2ee6b8');
          spGrad.addColorStop(0.68, '#ffe047');
          spGrad.addColorStop(1, '#ff3864');
        }
        ctx.fillStyle = spGrad;
        ctx.fillRect(fillStartX, gTop, fillPx, gH);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
        ctx.fillRect(fillStartX, gTop + 1, fillPx, gH * 0.36);
      }

      // ゲージ内SPテキスト（残数表記なし・くっきり中央揃え！）
      const spFontPx = Math.max(9.5, Math.min(13.5, gH * 0.76));
      ctx.font = `900 ${spFontPx}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const spBarTxt = spExhausted
        ? `SP 使用済み`
        : isSpMax
          ? `SP MAX!! 必殺OK`
          : `SP ${spVal}%`;
      const txtCx = (xTL + xTR + xBL + xBR) / 4;
      const txtCy = gTop + gH / 2 + 0.5;
      ctx.lineWidth = Math.max(2.2, spFontPx * 0.24);
      ctx.strokeStyle = 'rgba(20, 11, 46, 0.9)';
      ctx.strokeText(spBarTxt, txtCx, txtCy, spanW - 10);
      ctx.fillStyle = spExhausted ? '#cbd5e1' : (isSpMax ? '#ffe047' : '#ffffff');
      ctx.fillText(spBarTxt, txtCx, txtCy, spanW - 10);
      ctx.restore();

      // SPゲージ溝の外周：細い白枠
      tracePoly(gaugePts);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = Math.max(1.3, thinWhite * 0.78);
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.restore();
    };

    drawPlayerCard(true, this.p1Name, dispP1Wins, this.p1, layout.p1Card);
    drawPlayerCard(false, this.p2Name, dispP2Wins, this.p2, layout.p2Card);

    // 中央：Phase 4 商用3D光沢ルビー×ゴールド ROUND エンブレム（リングとも設定ボタンとも完全非干渉！）
    ctx.save();
    const { x: bx, y: by, w: bw, h: bh } = layout.roundRect;
    const roundCx = bx + bw / 2;
    const useRichRound = !this._legacyHudRender && !this._legacyStageRender
      && Boolean(this.hudRoundEmblem3dImg && this.hudRoundEmblem3dImg.complete && this.hudRoundEmblem3dImg.naturalWidth > 0);
    if (useRichRound) {
      ctx.save();
      ctx.shadowColor = 'rgba(10, 5, 28, 0.45)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      ctx.drawImage(this.hudRoundEmblem3dImg, bx, by, bw, bh);
      ctx.restore();
    } else if (this.hudRoundBurstImg && this.hudRoundBurstImg.complete && this.hudRoundBurstImg.naturalWidth > 0) {
      ctx.drawImage(this.hudRoundBurstImg, bx, by, bw, bh);
    } else {
      ctx.fillStyle = '#ff2442';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.roundRect(bx + 6, by + 6, bw - 12, bh - 12, 18); ctx.fill(); ctx.stroke();
    }

    const roundFontPx = Math.max(17, Math.min(32, bh * (useRichRound ? 0.38 : 0.34)));
    ctx.save();
    ctx.translate(roundCx, by + bh * (useRichRound ? 0.51 : 0.52));
    if (!useRichRound) ctx.rotate(-0.02);
    ctx.font = `400 ${roundFontPx}px "Luckiest Guy", "Potta One", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const centerMainTxt = is100
      ? `${dispP1Wins}/100`
      : isRaid
        ? `RAID W${this.currentRound}`
        : this.chaosMode !== 'standard'
          ? `${CHAOS_MODES[this.chaosMode].short} R${this.currentRound}`
          : `ROUND ${this.currentRound}`;

    const maxRoundTextW = bw * (useRichRound ? 0.62 : 0.68);
    ctx.fillStyle = '#1c103b';
    ctx.fillText(centerMainTxt, 1.5, 2.5, maxRoundTextW);
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = Math.max(4.5, roundFontPx * 0.24);
    ctx.strokeText(centerMainTxt, 0, 0, maxRoundTextW);
    const rGrad = ctx.createLinearGradient(0, -roundFontPx * 0.5, 0, roundFontPx * 0.5);
    rGrad.addColorStop(0, '#ffffff');
    rGrad.addColorStop(0.45, '#fff394');
    rGrad.addColorStop(1, '#ffb703');
    ctx.fillStyle = rGrad;
    ctx.fillText(centerMainTxt, 0, 0, maxRoundTextW);
    ctx.restore();

    // サブ通知ピル（残ターン常時表示 ＋ 残り5ターン以下で脈動レッド×ゴールド警告カプセル！）
    const now = performance.now();
    const pillY = layout.subPillY;
    const drawSubPill = (w, fill, txtFill, txt, fontCss, opts = {}) => {
      const ph = opts.h || 22;
      ctx.save();
      if (opts.pulseGlow) {
        ctx.shadowColor = opts.pulseGlow;
        ctx.shadowBlur = opts.pulseBlur || 12;
      }
      ctx.fillStyle = fill;
      ctx.strokeStyle = opts.borderCol || '#1c103b';
      ctx.lineWidth = opts.borderW || 2.4;
      ctx.beginPath(); ctx.roundRect(roundCx - w / 2, pillY - ph / 2, w, ph, ph / 2); ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.stroke();
      ctx.font = fontCss;
      ctx.fillStyle = txtFill;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, roundCx, pillY + 0.5, w - 14);
      ctx.restore();
    };

    if (this.shotTimer !== null) {
      const sLeft = Math.ceil(this.shotTimer);
      const urgent = sLeft <= 3;
      const timerPrefix = this.turnMode === 'simul' ? '一斉発射まで' : 'ショット残り';
      drawSubPill(154, urgent ? '#ff2442' : '#ffe047', urgent ? '#ffffff' : '#1c103b', `${timerPrefix} ${sLeft}秒`, 'bold 12px "M PLUS Rounded 1c", sans-serif');
    } else if (this.streamerCounterOn && !is100) {
      drawSubPill(196, '#ff6a00', '#ffffff', `通算 ${this.streamerStreakBase}人斬り!`, 'bold 11.5px "M PLUS Rounded 1c", sans-serif');
    } else if (this.climaxTriggered) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.012);
      drawSubPill(176, '#e11d48', '#ffe047', 'SUDDEN DEATH!!', '400 12px "Reggae One", "M PLUS Rounded 1c", sans-serif', {
        borderCol: '#ffe066',
        pulseGlow: `rgba(255, 42, 95, ${0.45 + pulse * 0.45})`,
        pulseBlur: 12 + pulse * 6
      });
    } else if (isRaid) {
      drawSubPill(188, 'rgba(24, 30, 78, 0.88)', '#ffffff', `護衛残り ${this.raidAllies.length}体 / ボス ${this.p1.damage}%`, 'bold 11.5px "M PLUS Rounded 1c", sans-serif', {
        borderCol: 'rgba(255, 224, 118, 0.85)'
      });
    }
    ctx.restore();

    // 残り5ターン以下突入時の画面警告バナー（土俵上部へ配置し turnCutin ＆ HUD と完全0px非干渉！）
    if (this.sdWarningBanner && !this.climaxTriggered && !this.koSequence && !this.coinToss) {
      const wb = this.sdWarningBanner;
      const el = now - wb.born;
      if (el >= wb.dur) {
        this.sdWarningBanner = null;
      } else if (el >= 0) {
        const p = el / wb.dur;
        const alpha = p < 0.14 ? (p / 0.14) : (p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1);
        const popSc = p < 0.14 ? (0.84 + 0.16 * easeOutBack(p / 0.14)) : 1;
        const bannerW = Math.min(layout.cssW - 24, 392);
        const bannerH = 54;
        const bannerY = Math.round(layout.arenaCy - layout.arenaDiameter * 0.26);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(roundCx, bannerY);
        ctx.scale(popSc, popSc);

        ctx.shadowColor = 'rgba(180, 14, 46, 0.52)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 4;
        const bg = ctx.createLinearGradient(-bannerW / 2, -bannerH / 2, bannerW / 2, bannerH / 2);
        bg.addColorStop(0, '#991b1b');
        bg.addColorStop(0.5, '#e11d48');
        bg.addColorStop(1, '#991b1b');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.roundRect(-bannerW / 2, -bannerH / 2, bannerW, bannerH, 16);
        ctx.fill();
        ctx.shadowColor = 'transparent';

        ctx.strokeStyle = '#180d36';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = '#ffe066';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect(-bannerW / 2 + 2.5, -bannerH / 2 + 2.5, bannerW - 5, bannerH - 5, 13.5);
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.font = '900 11px "Luckiest Guy", "M PLUS Rounded 1c", sans-serif';
        ctx.strokeStyle = '#180d36';
        ctx.lineWidth = 3.2;
        ctx.fillStyle = '#ffe066';
        ctx.strokeText('WARNING!! SUDDEN DEATH APPROACHING', 0, -12, bannerW - 24);
        ctx.fillText('WARNING!! SUDDEN DEATH APPROACHING', 0, -12, bannerW - 24);

        ctx.font = '900 18.5px "M PLUS Rounded 1c", sans-serif';
        ctx.lineWidth = 4.6;
        ctx.fillStyle = '#ffffff';
        const mainWarn = `サドンデスまで あと ${wb.rem} ターン！`;
        ctx.strokeText(mainWarn, 0, 10, bannerW - 24);
        ctx.fillText(mainWarn, 0, 10, bannerW - 24);
        ctx.restore();
      }
    }
  }

  drawProQuipBalloons(ctx, now) {
    this.proBalloons = this.proBalloons.filter((b) => now >= b.born - 5 && now - b.born < b.dur);
    this.proBalloons.forEach((b) => {
      const age = Math.max(0, now - b.born);
      const p = age / b.dur;
      const sc = p < 0.16 ? easeOutBack(p / 0.16) : p > 0.84 ? Math.max(0, (1 - p) / 0.16) : 1.0;
      if (sc <= 0.03) return;

      const isAtk = b.kind === 'attack';
      const isFall = b.kind === 'fall';
      const bgCol = isFall ? '#1c103b' : isAtk ? '#fff8d6' : '#f0f9ff';
      const borderCol = isFall ? '#ff2442' : isAtk ? '#ff4d00' : '#0088ff';
      const txtCol = isFall ? '#ffe047' : '#1c103b';

      ctx.save();
      ctx.translate(b.x, b.y - Math.min(18, age * 0.012));
      ctx.scale(sc, sc);

      const boxW = 256;
      const boxH = 56;
      ctx.save();
      ctx.shadowColor = 'rgba(14, 8, 38, 0.36)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = bgCol;
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 28); ctx.fill(); ctx.stroke();
      ctx.restore();

      // 吹き出し上部の繊細ガラス艶ハイライト
      ctx.save();
      ctx.beginPath(); ctx.roundRect(-boxW / 2 + 2, -boxH / 2 + 2, boxW - 4, boxH * 0.44, 24); ctx.clip();
      ctx.fillStyle = isFall ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.62)';
      ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH * 0.44);
      ctx.restore();

      ctx.fillStyle = borderCol;
      ctx.beginPath();
      ctx.moveTo(-9, boxH / 2 - 1);
      ctx.lineTo(9, boxH / 2 - 1);
      ctx.lineTo(0, boxH / 2 + 11);
      ctx.closePath();
      ctx.fill();

      const avX = -boxW / 2 + 30;
      const avY = 0;
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(avX, avY, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(avX, avY, 20.5, 0, Math.PI * 2); ctx.clip();

      const hasHurt = Boolean(b.fighter?.hurtDataUrl || b.fighter?.hurtImg || b.fighter?.hurtCanvas);
      const faceSprite = getFighterDrawable(b.fighter, b.useHurt && hasHurt);
      if (faceSprite) {
        ctx.drawImage(faceSprite, avX - 28, avY - 24, 56, 56);
      }
      ctx.restore();

      ctx.font = '16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(b.icon || '💢', avX + 16, avY + 20);

      ctx.font = 'bold 18px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'left';
      if (isFall) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 4;
        ctx.strokeText(`「${b.text}」`, -boxW / 2 + 60, 7, 184);
      }
      ctx.fillStyle = txtCol;
      ctx.fillText(`「${b.text}」`, -boxW / 2 + 60, 7, 184);

      ctx.restore();
    });
  }

  drawSlashWaveBanner(ctx, now) {
    if (!this.slashWaveFlash) return;
    const sw = this.slashWaveFlash;
    const elapsed = now - sw.born;
    if (elapsed < 0 || elapsed > sw.dur) {
      if (elapsed > sw.dur) this.slashWaveFlash = null;
      return;
    }
    const p = elapsed / sw.dur;
    const alpha = p < 0.72 ? 1 : Math.max(0, (1 - p) / 0.28);
    const sc = p < 0.22 ? easeOutBack(p / 0.22) : 1.0;

    ctx.save();
    ctx.globalAlpha = Math.max(0, (1 - p) * 0.65);
    const grad = ctx.createLinearGradient(sw.spawnX, 0, sw.spawnX, sw.spawnY + 40);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.6, '#ff2a5f');
    grad.addColorStop(1, '#ffe047');
    ctx.fillStyle = grad;
    ctx.fillRect(sw.spawnX - 54 * (1 - p * 0.5), Math.max(0, sw.spawnY - 320), 108 * (1 - p * 0.5), 330);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(CENTER, 152);
    ctx.scale(sc, sc);
    ctx.fillStyle = sw.isMiniBoss ? '#590d22' : '#1c103b';
    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.roundRect(-255, -36, 510, 72, 24); ctx.fill(); ctx.stroke();

    ctx.font = 'bold 21px "M PLUS Rounded 1c", sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'center';
    ctx.fillText(
      sw.isMiniBoss
        ? `🔥 ${sw.kills}人斬り突破!! ▶ 大型中ボス「${sw.nextName}」乱入!!`
        : `⚔️ ${sw.kills}人斬り!! ▶ 次の刺客「${sw.nextName}」乱入!`,
      0,
      8,
      484
    );
    ctx.restore();
  }

  drawEmoteBalloons(ctx, now) {
    this.emotes = this.emotes.filter((e) => now >= e.born && now - e.born < e.dur);
    this.emotes.forEach((em) => {
      const b = em.label === 'p1' ? this.p1 : this.p2;
      if (!b) return;
      const age = Math.max(0, now - em.born);
      const p = age / em.dur;
      const sc = p < 0.16 ? easeOutBack(p / 0.16) : p > 0.84 ? Math.max(0, (1 - p) / 0.16) : 1.0;
      const floatY = Math.sin(age * 0.01) * 4;

      const bx = Math.max(92, Math.min(STAGE_SIZE - 92, b.position.x));
      const by = Math.max(122, b.position.y - 118 + floatY);

      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(sc, sc);

      ctx.save();
      ctx.shadowColor = 'rgba(14, 8, 38, 0.34)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
      const emGrad = ctx.createLinearGradient(0, -24, 0, 20);
      emGrad.addColorStop(0, '#ffffff');
      emGrad.addColorStop(1, '#eef2ff');
      ctx.fillStyle = emGrad;
      ctx.strokeStyle = em.label === 'p1' ? '#0ea5e9' : '#f43f8e';
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.roundRect(-72, -24, 144, 44, 22); ctx.fill(); ctx.stroke();
      ctx.restore();

      ctx.font = '400 17px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      // 吹き出しには文章のみ表示（マークはボタン側の識別用）
      ctx.fillText(em.text, 0, 6, 130);
      ctx.restore();
    });
  }

  drawFlyingDestroyedProps(ctx, now) {
    if (!this.flyingDestroyedProps?.length) return;
    this.flyingDestroyedProps = this.flyingDestroyedProps.filter((fp) => now - fp.born < fp.dur);
    this.flyingDestroyedProps.forEach((fp) => {
      const p = (now - fp.born) / fp.dur;
      fp.x += fp.vx;
      fp.y += fp.vy;
      fp.angle += fp.vRot;
      const sc = 1 + p * 0.55;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - p * 0.85);
      ctx.translate(fp.x, fp.y);
      ctx.rotate(fp.angle);
      ctx.scale(sc, sc);
      if (fp.kind === 'bumper') {
        const im = this.getReadyPropImg('trap_star_bumper');
        if (im) {
          ctx.drawImage(im, -38, -38, 76, 76);
        } else {
          ctx.fillStyle = '#ffd034';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const rad = k % 2 === 0 ? 32 : 15;
            const a = (k * Math.PI) / 5 - Math.PI / 2;
            if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
            else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
          }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      } else if (fp.kind === 'mini_pillar') {
        const im = this.getReadyPropImg('trap_mini_pillar');
        if (im) {
          ctx.drawImage(im, -23, -23, 46, 46);
        } else {
          ctx.fillStyle = '#ffd034';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(0, 0, 19, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff59d';
          ctx.beginPath(); ctx.arc(-4, -4, 7, 0, Math.PI * 2); ctx.fill();
        }
      } else if (fp.kind === 'mochi_pad') {
        const im = this.getReadyPropImg('trap_mochi_pad');
        if (im) {
          ctx.drawImage(im, -36, -36, 72, 72);
        } else {
          ctx.fillStyle = '#ff85c0';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#fff0f7';
          ctx.beginPath(); ctx.arc(-4, -4, 12, 0, Math.PI * 2); ctx.fill();
        }
      } else if (fp.kind === 'roulette_pad') {
        const imB = this.getReadyPropImg('trap_roulette_base');
        const imA = this.getReadyPropImg('trap_roulette_arrow');
        if (imB) {
          ctx.drawImage(imB, -36, -36, 72, 72);
          if (imA) ctx.drawImage(imA, -11, -12, 48, 24);
        } else {
          ctx.fillStyle = '#ffe047';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ff2442';
          ctx.beginPath();
          ctx.moveTo(22, 0); ctx.lineTo(-8, -11); ctx.lineTo(-8, 11);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      } else if (fp.kind === 'corner_post') {
        if (!this._legacyStageRender && this.cornerPostImg && this.cornerPostImg.complete && this.cornerPostImg.naturalWidth > 0) {
          ctx.drawImage(this.cornerPostImg, -17, -17, 34, 34);
        } else {
          ctx.fillStyle = '#cbd5e1';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(-4, -4, 5, 0, Math.PI * 2); ctx.fill();
        }
      } else if (fp.kind === 'dash_pad') {
        ctx.fillStyle = '#00e5ff';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -11); ctx.lineTo(-3, 0); ctx.lineTo(-8, 11); ctx.closePath(); ctx.fill();
      } else if (fp.kind === 'wall') {
        if (!this._legacyStageRender && this.wallIntactImg && this.wallIntactImg.complete && this.wallIntactImg.naturalWidth > 0) {
          ctx.drawImage(this.wallIntactImg, -74, -14, 148, 28);
        } else {
          ctx.fillStyle = '#60a5fa';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath(); ctx.roundRect(-64, -14, 128, 28, 12); ctx.fill(); ctx.stroke();
        }
      } else {
        const imH = this.getReadyPropImg('trap_harisen');
        if (imH) {
          ctx.drawImage(imH, -22, -28, 74, 56);
        } else {
          ctx.fillStyle = '#fffdf5';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(-24, -10); ctx.lineTo(34, -26); ctx.lineTo(34, 26); ctx.lineTo(-24, 10);
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
      ctx.restore();
    });
  }

  drawExtraVfx(ctx, now, usePixiVfx = false) {
    if (this.speedBursts?.length) {
      this.speedBursts = this.speedBursts.filter((sb) => now >= sb.born - 5 && now - sb.born < sb.dur);
      this.speedBursts.forEach((sb) => drawComicSpeedBurst(ctx, sb, now));
    }

    if (this.miracleBeams?.length) {
      this.miracleBeams = this.miracleBeams.filter((mb) => now >= mb.born - 5 && now - mb.born < mb.dur);
      this.miracleBeams.forEach((mb) => drawComicMiracleBeam(ctx, mb, now));
    }

    if (this.ricochetFlashes?.length) {
      this.ricochetFlashes = this.ricochetFlashes.filter((rf) => now >= rf.born - 5 && now - rf.born < rf.dur);
      const hasPixiSpeedSpark = usePixiVfx && Boolean(this.pixiHost?.getTexture('speed_ricochet_spark'));
      if (!hasPixiSpeedSpark) {
        this.ricochetFlashes.forEach((rf) => drawComicRicochetFlash(ctx, rf, now));
      }
    }
  }

  drawTurnCutin(ctx, now) {
    if (!this.turnCutin) return;
    const elapsed = now - this.turnCutin.born;
    if (elapsed > this.turnCutin.dur) {
      this.turnCutin = null;
      return;
    }
    // バランスタワーと完全統一（帯色・フォント・1P/2P配色・濃紺フチ・フェード演出）
    const p = elapsed / this.turnCutin.dur;
    const alpha = p < 0.18 ? p / 0.18 : (p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1);
    const isP1 = this.turnCutin.label === 'p1';
    const playerCol = isP1 ? '#00b4ff' : '#ff477e';

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(CENTER, ARENA_Y);

    const bandG = ctx.createLinearGradient(0, -56, 0, 56);
    bandG.addColorStop(0, 'rgba(22, 14, 56, 0.56)');
    bandG.addColorStop(0.5, 'rgba(34, 20, 82, 0.72)');
    bandG.addColorStop(1, 'rgba(22, 14, 56, 0.56)');
    ctx.fillStyle = bandG;
    ctx.fillRect(-2000, -54, 4000, 108);
    ctx.fillStyle = playerCol;
    ctx.fillRect(-2000, -54, 4000, 4);
    ctx.fillRect(-2000, 50, 4000, 4);

    ctx.font = '400 66px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 13;
    ctx.fillStyle = playerCol;
    const msg = t(`${this.turnCutin.name} のターン！`, `${this.turnCutin.name}'s TURN!`);
    ctx.strokeText(msg, 0, 2, 860);
    ctx.fillText(msg, 0, 2, 860);
    ctx.restore();
  }

  drawSpMaxCutin(ctx, now) {
    if (!this.spMaxCutin) return;
    const elapsed = now - this.spMaxCutin.born;
    if (elapsed > this.spMaxCutin.dur) {
      this.spMaxCutin = null;
      return;
    }
    const p = elapsed / this.spMaxCutin.dur;
    const alpha = p < 0.14 ? p / 0.14 : p > 0.78 ? Math.max(0, (1 - p) / 0.22) : 1;
    const slideX = p < 0.16 ? (1 - easeOutBack(p / 0.16)) * -180 : 0;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(CENTER + slideX, ARENA_Y - 14);

    // 細身のゴールデン光帯（視界を塞がない軽量カットイン）
    const bandGrad = ctx.createLinearGradient(-340, 0, 340, 0);
    bandGrad.addColorStop(0, 'rgba(255, 190, 0, 0)');
    bandGrad.addColorStop(0.2, 'rgba(28, 16, 59, 0.92)');
    bandGrad.addColorStop(0.5, 'rgba(255, 70, 0, 0.96)');
    bandGrad.addColorStop(0.8, 'rgba(28, 16, 59, 0.92)');
    bandGrad.addColorStop(1, 'rgba(255, 190, 0, 0)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(-350, -34, 700, 68);

    ctx.strokeStyle = '#ffe047';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(-300, -34); ctx.lineTo(300, -34);
    ctx.moveTo(-300, 34); ctx.lineTo(300, 34);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.font = '400 36px "Reggae One", "M PLUS Rounded 1c", sans-serif';
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 8;
    ctx.fillStyle = '#ffe047';
    const labelTxt = `${this.spMaxCutin.ownerName} 必殺SP MAX!!`;
    ctx.strokeText(labelTxt, 0, 13, 620);
    ctx.fillText(labelTxt, 0, 13, 620);
    ctx.restore();
  }

  drawFinishZoomSpeedLines(ctx, now) {
    if (!this.finishZoom) return;
    if (drawComicFinishZoomLines(ctx, this.finishZoom, CENTER, ARENA_Y, now)) {
      this.finishZoom = null;
    }
  }

  // ルーレット回転中：キャラの上から大きく見やすい回転矢印リングを重ねて方向決定を盛り上げる！
  drawActiveRouletteOverlays(ctx, now) {
    for (const b of [this.p1, this.p2]) {
      if (!b || !b.rouletteHold) continue;
      const h = b.rouletteHold;
      const ang = h.pad.displayAngle || 0;
      const ringR = 66 * (b.scaleMult || 1.0);
      ctx.save();
      ctx.translate(h.pad.x, h.pad.y);

      // 発光ルーレット外輪（実線でスッキリ表示・点線なし）
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.arc(0, 0, ringR, 0, Math.PI * 2); ctx.stroke();

      // ぐるぐる回る大きな赤金方向ポインター（発射方向が一目でわかる！）
      ctx.rotate(ang);
      ctx.fillStyle = '#ff2442';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(ringR + 30, 0);
      ctx.lineTo(ringR - 4, -18);
      ctx.lineTo(ringR + 4, 0);
      ctx.lineTo(ringR - 4, 18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffe047';
      ctx.beginPath();
      ctx.moveTo(ringR + 18, 0);
      ctx.lineTo(ringR + 1, -8);
      ctx.lineTo(ringR + 5, 0);
      ctx.lineTo(ringR + 1, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  drawKoAndRespawnOverlay(ctx, now) {
    const seq = this.koSequence;
    if (!seq) return;
    const elapsed = Math.max(0, now - seq.startAt);

    // =========================================================
    // Phase 1: 撃墜キャラの穴落下吸い込みアニメ ＋（途中ラウンドのみ）スコア＋1カウントアップ！
    // =========================================================
    if (!seq.respawnInitialized) {
      // 撃墜されたキャラがクルクル回りながら穴の底へ吸い込まれて消える落下アニメ（0〜400ms）
      if (elapsed < 400 && seq.fallenFighter && seq.fallStartPos) {
        const fp = Math.min(1, elapsed / 400);
        const fEase = 1 - Math.pow(1 - fp, 2);
        const fSprite = getFighterDrawable(seq.fallenFighter, true) || getFighterDrawable(seq.fallenFighter, false);
        if (fSprite) {
          const fx = seq.fallStartPos.x + Math.cos(seq.exitAng) * (fEase * 92);
          const fy = seq.fallStartPos.y + Math.sin(seq.exitAng) * (fEase * 92) + fp * fp * 24;
          const fScale = Math.max(0.04, (seq.fallScaleMult || 1.0) * (1 - fp * 0.94));
          const fHalf = 54 * fScale;
          ctx.save();
          ctx.globalAlpha = Math.max(0, 1 - Math.pow(fp, 1.5));
          ctx.translate(fx, fy);
          ctx.rotate((seq.fallStartAngle || 0) + fp * 11.5);
          ctx.drawImage(fSprite, -fHalf, -fHalf, fHalf * 2, fHalf * 2);
          ctx.restore();
        }
      }

      const fallCol = seq.fallenLabel === 'p1' ? '#2ec4ff' : '#ff477e';
      const winCol = seq.winnerLabel === 'p1' ? '#2ec4ff' : '#ff477e';

      // 最終決着（FINISH）時は画面前面の勝利数カウント・暗転バナーを一切出さず、落下波紋だけ見せて共通「FINISH!!」へ！
      if (seq.isMatchOver) {
        const exitFade = elapsed > KO_FINAL_MATCH_MS - 180 ? Math.max(0, (KO_FINAL_MATCH_MS - elapsed) / 180) : 1.0;
        ctx.save();
        for (let rIdx = 0; rIdx < 2; rIdx++) {
          const cyc = ((elapsed * 0.14 + rIdx * 42) % 84);
          const rippleR = Math.max(6, 26 + cyc);
          ctx.strokeStyle = fallCol;
          ctx.lineWidth = 6;
          ctx.globalAlpha = Math.max(0.08, (1 - cyc / 84) * exitFade);
          ctx.beginPath(); ctx.arc(seq.exitX, seq.exitY, rippleR, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.restore();
        return;
      }

      const phaseDur = KO_SPOTLIGHT_MS;
      const enterT = Math.min(1, elapsed / 260);
      const exitFade = elapsed > phaseDur - 240 ? Math.max(0, (phaseDur - elapsed) / 240) : 1.0;
      const popScale = easeOutBack(enterT);

      // 背景をほんのり暗くして文字とスコアをくっきり見せる（画面全面フルカバー！）
      ctx.save();
      ctx.globalAlpha = 0.42 * Math.min(1, elapsed / 200) * exitFade;
      ctx.fillStyle = '#120b29';
      ctx.fillRect(-1600, -1600, 4200, 4200);
      ctx.restore();

      // 外周の落下地点にシンプルな波紋リング＋「〇〇 OUT!」
      ctx.save();
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const cyc = ((elapsed * 0.11 + rIdx * 42) % 84);
        const rippleR = Math.max(6, 26 + cyc);
        ctx.strokeStyle = fallCol;
        ctx.lineWidth = 6;
        ctx.globalAlpha = Math.max(0.1, (1 - cyc / 84) * exitFade);
        ctx.beginPath(); ctx.arc(seq.exitX, seq.exitY, rippleR, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();

      const bx = Math.max(110, Math.min(STAGE_SIZE - 110, seq.exitX));
      const by = Math.max(120, Math.min(STAGE_SIZE - 44, seq.exitY));
      ctx.save();
      ctx.globalAlpha = exitFade;
      ctx.translate(bx, by);
      ctx.scale(popScale, popScale);
      ctx.font = '400 28px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 8;
      ctx.fillStyle = fallCol;
      ctx.strokeText(`${seq.fallenTag} OUT!`, 0, 8, 220);
      ctx.fillText(`${seq.fallenTag} OUT!`, 0, 8, 220);
      ctx.restore();

      // 中央：枠なしで「〇〇 場外!!」→「〇〇 WIN!」→「その場で +1 カウントアップするスコア」
      ctx.save();
      ctx.globalAlpha = exitFade;
      ctx.translate(CENTER, ARENA_Y - 12);
      ctx.scale(popScale, popScale);
      ctx.textAlign = 'center';

      // 1行目：誰が落ちたか
      ctx.font = '400 32px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 9;
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(`${seq.fallenTag} 場外!!`, 0, -96, 620);
      ctx.fillText(`${seq.fallenTag} 場外!!`, 0, -96, 620);

      // 2行目：誰が勝ったか（KOフォント Luckiest Guy × Potta One で大きく強調）
      ctx.font = '400 54px "Luckiest Guy", "Potta One", sans-serif';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 11;
      ctx.fillStyle = '#ffe047';
      ctx.strokeText(`★ ${seq.winnerTag} WIN!`, 0, -26, 700);
      ctx.fillText(`★ ${seq.winnerTag} WIN!`, 0, -26, 700);

      // 3行目：その場でカウントアップする勝利数表示（650msで旧→新へドーンと増える！）
      const countedUp = elapsed >= 650;
      const countElapsed = Math.max(0, elapsed - 650);
      const countScale = countedUp
        ? (countElapsed < 360 ? 1 + 0.48 * Math.exp(-(countElapsed / 360) * 4.5) * Math.cos((countElapsed / 360) * Math.PI * 2.5) : 1.06)
        : 1.0;

      const shownP1 = countedUp ? this.p1Wins : seq.prevP1Wins;
      const shownP2 = countedUp ? this.p2Wins : seq.prevP2Wins;

      // 左右の名前
      ctx.font = '400 26px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 7;
      ctx.fillStyle = '#5ce1ff';
      ctx.strokeText(this.p1Name, -205, 68, 175);
      ctx.fillText(this.p1Name, -205, 68, 175);

      ctx.fillStyle = '#ff8cb8';
      ctx.strokeText(this.p2Name, 205, 68, 175);
      ctx.fillText(this.p2Name, 205, 68, 175);

      // スコア数字（勝った側がバネのように弾んで +1 表示がフワッと上がる！）
      ctx.font = 'bold 84px Lilita One, sans-serif';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 12;

      // P1スコア
      ctx.save();
      ctx.translate(-74, 86);
      if (seq.winnerLabel === 'p1') ctx.scale(countScale, countScale);
      ctx.fillStyle = (seq.winnerLabel === 'p1' && countedUp) ? '#ffe047' : '#ffffff';
      ctx.strokeText(String(shownP1), 0, 0);
      ctx.fillText(String(shownP1), 0, 0);
      ctx.restore();

      // ハイフン
      ctx.fillStyle = '#ffffff';
      ctx.strokeText('-', 0, 80);
      ctx.fillText('-', 0, 80);

      // P2スコア
      ctx.save();
      ctx.translate(74, 86);
      if (seq.winnerLabel === 'p2') ctx.scale(countScale, countScale);
      ctx.fillStyle = (seq.winnerLabel === 'p2' && countedUp) ? '#ffe047' : '#ffffff';
      ctx.strokeText(String(shownP2), 0, 0);
      ctx.fillText(String(shownP2), 0, 0);
      ctx.restore();

      // カウントアップ瞬間の「+1」ポップアップ文字
      if (countedUp && countElapsed < 900) {
        const p = countElapsed / 900;
        const plusX = seq.winnerLabel === 'p1' ? -74 : 74;
        const plusY = 12 - p * 46;
        ctx.save();
        ctx.globalAlpha = Math.max(0, (1 - p) * exitFade);
        ctx.font = 'bold 42px Lilita One, sans-serif';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 8;
        ctx.fillStyle = winCol;
        ctx.strokeText('+1', plusX, plusY);
        ctx.fillText('+1', plusX, plusY);
        ctx.restore();
      }

      ctx.restore();
      return;
    }

    // =========================================================
    // Phase 2: 枠なし！横スライドカットインで「ROUND X」→「FIGHT!!」
    // =========================================================
    const respElapsed = Math.max(0, elapsed - KO_SPOTLIGHT_MS);
    const totalPhase2 = RESPAWN_PREP_MS + RESPAWN_FIGHT_MS;
    const isFightBeat = respElapsed >= RESPAWN_PREP_MS;

    const beatDur = isFightBeat ? RESPAWN_FIGHT_MS : RESPAWN_PREP_MS;
    const beatElapsed = isFightBeat ? (respElapsed - RESPAWN_PREP_MS) : respElapsed;
    const p = Math.max(0, Math.min(1, beatElapsed / beatDur));

    // 左から勢いよく入って中央で減速→右へ抜ける横カットイン曲線
    let offsetX = 0;
    let alpha = 1.0;
    if (p < 0.22) {
      const t = p / 0.22;
      const ease = 1 - Math.pow(1 - t, 3);
      offsetX = -680 * (1 - ease);
      alpha = Math.min(1, t * 1.4);
    } else if (p > 0.78) {
      const t = (p - 0.78) / 0.22;
      const ease = t * t * t;
      offsetX = 680 * ease;
      alpha = Math.max(0, 1 - t);
    } else {
      const midT = (p - 0.22) / 0.56;
      offsetX = -14 + midT * 28;
    }

    if (alpha > 0.02 && respElapsed <= totalPhase2) {
      const isMatchPoint =
        this.p1Wins === this.targetWins - 1 || this.p2Wins === this.targetWins - 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(CENTER + offsetX, ARENA_Y);
      ctx.textAlign = 'center';

      // 横カットイン用のスピード帯ライン（枠ではなく爽快な横スピードアクセント）
      ctx.save();
      ctx.globalAlpha = alpha * 0.28;
      ctx.fillStyle = isFightBeat ? '#ff2442' : '#1c103b';
      ctx.fillRect(-2000, -56, 4000, 112);
      ctx.restore();

      const mainHeadline = isFightBeat ? 'FIGHT!!' : `ROUND ${this.currentRound}`;
      ctx.font = isFightBeat
        ? '400 92px "Luckiest Guy", "Potta One", sans-serif'
        : '400 80px "Luckiest Guy", "Potta One", sans-serif';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 13;
      ctx.fillStyle = isFightBeat ? '#ffe047' : '#ffffff';
      ctx.strokeText(mainHeadline, 0, 28);
      ctx.fillText(mainHeadline, 0, 28);

      // マッチポイント時だけサブ1行
      if (!isFightBeat) {
        const subNote = isMatchPoint ? 'MATCH POINT!' : '';
        if (subNote) {
          ctx.font = '400 26px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 7;
          ctx.fillStyle = '#ffe047';
          ctx.strokeText(subNote, 0, 74, 720);
          ctx.fillText(subNote, 0, 74, 720);
        }
      }

      ctx.restore();
    }
  }

  /**
   * 画面全体フル活用 render()：
   * 毎フレーム setTransform(1,0,0,1,0,0) で変換行列を厳密初期化し、
   * ワールド(0..1000)はレスポンシブ投影、HUDは実画面解像度でくっきり描画！
   */
  render() {
    const now = performance.now();
    const ctx = this.ctx;
    const layout = this.computeViewLayout();
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const allowShake = getAppSettings().screenShake !== false;
    const usePixi = Boolean(this.pixiHost && this.pixiHost.ready && !this.pixiHost.contextLost && this.overlayCtx);
    const usePixiVfx = usePixi && Boolean(this.pixiHost.getTexture('burst_outer') && this.pixiHost.getTexture('weight_hex_dome'));
    let zoomState = { active: false };
    let camSample = { x: 0, y: 0, rot: 0, active: false };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    try {
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.miterLimit = 2;
      ctx.scale(layout.dpr, layout.dpr);

      // =========================================================
      // ワールド座標系(0..1000)の投影（土俵・壁・ギミック・キャラ・カットイン）
      // ※回転スポットライトは全画面 .battle-spotlight-bg で必殺ボタン・スタンプの奥まで連続描画！
      // =========================================================
      ctx.save();
      ctx.translate(layout.viewOx, layout.viewOy);
      ctx.scale(layout.viewScale, layout.viewScale);

      // スマブラ風フィニッシュズーム：①すぐ寄る⇒②完全静止＆微振動⇒③解除＆滑らか引き戻し！
      ctx.save();
      if (this.finishZoom) {
        const zElapsed = now - this.finishZoom.startAt;
        const inMs = this.finishZoom.zoomInMs || 110;
        const freezeMs = this.finishZoom.freezeMs || 700;
        const relMs = this.finishZoom.releaseMs || 370;
        const freezeEnd = inMs + freezeMs;
        if (zElapsed >= 0 && zElapsed <= this.finishZoom.dur) {
          let zCurve = 1.0;
          let extraHoldZoom = 0;
          let freezeVibeX = 0;
          let freezeVibeY = 0;
          if (zElapsed < inMs) {
            const t = zElapsed / inMs;
            zCurve = 1 - Math.pow(1 - t, 3); // 瞬時にグッと寄る！
          } else if (zElapsed < freezeEnd) {
            const ht = (zElapsed - inMs) / freezeMs;
            zCurve = 1.0;
            extraHoldZoom = 0.04 * ht;
            // 静止中のスマブラ風ヒットストップ微振動（ビリビリ感！）
            if (allowShake) {
              const vibeAmp = 4.5 * (1 - ht * 0.65);
              freezeVibeX = Math.sin(now * 0.19) * vibeAmp;
              freezeVibeY = Math.cos(now * 0.23) * vibeAmp;
            }
          } else {
            const rt = Math.min(1, (zElapsed - freezeEnd) / relMs);
            zCurve = 1 - (rt * rt * (3 - 2 * rt)); // 静止解除と同時に滑らか引き戻し！
            extraHoldZoom = 0.04 * zCurve;
          }
          const zoomAmt = 1 + 0.50 * zCurve + extraHoldZoom;
          const fx = Math.max(175, Math.min(STAGE_SIZE - 175, this.finishZoom.x));
          const fy = Math.max(195, Math.min(STAGE_SIZE - 155, this.finishZoom.y));
          const pivotX = CENTER + (fx - CENTER) * zCurve * 0.80;
          const pivotY = ARENA_Y + (fy - ARENA_Y) * zCurve * 0.80;
          zoomState = { active: true, vibeX: freezeVibeX, vibeY: freezeVibeY, zoomAmt, pivotX, pivotY };
          ctx.translate(CENTER + freezeVibeX, ARENA_Y + freezeVibeY);
          ctx.scale(zoomAmt, zoomAmt);
          ctx.translate(-pivotX, -pivotY);
        } else if (zElapsed > this.finishZoom.dur) {
          this.finishZoom = null;
        }
      } else if (this.impactZoomPunch) {
        // 強スマッシュ時の軽快マイクロズームパンチ（1.0→1.045→1.0のバネ戻り！）
        const pElapsed = now - this.impactZoomPunch.born;
        const pDur = this.impactZoomPunch.dur || 170;
        if (pElapsed >= 0 && pElapsed < pDur) {
          const t = pElapsed / pDur;
          const env = t < 0.22 ? (t / 0.22) : Math.pow(1 - (t - 0.22) / 0.78, 1.8);
          const zoomAmt = 1 + (this.impactZoomPunch.amp || 0.04) * env;
          const fx = Math.max(200, Math.min(STAGE_SIZE - 200, this.impactZoomPunch.x));
          const fy = Math.max(220, Math.min(STAGE_SIZE - 180, this.impactZoomPunch.y));
          const pivotX = CENTER + (fx - CENTER) * 0.24 * env;
          const pivotY = ARENA_Y + (fy - ARENA_Y) * 0.24 * env;
          zoomState = { active: true, vibeX: 0, vibeY: 0, zoomAmt, pivotX, pivotY };
          ctx.translate(CENTER, ARENA_Y);
          ctx.scale(zoomAmt, zoomAmt);
          ctx.translate(-pivotX, -pivotY);
        } else if (pElapsed >= pDur) {
          this.impactZoomPunch = null;
        }
      }

      const appSt = getAppSettings();
      camSample = this.camShake ? this.camShake.sample(now, appSt) : { x: 0, y: 0, rot: 0, active: false };
      if (camSample.active) {
        ctx.translate(CENTER + camSample.x, ARENA_Y + camSample.y);
        if (camSample.rot) ctx.rotate(camSample.rot);
        ctx.translate(-CENTER, -ARENA_Y);
      }
      this._shakeLegacy = 0;

      const floorCache = !this._legacyStageRender ? this.getOrBuildStageFloorCache() : null;
      if (floorCache) {
        // Phase 2 高精細オフスクリーンキャッシュ盤面（1回のdrawImageで60fps固定！）
        ctx.drawImage(floorCache, 0, 0);
      } else {
        // 旧フラット描画フォールバック（Before比較・非ブラウザ環境用）
        const cornerDecos = [
          [62, 152, '#ffe047', 0.4, 18, 9], [118, 128, '#00c8ff', -0.5, 14, 8],
          [44, 240, '#ff477e', 0.8, 16, 8], [936, 154, '#2ee6b8', -0.4, 18, 9],
          [882, 126, '#ff477e', 0.6, 14, 8], [954, 246, '#ffe047', -0.7, 16, 8],
          [64, 888, '#00c8ff', 0.5, 18, 9], [128, 944, '#ff477e', -0.3, 16, 8],
          [52, 812, '#ffe047', -0.8, 14, 8], [932, 892, '#ffe047', -0.4, 18, 9],
          [868, 946, '#2ee6b8', 0.5, 16, 8], [948, 816, '#ff477e', 0.7, 14, 8]
        ];
        ctx.save();
        cornerDecos.forEach(([cx, cy, col, rot, w, h]) => {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(rot);
          ctx.fillStyle = col;
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.roundRect(-w / 2, -h / 2, w, h, 3);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });
        ctx.restore();

        ctx.save();
        ctx.fillStyle = 'rgba(10, 5, 24, 0.68)';
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y + 12, WALL_RADIUS + 26, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#1c103b';
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y, WALL_RADIUS + 25, 0, Math.PI * 2);
        ctx.fill();

        const rimColors = ['#ff477e', '#ffe047', '#00c8ff', '#7c3aed'];
        const rimSegs = 20;
        for (let s = 0; s < rimSegs; s++) {
          const a0 = (s * Math.PI * 2) / rimSegs;
          const a1 = ((s + 1) * Math.PI * 2) / rimSegs;
          ctx.fillStyle = rimColors[s % rimColors.length];
          ctx.beginPath();
          ctx.moveTo(CENTER, ARENA_Y);
          ctx.arc(CENTER, ARENA_Y, WALL_RADIUS + 20, a0, a1);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }

        ctx.fillStyle = '#241848';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y, WALL_RADIUS - 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const isIce = this.stageTheme === 'ice';
        const isStone = this.stageTheme === 'stone';
        const floorGrad = ctx.createRadialGradient(CENTER, ARENA_Y - 30, 40, CENTER, ARENA_Y, WALL_RADIUS - 12);
        const stagePal = this.stageSpec?.palette;
        const stops = stagePal?.floorStops || ['#fffaf0', '#f6e6c4', '#e7cb93'];
        floorGrad.addColorStop(0, stops[0]);
        floorGrad.addColorStop(isStone ? 0.68 : 0.74, stops[1]);
        floorGrad.addColorStop(1, stops[2]);
        ctx.fillStyle = floorGrad;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y, WALL_RADIUS - 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.save();
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y, WALL_RADIUS - 15, 0, Math.PI * 2);
        ctx.clip();

        if (isStone) {
          ctx.save();
          ctx.strokeStyle = 'rgba(54, 46, 38, 0.22)';
          ctx.lineWidth = 3.5;
          for (const sr of [145, 250, 355]) {
            ctx.beginPath();
            ctx.arc(CENTER, ARENA_Y, sr, 0, Math.PI * 2);
            ctx.stroke();
          }
          const rings = [
            { r0: 0, r1: 145, cnt: 6, off: 0.2 },
            { r0: 145, r1: 250, cnt: 10, off: 0.52 },
            { r0: 250, r1: 355, cnt: 14, off: 0.15 },
            { r0: 355, r1: WALL_RADIUS, cnt: 18, off: 0.35 }
          ];
          rings.forEach((rg) => {
            for (let i = 0; i < rg.cnt; i++) {
              const a = (i / rg.cnt) * Math.PI * 2 + rg.off;
              ctx.beginPath();
              ctx.moveTo(CENTER + Math.cos(a) * rg.r0, ARENA_Y + Math.sin(a) * rg.r0);
              ctx.lineTo(CENTER + Math.cos(a) * rg.r1, ARENA_Y + Math.sin(a) * rg.r1);
              ctx.stroke();
            }
          });
          const pebbles = [
            [-180, -140, 18, 11, 0.3], [195, -125, 22, 13, -0.4], [-240, 95, 20, 12, 0.6],
            [225, 135, 17, 10, -0.2], [-90, -255, 19, 11, 0.1], [115, 245, 21, 12, 0.5],
            [-285, -35, 16, 10, -0.5], [275, -15, 18, 11, 0.25], [-135, 210, 15, 9, -0.3],
            [145, -230, 16, 10, 0.45], [-40, 155, 14, 8, 0.2], [55, -165, 15, 9, -0.6]
          ];
          pebbles.forEach(([ox, oy, rx, ry, rot], idx) => {
            ctx.save();
            ctx.translate(CENTER + ox, ARENA_Y + oy);
            ctx.rotate(rot);
            ctx.fillStyle = idx % 2 === 0 ? 'rgba(72, 63, 53, 0.16)' : 'rgba(255, 250, 242, 0.24)';
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(54, 46, 38, 0.18)';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();
          });
          ctx.restore();
        }

        ctx.strokeStyle = stagePal?.innerRing || 'rgba(217, 119, 6, 0.22)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y, 214, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = stagePal?.emblemHalo || 'rgba(255, 166, 0, 0.12)';
        ctx.beginPath();
        ctx.arc(CENTER, ARENA_Y, 84, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const sr = k % 2 === 0 ? 58 : 26;
          const sa = (k * Math.PI) / 5 - Math.PI / 2;
          const sx = CENTER + Math.cos(sa) * sr;
          const sy = ARENA_Y + Math.sin(sa) * sr;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fillStyle = stagePal?.emblemStar || 'rgba(255, 255, 255, 0.52)';
        ctx.fill();
        ctx.restore();

        ctx.restore();
      }

      this.drawShrinkingSuddenDeathRing(ctx, now);
      this.drawWallsAndBreachZones(ctx, now);
      this.drawRandomGimmicks(ctx, now);
      this.drawStageItem(ctx, now);
      this.drawClampedSlingshotUI(ctx, now);

      // 高速ショット＆必殺SP 極太コメット＋軌道追従3重残像トレイル描画（Tier S-②）
      [this.p1, this.p2].forEach((b) => {
        if (!b || b._isFallenOut || !b.trail || !b.trail.length || this.koSequence) return;
        const sprite = getFighterDrawable(b.fighter, false);
        if (!sprite) return;
        drawComicSpCometAndTrail(ctx, b, sprite, SP_SKILL_TYPES, now);
      });

      // S-3 ミラージュ反射中：相手キャラへの細縁コミック4隅ロックオン照準（Tier A-⑦）
      [this.p1, this.p2].forEach((b) => {
        if (b && b.spMirageTargetUntil && now < b.spMirageTargetUntil) {
          const target = b === this.p1 ? this.p2 : this.p1;
          if (target) {
            drawComicSpeedLock(ctx, target, b.spMirageStartedAt, now);
          }
        }
      });

      this.raidAllies.forEach((al) => {
        const aSc = al.scaleMult || 0.88;
        const aHalf = 54 * aSc;
        const aSprite = getFighterDrawable(al.fighter, false);
        if (!aSprite) return;
        ctx.save();
        ctx.translate(al.position.x, al.position.y);
        const sqAge = now - (al.squashAt || 0);
        if (sqAge >= 0 && sqAge < 340) {
          const st = sqAge / 340;
          const wave = Math.exp(-st * 5.0) * Math.cos(st * Math.PI * 3.5) * 0.85;
          ctx.rotate(al.squashAng || 0);
          ctx.scale(Math.max(0.45, 1 - wave * 0.45), Math.max(0.45, 1 + wave * 0.50));
          ctx.rotate(-(al.squashAng || 0));
        }
        ctx.rotate(al.angle);
        ctx.drawImage(aSprite, -aHalf, -aHalf, aHalf * 2, aHalf * 2);
        ctx.restore();

        ctx.save();
        ctx.font = 'bold 13px Lilita One, "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ff8cb8';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4;
        const aLbl = `${al.allyName || '護衛'} ${al.damage || 0}%`;
        ctx.strokeText(aLbl, al.position.x, al.position.y - aHalf - 7, 130);
        ctx.fillText(aLbl, al.position.x, al.position.y - aHalf - 7, 130);
        ctx.restore();
      });

      // 共通ヘルパー：頭上2段表示（上段＝％段階色＋弾性ポップ＋点滅控えめ対応／下段＝チーム色＆色覚サポート記号）
      const drawOverheadTag = (posX, posY, halfH, dmgValRaw, tagStr, isP1Side, popAt = 0) => {
        const appSt = getAppSettings();
        const dmgVal = Math.round(dmgValRaw || 0);
        const labelX = Math.max(78, Math.min(STAGE_SIZE - 78, posX));
        const nameY = Math.max(138, posY - halfH - 10);
        const pctY = nameY - 22;

        ctx.save();
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        const isCritical = dmgVal >= 140;
        const isDanger = dmgVal >= 100;
        const isWarn = dmgVal >= 50;
        const pctFontPx = isCritical ? 29 : (isDanger ? 27 : 25);
        ctx.font = `900 ${pctFontPx}px Lilita One, sans-serif`;

        // ダメージ増加時の弾性ポップ（easings.net: easeOutElastic）
        let popSc = 1.0;
        if (popAt > 0 && !appSt.reduceFlash) {
          const popAge = (now - popAt) / 360;
          if (popAge >= 0 && popAge < 1) {
            popSc = 1.0 + (1.0 - EASINGS.easeOutElastic(popAge)) * 0.42;
          }
        }

        ctx.save();
        ctx.translate(labelX, pctY);
        ctx.scale(popSc, popSc);
        if (isDanger) {
          const pulseSpd = isCritical ? 0.011 : 0.007;
          const pulse = appSt.reduceFlash ? 0.35 : (0.5 + 0.5 * Math.sin(now * pulseSpd));
          const gCh = Math.round((isCritical ? 36 : 56) + pulse * (isCritical ? 88 : 96));
          const bCh = Math.round((isCritical ? 54 : 74) + pulse * (isCritical ? 84 : 90));
          const pctFill = `rgb(255, ${gCh}, ${bCh})`;
          ctx.save();
          if (!appSt.reduceFlash) {
            ctx.shadowColor = `rgba(255, 58, 86, ${(0.35 + pulse * 0.52).toFixed(2)})`;
            ctx.shadowBlur = (isCritical ? 12 : 9) + pulse * 12;
          }
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 6.5;
          ctx.strokeText(`${dmgVal}%`, 0, 0, 150);
          ctx.fillStyle = pctFill;
          ctx.fillText(`${dmgVal}%`, 0, 0, 150);
          ctx.restore();
        } else {
          const pctFill = isWarn ? '#ffe047' : '#ffffff';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 6.5;
          ctx.strokeText(`${dmgVal}%`, 0, 0, 150);
          ctx.fillStyle = pctFill;
          ctx.fillText(`${dmgVal}%`, 0, 0, 150);
        }
        ctx.restore();

        const dispName = appSt.colorblindAssist ? `${isP1Side ? '★' : '◆'} ${tagStr}` : tagStr;
        ctx.font = '800 15px "M PLUS Rounded 1c", sans-serif';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.6;
        ctx.fillStyle = isP1Side ? '#5ce1ff' : '#ff8cb8';
        ctx.strokeText(dispName, labelX, nameY, 150);
        ctx.fillText(dispName, labelX, nameY, 150);
        ctx.restore();
      };

      // どすこい太り用：実写キャラをまん丸○バルーン体型へぷっくり膨らませる16分割球面バルジ描画！
      const drawBulgedSprite = (sprite, halfSz, wobble) => {
        const sw = sprite.naturalWidth || sprite.width || 128;
        const sh = sprite.naturalHeight || sprite.height || 128;
        const slices = 16;
        const dstH = halfSz * 2.04;
        const topY = -dstH / 2;
        const sliceSrcH = sh / slices;
        const sliceDstH = dstH / slices;
        for (let i = 0; i < slices; i++) {
          const t = (i + 0.5) / slices; // 0(頭) 〜 0.5(お腹最大!) 〜 1(足)
          const belly = Math.sin(t * Math.PI);
          const roundW = halfSz * 2 * (1.16 + 0.72 * Math.pow(belly, 0.75) + wobble * belly);
          ctx.drawImage(
            sprite,
            0, i * sliceSrcH, sw, sliceSrcH + 0.6,
            -roundW / 2, topY + i * sliceDstH, roundW, sliceDstH + 0.7
          );
        }
      };

      // 「分身の術」で召喚した完全擬態分身（本体と100%同じ見た目・％・名前で心理戦！）
      this.clones.forEach((cl) => {
        const ownerBody = cl.ownerLabel === 'p1' ? this.p1 : this.p2;
        const cSc = cl.scaleMult || ownerBody?.scaleMult || 1.14;
        const cHalf = 54 * cSc;
        const cSprite = getFighterDrawable(cl.fighter, false);
        if (!cSprite) return;
        const isCloneFat = (ownerBody?.bigTurns || cl.bigTurns || 0) > 0;

        ctx.save();
        ctx.translate(cl.position.x, cl.position.y);
        const sqAge = now - (cl.squashAt || 0);
        if (sqAge >= 0 && sqAge < 340) {
          const st = sqAge / 340;
          const wave = Math.exp(-st * 5.0) * Math.cos(st * Math.PI * 3.5) * 0.85;
          ctx.rotate(cl.squashAng || 0);
          ctx.scale(Math.max(0.45, 1 - wave * 0.45), Math.max(0.45, 1 + wave * 0.50));
          ctx.rotate(-(cl.squashAng || 0));
        }
        ctx.rotate(cl.angle);
        if (isCloneFat) {
          drawBulgedSprite(cSprite, cHalf, Math.sin(now * 0.011) * 0.06);
        } else {
          ctx.drawImage(cSprite, -cHalf + (cl.spriteOffsetX || 0), -cHalf + (cl.spriteOffsetY || 0), cHalf * 2, cHalf * 2);
        }
        ctx.restore();

        // 本体と100%同一の2段表示（本体の最新％・チームカラー名を表示し、偽物と一目でバレない！）
        const cloneTag = this.getPlayerDisplayTag(cl.ownerLabel);
        const cloneDmg = ownerBody ? ownerBody.damage : (cl.damage || 0);
        drawOverheadTag(cl.position.x, cl.position.y, cHalf, cloneDmg, cloneTag, cl.ownerLabel === 'p1');
      });

      [this.p1, this.p2].forEach((b, idx) => {
        const label = idx === 0 ? 'p1' : 'p2';
        if (!b || b._isFallenOut || (this.koSequence && !this.koSequence.respawnInitialized && this.koSequence.fallenLabel === label)) {
          return;
        }

        let dropOffsetY = 0;
        let respawnScale = 1.0;
        if (this.koSequence && this.koSequence.respawnInitialized) {
          const rp = Math.max(0, Math.min(1, (now - this.koSequence.startAt - KO_SPOTLIGHT_MS) / 760));
          const eased = easeOutBack(rp);
          dropOffsetY = -160 * (1 - eased);
          respawnScale = 0.55 + 0.45 * eased;
        }

        const sc = Math.max(0.2, (b.scaleMult || 1.0) * respawnScale);
        const drawHalf = 54 * sc;

        // W-3 金剛アーマー中（PixiJS有効時はvfxLayerのNano Banana実画像ハニカム＋4結晶が60fps描画！）
        if ((b.armorTurns || 0) > 0 && !usePixiVfx) {
          drawComicWeightHexArmor(ctx, b.position.x, b.position.y + dropOffsetY, drawHalf, b.armorHitRippleAt, now);
        }

        // 必殺SP待機・満タン・ターボ待機（PixiJS有効時はすべて縁なし自然発光GPUオーラへ完全統一！）
        const isSpFull = this.getSpRemainingUses(b) > 0 && (b.spGauge || 0) >= 100;
        if (!usePixiVfx) {
          if (b.spArmed || b.spActiveShot) {
            drawComicStatusAura(ctx, b.position.x, b.position.y + dropOffsetY, drawHalf, 'sp_armed', now);
          } else if (isSpFull) {
            drawComicStatusAura(ctx, b.position.x, b.position.y + dropOffsetY, drawHalf, 'sp_full', now);
          } else if (b.turboReady) {
            drawComicStatusAura(ctx, b.position.x, b.position.y + dropOffsetY, drawHalf, 'turbo', now);
          }
        }

        if (Math.abs(dropOffsetY) > 3) {
          ctx.save();
          ctx.fillStyle = 'rgba(28, 16, 59, 0.26)';
          ctx.beginPath();
          ctx.ellipse(
            b.position.x,
            b.position.y + 18,
            Math.max(2, 34 * respawnScale),
            Math.max(2, 13 * respawnScale),
            0,
            0,
            Math.PI * 2
          );
          ctx.fill();
          ctx.restore();
        }

        // 太り化中（どすこい状態）：金色の枠は表示せず、人間そのものが横幅ドーンと太って見えるコミカル変形！
        const isFatBody = b.bigTurns > 0;

        // ① 顔面ペシャンコ＆ビヨーン弾力変形 ＋ 引っ張り中のパチンコ溜めスクワッシュ＆MAX微振動！
        ctx.save();
        let dragJitterX = 0;
        let dragJitterY = 0;
        let dragStretchAng = 0;
        let dragPullAmt = 0;
        if (this.dragging && this.activeDragBody === b) {
          const rdx = this.dragAnchor.x - this.dragPos.x;
          const rdy = this.dragAnchor.y - this.dragPos.y;
          const rdist = Math.hypot(rdx, rdy);
          if (rdist >= CANCEL_PULL_DIST) {
            dragPullAmt = Math.max(0, Math.min(1, (rdist - CANCEL_PULL_DIST) / Math.max(1, DRAG_MAX_DIST - CANCEL_PULL_DIST)));
            dragStretchAng = Math.atan2(rdy, rdx);
            if (dragPullAmt >= 0.90 && allowShake) {
              const vibe = (dragPullAmt - 0.88) * 16;
              dragJitterX = Math.sin(now * 0.14) * vibe;
              dragJitterY = Math.cos(now * 0.19) * vibe;
            }
          }
        }
        ctx.translate(b.position.x + dragJitterX, b.position.y + dropOffsetY + dragJitterY);

        if (dragPullAmt > 0.02) {
          ctx.rotate(dragStretchAng);
          ctx.scale(1 - dragPullAmt * 0.14, 1 + dragPullAmt * 0.13);
          ctx.rotate(-dragStretchAng);
        }

        const sqAge = now - (b.squashAt || 0);
        if (sqAge >= 0 && sqAge < 440) {
          const st = sqAge / 440;
          const wave = Math.exp(-st * 4.4) * Math.cos(st * Math.PI * 3.8) * (b.squashPower || 0.88);
          ctx.rotate(b.squashAng || 0);
          ctx.scale(Math.max(0.42, 1 - wave * 0.52), Math.max(0.42, 1 + wave * 0.58));
          ctx.rotate(-(b.squashAng || 0));
        }

        ctx.rotate(b.angle);
        const isHurt = now < b.hurtUntil;
        const hasCustomHurt = Boolean(b.fighter.hurtDataUrl || b.fighter.hurtImg || b.fighter.hurtCanvas);
        const sprite = getFighterDrawable(b.fighter, isHurt && hasCustomHurt);
        if (sprite) {
          if (isFatBody) {
            drawBulgedSprite(sprite, drawHalf, Math.sin(now * 0.011) * 0.06);
          } else {
            const offX = (b.spriteOffsetX || 0) * respawnScale;
            const offY = (b.spriteOffsetY || 0) * respawnScale;
            ctx.drawImage(sprite, -drawHalf + offX, -drawHalf + offY, drawHalf * 2, drawHalf * 2);
          }
        }

        if (isHurt) {
          // 頭上のぷっくり特大タンコブ（絆創膏つき）
          const bumpPop = 1 + 0.14 * Math.sin(now * 0.03);
          ctx.save();
          ctx.translate(6 * sc, -drawHalf * 0.74);
          ctx.scale(bumpPop, bumpPop);
          ctx.fillStyle = '#ff8fab';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.8;
          ctx.beginPath(); ctx.arc(0, 0, Math.max(3, 13 * sc), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(-4 * sc, -4 * sc); ctx.lineTo(4 * sc, 4 * sc);
          ctx.moveTo(4 * sc, -4 * sc); ctx.lineTo(-4 * sc, 4 * sc);
          ctx.stroke();
          ctx.restore();

          // マンガ風吹き出し鼻血スプラッシュ（赤水滴3連）
          ctx.fillStyle = '#ff1e42';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 1.8;
          for (let dIdx = 0; dIdx < 3; dIdx++) {
            const dx = (-16 - dIdx * 9) * sc;
            const dy = (-12 - (dIdx === 1 ? 7 : 0)) * sc;
            ctx.beginPath();
            ctx.arc(dx, dy, Math.max(2, (4.8 - dIdx * 0.9) * sc), 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          // 頭上をくるくる回るベクターピヨピヨ星＆水色しずく（OS依存絵文字を廃止し完全統一描画！）
          ctx.save();
          const orbitT = now * 0.012;
          const sx1 = Math.cos(orbitT) * 34 * sc;
          const sy1 = -drawHalf * 0.92 + Math.sin(orbitT) * 8 * sc;
          const sx2 = Math.cos(orbitT + Math.PI) * 34 * sc;
          const sy2 = -drawHalf * 0.92 + Math.sin(orbitT + Math.PI) * 8 * sc;
          // 黄金ピヨ星
          ctx.save();
          ctx.translate(sx1, sy1);
          ctx.rotate(orbitT * 1.4);
          ctx.fillStyle = '#ffe047';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const rr = (k % 2 === 0 ? 9.5 : 4.2) * sc;
            const aa = -Math.PI / 2 + (k * Math.PI) / 5;
            if (k === 0) ctx.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
            else ctx.lineTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          // 水色コミック汗しずく
          ctx.save();
          ctx.translate(sx2, sy2);
          ctx.fillStyle = '#5ce1ff';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(0, -9 * sc);
          ctx.quadraticCurveTo(8 * sc, 2 * sc, 0, 8 * sc);
          ctx.quadraticCurveTo(-8 * sc, 2 * sc, 0, -9 * sc);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          ctx.restore();

          if (!hasCustomHurt) {
            ctx.strokeStyle = '#1c103b';
            ctx.fillStyle = '#ffffff';
            ctx.lineWidth = 3;
            for (const ex of [-12 * sc, 12 * sc]) {
              ctx.beginPath(); ctx.arc(ex, -20 * sc, Math.max(2, 8 * sc), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
              ctx.beginPath(); ctx.arc(ex, -20 * sc, Math.max(1, 3.2 * sc), 0, Math.PI * 2); ctx.stroke();
            }
          }
        }
        ctx.restore();

        if (b.damage >= 90 && !this.koSequence) {
          ctx.save();
          ctx.translate(b.position.x, b.position.y + dropOffsetY - drawHalf + 4);
          for (let s = 0; s < 3; s++) {
            const orb = now * 0.0065 + (s * Math.PI * 2) / 3;
            const sx = Math.cos(orb) * 32 * sc;
            const sy = Math.sin(orb) * 10 * sc;
            ctx.save();
            ctx.translate(sx, sy);
            ctx.fillStyle = s % 2 === 0 ? '#ffe047' : '#ff477e';
            ctx.strokeStyle = '#1c103b';
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let k = 0; k < 10; k++) {
              const r = k % 2 === 0 ? 7.5 : 3.4;
              const a = -Math.PI / 2 + (k * Math.PI) / 5 + now * 0.005;
              if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
              else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
          const swBob = (now * 0.05) % 12;
          ctx.fillStyle = '#5ce1ff';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(38 * sc + swBob * 0.4, 8 + swBob * 0.5, 4.5, 7.5, 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }

        // 頭上の2段表示（共通ヘルパーで分身とも100%完全同一の見た目！）
        drawOverheadTag(
          b.position.x,
          b.position.y + dropOffsetY,
          drawHalf,
          b.damage,
          this.getPlayerDisplayTag(label),
          idx === 0,
          b.dmgPopAt || 0
        );
      });

      // 衝撃波リング描画（PixiJS有効時はNano Banana実画像クレセントリングをGPU描画！）
      this.shockRings = this.shockRings.filter((sr) => now >= sr.born - 5 && now - sr.born < sr.dur);
      if (!usePixiVfx) {
        this.shockRings.forEach((sr) => drawComicShockRing(ctx, sr, now));
      }

      // トゥーン煙パフアニメ描画（Tier B-⑫：自然膨張・ドリフト・回転フェード）
      this.smokePuffs = this.smokePuffs.filter((sp) => now >= sp.born - 5 && now - sp.born < sp.dur);
      this.smokePuffs.forEach((sp) => drawComicSmokePuff(ctx, sp, this.smokeSheetImg, now));

      // 新・コミック爆裂インパクト描画（PixiJS有効時はNano Banana 2パーツ分解×3ビート60fps GPU描画！）
      this.hitFlashes = this.hitFlashes.filter((hf) => now >= hf.born - 5 && now - hf.born < hf.dur);
      if (!usePixiVfx) {
        this.hitFlashes.forEach((hf) => drawComicBurstImpact(ctx, hf, now));
      }

      // 3種ミックス粒子＆石床ポリゴン砂煙描画（Tier A-⑥＆Tier B-⑬）
      this.particles = this.particles.filter((pt) => now >= pt.born - 5 && now - pt.born < (pt.dur || 480));
      this.particles.forEach((pt) => drawComicParticle(ctx, pt, now));

      this.popups = this.popups.filter((p) => now >= p.born - 5 && now - p.born < 860);
      this.popups.forEach((p) => {
        const age = Math.max(0, now - p.born) / 860;
        ctx.save();
        ctx.translate(p.x, p.y - age * 42);
        ctx.font = '400 29px "Reggae One", "M PLUS Rounded 1c", sans-serif';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 7.5;
        ctx.fillStyle = p.color;
        ctx.strokeText(p.text, 0, 0);
        ctx.fillText(p.text, 0, 0);
        ctx.restore();
      });

      this.drawProQuipBalloons(ctx, now);
      this.drawActiveRouletteOverlays(ctx, now);
      this.drawExtraVfx(ctx, now, usePixiVfx);
      this.drawWallVoronoiShards(ctx, now);
      this.drawFlyingDestroyedProps(ctx, now);
      this.drawEmoteBalloons(ctx, now);
      this.drawGiantSwingOverlay(ctx, now, usePixiVfx);
      this.drawTurnCutin(ctx, now);
      this.drawSpMaxCutin(ctx, now);

      // カメラズーム／シェイク座標系を閉じる
      ctx.restore();

      if (usePixi) {
        // ワールド座標系＆ルート座標系を閉じる（下地ベースのみ this.canvas に描画完了）
        ctx.restore();
        ctx.restore();

        // 上層オーバーレイ（集中線・カットイン・KO・コイントス・HUD）は専用透過キャンバスへ描画してGPU VFXの上層へ合成！
        const oCvs = this.overlayCanvas;
        const oCtx = this.overlayCtx;
        if (oCvs.width !== cw || oCvs.height !== ch) {
          oCvs.width = cw;
          oCvs.height = ch;
        }
        oCtx.setTransform(1, 0, 0, 1, 0, 0);
        oCtx.clearRect(0, 0, cw, ch);
        oCtx.save();
        oCtx.imageSmoothingEnabled = true;
        oCtx.imageSmoothingQuality = 'high';
        oCtx.lineJoin = 'round';
        oCtx.lineCap = 'round';
        oCtx.miterLimit = 2;
        oCtx.scale(layout.dpr, layout.dpr);

        oCtx.save();
        oCtx.translate(layout.viewOx, layout.viewOy);
        oCtx.scale(layout.viewScale, layout.viewScale);
        this.drawFinishZoomSpeedLines(oCtx, now);
        this.drawSlashWaveBanner(oCtx, now);
        this.drawSpCutinOverlay(oCtx, now);
        this.drawKoAndRespawnOverlay(oCtx, now);
        this.drawCoinTossOverlay(oCtx, now);
        oCtx.restore();

        this.drawArcadeHUD(oCtx, layout);
        oCtx.restore();
      } else {
        this.drawFinishZoomSpeedLines(ctx, now);
        this.drawSlashWaveBanner(ctx, now);
        this.drawSpCutinOverlay(ctx, now);
        this.drawKoAndRespawnOverlay(ctx, now);
        this.drawCoinTossOverlay(ctx, now);

        // ワールド座標系を閉じてから、画面解像度ベースの大迫力HUDを重ねる！
        ctx.restore();
        this.drawArcadeHUD(ctx, layout);

        ctx.restore();
      }
    } finally {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }

    if (usePixi) {
      if (this.canvas.style.opacity !== '0') this.canvas.style.opacity = '0';
      this.pixiHost.syncSize(layout.cssW, layout.cssH, layout.dpr);
      if (this.pixiHost.beginFrame(now)) {
        const invDpr = 1 / Math.max(0.5, layout.dpr || 1);
        const baseSp = this.pixiHost.syncCanvasBridge('baseBoard', this.canvas, this.pixiHost.layers.bgLayer, 0);
        if (baseSp) baseSp.scale.set(invDpr, invDpr);

        this.pixiHost.syncCameraTransform(layout, zoomState, camSample, CENTER, ARENA_Y);
        renderOhajikiPixiVfx(this.pixiHost, this, now);

        const hudSp = this.pixiHost.syncCanvasBridge('topOverlay', this.overlayCanvas, this.pixiHost.layers.hudLayer, 0);
        if (hudSp) hudSp.scale.set(invDpr, invDpr);

        this.pixiHost.endAndRender();
      }
    } else {
      if (this.canvas.style.opacity === '0') this.canvas.style.opacity = '1';
      battleShaderFX.renderFrom2D(this.canvas, now);
    }
  }

  spawnWallVoronoiShards(wall, impactVel = { x: 0, y: 0 }, isSp = false, wasIntact = false) {
    if (!wall || !this.wallShardPool) return;
    const now = performance.now();
    const cells = buildVoronoiRectShards(110, 14, isSp ? 6 : 5, 2);
    const cosA = Math.cos(wall.angle || 0);
    const sinA = Math.sin(wall.angle || 0);
    const outX = Math.cos(wall.theta || 0);
    const outY = Math.sin(wall.theta || 0);
    const pal = this.stageSpec?.palette;
    const fillCol = wall.isRepaired
      ? (pal?.wallRepaired || WALL_REPAIRED_COLOR)
      : (wall.baseColor || pal?.wallBase || WALL_BASE_COLOR);
    const hiCol = pal?.shardHighlight || 'rgba(255, 255, 255, 0.55)';
    const boost = isSp ? 1.55 : 1.0;

    for (const cell of cells) {
      const s = this.wallShardPool.acquire();
      const wx = wall.position.x + cell.cx * cosA - cell.cy * sinA;
      const wy = wall.position.y + cell.cx * sinA + cell.cy * cosA;
      const jitterAng = (Math.random() - 0.5) * 1.1;
      const radialSpd = (6.5 + Math.random() * 8.5) * boost;
      const dirX = outX * Math.cos(jitterAng) - outY * Math.sin(jitterAng);
      const dirY = outX * Math.sin(jitterAng) + outY * Math.cos(jitterAng);

      s.x = wx;
      s.y = wy;
      s.vx = dirX * radialSpd + (impactVel.x || 0) * 0.42;
      s.vy = dirY * radialSpd + (impactVel.y || 0) * 0.42;
      s.angle = wall.angle || 0;
      s.vAngle = (Math.random() - 0.5) * (isSp ? 0.36 : 0.24);
      s.pts = cell.pts;
      s.cellCx = cell.cx;
      s.cellCy = cell.cy;
      s.texKind = (wasIntact && !wall.isRepaired) ? 'intact' : 'cracked';
      s.color = fillCol;
      s.highlight = hiCol;
      s.born = now;
      s.dur = isSp ? 760 : 620;
    }
  }

  drawWallVoronoiShards(ctx, now) {
    if (!this.wallShardPool) return;
    const intactReady = !this._legacyStageRender && Boolean(this.wallIntactImg && this.wallIntactImg.complete && this.wallIntactImg.naturalWidth > 0);
    const crackedReady = !this._legacyStageRender && Boolean(this.wallCrackedImg && this.wallCrackedImg.complete && this.wallCrackedImg.naturalWidth > 0);

    this.wallShardPool.forEachActive((s) => {
      const age = now - s.born;
      if (age < 0 || age >= s.dur || !s.pts || s.pts.length < 3) {
        s._active = false;
        return;
      }
      const p = age / s.dur;
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.94;
      s.vy *= 0.94;
      s.angle += s.vAngle;

      const alpha = Math.max(0, 1 - Math.pow(p, 1.8));
      const scale = Math.max(0.25, 1 - p * 0.35);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.scale(scale, scale);

      ctx.beginPath();
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (let i = 1; i < s.pts.length; i++) {
        ctx.lineTo(s.pts[i].x, s.pts[i].y);
      }
      ctx.closePath();

      const shardImg = (s.texKind === 'cracked' && crackedReady)
        ? this.wallCrackedImg
        : (intactReady ? this.wallIntactImg : null);

      if (shardImg) {
        // 実画像ボロノイ破片：元の3Dクッション壁テクスチャの該当断片をそのまま切り出して飛散！
        ctx.save();
        ctx.clip();
        ctx.drawImage(shardImg, -113 - (s.cellCx || 0), -17 - (s.cellCy || 0), 226, 34);
        // 断面ツヤハイライト
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fill();
        ctx.restore();
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.stroke();
      } else {
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.lineWidth = 3.2;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#1c103b';
        ctx.stroke();

        // 破片のツヤハイライト（立体感）
        ctx.beginPath();
        ctx.moveTo(s.pts[0].x * 0.65, s.pts[0].y * 0.65);
        ctx.lineTo(s.pts[1].x * 0.65, s.pts[1].y * 0.65);
        ctx.lineTo(s.pts[2].x * 0.65, s.pts[2].y * 0.65);
        ctx.closePath();
        ctx.fillStyle = s.highlight;
        ctx.fill();
      }
      ctx.restore();
    });
  }

  drawGiantSwingOverlay(ctx, now, usePixiVfx = false) {
    if (!this.activeSwing) return;
    const hasPixiVortex = usePixiVfx && Boolean(this.pixiHost?.getTexture('roll_vortex_swirl'));
    drawComicRollVortex(ctx, this.activeSwing, now, { skipRibbons: hasPixiVortex });
  }

  drawSpCutinOverlay(ctx, now) {
    const ci = this.spCutin;
    if (!ci) return;
    const sprite = getFighterDrawable(ci.actor?.fighter, false);
    drawComicSpCutin(ctx, ci, sprite, SP_SKILL_TYPES, CENTER, ARENA_Y, now);
  }

  getRenderCanvas() {
    return this.pixiHost?.getOutputCanvas() || this.canvas;
  }

  destroy() {
    this.running = false;
    this.spCutin = null;
    this.activeSwing = null;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    this.pixiHost?.destroy();
    this.pixiHost = null;
    this._floorCacheCanvas = null;
    this._floorCacheKey = '';
    this.overlayCanvas = null;
    this.overlayCtx = null;
    this.events?.clear();
    this.wallShardPool?.clear();
    this.timers?.clearAll();
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('mouseup', this.onUp);
    this.canvas.removeEventListener('touchstart', this.onDown);
    window.removeEventListener('touchmove', this.onMove);
    window.removeEventListener('touchend', this.onUp);
    window.removeEventListener('touchcancel', this.onUp);
    // 他の4ミニゲーム用にCanvas解像度を標準1080x1080へ戻す
    this.canvas.width = 1080;
    this.canvas.height = 1080;
  }
}
