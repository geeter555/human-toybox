import planck from 'planck';
import { playSE, playComboChime, playComicFoley, setBgmIntensity, playJingle, announceAction, getAppSettings } from './audio.js';
import { getFighterDrawable } from './cutout.js';
import { resolvePlayerAvatar, drawAvatarInsideRect } from './profile_avatar.js';
import { PTM, createPlanckHumanBody, computeBodyWorldBoundsPx, getHumanLocalComPx } from './tower_physics.js';
import { TraumaCamera, EASINGS } from './juice.js';
import { battleShaderFX } from './fx_shader.js';
import { getTowerStageSpec } from './stage_loader.js';
import { t } from './i18n.js';
import { MATCH_PHASES, MatchPhaseMachine, CommandLog, GameEventQueue, PausableTimers } from './game_core.js';
import { PixiStageHost } from './pixi_stage.js';
import { TOWER_PIXI_VFX_ASSETS, syncTowerPixiCamera, renderTowerPixiVfx } from './pixi_tower_vfx.js';

const { World, Vec2, Box, RevoluteJoint } = planck;

const TOWER_STAGE_ASSET_URLS = {
  bg_sky: '/assets/stage/tower/bg_tower_sky.jpg',
  pedestal_standard: '/assets/stage/tower/pedestal_standard.png',
  pedestal_narrow: '/assets/stage/tower/pedestal_narrow.png',
  pedestal_seesaw: '/assets/stage/tower/pedestal_seesaw.png',
  seesaw_fulcrum: '/assets/stage/tower/seesaw_fulcrum.png',
  hud_score_crest: '/assets/ui/hud_tower_score_emblem_3d.png',
  hud_timer_medal: '/assets/ui/hud_timer_medal_3d.png',
  sweat_drop: '/assets/vfx/tower/sweat_drop_3d.png'
};
const _towerStageAssetCache = new Map();
let _towerStageAssetsBooted = false;

function ensureTowerStageAssetsLoaded() {
  if (_towerStageAssetsBooted) return;
  _towerStageAssetsBooted = true;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  for (const [key, url] of Object.entries(TOWER_STAGE_ASSET_URLS)) {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    _towerStageAssetCache.set(key, img);
  }
}

function getTowerStageAsset(key) {
  const img = _towerStageAssetCache.get(key);
  if (img && img.complete && img.naturalWidth > 0) return img;
  return null;
}

const WORLD_CENTER_X = 360;
const PEDESTAL_TOP_Y = 560;
const LAVA_Y = 648;
const FALL_OUT_Y = 678;
const FIXED_DT_SEC = 1 / 60;
const SUB_STEPS = 3; // Box2D 3倍サブステップ × 12/8反復で高積み荷重伝達＆ゼロ貫通を両立
const PX_PER_METER = PTM;
const ROT_STEP_RAD = Math.PI / 12; // 15°刻み（24段階で繊細に角度調整可能）
const BASE_SPRITE_SIZE = 112; // 画面上での基準キャラサイズ（112px ≒ 実寸1.65m）
const SEESAW_MAX_ANGLE = (25 * Math.PI) / 180; // シーソー最大傾斜角：25°（スリルと立て直しの黄金バランス）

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

export class KumitaisoBridgeGame {
  constructor(canvas, p1Fighter, p2Fighter, callbacks, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.p1Fighter = p1Fighter;
    this.p2Fighter = p2Fighter;
    this.callbacks = callbacks;
    this.net = opts.net || null;
    this.isOnline = Boolean(this.net);
    this.isLocal2P = Boolean(opts.isLocal2P && !this.isOnline);
    this.myLabel = (!this.isOnline || this.net.role === 'host') ? 'p1' : 'p2';

    this.p1Name = String(opts.p1Name || 'プレイヤー1').slice(0, 6);
    this.p2Name = String(opts.p2Name || (this.isOnline ? 'ゲスト2P' : this.isLocal2P ? 'プレイヤー2' : 'CPU')).slice(0, 6);
    this.p1AvatarImg = opts.p1AvatarImg || null;
    this.p2AvatarImg = opts.p2AvatarImg || null;
    this.cpuDifficulty = (opts.cpuDifficulty === 'weak' || opts.cpuDifficulty === 'strong') ? opts.cpuDifficulty : 'normal';

    // ルール設定（Tiled互換JSON駆動：標準台座 / 細長台座 / シーソー台座）
    const st = opts.bridgeStage;
    this.stageMode = (st === 'narrow' || st === 'seesaw') ? st : 'standard';
    this.stageSpec = getTowerStageSpec(this.stageMode);
    this.phaseMachine = new MatchPhaseMachine(MATCH_PHASES.INTRO_READY);
    this.commandLog = new CommandLog('tower', Number(opts.matchSeed) || 0);
    this.events = new GameEventQueue();
    const sz = opts.bridgeSizeMode;
    this.sizeMode = (sz === 'mini' || sz === 'big') ? sz : 'normal';
    this.sizeScale = this.sizeMode === 'mini' ? 0.78 : (this.sizeMode === 'big' ? 1.28 : 1.0);
    const wm = opts.bridgeWindMode;
    this.windMode = (wm === 'always' || wm === 'late') ? wm : 'off';
    this.turnTimeLimitSec = (opts.bridgeTurnSec === 30 || opts.bridgeTurnSec === 0) ? opts.bridgeTurnSec : 20;
    this.bestStackCount = Math.max(0, Number(opts.bestStackCount) || 0);

    // 試合開始時の先攻をシード連動コイントスでランダム決定！
    this.baseSeed = Number(opts.matchSeed) || Math.floor(Math.random() * 899999 + 100000);
    const coinRng = mulberry32(this.baseSeed ^ 0x5f3759df);
    this.initialStarter = coinRng() < 0.5 ? 'p1' : 'p2';
    this.coinToss = null;
    this.turnInputUnlockAt = 0;

    this.rosterPool = (Array.isArray(opts.rosterPool) && opts.rosterPool.length > 0)
      ? opts.rosterPool.slice()
      : [p1Fighter, p2Fighter].filter(Boolean);
    this.deckBag = [];
    this.lastPickedId = null;
    this.rng = (() => {
      let a = (Number(opts.matchSeed) >>> 0) || 20260401;
      return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;
    this.lastAimSentAt = 0;

    this.readyLocked = true;
    this.finished = false;
    this.turnOwner = this.initialStarter;
    this.waitingSettle = false;
    this.settleTimer = 0;
    this.calmFrames = 0;
    this.lastDropper = this.initialStarter;
    this.turnStartAt = 0;
    this.lastTickSec = -1;
    this.turnCutin = null;
    this.finishAnim = null;
    this.finishRevealed = false;
    this.finishDidIWin = false;
    this.urgentPulseAt = 0;

    // 投下位置・角度・現在待機中の人間
    this.cursorX = WORLD_CENTER_X;
    this.cursorAngle = 0;
    this.currentDropFighter = this.pickNextDropFighter(this.initialStarter);
    this.rotateFlashAt = 0;

    // カメラ追従＆ワンタップ全体ズーム（右下ミニマップタップでも切替可能！）
    this.cameraY = 0;
    this.overviewZoom = false;
    this.zoomLerp = 0;
    this.minimapRect = null;
    this.peakHeightM = 0;
    this.emoteBubbles = [];
    this._lastStampFabKey = '';
    this.bestRecordBeaten = false;

    // 物理・演出ステート（Planck.js / Box2D ベース）
    this.stackedHumans = [];
    this.bodyToHuman = new Map();
    this.stressContacts = [];
    this.popups = [];
    this.particles = [];
    this.windStreaks = [];
    this.towerLandFx = [];
    this.towerCelebrateFx = [];
    this.towerSplashFx = [];
    this._aimGuideState = null;
    this._legacyTowerRender = false;
    this.camShake = new TraumaCamera({ maxPx: 18, maxRot: 0.012, decayPerSec: 2.2 });
    this._shakeLegacy = 0;
    this.stackPopAt = 0;
    this.wobbleDanger = false;
    this.hadDangerDuringSettle = false;
    this.prevSeesawTiltAbs = 0;
    this.lastMilestoneM = 0;

    // 商用3Dステージアセット＆PixiJS v8 共通GPU描画ホストを初期化
    ensureTowerStageAssetsLoaded();
    this.pixiHost = new PixiStageHost(canvas, { preloadAssets: TOWER_PIXI_VFX_ASSETS });
    this.overlayCanvas = (typeof document !== 'undefined' && typeof document.createElement === 'function')
      ? document.createElement('canvas')
      : null;
    this.overlayCtx = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;

    // 風ステート（無風時は常に0）
    this.windDir = Math.random() < 0.5 ? 1 : -1;
    this.windStrength = 0;
    this.targetWindStrength = 0;

    this.cpuTimer = null;
    this.finishTimer = null;
    this.cheerTimer = null;
    this.paused = false;
    this.pausedAt = 0;
    this.timers = new PausableTimers();

    // ドラッグ＆タップ誤爆防止用ポインタ状態
    this.pointerActive = false;
    this.pointerId = null;
    this.pointerDownX = 0;
    this.pointerDownY = 0;
    this.pointerDownAt = 0;
    this.pointerStartCursorX = WORLD_CENTER_X;
    this.pointerMoved = false;

    // Planck.js (Box2D) ワールド：高精度2D剛体ソルバーで実写輪郭の引っかかりを再現！
    this.world = new World(Vec2(0, 12.2));
    this.setupPedestal();
    this.bindCollisionEvents();
    this.bindInput();
  }

  get shake() {
    return this._shakeLegacy || 0;
  }

  set shake(val) {
    const v = Number(val) || 0;
    this._shakeLegacy = v;
    if (v > 0.4 && this.camShake) {
      this.camShake.addFromLegacyShake(v, 0, 1);
    }
  }

  setupPedestal() {
    // Tiled互換JSONステージ定義から台座寸法・摩擦・シーソー物理パラメータを一括読込！
    const spec = this.stageSpec || getTowerStageSpec(this.stageMode);
    this.pedestalWidth = spec.width;
    this.pedestalHeight = spec.height;
    const pedCenterY = spec.topY + this.pedestalHeight / 2;

    if (spec.dynamic) {
      this.pedestalAnchor = this.world.createBody({
        type: 'static',
        position: Vec2(WORLD_CENTER_X / PTM, pedCenterY / PTM)
      });
      this.pedestalBody = this.world.createDynamicBody({
        position: Vec2(WORLD_CENTER_X / PTM, pedCenterY / PTM),
        angularDamping: spec.angularDamping, // 油圧ダンパーのようにジワッと重厚に傾く（即死防止！）
        allowSleep: false
      });
      // 重厚な鉄芯入りシーソー板（高グリップ摩擦）
      this.pedestalBody.createFixture(
        Box(this.pedestalWidth / 2 / PTM, this.pedestalHeight / 2 / PTM),
        { density: spec.density, friction: spec.friction, restitution: spec.restitution }
      );
      // 両端の極小滑り止めリップで、わずかな傾きでの即滑落を防ぎつつカウンターウェイト戦を実現！
      const lipW = spec.edgeLipWidth / PTM;
      const lipH = spec.edgeLipHeight / PTM;
      const lipX = (this.pedestalWidth / 2 - 4) / PTM;
      const lipY = -(this.pedestalHeight / 2 + 2.5) / PTM;
      this.pedestalBody.createFixture(
        Box(lipW / 2, lipH / 2, Vec2(-lipX, lipY), 0),
        { density: 1.5, friction: spec.friction, restitution: spec.restitution }
      );
      this.pedestalBody.createFixture(
        Box(lipW / 2, lipH / 2, Vec2(lipX, lipY), 0),
        { density: 1.5, friction: spec.friction, restitution: spec.restitution }
      );
      const maxAng = spec.maxAngleRad || SEESAW_MAX_ANGLE;
      this.seesawPivot = this.world.createJoint(
        RevoluteJoint(
          { enableLimit: true, lowerAngle: -maxAng, upperAngle: maxAng }, // 最大傾斜 ±25° で迫力ある傾き＆カウンターウェイト戦！
          this.pedestalAnchor,
          this.pedestalBody,
          Vec2(WORLD_CENTER_X / PTM, pedCenterY / PTM)
        )
      );
    } else {
      this.pedestalAnchor = null;
      this.pedestalBody = this.world.createBody({
        type: 'static',
        position: Vec2(WORLD_CENTER_X / PTM, pedCenterY / PTM)
      });
      this.pedestalBody.createFixture(
        Box(this.pedestalWidth / 2 / PTM, this.pedestalHeight / 2 / PTM),
        { friction: spec.friction, restitution: spec.restitution }
      );
      this.seesawPivot = null;
    }

    this.pedestal = {
      position: { x: WORLD_CENTER_X, y: pedCenterY },
      angle: 0,
      angularVelocity: 0
    };
  }

  bindCollisionEvents() {
    this.world.on('begin-contact', (contact) => {
      const now = performance.now();
      const bodyA = contact.getFixtureA()?.getBody();
      const bodyB = contact.getFixtureB()?.getBody();
      const humA = this.bodyToHuman.get(bodyA);
      const humB = this.bodyToHuman.get(bodyB);
      if (!humA && !humB) return;

      let contactPx = null;
      try {
        const wm = contact.getWorldManifold(null);
        if (wm && wm.points && wm.points.length > 0) {
          contactPx = { x: wm.points[0].x * PTM, y: wm.points[0].y * PTM };
        }
      } catch (_) {}

      const hits = [];
      if (humA) hits.push(humA);
      if (humB && humB !== humA) hits.push(humB);

      for (const hum of hits) {
        if (!hum.landedOnce) {
          hum.landedOnce = true;
          hum.landedAt = now;
          // 着地直後の過剰な跳ね返り・横弾きを軽く吸収するソフトクッション（約2フレーム＝6サブステップのみ）
          hum.landingCushionSteps = 6;
          playSE('glue', 0.72);
          this.shake = Math.max(this.shake, 2.2);
        }
      }
    });

    // Box2D の実接触反力（Normal / Tangent Impulse）を読み取り、負荷集中接点をリアルタイム検出！
    this.world.on('post-solve', (contact, impulse) => {
      if (!impulse) return;
      const bodyA = contact.getFixtureA()?.getBody();
      const bodyB = contact.getFixtureB()?.getBody();
      const humA = this.bodyToHuman.get(bodyA);
      const humB = this.bodyToHuman.get(bodyB);
      if (!humA && !humB) return;

      const nImp = (impulse.normalImpulses?.[0] || 0) + (impulse.normalImpulses?.[1] || 0);
      const tImp = Math.abs(impulse.tangentImpulses?.[0] || 0) + Math.abs(impulse.tangentImpulses?.[1] || 0);
      if (humA) {
        humA.stepNormalImp += nImp;
        humA.stepShearImp += tImp;
      }
      if (humB) {
        humB.stepNormalImp += nImp;
        humB.stepShearImp += tImp;
      }

      // 既に積まれたキャラの支点に強い荷重・横滑りせん断負荷が集中したら「きしみ接点」を記録
      const highShear = tImp > 0.24 && nImp > 0.35;
      const highLoad = nImp > 1.35 && ((humA && humA.landedOnce) || (humB && humB.landedOnce));
      if ((highShear || highLoad) && this.stressContacts.length < 10) {
        try {
          const wm = contact.getWorldManifold(null);
          if (wm && wm.points && wm.points.length > 0) {
            const pt = wm.points[0];
            this.stressContacts.push({
              x: pt.x * PTM,
              y: pt.y * PTM,
              intensity: Math.min(1, Math.max(nImp / 2.2, tImp / 0.55)),
              born: performance.now()
            });
          }
        } catch (_) {}
      }
    });
  }

  syncBodiesToPixelState() {
    if (this.pedestalBody && this.pedestal) {
      const pp = this.pedestalBody.getPosition();
      this.pedestal.position.x = pp.x * PTM;
      this.pedestal.position.y = pp.y * PTM;
      this.pedestal.angle = this.pedestalBody.getAngle();
      this.pedestal.angularVelocity = this.pedestalBody.getAngularVelocity();
    }

    for (const h of this.stackedHumans) {
      const p = h.body.getPosition();
      const wc = h.body.getWorldCenter();
      const v = h.body.getLinearVelocity();
      h.position.x = p.x * PTM;
      h.position.y = p.y * PTM;
      h.worldCom.x = wc.x * PTM;
      h.worldCom.y = wc.y * PTM;
      h.angle = h.body.getAngle();
      h.velocity.x = v.x;
      h.velocity.y = v.y;
      h.angularVelocity = h.body.getAngularVelocity();
      h.bounds = computeBodyWorldBoundsPx(h.body);

      // 接触反力と角速度から「いま身体にかかっている負荷度（0..1）」を平滑化
      const rawStress = Math.min(1.2, (h.stepNormalImp * 0.28) + (h.stepShearImp * 1.15) + (Math.abs(h.angularVelocity) * 0.45));
      h.stress = h.stress * 0.84 + rawStress * 0.16;
      h.stepNormalImp = 0;
      h.stepShearImp = 0;
    }
  }

  pickNextDropFighter(ownerLabel) {
    if (this.rosterPool.length === 1) {
      return this.rosterPool[0];
    }
    if (this.rosterPool.length === 0) {
      return ownerLabel === 'p1' ? this.p1Fighter : this.p2Fighter;
    }
    // 完全ランダム選出（同じキャラが連続で降ることもあり／シード連動rngでオンライン同期は完全一致！）
    const r = this.rng ? this.rng() : Math.random();
    const idx = Math.max(0, Math.min(this.rosterPool.length - 1, Math.floor(r * this.rosterPool.length)));
    const picked = this.rosterPool[idx] || this.rosterPool[0];
    this.lastPickedId = picked?.id || null;
    return picked;
  }

  getCursorBounds() {
    const pad = Math.max(155, this.pedestalWidth * 0.5 + 84);
    return {
      minX: Math.max(46, WORLD_CENTER_X - pad),
      maxX: Math.min(674, WORLD_CENTER_X + pad)
    };
  }

  getActiveTurnOwnerForHud() {
    if (this.finished || this.readyLocked || this.coinToss) return null;
    return this.turnOwner === 'p1' ? 'p1' : (this.turnOwner === 'p2' ? 'p2' : null);
  }

  canIControlNow() {
    if (this.paused || this.readyLocked || this.coinToss || this.finished || this.waitingSettle) return false;
    if (performance.now() < (this.turnInputUnlockAt || 0)) return false;
    if (this.isLocal2P) return true;
    if (this.isOnline) return this.turnOwner === this.myLabel;
    return this.turnOwner === 'p1';
  }

  toggleOverviewZoom() {
    this.overviewZoom = !this.overviewZoom;
    playSE('cursor', 0.65);
  }

  rotateLeft() {
    if (!this.canIControlNow()) return;
    this.cursorAngle -= ROT_STEP_RAD;
    this.rotateFlashAt = performance.now();
    playComicFoley('rot_click', 0.56);
  }

  rotateRight() {
    if (!this.canIControlNow()) return;
    this.cursorAngle += ROT_STEP_RAD;
    this.rotateFlashAt = performance.now();
    playComicFoley('rot_click', 0.56);
  }

  moveLeft() {
    if (!this.canIControlNow()) return;
    const { minX } = this.getCursorBounds();
    this.cursorX = Math.max(minX, this.cursorX - 18);
    playSE('cursor', 0.52);
  }

  moveRight() {
    if (!this.canIControlNow()) return;
    const { maxX } = this.getCursorBounds();
    this.cursorX = Math.min(maxX, this.cursorX + 18);
    playSE('cursor', 0.52);
  }

  dropCurrentHuman() {
    if (!this.canIControlNow()) return;
    const owner = this.turnOwner;
    this.commandLog.record('DROP_CHAR', owner, {
      x: Math.round(this.cursorX),
      angle: Number(this.cursorAngle.toFixed(3)),
      fighterId: this.currentDropFighter?.id || ''
    });
    this.phaseMachine.transition(MATCH_PHASES.PHYSICS_RESOLVE, { owner });
    this.spawnTowerHuman(this.cursorX, this.cursorAngle, owner, this.currentDropFighter);
    if (this.isOnline) {
      this.net.send({
        kind: 'tower_drop',
        x: this.cursorX,
        angle: this.cursorAngle,
        owner,
        fighterId: this.currentDropFighter?.id || ''
      });
    }
  }

  getTopTowerY() {
    let minY = PEDESTAL_TOP_Y;
    for (const h of this.stackedHumans) {
      const topOfBody = h.bounds ? h.bounds.min.y : (h.position.y - 46 * this.sizeScale);
      if (topOfBody < minY) minY = topOfBody;
    }
    return minY;
  }

  // v15.0: カメラ＆全体ズーム基準用の「着地済みタワー頂上Y」（落下中の1体を除外して投下時のカメラブレ・ズーム戻りを完全根絶！）
  getSettledTopTowerY() {
    const settledHumans = (this.waitingSettle && this.stackedHumans.length > 0)
      ? this.stackedHumans.slice(0, -1)
      : this.stackedHumans;
    let minY = PEDESTAL_TOP_Y;
    for (const h of settledHumans) {
      const topOfBody = h.bounds ? h.bounds.min.y : (h.position.y - 46 * this.sizeScale);
      if (topOfBody < minY) minY = topOfBody;
    }
    return minY;
  }

  getCurrentTowerHeightMeters() {
    if (this.stackedHumans.length === 0) return 0;
    const settledHumans = this.waitingSettle
      ? this.stackedHumans.slice(0, -1)
      : this.stackedHumans;
    if (settledHumans.length === 0) return 0;
    let minY = PEDESTAL_TOP_Y;
    for (const h of settledHumans) {
      const topY = h.bounds ? h.bounds.min.y : (h.position.y - 46 * this.sizeScale);
      if (topY < minY) minY = topY;
    }
    return Math.max(0, (PEDESTAL_TOP_Y - minY) / PX_PER_METER);
  }

  computeViewLayout() {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(300, Math.round(rect.width || window.innerWidth || 720));
    const cssH = Math.max(300, Math.round(rect.height || window.innerHeight || 720));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const isCompact = cssW < 720;

    // 右上フローティングツール（「⚙ 設定」＋グランプリ時「GP 1/3」）の実寸を動的計測し、PC/スマホ両方で0px干渉を保証！
    let toolsRightReservePx = isCompact ? 0 : 124;
    let toolsBottomPx = isCompact ? 38 : 0;
    if (typeof document !== 'undefined') {
      const toolsEl = document.querySelector('.battle-floating-tools');
      if (toolsEl && typeof toolsEl.getBoundingClientRect === 'function') {
        const tr = toolsEl.getBoundingClientRect();
        if (tr.width > 12 && tr.height > 12) {
          const overlapFromRight = Math.max(0, (rect.right || cssW) - tr.left);
          toolsRightReservePx = Math.max(toolsRightReservePx, Math.ceil(overlapFromRight + 14));
          toolsBottomPx = Math.max(toolsBottomPx, Math.ceil(tr.bottom - (rect.top || 0)));
        }
      }
    }

    const hudTopY = isCompact ? Math.max(46, Math.ceil(toolsBottomPx + 8)) : 10;
    const hudH = isCompact ? 56 : 66;
    const subHudH = isCompact ? 48 : 56;
    const hudSafeBottomPx = hudTopY + hudH + subHudH + 10;

    // PCは縦幅基準で広くパノラマ表示、スマホ縦画面は広い台座が左右余白付きで収まる横幅580px基準！
    const normalScale = isCompact
      ? Math.min(cssW / 580, cssH / 700)
      : Math.min(cssH / 730, cssW / 720);

    // 全体ズームアウト時：着地済みタワー頂上基準でスケールを完全固定（投下中に落下キャラでズームが一瞬戻る／ブレるバグを根絶！）
    const settledTopY = this.getSettledTopTowerY();
    const overviewWorldTop = Math.min(PEDESTAL_TOP_Y - 380, settledTopY - 210);
    const overviewWorldH = Math.max(460, (LAVA_Y + 30) - overviewWorldTop);
    const availH = Math.max(220, cssH - hudSafeBottomPx - 48);
    const overviewScale = Math.min(normalScale, availH / overviewWorldH);

    const z = this.zoomLerp || 0;
    const scale = normalScale + (overviewScale - normalScale) * z;

    const originX = cssW / 2 - WORLD_CENTER_X * scale;
    const bottomWaterMargin = isCompact ? 46 : 42;
    const originY = cssH - bottomWaterMargin - LAVA_Y * scale;

    const view = {
      cssW,
      cssH,
      dpr,
      isCompact,
      scale,
      normalScale,
      originX,
      originY,
      hudTopY,
      hudH,
      hudSafeBottomPx,
      toolsRightReservePx,
      toolsBottomPx
    };
    this.lastView = view;
    return view;
  }

  getDropWorldY(view) {
    const topY = this.getSettledTopTowerY();
    const desired = topY - Math.round(154 * Math.max(0.95, this.sizeScale));
    const minScreenY = view.hudSafeBottomPx + Math.round(62 * this.sizeScale * view.scale);
    const minWorldY = this.cameraY + (minScreenY - view.originY) / view.scale;
    return Math.max(minWorldY, Math.min(PEDESTAL_TOP_Y - 185, desired));
  }

  computeLandingGuideY(x, startWorldY) {
    let bestY = LAVA_Y;
    const p1 = Vec2(x / PTM, startWorldY / PTM);
    const p2 = Vec2(x / PTM, (LAVA_Y + 8) / PTM);
    if (p2.y > p1.y + 0.02) {
      this.world.rayCast(p1, p2, (_fixture, point, _normal, fraction) => {
        const hitY = point.y * PTM;
        if (hitY < bestY) bestY = hitY;
        return fraction;
      });
    }
    return bestY;
  }

  /**
   * Planck.js (Box2D) によるリアル人体剛体生成：
   * - 64x64 Marching Squares 滑らか輪郭＋凸ポリゴン分割（階段ガタつきゼロ）
   * - 3D厚み＆人体質量分布（お尻・胴体がズッシリ重く、手足・首が軽い引っ掛けフック！）
   * - Box2D が真の重心 (worldCom) と慣性モーメントを厳密計算し、描画位置はスプライト中心と完全一致！
   */
  createExactHumanBody(spriteCenterX, spriteCenterY, angle, fighter, ownerLabel) {
    const spriteSize = BASE_SPRITE_SIZE * this.sizeScale;
    const created = createPlanckHumanBody(
      this.world,
      spriteCenterX,
      spriteCenterY,
      angle,
      spriteSize,
      fighter,
      ownerLabel
    );
    const body = created.body;
    const wc = body.getWorldCenter();

    const hum = {
      isTowerHuman: true,
      body,
      fighter,
      owner: ownerLabel,
      sizeScale: this.sizeScale,
      spriteSize,
      spriteOffsetX: 0,
      spriteOffsetY: 0,
      position: { x: spriteCenterX, y: spriteCenterY },
      worldCom: { x: wc.x * PTM, y: wc.y * PTM },
      angle,
      velocity: { x: 0, y: 0 },
      angularVelocity: 0,
      bounds: computeBodyWorldBoundsPx(body),
      mass: created.mass,
      fixtureCount: created.fixtureCount,
      landedOnce: false,
      landedAt: 0,
      landingCushionSteps: 0,
      stress: 0,
      stepNormalImp: 0,
      stepShearImp: 0
    };
    this.bodyToHuman.set(body, hum);
    return hum;
  }

  spawnTowerHuman(x, angle, ownerLabel, fighterOverride = null) {
    const f = fighterOverride || this.currentDropFighter || (ownerLabel === 'p1' ? this.p1Fighter : this.p2Fighter);
    const view = this.computeViewLayout();
    const dropY = this.getDropWorldY(view);

    const hum = this.createExactHumanBody(x, dropY, angle, f, ownerLabel);
    this.stackedHumans.push(hum);

    this.lastDropper = ownerLabel;
    this.prevSeesawTiltAbs = this.stageMode === 'seesaw' && this.pedestal ? Math.abs(this.pedestal.angle || 0) : 0;
    this.waitingSettle = true;
    this.settleTimer = performance.now();
    this.calmFrames = 0;
    this.hadDangerDuringSettle = false;
    this.wobbleDanger = false;

    playSE('pop', 0.82);
    const whoName = ownerLabel === 'p1' ? this.p1Name : this.p2Name;
    announceAction('bridge_drop', `${whoName}、\n${this.stackedHumans.length}体目投下ァ！`, { minGapMs: 650 });
    this.callbacks.onTurn?.(`バランス判定中（現在 ${this.stackedHumans.length}体積み）`);
  }

  isWindActiveNow() {
    if (this.windMode === 'off') return false;
    if (this.windMode === 'always') return true;
    return this.stackedHumans.length >= 6;
  }

  refreshWindForTurn() {
    if (!this.isWindActiveNow()) {
      this.targetWindStrength = 0;
      return;
    }
    const rnd = this.rng ? this.rng() : Math.random();
    const rnd2 = this.rng ? this.rng() : Math.random();
    this.windDir = rnd < 0.5 ? 1 : -1;
    const base = this.windMode === 'always' ? 0.55 : 0.45;
    const extra = Math.min(0.45, Math.max(0, this.stackedHumans.length - 5) * 0.06);
    this.targetWindStrength = Math.min(1.0, base + extra * rnd2);
  }

  spawnDustBurst(_x, _y, _color, _count = 8) {
    // 視認性最優先のため着地エフェクトは無効化
  }

  spawnCelebrateBurst(_x, _y, _color = '#ffe047') {
    // 視認性最優先のため耐えた・お祝い時の光エフェクトは無効化
  }

  spawnWaterSplash(x, y) {
    const now = performance.now();
    this.towerSplashFx.push({ x, y, born: now, dur: 760 });
    for (let i = 0; i < 22; i++) {
      const a = -Math.PI * (0.15 + Math.random() * 0.7);
      const sp = 3.5 + Math.random() * 6.5;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 34,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: 3.5 + Math.random() * 4.8,
        color: i % 3 === 0 ? '#ffffff' : (i % 2 === 0 ? '#ffb35c' : '#ff5e78'),
        born: now,
        dur: 680 + Math.random() * 260
      });
    }
  }

  addPopup(text, x, y, color = '#ffe047') {
    this.popups.push({ text, x, y, color, born: performance.now(), dur: 1100 });
  }

  onNetworkAction(data) {
    if (!data || typeof data !== 'object') return;
    if (data.kind === 'tower_drop') {
      if (!Number.isFinite(data.x) || !Number.isFinite(data.angle)) return;
      const { minX, maxX } = this.getCursorBounds();
      const safeX = Math.max(minX - 60, Math.min(maxX + 60, Number(data.x)));
      const safeAngle = Math.max(-Math.PI * 8, Math.min(Math.PI * 8, Number(data.angle)));
      const safeOwner = data.owner === 'p1' || data.owner === 'p2' ? data.owner : 'p2';
      const matched = typeof data.fighterId === 'string' && data.fighterId
        ? (this.rosterPool.find((f) => f?.id === data.fighterId) || this.currentDropFighter)
        : this.currentDropFighter;
      this.spawnTowerHuman(safeX, safeAngle, safeOwner, matched);
    } else if (data.kind === 'tower_aim') {
      if (!this.canIControlNow()) {
        if (!Number.isFinite(data.x) || !Number.isFinite(data.angle)) return;
        const { minX, maxX } = this.getCursorBounds();
        this.cursorX = Math.max(minX - 60, Math.min(maxX + 60, Number(data.x)));
        this.cursorAngle = Math.max(-Math.PI * 8, Math.min(Math.PI * 8, Number(data.angle)));
      }
    } else if (data.kind === 'emote') {
      const safeActor = data.actor === 'p1' || data.actor === 'p2' ? data.actor : 'p2';
      this.triggerEmote(safeActor, String(data.icon || '').slice(0, 8), data.text, true);
    }
  }

  triggerEmote(actorLabel, icon, text, fromRemote = false) {
    if (this.finished) return;
    const cleanText = String(text || 'ナイス!').slice(0, 16);
    const now = performance.now();
    this.emoteBubbles = this.emoteBubbles.filter((b) => b.actor !== actorLabel);
    this.emoteBubbles.push({ actor: actorLabel, text: cleanText, born: now, dur: 2000 });
    playComicFoley('stamp_pop', 0.58);
    if (!fromRemote && this.isOnline) {
      this.net.send({ kind: 'emote', actor: actorLabel, icon, text: cleanText });
    }
  }

  syncStampFabLayout(visible, leftPx = 8, bottomPx = 96) {
    const key = visible ? `1:${leftPx}:${bottomPx}` : '0';
    if (this._lastStampFabKey === key) return;
    this._lastStampFabKey = key;
    this.callbacks.onStampFabLayout?.({ visible, leftPx, bottomPx });
  }

  drawEmoteBubbles(ctx, view, now) {
    if (!this.emoteBubbles.length) return;
    const { cssW, isCompact } = view;
    this.emoteBubbles = this.emoteBubbles.filter((b) => now - b.born < b.dur);
    this.emoteBubbles.forEach((b) => {
      const p = (now - b.born) / b.dur;
      const alpha = p < 0.10 ? p / 0.10 : (p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1);
      const popSc = p < 0.14 ? (0.72 + easeOutBack(p / 0.14) * 0.28) : 1;
      const isP1 = b.actor === 'p1';
      const col = isP1 ? '#0088ff' : '#ff2d78';
      const maxW = isCompact ? Math.min(142, Math.floor(cssW * 0.36)) : 200;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${isCompact ? 13 : 15}px "M PLUS Rounded 1c", sans-serif`;
      const tw = Math.min(maxW, Math.max(66, ctx.measureText(b.text).width + 22));
      const th = isCompact ? 30 : 34;
      const bx = isP1
        ? Math.max(tw / 2 + 10, Math.min(cssW * 0.22, 130))
        : Math.min(cssW - tw / 2 - 10, Math.max(cssW * 0.78, cssW - 130));
      const by = view.hudSafeBottomPx + (isCompact ? 24 : 28) - Math.min(8, p * 12);

      ctx.translate(bx, by);
      ctx.scale(popSc, popSc);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = col;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(-tw / 2, -th / 2, tw, th, th / 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1c103b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, 0, 0.5, tw - 14);
      ctx.restore();
    });
  }

  bindInput() {
    this.onPointerDown = (e) => {
      if (this.paused) return;
      if (e.button !== undefined && e.button !== 0) return;

      // 右下の全体ミニマップ枠をタップしたら全体ズーム／通常カメラをワンタップ切替！（いつでも確認OK）
      if (this.minimapRect && !this.coinToss && !this.finished) {
        const rect = this.canvas.getBoundingClientRect();
        const lx = e.clientX - rect.left;
        const ly = e.clientY - rect.top;
        const mr = this.minimapRect;
        if (lx >= mr.x && lx <= mr.x + mr.w && ly >= mr.y && ly <= mr.y + mr.h) {
          if (e.cancelable) e.preventDefault();
          this.toggleOverviewZoom();
          return;
        }
      }

      if (!this.canIControlNow()) return;
      if (e.cancelable) e.preventDefault();
      this.pointerActive = true;
      this.pointerId = e.pointerId;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.pointerDownAt = performance.now();
      this.pointerStartCursorX = this.cursorX;
      this.pointerMoved = false;
      try { this.canvas.setPointerCapture?.(e.pointerId); } catch (_) {}
    };

    this.onPointerMove = (e) => {
      if (!this.pointerActive || e.pointerId !== this.pointerId) return;
      if (!this.canIControlNow()) {
        this.pointerActive = false;
        return;
      }
      if (e.cancelable) e.preventDefault();
      const dxPx = e.clientX - this.pointerDownX;
      const dyPx = e.clientY - this.pointerDownY;
      if (Math.hypot(dxPx, dyPx) > 6) {
        this.pointerMoved = true;
      }
      const view = this.lastView || this.computeViewLayout();
      const { minX, maxX } = this.getCursorBounds();
      this.cursorX = Math.max(minX, Math.min(maxX, this.pointerStartCursorX + dxPx / Math.max(0.35, view.scale)));
      if (this.isOnline) {
        const nowTs = performance.now();
        // Cloudflare Workers 無料枠最適化: 15Hz(66ms)間引き送信
        if (nowTs - (this.lastAimSentAt || 0) >= 66) {
          this.lastAimSentAt = nowTs;
          this.net.send({ kind: 'tower_aim', x: Math.round(this.cursorX), angle: Number(this.cursorAngle.toFixed(3)) });
        }
      }
    };

    this.onPointerUp = (e) => {
      if (!this.pointerActive || e.pointerId !== this.pointerId) return;
      const elapsed = performance.now() - this.pointerDownAt;
      const wasTap = !this.pointerMoved && elapsed < 260;
      this.pointerActive = false;
      this.pointerId = null;
      try { this.canvas.releasePointerCapture?.(e.pointerId); } catch (_) {}
      // 誤爆ゼロ設計：キャンバス単タップは「15°回転」のみ！投下は下の「人間を投下！」ボタンかSpaceキー専用！
      if (wasTap && this.canIControlNow()) {
        this.rotateRight();
      }
    };

    this.onWheel = (e) => {
      if (this.paused || !this.canIControlNow()) return;
      if (e.cancelable) e.preventDefault();
      if ((e.deltaY || 0) < 0) this.rotateLeft();
      else if ((e.deltaY || 0) > 0) this.rotateRight();
    };
    this.onContextMenu = (e) => {
      if (this.paused) return;
      e.preventDefault();
      if (this.canIControlNow()) this.rotateLeft();
    };

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  getCpuProfile() {
    if (this.cpuDifficulty === 'weak') {
      return { jitterMult: 1.95, centerBias: 0.10, topAnchorRate: 0.45, seesawCounterRate: 0.55, windComp: 0.0, preferFlat: false };
    }
    if (this.cpuDifficulty === 'strong') {
      return { jitterMult: 0.36, centerBias: 0.44, topAnchorRate: 0.92, seesawCounterRate: 0.98, windComp: 1.0, preferFlat: true };
    }
    return { jitterMult: 1.0, centerBias: 0.28, topAnchorRate: 0.74, seesawCounterRate: 0.85, windComp: 0.35, preferFlat: false };
  }

  chooseSmartCpuDrop() {
    const prof = this.getCpuProfile();
    const { minX, maxX } = this.getCursorBounds();
    const halfPed = this.pedestalWidth * 0.5;
    let targetX = WORLD_CENTER_X + (Math.random() - 0.5) * Math.min(68, halfPed * 0.52) * prof.jitterMult;
    const cleanAngles = prof.preferFlat
      ? [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]
      : (this.cpuDifficulty === 'weak'
        ? [0, Math.PI / 4, Math.PI / 3, (3 * Math.PI) / 4, (5 * Math.PI) / 6, Math.PI / 2]
        : [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, Math.PI / 4, (3 * Math.PI) / 4]);
    let targetAngle = cleanAngles[Math.floor(Math.random() * cleanAngles.length)];

    if (this.stageMode === 'seesaw' && this.pedestal) {
      const ang = this.pedestal.angle || 0;
      if (Math.abs(ang) > 0.04 && Math.random() < prof.seesawCounterRate) {
        const counterSide = ang > 0 ? -1 : 1;
        targetX = WORLD_CENTER_X + counterSide * (36 + Math.random() * 38 * prof.jitterMult);
      } else {
        targetX = WORLD_CENTER_X + (Math.random() - 0.5) * 44 * prof.jitterMult;
      }
    } else if (this.stackedHumans.length > 0) {
      const sortedByTop = this.stackedHumans
        .slice()
        .sort((a, b) => (a.bounds?.min.y ?? a.position.y) - (b.bounds?.min.y ?? b.position.y));
      const anchor = sortedByTop[Math.random() < prof.topAnchorRate ? 0 : Math.min(1, sortedByTop.length - 1)];
      const biasToCenter = (WORLD_CENTER_X - anchor.position.x) * prof.centerBias;
      const jitter = (Math.random() - 0.5) * (this.stageMode === 'narrow' ? 22 : 34) * prof.jitterMult;
      targetX = Math.max(minX + 18, Math.min(maxX - 18, anchor.position.x + biasToCenter + jitter));
    }

    // 強風時は難易度に応じて風上へ自動補正！
    if (this.windForce && prof.windComp > 0) {
      targetX -= this.windForce * 16 * prof.windComp;
    }

    return {
      x: Math.max(minX, Math.min(maxX, targetX)),
      angle: targetAngle
    };
  }

  updateTurnPrompt() {
    if (this.finished || !this.running) return;
    const now = performance.now();
    this.currentDropFighter = this.pickNextDropFighter(this.turnOwner);
    this.cursorX = WORLD_CENTER_X;
    this.cursorAngle = 0;
    this.lastTickSec = -1;
    this.refreshWindForTurn();

    const whoName = this.turnOwner === 'p1' ? this.p1Name : this.p2Name;
    const cutinDur = 820;
    const unlockDelay = cutinDur + 40; // ターンカットイン完全消滅後に操作解禁＆カウント開始（非重複徹底！）
    this.turnCutin = {
      text: t(`${whoName} のターン！`, `${whoName}'s TURN!`),
      color: this.turnOwner === 'p1' ? '#00b4ff' : '#ff477e',
      born: now,
      dur: cutinDur
    };
    playComicFoley('turn_switch', 0.76);
    this.turnInputUnlockAt = now + unlockDelay;
    this.turnStartAt = this.turnInputUnlockAt;
    this.callbacks.onTurn?.(`${whoName}のターン！スライド＆15°回転で積もう`);

    if (this.turnOwner === 'p2' && !this.isOnline && !this.isLocal2P && !this.finished) {
      if (this.cpuTimer) this.timers.clearTimeout(this.cpuTimer);
      const plan = this.chooseSmartCpuDrop();
      // ターンカットインが終了してからCPUが目標位置へスライドして投下！
      this.cpuTimer = this.timers.setTimeout(() => {
        if (this.finished || !this.running || this.turnOwner !== 'p2' || this.waitingSettle || this.coinToss) return;
        const startX = this.cursorX;
        const startAng = this.cursorAngle;
        let animElapsed = 0;
        let lastTick = performance.now();
        const animDur = 600;
        const tickAnim = () => {
          if (this.finished || !this.running || this.turnOwner !== 'p2' || this.waitingSettle) return;
          const tNow = performance.now();
          if (!this.paused) {
            animElapsed += Math.min(48, Math.max(0, tNow - lastTick));
          }
          lastTick = tNow;
          const p = Math.min(1, animElapsed / animDur);
          const ease = 1 - Math.pow(1 - p, 3);
          this.cursorX = startX + (plan.x - startX) * ease;
          this.cursorAngle = startAng + (plan.angle - startAng) * ease;
          if (p < 1) requestAnimationFrame(tickAnim);
        };
        requestAnimationFrame(tickAnim);

        this.cpuTimer = this.timers.setTimeout(() => {
          if (this.finished || !this.running || this.turnOwner !== 'p2' || this.waitingSettle || this.coinToss) return;
          this.cursorX = plan.x;
          this.cursorAngle = plan.angle;
          this.spawnTowerHuman(this.cursorX, this.cursorAngle, 'p2', this.currentDropFighter);
        }, 780);
      }, unlockDelay + 120);
    }
  }

  unlockAfterGo() {
    // おはじきスマッシュと同様の完全直列演出：READY/GO完全消滅 → 3Dコイントス → 余白 → 〇〇の番！ → 操作解禁
    this.phaseMachine.transition(MATCH_PHASES.COIN_TOSS, { starter: this.initialStarter });
    this.coinToss = {
      startAt: performance.now(),
      flipDur: 1150,
      holdDur: 1850,
      postGapDur: 220,
      winner: this.initialStarter,
      landed: false,
      lastSfxStep: -1
    };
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
      playJingle('cointoss_win', 0.54);
    }

    if (elapsed >= ct.flipDur + ct.holdDur + (ct.postGapDur || 0)) {
      const starter = ct.winner;
      this.coinToss = null;
      this.readyLocked = false;
      this.turnOwner = starter;
      this.phaseMachine.transition(MATCH_PHASES.TURN_CUTIN, { turn: starter });
      this.updateTurnPrompt();
    }
  }

  isAllSettled() {
    const now = performance.now();
    const elapsed = now - this.settleTimer;

    // 各キャラのフレーム間移動量も追跡し、ジワジワ滑りやゆっくり傾きを確実に検知！
    let maxStepDisp = 0;
    let maxStepRot = 0;
    for (const h of this.stackedHumans) {
      if (h._prevX !== undefined) {
        const disp = Math.hypot(h.position.x - h._prevX, h.position.y - h._prevY);
        const rot = Math.abs(h.angle - (h._prevAngle ?? h.angle));
        if (disp > maxStepDisp) maxStepDisp = disp;
        if (rot > maxStepRot) maxStepRot = rot;
      }
      h._prevX = h.position.x;
      h._prevY = h.position.y;
      h._prevAngle = h.angle;
    }

    if (elapsed < 720) {
      this.calmFrames = 0;
      return false;
    }

    const latest = this.stackedHumans[this.stackedHumans.length - 1];
    if (latest && !latest.landedOnce && latest.position.y < FALL_OUT_Y) {
      this.calmFrames = 0;
      return false;
    }

    // 台座より下へ落ち始めているキャラが1体でもいれば絶対にターン交代させない（崩落決着まで待つ！）
    const anyActivelyFalling = this.stackedHumans.some((h) => {
      const spd = Math.hypot(h.velocity.x, h.velocity.y);
      return h.position.y > PEDESTAL_TOP_Y + 20 && (h.velocity.y > 0.14 || spd > 0.18);
    });
    if (anyActivelyFalling) {
      this.calmFrames = 0;
      return false;
    }

    // 厳密な完全静止判定（Box2D実メートル速度＋フレーム移動量＋回転量＋シーソー静止）
    const humansCalm = this.stackedHumans.every((h) => {
      const spd = Math.hypot(h.velocity.x, h.velocity.y);
      return spd < 0.055 && Math.abs(h.angularVelocity) < 0.045;
    }) && maxStepDisp < 0.11 && maxStepRot < 0.0035;
    const seesawCalm = this.stageMode !== 'seesaw' || !this.pedestal || Math.abs(this.pedestal.angularVelocity) < 0.035;

    if (humansCalm && seesawCalm) {
      this.calmFrames++;
      return this.calmFrames >= 22; // 約0.37秒連続で完全静止を確認してから次ターンへ！
    }

    // 長時間ソルバーの極小震えだけが続く場合のセーフティ（台座上で本当に落ちていない時のみ）
    if (elapsed > 8500) {
      const onlyMicroJitter = this.stackedHumans.every((h) => {
        const spd = Math.hypot(h.velocity.x, h.velocity.y);
        return h.position.y <= PEDESTAL_TOP_Y + 14 && spd < 0.16 && Math.abs(h.angularVelocity) < 0.10;
      }) && seesawCalm;
      if (onlyMicroJitter) {
        for (const h of this.stackedHumans) {
          h.body.setLinearVelocity(Vec2(0, 0));
          h.body.setAngularVelocity(0);
        }
        return true;
      }
    }

    this.calmFrames = 0;
    return false;
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    const now = performance.now();
    if (next) {
      this.paused = true;
      this.pausedAt = now;
      this.pointerActive = false;
      this.pointerId = null;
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
    shiftVal('turnStartAt');
    shiftVal('turnInputUnlockAt');
    shiftVal('settleTimer');
    shiftVal('urgentPulseAt');
    shiftVal('rotateFlashAt');
    shiftVal('stackPopAt');
    if (this.coinToss?.startAt) this.coinToss.startAt += delta;
    if (this.turnCutin?.born) this.turnCutin.born += delta;
    if (this.finishAnim?.born) this.finishAnim.born += delta;
    for (const arr of [this.stressContacts, this.popups, this.particles, this.emoteBubbles, this.towerLandFx, this.towerCelebrateFx, this.towerSplashFx]) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (item && typeof item.born === 'number' && item.born > 0) item.born += delta;
      }
    }
    this.timers.resume(now);
  }

  /**
   * 着地時の過剰な弾み・回転キックだけを軽く吸収するソフトランディング処理。
   * 着地直後の約2フレーム(6サブステップ)のみ反動を和らげ、その後の傾き・崩落はそのまま自然なBox2D物理に委ねる！
   */
  applyLandingCushionPostStep() {
    for (const h of this.stackedHumans) {
      const v = h.body.getLinearVelocity();
      if ((h.landingCushionSteps || 0) > 0) {
        h.landingCushionSteps--;
        const dampedVx = v.x * 0.78;
        const dampedVy = v.y < -0.25 ? v.y * 0.38 : v.y * 0.88;
        h.body.setLinearVelocity(Vec2(dampedVx, dampedVy));
        h.body.setAngularVelocity(h.body.getAngularVelocity() * 0.80);
      } else if (h.landedOnce && v.y < -0.65) {
        // 下段の既積みキャラが上から乗られた反動で不自然に上へ飛び跳ねる現象も軽く抑える
        h.body.setLinearVelocity(Vec2(v.x * 0.88, v.y * 0.45));
      }
    }
  }

  start() {
    this.running = true;
    this.lastFrameAt = performance.now();
    this.physicsAccum = 0;
    const FIXED_DT_MS = FIXED_DT_SEC * 1000;
    const step = () => {
      if (!this.running) return;
      if (this.paused) {
        this.lastFrameAt = performance.now();
        requestAnimationFrame(step);
        return;
      }
      const now = performance.now();
      const dtMs = Math.min(50, Math.max(0, now - this.lastFrameAt));
      this.lastFrameAt = now;
      if (this.coinToss) {
        this.updateCoinToss(now);
      }
      // FINISH!!演出中も物理崩落を気持ちよく動かし続け、演出が完全に終わってからリザルトを表示！
      // 固定60Hzアキュムレータで120Hz/144Hz・30Hz全端末の物理速度を完全統一！
      if (!this.readyLocked && !this.coinToss && !this.finishRevealed) {
        this.physicsAccum += dtMs;
        let ticks = 0;
        while (this.physicsAccum >= FIXED_DT_MS && ticks < 3) {
          this.physicsAccum -= FIXED_DT_MS;
          ticks++;
          this.windStrength += (this.targetWindStrength - this.windStrength) * 0.05;
          this.stressContacts = this.stressContacts.filter((sc) => now - sc.born < 220);

          // Box2D 3倍サブステップ × 12速度反復 / 8位置反復：高積み荷重伝達＆滑らか滑り＆ゼロ跳ね！
          const subDt = FIXED_DT_SEC / SUB_STEPS;
          for (let s = 0; s < SUB_STEPS; s++) {
            if (this.stageMode === 'seesaw' && this.pedestalBody) {
              // プログレッシブ復元バネ（最大25°まで迫力ある傾きを見せつつ、深い傾きほどグッと踏ん張って即決着を防ぐ！）
              const ang = this.pedestalBody.getAngle();
              const angVel = this.pedestalBody.getAngularVelocity();
              const restoringTorque = -(ang * 52.0 + ang * ang * ang * 210.0) - angVel * 20.0;
              this.pedestalBody.applyTorque(restoringTorque, true);
            }

            // 強風待機ハメ防止：照準待機中は微風のみ、投下〜静止判定中（waitingSettle）に本番横風を適用！
            if (!this.finished && this.windStrength > 0.04) {
              const gust = 0.72 + 0.28 * Math.sin(now * 0.0032);
              const windPhaseMult = this.waitingSettle ? 1.0 : 0.12;
              const fx = this.windDir * this.windStrength * gust * 2.1 * windPhaseMult;
              for (const h of this.stackedHumans) {
                h.body.applyForceToCenter(Vec2(fx * h.mass, 0), true);
              }
            }

            // 落下終端速度キャップ（着地時の過剰な衝突反動を抑えつつ重量感ある落下を維持！）
            for (const h of this.stackedHumans) {
              const v = h.body.getLinearVelocity();
              if (v.y > 7.6) {
                h.body.setLinearVelocity(Vec2(v.x, 7.6));
              }
            }

            this.world.step(subDt, 12, 8);
            this.applyLandingCushionPostStep();
          }

          this.syncBodiesToPixelState();

          if (!this.finished) {
            this.updateTimerAndCamera(now);
            this.checkCollapseOrNextTurn(now);
          } else if (this.finishAnim && now - this.finishAnim.born >= this.finishAnim.dur + 120) {
            this.finishAnim = null;
            this.finishRevealed = true;
            playSE(this.finishDidIWin ? 'cheer_win' : 'clap_lose', 0.9);
            this.callbacks.onFinish(this.finishDidIWin ? 'YOU WIN!' : 'YOU LOSE...', this.finishDidIWin);
          }
        }
      }
      this.render(now);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  updateTimerAndCamera(now) {
    if (!this.waitingSettle && this.turnTimeLimitSec > 0 && this.canIControlNow()) {
      const remSec = this.turnTimeLimitSec - (now - this.turnStartAt) / 1000;
      const ceilSec = Math.ceil(remSec);
      if (ceilSec <= 5 && ceilSec > 0 && ceilSec !== this.lastTickSec) {
        this.lastTickSec = ceilSec;
        this.urgentPulseAt = now;
        playSE('cursor', ceilSec <= 3 ? 0.92 : 0.78);
      }
      if (remSec <= 0) {
        this.addPopup('時間切れ投下!', this.cursorX, this.getDropWorldY(this.computeViewLayout()) - 28, '#ff477e');
        this.dropCurrentHuman();
      }
    }

    // 全体ズームアウト補間（0=通常追従 / 1=土台〜頂上まで一望！ユーザー選択状態を投下中も完全固定！）
    const targetZoom = this.overviewZoom ? 1 : 0;
    this.zoomLerp += (targetZoom - this.zoomLerp) * 0.14;

    // v15.0 滑らか自動カメラ上昇：着地済み頂上(settledTopY)基準にすることで、
    // 高高度でキャラを投下しても「落下中の1体に引っ張られてカメラが上下ブレする」現象を完全根絶！
    const view = this.computeViewLayout();
    const topY = this.getSettledTopTowerY();
    const desiredTopScreenY = view.hudSafeBottomPx + Math.round(236 * view.scale);
    const followCamY = Math.min(0, topY - (desiredTopScreenY - view.originY) / view.scale);
    const targetCamY = followCamY * (1 - this.zoomLerp);
    this.cameraY += (targetCamY - this.cameraY) * 0.095;

    // グラつき危険判定（Box2D実角速度・重心のはみ出し・高せん断負荷で判定！）
    if (this.waitingSettle && now - this.settleTimer > 420) {
      const halfPed = this.pedestalWidth * 0.5;
      const risky = this.stackedHumans.some((h) => {
        const fastSpin = Math.abs(h.angularVelocity) > 0.36;
        const spd = Math.hypot(h.velocity.x, h.velocity.y);
        const comX = h.worldCom ? h.worldCom.x : h.position.x;
        const edgeHang = Math.abs(comX - WORLD_CENTER_X) > halfPed + 12 && h.position.y < PEDESTAL_TOP_Y + 20;
        return fastSpin || (edgeHang && spd > 0.35);
      });
      this.wobbleDanger = risky;
      if (risky) this.hadDangerDuringSettle = true;
    } else {
      this.wobbleDanger = false;
    }

    const curM = this.getCurrentTowerHeightMeters();
    if (curM > this.peakHeightM) this.peakHeightM = curM;

    // バランスタワーのBGMテンポは常に一定（1.0x）で安定再生する
    setBgmIntensity('normal');
    const settledCount = this.waitingSettle ? Math.max(0, this.stackedHumans.length - 1) : this.stackedHumans.length;
    if (this.bestStackCount > 0 && !this.bestRecordBeaten && settledCount > this.bestStackCount) {
      this.bestRecordBeaten = true;
      playSE('confirm_big', 0.9);
      this.addPopup('自己ベスト更新!!', WORLD_CENTER_X, topY - 40, '#ffe047');
    }
  }

  checkCollapseOrNextTurn(now = performance.now()) {
    if (this.finished) return;
    const fallen = this.stackedHumans.find((h) => h.position.y > FALL_OUT_Y);
    if (fallen) {
      this.finished = true;
      const culprit = this.lastDropper;
      const winner = culprit === 'p1' ? 'p2' : 'p1';
      this.winnerLabel = winner;
      this.culpritName = culprit === 'p1' ? this.p1Name : this.p2Name;
      this.shake = 20;
      this.spawnWaterSplash(fallen.position.x, LAVA_Y);

      const p1Won = winner === 'p1';
      const didIWin = this.isLocal2P ? p1Won : ((this.myLabel === 'p1' && p1Won) || (this.myLabel === 'p2' && !p1Won));
      this.finishDidIWin = didIWin;
      this.finishRevealed = false;
      this.finishAnim = { born: now, dur: 1480 };

      // 試合終了のゴングを鳴らして「FINISH!!」演出＋WebGL衝撃波ゆがみを再生 → 完全終了後に通常リザルトへ！
      setBgmIntensity('normal');
      playSE('gong_end', 1.0);
      battleShaderFX.triggerShockwave({ normX: 0.5, normY: 0.62, strength: 1.15, chroma: 1.25, rainbow: 0.85, durationMs: 460 });
      announceAction(
        'bridge_finish',
        `フィニッシュゥ！\n${winner === 'p1' ? this.p1Name : this.p2Name}の勝利だァ！`
      );
      this.callbacks.onHighlight?.('climax', `③ タワー崩壊!! FINISH!!`, 500);
      return;
    }

    if (this.waitingSettle && this.isAllSettled()) {
      this.waitingSettle = false;
      this.wobbleDanger = false;
      this.stackPopAt = now;
      playComboChime(this.stackedHumans.length, 0.44);
      const latest = this.stackedHumans[this.stackedHumans.length - 1];
      const topY = this.getTopTowerY();
      const halfPed = this.pedestalWidth * 0.5;
      const curTiltAbs = this.stageMode === 'seesaw' && this.pedestal ? Math.abs(this.pedestal.angle || 0) : 0;
      const recoveredSeesaw = this.stageMode === 'seesaw' && this.prevSeesawTiltAbs >= 0.14 && curTiltAbs <= 0.075;
      const latestComX = latest?.worldCom ? latest.worldCom.x : (latest?.position?.x ?? WORLD_CENTER_X);
      const isEdgeMiracle = latest && Math.abs(latestComX - WORLD_CENTER_X) >= halfPed - 24;
      const curM = this.getCurrentTowerHeightMeters();
      const hitMilestone = Math.floor(curM / 5) * 5;

      if (recoveredSeesaw) {
        playSE('confirm_big', 0.86);
        playComicFoley('crowd_gasp', 0.62);
        this.addPopup('ナイス水平!!', WORLD_CENTER_X, topY - 38, '#38ef7d');
      } else if (isEdgeMiracle && this.stackedHumans.length >= 2) {
        playSE('confirm_big', 0.84);
        playComicFoley('crowd_gasp', 0.62);
        this.addPopup('神バランス!!', latestComX, topY - 36, '#ffe047');
      } else if (this.hadDangerDuringSettle) {
        playSE('confirm_big', 0.78);
        playComicFoley('crowd_gasp', 0.58);
        this.addPopup('耐えたァ!!', WORLD_CENTER_X, topY - 34, '#2ee6b8');
      } else if (hitMilestone >= 5 && hitMilestone > this.lastMilestoneM) {
        this.lastMilestoneM = hitMilestone;
        playSE('confirm_big', 0.85);
        playJingle('milestone', 0.56);
        this.addPopup(`${hitMilestone}m突破!!`, WORLD_CENTER_X, topY - 38, '#5ce1ff');
      }
      this.hadDangerDuringSettle = false;
      this.turnOwner = this.turnOwner === 'p1' ? 'p2' : 'p1';
      this.updateTurnPrompt();
    }
  }

  getMatchResultSummary() {
    const p1Won = this.winnerLabel === 'p1';
    const maxCount = Math.max(0, this.stackedHumans.length - 1);
    return {
      p1Name: this.p1Name,
      p2Name: this.p2Name,
      p1Wins: p1Won ? 1 : 0,
      p2Wins: p1Won ? 0 : 1,
      targetWins: 1,
      turnMode: 'turn',
      funnyAward: `タワー記録：${maxCount}体積み（最高 ${this.peakHeightM.toFixed(1)}m）`,
      stackCount: maxCount,
      maxHeightMeters: this.peakHeightM,
      p1Won,
      p1Fighter: this.p1Fighter,
      p2Fighter: this.p2Fighter
    };
  }

  drawSkyAndBackdrop(ctx, view, now) {
    const { cssW, cssH, originY, scale } = view;
    const altitudeRatio = Math.min(1, Math.max(0, -this.cameraY / 1200));
    const skyImg = !this._legacyTowerRender ? getTowerStageAsset('bg_sky') : null;

    if (skyImg) {
      // 商用3Dトイ青空パノラマ（アスペクト比維持カバー＋高度連動パララックス＋成層圏ティント）
      const coverScale = Math.max(cssW / skyImg.naturalWidth, (cssH * 1.18) / skyImg.naturalHeight);
      const drawW = skyImg.naturalWidth * coverScale;
      const drawH = skyImg.naturalHeight * coverScale;
      const drawX = (cssW - drawW) * 0.5;
      // 高度が上がるほど空の上部（鮮やかな蒼空側）へ緩やかにスライド！
      const maxShift = Math.max(0, drawH - cssH);
      const drawY = -maxShift * (1 - altitudeRatio * 0.85);
      ctx.drawImage(skyImg, drawX, drawY, drawW, drawH);

      // 高高度の爽快な青空グラデーション強調（中央の実写キャラ視認性を損なわない極薄ベール）
      if (altitudeRatio > 0.08) {
        const altGrad = ctx.createLinearGradient(0, 0, 0, cssH);
        altGrad.addColorStop(0, `rgba(42, 138, 255, ${(altitudeRatio * 0.24).toFixed(3)})`);
        altGrad.addColorStop(0.55, `rgba(148, 214, 255, ${(altitudeRatio * 0.10).toFixed(3)})`);
        altGrad.addColorStop(1, 'rgba(255, 245, 220, 0)');
        ctx.fillStyle = altGrad;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // 柔らかな日差しのゆらぎ（ごく控えめ）
      ctx.save();
      const sunPulse = 0.08 + 0.03 * Math.sin(now * 0.0014);
      const sunGrad = ctx.createRadialGradient(cssW * 0.84, cssH * 0.06, 12, cssW * 0.84, cssH * 0.06, Math.max(cssW, cssH) * 0.62);
      sunGrad.addColorStop(0, `rgba(255, 252, 224, ${(sunPulse * 2.1).toFixed(3)})`);
      sunGrad.addColorStop(0.5, `rgba(255, 242, 184, ${sunPulse.toFixed(3)})`);
      sunGrad.addColorStop(1, 'rgba(255, 242, 184, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.restore();
    } else {
      // 従来2Dフォールバック＆Before比較用パステル背景
      const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
      bgGrad.addColorStop(0, altitudeRatio > 0.55 ? '#cfe8ff' : '#fff9e6');
      bgGrad.addColorStop(0.52, altitudeRatio > 0.55 ? '#e4f3ff' : '#eef9ff');
      bgGrad.addColorStop(1, '#dcf3ff');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      ctx.save();
      ctx.translate(cssW / 2, cssH * 0.48);
      ctx.rotate(now * 0.00005);
      const rayR = Math.hypot(cssW, cssH);
      ctx.fillStyle = 'rgba(255, 224, 102, 0.13)';
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2;
        const a1 = a0 + Math.PI / 24;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rayR, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      ctx.save();
      const marginDecor = [
        { xr: 0.07, wy: 430, r: 9, col: '#ff7eb3', kind: 'star' },
        { xr: 0.92, wy: 390, r: 8, col: '#ffd034', kind: 'star' },
        { xr: 0.09, wy: 180, r: 7, col: '#48c6ff', kind: 'dot' },
        { xr: 0.90, wy: 150, r: 9, col: '#a876ff', kind: 'star' },
        { xr: 0.06, wy: -80, r: 8, col: '#ffd034', kind: 'star' },
        { xr: 0.93, wy: -120, r: 7, col: '#ff7eb3', kind: 'dot' },
        { xr: 0.08, wy: -360, r: 9, col: '#2ee6b8', kind: 'star' },
        { xr: 0.91, wy: -400, r: 8, col: '#ff9f1c', kind: 'star' }
      ];
      marginDecor.forEach((d, idx) => {
        const sy = originY + (d.wy - this.cameraY * 0.55) * scale;
        if (sy < view.hudSafeBottomPx + 12 || sy > cssH - 64) return;
        const sx = cssW * d.xr;
        const bob = Math.sin(now * 0.002 + idx * 1.3) * 4;
        ctx.save();
        ctx.translate(sx, sy + bob);
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = d.col;
        if (d.kind === 'star') {
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const sr = k % 2 === 0 ? d.r : d.r * 0.46;
            const sa = (k * Math.PI) / 5 - Math.PI / 2;
            if (k === 0) ctx.moveTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
            else ctx.lineTo(Math.cos(sa) * sr, Math.sin(sa) * sr);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, d.r * 0.65, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });
      ctx.restore();
    }

    // 高度マイルストーン線（2.0m, 4.0m, 6.0m... — 上品な透かしライン＋左端ピルラベル）
    ctx.save();
    for (let m = 2; m <= 40; m += 2) {
      const wy = PEDESTAL_TOP_Y - m * PX_PER_METER;
      const sy = originY + (wy - this.cameraY) * scale;
      if (sy < view.hudSafeBottomPx + 8 || sy > cssH - 46) continue;
      ctx.strokeStyle = skyImg ? 'rgba(28, 36, 78, 0.14)' : 'rgba(28, 16, 59, 0.11)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(14, sy);
      ctx.lineTo(cssW - 14, sy);
      ctx.stroke();
      ctx.setLineDash([]);

      if (skyImg) {
        const lbl = `${m}.0m`;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.strokeStyle = 'rgba(28, 36, 78, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(10, sy - 19, 44, 16, 8);
        ctx.fill();
        ctx.stroke();
        ctx.font = '800 11px "Lilita One", sans-serif';
        ctx.fillStyle = 'rgba(28, 24, 68, 0.72)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, 32, sy - 10.5);
        ctx.textBaseline = 'alphabetic';
      } else {
        ctx.font = '800 12px "Lilita One", sans-serif';
        ctx.fillStyle = 'rgba(28, 16, 59, 0.50)';
        ctx.textAlign = 'left';
        ctx.fillText(`${m}.0m`, 14, sy - 5);
      }
    }
    ctx.restore();

    // 強風エフェクト（柔らかな半透明グラデーション風リボン）
    if (this.windStrength > 0.06) {
      if (this.windStreaks.length < 14 && Math.random() < 0.34) {
        this.windStreaks.push({
          x: this.windDir > 0 ? -90 : cssW + 90,
          y: view.hudSafeBottomPx + Math.random() * Math.max(80, cssH - view.hudSafeBottomPx - 80),
          len: 64 + Math.random() * 88,
          spd: (8.5 + this.windStrength * 11) * this.windDir,
          alpha: 0.34 + this.windStrength * 0.34,
          wave: Math.random() * Math.PI * 2
        });
      }
      ctx.save();
      this.windStreaks = this.windStreaks.filter((ws) => {
        ws.x += ws.spd;
        return ws.x > -150 && ws.x < cssW + 150;
      });
      this.windStreaks.forEach((ws) => {
        const tailX = ws.x - ws.len * Math.sign(ws.spd);
        const wGrad = ctx.createLinearGradient(ws.x, ws.y, tailX, ws.y);
        wGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.85, ws.alpha * 1.15).toFixed(2)})`);
        wGrad.addColorStop(0.45, `rgba(56, 189, 248, ${ws.alpha.toFixed(2)})`);
        wGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.strokeStyle = wGrad;
        ctx.lineWidth = 3.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(ws.x, ws.y);
        ctx.quadraticCurveTo((ws.x + tailX) * 0.5, ws.y + Math.sin(now * 0.008 + (ws.wave || 0)) * 5, tailX, ws.y);
        ctx.stroke();
      });
      ctx.restore();
    } else {
      this.windStreaks = [];
    }
  }

  drawPedestalAndHotSpring(ctx, view, now) {
    const { cssW, cssH, originX, originY, scale } = view;
    const pedW = this.pedestalWidth;
    const pedH = this.pedestalHeight;
    const useRich = !this._legacyTowerRender;

    ctx.save();
    ctx.translate(originX, originY - this.cameraY * scale);
    ctx.scale(scale, scale);

    if (this.stageMode === 'seesaw') {
      const pivY = PEDESTAL_TOP_Y + pedH / 2;
      const fulcrumImg = useRich ? getTowerStageAsset('seesaw_fulcrum') : null;
      if (fulcrumImg) {
        // 3DメカAフレーム支点スタンド（頂上のゴールドソケット穴がピボット中心と完全一致！）
        const fH = (LAVA_Y + 24) - (pivY - 18);
        const fW = fH * 1.06;
        ctx.save();
        ctx.shadowColor = 'rgba(20, 12, 48, 0.28)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 4;
        ctx.drawImage(fulcrumImg, WORLD_CENTER_X - fW / 2, pivY - 19, fW, fH);
        ctx.restore();
      } else {
        ctx.fillStyle = '#33255c';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(WORLD_CENTER_X, pivY);
        ctx.lineTo(WORLD_CENTER_X - 34, LAVA_Y + 20);
        ctx.lineTo(WORLD_CENTER_X + 34, LAVA_Y + 20);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // メイン台座本体（上面の水平エッジを物理と1px狂わず一致させる！）
    ctx.save();
    ctx.translate(this.pedestal.position.x, this.pedestal.position.y);
    ctx.rotate(this.pedestal.angle || 0);

    const padPx = 2.5; // 画像内の4px円盤アウトライン＋1px余白（2x解像度→ワールド空間2.5px）
    const stdImg = useRich ? getTowerStageAsset('pedestal_standard') : null;
    const narImg = useRich ? getTowerStageAsset('pedestal_narrow') : null;
    const seeImg = useRich ? getTowerStageAsset('pedestal_seesaw') : null;

    if (this.stageMode === 'narrow') {
      if (narImg) {
        ctx.save();
        ctx.shadowColor = 'rgba(20, 12, 48, 0.30)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 6;
        ctx.drawImage(narImg, -pedW / 2 - padPx, -pedH / 2 - padPx, pedW + padPx * 2, pedH + padPx * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = '#ffd034';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.roundRect(-pedW / 2, -pedH / 2, pedW, pedH, 6);
        ctx.fill();
        ctx.stroke();
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(-pedW / 2 + 3, -pedH / 2 + 3, pedW - 6, pedH - 6, 4);
        ctx.clip();
        ctx.fillStyle = 'rgba(28, 16, 59, 0.24)';
        for (let sx = -pedW; sx < pedW; sx += 24) {
          ctx.beginPath();
          ctx.moveTo(sx, -pedH);
          ctx.lineTo(sx + 11, -pedH);
          ctx.lineTo(sx - 5, pedH);
          ctx.lineTo(sx - 16, pedH);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    } else if (this.stageMode === 'seesaw') {
      if (seeImg) {
        ctx.save();
        ctx.shadowColor = 'rgba(20, 12, 48, 0.30)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 6;
        ctx.drawImage(seeImg, -pedW / 2 - padPx, -pedH / 2 - padPx, pedW + padPx * 2, pedH + padPx * 2);
        ctx.restore();
      } else {
        const plankGrad = ctx.createLinearGradient(-pedW / 2, 0, pedW / 2, 0);
        plankGrad.addColorStop(0, '#ff6b9d');
        plankGrad.addColorStop(0.5, '#ffe047');
        plankGrad.addColorStop(1, '#3ec8ff');
        ctx.fillStyle = plankGrad;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.roundRect(-pedW / 2, -pedH / 2, pedW, pedH, 8);
        ctx.fill();
        ctx.stroke();
      }

      // 両端の小さな滑り止めエッジリップ（物理と完全一致）
      const lipGrad = ctx.createLinearGradient(0, -pedH / 2 - 6, 0, -pedH / 2 + 2);
      lipGrad.addColorStop(0, '#4a5588');
      lipGrad.addColorStop(1, '#1c103b');
      ctx.fillStyle = lipGrad;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.roundRect(-pedW / 2, -pedH / 2 - 5.5, 8, 7, 2.5);
      ctx.roundRect(pedW / 2 - 8, -pedH / 2 - 5.5, 8, 7, 2.5);
      ctx.fill();
      ctx.stroke();

      // 中央ピボット傾き状態LEDリング（緑=水平 / 黄=傾き中 / 赤=限界付近）
      const tiltRatio = Math.min(1, Math.abs(this.pedestal.angle || 0) / SEESAW_MAX_ANGLE);
      const tiltCol = tiltRatio < 0.35 ? '#2ee6b8' : (tiltRatio < 0.72 ? '#ffe047' : '#ff3864');
      ctx.save();
      ctx.shadowColor = tiltCol;
      ctx.shadowBlur = seeImg ? 10 : 0;
      ctx.fillStyle = tiltCol;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = seeImg ? 2.4 : 4.2;
      ctx.beginPath();
      ctx.arc(0, 0, seeImg ? 6.5 : 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // 支点下のガラス光沢傾斜角度ピル（例: 水平OK / 左傾6° / 右傾12°）
      ctx.save();
      ctx.rotate(-(this.pedestal.angle || 0));
      const deg = Math.round(((this.pedestal.angle || 0) * 180) / Math.PI);
      const tiltTxt = Math.abs(deg) <= 1 ? '水平OK' : (deg > 0 ? `右傾 ${deg}°` : `左傾 ${Math.abs(deg)}°`);
      const pillGrad = ctx.createLinearGradient(0, 22, 0, 44);
      pillGrad.addColorStop(0, 'rgba(42, 26, 86, 0.94)');
      pillGrad.addColorStop(1, 'rgba(18, 10, 44, 0.96)');
      ctx.fillStyle = pillGrad;
      ctx.strokeStyle = tiltCol;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(-44, 23, 88, 23, 11.5);
      ctx.fill();
      ctx.stroke();
      ctx.font = '800 11.5px "M PLUS Rounded 1c", sans-serif';
      ctx.fillStyle = tiltCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tiltTxt, 0, 35);
      ctx.restore();
    } else if (stdImg) {
      // 標準台座：商用3Dおもちゃ箱・積み木ブロック台座（上面完全フラット1px一致！）
      ctx.save();
      ctx.shadowColor = 'rgba(20, 12, 48, 0.28)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(stdImg, -pedW / 2 - padPx, -pedH / 2 - padPx, pedW + padPx * 2, pedH + padPx * 2);
      ctx.restore();
    } else {
      // 旧2Dフォールバック標準台座
      const topY = -pedH / 2;
      const bodyGrad = ctx.createLinearGradient(0, topY, 0, pedH / 2);
      bodyGrad.addColorStop(0, '#fff3cf');
      bodyGrad.addColorStop(1, '#f4c76c');
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 4.2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.roundRect(-pedW / 2, topY, pedW, pedH, [4, 4, 12, 12]);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ff7b3b';
      ctx.beginPath();
      ctx.roundRect(-pedW / 2, topY, pedW, 11, [4, 4, 2, 2]);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ff5488';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const sr = k % 2 === 0 ? 7.5 : 3.5;
        const sa = (k * Math.PI) / 5 - Math.PI / 2;
        const sx = Math.cos(sa) * sr;
        const sy = 6 + Math.sin(sa) * sr;
        if (k === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.restore();

    // 下部のあつあつ熱湯アウトラインエリア（2層立体ウェーブ＋フォームハイライト＋控えめ泡！）
    const lavaScreenY = originY + (LAVA_Y - this.cameraY) * scale;
    if (lavaScreenY < cssH + 20) {
      ctx.save();
      if (useRich) {
        // 奥の波（少し位相をずらした深いサンセットコーラル）
        const backGrad = ctx.createLinearGradient(0, lavaScreenY - 6, 0, cssH + 20);
        backGrad.addColorStop(0, 'rgba(255, 146, 72, 0.72)');
        backGrad.addColorStop(1, 'rgba(208, 34, 72, 0.85)');
        ctx.fillStyle = backGrad;
        ctx.beginPath();
        ctx.moveTo(0, cssH + 20);
        ctx.lineTo(0, lavaScreenY - 3);
        for (let wx = 0; wx <= cssW + 24; wx += 22) {
          const waveY = lavaScreenY - 3 + Math.sin(wx * 0.024 - now * 0.0028 + 1.4) * 3.8;
          ctx.lineTo(wx, waveY);
        }
        ctx.lineTo(cssW, cssH + 20);
        ctx.closePath();
        ctx.fill();
      }

      // 手前のメイン波
      const waterGrad = ctx.createLinearGradient(0, lavaScreenY, 0, cssH + 20);
      waterGrad.addColorStop(0, useRich ? 'rgba(255, 114, 58, 0.90)' : 'rgba(255, 118, 62, 0.88)');
      waterGrad.addColorStop(0.48, useRich ? 'rgba(255, 58, 92, 0.94)' : 'rgba(255, 62, 92, 0.92)');
      waterGrad.addColorStop(1, 'rgba(176, 18, 58, 0.97)');
      ctx.fillStyle = waterGrad;
      ctx.beginPath();
      ctx.moveTo(0, cssH + 20);
      ctx.lineTo(0, lavaScreenY);
      for (let wx = 0; wx <= cssW + 24; wx += 20) {
        const waveY = lavaScreenY + Math.sin(wx * 0.03 + now * 0.0042) * 3.5;
        ctx.lineTo(wx, waveY);
      }
      ctx.lineTo(cssW, cssH + 20);
      ctx.closePath();
      ctx.fill();

      // 水面のツヤ白フォームライン
      ctx.strokeStyle = 'rgba(255, 248, 226, 0.92)';
      ctx.lineWidth = useRich ? 3.5 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let wx = 0; wx <= cssW + 24; wx += 20) {
        const waveY = lavaScreenY + Math.sin(wx * 0.03 + now * 0.0042) * 3.5;
        if (wx === 0) ctx.moveTo(wx, waveY);
        else ctx.lineTo(wx, waveY);
      }
      ctx.stroke();

      // 控えめなあつあつ泡ハイライト（視認性邪魔ゼロ）
      if (useRich) {
        const bubbleCount = Math.max(5, Math.min(12, Math.floor(cssW / 95)));
        for (let i = 0; i < bubbleCount; i++) {
          const bx = ((i + 0.5) / bubbleCount) * cssW + Math.sin(now * 0.0016 + i * 2.1) * 14;
          const phase = (now * 0.00055 + i * 0.37) % 1;
          const by = lavaScreenY + 10 + (1 - phase) * 24;
          if (by > cssH + 6) continue;
          const br = 2.6 + Math.sin(phase * Math.PI) * 3.2;
          ctx.fillStyle = `rgba(255, 246, 214, ${(Math.sin(phase * Math.PI) * 0.42).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  drawTopHUD(ctx, view, now) {
    const { cssW, isCompact, hudTopY, hudH } = view;
    const settledCount = this.waitingSettle ? Math.max(0, this.stackedHumans.length - 1) : this.stackedHumans.length;
    const heightM = this.getCurrentTowerHeightMeters();
    const useRich = !this._legacyTowerRender;

    // 右上ツール（「⚙ 設定」＋「GP 1/3」）の実寸予約を必ず守り、PC/スマホ両方で0px干渉を保証！
    const rightReserve = isCompact ? 8 : Math.max(126, view.toolsRightReservePx || 126);
    const maxHudW = isCompact
      ? (cssW - 16)
      : Math.min(780, Math.max(520, cssW - rightReserve * 2));
    const hudLeft = isCompact
      ? 8
      : Math.max(12, Math.min((cssW - maxHudW) / 2, cssW - rightReserve - maxHudW));
    const cardW = isCompact ? Math.floor(maxHudW * 0.315) : Math.min(238, Math.floor(maxHudW * 0.315));
    const centerGap = isCompact ? 6 : 12;
    const centerW = maxHudW - cardW * 2 - centerGap * 2;
    const centerX = hudLeft + cardW + centerGap;

    const appSt = getAppSettings();
    const activeBlinkWave = appSt.reduceFlash ? 0.6 : (0.5 + 0.5 * Math.sin(now * 0.0055));

    const drawPlayerCard = (x, label, isP1, isActive) => {
      if (!useRich) {
        // Legacy Before比較用：旧角丸四角カード
        ctx.save();
        if (isActive && !this.finished) {
          ctx.shadowColor = isP1 ? 'rgba(0, 194, 255, 0.72)' : 'rgba(255, 71, 126, 0.72)';
          ctx.shadowBlur = 12;
        }
        const grad = ctx.createLinearGradient(x, hudTopY, x, hudTopY + hudH);
        if (isP1) {
          grad.addColorStop(0, isActive ? '#34d4ff' : '#256fa3');
          grad.addColorStop(1, isActive ? '#0077ff' : '#18446b');
        } else {
          grad.addColorStop(0, isActive ? '#ff69a6' : '#9c365c');
          grad.addColorStop(1, isActive ? '#e0115f' : '#631d3a');
        }
        ctx.fillStyle = grad;
        ctx.strokeStyle = isActive ? '#ffe047' : '#ffffff';
        ctx.lineWidth = isActive ? 3.2 : 2;
        ctx.beginPath();
        ctx.roundRect(x, hudTopY, cardW, hudH, 13);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        const avSz = isCompact ? 30 : 38;
        const avX = isP1 ? (x + 6) : (x + cardW - avSz - 6);
        const avY = hudTopY + (hudH - avSz) / 2;
        const avInfo = resolvePlayerAvatar(
          isP1 ? this.p1AvatarImg : this.p2AvatarImg,
          isP1 ? this.p1Fighter : this.p2Fighter,
          false
        );
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(avX + avSz / 2, avY + avSz / 2, avSz / 2, 0, Math.PI * 2);
        ctx.fill();
        if (avInfo.img) drawAvatarInsideRect(ctx, avInfo, avX + 1.5, avY + 1.5, avSz - 3, avSz - 3, avSz);
        ctx.strokeStyle = isActive ? '#ffe047' : '#1c103b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(avX + avSz / 2, avY + avSz / 2, avSz / 2, 0, Math.PI * 2);
        ctx.stroke();

        const textAreaLeft = isP1 ? (avX + avSz + 4) : (x + 6);
        const textAreaW = Math.max(24, cardW - avSz - 16);
        const textCenterX = textAreaLeft + textAreaW / 2;
        ctx.font = `900 ${isCompact ? 12 : 14.5}px "M PLUS Rounded 1c", sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3.6;
        ctx.fillStyle = '#ffffff';
        ctx.strokeText(label, textCenterX, hudTopY + (isCompact ? 22 : 24), textAreaW);
        ctx.fillText(label, textCenterX, hudTopY + (isCompact ? 22 : 24), textAreaW);
        ctx.font = `800 ${isCompact ? 9.5 : 11}px "M PLUS Rounded 1c", sans-serif`;
        ctx.fillStyle = isActive ? '#ffe047' : 'rgba(255,255,255,0.75)';
        ctx.fillText(isActive ? t('操作中', 'PLAYING') : t('待機中', 'WAIT'), textCenterX, hudTopY + (isCompact ? 38 : 41), textAreaW);
        ctx.restore();
        return;
      }

      // =========================================================================
      // GAME 01 Phase 4 完全姉妹統一：斜めウィング3D光沢プレイヤーカード！
      // =========================================================================
      const wx = x;
      const wy = hudTopY;
      const ww = cardW;
      const wh = hudH;
      const thinWhite = Math.max(1.8, Math.min(2.6, wh * 0.036));
      const wingPts = isP1
        ? [
            [wx + ww * 0.01, wy + wh * 0.03],
            [wx + ww * 0.99, wy + wh * 0.10],
            [wx + ww * 0.93, wy + wh * 0.91],
            [wx + ww * 0.05, wy + wh * 0.97]
          ]
        : [
            [wx + ww * 0.01, wy + wh * 0.10],
            [wx + ww * 0.99, wy + wh * 0.03],
            [wx + ww * 0.95, wy + wh * 0.97],
            [wx + ww * 0.07, wy + wh * 0.91]
          ];
      const tracePoly = (pts) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
      };

      ctx.save();
      // 1. 立体ドロップシャドウ＋斜めウィング本体グラデーション（操作中は外周ゴールドが淡く呼吸点滅！）
      const showActiveBlink = isActive && !this.finished;
      ctx.save();
      const pulseGlow = showActiveBlink ? (10 + activeBlinkWave * 16) : 10;
      ctx.shadowColor = showActiveBlink
        ? `rgba(255, 224, 71, ${(0.46 + activeBlinkWave * 0.48).toFixed(2)})`
        : 'rgba(12, 8, 34, 0.36)';
      ctx.shadowBlur = pulseGlow;
      ctx.shadowOffsetY = showActiveBlink ? 1 : 4;
      tracePoly(wingPts);
      const wingGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      if (isP1) {
        wingGrad.addColorStop(0, isActive ? '#56e6ff' : '#409fd4');
        wingGrad.addColorStop(0.48, isActive ? '#0ea5e9' : '#2172a8');
        wingGrad.addColorStop(1, isActive ? '#0369a1' : '#124670');
      } else {
        wingGrad.addColorStop(0, isActive ? '#ff7ec4' : '#cf6192');
        wingGrad.addColorStop(0.48, isActive ? '#f43f8e' : '#9c3262');
        wingGrad.addColorStop(1, isActive ? '#be125c' : '#631a3d');
      }
      ctx.fillStyle = wingGrad;
      ctx.fill();
      ctx.restore();

      // 2. 内側クリップ：上部ガラス光沢ハイライト＆下部立体シェード＆操作中の淡い点滅ベール
      ctx.save();
      tracePoly(wingPts);
      ctx.clip();
      const glossGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh * 0.44);
      glossGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      glossGrad.addColorStop(0.65, 'rgba(255, 255, 255, 0.14)');
      glossGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glossGrad;
      ctx.fillRect(wx, wy, ww, wh * 0.44);

      const botGrad = ctx.createLinearGradient(wx, wy + wh * 0.72, wx, wy + wh);
      botGrad.addColorStop(0, 'rgba(20, 10, 48, 0)');
      botGrad.addColorStop(1, 'rgba(20, 10, 48, 0.28)');
      ctx.fillStyle = botGrad;
      ctx.fillRect(wx, wy + wh * 0.72, ww, wh * 0.28);

      if (showActiveBlink) {
        // 操作中カード全体がふわっと淡く点滅して手番を一目でわかりやすく！
        ctx.fillStyle = `rgba(255, 252, 220, ${(0.03 + activeBlinkWave * 0.22).toFixed(3)})`;
        ctx.fillRect(wx, wy, ww, wh);
      }
      ctx.restore();

      // 3. 外周2重リム（濃紺外リム＋アクティブ時はゴールド点滅／待機時は白光沢内縁！）
      tracePoly(wingPts);
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = Math.max(4.0, thinWhite * 2.0);
      ctx.lineJoin = 'round';
      ctx.stroke();

      tracePoly(wingPts);
      ctx.strokeStyle = showActiveBlink
        ? `rgba(255, 240, 122, ${(0.62 + activeBlinkWave * 0.38).toFixed(2)})`
        : 'rgba(255, 255, 255, 0.94)';
      ctx.lineWidth = showActiveBlink ? (thinWhite + 0.5 + activeBlinkWave * 0.6) : thinWhite;
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 4. 傾いた白枠ポートレートカード（GAME 01 と完全姉妹デザイン！）
      const pW = isCompact ? Math.min(34, ww * 0.28) : Math.min(48, ww * 0.215);
      const pH = wh * 0.68;
      const pX0 = isP1 ? (wx + ww * 0.085) : (wx + ww * 0.915 - pW);
      const pY0 = wy + (wh - pH) * 0.50;
      const pCx = pX0 + pW / 2;
      const pCy = pY0 + pH / 2;
      const pRot = isP1 ? -0.045 : 0.045;
      const avInfo = resolvePlayerAvatar(
        isP1 ? this.p1AvatarImg : this.p2AvatarImg,
        isP1 ? this.p1Fighter : this.p2Fighter,
        false
      );

      ctx.save();
      ctx.translate(pCx, pCy);
      ctx.rotate(pRot);
      ctx.shadowColor = 'rgba(18, 10, 44, 0.34)';
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = isP1 ? '#dcf6ff' : '#ffe3ef';
      const pRad = Math.max(5, pW * 0.14);
      ctx.beginPath();
      ctx.roundRect(-pW / 2, -pH / 2, pW, pH, pRad);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      if (avInfo.img) {
        drawAvatarInsideRect(ctx, avInfo, -pW / 2 + 2, -pH / 2 + 2, pW - 4, pH - 4, pRad - 1);
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-pW / 2, -pH / 2, pW, pH, pRad);
      ctx.stroke();
      ctx.restore();

      // 5. プレイヤー名＆下部ステータス・カプセルバー（GAME 01 の SP バー位置と完全統一！）
      const textLeft = isP1 ? (pX0 + pW + (isCompact ? 5 : 9)) : (wx + ww * 0.09);
      const textRight = isP1 ? (wx + ww * 0.91) : (pX0 - (isCompact ? 5 : 9));
      const textW = Math.max(30, textRight - textLeft);
      const textCx = textLeft + textW / 2;

      ctx.font = `900 ${isCompact ? 12.5 : 16}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = isCompact ? 3.8 : 4.6;
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(label, textCx, wy + wh * 0.34, textW);
      ctx.fillText(label, textCx, wy + wh * 0.34, textW);

      // 下部ステータス・カプセル（操作中＝黄金ハイライトバー／待機中＝ロイヤルインディゴバー）
      const barH = isCompact ? 16 : 19;
      const barY = wy + wh * 0.56;
      const barW = Math.min(textW, isCompact ? textW : 138);
      const barX = textCx - barW / 2;

      ctx.save();
      if (isActive && !this.finished) {
        const bGrad = ctx.createLinearGradient(barX, barY, barX, barY + barH);
        bGrad.addColorStop(0, '#fff799');
        bGrad.addColorStop(0.55, '#ffd034');
        bGrad.addColorStop(1, '#f59e0b');
        ctx.fillStyle = bGrad;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 2;
      } else {
        ctx.fillStyle = 'rgba(20, 11, 46, 0.72)';
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.5;
      }
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, barH, barH / 2);
      ctx.fill();
      if (showActiveBlink) {
        ctx.fillStyle = `rgba(255, 255, 255, ${(activeBlinkWave * 0.44).toFixed(3)})`;
        ctx.fill();
      }
      ctx.stroke();

      ctx.font = `900 ${isCompact ? 9.5 : 11.5}px "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = showActiveBlink ? '#1c103b' : 'rgba(255, 255, 255, 0.80)';
      ctx.fillText(isActive ? t('▶ 操作中', '▶ TURN') : t('待機中', 'WAIT'), textCx, barY + barH * 0.52, barW - 8);
      ctx.restore();
      ctx.restore();
    };

    const activeHudOwner = this.getActiveTurnOwnerForHud();
    const p1Active = activeHudOwner === 'p1';
    const p2Active = activeHudOwner === 'p2';
    const p1Lbl = appSt.colorblindAssist ? `★ ${this.p1Name}` : this.p1Name;
    const p2Lbl = appSt.colorblindAssist ? `◆ ${this.p2Name}` : this.p2Name;
    drawPlayerCard(hudLeft, p1Lbl, true, p1Active);
    drawPlayerCard(hudLeft + maxHudW - cardW, p2Lbl, false, p2Active);

    // =========================================================================
    // 中央スコア＆高度クレスト看板（GAME 01 hud_round_emblem_3d の完全姉妹 3D ゴールド＆サファイア看板！）
    // =========================================================================
    ctx.save();
    const crestImg = useRich ? getTowerStageAsset('hud_score_crest') : null;
    if (crestImg) {
      const crestW = centerW + (isCompact ? 10 : 18);
      const crestH = hudH + (isCompact ? 10 : 14);
      const crestX = centerX + (centerW - crestW) / 2;
      const crestY = hudTopY - (isCompact ? 5 : 6);
      ctx.save();
      ctx.shadowColor = 'rgba(12, 8, 34, 0.42)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.drawImage(crestImg, crestX, crestY, crestW, crestH);
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(22, 13, 46, 0.92)';
      ctx.strokeStyle = '#ffe047';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(centerX, hudTopY, centerW, hudH, 14);
      ctx.fill();
      ctx.stroke();
    }

    const countTxt = `${settledCount}体積み`;
    const heightTxt = `${heightM.toFixed(1)}m`;
    const countFont = `900 ${isCompact ? 15.5 : 21}px "M PLUS Rounded 1c", sans-serif`;
    const heightFont = `900 ${isCompact ? 15.5 : 20.5}px "Lilita One", sans-serif`;
    ctx.font = countFont;
    const countW = ctx.measureText(countTxt).width;
    ctx.font = heightFont;
    const heightW = ctx.measureText(heightTxt).width;
    const pairGap = isCompact ? 5 : 12;
    const innerPadX = crestImg ? (isCompact ? 42 : 52) : 16;
    const maxPairW = Math.max(48, centerW - innerPadX);
    const pairScale = Math.min(1, maxPairW / Math.max(1, countW + pairGap + heightW));
    const scaledTotalW = (countW + pairGap + heightW) * pairScale;
    const pairStartX = centerX + (centerW - scaledTotalW) / 2;
    // グラグラ／バランス判定中の文章は表示せず、常に3Dクレスト盤面のど真ん中に「〇体積み 〇m」のみ表示！
    const rowY = hudTopY + hudH * 0.51;
    let stackPopSc = 1.0;
    if (this.stackPopAt > 0 && !appSt.reduceFlash) {
      const spAge = (now - this.stackPopAt) / 380;
      if (spAge >= 0 && spAge < 1) {
        stackPopSc = 1.0 + (1.0 - EASINGS.easeOutElastic(spAge)) * 0.34;
      }
    }

    ctx.save();
    ctx.translate(centerX + centerW / 2, rowY);
    ctx.scale(stackPopSc, stackPopSc);
    ctx.translate(-(centerX + centerW / 2), -rowY);
    ctx.translate(pairStartX, rowY);
    ctx.scale(pairScale, pairScale);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = countFont;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = isCompact ? 2.4 : 3.2;
    ctx.fillStyle = '#ffe55c';
    ctx.strokeText(countTxt, 0, 0);
    ctx.fillText(countTxt, 0, 0);

    ctx.font = heightFont;
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = isCompact ? 2.2 : 2.8;
    ctx.fillStyle = '#6be8ff';
    ctx.strokeText(heightTxt, countW + pairGap, 1);
    ctx.fillText(heightTxt, countW + pairGap, 1);
    ctx.restore();
    ctx.restore();

    // =========================================================================
    // サブHUD：3Dゴールド＆サファイア・タイマーメダル（残り5秒以下で赤熱＆ズームイン！）
    // =========================================================================
    const subY = hudTopY + hudH + (isCompact ? 5 : 6);
    const hasTimer = this.turnTimeLimitSec > 0 && !this.finished && !this.readyLocked && !this.coinToss;
    const hasWind = this.isWindActiveNow() && !this.finished && !this.readyLocked && !this.coinToss;
    const timerMedalImg = useRich ? getTowerStageAsset('hud_timer_medal') : null;

    if (hasTimer) {
      const isTicking = !this.waitingSettle && now >= (this.turnInputUnlockAt || 0);
      const rem = isTicking
        ? Math.max(0, this.turnTimeLimitSec - (now - this.turnStartAt) / 1000)
        : this.turnTimeLimitSec;
      const ceilSec = Math.max(0, Math.ceil(rem));
      const isUrgent = isTicking && ceilSec <= 5 && ceilSec > 0;
      const timerX = cssW / 2;
      const medalSz = isCompact ? 46 : 54;
      const timerY = subY + medalSz * 0.50;

      ctx.save();
      ctx.translate(timerX, timerY);
      if (isUrgent) {
        const pulseElapsed = Math.max(0, now - (this.urgentPulseAt || now));
        const p = Math.min(1, pulseElapsed / 560);
        const loomScale = 0.68 + easeOutBack(p) * 0.52;

        if (p < 0.72) {
          const ringR = (isCompact ? 22 : 28) * (0.72 + p * 0.95);
          ctx.save();
          ctx.globalAlpha = (1 - p / 0.72) * 0.48;
          ctx.strokeStyle = '#ff1744';
          ctx.lineWidth = 4.5;
          ctx.beginPath();
          ctx.arc(0, 0, ringR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.scale(loomScale, loomScale);
        if (timerMedalImg) {
          ctx.save();
          ctx.shadowColor = 'rgba(255, 23, 68, 0.78)';
          ctx.shadowBlur = 16;
          ctx.drawImage(timerMedalImg, -medalSz / 2, -medalSz / 2 - 2, medalSz, medalSz);
          ctx.restore();
        }
        ctx.font = `900 ${isCompact ? 26 : 32}px "Luckiest Guy", "Lilita One", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = isCompact ? 6 : 7;
        ctx.strokeText(String(ceilSec), 0, 3);
        ctx.strokeStyle = '#4a0018';
        ctx.lineWidth = isCompact ? 3.4 : 4;
        ctx.strokeText(String(ceilSec), 0, 3);
        ctx.fillStyle = '#ff2442';
        ctx.fillText(String(ceilSec), 0, 3);
      } else {
        if (timerMedalImg) {
          ctx.save();
          ctx.shadowColor = 'rgba(12, 8, 34, 0.36)';
          ctx.shadowBlur = 8;
          ctx.shadowOffsetY = 3;
          ctx.drawImage(timerMedalImg, -medalSz / 2, -medalSz / 2 - 2, medalSz, medalSz);
          ctx.restore();
        }
        ctx.font = `900 ${timerMedalImg ? (isCompact ? 22 : 26) : (isCompact ? 32 : 40)}px "Lilita One", "M PLUS Rounded 1c", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = timerMedalImg ? 4.5 : (isCompact ? 6 : 7);
        ctx.fillStyle = '#ffffff';
        ctx.strokeText(String(ceilSec), 0, timerMedalImg ? 3 : 2);
        ctx.fillText(String(ceilSec), 0, timerMedalImg ? 3 : 2);
      }
      ctx.restore();
    }

    if (hasWind) {
      const pillW = isCompact ? 104 : 124;
      const wx = hasTimer ? Math.min(cssW - pillW - 8, cssW / 2 + (isCompact ? 36 : 44)) : ((cssW - pillW) / 2);
      const wy = subY + (hasTimer ? (isCompact ? 11 : 14) : 2);
      ctx.save();
      if (!this._legacyTowerRender) {
        ctx.shadowColor = 'rgba(12, 42, 86, 0.32)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        const wGrad = ctx.createLinearGradient(wx, wy, wx, wy + 26);
        wGrad.addColorStop(0, '#38bdf8');
        wGrad.addColorStop(0.52, '#0284c7');
        wGrad.addColorStop(1, '#075985');
        ctx.fillStyle = wGrad;
        ctx.strokeStyle = '#1c103b';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.roundRect(wx, wy, pillW, 26, 13);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        ctx.strokeStyle = 'rgba(224, 247, 255, 0.92)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(wx + 1.5, wy + 1.5, pillW - 3, 23, 11.5);
        ctx.stroke();

        ctx.beginPath();
        ctx.roundRect(wx + 3, wy + 2.5, pillW - 6, 9, [9, 9, 4, 4]);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(14, 116, 180, 0.92)';
        ctx.strokeStyle = '#9ce9ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(wx, wy, pillW, 24, 12);
        ctx.fill();
        ctx.stroke();
      }

      const arrow = this.windDir > 0 ? '→' : '←';
      const lv = this.windStrength >= 0.72 ? '強風' : '風';
      ctx.font = '800 12px "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${lv} ${arrow.repeat(this.windStrength >= 0.72 ? 2 : 1)}`, wx + pillW / 2, wy + 13.5);
      ctx.restore();
    }
  }

  render(now = 0) {
    const view = this.computeViewLayout();
    const { cssW, cssH, dpr, originX, originY, scale } = view;
    const ctx = this.ctx;
    const usePixi = Boolean(
      this.pixiHost &&
      this.pixiHost.ready &&
      !this.pixiHost.contextLost &&
      !this._legacyTowerRender &&
      this.overlayCanvas &&
      this.overlayCtx
    );

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;

    const camSample = this.camShake ? this.camShake.sample(now, getAppSettings()) : { x: 0, y: 0, rot: 0, active: false };
    if (camSample.active) {
      ctx.translate(cssW / 2 + camSample.x, cssH / 2 + camSample.y);
      if (camSample.rot) ctx.rotate(camSample.rot);
      ctx.translate(-cssW / 2, -cssH / 2);
    }
    this._shakeLegacy = 0;

    // 1. 商用3D青空パノラマ・高度線・風リボン
    this.drawSkyAndBackdrop(ctx, view, now);

    // 2. 3種3Dトイ台座＆2層熱湯エリア
    this.drawPedestalAndHotSpring(ctx, view, now);

    // 3. ワールド空間エンティティ
    ctx.save();
    ctx.translate(originX, originY - this.cameraY * scale);
    ctx.scale(scale, scale);

    this._aimGuideState = null;

    // 投下待ち人間＆「真の重心」着地ガイドライン（お尻・胴体の重い位置が一目でわかる！）
    if (!this.finished && !this.waitingSettle && !this.readyLocked) {
      const pf = this.currentDropFighter;
      const dropY = this.getDropWorldY(view);
      const teamCol = this.turnOwner === 'p1' ? '#0088ff' : '#ff2d78';
      const spriteSize = BASE_SPRITE_SIZE * this.sizeScale;
      const halfSz = spriteSize / 2;

      // 回転後の真の重心（COM）ワールド座標を厳密算出
      const localCom = getHumanLocalComPx(pf, spriteSize);
      const cosA = Math.cos(this.cursorAngle);
      const sinA = Math.sin(this.cursorAngle);
      const comWorldX = this.cursorX + (localCom.x * cosA - localCom.y * sinA);
      const comWorldY = dropY + (localCom.x * sinA + localCom.y * cosA);
      const landY = this.computeLandingGuideY(comWorldX, Math.max(dropY, comWorldY) + 14);

      this._aimGuideState = {
        comWorldX,
        comWorldY,
        landY,
        cursorX: this.cursorX,
        dropY,
        halfSz,
        teamHex: teamCol
      };

      ctx.save();
      // 上品なグラデーション付き着地ガイドライン（視認性抜群で邪魔にならない）
      const guideGrad = ctx.createLinearGradient(comWorldX, comWorldY + 10, comWorldX, landY);
      guideGrad.addColorStop(0, teamCol);
      guideGrad.addColorStop(1, 'rgba(255, 255, 255, 0.25)');
      ctx.strokeStyle = this._legacyTowerRender ? teamCol : guideGrad;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 6]);
      ctx.beginPath();
      ctx.moveTo(comWorldX, comWorldY + 10);
      ctx.lineTo(comWorldX, landY);
      ctx.stroke();
      ctx.setLineDash([]);

      // ガイドライン接地面は前回のシンプルな水色／チーム色透過楕円（動かない固定表示）を維持！
      ctx.fillStyle = teamCol;
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.ellipse(comWorldX, landY, 20 * this.sizeScale, 6 * this.sizeScale, 0, 0, Math.PI * 2);
      ctx.fill();

      // 投下待機中の人間（くっきり不透明寄りで角度・輪郭を読みやすく！回転時エフェクトは廃止）
      ctx.save();
      ctx.globalAlpha = 0.96;
      ctx.translate(this.cursorX, dropY);
      ctx.rotate(this.cursorAngle);
      const pfSrc = getFighterDrawable(pf, false);
      if (pfSrc) ctx.drawImage(pfSrc, -halfSz, -halfSz, halfSz * 2, halfSz * 2);
      ctx.restore();

      // さりげない「真の重心（COM）」照準マーク（ここが支点の上にあれば安定！）
      ctx.save();
      ctx.globalAlpha = 0.90;
      ctx.translate(comWorldX, comWorldY);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = teamCol;
      ctx.beginPath();
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
    }

    // 積まれた実写人間たち（重心オフセット完全同期・ゼリー跳ね無し・ゼロめり込み！）
    this.stackedHumans.forEach((h) => {
      ctx.save();
      ctx.translate(h.position.x, h.position.y);
      ctx.rotate(h.angle);
      const spriteSize = h.spriteSize || (BASE_SPRITE_SIZE * (h.sizeScale || this.sizeScale));
      const halfSz = spriteSize / 2;
      const offX = h.spriteOffsetX || 0;
      const offY = h.spriteOffsetY || 0;
      const isFalling = h.position.y > PEDESTAL_TOP_Y + 42;
      const hfSrc = getFighterDrawable(h.fighter, isFalling);
      if (hfSrc) {
        ctx.drawImage(hfSrc, -halfSz + offX, -halfSz + offY, spriteSize, spriteSize);
      }
      ctx.restore();

      // グラつき危険 or 高荷重踏ん張り時の 3D 光沢汗ドロップ演出（ぷるぷる揺れ＆スッと落ちる2粒構成）
      if ((this.wobbleDanger && Math.abs(h.angularVelocity) > 0.25) || (h.landedOnce && h.stress > 0.68)) {
        const sweatImg = !this._legacyTowerRender ? getTowerStageAsset('sweat_drop') : null;
        const scMult = h.sizeScale || 1;
        const dropPhase = (now * 0.0014 + (h.position.x * 0.013)) % 1;
        const fallEase = dropPhase * dropPhase;
        const fade = dropPhase < 0.16 ? (dropPhase / 0.16) : (dropPhase > 0.72 ? Math.max(0, (1 - dropPhase) / 0.28) : 1);
        const popSc = 0.78 + Math.sin(dropPhase * Math.PI) * 0.30;
        const sx = h.position.x + 34 * scMult;
        const sy = h.position.y - 38 * scMult + fallEase * 20 * scMult;

        ctx.save();
        if (sweatImg) {
          // メインの3D光沢汗ドロップ（ぷるっと出現してスッと落ちる）
          ctx.save();
          ctx.globalAlpha = fade * 0.95;
          ctx.translate(sx, sy);
          ctx.rotate(0.14 + Math.sin(now * 0.018) * 0.08);
          const sz = 22 * scMult * popSc;
          ctx.shadowColor = 'rgba(0, 140, 220, 0.28)';
          ctx.shadowBlur = 5;
          ctx.drawImage(sweatImg, -sz / 2, -sz / 2, sz, sz);
          ctx.restore();

          // さりげない2粒目のちび汗（位相ずらしで「焦り・踏ん張り」感を可愛く表現）
          const p2 = (dropPhase + 0.48) % 1;
          const fade2 = p2 < 0.2 ? (p2 / 0.2) : (p2 > 0.7 ? Math.max(0, (1 - p2) / 0.3) : 1);
          ctx.save();
          ctx.globalAlpha = fade2 * 0.78;
          ctx.translate(sx + 10 * scMult, h.position.y - 26 * scMult + (p2 * p2) * 14 * scMult);
          ctx.rotate(0.24);
          const sz2 = 13 * scMult * (0.85 + Math.sin(p2 * Math.PI) * 0.2);
          ctx.drawImage(sweatImg, -sz2 / 2, -sz2 / 2, sz2, sz2);
          ctx.restore();
        } else {
          // フォールバック／Before比較用
          ctx.translate(h.position.x + 34 * scMult, h.position.y - 36 + ((now * 0.008) % 1) * 12);
          ctx.fillStyle = '#5ce1ff';
          ctx.strokeStyle = '#1c103b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, -8);
          ctx.quadraticCurveTo(7, 2, 0, 8);
          ctx.quadraticCurveTo(-7, 2, 0, -8);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    });

    // Box2D 実接触反力による高負荷接点のきしみ演出（PixiJS有効時はGPUソフト発光へ委譲）
    if (!usePixi) {
      for (const sc of this.stressContacts) {
        const age = (now - sc.born) / 220;
        if (age < 0 || age >= 1) continue;
        ctx.save();
        ctx.globalAlpha = (1 - age) * Math.min(0.85, 0.35 + sc.intensity * 0.5);
        ctx.translate(sc.x, sc.y);
        ctx.strokeStyle = sc.intensity > 0.72 ? '#ff477e' : '#ff9f1c';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        const r0 = 5 + age * 4;
        const r1 = 11 + age * 7;
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2 + Math.PI / 4;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
          ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // ポップアップ文字（耐えたァ!! / 自己ベスト更新!!）
    this.popups = this.popups.filter((p) => now - p.born < p.dur);
    this.popups.forEach((p) => {
      const t = (now - p.born) / p.dur;
      ctx.save();
      ctx.globalAlpha = t > 0.7 ? Math.max(0, (1 - t) / 0.3) : 1;
      ctx.translate(p.x, p.y - t * 34);
      ctx.font = '400 24px "RocknRoll One", "M PLUS Rounded 1c", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 6;
      ctx.fillStyle = p.color;
      ctx.strokeText(p.text, 0, 0);
      ctx.fillText(p.text, 0, 0);
      ctx.restore();
    });

    // パーティクル（着地土煙・熱湯水しぶき粒）
    this.particles = this.particles.filter((pt) => now - pt.born < pt.dur);
    this.particles.forEach((pt) => {
      const t = (now - pt.born) / pt.dur;
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.vy += 0.22;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t) * (usePixi ? 0.68 : 1);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r * (1 - t * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    ctx.restore();
    ctx.restore();

    // 4〜7: オーバーレイ／HUD描画先（PixiJS有効時は透過 overlayCanvas へ描画し GPU VFX の最上層へ合成！）
    const renderTopOverlays = (oCtx) => {
      this.drawTopHUD(oCtx, view, now);
      this.drawTowerMinimap(oCtx, view, now);
      this.drawEmoteBubbles(oCtx, view, now);
      this.drawCoinTossOverlay(oCtx, view, now);

      // 6. ターン交代カットイン帯（コイントス完全消滅後に再生！プレイ可能領域の完全中央に配置）
      if (this.turnCutin && !this.coinToss && !this.finished) {
        const el = now - this.turnCutin.born;
        if (el < this.turnCutin.dur) {
          const p = el / this.turnCutin.dur;
          const alpha = p < 0.18 ? p / 0.18 : (p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1);
          const bandY = Math.round(cssH * 0.5);
          oCtx.save();
          oCtx.globalAlpha = alpha;
          const bandGrad = oCtx.createLinearGradient(0, bandY - 34, 0, bandY + 34);
          bandGrad.addColorStop(0, 'rgba(30, 16, 68, 0.58)');
          bandGrad.addColorStop(1, 'rgba(16, 8, 40, 0.64)');
          oCtx.fillStyle = this._legacyTowerRender ? 'rgba(20, 11, 46, 0.48)' : bandGrad;
          oCtx.fillRect(0, bandY - 34, cssW, 68);
          if (!this._legacyTowerRender) {
            oCtx.strokeStyle = 'rgba(255, 224, 71, 0.75)';
            oCtx.lineWidth = 2.5;
            oCtx.beginPath();
            oCtx.moveTo(0, bandY - 34); oCtx.lineTo(cssW, bandY - 34);
            oCtx.moveTo(0, bandY + 34); oCtx.lineTo(cssW, bandY + 34);
            oCtx.stroke();
          }
          oCtx.font = `400 ${view.isCompact ? 30 : 40}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
          oCtx.textAlign = 'center';
          oCtx.textBaseline = 'middle';
          oCtx.lineJoin = 'round';
          oCtx.strokeStyle = '#1c103b';
          oCtx.lineWidth = 8;
          oCtx.fillStyle = this.turnCutin.color;
          oCtx.strokeText(this.turnCutin.text, cssW / 2, bandY + 1, cssW - 36);
          oCtx.fillText(this.turnCutin.text, cssW / 2, bandY + 1, cssW - 36);
          oCtx.restore();
        } else {
          this.turnCutin = null;
        }
      }

      // 7. 決着「FINISH!!」演出（ゴング音と同期再生 → 完全消滅後に通常リザルトへ！）
      if (this.finishAnim) {
        const el = now - this.finishAnim.born;
        if (el >= 0 && el < this.finishAnim.dur) {
          const p = el / this.finishAnim.dur;
          const bandY = Math.round(cssH * 0.5);
          let sc = 1;
          let alpha = 1;
          if (p < 0.22) {
            const ep = p / 0.22;
            sc = 0.28 + easeOutBack(ep) * 0.76;
            alpha = Math.min(1, ep * 2.2);
          } else if (p > 0.78) {
            const op = (p - 0.78) / 0.22;
            sc = 1.0 + op * 0.24;
            alpha = Math.max(0, 1 - op);
          }

          oCtx.save();
          oCtx.globalAlpha = alpha;

          const bandH = view.isCompact ? 92 : 118;
          oCtx.fillStyle = 'rgba(20, 11, 46, 0.56)';
          oCtx.fillRect(0, bandY - bandH / 2, cssW, bandH);
          oCtx.strokeStyle = '#ffe047';
          oCtx.lineWidth = 4;
          oCtx.beginPath();
          oCtx.moveTo(0, bandY - bandH / 2); oCtx.lineTo(cssW, bandY - bandH / 2);
          oCtx.moveTo(0, bandY + bandH / 2); oCtx.lineTo(cssW, bandY + bandH / 2);
          oCtx.stroke();

          if (p < 0.35) {
            const rp = p / 0.35;
            oCtx.save();
            oCtx.globalAlpha = (1 - rp) * 0.55;
            oCtx.strokeStyle = '#ffe047';
            oCtx.lineWidth = 6 * (1 - rp);
            oCtx.beginPath();
            oCtx.arc(cssW / 2, bandY, (view.isCompact ? 50 : 75) + rp * (view.isCompact ? 110 : 170), 0, Math.PI * 2);
            oCtx.stroke();
            oCtx.restore();
          }

          oCtx.translate(cssW / 2, bandY);
          oCtx.scale(sc, sc);
          const fontSize = view.isCompact ? 56 : 82;
          oCtx.font = `900 ${fontSize}px "Luckiest Guy", "Potta One", sans-serif`;
          oCtx.textAlign = 'center';
          oCtx.textBaseline = 'middle';
          oCtx.lineJoin = 'round';

          oCtx.strokeStyle = '#ffffff';
          oCtx.lineWidth = view.isCompact ? 16 : 22;
          oCtx.strokeText('FINISH!!', 0, 4);
          oCtx.strokeStyle = '#1c103b';
          oCtx.lineWidth = view.isCompact ? 9 : 13;
          oCtx.strokeText('FINISH!!', 0, 4);

          const fg = oCtx.createLinearGradient(0, -fontSize * 0.55, 0, fontSize * 0.55);
          fg.addColorStop(0, '#fff799');
          fg.addColorStop(0.45, '#ffbe0b');
          fg.addColorStop(1, '#ff3d68');
          oCtx.fillStyle = fg;
          oCtx.fillText('FINISH!!', 0, 4);
          oCtx.restore();
        }
      }
    };

    if (usePixi) {
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      const oCvs = this.overlayCanvas;
      const oCtx = this.overlayCtx;
      if (oCvs.width !== cw || oCvs.height !== ch) {
        oCvs.width = cw;
        oCvs.height = ch;
      }
      oCtx.setTransform(1, 0, 0, 1, 0, 0);
      oCtx.clearRect(0, 0, cw, ch);
      oCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      oCtx.save();
      oCtx.imageSmoothingEnabled = true;
      oCtx.imageSmoothingQuality = 'high';
      oCtx.lineJoin = 'round';
      oCtx.lineCap = 'round';
      oCtx.miterLimit = 2;
      renderTopOverlays(oCtx);
      oCtx.restore();

      const invDpr = 1 / Math.max(1, dpr);
      this.pixiHost.syncSize(cssW, cssH, dpr);
      this.pixiHost.beginFrame(now);
      const baseSp = this.pixiHost.syncCanvasBridge('baseStage', this.canvas, this.pixiHost.layers.bgLayer, 0);
      if (baseSp) baseSp.scale.set(invDpr, invDpr);

      syncTowerPixiCamera(this.pixiHost, view, this.cameraY, camSample);
      renderTowerPixiVfx(this.pixiHost, this, view, now);

      const hudSp = this.pixiHost.syncCanvasBridge('topOverlay', this.overlayCanvas, this.pixiHost.layers.hudLayer, 0);
      if (hudSp) hudSp.scale.set(invDpr, invDpr);

      if (this.pixiHost.pixiCanvas && this.pixiHost.pixiCanvas.style.display === 'none') {
        this.pixiHost.pixiCanvas.style.display = 'block';
      }
      if (this.canvas.style.opacity !== '0') this.canvas.style.opacity = '0';
      this.pixiHost.endAndRender();
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      renderTopOverlays(ctx);
      ctx.restore();
      if (this.pixiHost?.pixiCanvas && this.pixiHost.pixiCanvas.style.display !== 'none') {
        this.pixiHost.pixiCanvas.style.display = 'none';
      }
      if (this.canvas.style.opacity === '0') this.canvas.style.opacity = '1';
      battleShaderFX.renderFrom2D(this.canvas, now);
    }
  }

  /**
   * 右下の「全体ミニマップ（引いた図）」：
   * タワーが高く伸びて土台が画面外へ下がっても、土台から頂上までの全体バランスをリアルタイム表示！
   * タップするとメイン画面自体も全体ズームアウト⇔通常拡大へワンタップ切替できる！
   */
  drawTowerMinimap(ctx, view, _now) {
    if (this.coinToss || this.readyLocked || this.finished) {
      this.minimapRect = null;
      this.syncStampFabLayout(false, 0, 0);
      return;
    }
    const { cssW, cssH, isCompact, originY, scale } = view;
    const lavaScreenY = Math.min(cssH - 42, originY + (LAVA_Y - this.cameraY) * scale);
    const seesawRisePx = this.stageMode === 'seesaw'
      ? Math.min(54, Math.round((this.pedestalWidth * 0.5) * Math.sin(SEESAW_MAX_ANGLE) * scale))
      : 0;
    const pedestalScreenY = originY + (PEDESTAL_TOP_Y - this.cameraY) * scale - seesawRisePx;
    const mw = isCompact ? 74 : 122;
    const mh = isCompact ? 118 : 186;
    const mx = cssW - mw - (isCompact ? 8 : 14);
    const baseMy = lavaScreenY - mh - (isCompact ? 10 : 12);
    // スマホでは土台と被らないよう、土台上端より上へ浮かせて配置（タワーが伸びて土台が下がれば自動で右下へ収まる）
    const my = isCompact
      ? Math.max(view.hudSafeBottomPx + 8, Math.min(baseMy, pedestalScreenY - mh - 18))
      : Math.max(view.hudSafeBottomPx + 8, baseMy);
    this.minimapRect = { x: mx, y: my, w: mw, h: mh };
    this.syncStampFabLayout(true, isCompact ? 8 : 14, Math.max(12, Math.round(cssH - (my + mh))));

    ctx.save();
    // 落ちるキャラが裏に被っても透けて見えるよう高透過＋簡素な細枠デザイン！
    ctx.globalAlpha = isCompact ? 0.56 : 0.62;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.strokeStyle = this.overviewZoom ? '#ff5488' : 'rgba(28, 16, 59, 0.55)';
    ctx.lineWidth = this.overviewZoom ? 2.4 : 1.6;
    ctx.beginPath();
    ctx.roundRect(mx, my, mw, mh, 10);
    ctx.fill();
    ctx.stroke();

    // 簡素な半透明ヘッダーラベル
    const headH = isCompact ? 17 : 21;
    ctx.fillStyle = this.overviewZoom ? 'rgba(255, 84, 136, 0.72)' : 'rgba(28, 16, 59, 0.62)';
    ctx.beginPath();
    ctx.roundRect(mx + 1.5, my + 1.5, mw - 3, headH, [8, 8, 3, 3]);
    ctx.fill();
    ctx.font = `800 ${isCompact ? 9.5 : 10.5}px "M PLUS Rounded 1c", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    const mapLabel = isCompact
      ? (this.overviewZoom ? '全体(戻す)' : '全体図')
      : (this.overviewZoom ? t('全体表示中(戻す)', 'FULL VIEW (BACK)') : t('全体図(タップ切替)', 'FULL VIEW'));
    ctx.fillText(mapLabel, mx + mw / 2, my + (isCompact ? 13 : 15.5), mw - 8);

    // 内部クリッピング領域（高透過で背後の落下キャラがしっかり透けて見える！）
    const innerPad = 3;
    const innerX = mx + innerPad;
    const innerY = my + headH + 3;
    const innerW = mw - innerPad * 2;
    const innerH = mh - headH - innerPad - 3;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(innerX, innerY, innerW, innerH, 6);
    ctx.clip();

    // ごく薄い半透明背景（背後のステージ＆落下キャラの視認性を最優先）
    ctx.fillStyle = 'rgba(240, 249, 255, 0.24)';
    ctx.fillRect(innerX, innerY, innerW, innerH);

    // フィット範囲計算（土台 y=PEDESTAL_TOP_Y+55 〜 最高点+投下位置の上まで）
    const topY = this.getTopTowerY();
    const dropY = this.getDropWorldY(view);
    const minWorldY = Math.min(PEDESTAL_TOP_Y - 340, topY - 120, dropY - 70);
    const maxWorldY = PEDESTAL_TOP_Y + 64;
    const worldSpanY = Math.max(380, maxWorldY - minWorldY);
    const worldSpanX = Math.max(580, this.pedestalWidth + 210);
    const mScale = Math.min(innerW / worldSpanX, innerH / worldSpanY);
    const mOriginX = innerX + innerW / 2 - WORLD_CENTER_X * mScale;
    const mOriginY = innerY + innerH - maxWorldY * mScale;

    ctx.translate(mOriginX, mOriginY);
    ctx.scale(mScale, mScale);

    // ミニ台座
    ctx.save();
    ctx.translate(this.pedestal.position.x, this.pedestal.position.y);
    ctx.rotate(this.pedestal.angle || 0);
    ctx.fillStyle = this.stageMode === 'narrow' ? '#ffd034' : (this.stageMode === 'seesaw' ? '#ff6b9d' : '#ff7b3b');
    ctx.strokeStyle = '#1c103b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(-this.pedestalWidth / 2, -this.pedestalHeight / 2, this.pedestalWidth, this.pedestalHeight, 6);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // ミニ積み上げ人間たち
    this.stackedHumans.forEach((h) => {
      const hfSrc = getFighterDrawable(h.fighter, false);
      if (!hfSrc) return;
      const sp = h.spriteSize || (BASE_SPRITE_SIZE * (h.sizeScale || this.sizeScale));
      ctx.save();
      ctx.translate(h.position.x, h.position.y);
      ctx.rotate(h.angle);
      ctx.drawImage(hfSrc, -sp / 2 + (h.spriteOffsetX || 0), -sp / 2 + (h.spriteOffsetY || 0), sp, sp);
      ctx.restore();
    });

    // ミニ待機人間
    if (!this.finished && !this.waitingSettle && this.currentDropFighter) {
      const pfSrc = getFighterDrawable(this.currentDropFighter, false);
      if (pfSrc) {
        const sp = BASE_SPRITE_SIZE * this.sizeScale;
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.translate(this.cursorX, dropY);
        ctx.rotate(this.cursorAngle);
        ctx.drawImage(pfSrc, -sp / 2, -sp / 2, sp, sp);
        ctx.restore();
      }
    }

    // 現在のメインカメラ表示範囲を示す点線枠
    const visTopWorld = this.cameraY + (view.hudSafeBottomPx - view.originY) / view.scale;
    const visBotWorld = this.cameraY + (cssH - 42 - view.originY) / view.scale;
    ctx.strokeStyle = 'rgba(0, 119, 255, 0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.strokeRect(WORLD_CENTER_X - 235, visTopWorld, 470, Math.max(40, visBotWorld - visTopWorld));
    ctx.setLineDash([]);

    ctx.restore();
    ctx.restore();
  }

  /**
   * おはじきスマッシュ共通の3Dゴールドコイントス演出（先攻決定をわかりやすく表示！）
   */
  drawCoinTossOverlay(ctx, view, now) {
    const ct = this.coinToss;
    if (!ct) return;
    const elapsed = now - ct.startAt;
    const totalVisibleDur = ct.flipDur + ct.holdDur;
    if (elapsed < 0 || elapsed >= totalVisibleDur) return;

    const { cssW, cssH, isCompact } = view;
    const isFlipping = elapsed < ct.flipDur;
    const exitFade = elapsed > totalVisibleDur - 260 ? Math.max(0, (totalVisibleDur - elapsed) / 260) : 1;
    const enterFade = Math.min(1, elapsed / 140);
    const alpha = Math.min(enterFade, exitFade);

    ctx.save();
    ctx.globalAlpha = 0.42 * alpha;
    ctx.fillStyle = '#120b29';
    ctx.fillRect(0, 0, cssW, cssH);
    ctx.restore();

    const baseCy = Math.round(view.hudSafeBottomPx + (cssH - view.hudSafeBottomPx) * 0.46);
    const jumpH = isCompact ? 76 : 98;
    let coinY = baseCy;
    let coinScale = 1.0;
    let flipCos = 1.0;
    let showFace = ct.winner;

    if (isFlipping) {
      const p = elapsed / ct.flipDur;
      const easeOut = 1 - Math.pow(1 - p, 2.1);
      const totalHalfSpins = 7 + (ct.winner === 'p2' ? 1 : 0);
      const spinAngle = easeOut * Math.PI * totalHalfSpins;
      flipCos = Math.cos(spinAngle);
      showFace = flipCos >= 0 ? 'p1' : 'p2';
      coinY = baseCy - Math.sin(p * Math.PI) * jumpH;
      coinScale = 1.0 + Math.sin(p * Math.PI) * 0.16;
    } else {
      const hp = Math.min(1, (elapsed - ct.flipDur) / 300);
      coinScale = 0.88 + 0.20 * easeOutBack(hp);
      flipCos = 1.0;
      showFace = ct.winner;
    }

    const coinR = isCompact ? 56 : 72;
    const scaleY = Math.max(0.08, Math.abs(flipCos));
    const isP1Face = showFace === 'p1';
    const facePrimary = isP1Face ? '#00a8ff' : '#ff2d78';
    const faceLight = isP1Face ? '#67e8ff' : '#ff85b8';
    const faceFighter = isP1Face ? this.p1Fighter : this.p2Fighter;
    const faceAvatar = resolvePlayerAvatar(
      isP1Face ? this.p1AvatarImg : this.p2AvatarImg,
      faceFighter,
      false
    );

    ctx.save();
    ctx.globalAlpha = alpha;

    // 上部見出し「先攻コイントス!!」（HUD下・コイン最高点上端から十分離して非干渉！）
    if (isFlipping) {
      ctx.save();
      const headY = Math.max(view.hudSafeBottomPx + 36, baseCy - jumpH - coinR - 26);
      ctx.font = `400 ${isCompact ? 26 : 34}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#1c103b';
      ctx.fillStyle = '#ffe047';
      ctx.strokeText(t('先攻コイントス!!', 'FIRST TURN COIN TOSS!!'), cssW / 2, headY);
      ctx.fillText(t('先攻コイントス!!', 'FIRST TURN COIN TOSS!!'), cssW / 2, headY);
      ctx.restore();
    }

    // コイン本体
    ctx.save();
    ctx.translate(cssW / 2, coinY);
    ctx.scale(coinScale, coinScale * scaleY);

    const edgeThick = (1 - scaleY) * 16 + 5;
    ctx.fillStyle = '#c88000';
    ctx.beginPath();
    ctx.arc(0, (edgeThick / scaleY) * 0.32, coinR + 3, 0, Math.PI * 2);
    ctx.fill();

    const rimGrad = ctx.createLinearGradient(-coinR, -coinR, coinR, coinR);
    rimGrad.addColorStop(0, '#fff799');
    rimGrad.addColorStop(0.5, '#ffd034');
    rimGrad.addColorStop(1, '#e68a00');
    ctx.fillStyle = rimGrad;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, coinR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const innerR = coinR - 10;
    const faceGrad = ctx.createRadialGradient(-14, -18, 6, 0, 0, innerR);
    faceGrad.addColorStop(0, faceLight);
    faceGrad.addColorStop(1, facePrimary);
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    if (faceAvatar.img) {
      drawAvatarInsideRect(ctx, faceAvatar, -(innerR - 3), -(innerR - 3), (innerR - 3) * 2, (innerR - 3) * 2, innerR);
    }

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(28, 16, 59, 0.88)';
    ctx.beginPath();
    ctx.roundRect(-26, innerR - 22, 52, 20, 10);
    ctx.fill();
    ctx.font = 'bold 13px "Lilita One", sans-serif';
    ctx.fillStyle = '#ffe047';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isP1Face ? '1P' : '2P', 0, innerR - 12);
    ctx.restore();

    // 着地後の結果発表バナー「先攻：〇〇！」（〇〇のターン！と完全統一スタイル）
    if (!isFlipping) {
      const hp = Math.min(1, (elapsed - ct.flipDur) / 220);
      const popSc = easeOutBack(hp);
      const winName = ct.winner === 'p1' ? this.p1Name : this.p2Name;
      const winCol = ct.winner === 'p1' ? '#00b4ff' : '#ff477e';
      const bandY = baseCy + coinR + (isCompact ? 42 : 52);

      ctx.save();
      ctx.translate(cssW / 2, bandY);
      ctx.scale(1, popSc);
      ctx.fillStyle = 'rgba(20, 11, 46, 0.48)';
      ctx.fillRect(-cssW / 2, -32, cssW, 64);

      ctx.font = `400 ${isCompact ? 28 : 38}px "RocknRoll One", "M PLUS Rounded 1c", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#1c103b';
      ctx.lineWidth = 8;
      ctx.fillStyle = winCol;
      const resTxt = t(`先攻：${winName}！`, `FIRST: ${winName}!`);
      ctx.strokeText(resTxt, 0, 1, cssW - 36);
      ctx.fillText(resTxt, 0, 1, cssW - 36);
      ctx.restore();
    }

    ctx.restore();
  }

  getRenderCanvas() {
    return this.pixiHost?.getOutputCanvas() || this.canvas;
  }

  destroy() {
    this.running = false;
    setBgmIntensity('normal');
    battleShaderFX.clear();
    this.pixiHost?.destroy();
    this.pixiHost = null;
    this.overlayCanvas = null;
    this.overlayCtx = null;
    if (this.canvas?.style) this.canvas.style.opacity = '1';
    this.events?.clear();
    this.timers?.clearAll();
    this.syncStampFabLayout(false, 0, 0);
    if (this.finishTimer) clearTimeout(this.finishTimer);
    if (this.cheerTimer) clearTimeout(this.cheerTimer);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }
}
